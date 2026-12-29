/* 弱化动效偏好统一检测与时序守卫：同时尊重系统 prefers-reduced-motion 与应用内 reduce-motion 开关，
   提供 MediaQueryList 监听清理、非法时长夹逼与 SSR/Node 安全的动效调度工具。
   支持浏览器 UMD 全局（window.MysticaMotion）与 Node require。 */
((root, factory) => {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaMotion = api;
})(typeof self !== 'undefined' ? self : this, (defaultRoot) => {
  const QUERY = '(prefers-reduced-motion: reduce)';
  const DEFAULT_MAX_MS = 60000;
  const noop = () => {};

  function resolveEnv(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    let r = null;
    try {
      r = o.root !== undefined ? o.root : typeof window !== 'undefined' ? window : defaultRoot;
    } catch {}
    let d = null;
    try {
      d = o.document !== undefined ? o.document : typeof document !== 'undefined' ? document : null;
    } catch {}
    return { o, r, d };
  }

  function resolveMql(o, r) {
    try {
      if (o.mql !== undefined) return o.mql || null;
      const mm = o.matchMedia || r?.matchMedia;
      if (typeof mm === 'function') return mm.call(r, QUERY) || null;
    } catch {}
    return null;
  }

  function prefersReducedMotion(opts) {
    const { o, r, d } = resolveEnv(opts);
    try {
      const mql = resolveMql(o, r);
      if (mql?.matches) return true;
    } catch {}
    try {
      const body = d?.body;
      if (
        body?.classList &&
        typeof body.classList.contains === 'function' &&
        body.classList.contains('reduce-motion')
      ) {
        return true;
      }
      const el = d?.documentElement;
      if (
        el &&
        ((el.classList && typeof el.classList.contains === 'function' && el.classList.contains('reduce-motion')) ||
          (el.dataset && el.dataset.reduceMotion === 'true'))
      ) {
        return true;
      }
    } catch {}
    return false;
  }

  /* 订阅 prefers-reduced-motion 变更：兼容现代 addEventListener 与旧版 addListener，返回幂等清理函数防止泄漏。 */
  function subscribe(listener, opts) {
    if (typeof listener !== 'function') return noop;
    const { o, r, d } = resolveEnv(opts);
    let mql = resolveMql(o, r);
    const readState = () => prefersReducedMotion({ root: r, document: d, mql, matchMedia: o.matchMedia });

    if (o.immediate) {
      try {
        listener(readState(), null);
      } catch {}
    }
    if (!mql || typeof mql !== 'object') return noop;

    let disposed = false;
    let mode = '';
    let handler = (ev) => {
      if (disposed) return;
      try {
        listener(readState(), ev || null);
      } catch {}
    };

    try {
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', handler);
        mode = 'modern';
      } else if (typeof mql.addListener === 'function') {
        mql.addListener(handler);
        mode = 'legacy';
      } else {
        mql = null;
        handler = null;
        return noop;
      }
    } catch {
      mql = null;
      handler = null;
      return noop;
    }

    return function unsubscribe() {
      if (disposed) return;
      disposed = true;
      try {
        if (mql && handler) {
          if (mode === 'modern' && typeof mql.removeEventListener === 'function') {
            mql.removeEventListener('change', handler);
          } else if (mode === 'legacy' && typeof mql.removeListener === 'function') {
            mql.removeListener(handler);
          }
        }
      } catch {}
      mql = null;
      handler = null;
    };
  }

  /* 夹逼时长/延迟：防御 NaN / Infinity / 负数 / 非数字，返回有限非负毫秒数。 */
  function clampTiming(ms, opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const min = typeof o.min === 'number' && Number.isFinite(o.min) && o.min >= 0 ? o.min : 0;
    const max =
      typeof o.max === 'number' && Number.isFinite(o.max) && o.max >= min ? o.max : Math.max(min, DEFAULT_MAX_MS);
    const fallback =
      typeof o.fallback === 'number' && Number.isFinite(o.fallback) ? Math.min(max, Math.max(min, o.fallback)) : min;
    if (typeof ms !== 'number' || !Number.isFinite(ms)) return fallback;
    if (ms < min) return min;
    if (ms > max) return max;
    return ms;
  }

  /* 按弱化动效状态折算时长：弱化模式下短路到 reducedMs（默认 0）。 */
  function resolveDuration(ms, opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    if (prefersReducedMotion(o)) {
      const reducedMs = o.reducedMs !== undefined ? o.reducedMs : 0;
      return clampTiming(reducedMs, { min: o.min, max: o.max, fallback: 0 });
    }
    return clampTiming(ms, o);
  }

  /* 安全调度延时回调：夹逼延迟、弱化动效自动短路、无头/Node 安全、返回幂等取消函数。 */
  function schedule(fn, delayMs, opts) {
    if (typeof fn !== 'function') return noop;
    const o = opts && typeof opts === 'object' ? opts : {};
    const reduced = prefersReducedMotion(o);
    const delay = resolveDuration(delayMs, o);
    if (reduced && o.syncOnReduced) {
      try {
        fn();
      } catch {}
      return noop;
    }
    const setT =
      typeof o.setTimeout === 'function' ? o.setTimeout : typeof setTimeout === 'function' ? setTimeout : null;
    const clearT =
      typeof o.clearTimeout === 'function' ? o.clearTimeout : typeof clearTimeout === 'function' ? clearTimeout : null;
    if (!setT) {
      try {
        fn();
      } catch {}
      return noop;
    }
    let done = false;
    let id = setT(() => {
      if (done) return;
      done = true;
      id = null;
      fn();
    }, delay);
    return function cancel() {
      if (done) return;
      done = true;
      if (clearT && id !== null && id !== undefined) {
        try {
          clearT(id);
        } catch {}
      }
      id = null;
    };
  }

  /* 安全帧调度：无 rAF 时退回定时器，弱化动效下平滑单帧结算，不抛出异常。 */
  function requestFrame(fn, opts) {
    if (typeof fn !== 'function') return noop;
    const { o, r } = resolveEnv(opts);
    const reduced = prefersReducedMotion(o);
    const now = () => {
      try {
        if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') {
          return performance.now();
        }
      } catch {}
      return Date.now();
    };
    if (reduced && o.syncOnReduced) {
      try {
        fn(now());
      } catch {}
      return noop;
    }
    if (!reduced) {
      const raf =
        typeof o.requestAnimationFrame === 'function'
          ? o.requestAnimationFrame
          : r && typeof r.requestAnimationFrame === 'function'
            ? r.requestAnimationFrame.bind(r)
            : null;
      const caf =
        typeof o.cancelAnimationFrame === 'function'
          ? o.cancelAnimationFrame
          : r && typeof r.cancelAnimationFrame === 'function'
            ? r.cancelAnimationFrame.bind(r)
            : null;
      if (raf) {
        let done = false;
        let id = raf((ts) => {
          if (done) return;
          done = true;
          id = null;
          fn(typeof ts === 'number' && Number.isFinite(ts) ? ts : now());
        });
        return function cancel() {
          if (done) return;
          done = true;
          if (caf && id !== null && id !== undefined) {
            try {
              caf(id);
            } catch {}
          }
          id = null;
        };
      }
    }
    return schedule(
      () => {
        fn(now());
      },
      reduced ? 0 : 16,
      o
    );
  }

  return {
    QUERY,
    prefersReducedMotion,
    subscribe,
    clampTiming,
    resolveDuration,
    schedule,
    requestFrame,
  };
});
