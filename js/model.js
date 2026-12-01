// Modelo de dados da partitura e operações de edição (estilo MuseScore: sobrescrever a partir do cursor).
import { instById } from './instruments.js';

export const TPQ = 480; // ticks por semínima
export const BASES = [1920, 960, 480, 240, 120, 60, 30];
export const DUR_VF = { 1920: 'w', 960: 'h', 480: 'q', 240: '8', 120: '16', 60: '32', 30: '64' };
export const DUR_XML = { 1920: 'whole', 960: 'half', 480: 'quarter', 240: 'eighth', 120: '16th', 60: '32nd', 30: '64th' };
export const DUR_PT = { 1920: 'Semibreve', 960: 'Mínima', 480: 'Semínima', 240: 'Colcheia', 120: 'Semicolcheia', 60: 'Fusa', 30: 'Semifusa' };
// Atalhos do MuseScore: 1 = semifusa ... 7 = semibreve
export const KEY_DUR = { 1: 30, 2: 60, 3: 120, 4: 240, 5: 480, 6: 960, 7: 1920 };

export const STEPS = 'CDEFGAB';
const SEMI = [0, 2, 4, 5, 7, 9, 11];
export const STEP_PT = { C: 'Dó', D: 'Ré', E: 'Mi', F: 'Fá', G: 'Sol', A: 'Lá', B: 'Si' };

let _uid = 1;
export const uid = () => 'x' + Date.now().toString(36) + (_uid++).toString(36);

// ---------- Durações ----------
export function evLen(e) {
  if (e.mr) return e.dur; // pausa de compasso inteiro
  return e.dots === 1 ? e.dur * 1.5 : e.dots === 2 ? e.dur * 1.75 : e.dur;
}
export const measureLen = (score) => score.timeNum * (1920 / score.timeDen);

// Divide um intervalo de ticks em figuras escrevíveis.
export function decompose(len) {
  const out = [];
  while (len >= 30) {
    const b = BASES.find((x) => x <= len);
    if (len >= b * 1.5 && b >= 60) { out.push({ dur: b, dots: 1 }); len -= b * 1.5; }
    else { out.push({ dur: b, dots: 0 }); len -= b; }
  }
  return out;
}

export function restsOf(len) {
  return decompose(len).map((d) => ({ rest: true, dur: d.dur, dots: d.dots, notes: [] }));
}

export const measureRest = (score) => ({ rest: true, mr: true, dur: measureLen(score), dots: 0, notes: [] });

// ---------- Alturas ----------
export const pitchMidi = (p) => (p.oct + 1) * 12 + SEMI[STEPS.indexOf(p.step)] + p.alter;
export const diatonic = (p) => p.oct * 7 + STEPS.indexOf(p.step);

export function keyAlter(step, fifths) {
  if (fifths > 0) return 'FCGDAEB'.indexOf(step) < fifths ? 1 : 0;
  if (fifths < 0) return 'BEADGCF'.indexOf(step) < -fifths ? -1 : 0;
  return 0;
}

export function fromDiatonic(d, fifths) {
  const oct = Math.floor(d / 7);
  const step = STEPS[((d % 7) + 7) % 7];
  return { step, oct, alter: keyAlter(step, fifths) };
}

// Escolhe a grafia de uma nota MIDI considerando a armadura.
export function spell(midi, fifths, preferSharp = fifths >= 0) {
  const cands = [];
  for (let s = 0; s < 7; s++) {
    for (const oct of [Math.floor(midi / 12) - 2, Math.floor(midi / 12) - 1, Math.floor(midi / 12)]) {
      const nat = (oct + 1) * 12 + SEMI[s];
      const alter = midi - nat;
      if (alter >= -1 && alter <= 1) cands.push({ step: STEPS[s], oct, alter });
    }
  }
  const score = (c) =>
    (c.alter === keyAlter(c.step, fifths) ? 0 : 10) + (c.alter === 0 ? 0 : 1) +
    (c.alter === 1 && !preferSharp ? 2 : 0) + (c.alter === -1 && preferSharp ? 2 : 0);
  cands.sort((a, b) => score(a) - score(b));
  return cands[0];
}

export function pitchName(p) {
  const acc = p.alter === 1 ? '♯' : p.alter === -1 ? '♭' : p.alter === 2 ? '𝄪' : p.alter === -2 ? '𝄫' : '';
  return `${STEP_PT[p.step]}${acc}${p.oct}`;
}

export const sortNotes = (notes) => notes.sort((a, b) => diatonic(a) - diatonic(b) || a.alter - b.alter);

