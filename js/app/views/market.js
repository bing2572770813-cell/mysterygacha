/* 集市：星辰钱包与多余重复卡回收、每日特惠货架（支持未收录刷新）、高阶星匣与保底共振、卡包筛选与成套保底提示。 */
import { ctx } from './../ctx.js';
import { $, esc, fmt, toast } from './../dom.js';
import { FEATURES } from './../features.js';
import { persist, grantCard, todayKey, questTrack, checkTrophies } from './../store.js';
import { sfx } from './../sfx.js';
import { drawAndShow, tenPull, setMissing, pityLine } from './../pull.js';

const Econ = window.MysticaEconomy;
const Pool = window.MysticaPool;
const Face = window.MysticaFace;
const pool = ctx.pool;
const save = ctx.save;
const renderAll = () => ctx.renderAll();

let packFilter = 'all';
let salvageArmed = false;
let salvageTimer = 0;

const SHELF_REROLL_COST = 80;
const VAULT_OFFERS = Object.freeze([
  { id: 'vault-sr', name: '未收录 SR+ 星匣', minTier: 2, maxTier: 4, cost: 320, tag: '必出未收录 SR 及以上' },
  { id: 'vault-ssr', name: '未收录 SSR 星匣', minTier: 3, maxTier: 3, cost: 900, tag: '必出未收录 SSR · 省 300' },
  { id: 'vault-ur', name: '未收录 UR 星匣', minTier: 4, maxTier: 4, cost: 2400, tag: '必出未收录 UR · 省 1,200' },
]);
const PITY_BOOSTS = Object.freeze([
  { id: 'boost-ssr', stat: 'ssr', name: 'SSR 保底共振', step: 10, cost: 200, desc: 'SSR 保底进度 +10 抽' },
  { id: 'boost-ur', stat: 'ur', name: 'UR 至臻共振', step: 15, cost: 360, desc: 'UR 保底进度 +15 抽' },
]);

const GLYPH_FONT = '"Mystica Egypt","Mystica Runic","Mystica Sym2","Mystica Sym1","Mystica Hebrew","Mystica Deva",var(--serif)';

