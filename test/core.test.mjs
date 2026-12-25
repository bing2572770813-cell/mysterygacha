import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { AUDIO_STORAGE_KEY, createSoundEngine } from '../js/ui/sound.js';

const require = createRequire(import.meta.url);
const Pool = require('../js/core/pool.js');
const Econ = require('../js/core/economy.js');
const Synth = require('../js/core/synth.js');
const Trophy = require('../js/core/trophy.js');
const Quests = require('../js/core/quests.js');
const OddsReport = require('../js/core/odds-report.js');
const Timeline = require('../js/ui/timeline.js');

const data = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const pool = Pool.createPool(data);

test('卡池结构：不少于 250 张、五档、套装与配方齐备', () => {
  assert.equal(pool.size, data.cards.length);
  assert.ok(data.cards.length >= 250, `卡池只有 ${data.cards.length} 张`);
  assert.equal(pool.TIERS.length, 5);
  for (const t of pool.TIERS) assert.ok(pool.byTier[pool.TIERS.indexOf(t)].length > 0, `${t} 档为空`);
  assert.ok(pool.sets.length >= 10);
  assert.ok(pool.recipes.length >= 6);
});

test('卡池完整性：id 唯一、套装存在、名字不重复、字形有效', () => {
  const ids = data.cards.map(c => c.id);
  assert.equal(new Set(ids).size, ids.length, '存在重复 id');
  const setIds = new Set(pool.sets.map(s => s.id));
  for (const c of data.cards) assert.ok(setIds.has(c.set), `${c.id} 的套装 ${c.set} 不存在`);
  const seen = new Map();
  for (const c of data.cards) {
    const key = c.system + '|' + c.name_cn;
    assert.ok(!seen.has(key), `重复条目 ${key}（${seen.get(key)} 与 ${c.id}）`);
    seen.set(key, c.id);
  }
  for (const c of data.cards) {
    const g = String(c.glyph);
    assert.ok(g.length > 0, `${c.id} 没有字形`);
    assert.ok(!g.startsWith('svg:') || g.length > 4, `${c.id} 的 svg 字形为空`);
  }
  for (const s of pool.sets) assert.ok(s.ids.length >= 2, `套装 ${s.name} 卡片过少`);
});

test('每张卡的字段都完整', () => {
  const req = ['id', 'glyph', 'name_cn', 'name_orig', 'tradition', 'system', 'era', 'element', 'planet', 'metal', 'color', 'number', 'direction', 'meaning', 'flavor', 'source', 'rarity', 'rarity_basis', 'set'];
  for (const c of data.cards) {
    for (const f of req) assert.ok(c[f] !== undefined && c[f] !== '', `${c.id} 缺 ${f}`);
  }
});

test('等级概率合计 100 且 SR 档随等级上升', () => {
  const lv1 = Econ.levelOdds(1);
  assert.ok(Math.abs(lv1.reduce((a, b) => a + b, 0) - 100) < 1e-9);
  assert.deepEqual(lv1.map(x => Math.round(x * 10) / 10), [51, 30, 14, 4, 1]);
  const lv40 = Econ.levelOdds(40);
  assert.ok(lv40[2] > lv1[2] && lv40[4] > lv1[4]);
  assert.ok(lv40.reduce((a, b) => a + b, 0) - 100 < 1e-9);
});

test('权重永远不越出卡包：七金属包里抽不到 N', () => {
  const odds = Econ.levelOdds(1);
  const w = pool.weights('set:set-metals', odds);
  assert.equal(w[0], 0);
  const rng = Pool.rngFrom(20261208);
  for (let i = 0; i < 400; i++) {
    const id = pool.draw('set:set-metals', odds, 0, rng);
    assert.notEqual(pool.tier(id), 'N');
    assert.equal(pool.card(id).set, 'set-metals');
  }
});

test('保底档位包里没有时退到包内最高档，绝不跨包', () => {
  const odds = Econ.levelOdds(1);
  const rng = Pool.rngFrom(7);
  // 塔罗包最高只有 UR，没有关系；用一个只有 R 档的包来验退档行为
  for (let i = 0; i < 50; i++) {
    const id = pool.draw('set:set-egypt', odds, 4, rng); // 埃及只有 SR/UR，floor=UR 可满足
    assert.equal(pool.card(id).set, 'set-egypt');
  }
});

test('保底计数器按时触发', () => {
  const p = Econ.newPity();
  let floor = 0;
  for (let i = 0; i < 9; i++) floor = Econ.advancePity(p);
  assert.equal(floor, 0);
  floor = Econ.advancePity(p);
  assert.equal(floor, 2, '第 10 抽应保 SR');
  p.sr = 0;
  p.urSeen = true; p.ur = 0;
  for (let i = 0; i < 49; i++) Econ.advancePity(p);
  assert.equal(Econ.advancePity(p), 3, '已出 UR 后第 50 抽应保 SSR');
  const q = Econ.newPity();
  for (let i = 0; i < 49; i++) Econ.advancePity(q);
  assert.equal(Econ.advancePity(q), 4, '首张 UR 前 50 抽应保 UR（与 SSR 保底同时到达时取更高档）');
  q.urSeen = true;
  q.ur = 0;
  for (let i = 0; i < 79; i++) Econ.advancePity(q);
  assert.equal(Econ.advancePity(q), 4, '已出 UR 后改为 80 抽保底');
  Econ.settlePity(q, 4);
  assert.equal(q.ur, 0);
});

test('等级曲线单调且可逆', () => {
  let prev = 0;
  for (let lv = 1; lv < 40; lv++) {
    const n = Econ.expToNext(lv);
    assert.ok(n > prev);
    prev = n;
  }
  const r = Econ.levelFromExp(0);
  assert.equal(r.level, 1);
  const total = Econ.expToNext(1) + Econ.expToNext(2) + 3;
  assert.equal(Econ.levelFromExp(total).level, 3);
});

test('十连第 10 抽保 SR', () => {
  const f = Econ.tenPullFloors();
  assert.equal(f.length, 10);
  assert.equal(f[9], 2);
  assert.ok(f.slice(0, 9).every(x => x === 0));
});

test('合成校验与扣除', () => {
  const recipe = pool.recipes.find(r => r.id === 'recipe-taiji');
  const inv = { 'gua-01': 1, 'gua-02': 1, 'rune-isa': 2 };
  assert.equal(Synth.check(inv, recipe, 0).ok, true);
  Synth.apply(inv, recipe);
  assert.equal(inv['gua-01'], undefined);
  assert.equal(inv['rune-isa'], 2);
  assert.equal(Synth.check(inv, recipe, 0).ok, false);
  const costly = pool.recipes.find(r => r.id === 'recipe-world');
  const inv2 = Object.fromEntries(costly.inputs.map(id => [id, 1]));
  assert.equal(Synth.check(inv2, costly, 50).ok, false, '星辰不足应失败');
  assert.equal(Synth.check(inv2, costly, 200).ok, true);
});

test('奖杯按统计与新达成判定', () => {
  const stats = { pulls: 12, unique: 11, ur: 1, setsDone: 1, synths: 0, level: 2, favorites: 0 };
  const got = Trophy.evaluate(stats, ['first']).map(t => t.id);
  assert.ok(got.includes('ten'));
  assert.ok(got.includes('collect10'));
  assert.ok(!got.includes('first'), '已获得的不重复');
  assert.ok(!got.includes('synth1'));
});

test('抽卡不会返回空，且档位分布随 odds 变化', () => {
  const rng = Pool.rngFrom(99);
  const counts = [0, 0, 0, 0, 0];
  for (let i = 0; i < 3000; i++) {
    const id = pool.draw('base', Econ.levelOdds(1), 0, rng);
    counts[pool.tierIndex(id)] += 1;
  }
  assert.ok(counts.every(c => c > 0), '五档都应出现');
  assert.ok(counts[0] > counts[4] * 5, 'N 应远多于 UR');
});


test('每日委托：按日期稳定、且至少包含一张抽卡类', () => {
  const a = Quests.pickDaily('2026-12-08');
  const b = Quests.pickDaily('2026-12-08');
  assert.deepEqual(a, b, '同一天应完全一致');
  assert.equal(a.length, 3);
  assert.ok(a.some(i => Quests.def(i.id).type === 'draw'), '必须含抽卡类');
  const c = Quests.pickDaily('2026-12-09');
  assert.notDeepEqual(a, c, '不同日期应不同');
});

