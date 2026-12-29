/* 集市：星辰钱包与多余重复卡回收、每日特惠货架（支持未收录刷新）、高阶星匣与保底共振、卡包筛选与成套保底提示。 */
import { ctx } from './../ctx.js';
import { $, esc, fmt, toast } from './../dom.js';
import { persist, grantCard, todayKey, questTrack, checkTrophies } from './../store.js';
import { sfx } from './../sfx.js';
import { drawAndShow, tenPull, showResult, setMissing, pityLine } from './../pull.js';
import { PACK_SET_MIN_CARDS } from './../progression.js';
import { openPackDetails } from './../pack-details.js';
import { openCard } from './../card.js';

const Econ = window.MysticaEconomy;
const Pool = window.MysticaPool;
const Face = window.MysticaFace;
const pool = ctx.pool;
const save = ctx.save;
const renderAll = () => ctx.renderAll();

let packFilter = 'all';
let salvageArmed = false;
let salvageTimer = 0;
let lastDataSig = '';
let lastFilterRendered = '';
let cachedMissingBySet = null;
let cachedAllTiles = [];
let cachedDupes = { copies: 0, dust: 0 };
const ALL_R_PLUS = pool.byTier.slice(1).flat();
const PACK_SETS = pool.sets.filter(s => s.ids.length >= PACK_SET_MIN_CARDS);

const SHELF_REROLL_COST = 80;
const VAULT_OFFERS = Object.freeze([
  { id: 'vault-sr', name: '未收录 SR+ 卡包', minTier: 2, maxTier: 4, cost: 320, tag: '必出未收录 SR 及以上' },
  { id: 'vault-ssr', name: '未收录 SSR 卡包', minTier: 3, maxTier: 3, cost: 900, tag: '必出未收录 SSR · 省 300' },
  { id: 'vault-ur', name: '未收录 UR 卡包', minTier: 4, maxTier: 4, cost: 2400, tag: '必出未收录 UR · 省 1,200' },
]);
const PITY_BOOSTS = Object.freeze([
  { id: 'boost-ssr', stat: 'ssr', name: 'SSR 保底充能', step: 10, cost: 200, desc: 'SSR 保底进度 +10 抽' },
  { id: 'boost-ur', stat: 'ur', name: 'UR 保底充能', step: 15, cost: 360, desc: 'UR 保底进度 +15 抽' },
]);

/* 各套卡包的专属典藏函套配色：深靛墨与矿物颜料基调，搭配印金细框与朱砂封印。 */
const PACK_THEMES = {
  ten: { bg: 'linear-gradient(165deg,#352d62,#2b2450 56%,#211b40)', shadow: '#2b245088', accent: '#2b2450' },
  'set-runes': { bg: 'linear-gradient(165deg,#3b506b,#2a3b52 56%,#212f42)', shadow: '#2a3b5288', accent: '#3b506b' },
  'set-hexagrams': { bg: 'linear-gradient(165deg,#2f5652,#21403d 56%,#193230)', shadow: '#21403d88', accent: '#2f5652' },
  'set-metals': { bg: 'linear-gradient(165deg,#7c5e25,#5e4519 56%,#4a3612)', shadow: '#5e451988', accent: '#7c5e25' },
  'set-tarot': { bg: 'linear-gradient(165deg,#3f3670,#2d2654 56%,#231d42)', shadow: '#2d265488', accent: '#3f3670' },
  'set-alchemy': { bg: 'linear-gradient(165deg,#7d422f,#5e2f20 56%,#4a2418)', shadow: '#5e2f2088', accent: '#7d422f' },
  'set-kabbalah': { bg: 'linear-gradient(165deg,#2e4978,#20355a 56%,#182947)', shadow: '#20355a88', accent: '#2e4978' },
  'set-goetia': { bg: 'linear-gradient(165deg,#6b2e46,#4f2033 56%,#3d1827)', shadow: '#4f203388', accent: '#6b2e46' },
  'set-egypt': { bg: 'linear-gradient(165deg,#2a5266,#1d3c4d 56%,#162f3d)', shadow: '#1d3c4d88', accent: '#2a5266' },
  'set-taoist': { bg: 'linear-gradient(165deg,#87352c,#66251f 56%,#521c17)', shadow: '#66251f88', accent: '#87352c' },
  'set-norse': { bg: 'linear-gradient(165deg,#2f535c,#213e45 56%,#193036)', shadow: '#213e4588', accent: '#2f535c' },
  'set-ogham': { bg: 'linear-gradient(165deg,#3c593a,#2b422a 56%,#213320)', shadow: '#2b422a88', accent: '#3c593a' },
  'set-mesopotamia': { bg: 'linear-gradient(165deg,#734d2e,#573920 56%,#452d19)', shadow: '#57392088', accent: '#734d2e' },
  'set-mesoamerica': { bg: 'linear-gradient(165deg,#245952,#19423d 56%,#12332f)', shadow: '#19423d88', accent: '#245952' },
  'set-eastasia': { bg: 'linear-gradient(165deg,#7d3c39,#5e2b29 56%,#4a211f)', shadow: '#5e2b2988', accent: '#7d3c39' },
  'set-slavic': { bg: 'linear-gradient(165deg,#43573d,#31422c 56%,#263322)', shadow: '#31422c88', accent: '#43573d' },
  'set-africa': { bg: 'linear-gradient(165deg,#785024,#593b18 56%,#472f13)', shadow: '#593b1888', accent: '#785024' },
  'set-celtic': { bg: 'linear-gradient(165deg,#2d5946,#1f4233 56%,#173327)', shadow: '#1f423388', accent: '#2d5946' },
  'set-polynesia': { bg: 'linear-gradient(165deg,#27536b,#1c3e52 56%,#153040)', shadow: '#1c3e5288', accent: '#27536b' },
  'set-inuit': { bg: 'linear-gradient(165deg,#3f5669,#2e4152 56%,#243340)', shadow: '#2e415288', accent: '#3f5669' },
  'set-mantra': { bg: 'linear-gradient(165deg,#6e3c60,#522b47 56%,#402037)', shadow: '#522b4788', accent: '#6e3c60' },
};

