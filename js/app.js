// MVCriaPartitura — editor (modo de entrada de notas no estilo MuseScore).
import * as M from './model.js';
import { renderScore, hitTest, pitchFromY, drawCursor, drawShadow, drawPlayhead, findBox } from './render.js';
import { playTone, Player, buildTimeline, ensureAudio } from './audio.js';
import { toMusicXML, importFile, toMIDI, download, safeName } from './io.js';
import { INSTRUMENTS, FAMILIES, TEMPLATES, instById } from './instruments.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const S = {
  score: null, undo: [], redo: [],
  mode: 'normal', // 'normal' | 'input'
  cur: { g: 0, m: 0, t: 0 }, // cursor de entrada
  last: null, // último evento inserido {g,m,t,n}
  sel: null, // seleção {g,m,t,n}
  range: null, // faixa de compassos {g0,g1,m0,m1}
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
const kf = (g) => M.staffFifths(S.score, partOf(g) || { transpose: 0 }); // armadura escrita da pauta
const nMeasures = () => M.measureCount(S.score);
const getEv = (pos) => (pos && staffOf(pos.g) && staffOf(pos.g).measures[pos.m] ? M.eventAt(staffOf(pos.g).measures[pos.m], pos.t)?.ev || null : null);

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
  if (!M.eventAt(staffOf(S.cur.g).measures[S.cur.m], S.cur.t)) S.cur.t = 0;
  if (S.range && (S.range.g1 >= ng || S.range.m1 >= nm)) S.range = null;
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
function loadScore(score, msg) {
  clearTimeout(S.welcome);
  player.stop();
  S.score = score;
  if (!S.score.id) S.score.id = M.uid();
  S.undo = []; S.redo = []; S.sel = null; S.last = null; S.range = null;
  S.cur = { g: 0, m: 0, t: 0 };
  S.view = null;
  setMode('normal');
  changed();
  if (msg) toast(msg);
}

// ---------- desenho ----------
let rafId = 0;
function scheduleRender() { cancelAnimationFrame(rafId); rafId = requestAnimationFrame(renderNow); }
function renderNow() {
  const wrap = $('#scoreWrap');
  const width = wrap.clientWidth - (window.innerWidth < 760 ? 12 : 32);
  try {
    if (S.view != null && !S.score.parts[S.view]) S.view = null;
    S.layout = renderScore($('#score'), S.score, { zoom: S.zoom, width, sel: S.mode === 'normal' ? S.sel : (S.last ? { ...S.last } : null), range: S.range, only: S.view, multiRest: S.view != null });
  } catch (e) {
    console.error(e);
    toast('Erro ao desenhar: ' + e.message, 4000);
    return;
  }
  if (S.mode === 'input') drawCursor(S.layout, S.cur.g, S.cur.m, S.cur.t);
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
    if (S.sel) S.cur = { g: S.sel.g, m: S.sel.m, t: S.sel.t };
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
  if (t >= mlen()) { m++; t = 0; }
  if (m >= nMeasures()) M.appendMeasures(S.score, 1);
  return { g: S.cur.g, m, t };
}

function refDia(g) {
  const last = getEv(S.last);
  if (last && !last.rest && last.notes.length) {
    const n = S.last.n != null && last.notes[S.last.n] ? last.notes[S.last.n] : last.notes[last.notes.length - 1];
    return M.diatonic(n);
  }
  // procura a nota anterior na pauta
  const st = staffOf(g);
  for (let m = S.cur.m; m >= 0; m--) {
    const evs = M.eventsWithTicks(st.measures[m]).filter((x) => m < S.cur.m || x.t < S.cur.t).reverse();
    const f = evs.find((x) => !x.ev.rest);
    if (f) return M.diatonic(f.ev.notes[f.ev.notes.length - 1]);
  }
  return M.CLEF_CENTER[st.clef] ?? 34;
}

// ---------- entrada de notas ----------
function applyAlter(p) {
  if (S.alter != null) { p.alter = S.alter; S.alter = null; }
  return p;
}

function enterNote(pitch, addToChord = false) {
  const g = S.cur.g;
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
  edit(() => {
    const ev = { rest: false, dur: S.dur, dots: S.dots, notes: [{ ...pitch }] };
    const start = { ...S.cur };
    const pos = M.writeAt(S.score, staffOf(g), start.m, start.t, ev);
    S.last = { g, m: start.m, t: start.t, n: 0 };
    S.cur = normalizeCursor(pos);
  });
  playPitch(pitch, g);
  ensureVisible(S.cur.g, S.cur.m);
}

