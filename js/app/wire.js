/* 接线：一次性把 DOM 事件、粒子背景、自检钩子挂上。 */
import { STORE, ctx } from './ctx.js';
import { $ } from './dom.js';
import { isSingleKeyShortcutsEnabled } from './prefs.js';
import {
  applyDraw,
  drawAndShow,
  pack3d,
  pstate,
  rng,
  setBurst,
  showResult,
  stepSpread,
  tearAndDraw,
  tenPull,
} from './pull.js';
import { go } from './router.js';
import { sfx } from './sfx.js';
import { isTypingTarget, resolveShortcut } from './shortcuts.js';
import { collect, levelState, persist, questTrack } from './store.js';
import { renderHome } from './views/home.js';

let settingsLoader = null;
const loadSettings = () => {
  if (!settingsLoader) {
    settingsLoader = import('./views/settings.js').catch((err) => {
      settingsLoader = null;
      throw err;
    });
  }
  return settingsLoader;
};

let historyLoader = null;
const loadHistory = () => {
  if (!historyLoader) {
    historyLoader = import('./views/history.js').catch((err) => {
      historyLoader = null;
      throw err;
    });
  }
  return historyLoader;
};

let packDetailsLoader = null;
const loadPackDetails = () => {
  if (!packDetailsLoader) {
    packDetailsLoader = import('./pack-details.js').catch((err) => {
      packDetailsLoader = null;
      throw err;
    });
  }
  return packDetailsLoader;
};

const Econ = window.MysticaEconomy;
const Face = window.MysticaFace;
const pool = ctx.pool;
const data = ctx.data;
const renderAll = () => ctx.renderAll();

const FOCUSABLE_SEL =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const INTERACTIVE_SEL =
  'button, a[href], input, textarea, select, summary, [role="button"], [role="link"], [role="tab"], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
const BG_LANDMARK_SEL = '.top-bar, header.hero, main#main, nav.dock, footer.foot';

function onEl(id, prop, fn) {
  const el = $(id);
  if (el) el[prop] = fn;
}

function isReducedMotion() {
  return Boolean(window.MysticaMotion?.prefersReducedMotion());
}

function getFocusables(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  return [...root.querySelectorAll(FOCUSABLE_SEL)].filter((el) => {
    if (el.hidden || el.disabled) return false;
    if (el.closest?.('[hidden], [aria-hidden="true"]')) return false;
    if (typeof el.getClientRects === 'function') return el.getClientRects().length > 0;
    return true;
  });
}

function getActiveModal() {
  const dlg = $('dialog');
  if (dlg?.open) return dlg;
  const ten = $('tenOverlay');
  if (ten && !ten.hidden) return ten;
  const res = $('resultOverlay');
  if (res && !res.hidden) return res;
  return null;
}

function bindCoreControls() {
  onEl('dialogClose', 'onclick', () => {
    const d = $('dialog');
    if (d?.open) d.close();
  });
  onEl('openData', 'onclick', () =>
    loadSettings()
      .then((m) => m.openSaveData())
      .catch(() => {})
  );
  onEl('openAbout', 'onclick', () =>
    loadSettings()
      .then((m) => m.openSettings())
      .catch(() => {})
  );
  onEl('openHelp', 'onclick', () =>
    loadSettings()
      .then((m) => m.openHelp())
      .catch(() => {})
  );
  onEl('openShortcuts', 'onclick', () =>
    loadSettings()
      .then((m) => m.openShortcuts())
      .catch(() => {})
  );
  onEl('openHistory', 'onclick', () =>
    loadHistory()
      .then((m) => m.openHistory())
      .catch(() => {})
  );
  onEl('openPoolDetails', 'onclick', () =>
    loadPackDetails()
      .then((m) => m.openPackDetails('base'))
      .catch(() => {})
  );

  if (pack3d.ok) {
    const stage = document.querySelector('.stage');
    if (stage) {
      let stageRect = null;
      stage.addEventListener(
        'pointerenter',
        () => {
          stageRect = stage.getBoundingClientRect();
        },
        { passive: true }
      );
      stage.addEventListener(
        'pointermove',
        (e) => {
          if (isReducedMotion()) {
            pack3d.setTilt(0, 0);
            return;
          }
          const r = stageRect || (stageRect = stage.getBoundingClientRect());
          if (!r || !r.width || !r.height) return;
          pack3d.setTilt(((e.clientY - r.top) / r.height - 0.5) * -2, ((e.clientX - r.left) / r.width - 0.5) * 2);
        },
        { passive: true }
      );
      stage.addEventListener(
        'pointerleave',
        () => {
          stageRect = null;
          pack3d.setTilt(0, 0);
        },
        { passive: true }
      );
      window.addEventListener(
        'resize',
        () => {
          stageRect = null;
        },
        { passive: true }
      );
    }
  }

  onEl('pouch', 'onclick', () => tearAndDraw());
  onEl('drawOne', 'onclick', () => tearAndDraw());
  onEl('drawTen', 'onclick', () => {
    if (tenPull(Econ.TEN_PULL_COST)) renderAll();
  });
  onEl('tenClose', 'onclick', () => {
    $('tenOverlay').hidden = true;
    renderAll();
  });
  onEl('tenOverlay', 'onclick', (e) => {
    if (e.target === $('tenOverlay')) {
      $('tenOverlay').hidden = true;
      renderAll();
    }
  });
  onEl('tenAgain', 'onclick', () => {
    $('tenOverlay').hidden = true;
    if (tenPull(Econ.TEN_PULL_COST)) renderAll();
  });

  for (const b of document.querySelectorAll('.dock-btn')) {
    b.onclick = () => go(b.dataset.view);
  }
  const empty = $('binderEmpty');
  if (empty) empty.hidden = true;
  onEl('skipCeremony', 'onclick', (e) => {
    e.stopPropagation();
    if (pstate.ceremony) pstate.ceremony.skip();
  });

  const closeResult = () => {
    if (pstate.revealing && pstate.ceremony) {
      pstate.ceremony.skip();
      return;
    }
    $('resultOverlay').hidden = true;
    renderAll();
  };
  onEl('resultClose', 'onclick', closeResult);
  onEl('resultOverlay', 'onclick', (e) => {
    if (e.target === $('resultOverlay')) closeResult();
  });
}

