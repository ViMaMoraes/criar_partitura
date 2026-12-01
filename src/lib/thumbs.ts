// Miniaturas das partituras para a tela inicial.
import { renderScore } from './render.js';
import type { Score } from './types';
import { getThumb, setThumb } from './storage';

/** Gera o SVG da primeira página (topo) da partitura. */
export function makeThumb(score: Score): string {
  const tmp = document.createElement('div');
  tmp.style.cssText = 'position:absolute;left:-99999px;top:0;width:900px';
  document.body.appendChild(tmp);
  try {
    const lay = renderScore(tmp, score, { zoom: 1, width: 900 }) as unknown as { W: number; H: number; overlay: Element };
    lay.overlay.remove();
    const svg = tmp.querySelector('svg') as SVGSVGElement;
    const h = Math.min(lay.H, 1270); // proporção de uma folha A4
    svg.setAttribute('viewBox', `0 0 ${lay.W} ${h}`);
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    svg.removeAttribute('style');
    svg.setAttribute('preserveAspectRatio', 'xMidYMin slice');
    return svg.outerHTML;
  } finally {
    tmp.remove();
  }
}

export async function thumbFor(id: string, load: () => Promise<Score | null>): Promise<string> {
  const cached = await getThumb(id);
  if (cached) return cached;
  const s = await load();
  if (!s) return '';
  try {
    const svg = makeThumb(s);
    await setThumb(id, svg);
    return svg;
  } catch {
    return '';
  }
}
