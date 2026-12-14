// MVCriaPartitura — editor (modo de entrada de notas no estilo MuseScore).
import * as M from './lib/model';
import { renderScore, hitTest, pitchFromY, drawCursor, drawShadow, drawPlayhead, findBox, VOICE_COLORS } from './lib/render.js';
import { playTone, playHeld, Player, buildTimeline, ensureAudio, setMasterVolume, setRealistic, isRealistic, renderWav } from './lib/audio.js';
import { toMusicXML, importFile, toMIDI, download, safeName } from './lib/io.js';
import { instById, INSTRUMENTS, FAMILIES, DRUMS } from './lib/instruments';
import { store, saveScore, restoreBackup, setThumb, allScores, onChange } from './lib/storage';
import { makeThumb } from './lib/thumbs';
import * as Drive from './lib/drive';

// Ligações com a interface nova (tela inicial, assistente, seletor de instrumentos)
const hooks = { home() {}, newScore() {}, instruments(_list, _apply) {}, showEditor() {}, drive() {} };

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const S = {
  score: null, undo: [], redo: [],
  mode: 'normal', // 'normal' | 'input'
  cur: { g: 0, v: 0, m: 0, t: 0 }, // cursor de entrada
  last: null, // último evento inserido {g,v,m,t,n}
  sel: null, // seleção {g,v,m,t,n}
  range: null, // faixa de compassos {g0,g1,m0,m1}
  voice: 0, // voz ativa (0..3 = vozes 1..4)
  selSpanner: null, // linha recém-criada (para estender com Shift+→)
  dur: 480, dots: 0, alter: null, chord: false,
  zoom: 1, layout: null, clip: null,
  pianoBase: 48,
  view: null, // null = grade; número = índice da parte
};
const player = new Player();


// ---------- utilidades ----------
function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
const staves = () => M.staffList(S.score);
const staffOf = (g) => staves()[g]?.staff;
const partOf = (g) => staves()[g]?.part;
const mlenAt = (m) => M.measureLenAt(S.score, m);
const kf = (g, m = 0) => M.staffFifths(S.score, partOf(g) || { transpose: 0 }, m); // armadura escrita da pauta
const nMeasures = () => M.measureCount(S.score);
const trk = (g, v = 0, create = false) => M.track(staffOf(g), v || 0, create);
const measOf = (pos) => (pos && staffOf(pos.g) ? trk(pos.g, pos.v).measures[pos.m] : null);
const getEv = (pos) => { const ms = measOf(pos); return ms ? M.eventAt(ms, pos.t)?.ev || null : null; };
const VNAMES = ['Voz 1', 'Voz 2', 'Voz 3', 'Voz 4'];

let quietEntry = false; // o piano na tela toca a nota ele mesmo (enquanto a tecla estiver apertada)
function playEvent(ev, g) {
  if (!ev || ev.rest || quietEntry) return;
  const part = partOf(g);
  if (part.inst === 'drumset') { ev.notes.forEach((p) => playPitch(p, g)); return; }
  ev.notes.forEach((p) => playTone(M.pitchMidi(p) + (part.transpose || 0), part.sound, 0, 0.5, 0.7, part.program));
}
function playPitch(p, g) {
  if (quietEntry) return;
  const part = partOf(g) || { sound: 'piano', transpose: 0 };
  if (part.inst === 'drumset') { const d = DRUMS.find((x) => x.key === p.step + p.oct); return playTone(d ? d.gm : 38, 'drums', 0, 0.3, 0.8); }
  playTone(M.pitchMidi(p) + (part.transpose || 0), part.sound, 0, 0.5, 0.7, part.program);
}

// ---------- histórico ----------
function edit(fn) {
  const before = JSON.stringify(S.score);
  const r = fn();
  if (r === false) return false;
  S.undo.push(before);
  if (S.undo.length > 200) S.undo.shift();
  S.redo = [];
  changed();
  return r;
}
function undo() {
  if (!S.undo.length) return toast('Nada para desfazer');
  S.redo.push(JSON.stringify(S.score));
  S.score = JSON.parse(S.undo.pop());
  fixPositions(); changed();
}
function redo() {
  if (!S.redo.length) return toast('Nada para refazer');
  S.undo.push(JSON.stringify(S.score));
  S.score = JSON.parse(S.redo.pop());
  fixPositions(); changed();
}
function fixPositions() {
  const ng = staves().length, nm = nMeasures();
  const ok = (p) => p && p.g < ng && p.m < nm && getEv(p);
  if (!ok(S.sel)) S.sel = null;
  if (!ok(S.last)) S.last = null;
  if (S.cur.g >= ng) S.cur.g = 0;
  if (S.cur.m >= nm) { S.cur.m = nm - 1; S.cur.t = 0; }
  if (S.range && (S.range.g1 >= ng || S.range.m1 >= nm)) S.range = null;
  if (S.selSpanner && !(S.score.spanners || []).some((s) => s.id === S.selSpanner)) S.selSpanner = null;
}

// ---------- salvar automaticamente ----------
let saveTimer = null;
function changed() { scheduleRender(); clearTimeout(saveTimer); saveTimer = setTimeout(autosave, 700); }
let thumbDirty = true;
function autosave() {
  if (!S.score) return;
  thumbDirty = true;
  saveScore(S.score).then((ok) => { if (!ok) toast('Não foi possível salvar no aparelho. Faça um backup em Arquivo → Backup.', 5000); });
}
// Salva agora e atualiza a miniatura da tela inicial
function flush() {
  clearTimeout(saveTimer);
  if (!S.score) return;
  autosave();
  if (thumbDirty) { try { setThumb(S.score.id, makeThumb(S.score)); } catch (e) { /* miniatura é opcional */ } thumbDirty = false; }
}
function loadScore(score, msg, keepHandle = false) {
  clearTimeout(S.welcome);
  player.stop();
  S.score = M.upgrade(score);
  if (!S.score.id) S.score.id = M.uid();
  S.undo = []; S.redo = []; S.sel = null; S.last = null; S.range = null; S.selSpanner = null;
  if (!keepHandle) S.fileHandle = null;
  S.cur = { g: 0, v: 0, m: 0, t: 0 };
  S.voice = 0;
  S.view = null;
  setMode('normal');
  changed();
  if (msg) toast(msg, 4000);
}

// ---------- desenho ----------
let rafId = 0;
function scheduleRender() { cancelAnimationFrame(rafId); rafId = requestAnimationFrame(renderNow); }
function renderNow() {
  if (!S.score) return;
  const wrap = $('#scoreWrap');
  const width = wrap.clientWidth - (window.innerWidth < 760 ? 12 : 32);
  try {
    if (S.view != null && !S.score.parts[S.view]) S.view = null;
    S.layout = renderScore($('#score'), S.score, {
      // na visualização de página, 100% = a folha inteira cabe na largura da tela
      zoom: S.pageView ? S.zoom * Math.min(1.4, width / 1130) : S.zoom, width, sel: S.mode === 'normal' ? S.sel : (S.last ? { ...S.last } : null),
      range: S.range, only: S.view, multiRest: S.view != null, selSpanner: S.selSpanner, placeholders: true,
      page: S.pageView, pageView: S.pageView,
    });
  } catch (e) {
    console.error(e);
    toast('Erro ao desenhar: ' + e.message, 4000);
    return;
  }
  if (S.mode === 'input') drawCursor(S.layout, S.cur.g, S.cur.m, S.cur.t, S.cur.v || 0);
  updateUI();
  updateLayoutBar();
}

function ensureVisible(g, m) {
  const b = findBox(S.layout, g, m);
  if (!b) return;
  const wrap = $('#scoreWrap'), svg = S.layout.svg;
  const r = svg.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
  const z = S.layout.zoom;
  const top = r.top + b.top * z - wr.top, bot = r.top + b.bot * z - wr.top;
  if (top < 40) wrap.scrollTop += top - 80;
  else if (bot > wrap.clientHeight - 40) wrap.scrollTop += bot - wrap.clientHeight + 100;
}

// ---------- modo ----------
function setMode(mode) {
  S.mode = mode;
  if (mode !== 'input') { S.restMode = false; S.openSpanner = null; }
  document.body.classList.toggle('input', mode === 'input');
  if (mode === 'input') {
    if (S.sel) { S.cur = { g: S.sel.g, v: S.sel.v || 0, m: S.sel.m, t: S.sel.t }; S.voice = S.sel.v || 0; }
    S.cur.v = S.voice;
    S.last = null; S.range = null;
  } else {
    if (S.last) S.sel = { ...S.last };
    S.alter = null;
    if (S.layout) drawShadow(S.layout, null);
  }
  scheduleRender();
}

function normalizeCursor(pos) {
  let { m, t } = pos;
  if (t >= mlenAt(m) - 0.01) { m++; t = 0; }
  if (m >= nMeasures()) M.appendMeasures(S.score, 1);
  return { g: S.cur.g, v: S.cur.v || 0, m, t };
}

function refDia(g) {
  const last = getEv(S.last);
  if (last && !last.rest && last.notes.length) {
    const n = S.last.n != null && last.notes[S.last.n] ? last.notes[S.last.n] : last.notes[last.notes.length - 1];
    return M.diatonic(n);
  }
  // procura a nota anterior nesta voz (ou na voz 1)
  const st = staffOf(g);
  for (const v of [S.cur.v || 0, 0]) {
    const tr = trk(g, v).measures;
    for (let m = S.cur.m; m >= 0; m--) {
      const evs = M.eventsWithTicks(tr[m]).filter((x) => m < S.cur.m || x.t < S.cur.t).reverse();
      const f = evs.find((x) => !x.ev.rest);
      if (f) return M.diatonic(f.ev.notes[f.ev.notes.length - 1]);
    }
  }
  return M.CLEF_CENTER[M.clefAt(st, S.cur.m)] ?? 34;
}

// ---------- entrada de notas ----------
function applyAlter(p) {
  if (S.alter != null) { p.alter = S.alter; S.alter = null; }
  return p;
}

function advanceInTrack(pos) {
  // próxima posição na mesma voz
  const ms = trk(pos.g, pos.v).measures;
  const x = M.eventAt(ms[pos.m], pos.t);
  if (!x) return normalizeCursor({ m: pos.m, t: pos.t });
  return normalizeCursor({ m: pos.m, t: x.t + x.len });
}

function enterNote(pitch, addToChord = false) {
  const g = S.cur.g, v = S.cur.v || 0;
  if (addToChord || S.chord) {
    const target = S.last && S.last.g === g ? S.last : null;
    const ev = getEv(target);
    if (ev && !ev.rest) {
      edit(() => {
        const e = getEv(target);
        let n = e.notes.find((q) => q.step === pitch.step && q.oct === pitch.oct);
        if (!n) { n = { ...pitch }; e.notes.push(n); M.sortNotes(e.notes); }
        S.last = { ...target, n: e.notes.indexOf(n) };
      });
      playPitch(pitch, g);
      return;
    }
  }
  const at = getEv(S.cur);
  if (at && at.tup) {
    // dentro de uma quiáltera: troca a figura mantendo a duração
    edit(() => {
      const e = getEv(S.cur);
      e.rest = false; e.notes = [{ ...pitch }];
      S.last = { ...S.cur, n: 0 };
      S.cur = advanceInTrack(S.cur);
      extendOpenSpanner();
    });
  } else {
    edit(() => {
      const ev = { rest: false, dur: S.dur, dots: S.dots, notes: [{ ...pitch }] };
      const start = { ...S.cur };
      const pos = M.writeAt(S.score, trk(g, v, true), start.m, start.t, ev);
      S.last = { g, v, m: start.m, t: start.t, n: 0 };
      S.cur = normalizeCursor(pos);
      extendOpenSpanner();
    });
  }
  playPitch(pitch, g);
  ensureVisible(S.cur.g, S.cur.m);
}

function enterRest() {
  const at = getEv(S.cur);
  edit(() => {
    if (at && at.tup) {
      const e = getEv(S.cur); e.rest = true; e.notes = [];
      S.cur = advanceInTrack(S.cur);
    } else {
      const pos = M.writeAt(S.score, trk(S.cur.g, S.cur.v, true), S.cur.m, S.cur.t, { rest: true, keep: true, dur: S.dur, dots: S.dots, notes: [] });
      S.cur = normalizeCursor(pos);
    }
    S.last = null;
  });
}

function letter(L, shift) {
  const g = S.cur.g;
  const fifths = kf(g, S.cur.m);
  let ref = refDia(g);
  if (shift && S.last) {
    const ev = getEv(S.last);
    if (ev && !ev.rest) ref = M.diatonic(ev.notes[ev.notes.length - 1]);
    let p = M.pitchFromLetter(L, ref, fifths);
    while (M.diatonic(p) <= ref) p = { ...p, oct: p.oct + 1 };
    return enterNote(applyAlter(p), true);
  }
  enterNote(applyAlter(M.pitchFromLetter(L, ref, fifths)));
}

function addInterval(n) {
  const tgt = target();
  const ev = getEv(tgt);
  if (!ev || ev.rest) return toast('Selecione uma nota primeiro');
  edit(() => {
    const e = getEv(tgt);
    const top = e.notes[e.notes.length - 1];
    const p = M.fromDiatonic(M.diatonic(top) + (n - 1), kf(tgt.g, tgt.m));
    if (!e.notes.some((q) => q.step === p.step && q.oct === p.oct)) e.notes.push(p);
    M.sortNotes(e.notes);
    tgt.n = e.notes.findIndex((q) => q.step === p.step && q.oct === p.oct);
    playPitch(p, tgt.g);
  });
}

function target() { return S.mode === 'input' ? S.last : S.sel; }

// ---------- faixa de seleção (compassos inteiros ou trecho de notas) ----------
// S.range = { g0, g1, m0, m1, t0?, t1? }: t0 = início no 1º compasso; t1 = fim (exclusivo) no último.
function inRangeT(m, t) {
  const r = S.range;
  if (!r || m < r.m0 || m > r.m1) return false;
  if (m === r.m0 && r.t0 != null && t < r.t0 - 0.01) return false;
  if (m === r.m1 && r.t1 != null && t >= r.t1 - 0.01) return false;
  return true;
}
const isFullMeasure = (m) => !S.range || ((m !== S.range.m0 || !S.range.t0) && (m !== S.range.m1 || S.range.t1 == null));
// Faixa entre duas posições {g, m, t, len}
function setRangeBetween(a, b) {
  const ka = a.m * 1e6 + a.t, kb = b.m * 1e6 + b.t;
  const [s, e] = ka <= kb ? [a, b] : [b, a];
  const endT = e.t + (e.len || 0);
  const r = { g0: Math.min(a.g, b.g), g1: Math.max(a.g, b.g), m0: s.m, m1: e.m };
  if (s.t > 0.01) r.t0 = s.t;
  if (endT < mlenAt(e.m) - 0.01) r.t1 = endT;
  S.range = r;
  S.rangeAnchor = { g: a.g, m: a.m, t: a.t, len: a.len || 0 };
  S.rangeEnd = { g: b.g, m: b.m, t: b.t, len: b.len || 0 };
}
function lenAt(pos) { const x = M.eventAt(trk(pos.g, pos.v || 0).measures[pos.m], pos.t); return x ? x.len : 0; }
// Shift + → / ←: estende a faixa nota a nota
function extendRange(dir) {
  // com uma faixa ativa, continua dela; senão começa da nota selecionada
  const active = S.range && S.rangeAnchor && S.rangeEnd;
  const base = active ? S.rangeEnd : S.sel ? { ...S.sel, len: lenAt(S.sel) } : null;
  if (!base) return;
  const anchor = active ? S.rangeAnchor : { ...S.sel, len: lenAt(S.sel) };
  const np = movePos({ g: base.g, v: 0, m: base.m, t: base.t }, dir);
  setRangeBetween(anchor, { ...np, len: lenAt(np) });
  S.sel = null;
  scheduleRender();
}

// Todas as notas/pausas afetadas: a faixa selecionada ou o alvo atual.
function targets(notesOnly = true) {
  if (S.range && S.mode === 'normal') {
    const out = [];
    for (let g = S.range.g0; g <= S.range.g1; g++) for (const v of [0, 1, 2, 3]) {
      const tr = trk(g, v).measures;
      for (let m = S.range.m0; m <= S.range.m1; m++) M.eventsWithTicks(tr[m]).forEach((x) => { if (inRangeT(m, x.t) && (!notesOnly || !x.ev.rest)) out.push({ g, v, m, t: x.t, n: null }); });
    }
    return out;
  }
  const t = target();
  return t && getEv(t) && (!notesOnly || !getEv(t).rest) ? [t] : [];
}

function shiftPitch(semis, octave = false) {
  const tgt = target();
  const ev = getEv(tgt);
  if (!ev || ev.rest) {
    if (S.range) return transpose(octave ? semis : semis);
    return;
  }
  edit(() => {
    const e = getEv(tgt);
    const notes = tgt.n != null && e.notes[tgt.n] ? [e.notes[tgt.n]] : e.notes;
    const ref = notes[0];
    for (const n of notes) {
      if (octave) n.oct += semis > 0 ? 1 : -1;
      else Object.assign(n, M.spell(M.pitchMidi(n) + semis, kf(tgt.g, tgt.m), semis > 0));
    }
    M.sortNotes(e.notes);
    if (tgt.n != null) tgt.n = e.notes.indexOf(ref);
    playEvent(notes.length === 1 ? { notes } : e, tgt.g);
  });
}

