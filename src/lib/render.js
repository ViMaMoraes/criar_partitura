// Desenho da partitura com VexFlow + mapa de posições para clique/toque.
import { instById, drumAt } from './instruments';
const instName = (id) => instById(id).name;
// Tablatura: escolhe corda e casa para cada nota do acorde (menor casa possível, uma nota por corda)
export function tabPositions(notes, tuning, transpose) {
  const n = tuning.length, used = new Set(), out = [];
  const midis = notes.map((q) => pitchMidi(q) + transpose).sort((a, b) => b - a);
  for (const midi of midis) {
    let best = null;
    tuning.forEach((open, i) => {
      const fret = midi - open;
      if (fret < 0 || fret > 19 || used.has(i)) return;
      if (!best || fret < best.fret) best = { i, fret };
    });
    if (best) { used.add(best.i); out.push({ str: n - best.i, fret: best.fret }); }
  }
  return out;
}
import {
  DUR_VF, pitchMidi, measureLenAt, timeAt, keyAlter, staffList, measureCount, diatonic, fromDiatonic, eventsWithTicks, staffFifths,
  voicesIn, clefAt, mprops,
} from './model';

import Vex from 'vexflow';
const VF = () => Vex.Flow;
const KEY_NAMES = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const REST_KEY = { treble: 'b/4', treble8: 'b/4', bass: 'd/3', alto: 'c/4', tenor: 'a/3', percussion: 'b/4' };
const REST_UP = { treble: 'e/5', treble8: 'e/5', bass: 'g/3', alto: 'f/4', tenor: 'd/4', percussion: 'e/5' };
const REST_DOWN = { treble: 'g/4', treble8: 'g/4', bass: 'b/2', alto: 'a/3', tenor: 'f/3', percussion: 'g/4' };
// Posição diatônica da linha superior de cada clave (escrita).
const TOP_DIA = { treble: 38, treble8: 38, bass: 26, alto: 32, tenor: 30, percussion: 38 };
const ACC = { '-2': 'bb', '-1': 'b', 0: 'n', 1: '#', 2: '##' };
const ART = { stacc: 'a.', acc: 'a>', ten: 'a-', marc: 'a^', ferm: 'a@a', stacciss: 'av', up: 'a|', down: 'am' };
const ORN = { tr: 'tr', mord: 'mordent', prall: 'mordent_inverted', turn: 'turn' };
// sempre acima da pauta (como no MuseScore): fermata, arcadas e marcato
const ALWAYS_ABOVE = new Set(['ferm', 'up', 'down', 'marc']);
// glifos para desenhar uma marca acima do "3" da quiáltera
const ABOVE_GLYPH = { up: 'stringsUpBow', down: 'stringsDownBow', ferm: 'fermataAbove', marc: 'articMarcatoAbove', tr: 'ornamentTrill', mord: 'ornamentShortTrill', prall: 'ornamentMordent', turn: 'ornamentTurn' };
export const VOICE_COLORS = ['#1a73e8', '#0f9d58', '#e67c00', '#9334e6'];
const SEL = VOICE_COLORS[0];
const SVGNS = 'http://www.w3.org/2000/svg';
const JUMPS = { 'D.C.': 'DC', 'D.C. al Fine': 'DC_AL_FINE', 'D.C. al Coda': 'DC_AL_CODA', 'D.S.': 'DS', 'D.S. al Fine': 'DS_AL_FINE', 'D.S. al Coda': 'DS_AL_CODA', Fine: 'FINE', 'To Coda': 'TO_CODA' };

const vfClef = (c) => (c === 'treble8' ? 'treble' : c);

