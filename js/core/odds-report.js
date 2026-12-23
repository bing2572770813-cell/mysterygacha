/* 卡池实时概率、保底进度与防重复偏置快照（纯逻辑，不碰 DOM、不改存档）。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaOddsReport = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function formatPct(value, digits) {
    const d = Number.isInteger(digits) && digits >= 0 ? digits : 2;
    const n = Number.isFinite(value) ? value : 0;
    return `${n.toFixed(d)}%`;
  }

  function resolvePackMeta(pool, rawKind) {
    const input = typeof rawKind === 'string' && rawKind ? rawKind : 'base';
    if (input === 'ten') {
      return { kind: 'ten', poolKind: 'base', packName: '十连 · 基础卡池', isTen: true, isSet: false, setId: null, set: null };
    }
    if (input === 'base') {
      return { kind: 'base', poolKind: 'base', packName: '基础卡池', isTen: false, isSet: false, setId: null, set: null };
    }
    if (input === 'rare') {
      return { kind: 'rare', poolKind: 'rare', packName: '稀有卡池', isTen: false, isSet: false, setId: null, set: null };
    }
    if (input.startsWith('set:')) {
      const setId = input.slice(4);
      const set = pool && typeof pool.set === 'function' ? pool.set(setId) : null;
      return {
        kind: input,
        poolKind: input,
        packName: set ? set.name : setId,
        isTen: false,
        isSet: true,
        setId,
        set: set || null,
      };
    }
    return { kind: input, poolKind: input, packName: input, isTen: false, isSet: false, setId: null, set: null };
  }

  function sumWeights(list) {
    let s = 0;
    for (let i = 0; i < list.length; i++) {
      if (Number.isFinite(list[i]) && list[i] > 0) s += list[i];
    }
    return s;
  }

  /* 构造任意卡包的实时概率与保底快照，按 UR→SSR→SR→R→N 排列并剔除包内不存在的档位。 */
  function buildPackReport(pool, econ, draw, opts) {
    const o = opts || {};
    const level = Number.isFinite(o.level) && o.level >= 1 ? Math.floor(o.level) : 1;
    const owned = o.owned && typeof o.owned === 'object' ? o.owned : null;
    const meta = resolvePackMeta(pool, o.kind);

    const baseOdds = econ.levelOdds(level);
    const limitOdds = econ.ODDS_LIMIT || econ.levelOdds(econ.MAX_LEVEL || 99);
    const weights = pool.weights(meta.poolKind, baseOdds);
    const limitWeights = pool.weights(meta.poolKind, limitOdds);
    const weightSum = sumWeights(weights);
    const limitSum = sumWeights(limitWeights);
    const groups = pool.groupsOf(meta.poolKind);
    const tierNames = (pool.TIERS && pool.TIERS.length ? pool.TIERS : econ.TIER_NAMES) || ['N', 'R', 'SR', 'SSR', 'UR'];
    const tierBias = (draw && draw.TIER_BIAS) || [];

    const tiers = [];
    let totalCards = 0;
    let ownedCards = 0;

    for (let t = tierNames.length - 1; t >= 0; t--) {
      const ids = (groups && groups[t]) || [];
      const total = ids.length;
      if (total === 0) continue;

      let tierOwned = 0;
      const cards = new Array(total);
      for (let i = 0; i < total; i++) {
        const id = ids[i];
        const c = pool.card(id);
        const count = owned && Number(owned[id]) > 0 ? Math.floor(Number(owned[id])) : 0;
        const isOwned = count > 0;
        if (isOwned) tierOwned += 1;
        cards[i] = {
          id,
          name: c ? c.name_cn : id,
          rarity: c ? c.rarity : tierNames[t],
          system: c ? c.system : '',
          owned: isOwned,
          count,
        };
      }

      const missing = total - tierOwned;
      const ownedRatio = total > 0 ? tierOwned / total : 0;
      const pct = weightSum > 0 ? (weights[t] / weightSum) * 100 : 0;
      const limitPct = limitSum > 0 ? (limitWeights[t] / limitSum) * 100 : 0;
      const biasCfg = tierBias[t] || null;
      const rawBiasChance = draw && typeof draw.tierUnownedChance === 'function'
        ? draw.tierUnownedChance(t, ownedRatio, 0)
        : 0;
      const biasChance = missing > 0 ? rawBiasChance : 0;

      totalCards += total;
      ownedCards += tierOwned;

      tiers.push({
        tierIndex: t,
        rarity: tierNames[t],
        pct,
        limitPct,
        total,
        ownedCount: tierOwned,
        missingCount: missing,
        ownedRatio,
        biasStart: biasCfg ? biasCfg.start : 0,
        biasMax: biasCfg ? biasCfg.max : 0,
        biasChance,
        biasActive: missing > 0 && biasChance > 0,
        cards,
      });
    }

    const missingCards = totalCards - ownedCards;
    const pityLeft = draw && typeof draw.pityLeft === 'function'
      ? draw.pityLeft(econ, o.pity)
      : { sr: econ.PITY.sr, ssr: econ.PITY.ssr, ur: econ.urLimit(o.pity) };
    const urSeen = Boolean(o.pity && o.pity.urSeen);
    const pityCaps = {
      sr: econ.PITY.sr,
      ssr: econ.PITY.ssr,
      ur: econ.urLimit(o.pity),
      urFirst: econ.PITY.urFirst,
      urStandard: econ.PITY.ur,
    };

    const setPityActive = meta.isSet && missingCards >= 1 && missingCards <= 2;
    const setCompleted = meta.isSet && totalCards > 0 && missingCards === 0;

    return {
      kind: meta.kind,
      poolKind: meta.poolKind,
      packName: meta.packName,
      isTen: meta.isTen,
      isSet: meta.isSet,
      setId: meta.setId,
      level,
      maxLevel: econ.MAX_LEVEL || 99,
      baseOdds,
      limitOdds,
      tiers,
      totalCards,
      ownedCards,
      missingCards,
      pityLeft,
      pityCaps,
      urSeen,
      setPity: {
        eligible: meta.isSet,
        active: setPityActive,
        completed: setCompleted,
        missing: missingCards,
      },
    };
  }

  return { buildPackReport, formatPct };
});