/* 各套卡包的专属箔面配色：压暗饱和度以贴合方格纸与印金基调，同时保证浅金符印高对比可读。 */
const PACK_THEMES = {
  ten: { bg: 'linear-gradient(165deg,#7460d8,#4d3aa8 55%,#7c5ac8)', shadow: '#4d3aa8cc', accent: '#6b4ec8' },
  rare: { bg: 'linear-gradient(165deg,#4b79cf,#2c529c 55%,#5b7dd4)', shadow: '#2c529ccc', accent: '#3f73c9' },
  unowned: { bg: 'linear-gradient(165deg,#2f7887,#1c505e 55%,#3b8a99)', shadow: '#1c505ecc', accent: '#2f7887' },
  'set-runes': { bg: 'linear-gradient(165deg,#4a6484,#334a66 55%,#536f91)', shadow: '#334a66cc', accent: '#4a6484' },
  'set-hexagrams': { bg: 'linear-gradient(165deg,#3d6b66,#274d49 55%,#477a74)', shadow: '#274d49cc', accent: '#3d6b66' },
  'set-metals': { bg: 'linear-gradient(165deg,#9c7830,#75561b 55%,#ab8438)', shadow: '#75561bcc', accent: '#9c7830' },
  'set-tarot': { bg: 'linear-gradient(165deg,#56499e,#3b3078 55%,#6556b0)', shadow: '#3b3078cc', accent: '#56499e' },
  'set-alchemy': { bg: 'linear-gradient(165deg,#99533b,#733925 55%,#a85e44)', shadow: '#733925cc', accent: '#99533b' },
  'set-kabbalah': { bg: 'linear-gradient(165deg,#3b5a94,#263f6e 55%,#4669a8)', shadow: '#263f6ecc', accent: '#3b5a94' },
  'set-goetia': { bg: 'linear-gradient(165deg,#7d3955,#59233a 55%,#8f4463)', shadow: '#59233acc', accent: '#7d3955' },
  'set-egypt': { bg: 'linear-gradient(165deg,#36647d,#23475c 55%,#427691)', shadow: '#23475ccc', accent: '#36647d' },
  'set-taoist': { bg: 'linear-gradient(165deg,#9e423b,#752b25 55%,#ad4d45)', shadow: '#752b25cc', accent: '#9e423b' },
  'set-norse': { bg: 'linear-gradient(165deg,#3c6670,#264952 55%,#487680)', shadow: '#264952cc', accent: '#3c6670' },
  'set-ogham': { bg: 'linear-gradient(165deg,#4b6e49,#324f31 55%,#577d55)', shadow: '#324f31cc', accent: '#4b6e49' },
  'set-mesopotamia': { bg: 'linear-gradient(165deg,#8f613b,#6b4525 55%,#9e6d44)', shadow: '#6b4525cc', accent: '#8f613b' },
  'set-mesoamerica': { bg: 'linear-gradient(165deg,#2f7068,#1e524b 55%,#398279)', shadow: '#1e524bcc', accent: '#2f7068' },
  'set-eastasia': { bg: 'linear-gradient(165deg,#964b47,#6e312e 55%,#a65753)', shadow: '#6e312ecc', accent: '#964b47' },
  'set-slavic': { bg: 'linear-gradient(165deg,#546b4c,#394d33 55%,#617a58)', shadow: '#394d33cc', accent: '#546b4c' },
  'set-africa': { bg: 'linear-gradient(165deg,#96642e,#6e461b 55%,#a67137)', shadow: '#6e461bcc', accent: '#96642e' },
  'set-celtic': { bg: 'linear-gradient(165deg,#396e57,#254f3d 55%,#447d64)', shadow: '#254f3dcc', accent: '#396e57' },
  'set-polynesia': { bg: 'linear-gradient(165deg,#326785,#204a63 55%,#3d7796)', shadow: '#204a63cc', accent: '#326785' },
  'set-inuit': { bg: 'linear-gradient(165deg,#516c82,#384f63 55%,#5d7b94)', shadow: '#384f63cc', accent: '#516c82' },
  'set-mantra': { bg: 'linear-gradient(165deg,#854c75,#613254 55%,#945783)', shadow: '#613254cc', accent: '#854c75' },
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
    html = `<span style="font-family:${GLYPH_FONT};font-size:23px;line-height:1">${esc(textCard.glyph)}</span>`;
  } else if (cards[0] && Face && Face.sealSvg) {
    const raw = Face.sealSvg(cards[0], { size: 36 });
    /* 小尺寸箔面内适当加粗线条与不透明度，让各体系程序符印清晰可辨 */
    html = raw
      .replace('<svg ', '<svg style="width:34px;height:34px;display:block" ')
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
    toast('当前没有多余重复卡可回收');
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
  bar.setAttribute('aria-live', 'polite');
  bar.style.cssText = 'display:flex;flex-direction:column;gap:10px;margin:0 0 12px;padding:12px 14px;border-radius:14px;background:#fffdf8;border:1px solid #ece2cf;box-shadow:0 8px 18px -18px #4a423085,inset 0 1px 0 #fff';
  note.parentNode.insertBefore(bar, note);
  return bar;
}

