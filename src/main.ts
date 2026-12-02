import './app.css';
import { mount } from 'svelte';
import App from './App.svelte';

const app = mount(App, { target: document.getElementById('app')! });

// Modo offline + atualizações: o service worker é gerado no build (veja vite.config.ts)
if ('serviceWorker' in navigator && import.meta.env.PROD) setupUpdates();

function setupUpdates() {
  const sw = navigator.serviceWorker;
  const hadController = !!sw.controller; // false na 1ª instalação (aí não é "atualização")
  let reg: ServiceWorkerRegistration | null = null;
  let updating = false;

  const apply = () => {
    const w = reg && reg.waiting;
    updating = true;
    try { (window as unknown as { MVCP_API?: { saveAll?: () => void } }).MVCP_API?.saveAll?.(); } catch { /* noop */ }
    if (w) w.postMessage('skip-waiting');
    else location.reload();
  };
  const banner = () => {
    if (document.getElementById('updBanner')) return;
    const b = document.createElement('div');
    b.id = 'updBanner';
    b.setAttribute('role', 'status');
    b.innerHTML = '<span>✨ Nova versão do app disponível</span><button type="button" class="later">Depois</button><button type="button" class="go">Atualizar agora</button>';
    b.querySelector('.go')!.addEventListener('click', apply);
    b.querySelector('.later')!.addEventListener('click', () => b.remove());
    document.body.appendChild(b);
  };
  const watch = (r: ServiceWorkerRegistration) => {
    if (r.waiting && hadController) banner();
    r.addEventListener('updatefound', () => {
      const w = r.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && sw.controller) banner(); });
    });
  };
  // a nova versão assumiu: recarrega uma vez (as partituras ficam, só o app é trocado)
  sw.addEventListener('controllerchange', () => { if (updating) location.reload(); });

  sw.register('./sw.js').then((r) => {
    reg = r;
    watch(r);
    // procura atualização ao voltar para o app e a cada 30 minutos
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') r.update().catch(() => undefined); });
    setInterval(() => r.update().catch(() => undefined), 30 * 60 * 1000);
  }).catch(() => { /* sem modo offline */ });

  // Arquivo → Procurar atualização: true se achou uma nova versão
  (window as unknown as { mvcpCheckUpdate: () => Promise<boolean> }).mvcpCheckUpdate = async () => {
    if (!reg) return false;
    try { await reg.update(); } catch { return false; }
    await new Promise((res) => setTimeout(res, 2500)); // tempo de baixar a nova versão
    if (reg.waiting || reg.installing) { banner(); return true; }
    return false;
  };
}

export default app;
