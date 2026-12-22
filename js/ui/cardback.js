/* 卡背：按稀有度程序绘制的 SVG 纹样，无图片资源。 */
(function (root) {
  'use strict';

  const PALETTE = {
    N: { bg: '#efe9dc', ink: '#8d8779', accent: '#c9bda6' },
    R: { bg: '#e8eefb', ink: '#3f73c9', accent: '#b9cdea' },
    SR: { bg: '#f0e9fb', ink: '#7d52d0', accent: '#cbb8ef' },
    SSR: { bg: '#fbf3dc', ink: '#c08a1e', accent: '#e0c584' },
    UR: { bg: '#fbeefc', ink: '#b7559b', accent: '#e2b7d6' },
  };

  const S = 200;
  const C = S / 2;
  const CACHE = new Map();
  const MAX_CACHE = 32;

  function escapeText(s) {
    return String(s).replace(
      /[&<>"']/g,
      ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
    );
  }

  /* 一张卡背：同心方框 + 菱形印章 + 四角刻线，稀有度决定配色 */
  function cardBack(tier) {
    const key = String(tier);
    const hit = CACHE.get(key);
    if (hit !== undefined) return hit;

    const p = PALETTE[tier] || PALETTE.N;
    const label = PALETTE[tier] ? tier : escapeText(key);
    const svg = `<svg class="card-back-svg" viewBox="0 0 ${S} ${S}" width="100%" height="100%" aria-hidden="true">
      <rect x="0" y="0" width="${S}" height="${S}" fill="${p.bg}"/>
      <rect x="10" y="10" width="${S - 20}" height="${S - 20}" fill="none" stroke="${p.accent}" stroke-width="1.4"/>
      <rect x="20" y="20" width="${S - 40}" height="${S - 40}" fill="none" stroke="${p.ink}" stroke-width="0.8" opacity=".5"/>
      <path d="M${C} 46 L${C + 30} ${C} L${C} ${S - 46} L${C - 30} ${C} Z" fill="none" stroke="${p.ink}" stroke-width="1.2" opacity=".8"/>
      <circle cx="${C}" cy="${C}" r="9" fill="${p.ink}" opacity=".85"/>
      <g stroke="${p.ink}" stroke-width="0.8" opacity=".45">
        <line x1="34" y1="34" x2="52" y2="34"/><line x1="34" y1="34" x2="34" y2="52"/>
        <line x1="${S - 34}" y1="34" x2="${S - 52}" y2="34"/><line x1="${S - 34}" y1="34" x2="${S - 34}" y2="52"/>
        <line x1="34" y1="${S - 34}" x2="52" y2="${S - 34}"/><line x1="34" y1="${S - 34}" x2="34" y2="${S - 52}"/>
        <line x1="${S - 34}" y1="${S - 34}" x2="${S - 52}" y2="${S - 34}"/><line x1="${S - 34}" y1="${S - 34}" x2="${S - 34}" y2="${S - 52}"/>
      </g>
      <text x="${C}" y="${S - 30}" text-anchor="middle" font-size="10" letter-spacing="4" fill="${p.ink}" opacity=".7">${label}</text>
    </svg>`;
    if (CACHE.size < MAX_CACHE) CACHE.set(key, svg);
    return svg;
  }

  root.MysticaCardBack = { cardBack };
})(typeof window !== 'undefined' ? window : globalThis);
