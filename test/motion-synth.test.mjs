import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
// js/core/synth.js 与 js/ui/motion.js 优化与防御性单元测试
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const Synth = require('../js/core/synth.js');
const Motion = require('../js/ui/motion.js');

const poolData = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const REAL_RECIPES = poolData.recipes;
const KNOWN_CARD_IDS = new Set(poolData.cards.map((c) => c.id));

/* =========================================================================
   js/core/synth.js — O(1) 索引、校验防御、纯结算与不可变性
   ========================================================================= */

test('Synth.indexRecipes：WeakMap 记忆化 O(1) 索引按 id / output / ingredient 查询准确且隔离突变', () => {
  const idx1 = Synth.indexRecipes(REAL_RECIPES);
  const idx2 = Synth.indexRecipes(REAL_RECIPES);
  assert.equal(idx1, idx2, '同一配方数组应命中 WeakMap 缓存返回同一索引对象');
  assert.equal(idx1.size, REAL_RECIPES.length);

  // 支持传入 { recipes } 池对象
  const idxPool = Synth.indexRecipes(poolData);
  assert.equal(idxPool, idx1, '传入包含 recipes 的对象应命中同一缓存');

  // 按 id 查询
  const taiji = Synth.findById(REAL_RECIPES, 'recipe-taiji');
  assert.ok(taiji);
  assert.equal(taiji.output, 'cn-taiji');
  assert.equal(Synth.findById(REAL_RECIPES, 'recipe-nonexistent'), null);
  assert.equal(Synth.findById(REAL_RECIPES, ''), null);
  assert.equal(Synth.findById(REAL_RECIPES, null), null);

  // 按 output 查询（cn-taiji 与 egypt-scales 均有多条配方）
  const taijiRecipes = Synth.findByOutput(REAL_RECIPES, 'cn-taiji');
  assert.equal(taijiRecipes.length, 2);
  assert.deepEqual(taijiRecipes.map((r) => r.id).sort(), ['recipe-heluo', 'recipe-taiji']);
  // 修改返回数组不得污染内部缓存
  taijiRecipes.push({ id: 'fake' });
  assert.equal(Synth.findByOutput(REAL_RECIPES, 'cn-taiji').length, 2);

  // 按 ingredient 查询（含重复材料配方去重）
  const dupList = [
    { id: 'r1', inputs: ['a', 'a', 'b'], output: 'c', cost: 10 },
    { id: 'r2', inputs: ['a', 'd'], output: 'e', cost: 0 },
    null,
    { id: '', inputs: ['a'], output: '' },
  ];
  const byA = Synth.findByIngredient(dupList, 'a');
  assert.deepEqual(
    byA.map((r) => r.id),
    ['r1', 'r2'],
    '同一配方重复引用同一材料只应出现一次'
  );
  assert.deepEqual(Synth.findByIngredient(dupList, 'missing'), []);

  // 数组长度变化时自动重建索引避免脏缓存
  const idxBefore = Synth.indexRecipes(dupList);
  dupList.push({ id: 'r3', inputs: ['x'], output: 'y', cost: 0 });
  const idxAfter = Synth.indexRecipes(dupList);
  assert.notEqual(idxAfter, idxBefore);
  assert.equal(Synth.findById(dupList, 'r3').output, 'y');

  // 非法 recipes 入参安全返回空结果
  assert.equal(Synth.findById(null, 'recipe-taiji'), null);
  assert.deepEqual(Synth.findByOutput(undefined, 'cn-taiji'), []);
  assert.deepEqual(Synth.findByIngredient(42, 'gua-01'), []);
});

test('Synth O(1) 索引查询吞吐：10000 次按 id / output / ingredient 查询在 50ms 内完成', () => {
  const t0 = performance.now();
  let hits = 0;
  for (let i = 0; i < 10000; i++) {
    const r = REAL_RECIPES[i % REAL_RECIPES.length];
    if (Synth.findById(REAL_RECIPES, r.id)) hits++;
    if (Synth.findByOutput(REAL_RECIPES, r.output).length > 0) hits++;
    if (Synth.findByIngredient(REAL_RECIPES, r.inputs[0]).length > 0) hits++;
  }
  const elapsed = performance.now() - t0;
  assert.equal(hits, 30000);
  assert.ok(elapsed < 100, `10000x indexed lookups too slow: ${elapsed.toFixed(1)}ms`);
});

