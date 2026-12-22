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
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createPool(data) {
    const raw = data || {};
    const rawCards = Array.isArray(raw.cards) ? raw.cards : [];
    const cards = new Map();
    const tierById = new Map();
    const byTier = TIERS.map(() => []);
    const bySet = new Map();
    const byElement = new Map();
    const allCardIds = [];
    for (const card of rawCards) {
      cards.set(card.id, card);
      const t = TIERS.indexOf(card.rarity);
      if (t < 0) throw new Error(`未知稀有度 ${card.rarity} (${card.id})`);
      tierById.set(card.id, t);
      byTier[t].push(card.id);
      allCardIds.push(card.id);
      if (!bySet.has(card.set)) bySet.set(card.set, []);
      bySet.get(card.set).push(card.id);
      if (card.element && card.element !== '—') {
        if (!byElement.has(card.element)) byElement.set(card.element, []);
        byElement.get(card.element).push(card.id);
      }
    }
    const rareCardIds = byTier.slice(RARE_FLOOR).flat();
    const sets = (Array.isArray(raw.sets) ? raw.sets : []).map(s => ({ ...s, ids: bySet.get(s.id) || [] }));
    const setById = new Map(sets.map(s => [s.id, s]));

    function cardsOf(kind) {
      if (typeof kind !== 'string') return [];
      if (kind === 'base') return allCardIds.slice();
      if (kind === 'rare') return rareCardIds.slice();
      if (kind.startsWith('set:')) return setById.get(kind.slice(4))?.ids || [];
      if (kind.startsWith('element:')) return byElement.get(kind.slice(8)) || [];
      return [];
    }

    // 每个卡包按档位分好组与元数据（懒加载缓存），抽卡只在本包的组里取，绝不跨包
    const packCache = new Map();
    let lastKind = null;
    let lastInfo = null;
    function packInfo(kind) {
      if (kind === lastKind && lastInfo !== null) return lastInfo;
      const key = typeof kind === 'string' ? kind : '';
      let info = packCache.get(key);
      if (!info) {
        let groups;
        if (key === 'base') {
          groups = byTier;
        } else if (key === 'rare') {
          groups = [[], byTier[1], byTier[2], byTier[3], byTier[4]];
        } else {
          groups = TIERS.map(() => []);
          const ids = cardsOf(key);
          for (let i = 0; i < ids.length; i++) {
            const id = ids[i];
            const t = tierById.get(id);
            if (t !== undefined) groups[t].push(id);
          }
        }
        const present = new Array(TIER_COUNT);
        let maxTier = -1;
        let allPresent = true;
        for (let t = 0; t < TIER_COUNT; t++) {
          const has = groups[t].length > 0;
          present[t] = has;
          if (has) maxTier = t;
          else allPresent = false;
        }
        info = { groups, present, maxTier, allPresent };
        packCache.set(key, info);
      }
      lastKind = kind;
      lastInfo = info;
      return info;
    }

    // 卡包 → 该包允许的档位（true 表示该包能出这一档）
    function packPresent(kind) {
      return packInfo(kind).present.slice();
    }

    /* 按卡包与等级概率算出每一档的权重；包里没有的档位剔除后按比例归一。 */
    function weights(kind, odds) {
      const present = packInfo(kind).present;
      const w = new Array(TIER_COUNT);
      let sum = 0;
      for (let t = 0; t < TIER_COUNT; t++) {
        const p = odds && Number.isFinite(odds[t]) && odds[t] > 0 ? odds[t] : 0;
        const v = present[t] ? p : 0;
        w[t] = v;
        sum += v;
      }
      if (sum <= 0) {
        for (let t = 0; t < TIER_COUNT; t++) w[t] = present[t] ? NAME_PACK_WEIGHTS[t] : 0;
      }
      return w;
    }

    function groupsOf(kind) {
      return packInfo(kind).groups;
    }

    /* 抽一张：kind 是卡包，odds 是等级概率，floor 是保底强制最低档。热路径零数组分配。 */
    function draw(kind, odds, floor, rng) {
      const info = kind === lastKind && lastInfo !== null ? lastInfo : packInfo(kind);
      const maxTier = info.maxTier;
      if (maxTier < 0) throw new Error(`空卡包 ${kind}`);
      const groups = info.groups;
      const r = typeof rng === 'function' ? rng : Math.random;

      // 常规全档位无保底热路径（base 包 90%+ 抽卡走这里，零循环、零分支污染）
      if (info.allPresent && !floor && odds) {
        const p0 = odds[0], p1 = odds[1], p2 = odds[2], p3 = odds[3], p4 = odds[4];
        if (p0 >= 0 && p1 >= 0 && p2 >= 0 && p3 >= 0 && p4 >= 0) {
          const total = p0 + p1 + p2 + p3 + p4;
          if (total > 0 && Number.isFinite(total)) {
            let v = r() * total;
            let tier = 4;
            if (v < p0) tier = 0;
            else if ((v -= p0) < p1) tier = 1;
            else if ((v -= p1) < p2) tier = 2;
            else if ((v -= p2) < p3) tier = 3;
            const bucket = groups[tier];
            let idx = (r() * bucket.length) | 0;
            if (idx < 0) idx = 0;
            else if (idx >= bucket.length) idx = bucket.length - 1;
            return bucket[idx];
          }
        }
      }

      const present = info.present;
      let f = Number.isFinite(floor) ? Math.floor(floor) : 0;
      if (f < 0) f = 0;
      else if (f >= TIER_COUNT) f = TIER_COUNT - 1;

      // 先按 odds 在 [f, TIER_COUNT) 区间求总权重
      let total = 0;
      let useFallback = false;
      if (odds) {
        let anyOdds = false;
        for (let t = 0; t < TIER_COUNT; t++) {
          if (present[t]) {
            const p = odds[t];
            if (p > 0 && Number.isFinite(p)) {
              anyOdds = true;
              if (t >= f) total += p;
            }
          }
        }
        if (!anyOdds) useFallback = true;
      } else {
        useFallback = true;
      }

      if (useFallback) {
        total = 0;
        for (let t = f; t < TIER_COUNT; t++) {
          if (present[t]) total += NAME_PACK_WEIGHTS[t];
        }
      }

      let tier = maxTier;
      if (total > 0) {
        let v = r() * total;
        if (!(v >= 0)) v = 0;
        if (useFallback) {
          for (let t = f; t < TIER_COUNT; t++) {
            if (present[t]) {
              v -= NAME_PACK_WEIGHTS[t];
              if (v < 0) { tier = t; break; }
            }
          }
        } else {
          for (let t = f; t < TIER_COUNT; t++) {
            if (present[t]) {
              const p = odds[t];
              if (p > 0 && Number.isFinite(p)) {
                v -= p;
                if (v < 0) { tier = t; break; }
              }
            }
          }
        }
      }

      const bucket = groups[tier].length ? groups[tier] : groups[maxTier];
      let idx = Math.floor(r() * bucket.length);
      if (!(idx >= 0)) idx = 0;
      else if (idx >= bucket.length) idx = bucket.length - 1;
      return bucket[idx];
    }

    return {
      TIERS,
      raw,
      cards,
      byTier,
      sets,
      recipes: raw.recipes || [],
      card: id => cards.get(id),
      tierIndex: id => { const t = tierById.get(id); return t === undefined ? -1 : t; },
      tier: id => { const c = cards.get(id); return c ? c.rarity : undefined; },
      cardsOf,
      groupsOf,
      packPresent,
      weights,
      draw,
      set: id => setById.get(id),
      size: cards.size,
    };
  }

  return { createPool, TIERS, rngFrom };
});
