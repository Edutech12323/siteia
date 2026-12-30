/* =============================================
   SITEGEN — Service worker (app instalável)
   - Páginas e arquivos (JS, CSS): sempre buscam a versão NOVA primeiro;
     só usam a cópia guardada quando está sem internet
   - Imagens: abrem rápido com a cópia guardada e atualizam por trás
   - API (Railway): nunca guarda nada (login, pagamentos e sites ficam sempre ao vivo)
   ============================================= */

const CACHE = 'sitegen-v3';   // mudou: apaga a cópia velha de quem já tinha o app
const CORE = [
  './',
  './index.html',
  './manifest.json',
  './frontend/img/icons/icon-192.png',
  './frontend/img/logo-normal.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(CORE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Só cuida dos arquivos do próprio site (a API e o Stripe passam direto)
  if (url.origin !== self.location.origin) return;

  const isImage = /\.(png|jpe?g|webp|gif|svg|ico)$/i.test(url.pathname);

  // Imagens: cópia guardada na hora + atualiza por trás
  if (isImage) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const fresh = fetch(req)
          .then((res) => {
            if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
            return res;
          })
          .catch(() => cached);
        return cached || fresh;
      })
    );
    return;
  }

  // Páginas, JS e CSS: rede primeiro, sempre conferindo se tem versão nova
  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)))
  );
});
