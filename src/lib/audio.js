// Som do MVCriaPartitura: samples reais (FluidR3 GM, CC BY 3.0) com cache offline,
// sintetizador de reserva, mixer, metrônomo e exportação para WAV.
import { instById, drumAt } from './instruments';
import { pitchMidi, evLen, measureLenAt, measureCount, mprops, tempoAt, timeAt, measureStart } from './model';

let ctx = null, master = null, masterVol = 0.8;

export function ensureAudio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const comp = ctx.createDynamicsCompressor();
    master = ctx.createGain();
    master.gain.value = masterVol;
    master.connect(comp).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
export function setMasterVolume(v) { masterVol = Math.max(0, Math.min(1.5, v)); if (master) master.gain.value = masterVol; }

const freq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

// ---------- sintetizador (reserva, quando não há samples) ----------
const SOUNDS = {
  piano: { waves: [['triangle', 1, 0.6], ['sine', 2, 0.25], ['sine', 3, 0.08]], a: 0.004, decay: 2.2, sustain: 0, r: 0.25, cutoff: 5000 },
  organ: { waves: [['sine', 1, 0.5], ['sine', 2, 0.3], ['sine', 4, 0.15], ['sine', 0.5, 0.2]], a: 0.02, sustain: 0.9, r: 0.08 },
  strings: { waves: [['sawtooth', 1, 0.35], ['sawtooth', 1.003, 0.25]], a: 0.09, sustain: 0.85, r: 0.25, cutoff: 2600, vib: 5 },
  flute: { waves: [['sine', 1, 0.6], ['triangle', 2, 0.08]], a: 0.05, sustain: 0.85, r: 0.12, vib: 4 },
  reed: { waves: [['square', 1, 0.25], ['sine', 1, 0.3]], a: 0.03, sustain: 0.85, r: 0.1, cutoff: 1900 },
  dreed: { waves: [['sawtooth', 1, 0.3]], a: 0.03, sustain: 0.85, r: 0.1, cutoff: 2400 },
  brass: { waves: [['sawtooth', 1, 0.35], ['square', 1, 0.08]], a: 0.04, sustain: 0.85, r: 0.12, cutoff: 1800, sweep: true },
  voice: { waves: [['triangle', 1, 0.5], ['sine', 2, 0.15]], a: 0.08, sustain: 0.85, r: 0.2, vib: 6, cutoff: 1500 },
  pluck: { waves: [['triangle', 1, 0.6], ['sawtooth', 1, 0.08]], a: 0.003, decay: 1.4, sustain: 0, r: 0.15, cutoff: 3200 },
  mallet: { waves: [['sine', 1, 0.6], ['sine', 4, 0.1]], a: 0.002, decay: 1.2, sustain: 0, r: 0.2 },
  timp: { waves: [['sine', 1, 0.8], ['triangle', 1.5, 0.12]], a: 0.004, decay: 1.6, sustain: 0, r: 0.3 },
};

function playSynth(c, out, midi, sound, when, dur, vel) {
  const s = SOUNDS[sound] || SOUNDS.piano;
  const t0 = Math.max(c.currentTime, when || c.currentTime);
  const f = freq(midi);
  const env = c.createGain();
  let node = env;
  if (s.cutoff) {
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = s.cutoff;
    if (s.sweep) { lp.frequency.setValueAtTime(600, t0); lp.frequency.linearRampToValueAtTime(s.cutoff, t0 + 0.08); }
    env.connect(lp); node = lp;
  }
  node.connect(out);
  const peak = 0.32 * vel;
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(peak, t0 + s.a);
  const end = t0 + dur;
  if (s.sustain === 0) {
    env.gain.setTargetAtTime(0.0001, t0 + s.a, s.decay / 4);
    env.gain.setTargetAtTime(0.0001, end, s.r / 3);
  } else {
    env.gain.setValueAtTime(peak * s.sustain, Math.max(t0 + s.a + 0.01, end - 0.001));
    env.gain.setTargetAtTime(0.0001, end, s.r / 3);
  }
  const stopAt = end + s.r * 3 + 0.05;
  for (const [type, mult, amp] of s.waves) {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = f * mult;
    if (s.vib) {
      const lfo = c.createOscillator(), lg = c.createGain();
      lfo.frequency.value = 5.2; lg.gain.value = f * mult * 0.004 * (s.vib / 5);
      lfo.connect(lg).connect(o.frequency);
      lfo.start(t0 + 0.15); lfo.stop(stopAt);
    }
    const g = c.createGain(); g.gain.value = amp;
    o.connect(g).connect(env);
    o.start(t0); o.stop(stopAt);
  }
}

