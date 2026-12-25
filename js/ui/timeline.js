/* 极简时间轴与多段揭晓编排：按毫秒分桶编排若干段落，支持命名阶段、中途跳过或取消。
   用法：const tl = MysticaTimeline.create(); tl.at(0, fn).at(600, fn); tl.run(); tl.skip();
   纯计时器核心不依赖 DOM，可在 node 里测；浏览器下自动增强翻牌节奏、稀有度光晕与无障碍语义。 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaTimeline = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  let activeDefault = null;

  const cjsMotion = (typeof module === 'object' && module.exports && typeof require === 'function')
    ? require('./motion.js')
    : null;

  function getMotion() {
    if (root && root.MysticaMotion && typeof root.MysticaMotion.prefersReducedMotion === 'function') {
      return root.MysticaMotion;
    }
    if (typeof window !== 'undefined' && window.MysticaMotion
      && typeof window.MysticaMotion.prefersReducedMotion === 'function') {
      return window.MysticaMotion;
    }
    return cjsMotion;
  }

  function normalizeDelay(ms) {
    const n = Number(ms);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function detectFastMode(opts) {
    if (typeof opts.reducedMotion === 'boolean') return opts.reducedMotion;
    if (typeof opts.lowPower === 'boolean') return opts.lowPower;
    if (opts.respectReducedMotion === false) return false;
    const motion = getMotion();
    if (motion && motion.prefersReducedMotion()) return true;
    if (typeof window === 'undefined') return false;
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    const lowPower = !!(nav && ((nav.deviceMemory && nav.deviceMemory < 4)
      || (nav.hardwareConcurrency && nav.hardwareConcurrency <= 2)));
    return lowPower;
  }

  function getEl(id) {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return null;
    return document.getElementById(id);
  }

  function setAttrIfMissing(el, name, value) {
    if (!el || typeof el.setAttribute !== 'function') return;
    if (typeof el.getAttribute === 'function' && el.getAttribute(name)) return;
    el.setAttribute(name, value);
  }

  function removeAttr(el, name) {
    if (el && typeof el.removeAttribute === 'function') el.removeAttribute(name);
  }

  function setStageAttr(wrap, stageName) {
    if (!wrap) return;
    if (stageName) {
      if (wrap.dataset) wrap.dataset.stage = stageName;
      else if (typeof wrap.setAttribute === 'function') wrap.setAttribute('data-stage', stageName);
    } else {
      if (wrap.dataset && 'stage' in wrap.dataset) delete wrap.dataset.stage;
      removeAttr(wrap, 'data-stage');
    }
  }

  /* 浏览器端揭晓与翻牌样式已收拢至 css/style.css，不再运行时注入 <style> */
  function ensureCeremonyStyle() {}

  function prepareCeremonyDom(fastMode) {
    const wrap = getEl('flipWrap');
    if (wrap) {
      setStageAttr(wrap, null);
      if (wrap.classList) {
        wrap.classList.remove('is-revealed');
        if (!fastMode) wrap.classList.add('is-poised');
        else wrap.classList.remove('is-poised');
      }
      if (!fastMode && typeof wrap.setAttribute === 'function') {
        wrap.setAttribute('aria-busy', 'true');
      } else {
        removeAttr(wrap, 'aria-busy');
      }
    }
    const skipBtn = getEl('skipCeremony');
    if (skipBtn) {
      setAttrIfMissing(skipBtn, 'aria-label', '跳过演出');
      setAttrIfMissing(skipBtn, 'aria-keyshortcuts', 'Escape');
    }
    return wrap;
  }

  function syncRevealedClass(wrap) {
    if (!wrap || !wrap.classList) return;
    wrap.classList.remove('is-poised');
    removeAttr(wrap, 'aria-busy');
    if (wrap.classList.contains('is-front')) {
      wrap.classList.add('is-revealed');
    }
  }

  function cleanupCeremonyDom(opts) {
    const resetReveal = !!(opts && opts.resetReveal);
    const cutin = getEl('cutin');
    if (cutin) {
      cutin.hidden = true;
      if (cutin.classList) cutin.classList.remove('show');
      setAttrIfMissing(cutin, 'aria-hidden', 'true');
    }
    const skipBtn = getEl('skipCeremony');
    if (skipBtn) skipBtn.hidden = true;
    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      document.body.classList.remove('shake-ur');
    }
    const wrap = getEl('flipWrap');
    if (wrap) {
      setStageAttr(wrap, null);
      removeAttr(wrap, 'aria-busy');
      if (wrap.classList) {
        wrap.classList.remove('is-poised');
        if (resetReveal) wrap.classList.remove('is-revealed');
      }
    }
  }

  function create(opts = {}) {
    const setT = opts.setTimeout || ((fn, ms) => setTimeout(fn, ms));
    const clearT = opts.clearTimeout || (id => clearTimeout(id));
    const reqRAF = opts.requestAnimationFrame
      || (typeof requestAnimationFrame === 'function' ? (fn => requestAnimationFrame(fn)) : (fn => setT(fn, 0)));
    const cancelRAF = opts.cancelAnimationFrame
      || (typeof cancelAnimationFrame === 'function' ? (id => cancelAnimationFrame(id)) : (id => clearT(id)));
    const exclusive = !opts.concurrent && !opts.setTimeout;
    const fastMode = detectFastMode(opts);

    const steps = [];
    const timers = new Set();
    const rafs = new Set();
    let lastAddedMs = -1;
    let alreadySorted = true;
    let scheduleDirty = true;
    let cachedSchedule = null;
    let currentStage = null;
    let skipped = false;
    let canceled = false;
    let running = false;
    let finished = false;
    let onDone = null;

    /* 记忆化按毫秒分桶：单调追加走 O(n) 快路径，同毫秒回调合并到同一计时器减少开销 */
    function compileSchedule() {
      if (!scheduleDirty && cachedSchedule) return cachedSchedule;
      const ordered = alreadySorted
        ? steps
        : steps.slice().sort((a, b) => (a.ms - b.ms) || (a.order - b.order));
      const buckets = [];
      const rafSteps = [];
      let prevBucket = null;
      let maxMs = 0;

      for (let i = 0; i < ordered.length; i++) {
        const s = ordered[i];
        if (s.useRaf) {
          rafSteps.push(s);
          continue;
        }
        if (s.ms > maxMs) maxMs = s.ms;
        if (prevBucket && prevBucket.ms === s.ms) {
          prevBucket.items.push(s);
        } else {
          prevBucket = { ms: s.ms, items: [s] };
          buckets.push(prevBucket);
        }
      }

      cachedSchedule = { ordered, buckets, rafSteps, maxMs };
      scheduleDirty = false;
      return cachedSchedule;
    }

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
        try { fn(ts); } catch (e) { /* 单段失败不影响后续 */ }
      });
      rafs.add(id);
      return id;
    }

    /* 浏览器端卡面揭晓增强：观察翻牌态以追加 is-revealed 光晕类（音效由 js/app/sfx.js 统一驱动） */
    function enhanceStepAfterRun(wrap, hadFrontBefore) {
      if (!wrap) return;
      const nowFront = !!(wrap.classList && wrap.classList.contains('is-front'));
      if (!hadFrontBefore && nowFront) {
        wrap.classList.remove('is-poised');
        removeAttr(wrap, 'aria-busy');
        if (!fastMode) {
          scheduleTimer(() => {
            if (skipped || canceled) return;
            if (wrap && wrap.classList) wrap.classList.add('is-revealed');
          }, 180);
        } else {
          wrap.classList.add('is-revealed');
        }
      }
    }

    function runStepItem(s, isBrowserCeremony, wrap) {
      if (s.name) {
        currentStage = s.name;
        if (isBrowserCeremony && wrap) setStageAttr(wrap, s.name);
      }
      const hadFront = !!(wrap && wrap.classList && wrap.classList.contains('is-front'));
      try { s.fn(); } catch (e) { /* 单段失败不影响后续 */ }
      if (isBrowserCeremony) {
        if (fastMode) cleanupCeremonyDom();
        enhanceStepAfterRun(wrap, hadFront);
      }
    }

    function pushStep(ms, fn, useRaf, name) {
      if (typeof fn !== 'function') return api;
      if (running || finished || skipped || canceled) return api;
      const delay = normalizeDelay(ms);
      if (delay < lastAddedMs) alreadySorted = false;
      else lastAddedMs = delay;
      const stageName = typeof name === 'string' && name.trim() ? name.trim() : null;
      steps.push({ ms: delay, fn, useRaf, name: stageName, order: steps.length });
      scheduleDirty = true;
      return api;
    }

    const api = {
      /* 在 ms 毫秒后执行 fn；返回自身以便链式编排 */
      at(ms, fn) {
        return pushStep(ms, fn, false, null);
      },
      /* 命名阶段：记录阶段名并在浏览器仪式态同步 data-stage */
      stage(name, ms, fn) {
        return pushStep(ms, fn, false, name);
      },
      /* 排入下一动画帧执行，可随 skip/cancel 一并取消 */
      raf(fn) {
        if (typeof fn !== 'function') return api;
        if (finished || skipped || canceled) return api;
        if (running) {
          scheduleRaf(fn);
        } else {
          pushStep(0, fn, true, null);
        }
        return api;
      },
      onEnd(fn) { onDone = typeof fn === 'function' ? fn : null; return api; },
      run() {
        if (running || finished || skipped || canceled) return api;
        if (exclusive && activeDefault && activeDefault !== api) {
          activeDefault.cancel();
        }
        running = true;
        if (exclusive) activeDefault = api;

        const isBrowserCeremony = !!getEl('flipWrap');
        if (isBrowserCeremony) {
          ensureCeremonyStyle();
          prepareCeremonyDom(fastMode);
        }

        const schedule = compileSchedule();
        const total = fastMode ? 0 : schedule.maxMs;

        if (fastMode) {
          if (schedule.ordered.length > 0) {
            scheduleTimer(() => {
              if (skipped || canceled || finished) return;
              const wrap = isBrowserCeremony ? getEl('flipWrap') : null;
              for (let i = 0; i < schedule.ordered.length; i++) {
                if (skipped || canceled || finished) break;
                runStepItem(schedule.ordered[i], isBrowserCeremony, wrap);
              }
            }, 0);
          }
        } else {
          for (let i = 0; i < schedule.rafSteps.length; i++) {
            const s = schedule.rafSteps[i];
            scheduleRaf(() => {
              if (s.name) currentStage = s.name;
              s.fn();
            });
          }
          for (let i = 0; i < schedule.buckets.length; i++) {
            const bucket = schedule.buckets[i];
            scheduleTimer(() => {
              if (skipped || canceled || finished) return;
              const wrap = isBrowserCeremony ? getEl('flipWrap') : null;
              for (let j = 0; j < bucket.items.length; j++) {
                if (skipped || canceled || finished) break;
                runStepItem(bucket.items[j], isBrowserCeremony, wrap);
              }
            }, bucket.ms);
          }
        }

        scheduleTimer(() => {
          if (skipped || canceled || finished) return;
          finished = true;
          clearAll();
          releaseActive();
          if (isBrowserCeremony) {
            if (fastMode) cleanupCeremonyDom();
            const wrap = getEl('flipWrap');
            setStageAttr(wrap, null);
            syncRevealedClass(wrap);
          }
          if (onDone) onDone();
          if (isBrowserCeremony) syncRevealedClass(getEl('flipWrap'));
        }, total + 1);

        return api;
      },
      /* 跳过：清掉所有未执行的段落与帧回调，直接收尾并补全翻面光晕 */
      skip() {
        if (finished || skipped || canceled) return api;
        skipped = true;
        finished = true;
        clearAll();
        releaseActive();
        cleanupCeremonyDom();
        if (onDone) onDone({ skipped: true });
        syncRevealedClass(getEl('flipWrap'));
        return api;
      },
      /* 取消：清掉所有未执行的段落与帧回调，不触发收尾（用于快速重抽覆盖旧演出） */
      cancel() {
        if (finished || canceled) return api;
        canceled = true;
        finished = true;
        clearAll();
        releaseActive();
        cleanupCeremonyDom({ resetReveal: true });
        return api;
      },
      get isFastMode() { return fastMode; },
      get state() {
        const schedule = compileSchedule();
        return {
          running,
          finished,
          skipped,
          canceled,
          total: steps.length,
          fastMode,
          currentStage,
          bucketCount: schedule.buckets.length,
        };
      },
    };
    return api;
  }

  return { create };
});

