// Desenho da partitura com VexFlow + mapa de posições para clique/toque.
import { DUR_VF, evLen, measureLen, keyAlter, staffList, measureCount, diatonic, fromDiatonic, eventsWithTicks } from './model.js';

const VF = () => window.Vex.Flow;
const KEY_NAMES = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const REST_KEY = { treble: 'b/4', treble8: 'b/4', bass: 'd/3', alto: 'c/4', tenor: 'a/3', percussion: 'b/4' };
// Posição diatônica da linha superior de cada clave (escrita).
const TOP_DIA = { treble: 38, treble8: 38, bass: 26, alto: 32, tenor: 30, percussion: 38 };
const ACC = { '-2': 'bb', '-1': 'b', 0: 'n', 1: '#', 2: '##' };
const ART = { stacc: 'a.', acc: 'a>', ten: 'a-', marc: 'a^', ferm: 'a@a' };
const SEL = '#1a73e8';
const SVGNS = 'http://www.w3.org/2000/svg';

const vfClef = (c) => (c === 'treble8' ? 'treble' : c);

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

// Largura mínima de um compasso, baseada no evento mais "denso" entre as pautas.
function measureMinWidth(score, staves, m) {
  let w = 0;
  for (const { staff } of staves) {
    let sw = 0;
    for (const ev of staff.measures[m]) {
      if (ev.mr) { sw += 60; continue; }
      const base = ev.dur >= 960 ? 46 : ev.dur >= 480 ? 38 : ev.dur >= 240 ? 32 : 28;
      sw += base + (ev.dots ? 8 : 0) + (ev.notes.some((n) => n.alter) ? 10 : 0) + (ev.lyric ? Math.max(0, ev.lyric.length * 7 - base) : 0);
    }
    w = Math.max(w, sw);
  }
  return w + 24;
}

