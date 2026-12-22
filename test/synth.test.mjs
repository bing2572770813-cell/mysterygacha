import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Pool = require('../js/core/pool.js');
const Synth = require('../js/core/synth.js');
const Quests = require('../js/core/quests.js');

const data = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const pool = Pool.createPool(data);

const taiji = pool.recipes.find(r => r.id === 'recipe-taiji');
const world = pool.recipes.find(r => r.id === 'recipe-world');

test('只持有 1 张材料时不可合成，且明确暴露 only-last-copy 元数据', () => {
  const inv = { 'gua-01': 1, 'gua-02': 1 };
  const st = Synth.canSynthesize(inv, taiji, 0);

  assert.equal(st.ok, false);
  assert.equal(st.status, 'only-last-copy');
  assert.equal(st.preserveLastCopy, true);
  assert.equal(st.missing.length, 0);
  assert.deepEqual(st.onlyLastCopy.map(m => m.id), ['gua-01', 'gua-02']);
  assert.equal(st.materials[0].owned, 1);
  assert.equal(st.materials[0].extra, 0);
  assert.equal(st.materials[0].requiredTotal, 2);
  assert.equal(st.materials[0].shortfall, 1);
  assert.equal(st.materials[0].state, 'only-last-copy');
});

test('缺少材料（0 张）与仅剩 1 张状态可清晰区分', () => {
  const inv = { 'gua-01': 1 }; // gua-02 缺失
  const st = Synth.recipeStatus(inv, taiji, 0);

  assert.equal(st.ok, false);
  assert.equal(st.status, 'missing-material');
  assert.deepEqual(st.missing.map(m => m.id), ['gua-02']);
  assert.deepEqual(st.onlyLastCopy.map(m => m.id), ['gua-01']);

  const byId = Object.fromEntries(st.materials.map(m => [m.id, m]));
  assert.equal(byId['gua-01'].state, 'only-last-copy');
  assert.equal(byId['gua-02'].state, 'missing');
  assert.equal(byId['gua-02'].shortfall, 2);
});

test('synthesize 绝不会消耗最后一张，条件不足时库存原样不动', () => {
  const inv = { 'gua-01': 1, 'gua-02': 2 };
  const res = Synth.synthesize(inv, taiji, 0);

  assert.equal(res.ok, false);
  assert.equal(res.status, 'only-last-copy');
  assert.deepEqual(res.consumed, []);
  assert.deepEqual(inv, { 'gua-01': 1, 'gua-02': 2 });
});

test('拥有多余副本（count >= 2）时仅扣除副本，图鉴本体与唯一收集数不回退', () => {
  const inv = { 'gua-01': 2, 'gua-02': 3, 'rune-isa': 1 };
  const uniqueBefore = Object.keys(inv).length;

  const st = Synth.canSynthesize(inv, taiji, 0);
  assert.equal(st.ok, true);
  assert.equal(st.status, 'ready');
  assert.equal(st.outputOwned, false);
  assert.equal(st.isNewOutput, true);

  const res = Synth.synthesize(inv, taiji, 0);
  assert.equal(res.ok, true);
  assert.equal(res.status, 'synthesized');
  assert.deepEqual(res.consumed, taiji.inputs);
  assert.equal(res.output, taiji.output);
  assert.equal(inv['gua-01'], 1, '必须保留最后一张 gua-01');
  assert.equal(inv['gua-02'], 2, '只消耗一份多余副本');
  assert.equal(inv['rune-isa'], 1, '无关卡不受影响');
  assert.equal(Object.keys(inv).length, uniqueBefore, '唯一收集数绝不下降');

  // 再次合成：gua-01 已只剩 1 张，必须阻止
  const again = Synth.canSynthesize(inv, taiji, 0);
  assert.equal(again.ok, false);
  assert.equal(again.status, 'only-last-copy');
  assert.deepEqual(again.onlyLastCopy.map(m => m.id), ['gua-01']);
});

test('同一种材料需要多份时，要求持有 need + 1 张并保留最后一张', () => {
  const multiRecipe = {
    id: 'test-double-input',
    name: '双重材料测试',
    inputs: ['gua-01', 'gua-01'],
    output: 'cn-taiji',
    cost: 0,
  };

  // 持有 2 张时，可用副本只有 1 张，不足以消耗 2 张
  const inv2 = { 'gua-01': 2 };
  const st2 = Synth.canSynthesize(inv2, multiRecipe, 0);
  assert.equal(st2.ok, false);
  assert.equal(st2.status, 'only-last-copy');
  assert.equal(st2.materials[0].need, 2);
  assert.equal(st2.materials[0].extra, 1);
  assert.equal(st2.materials[0].requiredTotal, 3);
  assert.equal(st2.materials[0].shortfall, 1);

  // 持有 3 张时可合成，合成后保留 1 张
  const inv3 = { 'gua-01': 3 };
  const res = Synth.synthesize(inv3, multiRecipe, 0);
  assert.equal(res.ok, true);
  assert.equal(inv3['gua-01'], 1);
});

