/* DOM 小工具与气泡提示。无依赖，谁都能引。 */
export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
export const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
export const fmt = n => n.toLocaleString('zh-CN');

export function showTopLayer(node) {
  if (!node || typeof node.showPopover !== 'function') return;
  try {
    if (typeof node.matches === 'function' && node.matches(':popover-open')) node.hidePopover();
    node.showPopover();
  } catch {}
}

export function hideTopLayer(node) {
  if (!node || typeof node.hidePopover !== 'function') return;
  try {
    if (typeof node.matches !== 'function' || node.matches(':popover-open')) node.hidePopover();
  } catch {}
}

let toastTimer = 0;

function describeTrigger(node) {
  if (!node || typeof node !== 'object') return '';
  const escCss = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape : s => s.replace(/["\\]/g, '\\$&');
  if (node.id) return `#${escCss(node.id)}`;
  if (typeof node.getAttribute === 'function') {
    for (const attr of ['data-card', 'data-buy', 'data-shelf', 'data-view', 'data-quest', 'data-ms', 'data-claim']) {
      const val = node.getAttribute(attr);
      if (val) return attr === 'data-view' ? `.dock-btn[data-view="${escCss(val)}"]` : `[${attr}="${escCss(val)}"]`;
    }
  }
  const ds = node.dataset || {};
  if (ds.card) return `[data-card="${escCss(ds.card)}"]`;
  if (ds.buy) return `[data-buy="${escCss(ds.buy)}"]`;
  if (ds.shelf) return `[data-shelf="${escCss(ds.shelf)}"]`;
  if (ds.view) return `.dock-btn[data-view="${escCss(ds.view)}"]`;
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
  t.setAttribute('role', 'status');
  t.setAttribute('aria-live', 'polite');
  t.textContent = text; t.hidden = false;
  showTopLayer(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { hideTopLayer(t); t.hidden = true; }, 1800);
}

const modalMeta = new WeakMap();
const boundModals = new WeakSet();
const skipRestore = new WeakSet();

const resolveModal = target => (typeof target === 'string' ? $(target) : target);

function focusSafe(node) {
  if (!node || typeof node.focus !== 'function') return;
  try { node.focus({ preventScroll: true }); } catch { node.focus(); }
}

function canFocus(node) {
  if (!node || typeof node.focus !== 'function') return false;
  if (node.isConnected === false) return false;
  if (node.disabled || node.hidden) return false;
  if (typeof node.closest === 'function' && node.closest('[hidden], dialog:not([open])')) return false;
  return true;
}

function restoreModalFocus(dlg) {
  const meta = modalMeta.get(dlg);
  modalMeta.delete(dlg);
  if (!meta) return;
  if (canFocus(meta.trigger)) { focusSafe(meta.trigger); return; }
  if (meta.selector && typeof document.querySelector === 'function') {
    let found = null;
    try { found = document.querySelector(meta.selector); } catch {}
    if (canFocus(found)) { focusSafe(found); return; }
  }
  const activeDock = typeof document.querySelector === 'function' ? document.querySelector('.dock-btn.is-active') : null;
  if (canFocus(activeDock)) { focusSafe(activeDock); return; }
  const main = $('main');
  if (canFocus(main)) focusSafe(main);
}

const FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';

function focusablesIn(dlg) {
  if (!dlg || typeof dlg.querySelectorAll !== 'function') return [];
  return [...dlg.querySelectorAll(FOCUSABLE)].filter(n => {
    if (n.hidden || n.disabled) return false;
    if (typeof n.closest === 'function' && n.closest('[hidden],details:not([open]) > :not(summary)')) return false;
    return typeof n.getBoundingClientRect !== 'function' || n.getBoundingClientRect().width > 0;
  });
}

function ensureModalBound(dlg) {
  if (!dlg || boundModals.has(dlg) || typeof dlg.addEventListener !== 'function') return;
  boundModals.add(dlg);
  dlg.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || !dlg.open) return;
    const list = focusablesIn(dlg);
    if (!list.length) { e.preventDefault(); return; }
    const first = list[0], last = list[list.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dlg)) {
      e.preventDefault(); focusSafe(last);
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault(); focusSafe(first);
    }
  });
  dlg.addEventListener('close', () => {
    if (skipRestore.has(dlg)) {
      skipRestore.delete(dlg);
      modalMeta.delete(dlg);
      return;
    }
    restoreModalFocus(dlg);
  });
}

export function getModalTrigger(target) {
  const dlg = resolveModal(target);
  return dlg && modalMeta.has(dlg) ? modalMeta.get(dlg).trigger : null;
}

export function openModal(target, opts = {}) {
  const dlg = resolveModal(target);
  if (!dlg) return null;
  ensureModalBound(dlg);
  const candidate = opts.trigger !== undefined
    ? opts.trigger
    : (typeof document !== 'undefined' ? document.activeElement : null);
  const inside = candidate && typeof dlg.contains === 'function' && dlg.contains(candidate);
  if ((!dlg.open || !modalMeta.has(dlg)) && candidate && !inside && candidate !== document.body) {
    modalMeta.set(dlg, { trigger: candidate, selector: describeTrigger(candidate) });
  }
  if (!dlg.open) {
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.open = true;
  }
  const focusTarget = typeof opts.focus === 'string' ? dlg.querySelector(opts.focus) : opts.focus;
  if (canFocus(focusTarget)) focusSafe(focusTarget);
  return dlg;
}

export function closeModal(target, opts = {}) {
  const dlg = resolveModal(target);
  if (!dlg || !dlg.open) return;
  if (opts.restoreFocus === false) skipRestore.add(dlg);
  if (typeof dlg.close === 'function') dlg.close();
  else dlg.open = false;
}

export function openDialog(title, html, opts = {}) {
  const dlg = $('dialog');
  if (dlg && typeof dlg.setAttribute === 'function') dlg.setAttribute('aria-labelledby', 'dialogTitle');
  $('dialogTitle').textContent = title;
  $('dialogBody').innerHTML = html;
  const saveBox = $('saveBox');
  if (saveBox && typeof saveBox.setAttribute === 'function') {
    saveBox.setAttribute('aria-label', '存档 JSON 数据');
  }
  return openModal(dlg, opts);
}
export function closeDialog(opts = {}) { closeModal($('dialog'), opts); }

