/* 经济与概率纯逻辑：等级概率、保底、重复卡回收、商店定价、十连、等级曲线。 */
((root, factory) => {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (root) root.MysticaEconomy = api;
})(typeof self !== 'undefined' ? self : this, () => {
  const HAS_OWN = Object.prototype.hasOwnProperty;
  const MAX_SAFE = Number.MAX_SAFE_INTEGER;
  const TIER_NAMES = Object.freeze(['N', 'R', 'SR', 'SSR', 'UR']);
  const TIER_COUNT = TIER_NAMES.length;

  // 等级概率：N/R 固定，SR/SSR/UR 随等级向上限逼近（与对标站同一条曲线）
  const ODDS_START = Object.freeze([51, 30, 14, 4, 1]);
  const ODDS_LIMIT = Object.freeze([39, 30, 20, 8, 3]);
  const ODDS_K = 0.0246;
  const MAX_LEVEL = 99;
  const MAX_SAFE_EXP_LEVEL = 70000000;
  const MAX_SAFE_CHEST_LEVEL = Math.floor((MAX_SAFE - 40) / 12);
  const MAX_SAFE_RANGE_LEVEL = 27000000;

  function isRecord(val) {
    return val !== null && typeof val === 'object' && !Array.isArray(val);
  }

  function ownProp(obj, key) {
    return isRecord(obj) && HAS_OWN.call(obj, key) ? obj[key] : undefined;
  }

  function toNonNegInt(val, cap) {
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return 0;
    const n = Math.floor(val);
    return cap !== undefined && n > cap ? cap : n;
  }

  function validTierIndex(tierIndex) {
    return typeof tierIndex === 'number' && Number.isInteger(tierIndex) && tierIndex >= 0 && tierIndex < TIER_COUNT;
  }

  function computeOdds(lv) {
    const rawF = -Math.expm1(-ODDS_K * (lv - 1));
    const f = rawF > 1 ? 1 : rawF > 0 ? rawF : 0;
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
    if (typeof level !== 'number' || !Number.isFinite(level) || level <= 1) return ODDS_TABLE[1];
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
    if (typeof size !== 'number' || !Number.isFinite(size) || size <= 10) return 60;
    if (size <= 30) return 100;
    if (size <= 60) return 150;
    return 200;
  }

  /* 统一卡包定价查询（纯函数）：支持 ten/random、rare、set:<id> 或套装张数。 */
  function packCost(kind, sizeOrPool) {
    if (typeof kind === 'string') {
      if (kind === 'ten' || kind === 'random') return SHOP.random;
      if (kind === 'rare') return SHOP.rare;
      if (kind.startsWith('set:')) {
        if (typeof sizeOrPool === 'number') return setPackCost(sizeOrPool);
        if (sizeOrPool && typeof sizeOrPool.set === 'function') {
          const s = sizeOrPool.set(kind.slice(4));
          return setPackCost(s && Array.isArray(s.ids) ? s.ids.length : 0);
        }
        return setPackCost(0);
      }
    }
    return setPackCost(sizeOrPool);
  }

  function newPity() {
    return { sr: 0, ssr: 0, ur: 0, urSeen: false };
  }

  /* 纯函数归一化保底状态：仅读取自有键，剔除负数/NaN/Infinity，不修改入参。 */
  function normalizePity(pity) {
    if (!isRecord(pity)) return newPity();
    return {
      sr: toNonNegInt(ownProp(pity, 'sr'), MAX_SAFE - 1),
      ssr: toNonNegInt(ownProp(pity, 'ssr'), MAX_SAFE - 1),
      ur: toNonNegInt(ownProp(pity, 'ur'), MAX_SAFE - 1),
      urSeen: Boolean(ownProp(pity, 'urSeen')),
    };
  }

  function urLimit(pity) {
    return isRecord(pity) && Boolean(ownProp(pity, 'urSeen')) ? PITY.ur : PITY.urFirst;
  }

  /* 抽卡前把计数器推一格，并把达到上限的档位作为 floor 返回。 */
  function advancePity(pity) {
    const clean = normalizePity(pity);
    const sr = clean.sr + 1;
    const ssr = clean.ssr + 1;
    const ur = clean.ur + 1;
    if (isRecord(pity)) {
      pity.sr = sr;
      pity.ssr = ssr;
      pity.ur = ur;
    }
    let floor = 0;
    if (sr >= PITY.sr) floor = 2;
    if (ssr >= PITY.ssr) floor = 3;
    if (ur >= (clean.urSeen ? PITY.ur : PITY.urFirst)) floor = 4;
    return floor;
  }

  /* 抽到之后结算：命中的档位清空对应计数器。tierIndex: 0..4 */
  function settlePity(pity, tierIndex) {
    const ti = typeof tierIndex === 'number' && Number.isFinite(tierIndex) ? Math.floor(tierIndex) : -1;
    if (!isRecord(pity)) {
      const next = newPity();
      if (ti >= 4) next.urSeen = true;
      return next;
    }
    const clean = normalizePity(pity);
    pity.sr = ti >= 2 ? 0 : clean.sr;
    pity.ssr = ti >= 3 ? 0 : clean.ssr;
    if (ti >= 4) {
      pity.ur = 0;
      pity.urSeen = true;
    } else {
      pity.ur = clean.ur;
      if (HAS_OWN.call(pity, 'urSeen')) pity.urSeen = clean.urSeen;
    }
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
    const lv = typeof level === 'number' && Number.isFinite(level) && level >= 1 ? Math.floor(level) : 1;
    if (lv <= MAX_LEVEL) return EXP_NEED_TABLE[lv];
    if (lv > MAX_SAFE_EXP_LEVEL) return MAX_SAFE;
    return 80 + 45 * (lv - 1) + Math.floor(lv * lv * 1.6);
  }

  // (8 * k^2) % 5 周期为 5，余数前缀和：[0, 3, 5, 7, 10]
  const REM_PREFIX_5 = Object.freeze([0, 3, 5, 7, 10]);

  /* O(1) 计算升至指定等级所需的累计经验（1..MAX_LEVEL 直接查表，超上限用精确闭式）。 */
  function totalExpForLevel(level) {
    const lv = typeof level === 'number' && Number.isFinite(level) && level >= 1 ? Math.floor(level) : 1;
    if (lv <= MAX_LEVEL) return CUM_EXP_TABLE[lv];
    const n = lv - 1;
    if (n > 100000) return MAX_SAFE;
    const linear = 80 * n + (45 * n * (n - 1)) / 2;
    const q = Math.floor(n / 5);
    const r = n % 5;
    const sqSum = (n * (n + 1) * (2 * n + 1)) / 6;
    const quad = (8 * sqSum - (10 * q + REM_PREFIX_5[r])) / 5;
    const total = linear + quad;
    return total > MAX_SAFE ? MAX_SAFE : total;
  }

  function levelFromExp(totalExp) {
    if (typeof totalExp !== 'number' || !Number.isFinite(totalExp) || totalExp <= 0) {
      return { level: 1, exp: 0, need: EXP_NEED_TABLE[1] };
    }
    const expVal = Math.min(Math.floor(totalExp), MAX_SAFE);
    let lo = 1;
    let hi = MAX_LEVEL;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (CUM_EXP_TABLE[mid] <= expVal) lo = mid;
      else hi = mid - 1;
    }
    return { level: lo, exp: expVal - CUM_EXP_TABLE[lo], need: EXP_NEED_TABLE[lo] };
  }

  /* 十连：第 10 抽至少 SR；返回本次每一抽的 floor 序列。 */
  function tenPullFloors() {
    const floors = new Array(TEN).fill(0);
    floors[TEN - 1] = 2;
    return floors;
  }

  function stardustFor(tierIndex) {
    return validTierIndex(tierIndex) ? STARDUST[tierIndex] : 0;
  }

  function expFor(tierIndex) {
    return validTierIndex(tierIndex) ? EXP[tierIndex] : 0;
  }

  function cardPrice(tierIndex) {
    return validTierIndex(tierIndex) ? SHOP.card[tierIndex] : 0;
  }

  // 宝箱：每升一级给一份
  function chestFor(level) {
    const lv =
      typeof level === 'number' && Number.isFinite(level) && level >= 1
        ? Math.min(Math.floor(level), MAX_SAFE_CHEST_LEVEL)
        : 1;
    return { stardust: 40 + lv * 12, pack: lv % 5 === 0 ? 1 : 0 };
  }

  /* O(1) 汇总从 fromLevel 升至 toLevel（左开右闭区间）获得的宝箱星辰与随机包数。 */
  function chestRewardRange(fromLevel, toLevel) {
    const from = toNonNegInt(fromLevel, MAX_SAFE_RANGE_LEVEL);
    const to = toNonNegInt(toLevel, MAX_SAFE_RANGE_LEVEL);
    if (to <= from) return { stardust: 0, packs: 0 };
    const count = to - from;
    const dust = 40 * count + 6 * count * (from + 1 + to);
    const packs = Math.floor(to / 5) - Math.floor(from / 5);
    return { stardust: dust > MAX_SAFE ? MAX_SAFE : dust, packs };
  }

  /* 纯函数计算库存中所有多余重复卡（count > 1）的拆解星辰总额，仅读自有键且不改入参。 */
  function salvageDust(inventory, tierLookup) {
    if (!isRecord(inventory) || !tierLookup) return 0;
    const isFn = typeof tierLookup === 'function';
    const isPool = !isFn && typeof tierLookup.tierIndex === 'function';
    const isMap = !isFn && !isPool && typeof tierLookup.get === 'function';
    if (!isFn && !isPool && !isMap) return 0;

    const keys = Object.keys(inventory);
    let total = 0;
    for (let i = 0; i < keys.length; i++) {
      const id = keys[i];
      const raw = inventory[id];
      if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 1) continue;
      const extra = Math.floor(raw) - 1;
      if (extra <= 0) continue;
      const ti = isFn ? tierLookup(id) : isPool ? tierLookup.tierIndex(id) : tierLookup.get(id);
      const unit = stardustFor(ti);
      if (unit > 0) {
        const add = extra * unit;
        if (!Number.isFinite(add) || total + add >= MAX_SAFE) return MAX_SAFE;
        total += add;
      }
    }
    return total;
  }

  return {
    TIER_NAMES,
    ODDS_START,
    ODDS_LIMIT,
    levelOdds,
    PITY,
    STARDUST,
    EXP,
    SHOP,
    TEN,
    TEN_PULL_COST,
    MAX_LEVEL,
    setPackCost,
    packCost,
    newPity,
    normalizePity,
    advancePity,
    settlePity,
    urLimit,
    expToNext,
    totalExpForLevel,
    levelFromExp,
    tenPullFloors,
    stardustFor,
    expFor,
    cardPrice,
    chestFor,
    chestRewardRange,
    salvageDust,
  };
});
