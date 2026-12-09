// Service worker — permite abrir o app offline.
// Ao publicar uma nova versão, aumente o número abaixo.
const VERSION = 'devo-v4';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest',
  'css/app.css',
  'js/config.js', 'js/vendor/supabase.js', 'js/demo-seed.js', 'js/common.js', 'js/db.js', 'js/app.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // API do Supabase: sempre rede (o app tem seu próprio cache/fila offline)
  if (url.hostname.endsWith('supabase.co') || url.pathname.includes('/rest/v1/') || url.pathname.includes('/auth/v1/')) return;
  // Painel do gerenciador: sem cache
  if (url.origin === location.origin && /admin(\.html|\.js|\.css)/.test(url.pathname)) return;

  // Páginas: rede primeiro (pega atualizações), cache se offline
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put('index.html', copy));
      return res;
    }).catch(() => caches.match('index.html')));
    return;
  }

  // Arquivos do próprio app: rede primeiro (sempre a versão mais nova), cache se offline
  if (url.origin === location.origin) {
    e.respondWith(fetch(req).then((res) => {
      if (res && res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req)));
    return;
  }

  // Fontes, imagens e biblioteca (CDN): cache primeiro, atualiza em segundo plano
  const cacheable = /fonts\.(googleapis|gstatic)\.com|images\.unsplash\.com|cdn\.jsdelivr\.net/.test(url.hostname);
  if (!cacheable) return;
  e.respondWith(caches.open(VERSION).then(async (c) => {
    const hit = await c.match(req);
    const net = fetch(req).then((res) => {
      if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone());
      return res;
    }).catch(() => hit);
    return hit || net;
  }));
});
