/* 安全 DOM 工具与气泡提示：零 innerHTML 节点构造，杜绝 XSS。 */
export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
export const fmt = n => Number(n || 0).toLocaleString('zh-CN');

/**
 * 零 innerHTML 安全节点构造器。
 * 文本一律走 textContent / createTextNode，绝不解析原始 HTML。
 */
export function h(tag, props = null, ...children) {
  const node = document.createElement(tag);
  if (props && typeof props === 'object') {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class' || k === 'className') node.className = String(v);
      else if (k === 'id') node.id = String(v);
      else if (k === 'text') node.textContent = String(v);
      else if (k === 'dataset' && typeof v === 'object') {
        for (const [dk, dv] of Object.entries(v)) {
          if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
        }
      } else if (k === 'style' && typeof v === 'object') {
        Object.assign(node.style, v);
      } else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (k === 'disabled' || k === 'hidden' || k === 'readOnly' || k === 'checked' || k === 'selected') {
        node[k] = Boolean(v);
      } else if (k === 'value') {
        node.value = String(v);
      } else {
        node.setAttribute(k, v === true ? '' : String(v));
      }
    }
  }
  const appendChild = item => {
    if (item === null || item === undefined || item === false) return;
    if (Array.isArray(item)) {
      for (const sub of item) appendChild(sub);
    } else if (typeof item === 'object' && typeof item.nodeType === 'number') {
      node.appendChild(item);
    } else {
      node.appendChild(document.createTextNode(String(item)));
    }
  };
  for (const ch of children) appendChild(ch);
  return node;
}

/**
 * 解析静态可信 SVG 字符串为 DOM 节点（仅用于内部程序绘制的 SVG，严禁传入用户数据）。
 */
export function svgNode(svgMarkup) {
  if (typeof DOMParser === 'undefined' || !svgMarkup) return null;
  const doc = new DOMParser().parseFromString(String(svgMarkup), 'image/svg+xml');
  const root = doc && doc.documentElement;
  if (!root || root.tagName.toLowerCase() !== 'svg') return null;
  return document.importNode(root, true);
}

let toastTimer = 0;
let dialogTrigger = null;
let dialogTriggerSel = '';
let dialogCloseBound = false;

function describeTrigger(el) {
  if (!el || typeof el.getAttribute !== 'function') return '';
  const escCss = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape : s => s.replace(/["\\]/g, '\\$&');
  if (el.id) return `#${escCss(el.id)}`;
  for (const attr of ['data-card', 'data-view', 'data-slot']) {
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
  t.textContent = String(text ?? '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2000);
}

function restoreFocus(target, sel) {
  if ((!target || !target.isConnected) && sel && typeof document !== 'undefined') {
    try { target = document.querySelector(sel); } catch {}
  }
  if (target && target.isConnected && typeof target.focus === 'function') {
    try { target.focus({ preventScroll: true }); return; } catch {}
  }
  const main = $('main');
  if (main && typeof main.focus === 'function') {
    try { main.focus({ preventScroll: true }); } catch {}
  }
}

export function openDialog(title, content) {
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
  $('dialogTitle').textContent = String(title ?? '');
  const body = $('dialogBody');
  if (body) {
    if (typeof content === 'object' && content !== null && typeof content.nodeType === 'number') {
      body.replaceChildren(content);
    } else if (Array.isArray(content)) {
      body.replaceChildren(...content);
    } else {
      body.textContent = String(content ?? '');
    }
  }
  if (!dlg.open) dlg.showModal();
  const closeBtn = $('dialogClose');
  if (closeBtn && typeof closeBtn.focus === 'function') {
    try { closeBtn.focus({ preventScroll: true }); } catch {}
  }
}

export function closeDialog() {
  const dlg = $('dialog');
  if (dlg && dlg.open) dlg.close();
}
