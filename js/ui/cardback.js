/* 卡背：按稀有度程序绘制的 SVG 纹样，无图片资源。 */
(function (root) {
  'use strict';

  const PALETTE = {
    N: { bg: '#efe9dc', bg2: '#e6decb', ink: '#807a6d', accent: '#c5b89e', glow: '#b8aa90' },
    R: { bg: '#e8eefb', bg2: '#dce6f8', ink: '#3566ba', accent: '#9ebce8', glow: '#6694de' },
    SR: { bg: '#f1eafc', bg2: '#e5daf8', ink: '#6e43c4', accent: '#bfa6ec', glow: '#9570e0' },
    SSR: { bg: '#fbf3dc', bg2: '#f4e3b8', ink: '#a87414', accent: '#deb85f', glow: '#e8c468' },
    UR: { bg: '#fbf0fc', bg2: '#efe6fb', ink: '#a4438a', accent: '#d89ec8', glow: '#c87dd4' },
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

  /* 稀有度专属中央纹饰：克制、精致、层次分明 */
  function tierOrnament(tier, p) {
    if (tier === 'UR') {
      return `
        <circle cx="${C}" cy="${C}" r="54" fill="none" stroke="url(#cb-ur-ring)" stroke-width="1.2" stroke-dasharray="3 4" opacity=".85"/>
        <circle cx="${C}" cy="${C}" r="42" fill="none" stroke="${p.ink}" stroke-width="0.9" opacity=".55"/>
        <path d="M${C} 40 L${C + 36} ${C} L${C} ${S - 40} L${C - 36} ${C} Z" fill="url(#cb-ur-fill)" stroke="url(#cb-ur-ring)" stroke-width="1.4"/>
        <path d="M${C} 52 L${C + 24} ${C} L${C} ${S - 52} L${C - 24} ${C} Z" fill="none" stroke="${p.ink}" stroke-width="0.8" opacity=".6"/>
        <path d="M${C} ${C - 20} L${C + 5} ${C - 5} L${C + 20} ${C} L${C + 5} ${C + 5} L${C} ${C + 20} L${C - 5} ${C + 5} L${C - 20} ${C} L${C - 5} ${C - 5} Z" fill="url(#cb-ur-ring)" opacity=".92"/>
        <circle cx="${C}" cy="${C}" r="4.2" fill="#fffdf8" opacity=".95"/>`;
    }
    if (tier === 'SSR') {
      return `
        <circle cx="${C}" cy="${C}" r="48" fill="none" stroke="url(#cb-ssr-gold)" stroke-width="1.2" opacity=".75"/>
        <circle cx="${C}" cy="${C}" r="38" fill="none" stroke="${p.ink}" stroke-width="0.7" stroke-dasharray="2 3" opacity=".5"/>
        <path d="M${C} 42 L${C + 34} ${C} L${C} ${S - 42} L${C - 34} ${C} Z" fill="url(#cb-ssr-fill)" stroke="url(#cb-ssr-gold)" stroke-width="1.4"/>
        <g stroke="${p.ink}" stroke-width="0.9" opacity=".55">
          <line x1="${C}" y1="36" x2="${C}" y2="54"/><line x1="${C}" y1="${S - 36}" x2="${C}" y2="${S - 54}"/>
          <line x1="56" y1="${C}" x2="72" y2="${C}"/><line x1="${S - 56}" y1="${C}" x2="${S - 72}" y2="${C}"/>
        </g>
        <path d="M${C} ${C - 16} L${C + 4} ${C - 4} L${C + 16} ${C} L${C + 4} ${C + 4} L${C} ${C + 16} L${C - 4} ${C + 4} L${C - 16} ${C} L${C - 4} ${C - 4} Z" fill="${p.ink}" opacity=".88"/>
        <circle cx="${C}" cy="${C}" r="3.6" fill="#fff8e4"/>`;
    }
    if (tier === 'SR') {
      return `
        <circle cx="${C}" cy="${C}" r="42" fill="none" stroke="${p.accent}" stroke-width="1.1" opacity=".8"/>
        <path d="M${C} 44 L${C + 32} ${C} L${C} ${S - 44} L${C - 32} ${C} Z" fill="none" stroke="${p.ink}" stroke-width="1.3" opacity=".82"/>
        <path d="M${C - 18} ${C - 26} A 26 26 0 0 1 ${C + 18} ${C - 26}" fill="none" stroke="${p.ink}" stroke-width="0.9" opacity=".55"/>
        <path d="M${C - 18} ${C + 26} A 26 26 0 0 0 ${C + 18} ${C + 26}" fill="none" stroke="${p.ink}" stroke-width="0.9" opacity=".55"/>
        <circle cx="${C}" cy="${C}" r="10" fill="${p.ink}" opacity=".82"/>
        <circle cx="${C}" cy="${C}" r="4" fill="${p.bg}"/>`;
    }
    if (tier === 'R') {
      return `
        <circle cx="${C}" cy="${C}" r="36" fill="none" stroke="${p.accent}" stroke-width="1" opacity=".75"/>
        <path d="M${C} 46 L${C + 30} ${C} L${C} ${S - 46} L${C - 30} ${C} Z" fill="none" stroke="${p.ink}" stroke-width="1.25" opacity=".82"/>
        <rect x="${C - 16}" y="${C - 16}" width="32" height="32" fill="none" stroke="${p.ink}" stroke-width="0.8" opacity=".42"/>
        <circle cx="${C}" cy="${C}" r="8.5" fill="${p.ink}" opacity=".85"/>`;
    }
    return `
      <path d="M${C} 46 L${C + 30} ${C} L${C} ${S - 46} L${C - 30} ${C} Z" fill="none" stroke="${p.ink}" stroke-width="1.2" opacity=".8"/>
      <circle cx="${C}" cy="${C}" r="8.5" fill="${p.ink}" opacity=".82"/>`;
  }

  function tierDefs(tier, p) {
    const id = tier.toLowerCase();
    let extra = '';
    if (tier === 'SSR') {
      extra = `
        <linearGradient id="cb-ssr-gold" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#e8c86e"/><stop offset="50%" stop-color="#a87414"/><stop offset="100%" stop-color="#f0d58a"/>
        </linearGradient>
        <radialGradient id="cb-ssr-fill" cx="50%" cy="45%" r="55%">
          <stop offset="0%" stop-color="#fff8de" stop-opacity=".85"/><stop offset="100%" stop-color="#e6c164" stop-opacity=".2"/>
        </radialGradient>`;
    } else if (tier === 'UR') {
      extra = `
        <linearGradient id="cb-ur-ring" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#d7549a"/><stop offset="35%" stop-color="#c8892a"/><stop offset="68%" stop-color="#2f7fd8"/><stop offset="100%" stop-color="#8a5bd0"/>
        </linearGradient>
        <radialGradient id="cb-ur-fill" cx="50%" cy="45%" r="58%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity=".9"/><stop offset="100%" stop-color="#d89ec8" stop-opacity=".22"/>
        </radialGradient>`;
    }
    return `<defs>
      <linearGradient id="cb-bg-${id}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${p.bg}"/><stop offset="100%" stop-color="${p.bg2}"/>
      </linearGradient>${extra}
    </defs>`;
  }

  /* 一张卡背：同心方框 + 稀有度纹章 + 四角刻线，纯 SVG 无图片资源 */
  function cardBack(tier) {
    const key = String(tier);
    const hit = CACHE.get(key);
    if (hit !== undefined) return hit;

    const known = Object.prototype.hasOwnProperty.call(PALETTE, tier);
    const p = known ? PALETTE[tier] : PALETTE.N;
    const safeTier = known ? tier : 'N';
    const label = known ? tier : escapeText(key);
    const outerStroke =
      safeTier === 'UR' ? 'url(#cb-ur-ring)' : safeTier === 'SSR' ? 'url(#cb-ssr-gold)' : p.accent;
    const bgRef = `url(#cb-bg-${safeTier.toLowerCase()})`;

    const svg = `<svg class="card-back-svg" viewBox="0 0 ${S} ${S}" width="100%" height="100%" aria-hidden="true">${tierDefs(safeTier, p)}
      <rect x="0" y="0" width="${S}" height="${S}" fill="${bgRef}"/>
      <rect x="10" y="10" width="${S - 20}" height="${S - 20}" rx="8" fill="none" stroke="${outerStroke}" stroke-width="1.5"/>
      <rect x="19" y="19" width="${S - 38}" height="${S - 38}" rx="4" fill="none" stroke="${p.ink}" stroke-width="0.8" opacity=".48"/>
      ${tierOrnament(safeTier, p)}
      <g stroke="${p.ink}" stroke-width="0.85" opacity=".48">
        <line x1="30" y1="30" x2="48" y2="30"/><line x1="30" y1="30" x2="30" y2="48"/>
        <line x1="${S - 30}" y1="30" x2="${S - 48}" y2="30"/><line x1="${S - 30}" y1="30" x2="${S - 30}" y2="48"/>
        <line x1="30" y1="${S - 30}" x2="48" y2="${S - 30}"/><line x1="30" y1="${S - 30}" x2="30" y2="${S - 48}"/>
        <line x1="${S - 30}" y1="${S - 30}" x2="${S - 48}" y2="${S - 30}"/><line x1="${S - 30}" y1="${S - 30}" x2="${S - 30}" y2="${S - 48}"/>
      </g>
      <text x="${C}" y="${S - 26}" text-anchor="middle" font-size="10" font-weight="600" letter-spacing="4" fill="${p.ink}" opacity=".76">${label}</text>
    </svg>`;
    if (CACHE.size < MAX_CACHE) CACHE.set(key, svg);
    return svg;
  }

  root.MysticaCardBack = { cardBack };
})(typeof window !== 'undefined' ? window : globalThis);
