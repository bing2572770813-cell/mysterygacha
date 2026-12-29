/* 抽卡：撕包演出 → 结算 → 结果层。纯逻辑在 core/draw.js，这边只管表现与落账。 */
import { ctx } from './ctx.js';
import { $, esc, fmt, toast, announce } from './dom.js';
import { sfx } from './sfx.js';
import { formatDrawAnnouncement } from './shortcuts.js';
import { batch, persist, collect, gainExp, checkTrophies, questTrack, levelState, MAX_HISTORY, freshAnalytics, HIGH_PITY_LIMIT } from './store.js';
import { isAutoSkipEnabled } from './prefs.js';

const Econ = window.MysticaEconomy;
const Face = window.MysticaFace;
const pool = ctx.pool;
const SEQ_SETS = new Set(['set-goetia', 'set-hexagrams', 'set-runes', 'set-tarot']);

function isFilled(v) {
  return v != null && String(v).trim() !== '' && String(v).trim() !== '—';
}

function drawCardCode(c) {
  if (!c) return 'MY-001';
  const setIds = (pool && typeof pool.set === 'function' ? pool.set(c.set)?.ids : null) || [];
  const seq = (SEQ_SETS.has(c.set) && /^\d+$/.test(String(c.number)))
    ? String(c.number)
    : String(Math.max(1, setIds.indexOf(c.id) + 1));
  const prefix = (c.set || '').replace('set-', '').slice(0, 2).toUpperCase() || 'MY';
  return `${prefix}-${seq.padStart(3, '0')}`;
}

function drawOddsOf(c) {
  const t = pool.TIERS.indexOf(c.rarity);
  const p = Econ.levelOdds(levelState().level)[t] / 100;
  const n = (pool.byTier[t] || []).length || 1;
  return { p, oneIn: Math.max(1, Math.round(1 / (p / n))) };
}

export function cardMarkup(id, extra = '', moreExtra = '') {
  const c = pool.card(id);
  const chips = [
    ['体系', c.system], ['元素', c.element], ['行星', c.planet], ['金属', c.metal],
    ['颜色', c.color], ['数字', c.number], ['方位', c.direction], ['时代', c.era],
  ].filter(([, v]) => isFilled(v));
  const code = drawCardCode(c);
  const chipHtml = ([k, v]) => `<span class="chip">${esc(k)} <b>${esc(v)}</b></span>`;
  const restChips = chips.slice(3).map(chipHtml).join('');
  const rarity = esc(c.rarity);
  const seal = esc(String(c.system || '').slice(0, 2));
  const origHtml = isFilled(c.name_orig) ? `<p class="card-orig">${esc(c.name_orig)}</p>` : '';
  const flavorHtml = isFilled(c.flavor) ? `<p class="card-flavor">${esc(c.flavor)}</p>` : '';
  const meaningHtml = isFilled(c.meaning) ? `<p class="card-meaning">${esc(c.meaning)}</p>` : '';
  return `<article class="card r-${rarity}">
    <span class="card-frame" aria-hidden="true"></span>
    <span class="insp-sheen" aria-hidden="true"></span>
    <div class="card-top"><span>${esc(c.tradition)} · ${esc(c.system)}</span><span class="card-meta">${seal ? `<span class="card-seal" aria-hidden="true">${seal}</span>` : ''}<span class="card-no">${esc(code)}</span><span class="tier-badge">${rarity}</span></span></div>
    <div class="card-face">${Face.face(c, { size: 240 })}</div>
    <h2 class="card-name">${esc(c.name_cn)}</h2>
    ${origHtml}
    ${flavorHtml}
    ${meaningHtml}
    <div class="chips">${chips.slice(0, 3).map(chipHtml).join('')}</div>
    ${(restChips || moreExtra) ? `<details class="card-more"><summary>更多</summary>${restChips ? `<div class="chips">${restChips}</div>` : ''}${moreExtra}</details>` : ''}
    ${extra}
  </article>`;
}

