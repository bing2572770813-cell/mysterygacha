import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { test } from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const Pool = require('../js/core/pool.js');
const Prng = require('../js/core/prng.js');
const Econ = require('../js/core/economy.js');
const Draw = require('../js/core/draw.js');
const Quests = require('../js/core/quests.js');

const poolSrc = readFileSync(new URL('../js/core/pool.js', import.meta.url), 'utf8');
const prngSrc = readFileSync(new URL('../js/core/prng.js', import.meta.url), 'utf8');
const data = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const pool = Pool.createPool(data);

function refFnv1aNfkc(text) {
  let h = 0x811c9dc5;
  for (const ch of String(text).normalize('NFKC')) {
    h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0;
  }
  return h;
}

function refHashKey(text, salt) {
  let seed = 0;
  const add = Number.isFinite(salt) ? salt | 0 : 0;
  for (const ch of String(text)) {
    seed = (Math.imul(seed ^ ch.charCodeAt(0), 131) + add) >>> 0;
  }
  return seed || 1;
}

function linearQuery(cards, criteria) {
  return cards
    .filter((c) => {
      if (criteria.tier !== undefined && Pool.TIERS.indexOf(c.rarity) !== criteria.tier) return false;
      if (criteria.rarity !== undefined && c.rarity !== criteria.rarity) return false;
      if (criteria.set !== undefined && c.set !== criteria.set) return false;
      if (criteria.element !== undefined && c.element !== criteria.element) return false;
      if (criteria.tradition !== undefined && c.tradition !== criteria.tradition) return false;
      if (criteria.system !== undefined && c.system !== criteria.system) return false;
      return true;
    })
    .map((c) => c.id);
}

test('UMD & CJS exports: MysticaPool and MysticaPrng mount cleanly in browser-like globals and CommonJS', () => {
  assert.equal(typeof Pool.createPool, 'function');
  assert.equal(typeof Pool.indexCards, 'function');
  assert.equal(typeof Pool.rngFrom, 'function');
  assert.deepEqual(Pool.TIERS, ['N', 'R', 'SR', 'SSR', 'UR']);

  assert.equal(typeof Prng.rngFrom, 'function');
  assert.equal(Prng.mulberry32, Prng.rngFrom);
  assert.equal(typeof Prng.normalizeSeed, 'function');
  assert.equal(typeof Prng.hash, 'function');
  assert.equal(typeof Prng.hashKey, 'function');
  assert.equal(typeof Prng.pick, 'function');
  assert.equal(typeof Prng.randInt, 'function');
  assert.equal(typeof Prng.pickWeightedIndex, 'function');
  assert.equal(typeof Prng.pickWeighted, 'function');

  // Browser UMD with `self`
  const browserSandbox = {};
  browserSandbox.self = browserSandbox;
  vm.runInNewContext(prngSrc, browserSandbox);
  vm.runInNewContext(poolSrc, browserSandbox);
  assert.ok(browserSandbox.MysticaPrng, 'MysticaPrng must attach to self');
  assert.ok(browserSandbox.MysticaPool, 'MysticaPool must attach to self');
  assert.equal(browserSandbox.MysticaPrng.rngFrom(42)(), Prng.rngFrom(42)());
  assert.equal(browserSandbox.MysticaPool.rngFrom(42)(), Pool.rngFrom(42)());
  const umdPool = browserSandbox.MysticaPool.createPool(data);
  assert.equal(umdPool.size, data.cards.length);
  assert.equal(umdPool.counts.total, data.cards.length);

  // Browser UMD without `self` (falls back to `this`)
  const thisSandbox = {};
  vm.runInNewContext(prngSrc, thisSandbox);
  vm.runInNewContext(poolSrc, thisSandbox);
  assert.ok(thisSandbox.MysticaPrng, 'MysticaPrng must attach to root `this` when self is absent');
  assert.ok(thisSandbox.MysticaPool, 'MysticaPool must attach to root `this` when self is absent');
});

