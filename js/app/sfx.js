/* 极简音效：WebAudio 合成，不加载任何音频文件。 */
import { ctx } from './ctx.js';

let audioCtx = null, audioPending = false;
/* 音频上下文创建要几十毫秒，放到空闲时做；第一次发声若还没就绪就静默，不拖慢交互 */
function ensureAudio() {
  if (audioCtx || audioPending) return audioCtx;
  const AudioCtx = typeof window !== 'undefined' ? window.AudioContext : undefined;
  if (typeof AudioCtx !== 'function') return null;
  audioPending = true;
  const make = () => {
    try { audioCtx = new AudioCtx(); } catch { audioCtx = null; }
    audioPending = false;
  };
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(make, { timeout: 2000 });
  else setTimeout(make, 400);
  return audioCtx;
}
function tone(freq, dur = 0.12, type = 'sine', gain = 0.05, slideTo = null) {
  if (!ctx.save || !ctx.save.sound) return;
  const ac = audioCtx || ensureAudio();
  if (!ac) return;
  try {
    if (ac.state === 'suspended' && typeof ac.resume === 'function') {
      Promise.resolve(ac.resume()).catch(() => {});
    }
    const o = ac.createOscillator();
    const v = ac.createGain();
    o.type = type; o.frequency.value = freq;
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + dur);
    v.gain.value = gain;
    v.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
    o.connect(v); v.connect(ac.destination);
    o.start(); o.stop(ac.currentTime + dur);
  } catch {}
}
export const sfx = {
  tear: () => { tone(220, 0.18, 'triangle', 0.05, 90); },
  reveal: tier => {
    const idx = ctx.pool ? ctx.pool.TIERS.indexOf(tier) : 0;
    const base = [330, 392, 494, 587, 698][Math.max(0, idx)];
    tone(base, 0.16, 'sine', 0.045);
    if (idx >= 3) setTimeout(() => tone(base * 1.5, 0.22, 'sine', 0.04), 90);
    if (idx >= 4) setTimeout(() => tone(base * 2, 0.3, 'triangle', 0.035), 200);
  },
  coin: () => tone(880, 0.08, 'square', 0.03),
  buy: () => { tone(660, 0.08, 'triangle', 0.04); setTimeout(() => tone(880, 0.1, 'triangle', 0.035), 70); },
  trophy: () => { tone(523, 0.1, 'sine', 0.05); setTimeout(() => tone(784, 0.16, 'sine', 0.045), 90); },
  complete: () => { [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.16, 'sine', 0.045), i * 110)); },
};