function setAccidental(alter) {
  const tgt = target();
  const ev = getEv(tgt);
  if (S.mode === 'input' && (!ev || ev.rest)) { S.alter = S.alter === alter ? null : alter; updateUI(); return; }
  if (!ev || ev.rest) return toast('Selecione uma nota');
  edit(() => {
    const e = getEv(tgt);
    const notes = tgt.n != null && e.notes[tgt.n] ? [e.notes[tgt.n]] : e.notes;
    notes.forEach((n) => { n.alter = alter; });
  });
  playEvent(getEv(tgt), tgt.g);
}

function setDuration(dur) {
  S.dur = dur;
  S.dots = 0; // como no MuseScore: escolher outra duração tira o ponto
  if (S.mode === 'normal' && S.sel) {
    const ev = getEv(S.sel);
    if (ev && ev.tup) toast('Notas de quiáltera mantêm a duração. Apague a quiáltera para mudar.');
    else if (ev) edit(() => M.changeDuration(S.score, trk(S.sel.g, S.sel.v), S.sel.m, S.sel.t, dur, 0));
  }
  updateUI();
}

function toggleDot() {
  S.dots = S.dots ? 0 : 1;
  if (S.mode === 'normal' && S.sel) {
    const ev = getEv(S.sel);
    if (ev && !ev.mr && !ev.tup) {
      S.dur = ev.dur;
      edit(() => M.changeDuration(S.score, trk(S.sel.g, S.sel.v), S.sel.m, S.sel.t, ev.dur, ev.dots ? 0 : 1));
      S.dots = ev.dots ? 0 : 1;
    }
  }
  updateUI();
}

function tie() {
  if (S.mode === 'input') {
    const ev = getEv(S.last);
    if (!ev || ev.rest) return toast('Insira uma nota antes da ligadura');
    edit(() => {
      getEv(S.last).tie = true;
      const notes = JSON.parse(JSON.stringify(getEv(S.last).notes));
      const start = { ...S.cur };
      const pos = M.writeAt(S.score, trk(S.cur.g, S.cur.v, true), start.m, start.t, { rest: false, dur: S.dur, dots: S.dots, notes });
      S.last = { ...start, n: null };
      S.cur = normalizeCursor(pos);
      extendOpenSpanner();
    });
  } else {
    const ev = getEv(S.sel);
    if (!ev || ev.rest) return;
    edit(() => { const e = getEv(S.sel); e.tie = !e.tie; });
  }
}

function repeatLast() {
  const ev = getEv(S.mode === 'input' ? S.last : S.sel);
  if (!ev || ev.rest) return;
  if (S.mode !== 'input') setMode('input');
  edit(() => {
    const start = { ...S.cur };
    const e = { rest: false, dur: ev.dur, dots: ev.dots, notes: JSON.parse(JSON.stringify(ev.notes)) };
    const pos = M.writeAt(S.score, trk(S.cur.g, S.cur.v, true), start.m, start.t, e);
    S.last = { ...start, n: null };
    S.cur = normalizeCursor(pos);
  });
  playEvent(ev, S.cur.g);
}

// Liga/desliga uma propriedade de lista (articulações, ornamentos) em todos os alvos
function toggleArt(a) {
  const list = targets();
  if (!list.length) return toast('Selecione uma nota');
  const allHave = list.every((p) => (getEv(p).art || []).includes(a));
  edit(() => {
    for (const p of list) {
      const e = getEv(p);
      e.art = (e.art || []).filter((x) => x !== a);
      if (!allHave) e.art.push(a);
      if (!e.art.length) delete e.art;
    }
  });
}
function setEvProp(key, val, notesOnly = true) {
  const list = targets(notesOnly);
  if (!list.length) return toast('Selecione uma nota');
  const same = list.every((p) => getEv(p)[key] === val);
  edit(() => { for (const p of list) { const e = getEv(p); if (same || val == null || val === '') delete e[key]; else e[key] = val; } });
}

function setDynamic(d) {
  const list = targets(false).slice(0, S.range ? 1 : 99);
  if (!list.length) return toast('Selecione uma nota');
  edit(() => { for (const p of list) { const e = getEv(p); if (!d || d === '-' || e.dyn === d) delete e.dyn; else e.dyn = d; } });
}

// ---------- vozes ----------
function setVoice(v) {
  if (S.mode === 'input') {
    S.voice = v;
    S.cur = { ...S.cur, v };
    S.last = null;
    scheduleRender();
    toast(`${VNAMES[v]} ativa`);
    return;
  }
  const tgt = S.sel;
  const ev = getEv(tgt);
  S.voice = v;
  if (!ev || ev.rest || (tgt.v || 0) === v) { updateUI(); return; }
  // move a nota selecionada para outra voz (como no MuseScore)
  edit(() => {
    const e = JSON.parse(JSON.stringify(getEv(tgt)));
    delete e.tup;
    M.writeAt(S.score, trk(tgt.g, v, true), tgt.m, tgt.t, e);
    const len = M.evLen(getEv(tgt));
    M.replaceRange(S.score, trk(tgt.g, tgt.v).measures[tgt.m], tgt.t, len, M.restsOf(len), !!tgt.v);
    S.sel = { ...tgt, v, n: null };
  });
}

// ---------- quiálteras ----------
function tuplet(n) {
  if (S.mode === 'input') {
    // no modo de notas, a quiáltera ocupa a duração escolhida (como no MuseScore)
    const L = M.evLen({ dur: S.dur, dots: S.dots });
    const ok = edit(() => {
      if (!M.createTuplet(S.score, trk(S.cur.g, S.cur.v, true), S.cur.m, S.cur.t, n, L)) return false;
      S.last = null;
    });
    if (ok === false) toast('Essa duração não permite essa quiáltera aqui. Escolha outra figura.');
    return;
  }
  if (!S.sel) return toast('Selecione uma nota ou pausa');
  const ok = edit(() => M.createTuplet(S.score, trk(S.sel.g, S.sel.v, true), S.sel.m, S.sel.t, n) || false);
  if (ok === false) toast('Essa duração não permite essa quiáltera (ou já é uma quiáltera).');
}

// ---------- notas de enfeite ----------
function addGrace(slash = true) {
  const list = targets();
  if (!list.length) return toast('Selecione uma nota');
  edit(() => {
    for (const p of list) {
      const e = getEv(p);
      const top = e.notes[e.notes.length - 1];
      const gp = M.fromDiatonic(M.diatonic(top) + 1, kf(p.g, p.m));
      e.grace = e.grace || [];
      e.grace.push({ notes: [gp], slash });
    }
  });
}
function graceShift(d) {
  const list = targets().filter((p) => getEv(p).grace && getEv(p).grace.length);
  if (!list.length) return toast('Selecione uma nota com nota de enfeite');
  edit(() => { for (const p of list) { const gr = getEv(p).grace; const last = gr[gr.length - 1]; last.notes = last.notes.map((q) => M.fromDiatonic(M.diatonic(q) + d, kf(p.g, p.m))); } });
  const gr = getEv(list[0]).grace; playPitch(gr[gr.length - 1].notes[0], list[0].g);
}

// ---------- linhas (ligadura de expressão, crescendo, 8va…) ----------
function nextPos(pos, notesOnly) {
  let p = pos;
  for (let k = 0; k < 500; k++) {
    const np = movePos(p, 1);
    if (np.m === p.m && Math.abs(np.t - p.t) < 0.01) return null;
    p = np;
    if (!notesOnly || !getEv(p).rest) return p;
  }
  return null;
}
// Modo Notas (como no MuseScore): a ligadura começa na nota atual e vai até as próximas notas escritas;
// tocar de novo em ⌒ (ou S) termina.
function extendOpenSpanner() {
  if (!S.openSpanner || !S.last) return;
  const sp = (S.score.spanners || []).find((x) => x.id === S.openSpanner);
  if (!sp) { S.openSpanner = null; return; }
  if (sp.g !== S.last.g || (sp.v || 0) !== (S.last.v || 0)) return;
  if (S.last.m * 1e5 + S.last.t > sp.a.m * 1e5 + sp.a.t) sp.b = { m: S.last.m, t: S.last.t };
}
function addSpanner(type) {
  const made = [];
  const adjusted = [];
  if (S.mode === 'input' && !S.range) {
    if (S.openSpanner) {
      const open = (S.score.spanners || []).find((x) => x.id === S.openSpanner);
      S.openSpanner = null;
      if (open && open.a.m === open.b.m && open.a.t === open.b.t) edit(() => { S.score.spanners = S.score.spanners.filter((x) => x.id !== open.id); });
      toast(open && open.type === 'slur' ? 'Ligadura terminada' : 'Linha terminada');
      if (!open || open.type === type) { scheduleRender(); return; }
    }
    const t = S.last;
    if (!t || !getEv(t) || getEv(t).rest) return toast('Escreva a primeira nota da ligadura e toque em ⌒ (ou S)');
    const sp = { id: M.uid(), type, g: t.g, v: t.v || 0, a: { m: t.m, t: t.t }, b: { m: t.m, t: t.t } };
    edit(() => { S.score.spanners = S.score.spanners || []; S.score.spanners.push(sp); });
    S.openSpanner = sp.id;
    toast((type === 'slur' ? 'Ligadura começou' : 'Linha começou') + ': as próximas notas entram nela. Toque de novo para terminar.', 3500);
    scheduleRender();
    return;
  }
  if (S.range && S.mode === 'normal') {
    const r = S.range;
    for (let g = r.g0; g <= r.g1; g++) {
      const first = M.eventsWithTicks(trk(g, 0).measures[r.m0]);
      const last = M.eventsWithTicks(trk(g, 0).measures[r.m1]);
      if (!first.length || !last.length) continue;
      // só as notas selecionadas (não o compasso inteiro)
      const a0 = r.t0 != null ? (first.find((x) => x.t >= r.t0 - 0.01) || first[0]) : first[0];
      const inEnd = r.t1 != null ? last.filter((x) => x.t < r.t1 - 0.01) : last;
      const b0 = inEnd.length ? inEnd[inEnd.length - 1] : last[last.length - 1];
      const a = { m: r.m0, t: a0.t }, b = { m: r.m1, t: b0.t };
      // já tem uma ligadura/linha igual nessas notas: ajusta o tamanho dela em vez de criar outra
      const key = (p) => p.m * 1e5 + p.t;
      const old = (S.score.spanners || []).find((sp) => sp.type === type && sp.g === g && (sp.v || 0) === 0 && key(sp.a) <= key(b) && key(sp.b) >= key(a));
      if (old) adjusted.push({ id: old.id, a, b });
      else made.push({ id: M.uid(), type, g, v: 0, a, b });
    }
  } else {
    const t = target();
    if (!t || !getEv(t)) return toast('Selecione a nota inicial (ou uma faixa de compassos)');
    const end = nextPos({ g: t.g, v: t.v || 0, m: t.m, t: t.t }, type === 'slur' || type === 'gliss') || t;
    made.push({ id: M.uid(), type, g: t.g, v: t.v || 0, a: { m: t.m, t: t.t }, b: { m: end.m, t: end.t } });
  }
  if (!made.length && !adjusted.length) return;
  edit(() => {
    S.score.spanners = S.score.spanners || [];
    S.score.spanners.push(...made);
    for (const ad of adjusted) { const sp = S.score.spanners.find((x) => x.id === ad.id); if (sp) { sp.a = ad.a; sp.b = ad.b; } }
  });
  S.selSpanner = (made[made.length - 1] || adjusted[adjusted.length - 1]).id;
  if (adjusted.length && !made.length) toast(type === 'slur' ? 'Ligadura ajustada às notas selecionadas' : 'Linha ajustada à seleção');
  else if (!S.range) toast('Toque na última nota para ajustar o tamanho (ou Shift + → / ←)', 3500);
  scheduleRender();
}
/** Com uma linha recém-criada selecionada, tocar numa nota da mesma pauta move o fim (ou o começo) até ela. */
function adjustSpannerTo(g, v, m, t) {
  const sp = (S.score.spanners || []).find((s) => s.id === S.selSpanner);
  if (!sp || sp.g !== g || (sp.v || 0) !== (v || 0)) return false;
  const key = (p) => p.m * 1e5 + p.t, x = m * 1e5 + t;
  if (x === key(sp.a) || x === key(sp.b)) { S.selSpanner = null; return false; }
  edit(() => {
    const s = S.score.spanners.find((y) => y.id === sp.id);
    if (x < key(s.a)) s.a = { m, t }; else s.b = { m, t };
  });
  S.selSpanner = null; // pronto; para ajustar de novo, selecione as notas e toque na ligadura
  toast(sp.type === 'slur' ? 'Ligadura ajustada' : 'Linha ajustada');
  return true;
}
function extendSpanner(dir) {
  const sp = (S.score.spanners || []).find((s) => s.id === S.selSpanner);
  if (!sp) return false;
  const np = movePos({ g: sp.g, v: sp.v || 0, m: sp.b.m, t: sp.b.t }, dir);
  if (!np || (np.m * 1e5 + np.t) < (sp.a.m * 1e5 + sp.a.t)) return true;
  edit(() => { const s = S.score.spanners.find((x) => x.id === S.selSpanner); s.b = { m: np.m, t: np.t }; });
  return true;
}
function removeSpanners() {
  const sp = S.score.spanners || [];
  let keep;
  if (S.selSpanner) keep = sp.filter((s) => s.id !== S.selSpanner);
  else if (S.range) keep = sp.filter((s) => !(s.g >= S.range.g0 && s.g <= S.range.g1 && s.a.m <= S.range.m1 && s.b.m >= S.range.m0));
  else {
    const t = target();
    if (!t) return toast('Selecione a nota onde a linha começa');
    const x = t.m * 1e5 + t.t;
    keep = sp.filter((s) => !(s.g === t.g && x >= s.a.m * 1e5 + s.a.t && x <= s.b.m * 1e5 + s.b.t));
  }
  if (keep.length === sp.length) return toast('Nenhuma linha encontrada aqui');
  edit(() => { S.score.spanners = keep; });
  S.selSpanner = null;
}

// ---------- propriedades de compasso ----------
function measureSel() {
  const r = selRangeMeasures();
  if (!r) { toast('Selecione um compasso'); return null; }
  return r;
}
function toggleMprop(key, val, which = 'first') {
  const r = measureSel();
  if (!r) return;
  const m = which === 'last' ? r[1] : r[0];
  const cur = M.mprops(S.score, m)[key];
  edit(() => M.setMprop(S.score, m, key, cur === val ? undefined : val));
}
function setVolta(lab) {
  const r = measureSel();
  if (!r) return;
  const same = M.mprops(S.score, r[0]).volta === lab;
  edit(() => {
    for (let m = r[0]; m <= r[1]; m++) { M.setMprop(S.score, m, 'volta', same ? undefined : lab); M.setMprop(S.score, m, 'voltaNew', undefined); }
    if (!same) M.setMprop(S.score, r[0], 'voltaNew', true);
  });
}
function setClefChange(clef) {
  const pos = S.mode === 'input' ? S.cur : S.sel || (S.range ? { g: S.range.g0, m: S.range.m0 } : null);
  if (!pos) return toast('Selecione uma nota ou compasso');
  edit(() => {
    const st = staffOf(pos.g);
    if (pos.m === 0) { st.clef = clef; if (st.clefCh) delete st.clefCh[0]; return; }
    st.clefCh = st.clefCh || {};
    if (M.clefAt(st, pos.m - 1) === clef) delete st.clefCh[pos.m]; else st.clefCh[pos.m] = clef;
  });
}
function openKeyChange() {
  const r = measureSel();
  if (!r) return;
  const f = $('#dlgKey form');
  f.key.value = String(M.keyAt(S.score, r[0]));
  $('#dlgKey').dataset.m = r[0];
  $('#dlgKey').showModal();
}

// ---------- seleção / navegação ----------
function allPositions(g, v = 0) {
  const out = [];
  trk(g, v).measures.forEach((meas, m) => M.eventsWithTicks(meas).forEach((x) => out.push({ g, v, m, t: x.t })));
  return out;
}
function movePos(pos, dir) {
  const v = pos.v || 0;
  const list = allPositions(pos.g, v);
  if (!list.length) return { ...pos };
  let i = list.findIndex((p) => p.m === pos.m && Math.abs(p.t - pos.t) < 0.01);
  if (i < 0) {
    // voz vazia neste ponto: procura a próxima/anterior posição existente
    const key = pos.m * 1e5 + pos.t;
    i = dir > 0 ? list.findIndex((p) => p.m * 1e5 + p.t > key) : (() => { let j = -1; list.forEach((p, k) => { if (p.m * 1e5 + p.t < key) j = k; }); return j; })();
    if (i < 0) return { ...pos };
    return list[i];
  }
  const j = Math.max(0, Math.min(list.length - 1, i + dir));
  return list[j];
}
function arrow(dir) {
  if (S.mode === 'input') {
    if (!getEv(S.cur) && S.cur.v) {
      // voz ainda vazia neste compasso: anda pelas posições da voz 1
      const p = movePos({ ...S.cur, v: 0 }, dir);
      S.cur = { ...p, v: S.cur.v };
    } else S.cur = { ...movePos(S.cur, dir), v: S.cur.v || 0 };
    S.last = null;
    scheduleRender();
  } else if (S.sel) {
    S.sel = { ...movePos(S.sel, dir), n: null };
    S.range = null;
    playEvent(getEv(S.sel), S.sel.g);
    scheduleRender();
    ensureVisible(S.sel.g, S.sel.m);
  }
}
function moveStaff(dir) {
  const ng = staves().length;
  if (S.view != null) {
    const pos = S.mode === 'input' ? S.cur : S.sel;
    if (pos) { const ng2 = pos.g + dir; if (ng2 < 0 || ng2 >= ng || staves()[ng2].p !== S.view) return; }
  }
  if (S.mode === 'input') {
    S.cur = { g: Math.max(0, Math.min(ng - 1, S.cur.g + dir)), v: S.cur.v || 0, m: S.cur.m, t: 0 };
    S.last = null;
  } else if (S.sel) {
    const g = Math.max(0, Math.min(ng - 1, S.sel.g + dir));
    const c = M.eventCovering(trk(g, 0).measures[S.sel.m], S.sel.t) || { t: 0 };
    S.sel = { g, v: 0, m: S.sel.m, t: c.t, n: null };
  }
  scheduleRender();
}

