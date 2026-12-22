/* 安全图版渲染：全部走原生 DOM 节点（零 innerHTML），自动适配 img/cards/manifest.json (?v=2) 与回落字形。 */
import { h } from './dom.js';

export function safeImgUrl(url) {
  const raw = String(url ?? '').trim();
  if (!raw || raw.startsWith('//')) return '';
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) {
    return /^(?:https?:|blob:|data:image\/)/i.test(raw) ? raw : '';
  }
  return raw;
}

export function resolveArtUrl(cardId, variant = 'thumb') {
  const art = typeof window !== 'undefined' && window.__cardArt && window.__cardArt[cardId];
  if (!art) return '';
  const base = safeImgUrl(variant === 'thumb' && art.thumb ? art.thumb : art.file);
  if (!base) return '';
  if (art.v) {
    return `${base}${base.includes('?') ? '&' : '?'}v=${encodeURIComponent(art.v)}`;
  }
  return base;
}

function glyphFallbackText(card) {
  const g = String(card && card.glyph || '');
  if (g && !g.startsWith('svg:')) return g;
  return (card && card.name_cn ? card.name_cn.slice(0, 1) : '◇');
}

export function renderPlateMedia(card, { variant = 'thumb', eager = false, className = 'plate-media' } = {}) {
  const wrap = h('div', { class: className });
  const fallback = h('span', { class: 'plate-fallback', 'aria-hidden': 'true' }, glyphFallbackText(card));
  wrap.appendChild(fallback);

  const src = resolveArtUrl(card.id, variant);
  if (src) {
    const img = h('img', {
      class: 'plate-img',
      src,
      alt: `${card.name_cn}（${card.tradition}）`,
      loading: eager ? 'eager' : 'lazy',
      decoding: 'async',
    });
    img.addEventListener('error', () => {
      img.hidden = true;
      wrap.classList.add('is-fallback');
    });
    wrap.appendChild(img);
  } else {
    wrap.classList.add('is-fallback');
  }
  return wrap;
}
