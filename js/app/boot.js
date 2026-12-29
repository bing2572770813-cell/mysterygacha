/* 启动顺序：先挂事件，再把首屏画出来，最后开粒子与自检钩子。 */
import { ctx } from './ctx.js';
import { applyMotionPref, bindSoundToggles, readMotionPref, renderHint, renderSound } from './prefs.js';
import { initRouter } from './router.js';
import { ensureQuests } from './store.js';
import { bindEvents, bootDevHooks, startStars } from './wire.js';

const mark = (name) => {
  try {
    performance.mark('mystica:' + name);
  } catch {}
};

/* 运行时精简清单：卡面渲染与分享图只读 file/thumb，体系图版只读 file；
   其余 Wikimedia 署名元数据已在构建期写入 sources.html，不在常驻内存里保留。
   ctx.plates 需要原地改写，因为 entries.js 在模块载入期已抓住了对象引用。 */
export function slimRuntimeManifests() {
  const art = window.__cardArt;
  if (art && typeof art === 'object') {
    const slimArt = Object.create(null);
    if (art._c === 1 && Array.isArray(art.ids)) {
      const noThumb = new Set(Array.isArray(art.noThumb) ? art.noThumb : []);
      const verById = new Map();
      if (Array.isArray(art.v2)) {
        for (const id of art.v2) verById.set(id, 2);
      }
      if (art.ver && typeof art.ver === 'object') {
        for (const [vk, list] of Object.entries(art.ver)) {
          if (!Array.isArray(list)) continue;
          const vNum = /^\d+$/.test(vk) ? Number(vk) : vk;
          for (const id of list) verById.set(id, vNum);
        }
      }
      for (const id of art.ids) {
        if (typeof id !== 'string' || !id) continue;
        slimArt[id] = {
          file: 'img/cards/' + id + '.webp',
          thumb: noThumb.has(id) ? '' : 'img/thumbs/' + id + '.webp',
          v: verById.has(id) ? verById.get(id) : undefined,
        };
      }
    } else {
      for (const [id, entry] of Object.entries(art)) {
        if (!entry || typeof entry !== 'object') continue;
        const item = {};
        if (entry.file) item.file = entry.file;
        if (entry.thumb) item.thumb = entry.thumb;
        if (entry.v) item.v = entry.v;
        if (item.file || item.thumb) slimArt[id] = item;
      }
    }
    window.__cardArt = slimArt;
  }

  const plates = ctx.plates;
  if (plates && typeof plates === 'object') {
    for (const [setId, entry] of Object.entries(plates)) {
      if (!entry || typeof entry !== 'object' || !entry.file) {
        delete plates[setId];
        continue;
      }
      plates[setId] = { file: entry.file };
    }
  }
}

let attributionPromise = null;
export function loadAttribution() {
  if (!attributionPromise) {
    const fetchPlatesAttribution = () =>
      fetch('img/plates/plates-full.json')
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('no-full'))))
        .catch(() =>
          fetch('img/plates/plates.json')
            .then((r) => (r.ok ? r.json() : {}))
            .catch(() => ({}))
        );
    const fetchCardsAttribution = () =>
      fetch('img/cards/manifest-full.json')
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('no-full'))))
        .catch(() =>
          fetch('img/cards/manifest.json')
            .then((r) => (r.ok ? r.json() : {}))
            .catch(() => ({}))
        );
    attributionPromise = Promise.all([fetchPlatesAttribution(), fetchCardsAttribution()]).then(([plates, cards]) => ({
      plates: plates || {},
      cards: cards || {},
    }));
  }
  return attributionPromise;
}

export function boot() {
  slimRuntimeManifests();
  applyMotionPref(readMotionPref());
  document.body.dataset.view = 'home';
  bindEvents();
  bindSoundToggles();
  mark('b-bind');
  renderSound();
  renderHint();
  ensureQuests(); // 委托必须在首抽之前就位，否则第一次抽卡不会计数
  mark('b-filters');
  initRouter();
  mark('b-render');
  startStars();
  mark('b-stars');
  bootDevHooks();
  mark('b-hooks');

  // 便于本地调试
  window.__mystica = { pool: ctx.pool, save: () => ctx.save, loadAttribution };

  /* 二次访问与离线：线上（https）自动接管；本地默认不注册，免得改代码看到旧缓存，
     需要验证时手动加 ?sw=1。推迟到 window.load 后空闲期再注册，避免与首屏字体/图片抢带宽。 */
  if ('serviceWorker' in navigator) {
    const q = new URLSearchParams(location.search);
    const wanted = location.protocol === 'https:' || q.has('sw');
    if (wanted && !q.has('nosw')) {
      const registerSw = () => {
        navigator.serviceWorker.register('sw.js').catch(() => {});
      };
      const scheduleRegister = () => {
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(registerSw, { timeout: 2000 });
        } else {
          setTimeout(registerSw, 200);
        }
      };
      if (document.readyState === 'complete') {
        scheduleRegister();
      } else {
        window.addEventListener('load', scheduleRegister, { once: true });
      }
    }
  }
}
