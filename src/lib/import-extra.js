// Importação de arquivos do MuseScore (.mscz/.mscx) e MIDI (.mid).
import {
  newScore, makePart, fitMeasure, pitchMidi, measureRest, measureLen, sortNotes, spell, staffFifths, decompose, writeAt, uid,
  setMprop, staffList, track, eventCovering, restsOf, evLen, measureLenAt, measureRestAt, measureStart, posAt, timeAt,
} from './model';
import { INSTRUMENTS, instById, drumByGm, DRUMS } from './instruments';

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
  ukulele: 'ukulele', cavaquinho: 'cavaquinho', drumset: 'drumset', drums: 'drumset',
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
    const m0 = kid(firstStaff, 'Measure');
    const ks = m0 ? m0.querySelector('KeySig') : null;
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

  const pendingSpanners = [];
  let gBase = 0;
  partEls.forEach((pEl, pIndex) => {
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
    // pautas de tablatura do MuseScore: o app gera a tablatura a partir da pauta normal
    const isTabStaff = (ps) => (ps.querySelector('StaffType')?.getAttribute('group') || '') === 'tablature';
    const allStaffs = kids(pEl, 'Staff');
    const pStaffs = allStaffs.filter((ps) => !isTabStaff(ps));
    if (allStaffs.length !== pStaffs.length && catalog.tuning) part.tab = true;
    const drumKit = !!(inst && (txt(inst, 'useDrumset') === '1' || msId === 'drumset'));
    if (drumKit) { part.inst = 'drumset'; part.sound = 'drums'; }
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
      const staff = { clef, measures: [] };
      const g = gBase + si;
      const mEls = sEl ? kids(sEl, 'Measure') : [];
      const vtracks = { 1: [], 2: [], 3: [] };
      mEls.forEach((mEl, m) => {
        // propriedades do compasso (lidas da 1ª pauta da 1ª parte)
        const first = pIndex === 0 && si === 0;
        if (first) {
          // anacruse / compasso irregular: <Measure len="1/4">
          const lenAttr = mEl.getAttribute('len');
          if (lenAttr) { const L = Math.round(frac(lenAttr) * 1920); if (L > 0) setMprop(score, m, 'len', L); }
          if (kid(mEl, 'startRepeat')) setMprop(score, m, 'repStart', true);
          const er = kid(mEl, 'endRepeat');
          if (er) { setMprop(score, m, 'repEnd', true); if (+er.textContent && +er.textContent !== 2) setMprop(score, m, 'repTimes', +er.textContent); }
          for (const mk of kids(mEl, 'Marker')) {
            const lab = txt(mk, 'label').toLowerCase();
            if (lab === 'segno' || lab === 'varsegno') setMprop(score, m, 'marker', 'segno');
            else if (lab === 'coda' || lab === 'codab' || lab === 'varcoda') setMprop(score, m, 'marker', 'coda');
            else if (lab === 'fine') setMprop(score, m, 'jump', 'Fine');
            else if (lab === 'tocoda' || lab === 'tocodasym') setMprop(score, m, 'jump', 'To Coda');
          }
          for (const jp of kids(mEl, 'Jump')) {
            const to = txt(jp, 'jumpTo').toLowerCase(), until = txt(jp, 'playUntil').toLowerCase();
            const base = to.includes('segno') ? 'D.S.' : 'D.C.';
            setMprop(score, m, 'jump', until.includes('fine') ? base + ' al Fine' : until.includes('coda') ? base + ' al Coda' : base);
          }
        }
        const vEls = kids(mEl, 'voice');
        const voices = vEls.length ? vEls : [mEl];
        voices.slice(0, 4).forEach((vEl, v) => {
          const evs = parseVoice(vEl, m, g, v, staff, first, transpose, part);
          const plainEvs = evs.filter((e) => e.mrTicks == null);
          if (v === 0) staff.measures[m] = plainEvs.length ? fitMeasure(score, plainEvs, false, m) : [measureRestAt(score, m)];
          else vtracks[v][m] = plainEvs.some((e) => !e.rest) ? fitMeasure(score, plainEvs, true, m) : [];
        });
        if (!staff.measures[m]) staff.measures[m] = [measureRestAt(score, m)];
      });
      while (staff.measures.length < nM) staff.measures.push([measureRestAt(score, staff.measures.length)]);
      for (const v of [1, 2, 3]) {
        if (vtracks[v].some((x) => x && x.length)) {
          (staff.voices = staff.voices || {})[v] = Array.from({ length: nM }, (_, i) => vtracks[v][i] || []);
        }
      }
      return staff;
    });
    if (part.staves.length) score.parts.push(part);
    gBase += part.staves.length;
  });
  if (!score.parts.length) throw new Error('Nenhum instrumento encontrado no arquivo do MuseScore');
  // pontas das linhas: converte posição absoluta em (compasso, tempo)
  score.spanners = pendingSpanners.map((sp) => {
    const st = staffList(score)[sp.g]?.staff;
    if (!st) return null;
    const tr = track(st, sp.v);
    const at = (abs, before) => {
      const { m, t } = posAt(score, Math.max(0, abs - (before ? 1 : 0)));
      const x = eventCovering(tr.measures[m], Math.max(0, t));
      return x ? { m, t: x.t } : { m, t: 0 };
    };
    return { id: uid(), type: sp.type, g: sp.g, v: sp.v, a: at(sp.a, false), b: at(sp.b, sp.segment) };
  }).filter(Boolean);
  score.mp = Array.from({ length: nM }, (_, i) => (score.mp && score.mp[i]) || {});
  score.id = uid();
  return score;

  function parseVoice(vEl, m, g, v, staff, first, transpose, part) {
    const evs = [];
    const pend = {};
    let t = 0; // posição atual no compasso
    const mStart = measureStart(score, m);
    const mLen = measureLenAt(score, m);
    let tup = null;
    const fifthsHere = staffFifths(score, part, m);
    const addRests = (len) => { if (len > 0.5) evs.push(...restsOf(Math.round(len))); t += len; };
    for (const ch of vEl.children) {
      const n = ch.nodeName;
      const abs = mStart + t;
      if (n === 'location') { const f = frac(txt(ch, 'fractions')); if (f > 0) addRests(f * 1920); continue; }
      if (n === 'Dynamic') { const d = txt(ch, 'subtype'); if (DYN_LIST.includes(d)) pend.dyn = d; }
      else if (n === 'FretDiagram') pend.fret = true;
      else if (n === 'Harmony') {
        const r = +txt(ch, 'root');
        if (txt(ch, 'root')) {
          const p = fromTpc(r, 60);
          const name = p.step + (p.alter === 1 ? '#' : p.alter === -1 ? 'b' : '') + txt(ch, 'name');
          if (pend.fret) { pend.diagram = name; delete pend.fret; } else pend.harm = name;
        }
      } else if (n === 'Fermata') pend.ferm = true;
      else if (n === 'Breath') {
        const last = evs[evs.length - 1];
        if (last && !last.rest) last.breath = /caesura/i.test(txt(ch, 'symbol') + txt(ch, 'subtype')) ? 'caesura' : 'comma';
      } else if (n === 'FiguredBass') {
        const tx = kid(ch, 'text') ? plain(kid(ch, 'text').innerHTML || '') : kids(ch, 'FiguredBassItem').map((it) => (txt(it, 'prefix') === '1' ? 'b' : txt(it, 'prefix') === '3' ? '#' : '') + txt(it, 'digit')).join(' ');
        if (tx) pend.fig = tx.replace(/\n/g, ' ');
      } else if (n === 'InstrumentChange') {
        const ins = kid(ch, 'Instrument');
        const id = ins && MS_INST[ins.getAttribute('id') || ''];
        if (id) pend.instCh = id;
      }
      else if (n === 'StaffText' || n === 'SystemText' || n === 'ExpressionText') {
        const raw = kid(ch, 'text') ? kid(ch, 'text').innerHTML || '' : '';
        const s = plain(raw);
        if (!s) continue;
        if (first && (/<b>/.test(raw) || TEMPO_RE.test(s)) && TEMPO_RE.test(s)) setMprop(score, m, 'tempoText', s);
        else if (INSTRUMENTS.some((i) => i.name === s)) pend.instCh = INSTRUMENTS.find((i) => i.name === s).id;
        else pend.text = s;
      } else if (n === 'Tempo') {
        const bpm = Math.round(+txt(ch, 'tempo') * 60);
        const label = plain(kid(ch, 'text') ? kid(ch, 'text').innerHTML || '' : '').replace(/[=()\d.]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (first) {
          if (m === 0 && t === 0) score.tempo = bpm || score.tempo; else if (bpm) setMprop(score, m, 'bpm', bpm);
          if (label) setMprop(score, m, 'tempoText', label);
        }
      } else if (n === 'RehearsalMark') { if (first) setMprop(score, m, 'reh', plain(kid(ch, 'text') ? kid(ch, 'text').innerHTML || '' : '')); }
      else if (n === 'KeySig' && m > 0 && first && v === 0) {
        const ck = txt(ch, 'concertKey');
        const k = ck !== '' ? +ck : +(txt(ch, 'accidental') || txt(ch, 'key') || 0) - (staffFifths({ keyFifths: 0 }, part));
        setMprop(score, m, 'key', Math.max(-7, Math.min(7, k)));
      } else if (n === 'Clef' && m > 0 && v === 0) {
        const c = clefFromMS(txt(ch, 'concertClefType') || txt(ch, 'transposingClefType') || txt(ch, 'subtype'));
        if (c) (staff.clefCh = staff.clefCh || {})[t > 0 ? m + 1 : m] = c;
      } else if (n === 'TimeSig' && m > 0 && first && v === 0) {
        const tn = +txt(ch, 'sigN'), td = +txt(ch, 'sigD');
        const prev = timeAt(score, m - 1);
        if (tn && [1, 2, 4, 8, 16].includes(td) && (tn !== prev[0] || td !== prev[1])) setMprop(score, m, 'time', [tn, td]);
      } else if (n === 'LayoutBreak' && first) { if (txt(ch, 'subtype') === 'line') setMprop(score, m + 1, 'brk', true); }
      else if (n === 'BarLine' && first) {
        const sub = txt(ch, 'subtype');
        if (sub === 'double') setMprop(score, m, 'bar', 'double');
        if (sub === 'end' && m < nM - 1) setMprop(score, m, 'bar', 'final');
      } else if (n === 'Spanner') spanner(ch, abs, g, v, m);
      else if (n === 'Tuplet') {
        tup = { n: +txt(ch, 'actualNotes') || 3, of: +txt(ch, 'normalNotes') || 2, id: uid(), v3: !!ch.getAttribute('id') };
      } else if (n === 'endTuplet') tup = null;
      else if (n === 'Rest') {
        const type = txt(ch, 'durationType');
        if (type === 'measure') { evs.push({ rest: true, mrTicks: mLen }); t = mLen; continue; }
        if (tup && tup.v3 && !kid(ch, 'Tuplet')) tup = null;
        const ev = { rest: true, dur: TYPE_TICKS[type] || 480, dots: Math.min(2, +txt(ch, 'dots') || 0), notes: [] };
        if (tup) ev.tup = { n: tup.n, of: tup.of, id: tup.id };
        if (pend.dyn) { ev.dyn = pend.dyn; delete pend.dyn; }
        evs.push(ev); t += evLen(ev);
      } else if (n === 'Chord') {
        const graceTag = ['acciaccatura', 'appoggiatura', 'grace4', 'grace8', 'grace16', 'grace32', 'grace8after', 'grace16after', 'grace32after'].find((x) => kid(ch, x));
        const notes = kids(ch, 'Note').map((nEl) => {
          const pitch = +txt(nEl, 'pitch');
          if (part.inst === 'drumset') { const d = drumByGm(pitch) || DRUMS[1]; return { step: d.key[0], oct: +d.key.slice(1), alter: 0 }; }
          const written = pitch - transpose;
          const tpc2 = txt(nEl, 'tpc2'), tpc = txt(nEl, 'tpc');
          return transpose ? (tpc2 !== '' ? fromTpc(+tpc2, written) : spell(written, fifthsHere)) : (tpc !== '' ? fromTpc(+tpc, written) : spell(written, fifthsHere));
        });
        if (!notes.length) continue;
        if (graceTag) {
          if (!graceTag.endsWith('after')) (pend.grace = pend.grace || []).push({ notes: sortNotes(notes), slash: graceTag === 'acciaccatura' });
          continue;
        }
        if (tup && tup.v3 && !kid(ch, 'Tuplet')) tup = null;
        const ev = { rest: false, dur: TYPE_TICKS[txt(ch, 'durationType')] || 480, dots: Math.min(2, +txt(ch, 'dots') || 0), notes: sortNotes(notes) };
        if (tup) ev.tup = { n: tup.n, of: tup.of, id: tup.id };
        for (const nEl of kids(ch, 'Note')) {
          if (kid(nEl, 'Tie') || kids(nEl, 'Spanner').some((s) => s.getAttribute('type') === 'Tie' && kid(s, 'next'))) ev.tie = true;
          const fg = kid(nEl, 'Fingering');
          if (fg && !ev.fing) ev.fing = plain(kid(fg, 'text') ? kid(fg, 'text').innerHTML || '' : '');
        }
        const arts = [];
        kids(ch, 'Articulation').forEach((a) => {
          const s = txt(a, 'subtype');
          if (/Staccatissimo/.test(s)) arts.push('stacciss');
          else if (/Staccat/.test(s)) arts.push('stacc');
          else if (/Accent/.test(s)) arts.push('acc');
          else if (/Tenuto/.test(s)) arts.push('ten');
          else if (/Marcato/.test(s)) arts.push('marc');
          else if (/Trill/.test(s) && !/Short/.test(s)) arts.push('tr');
          else if (/ShortTrill|Prall|InvertedMordent/.test(s)) arts.push('prall');
          else if (/Mordent/.test(s)) arts.push('mord');
          else if (/Turn/.test(s)) arts.push('turn');
          else if (/UpBow/.test(s)) arts.push('up');
          else if (/DownBow/.test(s)) arts.push('down');
          else if (/Fermata/.test(s)) arts.push('ferm');
        });
        if (pend.ferm) { arts.push('ferm'); delete pend.ferm; }
        if (arts.length) ev.art = arts;
        const trem = kid(ch, 'Tremolo');
        if (trem) { const ts = txt(trem, 'subtype'); ev.trem = ts.includes('32') ? 3 : ts.includes('16') ? 2 : 1; }
        if (kid(ch, 'Arpeggio')) ev.arp = true;
        kids(ch, 'Lyrics').forEach((ly) => {
          const vn = +txt(ly, 'no') || 0;
          const syl = txt(ly, 'syllabic');
          const lt = txt(ly, 'text') + (syl === 'begin' || syl === 'middle' ? '-' : '');
          if (vn === 0) ev.lyric = lt;
          else if (vn < 6) { ev.lyrics = ev.lyrics || ['']; ev.lyrics[vn] = lt; }
        });
        const sd = txt(ch, 'StemDirection');
        if (sd === 'up' || sd === 'down') ev.stem = sd === 'up' ? 1 : -1;
        for (const sp of kids(ch, 'Spanner')) spanner(sp, abs, g, v, m);
        for (const nEl of kids(ch, 'Note')) for (const sp of kids(nEl, 'Spanner')) if (sp.getAttribute('type') === 'Glissando') spanner(sp, abs, g, v, m);
        for (const k of ['dyn', 'harm', 'text', 'grace', 'fig', 'instCh', 'diagram']) if (pend[k]) { ev[k] = pend[k]; delete pend[k]; }
        evs.push(ev); t += evLen(ev);
      }
    }
    return evs;
  }

  function spanner(el, abs, g, v, m) {
    const type = el.getAttribute('type');
    const map = { Slur: 'slur', HairPin: 'hairpin', Ottava: 'ottava', Pedal: 'ped', Volta: 'volta', Glissando: 'gliss' };
    const kind = map[type];
    if (!kind) return;
    const nx = kid(el, 'next');
    if (!nx) return; // é a ponta final; a inicial já foi registrada
    const loc = kid(nx, 'location');
    const dm = +txt(loc, 'measures') || 0;
    const df = frac(txt(loc, 'fractions'));
    if (kind === 'volta') {
      const vo = kid(el, 'Volta');
      const lab = plain(txt(vo, 'beginText')) || ((txt(vo, 'endings') || '1').split(',').join('.') + '.');
      if (g === 0) for (let k = 0; k < Math.max(1, dm); k++) { setMprop(score, m + k, 'volta', lab); if (k === 0) setMprop(score, m, 'voltaNew', true); }
      return;
    }
    const end = measureStart(score, m + dm) + (abs - measureStart(score, m)) + df * 1920;
    let tp = kind;
    if (kind === 'hairpin') { const hp = kid(el, 'HairPin'); tp = ['1', '3'].includes(txt(hp, 'subtype')) ? 'dim' : 'cresc'; }
    if (kind === 'ottava') { const ot = kid(el, 'Ottava'); const s = txt(ot, 'subtype'); tp = /vb|8b|down|1|3/.test(s) && !/8va/.test(s) ? '8vb' : '8va'; }
    pendingSpanners.push({ type: tp, g, v, a: abs, b: end, segment: kind !== 'slur' && kind !== 'gliss' });
  }
}

