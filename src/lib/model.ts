// Modelo de dados da partitura e operações de edição (estilo MuseScore: sobrescrever a partir do cursor).
import { instById } from './instruments';
import type {
  Pitch, Step, Clef, NoteEvent, Measure, Staff, Track, Part, Score, MeasureProps, NewScoreOptions, Pos,
} from './types';
export type * from './types';

export const TPQ = 480; // ticks por semínima
export const BASES: number[] = [1920, 960, 480, 240, 120, 60, 30];
export const DUR_VF: Record<number, string> = { 1920: 'w', 960: 'h', 480: 'q', 240: '8', 120: '16', 60: '32', 30: '64' };
export const DUR_XML: Record<number, string> = { 1920: 'whole', 960: 'half', 480: 'quarter', 240: 'eighth', 120: '16th', 60: '32nd', 30: '64th' };
export const DUR_PT: Record<number, string> = { 1920: 'Semibreve', 960: 'Mínima', 480: 'Semínima', 240: 'Colcheia', 120: 'Semicolcheia', 60: 'Fusa', 30: 'Semifusa' };
// Atalhos do MuseScore: 1 = semifusa ... 7 = semibreve
export const KEY_DUR: Record<string, number> = { 1: 30, 2: 60, 3: 120, 4: 240, 5: 480, 6: 960, 7: 1920 };

export const STEPS = 'CDEFGAB';
const stepAt = (i: number) => STEPS[i] as Step;
const SEMI = [0, 2, 4, 5, 7, 9, 11];
export const STEP_PT: Record<string, string> = { C: 'Dó', D: 'Ré', E: 'Mi', F: 'Fá', G: 'Sol', A: 'Lá', B: 'Si' };

let _uid = 1;
export const uid = (): string => 'x' + Date.now().toString(36) + (_uid++).toString(36);

// ---------- Durações ----------
export function evLen(e: Pick<NoteEvent, 'dur' | 'dots' | 'mr' | 'tup'>): number {
  if (e.mr) return e.dur; // pausa de compasso inteiro
  const base = e.dots === 1 ? e.dur * 1.5 : e.dots === 2 ? e.dur * 1.75 : e.dur;
  return e.tup ? (base * e.tup.of) / e.tup.n : base; // quiálteras
}
export const measureLen = (score: Pick<Score, 'timeNum' | 'timeDen'>): number => score.timeNum * (1920 / score.timeDen);

// Divide um intervalo de ticks em figuras escrevíveis.
export function decompose(len: number): { dur: number; dots: number }[] {
  const out: { dur: number; dots: number }[] = [];
  while (len >= 30) {
    const b = BASES.find((x) => x <= len) as number;
    if (len >= b * 1.5 && b >= 60) { out.push({ dur: b, dots: 1 }); len -= b * 1.5; }
    else { out.push({ dur: b, dots: 0 }); len -= b; }
  }
  return out;
}

export function restsOf(len: number): NoteEvent[] {
  return decompose(len).map((d) => ({ rest: true, dur: d.dur, dots: d.dots, notes: [] }));
}

export const measureRest = (score: Pick<Score, 'timeNum' | 'timeDen'>): NoteEvent => ({ rest: true, mr: true, dur: measureLen(score), dots: 0, notes: [] });

// ---------- Alturas ----------
export const pitchMidi = (p: Pitch): number => (p.oct + 1) * 12 + SEMI[STEPS.indexOf(p.step)] + p.alter;
export const diatonic = (p: Pitch): number => p.oct * 7 + STEPS.indexOf(p.step);

export function keyAlter(step: string, fifths: number): number {
  if (fifths > 0) return 'FCGDAEB'.indexOf(step) < fifths ? 1 : 0;
  if (fifths < 0) return 'BEADGCF'.indexOf(step) < -fifths ? -1 : 0;
  return 0;
}

export function fromDiatonic(d: number, fifths: number): Pitch {
  const oct = Math.floor(d / 7);
  const step = stepAt(((d % 7) + 7) % 7);
  return { step, oct, alter: keyAlter(step, fifths) };
}

