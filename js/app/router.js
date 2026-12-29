/* 视图切换、URL hash 路由、卡片深链、浮层返回键关闭与离线懒加载容错。 */
import { ctx } from './ctx.js';
import { $, esc, fmt, openDialog } from './dom.js';
import { FEATURES } from './features.js';
import { renderHome } from './views/home.js';

const VIEW_LABELS = {
  binder: '图鉴',
  archive: '进度',
  trophy: '奖杯',
  market: '市场',
  astrolabe: '星图',
};

const BG_LANDMARK_SEL = '.top-bar, header.hero, main#main, nav.dock, footer.foot';

const UTILITY_DIALOGS = [
  { id: 'openData', title: '存档数据', spec: './views/settings.js', open: m => m.openSaveData() },
  { id: 'openAbout', title: '设置', spec: './views/settings.js', open: m => m.openSettings() },
  { id: 'openHelp', title: '说明', spec: './views/settings.js', open: m => m.openHelp() },
  { id: 'openShortcuts', title: '键盘快捷键', spec: './views/settings.js', open: m => m.openShortcuts() },
  { id: 'openHistory', title: '抽卡记录', spec: './views/history.js', open: m => m.openHistory() },
  { id: 'openPoolDetails', title: '概率与卡池', spec: './pack-details.js', open: m => m.openPackDetails('base') },
];

const viewModules = Object.create(null);
const viewLoaders = Object.create(null);
const viewStatusEls = Object.create(null);
const utilityModules = Object.create(null);
const utilityLoaders = Object.create(null);
let cardModule = null;
let cardLoader = null;
let navToken = 0;
let dialogToken = 0;
let customImporter = null;

function defaultImportModule(spec) {
  if (spec === './card.js') return import('./card.js');
  if (spec === './views/binder.js') return import('./views/binder.js');
  if (spec === './views/archive.js') return import('./views/archive.js');
  if (spec === './views/trophy.js') return import('./views/trophy.js');
  if (spec === './views/market.js') return import('./views/market.js');
  if (spec === './views/astrolabe.js') return import('./views/astrolabe.js');
  if (spec === './views/settings.js') return import('./views/settings.js');
  if (spec === './views/history.js') return import('./views/history.js');
  if (spec === './pack-details.js') return import('./pack-details.js');
  return Promise.reject(new Error('unknown module: ' + spec));
}

function importModule(spec) {
  return customImporter ? customImporter(spec) : defaultImportModule(spec);
}

export function setDynamicImporter(fn) {
  customImporter = typeof fn === 'function' ? fn : null;
  for (const k of Object.keys(viewModules)) delete viewModules[k];
  for (const k of Object.keys(viewLoaders)) delete viewLoaders[k];
  for (const k of Object.keys(utilityModules)) delete utilityModules[k];
  for (const k of Object.keys(utilityLoaders)) delete utilityLoaders[k];
  cardModule = null;
  cardLoader = null;
}

function isOffline() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function offlineErrorCopy(subject) {
  return isOffline()
    ? `当前处于离线状态且「${esc(subject)}」尚未缓存，恢复网络后请点击重试。`
    : '网络连接中断或模块加载异常，请检查网络后点击重试。';
}

function clearViewStatus(name) {
  const el = viewStatusEls[name] || (typeof document !== 'undefined' ? $('viewStatus-' + name) : null);
  if (!el) return;
  el.hidden = true;
  el.innerHTML = '';
}

function showViewStatus(name, { loading = false, onRetry = null } = {}) {
  if (typeof document === 'undefined') return;
  const host = $('view-' + name);
  if (!host) return;
  let el = viewStatusEls[name] || $('viewStatus-' + name);
  if (!el && typeof document.createElement === 'function') {
    el = document.createElement('div');
    el.id = 'viewStatus-' + name;
    el.className = 'empty';
    if (typeof host.appendChild === 'function') host.appendChild(el);
    viewStatusEls[name] = el;
  }
  if (!el) return;
  const label = VIEW_LABELS[name] || name;
  el.hidden = false;
  if (loading) {
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = `<p class="muted">正在加载「${esc(label)}」…</p>`;
    return;
  }
  el.setAttribute('role', 'alert');
  el.setAttribute('aria-live', 'assertive');
  const retryId = `viewRetry-${name}`;
  el.innerHTML = `<p><b>「${esc(label)}」加载失败</b></p><p class="muted">${offlineErrorCopy(label)}</p><p><button class="btn primary" id="${retryId}" type="button">重试</button></p>`;
  const btn = (typeof el.querySelector === 'function' && el.querySelector('#' + retryId)) || $(retryId);
  if (btn && typeof onRetry === 'function') btn.onclick = onRetry;
}

