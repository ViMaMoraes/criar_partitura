// Importação de arquivos do MuseScore (.mscz/.mscx) e MIDI (.mid).
import {
  newScore, makePart, fitMeasure, measureRest, measureLen, sortNotes, spell, staffFifths, decompose, writeAt, appendMeasures, uid, STEPS,
} from './model.js';
import { INSTRUMENTS, instById } from './instruments.js';

const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const TYPE_TICKS = { whole: 1920, half: 960, quarter: 480, eighth: 240, '16th': 120, '32nd': 60, '64th': 30, '128th': 30, breve: 1920, long: 1920 };
const DYN_LIST = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'sfz', 'fp'];

// Instrumentos do MuseScore -> catálogo do app
const MS_INST = {
  violin: 'violin', viola: 'viola', violoncello: 'cello', cello: 'cello', contrabass: 'contrabass', 'double-bass': 'contrabass',
  piano: 'piano', 'grand-piano': 'piano', 'electric-piano': 'epiano', organ: 'organ', 'pipe-organ': 'organ', harp: 'harp',
  flute: 'flute', piccolo: 'piccolo', recorder: 'recorder', 'soprano-recorder': 'recorder', 'alto-recorder': 'recorder', oboe: 'oboe',
  clarinet: 'clarinet', 'bb-clarinet': 'clarinet', 'a-clarinet': 'clarinet', bassoon: 'bassoon',
  'alto-saxophone': 'altosax', 'tenor-saxophone': 'tenorsax', horn: 'horn', 'f-horn': 'horn', trumpet: 'trumpet', 'bb-trumpet': 'trumpet', 'c-trumpet': 'trumpet',
  trombone: 'trombone', 'bass-trombone': 'trombone', tuba: 'tuba', timpani: 'timpani', xylophone: 'xylophone', glockenspiel: 'glock', vibraphone: 'vibraphone',
  soprano: 'soprano', alto: 'alto', tenor: 'tenor', bass: 'bass-voice', voice: 'voice', baritone: 'bass-voice', mezzo: 'alto', 'mezzo-soprano': 'alto',
  guitar: 'guitar', 'guitar-nylon': 'guitar', 'guitar-steel': 'guitar', 'electric-guitar': 'eguitar', 'electric-bass': 'ebass', 'bass-guitar': 'ebass',
  ukulele: 'ukulele', cavaquinho: 'cavaquinho',
};

function instFromProgram(program) {
  return INSTRUMENTS.find((i) => i.program === program) ||
    INSTRUMENTS.find((i) => Math.floor((i.program - 1) / 8) === Math.floor((program - 1) / 8)) || instById('piano');
}

function clefFromMS(v) {
  if (!v) return null;
  v = v.trim();
  if (v.startsWith('G8vb') || v === 'G8vb') return 'treble8';
  if (v.startsWith('G')) return 'treble';
  if (v.startsWith('F')) return 'bass';
  if (v === 'C3') return 'alto';
  if (v === 'C4') return 'tenor';
  if (v.startsWith('C')) return 'alto';
  if (v.startsWith('PERC')) return 'percussion';
  return null;
}

// Grafia a partir do "tpc" (classe de altura tonal) do MuseScore
function fromTpc(tpc, midi) {
  const step = 'FCGDAEB'[(((tpc + 1) % 7) + 7) % 7];
  const alter = Math.floor((tpc + 1) / 7) - 2;
  const oct = Math.floor((midi - SEMI[step] - alter) / 12) - 1;
  return { step, oct, alter };
}

const kids = (el, name) => (el ? [...el.children].filter((c) => c.nodeName === name) : []);
const kid = (el, name) => kids(el, name)[0] || null;
const txt = (el, name) => (kid(el, name)?.textContent || '').trim();