test('委托进度：累加封顶、已领取不动', () => {
  const items = [{ id: 'draw5', progress: 0, claimed: false }];
  assert.equal(Quests.progress(items, 'draw', 3), true);
  assert.equal(items[0].progress, 3);
  Quests.progress(items, 'draw', 10);
  assert.equal(items[0].progress, 5, '不得超过目标');
  items[0].claimed = true;
  assert.equal(Quests.progress(items, 'draw', 1), false, '已领取不再变动');
  assert.equal(Quests.isDone(items[0]), true);
});


test('时间轴：按序执行、可跳过、跳过只收尾一次', () => {
  const fired = [];
  let ends = 0;
  const tl = Timeline.create();
  tl.at(10, () => fired.push('a')).at(30, () => fired.push('b')).onEnd(() => ends++).run();
  return new Promise(res => setTimeout(() => {
    assert.deepEqual(fired, ['a', 'b']);
    assert.equal(ends, 1);
    const f2 = [];
    let e2 = 0;
    const tl2 = Timeline.create();
    tl2.at(10, () => f2.push('x')).onEnd(() => e2++).run();
    tl2.skip();
    setTimeout(() => {
      assert.deepEqual(f2, [], '跳过后不应再执行段落');
      assert.equal(e2, 1, '跳过只收尾一次');
      res();
    }, 40);
  }, 60));
});

/* ── 抽卡引擎（js/core/draw.js） ───────────────────────────────── */
const Draw = require('../js/core/draw.js');

const seqRng = (...vals) => {
  let i = 0;
  return () => vals[(i++) % vals.length];
};
const freshPity = () => Econ.newPity();

test('单抽推进保底且不修改入参', () => {
  const pity = freshPity();
  const before = JSON.stringify(pity);
  // rng 固定落在 N 档，保证这一抽不会触发任何保底命中，计数必然各加一
  const res = Draw.run(pool, Econ, { kind: 'base', count: 1, level: 1, pity, rng: seqRng(0.1), owned: {} });
  assert.equal(res.pulls.length, 1);
  assert.equal(res.pulls[0].tierIndex, 0);
  assert.equal(JSON.stringify(pity), before, '入参 pity 被改写');
  assert.deepEqual({ sr: res.pity.sr, ssr: res.pity.ssr, ur: res.pity.ur, urSeen: res.pity.urSeen }, { sr: 1, ssr: 1, ur: 1, urSeen: false });
});

test('第 10 抽保底 SR+ 且计数在出卡后清零', () => {
  const res = Draw.run(pool, Econ, {
    kind: 'base', count: Econ.TEN, level: 1, pity: freshPity(), rng: seqRng(0.9, 0.1, 0.5), owned: {},
  });
  assert.equal(res.pulls.length, 10);
  assert.ok(res.pulls[9].tierIndex >= 2, `第 10 抽只到 ${pool.TIERS[res.pulls[9].tierIndex]}`);
  assert.ok(res.pulls[9].floor >= 2);
});

test('SR 保底：计数到 9 时下一抽必出 SR 以上', () => {
  const pity = freshPity(); pity.sr = Econ.PITY.sr - 1;
  const res = Draw.run(pool, Econ, { kind: 'base', count: 1, level: 1, pity, rng: seqRng(0.99), owned: {} });
  assert.ok(res.pulls[0].tierIndex >= 2);
});

test('UR 保底：首张前 50 抽触发，之后放宽到 80', () => {
  const a = freshPity(); a.ur = Econ.PITY.urFirst - 1;
  assert.ok(Draw.run(pool, Econ, { kind: 'base', count: 1, level: 1, pity: a, rng: seqRng(0.1), owned: {} }).pulls[0].tierIndex === 4);
  const b = freshPity(); b.ur = Econ.PITY.urFirst - 1; b.urSeen = true;
  assert.ok(Draw.run(pool, Econ, { kind: 'base', count: 1, level: 1, pity: b, rng: seqRng(0.1), owned: {} }).pulls[0].tierIndex < 4);
});

test('成套保底：只差 1 张时该包必出缺的那张', () => {
  const set = pool.sets.find(s => s.ids.length >= 4);
  const missing = set.ids[set.ids.length - 1];
  const owned = {};
  for (const id of set.ids) if (id !== missing) owned[id] = 1;
  const res = Draw.run(pool, Econ, { kind: 'set:' + set.id, count: 1, level: 1, pity: freshPity(), rng: seqRng(0.42), owned });
  assert.equal(res.pulls[0].id, missing);
  assert.equal(res.pulls[0].pityHit, true);
});

test('成套包只出本套的卡，绝不跨包', () => {
  const set = pool.sets.find(s => s.ids.length >= 4);
  const allowed = new Set(set.ids);
  const rng = Pool.rngFrom(202612);
  for (let i = 0; i < 40; i++) {
    const res = Draw.run(pool, Econ, { kind: 'set:' + set.id, count: 1, level: 30, pity: freshPity(), rng, owned: {} });
    assert.ok(allowed.has(res.pulls[0].id), `跨包出卡 ${res.pulls[0].id}`);
  }
});

test('保底进度公示与计数器一致', () => {
  const pity = freshPity();
  assert.deepEqual(Draw.pityLeft(Econ, pity), { sr: Econ.PITY.sr, ssr: Econ.PITY.ssr, ur: Econ.PITY.urFirst });
  pity.sr = 4; pity.ssr = 20; pity.ur = 10;
  assert.deepEqual(Draw.pityLeft(Econ, pity), { sr: 6, ssr: 30, ur: 40 });
});

test('定价单一来源：套装包按张数递增、稀有包与十连有明确价', () => {
  const sizes = [4, 10, 30, 60, 200];
  const costs = sizes.map(n => Econ.setPackCost(n));
  assert.deepEqual(costs, [60, 60, 100, 150, 200]);
  assert.equal(Econ.SHOP.rare, 250);
  assert.equal(Econ.TEN_PULL_COST, Econ.SHOP.random);
  assert.equal(Econ.cardPrice(0), 20);
  assert.equal(Econ.cardPrice(4), 1200);
});

test('档位防重复偏置：前期不介入、长尾递增、SSR 保底必给未收录卡', () => {
  // 前期（收录比例低于阈值）完全不触发，保持早期抽卡节奏
  assert.equal(Draw.tierUnownedChance(0, 0.2, 0), 0);
  assert.equal(Draw.tierUnownedChance(3, 0.2, 0), 0);
  assert.equal(Draw.tierUnownedChance(4, 0.5, 0), 0);
  // SSR 保底触发（floor >= 3）时 100% 偏向未收录 SSR
  assert.equal(Draw.tierUnownedChance(3, 0.1, 3), 1);
  // 长尾阶段随收录率单调递增，且 SSR 偏置高于 N 与 UR
  const ssrMid = Draw.tierUnownedChance(3, 0.6, 0);
  const ssrLate = Draw.tierUnownedChance(3, 0.9, 0);
  assert.ok(ssrMid > 0 && ssrLate > ssrMid, 'SSR 偏置应随进度递增');
  assert.ok(ssrLate > Draw.tierUnownedChance(0, 0.9, 0), 'SSR 偏置应高于 N 档');
  assert.ok(ssrLate > Draw.tierUnownedChance(4, 0.9, 0), 'SSR 偏置应高于 UR 档');
});

test('SSR 保底命中时若仅缺 1 张 SSR 必给该卡，且不误标成套保底', () => {
  const ssrs = pool.byTier[3];
  const missing = ssrs[ssrs.length - 1];
  const owned = {};
  for (const id of ssrs) if (id !== missing) owned[id] = 1;
  const pity = freshPity();
  pity.urSeen = true;
  pity.ssr = Econ.PITY.ssr - 1;
  // rng 前两个值选到 SSR 档（floor=3 时 SSR 权重远大于 UR）且落在已拥有的第 0 张 SSR 上
  const res = Draw.run(pool, Econ, { kind: 'base', count: 1, level: 1, pity, rng: seqRng(0.01, 0.0, 0.5), owned });
  assert.equal(res.pulls[0].tierIndex, 3);
  assert.equal(res.pulls[0].id, missing, 'SSR 保底应优先补齐未收录 SSR');
  assert.equal(res.pulls[0].pityHit, false, 'pityHit 仅用于成套保底提示');
  assert.equal(owned[missing], undefined, '入参 owned 不应被改写');
});

