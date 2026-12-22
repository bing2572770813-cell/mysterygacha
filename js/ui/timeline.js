/* 极简时间轴与多段揭晓编排：按毫秒编排若干段落，可中途跳过或取消。
   用法：const tl = MysticaTimeline.create(); tl.at(0, fn).at(600, fn); tl.run(); tl.skip();
   纯计时器核心不依赖 DOM，可在 node 里测；浏览器下自动增强翻牌节奏、稀有度光晕与音效衔接。 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaTimeline = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const AUDIO_GLOBAL = 'MysticaAudio';
  let activeDefault = null;
  let styleInjected = false;

  function getAudio() {
    return root && root[AUDIO_GLOBAL] ? root[AUDIO_GLOBAL] : null;
  }

  function isBodyReduced() {
    return (
      typeof document !== 'undefined' &&
      !!(
        document.body &&
        document.body.classList &&
        document.body.classList.contains('reduce-motion')
      )
    );
  }

  function detectFastMode(opts) {
    if (typeof opts.reducedMotion === 'boolean') return opts.reducedMotion;
    if (typeof opts.lowPower === 'boolean') return opts.lowPower;
    if (opts.respectReducedMotion === false) return false;
    if (isBodyReduced()) return true;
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

  /* 浏览器端注入精致的揭晓与翻牌编排样式（幂等，仅注入一次，遵守 CSP style-src 'unsafe-inline'） */
  function ensureCeremonyStyle() {
    if (styleInjected) return;
    if (
      typeof document === 'undefined' ||
      !document.head ||
      typeof document.createElement !== 'function'
    )
      return;
    if (document.getElementById('mystica-ceremony-style')) {
      styleInjected = true;
      return;
    }
    styleInjected = true;
    const st = document.createElement('style');
    st.id = 'mystica-ceremony-style';
    st.textContent = `
      .overlay.tier-SR::before, .overlay.tier-SSR::before, .overlay.tier-UR::before {
        content: ""; position: fixed; inset: 0; pointer-events: none; z-index: 0;
        opacity: 0; transition: opacity .45s cubic-bezier(.22,1,.36,1);
      }
      .overlay.tier-SR:not([hidden])::before {
        opacity: 1;
        background: radial-gradient(62% 48% at 50% 42%, rgba(125,82,208,.14) 0%, transparent 70%);
      }
      .overlay.tier-SSR:not([hidden])::before {
        opacity: 1;
        background: radial-gradient(68% 52% at 50% 42%, rgba(218,170,68,.24) 0%, rgba(218,170,68,.06) 45%, transparent 72%);
      }
      .overlay.tier-UR:not([hidden])::before {
        opacity: 1;
        background:
          radial-gradient(62% 46% at 44% 38%, rgba(215,84,154,.19) 0%, transparent 65%),
          radial-gradient(62% 46% at 58% 46%, rgba(88,148,236,.16) 0%, transparent 65%),
          radial-gradient(70% 56% at 50% 44%, rgba(232,196,104,.16) 0%, transparent 74%);
      }
      .overlay .result { position: relative; z-index: 1; }
      .flip { perspective: 1300px; }
      .flip-back {
        transform-origin: center center;
        transition: transform .54s cubic-bezier(.22,1,.36,1), opacity .36s ease;
        box-shadow: 0 24px 44px -22px rgba(42,33,24,.38);
      }
      .flip-back.r-N { background: linear-gradient(155deg, #efe9dc, #e6decb); }
      .flip-back.r-R { background: linear-gradient(155deg, #e8eefb, #dce6f8); }
      .flip-back.r-SR { background: linear-gradient(155deg, #f1eafc, #e5daf8); }
      .flip-back.r-SSR { background: linear-gradient(155deg, #fbf3dc, #f4e3b8); }
      .flip-back.r-UR { background: linear-gradient(155deg, #fbf0fc, #efe6fb); }
      .flip.is-poised .flip-back { transform: scale(1.018); }
      .flip.is-front .flip-back { transform: rotateY(178deg) scale(.97); opacity: 0; pointer-events: none; }
      .flip-front {
        transform: rotateY(-22deg) scale(.965);
        opacity: 0;
        transition: transform .56s cubic-bezier(.22,1,.36,1), opacity .34s ease;
      }
      .flip.is-front .flip-front { transform: none; opacity: 1; }
      .flip.is-revealed .card::before { background-position: 0 0; }
      .ten-grid { contain: layout style; }
      .ten-grid .mini { contain: layout style paint; }
      @keyframes mystica-ten-in {
        from { opacity: 0; transform: translate3d(0, 10px, 0) scale(.96); }
        to { opacity: 1; transform: none; }
      }
      .overlay:not([hidden]) .ten-grid .mini {
        animation: mystica-ten-in .22s cubic-bezier(.22,1,.36,1) both;
      }
      .overlay:not([hidden]) .ten-grid .mini:nth-child(2) { animation-delay: 28ms; }
      .overlay:not([hidden]) .ten-grid .mini:nth-child(3) { animation-delay: 56ms; }
      .overlay:not([hidden]) .ten-grid .mini:nth-child(4) { animation-delay: 84ms; }
      .overlay:not([hidden]) .ten-grid .mini:nth-child(5) { animation-delay: 112ms; }
      .overlay:not([hidden]) .ten-grid .mini:nth-child(6) { animation-delay: 140ms; }
      .overlay:not([hidden]) .ten-grid .mini:nth-child(7) { animation-delay: 168ms; }
      .overlay:not([hidden]) .ten-grid .mini:nth-child(8) { animation-delay: 196ms; }
      .overlay:not([hidden]) .ten-grid .mini:nth-child(9) { animation-delay: 224ms; }
      .overlay:not([hidden]) .ten-grid .mini:nth-child(10) { animation-delay: 252ms; }
      @media (prefers-reduced-motion: reduce) {
        .flip-back, .flip-front { transform: none !important; transition: opacity .15s ease !important; }
        .flip.is-poised .flip-back { transform: none !important; }
        .flip.is-front .flip-back { opacity: 0 !important; transform: none !important; }
        .flip.is-front .flip-front { opacity: 1 !important; transform: none !important; }
        .overlay::before { transition: none !important; }
        .overlay:not([hidden]) .ten-grid .mini { animation: none !important; opacity: 1 !important; transform: none !important; }
      }
      body.reduce-motion .flip-back, body.reduce-motion .flip-front { transform: none !important; transition: opacity .15s ease !important; }
      body.reduce-motion .flip.is-poised .flip-back { transform: none !important; }
      body.reduce-motion .flip.is-front .flip-back { opacity: 0 !important; transform: none !important; }
      body.reduce-motion .flip.is-front .flip-front { opacity: 1 !important; transform: none !important; }
      body.reduce-motion .overlay::before { transition: none !important; }
      body.reduce-motion .overlay:not([hidden]) .ten-grid .mini { animation: none !important; opacity: 1 !important; transform: none !important; }
    `;
    document.head.appendChild(st);
  }

  /* 十连结果层观察器：零 rAF 编排纯合成层入场 + 按最高稀有度触发和弦音效 */
  let tenObserverBound = false;
  function bindTenOverlayObserver() {
    if (tenObserverBound) return;
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    const tenOv = document.getElementById('tenOverlay');
    if (!tenOv || typeof MutationObserver !== 'function') return;
    tenObserverBound = true;
    ensureCeremonyStyle();
    const order = ['N', 'R', 'SR', 'SSR', 'UR'];
    let wasHidden = !!tenOv.hidden;
    new MutationObserver(() => {
      const nowHidden = !!tenOv.hidden;
      if (wasHidden && !nowHidden) {
        let best = 0;
        const grid = document.getElementById('tenGrid');
        if (grid && typeof grid.querySelectorAll === 'function') {
          const minis = grid.querySelectorAll('.mini');
          for (let i = 0; i < minis.length; i++) {
            const cls = minis[i].className || '';
            const m = /\br-(N|R|SR|SSR|UR)\b/.exec(cls);
            if (m) {
              const idx = order.indexOf(m[1]);
              if (idx > best) best = idx;
            }
          }
        }
        const audio = getAudio();
        if (audio && typeof audio.reveal === 'function') {
          audio.reveal(order[best]);
        }
      }
      wasHidden = nowHidden;
    }).observe(tenOv, { attributes: true, attributeFilter: ['hidden'] });
  }
  bindTenOverlayObserver();

  function detectOverlayTier() {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function')
      return null;
    const ov = document.getElementById('resultOverlay');
    if (!ov || !ov.className) return null;
    const m = /\btier-(N|R|SR|SSR|UR)\b/.exec(ov.className);
    return m ? m[1] : null;
  }

  function cleanupCeremonyDom() {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    const cutin = document.getElementById('cutin');
    if (cutin) {
      cutin.hidden = true;
      cutin.classList.remove('show');
    }
    const skipBtn = document.getElementById('skipCeremony');
    if (skipBtn) skipBtn.hidden = true;
    if (document.body && document.body.classList) {
      document.body.classList.remove('shake-ur');
    }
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
    let flipSoundPlayed = false;
    let revealSoundPlayed = false;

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

    /* 浏览器端卡面揭晓增强：观察翻牌与音效触发点，避免修改 js/app/pull.js */
    function enhanceStepAfterRun(hadFrontBefore, tier) {
      if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
      const wrap = document.getElementById('flipWrap');
      if (!wrap) return;
      const nowFront = wrap.classList && wrap.classList.contains('is-front');
      if (!hadFrontBefore && nowFront) {
        wrap.classList.remove('is-poised');
        const audio = getAudio();
        if (!flipSoundPlayed && audio && typeof audio.cardFlip === 'function') {
          flipSoundPlayed = true;
          audio.cardFlip();
        }
        if (!fastMode) {
          scheduleTimer(() => {
            if (skipped || canceled) return;
            if (wrap && wrap.classList) wrap.classList.add('is-revealed');
          }, 180);
        } else if (wrap.classList) {
          wrap.classList.add('is-revealed');
        }
        if (tier && !revealSoundPlayed && audio && typeof audio.reveal === 'function') {
          revealSoundPlayed = true;
          const chordDelay = fastMode ? 0 : tier === 'UR' || tier === 'SSR' ? 160 : 120;
          if (chordDelay === 0) audio.reveal(tier);
          else
            scheduleTimer(() => {
              if (!canceled) audio.reveal(tier);
            }, chordDelay);
        }
      }
    }

    const api = {
      /* 在 ms 毫秒后执行 fn；返回自身以便链式编排 */
      at(ms, fn) {
        if (typeof fn !== 'function') return api;
        const delay = Math.max(0, Number(ms) || 0);
        steps.push({ ms: delay, fn, useRaf: false });
        return api;
      },
      /* 命名阶段：语义化别名，与 at(ms, fn) 等价 */
      stage(_name, ms, fn) {
        return api.at(ms, fn);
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

        const isBrowserCeremony =
          typeof document !== 'undefined' &&
          typeof document.getElementById === 'function' &&
          !!document.getElementById('flipWrap');
        const tier = isBrowserCeremony ? detectOverlayTier() : null;
        if (isBrowserCeremony) {
          ensureCeremonyStyle();
          const wrap = document.getElementById('flipWrap');
          if (wrap && wrap.classList && !fastMode) {
            wrap.classList.add('is-poised');
          }
        }

        steps.sort((a, b) => a.ms - b.ms);
        const total = fastMode ? 0 : steps.length ? steps[steps.length - 1].ms : 0;

        for (const s of steps) {
          const delay = fastMode ? 0 : s.ms;
          if (s.useRaf && !fastMode) {
            scheduleRaf(() => s.fn());
          } else {
            scheduleTimer(() => {
              if (skipped || canceled || finished) return;
              const wrap = isBrowserCeremony ? document.getElementById('flipWrap') : null;
              const hadFront = !!(wrap && wrap.classList && wrap.classList.contains('is-front'));
              try {
                s.fn();
              } catch (e) {
                /* 单段失败不影响后续 */
              }
              if (isBrowserCeremony) {
                if (fastMode) cleanupCeremonyDom();
                enhanceStepAfterRun(hadFront, tier);
              }
            }, delay);
          }
        }

        scheduleTimer(() => {
          if (skipped || canceled || finished) return;
          finished = true;
          clearAll();
          releaseActive();
          if (isBrowserCeremony && fastMode) cleanupCeremonyDom();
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
        cleanupCeremonyDom();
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
        cleanupCeremonyDom();
        return api;
      },
      get isFastMode() {
        return fastMode;
      },
      get state() {
        return { running, finished, skipped, canceled, total: steps.length, fastMode };
      },
    };
    return api;
  }

  return { create };
});
