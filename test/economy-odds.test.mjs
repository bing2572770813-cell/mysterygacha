import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { test } from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const Econ = require('../js/core/economy.js');
const OddsReport = require('../js/core/odds-report.js');
const Pool = require('../js/core/pool.js');
const Draw = require('../js/core/draw.js');

const econSrc = readFileSync(new URL('../js/core/economy.js', import.meta.url), 'utf8');
const oddsSrc = readFileSync(new URL('../js/core/odds-report.js', import.meta.url), 'utf8');
const data = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const pool = Pool.createPool(data);

test('UMD 与 CJS 导出：MysticaEconomy 与 MysticaOddsReport 挂载正常且常量已冻结', () => {
  const econFns = [
    'levelOdds',
    'setPackCost',
    'packCost',
    'newPity',
    'normalizePity',
    'advancePity',
    'settlePity',
    'urLimit',
    'expToNext',
    'totalExpForLevel',
    'levelFromExp',
    'tenPullFloors',
    'stardustFor',
    'expFor',
    'cardPrice',
    'chestFor',
    'chestRewardRange',
    'salvageDust',
  ];
  for (const fn of econFns) assert.equal(typeof Econ[fn], 'function', `缺少 Econ.${fn}`);
  assert.ok(Object.isFrozen(Econ.TIER_NAMES));
  assert.ok(Object.isFrozen(Econ.ODDS_START));
  assert.ok(Object.isFrozen(Econ.ODDS_LIMIT));
  assert.ok(Object.isFrozen(Econ.PITY));
  assert.ok(Object.isFrozen(Econ.STARDUST));
  assert.ok(Object.isFrozen(Econ.EXP));
  assert.ok(Object.isFrozen(Econ.SHOP));
  assert.ok(Object.isFrozen(Econ.SHOP.card));

  const oddsFns = ['buildPackReport', 'formatPct', 'normalizeWeights', 'effectiveRates', 'expectedValue'];
  for (const fn of oddsFns) assert.equal(typeof OddsReport[fn], 'function', `缺少 OddsReport.${fn}`);

  // 浏览器 UMD（存在 self）
  const withSelf = {};
  withSelf.self = withSelf;
  vm.runInNewContext(econSrc, withSelf);
  vm.runInNewContext(oddsSrc, withSelf);
  assert.ok(withSelf.MysticaEconomy);
  assert.ok(withSelf.MysticaOddsReport);
  assert.deepEqual([...withSelf.MysticaEconomy.levelOdds(12)], [...Econ.levelOdds(12)]);
  assert.equal(withSelf.MysticaOddsReport.formatPct(12.345), OddsReport.formatPct(12.345));

  // 浏览器 UMD（无 self，回退到 this）
  const withThis = {};
  vm.runInNewContext(econSrc, withThis);
  vm.runInNewContext(oddsSrc, withThis);
  assert.ok(withThis.MysticaEconomy);
  assert.ok(withThis.MysticaOddsReport);
});

test('economy: 等级概率曲线、查表复用、单调性与和为 100 不变量', () => {
  assert.strictEqual(Econ.levelOdds(1), Econ.levelOdds(1), '1..99 整数级应命中预计算表');
  assert.strictEqual(Econ.levelOdds(50), Econ.levelOdds(50));
  assert.strictEqual(Econ.levelOdds(99), Econ.levelOdds(99));

  let prev = Econ.levelOdds(1);
  for (let lv = 1; lv <= 120; lv++) {
    const cur = Econ.levelOdds(lv);
    assert.equal(cur.length, 5);
    assert.ok(Object.isFrozen(cur));
    const sum = cur.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 100) < 1e-12, `Lv.${lv} 概率和漂移: ${sum}`);
    assert.equal(cur[1], Econ.ODDS_START[1], 'R 档概率固定为 30%');
    if (lv > 1) {
      assert.ok(cur[0] <= prev[0] + 1e-12, 'N 档随等级递减');
      assert.ok(cur[2] >= prev[2] - 1e-12, 'SR 档随等级递增');
      assert.ok(cur[3] >= prev[3] - 1e-12, 'SSR 档随等级递增');
      assert.ok(cur[4] >= prev[4] - 1e-12, 'UR 档随等级递增');
    }
    prev = cur;
  }

  // 小数等级平滑插值且不返回 NaN
  const mid = Econ.levelOdds(10.5);
  assert.ok(mid[2] > Econ.levelOdds(10)[2] && mid[2] < Econ.levelOdds(11)[2]);
  assert.ok(Math.abs(mid.reduce((a, b) => a + b, 0) - 100) < 1e-12);

  // 极大有限等级逼近上限且保持和为 100
  const huge = Econ.levelOdds(1e308);
  assert.deepEqual([...huge], [...Econ.ODDS_LIMIT]);
});