// Altura "central" de cada clave, usada para escolher a oitava na primeira nota.
export const CLEF_CENTER = { treble: 34 /* B4 */, treble8: 27 /* B3 */, bass: 22 /* D3 */, alto: 28 /* C4 */, tenor: 26 /* A3 */, percussion: 34 };

// Nota pela letra, na oitava mais próxima da nota anterior (como o MuseScore).
export function pitchFromLetter(letter, refDia, fifths) {
  const s = STEPS.indexOf(letter);
  let best = null;
  for (let oct = 0; oct <= 8; oct++) {
    const d = oct * 7 + s;
    if (!best || Math.abs(d - refDia) < Math.abs(best - refDia)) best = d;
  }
  return fromDiatonic(best, fifths);
}

// ---------- Partitura ----------
export function makePart(score, instId, name, abbr) {
  const inst = instById(instId);
  const n = score.parts.length ? score.parts[0].staves[0].measures.length : score.initialMeasures || 16;
  return {
    id: uid(), inst: inst.id, name: name || inst.name, abbr: abbr || inst.abbr,
    program: inst.program, sound: inst.sound, transpose: inst.transpose,
    staves: inst.clefs.map((clef) => ({ clef, measures: Array.from({ length: n }, () => [measureRest(score)]) })),
  };
}

export function newScore(o) {
  const score = {
    app: 'MVCriaPartitura', version: 1, id: uid(),
    title: o.title || 'Sem título', subtitle: o.subtitle || '', composer: o.composer || '', lyricist: o.lyricist || '',
    tempo: o.tempo || 100, timeNum: o.timeNum || 4, timeDen: o.timeDen || 4, keyFifths: o.keyFifths || 0,
    initialMeasures: o.measures || 16, parts: [],
  };
  for (const p of o.parts) {
    if (Array.isArray(p)) score.parts.push(makePart(score, p[0], p[1], p[2]));
    else score.parts.push(makePart(score, p));
  }
  return score;
}

// Armadura escrita de um instrumento (transpositores têm armadura diferente da do tom real).
export function staffFifths(score, part) {
  const k = ((-(part.transpose || 0) % 12) + 12) % 12;
  let shift = (k * 7) % 12;
  if (shift > 6) shift -= 12;
  let f = score.keyFifths + shift;
  if (f > 7) f -= 12;
  if (f < -7) f += 12;
  return f;
}

export function staffList(score) {
  const out = [];
  score.parts.forEach((part, p) => part.staves.forEach((staff, s) => out.push({ p, s, part, staff })));
  return out;
}
export const measureCount = (score) => (score.parts.length ? score.parts[0].staves[0].measures.length : 0);

export function eventsWithTicks(measure) {
  let t = 0;
  return measure.map((ev, i) => { const r = { ev, i, t, len: evLen(ev) }; t += r.len; return r; });
}
export function eventAt(measure, tick) {
  return eventsWithTicks(measure).find((x) => x.t === tick) || null;
}
export function eventCovering(measure, tick) {
  return eventsWithTicks(measure).find((x) => tick >= x.t && tick < x.t + x.len) || null;
}

const clone = (o) => JSON.parse(JSON.stringify(o));

// Se o compasso inteiro virou pausa, usa uma pausa de compasso.
function normalizeMeasure(score, measure) {
  if (measure.length && measure.every((e) => e.rest && !e.dyn && !e.harm)) {
    measure.splice(0, measure.length, measureRest(score));
  }
  return measure;
}

// Troca o trecho [t, t+L) do compasso pelos eventos novos; o que sobrar vira pausa.
export function replaceRange(score, measure, t, L, newEvs) {
  const before = [], after = [];
  for (const x of eventsWithTicks(measure)) {
    const s = x.t, e = x.t + x.len;
    if (e <= t) { before.push(x.ev); continue; }
    if (s >= t + L) { after.push(x.ev); continue; }
    if (s < t) {
      const pieces = decompose(t - s);
      pieces.forEach((d, k) => {
        if (x.ev.rest) before.push({ rest: true, dur: d.dur, dots: d.dots, notes: [] });
        else before.push({ ...clone(x.ev), dur: d.dur, dots: d.dots, mr: false, tie: true });
      });
    }
    if (e > t + L) after.push(...restsOf(e - (t + L)));
  }
  measure.splice(0, measure.length, ...before, ...newEvs, ...after);
  return normalizeMeasure(score, measure);
}

