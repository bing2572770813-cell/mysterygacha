/* 接线：一次性把 DOM 事件、粒子背景、自检钩子挂上。 */
import { ctx, STORE } from './ctx.js';
import { $, closeModal, closeDialog, getModalTrigger } from './dom.js';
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

function isReducedMotion() {
  const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  return Boolean(
    (mq && mq.matches)
    || (document.body && document.body.classList.contains('reduce-motion'))
    || (document.documentElement && (document.documentElement.classList.contains('reduce-motion') || document.documentElement.dataset.reduceMotion === 'true')),
  );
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

export function bindEvents() {
  patchMiniCardA11y();
  $('dialogClose').onclick = () => closeDialog();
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
  $('pouch').onclick = e => tearAndDraw(e.currentTarget);
  $('drawOne').onclick = e => tearAndDraw(e.currentTarget);
  const dt = $('drawTen'); if (dt) dt.onclick = e => tenPull(Econ.TEN_PULL_COST, { trigger: e.currentTarget });
  $('tenClose').onclick = () => closeModal('tenOverlay');
  $('tenOverlay').onclick = e => { if (e.target === $('tenOverlay')) closeModal('tenOverlay'); };
  $('tenOverlay').addEventListener('close', () => renderAll());
  $('tenAgain').onclick = () => {
    const trig = getModalTrigger('tenOverlay');
    closeModal('tenOverlay', { restoreFocus: false });
    tenPull(Econ.TEN_PULL_COST, { trigger: trig });
  };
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
    closeModal('resultOverlay');
  };
  $('resultOverlay').onclick = e => {
    if (e.target !== $('resultOverlay')) return;
    closeResult();
  };
  $('resultOverlay').addEventListener('cancel', e => {
    if (pstate.revealing && pstate.ceremony) {
      e.preventDefault();
      pstate.ceremony.skip();
    }
  });
  $('resultOverlay').addEventListener('close', () => renderAll());

  // 演出打开结果弹窗前的 Esc 跳过（结果弹窗打开后由原生 cancel 事件接管）
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !$('resultOverlay').open && pstate.revealing && pstate.ceremony) {
      e.preventDefault();
      pstate.ceremony.skip();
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
        closeDialog({ restoreFocus: false });
        const t3 = performance.now();
        showResult({ id: data.cards[0].id, isNew: true, dust: 0, tier: 1 });
        out.result = Math.round(performance.now() - t3);
        const t4 = performance.now();
        bstate.sort = 'score-desc'; renderBinder();
        out.sortBinder = Math.round(performance.now() - t4);
        bstate.sort = '';
        const t5 = performance.now();
        tenPull(0); closeModal('tenOverlay', { restoreFocus: false });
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
          closeModal('resultOverlay', { restoreFocus: false });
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
    }, 200);
  }
  
  }
}

