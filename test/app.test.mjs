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
  assert.equal(out.v, 1);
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
  assert.equal(out.v, 1);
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
    assert.equal(out.v, 1);
    assert.equal(out.stardust, 220);
    assert.deepEqual(out.cards, {});
  }
});

test('载入：旧版无版本号存档自动迁移保留进度；非对象与未来版本安全回落不抛错', () => {
  const id = data.cards[0].id;
  localStorage.setItem('mystica-save-1', JSON.stringify({ stardust: 555, cards: { [id]: 2 } }));
  const migrated = S.initSave();
  assert.equal(migrated.v, 1);
  assert.equal(migrated.stardust, 555);
  assert.deepEqual(migrated.cards, { [id]: 2 });

  for (const payload of ['null', '[]', '123', '"hello"', JSON.stringify({ v: 99, stardust: 9999 })]) {
    localStorage.setItem('mystica-save-1', payload);
    const fallback = S.initSave();
    assert.equal(fallback.v, 1);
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
  assert.equal(ctx.save.v, 1);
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