test('economy: 经验曲线、totalExpForLevel O(1) 闭式与 chestRewardRange O(1) 汇总精确一致', () => {
  let accExp = 0;
  for (let lv = 1; lv <= 150; lv++) {
    assert.equal(Econ.totalExpForLevel(lv), accExp, `Lv.${lv} 累计经验闭式不一致`);
    if (lv <= Econ.MAX_LEVEL) {
      const state = Econ.levelFromExp(accExp);
      assert.equal(state.level, lv);
      assert.equal(state.exp, 0);
      assert.equal(state.need, Econ.expToNext(lv));
      if (lv < Econ.MAX_LEVEL) {
        const justBefore = Econ.levelFromExp(accExp + Econ.expToNext(lv) - 1);
        assert.equal(justBefore.level, lv);
        assert.equal(justBefore.exp, Econ.expToNext(lv) - 1);
      }
    }
    accExp += Econ.expToNext(lv);
  }

  // 小数经验向下取整，避免浮点余数漂移
  const frac = Econ.levelFromExp(Econ.expToNext(1) + 5.9);
  assert.equal(frac.level, 2);
  assert.equal(frac.exp, 5);

  // chestRewardRange 与逐级累加严格一致
  const ranges = [
    [0, 1],
    [1, 5],
    [1, 10],
    [4, 5],
    [5, 10],
    [3, 27],
    [10, 99],
  ];
  for (const [from, to] of ranges) {
    let dust = 0;
    let packs = 0;
    for (let lv = from + 1; lv <= to; lv++) {
      const c = Econ.chestFor(lv);
      dust += c.stardust;
      packs += c.pack;
    }
    assert.deepEqual(Econ.chestRewardRange(from, to), { stardust: dust, packs });
  }
  assert.deepEqual(Econ.chestRewardRange(10, 10), { stardust: 0, packs: 0 });
  assert.deepEqual(Econ.chestRewardRange(20, 5), { stardust: 0, packs: 0 });
});

test('economy: packCost 与 salvageDust 纯度、多种查表方式与零修改保证', () => {
  assert.equal(Econ.packCost('ten'), Econ.SHOP.random);
  assert.equal(Econ.packCost('random'), Econ.SHOP.random);
  assert.equal(Econ.packCost('rare'), Econ.SHOP.rare);
  assert.equal(Econ.packCost('set:set-metals', pool), Econ.setPackCost(pool.set('set-metals').ids.length));
  assert.equal(Econ.packCost('set:custom', 35), 150);
  assert.equal(Econ.packCost('set:unknown', pool), 60);
  assert.equal(Econ.packCost(null, 80), 200);

  const nId = pool.byTier[0][0];
  const srId = pool.byTier[2][0];
  const urId = pool.byTier[4][0];
  const inv = { [nId]: 3, [srId]: 1, [urId]: 2, 'unknown-card': 99 };
  const snapshot = JSON.stringify(inv);
  const expectedDust = (3 - 1) * Econ.STARDUST[0] + (2 - 1) * Econ.STARDUST[4];

  assert.equal(Econ.salvageDust(inv, pool), expectedDust);
  assert.equal(
    Econ.salvageDust(inv, (id) => pool.tierIndex(id)),
    expectedDust
  );
  const tierMap = new Map([
    [nId, 0],
    [srId, 2],
    [urId, 4],
  ]);
  assert.equal(Econ.salvageDust(inv, tierMap), expectedDust);
  assert.equal(JSON.stringify(inv), snapshot, 'salvageDust 不得修改入参库存');

  // 忽略小数尾部、负数、NaN、Infinity、字符串与原型链继承键
  const proto = { [urId]: 50 };
  const polluted = Object.create(proto);
  polluted[nId] = 2.9;
  polluted[srId] = -5;
  polluted['bad-nan'] = Number.NaN;
  polluted['bad-inf'] = Number.POSITIVE_INFINITY;
  polluted['bad-str'] = '10';
  assert.equal(Econ.salvageDust(polluted, pool), Econ.STARDUST[0]);
  assert.equal(Econ.salvageDust(null, pool), 0);
  assert.equal(Econ.salvageDust([5, 5], pool), 0);
  assert.equal(Econ.salvageDust(inv, null), 0);
});

