/* 视图切换、URL hash 路由、卡片深链与浏览器历史同步。 */
import { ctx } from './ctx.js';
import { $ } from './dom.js';
import { FEATURES } from './features.js';
import { openCard } from './card.js';
import { renderHome } from './views/home.js';
import { renderBinder } from './views/binder.js';
import { renderArchive } from './views/archive.js';
import { renderTrophy } from './views/trophy.js';
import { renderMarket } from './views/market.js';

export const DEFAULT_VIEW = 'home';
export const VIEWS = new Set(['home', 'binder', 'archive', 'trophy', 'market']);

const BASE_TITLE = '符号抽卡';
const VIEW_TITLES = {
  home: BASE_TITLE,
  binder: `图鉴 · ${BASE_TITLE}`,
  archive: `进度 · ${BASE_TITLE}`,
  trophy: `奖杯 · ${BASE_TITLE}`,
  market: `市场 · ${BASE_TITLE}`,
};

/* 兼容常用别名：#draw -> home，#workshop -> archive */
const VIEW_ALIASES = {
  draw: 'home',
  workshop: 'archive',
};

/* 受 features.js 守门开关控制的路由 */
const FEATURE_GATES = {
  synth: 'synth',
  craft: 'synth',
  rarepack: 'rarePack',
  rotateshelf: 'rotateShelf',
  craftsort: 'craftSort',
};

let activeCardId = null;
let silentCloseCount = 0;
let routerBound = false;

function isGatedOff(key, features = FEATURES) {
  if (!key || !features) return false;
  const flag = FEATURE_GATES[key] || (key in features ? key : null);
  return !!(flag && !features[flag]);
}

export function resolveView(raw, features = FEATURES) {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toLowerCase();
  if (!key || isGatedOff(key, features)) return null;
  const view = VIEW_ALIASES[key] || key;
  if (isGatedOff(view, features)) return null;
  return VIEWS.has(view) ? view : null;
}

export function cardHash(id) {
  return '#card/' + encodeURIComponent(String(id || ''));
}

export function cardUrl(id) {
  const hash = cardHash(id);
  if (typeof location === 'undefined') return hash;
  const origin = location.origin && location.origin !== 'null' ? location.origin : '';
  const base = origin + (location.pathname || '') + (location.search || '');
  return base ? base + hash : hash;
}

