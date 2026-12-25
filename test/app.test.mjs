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
const makeClassList = () => {
  const set = new Set();
  return {
    contains: k => set.has(k),
    add: k => set.add(k),
    remove: k => set.delete(k),
    toggle: (k, force) => {
      const on = force === undefined ? !set.has(k) : !!force;
      if (on) set.add(k); else set.delete(k);
      return on;
    },
  };
};
const fakeEl = (id = '') => {
  const listeners = new Map();
  const attrs = new Map();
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
    children: [],
    files: [],
    classList: makeClassList(),
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of listeners.get(ev.type || ev) || []) fn(ev);
    },
    appendChild(child) {
      this.children.push(child);
      if (child && child.id) els.set(child.id, child);
      return child;
    },
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    },
    replaceChildren(...nodes) {
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    },
    showModal() { el.open = true; },
    close() {
      if (!el.open) return;
      el.open = false;
      el.dispatchEvent({ type: 'close' });
    },
    click() { this.clicked = true; },
    get childElementCount() { return this.innerHTML ? 1 : this.children.length; },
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
  body: fakeEl('body'),
  createElement: () => fakeEl(),
  getElementById: id => (id === 'filterOwned' ? (els.get(id) || null) : (els.has(id) ? els.get(id) : (els.set(id, fakeEl(id)), els.get(id)))),
  querySelectorAll: () => [],
};
els.set('sortBy', fakeEl('sortBy'));
els.get('sortBy').parentElement = fakeEl('searchRow');
window.MysticaPool = Pool;
window.MysticaEconomy = Econ;
window.MysticaTrophy = Trophy;
window.MysticaQuests = require('../js/core/quests.js');
window.MysticaSynth = require('../js/core/synth.js');
window.MysticaDraw = require('../js/core/draw.js');
window.MysticaOddsReport = require('../js/core/odds-report.js');
window.MysticaMotion = require('../js/ui/motion.js');
window.MysticaFace = { face: () => '', miniCard: c => `<div data-card="${c.id}" data-r="${c.rarity}"></div>` };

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
  assert.equal(ctx.save.v, 2);
  assert.deepEqual(ctx.save.history, []);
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

test('migrate：v1 存档保留全部进度且不修改原入参', () => {
  const id = data.cards[0].id;
  const input = {
    v: 1,
    stardust: 680,
    exp: 150,
    pulls: 12,
    synths: 2,
    cards: { [id]: 3 },
    fav: [id],
    pity: { sr: 4, ssr: 12, ur: 12, urSeen: true },
    achieved: ['first-pull'],
    setsClaimed: ['runes'],
    milestones: [0.25],
    sound: false,
    seenHint: true,
  };
  const snapshot = JSON.stringify(input);
  const out = S.migrate(input);
  assert.equal(JSON.stringify(input), snapshot, '原入参不被改写');
  assert.equal(out.v, 2);
  assert.deepEqual(out.history, []);
  assert.equal(out.stardust, 680);
  assert.equal(out.exp, 150);
  assert.equal(out.pulls, 12);
  assert.equal(out.synths, 2);
  assert.deepEqual(out.cards, { [id]: 3 });
  assert.deepEqual(out.fav, [id]);
  assert.deepEqual(out.pity, { sr: 4, ssr: 12, ur: 12, urSeen: true });
  assert.deepEqual(out.achieved, ['first-pull']);
  assert.deepEqual(out.setsClaimed, ['runes']);
  assert.deepEqual(out.milestones, [0.25]);
  assert.equal(out.sound, false);
  assert.equal(out.seenHint, true);
});

test('migrate：可扩展的多步迁移链（v1 → v2 → v3）按序迁移进度', () => {
  const id = data.cards[0].id;
  const trace = [];
  const migrations = {
    ...S.MIGRATIONS,
    1: s => {
      trace.push('1->2');
      return { ...s, v: 2, stardust: (s.stardust || 0) + 100, migratedAtV2: true };
    },
    2: s => {
      trace.push('2->3');
      return { ...s, v: 3, pulls: (s.pulls || 0) + 5, migratedAtV3: 'ok' };
    },
  };
  const out = S.migrate(
    { v: 1, stardust: 300, pulls: 10, cards: { [id]: 2, 'removed-id': 1 } },
    { targetVersion: 3, migrations },
  );
  assert.deepEqual(trace, ['1->2', '2->3']);
  assert.equal(out.v, 3);
  assert.equal(out.stardust, 400);
  assert.equal(out.pulls, 15);
  assert.equal(out.migratedAtV2, true);
  assert.equal(out.migratedAtV3, 'ok');
  assert.deepEqual(out.cards, { [id]: 2 }, '迁移后依然会清理无效卡 id');
});

test('migrate：缺少迁移步骤时明确抛错', () => {
  assert.throws(
    () => S.migrate({ v: 1 }, { targetVersion: 3, migrations: { 1: s => ({ ...s, v: 2 }) } }),
    /缺少从 v2 升级的迁移步骤/,
  );
});

test('migrate：旧版/残缺存档自动补全默认值并修补异常字段', () => {
  const id = data.cards[0].id;
  const legacy = {
    // 缺少 v（按 v0 → v1 迁移）
    stardust: -50,
    exp: NaN,
    pulls: -4,
    synths: 'bad',
    cards: { [id]: 2.9, 'no-such': 5, [data.cards[1].id]: 0 },
    fav: [id, id, 'no-such', 123],
    pity: { sr: -2, ssr: 7.8, ur: 'x', urSeen: 'yes' },
    achieved: ['a1', 'a1', 99],
    setsClaimed: null,
    milestones: [0.25, 0.25, NaN, '0.5'],
    shelf: { date: 123, free: 1 },
    quests: { date: '2026-12-22', items: [{ id: 'draw5', progress: 3.7, claimed: 0 }, null, { progress: 1 }] },
    free: { date: '2026-12-22', used: -3 },
    sound: 'loud',
  };
  const out = S.migrate(legacy);
  assert.equal(out.v, 2);
  assert.deepEqual(out.history, []);
  assert.equal(out.stardust, 0);
  assert.equal(out.exp, 0);
  assert.equal(out.pulls, 0);
  assert.equal(out.synths, 0);
  assert.deepEqual(out.cards, { [id]: 2 });
  assert.deepEqual(out.fav, [id]);
  assert.deepEqual(out.pity, { sr: 0, ssr: 7, ur: 0, urSeen: false });
  assert.deepEqual(out.achieved, ['a1']);
  assert.deepEqual(out.setsClaimed, []);
  assert.deepEqual(out.milestones, [0.25]);
  assert.deepEqual(out.shelf, { date: '', free: true });
  assert.deepEqual(out.quests, { date: '2026-12-22', items: [{ id: 'draw5', progress: 3, claimed: false }] });
  assert.deepEqual(out.free, { date: '2026-12-22', used: 0 });
  assert.equal(out.sound, true);
  assert.equal(out.seenHint, false);
});

test('migrate：非严格模式下非对象与损坏版本号安全回落到新档而不抛错', () => {
  for (const bad of [null, undefined, 42, 'corrupt', true, [], { v: -1 }, { v: 'v1' }, { v: 1.5 }]) {
    const out = S.migrate(bad);
    assert.equal(out.v, 2);
    assert.equal(out.stardust, 220);
    assert.deepEqual(out.cards, {});
  }
});

test('载入：旧版无版本号存档自动迁移保留进度；非对象与未来版本安全回落不抛错', () => {
  const id = data.cards[0].id;
  localStorage.setItem('mystica-save-1', JSON.stringify({ stardust: 555, cards: { [id]: 2 } }));
  const migrated = S.initSave();
  assert.equal(migrated.v, 2);
  assert.equal(migrated.stardust, 555);
  assert.deepEqual(migrated.cards, { [id]: 2 });

  for (const payload of ['null', '[]', '123', '"hello"', JSON.stringify({ v: 99, stardust: 9999 })]) {
    localStorage.setItem('mystica-save-1', payload);
    const fallback = S.initSave();
    assert.equal(fallback.v, 2);
    assert.equal(fallback.stardust, 220);
    assert.deepEqual(fallback.cards, {});
  }
  localStorage.removeItem('mystica-save-1');
  reset();
});

test('importSave：导出 → 清空 → 导入往返完整还原进度并保持引用', () => {
  reset();
  const ref = ctx.save;
  const id0 = data.cards[0].id;
  const id1 = data.cards[1].id;
  S.collect(id0);
  S.collect(id0);
  S.collect(id1);
  S.gainExp(120);
  ctx.save.fav.push(id0);
  ctx.save.sound = false;
  const exported = JSON.stringify(ctx.save);

  reset();
  assert.deepEqual(ctx.save.cards, {});
  assert.equal(ctx.save.stardust, 220);

  const imported = S.importSave(exported);
  assert.equal(imported, ref, '原地写入，引用不变');
  assert.equal(ctx.save.cards[id0], 2);
  assert.equal(ctx.save.cards[id1], 1);
  assert.equal(ctx.save.exp, 120);
  assert.deepEqual(ctx.save.fav, [id0]);
  assert.equal(ctx.save.sound, false);
  const persisted = JSON.parse(localStorage.getItem('mystica-save-1'));
  assert.equal(persisted.cards[id0], 2);
  localStorage.removeItem('mystica-save-1');
  reset();
});

test('importSave：导入旧版与残缺存档会走迁移链并清理无效字段', () => {
  reset();
  const id = data.cards[0].id;
  const legacyJson = JSON.stringify({ stardust: 777, cards: { [id]: 4, 'ghost-card': 2 } });
  S.importSave(legacyJson);
  assert.equal(ctx.save.v, 2);
  assert.deepEqual(ctx.save.history, []);
  assert.equal(ctx.save.stardust, 777);
  assert.deepEqual(ctx.save.cards, { [id]: 4 });
  assert.ok(ctx.save.pity && typeof ctx.save.pity.sr === 'number');
  localStorage.removeItem('mystica-save-1');
  reset();
});

test('importSave：拒绝未来版本与格式错误存档，且不破坏当前进度', () => {
  reset();
  const id = data.cards[0].id;
  S.collect(id);
  S.persist();
  const beforeDust = ctx.save.stardust;

  assert.throws(
    () => S.importSave(JSON.stringify({ v: 99, stardust: 99999 })),
    /存档版本过新（v99）/,
  );
  assert.equal(ctx.save.stardust, beforeDust, '拒绝未来版本时不清空现有星辰');
  assert.equal(ctx.save.cards[id], 1, '拒绝未来版本时不清空现有图鉴');

  assert.throws(() => S.importSave('{bad json'), /无法解析 JSON/);
  assert.throws(() => S.importSave('null'), /存档格式无效/);
  assert.throws(() => S.importSave('[]'), /存档格式无效/);
  assert.throws(() => S.importSave('123'), /存档格式无效/);
  assert.throws(() => S.importSave(JSON.stringify({ v: -1 })), /存档版本号无效/);
  assert.throws(() => S.importSave(JSON.stringify({ v: '1' })), /存档版本号无效/);

  assert.equal(ctx.save.stardust, beforeDust, '拒绝坏存档后当前星辰保持不变');
  assert.equal(ctx.save.cards[id], 1, '拒绝坏存档后当前图鉴保持不变');
  localStorage.removeItem('mystica-save-1');
  reset();
});

test('resetSave：走迁移与字段修补，过滤无效卡并保持引用不变', () => {
  reset();
  const ref = ctx.save;
  const id = data.cards[0].id;
  S.resetSave({ v: 1, stardust: -10, cards: { [id]: 2, 'bad-id': 1 }, fav: [id, 'bad-id'] });
  assert.equal(ctx.save, ref);
  assert.equal(ctx.save.stardust, 0);
  assert.deepEqual(ctx.save.cards, { [id]: 2 });
  assert.deepEqual(ctx.save.fav, [id]);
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

test('dom.esc：转义 HTML 特殊字符并兼容空值', async () => {
  const { esc } = await import('../js/app/dom.js');
  assert.equal(esc('<img src=x onerror="alert(\'1\')">&'), '&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;');
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(42), '42');
});

test('MysticaFace：卡面与迷你卡转义危险字符并拦截不安全图片协议', () => {
  require('../js/ui/face.js');
  const Face = window.MysticaFace;
  const evil = {
    id: 'evil" onclick="alert(1)',
    name_cn: '<script>alert(1)</script>',
    glyph: '<img src=x onerror=alert(1)>',
    number: '<b>1</b>',
    rarity: 'UR" onmouseover="alert(1)',
  };
  const html = Face.miniCard(evil, { owned: true });
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('onclick="alert(1)"'));
  assert.ok(!html.includes('onmouseover="alert(1)"'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('UR&quot; onmouseover=&quot;alert(1)'));

  const svgEvil = { id: 'svg-evil-1', name_cn: 'Test', glyph: 'svg:test', number: '<svg onload=alert(1)>', rarity: 'SR' };
  const svgHtml = Face.face(svgEvil, { size: '100" onload="alert(1)' });
  assert.ok(!svgHtml.includes('<svg onload='));
  assert.ok(!svgHtml.includes('onload="alert(1)'));
  assert.ok(svgHtml.includes('&lt;svg onload=alert(1)&gt;'));

  window.__cardArt = {
    'art-bad-js': { file: 'javascript:alert(1)' },
    'art-bad-proto': { file: '//evil.example/a.png' },
    'art-good': { file: 'img/cards/test.webp', thumb: 'img/thumbs/test.webp' },
    'art-v2': { file: 'img/cards/test2.webp', thumb: 'img/thumbs/test2.webp', v: 2 },
  };
  const badJsHtml = Face.face({ id: 'art-bad-js', name_cn: 'Bad', glyph: '✧', number: '1', rarity: 'N' });
  assert.ok(!badJsHtml.includes('javascript:'));
  const badProtoHtml = Face.face({ id: 'art-bad-proto', name_cn: 'Bad', glyph: '✧', number: '1', rarity: 'N' });
  assert.ok(!badProtoHtml.includes('//evil.example'));
  const goodHtml = Face.face({ id: 'art-good', name_cn: 'Good', glyph: '✧', number: '1', rarity: 'N' }, { size: 96 });
  assert.ok(goodHtml.includes('src="img/thumbs/test.webp"'));
  const v2ThumbHtml = Face.face({ id: 'art-v2', name_cn: 'V2', glyph: '✧', number: '1', rarity: 'N' }, { size: 96 });
  assert.ok(v2ThumbHtml.includes('src="img/thumbs/test2.webp?v=2"'));
  const v2FullHtml = Face.face({ id: 'art-v2', name_cn: 'V2', glyph: '✧', number: '1', rarity: 'N' }, { size: 220 });
  assert.ok(v2FullHtml.includes('src="img/cards/test2.webp?v=2"'));
  delete window.__cardArt;
});

test('deploy/_headers：包含加固后的安全响应头与 CSP 指令', () => {
  const headers = readFileSync(new URL('../deploy/_headers', import.meta.url), 'utf8');
  assert.match(headers, /X-Content-Type-Options:\s*nosniff/);
  assert.match(headers, /Referrer-Policy:\s*strict-origin-when-cross-origin/);
  assert.match(headers, /Permissions-Policy:/);
  assert.match(headers, /X-Frame-Options:\s*DENY/);
  assert.match(headers, /Cross-Origin-Opener-Policy:\s*same-origin/);
  assert.match(headers, /Cross-Origin-Resource-Policy:\s*same-origin/);
  assert.match(headers, /Content-Security-Policy:.*frame-ancestors 'none'/);
  assert.match(headers, /Content-Security-Policy:.*object-src 'none'/);
  assert.match(headers, /Content-Security-Policy:.*frame-src 'none'/);
  assert.match(headers, /Content-Security-Policy:.*script-src 'self'/);
  assert.match(headers, /Content-Security-Policy:.*img-src 'self' data: blob:/);
});

/* ── 图鉴排序/收录筛选与设置持久化/文件导入测试 ── */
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
  assert.equal(els.get('toast').textContent, '存档已导入');

  // 非法 JSON 文件给出错误提示且不覆盖当前存档
  fileInput.files = [{ text: async () => '{bad json' }];
  await fileInput.onchange();
  assert.equal(ctx.save.stardust, 777);
  assert.equal(els.get('toast').textContent, '存档格式无效，请粘贴或选择本网站导出的 JSON 存档');
  reset();
});

