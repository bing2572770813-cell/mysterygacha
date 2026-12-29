/* 存图：卡面分享图与十连分享图，画在 canvas 上导出 PNG；并供分享文案与剪贴板兜底共用。 */
import { ctx } from './ctx.js';
import { toast } from './dom.js';
import { cardCode } from './catalog.js';
import { ensureFace } from './lazy-lib.js';

function safeToast(msg) {
  if (!msg || typeof document === 'undefined') return;
  try { toast(msg); } catch {}
}

async function ensureLoreSafe() {
  if (typeof window === 'undefined') return false;
  try {
    const mod = await import('./entries.js');
    if (mod && typeof mod.ensureLore === 'function') return await mod.ensureLore();
  } catch {}
  return false;
}

function cleanText(v) {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

function trimSnippet(v, maxLen = 60) {
  const s = cleanText(v).replace(/\s+/g, ' ');
  if (!s || s === '—') return '';
  if (s.length <= maxLen) return s;
  return s.slice(0, Math.max(1, maxLen - 1)).trimEnd() + '…';
}

function sanitizeUrlBase(raw) {
  const s = cleanText(raw);
  if (!s) return '';
  if (/^(?:javascript|vbscript|data):/i.test(s)) return '';
  return s.split('#')[0];
}

function isAbortError(err) {
  return Boolean(err && (err.name === 'AbortError' || err.code === 20));
}

export function formatCardShareUrl(cardOrId, { baseUrl } = {}) {
  const id = typeof cardOrId === 'string'
    ? cardOrId.trim()
    : (cardOrId && typeof cardOrId === 'object' ? cleanText(cardOrId.id) : '');
  const hash = id ? `#card/${encodeURIComponent(id)}` : '';

  const explicitBase = sanitizeUrlBase(baseUrl);
  if (explicitBase) return hash ? `${explicitBase}${hash}` : explicitBase;

  if (id && typeof ctx.cardUrl === 'function') {
    try {
      const fromCtx = cleanText(ctx.cardUrl(id));
      if (fromCtx && !/^(?:javascript|vbscript|data):/i.test(fromCtx)) return fromCtx;
    } catch {}
  }

  if (typeof location !== 'undefined' && location && location.origin && location.origin !== 'null') {
    const path = typeof location.pathname === 'string' ? location.pathname : '/';
    const base = `${location.origin}${path}`;
    return hash ? `${base}${hash}` : base;
  }

  return hash;
}

function resolveCardInput(cardOrId, pool) {
  if (cardOrId && typeof cardOrId === 'object') return cardOrId;
  const id = cleanText(cardOrId);
  const p = pool || ctx.pool;
  if (id && p && typeof p.card === 'function') return p.card(id) || null;
  return null;
}

function safeFilenameToken(id) {
  const cleaned = cleanText(id).replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'card';
}

export function buildCardSharePayload(cardOrId, { pool = ctx.pool, save = ctx.save, baseUrl } = {}) {
  const c = resolveCardInput(cardOrId, pool);
  const rawId = c ? cleanText(c.id) : (typeof cardOrId === 'string' ? cardOrId.trim() : '');
  const url = formatCardShareUrl(c || rawId, { baseUrl });
  const filename = `symbol-${safeFilenameToken(rawId)}.png`;

  if (!c) {
    const title = '符号抽卡 · 图鉴';
    const text = '符号抽卡 · 符号卡';
    return {
      title,
      text,
      url,
      summary: url ? `${text}\n${url}` : text,
      filename,
      code: 'MY-001',
    };
  }

  const code = cardCode(c, pool);
  const rarity = cleanText(c.rarity) || 'N';
  const nameCn = cleanText(c.name_cn) || rawId || '未名符号';
  const nameOrig = cleanText(c.name_orig);
  const tradition = cleanText(c.tradition);
  const system = cleanText(c.system);
  const era = cleanText(c.era);
  const flavor = trimSnippet(c.flavor, 56);
  const meaning = trimSnippet(c.meaning, 64);

  const title = tradition ? `${tradition} · ${nameCn}` : `符号抽卡 · ${nameCn}`;
  const head = `【${code} · ${rarity}】${nameCn}${nameOrig && nameOrig !== '—' ? `（${nameOrig}）` : ''}`;
  const originParts = [tradition, system, era && era !== '—' ? era : ''].filter(Boolean);
  const lines = [head];
  if (originParts.length) lines.push(originParts.join(' · '));
  if (flavor) lines.push(`「${flavor}」`);
  else if (meaning) lines.push(meaning);

  const badge = collectorBadgeText(c, { save, pool });
  lines.push(badge ? `符号抽卡 · ${badge}` : '符号抽卡');

  const text = lines.join('\n');
  const summary = url ? `${text}\n${url}` : text;
  return { title, text, url, summary, filename, code };
}

export function buildTenSharePayload(list, { pool = ctx.pool, save = ctx.save, baseUrl } = {}) {
  const items = Array.isArray(list) ? list.filter(r => r && typeof r === 'object').slice(0, 10) : [];
  const cards = items
    .map(r => (pool && typeof pool.card === 'function' ? pool.card(r.id) : null))
    .filter(Boolean);
  const newCount = items.filter(r => Boolean(r.isNew)).length;
  const urCards = cards.filter(c => c.rarity === 'UR');
  const ssrCards = cards.filter(c => c.rarity === 'SSR');

  const stats = [`新收录 ${newCount} 张`];
  if (urCards.length) stats.push(`UR ×${urCards.length}`);
  if (ssrCards.length) stats.push(`SSR ×${ssrCards.length}`);

  const highlights = [...urCards, ...ssrCards]
    .slice(0, 3)
    .map(c => `${cleanText(c.name_cn)}（${cleanText(c.rarity)}）`)
    .filter(Boolean);

  const lines = [`十连结果 · ${stats.join(' · ')}`];
  if (highlights.length) lines.push(`高稀有收获：${highlights.join('、')}`);

  const unique = save && save.cards && typeof save.cards === 'object' ? Object.keys(save.cards).length : 0;
  const total = pool && Number.isFinite(pool.size) ? pool.size : 0;
  if (unique > 0 && total > 0) lines.push(`符号抽卡 · 图鉴进度 ${unique}/${total}`);
  else lines.push('符号抽卡');

  const url = formatCardShareUrl('', { baseUrl });
  const text = lines.join('\n');
  return {
    title: '符号抽卡 · 十连结果',
    text,
    url,
    summary: url ? `${text}\n${url}` : text,
    filename: 'symbols-ten.png',
  };
}

export function buildCollectionSharePayload(save = ctx.save, { pool = ctx.pool, baseUrl } = {}) {
  const cardMap = save && save.cards && typeof save.cards === 'object' ? save.cards : {};
  const ownedIds = Object.keys(cardMap).filter(id => Number(cardMap[id]) > 0);
  const unique = ownedIds.length;
  const total = pool && Number.isFinite(pool.size) && pool.size > 0 ? pool.size : 0;
  const pct = total > 0 ? ((unique / total) * 100).toFixed(1) : null;
  const favCount = Array.isArray(save?.fav) ? save.fav.length : 0;

  let urCount = 0;
  let ssrCount = 0;
  if (pool && typeof pool.card === 'function') {
    for (const id of ownedIds) {
      const c = pool.card(id);
      if (!c) continue;
      if (c.rarity === 'UR') urCount++;
      else if (c.rarity === 'SSR') ssrCount++;
    }
  }

  const progress = total > 0 ? `已收录 ${unique} / ${total}（${pct}%）` : `已收录 ${unique} 枚符号`;
  const badges = [];
  if (favCount > 0) badges.push(`已收藏 ${favCount}`);
  if (urCount > 0) badges.push(`UR ×${urCount}`);
  if (ssrCount > 0) badges.push(`SSR ×${ssrCount}`);

  const lines = ['符号抽卡 · 收集进度', progress];
  if (badges.length) lines.push(badges.join(' · '));
  const url = formatCardShareUrl('', { baseUrl });
  const text = lines.join('\n');

  return {
    title: '符号抽卡 · 收集进度',
    text,
    url,
    summary: url ? `${text}\n${url}` : text,
    stats: { unique, total, pct: pct !== null ? Number(pct) : null, favCount, urCount, ssrCount },
  };
}

export async function copyShareText(text, opts = {}) {
  const str = cleanText(text);
  if (!str) return { ok: false, method: 'empty' };

  const nav = opts && 'navigator' in opts
    ? opts.navigator
    : (typeof navigator !== 'undefined' ? navigator : null);
  const doc = opts && 'document' in opts
    ? opts.document
    : (typeof document !== 'undefined' ? document : null);

  if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
    try {
      await nav.clipboard.writeText(str);
      return { ok: true, method: 'clipboard' };
    } catch {
      // Fall through cleanly to execCommand fallback
    }
  }

  if (doc && typeof doc.createElement === 'function' && doc.body && typeof doc.execCommand === 'function') {
    let ta = null;
    try {
      ta = doc.createElement('textarea');
      ta.value = str;
      ta.setAttribute?.('readonly', '');
      if (ta.style) {
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        ta.style.opacity = '0';
      }
      doc.body.appendChild(ta);
      ta.select?.();
      ta.setSelectionRange?.(0, str.length);
      const copied = Boolean(doc.execCommand('copy'));
      return { ok: copied, method: copied ? 'execCommand' : 'error' };
    } catch {
      return { ok: false, method: 'error' };
    } finally {
      if (ta) {
        try {
          if (typeof ta.remove === 'function') ta.remove();
          else if (doc.body && typeof doc.body.removeChild === 'function') doc.body.removeChild(ta);
        } catch {}
      }
    }
  }

  return { ok: false, method: 'unsupported' };
}

