/* 抽卡引擎纯逻辑：保底推进、按包出卡、成套保底、十连末位保底。
   不碰存档也不碰 DOM；rng 由调用方注入，因此可以在 node 里逐抽复现。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaDraw = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* 成套保底：这套只差 1–2 张时，直接给出缺的那张；其余情况返回 null。 */
  function setPity(pool, owned, kind, rng) {
    if (!String(kind).startsWith('set:')) return null;
    const set = pool.set(String(kind).slice(4));
    if (!set) return null;
    const missing = set.ids.filter(id => !owned[id]);
    if (!missing.length || missing.length > 2) return null;
    return missing[Math.floor(rng() * missing.length)];
  }

  /* 跑 count 连。十连时第 10 抽强制 SR+；成套包在差 1–2 张时逐抽补缺。
     返回每抽的 { id, tierIndex, floor, pityHit } 与结算后的保底状态（不修改入参）。 */
  function run(pool, econ, opts) {
    const count = opts.count || 1;
    const pity = Object.assign({}, opts.pity);
    const odds = econ.levelOdds(opts.level || 1);
    const floors = count === econ.TEN ? econ.tenPullFloors() : new Array(count).fill(0);
    const pulls = [];
    for (let i = 0; i < count; i++) {
      const forced = opts.owned ? setPity(pool, opts.owned, opts.kind, opts.rng) : null;
      const floor = Math.max(floors[i], econ.advancePity(pity));
      const id = forced || pool.draw(opts.kind, odds, floor, opts.rng);
      const tierIndex = pool.tierIndex(id);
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

  return { run, setPity, pityLeft };
});