export function parseHash(rawHash, { pool = ctx.pool, features = FEATURES } = {}) {
  const str = String(rawHash || '').replace(/^#\/?/, '').trim();
  if (!str) {
    return { kind: 'view', view: DEFAULT_VIEW, card: null, canonical: '', valid: true };
  }
  if (str.toLowerCase() === 'main') {
    return { kind: 'anchor', anchor: 'main', view: null, card: null, canonical: '#main', valid: true };
  }
  const cardMatch = /^card\/(.+?)\/?$/i.exec(str);
  if (cardMatch) {
    let id = '';
    try { id = decodeURIComponent(cardMatch[1]).trim(); } catch { id = ''; }
    const card = id && pool && typeof pool.card === 'function' ? pool.card(id) : null;
    if (card) {
      return {
        kind: 'card',
        view: null,
        card: card.id,
        canonical: cardHash(card.id),
        valid: true,
      };
    }
    return { kind: 'fallback', view: DEFAULT_VIEW, card: null, canonical: '#' + DEFAULT_VIEW, valid: false };
  }
  const view = resolveView(str, features);
  if (view) {
    return { kind: 'view', view, card: null, canonical: '#' + view, valid: true };
  }
  return { kind: 'fallback', view: DEFAULT_VIEW, card: null, canonical: '#' + DEFAULT_VIEW, valid: false };
}

function writeHistory(mode, state, hash) {
  if (typeof history === 'undefined' || typeof location === 'undefined') return;
  const targetHash = hash || '';
  const currentHash = location.hash || '';
  const url = targetHash || (location.pathname + location.search);
  try {
    if (mode === 'push') {
      if (currentHash === targetHash) history.replaceState(state, '', url);
      else history.pushState(state, '', url);
    } else if (mode === 'replace') {
      history.replaceState(state, '', url);
    }
  } catch {}
}

function closeDialogSilently() {
  const dlg = typeof document !== 'undefined' ? $('dialog') : null;
  if (!dlg || !dlg.open) return;
  silentCloseCount++;
  dlg.close();
}

function prefersReducedMotion() {
  const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  const reducedClass = typeof document !== 'undefined' && document.body && document.body.classList
    && typeof document.body.classList.contains === 'function'
    && document.body.classList.contains('reduce-motion');
  return Boolean((mq && mq.matches) || reducedClass);
}

function focusView(next) {
  if (typeof document === 'undefined') return;
  const target = next === DEFAULT_VIEW
    ? $('main')
    : ((typeof document.querySelector === 'function' ? document.querySelector(`#view-${next} .view-title`) : null) || $('main'));
  if (!target || typeof target.focus !== 'function') return;
  try {
    target.focus({ preventScroll: true });
  } catch {
    target.focus();
  }
}

function applyView(next, { scroll = true, focus = false } = {}) {
  ctx.view = next;
  if (typeof document !== 'undefined') {
    document.title = VIEW_TITLES[next] || BASE_TITLE;
    if (document.body && document.body.dataset) document.body.dataset.view = next;
    if (typeof document.querySelectorAll === 'function') {
      document.querySelectorAll('.view').forEach(v => v.classList.toggle('is-active', v.id === 'view-' + next));
      document.querySelectorAll('.dock-btn').forEach(b => {
        const on = b.dataset.view === next;
        b.classList.toggle('is-active', on);
        if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      });
    }
  }
  renderAll();
  if (focus) focusView(next);
  if (scroll && typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }
}

export function go(next, opts = {}) {
  const target = resolveView(next) || DEFAULT_VIEW;
  const historyMode = opts.history || 'push';
  if (target === ctx.view && !activeCardId && !opts.force) {
    return;
  }
  if (activeCardId) {
    activeCardId = null;
    closeDialogSilently();
  }
  applyView(target, { scroll: opts.scroll !== false, focus: opts.focus !== false });
  if (historyMode !== 'none') {
    writeHistory(historyMode, { view: target, card: null }, '#' + target);
  }
}

function syncFromLocation(state, { initial = false } = {}) {
  const rawHash = typeof location !== 'undefined' ? location.hash : '';
  const route = parseHash(rawHash);

  if (route.kind === 'anchor') {
    if (initial) {
      applyView(DEFAULT_VIEW, { scroll: false });
      writeHistory('replace', { view: DEFAULT_VIEW, card: null }, rawHash);
    }
    return;
  }

  if (route.kind === 'card') {
    const stateView = state && resolveView(state.view);
    const bgView = stateView || (VIEWS.has(ctx.view) ? ctx.view : DEFAULT_VIEW);
    if (initial || ctx.view !== bgView) {
      applyView(bgView, { scroll: false });
    }
    const dlg = typeof document !== 'undefined' ? $('dialog') : null;
    const needsOpen = activeCardId !== route.card || !(dlg && dlg.open);
    activeCardId = route.card;
    if (initial || rawHash !== route.canonical) {
      writeHistory('replace', { view: bgView, card: route.card }, route.canonical);
    }
    if (needsOpen) {
      openCard(route.card, { history: 'none', inPlace: Boolean(dlg && dlg.open) });
    }
    return;
  }

  // 'view' 或 'fallback'
  const dlg = typeof document !== 'undefined' ? $('dialog') : null;
  if (activeCardId || (dlg && dlg.open)) {
    activeCardId = null;
    closeDialogSilently();
  }
  const target = route.view || DEFAULT_VIEW;
  if (initial || ctx.view !== target) {
    applyView(target, { scroll: false, focus: !initial });
  }
  if (route.kind === 'fallback') {
    writeHistory('replace', { view: DEFAULT_VIEW, card: null }, route.canonical);
  } else if (initial) {
    const initHash = route.canonical && rawHash ? route.canonical : '';
    writeHistory('replace', { view: target, card: null }, initHash);
  } else if (route.canonical && rawHash && rawHash !== route.canonical) {
    writeHistory('replace', { view: target, card: null }, route.canonical);
  }
}

export function initRouter() {
  if (!routerBound && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    routerBound = true;
    window.addEventListener('popstate', e => syncFromLocation(e && e.state));
    window.addEventListener('hashchange', () => syncFromLocation(typeof history !== 'undefined' ? history.state : null));
    const dlg = typeof document !== 'undefined' ? $('dialog') : null;
    if (dlg && typeof dlg.addEventListener === 'function') {
      dlg.addEventListener('close', () => {
        if (silentCloseCount > 0) {
          silentCloseCount--;
          return;
        }
        if (dlg.open || !activeCardId) return;
        activeCardId = null;
        writeHistory('replace', { view: ctx.view, card: null }, '#' + ctx.view);
      });
    }
  }
  syncFromLocation(typeof history !== 'undefined' ? history.state : null, { initial: true });
}

export function renderAll() {
  renderHome();
  if (ctx.view === 'binder') renderBinder();
  if (ctx.view === 'archive') renderArchive();
  if (ctx.view === 'trophy') renderTrophy();
  if (ctx.view === 'market') renderMarket();
}

ctx.renderAll = renderAll;
ctx.closeCardSilently = closeDialogSilently;
ctx.cardUrl = cardUrl;
ctx.onCardOpen = (id, opts = {}) => {
  const mode = opts.history || 'push';
  if (mode === 'none') {
    activeCardId = id;
    return;
  }
  const alreadySame = activeCardId === id;
  activeCardId = id;
  if (alreadySame) return;
  writeHistory(mode, { view: ctx.view, card: id }, cardHash(id));
};


