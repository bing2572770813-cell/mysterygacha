/* 合成纯逻辑：配方校验与结算。库存用 {cardId: count} 表示。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaSynth = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* 配方能用吗：卡是否齐、星辰是否够、产物是否已拥有（允许重复产出）。 */
  function check(inv, recipe, stardust) {
    if (!recipe) return { ok: false, reason: '配方不存在' };
    const need = new Map();
    for (const id of recipe.inputs) need.set(id, (need.get(id) || 0) + 1);
    for (const [id, n] of need) {
      if ((inv[id] || 0) < n) return { ok: false, reason: `缺少材料：${id}` };
    }
    if ((recipe.cost || 0) > (stardust || 0)) return { ok: false, reason: '星辰不足' };
    return { ok: true, need: [...need.entries()] };
  }

  /* 结算：扣材料与星辰，返回被消耗的 id 列表。调用方负责写入产物。 */
  function apply(inv, recipe) {
    for (const id of recipe.inputs) {
      inv[id] = (inv[id] || 0) - 1;
      if (inv[id] <= 0) delete inv[id];
    }
    return { consumed: recipe.inputs.slice(), output: recipe.output, cost: recipe.cost || 0 };
  }

  return { check, apply };
});