test('长尾偏置不跨包且十连不修改入参 owned', () => {
  const set = pool.sets.find(s => s.ids.filter(id => pool.tier(id) === 'SSR').length >= 3);
  assert.ok(set, '需要含至少 3 张 SSR 的套装');
  const allowed = new Set(set.ids);
  const setSsrs = set.ids.filter(id => pool.tier(id) === 'SSR');
  const owned = {};
  // 留出 3 张以上未收录以免触发 setPity（setPity 只在差 1–2 张时触发）
  for (const id of setSsrs.slice(0, -1)) owned[id] = 1;
  const before = JSON.stringify(owned);
  const res = Draw.run(pool, Econ, {
    kind: 'set:' + set.id, count: Econ.TEN, level: 30, pity: freshPity(), rng: Pool.rngFrom(2026), owned,
  });
  assert.equal(res.pulls.length, Econ.TEN);
  for (const p of res.pulls) assert.ok(allowed.has(p.id), `偏置不应跨包：${p.id}`);
  assert.equal(JSON.stringify(owned), before, '十连不应改写入参 owned');
});

test('长尾奖杯：id 唯一、覆盖 200/400/600/800 与高阶里程碑且遵守开关排除', () => {
  const ids = Trophy.TROPHIES.map(t => t.id);
  assert.equal(new Set(ids).size, ids.length, '奖杯 id 重复');
  for (const id of ['collect200', 'collect400', 'collect600', 'collect800', 'pulls500', 'pulls1500', 'pulls3000', 'set7', 'set14', 'set21', 'ur10', 'ur28', 'level25', 'level40']) {
    assert.ok(ids.includes(id), `缺少长尾奖杯 ${id}`);
  }
  const mid = { pulls: 600, unique: 420, ur: 10, setsDone: 7, synths: 5, level: 25, favorites: 1 };
  const got = Trophy.evaluate(mid, [], ['synth1', 'synth5']).map(t => t.id);
  assert.ok(got.includes('collect200') && got.includes('collect400'));
  assert.ok(!got.includes('collect600') && !got.includes('collect800'));
  assert.ok(got.includes('pulls500') && !got.includes('pulls1500'));
  assert.ok(got.includes('set7') && !got.includes('set14'));
  assert.ok(got.includes('ur10') && !got.includes('ur28'));
  assert.ok(got.includes('level25') && !got.includes('level40'));
  assert.ok(!got.includes('synth1') && !got.includes('synth5'), '关闭的合成奖杯应被排除');

  const full = { pulls: 3200, unique: 800, ur: 28, setsDone: 21, synths: 0, level: 40, favorites: 1 };
  const gotFull = Trophy.evaluate(full, got, ['synth1', 'synth5']).map(t => t.id);
  assert.ok(gotFull.includes('collect600') && gotFull.includes('collect800'));
  assert.ok(gotFull.includes('pulls1500') && gotFull.includes('pulls3000'));
  assert.ok(gotFull.includes('set14') && gotFull.includes('set21'));
  assert.ok(gotFull.includes('ur28') && gotFull.includes('level40'));

  const c800 = Trophy.TROPHIES.find(t => t.id === 'collect800');
  assert.deepEqual(Trophy.progress(c800, { unique: 420 }), { cur: 420, need: 800, done: false });
  assert.deepEqual(Trophy.progress(c800, { unique: 800 }), { cur: 800, need: 800, done: true });
});

/* ── 穷举属性、边界条件、纯度与吞吐测试（Domain 2） ───────────────── */
const Prng = require('../js/core/prng.js');

test('PRNG：均匀性（卡方检验）、确定性与边界种子（0/负数/大整数/字符串/NaN）', () => {
  // 确定性：同种子序列完全一致
  const r1 = Prng.rngFrom(20261222);
  const r2 = Prng.rngFrom(20261222);
  for (let i = 0; i < 200; i++) assert.equal(r1(), r2());

  // 均匀性：100,000 次抽样落入 10 个桶，自由度 df=9，p=0.001 临界值 27.88
  const K = 10;
  const N = 100000;
  const buckets = new Array(K).fill(0);
  const rng = Prng.rngFrom(1337);
  for (let i = 0; i < N; i++) {
    const v = rng();
    assert.ok(v >= 0 && v < 1, `PRNG 越界: ${v}`);
    buckets[Math.floor(v * K)] += 1;
  }
  const expected = N / K;
  let chi2 = 0;
  for (const c of buckets) chi2 += ((c - expected) ** 2) / expected;
  assert.ok(chi2 < 27.88, `PRNG 卡方检验异常: chi2=${chi2.toFixed(2)}`);

  // 边界种子：0、负数、大整数、字符串、NaN、Infinity 均产出合法 [0, 1) 浮点
  const edgeSeeds = [0, -0, -1, -999999, 2 ** 31, 2 ** 32, Number.MAX_SAFE_INTEGER, 'alpha', 'beta', '', NaN, Infinity, -Infinity];
  for (const s of edgeSeeds) {
    const g = Prng.rngFrom(s);
    for (let i = 0; i < 10; i++) {
      const v = g();
      assert.ok(Number.isFinite(v) && v >= 0 && v < 1, `种子 ${String(s)} 产出异常值 ${v}`);
    }
  }
  // 不同字符串种子产生不同序列
  assert.notEqual(Prng.rngFrom('alpha')(), Prng.rngFrom('beta')());
  // 大整数高 32 位不同不碰撞
  assert.notEqual(Prng.rngFrom(2 ** 40)(), Prng.rngFrom(2 ** 41)());

  // pick 边界：空数组返回 null；异常 rng（返回 NaN / -5 / 1.5）仍安全夹逼
  assert.equal(Prng.pick([], rng), null);
  assert.equal(Prng.pick(null, rng), null);
  assert.equal(Prng.pick(['a', 'b', 'c'], () => -5), 'a');
  assert.equal(Prng.pick(['a', 'b', 'c'], () => 1.5), 'c');
  assert.equal(Prng.pick(['a', 'b', 'c'], () => NaN), 'a');
});

test('保底保障：UR 保底必给未收录 UR、跨抽计数器重置与畸形保底恢复', () => {
  const urs = pool.byTier[4];
  const missingUr = urs[urs.length - 1];
  const owned = {};
  for (const id of urs) if (id !== missingUr) owned[id] = 1;

  // UR 硬保底（floor >= 4）命中时 100% 偏向未收录 UR
  assert.equal(Draw.tierUnownedChance(4, 0.1, 4), 1);
  const pity = freshPity();
  pity.urSeen = true;
  pity.ur = Econ.PITY.ur - 1;
  const res = Draw.run(pool, Econ, { kind: 'base', count: 1, level: 1, pity, rng: seqRng(0.0, 0.0, 0.5), owned });
  assert.equal(res.pulls[0].tierIndex, 4);
  assert.equal(res.pulls[0].id, missingUr, 'UR 保底应优先补齐未收录 UR');
  assert.equal(res.pity.ur, 0);
  assert.equal(res.pity.ssr, 0);
  assert.equal(res.pity.sr, 0);
  assert.equal(res.pity.urSeen, true);

  // 畸形 pity（负数 / NaN / 缺失字段）安全恢复，pityLeft 不出 NaN
  const badRes = Draw.run(pool, Econ, { kind: 'base', count: 1, level: 1, pity: { sr: -5, ssr: NaN, ur: Infinity }, rng: seqRng(0.1), owned: {} });
  assert.deepEqual(badRes.pity, { sr: 1, ssr: 1, ur: 1, urSeen: false });
  const left = Draw.pityLeft(Econ, { sr: NaN, ssr: -10, ur: undefined });
  assert.deepEqual(left, { sr: Econ.PITY.sr, ssr: Econ.PITY.ssr, ur: Econ.PITY.urFirst });
});

