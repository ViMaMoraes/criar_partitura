// Sintetizador simples (Web Audio) e reprodução da partitura.
import { pitchMidi, evLen, measureLen } from './model.js';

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

export function playTone(midi, sound = 'piano', when = 0, dur = 0.4, vel = 0.75) {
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

// Lista de notas a tocar (com ligaduras somadas).
export function buildTimeline(score) {
  const mlen = measureLen(score);
  const out = [];
  score.parts.forEach((part, pi) => {
    for (const staff of part.staves) {
      let vel = DYN_VEL.mf;
      const open = new Map(); // midi -> nota em andamento (ligada)
      staff.measures.forEach((meas, m) => {
        let t = m * mlen;
        for (const ev of meas) {
          const len = evLen(ev);
          if (ev.dyn && DYN_VEL[ev.dyn]) vel = DYN_VEL[ev.dyn];
          if (!ev.rest) {
            const next = new Map();
            for (const p of ev.notes) {
              const midi = pitchMidi(p) + (part.transpose || 0);
              let n = open.get(midi);
              if (n) n.len += len;
              else {
                const stacc = (ev.art || []).includes('stacc');
                const accent = (ev.art || []).some((a) => a === 'acc' || a === 'marc');
                n = { t, len, midi, part: pi, sound: part.sound, vel: Math.min(1, vel * (accent ? 1.25 : 1)), stacc, ferm: (ev.art || []).includes('ferm') };
                out.push(n);
              }
              if (ev.tie) next.set(midi, n);
            }
            open.clear();
            next.forEach((v, k) => open.set(k, v));
          } else open.clear();
          t += len;
        }
      });
    }
  });
  out.sort((a, b) => a.t - b.t);
  return out;
}

export class Player {
  constructor() { this.playing = false; }

  start(score, fromMeasure, onTick, onEnd) {
    this.stop();
    const c = ensureAudio();
    const mlen = measureLen(score);
    const nM = score.parts[0].staves[0].measures.length;
    const startTick = fromMeasure * mlen;
    const endTick = nM * mlen;
    const spt = 60 / (score.tempo * 480); // segundos por tick (andamento em semínimas por minuto)
    this.notes = buildTimeline(score).filter((n) => n.t >= startTick);
    this.idx = 0;
    this.t0 = c.currentTime + 0.12;
    this.startTick = startTick;
    this.spt = spt;
    this.playing = true;
    const schedule = () => {
      const horizon = c.currentTime + 0.25;
      while (this.idx < this.notes.length) {
        const n = this.notes[this.idx];
        const when = this.t0 + (n.t - startTick) * spt;
        if (when > horizon) break;
        let dur = n.len * spt * (n.stacc ? 0.45 : 0.95) * (n.ferm ? 1.8 : 1);
        playTone(n.midi, n.sound, when, dur, n.vel);
        this.idx++;
      }
    };
    schedule();
    this.timer = setInterval(schedule, 40);
    const frame = () => {
      if (!this.playing) return;
      const tick = startTick + (c.currentTime - this.t0) / spt;
      if (tick >= endTick) { this.stop(); onEnd && onEnd(); return; }
      if (tick >= startTick) onTick && onTick(Math.floor(tick / mlen), tick % mlen);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  stop() {
    this.playing = false;
    clearInterval(this.timer);
    cancelAnimationFrame(this.raf);
    if (master && ctx) {
      // corta o som rapidamente
      const g = master.gain.value;
      master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.02);
      setTimeout(() => { master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setValueAtTime(g || 0.5, ctx.currentTime); }, 320);
    }
  }
}