// ---------- diagramas de acorde (violão, afinação padrão) ----------
const OPEN = {
  C: [-1, 3, 2, 0, 1, 0], Cm: [-1, 3, 5, 5, 4, 3], C7: [-1, 3, 2, 3, 1, 0], Cmaj7: [-1, 3, 2, 0, 0, 0],
  D: [-1, -1, 0, 2, 3, 2], Dm: [-1, -1, 0, 2, 3, 1], D7: [-1, -1, 0, 2, 1, 2], Dm7: [-1, -1, 0, 2, 1, 1], Dmaj7: [-1, -1, 0, 2, 2, 2],
  E: [0, 2, 2, 1, 0, 0], Em: [0, 2, 2, 0, 0, 0], E7: [0, 2, 0, 1, 0, 0], Em7: [0, 2, 0, 0, 0, 0], Emaj7: [0, 2, 1, 1, 0, 0],
  G: [3, 2, 0, 0, 0, 3], G7: [3, 2, 0, 0, 0, 1], Gmaj7: [3, 2, 0, 0, 0, 2],
  A: [-1, 0, 2, 2, 2, 0], Am: [-1, 0, 2, 2, 1, 0], A7: [-1, 0, 2, 0, 2, 0], Am7: [-1, 0, 2, 0, 1, 0], Amaj7: [-1, 0, 2, 1, 2, 0],
  F: [1, 3, 3, 2, 1, 1], Fm: [1, 3, 3, 1, 1, 1],
};
const SHAPES = {
  E: { '': [0, 2, 2, 1, 0, 0], m: [0, 2, 2, 0, 0, 0], 7: [0, 2, 0, 1, 0, 0], m7: [0, 2, 0, 0, 0, 0], maj7: [0, -1, 1, 1, 0, -1] },
  A: { '': [-1, 0, 2, 2, 2, 0], m: [-1, 0, 2, 2, 1, 0], 7: [-1, 0, 2, 0, 2, 0], m7: [-1, 0, 2, 0, 1, 0], maj7: [-1, 0, 2, 1, 2, 0] },
};
const NOTE_SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export function chordFrets(name) {
  const m = /^([A-G])([#b♯♭]?)(m(?!aj)|)(maj7|7|m7)?/.exec((name || '').trim());
  if (!m) return null;
  const root = m[1], acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0;
  let kind = (m[3] || '') + (m[4] || '');
  if (kind === 'm7' || kind === 'mm7') kind = 'm7';
  const key = root + (acc ? '' : '') + kind;
  if (!acc && OPEN[key]) return OPEN[key];
  const semi = (NOTE_SEMI[root] + acc + 12) % 12;
  const shapeKind = SHAPES.E[kind] ? kind : kind.startsWith('m') ? 'm' : '';
  const fE = (semi - 4 + 12) % 12 || 12, fA = (semi - 9 + 12) % 12 || 12;
  const [shape, fret] = fE <= fA ? [SHAPES.E[shapeKind], fE] : [SHAPES.A[shapeKind], fA];
  return shape.map((f) => (f < 0 ? -1 : f + fret));
}
function drawDiagram(svg, x, y, name) {
  const frets = chordFrets(name);
  if (!frets) return;
  const g = svgEl('g', { class: 'diagram' }, svg);
  const played = frets.filter((f) => f > 0);
  const minF = played.length ? Math.min(...played) : 1;
  const base = Math.max(...frets) > 4 ? minF : 1;
  const W = 30, H = 32, sx = W / 5, sy = H / 4, left = x - W / 2;
  svgEl('text', { x, y: y - 14, 'text-anchor': 'middle', 'font-family': 'Arial', 'font-size': 11, 'font-weight': 'bold', fill: '#111', stroke: 'none' }, g).textContent = name;
  for (let i = 0; i < 6; i++) svgEl('line', { x1: left + i * sx, x2: left + i * sx, y1: y, y2: y + H, stroke: '#333', 'stroke-width': 0.8 }, g);
  for (let j = 0; j <= 4; j++) svgEl('line', { x1: left, x2: left + W, y1: y + j * sy, y2: y + j * sy, stroke: '#333', 'stroke-width': j === 0 && base === 1 ? 2.5 : 0.8 }, g);
  if (base > 1) svgEl('text', { x: left - 4, y: y + sy * 0.8, 'text-anchor': 'end', 'font-family': 'Arial', 'font-size': 8, fill: '#333', stroke: 'none' }, g).textContent = base + 'fr';
  frets.forEach((f, i) => {
    const cx = left + i * sx;
    if (f < 0) svgEl('text', { x: cx, y: y - 2, 'text-anchor': 'middle', 'font-family': 'Arial', 'font-size': 7, fill: '#333', stroke: 'none' }, g).textContent = '×';
    else if (f === 0) svgEl('circle', { cx, cy: y - 4, r: 2, fill: 'none', stroke: '#333', 'stroke-width': 0.8 }, g);
    else svgEl('circle', { cx, cy: y + (f - base + 0.5) * sy, r: 2.4, fill: '#111', stroke: 'none' }, g);
  });
}
// Letra: verso 1 em ev.lyric; versos 2+ em ev.lyrics[1..]
export const verses = (ev) => { const out = [ev.lyric || '']; (ev.lyrics || []).forEach((x, i) => { if (i > 0) out[i] = x || ''; }); return out; };
const verseCount = (ev) => { const v = verses(ev); let n = 0; v.forEach((x, i) => { if (x) n = i + 1; }); return n; };

export function pitchFromY(clef, topY, y, fifths) {
  const pos = Math.round((y - topY) / 5); // meio espaço = 5 unidades
  return fromDiatonic(TOP_DIA[clef] - pos, fifths);
}
export function yForPitch(clef, topY, p) {
  return topY + (TOP_DIA[clef] - diatonic(p)) * 5;
}

function svgEl(name, attrs, parent) {
  const el = document.createElementNS(SVGNS, name);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(el);
  return el;
}

function staffMeasures(staff, m) {
  return voicesIn(staff, m).map((v) => ({ v, meas: v ? staff.voices[v][m] : staff.measures[m] }));
}

// Largura mínima de um compasso, baseada na voz mais "densa".
function measureMinWidth(score, staves, m) {
  let w = 0;
  for (const { staff } of staves) {
    for (const { meas } of staffMeasures(staff, m)) {
      let sw = 0;
      for (const ev of meas) {
        if (ev.mr) { sw += 60; continue; }
        // larguras próximas às do MuseScore (pausas ocupam um pouco menos que notas)
        const base = (ev.dur >= 1920 ? 44 : ev.dur >= 960 ? 40 : ev.dur >= 480 ? 32 : ev.dur >= 240 ? 26 : 23) * (ev.rest ? 0.85 : 1);
        sw += base + (ev.dots ? 8 : 0) + ((ev.notes || []).some((n) => n.alter) ? 10 : 0) + (ev.grace ? 18 * ev.grace.length : 0) +
          Math.max(0, ...verses(ev).map((x) => x.length * 7 - base)) + (ev.arp ? 10 : 0);
      }
      w = Math.max(w, sw);
    }
  }
  const p = mprops(score, m);
  return w + 24 + (p.time && m > 0 ? 30 : 0) + (p.key != null && m > 0 ? 50 : 0) + (staves.some(({ staff }) => staff.clefCh && staff.clefCh[m] && m > 0) ? 30 : 0) + (p.repStart ? 10 : 0) + (p.repEnd ? 10 : 0);
}

export function renderScore(el, score, opts) {
  const vf = VF();
  const zoom = opts.zoom || 1;
  const onlyIdx = opts.only != null && score.parts[opts.only] ? opts.only : null;
  // as partes têm o próprio estilo (como no MuseScore); se não tiver, usa o da grade
  const st0 = (onlyIdx != null && score.partStyle) || score.style || {};
  const scale = st0.scale || 1; // tamanho da pauta
  // Modo página (A4): largura fixa, margens e quebras de página. 1 mm = PAGE_W / 210 unidades.
  const page = !!opts.page;
  const PAGE_W = 1130, PAGE_H = Math.round(PAGE_W * 297 / 210), MX = page ? 64 : 0;
  const W = page ? Math.round(PAGE_W / scale) : Math.max(480, Math.floor((opts.width || el.clientWidth || 900) / (zoom * scale)));
  const pageH = page ? PAGE_H / scale : 0;
  const gapF = st0.staffGap || 1, sysGap = st0.sysGap == null ? 20 : st0.sysGap, noteF = st0.noteSpacing || 1, perLine = st0.perLine || 0;
  const only = opts.only != null && score.parts[opts.only] ? opts.only : null;
  const staves = staffList(score).map((x, g) => ({ ...x, g })).filter((x) => only == null || x.p === only).map((x, oi) => ({ ...x, oi }));
  const parts = only == null ? score.parts : [score.parts[only]];
  const nM = measureCount(score);
  const timeStrAt = (m) => timeAt(score, m).join('/');
  const pickup = !!(score.mp && score.mp[0] && score.mp[0].len);
  const timeShown = (m) => m === 0 || !!(score.mp && score.mp[m] && score.mp[m].time);
  const maxFifths = Math.max(...staves.map((x) => Math.abs(staffFifths(score, x.part, 0))), 2);

  const showNames = only == null;
  const longName = Math.max(0, ...parts.map((p) => p.name.length));
  const leftFirst = MX + (showNames ? 20 + Math.min(170, longName * 7.8 + 18) : 10);
  const leftOther = MX + (showNames ? 20 + Math.min(80, Math.max(0, ...parts.map((p) => p.abbr.length)) * 7 + 18) : 10);
  const right = MX + 20;
  const begW = (m) => 38 + maxFifths * 10 + (m === 0 || (score.mp && score.mp[m] && score.mp[m].time) ? 30 : 0) + 6;

  // --- unidades: compasso normal ou pausa de vários compassos (só nas partes) ---
  const breaksMM = (m) => { const p = mprops(score, m); return p.repStart || p.repEnd || p.volta || p.jump || p.marker || p.reh || p.bpm || p.tempoText || p.key != null || p.bar || p.time || p.len; };
  const restOnly = (e) => e.rest && !e.dyn && !e.text && !e.harm && !(e.art && e.art.length) && !verses(e).some(Boolean) && !e.instCh;
  const emptyMeasure = (m) => staves.every(({ staff }) => [staff.measures[m], ...Object.values(staff.voices || {}).map((v) => v[m] || [])].every((meas) => meas.every(restOnly)))
    && !breaksMM(m) && !(score.spanners || []).some((sp) => sp.a.m <= m && sp.b.m >= m && staves.some((x) => x.g === sp.g));
  // juntar pausas: opção do Estilo (padrão: ligado nas partes, desligado na grade, como no MuseScore)
  const multiRest = st0.mmRest != null ? !!st0.mmRest : !!opts.multiRest;
  const stretch = st0.stretch || {}; // largura de cada compasso (arrastando a barra)
  const units = [];
  for (let m = 0; m < nM; m++) {
    const prev = units[units.length - 1];
    if (multiRest && emptyMeasure(m)) {
      if (prev && prev.mm) prev.ms.push(m); else units.push({ ms: [m], mm: true });
    } else units.push({ ms: [m], mm: false });
  }
  units.forEach((u) => { if (u.ms.length < 2) u.mm = false; });
  const unitW = (u) => (u.mm ? 130 : measureMinWidth(score, staves, u.ms[0]) * noteF * Math.max(0.3, Math.min(4, stretch[u.ms[0]] || 1)));

  // --- distribui em sistemas (linhas) ---
  const systems = [];
  let cur = null;
  for (const u of units) {
    let w = unitW(u) + (cur && cur.units.length ? 0 : begW(u.ms[0]));
    if (cur && cur.sum + w > cur.avail && cur.units.length) cur = null;
    if (cur && mprops(score, u.ms[0]).brk) cur = null; // quebra de linha manual
    if (cur && perLine && cur.measures.length >= perLine) cur = null; // compassos por linha (Estilo)
    if (!cur) {
      const left = systems.length === 0 ? leftFirst : leftOther;
      cur = { units: [], measures: [], widths: [], sum: 0, avail: W - left - right, left };
      systems.push(cur);
      w = unitW(u) + begW(u.ms[0]);
    }
    cur.units.push(u); cur.measures.push(...u.ms); cur.widths.push(w); cur.sum += w;
  }
  systems.forEach((s, i) => {
    const last = i === systems.length - 1;
    const f = !last || s.sum > s.avail * 0.55 ? s.avail / s.sum : Math.min(1.5, s.avail / s.sum);
    s.widths = s.widths.map((w) => w * f);
  });

  // --- posições verticais: o espaço de cada linha depende do que há nela (como no MuseScore) ---
  const nVerses = staves.map(({ staff }) => { let n = 0; [staff.measures, ...Object.values(staff.voices || {})].forEach((tr) => tr.forEach((ms) => ms.forEach((e) => { n = Math.max(n, verseCount(e)); }))); return n; });
  const topOf = (m) => { const p = mprops(score, m); return m === 0 || p.volta || p.reh || p.bpm || p.tempoText || p.jump || p.marker; };
  const OY = page ? 40 : 0; // margem de cima da página
  let y = (score.title || score.composer || only != null || opts.placeholders ? 120 : 30) + OY;
  const emptyIn = (staff, ms) => ms.every((m) => {
    const tr = [staff.measures[m], ...Object.values(staff.voices || {}).map((v) => v[m] || [])];
    return tr.every((meas) => meas.every((e) => e.rest && !e.dyn && !e.text && !e.harm));
  });
  systems.forEach((sys, si) => {
    if (!st0.hideEmpty || only != null || si === 0 || staves.length < 2) { sys.vis = staves; return; }
    const keepParts = new Set(staves.filter(({ staff }) => !emptyIn(staff, sys.measures)).map((x) => x.p));
    if (!keepParts.size) keepParts.add(staves[0].p);
    sys.vis = staves.filter((x) => keepParts.has(x.p));
  });
  const CLEF_TOP = { treble: 38, treble8: 38, percussion: 38, bass: 26, alto: 32, tenor: 30 }; // nota na linha de cima
  const DIA = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };
  const spanIn = (sp, ms) => sp.a.m <= ms[ms.length - 1] && sp.b.m >= ms[0];
  // quanto a pauta precisa acima da linha de cima (top) e abaixo da de baixo (bot), nesta linha
  const extent = (x, ms) => {
    let top = 12, bot = 12, dyn = false, nv = 0, fig = false, diag = false;
    const tracks = [x.staff.measures, ...Object.values(x.staff.voices || {})];
    for (const m of ms) {
      const topLine = CLEF_TOP[clefAt(x.staff, m)] ?? 38;
      for (const tr of tracks) for (const ev of tr[m] || []) {
        if (ev.dyn) dyn = true;
        nv = Math.max(nv, verseCount(ev));
        if (ev.fig) fig = true;
        if (ev.diagram) diag = true;
        if (ev.harm || ev.text) top = Math.max(top, 34);
        if ((ev.art && ev.art.length) || ev.fing || ev.tie) { top = Math.max(top, 20); bot = Math.max(bot, 20); }
        if (ev.tup) { top = Math.max(top, (ev.art && ev.art.length ? 50 : 32)); bot = Math.max(bot, 30); } // número da quiáltera (e marcas acima dele)
        if (ev.rest || !ev.notes || !ev.notes.length) continue;
        const ns = [...ev.notes, ...(ev.grace || []).flatMap((gr) => gr.notes || [])];
        const ys = ns.map((n) => (topLine - (n.oct * 7 + (DIA[n.step] ?? 0))) * 5); // y abaixo da linha de cima
        const hi = Math.min(...ys), lo = Math.max(...ys);
        const up = ev.stem ? ev.stem > 0 : (hi + lo) / 2 > 20;
        top = Math.max(top, -(up && ev.dur < 1920 ? hi - 36 : hi - 7));
        bot = Math.max(bot, (!up && ev.dur < 1920 ? lo + 36 : lo + 7) - 40);
      }
    }
    for (const sp of score.spanners || []) {
      if (sp.g !== x.g || !spanIn(sp, ms)) continue;
      if (sp.type === 'cresc' || sp.type === 'dim') dyn = true;
      else if (sp.type === 'ped' || sp.type === '8vb') bot = Math.max(bot, 48);
      else if (sp.type === '8va') top = Math.max(top, 32);
      else { top = Math.max(top, 18); bot = Math.max(bot, 18); }
    }
    if (dyn) bot = Math.max(bot, 46);
    if (nv) bot = Math.max(bot, (dyn ? 60 : 38) + (nv - 1) * 18 + 8);
    if (fig) bot = Math.max(bot, (dyn ? 46 : 0) + 64);
    if (diag) top = Math.max(top, 104);
    return { top, bot, dyn, nv, fig, diag };
  };
  const anyTab = staves.some((x) => x.part.tab && instById(x.part.inst).tuning);
  const pageEnd = (pg) => (pg + 1) * pageH - 50;
  let prevEnd = y;
  systems.forEach((s, si) => {
    s.flags = s.vis.map((x) => extent(x, s.measures));
    s.staffY = [];
    s.tabY = [];
    const topExtra = s.measures.some(topOf) ? 30 : 0;
    // posição de cada pauta em relação à linha de cima da primeira
    const rel = [];
    let ry = 0;
    s.vis.forEach((x, li) => {
      if (li > 0) {
        const same = s.vis[li - 1].p === x.p;
        ry += 40 + Math.max((same ? 40 : 56) * gapF, s.flags[li - 1].bot + s.flags[li].top);
      }
      rel.push(ry);
      const tuning = anyTab && x.part.tab && x.s === 0 && instById(x.part.inst).tuning;
      if (tuning) {
        // tablatura logo abaixo da pauta: tabY = posição da TabStave (linhas começam 52 abaixo)
        const tabRel = ry + 40 + Math.max(0, s.flags[li].bot - 20);
        s.tabY[li] = tabRel;
        ry = tabRel + 52 + (tuning.length - 1) * 13 - 40;
        s.flags[li] = { ...s.flags[li], bot: 25 };
      }
    });
    const sysTop = Math.max(si === 0 ? 20 : 36, s.flags[0].top + topExtra);
    const sysBot = s.flags[s.flags.length - 1].bot;
    let first = si === 0 ? prevEnd + sysTop : prevEnd + sysTop + sysGap; // linha de cima da 1ª pauta
    // quebra de página: a linha inteira vai para a próxima página se não couber
    if (page) {
      const pg = Math.floor((first - sysTop) / pageH);
      if (first + ry + 40 + sysBot > pageEnd(pg) && si > 0) first = (pg + 1) * pageH + OY + 30 + sysTop;
      s.page = Math.floor((first - sysTop) / pageH);
    }
    s.y0 = first - sysTop;
    s.vis.forEach((x, li) => { s.staffY[li] = first + rel[li] - 40; if (s.tabY[li] != null) s.tabY[li] = first + s.tabY[li]; });
    s.y1 = first + ry + 40 + sysBot;
    prevEnd = s.y1;
  });
  // páginas: distribui o espaço que sobra entre as linhas (a última página só se estiver quase cheia)
  let nPages = 1;
  if (page) {
    nPages = Math.max(1, ...systems.map((x) => x.page + 1));
    for (let pg = 0; pg < nPages; pg++) {
      const on = systems.filter((x) => x.page === pg);
      if (on.length < 2) continue;
      const free = pageEnd(pg) - on[on.length - 1].y1;
      const top0 = pg === 0 ? on[0].y0 : pg * pageH;
      const used = on[on.length - 1].y1 - top0;
      if (pg === nPages - 1 && used < (pageEnd(pg) - top0) * 0.7) continue;
      const add = Math.min(free / (on.length - 1), 90);
      on.forEach((x, k) => {
        const d = add * k;
        if (!d) return;
        x.y0 += d; x.y1 += d;
        x.staffY = x.staffY.map((v) => v + d);
        x.tabY = x.tabY.map((v) => (v == null ? v : v + d));
      });
    }
  }
  y = prevEnd;
  const H = page ? nPages * pageH : y + 30;

  el.innerHTML = '';
  const renderer = new vf.Renderer(el, vf.Renderer.Backends.SVG);
  renderer.resize(W, H);
  const ctx = renderer.getContext();
  const svg = el.querySelector('svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', W * zoom * scale);
  svg.setAttribute('height', H * zoom * scale);
  svg.style.width = W * zoom * scale + 'px';
  svg.style.height = H * zoom * scale + 'px';
  svg.classList.add('score-svg');
  if (page && opts.pageView) {
    const bg = svgEl('g', { class: 'pages-bg' });
    bg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: '#d9dde4', stroke: 'none' }));
    for (let pg = 0; pg < nPages; pg++) bg.appendChild(svgEl('rect', { x: 0, y: pg * pageH + (pg ? 10 : 0), width: W, height: pageH - (pg ? 20 : 10), fill: '#fff', stroke: 'none' }));
    svg.insertBefore(bg, svg.firstChild);
  } else svg.insertBefore(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: '#fff', stroke: 'none' }), svg.firstChild);
  // número da página no canto de cima (da 2ª em diante, como no MuseScore)
  if (page) for (let pg = 1; pg < nPages; pg++) {
    svgEl('text', { x: pg % 2 ? MX : W - MX, y: pg * pageH + 50, 'text-anchor': pg % 2 ? 'start' : 'end', 'font-family': 'Georgia, serif', 'font-size': 16, 'font-weight': 'bold', fill: '#111', stroke: 'none' }, svg).textContent = String(pg + 1);
  }

  // Cabeçalho
  const serif = 'Georgia, serif';
  const txt = (attrs, s) => { svgEl('text', { fill: '#111', stroke: 'none', 'font-family': serif, ...attrs }, svg).textContent = s; };
  // Textos do cabeçalho; no editor, os vazios aparecem em cinza para tocar e escrever (como no MuseScore)
  const HEAD = [
    ['title', { x: W / 2, y: 50 + OY, 'text-anchor': 'middle', 'font-size': 30 }, 'Título'],
    ['subtitle', { x: W / 2, y: 76 + OY, 'text-anchor': 'middle', 'font-size': 16, fill: '#333' }, 'Subtítulo'],
    ['composer', { x: W - right, y: 100 + OY, 'text-anchor': 'end', 'font-size': 14 }, 'Compositor(a)'],
    ['lyricist', { x: leftFirst, y: 100 + OY, 'font-size': 13 }, 'Letrista'],
  ];
  for (const [field, attrs, ph] of HEAD) {
    if (field === 'lyricist' && only != null) continue;
    const val = score[field];
    if (!val && !opts.placeholders) continue;
    const a = { ...attrs, 'data-field': field, class: 'hdr' + (val ? '' : ' hdr-empty') };
    if (!val) { a.fill = '#a7b0c0'; a['font-style'] = 'italic'; }
    txt(a, val || ph);
  }
  if (only != null) txt({ x: page ? MX : leftFirst, y: 40 + OY, 'font-size': 17, 'font-weight': 'bold' }, parts[0].name);

  const layout = { W, H, zoom: zoom * scale, boxes: [], systems, cols: [], svg, only, pages: nPages, pageH };
  const seq = {}; // `${g}:${v}` -> [{ev, note, sys, m, t}] para ligaduras e linhas
  const sel = opts.sel;
  const isSel = (g, v, m, t) => sel && sel.g === g && (sel.v || 0) === v && sel.m === m && Math.abs(sel.t - t) < 0.01;
  const inRange = (g, m, t = null) => {
    const r = opts.range;
    if (!r || g < r.g0 || g > r.g1 || m < r.m0 || m > r.m1) return false;
    if (t == null) return true;
    if (m === r.m0 && r.t0 != null && t < r.t0 - 0.01) return false;
    if (m === r.m1 && r.t1 != null && t >= r.t1 - 0.01) return false;
    return true;
  };
  const vt0 = (m) => !!mprops(score, m).volta;
  const voltaType = (m) => {
    const lab = mprops(score, m).volta;
    if (!lab) return null;
    const prev = m > 0 && mprops(score, m - 1).volta === lab && !mprops(score, m).voltaNew;
    const next = m < nM - 1 && mprops(score, m + 1).volta === lab && !mprops(score, m + 1).voltaNew;
    const T = vf.Volta.type;
    return { lab, type: prev && next ? T.MID : prev ? T.END : next ? T.BEGIN : T.BEGIN_END };
  };

  systems.forEach((sys, si) => {
    const staves = sys.vis; // pautas visíveis neste sistema
    const visParts = new Set(staves.map((x) => x.p));
    const parts = (only == null ? score.parts : [score.parts[only]]).filter((pt, i) => only != null || visParts.has(i));
    let x = sys.left;
    const firstStaves = [];
    sys.units.forEach((u, k) => {
      const m = u.ms[0], mLast = u.ms[u.ms.length - 1];
      const w = sys.widths[k];
      const first = k === 0;
      const p = mprops(score, m), pl = mprops(score, mLast);
      const vstaves = staves.map(({ staff, part }, li) => {
        const st = new vf.Stave(x, sys.staffY[li], w);
        const clef = clefAt(staff, m);
        const f = staffFifths(score, part, m);
        if (first) {
          if (clef === 'treble8') st.addClef('treble', 'default', '8vb'); else st.addClef(vfClef(clef));
          if (f) st.addKeySignature(KEY_NAMES[f + 7]);
        } else {
          if (clefAt(staff, m - 1) !== clef) st.addClef(vfClef(clef), 'small', clef === 'treble8' ? '8vb' : undefined);
          const pf = staffFifths(score, part, m - 1);
          if (p.key != null && pf !== f) st.addKeySignature(KEY_NAMES[f + 7], KEY_NAMES[pf + 7]);
        }
        if (timeShown(m)) st.addTimeSignature(timeStrAt(m));
        if (p.repStart) st.setBegBarType(vf.Barline.type.REPEAT_BEGIN);
        if (pl.repEnd) st.setEndBarType(vf.Barline.type.REPEAT_END);
        else if (mLast === nM - 1 || pl.bar === 'final') st.setEndBarType(vf.Barline.type.END);
        else if (pl.bar === 'double') st.setEndBarType(vf.Barline.type.DOUBLE);
        if (li === 0) {
          if (first && m > 0) {
            // número do compasso no começo da linha, acima da clave (a anacruse não conta, como no MuseScore)
            const ny = st.getYForLine(0) - (p.reh ? 44 : 12) - (vt0(m) ? 16 : 0);
            svgEl('text', { x: x + 4, y: ny, 'font-family': 'Georgia, serif', 'font-style': 'italic', 'font-size': 14, fill: '#333', stroke: '#fff', 'stroke-width': 4, 'paint-order': 'stroke', 'stroke-linejoin': 'round', class: 'mnum' }, svg).textContent = String(pickup ? m : m + 1);
          }
          const vt = voltaType(m);
          if (vt) st.setVoltaType(vt.type, vt.lab, -5);
          if (p.reh) st.setSection(p.reh, -38, 0, 16, true);
          if (p.tempoText || p.bpm || (m === 0 && !score.hideTempo)) {
            const tempo = {};
            if (p.tempoText) tempo.name = p.tempoText;
            if (p.bpm || m === 0) { tempo.duration = 'q'; tempo.bpm = p.bpm || score.tempo; }
            st.setTempo(tempo, -24);
          }
          if (p.marker === 'segno') st.setRepetitionType(vf.Repetition.type.SEGNO_LEFT, 0);
          if (p.marker === 'coda') st.setRepetitionType(vf.Repetition.type.CODA_LEFT, 0);
          if (pl.jump && JUMPS[pl.jump]) st.setRepetitionType(vf.Repetition.type[JUMPS[pl.jump]], 0);
        }
        return st;
      });
      if (first) firstStaves.push(...vstaves);
      const startX = Math.max(...vstaves.map((s) => s.getNoteStartX()));
      vstaves.forEach((s) => s.setNoteStartX(startX));
      vstaves.forEach((s) => s.setContext(ctx).draw());

      // conectores (chave do piano, colchete da grade)
      let gi = 0;
      parts.forEach((part) => {
        if (part.staves.length > 1) {
          const a = vstaves[gi], b = vstaves[gi + part.staves.length - 1];
          new vf.StaveConnector(a, b).setType(mLast === nM - 1 ? vf.StaveConnector.type.BOLD_DOUBLE_RIGHT : vf.StaveConnector.type.SINGLE_RIGHT).setContext(ctx).draw();
          if (first) new vf.StaveConnector(a, b).setType(vf.StaveConnector.type.BRACE).setContext(ctx).draw();
        }
        gi += part.staves.length;
      });
      if (first && vstaves.length > 1) {
        new vf.StaveConnector(vstaves[0], vstaves[vstaves.length - 1]).setType(vf.StaveConnector.type.SINGLE_LEFT).setContext(ctx).draw();
        if (parts.length > 1) new vf.StaveConnector(vstaves[0], vstaves[vstaves.length - 1]).setType(vf.StaveConnector.type.BRACKET).setContext(ctx).draw();
      }

      if (u.mm) {
        staves.forEach(({ g, staff }, li) => {
          const mmr = new vf.MultiMeasureRest(u.ms.length, { number_of_measures: u.ms.length });
          if (inRange(g, m) || isSel(g, 0, m, 0)) mmr.setStyle({ fillStyle: SEL, strokeStyle: SEL });
          mmr.setStave(vstaves[li]).setContext(ctx).draw();
          const ev = staff.measures[m][0];
          layout.boxes.push({ g, m, mm: true, x0: x, x1: x + w, startX, top: vstaves[li].getYForLine(0), bot: vstaves[li].getYForLine(4), clef: clefAt(staff, m), fifths: staffFifths(score, staves[li].part, m), events: [{ t: 0, v: 0, len: measureLenAt(score, m), x: startX, ys: [], ev }] });
        });
        const col = { m, x0: x, x1: x + w, y0: vstaves[0].getYForLine(0) - 20, y1: vstaves[vstaves.length - 1].getYForLine(4) + 20, ticks: [[0, startX]], sys: si, mlen: measureLenAt(score, m) };
        u.ms.forEach((mm, j) => { layout.cols[mm] = { ...col, m: mm, x0: x + (w * j) / u.ms.length, x1: x + (w * (j + 1)) / u.ms.length, ticks: [[0, x + (w * j) / u.ms.length + 5]] }; });
        x += w;
        return;
      }

      // notas (todas as vozes de todas as pautas)
      const allVoices = [], allBeams = [], allTuplets = [], perStaff = [];
      const formatter = new vf.Formatter();
      staves.forEach(({ staff, g, part }, li) => {
        const clefName = clefAt(staff, m);
        const clef = vfClef(clefName);
        const fifths = staffFifths(score, part, m);
        const accState = {};
        const vlist = staffMeasures(staff, m);
        const multi = vlist.length > 1;
        const staffVoices = [];
        const items = [];
        vlist.forEach(({ v, meas }) => {
          const pendingArts = [], deferredTop = [];
          const evs = eventsWithTicks(meas);
          const dir = multi ? (v % 2 === 0 ? 1 : -1) : 0;
          const notes = evs.map(({ ev, t }) => {
            let n;
            if (ev.rest) {
              const key = multi ? (dir > 0 ? REST_UP : REST_DOWN)[clefName] : REST_KEY[clefName];
              n = new vf.StaveNote({ keys: [key || 'b/4'], duration: (ev.mr ? 'w' : DUR_VF[ev.dur] + 'd'.repeat(ev.dots)) + 'r', clef, align_center: !!ev.mr && !multi });
            } else {
              const drums = part.inst === 'drumset';
              const keys = ev.notes.map((q) => `${q.step.toLowerCase()}/${q.oct}` + (drums && drumAt(q.step, q.oct)?.x ? '/x2' : ''));
              const o = { keys, duration: DUR_VF[ev.dur] + 'd'.repeat(ev.dots), clef };
              if (ev.stem) o.stem_direction = ev.stem; else if (dir) o.stem_direction = dir; else o.auto_stem = true;
              n = new vf.StaveNote(o);
              ev.notes.forEach((q, idx) => {
                const kk = q.step + q.oct;
                const curA = kk in accState ? accState[kk] : keyAlter(q.step, fifths);
                if (q.alter !== curA) n.addModifier(new vf.Accidental(ACC[q.alter]), idx);
                accState[kk] = q.alter;
              });
              (ev.art || []).forEach((a) => {
                if (ev.tup && (ALWAYS_ABOVE.has(a) || ORN[a])) { deferredTop.push({ n, a, tupId: ev.tup.id }); return; }
                if (ART[a]) {
                  const art = new vf.Articulation(ART[a]);
                  if (ALWAYS_ABOVE.has(a)) art.setPosition(vf.Modifier.Position.ABOVE);
                  else pendingArts.push({ n, art, dir }); // lado definido depois das barras (que podem virar a haste)
                  n.addModifier(art, 0);
                } else if (ORN[a]) n.addModifier(new vf.Ornament(ORN[a]), 0);
              });
              if (ev.trem) n.addModifier(new vf.Tremolo(ev.trem), 0);
              if (ev.arp) n.addModifier(new vf.Stroke(vf.Stroke.Type.ARPEGGIO_DIRECTIONLESS), 0);
              if (ev.grace && ev.grace.length) {
                const gns = ev.grace.map((gr) => new vf.GraceNote({ keys: gr.notes.map((q) => `${q.step.toLowerCase()}/${q.oct}`), duration: '8', slash: gr.slash !== false, clef }));
                gns.forEach((gn, i) => ev.grace[i].notes.forEach((q, idx) => { if (q.alter !== keyAlter(q.step, fifths)) gn.addModifier(new vf.Accidental(ACC[q.alter]), idx); }));
                const grp = new vf.GraceNoteGroup(gns, true);
                if (gns.length > 1) grp.beamNotes();
                n.addModifier(grp, 0);
              }
            }
            if (ev.dots && !ev.mr) vf.Dot.buildAndAttach([n], { all: true });
            if (ev.fing) n.addModifier(new vf.Annotation(ev.fing).setFont('Arial', 10).setVerticalJustification(vf.Annotation.VerticalJustify.TOP), 0);
            if (ev.harm) n.addModifier(new vf.Annotation(ev.harm).setFont('Arial', 14, 'bold').setVerticalJustification(vf.Annotation.VerticalJustify.TOP), 0);
            if (ev.instCh) n.addModifier(new vf.Annotation(instName(ev.instCh)).setFont('Arial', 12, 'bold').setVerticalJustification(vf.Annotation.VerticalJustify.TOP), 0);
            if (ev.text) n.addModifier(new vf.Annotation(ev.text).setFont('Times New Roman', 14, 'normal', 'italic').setVerticalJustification(vf.Annotation.VerticalJustify.TOP), 0);
            const color = VOICE_COLORS[v] || SEL;
            if (isSel(g, v, m, t) || inRange(g, m, t)) {
              if (isSel(g, v, m, t) && sel.n != null && !ev.rest && ev.notes[sel.n]) n.setKeyStyle(sel.n, { fillStyle: color, strokeStyle: color });
              else n.setStyle({ fillStyle: color, strokeStyle: color });
            }
            return n;
          });
          // quiálteras
          const groups = {};
          const voiceTuplets = [];
          evs.forEach(({ ev }, i) => { if (ev.tup) (groups[ev.tup.id] = groups[ev.tup.id] || { tup: ev.tup, notes: [] }).notes.push(notes[i]); });
          Object.values(groups).forEach((gp) => {
            try { const tp = new vf.Tuplet(gp.notes, { num_notes: gp.tup.n, notes_occupied: gp.tup.of, bracketed: true, location: dir < 0 ? -1 : 1 }); tp._mv = gp.tup.id; allTuplets.push(tp); voiceTuplets.push(tp); } catch (e) { /* ignora */ }
          });
          const [tn, td] = timeAt(score, m);
          const voice = new vf.Voice({ num_beats: tn, beat_value: td }).setMode(vf.Voice.Mode.SOFT);
          voice.addTickables(notes);
          try {
            const bcfg = { groups: vf.Beam.getDefaultBeamGroups(timeStrAt(m)) };
            if (multi) bcfg.maintain_stem_directions = true;
            if (evs.some((x) => x.ev.stem)) bcfg.maintain_stem_directions = true;
            // Agrupamento como no MuseScore: 4/4 e 2/2 juntam colcheias por meio compasso (por tempo se houver
            // semicolcheias); 2/4 e 3/4 juntam o compasso; compostos (6/8…) por tempo pontuado.
            // Manual: "start" começa barra nova, "join" junta com a anterior, "end" termina, "none" sem barra.
            const L = measureLenAt(score, m);
            const unit = td === 8 && tn % 3 === 0 && tn > 3 ? 720 : (tn === 4 && td === 4) || (tn === 2 && td === 2) ? 960 : (tn === 2 || tn === 3) && td === 4 ? L : 1920 / td;
            const beamable = (x) => !x.ev.rest && !x.ev.mr && x.ev.dur <= 240;
            const groupsB = [];
            let cur = [];
            const close = () => { if (cur.length) groupsB.push(cur); cur = []; };
            evs.forEach((x, i) => {
              const ev = x.ev;
              if (!beamable(x) || ev.beam === 'none') { close(); return; }
              const prev = cur[cur.length - 1];
              const join = ev.beam === 'join';
              let brk = !prev || ev.beam === 'start';
              if (!brk && !join) {
                if (Math.floor((x.t + 0.5) / unit) !== Math.floor((prev.x.t + 0.5) / unit)) brk = true; // passou do grupo
                if ((ev.tup && ev.tup.id) !== (prev.x.ev.tup && prev.x.ev.tup.id)) brk = true; // quiáltera fica sozinha
              }
              if (brk) close();
              cur.push({ x, i });
              if (ev.beam === 'end') close();
            });
            close();
            for (const gp of groupsB) {
              // meio compasso com semicolcheias (ou menores): separa por tempo, como no MuseScore
              let parts = [gp];
              if (unit > 1920 / td && !gp.some((y) => y.x.ev.beam === 'join') && gp.some((y) => y.x.ev.dur < 240 && !y.x.ev.tup)) {
                const byBeat = {};
                gp.forEach((y) => { const k = Math.floor((y.x.t + 0.5) / (1920 / td)); (byBeat[k] = byBeat[k] || []).push(y); });
                parts = Object.values(byBeat);
              }
              for (const pg of parts) {
                if (pg.length < 2) continue;
                try { allBeams.push(...vf.Beam.generateBeams(pg.map((y) => notes[y.i]), { ...bcfg, groups: [new vf.Fraction(8, 1)] })); } catch (e) { /* noop */ }
              }
            }
          } catch (e) { /* sem barras de colcheia */ }
          // acento, staccato, tenuto…: do lado da cabeça da nota (oposto à haste), como no MuseScore;
          // com duas vozes, cada voz fica do seu lado (voz de cima em cima, voz de baixo embaixo)
          for (const { n, art, dir } of pendingArts) {
            let up;
            if (dir) up = dir > 0;
            else { let sd = 1; try { sd = n.getStemDirection(); } catch (e) { /* noop */ } up = sd < 0; }
            art.setPosition(up ? vf.Modifier.Position.ABOVE : vf.Modifier.Position.BELOW);
          }
          // quiálteras: o "3" fica do lado da haste (como no MuseScore)
          for (const tp of voiceTuplets) {
            let upSide;
            if (dir) upSide = dir > 0;
            else { let sum = 0; tp.notes.forEach((nn) => { try { sum += nn.isRest() ? 0 : nn.getStemDirection(); } catch (e) { /* noop */ } }); upSide = sum >= 0; }
            tp.setTupletLocation(upSide ? 1 : -1);
            tp._top = upSide;
          }
          // marcas "sempre em cima" em notas de quiáltera: se o "3" está embaixo, vão normalmente; se está em cima, vão acima dele
          for (const d of deferredTop) {
            const tp = voiceTuplets.find((x) => x._mv === d.tupId);
            if (tp && tp._top) { (tp._above = tp._above || []).push(d); continue; }
            if (ART[d.a]) { const art = new vf.Articulation(ART[d.a]); art.setPosition(vf.Modifier.Position.ABOVE); d.n.addModifier(art, 0); }
            else if (ORN[d.a]) d.n.addModifier(new vf.Ornament(ORN[d.a]), 0);
          }
          staffVoices.push(voice);
          items.push({ v, notes, evs });
        });
        formatter.joinVoices(staffVoices);
        allVoices.push(...staffVoices.map((vo) => ({ vo, li })));
        perStaff.push({ items, li });
      });
      // tablatura ligada: mesma música, em cordas e casas
      const tabDraw = [];
      staves.forEach(({ part, s: si }, li) => {
        const tuning = part.tab && si === 0 && instById(part.inst).tuning;
        if (!tuning || sys.tabY[li] == null) return;
        const ts = new vf.TabStave(x, sys.tabY[li], w, { num_lines: tuning.length });
        if (first) ts.addClef('tab');
        ts.setNoteStartX(startX);
        ts.setContext(ctx).draw();
        new vf.StaveConnector(vstaves[li], ts).setType(vf.StaveConnector.type.SINGLE_LEFT).setContext(ctx).draw();
        new vf.StaveConnector(vstaves[li], ts).setType(vf.StaveConnector.type.SINGLE_RIGHT).setContext(ctx).draw();
        const item = perStaff.find((x2) => x2.li === li).items.find((it) => it.v === 0);
        if (!item) return;
        const tnotes = item.evs.map(({ ev }) => {
          const d = ev.mr ? 'w' : DUR_VF[ev.dur] + 'd'.repeat(ev.dots);
          if (ev.rest) return new vf.GhostNote({ duration: d });
          const positions = tabPositions(ev.notes, tuning, part.transpose || 0);
          if (!positions.length) return new vf.GhostNote({ duration: d });
          return new vf.TabNote({ positions, duration: d });
        });
        const groups = {};
        item.evs.forEach(({ ev }, i) => { if (ev.tup) (groups[ev.tup.id] = groups[ev.tup.id] || { tup: ev.tup, notes: [] }).notes.push(tnotes[i]); });
        Object.values(groups).forEach((gp) => { try { new vf.Tuplet(gp.notes, { num_notes: gp.tup.n, notes_occupied: gp.tup.of }); } catch (e) { /* ignora */ } });
        const [tn, td] = timeAt(score, m);
        const tv = new vf.Voice({ num_beats: tn, beat_value: td }).setMode(vf.Voice.Mode.SOFT).addTickables(tnotes);
        formatter.joinVoices([tv]);
        allVoices.push({ vo: tv, li: -1 });
        tabDraw.push({ tv, ts });
      });
      const width = Math.max(20, vstaves[0].getNoteEndX() - startX - 12);
      formatter.format(allVoices.map((a) => a.vo), width);
      allVoices.forEach(({ vo, li }) => { if (li >= 0) vo.draw(ctx, vstaves[li]); });
      tabDraw.forEach(({ tv, ts }) => tv.draw(ctx, ts));
      allBeams.forEach((b) => b.setContext(ctx).draw());
      allTuplets.forEach((t) => {
        t.setContext(ctx).draw();
        // marcas acima do "3"
        (t._above || []).forEach((d, k) => {
          try {
            const code = ABOVE_GLYPH[d.a];
            if (!code) return;
            const gl = new vf.Glyph(code, 36);
            const w = gl.getMetrics().width || 10;
            const cx = d.n.getAbsoluteX() + d.n.getGlyphWidth() / 2;
            const same = t._above.filter((o, j) => j < k && o.n === d.n).length;
            gl.render(ctx, cx - w / 2, t.y_pos - 7 - same * 14);
          } catch (e) { /* noop */ }
        });
      });

      // respiração, cesura, diagramas de acorde e baixo cifrado (desenhados à parte)
      perStaff.forEach(({ items, li }) => {
        const top = vstaves[li].getYForLine(0), bot = vstaves[li].getYForLine(4);
        items.forEach(({ notes, evs }) => evs.forEach(({ ev }, i) => {
          if (!ev.breath && !ev.diagram && !ev.fig) return;
          let x0, x1;
          try { x0 = notes[i].getAbsoluteX(); x1 = x0 + notes[i].getGlyphWidth(); } catch (e) { return; }
          if (ev.breath === 'comma') svgEl('text', { x: x1 + 10, y: top - 4, 'font-family': 'Georgia, serif', 'font-size': 26, 'font-weight': 'bold', fill: '#111', stroke: 'none' }, svg).textContent = ',';
          if (ev.breath === 'caesura') {
            const cx = x1 + 14;
            for (const d of [0, 5]) svgEl('line', { x1: cx + d - 4, y1: top + 8, x2: cx + d + 3, y2: top - 8, stroke: '#111', 'stroke-width': 2 }, svg);
          }
          if (ev.diagram) drawDiagram(svg, (x0 + x1) / 2, top - 96, ev.diagram);
          if (ev.fig) String(ev.fig).split(/\s+/).filter(Boolean).forEach((f, k) => {
            svgEl('text', { x: (x0 + x1) / 2, y: bot + 22 + k * 13, 'text-anchor': 'middle', 'font-family': 'Georgia, serif', 'font-size': 12, fill: '#111', stroke: 'none' }, svg).textContent = f.replace(/#/g, '♯').replace(/b(?=\d|$)/g, '♭');
          });
        }));
      });

      // dinâmicas e letra em linhas fixas abaixo da pauta
      perStaff.forEach(({ items, li }) => {
        const bot = vstaves[li].getYForLine(4);
        const g = staves[li].g;
        items.forEach(({ v, notes, evs }) => evs.forEach(({ ev, t }, i) => {
          const vs = verses(ev);
          if (!ev.dyn && !vs.some(Boolean)) return;
          let cx;
          try { cx = notes[i].getAbsoluteX() + notes[i].getGlyphWidth() / 2; } catch (e) { cx = startX; }
          const color = isSel(g, v, m, t) ? VOICE_COLORS[v] : '#111';
          if (ev.dyn) svgEl('text', { x: cx, y: bot + 36, 'text-anchor': 'middle', 'font-family': 'Times New Roman, serif', 'font-style': 'italic', 'font-weight': 'bold', 'font-size': 17, fill: color, stroke: 'none' }, svg).textContent = ev.dyn;
          vs.forEach((txt, k) => {
            if (!txt) return;
            svgEl('text', { x: cx, y: bot + (sys.flags[li].dyn ? 60 : 38) + k * 18, 'text-anchor': 'middle', 'font-family': 'Arial, sans-serif', 'font-size': 13, fill: color, stroke: 'none' }, svg).textContent = txt;
          });
        }));
      });

      // mapa de posições
      const col = { m, x0: x, x1: x + w, y0: vstaves[0].getYForLine(0) - 20, y1: vstaves[vstaves.length - 1].getYForLine(4) + 20, ticks: [], sys: si, mlen: measureLenAt(score, m) };
      const tickX = new Map();
      perStaff.forEach(({ items, li }) => {
        const g = staves[li].g;
        const events = [];
        items.forEach(({ v, notes, evs }) => {
          const key = `${g}:${v}`;
          seq[key] = seq[key] || [];
          evs.forEach(({ ev, t, len }, i) => {
            let nx;
            try { nx = notes[i].getAbsoluteX(); } catch (e) { nx = startX; }
            if (ev.mr) nx = startX;
            const tk = Math.round(t);
            if (!tickX.has(tk) || nx < tickX.get(tk)) tickX.set(tk, nx);
            let ys = [];
            try { ys = notes[i].getYs(); } catch (e) { /* noop */ }
            seq[key].push({ ev, note: notes[i], sys: si, m, t, len, top: vstaves[li].getYForLine(0), bot: vstaves[li].getYForLine(4), mx1: x + w, sx: startX });
            events.push({ t, v, len, x: nx, ys, ev });
          });
        });
        layout.boxes.push({ g, m, x0: x, x1: x + w, startX, top: vstaves[li].getYForLine(0), bot: vstaves[li].getYForLine(4), clef: clefAt(staves[li].staff, m), fifths: staffFifths(score, staves[li].part, m), events });
      });
      col.ticks = [...tickX.entries()].sort((a, b) => a[0] - b[0]);
      layout.cols[m] = col;
      x += w;
    });

    // nomes dos instrumentos (só na grade)
    if (showNames) {
      let g = 0;
      parts.forEach((part) => {
        const n = part.staves.length;
        const yTop = firstStaves[g].getYForLine(0), yBot = firstStaves[g + n - 1].getYForLine(4);
        svgEl('text', { x: sys.left - (n > 1 ? 24 : 18), y: (yTop + yBot) / 2 + 4, 'text-anchor': 'end', 'font-family': 'Arial, sans-serif', 'font-size': 12, fill: '#222', stroke: 'none' }, svg).textContent = si === 0 ? part.name : part.abbr;
        g += n;
      });
    }
  });

  // ligaduras de prolongamento
  Object.values(seq).forEach((list) => {
    for (let i = 0; i < list.length - 1; i++) {
      const a = list[i], b = list[i + 1];
      if (!a.ev.tie || a.ev.rest || b.ev.rest) continue;
      const fi = [], li = [];
      a.ev.notes.forEach((q, ia) => {
        const ib = b.ev.notes.findIndex((r) => r.step === q.step && r.oct === q.oct);
        if (ib >= 0) { fi.push(ia); li.push(ib); }
      });
      if (!fi.length) continue;
      try {
        if (a.sys === b.sys) new vf.StaveTie({ first_note: a.note, last_note: b.note, first_indices: fi, last_indices: li }).setContext(ctx).draw();
        else {
          new vf.StaveTie({ first_note: a.note, last_note: null, first_indices: fi, last_indices: fi }).setContext(ctx).draw();
          new vf.StaveTie({ first_note: null, last_note: b.note, first_indices: li, last_indices: li }).setContext(ctx).draw();
        }
      } catch (e) { /* ignora ligadura inválida */ }
    }
  });

  // ---- ligadura de expressão (curva desenhada pelo app, desviando das notas e hastes) ----
  layout.spanHits = [];
  const sysEnd = (si) => systems[si].left + systems[si].widths.reduce((a, b) => a + b, 0);
  const geom = (e) => {
    const n = e.note;
    let ys = [0], x0 = 0, x1 = 0, dir = 1, st = null;
    try { ys = n.getYs(); x0 = n.getAbsoluteX(); x1 = x0 + n.getGlyphWidth(); } catch (err) { /* noop */ }
    try { dir = n.getStemDirection(); } catch (err) { /* noop */ }
    const hasStem = !e.ev.rest && e.ev.dur < 1920;
    if (hasStem) { try { const ex = n.getStemExtents(); st = { top: Math.min(ex.topY, ex.baseY), bot: Math.max(ex.topY, ex.baseY) }; } catch (err) { /* noop */ } }
    return { x0, x1, cx: (x0 + x1) / 2, hy: Math.min(...ys), ly: Math.max(...ys), dir, st };
  };
  // ponto de encaixe da ponta da ligadura numa nota
  const anchor = (g, up, atStart) => {
    if (up) {
      if (g.st && g.dir > 0) return { x: atStart ? g.x1 + 1 : g.x1 - 1, y: g.st.top - 5 }; // haste para cima: perto da ponta da haste
      return { x: g.cx, y: g.hy - 9 };
    }
    if (g.st && g.dir < 0) return { x: atStart ? g.x0 + 1 : g.x0 - 1, y: g.st.bot + 5 };
    return { x: g.cx, y: g.ly + 9 };
  };
  const cubic = (p0, p1, p2, p3, u) => {
    const v = 1 - u;
    return { x: v * v * v * p0.x + 3 * v * v * u * p1.x + 3 * v * u * u * p2.x + u * u * u * p3.x, y: v * v * v * p0.y + 3 * v * v * u * p1.y + 3 * v * u * u * p2.y + u * u * u * p3.y };
  };
  function drawSlur(sp, items, up, firstSeg, lastSeg, color, selected) {
    const gs = items.map(geom);
    const p0 = firstSeg ? anchor(gs[0], up, true) : { x: gs[0].x0 - 18, y: anchor(gs[0], up, true).y };
    const p3 = lastSeg ? anchor(gs[gs.length - 1], up, false) : { x: sysEnd(items[0].sys) - 2, y: anchor(gs[gs.length - 1], up, false).y };
    const dx = Math.max(10, p3.x - p0.x);
    const sgn = up ? -1 : 1;
    // altura mínima para não encostar nas notas e hastes do meio
    let h = Math.min(36, 7 + dx * 0.06);
    gs.forEach((g) => {
      const u = (g.cx - p0.x) / dx;
      if (u <= 0.08 || u >= 0.92) return;
      const chord = p0.y + (p3.y - p0.y) * u;
      const ext = up ? Math.min(g.hy - 7, g.st && g.dir > 0 ? g.st.top - 5 : Infinity) : Math.max(g.ly + 7, g.st && g.dir < 0 ? g.st.bot + 5 : -Infinity);
      const need = up ? chord - ext : ext - chord;
      if (need > 0) h = Math.max(h, need / (3 * u * (1 - u)) + 2);
    });
    h = Math.max(3, Math.min(140, h + (sp.bow || 0)));
    const c1 = { x: p0.x + dx * 0.25, y: p0.y + sgn * h }, c2 = { x: p3.x - dx * 0.25, y: p3.y + sgn * h };
    const t = Math.min(2.6, h * 0.25); // espessura no meio
    const i1 = { x: c1.x, y: c1.y - sgn * t }, i2 = { x: c2.x, y: c2.y - sgn * t };
    svgEl('path', { d: `M${p0.x} ${p0.y} C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${p3.x} ${p3.y} C${i2.x} ${i2.y} ${i1.x} ${i1.y} ${p0.x} ${p0.y} Z`, fill: color, stroke: color, 'stroke-width': 0.6, class: 'slur' }, svg);
    const pts = []; for (let u = 0; u <= 1.001; u += 0.08) pts.push(cubic(p0, c1, c2, p3, u));
    const mid = cubic(p0, c1, c2, p3, 0.5);
    layout.spanHits.push({ id: sp.id, type: sp.type, g: sp.g, up, pts, a: firstSeg ? p0 : null, b: lastSeg ? p3 : null, mid: firstSeg ? mid : null });
    if (selected) handles(p0, p3, firstSeg, lastSeg, firstSeg ? mid : null);
  }
  // ---- crescendo / diminuendo: do começo da 1ª nota até o fim da duração da última ----
  function drawHairpin(sp, items, firstSeg, lastSeg, list, color, selected) {
    const f = items[0], l = items[items.length - 1];
    const gf = geom(f);
    // pausa de compasso fica no meio do compasso: o crescendo começa no início do compasso
    let xs = f.ev.mr ? f.sx : firstSeg ? gf.x0 : gf.x0 - 16;
    if (firstSeg && f.ev.dyn) xs += f.ev.dyn.length * 9 + 8; // não passa por cima da dinâmica
    let xe;
    if (lastSeg) {
      const idx = list.indexOf(l), nx = list[idx + 1];
      if (nx && nx.sys === l.sys && nx.m === l.m) { const gn = geom(nx); xe = gn.x0 - 8 - (nx.ev.dyn ? 4 : 0); } else xe = l.mx1 - 8;
    } else xe = sysEnd(l.sys) - 4;
    if (xe - xs < 18) xe = xs + 18;
    const yc = f.bot + 30 + (sp.dy || 0);
    const op = 6, cresc = sp.type === 'cresc';
    const open0 = cresc ? (firstSeg ? 0 : op * 0.5) : op, open1 = cresc ? op : (lastSeg ? 0 : op * 0.5);
    svgEl('path', { d: `M${xe} ${yc - open1} L${xs} ${yc - open0} M${xs} ${yc + open0} L${xe} ${yc + open1}`, fill: 'none', stroke: color, 'stroke-width': 1.3, class: 'hairpin' }, svg);
    const p0 = { x: xs, y: yc }, p3 = { x: xe, y: yc };
    layout.spanHits.push({ id: sp.id, type: sp.type, g: sp.g, up: false, pts: [p0, { x: (xs + xe) / 2, y: yc }, p3, { x: xs + (xe - xs) * 0.25, y: yc }, { x: xs + (xe - xs) * 0.75, y: yc }], a: firstSeg ? p0 : null, b: lastSeg ? p3 : null, mid: null });
    if (selected) handles(p0, p3, firstSeg, lastSeg, null);
  }
  function handles(p0, p3, firstSeg, lastSeg, mid) {
    const hg = svgEl('g', { class: 'sp-handles' }, svg);
    const r = 7;
    if (firstSeg) svgEl('circle', { cx: p0.x, cy: p0.y, r, fill: '#fff', stroke: SEL, 'stroke-width': 2.5, class: 'sp-handle', 'data-h': 'a' }, hg);
    if (lastSeg) svgEl('circle', { cx: p3.x, cy: p3.y, r, fill: '#fff', stroke: SEL, 'stroke-width': 2.5, class: 'sp-handle', 'data-h': 'b' }, hg);
    if (mid) svgEl('rect', { x: mid.x - 7, y: mid.y - 7, width: 14, height: 14, rx: 3, fill: SEL, stroke: '#fff', 'stroke-width': 1.5, class: 'sp-handle', 'data-h': 'mid' }, hg);
  }

  // linhas: ligadura de expressão, crescendo/diminuendo, 8va/8vb, pedal
  const posKey = (p) => p.m * 100000 + p.t;
  (score.spanners || []).forEach((sp) => {
    const list = seq[`${sp.g}:${sp.v || 0}`];
    if (!list || !list.length) return;
    const a = posKey(sp.a), b = posKey(sp.b);
    const inside = list.filter((e) => posKey(e) >= a - 0.01 && posKey(e) <= b + 0.01 && !(sp.type === 'slur' && e.ev.rest));
    if (!inside.length) return;
    const bySys = [];
    inside.forEach((e) => { const last = bySys[bySys.length - 1]; if (last && last.sys === e.sys) last.items.push(e); else bySys.push({ sys: e.sys, items: [e] }); });
    const style = opts.selSpanner === sp.id ? { fillStyle: SEL, strokeStyle: SEL } : null;
    const color = style ? SEL : '#111';
    // ligadura: acima, a não ser que todas as hastes sejam para cima (como no MuseScore); sp.up força o lado
    const up = sp.up != null ? !!sp.up : !inside.filter((e) => !e.ev.rest).every((e) => { try { return e.note.getStemDirection() > 0; } catch (err) { return true; } });
    bySys.forEach((seg, k) => {
      const f = seg.items[0].note, l = seg.items[seg.items.length - 1].note;
      const firstSeg = k === 0, lastSeg = k === bySys.length - 1;
      try {
        if (sp.type === 'slur') {
          if (f === l && bySys.length === 1) return;
          drawSlur(sp, seg.items, up, firstSeg, lastSeg, color, !!style);
        } else if (sp.type === 'cresc' || sp.type === 'dim') {
          drawHairpin(sp, seg.items, firstSeg, lastSeg, list, color, !!style);
        } else if (sp.type === 'gliss') {
          if (f === l) return;
          const fx = f.getAbsoluteX() + f.getGlyphWidth() + 3, lx = l.getAbsoluteX() - 3;
          const fy = f.getYs()[0], ly = l.getYs()[0];
          const ln = svgEl('line', { x1: fx, y1: fy, x2: lx, y2: ly, stroke: style ? SEL : '#111', 'stroke-width': 1.3 }, svg);
          void ln;
          const ang = (Math.atan2(ly - fy, lx - fx) * 180) / Math.PI;
          const t = svgEl('text', { x: (fx + lx) / 2, y: (fy + ly) / 2 - 4, 'text-anchor': 'middle', 'font-family': 'Georgia, serif', 'font-style': 'italic', 'font-size': 10, fill: '#111', stroke: 'none', transform: `rotate(${ang} ${(fx + lx) / 2} ${(fy + ly) / 2 - 4})` }, svg);
          t.textContent = 'gliss.';
        } else if (sp.type === '8va' || sp.type === '8vb' || sp.type === 'ped') {
          const tb = new vf.TextBracket({
            start: f, stop: l, text: sp.type === 'ped' ? 'Ped.' : '8', superscript: sp.type === '8va' ? 'va' : sp.type === '8vb' ? 'vb' : '',
            position: sp.type === '8va' ? vf.TextBracketPosition.TOP : vf.TextBracketPosition.BOTTOM,
          });
          if (sp.type === 'ped') tb.render_options.dashed = false;
          if (style) tb.setStyle(style);
          tb.setContext(ctx).draw();
        }
      } catch (e) { /* ignora linha inválida */ }
    });
  });

  // Áreas das barras de compasso (só no editor): ali a tela não rola, para dar para arrastar
  // a barra com o dedo ou a caneta e mudar a largura do compasso.
  if (opts.placeholders) {
    const hg = svgEl('g', { class: 'bar-handles' }, svg);
    const hw = Math.max(12, 30 / (zoom * scale));
    const seen = new Set();
    for (const b of layout.boxes) {
      if (b.mm) continue;
      const col = layout.cols[b.m];
      const key = b.m + ':' + (col ? col.sys : b.top);
      if (seen.has(key)) continue;
      seen.add(key);
      const y0 = col ? col.y0 : b.top - 14, y1 = col ? col.y1 : b.bot + 14;
      svgEl('rect', { x: b.x1 - hw / 2, y: y0, width: hw, height: y1 - y0, fill: '#000', 'fill-opacity': 0, stroke: 'none', 'data-bar': b.m }, hg);
    }
  }
  layout.overlay = svgEl('g', { class: 'overlay' }, svg);
  return layout;
}

