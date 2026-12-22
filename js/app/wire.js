/* 事件接线：三室切换、三牌占阵操作、线索典藏筛选与页脚弹窗。 */
import { $ } from './dom.js';
import { go } from './router.js';
import { dealNewSpread, revealAllSlots } from './views/spread.js';
import { archiveState, renderClueArchive } from './views/clueArchive.js';
import { toggleSound, openSettings, openHelp, openSaveData } from './views/settings.js';

export function bindEvents() {
  // 三室顶部导航
  document.querySelectorAll('.room-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.view) go(btn.dataset.view);
    });
  });

  // 三牌占阵动作按钮
  const spreadDeal = $('spreadDeal');
  if (spreadDeal) spreadDeal.addEventListener('click', () => dealNewSpread());
  const spreadRevealAll = $('spreadRevealAll');
  if (spreadRevealAll) spreadRevealAll.addEventListener('click', () => revealAllSlots());

  // 线索典藏筛选控件
  const bindFilter = (id, mode) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener('click', () => {
      archiveState.filter = mode;
      archiveState.page = 0;
      renderClueArchive();
    });
  };
  bindFilter('filterAllClues', 'all');
  bindFilter('filterDiscovered', 'discovered');
  bindFilter('filterFav', 'fav');

  const tradSel = $('archiveTradition');
  if (tradSel) {
    tradSel.addEventListener('change', () => {
      archiveState.tradition = tradSel.value;
      archiveState.page = 0;
      renderClueArchive();
    });
  }

  const searchInput = $('archiveSearch');
  if (searchInput) {
    let timer = 0;
    searchInput.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        archiveState.query = searchInput.value;
        archiveState.page = 0;
        renderClueArchive();
      }, 120);
    });
  }

  // 页脚操作
  const soundBtn = $('soundToggle');
  if (soundBtn) soundBtn.addEventListener('click', toggleSound);
  const dataBtn = $('openData');
  if (dataBtn) dataBtn.addEventListener('click', openSaveData);
  const helpBtn = $('openHelp');
  if (helpBtn) helpBtn.addEventListener('click', openHelp);
  const settingsBtn = $('openSettings');
  if (settingsBtn) settingsBtn.addEventListener('click', openSettings);

  // 对话框关闭按钮与遮罩点击关闭
  const dlg = $('dialog');
  const dlgClose = $('dialogClose');
  if (dlgClose && dlg) dlgClose.addEventListener('click', () => dlg.close());
  if (dlg) {
    dlg.addEventListener('click', e => {
      if (e.target === dlg) dlg.close();
    });
  }
}