export function fromMSCX(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Não foi possível ler o arquivo do MuseScore');
  const root = doc.querySelector('museScore > Score') || doc.querySelector('Score');
  if (!root) throw new Error('Arquivo do MuseScore sem partitura');
  const division = +txt(root, 'Division') || 480;
  const meta = {};
  kids(root, 'metaTag').forEach((m) => { meta[m.getAttribute('name')] = m.textContent.trim(); });

  const partEls = kids(root, 'Part');
  const staffEls = kids(root, 'Staff');
  const staffById = {};
  staffEls.forEach((s) => { staffById[s.getAttribute('id')] = s; });

  // Títulos do quadro (VBox)
  const boxText = {};
  const vbox = staffEls[0] ? kid(staffEls[0], 'VBox') : null;
  if (vbox) kids(vbox, 'Text').forEach((t) => { boxText[txt(t, 'style').toLowerCase()] = txt(t, 'text').replace(/\s+/g, ' '); });

  // Fórmula de compasso, tom e andamento: procura no primeiro compasso da primeira pauta
  let timeNum = 4, timeDen = 4, concertKey = null, tempo = 100;
  const firstStaff = staffEls[0];
  if (firstStaff) {
    const ts = firstStaff.querySelector('TimeSig');
    if (ts) { timeNum = +txt(ts, 'sigN') || 4; timeDen = +txt(ts, 'sigD') || 4; }
    const ks = firstStaff.querySelector('KeySig');
    if (ks) concertKey = +(txt(ks, 'concertKey') || txt(ks, 'accidental') || txt(ks, 'key') || 0);
    const tp = root.querySelector('Tempo tempo');
    if (tp) tempo = Math.round(+tp.textContent * 60) || 100;
  }
  if (![1, 2, 4, 8, 16].includes(timeDen)) timeDen = 4;

  const score = newScore({
    title: boxText.title || meta.workTitle || meta.movementTitle || 'Partitura importada',
    subtitle: boxText.subtitle || '',
    composer: boxText.composer || meta.composer || '',
    lyricist: boxText.lyricist || boxText.poet || meta.lyricist || '',
    timeNum, timeDen, tempo, keyFifths: Math.max(-7, Math.min(7, concertKey || 0)), parts: [],
  });
  const mlen = measureLen(score);
  const nM = Math.max(1, ...staffEls.map((s) => kids(s, 'Measure').length));

  for (const pEl of partEls) {
    const inst = kid(pEl, 'Instrument');
    const name = txt(inst, 'longName') || txt(pEl, 'trackName') || 'Instrumento';
    const abbr = txt(inst, 'shortName') || name.slice(0, 4) + '.';
    const msId = inst ? (inst.getAttribute('id') || '') : '';
    const progEl = inst ? inst.querySelector('Channel program') : null;
    const program = progEl ? +progEl.getAttribute('value') + 1 : 1;
    const transpose = +(txt(inst, 'transposeChromatic') || 0);
    const catalog = MS_INST[msId] ? instById(MS_INST[msId]) : instFromProgram(program);
    const part = makePart(score, catalog.id, name, abbr);
    part.program = program; part.transpose = transpose;
    const fifths = staffFifths(score, part);
    const pStaffs = kids(pEl, 'Staff');
    const instClefs = inst ? kids(inst, 'clef') : [];
    part.staves = pStaffs.map((ps, si) => {
      const sEl = staffById[ps.getAttribute('id')];
      let clef = clefFromMS(txt(ps, 'defaultClef')) ||
        clefFromMS((instClefs.find((c) => +(c.getAttribute('staff') || 1) === si + 1) || {}).textContent);
      if (sEl && !clef) {
        const c = sEl.querySelector('Clef');
        if (c) clef = clefFromMS(txt(c, 'concertClefType') || txt(c, 'transposingClefType') || txt(c, 'subtype'));
      }
      clef = clef || catalog.clefs[Math.min(si, catalog.clefs.length - 1)] || 'treble';
      const measures = (sEl ? kids(sEl, 'Measure') : []).map((mEl) => parseMeasure(mEl, score, fifths, transpose, division));
      while (measures.length < nM) measures.push([measureRest(score)]);
      return { clef, measures };
    });
    if (part.staves.length) score.parts.push(part);
  }
  if (!score.parts.length) throw new Error('Nenhum instrumento encontrado no arquivo do MuseScore');
  score.id = uid();
  return score;

  function parseMeasure(mEl, score, fifths, transpose) {
    const voice = kid(mEl, 'voice') || mEl; // MuseScore 3/4 usa <voice>; o 2 não
    const evs = [];
    const pend = {};
    for (const ch of voice.children) {
      const n = ch.nodeName;
      if (n === 'Dynamic') { const d = txt(ch, 'subtype'); if (DYN_LIST.includes(d)) pend.dyn = d; }
      else if (n === 'Harmony') {
        const r = +txt(ch, 'root');
        if (txt(ch, 'root')) { const p = fromTpc(r, 60); pend.harm = p.step + (p.alter === 1 ? '#' : p.alter === -1 ? 'b' : '') + txt(ch, 'name'); }
      } else if (n === 'Fermata') pend.ferm = true;
      else if (n === 'Rest') {
        const type = txt(ch, 'durationType');
        if (type === 'measure') { evs.push({ rest: true, mr: true }); continue; }
        evs.push({ rest: true, dur: TYPE_TICKS[type] || 480, dots: Math.min(2, +txt(ch, 'dots') || 0), notes: [], ...(pend.dyn ? { dyn: pend.dyn } : {}) });
        delete pend.dyn;
      } else if (n === 'Chord') {
        if (['acciaccatura', 'appoggiatura', 'grace4', 'grace8', 'grace16', 'grace32', 'grace8after', 'grace16after', 'grace32after'].some((g) => kid(ch, g))) continue;
        const ev = { rest: false, dur: TYPE_TICKS[txt(ch, 'durationType')] || 480, dots: Math.min(2, +txt(ch, 'dots') || 0), notes: [] };
        for (const nEl of kids(ch, 'Note')) {
          const pitch = +txt(nEl, 'pitch');
          const written = pitch - transpose;
          const tpc2 = txt(nEl, 'tpc2'), tpc = txt(nEl, 'tpc');
          const p = transpose ? (tpc2 !== '' ? fromTpc(+tpc2, written) : spell(written, fifths)) : (tpc !== '' ? fromTpc(+tpc, written) : spell(written, fifths));
          ev.notes.push(p);
          const tieStart = kid(nEl, 'Tie') || kids(nEl, 'Spanner').some((s) => s.getAttribute('type') === 'Tie' && kid(s, 'next'));
          if (tieStart) ev.tie = true;
        }
        if (!ev.notes.length) continue;
        sortNotes(ev.notes);
        const arts = [];
        kids(ch, 'Articulation').forEach((a) => {
          const s = txt(a, 'subtype');
          if (/Staccat/.test(s)) arts.push('stacc');
          else if (/Accent/.test(s)) arts.push('acc');
          else if (/Tenuto/.test(s)) arts.push('ten');
          else if (/Marcato/.test(s)) arts.push('marc');
        });
        if (pend.ferm) { arts.push('ferm'); delete pend.ferm; }
        if (arts.length) ev.art = arts;
        const ly = kid(ch, 'Lyrics');
        if (ly) { const syl = txt(ly, 'syllabic'); ev.lyric = txt(ly, 'text') + (syl === 'begin' || syl === 'middle' ? '-' : ''); }
        if (pend.dyn) { ev.dyn = pend.dyn; delete pend.dyn; }
        if (pend.harm) { ev.harm = pend.harm; delete pend.harm; }
        evs.push(ev);
      }
    }
    if (!evs.length || (evs.length === 1 && evs[0].mr)) return [measureRest(score)];
    return fitMeasure(score, evs.filter((e) => !e.mr));
  }
}

