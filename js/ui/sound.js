/* 典藏程序化拟音引擎（零外部音频资源，纯 Web Audio API） */
export const AUDIO_STORAGE_KEY = 'mystica-foley-muted';
const TIERS = ['N', 'R', 'SR', 'SSR', 'UR'];
const WAVE = ['sine', 'triangle'];

// [freq, delay, dur, waveIdx, gain, filterFreq, detune]
const VOICINGS = [
  [[329.63, 0, .16, 0, .024, 1800, 0]],
  [[440, 0, .14, 1, .028, 2600, 0], [659.25, .035, .18, 0, .020, 3200, 0]],
  [[493.88, 0, .34, 0, .032, 3400, 0], [622.25, .05, .36, 1, .024, 3000, 0], [739.99, .1, .4, 0, .024, 3600, 0]],
  [[587.33, 0, .48, 0, .036, 4200, 0], [739.99, .055, .5, 1, .028, 3800, 0], [880, .11, .54, 0, .030, 4400, 0], [1108.73, .165, .58, 0, .022, 4600, 0], [293.66, .02, .64, 0, .020, 1200, 0]],
  [[528, 0, .92, 0, .038, 4200, 0], [528, .01, .88, 0, .022, 3600, 6], [792, .05, .82, 1, .026, 3800, -4], [1056, .1, .78, 0, .024, 4800, 0], [1457.28, .15, .72, 0, .018, 5200, 5], [2112, .21, .66, 0, .014, 5600, -3], [264, .02, .96, 0, .022, 1100, 0]],
];

const CHIMES = {
  buy: [[659.25, 0, .1, 1, .028], [880, .06, .14, 0, .026]],
  trophy: [[523.25, 0, .14, 0, .032], [783.99, .08, .22, 0, .030]],
  complete: [[523.25, 0, .22, 0, .026], [659.25, .08, .22, 0, .026], [783.99, .16, .22, 0, .026], [1046.5, .24, .22, 0, .026]],
  unmute: [[587.33, 0, .11, 0, .024], [880, .055, .14, 0, .020]],
  click: [[680, 0, .04, 0, .016, 500]],
  coin: [[880, 0, .09, 0, .024]],
};

const HAS_OWN = Object.prototype.hasOwnProperty;
const MAX_VOICES = 48;

function finite(v, fb) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fb;
}

function clamp(v, lo, hi, fb) {
  const n = finite(v, fb);
  return n < lo ? lo : n > hi ? hi : n;
}

function disconnectSafe(node) {
  if (node && typeof node.disconnect === 'function') {
    try { node.disconnect(); } catch {}
  }
}