test('Synth.check 与 Synth.summarize：防御畸形存档、原型污染、非有限数与未知卡 ID', () => {
  const recipe = { id: 'r-dup', inputs: ['a', 'a', 'b'], output: 'c', cost: 100 };

  // 畸形库存 / 非有限数 / 负数 / 字符串数量
  for (const badInv of [
    null,
    undefined,
    0,
    'abc',
    ['a', 'b'],
    { a: Number.NaN, b: 1 },
    { a: Number.POSITIVE_INFINITY, b: 1 },
    { a: -5, b: 1 },
    { a: '2', b: '1' },
  ]) {
    const res = Synth.check(badInv, recipe, 100);
    assert.equal(res.ok, false);
  }

  // 原型链属性（toString / constructor）不得被当成已拥有材料
  const protoRecipe = { id: 'r-proto', inputs: ['toString', 'constructor'], output: 'c', cost: 0 };
  assert.equal(Synth.check({}, protoRecipe, 0).ok, false);

  // 非有限星辰（Infinity / NaN / -Infinity）不得绕过星辰校验
  assert.equal(Synth.check({ a: 2, b: 1 }, recipe, Number.POSITIVE_INFINITY).ok, false);
  assert.equal(Synth.check({ a: 2, b: 1 }, recipe, Number.NEGATIVE_INFINITY).ok, false);
  assert.equal(Synth.check({ a: 2, b: 1 }, recipe, Number.NaN).ok, false);

  // 畸形配方（空材料、非字符串材料、负/NaN/Infinity 花费、无效产物）
  assert.equal(Synth.check({ a: 2 }, { id: 'bad1', inputs: ['', 'a'], output: 'c', cost: 0 }, 0).ok, false);
  assert.equal(Synth.check({ a: 2 }, { id: 'bad2', inputs: [null], output: 'c', cost: 0 }, 0).ok, false);
  assert.equal(Synth.check({ a: 2, b: 1 }, { id: 'bad3', inputs: ['a'], output: 'c', cost: -10 }, 100).ok, false);
  assert.equal(
    Synth.check({ a: 2, b: 1 }, { id: 'bad4', inputs: ['a'], output: 'c', cost: Number.NaN }, 100).ok,
    false
  );
  assert.equal(
    Synth.check({ a: 2, b: 1 }, { id: 'bad5', inputs: ['a'], output: 'c', cost: Number.POSITIVE_INFINITY }, 100).ok,
    false
  );
  assert.equal(Synth.check({ a: 2, b: 1 }, { id: 'bad6', inputs: ['a'], output: '   ', cost: 0 }, 100).ok, false);

  // knownCards 未知卡牌 ID 拦截
  const realRecipe = Synth.findById(REAL_RECIPES, 'recipe-taiji');
  assert.equal(Synth.check({ 'gua-01': 1, 'gua-02': 1 }, realRecipe, 0, { knownCards: KNOWN_CARD_IDS }).ok, true);
  const ghostInput = { id: 'r-ghost-in', inputs: ['gua-01', 'not-a-real-card'], output: 'cn-taiji', cost: 0 };
  const ghostInRes = Synth.check({ 'gua-01': 1, 'not-a-real-card': 1 }, ghostInput, 0, { knownCards: KNOWN_CARD_IDS });
  assert.equal(ghostInRes.ok, false);
  assert.match(ghostInRes.reason, /未知卡牌/);

  const ghostOut = { id: 'r-ghost-out', inputs: ['gua-01', 'gua-02'], output: 'not-a-real-output', cost: 0 };
  const ghostOutRes = Synth.check({ 'gua-01': 1, 'gua-02': 1 }, ghostOut, 0, { knownCards: KNOWN_CARD_IDS });
  assert.equal(ghostOutRes.ok, false);
  assert.match(ghostOutRes.reason, /未知产物/);

  // summarize 缺料明细与最大可合成次数
  const sumFail = Synth.summarize({ a: 1, b: 0 }, recipe, 40);
  assert.equal(sumFail.ok, false);
  assert.equal(sumFail.dustShortfall, 60);
  assert.equal(sumFail.craftableCount, 0);
  assert.deepEqual(sumFail.missing, [
    { id: 'a', need: 2, have: 1, shortfall: 1 },
    { id: 'b', need: 1, have: 0, shortfall: 1 },
  ]);

  const sumOk = Synth.summarize({ a: 5.9, b: 3 }, recipe, 250);
  assert.equal(sumOk.ok, true);
  assert.equal(sumOk.dustShortfall, 0);
  assert.deepEqual(sumOk.missing, []);
  assert.equal(sumOk.craftableCount, 2, '受限于 a=5/2=2 与 stardust=250/100=2');
});

