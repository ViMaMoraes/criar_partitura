// MVCriaPartitura — editor (modo de entrada de notas no estilo MuseScore).
import * as M from './model.js';
import { renderScore, hitTest, pitchFromY, drawCursor, drawShadow, drawPlayhead, findBox, VOICE_COLORS } from './render.js';
import { playTone, Player, buildTimeline, ensureAudio } from './audio.js';
import { toMusicXML, importFile, toMIDI, download, safeName } from './io.js';
import { INSTRUMENTS, FAMILIES, TEMPLATES, instById } from './instruments.js';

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
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};

// ---------- utilidades ----------
function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
const staves = () => M.staffList(S.score);
const staffOf = (g) => staves()[g]?.staff;
const partOf = (g) => staves()[g]?.part;
const mlen = () => M.measureLen(S.score);
const kf = (g, m = 0) => M.staffFifths(S.score, partOf(g) || { transpose: 0 }, m); // armadura escrita da pauta
const nMeasures = () => M.measureCount(S.score);
const trk = (g, v = 0, create = false) => M.track(staffOf(g), v || 0, create);
const measOf = (pos) => (pos && staffOf(pos.g) ? trk(pos.g, pos.v).measures[pos.m] : null);
const getEv = (pos) => { const ms = measOf(pos); return ms ? M.eventAt(ms, pos.t)?.ev || null : null; };
const VNAMES = ['Voz 1', 'Voz 2', 'Voz 3', 'Voz 4'];

