/* 首页：卡池切换、卡池计数、单抽/十连状态、保底提示。
   全局星辰余额由 router.js:renderWallet 同步，进度概览与宝箱延后到 archive.js 渲染。 */
import { ctx } from './../ctx.js';
import { $, esc, fmt } from './../dom.js';
import { pityLine, bannerPricing, setMissing } from './../pull.js';
import { PACK_SET_MIN_CARDS } from './../progression.js';

const pool = ctx.pool;
const PACK_SETS = (pool.sets || []).filter(s => s.ids.length >= PACK_SET_MIN_CARDS);
const BANNER_KINDS = ['base', ...PACK_SETS.map(s => 'set:' + s.id)];

let lastHomeSig = '';
let lastSelectOwnedSig = '';

export function setHomeBanner(kind) {
  const next = BANNER_KINDS.includes(kind) ? kind : 'base';
  if (ctx.homeBanner === next) return next;
  ctx.homeBanner = next;
  renderHome();
  return next;
}

export function stepHomeBanner(delta) {
  const cur = BANNER_KINDS.indexOf(ctx.homeBanner || 'base');
  const idx = cur >= 0 ? cur : 0;
  const next = BANNER_KINDS[(idx + delta + BANNER_KINDS.length) % BANNER_KINDS.length];
  return setHomeBanner(next);
}

function syncBannerSelect(ownedCount, activeKind) {
  const sel = $('homeBannerSelect');
  if (!sel) return;
  const optSig = `${ctx.rev}|${ownedCount}`;
  if (optSig !== lastSelectOwnedSig || !sel.innerHTML) {
    lastSelectOwnedSig = optSig;
    const baseOpt = `<option value="base">基础卡池（全部 ${pool.size} 张）</option>`;
    const setOpts = PACK_SETS.map(s => {
      const total = s.ids.length;
      const miss = setMissing(s);
      const owned = total - miss;
      const tag = miss === 0 ? ' · 已齐' : (miss <= 2 ? ' · 保底缺卡' : '');
      return `<option value="set:${esc(s.id)}">${esc(s.name)}（${owned}/${total}${tag}）</option>`;
    }).join('');
    sel.innerHTML = baseOpt + setOpts;
  }
  if (sel.value !== activeKind) sel.value = activeKind;
}

export function renderHome() {
  const save = ctx.save;
  const activeKind = BANNER_KINDS.includes(ctx.homeBanner) ? ctx.homeBanner : 'base';
  ctx.homeBanner = activeKind;
  const ownedCount = Object.keys(save.cards).length;
  const sig = [
    ctx.rev, activeKind, save.stardust, ownedCount,
    save.pity?.sr, save.pity?.ssr, save.pity?.ur, save.pity?.urSeen ? 1 : 0,
  ].join('|');
  const poolCountEl = $('poolCount');
  if (sig === lastHomeSig && poolCountEl && poolCountEl.textContent) return;
  lastHomeSig = sig;

  const bp = bannerPricing(activeKind);
  syncBannerSelect(ownedCount, activeKind);

  const uniqueEl = $('uniqueCount');
  if (uniqueEl) uniqueEl.textContent = ownedCount;
  if (poolCountEl) poolCountEl.textContent = pool.size;

  const metaEl = $('homeBannerMeta');
  if (metaEl) {
    if (!bp.isSet) {
      metaEl.textContent = '基础全池 · 单抽免费不限次';
      if (metaEl.classList) metaEl.classList.remove('is-pity');
    } else {
      const total = bp.set.ids.length;
      const miss = setMissing(bp.set);
      const owned = total - miss;
      const isPity = miss > 0 && miss <= 2;
      if (metaEl.classList) metaEl.classList.toggle('is-pity', isPity);
      metaEl.textContent = miss === 0
        ? `${bp.name} · ${owned}/${total}（已集齐）`
        : (isPity
          ? `${bp.name} · ${owned}/${total} · 成套保底已触发（差 ${miss} 张）`
          : `${bp.name} · 已收 ${owned}/${total} · 差 ${miss} 张`);
    }
  }

  const pouch = $('pouch');
  if (pouch) {
    if (pouch.dataset) pouch.dataset.banner = bp.kind;
    if (typeof pouch.querySelector === 'function') {
      const lbl = pouch.querySelector('.pouch-label');
      if (lbl) lbl.textContent = bp.isSet ? bp.name.slice(0, 4) : '卡包';
    }
  }

  const drawOne = $('drawOne');
  if (drawOne) {
    const oneCost = bp.oneCost;
    const lackOne = Math.max(0, oneCost - save.stardust);
    const affordableOne = lackOne === 0;
    if (drawOne.classList) drawOne.classList.toggle('is-unaffordable', !affordableOne);
    if (affordableOne) {
      if (typeof drawOne.removeAttribute === 'function') {
        drawOne.removeAttribute('data-unaffordable');
        drawOne.removeAttribute('title');
      }
    } else if (typeof drawOne.setAttribute === 'function') {
      drawOne.setAttribute('data-unaffordable', 'true');
      drawOne.setAttribute('title', `星辰不足，需要 ${oneCost} 星辰，还差 ${lackOne} 星辰`);
    }
    const oneLabel = bp.isSet ? '单抽套包' : '撕开卡包';
    const oneSub = !bp.isSet
      ? '免费 · 不限次'
      : (affordableOne ? `${fmt(oneCost)} 星辰` : `${fmt(oneCost)} 星辰 · 缺 ${fmt(lackOne)}`);
    drawOne.innerHTML = `${oneLabel}<small>${esc(oneSub)}</small>`;
  }

  const drawTen = $('drawTen');
  if (drawTen) {
    const cost = bp.tenCost;
    const lack = Math.max(0, cost - save.stardust);
    const affordable = lack === 0;
    drawTen.classList.toggle('is-unaffordable', !affordable);
    if (affordable) {
      drawTen.removeAttribute('data-unaffordable');
      drawTen.removeAttribute('title');
    } else {
      drawTen.setAttribute('data-unaffordable', 'true');
      drawTen.setAttribute('title', `星辰不足，需要 ${cost} 星辰，还差 ${lack} 星辰`);
    }
    const costEl = $('drawTenCost');
    if (costEl) {
      costEl.textContent = affordable ? `${fmt(cost)} 星辰` : `${fmt(cost)} 星辰 · 缺 ${fmt(lack)}`;
    }
  }

  const homePity = $('homePityLine');
  if (homePity) homePity.innerHTML = pityLine();
}

