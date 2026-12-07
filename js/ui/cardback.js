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

  /* 一张卡背：同心方框 + 菱形印章 + 四角刻线，稀有度决定配色 */
  function cardBack(tier) {
    const p = PALETTE[tier] || PALETTE.N;
    const s = 200;
    const c = s / 2;
    return `<svg class="card-back-svg" viewBox="0 0 ${s} ${s}" width="100%" height="100%" aria-hidden="true">
      <rect x="0" y="0" width="${s}" height="${s}" fill="${p.bg}"/>
      <rect x="10" y="10" width="${s - 20}" height="${s - 20}" fill="none" stroke="${p.accent}" stroke-width="1.4"/>
      <rect x="20" y="20" width="${s - 40}" height="${s - 40}" fill="none" stroke="${p.ink}" stroke-width="0.8" opacity=".5"/>
      <path d="M${c} 46 L${c + 30} ${c} L${c} ${s - 46} L${c - 30} ${c} Z" fill="none" stroke="${p.ink}" stroke-width="1.2" opacity=".8"/>
      <circle cx="${c}" cy="${c}" r="9" fill="${p.ink}" opacity=".85"/>
      <g stroke="${p.ink}" stroke-width="0.8" opacity=".45">
        <line x1="34" y1="34" x2="52" y2="34"/><line x1="34" y1="34" x2="34" y2="52"/>
        <line x1="${s - 34}" y1="34" x2="${s - 52}" y2="34"/><line x1="${s - 34}" y1="34" x2="${s - 34}" y2="52"/>
        <line x1="34" y1="${s - 34}" x2="52" y2="${s - 34}"/><line x1="34" y1="${s - 34}" x2="34" y2="${s - 52}"/>
        <line x1="${s - 34}" y1="${s - 34}" x2="${s - 52}" y2="${s - 34}"/><line x1="${s - 34}" y1="${s - 34}" x2="${s - 34}" y2="${s - 52}"/>
      </g>
      <text x="${c}" y="${s - 30}" text-anchor="middle" font-size="10" letter-spacing="4" fill="${p.ink}" opacity=".7">${tier}</text>
    </svg>`;
  }

  root.MysticaCardBack = { cardBack };
})(window);
