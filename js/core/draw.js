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
  function setPity(pool, owned, kind, rng) {
    if (!String(kind).startsWith('set:')) return null;
    const set = pool.set(String(kind).slice(4));
    if (!set) return null;
    const missing = set.ids.filter(id => !owned[id]);
    if (!missing.length || missing.length > 2) return null;
    return pick(missing, rng);
  }

  /* 档位防重复偏置：
     - SSR 保底触发（floor >= 3 且命中 SSR）时，若 SSR 还有未收录卡则必给新卡（100%）。
     - 前中期（该档收录比例未过阈值）完全不介入，保持早期抽卡与重复拆解节奏。
     - 进入长尾后，抽到重复卡时按档位收录进度以递增概率改出同档、同包内的未收录卡；
       SSR（96 张）阈值更早、偏置更强，确保 SSR 稳定在 UR 之前收齐；
       UR（28 张）保留终局稀缺感，仅在末段温和收尾。 */
  const TIER_BIAS = Object.freeze([
    { start: 0.65, max: 0.55 }, // N
    { start: 0.65, max: 0.62 }, // R
    { start: 0.60, max: 0.68 }, // SR
    { start: 0.30, max: 0.92 }, // SSR：96 张长尾最重，提前介入并强偏置
    { start: 0.75, max: 0.30 }, // UR：末段温和护航，作为终局收官档位
  ]);

  function tierUnownedChance(tierIndex, ownedRatio, floor) {
    if ((floor >= 3 && tierIndex === 3) || (floor >= 4 && tierIndex === 4)) return 1;
    const cfg = TIER_BIAS[tierIndex];
    if (!cfg || ownedRatio < cfg.start) return 0;
    const span = 1 - cfg.start;
    const t = span > 0 ? Math.min(1, (ownedRatio - cfg.start) / span) : 1;
    return cfg.max * t;
  }

  /* 未收录包选卡：优先从仍有缺卡的高档（SR/SSR/UR，受保底 floor 约束）按等级权重选一档，
     再在该档未收录卡中均匀抽取；高档全齐则退回未收录的 R/N；图鉴已全齐时返回 null。 */
  function pickUnowned(pool, owned, odds, floor, rng) {
    const seen = owned || {};
    const missingByTier = pool.byTier.map(ids => ids.filter(id => !seen[id]));
    const pickFromTiers = tiers => {
      const avail = tiers.filter(t => missingByTier[t] && missingByTier[t].length > 0);
      if (!avail.length) return null;
      const weights = avail.map(t => (odds && odds[t] > 0 ? odds[t] : 1));
      const total = weights.reduce((a, b) => a + b, 0);
      let v = rng() * total;
      let chosen = avail[avail.length - 1];
      for (let i = 0; i < avail.length; i++) {
        if ((v -= weights[i]) < 0) { chosen = avail[i]; break; }
      }
      const list = missingByTier[chosen];
      return list[Math.floor(rng() * list.length)];
    };
    if (floor >= 3) {
      const highFloor = [];
      for (let t = floor; t < pool.byTier.length; t++) highFloor.push(t);
      const hit = pickFromTiers(highFloor);
      if (hit) return hit;
    }
    const highHit = pickFromTiers([2, 3, 4]);
    if (highHit) return highHit;
    return pickFromTiers([1, 0]);
  }

  /* 取出某包中属于指定档位的全部卡 id（base/rare 直接复用 byTier 避免重复分配）。 */
  function tierCandidates(pool, kind, tierIndex) {
    if (kind === 'base' || kind === 'rare' || kind === 'unowned') return pool.byTier[tierIndex] || [];
    return pool.cardsOf(kind).filter(cid => pool.tierIndex(cid) === tierIndex);
  }

  /* 若抽到重复卡且该档同包仍有未收录卡，按保底或长尾偏置改出未收录卡（绝不跨包、绝不跨档）。 */
  function maybePickUnowned(pool, kind, id, tierIndex, floor, seen, rng) {
    if (!seen || !seen[id]) return id;
    const cands = tierCandidates(pool, kind, tierIndex);
    if (!cands.length) return id;
    const missing = cands.filter(cid => !seen[cid]);
    if (!missing.length) return id;
    const ownedRatio = 1 - missing.length / cands.length;
    const chance = tierUnownedChance(tierIndex, ownedRatio, floor);
    if (chance <= 0) return id;
    if (chance >= 1 || rng() < chance) {
      return pick(missing, rng);
    }
    return id;
  }

  /* 跑 count 连。十连时第 10 抽强制 SR+；成套包在差 1–2 张时逐抽补缺；
     未收录包必出未收录卡（优先 SR/SSR/UR）；长尾阶段在同档同包内按进度偏置未收录卡，
     SSR/UR 保底命中时必给该档未收录卡。
     返回每抽的 { id, tierIndex, floor, pityHit } 与结算后的保底状态（不修改入参）。 */
  function run(pool, econ, opts) {
    const count = opts.count || 1;
    const rng = typeof opts.rng === 'function' ? opts.rng : (opts.seed != null && rngFrom ? rngFrom(opts.seed) : Math.random);
    const pity = Object.assign({}, opts.pity);
    const seen = opts.owned ? Object.assign({}, opts.owned) : null;
    const odds = econ.levelOdds(opts.level || 1);
    const floors = count === econ.TEN ? econ.tenPullFloors() : new Array(count).fill(0);
    const pulls = [];
    for (let i = 0; i < count; i++) {
      const forced = seen ? setPity(pool, seen, opts.kind, rng) : null;
      const floor = Math.max(floors[i], econ.advancePity(pity));
      const unownedPick = !forced && opts.kind === 'unowned'
        ? pickUnowned(pool, seen, odds, floor, rng)
        : null;
      let id = forced || unownedPick || pool.draw(opts.kind, odds, floor, rng);
      const tierIndex = pool.tierIndex(id);
      if (!forced && !unownedPick && seen) {
        id = maybePickUnowned(pool, opts.kind, id, tierIndex, floor, seen, rng);
      }
      if (seen) seen[id] = (seen[id] || 0) + 1;
      econ.settlePity(pity, tierIndex);
      pulls.push({ id, tierIndex, floor, pityHit: !!forced });
    }
    return { pulls, pity, odds };
  }

  /* 保底进度：还差几抽触发各档保底，用于界面公示。 */
  function pityLeft(econ, pity) {
    return {
      sr: Math.max(0, econ.PITY.sr - pity.sr),
      ssr: Math.max(0, econ.PITY.ssr - pity.ssr),
      ur: Math.max(0, econ.urLimit(pity) - pity.ur),
    };
  }

  return { run, setPity, pityLeft, tierUnownedChance, pickUnowned, rngFrom, hash };
});