function deleteSel() {
  if (S.selSpanner && S.mode === 'normal') { removeSpanners(); return; }
  if (S.mode === 'input') {
    // Backspace: apaga a última nota e volta o cursor
    if (S.last) {
      const L = S.last;
      edit(() => {
        const ev = getEv(L);
        if (ev && ev.tup) { ev.rest = true; ev.notes = []; }
        else if (ev) M.replaceRange(S.score, trk(L.g, L.v).measures[L.m], L.t, M.evLen(ev), M.restsOf(M.evLen(ev)), !!L.v);
        S.cur = { g: L.g, v: L.v || 0, m: L.m, t: L.t };
        S.last = null;
      });
    } else arrow(-1);
    return;
  }
  if (S.range) {
    const r = S.range;
    edit(() => {
      for (let g = r.g0; g <= r.g1; g++) {
        const st = staffOf(g);
        for (let m = r.m0; m <= r.m1; m++) {
          if (isFullMeasure(m)) {
            st.measures[m] = [M.measureRestAt(S.score, m)];
            if (st.voices) for (const v in st.voices) st.voices[v][m] = [];
            continue;
          }
          const a = m === r.m0 && r.t0 != null ? r.t0 : 0;
          const b = m === r.m1 && r.t1 != null ? r.t1 : mlenAt(m);
          const tracks = [[0, st.measures]].concat(Object.entries(st.voices || {}).map(([v, tr]) => [+v, tr]));
          for (const [v, tr] of tracks) {
            if (!tr[m] || !tr[m].length) continue;
            M.replaceRange(S.score, tr[m], a, b - a, M.restsOf(Math.round(b - a)), !!v);
          }
        }
      }
    });
    return;
  }
  const ev = getEv(S.sel);
  if (!ev) return;
  edit(() => {
    const e = getEv(S.sel);
    if (!e.rest && S.sel.n != null && e.notes.length > 1) { e.notes.splice(S.sel.n, 1); S.sel.n = null; return; }
    if (e.tup) {
      // apagar uma pausa de quiáltera desfaz a quiáltera inteira
      if (e.rest) {
        const ms = trk(S.sel.g, S.sel.v).measures[S.sel.m];
        const grp = M.eventsWithTicks(ms).filter((x) => x.ev.tup && x.ev.tup.id === e.tup.id);
        const len = grp.reduce((a, x) => a + x.len, 0);
        M.replaceRange(S.score, ms, grp[0].t, len, M.restsOf(Math.round(len)), !!S.sel.v);
        S.sel.t = grp[0].t;
      } else { e.rest = true; e.notes = []; delete e.art; delete e.grace; }
      return;
    }
    if (e.rest) {
      if (e.dyn || e.harm || e.text) { delete e.dyn; delete e.harm; delete e.text; return; }
      if (S.sel.v) { trk(S.sel.g, S.sel.v).measures[S.sel.m].length = 0; S.sel = null; return; }
      return false;
    }
    const len = M.evLen(e);
    M.replaceRange(S.score, trk(S.sel.g, S.sel.v).measures[S.sel.m], S.sel.t, len, [{ rest: true, dur: e.dur, dots: e.dots, notes: [] }], !!S.sel.v);
    if (!getEv(S.sel)) S.sel = S.sel.v ? null : { ...S.sel, t: 0 };
  });
}

function selRangeMeasures() {
  if (S.range) return [S.range.m0, S.range.m1];
  const p = S.mode === 'input' ? S.cur : S.sel;
  return p ? [p.m, p.m] : null;
}

function copy() {
  if (S.range && (S.range.t0 != null || S.range.t1 != null)) {
    // trecho de notas: guarda a sequência de cada pauta (voz 1)
    const r = S.range;
    const data = [];
    for (let g = r.g0; g <= r.g1; g++) {
      const seq = [];
      for (let m = r.m0; m <= r.m1; m++) M.eventsWithTicks(trk(g, 0).measures[m]).forEach((x) => {
        if (!inRangeT(m, x.t)) return;
        const e = JSON.parse(JSON.stringify(x.ev));
        if (e.mr) { seq.push(...M.restsOf(e.dur)); return; }
        delete e.tup;
        seq.push(e);
      });
      data.push(seq);
    }
    S.clip = { kind: 'events', data };
    return toast(`Copiado: ${data[0].length} nota(s)/pausa(s)`);
  }
  if (S.range) {
    const r = S.range;
    const data = [];
    for (let g = r.g0; g <= r.g1; g++) {
      const st = staffOf(g);
      const voices = {};
      if (st.voices) for (const v in st.voices) voices[v] = st.voices[v].slice(r.m0, r.m1 + 1);
      data.push({ ms: st.measures.slice(r.m0, r.m1 + 1), voices });
    }
    S.clip = { kind: 'measures', data: JSON.parse(JSON.stringify(data)), timeNum: S.score.timeNum, timeDen: S.score.timeDen };
    toast(`Copiado: ${r.m1 - r.m0 + 1} compasso(s)`);
  } else {
    const ev = getEv(target());
    if (!ev) return toast('Selecione algo para copiar');
    S.clip = { kind: 'event', data: JSON.parse(JSON.stringify(ev)) };
    toast('Nota copiada');
  }
}
function paste() {
  if (!S.clip) return toast('Nada para colar');
  const pos = S.mode === 'input' ? S.cur : S.sel || (S.range ? { g: S.range.g0, v: 0, m: S.range.m0, t: 0 } : null);
  if (!pos) return toast('Selecione onde colar');
  if (S.clip.kind === 'events') {
    edit(() => {
      const ng = staves().length;
      let endPos = null;
      S.clip.data.forEach((seq, k) => {
        const g = pos.g + k;
        if (g >= ng) return;
        let p = { m: pos.m, t: pos.t };
        for (const e of seq) {
          p = M.writeAt(S.score, trk(g, k === 0 ? pos.v || 0 : 0, true), p.m, p.t, JSON.parse(JSON.stringify(e)));
          if (p.t >= mlenAt(p.m) - 0.01) p = { m: p.m + 1, t: 0 };
        }
        if (k === 0) endPos = p;
      });
      if (S.mode === 'input' && endPos) { S.cur = normalizeCursor(endPos); S.last = null; }
    });
    return;
  }
  if (S.clip.kind === 'measures') {
    if (S.clip.timeNum !== S.score.timeNum || S.clip.timeDen !== S.score.timeDen) return toast('A fórmula de compasso é diferente');
    edit(() => {
      const ng = staves().length;
      S.clip.data.forEach((d, k) => {
        const g = pos.g + k;
        if (g >= ng) return;
        d.ms.forEach((meas, j) => {
          const m = pos.m + j;
          while (nMeasures() <= m) M.appendMeasures(S.score, 1);
          staffOf(g).measures[m] = JSON.parse(JSON.stringify(meas));
          for (const v of [1, 2, 3]) {
            const src = d.voices[v] && d.voices[v][j];
            if (src && src.length) trk(g, v, true).measures[m] = JSON.parse(JSON.stringify(src));
            else if (staffOf(g).voices && staffOf(g).voices[v]) staffOf(g).voices[v][m] = [];
          }
        });
      });
      S.range = { g0: pos.g, g1: Math.min(ng - 1, pos.g + S.clip.data.length - 1), m0: pos.m, m1: pos.m + S.clip.data[0].ms.length - 1 };
    });
  } else {
    edit(() => {
      const e = JSON.parse(JSON.stringify(S.clip.data));
      delete e.mr; delete e.tup;
      if (S.clip.data.mr) Object.assign(e, { dur: 1920, dots: 0 });
      const p = M.writeAt(S.score, trk(pos.g, pos.v, true), pos.m, pos.t, e);
      if (S.mode === 'input') { S.last = { ...pos, n: null }; S.cur = normalizeCursor(p); }
    });
  }
}

function transpose(semis, newKey = null, steps = null) {
  const r = S.range;
  edit(() => {
    if (newKey != null && !r) {
      // armaduras: a principal e as mudanças no meio da peça andam juntas
      const delta = newKey - S.score.keyFifths;
      S.score.keyFifths = newKey;
      (S.score.mp || []).forEach((p) => { if (p && p.key != null) p.key = M.normFifths(p.key + delta); });
    }
    staves().forEach(({ staff }, g) => {
      if (r && (g < r.g0 || g > r.g1)) return;
      [staff.measures, ...Object.values(staff.voices || {})].forEach((tr) => tr.forEach((meas, m) => {
        if (r && (m < r.m0 || m > r.m1)) return;
        M.eventsWithTicks(meas).forEach(({ ev, t }) => { if (!ev.rest && (!r || inRangeT(m, t))) M.transposeEvent(ev, semis, kf(g, m), steps); });
      }));
    });
  });
  toast(r ? 'Seleção transposta' : 'Partitura transposta');
}

// Janela "Transpor" (como no MuseScore): para um tom ou por intervalo
const INTERVALS = [[1, '2ª menor'], [2, '2ª maior'], [3, '3ª menor'], [4, '3ª maior'], [5, '4ª justa'], [6, 'Trítono'], [7, '5ª justa'], [8, '6ª menor'], [9, '6ª maior'], [10, '7ª menor'], [11, '7ª maior'], [12, 'Oitava']];
// Bateria: cada botão é uma peça (posição fixa na pauta de percussão)
function drumPiece(key) {
  const p = { step: key[0], oct: +key.slice(1), alter: 0 };
  const g = S.mode === 'input' ? S.cur.g : S.sel ? S.sel.g : null;
  if (g == null) return toast('Toque em "Notas" e escolha a duração, ou selecione uma nota da bateria');
  if (partOf(g).inst !== 'drumset') return toast('Essa pauta não é de bateria');
  if (S.mode === 'input') return enterNote(p, S.chord);
  const ev = getEv(S.sel);
  if (!ev) return;
  edit(() => {
    const e = getEv(S.sel);
    const i = e.notes.findIndex((q) => q.step === p.step && q.oct === p.oct);
    if (e.rest) { e.rest = false; e.notes = [p]; delete e.mr; }
    else if (i >= 0) { if (e.notes.length > 1) e.notes.splice(i, 1); }
    else { e.notes.push(p); M.sortNotes(e.notes); }
  });
  playTone(DRUMS.find((d) => d.key === key).gm, 'drums', 0, 0.3, 0.8);
}

// Troca de instrumento no meio da peça (muda o som a partir da nota)
function openInstChange() {
  const t = target();
  if (!getEv(t)) return toast('Selecione a nota onde o instrumento muda');
  const sel = $('#dlgInstCh select');
  if (!sel.options.length) {
    sel.innerHTML = '<option value="">(voltar ao original / remover)</option>' + FAMILIES.map((f) => `<optgroup label="${f.name}">` + INSTRUMENTS.filter((i) => i.family === f.id).map((i) => `<option value="${i.id}">${i.name}</option>`).join('') + '</optgroup>').join('');
  }
  sel.value = getEv(t).instCh || '';
  $('#dlgInstCh').showModal();
}

function openTranspose() {
  const f = $('#dlgTranspose form');
  if (!f.interval.options.length) f.interval.innerHTML = INTERVALS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
  f.key.value = String(S.score.keyFifths);
  $('#trScope').textContent = S.range ? `Vale para a seleção (compassos ${S.range.m0 + 1}–${S.range.m1 + 1}).` : 'Vale para a partitura inteira (selecione compassos antes para transpor só um trecho).';
  $('#dlgTranspose').showModal();
}
function applyTransposeDialog() {
  const f = $('#dlgTranspose form');
  const tonic = (fifths) => (((fifths * 7) % 12) + 12) % 12;
  let semis, newKey = null;
  if (f.mode.value === 'key') {
    const from = S.range ? M.keyAt(S.score, S.range.m0) : S.score.keyFifths;
    const to = +f.key.value;
    let d = (tonic(to) - tonic(from) + 12) % 12;
    if (f.dir.value === 'down') d = d ? d - 12 : 0;
    else if (f.dir.value === 'near' && d > 6) d -= 12;
    semis = d;
    newKey = to;
    var steps = M.stepsFor(semis, ((M.tonicLetter(to) - M.tonicLetter(from)) % 7 + 7) % 7);
  } else {
    semis = +f.interval.value * (f.dir.value === 'down' ? -1 : 1);
    newKey = M.normFifths(S.score.keyFifths + M.fifthsOf(semis));
    var steps = M.intervalSteps(semis);
  }
  if (!f.keys.checked) newKey = null;
  transpose(semis, newKey, steps);
}

// X: inverte a haste · J: troca a grafia (enarmonia)
const STAFF_MID = { treble: 34, treble8: 34, bass: 22, alto: 28, tenor: 26, percussion: 34 };
function flipStem() {
  if (S.selSpanner && S.mode === 'normal') {
    const sp = (S.score.spanners || []).find((x) => x.id === S.selSpanner);
    const hit = S.layout && (S.layout.spanHits || []).find((h) => h.id === S.selSpanner);
    if (sp && sp.type === 'slur') { edit(() => { const s = S.score.spanners.find((x) => x.id === sp.id); s.up = !(hit ? hit.up : true); delete s.bow; }); S.selSpanner = sp.id; return; }
  }
  const list = targets();
  if (!list.length) return toast('Selecione uma nota');
  edit(() => {
    for (const p of list) {
      const e = getEv(p);
      if (e.stem) e.stem = -e.stem;
      else {
        const top = Math.max(...e.notes.map(M.diatonic)), bottom = Math.min(...e.notes.map(M.diatonic));
        const mid = STAFF_MID[M.clefAt(staffOf(p.g), p.m)] ?? 34;
        e.stem = top - mid > mid - bottom ? 1 : -1; // automático seria para baixo → força para cima (e vice-versa)
      }
    }
  });
}
function respell() {
  const list = targets();
  if (!list.length) return toast('Selecione uma nota');
  edit(() => {
    for (const p of list) {
      const e = getEv(p);
      const notes = p.n != null && e.notes[p.n] ? [e.notes[p.n]] : e.notes;
      for (const n of notes) {
        const alts = M.enharmonics(n);
        const i = alts.findIndex((a) => a.step === n.step && a.oct === n.oct && a.alter === n.alter);
        Object.assign(n, alts[(i + 1) % alts.length]);
      }
      M.sortNotes(e.notes);
    }
  });
  const ev = getEv(target());
  if (ev && !ev.rest) toast(ev.notes.map(M.pitchName).join(' + '));
}

// ---------- textos: letra, cifra, texto de expressão, dedilhado, ensaio, andamento ----------
const TEXT_KINDS = {
  lyric: { title: 'Letra', hint: 'Espaço ou Enter = próxima nota · ↓ / ↑ = verso de baixo / de cima. Use hífen no fim da sílaba (ex.: "can-").', key: 'lyric', next: true },
  harm: { title: 'Cifra (ex.: C, Am7, G/B)', hint: 'Enter = próxima nota.', key: 'harm', next: true },
  text: { title: 'Texto de expressão (ex.: dolce, pizz., arco)', hint: 'Aparece acima da pauta.', key: 'text' },
  fing: { title: 'Dedilhado (ex.: 1, 2, 3)', hint: 'Enter = próxima nota.', key: 'fing', next: true },
  diagram: { title: 'Diagrama de acorde para violão (ex.: Am, G7, F#m, Bbmaj7)', hint: 'Enter = próxima nota. Aparece acima da pauta.', key: 'diagram', next: true },
  fig: { title: 'Baixo cifrado (ex.: 6, 6 4, 7, #)', hint: 'Separe com espaço para empilhar (6 4). Enter = próxima nota.', key: 'fig', next: true },
  reh: { title: 'Marca de ensaio (ex.: A, B, Refrão)', hint: 'Fica no início do compasso.', mprop: 'reh' },
  tempoText: { title: 'Indicação de andamento (ex.: Allegro, Adagio)', hint: 'Fica no início do compasso.', mprop: 'tempoText' },
  bpm: { title: 'Metrônomo: semínimas por minuto (ex.: 120)', hint: 'Muda o andamento a partir deste compasso.', mprop: 'bpm', number: true },
};
let textKind = 'lyric';
let textSel = null; // nota onde a janela de texto está escrevendo (não muda se a seleção mudar)
let textVerse = 0;
const getLyric = (e, k) => (k === 0 ? e.lyric || '' : (e.lyrics && e.lyrics[k]) || '');
function setLyric(e, k, val) {
  if (k === 0) { if (val) e.lyric = val; else delete e.lyric; return; }
  e.lyrics = e.lyrics || [];
  e.lyrics[k] = val || '';
  while (e.lyrics.length && !e.lyrics[e.lyrics.length - 1]) e.lyrics.pop();
  if (!e.lyrics.length) delete e.lyrics;
}
function setVerse(k) {
  textVerse = Math.max(0, Math.min(5, k));
  $('#verseLabel').textContent = `Verso ${textVerse + 1}`;
  $('#textInput').value = currentText();
}
let textMeasure = 0;
function openText(kind) {
  const k = TEXT_KINDS[kind];
  textKind = kind;
  if (k.mprop) {
    const r = measureSel();
    if (!r) return;
    textMeasure = r[0];
    $('#textInput').value = M.mprops(S.score, textMeasure)[k.mprop] ?? (kind === 'reh' ? nextRehearsal() : '');
  } else {
    const tgt = target();
    if (!getEv(tgt)) return toast('Selecione uma nota primeiro');
    if (S.mode === 'input') { S.sel = { ...tgt }; setMode('normal'); }
    S.range = null;
    textSel = { ...S.sel };
    if (kind === 'lyric') textVerse = 0;
    $('#textInput').value = kind === 'lyric' ? getLyric(getEv(S.sel), textVerse) : getEv(S.sel)[k.key] || '';
  }
  $('#verseBox').hidden = kind !== 'lyric';
  if (kind === 'lyric') $('#verseLabel').textContent = `Verso ${textVerse + 1}`;
  $('#textTitle').textContent = k.title;
  $('#textHint').textContent = k.hint;
  $('[value="next"]', $('#textForm')).textContent = k.next ? 'Próxima nota ▶' : 'OK';
  const d = $('#dlgText');
  if (!d.open) d.showModal();
  $('#textInput').focus();
  $('#textInput').select();
}
function nextRehearsal() {
  const used = (S.score.mp || []).map((p) => p && p.reh).filter(Boolean);
  for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') if (!used.includes(c)) return c;
  return '';
}
function currentText() {
  const k = TEXT_KINDS[textKind];
  if (k.mprop) return String(M.mprops(S.score, textMeasure)[k.mprop] ?? '');
  if (textKind === 'lyric') return getLyric(getEv(textSel) || {}, textVerse);
  return (getEv(textSel) || {})[k.key] || '';
}
function applyText(val) {
  const k = TEXT_KINDS[textKind];
  if (k.mprop) {
    const v = k.number ? (val ? Math.max(20, Math.min(400, Math.round(+val) || 0)) || undefined : undefined) : val;
    edit(() => M.setMprop(S.score, textMeasure, k.mprop, v));
    return;
  }
  edit(() => {
    const e = getEv(textSel);
    if (!e) return false;
    if (textKind === 'lyric') return setLyric(e, textVerse, val);
    if (val) e[k.key] = val; else delete e[k.key];
  });
}
function nextTextTarget() {
  if (!TEXT_KINDS[textKind].next) return false;
  let p = textSel;
  for (let k = 0; k < 2000; k++) {
    const np = movePos(p, 1);
    if (np.m === p.m && Math.abs(np.t - p.t) < 0.01) return false;
    p = np;
    const ev = getEv(p);
    if (textKind === 'harm' || (ev && !ev.rest)) { S.sel = { ...p, n: null }; textSel = { ...S.sel }; scheduleRender(); ensureVisible(p.g, p.m); return true; }
  }
  return false;
}

