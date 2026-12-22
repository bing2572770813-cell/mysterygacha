// 状态层测试：存档、收录、经验、奖杯、存档重置。
// js/app/store.js 是 ES 模块且依赖浏览器的 window/document/localStorage，
// 这里在导入前把这些垫好，用真实卡池跑逻辑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Pool = require('../js/core/pool.js');
const Econ = require('../js/core/economy.js');
const Trophy = require('../js/core/trophy.js');

const data = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const pool = Pool.createPool(data);

/* ── 浏览器环境垫片 ── */
const store = new Map();
const els = new Map();
const fakeEl = () => ({ textContent: '', hidden: true, className: '', dataset: {}, setAttribute() {}, removeAttribute() {} });
globalThis.window = globalThis;
globalThis.location = { search: '', hostname: 'localhost', protocol: 'http:' };
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};
globalThis.document = { getElementById: id => (els.has(id) ? els.get(id) : (els.set(id, fakeEl()), els.get(id))) };
window.MysticaEconomy = Econ;
window.MysticaTrophy = Trophy;
window.MysticaQuests = require('../js/core/quests.js');

const { ctx } = await import('../js/app/ctx.js');
ctx.pool = pool;
ctx.data = data;
ctx.plates = {};
const S = await import('../js/app/store.js');
S.initSave();

const reset = () => {
  S.resetSave(S.freshSave());
};

test('新档：初始星辰、空图鉴、保底就位', () => {
  reset();
  assert.equal(ctx.save.stardust, 220);
  assert.deepEqual(ctx.save.cards, {});
  assert.ok(ctx.save.pity && typeof ctx.save.pity === 'object');
  assert.equal(ctx.save.v, 1);
});

test('收录新卡：标记新卡、+10 星辰、入库一张', () => {
  reset();
  const id = data.cards[0].id;
  const r = S.collect(id);
  assert.equal(r.isNew, true);
  assert.equal(r.dust, 10);
  assert.equal(ctx.save.cards[id], 1);
  assert.equal(ctx.save.stardust, 230);
});

test('收录重复卡：不给新卡，按档位回收', () => {
  reset();
  const id = data.cards[0].id;
  S.collect(id);
  const before = ctx.save.stardust;
  const r = S.collect(id);
  assert.equal(r.isNew, false);
  assert.equal(ctx.save.cards[id], 2);
  assert.equal(ctx.save.stardust, before + r.dust);
  assert.ok(r.dust >= 1);
});

test('经验升级会发宝箱，且星辰只在开箱时入账', () => {
  reset();
  const need = Econ.levelFromExp(0).need;
  S.gainExp(need);
  assert.ok(ctx.save.chestReady >= 1, '升一级至少一个宝箱');
  assert.ok(ctx.save.chestValue > 0, '宝箱里记着待发星辰');
  assert.equal(ctx.save.stardust, 220, '星辰不提前到账');
});

test('等级不会倒退，经验累加', () => {
  reset();
  const a = S.levelState().level;
  S.gainExp(50);
  const b = S.levelState().level;
  assert.ok(b >= a);
  assert.equal(ctx.save.exp, 50);
});

test('persist：写本地存储并让视图知道要重画', () => {
  reset();
  S.collect(data.cards[0].id);
  const rev = ctx.rev;
  const before = localStorage.getItem('mystica-save-1');
  S.persist();
  assert.ok(ctx.rev > rev, '版本号自增');
  assert.notEqual(localStorage.getItem('mystica-save-1'), before === null ? 'x' : before + '_x');
  const parsed = JSON.parse(localStorage.getItem('mystica-save-1'));
  assert.ok(parsed.cards[data.cards[0].id]);
});

test('resetSave：原地改写，引用不变', () => {
  const ref = ctx.save;
  S.collect(data.cards[0].id);
  S.resetSave(S.freshSave());
  assert.equal(ctx.save, ref, '还是同一个对象');
  assert.deepEqual(ctx.save.cards, {});
  assert.equal(ctx.save.stardust, 220);
});

test('stats：收录数与档位统计跟存档走', () => {
  reset();
  const ur = data.cards.find(c => c.rarity === 'UR');
  S.collect(ur.id);
  S.collect(data.cards[0].id);
  const st = S.stats();
  assert.equal(st.unique, 2);
  assert.equal(st.ur, 1);
  assert.ok(st.setsDone >= 0);
});

