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
const fakeEl = (id = '') => {
  const listeners = new Map();
  const el = {
    id,
    textContent: '',
    innerHTML: '',
    value: '',
    hidden: true,
    open: false,
    className: '',
    style: {},
    dataset: {},
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    setAttribute() {},
    removeAttribute() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of listeners.get(ev.type || ev) || []) fn(ev);
    },
    showModal() { el.open = true; },
    close() {
      if (!el.open) return;
      el.open = false;
      el.dispatchEvent({ type: 'close' });
    },
  };
  return el;
};
const winListeners = new Map();
globalThis.window = globalThis;
if (typeof globalThis.navigator === 'undefined') {
  globalThis.navigator = { deviceMemory: 8, hardwareConcurrency: 4 };
}
globalThis.addEventListener = (ev, fn) => {
  if (!winListeners.has(ev)) winListeners.set(ev, []);
  winListeners.get(ev).push(fn);
};
const emitWindow = (type, event = {}) => {
  for (const fn of winListeners.get(type) || []) fn({ type, ...event });
};
globalThis.location = { pathname: '/index.html', search: '', hash: '', hostname: 'localhost', protocol: 'http:' };
const histLog = [];
globalThis.history = {
  state: null,
  pushState(state, _title, url) {
    this.state = state;
    const i = String(url || '').indexOf('#');
    globalThis.location.hash = i >= 0 ? String(url).slice(i) : '';
    histLog.push({ op: 'push', hash: globalThis.location.hash, state });
  },
  replaceState(state, _title, url) {
    this.state = state;
    const i = String(url || '').indexOf('#');
    globalThis.location.hash = i >= 0 ? String(url).slice(i) : '';
    histLog.push({ op: 'replace', hash: globalThis.location.hash, state });
  },
};
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};
globalThis.document = {
  body: { dataset: {} },
  getElementById: id => (els.has(id) ? els.get(id) : (els.set(id, fakeEl(id)), els.get(id))),
  querySelectorAll: () => [],
};
window.MysticaPool = Pool;
window.MysticaEconomy = Econ;
window.MysticaTrophy = Trophy;
window.MysticaQuests = require('../js/core/quests.js');
window.MysticaSynth = require('../js/core/synth.js');
window.MysticaDraw = require('../js/core/draw.js');
window.MysticaFace = { face: () => '', miniCard: () => '' };

const { ctx } = await import('../js/app/ctx.js');
ctx.pool = pool;
ctx.data = data;
ctx.plates = {};
const S = await import('../js/app/store.js');
S.initSave();
const R = await import('../js/app/router.js');
const { openCard } = await import('../js/app/card.js');
const sampleCardId = data.cards[0].id;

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

test('路由解析：顶层视图、别名、卡片深链、锚点与兜底', () => {
  assert.deepEqual(R.parseHash(''), { kind: 'view', view: 'home', card: null, canonical: '', valid: true });
  assert.deepEqual(R.parseHash('#binder'), { kind: 'view', view: 'binder', card: null, canonical: '#binder', valid: true });
  assert.deepEqual(R.parseHash('#draw'), { kind: 'view', view: 'home', card: null, canonical: '#home', valid: true });
  assert.deepEqual(R.parseHash('#workshop'), { kind: 'view', view: 'archive', card: null, canonical: '#archive', valid: true });
  assert.deepEqual(R.parseHash('#market'), { kind: 'view', view: 'market', card: null, canonical: '#market', valid: true });
  assert.deepEqual(R.parseHash('#trophy'), { kind: 'view', view: 'trophy', card: null, canonical: '#trophy', valid: true });
  assert.deepEqual(R.parseHash('#main'), { kind: 'anchor', anchor: 'main', view: null, card: null, canonical: '#main', valid: true });

  const cardRoute = R.parseHash('#card/' + sampleCardId);
  assert.equal(cardRoute.kind, 'card');
  assert.equal(cardRoute.card, sampleCardId);
  assert.equal(cardRoute.valid, true);

  // 无效路由、不存在的卡、损坏的编码、被 features.js 关闭的功能路由均回落默认视图
  assert.equal(R.parseHash('#no-such-view').kind, 'fallback');
  assert.equal(R.parseHash('#no-such-view').view, 'home');
  assert.equal(R.parseHash('#card/no-such-card').kind, 'fallback');
  assert.equal(R.parseHash('#card/%E0%A4%A').kind, 'fallback');
  assert.equal(R.parseHash('#synth').kind, 'fallback');
  assert.equal(R.parseHash('#market', { features: { market: false } }).kind, 'fallback');
});

test('路由历史：切视图、重复点击当前页签不冗余入栈、卡片弹窗与前进后退同步', () => {
  reset();
  histLog.length = 0;
  location.hash = '#binder';
  history.state = null;
  R.initRouter();
  assert.equal(ctx.view, 'binder');
  assert.equal(location.hash, '#binder');
  assert.equal(histLog.filter(x => x.op === 'push').length, 0, '初始化只 replace 不 push');

  // 重复点击当前页签不产生冗余历史记录
  histLog.length = 0;
  R.go('binder');
  assert.equal(histLog.length, 0, '点击已激活页签不写入历史');

  // 切换到市场：push #market
  R.go('market');
  assert.equal(ctx.view, 'market');
  assert.equal(location.hash, '#market');
  assert.equal(histLog.length, 1);
  assert.equal(histLog[0].op, 'push');

  // 打开卡片详情：push #card/<id>
  histLog.length = 0;
  assert.equal(openCard(sampleCardId), true);
  assert.equal(document.getElementById('dialog').open, true);
  assert.equal(location.hash, '#card/' + sampleCardId);
  assert.equal(histLog.length, 1);
  assert.equal(histLog[0].op, 'push');

  // 收藏切换等程序重绘同一张卡时不重复入栈
  histLog.length = 0;
  openCard(sampleCardId, { history: 'none' });
  assert.equal(histLog.length, 0);

  // 无效卡 ID 返回 false 且不抛错
  assert.equal(openCard('no-such-card'), false);

  // 模拟浏览器后退回 #market：关闭卡片弹窗且不额外入栈
  histLog.length = 0;
  location.hash = '#market';
  emitWindow('popstate', { state: { view: 'market', card: null } });
  assert.equal(document.getElementById('dialog').open, false);
  assert.equal(ctx.view, 'market');
  assert.equal(histLog.length, 0);

  // 模拟浏览器前进回 #card/<id>：重新打开卡片弹窗
  location.hash = '#card/' + sampleCardId;
  emitWindow('popstate', { state: { view: 'market', card: sampleCardId } });
  assert.equal(document.getElementById('dialog').open, true);
  assert.equal(ctx.view, 'market');

  // 用户关闭弹窗：replace 回当前视图 hash，不额外 push
  histLog.length = 0;
  document.getElementById('dialog').close();
  assert.equal(location.hash, '#market');
  assert.equal(histLog.length, 1);
  assert.equal(histLog[0].op, 'replace');

  // 无效或被关闭的功能 hash 触发 hashchange 时平稳回落到默认视图
  histLog.length = 0;
  location.hash = '#synth';
  emitWindow('hashchange');
  assert.equal(ctx.view, 'home');
  assert.equal(location.hash, '#home');
  assert.equal(histLog.at(-1)?.op, 'replace');
});