// ---------- reprodução ----------
// Durante a reprodução a partitura fica livre: dá para rolar, tocar em notas e editar.
// Se você rolar com o dedo, a tela para de seguir a música (botão "Seguir" volta a acompanhar).
let follow = true, autoScrollAt = 0, playM = 0;
function setFollow(v) {
  follow = v;
  $('#followBtn').hidden = v || !player.playing;
}
function togglePlay() {
  if (player.playing) { stopPlay(); return; }
  let from = 0;
  if (S.range) from = S.range.m0;
  else if (S.mode === 'input') from = S.cur.m;
  else if (S.sel) from = S.sel.m;
  startPlay(from);
}
function startPlay(from) {
  ensureAudio();
  const btn = $('[data-cmd="play"]');
  playM = from;
  setFollow(true);
  player.start(S.score, from, (m, tick) => {
    playM = m;
    if (!S.layout) return;
    const ph = drawPlayhead(S.layout, m, tick);
    if (ph && follow) {
      const wrap = $('#scoreWrap');
      const svgTop = S.layout.svg.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
      const y = svgTop + ph.y * S.layout.zoom;
      if (y < 0 || y > wrap.clientHeight - 120) { autoScrollAt = performance.now(); wrap.scrollTop += y - 60; }
    }
  }, stopPlay, {
    only: S.view,
    metronome: store.get('mvcp-metro', false),
    countIn: store.get('mvcp-countin', false),
    onLoading: (msg) => toast(msg, 4000),
  }).catch(() => { toast('Não foi possível tocar'); stopPlay(); });
  btn.classList.add('on');
  btn.textContent = '❚❚';
}
/** Toca de novo a partir de outro compasso (tocou numa nota, trocou a parte…) sem parar a música. */
function replayFrom(m) {
  if (!player.playing) return;
  player.stop();
  startPlay(m);
}
function stopPlay() {
  player.stop();
  if ($('#followBtn')) $('#followBtn').hidden = true;
  $('[data-cmd="play"]').classList.remove('on');
  $('[data-cmd="play"]').textContent = '▶';
  const ph = S.layout && S.layout.overlay.querySelector('.playhead');
  if (ph) ph.remove();
}

/** Salvar (Ctrl+S): grava no aparelho e, com o Drive conectado, atualiza o MESMO arquivo no Drive. */
async function saveNow() {
  flush();
  if (Drive.isEnabled()) {
    toast('Salvando no Drive…');
    await new Promise((r) => setTimeout(r, 150)); // deixa o salvamento no aparelho terminar
    await Drive.syncNow();
    const st = Drive.getStatus();
    toast(st.state === 'ok' ? 'Salvo no aparelho e no Drive' : st.state === 'offline' ? 'Salvo no aparelho. Vai para o Drive quando a internet voltar' : 'Salvo no aparelho. Drive: ' + (st.message || 'toque em ☁ Drive para conectar'), 3500);
    return;
  }
  if (S.fileHandle) { saveFile('mvcp'); return; }
  toast('Salvo neste aparelho. Para guardar no Google Drive, conecte em Arquivo → Sincronizar com o Google Drive', 4000);
}

// ---------- mixer (volume, mudo, solo, metrônomo) ----------
function openMixer() {
  const box = $('#mixParts');
  box.innerHTML = '';
  const mix = (S.score.mix ||= {});
  const changed = () => { player.setMix(S.score); autosave(); };
  S.score.parts.forEach((p) => {
    const m = (mix[p.id] ||= {});
    const row = document.createElement('div');
    row.className = 'mix-row';
    row.innerHTML = `<span class="mix-name"></span><input type="range" min="0" max="150" step="1" aria-label="Volume"><span class="mix-val"></span>
      <button type="button" class="tool mix-m" title="Mudo">M</button><button type="button" class="tool mix-s" title="Solo">S</button>`;
    row.querySelector('.mix-name').textContent = p.name;
    const r = row.querySelector('input'), val = row.querySelector('.mix-val');
    const mb = row.querySelector('.mix-m'), sb = row.querySelector('.mix-s');
    const sync = () => { r.value = Math.round((m.vol == null ? 1 : m.vol) * 100); val.textContent = r.value + '%'; mb.classList.toggle('on', !!m.mute); sb.classList.toggle('on', !!m.solo); };
    r.addEventListener('input', () => { m.vol = r.value / 100; sync(); changed(); });
    mb.addEventListener('click', () => { m.mute = !m.mute; sync(); changed(); });
    sb.addEventListener('click', () => { m.solo = !m.solo; sync(); changed(); });
    sync();
    box.appendChild(row);
  });
  const f = $('#dlgMixer form');
  f.master.value = Math.round(store.get('mvcp-master', 0.8) * 100);
  f.metro.checked = store.get('mvcp-metro', false);
  f.countin.checked = store.get('mvcp-countin', false);
  f.realistic.checked = isRealistic();
  $('#dlgMixer').showModal();
}
function applyAudioPrefs() {
  setRealistic(store.get('mvcp-realistic', true));
  setMasterVolume(store.get('mvcp-master', 0.8));
  $('[data-cmd="mixer"]').classList.toggle('on', store.get('mvcp-metro', false));
}

// ---------- exportar áudio ----------
async function saveBlob(name, blob, desc, exts) {
  if (window.showSaveFilePicker && !isAndroid) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: desc, accept: { [blob.type]: exts } }] });
      await writeHandle(handle, blob);
      toast(`Salvo em "${handle.name}"`);
      return;
    } catch (e) { if (e.name === 'AbortError') return; }
  }
  if (navigator.canShare && navigator.share) {
    const f = new File([blob], name, { type: blob.type });
    if (navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f], title: S.score.title }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  toast('Áudio salvo em Downloads');
}
async function exportWav() {
  if (player.playing) stopPlay();
  try {
    toast('Gerando o áudio… pode levar alguns segundos', 60000);
    const blob = await renderWav(S.score, (msg) => toast(msg, 60000));
    toast('Áudio pronto');
    await saveBlob(safeName(S.score.title) + '.wav', blob, 'Áudio WAV', ['.wav']);
  } catch (e) {
    console.error(e);
    toast('Não foi possível gerar o áudio: ' + (e.message || e), 4000);
  }
}

// ---------- arquivos ----------
// ---------- salvar: Drive (compartilhar), mesmo arquivo no computador, ou download ----------
const isAndroid = /Android/i.test(navigator.userAgent);
async function writeHandle(handle, data) {
  const w = await handle.createWritable();
  await w.write(data);
  await w.close();
}
async function saveFile(kind = 'mvcp', forceNew = false) {
  const base = safeName(S.score.title);
  let name, data, type, desc, exts;
  if (kind === 'xml') { name = base + '.musicxml'; data = toMusicXML(S.score); type = 'application/vnd.recordare.musicxml+xml'; desc = 'MusicXML'; exts = ['.musicxml']; }
  else if (kind === 'backup') {
    autosave();
    const scores = await allScores();
    name = `MVCriaPartitura-backup-${new Date().toISOString().slice(0, 10)}.mvcp`;
    data = JSON.stringify({ app: 'MVCriaPartitura', backup: true, date: new Date().toISOString(), scores });
    type = 'application/json'; desc = 'Backup MVCriaPartitura'; exts = ['.mvcp'];
  } else { name = base + '.mvcp'; data = JSON.stringify(S.score); type = 'application/json'; desc = 'Partitura MVCriaPartitura'; exts = ['.mvcp']; }

  // Computador (Chrome/Edge): grava no mesmo arquivo da próxima vez
  if (window.showSaveFilePicker && !isAndroid) {
    try {
      let handle = kind === 'mvcp' && !forceNew ? S.fileHandle : null;
      if (!handle) handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: desc, accept: { [type === 'application/json' ? 'application/json' : 'application/xml']: exts } }] });
      await writeHandle(handle, data);
      if (kind === 'mvcp') S.fileHandle = handle;
      toast(`Salvo em "${handle.name}"`);
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  // Android: abre o menu de compartilhar (escolha o Google Drive)
  if (navigator.canShare && navigator.share) {
    const tries = [new File([data], name, { type }), new File([data], name + '.txt', { type: 'text/plain' })];
    for (const f of tries) {
      if (!navigator.canShare({ files: [f] })) continue;
      try {
        await navigator.share({ files: [f], title: S.score.title });
        toast('Pronto! Se escolheu o Drive, ele envia assim que houver internet.', 3500);
        return;
      } catch (e) {
        if (e.name === 'AbortError') return;
      }
    }
  }
  download(name, data, type);
  toast('Arquivo salvo em Downloads. Para guardar no Drive, envie-o pelo app do Drive.', 4000);
}

async function openFile(file, handle = null) {
  try {
    const s = await importFile(file);
    if (s.backup) {
      // backup completo: restaura todas as partituras neste aparelho
      const n = await restoreBackup(s.scores || [], M.uid);
      hooks.home({ toast: `Backup restaurado: ${n} partitura(s).` });
      return;
    }
    S.fileHandle = handle && /\.mvcp$/i.test(file.name) ? handle : null;
    const note = s.importNote; delete s.importNote;
    hooks.showEditor();
    loadScore(s, `Aberto: ${s.title} — ${s.parts.length} instrumento(s)${note ? '. ' + note : ''}`, true);
  } catch (e) {
    console.error(e);
    toast(e.message || 'Não foi possível abrir o arquivo', 5000);
  }
}
function openPrint() {
  const list = $('#printList');
  list.innerHTML = '';
  const items = [{ v: 'grade', name: 'Grade (todos os instrumentos)' }, ...S.score.parts.map((p, i) => ({ v: String(i), name: 'Parte: ' + p.name }))];
  items.forEach((it) => {
    const l = document.createElement('label');
    l.innerHTML = '<input type="checkbox"><span></span>';
    l.querySelector('input').value = it.v;
    l.querySelector('input').checked = S.view == null ? it.v === 'grade' : it.v === String(S.view);
    l.querySelector('span').textContent = it.name;
    list.appendChild(l);
  });
  $('#dlgPrint').showModal();
}

// Monta as páginas (grade e/ou partes) e abre a impressão do navegador.
function printScore(which) {
  const area = $('#printArea');
  if (area.parentElement !== document.body) document.body.appendChild(area);
  area.innerHTML = '';
  for (const v of which) {
    const tmp = document.createElement('div');
    tmp.style.cssText = 'position:absolute;left:-99999px;top:0;width:1000px';
    document.body.appendChild(tmp);
    const only = v === 'grade' ? null : +v;
    const lay = renderScore(tmp, S.score, { zoom: 1, only, multiRest: only != null, page: true });
    lay.overlay.remove();
    const svg = tmp.querySelector('svg');
    const doc = document.createElement('div');
    doc.className = 'print-doc';
    for (let pg = 0; pg < lay.pages; pg++) {
      const c = svg.cloneNode(true);
      c.setAttribute('viewBox', `0 ${pg * lay.pageH} ${lay.W} ${lay.pageH}`);
      c.setAttribute('preserveAspectRatio', 'xMidYMin meet');
      c.removeAttribute('width'); c.removeAttribute('height');
      c.style.width = ''; c.style.height = '';
      const sheet = document.createElement('div');
      sheet.className = 'print-page';
      sheet.appendChild(c);
      doc.appendChild(sheet);
    }
    area.appendChild(doc);
    tmp.remove();
  }
  setTimeout(() => window.print(), 50);
}

// ---------- diálogos ----------
const KEY_OPTS = [
  [-7, 'Dó♭ maior / Lá♭ menor'], [-6, 'Sol♭ maior / Mi♭ menor'], [-5, 'Ré♭ maior / Si♭ menor'], [-4, 'Lá♭ maior / Fá menor'],
  [-3, 'Mi♭ maior / Dó menor'], [-2, 'Si♭ maior / Sol menor'], [-1, 'Fá maior / Ré menor'], [0, 'Dó maior / Lá menor'],
  [1, 'Sol maior / Mi menor'], [2, 'Ré maior / Si menor'], [3, 'Lá maior / Fá♯ menor'], [4, 'Mi maior / Dó♯ menor'],
  [5, 'Si maior / Sol♯ menor'], [6, 'Fá♯ maior / Ré♯ menor'], [7, 'Dó♯ maior / Lá♯ menor'],
];
const TIME_OPTS = ['2/4', '3/4', '4/4', '5/4', '6/4', '2/2', '3/2', '3/8', '6/8', '9/8', '12/8', '5/8', '7/8'];
function fillSelects() {
  $$('.keySelect').forEach((s) => { s.innerHTML = KEY_OPTS.map(([v, n]) => `<option value="${v}">${n}${v ? ` (${Math.abs(v)}${v > 0 ? '♯' : '♭'})` : ''}</option>`).join(''); });
  $$('.timeSelect').forEach((s) => { s.innerHTML = TIME_OPTS.map((t) => `<option>${t}</option>`).join(''); });
}

// Instrumentos: abre o seletor novo (tela do assistente) com a lista atual
function openInstruments() {
  const list = S.score.parts.map((p) => ({ ref: p.id, inst: p.inst, name: p.name }));
  hooks.instruments(list, applyInstruments);
}
// Aplica a lista vinda do seletor: [{ ref?: id da parte existente, inst, name }]
function applyInstruments(list) {
  if (!list.length) return toast('A partitura precisa de pelo menos um instrumento');
  edit(() => {
    // mantém as linhas (ligaduras etc.) das pautas que continuam
    const oldG = {};
    let g = 0;
    S.score.parts.forEach((p) => p.staves.forEach((st, si) => { oldG[g++] = { p, si }; }));
    const byId = Object.fromEntries(S.score.parts.map((p) => [p.id, p]));
    const parts = list.map((d) => {
      if (d.ref && byId[d.ref]) { const p = byId[d.ref]; p.name = d.name || p.name; return p; }
      const p = M.makePart(S.score, d.inst, d.name);
      if (d.name !== instById(d.inst).name) p.abbr = d.name.slice(0, 5) + '.';
      return p;
    });
    const newG = new Map();
    let ng = 0;
    parts.forEach((p) => p.staves.forEach((st, si) => { newG.set(p.id + ':' + si, ng++); }));
    S.score.spanners = (S.score.spanners || []).map((sp) => {
      const o = oldG[sp.g];
      const n = o ? newG.get(o.p.id + ':' + o.si) : undefined;
      return n === undefined ? null : { ...sp, g: n };
    }).filter(Boolean);
    S.score.parts = parts;
  });
  S.sel = null; S.last = null; S.range = null; S.selSpanner = null; S.cur = { g: 0, v: 0, m: 0, t: 0 }; S.view = null;
}