export function toggleFav(id) {
  const save = ctx.save;
  const i = save.fav.indexOf(id);
  if (i >= 0) save.fav.splice(i, 1); else { save.fav.push(id); questTrack('fav'); }
  persist();
  if (typeof ctx.renderAll === 'function') ctx.renderAll();
  if (!$('resultOverlay').hidden) {
    const btn = $('resultBody').querySelector('[data-fav]');
    if (btn) btn.textContent = save.fav.includes(id) ? '取消收藏' : '收藏';
  }
  toast(save.fav.includes(id) ? '已收藏' : '已取消收藏');
}

/* 演出层的跨模块可见状态：跳过演出、遮罩点击判断与十连卡阵步进都要用。 */
export const pstate = {
  ceremony: null,
  revealing: false,
  spreadList: null,
  spreadIndex: -1,
  inspectingSpread: false,
  lastTen: { kind: 'base', cost: Econ.TEN_PULL_COST },
  tenSort: 'rarity',
  tenRawList: null,
};

export function bannerPricing(kind = 'base') {
  if (typeof kind === 'string' && kind.startsWith('set:')) {
    const set = pool && typeof pool.set === 'function' ? pool.set(kind.slice(4)) : null;
    if (set) {
      const oneCost = Econ.setPackCost(set.ids.length);
      return { kind, isSet: true, set, name: set.name, oneCost, tenCost: oneCost * Econ.TEN };
    }
  }
  return { kind: 'base', isSet: false, set: null, name: '基础卡池', oneCost: 0, tenCost: Econ.TEN_PULL_COST };
}

// WebGL 糖纸：不可用时返回 { ok:false }，自动退回 CSS 卡包
export const pack3d = (function initPack() {
  try {
    const cv = $('pack3d');
    if (new URLSearchParams(location.search).has('nogl')) return { ok: false }; // 便于验证兜底
    if (!cv || !window.MysticaPack3D) return { ok: false };
    const p = window.MysticaPack3D.create(cv);
    if (p.ok) {
      $('pouch').classList.add('has-3d');
      $('pouch').dataset.gl = 'ok';
    }
    return p;
  } catch (e) { return { ok: false }; }
})();

export const rng = Math.random;
// 低端机：内存与核心数偏低时跳过多段演出，只保留结果
const lowPower = (navigator.deviceMemory && navigator.deviceMemory < 4)
  || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2);
let tearing = false;
let fxBurst = null;

function canFinishTear() {
  if (ctx.view !== 'home') return false;
  if (!$('resultOverlay').hidden || !$('tenOverlay').hidden) return false;
  const dlg = $('dialog');
  if (dlg && dlg.open) return false;
  return true;
}

function isReducedMotion() {
  if (window.MysticaMotion && typeof window.MysticaMotion.prefersReducedMotion === 'function') {
    return Boolean(window.MysticaMotion.prefersReducedMotion());
  }
  const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  return Boolean(
    (mq && mq.matches)
    || (document.body && document.body.classList && document.body.classList.contains('reduce-motion')),
  );
}

/* 撕包：封口飞走 → 包体收缩 → 出卡。动画时长与 CSS 对齐（0.52s）。 */
export function tearAndDraw(kind = ctx.homeBanner || 'base') {
  if (tearing || pstate.revealing) return;
  if (!$('resultOverlay').hidden || !$('tenOverlay').hidden) return;
  const bp = bannerPricing(kind);
  if (bp.oneCost > ctx.save.stardust) {
    toast(`星辰不足，还差 ${bp.oneCost - ctx.save.stardust} 星辰`);
    return;
  }
  if (isAutoSkipEnabled()) {
    sfx.tear();
    drawAndShow(bp.kind, bp.oneCost);
    return;
  }
  const stage = document.querySelector('.stage');
  if (!stage) { drawAndShow(bp.kind, bp.oneCost); return; }
  tearing = true;
  sfx.tear();
  if (fxBurst) fxBurst();
  if (pack3d.ok) {
    // WebGL：由着色器演撕开，结束后复位卡包
    pack3d.tear(() => {
      tearing = false;
      if (canFinishTear()) drawAndShow(bp.kind, bp.oneCost);
      setTimeout(() => pack3d.reset(), 260);
    });
    return;
  }
  if (isReducedMotion()) {
    tearing = false;
    if (canFinishTear()) drawAndShow(bp.kind, bp.oneCost);
    return;
  }
  stage.classList.add('is-tearing');
  setTimeout(() => {
    stage.classList.remove('is-tearing');
    tearing = false;
    if (canFinishTear()) drawAndShow(bp.kind, bp.oneCost);
  }, 520);
}