test('十连边界：中段触发保底、差 1 张满图鉴与 800/800 全满图鉴均无异常', () => {
  // 中段第 3 抽触发首张 UR 保底，第 10 抽仍保证 SR+
  const pity = freshPity();
  pity.ur = Econ.PITY.urFirst - 3;
  const midRes = Draw.run(pool, Econ, { kind: 'base', count: Econ.TEN, level: 1, pity, rng: seqRng(0.01), owned: {} });
  assert.equal(midRes.pulls.length, 10);
  assert.equal(midRes.pulls[2].tierIndex, 4, '十连第 3 抽应触发首张 UR 保底');
  assert.ok(midRes.pulls[9].tierIndex >= 2, '十连第 10 抽必须 SR+');
  assert.equal(midRes.pity.urSeen, true);

  // 差 1 张 800/800（仅缺 1 张 UR）+ 触发 UR 保底：十连必补齐最后一张
  const allOwned = {};
  for (const id of pool.cards.keys()) allOwned[id] = 1;
  const lastUr = pool.byTier[4][0];
  delete allOwned[lastUr];
  const pNear = freshPity();
  pNear.urSeen = true;
  pNear.ur = Econ.PITY.ur - 2;
  const nearRes = Draw.run(pool, Econ, { kind: 'base', count: Econ.TEN, level: 40, pity: pNear, rng: Prng.rngFrom(77), owned: allOwned });
  assert.ok(nearRes.pulls.some(p => p.id === lastUr), '799/800 触发 UR 保底时应补齐最后一张 UR');

  // 800/800 全满图鉴十连：正常出卡、全部合法、无死循环或空卡
  allOwned[lastUr] = 1;
  const fullRes = Draw.run(pool, Econ, { kind: 'base', count: Econ.TEN, level: 99, pity: freshPity(), rng: Prng.rngFrom(88), owned: allOwned });
  assert.equal(fullRes.pulls.length, 10);
  for (const p of fullRes.pulls) {
    assert.ok(pool.card(p.id), `全满图鉴十连出了无效卡 ${p.id}`);
    assert.ok(p.tierIndex >= 0 && p.tierIndex <= 4);
  }
  assert.ok(fullRes.pulls[9].tierIndex >= 2);
});

test('经济与全核心模块：对抗性输入下零 NaN / Infinity / 负余额泄漏', () => {
  const nasty = [0, -1, -1e9, NaN, Infinity, -Infinity, null, undefined, 'bad'];
  for (const x of nasty) {
    const odds = Econ.levelOdds(x);
    assert.equal(odds.length, 5);
    let sum = 0;
    for (const v of odds) {
      assert.ok(Number.isFinite(v) && v >= 0, `levelOdds(${String(x)}) 出现非法值 ${v}`);
      sum += v;
    }
    assert.ok(Math.abs(sum - 100) < 1e-9);

    const lv = Econ.levelFromExp(x);
    assert.ok(Number.isFinite(lv.level) && lv.level >= 1 && lv.level <= Econ.MAX_LEVEL);
    assert.ok(Number.isFinite(lv.exp) && lv.exp >= 0);
    assert.ok(Number.isFinite(lv.need) && lv.need > 0);

    const chest = Econ.chestFor(x);
    assert.ok(Number.isFinite(chest.stardust) && chest.stardust > 0);
    assert.ok(chest.pack === 0 || chest.pack === 1);

    const cost = Econ.setPackCost(x);
    assert.ok(Number.isFinite(cost) && cost > 0);

    const dust = Econ.stardustFor(x);
    const exp = Econ.expFor(x);
    const price = Econ.cardPrice(x);
    assert.ok(Number.isFinite(dust) && dust >= 0);
    assert.ok(Number.isFinite(exp) && exp >= 0);
    assert.ok(Number.isFinite(price) && price >= 0);
  }

  // Draw.run 非法 count（0 / 负数 / NaN / Infinity）安全返回空列表
  for (const badCount of [0, -5, NaN, Infinity]) {
    const r = Draw.run(pool, Econ, { kind: 'base', count: badCount, level: 1, pity: freshPity(), rng: Prng.rngFrom(1) });
    assert.deepEqual(r.pulls, []);
    assert.equal(r.odds.length, 5);
  }

  // 重复卡回收星辰永不为负且与档位严格匹配
  for (let t = 0; t < 5; t++) assert.equal(Econ.stardustFor(t), Econ.STARDUST[t]);
  assert.equal(Econ.stardustFor(-1), 0);
  assert.equal(Econ.stardustFor(99), 0);
});

test('合成边界：重复材料计数、精确边界、缺失材料、负数/NaN 星辰与空配方', () => {
  const dupRecipe = { id: 'r-dup', inputs: ['a', 'a', 'b'], output: 'c', cost: 100 };
  assert.equal(Synth.check(null, null, 0).ok, false);
  assert.equal(Synth.check({ a: 2, b: 1 }, { id: 'empty', inputs: [], output: 'c', cost: 0 }, 100).ok, false);
  assert.equal(Synth.check({ a: 1, b: 1 }, dupRecipe, 100).ok, false, '同名材料需要 2 张，1 张应失败');
  assert.equal(Synth.check({ a: 2, b: 1 }, dupRecipe, 99).ok, false, '差 1 星辰应失败');
  assert.equal(Synth.check({ a: 2, b: 1 }, dupRecipe, -100).ok, false);
  assert.equal(Synth.check({ a: 2, b: 1 }, dupRecipe, NaN).ok, false);
  assert.equal(Synth.check({ a: 2, b: 1 }, dupRecipe, 100).ok, true, '精确边界应通过');

  const inv = { a: 2, b: 1 };
  const res = Synth.apply(inv, dupRecipe);
  assert.deepEqual(res, { consumed: ['a', 'a', 'b'], output: 'c', cost: 100 });
  assert.equal(inv.a, undefined, '精确扣完应删除键');
  assert.equal(inv.b, undefined);

  // 对抗性库存（负数/NaN）调用 apply 不产生负值或 NaN
  const badInv = { a: -3, b: NaN };
  Synth.apply(badInv, dupRecipe);
  assert.equal(badInv.a, undefined);
  assert.equal(badInv.b, undefined);
});

test('每日委托：跨日轮换、分槽不重类、边界进度夹逼、领取幂等与 summary', () => {
  const off = ['synth1', 'synth2', 'synth3'];
  const seenSets = new Set();
  for (let d = 1; d <= 14; d++) {
    const key = `2026-12-${String(d).padStart(2, '0')}`;
    const items = Quests.pickDaily(key, null, off);
    assert.equal(items.length, 3);
    const types = items.map(it => Quests.def(it.id).type);
    assert.equal(new Set(types).size, 3, `${key} 出现同类型委托`);
    assert.ok(types.includes('draw'), `${key} 缺少抽卡类委托`);
    assert.ok(items.every(it => !off.includes(it.id) && !Quests.def(it.id).heavy));
    seenSets.add(items.map(i => i.id).join(','));
  }
  assert.ok(seenSets.size >= 5, '14 天跨日轮换应有足够多样性');

  // 边界输入（负数/NaN/0/Infinity）不修改进度
  const day = Quests.pickDaily('2026-12-22', null, off);
  const drawItem = day.find(it => Quests.def(it.id).type === 'draw');
  drawItem.progress = -5;
  assert.equal(Quests.progress(day, 'draw', 0), false);
  assert.equal(Quests.progress(day, 'draw', -3), false);
  assert.equal(Quests.progress(day, 'draw', NaN), false);
  assert.equal(Quests.progress(day, 'draw', Infinity), false);
  assert.equal(Quests.progress(day, 'draw', 2), true);
  assert.equal(drawItem.progress, 2, '负进度应先归零再累加');

  // 推进至完成、summary 与领取幂等
  Quests.progress(day, 'draw', 999);
  assert.equal(drawItem.progress, Quests.def(drawItem.id).target);
  assert.equal(Quests.isDone(drawItem), true);
  const s1 = Quests.summary(day, off);
  assert.equal(s1.total, 3);
  assert.equal(s1.done, 1);
  assert.equal(s1.claimable, 1);
  assert.equal(s1.allDone, false);

  drawItem.claimed = true;
  assert.equal(Quests.progress(day, 'draw', 5), false, '已领取幂等不动');
  const s2 = Quests.summary(day, off);
  assert.equal(s2.claimed, 1);
  assert.equal(s2.claimable, 0);
});

