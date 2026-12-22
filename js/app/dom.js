/* DOM 小工具与气泡提示。无依赖，谁都能引。 */
export const $ = id => document.getElementById(id);
export const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  );
export const el = (tag, cls, html) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
};
export const fmt = n => n.toLocaleString('zh-CN');

let toastTimer = 0;
let dialogTrigger = null;
let dialogTriggerSel = '';
let dialogCloseBound = false;

function describeTrigger(el) {
  if (!el || typeof el.getAttribute !== 'function') return '';
  const escCss =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape
      : s => s.replace(/["\\]/g, '\\$&');
  if (el.id) return `#${escCss(el.id)}`;
  for (const attr of ['data-card', 'data-buy', 'data-shelf', 'data-view']) {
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
    requestAnimationFrame(() => {
      live.textContent = msg;
    });
  } else {
    live.textContent = msg;
  }
}

export function toast(text) {
  const t = $('toast');
  t.setAttribute('role', 'status');
  t.setAttribute('aria-live', 'polite');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.hidden = true;
  }, 1800);
}

function restoreFocus(target, sel) {
  if ((!target || !target.isConnected) && sel && typeof document !== 'undefined') {
    try {
      target = document.querySelector(sel);
    } catch {}
  }
  if (target && target.isConnected && typeof target.focus === 'function') {
    try {
      target.focus({ preventScroll: true });
      return;
    } catch {}
  }
  const main = $('main');
  if (main && typeof main.focus === 'function') {
    try {
      main.focus({ preventScroll: true });
    } catch {}
  }
}

export function openDialog(title, html) {
  const dlg = $('dialog');
  if (!dlg) return;
  if (!dlg.open && typeof document !== 'undefined') {
    const active = document.activeElement;
    if (active && active !== document.body && active !== dlg) {
      dialogTrigger = active;
      dialogTriggerSel = describeTrigger(active);
    }
  }
  if (!dialogCloseBound && typeof dlg.addEventListener === 'function') {
    dialogCloseBound = true;
    dlg.addEventListener('close', () => {
      const target = dialogTrigger;
      const sel = dialogTriggerSel;
      dialogTrigger = null;
      dialogTriggerSel = '';
      if (target || sel) restoreFocus(target, sel);
    });
  }
  dlg.setAttribute('aria-labelledby', 'dialogTitle');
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
    try {
      closeBtn.focus({ preventScroll: true });
    } catch {}
  }
}
export function closeDialog() {
  const dlg = $('dialog');
  if (dlg && dlg.open) dlg.close();
}
