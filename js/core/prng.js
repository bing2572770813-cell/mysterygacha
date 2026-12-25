/* 确定性伪随机与哈希工具：Mulberry32 PRNG、FNV-1a 32-bit 哈希、字符串种子哈希与随机抽取。
   纯逻辑，无副作用，Node 与浏览器共用。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (root) root.MysticaPrng = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_UNIT = 1 - 1 / 4294967296;

  function toSafeString(value) {
    if (typeof value === 'string') return value;
    if (value == null) return '';
    try {
      return String(value);
    } catch {
      return '';
    }
  }

  function safeLength(list) {
    if (!list || typeof list === 'boolean' || typeof list === 'number') return 0;
    const raw = list.length;
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return 0;
    return Math.floor(raw);
  }

  function clampUnit(value) {
    if (!(value > 0)) return 0;
    if (value >= 1) return MAX_UNIT;
    return value;
  }

  /* 将任意种子归一化为非零 uint32（支持整数、负整数、大整数、bigint、字符串，拒绝 NaN/Infinity/异常类型）。 */
  function normalizeSeed(seed) {
    if (typeof seed === 'string') return hash(seed) || 1;
    if (typeof seed === 'bigint') {
      const lo = Number(seed & 0xffffffffn) >>> 0;
      const hi = Number((seed >> 32n) & 0xffffffffn) >>> 0;
      return (lo ^ hi) || 1;
    }
    if (typeof seed !== 'number' || !Number.isFinite(seed)) return 1;
    if (seed < -0x80000000 || seed > 0xffffffff) {
      const lo = seed >>> 0;
      const hi = Math.floor(seed / 4294967296) >>> 0;
      return (lo ^ hi) || 1;
    }
    return (seed >>> 0) || 1;
  }

  /* Mulberry32 确定性 PRNG：将 seed 归一化为非零 uint32，返回 [0, 1) 浮点数生成器。 */
  function rngFrom(seed) {
    let a = normalizeSeed(seed);
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* FNV-1a 32-bit 字符串哈希（NFKC 归一化，与卡面/符印绘制一致；纯 ASCII 走零分配快路径）。 */
  function hash(text) {
    const s = toSafeString(text);
    const len = s.length;
    let h = 0x811c9dc5;
    for (let i = 0; i < len; i++) {
      const code = s.charCodeAt(i);
      if (code >= 0x80) {
        h = 0x811c9dc5;
        for (const ch of s.normalize('NFKC')) {
          h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0;
        }
        return h;
      }
      h = Math.imul(h ^ code, 0x01000193) >>> 0;
    }
    return h;
  }

  /* 轻量 base-131 字符串种子哈希（适用于日期键等短键转非零 uint32 种子；BMP 走索引快路径）。 */
  function hashKey(text, salt) {
    const s = toSafeString(text);
    const add = Number.isFinite(salt) ? salt | 0 : 0;
    const len = s.length;
    let seed = 0;
    for (let i = 0; i < len; i++) {
      const code = s.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdfff) {
        seed = 0;
        for (const ch of s) {
          seed = (Math.imul(seed ^ ch.charCodeAt(0), 131) + add) >>> 0;
        }
        return seed || 1;
      }
      seed = (Math.imul(seed ^ code, 131) + add) >>> 0;
    }
    return seed || 1;
  }

  /* 从非空数组等概率抽取一项；空数组或非法输入返回 null。 */
  function pick(list, rng) {
    const len = safeLength(list);
    if (len <= 0) return null;
    const r = typeof rng === 'function' ? rng : Math.random;
    const idx = Math.floor(clampUnit(r()) * len);
    return list[idx >= len ? len - 1 : idx];
  }

  /* 生成闭区间 [min, max] 内的确定性整数；非有限或倒置边界安全归一化，绝不返回 NaN。 */
  function randInt(min, max, rng) {
    const hasMin = typeof min === 'number' && Number.isFinite(min);
    const hasMax = typeof max === 'number' && Number.isFinite(max);
    if (!hasMin && !hasMax) return 0;
    if (!hasMin) return Math.trunc(max) || 0;
    if (!hasMax) return Math.trunc(min) || 0;
    const lowRaw = min <= max ? min : max;
    const highRaw = min <= max ? max : min;
    const lo = Math.ceil(lowRaw);
    const hi = Math.floor(highRaw);
    if (lo > hi) return Math.floor(lowRaw) || 0;
    if (lo === hi) return lo || 0;
    const r = typeof rng === 'function' ? rng : Math.random;
    const u = clampUnit(r());
    const span = hi - lo + 1;
    let out;
    if (Number.isFinite(span) && span <= Number.MAX_SAFE_INTEGER) {
      out = lo + Math.floor(u * span);
    } else {
      out = Math.floor(lo + u * (hi - lo));
    }
    if (out < lo) out = lo;
    else if (out > hi) out = hi;
    return out || 0;
  }

  /* 按权重数组抽取合法索引（忽略非有限与 <= 0 权重）；无有效权重时返回 -1。 */
  function pickWeightedIndex(weights, rng) {
    const len = safeLength(weights);
    if (len <= 0) return -1;
    let total = 0;
    let lastValid = -1;
    for (let i = 0; i < len; i++) {
      const w = weights[i];
      if (typeof w === 'number' && w > 0 && Number.isFinite(w)) {
        total += w;
        lastValid = i;
      }
    }
    if (!(total > 0) || !Number.isFinite(total)) return -1;
    const r = typeof rng === 'function' ? rng : Math.random;
    let v = clampUnit(r()) * total;
    for (let i = 0; i < len; i++) {
      const w = weights[i];
      if (typeof w === 'number' && w > 0 && Number.isFinite(w)) {
        v -= w;
        if (v < 0) return i;
      }
    }
    return lastValid;
  }

  /* 按权重从候选列表抽取一项；weights 缺省时退化为等概率 pick，空列表或无有效权重返回 null。 */
  function pickWeighted(list, weights, rng) {
    const len = safeLength(list);
    if (len <= 0) return null;
    if (weights == null) return pick(list, rng);
    const wLen = safeLength(weights);
    const n = len < wLen ? len : wLen;
    if (n <= 0) return null;
    let total = 0;
    let lastValid = -1;
    for (let i = 0; i < n; i++) {
      const w = weights[i];
      if (typeof w === 'number' && w > 0 && Number.isFinite(w)) {
        total += w;
        lastValid = i;
      }
    }
    if (!(total > 0) || !Number.isFinite(total)) return null;
    const r = typeof rng === 'function' ? rng : Math.random;
    let v = clampUnit(r()) * total;
    for (let i = 0; i < n; i++) {
      const w = weights[i];
      if (typeof w === 'number' && w > 0 && Number.isFinite(w)) {
        v -= w;
        if (v < 0) return list[i];
      }
    }
    return list[lastValid];
  }

  return {
    rngFrom,
    mulberry32: rngFrom,
    normalizeSeed,
    hash,
    hashKey,
    pick,
    randInt,
    pickWeightedIndex,
    pickWeighted,
  };
});
