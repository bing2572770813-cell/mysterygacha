/* 离线与二次访问加速（Prototype C · 博物学田野档案）。
   版本号由 tools/build-site.mjs 在组装 dist 时注入成内容哈希。 */
const V = '__VERSION__';
const CACHE_PREFIX = 'mystica-';
const CACHE = CACHE_PREFIX + V;
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/lib.js',
  'js/game.js',
  'data/pool.json',
  'js/app/boot.js',
  'js/app/ctx.js',
  'js/app/dom.js',
  'js/app/plate.js',
  'js/app/router.js',
  'js/app/store.js',
  'js/app/views/catalog.js',
  'js/app/views/compare.js',
  'js/app/views/daily.js',
  'js/app/views/detail.js',
  'js/app/views/settings.js',
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.allSettled(SHELL.map(async url => {
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (res && res.ok) await c.put(url, res);
      } catch {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if (k.startsWith(CACHE_PREFIX) && k !== CACHE) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

const isImmutableMedia = p => /\/(?:fonts\/sub|img)\//.test(p) && /\.(?:webp|png|jpe?g|svg|woff2)$/i.test(p);
const isAsset = p => /\/(js|css|data|fonts|img)\//.test(p) || /\.webmanifest$/.test(p);

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      try {
        const res = await fetch(req, { cache: 'no-cache' });
        if (res && res.ok) c.put(req, res.clone());
        return res;
      } catch {
        return (await c.match(req))
          || (await c.match(req, { ignoreSearch: true }))
          || (await c.match('index.html'))
          || (await c.match('./'))
          || Response.error();
      }
    })());
    return;
  }

  if (isImmutableMedia(url.pathname)) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const hit = await c.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res && res.ok) c.put(req, res.clone());
        return res;
      } catch {
        return new Response('', { status: 504 });
      }
    })());
    return;
  }

  if (isAsset(url.pathname)) {
    const opening = caches.open(CACHE);
    const fresh = opening.then(c => fetch(req)
      .then(res => { if (res && res.ok) c.put(req, res.clone()); return res; })
      .catch(() => null));
    e.waitUntil(fresh);
    e.respondWith(opening
      .then(c => c.match(req))
      .then(hit => hit || fresh.then(res => res || new Response('', { status: 504 }))));
  }
});