// ---------- samples reais ----------
const GM = ('acoustic_grand_piano bright_acoustic_piano electric_grand_piano honkytonk_piano electric_piano_1 electric_piano_2 harpsichord clavinet ' +
  'celesta glockenspiel music_box vibraphone marimba xylophone tubular_bells dulcimer drawbar_organ percussive_organ rock_organ church_organ ' +
  'reed_organ accordion harmonica tango_accordion acoustic_guitar_nylon acoustic_guitar_steel electric_guitar_jazz electric_guitar_clean ' +
  'electric_guitar_muted overdriven_guitar distortion_guitar guitar_harmonics acoustic_bass electric_bass_finger electric_bass_pick fretless_bass ' +
  'slap_bass_1 slap_bass_2 synth_bass_1 synth_bass_2 violin viola cello contrabass tremolo_strings pizzicato_strings orchestral_harp timpani ' +
  'string_ensemble_1 string_ensemble_2 synth_strings_1 synth_strings_2 choir_aahs voice_oohs synth_choir orchestra_hit trumpet trombone tuba ' +
  'muted_trumpet french_horn brass_section synth_brass_1 synth_brass_2 soprano_sax alto_sax tenor_sax baritone_sax oboe english_horn bassoon ' +
  'clarinet piccolo flute recorder pan_flute blown_bottle shakuhachi whistle ocarina lead_1_square lead_2_sawtooth lead_3_calliope lead_4_chiff ' +
  'lead_5_charang lead_6_voice lead_7_fifths lead_8_bass__lead pad_1_new_age pad_2_warm pad_3_polysynth pad_4_choir pad_5_bowed pad_6_metallic ' +
  'pad_7_halo pad_8_sweep fx_1_rain fx_2_soundtrack fx_3_crystal fx_4_atmosphere fx_5_brightness fx_6_goblins fx_7_echoes fx_8_scifi sitar banjo ' +
  'shamisen koto kalimba bagpipe fiddle shanai tinkle_bell agogo steel_drums woodblock taiko_drum melodic_tom synth_drum reverse_cymbal ' +
  'guitar_fret_noise breath_noise seashore bird_tweet telephone_ring helicopter applause gunshot').split(' ');
const SOURCES = [
  'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/',
  'https://raw.githubusercontent.com/gleitz/midi-js-soundfonts/gh-pages/FluidR3_GM/',
];
const NOTE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const midiName = (m) => NOTE_NAMES[m % 12] + (Math.floor(m / 12) - 1);
const nameMidi = (n) => { const r = /^([A-G]b?)(-?\d)$/.exec(n); return r ? NOTE_NAMES.indexOf(r[1]) + 12 * (+r[2] + 1) : -1; };

const banks = new Map(); // programa -> { raw: {nome: base64}, buf: Map(midi -> AudioBuffer), avail: number[] }
const loading = new Map();
let realistic = true;
export function setRealistic(v) { realistic = !!v; }
export const isRealistic = () => realistic;