function packTheme(id) {
  if (PACK_THEMES[id]) return PACK_THEMES[id];
  const h = (Face && Face.hash ? Face.hash(id) : 0) % 360;
  return {
    bg: `linear-gradient(165deg,hsl(${h} 34% 40%),hsl(${h} 38% 28%) 55%,hsl(${(h + 10) % 360} 34% 44%))`,
    shadow: `hsla(${h},38%,28%,.8)`,
    accent: `hsl(${h} 34% 40%)`,
  };
}

const emblemCache = new Map();
function setEmblem(set) {
  if (emblemCache.has(set.id)) return emblemCache.get(set.id);
  const cards = set.ids.map(id => pool.card(id)).filter(Boolean);
  cards.sort((a, b) => pool.tierIndex(b.id) - pool.tierIndex(a.id));
  const isSafeTextGlyph = g => {
    if (!g || (Face && Face.isSvgGlyph && Face.isSvgGlyph(g))) return false;
    const cp = String(g).codePointAt(0) || 0;
    /* 埃及圣书体区段（U+13000..U+1345F）在部分环境易退回缺字方框，改用体系王名圈符印 SVG */
    return !(cp >= 0x13000 && cp <= 0x1345f);
  };
  const textCard = cards.find(c => isSafeTextGlyph(c.glyph));
  let html = '✧';
  if (textCard) {
    html = `<span class="tile-glyph">${esc(textCard.glyph)}</span>`;
  } else if (cards[0] && Face && Face.sealSvg) {
    const raw = Face.sealSvg(cards[0], { size: 36 });
    /* 小尺寸函套内适当加粗线条与不透明度，让各体系程序符印清晰可辨 */
    html = raw
      .replace('<svg ', '<svg class="tile-svg" ')
      .replace(/stroke-width="([\d.]+)"/g, (_, w) => `stroke-width="${Math.max(3.6, Number(w) * 3).toFixed(1)}"`)
      .replace(/opacity="(\.?\d*\.?\d+)"/g, (_, o) => `opacity="${Math.min(1, Math.max(0.75, Number(o) + 0.25)).toFixed(2)}"`);
  }
  emblemCache.set(set.id, html);
  return html;
}

/* 统计多余重复卡（每张保留 1 张以维持图鉴收录与成套状态，仅统计超出 1 张的部分）。 */
function duplicateStats() {
  let copies = 0;
  let dust = 0;
  const entries = Object.entries(save.cards || {});
  for (const [id, rawCount] of entries) {
    const count = Math.floor(Number(rawCount) || 0);
    if (count > 1 && pool.cards.has(id)) {
      const extra = count - 1;
      copies += extra;
      dust += extra * Econ.stardustFor(pool.tierIndex(id));
    }
  }
  return { copies, dust };
}

function resetSalvageArm() {
  salvageArmed = false;
  clearTimeout(salvageTimer);
  salvageTimer = 0;
}