function loadCard() {
  if (cardModule) return Promise.resolve(cardModule);
  if (!cardLoader) {
    cardLoader = importModule('./card.js').then(mod => {
      if (!mod) throw new Error('empty card module');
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
  if (typeof ctx.openCard === 'function' && !customImporter) {
    ctx.openCard(id, opts);
    return Promise.resolve(true);
  }
  if (!cardModule && typeof document !== 'undefined') {
    openDialog('符号详情', '<div class="empty" role="status" aria-live="polite"><p class="muted">正在加载符号详情…</p></div>');
  }
  return loadCard().then(mod => {
    if (token !== navToken || activeCardId !== id) return false;
    if (!mod || typeof mod.openCard !== 'function') {
      const retryId = 'dialogRetry';
      openDialog(
        '符号详情',
        `<div class="empty" role="alert"><p><b>符号详情加载失败</b></p><p class="muted">${offlineErrorCopy('符号详情')}</p><p><button class="btn primary" id="${retryId}" type="button">重试</button></p></div>`,
      );
      const dlg = typeof document !== 'undefined' ? $('dialog') : null;
      const btn = (dlg && typeof dlg.querySelector === 'function' && dlg.querySelector('#' + retryId)) || $(retryId);
      if (btn) btn.onclick = () => openCardLazy(id, opts, navToken);
      return false;
    }
    return mod.openCard(id, opts);
  }).catch(() => false);
}

function loadUtilityModule(spec) {
  if (utilityModules[spec]) return Promise.resolve(utilityModules[spec]);
  if (!utilityLoaders[spec]) {
    utilityLoaders[spec] = importModule(spec).then(mod => {
      if (!mod) throw new Error('empty module');
      utilityModules[spec] = mod;
      return mod;
    }).catch(err => {
      delete utilityLoaders[spec];
      throw err;
    });
  }
  return utilityLoaders[spec];
}

export function openUtilityDialog(spec) {
  if (!spec || typeof spec.open !== 'function') return Promise.resolve(false);
  const token = ++dialogToken;
  const cached = utilityModules[spec.spec];
  if (cached) {
    spec.open(cached);
    return Promise.resolve(true);
  }
  const title = spec.title || '加载中';
  openDialog(title, `<div class="empty" role="status" aria-live="polite"><p class="muted">正在加载「${esc(title)}」…</p></div>`);
  return loadUtilityModule(spec.spec).then(mod => {
    const dlg = typeof document !== 'undefined' ? $('dialog') : null;
    if (token !== dialogToken || (dlg && !dlg.open)) return false;
    spec.open(mod);
    return true;
  }).catch(() => {
    const dlg = typeof document !== 'undefined' ? $('dialog') : null;
    if (token !== dialogToken || (dlg && !dlg.open)) return false;
    const retryId = 'dialogRetry';
    openDialog(
      title,
      `<div class="empty" role="alert"><p><b>「${esc(title)}」加载失败</b></p><p class="muted">${offlineErrorCopy(title)}</p><p><button class="btn primary" id="${retryId}" type="button">重试</button></p></div>`,
    );
    const btn = (dlg && typeof dlg.querySelector === 'function' && dlg.querySelector('#' + retryId)) || $(retryId);
    if (btn) btn.onclick = () => openUtilityDialog(spec);
    return false;
  });
}

function loadView(name) {
  if (viewModules[name]) return Promise.resolve(viewModules[name]);
  if (!viewLoaders[name]) {
    let spec = null;
    if (name === 'binder') spec = './views/binder.js';
    else if (name === 'archive') spec = './views/archive.js';
    else if (name === 'trophy') spec = './views/trophy.js';
    else if (name === 'market') spec = './views/market.js';
    else if (name === 'astrolabe') spec = './views/astrolabe.js';
    else return Promise.resolve(null);
    viewLoaders[name] = importModule(spec).then(mod => {
      if (!mod) throw new Error('empty view module');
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
  clearViewStatus(name);
  if (name === 'binder' && typeof mod.renderBinder === 'function') mod.renderBinder();
  else if (name === 'astrolabe' && typeof mod.renderAstrolabe === 'function') mod.renderAstrolabe({ goHome: () => go('home') });
  else if (name === 'archive' && typeof mod.renderArchive === 'function') mod.renderArchive();
  else if (name === 'trophy' && typeof mod.renderTrophy === 'function') mod.renderTrophy();
  else if (name === 'market' && typeof mod.renderMarket === 'function') mod.renderMarket();
}

const DEFAULT_VIEW = 'home';
const VIEWS = new Set(['home', 'binder', 'astrolabe', 'archive', 'trophy', 'market']);

/* 兼容常用别名：#draw -> home，#workshop -> archive，#sky/#stars -> astrolabe */
const VIEW_ALIASES = {
  draw: 'home',
  workshop: 'archive',
  sky: 'astrolabe',
  stars: 'astrolabe',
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
let cardHistoryDepth = 0;
let modalHistoryPushed = false;
let ignorePopCount = 0;
let silentCloseCount = 0;
let routerBound = false;
let modalObserverBound = false;

function isGatedOff(key, features = FEATURES) {
  if (!key || !features) return false;
  const flag = FEATURE_GATES[key] || (key in features ? key : null);
  return !!(flag && !features[flag]);
}

function resolveView(raw, features = FEATURES) {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toLowerCase();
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

function isOverlayVisible(id) {
  if (typeof document === 'undefined') return false;
  const el = $(id);
  return Boolean(el && !el.hidden);
}

function isAnyDrawOverlayOpen() {
  return isOverlayVisible('resultOverlay') || isOverlayVisible('tenOverlay');
}

function isUtilityDialogOpen() {
  if (typeof document === 'undefined') return false;
  const dlg = $('dialog');
  return Boolean(dlg && dlg.open && !activeCardId);
}

function unlockBackgroundLandmarks() {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
  document.querySelectorAll(BG_LANDMARK_SEL).forEach(el => {
    if (typeof el.removeAttribute === 'function') el.removeAttribute('aria-hidden');
    if ('inert' in el) el.inert = false;
  });
}

function closeDrawOverlaysCleanly() {
  if (typeof document === 'undefined') return false;
  let closed = false;
  const res = $('resultOverlay');
  if (res && !res.hidden) {
    res.hidden = true;
    closed = true;
  }
  const ten = $('tenOverlay');
  if (ten && !ten.hidden) {
    ten.hidden = true;
    closed = true;
  }
  const cutin = $('cutin');
  if (cutin && !cutin.hidden) cutin.hidden = true;
  const skipBtn = $('skipCeremony');
  if (skipBtn && !skipBtn.hidden) skipBtn.hidden = true;
  if (document.body && document.body.classList && typeof document.body.classList.remove === 'function') {
    document.body.classList.remove('shake-ur');
  }
  if (closed) unlockBackgroundLandmarks();
  return closed;
}

function pushModalGuard(kind) {
  if (modalHistoryPushed) return;
  if (typeof history === 'undefined' || typeof history.pushState !== 'function' || typeof location === 'undefined') return;
  const curHash = location.hash || ('#' + (ctx.view || DEFAULT_VIEW));
  const url = curHash || (location.pathname + location.search);
  try {
    history.pushState({ view: ctx.view || DEFAULT_VIEW, card: null, modal: kind }, '', url);
    modalHistoryPushed = true;
  } catch {}
}

function popModalGuard() {
  if (!modalHistoryPushed) return;
  modalHistoryPushed = false;
  if (typeof history === 'undefined' || typeof history.back !== 'function') return;
  const token = navToken;
  const doPop = () => {
    if (navToken !== token || isAnyDrawOverlayOpen() || isUtilityDialogOpen()) return;
    if (history.state && history.state.modal) {
      ignorePopCount++;
      try {
        history.back();
      } catch {
        ignorePopCount = Math.max(0, ignorePopCount - 1);
      }
    }
  };
  if (typeof queueMicrotask === 'function') queueMicrotask(doPop);
  else Promise.resolve().then(doPop);
}

function bindModalObservers() {
  if (modalObserverBound || typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
  modalObserverBound = true;

  const syncOverlayGuard = () => {
    if (isAnyDrawOverlayOpen()) {
      pushModalGuard('overlay');
    } else if (!isUtilityDialogOpen()) {
      popModalGuard();
    }
  };

  for (const id of ['resultOverlay', 'tenOverlay']) {
    const ov = $(id);
    if (ov) {
      new MutationObserver(syncOverlayGuard).observe(ov, { attributes: true, attributeFilter: ['hidden'] });
    }
  }

  const dlg = $('dialog');
  if (dlg) {
    new MutationObserver(() => {
      if (dlg.open && !activeCardId && !(dlg.dataset && dlg.dataset.inspCard)) {
        pushModalGuard('dialog');
      }
    }).observe(dlg, { attributes: true, attributeFilter: ['open'] });
  }
}

function bindUtilityDialogButtons() {
  if (typeof document === 'undefined') return;
  for (const spec of UTILITY_DIALOGS) {
    const btn = $(spec.id);
    if (btn) btn.onclick = () => openUtilityDialog(spec);
  }
}

function requestSwLazyWarmup() {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker || navigator.onLine === false) return;
  const ctrl = navigator.serviceWorker.controller;
  if (ctrl && typeof ctrl.postMessage === 'function') {
    try { ctrl.postMessage({ type: 'WARM_LAZY_MODULES' }); } catch {}
  }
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
    cardHistoryDepth = 0;
    closeDialogSilently();
  }
  if (isAnyDrawOverlayOpen()) {
    modalHistoryPushed = false;
    closeDrawOverlaysCleanly();
  }
  const pending = applyView(target, { scroll: opts.scroll !== false });
  if (historyMode !== 'none') {
    writeHistory(historyMode, { view: target, card: null }, '#' + target);
  }
  return pending;
}

function syncFromLocation(state, { initial = false, fromPopstate = false } = {}) {
  if (fromPopstate && ignorePopCount > 0) {
    ignorePopCount--;
    return;
  }

  // 浏览器后退时若抽卡遮罩层或工具弹窗正打开，优先干净关闭浮层而不切走底层视图
  if (!initial && fromPopstate) {
    const hadModalGuard = modalHistoryPushed;
    if (isAnyDrawOverlayOpen()) {
      modalHistoryPushed = false;
      closeDrawOverlaysCleanly();
      if (!hadModalGuard) {
        writeHistory('push', { view: ctx.view || DEFAULT_VIEW, card: null }, '#' + (ctx.view || DEFAULT_VIEW));
      }
      renderAll();
      return;
    }
    if (isUtilityDialogOpen()) {
      modalHistoryPushed = false;
      dialogToken++;
      closeDialogSilently();
      if (!hadModalGuard) {
        writeHistory('push', { view: ctx.view || DEFAULT_VIEW, card: null }, '#' + (ctx.view || DEFAULT_VIEW));
      }
      return;
    }
    modalHistoryPushed = false;
  }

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
    if (fromPopstate && cardHistoryDepth > 0) cardHistoryDepth--;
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
    cardHistoryDepth = 0;
    dialogToken++;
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

export function initRouter() {
  if (!routerBound && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    routerBound = true;
    window.addEventListener('popstate', e => syncFromLocation(e && e.state, { fromPopstate: true }));
    window.addEventListener('hashchange', () => syncFromLocation(typeof history !== 'undefined' ? history.state : null));
    const dlg = typeof document !== 'undefined' ? $('dialog') : null;
    if (dlg && typeof dlg.addEventListener === 'function') {
      dlg.addEventListener('close', () => {
        if (silentCloseCount > 0) {
          silentCloseCount--;
          return;
        }
        if (dlg.open) return;
        if (!activeCardId) {
          dialogToken++;
          popModalGuard();
          return;
        }
        activeCardId = null;
        const depth = cardHistoryDepth;
        cardHistoryDepth = 0;
        if (depth > 0 && typeof history !== 'undefined' && typeof history.back === 'function') {
          const closeToken = navToken;
          const doPop = () => {
            if (navToken !== closeToken || activeCardId) return;
            try {
              if (depth > 1 && typeof history.go === 'function') history.go(-depth);
              else history.back();
            } catch {
              writeHistory('replace', { view: ctx.view, card: null }, '#' + ctx.view);
            }
          };
          if (typeof queueMicrotask === 'function') queueMicrotask(doPop);
          else Promise.resolve().then(doPop);
        } else {
          writeHistory('replace', { view: ctx.view, card: null }, '#' + ctx.view);
        }
      });
    }
    bindModalObservers();
    bindUtilityDialogButtons();
    requestSwLazyWarmup();
  }
  syncFromLocation(typeof history !== 'undefined' ? history.state : null, { initial: true });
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
  showViewStatus(v, { loading: true });
  return loadView(v).then(loaded => {
    if (token !== navToken || ctx.view !== v) return;
    if (loaded) {
      renderLoadedView(v, loaded);
    } else {
      showViewStatus(v, {
        loading: false,
        onRetry: () => renderAll(navToken),
      });
    }
  }).catch(() => {
    if (token !== navToken || ctx.view !== v) return;
    showViewStatus(v, {
      loading: false,
      onRetry: () => renderAll(navToken),
    });
  });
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
  if (mode === 'push') cardHistoryDepth++;
  writeHistory(mode, { view: ctx.view, card: id }, cardHash(id));
};


