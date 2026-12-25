/* 抽卡引擎纯逻辑：保底推进、按包出卡、成套保底、十连末位保底。
   不碰存档也不碰 DOM；rng 由调用方注入，因此可以在 node 里逐抽复现。 */
(function (root, factory) {
  const prng = (typeof module === 'object' && module.exports && typeof require === 'function')
    ? require('./prng.js')
    : (root && root['MysticaPrng']) || null;
  const api = factory(prng, root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaDraw = api;
})(typeof self !== 'undefined' ? self : this, function (prng, root) {
  'use strict';

  const pick = (prng && prng.pick) || function (list, rng) {
    if (!list || !list.length) return null;
    return list[Math.floor(rng() * list.length)];
  };
  const rngFrom = (prng && prng.rngFrom) || (root && root.MysticaPool && root.MysticaPool.rngFrom) || null;
  const hash = (prng && prng.hash) || null;

  /* 成套保底：这套只差 1–2 张时，直接给出缺的那张；其余情况返回 null。 */
  function setPity(pool, owned, kind, rng, extra) {
    if (typeof kind !== 'string' || !kind.startsWith('set:')) return null;
    const set = pool.set(kind.slice(4));
    if (!set) return null;
    const ids = set.ids;
    let m0 = null, m1 = null, count = 0;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (!owned[id] && (!extra || !extra[id])) {
        if (count === 0) m0 = id;
        else if (count === 1) m1 = id;
        count += 1;
        if (count > 2) return null;
      }
    }
    if (count === 0) return null;
    if (count === 1) return m0;
    return rng() < 0.5 ? m0 : m1;
  }

  /* 档位防重复偏置：
     - SSR 保底触发（floor >= 3 且命中 SSR）与 UR 保底触发（floor >= 4 且命中 UR）时，
       若该档还有未收录卡则必给新卡（100%）。
     - 前中期（该档收录比例未过阈值）完全不介入，保持早期抽卡与重复拆解节奏。
     - 进入长尾后，抽到重复卡时按档位收录进度以递增概率改出同档、同包内的未收录卡；
       SSR（96 张）阈值更早、偏置更强，确保 SSR 稳定在 UR 之前收齐；
       UR（28 张）保留终局稀缺感，仅在末段温和收尾。 */
  const TIER_BIAS = Object.freeze([
    { start: 0.65, max: 0.55 }, // N
    { start: 0.65, max: 0.62 }, // R
    { start: 0.60, max: 0.68 }, // SR
    { start: 0.22, max: 0.98 }, // SSR：96 张长尾最重，提前介入并强偏置，确保稳居 UR 之前收齐
    { start: 0.80, max: 0.15 }, // UR：保底必给未收录，自然抽仅在终局末段温和收尾
  ]);

  function tierUnownedChance(tierIndex, ownedRatio, floor) {
    if (floor >= 3 && tierIndex === 3) return 1;
    if (floor >= 4 && tierIndex === 4) return 1;
    const cfg = TIER_BIAS[tierIndex];
    if (!cfg || !Number.isFinite(ownedRatio) || ownedRatio < cfg.start) return 0;
    const span = 1 - cfg.start;
    const t = span > 0 ? Math.min(1, (ownedRatio - cfg.start) / span) : 1;
    return cfg.max * t;
  }

  /* 取出某包中属于指定档位的全部卡 id（优先复用 pool.groupsOf 缓存，零分配）。 */
  function tierCandidates(pool, kind, tierIndex) {
    if (typeof pool.groupsOf === 'function') {
      const g = pool.groupsOf(kind);
      return (g && g[tierIndex]) || [];
    }
    if (kind === 'base' || kind === 'rare') return pool.byTier[tierIndex] || [];
    return pool.cardsOf(kind).filter(cid => pool.tierIndex(cid) === tierIndex);
  }

  /* 若抽到重复卡且该档同包仍有未收录卡，按保底或长尾偏置改出未收录卡（绝不跨包、绝不跨档）。
     热路径零数组分配：先计数再按概率定位第 k 张未收录卡。 */
  function maybePickUnowned(pool, kind, id, tierIndex, floor, owned, extra, rng) {
    if (!owned) return id;
    if (!owned[id] && (!extra || !extra[id])) return id;
    const cands = tierCandidates(pool, kind, tierIndex);
    const total = cands.length;
    if (!total) return id;
    let missingCount = 0;
    for (let i = 0; i < total; i++) {
      const cid = cands[i];
      if (!owned[cid] && (!extra || !extra[cid])) missingCount += 1;
    }
    if (missingCount === 0) return id;
    const ownedRatio = 1 - missingCount / total;
    const chance = tierUnownedChance(tierIndex, ownedRatio, floor);
    if (chance <= 0) return id;
    if (chance < 1 && rng() >= chance) return id;
    let target = Math.floor(rng() * missingCount);
    if (!(target >= 0)) target = 0;
    else if (target >= missingCount) target = missingCount - 1;
    for (let i = 0; i < total; i++) {
      const cid = cands[i];
      if (!owned[cid] && (!extra || !extra[cid])) {
        if (target === 0) return cid;
        target -= 1;
      }
    }
    return id;
  }

  function normalizePity(src) {
    if (!src || typeof src !== 'object') return { sr: 0, ssr: 0, ur: 0, urSeen: false };
    return {
      sr: Number.isFinite(src.sr) && src.sr > 0 ? Math.floor(src.sr) : 0,
      ssr: Number.isFinite(src.ssr) && src.ssr > 0 ? Math.floor(src.ssr) : 0,
      ur: Number.isFinite(src.ur) && src.ur > 0 ? Math.floor(src.ur) : 0,
      urSeen: Boolean(src.urSeen),
    };
  }

  /* 跑 count 连。十连时第 10 抽强制 SR+；成套包在差 1–2 张时逐抽补缺；
     长尾阶段在同档同包内按进度偏置未收录卡，SSR/UR 保底命中时优先给未收录卡。
     返回每抽的 { id, tierIndex, floor, pityHit } 与结算后的保底状态（不修改入参）。 */
  function run(pool, econ, opts) {
    const o = opts || {};
    const rawCount = o.count === undefined || o.count === null ? 1 : o.count;
    const count = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0;
    const rng = typeof o.rng === 'function' ? o.rng : (o.seed != null && rngFrom ? rngFrom(o.seed) : Math.random);
    const pity = normalizePity(o.pity);
    const odds = econ.levelOdds(o.level || 1);
    if (count === 0) return { pulls: [], pity, odds };

    const kind = o.kind;
    const owned = o.owned || null;
    const isTen = count === econ.TEN;
    const floors = isTen ? econ.tenPullFloors() : null;
    const isSet = typeof kind === 'string' && kind.startsWith('set:');
    const pulls = new Array(count);

    // 大批量（count > 32 且传入 owned）启用 O(1) 未收录表，避免每抽线性扫描
    if (owned && count > 32) {
      const batchOwned = Object.create(null);
      const tierCount = pool.TIERS.length;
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
          if (!owned[cid]) {
            posById.set(cid, list.length);
            list.push(cid);
          }
        }
        unownedByTier[t] = list;
        remainingUnowned += list.length;
      }

      for (let i = 0; i < count; i++) {
        const forced = isSet && remainingUnowned > 0 ? setPity(pool, owned, kind, rng, batchOwned) : null;
        const pityFloor = econ.advancePity(pity);
        const floor = floors ? Math.max(floors[i], pityFloor) : pityFloor;
        let id = forced || pool.draw(kind, odds, floor, rng);
        const tierIndex = pool.tierIndex(id);
        if (remainingUnowned > 0) {
          if (!forced && (owned[id] || batchOwned[id])) {
            const list = unownedByTier[tierIndex];
            const missingCount = list ? list.length : 0;
            if (missingCount > 0) {
              const ownedRatio = 1 - missingCount / tierTotals[tierIndex];
              const chance = tierUnownedChance(tierIndex, ownedRatio, floor);
              if (chance >= 1 || (chance > 0 && rng() < chance)) {
                let k = (rng() * missingCount) | 0;
                if (k < 0) k = 0;
                else if (k >= missingCount) k = missingCount - 1;
                id = list[k];
              }
            }
          }
          if (!owned[id] && !batchOwned[id]) {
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
      const pityFloor = econ.advancePity(pity);
      const floor = floors ? Math.max(floors[i], pityFloor) : pityFloor;
      let id = forced || pool.draw(kind, odds, floor, rng);
      const tierIndex = pool.tierIndex(id);
      if (!forced && owned) {
        id = maybePickUnowned(pool, kind, id, tierIndex, floor, owned, batchOwned, rng);
      }
      if (batchOwned) batchOwned[id] = (batchOwned[id] || 0) + 1;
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
    const o = opts || {};
    const kind = o.kind || 'base';
    const rng = typeof o.rng === 'function' ? o.rng : (o.seed != null && rngFrom ? rngFrom(o.seed) : Math.random);
    const pity = normalizePity(o.pity);
    const owned = o.owned ? Object.assign(Object.create(null), o.owned) : Object.create(null);
    const tierCount = pool.TIERS.length;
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
        if (!owned[cid]) {
          posById.set(cid, list.length);
          list.push(cid);
        }
      }
      unownedByTier[t] = list;
      remainingUnowned += list.length;
    }

    const isSet = typeof kind === 'string' && kind.startsWith('set:');
    const result = { id: '', tierIndex: 0, floor: 0, pityHit: false, isNew: false };

    function pullOne(level, minFloor) {
      const odds = econ.levelOdds(level || 1);
      const forced = isSet && remainingUnowned > 0 ? setPity(pool, owned, kind, rng) : null;
      const pityFloor = econ.advancePity(pity);
      const floor = minFloor > pityFloor ? minFloor : pityFloor;
      let id = forced || pool.draw(kind, odds, floor, rng);
      const tierIndex = pool.tierIndex(id);
      if (!forced && remainingUnowned > 0 && owned[id]) {
        const list = unownedByTier[tierIndex];
        const missingCount = list.length;
        if (missingCount > 0) {
          const ownedRatio = 1 - missingCount / tierTotals[tierIndex];
          const chance = tierUnownedChance(tierIndex, ownedRatio, floor);
          if (chance >= 1 || (chance > 0 && rng() < chance)) {
            let k = (rng() * missingCount) | 0;
            if (k < 0) k = 0;
            else if (k >= missingCount) k = missingCount - 1;
            id = list[k];
          }
        }
      }
      const isNew = !owned[id];
      if (isNew) {
        owned[id] = 1;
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
      } else {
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
    return {
      sr: Math.max(0, econ.PITY.sr - p.sr),
      ssr: Math.max(0, econ.PITY.ssr - p.ssr),
      ur: Math.max(0, econ.urLimit(p) - p.ur),
    };
  }

  return { run, setPity, pityLeft, tierUnownedChance, TIER_BIAS, rngFrom, hash, createRunner };
});