function playEvent(ev, g) {
  if (!ev || ev.rest) return;
  const part = partOf(g);
  ev.notes.forEach((p) => playTone(M.pitchMidi(p) + (part.transpose || 0), part.sound, 0, 0.5, 0.7));
}
function playPitch(p, g) {
  const part = partOf(g) || { sound: 'piano', transpose: 0 };
  playTone(M.pitchMidi(p) + (part.transpose || 0), part.sound, 0, 0.5, 0.7);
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
function autosave() {
  const lib = store.get('mvcp-lib', {});
  lib[S.score.id] = { title: S.score.title, composer: S.score.composer, updated: Date.now() };
  const ok = store.set('mvcp-score-' + S.score.id, S.score) && store.set('mvcp-lib', lib);
  store.set('mvcp-current', S.score.id);
  if (!ok) toast('Sem espaço para salvar no aparelho. Use Arquivo → Salvar projeto.');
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
  const wrap = $('#scoreWrap');
  const width = wrap.clientWidth - (window.innerWidth < 760 ? 12 : 32);
  try {
    if (S.view != null && !S.score.parts[S.view]) S.view = null;
    S.layout = renderScore($('#score'), S.score, {
      zoom: S.zoom, width, sel: S.mode === 'normal' ? S.sel : (S.last ? { ...S.last } : null),
      range: S.range, only: S.view, multiRest: S.view != null, selSpanner: S.selSpanner,
    });
  } catch (e) {
    console.error(e);
    toast('Erro ao desenhar: ' + e.message, 4000);
    return;
  }
  if (S.mode === 'input') drawCursor(S.layout, S.cur.g, S.cur.m, S.cur.t, S.cur.v || 0);
  updateUI();
}

function ensureVisible(g, m) {
  const b = findBox(S.layout, g, m);
  if (!b) return;
  const wrap = $('#scoreWrap'), svg = S.layout.svg;
  const r = svg.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
  const top = r.top + b.top * S.zoom - wr.top, bot = r.top + b.bot * S.zoom - wr.top;
  if (top < 40) wrap.scrollTop += top - 80;
  else if (bot > wrap.clientHeight - 40) wrap.scrollTop += bot - wrap.clientHeight + 100;
}

// ---------- modo ----------
function setMode(mode) {
  S.mode = mode;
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
  if (t >= mlen() - 0.01) { m++; t = 0; }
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
    });
  } else {
    edit(() => {
      const ev = { rest: false, dur: S.dur, dots: S.dots, notes: [{ ...pitch }] };
      const start = { ...S.cur };
      const pos = M.writeAt(S.score, trk(g, v, true), start.m, start.t, ev);
      S.last = { g, v, m: start.m, t: start.t, n: 0 };
      S.cur = normalizeCursor(pos);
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
      const pos = M.writeAt(S.score, trk(S.cur.g, S.cur.v, true), S.cur.m, S.cur.t, { rest: true, dur: S.dur, dots: S.dots, notes: [] });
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

// Todas as notas/pausas afetadas: a faixa selecionada ou o alvo atual.
function targets(notesOnly = true) {
  if (S.range && S.mode === 'normal') {
    const out = [];
    for (let g = S.range.g0; g <= S.range.g1; g++) for (const v of [0, 1, 2, 3]) {
      const tr = trk(g, v).measures;
      for (let m = S.range.m0; m <= S.range.m1; m++) M.eventsWithTicks(tr[m]).forEach((x) => { if (!notesOnly || !x.ev.rest) out.push({ g, v, m, t: x.t, n: null }); });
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
function addSpanner(type) {
  const made = [];
  if (S.range && S.mode === 'normal') {
    for (let g = S.range.g0; g <= S.range.g1; g++) {
      const first = M.eventsWithTicks(trk(g, 0).measures[S.range.m0]);
      const last = M.eventsWithTicks(trk(g, 0).measures[S.range.m1]);
      if (!first.length || !last.length) continue;
      made.push({ id: M.uid(), type, g, v: 0, a: { m: S.range.m0, t: first[0].t }, b: { m: S.range.m1, t: last[last.length - 1].t } });
    }
  } else {
    const t = target();
    if (!t || !getEv(t)) return toast('Selecione a nota inicial (ou uma faixa de compassos)');
    const end = nextPos({ g: t.g, v: t.v || 0, m: t.m, t: t.t }, type === 'slur') || t;
    made.push({ id: M.uid(), type, g: t.g, v: t.v || 0, a: { m: t.m, t: t.t }, b: { m: end.m, t: end.t } });
  }
  if (!made.length) return;
  edit(() => { S.score.spanners = S.score.spanners || []; S.score.spanners.push(...made); });
  S.selSpanner = made[made.length - 1].id;
  if (!S.range) toast('Use Shift + → / ← para estender a linha');
  scheduleRender();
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
          st.measures[m] = [M.measureRest(S.score)];
          if (st.voices) for (const v in st.voices) st.voices[v][m] = [];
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

function transpose(semis) {
  const r = S.range;
  edit(() => {
    staves().forEach(({ staff }, g) => {
      if (r && (g < r.g0 || g > r.g1)) return;
      [staff.measures, ...Object.values(staff.voices || {})].forEach((tr) => tr.forEach((meas, m) => {
        if (r && (m < r.m0 || m > r.m1)) return;
        meas.forEach((ev) => { if (!ev.rest) M.transposeEvent(ev, semis, kf(g, m)); });
      }));
    });
  });
  toast(r ? 'Seleção transposta' : 'Partitura transposta');
}

// ---------- textos: letra, cifra, texto de expressão, dedilhado, ensaio, andamento ----------
const TEXT_KINDS = {
  lyric: { title: 'Letra', hint: 'Espaço ou Enter = próxima nota. Use hífen no fim da sílaba (ex.: "can-").', key: 'lyric', next: true },
  harm: { title: 'Cifra (ex.: C, Am7, G/B)', hint: 'Enter = próxima nota.', key: 'harm', next: true },
  text: { title: 'Texto de expressão (ex.: dolce, pizz., arco)', hint: 'Aparece acima da pauta.', key: 'text' },
  fing: { title: 'Dedilhado (ex.: 1, 2, 3)', hint: 'Enter = próxima nota.', key: 'fing', next: true },
  reh: { title: 'Marca de ensaio (ex.: A, B, Refrão)', hint: 'Fica no início do compasso.', mprop: 'reh' },
  tempoText: { title: 'Indicação de andamento (ex.: Allegro, Adagio)', hint: 'Fica no início do compasso.', mprop: 'tempoText' },
  bpm: { title: 'Metrônomo: semínimas por minuto (ex.: 120)', hint: 'Muda o andamento a partir deste compasso.', mprop: 'bpm', number: true },
};
let textKind = 'lyric';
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
    $('#textInput').value = getEv(S.sel)[k.key] || '';
  }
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
  return (getEv(S.sel) || {})[k.key] || '';
}
function applyText(val) {
  const k = TEXT_KINDS[textKind];
  if (k.mprop) {
    const v = k.number ? (val ? Math.max(20, Math.min(400, Math.round(+val) || 0)) || undefined : undefined) : val;
    edit(() => M.setMprop(S.score, textMeasure, k.mprop, v));
    return;
  }
  edit(() => { const e = getEv(S.sel); if (!e) return false; if (val) e[k.key] = val; else delete e[k.key]; });
}
function nextTextTarget() {
  if (!TEXT_KINDS[textKind].next) return false;
  let p = S.sel;
  for (let k = 0; k < 2000; k++) {
    const np = movePos(p, 1);
    if (np.m === p.m && Math.abs(np.t - p.t) < 0.01) return false;
    p = np;
    const ev = getEv(p);
    if (textKind === 'harm' || (ev && !ev.rest)) { S.sel = { ...p, n: null }; scheduleRender(); ensureVisible(p.g, p.m); return true; }
  }
  return false;
}

// ---------- reprodução ----------
function togglePlay() {
  if (player.playing) { stopPlay(); return; }
  ensureAudio();
  let from = 0;
  if (S.range) from = S.range.m0;
  else if (S.mode === 'input') from = S.cur.m;
  else if (S.sel) from = S.sel.m;
  player.start(S.score, from, (m, tick) => {
    const ph = drawPlayhead(S.layout, m, tick);
    if (ph) {
      const wrap = $('#scoreWrap');
      const svgTop = S.layout.svg.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
      const y = svgTop + ph.y * S.zoom;
      if (y < 0 || y > wrap.clientHeight - 120) wrap.scrollTop += y - 60;
    }
  }, stopPlay);
  $('[data-cmd="play"]').classList.add('on');
  $('[data-cmd="play"]').textContent = '❚❚';
}
function stopPlay() {
  player.stop();
  $('[data-cmd="play"]').classList.remove('on');
  $('[data-cmd="play"]').textContent = '▶';
  const ph = S.layout && S.layout.overlay.querySelector('.playhead');
  if (ph) ph.remove();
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
    const lib = store.get('mvcp-lib', {});
    autosave();
    const scores = Object.keys(lib).map((id) => store.get('mvcp-score-' + id, null)).filter(Boolean);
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
      const lib = store.get('mvcp-lib', {});
      let n = 0;
      for (const sc of s.scores || []) {
        if (!sc || !sc.parts) continue;
        sc.id = sc.id || M.uid();
        store.set('mvcp-score-' + sc.id, sc);
        lib[sc.id] = { title: sc.title, composer: sc.composer, updated: Date.now() };
        n++;
      }
      store.set('mvcp-lib', lib);
      toast(`Backup restaurado: ${n} partitura(s). Veja em "Minhas partituras".`, 4000);
      openLibrary();
      return;
    }
    S.fileHandle = handle && /\.mvcp$/i.test(file.name) ? handle : null;
    const note = s.importNote; delete s.importNote;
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
  area.innerHTML = '';
  for (const v of which) {
    const tmp = document.createElement('div');
    tmp.style.cssText = 'position:absolute;left:-99999px;top:0;width:1000px';
    document.body.appendChild(tmp);
    const only = v === 'grade' ? null : +v;
    const lay = renderScore(tmp, S.score, { zoom: 1, width: 1000, only, multiRest: only != null });
    lay.overlay.remove();
    const svg = tmp.querySelector('svg');
    const W = lay.W, pageH = W * 1.414;
    let start = 0;
    const pages = [];
    lay.systems.forEach((s) => { if (s.y1 - start > pageH && s.y0 > start) { pages.push([start, s.y0]); start = s.y0; } });
    pages.push([start, lay.H]);
    const doc = document.createElement('div');
    doc.className = 'print-doc';
    pages.forEach(([a, b]) => {
      const c = svg.cloneNode(true);
      c.setAttribute('viewBox', `0 ${a} ${W} ${b - a}`);
      c.removeAttribute('width'); c.removeAttribute('height');
      c.style.width = ''; c.style.height = '';
      doc.appendChild(c);
    });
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

let tplChoice = 'piano';
function openNew() {
  const list = $('#tplList');
  list.innerHTML = '';
  TEMPLATES.forEach((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tpl' + (t.id === tplChoice ? ' on' : '');
    const names = t.parts.map((p) => (Array.isArray(p) ? p[1] : instById(p).name));
    b.innerHTML = `<b>${t.name}</b><small>${names.join(', ')}</small>`;
    b.onclick = () => { tplChoice = t.id; $$('.tpl', list).forEach((x) => x.classList.remove('on')); b.classList.add('on'); };
    list.appendChild(b);
  });
  const f = $('#dlgNew form');
  f.key.value = '0'; f.time.value = '4/4';
  $('#dlgNew').showModal();
}
$('#dlgNew').addEventListener('close', () => {
  if ($('#dlgNew').returnValue !== 'ok') return;
  const f = $('#dlgNew form');
  const [tn, td] = f.time.value.split('/').map(Number);
  const tpl = TEMPLATES.find((t) => t.id === tplChoice);
  const score = M.newScore({
    title: f.title.value.trim(), subtitle: f.subtitle.value.trim(), composer: f.composer.value.trim(), lyricist: f.lyricist.value.trim(),
    keyFifths: +f.key.value, timeNum: tn, timeDen: td, tempo: Math.max(20, Math.min(400, +f.tempo.value || 100)),
    measures: Math.max(1, Math.min(999, +f.measures.value || 16)), parts: tpl.parts,
  });
  loadScore(score, 'Partitura criada. Toque em "Notas" (ou N) para escrever.');
  if (tplChoice === 'vazio') openInstruments();
});

let instDraft = [];
function openInstruments() {
  instDraft = S.score.parts.map((p) => ({ ref: p, inst: p.inst, name: p.name, abbr: p.abbr }));
  const cat = $('#instCatalog');
  cat.innerHTML = '';
  FAMILIES.forEach((f) => {
    const h = document.createElement('h4'); h.textContent = f.name; cat.appendChild(h);
    INSTRUMENTS.filter((i) => i.family === f.id).forEach((i) => {
      const row = document.createElement('div');
      row.className = 'inst-row';
      row.innerHTML = `<span>${i.name}</span><button type="button" class="btn">Adicionar</button>`;
      row.querySelector('button').onclick = () => { instDraft.push({ ref: null, inst: i.id, name: i.name, abbr: i.abbr }); drawInstCurrent(); };
      cat.appendChild(row);
    });
  });
  drawInstCurrent();
  $('#dlgInst').showModal();
}
function drawInstCurrent() {
  const cur = $('#instCurrent');
  cur.innerHTML = '';
  instDraft.forEach((d, i) => {
    const row = document.createElement('div');
    row.className = 'inst-row';
    row.innerHTML = `<input value="" aria-label="Nome"><button type="button" class="btn" title="Subir">↑</button><button type="button" class="btn" title="Descer">↓</button><button type="button" class="btn" title="Remover">✕</button>`;
    const [inp, up, down, del] = row.children;
    inp.value = d.name;
    inp.oninput = () => { d.name = inp.value; };
    up.onclick = () => { if (i > 0) { [instDraft[i - 1], instDraft[i]] = [instDraft[i], instDraft[i - 1]]; drawInstCurrent(); } };
    down.onclick = () => { if (i < instDraft.length - 1) { [instDraft[i + 1], instDraft[i]] = [instDraft[i], instDraft[i + 1]]; drawInstCurrent(); } };
    del.onclick = () => { instDraft.splice(i, 1); drawInstCurrent(); };
    cur.appendChild(row);
  });
  if (!instDraft.length) cur.innerHTML = '<p class="hint" style="padding:8px">Adicione pelo menos um instrumento.</p>';
}
$('#dlgInst').addEventListener('close', () => {
  if ($('#dlgInst').returnValue !== 'ok') return;
  if (!instDraft.length) return toast('A partitura precisa de pelo menos um instrumento');
  edit(() => {
    // mantém as linhas (ligaduras etc.) das pautas que continuam
    const oldG = {};
    let g = 0;
    S.score.parts.forEach((p) => p.staves.forEach((st, si) => { oldG[g++] = { p, si }; }));
    const parts = instDraft.map((d) => {
      if (d.ref) { d.ref.name = d.name || d.ref.name; return d.ref; }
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
  S.sel = null; S.last = null; S.range = null; S.selSpanner = null; S.cur = { g: 0, v: 0, m: 0, t: 0 };
});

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
$('#dlgProps').addEventListener('close', () => {
  if ($('#dlgProps').returnValue !== 'ok') return;
  const f = $('#dlgProps form');
  const [tn, td] = f.time.value.split('/').map(Number);
  edit(() => {
    const sc = S.score;
    sc.title = f.title.value.trim(); sc.subtitle = f.subtitle.value.trim(); sc.composer = f.composer.value.trim(); sc.lyricist = f.lyricist.value.trim();
    sc.tempo = Math.max(20, Math.min(400, +f.tempo.value || sc.tempo));
    sc.keyFifths = +f.key.value;
    if (tn !== sc.timeNum || td !== sc.timeDen) { const old = M.measureLen(sc); sc.timeNum = tn; sc.timeDen = td; M.rebar(sc, old); }
  });
  S.sel = null; S.last = null; S.range = null; S.selSpanner = null; S.cur = { g: 0, v: 0, m: 0, t: 0 };
});

function openLibrary() {
  const lib = store.get('mvcp-lib', {});
  const list = $('#libList');
  list.innerHTML = '';
  const ids = Object.keys(lib).sort((a, b) => lib[b].updated - lib[a].updated);
  if (!ids.length) list.innerHTML = '<p class="hint">Nenhuma partitura salva ainda.</p>';
  ids.forEach((id) => {
    const it = lib[id];
    const row = document.createElement('div');
    row.className = 'lib-item';
    row.innerHTML = `<div class="info"><b></b><small></small></div><button type="button" class="btn primary">Abrir</button><button type="button" class="btn">Duplicar</button><button type="button" class="btn">Excluir</button>`;
    row.querySelector('b').textContent = (it.title || 'Sem título') + (id === S.score.id ? ' (aberta)' : '');
    row.querySelector('small').textContent = `${it.composer ? it.composer + ' · ' : ''}${new Date(it.updated).toLocaleString('pt-BR')}`;
    const [open, dup, del] = row.querySelectorAll('button');
    open.onclick = () => { const s = store.get('mvcp-score-' + id, null); if (s) { $('#dlgLib').close(); loadScore(s, `Aberto: ${s.title}`); } };
    dup.onclick = () => { const s = store.get('mvcp-score-' + id, null); if (s) { s.id = M.uid(); s.title += ' (cópia)'; $('#dlgLib').close(); loadScore(s, 'Cópia criada'); } };
    del.onclick = () => {
      if (!confirm(`Excluir "${it.title}" deste aparelho?`)) return;
      delete lib[id]; store.set('mvcp-lib', lib);
      try { localStorage.removeItem('mvcp-score-' + id); } catch { /* noop */ }
      if (id === S.score.id) loadScore(M.newScore({ title: 'Minha partitura', parts: ['piano'] }));
      openLibrary();
    };
    list.appendChild(row);
  });
  if (!$('#dlgLib').open) $('#dlgLib').showModal();
}

// ---------- paletas (como no MuseScore) ----------
const PALETTES = [
  { name: 'Quiálteras', items: [['tup:3', '3', 'Tercina (Ctrl+3)'], ['tup:2', '2', 'Duína (Ctrl+2)'], ['tup:4', '4', 'Quartina (Ctrl+4)'], ['tup:5', '5', 'Quintina (Ctrl+5)'], ['tup:6', '6', 'Sextina (Ctrl+6)']] },
  { name: 'Articulações', items: [['art:stacc', '•', 'Staccato (Shift+S)'], ['art:stacciss', '▾', 'Staccatissimo'], ['art:ten', '–', 'Tenuto (Shift+N)'], ['art:acc', '>', 'Acento (Shift+V)'], ['art:marc', '^', 'Marcato (Shift+O)'], ['art:ferm', '𝄐', 'Fermata'], ['art:up', 'V', 'Arco para cima'], ['art:down', '⊓', 'Arco para baixo']] },
  { name: 'Ornamentos', items: [['art:tr', 'tr', 'Trinado'], ['art:mord', 'mord.', 'Mordente'], ['art:prall', 'prall', 'Mordente superior'], ['art:turn', '∽', 'Grupeto'], ['trem:1', '/', 'Tremolo (1 traço)'], ['trem:2', '//', 'Tremolo (2 traços)'], ['trem:3', '///', 'Tremolo (3 traços)'], ['arp', '⌇', 'Arpejo']] },
  { name: 'Notas de enfeite', items: [['grace:1', '♪̸', 'Apojatura breve / acciaccatura (/)'], ['grace:0', '♪', 'Apojatura'], ['graceUp', '↑', 'Enfeite um grau acima'], ['graceDown', '↓', 'Enfeite um grau abaixo'], ['graceDel', '✕', 'Remover enfeites']] },
  { name: 'Dinâmicas', items: ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'sfz', 'fp'].map((d) => ['dyn:' + d, d, 'Dinâmica ' + d]).concat([['line:cresc', '𝆒', 'Crescendo (<)'], ['line:dim', '𝆓', 'Diminuendo (>)']]) },
  { name: 'Linhas', items: [['line:slur', '⌒', 'Ligadura de expressão (S)'], ['line:cresc', '<', 'Crescendo'], ['line:dim', '>', 'Diminuendo'], ['line:8va', '8va', 'Oitava acima'], ['line:8vb', '8vb', 'Oitava abaixo'], ['line:ped', 'Ped.', 'Pedal'], ['lineDel', '✕', 'Remover linhas da seleção']] },
  { name: 'Repetições e saltos', items: [['m:repStart', '𝄆', 'Início de repetição'], ['m:repEnd', '𝄇', 'Fim de repetição'], ['volta:1.', '1.', 'Casa 1'], ['volta:2.', '2.', 'Casa 2'], ['volta:3.', '3.', 'Casa 3'], ['mk:segno', '𝄋', 'Segno'], ['mk:coda', '𝄌', 'Coda'], ['j:D.C.', 'D.C.', 'Da Capo'], ['j:D.C. al Fine', 'D.C. al Fine', 'Da Capo al Fine'], ['j:D.C. al Coda', 'D.C. al Coda', 'Da Capo al Coda'], ['j:D.S.', 'D.S.', 'Dal Segno'], ['j:D.S. al Fine', 'D.S. al Fine', 'Dal Segno al Fine'], ['j:D.S. al Coda', 'D.S. al Coda', 'Dal Segno al Coda'], ['j:Fine', 'Fine', 'Fine'], ['j:To Coda', 'To Coda', 'Ao Coda']] },
  { name: 'Barras de compasso', items: [['bar:double', '‖', 'Barra dupla'], ['bar:final', '𝄂', 'Barra final'], ['brk', '↵', 'Quebra de linha antes do compasso']] },
  { name: 'Claves', items: [['clef:treble', '𝄞', 'Clave de Sol'], ['clef:bass', '𝄢', 'Clave de Fá'], ['clef:alto', '𝄡³', 'Clave de Dó (3ª linha)'], ['clef:tenor', '𝄡⁴', 'Clave de Dó (4ª linha)'], ['clef:treble8', '𝄞₈', 'Clave de Sol 8vb'], ['clef:percussion', '𝄥', 'Percussão']] },
  { name: 'Armaduras e andamento', items: [['key', '♯♭', 'Mudança de tonalidade…'], ['txt:tempoText', 'Allegro', 'Texto de andamento…'], ['txt:bpm', '♩=', 'Metrônomo…']] },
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
      b.textContent = label;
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
    case 'clef': return setClefChange(arg);
    case 'key': return openKeyChange();
    case 'txt': return openText(arg);
    default: return null;
  }
}

// ---------- comandos ----------
const CMD = {
  new: openNew, library: openLibrary, instruments: openInstruments, props: openProps,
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
  save: () => saveFile('mvcp'),
  saveAs: () => saveFile('mvcp', true),
  backup: () => saveFile('backup'),
  exportXml: () => saveFile('xml'),
  exportMidi: () => download(safeName(S.score.title) + '.mid', toMIDI(S.score, buildTimeline(S.score)), 'audio/midi'),
  print: openPrint,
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
  rest: () => { if (S.mode === 'input') enterRest(); else deleteSel(); },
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
  transposeUp: () => transpose(1), transposeDown: () => transpose(-1),
};
function runCmd(name) { closeMenus(); if (CMD[name]) CMD[name](); }

function setZoom(z) {
  S.zoom = Math.max(0.4, Math.min(3, z));
  store.set('mvcp-zoom', S.zoom);
  scheduleRender();
}

// ---------- interface ----------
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
  let txt = S.mode === 'input' ? '<span class="mode-input">Entrada de notas</span>' : '<b>Seleção</b>';
  if (pos && list[pos.g]) {
    const sx = list[pos.g];
    const beat = pos.t / (1920 / S.score.timeDen) + 1;
    txt += ` · ${sx.part.name}${sx.part.staves.length > 1 ? ` (pauta ${sx.s + 1})` : ''} · ${VNAMES[pos.v || 0]} · Compasso ${pos.m + 1}, tempo ${+beat.toFixed(2)}`;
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
  if (S.mode === 'input') { enterNote(p, false); return; }
  const ev = getEv(S.sel);
  if (ev && !ev.rest) {
    edit(() => {
      const e = getEv(S.sel);
      const idx = S.sel.n != null ? S.sel.n : e.notes.length === 1 ? 0 : null;
      if (idx == null) return false;
      e.notes[idx] = p; M.sortNotes(e.notes); S.sel.n = e.notes.indexOf(p);
    });
  }
  playTone(midi, partOf(S.sel ? S.sel.g : 0)?.sound || 'piano', 0, 0.5, 0.7);
}

// ---------- eventos ----------
function closeMenus() { $$('.menu').forEach((m) => { m.hidden = true; }); }

function scorePoint(e) {
  const r = S.layout.svg.getBoundingClientRect();
  return { x: (e.clientX - r.left) / S.zoom, y: (e.clientY - r.top) / S.zoom };
}

function onScoreClick(e) {
  if (!S.layout || pinch.active || pinch.justEnded) return;
  const pt = scorePoint(e);
  const hit = hitTest(S.layout, pt.x, pt.y);
  $('#scoreWrap').focus({ preventScroll: true });
  S.selSpanner = null;
  if (!hit) {
    if (S.mode === 'normal') { S.sel = null; S.range = null; scheduleRender(); }
    return;
  }
  const g = hit.box.g, m = hit.box.m, t = hit.ev.t;
  if (S.mode === 'input') {
    const v = S.voice;
    S.cur = { g, v, m, t };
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
  if (e.shiftKey && (S.sel || S.range)) {
    const a = S.sel || { g: S.range.g0, m: S.range.m0 };
    S.range = { g0: Math.min(a.g, g), g1: Math.max(a.g, g), m0: Math.min(a.m, m), m1: Math.max(a.m, m) };
    scheduleRender();
    return;
  }
  S.range = null;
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
  if (!S.layout || S.mode !== 'input' || e.pointerType === 'touch') return;
  const pt = scorePoint(e);
  const hit = hitTest(S.layout, pt.x, pt.y);
  if (!hit) return drawShadow(S.layout, null);
  drawShadow(S.layout, hit, pitchFromY(hit.box.clef, hit.box.top, pt.y, hit.box.fifths), false, S.voice);
}

// zoom por pinça
const pinch = { active: false, d0: 0, z0: 1, justEnded: false };
function touchDist(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); }

const LETTERS = 'ABCDEFG';
function onKey(e) {
  if (document.querySelector('dialog[open]')) return;
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
  const k = e.key, ctrl = e.ctrlKey || e.metaKey;
  const done = () => { e.preventDefault(); updateUI(); };
  const digit = /^Digit[0-9]$/.test(e.code) ? +e.code.slice(5) : /^[0-9]$/.test(k) ? +k : null;

  if (ctrl && e.altKey && digit >= 1 && digit <= 4) { setVoice(digit - 1); return done(); }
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
    if (lk === 's') { autosave(); if (e.shiftKey) saveFile('mvcp', true); else if (S.fileHandle) saveFile('mvcp'); else toast('Salvo neste aparelho (use Arquivo → Salvar no Drive para uma cópia)'); return done(); }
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
    if (cmd) { e.preventDefault(); runCmd(cmd.dataset.cmd); return; }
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
  });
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
  wrap.addEventListener('pointermove', onScoreMove);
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
    setTimeout(() => k.classList.remove('down'), 180);
    pianoPress(+k.dataset.midi);
  });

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
    if ((S.sel || TEXT_KINDS[textKind].mprop) && val !== currentText()) applyText(val);
  });
  $('#textInput').addEventListener('keydown', (e) => {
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
async function openShared() {
  if (!/[?&]shared=1/.test(location.search) || !('caches' in window)) return;
  history.replaceState(null, '', location.pathname);
  try {
    const cache = await caches.open('mvcp-share');
    const r = await cache.match('shared-file');
    if (!r) return toast('Nenhum arquivo recebido');
    const name = decodeURIComponent(r.headers.get('x-name') || 'partitura.mvcp');
    const file = new File([await r.blob()], name);
    await cache.delete('shared-file');
    openFile(file);
  } catch (e) { toast('Não foi possível abrir o arquivo recebido'); }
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

function init() {
  if (!window.Vex) { document.body.innerHTML = '<p style="padding:20px">Não foi possível carregar o desenho de partituras.</p>'; return; }
  fillSelects();
  buildToolbar();
  buildPalettes();
  S.zoom = store.get('mvcp-zoom', window.innerWidth < 760 ? 0.8 : 1);
  if (store.get('mvcp-piano', false)) $('#piano').hidden = false;
  if (store.get('mvcp-pal', window.innerWidth >= 1000)) $('#palettePanel').hidden = false;
  buildPiano();
  bind();
  const cur = store.get('mvcp-current', null);
  const saved = cur ? store.get('mvcp-score-' + cur, null) : null;
  S.score = M.upgrade(saved && saved.parts ? saved : demoScore());
  changed();
  if (!saved) S.welcome = setTimeout(() => toast('Bem-vindo! Toque em "Notas" e depois na pauta para escrever.', 4000), 400);

  openShared();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* sem modo offline */ });
  }
}
window.MVCP = S; // útil para depuração
init();
