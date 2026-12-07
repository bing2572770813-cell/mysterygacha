/* 兑换码：把卡在卡池中的序号编码成 8 位码（4 位序号 + 4 位校验），无需服务端。
   校验位不匹配即拒绝，随手乱打的码会被挡掉。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaCodes = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const A = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // 32 位字母表，去掉 I L O U
  const SALT = 0x9e3779b9;

  function enc(n, len) {
    let s = '';
    for (let i = 0; i < len; i++) { s = A[n % 32] + s; n = Math.floor(n / 32); }
    return s;
  }
  function chk(n) {
    let x = (n ^ SALT) >>> 0;
    x = Math.imul(x ^ (x >>> 15), 0x85ebca6b) >>> 0;
    return enc(x % 1048576, 4);   // 4 位校验，凑满 8 位码
  }
  /* index 从 0 开始；码形如 ABCD-EFGH */
  function make(index) {
    const body = enc(index, 4) + chk(index);
    return body.slice(0, 4) + '-' + body.slice(4, 8);
  }
  function decode(code) {
    const c = String(code || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
    if (c.length !== 8) return null;
    const body = c.slice(0, 4);
    let idx = 0;
    for (const ch of body) {
      const v = A.indexOf(ch);
      if (v < 0) return null;
      idx = idx * 32 + v;
    }
    return c.slice(4) === chk(idx) ? idx : null;
  }
  return { make, decode };
});