const TEMPO_RE = /^(grave|largo|larghetto|lento|adagio|andante|andantino|moderato|allegretto|allegro|vivace|presto|prestissimo|a tempo|tempo i|rit|accel)/i;
function frac(s) { if (!s) return 0; const [a, b] = s.split('/').map(Number); return b ? a / b : +a || 0; }
function plain(html) { const d = document.createElement('div'); d.innerHTML = String(html).replace(/<sym>[^<]*<\/sym>/g, ''); return d.textContent.replace(/\s+/g, ' ').trim(); }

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
    if (n.ch === 9) drums++;
    const key = n.ch === 9 ? 'drums' : format === 0 ? 'c' + n.ch : 't' + n.tr + 'c' + n.ch;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ s: q(n.start), e: Math.max(q(n.start) + Q, q(n.end)), midi: n.note, ch: n.ch, tr: n.tr });
  }
  let maxEnd = 0;
  for (const [, list] of groups) for (const n of list) maxEnd = Math.max(maxEnd, n.e);
  const nM = Math.max(1, Math.ceil(maxEnd / mlen));
  score.initialMeasures = nM;

  for (const [gk, list] of groups) {
    if (gk === 'drums') {
      const part = makePart(score, 'drumset', 'Bateria', 'Bat.');
      const staff = { clef: 'percussion', measures: Array.from({ length: nM }, () => [measureRest(score)]) };
      const toPitch = (gm) => { const d = drumByGm(gm) || DRUMS[1]; return { step: d.key[0], oct: +d.key.slice(1), alter: 0 }; };
      writeLine(score, staff, list, 0, 0, toPitch);
      part.staves = [staff];
      score.parts.push(part);
      continue;
    }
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
  score.importNote = '';
  return score;
}

// Escreve uma linha (uma voz, com acordes) de notas já quantizadas.
function writeLine(score, staff, list, fifths, transpose, toPitch = null) {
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
    const pitches = [...new Set(group.map((n) => n.midi))].map((m) => (toPitch ? toPitch(m) : spell(m - transpose, fifths)));
    const unique = [];
    for (const p of pitches) if (!unique.some((u) => u.step === p.step && u.oct === p.oct)) unique.push(p);
    put(s, len, { rest: false, notes: sortNotes(unique) });
  });
}
