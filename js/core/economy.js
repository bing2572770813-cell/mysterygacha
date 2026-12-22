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

  function levelOdds(level) {
    const lv = Number.isFinite(level) && level > 1 ? level : 1;
    const f = -Math.expm1(-ODDS_K * (lv - 1));
    const odds = ODDS_START.map((s, t) => (t < 2 ? s : s + (ODDS_LIMIT[t] - s) * f));
    odds[0] = 100 - odds[1] - odds[2] - odds[3] - odds[4];
    return odds;
  }

  // 保底：10 抽内必出 SR+，50 抽内必出 SSR+，首张 UR 前 50 抽、之后 80 抽
  const PITY = Object.freeze({ sr: 10, ssr: 50, urFirst: 50, ur: 80 });
  const STARDUST = Object.freeze([1, 2, 5, 20, 100]);
  const EXP = Object.freeze([6, 10, 25, 60, 200]);
  const TEN_PULL_COST = 100;
  const TEN = 10;

  // 商店：随机十连 100、稀有包 250、成套包按张数、指定卡按档位
  const SHOP = Object.freeze({
    random: 100,
    rare: 250,
    card: Object.freeze([20, 50, 150, 400, 1200]),
  });

  /* 成套包按张数定价：套越大越贵。定价只在这里定义，界面不得另写一套。 */
  function setPackCost(size) {
    if (size <= 10) return 60;
    if (size <= 30) return 100;
    if (size <= 60) return 150;
    return 200;
  }

  function newPity() {
    return { sr: 0, ssr: 0, ur: 0, urSeen: false };
  }
  const urLimit = pity => (pity.urSeen ? PITY.ur : PITY.urFirst);

  /* 抽卡前把计数器推一格，并把达到上限的档位作为 floor 返回。 */
  function advancePity(pity) {
    pity.sr += 1;
    pity.ssr += 1;
    pity.ur += 1;
    let floor = 0;
    if (pity.sr >= PITY.sr) floor = Math.max(floor, 2);
    if (pity.ssr >= PITY.ssr) floor = Math.max(floor, 3);
    if (pity.ur >= urLimit(pity)) floor = Math.max(floor, 4);
    return floor;
  }

  /* 抽到之后结算：命中的档位清空对应计数器。tierIndex: 0..4 */
  function settlePity(pity, tierIndex) {
    if (tierIndex >= 2) pity.sr = 0;
    if (tierIndex >= 3) pity.ssr = 0;
    if (tierIndex >= 4) {
      pity.ur = 0;
      pity.urSeen = true;
    }
    return pity;
  }

  // 等级曲线：升到下一级所需经验，前期快后期慢
  function expToNext(level) {
    return 80 + 45 * (level - 1) + Math.floor(level * level * 1.6);
  }
  function levelFromExp(totalExp) {
    let lv = 1,
      left = totalExp;
    while (left >= expToNext(lv) && lv < 99) {
      left -= expToNext(lv);
      lv += 1;
    }
    return { level: lv, exp: left, need: expToNext(lv) };
  }
  const MAX_LEVEL = 99;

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
    return { stardust: 40 + level * 12, pack: level % 5 === 0 ? 1 : 0 };
  }

  return {
    TIER_NAMES: ['N', 'R', 'SR', 'SSR', 'UR'],
    levelOdds,
    PITY,
    STARDUST,
    EXP,
    SHOP,
    TEN,
    TEN_PULL_COST,
    MAX_LEVEL,
    setPackCost,
    newPity,
    advancePity,
    settlePity,
    urLimit,
    expToNext,
    levelFromExp,
    tenPullFloors,
    stardustFor,
    expFor,
    cardPrice,
    chestFor,
  };
});