// Barra de layout (visualização de página): tamanho da pauta, compassos por linha e espaço entre linhas
function updateLayoutBar() {
  const wrapEl = $('#pageMenuWrap');
  if (!wrapEl) return;
  wrapEl.hidden = !S.pageView; // o botão ⚙ só aparece na visualização de página
  if (!S.pageView) { $('#menu-page').hidden = true; return; }
  const st = curStyle();
  $('#lbWhat').textContent = S.view != null ? 'Partes' : 'Grade';
  $('#lbScale').textContent = Math.round((st.scale || 1) * 100) + '%';
  $('#lbPer').textContent = st.perLine ? String(st.perLine) : 'auto';
  $('#lbGap').textContent = String(st.sysGap == null ? 20 : st.sysGap);
  $('#lbPages').textContent = S.layout && S.layout.pages ? `${S.layout.pages} página${S.layout.pages > 1 ? 's' : ''}` : '';
}
function quickStyle(e) {
  const btn = e && e.target && e.target.closest('[data-q]');
  if (!btn) return;
  const [what, dir] = btn.dataset.q.split(':');
  const d = +dir;
  edit(() => {
    const st = { ...curStyle() };
    if (what === 'scale') st.scale = Math.max(0.5, Math.min(2, Math.round(((st.scale || 1) + d * 0.05) * 100) / 100));
    if (what === 'per') st.perLine = Math.max(0, Math.min(16, (st.perLine || 0) + d));
    if (what === 'gap') st.sysGap = Math.max(0, Math.min(200, (st.sysGap == null ? 20 : st.sysGap) + d * 10));
    S.score[styleKey()] = st;
  });
}

// Formato → Estilo (como no MuseScore)
// estilo da vista atual: a grade tem o seu, as partes têm outro (como no MuseScore)
const styleKey = () => (S.view != null ? 'partStyle' : 'style');
const curStyle = () => S.score[styleKey()] || (S.view != null ? { ...(S.score.style || {}), hideEmpty: false } : {});
function openStyle() {
  const st = curStyle();
  const f = $('#dlgStyle form');
  $('#dlgStyle h2').textContent = S.view != null ? 'Estilo das partes' : 'Estilo da grade';
  f.scale.value = Math.round((st.scale || 1) * 100);
  f.staffGap.value = Math.round((st.staffGap || 1) * 100);
  f.sysGap.value = st.sysGap == null ? 20 : st.sysGap;
  f.noteSpacing.value = Math.round((st.noteSpacing || 1) * 100);
  f.perLine.value = st.perLine || 0;
  f.hideEmpty.checked = !!st.hideEmpty;
  f.showTempo.checked = !S.score.hideTempo;
  f.mmRest.checked = st.mmRest != null ? !!st.mmRest : S.view != null;
  $('#styleWidths').hidden = !st.stretch || !Object.keys(st.stretch).length;
  $('#dlgStyle').showModal();
}
function applyStyle() {
  const f = $('#dlgStyle form');
  const clamp = (v, a, b, d) => { const n = +v; return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };
  edit(() => {
    S.score[styleKey()] = {
      ...curStyle(),
      mmRest: f.mmRest.checked,
      scale: clamp(f.scale.value, 50, 200, 100) / 100,
      staffGap: clamp(f.staffGap.value, 60, 250, 100) / 100,
      sysGap: clamp(f.sysGap.value, 0, 200, 20),
      noteSpacing: clamp(f.noteSpacing.value, 50, 250, 100) / 100,
      perLine: Math.round(clamp(f.perLine.value, 0, 16, 0)),
      hideEmpty: f.hideEmpty.checked,
    };
    if (f.showTempo.checked) delete S.score.hideTempo; else S.score.hideTempo = true;
  });
}

function openProps() {
  const f = $('#dlgProps form');
  f.title.value = S.score.title; f.subtitle.value = S.score.subtitle || ''; f.composer.value = S.score.composer || ''; f.lyricist.value = S.score.lyricist || '';
  f.key.value = String(S.score.keyFifths);
  const ts = `${S.score.timeNum}/${S.score.timeDen}`;
  if (![...f.time.options].some((o) => o.value === ts)) f.time.add(new Option(ts));
  f.time.value = ts;
  f.tempo.value = S.score.tempo;
  $('#dlgProps').showModal();
}
function bindDialogs() {
$('#dlgProps').addEventListener('close', () => {
  if ($('#dlgProps').returnValue !== 'ok') return;
  const f = $('#dlgProps form');
  const [tn, td] = f.time.value.split('/').map(Number);
  edit(() => {
    const sc = S.score;
    sc.title = f.title.value.trim(); sc.subtitle = f.subtitle.value.trim(); sc.composer = f.composer.value.trim(); sc.lyricist = f.lyricist.value.trim();
    sc.tempo = Math.max(20, Math.min(400, +f.tempo.value || sc.tempo));
    sc.keyFifths = +f.key.value;
    if (tn !== sc.timeNum || td !== sc.timeDen) M.changeTime(sc, 0, tn, td);
  });
  S.sel = null; S.last = null; S.range = null; S.selSpanner = null; S.cur = { g: 0, v: 0, m: 0, t: 0 };
});
}

// ---------- paletas (como no MuseScore) ----------
const REST_DURS = [[1920, 'Pausa de semibreve'], [960, 'Pausa de mínima'], [480, 'Pausa de semínima'], [240, 'Pausa de colcheia'], [120, 'Pausa de semicolcheia'], [60, 'Pausa de fusa']];
const PALETTES = [
  { name: 'Pausas', items: REST_DURS.map(([d, n]) => ['rest:' + d, '', n + ' (no modo Notas entra no cursor; com nota selecionada, troca por pausa)']) },
  { name: 'Quiálteras', items: [['tup:3', '3', 'Tercina (Ctrl+3)'], ['tup:2', '2', 'Duína (Ctrl+2)'], ['tup:4', '4', 'Quartina (Ctrl+4)'], ['tup:5', '5', 'Quintina (Ctrl+5)'], ['tup:6', '6', 'Sextina (Ctrl+6)']] },
  { name: 'Articulações', items: [['art:stacc', '•', 'Staccato (Shift+S)'], ['art:stacciss', '▾', 'Staccatissimo'], ['art:ten', '–', 'Tenuto (Shift+N)'], ['art:acc', '>', 'Acento (Shift+V)'], ['art:marc', '^', 'Marcato (Shift+O)'], ['art:ferm', '𝄐', 'Fermata'], ['art:up', 'V', 'Arco para cima'], ['art:down', '⊓', 'Arco para baixo']] },
  { name: 'Ornamentos', items: [['art:tr', 'tr', 'Trinado'], ['art:mord', 'mord.', 'Mordente'], ['art:prall', 'prall', 'Mordente superior'], ['art:turn', '∽', 'Grupeto'], ['trem:1', '/', 'Tremolo (1 traço)'], ['trem:2', '//', 'Tremolo (2 traços)'], ['trem:3', '///', 'Tremolo (3 traços)'], ['arp', '⌇', 'Arpejo']] },
  { name: 'Notas de enfeite', items: [['grace:1', '♪̸', 'Apojatura breve / acciaccatura (/)'], ['grace:0', '♪', 'Apojatura'], ['graceUp', '↑', 'Enfeite um grau acima'], ['graceDown', '↓', 'Enfeite um grau abaixo'], ['graceDel', '✕', 'Remover enfeites']] },
  { name: 'Dinâmicas', items: ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'sfz', 'fp'].map((d) => ['dyn:' + d, d, 'Dinâmica ' + d]).concat([['line:cresc', '𝆒', 'Crescendo (<)'], ['line:dim', '𝆓', 'Diminuendo (>)']]) },
  { name: 'Linhas', items: [['line:slur', '⌒', 'Ligadura de expressão (S)'], ['line:cresc', '<', 'Crescendo'], ['line:dim', '>', 'Diminuendo'], ['line:8va', '8va', 'Oitava acima'], ['line:8vb', '8vb', 'Oitava abaixo'], ['line:ped', 'Ped.', 'Pedal'], ['lineDel', '✕', 'Remover linhas da seleção']] },
  { name: 'Repetições e saltos', items: [['m:repStart', '𝄆', 'Início de repetição'], ['m:repEnd', '𝄇', 'Fim de repetição'], ['volta:1.', '1.', 'Casa 1'], ['volta:2.', '2.', 'Casa 2'], ['volta:3.', '3.', 'Casa 3'], ['mk:segno', '𝄋', 'Segno'], ['mk:coda', '𝄌', 'Coda'], ['j:D.C.', 'D.C.', 'Da Capo'], ['j:D.C. al Fine', 'D.C. al Fine', 'Da Capo al Fine'], ['j:D.C. al Coda', 'D.C. al Coda', 'Da Capo al Coda'], ['j:D.S.', 'D.S.', 'Dal Segno'], ['j:D.S. al Fine', 'D.S. al Fine', 'Dal Segno al Fine'], ['j:D.S. al Coda', 'D.S. al Coda', 'Dal Segno al Coda'], ['j:Fine', 'Fine', 'Fine'], ['j:To Coda', 'To Coda', 'Ao Coda']] },
  { name: 'Fórmulas de compasso', items: ['2/4', '3/4', '4/4', '5/4', '6/4', '2/2', '3/8', '6/8', '9/8', '12/8', '5/8', '7/8'].map((t) => ['time:' + t, t, `Mudar para ${t} a partir do compasso selecionado`])
    .concat([['pickup:480', 'Anac. 1', 'Anacruse de 1 tempo: cria um compasso curto antes do compasso selecionado'], ['pickup:960', 'Anac. 2', 'Anacruse de 2 tempos (antes do compasso selecionado)'], ['pickup:1440', 'Anac. 3', 'Anacruse de 3 tempos (antes do compasso selecionado)'], ['pickup:240', 'Anac. ♪', 'Anacruse de uma colcheia (antes do compasso selecionado)'], ['pickup:0', 'Sem anac.', 'Remover a anacruse (selecione o compasso dela)']]) },
  { name: 'Bateria', items: DRUMS.map((d) => ['drum:' + d.key, d.name.replace('Prato de ', 'Prato ').replace(' (rimshot)', ''), d.name + ' (no modo Notas entra no cursor; com nota selecionada, empilha)']) },
  { name: 'Pautas', items: [['tab', 'TAB', 'Mostrar/ocultar tablatura (violão, guitarra, baixo, cavaquinho, ukulele)']] },
  { name: 'Notação extra', items: [['breath:comma', ',', 'Respiração'], ['breath:caesura', '//', 'Cesura'], ['line:gliss', 'gliss.', 'Glissando até a próxima nota'], ['instch', 'Instr.', 'Troca de instrumento…'], ['txt:diagram', '▦', 'Diagrama de acorde (violão)'], ['txt:fig', '6 4', 'Baixo cifrado']] },
  { name: 'Barras de compasso', items: [['bar:double', '‖', 'Barra dupla'], ['bar:final', '𝄂', 'Barra final'], ['brk', '↵', 'Quebra de linha antes do compasso']] },
  { name: 'Claves', items: [['clef:treble', '𝄞', 'Clave de Sol'], ['clef:bass', '𝄢', 'Clave de Fá'], ['clef:alto', '𝄡³', 'Clave de Dó (3ª linha)'], ['clef:tenor', '𝄡⁴', 'Clave de Dó (4ª linha)'], ['clef:treble8', '𝄞₈', 'Clave de Sol 8vb'], ['clef:percussion', '𝄥', 'Percussão']] },
  { name: 'Armaduras e andamento', items: [['key', '♯♭', 'Mudança de tonalidade…'], ['txt:tempoText', 'Allegro', 'Texto de andamento…'], ['txt:bpm', '♩=', 'Metrônomo…']] },
  { name: 'Barras de colcheia', items: [['beamJoin', 'Juntar', 'Juntar as notas selecionadas numa barra só (ex.: 4 colcheias)'], ['beam:start', '♫|', 'Começar barra nesta nota'], ['beam:join', '♫♫', 'Juntar esta nota com a anterior'], ['beam:end', '|♫', 'Terminar barra nesta nota'], ['beam:none', '♪ ♪', 'Sem barra (colcheias separadas)'], ['beam:auto', 'Auto', 'Barras automáticas (como no MuseScore)']] },
  { name: 'Haste e grafia', items: [['stem', '↕', 'Inverter haste (X)'], ['respell', '♯⇄♭', 'Trocar grafia / enarmonia (J)'], ['transpose', 'Transp.', 'Transpor… (para um tom ou intervalo)']] },
  { name: 'Texto', items: [['txt:text', 'Texto', 'Texto de expressão (Ctrl+T)'], ['txt:reh', '[A]', 'Marca de ensaio (Ctrl+M)'], ['txt:lyric', 'Letra', 'Letra (Ctrl+L)'], ['txt:harm', 'C7', 'Cifra (Ctrl+K)'], ['txt:fing', '1 2', 'Dedilhado']] },
];
function buildPalettes() {
  const box = $('#palettes');
  box.innerHTML = '';
  PALETTES.forEach((p, i) => {
    const d = document.createElement('details');
    if (i < 3) d.open = true;
    const s = document.createElement('summary');
    s.textContent = p.name;
    d.appendChild(s);
    const grid = document.createElement('div');
    grid.className = 'pal-grid';
    p.items.forEach(([id, label, title]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pal' + (label.length > 4 ? ' wide' : '');
      b.dataset.pal = id;
      b.title = title;
      if (id.startsWith('rest:')) { b.innerHTML = restIcon(+id.slice(5)); b.setAttribute('aria-label', title); }
      else b.textContent = label;
      grid.appendChild(b);
    });
    d.appendChild(grid);
    box.appendChild(d);
  });
}
function runPalette(id) {
  const [k, arg] = id.split(/:(.*)/s);
  switch (k) {
    case 'tup': return tuplet(+arg);
    case 'rest': return paletteRest(+arg);
    case 'art': return toggleArt(arg);
    case 'trem': return setEvProp('trem', +arg);
    case 'arp': return setEvProp('arp', true);
    case 'grace': return addGrace(arg === '1');
    case 'graceUp': return graceShift(1);
    case 'graceDown': return graceShift(-1);
    case 'graceDel': return setEvProp('grace', null);
    case 'dyn': return setDynamic(arg);
    case 'line': return addSpanner(arg);
    case 'lineDel': return removeSpanners();
    case 'm': return toggleMprop(arg, true, arg === 'repEnd' ? 'last' : 'first');
    case 'volta': return setVolta(arg);
    case 'mk': return toggleMprop('marker', arg);
    case 'j': return toggleMprop('jump', arg, 'last');
    case 'bar': return toggleMprop('bar', arg, 'last');
    case 'brk': return toggleMprop('brk', true);
    case 'time': {
      const r = measureSel();
      if (!r) return null;
      const [n, d] = arg.split('/').map(Number);
      edit(() => M.changeTime(S.score, r[0], n, d));
      S.sel = null; S.range = null; S.last = null; S.cur = { g: S.cur.g, v: 0, m: Math.min(S.cur.m, nMeasures() - 1), t: 0 };
      return toast(r[0] === 0 ? `Fórmula de compasso: ${arg}` : `${arg} a partir do compasso ${r[0] + 1}`);
    }
    case 'pickup': {
      // cria um compasso curto ANTES do compasso selecionado (o resto da partitura não muda)
      const ticks = +arg;
      const at = S.range ? S.range.m0 : S.sel ? S.sel.m : S.mode === 'input' ? S.cur.m : 0;
      const isPickup = !!(S.score.mp && S.score.mp[at] && S.score.mp[at].len);
      const full = M.timeAt(S.score, at)[0] * (1920 / M.timeAt(S.score, at)[1]);
      if (ticks >= full) return toast('A anacruse precisa ser menor que o compasso');
      if (!ticks && !isPickup) return toast('Selecione o compasso da anacruse para removê-la');
      edit(() => M.insertPickup(S.score, ticks, at));
      S.sel = null; S.range = null; S.last = null; S.cur = { g: S.cur.g, v: 0, m: at, t: 0 };
      return toast(!ticks ? 'Anacruse removida' : isPickup ? 'Tamanho da anacruse alterado' : at === 0 ? 'Anacruse criada antes do primeiro compasso' : `Compasso curto criado antes do compasso ${at + 1}`);
    }
    case 'clef': return setClefChange(arg);
    case 'key': return openKeyChange();
    case 'txt': return openText(arg);
    case 'beam': {
      // "Auto" numa faixa limpa as barras manuais de todas as notas
      if (arg === 'auto' && S.range) { const list = targets(false); edit(() => list.forEach((p) => { const e = getEv(p); if (e) delete e.beam; })); return null; }
      return setEvProp('beam', arg === 'auto' ? null : arg);
    }
    case 'beamJoin': {
      // notas selecionadas numa barra só: a 1ª começa, as outras juntam
      const all = targets(true);
      const list = all.filter((p) => (p.v || 0) === ((all[0] || {}).v || 0));
      if (list.length < 2) return toast('Selecione as notas que vão ficar juntas (toque na primeira, Faixa, toque na última)');
      edit(() => list.forEach((p, i) => { const e = getEv(p); if (e) e.beam = i === 0 ? 'start' : i === list.length - 1 ? 'end' : 'join'; }));
      return toast(`${list.length} notas numa barra só`);
    }
    case 'stem': return flipStem();
    case 'drum': return drumPiece(arg);
    case 'tab': {
      const pos = S.mode === 'input' ? S.cur : S.sel || (S.range ? { g: S.range.g0 } : null);
      const part = pos ? partOf(pos.g) : S.score.parts.find((p) => instById(p.inst).tuning);
      if (!part || !instById(part.inst).tuning) return toast('Selecione uma nota de violão, guitarra, baixo, cavaquinho ou ukulele');
      edit(() => { part.tab = !part.tab; });
      return toast(part.tab ? 'Tablatura ligada' : 'Tablatura desligada');
    }
    case 'breath': return setEvProp('breath', arg);
    case 'instch': return openInstChange();
    case 'respell': return respell();
    case 'transpose': return openTranspose();
    default: return null;
  }
}