export async function sharePayload(payload, opts = {}) {
  const nav = opts && 'navigator' in opts
    ? opts.navigator
    : (typeof navigator !== 'undefined' ? navigator : null);
  const doc = opts && 'document' in opts
    ? opts.document
    : (typeof document !== 'undefined' ? document : null);
  const notify = opts?.notify !== false;

  const p = typeof payload === 'string'
    ? { text: payload }
    : (payload && typeof payload === 'object' ? payload : {});
  const title = cleanText(p.title);
  const text = cleanText(p.text);
  const url = sanitizeUrlBase(p.url) ? cleanText(p.url) : '';

  const shareData = {};
  if (title) shareData.title = title;
  if (text) shareData.text = text;
  if (url) shareData.url = url;

  if (!Object.keys(shareData).length) {
    return { ok: false, method: 'empty' };
  }

  if (nav && typeof nav.share === 'function') {
    let allowed = true;
    if (typeof nav.canShare === 'function') {
      try {
        allowed = Boolean(nav.canShare(shareData));
      } catch {
        allowed = false;
      }
    }
    if (allowed) {
      try {
        await nav.share(shareData);
        if (notify) safeToast('已调起分享');
        return { ok: true, method: 'share' };
      } catch (err) {
        if (isAbortError(err)) {
          return { ok: false, method: 'abort', aborted: true };
        }
        // Fall through cleanly to clipboard fallback on unsupported/permission errors
      }
    }
  }

  const copyBody = text
    ? (url && !text.includes(url) ? `${text}\n${url}` : text)
    : (url || title);
  const res = await copyShareText(copyBody, { navigator: nav, document: doc });
  if (res.ok && notify) safeToast('分享文案已复制');
  return res;
}

