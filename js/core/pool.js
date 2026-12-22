/* 卡池纯逻辑：按档位与卡包抽卡、套装查询。不碰 DOM，node 与浏览器共用。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaPool = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TIERS = ['N', 'R', 'SR', 'SSR', 'UR'];
  const TIER_COUNT = TIERS.length;
  const RARE_FLOOR = 1; // 「稀有包」最低档位索引（R）
  const NAME_PACK_WEIGHTS = [898, 300, 120, 25, 4];

  function rngFrom(seed) {
    let a = seed >>> 0 || 1;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createPool(data) {
    const cards = new Map();
    const byTier = TIERS.map(() => []);
    const bySet = new Map();
    const byElement = new Map();
    for (const card of data.cards) {
      cards.set(card.id, card);
      const t = TIERS.indexOf(card.rarity);
      if (t < 0) throw new Error(`未知稀有度 ${card.rarity} (${card.id})`);
      byTier[t].push(card.id);
      if (!bySet.has(card.set)) bySet.set(card.set, []);
      bySet.get(card.set).push(card.id);
      if (card.element && card.element !== '—') {
        if (!byElement.has(card.element)) byElement.set(card.element, []);
        byElement.get(card.element).push(card.id);
      }
    }
    const sets = (data.sets || []).map(s => ({ ...s, ids: bySet.get(s.id) || [] }));
    const setById = new Map(sets.map(s => [s.id, s]));

    // 卡包 → 该包允许的档位（true 表示该包能出这一档）
    function packPresent(kind) {
      const present = TIERS.map(() => false);
      if (kind === 'base') return present.fill(true);
      if (kind === 'rare') {
        for (let t = RARE_FLOOR; t < TIER_COUNT; t++) present[t] = true;
        return present;
      }
      let ids = [];
      if (kind.startsWith('set:')) ids = setById.get(kind.slice(4))?.ids || [];
      else if (kind.startsWith('element:')) ids = byElement.get(kind.slice(8)) || [];
      for (const id of ids) present[TIERS.indexOf(cards.get(id).rarity)] = true;
      return present;
    }

    function cardsOf(kind) {
      if (kind === 'base') return [...cards.keys()];
      if (kind === 'rare') return byTier.slice(RARE_FLOOR).flat();
      if (kind.startsWith('set:')) return setById.get(kind.slice(4))?.ids || [];
      if (kind.startsWith('element:')) return byElement.get(kind.slice(8)) || [];
      return [];
    }

    /* 按卡包与等级概率算出每一档的权重；包里没有的档位剔除后按比例归一。 */
    function weights(kind, odds) {
      const present = packPresent(kind);
      let w = odds.map((p, t) => (present[t] ? p : 0));
      if (!w.some(x => x > 0)) w = NAME_PACK_WEIGHTS.map((x, t) => (present[t] ? x : 0));
      return w;
    }

    function pickTier(w, floor, rng) {
      let total = 0;
      for (let t = 0; t < TIER_COUNT; t++) if (t >= floor && w[t] > 0) total += w[t];
      if (total <= 0) {
        // 保底档位这个包里没有：退到包里最高的一档，绝不跨包发卡
        for (let t = TIER_COUNT - 1; t >= 0; t--) if (w[t] > 0) return t;
        return 0;
      }
      let v = rng() * total;
      for (let t = floor; t < TIER_COUNT; t++) {
        if (w[t] > 0) {
          v -= w[t];
          if (v < 0) return t;
        }
      }
      for (let t = TIER_COUNT - 1; t >= 0; t--) if (w[t] > 0) return t;
      return 0;
    }

    // 每个卡包按档位分好组（懒加载缓存），抽卡只在本包的组里取，绝不跨包
    const groupCache = new Map();
    function groupsOf(kind) {
      if (groupCache.has(kind)) return groupCache.get(kind);
      const groups = TIERS.map(() => []);
      for (const id of cardsOf(kind)) groups[TIERS.indexOf(cards.get(id).rarity)].push(id);
      groupCache.set(kind, groups);
      return groups;
    }

    /* 抽一张：kind 是卡包，odds 是等级概率，floor 是保底强制最低档。 */
    function draw(kind, odds, floor, rng) {
      const groups = groupsOf(kind);
      const present = groups.map(g => g.length > 0);
      let w = odds.map((p, t) => (present[t] ? p : 0));
      if (!w.some(x => x > 0)) w = NAME_PACK_WEIGHTS.map((x, t) => (present[t] ? x : 0));
      const tier = pickTier(w, floor | 0, rng);
      const pool = groups[tier].length ? groups[tier] : groups.findLast(g => g.length);
      if (!pool || !pool.length) throw new Error(`空卡包 ${kind}`);
      return pool[Math.floor(rng() * pool.length)];
    }

    return {
      TIERS,
      raw: data,
      cards,
      byTier,
      sets,
      recipes: data.recipes || [],
      card: id => cards.get(id),
      tierIndex: id => TIERS.indexOf(cards.get(id).rarity),
      tier: id => cards.get(id).rarity,
      cardsOf,
      packPresent,
      weights,
      draw,
      set: id => setById.get(id),
      size: cards.size,
    };
  }

  return { createPool, TIERS, rngFrom };
});
