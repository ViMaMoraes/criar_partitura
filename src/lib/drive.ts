// Sincronização com uma pasta do Google Drive ("MVCriaPartitura").
// Usa o login do Google no navegador (sem servidor) e só acessa os arquivos criados pelo app (escopo drive.file).
import type { Score } from './types';
import { listScores, loadScore, saveScore, scoreUpdated, onChange, meta, store, dropThumb } from './storage';
import { uid } from './model';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER = 'MVCriaPartitura';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

export type DriveState =
  | 'off' // não configurado
  | 'needs-auth' // configurado, precisa tocar para (re)conectar
  | 'syncing'
  | 'ok'
  | 'offline'
  | 'error';

export interface DriveStatus {
  state: DriveState;
  lastSync: number | null;
  pending: number;
  message: string;
}

interface SyncMeta {
  fileId: string;
  /** "updated" local que foi enviado/baixado na última sincronização */
  synced: number;
}

const listeners: ((s: DriveStatus) => void)[] = [];
let status: DriveStatus = { state: 'off', lastSync: store.get<number | null>('mvcp-drive-last', null), pending: 0, message: '' };
const setStatus = (p: Partial<DriveStatus>) => {
  status = { ...status, ...p };
  listeners.forEach((f) => f(status));
};
export const onStatus = (f: (s: DriveStatus) => void) => {
  listeners.push(f);
  f(status);
  return () => listeners.splice(listeners.indexOf(f), 1);
};
export const getStatus = () => status;

// ---------- configuração ----------
// ID do cliente: o colado neste aparelho, ou o fixo do site (variável VITE_GOOGLE_CLIENT_ID no build do Cloudflare)
// limpa espaços, aspas e quebras de linha que vêm junto ao copiar/colar
export const cleanClientId = (v: string) => (v || '').replace(/[\s"'`]/g, '');
export const isValidClientId = (v: string) => /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(cleanClientId(v));
export const SITE_CLIENT_ID: string = isValidClientId(import.meta.env.VITE_GOOGLE_CLIENT_ID || '') ? cleanClientId(import.meta.env.VITE_GOOGLE_CLIENT_ID) : '';
// o ID fixo do site vale mais que um ID antigo (talvez errado) colado no aparelho
export const getClientId = () => SITE_CLIENT_ID || store.get<string>('mvcp-drive-client', '');
export const setClientId = (id: string) => store.set('mvcp-drive-client', cleanClientId(id));
export const isEnabled = () => !!getClientId() && store.get('mvcp-drive-on', false);

// ---------- login (Google Identity Services) ----------
interface TokenResponse { access_token?: string; expires_in?: number; error?: string }
interface GTokenClient { requestAccessToken: (o?: { prompt?: string }) => void; callback: (r: TokenResponse) => void }
type GoogleNS = { accounts: { oauth2: { initTokenClient: (o: Record<string, unknown>) => GTokenClient; revoke: (t: string, cb?: () => void) => void } } };
declare global { interface Window { google?: GoogleNS } }

let gisPromise: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { gisPromise = null; reject(new Error('Não foi possível carregar o login do Google (sem internet?)')); };
    document.head.appendChild(s);
  });
  return gisPromise;
}

const tokenValid = () => {
  const t = store.get<{ v: string; exp: number } | null>('mvcp-drive-token', null);
  return t && t.exp > Date.now() + 60_000 ? t.v : null;
};

// ---------- login por redirecionamento (tablet/celular e app instalado) ----------
// No app instalado no Android a janelinha do Google abre numa aba separada que não consegue
// devolver o login ao app. Por isso, nesses casos, a própria página vai ao Google e volta.
export const REDIRECT_URI = location.origin + location.pathname.replace(/[^/]*$/, '');
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
const mobile = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
// modo do login: 'redirect' (vai à página do Google e volta), 'popup' (janelinha) ou automático
export const usesRedirect = () => {
  const m = store.get<string | boolean>('mvcp-drive-redirect', '');
  if (m === 'popup') return false;
  if (m === 'redirect' || m === true) return true;
  return standalone() || mobile();
};
export function setUseRedirect(v: boolean): void { store.set('mvcp-drive-redirect', v ? 'redirect' : 'popup'); }
/** ID do cliente encurtado, para conferir com o Google Cloud. */
export const clientIdHint = () => { const id = getClientId(); return id ? id.split('.apps.')[0] : '(nenhum)'; };

