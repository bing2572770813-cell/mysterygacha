import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { test } from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const Quests = require('../js/core/quests.js');
const Trophy = require('../js/core/trophy.js');

const OFF_QUESTS = ['synth1', 'synth2', 'synth3'];
const OFF_TROPHIES = ['synth1', 'synth5'];

/* ── 1. 公共 API 与 UMD 全局兼容性 ───────────────────────────────── */

test('Quests 与 Trophy 保留 100% 既有导出、UMD 全局挂载与不可变定义', () => {
  // CommonJS 导出完整性
  for (const k of ['POOL', 'DAILY_BONUS', 'def', 'pickDaily', 'progress', 'isDone', 'claim', 'summary']) {
    assert.ok(k in Quests, `MysticaQuests 缺少导出 ${k}`);
  }
  for (const k of [
    'TROPHIES',
    'TIERS',
    'CATEGORIES',
    'def',
    'evaluate',
    'unlock',
    'progress',
    'nextInCategory',
    'summary',
  ]) {
    assert.ok(k in Trophy, `MysticaTrophy 缺少导出 ${k}`);
  }

  // 浏览器 UMD 挂载（无 module.exports 时挂到 root.MysticaQuests / root.MysticaTrophy）
  const qSrc = readFileSync(new URL('../js/core/quests.js', import.meta.url), 'utf8');
  const tSrc = readFileSync(new URL('../js/core/trophy.js', import.meta.url), 'utf8');
  const sandbox = { self: {} };
  vm.runInNewContext(qSrc, sandbox);
  vm.runInNewContext(tSrc, sandbox);
  assert.equal(sandbox.self.MysticaQuests.DAILY_BONUS, 100);
  assert.equal(sandbox.self.MysticaQuests.POOL.length, Quests.POOL.length);
  assert.equal(sandbox.self.MysticaTrophy.TROPHIES.length, Trophy.TROPHIES.length);

  // 定义表冻结，防止调用方误改写
  assert.ok(Object.isFrozen(Quests.POOL));
  for (const q of Quests.POOL) {
    assert.ok(Object.isFrozen(q), `委托定义 ${q.id} 未冻结`);
    assert.equal(Quests.def(q.id), q);
    assert.ok(Number.isFinite(q.target) && q.target > 0);
    assert.ok(Number.isFinite(q.reward) && q.reward > 0);
  }
  assert.ok(Object.isFrozen(Trophy.TROPHIES));
  for (const t of Trophy.TROPHIES) {
    assert.ok(Object.isFrozen(t), `奖杯定义 ${t.id} 未冻结`);
    assert.equal(Trophy.def(t.id), t);
    assert.ok(t.tier in Trophy.TIERS);
    assert.ok(t.category in Trophy.CATEGORIES);
    assert.ok(Number.isFinite(t.need) && t.need > 0);
    assert.ok(Number.isFinite(t.reward) && t.reward > 0);
  }
});

/* ── 2. Quests：每日抽取、进度累加、幂等领取与容错 ──────────────── */

test('Quests.pickDaily：按日期稳定、分槽不重类、兼容 Set/异常 exclude 与对抗性 RNG', () => {
  const a = Quests.pickDaily('2026-12-24', null, OFF_QUESTS);
  const b = Quests.pickDaily('2026-12-24', null, new Set(OFF_QUESTS));
  assert.deepEqual(a, b, 'Array 与 Set 形式的 exclude 应产出完全一致的结果');
  assert.equal(a.length, 3);
  assert.equal(new Set(a.map((x) => Quests.def(x.id).type)).size, 3);
  assert.ok(a.some((x) => Quests.def(x.id).type === 'draw'));

  // 对抗性 RNG（返回 NaN / -5 / Infinity / 1.5）与空 dateKey 不抛错且产出合法委托
  for (const badRng of [
    () => Number.NaN,
    () => -5,
    () => Number.POSITIVE_INFINITY,
    () => Number.NEGATIVE_INFINITY,
    () => 1.5,
    'not-a-fn',
  ]) {
    const picked = Quests.pickDaily(null, badRng, OFF_QUESTS);
    assert.equal(picked.length, 3);
    for (const it of picked) {
      assert.ok(Quests.def(it.id), `非法委托 id: ${it.id}`);
      assert.equal(it.progress, 0);
      assert.equal(it.claimed, false);
    }
  }

  // 非可迭代 / 畸形 exclude 不抛错，字符串 exclude 不会被拆成单字符
  assert.equal(Quests.pickDaily('2026-12-24', null, 12345).length, 3);
  assert.equal(Quests.pickDaily('2026-12-24', null, { bad: true }).length, 3);
  assert.equal(Quests.pickDaily('2026-12-24', null, 'draw3').length, 3);

  // 排除几乎全部池子时安全兜底不死循环
  const almostAll = Quests.POOL.filter((q) => q.id !== 'draw3' && q.id !== 'fav1').map((q) => q.id);
  const few = Quests.pickDaily('2026-12-24', null, almostAll);
  assert.deepEqual(few.map((x) => x.id).sort(), ['draw3', 'fav1']);
});