test('奖杯：达到条件后自动发放且只发一次', () => {
  reset();
  const first = Trophy.TROPHIES[0];
  ctx.save.pulls = first.need || 1;
  const got = S.checkTrophies();
  const before = ctx.save.stardust;
  const again = S.checkTrophies();
  assert.equal(again.length, 0, '不会重复发放');
  assert.ok(ctx.save.achieved.length >= got.length);
  assert.ok(ctx.save.stardust >= before);
});

test('todayKey：形如 YYYY-MM-DD', () => {
  assert.match(S.todayKey(), /^\d{4}-\d{2}-\d{2}$/);
});

test('每日委托：当天只生成一次', () => {
  reset();
  S.ensureQuests();
  const items = ctx.save.quests.items.map(i => i.id).join(',');
  S.ensureQuests();
  assert.equal(ctx.save.quests.items.map(i => i.id).join(','), items);
  assert.ok(ctx.save.quests.items.length > 0);
});

test('载入：坏存档不炸，回落到新档', () => {
  localStorage.setItem('mystica-save-1', '{坏 json');
  const s = S.initSave();
  assert.equal(s.stardust, 220);
  localStorage.removeItem('mystica-save-1');
  reset();
});

test('载入：卡池里不存在的卡会被清掉', () => {
  reset();
  localStorage.setItem('mystica-save-1', JSON.stringify({ ...S.freshSave(), cards: { 'no-such-card': 1, [data.cards[0].id]: 1 } }));
  const s = S.initSave();
  assert.equal(s.cards['no-such-card'], undefined);
  assert.equal(s.cards[data.cards[0].id], 1);
  localStorage.removeItem('mystica-save-1');
  reset();
});

/* ── 图鉴排序/收录筛选与设置持久化/文件导入测试 ── */
const makeClassList = () => {
  const set = new Set();
  return {
    contains: k => set.has(k),
    toggle: (k, force) => {
      const on = force === undefined ? !set.has(k) : !!force;
      if (on) set.add(k); else set.delete(k);
      return on;
    },
  };
};
const makeNode = (id = '') => ({
  id, textContent: '', innerHTML: '', value: '', hidden: false, className: '',
  dataset: {}, children: [], files: [],
  classList: makeClassList(),
  setAttribute() {}, removeAttribute() {},
  querySelectorAll: () => [],
  appendChild(child) {
    this.children.push(child);
    if (child.id) els.set(child.id, child);
    return child;
  },
  showModal() { this.open = true; },
  close() { this.open = false; },
  click() { this.clicked = true; },
  get childElementCount() { return this.innerHTML ? 1 : 0; },
});
document.body = makeNode('body');
document.createElement = () => makeNode();
for (const id of ['sortBy', 'sortQueue', 'tierPills', 'volumeRow', 'binderStats', 'filterSystem',
  'filterElement', 'search', 'tabAll', 'tabFav', 'tabSys', 'binderCount', 'binderGrid',
  'binderEmpty', 'binderPager', 'dialog', 'dialogTitle', 'dialogBody', 'toast',
  'soundToggle', 'setSound', 'setMotion', 'saveBox', 'exportCopy', 'exportFile',
  'importSave', 'importFileBtn', 'importFile', 'clearSave']) {
  els.set(id, makeNode(id));
}
els.get('sortBy').parentElement = makeNode('searchRow');
const origGetById = document.getElementById;
document.getElementById = id => (id === 'filterOwned' ? (els.get(id) || null) : origGetById(id));
window.MysticaFace = { miniCard: c => `<div data-card="${c.id}" data-r="${c.rarity}"></div>` };

const Binder = await import('../js/app/views/binder.js');