/* ── 抽卡引擎 ── 纯逻辑在 js/core/draw.js（保底推进、按包出卡、成套保底、十连末位保底）。
   这里只负责：结账 → 落到图鉴 → 反馈。单抽与十连共用同一条结算路径。 */
const Draw = window.MysticaDraw;

export function applyDraw(kind, count, cost = 0) {
  const save = ctx.save;
  const an = save.analytics || (save.analytics = freshAnalytics());
  const spend = typeof cost === 'number' && Number.isFinite(cost) && cost > 0 ? Math.floor(cost) : 0;
  if (spend > 0) an.stardustSpent += spend;
  const res = Draw.run(pool, Econ, {
    kind, count, level: levelState().level, pity: save.pity, rng, owned: save.cards,
  });
  save.pity = res.pity;
  if (!Array.isArray(save.history)) save.history = [];
  const sourceKind = typeof kind === 'string' && kind.length > 0 ? kind : 'base';
  const ts = Date.now();
  const out = [];
  for (const p of res.pulls) {
    const r = collect(p.id);
    questTrack('draw');
    if (r.isNew) questTrack('collect');
    if (p.tierIndex >= 3) questTrack('ssr');
    if (p.tierIndex === 4) questTrack('ur');
    save.pulls += 1;
    save.opened += 1;
    save.history.push({
      ts,
      id: p.id,
      kind: sourceKind,
      tier: p.tierIndex,
      isNew: Boolean(r.isNew),
      dust: r.dust || 0,
      pityHit: Boolean(p.pityHit),
      pity: p.pity ? { sr: p.pity.sr, ssr: p.pity.ssr, ur: p.pity.ur } : { sr: 0, ssr: 0, ur: 0 },
    });
    an.trackedPulls += 1;
    if (p.tierIndex >= 0 && p.tierIndex < 5) an.tierCounts[p.tierIndex] += 1;
    const hit = p.pityAtHit;
    if (hit) {
      if (p.tierIndex === 2) {
        an.pitySums.sr += hit.sr;
        an.pityHits.sr += 1;
      } else if (p.tierIndex === 3) {
        an.pitySums.ssr += hit.ssr;
        an.pityHits.ssr += 1;
        an.recentHighPity.push({ id: p.id, tier: 'SSR', pity: hit.ssr });
      } else if (p.tierIndex === 4) {
        an.pitySums.ur += hit.ur;
        an.pityHits.ur += 1;
        an.recentHighPity.push({ id: p.id, tier: 'UR', pity: hit.ur });
      }
    }
    if (an.recentHighPity.length > HIGH_PITY_LIMIT) {
      an.recentHighPity.splice(0, an.recentHighPity.length - HIGH_PITY_LIMIT);
    }
    gainExp(Econ.expFor(p.tierIndex));
    if (p.pityHit) toast('成套保底命中：必出未收录卡');
    out.push({ id: p.id, ...r });
  }
  if (save.history.length > MAX_HISTORY) {
    save.history.splice(0, save.history.length - MAX_HISTORY);
  }
  return out;
}

export function setMissing(set) {
  return set.ids.filter(id => !ctx.save.cards[id]).length;
}

export function pityLine() {
  const left = Draw.pityLeft(Econ, ctx.save.pity);
  return `保底：<b>${left.sr}</b> 抽内必出 SR 以上 · <b>${left.ssr}</b> 抽内必出 SSR 以上 · <b>${left.ur}</b> 抽内必出 UR`;
}

export function drawAndShow(kind, cost) {
  // 免费抽不限次数：不做运营式节流
  if (cost > ctx.save.stardust) { toast(`星辰不足，还差 ${cost - ctx.save.stardust} 星辰`); return false; }
  let res;
  batch(() => {
    ctx.save.stardust -= cost;
    if (String(kind).startsWith('set:') && cost > 0) questTrack('pack');
    [res] = applyDraw(kind, 1, cost);
    checkTrophies();
    persist();
  });
  showResult(res, { kind, cost });   // 结果层盖住整屏，视图等关掉再重画
  return true;
}