// ---------------- MIDI ----------------
export function fromMIDI(buf) {
  const d = new DataView(buf);
  const str4 = (o) => String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3));
  if (str4(0) !== 'MThd') throw new Error('Arquivo MIDI inválido');
  const format = d.getUint16(8), ntrks = d.getUint16(10);
  let division = d.getUint16(12);
  if (division & 0x8000) division = 480;
  let off = 8 + d.getUint32(4);
  const notes = [];
  const programs = {}; // ch -> program
  const trackNames = {};
  let tempo = null, timeSig = null, keySig = null;

  for (let tr = 0; tr < ntrks && off < buf.byteLength; tr++) {
    if (str4(off) !== 'MTrk') break;
    const len = d.getUint32(off + 4);
    let p = off + 8;
    const end = p + len;
    off = end;
    let t = 0, status = 0;
    const open = {};
    const vlq = () => { let v = 0, b; do { b = d.getUint8(p++); v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };
    while (p < end) {
      t += vlq();
      let b = d.getUint8(p);
      if (b & 0x80) { status = b; p++; }
      const type = status & 0xf0, ch = status & 0x0f;
      if (status === 0xff) {
        const mt = d.getUint8(p++);
        const ml = vlq();
        if (mt === 0x51 && tempo == null) tempo = Math.round(60000000 / ((d.getUint8(p) << 16) | (d.getUint8(p + 1) << 8) | d.getUint8(p + 2)));
        if (mt === 0x58 && !timeSig) timeSig = [d.getUint8(p), Math.pow(2, d.getUint8(p + 1))];
        if (mt === 0x59 && keySig == null) keySig = d.getInt8(p);
        if (mt === 0x03 && !trackNames[tr]) trackNames[tr] = new TextDecoder('latin1').decode(new Uint8Array(buf, p, ml)).trim();
        p += ml;
      } else if (status === 0xf0 || status === 0xf7) {
        p += vlq();
      } else if (type === 0x90 || type === 0x80) {
        const note = d.getUint8(p), vel = d.getUint8(p + 1); p += 2;
        const k = ch * 128 + note;
        if (type === 0x90 && vel > 0) { (open[k] = open[k] || []).push({ start: t, note, ch, tr, vel }); }
        else if (open[k] && open[k].length) { const n = open[k].shift(); n.end = t; notes.push(n); }
      } else if (type === 0xc0) { if (!(ch in programs)) programs[ch] = d.getUint8(p) + 1; p += 1; }
      else if (type === 0xd0) p += 1;
      else p += 2; // 0xA0, 0xB0, 0xE0
    }
    Object.values(open).flat().forEach((n) => { n.end = t; notes.push(n); });
  }
  if (!notes.length) throw new Error('O MIDI não tem notas');

  const tn = timeSig ? timeSig[0] : 4, td = timeSig && [1, 2, 4, 8, 16].includes(timeSig[1]) ? timeSig[1] : 4;
  const score = newScore({ title: 'MIDI importado', timeNum: tn, timeDen: td, tempo: Math.max(20, Math.min(400, tempo || 100)), keyFifths: Math.max(-7, Math.min(7, keySig || 0)), parts: [] });
  const mlen = measureLen(score);
  const Q = 120; // quantização: semicolcheia
  const q = (t) => Math.round((t * 480) / division / Q) * Q;

  // agrupa por faixa (formato 1) ou por canal (formato 0); bateria (canal 10) é ignorada
  const groups = new Map();
  let drums = 0;
  for (const n of notes) {
    if (n.ch === 9) { drums++; continue; }
    const key = format === 0 ? 'c' + n.ch : 't' + n.tr + 'c' + n.ch;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ s: q(n.start), e: Math.max(q(n.start) + Q, q(n.end)), midi: n.note, ch: n.ch, tr: n.tr });
  }
  let maxEnd = 0;
  for (const [, list] of groups) for (const n of list) maxEnd = Math.max(maxEnd, n.e);
  const nM = Math.max(1, Math.ceil(maxEnd / mlen));
  score.initialMeasures = nM;

  for (const [, list] of groups) {
    const ch = list[0].ch, tr = list[0].tr;
    const program = programs[ch] || 1;
    const lo = Math.min(...list.map((n) => n.midi)), hi = Math.max(...list.map((n) => n.midi));
    const keyboard = program <= 8 || (program >= 17 && program <= 24) || program === 47;
    const twoStaves = keyboard && lo < 57 && hi > 64;
    let inst = instFromProgram(program);
    if (twoStaves && inst.clefs.length < 2) inst = instById('piano');
    if (!twoStaves && inst.clefs.length > 1) inst = INSTRUMENTS.find((i) => i.clefs.length === 1 && i.sound === inst.sound) || instById('voice');
    const name = trackNames[tr] && groups.size > 1 ? trackNames[tr] : inst.name;
    const part = makePart(score, inst.id, name, name.slice(0, 5) + '.');
    part.program = program;
    const fifths = staffFifths(score, part);
    const lines = twoStaves ? [list.filter((n) => n.midi >= 60), list.filter((n) => n.midi < 60)] : [list];
    part.staves = lines.map((ln, si) => {
      const avg = ln.length ? ln.reduce((a, n) => a + n.midi, 0) / ln.length : 60;
      const clef = twoStaves ? (si === 0 ? 'treble' : 'bass') : inst.clefs.length === 1 && avg >= 55 ? inst.clefs[0] : avg < 55 ? 'bass' : 'treble';
      const staff = { clef, measures: Array.from({ length: nM }, () => [measureRest(score)]) };
      writeLine(score, staff, ln, fifths, part.transpose || 0);
      return staff;
    });
    score.parts.push(part);
  }
  if (!score.parts.length) throw new Error('O MIDI só tem bateria, que ainda não é suportada');
  const n = Math.max(...score.parts.flatMap((p) => p.staves.map((s) => s.measures.length)));
  for (const p of score.parts) for (const s of p.staves) while (s.measures.length < n) s.measures.push([measureRest(score)]);
  score.id = uid();
  score.importNote = drums ? `${drums} notas de bateria foram ignoradas (percussão ainda não é suportada).` : '';
  return score;
}