test('图鉴：#sortBy 填充玩家排序项并注入 #filterOwned 收录筛选', () => {
  reset();
  Binder.fillFilters();
  const sortHtml = els.get('sortBy').innerHTML;
  assert.match(sortHtml, /value="rarity-desc"/);
  assert.match(sortHtml, /value="rarity-asc"/);
  assert.match(sortHtml, /value="count-desc"/);
  assert.match(sortHtml, /value="unowned-first"/);
  assert.match(sortHtml, /id="sortQueue"[^>]*hidden/);
  const fo = els.get('filterOwned');
  assert.ok(fo, '应自动注入 #filterOwned');
  assert.match(fo.innerHTML, /value="owned"/);
  assert.match(fo.innerHTML, /value="unowned"/);
});

test('图鉴：按收录状态筛选与排序（稀有度/持有数/未收录优先）', () => {
  reset();
  const nCard = data.cards.find(c => c.rarity === 'N');
  const urCard = data.cards.find(c => c.rarity === 'UR');
  S.collect(nCard.id);
  S.collect(nCard.id);
  S.collect(urCard.id);

  // 仅已收录
  Binder.bstate.owned = 'owned';
  Binder.bstate.sort = 'count-desc';
  Binder.bstate.page = 0;
  Binder.renderBinder();
  const ownedIds = [...els.get('binderGrid').innerHTML.matchAll(/data-card="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(ownedIds, [nCard.id, urCard.id], '持有数从多到少：2 张 N 排在 1 张 UR 前');

  // 稀有度从高到低
  Binder.bstate.sort = 'rarity-desc';
  Binder.renderBinder();
  const rarityDescIds = [...els.get('binderGrid').innerHTML.matchAll(/data-card="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(rarityDescIds, [urCard.id, nCard.id], '稀有度从高到低：UR 排在 N 前');

  // 仅未收录
  Binder.bstate.owned = 'unowned';
  Binder.bstate.sort = '';
  Binder.renderBinder();
  assert.match(els.get('binderCount').textContent, new RegExp(`显示 ${data.cards.length - 2} / ${data.cards.length}`));

  // 优先显示未收录
  Binder.bstate.owned = '';
  Binder.bstate.sort = 'unowned-first';
  Binder.renderBinder();
  const firstId = els.get('binderGrid').innerHTML.match(/data-card="([^"]+)"/)[1];
  assert.ok(!ctx.save.cards[firstId], '优先显示未收录时第一张应为未收录');

  Binder.bstate.owned = '';
  Binder.bstate.sort = '';
});

test('设置：弱化动效从 localStorage 恢复并在切换时持久化', async () => {
  localStorage.setItem('mystica-reduce-motion', '1');
  const Settings = await import('../js/app/views/settings.js');
  assert.equal(document.body.classList.contains('reduce-motion'), true, '模块加载时应恢复 reduce-motion');

  Settings.openSettings();
  assert.match(els.get('dialogBody').innerHTML, /id="setMotion"[^>]*>开</);
  els.get('setMotion').onclick();
  assert.equal(document.body.classList.contains('reduce-motion'), false);
  assert.equal(localStorage.getItem('mystica-reduce-motion'), '0');
  els.get('setMotion').onclick();
  assert.equal(document.body.classList.contains('reduce-motion'), true);
  assert.equal(localStorage.getItem('mystica-reduce-motion'), '1');
  localStorage.removeItem('mystica-reduce-motion');
});

test('设置：存档数据支持从 JSON 文件导入并提示结果', async () => {
  reset();
  const Settings = await import('../js/app/views/settings.js');
  Settings.openSaveData();
  assert.match(els.get('dialogBody').innerHTML, /id="importFileBtn"/);
  assert.match(els.get('dialogBody').innerHTML, /id="importFile"[^>]*accept="\.json,application\/json"/);

  const backup = { ...S.freshSave(), stardust: 777, cards: { [data.cards[0].id]: 3 } };
  const fileInput = els.get('importFile');
  fileInput.files = [{ text: async () => JSON.stringify(backup) }];
  await fileInput.onchange();
  assert.equal(ctx.save.stardust, 777);
  assert.equal(ctx.save.cards[data.cards[0].id], 3);
  assert.equal(els.get('toast').textContent, '已导入');

  // 非法 JSON 文件给出错误提示且不覆盖当前存档
  fileInput.files = [{ text: async () => '{bad json' }];
  await fileInput.onchange();
  assert.equal(ctx.save.stardust, 777);
  assert.equal(els.get('toast').textContent, '存档无法识别');
  reset();
});
