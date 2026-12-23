/* 卡背：构成主义 × 至上主义几何程序化 SVG 纹样，无图片资源。 */
(function (root) {
  'use strict';

  const PALETTE = {
    N:   { bg: '#f2ece0', ink: '#111013', accent: '#4c4844', wedge: '#b82218' },
    R:   { bg: '#eef1f8', ink: '#111013', accent: '#1849a6', wedge: '#d4961a' },
    SR:  { bg: '#f3eef9', ink: '#111013', accent: '#5c2799', wedge: '#b82218' },
    SSR: { bg: '#faf2df', ink: '#111013', accent: '#d4961a', wedge: '#182b6e' },
    UR:  { bg: '#141318', ink: '#faf6ed', accent: '#b82218', wedge: '#e6b332' },
  };

  const S = 200;
  const C = S / 2;
  const CACHE = new Map();
  const MAX_CACHE = 32;

  function escapeText(s) {
    return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  /* 稀有度专属至上主义几何构图（康定斯基圆弧 + 利西茨基红楔 + 正交轴线） */
  function tierComposition(tier, p) {
    if (tier === 'UR') {
      return `
        <polygon points="20,180 180,20 180,82 82,180" fill="${p.accent}" opacity=".9"/>
        <circle cx="${C}" cy="${C}" r="50" fill="none" stroke="${p.wedge}" stroke-width="2.5"/>
        <circle cx="${C - 10}" cy="${C - 8}" r="30" fill="#182b6e" stroke="${p.ink}" stroke-width="1.5"/>
        <line x1="24" y1="${C}" x2="176" y2="${C}" stroke="${p.ink}" stroke-width="1.4"/>
        <line x1="${C}" y1="24" x2="${C}" y2="176" stroke="${p.ink}" stroke-width="1.4"/>
        <rect x="${C - 12}" y="${C - 12}" width="24" height="24" transform="rotate(45 ${C} ${C})" fill="${p.wedge}" stroke="${p.ink}" stroke-width="1.5"/>
        <circle cx="${C}" cy="${C}" r="5" fill="${p.bg}"/>`;
    }
    if (tier === 'SSR') {
      return `
        <polygon points="24,172 176,34 176,72 62,172" fill="${p.accent}" opacity=".85"/>
        <circle cx="${C}" cy="${C}" r="46" fill="none" stroke="${p.ink}" stroke-width="2"/>
        <circle cx="${C + 12}" cy="${C - 10}" r="22" fill="${p.wedge}" opacity=".92"/>
        <line x1="30" y1="${C}" x2="170" y2="${C}" stroke="${p.ink}" stroke-width="1.4"/>
        <line x1="${C}" y1="30" x2="${C}" y2="170" stroke="${p.ink}" stroke-width="1.4"/>
        <rect x="${C - 9}" y="${C - 9}" width="18" height="18" fill="${p.bg}" stroke="${p.ink}" stroke-width="1.8"/>`;
    }
    if (tier === 'SR') {
      return `
        <polygon points="28,160 172,46 172,74 56,160" fill="${p.accent}" opacity=".22"/>
        <circle cx="${C}" cy="${C}" r="42" fill="none" stroke="${p.accent}" stroke-width="2"/>
        <circle cx="${C - 14}" cy="${C}" r="18" fill="${p.wedge}" opacity=".9"/>
        <rect x="${C - 4}" y="${C - 26}" width="32" height="52" fill="none" stroke="${p.ink}" stroke-width="1.8"/>
        <line x1="36" y1="${C}" x2="164" y2="${C}" stroke="${p.ink}" stroke-width="1.2"/>`;
    }
    if (tier === 'R') {
      return `
        <rect x="34" y="34" width="54" height="132" fill="${p.accent}" opacity=".16"/>
        <circle cx="${C + 8}" cy="${C}" r="36" fill="none" stroke="${p.accent}" stroke-width="2"/>
        <polygon points="${C - 22},${C + 24} ${C + 30},${C - 24} ${C + 30},${C + 24}" fill="${p.wedge}" opacity=".88"/>
        <line x1="34" y1="${C}" x2="166" y2="${C}" stroke="${p.ink}" stroke-width="1.2"/>`;
    }
    return `
      <line x1="34" y1="166" x2="166" y2="34" stroke="${p.ink}" stroke-width="1.6"/>
      <circle cx="${C}" cy="${C}" r="34" fill="none" stroke="${p.ink}" stroke-width="1.8"/>
      <rect x="${C - 11}" y="${C - 11}" width="22" height="22" fill="${p.wedge}"/>`;
  }

  /* 一张卡背：构成主义套准角标 + 稀有度抽象几何构图 + 等宽标号 */
  function cardBack(tier) {
    const key = String(tier);
    const hit = CACHE.get(key);
    if (hit !== undefined) return hit;

    const known = Object.prototype.hasOwnProperty.call(PALETTE, tier);
    const p = known ? PALETTE[tier] : PALETTE.N;
    const safeTier = known ? tier : 'N';
    const label = known ? tier : escapeText(key);

    const svg = `<svg class="card-back-svg" viewBox="0 0 ${S} ${S}" width="100%" height="100%" aria-hidden="true">
      <rect x="0" y="0" width="${S}" height="${S}" fill="${p.bg}"/>
      <rect x="10" y="10" width="${S - 20}" height="${S - 20}" fill="none" stroke="${p.ink}" stroke-width="2"/>
      <rect x="16" y="16" width="${S - 32}" height="5" fill="${p.accent}"/>
      ${tierComposition(safeTier, p)}
      <g stroke="${p.ink}" stroke-width="1.6">
        <line x1="22" y1="30" x2="36" y2="30"/><line x1="22" y1="30" x2="22" y2="44"/>
        <line x1="${S - 22}" y1="30" x2="${S - 36}" y2="30"/><line x1="${S - 22}" y1="30" x2="${S - 22}" y2="44"/>
        <line x1="22" y1="${S - 22}" x2="36" y2="${S - 22}"/><line x1="22" y1="${S - 22}" x2="22" y2="${S - 36}"/>
        <line x1="${S - 22}" y1="${S - 22}" x2="${S - 36}" y2="${S - 22}"/><line x1="${S - 22}" y1="${S - 22}" x2="${S - 22}" y2="${S - 36}"/>
      </g>
      <rect x="${C - 26}" y="${S - 36}" width="52" height="16" fill="${p.ink}"/>
      <text x="${C}" y="${S - 24}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="10" font-weight="800" letter-spacing="3" fill="${p.bg}">${label}</text>
    </svg>`;
    if (CACHE.size < MAX_CACHE) CACHE.set(key, svg);
    return svg;
  }

  root.MysticaCardBack = { cardBack };
})(typeof window !== 'undefined' ? window : globalThis);
