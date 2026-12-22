/* 卡面渲染：ASCII/Unicode 字形走字体，缺字形的走程序化符印（纯 SVG，无外部图片）。
   同时为 R / SR / SSR / UR 大卡提供顺滑 3D 指针微倾与克制的全息箔光折射（自动遵守弱化动效）。 */
(function (root) {
  'use strict';

  const SVG_START = 'svg:';
  const isSvgGlyph = g => String(g || '').startsWith(SVG_START);

  /* 稳定散列：同名输入永远得到同一张符印。 */
  function hash(text) {
    let h = 0x811c9dc5;
    for (const ch of String(text).normalize('NFKC'))
      h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0;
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
    return legacySeal(String((card && card.id) || card), opts);
  }

  /* 通用印章：同心圆 + 多边形 + 放射线 + 中心核。 */
  function legacySeal(id, opts = {}) {
    const size =
      Number.isFinite(Number(opts.size)) && Number(opts.size) > 0 ? Number(opts.size) : 240;
    const rnd = rngFrom(hash(id));
    const c = size / 2;
    const layers = 3 + Math.floor(rnd() * 2);
    const sides = 3 + Math.floor(rnd() * 6);
    const rot = rnd() * Math.PI * 2;
    const parts = [];
    parts.push(
      `<circle cx="${c}" cy="${c}" r="${c - 3}" fill="none" stroke="currentColor" stroke-width="1.1" opacity=".55"/>`,
    );
    for (let i = 0; i < layers; i++) {
      const r = (c - 10) * (0.28 + 0.2 * i + rnd() * 0.05);
      parts.push(
        `<circle cx="${c}" cy="${c}" r="${r.toFixed(1)}" fill="none" stroke="currentColor" stroke-width="0.8" opacity="${(0.35 + 0.15 * i).toFixed(2)}"/>`,
      );
    }
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = rot + (i / sides) * Math.PI * 2;
      pts.push(
        `${(c + Math.cos(a) * (c - 12) * 0.82).toFixed(1)},${(c + Math.sin(a) * (c - 12) * 0.82).toFixed(1)}`,
      );
    }
    parts.push(
      `<polygon points="${pts.join(' ')}" fill="none" stroke="currentColor" stroke-width="1" opacity=".5"/>`,
    );
    const spokes = 6 + Math.floor(rnd() * 10);
    for (let i = 0; i < spokes; i++) {
      const a = rot + (i / spokes) * Math.PI * 2;
      const r1 = (c - 10) * 0.84,
        r2 = (c - 10) * 0.92;
      parts.push(
        `<line x1="${(c + Math.cos(a) * r1).toFixed(1)}" y1="${(c + Math.sin(a) * r1).toFixed(1)}" x2="${(c + Math.cos(a) * r2).toFixed(1)}" y2="${(c + Math.sin(a) * r2).toFixed(1)}" stroke="currentColor" stroke-width="0.9" opacity=".45"/>`,
      );
    }
    // 中心：一个与四周呼应的几何核
    const k = 3 + Math.floor(rnd() * 4);
    const kern = [];
    for (let i = 0; i < k; i++) {
      const a = -Math.PI / 2 + (i / k) * Math.PI * 2;
      kern.push(
        `${(c + Math.cos(a) * c * 0.28).toFixed(1)},${(c + Math.sin(a) * c * 0.28).toFixed(1)}`,
      );
    }
    parts.push(`<polygon points="${kern.join(' ')}" fill="currentColor" opacity=".14"/>`);
    parts.push(
      `<polygon points="${kern.join(' ')}" fill="none" stroke="currentColor" stroke-width="0.9" opacity=".7"/>`,
    );
    parts.push(
      `<circle cx="${c}" cy="${c}" r="${(c * 0.06).toFixed(1)}" fill="currentColor" opacity=".8"/>`,
    );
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
    const size =
      Number.isFinite(Number(opts.size)) && Number(opts.size) > 0 ? Number(opts.size) : 0;
    const art = root.__cardArt && root.__cardArt[card.id];
    const imgUrl = art ? safeImgUrl(size <= 128 && art.thumb ? art.thumb : art.file) : '';
    if (art && imgUrl) {
      /* 格子里的卡面只有 96px 宽，用 180px 缩略图就够；详情页才取 480px 原图。
         一页图鉴 60 张，原图 3MB 左右，缩略图不到 0.5MB。 */
      /* 慢网时图片要等，先把这张卡的符号垫在底下：图到了盖住它，没到也不至于一片空白 */
      const under =
        !isSvgGlyph(card.glyph) && String(card.glyph).length === 1
          ? `<span class="glyph-under" aria-hidden="true">${escapeAttr(card.glyph)}</span>`
          : '';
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
    return String(s ?? '').replace(
      /[&<>"']/g,
      ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
    );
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
  let curRx = 0,
    curRy = 0,
    targetRx = 0,
    targetRy = 0;
  let curHx = 50,
    curHy = 50,
    targetHx = 50,
    targetHy = 50;
  let curOp = 0,
    targetOp = 0;
  let holoRaf = 0;
  let lastHoloNow = 0;

  function isReducedMotion() {
    try {
      if (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches)
        return true;
    } catch {}
    try {
      if (
        typeof document !== 'undefined' &&
        document.body &&
        document.body.classList &&
        document.body.classList.contains('reduce-motion')
      ) {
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
    card.style.removeProperty('--holo-bg-x');
    card.style.removeProperty('--holo-bg-y');
    card.style.removeProperty('--holo-angle');
    card.style.removeProperty('--holo-op');
    if (card.classList) card.classList.remove('is-holo-active');
  }

  function resetHolo() {
    if (holoRaf) {
      cancelAnimationFrame(holoRaf);
      holoRaf = 0;
    }
    lastHoloNow = 0;
    if (activeCard) clearCardStyle(activeCard);
    activeCard = null;
    curRx = curRy = targetRx = targetRy = 0;
    curHx = curHy = targetHx = targetHy = 50;
    curOp = targetOp = 0;
  }

  function initHoloController() {
    if (
      typeof document === 'undefined' ||
      !document.head ||
      typeof document.addEventListener !== 'function'
    )
      return;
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
          radial-gradient(circle at var(--holo-x, 50%) var(--holo-y, 50%), rgba(220,238,255,.42), rgba(140,188,255,.14) 32%, transparent 58%),
          linear-gradient(var(--holo-angle, 118deg), transparent 32%, rgba(255,255,255,.48) 49%, rgba(164,206,255,.18) 54%, transparent 66%);
        background-size: 100% 100%, 180% 180%;
        background-position: 0 0, var(--holo-bg-x, 50%) var(--holo-bg-y, 50%);
        opacity: var(--holo-op, 0);
        mix-blend-mode: soft-light;
        transition: none;
      }
      .card.is-holo-active.r-SR::before {
        background:
          radial-gradient(circle at var(--holo-x, 50%) var(--holo-y, 50%), rgba(235,218,255,.46), rgba(168,128,248,.16) 34%, transparent 56%),
          linear-gradient(var(--holo-angle, 118deg), transparent 26%, rgba(245,236,255,.54) 47%, rgba(176,144,248,.26) 55%, transparent 70%);
        background-size: 100% 100%, 190% 190%;
        background-position: 0 0, var(--holo-bg-x, 50%) var(--holo-bg-y, 50%);
        opacity: var(--holo-op, 0);
        mix-blend-mode: soft-light;
        transition: none;
      }
      .card.is-holo-active.r-SR::after {
        content: ""; position: absolute; inset: 0; pointer-events: none; border-radius: inherit; z-index: 2;
        background:
          radial-gradient(circle at calc(100% - var(--holo-x, 50%)) calc(100% - var(--holo-y, 50%)), rgba(186,154,255,.26), transparent 52%),
          repeating-linear-gradient(calc(var(--holo-angle, 118deg) - 68deg), transparent 0 8px, rgba(255,255,255,.07) 8px 10px, transparent 10px 18px);
        opacity: calc(var(--holo-op, 0) * .68);
        mix-blend-mode: overlay;
      }
      .card.is-holo-active.r-SSR::before {
        background:
          radial-gradient(circle at var(--holo-x, 50%) var(--holo-y, 50%), rgba(255,245,204,.56), rgba(242,196,86,.22) 32%, transparent 54%),
          linear-gradient(var(--holo-angle, 118deg), transparent 22%, rgba(255,248,214,.62) 45%, rgba(232,180,64,.30) 54%, rgba(255,232,162,.16) 62%, transparent 74%);
        background-size: 100% 100%, 200% 200%;
        background-position: 0 0, var(--holo-bg-x, 50%) var(--holo-bg-y, 50%);
        opacity: var(--holo-op, 0);
        mix-blend-mode: soft-light;
        transition: none;
      }
      .card.is-holo-active.r-SSR::after {
        content: ""; position: absolute; inset: 0; pointer-events: none; border-radius: inherit; z-index: 2;
        background:
          radial-gradient(circle at calc(100% - var(--holo-x, 50%)) calc(100% - var(--holo-y, 50%)), rgba(255,222,126,.34), transparent 50%),
          repeating-linear-gradient(calc(var(--holo-angle, 118deg) - 72deg), transparent 0 7px, rgba(255,242,192,.11) 7px 9px, transparent 9px 16px);
        opacity: calc(var(--holo-op, 0) * .78);
        mix-blend-mode: color-dodge;
      }
      .card.is-holo-active.r-UR::before {
        background:
          radial-gradient(circle at var(--holo-x, 50%) var(--holo-y, 50%), rgba(255,255,255,.62), rgba(255,232,250,.22) 28%, transparent 50%),
          linear-gradient(var(--holo-angle, 120deg),
            transparent 16%,
            rgba(232,112,182,.32) 32%,
            rgba(248,208,108,.34) 42%,
            rgba(116,218,188,.30) 52%,
            rgba(110,174,248,.32) 62%,
            rgba(182,132,242,.28) 72%,
            transparent 84%);
        background-size: 100% 100%, 220% 220%;
        background-position: 0 0, var(--holo-bg-x, 50%) var(--holo-bg-y, 50%);
        opacity: var(--holo-op, 0);
        mix-blend-mode: color-dodge;
        transition: none;
      }
      .card.is-holo-active.r-UR::after {
        z-index: 2;
        background:
          radial-gradient(circle at calc(100% - var(--holo-x, 50%)) calc(100% - var(--holo-y, 50%)), rgba(255,255,255,.32), transparent 46%),
          repeating-linear-gradient(calc(var(--holo-angle, 120deg) - 74deg), transparent 0 6px, rgba(255,255,255,.11) 6px 8px, transparent 8px 15px),
          conic-gradient(from var(--holo-angle, 120deg), #ff7ab826, #ffe26a26, #7dffb826, #6ab8ff26, #c58bff26, #ff7ab826);
        opacity: calc(0.45 + var(--holo-op, 0) * .55);
        mix-blend-mode: color-dodge;
      }
      @media (prefers-reduced-motion: reduce) {
        .card.is-holo-active { transform: none !important; will-change: auto !important; }
        .card.is-holo-active::before, .card.is-holo-active::after { opacity: 0 !important; }
      }
      body.reduce-motion .card.is-holo-active { transform: none !important; will-change: auto !important; }
      body.reduce-motion .card.is-holo-active::before, body.reduce-motion .card.is-holo-active::after { opacity: 0 !important; }
    `;
    document.head.appendChild(st);

    function stepHolo(now) {
      holoRaf = 0;
      if (!activeCard || isReducedMotion() || document.hidden) {
        resetHolo();
        return;
      }
      // 如果卡片已从 DOM 移除或所在遮罩已关闭，立即停帧释放
      if (!activeCard.isConnected || activeCard.offsetParent === null) {
        resetHolo();
        return;
      }
      const dt = lastHoloNow ? Math.min(0.1, Math.max(0.004, (now - lastHoloNow) / 1000)) : 1 / 60;
      lastHoloNow = now;
      const baseK = targetOp === 0 ? 0.28 : 0.22;
      const k = 1 - Math.pow(1 - baseK, dt * 60);
      curRx += (targetRx - curRx) * k;
      curRy += (targetRy - curRy) * k;
      curHx += (targetHx - curHx) * k;
      curHy += (targetHy - curHy) * k;
      curOp += (targetOp - curOp) * k;

      const settled =
        Math.abs(targetRx - curRx) < 0.04 &&
        Math.abs(targetRy - curRy) < 0.04 &&
        Math.abs(targetOp - curOp) < 0.015;

      if (settled && targetOp === 0) {
        lastHoloNow = 0;
        clearCardStyle(activeCard);
        activeCard = null;
        return;
      }

      const angle = 112 + curRy * 4.5 - curRx * 2.5;
      const bgX = 50 + (curHx - 50) * 0.65;
      const bgY = 50 + (curHy - 50) * 0.65;
      activeCard.style.transform = `perspective(960px) rotateX(${curRx.toFixed(2)}deg) rotateY(${curRy.toFixed(2)}deg)`;
      activeCard.style.setProperty('--holo-x', curHx.toFixed(1) + '%');
      activeCard.style.setProperty('--holo-y', curHy.toFixed(1) + '%');
      activeCard.style.setProperty('--holo-bg-x', bgX.toFixed(1) + '%');
      activeCard.style.setProperty('--holo-bg-y', bgY.toFixed(1) + '%');
      activeCard.style.setProperty('--holo-angle', angle.toFixed(1) + 'deg');
      activeCard.style.setProperty('--holo-op', curOp.toFixed(3));

      if (!settled) {
        holoRaf = requestAnimationFrame(stepHolo);
      } else {
        lastHoloNow = 0;
      }
    }

    function kickHolo() {
      if (!holoRaf && activeCard) {
        holoRaf = requestAnimationFrame(stepHolo);
      }
    }

    document.addEventListener(
      'pointermove',
      e => {
        if (isReducedMotion() || document.hidden) return;
        if (e.pointerType === 'touch') return;
        const rawTarget =
          e.target && typeof e.target.closest === 'function'
            ? e.target.closest(HOLO_SELECTOR)
            : null;
        const target =
          rawTarget && (!rawTarget.closest || !rawTarget.closest('.insp-stage')) ? rawTarget : null;
        if (!target) {
          if (activeCard) {
            targetRx = 0;
            targetRy = 0;
            targetOp = 0;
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
      },
      { passive: true },
    );

    const release = () => {
      if (!activeCard) return;
      targetRx = 0;
      targetRy = 0;
      targetOp = 0;
      kickHolo();
    };
    document.addEventListener('pointerleave', release, { passive: true });
    document.addEventListener('pointercancel', release, { passive: true });
    if (typeof root.addEventListener === 'function') {
      root.addEventListener('blur', resetHolo, { passive: true });
    }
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