// ---------- consultas ao layout ----------
export function hitTest(layout, x, y) {
  let best = null, bestD = Infinity;
  for (const b of layout.boxes) {
    if (x < b.x0 || x > b.x1) continue;
    const mid = (b.top + b.bot) / 2;
    const d = Math.abs(y - mid);
    if (y > b.top - 45 && y < b.bot + 45 && d < bestD) { best = b; bestD = d; }
  }
  if (!best) return null;
  // evento mais à direita antes do toque; entre vozes, o mais próximo na vertical
  let maxX = -Infinity;
  for (const e of best.events) if (e.x <= x + 10 && e.x > maxX) maxX = e.x;
  if (maxX === -Infinity) maxX = Math.min(...best.events.map((e) => e.x));
  const cands = best.events.filter((e) => Math.abs(e.x - maxX) < 14);
  let ev = cands[0] || best.events[0], dy = Infinity;
  for (const e of cands) {
    const ys = e.ys.length ? e.ys : [(best.top + best.bot) / 2];
    const d = Math.min(...ys.map((yy) => Math.abs(yy - y)));
    if (d < dy) { dy = d; ev = e; }
  }
  return { box: best, ev };
}

export function findBox(layout, g, m) {
  return layout.boxes.find((b) => b.g === g && b.m === m) || null;
}

