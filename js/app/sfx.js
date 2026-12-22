/* 极简书房声效：WebAudio 合成的柔和翻页与落笔音，不加载外部音频。 */
import { ctx } from './ctx.js';

let audioCtx = null;
let audioPending = false;

function ensureAudio() {
  if (audioCtx || audioPending) return audioCtx;
  audioPending = true;
  const make = () => {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch { audioCtx = null; }
    audioPending = false;
  };
  if (typeof window !== 'undefined' && window.requestIdleCallback) window.requestIdleCallback(make, { timeout: 2000 });
  else setTimeout(make, 400);
  return audioCtx;
}

function tone(freq, dur = 0.12, type = 'sine', gain = 0.035, slideTo = null) {
  if (!ctx.save || !ctx.save.sound) return;
  const ac = audioCtx || ensureAudio();
  if (!ac) return;
  try {
    if (ac.state === 'suspended') ac.resume();
    const o = ac.createOscillator();
    const v = ac.createGain();
    o.type = type;
    o.frequency.value = freq;
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + dur);
    v.gain.value = gain;
    v.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
    o.connect(v);
    v.connect(ac.destination);
    o.start();
    o.stop(ac.currentTime + dur);
  } catch {}
}

export const sfx = {
  deal: () => { tone(196, 0.14, 'triangle', 0.03, 148); },
  flip: () => { tone(392, 0.15, 'sine', 0.035, 523); },
  note: () => { tone(523, 0.09, 'sine', 0.03); setTimeout(() => tone(659, 0.11, 'sine', 0.025), 60); },
  bookmark: () => { tone(440, 0.1, 'triangle', 0.03, 587); },
};
