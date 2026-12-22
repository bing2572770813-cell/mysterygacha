/* 卡面渲染：ASCII/Unicode 字形走字体，缺字形的走程序化符印（纯 SVG，无外部图片）。
   同时为 R / SR / SSR / UR 大卡提供顺滑 3D 指针微倾与克制的全息箔光折射（自动遵守弱化动效）。 */
(function (root) {
  'use strict';

  const SVG_START = 'svg:';
  const isSvgGlyph = g => String(g || '').startsWith(SVG_START);

  /* 稳定散列：同名输入永远得到同一张符印。 */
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

  /* 按体系分发的符印：有家族语法的走 js/ui/glyphs.js，其余退回通用印章。 */
  function sealSvg(card, opts = {}) {
    const gx = root.MysticaGlyphs;
    if (gx) {
      const svg = gx.render(card, opts);
      if (svg) return svg;
    }
    return legacySeal(String(card && card.id || card), opts);
  }

  /* 通用印章：同心圆 + 多边形 + 放射线 + 中心核。 */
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
    // 中心：一个与四周呼应的几何核
    const k = 3 + Math.floor(rnd() * 4);
    const kern = [];
    for (let i = 0; i < k; i++) {
      const a = -Math.PI / 2 + (i / k) * Math.PI * 2;
      kern.push(`${(c + Math.cos(a) * c * 0.28).toFixed(1)},${(c + Math.sin(a) * c * 0.28).toFixed(1)}`);
    }
    parts.push(`<polygon points="${kern.join(' ')}" fill="currentColor" opacity=".14"/>`);
    parts.push(`<polygon points="${kern.join(' ')}" fill="none" stroke="currentColor" stroke-width="0.9" opacity=".7"/>`);
    parts.push(`<circle cx="${c}" cy="${c}" r="${(c * 0.06).toFixed(1)}" fill="currentColor" opacity=".8"/>`);
    return `<svg class="seal" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">${parts.join('')}</svg>`;
  }

  /* 把一张卡渲染成卡面内容（不含外层框架）。
     有真实图版的卡直接用图；没有才回落到字符或程序符印。 */
  const FACE_CACHE = new Map();
  function face(card, opts = {}) {
    const key = card.id + '|' + (opts.size || 0);
    const hit = FACE_CACHE.get(key);
    if (hit) return hit;
    const html = faceUncached(card, opts);
    FACE_CACHE.set(key, html);
    return html;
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

  function faceUncached(card, opts = {}) {
    const size = Number.isFinite(Number(opts.size)) && Number(opts.size) > 0 ? Number(opts.size) : 0;
    const art = root.__cardArt && root.__cardArt[card.id];
    const imgUrl = art ? safeImgUrl(size <= 128 && art.thumb ? art.thumb : art.file) : '';
    if (art && imgUrl) {
      /* 格子里的卡面只有 96px 宽，用 180px 缩略图就够；详情页才取 480px 原图。
         一页图鉴 60 张，原图 3MB 左右，缩略图不到 0.5MB。 */
      /* 慢网时图片要等，先把这张卡的符号垫在底下：图到了盖住它，没到也不至于一片空白 */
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

  function escapeAttr(s) {
    return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function safeClassToken(s) {
    return String(s ?? '').replace(/[^A-Za-z0-9_-]/g, '');
  }

  /* 迷你卡：图鉴 / 结果列表用 */
  function miniCard(card, state = {}) {
    const owned = state.owned !== false;
    const fav = state.fav ? ' is-fav' : '';
    const fresh = state.fresh ? ' is-fresh' : '';
    const rarityClass = safeClassToken(card.rarity);
    return `<button class="mini r-${rarityClass}${owned ? '' : ' is-locked'}${fav}${fresh}" data-card="${escapeAttr(card.id)}" type="button" aria-label="${escapeAttr(card.name_cn)}">
      <span class="mini-face">${face(card, { size: 96 })}</span>
      <span class="mini-name">${owned ? escapeAttr(card.name_cn) : '？？'}</span>
      <span class="mini-tier">${escapeAttr(card.rarity)}</span>
    </button>`;
  }

  /* ── 3D 指针微倾 + 全息箔光控制器（仅在浏览器真实 DOM 激活，按需驱动 rAF，静置即停） ── */
  const HOLO_SELECTOR = '.card.r-R, .card.r-SR, .card.r-SSR, .card.r-UR';
  let activeCard = null;
  let curRx = 0, curRy = 0, targetRx = 0, targetRy = 0;
  let curHx = 50, curHy = 50, targetHx = 50, targetHy = 50;
  let curOp = 0, targetOp = 0;
  let holoRaf = 0;

  function isReducedMotion() {
    try {
      if (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
    } catch {}
    try {
      if (typeof document !== 'undefined' && document.body && document.body.classList && document.body.classList.contains('reduce-motion')) {
        return true;
      }
    } catch {}
    return false;
  }

  function clearCardStyle(card) {
    if (!card || !card.style) return;
    card.style.transform = '';
    card.style.removeProperty('--holo-x');
    card.style.removeProperty('--holo-y');
    card.style.removeProperty('--holo-angle');
    card.style.removeProperty('--holo-op');
    if (card.classList) card.classList.remove('is-holo-active');
  }

  function resetHolo() {
    if (holoRaf) {
      cancelAnimationFrame(holoRaf);
      holoRaf = 0;
    }
    if (activeCard) clearCardStyle(activeCard);
    activeCard = null;
    curRx = curRy = targetRx = targetRy = 0;
    curHx = curHy = targetHx = targetHy = 50;
    curOp = targetOp = 0;
  }

  function initHoloController() {
    if (typeof document === 'undefined' || !document.head || typeof document.addEventListener !== 'function') return;
    if (document.getElementById('mystica-holo-style')) return;

    const st = document.createElement('style');
    st.id = 'mystica-holo-style';
    st.textContent = `
      .card.is-holo-active { will-change: transform; }
      .card.r-R::before, .card.r-SR::before, .card.r-SSR::before, .card.r-UR::before {
        z-index: 2;
      }
      .card.is-holo-active.r-R::before {
        background:
          radial-gradient(circle at var(--holo-x, 50%) var(--holo-y, 50%), rgba(164,202,255,.32), transparent 56%),
          linear-gradient(var(--holo-angle, 118deg), transparent 34%, rgba(255,255,255,.46) 49%, transparent 64%);
        background-size: 100% 100%; background-position: 0 0;
        opacity: var(--holo-op, 0);
        mix-blend-mode: soft-light;
        transition: none;
      }
      .card.is-holo-active.r-SR::before {
        background:
          radial-gradient(circle at var(--holo-x, 50%) var(--holo-y, 50%), rgba(198,166,255,.36), transparent 54%),
          linear-gradient(var(--holo-angle, 118deg), transparent 30%, rgba(242,232,255,.52) 48%, rgba(180,152,248,.22) 56%, transparent 68%);
        background-size: 100% 100%; background-position: 0 0;
        opacity: var(--holo-op, 0);
        mix-blend-mode: soft-light;
        transition: none;
      }
      .card.is-holo-active.r-SSR::before {
        background:
          radial-gradient(circle at var(--holo-x, 50%) var(--holo-y, 50%), rgba(255,232,158,.46), transparent 52%),
          linear-gradient(var(--holo-angle, 118deg), transparent 26%, rgba(255,244,204,.58) 46%, rgba(226,176,66,.26) 54%, transparent 70%);
        background-size: 100% 100%; background-position: 0 0;
        opacity: var(--holo-op, 0);
        mix-blend-mode: soft-light;
        transition: none;
      }
      .card.is-holo-active.r-UR::before {
        background:
          radial-gradient(circle at var(--holo-x, 50%) var(--holo-y, 50%), rgba(255,255,255,.52), transparent 48%),
          linear-gradient(var(--holo-angle, 120deg),
            transparent 18%,
            rgba(228,116,178,.28) 34%,
            rgba(246,204,106,.30) 44%,
            rgba(116,214,186,.26) 54%,
            rgba(112,172,244,.28) 64%,
            rgba(176,132,238,.24) 72%,
            transparent 84%);
        background-size: 100% 100%; background-position: 0 0;
        opacity: var(--holo-op, 0);
        mix-blend-mode: color-dodge;
        transition: none;
      }
      @media (prefers-reduced-motion: reduce) {
        .card.is-holo-active { transform: none !important; will-change: auto !important; }
        .card.is-holo-active::before { opacity: 0 !important; }
      }
      body.reduce-motion .card.is-holo-active { transform: none !important; will-change: auto !important; }
      body.reduce-motion .card.is-holo-active::before { opacity: 0 !important; }
    `;
    document.head.appendChild(st);

    function stepHolo() {
      holoRaf = 0;
      if (!activeCard || isReducedMotion() || (document.hidden)) {
        resetHolo();
        return;
      }
      // 如果卡片已从 DOM 移除或所在遮罩已关闭，立即停帧释放
      if (!activeCard.isConnected || activeCard.offsetParent === null) {
        resetHolo();
        return;
      }
      curRx += (targetRx - curRx) * 0.16;
      curRy += (targetRy - curRy) * 0.16;
      curHx += (targetHx - curHx) * 0.18;
      curHy += (targetHy - curHy) * 0.18;
      curOp += (targetOp - curOp) * 0.18;

      const settled = Math.abs(targetRx - curRx) < 0.03
        && Math.abs(targetRy - curRy) < 0.03
        && Math.abs(targetOp - curOp) < 0.01;

      if (settled && targetOp === 0) {
        clearCardStyle(activeCard);
        activeCard = null;
        return;
      }

      const angle = 112 + curRy * 4.5 - curRx * 2.5;
      activeCard.style.transform = `perspective(960px) rotateX(${curRx.toFixed(2)}deg) rotateY(${curRy.toFixed(2)}deg)`;
      activeCard.style.setProperty('--holo-x', curHx.toFixed(1) + '%');
      activeCard.style.setProperty('--holo-y', curHy.toFixed(1) + '%');
      activeCard.style.setProperty('--holo-angle', angle.toFixed(1) + 'deg');
      activeCard.style.setProperty('--holo-op', curOp.toFixed(3));

      if (!settled) {
        holoRaf = requestAnimationFrame(stepHolo);
      }
    }

    function kickHolo() {
      if (!holoRaf && activeCard) {
        holoRaf = requestAnimationFrame(stepHolo);
      }
    }

    document.addEventListener('pointermove', e => {
      if (isReducedMotion() || document.hidden) return;
      if (e.pointerType === 'touch') return;
      const target = e.target && typeof e.target.closest === 'function' ? e.target.closest(HOLO_SELECTOR) : null;
      if (!target) {
        if (activeCard) {
          targetRx = 0; targetRy = 0; targetOp = 0;
          kickHolo();
        }
        return;
      }
      if (activeCard && activeCard !== target) {
        clearCardStyle(activeCard);
        curRx = curRy = curOp = 0;
      }
      activeCard = target;
      if (activeCard.classList) activeCard.classList.add('is-holo-active');

      const rect = target.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
      const highTier = target.classList.contains('r-SSR') || target.classList.contains('r-UR');
      const maxDeg = highTier ? 8.5 : 6.0;

      targetRx = -ny * maxDeg;
      targetRy = nx * maxDeg;
      targetHx = (nx * 0.5 + 0.5) * 100;
      targetHy = (ny * 0.5 + 0.5) * 100;
      targetOp = highTier ? 0.92 : 0.72;
      kickHolo();
    }, { passive: true });

    const release = () => {
      if (!activeCard) return;
      targetRx = 0; targetRy = 0; targetOp = 0;
      kickHolo();
    };
    document.addEventListener('pointerleave', release, { passive: true });
    document.addEventListener('pointercancel', release, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) resetHolo();
    });

    if (typeof MutationObserver === 'function' && document.body) {
      new MutationObserver(() => {
        if (isReducedMotion()) resetHolo();
      }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
  }

  initHoloController();

  root.MysticaFace = { face, sealSvg, miniCard, isSvgGlyph, hash, resetHolo };
})(window);