function salvageDuplicates() {
  const { copies, dust } = duplicateStats();
  if (copies <= 0 || dust <= 0) {
    resetSalvageArm();
    toast('暂无可回收的多余重复卡（每种符号保留首张）');
    return;
  }
  for (const [id, rawCount] of Object.entries(save.cards || {})) {
    const count = Math.floor(Number(rawCount) || 0);
    if (count > 1 && pool.cards.has(id)) {
      save.cards[id] = 1;
    }
  }
  save.stardust += dust;
  resetSalvageArm();
  questTrack('exchange');
  checkTrophies();
  sfx.coin();
  persist();
  renderAll();
  toast(`已回收 ${copies} 张多余重复卡 · +${fmt(dust)} 星辰`);
}

function ensureMarketBar() {
  let bar = $('marketWallet');
  if (bar) return bar;
  const note = $('shelfNote');
  if (!note || !note.parentNode) return null;
  bar = document.createElement('div');
  bar.id = 'marketWallet';
  bar.className = 'market-wallet';
  bar.setAttribute('aria-live', 'polite');
  note.parentNode.insertBefore(bar, note);
  return bar;
}

function salvageBtnLabel(dupes) {
  if (dupes.copies <= 0) return '暂无多余重复卡';
  return salvageArmed
    ? `再点一次确认回收（+${fmt(dupes.dust)} 星辰）`
    : `回收 ${dupes.copies} 张重复卡（+${fmt(dupes.dust)} 星辰）`;
}

function syncSalvageButton() {
  const salvageBtn = $('salvageDupes');
  if (!salvageBtn) return;
  const dupes = cachedDupes;
  if (dupes.copies <= 0 && salvageArmed) resetSalvageArm();
  salvageBtn.textContent = salvageBtnLabel(dupes);
  salvageBtn.disabled = dupes.copies <= 0;
  if (salvageBtn.classList) salvageBtn.classList.toggle('primary', dupes.copies > 0 && salvageArmed);
}

function renderMarketBar(packSets, missingBySet) {
  const bar = ensureMarketBar();
  if (!bar) return;
  const map = missingBySet || cachedMissingBySet;
  const getMiss = s => (map && map.has(s.id) ? map.get(s.id) : setMissing(s));
  const allSets = Array.isArray(pool.sets) ? pool.sets : packSets;
  let doneSets = 0;
  for (let i = 0; i < allSets.length; i++) {
    if (getMiss(allSets[i]) === 0) doneSets++;
  }
  let pitySets = 0;
  for (let i = 0; i < packSets.length; i++) {
    const m = getMiss(packSets[i]);
    if (m > 0 && m <= 2) pitySets++;
  }
  const dust = save.stardust;
  const freeBadge = save.shelf.free ? '今日免费已领' : '今日免费可领';
  const dupes = cachedDupes;
  if (dupes.copies <= 0 && salvageArmed) resetSalvageArm();

  const salvageBtnText = salvageBtnLabel(dupes);

  bar.innerHTML = `
    <div class="market-wallet-top">
      <div class="market-wallet-bal">
        <span class="market-wallet-label">当前星辰</span>
        <b id="marketStardust" class="market-wallet-val">${esc(fmt(dust))}</b>
      </div>
      <div class="market-wallet-meta">
        <span class="${save.shelf.free ? 'is-muted' : 'is-accent'}">${esc(freeBadge)}</span>
        <span class="meta-dot" aria-hidden="true">·</span>
        <span>成套 ${doneSets}/${allSets.length}</span>
        ${pitySets > 0 ? `<span class="meta-dot" aria-hidden="true">·</span><span class="is-accent">保底缺卡 ${pitySets} 套</span>` : ''}
      </div>
    </div>
    <div class="market-salvage">
      <div class="market-salvage-desc">
        <b>重复卡兑换</b> · 保留每张首卡，多余副本按稀有度换星辰（N 1 / R 2 / SR 5 / SSR 20 / UR 100）
      </div>
      <button class="btn market-salvage-btn${dupes.copies > 0 && salvageArmed ? ' primary' : ''}" id="salvageDupes" type="button" ${dupes.copies > 0 ? '' : 'disabled'}>${esc(salvageBtnText)}</button>
    </div>`;

  const salvageBtn = $('salvageDupes');
  if (salvageBtn) {
    salvageBtn.onclick = () => {
      if (cachedDupes.copies <= 0) return;
      if (!salvageArmed) {
        salvageArmed = true;
        clearTimeout(salvageTimer);
        salvageTimer = setTimeout(() => {
          salvageArmed = false;
          syncSalvageButton();
        }, 4000);
        syncSalvageButton();
        toast('再点一次即可确认回收多余重复卡');
        return;
      }
      salvageDuplicates();
    };
  }
}

function currentShelfReroll() {
  const today = todayKey();
  if (save.shelfRerollDate !== today) return 0;
  const n = Math.floor(Number(save.shelfReroll) || 0);
  return n > 0 ? n : 0;
}

