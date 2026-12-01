// Armazenamento das partituras no aparelho (IndexedDB) + preferências (localStorage).
import type { Score } from './types';
import { db } from './db';

export interface LibEntry {
  id: string;
  title: string;
  composer?: string;
  updated: number;
  instruments?: string;
}

interface Stored {
  score: Score;
  updated: number;
}

// ---------- preferências pequenas (zoom, painéis…) continuam no localStorage ----------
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

// ---------- avisos de mudança (usados pela sincronização com o Drive) ----------
type Listener = (id: string, kind: 'saved' | 'deleted') => void;
const listeners: Listener[] = [];
export function onChange(fn: Listener): void {
  listeners.push(fn);
}
const emit = (id: string, kind: 'saved' | 'deleted') => listeners.forEach((f) => f(id, kind));

// ---------- migração do localStorage (versões antigas do app) ----------
let ready: Promise<void> | null = null;
export function init(): Promise<void> {
  if (ready) return ready;
  ready = (async () => {
    // pede ao navegador para não apagar os dados sozinho
    try {
      if (navigator.storage && navigator.storage.persist) await navigator.storage.persist();
    } catch {
      /* nem todo navegador permite */
    }
    if (get('mvcp-migrated-idb', false)) return;
    const lib = get<Record<string, { updated: number }>>('mvcp-lib', {});
    for (const id of Object.keys(lib)) {
      const s = get<Score | null>('mvcp-score-' + id, null);
      if (s && s.parts && !(await db.get('scores', id))) {
        await db.set('scores', id, { score: s, updated: lib[id].updated || Date.now() } satisfies Stored);
      }
    }
    // os dados antigos ficam no localStorage como cópia de segurança
    set('mvcp-migrated-idb', true);
  })();
  return ready;
}

export async function listScores(): Promise<LibEntry[]> {
  await init();
  const ids = await db.keys('scores');
  const out: LibEntry[] = [];
  for (const id of ids) {
    const r = await db.get<Stored>('scores', id);
    if (!r) continue;
    out.push({ id, title: r.score.title, composer: r.score.composer, updated: r.updated, instruments: r.score.parts.map((p) => p.name).join(', ') });
  }
  return out.sort((a, b) => b.updated - a.updated);
}

export async function loadScore(id: string): Promise<Score | null> {
  await init();
  const r = await db.get<Stored>('scores', id);
  return r ? r.score : null;
}
export async function scoreUpdated(id: string): Promise<number> {
  const r = await db.get<Stored>('scores', id);
  return r ? r.updated : 0;
}

/** Salva a partitura. "updated" permite manter a data de uma versão baixada do Drive. */
export async function saveScore(score: Score, updated = Date.now(), silent = false): Promise<boolean> {
  await init();
  try {
    await db.set('scores', score.id, { score: JSON.parse(JSON.stringify(score)), updated } satisfies Stored);
    set('mvcp-current', score.id);
    if (!silent) emit(score.id, 'saved');
    return true;
  } catch {
    return false;
  }
}

export async function deleteScore(id: string): Promise<void> {
  await init();
  await db.del('scores', id);
  await db.del('thumbs', id);
  try {
    localStorage.removeItem('mvcp-score-' + id);
    const lib = get<Record<string, unknown>>('mvcp-lib', {});
    delete lib[id];
    set('mvcp-lib', lib);
  } catch {
    /* noop */
  }
  emit(id, 'deleted');
}

export const getThumb = (id: string) => db.get<string>('thumbs', id).then((x) => x || null).catch(() => null);
export const setThumb = (id: string, svg: string) => db.set('thumbs', id, svg).catch(() => undefined);
export const dropThumb = (id: string) => db.del('thumbs', id).catch(() => undefined);

/** Restaura um arquivo de backup; retorna quantas partituras entraram. */
export async function restoreBackup(scores: Score[], uid: () => string): Promise<number> {
  let n = 0;
  for (const sc of scores || []) {
    if (!sc || !sc.parts) continue;
    sc.id = sc.id || uid();
    if (await saveScore(sc)) n++;
  }
  return n;
}

/** Todas as partituras (para o backup completo). */
export async function allScores(): Promise<Score[]> {
  const list = await listScores();
  const out: Score[] = [];
  for (const e of list) {
    const s = await loadScore(e.id);
    if (s) out.push(s);
  }
  return out;
}

// metadados da sincronização
export const meta = {
  get: <T>(k: string) => db.get<T>('meta', k),
  set: (k: string, v: unknown) => db.set('meta', k, v),
  del: (k: string) => db.del('meta', k),
};