test('Quests.progress / isDone / summary：精确进度、未知类型快退与畸形存档容错', () => {
  // 未知或非字符串 type 直接 O(1) 返回 false
  const valid = [{ id: 'draw3', progress: 0, claimed: false }];
  assert.equal(Quests.progress(valid, 'unknown-type', 1), false);
  assert.equal(Quests.progress(valid, null, 1), false);
  assert.equal(Quests.progress(valid, 123, 1), false);
  assert.equal(Quests.progress(null, 'draw', 1), false);
  assert.equal(Quests.progress('not-array', 'draw', 1), false);
  assert.equal(Quests.progress(valid, 'draw', '2'), false);
  assert.equal(Quests.progress(valid, 'draw', Number.NaN), false);
  assert.equal(Quests.progress(valid, 'draw', -2), false);
  assert.equal(Quests.progress(valid, 'draw', Number.POSITIVE_INFINITY), false);
  assert.equal(valid[0].progress, 0);

  // 畸形/部分/重复存档条目混合时不抛错且去重汇总
  const messy = [
    null,
    undefined,
    42,
    'str',
    {},
    { id: 'nonexistent', progress: 99, claimed: false },
    { id: 'draw3', progress: Number.NaN, claimed: false },
    { id: 'draw3', progress: 3, claimed: false }, // 重复 id
    { id: 'fav1', progress: -10, claimed: false },
    { id: 'pack1', progress: Number.POSITIVE_INFINITY, claimed: false },
    { id: 'synth1', progress: 1, claimed: false }, // 被 OFF_QUESTS 排除
  ];

  assert.equal(Quests.isDone(null), false);
  assert.equal(Quests.isDone('bad'), false);
  assert.equal(Quests.isDone({ id: 'draw3', progress: Number.NaN }), false);
  assert.equal(Quests.isDone({ id: 'draw3', progress: Number.POSITIVE_INFINITY }), false);
  assert.equal(Quests.isDone({ id: 'draw3', progress: 3 }), true);

  assert.equal(Quests.progress(messy, 'draw', 2), true);
  assert.equal(messy[6].progress, 2, 'NaN 进度应归零后累加');
  assert.equal(Quests.progress(messy, 'draw', 5), true);
  assert.equal(messy[6].progress, 3, '达到 target 后封顶');
  assert.equal(Quests.progress(messy, 'draw', 1), false, '已满后不再变更');

  const sum = Quests.summary(messy, OFF_QUESTS);
  assert.deepEqual(sum, {
    total: 3, // draw3(去重)、fav1、pack1
    done: 1,
    claimed: 0,
    claimable: 1,
    allDone: false,
    allClaimed: false,
  });

  // 空或非数组 summary
  assert.deepEqual(Quests.summary(null, OFF_QUESTS), {
    total: 0,
    done: 0,
    claimed: 0,
    claimable: 0,
    allDone: false,
    allClaimed: false,
  });
  assert.deepEqual(Quests.summary({}, 999), {
    total: 0,
    done: 0,
    claimed: 0,
    claimable: 0,
    allDone: false,
    allClaimed: false,
  });
});