export function tenPull(cost, kind = 'base') {
  if (cost > ctx.save.stardust) { toast(`星辰不足，还差 ${cost - ctx.save.stardust} 星辰`); return false; }
  sfx.tear();
  let out;
  batch(() => {
    ctx.save.stardust -= cost;
    if (String(kind).startsWith('set:') && cost > 0) questTrack('pack');
    out = applyDraw(kind, Econ.TEN, cost);
    checkTrophies();
    persist();
  });
  showTen(out, { kind, cost });       // 同上
  return true;
}

/* SSR / UR 的全屏演出：光带 + 档位大字 + 画面轻震 */
let cutTimer = 0;
function celebrate(tier) {
  const idx = pool.TIERS.indexOf(tier);
  if (idx < 3) return;
  const c = $('cutin');
  c.className = 'cutin' + (tier === 'UR' ? ' ur' : '');
  $('cutinTier').textContent = tier;
  c.hidden = false;
  c.classList.remove('show'); void c.offsetWidth; c.classList.add('show');
  if (tier === 'UR') {
    document.body.classList.remove('shake-ur'); void document.body.offsetWidth; document.body.classList.add('shake-ur');
  }
  clearTimeout(cutTimer);
  cutTimer = setTimeout(() => { c.hidden = true; document.body.classList.remove('shake-ur'); }, 1600);
}

function bindResultActions(res, opts = {}) {
  const retBtn = $('resultReturnTen');
  if (retBtn) retBtn.onclick = () => returnToTenSpread();
  const prevBtn = $('resultPrev');
  if (prevBtn) prevBtn.onclick = () => stepSpread(-1);
  const nextBtn = $('resultNext');
  if (nextBtn) nextBtn.onclick = () => stepSpread(1);

  const again = $('resultAgain');
  if (again) {
    const kind = opts.kind || 'base';
    if (typeof opts.onRepeat === 'function') {
      again.onclick = () => {
        if (again.disabled) return;
        $('resultOverlay').hidden = true;
        opts.onRepeat();
      };
    } else if (typeof kind === 'string' && kind.startsWith('set:')) {
      const bp = bannerPricing(kind);
      const nextCost = opts.cost > 0 ? opts.cost : bp.oneCost;
      again.onclick = () => {
        if (ctx.save.stardust < nextCost) {
          toast(`星辰不足，还差 ${nextCost - ctx.save.stardust} 星辰`);
          return;
        }
        $('resultOverlay').hidden = true;
        if (drawAndShow(bp.kind, nextCost)) ctx.renderAll();
      };
    } else {
      again.onclick = () => { $('resultOverlay').hidden = true; tearAndDraw('base'); };
    }
  }
  const fav = $('resultBody').querySelector('[data-fav]');
  if (fav) fav.onclick = e => toggleFav(e.currentTarget.dataset.fav);
  const shareBtn = $('resultBody').querySelector('[data-share]');
  if (shareBtn) shareBtn.onclick = () => import('./share.js').then(m => m.saveCardImage(shareBtn.dataset.share)).catch(() => toast('保存卡面图片失败，请稍后重试'));
}

