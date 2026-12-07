/* 极简时间轴：按毫秒编排若干段落，可中途跳过。
   用法：const tl = MysticaTimeline.create(); tl.at(0, fn).at(600, fn); tl.run(); tl.skip();
   纯计时器，不碰 DOM，可在 node 里测。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaTimeline = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function create(opts = {}) {
    const setT = opts.setTimeout || ((fn, ms) => setTimeout(fn, ms));
    const clearT = opts.clearTimeout || (id => clearTimeout(id));
    const steps = [];
    let timers = [];
    let skipped = false;
    let running = false;
    let finished = false;
    let onDone = null;

    const api = {
      /* 在 ms 毫秒后执行 fn；返回自身以便链式编排 */
      at(ms, fn) {
        steps.push({ ms, fn });
        steps.sort((a, b) => a.ms - b.ms);
        return api;
      },
      onEnd(fn) { onDone = fn; return api; },
      run() {
        if (running) return api;
        running = true;
        const total = steps.length ? steps[steps.length - 1].ms : 0;
        for (const s of steps) {
          timers.push(setT(() => {
            if (skipped || finished) return;
            try { s.fn(); } catch (e) { /* 单段失败不影响后续 */ }
          }, s.ms));
        }
        timers.push(setT(() => {
          finished = true;
          if (!skipped && onDone) onDone();
        }, total + 1));
        return api;
      },
      /* 跳过：清掉所有未执行的段落，直接收尾 */
      skip() {
        if (finished) return api;
        skipped = true;
        finished = true;
        for (const t of timers) clearT(t);
        timers = [];
        if (onDone) onDone({ skipped: true });
        return api;
      },
      get state() { return { running, finished, skipped, total: steps.length }; },
    };
    return api;
  }

  return { create };
});