test('economy: 畸形输入、超大数值与原型污染全面防御', () => {
  // 原型链键与非整数键查表必须返回 0，绝不泄漏 Array.prototype 方法或属性
  const badKeys = [
    'toString',
    'valueOf',
    'length',
    'constructor',
    '__proto__',
    'push',
    '0',
    '4',
    1.5,
    -1,
    5,
    99,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    null,
    undefined,
    {},
    [],
    true,
  ];
  for (const k of badKeys) {
    assert.equal(Econ.stardustFor(k), 0, `stardustFor(${String(k)}) 应为 0`);
    assert.equal(Econ.expFor(k), 0, `expFor(${String(k)}) 应为 0`);
    assert.equal(Econ.cardPrice(k), 0, `cardPrice(${String(k)}) 应为 0`);
  }

  // 保底函数面对非对象输入不抛错
  for (const badPity of [null, undefined, 0, 'bad', true, []]) {
    assert.deepEqual(Econ.normalizePity(badPity), { sr: 0, ssr: 0, ur: 0, urSeen: false });
    assert.equal(Econ.urLimit(badPity), Econ.PITY.urFirst);
    assert.equal(Econ.advancePity(badPity), 0);
    const settled = Econ.settlePity(badPity, 4);
    assert.deepEqual(settled, { sr: 0, ssr: 0, ur: 0, urSeen: true });
  }

  // 原型继承的保底字段不得生效
  const inheritedPity = Object.create({ sr: 9, ssr: 49, ur: 49, urSeen: true });
  assert.equal(Econ.urLimit(inheritedPity), Econ.PITY.urFirst);
  assert.deepEqual(Econ.normalizePity(inheritedPity), { sr: 0, ssr: 0, ur: 0, urSeen: false });
  assert.equal(Econ.advancePity(inheritedPity), 0);
  assert.deepEqual({ sr: inheritedPity.sr, ssr: inheritedPity.ssr, ur: inheritedPity.ur }, { sr: 1, ssr: 1, ur: 1 });

  // settlePity 拒绝字符串/NaN/Infinity tierIndex，不误清计数器
  const p = { sr: 7, ssr: 20, ur: 30, urSeen: false };
  for (const badTier of [
    '4',
    '2',
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    null,
    undefined,
    {},
    true,
  ]) {
    Econ.settlePity(p, badTier);
    assert.deepEqual(p, { sr: 7, ssr: 20, ur: 30, urSeen: false });
  }

  // 超大有限数值不溢出为 Infinity
  assert.ok(Number.isSafeInteger(Econ.expToNext(1e200)));
  assert.ok(Number.isSafeInteger(Econ.totalExpForLevel(1e200)));
  assert.ok(Number.isSafeInteger(Econ.chestFor(1e308).stardust));
  assert.ok(Number.isSafeInteger(Econ.chestRewardRange(0, 1e200).stardust));
  assert.ok(Number.isSafeInteger(Econ.levelFromExp(1e308).exp));
});

test('odds-report: formatPct 负零归一、位数夹逼与非有限值兜底', () => {
  assert.equal(OddsReport.formatPct(14.5), '14.50%');
  assert.equal(OddsReport.formatPct(14.5, 0), '15%');
  assert.equal(OddsReport.formatPct(14.5, 4), '14.5000%');
  assert.equal(OddsReport.formatPct(-0, 2), '0.00%');
  assert.equal(OddsReport.formatPct(-1e-12, 2), '0.00%');
  assert.equal(OddsReport.formatPct(-0.0001, 2), '0.00%');
  assert.equal(OddsReport.formatPct(-0.01, 2), '-0.01%');
  assert.equal(OddsReport.formatPct(12.3, 999), OddsReport.formatPct(12.3, 20));
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, null, undefined, '50', {}]) {
    assert.equal(OddsReport.formatPct(bad, 2), '0.00%');
  }
  assert.equal(OddsReport.formatPct(50, -3), '50.00%');
  assert.equal(OddsReport.formatPct(50, 1.5), '50.00%');
});