export function showResult(res, opts = {}) {
  const {
    fromSpread = false,
    kind = 'base',
    cost = 0,
    onRepeat = null,
    repeatLabel = '',
    repeatSub = '',
    repeatDisabled = false,
  } = opts;
  if (pstate.ceremony && typeof pstate.ceremony.cancel === 'function') {
    pstate.ceremony.cancel();
    pstate.ceremony = null;
  }
  const inspecting = Boolean(fromSpread && Array.isArray(pstate.spreadList) && pstate.spreadList.length > 0);
  pstate.inspectingSpread = inspecting;
  if (!inspecting) {
    pstate.spreadList = null;
    pstate.spreadIndex = -1;
  }
  const closeBtn = $('resultClose');
  if (closeBtn && typeof closeBtn.setAttribute === 'function') {
    closeBtn.setAttribute('aria-label', inspecting ? '返回十连结果' : '关闭抽卡结果');
  }

  const c = pool.card(res.id);
  const od = drawOddsOf(c);
  /* 合成产物也走这个结果层：重复时不能叫「拆解」，合成不发星辰 */
  const tail = res.vaultName
    ? `${esc(res.vaultName)} · 新收录`
    : (res.synth
      ? (res.isNew ? '合成成功 · 新收录' : '合成成功 · 已有此卡')
      : (res.isNew ? '新收录' : '重复 · 拆解为 ' + res.dust + ' 星辰'));

  let primaryBtnHtml;
  if (inspecting) {
    primaryBtnHtml = '<button class="btn primary" id="resultReturnTen" type="button">返回十连</button>';
  } else if (typeof onRepeat === 'function') {
    const disAttr = repeatDisabled ? ' disabled aria-disabled="true"' : '';
    const subHtml = repeatSub ? `<small>${esc(repeatSub)}</small>` : '';
    primaryBtnHtml = `<button class="btn primary${repeatDisabled ? ' is-unaffordable' : ''}" id="resultAgain" type="button"${disAttr}>${esc(repeatLabel || '再开一匣')}${subHtml}</button>`;
  } else if (typeof kind === 'string' && kind.startsWith('set:')) {
    const bp = bannerPricing(kind);
    const nextCost = cost > 0 ? cost : bp.oneCost;
    const lack = Math.max(0, nextCost - ctx.save.stardust);
    const affordable = lack === 0;
    const disAttr = affordable ? '' : ` disabled aria-disabled="true" title="${esc(`星辰不足，需要 ${nextCost} 星辰，还差 ${lack} 星辰`)}"`;
    const subText = affordable ? `${fmt(nextCost)} 星辰` : `缺 ${fmt(lack)} 星辰`;
    primaryBtnHtml = `<button class="btn primary${affordable ? '' : ' is-unaffordable'}" id="resultAgain" type="button"${disAttr}>再来一包<small>${esc(subText)}</small></button>`;
  } else {
    primaryBtnHtml = '<button class="btn primary" id="resultAgain" type="button">下一包<small>免费</small></button>';
  }

  const spreadNavHtml = inspecting && pstate.spreadList.length > 1
    ? `<nav class="insp-nav result-spread-nav" aria-label="十连切卡">
        <button class="insp-nav-btn" id="resultPrev" type="button" aria-label="上一张"><span aria-hidden="true">‹</span><span>上一张</span></button>
        <span class="insp-nav-pos" aria-label="当前位置">${pstate.spreadIndex + 1} / ${pstate.spreadList.length}</span>
        <button class="insp-nav-btn" id="resultNext" type="button" aria-label="下一张"><span>下一张</span><span aria-hidden="true">›</span></button>
      </nav>`
    : '';

  const footer = `<div class="result-footer">
    ${spreadNavHtml}
    <div class="result-actions">
      <button class="btn" data-fav="${res.id}" type="button">${ctx.save.fav.includes(res.id) ? '取消收藏' : '收藏'}</button>
      <button class="btn" type="button" data-share="${res.id}">存图</button>
      ${primaryBtnHtml}
    </div>
    <p class="result-report">${tail} · 单抽命中这张的概率 <b>1/${od.oneIn}</b></p>
  </div>`;
  const back = window.MysticaCardBack ? window.MysticaCardBack.cardBack(c.rarity) : '';
  $('resultBody').innerHTML = `<div class="result-stage">
    <div class="flip" id="flipWrap">
      <div class="flip-back r-${c.rarity}">${back}</div>
      <div class="flip-front">${cardMarkup(res.id)}</div>
    </div>
  </div>${footer}`;
  bindResultActions(res, { kind, cost, onRepeat });

  if (!isFilled(c.meaning) && !isFilled(c.flavor)) {
    const shownId = res.id;
    import('./entries.js').then(({ isLoreLoaded, ensureLore }) => {
      if (isLoreLoaded()) return;
      return ensureLore().then(() => {
        const ovNow = $('resultOverlay');
        if (!ovNow || ovNow.hidden) return;
        const body = $('resultBody');
        const favBtn = body && body.querySelector ? body.querySelector('[data-fav]') : null;
        if (!favBtn || favBtn.dataset.fav !== shownId) return;
        const cardEl = body.querySelector('.flip-front .card');
        const cardData = pool.card(shownId);
        if (!cardEl || !cardData) return;
        const anchor = cardEl.querySelector('.chips');
        if (cardData.flavor && !cardEl.querySelector('.card-flavor')) {
          const p = document.createElement('p');
          p.className = 'card-flavor';
          p.textContent = cardData.flavor;
          if (anchor) cardEl.insertBefore(p, anchor); else cardEl.appendChild(p);
        }
        if (cardData.meaning && !cardEl.querySelector('.card-meaning')) {
          const p = document.createElement('p');
          p.className = 'card-meaning';
          p.textContent = cardData.meaning;
          if (anchor) cardEl.insertBefore(p, anchor); else cardEl.appendChild(p);
        }
      });
    }).catch(() => {});
  }

  const ov = $('resultOverlay');
  ov.className = 'overlay tier-' + c.rarity;
  if (isAutoSkipEnabled()) {
    clearTimeout(cutTimer);
    const cutin = $('cutin');
    if (cutin) cutin.hidden = true;
    if (document.body && document.body.classList) document.body.classList.remove('shake-ur');
    pstate.revealing = false;
    ov.hidden = false;
    const skipBtn = $('skipCeremony');
    if (skipBtn) skipBtn.hidden = true;
    const w = $('flipWrap');
    if (w && w.classList) {
      w.classList.add('is-front');
      w.classList.add('is-revealed');
    }
    sfx.reveal(c.rarity);
    announce(formatDrawAnnouncement([res], pool));
    return;
  }
  const idx = pool.TIERS.indexOf(c.rarity);
  const slow = Boolean(window.MysticaMotion && window.MysticaMotion.prefersReducedMotion()) || lowPower;
  const big = idx >= 3 && !slow;
  const flip = () => {
    const w = $('flipWrap');
    if (w) w.classList.add('is-front');
    sfx.flip();
  };

  if (big) {
    ov.hidden = true;
    $('skipCeremony').hidden = slow;
    pstate.revealing = true;
  } else {
    ov.hidden = false;
    pstate.revealing = false;
  }

  // 时间轴：演出一段 → 翻牌一段 → 音效一段；可整体跳过
  const tl = window.MysticaTimeline.create();
  if (big) {
    tl.at(0, () => celebrate(c.rarity))
      .at(640, () => { ov.hidden = false; })
      .at(700, flip)
      .at(1180, () => sfx.reveal(c.rarity))
      .at(1700, () => { $('cutin').hidden = true; $('skipCeremony').hidden = true; });
  } else {
    tl.at(120, flip).at(360, () => sfx.reveal(c.rarity));
  }
  tl.onEnd(() => {
    pstate.revealing = false;
    ov.hidden = false;
    $('skipCeremony').hidden = true;
    const w = $('flipWrap');
    if (w && !w.classList.contains('is-front')) w.classList.add('is-front');
  });
  pstate.ceremony = tl;
  tl.run();
  if (!big) $('skipCeremony').hidden = true;
  announce(formatDrawAnnouncement([res], pool));
}

