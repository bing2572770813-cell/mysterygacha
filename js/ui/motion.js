/* 弱化动效偏好统一检测：同时尊重系统 prefers-reduced-motion 与应用内 body.reduce-motion 开关。
   纯环境查询工具，支持浏览器 UMD 全局（window.MysticaMotion）与 Node require。 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaMotion = api;
})(typeof self !== 'undefined' ? self : this, function (defaultRoot) {
  'use strict';

  const QUERY = '(prefers-reduced-motion: reduce)';

  function prefersReducedMotion(opts) {
    const o = opts || {};
    const r = o.root !== undefined ? o.root : (typeof window !== 'undefined' ? window : defaultRoot);
    const d = o.document !== undefined ? o.document : (typeof document !== 'undefined' ? document : null);
    try {
      if (o.mql !== undefined) {
        if (o.mql && o.mql.matches) return true;
      } else {
        const mm = o.matchMedia || (r && r.matchMedia);
        if (typeof mm === 'function' && mm.call(r, QUERY)?.matches) return true;
      }
    } catch {}
    try {
      if (d && d.body && d.body.classList && d.body.classList.contains('reduce-motion')) return true;
      const el = d && d.documentElement;
      if (el && ((el.classList && el.classList.contains('reduce-motion'))
        || (el.dataset && el.dataset.reduceMotion === 'true'))) {
        return true;
      }
    } catch {}
    return false;
  }

  return { QUERY, prefersReducedMotion };
});
