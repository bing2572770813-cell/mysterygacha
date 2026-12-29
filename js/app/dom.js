/* DOM 小工具与气泡提示。无依赖，谁都能引。 */
export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
export const fmt = n => n.toLocaleString('zh-CN');

let toastTimer = 0;
let dialogTrigger = null;
let dialogTriggerSel = '';
let dialogCloseBound = false;
const dialogReturnStack = [];
let restoringFromStack = false;

export function pushDialogReturn(entry) {
  if (!entry || typeof entry.restore !== 'function') return;
  dialogReturnStack.push({
    label: String(entry.label || '返回'),
    restore: entry.restore,
  });
}

export function popDialogReturn() {
  return dialogReturnStack.length ? dialogReturnStack.pop() : null;
}

export function peekDialogReturn() {
  return dialogReturnStack.length ? dialogReturnStack[dialogReturnStack.length - 1] : null;
}

export function hasDialogReturn() {
  return dialogReturnStack.length > 0;
}

export function clearDialogReturnStack() {
  dialogReturnStack.length = 0;
}

function describeTrigger(el) {
  if (!el || typeof el.getAttribute !== 'function') return '';
  const escCss = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape : s => s.replace(/["\\]/g, '\\$&');
  if (el.id) return `#${escCss(el.id)}`;
  for (const attr of ['data-card', 'data-rel', 'data-buy', 'data-pack-details', 'data-shelf', 'data-view']) {
    const val = el.getAttribute(attr);
    if (val) return `[${attr}="${escCss(val)}"]`;
  }
  return '';
}

export function announce(text) {
  const live = $('srStatus');
  if (!live || !text) return;
  live.textContent = '';
  const msg = String(text);
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => { live.textContent = msg; });
  } else {
    live.textContent = msg;
  }
}

export function toast(text) {
  const t = $('toast');
  if (!t) return;
  t.setAttribute('role', 'status');
  t.setAttribute('aria-live', 'polite');
  t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 1800);
}

function isFocusable(el) {
  return Boolean(el && el.isConnected !== false && !el.disabled && !el.hidden && typeof el.focus === 'function');
}

function queryDialogTarget(sel, root) {
  if (!sel) return null;
  if (root && typeof root.querySelector === 'function') {
    try {
      const hit = root.querySelector(sel);
      if (hit) return hit;
    } catch {}
  }
  if (sel.startsWith('#') && !/[\s.[,:>~+]/.test(sel.slice(1))) {
    const byId = $(sel.slice(1).replace(/\\/g, ''));
    if (byId) return byId;
  }
  if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
    try { return document.querySelector(sel); } catch {}
  }
  return null;
}

function restoreFocus(target, sel, fallbackSelectors = null, root = null) {
  if (isFocusable(target)) {
    try { target.focus({ preventScroll: true }); return true; } catch {}
  }
  const ordered = [];
  if (sel) ordered.push(sel);
  if (Array.isArray(fallbackSelectors)) ordered.push(...fallbackSelectors);
  for (const candidateSel of ordered) {
    const el = queryDialogTarget(candidateSel, root);
    if (isFocusable(el)) {
      try { el.focus({ preventScroll: true }); return true; } catch {}
    }
  }
  if (!root) {
    const main = $('main');
    if (main && typeof main.focus === 'function') {
      try { main.focus({ preventScroll: true }); return true; } catch {}
    }
  }
  return false;
}

export function openDialog(title, html) {
  const dlg = $('dialog');
  if (!dlg) return;
  if (!dlg.open && !restoringFromStack) {
    dialogReturnStack.length = 0;
    if (typeof document !== 'undefined') {
      const active = document.activeElement;
      if (active && active !== document.body && active !== dlg) {
        dialogTrigger = active;
        dialogTriggerSel = describeTrigger(active);
      }
    }
  }
  if (!dialogCloseBound && typeof dlg.addEventListener === 'function') {
    dialogCloseBound = true;
    dlg.addEventListener('click', e => {
      if (e.target === dlg && dlg.open) dlg.close();
    });
    dlg.addEventListener('close', () => {
      if (dialogReturnStack.length > 0) {
        const entry = dialogReturnStack.pop();
        if (entry && typeof entry.restore === 'function') {
          restoringFromStack = true;
          try {
            entry.restore();
          } finally {
            restoringFromStack = false;
          }
          return;
        }
      }
      const target = dialogTrigger;
      const sel = dialogTriggerSel;
      dialogTrigger = null;
      dialogTriggerSel = '';
      restoreFocus(target, sel);
    });
  }
  dlg.setAttribute('aria-labelledby', 'dialogTitle');
  if (dlg.classList) dlg.classList.remove('is-history');
  $('dialogTitle').textContent = title;
  const body = $('dialogBody');
  body.innerHTML = html;
  const saveBox = $('saveBox');
  if (saveBox && typeof saveBox.setAttribute === 'function') {
    saveBox.setAttribute('aria-label', '存档 JSON 数据');
  }
  if (!dlg.open) dlg.showModal();
  const closeBtn = $('dialogClose');
  if (closeBtn && typeof closeBtn.focus === 'function') {
    try { closeBtn.focus({ preventScroll: true }); } catch {}
  }
}

export function updateDialog(title, html, opts = {}) {
  const dlg = $('dialog');
  if (!dlg) return false;
  if (!dlg.open) {
    openDialog(title, html);
    return true;
  }
  const body = $('dialogBody');
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  const activeId = active && active.id ? String(active.id) : '';
  const isCloseBtn = activeId === 'dialogClose';
  const wasInBody = Boolean(
    active && active !== document.body && active !== dlg && !isCloseBtn && (
      (body && typeof body.contains === 'function' && body.contains(active))
      || (!body || typeof body.contains !== 'function') && (activeId || (typeof active.getAttribute === 'function' && active.getAttribute('data-rel')))
    ),
  );
  const prevSel = wasInBody ? describeTrigger(active) : '';

  $('dialogTitle').textContent = title;
  if (body) body.innerHTML = html;
  const saveBox = $('saveBox');
  if (saveBox && typeof saveBox.setAttribute === 'function') {
    saveBox.setAttribute('aria-label', '存档 JSON 数据');
  }
  if (typeof opts.afterRender === 'function') opts.afterRender();

  const curActive = typeof document !== 'undefined' ? document.activeElement : null;
  const lostFocus = wasInBody
    || !curActive
    || curActive === document.body
    || (typeof dlg.contains === 'function' && !dlg.contains(curActive));

  if (lostFocus) {
    const rawFallbacks = opts.fallbackSelectors;
    let fallbacks = [];
    if (typeof rawFallbacks === 'function') {
      fallbacks = rawFallbacks(prevSel, active) || [];
    } else if (Array.isArray(rawFallbacks)) {
      fallbacks = rawFallbacks.slice();
    } else if (rawFallbacks && typeof rawFallbacks === 'object' && prevSel && Array.isArray(rawFallbacks[prevSel])) {
      fallbacks = rawFallbacks[prevSel].slice();
    }
    if (!fallbacks.includes('#dialogClose')) fallbacks.push('#dialogClose');
    if (!restoreFocus(null, prevSel, fallbacks, dlg) && typeof dlg.focus === 'function') {
      try { dlg.focus({ preventScroll: true }); } catch {}
    }
  }
  return true;
}