function connectByRedirect(): void {
  const st = Math.random().toString(36).slice(2) + Date.now().toString(36);
  sessionStorage.setItem('mvcp-drive-state', st);
  store.set('mvcp-drive-state', st);
  beforeLeave.forEach((f) => { try { f(); } catch { /* noop */ } });
  const p = new URLSearchParams({
    client_id: getClientId(),
    redirect_uri: REDIRECT_URI,
    response_type: 'token',
    scope: SCOPE,
    include_granted_scopes: 'true',
    state: st,
    prompt: store.get('mvcp-drive-on', false) ? 'select_account' : 'consent',
  });
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p.toString());
}
const beforeLeave: (() => void)[] = [];
/** Chamado antes de sair para a página do Google (o editor salva o que estiver aberto). */
export function onBeforeLeave(fn: () => void): void { beforeLeave.push(fn); }

/** Volta do Google: lê o acesso que veio no endereço (#access_token=…). */
function readRedirectResult(): boolean {
  const h = location.hash;
  if (!h || !/(access_token|error)=/.test(h)) return false;
  const p = new URLSearchParams(h.slice(1));
  const expected = sessionStorage.getItem('mvcp-drive-state') || store.get<string>('mvcp-drive-state', '');
  history.replaceState(null, '', location.pathname + location.search); // tira o token do endereço
  if (!p.get('state') || p.get('state') !== expected) return false;
  sessionStorage.removeItem('mvcp-drive-state');
  store.set('mvcp-drive-state', '');
  const tok = p.get('access_token');
  if (tok) {
    store.set('mvcp-drive-token', { v: tok, exp: Date.now() + (+(p.get('expires_in') || 3600)) * 1000 });
    store.set('mvcp-drive-on', true);
    setStatus({ state: 'ok', message: '' });
    return true;
  }
  const err = p.get('error') || '';
  setStatus({ state: 'needs-auth', message: err === 'access_denied' ? 'Login cancelado' : 'O Google recusou o login (' + err + ')' });
  return false;
}

/** Conecta (abre a janela do Google). Precisa ser chamado a partir de um toque do usuário. */
export async function connect(): Promise<boolean> {
  const clientId = getClientId();
  if (!clientId) throw new Error('Cole o ID do cliente do Google primeiro');
  if (usesRedirect()) { connectByRedirect(); return new Promise(() => { /* a página vai para o Google */ }); }
  await loadGis();
  return new Promise((resolve) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (r: TokenResponse) => {
        if (r.access_token) {
          store.set('mvcp-drive-token', { v: r.access_token, exp: Date.now() + (r.expires_in || 3600) * 1000 });
          store.set('mvcp-drive-on', true);
          setStatus({ state: 'ok', message: '' });
          resolve(true);
          syncNow();
        } else {
          setStatus({ state: 'needs-auth', message: 'Login cancelado' });
          resolve(false);
        }
      },
      error_callback: () => {
        setStatus({ state: 'needs-auth', message: 'Login cancelado ou bloqueado' });
        resolve(false);
      },
    });
    client.requestAccessToken({ prompt: store.get('mvcp-drive-on', false) ? '' : 'consent' });
  });
}

export function disconnect(): void {
  const t = tokenValid();
  if (t && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(t);
  store.set('mvcp-drive-token', null);
  store.set('mvcp-drive-on', false);
  setStatus({ state: 'off', message: '' });
}

// ---------- chamadas à API do Drive ----------
class AuthError extends Error {}
async function api(url: string, init: RequestInit = {}): Promise<Response> {
  const token = tokenValid();
  if (!token) throw new AuthError('token');
  const r = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: 'Bearer ' + token } });
  if (r.status === 401 || r.status === 403) {
    if (r.status === 401) store.set('mvcp-drive-token', null);
    throw new AuthError(String(r.status));
  }
  if (!r.ok) throw new Error(`Drive respondeu ${r.status}`);
  return r;
}
const q = (s: string) => encodeURIComponent(s);

