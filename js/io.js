// Importação/exportação: projeto (.mvcp), MusicXML (.musicxml/.xml/.mxl) e MIDI.
import { DUR_XML, evLen, measureLen, pitchMidi, newScore, makePart, fitMeasure, measureRest, sortNotes, uid, BASES, staffFifths } from './model.js';
import { fromMSCX, fromMIDI } from './import-extra.js';
import { INSTRUMENTS } from './instruments.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const CLEF_XML = {
  treble: '<sign>G</sign><line>2</line>', treble8: '<sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change>',
  bass: '<sign>F</sign><line>4</line>', alto: '<sign>C</sign><line>3</line>', tenor: '<sign>C</sign><line>4</line>', percussion: '<sign>percussion</sign>',
};
const ART_XML = { stacc: '<staccato/>', acc: '<accent/>', ten: '<tenuto/>', marc: '<strong-accent/>' };

export function download(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

export const safeName = (s) => (s || 'partitura').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'partitura';

// ---------- MusicXML: exportação ----------
export function toMusicXML(score) {
  const mlen = measureLen(score);
  const L = [];
  L.push('<?xml version="1.0" encoding="UTF-8" standalone="no"?>');
  L.push('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">');
  L.push('<score-partwise version="4.0">');
  L.push(`<work><work-title>${esc(score.title)}</work-title></work>`);
  L.push('<identification>');
  if (score.composer) L.push(`<creator type="composer">${esc(score.composer)}</creator>`);
  if (score.lyricist) L.push(`<creator type="lyricist">${esc(score.lyricist)}</creator>`);
  L.push(`<encoding><software>MVCriaPartitura</software><encoding-date>${new Date().toISOString().slice(0, 10)}</encoding-date></encoding></identification>`);
  L.push('<part-list>');
  score.parts.forEach((p, i) => {
    const id = 'P' + (i + 1);
    L.push(`<score-part id="${id}"><part-name>${esc(p.name)}</part-name><part-abbreviation>${esc(p.abbr)}</part-abbreviation>`);
    L.push(`<score-instrument id="${id}-I1"><instrument-name>${esc(p.name)}</instrument-name></score-instrument>`);
    L.push(`<midi-instrument id="${id}-I1"><midi-channel>${(i % 15) + 1 >= 10 ? (i % 15) + 2 : (i % 15) + 1}</midi-channel><midi-program>${p.program}</midi-program></midi-instrument></score-part>`);
  });
  L.push('</part-list>');

  score.parts.forEach((part, pi) => {
    L.push(`<part id="P${pi + 1}">`);
    const nM = part.staves[0].measures.length;
    const tiedIn = part.staves.map(() => new Set());
    for (let m = 0; m < nM; m++) {
      L.push(`<measure number="${m + 1}">`);
      if (m === 0) {
        L.push('<attributes><divisions>480</divisions>');
        L.push(`<key><fifths>${staffFifths(score, part)}</fifths></key>`);
        L.push(`<time><beats>${score.timeNum}</beats><beat-type>${score.timeDen}</beat-type></time>`);
        if (part.staves.length > 1) L.push(`<staves>${part.staves.length}</staves>`);
        part.staves.forEach((st, si) => L.push(`<clef number="${si + 1}">${CLEF_XML[st.clef] || CLEF_XML.treble}</clef>`));
        if (part.transpose && part.transpose % 12 !== 0) {
          const oct = Math.trunc(part.transpose / 12), chrom = part.transpose - oct * 12;
          const DIA = { '-1': -1, '-2': -1, '-3': -2, '-4': -2, '-5': -3, '-6': -3, '-7': -4, '-8': -5, '-9': -5, '-10': -6, '-11': -6, 1: 1, 2: 1, 3: 2, 4: 2, 5: 3, 6: 3, 7: 4, 8: 5, 9: 5, 10: 6, 11: 6 };
          L.push(`<transpose><diatonic>${DIA[chrom] || 0}</diatonic><chromatic>${chrom}</chromatic>${oct ? `<octave-change>${oct}</octave-change>` : ''}</transpose>`);
        } else if (part.transpose) {
          L.push(`<transpose><diatonic>0</diatonic><chromatic>0</chromatic><octave-change>${part.transpose / 12}</octave-change></transpose>`);
        }
        L.push('</attributes>');
        if (pi === 0) L.push(`<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${score.tempo}</per-minute></metronome></direction-type><sound tempo="${score.tempo}"/></direction>`);
      }
      part.staves.forEach((st, si) => {
        if (si > 0) L.push(`<backup><duration>${mlen}</duration></backup>`);
        const voice = si * 4 + 1;
        for (const ev of st.measures[m]) {
          const len = evLen(ev);
          if (ev.dyn) L.push(`<direction placement="below"><direction-type><dynamics><${ev.dyn}/></dynamics></direction-type><staff>${si + 1}</staff></direction>`);
          if (ev.harm) L.push(`<direction placement="above"><direction-type><words>${esc(ev.harm)}</words></direction-type><staff>${si + 1}</staff></direction>`);
          if (ev.rest) {
            L.push(`<note><rest${ev.mr ? ' measure="yes"' : ''}/><duration>${len}</duration><voice>${voice}</voice>${ev.mr ? '' : `<type>${DUR_XML[ev.dur]}</type>${'<dot/>'.repeat(ev.dots)}`}<staff>${si + 1}</staff></note>`);
            tiedIn[si].clear();
            continue;
          }
          const nextIn = new Set();
          ev.notes.forEach((p, k) => {
            const key = p.step + p.oct;
            const stop = tiedIn[si].has(key), start = !!ev.tie;
            if (start) nextIn.add(key);
            let n = '<note>' + (k > 0 ? '<chord/>' : '');
            n += `<pitch><step>${p.step}</step>${p.alter ? `<alter>${p.alter}</alter>` : ''}<octave>${p.oct}</octave></pitch>`;
            n += `<duration>${len}</duration>`;
            if (stop) n += '<tie type="stop"/>';
            if (start) n += '<tie type="start"/>';
            n += `<voice>${voice}</voice><type>${DUR_XML[ev.dur]}</type>${'<dot/>'.repeat(ev.dots)}<staff>${si + 1}</staff>`;
            const notations = [];
            if (stop) notations.push('<tied type="stop"/>');
            if (start) notations.push('<tied type="start"/>');
            if (k === 0) {
              const arts = (ev.art || []).filter((a) => ART_XML[a]).map((a) => ART_XML[a]).join('');
              if (arts) notations.push(`<articulations>${arts}</articulations>`);
              if ((ev.art || []).includes('ferm')) notations.push('<fermata type="upright"/>');
            }
            if (notations.length) n += `<notations>${notations.join('')}</notations>`;
            if (k === 0 && ev.lyric) n += `<lyric number="1"><syllabic>single</syllabic><text>${esc(ev.lyric)}</text></lyric>`;
            n += '</note>';
            L.push(n);
          });
          tiedIn[si] = nextIn;
        }
      });
      if (m === nM - 1) L.push('<barline location="right"><bar-style>light-heavy</bar-style></barline>');
      L.push('</measure>');
    }
    L.push('</part>');
  });
  L.push('</score-partwise>');
  return L.join('\n');
}

// ---------- MusicXML: importação ----------
async function unzip(buf, exts = /\.(musicxml|xml)$/i) {
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Arquivo .mxl inválido');
  const count = dv.getUint16(eocd + 10, true);
  let off = dv.getUint32(eocd + 16, true);
  const files = {};
  for (let i = 0; i < count; i++) {
    const method = dv.getUint16(off + 10, true);
    const csize = dv.getUint32(off + 20, true);
    const nlen = dv.getUint16(off + 28, true), elen = dv.getUint16(off + 30, true), clen = dv.getUint16(off + 32, true);
    const lho = dv.getUint32(off + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buf, off + 46, nlen));
    files[name] = { method, csize, lho };
    off += 46 + nlen + elen + clen;
  }
  const read = async (name) => {
    const f = files[name];
    const ln = dv.getUint16(f.lho + 26, true), le = dv.getUint16(f.lho + 28, true);
    const data = new Uint8Array(buf, f.lho + 30 + ln + le, f.csize);
    if (f.method === 0) return new TextDecoder().decode(data);
    const ds = new DecompressionStream('deflate-raw');
    const out = await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer();
    return new TextDecoder().decode(out);
  };
  let root = null;
  if (files['META-INF/container.xml']) {
    const c = await read('META-INF/container.xml');
    const m = c.match(/full-path="([^"]+)"/);
    if (m) root = m[1];
  }
  if (!root) root = Object.keys(files).find((n) => !n.startsWith('META-INF') && exts.test(n));
  if (!root) throw new Error('Nenhuma partitura encontrada no .mxl');
  return read(root);
}