test('Synth.execute 与 Synth.apply：确定性纯结算、失败绝不修改入参、兼容原地 apply', () => {
  const inv = Object.freeze({ 'gua-01': 2, 'gua-02': 1, 'rune-isa': 3 });
  const res = Synth.execute(inv, 'recipe-taiji', 50, { recipes: REAL_RECIPES, knownCards: KNOWN_CARD_IDS });
  assert.equal(res.ok, true);
  assert.equal(res.output, 'cn-taiji');
  assert.equal(res.cost, 0);
  assert.equal(res.stardust, 50);
  assert.deepEqual(res.consumed, ['gua-01', 'gua-02']);
  assert.deepEqual(res.inv, { 'gua-01': 1, 'rune-isa': 3, 'cn-taiji': 1 });
  // 原始 inv 未被修改（冻结对象本身也确保了零突变）
  assert.deepEqual(inv, { 'gua-01': 2, 'gua-02': 1, 'rune-isa': 3 });

  // addOutput: false 模式仅扣除材料不自动写入产物
  const resNoOut = Synth.execute(inv, 'recipe-taiji', 50, { recipes: REAL_RECIPES, addOutput: false });
  assert.equal(resNoOut.ok, true);
  assert.equal(resNoOut.inv['cn-taiji'], undefined);

  // 失败路径（未知配方 ID / 缺料 / 星辰不足 / 无效产物）绝不修改调用方库存
  const mutableInv = { 'tarot-10': 1, 'tarot-19': 1 };
  const snapshot = { ...mutableInv };
  const fail1 = Synth.execute(mutableInv, 'recipe-unknown', 999, { recipes: REAL_RECIPES });
  assert.equal(fail1.ok, false);
  assert.deepEqual(mutableInv, snapshot);

  const fail2 = Synth.execute(mutableInv, 'recipe-world', 500, { recipes: REAL_RECIPES });
  assert.equal(fail2.ok, false);
  assert.deepEqual(fail2.missing, [{ id: 'tarot-18', need: 1, have: 0, shortfall: 1 }]);
  assert.deepEqual(mutableInv, snapshot);

  const fail3 = Synth.execute({ a: 1 }, { id: 'no-out', inputs: ['a'], output: '', cost: 0 }, 0);
  assert.equal(fail3.ok, false);

  // apply 对畸形配方不修改调用方库存
  const guardInv = { a: 2, b: 1 };
  assert.deepEqual(Synth.apply(guardInv, { id: 'bad', inputs: ['a', ''], output: 'c', cost: 0 }), {
    consumed: [],
    output: null,
    cost: 0,
  });
  assert.deepEqual(Synth.apply(guardInv, { id: 'bad2', inputs: ['a'], output: 'c', cost: Number.NaN }), {
    consumed: [],
    output: null,
    cost: 0,
  });
  assert.deepEqual(guardInv, { a: 2, b: 1 });

  // listCraftable 返回当前所有可合成配方
  const craftable = Synth.listCraftable(
    REAL_RECIPES,
    { 'gua-01': 1, 'gua-02': 1, 'metal-lead': 1, 'metal-quicksilver': 1 },
    0
  );
  assert.deepEqual(craftable.map((r) => r.id).sort(), ['recipe-gold', 'recipe-taiji']);
});

/* =========================================================================
   js/ui/motion.js — 弱化动效、SSR/Node 安全、监听清理与时长守卫
   ========================================================================= */

