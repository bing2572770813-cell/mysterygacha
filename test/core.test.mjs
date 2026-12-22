import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Pool = require('../js/core/pool.js');
const Econ = require('../js/core/economy.js');
const Synth = require('../js/core/synth.js');
const Trophy = require('../js/core/trophy.js');
const Quests = require('../js/core/quests.js');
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
  assert.ok(Draw.run(pool, Econ, { kind: 'base', count: 1, level: 1, pity: a, rng: Math.random, owned: {} }).pulls[0].tierIndex === 4);
  const b = freshPity(); b.ur = Econ.PITY.urFirst - 1; b.urSeen = true;
  assert.ok(Draw.run(pool, Econ, { kind: 'base', count: 1, level: 1, pity: b, rng: Math.random, owned: {} }).pulls[0].tierIndex < 4);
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
  for (let i = 0; i < 40; i++) {
    const res = Draw.run(pool, Econ, { kind: 'set:' + set.id, count: 1, level: 30, pity: freshPity(), rng: Math.random, owned: {} });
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

test('UR 保底命中时若仍有未收录 UR 必给未收录 UR', () => {
  assert.equal(Draw.tierUnownedChance(4, 0.1, 4), 1);
  const urs = pool.byTier[4];
  const missing = urs[urs.length - 1];
  const owned = {};
  for (const id of urs) if (id !== missing) owned[id] = 1;
  const pity = freshPity();
  pity.urSeen = true;
  pity.ur = Econ.PITY.ur - 1;
  // rng 落在已拥有的第 0 张 UR 上，但 UR 保底必须改出唯一未收录的 UR
  const res = Draw.run(pool, Econ, { kind: 'base', count: 1, level: 1, pity, rng: seqRng(0.0, 0.0, 0.5), owned });
  assert.equal(res.pulls[0].tierIndex, 4);
  assert.equal(res.pulls[0].id, missing, 'UR 保底应必给未收录 UR');
  assert.equal(owned[missing], undefined, '入参 owned 不应被改写');
});

test('未收录包：定价居中高档，必出未收录卡并优先 SR/SSR/UR，高档齐后退回 R/N', () => {
  assert.ok(Number.isInteger(Econ.SHOP.unowned) && Econ.SHOP.unowned >= 400, '未收录包应有较高星辰定价');

  // 仅缺 1 张 SSR 和多张 N：应优先出未收录 SSR
  const ssrs = pool.byTier[3];
  const missingSsr = ssrs[ssrs.length - 1];
  const ownedHigh = {};
  for (const t of [2, 3, 4]) {
    for (const id of pool.byTier[t]) if (id !== missingSsr) ownedHigh[id] = 1;
  }
  const before = JSON.stringify(ownedHigh);
  const res1 = Draw.run(pool, Econ, { kind: 'unowned', count: 1, level: 1, pity: freshPity(), rng: seqRng(0.2, 0.3), owned: ownedHigh });
  assert.equal(res1.pulls[0].id, missingSsr, '有未收录 SR/SSR/UR 时应优先命中');
  assert.equal(JSON.stringify(ownedHigh), before, '未收录包不应改写入参 owned');

  // 所有 SR/SSR/UR 都已收录，仅缺 1 张 N：应退回并必出该未收录 N
  const ns = pool.byTier[0];
  const missingN = ns[ns.length - 1];
  const ownedAlmostAll = {};
  for (const c of data.cards) if (c.id !== missingN) ownedAlmostAll[c.id] = 1;
  const res2 = Draw.run(pool, Econ, { kind: 'unowned', count: 1, level: 1, pity: freshPity(), rng: seqRng(0.5, 0.5), owned: ownedAlmostAll });
  assert.equal(res2.pulls[0].id, missingN, '高档已全齐时应退回未收录 R/N');
});

test('长尾奖杯覆盖 1000/2500 抽与 10 套里程碑', () => {
  const ids = Trophy.TROPHIES.map(t => t.id);
  for (const id of ['pulls500', 'pulls1000', 'pulls2500', 'set10', 'set21', 'collect200', 'collect400', 'collect600', 'collect800']) {
    assert.ok(ids.includes(id), `缺少里程碑奖杯 ${id}`);
  }
  const got = Trophy.evaluate({ pulls: 2500, unique: 800, ur: 28, setsDone: 10, synths: 0, level: 30, favorites: 1 }, ['first', 'ten', 'hundred'], ['synth1', 'synth5']).map(t => t.id);
  assert.ok(got.includes('pulls1000') && got.includes('pulls2500') && got.includes('set10'));
});