function unownedInRange(minTier, maxTier) {
  const out = [];
  for (let t = minTier; t <= maxTier; t++) {
    const list = pool.byTier[t] || [];
    for (const id of list) {
      if (!save.cards[id]) out.push(id);
    }
  }
  return out;
}

function shelfCards(reroll = 0) {
  // 每日初始货架按日期稳定生成；手动刷新（reroll > 0）时优先从未收录 R+ 卡中抽取
  const key = reroll > 0 ? `${todayKey()}#${reroll}` : todayKey();
  let seed = 0;
  for (const ch of key) seed = Math.imul(seed ^ ch.charCodeAt(0), 131) >>> 0;
  const rnd = Pool.rngFrom(seed || 1);
  const allRPlus = ALL_R_PLUS;
  const primary = reroll > 0 ? allRPlus.filter(id => !save.cards[id]) : allRPlus;
  const picked = [];
  const takeFrom = list => {
    let guard = list.length * 4 + 12;
    while (picked.length < 3 && picked.length < list.length && guard-- > 0) {
      const id = list[Math.floor(rnd() * list.length)];
      if (!picked.includes(id)) picked.push(id);
    }
  };
  takeFrom(primary);
  if (picked.length < 3) takeFrom(allRPlus);
  return picked;
}

function ensureLateGameVault() {
  let box = $('lateGameVault');
  if (box) return box;
  const shelf = $('shelf');
  if (!shelf || !shelf.parentNode) return null;
  box = document.createElement('div');
  box.id = 'lateGameVault';
  box.className = 'vault-section';
  shelf.parentNode.insertBefore(box, shelf.nextSibling);
  return box;
}

