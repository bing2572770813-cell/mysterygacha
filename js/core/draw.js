/* 抽卡引擎纯逻辑：保底推进、按包出卡、成套保底、十连末位保底。
   不碰存档也不碰 DOM；rng 由调用方注入，因此可以在 node 里逐抽复现。 */
(function (root, factory) {
  const prng = (typeof module === 'object' && module.exports && typeof require === 'function')
    ? require('./prng.js')
    : (root && root['MysticaPrng']) || null;
  const api = factory(prng, root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (root) root.MysticaDraw = api;
})(typeof self !== 'undefined' ? self : this, function (prng, root) {
  'use strict';

  const HAS_OWN = Object.prototype.hasOwnProperty;
  const MAX_SAFE_PITY = Number.MAX_SAFE_INTEGER - 1;
  const MAX_RUN_COUNT = 1000000;
  const MAX_UNIT = 1 - 1 / 4294967296;
  const DEFAULT_ODDS = Object.freeze([51, 30, 14, 4, 1]);
  const EMPTY_LIST = Object.freeze([]);
  const POISON_KEYS = Object.freeze({ __proto__: null, constructor: true, prototype: true });

  const rngFrom = (prng && prng.rngFrom) || (root && root.MysticaPool && root.MysticaPool.rngFrom) || null;
  const hash = (prng && prng.hash) || null;

  function isRecord(val) {
    return val !== null && typeof val === 'object' && !Array.isArray(val);
  }

  function clampUnit(val) {
    if (!(val > 0)) return 0;
    if (val >= 1) return MAX_UNIT;
    return val;
  }

  function nextUnit(rng) {
    return clampUnit(rng());
  }

  function isOwned(map, id) {
    if (!map || typeof id !== 'string' || !HAS_OWN.call(map, id)) return false;
    const v = map[id];
    if (typeof v === 'number') return Number.isFinite(v) && v > 0;
    return Boolean(v);
  }

  function cloneOwnedMap(src) {
    const out = Object.create(null);
    if (!isRecord(src)) return out;
    const keys = Object.keys(src);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k === '__proto__' || POISON_KEYS[k]) continue;
      const v = src[k];
      if (typeof v === 'number') {
        if (Number.isFinite(v) && v > 0) out[k] = Math.floor(v);
      } else if (v) {
        out[k] = 1;
      }
    }
    return out;
  }

  function finiteNonNegInt(val, cap) {
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return 0;
    const n = Math.floor(val);
    return cap !== undefined && n > cap ? cap : n;
  }

  function getTierCount(pool) {
    return pool && Array.isArray(pool.TIERS) && pool.TIERS.length > 0 ? pool.TIERS.length : 5;
  }

  /* 校验并归一化档位权重：合法数组零分配直通，非有限或全零时安全兜底。 */
  function sanitizeOdds(rawOdds, tierCount) {
    if (Array.isArray(rawOdds) && rawOdds.length === tierCount) {
      let valid = true;
      let sum = 0;
      for (let i = 0; i < tierCount; i++) {
        const w = rawOdds[i];
        if (typeof w !== 'number' || !Number.isFinite(w) || w < 0) {
          valid = false;
          break;
        }
        sum += w;
      }
      if (valid && sum > 0 && Number.isFinite(sum)) return rawOdds;
    }
    const clean = new Array(tierCount);
    let sum = 0;
    if (Array.isArray(rawOdds)) {
      for (let i = 0; i < tierCount; i++) {
        const w = rawOdds[i];
        const v = typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : 0;
        clean[i] = v;
        sum += v;
      }
    } else {
      for (let i = 0; i < tierCount; i++) clean[i] = 0;
    }
    if (!(sum > 0) || !Number.isFinite(sum)) {
      for (let i = 0; i < tierCount; i++) clean[i] = i < DEFAULT_ODDS.length ? DEFAULT_ODDS[i] : 1;
    }
    return clean;
  }

  function hasPoolCards(pool, kind) {
    if (!pool || typeof pool.draw !== 'function' || typeof kind !== 'string' || !kind) return false;
    if (typeof pool.countOf === 'function') return pool.countOf(kind) > 0;
    if (typeof pool.groupsOf === 'function') {
      const g = pool.groupsOf(kind);
      if (!Array.isArray(g)) return false;
      for (let i = 0; i < g.length; i++) {
        if (Array.isArray(g[i]) && g[i].length > 0) return true;
      }
      return false;
    }
    if (typeof pool.cardsOf === 'function') {
      const ids = pool.cardsOf(kind);
      return Array.isArray(ids) && ids.length > 0;
    }
    return false;
  }

  /* 成套保底：这套只差 1–2 张时，直接给出缺的那张；其余情况返回 null。 */
  function setPity(pool, owned, kind, rng, extra) {
    if (!pool || typeof pool.set !== 'function') return null;
    if (typeof kind !== 'string' || !kind.startsWith('set:')) return null;
    const set = pool.set(kind.slice(4));
    if (!set || !Array.isArray(set.ids) || set.ids.length === 0) return null;
    const ids = set.ids;
    const safeOwned = isRecord(owned) ? owned : null;
    let m0 = null, m1 = null, count = 0;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (typeof id !== 'string' || !id) continue;
      if (!isOwned(safeOwned, id) && (!extra || !extra[id])) {
        if (count === 0) m0 = id;
        else if (count === 1) m1 = id;
        count += 1;
        if (count > 2) return null;
      }
    }
    if (count === 0) return null;
    if (count === 1) return m0;
    const r = typeof rng === 'function' ? rng : Math.random;
    return nextUnit(r) < 0.5 ? m0 : m1;
  }

  /* 档位防重复偏置：
     - SSR 保底触发（floor >= 3 且命中 SSR）与 UR 保底触发（floor >= 4 且命中 UR）时，
       若该档还有未收录卡则必给新卡（100%）。
     - 前中期（该档收录比例未过阈值）完全不介入，保持早期抽卡与重复拆解节奏。
     - 进入长尾后，抽到重复卡时按档位收录进度以递增概率改出同档、同包内的未收录卡；
       SSR（96 张）阈值更早、偏置更强，确保 SSR 稳定在 UR 之前收齐；
       UR（28 张）保留终局稀缺感，仅在末段温和收尾。 */
  const TIER_BIAS = Object.freeze([
    Object.freeze({ start: 0.65, max: 0.55 }), // N
    Object.freeze({ start: 0.65, max: 0.62 }), // R
    Object.freeze({ start: 0.60, max: 0.68 }), // SR
    Object.freeze({ start: 0.22, max: 0.98 }), // SSR：96 张长尾最重，提前介入并强偏置，确保稳居 UR 之前收齐
    Object.freeze({ start: 0.80, max: 0.15 }), // UR：保底必给未收录，自然抽仅在终局末段温和收尾
  ]);

  function tierUnownedChance(tierIndex, ownedRatio, floor) {
    if (typeof tierIndex !== 'number' || !Number.isInteger(tierIndex) || tierIndex < 0 || tierIndex >= TIER_BIAS.length) {
      return 0;
    }
    const f = typeof floor === 'number' && Number.isFinite(floor) ? floor : 0;
    if (f >= 3 && tierIndex === 3) return 1;
    if (f >= 4 && tierIndex === 4) return 1;
    const cfg = TIER_BIAS[tierIndex];
    if (!cfg || typeof ownedRatio !== 'number' || !Number.isFinite(ownedRatio) || ownedRatio < cfg.start) return 0;
    const span = 1 - cfg.start;
    const t = span > 0 ? Math.min(1, (ownedRatio - cfg.start) / span) : 1;
    return cfg.max * t;
  }

  /* 取出某包中属于指定档位的全部卡 id（优先复用 pool.groupsOf 缓存，零分配）。 */
  function tierCandidates(pool, kind, tierIndex) {
    if (!pool || typeof tierIndex !== 'number' || tierIndex < 0) return EMPTY_LIST;
    if (typeof pool.groupsOf === 'function') {
      const g = pool.groupsOf(kind);
      return Array.isArray(g) && Array.isArray(g[tierIndex]) ? g[tierIndex] : EMPTY_LIST;
    }
    if ((kind === 'base' || kind === 'rare') && Array.isArray(pool.byTier)) {
      return Array.isArray(pool.byTier[tierIndex]) ? pool.byTier[tierIndex] : EMPTY_LIST;
    }
    if (typeof pool.cardsOf === 'function' && typeof pool.tierIndex === 'function') {
      const ids = pool.cardsOf(kind);
      return Array.isArray(ids) ? ids.filter(cid => pool.tierIndex(cid) === tierIndex) : EMPTY_LIST;
    }
    return EMPTY_LIST;
  }

  /* 若抽到重复卡且该档同包仍有未收录卡，按保底或长尾偏置改出未收录卡（绝不跨包、绝不跨档）。
     热路径零数组分配：先计数再按概率定位第 k 张未收录卡。 */
  function maybePickUnowned(pool, kind, id, tierIndex, floor, owned, extra, rng) {
    if (!owned) return id;
    if (!isOwned(owned, id) && (!extra || !extra[id])) return id;
    const cands = tierCandidates(pool, kind, tierIndex);
    const total = cands.length;
    if (!total) return id;
    let missingCount = 0;
    for (let i = 0; i < total; i++) {
      const cid = cands[i];
      if (!isOwned(owned, cid) && (!extra || !extra[cid])) missingCount += 1;
    }
    if (missingCount === 0) return id;
    const ownedRatio = 1 - missingCount / total;
    const chance = tierUnownedChance(tierIndex, ownedRatio, floor);
    if (chance <= 0) return id;
    if (chance < 1 && nextUnit(rng) >= chance) return id;
    let target = Math.floor(nextUnit(rng) * missingCount);
    if (!(target >= 0)) target = 0;
    else if (target >= missingCount) target = missingCount - 1;
    for (let i = 0; i < total; i++) {
      const cid = cands[i];
      if (!isOwned(owned, cid) && (!extra || !extra[cid])) {
        if (target === 0) return cid;
        target -= 1;
      }
    }
    return id;
  }

  function normalizePity(src) {
    if (!isRecord(src)) return { sr: 0, ssr: 0, ur: 0, urSeen: false };
    return {
      sr: HAS_OWN.call(src, 'sr') ? finiteNonNegInt(src.sr, MAX_SAFE_PITY) : 0,
      ssr: HAS_OWN.call(src, 'ssr') ? finiteNonNegInt(src.ssr, MAX_SAFE_PITY) : 0,
      ur: HAS_OWN.call(src, 'ur') ? finiteNonNegInt(src.ur, MAX_SAFE_PITY) : 0,
      urSeen: HAS_OWN.call(src, 'urSeen') ? Boolean(src.urSeen) : false,
    };
  }

  function clampPityForAdvance(pity) {
    if (pity.sr > MAX_SAFE_PITY) pity.sr = MAX_SAFE_PITY;
    if (pity.ssr > MAX_SAFE_PITY) pity.ssr = MAX_SAFE_PITY;
    if (pity.ur > MAX_SAFE_PITY) pity.ur = MAX_SAFE_PITY;
  }

  function normalizeFloor(val, maxTier) {
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return 0;
    const n = Math.floor(val);
    return n > maxTier ? maxTier : n;
  }

  function resolveLevel(level) {
    return typeof level === 'number' && Number.isFinite(level) && level >= 1 ? level : 1;
  }

  /* 跑 count 连。十连时第 10 抽强制 SR+；成套包在差 1–2 张时逐抽补缺；
     长尾阶段在同档同包内按进度偏置未收录卡，SSR/UR 保底命中时优先给未收录卡。
     返回每抽的 { id, tierIndex, floor, pityHit } 与结算后的保底状态（不修改入参）。 */
  function run(pool, econ, opts) {
    const o = isRecord(opts) ? opts : {};
    const tierCount = getTierCount(pool);
    const maxTier = tierCount - 1;
    const rawCount = o.count === undefined || o.count === null ? 1 : o.count;
    const count = finiteNonNegInt(rawCount, MAX_RUN_COUNT);
    const rng = typeof o.rng === 'function' ? o.rng : (o.seed != null && rngFrom ? rngFrom(o.seed) : Math.random);
    const pity = normalizePity(o.pity);
    const rawOdds = econ && typeof econ.levelOdds === 'function' ? econ.levelOdds(resolveLevel(o.level)) : null;
    const odds = sanitizeOdds(rawOdds, tierCount);
    const kind = typeof o.kind === 'string' ? o.kind : '';
    if (count === 0 || !econ || typeof econ.advancePity !== 'function' || typeof econ.settlePity !== 'function' || !hasPoolCards(pool, kind)) {
      return { pulls: [], pity, odds };
    }

    const owned = isRecord(o.owned) ? o.owned : null;
    const isTen = count === econ.TEN;
    const rawFloors = isTen && typeof econ.tenPullFloors === 'function' ? econ.tenPullFloors() : null;
    const floors = Array.isArray(rawFloors) && rawFloors.length >= count ? rawFloors : null;
    const isSet = kind.startsWith('set:');
    const pulls = new Array(count);

    // 大批量（count > 32 且传入 owned）启用 O(1) 未收录表，避免每抽线性扫描
    if (owned && count > 32) {
      const batchOwned = Object.create(null);
      const unownedByTier = new Array(tierCount);
      const tierTotals = new Array(tierCount);
      const posById = new Map();
      let remainingUnowned = 0;
      for (let t = 0; t < tierCount; t++) {
        const cands = tierCandidates(pool, kind, t);
        tierTotals[t] = cands.length;
        const list = [];
        for (let j = 0; j < cands.length; j++) {
          const cid = cands[j];
          if (!isOwned(owned, cid)) {
            posById.set(cid, list.length);
            list.push(cid);
          }
        }
        unownedByTier[t] = list;
        remainingUnowned += list.length;
      }

      for (let i = 0; i < count; i++) {
        const forced = isSet && remainingUnowned > 0 ? setPity(pool, owned, kind, rng, batchOwned) : null;
        clampPityForAdvance(pity);
        const pityFloor = normalizeFloor(econ.advancePity(pity), maxTier);
        const slotFloor = floors ? normalizeFloor(floors[i], maxTier) : 0;
        const floor = slotFloor > pityFloor ? slotFloor : pityFloor;
        let id = forced || pool.draw(kind, odds, floor, rng);
        const tierIndex = typeof pool.tierIndex === 'function' ? pool.tierIndex(id) : -1;
        if (remainingUnowned > 0 && tierIndex >= 0 && tierIndex < tierCount) {
          if (!forced && (isOwned(owned, id) || batchOwned[id])) {
            const list = unownedByTier[tierIndex];
            const missingCount = list ? list.length : 0;
            if (missingCount > 0 && tierTotals[tierIndex] > 0) {
              const ownedRatio = 1 - missingCount / tierTotals[tierIndex];
              const chance = tierUnownedChance(tierIndex, ownedRatio, floor);
              if (chance >= 1 || (chance > 0 && nextUnit(rng) < chance)) {
                let k = (nextUnit(rng) * missingCount) | 0;
                if (k < 0) k = 0;
                else if (k >= missingCount) k = missingCount - 1;
                id = list[k];
              }
            }
          }
          if (!isOwned(owned, id) && !batchOwned[id]) {
            batchOwned[id] = 1;
            remainingUnowned -= 1;
            const list = unownedByTier[tierIndex];
            const pos = posById.get(id);
            if (list && pos !== undefined) {
              const last = list.pop();
              if (pos < list.length) {
                list[pos] = last;
                posById.set(last, pos);
              }
              posById.delete(id);
            }
          }
        }
        const pityAtPull = { sr: pity.sr, ssr: pity.ssr, ur: pity.ur };
        econ.settlePity(pity, tierIndex);
        pulls[i] = { id, tierIndex, floor, pityHit: !!forced, pity: pityAtPull, pityAtHit: pityAtPull };
      }
      return { pulls, pity, odds };
    }

    // 单抽与常规十连路径：零 owned 克隆
    const batchOwned = owned && count > 1 ? Object.create(null) : null;
    for (let i = 0; i < count; i++) {
      const forced = owned && isSet ? setPity(pool, owned, kind, rng, batchOwned) : null;
      clampPityForAdvance(pity);
      const pityFloor = normalizeFloor(econ.advancePity(pity), maxTier);
      const slotFloor = floors ? normalizeFloor(floors[i], maxTier) : 0;
      const floor = slotFloor > pityFloor ? slotFloor : pityFloor;
      let id = forced || pool.draw(kind, odds, floor, rng);
      const tierIndex = typeof pool.tierIndex === 'function' ? pool.tierIndex(id) : -1;
      if (!forced && owned && tierIndex >= 0 && tierIndex < tierCount) {
        id = maybePickUnowned(pool, kind, id, tierIndex, floor, owned, batchOwned, rng);
      }
      if (batchOwned && typeof id === 'string') batchOwned[id] = (batchOwned[id] || 0) + 1;
      const pityAtPull = { sr: pity.sr, ssr: pity.ssr, ur: pity.ur };
      econ.settlePity(pity, tierIndex);
      pulls[i] = { id, tierIndex, floor, pityHit: !!forced, pity: pityAtPull, pityAtHit: pityAtPull };
    }
    return { pulls, pity, odds };
  }

  /* 创建轻量有状态抽卡会话（供高频模拟与批量基准复用），
     与逐次调用 Draw.run(..., { count: 1 }) 保持完全相同的规则与保底逻辑，
     同时用 O(1) 未收录索引避免每抽线性扫描。 */
  function createRunner(pool, econ, opts) {
    const o = isRecord(opts) ? opts : {};
    const kind = typeof o.kind === 'string' && o.kind ? o.kind : 'base';
    const rng = typeof o.rng === 'function' ? o.rng : (o.seed != null && rngFrom ? rngFrom(o.seed) : Math.random);
    const pity = normalizePity(o.pity);
    const owned = cloneOwnedMap(o.owned);
    const tierCount = getTierCount(pool);
    const maxTier = tierCount - 1;
    const unownedByTier = new Array(tierCount);
    const tierTotals = new Array(tierCount);
    const posById = new Map();
    let remainingUnowned = 0;
    const canDraw = Boolean(
      econ && typeof econ.levelOdds === 'function' && typeof econ.advancePity === 'function' &&
      typeof econ.settlePity === 'function' && hasPoolCards(pool, kind)
    );

    for (let t = 0; t < tierCount; t++) {
      const cands = canDraw ? tierCandidates(pool, kind, t) : EMPTY_LIST;
      tierTotals[t] = cands.length;
      const list = [];
      for (let j = 0; j < cands.length; j++) {
        const cid = cands[j];
        if (!owned[cid]) {
          posById.set(cid, list.length);
          list.push(cid);
        }
      }
      unownedByTier[t] = list;
      remainingUnowned += list.length;
    }

    const isSet = kind.startsWith('set:');
    const result = { id: '', tierIndex: 0, floor: 0, pityHit: false, isNew: false };

    function pullOne(level, minFloor) {
      if (!canDraw) return null;
      const odds = sanitizeOdds(econ.levelOdds(resolveLevel(level)), tierCount);
      const forced = isSet && remainingUnowned > 0 ? setPity(pool, owned, kind, rng) : null;
      clampPityForAdvance(pity);
      const pityFloor = normalizeFloor(econ.advancePity(pity), maxTier);
      const reqFloor = normalizeFloor(minFloor, maxTier);
      const floor = reqFloor > pityFloor ? reqFloor : pityFloor;
      let id = forced || pool.draw(kind, odds, floor, rng);
      const tierIndex = typeof pool.tierIndex === 'function' ? pool.tierIndex(id) : -1;
      if (!forced && remainingUnowned > 0 && tierIndex >= 0 && tierIndex < tierCount && owned[id]) {
        const list = unownedByTier[tierIndex];
        const missingCount = list.length;
        if (missingCount > 0 && tierTotals[tierIndex] > 0) {
          const ownedRatio = 1 - missingCount / tierTotals[tierIndex];
          const chance = tierUnownedChance(tierIndex, ownedRatio, floor);
          if (chance >= 1 || (chance > 0 && nextUnit(rng) < chance)) {
            let k = (nextUnit(rng) * missingCount) | 0;
            if (k < 0) k = 0;
            else if (k >= missingCount) k = missingCount - 1;
            id = list[k];
          }
        }
      }
      const isNew = typeof id === 'string' && !owned[id];
      if (isNew) {
        owned[id] = 1;
        remainingUnowned -= 1;
        const list = tierIndex >= 0 && tierIndex < tierCount ? unownedByTier[tierIndex] : null;
        const pos = posById.get(id);
        if (list && pos !== undefined) {
          const last = list.pop();
          if (pos < list.length) {
            list[pos] = last;
            posById.set(last, pos);
          }
          posById.delete(id);
        }
      } else if (typeof id === 'string') {
        owned[id] += 1;
      }
      econ.settlePity(pity, tierIndex);
      result.id = id;
      result.tierIndex = tierIndex;
      result.floor = floor;
      result.pityHit = !!forced;
      result.isNew = isNew;
      return result;
    }

    return { pullOne, pity, owned, get remainingUnowned() { return remainingUnowned; } };
  }

  /* 保底进度：还差几抽触发各档保底，用于界面公示。 */
  function pityLeft(econ, pity) {
    const p = normalizePity(pity);
    const caps = econ && isRecord(econ.PITY) ? econ.PITY : null;
    const srCap = caps ? finiteNonNegInt(caps.sr, MAX_SAFE_PITY) : 0;
    const ssrCap = caps ? finiteNonNegInt(caps.ssr, MAX_SAFE_PITY) : 0;
    const urRaw = econ && typeof econ.urLimit === 'function'
      ? econ.urLimit(p)
      : (caps ? (p.urSeen ? caps.ur : caps.urFirst) : 0);
    const urCap = finiteNonNegInt(urRaw, MAX_SAFE_PITY);
    return {
      sr: Math.max(0, srCap - p.sr),
      ssr: Math.max(0, ssrCap - p.ssr),
      ur: Math.max(0, urCap - p.ur),
    };
  }

  return { run, setPity, pityLeft, tierUnownedChance, TIER_BIAS, rngFrom, hash, createRunner };
});
