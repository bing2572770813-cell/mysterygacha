/* 卡池实时概率、保底进度与防重复偏置快照（纯逻辑，不碰 DOM、不改存档）。 */
((root, factory) => {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (root) root.MysticaOddsReport = api;
})(typeof self !== 'undefined' ? self : this, () => {
  const HAS_OWN = Object.prototype.hasOwnProperty;
  const DEFAULT_TIERS = Object.freeze(['N', 'R', 'SR', 'SSR', 'UR']);
  const DEFAULT_ODDS = Object.freeze([51, 30, 14, 4, 1]);
  const DEFAULT_LIMIT_ODDS = Object.freeze([39, 30, 20, 8, 3]);
  const DEFAULT_PITY = Object.freeze({ sr: 10, ssr: 50, urFirst: 50, ur: 80 });
  const DEFAULT_STARDUST = Object.freeze([1, 2, 5, 20, 100]);
  const DEFAULT_EXP = Object.freeze([6, 10, 25, 60, 200]);

  function isRecord(val) {
    return val !== null && typeof val === 'object' && !Array.isArray(val);
  }

  function ownProp(obj, key) {
    return isRecord(obj) && HAS_OWN.call(obj, key) ? obj[key] : undefined;
  }

  function toNonNegInt(val) {
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return 0;
    return Math.floor(val);
  }

  function clamp01(val) {
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return 0;
    return val >= 1 ? 1 : val;
  }

  function formatPct(value, digits) {
    const d = Number.isInteger(digits) && digits >= 0 ? (digits > 20 ? 20 : digits) : 2;
    const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
    let out = n.toFixed(d);
    if (out.charCodeAt(0) === 45 && Number(out) === 0) out = out.slice(1);
    return `${out}%`;
  }

  function resolvePackMeta(pool, rawKind) {
    const input = typeof rawKind === 'string' && rawKind ? rawKind : 'base';
    if (input === 'ten') {
      return {
        kind: 'ten',
        poolKind: 'base',
        packName: '十连 · 基础卡池',
        isTen: true,
        isSet: false,
        setId: null,
        set: null,
      };
    }
    if (input === 'base') {
      return {
        kind: 'base',
        poolKind: 'base',
        packName: '基础卡池',
        isTen: false,
        isSet: false,
        setId: null,
        set: null,
      };
    }
    if (input === 'rare') {
      return {
        kind: 'rare',
        poolKind: 'rare',
        packName: '稀有卡池',
        isTen: false,
        isSet: false,
        setId: null,
        set: null,
      };
    }
    if (input.startsWith('set:')) {
      const setId = input.slice(4);
      const set = pool && typeof pool.set === 'function' ? pool.set(setId) : null;
      return {
        kind: input,
        poolKind: input,
        packName: set && typeof set.name === 'string' && set.name ? set.name : setId,
        isTen: false,
        isSet: true,
        setId,
        set: set || null,
      };
    }
    return { kind: input, poolKind: input, packName: input, isTen: false, isSet: false, setId: null, set: null };
  }

  /* Neumaier 补偿求和，避免极小权重与大权重叠加产生浮点漂移。 */
  function sumWeights(list) {
    if (!list || typeof list.length !== 'number') return 0;
    let sum = 0;
    let comp = 0;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) continue;
      const t = sum + v;
      if (Math.abs(sum) >= Math.abs(v)) comp += sum - t + v;
      else comp += v - t + sum;
      sum = t;
    }
    const res = sum + comp;
    return Number.isFinite(res) && res > 0 ? res : 0;
  }

  /* 将档位权重向量归一化为合计 100 的百分比数组；空包或全零权重返回全 0。 */
  function normalizeWeights(weights, present) {
    const len =
      weights && typeof weights.length === 'number' && weights.length > 0
        ? weights.length
        : present && typeof present.length === 'number' && present.length > 0
          ? present.length
          : DEFAULT_TIERS.length;
    const clean = new Array(len);
    let sum = 0;
    let comp = 0;
    let activeCount = 0;
    let lastActive = -1;
    for (let i = 0; i < len; i++) {
      const allowed = !present || Boolean(present[i]);
      const raw = weights ? weights[i] : 0;
      const v = allowed && typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0;
      clean[i] = v;
      if (v > 0) {
        activeCount += 1;
        lastActive = i;
        const t = sum + v;
        if (Math.abs(sum) >= Math.abs(v)) comp += sum - t + v;
        else comp += v - t + sum;
        sum = t;
      }
    }
    const total = sum + comp;
    if (!(total > 0) || !Number.isFinite(total)) return new Array(len).fill(0);
    const pcts = new Array(len);
    if (activeCount === 1) {
      for (let i = 0; i < len; i++) pcts[i] = i === lastActive ? 100 : 0;
      return pcts;
    }
    for (let i = 0; i < len; i++) {
      pcts[i] = clean[i] > 0 ? (clean[i] / total) * 100 : 0;
    }
    return pcts;
  }

  /* 截断几何分布的单抽有效命中率：1 / E[T]，E[T] = (1 - (1 - p)^cap) / p。
     对极小 p 使用 -expm1(cap * log1p(-p)) 避免有效数字抵消。 */
  function effectiveHitRate(p, cap) {
    const prob = clamp01(p);
    if (prob >= 1) return 1;
    const hasCap = typeof cap === 'number' && Number.isFinite(cap) && cap >= 1;
    if (!hasCap) return prob;
    const n = Math.floor(cap);
    if (n <= 1) return 1;
    if (prob <= 0) return 1 / n;
    const num = -Math.expm1(n * Math.log1p(-prob));
    if (!(num > 0) || !Number.isFinite(num)) return 1 / n;
    const expectedPulls = num / prob;
    const rate = expectedPulls > 1 ? 1 / expectedPulls : 1;
    return rate > 1 ? 1 : rate;
  }

  /* 计算计入 SR/SSR/UR 硬保底后的五档等效出率（百分比数组，合计 100；空包返回全 0）。 */
  function effectiveRates(odds, pityCaps, present) {
    const mask = new Array(5);
    for (let t = 0; t < 5; t++) mask[t] = !present || Boolean(present[t]);
    const basePct = normalizeWeights(odds, mask);
    if (sumWeights(basePct) <= 0) return [0, 0, 0, 0, 0];

    const p0 = basePct[0] / 100;
    const p1 = basePct[1] / 100;
    const p2 = basePct[2] / 100;
    const p3 = basePct[3] / 100;
    const p4 = basePct[4] / 100;

    const caps = isRecord(pityCaps) ? pityCaps : DEFAULT_PITY;
    const srCap = ownProp(caps, 'sr');
    const ssrCap = ownProp(caps, 'ssr');
    const urCap = ownProp(caps, 'ur');

    const has4 = mask[4];
    const has3 = mask[3];
    const has2 = mask[2];
    const has1 = mask[1];
    const has0 = mask[0];

    let e4 = has4 ? effectiveHitRate(p4, urCap) : 0;
    let e3 = 0;
    let e2 = 0;
    let e1 = 0;
    let e0 = 0;

    if (has3 || has4) {
      const c34 = Math.max(e4, effectiveHitRate(p3 + p4, ssrCap));
      if (has3 && has4) e3 = c34 - e4;
      else if (has4) e4 = c34;
      else e3 = c34;
    }

    const c34 = e3 + e4;
    if (has2 || has3 || has4) {
      const c234 = Math.max(c34, effectiveHitRate(p2 + p3 + p4, srCap));
      const rem2 = c234 - c34;
      if (has2) {
        e2 = rem2;
      } else if (rem2 > 0) {
        if (c34 > 0) {
          const scale = c234 / c34;
          e3 *= scale;
          e4 *= scale;
        } else if (has4) {
          e4 += rem2;
        } else if (has3) {
          e3 += rem2;
        }
      }
    }

    const highSum = e2 + e3 + e4;
    const lowRem = highSum < 1 ? 1 - highSum : 0;
    if (has0 || has1) {
      const baseLow = p0 + p1;
      if (baseLow > 0) {
        e0 = has0 ? lowRem * (p0 / baseLow) : 0;
        e1 = has1 ? lowRem * (p1 / baseLow) : 0;
      } else if (has0 && has1) {
        e0 = lowRem * 0.5;
        e1 = lowRem * 0.5;
      } else if (has0) {
        e0 = lowRem;
      } else {
        e1 = lowRem;
      }
    } else if (highSum > 0) {
      const norm = 1 / highSum;
      e2 *= norm;
      e3 *= norm;
      e4 *= norm;
    }

    return normalizeWeights([e0, e1, e2, e3, e4], mask);
  }

  /* 计算单抽期望星辰（重复拆解基准）与期望经验；支持传入 5 档权重数组或 report.tiers。 */
  function expectedValue(tiersOrOdds, econ) {
    const dustOf =
      econ && typeof econ.stardustFor === 'function'
        ? (t) => econ.stardustFor(t)
        : (t) => (t >= 0 && t < DEFAULT_STARDUST.length ? DEFAULT_STARDUST[t] : 0);
    const expOf =
      econ && typeof econ.expFor === 'function'
        ? (t) => econ.expFor(t)
        : (t) => (t >= 0 && t < DEFAULT_EXP.length ? DEFAULT_EXP[t] : 0);

    if (!Array.isArray(tiersOrOdds) || tiersOrOdds.length === 0) {
      return { stardust: 0, exp: 0 };
    }

    const isTierObjects = isRecord(tiersOrOdds[0]);
    let dustSum = 0;
    let dustComp = 0;
    let expSum = 0;
    let expComp = 0;
    let totalW = 0;
    let wComp = 0;

    for (let i = 0; i < tiersOrOdds.length; i++) {
      let ti = i;
      let w = 0;
      if (isTierObjects) {
        const row = tiersOrOdds[i];
        if (!isRecord(row)) continue;
        ti = ownProp(row, 'tierIndex');
        w = ownProp(row, 'pct');
      } else {
        w = tiersOrOdds[i];
      }
      if (!Number.isInteger(ti) || ti < 0) continue;
      if (typeof w !== 'number' || !Number.isFinite(w) || w <= 0) continue;

      const wt = totalW + w;
      wComp += Math.abs(totalW) >= Math.abs(w) ? totalW - wt + w : w - wt + totalW;
      totalW = wt;

      const dv = w * dustOf(ti);
      if (Number.isFinite(dv) && dv > 0) {
        const dt = dustSum + dv;
        dustComp += Math.abs(dustSum) >= Math.abs(dv) ? dustSum - dt + dv : dv - dt + dustSum;
        dustSum = dt;
      }

      const ev = w * expOf(ti);
      if (Number.isFinite(ev) && ev > 0) {
        const et = expSum + ev;
        expComp += Math.abs(expSum) >= Math.abs(ev) ? expSum - et + ev : ev - et + expSum;
        expSum = et;
      }
    }

    const denom = totalW + wComp;
    if (!(denom > 0) || !Number.isFinite(denom)) return { stardust: 0, exp: 0 };
    const stardust = (dustSum + dustComp) / denom;
    const exp = (expSum + expComp) / denom;
    return {
      stardust: Number.isFinite(stardust) && stardust > 0 ? stardust : 0,
      exp: Number.isFinite(exp) && exp > 0 ? exp : 0,
    };
  }

  function sanitizePity(rawPity, econ) {
    if (econ && typeof econ.normalizePity === 'function') return econ.normalizePity(rawPity);
    if (!isRecord(rawPity)) return { sr: 0, ssr: 0, ur: 0, urSeen: false };
    return {
      sr: toNonNegInt(ownProp(rawPity, 'sr')),
      ssr: toNonNegInt(ownProp(rawPity, 'ssr')),
      ur: toNonNegInt(ownProp(rawPity, 'ur')),
      urSeen: Boolean(ownProp(rawPity, 'urSeen')),
    };
  }

  /* 构造任意卡包的实时概率与保底快照，按 UR→SSR→SR→R→N 排列并剔除包内不存在的档位。 */
  function buildPackReport(pool, econ, draw, opts) {
    const o = isRecord(opts) ? opts : {};
    const level = typeof o.level === 'number' && Number.isFinite(o.level) && o.level >= 1 ? Math.floor(o.level) : 1;
    const ownedRaw = ownProp(o, 'owned');
    const owned = isRecord(ownedRaw) ? ownedRaw : null;
    const meta = resolvePackMeta(pool, ownProp(o, 'kind'));
    const maxLevel =
      econ && typeof econ.MAX_LEVEL === 'number' && Number.isFinite(econ.MAX_LEVEL) && econ.MAX_LEVEL >= 1
        ? Math.floor(econ.MAX_LEVEL)
        : 99;

    const baseOdds = econ && typeof econ.levelOdds === 'function' ? econ.levelOdds(level) : DEFAULT_ODDS;
    const limitOdds = econ?.ODDS_LIMIT
      ? econ.ODDS_LIMIT
      : econ && typeof econ.levelOdds === 'function'
        ? econ.levelOdds(maxLevel)
        : DEFAULT_LIMIT_ODDS;
    const rawWeights = pool && typeof pool.weights === 'function' ? pool.weights(meta.poolKind, baseOdds) : null;
    const rawLimitWeights = pool && typeof pool.weights === 'function' ? pool.weights(meta.poolKind, limitOdds) : null;
    const groups = pool && typeof pool.groupsOf === 'function' ? pool.groupsOf(meta.poolKind) : null;
    const tierNames =
      pool && Array.isArray(pool.TIERS) && pool.TIERS.length
        ? pool.TIERS
        : econ && Array.isArray(econ.TIER_NAMES) && econ.TIER_NAMES.length
          ? econ.TIER_NAMES
          : DEFAULT_TIERS;
    const tierCount = tierNames.length;
    const tierBias = draw && Array.isArray(draw.TIER_BIAS) ? draw.TIER_BIAS : [];
    const getCard = pool && typeof pool.card === 'function' ? (id) => pool.card(id) : () => null;

    const present = new Array(tierCount);
    for (let t = 0; t < tierCount; t++) {
      const ids = groups && Array.isArray(groups[t]) ? groups[t] : null;
      present[t] = Boolean(ids && ids.length > 0);
    }

    const pctByTier = normalizeWeights(rawWeights, present);
    const limitPctByTier = normalizeWeights(rawLimitWeights, present);

    const safePity = sanitizePity(ownProp(o, 'pity'), econ);
    const pityCfg = econ && isRecord(econ.PITY) ? econ.PITY : DEFAULT_PITY;
    const srCap = toNonNegInt(ownProp(pityCfg, 'sr')) || DEFAULT_PITY.sr;
    const ssrCap = toNonNegInt(ownProp(pityCfg, 'ssr')) || DEFAULT_PITY.ssr;
    const urFirst = toNonNegInt(ownProp(pityCfg, 'urFirst')) || DEFAULT_PITY.urFirst;
    const urStandard = toNonNegInt(ownProp(pityCfg, 'ur')) || DEFAULT_PITY.ur;
    const urSeen = safePity.urSeen;
    const urCap =
      econ && typeof econ.urLimit === 'function'
        ? toNonNegInt(econ.urLimit(safePity)) || (urSeen ? urStandard : urFirst)
        : urSeen
          ? urStandard
          : urFirst;
    const pityCaps = { sr: srCap, ssr: ssrCap, ur: urCap, urFirst, urStandard };

    const rawPityLeft = draw && typeof draw.pityLeft === 'function' && econ ? draw.pityLeft(econ, safePity) : null;
    const pityLeft = isRecord(rawPityLeft)
      ? {
          sr: toNonNegInt(ownProp(rawPityLeft, 'sr')),
          ssr: toNonNegInt(ownProp(rawPityLeft, 'ssr')),
          ur: toNonNegInt(ownProp(rawPityLeft, 'ur')),
        }
      : {
          sr: Math.max(0, srCap - safePity.sr),
          ssr: Math.max(0, ssrCap - safePity.ssr),
          ur: Math.max(0, urCap - safePity.ur),
        };

    const effByTier = effectiveRates(pctByTier, pityCaps, present);
    const tiers = [];
    let totalCards = 0;
    let ownedCards = 0;

    for (let t = tierCount - 1; t >= 0; t--) {
      if (!present[t]) continue;
      const ids = groups[t];
      const total = ids.length;

      let tierOwned = 0;
      const cards = new Array(total);
      for (let i = 0; i < total; i++) {
        const id = ids[i];
        const c = getCard(id);
        const rawCount = owned && HAS_OWN.call(owned, id) ? Number(owned[id]) : 0;
        const count = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0;
        const isOwned = count > 0;
        if (isOwned) tierOwned += 1;
        cards[i] = {
          id,
          name: c && typeof c.name_cn === 'string' ? c.name_cn : id,
          rarity: c && typeof c.rarity === 'string' ? c.rarity : tierNames[t],
          system: c && typeof c.system === 'string' ? c.system : '',
          owned: isOwned,
          count,
        };
      }

      const missing = total - tierOwned;
      const ownedRatio = total > 0 ? tierOwned / total : 0;
      const pct = pctByTier[t] || 0;
      const limitPct = limitPctByTier[t] || 0;
      const effectivePct = t < effByTier.length ? effByTier[t] : pct;
      const biasCfg = isRecord(tierBias[t]) ? tierBias[t] : null;
      const rawBiasChance =
        draw && typeof draw.tierUnownedChance === 'function' ? draw.tierUnownedChance(t, ownedRatio, 0) : 0;
      const biasChance = missing > 0 ? clamp01(rawBiasChance) : 0;

      totalCards += total;
      ownedCards += tierOwned;

      tiers.push({
        tierIndex: t,
        rarity: tierNames[t],
        pct,
        limitPct,
        effectivePct,
        total,
        ownedCount: tierOwned,
        missingCount: missing,
        ownedRatio,
        biasStart: biasCfg ? clamp01(ownProp(biasCfg, 'start')) : 0,
        biasMax: biasCfg ? clamp01(ownProp(biasCfg, 'max')) : 0,
        biasChance,
        biasActive: missing > 0 && biasChance > 0,
        cards,
      });
    }

    const missingCards = totalCards - ownedCards;
    const setPityActive = meta.isSet && missingCards >= 1 && missingCards <= 2;
    const setCompleted = meta.isSet && totalCards > 0 && missingCards === 0;
    const ev = expectedValue(tiers, econ);

    return {
      kind: meta.kind,
      poolKind: meta.poolKind,
      packName: meta.packName,
      isTen: meta.isTen,
      isSet: meta.isSet,
      setId: meta.setId,
      level,
      maxLevel,
      baseOdds,
      limitOdds,
      effectiveRates: effByTier,
      expectedValue: ev,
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

  return { buildPackReport, formatPct, normalizeWeights, effectiveRates, expectedValue };
});