test('主页：renderHome 同步十连按钮费用、可负担状态与保底条', async () => {
  reset();
  const { pityLine, tenPull } = await import('../js/app/pull.js');

  // 新档默认 220 星辰 >= 100，十连按钮可负担
  await R.go('home', { force: true });
  assert.equal(els.get('stardust').textContent, '220');
  assert.equal(els.get('drawTen').classList.contains('is-unaffordable'), false);
  assert.equal(els.get('drawTen').getAttribute('data-unaffordable'), null);
  assert.equal(els.get('drawTenCost').textContent, `${Econ.TEN_PULL_COST} 星辰`);
  assert.equal(els.get('homePityLine').innerHTML, pityLine());
  assert.match(els.get('homePityLine').innerHTML, /<b>10<\/b>.*SR.*<b>50<\/b>.*SSR.*<b>50<\/b>.*UR/);

  // 星辰不足 100 时按钮呈弱化状态但仍可点击触发提示且不扣星辰
  ctx.save.stardust = 40;
  ctx.save.pity = { sr: 3, ssr: 12, ur: 12, urSeen: false };
  R.renderAll();
  assert.equal(els.get('stardust').textContent, '40');
  assert.equal(els.get('drawTen').classList.contains('is-unaffordable'), true);
  assert.equal(els.get('drawTen').getAttribute('data-unaffordable'), 'true');
  assert.equal(els.get('drawTenCost').textContent, `${Econ.TEN_PULL_COST} 星辰 · 缺 ${Econ.TEN_PULL_COST - 40}`);
  assert.equal(els.get('homePityLine').innerHTML, pityLine());
  assert.match(els.get('homePityLine').innerHTML, /<b>7<\/b>.*SR.*<b>38<\/b>.*SSR.*<b>38<\/b>.*UR/);

  const ok = tenPull(Econ.TEN_PULL_COST);
  assert.equal(ok, false);
  assert.equal(ctx.save.stardust, 40, '星辰不足时不扣除星辰');
  assert.equal(els.get('toast').textContent, `星辰不足，还差 ${Econ.TEN_PULL_COST - 40} 星辰`);

  // 切到进度页领取宝箱：立即同步顶部星辰，切回主页后恢复十连可负担状态并与市场保底条同步
  ctx.save.chestReady = 1;
  ctx.save.chestValue = 80;
  await R.go('archive');
  assert.equal(els.get('chestBtn').hidden, false, '进入进度页应显示待领宝箱按钮');
  els.get('chestBtn').onclick();
  assert.equal(ctx.save.stardust, 120);
  assert.equal(els.get('stardust').textContent, '120', '在进度页领箱后立即更新全局星辰余额');
  assert.equal(els.get('chestBtn').hidden, true, '领箱后隐藏宝箱按钮');

  await R.go('home');
  assert.equal(els.get('drawTen').classList.contains('is-unaffordable'), false);
  assert.equal(els.get('drawTen').getAttribute('data-unaffordable'), null);
  assert.equal(els.get('drawTenCost').textContent, `${Econ.TEN_PULL_COST} 星辰`);

  await R.go('market');
  assert.ok(
    els.get('pityLine').innerHTML.startsWith(els.get('homePityLine').innerHTML),
    '主页与市场保底条保持同步'
  );
  R.go('home');
  reset();
});

test('boot.slimRuntimeManifests：解码紧凑清单 (_c: 1) 并兼容未压缩对象清单', async () => {
  const { slimRuntimeManifests } = await import('../js/app/boot.js');
  window.__cardArt = {
    _c: 1,
    ids: ['a', 'b', 'c'],
    noThumb: ['b'],
    v2: ['b', 'c'],
  };
  slimRuntimeManifests();
  assert.deepEqual(window.__cardArt.a, { file: 'img/cards/a.webp', thumb: 'img/thumbs/a.webp', v: undefined });
  assert.deepEqual(window.__cardArt.b, { file: 'img/cards/b.webp', thumb: '', v: 2 });
  assert.deepEqual(window.__cardArt.c, { file: 'img/cards/c.webp', thumb: 'img/thumbs/c.webp', v: 2 });

  // 未压缩开发态清单兼容
  window.__cardArt = {
    x: { file: 'img/cards/x.webp', thumb: 'img/thumbs/x.webp', v: 2, artist: 'Ignored' },
  };
  slimRuntimeManifests();
  assert.deepEqual(window.__cardArt.x, { file: 'img/cards/x.webp', thumb: 'img/thumbs/x.webp', v: 2 });
  delete window.__cardArt;
});

/* ── Domain 3 加固测试：自愈存储、配额降级、单次批量落盘、wire/sfx、Share Studio 2x、离线 PWA ── */

test('存储自愈：损坏 JSON 与非法字段自动修复并保留有效进度，且不覆盖未来版本存档', () => {
  const id0 = data.cards[0].id;
  const id1 = data.cards[1].id;

  // 1. 损坏 JSON：自动恢复默认新档并回写合法 JSON
  localStorage.setItem('mystica-save-1', '{corrupted json');
  const healed = S.initSave();
  assert.equal(healed.v, 2);
  assert.equal(healed.stardust, 220);
  const rewritten = JSON.parse(localStorage.getItem('mystica-save-1'));
  assert.equal(rewritten.v, 2);
  assert.equal(rewritten.stardust, 220);

  // 2. 部分损坏的合法 JSON：保留有效卡与设置，修复 NaN/负数/重复委托/非法类型
  const partial = {
    v: 1,
    stardust: 450,
    exp: NaN,
    pulls: -7,
    cards: { [id0]: 3, [id1]: -2, 'ghost-card': 9 },
    fav: [id0, 'ghost-card', 123, id0],
    pity: { sr: -1, ssr: 9.7, ur: 'bad', urSeen: true },
    quests: {
      date: '2026-12-22',
      items: [
        { id: 'draw5', progress: 4.9, claimed: false },
        { id: 'draw5', progress: 1, claimed: true },
        { id: '', progress: 2 },
        null,
      ],
    },
    sound: false,
    achieved: ['first', '', 'first', 99],
  };
  localStorage.setItem('mystica-save-1', JSON.stringify(partial));
  const repaired = S.initSave();
  assert.equal(repaired.stardust, 450, '保留有效星辰');
  assert.equal(repaired.exp, 0, 'NaN 经验归零');
  assert.equal(repaired.pulls, 0, '负数抽数归零');
  assert.deepEqual(repaired.cards, { [id0]: 3 }, '保留有效卡，丢弃负数与无效卡');
  assert.deepEqual(repaired.fav, [id0]);
  assert.deepEqual(repaired.pity, { sr: 0, ssr: 9, ur: 0, urSeen: true });
  assert.deepEqual(repaired.quests.items, [{ id: 'draw5', progress: 4, claimed: false }], '去重并修复委托');
  assert.equal(repaired.sound, false, '保留有效音效设置');
  assert.deepEqual(repaired.achieved, ['first']);

  // 3. 未来版本存档（v99）：内存安全回落新档，但绝不覆盖 localStorage 里的未来存档
  const futureRaw = JSON.stringify({ v: 99, stardust: 88888 });
  localStorage.setItem('mystica-save-1', futureRaw);
  const futureFallback = S.initSave();
  assert.equal(futureFallback.v, 2);
  assert.equal(futureFallback.stardust, 220);
  assert.equal(localStorage.getItem('mystica-save-1'), futureRaw, '不得覆盖未来版本存档');

  localStorage.removeItem('mystica-save-1');
  reset();
});

test('存储降级：QuotaExceededError 与 SecurityError 时内存降级且零未捕获异常', () => {
  reset();
  const origLS = globalThis.localStorage;
  try {
    // QuotaExceededError：写盘失败时不抛错，内存状态与 ctx.rev 仍正常推进
    globalThis.localStorage = {
      getItem: k => origLS.getItem(k),
      setItem: () => { throw new DOMException('quota exceeded', 'QuotaExceededError'); },
      removeItem: k => origLS.removeItem(k),
    };
    const revBefore = ctx.rev;
    S.collect(data.cards[0].id);
    assert.doesNotThrow(() => S.persist());
    assert.ok(ctx.rev > revBefore);
    assert.equal(S.storageStatus().ok, false);
    assert.equal(S.storageStatus().error, 'QuotaExceededError');
    assert.equal(ctx.save.cards[data.cards[0].id], 1, '内存中仍保留已收录卡片');

    // SecurityError（隐私模式禁用 localStorage）：读写均不抛错
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('storage disabled', 'SecurityError'); },
    });
    const memSave = S.initSave();
    assert.equal(memSave.stardust, 220);
    assert.equal(S.storageStatus().ok, false);
    assert.equal(S.storageStatus().error, 'SecurityError');
    S.collect(data.cards[1].id);
    assert.doesNotThrow(() => S.persist());
    assert.equal(ctx.save.cards[data.cards[1].id], 1);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: origLS,
    });
    S.initSave();
    reset();
  }
});

test('原子批量落盘：单抽与十连各自严格触发且仅触发 1 次 localStorage.setItem', async () => {
  reset();
  window.MysticaTimeline = require('../js/ui/timeline.js');
  const { drawAndShow, tenPull } = await import('../js/app/pull.js');

  S.ensureQuests();
  ctx.save.stardust = 500;
  S.persist();

  const origSetItem = globalThis.localStorage.setItem;
  let writeCount = 0;
  globalThis.localStorage.setItem = (k, v) => {
    if (k === 'mystica-save-1') writeCount++;
    return origSetItem(k, v);
  };

  try {
    // 单抽（含收录、委托计数、经验、奖杯判定）
    writeCount = 0;
    const ok1 = drawAndShow('base', 0);
    assert.equal(ok1, true);
    await Promise.resolve(); // 等待微任务队列排空，确认不会有二次补写
    assert.equal(writeCount, 1, '单抽必须恰好写入 localStorage 1 次');

    // 十连（10 张卡 + 多次委托/经验/奖杯判定）
    writeCount = 0;
    const ok10 = tenPull(Econ.TEN_PULL_COST);
    assert.equal(ok10, true);
    await Promise.resolve();
    assert.equal(writeCount, 1, '十连必须恰好写入 localStorage 1 次');
    assert.equal(ctx.save.pulls, 11);
  } finally {
    globalThis.localStorage.setItem = origSetItem;
    reset();
  }
});

test('sfx.js 回归：已移除 webkitAudioContext 且无 AudioContext 或 resume 拒绝时不抛错', async () => {
  const sfxSrc = readFileSync(new URL('../js/app/sfx.js', import.meta.url), 'utf8');
  assert.equal(sfxSrc.includes('webkitAudioContext'), false, '不得保留已废弃的 webkitAudioContext');

  const { sfx } = await import('../js/app/sfx.js');
  const origAudioContext = globalThis.AudioContext;
  try {
    // 1. 无 AudioContext（无头/受限环境）：静默不抛错
    delete globalThis.AudioContext;
    assert.doesNotThrow(() => {
      sfx.tear();
      sfx.reveal('UR');
      sfx.coin();
      sfx.buy();
      sfx.trophy();
      sfx.complete();
    });

    // 2. AudioContext.resume() 返回 rejected Promise：不应产生未处理拒绝
    let unhandled = 0;
    const onUnhandled = () => { unhandled++; };
    process.on('unhandledRejection', onUnhandled);
    const origRIC = globalThis.requestIdleCallback;
    globalThis.requestIdleCallback = fn => fn();
    globalThis.AudioContext = class FakeAudioContext {
      constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = {}; }
      resume() { return Promise.reject(new Error('autoplay blocked')); }
      createOscillator() {
        return {
          type: 'sine',
          frequency: { value: 0, exponentialRampToValueAtTime() {} },
          connect() {},
          start() {},
          stop() {},
        };
      }
      createGain() {
        return {
          gain: { value: 0, exponentialRampToValueAtTime() {} },
          connect() {},
        };
      }
    };
    try {
      sfx.coin();
      sfx.coin();
      await new Promise(r => setTimeout(r, 20));
      assert.equal(unhandled, 0, 'ac.resume() 拒绝不得产生 unhandledRejection');
    } finally {
      process.off('unhandledRejection', onUnhandled);
      globalThis.requestIdleCallback = origRIC;
    }
  } finally {
    if (origAudioContext === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = origAudioContext;
  }
});

