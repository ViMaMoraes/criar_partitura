// Sintetizador simples (Web Audio) e reprodução da partitura.
import { instById, drumAt } from './instruments';
import { pitchMidi, evLen, measureLenAt, measureCount, mprops, tempoAt } from './model';

let ctx = null, master = null;

export function ensureAudio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const comp = ctx.createDynamicsCompressor();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(comp).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

const freq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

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

export function playTone(midi, sound = 'piano', when = 0, dur = 0.4, vel = 0.75) {
  if (sound === 'drums') return playDrum(midi, when, vel);
  const c = ensureAudio();
  const s = SOUNDS[sound] || SOUNDS.piano;
  const t0 = Math.max(c.currentTime, when || c.currentTime);
  const f = freq(midi);
  const env = c.createGain();
  let out = env;
  if (s.cutoff) {
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = s.cutoff;
    if (s.sweep) { lp.frequency.setValueAtTime(600, t0); lp.frequency.linearRampToValueAtTime(s.cutoff, t0 + 0.08); }
    env.connect(lp); out = lp;
  }
  out.connect(master);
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
  const octaves = (g, v, m, t) => {
    let s = 0;
    for (const sp of score.spanners || []) {
      if (sp.g !== g || (sp.v || 0) !== v || (sp.type !== '8va' && sp.type !== '8vb')) continue;
      const a = sp.a.m * 1e5 + sp.a.t, b = sp.b.m * 1e5 + sp.b.t, x = m * 1e5 + t;
      if (x >= a && x <= b) s += sp.type === '8va' ? 12 : -12;
    }
    return s;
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
          for (const ev of meas) {
            const len = evLen(ev);
            if (ev.dyn && DYN_VEL[ev.dyn]) vel = DYN_VEL[ev.dyn];
            if (ev.instCh) { const ni = instById(ev.instCh); sound = ni.sound; program = ni.program; }
            if (!ev.rest) {
              const shift = (part.transpose || 0) + octaves(g, v, m, rel);
              const next = new Map();
              let start = t, l = len;
              if (ev.grace && ev.grace.length) {
                const gl = Math.min(60, len / 4);
                ev.grace.forEach((gr, gi) => gr.notes.forEach((q) => notes.push({ t: start + gi * gl, len: gl, midi: pitchMidi(q) + shift, part: pi, sound, program, vel: vel * 0.9 })));
                start += gl * ev.grace.length; l -= gl * ev.grace.length;
              }
              const arts = ev.art || [];
              for (const q of ev.notes) {
                const dr = part.inst === 'drumset' ? drumAt(q.step, q.oct) : null;
                const midi = part.inst === 'drumset' ? (dr ? dr.gm : 38) : pitchMidi(q) + shift;
                let nn = open.get(midi);
                if (nn) nn.len += l;
                else {
                  const accent = arts.some((a) => a === 'acc' || a === 'marc');
                  nn = { t: start + (ev.arp ? ev.notes.indexOf(q) * 20 : 0), len: l, midi, part: pi, sound, program, vel: Math.min(1, vel * (accent ? 1.25 : 1)), stacc: arts.includes('stacc') || arts.includes('stacciss'), ferm: arts.includes('ferm') };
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
  return { notes, tempos, order, starts, total: accT };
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

export class Player {
  constructor() { this.playing = false; }

  start(score, fromMeasure, onTick, onEnd) {
    this.stop();
    const c = ensureAudio();
    const tl = buildTimeline(score);
    const clock = makeClock(tl);
    let k0 = tl.order.indexOf(fromMeasure);
    if (k0 < 0) k0 = 0;
    const startTick = tl.starts[k0] || 0;
    const startSec = clock.sec(startTick);
    this.notes = tl.notes.filter((n) => n.t >= startTick);
    this.idx = 0;
    this.t0 = c.currentTime + 0.12;
    this.playing = true;
    const schedule = () => {
      const horizon = c.currentTime + 0.25;
      while (this.idx < this.notes.length) {
        const n = this.notes[this.idx];
        const when = this.t0 + clock.sec(n.t) - startSec;
        if (when > horizon) break;
        const dur = (clock.sec(n.t + n.len) - clock.sec(n.t)) * (n.stacc ? 0.45 : 0.95) * (n.ferm ? 1.8 : 1);
        playTone(n.midi, n.sound, when, Math.max(0.03, dur), n.vel);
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

  stop() {
    this.playing = false;
    clearInterval(this.timer);
    cancelAnimationFrame(this.raf);
    if (master && ctx) {
      const g = master.gain.value;
      master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.02);
      setTimeout(() => { master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setValueAtTime(g || 0.5, ctx.currentTime); }, 320);
    }
  }
}
