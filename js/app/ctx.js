/* 共享上下文。入口先把图版目录与手札存档放进来，其余模块在载入期抓引用；
   存档对象此后只原地改写，引用不会失效。 */
export const STORE = 'mystica-save-1';
export const SAVE_VERSION = 2;

export const ctx = {
  pool: null,
  data: null,
  plates: {},
  save: null,
  rev: 0,
  view: 'desk',
  renderAll: () => {},
  summonCard: null,
};