// Escolhe a grafia de uma nota MIDI considerando a armadura.
export function spell(midi: number, fifths: number, preferSharp = fifths >= 0): Pitch {
  const cands: Pitch[] = [];
  for (let s = 0; s < 7; s++) {
    for (const oct of [Math.floor(midi / 12) - 2, Math.floor(midi / 12) - 1, Math.floor(midi / 12)]) {
      const nat = (oct + 1) * 12 + SEMI[s];
      const alter = midi - nat;
      if (alter >= -1 && alter <= 1) cands.push({ step: stepAt(s), oct, alter });
    }
  }
  const score = (c: Pitch) =>
    (c.alter === keyAlter(c.step, fifths) ? 0 : 10) + (c.alter === 0 ? 0 : 1) +
    (c.alter === 1 && !preferSharp ? 2 : 0) + (c.alter === -1 && preferSharp ? 2 : 0);
  cands.sort((a, b) => score(a) - score(b));
  return cands[0];
}

export function pitchName(p: Pitch): string {
  const acc = p.alter === 1 ? '♯' : p.alter === -1 ? '♭' : p.alter === 2 ? '𝄪' : p.alter === -2 ? '𝄫' : '';
  return `${STEP_PT[p.step]}${acc}${p.oct}`;
}

export const sortNotes = (notes: Pitch[]): Pitch[] => notes.sort((a, b) => diatonic(a) - diatonic(b) || a.alter - b.alter);

// Altura "central" de cada clave, usada para escolher a oitava na primeira nota.
export const CLEF_CENTER: Record<string, number> = { treble: 34 /* B4 */, treble8: 27 /* B3 */, bass: 22 /* D3 */, alto: 28 /* C4 */, tenor: 26 /* A3 */, percussion: 34 };

// Nota pela letra, na oitava mais próxima da nota anterior (como o MuseScore).
export function pitchFromLetter(letter: string, refDia: number, fifths: number): Pitch {
  const s = STEPS.indexOf(letter);
  let best: number | null = null;
  for (let oct = 0; oct <= 8; oct++) {
    const d = oct * 7 + s;
    if (!best || Math.abs(d - refDia) < Math.abs(best - refDia)) best = d;
  }
  return fromDiatonic(best as number, fifths);
}

// ---------- Partitura ----------
export function makePart(score: Pick<Score, 'parts' | 'initialMeasures' | 'timeNum' | 'timeDen'>, instId: string, name?: string, abbr?: string): Part {
  const inst = instById(instId);
  const n = score.parts.length ? score.parts[0].staves[0].measures.length : score.initialMeasures || 16;
  return {
    id: uid(), inst: inst.id, name: name || inst.name, abbr: abbr || inst.abbr,
    program: inst.program, sound: inst.sound, transpose: inst.transpose,
    staves: inst.clefs.map((clef): Staff => ({ clef, measures: Array.from({ length: n }, () => [measureRest(score)]) })),
  };
}

export function newScore(o: NewScoreOptions): Score {
  const score: Score = {
    app: 'MVCriaPartitura', version: 2, id: uid(),
    title: o.title || 'Sem título', subtitle: o.subtitle || '', composer: o.composer || '', lyricist: o.lyricist || '',
    tempo: o.tempo || 100, timeNum: o.timeNum || 4, timeDen: o.timeDen || 4, keyFifths: o.keyFifths || 0,
    initialMeasures: o.measures || 16, parts: [], mp: [], spanners: [],
  };
  for (const p of o.parts) {
    if (Array.isArray(p)) score.parts.push(makePart(score, p[0], p[1], p[2]));
    else score.parts.push(makePart(score, p));
  }
  return score;
}

// ---------- Propriedades por compasso (repetições, casas, saltos, tom, andamento, textos) ----------
export function mprops(score: Score, m: number): MeasureProps { return (score.mp && score.mp[m]) || {}; }
export function setMprop<K extends keyof MeasureProps>(score: Score, m: number, key: K, val: MeasureProps[K] | undefined): void {
  score.mp = score.mp || [];
  while (score.mp.length <= m) score.mp.push({});
  score.mp[m] = score.mp[m] || {};
  if (val === undefined || val === null || val === false || val === '') delete score.mp[m][key];
  else score.mp[m][key] = val;
}
// Tom (real) vigente no compasso m
export function keyAt(score: Score, m: number): number {
  for (let i = Math.min(m, (score.mp || []).length - 1); i >= 1; i--) {
    const p = score.mp[i];
    if (p && p.key != null) return p.key as number;
  }
  return score.keyFifths;
}
export function tempoAt(score: Score, m: number): number {
  for (let i = Math.min(m, (score.mp || []).length - 1); i >= 0; i--) {
    const p = score.mp[i];
    if (p && p.bpm) return p.bpm as number;
  }
  return score.tempo;
}
export function clefAt(staff: Staff, m: number): Clef {
  let c = staff.clef;
  if (staff.clefCh) for (let i = 0; i <= m; i++) if (staff.clefCh[i]) c = staff.clefCh[i];
  return c;
}

