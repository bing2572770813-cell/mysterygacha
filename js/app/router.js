/* 哈希路由与视图调度：支持 #catalog、#compare 与 #card/<id> 详签深链，无冗余历史记录。 */
import { ctx } from './ctx.js';
import { $, closeDialog } from './dom.js';
import { stats } from './store.js';
import { renderDaily } from './views/daily.js';
import { renderCatalog, setMotifFilter } from './views/catalog.js';
import { renderCompare } from './views/compare.js';
import { openCardDetail } from './views/detail.js';

const VIEWS = new Set(['catalog', 'compare']);
const ALIASES = {
  '': 'catalog',
  home: 'catalog',
  binder: 'catalog',
  index: 'catalog',
  catalog: 'catalog',
  compare: 'compare',
  desk: 'compare',
};

export function parseHash(rawHash = '') {
  const hash = String(rawHash || '').trim();
  if (!hash || hash === '#') {
    return { kind: 'view', view: 'catalog', card: null, canonical: '', valid: true };
  }
  const body = hash.startsWith('#') ? hash.slice(1) : hash;
  if (body === 'main') {
    return { kind: 'anchor', anchor: 'main', view: null, card: null, canonical: '#main', valid: true };
  }
  if (body.startsWith('card/')) {
    let id = '';
    try { id = decodeURIComponent(body.slice(5)); } catch { return { kind: 'fallback', view: 'catalog', card: null, canonical: '#catalog', valid: false }; }
    if (ctx.catalog && ctx.catalog.byId.has(id)) {
      return { kind: 'card', view: ctx.view || 'catalog', card: id, canonical: '#card/' + encodeURIComponent(id), valid: true };
    }
    return { kind: 'fallback', view: 'catalog', card: null, canonical: '#catalog', valid: false };
  }
  const mapped = ALIASES[body];
  if (mapped && VIEWS.has(mapped)) {
    return { kind: 'view', view: mapped, card: null, canonical: '#' + mapped, valid: true };
  }
  return { kind: 'fallback', view: 'catalog', card: null, canonical: '#catalog', valid: false };
}

export function renderHeaderStats() {
  const st = stats();
  const prog = $('headerProgress');
  if (prog) prog.textContent = `已建档 ${st.discovered} / ${st.total}`;

  const [a, b] = (ctx.save && ctx.save.compare) || [null, null];
  const pinned = (a ? 1 : 0) + (b ? 1 : 0);
  const badge = $('compareBadge');
  if (badge) {
    badge.textContent = `${pinned}/2`;
    badge.classList.toggle('is-ready', pinned === 2);
  }
}

export function renderAll() {
  renderHeaderStats();
  renderDaily();
  if (ctx.view === 'compare') renderCompare();
  else renderCatalog();
}

export function go(view, { historyMode = 'push' } = {}) {
  const target = VIEWS.has(view) ? view : 'catalog';
  const changed = ctx.view !== target;
  ctx.view = target;

  if (typeof document !== 'undefined' && document.body) {
    document.body.dataset.view = target;
    for (const v of VIEWS) {
      const sec = $('view-' + v);
      if (sec) sec.classList.toggle('is-active', v === target);
    }
    for (const btn of document.querySelectorAll('[data-view]')) {
      const on = btn.dataset.view === target;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-current', on ? 'page' : 'false');
    }
  }

  if (historyMode !== 'none' && typeof history !== 'undefined') {
    const hash = '#' + target;
    if (historyMode === 'push' && changed && location.hash !== hash) {
      history.pushState({ view: target, card: null }, '', hash);
    } else if (historyMode === 'replace' && location.hash !== hash) {
      history.replaceState({ view: target, card: null }, '', hash);
    }
  }

  renderAll();
}

function applyHash(rawHash, { fromPop = false } = {}) {
  const parsed = parseHash(rawHash);
  if (parsed.kind === 'anchor') return;
  if (parsed.kind === 'card') {
    go(ctx.view || 'catalog', { historyMode: 'none' });
    openCardDetail(parsed.card, { syncHistory: false });
    return;
  }
  closeDialog();
  go(parsed.view, { historyMode: fromPop ? 'none' : (parsed.valid ? 'none' : 'replace') });
}

let routerBound = false;

export function initRouter() {
  ctx.renderAll = renderAll;
  ctx.navigate = view => go(view, { historyMode: 'push' });
  ctx.openCard = (id, opts) => openCardDetail(id, opts);
  ctx.applyMotifFilter = motifId => setMotifFilter(motifId);

  if (!routerBound && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    routerBound = true;
    window.addEventListener('popstate', () => applyHash(location.hash, { fromPop: true }));
    window.addEventListener('hashchange', () => applyHash(location.hash, { fromPop: false }));

    const dlg = $('dialog');
    if (dlg && typeof dlg.addEventListener === 'function') {
      dlg.addEventListener('close', () => {
        if (location.hash.startsWith('#card/') && typeof history.replaceState === 'function') {
          history.replaceState({ view: ctx.view, card: null }, '', '#' + ctx.view);
        }
      });
    }
  }

  applyHash(typeof location !== 'undefined' ? location.hash : '', { fromPop: true });
}
