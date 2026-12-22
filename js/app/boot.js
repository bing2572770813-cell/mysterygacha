/* 启动顺序：解码紧凑卡面清单 → 挂事件 → 初始化筛选与路由 → 渲染当前静室。 */
import { ctx } from './ctx.js';
import { initRouter } from './router.js';
import { initArchiveFilters } from './views/clueArchive.js';
import { renderSound } from './views/settings.js';
import { bindEvents } from './wire.js';

const mark = name => { try { performance.mark('mystica:' + name); } catch {} };

/* 解码构建期生成的紧凑图版清单（_c: 1），同时兼容未压缩开发态对象清单 */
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

export function boot() {
  slimRuntimeManifests();
  if (document.body && document.body.dataset) document.body.dataset.view = 'sanctuary';
  bindEvents();
  mark('b-bind');
  renderSound();
  initArchiveFilters();
  mark('b-filters');
  initRouter();
  mark('b-render');

  window.__mystica = { pool: ctx.pool, catalog: ctx.catalog, save: () => ctx.save };

  if ('serviceWorker' in navigator) {
    const q = new URLSearchParams(location.search);
    const wanted = location.protocol === 'https:' || q.has('sw');
    if (wanted && !q.has('nosw')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }
}