async function folderId(): Promise<string> {
  const cached = await meta.get<string>('drive-folder');
  if (cached) {
    try {
      const r = await api(`${API}/files/${cached}?fields=id,trashed`);
      const j = await r.json();
      if (!j.trashed) return cached;
    } catch (e) {
      if (e instanceof AuthError) throw e;
    }
  }
  const r = await api(`${API}/files?q=${q(`name='${FOLDER}' and mimeType='application/vnd.google-apps.folder' and trashed=false`)}&fields=files(id)&spaces=drive`);
  const j = await r.json();
  let id: string = j.files && j.files[0] && j.files[0].id;
  if (!id) {
    const c = await api(`${API}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: FOLDER, mimeType: 'application/vnd.google-apps.folder' }) });
    id = (await c.json()).id;
  }
  await meta.set('drive-folder', id);
  return id;
}

interface RemoteFile { id: string; name: string; modifiedTime: string; appProperties?: { mvcpId?: string; updated?: string } }
async function listRemote(folder: string): Promise<RemoteFile[]> {
  const out: RemoteFile[] = [];
  let page = '';
  do {
    const r = await api(`${API}/files?q=${q(`'${folder}' in parents and trashed=false`)}&fields=nextPageToken,files(id,name,modifiedTime,appProperties)&pageSize=1000${page ? '&pageToken=' + page : ''}`);
    const j = await r.json();
    out.push(...(j.files || []));
    page = j.nextPageToken || '';
  } while (page);
  return out;
}

const safe = (s: string) => (s || 'Sem título').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Sem título';
function multipart(metaObj: object, content: string): { body: string; type: string } {
  const b = 'mvcp' + Math.random().toString(36).slice(2);
  const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metaObj)}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${b}--`;
  return { body, type: `multipart/related; boundary=${b}` };
}

async function push(score: Score, updated: number, folder: string, fileId?: string): Promise<string> {
  const m: Record<string, unknown> = { name: safe(score.title) + '.mvcp', mimeType: 'application/json', appProperties: { mvcpId: score.id, updated: String(updated) } };
  if (!fileId) m.parents = [folder];
  const { body, type } = multipart(m, JSON.stringify(score));
  const r = await api(`${UPLOAD}/files${fileId ? '/' + fileId : ''}?uploadType=multipart&fields=id`, { method: fileId ? 'PATCH' : 'POST', headers: { 'Content-Type': type }, body });
  return (await r.json()).id;
}

async function pull(fileId: string): Promise<Score | null> {
  const r = await api(`${API}/files/${fileId}?alt=media`);
  const s = await r.json();
  return s && s.parts ? (s as Score) : null;
}

// ---------- sincronização ----------
let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;
const dirty = new Set<string>();
const trashQueue = (): string[] => store.get<string[]>('mvcp-drive-trash', []);

/** Agenda um envio (chamado a cada salvamento). */
export function schedule(delay = 4000): void {
  if (!isEnabled()) return;
  setStatus({ pending: dirty.size });
  clearTimeout(timer);
  timer = setTimeout(() => syncNow(), delay);
}

export function syncNow(): Promise<void> {
  if (!isEnabled()) { setStatus({ state: getClientId() ? 'needs-auth' : 'off' }); return Promise.resolve(); }
  if (running) { again = true; return running; }
  running = doSync().finally(() => {
    running = null;
    if (again) { again = false; syncNow(); }
  });
  return running;
}

async function doSync(): Promise<void> {
  if (!navigator.onLine) { setStatus({ state: 'offline', message: 'Sem internet: envia quando voltar' }); return; }
  if (!tokenValid()) { setStatus({ state: 'needs-auth', message: 'Toque para continuar sincronizando' }); return; }
  setStatus({ state: 'syncing', message: '' });
  try {
    const folder = await folderId();
    // exclusões pendentes vão para a lixeira do Drive (recuperável por 30 dias)
    const trash = trashQueue();
    for (const fid of [...trash]) {
      try { await api(`${API}/files/${fid}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); } catch (e) { if (e instanceof AuthError) throw e; }
      store.set('mvcp-drive-trash', trashQueue().filter((x) => x !== fid));
    }
    const remote = await listRemote(folder);
    const byId = new Map<string, RemoteFile>();
    // arquivos repetidos da mesma partitura (versões antigas do app): fica um só, o resto vai para a lixeira
    const groups = new Map<string, RemoteFile[]>();
    for (const f of remote) { const id = f.appProperties?.mvcpId; if (id) groups.set(id, [...(groups.get(id) || []), f]); }
    for (const [id, list] of groups) {
      let keep = list[0];
      if (list.length > 1) {
        const sm0 = await meta.get<SyncMeta>('sync:' + id);
        keep = list.find((f) => sm0 && f.id === sm0.fileId) || [...list].sort((a, b) => +(b.appProperties?.updated || 0) - +(a.appProperties?.updated || 0) || Date.parse(b.modifiedTime) - Date.parse(a.modifiedTime))[0];
        for (const f of list) if (f !== keep) { try { await api(`${API}/files/${f.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); } catch (e) { if (e instanceof AuthError) throw e; } }
      }
      byId.set(id, keep);
    }
    const local = await listScores();
    const localIds = new Set(local.map((l) => l.id));
    let pulled = 0, pushed = 0;

    for (const l of local) {
      const sm = await meta.get<SyncMeta>('sync:' + l.id);
      const r = byId.get(l.id);
      const synced = sm ? sm.synced : 0;
      if (!r) {
        const s = await loadScore(l.id);
        if (!s) continue;
        // já foi enviada antes: atualiza o mesmo arquivo (o Drive às vezes demora para listar um arquivo novo)
        if (sm && sm.fileId) {
          try {
            await push(s, l.updated, folder, sm.fileId);
            await meta.set('sync:' + l.id, { fileId: sm.fileId, synced: l.updated } satisfies SyncMeta);
            pushed++;
            continue;
          } catch (e) { if (e instanceof AuthError) throw e; /* arquivo apagado no Drive: cria de novo */ }
        }
        const fid = await push(s, l.updated, folder);
        await meta.set('sync:' + l.id, { fileId: fid, synced: l.updated } satisfies SyncMeta);
        pushed++;
        continue;
      }
      const remoteUpd = +(r.appProperties?.updated || 0);
      const localChanged = l.updated > synced;
      const remoteChanged = remoteUpd > synced;
      if (localChanged && remoteChanged && remoteUpd !== l.updated) {
        // conflito: guarda a versão do Drive como cópia e envia a deste aparelho (nada se perde)
        const rs = await pull(r.id);
        if (rs) {
          rs.id = uid();
          rs.title = (rs.title || 'Sem título') + ' (versão do Drive)';
          await saveScore(rs, remoteUpd, true);
          const fid = await push(rs, remoteUpd, folder);
          await meta.set('sync:' + rs.id, { fileId: fid, synced: remoteUpd } satisfies SyncMeta);
          pulled++;
        }
        const s = await loadScore(l.id);
        if (s) { await push(s, l.updated, folder, r.id); await meta.set('sync:' + l.id, { fileId: r.id, synced: l.updated } satisfies SyncMeta); pushed++; }
      } else if (localChanged) {
        const s = await loadScore(l.id);
        if (s) { await push(s, l.updated, folder, r.id); await meta.set('sync:' + l.id, { fileId: r.id, synced: l.updated } satisfies SyncMeta); pushed++; }
      } else if (remoteChanged) {
        const s = await pull(r.id);
        if (s) { s.id = l.id; await saveScore(s, remoteUpd, true); await dropThumb(l.id); await meta.set('sync:' + l.id, { fileId: r.id, synced: remoteUpd } satisfies SyncMeta); pulled++; }
      } else if (!sm || sm.fileId !== r.id) {
        await meta.set('sync:' + l.id, { fileId: r.id, synced });
      }
    }
    // partituras que só existem no Drive (outro aparelho, ou depois de limpar o tablet)
    for (const [id, r] of byId) {
      if (localIds.has(id)) continue;
      const s = await pull(r.id);
      if (!s) continue;
      s.id = id;
      const upd = +(r.appProperties?.updated || Date.parse(r.modifiedTime) || Date.now());
      await saveScore(s, upd, true);
      await meta.set('sync:' + id, { fileId: r.id, synced: upd } satisfies SyncMeta);
      pulled++;
    }
    dirty.clear();
    const now = Date.now();
    store.set('mvcp-drive-last', now);
    setStatus({ state: 'ok', lastSync: now, pending: 0, message: pulled ? `${pulled} partitura(s) vieram do Drive` : pushed ? '' : '' });
    if (pulled) pulledListeners.forEach((f) => f(pulled));
  } catch (e) {
    if (e instanceof AuthError) setStatus({ state: 'needs-auth', message: 'Toque para continuar sincronizando' });
    else if (!navigator.onLine) setStatus({ state: 'offline', message: 'Sem internet: envia quando voltar' });
    else setStatus({ state: 'error', message: (e as Error).message || 'Erro ao sincronizar' });
  }
}

const pulledListeners: ((n: number) => void)[] = [];
/** Avisa quando partituras novas/atualizadas chegaram do Drive (para atualizar a tela). */
export const onPulled = (f: (n: number) => void) => pulledListeners.push(f);

// ---------- ligação com o armazenamento ----------
let started = false;
export function start(): void {
  if (started) return;
  started = true;
  onChange(async (id, kind) => {
    if (kind === 'deleted') {
      // mesmo com o Drive desligado agora: guarda para mandar à lixeira quando reconectar
      const sm = await meta.get<SyncMeta>('sync:' + id);
      if (sm) { store.set('mvcp-drive-trash', [...trashQueue(), sm.fileId]); await meta.del('sync:' + id); }
    }
    if (!isEnabled()) return;
    dirty.add(id);
    schedule();
  });
  readRedirectResult();
  window.addEventListener('online', () => syncNow());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
  if (isEnabled()) syncNow();
  else setStatus({ state: getClientId() ? 'needs-auth' : 'off' });
}
export { scoreUpdated };
