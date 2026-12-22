/* 共享上下文：卡池、编目索引、v2 圣物匣存档与当前视图。 */
export const STORE = 'mystica-save-1';
export const SAVE_VERSION = 2;

export const ctx = {
  pool: null,
  data: null,
  catalog: null,
  plates: {},
  save: null,
  rev: 0,
  view: 'sanctuary',
  renderAll: () => {},
  closeCardSilently: () => {},
  cardUrl: () => '',
  onCardOpen: () => {},
};