test('星辰不足时返回 insufficient-stardust 与缺口数，且不扣库存', () => {
  const inv = Object.fromEntries(world.inputs.map(id => [id, 2]));
  const st = Synth.canSynthesize(inv, world, 50);

  assert.equal(st.ok, false);
  assert.equal(st.status, 'insufficient-stardust');
  assert.equal(st.stardustOk, false);
  assert.equal(st.stardustShortfall, world.cost - 50);

  const res = Synth.synthesize(inv, world, 50);
  assert.equal(res.ok, false);
  for (const id of world.inputs) assert.equal(inv[id], 2);

  const okRes = Synth.synthesize(inv, world, world.cost);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.cost, world.cost);
  for (const id of world.inputs) assert.equal(inv[id], 1);
});

test('产物已收录元数据与 requireNewOutput 选项', () => {
  const inv = { 'gua-01': 2, 'gua-02': 2, [taiji.output]: 1 };

  const stDefault = Synth.canSynthesize(inv, taiji, 0);
  assert.equal(stDefault.ok, true);
  assert.equal(stDefault.outputOwned, true);
  assert.equal(stDefault.outputCount, 1);
  assert.equal(stDefault.isNewOutput, false);

  const stNewOnly = Synth.canSynthesize(inv, taiji, 0, { requireNewOutput: true });
  assert.equal(stNewOnly.ok, false);
  assert.equal(stNewOnly.status, 'already-owned');

  const blocked = Synth.synthesize(inv, taiji, 0, { requireNewOutput: true });
  assert.equal(blocked.ok, false);
  assert.equal(inv['gua-01'], 2);
});

test('check/apply 传入 { preserveLastCopy: true } 走安全规则', () => {
  const inv = { 'gua-01': 1, 'gua-02': 2 };
  const st = Synth.check(inv, taiji, 0, { preserveLastCopy: true });
  assert.equal(st.ok, false);
  assert.equal(st.status, 'only-last-copy');

  const blocked = Synth.apply(inv, taiji, { preserveLastCopy: true });
  assert.equal(blocked.ok, false);
  assert.equal(inv['gua-01'], 1);

  inv['gua-01'] = 2;
  const applied = Synth.apply(inv, taiji, { preserveLastCopy: true });
  assert.equal(applied.ok, true);
  assert.equal(inv['gua-01'], 1);
  assert.equal(inv['gua-02'], 1);
});

test('summarizeRecipes 正确分类所有配方状态', () => {
  const inv = {
    'gua-01': 2,
    'gua-02': 2, // recipe-taiji: ready (new output)
    'metal-lead': 1,
    'metal-quicksilver': 1, // recipe-gold: only-last-copy
    ...Object.fromEntries(world.inputs.map(id => [id, 2])), // recipe-world: insufficient-stardust at dust=50
  };
  const sum = Synth.summarizeRecipes(inv, pool.recipes, 50);

  assert.equal(sum.total, pool.recipes.length);
  assert.equal(sum.ready, 1);
  assert.equal(sum.readyNewOutput, 1);
  assert.equal(sum.blockedByLastCopy, 1);
  assert.equal(sum.blockedByStardust, 1);
  assert.equal(sum.blockedByMissing, pool.recipes.length - 3);
});

test('无效配方与空库存不会抛异常', () => {
  const st = Synth.canSynthesize(null, null, 0);
  assert.equal(st.ok, false);
  assert.equal(st.status, 'invalid');

  const res = Synth.synthesize({}, null, 0);
  assert.equal(res.ok, false);
  assert.equal(res.status, 'invalid');
});

test('安全合成完成后可正常推进合成类每日委托', () => {
  const inv = { 'gua-01': 2, 'gua-02': 2 };
  const items = [{ id: 'synth1', progress: 0, claimed: false }];

  const res = Synth.synthesize(inv, taiji, 0);
  assert.equal(res.ok, true);
  assert.equal(Quests.progress(items, 'synth', 1), true);
  assert.equal(Quests.isDone(items[0]), true);
  assert.equal(inv['gua-01'], 1);
  assert.equal(inv['gua-02'], 1);
});
