/* 典藏程序化拟音引擎（零外部音频资源，纯 Web Audio API） */
export const AUDIO_STORAGE_KEY = 'mystica-foley-muted';
const TIERS = ['N', 'R', 'SR', 'SSR', 'UR'];
const WAVE = ['sine', 'triangle'];

// [freq, delay, dur, waveIdx, gain, filterFreq, detune]
const VOICINGS = [
  [[329.63, 0, 0.16, 0, 0.024, 1800, 0]],
  [
    [440, 0, 0.14, 1, 0.028, 2600, 0],
    [659.25, 0.035, 0.18, 0, 0.02, 3200, 0],
  ],
  [
    [493.88, 0, 0.34, 0, 0.032, 3400, 0],
    [622.25, 0.05, 0.36, 1, 0.024, 3000, 0],
    [739.99, 0.1, 0.4, 0, 0.024, 3600, 0],
  ],
  [
    [587.33, 0, 0.48, 0, 0.036, 4200, 0],
    [739.99, 0.055, 0.5, 1, 0.028, 3800, 0],
    [880, 0.11, 0.54, 0, 0.03, 4400, 0],
    [1108.73, 0.165, 0.58, 0, 0.022, 4600, 0],
    [293.66, 0.02, 0.64, 0, 0.02, 1200, 0],
  ],
  [
    [528, 0, 0.92, 0, 0.038, 4200, 0],
    [528, 0.01, 0.88, 0, 0.022, 3600, 6],
    [792, 0.05, 0.82, 1, 0.026, 3800, -4],
    [1056, 0.1, 0.78, 0, 0.024, 4800, 0],
    [1457.28, 0.15, 0.72, 0, 0.018, 5200, 5],
    [2112, 0.21, 0.66, 0, 0.014, 5600, -3],
    [264, 0.02, 0.96, 0, 0.022, 1100, 0],
  ],
];

const CHIMES = {
  buy: [
    [659.25, 0, 0.1, 1, 0.028],
    [880, 0.06, 0.14, 0, 0.026],
  ],
  trophy: [
    [523.25, 0, 0.14, 0, 0.032],
    [783.99, 0.08, 0.22, 0, 0.03],
  ],
  complete: [
    [523.25, 0, 0.22, 0, 0.026],
    [659.25, 0.08, 0.22, 0, 0.026],
    [783.99, 0.16, 0.22, 0, 0.026],
    [1046.5, 0.24, 0.22, 0, 0.026],
  ],
  unmute: [
    [587.33, 0, 0.11, 0, 0.024],
    [880, 0.055, 0.14, 0, 0.02],
  ],
  click: [[680, 0, 0.04, 0, 0.016, 500]],
  coin: [[880, 0, 0.09, 0, 0.024]],
};

