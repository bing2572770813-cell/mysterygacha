/* DOM 小工具与气泡提示。 */
import { syncHomeStage } from './stage.js';

export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
export const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
export const fmt = n => n.toLocaleString('zh-CN');

let toastTimer = 0;
export function toast(text) {
  const t = $('toast');
  t.setAttribute('role', 'status');
  t.setAttribute('aria-live', 'polite');
  t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 1800);
}

export function openDialog(title, html) {
  $('dialogTitle').textContent = title;
  $('dialogBody').innerHTML = html;
  $('dialog').showModal();
  syncHomeStage();
}
export function closeDialog() {
  $('dialog').close();
  syncHomeStage();
}