// Escreve uma linha (uma voz, com acordes) de notas já quantizadas.
function writeLine(score, staff, list, fifths, transpose) {
  const mlen = measureLen(score);
  const byStart = new Map();
  for (const n of list) { if (!byStart.has(n.s)) byStart.set(n.s, []); byStart.get(n.s).push(n); }
  const starts = [...byStart.keys()].sort((a, b) => a - b);
  const put = (absT, len, ev) => {
    const pieces = decompose(len);
    let t = absT;
    pieces.forEach((pc, i) => {
      const m = Math.floor(t / mlen);
      const e = { ...JSON.parse(JSON.stringify(ev)), dur: pc.dur, dots: pc.dots };
      if (!ev.rest) e.tie = i < pieces.length - 1 ? true : !!ev.tie;
      writeAt(score, staff, m, t - m * mlen, e);
      t += pc.dur * (pc.dots ? 1.5 : 1);
    });
  };
  starts.forEach((s, i) => {
    const group = byStart.get(s);
    const next = i + 1 < starts.length ? starts[i + 1] : Infinity;
    const end = Math.min(next, Math.max(...group.map((n) => n.e)));
    const len = end - s;
    if (len <= 0) return;
    const pitches = [...new Set(group.map((n) => n.midi))].map((m) => spell(m - transpose, fifths));
    const unique = [];
    for (const p of pitches) if (!unique.some((u) => u.step === p.step && u.oct === p.oct)) unique.push(p);
    put(s, len, { rest: false, notes: sortNotes(unique) });
  });
}