async function fetchBank(program) {
  const name = GM[Math.max(0, Math.min(127, program - 1))];
  const file = name + '-mp3.js';
  let text = null;
  try {
    const cache = await caches.open('mvcp-sounds');
    const hit = await cache.match(file);
    if (hit) text = await hit.text();
    if (!text) {
      for (const base of SOURCES) {
        try {
          const r = await fetch(base + file);
          if (!r.ok) continue;
          text = await r.text();
          await cache.put(file, new Response(text, { headers: { 'Content-Type': 'text/javascript' } }));
          break;
        } catch (e) { /* tenta a próxima fonte */ }
      }
    }
  } catch (e) { /* sem Cache API: fica no sintetizador */ }
  if (!text) return null;
  const raw = {};
  const re = /"([A-G]b?-?\d)"\s*:\s*"data:audio\/[a-z0-9]+;base64,([^"]+)"/g;
  let mm;
  while ((mm = re.exec(text))) raw[mm[1]] = mm[2];
  const avail = Object.keys(raw).map(nameMidi).filter((x) => x >= 0).sort((a, b) => a - b);
  return avail.length ? { raw, buf: new Map(), avail } : null;
}
/** Baixa (ou pega do cache) os samples de um instrumento. */
export function loadBank(program) {
  if (banks.has(program)) return Promise.resolve(banks.get(program));
  if (!loading.has(program)) loading.set(program, fetchBank(program).then((b) => { if (b) banks.set(program, b); loading.delete(program); return b; }));
  return loading.get(program);
}
const nearest = (bank, midi) => bank.avail.reduce((a, b) => (Math.abs(b - midi) < Math.abs(a - midi) ? b : a), bank.avail[0]);
async function decode(bank, m) {
  if (bank.buf.has(m)) return bank.buf.get(m);
  const b64 = bank.raw[midiName(m)];
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  const ab = await ensureAudio().decodeAudioData(arr.buffer);
  bank.buf.set(m, ab);
  return ab;
}
/** Prepara (decodifica) os samples das notas que vão tocar. */
async function prepare(list) {
  if (!realistic) return 0;
  const progs = [...new Set(list.filter((n) => n.sound !== 'drums' && !n.click).map((n) => n.program || 1))];
  const loaded = await Promise.all(progs.map((p) => Promise.race([loadBank(p), new Promise((r) => setTimeout(() => r(null), 20000))])));
  const need = new Set();
  list.forEach((n) => {
    if (n.sound === 'drums' || n.click) return;
    const bank = banks.get(n.program || 1);
    if (bank) need.add((n.program || 1) + ':' + nearest(bank, n.midi));
  });
  await Promise.all([...need].map((k) => { const [p, m] = k.split(':').map(Number); return decode(banks.get(p), m).catch(() => null); }));
  return loaded.filter(Boolean).length;
}
function playSample(c, out, bank, midi, when, dur, vel) {
  const m = nearest(bank, midi);
  const buf = bank.buf.get(m);
  if (!buf) return false;
  const t0 = Math.max(c.currentTime, when || c.currentTime);
  const src = c.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = Math.pow(2, (midi - m) / 12);
  const g = c.createGain();
  const peak = 1.4 * Math.pow(vel, 1.4); // os samples do FluidR3 são gravados baixos
  g.gain.setValueAtTime(peak, t0);
  g.gain.setTargetAtTime(0.0001, t0 + dur, 0.08);
  src.connect(g).connect(out);
  src.start(t0);
  src.stop(t0 + dur + 0.6);
  return true;
}

// Bateria sintetizada (número de percussão General MIDI)
let noiseBuf = null;
function noise(c) {
  if (noiseBuf && noiseBuf.sampleRate === c.sampleRate) return noiseBuf;
  noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}