test('odds-report: normalizeWeights 补偿求和精度、缺席档位剔除与全零权重安全', () => {
  // 单一有效档位精确为 100，无浮点误差
  assert.deepEqual(OddsReport.normalizeWeights([0, 0, 14, 0, 0]), [0, 0, 100, 0, 0]);
  assert.deepEqual(
    OddsReport.normalizeWeights([51, 30, 14, 4, 1], [false, false, false, false, true]),
    [0, 0, 0, 0, 100]
  );

  // 全零 / 负数 / NaN / Infinity / null 权重返回全 0，绝不出现 NaN
  for (const bad of [
    null,
    undefined,
    [],
    [0, 0, 0, 0, 0],
    [-1, -2, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY],
  ]) {
    const res = OddsReport.normalizeWeights(bad);
    assert.ok(res.every((v) => v === 0));
  }

  // 极端量级差异下的补偿求和稳定性
  const skewed = OddsReport.normalizeWeights([1e12, 1, 1, 1, 1]);
  const sum = skewed.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 100) < 1e-11, `补偿求和偏离 100: ${sum}`);
  assert.ok(skewed[1] > 0 && Number.isFinite(skewed[1]));
});

test('odds-report: effectiveRates 保底等效出率数学精度、单调性与各卡包覆盖', () => {
  // 截断几何分布公式校验：1 / ((1 - (1 - p)^N) / p)
  const lv1 = Econ.levelOdds(1);
  const caps = { sr: 10, ssr: 50, ur: 80 };
  const eff = OddsReport.effectiveRates(lv1, caps);
  assert.equal(eff.length, 5);
  const sum = eff.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 100) < 1e-12, `等效概率和偏离 100: ${sum}`);

  const pUr = lv1[4] / 100;
  const expectedUr = (1 / ((1 - (1 - pUr) ** 80) / pUr)) * 100;
  assert.ok(Math.abs(eff[4] - expectedUr) < 1e-11, `UR 等效出率误差过大: ${eff[4]} vs ${expectedUr}`);

  const pSsrPlus = (lv1[3] + lv1[4]) / 100;
  const expectedSsrPlus = (1 / ((1 - (1 - pSsrPlus) ** 50) / pSsrPlus)) * 100;
  assert.ok(Math.abs(eff[3] + eff[4] - expectedSsrPlus) < 1e-11);

  const pSrPlus = (lv1[2] + lv1[3] + lv1[4]) / 100;
  const expectedSrPlus = (1 / ((1 - (1 - pSrPlus) ** 10) / pSrPlus)) * 100;
  assert.ok(Math.abs(eff[2] + eff[3] + eff[4] - expectedSrPlus) < 1e-11);

  // 保底严格抬升 UR / SSR+ / SR+ 综合出率
  assert.ok(eff[4] > lv1[4]);
  assert.ok(eff[3] + eff[4] > lv1[3] + lv1[4]);
  assert.ok(eff[2] + eff[3] + eff[4] > lv1[2] + lv1[3] + lv1[4]);

  // 极小 p（1e-10）不发生有效数字抵消
  const tiny = OddsReport.effectiveRates([99, 1, 0, 0, 1e-10], { sr: 10, ssr: 50, ur: 80 });
  assert.ok(Math.abs(tiny[4] - 100 / 80) < 1e-6, `极小 p 下 UR 应趋近 1/80: ${tiny[4]}`);
  assert.ok(Math.abs(tiny.reduce((a, b) => a + b, 0) - 100) < 1e-12);

  // 缺席档位（如埃及套装仅含 SR/UR）缺席档位恒为 0 且合计 100
  const egyptMask = pool.packPresent('set:set-egypt');
  const egyptEff = OddsReport.effectiveRates(lv1, caps, egyptMask);
  for (let t = 0; t < 5; t++) {
    if (!egyptMask[t]) assert.equal(egyptEff[t], 0);
    else assert.ok(egyptEff[t] > 0);
  }
  assert.ok(Math.abs(egyptEff.reduce((a, b) => a + b, 0) - 100) < 1e-12);

  // 空包 / 全零权重返回全 0
  assert.deepEqual(OddsReport.effectiveRates([0, 0, 0, 0, 0], caps), [0, 0, 0, 0, 0]);
  assert.deepEqual(OddsReport.effectiveRates(lv1, caps, [false, false, false, false, false]), [0, 0, 0, 0, 0]);
});

