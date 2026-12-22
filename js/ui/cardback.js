/* 卡背：暗夜秘典手札 · 黄铜蚀刻纹样（无稀有度分级），纯 SVG 无外部图片资源。 */
(function (root) {
  'use strict';

  const S = 200;
  const C = S / 2;
  const CACHE = new Map();

  function escapeText(s) {
    return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  /**
   * 渲染一张黄铜蚀刻卡背 SVG。
   * @param {string} [folioLabel] 可选底部卷号或位置标（如 'I' / 'II' / 'III' / 'FOLIO'）
   */
  function cardBack(folioLabel = 'FOLIO') {
    const key = String(folioLabel || 'FOLIO').slice(0, 14);
    const hit = CACHE.get(key);
    if (hit !== undefined) return hit;

    const label = escapeText(key);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" class="card-back-svg" viewBox="0 0 ${S} ${S}" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="ng-velvet" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#191c28"/>
          <stop offset="55%" stop-color="#11131b"/>
          <stop offset="100%" stop-color="#0b0c12"/>
        </linearGradient>
        <linearGradient id="ng-brass" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#e4ca96"/>
          <stop offset="50%" stop-color="#c9a66b"/>
          <stop offset="100%" stop-color="#9c7a44"/>
        </linearGradient>
        <radialGradient id="ng-candle" cx="50%" cy="45%" r="55%">
          <stop offset="0%" stop-color="#c9a66b" stop-opacity=".18"/>
          <stop offset="100%" stop-color="#c9a66b" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect x="0" y="0" width="${S}" height="${S}" fill="url(#ng-velvet)"/>
      <rect x="0" y="0" width="${S}" height="${S}" fill="url(#ng-candle)"/>
      <rect x="9" y="9" width="${S - 18}" height="${S - 18}" rx="8" fill="none" stroke="url(#ng-brass)" stroke-width="1.35" opacity=".88"/>
      <rect x="17" y="17" width="${S - 34}" height="${S - 34}" rx="4" fill="none" stroke="#c9a66b" stroke-width="0.7" opacity=".42"/>
      <g stroke="#c9a66b" stroke-width="0.85" opacity=".62">
        <line x1="25" y1="25" x2="41" y2="25"/><line x1="25" y1="25" x2="25" y2="41"/>
        <line x1="${S - 25}" y1="25" x2="${S - 41}" y2="25"/><line x1="${S - 25}" y1="25" x2="${S - 25}" y2="41"/>
        <line x1="25" y1="${S - 25}" x2="41" y2="${S - 25}"/><line x1="25" y1="${S - 25}" x2="25" y2="${S - 41}"/>
        <line x1="${S - 25}" y1="${S - 25}" x2="${S - 41}" y2="${S - 25}"/><line x1="${S - 25}" y1="${S - 25}" x2="${S - 25}" y2="${S - 41}"/>
      </g>
      <circle cx="${C}" cy="${C - 4}" r="48" fill="none" stroke="url(#ng-brass)" stroke-width="1" stroke-dasharray="2.5 3.5" opacity=".72"/>
      <circle cx="${C}" cy="${C - 4}" r="36" fill="none" stroke="#c9a66b" stroke-width="0.8" opacity=".52"/>
      <path d="M${C} 40 L${C + 32} ${C - 4} L${C} ${S - 48} L${C - 32} ${C - 4} Z" fill="none" stroke="url(#ng-brass)" stroke-width="1.2" opacity=".85"/>
      <path d="M${C} 54 L${C + 18} ${C - 4} L${C} ${S - 62} L${C - 18} ${C - 4} Z" fill="none" stroke="#c9a66b" stroke-width="0.7" opacity=".46"/>
      <path d="M${C} ${C - 22} L${C + 4} ${C - 8} L${C + 18} ${C - 4} L${C + 4} ${C} L${C} ${C + 14} L${C - 4} ${C} L${C - 18} ${C - 4} L${C - 4} ${C - 8} Z" fill="url(#ng-brass)" opacity=".92"/>
      <circle cx="${C}" cy="${C - 4}" r="3.2" fill="#11131b"/>
      <text x="${C}" y="${S - 24}" text-anchor="middle" font-size="9.5" font-weight="600" letter-spacing="3.2" fill="#d9be8a" opacity=".85">${label}</text>
    </svg>`;
    if (CACHE.size < 32) CACHE.set(key, svg);
    return svg;
  }

  root.MysticaCardBack = { cardBack };
})(typeof window !== 'undefined' ? window : globalThis);
