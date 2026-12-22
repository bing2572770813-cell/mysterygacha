/* 静谧音效：极轻柔的 WebAudio 纸页与铜磬余音，不加载外部音频。 */
import { ctx } from './ctx.js';

let audioCtx = null;

function ensureAudio() {
  if (audioCtx) return audioCtx;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  } catch {
    audioCtx = null;
  }
  return audioCtx;
}

function chime(freq, dur = 0.28, gain = 0.03) {
  if (!ctx.save || !ctx.save.sound) return;
  const ac = ensureAudio();
  if (!ac) return;
  try {
    if (ac.state === 'suspended') ac.resume();
    const osc = ac.createOscillator();
    const env = ac.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    env.gain.setValueAtTime(0.0001, ac.currentTime);
    env.gain.exponentialRampToValueAtTime(gain, ac.currentTime + 0.025);
    env.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
    osc.connect(env);
    env.connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + dur + 0.02);
  } catch {}
}

export const sfx = {
  unveil: () => {
    chime(392, 0.32, 0.026);
    setTimeout(() => chime(523.25, 0.42, 0.02), 75);
  },
  turn: () => chime(440, 0.2, 0.022),
  chime: () => chime(528, 0.35, 0.024),
};
