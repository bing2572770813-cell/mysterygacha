/* 安全 DOM 工具：全程零 innerHTML，仅使用 createElement / textContent / setAttribute。 */
export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
export const fmt = n => Number(n || 0).toLocaleString('zh-CN');

/* 校验图片 URL，拦截 javascript:/data:text 等危险协议 */
export function safeImgUrl(url) {
  const raw = String(url ?? '').trim();
  if (!raw || raw.startsWith('//')) return '';
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) {
    return /^(?:https?:|blob:|data:image\/)/i.test(raw) ? raw : '';
  }
  return raw;
}

/* 安全元素构造器：attrs 中仅支持常规属性、dataset、on* 事件与 className/textContent */
export function h(tag, attrs = null, ...children) {
  const node = document.createElement(tag);
  if (attrs && typeof attrs === 'object') {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class' || k === 'className') node.className = String(v);
      else if (k === 'text') node.textContent = String(v);
      else if (k === 'dataset' && typeof v === 'object') {
        for (const [dk, dv] of Object.entries(v)) {
          if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
        }
      } else if (k === 'style' && typeof v === 'object') {
        for (const [sk, sv] of Object.entries(v)) node.style[sk] = String(sv);
      } else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (k === 'hidden' || k === 'disabled' || k === 'selected' || k === 'checked' || k === 'open') {
        node[k] = Boolean(v);
      } else if (k === 'value') {
        node.value = String(v);
      } else if (k === 'id') {
        node.id = String(v);
      } else {
        node.setAttribute(k, v === true ? '' : String(v));
      }
    }
  }
  for (const ch of children.flat(Infinity)) {
    if (ch === undefined || ch === null || ch === false) continue;
    if (typeof ch === 'string' || typeof ch === 'number') {
      node.appendChild(document.createTextNode(String(ch)));
    } else {
      node.appendChild(ch);
    }
  }
  return node;
}

export function clear(node) {
  if (!node) return;
  if (typeof node.replaceChildren === 'function') {
    node.replaceChildren();
  } else {
    while (node.firstChild) node.removeChild(node.firstChild);
  }
}

/* 将安全图版（webp 优先，否则字形或 DOMParser 解析的程序化 SVG 印章）构造成 DOM 节点 */
export function buildPlateMedia(card, { thumb = false, eager = false } = {}) {
  const wrap = h('div', { class: 'plate-media' });
  const art = typeof window !== 'undefined' && window.__cardArt ? window.__cardArt[card.id] : null;
  const rawUrl = art ? safeImgUrl(thumb && art.thumb ? art.thumb : art.file) : '';
  const imgUrl = rawUrl && art && art.v
    ? `${rawUrl}${rawUrl.includes('?') ? '&' : '?'}v=${encodeURIComponent(art.v)}`
    : rawUrl;

  if (imgUrl) {
    const img = h('img', {
      class: 'plate-img',
      src: imgUrl,
      alt: `${card.name_cn} — ${card.tradition}`,
      loading: eager ? 'eager' : 'lazy',
      decoding: 'async',
    });
    wrap.appendChild(img);
    return wrap;
  }

  const glyph = String(card.glyph || '');
  if (glyph.startsWith('svg:') && typeof window !== 'undefined' && window.MysticaFace && typeof DOMParser !== 'undefined') {
    try {
      const svgText = window.MysticaFace.sealSvg(card, { size: thumb ? 140 : 240 });
      const parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml');
      const svgEl = parsed && parsed.documentElement;
      if (svgEl && svgEl.nodeName.toLowerCase() === 'svg') {
        wrap.appendChild(document.importNode(svgEl, true));
        return wrap;
      }
    } catch {}
  }

  wrap.appendChild(h('span', { class: 'plate-glyph', 'aria-hidden': 'true' }, glyph.startsWith('svg:') ? '◇' : glyph));
  return wrap;
}

let toastTimer = 0;
let dialogTrigger = null;
let dialogTriggerSel = '';
let dialogCloseBound = false;

function describeTrigger(node) {
  if (!node || typeof node.getAttribute !== 'function') return '';
  const escCss = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape : s => s.replace(/["\\]/g, '\\$&');
  if (node.id) return `#${escCss(node.id)}`;
  for (const attr of ['data-card', 'data-view', 'data-clue']) {
    const val = node.getAttribute(attr);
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
  toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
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
  const titleEl = $('dialogTitle');
  if (titleEl) titleEl.textContent = String(title ?? '');
  const body = $('dialogBody');
  if (body) {
    clear(body);
    if (Array.isArray(content)) {
      for (const item of content) {
        if (item) body.appendChild(typeof item === 'string' ? document.createTextNode(item) : item);
      }
    } else if (content) {
      body.appendChild(typeof content === 'string' ? document.createTextNode(content) : content);
    }
  }
  if (!dlg.open && typeof dlg.showModal === 'function') dlg.showModal();
  const closeBtn = $('dialogClose');
  if (closeBtn && typeof closeBtn.focus === 'function') {
    try { closeBtn.focus({ preventScroll: true }); } catch {}
  }
}

export function closeDialog() {
  const dlg = $('dialog');
  if (dlg && dlg.open) dlg.close();
}