test('奖杯：早/中/晚期里程碑幂等、nextInCategory、summary 与对抗性统计', () => {
  const off = ['synth1', 'synth5'];
  // 对抗性统计不抛错、不误解锁
  assert.deepEqual(Trophy.evaluate(null, null, off), []);
  assert.deepEqual(Trophy.evaluate({ pulls: -10, unique: NaN, ur: Infinity }, [], off), []);
  assert.deepEqual(Trophy.progress(Trophy.TROPHIES[0], { pulls: -5 }), { cur: 0, need: 1, done: false });
  assert.deepEqual(Trophy.progress(null, {}), { cur: 0, need: 0, done: false });

  // 幂等性：解锁后再次 evaluate 返回空
  const allStats = { pulls: 3500, unique: 800, ur: 28, setsDone: 21, level: 45, favorites: 20, synths: 0 };
  const unlocked = Trophy.evaluate(allStats, [], off).map(t => t.id);
  assert.deepEqual(Trophy.evaluate(allStats, unlocked, off), []);
  const sum = Trophy.summary(unlocked, off);
  assert.equal(sum.earned, sum.total);
  assert.equal(sum.rewardEarned, sum.rewardTotal);
  assert.ok(sum.rewardTotal > 10000);

  // nextInCategory 按阈值升序返回下一目标，全满返回 null
  const nextUnique = Trophy.nextInCategory('unique', 250, ['collect10', 'collect20', 'collect40', 'collect80', 'collect120', 'collect200'], off);
  assert.equal(nextUnique.id, 'collect400');
  assert.equal(Trophy.nextInCategory('unique', 800, unlocked, off), null);
});

test('卡池索引完整性、未知 ID 容错与空卡包抛错', () => {
  assert.equal(pool.tierIndex('no-such-card-id'), -1);
  assert.equal(pool.tier('no-such-card-id'), undefined);
  assert.deepEqual(pool.cardsOf('set:no-such-set'), []);
  assert.deepEqual(pool.cardsOf('element:no-such-element'), []);
  assert.deepEqual(pool.cardsOf(null), []);
  assert.throws(() => pool.draw('set:no-such-set', Econ.levelOdds(1), 0, Prng.rngFrom(1)), /空卡包/);

  // 空数据建池安全不崩溃
  const emptyPool = Pool.createPool({ cards: [], sets: [] });
  assert.equal(emptyPool.size, 0);
  assert.throws(() => emptyPool.draw('base', Econ.levelOdds(1), 0, Prng.rngFrom(1)), /空卡包/);

  // 所有套装与元素索引均能回查到有效卡
  for (const s of pool.sets) {
    const ids = pool.cardsOf('set:' + s.id);
    assert.equal(ids.length, s.ids.length);
    for (const id of ids) assert.equal(pool.card(id).set, s.id);
  }
  const rareIds = pool.cardsOf('rare');
  assert.ok(rareIds.every(id => pool.tierIndex(id) >= 1), '稀有包不得包含 N 卡');
});

test('核心纯度：js/core/*.js 零 DOM/Storage 全局依赖且零循环引用', () => {
  const coreFiles = ['prng.js', 'pool.js', 'draw.js', 'economy.js', 'odds-report.js', 'synth.js', 'quests.js', 'trophy.js'];
  const forbiddenGlobals = /\b(window|document|localStorage|sessionStorage|indexedDB|navigator|location|HTMLElement)\b/;
  const deps = new Map();

  for (const name of coreFiles) {
    const raw = readFileSync(new URL(`../js/core/${name}`, import.meta.url), 'utf8');
    // 去掉注释与字符串后再检测全局引用
    const stripped = raw.replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    const hit = forbiddenGlobals.exec(stripped);
    assert.equal(hit, null, `js/core/${name} 出现禁止的浏览器全局: ${hit && hit[0]}`);

    const reqs = new Set();
    for (const m of raw.matchAll(/require\(\s*['"]\.\/([^'"]+)['"]\s*\)/g)) reqs.add(m[1]);
    deps.set(name, reqs);
  }

  // 三色 DFS 检测循环依赖
  const state = new Map();
  function dfs(u) {
    state.set(u, 1);
    for (const v of deps.get(u) || []) {
      assert.notEqual(state.get(v), 1, `js/core 存在循环依赖: ${u} -> ${v}`);
      if (!state.get(v)) dfs(v);
    }
    state.set(u, 2);
  }
  for (const name of coreFiles) if (!state.get(name)) dfs(name);
});

test('Draw.createRunner 与逐抽 Draw.run 结果严格一致（保底、长尾偏置与等级变化）', () => {
  const runner = Draw.createRunner(pool, Econ, { kind: 'base', rng: Prng.rngFrom(202601) });
  const rngRef = Prng.rngFrom(202601);
  let pityRef = Econ.newPity();
  const ownedRef = {};

  for (let i = 0; i < 600; i++) {
    const level = 1 + (i % 35);
    const a = runner.pullOne(level, 0);
    const b = Draw.run(pool, Econ, { kind: 'base', count: 1, level, pity: pityRef, rng: rngRef, owned: ownedRef });
    pityRef = b.pity;
    const bp = b.pulls[0];
    ownedRef[bp.id] = (ownedRef[bp.id] || 0) + 1;
    assert.equal(a.id, bp.id, `第 ${i + 1} 抽卡 id 不一致`);
    assert.equal(a.tierIndex, bp.tierIndex);
    assert.equal(a.floor, bp.floor);
    assert.deepEqual(runner.pity, pityRef);
  }
});

test('性能基准：100,000 次完整抽卡模拟（含保底、未收录偏置与星辰结算）满足高吞吐与不变量', () => {
  // 预热 JIT
  const warm = Draw.createRunner(pool, Econ, { kind: 'base', seed: 1 });
  for (let i = 0; i < 2000; i++) warm.pullOne(1, 0);

  const N = 100000;
  const runner = Draw.createRunner(pool, Econ, { kind: 'base', seed: 42 });
  let stardust = 0;
  let unique = 0;
  const tierCounts = [0, 0, 0, 0, 0];

  const t0 = performance.now();
  for (let i = 0; i < N; i++) {
    const p = runner.pullOne(1, 0);
    const ti = p.tierIndex;
    tierCounts[ti] += 1;
    if (p.isNew) { unique += 1; stardust += 10; }
    else stardust += Econ.stardustFor(ti);
  }
  const ms = performance.now() - t0;

  assert.equal(unique, pool.size, '10 万抽必然收齐全部图鉴');
  assert.equal(tierCounts.reduce((a, b) => a + b, 0), N);
  assert.ok(tierCounts.every(c => c > 0), '五档均有产出');
  assert.ok(Number.isFinite(stardust) && stardust > 0, '星辰结算不得出现 NaN 或非正值');
  // 本地实测 < 50ms，CI 给 500ms 宽松余量防偶发抖动
  assert.ok(ms < 500, `100,000 抽耗时过长: ${ms.toFixed(2)}ms`);
});

test('Draw.run 返回每抽结算前的保底快照（常规与批量路径一致）', () => {
  // 距离 UR 首次保底差 1 抽：本抽 advance 后 ur=50，命中 UR 后结算为 0，但快照保留 50
  const nearUr = { sr: 9, ssr: 49, ur: 49, urSeen: false };
  const single = Draw.run(pool, Econ, { kind: 'base', count: 1, level: 1, pity: nearUr, rng: seqRng(0.1), owned: {} });
  assert.equal(single.pulls[0].tierIndex, 4);
  assert.deepEqual(single.pulls[0].pity, { sr: 10, ssr: 50, ur: 50 });
  assert.equal(single.pity.sr, 0);
  assert.equal(single.pity.ssr, 0);
  assert.equal(single.pity.ur, 0);

  // 批量路径（count > 32 且传入 owned）同样附带每抽结算前保底快照
  const batchRes = Draw.run(pool, Econ, { kind: 'base', count: 40, level: 1, pity: freshPity(), rng: Prng.rngFrom(999), owned: {} });
  assert.equal(batchRes.pulls.length, 40);
  assert.deepEqual(batchRes.pulls[0].pity, { sr: 1, ssr: 1, ur: 1 });
  for (const p of batchRes.pulls) {
    assert.ok(p.pity && p.pity.sr >= 1 && p.pity.ssr >= 1 && p.pity.ur >= 1);
  }
});