test('wire.js 回归：无重复 dialog 分支且 bootDevHooks 在非本地域名静默返回', async () => {
  const wireSrc = readFileSync(new URL('../js/app/wire.js', import.meta.url), 'utf8');
  assert.equal(/act === ['"]dialog['"]/.test(wireSrc), false, '应移除冗余的 act=dialog 分支');
  assert.match(wireSrc, /fetch\(['"]\/perf['"][^\n]*\)\.catch\(/, '/perf 上报必须捕获 Promise 拒绝');

  const { bootDevHooks } = await import('../js/app/wire.js');
  const origHost = globalThis.location.hostname;
  const origProto = globalThis.location.protocol;
  try {
    globalThis.location.hostname = 'example.com';
    globalThis.location.protocol = 'https:';
    assert.doesNotThrow(() => bootDevHooks());
  } finally {
    globalThis.location.hostname = origHost;
    globalThis.location.protocol = origProto;
  }
});

test('Share Studio：2x HiDPI 渲染、脏画布安全回落、离线字体兜底与 <150ms 导出耗时', async () => {
  const { renderCardImage, renderTenImage } = await import('../js/app/share.js');
  const origCreateElement = document.createElement;
  const origImage = globalThis.Image;
  const createdCanvases = [];
  let taintNext = false;

  const makeMockCanvas = () => {
    const ops = [];
    let tainted = false;
    const mockCtx = {
      save() { ops.push('save'); },
      restore() { ops.push('restore'); },
      scale(sx, sy) { ops.push(['scale', sx, sy]); },
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      arcTo() {},
      clip() {},
      fill() {},
      stroke() {},
      fillRect() {},
      fillText() {},
      measureText: t => ({ width: String(t || '').length * 8 }),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      drawImage() { if (taintNext) tainted = true; },
    };
    const cv = {
      width: 0,
      height: 0,
      ops,
      getContext: () => mockCtx,
      toDataURL: () => {
        if (tainted) throw new DOMException('Tainted canvases may not be exported', 'SecurityError');
        return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';
      },
    };
    createdCanvases.push(cv);
    return cv;
  };

  document.createElement = tag => (tag === 'canvas' ? makeMockCanvas() : origCreateElement(tag));
  try {
    // 1. 单卡 2x HiDPI 与导出延迟 < 150ms
    const t0 = performance.now();
    const singleUrl = await renderCardImage(sampleCardId);
    const singleMs = performance.now() - t0;
    assert.ok(singleUrl.startsWith('data:image/png;base64,'));
    const singleCv = createdCanvases.at(-1);
    assert.equal(singleCv.width, 1040, '单卡 2x 宽度 520*2');
    assert.equal(singleCv.height, 1640, '单卡 2x 高度 820*2');
    assert.deepEqual(singleCv.ops[0], ['scale', 2, 2], '应调用 2x scale');
    assert.ok(singleMs < 150, `单卡导出耗时应 <150ms，实测 ${singleMs.toFixed(1)}ms`);

    // 2. 十连 2x HiDPI 与导出延迟 < 150ms
    const list10 = data.cards.slice(0, 10).map((c, idx) => ({ id: c.id, isNew: idx < 3, dust: 0 }));
    const t1 = performance.now();
    const tenUrl = await renderTenImage(list10);
    const tenMs = performance.now() - t1;
    assert.ok(tenUrl.startsWith('data:image/png;base64,'));
    const tenCv = createdCanvases.at(-1);
    assert.equal(tenCv.width, 2160, '十连 2x 宽度 1080*2');
    assert.equal(tenCv.height, 1520, '十连 2x 高度 760*2');
    assert.deepEqual(tenCv.ops[0], ['scale', 2, 2]);
    assert.ok(tenMs < 150, `十连导出耗时应 <150ms，实测 ${tenMs.toFixed(1)}ms`);

    // 3. 脏画布 / 跨域图安全兜底：首次 toDataURL 抛 SecurityError 时自动降级重绘并成功导出
    window.__cardArt = { [sampleCardId]: { file: 'https://cdn.example.com/art.webp' } };
    let sawCrossOrigin = null;
    globalThis.Image = class MockImage {
      set src(v) {
        sawCrossOrigin = this.crossOrigin || null;
        this.naturalWidth = 400;
        this.naturalHeight = 600;
        queueMicrotask(() => this.onload && this.onload());
      }
    };
    taintNext = true;
    const recoveredUrl = await renderCardImage(sampleCardId);
    assert.equal(sawCrossOrigin, 'anonymous', '跨域图片应设置 crossOrigin=anonymous');
    assert.ok(recoveredUrl.startsWith('data:image/png;base64,'), '脏画布应自动回落安全重绘并导出 PNG');
  } finally {
    taintNext = false;
    delete window.__cardArt;
    document.createElement = origCreateElement;
    if (origImage === undefined) delete globalThis.Image;
    else globalThis.Image = origImage;
  }
});

test('离线 PWA：sw.js 最小核心壳预缓存、运行时按需缓存与版本淘汰，manifest.webmanifest 完整有效', () => {
  const swSrc = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(swSrc, /const V = '__VERSION__';/, 'sw.js 必须保留 __VERSION__ 注入占位');
  assert.match(swSrc, /CACHE_PREFIX\s*=\s*'mystica-'/);
  assert.match(swSrc, /caches\.delete\(k\)/, 'activate 阶段必须淘汰旧缓存');

  const shellMatch = swSrc.match(/const SHELL = \[([\s\S]*?)\];/);
  assert.ok(shellMatch, 'sw.js 应声明 SHELL 预缓存列表');
  const shellItems = [...shellMatch[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  assert.equal(shellItems.length, new Set(shellItems).size, 'SHELL 不应包含重复项');
  assert.ok(shellItems.length <= 8, `SHELL 应保持最小核心壳（<= 8 项），当前 ${shellItems.length} 项`);
  for (const asset of [
    'index.html',
    'css/style.css',
    'js/lib.js',
    'js/game.js',
    'manifest.webmanifest',
  ]) {
    assert.ok(shellItems.includes(asset), `SHELL 必须预缓存核心壳资产 ${asset}`);
  }
  for (const eager of [
    'about.html',
    'sources.html',
    'privacy.html',
    '404.html',
    'css/page.css',
    'data/pool.json',
    'data/index.json',
    'img/icon-192.png',
    'img/icon-512.png',
    'js/app/share.js',
    'js/ui/astrolabe.js',
  ]) {
    assert.ok(!shellItems.includes(eager), `SHELL 不应首访热预缓存非核心或大体积资源 ${eager}`);
  }
  assert.ok(!shellItems.some(x => x.startsWith('js/app/views/')), 'SHELL 不应预缓存各视图模块（改走运行时按需缓存）');

  const installBlock = swSrc.match(/addEventListener\('install'[\s\S]*?\n\}\);/)?.[0] || '';
  assert.match(installBlock, /caches\.keys\(\)/, 'install 应通过 caches.keys() 检测是否从旧 mystica- 缓存升级');
  assert.match(installBlock, /isUpgrade/, 'install 应区分首访与升级缓存策略');
  assert.match(installBlock, /await fetch\(url\)/, '首访 install 应沿用浏览器 HTTP 缓存避免重复拉取');
  assert.match(installBlock, /cache:\s*'no-cache'/, '升级 install 应使用 no-cache 绕过 300s HTTP 缓存');
  assert.match(swSrc, /MAX_MEDIA_ENTRIES\s*=/, 'sw.js 应对运行时媒体缓存设上限');
  assert.match(swSrc, /trimMediaCache/, 'sw.js 应对图卡/缩略图执行有界淘汰');

  // 验证 manifest.webmanifest 合法且图标齐全
  const manifest = JSON.parse(readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(manifest.start_url, './index.html');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.display, 'standalone');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  for (const icon of manifest.icons) {
    assert.ok(icon.src && icon.sizes && icon.type, '每个图标需具备 src/sizes/type');
    assert.ok(readFileSync(new URL('../' + icon.src, import.meta.url)).length > 0, `图标文件存在：${icon.src}`);
  }
});

test('星图：路由与跨文明共时连线', async () => {
  assert.deepEqual(R.parseHash('#astrolabe'), { kind: 'view', view: 'astrolabe', card: null, canonical: '#astrolabe', valid: true });
  assert.deepEqual(R.parseHash('#sky'), { kind: 'view', view: 'astrolabe', card: null, canonical: '#astrolabe', valid: true });
  assert.deepEqual(R.parseHash('#stars'), { kind: 'view', view: 'astrolabe', card: null, canonical: '#astrolabe', valid: true });

  const astro = await import('../js/ui/astrolabe.js');
  const aten = pool.card('egypt-aten');
  assert.ok(aten, 'egypt-aten 存在于 800 卡池');

  const syncs = astro.computeSynchronicities(aten, data.cards, { limit: 8, crossOnly: true });
  assert.ok(syncs.length >= 4, '太阳圆盘至少找到 4 条跨文明共时连线');
  assert.ok(syncs.every(s => s.card.system !== aten.system), '跨文明连线不含同体系卡片');
  assert.ok(syncs.every(s => Array.isArray(s.reasons) && s.reasons.length > 0), '每条连线均有明确共振依据');
});

test('boot.slimRuntimeManifests：紧凑清单 ver 分桶保留 v2/v3/v4 全部版本号', async () => {
  const { slimRuntimeManifests } = await import('../js/app/boot.js');
  window.__cardArt = {
    _c: 1,
    ids: ['a', 'b', 'c', 'd'],
    noThumb: ['b'],
    ver: { '2': ['a'], '3': ['b'], '4': ['c'] },
  };
  slimRuntimeManifests();
  assert.deepEqual(window.__cardArt.a, { file: 'img/cards/a.webp', thumb: 'img/thumbs/a.webp', v: 2 });
  assert.deepEqual(window.__cardArt.b, { file: 'img/cards/b.webp', thumb: '', v: 3 });
  assert.deepEqual(window.__cardArt.c, { file: 'img/cards/c.webp', thumb: 'img/thumbs/c.webp', v: 4 });
  assert.deepEqual(window.__cardArt.d, { file: 'img/cards/d.webp', thumb: 'img/thumbs/d.webp', v: undefined });
  delete window.__cardArt;
});

test('store.stats 缓存随 collect / gainExp / resetSave 精确失效且返回独立副本', () => {
  S.resetSave(S.freshSave());
  const s0 = S.stats();
  assert.equal(s0.unique, 0);
  s0.unique = 999; // 外部修改返回副本不得污染缓存
  assert.equal(S.stats().unique, 0);

  const firstId = ctx.data.cards[0].id;
  S.collect(firstId);
  assert.equal(S.stats().unique, 1);
  S.gainExp(500);
  assert.ok(S.stats().level >= 2, 'gainExp 后 stats().level 应立即更新');
  S.resetSave(S.freshSave());
  assert.equal(S.stats().unique, 0);
});

test('Face.miniCard 直接输出无障碍标记，且 pull.showResult 切换前取消旧时间轴', async () => {
  require('../js/ui/face.js');
  const html = window.MysticaFace.miniCard(ctx.data.cards[0], { owned: true });
  assert.ok(html.includes('<span class="mini-face" aria-hidden="true">'), 'mini-face 应直接带 aria-hidden');
  assert.ok(!/button[^>]*aria-label=/.test(html), 'miniCard 按钮不应重复加 aria-label');

  const { showResult, pstate } = await import('../js/app/pull.js');
  let canceled = 0;
  pstate.ceremony = { cancel() { canceled++; }, skip() {} };
  showResult({ id: ctx.data.cards[0].id, isNew: true, dust: 0, tier: 0 });
  assert.equal(canceled, 1, '再次调用 showResult 前应取消旧 ceremony 时间轴');
  if (pstate.ceremony && pstate.ceremony.cancel) pstate.ceremony.cancel();
});

test('build-site：预载核心 JSON 数据并排除懒加载 share.js', () => {
  const buildSrc = readFileSync(new URL('../tools/build-site.mjs', import.meta.url), 'utf8');
  assert.ok(buildSrc.includes('href="data/pool.json" as="fetch"'), '应预载 data/pool.json');
  assert.ok(buildSrc.includes("js/app/share.js"), '应排除按需懒加载模块 js/app/share.js');
});

test('设置：自动跳过动画默认关闭，#setAutoSkip 切换、持久化与无存储降级安全', async () => {
  localStorage.removeItem('mystica-autoskip');
  ctx.autoSkip = false;
  const Settings = await import('../js/app/views/settings.js');
  assert.equal(Settings.isAutoSkipEnabled(), false, '默认应为关闭');

  Settings.openSettings();
  assert.match(
    els.get('dialogBody').innerHTML,
    /<span class="setting-row-title">自动跳过动画<\/span>[\s\S]*?id="setAutoSkip"[^>]*aria-pressed="false"[^>]*>关<\/button>/,
  );

  els.get('setAutoSkip').onclick();
  assert.equal(Settings.isAutoSkipEnabled(), true);
  assert.equal(localStorage.getItem('mystica-autoskip'), '1');
  assert.equal(els.get('setAutoSkip').textContent, '开');
  assert.equal(els.get('setAutoSkip').getAttribute('aria-pressed'), 'true');
  assert.equal(els.get('toast').textContent, '已开启自动跳过动画');
  assert.equal(els.get('srStatus').textContent, '已开启自动跳过动画');

  // 重新打开设置面板时保留“开”状态
  Settings.openSettings();
  assert.match(els.get('dialogBody').innerHTML, /id="setAutoSkip"[^>]*aria-pressed="true"[^>]*>开</);

  // 关闭后回写 '0'
  els.get('setAutoSkip').onclick();
  assert.equal(Settings.isAutoSkipEnabled(), false);
  assert.equal(localStorage.getItem('mystica-autoskip'), '0');
  assert.equal(els.get('setAutoSkip').textContent, '关');
  assert.equal(els.get('setAutoSkip').getAttribute('aria-pressed'), 'false');
  assert.equal(els.get('toast').textContent, '已关闭自动跳过动画');
  assert.equal(els.get('srStatus').textContent, '已关闭自动跳过动画');

  // localStorage 异常（隐私模式 / 配额满）时读写均不抛错
  const origLS = globalThis.localStorage;
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('storage disabled', 'SecurityError'); },
    });
    assert.doesNotThrow(() => {
      assert.equal(Settings.isAutoSkipEnabled(), false);
      els.get('setAutoSkip').onclick();
      assert.equal(Settings.isAutoSkipEnabled(), true);
      els.get('setAutoSkip').onclick();
      assert.equal(Settings.isAutoSkipEnabled(), false);
    });
  } finally {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: origLS,
    });
    localStorage.removeItem('mystica-autoskip');
    ctx.autoSkip = false;
  }
});

