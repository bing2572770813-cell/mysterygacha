import { openCard } from '../card.js';
/* 星图视图懒加载入口：仅在进入「星图」视图时按需载入 js/ui/astrolabe.js，首屏零开销。 */
import { ctx } from '../ctx.js';
import { $, announce } from '../dom.js';
import { ensureLore } from '../entries.js';
import { sfx } from '../sfx.js';

let loader = null;
let ctrl = null;
let pendingFocusId = null;
let onGoHome = null;

function loadEngine() {
  if (!loader) loader = import('../../ui/astrolabe.js');
  return loader;
}

export function renderAstrolabe(opts) {
  if (opts && typeof opts.goHome === 'function') onGoHome = opts.goHome;
  const root = $('astrolabeRoot');
  if (!root || typeof document === 'undefined') return;
  if (ctrl) {
    ctrl.refresh();
    if (pendingFocusId) {
      const id = pendingFocusId;
      pendingFocusId = null;
      ctrl.focusCard(id);
    }
    return;
  }
  Promise.all([loadEngine(), ensureLore()])
    .then(([mod]) => {
      const mount = $('astrolabeRoot');
      if (!mount || typeof mod.mountAstrolabe !== 'function') return;
      ctrl = mod.mountAstrolabe(mount, {
        ctx,
        openCard,
        announce,
        isMuted: () => sfx.isMuted(),
        goHome: () => {
          if (typeof onGoHome === 'function') onGoHome();
        },
      });
      if (ctx.view !== 'astrolabe') {
        ctrl.pause();
        return;
      }
      if (pendingFocusId) {
        const id = pendingFocusId;
        pendingFocusId = null;
        ctrl.focusCard(id);
      }
    })
    .catch(() => {
      loader = null;
    });
}

export function focusAstrolabeCard(id) {
  if (!id) return;
  pendingFocusId = id;
  if (ctrl) {
    pendingFocusId = null;
    ctrl.focusCard(id);
  } else {
    renderAstrolabe();
  }
}

export function pauseAstrolabe() {
  if (ctrl && typeof ctrl.pause === 'function') ctrl.pause();
}

export function dismissAstrolabeTooltip() {
  if (ctrl && typeof ctrl.dismissTooltip === 'function') {
    ctrl.dismissTooltip();
    return;
  }
  const tip = $('astroTooltip');
  if (tip) tip.hidden = true;
}

ctx.dismissAstrolabeTooltip = dismissAstrolabeTooltip;