export function renderScore(el, score, opts) {
  const vf = VF();
  const zoom = opts.zoom || 1;
  const W = Math.max(560, Math.floor((opts.width || el.clientWidth || 900) / zoom));
  const staves = staffList(score);
  const nM = measureCount(score);
  const mlen = measureLen(score);
  const fifths = score.keyFifths;
  const timeStr = `${score.timeNum}/${score.timeDen}`;

  const names = score.parts.map((p) => p.name);
  const longName = Math.max(0, ...names.map((n) => n.length));
  const leftFirst = 20 + Math.min(170, longName * 7.8 + 18);
  const leftOther = 20 + Math.min(80, Math.max(0, ...score.parts.map((p) => p.abbr.length)) * 7 + 18);
  const right = 20;
  const begW = (first, m) => 38 + Math.abs(fifths) * 10 + (m === 0 ? 30 : 0) + 6;

  // --- distribui compassos em sistemas (linhas) ---
  const systems = [];
  let cur = null;
  for (let m = 0; m < nM; m++) {
    const avail = W - (systems.length === 0 ? leftFirst : leftOther) - right;
    const first = !cur || cur.measures.length === 0;
    let w = measureMinWidth(score, staves, m) + (first ? begW(true, m) : 0);
    if (cur && cur.sum + w > cur.avail && cur.measures.length) cur = null;
    if (!cur) {
      cur = { measures: [], widths: [], sum: 0, avail: W - (systems.length === 0 ? leftFirst : leftOther) - right, left: systems.length === 0 ? leftFirst : leftOther };
      systems.push(cur);
      w = measureMinWidth(score, staves, m) + begW(true, m);
    }
    cur.measures.push(m); cur.widths.push(w); cur.sum += w;
  }
  systems.forEach((s, i) => {
    const last = i === systems.length - 1;
    const f = !last || s.sum > s.avail * 0.55 ? s.avail / s.sum : Math.min(1.5, s.avail / s.sum);
    s.widths = s.widths.map((w) => w * f);
  });

  // --- posições verticais ---
  const hasLyrics = staves.map(({ staff }) => staff.measures.some((ms) => ms.some((e) => e.lyric)));
  const hasDyn = staves.map(({ staff }) => staff.measures.some((ms) => ms.some((e) => e.dyn)));
  let y = 0;
  const titleH = score.title || score.composer ? 120 : 30;
  y = titleH;
  for (const s of systems) {
    s.staffY = [];
    s.y0 = y;
    y += 30;
    staves.forEach(({ p, s: si, part }, g) => {
      s.staffY[g] = y;
      const nextSamePart = si < part.staves.length - 1;
      y += (nextSamePart ? 75 : 95) + (hasLyrics[g] ? 26 : 0) + (hasDyn[g] ? 14 : 0) + (hasLyrics[g] && hasDyn[g] ? 10 : 0);
    });
    y += 20;
    s.y1 = y;
  }
  const H = y + 30;

  el.innerHTML = '';
  const renderer = new vf.Renderer(el, vf.Renderer.Backends.SVG);
  renderer.resize(W, H);
  const ctx = renderer.getContext();
  const svg = el.querySelector('svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', W * zoom);
  svg.setAttribute('height', H * zoom);
  svg.style.width = W * zoom + 'px';
  svg.style.height = H * zoom + 'px';
  svg.classList.add('score-svg');

  // Fundo branco (papel)
  const bg = svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: '#fff' });
  svg.insertBefore(bg, svg.firstChild);

  // Título / compositor
  if (score.title) svgEl('text', { x: W / 2, y: 50, 'text-anchor': 'middle', 'font-family': 'Georgia, serif', 'font-size': 30, fill: '#111' }, svg).textContent = score.title;
  if (score.subtitle) svgEl('text', { x: W / 2, y: 76, 'text-anchor': 'middle', 'font-family': 'Georgia, serif', 'font-size': 16, fill: '#333' }, svg).textContent = score.subtitle;
  if (score.composer) svgEl('text', { x: W - right, y: 100, 'text-anchor': 'end', 'font-family': 'Georgia, serif', 'font-size': 14, fill: '#222' }, svg).textContent = score.composer;
  if (score.lyricist) svgEl('text', { x: leftFirst, y: 100, 'font-family': 'Georgia, serif', 'font-size': 13, fill: '#222' }, svg).textContent = score.lyricist;

  const layout = { W, H, zoom, boxes: [], systems, cols: [], svg };
  const seqRefs = staves.map(() => []); // para ligaduras
  const sel = opts.sel;

  systems.forEach((sys, si) => {
    let x = sys.left;
    const firstStaves = [];
    sys.measures.forEach((m, k) => {
      const w = sys.widths[k];
      const first = k === 0;
      const vstaves = staves.map(({ staff }, g) => {
        const st = new vf.Stave(x, sys.staffY[g], w);
        if (first) {
          if (staff.clef === 'treble8') st.addClef('treble', 'default', '8vb'); else st.addClef(vfClef(staff.clef));
          if (fifths) st.addKeySignature(KEY_NAMES[fifths + 7]);
        }
        if (m === 0) st.addTimeSignature(timeStr);
        if (m === nM - 1) st.setEndBarType(vf.Barline.type.END);
        if (first && g === 0 && m > 0) st.setMeasure(m + 1);
        return st;
      });
      if (first) firstStaves.push(...vstaves);
      // alinha o início das notas
      const startX = Math.max(...vstaves.map((s) => s.getNoteStartX()));
      vstaves.forEach((s) => s.setNoteStartX(startX));
      vstaves.forEach((s) => s.setContext(ctx).draw());

      // conectores de barra dentro de cada instrumento (ex.: piano)
      let gi = 0;
      score.parts.forEach((part) => {
        if (part.staves.length > 1) {
          const a = vstaves[gi], b = vstaves[gi + part.staves.length - 1];
          new vf.StaveConnector(a, b).setType(m === nM - 1 ? vf.StaveConnector.type.BOLD_DOUBLE_RIGHT : vf.StaveConnector.type.SINGLE_RIGHT).setContext(ctx).draw();
          if (first) new vf.StaveConnector(a, b).setType(vf.StaveConnector.type.BRACE).setContext(ctx).draw();
        }
        gi += part.staves.length;
      });
      if (first && vstaves.length > 1) {
        new vf.StaveConnector(vstaves[0], vstaves[vstaves.length - 1]).setType(vf.StaveConnector.type.SINGLE_LEFT).setContext(ctx).draw();
        if (score.parts.length > 1) new vf.StaveConnector(vstaves[0], vstaves[vstaves.length - 1]).setType(vf.StaveConnector.type.BRACKET).setContext(ctx).draw();
      }

      // notas
      const voices = [], allBeams = [], perStaff = [];
      staves.forEach(({ staff }, g) => {
        const clef = vfClef(staff.clef);
        const accState = {};
        const evs = eventsWithTicks(staff.measures[m]);
        const notes = evs.map(({ ev, t }, i) => {
          let n;
          if (ev.rest) {
            n = new vf.StaveNote({ keys: [REST_KEY[staff.clef] || 'b/4'], duration: (ev.mr ? 'w' : DUR_VF[ev.dur] + 'd'.repeat(ev.dots)) + 'r', clef, align_center: !!ev.mr });
          } else {
            const keys = ev.notes.map((p) => `${p.step.toLowerCase()}/${p.oct}`);
            n = new vf.StaveNote({ keys, duration: DUR_VF[ev.dur] + 'd'.repeat(ev.dots), clef, auto_stem: true });
            ev.notes.forEach((p, idx) => {
              const k = p.step + p.oct;
              const curA = k in accState ? accState[k] : keyAlter(p.step, fifths);
              if (p.alter !== curA) n.addModifier(new vf.Accidental(ACC[p.alter]), idx);
              accState[k] = p.alter;
            });
            (ev.art || []).forEach((a) => {
              if (!ART[a]) return;
              const art = new vf.Articulation(ART[a]);
              if (a === 'ferm') art.setPosition(vf.Modifier.Position.ABOVE);
              n.addModifier(art, 0);
            });
          }
          if (ev.dots && !ev.mr) vf.Dot.buildAndAttach([n], { all: true });
          if (ev.harm) n.addModifier(new vf.Annotation(ev.harm).setFont('Arial', 14, 'bold').setVerticalJustification(vf.Annotation.VerticalJustify.TOP), 0);

          // destaque de seleção
          const selected = sel && sel.g === g && sel.m === m && sel.t === t;
          const inRange = opts.range && g >= opts.range.g0 && g <= opts.range.g1 && m >= opts.range.m0 && m <= opts.range.m1;
          if (selected || inRange) {
            if (selected && sel.n != null && !ev.rest && ev.notes[sel.n]) n.setKeyStyle(sel.n, { fillStyle: SEL, strokeStyle: SEL });
            else n.setStyle({ fillStyle: SEL, strokeStyle: SEL });
          }
          return n;
        });
        const voice = new vf.Voice({ num_beats: score.timeNum, beat_value: score.timeDen }).setMode(vf.Voice.Mode.SOFT);
        voice.addTickables(notes);
        let beams = [];
        try { beams = vf.Beam.generateBeams(notes.filter((n, i) => !evs[i].ev.mr), { groups: vf.Beam.getDefaultBeamGroups(timeStr) }); } catch (e) { beams = []; }
        voices.push(voice); allBeams.push(...beams);
        perStaff.push({ notes, evs, voice });
      });
      const width = Math.max(20, vstaves[0].getNoteEndX() - startX - 12);
      new vf.Formatter().format(voices, width);
      voices.forEach((v, g) => v.draw(ctx, vstaves[g]));
      allBeams.forEach((b) => b.setContext(ctx).draw());

      // dinâmicas e letra em linhas fixas abaixo da pauta (como no MuseScore)
      perStaff.forEach(({ notes, evs }, g) => {
        const bot = vstaves[g].getYForLine(4);
        evs.forEach(({ ev, t }, i) => {
          if (!ev.dyn && !ev.lyric) return;
          let cx;
          try { cx = notes[i].getAbsoluteX() + notes[i].getGlyphWidth() / 2; } catch (e) { cx = startX; }
          const selected = sel && sel.g === g && sel.m === m && sel.t === t;
          const color = selected ? SEL : '#111';
          if (ev.dyn) svgEl('text', { x: cx, y: bot + 34, 'text-anchor': 'middle', 'font-family': 'Times New Roman, serif', 'font-style': 'italic', 'font-weight': 'bold', 'font-size': 17, fill: color }, svg).textContent = ev.dyn;
          if (ev.lyric) svgEl('text', { x: cx, y: bot + (hasDyn[g] ? 56 : 36), 'text-anchor': 'middle', 'font-family': 'Arial, sans-serif', 'font-size': 13, fill: color }, svg).textContent = ev.lyric;
        });
      });

      // mapa de posições
      const col = { m, x0: x, x1: x + w, y0: vstaves[0].getYForLine(0) - 20, y1: vstaves[vstaves.length - 1].getYForLine(4) + 20, ticks: [], sys: si };
      const tickX = new Map();
      perStaff.forEach(({ notes, evs }, g) => {
        const box = {
          g, m, x0: x, x1: x + w, startX, top: vstaves[g].getYForLine(0), bot: vstaves[g].getYForLine(4), clef: staves[g].staff.clef,
          events: evs.map(({ ev, t, len }, i) => {
            let nx;
            try { nx = notes[i].getAbsoluteX(); } catch (e) { nx = startX; }
            if (ev.mr) nx = startX;
            if (!tickX.has(t)) tickX.set(t, nx);
            let ys = [];
            try { ys = notes[i].getYs(); } catch (e) { /* noop */ }
            seqRefs[g].push({ ev, note: notes[i], sys: si });
            return { t, len, x: nx, ys, ev };
          }),
        };
        layout.boxes.push(box);
      });
      col.ticks = [...tickX.entries()].sort((a, b) => a[0] - b[0]);
      col.mlen = mlen;
      layout.cols[m] = col;
      x += w;
    });

    // nomes dos instrumentos
    let g = 0;
    score.parts.forEach((part) => {
      const n = part.staves.length;
      const yTop = firstStaves[g].getYForLine(0), yBot = firstStaves[g + n - 1].getYForLine(4);
      const label = si === 0 ? part.name : part.abbr;
      const tx = svgEl('text', { x: sys.left - (n > 1 ? 24 : 18), y: (yTop + yBot) / 2 + 4, 'text-anchor': 'end', 'font-family': 'Arial, sans-serif', 'font-size': 12, fill: '#222' }, svg);
      tx.textContent = label;
      g += n;
    });
  });

  // ligaduras de prolongamento
  seqRefs.forEach((seq) => {
    for (let i = 0; i < seq.length - 1; i++) {
      const a = seq[i], b = seq[i + 1];
      if (!a.ev.tie || a.ev.rest || b.ev.rest) continue;
      const fi = [], li = [];
      a.ev.notes.forEach((p, ia) => {
        const ib = b.ev.notes.findIndex((q) => q.step === p.step && q.oct === p.oct);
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
  let ev = best.events[0];
  for (const e of best.events) if (e.x <= x + 10) ev = e;
  return { box: best, ev };
}

export function findBox(layout, g, m) {
  return layout.boxes.find((b) => b.g === g && b.m === m) || null;
}

export function drawCursor(layout, g, m, t) {
  const b = findBox(layout, g, m);
  if (!b) return null;
  const e = b.events.find((x) => x.t === t);
  const x = e ? e.x - 6 : b.x1 - 14;
  const r = svgEl('rect', { x, y: b.top - 14, width: 24, height: b.bot - b.top + 28, rx: 4, fill: 'rgba(26,115,232,0.18)', stroke: SEL, 'stroke-width': 1.5, class: 'cursor' }, layout.overlay);
  return r;
}

export function drawShadow(layout, hit, pitch, rest) {
  let g = layout.overlay.querySelector('.shadow');
  if (g) g.remove();
  if (!hit) return;
  g = svgEl('g', { class: 'shadow' }, layout.overlay);
  const x = hit.ev.x + 6;
  if (rest) { svgEl('rect', { x: x - 5, y: hit.box.top + 12, width: 10, height: 16, fill: 'rgba(26,115,232,.5)' }, g); return; }
  const y = yForPitch(hit.box.clef, hit.box.top, pitch);
  // linhas suplementares
  for (let ly = hit.box.top - 10; ly >= y - 1; ly -= 10) svgEl('line', { x1: x - 10, x2: x + 10, y1: ly, y2: ly, stroke: 'rgba(26,115,232,.6)', 'stroke-width': 1.3 }, g);
  for (let ly = hit.box.bot + 10; ly <= y + 1; ly += 10) svgEl('line', { x1: x - 10, x2: x + 10, y1: ly, y2: ly, stroke: 'rgba(26,115,232,.6)', 'stroke-width': 1.3 }, g);
  svgEl('ellipse', { cx: x, cy: y, rx: 6.5, ry: 4.6, transform: `rotate(-20 ${x} ${y})`, fill: 'rgba(26,115,232,.55)' }, g);
}

export function drawPlayhead(layout, m, tick) {
  let line = layout.overlay.querySelector('.playhead');
  const col = layout.cols[m];
  if (!col) { if (line) line.remove(); return null; }
  let x = col.ticks.length ? col.ticks[0][1] : col.x0;
  let prev = col.ticks[0] || [0, col.x0];
  let next = null;
  for (const tk of col.ticks) { if (tk[0] <= tick) prev = tk; else { next = tk; break; } }
  const nx = next ? next[1] : col.x1 - 10;
  const nt = next ? next[0] : col.mlen;
  x = prev[1] + (nx - prev[1]) * Math.min(1, (tick - prev[0]) / Math.max(1, nt - prev[0]));
  if (!line) line = svgEl('rect', { class: 'playhead', width: 3, fill: 'rgba(0,160,90,.75)', rx: 1.5 }, layout.overlay);
  line.setAttribute('x', x);
  line.setAttribute('y', col.y0);
  line.setAttribute('height', col.y1 - col.y0);
  return { x, y: col.y0 };
}