test('PRNG determinism, cross-module parity, ASCII/Unicode hash parity, and distribution sanity', () => {
  // Exact determinism for numeric, negative, 64-bit, bigint, and string seeds
  const seeds = [1, 7, 42, 20261208, -1, -99999, 2 ** 40, 2 ** 41, 12345678901234567890n, 'mystica', '2026-12-24'];
  for (const s of seeds) {
    const a = Prng.rngFrom(s);
    const b = Prng.rngFrom(s);
    const c = Pool.rngFrom(s);
    for (let i = 0; i < 50; i++) {
      const va = a();
      const vb = b();
      const vc = c();
      assert.equal(va, vb, `Prng.rngFrom(${String(s)}) non-deterministic at step ${i}`);
      assert.equal(va, vc, `Pool.rngFrom(${String(s)}) diverged from Prng.rngFrom at step ${i}`);
      assert.ok(Number.isFinite(va) && va >= 0 && va < 1);
    }
  }

  // Exact hash parity between ASCII fast path and NFKC reference
  const hashSamples = [
    '',
    'egypt-aten',
    'gua-01',
    '2026-12-24',
    'ASCII_123!@#',
    '太阳',
    'ＡＢＣ', // fullwidth -> NFKC folds to ABC
    'e\u0301', // combining acute accent
    '\u00e9', // precomposed é (NFKC equal to e\u0301)
    '🜂🜁🜃🜄', // astral alchemical symbols
  ];
  for (const s of hashSamples) {
    assert.equal(Prng.hash(s), refFnv1aNfkc(s), `hash parity mismatch for ${JSON.stringify(s)}`);
  }
  assert.equal(Prng.hash('ＡＢＣ'), Prng.hash('ABC'), 'NFKC fullwidth folding must match');
  assert.equal(Prng.hash('e\u0301'), Prng.hash('\u00e9'), 'NFKC combining accent must match');

  // Exact hashKey parity across BMP, date keys, salts, and astral surrogate pairs
  const keySamples = ['', '2026-12-08', '2026-12-24', 'egypt-aten', '神秘学', '🜂key'];
  for (const s of keySamples) {
    for (const salt of [0, 7, -13, 999]) {
      assert.equal(Prng.hashKey(s, salt), refHashKey(s, salt), `hashKey mismatch for ${s} / ${salt}`);
    }
  }

  // Seeded Draw.run and daily Quests reproducibility
  const d1 = Draw.run(pool, Econ, {
    kind: 'base',
    count: 10,
    level: 12,
    seed: 20261224,
    pity: Econ.newPity(),
    owned: {},
  });
  const d2 = Draw.run(pool, Econ, {
    kind: 'base',
    count: 10,
    level: 12,
    seed: 20261224,
    pity: Econ.newPity(),
    owned: {},
  });
  assert.deepEqual(d1, d2);
  assert.deepEqual(Quests.pickDaily('2026-12-24'), Quests.pickDaily('2026-12-24'));

  // Distribution sanity: randInt uniformity (chi-square over 6 buckets, df=5, p=0.001 critical = 20.52)
  const rng = Prng.rngFrom(20260501);
  const intBuckets = new Array(6).fill(0);
  const N = 30000;
  for (let i = 0; i < N; i++) {
    const v = Prng.randInt(1, 6, rng);
    assert.ok(Number.isInteger(v) && v >= 1 && v <= 6);
    intBuckets[v - 1] += 1;
  }
  const exp = N / 6;
  const chi2 = intBuckets.reduce((acc, c) => acc + (c - exp) ** 2 / exp, 0);
  assert.ok(chi2 < 20.52, `randInt chi2=${chi2.toFixed(2)} exceeded threshold`);

  // Weighted pick distribution sanity: [70, 20, 10]
  const wCounts = [0, 0, 0];
  const items = ['A', 'B', 'C'];
  const weights = [70, 20, 10];
  const wrng = Prng.rngFrom(98765);
  for (let i = 0; i < 20000; i++) {
    const picked = Prng.pickWeighted(items, weights, wrng);
    wCounts[items.indexOf(picked)] += 1;
  }
  assert.ok(Math.abs(wCounts[0] / 20000 - 0.7) < 0.02, `expected ~0.70, got ${wCounts[0] / 20000}`);
  assert.ok(Math.abs(wCounts[1] / 20000 - 0.2) < 0.02, `expected ~0.20, got ${wCounts[1] / 20000}`);
  assert.ok(Math.abs(wCounts[2] / 20000 - 0.1) < 0.02, `expected ~0.10, got ${wCounts[2] / 20000}`);
});