export function createSoundEngine(env = {}) {
  const cfg = env && typeof env === 'object' ? env : {};
  const root = () => (cfg.root !== undefined ? cfg.root : (typeof window !== 'undefined' ? window : globalThis));
  const doc = () => (cfg.document !== undefined ? cfg.document : (typeof document !== 'undefined' ? document : null));
  const key = typeof cfg.storageKey === 'string' && cfg.storageKey ? cfg.storageKey : AUDIO_STORAGE_KEY;
  const defMuted = cfg.defaultMuted !== undefined ? Boolean(cfg.defaultMuted) : true;

  let ac = null, master = null, noiseBuf = null, unlocked = false, resumePending = false;
  const activeVoices = [];
  let explicitMuted = readPref();

  function getStore() {
    try {
      const r = root();
      return cfg.storage || (r && r.localStorage) || null;
    } catch { return null; }
  }

  function readPref() {
    try {
      const st = getStore();
      const v = st && typeof st.getItem === 'function' ? st.getItem(key) : null;
      return v === '1' || v === 'true' ? true : (v === '0' || v === 'false' ? false : null);
    } catch { return null; }
  }

  function writePref(m) {
    try {
      const st = getStore();
      if (st && typeof st.setItem === 'function') st.setItem(key, m ? '1' : '0');
    } catch {}
  }

  function isReducedMotion() {
    try {
      const r = root();
      const motion = (r && r.MysticaMotion) || (typeof globalThis !== 'undefined' && globalThis.MysticaMotion);
      return Boolean(motion && typeof motion.prefersReducedMotion === 'function' &&
        motion.prefersReducedMotion({ root: r, document: doc(), matchMedia: cfg.matchMedia }));
    } catch { return false; }
  }

  const isMuted = () => (explicitMuted !== null ? explicitMuted : (isReducedMotion() ? true : defMuted));

  function safeNow(ctx) {
    return Math.max(0, finite(ctx && ctx.currentTime, 0));
  }

  function clearVoices() {
    while (activeVoices.length) {
      const v = activeVoices.pop();
      if (v) v.cleanup(true);
    }
  }

  function pruneVoices(now) {
    let write = 0;
    for (let i = 0; i < activeVoices.length; i++) {
      const v = activeVoices[i];
      if (v.done) continue;
      if (v.endTime <= now) {
        v.cleanup(false);
        continue;
      }
      activeVoices[write++] = v;
    }
    activeVoices.length = write;
    while (activeVoices.length >= MAX_VOICES) {
      const oldest = activeVoices.shift();
      if (oldest) oldest.cleanup(true);
    }
  }

  function trackVoice(src, filter, envNode, endTime) {
    const voice = {
      endTime,
      done: false,
      cleanup(stopSrc) {
        if (voice.done) return;
        voice.done = true;
        if (stopSrc && src && typeof src.stop === 'function') {
          try { src.stop(); } catch {}
        }
        if (src) src.onended = null;
        disconnectSafe(src);
        disconnectSafe(filter);
        disconnectSafe(envNode);
      },
    };
    if (src) {
      src.onended = () => {
        voice.cleanup(false);
        const idx = activeVoices.indexOf(voice);
        if (idx >= 0) activeVoices.splice(idx, 1);
      };
    }
    activeVoices.push(voice);
    return voice;
  }

  function resetCtx() {
    clearVoices();
    disconnectSafe(master);
    ac = master = noiseBuf = null;
    unlocked = false;
    resumePending = false;
  }

  function syncGain() {
    if (!ac || ac.state === 'closed' || !master || !master.gain) return;
    const g = master.gain;
    const t = isMuted() ? 0.0001 : (isReducedMotion() ? 0.45 : 0.82);
    try {
      const now = safeNow(ac);
      if (typeof g.cancelScheduledValues === 'function') g.cancelScheduledValues(now);
      if (typeof g.setValueAtTime === 'function' && typeof g.linearRampToValueAtTime === 'function') {
        const cur = clamp(g.value, 0.0001, 1, t);
        g.setValueAtTime(cur, now);
        g.linearRampToValueAtTime(t, now + 0.012);
      } else g.value = t;
    } catch { try { g.value = t; } catch {} }
  }

  function ensureCtx() {
    if (ac) {
      if (ac.state !== 'closed') return ac;
      resetCtx();
    }
    const r = root();
    const Ctor = cfg.AudioContext !== undefined
      ? cfg.AudioContext
      : (cfg.root !== undefined
        ? (r && (r.AudioContext || r.webkitAudioContext))
        : (typeof AudioContext !== 'undefined' ? AudioContext : (r && (r.AudioContext || r.webkitAudioContext))));
    if (typeof Ctor !== 'function') return null;
    try {
      const next = new Ctor();
      if (!next || next.state === 'closed' || typeof next.createGain !== 'function' || !next.destination) return null;
      const gainNode = next.createGain();
      if (!gainNode || !gainNode.gain || typeof gainNode.connect !== 'function') return null;
      gainNode.gain.value = isMuted() ? 0.0001 : (isReducedMotion() ? 0.45 : 0.82);
      gainNode.connect(next.destination);
      ac = next;
      master = gainNode;
    } catch { resetCtx(); }
    return ac;
  }

  function resumeCtx(ctx) {
    if (!ctx || ctx.state === 'closed') return false;
    try {
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        if (!resumePending) {
          resumePending = true;
          const p = ctx.resume();
          if (p && typeof p.then === 'function') {
            p.then(
              () => {
                resumePending = false;
                if (ac === ctx && ctx.state !== 'closed') unlocked = true;
              },
              () => {
                resumePending = false;
                if (ac === ctx) unlocked = false;
              },
            );
          } else {
            resumePending = false;
          }
        }
        if (ctx.state === 'running') unlocked = true;
        return true;
      }
      unlocked = true;
      return true;
    } catch {
      resumePending = false;
      unlocked = false;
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
    if (!ctx || !master || ctx.state === 'closed') return null;
    syncGain();
    if (!resumeCtx(ctx)) return null;
    return ctx;
  }

  function noiseBuffer(ctx) {
    const rate = Math.round(clamp(ctx.sampleRate, 8000, 192000, 44100));
    if (noiseBuf && noiseBuf.sampleRate === rate) return noiseBuf;
    const len = Math.max(1, Math.floor(rate * 0.45));
    const buf = ctx.createBuffer(1, len, rate);
    if (!buf || typeof buf.getChannelData !== 'function') return null;
    const ch = buf.getChannelData(0);
    if (!ch || !ch.length) return null;
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.996 * b0 + w * 0.03; b1 = 0.982 * b1 + w * 0.034; b2 = 0.945 * b2 + w * 0.05;
      ch[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.16) * 1.5));
    }
    return (noiseBuf = buf);
  }

  function envGain(ctx, now, atk, peak, dur) {
    const g = ctx.createGain();
    const d = clamp(dur, 0.01, 5, 0.16);
    const p = clamp(peak, 0.0002, 1, 0.03);
    const a = clamp(atk, 0.001, d * 0.35, 0.008);
    if (g && g.gain) {
      if (typeof g.gain.setValueAtTime === 'function') g.gain.setValueAtTime(0.0001, now);
      if (typeof g.gain.linearRampToValueAtTime === 'function') g.gain.linearRampToValueAtTime(p, now + a);
      if (typeof g.gain.exponentialRampToValueAtTime === 'function') g.gain.exponentialRampToValueAtTime(0.0001, now + d);
    }
    g.connect(master);
    return g;
  }

  function connectFiltered(ctx, src, envNode, type, freq, freqTo, q, now, dur) {
    const f0 = finite(freq, 0);
    if (f0 > 0 && typeof ctx.createBiquadFilter === 'function') {
      const f = ctx.createBiquadFilter();
      f.type = type;
      const startFreq = clamp(f0, 20, 20000, 1000);
      if (f.frequency && typeof f.frequency.setValueAtTime === 'function') {
        f.frequency.setValueAtTime(startFreq, now);
      }
      const f1 = finite(freqTo, 0);
      if (f1 > 0 && f.frequency && typeof f.frequency.exponentialRampToValueAtTime === 'function') {
        f.frequency.exponentialRampToValueAtTime(clamp(f1, 80, 20000, startFreq), now + dur);
      }
      const qv = finite(q, 0);
      if (qv > 0 && f.Q && typeof f.Q.setValueAtTime === 'function') {
        f.Q.setValueAtTime(clamp(qv, 0.0001, 30, 1), now);
      }
      src.connect(f); f.connect(envNode);
      return f;
    }
    src.connect(envNode);
    return null;
  }

  function tone(ctx, freq, delay, dur, waveIdx, gain, fltFreq, detune, slideTo, atk = 0.008) {
    if (typeof ctx.createOscillator !== 'function') return;
    const f0 = finite(freq, 0);
    if (f0 <= 0) return;
    const baseNow = safeNow(ctx);
    const now = baseNow + clamp(delay, 0, 5, 0);
    const d = clamp(dur, 0.03, 5, 0.16);
    pruneVoices(baseNow);
    const osc = ctx.createOscillator();
    osc.type = WAVE[waveIdx] || 'sine';
    const safeFreq = clamp(f0, 20, 20000, 440);
    if (osc.frequency && typeof osc.frequency.setValueAtTime === 'function') {
      osc.frequency.setValueAtTime(safeFreq, now);
    }
    const dt = finite(detune, 0);
    if (dt && osc.detune && typeof osc.detune.setValueAtTime === 'function') {
      osc.detune.setValueAtTime(clamp(dt, -4800, 4800, 0), now);
    }
    const sl = finite(slideTo, 0);
    if (sl > 0 && osc.frequency && typeof osc.frequency.exponentialRampToValueAtTime === 'function') {
      osc.frequency.exponentialRampToValueAtTime(clamp(sl, 20, 20000, safeFreq), now + d);
    }
    const envNode = envGain(ctx, now, atk, gain, d);
    const flt = connectFiltered(ctx, osc, envNode, 'lowpass', fltFreq, 0, 0, now, d);
    const endTime = now + d + 0.02;
    const voice = trackVoice(osc, flt, envNode, endTime);
    try {
      osc.start(now);
      osc.stop(endTime);
    } catch {
      voice.cleanup(false);
      const idx = activeVoices.indexOf(voice);
      if (idx >= 0) activeVoices.splice(idx, 1);
    }
  }

  function noise(ctx, freq, freqTo, q, delay, dur, gain, fltType = 'bandpass', atk = 0.008) {
    if (typeof ctx.createBufferSource !== 'function' || typeof ctx.createBuffer !== 'function') return;
    const buf = noiseBuffer(ctx);
    if (!buf) return;
    const baseNow = safeNow(ctx);
    const now = baseNow + clamp(delay, 0, 5, 0);
    const d = clamp(dur, 0.03, 5, 0.14);
    pruneVoices(baseNow);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const envNode = envGain(ctx, now, atk, finite(gain, 0.04), d);
    const flt = connectFiltered(ctx, src, envNode, fltType, freq, freqTo, q, now, d);
    const endTime = now + d + 0.02;
    const voice = trackVoice(src, flt, envNode, endTime);
    try {
      src.start(now, Math.random() * 0.12, d + 0.02);
    } catch {
      voice.cleanup(false);
      const idx = activeVoices.indexOf(voice);
      if (idx >= 0) activeVoices.splice(idx, 1);
    }
  }

  function packTear() {
    const ctx = ready();
    if (!ctx) return false;
    try {
      noise(ctx, 1150, 3400, 1.9, 0, 0.21, 0.052, 'bandpass', 0.012);
      noise(ctx, 2900, 0, 0.9, 0.075, 0.06, 0.036, 'highpass', 0.003);
      tone(ctx, 380, 0.085, 0.12, 0, 0.018, 0, 0, 620, 0.01);
      return true;
    } catch { return false; }
  }

  function cardFlip() {
    const ctx = ready();
    if (!ctx) return false;
    try {
      noise(ctx, 860, 2200, 1.5, 0, 0.09, 0.03, 'bandpass', 0.006);
      tone(ctx, 440, 0.022, 0.045, 1, 0.022, 1800, 0, 210, 0.003);
      return true;
    } catch { return false; }
  }

  function reveal(tier) {
    const ctx = ready();
    if (!ctx) return false;
    try {
      const label = typeof tier === 'string' ? tier.toUpperCase() : 'N';
      const idx = Math.max(0, TIERS.indexOf(label));
      for (const n of VOICINGS[idx] || VOICINGS[0]) tone(ctx, n[0], n[1], n[2], n[3], n[4], n[5], n[6], 0, 0.009);
      return true;
    } catch { return false; }
  }

  function chime(kind = 'coin') {
    const ctx = ready();
    if (!ctx) return false;
    try {
      const notes = typeof kind === 'string' && HAS_OWN.call(CHIMES, kind) ? CHIMES[kind] : CHIMES.coin;
      for (const n of notes) tone(ctx, n[0], n[1], n[2], n[3], n[4], 0, 0, n[5] || 0, 0.006);
      return true;
    } catch { return false; }
  }

  function setMuted(muted, opts) {
    const persist = !opts || typeof opts !== 'object' || opts.persist !== false;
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
    getState: () => ({ muted: isMuted(), explicitMuted, reducedMotion: isReducedMotion(), unlocked, hasContext: !!ac, externalAssets: 0 }),
  };
}

export const sound = createSoundEngine();