export function playDrum(gm, when = 0, vel = 0.8, c = ensureAudio(), out = master) {
  const t0 = Math.max(c.currentTime, when || c.currentTime);
  const g = c.createGain();
  g.connect(out);
  const amp = 0.5 * vel;
  const tone = (f0, f1, dec, type = 'sine', a = 1) => {
    const o = c.createOscillator(), og = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + dec);
    og.gain.setValueAtTime(amp * a, t0); og.gain.exponentialRampToValueAtTime(0.0001, t0 + dec);
    o.connect(og).connect(g); o.start(t0); o.stop(t0 + dec + 0.05);
  };
  const hiss = (dec, hp, a = 1, bp = null) => {
    const src = c.createBufferSource(); src.buffer = noise(c);
    const f = c.createBiquadFilter(); f.type = bp ? 'bandpass' : 'highpass'; f.frequency.value = bp || hp;
    const ng = c.createGain(); ng.gain.setValueAtTime(amp * a, t0); ng.gain.exponentialRampToValueAtTime(0.0001, t0 + dec);
    src.connect(f).connect(ng).connect(g); src.start(t0); src.stop(t0 + dec + 0.05);
  };
  if (gm === 35 || gm === 36) tone(150, 45, 0.35, 'sine', 1.4);
  else if (gm === 38 || gm === 40) { tone(220, 160, 0.12, 'triangle', 0.6); hiss(0.18, 1500, 0.8); }
  else if (gm === 37) hiss(0.05, 2500, 0.7, 3000);
  else if (gm === 42 || gm === 44) hiss(0.06, 7000, 0.5);
  else if (gm === 46) hiss(0.35, 7000, 0.5);
  else if (gm === 49 || gm === 57) hiss(1.4, 5000, 0.55);
  else if (gm === 51 || gm === 59) { hiss(0.9, 8000, 0.3); tone(620, 600, 0.8, 'sine', 0.08); }
  else if (gm >= 41 && gm <= 50) { const f = 80 + (gm - 41) * 22; tone(f * 1.4, f, 0.35, 'sine', 1); }
  else hiss(0.15, 3000, 0.6);
}


/** Toca uma nota (samples se houver, senão sintetizador). */
function playNote(c, out, n, when, dur) {
  if (n.click) return playClick(c, out, when, n.accent);
  if (n.sound === 'drums') return playDrum(n.midi, when, n.vel, c, out);
  const bank = realistic && banks.get(n.program || 1);
  if (bank && playSample(c, out, bank, n.midi, when, dur, n.vel)) return;
  playSynth(c, out, n.midi, n.sound, when, dur, n.vel);
}
function playClick(c, out, when, accent) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = 'square';
  o.frequency.value = accent ? 1760 : 1175;
  g.gain.setValueAtTime(accent ? 0.35 : 0.22, when);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
  o.connect(g).connect(out);
  o.start(when); o.stop(when + 0.06);
}

/** Toque curto ao escrever/selecionar uma nota (usa sample se já estiver baixado). */
export function playTone(midi, sound = 'piano', when = 0, dur = 0.4, vel = 0.75, program = null) {
  return toneTo(ensureAudio(), master, midi, sound, when, dur, vel, program);
}

/** Nota que soa enquanto a tecla estiver apertada. Devolve a função que solta a nota. */
export function playHeld(midi, sound = 'piano', vel = 0.75, program = null) {
  const c = ensureAudio();
  const hold = c.createGain();
  hold.connect(master);
  toneTo(c, hold, midi, sound, 0, 15, vel, program);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    hold.gain.setTargetAtTime(0.0001, c.currentTime, 0.07); // solta com um "release" curto
    setTimeout(() => hold.disconnect(), 800);
  };
}

function toneTo(c, master, midi, sound, when, dur, vel, program) {
  if (sound === 'drums') return playDrum(midi, when, vel, c, master);
  if (program && realistic && !banks.has(program)) loadBank(program);
  const bank = program && realistic && banks.get(program);
  if (bank) {
    const m = nearest(bank, midi);
    if (bank.buf.has(m)) return playSample(c, master, bank, midi, when, dur, vel);
    decode(bank, m).then(() => playSample(c, master, bank, midi, 0, dur, vel)).catch(() => playSynth(c, master, midi, sound, when, dur, vel));
    return;
  }
  playSynth(c, master, midi, sound, when, dur, vel);
}

