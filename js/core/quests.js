/* 每日委托的纯逻辑：池子、按日期挑三个、进度累加。不碰 DOM 与存档。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaQuests = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const POOL = Object.freeze([
    { id: 'draw5', type: 'draw', target: 5, name: '撕开五包', reward: 60 },
    { id: 'draw12', type: 'draw', target: 12, name: '撕开十二包', reward: 130 },
    { id: 'synth1', type: 'synth', target: 1, name: '完成一次合成', reward: 80 },
    { id: 'synth2', type: 'synth', target: 2, name: '完成两次合成', reward: 150 },
    { id: 'new5', type: 'collect', target: 5, name: '收录五张新卡', reward: 90 },
    { id: 'new10', type: 'collect', target: 10, name: '收录十张新卡', reward: 180 },
    { id: 'ur1', type: 'ur', target: 1, name: '抽到一张 UR', reward: 300, heavy: true },
    { id: 'fav1', type: 'fav', target: 1, name: '收藏一张卡', reward: 40 },
    { id: 'synth3', type: 'synth', target: 3, name: '合成三次', reward: 180 },
    { id: 'exchange1', type: 'exchange', target: 1, name: '定向兑换一张卡', reward: 100 },
    { id: 'pack1', type: 'pack', target: 1, name: '买一次成套包', reward: 80 },
    { id: 'ssr1', type: 'ssr', target: 1, name: '抽到一张 SSR 及以上', reward: 150 },
  ]);

  const def = id => POOL.find(q => q.id === id);

  /* 用日期做种子，稳定挑三个；保证至少一个是抽卡类。 */
  function pickDaily(dateKey, rng, exclude) {
    const skip = new Set(exclude || []);
    const usable = POOL.filter(q => !skip.has(q.id));
    let seed = 0;
    for (const ch of String(dateKey)) seed = (Math.imul(seed ^ ch.charCodeAt(0), 131) + 7) >>> 0;
    const random =
      rng ||
      (() => {
        let a = seed || 1;
        return () => {
          a = (a + 0x6d2b79f5) >>> 0;
          let t = a;
          t = Math.imul(t ^ (t >>> 15), t | 1);
          t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
      })();
    const draws = usable.filter(q => q.type === 'draw');
    const picked = [draws[Math.floor(random() * draws.length)]];
    const rest = usable.filter(q => q.id !== picked[0].id && !q.heavy);
    while (picked.length < 3 && rest.length) {
      picked.push(rest.splice(Math.floor(random() * rest.length), 1)[0]);
    }
    return picked.map(q => ({ id: q.id, progress: 0, claimed: false }));
  }

  /* 把某类行为推进 n 格，返回是否有变化。已领取或已满的不动。 */
  function progress(items, type, n = 1) {
    let changed = false;
    for (const item of items) {
      const d = def(item.id);
      if (!d || d.type !== type || item.claimed || item.progress >= d.target) continue;
      item.progress = Math.min(d.target, item.progress + n);
      changed = true;
    }
    return changed;
  }

  const isDone = item => {
    const d = def(item.id);
    return !!d && item.progress >= d.target;
  };

  return { POOL, def, pickDaily, progress, isDone };
});
