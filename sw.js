/* 离线与二次访问加速。
   页面导航走 network-first（发版后立刻能拿到新页，断网回落缓存）；
   不可变媒体/字体走 cache-first，其余静态脚本/样式/清单走 stale-while-revalidate。
   版本号由 tools/build-site.mjs 在组装 dist 时注入成内容哈希；
   版本一变缓存名就变，旧缓存在 activate 阶段清掉，不会串版本。 */
const V = '__VERSION__';
const CACHE_PREFIX = 'mystica-';
const CACHE = CACHE_PREFIX + V;
const SHELL = [
  './',
  '404.html',
  'about.html',
  'css/page.css',
  'css/style.css',
  'data/index.json',
  'data/pool.json',
  'img/cards/manifest.json',
  'img/icon-192.png',
  'img/icon-512.png',
  'img/plates/plates.json',
  'index.html',
  'js/app/boot.js',
  'js/app/card.js',
  'js/app/ctx.js',
  'js/app/dom.js',
  'js/app/entries.js',
  'js/app/features.js',
  'js/app/pull.js',
  'js/app/router.js',
  'js/app/sfx.js',
  'js/app/share.js',
  'js/app/shortcuts.js',
  'js/app/store.js',
  'js/app/views/archive.js',
  'js/app/views/astrolabe.js',
  'js/app/views/binder.js',
  'js/app/views/home.js',
  'js/app/views/market.js',
  'js/app/views/settings.js',
  'js/app/views/trophy.js',
  'js/app/wire.js',
  'js/game.js',
  'js/lib.js',
  'js/ui/astrolabe.js',
  'js/ui/audio.js',
  'js/ui/instrument.js',
  'js/ui/sound.js',
  'manifest.webmanifest',
  'privacy.html',
  'sources.html',
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // 逐项预缓存：开发环境缺少合并产物（如 js/lib.js、data/pool.json）时不拖垮整批预缓存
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
        // 只缓存成功响应：CDN 偶发 5xx 不该被当成页面存下来
        if (res && res.ok) c.put(req, res.clone()).catch(() => {});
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
        if (res && res.ok) c.put(req, res.clone()).catch(() => {});
        return res;
      } catch {
        return new Response('', { status: 504 });
      }
    })());
    return;
  }

  if (isAsset(url.pathname)) {
    const opening = caches.open(CACHE);
    // 取新的一份顺手更新缓存；主线程不等它
    const fresh = opening.then(c => fetch(req)
      .then(res => { if (res && res.ok) c.put(req, res.clone()).catch(() => {}); return res; })
      .catch(() => null));
    e.waitUntil(fresh);
    e.respondWith(opening
      .then(c => c.match(req))
      .then(hit => hit || fresh.then(res => res || new Response('', { status: 504 }))));
  }
});
