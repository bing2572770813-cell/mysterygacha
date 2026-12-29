/* 弱化动效偏好统一检测：同时尊重系统 prefers-reduced-motion 与应用内 reduce-motion 开关。
   支持浏览器 UMD 全局（window.MysticaMotion）与 Node require。 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaMotion = api;
})(typeof self !== 'undefined' ? self : this, function (defaultRoot) {
  'use strict';

  const QUERY = '(prefers-reduced-motion: reduce)';

  function resolveEnv(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    let r = null;
    try {
      r = o.root !== undefined ? o.root : (typeof window !== 'undefined' ? window : defaultRoot);
    } catch {}
    let d = null;
    try {
      d = o.document !== undefined ? o.document : (typeof document !== 'undefined' ? document : null);
    } catch {}
    return { o, r, d };
  }

  function resolveMql(o, r) {
    try {
      if (o.mql !== undefined) return o.mql || null;
      const mm = o.matchMedia || (r && r.matchMedia);
      if (typeof mm === 'function') return mm.call(r, QUERY) || null;
    } catch {}
    return null;
  }

  function prefersReducedMotion(opts) {
    const { o, r, d } = resolveEnv(opts);
    try {
      const mql = resolveMql(o, r);
      if (mql && mql.matches) return true;
    } catch {}
    try {
      const body = d && d.body;
      if (body && body.classList && typeof body.classList.contains === 'function'
        && body.classList.contains('reduce-motion')) {
        return true;
      }
      const el = d && d.documentElement;
      if (el && ((el.classList && typeof el.classList.contains === 'function' && el.classList.contains('reduce-motion'))
        || (el.dataset && el.dataset.reduceMotion === 'true'))) {
        return true;
      }
    } catch {}
    return false;
  }

  return {
    QUERY,
    prefersReducedMotion,
  };
});
