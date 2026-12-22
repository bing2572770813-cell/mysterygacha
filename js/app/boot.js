/* 启动顺序：先挂事件，再把首屏画出来，最后开粒子与自检钩子。 */
import { ctx } from './ctx.js';
import { ensureQuests } from './store.js';
import { initRouter } from './router.js';
import { fillFilters } from './views/binder.js';
import { renderSound, renderHint } from './views/settings.js';
import { bindEvents, startStars, bootDevHooks } from './wire.js';
import { registerStars, initStageLifecycle } from './stage.js';

const mark = name => { try { performance.mark('mystica:' + name); } catch {} };

export function boot() {
  document.body.dataset.view = 'home';
  bindEvents();
  mark('b-bind');
  renderSound();
  renderHint();
  ensureQuests();  // 委托必须在首抽之前就位，否则第一次抽卡不会计数
  fillFilters();
  mark('b-filters');
  initRouter();
  mark('b-render');
  registerStars(startStars());
  initStageLifecycle();
  mark('b-stars');
  bootDevHooks();
  mark('b-hooks');

  // 便于本地调试
  window.__mystica = { pool: ctx.pool, save: () => ctx.save };

  /* 二次访问与离线：线上（https）自动接管；本地默认不注册，免得改代码看到旧缓存，
     需要验证时手动加 ?sw=1。 */
  if ('serviceWorker' in navigator) {
    const q = new URLSearchParams(location.search);
    const wanted = location.protocol === 'https:' || q.has('sw');
    if (wanted && !q.has('nosw')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }
}