test('Pool pre-built indexes & WeakMap cache match linear scan 100% across all 800 cards', () => {
  const allCards = data.cards;

  // WeakMap memoization: same array reference returns exact cached index object
  const idx1 = Pool.indexCards(allCards);
  const idx2 = Pool.indexCards(allCards);
  assert.strictEqual(idx1, idx2, 'indexCards must return WeakMap-memoized index for same array reference');

  // Length mutation invalidates WeakMap entry safely
  const mutable = allCards.slice(0, 10);
  const m1 = Pool.indexCards(mutable);
  assert.equal(m1.counts.total, 10);
  mutable.push(allCards[10]);
  const m2 = Pool.indexCards(mutable);
  assert.notStrictEqual(m1, m2);
  assert.equal(m2.counts.total, 11);

  // Summary counts parity
  const expectedTierCounts = Pool.TIERS.map((r) => allCards.filter((c) => c.rarity === r).length);
  assert.equal(pool.counts.total, allCards.length);
  assert.equal(pool.counts.rare, allCards.filter((c) => c.rarity !== 'N').length);
  assert.deepEqual([...pool.counts.byTier], expectedTierCounts);
  for (let t = 0; t < Pool.TIERS.length; t++) {
    const r = Pool.TIERS[t];
    assert.equal(pool.counts.byRarity[r], expectedTierCounts[t]);
    assert.deepEqual(
      pool.byRarity.get(r),
      allCards.filter((c) => c.rarity === r).map((c) => c.id)
    );
    assert.deepEqual(
      pool.cardsOf(`rarity:${r}`),
      allCards.filter((c) => c.rarity === r).map((c) => c.id)
    );
    assert.equal(pool.countOf(`rarity:${r}`), expectedTierCounts[t]);
  }
  assert.equal(pool.counts.sets, pool.sets.length);
  assert.equal(pool.countOf('base'), allCards.length);
  assert.equal(pool.countOf('rare'), pool.counts.rare);

  // Per-card lookup parity
  for (const c of allCards) {
    assert.equal(pool.has(c.id), true);
    assert.strictEqual(pool.card(c.id), c);
    assert.equal(pool.tier(c.id), c.rarity);
    assert.equal(pool.tierIndex(c.id), Pool.TIERS.indexOf(c.rarity));
  }

  // Set, element, tradition, system bucket parity
  for (const s of pool.sets) {
    const expIds = allCards.filter((c) => c.set === s.id).map((c) => c.id);
    assert.deepEqual(pool.bySet.get(s.id) || [], expIds);
    assert.deepEqual(pool.cardsOf(`set:${s.id}`), expIds);
    assert.equal(pool.countOf(`set:${s.id}`), expIds.length);
  }
  for (const [el, ids] of pool.byElement.entries()) {
    const expIds = allCards.filter((c) => c.element === el).map((c) => c.id);
    assert.deepEqual(ids, expIds);
    assert.deepEqual(pool.cardsOf(`element:${el}`), expIds);
    assert.equal(pool.countOf(`element:${el}`), expIds.length);
  }
  for (const [tr, ids] of pool.byTradition.entries()) {
    const expIds = allCards.filter((c) => c.tradition === tr).map((c) => c.id);
    assert.deepEqual(ids, expIds);
    assert.deepEqual(pool.cardsOf(`tradition:${tr}`), expIds);
    assert.equal(pool.countOf(`tradition:${tr}`), expIds.length);
  }
  for (const [sys, ids] of pool.bySystem.entries()) {
    const expIds = allCards.filter((c) => c.system === sys).map((c) => c.id);
    assert.deepEqual(ids, expIds);
    assert.deepEqual(pool.cardsOf(`system:${sys}`), expIds);
    assert.equal(pool.countOf(`system:${sys}`), expIds.length);
  }

  // Multi-criteria query() parity vs linear scan
  const sampleTradition = [...pool.byTradition.keys()][0];
  const sampleElement = [...pool.byElement.keys()][0];
  const sampleSystem = [...pool.bySystem.keys()][0];
  const sampleSet = pool.sets[0].id;
  const queries = [
    {},
    { rarity: 'UR' },
    { tier: 3 },
    { set: sampleSet },
    { tradition: sampleTradition },
    { element: sampleElement },
    { system: sampleSystem },
    { set: sampleSet, rarity: 'SR' },
    { tradition: sampleTradition, element: sampleElement },
    { tradition: sampleTradition, rarity: 'SSR' },
    { system: sampleSystem, tier: 2 },
    { set: sampleSet, rarity: 'UR', tier: 4 },
    { rarity: 'UR', tier: 0 }, // contradictory -> []
    { set: 'non-existent-set' },
    { tradition: 'non-existent-tradition' },
    { rarity: 'MYTHIC' },
    { tier: 99 },
    { tier: Number.NaN },
  ];
  for (const q of queries) {
    assert.deepEqual(pool.query(q), linearQuery(allCards, q), `query parity mismatch for ${JSON.stringify(q)}`);
  }
});