const DYN_VEL = { ppp: 0.22, pp: 0.3, p: 0.42, mp: 0.55, mf: 0.68, f: 0.82, ff: 0.92, fff: 1, sfz: 0.95, fp: 0.8 };

// Ordem em que os compassos são tocados: repetições, casas 1ª/2ª, D.C., D.S., Fine, Coda.
export function playOrder(score) {
  const n = measureCount(score);
  const out = [];
  const ends = {};
  let i = 0, repStart = 0, pass = 1, returning = false, jumped = false, jumpMode = null;
  const find = (pred, from = 0) => { for (let j = from; j < n; j++) if (pred(mprops(score, j))) return j; return -1; };
  while (i < n && out.length < 20000) {
    const p = mprops(score, i);
    if (p.repStart && !jumped) { if (!returning) { repStart = i; pass = 1; } returning = false; }
    if (p.volta) {
      let j = i;
      while (j < n && mprops(score, j).volta === p.volta && (j === i || !mprops(score, j).voltaNew)) j++;
      const nums = (p.volta.match(/\d+/g) || ['1']).map(Number);
      const skip = jumped ? !!mprops(score, j).volta : !nums.includes(pass);
      if (skip) { i = j; continue; }
    }
    out.push(i);
    if (p.repEnd && !jumped) {
      const times = p.repTimes || 2;
      ends[i] = ends[i] || 1;
      if (ends[i] < times) { ends[i]++; pass++; returning = true; i = repStart; continue; }
      ends[i] = 1;
    }
    if (p.jump) {
      if (p.jump === 'Fine') { if (jumped && jumpMode === 'fine') break; }
      else if (p.jump === 'To Coda') {
        if (jumped && jumpMode === 'coda') { const c = find((q) => q.marker === 'coda', i + 1); if (c >= 0) { i = c; continue; } }
      } else if (!jumped) {
        jumped = true;
        jumpMode = /Fine/.test(p.jump) ? 'fine' : /Coda/.test(p.jump) ? 'coda' : null;
        i = p.jump.startsWith('D.S.') ? Math.max(0, find((q) => q.marker === 'segno')) : 0;
        continue;
      }
    }
    i++;
  }
  return out;
}