const TYPE_TICKS = { maxima: 7680, long: 3840, breve: 3840, whole: 1920, half: 960, quarter: 480, eighth: 240, '16th': 120, '32nd': 60, '64th': 30, '128th': 30 };
const ART_IN = { staccato: 'stacc', accent: 'acc', tenuto: 'ten', 'strong-accent': 'marc' };
const DYN_LIST = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'sfz', 'fp'];
const SOUND_BY_PROGRAM = (pr) => (pr <= 8 ? 'piano' : pr <= 16 ? 'mallet' : pr <= 24 ? 'organ' : pr <= 40 ? 'pluck' : pr <= 48 ? 'strings' : pr <= 56 ? 'voice' : pr <= 64 ? 'brass' : pr <= 72 ? 'reed' : pr <= 80 ? 'flute' : 'piano');

function clefFromXml(c) {
  const sign = c.querySelector('sign')?.textContent, line = c.querySelector('line')?.textContent, oc = c.querySelector('clef-octave-change')?.textContent;
  if (sign === 'F') return 'bass';
  if (sign === 'C') return line === '4' ? 'tenor' : 'alto';
  if (sign === 'percussion') return 'percussion';
  return oc === '-1' ? 'treble8' : 'treble';
}

export async function fromMusicXML(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Não foi possível ler o MusicXML');
  if (doc.documentElement.nodeName === 'score-timewise') throw new Error('MusicXML "timewise" não é suportado; exporte como "partwise".');
  const q = (el, s) => el.querySelector(s)?.textContent?.trim() || '';
  const title = q(doc, 'work > work-title') || q(doc, 'movement-title') || 'Partitura importada';
  const composer = [...doc.querySelectorAll('identification creator')].find((c) => c.getAttribute('type') === 'composer')?.textContent || '';
  const lyricist = [...doc.querySelectorAll('identification creator')].find((c) => c.getAttribute('type') === 'lyricist')?.textContent || '';
  const firstTime = doc.querySelector('part attributes time');
  const firstKey = doc.querySelector('part attributes key fifths');
  const tempoEl = doc.querySelector('sound[tempo]');
  const score = newScore({
    title, composer, lyricist, parts: [],
    timeNum: firstTime ? +q(firstTime, 'beats') || 4 : 4, timeDen: firstTime ? +q(firstTime, 'beat-type') || 4 : 4,
    keyFifths: firstKey ? Math.max(-7, Math.min(7, +firstKey.textContent)) : 0,
    tempo: tempoEl ? Math.round(+tempoEl.getAttribute('tempo')) : 100,
  });
  if (![1, 2, 4, 8, 16].includes(score.timeDen)) score.timeDen = 4;
  const partInfo = {};
  doc.querySelectorAll('part-list score-part').forEach((sp) => {
    partInfo[sp.getAttribute('id')] = { name: q(sp, 'part-name') || 'Instrumento', abbr: q(sp, 'part-abbreviation'), program: +q(sp, 'midi-program') || 1 };
  });

  for (const partEl of doc.querySelectorAll('score-partwise > part')) {
    const info = partInfo[partEl.getAttribute('id')] || { name: 'Instrumento', program: 1 };
    let divisions = 1, nStaves = 1;
    const clefs = {};
    let transpose = 0;
    const staffMeasures = {}; // staff -> [ [events] ]
    const chosenVoice = {};
    const measures = [...partEl.querySelectorAll(':scope > measure')];
    measures.forEach((mEl, mi) => {
      const cur = {};
      const pendDyn = {}, pendHarm = {};
      for (const ch of mEl.children) {
        if (ch.nodeName === 'attributes') {
          if (ch.querySelector('divisions')) divisions = +q(ch, 'divisions') || 1;
          if (ch.querySelector('staves')) nStaves = +q(ch, 'staves') || 1;
          ch.querySelectorAll('clef').forEach((c) => { const n = +(c.getAttribute('number') || 1); if (!clefs[n]) clefs[n] = clefFromXml(c); });
          if (ch.querySelector('transpose') && mi === 0) transpose = (+q(ch, 'transpose chromatic') || 0) + 12 * (+q(ch, 'transpose octave-change') || 0);
        } else if (ch.nodeName === 'direction') {
          const st = +(q(ch, 'staff') || 1);
          const dyn = ch.querySelector('dynamics > *');
          if (dyn && DYN_LIST.includes(dyn.nodeName)) pendDyn[st] = dyn.nodeName;
          const words = q(ch, 'direction-type > words');
          if (words && words.length < 24 && /^[A-G]/.test(words)) pendHarm[st] = words;
        } else if (ch.nodeName === 'harmony') {
          const root = q(ch, 'root-step'), ra = +q(ch, 'root-alter') || 0, kind = ch.querySelector('kind')?.getAttribute('text') || '';
          if (root) pendHarm[1] = root + (ra === 1 ? '#' : ra === -1 ? 'b' : '') + kind;
        } else if (ch.nodeName === 'note') {
          if (ch.querySelector('grace') || ch.querySelector('cue')) continue;
          const st = +(q(ch, 'staff') || 1);
          const v = q(ch, 'voice') || '1';
          if (!(st in chosenVoice)) chosenVoice[st] = v;
          if (chosenVoice[st] !== v) continue;
          const list = (cur[st] = cur[st] || []);
          const isChord = !!ch.querySelector('chord');
          const pitchEl = ch.querySelector('pitch');
          const p = pitchEl ? { step: q(pitchEl, 'step'), oct: +q(pitchEl, 'octave'), alter: Math.round(+q(pitchEl, 'alter') || 0) } : null;
          if (isChord && list.length && p) { const prev = list[list.length - 1]; if (!prev.rest) { prev.notes.push(p); sortNotes(prev.notes); } continue; }
          const rest = !!ch.querySelector('rest');
          const type = q(ch, 'type');
          const dots = Math.min(2, ch.querySelectorAll('dot').length);
          let dur, ev;
          if (rest && (ch.querySelector('rest').getAttribute('measure') === 'yes' || !type)) {
            const ticks = Math.round((+q(ch, 'duration') || 0) * 480 / divisions);
            ev = { rest: true, mrTicks: ticks, dur: 1920, dots: 0, notes: [] };
          } else {
            dur = TYPE_TICKS[type] || BASES.find((b) => b <= Math.round((+q(ch, 'duration') || 480) * 480 / divisions)) || 480;
            if (dur > 1920) dur = 1920;
            ev = { rest: rest || !p, dur, dots, notes: rest || !p ? [] : [p] };
          }
          if (!ev.rest) {
            if ([...ch.querySelectorAll('tie')].some((t) => t.getAttribute('type') === 'start')) ev.tie = true;
            const arts = [];
            ch.querySelectorAll('articulations > *').forEach((a) => ART_IN[a.nodeName] && arts.push(ART_IN[a.nodeName]));
            if (ch.querySelector('fermata')) arts.push('ferm');
            if (arts.length) ev.art = arts;
            const ly = ch.querySelector('lyric text');
            if (ly) ev.lyric = ly.textContent;
          }
          if (pendDyn[st]) { ev.dyn = pendDyn[st]; delete pendDyn[st]; }
          if (pendHarm[st]) { ev.harm = pendHarm[st]; delete pendHarm[st]; }
          list.push(ev);
        }
      }
      for (let st = 1; st <= nStaves; st++) {
        staffMeasures[st] = staffMeasures[st] || [];
        const evs = (cur[st] || []).flatMap((e) => (e.mrTicks != null ? (e.mrTicks ? [{ rest: true, mr: true, dur: e.mrTicks, notes: [] }] : []) : [e]));
        staffMeasures[st][mi] = evs;
      }
    });
    const lname = info.name.toLowerCase();
    const inst = INSTRUMENTS.find((i) => i.name.toLowerCase() === lname) || INSTRUMENTS.find((i) => lname.startsWith(i.name.toLowerCase().split(' ')[0])) || null;
    const part = makePart(score, inst ? inst.id : 'piano', info.name, info.abbr || (inst ? inst.abbr : info.name.slice(0, 4) + '.'));
    part.program = info.program || part.program;
    part.sound = inst ? inst.sound : SOUND_BY_PROGRAM(part.program);
    part.transpose = transpose;
    part.staves = [];
    for (let st = 1; st <= nStaves; st++) {
      const ms = measures.map((_, mi) => {
        const evs = (staffMeasures[st] && staffMeasures[st][mi]) || [];
        const cleaned = evs.map((e) => (e.mr ? { rest: true, dur: measureLen(score), mr: true, dots: 0, notes: [] } : e));
        if (cleaned.length === 1 && cleaned[0].mr) return [measureRest(score)];
        return fitMeasure(score, cleaned.filter((e) => !e.mr));
      });
      part.staves.push({ clef: clefs[st] || (st === 1 ? 'treble' : 'bass'), measures: ms });
    }
    score.parts.push(part);
  }
  if (!score.parts.length) throw new Error('Nenhum instrumento encontrado');
  // a armadura no MusicXML é a escrita; converte para o tom real usando a 1ª parte
  const written = score.keyFifths;
  const shift = staffFifths({ keyFifths: 0 }, score.parts[0]);
  let concert = written - shift;
  if (concert > 7) concert -= 12;
  if (concert < -7) concert += 12;
  score.keyFifths = concert;
  const n = Math.max(...score.parts.flatMap((p) => p.staves.map((s) => s.measures.length)));
  for (const p of score.parts) for (const s of p.staves) while (s.measures.length < n) s.measures.push([measureRest(score)]);
  score.id = uid();
  return score;
}

