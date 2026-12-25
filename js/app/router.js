/* 视图切换、URL hash 路由、卡片深链与浏览器历史同步。 */
import { ctx } from './ctx.js';
import { $, fmt } from './dom.js';
import { FEATURES } from './features.js';
import { renderHome } from './views/home.js';

const viewModules = Object.create(null);
const viewLoaders = Object.create(null);
let cardModule = null;
let cardLoader = null;
let navToken = 0;

function loadCard() {
  if (cardModule) return Promise.resolve(cardModule);
  if (!cardLoader) {
    cardLoader = import('./card.js').then(mod => {
      cardModule = mod;
      return mod;
    }).catch(() => {
      cardLoader = null;
      return null;
    });
  }
  return cardLoader;
}

function openCardLazy(id, opts, token) {
  if (typeof ctx.openCard === 'function') {
    ctx.openCard(id, opts);
    return Promise.resolve(true);
  }
  return loadCard().then(mod => {
    if (!mod || token !== navToken || activeCardId !== id) return false;
    return mod.openCard(id, opts);
  }).catch(() => false);
}

function loadView(name) {
  if (viewModules[name]) return Promise.resolve(viewModules[name]);
  if (!viewLoaders[name]) {
    let p;
    if (name === 'binder') p = import('./views/binder.js');
    else if (name === 'archive') p = import('./views/archive.js');
    else if (name === 'trophy') p = import('./views/trophy.js');
    else if (name === 'market') p = import('./views/market.js');
    else if (name === 'astrolabe') p = import('./views/astrolabe.js');
    else return Promise.resolve(null);
    viewLoaders[name] = p.then(mod => {
      viewModules[name] = mod;
      if (name === 'binder' && typeof mod.fillFilters === 'function') {
        mod.fillFilters();
      }
      return mod;
    }).catch(() => {
      delete viewLoaders[name];
      return null;
    });
  }
  return viewLoaders[name];
}

function renderLoadedView(name, mod) {
  if (!mod) return;
  if (name === 'binder' && typeof mod.renderBinder === 'function') mod.renderBinder();
  else if (name === 'astrolabe' && typeof mod.renderAstrolabe === 'function') mod.renderAstrolabe({ goHome: () => go('home') });
  else if (name === 'archive' && typeof mod.renderArchive === 'function') mod.renderArchive();
  else if (name === 'trophy' && typeof mod.renderTrophy === 'function') mod.renderTrophy();
  else if (name === 'market' && typeof mod.renderMarket === 'function') mod.renderMarket();
}

const DEFAULT_VIEW = 'home';
const VIEWS = new Set(['home', 'binder', 'astrolabe', 'archive', 'trophy', 'market']);
const HAS_OWN = Object.prototype.hasOwnProperty;
const CTRL_RE = /[\u0000-\u001F\u007F]/;

/* 兼容常用别名：#draw -> home，#workshop -> archive，#sky/#stars -> astrolabe */
const VIEW_ALIASES = Object.assign(Object.create(null), {
  draw: 'home',
  workshop: 'archive',
  sky: 'astrolabe',
  stars: 'astrolabe',
});

/* 受 features.js 守门开关控制的路由 */
const FEATURE_GATES = Object.assign(Object.create(null), {
  synth: 'synth',
  craft: 'synth',
  rarepack: 'rarePack',
  rotateshelf: 'rotateShelf',
  craftsort: 'craftSort',
});

let activeCardId = null;
let silentCloseCount = 0;
let routerBound = false;
let boundDialog = null;

function safeDecode(str) {
  try {
    const decoded = decodeURIComponent(str);
    return CTRL_RE.test(decoded) ? null : decoded;
  } catch {
    return null;
  }
}

function isGatedOff(key, features = FEATURES) {
  if (!key || !features) return false;
  const flag = FEATURE_GATES[key] || (HAS_OWN.call(features, key) ? key : null);
  return !!(flag && !features[flag]);
}