test('odds-report: expectedValue 数学精度与异常输入兜底', () => {
  const lv1 = Econ.levelOdds(1);
  const ev = OddsReport.expectedValue(lv1, Econ);
  const manualDust = (51 * 1 + 30 * 2 + 14 * 5 + 4 * 20 + 1 * 100) / 100;
  const manualExp = (51 * 6 + 30 * 10 + 14 * 25 + 4 * 60 + 1 * 200) / 100;
  assert.ok(Math.abs(ev.stardust - manualDust) < 1e-12);
  assert.ok(Math.abs(ev.exp - manualExp) < 1e-12);

  // 传入 report.tiers 与传入 odds 数组结果完全一致
  const report = OddsReport.buildPackReport(pool, Econ, Draw, {
    kind: 'base',
    level: 1,
    pity: Econ.newPity(),
    owned: {},
  });
  assert.ok(Math.abs(report.expectedValue.stardust - manualDust) < 1e-12);
  assert.ok(Math.abs(report.expectedValue.exp - manualExp) < 1e-12);

  // 缺省 econ 回退内置表；空数组与全零权重返回 { stardust: 0, exp: 0 }
  assert.ok(Math.abs(OddsReport.expectedValue(lv1, null).stardust - manualDust) < 1e-12);
  assert.deepEqual(OddsReport.expectedValue([], Econ), { stardust: 0, exp: 0 });
  assert.deepEqual(OddsReport.expectedValue(null, Econ), { stardust: 0, exp: 0 });
  assert.deepEqual(OddsReport.expectedValue([0, 0, 0, Number.NaN, -5], Econ), { stardust: 0, exp: 0 });
});