function renderMarketBar(packSets) {
  const bar = ensureMarketBar();
  if (!bar) return;
  const doneSets = packSets.filter(s => setMissing(s) === 0).length;
  const pitySets = packSets.filter(s => { const m = setMissing(s); return m > 0 && m <= 2; }).length;
  const dust = save.stardust;
  const freeBadge = save.shelf.free ? '今日免费已领' : '今日免费可领';
  const dupes = duplicateStats();
  if (dupes.copies <= 0 && salvageArmed) resetSalvageArm();

  const salvageBtnText = dupes.copies <= 0
    ? '暂无多余重复卡'
    : (salvageArmed
      ? `再点一次确认回收（+${fmt(dupes.dust)} 星辰）`
      : `回收 ${dupes.copies} 张重复卡（+${fmt(dupes.dust)} 星辰）`);

  bar.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
      <div style="display:flex;align-items:baseline;gap:8px">
        <span style="font-size:11px;letter-spacing:.14em;color:var(--faint)">当前星辰</span>
        <b id="marketStardust" style="font-size:20px;line-height:1;color:var(--gold);font-variant-numeric:tabular-nums">${esc(fmt(dust))}</b>
      </div>
      <div style="display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:11.5px;color:var(--muted);font-variant-numeric:tabular-nums">
        <span style="color:${save.shelf.free ? 'var(--faint)' : 'var(--violet)'};font-weight:${save.shelf.free ? '500' : '600'}">${esc(freeBadge)}</span>
        <span aria-hidden="true" style="opacity:.4">·</span>
        <span>成套 ${doneSets}/${packSets.length}</span>
        ${pitySets > 0 ? `<span aria-hidden="true" style="opacity:.4">·</span><span style="color:var(--violet);font-weight:600">保底缺卡 ${pitySets} 套</span>` : ''}
      </div>
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding-top:9px;border-top:1px solid #ece2cf88">
      <div style="font-size:11px;color:var(--muted);line-height:1.45">
        <b style="color:var(--ink-soft)">重复卡兑换</b> · 保留每张首卡，多余副本按稀有度换星辰（N 1 / R 2 / SR 5 / SSR 20 / UR 100）
      </div>
      <button class="btn${dupes.copies > 0 && salvageArmed ? ' primary' : ''}" id="salvageDupes" type="button" style="flex:0 0 auto;min-height:40px;padding:6px 12px;font-size:11.5px;border-radius:9px" ${dupes.copies > 0 ? '' : 'disabled'}>${esc(salvageBtnText)}</button>
    </div>`;

  const salvageBtn = $('salvageDupes');
  if (salvageBtn) {
    salvageBtn.onclick = () => {
      if (dupes.copies <= 0) return;
      if (!salvageArmed) {
        salvageArmed = true;
        clearTimeout(salvageTimer);
        salvageTimer = setTimeout(() => {
          salvageArmed = false;
          renderMarketBar(packSets);
        }, 4000);
        renderMarketBar(packSets);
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
  const allRPlus = pool.byTier.slice(1).flat();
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
  box.style.cssText = 'margin:14px 0 6px';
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
    return `<div class="shop-row" style="flex-direction:column;align-items:stretch;gap:6px;padding:10px 12px;border-radius:12px;background:#fffdf8;border:1px solid ${!disabled ? '#c9a85688' : '#ece2cf'}">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:6px">
        <b style="font-size:12.5px;color:var(--ink)">${esc(v.name)}</b>
        <span style="font-size:10px;color:var(--violet);font-weight:600;white-space:nowrap">${done ? '完结' : `剩 ${missing.length}`}</span>
      </div>
      <p style="margin:0;font-size:10.5px;color:var(--gold);font-weight:600;line-height:1.35">${esc(v.tag)}</p>
      <p style="margin:-2px 0 2px;font-size:10.5px;color:var(--faint);line-height:1.35">${esc(sub)}</p>
      <button class="btn${!disabled ? ' primary' : ''}" type="button" data-vault="${esc(v.id)}" style="margin-top:auto;min-height:38px;font-size:11.5px;padding:5px 10px" ${disabled ? 'disabled' : ''}>${esc(btnText)}</button>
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
    const btnText = alreadyReady ? '下抽已保底' : (lack > 0 ? `${fmt(b.cost)} 星辰（缺 ${fmt(lack)}）` : `共振 · ${fmt(b.cost)} 星辰`);
    return `<div class="shop-row" style="flex-direction:column;align-items:stretch;gap:6px;padding:10px 12px;border-radius:12px;background:#fffdf8;border:1px solid ${!disabled ? '#8b6fd677' : '#ece2cf'}">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:6px">
        <b style="font-size:12.5px;color:var(--ink)">${esc(b.name)}</b>
        <span style="font-size:10px;color:var(--muted);font-variant-numeric:tabular-nums">${esc(statusText)}</span>
      </div>
      <div style="width:100%;height:4px;background:#eee7d9;border-radius:99px;overflow:hidden" role="progressbar" aria-label="${esc(b.name)}进度" aria-valuenow="${cur}" aria-valuemin="0" aria-valuemax="${cap}"><i style="display:block;height:100%;width:${pct}%;background:linear-gradient(90deg,var(--violet),var(--gold-2))"></i></div>
      <p style="margin:0 0 2px;font-size:10.5px;color:var(--faint);line-height:1.35">${esc(b.desc)} · 最高直达下抽必出</p>
      <button class="btn${!disabled ? ' primary' : ''}" type="button" data-boost="${esc(b.id)}" style="margin-top:auto;min-height:38px;font-size:11.5px;padding:5px 10px" ${disabled ? 'disabled' : ''}>${esc(btnText)}</button>
    </div>`;
  }).join('');

  box.innerHTML = `
    <p class="sec-title" style="margin-top:4px">高阶星匣与保底共振</p>
    <p class="muted market-note" style="margin:0 0 10px">中后期星辰进阶去处：直接开启未收录高阶星匣，或为祭坛保底充能加速。</p>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:8px;margin-bottom:8px">${vaultCardsHtml}</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px">${boostCardsHtml}</div>`;

  box.querySelectorAll('[data-vault]').forEach(btn => {
    btn.onclick = () => {
      const offer = VAULT_OFFERS.find(v => v.id === btn.dataset.vault);
      if (!offer) return;
      const missing = unownedInRange(offer.minTier, offer.maxTier);
      if (!missing.length) { toast('该档位符号已全部收录'); return; }
      if (save.stardust < offer.cost) { toast(`星辰不足，还差 ${fmt(offer.cost - save.stardust)} 星辰`); return; }
      const pickedId = missing[Math.floor(Math.random() * missing.length)];
      save.stardust -= offer.cost;
      questTrack('exchange');
      grantCard(pickedId);
      sfx.complete();
      const card = pool.card(pickedId);
      toast(`开启${offer.name} · 收录「${card.name_cn}」(${card.rarity})`);
    };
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
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', '卡包筛选');
  bar.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px';
  shop.parentNode.insertBefore(bar, shop);
  return bar;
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
    return `<button class="tab${on ? ' is-on' : ''}" type="button" data-pack-filter="${o.key}" aria-pressed="${on ? 'true' : 'false'}" style="min-height:36px;padding:5px 12px;font-size:11.5px">${esc(o.label)}</button>`;
  }).join('');
  bar.querySelectorAll('[data-pack-filter]').forEach(b => {
    b.onclick = () => {
      packFilter = b.dataset.packFilter || 'all';
      renderMarket();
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
  const packSets = pool.sets.filter(s => s.ids.length >= 4);
  renderMarketBar(packSets);

  const reroll = currentShelfReroll();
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
    note.innerHTML = `<span style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
      <span>每日零点更换 · 货架价为图鉴定向兑换的 1/3 · 第一张免费领取（${save.shelf.free ? '今日已领' : '今日未领'}）${reroll > 0 ? ` · 已刷新 ${reroll} 次` : ''}</span>
      <button class="btn" id="refreshShelf" type="button" style="flex:0 0 auto;min-height:34px;padding:4px 11px;font-size:11px;border-radius:9px" ${canReroll ? '' : 'disabled'}>${esc(rerollLabel)}</button>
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
      const setMiss = set ? setMissing(set) : 0;
      const setTotal = set ? set.ids.length : 0;
      const setOwned = setTotal - setMiss;
      const setHint = !owned && set
        ? (setMiss === 1
          ? `收下即集齐「${set.name}」`
          : `推进「${set.name}」${setOwned}/${setTotal}`)
        : (owned ? '图鉴已收录' : c.system);
      const valueTag = i === 0
        ? `今日免费 · 省 ${basePrice} 星辰`
        : `货架特惠 · 定向价 ${directPrice}（省 ${directPrice - price}）`;
      const label = owned
        ? '已拥有'
        : (freeUsed
          ? '今日已领'
          : (lack > 0 ? `星辰不足（缺 ${lack}）` : (price ? `兑换 · ${price} 星辰` : '免费领取')));
      const tip = lack > 0 && !owned && !freeUsed ? ` title="${esc(`需要 ${price} 星辰，还差 ${lack} 星辰`)}"` : '';

      return `<div class="shop-row" style="flex-direction:column;align-items:stretch;gap:7px;${!disabled && i === 0 ? 'border-color:#c9a856aa;' : ''}">
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:6px">
          <b title="${esc(c.name_cn)}" style="overflow:hidden;text-overflow:ellipsis">${esc(c.name_cn)}</b>
          <span class="tier-badge" style="flex:0 0 auto;font-size:10px">${esc(c.rarity)}</span>
        </div>
        <div style="display:flex;gap:8px;align-items:center">
          ${Face.face(c, { size: 64 })}
          <span class="muted" style="font-size:11.5px;overflow:hidden;text-overflow:ellipsis">${esc(c.system)}</span>
        </div>
        <p style="margin:0;font-size:10.5px;color:${!owned && setMiss === 1 ? 'var(--violet)' : 'var(--gold)'};font-weight:600;line-height:1.35">${esc(valueTag)}</p>
        <p style="margin:-2px 0 0;font-size:10.5px;color:var(--faint);line-height:1.35">${esc(setHint)}</p>
        <button class="btn${!disabled ? ' primary' : ''}" type="button" data-shelf="${esc(id)}"${tip}${disabled ? ' disabled' : ''}>${esc(label)}</button>
      </div>`;
    }).join('');

    shelfEl.querySelectorAll('[data-shelf]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.shelf;
        const i = ids.indexOf(id);
        const price = i === 0 ? 0 : Econ.cardPrice(pool.tierIndex(id));
        if (i === 0 && save.shelf.free) { toast('今天的免费已经领过'); return; }
        if (save.cards[id]) { toast('已经拥有这张卡'); return; }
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
      const miss = setMissing(s);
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
      emblem: '<span style="font-size:21px;line-height:1">✦</span>',
      name: '十连',
      subHtml: '10 抽 · 第 10 抽保 SR+',
      metaHtml: '<span style="color:var(--gold);font-weight:600">均价 10 星辰/抽</span>',
      tip: '十连 · 一次抽 10 张，第 10 抽保底 SR 及以上',
      cost: Econ.TEN_PULL_COST,
      pct: null,
      pity: false,
      done: false,
      featured: true,
    },
    ...(FEATURES.unownedPack ? [(() => {
      const ownedCount = Object.keys(save.cards).length;
      const remaining = Math.max(0, pool.size - ownedCount);
      const complete = remaining === 0;
      return {
        key: 'unowned',
        theme: packTheme('unowned'),
        emblem: '<span style="font-size:20px;line-height:1">❖</span>',
        name: '未收录包',
        subHtml: complete
          ? '<span style="color:var(--gold);font-weight:600">全图鉴已齐</span>'
          : `必出未收录 · 优先 SR+<br><span style="font-variant-numeric:tabular-nums">缺 ${remaining} 张</span>`,
        metaHtml: complete
          ? '<span style="color:var(--faint)">全图鉴已收录齐</span>'
          : '<span style="color:var(--gold);font-weight:600">优先 SR / SSR / UR</span>',
        tip: complete
          ? `未收录包 · 图鉴已收齐（${ownedCount}/${pool.size}），无需购买`
          : `未收录包 · 必出 1 张未收录符号（优先 SR/SSR/UR，当前缺 ${remaining} 张）`,
        cost: Econ.SHOP.unowned,
        pct: null,
        pity: false,
        done: complete,
        complete,
        featured: false,
      };
    })()] : []),
    ...sortedPackSets.map(({ s, total, miss, owned, pity, done, pct }) => {
      const rewardDust = Number(s.reward && s.reward.stardust) || 0;
      const subHtml = done
        ? `<span style="font-variant-numeric:tabular-nums">${owned}/${total}</span> · <span style="color:var(--gold);font-weight:600">已齐</span>`
        : (pity
          ? `<span style="font-variant-numeric:tabular-nums">${owned}/${total}</span> <span style="display:inline-block;padding:0 5px;border-radius:99px;background:#f4eefb;color:var(--violet);font-weight:600;font-size:9.5px">保底缺卡</span>`
          : `<span style="font-variant-numeric:tabular-nums">${owned}/${total}</span> · 差 ${miss} 张`);
      const metaHtml = done
        ? '<span style="color:var(--faint)">套系已收录齐</span>'
        : `<span style="color:var(--gold)">成套 +${rewardDust} 星辰</span>`;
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

  const counts = {
    all: allTiles.length,
    pity: allTiles.filter(t => t.pity).length,
    incomplete: allTiles.filter(t => !t.done).length,
    affordable: allTiles.filter(t => !t.complete && save.stardust >= (Number(t.cost) || 0)).length,
  };
  renderPackFilters(counts);

  const visibleTiles = allTiles.filter(t => {
    if (packFilter === 'pity') return t.pity;
    if (packFilter === 'incomplete') return !t.done;
    if (packFilter === 'affordable') return !t.complete && save.stardust >= (Number(t.cost) || 0);
    return true;
  });

  const shopEl = $('shop');
  if (shopEl) {
    if (!visibleTiles.length) {
      shopEl.innerHTML = `<div class="empty" style="grid-column:1 / -1">当前筛选下暂无卡包，可切换回「全部卡包」查看</div>`;
    } else {
      shopEl.innerHTML = visibleTiles.map(t => {
        const cost = Number(t.cost) || 0;
        const complete = !!t.complete;
        const lack = Math.max(0, cost - save.stardust);
        const disabled = complete || lack > 0;
        const btnTip = complete
          ? ` title="${esc(`图鉴已全部收齐（${pool.size}/${pool.size}）`)}"`
          : (disabled ? ` title="${esc(`星辰不足，需要 ${cost} 星辰，还差 ${lack} 星辰`)}"` : '');
        const btnLabel = complete
          ? '已全齐'
          : (disabled
            ? `${cost} 星辰<small style="font-size:9.5px;color:var(--muted)">缺 ${lack}</small>`
            : `${cost} 星辰`);
        const barHtml = t.pct === null
          ? ''
          : `<div style="width:100%;height:3px;background:#eee7d9;border-radius:99px;overflow:hidden;margin:2px 0 5px" aria-hidden="true"><i style="display:block;height:100%;width:${t.pct}%;background:linear-gradient(90deg,var(--violet),var(--gold-2))"></i></div>`;

        return `<div class="pack-tile" title="${esc(t.tip)}" style="display:flex;flex-direction:column;align-items:center;border-top:2px solid ${t.pity ? 'var(--violet)' : t.theme.accent + '66'}">
          <div class="tile-mark" aria-hidden="true" style="background:${t.theme.bg};box-shadow:0 10px 16px -12px ${t.theme.shadow},inset 0 1px 0 #ffffff5c">${t.emblem}</div>
          <p class="tile-name" style="white-space:normal;overflow:visible;text-overflow:clip;line-height:1.3;min-height:2.6em;display:flex;align-items:center;justify-content:center;word-break:break-word">${esc(t.name)}</p>
          <p class="tile-sub" style="margin:2px 0 3px;line-height:1.35">${t.subHtml}</p>
          ${barHtml}
          <p style="margin:0 0 8px;font-size:9.5px;line-height:1.3">${t.metaHtml}</p>
          <button class="btn tile-btn${!disabled && (t.featured || t.pity) ? ' primary' : ''}" data-buy="${esc(t.key)}" type="button" style="margin-top:auto"${btnTip}${disabled ? ' disabled aria-disabled="true"' : ''}>${btnLabel}</button>
        </div>`;
      }).join('');

      shopEl.querySelectorAll('[data-buy]').forEach(b => {
        b.onclick = () => {
          const key = b.dataset.buy;
          let ok = false;
          if (key === 'ten') ok = tenPull(Econ.TEN_PULL_COST);
          else if (key === 'unowned') ok = drawAndShow('unowned', Econ.SHOP.unowned);
          else if (key === 'rare') ok = drawAndShow('rare', Econ.SHOP.rare);
          else {
            const s = pool.set(key.slice(4));
            ok = drawAndShow(key, s ? Econ.setPackCost(s.ids.length) : Econ.setPackCost(1));
          }
          if (ok) renderAll();
        };
      });
    }
  }

  const pl = $('pityLine');
  if (pl) {
    pl.innerHTML = `${pityLine()}<br><span style="font-size:11px;color:var(--faint)">成套卡包仅差 1–2 张时必出未收录卡 · 多余重复卡可在上方一键换星辰</span>`;
  }
}