// Armadura escrita de um instrumento (transpositores têm armadura diferente da do tom real).
export function staffFifths(score: Pick<Score, 'keyFifths'> & Partial<Score>, part: Pick<Part, 'transpose'>, m = 0): number {
  const k = ((-(part.transpose || 0) % 12) + 12) % 12;
  let shift = (k * 7) % 12;
  if (shift > 6) shift -= 12;
  let f = (score.mp ? keyAt(score as Score, m) : score.keyFifths) + shift;
  if (f > 7) f -= 12;
  if (f < -7) f += 12;
  return f;
}

export interface StaffRef { p: number; s: number; part: Part; staff: Staff }
export function staffList(score: Score): StaffRef[] {
  const out: StaffRef[] = [];
  score.parts.forEach((part, p) => part.staves.forEach((staff, s) => out.push({ p, s, part, staff })));
  return out;
}
export const measureCount = (score: Score): number => (score.parts.length ? score.parts[0].staves[0].measures.length : 0);

// ---------- Vozes ----------
// Voz 0 = staff.measures; vozes 1..3 ficam em staff.voices[v] (compasso vazio = [] = voz ausente).
export function track(staff: Staff, v = 0, create = false): Track {
  if (!v) return staff;
  if (!staff.voices || !staff.voices[v]) {
    if (!create) return { measures: staff.measures.map(() => []), extra: true, ghost: true };
    staff.voices = staff.voices || {};
    staff.voices[v] = staff.measures.map(() => []);
  }
  return { measures: staff.voices[v], extra: true };
}
export function voicesIn(staff: Staff, m: number): number[] {
  const out = [0];
  if (staff.voices) for (const v of [1, 2, 3]) if (staff.voices[v] && staff.voices[v][m] && staff.voices[v][m].length) out.push(v);
  return out;
}
function allTracks(staff: Staff): Measure[][] {
  const out = [staff.measures];
  if (staff.voices) for (const v of [1, 2, 3]) if (staff.voices[v]) out.push(staff.voices[v]);
  return out;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
export interface EvAt { ev: NoteEvent; i: number; t: number; len: number }
export function eventsWithTicks(measure: Measure): EvAt[] {
  let t = 0;
  return measure.map((ev, i) => { const r: EvAt = { ev, i, t: r3(t), len: evLen(ev) }; t += r.len; return r; });
}
export function eventAt(measure: Measure | undefined, tick: number): EvAt | null {
  return eventsWithTicks(measure || []).find((x) => Math.abs(x.t - tick) < 0.01) || null;
}
export function eventCovering(measure: Measure | undefined, tick: number): EvAt | null {
  return eventsWithTicks(measure || []).find((x) => tick >= x.t - 0.01 && tick < x.t + x.len - 0.01) || null;
}

const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));

// Se o compasso inteiro virou pausa: voz 1 usa pausa de compasso; vozes 2–4 somem.
function normalizeMeasure(score: Pick<Score, 'timeNum' | 'timeDen'>, measure: Measure, extra = false): Measure {
  if (measure.length && measure.every((e) => e.rest && !e.dyn && !e.harm && !e.text && !e.tup)) {
    if (extra) measure.splice(0, measure.length);
    else measure.splice(0, measure.length, measureRest(score));
  }
  return measure;
}

