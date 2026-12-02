// Service worker: guarda o app no aparelho para funcionar sem internet.
const CACHE = 'mvcp-__VERSION__';
const FILES = __FILES__;
self.addEventListener('install', (e) => {
  // a nova versão espera o usuário tocar em "Atualizar" (assim nada muda no meio da edição)
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});
self.addEventListener('message', (e) => { if (e.data === 'skip-waiting') self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== 'mvcp-share' && k !== 'mvcp-sounds').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Rede primeiro (pega atualizações); sem internet, usa a cópia guardada.
self.addEventListener('fetch', (e) => {
  // arquivo recebido pelo menu "Compartilhar" do Android: guarda e abre o app
  if (e.request.method === 'POST' && new URL(e.request.url).pathname.endsWith('/share-target')) {
    e.respondWith((async () => {
      try {
        const fd = await e.request.formData();
        const file = fd.get('file');
        if (file && file.size) {
          const cache = await caches.open('mvcp-share');
          await cache.put('shared-file', new Response(file, { headers: { 'x-name': encodeURIComponent(file.name || 'partitura') } }));
        }
      } catch (err) { /* ignora */ }
      return Response.redirect('./?shared=1', 303);
    })());
    return;
  }
  if (e.request.method !== 'GET') return;
  // só os arquivos do próprio app (nunca guarda respostas do Google/Drive)
  if (new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});
