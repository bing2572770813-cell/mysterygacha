/* 接线：一次性把 DOM 事件与粒子背景挂上。 */
import { ctx } from './ctx.js';
import { $ } from './dom.js';
import { pack3d, tenPull, tearAndDraw, setBurst, pstate } from './pull.js';
import { go } from './router.js';
import { bstate, renderBinder } from './views/binder.js';
import { openHelp, openSettings, openSaveData } from './views/settings.js';

const Econ = window.MysticaEconomy;
const renderAll = () => ctx.renderAll();

export function bindEvents() {
  $('dialogClose').onclick = () => $('dialog').close();
  $('openData').onclick = openSaveData;
  $('openAbout').onclick = () => openSettings();
  const helpBtn = $('openHelp');
  if (helpBtn) helpBtn.onclick = openHelp;

  if (pack3d.ok) {
    const stage = document.querySelector('.stage');
    stage.addEventListener('pointermove', e => {
      const r = stage.getBoundingClientRect();
      pack3d.setTilt(((e.clientY - r.top) / r.height - 0.5) * -2, ((e.clientX - r.left) / r.width - 0.5) * 2);
    });
    stage.addEventListener('pointerleave', () => pack3d.setTilt(0, 0));
  }
  $('pouch').onclick = () => tearAndDraw();
  $('drawOne').onclick = () => tearAndDraw();
  $('tenClose').onclick = () => { $('tenOverlay').hidden = true; renderAll(); };
  $('tenOverlay').onclick = e => { if (e.target === $('tenOverlay')) { $('tenOverlay').hidden = true; renderAll(); } };
  $('tenAgain').onclick = () => { $('tenOverlay').hidden = true; tenPull(Econ.TEN_PULL_COST); };
  document.querySelectorAll('.dock-btn').forEach(b => { b.onclick = () => go(b.dataset.view); });
  ['filterSystem', 'filterElement'].forEach(id => { $(id).onchange = () => { bstate.page = 0; renderBinder(); }; });
  $('tabAll').onclick = () => { bstate.tab = 'all'; bstate.page = 0; renderBinder(); };
  $('tabFav').onclick = () => { bstate.tab = 'fav'; bstate.page = 0; renderBinder(); };
  $('tabSys').onclick = () => { bstate.tab = 'sys'; bstate.page = 0; renderBinder(); };
  $('binderEmpty').hidden = true;
  $('search').oninput = () => { bstate.page = 0; renderBinder(); };
  $('skipCeremony').onclick = e => { e.stopPropagation(); if (pstate.ceremony) pstate.ceremony.skip(); };
  $('resultOverlay').onclick = e => {
    if (e.target !== $('resultOverlay')) return;
    if (pstate.revealing && pstate.ceremony) { pstate.ceremony.skip(); return; }
    $('resultOverlay').hidden = true;
    renderAll();
  };
  
  // 键盘：空格撕包
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      /* 演出进行中先跳过演出（与点遮罩一致），否则演出结束会把遮罩再弹回来 */
      if (pstate.revealing && pstate.ceremony) { pstate.ceremony.skip(); return; }
      if (!$('tenOverlay').hidden) { $('tenOverlay').hidden = true; renderAll(); }
      else if (!$('resultOverlay').hidden) { $('resultOverlay').hidden = true; renderAll(); }
    }
    const tag = (e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
    if (e.code === 'Space' && !typing && !$('dialog').open && $('resultOverlay').hidden && $('tenOverlay').hidden && ctx.view === 'home') {
      e.preventDefault();
      tearAndDraw();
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


