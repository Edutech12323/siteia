/* =============================================
   SITEGEN — Service worker (app instalável)
   - Páginas: busca sempre a versão nova; sem internet, usa a guardada
   - CSS, JS e imagens: abre rápido com a cópia guardada e atualiza por trás
   - API (Railway): nunca guarda nada (login, pagamentos e sites ficam sempre ao vivo)
   ============================================= */

const CACHE = 'sitegen-v1';
const CORE = [
  './',
  './index.html',
  './manifest.json',
  './frontend/img/icons/icon-192.png',
  './frontend/img/logo-natal.png',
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

  // Páginas: rede primeiro
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  // Arquivos (css, js, imagens): cópia guardada na hora + atualiza por trás
  event.respondWith(
    caches.match(req).then((cached) => {
      const fresh = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || fresh;
    })
  );
});