function enterRest() {
  edit(() => {
    const pos = M.writeAt(S.score, staffOf(S.cur.g), S.cur.m, S.cur.t, { rest: true, dur: S.dur, dots: S.dots, notes: [] });
    S.last = null;
    S.cur = normalizeCursor(pos);
  });
}

function letter(L, shift) {
  const g = S.cur.g;
  const fifths = kf(g);
  let ref = refDia(g);
  if (shift && S.last) {
    // adiciona acima da nota de referência
    const ev = getEv(S.last);
    if (ev && !ev.rest) ref = M.diatonic(ev.notes[ev.notes.length - 1]);
    let p = M.pitchFromLetter(L, ref, fifths);
    while (M.diatonic(p) <= ref) p = { ...p, oct: p.oct + 1 };
    return enterNote(applyAlter(p), true);
  }
  enterNote(applyAlter(M.pitchFromLetter(L, ref, fifths)));
}

function addInterval(n) {
  const tgt = S.mode === 'input' ? S.last : S.sel;
  const ev = getEv(tgt);
  if (!ev || ev.rest) return toast('Selecione uma nota primeiro');
  edit(() => {
    const e = getEv(tgt);
    const top = e.notes[e.notes.length - 1];
    const p = M.fromDiatonic(M.diatonic(top) + (n - 1), kf(tgt.g));
    if (!e.notes.some((q) => q.step === p.step && q.oct === p.oct)) e.notes.push(p);
    M.sortNotes(e.notes);
    tgt.n = e.notes.findIndex((q) => q.step === p.step && q.oct === p.oct);
    playPitch(p, tgt.g);
  });
}

function target() { return S.mode === 'input' ? S.last : S.sel; }

function shiftPitch(semis, octave = false) {
  const tgt = target();
  const ev = getEv(tgt);
  if (!ev || ev.rest) return;
  edit(() => {
    const e = getEv(tgt);
    const notes = tgt.n != null && e.notes[tgt.n] ? [e.notes[tgt.n]] : e.notes;
    const ref = notes[0];
    for (const n of notes) {
      if (octave) n.oct += semis > 0 ? 1 : -1;
      else Object.assign(n, M.spell(M.pitchMidi(n) + semis, kf(tgt.g), semis > 0));
    }
    M.sortNotes(e.notes);
    if (tgt.n != null) tgt.n = e.notes.indexOf(ref);
    playEvent(notes.length === 1 ? { notes } : e, tgt.g);
  });
}

function setAccidental(alter) {
  if (S.mode === 'input' && !target()) {
    S.alter = S.alter === alter ? null : alter;
    updateUI();
    return;
  }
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
    if (ev) edit(() => M.changeDuration(S.score, staffOf(S.sel.g), S.sel.m, S.sel.t, dur, 0));
  }
  updateUI();
}

function toggleDot() {
  S.dots = S.dots ? 0 : 1;
  if (S.mode === 'normal' && S.sel) {
    const ev = getEv(S.sel);
    if (ev && !ev.mr) {
      S.dur = ev.dur;
      edit(() => M.changeDuration(S.score, staffOf(S.sel.g), S.sel.m, S.sel.t, ev.dur, ev.dots ? 0 : 1));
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
      const pos = M.writeAt(S.score, staffOf(S.cur.g), start.m, start.t, { rest: false, dur: S.dur, dots: S.dots, notes });
      S.last = { g: S.cur.g, m: start.m, t: start.t, n: null };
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
    const pos = M.writeAt(S.score, staffOf(S.cur.g), start.m, start.t, { rest: false, dur: ev.dur, dots: ev.dots, notes: JSON.parse(JSON.stringify(ev.notes)) });
    S.last = { g: S.cur.g, m: start.m, t: start.t, n: null };
    S.cur = normalizeCursor(pos);
  });
  playEvent(ev, S.cur.g);
}

function toggleArt(a) {
  const tgt = target();
  const ev = getEv(tgt);
  if (!ev || ev.rest) return toast('Selecione uma nota');
  edit(() => {
    const e = getEv(tgt);
    e.art = e.art || [];
    if (e.art.includes(a)) e.art = e.art.filter((x) => x !== a); else e.art.push(a);
    if (!e.art.length) delete e.art;
  });
}