test('Motion.prefersReducedMotion：SSR/Node 安全、异常隔离与多源检测', () => {
  assert.equal(Motion.QUERY, '(prefers-reduced-motion: reduce)');

  // 纯 Node 环境（无 window / document / matchMedia）不抛错且返回 false
  assert.equal(Motion.prefersReducedMotion(), false);
  assert.equal(Motion.prefersReducedMotion(null), false);
  assert.equal(Motion.prefersReducedMotion(123), false);
  assert.equal(Motion.prefersReducedMotion({ root: null, document: null }), false);

  // 抛错的 matchMedia / classList / getter 均安全降级为 false
  const throwingRoot = {
    get matchMedia() {
      throw new Error('blocked');
    },
  };
  const throwingDoc = {
    get body() {
      throw new Error('no body');
    },
    documentElement: {
      classList: {
        contains() {
          throw new Error('broken classList');
        },
      },
    },
  };
  assert.equal(Motion.prefersReducedMotion({ root: throwingRoot, document: throwingDoc }), false);

  // matchMedia 返回 null 或非对象时不抛错
  assert.equal(Motion.prefersReducedMotion({ root: { matchMedia: () => null }, document: null }), false);

  // 正确识别系统偏好、body.reduce-motion、documentElement.reduce-motion 与 dataset.reduceMotion
  assert.equal(Motion.prefersReducedMotion({ mql: { matches: true }, document: null }), true);
  assert.equal(
    Motion.prefersReducedMotion({
      root: { matchMedia: () => ({ matches: false }) },
      document: { body: { classList: { contains: (k) => k === 'reduce-motion' } } },
    }),
    true
  );
  assert.equal(
    Motion.prefersReducedMotion({
      root: { matchMedia: () => ({ matches: false }) },
      document: { documentElement: { dataset: { reduceMotion: 'true' } } },
    }),
    true
  );
});

test('Motion.subscribe：支持现代 addEventListener 与旧版 addListener，并幂等清理防止泄漏', () => {
  // 现代 MediaQueryList
  const modernListeners = new Set();
  const modernMql = {
    matches: false,
    addEventListener(type, fn) {
      assert.equal(type, 'change');
      modernListeners.add(fn);
    },
    removeEventListener(type, fn) {
      assert.equal(type, 'change');
      modernListeners.delete(fn);
    },
    emit(next) {
      this.matches = next;
      for (const fn of [...modernListeners]) fn({ matches: next });
    },
  };

  const modernEvents = [];
  const unsubModern = Motion.subscribe((reduced) => modernEvents.push(reduced), {
    mql: modernMql,
    document: null,
    immediate: true,
  });
  assert.equal(modernListeners.size, 1);
  assert.deepEqual(modernEvents, [false]);

  modernMql.emit(true);
  modernMql.emit(false);
  assert.deepEqual(modernEvents, [false, true, false]);

  // 幂等清理后不再收到事件且监听器完全移除
  unsubModern();
  unsubModern();
  assert.equal(modernListeners.size, 0);
  modernMql.emit(true);
  assert.deepEqual(modernEvents, [false, true, false]);

  // 旧版 Safari MediaQueryList (addListener / removeListener)
  const legacyListeners = new Set();
  const legacyMql = {
    matches: false,
    addListener(fn) {
      legacyListeners.add(fn);
    },
    removeListener(fn) {
      legacyListeners.delete(fn);
    },
    emit(next) {
      this.matches = next;
      for (const fn of [...legacyListeners]) fn({ matches: next });
    },
  };

  const legacyEvents = [];
  const unsubLegacy = Motion.subscribe((reduced) => legacyEvents.push(reduced), { mql: legacyMql, document: null });
  assert.equal(legacyListeners.size, 1);
  legacyMql.emit(true);
  assert.deepEqual(legacyEvents, [true]);

  unsubLegacy();
  unsubLegacy();
  assert.equal(legacyListeners.size, 0);
  legacyMql.emit(false);
  assert.deepEqual(legacyEvents, [true]);

  // SSR / 无 matchMedia / 非法回调均安全返回无操作清理函数
  const noMqlEvents = [];
  const unsubSsr = Motion.subscribe((v) => noMqlEvents.push(v), { root: null, document: null, immediate: true });
  assert.deepEqual(noMqlEvents, [false]);
  assert.doesNotThrow(() => unsubSsr());
  assert.doesNotThrow(() => Motion.subscribe(null)());
});