export function cancelTenCeremony() {
  if (pstate.ceremony && typeof pstate.ceremony.cancel === 'function') {
    pstate.ceremony.cancel();
    pstate.ceremony = null;
  }
  pstate.revealing = false;
  const skipBtn = $('tenSkip');
  if (skipBtn) skipBtn.hidden = true;
}

export function sortTenList(raw, mode = 'rarity') {
  if (!Array.isArray(raw)) return [];
  if (mode !== 'rarity') return raw.slice();
  return raw
    .map((item, idx) => ({ item, idx, tier: pool.tierIndex(item.id) }))
    .sort((a, b) => {
      if (b.tier !== a.tier) return b.tier - a.tier;
      const na = a.item.isNew ? 1 : 0;
      const nb = b.item.isNew ? 1 : 0;
      if (nb !== na) return nb - na;
      return a.idx - b.idx;
    })
    .map(x => x.item);
}

function syncTenAgainButton(kind, cost) {
  const again = $('tenAgain');
  if (!again) return;
  const actualCost = Math.max(0, Number(cost) || 0);
  const lack = Math.max(0, actualCost - ctx.save.stardust);
  const affordable = lack === 0;
  again.disabled = !affordable;
  if (typeof again.setAttribute === 'function') {
    again.setAttribute('aria-disabled', affordable ? 'false' : 'true');
  }
  if (again.classList) again.classList.toggle('is-unaffordable', !affordable);
  if (affordable) {
    if (typeof again.removeAttribute === 'function') again.removeAttribute('title');
    again.innerHTML = `再来十连<small>${esc(fmt(actualCost))} 星辰</small>`;
  } else {
    if (typeof again.setAttribute === 'function') {
      again.setAttribute('title', `星辰不足，需要 ${actualCost} 星辰，还差 ${lack} 星辰`);
    }
    again.innerHTML = `星辰不足<small>需 ${esc(fmt(actualCost))} · 缺 ${esc(fmt(lack))}</small>`;
  }
  again.onclick = () => {
    if (ctx.save.stardust < actualCost) {
      toast(`星辰不足，还差 ${actualCost - ctx.save.stardust} 星辰`);
      return;
    }
    cancelTenCeremony();
    $('tenOverlay').hidden = true;
    if (tenPull(actualCost, kind)) ctx.renderAll();
  };
}

