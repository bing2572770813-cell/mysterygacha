/* 接线：一次性把 DOM 事件、粒子背景、自检钩子挂上。 */
import { ctx, STORE } from './ctx.js';
import { $, announce, toast } from './dom.js';
import { persist, collect, questTrack, levelState } from './store.js';
import { pack3d, applyDraw, drawAndShow, tenPull, showResult, tearAndDraw, rng, setBurst, pstate } from './pull.js';
import { openCard } from './card.js';
import { go } from './router.js';
import { bstate, renderBinder } from './views/binder.js';
import { renderHome } from './views/home.js';
import { openHelp, openSettings, openSaveData } from './views/settings.js';

const Econ = window.MysticaEconomy;
const Face = window.MysticaFace;
const pool = ctx.pool;
const data = ctx.data;
const save = ctx.save;
const renderAll = () => ctx.renderAll();

const FOCUSABLE_SEL = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const INTERACTIVE_SEL = 'button, a[href], input, textarea, select, summary, [role="button"], [role="link"], [role="tab"], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
const BG_LANDMARK_SEL = 'header.hero, main#main, nav.dock, footer.foot, aside.wallet-mini, button.astral-seal';

function isReducedMotion() {
  const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  return Boolean(
    (mq && mq.matches)
    || (document.body && document.body.classList.contains('reduce-motion'))
    || (document.documentElement && (document.documentElement.classList.contains('reduce-motion') || document.documentElement.dataset.reduceMotion === 'true')),
  );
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

function patchMiniCardA11y() {
  if (Face && typeof Face.miniCard === 'function' && !Face.miniCard.__a11yWrapped) {
    const origMiniCard = Face.miniCard;
    const wrapped = function (card, state) {
      return String(origMiniCard.call(this, card, state))
        .replace(/\s+aria-label="[^"]*"/, '')
        .replace('<span class="mini-face">', '<span class="mini-face" aria-hidden="true">');
    };
    wrapped.__a11yWrapped = true;
    Face.miniCard = wrapped;
  }
}

let astrolabeMod = null;
function initAstralSeal() {
  const btn = $('astralTrigger');
  if (!btn) return;
  const cycle = (((Date.now() - Date.UTC(2000, 0, 6, 18, 14, 0)) / 86400000) % 29.53058867 + 29.53058867) % 29.53058867;
  const phase = cycle / 29.53058867;
  const phases = ['朔月', '蛾眉月', '上弦月', '盈凸月', '满月', '亏凸月', '下弦月', '残月'];
  const pName = phases[Math.floor(((phase + 1 / 16) % 1) * 8)] || '星盘';
  const planets = ['♄土星', '♃木星', '♂火星', '☉太阳', '♀金星', '☿水星', '☽月亮'];
  const dayRuler = [3, 6, 2, 5, 1, 4, 0][new Date().getDay()] ?? 3;
  const planetTxt = planets[(dayRuler + ((new Date().getHours() - 6 + 24) % 24)) % 7];
  const illum = (1 - Math.cos(phase * Math.PI * 2)) / 2;
  const rx = Math.abs(1 - 2 * illum) * 8;
  const wax = phase < 0.5;
  const s1 = wax ? 1 : 0;
  const s2 = illum > 0.5 ? (wax ? 1 : 0) : (wax ? 0 : 1);
  const mEl = $('astralMiniMoon');
  if (mEl) {
    mEl.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="#181426" stroke="#d9b45a" stroke-width="1.1"/><path d="M10 2 A8 8 0 0 ${s1} 10 18 A${rx.toFixed(2)} 8 0 0 ${s2} 10 2 Z" fill="#f5deb0"/></svg>`;
  }
  const phEl = $('astralMiniPhase');
  if (phEl) phEl.textContent = pName;
  const plEl = $('astralMiniPlanet');
  if (plEl) plEl.textContent = planetTxt;
}

async function launchAstrolabe(restoreEl) {
  try {
    if (!astrolabeMod) astrolabeMod = await import('../ui/astrolabe.js');
    astrolabeMod.openAstrolabe({
      pool,
      save,
      isMuted: () => !ctx.save.sound,
      onOpenCard: id => openCard(id),
      onDrawWithOmen: reading => {
        if (reading && reading.title) toast(`承星象启包 · ${reading.relation}`);
        tearAndDraw();
      },
      restoreEl: restoreEl || $('astralTrigger'),
    });
  } catch {
    toast('星盘载入失败');
  }
}

export function bindEvents() {
  patchMiniCardA11y();
  initAstralSeal();
  const astralBtn = $('astralTrigger');
  if (astralBtn) astralBtn.onclick = () => launchAstrolabe(astralBtn);
  $('dialogClose').onclick = () => $('dialog').close();
  $('openData').onclick = openSaveData;
  $('openAbout').onclick = () => openSettings();
  const helpBtn = $('openHelp');
  if (helpBtn) helpBtn.onclick = openHelp;

  if (pack3d.ok) {
    const stage = document.querySelector('.stage');
    stage.addEventListener('pointermove', e => {
      if (isReducedMotion()) { pack3d.setTilt(0, 0); return; }
      const r = stage.getBoundingClientRect();
      pack3d.setTilt(((e.clientY - r.top) / r.height - 0.5) * -2, ((e.clientX - r.left) / r.width - 0.5) * 2);
    });
    stage.addEventListener('pointerleave', () => pack3d.setTilt(0, 0));
  }
  $('pouch').onclick = () => tearAndDraw();
  $('drawOne').onclick = () => tearAndDraw();
  const dt = $('drawTen'); if (dt) dt.onclick = () => { if (tenPull(Econ.TEN_PULL_COST)) renderAll(); };
  $('tenClose').onclick = () => { $('tenOverlay').hidden = true; renderAll(); };
  $('tenOverlay').onclick = e => { if (e.target === $('tenOverlay')) { $('tenOverlay').hidden = true; renderAll(); } };
  $('tenAgain').onclick = () => { $('tenOverlay').hidden = true; if (tenPull(Econ.TEN_PULL_COST)) renderAll(); };
  document.querySelectorAll('.dock-btn').forEach(b => { b.onclick = () => go(b.dataset.view); });
  ['filterSystem', 'filterElement'].forEach(id => { $(id).onchange = () => { bstate.page = 0; renderBinder(); }; });
  $('tabAll').onclick = () => { bstate.tab = 'all'; bstate.page = 0; renderBinder(); };
  $('tabFav').onclick = () => { bstate.tab = 'fav'; bstate.page = 0; renderBinder(); };
  $('tabSys').onclick = () => { bstate.tab = 'sys'; bstate.page = 0; renderBinder(); };
  $('binderEmpty').hidden = true;
  $('search').oninput = () => { bstate.page = 0; renderBinder(); };
  $('skipCeremony').onclick = e => { e.stopPropagation(); if (pstate.ceremony) pstate.ceremony.skip(); };
  const closeResult = () => {
    if (pstate.revealing && pstate.ceremony) { pstate.ceremony.skip(); return; }
    $('resultOverlay').hidden = true;
    renderAll();
  };
  const rc = $('resultClose');
  if (rc) rc.onclick = closeResult;
  $('resultOverlay').onclick = e => {
    if (e.target !== $('resultOverlay')) return;
    closeResult();
  };

  /* 遮罩层焦点管理：打开时记录触发者、锁定背景并播报结果，关闭时还回焦点 */
  let overlayTrigger = null;
  let overlayTriggerSel = '';
  let lastBgActive = null;
  let lastBgActiveSel = '';
  const describeTrigger = el => {
    if (!el || typeof el.getAttribute !== 'function') return '';
    if (el.id) return `#${CSS.escape(el.id)}`;
    for (const attr of ['data-buy', 'data-card', 'data-shelf', 'data-view', 'data-quest', 'data-ms', 'data-claim']) {
      const val = el.getAttribute(attr);
      if (val) return `[${attr}="${CSS.escape(val)}"]`;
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
    const list = getFocusables(ov);
    const target = list[0] || ov;
    if (target && typeof target.focus === 'function') {
      try { target.focus({ preventScroll: true }); return; } catch {}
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
  if (typeof MutationObserver !== 'undefined') {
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
          if (!stillOpen && !($('dialog') && $('dialog').open)) {
            restoreOverlayFocus();
          }
        }
      }).observe(ov, { attributes: true, attributeFilter: ['hidden'] });
    };
    watchOverlay('resultOverlay', 'resultClose', () => {
      const name = $('resultBody')?.querySelector('.card-name')?.textContent?.trim();
      const tier = $('resultBody')?.querySelector('.tier-badge')?.textContent?.trim();
      if (name) announce(`抽卡结果：${tier ? tier + ' ' : ''}${name}`);
    });
    watchOverlay('tenOverlay', 'tenClose', () => {
      const title = $('tenTitle')?.textContent?.trim();
      const sum = $('tenSummary')?.textContent?.trim();
      if (title) announce([title, sum].filter(Boolean).join('，'));
    });
  }

  // 键盘：焦点陷阱 + Escape 关闭 + 空白处空格撕包（不劫持按钮/链接等交互控件）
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
    if (e.key === 'Escape') {
      /* 演出进行中先跳过演出（与点遮罩一致），否则演出结束会把遮罩再弹回来 */
      if (pstate.revealing && pstate.ceremony) { e.preventDefault(); pstate.ceremony.skip(); return; }
      if (!$('tenOverlay').hidden) { e.preventDefault(); $('tenOverlay').hidden = true; renderAll(); return; }
      if (!$('resultOverlay').hidden) { e.preventDefault(); $('resultOverlay').hidden = true; renderAll(); return; }
    }
    const target = e.target;
    const tag = (target && target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || !!(target && target.isContentEditable);
    const interactive = typing || Boolean(target && typeof target.closest === 'function' && target.closest(INTERACTIVE_SEL));
    if (
      e.code === 'Space'
      && !e.altKey && !e.ctrlKey && !e.metaKey
      && !interactive
      && !activeModal
      && ctx.view === 'home'
      && !(astrolabeMod && astrolabeMod.isAstrolabeOpen())
    ) {
      e.preventDefault();
      tearAndDraw();
    } else if (
      (e.key === 'a' || e.key === 'A')
      && !e.altKey && !e.ctrlKey && !e.metaKey
      && !interactive
      && !activeModal
      && ctx.view === 'home'
      && !(astrolabeMod && astrolabeMod.isAstrolabeOpen())
    ) {
      e.preventDefault();
      launchAstrolabe($('astralTrigger'));
    }
  });
}