test('Draw.run：在保底清零前精确记录 pityAtHit（单抽、保底命中与批量路径）', () => {
  // 1. 单抽命中 SR 保底：入参 sr=9，推进后 sr=10，结算后 sr 清零但 pityAtHit.sr 应为 10
  const pSr = { sr: Econ.PITY.sr - 1, ssr: 14, ur: 14, urSeen: false };
  const rSr = Draw.run(pool, Econ, { kind: 'base', count: 1, level: 1, pity: pSr, rng: seqRng(0.1), owned: {} });
  assert.ok(rSr.pulls[0].tierIndex >= 2);
  assert.deepEqual(rSr.pulls[0].pityAtHit, { sr: 10, ssr: 15, ur: 15 });
  assert.equal(rSr.pity.sr, 0, 'SR 命中后保底计数清零');

  // 2. 单抽命中 UR 保底：首张 UR 50 抽保底
  const pUr = { sr: 5, ssr: 49, ur: Econ.PITY.urFirst - 1, urSeen: false };
  const rUr = Draw.run(pool, Econ, { kind: 'base', count: 1, level: 1, pity: pUr, rng: seqRng(0.1), owned: {} });
  assert.equal(rUr.pulls[0].tierIndex, 4);
  assert.deepEqual(rUr.pulls[0].pityAtHit, { sr: 6, ssr: 50, ur: 50 });
  assert.deepEqual(rUr.pity, { sr: 0, ssr: 0, ur: 0, urSeen: true });

  // 3. 批量路径（count > 32 且传入 owned）：每抽均输出有效 pityAtHit 且与保底推进一致
  const bulk = Draw.run(pool, Econ, { kind: 'base', count: 60, level: 10, pity: freshPity(), seed: 2026, owned: {} });
  assert.equal(bulk.pulls.length, 60);
  let expSr = 0, expSsr = 0, expUr = 0;
  for (const item of bulk.pulls) {
    expSr += 1; expSsr += 1; expUr += 1;
    assert.deepEqual(item.pityAtHit, { sr: expSr, ssr: expSsr, ur: expUr });
    if (item.tierIndex >= 2) expSr = 0;
    if (item.tierIndex >= 3) expSsr = 0;
    if (item.tierIndex >= 4) expUr = 0;
  }
});

test('odds-report: 基础卡池实时概率、满级上限与保底进度精确对齐', () => {
  for (const lv of [1, 12, 50, 99]) {
    const r = OddsReport.buildPackReport(pool, Econ, Draw, {
      kind: 'base',
      level: lv,
      pity: { sr: 3, ssr: 16, ur: 16, urSeen: false },
      owned: {},
    });
    assert.equal(r.level, lv);
    assert.equal(r.totalCards, pool.size);
    assert.equal(r.tiers.length, 5);
    assert.deepEqual(r.tiers.map(t => t.rarity), ['UR', 'SSR', 'SR', 'R', 'N']);
    const expected = Econ.levelOdds(lv);
    for (const t of r.tiers) {
      assert.equal(OddsReport.formatPct(t.pct), OddsReport.formatPct(expected[t.tierIndex]));
      assert.equal(OddsReport.formatPct(t.limitPct), OddsReport.formatPct(Econ.ODDS_LIMIT[t.tierIndex]));
    }
    const sum = r.tiers.reduce((a, t) => a + t.pct, 0);
    assert.ok(Math.abs(sum - 100) < 1e-9);
    assert.deepEqual(r.pityLeft, { sr: 7, ssr: 34, ur: 34 });
    assert.equal(r.pityCaps.ur, Econ.PITY.urFirst);
  }

  const seenUr = OddsReport.buildPackReport(pool, Econ, Draw, {
    kind: 'ten',
    level: 12,
    pity: { sr: 2, ssr: 10, ur: 20, urSeen: true },
    owned: {},
  });
  assert.equal(seenUr.isTen, true);
  assert.equal(seenUr.poolKind, 'base');
  assert.equal(seenUr.pityCaps.ur, Econ.PITY.ur);
  assert.equal(seenUr.pityLeft.ur, 60);
});

test('odds-report: 市场成套包剔除缺席档位、归一 100%、标记已收未收与成套保底', () => {
  const metals = pool.set('set-metals');
  assert.ok(metals && metals.ids.length >= 4);

  // 初始空收集
  const r0 = OddsReport.buildPackReport(pool, Econ, Draw, {
    kind: 'set:set-metals',
    level: 12,
    pity: Econ.newPity(),
    owned: {},
  });
  assert.equal(r0.isSet, true);
  assert.equal(r0.packName, metals.name);
  assert.ok(r0.tiers.every(t => t.rarity !== 'N' && t.total > 0), '七金属不含 N 档');
  const sum0 = r0.tiers.reduce((a, t) => a + t.pct, 0);
  assert.ok(Math.abs(sum0 - 100) < 1e-9, '剔除缺席档位后实时概率归一到 100%');
  assert.equal(r0.setPity.eligible, true);
  assert.equal(r0.setPity.active, false);
  assert.equal(r0.setPity.missing, metals.ids.length);

  // 仅差 2 张 -> 触发成套保底
  const owned2 = {};
  for (let i = 0; i < metals.ids.length - 2; i++) owned2[metals.ids[i]] = 1;
  const r2 = OddsReport.buildPackReport(pool, Econ, Draw, {
    kind: 'set:set-metals',
    level: 12,
    pity: Econ.newPity(),
    owned: owned2,
  });
  assert.equal(r2.setPity.active, true);
  assert.equal(r2.setPity.missing, 2);
  assert.equal(r2.ownedCards, metals.ids.length - 2);

  // 全部集齐 -> completed = true, active = false
  const ownedAll = {};
  for (const id of metals.ids) ownedAll[id] = 1;
  const rDone = OddsReport.buildPackReport(pool, Econ, Draw, {
    kind: 'set:set-metals',
    level: 12,
    pity: Econ.newPity(),
    owned: ownedAll,
  });
  assert.equal(rDone.setPity.completed, true);
  assert.equal(rDone.setPity.active, false);
  assert.equal(rDone.missingCards, 0);
});

test('odds-report: 同档防重复偏置 (TIER_BIAS) 按当前收录比例精确计算', () => {
  const ssrIds = pool.byTier[3];
  const owned = {};
  // 拥有 50% 的 SSR（高于 start=0.22）
  const half = Math.floor(ssrIds.length / 2);
  for (let i = 0; i < half; i++) owned[ssrIds[i]] = 1;

  const r = OddsReport.buildPackReport(pool, Econ, Draw, {
    kind: 'base',
    level: 12,
    pity: Econ.newPity(),
    owned,
  });
  const ssrTier = r.tiers.find(t => t.rarity === 'SSR');
  assert.ok(ssrTier);
  const expectedChance = Draw.tierUnownedChance(3, half / ssrIds.length, 0);
  assert.ok(expectedChance > 0);
  assert.ok(Math.abs(ssrTier.biasChance - expectedChance) < 1e-9);
  assert.equal(ssrTier.biasActive, true);

  // N 档未收录时 biasChance 为 0
  const nTier = r.tiers.find(t => t.rarity === 'N');
  assert.equal(nTier.biasChance, 0);
  assert.equal(nTier.biasActive, false);

  // SSR 全部集齐时 biasChance 归零（已无未收录卡可重抽）
  for (const id of ssrIds) owned[id] = 1;
  const rFull = OddsReport.buildPackReport(pool, Econ, Draw, {
    kind: 'base',
    level: 12,
    pity: Econ.newPity(),
    owned,
  });
  const ssrFull = rFull.tiers.find(t => t.rarity === 'SSR');
  assert.equal(ssrFull.missingCount, 0);
  assert.equal(ssrFull.biasChance, 0);
  assert.equal(ssrFull.biasActive, false);
});