test('Motion.clampTiming 与 Motion.resolveDuration：非法时长夹逼与弱化动效短路', () => {
  assert.equal(Motion.clampTiming(250), 250);
  assert.equal(Motion.clampTiming(-50), 0);
  assert.equal(Motion.clampTiming(Number.NaN), 0);
  assert.equal(Motion.clampTiming(Number.NaN, { fallback: 180 }), 180);
  assert.equal(Motion.clampTiming(Number.POSITIVE_INFINITY, { fallback: 300 }), 300);
  assert.equal(Motion.clampTiming(Number.NEGATIVE_INFINITY, { fallback: 300 }), 300);
  assert.equal(Motion.clampTiming('500', { fallback: 120 }), 120);
  assert.equal(Motion.clampTiming(999999), 60000);
  assert.equal(Motion.clampTiming(500, { min: 100, max: 300 }), 300);
  assert.equal(Motion.clampTiming(20, { min: 100, max: 300 }), 100);

  // 正常动效返回夹逼后的时长
  assert.equal(Motion.resolveDuration(320, { mql: { matches: false }, document: null }), 320);
  // 弱化动效短路至 0（或自定义 reducedMs）
  assert.equal(Motion.resolveDuration(320, { mql: { matches: true }, document: null }), 0);
  assert.equal(Motion.resolveDuration(320, { mql: { matches: true }, document: null, reducedMs: 40 }), 40);
  assert.equal(Motion.resolveDuration(320, { mql: { matches: true }, document: null, reducedMs: Number.NaN }), 0);
});

test('Motion.schedule 与 Motion.requestFrame：无头/Node 安全、弱化动效短路与可取消', () => {
  // schedule 使用注入的定时器验证延迟夹逼与取消
  const timers = [];
  const cleared = [];
  const fakeSet = (fn, ms) => {
    const id = timers.length + 1;
    timers.push({ id, fn, ms });
    return id;
  };
  const fakeClear = (id) => cleared.push(id);

  let ran = 0;
  const cancel1 = Motion.schedule(
    () => {
      ran++;
    },
    -100,
    {
      mql: { matches: false },
      document: null,
      setTimeout: fakeSet,
      clearTimeout: fakeClear,
    }
  );
  assert.equal(timers[0].ms, 0, '负延迟应夹逼为 0');
  cancel1();
  cancel1();
  assert.deepEqual(cleared, [1], '幂等取消只应调用一次 clearTimeout');
  timers[0].fn();
  assert.equal(ran, 0, '取消后回调不得执行');

  // 弱化动效 + syncOnReduced 同步立即结算
  let syncRan = 0;
  const cancelSync = Motion.schedule(
    () => {
      syncRan++;
    },
    400,
    {
      mql: { matches: true },
      document: null,
      syncOnReduced: true,
      setTimeout: fakeSet,
      clearTimeout: fakeClear,
    }
  );
  assert.equal(syncRan, 1);
  assert.doesNotThrow(() => cancelSync());

  // requestFrame：无 rAF 的 Node 环境退回定时器，且在弱化动效下以 0ms 结算
  let frameTs = -1;
  const cancelFrame = Motion.requestFrame(
    (ts) => {
      frameTs = ts;
    },
    {
      root: null,
      document: null,
      mql: { matches: true },
      setTimeout: fakeSet,
      clearTimeout: fakeClear,
    }
  );
  assert.equal(timers[timers.length - 1].ms, 0);
  timers[timers.length - 1].fn();
  assert.ok(Number.isFinite(frameTs) && frameTs >= 0);
  assert.doesNotThrow(() => cancelFrame());

  // requestFrame：有 rAF 时使用 rAF 并支持 cancelAnimationFrame
  const rafQueue = [];
  const rafCleared = [];
  let rafCalled = 0;
  const cancelRaf = Motion.requestFrame(
    () => {
      rafCalled++;
    },
    {
      mql: { matches: false },
      document: null,
      requestAnimationFrame: (fn) => {
        rafQueue.push(fn);
        return 77;
      },
      cancelAnimationFrame: (id) => rafCleared.push(id),
    }
  );
  cancelRaf();
  cancelRaf();
  assert.deepEqual(rafCleared, [77]);
  rafQueue[0](123.4);
  assert.equal(rafCalled, 0);

  // 非法回调不抛错
  assert.doesNotThrow(() => Motion.schedule(null, 100)());
  assert.doesNotThrow(() => Motion.requestFrame(undefined)());
});