export async function importFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.mxl')) return fromMusicXML(await unzip(await file.arrayBuffer()));
  if (name.endsWith('.mscz')) return fromMSCX(await unzip(await file.arrayBuffer(), /\.mscx$/i));
  if (name.endsWith('.mscx')) return fromMSCX(await file.text());
  if (name.endsWith('.mid') || name.endsWith('.midi') || name.endsWith('.kar')) return fromMIDI(await file.arrayBuffer());
  if (name.endsWith('.sib')) throw new Error('Arquivos do Sibelius (.sib) são fechados. No Sibelius use Arquivo → Exportar → MusicXML e abra aqui.');
  if (name.endsWith('.musx') || name.endsWith('.mus')) throw new Error('Arquivos do Finale: use Arquivo → Exportar → MusicXML no Finale e abra aqui.');
  if (name.endsWith('.dorico')) throw new Error('Arquivos do Dorico: use Arquivo → Exportar → MusicXML no Dorico e abra aqui.');
  if (name.endsWith('.pdf') || /\.(png|jpe?g|webp|heic)$/.test(name)) throw new Error('PDF e fotos ainda não são reconhecidos. Use um arquivo MusicXML, MuseScore ou MIDI.');
  const text = await file.text();
  if (name.endsWith('.mvcp') || name.endsWith('.json') || text.trim().startsWith('{')) {
    const s = JSON.parse(text);
    if (!s.parts) throw new Error('Arquivo de projeto inválido');
    return s;
  }
  return fromMusicXML(text);
}