test('Quests.claim：幂等领取防双领，涵盖未完成、已领取、被排除与重复坏条目', () => {
  const items = [
    { id: 'draw3', progress: 2, claimed: false },
    { id: 'fav1', progress: 1, claimed: false },
    { id: 'fav1', progress: 1, claimed: false }, // 模拟坏存档中的重复项
    { id: 'synth1', progress: 1, claimed: false },
  ];

  // 未完成不可领
  const r0 = Quests.claim(items, 'draw3', OFF_QUESTS);
  assert.equal(r0.ok, false);
  assert.equal(r0.reward, 0);

  // 被排除不可领
  const rOff = Quests.claim(items, 'synth1', OFF_QUESTS);
  assert.equal(rOff.ok, false);
  assert.equal(rOff.reward, 0);

  // 未知或非法入参不可领
  assert.equal(Quests.claim(null, 'fav1').ok, false);
  assert.equal(Quests.claim(items, 'no-such-quest').ok, false);
  assert.equal(Quests.claim(items, 123).ok, false);

  // 首次领取成功并把重复项一并标记为已领
  const r1 = Quests.claim(items, 'fav1', OFF_QUESTS);
  assert.equal(r1.ok, true);
  assert.equal(r1.reward, Quests.def('fav1').reward);
  assert.equal(items[1].claimed, true);
  assert.equal(items[2].claimed, true);

  // 再次领取严格幂等拒绝，绝不双发奖励
  const r2 = Quests.claim(items, 'fav1', OFF_QUESTS);
  assert.equal(r2.ok, false);
  assert.equal(r2.reward, 0);
});

/* ── 3. Trophy：索引等价性、幂等解锁、分类推进与容错 ────────────── */

function bruteForceEvaluate(stats, achieved, exclude) {
  const got = new Set(Array.isArray(achieved) ? achieved : []);
  const skip = new Set(Array.isArray(exclude) ? exclude : []);
  const st = stats && typeof stats === 'object' ? stats : {};
  return Trophy.TROPHIES.filter((t) => {
    if (got.has(t.id) || skip.has(t.id)) return false;
    const v = Number(st[t.stat]);
    return Number.isFinite(v) && v >= t.need;
  });
}

test('Trophy.evaluate：分桶剪枝索引与暴力全表扫描 100% 等价（含顺序一致）', () => {
  let seed = 20261224;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const allIds = Trophy.TROPHIES.map((t) => t.id);

  for (let i = 0; i < 200; i++) {
    const stats = {
      pulls: Math.floor(rand() * 3500),
      unique: Math.floor(rand() * 850),
      ur: Math.floor(rand() * 32),
      setsDone: Math.floor(rand() * 24),
      synths: Math.floor(rand() * 8),
      level: Math.floor(rand() * 45),
      favorites: Math.floor(rand() * 20),
    };
    const achieved = allIds.filter(() => rand() < 0.45);
    const exclude = rand() < 0.5 ? OFF_TROPHIES : [];
    const got = Trophy.evaluate(stats, achieved, exclude).map((t) => t.id);
    const exp = bruteForceEvaluate(stats, achieved, exclude).map((t) => t.id);
    assert.deepEqual(got, exp, `第 ${i} 组随机统计 evaluate 结果与暴力扫描不一致`);
  }
});

test('Trophy.unlock：幂等解锁防双领，且支持多次渐进推进', () => {
  const achieved = [];
  const s1 = { pulls: 10, unique: 12, ur: 0, setsDone: 0, level: 3, favorites: 1, synths: 2 };
  const u1 = Trophy.unlock(s1, achieved, OFF_TROPHIES);
  assert.deepEqual(
    u1.unlocked.map((t) => t.id),
    ['first', 'ten', 'collect10', 'level3', 'favorite']
  );
  assert.equal(u1.reward, 30 + 60 + 50 + 50 + 40);
  assert.deepEqual(achieved, ['first', 'ten', 'collect10', 'level3', 'favorite']);

  // 相同统计再次 unlock 必须返回空与 0 奖励
  const u2 = Trophy.unlock(s1, achieved, OFF_TROPHIES);
  assert.deepEqual(u2.unlocked, []);
  assert.equal(u2.reward, 0);
  assert.equal(achieved.length, 5);

  // 推进后仅解锁新增奖杯
  const s2 = { ...s1, pulls: 50, ur: 1 };
  const u3 = Trophy.unlock(s2, achieved, OFF_TROPHIES);
  assert.deepEqual(
    u3.unlocked.map((t) => t.id),
    ['pulls50', 'ur1']
  );
  assert.equal(u3.reward, 90 + 120);
  assert.equal(new Set(achieved).size, achieved.length, 'achieved 不得出现重复 id');
});

