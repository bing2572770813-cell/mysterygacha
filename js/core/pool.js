/* 卡池纯逻辑：按档位与卡包抽卡、套装查询与预建 O(1) 索引。不碰 DOM，node 与浏览器共用。 */
((root, factory) => {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (root) root.MysticaPool = api;
})(typeof self !== 'undefined' ? self : this, () => {
  const TIERS = ['N', 'R', 'SR', 'SSR', 'UR'];
  const TIER_COUNT = TIERS.length;
  const TIER_INDEX = new Map([
    ['N', 0],
    ['R', 1],
    ['SR', 2],
    ['SSR', 3],
    ['UR', 4],
  ]);
  const RARE_FLOOR = 1; // 「稀有包」最低档位索引（R）
  const NAME_PACK_WEIGHTS = [898, 300, 120, 25, 4];
  const EMPTY_IDS = Object.freeze([]);
  const EMPTY_PACK_INFO = Object.freeze({
    groups: Object.freeze(TIERS.map(() => EMPTY_IDS)),
    present: Object.freeze(TIERS.map(() => false)),
    maxTier: -1,
    allPresent: false,
    totalCount: 0,
  });

  function hashString(text) {
    const len = text.length;
    let h = 0x811c9dc5;
    for (let i = 0; i < len; i++) {
      const code = text.charCodeAt(i);
      if (code >= 0x80) {
        h = 0x811c9dc5;
        for (const ch of text.normalize('NFKC')) {
          h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0;
        }
        return h;
      }
      h = Math.imul(h ^ code, 0x01000193) >>> 0;
    }
    return h;
  }

  function normalizeSeed(seed) {
    if (typeof seed === 'string') return hashString(seed) || 1;
    if (typeof seed === 'bigint') {
      const lo = Number(seed & 0xffffffffn) >>> 0;
      const hi = Number((seed >> 32n) & 0xffffffffn) >>> 0;
      return lo ^ hi || 1;
    }
    if (typeof seed !== 'number' || !Number.isFinite(seed)) return 1;
    if (seed < -0x80000000 || seed > 0xffffffff) {
      const lo = seed >>> 0;
      const hi = Math.floor(seed / 4294967296) >>> 0;
      return lo ^ hi || 1;
    }
    return seed >>> 0 || 1;
  }

  function rngFrom(seed) {
    let a = normalizeSeed(seed);
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pushBucket(map, key, id) {
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    list.push(id);
  }

  function buildCardIndex(rawCards) {
    const cards = new Map();
    const tierById = new Map();
    const byTier = TIERS.map(() => []);
    const bySet = new Map();
    const byElement = new Map();
    const byTradition = new Map();
    const bySystem = new Map();
    const allCardIds = [];

    if (Array.isArray(rawCards)) {
      for (let i = 0; i < rawCards.length; i++) {
        const card = rawCards[i];
        if (!card || typeof card !== 'object') continue;
        const id = card.id;
        if (typeof id !== 'string' || !id || cards.has(id)) continue;
        const t = TIER_INDEX.get(card.rarity);
        if (t === undefined) continue;
        cards.set(id, card);
        tierById.set(id, t);
        byTier[t].push(id);
        allCardIds.push(id);
        if (typeof card.set === 'string' && card.set) pushBucket(bySet, card.set, id);
        if (typeof card.element === 'string' && card.element && card.element !== '—') {
          pushBucket(byElement, card.element, id);
        }
        if (typeof card.tradition === 'string' && card.tradition && card.tradition !== '—') {
          pushBucket(byTradition, card.tradition, id);
        }
        if (typeof card.system === 'string' && card.system && card.system !== '—') {
          pushBucket(bySystem, card.system, id);
        }
      }
    }

    const byRarity = new Map();
    const byTierCounts = new Array(TIER_COUNT);
    const byRarityCounts = {};
    let rareCount = 0;
    for (let t = 0; t < TIER_COUNT; t++) {
      const bucket = byTier[t];
      const name = TIERS[t];
      byRarity.set(name, bucket);
      byTierCounts[t] = bucket.length;
      byRarityCounts[name] = bucket.length;
      if (t >= RARE_FLOOR) rareCount += bucket.length;
    }

    const rareCardIds = new Array(rareCount);
    let rPos = 0;
    for (let t = RARE_FLOOR; t < TIER_COUNT; t++) {
      const bucket = byTier[t];
      for (let i = 0; i < bucket.length; i++) rareCardIds[rPos++] = bucket[i];
    }

    const counts = Object.freeze({
      total: allCardIds.length,
      rare: rareCount,
      byTier: Object.freeze(byTierCounts),
      byRarity: Object.freeze(byRarityCounts),
      sets: bySet.size,
      elements: byElement.size,
      traditions: byTradition.size,
      systems: bySystem.size,
    });

    return {
      sourceLength: Array.isArray(rawCards) ? rawCards.length : 0,
      cards,
      tierById,
      byTier,
      byRarity,
      bySet,
      byElement,
      byTradition,
      bySystem,
      allCardIds,
      rareCardIds,
      counts,
    };
  }

  const EMPTY_CARD_INDEX = buildCardIndex(EMPTY_IDS);
  const CARD_INDEX_CACHE = new WeakMap();

  /* 对卡片数组按引用 WeakMap 记忆化建索引，避免热路径反复 O(n) 扫描与中间数组分配。 */
  function indexCards(rawCards) {
    if (!Array.isArray(rawCards)) return EMPTY_CARD_INDEX;
    const cached = CARD_INDEX_CACHE.get(rawCards);
    if (cached && cached.sourceLength === rawCards.length) return cached;
    const built = buildCardIndex(rawCards);
    CARD_INDEX_CACHE.set(rawCards, built);
    return built;
  }

  function createPool(data) {
    const raw = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    const idx = Array.isArray(raw.cards) ? indexCards(raw.cards) : EMPTY_CARD_INDEX;
    const { cards, tierById, byTier, byRarity, bySet, byElement, byTradition, bySystem, allCardIds, rareCardIds } = idx;

    const sets = [];
    const setById = new Map();
    if (Array.isArray(raw.sets)) {
      for (let i = 0; i < raw.sets.length; i++) {
        const s = raw.sets[i];
        if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !s.id || setById.has(s.id)) continue;
        const entry = { ...s, ids: bySet.get(s.id) || [] };
        sets.push(entry);
        setById.set(s.id, entry);
      }
    }

    const counts = Object.freeze({
      total: idx.counts.total,
      rare: idx.counts.rare,
      byTier: idx.counts.byTier,
      byRarity: idx.counts.byRarity,
      sets: sets.length,
      elements: idx.counts.elements,
      traditions: idx.counts.traditions,
      systems: idx.counts.systems,
    });

    function rawIdsOf(kind) {
      if (typeof kind !== 'string' || !kind) return EMPTY_IDS;
      if (kind === 'base') return allCardIds;
      if (kind === 'rare') return rareCardIds;
      if (kind.startsWith('set:')) {
        const s = setById.get(kind.slice(4));
        return s ? s.ids : EMPTY_IDS;
      }
      if (kind.startsWith('element:')) return byElement.get(kind.slice(8)) || EMPTY_IDS;
      if (kind.startsWith('tradition:')) return byTradition.get(kind.slice(10)) || EMPTY_IDS;
      if (kind.startsWith('system:')) return bySystem.get(kind.slice(7)) || EMPTY_IDS;
      if (kind.startsWith('rarity:')) return byRarity.get(kind.slice(7)) || EMPTY_IDS;
      return EMPTY_IDS;
    }

    function cardsOf(kind) {
      if (typeof kind !== 'string' || !kind) return [];
      if (kind === 'base') return allCardIds.slice();
      if (kind === 'rare') return rareCardIds.slice();
      if (kind.startsWith('set:')) return setById.get(kind.slice(4))?.ids || [];
      if (kind.startsWith('element:')) return byElement.get(kind.slice(8)) || [];
      if (kind.startsWith('tradition:')) return byTradition.get(kind.slice(10)) || [];
      if (kind.startsWith('system:')) return bySystem.get(kind.slice(7)) || [];
      if (kind.startsWith('rarity:')) return byRarity.get(kind.slice(7)) || [];
      return [];
    }

    function countOf(kind) {
      return rawIdsOf(kind).length;
    }

    /* 多条件交集检索：从最小命中的索引桶出发，避免全表 O(n) 扫描与多余中间数组。 */
    function query(criteria) {
      if (!criteria || typeof criteria !== 'object' || Array.isArray(criteria)) return [];
      let base = null;
      let hasFilter = false;
      const pickSmallest = (bucket) => {
        if (!bucket || bucket.length === 0) return false;
        if (base === null || bucket.length < base.length) base = bucket;
        return true;
      };

      let wantTier = -1;
      if (criteria.tier !== undefined) {
        hasFilter = true;
        if (
          typeof criteria.tier !== 'number' ||
          !Number.isInteger(criteria.tier) ||
          criteria.tier < 0 ||
          criteria.tier >= TIER_COUNT
        ) {
          return [];
        }
        wantTier = criteria.tier;
        if (!pickSmallest(byTier[wantTier])) return [];
      }
      if (criteria.rarity !== undefined) {
        hasFilter = true;
        const rt = TIER_INDEX.get(criteria.rarity);
        if (rt === undefined || (wantTier >= 0 && wantTier !== rt)) return [];
        wantTier = rt;
        if (!pickSmallest(byTier[rt])) return [];
      }
      let wantSet = null;
      if (criteria.set !== undefined) {
        hasFilter = true;
        if (typeof criteria.set !== 'string' || !criteria.set) return [];
        wantSet = criteria.set;
        if (!pickSmallest(bySet.get(wantSet))) return [];
      }
      let wantElement = null;
      if (criteria.element !== undefined) {
        hasFilter = true;
        if (typeof criteria.element !== 'string' || !criteria.element) return [];
        wantElement = criteria.element;
        if (!pickSmallest(byElement.get(wantElement))) return [];
      }
      let wantTradition = null;
      if (criteria.tradition !== undefined) {
        hasFilter = true;
        if (typeof criteria.tradition !== 'string' || !criteria.tradition) return [];
        wantTradition = criteria.tradition;
        if (!pickSmallest(byTradition.get(wantTradition))) return [];
      }
      let wantSystem = null;
      if (criteria.system !== undefined) {
        hasFilter = true;
        if (typeof criteria.system !== 'string' || !criteria.system) return [];
        wantSystem = criteria.system;
        if (!pickSmallest(bySystem.get(wantSystem))) return [];
      }

      if (!hasFilter) return allCardIds.slice();
      if (!base || base.length === 0) return [];

      const out = [];
      for (let i = 0; i < base.length; i++) {
        const id = base[i];
        if (wantTier >= 0 && tierById.get(id) !== wantTier) continue;
        const card = cards.get(id);
        if (!card) continue;
        if (wantSet !== null && card.set !== wantSet) continue;
        if (wantElement !== null && card.element !== wantElement) continue;
        if (wantTradition !== null && card.tradition !== wantTradition) continue;
        if (wantSystem !== null && card.system !== wantSystem) continue;
        out.push(id);
      }
      return out;
    }

    // 每个卡包按档位分好组与元数据（懒加载缓存；空包复用共享 EMPTY_PACK_INFO 防止缓存膨胀）
    const packCache = new Map();
    let lastKind = null;
    let lastInfo = null;
    function packInfo(kind) {
      if (kind === lastKind && lastInfo !== null) return lastInfo;
      if (typeof kind !== 'string' || !kind) return EMPTY_PACK_INFO;
      let info = packCache.get(kind);
      if (!info) {
        let groups;
        if (kind === 'base') {
          groups = byTier;
        } else if (kind === 'rare') {
          groups = [EMPTY_IDS, byTier[1], byTier[2], byTier[3], byTier[4]];
        } else {
          const ids = rawIdsOf(kind);
          if (ids.length === 0) return EMPTY_PACK_INFO;
          groups = TIERS.map(() => []);
          for (let i = 0; i < ids.length; i++) {
            const id = ids[i];
            const t = tierById.get(id);
            if (t !== undefined) groups[t].push(id);
          }
        }
        const present = new Array(TIER_COUNT);
        let maxTier = -1;
        let allPresent = true;
        let totalCount = 0;
        for (let t = 0; t < TIER_COUNT; t++) {
          const n = groups[t].length;
          const has = n > 0;
          present[t] = has;
          totalCount += n;
          if (has) maxTier = t;
          else allPresent = false;
        }
        if (maxTier < 0) return EMPTY_PACK_INFO;
        info = { groups, present, maxTier, allPresent, totalCount };
        packCache.set(kind, info);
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
        const p0 = odds[0];
        const p1 = odds[1];
        const p2 = odds[2];
        const p3 = odds[3];
        const p4 = odds[4];
        if (p0 >= 0 && p1 >= 0 && p2 >= 0 && p3 >= 0 && p4 > 0) {
          const total = p0 + p1 + p2 + p3 + p4;
          if (total > 0 && Number.isFinite(total)) {
            let v = r() * total;
            if (!(v >= 0)) v = 0;
            let tier = 4;
            if (v < p0) tier = 0;
            else if ((v -= p0) < p1) tier = 1;
            else if ((v -= p1) < p2) tier = 2;
            else if ((v -= p2) < p3) tier = 3;
            const bucket = groups[tier];
            const bLen = bucket.length;
            const rawIdx = r() * bLen;
            const idx = rawIdx >= bLen ? bLen - 1 : rawIdx > 0 ? rawIdx | 0 : 0;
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
      if (total > 0 && Number.isFinite(total)) {
        let v = r() * total;
        if (!(v >= 0)) v = 0;
        if (useFallback) {
          for (let t = f; t < TIER_COUNT; t++) {
            if (present[t]) {
              v -= NAME_PACK_WEIGHTS[t];
              if (v < 0) {
                tier = t;
                break;
              }
            }
          }
        } else {
          let lastPresentWithOdds = maxTier;
          for (let t = f; t < TIER_COUNT; t++) {
            if (present[t]) {
              const p = odds[t];
              if (p > 0 && Number.isFinite(p)) {
                lastPresentWithOdds = t;
                v -= p;
                if (v < 0) {
                  tier = t;
                  break;
                }
              }
            }
          }
          if (v >= 0) tier = lastPresentWithOdds;
        }
      }

      const bucket = groups[tier].length ? groups[tier] : groups[maxTier];
      const bLen = bucket.length;
      const rawIdx = r() * bLen;
      const idx = rawIdx >= bLen ? bLen - 1 : rawIdx > 0 ? Math.floor(rawIdx) : 0;
      return bucket[idx];
    }

    return {
      TIERS,
      raw,
      cards,
      byTier,
      byRarity,
      bySet,
      byElement,
      byTradition,
      bySystem,
      counts,
      sets,
      recipes: Array.isArray(raw.recipes) ? raw.recipes : [],
      has: (id) => cards.has(id),
      card: (id) => cards.get(id),
      tierIndex: (id) => {
        const t = tierById.get(id);
        return t === undefined ? -1 : t;
      },
      tier: (id) => {
        const c = cards.get(id);
        return c ? c.rarity : undefined;
      },
      cardsOf,
      countOf,
      query,
      groupsOf,
      packPresent,
      weights,
      draw,
      set: (id) => setById.get(id),
      size: cards.size,
    };
  }

  return { createPool, indexCards, TIERS, rngFrom };
});
