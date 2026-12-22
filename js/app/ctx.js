/* 共享上下文：卡池、田野目录索引与 v2 档案存档引用。 */
export const STORE = 'mystica-save-1';
export const SAVE_VERSION = 2;

export const ctx = {
  pool: null,
  catalog: null,
  data: null,
  plates: {},
  save: null,
  rev: 0,
  view: 'catalog',
  renderAll: () => {},
  navigate: () => {},
  openCard: () => false,
  applyMotifFilter: () => {},
};