test('odds-report: 空卡池、全零权重、畸形保底/库存与原型污染均安全且确定性一致', () => {
  // 1. 空卡池与 null 依赖不抛错
  const emptyPool = Pool.createPool({ cards: [], sets: [] });
  for (const r of [
    OddsReport.buildPackReport(emptyPool, Econ, Draw, { kind: 'base', level: 1 }),
    OddsReport.buildPackReport(null, null, null, null),
    OddsReport.buildPackReport(pool, Econ, Draw, {
      kind: 'set:no-such-set',
      level: Number.NaN,
      pity: null,
      owned: null,
    }),
  ]) {
    assert.deepEqual(r.tiers, []);
    assert.equal(r.totalCards, 0);
    assert.equal(r.ownedCards, 0);
    assert.equal(r.missingCards, 0);
    assert.deepEqual(r.effectiveRates, [0, 0, 0, 0, 0]);
    assert.deepEqual(r.expectedValue, { stardust: 0, exp: 0 });
    assert.ok(Number.isFinite(r.pityLeft.sr) && r.pityLeft.sr >= 0);
    assert.ok(Number.isFinite(r.pityLeft.ssr) && r.pityLeft.ssr >= 0);
    assert.ok(Number.isFinite(r.pityLeft.ur) && r.pityLeft.ur >= 0);
  }

  // 2. 全零权重与不一致模拟卡池（对缺席档位返回了非零权重）
  const zeroWeightPool = {
    TIERS: ['N', 'R', 'SR', 'SSR', 'UR'],
    groupsOf: () => [['c1'], [], ['c2'], [], []],
    weights: () => [0, 0, 0, 0, 0],
    card: (id) => ({ id, name_cn: id, rarity: id === 'c1' ? 'N' : 'SR', system: 'test' }),
  };
  const rz = OddsReport.buildPackReport(zeroWeightPool, Econ, Draw, { kind: 'base', level: 1 });
  assert.equal(rz.tiers.length, 2);
  assert.ok(rz.tiers.every((t) => t.pct === 0 && t.limitPct === 0 && t.effectivePct === 0));

  const inconsistentPool = {
    ...zeroWeightPool,
    weights: () => [50, 30, 20, 10, 5], // R/SSR/UR 无卡却有权重，应按现存档位重新归一
  };
  const ri = OddsReport.buildPackReport(inconsistentPool, Econ, Draw, { kind: 'base', level: 1 });
  const sumI = ri.tiers.reduce((a, t) => a + t.pct, 0);
  assert.ok(Math.abs(sumI - 100) < 1e-12, `剔除缺席档位后应归一到 100: ${sumI}`);

  // 3. 原型污染的 owned 与 pity 不得影响报告，且不修改调用方对象
  const firstId = pool.byTier[0][0];
  const ownedProto = { [firstId]: 99 };
  const owned = Object.create(ownedProto);
  owned[pool.byTier[1][0]] = Number.POSITIVE_INFINITY;
  owned[pool.byTier[2][0]] = -3;
  owned[pool.byTier[3][0]] = Number.NaN;
  owned[pool.byTier[4][0]] = 2.7;

  const pityProto = { sr: 9, ssr: 49, ur: 49, urSeen: true };
  const pity = Object.create(pityProto);
  pity.sr = -5;
  pity.ssr = Number.NaN;
  pity.ur = Number.POSITIVE_INFINITY;

  const opts = { kind: 'base', level: 12, pity, owned };
  const r1 = OddsReport.buildPackReport(pool, Econ, Draw, opts);
  const r2 = OddsReport.buildPackReport(pool, Econ, Draw, opts);
  assert.deepEqual(r1, r2, '相同输入必须产出完全确定性的报告');

  // 仅 UR 的自有合法数量 2.7 -> 2 被计入 ownedCards
  assert.equal(r1.ownedCards, 1);
  const urCard = r1.tiers[0].cards.find((c) => c.id === pool.byTier[4][0]);
  assert.equal(urCard.owned, true);
  assert.equal(urCard.count, 2);
  assert.equal(r1.urSeen, false, '不得读取原型链上的 urSeen');
  assert.deepEqual(r1.pityLeft, { sr: Econ.PITY.sr, ssr: Econ.PITY.ssr, ur: Econ.PITY.urFirst });

  // 不修改入参 pity
  assert.equal(pity.sr, -5);
  assert.ok(Number.isNaN(pity.ssr));
  assert.equal(pity.ur, Number.POSITIVE_INFINITY);
});

test('性能基准：高频 economy 查表与 buildPackReport 快照构造满足低延迟要求', () => {
  const owned = {};
  for (let i = 0; i < 400; i++) owned[data.cards[i].id] = 1 + (i % 3);
  const pity = { sr: 4, ssr: 18, ur: 33, urSeen: true };

  // 预热
  for (let i = 0; i < 50; i++) {
    Econ.levelOdds((i % 99) + 1);
    Econ.levelFromExp(i * 1000);
    OddsReport.buildPackReport(pool, Econ, Draw, { kind: 'set:set-metals', level: 20, pity, owned });
  }

  const t0 = performance.now();
  let acc = 0;
  for (let i = 0; i < 100000; i++) {
    acc += Econ.levelOdds((i % 99) + 1)[4];
    acc += Econ.totalExpForLevel((i % 99) + 1);
    acc += Econ.chestRewardRange(1, (i % 99) + 1).stardust;
  }
  const econMs = performance.now() - t0;
  assert.ok(acc > 0);
  assert.ok(econMs < 250, `100k economy 查表过慢: ${econMs.toFixed(1)}ms`);

  const t1 = performance.now();
  let totalCards = 0;
  for (let i = 0; i < 200; i++) {
    const rep = OddsReport.buildPackReport(pool, Econ, Draw, { kind: 'base', level: 25, pity, owned });
    totalCards += rep.totalCards;
  }
  const repMs = performance.now() - t1;
  assert.equal(totalCards, 200 * pool.size);
  assert.ok(repMs < 500, `200 次 800 卡全量报告过慢: ${repMs.toFixed(1)}ms`);
});
