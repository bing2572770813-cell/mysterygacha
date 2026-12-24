/* 抽卡：撕包演出 → 结算 → 结果层。纯逻辑在 core/draw.js，这边只管表现与落账。 */
import { ctx } from './ctx.js';
import { $, toast, announce } from './dom.js';
import { sfx } from './sfx.js';
import { formatDrawAnnouncement } from './shortcuts.js';
import { batch, persist, collect, gainExp, checkTrophies, questTrack, levelState } from './store.js';
import { oddsOf, isLoreLoaded, ensureLore } from './entries.js';
import { cardMarkup, toggleFav } from './card.js';

const Econ = window.MysticaEconomy;
const Face = window.MysticaFace;
const pool = ctx.pool;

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

const AUTO_SKIP_KEY = 'mystica-autoskip';

function isAutoSkipEnabled() {
  try { return localStorage.getItem(AUTO_SKIP_KEY) === '1'; } catch { return Boolean(ctx.autoSkip); }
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

export function applyDraw(kind, count) {
  const save = ctx.save;
  const res = Draw.run(pool, Econ, {
    kind, count, level: levelState().level, pity: save.pity, rng, owned: save.cards,
  });
  save.pity = res.pity;
  const out = [];
  for (const p of res.pulls) {
    const r = collect(p.id);
    questTrack('draw');
    if (r.isNew) questTrack('collect');
    if (p.tierIndex >= 3) questTrack('ssr');
    if (p.tierIndex === 4) questTrack('ur');
    save.pulls += 1;
    save.opened += 1;
    gainExp(Econ.expFor(p.tierIndex));
    if (p.pityHit) toast('成套保底：这张是你缺的');
    out.push({ id: p.id, ...r });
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
  if (cost > ctx.save.stardust) { toast('星辰不够'); return false; }
  let res;
  batch(() => {
    ctx.save.stardust -= cost;
    if (String(kind).startsWith('set:') && cost > 0) questTrack('pack');
    [res] = applyDraw(kind, 1);
    checkTrophies();
    persist();
  });
  showResult(res);   // 结果层盖住整屏，视图等关掉再重画
  return true;
}

export function tenPull(cost) {
  if (cost > ctx.save.stardust) { toast('星辰不够'); return false; }
  sfx.tear();
  let out;
  batch(() => {
    ctx.save.stardust -= cost;
    out = applyDraw('base', Econ.TEN);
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
  if (shareBtn) shareBtn.onclick = () => import('./share.js').then(m => m.saveCardImage(shareBtn.dataset.share)).catch(() => toast('存图失败'));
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
  const od = oddsOf(c);
  const report = `<p class="result-report">单抽命中这张的概率 <b>1/${od.oneIn}</b></p>`;
  /* 合成产物也走这个结果层：重复时不能叫「拆解」，合成不发星辰 */
  const tail = res.synth
    ? (res.isNew ? '合成成功 · 新收录' : '合成成功 · 已有此卡')
    : (res.isNew ? '新收录' : '重复 · 拆解为 ' + res.dust + ' 星辰');
  const extra = `<div class="result-actions">
    <button class="btn" data-fav="${res.id}" type="button">${ctx.save.fav.includes(res.id) ? '取消收藏' : '收藏'}</button>
    <button class="btn" type="button" data-share="${res.id}">存图</button>
    <button class="btn primary" id="resultAgain" type="button">下一包<small>免费</small></button>
  </div>
  <p class="muted" style="text-align:center;margin:8px 0 0">${tail}</p>${report}`;
  const back = window.MysticaCardBack ? window.MysticaCardBack.cardBack(c.rarity) : '';
  $('resultBody').innerHTML = `<div class="flip" id="flipWrap">
    <div class="flip-back r-${c.rarity}">${back}</div>
    <div class="flip-front">${cardMarkup(res.id, extra)}</div>
  </div>`;
  bindResultActions(res);

  if (!isLoreLoaded()) {
    const shownId = res.id;
    ensureLore().then(() => {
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
  $('tenShare').onclick = () => import('./share.js').then(m => m.saveTenImage(list)).catch(() => toast('存图失败'));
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