const SCALE = 2;
const FONT_SANS = '"PingFang SC","Noto Sans SC","Microsoft YaHei",system-ui,-apple-system,BlinkMacSystemFont,sans-serif';
const FONT_SERIF = '"Songti SC","Noto Serif SC","Source Han Serif SC",Georgia,"Times New Roman",serif';
const GLYPH_FONTS = [
  'Mystica Egypt',
  'Mystica Runic',
  'Mystica Sym2',
  'Mystica Sym1',
  'Mystica Hebrew',
  'Mystica Deva',
];
const SYSTEM_FONT = {
  埃及圣书体: 'Mystica Egypt',
  老弗萨克: 'Mystica Runic',
  卡巴拉质点: 'Mystica Hebrew',
  脉轮与种子字: 'Mystica Deva',
  炼金工序: 'Mystica Sym2',
  易经六十四卦: 'Mystica Sym2',
  七金属: 'Mystica Sym1',
  中国图式: 'Mystica Sym1',
  跨传统护符: 'Mystica Sym1',
};

const TIERS = {
  N: { border: '#cfc6b4', badge: '#8d8779', glyph: '#1f1a17', seal: '#5b4a72', glow: 'rgba(74,66,48,0.12)' },
  R: { border: '#8fb0e2', badge: '#3f73c9', glyph: '#2f5fa8', seal: '#3f5f96', glow: 'rgba(47,95,168,0.16)' },
  SR: { border: '#b09ae6', badge: '#7d52d0', glyph: '#5b34a8', seal: '#5b3fa0', glow: 'rgba(90,58,160,0.18)' },
  SSR: { border: '#dcb45e', badge: '#a8720e', glyph: '#9a6a10', seal: '#8a6216', glow: 'rgba(168,120,31,0.22)' },
  UR: { border: '#d9a9ce', badge: '#b7559b', glyph: '#9a4585', seal: '#9a4585', glow: 'rgba(161,60,139,0.24)' },
};

const isSvgGlyph = g => String(g || '').startsWith('svg:');
const tierOf = r => TIERS[r] || TIERS.N;

function primaryGlyphFont(card) {
  if (SYSTEM_FONT[card.system]) return SYSTEM_FONT[card.system];
  const cp = String(card.glyph || '').codePointAt(0) || 0;
  if (cp >= 0x13000 && cp <= 0x1342f) return 'Mystica Egypt';
  if (cp >= 0x16a0 && cp <= 0x16ff) return 'Mystica Runic';
  if (cp >= 0x0590 && cp <= 0x05ff) return 'Mystica Hebrew';
  if (cp >= 0x0900 && cp <= 0x097f) return 'Mystica Deva';
  if ((cp >= 0x1f700 && cp <= 0x1f77f) || (cp >= 0x4dc0 && cp <= 0x4dff)) return 'Mystica Sym2';
  if (cp >= 0x2600 && cp <= 0x26ff) return 'Mystica Sym1';
  return null;
}

function glyphFontStack(card) {
  const first = primaryGlyphFont(card);
  const ordered = first ? [first, ...GLYPH_FONTS.filter(f => f !== first)] : GLYPH_FONTS;
  return `${ordered.map(f => `"${f}"`).join(',')},${FONT_SERIF}`;
}

const LOADED_FONTS = new Set();

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise(resolve => setTimeout(resolve, ms))]);
}

async function ensureFonts(cards) {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    const loads = [];
    for (const c of cards) {
      if (!c || isSvgGlyph(c.glyph)) continue;
      const fam = primaryGlyphFont(c);
      const ch = String(c.glyph || '');
      const key = fam + '|' + ch;
      if (!fam || !ch || LOADED_FONTS.has(key)) continue;
      LOADED_FONTS.add(key);
      if (typeof document.fonts.check === 'function' && document.fonts.check(`64px "${fam}"`, ch)) continue;
      if (typeof document.fonts.load === 'function') {
        loads.push(document.fonts.load(`64px "${fam}"`, ch).catch(() => {}));
      }
    }
    if (loads.length) {
      await withTimeout(Promise.allSettled(loads), 80);
    } else if (document.fonts.status !== 'loaded' && document.fonts.ready) {
      await withTimeout(document.fonts.ready.catch(() => {}), 50);
    }
  } catch {}
}

function classifyImageSrc(src) {
  const s = String(src || '').trim();
  if (!s) return null;
  if (/^(?:data:image\/|blob:)/i.test(s)) return { url: s, crossOrigin: false };
  if (/^(?:javascript|vbscript|data):/i.test(s)) return null;
  if (/^https?:\/\//i.test(s) || s.startsWith('//')) {
    try {
      const origin = typeof location !== 'undefined' && location.origin && location.origin !== 'null'
        ? location.origin : '';
      const resolved = origin ? new URL(s, origin) : new URL(s.startsWith('//') ? 'https:' + s : s);
      const sameOrigin = Boolean(origin && resolved.origin === origin);
      return { url: resolved.href, crossOrigin: !sameOrigin };
    } catch {
      return null;
    }
  }
  return { url: s, crossOrigin: false };
}

function loadImage(src, timeoutMs = 1500) {
  if (!src || typeof Image === 'undefined') return Promise.resolve(null);
  const info = classifyImageSrc(src);
  if (!info) return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    let done = false;
    const finish = val => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    if (info.crossOrigin) img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => finish(img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null);
    img.onerror = () => finish(null);
    img.src = info.url;
  });
}

async function loadCardArt(card, preferThumb = false) {
  const art = typeof window !== 'undefined' && window.__cardArt && window.__cardArt[card.id];
  if (!art) return null;
  const withVer = u => (u && art.v ? `${u}${u.includes('?') ? '&' : '?'}v=${encodeURIComponent(art.v)}` : u);
  const primary = withVer(preferThumb ? (art.thumb || art.file) : (art.file || art.thumb));
  const secondary = withVer(preferThumb ? art.file : art.thumb);
  const img = await loadImage(primary);
  if (img) return img;
  if (secondary && secondary !== primary) return loadImage(secondary);
  return null;
}

