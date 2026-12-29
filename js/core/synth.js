/* 合成纯逻辑：O(1) 配方索引、防御性校验、纯结算与合成摘要。库存用 {cardId: count} 表示。 */
((root, factory) => {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaSynth = api;
})(typeof self !== 'undefined' ? self : this, () => {
  const hasOwn = Object.prototype.hasOwnProperty;
  const INDEX_CACHE = new WeakMap();

  function isPlainBag(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function isValidId(id) {
    return typeof id === 'string' && id.trim().length > 0;
  }

  function safeCount(bag, id) {
    if (!bag || !hasOwn.call(bag, id)) return 0;
    const raw = bag[id];
    return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  }

  function safeDust(stardust) {
    return typeof stardust === 'number' && Number.isFinite(stardust) && stardust > 0 ? stardust : 0;
  }

  function parseCost(recipe) {
    if (recipe.cost === undefined || recipe.cost === null) return { ok: true, cost: 0 };
    if (typeof recipe.cost !== 'number' || !Number.isFinite(recipe.cost) || recipe.cost < 0) {
      return { ok: false, cost: 0 };
    }
    return { ok: true, cost: recipe.cost };
  }

  function hasKnownCard(knownCards, id) {
    if (!knownCards) return true;
    if (knownCards instanceof Set || knownCards instanceof Map) return knownCards.has(id);
    if (Array.isArray(knownCards)) return knownCards.includes(id);
    if (typeof knownCards === 'object') return hasOwn.call(knownCards, id);
    return true;
  }

  function unwrapRecipes(recipes) {
    if (Array.isArray(recipes)) return recipes;
    if (recipes && typeof recipes === 'object' && Array.isArray(recipes.recipes)) return recipes.recipes;
    return null;
  }

  /* O(1) 配方索引（按 id / output / ingredient），通过 WeakMap 按数组引用记忆化。 */
  function indexRecipes(recipes) {
    const list = unwrapRecipes(recipes);
    if (!list) {
      return { byId: new Map(), byOutput: new Map(), byIngredient: new Map(), size: 0 };
    }
    const cached = INDEX_CACHE.get(list);
    if (cached && cached.listLen === list.length) return cached.index;

    const byId = new Map();
    const byOutput = new Map();
    const byIngredient = new Map();

    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (!r || typeof r !== 'object') continue;
      const hasId = isValidId(r.id);
      const hasOut = isValidId(r.output);
      if (!hasId && !hasOut) continue;
      if (hasId) byId.set(r.id, r);
      if (hasOut) {
        let outList = byOutput.get(r.output);
        if (!outList) {
          outList = [];
          byOutput.set(r.output, outList);
        }
        outList.push(r);
      }
      if (Array.isArray(r.inputs) && r.inputs.length > 0) {
        const seen = new Set();
        for (let j = 0; j < r.inputs.length; j++) {
          const inId = r.inputs[j];
          if (!isValidId(inId) || seen.has(inId)) continue;
          seen.add(inId);
          let inList = byIngredient.get(inId);
          if (!inList) {
            inList = [];
            byIngredient.set(inId, inList);
          }
          inList.push(r);
        }
      }
    }

    const index = { byId, byOutput, byIngredient, size: byId.size };
    INDEX_CACHE.set(list, { listLen: list.length, index });
    return index;
  }

  function findById(recipes, id) {
    if (!isValidId(id)) return null;
    return indexRecipes(recipes).byId.get(id) || null;
  }

  function findByOutput(recipes, cardId) {
    if (!isValidId(cardId)) return [];
    const hits = indexRecipes(recipes).byOutput.get(cardId);
    return hits ? hits.slice() : [];
  }

  function findByIngredient(recipes, cardId) {
    if (!isValidId(cardId)) return [];
    const hits = indexRecipes(recipes).byIngredient.get(cardId);
    return hits ? hits.slice() : [];
  }

  function resolveRecipe(recipeOrId, opts) {
    if (typeof recipeOrId === 'string') {
      return opts?.recipes ? findById(opts.recipes, recipeOrId) : null;
    }
    return recipeOrId && typeof recipeOrId === 'object' ? recipeOrId : null;
  }

  function parseNeed(recipe) {
    if (!recipe || !Array.isArray(recipe.inputs) || !recipe.inputs.length) {
      return { ok: false, reason: '配方不存在', need: null };
    }
    const need = new Map();
    for (let i = 0; i < recipe.inputs.length; i++) {
      const id = recipe.inputs[i];
      if (!isValidId(id)) return { ok: false, reason: '配方材料无效', need: null };
      need.set(id, (need.get(id) || 0) + 1);
    }
    return { ok: true, reason: '', need };
  }

  /* 纯合成摘要：计算缺料明细、星辰差额与最大可合成次数，绝不修改入参。 */
  function summarize(inv, recipeOrId, stardust, opts) {
    const o = opts && typeof opts === 'object' ? opts : null;
    const dust = safeDust(stardust);
    const recipe = resolveRecipe(recipeOrId, o);
    const parsed = parseNeed(recipe);
    if (!parsed.ok) {
      return {
        ok: false,
        reason: parsed.reason,
        cost: 0,
        stardust: dust,
        dustShortfall: 0,
        missing: [],
        need: [],
        craftableCount: 0,
      };
    }
    const costInfo = parseCost(recipe);
    if (!costInfo.ok) {
      return {
        ok: false,
        reason: '配方星辰消耗无效',
        cost: 0,
        stardust: dust,
        dustShortfall: 0,
        missing: [],
        need: [],
        craftableCount: 0,
      };
    }
    if (recipe.output !== undefined && recipe.output !== null && !isValidId(recipe.output)) {
      return {
        ok: false,
        reason: '配方产物无效',
        cost: costInfo.cost,
        stardust: dust,
        dustShortfall: 0,
        missing: [],
        need: [],
        craftableCount: 0,
      };
    }
    const known = o?.knownCards ? o.knownCards : null;
    if (known) {
      for (const id of parsed.need.keys()) {
        if (!hasKnownCard(known, id)) {
          return {
            ok: false,
            reason: `未知卡牌：${id}`,
            cost: costInfo.cost,
            stardust: dust,
            dustShortfall: 0,
            missing: [],
            need: [...parsed.need.entries()],
            craftableCount: 0,
          };
        }
      }
      if (!isValidId(recipe.output) || !hasKnownCard(known, recipe.output)) {
        return {
          ok: false,
          reason: `未知产物：${recipe.output || ''}`,
          cost: costInfo.cost,
          stardust: dust,
          dustShortfall: 0,
          missing: [],
          need: [...parsed.need.entries()],
          craftableCount: 0,
        };
      }
    }

    const bag = isPlainBag(inv) ? inv : null;
    const missing = [];
    let maxByInv = Number.POSITIVE_INFINITY;
    for (const [id, req] of parsed.need) {
      const have = safeCount(bag, id);
      if (have < req) missing.push({ id, need: req, have, shortfall: req - have });
      const times = Math.floor(have / req);
      if (times < maxByInv) maxByInv = times;
    }
    const cost = costInfo.cost;
    const dustShortfall = cost > dust ? cost - dust : 0;
    const maxByDust = cost > 0 ? Math.floor(dust / cost) : maxByInv;
    const craftableCount = Math.max(0, Math.min(maxByInv, maxByDust));
    const ok = missing.length === 0 && dustShortfall === 0;
    const reason = ok ? '' : missing.length > 0 ? `缺少材料：${missing[0].id}` : '星辰不足';

    return {
      ok,
      reason,
      cost,
      stardust: dust,
      dustShortfall,
      missing,
      need: [...parsed.need.entries()],
      craftableCount,
    };
  }

  /* 配方能用吗：卡是否齐、星辰是否够、产物是否已拥有（允许重复产出）。 */
  function check(inv, recipe, stardust, opts) {
    const s = summarize(inv, recipe, stardust, opts);
    if (!s.ok) return { ok: false, reason: s.reason };
    return { ok: true, need: s.need };
  }

  /* 结算（兼容原地扣除接口）：扣材料与星辰，返回被消耗的 id 列表。配方非法时不修改库存。 */
  function apply(inv, recipe) {
    const parsed = parseNeed(recipe);
    if (!parsed.ok) return { consumed: [], output: null, cost: 0 };
    const costInfo = parseCost(recipe);
    if (!costInfo.ok) return { consumed: [], output: null, cost: 0 };
    const bag = isPlainBag(inv) ? inv : null;
    for (let i = 0; i < recipe.inputs.length; i++) {
      const id = recipe.inputs[i];
      if (!bag) continue;
      const cur = safeCount(bag, id);
      const next = cur - 1;
      if (next <= 0) {
        if (hasOwn.call(bag, id)) delete bag[id];
      } else {
        bag[id] = next;
      }
    }
    return { consumed: recipe.inputs.slice(), output: recipe.output, cost: costInfo.cost };
  }

  /* 原子纯结算：校验通过才返回新库存与扣减后星辰，失败或成功均不修改调用方入参。 */
  function execute(inv, recipeOrId, stardust, opts) {
    const o = opts && typeof opts === 'object' ? opts : null;
    const recipe = resolveRecipe(recipeOrId, o);
    const s = summarize(inv, recipe, stardust, o);
    if (!s.ok) {
      return {
        ok: false,
        reason: s.reason,
        missing: s.missing,
        dustShortfall: s.dustShortfall,
        consumed: [],
        output: null,
        cost: 0,
      };
    }
    if (!isValidId(recipe.output)) {
      return {
        ok: false,
        reason: '配方产物无效',
        missing: [],
        dustShortfall: 0,
        consumed: [],
        output: null,
        cost: 0,
      };
    }

    const bag = isPlainBag(inv) ? inv : {};
    const nextInv = {};
    const keys = Object.keys(bag);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const cnt = safeCount(bag, k);
      if (cnt > 0) nextInv[k] = cnt;
    }
    for (let i = 0; i < s.need.length; i++) {
      const [id, req] = s.need[i];
      const next = (nextInv[id] || 0) - req;
      if (next <= 0) delete nextInv[id];
      else nextInv[id] = next;
    }
    if (!o || o.addOutput !== false) {
      nextInv[recipe.output] = (nextInv[recipe.output] || 0) + 1;
    }

    return {
      ok: true,
      inv: nextInv,
      stardust: s.stardust - s.cost,
      consumed: recipe.inputs.slice(),
      output: recipe.output,
      cost: s.cost,
    };
  }

  /* 过滤当前所有可合成配方（纯函数，不修改入参）。 */
  function listCraftable(recipes, inv, stardust, opts) {
    const list = unwrapRecipes(recipes);
    if (!list) return [];
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (r && check(inv, r, stardust, opts).ok) out.push(r);
    }
    return out;
  }

  return {
    check,
    apply,
    execute,
    summarize,
    listCraftable,
    indexRecipes,
    findById,
    findByOutput,
    findByIngredient,
  };
});