// ---------- comandos ----------
const CMD = {
  new: () => { flush(); hooks.newScore(); },
  drive: () => { flush(); hooks.drive(); }, library: () => goHome(), home: () => goHome(), instruments: openInstruments, props: openProps,
  open: async () => {
    // computador: abre guardando o "caminho" do arquivo para salvar por cima depois
    if (window.showOpenFilePicker && !isAndroid) {
      try {
        const [h] = await window.showOpenFilePicker({ multiple: false });
        return openFile(await h.getFile(), h);
      } catch (e) { if (e.name === 'AbortError') return; }
    }
    $('#fileInput').click();
  },
  save: () => saveNow(),
  saveAs: () => saveFile('mvcp', true),
  backup: () => saveFile('backup'),
  exportXml: () => saveFile('xml'),
  exportWav,
  checkUpdate: async () => {
    const f = window.mvcpCheckUpdate;
    if (!f) { toast('Atualizações automáticas só funcionam no app instalado/publicado'); return; }
    toast('Procurando atualização…', 4000);
    if (!(await f())) toast('Você já está com a versão mais recente');
  },
  mixer: openMixer,
  exportMidi: () => download(safeName(S.score.title) + '.mid', toMIDI(S.score, buildTimeline(S.score)), 'audio/midi'),
  print: openPrint,
  pageView: () => { S.pageView = !S.pageView; store.set('mvcp-pageview', S.pageView); $('[data-cmd="pageView"]').classList.toggle('on', S.pageView); scheduleRender(); },
  styleQuick: (e) => quickStyle(e),
  style: openStyle,
  help: () => $('#dlgHelp').showModal(),
  undo, redo,
  play: togglePlay,
  zoomIn: () => setZoom(S.zoom * 1.15), zoomOut: () => setZoom(S.zoom / 1.15),
  togglePiano: () => { const p = $('#piano'); p.hidden = !p.hidden; store.set('mvcp-piano', !p.hidden); scheduleRender(); },
  togglePalettes: () => { const p = $('#palettePanel'); p.hidden = !p.hidden; store.set('mvcp-pal', !p.hidden); scheduleRender(); },
  pianoLeft: () => { S.pianoBase = Math.max(21, S.pianoBase - 12); buildPiano(); },
  pianoRight: () => { S.pianoBase = Math.min(84, S.pianoBase + 12); buildPiano(); },
  toggleInput: () => setMode(S.mode === 'input' ? 'normal' : 'input'),
  dot: toggleDot,
  rest: () => {
    // com notas selecionadas (fora do modo Notas): vira pausa, como no MuseScore
    if (S.mode !== 'input' && (S.sel || S.range)) { deleteSel(); return; }
    if (S.mode !== 'input') setMode('input');
    S.restMode = !S.restMode;
    toast(S.restMode ? 'Modo pausa: toque na pauta para colocar pausas da duração escolhida. Toque de novo em 𝄽 para voltar às notas.' : 'Modo pausa desligado: o toque volta a colocar notas', 3500);
    updateUI();
  },
  tie,
  chordMode: () => { S.chord = !S.chord; updateUI(); toast(S.chord ? 'Acorde: as próximas notas são empilhadas na última' : 'Acorde desligado'); },
  octUp: () => shiftPitch(12, true), octDown: () => shiftPitch(-12, true),
  up: () => shiftPitch(1), down: () => shiftPitch(-1),
  lyrics: () => openText('lyric'), chordSymbol: () => openText('harm'),
  delete: deleteSel,
  addMeasure: () => edit(() => M.appendMeasures(S.score, 1)),
  insertMeasure: () => { const r = selRangeMeasures(); edit(() => M.appendMeasures(S.score, 1, r ? r[0] : 0)); },
  deleteMeasure: () => {
    const r = selRangeMeasures();
    if (!r) return toast('Selecione um compasso');
    if (edit(() => M.deleteMeasures(S.score, r[0], r[1])) === false) return toast('A partitura precisa de pelo menos um compasso');
    S.sel = null; S.range = null; S.last = null; S.cur = { g: S.cur.g, v: 0, m: Math.min(r[0], nMeasures() - 1), t: 0 };
  },
  copy, paste,
  selectAll: () => { S.range = { g0: 0, g1: staves().length - 1, m0: 0, m1: nMeasures() - 1 }; S.sel = { g: 0, v: 0, m: 0, t: 0, n: null }; setMode('normal'); },
  transposeUp: () => transpose(1), transposeDown: () => transpose(-1), transposeDlg: openTranspose,
  rangeMode: () => { S.rangeMode = !S.rangeMode; updateUI(); toast(S.rangeMode ? 'Faixa: toque na primeira nota e depois na última' : 'Faixa desligada'); },
};
function runCmd(name, e) { if (name !== 'styleQuick') closeMenus(); if (CMD[name]) CMD[name](name === 'styleQuick' ? e : undefined); }

function setZoom(z) {
  S.zoom = Math.max(0.4, Math.min(3, z));
  store.set('mvcp-zoom', S.zoom);
  scheduleRender();
}

// ---------- interface ----------
// Desenho das pausas (semibreve, mínima, semínima, colcheia, semicolcheia, fusa)
function restIcon(dur) {
  const lines = '<g stroke="currentColor" stroke-width="0.8" opacity=".35">' + [8, 13, 18, 23, 28].map((y) => `<line x1="2" x2="30" y1="${y}" y2="${y}"/>`).join('') + '</g>';
  let g;
  if (dur >= 1920) g = '<rect x="10" y="13" width="12" height="3.5" fill="currentColor"/>';
  else if (dur >= 960) g = '<rect x="10" y="14.5" width="12" height="3.5" fill="currentColor"/>';
  else if (dur >= 480) g = '<path transform="translate(4 2)" d="M11 5 L16 11 L12 15 L16 21 C12 19 10 22 14 26 C8 23 9 17 13 18 L9 13 L13 9 Z" fill="currentColor"/>';
  else {
    const flags = dur >= 240 ? 1 : dur >= 120 ? 2 : 3;
    g = `<line x1="${19 + flags}" y1="11" x2="${13}" y2="${27 + (flags - 1) * 2}" stroke="currentColor" stroke-width="1.6"/>`;
    for (let i = 0; i < flags; i++) g += `<circle cx="${13 + i * -1.2}" cy="${12.5 + i * 5}" r="2.4" fill="currentColor"/><path d="M${13 + i * -1.2} ${13 + i * 5} Q ${17 - i} ${15 + i * 5} ${20 + flags - i * 1.5} ${11 + i * 5}" stroke="currentColor" stroke-width="1.4" fill="none"/>`;
  }
  return `<svg viewBox="0 0 32 36" width="30" height="34">${lines}${g}</svg>`;
}
/** Pausa da paleta: no modo Notas entra no cursor; com seleção, troca a nota por uma pausa dessa duração. */
function paletteRest(dur) {
  if (S.mode === 'input') { S.dur = dur; S.dots = 0; enterRest(); return; }
  if (S.range || !S.sel) {
    if (S.range) { deleteSel(); return; }
    toast('Toque numa nota (ou entre em Notas) para colocar a pausa');
    return;
  }
  const ev = getEv(S.sel);
  if (ev && ev.tup) { edit(() => { const e = getEv(S.sel); e.rest = true; e.notes = []; }); return; }
  edit(() => {
    M.writeAt(S.score, trk(S.sel.g, S.sel.v, true), S.sel.m, S.sel.t, { rest: true, keep: true, dur, dots: 0, notes: [] });
    S.sel = { ...S.sel, n: null };
  });
  S.dur = dur;
}

function noteIcon(dur, rest = false) {
  if (rest) {
    return `<svg viewBox="0 0 26 30"><path d="M11 5 L16 11 L12 15 L16 21 C12 19 10 22 14 26 C8 23 9 17 13 18 L9 13 L13 9 Z" fill="currentColor"/></svg>`;
  }
  const filled = dur <= 480, stem = dur <= 960, flags = { 240: 1, 120: 2, 60: 3, 30: 4 }[dur] || 0;
  let s = `<svg viewBox="0 0 26 30"><ellipse cx="10" cy="23" rx="5.2" ry="3.8" transform="rotate(-20 10 23)" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.6"/>`;
  if (stem) s += `<line x1="14.6" y1="22" x2="14.6" y2="3" stroke="currentColor" stroke-width="1.6"/>`;
  for (let i = 0; i < flags; i++) s += `<path d="M14.6 ${3 + i * 4.5} q 6 3 4 9" fill="none" stroke="currentColor" stroke-width="1.8"/>`;
  return s + '</svg>';
}
function buildToolbar() {
  const g = $('#durButtons');
  [30, 60, 120, 240, 480, 960, 1920].forEach((d, i) => {
    const b = document.createElement('button');
    b.className = 'tool';
    b.dataset.dur = d;
    b.title = `${M.DUR_PT[d]} (${i + 1})`;
    b.innerHTML = noteIcon(d);
    g.appendChild(b);
  });
  $('#restBtn').innerHTML = noteIcon(480, true);
  const vb = $('#voiceButtons');
  VOICE_COLORS.forEach((c, i) => {
    const b = document.createElement('button');
    b.className = 'tool voice';
    b.dataset.voice = i;
    b.title = `${VNAMES[i]} (Ctrl+Alt+${i + 1})`;
    b.textContent = i + 1;
    b.style.setProperty('--vc', c);
    vb.appendChild(b);
  });
}

function updateUI() {
  $$('[data-dur]').forEach((b) => b.classList.toggle('on', +b.dataset.dur === S.dur));
  $$('[data-voice]').forEach((b) => b.classList.toggle('on', +b.dataset.voice === (S.mode === 'input' ? S.cur.v || 0 : S.voice)));
  $('[data-cmd="dot"]').classList.toggle('on', !!S.dots);
  $('[data-cmd="toggleInput"]').classList.toggle('on', S.mode === 'input');
  $('[data-cmd="chordMode"]').classList.toggle('on', S.chord);
  $('#restBtn').classList.toggle('on', !!S.restMode);
  // lixeira (tablet): ativa quando há algo para apagar
  const canDel = S.mode === 'input' ? !!S.last : !!(S.sel || S.range || S.selSpanner);
  $('#btnDelete').disabled = !canDel;
  $('#slurBtn').classList.toggle('on', !!S.openSpanner);
  $('[data-cmd="rangeMode"]').classList.toggle('on', !!S.rangeMode);
  $('[data-cmd="togglePalettes"]').classList.toggle('on', !$('#palettePanel').hidden);
  $$('[data-acc]').forEach((b) => b.classList.toggle('on', S.alter != null && +b.dataset.acc === S.alter));
  const ev = getEv(target());
  $$('[data-art]').forEach((b) => b.classList.toggle('on', !!(ev && ev.art && ev.art.includes(b.dataset.art))));
  $('#dynSelect').value = ev && ev.dyn ? ev.dyn : '';
  const vs = $('#viewSelect');
  const sig = S.score.parts.map((p) => p.name).join('|');
  if (vs.dataset.sig !== sig) {
    vs.innerHTML = '<option value="">Grade</option>' + S.score.parts.map((p, i) => `<option value="${i}"></option>`).join('');
    [...vs.options].slice(1).forEach((o, i) => { o.textContent = S.score.parts[i].name; });
    vs.dataset.sig = sig;
  }
  vs.value = S.view == null ? '' : String(S.view);
  $('#zoomLabel').textContent = Math.round(S.zoom * 100) + '%';
  const ti = $('#tempoInput');
  if (document.activeElement !== ti) ti.value = S.score.tempo;
  document.title = `${S.score.title || 'Sem título'} — MVCriaPartitura`;

  // barra de status
  const st = $('#status');
  const list = staves();
  const pos = S.mode === 'input' ? S.cur : S.sel;
  let txt = S.mode === 'input' ? (S.restMode ? '<span class="mode-input">Entrada de pausas</span>' : '<span class="mode-input">Entrada de notas</span>') : '<b>Seleção</b>';
  if (pos && list[pos.g]) {
    const sx = list[pos.g];
    const beat = pos.t / (1920 / S.score.timeDen) + 1;
    const pk = !!(S.score.mp && S.score.mp[0] && S.score.mp[0].len);
    const mlabel = pk ? (pos.m === 0 ? 'Anacruse' : 'Compasso ' + pos.m) : 'Compasso ' + (pos.m + 1);
    txt += ` · ${sx.part.name}${sx.part.staves.length > 1 ? ` (pauta ${sx.s + 1})` : ''} · ${VNAMES[pos.v || 0]} · ${mlabel}, tempo ${+beat.toFixed(2)}`;
  }
  if (S.range) txt += ` · Compassos ${S.range.m0 + 1}–${S.range.m1 + 1} selecionados`;
  txt += ` · Duração: ${M.DUR_PT[S.dur]}${S.dots ? ' pontuada' : ''}`;
  if (S.alter != null) txt += ` · próxima nota: ${{ '-2': '𝄫', '-1': '♭', 0: '♮', 1: '♯', 2: '𝄪' }[S.alter]}`;
  const sev = getEv(S.mode === 'input' ? S.last : S.sel);
  if (sev && !sev.rest) txt += ` · ${sev.notes.map(M.pitchName).join(' + ')}${sev.tup ? ` (quiáltera de ${sev.tup.n})` : ''}`;
  if (S.mode === 'normal' && !S.sel && !S.range) txt += ' · Toque numa nota para selecionar, ou em "Notas" para escrever';
  st.innerHTML = txt;
}

// ---------- piano na tela ----------
function buildPiano() {
  const keys = $('#pianoKeys');
  keys.innerHTML = '';
  const narrow = window.innerWidth < 760;
  const octaves = narrow ? 2 : 3;
  const lo = S.pianoBase, hi = lo + octaves * 12;
  const whites = [];
  for (let m = lo; m <= hi; m++) if (![1, 3, 6, 8, 10].includes(m % 12)) whites.push(m);
  const ww = 100 / whites.length;
  whites.forEach((m) => {
    const k = document.createElement('div');
    k.className = 'wkey';
    k.dataset.midi = m;
    const p = M.spell(m, 0);
    if (m % 12 === 0) k.textContent = `${M.STEP_PT[p.step]}${p.oct}`;
    else k.textContent = narrow ? '' : M.STEP_PT[p.step];
    keys.appendChild(k);
  });
  whites.forEach((m, i) => {
    if ([0, 2, 5, 7, 9].includes(m % 12) && m + 1 <= hi) {
      const b = document.createElement('div');
      b.className = 'bkey';
      b.dataset.midi = m + 1;
      b.style.left = `calc(${(i + 1) * ww}% - ${ww * 0.32}%)`;
      b.style.width = ww * 0.64 + '%';
      keys.appendChild(b);
    }
  });
}
function pianoPress(midi) {
  const pos = S.mode === 'input' ? S.cur : S.sel || { g: 0, m: 0 };
  const p = M.spell(midi, kf(pos.g, pos.m));
  const pp = partOf(pos.g);
  if (pp && pp.inst === 'drumset') { // bateria: som curto, como uma batida
    if (S.mode === 'input') enterNote(p, false); else playPitch(p, pos.g);
    return null;
  }
  const release = playHeld(midi + ((pp && pp.transpose) || 0), pp?.sound || 'piano', 0.7, pp?.program);
  if (S.mode === 'input') {
    quietEntry = true;
    try { enterNote(p, false); } finally { quietEntry = false; }
    return release;
  }
  const ev = getEv(S.sel);
  if (ev && !ev.rest) {
    edit(() => {
      const e = getEv(S.sel);
      const idx = S.sel.n != null ? S.sel.n : e.notes.length === 1 ? 0 : null;
      if (idx == null) return false;
      e.notes[idx] = p; M.sortNotes(e.notes); S.sel.n = e.notes.indexOf(p);
    });
  }
  return release;
}

// ---------- eventos ----------
function closeMenus() { $$('.menu').forEach((m) => { m.hidden = true; }); }

function scorePoint(e) {
  const r = S.layout.svg.getBoundingClientRect();
  return { x: (e.clientX - r.left) / S.layout.zoom, y: (e.clientY - r.top) / S.layout.zoom };
}

// ---------- título, subtítulo, compositor e letrista: editar tocando no texto ----------
const HEADER_FIELDS = ['title', 'subtitle', 'composer', 'lyricist'];
const HEADER_NAMES = { title: 'Título', subtitle: 'Subtítulo', composer: 'Compositor(a)', lyricist: 'Letrista' };
let headerEditor = null;
function startHeaderEdit(field) {
  closeHeaderEdit(true);
  const el = S.layout && S.layout.svg.querySelector(`[data-field="${field}"]`);
  if (!el) return;
  const r = el.getBoundingClientRect();
  const size = parseFloat(el.getAttribute('font-size')) * S.layout.zoom;
  const anchor = el.getAttribute('text-anchor') || 'start';
  const inp = document.createElement('input');
  inp.className = 'header-edit';
  inp.value = S.score[field] || '';
  inp.placeholder = HEADER_NAMES[field];
  inp.setAttribute('aria-label', HEADER_NAMES[field]);
  const w = Math.max(r.width + 60, 260);
  const left = anchor === 'middle' ? r.left + r.width / 2 - w / 2 : anchor === 'end' ? r.right - w : r.left - 6;
  Object.assign(inp.style, {
    left: Math.max(8, Math.min(window.innerWidth - w - 8, left)) + 'px', top: r.top - 6 + 'px', width: w + 'px',
    fontSize: Math.max(15, size) + 'px', textAlign: anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left',
  });
  document.body.appendChild(inp);
  headerEditor = { inp, field };
  inp.focus();
  inp.select();
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); closeHeaderEdit(true); }
    else if (e.key === 'Escape') { e.preventDefault(); closeHeaderEdit(false); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const i = HEADER_FIELDS.indexOf(field);
      const next = HEADER_FIELDS[(i + (e.shiftKey ? 3 : 1)) % 4];
      closeHeaderEdit(true);
      requestAnimationFrame(() => requestAnimationFrame(() => startHeaderEdit(next)));
    }
  });
  inp.addEventListener('blur', () => setTimeout(() => { if (headerEditor && headerEditor.inp === inp) closeHeaderEdit(true); }, 0));
}
function closeHeaderEdit(save) {
  if (!headerEditor) return;
  const { inp, field } = headerEditor;
  headerEditor = null;
  const val = inp.value.trim();
  inp.remove();
  if (save && val !== (S.score[field] || '')) edit(() => { S.score[field] = val; });
}