test('抽卡：开启自动跳过时同步撕包、跳过演出与定时翻牌，#resultAgain 立即连抽', async () => {
  reset();
  const Pull = await import('../js/app/pull.js');
  const stage = fakeEl('stage');
  const origQS = document.querySelector;
  const origSetTimeout = globalThis.setTimeout;
  const origTimeline = window.MysticaTimeline;
  const scheduled = [];
  let timelineCreated = 0;

  document.querySelector = sel => (sel === '.stage' ? stage : null);
  globalThis.setTimeout = (fn, ms) => {
    scheduled.push({ fn, ms });
    return scheduled.length;
  };
  window.MysticaTimeline = {
    create() {
      timelineCreated++;
      return {
        at() { return this; },
        onEnd() { return this; },
        run() {},
        cancel() {},
      };
    },
  };

  try {
    ctx.view = 'home';
    els.get('resultOverlay').hidden = true;
    els.get('tenOverlay').hidden = true;
    els.get('dialog').open = false;
    els.get('cutin').hidden = true;
    els.get('skipCeremony').hidden = false;
    els.get('flipWrap').classList.remove('is-front');
    els.get('flipWrap').classList.remove('is-revealed');
    localStorage.setItem('mystica-autoskip', '1');

    // 1. 存在未结束的 ceremony 时，showResult 会先 cancel 再立即展示
    let cancelled = false;
    Pull.pstate.ceremony = { cancel() { cancelled = true; } };
    const urCard = data.cards.find(c => c.rarity === 'UR');
    Pull.showResult({ id: urCard.id, isNew: true, dust: 10, tier: 4 });
    assert.equal(cancelled, true, '应先取消活跃的 ceremony');
    assert.equal(Pull.pstate.ceremony, null);
    assert.equal(Pull.pstate.revealing, false);
    assert.equal(timelineCreated, 0, '自动跳过不应创建 MysticaTimeline');
    assert.equal(els.get('resultOverlay').hidden, false);
    assert.equal(els.get('cutin').hidden, true, 'UR 自动跳过不播放全屏演出');
    assert.equal(els.get('skipCeremony').hidden, true);
    assert.equal(els.get('flipWrap').classList.contains('is-front'), true);
    assert.equal(els.get('flipWrap').classList.contains('is-revealed'), true);
    assert.ok(els.get('srStatus').textContent.length > 0, '仍应播报抽卡结果');

    // 2. tearAndDraw 同步完成，不走 520ms 定时器，也不给 stage 加 is-tearing
    els.get('resultOverlay').hidden = true;
    els.get('flipWrap').classList.remove('is-front');
    els.get('flipWrap').classList.remove('is-revealed');
    const pullsBefore = ctx.save.pulls;
    Pull.tearAndDraw();
    assert.equal(ctx.save.pulls, pullsBefore + 1, 'tearAndDraw 应同步落账');
    assert.equal(stage.classList.contains('is-tearing'), false);
    assert.equal(scheduled.filter(t => t.ms === 520).length, 0, '不应调度 520ms 撕包延时');
    assert.equal(els.get('resultOverlay').hidden, false);
    assert.equal(els.get('flipWrap').classList.contains('is-front'), true);
    assert.equal(els.get('flipWrap').classList.contains('is-revealed'), true);

    // 3. 点击 #resultAgain 立即进行下一抽
    els.get('resultAgain').onclick();
    assert.equal(ctx.save.pulls, pullsBefore + 2, '#resultAgain 应立即触发下一抽');
    assert.equal(els.get('resultOverlay').hidden, false);
    assert.equal(scheduled.filter(t => t.ms === 520).length, 0);
  } finally {
    document.querySelector = origQS;
    globalThis.setTimeout = origSetTimeout;
    window.MysticaTimeline = origTimeline;
    localStorage.removeItem('mystica-autoskip');
    ctx.autoSkip = false;
    els.get('resultOverlay').hidden = true;
    reset();
  }
});

test('抽卡：关闭自动跳过时保持默认 520ms 撕包与时间轴演出；弱化动效跳过 CSS 撕包延时', async () => {
  reset();
  const Pull = await import('../js/app/pull.js');
  const stage = fakeEl('stage');
  const origQS = document.querySelector;
  const origSetTimeout = globalThis.setTimeout;
  const origTimeline = window.MysticaTimeline;
  const scheduled = [];
  let timelineRuns = 0;

  document.querySelector = sel => (sel === '.stage' ? stage : null);
  globalThis.setTimeout = (fn, ms) => {
    scheduled.push({ fn, ms });
    return scheduled.length;
  };
  window.MysticaTimeline = {
    create() {
      const steps = [];
      let endFn = null;
      return {
        at(ms, fn) { steps.push({ ms, fn }); return this; },
        onEnd(fn) { endFn = fn; return this; },
        run() { timelineRuns++; },
        cancel() { endFn = null; },
        steps,
        get endFn() { return endFn; },
      };
    },
  };

  try {
    ctx.view = 'home';
    localStorage.removeItem('mystica-autoskip');
    ctx.autoSkip = false;
    document.body.classList.remove('reduce-motion');
    els.get('resultOverlay').hidden = true;
    els.get('tenOverlay').hidden = true;
    els.get('dialog').open = false;

    // 1. 默认状态（未开自动跳过、未开弱化动效）：调度 520ms CSS 撕包定时器和翻牌时间轴
    const pullsBefore = ctx.save.pulls;
    Pull.tearAndDraw();
    assert.equal(ctx.save.pulls, pullsBefore, '默认模式不应在 520ms 前同步落账');
    assert.equal(stage.classList.contains('is-tearing'), true);
    const tearJob = scheduled.find(t => t.ms === 520);
    assert.ok(tearJob, '默认模式应调度 520ms 撕包定时器');
    tearJob.fn();
    assert.equal(stage.classList.contains('is-tearing'), false);
    assert.equal(ctx.save.pulls, pullsBefore + 1);
    assert.equal(timelineRuns, 1, '默认模式应运行 MysticaTimeline');

    // 2. 开启 body.reduce-motion（未开自动跳过）：CSS 兜底路径直接跳过 520ms 延时
    els.get('resultOverlay').hidden = true;
    Pull.pstate.revealing = false;
    Pull.pstate.ceremony = null;
    scheduled.length = 0;
    document.body.classList.add('reduce-motion');
    Pull.tearAndDraw();
    assert.equal(ctx.save.pulls, pullsBefore + 2, 'reduce-motion 下 CSS 撕包应同步落账');
    assert.equal(stage.classList.contains('is-tearing'), false);
    assert.equal(scheduled.filter(t => t.ms === 520).length, 0, 'reduce-motion 下不应调度 520ms 定时器');
  } finally {
    document.body.classList.remove('reduce-motion');
    document.querySelector = origQS;
    globalThis.setTimeout = origSetTimeout;
    window.MysticaTimeline = origTimeline;
    els.get('resultOverlay').hidden = true;
    Pull.pstate.revealing = false;
    Pull.pstate.ceremony = null;
    reset();
  }
});

test('history: 存档校验过滤无效条目并截断至最近 1,000 条，导出导入完整保留', () => {
  reset();
  const id0 = data.cards[0].id;
  const id1 = data.cards[1].id;
  const bigHistory = [];
  for (let i = 0; i < 1025; i++) {
    bigHistory.push({
      ts: 1700000000000 + i * 1000,
      id: i % 2 === 0 ? id0 : id1,
      kind: i % 5 === 0 ? 'set:set-runes' : 'base',
      tier: pool.tierIndex(i % 2 === 0 ? id0 : id1),
      isNew: i === 0,
      dust: i === 0 ? 10 : 1,
      pityHit: i === 5,
      pity: { sr: (i % 10) + 1, ssr: (i % 50) + 1, ur: (i % 50) + 1 },
    });
  }
  bigHistory.push(null, { id: 'ghost-card', ts: 123 }, { id: id0, ts: -5, kind: '', tier: 99, dust: -3, pity: { sr: -1, ssr: 4.8, ur: 'x' } });

  const out = S.migrate({ v: 2, stardust: 300, cards: { [id0]: 2 }, history: bigHistory });
  assert.equal(out.v, 2);
  assert.equal(out.history.length, S.MAX_HISTORY, '最多保留 1,000 条');
  // 最后一条是被修补过的 id0，倒数第二条是原始第 1024 条（索引 1024）
  const last = out.history[out.history.length - 1];
  assert.equal(last.id, id0);
  assert.equal(last.ts, 0);
  assert.equal(last.kind, 'base');
  assert.equal(last.tier, pool.tierIndex(id0));
  assert.equal(last.dust, 0);
  assert.deepEqual(last.pity, { sr: 0, ssr: 4, ur: 0 });
  assert.equal(out.history[0].ts, 1700000000000 + 26 * 1000, '最旧的条目自动丢弃');

  // 导出导入往返保留 history
  S.importSave(JSON.stringify(out));
  assert.equal(ctx.save.history.length, S.MAX_HISTORY);
  assert.equal(ctx.save.history[0].ts, out.history[0].ts);
  localStorage.removeItem('mystica-save-1');
  reset();
});

test('抽卡统计：sanitizeSave 安全修复残缺与越界 analytics 数据，并将高稀有记录截断为最新 24 条', () => {
  const ssrCard = data.cards.find(c => c.rarity === 'SSR');
  const urCard = data.cards.find(c => c.rarity === 'UR');
  assert.ok(ssrCard && urCard);

  // 1. 缺失 analytics 的旧存档：保留原 pulls，analytics 回落默认值
  const legacy = S.migrate({ v: 1, pulls: 120, stardust: 300 });
  assert.equal(legacy.pulls, 120);
  assert.deepEqual(legacy.analytics, {
    trackedPulls: 0,
    stardustSpent: 0,
    tierCounts: [0, 0, 0, 0, 0],
    pitySums: { sr: 0, ssr: 0, ur: 0 },
    pityHits: { sr: 0, ssr: 0, ur: 0 },
    recentHighPity: [],
  });

  // 2. 畸形字段 + 超过 24 条高稀有记录：过滤非法条目并保留最新 24 条
  const manyHits = [];
  for (let i = 1; i <= 30; i++) {
    manyHits.push({ id: i % 2 === 0 ? urCard.id : ssrCard.id, tier: i % 2 === 0 ? 'UR' : 'SSR', pity: i });
  }
  const malformed = {
    v: 1,
    pulls: 50,
    analytics: {
      trackedPulls: -10,
      stardustSpent: 'bad',
      tierCounts: [10, -2, 'x', 3.9, 1, 999],
      pitySums: { sr: -5, ssr: 42.7, ur: NaN },
      pityHits: { sr: 'bad', ssr: 2, ur: -1 },
      recentHighPity: [
        null,
        { id: 'ghost-card', tier: 'UR', pity: 10 },
        { id: ssrCard.id, tier: 'SR', pity: 8 },
        { id: ssrCard.id, tier: 'SSR', pity: 0 },
        ...manyHits,
      ],
    },
  };
  const cleaned = S.migrate(malformed);
  assert.deepEqual(cleaned.analytics.tierCounts, [10, 0, 0, 3, 1]);
  assert.equal(cleaned.analytics.trackedPulls, 14, 'trackedPulls 至少不小于各档计数之和');
  assert.equal(cleaned.analytics.stardustSpent, 0);
  assert.deepEqual(cleaned.analytics.pitySums, { sr: 0, ssr: 42, ur: 0 });
  assert.deepEqual(cleaned.analytics.pityHits, { sr: 0, ssr: 2, ur: 0 });
  assert.equal(cleaned.analytics.recentHighPity.length, S.HIGH_PITY_LIMIT);
  assert.equal(cleaned.analytics.recentHighPity[0].pity, 7, '超出 24 条时淘汰最旧记录');
  assert.equal(cleaned.analytics.recentHighPity.at(-1).pity, 30, '保留最新记录');
  assert.ok(JSON.stringify(cleaned.analytics).length < 2048, 'analytics 序列化体积必须小于 2 KB');
});