// Quiálteras cortadas pela metade viram pausas (como no MuseScore).
function dissolvePartialTuplets(measure: Measure, t: number, L: number): void {
  const groups: Record<string, { s: number; e: number; idx: number[] }> = {};
  for (const x of eventsWithTicks(measure)) {
    if (!x.ev.tup) continue;
    const g = (groups[x.ev.tup.id] = groups[x.ev.tup.id] || { s: x.t, e: x.t + x.len, idx: [] });
    g.e = x.t + x.len; g.idx.push(x.i);
  }
  for (const id in groups) {
    const g = groups[id];
    const fully = g.s >= t - 0.01 && g.e <= t + L + 0.01;
    const outside = g.e <= t + 0.01 || g.s >= t + L - 0.01;
    if (fully || outside) continue;
    const len = Math.round(g.e - g.s);
    measure.splice(g.idx[0], g.idx.length, ...restsOf(len));
    return dissolvePartialTuplets(measure, t, L);
  }
}

// Troca o trecho [t, t+L) do compasso pelos eventos novos; o que sobrar vira pausa.
export function replaceRange(score: Pick<Score, 'timeNum' | 'timeDen'>, measure: Measure, t: number, L: number, newEvs: NoteEvent[], extra = false): Measure {
  if (!measure.length) measure.push(measureRest(score));
  dissolvePartialTuplets(measure, t, L);
  const before: NoteEvent[] = [], after: NoteEvent[] = [];
  for (const x of eventsWithTicks(measure)) {
    const s = x.t, e = x.t + x.len;
    if (e <= t + 0.01) { before.push(x.ev); continue; }
    if (s >= t + L - 0.01) { after.push(x.ev); continue; }
    if (s < t) {
      decompose(Math.round(t - s)).forEach((d) => {
        if (x.ev.rest) before.push({ rest: true, dur: d.dur, dots: d.dots, notes: [] });
        else before.push({ ...clone(x.ev), dur: d.dur, dots: d.dots, mr: false, tie: true });
      });
    }
    if (e > t + L + 0.01) after.push(...restsOf(Math.round(e - (t + L))));
  }
  measure.splice(0, measure.length, ...before, ...newEvs, ...after);
  return normalizeMeasure(score, measure, extra);
}

// Desloca chaves numéricas de compasso (mudanças de clave etc.)
function shiftKeys<T>(obj: Record<number, T> | undefined, at: number, delta: number, delFrom: number | null = null, delTo: number | null = null): Record<number, T> | undefined {
  if (!obj) return obj;
  const out: Record<number, T> = {};
  for (const k in obj) {
    const m = +k;
    if (delFrom != null && delTo != null && m >= delFrom && m <= delTo) continue;
    out[m >= at ? m + delta : m] = obj[k];
  }
  return out;
}
function shiftPos(p: Pos, at: number, delta: number) { if (p.m >= at) p.m += delta; }

export function appendMeasures(score: Score, n = 1, at: number | null = null): void {
  const nM = measureCount(score);
  for (const part of score.parts) for (const staff of part.staves) {
    for (const tr of allTracks(staff)) {
      const empty = tr !== staff.measures;
      for (let k = 0; k < n; k++) {
        if (at === null) tr.push(empty ? [] : [measureRest(score)]);
        else tr.splice(at, 0, empty ? [] : [measureRest(score)]);
      }
    }
    if (at !== null) staff.clefCh = shiftKeys(staff.clefCh, at, n);
  }
  score.mp = score.mp || [];
  while (score.mp.length < nM) score.mp.push({});
  if (at === null) for (let k = 0; k < n; k++) score.mp.push({});
  else {
    score.mp.splice(at, 0, ...Array.from({ length: n }, () => ({})));
    for (const sp of score.spanners || []) { shiftPos(sp.a, at, n); shiftPos(sp.b, at, n); }
  }
}
export function deleteMeasures(score: Score, from: number, to: number): boolean {
  const count = to - from + 1;
  if (measureCount(score) - count < 1) return false;
  for (const part of score.parts) for (const staff of part.staves) {
    for (const tr of allTracks(staff)) tr.splice(from, count);
    staff.clefCh = shiftKeys(staff.clefCh, to + 1, -count, from, to);
  }
  if (score.mp) score.mp.splice(from, count);
  score.spanners = (score.spanners || []).filter((sp) => !(sp.a.m >= from && sp.a.m <= to) && !(sp.b.m >= from && sp.b.m <= to));
  for (const sp of score.spanners) { shiftPos(sp.a, to + 1, -count); shiftPos(sp.b, to + 1, -count); }
  return true;
}

