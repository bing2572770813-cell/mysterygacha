/* 卡背：按稀有度程序绘制的温润羊皮纸压印烫金 SVG 纹样，无外部图片资源。 */
(function (root) {
  'use strict';

  const PALETTE = {
    N: { bg: '#fffefb', bg2: '#f5efe2', ink: '#5e5346', accent: '#b8a27c', glow: '#d4c09a' },
    R: { bg: '#fafcff', bg2: '#eaf1fa', ink: '#2560a3', accent: '#6291c9', glow: '#8ab2e0' },
    SR: { bg: '#fcfaff', bg2: '#efe8fa', ink: '#6741ad', accent: '#997ad4', glow: '#baa0ea' },
    SSR: { bg: '#fffdf5', bg2: '#f8ecd0', ink: '#8f5e0c', accent: '#d4a23e', glow: '#ebc56a' },
    UR: { bg: '#fffafc', bg2: '#f7e8f0', ink: '#9e306a', accent: '#cc74a3', glow: '#e0b458' },
  };

  const S = 200;
  const C = S / 2;
  const CACHE = new Map();
  const MAX_CACHE = 32;

  function escapeText(s) {
    return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  /* 稀有度专属星盘罗经中央纹饰：羊皮纸底压印古铜/矿物细线 */
  function tierOrnament(tier, p) {
    const ticks = `<g stroke="${p.ink}" stroke-width="0.7" opacity=".42">
      <line x1="${C}" y1="34" x2="${C}" y2="44"/><line x1="${C}" y1="${S - 34}" x2="${C}" y2="${S - 44}"/>
      <line x1="34" y1="${C}" x2="44" y2="${C}"/><line x1="${S - 34}" y1="${C}" x2="${S - 44}" y2="${C}"/>
    </g>`;
    if (tier === 'UR') {
      return `${ticks}
        <circle cx="${C}" cy="${C}" r="56" fill="none" stroke="url(#cb-ur-ring)" stroke-width="1.15" stroke-dasharray="2.5 4.5" opacity=".88"/>
        <circle cx="${C}" cy="${C}" r="43" fill="none" stroke="${p.ink}" stroke-width="0.85" opacity=".55"/>
        <path d="M${C} 38 L${C + 37} ${C} L${C} ${S - 38} L${C - 37} ${C} Z" fill="url(#cb-ur-fill)" stroke="url(#cb-ur-ring)" stroke-width="1.35"/>
        <path d="M${C} 52 L${C + 24} ${C} L${C} ${S - 52} L${C - 24} ${C} Z" fill="none" stroke="${p.ink}" stroke-width="0.75" opacity=".58"/>
        <path d="M${C} ${C - 20} L${C + 4.5} ${C - 4.5} L${C + 20} ${C} L${C + 4.5} ${C + 4.5} L${C} ${C + 20} L${C - 4.5} ${C + 4.5} L${C - 20} ${C} L${C - 4.5} ${C - 4.5} Z" fill="url(#cb-ur-ring)" opacity=".92"/>
        <circle cx="${C}" cy="${C}" r="3.8" fill="#fbf2f6" opacity=".95"/>`;
    }
    if (tier === 'SSR') {
      return `${ticks}
        <circle cx="${C}" cy="${C}" r="50" fill="none" stroke="url(#cb-ssr-gold)" stroke-width="1.15" opacity=".84"/>
        <circle cx="${C}" cy="${C}" r="39" fill="none" stroke="${p.ink}" stroke-width="0.7" stroke-dasharray="2 3.5" opacity=".54"/>
        <path d="M${C} 41 L${C + 35} ${C} L${C} ${S - 41} L${C - 35} ${C} Z" fill="url(#cb-ssr-fill)" stroke="url(#cb-ssr-gold)" stroke-width="1.35"/>
        <path d="M${C} ${C - 16} L${C + 3.8} ${C - 3.8} L${C + 16} ${C} L${C + 3.8} ${C + 3.8} L${C} ${C + 16} L${C - 3.8} ${C + 3.8} L${C - 16} ${C} L${C - 3.8} ${C - 3.8} Z" fill="${p.ink}" opacity=".9"/>
        <circle cx="${C}" cy="${C}" r="3.4" fill="#fcf6e6"/>`;
    }
    if (tier === 'SR') {
      return `${ticks}
        <circle cx="${C}" cy="${C}" r="44" fill="none" stroke="${p.accent}" stroke-width="1.05" opacity=".82"/>
        <path d="M${C} 44 L${C + 32} ${C} L${C} ${S - 44} L${C - 32} ${C} Z" fill="none" stroke="${p.ink}" stroke-width="1.25" opacity=".84"/>
        <path d="M${C - 18} ${C - 26} A 26 26 0 0 1 ${C + 18} ${C - 26}" fill="none" stroke="${p.ink}" stroke-width="0.85" opacity=".55"/>
        <path d="M${C - 18} ${C + 26} A 26 26 0 0 0 ${C + 18} ${C + 26}" fill="none" stroke="${p.ink}" stroke-width="0.85" opacity=".55"/>
        <circle cx="${C}" cy="${C}" r="9.5" fill="${p.ink}" opacity=".85"/>
        <circle cx="${C}" cy="${C}" r="3.8" fill="${p.bg}"/>`;
    }
    if (tier === 'R') {
      return `${ticks}
        <circle cx="${C}" cy="${C}" r="38" fill="none" stroke="${p.accent}" stroke-width="1" opacity=".78"/>
        <path d="M${C} 46 L${C + 30} ${C} L${C} ${S - 46} L${C - 30} ${C} Z" fill="none" stroke="${p.ink}" stroke-width="1.2" opacity=".82"/>
        <rect x="${C - 16}" y="${C - 16}" width="32" height="32" fill="none" stroke="${p.ink}" stroke-width="0.75" opacity=".44"/>
        <circle cx="${C}" cy="${C}" r="8" fill="${p.ink}" opacity=".85"/>
        <circle cx="${C}" cy="${C}" r="3" fill="${p.bg}"/>`;
    }
    return `${ticks}
      <circle cx="${C}" cy="${C}" r="34" fill="none" stroke="${p.accent}" stroke-width="0.8" opacity=".58"/>
      <path d="M${C} 48 L${C + 28} ${C} L${C} ${S - 48} L${C - 28} ${C} Z" fill="none" stroke="${p.ink}" stroke-width="1.15" opacity=".82"/>
      <circle cx="${C}" cy="${C}" r="7.5" fill="${p.ink}" opacity=".82"/>
      <circle cx="${C}" cy="${C}" r="2.8" fill="${p.bg}"/>`;
  }

  function tierDefs(tier, p) {
    const id = tier.toLowerCase();
    let extra = '';
    if (tier === 'SSR') {
      extra = `
        <linearGradient id="cb-ssr-gold" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#c49438"/><stop offset="50%" stop-color="#825710"/><stop offset="100%" stop-color="#b88830"/>
        </linearGradient>
        <radialGradient id="cb-ssr-fill" cx="50%" cy="45%" r="55%">
          <stop offset="0%" stop-color="#d4ab58" stop-opacity=".22"/><stop offset="100%" stop-color="#b88830" stop-opacity=".04"/>
        </radialGradient>`;
    } else if (tier === 'UR') {
      extra = `
        <linearGradient id="cb-ur-ring" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#9e356d"/><stop offset="35%" stop-color="#b5832c"/><stop offset="68%" stop-color="#2e5e96"/><stop offset="100%" stop-color="#65429e"/>
        </linearGradient>
        <radialGradient id="cb-ur-fill" cx="50%" cy="45%" r="58%">
          <stop offset="0%" stop-color="#cfa45a" stop-opacity=".18"/><stop offset="100%" stop-color="#9e356d" stop-opacity=".05"/>
        </radialGradient>`;
    }
    return `<defs>
      <radialGradient id="cb-bg-${id}" cx="50%" cy="35%" r="78%">
        <stop offset="0%" stop-color="${p.bg}"/><stop offset="100%" stop-color="${p.bg2}"/>
      </radialGradient>${extra}
    </defs>`;
  }

  /* 一张温润羊皮纸压印卡背：同心双线框 + 稀有度星盘纹章 + 四角星钉刻线 */
  function cardBack(tier) {
    const key = String(tier);
    const hit = CACHE.get(key);
    if (hit !== undefined) return hit;

    const known = Object.prototype.hasOwnProperty.call(PALETTE, tier);
    const p = known ? PALETTE[tier] : PALETTE.N;
    const safeTier = known ? tier : 'N';
    const label = known ? tier : escapeText(key);
    const outerStroke = safeTier === 'UR' ? 'url(#cb-ur-ring)' : (safeTier === 'SSR' ? 'url(#cb-ssr-gold)' : p.accent);
    const bgRef = `url(#cb-bg-${safeTier.toLowerCase()})`;

    const svg = `<svg class="card-back-svg" viewBox="0 0 ${S} ${S}" width="100%" height="100%" aria-hidden="true">${tierDefs(safeTier, p)}
      <rect x="0" y="0" width="${S}" height="${S}" fill="${bgRef}"/>
      <rect x="10" y="10" width="${S - 20}" height="${S - 20}" rx="8" fill="none" stroke="${outerStroke}" stroke-width="1.35"/>
      <rect x="18" y="18" width="${S - 36}" height="${S - 36}" rx="4" fill="none" stroke="${p.ink}" stroke-width="0.7" opacity=".38"/>
      ${tierOrnament(safeTier, p)}
      <g stroke="${p.ink}" stroke-width="0.85" opacity=".52">
        <line x1="28" y1="28" x2="44" y2="28"/><line x1="28" y1="28" x2="28" y2="44"/>
        <line x1="${S - 28}" y1="28" x2="${S - 44}" y2="28"/><line x1="${S - 28}" y1="28" x2="${S - 28}" y2="44"/>
        <line x1="28" y1="${S - 28}" x2="44" y2="${S - 28}"/><line x1="28" y1="${S - 28}" x2="28" y2="${S - 44}"/>
        <line x1="${S - 28}" y1="${S - 28}" x2="${S - 44}" y2="${S - 28}"/><line x1="${S - 28}" y1="${S - 28}" x2="${S - 28}" y2="${S - 44}"/>
      </g>
      <g fill="${p.ink}" opacity=".62">
        <circle cx="24" cy="24" r="1.4"/><circle cx="${S - 24}" cy="24" r="1.4"/>
        <circle cx="24" cy="${S - 24}" r="1.4"/><circle cx="${S - 24}" cy="${S - 24}" r="1.4"/>
      </g>
      <text x="${C}" y="${S - 25}" text-anchor="middle" font-size="9.5" font-weight="600" letter-spacing="4" fill="${p.ink}" opacity=".86">${label}</text>
    </svg>`;
    if (CACHE.size < MAX_CACHE) CACHE.set(key, svg);
    return svg;
  }

  root.MysticaCardBack = { cardBack };
})(typeof window !== 'undefined' ? window : globalThis);