function bindOverlayFocusManagement() {
  /* 遮罩层焦点管理：打开时记录触发者、锁定背景并播报结果，关闭时还回焦点 */
  let overlayTrigger = null;
  let overlayTriggerSel = '';
  let lastBgActive = null;
  let lastBgActiveSel = '';
  const escCss =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape
      : (s) => String(s).replace(/["\\]/g, '\\$&');

  const describeTrigger = (el) => {
    if (!el || typeof el.getAttribute !== 'function') return '';
    if (el.id) return `#${escCss(el.id)}`;
    for (const attr of ['data-buy', 'data-card', 'data-shelf', 'data-view', 'data-quest', 'data-ms', 'data-claim']) {
      const val = el.getAttribute(attr);
      if (val) return `[${attr}="${escCss(val)}"]`;
    }
    return '';
  };

  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (t && t !== document.body && typeof t.closest === 'function' && !t.closest('.overlay') && !t.closest('dialog')) {
      lastBgActive = t;
      lastBgActiveSel = describeTrigger(t);
    }
  });

  const syncBgInert = () => {
    const anyOpen = !($('resultOverlay')?.hidden ?? true) || !($('tenOverlay')?.hidden ?? true);
    for (const el of document.querySelectorAll(BG_LANDMARK_SEL)) {
      if (anyOpen) {
        el.setAttribute('aria-hidden', 'true');
        el.inert = true;
      } else {
        el.removeAttribute('aria-hidden');
        el.inert = false;
      }
    }
    return anyOpen;
  };

  const focusOverlay = (ov, preferredId) => {
    const pref = preferredId ? $(preferredId) : null;
    if (pref && !pref.hidden && !pref.disabled && typeof pref.focus === 'function') {
      try {
        pref.focus({ preventScroll: true });
        return;
      } catch {}
    }
    const target = getFocusables(ov)[0] || ov;
    if (target && typeof target.focus === 'function') {
      try {
        target.focus({ preventScroll: true });
      } catch {}
    }
  };

  const restoreOverlayFocus = () => {
    let target = overlayTrigger;
    const sel = overlayTriggerSel;
    overlayTrigger = null;
    overlayTriggerSel = '';
    if ((!target || !target.isConnected) && sel) {
      try {
        target = document.querySelector(sel);
      } catch {}
    }
    if (target?.isConnected && !target.closest('[hidden]') && typeof target.focus === 'function') {
      try {
        target.focus({ preventScroll: true });
        return;
      } catch {}
    }
    const fallback = (ctx.view === 'home' && $('drawOne')) || $('main');
    if (fallback && typeof fallback.focus === 'function') {
      try {
        fallback.focus({ preventScroll: true });
      } catch {}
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
        if (!stillOpen && !$('dialog')?.open) restoreOverlayFocus();
      }
    }).observe(ov, { attributes: true, attributeFilter: ['hidden'] });
  };

  watchOverlay('resultOverlay', 'resultClose');
  watchOverlay('tenOverlay', 'tenClose');
}

