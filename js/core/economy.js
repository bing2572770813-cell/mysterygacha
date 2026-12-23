/* 经济与概率纯逻辑：等级概率、保底、重复卡回收、商店定价、十连、等级曲线。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaEconomy = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 等级概率：N/R 固定，SR/SSR/UR 随等级向上限逼近（与对标站同一条曲线）
  const ODDS_START = Object.freeze([51, 30, 14, 4, 1]);
  const ODDS_LIMIT = Object.freeze([39, 30, 20, 8, 3]);
  const ODDS_K = 0.0246;
  const MAX_LEVEL = 99;

  function computeOdds(lv) {
    const f = -Math.expm1(-ODDS_K * (lv - 1));
    const o1 = ODDS_START[1];
    const o2 = ODDS_START[2] + (ODDS_LIMIT[2] - ODDS_START[2]) * f;
    const o3 = ODDS_START[3] + (ODDS_LIMIT[3] - ODDS_START[3]) * f;
    const o4 = ODDS_START[4] + (ODDS_LIMIT[4] - ODDS_START[4]) * f;
    const o0 = 100 - o1 - o2 - o3 - o4;
    return Object.freeze([o0, o1, o2, o3, o4]);
  }

  const ODDS_TABLE = new Array(MAX_LEVEL + 1);
  for (let lv = 1; lv <= MAX_LEVEL; lv++) ODDS_TABLE[lv] = computeOdds(lv);

  function levelOdds(level) {
    if (!Number.isFinite(level) || level <= 1) return ODDS_TABLE[1];
    const lv = level | 0;
    if (lv === level && lv >= 1 && lv <= MAX_LEVEL) return ODDS_TABLE[lv];
    return computeOdds(level);
  }

  // 保底：10 抽内必出 SR+，50 抽内必出 SSR+，首张 UR 前 50 抽、之后 80 抽
  const PITY = Object.freeze({ sr: 10, ssr: 50, urFirst: 50, ur: 80 });
  const STARDUST = Object.freeze([1, 2, 5, 20, 100]);
  const EXP = Object.freeze([6, 10, 25, 60, 200]);
  const TEN_PULL_COST = 100;
  const TEN = 10;

  // 商店：随机十连 100、稀有包 250、成套包按张数、指定卡按档位
  const SHOP = Object.freeze({ random: 100, rare: 250, card: Object.freeze([20, 50, 150, 400, 1200]) });

  /* 成套包按张数定价：套越大越贵。定价只在这里定义，界面不得另写一套。 */
  function setPackCost(size) {
    if (!Number.isFinite(size) || size <= 10) return 60;
    if (size <= 30) return 100;
    if (size <= 60) return 150;
    return 200;
  }

  function newPity() { return { sr: 0, ssr: 0, ur: 0, urSeen: false }; }
  const urLimit = pity => (pity && pity.urSeen ? PITY.ur : PITY.urFirst);

  /* 抽卡前把计数器推一格，并把达到上限的档位作为 floor 返回。 */
  function advancePity(pity) {
    const sr = (Number.isFinite(pity.sr) && pity.sr > 0 ? Math.floor(pity.sr) : 0) + 1;
    const ssr = (Number.isFinite(pity.ssr) && pity.ssr > 0 ? Math.floor(pity.ssr) : 0) + 1;
    const ur = (Number.isFinite(pity.ur) && pity.ur > 0 ? Math.floor(pity.ur) : 0) + 1;
    pity.sr = sr; pity.ssr = ssr; pity.ur = ur;
    let floor = 0;
    if (sr >= PITY.sr) floor = 2;
    if (ssr >= PITY.ssr) floor = 3;
    if (ur >= (pity.urSeen ? PITY.ur : PITY.urFirst)) floor = 4;
    return floor;
  }

  /* 抽到之后结算：命中的档位清空对应计数器。tierIndex: 0..4 */
  function settlePity(pity, tierIndex) {
    if (tierIndex >= 2) pity.sr = 0;
    if (tierIndex >= 3) pity.ssr = 0;
    if (tierIndex >= 4) { pity.ur = 0; pity.urSeen = true; }
    return pity;
  }

  // 等级曲线：升到下一级所需经验，前期快后期慢（预计算 1..99 级查表）
  const EXP_NEED_TABLE = new Array(MAX_LEVEL + 1);
  const CUM_EXP_TABLE = new Array(MAX_LEVEL + 1);
  CUM_EXP_TABLE[1] = 0;
  for (let lv = 1; lv <= MAX_LEVEL; lv++) {
    EXP_NEED_TABLE[lv] = 80 + 45 * (lv - 1) + Math.floor(lv * lv * 1.6);
    if (lv < MAX_LEVEL) CUM_EXP_TABLE[lv + 1] = CUM_EXP_TABLE[lv] + EXP_NEED_TABLE[lv];
  }

  function expToNext(level) {
    const lv = Number.isFinite(level) && level >= 1 ? Math.floor(level) : 1;
    if (lv <= MAX_LEVEL) return EXP_NEED_TABLE[lv];
    return 80 + 45 * (lv - 1) + Math.floor(lv * lv * 1.6);
  }

  function levelFromExp(totalExp) {
    if (!Number.isFinite(totalExp) || totalExp <= 0) {
      return { level: 1, exp: 0, need: EXP_NEED_TABLE[1] };
    }
    let lo = 1, hi = MAX_LEVEL;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (CUM_EXP_TABLE[mid] <= totalExp) lo = mid;
      else hi = mid - 1;
    }
    return { level: lo, exp: totalExp - CUM_EXP_TABLE[lo], need: EXP_NEED_TABLE[lo] };
  }

  /* 十连：第 10 抽至少 SR；返回本次每一抽的 floor 序列。 */
  function tenPullFloors() {
    const floors = new Array(TEN).fill(0);
    floors[TEN - 1] = 2;
    return floors;
  }

  const stardustFor = tierIndex => STARDUST[tierIndex] || 0;
  const expFor = tierIndex => EXP[tierIndex] || 0;
  const cardPrice = tierIndex => SHOP.card[tierIndex] || 0;

  // 宝箱：每升一级给一份
  function chestFor(level) {
    const lv = Number.isFinite(level) && level >= 1 ? Math.floor(level) : 1;
    return { stardust: 40 + lv * 12, pack: lv % 5 === 0 ? 1 : 0 };
  }

  return {
    TIER_NAMES: ['N', 'R', 'SR', 'SSR', 'UR'],
    ODDS_START, ODDS_LIMIT,
    levelOdds, PITY, STARDUST, EXP, SHOP, TEN, TEN_PULL_COST, MAX_LEVEL, setPackCost,
    newPity, advancePity, settlePity, urLimit,
    expToNext, levelFromExp, tenPullFloors,
    stardustFor, expFor, cardPrice, chestFor,
  };
});