// Escreve um evento a partir de (m, t), atravessando barras de compasso com ligaduras.
// "staff" pode ser a pauta (voz 1) ou o retorno de track() para as outras vozes.
export function writeAt(score: Score, staff: Track, m: number, t: number, ev: NoteEvent): Pos {
  const mlen = measureLen(score);
  let remaining = evLen(ev);
  const total = remaining;
  let curM = m, curT = t;
  while (remaining > 0.01) {
    while (staff.measures.length <= curM) appendMeasures(score, 1);
    if (!staff.measures[curM].length) staff.measures[curM].push(measureRest(score));
    const take = Math.min(mlen - curT, remaining);
    let evs: NoteEvent[];
    if (Math.abs(take - total) < 0.01) evs = [clone(ev)];
    else evs = decompose(Math.round(take)).map((d) => ({ ...clone(ev), dur: d.dur, dots: d.dots }));
    remaining -= take;
    if (!ev.rest) {
      evs.forEach((x, k) => {
        const lastPiece = remaining < 0.01 && k === evs.length - 1;
        x.tie = lastPiece ? !!ev.tie : true;
        if (!(curM === m && k === 0)) { delete x.dyn; delete x.lyric; delete x.harm; delete x.text; delete x.grace; }
      });
    }
    evs.forEach((x) => delete x.mr);
    replaceRange(score, staff.measures[curM], curT, take, evs, !!staff.extra);
    if (remaining < 0.01) return { m: curM, t: r3(curT + take) };
    curM++; curT = 0;
  }
  return { m: curM, t: curT };
}

// Muda a duração de um evento existente (encurtar = completa com pausas; alongar = sobrescreve os seguintes).
export function changeDuration(score: Score, staff: Track, m: number, t: number, newDur: number, newDots: number): boolean {
  const x = eventAt(staff.measures[m], t);
  if (!x || x.ev.tup) return false;
  const ev = { ...clone(x.ev), dur: newDur, dots: newDots };
  delete ev.mr;
  const newL = evLen(ev);
  if (newL <= x.len) replaceRange(score, staff.measures[m], t, x.len, [ev, ...restsOf(x.len - newL)], !!staff.extra);
  else writeAt(score, staff, m, t, ev);
  return true;
}

// Cria uma quiáltera no lugar do evento (n notas no tempo de "of"): 3 = tercina, 5 = quintina…
export const TUPLETS: Record<number, number> = { 2: 3, 3: 2, 4: 3, 5: 4, 6: 4 };
export function createTuplet(score: Score, staff: Track, m: number, t: number, n: number, len: number | null = null): boolean {
  while (staff.measures.length <= m) appendMeasures(score, 1);
  if (!staff.measures[m].length) staff.measures[m].push(measureRest(score));
  const x = len ? eventCovering(staff.measures[m], t) : eventAt(staff.measures[m], t);
  if (!x || x.ev.tup) return false;
  const of = TUPLETS[n];
  const L = len || (x.ev.mr ? measureLen(score) : x.len);
  if (t + L > measureLen(score) + 0.01) return false;
  const base = L / of;
  if (!BASES.includes(base)) return false;
  const id = uid();
  const evs: NoteEvent[] = [];
  for (let i = 0; i < n; i++) {
    const tup = { n, of, id };
    if (i === 0 && !x.ev.rest && !len) evs.push({ ...clone(x.ev), dur: base, dots: 0, tup, tie: false });
    else evs.push({ rest: true, dur: base, dots: 0, notes: [], tup });
  }
  replaceRange(score, staff.measures[m], t, L, evs, !!staff.extra);
  return true;
}

