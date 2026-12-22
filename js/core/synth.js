/* 合成纯逻辑：配方校验、状态元数据与安全结算。库存用 {cardId: count} 表示。
   新规则（canSynthesize / recipeStatus / synthesize）：仅消耗多余副本（count > 1），
   永远保留每张已收录材料的最后一张，避免图鉴收集数与套装进度回退。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaSynth = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MIN_KEEP = 1;

  function countOf(inv, id) {
    if (!inv || typeof inv !== 'object') return 0;
    const raw = inv[id];
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  }

  function buildNeedMap(inputs) {
    const need = new Map();
    for (const id of inputs) need.set(id, (need.get(id) || 0) + 1);
    return need;
  }

  /* 配方状态与元数据：保留最后一张（默认 preserveLastCopy=true）。
     向 UI 暴露每项材料的持有数、可用副本数、是否缺失或仅剩最后一张，以及产物是否已收录。 */
  function recipeStatus(inv, recipe, stardust, opts) {
    const preserve = !opts || opts.preserveLastCopy !== false;
    const keep = preserve ? MIN_KEEP : 0;
    const requireNewOutput = !!(opts && opts.requireNewOutput);
    const dust = Number.isFinite(stardust) && stardust > 0 ? stardust : 0;

    if (!recipe || !Array.isArray(recipe.inputs)) {
      return {
        ok: false,
        status: 'invalid',
        reason: '配方不存在',
        need: [],
        materials: [],
        missing: [],
        onlyLastCopy: [],
        readyMaterials: [],
        cost: 0,
        stardust: dust,
        stardustOk: false,
        stardustShortfall: 0,
        output: null,
        outputOwned: false,
        outputCount: 0,
        isNewOutput: false,
        preserveLastCopy: preserve,
      };
    }

    const needMap = buildNeedMap(recipe.inputs);
    const materials = [];
    for (const [id, need] of needMap) {
      const owned = countOf(inv, id);
      const extra = preserve ? Math.max(0, owned - keep) : owned;
      const requiredTotal = need + keep;
      const shortfall = Math.max(0, requiredTotal - owned);
      const missing = owned === 0;
      const onlyLastCopy = preserve && owned > 0 && extra < need;
      const ready = extra >= need;
      const state = missing ? 'missing' : (onlyLastCopy ? 'only-last-copy' : 'ready');
      materials.push({
        id,
        need,
        owned,
        extra,
        requiredTotal,
        shortfall,
        missing,
        onlyLastCopy,
        ready,
        state,
      });
    }

    const missing = materials.filter(m => m.missing);
    const onlyLastCopy = materials.filter(m => m.onlyLastCopy);
    const readyMaterials = materials.filter(m => m.ready);
    const cost = Math.max(0, Number.isFinite(recipe.cost) ? recipe.cost : 0);
    const stardustOk = dust >= cost;
    const stardustShortfall = Math.max(0, cost - dust);
    const outputCount = recipe.output ? countOf(inv, recipe.output) : 0;
    const outputOwned = outputCount > 0;
    const isNewOutput = !outputOwned;

    let ok = true;
    let status = 'ready';
    let reason = '';

    if (missing.length > 0) {
      ok = false;
      status = 'missing-material';
      reason = `缺少材料：${missing[0].id}`;
    } else if (onlyLastCopy.length > 0) {
      ok = false;
      status = 'only-last-copy';
      reason = `仅剩最后一张，需要多余副本：${onlyLastCopy[0].id}`;
    } else if (!stardustOk) {
      ok = false;
      status = 'insufficient-stardust';
      reason = '星辰不足';
    } else if (requireNewOutput && outputOwned) {
      ok = false;
      status = 'already-owned';
      reason = '产物已收录';
    }

    return {
      ok,
      status,
      reason,
      need: [...needMap.entries()],
      materials,
      missing,
      onlyLastCopy,
      readyMaterials,
      cost,
      stardust: dust,
      stardustOk,
      stardustShortfall,
      output: recipe.output || null,
      outputOwned,
      outputCount,
      isNewOutput,
      preserveLastCopy: preserve,
    };
  }

  /* 合成准入校验：默认强制保留图鉴最后一张（只消耗多余副本）。 */
  function canSynthesize(inv, recipe, stardust, opts) {
    return recipeStatus(inv, recipe, stardust, Object.assign({ preserveLastCopy: true }, opts));
  }

  /* 安全结算：仅在满足保留最后一张规则时扣除多余副本，绝不把已收录卡扣到 0 或删出图鉴。
     若省略 stardust 参数，则只校验材料不校验星辰；若传入 stardust，则一并校验。 */
  function synthesize(inv, recipe, stardust, opts) {
    const checkDust = stardust === undefined
      ? (recipe && Number.isFinite(recipe.cost) ? recipe.cost : 0)
      : stardust;
    const st = canSynthesize(inv, recipe, checkDust, opts);
    if (!st.ok) {
      return {
        ok: false,
        status: st.status,
        reason: st.reason,
        consumed: [],
        output: st.output,
        cost: st.cost,
        outputOwned: st.outputOwned,
        isNewOutput: st.isNewOutput,
        kept: {},
        check: st,
      };
    }
    const kept = {};
    for (const [id, need] of st.need) {
      const next = countOf(inv, id) - need;
      inv[id] = Math.max(MIN_KEEP, next);
      kept[id] = inv[id];
    }
    return {
      ok: true,
      status: 'synthesized',
      reason: '',
      consumed: recipe.inputs.slice(),
      output: st.output,
      cost: st.cost,
      outputOwned: st.outputOwned,
      isNewOutput: st.isNewOutput,
      kept,
    };
  }

  /* 汇总一组配方的可用状态，方便工坊页统计与筛选。 */
  function summarizeRecipes(inv, recipes, stardust, opts) {
    const list = Array.isArray(recipes) ? recipes : [];
    const items = list.map(recipe => ({ recipe, status: canSynthesize(inv, recipe, stardust, opts) }));
    let ready = 0;
    let blockedByLastCopy = 0;
    let blockedByMissing = 0;
    let blockedByStardust = 0;
    let readyNewOutput = 0;
    for (const it of items) {
      if (it.status.ok) {
        ready++;
        if (it.status.isNewOutput) readyNewOutput++;
      } else if (it.status.status === 'only-last-copy') {
        blockedByLastCopy++;
      } else if (it.status.status === 'missing-material') {
        blockedByMissing++;
      } else if (it.status.status === 'insufficient-stardust') {
        blockedByStardust++;
      }
    }
    return {
      total: items.length,
      ready,
      readyNewOutput,
      blockedByLastCopy,
      blockedByMissing,
      blockedByStardust,
      items,
    };
  }

  /* 兼容旧接口：未传 opts.preserveLastCopy 时保持旧签名语义；传入 { preserveLastCopy: true } 时走新规则。 */
  function check(inv, recipe, stardust, opts) {
    if (opts && opts.preserveLastCopy) {
      return recipeStatus(inv, recipe, stardust, opts);
    }
    if (!recipe) return { ok: false, reason: '配方不存在' };
    const need = buildNeedMap(recipe.inputs);
    for (const [id, n] of need) {
      if ((inv[id] || 0) < n) return { ok: false, reason: `缺少材料：${id}` };
    }
    if ((recipe.cost || 0) > (stardust || 0)) return { ok: false, reason: '星辰不足' };
    return { ok: true, need: [...need.entries()] };
  }

  /* 兼容旧接口：传入 { preserveLastCopy: true } 时走安全结算，绝不删最后一张。 */
  function apply(inv, recipe, opts) {
    if (opts && opts.preserveLastCopy) {
      return synthesize(inv, recipe, undefined, opts);
    }
    for (const id of recipe.inputs) {
      inv[id] = (inv[id] || 0) - 1;
      if (inv[id] <= 0) delete inv[id];
    }
    return { consumed: recipe.inputs.slice(), output: recipe.output, cost: recipe.cost || 0 };
  }

  return {
    MIN_KEEP,
    recipeStatus,
    canSynthesize,
    synthesize,
    summarizeRecipes,
    check,
    apply,
  };
});
