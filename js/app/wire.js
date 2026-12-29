/* 接线：一次性把 DOM 事件、粒子背景、自检钩子挂上。 */
import { ctx } from './ctx.js';
import { $ } from './dom.js';
import { sfx } from './sfx.js';
import { isTypingTarget, resolveShortcut } from './shortcuts.js';
import { pack3d, tenPull, tearAndDraw, stepSpread, setBurst, pstate } from './pull.js';
import { go } from './router.js';
import { isSingleKeyShortcutsEnabled } from './prefs.js';

let settingsLoader = null;
const loadSettings = () => {
  if (!settingsLoader) {
    settingsLoader = import('./views/settings.js').catch(err => {
      settingsLoader = null;
      throw err;
    });
  }
  return settingsLoader;
};

let historyLoader = null;
const loadHistory = () => {
  if (!historyLoader) {
    historyLoader = import('./views/history.js').catch(err => {
      historyLoader = null;
      throw err;
    });
  }
  return historyLoader;
};

let packDetailsLoader = null;
const loadPackDetails = () => {
  if (!packDetailsLoader) {
    packDetailsLoader = import('./pack-details.js').catch(err => {
      packDetailsLoader = null;
      throw err;
    });
  }
  return packDetailsLoader;
};

const Econ = window.MysticaEconomy;
const renderAll = () => ctx.renderAll();

const FOCUSABLE_SEL = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const INTERACTIVE_SEL = 'button, a[href], input, textarea, select, summary, [role="button"], [role="link"], [role="tab"], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
const BG_LANDMARK_SEL = '.top-bar, header.hero, main#main, nav.dock, footer.foot';

function onEl(id, prop, fn) {
  const el = $(id);
  if (el) el[prop] = fn;
}

function isReducedMotion() {
  return Boolean(window.MysticaMotion && window.MysticaMotion.prefersReducedMotion());
}

function getFocusables(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  return [...root.querySelectorAll(FOCUSABLE_SEL)].filter(el => {
    if (el.hidden || el.disabled) return false;
    if (el.closest && el.closest('[hidden], [aria-hidden="true"]')) return false;
    if (typeof el.getClientRects === 'function') return el.getClientRects().length > 0;
    return true;
  });
}

function getActiveModal() {
  const dlg = $('dialog');
  if (dlg && dlg.open) return dlg;
  const ten = $('tenOverlay');
  if (ten && !ten.hidden) return ten;
  const res = $('resultOverlay');
  if (res && !res.hidden) return res;
  return null;
}

function bindCoreControls() {
  onEl('dialogClose', 'onclick', () => { const d = $('dialog'); if (d && d.open) d.close(); });
  onEl('openData', 'onclick', () => loadSettings().then(m => m.openSaveData()).catch(() => {}));
  onEl('openAbout', 'onclick', () => loadSettings().then(m => m.openSettings()).catch(() => {}));
  onEl('openHelp', 'onclick', () => loadSettings().then(m => m.openHelp()).catch(() => {}));
  onEl('openShortcuts', 'onclick', () => loadSettings().then(m => m.openShortcuts()).catch(() => {}));
  onEl('openHistory', 'onclick', () => loadHistory().then(m => m.openHistory()).catch(() => {}));
  onEl('openPoolDetails', 'onclick', () => loadPackDetails().then(m => m.openPackDetails('base')).catch(() => {}));

  if (pack3d.ok) {
    const stage = document.querySelector('.stage');
    if (stage) {
      let stageRect = null;
      stage.addEventListener('pointerenter', () => { stageRect = stage.getBoundingClientRect(); }, { passive: true });
      stage.addEventListener('pointermove', e => {
        if (isReducedMotion()) { pack3d.setTilt(0, 0); return; }
        const r = stageRect || (stageRect = stage.getBoundingClientRect());
        if (!r || !r.width || !r.height) return;
        pack3d.setTilt(((e.clientY - r.top) / r.height - 0.5) * -2, ((e.clientX - r.left) / r.width - 0.5) * 2);
      }, { passive: true });
      stage.addEventListener('pointerleave', () => { stageRect = null; pack3d.setTilt(0, 0); }, { passive: true });
      window.addEventListener('resize', () => { stageRect = null; }, { passive: true });
    }
  }

  onEl('pouch', 'onclick', () => tearAndDraw());
  onEl('drawOne', 'onclick', () => tearAndDraw());
  onEl('drawTen', 'onclick', () => { if (tenPull(Econ.TEN_PULL_COST)) renderAll(); });
  onEl('tenClose', 'onclick', () => { $('tenOverlay').hidden = true; renderAll(); });
  onEl('tenOverlay', 'onclick', e => { if (e.target === $('tenOverlay')) { $('tenOverlay').hidden = true; renderAll(); } });
  onEl('tenAgain', 'onclick', () => { $('tenOverlay').hidden = true; if (tenPull(Econ.TEN_PULL_COST)) renderAll(); });

  document.querySelectorAll('.dock-btn').forEach(b => { b.onclick = () => go(b.dataset.view); });
  const empty = $('binderEmpty');
  if (empty) empty.hidden = true;
  onEl('skipCeremony', 'onclick', e => { e.stopPropagation(); if (pstate.ceremony) pstate.ceremony.skip(); });

  const closeResult = () => {
    if (pstate.revealing && pstate.ceremony) { pstate.ceremony.skip(); return; }
    $('resultOverlay').hidden = true;
    renderAll();
  };
  onEl('resultClose', 'onclick', closeResult);
  onEl('resultOverlay', 'onclick', e => {
    if (e.target === $('resultOverlay')) closeResult();
  });
}