// Reorganiza os compassos (ex.: depois de mudar a fórmula de compasso).
export function rebar(score: Score, oldMlen?: number): void {
  const mlen = measureLen(score);
  const oldN = measureCount(score);
  const totalTicks = oldN * (oldMlen || mlen);
  let maxM = Math.max(1, Math.ceil(totalTicks / mlen - 1e-9));
  const jobs: { staff: Staff; vi: number; seq: NoteEvent[] }[] = [];
  for (const { staff } of staffList(score)) {
    allTracks(staff).forEach((tr, vi) => {
      const seq: NoteEvent[] = [];
      for (const meas of tr) {
        if (!meas.length) { seq.push(...restsOf(oldMlen || mlen)); continue; }
        for (const ev of meas) {
          const e = clone(ev);
          delete e.tup;
          if (e.mr) { seq.push(...restsOf(e.dur)); continue; }
          seq.push(e);
        }
      }
      while (seq.length && seq[seq.length - 1].rest) seq.pop();
      jobs.push({ staff, vi, seq });
    });
  }
  for (const { staff } of staffList(score)) {
    staff.measures = Array.from({ length: maxM }, () => [measureRest(score)]);
    if (staff.voices) for (const v in staff.voices) staff.voices[v] = Array.from({ length: maxM }, () => []);
    if (staff.clefCh && oldMlen) staff.clefCh = Object.fromEntries(Object.entries(staff.clefCh).map(([k, c]) => [Math.floor((+k * oldMlen) / mlen), c]));
  }
  for (const { staff, vi, seq } of jobs) {
    const tr: Track = vi === 0 ? staff : { measures: staff.voices![+Object.keys(staff.voices!)[vi - 1]], extra: true };
    let m = 0, t = 0;
    for (const e of seq) {
      const pos = writeAt(score, tr, m, t, e);
      m = pos.m; t = pos.t;
      if (t >= mlen - 0.01) { m++; t = 0; }
    }
  }
  const n = Math.max(...score.parts.flatMap((p) => p.staves.map((s) => s.measures.length)));
  for (const part of score.parts) for (const st of part.staves) {
    while (st.measures.length < n) st.measures.push([measureRest(score)]);
    if (st.voices) for (const v in st.voices) while (st.voices[v].length < n) st.voices[v].push([]);
  }
  // propriedades e linhas: convertidas pela posição absoluta
  if (oldMlen) {
    const conv = (p: Pos): Pos => { const abs = p.m * oldMlen + p.t; return { m: Math.floor(abs / mlen), t: 0 }; };
    const mp: MeasureProps[] = [];
    (score.mp || []).forEach((p, m) => { const nm = Math.floor((m * oldMlen) / mlen); if (p && Object.keys(p).length) mp[nm] = { ...(mp[nm] || {}), ...p }; });
    score.mp = Array.from({ length: n }, (_, i) => mp[i] || {});
    score.spanners = (score.spanners || []).map((sp) => ({ ...sp, a: conv(sp.a), b: conv(sp.b) }));
  }
}

// Garante que cada compasso some exatamente o tamanho certo (usado na importação).
export function fitMeasure(score: Pick<Score, 'timeNum' | 'timeDen'>, events: NoteEvent[], extra = false): Measure {
  const mlen = measureLen(score);
  const out: NoteEvent[] = [];
  let t = 0;
  for (const e of events) {
    const l = evLen(e);
    if (t + l <= mlen + 0.01) { out.push(e); t += l; }
    else if (t < mlen - 0.01) {
      const rest = { ...e }; delete rest.tup;
      for (const d of decompose(Math.round(mlen - t))) out.push({ ...rest, dur: d.dur, dots: d.dots });
      t = mlen;
    }
  }
  // quiálteras incompletas viram notas normais
  const ids: Record<string, number> = {};
  out.forEach((e) => { if (e.tup) ids[e.tup.id] = (ids[e.tup.id] || 0) + (e.dots === 1 ? e.dur * 1.5 : e.dots === 2 ? e.dur * 1.75 : e.dur); });
  out.forEach((e) => { if (e.tup && Math.abs(((ids[e.tup.id] * e.tup.of) / e.tup.n) % 30) > 0.01) delete e.tup; });
  const total = out.reduce((a, e) => a + evLen(e), 0);
  if (total < mlen - 0.01) out.push(...restsOf(Math.round(mlen - total)));
  return normalizeMeasure(score, out, extra);
}

export function transposeEvent(ev: NoteEvent, semis: number, fifths: number): void {
  for (const n of ev.notes) Object.assign(n, spell(pitchMidi(n) + semis, fifths, semis > 0));
  sortNotes(ev.notes);
  for (const gr of ev.grace || []) for (const n of gr.notes) Object.assign(n, spell(pitchMidi(n) + semis, fifths, semis > 0));
}

// Atualiza partituras salvas em versões antigas
export function upgrade(score: Score): Score {
  score.mp = score.mp || [];
  score.spanners = score.spanners || [];
  return score;
}