function getActiveModalKind() {
  const dlg = $('dialog');
  if (dlg?.open) return 'dialog';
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
  const next = cur < 0 ? (delta > 0 ? 0 : items.length - 1) : (cur + delta + items.length) % items.length;
  items[next].focus({ preventScroll: true });
  sfx.flip();
  return true;
}

function bindKeyboardShortcuts() {
  // 键盘：焦点陷阱 + Escape 关闭 + 1/0/Space 抽卡 + ? 快捷键速查表 + ←/→ 切卡
  document.addEventListener('keydown', (e) => {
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
      shortcutsOpen: Boolean(dlg?.open && dlg.dataset && dlg.dataset.shortcutsDialog === '1'),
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
      if (dlg?.open) {
        e.preventDefault();
        dlg.close();
        return;
      }
      if ($('tenOverlay') && !$('tenOverlay').hidden) {
        e.preventDefault();
        $('tenOverlay').hidden = true;
        renderAll();
        return;
      }
      if ($('resultOverlay') && !$('resultOverlay').hidden) {
        e.preventDefault();
        $('resultOverlay').hidden = true;
        renderAll();
        return;
      }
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
      loadSettings()
        .then((m) => m.openShortcuts())
        .catch(() => {});
      return;
    }
    if (action === 'close-shortcuts') {
      e.preventDefault();
      if (dlg?.open) dlg.close();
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
      loadHistory()
        .then((m) => m.openHistory())
        .catch(() => {});
      return;
    }
    if (action === 'open-details') {
      e.preventDefault();
      loadPackDetails()
        .then((m) => m.openPackDetails('base'))
        .catch(() => {});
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
    const mq = window.matchMedia
      ? window.matchMedia(window.MysticaMotion?.QUERY || '(prefers-reduced-motion: reduce)')
      : null;
    const isReduced = () => Boolean(window.MysticaMotion?.prefersReducedMotion({ mql: mq }));
    const isPaused = () => Boolean(document.hidden || ctx.view !== 'home');
    let w = 0;
    let h = 0;
    let dots = [];
    let rafId = 0;
    const resize = () => {
      const r = cv.getBoundingClientRect();
      if (!r || r.width <= 0 || r.height <= 0) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      w = cv.width = Math.round(r.width * dpr);
      h = cv.height = Math.round(r.height * dpr);
      dots = Array.from({ length: 40 }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: (Math.random() * 1.4 + 0.4) * dpr,
        a: Math.random(),
        s: 0.002 + Math.random() * 0.004,
      }));
    };
    const parts = [];
    setBurst(() => {
      if (isReduced() || isPaused()) return;
      if (w <= 0 || h <= 0) resize();
      if (w <= 0 || h <= 0) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      const cx = w / 2;
      const cy = h * 0.44;
      for (let i = 0; i < 30; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
        const sp = (2 + Math.random() * 6) * dpr;
        parts.push({
          x: cx,
          y: cy,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 1,
          r: (1 + Math.random() * 2) * dpr,
        });
      }
    });
    const drawFrame = (animate) => {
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
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.16 * dpr;
          p.vx *= 0.99;
          p.life -= 0.016;
          if (p.life <= 0) {
            parts.splice(i, 1);
            continue;
          }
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
      if (isReduced()) {
        parts.length = 0;
        drawFrame(false);
        return;
      }
      drawFrame(true);
      rafId = requestAnimationFrame(loop);
    };
    const syncMotion = () => {
      if (isPaused()) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        return;
      }
      if (w <= 0 || h <= 0) resize();
      if (isReduced()) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        parts.length = 0;
        drawFrame(false);
      } else if (!rafId) {
        loop();
      }
    };
    resize();
    addEventListener(
      'resize',
      () => {
        resize();
        if (!isPaused() && isReduced()) drawFrame(false);
      },
      { passive: true }
    );
    document.addEventListener('visibilitychange', syncMotion);
    if (mq?.addEventListener) mq.addEventListener('change', syncMotion);
    if (typeof MutationObserver !== 'undefined' && document.body) {
      new MutationObserver(syncMotion).observe(document.body, {
        attributes: true,
        attributeFilter: ['class', 'data-view'],
      });
    }
    syncMotion();
  })();
}