function onScoreClick(e) {
  if (!S.layout || pinch.active || pinch.justEnded || suppressClick) return;
  const hdr = e.target.closest && e.target.closest('[data-field]');
  if (hdr) { startHeaderEdit(hdr.getAttribute('data-field')); return; }
  const pt = scorePoint(e);
  // tocou numa ligadura ou num crescendo/diminuendo: seleciona (aparecem os pontos para ajustar)
  if (S.mode === 'normal' && !e.shiftKey && !S.rangeMode) {
    const spHit = spannerAt(pt);
    if (spHit) {
      S.selSpanner = spHit.id; S.sel = null; S.range = null;
      scheduleRender();
      if (!spannerAt.hinted) { spannerAt.hinted = true; toast(spHit.type === 'slur' ? 'Arraste as bolinhas para mudar onde começa/termina e o quadrado para curvar. X vira para o outro lado, Del apaga.' : 'Arraste as bolinhas para mudar o começo e o fim. Del apaga.', 5000); }
      return;
    }
  }
  const hit = hitTest(S.layout, pt.x, pt.y);
  $('#scoreWrap').focus({ preventScroll: true });
  const prevSpanner = S.selSpanner;
  S.selSpanner = null;
  if (!hit) {
    if (S.mode === 'normal') { S.sel = null; S.range = null; scheduleRender(); }
    return;
  }
  const g = hit.box.g, m = hit.box.m, t = hit.ev.t;
  if (player.playing && S.mode === 'normal' && !e.shiftKey) setTimeout(() => replayFrom(m), 0);
  if (S.mode === 'input') {
    const v = S.voice;
    S.cur = { g, v, m, t };
    if (S.restMode) { enterRest(); return; } // modo pausa: o toque coloca uma pausa
    const p = applyAlter(pitchFromY(hit.box.clef, hit.box.top, pt.y, hit.box.fifths));
    if (e.shiftKey || S.chord) {
      const ev = getEv(S.cur);
      if (ev && !ev.rest) { S.last = { ...S.cur, n: null }; enterNote(p, true); return; }
    }
    S.last = null;
    enterNote(p);
    return;
  }
  // modo seleção
  if (prevSpanner && !e.shiftKey && !S.rangeMode && ((S.selSpanner = prevSpanner), adjustSpannerTo(g, hit.ev.v || 0, m, t))) { S.sel = null; S.range = null; scheduleRender(); return; }
  S.selSpanner = null;
  if ((e.shiftKey || S.rangeMode) && (S.sel || S.range)) {
    const a = S.sel ? { ...S.sel, len: lenAt(S.sel) } : S.rangeAnchor || { g: S.range.g0, m: S.range.m0, t: 0, len: 0 };
    setRangeBetween(a, { g, m, t, len: hit.ev.len });
    S.sel = null;
    scheduleRender();
    return;
  }
  S.range = null; S.rangeAnchor = null; S.rangeEnd = null;
  let n = null;
  const ev = hit.ev.ev;
  if (!ev.rest && hit.ev.ys.length > 1) {
    let best = Infinity;
    hit.ev.ys.forEach((y, i) => { const d = Math.abs(y - pt.y); if (d < best && d < 7) { best = d; n = i; } });
  }
  S.sel = { g, v: hit.ev.v || 0, m, t, n };
  S.voice = hit.ev.v || 0;
  if (!ev.rest && !ev.tup) S.dur = ev.dur, S.dots = ev.dots;
  playEvent(n != null ? { notes: [ev.notes[n]] } : ev, g);
  scheduleRender();
}

function onScoreDblClick(e) {
  if (!S.layout || S.mode === 'input') return;
  const pt = scorePoint(e);
  const hit = hitTest(S.layout, pt.x, pt.y);
  if (!hit) return;
  S.sel = { g: hit.box.g, v: hit.ev.v || 0, m: hit.box.m, t: hit.ev.t, n: null };
  setMode('input');
}

function onScoreMove(e) {
  if (spDrag) { moveSpannerDrag(e); return; }
  if (barDrag) { moveBarDrag(e); return; }
  if (S.layout && e.pointerType !== 'touch') $('#scoreWrap').style.cursor = barAt(e) ? 'col-resize' : '';
  if (!S.layout || S.mode !== 'input' || e.pointerType === 'touch') return;
  const pt = scorePoint(e);
  const hit = hitTest(S.layout, pt.x, pt.y);
  if (!hit) return drawShadow(S.layout, null);
  drawShadow(S.layout, hit, pitchFromY(hit.box.clef, hit.box.top, pt.y, hit.box.fifths), false, S.voice);
}

// ---------- ligaduras e crescendos: selecionar e ajustar arrastando ----------
function distToPts(pt, pts) {
  let d = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const vx = b.x - a.x, vy = b.y - a.y, L = vx * vx + vy * vy || 1;
    const u = Math.max(0, Math.min(1, ((pt.x - a.x) * vx + (pt.y - a.y) * vy) / L));
    d = Math.min(d, Math.hypot(pt.x - (a.x + u * vx), pt.y - (a.y + u * vy)));
  }
  return d;
}
function spannerAt(pt) {
  const hits = (S.layout && S.layout.spanHits) || [];
  const tol = 9 / S.layout.zoom;
  let best = null;
  for (const h of hits) {
    const pts = h.type === 'slur' ? h.pts : [...h.pts].sort((a, b) => a.x - b.x);
    const d = distToPts(pt, pts) - (h.type === 'slur' ? 0 : 4);
    if (d < tol && (!best || d < best.d)) best = { ...h, d };
  }
  return best;
}
function handleAt(e) {
  if (!S.selSpanner || !S.layout || !S.layout.spanHits) return null;
  const pt = scorePoint(e);
  const tol = 22 / S.layout.zoom;
  let best = null;
  for (const h of S.layout.spanHits) {
    if (h.id !== S.selSpanner) continue;
    for (const k of ['a', 'b', 'mid']) {
      const p = h[k];
      if (!p) continue;
      const d = Math.hypot(pt.x - p.x, pt.y - p.y);
      if (d < tol && (!best || d < best.d)) best = { k, d, hit: h, p };
    }
  }
  return best;
}
let spDrag = null;
function startSpannerDrag(e) {
  const h = handleAt(e);
  if (!h) return false;
  const sp = (S.score.spanners || []).find((x) => x.id === S.selSpanner);
  if (!sp) return false;
  spDrag = { k: h.k, id: sp.id, cy: e.clientY, cx: e.clientX, bow0: sp.bow || 0, up: h.hit.up, g: sp.g, moved: false };
  return true;
}
let spRaf = 0;
function moveSpannerDrag(e) {
  if (!spDrag) return;
  const z = S.layout.zoom;
  const dy = (e.clientY - spDrag.cy) / z, dx = (e.clientX - spDrag.cx) / z;
  if (Math.abs(dy) + Math.abs(dx) > 3) spDrag.moved = true;
  if (!spDrag.moved) return;
  if (spDrag.k === 'mid') {
    // curvatura: puxar para longe das notas curva mais; para perto, menos
    const sp = S.score.spanners.find((x) => x.id === spDrag.id);
    if (!sp) return;
    sp.bow = Math.round(spDrag.bow0 + (spDrag.up ? -dy : dy));
    cancelAnimationFrame(spRaf); spRaf = requestAnimationFrame(renderNow);
    return;
  }
  // ponta: mostra onde vai ficar (a ponta encaixa na nota mais próxima ao soltar)
  const pt = scorePoint(e);
  let g = S.layout.overlay.querySelector('.sp-ghost');
  if (!g) { g = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); g.setAttribute('class', 'sp-ghost'); g.setAttribute('r', '8'); g.setAttribute('fill', 'rgba(26,115,232,.35)'); g.setAttribute('stroke', '#1a73e8'); g.setAttribute('stroke-width', '2'); S.layout.overlay.appendChild(g); }
  g.setAttribute('cx', pt.x); g.setAttribute('cy', pt.y);
}
function nearestNoteIn(g, pt) {
  let best = null;
  for (const b of S.layout.boxes) {
    if (b.g !== g || b.mm) continue;
    if (pt.y < b.top - 90 || pt.y > b.bot + 90) continue;
    for (const ev of b.events) {
      if (ev.ev && ev.ev.rest) continue;
      const d = Math.abs(ev.x - pt.x) + Math.abs(((b.top + b.bot) / 2) - pt.y) * 0.3;
      if (!best || d < best.d) best = { d, m: b.m, t: ev.t, v: ev.v || 0 };
    }
  }
  return best;
}
function endSpannerDrag(e) {
  if (!spDrag) return;
  const d = spDrag; spDrag = null;
  const gh = S.layout && S.layout.overlay.querySelector('.sp-ghost');
  if (gh) gh.remove();
  if (!d.moved) return;
  suppressClick = true; setTimeout(() => { suppressClick = false; }, 350);
  const sp = S.score.spanners.find((x) => x.id === d.id);
  if (!sp) return;
  if (d.k === 'mid') {
    const bow = sp.bow || 0;
    sp.bow = d.bow0; // volta e grava com desfazer
    edit(() => { const s = S.score.spanners.find((x) => x.id === d.id); if (bow) s.bow = bow; else delete s.bow; });
    S.selSpanner = d.id;
    return;
  }
  const n = nearestNoteIn(d.g, scorePoint(e));
  if (!n) return;
  const key = (p) => p.m * 1e5 + p.t;
  edit(() => {
    const s = S.score.spanners.find((x) => x.id === d.id);
    const np = { m: n.m, t: n.t };
    if (d.k === 'a') { if (key(np) <= key(s.b)) s.a = np; else { s.a = s.b; s.b = np; } }
    else if (key(np) >= key(s.a)) s.b = np; else { s.b = s.a; s.a = np; }
  });
  S.selSpanner = d.id;
}

// ---------- largura do compasso: segurar a barra do fim do compasso e arrastar ----------
let barDrag = null, suppressClick = false;
function barAt(e) {
  if (!S.layout || pinch.active) return null;
  const pt = scorePoint(e);
  const tol = 16 / S.layout.zoom; // ~16 px na tela, bom para o dedo
  let best = null;
  for (const b of S.layout.boxes) {
    if (b.mm || pt.y < b.top - 14 || pt.y > b.bot + 14) continue;
    const d = Math.abs(pt.x - b.x1);
    if (d < tol && (!best || d < best.d)) best = { d, b };
  }
  return best && best.b;
}
function stretchOf(m) { return (curStyle().stretch || {})[m] || 1; }
/** Muda a largura dos compassos (no estilo da vista atual: grade ou partes). */
function setStretch(ms, fn) {
  edit(() => {
    const st = { ...curStyle() };
    const sx = { ...(st.stretch || {}) };
    for (const m of ms) {
      const f = Math.max(0.3, Math.min(4, Math.round(fn(sx[m] || 1) * 100) / 100));
      if (Math.abs(f - 1) < 0.03) delete sx[m]; else sx[m] = f;
    }
    st.stretch = sx;
    S.score[styleKey()] = st;
  });
}
const rangeMeasures = (m) => (S.range && m >= S.range.m0 && m <= S.range.m1 ? Array.from({ length: S.range.m1 - S.range.m0 + 1 }, (_, i) => S.range.m0 + i) : [m]);
function startBarDrag(e) {
  const b = barAt(e);
  if (!b) return false;
  const col = S.layout.cols[b.m];
  barDrag = { m: b.m, cx: e.clientX, w: b.x1 - b.x0, x1: b.x1, y0: col ? col.y0 : b.top - 20, y1: col ? col.y1 : b.bot + 20, f0: stretchOf(b.m), moved: false, id: e.pointerId };
  return true;
}
function moveBarDrag(e) {
  if (!barDrag) return;
  const dx = (e.clientX - barDrag.cx) / S.layout.zoom;
  if (Math.abs(dx) > 4) barDrag.moved = true;
  if (!barDrag.moved) return;
  const nw = Math.max(barDrag.w * 0.3, barDrag.w + dx);
  barDrag.f = barDrag.f0 * nw / barDrag.w;
  const ov = S.layout.overlay;
  let g = ov.querySelector('.bar-guide');
  if (!g) {
    g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.setAttribute('class', 'bar-guide'); ov.appendChild(g);
    g.innerHTML = '<rect fill="rgba(26,115,232,.12)"></rect><line stroke="#1a73e8" stroke-width="3"></line><text fill="#1a73e8" font-family="Arial" font-size="15" font-weight="bold" text-anchor="middle"></text>';
  }
  const x = barDrag.x1 - barDrag.w + nw;
  const [r, l, t] = g.children;
  r.setAttribute('x', barDrag.x1 - barDrag.w); r.setAttribute('y', barDrag.y0); r.setAttribute('width', nw); r.setAttribute('height', barDrag.y1 - barDrag.y0);
  l.setAttribute('x1', x); l.setAttribute('x2', x); l.setAttribute('y1', barDrag.y0 - 10); l.setAttribute('y2', barDrag.y1 + 10);
  t.setAttribute('x', x); t.setAttribute('y', barDrag.y0 - 16); t.textContent = Math.round(barDrag.f * 100) + '%';
}
function endBarDrag(e) {
  if (!barDrag) return;
  const d = barDrag; barDrag = null;
  const g = S.layout && S.layout.overlay.querySelector('.bar-guide');
  if (g) g.remove();
  // toque rápido perto da barra (sem arrastar): no dedo o navegador não gera o "click", então tratamos aqui
  if (!d.moved) { if (e && e.pointerType === 'touch') onScoreClick(e); return; }
  suppressClick = true; setTimeout(() => { suppressClick = false; }, 350);
  const ms = rangeMeasures(d.m);
  const k = d.f / d.f0;
  setStretch(ms, (f) => f * k);
  toast(`Largura do compasso: ${Math.round(d.f * 100)}% · cabem ${d.f < d.f0 ? 'mais' : 'menos'} compassos na linha`);
}

// zoom por pinça
const pinch = { active: false, d0: 0, z0: 1, justEnded: false };
function touchDist(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); }