test('抽卡统计：免费单抽不计消耗、付费十连与成套包计入消耗，并原子持久化与 24 条上限封顶', async () => {
  reset();
  window.MysticaTimeline = require('../js/ui/timeline.js');
  const { drawAndShow, tenPull, applyDraw } = await import('../js/app/pull.js');

  ctx.save.stardust = 1000;
  S.persist();

  // 免费单抽：stardustSpent +0，trackedPulls +1
  assert.equal(drawAndShow('base', 0), true);
  assert.equal(ctx.save.analytics.trackedPulls, 1);
  assert.equal(ctx.save.analytics.stardustSpent, 0);

  // 付费十连：stardustSpent +100，trackedPulls +10
  assert.equal(tenPull(Econ.TEN_PULL_COST), true);
  assert.equal(ctx.save.analytics.trackedPulls, 11);
  assert.equal(ctx.save.analytics.stardustSpent, Econ.TEN_PULL_COST);

  // 付费成套单抽：stardustSpent +60，trackedPulls +1
  const set = pool.sets.find(s => s.ids.length >= 4);
  assert.equal(drawAndShow('set:' + set.id, 60), true);
  assert.equal(ctx.save.analytics.trackedPulls, 12);
  assert.equal(ctx.save.analytics.stardustSpent, Econ.TEN_PULL_COST + 60);

  // 重载存档后 analytics 完整持久化
  const reloaded = S.initSave();
  assert.equal(reloaded.analytics.trackedPulls, 12);
  assert.equal(reloaded.analytics.stardustSpent, Econ.TEN_PULL_COST + 60);
  const sumTiers = reloaded.analytics.tierCounts.reduce((a, b) => a + b, 0);
  assert.equal(sumTiers, 12);

  // 连续批量抽卡直到高稀有记录超过 24 条，验证环形缓冲封顶与体积约束
  S.batch(() => {
    for (let i = 0; i < 40; i++) applyDraw('base', 20, 0);
    S.persist();
  });
  assert.equal(ctx.save.analytics.recentHighPity.length, 24);
  assert.ok(ctx.save.analytics.pityHits.ssr > 0 && ctx.save.analytics.pityHits.ur > 0);
  assert.ok(JSON.stringify(ctx.save.analytics).length < 2048, '大量抽卡后 analytics 体积仍小于 2 KB');

  localStorage.removeItem('mystica-save-1');
  reset();
});

test('history: applyDraw 记录单抽、十连与成套包，并支持筛选、分页与 CSV/JSON 导出', async () => {
  reset();
  const P = await import('../js/app/pull.js');
  const H = await import('../js/app/views/history.js');

  P.applyDraw('base', 1);
  P.applyDraw('base', 10);
  P.applyDraw('set:set-runes', 1);

  assert.equal(ctx.save.history.length, 12);
  assert.equal(ctx.save.history[0].kind, 'base');
  assert.equal(ctx.save.history[11].kind, 'set:set-runes');
  for (const h of ctx.save.history) {
    assert.ok(h.ts > 0);
    assert.ok(pool.cards.has(h.id));
    assert.ok(h.pity && h.pity.sr >= 1 && h.pity.ssr >= 1 && h.pity.ur >= 1);
  }

  // 筛选：倒序（最新在前）+ 来源筛选
  const allDesc = H.filterHistory(ctx.save.history, { source: 'all', rarity: 'all' }, pool);
  assert.equal(allDesc.length, 12);
  assert.equal(allDesc[0].kind, 'set:set-runes');

  const runesOnly = H.filterHistory(ctx.save.history, { source: 'set:set-runes', rarity: 'all' }, pool);
  assert.equal(runesOnly.length, 1);

  // 分页：每页 10 条
  const page0 = H.paginateHistory(allDesc, 0, 10);
  assert.equal(page0.items.length, 10);
  assert.equal(page0.totalPages, 2);
  const page1 = H.paginateHistory(allDesc, 1, 10);
  assert.equal(page1.items.length, 2);

  // CSV 导出含 UTF-8 BOM、表头和完整行
  const csv = H.formatHistoryCsv(runesOnly, pool);
  assert.ok(csv.startsWith('\uFEFF时间,符号卡,稀有度,来源,状态,星辰,SR保底,SSR保底,UR保底'));
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[1].includes(pool.set('set-runes').name));

  // JSON 导出合法且字段完整
  const parsed = JSON.parse(H.formatHistoryJson(runesOnly, pool));
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].kind, 'set:set-runes');
  assert.equal(parsed[0].source, pool.set('set-runes').name);
  assert.ok(typeof parsed[0].pity.sr === 'number');
  reset();
});

test('进度页抽卡统计：渲染五档概率对比、平均保底、旧档提示与可点击保底胶囊', async () => {
  reset();
  const { renderArchive, pityPillTone, formatAvgPity } = await import('../js/app/views/archive.js');

  // 辅助函数：平均保底与色阶分档
  assert.equal(formatAvgPity(0, 0), '—');
  assert.equal(formatAvgPity(194, 10), '19.4 抽');
  assert.equal(pityPillTone('UR', 24), 'early');
  assert.equal(pityPillTone('UR', 62), 'mid');
  assert.equal(pityPillTone('UR', 76), 'late');
  assert.equal(pityPillTone('SSR', 18), 'early');
  assert.equal(pityPillTone('SSR', 31), 'mid');
  assert.equal(pityPillTone('SSR', 44), 'late');

  // 1. 旧档场景：pulls=100 但 trackedPulls=20，显示提示且实测概率按 trackedPulls=20 计算
  const ssrCard = data.cards.find(c => c.rarity === 'SSR');
  const urCard = data.cards.find(c => c.rarity === 'UR');
  ctx.save.pulls = 100;
  ctx.save.pity = { sr: 4, ssr: 22, ur: 41, urSeen: true };
  ctx.save.analytics = {
    trackedPulls: 20,
    stardustSpent: 200,
    tierCounts: [10, 6, 2, 1, 1],
    pitySums: { sr: 12, ssr: 18, ur: 76 },
    pityHits: { sr: 2, ssr: 1, ur: 1 },
    recentHighPity: [
      { id: ssrCard.id, tier: 'SSR', pity: 18 },
      { id: urCard.id, tier: 'UR', pity: 76 },
    ],
  };
  ctx.rev++;
  renderArchive();

  const html = els.get('pullAnalytics').innerHTML;
  assert.match(html, /100 抽/, '显示历史总抽数');
  assert.match(html, /200 星辰/, '显示累计消耗');
  assert.match(html, /SR 4\/10 · SSR 22\/50 · UR 41\/80/, '显示当前保底进度');
  assert.match(html, /历史累计 100 抽/, '旧档显示统计起点提示');
  assert.match(html, /50\.0%/, 'N 档实测概率按 trackedPulls=20 计算为 50.0%，不被 pulls=100 稀释');
  assert.match(html, /76\.0 抽/, '显示 UR 平均保底');
  assert.match(html, /18\.0 抽/, '显示 SSR 平均保底');
  assert.match(html, /6\.0 抽/, '显示 SR 平均保底');
  assert.match(html, /pity-hit-pill is-early/, '低保底 SSR 胶囊使用绿色');
  assert.match(html, /pity-hit-pill is-late/, '近保底 UR 胶囊使用红色');

  // 2. 点击保底胶囊打开对应卡牌详情弹窗
  const dlg = els.get('dialog');
  dlg.open = false;
  els.get('pullAnalytics').dispatchEvent({
    type: 'click',
    target: { closest: sel => (sel === '[data-card]' ? { dataset: { card: urCard.id } } : null) },
  });
  assert.equal(dlg.open, true, '点击保底胶囊应打开卡牌详情弹窗');
  assert.equal(location.hash, '#card/' + urCard.id);
  dlg.close();
  reset();
});

test('openPackDetails 与 openHelp：实时概率、三标签结构与套包过滤', async () => {
  reset();
  // 升到高等级以验证非 Lv1 动态概率
  S.gainExp(5000);
  const lv = S.levelState().level;
  assert.ok(lv > 1, '经验提升后等级应大于 1');
  const liveOdds = Econ.levelOdds(lv);

  const { openPackDetails, renderPackDetailsMarkup } = await import('../js/app/pack-details.js');
  const { openHelp } = await import('../js/app/views/settings.js');

  const rep = openPackDetails('base');
  assert.equal(rep.level, lv);
  const dlg = document.getElementById('dialog');
  assert.equal(dlg.open, true);
  assert.match(document.getElementById('dialogTitle').textContent, /基础卡池/);
  const bodyHtml = document.getElementById('dialogBody').innerHTML;
  assert.ok(bodyHtml.includes('role="tablist"'));
  assert.ok(bodyHtml.includes('当前概率'));
  assert.ok(bodyHtml.includes('卡池列表'));
  assert.ok(bodyHtml.includes('规则与保底'));
  assert.ok(bodyHtml.includes(`Lv.${lv} 实时概率`));
  assert.ok(bodyHtml.includes(`${liveOdds[4].toFixed(2)}%`), 'UR 实时概率与 levelOdds 对齐');
  assert.ok(bodyHtml.includes(`${liveOdds[3].toFixed(2)}%`), 'SSR 实时概率与 levelOdds 对齐');

  // 市场成套包：不含缺席档位，完整渲染卡池列表含全部卡牌
  const setRep = openPackDetails('set:set-metals');
  const fullHtml = renderPackDetailsMarkup(setRep, 'pool', false);
  const metals = pool.set('set-metals');
  for (const id of metals.ids) {
    assert.ok(fullHtml.includes(`data-pool-card="${id}"`), `卡池列表包含 ${id}`);
  }
  assert.ok(!fullHtml.includes('tier-N'), '七金属成套包省略缺席的 N 档');

  // 页脚说明弹窗显示当前等级实时概率而非写死 Lv1
  openHelp();
  const helpHtml = document.getElementById('dialogBody').innerHTML;
  assert.ok(helpHtml.includes(`Lv.${lv}：`), '说明弹窗显示当前等级');
  assert.ok(helpHtml.includes(`UR ${liveOdds[4].toFixed(2)}%`), '说明弹窗显示实时 UR 概率');
  assert.ok(helpHtml.includes('id="helpOpenDetails"'), '说明弹窗提供跳转概率与卡池详情按钮');
  dlg.close();
});

test('MysticaMotion.prefersReducedMotion：同时检测系统偏好与 body.reduce-motion 开关', () => {
  const Motion = window.MysticaMotion;
  assert.equal(Motion.QUERY, '(prefers-reduced-motion: reduce)');

  const makeDoc = (bodyClasses = [], docElClasses = [], dataset = {}) => ({
    body: { classList: { contains: k => bodyClasses.includes(k) } },
    documentElement: { classList: { contains: k => docElClasses.includes(k) }, dataset },
  });

  // 均未开启时返回 false
  assert.equal(Motion.prefersReducedMotion({
    root: { matchMedia: () => ({ matches: false }) },
    document: makeDoc(),
  }), false);

  // 仅系统 prefers-reduced-motion 开启
  assert.equal(Motion.prefersReducedMotion({
    root: { matchMedia: q => ({ matches: q === Motion.QUERY }) },
    document: makeDoc(),
  }), true);

  // 仅 body.reduce-motion 开启
  assert.equal(Motion.prefersReducedMotion({
    root: { matchMedia: () => ({ matches: false }) },
    document: makeDoc(['reduce-motion']),
  }), true);

  // 仅 documentElement.reduce-motion 或 dataset.reduceMotion 开启
  assert.equal(Motion.prefersReducedMotion({
    root: { matchMedia: () => ({ matches: false }) },
    document: makeDoc([], ['reduce-motion']),
  }), true);
  assert.equal(Motion.prefersReducedMotion({
    root: { matchMedia: () => ({ matches: false }) },
    document: makeDoc([], [], { reduceMotion: 'true' }),
  }), true);

  // 传入 mql 时优先读取 mql.matches
  assert.equal(Motion.prefersReducedMotion({
    mql: { matches: true },
    document: makeDoc(),
  }), true);
  assert.equal(Motion.prefersReducedMotion({
    mql: { matches: false },
    document: makeDoc(['reduce-motion']),
  }), true);

  // 异常或缺失宿主环境时不抛错
  assert.equal(Motion.prefersReducedMotion({
    root: { matchMedia() { throw new Error('blocked'); } },
    document: null,
  }), false);
});

test('pull.showResult：开启 body.reduce-motion 时跳过 SSR/UR 大演出', async () => {
  window.MysticaTimeline = require('../js/ui/timeline.js');
  const { showResult, pstate } = await import('../js/app/pull.js');
  const urCard = data.cards.find(c => c.rarity === 'UR');
  assert.ok(urCard, '卡池应包含 UR 卡');

  const prevMatchMedia = window.matchMedia;
  window.matchMedia = () => ({ matches: false });
  try {
    // 关闭 reduce-motion 时，UR 应进入大演出（revealing=true，overlay 延迟显示）
    document.body.classList.remove('reduce-motion');
    showResult({ id: urCard.id, isNew: true, dust: 0, synth: false });
    assert.equal(pstate.revealing, true, '正常动效下 UR 应触发大演出');
    assert.equal(document.getElementById('resultOverlay').hidden, true);
    if (pstate.ceremony) pstate.ceremony.cancel();

    // 仅开启 body.reduce-motion（系统 matchMedia=false）时，UR 应直接展示结果跳过大演出
    document.body.classList.add('reduce-motion');
    showResult({ id: urCard.id, isNew: true, dust: 0, synth: false });
    assert.equal(pstate.revealing, false, 'body.reduce-motion 开启时 UR 应跳过大演出');
    assert.equal(document.getElementById('resultOverlay').hidden, false);
    if (pstate.ceremony) pstate.ceremony.cancel();
  } finally {
    document.body.classList.remove('reduce-motion');
    window.matchMedia = prevMatchMedia;
  }
});