// ---------- MIDI ----------
function vlq(n) {
  const bytes = [n & 0x7f];
  while ((n >>= 7)) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}
const str = (s) => [...s].map((c) => c.charCodeAt(0));
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n) => [(n >> 8) & 255, n & 255];

export function toMIDI(score, timeline) {
  const tracks = [];
  const tempo = Math.round(60000000 / score.tempo);
  const den = Math.log2(score.timeDen);
  tracks.push([0, 0xff, 0x51, 3, (tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255, 0, 0xff, 0x58, 4, score.timeNum, den, 24, 8, 0, 0xff, 0x2f, 0]);
  score.parts.forEach((part, i) => {
    let ch = i % 15; if (ch >= 9) ch++;
    const evs = [];
    timeline.filter((n) => n.part === i).forEach((n) => {
      const v = Math.round(n.vel * 110) + 10;
      evs.push([n.t, 0x90 | ch, n.midi, v]);
      evs.push([n.t + Math.max(1, Math.round(n.len * (n.stacc ? 0.5 : 0.98))), 0x80 | ch, n.midi, 0]);
    });
    evs.sort((a, b) => a[0] - b[0] || (a[1] & 0xf0) - (b[1] & 0xf0));
    const data = [0, 0xff, 0x03, ...vlq(part.name.length), ...str(part.name.replace(/[^\x20-\x7e]/g, '?')), 0, 0xc0 | ch, Math.max(0, part.program - 1)];
    let last = 0;
    for (const e of evs) { data.push(...vlq(e[0] - last), e[1], e[2], e[3]); last = e[0]; }
    data.push(0, 0xff, 0x2f, 0);
    tracks.push(data);
  });
  const out = [...str('MThd'), ...u32(6), ...u16(1), ...u16(tracks.length), ...u16(480)];
  for (const t of tracks) out.push(...str('MTrk'), ...u32(t.length), ...t);
  return new Uint8Array(out);
}