function renderLateGameVault() {
  const box = ensureLateGameVault();
  if (!box) return;
  const dust = save.stardust;
  const pity = save.pity || Econ.newPity();
  const ssrMax = Econ.PITY.ssr;
  const urMax = Econ.urLimit(pity);
  const leftSsr = Math.max(0, ssrMax - (Number(pity.ssr) || 0));
  const leftUr = Math.max(0, urMax - (Number(pity.ur) || 0));

  const vaultCardsHtml = VAULT_OFFERS.map(v => {
    const missing = unownedInRange(v.minTier, v.maxTier);
    const done = missing.length === 0;
    const lack = Math.max(0, v.cost - dust);
    const disabled = done || lack > 0;
    const sub = done ? '该档已全收录' : `未收录剩余 ${missing.length} 张`;
    const btnText = done ? '已全收录' : (lack > 0 ? `${fmt(v.cost)} 星辰（缺 ${fmt(lack)}）` : `开启 · ${fmt(v.cost)} 星辰`);
    return `<div class="shop-row vault-card${!disabled ? ' is-ready' : ''}">
      <div class="vault-card-head">
        <b>${esc(v.name)}</b>
        <span class="vault-card-left">${done ? '完结' : `剩 ${missing.length}`}</span>
      </div>
      <p class="vault-card-tag">${esc(v.tag)}</p>
      <p class="vault-card-sub">${esc(sub)}</p>
      <button class="btn vault-btn${!disabled ? ' primary' : ''}" type="button" data-vault="${esc(v.id)}" ${disabled ? 'disabled' : ''}>${esc(btnText)}</button>
    </div>`;
  }).join('');

  const boostCardsHtml = PITY_BOOSTS.map(b => {
    const isUr = b.stat === 'ur';
    const left = isUr ? leftUr : leftSsr;
    const cap = isUr ? urMax : ssrMax;
    const cur = Math.max(0, cap - left);
    const alreadyReady = left <= 1;
    const lack = Math.max(0, b.cost - dust);
    const disabled = alreadyReady || lack > 0;
    const pct = cap > 0 ? Math.min(100, Math.round((cur / cap) * 100)) : 0;
    const statusText = alreadyReady ? '下一抽必出保底' : `当前 ${cur}/${cap}（差 ${left} 抽）`;
    const btnText = alreadyReady ? '下抽已保底' : (lack > 0 ? `${fmt(b.cost)} 星辰（缺 ${fmt(lack)}）` : `充能 · ${fmt(b.cost)} 星辰`);
    return `<div class="shop-row boost-card${!disabled ? ' is-ready-indigo' : ''}">
      <div class="vault-card-head">
        <b>${esc(b.name)}</b>
        <span class="boost-card-status">${esc(statusText)}</span>
      </div>
      <div class="boost-bar" role="progressbar" aria-label="${esc(b.name)}进度" aria-valuenow="${cur}" aria-valuemin="0" aria-valuemax="${cap}"><i style="width:${pct}%"></i></div>
      <p class="vault-card-sub">${esc(b.desc)} · 最高直达下抽必出</p>
      <button class="btn vault-btn${!disabled ? ' primary' : ''}" type="button" data-boost="${esc(b.id)}" ${disabled ? 'disabled' : ''}>${esc(btnText)}</button>
    </div>`;
  }).join('');

  box.innerHTML = `
    <p class="sec-title vault-title">高阶卡包与保底充能</p>
    <p class="muted market-note vault-note">中后期星辰用途：开启必出未收录卡的高阶卡包，或为保底充能以减少保底所需抽数。</p>
    <div class="vault-grid">${vaultCardsHtml}</div>
    <div class="boost-grid">${boostCardsHtml}</div>`;

  const buyVaultOffer = offerId => {
    const offer = VAULT_OFFERS.find(v => v.id === offerId);
    if (!offer) return false;
    const missing = unownedInRange(offer.minTier, offer.maxTier);
    if (!missing.length) { toast('该档位符号已全部收录'); return false; }
    if (save.stardust < offer.cost) { toast(`星辰不足，还差 ${fmt(offer.cost - save.stardust)} 星辰`); return false; }
    const pickedId = missing[Math.floor(Math.random() * missing.length)];
    save.stardust -= offer.cost;
    questTrack('exchange');
    const granted = grantCard(pickedId);
    sfx.complete();
    const leftCount = Math.max(0, missing.length - 1);
    const nextLack = Math.max(0, offer.cost - save.stardust);
    const repeatDisabled = leftCount <= 0 || nextLack > 0;
    const repeatSub = leftCount <= 0
      ? '该档已全收录'
      : (nextLack > 0 ? `缺 ${fmt(nextLack)} 星辰` : `${fmt(offer.cost)} 星辰`);
    showResult(
      {
        id: pickedId,
        isNew: granted ? Boolean(granted.isNew) : true,
        dust: granted ? Number(granted.dust) || 0 : 0,
        tier: pool.tierIndex(pickedId),
        vaultName: offer.name,
      },
      {
        kind: 'vault:' + offer.id,
        cost: offer.cost,
        repeatLabel: '再开一匣',
        repeatSub,
        repeatDisabled,
        onRepeat: () => buyVaultOffer(offer.id),
      },
    );
    return true;
  };

  box.querySelectorAll('[data-vault]').forEach(btn => {
    btn.onclick = () => buyVaultOffer(btn.dataset.vault);
  });

  box.querySelectorAll('[data-boost]').forEach(btn => {
    btn.onclick = () => {
      const boost = PITY_BOOSTS.find(b => b.id === btn.dataset.boost);
      if (!boost) return;
      if (!save.pity) save.pity = Econ.newPity();
      const cap = boost.stat === 'ur' ? Econ.urLimit(save.pity) : Econ.PITY.ssr;
      const cur = Number(save.pity[boost.stat]) || 0;
      const maxTarget = Math.max(0, cap - 1);
      if (cur >= maxTarget) { toast('下一抽已触发该档保底'); return; }
      if (save.stardust < boost.cost) { toast(`星辰不足，还差 ${fmt(boost.cost - save.stardust)} 星辰`); return; }
      const next = Math.min(maxTarget, cur + boost.step);
      const delta = next - cur;
      save.stardust -= boost.cost;
      save.pity[boost.stat] = next;
      questTrack('exchange');
      sfx.buy();
      persist();
      renderAll();
      const leftAfter = Math.max(1, cap - next);
      toast(`${boost.name} · 保底推进 +${delta} 抽（还剩 ${leftAfter} 抽）`);
    };
  });
}

function ensurePackFilters() {
  let bar = $('shopFilters');
  if (bar) return bar;
  const shop = $('shop');
  if (!shop || !shop.parentNode) return null;
  bar = document.createElement('div');
  bar.id = 'shopFilters';
  bar.className = 'shop-filters';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', '卡包筛选');
  shop.parentNode.insertBefore(bar, shop);
  return bar;
}

