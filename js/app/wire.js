/* 事件接线与烛光微尘氛围画布（遵守 prefers-reduced-motion 与 body.reduce-motion）。 */
import { $ } from './dom.js';
import { go } from './router.js';
import { dealSpread, revealAllSlots } from './views/desk.js';
import { bstate, renderBinder } from './views/binder.js';
import { bindSoundToggle, openHelp, openSettings, openSaveData } from './views/settings.js';

export function bindEvents() {
  bindSoundToggle();

  const dlgClose = $('dialogClose');
  if (dlgClose) dlgClose.onclick = () => $('dialog')?.close();

  const dlg = $('dialog');
  if (dlg && !dlg.dataset.backdropBound) {
    dlg.dataset.backdropBound = '1';
    dlg.addEventListener('click', e => {
      if (e.target === dlg) dlg.close();
    });
  }

  const openDataBtn = $('openData');
  if (openDataBtn) openDataBtn.onclick = openSaveData;
  const openAboutBtn = $('openAbout');
  if (openAboutBtn) openAboutBtn.onclick = openSettings;
  const openHelpBtn = $('openHelp');
  if (openHelpBtn) openHelpBtn.onclick = openHelp;

  // 案头控件
  const modeSingle = $('modeSingle');
  if (modeSingle) modeSingle.onclick = () => dealSpread({ mode: 'single' });
  const modeThree = $('modeThree');
  if (modeThree) modeThree.onclick = () => dealSpread({ mode: 'three' });
  const dealBtn = $('dealSpread');
  if (dealBtn) dealBtn.onclick = () => dealSpread();
  const revealBtn = $('revealAll');
  if (revealBtn) revealBtn.onclick = () => revealAllSlots();

  // 底部导航
  document.querySelectorAll('.dock-btn').forEach(b => {
    b.onclick = () => go(b.dataset.view);
  });

  // 索引页签与筛选
  const tabs = [
    ['tabAll', 'all'],
    ['tabNoted', 'noted'],
    ['tabFav', 'fav'],
    ['tabClues', 'clues'],
  ];
  for (const [id, key] of tabs) {
    const el = $(id);
    if (el) el.onclick = () => { bstate.tab = key; bstate.page = 0; renderBinder(); };
  }
  ['filterSystem', 'filterElement'].forEach(id => {
    const el = $(id);
    if (el) el.onchange = () => { bstate.page = 0; renderBinder(); };
  });
}

/* 暗夜烛光微尘：低饱和暖黄铜光点缓慢漂浮，动效减弱模式下自动静帧。 */
export function startCandlelight() {
  const cv = $('fx');
  if (!cv || typeof cv.getContext !== 'function') return;
  const g = cv.getContext('2d');
  if (!g) return;
  const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const isReduced = () => Boolean((mq && mq.matches) || (document.body && document.body.classList.contains('reduce-motion')));

  let w = 0, h = 0, motes = [], rafId = 0;
  const resize = () => {
    const r = cv.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = cv.width = Math.max(1, Math.floor(r.width * dpr));
    h = cv.height = Math.max(1, Math.floor(r.height * dpr));
    motes = Array.from({ length: 28 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: (Math.random() * 1.4 + 0.5) * dpr,
      a: Math.random() * Math.PI * 2,
      s: 0.004 + Math.random() * 0.006,
      vy: -(0.08 + Math.random() * 0.16) * dpr,
    }));
  };

  const drawFrame = animate => {
    g.clearRect(0, 0, w, h);
    for (const m of motes) {
      if (animate) {
        m.a += m.s;
        m.y += m.vy;
        if (m.y < -10) { m.y = h + 10; m.x = Math.random() * w; }
      }
      const o = 0.14 + Math.sin(m.a) * 0.12;
      g.beginPath();
      g.fillStyle = `rgba(201, 166, 107, ${Math.max(0.02, o).toFixed(3)})`;
      g.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      g.fill();
    }
  };

  const loop = () => {
    rafId = 0;
    if (isReduced() || document.hidden) { drawFrame(false); return; }
    drawFrame(true);
    rafId = requestAnimationFrame(loop);
  };

  const syncMotion = () => {
    if (isReduced() || document.hidden) {
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      drawFrame(false);
    } else if (!rafId) {
      loop();
    }
  };

  resize();
  window.addEventListener('resize', () => { resize(); if (isReduced()) drawFrame(false); });
  document.addEventListener('visibilitychange', syncMotion);
  if (mq && mq.addEventListener) mq.addEventListener('change', syncMotion);
  if (typeof MutationObserver !== 'undefined' && document.body) {
    new MutationObserver(syncMotion).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
  syncMotion();
}
