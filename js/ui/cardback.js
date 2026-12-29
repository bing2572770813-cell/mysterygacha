/* 卡背：按稀有度程序绘制的日光雪花石膏 × 鎏金星盘罗经 SVG 纹样，无外部图片资源。 */
((root) => {
  /* 对齐日光雪花石膏主调与 3D 象牙金箔卡包（#fffefb / #f9f3e4 / #f0e5cd + #c89634 / #966a16） */
  const PALETTE = {
    N: {
      bg: '#fffefb',
      bg2: '#f7f1e3',
      bg3: '#ede2cb',
      ink: '#5a4e3f',
      accent: '#b59254',
      goldHi: '#e4c786',
      goldMid: '#c4963c',
      goldLo: '#8c651c',
      halo: '#f5dfab',
      seal: '#b59254',
    },
    R: {
      bg: '#fcfdff',
      bg2: '#eef3fa',
      bg3: '#dfe9f5',
      ink: '#245896',
      accent: '#5386c2',
      goldHi: '#e3c78a',
      goldMid: '#bf933c',
      goldLo: '#84601b',
      halo: '#cfe2f8',
      seal: '#245896',
    },
    SR: {
      bg: '#fdfbff',
      bg2: '#f2ecfa',
      bg3: '#e6dcf5',
      ink: '#613ca4',
      accent: '#8e6ec9',
      goldHi: '#e5c88c',
      goldMid: '#c4963e',
      goldLo: '#8a631c',
      halo: '#e3d5f8',
      seal: '#613ca4',
    },
    SSR: {
      bg: '#fffef8',
      bg2: '#faf0d7',
      bg3: '#f0dfba',
      ink: '#825409',
      accent: '#c89634',
      goldHi: '#f0d590',
      goldMid: '#c89634',
      goldLo: '#865a10',
      halo: '#f8df96',
      seal: '#a86f12',
    },
    UR: {
      bg: '#fffbfd',
      bg2: '#f8edf2',
      bg3: '#efdde5',
      ink: '#962c64',
      accent: '#c8729e',
      goldHi: '#f0d494',
      goldMid: '#c89634',
      goldLo: '#8b425c',
      halo: '#f7d8c2',
      seal: '#a83324',
    },
  };

  /* 5:7 典藏牌比例（与 .flip-back 及 3D 函套卡包比例契合） */
  const W = 200;
  const H = 280;
  const CX = W / 2;
  const CY = 136;
  const CACHE = new Map();
  const MAX_CACHE = 32;

  /* 预计算星盘刻度路径：仅在模块初始化执行一次，热路径零三角函数分配 */
  function buildTicks(count, rIn, rOut, skipMod) {
    let d = '';
    for (let i = 0; i < count; i++) {
      if (skipMod && i % skipMod === 0) continue;
      const a = (i * Math.PI * 2) / count - Math.PI / 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const x1 = (CX + ca * rIn).toFixed(1);
      const y1 = (CY + sa * rIn).toFixed(1);
      const x2 = (CX + ca * rOut).toFixed(1);
      const y2 = (CY + sa * rOut).toFixed(1);
      d += `M${x1} ${y1}L${x2} ${y2}`;
    }
    return d;
  }

  const FINE_TICKS_D = buildTicks(36, 58.2, 61.4, 3);
  const MAJOR_TICKS_D = buildTicks(12, 55.4, 62.6, 0);
  const UR_RAYS_D = buildTicks(12, 22, 46, 0);

  /* 四角几何折角饰线与斜向接榫（单路径合批，保持极低 DOM 节点数） */
  const CORNER_BRACKETS_D =
    'M23 41V23H41M177 41V23H159M23 239V257H41M177 239V257H159' +
    'M27 34V27H34M173 34V27H166M27 246V253H34M173 246V253H166' +
    'M15 15L23 23M185 15L177 23M15 265L23 257M185 265L177 257';

  /* 顶部与底部鎏金饰线（含两端菱形微钉） */
  const FRAME_RULES_D = 'M46 31H88M112 31H154M44 252H76M124 252H156';

  /* 中央星盘子午轴线与四向指针菱标 */
  const MERIDIAN_D =
    `M${CX} 58V72M${CX} 200V214M26 ${CY}H38M162 ${CY}H174` +
    `M${CX} 53L${CX + 2.4} 55.5L${CX} 58L${CX - 2.4} 55.5Z` +
    `M${CX} 214L${CX + 2.4} 216.5L${CX} 219L${CX - 2.4} 216.5Z` +
    `M21 ${CY}L23.5 ${CY - 2.4}L26 ${CY}L23.5 ${CY + 2.4}Z` +
    `M174 ${CY}L176.5 ${CY - 2.4}L179 ${CY}L176.5 ${CY + 2.4}Z`;

  function escapeText(s) {
    return String(s).replace(
      /[&<>"']/g,
      (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
    );
  }

  function star8Path(rOuter, rMid, rInner) {
    let d = '';
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8 - Math.PI / 2;
      const r = i % 4 === 0 ? rOuter : i % 2 === 0 ? rMid : rInner;
      const x = (CX + Math.cos(a) * r).toFixed(1);
      const y = (CY + Math.sin(a) * r).toFixed(1);
      d += (i === 0 ? 'M' : 'L') + x + ' ' + y;
    }
    return d + 'Z';
  }

  const STAR8_SSR_D = star8Path(22, 13.5, 4.6);
  const STAR8_UR_D = star8Path(25, 15.5, 5.2);

  /* 稀有度专属星盘罗经中央徽章 */
  function tierOrnament(tier, p, goldRef, trimRef) {
    const compassRings =
      `<circle cx="${CX}" cy="${CY}" r="63" fill="none" stroke="${goldRef}" stroke-width="1.15" opacity=".9"/>` +
      `<circle cx="${CX}" cy="${CY}" r="55" fill="none" stroke="${p.ink}" stroke-width="0.6" opacity=".44"/>` +
      `<path d="${FINE_TICKS_D}" fill="none" stroke="${p.ink}" stroke-width="0.55" stroke-linecap="round" opacity=".36"/>` +
      `<path d="${MAJOR_TICKS_D}" fill="none" stroke="${goldRef}" stroke-width="1.05" stroke-linecap="round" opacity=".82"/>` +
      `<circle cx="${CX}" cy="${CY}" r="47.5" fill="none" stroke="${trimRef}" stroke-width="0.7" stroke-dasharray="2.2 3.8" opacity=".68"/>` +
      `<path d="${MERIDIAN_D}" fill="${goldRef}" stroke="${goldRef}" stroke-width="0.7" opacity=".76"/>`;

    if (tier === 'UR') {
      return `${compassRings}
        <path d="${UR_RAYS_D}" fill="none" stroke="${goldRef}" stroke-width="0.6" opacity=".42"/>
        <path d="M${CX} ${CY - 44}L${CX + 40} ${CY}L${CX} ${CY + 44}L${CX - 40} ${CY}Z" fill="url(#cb-ur-fill)" stroke="${trimRef}" stroke-width="1.35"/>
        <path d="M${CX} ${CY - 31}L${CX + 28} ${CY}L${CX} ${CY + 31}L${CX - 28} ${CY}Z" fill="none" stroke="${p.ink}" stroke-width="0.75" opacity=".56"/>
        <circle cx="${CX}" cy="${CY}" r="18" fill="none" stroke="${goldRef}" stroke-width="0.8" opacity=".72"/>
        <path d="${STAR8_UR_D}" fill="${trimRef}" opacity=".92"/>
        <circle cx="${CX}" cy="${CY}" r="6.2" fill="${p.seal}" stroke="${p.goldHi}" stroke-width="1.1"/>
        <circle cx="${CX}" cy="${CY}" r="2.2" fill="#fffaf5"/>`;
    }
    if (tier === 'SSR') {
      return `${compassRings}
        <circle cx="${CX}" cy="${CY}" r="38" fill="none" stroke="${goldRef}" stroke-width="0.85" opacity=".68"/>
        <path d="M${CX} ${CY - 42}L${CX + 38} ${CY}L${CX} ${CY + 42}L${CX - 38} ${CY}Z" fill="url(#cb-ssr-fill)" stroke="${goldRef}" stroke-width="1.35"/>
        <path d="M${CX} ${CY - 29}L${CX + 26} ${CY}L${CX} ${CY + 29}L${CX - 26} ${CY}Z" fill="none" stroke="${p.ink}" stroke-width="0.7" opacity=".52"/>
        <path d="${STAR8_SSR_D}" fill="${goldRef}" stroke="${p.ink}" stroke-width="0.45" opacity=".95"/>
        <circle cx="${CX}" cy="${CY}" r="4.6" fill="#fffdf6" stroke="${p.ink}" stroke-width="0.85"/>`;
    }
    if (tier === 'SR') {
      return `${compassRings}
        <circle cx="${CX}" cy="${CY}" r="37" fill="none" stroke="${p.accent}" stroke-width="0.95" opacity=".76"/>
        <path d="M${CX} ${CY - 38}L${CX + 34} ${CY}L${CX} ${CY + 38}L${CX - 34} ${CY}Z" fill="none" stroke="${p.ink}" stroke-width="1.2" opacity=".82"/>
        <path d="M${CX - 20} ${CY - 26}A26 26 0 0 1 ${CX + 20} ${CY - 26}M${CX - 20} ${CY + 26}A26 26 0 0 0 ${CX + 20} ${CY + 26}" fill="none" stroke="${p.ink}" stroke-width="0.9" opacity=".56"/>
        <path d="M${CX} ${CY - 16}L${CX + 4} ${CY - 4}L${CX + 16} ${CY}L${CX + 4} ${CY + 4}L${CX} ${CY + 16}L${CX - 4} ${CY + 4}L${CX - 16} ${CY}L${CX - 4} ${CY - 4}Z" fill="${p.ink}" opacity=".88"/>
        <circle cx="${CX}" cy="${CY}" r="4.2" fill="${p.bg}" stroke="${goldRef}" stroke-width="0.9"/>`;
    }
    if (tier === 'R') {
      return `${compassRings}
        <circle cx="${CX}" cy="${CY}" r="35" fill="none" stroke="${p.accent}" stroke-width="0.95" opacity=".76"/>
        <rect x="${CX - 22}" y="${CY - 22}" width="44" height="44" fill="none" stroke="${p.ink}" stroke-width="0.75" opacity=".46"/>
        <path d="M${CX} ${CY - 36}L${CX + 32} ${CY}L${CX} ${CY + 36}L${CX - 32} ${CY}Z" fill="none" stroke="${p.ink}" stroke-width="1.15" opacity=".82"/>
        <circle cx="${CX}" cy="${CY}" r="10.5" fill="${p.ink}" stroke="${goldRef}" stroke-width="1.05" opacity=".88"/>
        <circle cx="${CX}" cy="${CY}" r="3.8" fill="${p.bg}"/>`;
    }
    return `${compassRings}
      <circle cx="${CX}" cy="${CY}" r="34" fill="none" stroke="${goldRef}" stroke-width="0.85" opacity=".68"/>
      <path d="M${CX} ${CY - 34}L${CX + 30} ${CY}L${CX} ${CY + 34}L${CX - 30} ${CY}Z" fill="none" stroke="${p.ink}" stroke-width="1.1" opacity=".8"/>
      <path d="M${CX} ${CY - 13}L${CX + 3.2} ${CY - 3.2}L${CX + 13} ${CY}L${CX + 3.2} ${CY + 3.2}L${CX} ${CY + 13}L${CX - 3.2} ${CY + 3.2}L${CX - 13} ${CY}L${CX - 3.2} ${CY - 3.2}Z" fill="${p.ink}" opacity=".82"/>
      <circle cx="${CX}" cy="${CY}" r="3.4" fill="${p.bg}" stroke="${goldRef}" stroke-width="0.8"/>`;
  }

  function tierDefs(tier, p) {
    const id = tier.toLowerCase();
    let extra = '';
    if (tier === 'SSR') {
      extra =
        `<radialGradient id="cb-ssr-fill" cx="50%" cy="46%" r="54%">` +
        `<stop offset="0%" stop-color="#e8c26a" stop-opacity=".28"/>` +
        `<stop offset="100%" stop-color="#c89634" stop-opacity=".05"/>` +
        '</radialGradient>';
    } else if (tier === 'UR') {
      extra =
        `<linearGradient id="cb-ur-ring" x1="0%" y1="0%" x2="100%" y2="100%">` +
        `<stop offset="0%" stop-color="#9e356d"/>` +
        `<stop offset="34%" stop-color="#c89634"/>` +
        `<stop offset="68%" stop-color="#2e5e96"/>` +
        `<stop offset="100%" stop-color="#65429e"/>` +
        '</linearGradient>' +
        `<radialGradient id="cb-ur-fill" cx="50%" cy="46%" r="58%">` +
        `<stop offset="0%" stop-color="#d8ab5c" stop-opacity=".22"/>` +
        `<stop offset="100%" stop-color="#9e356d" stop-opacity=".06"/>` +
        '</radialGradient>';
    }
    return (
      '<defs>' +
      `<radialGradient id="cb-bg-${id}" cx="50%" cy="32%" r="76%">` +
      `<stop offset="0%" stop-color="${p.bg}"/>` +
      `<stop offset="56%" stop-color="${p.bg2}"/>` +
      `<stop offset="100%" stop-color="${p.bg3}"/>` +
      '</radialGradient>' +
      `<radialGradient id="cb-halo-${id}" cx="50%" cy="48.5%" r="38%">` +
      `<stop offset="0%" stop-color="${p.halo}" stop-opacity=".42"/>` +
      `<stop offset="65%" stop-color="${p.halo}" stop-opacity=".1"/>` +
      `<stop offset="100%" stop-color="${p.halo}" stop-opacity="0"/>` +
      '</radialGradient>' +
      `<linearGradient id="cb-gold-${id}" x1="0%" y1="0%" x2="100%" y2="100%">` +
      `<stop offset="0%" stop-color="${p.goldHi}"/>` +
      `<stop offset="36%" stop-color="${p.goldMid}"/>` +
      `<stop offset="68%" stop-color="${p.goldLo}"/>` +
      `<stop offset="100%" stop-color="${p.goldHi}"/>` +
      '</linearGradient>' +
      `<linearGradient id="cb-sheen-${id}" x1="8%" y1="0%" x2="92%" y2="100%">` +
      `<stop offset="0%" stop-color="#ffffff" stop-opacity=".36"/>` +
      `<stop offset="38%" stop-color="#fffaf0" stop-opacity=".08"/>` +
      `<stop offset="64%" stop-color="#ffffff" stop-opacity="0"/>` +
      `<stop offset="100%" stop-color="#d8b56a" stop-opacity=".12"/>` +
      `</linearGradient>${extra}</defs>`
    );
  }

  /* 日光雪花石膏压印卡背：温润纸感分层 + 香槟金双线花丝框 + 精密刻度星盘罗经 + 四角几何钉饰 */
  function cardBack(tier) {
    const key = String(tier);
    const hit = CACHE.get(key);
    if (hit !== undefined) return hit;

    const known = Object.prototype.hasOwnProperty.call(PALETTE, tier);
    const p = known ? PALETTE[tier] : PALETTE.N;
    const safeTier = known ? tier : 'N';
    const id = safeTier.toLowerCase();
    const label = known ? tier : escapeText(key);
    const goldRef = `url(#cb-gold-${id})`;
    const trimRef = safeTier === 'UR' ? 'url(#cb-ur-ring)' : safeTier === 'SSR' ? goldRef : p.accent;
    const outerStroke = safeTier === 'UR' ? 'url(#cb-ur-ring)' : goldRef;

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" class="card-back-svg" viewBox="0 0 ${W} ${H}" width="100%" height="100%" aria-hidden="true">${tierDefs(safeTier, p)}
      <rect x="0" y="0" width="${W}" height="${H}" fill="url(#cb-bg-${id})"/>
      <rect x="0" y="0" width="${W}" height="${H}" fill="url(#cb-halo-${id})"/>
      <rect x="0" y="0" width="${W}" height="${H}" fill="url(#cb-sheen-${id})"/>
      <rect x="9" y="9" width="${W - 18}" height="${H - 18}" rx="10" fill="none" stroke="${outerStroke}" stroke-width="1.45"/>
      <rect x="15" y="15" width="${W - 30}" height="${H - 30}" rx="6.5" fill="none" stroke="${goldRef}" stroke-width="0.8" opacity=".76"/>
      <rect x="20" y="20" width="${W - 40}" height="${H - 40}" rx="4" fill="none" stroke="${trimRef}" stroke-width="0.55" opacity=".42"/>
      <path d="${FRAME_RULES_D}" fill="none" stroke="${goldRef}" stroke-width="0.75" stroke-linecap="round" opacity=".68"/>
      <path d="M${CX} 26L${CX + 2.4} 29.5L${CX + 6} 31L${CX + 2.4} 32.5L${CX} 36L${CX - 2.4} 32.5L${CX - 6} 31L${CX - 2.4} 29.5Z" fill="${goldRef}" opacity=".88"/>
      ${tierOrnament(safeTier, p, goldRef, trimRef)}
      <path d="${CORNER_BRACKETS_D}" fill="none" stroke="${p.ink}" stroke-width="0.8" stroke-linecap="round" opacity=".52"/>
      <g fill="${goldRef}" stroke="${p.ink}" stroke-width="0.35">
        <circle cx="23" cy="23" r="1.8"/><circle cx="${W - 23}" cy="23" r="1.8"/>
        <circle cx="23" cy="${H - 23}" r="1.8"/><circle cx="${W - 23}" cy="${H - 23}" r="1.8"/>
      </g>
      <g fill="#fffefb" opacity=".9">
        <circle cx="22.5" cy="22.5" r="0.6"/><circle cx="${W - 23.5}" cy="22.5" r="0.6"/>
        <circle cx="22.5" cy="${H - 23.5}" r="0.6"/><circle cx="${W - 23.5}" cy="${H - 23.5}" r="0.6"/>
      </g>
      <text x="${CX}" y="${H - 24.5}" dx="2" text-anchor="middle" font-size="9.5" font-weight="600" letter-spacing="4" fill="${p.ink}" opacity=".88">${label}</text>
    </svg>`;
    if (CACHE.size < MAX_CACHE) CACHE.set(key, svg);
    return svg;
  }

  root.MysticaCardBack = { cardBack };
})(typeof window !== 'undefined' ? window : globalThis);
