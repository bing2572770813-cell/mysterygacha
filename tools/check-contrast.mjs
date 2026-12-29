// WCAG 2.2 令牌对比度门禁：解析 css/tokens.css 与样式表，校验文本 (>= 4.5:1)、
// 交互控件边框 (>= 3.0:1)、进度条填充 (>= 3.0:1) 与主标题渐变停靠点对比度。
// 用法：node tools/check-contrast.mjs [--tokens path/to/tokens.css]
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { arg, fromRoot } from './lib/common.mjs';

const TOKENS_PATH = resolve(arg('--tokens', fromRoot('css/tokens.css')));
const STYLE_PATH = fromRoot('css/style.css');
const PAGE_PATH = fromRoot('css/page.css');
const ASTRO_PATH = fromRoot('js/ui/astrolabe.js');

function parseColor(raw) {
  const s = String(raw || '').trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) {
      h = h.split('').map(c => c + c).join('');
    }
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i.exec(s);
  if (rgb) {
    return {
      r: Number(rgb[1]),
      g: Number(rgb[2]),
      b: Number(rgb[3]),
      a: rgb[4] !== undefined ? Number(rgb[4]) : 1,
    };
  }
  throw new Error(`无法解析颜色值：${raw}`);
}

function compositeOver(fg, bg) {
  const a = fg.a;
  if (a >= 1) return { r: fg.r, g: fg.g, b: fg.b, a: 1 };
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function relativeLuminance(rgb) {
  const chan = v => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * chan(rgb.r) + 0.7152 * chan(rgb.g) + 0.0722 * chan(rgb.b);
}

function contrastRatio(fgRaw, bgRaw) {
  const bg = parseColor(bgRaw);
  const fg = compositeOver(parseColor(fgRaw), bg);
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

function parseRootTokens(cssText) {
  const stripped = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const rootMatch = /:root\s*\{([\s\S]*?)\}/.exec(stripped);
  if (!rootMatch) throw new Error('未在令牌文件中找到 :root 声明块');
  const map = new Map();
  for (const m of rootMatch[1].matchAll(/(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);/g)) {
    map.set(m[1], m[2].trim());
  }
  return map;
}

const tokensCss = readFileSync(TOKENS_PATH, 'utf8');
const styleCss = readFileSync(STYLE_PATH, 'utf8');
const pageCss = readFileSync(PAGE_PATH, 'utf8');
const astroJs = readFileSync(ASTRO_PATH, 'utf8');
const tokens = parseRootTokens(tokensCss);

const getToken = name => {
  const val = tokens.get(name);
  if (!val) throw new Error(`缺少必需令牌：${name}`);
  return val;
};

// 从 css/style.css 解析 .basis-box.is-exchange 背景色与 .hero h1 em 渐变停靠点
const exchangeMatch = /\.basis-box\.is-exchange\s*\{[^}]*background\s*:\s*(#[0-9a-f]{3,8})/i.exec(styleCss);
const exchangeBg = exchangeMatch ? exchangeMatch[1] : '#f3ead9';

const heroMatch = /\.hero\s+h1\s+em\s*\{[\s\S]*?background\s*:\s*linear-gradient\(([^)]+)\)/i.exec(styleCss);
const heroStops = heroMatch ? [...heroMatch[1].matchAll(/#[0-9a-f]{3,8}/gi)].map(m => m[0]) : [];

const checks = [];
const pushPair = (group, label, fg, bg, min) => {
  const ratio = contrastRatio(fg, bg);
  checks.push({ group, label, fg, bg, min, ratio, ok: ratio >= min });
};

const surfaces = [
  ['--paper', getToken('--paper')],
  ['--paper-2', getToken('--paper-2')],
  ['--paper-3', getToken('--paper-3')],
  ['--well', getToken('--well')],
];

// 1. 正文与强调文本对比度 (>= 4.5:1, WCAG 2.2 SC 1.4.3)
for (const tok of ['--ink', '--ink-soft', '--muted', '--faint', '--gold', '--gold-2']) {
  const fg = getToken(tok);
  for (const [sName, sVal] of surfaces) {
    pushPair('text', `${tok} on ${sName}`, fg, sVal, 4.5);
  }
}
for (const [sName, sVal] of surfaces.slice(0, 2)) {
  pushPair('text', `--indigo on ${sName}`, getToken('--indigo'), sVal, 4.5);
}
for (const [sName, sVal] of surfaces.slice(0, 3)) {
  pushPair('text', `--seal on ${sName}`, getToken('--seal'), sVal, 4.5);
}
for (const tok of ['--n', '--r', '--sr', '--ssr', '--ur']) {
  pushPair('text', `${tok} on --paper-2`, getToken(tok), getToken('--paper-2'), 4.5);
}
pushPair('text', `--gold on .basis-box.is-exchange (${exchangeBg})`, getToken('--gold'), exchangeBg, 4.5);

// 2. 主标题渐变停靠点对比度 (>= 4.5:1, 同时通过 G18 与 G145)
if (heroStops.length < 2) {
  checks.push({ group: 'hero', label: '.hero h1 em 渐变停靠点解析', fg: '-', bg: getToken('--paper'), min: 4.5, ratio: 0, ok: false });
} else {
  for (const [idx, stop] of heroStops.entries()) {
    pushPair('hero', `.hero h1 em stop[${idx}] (${stop}) on --paper`, stop, getToken('--paper'), 4.5);
  }
}

// 3. 交互控件边框对比度 (>= 3.0:1, WCAG 2.2 SC 1.4.11)
const borderSurfaces = [...surfaces, ['#ffffff', '#ffffff']];
for (const tok of ['--line-control', '--line-strong', '--gold-accent']) {
  const fg = getToken(tok);
  for (const [sName, sVal] of borderSurfaces) {
    pushPair('border', `${tok} on ${sName}`, fg, sVal, 3.0);
  }
}

// 4. 进度条填充停靠点对比度 (>= 3.0:1, WCAG 2.2 SC 1.4.11 / G209)
for (const tok of ['--progress-fill-start', '--progress-fill-end']) {
  pushPair('progress', `${tok} on --well`, getToken(tok), getToken('--well'), 3.0);
}

// 4b. 抽卡记录稀有度徽章对比度 (>= 4.5:1, WCAG 2.2 SC 1.4.3)
const badgeSurfaces = [
  ['#fbf7ec', '#fbf7ec'],
  ['#ffffff', '#ffffff'],
];
for (const tier of ['UR', 'SSR', 'SR', 'R', 'N']) {
  const re = new RegExp(`\\.history-badge\\[data-tier="${tier}"\\]\\s*\\{([^}]*)\\}`, 'i');
  const m = re.exec(styleCss);
  if (!m) {
    checks.push({ group: 'badge', label: `.history-badge[data-tier="${tier}"] 规则解析`, fg: '-', bg: '-', min: 4.5, ratio: 0, ok: false });
    continue;
  }
  const bgMatch = /background\s*:\s*([^;]+);/i.exec(m[1]);
  const fgMatch = /(?:^|[;\s])color\s*:\s*([^;]+);/i.exec(m[1]);
  if (!bgMatch || !fgMatch) {
    checks.push({ group: 'badge', label: `.history-badge[data-tier="${tier}"] 色彩解析`, fg: '-', bg: '-', min: 4.5, ratio: 0, ok: false });
    continue;
  }
  const bgRaw = bgMatch[1].trim();
  const fgRaw = fgMatch[1].trim();
  for (const [sName, sVal] of badgeSurfaces) {
    const resolvedBg = compositeOver(parseColor(bgRaw), parseColor(sVal));
    const resolvedBgHex = `rgb(${Math.round(resolvedBg.r)}, ${Math.round(resolvedBg.g)}, ${Math.round(resolvedBg.b)})`;
    pushPair('badge', `.history-badge[data-tier="${tier}"] on ${sName}`, fgRaw, resolvedBgHex, 4.5);
  }
}

// 4c. 星图画布星辰对比度：已收录星辰与交互式未收录星辰在日光雪花石膏画布上均需 >= 3.0:1 (WCAG 2.2 SC 1.4.11)
const tierColorsMatch = /const\s+TIER_COLORS\s*=\s*\{([\s\S]*?)\};/.exec(astroJs);
const ownedAlphaMatch = /const\s+STAR_ALPHA_OWNED\s*=\s*([\d.]+)\s*;/.exec(astroJs);
const unownedAlphaMatch = /const\s+STAR_ALPHA_UNOWNED\s*=\s*([\d.]+)\s*;/.exec(astroJs);
const unownedLensAlphaMatch = /const\s+STAR_ALPHA_UNOWNED_LENS\s*=\s*([\d.]+)\s*;/.exec(astroJs);
if (!tierColorsMatch || !ownedAlphaMatch || !unownedAlphaMatch || !unownedLensAlphaMatch) {
  checks.push({ group: 'star', label: '星图 TIER_COLORS / STAR_ALPHA_* 常量解析', fg: '-', bg: '#f5eedc', min: 3.0, ratio: 0, ok: false });
} else {
  const starColors = new Map();
  for (const m of tierColorsMatch[1].matchAll(/\b(N|R|SR|SSR|UR)\s*:\s*['"]([^'"]+)['"]/g)) {
    starColors.set(m[1], m[2]);
  }
  const alphaStates = [
    ['owned', Number(ownedAlphaMatch[1])],
    ['unowned', Number(unownedAlphaMatch[1])],
    ['unowned-lens', Number(unownedLensAlphaMatch[1])],
  ];
  const astroCanvases = [
    ['astro-edge(#f5eedc)', '#f5eedc'],
    ['astro-center(#ffffff)', '#ffffff'],
  ];
  for (const tier of ['N', 'R', 'SR', 'SSR', 'UR']) {
    const hex = starColors.get(tier);
    if (!hex) {
      checks.push({ group: 'star', label: `星图 TIER_COLORS.${tier} 缺失`, fg: '-', bg: '#f5eedc', min: 3.0, ratio: 0, ok: false });
      continue;
    }
    const baseRgb = parseColor(hex);
    for (const [stateName, alpha] of alphaStates) {
      const rgba = `rgba(${baseRgb.r}, ${baseRgb.g}, ${baseRgb.b}, ${alpha})`;
      for (const [cName, cBg] of astroCanvases) {
        pushPair('star', `astrolabe ${tier} (${stateName}, a=${alpha}) on ${cName}`, rgba, cBg, 3.0);
      }
    }
  }
}

// 5. 结构卫生检查：无重复 :root 色彩块、forced-colors 兜底存在、所有 HTML 均先加载 tokens.css、交互控件边框使用 --line-control
const structuralIssues = [];
const requiredControlBorders = [
  ['css/style.css', styleCss, '.tile-detail-btn', /\.tile-detail-btn\s*\{[^}]*border\s*:[^;]*--line-control/i],
  ['css/style.css', styleCss, '.pd-card-item', /\.pd-card-item\s*\{[^}]*border\s*:[^;]*--line-control/i],
  ['css/style.css', styleCss, '.history-export-btn', /\.history-export-btn\s*\{[^}]*border-color\s*:[^;]*--line-control/i],
  ['css/style.css', styleCss, '.history-select', /\.history-select\s*\{[^}]*border\s*:[^;]*--line-control/i],
  ['css/style.css', styleCss, '.history-pill', /\.history-pill\s*\{[^}]*border\s*:[^;]*--line-control/i],
  ['css/style.css', styleCss, '.history-page-btn', /\.history-page-btn\s*\{[^}]*border-color\s*:[^;]*--line-control/i],
  ['css/style.css', styleCss, '.pity-hit-pill.is-early', /\.pity-hit-pill\.is-early\s*\{[^}]*border-color\s*:[^;]*--line-control/i],
  ['css/style.css', styleCss, '.pity-hit-pill.is-mid', /\.pity-hit-pill\.is-mid\s*\{[^}]*border-color\s*:[^;]*--line-control/i],
  ['css/style.css', styleCss, '.pity-hit-pill.is-late', /\.pity-hit-pill\.is-late\s*\{[^}]*border-color\s*:[^;]*--line-control/i],
  ['js/ui/astrolabe.js', astroJs, '.astro-dir-toggle', /\.astro-dir-toggle\s*\{[^}]*border\s*:[^;]*--line-control/i],
  ['js/ui/astrolabe.js', astroJs, '.astro-dir-close', /\.astro-dir-close\s*\{[^}]*border\s*:[^;]*--line-control/i],
  ['js/ui/astrolabe.js', astroJs, '.astro-dir-item', /\.astro-dir-item\s*\{[^}]*border\s*:[^;]*--line-control/i],
  ['js/ui/astrolabe.js', astroJs, '.astro-btn', /\.astro-btn\s*\{[^}]*border\s*:[^;]*--line-control/i],
  ['js/ui/astrolabe.js', astroJs, '.astro-sync-item', /\.astro-sync-item\s*\{[^}]*border\s*:[^;]*--line-control/i],
];
for (const [fileLabel, src, sel, re] of requiredControlBorders) {
  if (!re.test(src)) {
    structuralIssues.push(`${fileLabel} 中的交互控件 ${sel} 未使用 --line-control 边框令牌`);
  }
}
if (/(?:^|\n)\s*:root\s*\{/.test(styleCss.replace(/\/\*[\s\S]*?\*\//g, ''))) {
  structuralIssues.push('css/style.css 仍包含重复的 :root 令牌块');
}
if (/(?:^|\n)\s*:root\s*\{/.test(pageCss.replace(/\/\*[\s\S]*?\*\//g, ''))) {
  structuralIssues.push('css/page.css 仍包含重复的 :root 令牌块');
}
if (!/@media\s*\(\s*forced-colors\s*:\s*active\s*\)[\s\S]*?\.hero\s+h1\s+em\s*\{[\s\S]*?CanvasText/i.test(styleCss)) {
  structuralIssues.push('css/style.css 缺少 .hero h1 em 的 @media (forced-colors: active) 兜底规则');
}
for (const [file, nextCss] of [
  ['index.html', 'css/style.css'],
  ['about.html', 'css/page.css'],
  ['privacy.html', 'css/page.css'],
  ['sources.html', 'css/page.css'],
  ['404.html', '/css/page.css'],
]) {
  const html = readFileSync(fromRoot(file), 'utf8');
  const tokHref = file === '404.html' ? '/css/tokens.css' : 'css/tokens.css';
  const iTok = html.indexOf(`href="${tokHref}"`);
  const iNext = html.indexOf(`href="${nextCss}"`);
  if (iTok === -1 || iNext === -1 || iTok > iNext) {
    structuralIssues.push(`${file} 未在 ${nextCss} 之前引入 ${tokHref}`);
  }
}

const failedPairs = checks.filter(c => !c.ok);
const minText = Math.min(...checks.filter(c => c.group === 'text' || c.group === 'hero' || c.group === 'badge').map(c => c.ratio));
const minNonText = Math.min(...checks.filter(c => c.group === 'border' || c.group === 'progress' || c.group === 'star').map(c => c.ratio));

console.log(`令牌对比度检查（${checks.length} 组配色：文本最低 ${minText.toFixed(2)}:1 / 阈值 4.50:1，非文本最低 ${minNonText.toFixed(2)}:1 / 阈值 3.00:1）`);
for (const f of failedPairs) {
  console.error(`  ✖ [${f.group}] ${f.label} (${f.fg} / ${f.bg}) = ${f.ratio.toFixed(2)}:1 < ${f.min.toFixed(1)}:1`);
}
for (const s of structuralIssues) {
  console.error(`  ✖ [structure] ${s}`);
}

if (failedPairs.length > 0 || structuralIssues.length > 0) {
  console.error(`对比度门禁失败：${failedPairs.length} 组配色不达标，${structuralIssues.length} 项结构问题`);
  process.exit(1);
}
console.log('对比度全部通过（0 失败）');