function renderTenGrid(displayList, { immediate = true } = {}) {
  const grid = $('tenGrid');
  if (!grid) return;
  const slotCls = immediate ? 'ten-slot is-revealed' : 'ten-slot is-pending';
  grid.innerHTML = displayList.map((r, i) => {
    const c = pool.card(r.id);
    const tierCls = c && c.rarity ? ` tier-${c.rarity}` : '';
    return `<div class="${slotCls}${tierCls}" data-ten-slot="${i}">${Face.miniCard(c, { owned: true, fresh: r.isNew })}</div>`;
  }).join('');
  pstate.spreadList = displayList;
  const shareBtn = $('tenShare');
  if (shareBtn) {
    shareBtn.onclick = () => import('./share.js').then(m => m.saveTenImage(displayList)).catch(() => toast('保存十连结果图片失败，请稍后重试'));
  }
  grid.querySelectorAll('[data-card]').forEach((btn, i) => {
    btn.onclick = () => {
      if (pstate.revealing && pstate.ceremony) {
        pstate.ceremony.skip();
        return;
      }
      const r = displayList[i];
      const id = btn.dataset.card;
      $('tenOverlay').hidden = true;
      pstate.spreadList = displayList;
      pstate.spreadIndex = i;
      showResult({ id, isNew: Boolean(r && r.isNew), dust: r ? r.dust : 0, tier: pool.tierIndex(id) }, { fromSpread: true });
    };
  });
}

