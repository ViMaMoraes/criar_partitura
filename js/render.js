// Desenho da partitura com VexFlow + mapa de posições para clique/toque.
import { DUR_VF, evLen, measureLen, keyAlter, staffList, measureCount, diatonic, fromDiatonic, eventsWithTicks, staffFifths } from './model.js';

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
  const only = opts.only != null && score.parts[opts.only] ? opts.only : null;
  // pautas visíveis (g = índice global da pauta, usado na edição)
  const staves = staffList(score).map((x, g) => ({ ...x, g, fifths: staffFifths(score, x.part) })).filter((x) => only == null || x.p === only);
  const parts = only == null ? score.parts : [score.parts[only]];
  const nM = measureCount(score);
  const mlen = measureLen(score);
  const timeStr = `${score.timeNum}/${score.timeDen}`;
  const maxFifths = Math.max(...staves.map((x) => Math.abs(x.fifths)));

  const showNames = only == null;
  const longName = Math.max(0, ...parts.map((p) => p.name.length));
  const leftFirst = showNames ? 20 + Math.min(170, longName * 7.8 + 18) : 30;
  const leftOther = showNames ? 20 + Math.min(80, Math.max(0, ...parts.map((p) => p.abbr.length)) * 7 + 18) : 30;
  const right = 20;
  const begW = (m) => 38 + maxFifths * 10 + (m === 0 ? 30 : 0) + 6;

  // --- unidades: compasso normal ou pausa de vários compassos (só nas partes) ---
  const emptyMeasure = (m) => staves.every(({ staff }) => staff.measures[m].length === 1 && staff.measures[m][0].mr && !staff.measures[m][0].dyn && !staff.measures[m][0].harm);
  const units = [];
  for (let m = 0; m < nM; m++) {
    const prev = units[units.length - 1];
    if (opts.multiRest && emptyMeasure(m)) {
      if (prev && prev.mm) prev.ms.push(m); else units.push({ ms: [m], mm: true });
    } else units.push({ ms: [m], mm: false });
  }
  units.forEach((u) => { if (u.ms.length < 2) u.mm = false; });
  const unitW = (u) => (u.mm ? 130 : measureMinWidth(score, staves, u.ms[0]));

  // --- distribui em sistemas (linhas) ---
  const systems = [];
  let cur = null;
  for (const u of units) {
    let w = unitW(u) + (cur && cur.units.length ? 0 : begW(u.ms[0]));
    if (cur && cur.sum + w > cur.avail && cur.units.length) cur = null;
    if (!cur) {
      const left = systems.length === 0 ? leftFirst : leftOther;
      cur = { units: [], measures: [], widths: [], sum: 0, avail: W - left - right, left };
      systems.push(cur);
      w = unitW(u) + begW(u.ms[0]);
    }
    cur.units.push(u); cur.measures.push(...u.ms); cur.widths.push(w); cur.sum += w;
  }
  systems.forEach((s, i) => {
    const last = i === systems.length - 1;
    const f = !last || s.sum > s.avail * 0.55 ? s.avail / s.sum : Math.min(1.5, s.avail / s.sum);
    s.widths = s.widths.map((w) => w * f);
  });

  // --- posições verticais ---
  const hasLyrics = staves.map(({ staff }) => staff.measures.some((ms) => ms.some((e) => e.lyric)));
  const hasDyn = staves.map(({ staff }) => staff.measures.some((ms) => ms.some((e) => e.dyn)));
  let y = score.title || score.composer || only != null ? 120 : 30;
  for (const s of systems) {
    s.staffY = [];
    s.y0 = y;
    y += 30;
    staves.forEach(({ s: si, part }, li) => {
      s.staffY[li] = y;
      const nextSamePart = si < part.staves.length - 1;
      y += (nextSamePart ? 75 : 95) + (hasLyrics[li] ? 26 : 0) + (hasDyn[li] ? 14 : 0) + (hasLyrics[li] && hasDyn[li] ? 10 : 0);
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
  svg.insertBefore(svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: '#fff', stroke: 'none' }), svg.firstChild);

  // Cabeçalho
  const serif = 'Georgia, serif';
  if (score.title) svgEl('text', { x: W / 2, y: 50, 'text-anchor': 'middle', 'font-family': serif, 'font-size': 30, fill: '#111' }, svg).textContent = score.title;
  if (score.subtitle) svgEl('text', { x: W / 2, y: 76, 'text-anchor': 'middle', 'font-family': serif, 'font-size': 16, fill: '#333' }, svg).textContent = score.subtitle;
  if (score.composer) svgEl('text', { x: W - right, y: 100, 'text-anchor': 'end', 'font-family': serif, 'font-size': 14, fill: '#222' }, svg).textContent = score.composer;
  if (only != null) svgEl('text', { x: leftFirst, y: 40, 'font-family': serif, 'font-size': 17, 'font-weight': 'bold', fill: '#111' }, svg).textContent = parts[0].name;
  else if (score.lyricist) svgEl('text', { x: leftFirst, y: 100, 'font-family': serif, 'font-size': 13, fill: '#222' }, svg).textContent = score.lyricist;

  const layout = { W, H, zoom, boxes: [], systems, cols: [], svg, only };
  const seqRefs = staves.map(() => []); // para ligaduras
  const sel = opts.sel;
  const isSel = (g, m, t) => sel && sel.g === g && sel.m === m && sel.t === t;
  const inRange = (g, m) => opts.range && g >= opts.range.g0 && g <= opts.range.g1 && m >= opts.range.m0 && m <= opts.range.m1;

  systems.forEach((sys, si) => {
    let x = sys.left;
    const firstStaves = [];
    sys.units.forEach((u, k) => {
      const m = u.ms[0], mLast = u.ms[u.ms.length - 1];
      const w = sys.widths[k];
      const first = k === 0;
      const vstaves = staves.map(({ staff, fifths }, li) => {
        const st = new vf.Stave(x, sys.staffY[li], w);
        if (first) {
          if (staff.clef === 'treble8') st.addClef('treble', 'default', '8vb'); else st.addClef(vfClef(staff.clef));
          if (fifths) st.addKeySignature(KEY_NAMES[fifths + 7]);
        }
        if (m === 0) st.addTimeSignature(timeStr);
        if (mLast === nM - 1) st.setEndBarType(vf.Barline.type.END);
        if (first && li === 0 && m > 0) st.setMeasure(m + 1);
        return st;
      });
      if (first) firstStaves.push(...vstaves);
      const startX = Math.max(...vstaves.map((s) => s.getNoteStartX()));
      vstaves.forEach((s) => s.setNoteStartX(startX));
      vstaves.forEach((s) => s.setContext(ctx).draw());

      // conectores (chave do piano, colchete da grade)
      let gi = 0;
      parts.forEach((part) => {
        if (part.staves.length > 1) {
          const a = vstaves[gi], b = vstaves[gi + part.staves.length - 1];
          new vf.StaveConnector(a, b).setType(mLast === nM - 1 ? vf.StaveConnector.type.BOLD_DOUBLE_RIGHT : vf.StaveConnector.type.SINGLE_RIGHT).setContext(ctx).draw();
          if (first) new vf.StaveConnector(a, b).setType(vf.StaveConnector.type.BRACE).setContext(ctx).draw();
        }
        gi += part.staves.length;
      });
      if (first && vstaves.length > 1) {
        new vf.StaveConnector(vstaves[0], vstaves[vstaves.length - 1]).setType(vf.StaveConnector.type.SINGLE_LEFT).setContext(ctx).draw();
        if (parts.length > 1) new vf.StaveConnector(vstaves[0], vstaves[vstaves.length - 1]).setType(vf.StaveConnector.type.BRACKET).setContext(ctx).draw();
      }

      if (u.mm) {
        // pausa de vários compassos
        staves.forEach(({ g }, li) => {
          const mmr = new vf.MultiMeasureRest(u.ms.length, { number_of_measures: u.ms.length });
          if (inRange(g, m) || isSel(g, m, 0)) mmr.setStyle({ fillStyle: SEL, strokeStyle: SEL });
          mmr.setStave(vstaves[li]).setContext(ctx).draw();
          const ev = staves[li].staff.measures[m][0];
          layout.boxes.push({ g, m, x0: x, x1: x + w, startX, top: vstaves[li].getYForLine(0), bot: vstaves[li].getYForLine(4), clef: staves[li].staff.clef, fifths: staves[li].fifths, events: [{ t: 0, len: mlen, x: startX, ys: [], ev }] });
        });
        const col = { m, x0: x, x1: x + w, y0: vstaves[0].getYForLine(0) - 20, y1: vstaves[vstaves.length - 1].getYForLine(4) + 20, ticks: [[0, startX]], sys: si, mlen };
        u.ms.forEach((mm, j) => { layout.cols[mm] = { ...col, m: mm, x0: x + (w * j) / u.ms.length, x1: x + (w * (j + 1)) / u.ms.length, ticks: [[0, x + (w * j) / u.ms.length + 5]] }; });
        x += w;
        return;
      }

      // notas
      const voices = [], allBeams = [], perStaff = [];
      staves.forEach(({ staff, g, fifths }) => {
        const clef = vfClef(staff.clef);
        const accState = {};
        const evs = eventsWithTicks(staff.measures[m]);
        const notes = evs.map(({ ev, t }) => {
          let n;
          if (ev.rest) {
            n = new vf.StaveNote({ keys: [REST_KEY[staff.clef] || 'b/4'], duration: (ev.mr ? 'w' : DUR_VF[ev.dur] + 'd'.repeat(ev.dots)) + 'r', clef, align_center: !!ev.mr });
          } else {
            const keys = ev.notes.map((p) => `${p.step.toLowerCase()}/${p.oct}`);
            n = new vf.StaveNote({ keys, duration: DUR_VF[ev.dur] + 'd'.repeat(ev.dots), clef, auto_stem: true });
            ev.notes.forEach((p, idx) => {
              const kk = p.step + p.oct;
              const curA = kk in accState ? accState[kk] : keyAlter(p.step, fifths);
              if (p.alter !== curA) n.addModifier(new vf.Accidental(ACC[p.alter]), idx);
              accState[kk] = p.alter;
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
          if (isSel(g, m, t) || inRange(g, m)) {
            if (isSel(g, m, t) && sel.n != null && !ev.rest && ev.notes[sel.n]) n.setKeyStyle(sel.n, { fillStyle: SEL, strokeStyle: SEL });
            else n.setStyle({ fillStyle: SEL, strokeStyle: SEL });
          }
          return n;
        });
        const voice = new vf.Voice({ num_beats: score.timeNum, beat_value: score.timeDen }).setMode(vf.Voice.Mode.SOFT);
        voice.addTickables(notes);
        let beams = [];
        try { beams = vf.Beam.generateBeams(notes.filter((n, i) => !evs[i].ev.mr), { groups: vf.Beam.getDefaultBeamGroups(timeStr) }); } catch (e) { beams = []; }
        voices.push(voice); allBeams.push(...beams);
        perStaff.push({ notes, evs });
      });
      const width = Math.max(20, vstaves[0].getNoteEndX() - startX - 12);
      new vf.Formatter().format(voices, width);
      voices.forEach((v, li) => v.draw(ctx, vstaves[li]));
      allBeams.forEach((b) => b.setContext(ctx).draw());

      // dinâmicas e letra em linhas fixas abaixo da pauta
      perStaff.forEach(({ notes, evs }, li) => {
        const bot = vstaves[li].getYForLine(4);
        const g = staves[li].g;
        evs.forEach(({ ev, t }, i) => {
          if (!ev.dyn && !ev.lyric) return;
          let cx;
          try { cx = notes[i].getAbsoluteX() + notes[i].getGlyphWidth() / 2; } catch (e) { cx = startX; }
          const color = isSel(g, m, t) ? SEL : '#111';
          if (ev.dyn) svgEl('text', { x: cx, y: bot + 34, 'text-anchor': 'middle', 'font-family': 'Times New Roman, serif', 'font-style': 'italic', 'font-weight': 'bold', 'font-size': 17, fill: color }, svg).textContent = ev.dyn;
          if (ev.lyric) svgEl('text', { x: cx, y: bot + (hasDyn[li] ? 56 : 36), 'text-anchor': 'middle', 'font-family': 'Arial, sans-serif', 'font-size': 13, fill: color }, svg).textContent = ev.lyric;
        });
      });

      // mapa de posições
      const col = { m, x0: x, x1: x + w, y0: vstaves[0].getYForLine(0) - 20, y1: vstaves[vstaves.length - 1].getYForLine(4) + 20, ticks: [], sys: si, mlen };
      const tickX = new Map();
      perStaff.forEach(({ notes, evs }, li) => {
        layout.boxes.push({
          g: staves[li].g, m, x0: x, x1: x + w, startX, top: vstaves[li].getYForLine(0), bot: vstaves[li].getYForLine(4), clef: staves[li].staff.clef, fifths: staves[li].fifths,
          events: evs.map(({ ev, t, len }, i) => {
            let nx;
            try { nx = notes[i].getAbsoluteX(); } catch (e) { nx = startX; }
            if (ev.mr) nx = startX;
            if (!tickX.has(t)) tickX.set(t, nx);
            let ys = [];
            try { ys = notes[i].getYs(); } catch (e) { /* noop */ }
            seqRefs[li].push({ ev, note: notes[i], sys: si });
            return { t, len, x: nx, ys, ev };
          }),
        });
      });
      col.ticks = [...tickX.entries()].sort((a, b) => a[0] - b[0]);
      layout.cols[m] = col;
      x += w;
    });

    // nomes dos instrumentos (só na grade)
    if (showNames) {
      let g = 0;
      parts.forEach((part) => {
        const n = part.staves.length;
        const yTop = firstStaves[g].getYForLine(0), yBot = firstStaves[g + n - 1].getYForLine(4);
        svgEl('text', { x: sys.left - (n > 1 ? 24 : 18), y: (yTop + yBot) / 2 + 4, 'text-anchor': 'end', 'font-family': 'Arial, sans-serif', 'font-size': 12, fill: '#222' }, svg).textContent = si === 0 ? part.name : part.abbr;
        g += n;
      });
    }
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
