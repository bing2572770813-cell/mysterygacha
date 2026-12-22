/* 合成纯逻辑：配方校验与结算。库存用 {cardId: count} 表示。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaSynth = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* 配方能用吗：卡是否齐、星辰是否够、产物是否已拥有（允许重复产出）。 */
  function check(inv, recipe, stardust) {
    if (!recipe || !Array.isArray(recipe.inputs) || !recipe.inputs.length) {
      return { ok: false, reason: '配方不存在' };
    }
    const bag = inv && typeof inv === 'object' ? inv : {};
    const need = new Map();
    for (const id of recipe.inputs) need.set(id, (need.get(id) || 0) + 1);
    for (const [id, n] of need) {
      const have = Number.isFinite(bag[id]) && bag[id] > 0 ? Math.floor(bag[id]) : 0;
      if (have < n) return { ok: false, reason: `缺少材料：${id}` };
    }
    const cost = Number.isFinite(recipe.cost) && recipe.cost > 0 ? recipe.cost : 0;
    const dust = Number.isFinite(stardust) && stardust > 0 ? stardust : 0;
    if (cost > dust) return { ok: false, reason: '星辰不足' };
    return { ok: true, need: [...need.entries()] };
  }

  /* 结算：扣材料与星辰，返回被消耗的 id 列表。调用方负责写入产物。 */
  function apply(inv, recipe) {
    if (!recipe || !Array.isArray(recipe.inputs)) {
      return { consumed: [], output: null, cost: 0 };
    }
    const bag = inv && typeof inv === 'object' ? inv : null;
    for (const id of recipe.inputs) {
      if (!bag) continue;
      const cur = Number.isFinite(bag[id]) && bag[id] > 0 ? Math.floor(bag[id]) : 0;
      const next = cur - 1;
      if (next <= 0) delete bag[id];
      else bag[id] = next;
    }
    const cost = Number.isFinite(recipe.cost) && recipe.cost > 0 ? recipe.cost : 0;
    return { consumed: recipe.inputs.slice(), output: recipe.output, cost };
  }

  return { check, apply };
});