function syncPackFilterButtons() {
  const bar = $('shopFilters');
  if (!bar || typeof bar.querySelectorAll !== 'function') return;
  bar.querySelectorAll('[data-pack-filter]').forEach(b => {
    const on = (b.dataset.packFilter || 'all') === packFilter;
    if (b.classList) b.classList.toggle('is-on', on);
    if (typeof b.setAttribute === 'function') b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

function renderShopGrid() {
  const shopEl = $('shop');
  if (!shopEl) return;
  lastFilterRendered = packFilter;
  const visibleTiles = cachedAllTiles.filter(t => {
    if (packFilter === 'pity') return t.pity;
    if (packFilter === 'incomplete') return !t.done;
    if (packFilter === 'affordable') return save.stardust >= (Number(t.cost) || 0);
    return true;
  });

  if (!visibleTiles.length) {
    shopEl.innerHTML = `<div class="empty shop-empty">当前筛选下暂无卡包，可切换回「全部卡包」查看</div>`;
    return;
  }

  shopEl.innerHTML = visibleTiles.map(t => {
    const cost = Number(t.cost) || 0;
    const lack = Math.max(0, cost - save.stardust);
    const disabled = lack > 0;
    const btnTip = disabled ? ` title="${esc(`星辰不足，需要 ${cost} 星辰，还差 ${lack} 星辰`)}"` : '';
    const btnLabel = disabled
      ? `${cost} 星辰<small class="tile-lack">缺 ${lack}</small>`
      : `${cost} 星辰`;
    const barHtml = t.pct === null
      ? ''
      : `<div class="tile-bar" aria-hidden="true"><i style="width:${t.pct}%"></i></div>`;

    return `<div class="pack-tile${t.pity ? ' is-pity' : ''}" title="${esc(t.tip)}" style="--pack-accent:${t.theme.accent}">
      <div class="tile-mark" aria-hidden="true" style="--pack-bg:${t.theme.bg};--pack-shadow:${t.theme.shadow}">${t.emblem}</div>
      <p class="tile-name">${esc(t.name)}</p>
      <p class="tile-sub">${t.subHtml}</p>
      ${barHtml}
      <p class="tile-meta">${t.metaHtml}</p>
      <button class="btn tile-btn${!disabled && (t.featured || t.pity) ? ' primary' : ''}" data-buy="${esc(t.key)}" type="button"${btnTip}${disabled ? ' disabled aria-disabled="true"' : ''}>${btnLabel}</button>
      <button class="tile-detail-btn" data-pack-details="${esc(t.key)}" type="button" aria-label="查看${esc(t.name)}概率与卡池">详情</button>
    </div>`;
  }).join('');

  shopEl.querySelectorAll('[data-buy]').forEach(b => {
    b.onclick = () => {
      const key = b.dataset.buy;
      let ok = false;
      if (key === 'ten') ok = tenPull(Econ.TEN_PULL_COST);
      else {
        const s = pool.set(key.slice(4));
        ok = drawAndShow(key, s ? Econ.setPackCost(s.ids.length) : Econ.setPackCost(1));
      }
      if (ok) renderAll();
    };
  });

  shopEl.querySelectorAll('[data-pack-details]').forEach(b => {
    b.onclick = () => openPackDetails(b.dataset.packDetails);
  });
}

function renderPackFilters(counts) {
  const bar = ensurePackFilters();
  if (!bar) return;
  const opts = [
    { key: 'all', label: `全部卡包 (${counts.all})` },
    { key: 'pity', label: `保底缺卡 (${counts.pity})` },
    { key: 'incomplete', label: `未集齐 (${counts.incomplete})` },
    { key: 'affordable', label: `可购买 (${counts.affordable})` },
  ];
  bar.innerHTML = opts.map(o => {
    const on = packFilter === o.key;
    return `<button class="tab shop-filter-tab${on ? ' is-on' : ''}" type="button" data-pack-filter="${o.key}" aria-pressed="${on ? 'true' : 'false'}">${esc(o.label)}</button>`;
  }).join('');
  bar.querySelectorAll('[data-pack-filter]').forEach(b => {
    b.onclick = () => {
      const nextFilter = b.dataset.packFilter || 'all';
      if (nextFilter === packFilter) return;
      packFilter = nextFilter;
      syncPackFilterButtons();
      renderShopGrid();
    };
  });
}

export function renderMarket() {
  const today = todayKey();
  if (save.shelf.date !== today) {
    save.shelf = { date: today, free: false };
    save.shelfRerollDate = today;
    save.shelfReroll = 0;
    persist();
  }
  const reroll = currentShelfReroll();
  const pity = save.pity || {};
  const dataSig = `${ctx.rev}|${today}|${save.stardust}|${save.shelf.free ? 1 : 0}|${reroll}|${Object.keys(save.cards || {}).length}|${pity.sr}|${pity.ssr}|${pity.ur}`;
  const shopCheck = $('shop');
  if (dataSig === lastDataSig && cachedMissingBySet && shopCheck && shopCheck.childElementCount) {
    if (packFilter !== lastFilterRendered) {
      syncPackFilterButtons();
      renderShopGrid();
    }
    syncSalvageButton();
    return;
  }
  lastDataSig = dataSig;

  const packSets = PACK_SETS;
  const missingBySet = new Map();
  for (let i = 0; i < pool.sets.length; i++) {
    const s = pool.sets[i];
    missingBySet.set(s.id, setMissing(s));
  }
  cachedMissingBySet = missingBySet;
  cachedDupes = duplicateStats();
  renderMarketBar(packSets, missingBySet);

  const ids = shelfCards(reroll);
  const unownedRPlus = unownedInRange(1, 4).length;
  const note = $('shelfNote');
  if (note) {
    const canReroll = unownedRPlus > 0 && save.stardust >= SHELF_REROLL_COST;
    const rerollLabel = unownedRPlus <= 0
      ? 'R+ 已全收录'
      : (save.stardust < SHELF_REROLL_COST
        ? `换一批 · ${SHELF_REROLL_COST} 星辰（不足）`
        : `换一批 · ${SHELF_REROLL_COST} 星辰`);
    note.innerHTML = `<span class="shelf-note-row">
      <span>每日零点更换 · 货架价为图鉴定向兑换的 1/3 · 第一张免费领取（${save.shelf.free ? '今日已领' : '今日未领'}）${reroll > 0 ? ` · 已刷新 ${reroll} 次` : ''}</span>
      <button class="btn shelf-refresh-btn" id="refreshShelf" type="button" ${canReroll ? '' : 'disabled'}>${esc(rerollLabel)}</button>
    </span>`;
    const refreshBtn = $('refreshShelf');
    if (refreshBtn) {
      refreshBtn.onclick = () => {
        if (unownedInRange(1, 4).length <= 0) { toast('R 及以上符号已全部收录'); return; }
        if (save.stardust < SHELF_REROLL_COST) { toast(`星辰不足，还差 ${SHELF_REROLL_COST - save.stardust} 星辰`); return; }
        save.stardust -= SHELF_REROLL_COST;
        save.shelfRerollDate = todayKey();
        save.shelfReroll = currentShelfReroll() + 1;
        questTrack('exchange');
        sfx.buy();
        persist();
        renderAll();
        toast(`已刷新今日货架（优先未收录 · -${SHELF_REROLL_COST} 星辰）`);
      };
    }
  }

  const shelfEl = $('shelf');
  if (shelfEl) {
    shelfEl.innerHTML = ids.map((id, i) => {
      const c = pool.card(id);
      const basePrice = Econ.cardPrice(pool.tierIndex(id));
      const directPrice = basePrice * 3;
      const price = i === 0 ? 0 : basePrice;
      const owned = !!save.cards[id];
      const freeUsed = i === 0 && save.shelf.free;
      const lack = Math.max(0, price - save.stardust);
      const disabled = owned || freeUsed || lack > 0;
      const set = pool.set(c.set);
      const setMiss = set ? (missingBySet.get(set.id) ?? setMissing(set)) : 0;
      const setTotal = set ? set.ids.length : 0;
      const setOwned = setTotal - setMiss;
      const setHint = !owned && set
        ? (setMiss === 1
          ? `收录即集齐「${set.name}」`
          : `推进「${set.name}」${setOwned}/${setTotal}`)
        : (owned ? '图鉴已收录' : c.system);
      const valueTag = i === 0
        ? `今日免费 · 省 ${basePrice} 星辰`
        : `货架特惠 · 定向价 ${directPrice}（省 ${directPrice - price}）`;
      const label = owned
        ? '已收录'
        : (freeUsed
          ? '今日已领'
          : (lack > 0 ? `星辰不足（缺 ${lack}）` : (price ? `兑换 · ${price} 星辰` : '免费领取')));
      const tip = lack > 0 && !owned && !freeUsed ? ` title="${esc(`需要 ${price} 星辰，还差 ${lack} 星辰`)}"` : '';

      return `<div class="shop-row shelf-card${!disabled && i === 0 ? ' is-featured' : ''}">
        <div class="shelf-card-head">
          <b title="${esc(c.name_cn)}">${esc(c.name_cn)}</b>
          <span class="tier-badge">${esc(c.rarity)}</span>
        </div>
        <button class="shelf-card-preview" type="button" data-shelf-preview="${esc(id)}" aria-label="预览「${esc(c.name_cn)}」卡面与介绍">
          <div class="shelf-card-body">
            ${Face.face(c, { size: 64 })}
            <span class="muted shelf-card-sys">${esc(c.system)}</span>
          </div>
          <span class="shelf-preview-hint">点击预览</span>
        </button>
        <p class="shelf-card-tag${!owned && setMiss === 1 ? ' is-accent' : ''}">${esc(valueTag)}</p>
        <p class="shelf-card-hint">${esc(setHint)}</p>
        <button class="btn${!disabled ? ' primary' : ''}" type="button" data-shelf="${esc(id)}"${tip}${disabled ? ' disabled' : ''}>${esc(label)}</button>
      </div>`;
    }).join('');

    shelfEl.querySelectorAll('[data-shelf-preview]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.shelfPreview;
        if (id) openCard(id, { list: ids });
      };
    });

    shelfEl.querySelectorAll('[data-shelf]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.shelf;
        const i = ids.indexOf(id);
        const price = i === 0 ? 0 : Econ.cardPrice(pool.tierIndex(id));
        if (i === 0 && save.shelf.free) { toast('今日免费符号已领取，明日 0 点刷新'); return; }
        if (save.cards[id]) { toast('该符号已收录，无需重复兑换'); return; }
        if (save.stardust < price) { toast(`星辰不足，还差 ${price - save.stardust} 星辰`); return; }
        save.stardust -= price;
        if (i === 0) save.shelf.free = true;
        else questTrack('exchange');
        grantCard(id);
        sfx.buy();
        toast(i === 0
          ? `免费领取「${pool.card(id).name_cn}」`
          : `兑换成功：「${pool.card(id).name_cn}」（-${price} 星辰）`);
      };
    });
  }

  renderLateGameVault();

  const sortedPackSets = packSets
    .map((s, idx) => {
      const total = s.ids.length;
      const miss = missingBySet.get(s.id) ?? setMissing(s);
      const owned = total - miss;
      const pity = miss > 0 && miss <= 2;
      const done = miss === 0;
      const pct = total > 0 ? Math.round((owned / total) * 100) : 0;
      return { s, idx, total, miss, owned, pity, done, pct };
    })
    .sort((a, b) => {
      const rank = e => (e.pity ? 0 : (!e.done ? 1 : 2));
      const ra = rank(a), rb = rank(b);
      if (ra !== rb) return ra - rb;
      if (!a.done && !b.done) {
        if (b.pct !== a.pct) return b.pct - a.pct;
        if (a.miss !== b.miss) return a.miss - b.miss;
      }
      return a.idx - b.idx;
    });

  const allTiles = [
    {
      key: 'ten',
      theme: packTheme('ten'),
      emblem: '<span class="tile-star">✦</span>',
      name: '十连',
      subHtml: '10 抽 · 第 10 抽保 SR+',
      metaHtml: '<span class="is-gold-bold">均价 10 星辰/抽</span>',
      tip: '十连 · 一次抽 10 张，第 10 抽保底 SR 及以上',
      cost: Econ.TEN_PULL_COST,
      pct: null,
      pity: false,
      done: false,
      featured: true,
    },
    ...sortedPackSets.map(({ s, total, miss, owned, pity, done, pct }) => {
      const rewardDust = Number(s.reward && s.reward.stardust) || 0;
      const subHtml = done
        ? `<span class="tnum">${owned}/${total}</span> · <span class="is-gold-bold">已齐</span>`
        : (pity
          ? `<span class="tnum">${owned}/${total}</span> <span class="pity-pill">保底缺卡</span>`
          : `<span class="tnum">${owned}/${total}</span> · 差 ${miss} 张`);
      const metaHtml = done
        ? '<span class="is-faint">套系已收录齐</span>'
        : `<span class="is-gold">成套 +${rewardDust} 星辰</span>`;
      const tip = done
        ? `${s.name} · 已收 ${owned}/${total}（已齐）`
        : (pity
          ? `${s.name} · 已收 ${owned}/${total}（仅差 ${miss} 张 · 触发成套保底 · 成套奖 +${rewardDust} 星辰）`
          : `${s.name} · 已收 ${owned}/${total}（差 ${miss} 张 · 成套奖 +${rewardDust} 星辰）`);
      return {
        key: 'set:' + s.id,
        theme: packTheme(s.id),
        emblem: setEmblem(s),
        name: s.name,
        subHtml,
        metaHtml,
        tip,
        cost: Econ.setPackCost(total),
        pct,
        pity,
        done,
        featured: false,
      };
    }),
  ];

  cachedAllTiles = allTiles;
  const counts = {
    all: allTiles.length,
    pity: allTiles.filter(t => t.pity).length,
    incomplete: allTiles.filter(t => !t.done).length,
    affordable: allTiles.filter(t => save.stardust >= (Number(t.cost) || 0)).length,
  };
  renderPackFilters(counts);
  renderShopGrid();

  const pl = $('pityLine');
  if (pl) {
    pl.innerHTML = `${pityLine()}<br><span class="pity-sub">成套卡包仅差 1–2 张时必出未收录卡 · 多余重复卡可在上方一键换星辰</span>`;
  }
}
