/* 统一动效偏好控制器：同步系统 prefers-reduced-motion 与存档 save.reduceMotion，
   维护 body.reduce-motion / body.allow-motion 并通知所有订阅的动画循环。 */
import { ctx } from './ctx.js';

const QUERY = '(prefers-reduced-motion: reduce)';

let mql = null;
let bound = false;
let osReduced = false;
let override = null; // null = 跟随系统，true = 强制减弱，false = 强制开启
let lastEffective = null;
const listeners = new Set();

function normalizePref(val) {
  return typeof val === 'boolean' ? val : null;
}

function readOsReduced() {
  if (mql) return Boolean(mql.matches);
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      return Boolean(window.matchMedia(QUERY).matches);
    } catch {
      return false;
    }
  }
  return false;
}

function readPref() {
  if (override !== null) return override;
  if (ctx.save && typeof ctx.save.reduceMotion === 'boolean') {
    return ctx.save.reduceMotion;
  }
  return null;
}

function computeReduced() {
  const pref = readPref();
  return pref === null ? (bound ? osReduced : readOsReduced()) : pref;
}

function applyClasses(reduced, pref) {
  if (typeof document === 'undefined' || !document.body || !document.body.classList) return;
  document.body.classList.toggle('reduce-motion', reduced);
  document.body.classList.toggle('allow-motion', pref === false);
}

function notify(reduced) {
  for (const fn of [...listeners]) {
    try { fn(reduced); } catch {}
  }
}

function sync({ forceNotify = false } = {}) {
  const pref = readPref();
  const reduced = pref === null ? (bound ? osReduced : readOsReduced()) : pref;
  applyClasses(reduced, pref);
  const changed = lastEffective !== null && lastEffective !== reduced;
  lastEffective = reduced;
  if (changed || forceNotify) notify(reduced);
  return reduced;
}

function onMediaChange(e) {
  osReduced = Boolean(e && typeof e.matches === 'boolean' ? e.matches : (mql && mql.matches));
  sync();
}

export function initMotion() {
  if (!bound && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      mql = window.matchMedia(QUERY);
      osReduced = Boolean(mql && mql.matches);
      if (mql) {
        if (typeof mql.addEventListener === 'function') mql.addEventListener('change', onMediaChange);
        else if (typeof mql.addListener === 'function') mql.addListener(onMediaChange);
      }
      bound = true;
    } catch {
      mql = null;
      osReduced = false;
    }
  } else if (mql) {
    osReduced = Boolean(mql.matches);
  }
  return syncFromSave();
}

export function isReduced() {
  return computeReduced();
}

export function setReduced(value) {
  const next = normalizePref(value);
  override = next;
  if (ctx.save) ctx.save.reduceMotion = next;
  return sync();
}

export function syncFromSave() {
  override = ctx.save ? normalizePref(ctx.save.reduceMotion) : null;
  return sync();
}

export function scrollBehavior() {
  return isReduced() ? 'auto' : 'smooth';
}

export function subscribe(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
