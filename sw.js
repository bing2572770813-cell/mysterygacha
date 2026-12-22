/* 离线与二次访问加速。
   静态资源走 cache-first（版本号变了就换新缓存），页面导航走 network-first（发版后立刻能拿到新页）。
   版本号与预缓存清单由 tools/build-site.mjs 在组装 dist 时注入；
   版本一变缓存名就变，旧缓存在 activate 阶段清掉，不会串版本。 */
const V = '__VERSION__';
const CACHE = 'mystica-' + V;
const SHELL = /*__SHELL__*/ ['./', 'index.html', 'manifest.webmanifest', 'css/style.css', 'css/page.css', 'js/game.js'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))).catch(() => {});
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

const isAsset = p => /\/(js|css|data|fonts|img)\//.test(p) || /\.webmanifest$/.test(p);

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        // 只缓存成功响应：CDN 偶发 5xx 不该被当成页面存下来
        if (res && res.ok) {
          const c = await caches.open(CACHE);
          c.put(req, res.clone());
        }
        return res;
      } catch {
        return (await caches.match(req)) || (await caches.match('index.html')) || Response.error();
      }
    })());
    return;
  }

  if (isAsset(url.pathname)) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      const hit = await c.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res && res.ok) await c.put(req, res.clone());
        return res;
      } catch {
        return new Response('', { status: 504 });
      }
    })());
  }
});