export function startStars() {
  (function stars() {
    const cv = $('fx');
    if (!cv) return;
    const g = cv.getContext('2d');
    if (!g) return;
    const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const isReduced = () => Boolean((mq && mq.matches) || (document.body && document.body.classList.contains('reduce-motion')));
    let w = 0, h = 0, dots = [], rafId = 0;
    const resize = () => {
      const r = cv.getBoundingClientRect();
      w = cv.width = r.width * devicePixelRatio;
      h = cv.height = r.height * devicePixelRatio;
      dots = Array.from({ length: 40 }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        r: (Math.random() * 1.4 + 0.4) * devicePixelRatio,
        a: Math.random(), s: 0.002 + Math.random() * 0.004,
      }));
    };
    const parts = [];
    setBurst(() => {
      if (isReduced()) return;
      const cx = w / 2, cy = h * 0.44;
      for (let i = 0; i < 30; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
        const sp = (2 + Math.random() * 6) * devicePixelRatio;
        parts.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, r: (1 + Math.random() * 2) * devicePixelRatio });
      }
    });
    const drawFrame = animate => {
      g.clearRect(0, 0, w, h);
      for (const d of dots) {
        if (animate) d.a += d.s;
        const o = 0.25 + Math.sin(d.a) * 0.22;
        g.beginPath();
        g.fillStyle = `rgba(217,180,90,${Math.max(0, o)})`;
        g.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        g.fill();
      }
      if (!animate) return;
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.x += p.vx; p.y += p.vy; p.vy += 0.16 * devicePixelRatio; p.vx *= 0.99; p.life -= 0.016;
        if (p.life <= 0) { parts.splice(i, 1); continue; }
        g.beginPath();
        g.fillStyle = `rgba(214,178,96,${(p.life * 0.9).toFixed(3)})`;
        g.arc(p.x, p.y, p.r * p.life, 0, Math.PI * 2);
        g.fill();
      }
    };
    const loop = () => {
      rafId = 0;
      if (isReduced()) { parts.length = 0; drawFrame(false); return; }
      drawFrame(true);
      rafId = requestAnimationFrame(loop);
    };
    const syncMotion = () => {
      if (isReduced()) {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        parts.length = 0;
        drawFrame(false);
      } else if (!rafId) {
        loop();
      }
    };
    resize();
    addEventListener('resize', () => { resize(); if (isReduced()) drawFrame(false); });
    if (mq && mq.addEventListener) mq.addEventListener('change', syncMotion);
    if (typeof MutationObserver !== 'undefined' && document.body) {
      new MutationObserver(syncMotion).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
    syncMotion();
  })();
}