async function rasterizeSvgSeal(card, size, color) {
  const face = typeof window !== 'undefined' && window.MysticaFace;
  if (!face || typeof face.sealSvg !== 'function') return null;
  let svg = face.sealSvg(card, { size });
  if (!svg || !svg.includes('<svg')) return null;
  if (!/xmlns=/.test(svg)) {
    svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  svg = svg.replace(/currentColor/g, color);
  if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    try {
      return await loadImage(url, 1000);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), 1000);
}

async function resolveCardVisual(card, { preferThumb = false, svgSize = 560, skipArt = false } = {}) {
  if (!skipArt) {
    const img = await loadCardArt(card, preferThumb);
    if (img) return { kind: 'img', img };
  }
  if (isSvgGlyph(card.glyph)) {
    const sealImg = await rasterizeSvgSeal(card, svgSize, tierOf(card.rarity).seal);
    if (sealImg) return { kind: 'svg', img: sealImg };
    return { kind: 'svg-fallback' };
  }
  return { kind: 'glyph' };
}

function roundRectPath(x, rx, ry, rw, rh, rad) {
  const r = Math.min(rad, rw / 2, rh / 2);
  x.beginPath();
  x.moveTo(rx + r, ry);
  x.arcTo(rx + rw, ry, rx + rw, ry + rh, r);
  x.arcTo(rx + rw, ry + rh, rx, ry + rh, r);
  x.arcTo(rx, ry + rh, rx, ry, r);
  x.arcTo(rx, ry, rx + rw, ry, r);
  x.closePath();
}

function drawPaperBg(x, W, H, gridAlpha = 0.09) {
  x.fillStyle = '#f7f5ef';
  x.fillRect(0, 0, W, H);
  // 柔和纸面光晕
  const g1 = x.createRadialGradient(W * 0.5, -H * 0.05, 0, W * 0.5, -H * 0.05, W * 0.85);
  g1.addColorStop(0, 'rgba(255,248,230,0.85)');
  g1.addColorStop(1, 'rgba(255,248,230,0)');
  x.fillStyle = g1;
  x.fillRect(0, 0, W, H);

  const g2 = x.createRadialGradient(W, H, 0, W, H, W * 0.7);
  g2.addColorStop(0, 'rgba(238,242,255,0.75)');
  g2.addColorStop(1, 'rgba(238,242,255,0)');
  x.fillStyle = g2;
  x.fillRect(0, 0, W, H);

  // 方格纸细线（单路径合并描边，减少画布绘制开销）
  x.strokeStyle = `rgba(74,66,48,${gridAlpha})`;
  x.lineWidth = 1;
  x.beginPath();
  for (let i = 26; i < W; i += 26) {
    x.moveTo(i + 0.5, 0); x.lineTo(i + 0.5, H);
  }
  for (let j = 26; j < H; j += 26) {
    x.moveTo(0, j + 0.5); x.lineTo(W, j + 0.5);
  }
  x.stroke();
}

function drawContainedImage(x, img, bx, by, bw, bh, { radius = 8, borderColor = 'rgba(205,191,164,0.55)', shadow = true } = {}) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = Math.min(bw / iw, bh / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  const dx = bx + (bw - dw) / 2;
  const dy = by + (bh - dh) / 2;

  x.save();
  if (shadow) {
    x.shadowColor = 'rgba(42,33,24,0.22)';
    x.shadowBlur = 16;
    x.shadowOffsetY = 6;
    roundRectPath(x, dx, dy, dw, dh, radius);
    x.fillStyle = '#f6f1e6';
    x.fill();
  }
  x.restore();

  x.save();
  roundRectPath(x, dx, dy, dw, dh, radius);
  x.clip();
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, dx, dy, dw, dh);
  x.restore();

  if (borderColor) {
    x.save();
    roundRectPath(x, dx, dy, dw, dh, radius);
    x.strokeStyle = borderColor;
    x.lineWidth = 1;
    x.stroke();
    x.restore();
  }
}

function drawFallbackSeal(x, cx, cy, r, color, label) {
  x.save();
  x.strokeStyle = color;
  x.globalAlpha = 0.55;
  x.lineWidth = 1.4;
  for (let k = 1; k <= 3; k++) {
    x.beginPath();
    x.arc(cx, cy, (r * k) / 3, 0, Math.PI * 2);
    x.stroke();
  }
  if (label) {
    x.globalAlpha = 0.85;
    x.fillStyle = color;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = `${Math.max(16, Math.round(r * 0.32))}px ${FONT_SERIF}`;
    x.fillText(label, cx, cy);
  }
  x.restore();
}

function drawGlyphText(x, card, cx, cy, fontSize) {
  const tier = tierOf(card.rarity);
  x.save();
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = `${fontSize}px ${glyphFontStack(card)}`;
  if (card.rarity === 'UR') {
    const grad = x.createLinearGradient(cx - fontSize * 0.55, cy - fontSize * 0.4, cx + fontSize * 0.55, cy + fontSize * 0.4);
    grad.addColorStop(0, '#d7549a');
    grad.addColorStop(0.3, '#c8892a');
    grad.addColorStop(0.55, '#1f9d6b');
    grad.addColorStop(0.76, '#2f7fd8');
    grad.addColorStop(1, '#8a5bd0');
    x.fillStyle = grad;
  } else {
    x.fillStyle = tier.glyph;
  }
  x.fillText(card.glyph, cx, cy);
  x.restore();
}