// Linha do tempo para tocar e para o MIDI (ticks na ordem de execução).
export function buildTimeline(score) {
  const order = playOrder(score);
  // início (em ticks de execução) de cada compasso tocado; compassos podem ter tamanhos diferentes
  const starts = [];
  let accT = 0;
  for (const m of order) { starts.push(accT); accT += measureLenAt(score, m); }
  const notes = [];
  const tempos = [];
  let lastBpm = null;
  order.forEach((m, k) => { const b = tempoAt(score, m); if (b !== lastBpm) { tempos.push({ t: starts[k], bpm: b }); lastBpm = b; } });
  const absW = (p) => measureStart(score, p.m) + p.t; // posição escrita absoluta
  const octaves = (g, v, m, t) => {
    let s = 0;
    for (const sp of score.spanners || []) {
      if (sp.g !== g || (sp.v || 0) !== v || (sp.type !== '8va' && sp.type !== '8vb')) continue;
      const a = sp.a.m * 1e5 + sp.a.t, b = sp.b.m * 1e5 + sp.b.t, x = m * 1e5 + t;
      if (x >= a && x <= b) s += sp.type === '8va' ? 12 : -12;
    }
    return s;
  };
  // crescendo/diminuendo: o volume sobe/desce aos poucos dentro da linha
  const hairpins = (score.spanners || []).filter((sp) => sp.type === 'cresc' || sp.type === 'dim').map((sp) => ({ g: sp.g, cresc: sp.type === 'cresc', a: absW(sp.a), b: absW(sp.b) + 1 }));
  const hairFactor = (g, x) => {
    let f = 1;
    for (const h of hairpins) {
      if (h.g !== g || x < h.a || x > h.b) continue;
      const fr = (x - h.a) / Math.max(1, h.b - h.a);
      f *= h.cresc ? 1 + 0.4 * fr : 1 - 0.4 * fr;
    }
    return f;
  };
  let g = -1;
  score.parts.forEach((part, pi) => {
    for (const staff of part.staves) {
      g++;
      for (const v of [0, 1, 2, 3]) {
        const tr = v ? staff.voices && staff.voices[v] : staff.measures;
        if (!tr) continue;
        let vel = DYN_VEL.mf;
        let sound = part.sound, program = part.program;
        const open = new Map();
        order.forEach((m, k) => {
          const meas = tr[m] || [];
          let t = starts[k], rel = 0;
          if (!meas.length) { open.clear(); return; }
          const mStart = measureStart(score, m);
          for (const ev of meas) {
            const len = evLen(ev);
            if (ev.dyn && DYN_VEL[ev.dyn]) vel = DYN_VEL[ev.dyn];
            if (ev.instCh) { const ni = instById(ev.instCh); sound = ni.sound; program = ni.program; }
            if (!ev.rest) {
              const shift = (part.transpose || 0) + octaves(g, v, m, rel);
              const hv = Math.min(1, vel * hairFactor(g, mStart + rel));
              const next = new Map();
              let start = t, l = len;
              if (ev.grace && ev.grace.length) {
                const gl = Math.min(60, len / 4);
                ev.grace.forEach((gr, gi) => gr.notes.forEach((q) => notes.push({ t: start + gi * gl, len: gl, midi: pitchMidi(q) + shift, part: pi, sound, program, vel: hv * 0.9 })));
                start += gl * ev.grace.length; l -= gl * ev.grace.length;
              }
              const arts = ev.art || [];
              for (const q of ev.notes) {
                const dr = part.inst === 'drumset' ? drumAt(q.step, q.oct) : null;
                const midi = part.inst === 'drumset' ? (dr ? dr.gm : 38) : pitchMidi(q) + shift;
                let nn = open.get(midi);
                if (nn) nn.len += l;
                else {
                  const accent = arts.some((a) => a === 'acc' || a === 'marc') || ev.dyn === 'sfz';
                  nn = { t: start + (ev.arp ? ev.notes.indexOf(q) * 20 : 0), len: l, midi, part: pi, sound, program, vel: Math.min(1, hv * (accent ? 1.3 : 1) * (arts.includes('ten') ? 1.05 : 1)), stacc: arts.includes('stacc') || arts.includes('stacciss'), ferm: arts.includes('ferm') };
                  if (arts.includes('stacciss')) nn.short = true;
                  notes.push(nn);
                  if (arts.includes('tr')) {
                    // trinado: alterna com a nota de cima
                    const up = midi + 2, step = 60;
                    nn.len = step;
                    for (let x = start + step, c = 1; x < start + l - 1; x += step, c++) notes.push({ ...nn, t: x, len: step, midi: c % 2 ? up : midi });
                  }
                }
                if (ev.tie) next.set(midi, nn);
              }
              open.clear();
              next.forEach((val, key) => open.set(key, val));
            } else open.clear();
            t += len; rel += len;
          }
        });
      }
    }
  });
  notes.sort((a, b) => a.t - b.t);
  // metrônomo: um clique por tempo (compostos como 6/8 contam em semínimas pontuadas)
  const clicks = [];
  order.forEach((m, k) => {
    const [num, den] = timeAt(score, m);
    const compound = den === 8 && num % 3 === 0 && num > 3;
    const beat = compound ? (1920 / den) * 3 : 1920 / den;
    const L = measureLenAt(score, m);
    for (let x = 0, i = 0; x < L - 1; x += beat, i++) clicks.push({ t: starts[k] + x, click: true, accent: i === 0, len: 30 });
  });
  return { notes, tempos, order, starts, total: accT, clicks };
}