function runSmokeMode(sp) {
  const mode = sp.get('smoke');
  if (mode === 'phone') {
    // 仅为无头截图：让内容与固定层宽度等于截图宽度
    document.body.style.width = innerWidth - 62 + 'px';
    const st = document.createElement('style');
    st.textContent =
      '.overlay,.dock{width:calc(100vw - 62px)!important}.wallet-mini{right:78px!important}.toast{left:calc(50% - 31px)!important}.view{animation:none!important}';
    document.head.appendChild(st);
    return false;
  }
  if (mode === 'audit') {
    const w = Number(sp.get('w') || 360);
    document.body.style.width = w + 'px';
    document.documentElement.style.overflowX = 'hidden';
    setTimeout(() => {
      const over = [...document.querySelectorAll('body *')]
        .filter((e) => e.getBoundingClientRect().right > w + 1 && getComputedStyle(e).position !== 'fixed')
        .slice(0, 6)
        .map(
          (e) =>
            (e.id || e.className || e.tagName).toString().slice(0, 24) +
            '@' +
            Math.round(e.getBoundingClientRect().right)
        );
      document.title = 'W' + w + ' B' + Math.round(document.body.scrollWidth) + ' >> ' + (over.join(' | ') || 'clean');
    }, 600);
    return true;
  }
  if (mode === 'measure') {
    setTimeout(() => {
      const over = [...document.querySelectorAll('body *')]
        .filter((e) => e.getBoundingClientRect().right > innerWidth + 1)
        .slice(0, 8)
        .map((e) => (e.id || e.className || e.tagName) + '@' + Math.round(e.getBoundingClientRect().right));
      document.title = 'W' + innerWidth + ' S' + document.documentElement.scrollWidth + ' >> ' + over.join(' | ');
    }, 300);
    return true;
  }
  return false;
}

async function runPerfProbe() {
  const [{ bstate, fillFilters, renderBinder }, { openCard }] = await Promise.all([
    import('./views/binder.js'),
    import('./card.js'),
  ]);
  fillFilters();
  const out = {};
  const nav = performance.getEntriesByType('navigation')[0] || {};
  out.dcl = Math.round(nav.domContentLoadedEventEnd || 0);
  out.load = Math.round(nav.loadEventEnd || 0);
  out.ttfb = Math.round(nav.responseStart || 0);
  /* 启动分段：game.js 与 boot 打的 mark 相邻相减 */
  const marks = performance
    .getEntriesByType('mark')
    .filter((m) => m.name.startsWith('mystica:'))
    .map((m) => [m.name.slice(8), Math.round(m.startTime)]);
  const phase = {};
  let prev = 0;
  for (const [k, v] of marks) {
    phase[k] = v - prev;
    prev = v;
  }
  out.phase = phase;
  bstate.tab = 'all';
  bstate.tier = '';
  bstate.volume = '';
  bstate.sort = '';
  bstate.page = 0;
  const measure = (fn) => {
    const t = performance.now();
    fn();
    return Math.round(performance.now() - t);
  };
  out.binder = measure(() => renderBinder());
  out.binder3 = measure(() => {
    for (let i = 0; i < 3; i++) renderBinder();
  });
  out.card20 = measure(() => {
    for (let i = 0; i < 20; i++) openCard(data.cards[i].id);
  });
  const dlg = $('dialog');
  if (dlg?.open) dlg.close();
  out.result = measure(() => showResult({ id: data.cards[0].id, isNew: true, dust: 0, tier: 1 }));
  out.sortBinder = measure(() => {
    bstate.sort = 'score-desc';
    renderBinder();
  });
  bstate.sort = '';
  out.ten = measure(() => {
    tenPull(0);
    if ($('tenOverlay')) $('tenOverlay').hidden = true;
  });
  out.tenApply = measure(() => applyDraw('base', 10));
  out.persist1 = measure(() => persist());
  out.home1 = measure(() => renderHome());
  out.binder1 = measure(() => renderBinder());
  out.grid10 = measure(() => {
    const list = data.cards.slice(0, 10).map((c) => Face.miniCard(c, { owned: true }));
    if ($('tenGrid')) $('tenGrid').innerHTML = list.join('');
  });
  out.viewSwitch5 = measure(() => {
    for (let i = 0; i < 5; i++) {
      go('binder');
      go('home');
    }
  });
  document.title = 'PERF ' + JSON.stringify(out);
  if (typeof fetch === 'function') {
    fetch('/perf', { method: 'POST', body: JSON.stringify(out) }).catch(() => {});
  }
}

