/* 首页舞台生命周期协调器：统一根据当前视图、标签页可见性、遮罩/弹窗状态与弱化动效偏好
   控制 #pack3d 与 #fx 两个画布循环的暂停、恢复与静态单帧重绘。 */
import { ctx } from './ctx.js';

let pack3dCtrl = null;
let starsCtrl = null;
let lifecycleBound = false;
let motionQuery = null;

function byId(id) {
  return typeof document !== 'undefined' && typeof document.getElementById === 'function'
    ? document.getElementById(id)
    : null;
}

export function isReducedMotion() {
  const bodyReduced = Boolean(
    typeof document !== 'undefined'
    && document.body
    && document.body.classList
    && document.body.classList.contains('reduce-motion')
  );
  if (bodyReduced) return true;
  if (!motionQuery && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  }
  return Boolean(motionQuery && motionQuery.matches);
}

export function evaluateHomeStage() {
  if (ctx.view !== 'home') return 'paused';
  if (typeof document !== 'undefined' && document.hidden) return 'paused';
  const resOv = byId('resultOverlay');
  if (resOv && !resOv.hidden) return 'paused';
  const tenOv = byId('tenOverlay');
  if (tenOv && !tenOv.hidden) return 'paused';
  const dlg = byId('dialog');
  if (dlg && dlg.open) return 'paused';
  return isReducedMotion() ? 'static' : 'running';
}

function applyControllerState(ctrl, mode) {
  if (!ctrl) return;
  if (mode === 'running') {
    if (typeof ctrl.resume === 'function') ctrl.resume();
    return;
  }
  if (typeof ctrl.pause === 'function') ctrl.pause();
  if (mode === 'static' && typeof ctrl.renderOnce === 'function') {
    ctrl.renderOnce();
  }
}

export function syncHomeStage() {
  const mode = evaluateHomeStage();
  applyControllerState(pack3dCtrl, mode);
  applyControllerState(starsCtrl, mode);
  return mode;
}

export function registerPack3D(ctrl) {
  pack3dCtrl = ctrl || null;
  syncHomeStage();
}

export function registerStars(ctrl) {
  starsCtrl = ctrl || null;
  syncHomeStage();
}

export function initStageLifecycle() {
  if (!lifecycleBound) {
    lifecycleBound = true;
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', syncHomeStage);
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      if (motionQuery) {
        if (typeof motionQuery.addEventListener === 'function') {
          motionQuery.addEventListener('change', syncHomeStage);
        } else if (typeof motionQuery.addListener === 'function') {
          motionQuery.addListener(syncHomeStage);
        }
      }
    }
    const dlg = byId('dialog');
    if (dlg && typeof dlg.addEventListener === 'function') {
      dlg.addEventListener('close', syncHomeStage);
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', () => {
        if (evaluateHomeStage() === 'static') syncHomeStage();
      }, { passive: true });
    }
  }
  return syncHomeStage();
}