const LETTERS = 'ABCDEFG';
function onKey(e) {
  // só quando o editor está na tela
  const wrap = $('#scoreWrap');
  if (!wrap || wrap.offsetParent === null || document.querySelector('.wiz-backdrop')) return;
  if (document.querySelector('dialog[open]')) return;
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
  const k = e.key, ctrl = e.ctrlKey || e.metaKey;
  const done = () => { e.preventDefault(); updateUI(); };
  const digit = /^Digit[0-9]$/.test(e.code) ? +e.code.slice(5) : /^[0-9]$/.test(k) ? +k : null;

  if (ctrl && e.altKey && digit >= 1 && digit <= 4) { setVoice(digit - 1); return done(); }
  if ((k === '{' || k === '}') && (S.range || S.sel)) {
    const m0 = S.range ? S.range.m0 : S.sel.m;
    setStretch(rangeMeasures(m0), (f) => f * (k === '}' ? 1.1 : 1 / 1.1));
    return done();
  }
  if (ctrl) {
    const lk = k.toLowerCase();
    if (digit >= 2 && digit <= 6 && !e.shiftKey) { tuplet(digit); return done(); }
    if (lk === 'z' && !e.shiftKey) { undo(); return done(); }
    if (lk === 'y' || (lk === 'z' && e.shiftKey)) { redo(); return done(); }
    if (lk === 'c') { copy(); return done(); }
    if (lk === 'v') { paste(); return done(); }
    if (lk === 'a') { CMD.selectAll(); return done(); }
    if (lk === 'b') { CMD.addMeasure(); return done(); }
    if (lk === 'l') { openText('lyric'); return done(); }
    if (lk === 'k') { openText('harm'); return done(); }
    if (lk === 't') { openText('text'); return done(); }
    if (lk === 'm') { openText('reh'); return done(); }
    if (lk === 's') { if (e.shiftKey) saveFile('mvcp', true); else saveNow(); return done(); }
    if (k === 'ArrowUp') { shiftPitch(12, true); return done(); }
    if (k === 'ArrowDown') { shiftPitch(-12, true); return done(); }
    if (k === 'Delete' || k === 'Backspace') { CMD.deleteMeasure(); return done(); }
    if (k === '=' || k === '+') { setZoom(S.zoom * 1.15); return done(); }
    if (k === '-') { setZoom(S.zoom / 1.15); return done(); }
    return;
  }
  if (e.altKey && digit >= 2 && digit <= 9) { addInterval(digit); return done(); }

  if (k === ' ') { togglePlay(); return done(); }
  if (k === 'Escape') {
    if (S.mode === 'input') setMode('normal'); else { S.sel = null; S.range = null; S.selSpanner = null; scheduleRender(); }
    return done();
  }
  if (e.shiftKey && (k === 'ArrowRight' || k === 'ArrowLeft') && S.selSpanner) { extendSpanner(k === 'ArrowRight' ? 1 : -1); return done(); }
  if (e.shiftKey && (k === 'ArrowRight' || k === 'ArrowLeft') && S.mode === 'normal' && (S.sel || S.range)) { extendRange(k === 'ArrowRight' ? 1 : -1); return done(); }
  if ((k === 'x' || k === 'X') && !e.shiftKey && (S.sel || S.range || S.last || S.selSpanner)) { flipStem(); return done(); }
  if ((k === 'j' || k === 'J') && !e.shiftKey && (S.sel || S.range || S.last)) { respell(); return done(); }
  if (k === 'n' || k === 'N') {
    if (e.shiftKey && S.mode !== 'input') { toggleArt('ten'); return done(); }
    if (!e.shiftKey) { CMD.toggleInput(); return done(); }
  }
  if (e.shiftKey && k.length === 1 && 'SVO'.includes(k.toUpperCase())) {
    toggleArt({ S: 'stacc', V: 'acc', O: 'marc' }[k.toUpperCase()]); return done();
  }
  if (e.shiftKey && k.toUpperCase() === 'N') { toggleArt('ten'); return done(); }
  if (k === '<') { addSpanner('cresc'); return done(); }
  if (k === '>') { addSpanner('dim'); return done(); }
  if (k === '/') { addGrace(true); return done(); }
  if (k === 'ArrowUp' && e.altKey) { moveStaff(-1); return done(); }
  if (k === 'ArrowDown' && e.altKey) { moveStaff(1); return done(); }
  if (k === 'ArrowUp') { shiftPitch(1); return done(); }
  if (k === 'ArrowDown') { shiftPitch(-1); return done(); }
  if (k === 'ArrowLeft') { arrow(-1); return done(); }
  if (k === 'ArrowRight') { arrow(1); return done(); }
  if (k === 'Delete') { deleteSel(); return done(); }
  if (k === 'Backspace') { deleteSel(); return done(); }
  if (k === 'Insert') { CMD.insertMeasure(); return done(); }
  if (/^[1-7]$/.test(k)) { setDuration(M.KEY_DUR[k]); return done(); }
  if (k === '.') { toggleDot(); return done(); }
  if (k === '+') { tie(); return done(); }

  if (S.mode === 'input') {
    const up = k.toUpperCase();
    if (k.length === 1 && LETTERS.includes(up)) { letter(up, e.shiftKey); return done(); }
    if (k === '0') { enterRest(); return done(); }
    if (up === 'R') { repeatLast(); return done(); }
    if (k === 's' && S.last) { addSpanner('slur'); return done(); }
  } else {
    if (k === '0' && S.sel) { deleteSel(); return done(); }
    if (k.toUpperCase() === 'R' && S.sel) { repeatLast(); return done(); }
    if (k === 's' && (S.sel || S.range)) { addSpanner('slur'); return done(); }
    if (k.length === 1 && LETTERS.includes(k.toUpperCase()) && S.sel) {
      // Letra com nota selecionada: entra no modo de notas naquela posição (como no MuseScore)
      setMode('input');
      letter(k.toUpperCase(), false);
      return done();
    }
  }
}

function bind() {
  document.addEventListener('click', (e) => {
    const cmd = e.target.closest('[data-cmd]');
    if (cmd) { e.preventDefault(); runCmd(cmd.dataset.cmd, e); return; }
    const menuBtn = e.target.closest('[data-menu]');
    if (menuBtn) {
      const menu = $('#menu-' + menuBtn.dataset.menu);
      const was = !menu.hidden;
      closeMenus();
      menu.hidden = was;
      return;
    }
    if (!e.target.closest('.menu')) closeMenus();
    const d = e.target.closest('[data-dur]');
    if (d) { setDuration(+d.dataset.dur); return; }
    const vo = e.target.closest('[data-voice]');
    if (vo) { setVoice(+vo.dataset.voice); updateUI(); return; }
    const a = e.target.closest('[data-acc]');
    if (a) { setAccidental(+a.dataset.acc); return; }
    const ar = e.target.closest('[data-art]');
    if (ar) { toggleArt(ar.dataset.art); return; }
    const pal = e.target.closest('[data-pal]');
    if (pal) { runPalette(pal.dataset.pal); updateUI(); }
  });
  $('#viewSelect').addEventListener('change', (e) => {
    S.view = e.target.value === '' ? null : +e.target.value;
    if (S.view != null) {
      const first = staves().findIndex((x) => x.p === S.view);
      if (partOf(S.cur.g) !== S.score.parts[S.view]) S.cur = { g: first, v: 0, m: S.cur.m, t: 0 };
      if (S.sel && partOf(S.sel.g) !== S.score.parts[S.view]) S.sel = null;
      S.range = null; S.last = null;
    }
    e.target.blur();
    scheduleRender();
    if (player.playing) replayFrom(playM); // grade = todos; uma parte = só aquele instrumento
  });;
  $('#printAll').addEventListener('click', () => $$('#printList input').forEach((i) => { i.checked = true; }));
  $('#printNone').addEventListener('click', () => $$('#printList input').forEach((i) => { i.checked = false; }));
  $('#dlgPrint').addEventListener('close', () => {
    if ($('#dlgPrint').returnValue !== 'ok') return;
    const which = $$('#printList input').filter((i) => i.checked).map((i) => i.value);
    if (!which.length) return toast('Nada marcado para imprimir');
    printScore(which);
  });
  $('#dlgKey').addEventListener('close', () => {
    if ($('#dlgKey').returnValue !== 'ok') return;
    const m = +$('#dlgKey').dataset.m;
    const key = +$('#dlgKey form').key.value;
    edit(() => {
      if (m === 0) { S.score.keyFifths = key; M.setMprop(S.score, 0, 'key', undefined); }
      else M.setMprop(S.score, m, 'key', key === M.keyAt(S.score, m - 1) ? undefined : key);
    });
  });
  $('#dynSelect').addEventListener('change', (e) => { setDynamic(e.target.value); e.target.blur(); });
  $('#tempoInput').addEventListener('change', (e) => {
    const v = Math.max(20, Math.min(400, +e.target.value || S.score.tempo));
    edit(() => { S.score.tempo = v; });
    e.target.blur();
  });

  const wrap = $('#scoreWrap');
  wrap.addEventListener('click', onScoreClick);
  wrap.addEventListener('dblclick', onScoreDblClick);
  // rolou a partitura com o dedo/mouse enquanto toca: para de seguir a música
  wrap.addEventListener('scroll', () => {
    if (player.playing && follow && performance.now() - autoScrollAt > 250) setFollow(false);
  }, { passive: true });
  $('#followBtn').addEventListener('click', () => setFollow(true));
  wrap.addEventListener('pointermove', onScoreMove);
  wrap.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    if (startSpannerDrag(e)) { e.preventDefault(); try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* noop */ } return; }
    if (!startBarDrag(e)) return;
    e.preventDefault();
    try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
  });
  wrap.addEventListener('pointerup', (e) => { if (spDrag) endSpannerDrag(e); else endBarDrag(e); });
  wrap.addEventListener('pointercancel', () => { barDrag = null; const g = S.layout && S.layout.overlay.querySelector('.bar-guide'); if (g) g.remove(); });
  // no dedo: segurando a barra do compasso, a tela não rola
  wrap.addEventListener('touchstart', (e) => { if (e.touches.length === 1 && (handleAt(e.touches[0]) || barAt(e.touches[0]))) e.preventDefault(); }, { passive: false });
  wrap.addEventListener('pointerleave', () => S.layout && drawShadow(S.layout, null));
  wrap.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) { pinch.active = true; pinch.d0 = touchDist(e.touches); pinch.z0 = S.zoom; }
  }, { passive: true });
  wrap.addEventListener('touchmove', (e) => {
    if (pinch.active && e.touches.length === 2) {
      e.preventDefault();
      const z = Math.max(0.4, Math.min(3, pinch.z0 * touchDist(e.touches) / pinch.d0));
      const svg = S.layout && S.layout.svg;
      if (svg) svg.style.transform = `scale(${z / S.zoom})`, svg.style.transformOrigin = 'top center';
      pinch.z = z;
    }
  }, { passive: false });
  wrap.addEventListener('touchend', (e) => {
    if (pinch.active && e.touches.length < 2) {
      pinch.active = false; pinch.justEnded = true;
      setTimeout(() => { pinch.justEnded = false; }, 350);
      if (pinch.z) { setZoom(pinch.z); pinch.z = null; }
    }
  });

  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', () => { buildPiano(); scheduleRender(); });

  $('#fileInput').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) openFile(f); e.target.value = ''; });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) openFile(f); });

  // piano
  $('#pianoKeys').addEventListener('pointerdown', (e) => {
    const k = e.target.closest('[data-midi]');
    if (!k) return;
    e.preventDefault();
    k.classList.add('down');
    const release = pianoPress(+k.dataset.midi);
    held.set(e.pointerId, { k, release });
  });
  // a nota continua soando até soltar o dedo / o botão do mouse
  $('#pianoKeys').addEventListener('contextmenu', (e) => e.preventDefault()); // segurar a tecla não abre menu
  const held = new Map();
  const letGo = (e) => {
    const h = held.get(e.pointerId);
    if (!h) return;
    held.delete(e.pointerId);
    h.k.classList.remove('down');
    if (h.release) h.release();
  };
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, letGo);
  window.addEventListener('blur', () => { for (const id of [...held.keys()]) letGo({ pointerId: id }); });

  // diálogo de texto
  $('#textForm').addEventListener('submit', (e) => {
    const action = e.submitter ? e.submitter.value : 'next';
    const val = $('#textInput').value.trim();
    if (action === 'cancel') return; // aplicado no evento "close"
    e.preventDefault();
    if (action === 'clear') { applyText(''); $('#textInput').value = ''; return; }
    applyText(val);
    if (nextTextTarget()) {
      $('#textInput').value = currentText();
      $('#textInput').focus();
    } else $('#dlgText').close('done');
  });
  $('#dlgText').addEventListener('close', () => {
    const val = $('#textInput').value.trim();
    if ($('#dlgText').returnValue === 'done') return;
    if ((textSel || TEXT_KINDS[textKind].mprop) && val !== currentText()) applyText(val);
  });
  $('#verseUp').addEventListener('click', () => { applyText($('#textInput').value.trim()); setVerse(textVerse - 1); $('#textInput').focus(); });
  $('#verseDown').addEventListener('click', () => { applyText($('#textInput').value.trim()); setVerse(textVerse + 1); $('#textInput').focus(); });
  $('#dlgStyle').addEventListener('close', () => { if ($('#dlgStyle').returnValue === 'ok') applyStyle(); });
  $('#styleWidths').addEventListener('click', () => {
    $('#dlgStyle').close('cancel');
    edit(() => { const st = { ...curStyle() }; delete st.stretch; S.score[styleKey()] = st; });
    toast('Larguras dos compassos restauradas');
  });
  $('#styleReset').addEventListener('click', () => {
    const f = $('#dlgStyle form');
    f.scale.value = 100; f.staffGap.value = 100; f.sysGap.value = 20; f.noteSpacing.value = 100; f.perLine.value = 0; f.hideEmpty.checked = false; f.showTempo.checked = true;
    f.mmRest.checked = S.view != null;
  });
  $('#dlgTranspose').addEventListener('close', () => { if ($('#dlgTranspose').returnValue === 'ok') applyTransposeDialog(); });
  const fm = $('#dlgMixer form');
  fm.master.addEventListener('input', () => { const v = fm.master.value / 100; store.set('mvcp-master', v); setMasterVolume(v); });
  fm.metro.addEventListener('change', () => { store.set('mvcp-metro', fm.metro.checked); $('[data-cmd="mixer"]').classList.toggle('on', fm.metro.checked); });
  fm.countin.addEventListener('change', () => store.set('mvcp-countin', fm.countin.checked));
  fm.realistic.addEventListener('change', () => { store.set('mvcp-realistic', fm.realistic.checked); applyAudioPrefs(); });
  $('#mixReset').addEventListener('click', () => { S.score.mix = {}; player.setMix(S.score); autosave(); openMixer(); });
  applyAudioPrefs();
  $('#buildInfo').textContent = 'versão de ' + __BUILD__;
  $('#dlgInstCh').addEventListener('close', () => {
    if ($('#dlgInstCh').returnValue !== 'ok') return;
    const v = $('#dlgInstCh select').value;
    const t = target();
    edit(() => { const e = getEv(t); if (!e) return false; if (v) e.instCh = v; else delete e.instCh; });
  });
  $('#textInput').addEventListener('keydown', (e) => {
    // Enter = próxima nota (antes, o Enter fechava a janela)
    if (e.key === 'Enter') {
      e.preventDefault();
      applyText($('#textInput').value.trim());
      if (nextTextTarget()) { $('#textInput').value = currentText(); $('#textInput').focus(); }
      else $('#dlgText').close('done');
      return;
    }
    if (textKind === 'lyric' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      applyText($('#textInput').value.trim());
      setVerse(textVerse + (e.key === 'ArrowDown' ? 1 : -1));
      return;
    }
    if (e.key === ' ' && textKind === 'lyric' && !e.shiftKey) {
      // espaço = próxima nota (como no MuseScore)
      e.preventDefault();
      applyText($('#textInput').value.trim());
      if (nextTextTarget()) $('#textInput').value = currentText();
    }
  });

  // instalar como app
  let deferred = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; $('#btnInstall').hidden = false; });
  $('#btnInstall').addEventListener('click', async () => {
    if (!deferred) return;
    deferred.prompt();
    await deferred.userChoice;
    deferred = null; $('#btnInstall').hidden = true;
  });
}

// Arquivo recebido pelo menu "Compartilhar / Enviar uma cópia" do Android (ex.: do app do Drive)
export async function openShared() {
  if (!/[?&]shared=1/.test(location.search) || !('caches' in window)) return false;
  history.replaceState(null, '', location.pathname);
  try {
    const cache = await caches.open('mvcp-share');
    const r = await cache.match('shared-file');
    if (!r) return toast('Nenhum arquivo recebido');
    const name = decodeURIComponent(r.headers.get('x-name') || 'partitura.mvcp');
    const file = new File([await r.blob()], name);
    await cache.delete('shared-file');
    await openFile(file);
    return true;
  } catch (e) { toast('Não foi possível abrir o arquivo recebido'); return false; }
}

function goHome() {
  closeHeaderEdit(true);
  stopPlay();
  flush();
  hooks.home();
}

// ---------- início ----------
function demoScore() {
  const s = M.newScore({ title: 'Minha primeira partitura', composer: 'MVCriaPartitura', parts: ['piano'], measures: 8, tempo: 96 });
  const st = s.parts[0].staves[0];
  const notes = [['C', 5], ['D', 5], ['E', 5], ['C', 5], ['E', 5], ['F', 5], ['G', 5, 960]];
  let pos = { m: 0, t: 0 };
  for (const [step, oct, dur] of notes) pos = M.writeAt(s, st, pos.m, pos.t, { rest: false, dur: dur || 480, dots: 0, notes: [{ step, oct, alter: 0 }] });
  const bass = s.parts[0].staves[1];
  M.writeAt(s, bass, 0, 0, { rest: false, dur: 1920, dots: 0, notes: [{ step: 'C', oct: 3, alter: 0 }, { step: 'G', oct: 3, alter: 0 }] });
  M.writeAt(s, bass, 1, 0, { rest: false, dur: 1920, dots: 0, notes: [{ step: 'C', oct: 3, alter: 0 }, { step: 'E', oct: 3, alter: 0 }] });
  st.measures[0][0].dyn = 'mf';
  return s;
}

let started = false;
// Monta o editor dentro da interface nova. Chamado uma vez, depois que o HTML do editor está na página.
export function initEditor(h) {
  Object.assign(hooks, h);
  if (started) return;
  started = true;
  fillSelects();
  buildToolbar();
  buildPalettes();
  bindDialogs();
  S.zoom = store.get('mvcp-zoom', window.innerWidth < 760 ? 0.8 : 1);
  S.pageView = store.get('mvcp-pageview', false);
  $('[data-cmd="pageView"]').classList.toggle('on', S.pageView);
  if (store.get('mvcp-piano', false)) $('#piano').hidden = false;
  if (store.get('mvcp-pal', window.innerWidth >= 1000)) $('#palettePanel').hidden = false;
  buildPiano();
  bind();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && S.score) flush(); });
  // partitura excluída na tela inicial: o editor esquece dela (senão seria salva de novo ao sair do app)
  onChange((id, kind) => {
    if (kind !== 'deleted' || !S.score || S.score.id !== id) return;
    clearTimeout(saveTimer);
    player.stop();
    S.score = null; S.undo = []; S.redo = []; S.sel = null; S.range = null;
  });
  window.MVCP = S; // útil para depuração
}

/** Abre uma partitura no editor. */
export function openScore(score, msg) {
  hooks.showEditor();
  loadScore(score, msg);
  setTimeout(scheduleRender, 30);
}
/** Cria e abre uma partitura nova a partir das opções do assistente. */
export function createScore(opts) {
  const score = M.newScore(opts);
  if (opts.pickup) M.insertPickup(score, opts.pickup, 0);
  openScore(score, 'Partitura criada! Toque no título ou no compositor para editar, e em "Notas" para escrever.');
  flush();
  return score;
}
export function openFileInEditor(file, handle) { return openFile(file, handle); }
export function saveAll() { flush(); }
export function currentScoreId() { return S.score && S.score.id; }
export function relayout() { scheduleRender(); }
export { demoScore };
export { playOrder } from './lib/audio.js';