test('pull.showResult：将操作栏与概率文案移至 .result-footer（.card 外），并保留 cardMarkup extra 给图鉴弹窗', async () => {
  window.MysticaTimeline = require('../js/ui/timeline.js');
  const { showResult, pstate } = await import('../js/app/pull.js');
  const { cardMarkup } = await import('../js/app/card.js');
  const rCard = data.cards.find(c => c.rarity === 'R');
  assert.ok(rCard, '卡池应包含 R 卡');

  showResult({ id: rCard.id, isNew: true, dust: 0, synth: false });
  if (pstate.ceremony) pstate.ceremony.cancel();

  const html = document.getElementById('resultBody').innerHTML;
  assert.match(html, /class="result-stage"/, '应渲染独立的 .result-stage 滚动卡台');
  assert.match(html, /class="result-footer"/, '应渲染独立的 .result-footer 底部操作栏');

  const stageEnd = html.indexOf('</article>');
  const footerStart = html.indexOf('class="result-footer"');
  const actionsStart = html.indexOf('class="result-actions"');
  const reportStart = html.indexOf('class="result-report"');
  assert.ok(stageEnd > 0 && footerStart > stageEnd, '.result-footer 应位于 </article>（.card）之外');
  assert.ok(actionsStart > footerStart, '.result-actions 应位于 .result-footer 内');
  assert.ok(reportStart > actionsStart, '.result-report 应位于 .result-actions 之后');
  assert.match(html, /data-fav=/, '应保留收藏按钮');
  assert.match(html, /data-share=/, '应保留存图按钮');
  assert.match(html, /id="resultAgain"/, '应保留下一包按钮');

  // cardMarkup 仍保留 extra 注入能力，供 #dialog 典藏检视器使用
  const dialogCardHtml = cardMarkup(rCard.id, '<div class="result-actions insp-actions"></div>');
  assert.ok(dialogCardHtml.indexOf('insp-actions') < dialogCardHtml.indexOf('</article>'), 'cardMarkup 应继续在 .card 内注入 extra');
});

test('catalog：VOLUMES / volumeSetOf / cardCode / filterAndSortCards 单元测试', async () => {
  const { VOLUMES, volumeSetOf, RARITY_RANK, SEQ_SETS, cardCode, filterAndSortCards } = await import('../js/app/catalog.js');

  // VOLUMES 与 volumeSetOf
  assert.equal(VOLUMES.length, 8);
  assert.equal(volumeSetOf(''), null);
  assert.equal(volumeSetOf('nonexistent'), null);
  assert.ok(volumeSetOf('cn').has('set-hexagrams'));
  assert.ok(volumeSetOf('cn').has('set-taoist'));
  assert.ok(volumeSetOf('eu').has('set-tarot'));
  assert.equal(RARITY_RANK.UR > RARITY_RANK.N, true);
  assert.ok(SEQ_SETS.has('set-hexagrams') && SEQ_SETS.has('set-tarot'));

  // cardCode：序列体系用体系序号，非序列体系用套装位置，缺卡/缺池不抛错
  const hexCard = data.cards.find(c => c.set === 'set-hexagrams' && /^\d+$/.test(String(c.number)));
  assert.ok(hexCard);
  assert.equal(cardCode(hexCard, pool), `HE-${String(hexCard.number).padStart(3, '0')}`);

  const alchSet = pool.set('set-alchemy');
  const thirdAlch = pool.card(alchSet.ids[2]);
  assert.equal(cardCode(thirdAlch, pool), 'AL-003');
  assert.equal(cardCode(null, pool), 'MY-001');
  assert.equal(cardCode({ id: 'x', set: '', number: '—' }, null), 'MY-001');

  // filterAndSortCards：全维度筛选与排序（含稳定性）
  const sample = [
    { id: 'c1', set: 'set-hexagrams', system: '易经六十四卦', element: '火', rarity: 'R', name_cn: '离卦', name_orig: 'Li', meaning: '光明', source: '周易' },
    { id: 'c2', set: 'set-tarot', system: '塔罗大阿卡纳', element: '火', rarity: 'UR', name_cn: '太阳', name_orig: 'Sun', meaning: '照耀', source: '韦特' },
    { id: 'c3', set: 'set-hexagrams', system: '易经六十四卦', element: '水', rarity: 'SR', name_cn: '坎卦', name_orig: 'Kan', meaning: '深水', source: '周易' },
    { id: 'c4', set: 'set-tarot', system: '塔罗大阿卡纳', element: '土', rarity: 'R', name_cn: '隐者', name_orig: 'Hermit', meaning: '独行', source: '韦特' },
  ];
  const ownedCards = { c1: 3, c2: 1, c4: 3 };
  const favIds = ['c2', 'c3'];
  const scoreMap = { c1: 5, c2: 9, c3: 2, c4: 7 };
  const scoreOf = c => ({ total: scoreMap[c.id] || 0 });

  assert.deepEqual(filterAndSortCards(sample, { volume: 'cn' }).map(c => c.id), ['c1', 'c3']);
  assert.deepEqual(filterAndSortCards(sample, { favOnly: true, favIds }).map(c => c.id), ['c2', 'c3']);
  assert.deepEqual(filterAndSortCards(sample, { owned: 'owned', ownedCards }).map(c => c.id), ['c1', 'c2', 'c4']);
  assert.deepEqual(filterAndSortCards(sample, { owned: 'unowned', ownedCards }).map(c => c.id), ['c3']);
  assert.deepEqual(filterAndSortCards(sample, { system: '塔罗大阿卡纳' }).map(c => c.id), ['c2', 'c4']);
  assert.deepEqual(filterAndSortCards(sample, { element: '火' }).map(c => c.id), ['c1', 'c2']);
  assert.deepEqual(filterAndSortCards(sample, { tier: 'R' }).map(c => c.id), ['c1', 'c4']);
  assert.deepEqual(filterAndSortCards(sample, { query: '  sun ' }).map(c => c.id), ['c2']);

  // 排序模式
  assert.deepEqual(filterAndSortCards(sample, { sort: 'rarity-desc' }).map(c => c.id), ['c2', 'c3', 'c1', 'c4']);
  assert.deepEqual(filterAndSortCards(sample, { sort: 'rarity-asc' }).map(c => c.id), ['c1', 'c4', 'c3', 'c2']);
  assert.deepEqual(filterAndSortCards(sample, { sort: 'count-desc', ownedCards }).map(c => c.id), ['c1', 'c4', 'c2', 'c3']);
  assert.deepEqual(filterAndSortCards(sample, { sort: 'unowned-first', ownedCards }).map(c => c.id), ['c3', 'c1', 'c2', 'c4']);
  assert.deepEqual(filterAndSortCards(sample, { sort: 'score-desc', scoreOf }).map(c => c.id), ['c2', 'c4', 'c1', 'c3']);
  assert.deepEqual(filterAndSortCards(sample, { sort: 'queue', scoreOf }).map(c => c.id), ['c3', 'c1', 'c4', 'c2']);
});

test('设置与快捷键：单键快捷键开关持久化、存储异常内存回退，停用时拦截 1/0/? 而保留 Space/Esc', async () => {
  reset();
  const Settings = await import('../js/app/views/settings.js');
  const { bindEvents } = await import('../js/app/wire.js');

  assert.equal(Settings.SHORTCUTS_KEY, 'mystica-shortcuts-enabled');

  // 默认开启
  localStorage.removeItem(Settings.SHORTCUTS_KEY);
  assert.equal(Settings.isSingleKeyShortcutsEnabled(), true);

  Settings.openSettings();
  const bodyHtml = els.get('dialogBody').innerHTML;
  assert.match(bodyHtml, /class="setting-row"/);
  assert.match(bodyHtml, /class="setting-row-text"/);
  assert.doesNotMatch(bodyHtml, /class="set-row"/);
  assert.match(bodyHtml, /id="setShortcuts"[^>]*aria-pressed="true"[^>]*>开</);

  // 点击关闭并持久化到 localStorage
  els.get('setShortcuts').onclick();
  assert.equal(Settings.isSingleKeyShortcutsEnabled(), false);
  assert.equal(localStorage.getItem(Settings.SHORTCUTS_KEY), '0');
  assert.equal(els.get('setShortcuts').textContent, '关');
  assert.equal(els.get('setShortcuts').getAttribute('aria-pressed'), 'false');

  // 快捷键说明弹窗包含同步开关与停用提示，且可直接切换
  Settings.openShortcuts();
  const scHtml = els.get('dialogBody').innerHTML;
  assert.match(scHtml, /id="shortcutsToggle"[^>]*aria-pressed="false"[^>]*>关</);
  assert.match(scHtml, /单键快捷键（1 \/ 0 \/ D \/ H \/ \?）已停用/);
  els.get('shortcutsToggle').onclick();
  assert.equal(Settings.isSingleKeyShortcutsEnabled(), true);
  assert.equal(localStorage.getItem(Settings.SHORTCUTS_KEY), '1');
  assert.equal(els.get('shortcutsToggle').getAttribute('aria-pressed'), 'true');
  // 再次从快捷键弹窗关闭
  els.get('shortcutsToggle').onclick();
  assert.equal(Settings.isSingleKeyShortcutsEnabled(), false);
  assert.equal(localStorage.getItem(Settings.SHORTCUTS_KEY), '0');
  els.get('dialog').close();

  // 存储抛错时（无痕模式 / ?nostore）安全回退到模块内存
  const origStorage = globalThis.localStorage;
  try {
    globalThis.localStorage = {
      getItem() { throw new Error('SecurityError'); },
      setItem() { throw new Error('QuotaExceededError'); },
      removeItem() { throw new Error('SecurityError'); },
    };
    assert.equal(Settings.setSingleKeyShortcutsEnabled(true), true);
    assert.equal(Settings.isSingleKeyShortcutsEnabled(), true);
    assert.equal(Settings.setSingleKeyShortcutsEnabled(false), false);
    assert.equal(Settings.isSingleKeyShortcutsEnabled(), false);
  } finally {
    globalThis.localStorage = origStorage;
    Settings.setSingleKeyShortcutsEnabled(false);
  }

  // 挂载键盘监听，验证停用时 1/0/? 被拦截，Space/Esc 仍有效
  const docListeners = new Map();
  const origDocAdd = document.addEventListener;
  const origActive = document.activeElement;
  const origQuerySel = document.querySelector;
  document.querySelector = () => null;
  document.addEventListener = (ev, fn) => {
    if (!docListeners.has(ev)) docListeners.set(ev, []);
    docListeners.get(ev).push(fn);
  };
  const dispatchKey = ev => {
    let prevented = false;
    const event = { preventDefault() { prevented = true; }, ...ev };
    for (const fn of docListeners.get('keydown') || []) fn(event);
    return prevented;
  };
  try {
    bindEvents();
    ctx.view = 'home';
    els.get('resultOverlay').hidden = true;
    els.get('tenOverlay').hidden = true;
    els.get('dialog').open = false;
    document.activeElement = document.body;

    // 停用状态下按 ? / 1 / 0 均不触发，非字符键 Space 在非交互元素上仍有效
    assert.equal(dispatchKey({ key: '?', shiftKey: true, target: document.body }), false);
    assert.equal(els.get('dialog').open, false, '停用单键快捷键时按 ? 不打开快捷键弹窗');
    assert.equal(dispatchKey({ key: '1', target: document.body }), false, '停用单键快捷键时按 1 不抽卡');
    assert.equal(dispatchKey({ key: '0', target: document.body }), false, '停用单键快捷键时按 0 不十连');
    assert.equal(dispatchKey({ key: ' ', code: 'Space', target: document.body }), true, '停用单键快捷键时非字符键 Space 仍保持有效');
    els.get('resultOverlay').hidden = true;

    // 重新开启单键快捷键
    Settings.setSingleKeyShortcutsEnabled(true);
    assert.equal(localStorage.getItem(Settings.SHORTCUTS_KEY), '1');

    // 输入态（input / textarea / select / contenteditable）下始终拦截单键快捷键
    for (const typingEl of [
      { tagName: 'INPUT' },
      { tagName: 'TEXTAREA' },
      { tagName: 'SELECT' },
      { tagName: 'DIV', isContentEditable: true },
    ]) {
      document.activeElement = typingEl;
      assert.equal(dispatchKey({ key: '?', shiftKey: true, target: typingEl }), false);
      assert.equal(dispatchKey({ key: '1', target: document.body }), false, 'activeElement 在输入控件内时拦截 1');
      assert.equal(els.get('dialog').open, false);
    }

    // 非输入态下按 ? 打开快捷键弹窗，按 Escape 关闭
    document.activeElement = document.body;
    assert.equal(dispatchKey({ key: '?', shiftKey: true, target: document.body }), true);
    await new Promise(r => setTimeout(r, 0));
    assert.equal(els.get('dialog').open, true);

    // 弹窗打开时按 1/0 始终被拦截
    assert.equal(dispatchKey({ key: '1', target: document.body }), false);
    assert.equal(dispatchKey({ key: '0', target: document.body }), false);

    // Escape 关闭弹窗（不受单键开关限制）
    Settings.setSingleKeyShortcutsEnabled(false);
    assert.equal(dispatchKey({ key: 'Escape', target: document.body }), true);
    assert.equal(els.get('dialog').open, false);
  } finally {
    document.addEventListener = origDocAdd;
    document.activeElement = origActive;
    document.querySelector = origQuerySel;
    localStorage.removeItem(Settings.SHORTCUTS_KEY);
    Settings.setSingleKeyShortcutsEnabled(true);
    reset();
  }
});