function bindOverlayFocusManagement() {
  /* 遮罩层焦点管理：打开时记录触发者、锁定背景并播报结果，关闭时还回焦点 */
  let overlayTrigger = null;
  let overlayTriggerSel = '';
  let lastBgActive = null;
  let lastBgActiveSel = '';
  const escCss = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape
    : s => String(s).replace(/["\\]/g, '\\$&');

  const describeTrigger = el => {
    if (!el || typeof el.getAttribute !== 'function') return '';
    if (el.id) return `#${escCss(el.id)}`;
    for (const attr of ['data-buy', 'data-card', 'data-shelf', 'data-view', 'data-quest', 'data-ms', 'data-claim']) {
      const val = el.getAttribute(attr);
      if (val) return `[${attr}="${escCss(val)}"]`;
    }
    return '';
  };

  document.addEventListener('focusin', e => {
    const t = e.target;
    if (t && t !== document.body && typeof t.closest === 'function' && !t.closest('.overlay') && !t.closest('dialog')) {
      lastBgActive = t;
      lastBgActiveSel = describeTrigger(t);
    }
  });

  const syncBgInert = () => {
    const anyOpen = !($('resultOverlay')?.hidden ?? true) || !($('tenOverlay')?.hidden ?? true);
    document.querySelectorAll(BG_LANDMARK_SEL).forEach(el => {
      if (anyOpen) {
        el.setAttribute('aria-hidden', 'true');
        el.inert = true;
      } else {
        el.removeAttribute('aria-hidden');
        el.inert = false;
      }
    });
    return anyOpen;
  };

  const focusOverlay = (ov, preferredId) => {
    const pref = preferredId ? $(preferredId) : null;
    if (pref && !pref.hidden && !pref.disabled && typeof pref.focus === 'function') {
      try { pref.focus({ preventScroll: true }); return; } catch {}
    }
    const target = getFocusables(ov)[0] || ov;
    if (target && typeof target.focus === 'function') {
      try { target.focus({ preventScroll: true }); } catch {}
    }
  };

  const restoreOverlayFocus = () => {
    let target = overlayTrigger;
    const sel = overlayTriggerSel;
    overlayTrigger = null;
    overlayTriggerSel = '';
    if ((!target || !target.isConnected) && sel) {
      try { target = document.querySelector(sel); } catch {}
    }
    if (target && target.isConnected && !target.closest('[hidden]') && typeof target.focus === 'function') {
      try { target.focus({ preventScroll: true }); return; } catch {}
    }
    const fallback = (ctx.view === 'home' && $('drawOne')) || $('main');
    if (fallback && typeof fallback.focus === 'function') {
      try { fallback.focus({ preventScroll: true }); } catch {}
    }
  };

  if (typeof MutationObserver === 'undefined') return;
  const watchOverlay = (id, preferredFocusId, onOpenAnnounce) => {
    const ov = $(id);
    if (!ov) return;
    let wasHidden = ov.hidden;
    new MutationObserver(() => {
      const nowHidden = ov.hidden;
      if (nowHidden === wasHidden) return;
      wasHidden = nowHidden;
      if (!nowHidden) {
        const active = document.activeElement;
        if (!overlayTrigger) {
          if (active && active !== document.body && !active.closest('.overlay')) {
            overlayTrigger = active;
            overlayTriggerSel = describeTrigger(active);
          } else if (lastBgActive || lastBgActiveSel) {
            overlayTrigger = lastBgActive;
            overlayTriggerSel = lastBgActiveSel;
          }
        }
        syncBgInert();
        requestAnimationFrame(() => {
          if (!ov.hidden) {
            focusOverlay(ov, preferredFocusId);
            if (onOpenAnnounce) onOpenAnnounce();
          }
        });
      } else {
        const stillOpen = syncBgInert();
        if (!stillOpen && !($('dialog') && $('dialog').open)) restoreOverlayFocus();
      }
    }).observe(ov, { attributes: true, attributeFilter: ['hidden'] });
  };

  watchOverlay('resultOverlay', 'resultClose');
  watchOverlay('tenOverlay', 'tenClose');
}

function getActiveModalKind() {
  const dlg = $('dialog');
  if (dlg && dlg.open) return 'dialog';
  const ten = $('tenOverlay');
  if (ten && !ten.hidden) return 'ten';
  const res = $('resultOverlay');
  if (res && !res.hidden) return 'result';
  return null;
}

function focusTenSpreadCard(delta) {
  const grid = $('tenGrid');
  if (!grid) return false;
  const items = [...grid.querySelectorAll('[data-card]')];
  if (!items.length) return false;
  const cur = items.indexOf(document.activeElement);
  const next = cur < 0
    ? (delta > 0 ? 0 : items.length - 1)
    : (cur + delta + items.length) % items.length;
  items[next].focus({ preventScroll: true });
  sfx.flip();
  return true;
}

function bindKeyboardShortcuts() {
  // 键盘：焦点陷阱 + Escape 关闭 + 1/0/Space 抽卡 + ? 快捷键速查表 + ←/→ 切卡
  document.addEventListener('keydown', e => {
    const activeModal = getActiveModal();
    if (e.key === 'Tab' && activeModal) {
      const list = getFocusables(activeModal);
      if (!list.length) {
        e.preventDefault();
        if (typeof activeModal.focus === 'function') activeModal.focus({ preventScroll: true });
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      const cur = document.activeElement;
      if (!activeModal.contains(cur)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus({ preventScroll: true });
        return;
      }
      if (e.shiftKey && cur === first) {
        e.preventDefault();
        last.focus({ preventScroll: true });
        return;
      }
      if (!e.shiftKey && cur === last) {
        e.preventDefault();
        first.focus({ preventScroll: true });
        return;
      }
      return;
    }

    const dlg = $('dialog');
    const filterPanel = $('binderFilterPanel');
    const astroTooltip = $('astroTooltip');
    const target = e.target;
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    if (e.key !== 'Escape' && (isTypingTarget(target) || isTypingTarget(activeEl))) return;
    const interactive = Boolean(target && typeof target.closest === 'function' && target.closest(INTERACTIVE_SEL));
    const activeModalKind = getActiveModalKind();
    const action = resolveShortcut(e, {
      view: ctx.view,
      activeModal: activeModalKind,
      shortcutsOpen: Boolean(dlg && dlg.open && dlg.dataset && dlg.dataset.shortcutsDialog === '1'),
      revealing: Boolean(pstate.revealing && pstate.ceremony),
      filterPanelOpen: Boolean(filterPanel && !filterPanel.hidden),
      tooltipOpen: Boolean(astroTooltip && !astroTooltip.hidden),
      interactive,
      charShortcuts: isSingleKeyShortcutsEnabled(),
    });
    if (!action) return;

    if (action === 'close-tooltip') {
      e.preventDefault();
      if (typeof ctx.dismissAstrolabeTooltip === 'function') ctx.dismissAstrolabeTooltip();
      else if (astroTooltip) astroTooltip.hidden = true;
      return;
    }
    if (action === 'skip-ceremony') {
      e.preventDefault();
      pstate.ceremony.skip();
      return;
    }
    if (action === 'close-modal') {
      if (dlg && dlg.open) { e.preventDefault(); dlg.close(); return; }
      if ($('tenOverlay') && !$('tenOverlay').hidden) { e.preventDefault(); $('tenOverlay').hidden = true; renderAll(); return; }
      if ($('resultOverlay') && !$('resultOverlay').hidden) { e.preventDefault(); $('resultOverlay').hidden = true; renderAll(); return; }
      return;
    }
    if (action === 'close-filter') {
      e.preventDefault();
      filterPanel.hidden = true;
      const toggle = $('filterToggle');
      if (toggle) {
        toggle.setAttribute('aria-expanded', 'false');
        if (toggle.classList) toggle.classList.remove('is-open');
        toggle.focus({ preventScroll: true });
      }
      return;
    }
    if (action === 'open-shortcuts') {
      e.preventDefault();
      loadSettings().then(m => m.openShortcuts()).catch(() => {});
      return;
    }
    if (action === 'close-shortcuts') {
      e.preventDefault();
      if (dlg && dlg.open) dlg.close();
      return;
    }
    if (action === 'draw-one' || action === 'draw-space') {
      e.preventDefault();
      tearAndDraw();
      return;
    }
    if (action === 'draw-ten') {
      e.preventDefault();
      if (tenPull(Econ.TEN_PULL_COST)) renderAll();
      return;
    }
    if (action === 'open-history') {
      e.preventDefault();
      loadHistory().then(m => m.openHistory()).catch(() => {});
      return;
    }
    if (action === 'open-details') {
      e.preventDefault();
      loadPackDetails().then(m => m.openPackDetails('base')).catch(() => {});
      return;
    }
    if (action === 'modal-prev' || action === 'modal-next') {
      const delta = action === 'modal-prev' ? -1 : 1;
      const kind = getActiveModalKind();
      if (kind === 'ten' && focusTenSpreadCard(delta)) {
        e.preventDefault();
      } else if (kind === 'result' && stepSpread(delta)) {
        e.preventDefault();
      }
    }
  });
}

export function bindEvents() {
  bindCoreControls();
  bindOverlayFocusManagement();
  bindKeyboardShortcuts();
}

export function startStars() {
  (function stars() {
    const cv = $('fx');
    if (!cv) return;
    const g = cv.getContext('2d');
    if (!g) return;
    const mq = window.matchMedia ? window.matchMedia((window.MysticaMotion && window.MysticaMotion.QUERY) || '(prefers-reduced-motion: reduce)') : null;
    const isReduced = () => Boolean(window.MysticaMotion && window.MysticaMotion.prefersReducedMotion({ mql: mq }));
    const isPaused = () => Boolean(document.hidden || ctx.view !== 'home');
    let w = 0, h = 0, dots = [], rafId = 0;
    const resize = () => {
      const r = cv.getBoundingClientRect();
      if (!r || r.width <= 0 || r.height <= 0) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      w = cv.width = Math.round(r.width * dpr);
      h = cv.height = Math.round(r.height * dpr);
      dots = Array.from({ length: 40 }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        r: (Math.random() * 1.4 + 0.4) * dpr,
        a: Math.random(), s: 0.002 + Math.random() * 0.004,
      }));
    };
    const parts = [];
    setBurst(() => {
      if (isReduced() || isPaused()) return;
      if (w <= 0 || h <= 0) resize();
      if (w <= 0 || h <= 0) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      const cx = w / 2, cy = h * 0.44;
      for (let i = 0; i < 30; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
        const sp = (2 + Math.random() * 6) * dpr;
        parts.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, r: (1 + Math.random() * 2) * dpr });
      }
    });
    const drawFrame = animate => {
      if (w <= 0 || h <= 0) return;
      g.clearRect(0, 0, w, h);
      g.fillStyle = '#d9b45a';
      for (let i = 0; i < dots.length; i++) {
        const d = dots[i];
        if (animate) d.a += d.s;
        const o = 0.25 + Math.sin(d.a) * 0.22;
        if (o <= 0) continue;
        g.globalAlpha = o;
        g.beginPath();
        g.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        g.fill();
      }
      if (animate && parts.length) {
        const dpr = Math.min(2, devicePixelRatio || 1);
        g.fillStyle = '#d6b260';
        for (let i = parts.length - 1; i >= 0; i--) {
          const p = parts[i];
          p.x += p.vx; p.y += p.vy; p.vy += 0.16 * dpr; p.vx *= 0.99; p.life -= 0.016;
          if (p.life <= 0) { parts.splice(i, 1); continue; }
          g.globalAlpha = p.life * 0.9;
          g.beginPath();
          g.arc(p.x, p.y, p.r * p.life, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.globalAlpha = 1;
    };
    const loop = () => {
      rafId = 0;
      if (isPaused()) return;
      if (isReduced()) { parts.length = 0; drawFrame(false); return; }
      drawFrame(true);
      rafId = requestAnimationFrame(loop);
    };
    const syncMotion = () => {
      if (isPaused()) {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        return;
      }
      if (w <= 0 || h <= 0) resize();
      if (isReduced()) {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        parts.length = 0;
        drawFrame(false);
      } else if (!rafId) {
        loop();
      }
    };
    resize();
    addEventListener('resize', () => { resize(); if (!isPaused() && isReduced()) drawFrame(false); }, { passive: true });
    document.addEventListener('visibilitychange', syncMotion);
    if (mq && mq.addEventListener) mq.addEventListener('change', syncMotion);
    if (typeof MutationObserver !== 'undefined' && document.body) {
      new MutationObserver(syncMotion).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-view'] });
    }
    syncMotion();
  })();
}

export function bootDevHooks() {
  window.addEventListener('error', e => { document.title = 'ERR:' + (e.message || 'unknown'); });
  const localHost = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/.test(location.hostname)
    || location.protocol === 'file:';
  if (!localHost) return;
  const sp = new URLSearchParams(location.search);
  if (sp.has('smoke') || sp.has('act')) {
    import('./dev-hooks.js').then(m => m.runDevHooks(sp)).catch(() => {});
  }
}

