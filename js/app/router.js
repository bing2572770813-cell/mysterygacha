/* 视图切换与整体重画。 */
import { ctx } from './ctx.js';
import { renderHome } from './views/home.js';
import { renderBinder } from './views/binder.js';
import { renderArchive } from './views/archive.js';
import { renderTrophy } from './views/trophy.js';
import { renderMarket } from './views/market.js';

export function go(next) {
  ctx.view = next;
  document.body.dataset.view = next;
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('is-active', v.id === 'view-' + next));
  document.querySelectorAll('.dock-btn').forEach(b => {
    const on = b.dataset.view === next;
    b.classList.toggle('is-active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  renderAll();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export function renderAll() {
  renderHome();
  if (ctx.view === 'binder') renderBinder();
  if (ctx.view === 'archive') renderArchive();
  if (ctx.view === 'trophy') renderTrophy();
  if (ctx.view === 'market') renderMarket();
}

ctx.renderAll = renderAll;
export const currentView = () => ctx.view;