export function appendMeasures(score, n = 1, at = null) {
  for (const part of score.parts) for (const staff of part.staves) {
    for (let k = 0; k < n; k++) {
      if (at === null) staff.measures.push([measureRest(score)]);
      else staff.measures.splice(at, 0, [measureRest(score)]);
    }
  }
}
export function deleteMeasures(score, from, to) {
  const count = to - from + 1;
  if (measureCount(score) - count < 1) return false;
  for (const part of score.parts) for (const staff of part.staves) staff.measures.splice(from, count);
  return true;
}

// Escreve um evento a partir de (m, t), atravessando barras de compasso com ligaduras.
// Retorna a posição final {m, t}.
export function writeAt(score, staff, m, t, ev) {
  const mlen = measureLen(score);
  let remaining = evLen(ev);
  const total = remaining;
  let curM = m, curT = t;
  while (remaining > 0) {
    while (staff.measures.length <= curM) appendMeasures(score, 1);
    const take = Math.min(mlen - curT, remaining);
    let evs;
    if (take === total) evs = [clone(ev)];
    else evs = decompose(take).map((d) => ({ ...clone(ev), dur: d.dur, dots: d.dots }));
    remaining -= take;
    if (!ev.rest) {
      evs.forEach((x, k) => {
        const lastPiece = remaining === 0 && k === evs.length - 1;
        x.tie = lastPiece ? !!ev.tie : true;
        if (!(curM === m && k === 0)) { delete x.dyn; delete x.lyric; delete x.harm; }
      });
    }
    evs.forEach((x) => delete x.mr);
    replaceRange(score, staff.measures[curM], curT, take, evs);
    if (remaining === 0) return { m: curM, t: curT + take };
    curM++; curT = 0;
  }
  return { m: curM, t: curT };
}

// Muda a duração de um evento existente (encurtar = completa com pausas; alongar = sobrescreve os seguintes).
export function changeDuration(score, staff, m, t, newDur, newDots) {
  const x = eventAt(staff.measures[m], t);
  if (!x) return;
  const ev = { ...clone(x.ev), dur: newDur, dots: newDots };
  delete ev.mr;
  const newL = evLen(ev);
  if (newL <= x.len) replaceRange(score, staff.measures[m], t, x.len, [ev, ...restsOf(x.len - newL)]);
  else writeAt(score, staff, m, t, ev);
}

// Reorganiza os compassos (ex.: depois de mudar a fórmula de compasso).
export function rebar(score) {
  const mlen = measureLen(score);
  let maxM = 0;
  const flat = staffList(score).map(({ staff }) => {
    const seq = [];
    for (const meas of staff.measures) for (const ev of meas) {
      const e = clone(ev);
      if (e.mr) { seq.push(...restsOf(e.dur)); continue; }
      seq.push(e);
    }
    // mantém a duração total (inclusive compassos vazios do final)
    const totalAll = seq.reduce((a, e) => a + evLen(e), 0);
    while (seq.length && seq[seq.length - 1].rest) seq.pop();
    maxM = Math.max(maxM, Math.ceil(totalAll / mlen - 1e-9));
    return { staff, seq };
  });
  maxM = Math.max(maxM, 1);
  for (const { staff, seq } of flat) {
    staff.measures = Array.from({ length: maxM }, () => [measureRest(score)]);
    let m = 0, t = 0;
    for (const e of seq) {
      const pos = writeAt(score, staff, m, t, e);
      m = pos.m; t = pos.t;
      if (t >= mlen) { m++; t = 0; }
    }
  }
  const n = Math.max(...score.parts.flatMap((p) => p.staves.map((s) => s.measures.length)));
  for (const part of score.parts) for (const st of part.staves) while (st.measures.length < n) st.measures.push([measureRest(score)]);
}

// Garante que cada compasso some exatamente o tamanho certo (usado na importação).
export function fitMeasure(score, events) {
  const mlen = measureLen(score);
  const out = [];
  let t = 0;
  for (const e of events) {
    const l = evLen(e);
    if (t + l <= mlen) { out.push(e); t += l; }
    else if (t < mlen) {
      for (const d of decompose(mlen - t)) out.push({ ...e, dur: d.dur, dots: d.dots });
      t = mlen;
    }
  }
  if (t < mlen) out.push(...restsOf(mlen - t));
  return normalizeMeasure(score, out);
}

export function transposeEvent(ev, semis, fifths) {
  for (const n of ev.notes) Object.assign(n, spell(pitchMidi(n) + semis, fifths, semis > 0));
  sortNotes(ev.notes);
}
