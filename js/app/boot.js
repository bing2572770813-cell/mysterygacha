/* 启动顺序：精简清单 -> 挂事件 -> 填充案头与索引筛选 -> 初始化路由与烛光微尘。 */
import { ctx } from './ctx.js';
import { initRouter } from './router.js';
import { fillDeskTraditions } from './views/desk.js';
import { fillFilters } from './views/binder.js';
import { renderSound } from './views/settings.js';
import { bindEvents, startCandlelight } from './wire.js';

export function slimRuntimeManifests() {
  const art = window.__cardArt;
  if (art && typeof art === 'object') {
    const slimArt = Object.create(null);
    if (art._c === 1 && Array.isArray(art.ids)) {
      const noThumb = new Set(Array.isArray(art.noThumb) ? art.noThumb : []);
      const v2 = new Set(Array.isArray(art.v2) ? art.v2 : []);
      for (const id of art.ids) {
        if (typeof id !== 'string' || !id) continue;
        slimArt[id] = {
          file: 'img/cards/' + id + '.webp',
          thumb: noThumb.has(id) ? '' : 'img/thumbs/' + id + '.webp',
          v: v2.has(id) ? 2 : undefined,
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
    const fetchCardsAttribution = () => fetch('img/cards/manifest-full.json')
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('no-full'))))
      .catch(() => fetch('img/cards/manifest.json').then(r => (r.ok ? r.json() : {})).catch(() => ({})));
    attributionPromise = Promise.all([
      fetch('img/plates/plates.json').then(r => (r.ok ? r.json() : {})).catch(() => ({})),
      fetchCardsAttribution(),
    ]).then(([plates, cards]) => ({ plates: plates || {}, cards: cards || {} }));
  }
  return attributionPromise;
}

export function boot() {
  slimRuntimeManifests();
  document.body.dataset.view = 'desk';
  bindEvents();
  renderSound();
  fillDeskTraditions();
  fillFilters();
  initRouter();
  startCandlelight();

  window.__mystica = { pool: ctx.pool, save: () => ctx.save, loadAttribution };

  if ('serviceWorker' in navigator) {
    const q = new URLSearchParams(location.search);
    const wanted = location.protocol === 'https:' || q.has('sw');
    if (wanted && !q.has('nosw')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }
}