function drawFaceVisual(x, card, visual, bx, by, bw, bh, opts = {}) {
  const tier = tierOf(card.rarity);
  if (visual.kind === 'img') {
    drawContainedImage(x, visual.img, bx, by, bw, bh, {
      radius: opts.imgRadius ?? 8,
      borderColor: card.rarity === 'UR' ? 'rgba(217,169,206,0.7)' : 'rgba(205,191,164,0.55)',
      shadow: opts.imgShadow !== false,
    });
    return;
  }
  if (visual.kind === 'svg') {
    const pad = opts.svgPad ?? 6;
    const size = Math.min(bw - pad * 2, bh - pad * 2);
    const dx = bx + (bw - size) / 2;
    const dy = by + (bh - size) / 2;
    x.save();
    x.globalAlpha = 0.95;
    x.imageSmoothingEnabled = true;
    x.imageSmoothingQuality = 'high';
    x.drawImage(visual.img, dx, dy, size, size);
    x.restore();
    if (opts.showSealNum && card.number && card.number !== '—') {
      x.save();
      x.fillStyle = '#86672a';
      x.textAlign = 'right';
      x.textBaseline = 'alphabetic';
      x.font = `600 12px ${FONT_SANS}`;
      x.fillText(String(card.number), bx + bw - 2, by + bh - 2);
      x.restore();
    }
    return;
  }
  if (visual.kind === 'svg-fallback') {
    const r = Math.min(bw, bh) * 0.4;
    drawFallbackSeal(x, bx + bw / 2, by + bh / 2, r, tier.seal, opts.showSealNum && card.number !== '—' ? card.number : '✧');
    return;
  }
  const fontSize = opts.glyphSize || Math.round(Math.min(bw, bh) * 0.56);
  drawGlyphText(x, card, bx + bw / 2, by + bh / 2 + fontSize * 0.04, fontSize);
}

function fitText(x, text, maxW) {
  const s = String(text || '');
  if (x.measureText(s).width <= maxW) return s;
  const chars = [...s];
  let out = '';
  for (const ch of chars) {
    if (x.measureText(out + ch + '…').width > maxW) break;
    out += ch;
  }
  return out ? out + '…' : '…';
}

function wrapText(x, text, x0, y0, maxW, lineH, maxLines = 99) {
  const chars = [...String(text || '')];
  const lines = [];
  let line = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === '\n') {
      lines.push(line);
      line = '';
      if (lines.length >= maxLines) break;
      continue;
    }
    if (x.measureText(line + ch).width > maxW && line) {
      if (lines.length + 1 >= maxLines) {
        lines.push(fitText(x, line + ch, maxW));
        line = '';
        break;
      }
      lines.push(line);
      line = ch;
    } else {
      line += ch;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  lines.forEach((l, idx) => x.fillText(l, x0, y0 + idx * lineH));
  return y0 + Math.max(1, lines.length) * lineH;
}

