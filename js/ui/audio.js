/* 纯 WebAudio 合成音效引擎：零外部音频资源，首次用户手势懒解锁 AudioContext，
   完整遵守静音偏好与弱化动效（prefers-reduced-motion / body.reduce-motion）。 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaAudio = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  const TIERS = ['N', 'R', 'SR', 'SSR', 'UR'];
  const STORE_KEY = 'mystica-save-1';

  let ac = null;
  let master = null;
  let noiseBuf = null;
  let explicitMuted = null; // null = 跟随应用设置；boolean = 手动覆盖
  let gestureBound = false;
  let unlocked = false;

  function getAudioCtor() {
    return (root && (root.AudioContext || root.webkitAudioContext)) || null;
  }

  function isReducedSensory() {
    try {
      if (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches)
        return true;
    } catch {}
    try {
      if (
        typeof document !== 'undefined' &&
        document.body &&
        document.body.classList &&
        document.body.classList.contains('reduce-motion')
      ) {
        return true;
      }
    } catch {}
    return false;
  }

  function isMuted() {
    if (typeof explicitMuted === 'boolean') return explicitMuted;
    try {
      if (typeof document !== 'undefined') {
        const btn = document.getElementById('soundToggle');
        if (btn && typeof btn.getAttribute === 'function') {
          const pressed = btn.getAttribute('aria-pressed');
          if (pressed === 'false') return true;
          if (pressed === 'true') return false;
        }
      }
    } catch {}
    try {
      if (root.localStorage && typeof root.localStorage.getItem === 'function') {
        const raw = root.localStorage.getItem(STORE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed.sound === 'boolean') return !parsed.sound;
        }
      }
    } catch {}
    return false;
  }

  function syncMasterGain() {
    if (!ac || !master || !master.gain) return;
    const target = isMuted() ? 0.0001 : isReducedSensory() ? 0.5 : 0.85;
    try {
      const now = ac.currentTime || 0;
      if (typeof master.gain.cancelScheduledValues === 'function')
        master.gain.cancelScheduledValues(now);
      if (typeof master.gain.linearRampToValueAtTime === 'function') {
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value || target), now);
        master.gain.linearRampToValueAtTime(target, now + 0.012);
      } else {
        master.gain.value = target;
      }
    } catch {
      try {
        master.gain.value = target;
      } catch {}
    }
  }

  function ensureContext() {
    if (ac) return ac;
    const Ctor = getAudioCtor();
    if (!Ctor) return null;
    try {
      ac = new Ctor();
      master = ac.createGain();
      master.gain.value = isMuted() ? 0.0001 : isReducedSensory() ? 0.5 : 0.85;
      if (typeof ac.createDynamicsCompressor === 'function') {
        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 6;
        comp.attack.value = 0.004;
        comp.release.value = 0.14;
        master.connect(comp);
        comp.connect(ac.destination);
      } else {
        master.connect(ac.destination);
      }
    } catch {
      ac = null;
      master = null;
    }
    return ac;
  }

  function getNoiseBuffer(ctx) {
    if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf;
    const len = Math.max(1, Math.floor((ctx.sampleRate || 44100) * 0.6));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate || 44100);
    const data = buf.getChannelData(0);
    // 轻量粉红/白混合噪声，避免刺耳高频毛刺
    let b0 = 0,
      b1 = 0,
      b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.6));
    }
    noiseBuf = buf;
    return buf;
  }

  function unlock() {
    const ctx = ensureContext();
    if (!ctx) return false;
    try {
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
      unlocked = true;
      return true;
    } catch {
      return false;
    }
  }

  function bindFirstGesture() {
    if (
      gestureBound ||
      typeof document === 'undefined' ||
      typeof document.addEventListener !== 'function'
    )
      return;
    gestureBound = true;
    const events = ['pointerdown', 'keydown', 'touchstart', 'click'];
    const onGesture = () => {
      unlock();
      for (const ev of events) {
        try {
          document.removeEventListener(ev, onGesture, true);
        } catch {}
      }
    };
    for (const ev of events) {
      try {
        document.addEventListener(ev, onGesture, { capture: true, passive: true });
      } catch {}
    }
    // 实时响应静音开关与弱化动效切换：毫秒级平滑收音，无爆音
    try {
      if (typeof MutationObserver === 'function') {
        const btn =
          typeof document.getElementById === 'function'
            ? document.getElementById('soundToggle')
            : null;
        if (btn) {
          new MutationObserver(syncMasterGain).observe(btn, {
            attributes: true,
            attributeFilter: ['aria-pressed'],
          });
        }
        if (document.body) {
          new MutationObserver(syncMasterGain).observe(document.body, {
            attributes: true,
            attributeFilter: ['class'],
          });
        }
      }
      const mql = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;
      if (mql) {
        if (typeof mql.addEventListener === 'function')
          mql.addEventListener('change', syncMasterGain);
        else if (typeof mql.addListener === 'function') mql.addListener(syncMasterGain);
      }
    } catch {}
  }

  function readyContext() {
    if (isMuted()) {
      syncMasterGain();
      return null;
    }
    const ctx = ensureContext();
    if (!ctx || !master) return null;
    syncMasterGain();
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {}
    }
    return ctx;
  }

  function scaleGain(g) {
    return isReducedSensory() ? g * 0.52 : g;
  }

  function scaleDur(d) {
    return isReducedSensory() ? Math.max(0.05, d * 0.72) : d;
  }

  /* 单音合成器：带柔滑起音（去咔嗒声）与指数衰减 */
  function synthTone(ctx, opts) {
    const now = ctx.currentTime + (opts.delay || 0);
    const dur = scaleDur(opts.dur || 0.18);
    const peak = Math.max(0.0002, scaleGain(opts.gain || 0.04));
    const attack = Math.min(opts.attack || 0.008, dur * 0.35);

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(opts.freq, now);
    if (opts.detune && osc.detune) osc.detune.setValueAtTime(opts.detune, now);
    if (opts.slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), now + dur);
    }

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    if (opts.filterFreq && typeof ctx.createBiquadFilter === 'function') {
      const flt = ctx.createBiquadFilter();
      flt.type = opts.filterType || 'lowpass';
      flt.frequency.setValueAtTime(opts.filterFreq, now);
      if (opts.filterTo)
        flt.frequency.exponentialRampToValueAtTime(Math.max(80, opts.filterTo), now + dur);
      osc.connect(flt);
      flt.connect(env);
    } else {
      osc.connect(env);
    }

    env.connect(master);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  /* 噪声拟音（撕糖纸 / 翻牌风声） */
  function synthNoise(ctx, opts) {
    if (typeof ctx.createBufferSource !== 'function' || typeof ctx.createBuffer !== 'function')
      return;
    const now = ctx.currentTime + (opts.delay || 0);
    const dur = scaleDur(opts.dur || 0.14);
    const peak = Math.max(0.0002, scaleGain(opts.gain || 0.04));
    const attack = Math.min(opts.attack || 0.01, dur * 0.4);

    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    if (typeof ctx.createBiquadFilter === 'function') {
      const flt = ctx.createBiquadFilter();
      flt.type = opts.filterType || 'bandpass';
      flt.frequency.setValueAtTime(opts.freq || 1800, now);
      if (opts.freqTo)
        flt.frequency.exponentialRampToValueAtTime(Math.max(120, opts.freqTo), now + dur);
      if (flt.Q) flt.Q.setValueAtTime(opts.q || 1.6, now);
      src.connect(flt);
      flt.connect(env);
    } else {
      src.connect(env);
    }

    env.connect(master);
    src.start(now, Math.random() * 0.15, dur + 0.02);
  }

  /* 1. 按压卡包蓄力：轻微箔纸张力声 */
  function packTension() {
    const ctx = readyContext();
    if (!ctx) return false;
    try {
      const gentle = isReducedSensory();
      synthTone(ctx, {
        freq: 290,
        slideTo: 360,
        dur: 0.075,
        type: 'triangle',
        gain: 0.022,
        attack: 0.012,
      });
      if (!gentle) {
        synthNoise(ctx, {
          freq: 2400,
          freqTo: 3600,
          q: 2.8,
          dur: 0.06,
          gain: 0.018,
          attack: 0.008,
        });
      }
      return true;
    } catch {
      return false;
    }
  }

  /* 2. 撕开卡包拟音：箔纸撕裂（高频扫频噪声）+ 封口弹开（瞬态微弹）+ 柔和气声尾韵 */
  function packTear() {
    const ctx = readyContext();
    if (!ctx) return false;
    try {
      const gentle = isReducedSensory();
      // 箔纸撕裂主声
      synthNoise(ctx, {
        freq: gentle ? 1100 : 1600,
        freqTo: gentle ? 1800 : 4600,
        q: gentle ? 1.2 : 2.1,
        dur: 0.22,
        gain: gentle ? 0.022 : 0.055,
        attack: 0.012,
      });
      // 封口绷断脆响（约 90ms 处）
      if (!gentle) {
        synthNoise(ctx, {
          delay: 0.085,
          filterType: 'highpass',
          freq: 3200,
          q: 0.9,
          dur: 0.065,
          gain: 0.042,
          attack: 0.003,
        });
      }
      // 轻巧星辉上扬泛音
      synthTone(ctx, {
        delay: 0.1,
        freq: 520,
        slideTo: 880,
        dur: 0.16,
        type: 'sine',
        gain: 0.026,
        attack: 0.01,
      });
      return true;
    } catch {
      return false;
    }
  }

  /* 3. 翻牌瞬态：纸面拂风 + 清脆落牌 */
  function cardFlip() {
    const ctx = readyContext();
    if (!ctx) return false;
    try {
      const gentle = isReducedSensory();
      synthNoise(ctx, {
        freq: gentle ? 700 : 950,
        freqTo: gentle ? 1300 : 2600,
        q: 1.5,
        dur: 0.11,
        gain: gentle ? 0.016 : 0.034,
        attack: 0.008,
      });
      synthTone(ctx, {
        delay: 0.035,
        freq: 420,
        slideTo: 640,
        dur: 0.09,
        type: 'triangle',
        gain: 0.024,
        attack: 0.004,
      });
      return true;
    } catch {
      return false;
    }
  }

  /* 4. 稀有度分档和弦（与主音基频 E4/G4/B4/D5/F5 和谐对齐） */
  function reveal(tier) {
    const ctx = readyContext();
    if (!ctx) return false;
    try {
      const idx = Math.max(0, TIERS.indexOf(String(tier || 'N').toUpperCase()));
      const gentle = isReducedSensory();
      // 各档位和弦配方：[频率(Hz), 延迟(s), 时长(s), 波形, 增益]
      const VOICINGS = [
        // N: 温和单音共鸣（E4 + 柔和八度泛音）
        [
          [329.63, 0.0, 0.24, 'sine', 0.034],
          [659.25, 0.02, 0.18, 'triangle', 0.012],
        ],
        // R: 清亮纯五度（G4 → D5 → G5）
        [
          [392.0, 0.0, 0.28, 'sine', 0.036],
          [587.33, 0.06, 0.3, 'triangle', 0.026],
          [783.99, 0.12, 0.26, 'sine', 0.018],
        ],
        // SR: 紫晶三和弦（B4 → D#5 → F#5 → B5）
        [
          [493.88, 0.0, 0.34, 'sine', 0.036],
          [622.25, 0.055, 0.34, 'triangle', 0.028],
          [739.99, 0.11, 0.38, 'sine', 0.026],
          [987.77, 0.17, 0.42, 'sine', 0.018],
        ],
        // SSR: 鎏金大九和弦琶音（D5 → F#5 → A5 → C#6 → E6）
        [
          [587.33, 0.0, 0.48, 'sine', 0.038],
          [739.99, 0.055, 0.48, 'triangle', 0.03],
          [880.0, 0.11, 0.52, 'sine', 0.032],
          [1108.73, 0.165, 0.56, 'sine', 0.024],
          [1318.51, 0.22, 0.62, 'triangle', 0.02],
        ],
        // UR: 棱光利底亚星辉级联（F5 → A5 → C6 → E6 → G6 → C7）
        [
          [698.46, 0.0, 0.6, 'sine', 0.04],
          [880.0, 0.05, 0.6, 'triangle', 0.032],
          [1046.5, 0.1, 0.65, 'sine', 0.034],
          [1318.51, 0.155, 0.7, 'sine', 0.028],
          [1567.98, 0.21, 0.74, 'triangle', 0.022],
          [2093.0, 0.27, 0.8, 'sine', 0.016],
        ],
      ];

      const notes = VOICINGS[idx] || VOICINGS[0];
      const maxNotes = gentle ? Math.min(3, notes.length) : notes.length;
      for (let i = 0; i < maxNotes; i++) {
        const [freq, delay, dur, type, gain] = notes[i];
        synthTone(ctx, {
          freq,
          delay: gentle ? delay * 0.6 : delay,
          dur,
          type,
          gain,
          attack: 0.01,
          filterFreq: gentle ? 2400 : 5200,
        });
      }
      // SSR / UR 叠加轻微暖底垫音，突出仪式感
      if (idx >= 3 && !gentle) {
        const rootFreq = idx === 4 ? 349.23 : 293.66;
        synthTone(ctx, {
          freq: rootFreq,
          delay: 0.02,
          dur: 0.75,
          type: 'sine',
          gain: 0.024,
          attack: 0.06,
          filterFreq: 1200,
        });
        synthTone(ctx, {
          freq: rootFreq * 1.5,
          delay: 0.04,
          dur: 0.7,
          type: 'sine',
          gain: 0.016,
          attack: 0.08,
          detune: 5,
          filterFreq: 1600,
        });
      }
      return true;
    } catch {
      return false;
    }
  }

  /* 5. 通用 UI 提示音 */
  function chime(kind = 'coin') {
    const ctx = readyContext();
    if (!ctx) return false;
    try {
      if (kind === 'buy') {
        synthTone(ctx, { freq: 659.25, dur: 0.1, type: 'triangle', gain: 0.032 });
        synthTone(ctx, { delay: 0.065, freq: 880.0, dur: 0.14, type: 'sine', gain: 0.03 });
      } else if (kind === 'trophy') {
        synthTone(ctx, { freq: 523.25, dur: 0.14, type: 'sine', gain: 0.036 });
        synthTone(ctx, { delay: 0.08, freq: 783.99, dur: 0.22, type: 'sine', gain: 0.034 });
      } else if (kind === 'complete') {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          synthTone(ctx, { delay: i * 0.085, freq: f, dur: 0.22, type: 'sine', gain: 0.03 });
        });
      } else if (kind === 'click') {
        synthTone(ctx, {
          freq: 720,
          slideTo: 540,
          dur: 0.045,
          type: 'sine',
          gain: 0.018,
          attack: 0.003,
        });
      } else {
        synthTone(ctx, { freq: 880, dur: 0.09, type: 'sine', gain: 0.028 });
      }
      return true;
    } catch {
      return false;
    }
  }

  bindFirstGesture();

  return {
    TIERS: TIERS.slice(),
    unlock,
    setMuted(v) {
      explicitMuted = v == null ? null : !!v;
      syncMasterGain();
    },
    isMuted,
    isReducedSensory,
    packTension,
    packTear,
    cardFlip,
    reveal,
    chime,
    getState() {
      return {
        unlocked,
        hasContext: !!ac,
        contextState: ac ? ac.state : 'uninitialized',
        muted: isMuted(),
        reducedSensory: isReducedSensory(),
        externalAssets: 0,
        tiers: TIERS.slice(),
        voicingCounts: { N: 2, R: 3, SR: 4, SSR: 7, UR: 8 },
      };
    },
  };
});