const DEV_ACTIONS = {
  draw: () => drawAndShow('base', 0),
  perf: () => runPerfProbe(),
  view: (sp) => go(sp.get('v') || 'binder'),
  card: (sp) => {
    const want = sp.get('set') || 'set-egypt';
    const wantId = sp.get('id');
    const c = wantId ? data.cards.find((x) => x.id === wantId) : data.cards.find((x) => x.set === want);
    if (c) import('./card.js').then(({ openCard }) => openCard(c.id)).catch(() => {});
    document.title = 'CARD ' + (c ? c.name_cn : 'none');
  },
  tear: () => tearAndDraw(),
  ten: () => tenPull(0),
  ur: () => showResult({ id: 'alch-stone', isNew: true, dust: 0, tier: 4 }),
  glyphs: () => {
    const seen = new Set();
    const picks = [];
    for (const c of data.cards) {
      if (!seen.has(c.system)) {
        seen.add(c.system);
        picks.push(c);
      }
    }
    const box = document.createElement('div');
    box.id = 'glyphSheet';
    box.style.cssText =
      'position:fixed;inset:0;z-index:99;background:#f7f5ef;display:grid;grid-template-columns:repeat(4,1fr);gap:6px;padding:10px;overflow:auto';
    box.innerHTML = picks
      .map(
        (c) =>
          `<div style="text-align:center;font-size:10px;color:#6b6058">${Face.face(c, { size: 96 })}<div>${c.system}</div></div>`
      )
      .join('');
    document.body.appendChild(box);
  },
  data: () => {
    const btn = $('openData');
    if (btn) btn.click();
    document.title = 'DATA ' + ($('saveBox') ? $('saveBox').value.length : -1) + ' chars';
  },
  buy: () => {
    go('market');
    setTimeout(() => {
      const btn = $('shop')?.querySelector('[data-buy="set:set-runes"]');
      const set = pool.set('set-runes');
      const before = ctx.save.stardust;
      if (btn) btn.click();
      document.title = `BUY before=${before} after=${ctx.save.stardust} ids=${set ? set.ids.length : -1} pulled=${ctx.save.pulls}`;
    }, 150);
  },
  export: () => {
    let raw = null;
    try {
      raw = localStorage.getItem(STORE);
    } catch {}
    let unique = 0;
    try {
      const parsed = raw ? JSON.parse(raw) : null;
      unique = parsed?.cards ? Object.keys(parsed.cards).length : 0;
    } catch {}
    document.title = 'SAVE ' + (raw ? raw.length : 0) + 'B u=' + unique;
  },
  flow: () => {
    drawAndShow('base', 0);
    setTimeout(() => {
      if ($('resultOverlay')) $('resultOverlay').hidden = true;
      tenPull(Econ.TEN_PULL_COST);
      setTimeout(() => {
        const s = ctx.save;
        document.title =
          'FLOW u=' +
          Object.keys(s.cards).length +
          ' d=' +
          s.stardust +
          ' lv=' +
          levelState().level +
          ' pulls=' +
          s.pulls;
      }, 300);
    }, 400);
  },
  help: () =>
    loadSettings()
      .then((m) => m.openHelp())
      .catch(() => {}),
  history: () =>
    loadHistory()
      .then((m) => m.openHistory())
      .catch(() => {}),
  details: (sp) =>
    loadPackDetails()
      .then((m) => m.openPackDetails(sp.get('kind') || 'base', { tab: sp.get('tab') || 'odds' }))
      .catch(() => {}),
  binder: (sp) =>
    import('./views/binder.js').then(({ bstate }) => {
      if (sp.get('sort')) bstate.sort = sp.get('sort');
      go('binder');
    }),
  'binder-sys': () =>
    import('./views/binder.js').then(({ bstate, renderBinder }) => {
      go('binder');
      bstate.tab = 'sys';
      renderBinder();
    }),
  archive: () => go('archive'),
  quests: () => {
    for (let i = 0; i < 5; i++) {
      const id = pool.draw('base', Econ.levelOdds(1), 0, rng);
      const t = pool.tierIndex(id);
      collect(id);
      questTrack('draw');
      if (t === 4) questTrack('ur');
    }
    go('archive');
    document.title = 'QUESTS ' + ctx.save.quests.items.map((i) => i.id + ':' + i.progress).join(',');
  },
  trophy: () => go('trophy'),
  market: () => go('market'),
  astrolabe: () => go('astrolabe'),
};

export function bootDevHooks() {
  window.addEventListener('error', (e) => {
    document.title = 'ERR:' + (e.message || 'unknown');
  });
  const localHost =
    /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/.test(location.hostname) || location.protocol === 'file:';
  if (!localHost) return;
  const sp = new URLSearchParams(location.search);
  if (runSmokeMode(sp)) return;
  const act = sp.get('act');
  const handler = act ? DEV_ACTIONS[act] : null;
  if (handler) setTimeout(() => handler(sp), 200);
}
