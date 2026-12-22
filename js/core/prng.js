/* 确定性伪随机与哈希工具：Mulberry32 PRNG、FNV-1a 32-bit 哈希、字符串种子哈希与随机抽取。
   纯逻辑，无副作用，Node 与浏览器共用。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaPrng = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* Mulberry32 确定性 PRNG：将 seed 归一化为非零 uint32，返回 [0, 1) 浮点数生成器。 */
  function rngFrom(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* FNV-1a 32-bit 字符串哈希（NFKC 归一化，与卡面/符印绘制一致）。 */
  function hash(text) {
    let h = 0x811c9dc5;
    for (const ch of String(text).normalize('NFKC')) {
      h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0;
    }
    return h;
  }

  /* 轻量 base-131 字符串种子哈希（适用于日期键等短键转非零 uint32 种子）。 */
  function hashKey(text, salt) {
    let seed = 0;
    const add = salt | 0;
    for (const ch of String(text)) {
      seed = (Math.imul(seed ^ ch.charCodeAt(0), 131) + add) >>> 0;
    }
    return seed || 1;
  }

  /* 从非空数组等概率抽取一项；空数组返回 null。 */
  function pick(list, rng) {
    if (!list || !list.length) return null;
    const r = typeof rng === 'function' ? rng : Math.random;
    return list[Math.floor(r() * list.length)];
  }

  return { rngFrom, mulberry32: rngFrom, hash, hashKey, pick };
});
