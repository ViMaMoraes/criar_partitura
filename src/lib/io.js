// Importação/exportação: projeto (.mvcp), MusicXML (.musicxml/.xml/.mxl) e MIDI.
import {
  DUR_XML, evLen, measureLen, measureLenAt, timeAt, newScore, makePart, fitMeasure, measureRest, measureRestAt, sortNotes, uid, BASES, staffFifths,
  staffList, voicesIn, eventsWithTicks, eventCovering, mprops, setMprop, keyAt, track,
} from './model';
import { fromMSCX, fromMIDI } from './import-extra.js';
import { INSTRUMENTS, instById, DRUMS, drumAt, matchInstrument } from './instruments';
import { chordFrets } from './render.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const CLEF_XML = {
  treble: '<sign>G</sign><line>2</line>', treble8: '<sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change>',
  bass: '<sign>F</sign><line>4</line>', alto: '<sign>C</sign><line>3</line>', tenor: '<sign>C</sign><line>4</line>', percussion: '<sign>percussion</sign>',
};
const ART_XML = { stacc: '<staccato/>', acc: '<accent/>', ten: '<tenuto/>', marc: '<strong-accent/>', stacciss: '<staccatissimo/>' };
// Diagrama de acorde: <harmony> com <frame> (cordas e casas)
function diagramXml(name, staff) {
  const m = /^([A-G])([#b♯♭]?)(.*)$/.exec(name.trim());
  if (!m) return '';
  const alter = m[2] === '#' || m[2] === '♯' ? 1 : m[2] ? -1 : 0;
  const suf = m[3] || '';
  const kind = suf === '' ? 'major' : suf === 'm' ? 'minor' : suf === '7' ? 'dominant' : suf === 'm7' ? 'minor-seventh' : suf === 'maj7' ? 'major-seventh' : 'major';
  const frets = chordFrets(name) || [];
  const notes = frets.map((f, i) => (f < 0 ? '' : `<frame-note><string>${6 - i}</string><fret>${f}</fret></frame-note>`)).join('');
  return `<harmony print-frame="yes"><root><root-step>${m[1]}</root-step>${alter ? `<root-alter>${alter}</root-alter>` : ''}</root><kind text="${esc(suf)}">${kind}</kind>${frets.length ? `<frame><frame-strings>6</frame-strings><frame-frets>5</frame-frets>${notes}</frame>` : ''}<staff>${staff}</staff></harmony>`;
}
const figXml = (fig) => `<figured-bass>${String(fig).split(/\s+/).filter(Boolean).map((f) => {
  const m = /^([#b♯♭n]?)(\d*)([#b♯♭+]?)$/.exec(f) || [];
  const acc = (c) => (c === '#' || c === '♯' ? 'sharp' : c === 'b' || c === '♭' ? 'flat' : c === 'n' ? 'natural' : c === '+' ? 'cross' : '');
  return `<figure>${m[1] ? `<prefix>${acc(m[1])}</prefix>` : ''}${m[2] ? `<figure-number>${m[2]}</figure-number>` : ''}${m[3] ? `<suffix>${acc(m[3])}</suffix>` : ''}</figure>`;
}).join('')}</figured-bass>`;
const ORN_XML = { tr: '<trill-mark/>', mord: '<mordent/>', prall: '<inverted-mordent/>', turn: '<turn/>' };
const TECH_XML = { up: '<up-bow/>', down: '<down-bow/>' };
const JUMP_SOUND = { 'D.C.': 'dacapo="yes"', 'D.C. al Fine': 'dacapo="yes"', 'D.C. al Coda': 'dacapo="yes"', 'D.S.': 'dalsegno="segno"', 'D.S. al Fine': 'dalsegno="segno"', 'D.S. al Coda': 'dalsegno="segno"', Fine: 'fine="yes"', 'To Coda': 'tocoda="coda"' };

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

const pitchXml = (p) => `<pitch><step>${p.step}</step>${p.alter ? `<alter>${p.alter}</alter>` : ''}<octave>${p.oct}</octave></pitch>`;
const r = (x) => Math.round(x);

// ---------- MusicXML: exportação ----------
export function toMusicXML(score) {
  const nM = score.parts[0].staves[0].measures.length;
  const pickup = !!(score.mp && score.mp[0] && score.mp[0].len);
  const L = [];
  L.push('<?xml version="1.0" encoding="UTF-8" standalone="no"?>');
  L.push('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">');
  L.push('<score-partwise version="4.0">');
  L.push(`<work><work-title>${esc(score.title)}</work-title></work>`);
  if (score.subtitle) L.push(`<movement-title>${esc(score.subtitle)}</movement-title>`);
  L.push('<identification>');
  if (score.composer) L.push(`<creator type="composer">${esc(score.composer)}</creator>`);
  if (score.lyricist) L.push(`<creator type="lyricist">${esc(score.lyricist)}</creator>`);
  L.push(`<encoding><software>MVCriaPartitura</software><encoding-date>${new Date().toISOString().slice(0, 10)}</encoding-date></encoding></identification>`);
  L.push('<part-list>');
  score.parts.forEach((p, i) => {
    const id = 'P' + (i + 1);
    L.push(`<score-part id="${id}"><part-name>${esc(p.name)}</part-name><part-abbreviation>${esc(p.abbr)}</part-abbreviation>`);
    if (p.inst === 'drumset') {
      // bateria: um "instrumento" por peça, com o som de percussão do General MIDI
      L.push(DRUMS.map((d) => `<score-instrument id="${id}-I${d.gm}"><instrument-name>${esc(d.name)}</instrument-name></score-instrument>`).join(''));
      L.push(DRUMS.map((d) => `<midi-instrument id="${id}-I${d.gm}"><midi-channel>10</midi-channel><midi-unpitched>${d.gm + 1}</midi-unpitched></midi-instrument>`).join('') + '</score-part>');
      return;
    }
    L.push(`<score-instrument id="${id}-I1"><instrument-name>${esc(p.name)}</instrument-name></score-instrument>`);
    L.push(`<midi-instrument id="${id}-I1"><midi-channel>${(i % 15) + 1 >= 10 ? (i % 15) + 2 : (i % 15) + 1}</midi-channel><midi-program>${p.program}</midi-program></midi-instrument></score-part>`);
  });
  L.push('</part-list>');

  // pontas das linhas (ligaduras de expressão, crescendos, 8va, pedal) já resolvidas para o evento certo
  const list = staffList(score);
  const marks = {}; // `${g}:${v}:${m}:${t}` -> [{sp, end:'start'|'stop', num}]
  const slurNum = {};
  (score.spanners || []).forEach((sp, i) => {
    const st = list[sp.g] && list[sp.g].staff;
    if (!st) return;
    const tr = track(st, sp.v || 0);
    const a = eventCovering(tr.measures[sp.a.m], sp.a.t), b = eventCovering(tr.measures[sp.b.m], sp.b.t);
    if (!a || !b) return;
    const num = sp.type === 'slur' ? (slurNum[sp.g] = ((slurNum[sp.g] || 0) % 6) + 1) : (i % 6) + 1;
    const add = (m, t, end) => { const k = `${sp.g}:${sp.v || 0}:${m}:${r(t)}`; (marks[k] = marks[k] || []).push({ sp, end, num }); };
    add(sp.a.m, a.t, 'start');
    add(sp.b.m, b.t, 'stop');
  });
  const voltaRuns = []; // [{lab, from, to}]
  for (let m = 0; m < nM; m++) {
    const lab = mprops(score, m).volta;
    const last = voltaRuns[voltaRuns.length - 1];
    if (lab && last && last.lab === lab && last.to === m - 1 && !mprops(score, m).voltaNew) last.to = m;
    else if (lab) voltaRuns.push({ lab, from: m, to: m });
  }

  let gBase = 0;
  score.parts.forEach((part, pi) => {
    L.push(`<part id="P${pi + 1}">`);
    const tiedIn = {};
    for (let m = 0; m < nM; m++) {
      const p = mprops(score, m);
      const mlen = measureLenAt(score, m);
      L.push(pickup && m === 0 ? '<measure number="0" implicit="yes">' : `<measure number="${pickup ? m : m + 1}">`);
      if (p.brk && m > 0) L.push('<print new-system="yes"/>');
      // barra esquerda: início de repetição / casa
      const vr = voltaRuns.find((x) => x.from === m);
      if (p.repStart || vr) {
        L.push(`<barline location="left">${p.repStart ? '<bar-style>heavy-light</bar-style>' : ''}${vr ? `<ending number="${esc(vr.lab.replace(/\.$/, ''))}" type="start">${esc(vr.lab)}</ending>` : ''}${p.repStart ? '<repeat direction="forward"/>' : ''}</barline>`);
      }
      // atributos
      const keyChanged = m > 0 && p.key != null;
      const clefChanges = part.staves.map((st, si) => (m > 0 && st.clefCh && st.clefCh[m] ? `<clef number="${si + 1}">${CLEF_XML[st.clefCh[m]] || CLEF_XML.treble}</clef>` : '')).join('');
      const timeChanged = m > 0 && !!p.time;
      if (m === 0 || keyChanged || clefChanges || timeChanged) {
        L.push('<attributes>');
        if (m === 0) L.push('<divisions>480</divisions>');
        if (m === 0 || keyChanged) L.push(`<key><fifths>${staffFifths(score, part, m)}</fifths></key>`);
        if (timeChanged) L.push(`<time><beats>${p.time[0]}</beats><beat-type>${p.time[1]}</beat-type></time>`);
        if (m === 0) {
          L.push(`<time><beats>${score.timeNum}</beats><beat-type>${score.timeDen}</beat-type></time>`);
          if (part.staves.length > 1) L.push(`<staves>${part.staves.length}</staves>`);
          part.staves.forEach((st, si) => L.push(`<clef number="${si + 1}">${CLEF_XML[st.clef] || CLEF_XML.treble}</clef>`));
          if (part.transpose) {
            const oct = Math.trunc(part.transpose / 12), chrom = part.transpose - oct * 12;
            const DIA = { '-1': -1, '-2': -1, '-3': -2, '-4': -2, '-5': -3, '-6': -3, '-7': -4, '-8': -5, '-9': -5, '-10': -6, '-11': -6, 0: 0, 1: 1, 2: 1, 3: 2, 4: 2, 5: 3, 6: 3, 7: 4, 8: 5, 9: 5, 10: 6, 11: 6 };
            L.push(`<transpose><diatonic>${DIA[chrom]}</diatonic><chromatic>${chrom}</chromatic>${oct ? `<octave-change>${oct}</octave-change>` : ''}</transpose>`);
          }
        } else L.push(clefChanges);
        L.push('</attributes>');
      }
      // indicações gerais (só na 1ª parte, como faz o MuseScore)
      if (pi === 0) {
        if (p.reh) L.push(`<direction placement="above"><direction-type><rehearsal>${esc(p.reh)}</rehearsal></direction-type></direction>`);
        if (p.marker === 'segno') L.push('<direction placement="above"><direction-type><segno/></direction-type><sound segno="segno"/></direction>');
        if (p.marker === 'coda') L.push('<direction placement="above"><direction-type><coda/></direction-type><sound coda="coda"/></direction>');
        const bpm = p.bpm || (m === 0 ? score.tempo : null);
        if (p.tempoText || bpm) {
          L.push(`<direction placement="above">${p.tempoText ? `<direction-type><words font-weight="bold">${esc(p.tempoText)}</words></direction-type>` : ''}${bpm ? `<direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type><sound tempo="${bpm}"/>` : ''}</direction>`);
        }
      }
      part.staves.forEach((st, si) => {
        const g = gBase + si;
        const vs = voicesIn(st, m);
        vs.forEach((v, vi) => {
          if (si > 0 || vi > 0) L.push(`<backup><duration>${mlen}</duration></backup>`);
          const voice = si * 4 + v + 1;
          const tr = v ? st.voices[v] : st.measures;
          const tk = `${si}:${v}`;
          tiedIn[tk] = tiedIn[tk] || new Set();
          const evs = eventsWithTicks(tr[m]);
          const tupPos = {};
          evs.forEach((x) => { if (x.ev.tup) { const id = x.ev.tup.id; tupPos[id] = tupPos[id] || []; tupPos[id].push(x.i); } });
          for (const { ev, t, len, i } of evs) {
            const mk = marks[`${g}:${v}:${m}:${r(t)}`] || [];
            if (ev.dyn) L.push(`<direction placement="below"><direction-type><dynamics><${ev.dyn}/></dynamics></direction-type><voice>${voice}</voice><staff>${si + 1}</staff></direction>`);
            if (ev.harm) L.push(`<direction placement="above"><direction-type><words>${esc(ev.harm)}</words></direction-type><voice>${voice}</voice><staff>${si + 1}</staff></direction>`);
            if (ev.diagram) L.push(diagramXml(ev.diagram, si + 1));
            if (ev.text) L.push(`<direction placement="above"><direction-type><words font-style="italic">${esc(ev.text)}</words></direction-type><voice>${voice}</voice><staff>${si + 1}</staff></direction>`);
            if (ev.instCh) L.push(`<direction placement="above"><direction-type><words font-weight="bold">${esc(instById(ev.instCh).name)}</words></direction-type><voice>${voice}</voice><staff>${si + 1}</staff></direction>`);
            if (ev.fig && !ev.rest) L.push(figXml(ev.fig));
            for (const x of mk) {
              const { type } = x.sp;
              let dt = '';
              if (type === 'cresc' || type === 'dim') dt = x.end === 'start' ? `<wedge type="${type === 'cresc' ? 'crescendo' : 'diminuendo'}" number="${x.num}"/>` : '';
              if (type === '8va' || type === '8vb') dt = x.end === 'start' ? `<octave-shift type="${type === '8va' ? 'down' : 'up'}" size="8" number="${x.num}"/>` : '';
              if (type === 'ped') dt = x.end === 'start' ? '<pedal type="start" line="yes"/>' : '';
              if (dt) L.push(`<direction placement="${type === '8va' ? 'above' : 'below'}"><direction-type>${dt}</direction-type><voice>${voice}</voice><staff>${si + 1}</staff></direction>`);
            }
            const dur = r(len);
            if (ev.rest) {
              let n = `<note><rest${ev.mr ? ' measure="yes"' : ''}/><duration>${dur}</duration><voice>${voice}</voice>`;
              if (!ev.mr) n += `<type>${DUR_XML[ev.dur]}</type>${'<dot/>'.repeat(ev.dots)}`;
              if (ev.tup) n += `<time-modification><actual-notes>${ev.tup.n}</actual-notes><normal-notes>${ev.tup.of}</normal-notes></time-modification>`;
              n += `<staff>${si + 1}</staff>`;
              const tn = [];
              if (ev.tup) { const ps = tupPos[ev.tup.id]; if (ps[0] === i) tn.push('<tuplet type="start" bracket="yes"/>'); if (ps[ps.length - 1] === i) tn.push('<tuplet type="stop"/>'); }
              if (tn.length) n += `<notations>${tn.join('')}</notations>`;
              L.push(n + '</note>');
              tiedIn[tk].clear();
            } else {
              // notas de enfeite antes da nota
              (ev.grace || []).forEach((gr) => gr.notes.forEach((q, k) => {
                L.push(`<note><grace${gr.slash !== false ? ' slash="yes"' : ''}/>${k > 0 ? '<chord/>' : ''}${pitchXml(q)}<voice>${voice}</voice><type>eighth</type><staff>${si + 1}</staff></note>`);
              }));
              const nextIn = new Set();
              ev.notes.forEach((q, k) => {
                const key = q.step + q.oct;
                const stop = tiedIn[tk].has(key), start = !!ev.tie;
                if (start) nextIn.add(key);
                const drum = part.inst === 'drumset' ? drumAt(q.step, q.oct) : null;
                const pxml = part.inst === 'drumset' ? `<unpitched><display-step>${q.step}</display-step><display-octave>${q.oct}</display-octave></unpitched>` : pitchXml(q);
                let n = '<note>' + (k > 0 ? '<chord/>' : '') + pxml + `<duration>${dur}</duration>`;
                if (stop) n += '<tie type="stop"/>';
                if (start) n += '<tie type="start"/>';
                if (drum) n += `<instrument id="P${pi + 1}-I${drum.gm}"/>`;
                n += `<voice>${voice}</voice><type>${DUR_XML[ev.dur]}</type>${'<dot/>'.repeat(ev.dots)}`;
                if (ev.tup) n += `<time-modification><actual-notes>${ev.tup.n}</actual-notes><normal-notes>${ev.tup.of}</normal-notes></time-modification>`;
                if (ev.stem) n += `<stem>${ev.stem > 0 ? 'up' : 'down'}</stem>`;
                if (drum && drum.x) n += '<notehead>x</notehead>';
                n += `<staff>${si + 1}</staff>`;
                const no = [];
                if (stop) no.push('<tied type="stop"/>');
                if (start) no.push('<tied type="start"/>');
                if (k === 0) {
                  const arts = (ev.art || []).filter((a) => ART_XML[a]).map((a) => ART_XML[a]).join('') + (ev.breath === 'comma' ? '<breath-mark/>' : ev.breath === 'caesura' ? '<caesura/>' : '');
                  if (arts) no.push(`<articulations>${arts}</articulations>`);
                  const orn = (ev.art || []).filter((a) => ORN_XML[a]).map((a) => ORN_XML[a]).join('') + (ev.trem ? `<tremolo type="single">${ev.trem}</tremolo>` : '');
                  if (orn) no.push(`<ornaments>${orn}</ornaments>`);
                  const tech = (ev.art || []).filter((a) => TECH_XML[a]).map((a) => TECH_XML[a]).join('') + (ev.fing ? `<fingering>${esc(ev.fing)}</fingering>` : '');
                  if (tech) no.push(`<technical>${tech}</technical>`);
                  if ((ev.art || []).includes('ferm')) no.push('<fermata type="upright"/>');
                  if (ev.tup) { const ps = tupPos[ev.tup.id]; if (ps[0] === i) no.push('<tuplet type="start" bracket="yes"/>'); if (ps[ps.length - 1] === i) no.push('<tuplet type="stop"/>'); }
                  for (const x of mk) if (x.sp.type === 'slur') no.push(`<slur type="${x.end}" number="${x.num}"/>`);
                  for (const x of mk) if (x.sp.type === 'gliss') no.push(`<glissando type="${x.end}" line-type="solid" number="${x.num}">${x.end === 'start' ? 'gliss.' : ''}</glissando>`);
                }
                if (ev.arp) no.push('<arpeggiate/>');
                if (no.length) n += `<notations>${no.join('')}</notations>`;
                if (k === 0) {
                  [ev.lyric || '', ...(ev.lyrics || []).slice(1)].forEach((ly, vn) => {
                    if (!ly) return;
                    const hy = ly.endsWith('-');
                    n += `<lyric number="${vn + 1}"><syllabic>${hy ? 'begin' : 'single'}</syllabic><text>${esc(hy ? ly.slice(0, -1) : ly)}</text></lyric>`;
                  });
                }
                L.push(n + '</note>');
              });
              tiedIn[tk] = nextIn;
            }
            // fins de linhas que terminam nesta nota
            for (const x of mk) {
              if (x.end !== 'stop') continue;
              const { type } = x.sp;
              let dt = '';
              if (type === 'cresc' || type === 'dim') dt = `<wedge type="stop" number="${x.num}"/>`;
              if (type === '8va' || type === '8vb') dt = `<octave-shift type="stop" size="8" number="${x.num}"/>`;
              if (type === 'ped') dt = '<pedal type="stop" line="yes"/>';
              if (dt) L.push(`<direction placement="below"><direction-type>${dt}</direction-type><voice>${voice}</voice><staff>${si + 1}</staff></direction>`);
            }
          }
        });
      });
      if (pi === 0 && p.jump) L.push(`<direction placement="above"><direction-type><words>${esc(p.jump)}</words></direction-type><sound ${JUMP_SOUND[p.jump] || ''}/></direction>`);
      // barra direita
      const ve = voltaRuns.find((x) => x.to === m);
      const style = m === nM - 1 || p.bar === 'final' ? 'light-heavy' : p.bar === 'double' ? 'light-light' : p.repEnd ? 'light-heavy' : null;
      if (style || p.repEnd || ve) {
        const endType = ve ? (mprops(score, m).repEnd ? 'stop' : 'discontinue') : null;
        L.push(`<barline location="right">${style ? `<bar-style>${style}</bar-style>` : ''}${ve ? `<ending number="${esc(ve.lab.replace(/\.$/, ''))}" type="${endType}"/>` : ''}${p.repEnd ? `<repeat direction="backward"${p.repTimes && p.repTimes !== 2 ? ` times="${p.repTimes}"` : ''}/>` : ''}</barline>`);
      }
      L.push('</measure>');
    }
    L.push('</part>');
    gBase += part.staves.length;
  });
  L.push('</score-partwise>');
  return L.join('\n');
}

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
const ART_IN = { staccato: 'stacc', accent: 'acc', tenuto: 'ten', 'strong-accent': 'marc', staccatissimo: 'stacciss', spiccato: 'stacciss' };
const ORN_IN = { 'trill-mark': 'tr', mordent: 'mord', 'inverted-mordent': 'prall', turn: 'turn' };
const DYN_LIST = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'sfz', 'fp'];
const JUMP_WORDS = ['D.C. al Fine', 'D.C. al Coda', 'D.S. al Fine', 'D.S. al Coda', 'D.C.', 'D.S.', 'To Coda', 'Fine'];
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
  const creators = [...doc.querySelectorAll('identification creator')];
  const firstTime = doc.querySelector('part attributes time');
  const firstKey = doc.querySelector('part attributes key fifths');
  const tempoEl = doc.querySelector('sound[tempo]');
  const score = newScore({
    title, subtitle: q(doc, 'work > work-title') && q(doc, 'movement-title') ? q(doc, 'movement-title') : '',
    composer: creators.find((c) => c.getAttribute('type') === 'composer')?.textContent || '',
    lyricist: creators.find((c) => c.getAttribute('type') === 'lyricist')?.textContent || '',
    parts: [],
    timeNum: firstTime ? +q(firstTime, 'beats') || 4 : 4, timeDen: firstTime ? +q(firstTime, 'beat-type') || 4 : 4,
    keyFifths: firstKey ? Math.max(-7, Math.min(7, +firstKey.textContent)) : 0,
    tempo: tempoEl ? Math.round(+tempoEl.getAttribute('tempo')) : 100,
  });
  if (![1, 2, 4, 8, 16].includes(score.timeDen)) score.timeDen = 4;
  const mlen = measureLen(score);
  const partInfo = {};
  doc.querySelectorAll('part-list score-part').forEach((sp) => {
    partInfo[sp.getAttribute('id')] = { name: q(sp, 'part-name') || q(sp, 'instrument-name') || 'Instrumento', abbr: q(sp, 'part-abbreviation'), program: +q(sp, 'midi-program') || 0, sound: q(sp, 'instrument-sound') || '', iname: q(sp, 'instrument-name') || '' };
  });
  const partEls = [...doc.querySelectorAll('score-partwise > part')];
  const nMall = Math.max(1, ...partEls.map((p) => p.querySelectorAll(':scope > measure').length));
  const writtenKeys = {}; // m -> armadura escrita da 1ª parte
  let firstPartTranspose = 0;
  let gBase = 0;

  partEls.forEach((partEl, pIndex) => {
    const info = partInfo[partEl.getAttribute('id')] || { name: 'Instrumento', program: 1 };
    let divisions = 1, nStaves = 1, transpose = 0;
    const clefs = {}, clefCh = {};
    const data = {}; // staff -> v -> [measures]
    const voiceMap = {}; // staff -> { xmlVoice: v }
    const open = {}; // linhas abertas
    const measures = [...partEl.querySelectorAll(':scope > measure')];
    const tabStaves = new Set();
    let hasUnpitched = false;
    let voltaLab = null;
    measures.forEach((mEl, mi) => {
      const cur = {}; // staff -> v -> events
      const pend = {}; // `${st}` -> {dyn, harm, text, grace:[]}
      const pendStarts = []; // linhas que começam na próxima nota de uma pauta
      let pos = 0, maxPos = 0, lastStart = {}; // tempo atual (em divisões); último início por pauta
      const P = (st) => (pend[st] = pend[st] || {});
      const tick = (d) => Math.round((d * 480) / divisions);
      const vOf = (st, xv) => {
        const vm = (voiceMap[st] = voiceMap[st] || {});
        if (!(xv in vm)) { const used = Object.values(vm); if (used.length >= 4) return -1; vm[xv] = used.length; }
        return vm[xv];
      };
      const tupState = {};
      for (const ch of mEl.children) {
        const n = ch.nodeName;
        if (n === 'attributes') {
          if (ch.querySelector('divisions')) divisions = +q(ch, 'divisions') || 1;
          if (ch.querySelector('staves')) nStaves = +q(ch, 'staves') || 1;
          ch.querySelectorAll('clef').forEach((c) => {
            if ((c.querySelector('sign')?.textContent || '').toUpperCase() === 'TAB') tabStaves.add(+(c.getAttribute('number') || 1));
            const k = +(c.getAttribute('number') || 1);
            if (!clefs[k]) clefs[k] = clefFromXml(c);
            else if (mi > 0) (clefCh[k] = clefCh[k] || {})[mi] = clefFromXml(c);
          });
          if (ch.querySelector('transpose') && mi === 0) transpose = (+q(ch, 'transpose chromatic') || 0) + 12 * (+q(ch, 'transpose octave-change') || 0);
          if (pIndex === 0 && ch.querySelector('key fifths')) writtenKeys[mi] = +q(ch, 'key fifths');
          if (pIndex === 0 && mi > 0 && ch.querySelector('time beats')) {
            const tb = +q(ch, 'time beats'), tt = +q(ch, 'time beat-type');
            const prev = timeAt(score, mi - 1);
            if (tb && [1, 2, 4, 8, 16].includes(tt) && (tb !== prev[0] || tt !== prev[1])) setMprop(score, mi, 'time', [tb, tt]);
          }
        } else if (n === 'backup') pos -= +q(ch, 'duration') || 0;
        else if (n === 'forward') { pos += +q(ch, 'duration') || 0; maxPos = Math.max(maxPos, pos); }
        else if (n === 'barline') {
          if (ch.querySelector('repeat[direction="forward"]')) setMprop(score, mi, 'repStart', true);
          const bw = ch.querySelector('repeat[direction="backward"]');
          if (bw) { setMprop(score, mi, 'repEnd', true); if (bw.getAttribute('times') && +bw.getAttribute('times') !== 2) setMprop(score, mi, 'repTimes', +bw.getAttribute('times')); }
          const end = ch.querySelector('ending');
          if (end && pIndex === 0) {
            const type = end.getAttribute('type');
            if (type === 'start') { voltaLab = (end.getAttribute('number') || '1').replace(/\s/g, '').split(',').join('.') + '.'; setMprop(score, mi, 'voltaNew', true); }
            if (voltaLab) setMprop(score, mi, 'volta', voltaLab);
            if (type === 'stop' || type === 'discontinue') voltaLab = null;
          }
          const bs = q(ch, 'bar-style');
          if (ch.getAttribute('location') !== 'left' && !bw && mi < measures.length - 1) {
            if (bs === 'light-light') setMprop(score, mi, 'bar', 'double');
            if (bs === 'light-heavy') setMprop(score, mi, 'bar', 'final');
          }
        } else if (n === 'direction') {
          const st = +(q(ch, 'staff') || 1);
          for (const dt of ch.querySelectorAll('direction-type > *')) {
            const k = dt.nodeName;
            if (k === 'dynamics') { const d = dt.firstElementChild?.nodeName; if (DYN_LIST.includes(d)) P(st).dyn = d; }
            else if (k === 'rehearsal' && pIndex === 0) setMprop(score, mi, 'reh', dt.textContent.trim());
            else if (k === 'segno' && pIndex === 0) setMprop(score, mi, 'marker', 'segno');
            else if (k === 'coda' && pIndex === 0) setMprop(score, mi, 'marker', 'coda');
            else if (k === 'words') {
              const w = dt.textContent.trim();
              if (!w) continue;
              const jump = JUMP_WORDS.find((j) => w.toLowerCase().replace(/\s+/g, ' ') === j.toLowerCase());
              if (jump) { if (pIndex === 0) setMprop(score, mi, 'jump', jump); }
              else if (ch.querySelector('metronome') || ch.querySelector('sound[tempo]') || dt.getAttribute('font-weight') === 'bold' && /^(grave|largo|lento|adagio|andante|moderato|allegr|vivace|presto|a tempo|rit|accel)/i.test(w)) { if (pIndex === 0) setMprop(score, mi, 'tempoText', w); }
              else if (w.length < 24 && /^[A-G][#b♯♭]?(m|maj|dim|aug|sus|add|°|ø|\d|\/|$)/.test(w)) P(st).harm = w;
              else if (INSTRUMENTS.some((i) => i.name === w)) P(st).instCh = INSTRUMENTS.find((i) => i.name === w).id;
              else P(st).text = P(st).text ? P(st).text + ' ' + w : w;
            } else if (k === 'wedge') {
              const type = dt.getAttribute('type'), num = dt.getAttribute('number') || '1';
              if (type === 'crescendo' || type === 'diminuendo') pendStarts.push({ key: 'w' + num, type: type === 'crescendo' ? 'cresc' : 'dim', st });
              else if (type === 'stop') closeLine('w' + num, st, mi, pos);
            } else if (k === 'octave-shift') {
              const type = dt.getAttribute('type'), num = dt.getAttribute('number') || '1';
              if (type === 'down' || type === 'up') pendStarts.push({ key: 'o' + num, type: type === 'down' ? '8va' : '8vb', st });
              else if (type === 'stop') closeLine('o' + num, st, mi, pos);
            } else if (k === 'pedal') {
              const type = dt.getAttribute('type');
              if (type === 'start') pendStarts.push({ key: 'ped', type: 'ped', st });
              else if (type === 'stop') closeLine('ped', st, mi, pos);
            }
          }
          const snd = ch.querySelector('sound[tempo]');
          if (snd && pIndex === 0 && mi > 0) setMprop(score, mi, 'bpm', Math.round(+snd.getAttribute('tempo')));
        } else if (n === 'figured-bass') {
          const acc = (x) => ({ sharp: '#', flat: 'b', natural: 'n', cross: '+' }[x] || '');
          const figs = [...ch.querySelectorAll('figure')].map((f) => acc(q(f, 'prefix')) + q(f, 'figure-number') + acc(q(f, 'suffix'))).filter(Boolean);
          if (figs.length) P(1).fig = figs.join(' ');
        } else if (n === 'harmony') {
          const root = q(ch, 'root-step'), ra = +q(ch, 'root-alter') || 0;
          const kind = ch.querySelector('kind'), kt = kind ? (kind.getAttribute('text') ?? '') : '';
          const kmap = { major: '', minor: 'm', dominant: '7', 'major-seventh': 'maj7', 'minor-seventh': 'm7', diminished: 'dim', augmented: 'aug', 'half-diminished': 'm7b5', 'suspended-fourth': 'sus4' };
          const bass = q(ch, 'bass-step');
          const hName = root ? root + (ra === 1 ? '#' : ra === -1 ? 'b' : '') + (kt || kmap[kind?.textContent] || '') + (bass ? '/' + bass : '') : '';
          if (hName && ch.querySelector('frame')) P(+(q(ch, 'staff') || 1)).diagram = hName;
          else if (hName) P(+(q(ch, 'staff') || 1)).harm = hName;
        } else if (n === 'note') {
          if (ch.querySelector('cue')) continue;
          const st = +(q(ch, 'staff') || 1);
          const isChord = !!ch.querySelector('chord');
          if (tabStaves.has(st)) continue; // pauta de tablatura: o app gera a sua a partir da pauta normal
          const unp = ch.querySelector('unpitched');
          if (unp) hasUnpitched = true;
          const pitchEl = ch.querySelector('pitch') || (unp ? { querySelector: (x) => unp.querySelector(x === 'step' ? 'display-step' : x === 'octave' ? 'display-octave' : x) } : null);
          const p = pitchEl ? { step: q(pitchEl, 'step'), oct: +q(pitchEl, 'octave'), alter: Math.round(+q(pitchEl, 'alter') || 0) } : null;
          if (ch.querySelector('grace')) {
            if (!p) continue;
            const gl = (P(st).grace = P(st).grace || []);
            if (isChord && gl.length) gl[gl.length - 1].notes.push(p);
            else gl.push({ notes: [p], slash: ch.querySelector('grace').getAttribute('slash') === 'yes' });
            continue;
          }
          const v = vOf(st, q(ch, 'voice') || '1');
          const d = +q(ch, 'duration') || 0;
          if (isChord) {
            if (v < 0 || !p) continue;
            const list = cur[st] && cur[st][v];
            const prev = list && list[list.length - 1];
            if (prev && !prev.rest) { prev.notes.push(p); sortNotes(prev.notes); if ([...ch.querySelectorAll('tie')].some((t) => t.getAttribute('type') === 'start')) prev.tie = true; }
            continue;
          }
          const startPos = pos;
          pos += d;
          maxPos = Math.max(maxPos, pos);
          if (v < 0) continue;
          const list = ((cur[st] = cur[st] || {})[v] = cur[st][v] || []);
          // preenche buracos (voz que começa no meio do compasso)
          const filled = list.reduce((a, e) => a + (e.mrTicks != null ? e.mrTicks : evLen(e)), 0);
          const startTick = tick(startPos);
          if (startTick > filled + 1 && !list.some((e) => e.mrTicks != null)) list.push(...decomposeRests(startTick - filled));
          const rest = !!ch.querySelector('rest');
          const type = q(ch, 'type');
          const dots = Math.min(2, ch.querySelectorAll('dot').length);
          let ev;
          if (rest && (ch.querySelector('rest').getAttribute('measure') === 'yes' || !type)) {
            ev = { rest: true, mrTicks: tick(d), dur: 1920, dots: 0, notes: [] };
          } else {
            let dur = TYPE_TICKS[type] || BASES.find((b) => b <= tick(d)) || 480;
            if (dur > 1920) dur = 1920;
            ev = { rest: rest || !p, dur, dots, notes: rest || !p ? [] : [p] };
            const tm = ch.querySelector('time-modification');
            if (tm) {
              const an = +q(tm, 'actual-notes'), nn = +q(tm, 'normal-notes');
              const key = st + ':' + v;
              let ts = tupState[key];
              const startTag = [...ch.querySelectorAll('notations tuplet')].some((t) => t.getAttribute('type') === 'start');
              if (!ts || ts.done || startTag || ts.n !== an || ts.of !== nn) ts = tupState[key] = { n: an, of: nn, id: uid(), units: 0 };
              ev.tup = { n: an, of: nn, id: ts.id };
              ts.units += (ev.dur * (dots === 1 ? 1.5 : dots === 2 ? 1.75 : 1));
              if ([...ch.querySelectorAll('notations tuplet')].some((t) => t.getAttribute('type') === 'stop') || ts.units >= (ev.dur * an) - 0.01) ts.done = true;
            }
          }
          if (!ev.rest) {
            if ([...ch.querySelectorAll('tie')].some((t) => t.getAttribute('type') === 'start')) ev.tie = true;
            const arts = [];
            ch.querySelectorAll('articulations > *').forEach((a) => ART_IN[a.nodeName] && arts.push(ART_IN[a.nodeName]));
            if (ch.querySelector('articulations > breath-mark')) ev.breath = 'comma';
            if (ch.querySelector('articulations > caesura')) ev.breath = 'caesura';
            ch.querySelectorAll('ornaments > *').forEach((a) => { if (ORN_IN[a.nodeName]) arts.push(ORN_IN[a.nodeName]); if (a.nodeName === 'tremolo' && a.getAttribute('type') !== 'start' && a.getAttribute('type') !== 'stop') ev.trem = Math.max(1, Math.min(3, +a.textContent || 1)); });
            ch.querySelectorAll('technical > *').forEach((a) => { if (a.nodeName === 'up-bow') arts.push('up'); if (a.nodeName === 'down-bow') arts.push('down'); if (a.nodeName === 'fingering') ev.fing = a.textContent.trim(); });
            if (ch.querySelector('fermata')) arts.push('ferm');
            if (ch.querySelector('arpeggiate')) ev.arp = true;
            if (arts.length) ev.art = arts;
            ch.querySelectorAll('lyric').forEach((ly, i) => {
              const vn = Math.max(0, (+(ly.getAttribute('number') || i + 1) || 1) - 1);
              const syl = q(ly, 'syllabic');
              const txt = q(ly, 'text') + (syl === 'begin' || syl === 'middle' ? '-' : '');
              if (vn === 0) ev.lyric = txt;
              else if (vn < 6) { ev.lyrics = ev.lyrics || ['']; ev.lyrics[vn] = txt; }
            });
            const stemEl = q(ch, 'stem');
            if (stemEl === 'up' || stemEl === 'down') ev.stem = stemEl === 'up' ? 1 : -1;
            ch.querySelectorAll('notations glissando, notations slide').forEach((s) => {
              const num = 'g' + (s.getAttribute('number') || '1');
              if (s.getAttribute('type') === 'start') open[num + ':' + st] = { type: 'gliss', g: gBase + st - 1, v, a: { m: mi, t: filledAt(list) } };
              else if (s.getAttribute('type') === 'stop') { const o = open[num + ':' + st]; if (o) { score.spanners.push({ id: uid(), ...o, b: { m: mi, t: filledAt(list) } }); delete open[num + ':' + st]; } }
            });
            ch.querySelectorAll('notations slur').forEach((s) => {
              const num = 's' + (s.getAttribute('number') || '1');
              if (s.getAttribute('type') === 'start') open[num + ':' + st] = { type: 'slur', g: gBase + st - 1, v, a: { m: mi, t: filledAt(list) } };
              else if (s.getAttribute('type') === 'stop') {
                const o = open[num + ':' + st];
                if (o) { score.spanners.push({ id: uid(), ...o, b: { m: mi, t: filledAt(list) } }); delete open[num + ':' + st]; }
              }
            });
          }
          const pp = P(st);
          if (pp.dyn) { ev.dyn = pp.dyn; delete pp.dyn; }
          if (pp.harm) { ev.harm = pp.harm; delete pp.harm; }
          if (pp.text) { ev.text = pp.text; delete pp.text; }
          if (pp.fig && !ev.rest) { ev.fig = pp.fig; delete pp.fig; }
          if (pp.instCh) { ev.instCh = pp.instCh; delete pp.instCh; }
          if (pp.diagram) { ev.diagram = pp.diagram; delete pp.diagram; }
          if (pp.grace && !ev.rest) { ev.grace = pp.grace; delete pp.grace; }
          for (let i = pendStarts.length - 1; i >= 0; i--) {
            if (pendStarts[i].st !== st) continue;
            const ps = pendStarts.splice(i, 1)[0];
            open[ps.key + ':' + st] = { type: ps.type, g: gBase + st - 1, v, a: { m: mi, t: filledAt(list) } };
          }
          lastStart[st] = { m: mi, t: filledAt(list) };
          list.push(ev);
        }
      }
      // anacruse: o primeiro compasso tem menos tempo que a fórmula de compasso
      if (pIndex === 0 && mi === 0) {
        const actual = tick(maxPos), nominal = measureLenAt(score, 0);
        if ((mEl.getAttribute('implicit') === 'yes' || actual < nominal - 1) && actual > 0 && actual < nominal - 1) setMprop(score, 0, 'len', actual);
      }
      for (let st = 1; st <= nStaves; st++) {
        const sv = cur[st] || {};
        for (const v of [0, 1, 2, 3]) {
          ((data[st] = data[st] || {})[v] = data[st][v] || [])[mi] = (sv[v] || []);
        }
      }
      function closeLine(key, st, m, posNow) {
        const o = open[key + ':' + st];
        if (!o) return;
        const t = Math.max(0, tick(posNow) - 1);
        score.spanners.push({ id: uid(), ...o, b: posNow > 0 ? { m, t } : (lastStart[st] || o.a) });
        delete open[key + ':' + st];
      }
    });
    if (pIndex === 0) firstPartTranspose = transpose;
    let inst = matchInstrument(info.name, info.sound || '', info.program || 0) || (info.iname ? matchInstrument(info.iname) : null);
    if (hasUnpitched && clefs[1] === 'percussion') inst = instById('drumset');
    else if (inst && inst.id === 'drumset' && !hasUnpitched) inst = null; // "percussão" com notas de altura definida
    const part = makePart(score, inst ? inst.id : 'piano', info.name, info.abbr || (inst ? inst.abbr : info.name.slice(0, 4) + '.'));
    part.program = info.program || (inst ? inst.program : 1); // o som do arquivo vale mais; senão o do instrumento reconhecido
    part.sound = inst ? inst.sound : SOUND_BY_PROGRAM(part.program);
    part.transpose = transpose;
    part.staves = [];
    if (tabStaves.size && instById(part.inst).tuning) part.tab = true;
    for (let st = 1; st <= nStaves; st++) {
      if (tabStaves.has(st)) continue;
      const build = (v) => Array.from({ length: nMall }, (_, mi) => {
        const evs = ((data[st] || {})[v] || [])[mi] || [];
        const extra = v > 0;
        if (!evs.length) return extra ? [] : [measureRestAt(score, mi)];
        const plain = evs.filter((e) => e.mrTicks == null);
        if (!plain.length) return extra ? [] : [measureRestAt(score, mi)];
        return fitMeasure(score, plain, extra, mi);
      });
      const staff = { clef: clefs[st] || (st === 1 ? 'treble' : 'bass'), measures: build(0) };
      if (clefCh[st]) staff.clefCh = clefCh[st];
      for (const v of [1, 2, 3]) {
        const ms = build(v);
        if (ms.some((x) => x.length)) (staff.voices = staff.voices || {})[v] = ms;
      }
      part.staves.push(staff);
    }
    score.parts.push(part);
    gBase += part.staves.length;
  });
  if (!score.parts.length) throw new Error('Nenhum instrumento encontrado');
  // a armadura no MusicXML é a escrita; converte para o tom real usando a 1ª parte
  const shift = staffFifths({ keyFifths: 0 }, { transpose: firstPartTranspose });
  const toConcert = (w) => { let c = w - shift; if (c > 7) c -= 12; if (c < -7) c += 12; return c; };
  score.keyFifths = toConcert(writtenKeys[0] ?? score.keyFifths);
  Object.keys(writtenKeys).forEach((m) => { if (+m > 0) setMprop(score, +m, 'key', toConcert(writtenKeys[m])); });
  score.mp = Array.from({ length: nMall }, (_, i) => (score.mp && score.mp[i]) || {});
  score.id = uid();
  return score;
}
function filledAt(list) { return Math.round(list.reduce((a, e) => a + (e.mrTicks != null ? e.mrTicks : evLen(e)), 0) * 1000) / 1000; }
function decomposeRests(len) {
  const out = [];
  while (len >= 30) { const b = BASES.find((x) => x <= len); out.push({ rest: true, dur: b, dots: 0, notes: [] }); len -= b; }
  return out;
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
    if (!s.parts && !s.backup) throw new Error('Arquivo de projeto inválido');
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
  const den = Math.log2(score.timeDen);
  // trilha 0: fórmula de compasso e todas as mudanças de andamento
  const t0 = [0, 0xff, 0x58, 4, score.timeNum, den, 24, 8];
  let lastT = 0;
  (timeline.tempos.length ? timeline.tempos : [{ t: 0, bpm: score.tempo }]).forEach((tp) => {
    const us = Math.round(60000000 / tp.bpm);
    t0.push(...vlq(Math.round(tp.t) - lastT), 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255);
    lastT = Math.round(tp.t);
  });
  t0.push(0, 0xff, 0x2f, 0);
  tracks.push(t0);
  score.parts.forEach((part, i) => {
    let ch = i % 15; if (ch >= 9) ch++;
    if (part.inst === 'drumset') ch = 9; // bateria: canal 10 do General MIDI
    const evs = [];
    let prog = part.program;
    timeline.notes.filter((n) => n.part === i).forEach((n) => {
      // troca de instrumento: muda o som (program change) a partir desta nota
      if (n.program && n.program !== prog) { prog = n.program; evs.push([Math.round(n.t), 0xc0 | ch, Math.max(0, prog - 1), null]); }
      const v = Math.min(127, Math.round(n.vel * 110) + 10);
      const st = Math.round(n.t);
      evs.push([st, 0x90 | ch, Math.max(0, Math.min(127, n.midi)), v]);
      evs.push([st + Math.max(1, Math.round(n.len * (n.stacc ? 0.5 : 0.98))), 0x80 | ch, Math.max(0, Math.min(127, n.midi)), 0]);
    });
    const prio = (st) => ((st & 0xf0) === 0xc0 ? 0 : (st & 0xf0) === 0x80 ? 1 : 2);
    evs.sort((a, b) => a[0] - b[0] || prio(a[1]) - prio(b[1]));
    const data = [0, 0xff, 0x03, ...vlq(part.name.length), ...str(part.name.replace(/[^\x20-\xff]/g, '?')), 0, 0xc0 | ch, Math.max(0, part.program - 1)];
    let last = 0;
    for (const e of evs) { data.push(...vlq(e[0] - last), e[1], e[2]); if (e[3] != null) data.push(e[3]); last = e[0]; }
    data.push(0, 0xff, 0x2f, 0);
    tracks.push(data);
  });
  const out = [...str('MThd'), ...u32(6), ...u16(1), ...u16(tracks.length), ...u16(480)];
  for (const t of tracks) out.push(...str('MTrk'), ...u32(t.length), ...t);
  return new Uint8Array(out);
}
