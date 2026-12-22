/* DOM 小工具与气泡提示。无依赖，谁都能引。 */
export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
export const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
export const fmt = n => n.toLocaleString('zh-CN');

export function setPressed(node, pressed, className) {
  if (!node) return;
  const on = !!pressed;
  if (className && node.classList) node.classList.toggle(className, on);
  if (typeof node.setAttribute === 'function') node.setAttribute('aria-pressed', on ? 'true' : 'false');
}

export function setTabState(node, selected) {
  if (!node) return;
  const on = !!selected;
  if (node.classList) node.classList.toggle('is-on', on);
  if (typeof node.setAttribute === 'function') node.setAttribute('aria-selected', on ? 'true' : 'false');
}

let toastTimer = 0;
export function toast(text) {
  const t = $('toast');
  if (!t) return;
  t.textContent = text;
  if (t.classList) t.classList.add('is-open');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (t.classList) t.classList.remove('is-open');
    t.textContent = '';
  }, 1800);
}

export function openDialog(title, html) {
  $('dialogTitle').textContent = title;
  $('dialogBody').innerHTML = html;
  $('dialog').showModal();
}
export function closeDialog() { $('dialog').close(); }