function formatDateStamp(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}.${m}.${d}`;
}

function collectorBadgeText(card, { save = ctx.save, pool = ctx.pool } = {}) {
  if (!card || !save || !save.cards) return '';
  const count = save.cards[card.id] || 0;
  const unique = Object.keys(save.cards).length;
  const total = (pool && pool.size) || 0;
  const isFav = Array.isArray(save.fav) && save.fav.includes(card.id);
  const parts = [];
  if (count > 0) parts.push(count > 1 ? `已收录 ×${count}` : '已收录');
  else parts.push('图鉴藏品');
  if (isFav) parts.push('★');
  if (total > 0 && unique > 0) parts.push(`${unique}/${total}`);
  return parts.join(' · ');
}

function dataUrlToBlob(dataUrl) {
  if (typeof Blob === 'undefined') return null;
  try {
    const [header, b64] = String(dataUrl || '').split(',');
    if (!header || !b64) return null;
    const mime = (header.match(/data:([^;]+)/) || [, 'image/png'])[1];
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: mime });
    }
    if (typeof Buffer !== 'undefined') {
      return new Blob([Buffer.from(b64, 'base64')], { type: mime });
    }
    return null;
  } catch {
    return null;
  }
}

function canvasToBlob(cv, dataUrl) {
  if (cv && typeof cv.toBlob === 'function') {
    return new Promise(resolve => {
      try {
        cv.toBlob(blob => resolve(blob || dataUrlToBlob(dataUrl)), 'image/png');
      } catch {
        resolve(dataUrlToBlob(dataUrl));
      }
    });
  }
  return Promise.resolve(dataUrlToBlob(dataUrl));
}

async function exportCanvasPng(cv, { filename, title, text, fallbackToast, shareToast = '已调起分享', rebuildFallback } = {}) {
  let targetCv = cv;
  let url;
  try {
    url = targetCv.toDataURL('image/png');
  } catch (err) {
    // 跨域/脏画布兜底：改用纯矢量/字形重绘，避免 SecurityError 中断导出
    if (typeof rebuildFallback === 'function') {
      targetCv = await rebuildFallback();
      url = targetCv.toDataURL('image/png');
    } else {
      throw err;
    }
  }
  const canWebShare = typeof navigator !== 'undefined'
    && typeof navigator.share === 'function'
    && typeof navigator.canShare === 'function'
    && typeof File === 'function';

  if (canWebShare) {
    try {
      const blob = await canvasToBlob(targetCv, url);
      if (blob) {
        const file = new File([blob], filename, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title, text });
          safeToast(shareToast);
          return { method: 'share', url };
        }
      }
    } catch (err) {
      if (isAbortError(err)) {
        return { method: 'abort', url };
      }
      // Fall through cleanly to direct PNG download on unsupported/policy errors
    }
  }

  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return { method: 'unsupported', url };
  }

  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  safeToast(fallbackToast);
  return { method: 'download', url };
}

async function buildCardCanvas(id, { skipArt = false } = {}) {
  const pool = ctx.pool;
  const c = pool && typeof pool.card === 'function' ? pool.card(id) : null;
  if (!c) throw new Error(`未知卡片：${id}`);
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    throw new Error('当前环境不支持画布导出');
  }
  const tier = tierOf(c.rarity);
  const code = cardCode(c, pool);
  const W = 520, H = 820;
  const cv = document.createElement('canvas');
  cv.width = W * SCALE;
  cv.height = H * SCALE;
  const x = cv.getContext('2d');
  if (!x) throw new Error('无法获取 2D 画布上下文');
  x.scale(SCALE, SCALE);

  const [visual] = await Promise.all([
    resolveCardVisual(c, { preferThumb: false, svgSize: 560, skipArt }),
    ensureFonts([c]),
    ensureLoreSafe(),
  ]);

  // 底：方格纸 + 柔和光晕
  drawPaperBg(x, W, H, 0.09);

  // 卡纸主体
  const m = 28, top = 34, cw = W - m * 2, ch = H - top * 2;
  x.save();
  x.shadowColor = tier.glow;
  x.shadowBlur = 28;
  x.shadowOffsetY = 12;
  roundRectPath(x, m, top, cw, ch, 18);
  const cardGrad = x.createLinearGradient(m, top, m + cw, top + ch);
  if (c.rarity === 'UR') {
    cardGrad.addColorStop(0, '#fffdfa');
    cardGrad.addColorStop(0.45, '#fbf2e2');
    cardGrad.addColorStop(1, '#f4ecff');
  } else if (c.rarity === 'SSR') {
    cardGrad.addColorStop(0, '#fffdf7');
    cardGrad.addColorStop(0.55, '#faf3e3');
    cardGrad.addColorStop(1, '#f3e8d2');
  } else {
    cardGrad.addColorStop(0, '#fdfbf6');
    cardGrad.addColorStop(1, '#f1ece1');
  }
  x.fillStyle = cardGrad;
  x.fill();
  x.restore();

  // UR 顶部虹彩微光带
  if (c.rarity === 'UR') {
    x.save();
    roundRectPath(x, m, top, cw, ch, 18);
    x.clip();
    const sheen = x.createLinearGradient(m, top, m + cw, top + 140);
    sheen.addColorStop(0, 'rgba(215,84,154,0.12)');
    sheen.addColorStop(0.35, 'rgba(200,137,42,0.10)');
    sheen.addColorStop(0.7, 'rgba(47,127,216,0.10)');
    sheen.addColorStop(1, 'rgba(138,91,208,0.12)');
    x.fillStyle = sheen;
    x.fillRect(m, top, cw, 120);
    x.restore();
  }

  roundRectPath(x, m, top, cw, ch, 18);
  x.strokeStyle = tier.border;
  x.lineWidth = c.rarity === 'SSR' || c.rarity === 'UR' ? 2.2 : 1.6;
  x.stroke();

  // 典藏双细线内框 + 角饰
  roundRectPath(x, m + 5, top + 5, cw - 10, ch - 10, 14);
  x.strokeStyle = c.rarity === 'SSR' || c.rarity === 'UR' ? 'rgba(201,168,86,0.45)' : 'rgba(201,189,166,0.42)';
  x.lineWidth = 1;
  x.stroke();

  roundRectPath(x, m + 1.5, top + 1.5, cw - 3, ch - 3, 16.5);
  x.strokeStyle = 'rgba(255,255,255,0.78)';
  x.lineWidth = 1;
  x.stroke();

  const px = m + 24;
  const innerW = cw - 48;

  // 顶行：传统 · 体系 + 卡号 + 稀有度徽章
  const badgeText = String(c.rarity || 'N');
  x.font = `700 11.5px ${FONT_SANS}`;
  const badgeW = Math.max(40, x.measureText(badgeText).width + 20);
  const badgeH = 24;
  const badgeX = m + cw - 24 - badgeW;
  const badgeY = top + 20;

  x.save();
  x.shadowColor = 'rgba(74,66,48,0.14)';
  x.shadowBlur = 4;
  x.shadowOffsetY = 1;
  roundRectPath(x, badgeX, badgeY, badgeW, badgeH, 12);
  x.fillStyle = '#ffffff';
  x.fill();
  x.restore();

  roundRectPath(x, badgeX, badgeY, badgeW, badgeH, 12);
  x.strokeStyle = tier.border;
  x.lineWidth = 1;
  x.stroke();

  x.fillStyle = tier.badge;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = `700 11.5px ${FONT_SANS}`;
  x.fillText(badgeText, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5);

  // 卡号胶囊（紧贴稀有度徽章左侧）
  x.font = `600 10.5px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const codeW = x.measureText(code).width + 14;
  const codeX = badgeX - 6 - codeW;
  roundRectPath(x, codeX, badgeY + 2, codeW, badgeH - 4, 10);
  x.fillStyle = 'rgba(255,255,255,0.72)';
  x.fill();
  x.strokeStyle = 'rgba(201,189,166,0.5)';
  x.lineWidth = 0.8;
  x.stroke();
  x.fillStyle = '#6f6458';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(code, codeX + codeW / 2, badgeY + badgeH / 2 + 0.5);

  x.fillStyle = '#736a62';
  x.textAlign = 'left';
  x.textBaseline = 'middle';
  x.font = `500 12px ${FONT_SANS}`;
  const titleMaxW = Math.max(80, codeX - px - 10);
  x.fillText(fitText(x, `${c.tradition} · ${c.system}`, titleMaxW), px, badgeY + badgeH / 2 + 0.5);

  // 卡面画框
  const fx = px, fy = top + 54, fw = innerW, fh = 320;
  roundRectPath(x, fx, fy, fw, fh, 12);
  const faceGrad = x.createLinearGradient(fx, fy, fx, fy + fh);
  faceGrad.addColorStop(0, '#fffdf8');
  faceGrad.addColorStop(1, '#f6efe1');
  x.fillStyle = faceGrad;
  x.fill();
  x.strokeStyle = 'rgba(201,189,166,0.5)';
  x.lineWidth = 1;
  x.stroke();

  // 画框四角细折线装饰
  x.strokeStyle = 'rgba(201,189,166,0.72)';
  x.lineWidth = 1.2;
  const br = 12, bo = 8;
  x.beginPath();
  x.moveTo(fx + bo, fy + bo + br); x.lineTo(fx + bo, fy + bo); x.lineTo(fx + bo + br, fy + bo);
  x.moveTo(fx + fw - bo - br, fy + bo); x.lineTo(fx + fw - bo, fy + bo); x.lineTo(fx + fw - bo, fy + bo + br);
  x.moveTo(fx + bo, fy + fh - bo - br); x.lineTo(fx + bo, fy + fh - bo); x.lineTo(fx + bo + br, fy + fh - bo);
  x.moveTo(fx + fw - bo - br, fy + fh - bo); x.lineTo(fx + fw - bo, fy + fh - bo); x.lineTo(fx + fw - bo, fy + fh - bo - br);
  x.stroke();

  // 体系印章水印（左上角）
  const sealChars = String(c.system || '').slice(0, 2);
  if (sealChars) {
    x.save();
    roundRectPath(x, fx + 12, fy + 12, 30, 30, 6);
    x.fillStyle = 'rgba(255,253,248,0.82)';
    x.fill();
    x.strokeStyle = tier.border;
    x.globalAlpha = 0.65;
    x.lineWidth = 1;
    x.stroke();
    x.globalAlpha = 0.82;
    x.fillStyle = tier.seal;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = `600 11px ${FONT_SERIF}`;
    x.fillText(sealChars, fx + 27, fy + 27.5);
    x.restore();
  }

  // 绘制真图 / SVG 符印 / 系统字形
  const artPad = visual.kind === 'img' ? 14 : 20;
  drawFaceVisual(x, c, visual, fx + artPad, fy + artPad, fw - artPad * 2, fh - artPad * 2, {
    imgRadius: 8,
    imgShadow: true,
    svgPad: 4,
    showSealNum: true,
    glyphSize: 152,
  });

  // 名称与原名
  let y = fy + fh + 36;
  x.textAlign = 'left';
  x.textBaseline = 'alphabetic';
  x.fillStyle = '#1f1a17';
  x.font = `800 29px ${FONT_SANS}`;
  x.fillText(fitText(x, c.name_cn, innerW), px, y);

  if (c.name_orig && c.name_orig !== '—') {
    y += 22;
    x.fillStyle = '#756c60';
    x.font = `500 12.5px ${FONT_SANS}`;
    x.fillText(fitText(x, c.name_orig, innerW), px, y);
  }

  // 引言文案
  if (c.flavor) {
    y += 30;
    x.fillStyle = '#4a3d55';
    x.font = `italic 15px ${FONT_SERIF}`;
    y = wrapText(x, `「${c.flavor}」`, px, y, innerW, 23, 3);
  }

  // 分割线
  y += 6;
  x.strokeStyle = 'rgba(201,189,166,0.45)';
  x.lineWidth = 1;
  x.beginPath();
  x.moveTo(px, y);
  x.lineTo(px + innerW, y);
  x.stroke();

  // 底部典藏栏预留区（避免与释义重叠）
  const footerDividerY = top + ch - 52;
  const metaRowY = top + ch - 34;
  const footerY = top + ch - 16;

  // 释义（动态计算剩余行数）
  if (c.meaning) {
    y += 22;
    const lineH = 21;
    const availLines = Math.max(1, Math.floor((footerDividerY - 12 - y) / lineH) + 1);
    x.fillStyle = '#574c60';
    x.font = `400 13px ${FONT_SANS}`;
    wrapText(x, c.meaning, px, y, innerW, lineH, Math.min(4, availLines));
  }

  // 底部典藏分割线 + 收藏状态 / 里程碑 / 时间戳
  x.strokeStyle = 'rgba(201,189,166,0.38)';
  x.lineWidth = 1;
  x.beginPath();
  x.moveTo(px, footerDividerY);
  x.lineTo(px + innerW, footerDividerY);
  x.stroke();

  const badgeInfo = collectorBadgeText(c);
  const stamp = formatDateStamp();
  x.textBaseline = 'alphabetic';
  x.font = `600 10.5px ${FONT_SANS}`;
  if (badgeInfo) {
    x.fillStyle = tier.badge;
    x.textAlign = 'left';
    x.fillText(fitText(x, badgeInfo, innerW * 0.62), px, metaRowY);
  }
  x.fillStyle = '#8b7f6e';
  x.textAlign = 'right';
  x.font = `500 10.5px ui-monospace, SFMono-Regular, Menlo, monospace`;
  x.fillText(stamp, px + innerW, metaRowY);

  // 底部水印 + 时代
  x.fillStyle = '#a89c86';
  x.textAlign = 'left';
  x.font = `500 10.5px ${FONT_SANS}`;
  x.fillText(`符号抽卡 · ${code}`, px, footerY);
  if (c.era && c.era !== '—') {
    x.textAlign = 'right';
    x.fillText(fitText(x, c.era, innerW * 0.42), px + innerW, footerY);
  }

  return cv;
}

