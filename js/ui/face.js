/* 图版卡面渲染：有原版图走 img/cards/*.webp 或 img/thumbs/*.webp，缺图走 Unicode 字形或程序化符印。
   暗夜秘典手札版：移除所有稀有度分级标签与抽卡全息等级特效，提供零 innerHTML 的 DOM 构建辅助。 */
(function (root) {
  'use strict';

  const SVG_START = 'svg:';
  const isSvgGlyph = g => String(g || '').startsWith(SVG_START);

  function hash(text) {
    let h = 0x811c9dc5;
    for (const ch of String(text).normalize('NFKC')) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0;
    return h;
  }

  function rngFrom(seed) {
    let a = seed >>> 0 || 1;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function sealSvg(card, opts = {}) {
    const gx = root.MysticaGlyphs;
    if (gx) {
      const svg = gx.render(card, opts);
      if (svg) return svg;
    }
    return legacySeal(String(card && card.id || card), opts);
  }

  function legacySeal(id, opts = {}) {
    const size = Number.isFinite(Number(opts.size)) && Number(opts.size) > 0 ? Number(opts.size) : 240;
    const rnd = rngFrom(hash(id));
    const c = size / 2;
    const layers = 3 + Math.floor(rnd() * 2);
    const sides = 3 + Math.floor(rnd() * 6);
    const rot = rnd() * Math.PI * 2;
    const parts = [];
    parts.push(`<circle cx="${c}" cy="${c}" r="${c - 3}" fill="none" stroke="currentColor" stroke-width="1.1" opacity=".55"/>`);
    for (let i = 0; i < layers; i++) {
      const r = (c - 10) * (0.28 + 0.2 * i + rnd() * 0.05);
      parts.push(`<circle cx="${c}" cy="${c}" r="${r.toFixed(1)}" fill="none" stroke="currentColor" stroke-width="0.8" opacity="${(0.35 + 0.15 * i).toFixed(2)}"/>`);
    }
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = rot + (i / sides) * Math.PI * 2;
      pts.push(`${(c + Math.cos(a) * (c - 12) * 0.82).toFixed(1)},${(c + Math.sin(a) * (c - 12) * 0.82).toFixed(1)}`);
    }
    parts.push(`<polygon points="${pts.join(' ')}" fill="none" stroke="currentColor" stroke-width="1" opacity=".5"/>`);
    const spokes = 6 + Math.floor(rnd() * 10);
    for (let i = 0; i < spokes; i++) {
      const a = rot + (i / spokes) * Math.PI * 2;
      const r1 = (c - 10) * 0.84, r2 = (c - 10) * 0.92;
      parts.push(`<line x1="${(c + Math.cos(a) * r1).toFixed(1)}" y1="${(c + Math.sin(a) * r1).toFixed(1)}" x2="${(c + Math.cos(a) * r2).toFixed(1)}" y2="${(c + Math.sin(a) * r2).toFixed(1)}" stroke="currentColor" stroke-width="0.9" opacity=".45"/>`);
    }
    const k = 3 + Math.floor(rnd() * 4);
    const kern = [];
    for (let i = 0; i < k; i++) {
      const a = -Math.PI / 2 + (i / k) * Math.PI * 2;
      kern.push(`${(c + Math.cos(a) * c * 0.28).toFixed(1)},${(c + Math.sin(a) * c * 0.28).toFixed(1)}`);
    }
    parts.push(`<polygon points="${kern.join(' ')}" fill="currentColor" opacity=".14"/>`);
    parts.push(`<polygon points="${kern.join(' ')}" fill="none" stroke="currentColor" stroke-width="0.9" opacity=".7"/>`);
    parts.push(`<circle cx="${c}" cy="${c}" r="${(c * 0.06).toFixed(1)}" fill="currentColor" opacity=".8"/>`);
    return `<svg xmlns="http://www.w3.org/2000/svg" class="seal" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">${parts.join('')}</svg>`;
  }

  function safeImgUrl(url) {
    const raw = String(url ?? '').trim();
    if (!raw) return '';
    if (raw.startsWith('//')) return '';
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) {
      return /^(?:https?:|blob:|data:image\/)/i.test(raw) ? raw : '';
    }
    return raw;
  }

  function escapeAttr(s) {
    return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function resolveImgUrl(card, size) {
    const art = root.__cardArt && root.__cardArt[card.id];
    const baseUrl = art ? safeImgUrl(size > 0 && size <= 128 && art.thumb ? art.thumb : art.file) : '';
    if (!baseUrl) return '';
    return art && art.v
      ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}v=${encodeURIComponent(art.v)}`
      : baseUrl;
  }

  const FACE_CACHE = new Map();
  function face(card, opts = {}) {
    const key = card.id + '|' + (opts.size || 0);
    const hit = FACE_CACHE.get(key);
    if (hit) return hit;
    const html = faceUncached(card, opts);
    FACE_CACHE.set(key, html);
    return html;
  }

  function faceUncached(card, opts = {}) {
    const size = Number.isFinite(Number(opts.size)) && Number(opts.size) > 0 ? Number(opts.size) : 0;
    const imgUrl = resolveImgUrl(card, size);
    if (imgUrl) {
      const under = !isSvgGlyph(card.glyph) && String(card.glyph).length === 1
        ? `<span class="glyph-under" aria-hidden="true">${escapeAttr(card.glyph)}</span>` : '';
      return `<div class="glyph glyph-img">${under}<img src="${escapeAttr(imgUrl)}" alt="${escapeAttr(card.name_cn)}" loading="lazy" decoding="async"></div>`;
    }
    if (isSvgGlyph(card.glyph)) {
      const num = card.number !== '—' && card.number != null ? escapeAttr(card.number) : '';
      return `<div class="glyph glyph-svg">${sealSvg(card, { size: size || 220 })}<span class="seal-num">${num}</span></div>`;
    }
    const glyph = escapeAttr(card.glyph);
    return `<div class="glyph glyph-text" data-glyph="${glyph}">${glyph}</div>`;
  }

  /* 零 innerHTML 安全 DOM 节点构建：供暗夜秘典案头、详情与索引使用 */
  function faceElement(card, opts = {}) {
    const size = Number.isFinite(Number(opts.size)) && Number(opts.size) > 0 ? Number(opts.size) : 0;
    const wrap = document.createElement('div');
    const imgUrl = resolveImgUrl(card, size);
    if (imgUrl) {
      wrap.className = 'glyph glyph-img';
      if (!isSvgGlyph(card.glyph) && String(card.glyph).length === 1) {
        const under = document.createElement('span');
        under.className = 'glyph-under';
        under.setAttribute('aria-hidden', 'true');
        under.textContent = String(card.glyph);
        wrap.appendChild(under);
      }
      const img = document.createElement('img');
      img.src = imgUrl;
      img.alt = String(card.name_cn || '');
      img.loading = opts.eager ? 'eager' : 'lazy';
      img.decoding = 'async';
      wrap.appendChild(img);
      return wrap;
    }
    if (isSvgGlyph(card.glyph)) {
      wrap.className = 'glyph glyph-svg';
      if (typeof DOMParser !== 'undefined') {
        const parsed = new DOMParser().parseFromString(sealSvg(card, { size: size || 220 }), 'image/svg+xml');
        if (parsed && parsed.documentElement && parsed.documentElement.tagName.toLowerCase() === 'svg') {
          wrap.appendChild(document.importNode(parsed.documentElement, true));
        }
      }
      if (card.number !== '—' && card.number != null) {
        const num = document.createElement('span');
        num.className = 'seal-num';
        num.textContent = String(card.number);
        wrap.appendChild(num);
      }
      return wrap;
    }
    wrap.className = 'glyph glyph-text';
    wrap.dataset.glyph = String(card.glyph || '');
    wrap.textContent = String(card.glyph || '');
    return wrap;
  }

  /* 兼容辅助：无稀有度标记的紧凑索引卡 HTML（单测与回退兼容） */
  function miniCard(card, state = {}) {
    const owned = state.owned !== false;
    const fav = state.fav ? ' is-fav' : '';
    const noted = state.noted ? ' is-noted' : '';
    return `<button class="mini${owned ? '' : ' is-locked'}${fav}${noted}" data-card="${escapeAttr(card.id)}" type="button" aria-label="${escapeAttr(owned ? card.name_cn : '未启封图版')}">
      <span class="mini-face" aria-hidden="true">${face(card, { size: 96 })}</span>
      <span class="mini-name">${owned ? escapeAttr(card.name_cn) : '未启封'}</span>
      <span class="mini-trad">${escapeAttr(card.tradition || '')}</span>
    </button>`;
  }

  function resetHolo() {}

  root.MysticaFace = { face, faceElement, sealSvg, miniCard, isSvgGlyph, hash, resetHolo };
})(typeof window !== 'undefined' ? window : globalThis);
