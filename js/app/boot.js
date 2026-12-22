/* Prototype C 启动序列：精简卡面清单 → 构建 800 张田野档案索引 → 绑定控件与路由。 */
import { ctx } from './ctx.js';
import { $, closeDialog } from './dom.js';
import { initRouter, go } from './router.js';
import { populateElementSelect, bindCatalogControls } from './views/catalog.js';
import { openSaveData, openGuide } from './views/settings.js';

const mark = name => { try { performance.mark('mystica:' + name); } catch {} };

/* 运行时精简清单：解码紧凑清单 (_c: 1) 或对象清单，保留 file / thumb / v (?v=2)。 */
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
}

function bindGlobalEvents() {
  for (const btn of document.querySelectorAll('[data-view]')) {
    btn.addEventListener('click', () => go(btn.dataset.view));
  }

  const openDataBtn = $('openData');
  if (openDataBtn) openDataBtn.addEventListener('click', openSaveData);

  const openHelpBtn = $('openHelp');
  if (openHelpBtn) openHelpBtn.addEventListener('click', openGuide);

  const dlgClose = $('dialogClose');
  if (dlgClose) dlgClose.addEventListener('click', closeDialog);

  const dlg = $('dialog');
  if (dlg) {
    dlg.addEventListener('click', e => {
      if (e.target === dlg) closeDialog();
    });
  }
}

export function boot() {
  slimRuntimeManifests();
  ctx.catalog = window.MysticaCatalog.buildCatalog(ctx.data.cards);
  mark('b-catalog');

  populateElementSelect();
  bindCatalogControls();
  bindGlobalEvents();
  mark('b-bind');

  initRouter();
  document.body.dataset.loading = '';
  mark('b-render');

  window.__mystica = {
    pool: ctx.pool,
    catalog: ctx.catalog,
    save: () => ctx.save,
  };

  if ('serviceWorker' in navigator) {
    const q = new URLSearchParams(location.search);
    const wanted = location.protocol === 'https:' || q.has('sw');
    if (wanted && !q.has('nosw')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }
}
