/* 极简时间轴：按毫秒编排若干段落，可中途跳过。
   用法：const tl = MysticaTimeline.create(); tl.at(0, fn).at(600, fn); tl.run(); tl.skip();
   纯计时器，不碰 DOM，可在 node 里测。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaTimeline = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  let activeDefault = null;

  function detectFastMode(opts) {
    if (typeof opts.reducedMotion === 'boolean') return opts.reducedMotion;
    if (typeof opts.lowPower === 'boolean') return opts.lowPower;
    if (opts.respectReducedMotion === false) return false;
    if (typeof window === 'undefined') return false;
    const reduced = !!(
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    const lowPower = !!(
      nav &&
      ((nav.deviceMemory && nav.deviceMemory < 4) ||
        (nav.hardwareConcurrency && nav.hardwareConcurrency <= 2))
    );
    return reduced || lowPower;
  }

  function create(opts = {}) {
    const setT = opts.setTimeout || ((fn, ms) => setTimeout(fn, ms));
    const clearT = opts.clearTimeout || (id => clearTimeout(id));
    const reqRAF =
      opts.requestAnimationFrame ||
      (typeof requestAnimationFrame === 'function'
        ? fn => requestAnimationFrame(fn)
        : fn => setT(fn, 0));
    const cancelRAF =
      opts.cancelAnimationFrame ||
      (typeof cancelAnimationFrame === 'function'
        ? id => cancelAnimationFrame(id)
        : id => clearT(id));
    const exclusive = !opts.concurrent && !opts.setTimeout;
    const fastMode = detectFastMode(opts);

    const steps = [];
    const timers = new Set();
    const rafs = new Set();
    let skipped = false;
    let canceled = false;
    let running = false;
    let finished = false;
    let onDone = null;

    function clearAll() {
      for (const id of timers) clearT(id);
      timers.clear();
      for (const id of rafs) cancelRAF(id);
      rafs.clear();
    }

    function releaseActive() {
      if (exclusive && activeDefault === api) activeDefault = null;
    }

    function scheduleTimer(fn, ms) {
      let id;
      id = setT(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
      return id;
    }

    function scheduleRaf(fn) {
      let id;
      id = reqRAF(ts => {
        rafs.delete(id);
        if (skipped || canceled || finished) return;
        try {
          fn(ts);
        } catch (e) {
          /* 单段失败不影响后续 */
        }
      });
      rafs.add(id);
      return id;
    }

    const api = {
      /* 在 ms 毫秒后执行 fn；返回自身以便链式编排 */
      at(ms, fn) {
        if (typeof fn !== 'function') return api;
        const delay = Math.max(0, Number(ms) || 0);
        steps.push({ ms: delay, fn, useRaf: false });
        return api;
      },
      /* 排入下一动画帧执行，可随 skip/cancel 一并取消 */
      raf(fn) {
        if (typeof fn !== 'function') return api;
        if (finished || skipped || canceled) return api;
        if (running) {
          scheduleRaf(fn);
        } else {
          steps.push({ ms: 0, fn, useRaf: true });
        }
        return api;
      },
      onEnd(fn) {
        onDone = typeof fn === 'function' ? fn : null;
        return api;
      },
      run() {
        if (running || finished || skipped || canceled) return api;
        if (exclusive && activeDefault && activeDefault !== api) {
          activeDefault.cancel();
        }
        running = true;
        if (exclusive) activeDefault = api;

        steps.sort((a, b) => a.ms - b.ms);
        const total = fastMode ? 0 : steps.length ? steps[steps.length - 1].ms : 0;

        for (const s of steps) {
          const delay = fastMode ? 0 : s.ms;
          if (s.useRaf && !fastMode) {
            scheduleRaf(() => s.fn());
          } else {
            scheduleTimer(() => {
              if (skipped || canceled || finished) return;
              try {
                s.fn();
              } catch (e) {
                /* 单段失败不影响后续 */
              }
            }, delay);
          }
        }

        scheduleTimer(() => {
          if (skipped || canceled || finished) return;
          finished = true;
          clearAll();
          releaseActive();
          if (onDone) onDone();
        }, total + 1);

        return api;
      },
      /* 跳过：清掉所有未执行的段落与帧回调，直接收尾 */
      skip() {
        if (finished || skipped || canceled) return api;
        skipped = true;
        finished = true;
        clearAll();
        releaseActive();
        if (onDone) onDone({ skipped: true });
        return api;
      },
      /* 取消：清掉所有未执行的段落与帧回调，不触发收尾（用于快速重抽覆盖旧演出） */
      cancel() {
        if (finished || canceled) return api;
        canceled = true;
        finished = true;
        clearAll();
        releaseActive();
        return api;
      },
      get state() {
        return { running, finished, skipped, canceled, total: steps.length };
      },
    };
    return api;
  }

  return { create };
});