export function createSoundEngine(env = {}) {
  const root = () => (env.root !== undefined ? env.root : typeof window !== 'undefined' ? window : globalThis);
  const doc = () => (env.document !== undefined ? env.document : typeof document !== 'undefined' ? document : null);
  const key = env.storageKey || AUDIO_STORAGE_KEY;
  const defMuted = env.defaultMuted !== undefined ? Boolean(env.defaultMuted) : true;

  let ac = null;
  let master = null;
  let noiseBuf = null;
  let unlocked = false;
  let explicitMuted = readPref();

  function getStore() {
    const r = root();
    return env.storage || r?.localStorage || null;
  }

  function readPref() {
    try {
      const st = getStore();
      const v = st && typeof st.getItem === 'function' ? st.getItem(key) : null;
      return v === '1' || v === 'true' ? true : v === '0' || v === 'false' ? false : null;
    } catch {
      return null;
    }
  }

  function writePref(m) {
    try {
      const st = getStore();
      if (st && typeof st.setItem === 'function') st.setItem(key, m ? '1' : '0');
    } catch {}
  }

  function isReducedMotion() {
    const r = root();
    const motion = r?.MysticaMotion || (typeof globalThis !== 'undefined' && globalThis.MysticaMotion);
    return Boolean(motion?.prefersReducedMotion({ root: r, document: doc(), matchMedia: env.matchMedia }));
  }

  const isMuted = () => (explicitMuted !== null ? explicitMuted : isReducedMotion() ? true : defMuted);

  function syncGain() {
    if (!ac || !master || !master.gain) return;
    const g = master.gain;
    const t = isMuted() ? 0.0001 : isReducedMotion() ? 0.45 : 0.82;
    try {
      const now = ac.currentTime || 0;
      if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(now);
      if (typeof g.linearRampToValueAtTime === 'function') {
        g.setValueAtTime(Math.max(0.0001, g.value || t), now);
        g.linearRampToValueAtTime(t, now + 0.012);
      } else g.value = t;
    } catch {
      try {
        g.value = t;
      } catch {}
    }
  }

  function ensureCtx() {
    if (ac) return ac;
    const r = root();
    const Ctor =
      env.AudioContext !== undefined
        ? env.AudioContext
        : env.root !== undefined
          ? r?.AudioContext
          : typeof AudioContext !== 'undefined'
            ? AudioContext
            : r?.AudioContext;
    if (typeof Ctor !== 'function') return null;
    try {
      ac = new Ctor();
      master = ac.createGain();
      master.gain.value = isMuted() ? 0.0001 : isReducedMotion() ? 0.45 : 0.82;
      master.connect(ac.destination);
    } catch {
      ac = master = null;
    }
    return ac;
  }

  function resumeCtx(ctx) {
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

  function unlock() {
    if (isMuted()) return false;
    const ctx = ensureCtx();
    return ctx ? resumeCtx(ctx) : false;
  }

  function ready() {
    if (isMuted()) return null;
    const ctx = ensureCtx();
    if (!ctx || !master) return null;
    syncGain();
    resumeCtx(ctx);
    return ctx;
  }

  function noiseBuffer(ctx) {
    const rate = ctx.sampleRate || 44100;
    if (noiseBuf && noiseBuf.sampleRate === rate) return noiseBuf;
    const len = Math.max(1, Math.floor(rate * 0.45));
    const buf = ctx.createBuffer(1, len, rate);
    const ch = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.996 * b0 + w * 0.03;
      b1 = 0.982 * b1 + w * 0.034;
      b2 = 0.945 * b2 + w * 0.05;
      ch[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.16) * 1.5));
    }
    return (noiseBuf = buf);
  }

  function envGain(ctx, now, atk, peak, dur) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), now + Math.min(atk, dur * 0.35));
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    g.connect(master);
    return g;
  }

  function connectFiltered(ctx, src, env, type, freq, freqTo, q, now, dur) {
    if (freq && typeof ctx.createBiquadFilter === 'function') {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.setValueAtTime(freq, now);
      if (freqTo) f.frequency.exponentialRampToValueAtTime(Math.max(80, freqTo), now + dur);
      if (q && f.Q) f.Q.setValueAtTime(q, now);
      src.connect(f);
      f.connect(env);
    } else src.connect(env);
  }

  function tone(ctx, freq, delay, dur, waveIdx, gain, fltFreq, detune, slideTo, atk = 0.008) {
    const now = (ctx.currentTime || 0) + (delay || 0);
    const d = Math.max(0.03, dur || 0.16);
    const osc = ctx.createOscillator();
    osc.type = WAVE[waveIdx] || 'sine';
    osc.frequency.setValueAtTime(freq, now);
    if (detune && osc.detune) osc.detune.setValueAtTime(detune, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + d);
    connectFiltered(ctx, osc, envGain(ctx, now, atk, gain || 0.03, d), 'lowpass', fltFreq, 0, 0, now, d);
    osc.start(now);
    osc.stop(now + d + 0.02);
  }

  function noise(ctx, freq, freqTo, q, delay, dur, gain, fltType = 'bandpass', atk = 0.008) {
    if (typeof ctx.createBufferSource !== 'function' || typeof ctx.createBuffer !== 'function') return;
    const now = (ctx.currentTime || 0) + (delay || 0);
    const d = Math.max(0.03, dur || 0.14);
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx);
    connectFiltered(ctx, src, envGain(ctx, now, atk, gain || 0.04, d), fltType, freq, freqTo, q, now, d);
    src.start(now, Math.random() * 0.12, d + 0.02);
  }

  function packTear() {
    const ctx = ready();
    if (!ctx) return false;
    try {
      noise(ctx, 1150, 3400, 1.9, 0, 0.21, 0.052, 'bandpass', 0.012);
      noise(ctx, 2900, 0, 0.9, 0.075, 0.06, 0.036, 'highpass', 0.003);
      tone(ctx, 380, 0.085, 0.12, 0, 0.018, 0, 0, 620, 0.01);
      return true;
    } catch {
      return false;
    }
  }

  function cardFlip() {
    const ctx = ready();
    if (!ctx) return false;
    try {
      noise(ctx, 860, 2200, 1.5, 0, 0.09, 0.03, 'bandpass', 0.006);
      tone(ctx, 440, 0.022, 0.045, 1, 0.022, 1800, 0, 210, 0.003);
      return true;
    } catch {
      return false;
    }
  }

  function reveal(tier) {
    const ctx = ready();
    if (!ctx) return false;
    try {
      const idx = Math.max(0, TIERS.indexOf(String(tier || 'N').toUpperCase()));
      for (const n of VOICINGS[idx] || VOICINGS[0]) tone(ctx, n[0], n[1], n[2], n[3], n[4], n[5], n[6], 0, 0.009);
      return true;
    } catch {
      return false;
    }
  }

  function chime(kind = 'coin') {
    const ctx = ready();
    if (!ctx) return false;
    try {
      for (const n of CHIMES[kind] || CHIMES.coin) tone(ctx, n[0], n[1], n[2], n[3], n[4], 0, 0, n[5] || 0, 0.006);
      return true;
    } catch {
      return false;
    }
  }

  function setMuted(muted, { persist = true } = {}) {
    explicitMuted = Boolean(muted);
    if (persist) writePref(explicitMuted);
    if (!explicitMuted) unlock();
    syncGain();
    return explicitMuted;
  }

  return {
    TIERS: TIERS.slice(),
    isMuted,
    isReducedMotion,
    hasExplicitPreference: () => explicitMuted !== null,
    setMuted,
    toggleMuted: () => setMuted(!isMuted(), { persist: true }),
    unlock,
    packTear,
    cardFlip,
    reveal,
    chime,
    getState: () => ({
      muted: isMuted(),
      explicitMuted,
      reducedMotion: isReducedMotion(),
      unlocked,
      hasContext: !!ac,
      externalAssets: 0,
    }),
  };
}

export const sound = createSoundEngine();