test('Malformed input resilience: pool.js never throws on corrupt data, unknown keys, or adversarial RNG/odds', () => {
  // createPool on null/undefined/primitives/arrays/corrupt entries
  for (const bad of [null, undefined, 0, 'bad', true, [], { cards: 'not-array', sets: 42, recipes: {} }]) {
    const p = Pool.createPool(bad);
    assert.equal(p.size, 0);
    assert.equal(p.counts.total, 0);
    assert.deepEqual(p.sets, []);
    assert.deepEqual(p.recipes, []);
    assert.deepEqual(p.cardsOf('base'), []);
    assert.equal(p.countOf('base'), 0);
    assert.deepEqual(p.packPresent('base'), [false, false, false, false, false]);
    assert.deepEqual(p.weights('base', [50, 30, 15, 4, 1]), [0, 0, 0, 0, 0]);
  }

  // indexCards on non-array inputs
  for (const bad of [null, undefined, {}, 'abc', 123]) {
    assert.equal(Pool.indexCards(bad).counts.total, 0);
  }

  // Mixed valid & malformed cards + sets (duplicates, unknown rarities, null entries, missing fields)
  const dirtyPool = Pool.createPool({
    cards: [
      null,
      undefined,
      'string-card',
      { id: '', rarity: 'N' },
      { id: 123, rarity: 'N' },
      { id: 'bad-rarity', rarity: 'MYTHIC', set: 's1' },
      { id: 'missing-rarity', set: 's1' },
      { id: 'c1', rarity: 'N', set: 's1', element: '火', tradition: '赫尔墨斯', system: '炼金' },
      { id: 'c1', rarity: 'UR', set: 's1' }, // duplicate ID ignored
      { id: 'c2', rarity: 'UR', set: null, element: '—', tradition: '', system: 42 },
    ],
    sets: [
      null,
      undefined,
      { id: '', name: 'empty' },
      { id: 's1', name: 'Set 1' },
      { id: 's1', name: 'Duplicate Set 1' },
      { id: 's-empty', name: 'Empty Set' },
    ],
    recipes: 'not-an-array',
  });
  assert.equal(dirtyPool.size, 2);
  assert.equal(dirtyPool.tier('c1'), 'N');
  assert.equal(dirtyPool.tier('c2'), 'UR');
  assert.equal(dirtyPool.has('bad-rarity'), false);
  assert.equal(dirtyPool.sets.length, 2);
  assert.deepEqual(dirtyPool.recipes, []);
  assert.deepEqual(dirtyPool.cardsOf('set:s1'), ['c1']);
  assert.deepEqual(dirtyPool.cardsOf('set:s-empty'), []);

  // Unknown keys / malformed inputs to lookup methods
  for (const badKey of [null, undefined, 0, Number.NaN, {}, [], '', 'set:', 'element:', 'tradition:', 'rarity:NOPE']) {
    assert.equal(pool.has(badKey), false);
    assert.equal(pool.card(badKey), undefined);
    assert.equal(pool.tier(badKey), undefined);
    assert.equal(pool.tierIndex(badKey), -1);
    assert.equal(pool.set(badKey), undefined);
    assert.deepEqual(pool.cardsOf(badKey), []);
    assert.equal(pool.countOf(badKey), 0);
    assert.deepEqual(pool.packPresent(badKey), [false, false, false, false, false]);
  }
  for (const badQuery of [
    null,
    undefined,
    0,
    Number.NaN,
    [],
    '',
    'base',
    { set: '' },
    { tier: -1 },
    { rarity: null },
  ]) {
    assert.deepEqual(pool.query(badQuery), []);
  }

  // Adversarial RNG, odds, and floor in pool.draw (must always return valid card in pack, never NaN/undefined)
  const badRngs = [
    () => Number.NaN,
    () => Number.POSITIVE_INFINITY,
    () => Number.NEGATIVE_INFINITY,
    () => -5,
    () => 0,
    () => 1,
    () => 1.5,
    () => 1e20,
  ];
  const badOddsList = [
    null,
    undefined,
    [],
    [Number.NaN, Number.NaN, Number.NaN, Number.NaN, Number.NaN],
    [-1, -2, -3, -4, -5],
    [Number.POSITIVE_INFINITY, 10, 0, 0, 0],
    [50, 50, 0, 0, 0],
    [0, 0, 0, 0, 0],
    Econ.levelOdds(1),
  ];
  const badFloors = [undefined, null, -5, 0, 2, 4, 99, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (const br of badRngs) {
    for (const bo of badOddsList) {
      for (const bf of badFloors) {
        const id = pool.draw('base', bo, bf, br);
        assert.ok(pool.has(id), `draw returned invalid card id: ${String(id)}`);
      }
    }
  }

  // Empty packs still throw /空卡包/
  assert.throws(() => pool.draw('set:no-such-set', Econ.levelOdds(1), 0, Prng.rngFrom(1)), /空卡包/);
  assert.throws(() => dirtyPool.draw('set:s-empty', Econ.levelOdds(1), 0, Prng.rngFrom(1)), /空卡包/);
});

test('Malformed input resilience: prng.js never throws or returns NaN / out-of-range indices', () => {
  const noProto = Object.create(null);
  const throwingObj = {
    toString() {
      throw new Error('boom');
    },
  };
  const badSeeds = [
    null,
    undefined,
    '',
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    true,
    false,
    Symbol('s'),
    {},
    [],
    noProto,
    throwingObj,
    0,
    -0,
  ];

  for (const s of badSeeds) {
    const n = Prng.normalizeSeed(s);
    assert.ok(Number.isInteger(n) && n >= 1 && n <= 0xffffffff, `invalid normalized seed for ${typeof s}: ${n}`);
    const g = Prng.rngFrom(s);
    const v = g();
    assert.ok(Number.isFinite(v) && v >= 0 && v < 1);
    const h = Prng.hash(s);
    assert.ok(Number.isInteger(h) && h >= 0 && h <= 0xffffffff);
    const hk = Prng.hashKey(s, Number.NaN);
    assert.ok(Number.isInteger(hk) && hk >= 1 && hk <= 0xffffffff);
  }

  // pick on empty / malformed lists and adversarial RNGs
  for (const badList of [
    null,
    undefined,
    [],
    '',
    123,
    true,
    { length: -5 },
    { length: Number.NaN },
    { length: Number.POSITIVE_INFINITY },
  ]) {
    assert.equal(Prng.pick(badList, Prng.rngFrom(1)), null);
    assert.equal(Prng.pickWeighted(badList, [1, 2], Prng.rngFrom(1)), null);
  }
  const sample = ['x', 'y', 'z'];
  for (const br of [
    () => Number.NaN,
    () => Number.NEGATIVE_INFINITY,
    () => Number.POSITIVE_INFINITY,
    () => -10,
    () => 0,
    () => 1,
    () => 999,
    null,
    'not-fn',
  ]) {
    const picked = Prng.pick(sample, br);
    assert.ok(sample.includes(picked), `pick returned unexpected ${String(picked)}`);
    const wp = Prng.pickWeighted(sample, [1, 2, 3], br);
    assert.ok(sample.includes(wp), `pickWeighted returned unexpected ${String(wp)}`);
  }

  // pickWeightedIndex & pickWeighted with NaN/Infinity/negative/zero weights
  assert.equal(Prng.pickWeightedIndex([], Prng.rngFrom(1)), -1);
  assert.equal(Prng.pickWeightedIndex(null, Prng.rngFrom(1)), -1);
  assert.equal(
    Prng.pickWeightedIndex([0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY], Prng.rngFrom(1)),
    -1
  );
  assert.equal(Prng.pickWeighted(sample, [0, -1, Number.NaN], Prng.rngFrom(1)), null);
  assert.equal(
    Prng.pickWeightedIndex([Number.NaN, -5, 3, Number.POSITIVE_INFINITY], () => 0.5),
    2
  );
  assert.equal(
    Prng.pickWeighted(sample, [Number.NaN, 0, 5], () => 0.9999),
    'z'
  );
  assert.ok(
    sample.includes(Prng.pickWeighted(sample, null, Prng.rngFrom(7))),
    'null weights falls back to uniform pick'
  );

  // randInt with NaN/Infinity/inverted/fractional bounds and adversarial RNGs
  assert.equal(Prng.randInt(Number.NaN, Number.NaN), 0);
  assert.equal(Prng.randInt(Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY), 0);
  assert.equal(Prng.randInt(Number.NaN, 5.9), 5);
  assert.equal(Prng.randInt(-3.7, Number.POSITIVE_INFINITY), -3);
  assert.equal(Prng.randInt(0.2, 0.8), 0);
  for (const br of [() => Number.NaN, () => -1, () => 0, () => 0.5, () => 1, () => Number.POSITIVE_INFINITY]) {
    const v1 = Prng.randInt(10, 2, br); // inverted bounds
    assert.ok(Number.isInteger(v1) && v1 >= 2 && v1 <= 10, `inverted randInt out of range: ${v1}`);
    const v2 = Prng.randInt(-5, -5, br);
    assert.equal(v2, -5);
  }
});

test('Hot-path micro-benchmark: indexed lookups, WeakMap cache, ASCII hash, and draw throughput', () => {
  const odds = Econ.levelOdds(20);
  const rng = Prng.rngFrom(20261224);
  const sampleSet = pool.sets[0].id;
  const sampleTradition = [...pool.byTradition.keys()][0];

  // Warmup
  for (let i = 0; i < 2000; i++) {
    pool.draw('base', odds, 0, rng);
    pool.query({ set: sampleSet, rarity: 'SR' });
    Prng.hash('egypt-aten');
  }

  // 1. 20,000 indexed query + countOf + card lookups
  const t0 = performance.now();
  let acc = 0;
  for (let i = 0; i < 20000; i++) {
    acc += pool.query({ set: sampleSet, rarity: 'SR' }).length;
    acc += pool.countOf(`tradition:${sampleTradition}`);
    if (pool.card('egypt-aten')) acc += 1;
  }
  const queryMs = performance.now() - t0;
  assert.ok(acc > 0);
  assert.ok(queryMs < 300, `20k indexed lookups too slow: ${queryMs.toFixed(1)}ms`);

  // 2. 100,000 pool.draw calls
  const t1 = performance.now();
  let hits = 0;
  for (let i = 0; i < 100000; i++) {
    if (pool.draw('base', odds, 0, rng)) hits += 1;
  }
  const drawMs = performance.now() - t1;
  assert.equal(hits, 100000);
  assert.ok(drawMs < 300, `100k pool.draw too slow: ${drawMs.toFixed(1)}ms`);

  // 3. 100,000 ASCII hash calls
  const t2 = performance.now();
  let hsum = 0;
  for (let i = 0; i < 100000; i++) {
    hsum ^= Prng.hash('egypt-aten');
  }
  const hashMs = performance.now() - t2;
  assert.ok(Number.isFinite(hsum));
  assert.ok(hashMs < 200, `100k ASCII hash too slow: ${hashMs.toFixed(1)}ms`);
});