test('卡片弹窗：原地更新保留焦点不落回 body，边界禁用回退并在关闭时还回触发元素', () => {
  reset();
  const origActive = document.activeElement;
  const origQuerySel = document.querySelector;
  const makeFocusable = (el, visible = true) => {
    el.hidden = !visible;
    el.disabled = false;
    el.isConnected = true;
    el.focus = () => { document.activeElement = el; };
    return el;
  };
  try {
    const dlg = makeFocusable(els.get('dialog'));
    const closeBtn = makeFocusable(els.get('dialogClose'));
    const prevBtn = makeFocusable(els.get('cardPrev'));
    const nextBtn = makeFocusable(els.get('cardNext'));
    const favBtn = makeFocusable(els.get('cardFav'));
    const triggerBtn = makeFocusable(fakeEl('triggerCardBtn'));
    document.querySelector = () => null;

    const list = data.cards.slice(0, 3).map(c => c.id);

    // 1. 从触发按钮打开首张卡：焦点移入 #dialogClose
    document.activeElement = triggerBtn;
    assert.equal(openCard(list[0], { list }), true);
    assert.equal(dlg.open, true);
    assert.equal(document.activeElement, closeBtn);

    // 2. 聚焦 #cardNext 后原地切到第 2 张：焦点保留在 #cardNext
    nextBtn.focus();
    assert.equal(openCard(list[1], { inPlace: true, history: 'replace', list }), true);
    assert.equal(document.activeElement, nextBtn, '原地切换后焦点应留在 #cardNext');

    // 3. 继续用 #cardNext 切到末张：#cardNext 被禁用，焦点平稳回退到 #cardPrev（而非 body）
    nextBtn.focus();
    assert.equal(openCard(list[2], { inPlace: true, history: 'replace', list }), true);
    assert.equal(nextBtn.disabled, true);
    assert.equal(document.activeElement, prevBtn, '末张 #cardNext 禁用时应回退到 #cardPrev');

    // 4. 聚焦 #cardPrev 切回首张：#cardPrev 被禁用，焦点平稳回退到 #cardNext
    prevBtn.focus();
    assert.equal(openCard(list[0], { inPlace: true, history: 'replace', list }), true);
    assert.equal(prevBtn.disabled, true);
    assert.equal(document.activeElement, nextBtn, '首张 #cardPrev 禁用时应回退到 #cardNext');

    // 5. 聚焦 #cardFav 并触发收藏原地重绘：焦点保留在 #cardFav
    favBtn.focus();
    assert.equal(openCard(list[0], { inPlace: true, history: 'none', list }), true);
    assert.equal(document.activeElement, favBtn, '收藏原地重绘后焦点应保留在 #cardFav');

    // 6. 聚焦 [data-rel] 关联卡按钮并原地切换：回退到 #dialogClose
    const relBtn = makeFocusable(fakeEl(''));
    relBtn.setAttribute('data-rel', list[1]);
    relBtn.focus();
    assert.equal(openCard(list[1], { list }), true);
    assert.equal(document.activeElement, closeBtn, '关联卡按钮消失后应回退到 #dialogClose');

    // 7. 聚焦 #dialogClose 时原地切换：不抢走关闭按钮焦点
    closeBtn.focus();
    assert.equal(openCard(list[2], { inPlace: true, history: 'replace', list }), true);
    assert.equal(document.activeElement, closeBtn);

    // 8. 关闭弹窗：焦点还回原触发元素
    dlg.close();
    assert.equal(document.activeElement, triggerBtn, '关闭弹窗后焦点应还回触发元素');
  } finally {
    document.activeElement = origActive;
    document.querySelector = origQuerySel;
    reset();
  }
});

test('计数一致性：说明、进度与市场共享规范的 6 档里程碑与 21 套体系计数', async () => {
  reset();
  const { MILESTONES } = await import('../js/app/features.js');
  const { COLLECTION_MILESTONES, PACK_SET_MIN_CARDS } = await import('../js/app/progression.js');
  const Settings = await import('../js/app/views/settings.js');
  const Archive = await import('../js/app/views/archive.js');
  const Market = await import('../js/app/views/market.js');

  assert.equal(COLLECTION_MILESTONES, MILESTONES);
  assert.equal(COLLECTION_MILESTONES.length, 6);
  assert.equal(PACK_SET_MIN_CARDS, 4);
  assert.equal(pool.sets.length, 21);

  // 设置弹窗使用专用 .setting-row 而非档案室 .set-row（音效 / 弱化动效 / 自动跳过动画 / 单键快捷键共 4 项）
  Settings.openSettings();
  const settingsHtml = els.get('dialogBody').innerHTML;
  assert.equal((settingsHtml.match(/class="setting-row"/g) || []).length, 4);
  assert.doesNotMatch(settingsHtml, /class="set-row"/);
  els.get('dialog').close();

  // 说明弹窗动态派生里程碑与套装数
  Settings.openHelp();
  const helpHtml = els.get('dialogBody').innerHTML;
  assert.match(helpHtml, new RegExp(`${COLLECTION_MILESTONES.length} 档收集里程碑`));
  assert.match(helpHtml, new RegExp(`${pool.sets.length} 套系集齐奖励`));
  assert.doesNotMatch(helpHtml, /四档收集里程碑/);
  els.get('dialog').close();

  // ctx.pool 未就绪时 openHelp 安全回落为 0 套而不抛错
  const origPool = ctx.pool;
  try {
    ctx.pool = null;
    Settings.openHelp();
    assert.match(els.get('dialogBody').innerHTML, /0 套系集齐奖励/);
    els.get('dialog').close();
  } finally {
    ctx.pool = origPool;
  }

  // 进度视图渲染 6 档里程碑与 21 套体系汇总
  Archive.renderArchive();
  const msCount = (els.get('milestoneList').innerHTML.match(/class="milestone/g) || []).length;
  assert.equal(msCount, COLLECTION_MILESTONES.length, '进度页应渲染全部 6 档里程碑');
  assert.match(els.get('setList').innerHTML, new RegExp(`0 / ${pool.sets.length}`));

  // 市场顶部钱包栏成套计数与进度页一致（0/21），同时卡包列表仅展示 20 套 >= 4 张卡的成套包
  const shelfNote = els.get('shelfNote');
  shelfNote.parentNode = { insertBefore() {} };
  Market.renderMarket();
  assert.match(els.get('marketWallet').innerHTML, new RegExp(`成套 0/${pool.sets.length}`));
  const setPackCount = (els.get('shop').innerHTML.match(/data-buy="set:/g) || []).length;
  assert.equal(setPackCount, pool.sets.filter(s => s.ids.length >= PACK_SET_MIN_CARDS).length);
  assert.equal(setPackCount, 20);
  reset();
});

test('冷启动优化：ensureLore 按需拉取并缓存一次，且刷新搜索索引', async () => {
  const { ensureLore, isLoreLoaded, hayOf } = await import('../js/app/entries.js?coldboot=1');
  const saved = data.cards.map(c => ({ meaning: c.meaning, flavor: c.flavor, source: c.source }));
  for (const c of data.cards) {
    delete c.meaning;
    delete c.flavor;
    delete c.source;
  }
  const sample = data.cards[0];

  const prevFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = async (url) => {
    fetchCount++;
    assert.equal(url, 'data/lore.json');
    return {
      ok: true,
      async json() {
        return {
          v: 1,
          keys: ['id', 'meaning', 'flavor', 'source'],
          col: {
            id: [sample.id],
            meaning: ['星穹密钥测试释义'],
            flavor: ['星穹密钥测试语录'],
            source: ['测试典籍'],
          },
        };
      },
    };
  };

  try {
    assert.equal(isLoreLoaded(), false);
    assert.equal(hayOf(sample).includes('星穹密钥测试释义'), false);

    const cache1 = await ensureLore();
    const cache2 = await ensureLore();
    assert.ok(cache1 instanceof Map, 'ensureLore 返回内存缓存 Map');
    assert.equal(cache1, cache2, '重复调用返回同一份缓存');
    assert.equal(isLoreLoaded(), true);
    assert.equal(fetchCount, 1, 'lore.json 仅拉取一次并缓存于内存');
    assert.equal(sample.meaning, '星穹密钥测试释义');
    assert.equal(sample.flavor, '星穹密钥测试语录');
    assert.equal(sample.source, '测试典籍');
    assert.equal(hayOf(sample).includes('星穹密钥测试释义'), true, '补全背景文案后搜索索引立即生效');
  } finally {
    globalThis.fetch = prevFetch;
    data.cards.forEach((c, i) => {
      c.meaning = saved[i].meaning;
      c.flavor = saved[i].flavor;
      c.source = saved[i].source;
    });
  }
});

test('冷启动与视图隔离：主页冷启动与抽卡不改动进度页节点，进入进度页保留 loading="lazy"', async () => {
  reset();
  const { applyDraw, tenPull } = await import('../js/app/pull.js');

  const origMiniCard = window.MysticaFace.miniCard;
  window.MysticaFace.miniCard = c =>
    `<button class="mini" data-card="${c.id}" type="button"><img src="img/thumbs/${c.id}.webp" alt="${c.name_cn}" loading="lazy" decoding="async"></button>`;

  try {
    // 构造 8 张已收录卡的回流玩家存档
    const ownedIds = data.cards.slice(0, 8).map(c => c.id);
    ctx.save.cards = Object.fromEntries(ownedIds.map(id => [id, 1]));
    ctx.save.exp = 120;
    ctx.save.chestReady = 2;
    ctx.save.chestValue = 160;
    ctx.save.stardust = 320;

    const recentRow = document.getElementById('recentRow');
    const recentWrap = document.getElementById('recentWrap');
    const homeStats = document.getElementById('homeStats');
    const levelNum = document.getElementById('levelNum');
    const levelFill = document.getElementById('levelFill');
    const levelText = document.getElementById('levelText');
    const chestBtn = document.getElementById('chestBtn');

    recentRow.innerHTML = '';
    recentWrap.hidden = true;
    homeStats.replaceChildren();
    levelNum.textContent = '1';
    levelFill.style.width = '';
    levelText.textContent = '经验 0 / 81';
    chestBtn.hidden = true;
    chestBtn.textContent = '领取宝箱';

    // 1. 冷启动停留在 #view-home：同步钱包与主页元素，但不改动任何 #view-archive 节点
    await R.go('home', { force: true });
    assert.equal(els.get('stardust').textContent, '320');
    assert.equal(els.get('uniqueCount').textContent, 8);
    assert.equal(els.get('poolCount').textContent, pool.size);
    assert.equal(recentRow.innerHTML, '', '主页渲染不应向隐藏的 #recentRow 写入缩略图');
    assert.equal(recentWrap.hidden, true, '主页渲染不应显示隐藏的 #recentWrap');
    assert.equal(homeStats.childElementCount, 0, '主页渲染不应填充隐藏的 #homeStats');
    assert.equal(levelNum.textContent, '1', '主页渲染不应改动隐藏的 #levelNum');
    assert.equal(levelFill.style.width, '', '主页渲染不应改动隐藏的 #levelFill');
    assert.equal(levelText.textContent, '经验 0 / 81', '主页渲染不应改动隐藏的 #levelText');
    assert.equal(chestBtn.hidden, true, '主页渲染不应显示隐藏的 #chestBtn');

    // 2. 在主页执行单抽与十连：更新主页与全局星辰，但仍不改动 #view-archive 节点
    applyDraw('base', 1);
    R.renderAll();
    const okTen = tenPull(Econ.TEN_PULL_COST);
    assert.equal(okTen, true);
    R.renderAll();
    assert.equal(els.get('stardust').textContent, String(ctx.save.stardust).replace(/\B(?=(\d{3})+(?!\d))/g, ','));
    assert.equal(els.get('uniqueCount').textContent, Object.keys(ctx.save.cards).length);
    assert.equal(recentRow.innerHTML, '', '主页抽卡不应向隐藏的 #recentRow 写入缩略图');
    assert.equal(homeStats.childElementCount, 0, '主页抽卡不应填充隐藏的 #homeStats');
    assert.equal(levelNum.textContent, '1', '主页抽卡不应改动隐藏的 #levelNum');
    assert.equal(chestBtn.hidden, true, '主页抽卡不应改动隐藏的 #chestBtn');

    // 3. 切到 #view-archive：渲染最新等级、宝箱、统计和最多 8 张 recent 缩略图，且全部保留 loading="lazy"
    await R.go('archive');
    const ls = S.levelState();
    assert.equal(levelNum.textContent, ls.level, '进入进度页后更新 #levelNum');
    assert.equal(levelText.textContent, `经验 ${ls.exp} / ${ls.need}`, '进入进度页后更新 #levelText');
    assert.ok(levelFill.style.width.endsWith('%'), '进入进度页后更新 #levelFill');
    assert.equal(chestBtn.hidden, false, '进入进度页后显示待领宝箱');
    assert.equal(homeStats.childElementCount, 3, '进入进度页后渲染收藏概览统计');
    assert.equal(recentWrap.hidden, false, '进入进度页后显示最近获得区域');
    const lazyCount = (recentRow.innerHTML.match(/loading="lazy"/g) || []).length;
    assert.equal(lazyCount, 8, '#recentRow 应保留 8 张缩略图的 loading="lazy"');
    assert.equal(recentRow.innerHTML.includes('loading="eager"'), false, '#recentRow 不得出现 loading="eager"');

    // 4. 点击 #recentRow 缩略图事件委托打开卡片详情
    const lastOwnedId = Object.keys(ctx.save.cards).slice(-1)[0];
    recentRow.dispatchEvent({
      type: 'click',
      target: { closest: sel => (sel === '[data-card]' ? { dataset: { card: lastOwnedId } } : null) },
    });
    assert.equal(els.get('dialog').open, true, '点击最近收录缩略图应打开卡片详情');
    els.get('dialog').close();

    // 5. 在非主页视图变更星辰时 renderAll 仍同步 #stardust，但不重绘隐藏的 #view-home
    els.get('uniqueCount').textContent = 'sentinel';
    ctx.save.stardust = 999;
    R.renderAll();
    assert.equal(els.get('stardust').textContent, '999', '非主页视图下 renderAll 仍应同步全局 #stardust');
    assert.equal(els.get('uniqueCount').textContent, 'sentinel', '非主页视图下 renderAll 不应重绘隐藏的 #view-home');
  } finally {
    window.MysticaFace.miniCard = origMiniCard;
    await R.go('home');
    reset();
  }
});
test('冷启动优化：快速连续切换页签不渲染过期视图且 loadAttribution 优先读取 plates-full.json', async () => {
  reset();
  // 快速连续切换多个视图，最终停在 home，确保不会抛未处理异常且最终视图一致
  const p1 = R.go('binder');
  const p2 = R.go('archive');
  const p3 = R.go('trophy');
  const p4 = R.go('home');
  await Promise.all([p1, p2, p3, p4]);
  assert.equal(ctx.view, 'home');
  assert.equal(document.body.dataset.view, 'home');

  // loadAttribution 优先拉取 img/plates/plates-full.json 与 img/cards/manifest-full.json
  const { loadAttribution } = await import('../js/app/boot.js?attrtest=1');
  const prevFetch = globalThis.fetch;
  const fetched = [];
  globalThis.fetch = async (url) => {
    fetched.push(url);
    if (url === 'img/plates/plates-full.json') {
      return { ok: true, async json() { return { 'set-runes': { file: 'img/plates/set-runes.webp', title: 'Runes' } }; } };
    }
    if (url === 'img/cards/manifest-full.json') {
      return { ok: true, async json() { return { 'rune-fehu': { file: 'img/cards/rune-fehu.webp', artist: 'Test' } }; } };
    }
    return { ok: false };
  };
  try {
    const res = await loadAttribution();
    assert.ok(fetched.includes('img/plates/plates-full.json'), 'loadAttribution 应优先请求 plates-full.json');
    assert.ok(fetched.includes('img/cards/manifest-full.json'), 'loadAttribution 应优先请求 manifest-full.json');
    assert.equal(res.plates['set-runes'].title, 'Runes');
    assert.equal(res.cards['rune-fehu'].artist, 'Test');
  } finally {
    globalThis.fetch = prevFetch;
  }
  reset();
});

test('store：QuotaExceededError、SecurityError 与 localStorage 不可用时安全降级并上报状态', () => {
  reset();
  const origDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    // 1. QuotaExceededError：写失败不抛错、记录错误状态、连续失败仅提示一次，恢复后清零状态
    let setCalls = 0;
    const quotaStorage = {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: () => {
        setCalls++;
        const err = new Error('quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      },
      removeItem: k => store.delete(k),
    };
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: quotaStorage });

    els.get('toast').textContent = '';
    S.collect(sampleCardId);
    S.persist();
    assert.deepEqual(S.storageStatus(), { ok: false, error: 'QuotaExceededError' });
    assert.match(els.get('toast').textContent, /本地存储空间已满/);

    els.get('toast').textContent = 'sentinel';
    ctx.save.stardust += 5;
    S.persist();
    assert.equal(els.get('toast').textContent, 'sentinel', '连续配额溢出不重复弹窗');
    assert.equal(setCalls, 2);

    // 恢复正常存储后写入成功并清除错误标记
    Object.defineProperty(globalThis, 'localStorage', origDesc);
    S.persist();
    assert.deepEqual(S.storageStatus(), { ok: true, error: null });

    // 2. SecurityError：访问 localStorage 抛错时读写均安全降级为内存模式
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        const err = new Error('storage blocked');
        err.name = 'SecurityError';
        throw err;
      },
    });
    const memSave = S.initSave();
    assert.equal(memSave.stardust, 220);
    assert.deepEqual(S.storageStatus(), { ok: false, error: 'SecurityError' });
    S.collect(sampleCardId);
    S.persist();
    assert.equal(ctx.save.cards[sampleCardId], 1, '存储受限时内存进度保持有效');
    assert.deepEqual(S.storageStatus(), { ok: false, error: 'SecurityError' });

    // 3. localStorage 不可用（undefined）时安全回落
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: undefined });
    const noStoreSave = S.initSave();
    assert.equal(noStoreSave.stardust, 220);
    assert.deepEqual(S.storageStatus(), { ok: false, error: 'StorageUnavailable' });
    S.persist();
    assert.deepEqual(S.storageStatus(), { ok: false, error: 'StorageUnavailable' });
  } finally {
    Object.defineProperty(globalThis, 'localStorage', origDesc);
    localStorage.removeItem('mystica-save-1');
    S.initSave();
    reset();
  }
});