// Converte ticks em segundos seguindo as mudanças de andamento.
function makeClock(tl) {
  const segs = [];
  let sec = 0;
  tl.tempos.forEach((tp, i) => {
    const end = i + 1 < tl.tempos.length ? tl.tempos[i + 1].t : Infinity;
    const spt = 60 / (tp.bpm * 480);
    segs.push({ t0: tp.t, t1: end, s0: sec, spt });
    if (end !== Infinity) sec += (end - tp.t) * spt;
  });
  if (!segs.length) segs.push({ t0: 0, t1: Infinity, s0: 0, spt: 60 / (100 * 480) });
  return {
    sec(t) { const s = segs.find((x) => t < x.t1) || segs[segs.length - 1]; return s.s0 + (t - s.t0) * s.spt; },
    tick(sec) { const s = segs.find((x, i) => i === segs.length - 1 || sec < segs[i + 1].s0); return s.t0 + (sec - s.s0) / s.spt; },
  };
}

// Mixer: volume, mudo e solo por instrumento (guardados na partitura em score.mix)
function partGains(c, out, score) {
  const mix = score.mix || {};
  const anySolo = score.parts.some((p) => mix[p.id] && mix[p.id].solo);
  return score.parts.map((p) => {
    const m = mix[p.id] || {};
    const g = c.createGain();
    g.gain.value = m.mute || (anySolo && !m.solo) ? 0 : m.vol == null ? 1 : m.vol;
    g.connect(out);
    return g;
  });
}
const noteDur = (clock, n) => Math.max(0.03, (clock.sec(n.t + n.len) - clock.sec(n.t)) * (n.short ? 0.3 : n.stacc ? 0.45 : 0.95) * (n.ferm ? 1.8 : 1));

export class Player {
  constructor() { this.playing = false; }