export function bootDevHooks() {
  window.addEventListener('error', e => { document.title = 'ERR:' + (e.message || 'unknown'); });
  const sp = new URLSearchParams(location.search);
  const localHost = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/.test(location.hostname)
    || location.protocol === 'file:';
  if (localHost) {
  if (sp.get('smoke') === 'phone') { // 仅为无头截图：让内容与固定层宽度等于截图宽度
    document.body.style.width = (innerWidth - 62) + 'px';
    const st = document.createElement('style');
    st.textContent = '.overlay,.dock{width:calc(100vw - 62px)!important}.wallet-mini{right:78px!important}.toast{left:calc(50% - 31px)!important}.view{animation:none!important}';
    document.head.appendChild(st);
  }
  const act = sp.get('act');
  if (sp.get('smoke') === 'audit') {
    const w = Number(sp.get('w') || 360);
    document.body.style.width = w + 'px';
    document.documentElement.style.overflowX = 'hidden';
    setTimeout(() => {
      const over = [...document.querySelectorAll('body *')]
        .filter(e => e.getBoundingClientRect().right > w + 1 && getComputedStyle(e).position !== 'fixed')
        .slice(0, 6)
        .map(e => (e.id || e.className || e.tagName).toString().slice(0, 24) + '@' + Math.round(e.getBoundingClientRect().right));
      document.title = 'W' + w + ' B' + Math.round(document.body.scrollWidth) + ' >> ' + (over.join(' | ') || 'clean');
    }, 600);
  } else if (sp.get('smoke') === 'measure') {
    setTimeout(() => {
      const over = [...document.querySelectorAll('body *')]
        .filter(e => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 8)
        .map(e => (e.id || e.className || e.tagName) + '@' + Math.round(e.getBoundingClientRect().right));
      document.title = 'W' + innerWidth + ' S' + document.documentElement.scrollWidth + ' >> ' + over.join(' | ');
    }, 300);
  } else if (act) {
    setTimeout(() => {
      if (act === 'draw') drawAndShow('base', 0);
      else if (act === 'perf') {
        const out = {};
        const nav = performance.getEntriesByType('navigation')[0] || {};
        out.dcl = Math.round(nav.domContentLoadedEventEnd || 0);
        out.load = Math.round(nav.loadEventEnd || 0);
        out.ttfb = Math.round(nav.responseStart || 0);
        /* 启动分段：game.js 与 boot 打的 mark 相邻相减 */
        const marks = performance.getEntriesByType('mark')
          .filter(m => m.name.startsWith('mystica:'))
          .map(m => [m.name.slice(8), Math.round(m.startTime)]);
        const phase = {};
        let prev = 0;
        for (const [k, v] of marks) { phase[k] = v - prev; prev = v; }
        out.phase = phase;
        bstate.tab = 'all'; bstate.tier = ''; bstate.volume = ''; bstate.sort = ''; bstate.page = 0;
        const t0 = performance.now();
        renderBinder();
        out.binder = Math.round(performance.now() - t0);
        const t1 = performance.now();
        for (let i = 0; i < 3; i++) renderBinder();
        out.binder3 = Math.round(performance.now() - t1);
        const t2 = performance.now();
        for (let i = 0; i < 20; i++) openCard(data.cards[i].id);
        out.card20 = Math.round(performance.now() - t2);
        $('dialog').close();
        const t3 = performance.now();
        showResult({ id: data.cards[0].id, isNew: true, dust: 0, tier: 1 });
        out.result = Math.round(performance.now() - t3);
        const t4 = performance.now();
        bstate.sort = 'score-desc'; renderBinder();
        out.sortBinder = Math.round(performance.now() - t4);
        bstate.sort = '';
        const t5 = performance.now();
        tenPull(0); $('tenOverlay').hidden = true;
        out.ten = Math.round(performance.now() - t5);
        { const a = performance.now(); applyDraw('base', 10); out.tenApply = Math.round(performance.now() - a); }
        { const a = performance.now(); persist(); out.persist1 = Math.round(performance.now() - a); }
        { const a = performance.now(); renderHome(); out.home1 = Math.round(performance.now() - a); }
        { const a = performance.now(); renderBinder(); out.binder1 = Math.round(performance.now() - a); }
        { const a = performance.now(); const list = data.cards.slice(0, 10).map(c => Face.miniCard(c, { owned: true })); $('tenGrid').innerHTML = list.join(''); out.grid10 = Math.round(performance.now() - a); }
        const t6 = performance.now();
        for (let i = 0; i < 5; i++) { go('binder'); go('home'); }
        out.viewSwitch5 = Math.round(performance.now() - t6);
        document.title = 'PERF ' + JSON.stringify(out);
        try { fetch('/perf', { method: 'POST', body: JSON.stringify(out) }); } catch {}
      }
      else if (act === 'view') go(sp.get('v') || 'binder');
      else if (act === 'card') {
        const want = sp.get('set') || 'set-egypt';
        const wantId = sp.get('id');
        const c = wantId ? data.cards.find(x => x.id === wantId) : data.cards.find(x => x.set === want);
        if (c) openCard(c.id);
        document.title = 'CARD ' + (c ? c.name_cn : 'none');
      }
      else if (act === 'tear') tearAndDraw();
      else if (act === 'ten') tenPull(0);
      else if (act === 'ur') {
        showResult({ id: 'alch-stone', isNew: true, dust: 0, tier: 4 });
      } else if (act === 'glyphs') {
        const seen = new Set(); const picks = [];
        for (const c of data.cards) { if (seen.has(c.system)) continue; seen.add(c.system); picks.push(c); }
        const box = document.createElement('div');
        box.id = 'glyphSheet';
        box.style.cssText = 'position:fixed;inset:0;z-index:99;background:#f7f5ef;display:grid;grid-template-columns:repeat(4,1fr);gap:6px;padding:10px;overflow:auto';
        box.innerHTML = picks.map(c => `<div style="text-align:center;font-size:10px;color:#6b6058">${Face.face(c, { size: 96 })}<div>${c.system}</div></div>`).join('');
        document.body.appendChild(box);
      } else if (act === 'data') {
        $('openData').click();
        document.title = 'DATA ' + ($('saveBox') ? $('saveBox').value.length : -1) + ' chars';
      } else if (act === 'buy') {
        go('market');
        setTimeout(() => {
          const btn = $('shop').querySelector('[data-buy="set:set-runes"]');
          const set = pool.set('set-runes');
          const before = save.stardust;
          if (btn) btn.click();
          document.title = `BUY before=${before} after=${save.stardust} ids=${set ? set.ids.length : -1} pulled=${save.pulls}`;
        }, 150);
      } else if (act === 'export') {
        const raw = localStorage.getItem(STORE);
        document.title = 'SAVE ' + (raw ? raw.length : 0) + 'B u=' + (raw ? (JSON.parse(raw).cards ? Object.keys(JSON.parse(raw).cards).length : 0) : 0);
      } else if (act === 'flow') {
        drawAndShow('base', 0);
        setTimeout(() => {
          $('resultOverlay').hidden = true;
          tenPull(Econ.TEN_PULL_COST);
          setTimeout(() => {
            const s = save;
            document.title = 'FLOW u=' + Object.keys(s.cards).length + ' d=' + s.stardust + ' lv=' + levelState().level + ' pulls=' + s.pulls;
          }, 300);
        }, 400);
      }
      else if (act === 'help') { openHelp(); }
      else if (act === 'dialog') { openCard(sp.get('id') || data.cards[0].id); }
      else if (act === 'binder') { if (sp.get('sort')) bstate.sort = sp.get('sort'); go('binder'); }
      else if (act === 'binder-sys') { go('binder'); bstate.tab = 'sys'; renderBinder(); }
      else if (act === 'archive') go('archive');
      else if (act === 'quests') {
        for (let i = 0; i < 5; i++) { const id = pool.draw('base', Econ.levelOdds(1), 0, rng); const t = pool.tierIndex(id); collect(id); questTrack('draw'); if (t === 4) questTrack('ur'); }
        go('archive');
        document.title = 'QUESTS ' + save.quests.items.map(i => i.id + ':' + i.progress).join(',');
      }
      else if (act === 'trophy') go('trophy');
      else if (act === 'market') go('market');
      else if (act === 'astrolabe') launchAstrolabe($('astralTrigger'));
    }, 200);
  }
  
  }
}