test('store：截断 JSON、非对象载荷、原型污染键与导入入参不可变校验', () => {
  reset();
  // 截断 JSON 自愈并回写有效存档
  localStorage.setItem('mystica-save-1', '{"v":2,"stardust":300');
  const healed = S.initSave();
  assert.equal(healed.stardust, 220);
  assert.equal(JSON.parse(localStorage.getItem('mystica-save-1')).v, 2);

  // 非对象 JSON 载荷回落新档
  for (const raw of ['true', '"str"', '42', '[]', 'null']) {
    localStorage.setItem('mystica-save-1', raw);
    const s = S.initSave();
    assert.equal(s.stardust, 220);
    assert.deepEqual(s.cards, {});
  }

  // 原型污染载荷：禁止污染 Object.prototype 且过滤 __proto__/constructor/prototype
  const hostileJson = `{"v":2,"stardust":333,"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"prototype":{"polluted":true},"cards":{"__proto__":9,"constructor":5,"prototype":3,"${sampleCardId}":2},"fav":["__proto__","${sampleCardId}"],"pity":{"__proto__":{"polluted":true},"sr":3},"history":[{"id":"${sampleCardId}","ts":1700000000000,"pity":{"__proto__":{"polluted":true},"sr":1}}]}`;
  S.importSave('\uFEFF' + hostileJson);
  assert.equal(({}).polluted, undefined, '不得污染 Object.prototype');
  assert.equal(Object.prototype.hasOwnProperty.call(ctx.save, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(ctx.save, 'constructor'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(ctx.save, 'prototype'), false);
  assert.deepEqual(ctx.save.cards, { [sampleCardId]: 2 });
  assert.deepEqual(ctx.save.fav, [sampleCardId]);
  assert.equal(ctx.save.stardust, 333);
  assert.equal(ctx.save.pity.sr, 3);
  assert.equal(ctx.save.history.length, 1);

  // importSave 对象入参不得被改写
  const callerInput = {
    v: 2,
    stardust: 450,
    cards: { [sampleCardId]: 3, 'ghost-id': 1 },
    fav: [sampleCardId, 'ghost-id'],
    pity: { sr: 2, ssr: 5, ur: 5, urSeen: false },
  };
  const beforeSnap = JSON.stringify(callerInput);
  S.importSave(callerInput);
  assert.equal(JSON.stringify(callerInput), beforeSnap, 'importSave 不得修改调用方入参对象');
  assert.deepEqual(ctx.save.cards, { [sampleCardId]: 3 });

  // collect 拒绝原型键与未知卡 id
  assert.deepEqual(S.collect('__proto__'), { isNew: false, dust: 0, tier: 0 });
  assert.deepEqual(S.collect('constructor'), { isNew: false, dust: 0, tier: 0 });
  assert.deepEqual(S.collect('no-such-card'), { isNew: false, dust: 0, tier: 0 });
  assert.equal(({}).polluted, undefined);

  localStorage.removeItem('mystica-save-1');
  reset();
});

test('store：非有限值、负数与溢出计数器清洗（stardust/exp/pity/timestamps/level）', () => {
  reset();
  const dirty = {
    v: 2,
    stardust: Number.NaN,
    exp: Number.POSITIVE_INFINITY,
    pulls: Number.NEGATIVE_INFINITY,
    synths: -5,
    chestReady: Number.NaN,
    chestValue: -99,
    opened: 1e309,
    pity: { sr: Number.NaN, ssr: -3, ur: Number.POSITIVE_INFINITY, urSeen: true },
    history: [{
      id: sampleCardId,
      ts: -100,
      dust: Number.POSITIVE_INFINITY,
      pity: { sr: Number.NaN, ssr: -1, ur: 1e309 },
    }],
    analytics: {
      trackedPulls: -5,
      stardustSpent: Number.NaN,
      tierCounts: [-1, Number.NaN, Number.POSITIVE_INFINITY, 2, 1],
      pitySums: { sr: Number.NaN, ssr: -2, ur: Number.POSITIVE_INFINITY },
      pityHits: { sr: Number.POSITIVE_INFINITY, ssr: -1, ur: 3 },
    },
  };
  const clean = S.migrate(dirty);
  assert.equal(clean.stardust, 220);
  assert.equal(clean.exp, 0);
  assert.equal(clean.pulls, 0);
  assert.equal(clean.synths, 0);
  assert.equal(clean.chestReady, 0);
  assert.equal(clean.chestValue, 0);
  assert.equal(clean.opened, 0);
  assert.deepEqual(clean.pity, { sr: 0, ssr: 0, ur: 0, urSeen: true });
  assert.equal(clean.history[0].ts, 0);
  assert.equal(clean.history[0].dust, 0);
  assert.deepEqual(clean.history[0].pity, { sr: 0, ssr: 0, ur: 0 });
  assert.equal(clean.analytics.trackedPulls, 3);
  assert.equal(clean.analytics.stardustSpent, 0);
  assert.deepEqual(clean.analytics.tierCounts, [0, 0, 0, 2, 1]);
  assert.deepEqual(clean.analytics.pitySums, { sr: 0, ssr: 0, ur: 0 });
  assert.deepEqual(clean.analytics.pityHits, { sr: 0, ssr: 0, ur: 3 });

  // gainExp 忽略 NaN、Infinity、负数、0 与非数字
  const expBefore = ctx.save.exp;
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -100, 0, '50', null]) {
    S.gainExp(bad);
  }
  assert.equal(ctx.save.exp, expBefore);
  assert.equal(ctx.save.chestReady, 0);

  // 内存字段被外部破坏为非有限/负数时 levelState 与 stats 仍返回有限非负值
  ctx.save.exp = Number.NaN;
  ctx.save.pulls = -8;
  ctx.save.synths = Number.POSITIVE_INFINITY;
  assert.equal(S.levelState().level, 1);
  const st = S.stats();
  assert.equal(st.pulls, 0);
  assert.equal(st.synths, 0);
  assert.equal(st.level, 1);
  reset();
});

test('router：畸形百分号编码、控制字符、未知/原型键路由与规范化解析', () => {
  // 畸形 percent-encoding 不抛 URIError，统一回落默认视图
  for (const badHash of ['#%E0%A4%A', '#%', '#%GG', '#card/%E0%A4%A', '#card/%GG']) {
    const r = R.parseHash(badHash);
    assert.deepEqual(r, { kind: 'fallback', view: 'home', card: null, canonical: '#home', valid: false });
  }

  // 原始及编码后的控制字符一律拦截回落
  for (const ctrlHash of ['#binder\x00', '#\nmarket', `#card/${sampleCardId}\x7f`, '#binder%00', '#%0Amarket', `#card/${sampleCardId}%0D`]) {
    const r = R.parseHash(ctrlHash);
    assert.deepEqual(r, { kind: 'fallback', view: 'home', card: null, canonical: '#home', valid: false });
  }

  // 未知路由与原型键路由均回落默认视图
  for (const unknown of ['#unknown-route', '#__proto__', '#constructor', '#prototype', '#toString', '#valueOf']) {
    const r = R.parseHash(unknown);
    assert.deepEqual(r, { kind: 'fallback', view: 'home', card: null, canonical: '#home', valid: false });
  }

  // 规范化：多余斜杠、大小写、合法百分号编码与别名
  assert.deepEqual(R.parseHash('#'), { kind: 'view', view: 'home', card: null, canonical: '', valid: true });
  assert.deepEqual(R.parseHash('#/'), { kind: 'view', view: 'home', card: null, canonical: '', valid: true });
  assert.deepEqual(R.parseHash('#/BINDER/'), { kind: 'view', view: 'binder', card: null, canonical: '#binder', valid: true });
  assert.deepEqual(R.parseHash('#///binder///'), { kind: 'view', view: 'binder', card: null, canonical: '#binder', valid: true });
  assert.deepEqual(R.parseHash('#%62inder'), { kind: 'view', view: 'binder', card: null, canonical: '#binder', valid: true });
  assert.deepEqual(R.parseHash('#/WORKSHOP/'), { kind: 'view', view: 'archive', card: null, canonical: '#archive', valid: true });
  assert.deepEqual(R.parseHash(`#CARD/${encodeURIComponent(sampleCardId)}/`), {
    kind: 'card',
    view: null,
    card: sampleCardId,
    canonical: '#card/' + encodeURIComponent(sampleCardId),
    valid: true,
  });
});

test('router：重复导航短接与 initRouter 监听器幂等及卸载生命周期', () => {
  reset();
  const prevRemove = globalThis.removeEventListener;
  globalThis.removeEventListener = (ev, fn) => {
    const list = winListeners.get(ev);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  };
  try {
    location.hash = '#archive';
    history.state = null;
    const dispose1 = R.initRouter();
    const popCount1 = (winListeners.get('popstate') || []).length;
    const hashCount1 = (winListeners.get('hashchange') || []).length;
    const dispose2 = R.initRouter();
    assert.equal((winListeners.get('popstate') || []).length, popCount1, '重复 initRouter 不重复绑定 popstate');
    assert.equal((winListeners.get('hashchange') || []).length, hashCount1, '重复 initRouter 不重复绑定 hashchange');
    assert.equal(typeof dispose1, 'function');
    assert.equal(dispose1, dispose2);

    // 通过规范名、别名或大小写/斜杠变体重复导航到当前激活视图时不写入历史
    histLog.length = 0;
    R.go('archive');
    R.go('workshop');
    R.go('#/ARCHIVE/');
    assert.equal(histLog.length, 0, '重复导航到当前视图应为空操作');

    // 对已激活的规范 hash 再次触发 hashchange 不产生冗余历史记录
    emitWindow('hashchange');
    assert.equal(histLog.length, 0);

    // 卸载监听器后 hashchange 不再驱动视图切换；重新 initRouter 后恢复监听
    dispose1();
    location.hash = '#market';
    emitWindow('hashchange');
    assert.equal(ctx.view, 'archive', '卸载后不应继续响应 hashchange');

    R.initRouter();
    assert.equal(ctx.view, 'market', '重新初始化后同步当前 hash');
    location.hash = '#binder';
    emitWindow('hashchange');
    assert.equal(ctx.view, 'binder', '重新初始化后恢复响应 hashchange');
  } finally {
    if (prevRemove === undefined) delete globalThis.removeEventListener;
    else globalThis.removeEventListener = prevRemove;
    location.hash = '';
    R.go('home', { history: 'replace', force: true });
    reset();
  }
});