function setDynamic(d) {
  const tgt = target();
  const ev = getEv(tgt);
  if (!ev) return toast('Selecione uma nota');
  edit(() => { const e = getEv(tgt); if (!d || d === '-' || e.dyn === d) delete e.dyn; else e.dyn = d; });
}

// ---------- seleção / navegação ----------
function allPositions(g) {
  const out = [];
  staffOf(g).measures.forEach((meas, m) => M.eventsWithTicks(meas).forEach((x) => out.push({ g, m, t: x.t })));
  return out;
}
function movePos(pos, dir) {
  const list = allPositions(pos.g);
  const i = list.findIndex((p) => p.m === pos.m && p.t === pos.t);
  const j = Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i) + dir));
  return list[j];
}
function arrow(dir) {
  if (S.mode === 'input') {
    const p = movePos(S.cur, dir);
    if (dir > 0 && p.m === S.cur.m && p.t === S.cur.t && S.cur.m === nMeasures() - 1) {
      // fim da partitura: nada
    }
    S.cur = { ...p };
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
    S.cur = { g: Math.max(0, Math.min(ng - 1, S.cur.g + dir)), m: S.cur.m, t: 0 };
    S.last = null;
  } else if (S.sel) {
    const g = Math.max(0, Math.min(ng - 1, S.sel.g + dir));
    const c = M.eventCovering(staffOf(g).measures[S.sel.m], S.sel.t) || { t: 0 };
    S.sel = { g, m: S.sel.m, t: c.t, n: null };
  }
  scheduleRender();
}

