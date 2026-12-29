/* 抽卡：撕包演出 → 结算 → 结果层。纯逻辑在 core/draw.js，这边只管表现与落账。 */
import { ctx } from './ctx.js';
import { $, esc, toast, announce } from './dom.js';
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
export const pstate = { ceremony: null, revealing: false, spreadList: null, spreadIndex: -1 };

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
export function tearAndDraw() {
  if (tearing || pstate.revealing) return;
  if (!$('resultOverlay').hidden || !$('tenOverlay').hidden) return;
  if (isAutoSkipEnabled()) {
    sfx.tear();
    drawAndShow('base', 0);
    return;
  }
  const stage = document.querySelector('.stage');
  if (!stage) { drawAndShow('base', 0); return; }
  tearing = true;
  sfx.tear();
  if (fxBurst) fxBurst();
  if (pack3d.ok) {
    // WebGL：由着色器演撕开，结束后复位卡包
    pack3d.tear(() => {
      tearing = false;
      if (canFinishTear()) drawAndShow('base', 0);
      setTimeout(() => pack3d.reset(), 260);
    });
    return;
  }
  if (isReducedMotion()) {
    tearing = false;
    if (canFinishTear()) drawAndShow('base', 0);
    return;
  }
  stage.classList.add('is-tearing');
  setTimeout(() => {
    stage.classList.remove('is-tearing');
    tearing = false;
    if (canFinishTear()) drawAndShow('base', 0);
  }, 520);
}

/* ── 抽卡引擎 ── 纯逻辑在 js/core/draw.js（保底推进、按包出卡、成套保底、十连末位保底）。
   这里只负责：结账 → 落到图鉴 → 反馈。单抽与十连共用同一条结算路径。 */
const Draw = window.MysticaDraw;

export function recordNonDrawSpend(kind, amount) {
  const n = typeof amount === 'number' && Number.isFinite(amount) && amount > 0 ? Math.floor(amount) : 0;
  if (n <= 0) return 0;
  const save = ctx.save;
  if (!save) return 0;
  const src = (save.nonDrawSpent && typeof save.nonDrawSpent === 'object' && !Array.isArray(save.nonDrawSpent))
    ? save.nonDrawSpent
    : (save.nonDrawSpent = { total: 0, shelf: 0, reroll: 0, vault: 0, boost: 0, direct: 0 });
  src.total = (Number(src.total) || 0) + n;
  if (typeof kind === 'string' && kind.length > 0 && kind !== 'total') {
    src[kind] = (Number(src[kind]) || 0) + n;
  }
  return n;
}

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
  const packKey = sourceKind === 'base' && (count >= Econ.TEN || spend > 0) ? 'ten' : sourceKind;
  if (!save.packStats || typeof save.packStats !== 'object' || Array.isArray(save.packStats)) {
    save.packStats = {};
  }
  const ps = save.packStats[packKey] || (save.packStats[packKey] = { pulls: 0, spend: 0, tiers: [0, 0, 0, 0, 0] });
  if (!Array.isArray(ps.tiers) || ps.tiers.length < 5) ps.tiers = [0, 0, 0, 0, 0];
  ps.spend = (Number(ps.spend) || 0) + spend;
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
    ps.pulls = (Number(ps.pulls) || 0) + 1;
    if (p.tierIndex >= 0 && p.tierIndex < 5) ps.tiers[p.tierIndex] = (Number(ps.tiers[p.tierIndex]) || 0) + 1;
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
  showResult(res);   // 结果层盖住整屏，视图等关掉再重画
  return true;
}

export function tenPull(cost) {
  if (cost > ctx.save.stardust) { toast(`星辰不足，还差 ${cost - ctx.save.stardust} 星辰`); return false; }
  sfx.tear();
  let out;
  batch(() => {
    ctx.save.stardust -= cost;
    out = applyDraw('base', Econ.TEN, cost);
    checkTrophies();
    persist();
  });
  showTen(out);       // 同上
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

function bindResultActions(res) {
  const again = $('resultAgain');
  if (again) again.onclick = () => { $('resultOverlay').hidden = true; tearAndDraw(); };
  const fav = $('resultBody').querySelector('[data-fav]');
  if (fav) fav.onclick = e => toggleFav(e.currentTarget.dataset.fav);
  const shareBtn = $('resultBody').querySelector('[data-share]');
  if (shareBtn) shareBtn.onclick = () => import('./share.js').then(m => m.saveCardImage(shareBtn.dataset.share)).catch(() => toast('保存卡面图片失败，请稍后重试'));
}

export function showResult(res, { fromSpread = false } = {}) {
  if (pstate.ceremony && typeof pstate.ceremony.cancel === 'function') {
    pstate.ceremony.cancel();
    pstate.ceremony = null;
  }
  if (!fromSpread) {
    pstate.spreadList = null;
    pstate.spreadIndex = -1;
  }
  const c = pool.card(res.id);
  const od = drawOddsOf(c);
  /* 合成产物也走这个结果层：重复时不能叫「拆解」，合成不发星辰 */
  const tail = res.synth
    ? (res.isNew ? '合成成功 · 新收录' : '合成成功 · 已有此卡')
    : (res.isNew ? '新收录' : '重复 · 拆解为 ' + res.dust + ' 星辰');
  const footer = `<div class="result-footer">
    <div class="result-actions">
      <button class="btn" data-fav="${res.id}" type="button">${ctx.save.fav.includes(res.id) ? '取消收藏' : '收藏'}</button>
      <button class="btn" type="button" data-share="${res.id}">存图</button>
      <button class="btn primary" id="resultAgain" type="button">下一包<small>免费</small></button>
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
  bindResultActions(res);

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

function showTen(list) {
  const news = list.filter(r => r.isNew).length;
  const dust = list.reduce((a, r) => a + (r.isNew ? 0 : r.dust), 0);
  const bestTierIdx = list.reduce((m, r) => Math.max(m, pool.tierIndex(r.id)), 0);
  sfx.reveal(pool.TIERS[bestTierIdx] || 'N');
  $('tenTitle').textContent = `十连 · 新收录 ${news} 张`;
  const sum = $('tenSummary');
  if (sum) {
    sum.innerHTML = `新收 <b>${news}</b> · 重复 <b>${10 - news}</b> 张，拆成 <b>${dust}</b> 星辰`;
  }
  $('tenGrid').innerHTML = list.map(r => Face.miniCard(pool.card(r.id), { owned: true, fresh: r.isNew })).join('');
  $('tenOverlay').hidden = false;
  pstate.spreadList = list;
  pstate.spreadIndex = -1;
  announce(formatDrawAnnouncement(list, pool));
  $('tenShare').onclick = () => import('./share.js').then(m => m.saveTenImage(list)).catch(() => toast('保存十连结果图片失败，请稍后重试'));
  $('tenGrid').querySelectorAll('[data-card]').forEach((btn, i) => {
    btn.onclick = () => {
      const r = list[i];
      const id = btn.dataset.card;
      $('tenOverlay').hidden = true;
      pstate.spreadList = list;
      pstate.spreadIndex = i;
      showResult({ id, isNew: Boolean(r && r.isNew), dust: r ? r.dust : 0, tier: pool.tierIndex(id) }, { fromSpread: true });
    };
  });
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