function resolveView(raw, features = FEATURES) {
  if (typeof raw !== 'string' || CTRL_RE.test(raw)) return null;
  const key = raw.trim().replace(/^#/, '').replace(/^\/+|\/+$/g, '').trim().toLowerCase();
  if (!key || isGatedOff(key, features)) return null;
  const view = VIEW_ALIASES[key] || key;
  if (isGatedOff(view, features)) return null;
  return VIEWS.has(view) ? view : null;
}

function cardHash(id) {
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
  const fallback = { kind: 'fallback', view: DEFAULT_VIEW, card: null, canonical: '#' + DEFAULT_VIEW, valid: false };
  const raw = rawHash == null ? '' : String(rawHash);
  if (CTRL_RE.test(raw)) return fallback;
  const str = raw.trim().replace(/^#/, '').replace(/^\/+|\/+$/g, '').trim();
  if (!str) {
    return { kind: 'view', view: DEFAULT_VIEW, card: null, canonical: '', valid: true };
  }
  const cardMatch = /^card\/(.+)$/i.exec(str);
  if (cardMatch) {
    const decoded = safeDecode(cardMatch[1]);
    const id = decoded ? decoded.trim() : '';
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
    return fallback;
  }
  const decoded = safeDecode(str);
  if (decoded === null) return fallback;
  const normalized = decoded.trim().replace(/^\/+|\/+$/g, '');
  if (!normalized) {
    return { kind: 'view', view: DEFAULT_VIEW, card: null, canonical: '', valid: true };
  }
  if (normalized.toLowerCase() === 'main') {
    return { kind: 'anchor', anchor: 'main', view: null, card: null, canonical: '#main', valid: true };
  }
  const view = resolveView(normalized, features);
  if (view) {
    return { kind: 'view', view, card: null, canonical: '#' + view, valid: true };
  }
  return fallback;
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

function applyView(next, { scroll = true } = {}) {
  const token = ++navToken;
  ctx.view = next;
  if (next !== 'astrolabe' && viewModules.astrolabe && typeof viewModules.astrolabe.pauseAstrolabe === 'function') {
    viewModules.astrolabe.pauseAstrolabe();
  }
  if (typeof document !== 'undefined') {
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
  const pending = renderAll(token);
  if (scroll && typeof window !== 'undefined' && typeof window.scrollTo === 'function' && (window.scrollY || 0) > 0) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  return pending;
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
  const pending = applyView(target, { scroll: opts.scroll !== false });
  if (historyMode !== 'none') {
    writeHistory(historyMode, { view: target, card: null }, '#' + target);
  }
  return pending;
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
      const cardToken = ++navToken;
      openCardLazy(route.card, { history: 'none', inPlace: Boolean(dlg && dlg.open) }, cardToken);
    }
    return;
  }

  // 'view' 或 'fallback'
  const dlg = typeof document !== 'undefined' ? $('dialog') : null;
  if (activeCardId || (dlg && dlg.open)) {
    activeCardId = null;
    navToken++;
    closeDialogSilently();
  }
  const target = route.view || DEFAULT_VIEW;
  if (initial || ctx.view !== target) {
    applyView(target, { scroll: false });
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

function onPopState(e) {
  syncFromLocation(e && e.state);
}

function onHashChange() {
  syncFromLocation(typeof history !== 'undefined' ? history.state : null);
}

function onDialogClose() {
  if (silentCloseCount > 0) {
    silentCloseCount--;
    return;
  }
  const dlg = boundDialog || (typeof document !== 'undefined' ? $('dialog') : null);
  if ((dlg && dlg.open) || !activeCardId) return;
  activeCardId = null;
  writeHistory('replace', { view: ctx.view, card: null }, '#' + ctx.view);
}

function detachListeners() {
  if (routerBound && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
    window.removeEventListener('popstate', onPopState);
    window.removeEventListener('hashchange', onHashChange);
    routerBound = false;
  }
  if (boundDialog && typeof boundDialog.removeEventListener === 'function') {
    boundDialog.removeEventListener('close', onDialogClose);
    boundDialog = null;
  }
}

export function initRouter() {
  if (!routerBound && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    routerBound = true;
    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onHashChange);
  }
  const dlg = typeof document !== 'undefined' ? $('dialog') : null;
  if (dlg !== boundDialog) {
    if (boundDialog && typeof boundDialog.removeEventListener === 'function') {
      boundDialog.removeEventListener('close', onDialogClose);
    }
    boundDialog = null;
    if (dlg && typeof dlg.addEventListener === 'function') {
      dlg.addEventListener('close', onDialogClose);
      boundDialog = dlg;
    }
  }
  syncFromLocation(typeof history !== 'undefined' ? history.state : null, { initial: true });
  return detachListeners;
}

export function renderWallet() {
  const stardustEl = $('stardust');
  if (stardustEl) stardustEl.textContent = fmt(ctx.save.stardust);
}

export function renderAll(token = navToken) {
  renderWallet();
  const v = ctx.view;
  if (v === 'home') {
    renderHome();
    return;
  }
  const mod = viewModules[v];
  if (mod) {
    renderLoadedView(v, mod);
    return;
  }
  return loadView(v).then(loaded => {
    if (loaded && token === navToken && ctx.view === v) renderLoadedView(v, loaded);
  }).catch(() => {});
}

ctx.renderAll = renderAll;
ctx.openAstrolabeCard = id => {
  go('astrolabe');
  const token = navToken;
  loadView('astrolabe').then(mod => {
    if (mod && typeof mod.focusAstrolabeCard === 'function' && token === navToken && ctx.view === 'astrolabe') {
      mod.focusAstrolabeCard(id);
    }
  }).catch(() => {});
};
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