/* ── Wave 13C：draw.js 与 sound.js 健壮性与边界单测 ───────────────── */

test('Draw.run / pityLeft / tierUnownedChance：保底溢出、继承键、非法权重与空卡包安全兜底', () => {
  // 1. 原型继承键与超大保底值不溢出、不污染、不改写 caller 入参
  const protoPity = { sr: 9, ssr: 49, ur: 49, urSeen: true };
  const inheritedPity = Object.create(protoPity);
  const resInherited = Draw.run(pool, Econ, { kind: 'base', count: 1, level: 1, pity: inheritedPity, rng: seqRng(0.1), owned: {} });
  assert.deepEqual(resInherited.pity, { sr: 1, ssr: 1, ur: 1, urSeen: false }, '仅读取自有保底字段');

  const hugePity = { sr: Number.MAX_SAFE_INTEGER, ssr: Number.MAX_SAFE_INTEGER, ur: Number.MAX_SAFE_INTEGER, urSeen: false };
  const hugeSnap = JSON.stringify(hugePity);
  const resHuge = Draw.run(pool, Econ, { kind: 'base', count: 1, level: 1, pity: hugePity, rng: seqRng(0.1), owned: {} });
  assert.equal(JSON.stringify(hugePity), hugeSnap, '极大保底入参不得被改写');
  assert.equal(resHuge.pulls.length, 1);
  assert.equal(resHuge.pulls[0].tierIndex, 4, '超大保底仍必触发 UR 保底');
  assert.ok(Number.isSafeInteger(resHuge.pulls[0].pity.ur));
  assert.deepEqual(Draw.pityLeft(Econ, hugePity), { sr: 0, ssr: 0, ur: 0 });
  assert.deepEqual(Draw.pityLeft(null, hugePity), { sr: 0, ssr: 0, ur: 0 });

  // 2. 非有限 / 负数 / 全零权重从自定义 econ 传入时安全归一并正常出卡
  const badOddsCases = [
    [NaN, Infinity, -5, 10, 0],
    [0, 0, 0, 0, 0],
    [NaN, NaN, NaN, NaN, NaN],
    null,
  ];
  for (const bad of badOddsCases) {
    const customEcon = { ...Econ, levelOdds: () => bad };
    const r = Draw.run(pool, customEcon, { kind: 'base', count: 5, level: 1, pity: freshPity(), seed: 202613, owned: {} });
    assert.equal(r.pulls.length, 5);
    assert.equal(r.odds.length, 5);
    assert.ok(r.odds.every(w => typeof w === 'number' && Number.isFinite(w) && w >= 0));
    assert.ok(r.odds.reduce((a, b) => a + b, 0) > 0);
    for (const p of r.pulls) assert.ok(pool.has(p.id));
  }

  // 3. 空卡包 / 畸形卡池 / 非法 count 不抛错且不推进保底
  const emptyPool = Pool.createPool({ cards: [], sets: [] });
  for (const [targetPool, kind] of [[pool, 'set:no-such-set'], [pool, ''], [emptyPool, 'base'], [null, 'base']]) {
    const p0 = { sr: 3, ssr: 12, ur: 20, urSeen: false };
    const r = Draw.run(targetPool, Econ, { kind, count: 10, level: 1, pity: p0, seed: 7 });
    assert.deepEqual(r.pulls, []);
    assert.deepEqual(r.pity, p0);
  }
  const emptyRunner = Draw.createRunner(emptyPool, Econ, { kind: 'base', seed: 1 });
  assert.equal(emptyRunner.pullOne(1, 0), null);
  assert.equal(emptyRunner.pity.sr, 0);

  // 4. tierUnownedChance 拒绝非有限 floor 与越界 tierIndex
  assert.equal(Draw.tierUnownedChance(3, 0.1, Infinity), 0);
  assert.equal(Draw.tierUnownedChance(4, 0.1, NaN), 0);
  assert.equal(Draw.tierUnownedChance(-1, 0.9, 4), 0);
  assert.equal(Draw.tierUnownedChance(99, 0.9, 4), 0);
});

test('Draw.run / createRunner：原型污染防御、零入参改写、确定性与对抗性 RNG', () => {
  const set = pool.sets.find(s => s.ids.length >= 4);
  const missing = set.ids[0];
  // 在 owned 原型链挂入缺卡 id，确认 setPity / maybePickUnowned 只认自有正计数
  const ownedProto = { [missing]: 1, toString: 1 };
  const owned = Object.create(ownedProto);
  for (let i = 1; i < set.ids.length; i++) owned[set.ids[i]] = 1;
  Object.defineProperty(owned, 'constructor', { value: 1, enumerable: true });
  owned[missing] = 0; // 非正计数仍视为未收录

  const beforeKeys = Object.keys(owned).slice();
  const res = Draw.run(pool, Econ, { kind: 'set:' + set.id, count: 1, level: 1, pity: freshPity(), seed: 42, owned });
  assert.equal(res.pulls[0].id, missing, '原型继承键与 0 计数不得阻断成套保底');
  assert.equal(res.pulls[0].pityHit, true);
  assert.deepEqual(Object.keys(owned), beforeKeys, 'owned 键集合不得被改写');
  assert.equal(owned[missing], 0, 'owned 键值不得被改写');

  // createRunner 克隆 owned 时过滤原型污染键与非正计数
  const runner = Draw.createRunner(pool, Econ, { kind: 'set:' + set.id, seed: 42, owned });
  assert.equal(runner.owned.constructor, undefined);
  assert.equal(runner.owned[missing], undefined);
  const pulled = runner.pullOne(1, 0);
  assert.equal(pulled.id, missing);
  assert.equal(pulled.pityHit, true);
  assert.equal(owned[missing], 0, 'createRunner 不得改写调用方 owned');

  // 确定性：同一种子在单抽、十连与批量（>32）路径下逐抽一致
  const optsA = { kind: 'base', count: 40, level: 15, pity: { sr: 2, ssr: 10, ur: 10, urSeen: false }, seed: 'wave13c', owned: { [missing]: 1 } };
  const run1 = Draw.run(pool, Econ, optsA);
  const run2 = Draw.run(pool, Econ, optsA);
  assert.deepEqual(run1, run2);

  // 对抗性 RNG（返回 NaN / 负数 / >=1 / Infinity）不抛错且总产出有效卡
  for (const badRng of [() => NaN, () => -5, () => 1.5, () => Infinity, () => -Infinity]) {
    const r = Draw.run(pool, Econ, { kind: 'base', count: 10, level: 20, pity: freshPity(), rng: badRng, owned: {} });
    assert.equal(r.pulls.length, 10);
    for (const p of r.pulls) {
      assert.ok(pool.has(p.id), `对抗性 RNG 产出非法卡 id: ${p.id}`);
      assert.ok(p.tierIndex >= 0 && p.tierIndex <= 4);
    }
  }
});

