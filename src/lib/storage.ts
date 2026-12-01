// Armazenamento local das partituras (no próprio aparelho).
import type { Score } from './types';

export interface LibEntry {
  title: string;
  composer?: string;
  updated: number;
  instruments?: string;
}

function get<T>(k: string, d: T): T {
  try {
    const v = localStorage.getItem(k);
    return v == null ? d : (JSON.parse(v) as T);
  } catch {
    return d;
  }
}
function set(k: string, v: unknown): boolean {
  try {
    localStorage.setItem(k, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
}

export const store = { get, set };

export function library(): Record<string, LibEntry> {
  return get<Record<string, LibEntry>>('mvcp-lib', {});
}

export function listScores(): (LibEntry & { id: string })[] {
  const lib = library();
  return Object.keys(lib)
    .map((id) => ({ id, ...lib[id] }))
    .sort((a, b) => b.updated - a.updated);
}

export function loadScore(id: string): Score | null {
  return get<Score | null>('mvcp-score-' + id, null);
}

/** Salva a partitura e atualiza a lista. Retorna false se não houver espaço. */
export function saveScore(score: Score): boolean {
  const lib = library();
  lib[score.id] = {
    title: score.title,
    composer: score.composer,
    updated: Date.now(),
    instruments: score.parts.map((p) => p.name).join(', '),
  };
  const ok = set('mvcp-score-' + score.id, score) && set('mvcp-lib', lib);
  set('mvcp-current', score.id);
  return ok;
}

export function deleteScore(id: string): void {
  const lib = library();
  delete lib[id];
  set('mvcp-lib', lib);
  try {
    localStorage.removeItem('mvcp-score-' + id);
    localStorage.removeItem('mvcp-thumb-' + id);
  } catch {
    /* sem acesso ao armazenamento */
  }
}

export function getThumb(id: string): string | null {
  try {
    return localStorage.getItem('mvcp-thumb-' + id);
  } catch {
    return null;
  }
}
export function setThumb(id: string, svg: string): void {
  try {
    localStorage.setItem('mvcp-thumb-' + id, svg);
  } catch {
    /* miniatura é opcional */
  }
}

/** Restaura um arquivo de backup; retorna quantas partituras entraram. */
export function restoreBackup(scores: Score[], uid: () => string): number {
  let n = 0;
  for (const sc of scores || []) {
    if (!sc || !sc.parts) continue;
    sc.id = sc.id || uid();
    if (saveScore(sc)) n++;
  }
  return n;
}