function deleteSel() {
  if (S.mode === 'input') {
    // Backspace: apaga a última nota e volta o cursor
    if (S.last) {
      const L = S.last;
      edit(() => {
        const ev = getEv(L);
        if (ev) M.replaceRange(S.score, staffOf(L.g).measures[L.m], L.t, M.evLen(ev), M.restsOf(M.evLen(ev)));
        S.cur = { g: L.g, m: L.m, t: M.eventAt(staffOf(L.g).measures[L.m], L.t) ? L.t : 0 };
        S.last = null;
      });
    } else arrow(-1);
    return;
  }
  if (S.range) {
    const r = S.range;
    edit(() => {
      for (let g = r.g0; g <= r.g1; g++) for (let m = r.m0; m <= r.m1; m++) staffOf(g).measures[m] = [M.measureRest(S.score)];
    });
    return;
  }
  const ev = getEv(S.sel);
  if (!ev) return;
  edit(() => {
    const e = getEv(S.sel);
    if (!e.rest && S.sel.n != null && e.notes.length > 1) { e.notes.splice(S.sel.n, 1); S.sel.n = null; return; }
    if (e.rest) { delete e.dyn; delete e.harm; return; }
    const len = M.evLen(e);
    M.replaceRange(S.score, staffOf(S.sel.g).measures[S.sel.m], S.sel.t, len, [{ rest: true, dur: e.dur, dots: e.dots, notes: [] }]);
    if (!M.eventAt(staffOf(S.sel.g).measures[S.sel.m], S.sel.t)) S.sel.t = 0;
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
    for (let g = r.g0; g <= r.g1; g++) data.push(staffOf(g).measures.slice(r.m0, r.m1 + 1));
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
  const pos = S.mode === 'input' ? S.cur : S.sel || (S.range ? { g: S.range.g0, m: S.range.m0, t: 0 } : null);
  if (!pos) return toast('Selecione onde colar');
  if (S.clip.kind === 'measures') {
    if (S.clip.timeNum !== S.score.timeNum || S.clip.timeDen !== S.score.timeDen) return toast('A fórmula de compasso é diferente');
    edit(() => {
      const ng = staves().length;
      S.clip.data.forEach((ms, k) => {
        const g = pos.g + k;
        if (g >= ng) return;
        ms.forEach((meas, j) => {
          const m = pos.m + j;
          while (nMeasures() <= m) M.appendMeasures(S.score, 1);
          staffOf(g).measures[m] = JSON.parse(JSON.stringify(meas));
        });
      });
      S.range = { g0: pos.g, g1: Math.min(ng - 1, pos.g + S.clip.data.length - 1), m0: pos.m, m1: pos.m + S.clip.data[0].length - 1 };
    });
  } else {
    edit(() => {
      const e = JSON.parse(JSON.stringify(S.clip.data));
      delete e.mr;
      if (S.clip.data.mr) { Object.assign(e, { dur: 1920, dots: 0 }); }
      const p = M.writeAt(S.score, staffOf(pos.g), pos.m, pos.t, e);
      if (S.mode === 'input') { S.last = { g: pos.g, m: pos.m, t: pos.t, n: null }; S.cur = normalizeCursor(p); }
    });
  }
}

function transpose(semis) {
  const r = S.range;
  edit(() => {
    staves().forEach(({ staff }, g) => {
      if (r && (g < r.g0 || g > r.g1)) return;
      staff.measures.forEach((meas, m) => {
        if (r && (m < r.m0 || m > r.m1)) return;
        meas.forEach((ev) => { if (!ev.rest) M.transposeEvent(ev, semis, kf(g)); });
      });
    });
  });
  toast(r ? 'Seleção transposta' : 'Partitura transposta');
}

// ---------- texto: letra e cifra ----------
let textKind = 'lyric';
function openText(kind) {
  const tgt = target();
  if (!getEv(tgt)) return toast('Selecione uma nota primeiro');
  if (S.mode === 'input') { S.sel = { ...tgt }; setMode('normal'); }
  textKind = kind;
  $('#textTitle').textContent = kind === 'lyric' ? 'Letra' : 'Cifra (ex.: C, Am7, G/B)';
  $('#textHint').textContent = kind === 'lyric' ? 'Enter = próxima nota. Use hífen no fim da sílaba (ex.: "can-").' : 'Enter = próximo tempo/nota.';
  $('#textInput').value = getEv(S.sel)[kind === 'lyric' ? 'lyric' : 'harm'] || '';
  const d = $('#dlgText');
  if (!d.open) d.showModal();
  $('#textInput').focus();
  $('#textInput').select();
}
function applyText(val) {
  const key = textKind === 'lyric' ? 'lyric' : 'harm';
  edit(() => { const e = getEv(S.sel); if (!e) return false; if (val) e[key] = val; else delete e[key]; });
}
function nextTextTarget() {
  let p = S.sel;
  for (let k = 0; k < 2000; k++) {
    const np = movePos(p, 1);
    if (np.m === p.m && np.t === p.t) return false;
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
async function openFile(file) {
  try {
    const s = await importFile(file);
    const note = s.importNote; delete s.importNote;
    loadScore(s, `Aberto: ${s.title} — ${s.parts.length} instrumento(s)${note ? '. ' + note : ''}`);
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
    const parts = instDraft.map((d) => {
      if (d.ref) { d.ref.name = d.name || d.ref.name; return d.ref; }
      const p = M.makePart(S.score, d.inst, d.name);
      if (d.name !== instById(d.inst).name) p.abbr = d.name.slice(0, 5) + '.';
      return p;
    });
    S.score.parts = parts;
  });
  S.sel = null; S.last = null; S.range = null; S.cur = { g: 0, m: 0, t: 0 };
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
    const nk = +f.key.value;
    if (nk !== sc.keyFifths) sc.keyFifths = nk;
    if (tn !== sc.timeNum || td !== sc.timeDen) { sc.timeNum = tn; sc.timeDen = td; M.rebar(sc); }
  });
  S.sel = null; S.last = null; S.range = null; S.cur = { g: 0, m: 0, t: 0 };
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
    row.querySelector('b').textContent = it.title || 'Sem título' + (id === S.score.id ? ' (aberta)' : '');
    if (id === S.score.id) row.querySelector('b').textContent += ' (aberta)';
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

// ---------- comandos ----------
const CMD = {
  new: openNew, library: openLibrary, instruments: openInstruments, props: openProps,
  open: () => $('#fileInput').click(),
  save: () => download(safeName(S.score.title) + '.mvcp', JSON.stringify(S.score), 'application/json'),
  exportXml: () => download(safeName(S.score.title) + '.musicxml', toMusicXML(S.score), 'application/vnd.recordare.musicxml+xml'),
  exportMidi: () => download(safeName(S.score.title) + '.mid', toMIDI(S.score, buildTimeline(S.score)), 'audio/midi'),
  print: openPrint,
  help: () => $('#dlgHelp').showModal(),
  undo, redo,
  play: togglePlay,
  zoomIn: () => setZoom(S.zoom * 1.15), zoomOut: () => setZoom(S.zoom / 1.15),
  togglePiano: () => { const p = $('#piano'); p.hidden = !p.hidden; store.set('mvcp-piano', !p.hidden); scheduleRender(); },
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
    S.sel = null; S.range = null; S.last = null; S.cur = { g: S.cur.g, m: Math.min(r[0], nMeasures() - 1), t: 0 };
  },
  copy, paste,
  selectAll: () => { S.range = { g0: 0, g1: staves().length - 1, m0: 0, m1: nMeasures() - 1 }; S.sel = { g: 0, m: 0, t: 0, n: null }; setMode('normal'); },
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
}

function updateUI() {
  $$('[data-dur]').forEach((b) => b.classList.toggle('on', +b.dataset.dur === S.dur));
  $('[data-cmd="dot"]').classList.toggle('on', !!S.dots);
  $('[data-cmd="toggleInput"]').classList.toggle('on', S.mode === 'input');
  $('[data-cmd="chordMode"]').classList.toggle('on', S.chord);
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
    txt += ` · ${sx.part.name}${sx.part.staves.length > 1 ? ` (pauta ${sx.s + 1})` : ''} · Compasso ${pos.m + 1}, tempo ${+beat.toFixed(2)}`;
  }
  if (S.range) txt += ` · Compassos ${S.range.m0 + 1}–${S.range.m1 + 1} selecionados`;
  txt += ` · Duração: ${M.DUR_PT[S.dur]}${S.dots ? ' pontuada' : ''}`;
  if (S.alter != null) txt += ` · próxima nota: ${{ '-2': '𝄫', '-1': '♭', 0: '♮', 1: '♯', 2: '𝄪' }[S.alter]}`;
  const sev = getEv(S.mode === 'input' ? S.last : S.sel);
  if (sev && !sev.rest) txt += ` · ${sev.notes.map(M.pitchName).join(' + ')}`;
  if (S.mode === 'normal' && !S.sel) txt += ' · Toque numa nota para selecionar, ou em "Notas" para escrever';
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
  const fifths = kf(S.mode === 'input' ? S.cur.g : S.sel ? S.sel.g : 0);
  let p = M.spell(midi, fifths);
  if (S.mode === 'input') {
    enterNote(p, false);
    return;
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
  if (!hit) {
    if (S.mode === 'normal') { S.sel = null; S.range = null; scheduleRender(); }
    return;
  }
  const g = hit.box.g, m = hit.box.m, t = hit.ev.t;
  if (S.mode === 'input') {
    S.cur = { g, m, t };
    const p = applyAlter(pitchFromY(hit.box.clef, hit.box.top, pt.y, hit.box.fifths));
    if (e.shiftKey || S.chord) {
      const ev = getEv({ g, m, t });
      if (ev && !ev.rest) { S.last = { g, m, t, n: null }; enterNote(p, true); return; }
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
  S.sel = { g, m, t, n };
  if (!ev.rest) S.dur = ev.dur, S.dots = ev.dots;
  playEvent(n != null ? { notes: [ev.notes[n]] } : ev, g);
  scheduleRender();
}

function onScoreDblClick(e) {
  if (!S.layout || S.mode === 'input') return;
  const pt = scorePoint(e);
  const hit = hitTest(S.layout, pt.x, pt.y);
  if (!hit) return;
  S.sel = { g: hit.box.g, m: hit.box.m, t: hit.ev.t, n: null };
  setMode('input');
}

function onScoreMove(e) {
  if (!S.layout || S.mode !== 'input' || e.pointerType === 'touch') return;
  const pt = scorePoint(e);
  const hit = hitTest(S.layout, pt.x, pt.y);
  if (!hit) return drawShadow(S.layout, null);
  drawShadow(S.layout, hit, pitchFromY(hit.box.clef, hit.box.top, pt.y, hit.box.fifths), false);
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

  if (ctrl) {
    const lk = k.toLowerCase();
    if (lk === 'z' && !e.shiftKey) { undo(); return done(); }
    if (lk === 'y' || (lk === 'z' && e.shiftKey)) { redo(); return done(); }
    if (lk === 'c') { copy(); return done(); }
    if (lk === 'v') { paste(); return done(); }
    if (lk === 'a') { CMD.selectAll(); return done(); }
    if (lk === 'b') { CMD.addMeasure(); return done(); }
    if (lk === 'l') { openText('lyric'); return done(); }
    if (lk === 'k') { openText('harm'); return done(); }
    if (lk === 's') { autosave(); toast('Salvo neste aparelho'); return done(); }
    if (k === 'ArrowUp') { shiftPitch(12, true); return done(); }
    if (k === 'ArrowDown') { shiftPitch(-12, true); return done(); }
    if (k === 'Delete' || k === 'Backspace') { CMD.deleteMeasure(); return done(); }
    if (k === '=' || k === '+') { setZoom(S.zoom * 1.15); return done(); }
    if (k === '-') { setZoom(S.zoom / 1.15); return done(); }
    return;
  }
  if (e.altKey && /^[2-9]$/.test(k)) { addInterval(+k); return done(); }
  if (e.altKey && /^Digit[2-9]$/.test(e.code)) { addInterval(+e.code.slice(5)); return done(); }

  if (k === ' ') { togglePlay(); return done(); }
  if (k === 'Escape') { if (S.mode === 'input') setMode('normal'); else { S.sel = null; S.range = null; scheduleRender(); } return done(); }
  if (k === 'n' || k === 'N') {
    if (e.shiftKey && S.mode !== 'input') { toggleArt('ten'); return done(); }
    if (!e.shiftKey) { CMD.toggleInput(); return done(); }
  }
  if (e.shiftKey && 'SVO'.includes(k.toUpperCase()) && k.length === 1 && !LETTERS.includes(k.toUpperCase())) {
    toggleArt({ S: 'stacc', V: 'acc', O: 'marc' }[k.toUpperCase()]); return done();
  }
  if (e.shiftKey && k.toUpperCase() === 'N') { toggleArt('ten'); return done(); }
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
  } else {
    if (k === '0' && S.sel) { deleteSel(); return done(); }
    if (k.toUpperCase() === 'R' && S.sel) { repeatLast(); return done(); }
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
    const a = e.target.closest('[data-acc]');
    if (a) { setAccidental(+a.dataset.acc); return; }
    const ar = e.target.closest('[data-art]');
    if (ar) { toggleArt(ar.dataset.art); return; }
  });
  $('#viewSelect').addEventListener('change', (e) => {
    S.view = e.target.value === '' ? null : +e.target.value;
    // mantém o cursor numa pauta visível
    if (S.view != null) {
      const first = staves().findIndex((x) => x.p === S.view);
      if (partOf(S.cur.g) !== S.score.parts[S.view]) S.cur = { g: first, m: S.cur.m, t: 0 };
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
  // arrastar e soltar arquivo
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) openFile(f); });

  // piano
  const keys = $('#pianoKeys');
  keys.addEventListener('pointerdown', (e) => {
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
    if (action === 'cancel') return; // aplicado no evento "close
    e.preventDefault();
    if (action === 'clear') { applyText(''); $('#textInput').value = ''; return; }
    applyText(val);
    if (nextTextTarget()) {
      $('#textInput').value = getEv(S.sel)[textKind === 'lyric' ? 'lyric' : 'harm'] || '';
      $('#textInput').focus();
    } else $('#dlgText').close();
  });
  $('#dlgText').addEventListener('close', () => {
    const val = $('#textInput').value.trim();
    if (S.sel && val !== (getEv(S.sel)?.[textKind === 'lyric' ? 'lyric' : 'harm'] || '')) applyText(val);
  });
  $('#textInput').addEventListener('keydown', (e) => {
    if (e.key === ' ' && textKind === 'lyric' && !e.shiftKey) {
      // espaço = próxima nota (como no MuseScore)
      e.preventDefault();
      applyText($('#textInput').value.trim());
      if (nextTextTarget()) $('#textInput').value = getEv(S.sel).lyric || '';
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
  S.zoom = store.get('mvcp-zoom', window.innerWidth < 760 ? 0.8 : 1);
  if (store.get('mvcp-piano', false)) $('#piano').hidden = false;
  buildPiano();
  bind();
  const cur = store.get('mvcp-current', null);
  const saved = cur ? store.get('mvcp-score-' + cur, null) : null;
  S.score = saved && saved.parts ? saved : demoScore();
  changed();
  if (!saved) S.welcome = setTimeout(() => toast('Bem-vindo! Toque em "Notas" e depois na pauta para escrever.', 4000), 400);

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* sem modo offline */ });
  }
}
window.MVCP = S; // útil para depuração
init();