  /** opts: { metronome, countIn, onLoading(msg) } */
  async start(score, fromMeasure, onTick, onEnd, opts = {}) {
    this.stop();
    const c = ensureAudio();
    const tl = buildTimeline(score);
    const clock = makeClock(tl);
    let k0 = tl.order.indexOf(fromMeasure);
    if (k0 < 0) k0 = 0;
    const startTick = tl.starts[k0] || 0;
    const startSec = clock.sec(startTick);
    // vendo uma parte só: toca só aquele instrumento
    const notes = tl.notes.filter((n) => n.t >= startTick && (opts.only == null || n.part === opts.only));
    const token = (this.token = {});
    this.playing = true;
    if (realistic) {
      const needLoad = [...new Set(notes.filter((n) => n.sound !== 'drums').map((n) => n.program || 1))].some((p) => !banks.has(p));
      if (needLoad && opts.onLoading) opts.onLoading('Carregando sons dos instrumentos…');
      await prepare(notes);
      if (this.token !== token) return; // parado enquanto carregava
    }
    const list = opts.metronome ? notes.concat(tl.clicks.filter((x) => x.t >= startTick)).sort((a, b) => a.t - b.t) : notes;
    // contagem: um compasso de cliques antes de começar
    let pre = 0;
    if (opts.countIn) {
      const [num, den] = timeAt(score, tl.order[k0] || 0);
      const compound = den === 8 && num % 3 === 0 && num > 3;
      const beats = compound ? num / 3 : num;
      const beatSec = clock.sec(startTick + (compound ? 1440 : 1920 / den)) - startSec;
      pre = beats * beatSec;
      for (let i = 0; i < beats; i++) playClick(c, master, c.currentTime + 0.12 + i * beatSec, i === 0);
    }
    this.gains = partGains(c, master, score);
    this.idx = 0;
    this.t0 = c.currentTime + 0.12 + pre;
    const schedule = () => {
      const horizon = c.currentTime + 0.3;
      while (this.idx < list.length) {
        const n = list[this.idx];
        const when = this.t0 + clock.sec(n.t) - startSec;
        if (when > horizon) break;
        playNote(c, n.click ? master : this.gains[n.part] || master, n, when, n.click ? 0.05 : noteDur(clock, n));
        this.idx++;
      }
    };
    schedule();
    this.timer = setInterval(schedule, 40);
    const frame = () => {
      if (!this.playing) return;
      const tick = clock.tick(startSec + (c.currentTime - this.t0));
      if (tick >= tl.total) { this.stop(); onEnd && onEnd(); return; }
      if (tick >= startTick) {
        let k = 0;
        while (k + 1 < tl.starts.length && tl.starts[k + 1] <= tick) k++;
        onTick && onTick(tl.order[k], tick - tl.starts[k]);
      }
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  /** Atualiza volume/mudo/solo enquanto toca. */
  setMix(score) {
    if (!this.gains) return;
    const mix = score.mix || {};
    const anySolo = score.parts.some((p) => mix[p.id] && mix[p.id].solo);
    score.parts.forEach((p, i) => {
      const m = mix[p.id] || {};
      const g = this.gains[i];
      if (g) g.gain.setTargetAtTime(m.mute || (anySolo && !m.solo) ? 0 : m.vol == null ? 1 : m.vol, ctx.currentTime, 0.03);
    });
  }

  stop() {
    this.playing = false;
    this.token = null;
    clearInterval(this.timer);
    cancelAnimationFrame(this.raf);
    if (this.gains && ctx) {
      // corta o som de cada instrumento rapidamente
      this.gains.forEach((g) => { try { g.gain.setTargetAtTime(0, ctx.currentTime, 0.02); setTimeout(() => g.disconnect(), 400); } catch (e) { /* noop */ } });
      this.gains = null;
    }
  }
}

// ---------- exportar áudio (WAV) ----------
function wavBlob(buf) {
  const ch = Math.min(2, buf.numberOfChannels), sr = buf.sampleRate, len = buf.length;
  const data = new DataView(new ArrayBuffer(44 + len * ch * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) data.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); data.setUint32(4, 36 + len * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, ch, true); data.setUint32(24, sr, true);
  data.setUint32(28, sr * ch * 2, true); data.setUint16(32, ch * 2, true); data.setUint16(34, 16, true); w(36, 'data'); data.setUint32(40, len * ch * 2, true);
  const chans = Array.from({ length: ch }, (_, i) => buf.getChannelData(i));
  let o = 44;
  for (let i = 0; i < len; i++) for (let k = 0; k < ch; k++) { const s = Math.max(-1, Math.min(1, chans[k][i])); data.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; }
  return new Blob([data.buffer], { type: 'audio/wav' });
}
/** Gera um WAV da partitura inteira (com mixer e samples, se disponíveis). */
export async function renderWav(score, onProgress) {
  const tl = buildTimeline(score);
  const clock = makeClock(tl);
  if (realistic) { onProgress && onProgress('Carregando sons…'); await prepare(tl.notes); }
  const seconds = clock.sec(tl.total) + 2.5;
  const sr = 44100;
  const off = new OfflineAudioContext(2, Math.ceil(seconds * sr), sr);
  const comp = off.createDynamicsCompressor();
  const out = off.createGain();
  out.gain.value = masterVol;
  out.connect(comp).connect(off.destination);
  const gains = partGains(off, out, score);
  onProgress && onProgress('Gerando o áudio…');
  for (const n of tl.notes) playNote(off, gains[n.part] || out, n, clock.sec(n.t) + 0.05, noteDur(clock, n));
  const buf = await off.startRendering();
  // normaliza: o pico fica em ~-1 dB (sem passar de 8x de ganho)
  let peak = 0;
  for (let k = 0; k < buf.numberOfChannels; k++) { const d = buf.getChannelData(k); for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; } }
  if (peak > 0) { const f = Math.min(8, 0.89 / peak); for (let k = 0; k < buf.numberOfChannels; k++) { const d = buf.getChannelData(k); for (let i = 0; i < d.length; i++) d[i] *= f; } }
  return wavBlob(buf);
}
