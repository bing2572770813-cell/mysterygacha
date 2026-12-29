/* DOM 小工具与气泡提示。无依赖，谁都能引。 */
export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
export const fmt = n => n.toLocaleString('zh-CN');

let toastTimer = 0;
let dialogTrigger = null;
let dialogCloseBound = false;

export const TRIGGER_ATTRS = Object.freeze([
  'data-card',
  'data-rel',
  'data-buy',
  'data-pack-details',
  'data-shelf',
  'data-view',
  'data-quest',
  'data-ms',
  'data-claim',
  'data-vault',
  'data-boost',
  'data-pack-filter',
  'data-vol',
  'data-tier',
  'data-page',
  'data-sys-toggle',
  'data-sys-more',
  'data-history-rarity',
  'data-history-card',
  'data-pool-card',
  'data-pd-tab',
]);

function escapeCssValue(value) {
  const s = String(value ?? '');
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(s);
  }
  return s.replace(/(["\\[\]#.:,>~+\s])/g, '\\$1');
}

export function describeTrigger(el) {
  if (!el || typeof el.getAttribute !== 'function') return '';
  if (el.id) return `#${escapeCssValue(el.id)}`;
  for (const attr of TRIGGER_ATTRS) {
    const val = el.getAttribute(attr);
    if (val !== null) return `[${attr}="${escapeCssValue(val)}"]`;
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

export function isFocusableElement(el) {
  if (!el || el.isConnected === false || el.disabled || el.hidden || typeof el.focus !== 'function') {
    return false;
  }
  if (typeof el.getAttribute === 'function' && el.getAttribute('aria-hidden') === 'true') {
    return false;
  }
  if (typeof el.closest === 'function' && el.closest('[hidden], [aria-hidden="true"], [inert]')) {
    return false;
  }
  return true;
}

export function captureFocusTrigger(el = (typeof document !== 'undefined' ? document.activeElement : null), opts = {}) {
  if (!el) return null;
  if (typeof document !== 'undefined' && el === document.body) return null;
  if (opts.exclude) {
    if (Array.isArray(opts.exclude) && opts.exclude.includes(el)) return null;
    if (typeof opts.exclude === 'function' && opts.exclude(el)) return null;
  }
  if (opts.excludeSelector && typeof el.closest === 'function' && el.closest(opts.excludeSelector)) {
    return null;
  }
  return { target: el, selector: describeTrigger(el) };
}

function queryFocusTarget(sel, root) {
  if (!sel) return null;
  if (root && typeof root.querySelector === 'function') {
    try {
      const hit = root.querySelector(sel);
      if (hit) return hit;
    } catch {}
  }
  if (sel.startsWith('#') && !/[\s.[,:>~+]/.test(sel.slice(1))) {
    const byId = $(sel.slice(1).replace(/\\/g, ''));
    if (byId && (!root || typeof root.contains !== 'function' || root.contains(byId))) return byId;
  }
  if (!root && typeof document !== 'undefined' && typeof document.querySelector === 'function') {
    try { return document.querySelector(sel); } catch {}
  }
  return null;
}

export function restoreFocus(trigger, opts = {}) {
  const target = trigger && typeof trigger === 'object' && ('target' in trigger || 'selector' in trigger)
    ? trigger.target
    : trigger;
  const sel = trigger && typeof trigger === 'object' && ('target' in trigger || 'selector' in trigger)
    ? (trigger.selector || '')
    : (opts.selector || '');
  const root = opts.root || null;
  const fallbackSelectors = opts.fallbackSelectors || null;

  if (isFocusableElement(target) && (!root || typeof root.contains !== 'function' || root.contains(target))) {
    try { target.focus({ preventScroll: true }); return true; } catch {}
  }
  const ordered = [];
  if (sel) ordered.push(sel);
  if (Array.isArray(fallbackSelectors)) ordered.push(...fallbackSelectors);
  for (const candidateSel of ordered) {
    const el = queryFocusTarget(candidateSel, root);
    if (isFocusableElement(el)) {
      try { el.focus({ preventScroll: true }); return true; } catch {}
    }
  }
  if (opts.fallbackElement && isFocusableElement(opts.fallbackElement)) {
    try { opts.fallbackElement.focus({ preventScroll: true }); return true; } catch {}
  }
  if (!root && opts.fallbackToMain !== false) {
    const main = $('main');
    if (main && typeof main.focus === 'function') {
      try { main.focus({ preventScroll: true }); return true; } catch {}
    }
  }
  return false;
}

export function preserveFocusIn(container, renderFn, opts = {}) {
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  const hadFocus = Boolean(
    container
    && active
    && active !== document.body
    && typeof container.contains === 'function'
    && container.contains(active),
  );
  const trigger = hadFocus ? captureFocusTrigger(active) : null;
  const res = renderFn();
  if (!hadFocus) return res;
  const curActive = typeof document !== 'undefined' ? document.activeElement : null;
  const stillInside = Boolean(
    curActive
    && curActive !== document.body
    && isFocusableElement(curActive)
    && typeof container.contains === 'function'
    && container.contains(curActive),
  );
  if (!stillInside) {
    const rawFallbacks = opts.fallbackSelectors;
    let fallbacks = [];
    if (typeof rawFallbacks === 'function') {
      fallbacks = rawFallbacks(trigger ? trigger.selector : '', active) || [];
    } else if (Array.isArray(rawFallbacks)) {
      fallbacks = rawFallbacks.slice();
    } else if (rawFallbacks && typeof rawFallbacks === 'object' && trigger && trigger.selector && Array.isArray(rawFallbacks[trigger.selector])) {
      fallbacks = rawFallbacks[trigger.selector].slice();
    }
    restoreFocus({ target: null, selector: trigger ? trigger.selector : '' }, {
      root: container,
      fallbackSelectors: fallbacks,
      fallbackElement: opts.fallbackElement || null,
      fallbackToMain: false,
    });
  }
  return res;
}

export function openDialog(title, html) {
  const dlg = $('dialog');
  if (!dlg) return;
  if (!dlg.open && typeof document !== 'undefined') {
    const captured = captureFocusTrigger(document.activeElement, { exclude: [dlg] });
    if (captured) dialogTrigger = captured;
  }
  if (!dialogCloseBound && typeof dlg.addEventListener === 'function') {
    dialogCloseBound = true;
    dlg.addEventListener('click', e => {
      if (e.target === dlg && dlg.open) dlg.close();
    });
    dlg.addEventListener('close', () => {
      const captured = dialogTrigger;
      dialogTrigger = null;
      restoreFocus(captured);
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
      || ((!body || typeof body.contains !== 'function') && Boolean(describeTrigger(active)))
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
    if (!restoreFocus({ target: null, selector: prevSel }, { root: dlg, fallbackSelectors: fallbacks }) && typeof dlg.focus === 'function') {
      try { dlg.focus({ preventScroll: true }); } catch {}
    }
  }
  return true;
}