export async function renderCardImage(id) {
  if (typeof window !== 'undefined' && !window.MysticaFace) await ensureFace();
  const cv = await buildCardCanvas(id);
  try {
    return cv.toDataURL('image/png');
  } catch {
    const safeCv = await buildCardCanvas(id, { skipArt: true });
    return safeCv.toDataURL('image/png');
  }
}

export async function saveCardImage(id) {
  if (typeof window !== 'undefined' && !window.MysticaFace) await ensureFace();
  const cv = await buildCardCanvas(id);
  const payload = buildCardSharePayload(id, { pool: ctx.pool, save: ctx.save });
  return exportCanvasPng(cv, {
    filename: payload.filename,
    title: payload.title,
    text: payload.text,
    fallbackToast: '卡面已保存',
    rebuildFallback: () => buildCardCanvas(id, { skipArt: true }),
  });
}

async function buildTenCanvas(list, { skipArt = false } = {}) {
  const pool = ctx.pool;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    throw new Error('当前环境不支持画布导出');
  }
  const rawItems = Array.isArray(list) ? list.filter(r => r && typeof r === 'object').slice(0, 10) : [];
  const pairs = rawItems
    .map(r => ({ r, c: pool && typeof pool.card === 'function' ? pool.card(r.id) : null }))
    .filter(p => Boolean(p.c));
  const items = pairs.map(p => p.r);
  const cards = pairs.map(p => p.c);
  const W = 1080, H = 760;
  const cv = document.createElement('canvas');
  cv.width = W * SCALE;
  cv.height = H * SCALE;
  const x = cv.getContext('2d');
  if (!x) throw new Error('无法获取 2D 画布上下文');
  x.scale(SCALE, SCALE);

  const [visuals] = await Promise.all([
    Promise.all(cards.map(c => resolveCardVisual(c, { preferThumb: true, svgSize: 320, skipArt }))),
    ensureFonts(cards),
  ]);

  drawPaperBg(x, W, H, 0.08);

  // 顶栏标题与统计
  const padX = 48;
  x.textAlign = 'left';
  x.textBaseline = 'alphabetic';
  x.fillStyle = '#1f1a17';
  x.font = `800 32px ${FONT_SANS}`;
  x.fillText('十连', padX, 62);

  const newCount = items.filter(r => r.isNew).length;
  const urCount = cards.filter(c => c.rarity === 'UR').length;
  const ssrCount = cards.filter(c => c.rarity === 'SSR').length;
  const summaryParts = [`新收录 ${newCount} 张`];
  if (urCount) summaryParts.push(`UR ×${urCount}`);
  if (ssrCount) summaryParts.push(`SSR ×${ssrCount}`);
  x.fillStyle = '#736a62';
  x.font = `500 15px ${FONT_SANS}`;
  x.fillText(summaryParts.join(' · '), padX + 78, 60);

  const cols = 5, gap = 16;
  const cw = (W - padX * 2 - gap * (cols - 1)) / cols;
  const ch = 286;
  const top = 92;

  items.forEach((r, i) => {
    const c = cards[i];
    const visual = visuals[i];
    const tier = tierOf(c.rarity);
    const cx = padX + (i % cols) * (cw + gap);
    const cy = top + Math.floor(i / cols) * (ch + gap);

    // 卡片底 + 阴影
    x.save();
    x.shadowColor = tier.glow;
    x.shadowBlur = 14;
    x.shadowOffsetY = 5;
    roundRectPath(x, cx, cy, cw, ch, 14);
    if (c.rarity === 'UR') {
      const ug = x.createLinearGradient(cx, cy, cx + cw, cy + ch);
      ug.addColorStop(0, '#fffdfa');
      ug.addColorStop(0.5, '#fbf1e4');
      ug.addColorStop(1, '#f4ecff');
      x.fillStyle = ug;
    } else {
      x.fillStyle = '#fffdf8';
    }
    x.fill();
    x.restore();

    roundRectPath(x, cx, cy, cw, ch, 14);
    x.strokeStyle = tier.border;
    x.lineWidth = c.rarity === 'SSR' || c.rarity === 'UR' ? 2.2 : 1.5;
    x.stroke();

    // 内部卡面框
    const fp = 10;
    const fx = cx + fp, fy = cy + fp, fw = cw - fp * 2, fh = ch - 76;
    roundRectPath(x, fx, fy, fw, fh, 9);
    const fg = x.createLinearGradient(fx, fy, fx, fy + fh);
    fg.addColorStop(0, '#fffdf8');
    fg.addColorStop(1, '#f6efe1');
    x.fillStyle = fg;
    x.fill();
    x.strokeStyle = 'rgba(201,189,166,0.35)';
    x.lineWidth = 1;
    x.stroke();

    // 真图缩略图 / SVG 符印 / 系统字形
    const ap = visual.kind === 'img' ? 8 : 14;
    drawFaceVisual(x, c, visual, fx + ap, fy + ap, fw - ap * 2, fh - ap * 2, {
      imgRadius: 5,
      imgShadow: true,
      svgPad: 2,
      showSealNum: false,
      glyphSize: Math.round(cw * 0.42),
    });

    // 新收标记
    if (r.isNew) {
      x.save();
      roundRectPath(x, cx + 14, cy + 14, 34, 16, 8);
      x.fillStyle = '#6b4ec8';
      x.fill();
      x.fillStyle = '#ffffff';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.font = `700 9.5px ${FONT_SANS}`;
      x.fillText('新收', cx + 31, cy + 22.5);
      x.restore();
    }

    // 名称与稀有度
    x.textAlign = 'center';
    x.textBaseline = 'alphabetic';
    x.fillStyle = '#1f1a17';
    x.font = `700 17px ${FONT_SANS}`;
    x.fillText(fitText(x, c.name_cn, cw - 20), cx + cw / 2, cy + ch - 36);

    x.fillStyle = tier.badge;
    x.font = `700 11.5px ${FONT_SANS}`;
    x.fillText(`${c.rarity} · ${fitText(x, c.system, cw - 60)}`, cx + cw / 2, cy + ch - 16);
  });

  // 底部水印 + 日期
  x.textAlign = 'left';
  x.textBaseline = 'alphabetic';
  x.fillStyle = '#a89c86';
  x.font = `500 12.5px ${FONT_SANS}`;
  x.fillText('符号抽卡', padX, H - 28);
  x.textAlign = 'right';
  x.font = `500 12px ui-monospace, SFMono-Regular, Menlo, monospace`;
  x.fillText(formatDateStamp(), W - padX, H - 28);

  return cv;
}

export async function renderTenImage(list) {
  if (typeof window !== 'undefined' && !window.MysticaFace) await ensureFace();
  const cv = await buildTenCanvas(list);
  try {
    return cv.toDataURL('image/png');
  } catch {
    const safeCv = await buildTenCanvas(list, { skipArt: true });
    return safeCv.toDataURL('image/png');
  }
}

export async function saveTenImage(list) {
  if (typeof window !== 'undefined' && !window.MysticaFace) await ensureFace();
  const cv = await buildTenCanvas(list);
  const payload = buildTenSharePayload(list, { pool: ctx.pool, save: ctx.save });
  return exportCanvasPng(cv, {
    filename: payload.filename,
    title: payload.title,
    text: payload.text,
    fallbackToast: '十连图已保存',
    rebuildFallback: () => buildTenCanvas(list, { skipArt: true }),
  });
}
