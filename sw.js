/* 离线与二次访问加速。
   install 阶段仅预缓存最小应用壳（避免首访并发重拉大量资源抢占冷启动带宽）；
   页面导航走 network-first（发版后立刻能拿到新页，断网回落缓存）；
   不可变媒体/字体走 cache-first（图卡与缩略图设上限防止缓存无限膨胀）；
   其余运行时脚本/视图/样式/数据/清单走 stale-while-revalidate 按需缓存。
   版本号由 tools/build-site.mjs 在组装 dist 时注入成内容哈希；
   版本一变缓存名就变，旧缓存在 activate 阶段清掉，不会串版本。 */
const V = '__VERSION__';
const CACHE_PREFIX = 'mystica-';
const CACHE = CACHE_PREFIX + V;
const MAX_MEDIA_ENTRIES = 160;
const SHELL = [
  'index.html',
  'css/tokens.css',
  'css/style.css',
  'js/lib.js',
  'js/game.js',
  'manifest.webmanifest',
];
/* 懒加载视图、星图引擎与工具弹窗模块：不在 install 阶段与首屏抢带宽，
   在 SW 接管后的导航或页面空闲通知（WARM_LAZY_MODULES）时后台预缓存，确保断网可切换任意视图与弹窗。 */
const LAZY_MODULES = [
  'js/app/card.js',
  'js/app/catalog.js',
  'js/app/entries.js',
  'js/app/pack-details.js',
  'js/app/share.js',
  'js/app/views/archive.js',
  'js/app/views/astrolabe.js',
  'js/app/views/binder.js',
  'js/app/views/history.js',
  'js/app/views/market.js',
  'js/app/views/settings.js',
  'js/app/views/trophy.js',
  'js/ui/astrolabe.js',
];

let lazyWarmPromise = null;
function warmLazyModules() {
  if (lazyWarmPromise) return lazyWarmPromise;
  lazyWarmPromise = (async () => {
    const c = await caches.open(CACHE);
    let allCached = true;
    await Promise.allSettled(LAZY_MODULES.map(async url => {
      try {
        if (await c.match(url)) return;
        const res = await fetch(url);
        if (res && res.ok) await c.put(url, res);
        else allCached = false;
      } catch {
        allCached = false;
      }
    }));
    if (!allCached) lazyWarmPromise = null;
  })().catch(() => {
    lazyWarmPromise = null;
  });
  return lazyWarmPromise;
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const existing = await caches.keys();
    const isUpgrade = existing.some(k => k.startsWith(CACHE_PREFIX) && k !== CACHE);
    const c = await caches.open(CACHE);
    // 首访沿用浏览器 HTTP 缓存避免与首屏冷启动重复拉取；升级发版时用 no-cache 绕过 300s HTTP 缓存
    const fetchOpts = isUpgrade ? { cache: 'no-cache' } : undefined;
    await Promise.allSettled(SHELL.map(async url => {
      try {
        const res = fetchOpts ? await fetch(url, fetchOpts) : await fetch(url);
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

self.addEventListener('message', e => {
  if (e && e.data && e.data.type === 'WARM_LAZY_MODULES') {
    const task = warmLazyModules();
    if (typeof e.waitUntil === 'function') e.waitUntil(task);
  }
});

const isImmutableMedia = p => /\/(?:fonts\/sub|img)\//.test(p) && /\.(?:webp|png|jpe?g|svg|woff2)$/i.test(p);
const isBoundedMedia = p => /\/img\/(?:thumbs|cards|plates)\//.test(p);
const isAsset = p => /\/(js|css|data|fonts|img)\//.test(p) || /\.webmanifest$/.test(p);

let trimming = null;
let trimAgain = false;
function trimMediaCache(c) {
  if (trimming) {
    trimAgain = true;
    return trimming;
  }
  trimming = (async () => {
    do {
      trimAgain = false;
      const keys = await c.keys();
      const media = keys.filter(k => isBoundedMedia(new URL(k.url).pathname));
      const excess = media.length - MAX_MEDIA_ENTRIES;
      if (excess > 0) await Promise.all(media.slice(0, excess).map(k => c.delete(k)));
    } while (trimAgain);
  })().catch(() => {}).finally(() => { trimming = null; });
  return trimming;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    e.waitUntil(warmLazyModules());
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      try {
        const res = await fetch(req, { cache: 'no-cache' });
        // 只缓存成功响应：CDN 偶发 5xx 不该被当成页面存下来
        if (res && res.ok) e.waitUntil(c.put(req, res.clone()).catch(() => {}));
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
        if (res && res.ok) {
          const write = c.put(req, res.clone())
            .then(() => (isBoundedMedia(url.pathname) ? trimMediaCache(c) : undefined))
            .catch(() => {});
          e.waitUntil(write);
        }
        return res;
      } catch {
        return new Response('', { status: 504 });
      }
    })());
    return;
  }

  if (isAsset(url.pathname)) {
    const opening = caches.open(CACHE);
    let caching = Promise.resolve();
    // 取新的一份顺手更新缓存；主线程不等它
    const fresh = opening.then(c => fetch(req)
      .then(res => {
        if (res && res.ok) caching = c.put(req, res.clone()).catch(() => {});
        return res;
      })
      .catch(() => null));
    e.waitUntil(fresh.then(() => caching));
    e.respondWith(opening
      .then(c => c.match(req))
      .then(hit => hit || fresh.then(res => res || new Response('', { status: 504 }))));
  }
});
