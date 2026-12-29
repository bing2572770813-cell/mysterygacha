/* 启动期轻量偏好与开关同步：动效偏好、单键快捷键开关、首访提示、音效切换。
   与 settings.js / entries.js 解耦，确保首页冷启动不拉取设置弹窗与著录索引模块。 */
import { ctx } from './ctx.js';
import { $, announce, toast } from './dom.js';
import { sfx } from './sfx.js';
import { formatAudioAnnouncement } from './shortcuts.js';
import { persist } from './store.js';

const MOTION_KEY = 'mystica-reduce-motion';
export const SHORTCUTS_KEY = 'mystica-shortcuts-enabled';
export const AUTO_SKIP_KEY = 'mystica-autoskip';
let charShortcutsEnabled = true;
let shortcutsStorageFailed = false;

export function readMotionPref() {
  try {
    return localStorage.getItem(MOTION_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeMotionPref(on) {
  try {
    localStorage.setItem(MOTION_KEY, on ? '1' : '0');
  } catch {}
}

export function readAutoSkipPref() {
  try {
    return localStorage.getItem(AUTO_SKIP_KEY) === '1';
  } catch {
    return Boolean(ctx.autoSkip);
  }
}

export function writeAutoSkipPref(on) {
  const next = Boolean(on);
  ctx.autoSkip = next;
  try {
    localStorage.setItem(AUTO_SKIP_KEY, next ? '1' : '0');
  } catch {}
}

export function isAutoSkipEnabled() {
  return readAutoSkipPref();
}

export function isSingleKeyShortcutsEnabled() {
  if (shortcutsStorageFailed) return charShortcutsEnabled;
  try {
    const raw = localStorage.getItem(SHORTCUTS_KEY);
    if (raw === '0') {
      charShortcutsEnabled = false;
      return false;
    }
    if (raw === '1') {
      charShortcutsEnabled = true;
      return true;
    }
    charShortcutsEnabled = true;
    return true;
  } catch {
    return charShortcutsEnabled;
  }
}

export function setSingleKeyShortcutsEnabled(on) {
  const enabled = Boolean(on);
  charShortcutsEnabled = enabled;
  try {
    localStorage.setItem(SHORTCUTS_KEY, enabled ? '1' : '0');
    shortcutsStorageFailed = false;
  } catch {
    shortcutsStorageFailed = true;
  }
  return enabled;
}

export function applyMotionPref(on) {
  if (typeof document !== 'undefined' && document.body && document.body.classList) {
    document.body.classList.toggle('reduce-motion', !!on);
  }
}

export function renderHint() {
  const el = $('firstHint');
  if (!el) return;
  const save = ctx.save;
  el.hidden = !!save?.seenHint;
  const close = $('hintClose');
  if (close)
    close.onclick = () => {
      if (save) save.seenHint = true;
      persist();
      el.hidden = true;
    };
}

export function renderSound() {
  const on = !sfx.isMuted();
  const b = $('soundToggle');
  if (b) {
    b.textContent = on ? '音效 开' : '音效 关';
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  const topBtn = $('topSoundToggle');
  if (topBtn) {
    topBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    topBtn.setAttribute('aria-label', on ? '音效（点击关闭音效）' : '静音（点击开启音效）');
  }
  const topLabel = $('topSoundLabel');
  if (topLabel) topLabel.textContent = on ? '音效' : '静音';
  const setBtn = $('setSound');
  if (setBtn) {
    setBtn.textContent = on ? '开' : '关';
    setBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
}

export function toggleSound() {
  const muted = sfx.toggleMuted();
  persist();
  renderSound();
  if (!muted) sfx.unmute();
  const msg = formatAudioAnnouncement(muted);
  toast(msg);
  announce(msg);
}

export function bindSoundToggles() {
  const footSound = $('soundToggle');
  if (footSound) footSound.onclick = toggleSound;
  const topSound = $('topSoundToggle');
  if (topSound) topSound.onclick = toggleSound;
}