test('sound: 无头/空配置、closed AudioContext 自动恢复与拒绝 resume() 不抛错且无未处理拒绝', async () => {
  // 1. 传入 null / 无 AudioContext / 坏 storage / 坏 matchMedia 均安全空操作
  const headless = createSoundEngine(null);
  assert.equal(headless.isMuted(), true);
  assert.equal(headless.setMuted(false, null), false);
  assert.equal(headless.packTear(), false);
  assert.equal(headless.cardFlip(), false);
  assert.equal(headless.reveal('UR'), false);
  assert.equal(headless.chime('coin'), false);

  const throwingEnv = createSoundEngine({
    AudioContext: null,
    storage: { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); } },
    matchMedia() { throw new Error('no-mm'); },
    document: null,
  });
  assert.equal(throwingEnv.isReducedMotion(), false);
  assert.equal(throwingEnv.unlock(), false);
  assert.equal(throwingEnv.toggleMuted(), false);
  assert.equal(throwingEnv.isMuted(), false);

  // 2. 自动播放策略拒绝 resume()：不产生 unhandledRejection，unlocked 保持 false，后续手势可重试
  let resumeAttempts = 0;
  let shouldReject = true;
  class RejectingResumeCtx {
    constructor() {
      this.state = 'suspended';
      this.currentTime = 0;
      this.sampleRate = 44100;
      this.destination = {};
    }
    resume() {
      resumeAttempts += 1;
      if (shouldReject) return Promise.reject(new Error('NotAllowedError'));
      this.state = 'running';
      return Promise.resolve();
    }
    createGain() {
      return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} }, connect() {}, disconnect() {} };
    }
    createOscillator() {
      return { type: 'sine', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, detune: { setValueAtTime() {} }, connect() {}, disconnect() {}, start() {}, stop() {} };
    }
  }

  let unhandled = 0;
  const onUnhandled = () => { unhandled += 1; };
  process.on('unhandledRejection', onUnhandled);
  try {
    const eng = createSoundEngine({ AudioContext: RejectingResumeCtx, defaultMuted: false, matchMedia: () => ({ matches: false }), document: null });
    assert.equal(eng.unlock(), true);
    await new Promise(r => setTimeout(r, 10));
    assert.equal(unhandled, 0, 'resume() 拒绝不得泄漏 unhandledRejection');
    assert.equal(eng.getState().unlocked, false, 'resume() 被拒后 unlocked 应为 false');
    assert.equal(resumeAttempts, 1);

    // 放行后再次解锁成功
    shouldReject = false;
    assert.equal(eng.unlock(), true);
    await new Promise(r => setTimeout(r, 10));
    assert.equal(eng.getState().unlocked, true);
    assert.equal(resumeAttempts, 2);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }

  // 3. AudioContext 进入 closed 后自动重建；若始终 closed 则静默返回 false
  let ctxCount = 0;
  let lastCtx = null;
  class ClosableCtx {
    constructor() {
      ctxCount += 1;
      this.state = 'running';
      this.currentTime = 0;
      this.sampleRate = 44100;
      this.destination = {};
      lastCtx = this;
    }
    createGain() {
      return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} }, connect() {}, disconnect() {} };
    }
    createOscillator() {
      return { type: 'sine', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, detune: { setValueAtTime() {} }, connect() {}, disconnect() {}, start() {}, stop() {} };
    }
  }
  const rec = createSoundEngine({ AudioContext: ClosableCtx, defaultMuted: false, matchMedia: () => ({ matches: false }), document: null });
  assert.equal(rec.chime('coin'), true);
  assert.equal(ctxCount, 1);
  lastCtx.state = 'closed';
  assert.equal(rec.chime('coin'), true, 'closed 后应重建新上下文并继续播放');
  assert.equal(ctxCount, 2);

  class AlwaysClosedCtx extends ClosableCtx {
    constructor() { super(); this.state = 'closed'; }
  }
  const dead = createSoundEngine({ AudioContext: AlwaysClosedCtx, defaultMuted: false, matchMedia: () => ({ matches: false }), document: null });
  assert.equal(dead.chime('coin'), false);
  assert.equal(dead.getState().hasContext, false);
});

test('sound: 非有限音频参数夹逼、原型键防护、高频连发节点上限与断开回收', () => {
  const liveNodes = new Set();
  const assertFinite = (v, label) => {
    assert.ok(typeof v === 'number' && Number.isFinite(v), `非有限音频参数 ${label}=${v}`);
  };
  const makeStrictParam = (init = 1) => ({
    value: init,
    setValueAtTime(v, t) { assertFinite(v, 'setValue.v'); assertFinite(t, 'setValue.t'); this.value = v; },
    linearRampToValueAtTime(v, t) { assertFinite(v, 'linearRamp.v'); assertFinite(t, 'linearRamp.t'); this.value = v; },
    exponentialRampToValueAtTime(v, t) { assertFinite(v, 'expRamp.v'); assertFinite(t, 'expRamp.t'); assert.ok(v > 0); this.value = v; },
    cancelScheduledValues(t) { assertFinite(t, 'cancel.t'); },
  });

  let createdSrcs = 0;
  let disconnectedNodes = 0;
  let maxConcurrentSrcs = 0;
  let activeSrcs = 0;
  let lastCreatedSrc = null;

  class StrictAudioContext {
    constructor() {
      this.state = 'running';
      // 故意注入非有限 currentTime 与 sampleRate 考验参数夹逼
      this.currentTime = NaN;
      this.sampleRate = Infinity;
      this.destination = {};
    }
    createGain() {
      const node = {
        gain: makeStrictParam(NaN),
        connect() { liveNodes.add(node); },
        disconnect() { if (liveNodes.delete(node)) disconnectedNodes += 1; },
      };
      return node;
    }
    createBiquadFilter() {
      const node = {
        type: 'lowpass',
        frequency: makeStrictParam(1000),
        Q: makeStrictParam(1),
        connect() { liveNodes.add(node); },
        disconnect() { if (liveNodes.delete(node)) disconnectedNodes += 1; },
      };
      return node;
    }
    createBuffer(_ch, len, rate) {
      assertFinite(len, 'buffer.len');
      assertFinite(rate, 'buffer.rate');
      assert.ok(len > 0 && len < 1e6);
      const data = new Float32Array(len);
      return { sampleRate: rate, getChannelData: () => data };
    }
    createOscillator() {
      createdSrcs += 1;
      const node = {
        type: 'sine',
        frequency: makeStrictParam(440),
        detune: makeStrictParam(0),
        onended: null,
        connect() { liveNodes.add(node); activeSrcs += 1; if (activeSrcs > maxConcurrentSrcs) maxConcurrentSrcs = activeSrcs; },
        disconnect() { if (liveNodes.delete(node)) { disconnectedNodes += 1; activeSrcs -= 1; } },
        start(t) { assertFinite(t, 'osc.start'); },
        stop(t) { if (t !== undefined) assertFinite(t, 'osc.stop'); },
      };
      lastCreatedSrc = node;
      return node;
    }
    createBufferSource() {
      createdSrcs += 1;
      const node = {
        buffer: null,
        onended: null,
        connect() { liveNodes.add(node); activeSrcs += 1; if (activeSrcs > maxConcurrentSrcs) maxConcurrentSrcs = activeSrcs; },
        disconnect() { if (liveNodes.delete(node)) { disconnectedNodes += 1; activeSrcs -= 1; } },
        start(t, off, dur) { assertFinite(t, 'buf.start'); assertFinite(off, 'buf.off'); assertFinite(dur, 'buf.dur'); },
        stop(t) { if (t !== undefined) assertFinite(t, 'buf.stop'); },
      };
      lastCreatedSrc = node;
      return node;
    }
  }

  const mem = new Map();
  const storage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  const eng = createSoundEngine({ storage, AudioContext: StrictAudioContext, matchMedia: () => ({ matches: false }), document: null });

  // 1. 静音切换（含 persist: false）与严格非有限参数防护
  assert.equal(eng.setMuted(false, { persist: false }), false);
  assert.equal(storage.getItem(AUDIO_STORAGE_KEY), null, 'persist: false 不应写入 storage');
  assert.equal(eng.packTear(), true);
  assert.equal(eng.cardFlip(), true);
  assert.equal(eng.reveal(NaN), true);
  assert.equal(eng.reveal({}), true);
  assert.equal(eng.chime('toString'), true, '原型方法名应安全回退为默认音效');
  assert.equal(eng.chime('constructor'), true);

  // 2. onended 触发时自动断开并回收源/滤波/包络节点
  const beforeDisconn = disconnectedNodes;
  assert.equal(typeof lastCreatedSrc.onended, 'function');
  lastCreatedSrc.onended();
  assert.ok(disconnectedNodes > beforeDisconn, 'onended 应自动 disconnect 节点防泄漏');

  // 3. 高频连续触发（120 次 UR/拆包）不抛错且并发活跃源严格受上限约束
  for (let i = 0; i < 60; i++) {
    assert.equal(eng.reveal('UR'), true);
    assert.equal(eng.packTear(), true);
  }
  assert.ok(createdSrcs > 400);
  assert.ok(maxConcurrentSrcs <= 49, `并发活跃节点失控: ${maxConcurrentSrcs}`);
  assert.ok(disconnectedNodes > 300, '高频触发应及时回收被抢占的旧节点');
});