export function xForTick(layout, m, t) {
  const col = layout.cols[m];
  if (!col) return null;
  let prev = col.ticks[0] || [0, col.x0], next = null;
  for (const tk of col.ticks) { if (tk[0] <= t + 0.01) prev = tk; else { next = tk; break; } }
  const nx = next ? next[1] : col.x1 - 10;
  const nt = next ? next[0] : col.mlen;
  return prev[1] + (nx - prev[1]) * Math.min(1, (t - prev[0]) / Math.max(1, nt - prev[0]));
}

export function drawCursor(layout, g, m, t, v = 0) {
  const b = findBox(layout, g, m);
  if (!b) return null;
  const e = b.events.find((x) => Math.abs(x.t - t) < 0.01 && x.v === v) || b.events.find((x) => Math.abs(x.t - t) < 0.01);
  const xx = e ? e.x - 6 : (xForTick(layout, m, t) ?? b.x1 - 14) - 6;
  const c = VOICE_COLORS[v] || SEL;
  return svgEl('rect', { x: xx, y: b.top - 14, width: 24, height: b.bot - b.top + 28, rx: 4, fill: c, 'fill-opacity': 0.18, stroke: c, 'stroke-width': 1.5, class: 'cursor' }, layout.overlay);
}

export function drawShadow(layout, hit, pitch, rest, v = 0) {
  let g = layout.overlay.querySelector('.shadow');
  if (g) g.remove();
  if (!hit) return;
  g = svgEl('g', { class: 'shadow' }, layout.overlay);
  const x = hit.ev.x + 6;
  const c = VOICE_COLORS[v] || SEL;
  if (rest) { svgEl('rect', { x: x - 5, y: hit.box.top + 12, width: 10, height: 16, fill: c, 'fill-opacity': 0.5 }, g); return; }
  const y = yForPitch(hit.box.clef, hit.box.top, pitch);
  for (let ly = hit.box.top - 10; ly >= y - 1; ly -= 10) svgEl('line', { x1: x - 10, x2: x + 10, y1: ly, y2: ly, stroke: c, 'stroke-opacity': 0.6, 'stroke-width': 1.3 }, g);
  for (let ly = hit.box.bot + 10; ly <= y + 1; ly += 10) svgEl('line', { x1: x - 10, x2: x + 10, y1: ly, y2: ly, stroke: c, 'stroke-opacity': 0.6, 'stroke-width': 1.3 }, g);
  svgEl('ellipse', { cx: x, cy: y, rx: 6.5, ry: 4.6, transform: `rotate(-20 ${x} ${y})`, fill: c, 'fill-opacity': 0.55 }, g);
}

export function drawPlayhead(layout, m, tick) {
  let line = layout.overlay.querySelector('.playhead');
  const col = layout.cols[m];
  if (!col) { if (line) line.remove(); return null; }
  const x = xForTick(layout, m, tick);
  if (!line) line = svgEl('rect', { class: 'playhead', width: 3, fill: 'rgba(0,160,90,.75)', rx: 1.5 }, layout.overlay);
  line.setAttribute('x', x);
  line.setAttribute('y', col.y0);
  line.setAttribute('height', col.y1 - col.y0);
  return { x, y: col.y0 };
}