test('Trophy.progress / nextInCategory / summary：精度与畸形存档容错', () => {
  // progress 支持对象或字符串 id，并容忍畸形输入
  assert.deepEqual(Trophy.progress('ten', { pulls: 4 }), { cur: 4, need: 10, done: false });
  assert.deepEqual(Trophy.progress('ten', { pulls: 99 }), { cur: 10, need: 10, done: true });
  assert.deepEqual(Trophy.progress('unknown-id', { pulls: 99 }), { cur: 0, need: 0, done: false });
  assert.deepEqual(Trophy.progress({ stat: 'pulls', need: Number.NaN }, { pulls: 5 }), {
    cur: 0,
    need: 0,
    done: false,
  });
  assert.deepEqual(Trophy.progress(Trophy.def('first'), null), { cur: 0, need: 1, done: false });
  assert.deepEqual(Trophy.progress(Trophy.def('first'), { pulls: Number.POSITIVE_INFINITY }), {
    cur: 0,
    need: 1,
    done: false,
  });

  // nextInCategory：升序、Set 兼容、排除项与未知 stat
  assert.equal(Trophy.nextInCategory('pulls', 0, [], OFF_TROPHIES).id, 'first');
  assert.equal(Trophy.nextInCategory('pulls', 5, new Set(['first']), OFF_TROPHIES).id, 'ten');
  assert.equal(Trophy.nextInCategory('synths', 0, [], OFF_TROPHIES), null);
  assert.equal(Trophy.nextInCategory('no-such-stat', 0, [], OFF_TROPHIES), null);
  assert.equal(Trophy.nextInCategory(null, 0, null, null), null);

  // summary：重复 id、未知 id、非字符串与被排除 id 均不污染统计
  const dirtyAchieved = ['first', 'first', 'ten', 'synth1', 'ghost-id', null, 42, ''];
  const s = Trophy.summary(dirtyAchieved, OFF_TROPHIES);
  assert.equal(s.earned, 2);
  assert.equal(s.rewardEarned, 30 + 60);
  assert.equal(s.total, Trophy.TROPHIES.length - OFF_TROPHIES.length);

  // 非可迭代 achieved / exclude 不抛错
  assert.deepEqual(
    Trophy.evaluate({ pulls: 1 }, 999, { bad: true }).map((t) => t.id),
    ['first']
  );
  assert.equal(Trophy.summary(999, 'first').earned, 0);
  assert.equal(Trophy.summary(999, 'first').total, Trophy.TROPHIES.length);
});

/* ── 4. 热路径微基准（单抽/十连后高频调用） ──────────────────────── */

test('性能回归：20,000 次热路径评估（Quests + Trophy）在宽松预算内完成', () => {
  const items = Quests.pickDaily('2026-12-24', null, OFF_QUESTS);
  const offQ = new Set(OFF_QUESTS);
  const offT = new Set(OFF_TROPHIES);
  const achieved = new Set(['first', 'ten', 'collect10']);
  const stats = { pulls: 12, unique: 15, ur: 0, setsDone: 0, synths: 0, level: 2, favorites: 0 };

  const t0 = performance.now();
  for (let i = 0; i < 20000; i++) {
    Quests.progress(items, 'exchange', 0);
    Quests.summary(items, offQ);
    Trophy.evaluate(stats, achieved, offT);
    Trophy.nextInCategory('setsDone', 0, achieved, offT);
    Trophy.summary(achieved, offT);
  }
  const ms = performance.now() - t0;
  assert.ok(ms < 500, `20,000 次热路径调用耗时过长: ${ms.toFixed(2)}ms`);
});