function showTen(list, { kind = 'base', cost = Econ.TEN_PULL_COST } = {}) {
  cancelTenCeremony();
  pstate.inspectingSpread = false;
  pstate.tenRawList = list.slice();
  pstate.lastTen = { kind, cost };
  const bp = bannerPricing(kind);
  const news = list.filter(r => r.isNew).length;
  const dust = list.reduce((a, r) => a + (r.isNew ? 0 : r.dust), 0);
  const bestTierIdx = list.reduce((m, r) => Math.max(m, pool.tierIndex(r.id)), 0);
  const titlePrefix = bp.isSet ? `${bp.name}十连` : '十连';
  const titleEl = $('tenTitle');
  if (titleEl) titleEl.textContent = `${titlePrefix} · 新收录 ${news} 张`;
  const sum = $('tenSummary');
  if (sum) {
    sum.innerHTML = `新收 <b>${news}</b> · 重复 <b>${list.length - news}</b> 张，拆成 <b>${dust}</b> 星辰`;
  }

  const displayList = sortTenList(list, pstate.tenSort);
  const immediate = isAutoSkipEnabled() || isReducedMotion() || lowPower || !window.MysticaTimeline;
  renderTenGrid(displayList, { immediate });
  syncTenAgainButton(kind, cost);

  const sortBtn = $('tenSort');
  const syncSortBtn = () => {
    if (!sortBtn) return;
    const isRarity = pstate.tenSort === 'rarity';
    sortBtn.textContent = isRarity ? '稀有度优先' : '抽卡顺序';
    if (typeof sortBtn.setAttribute === 'function') {
      sortBtn.setAttribute('aria-pressed', isRarity ? 'true' : 'false');
    }
  };
  syncSortBtn();
  if (sortBtn) {
    sortBtn.onclick = () => {
      if (pstate.revealing && pstate.ceremony) pstate.ceremony.skip();
      pstate.tenSort = pstate.tenSort === 'rarity' ? 'order' : 'rarity';
      syncSortBtn();
      renderTenGrid(sortTenList(pstate.tenRawList || list, pstate.tenSort), { immediate: true });
    };
  }

  const skipBtn = $('tenSkip');
  if (skipBtn) {
    skipBtn.hidden = immediate;
    skipBtn.onclick = () => {
      if (pstate.ceremony) pstate.ceremony.skip();
    };
  }

  $('tenOverlay').hidden = false;
  pstate.spreadIndex = -1;
  announce(formatDrawAnnouncement(displayList, pool));

  if (immediate) {
    sfx.reveal(pool.TIERS[bestTierIdx] || 'N');
    pstate.revealing = false;
    return;
  }

  pstate.revealing = true;
  const revealSlot = idx => {
    const grid = $('tenGrid');
    if (!grid || typeof grid.querySelector !== 'function') return;
    const slot = grid.querySelector(`[data-ten-slot="${idx}"]`);
    if (slot && slot.classList) {
      slot.classList.remove('is-pending');
      slot.classList.add('is-revealed');
    }
  };
  const revealAllSlots = () => {
    const grid = $('tenGrid');
    if (grid && typeof grid.querySelectorAll === 'function') {
      grid.querySelectorAll('.ten-slot').forEach(slot => {
        if (slot.classList) {
          slot.classList.remove('is-pending');
          slot.classList.add('is-revealed');
        }
      });
    }
  };

  const tl = window.MysticaTimeline.create();
  for (let i = 0; i < displayList.length; i++) {
    tl.at(i * 85, () => {
      revealSlot(i);
      if (i % 2 === 0) sfx.flip();
    });
  }
  tl.at(displayList.length * 85 + 60, () => {
    sfx.reveal(pool.TIERS[bestTierIdx] || 'N');
  });
  tl.onEnd(() => {
    revealAllSlots();
    pstate.revealing = false;
    if (skipBtn) skipBtn.hidden = true;
  });
  pstate.ceremony = tl;
  tl.run();
}

export function returnToTenSpread() {
  if (!pstate.inspectingSpread) return false;
  if (pstate.ceremony && typeof pstate.ceremony.cancel === 'function') {
    pstate.ceremony.cancel();
    pstate.ceremony = null;
  }
  pstate.revealing = false;
  pstate.inspectingSpread = false;
  const ov = $('resultOverlay');
  if (ov) ov.hidden = true;
  const closeBtn = $('resultClose');
  if (closeBtn && typeof closeBtn.setAttribute === 'function') {
    closeBtn.setAttribute('aria-label', '关闭抽卡结果');
  }
  const tenOv = $('tenOverlay');
  if (tenOv) {
    syncTenAgainButton(pstate.lastTen.kind, pstate.lastTen.cost);
    tenOv.hidden = false;
    const grid = $('tenGrid');
    const items = grid && typeof grid.querySelectorAll === 'function' ? [...grid.querySelectorAll('[data-card]')] : [];
    const target = (pstate.spreadIndex >= 0 && items[pstate.spreadIndex]) || $('tenClose');
    if (target && typeof target.focus === 'function') {
      try { target.focus({ preventScroll: true }); } catch {}
    }
  }
  return true;
}

export function stepSpread(delta) {
  const list = pstate.spreadList;
  if (!Array.isArray(list) || list.length < 2) return false;
  const nextIdx = (pstate.spreadIndex + delta + list.length) % list.length;
  const r = list[nextIdx];
  if (!r) return false;
  pstate.spreadIndex = nextIdx;
  showResult({ id: r.id, isNew: Boolean(r.isNew), dust: r.dust || 0, tier: pool.tierIndex(r.id) }, { fromSpread: true });
  return true;
}

export const setBurst = fn => { fxBurst = fn; };


