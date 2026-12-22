/* 集市：每日货架、六小时轮换、卡包售卖、保底提示。 */
import { ctx } from './../ctx.js';
import { $, esc, fmt, toast } from './../dom.js';
import { persist, grantCard, todayKey } from './../store.js';
import { sfx } from './../sfx.js';
import { drawAndShow, tenPull, setMissing, pityLine } from './../pull.js';
import { FEATURES } from './../features.js';

const Econ = window.MysticaEconomy;
const Pool = window.MysticaPool;
const Face = window.MysticaFace;
const pool = ctx.pool;
const save = ctx.save;
const renderAll = () => ctx.renderAll();
let rotateTimer = 0;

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

function ensureMarketBar() {
  let bar = $('marketWallet');
  if (bar) return bar;
  const note = $('shelfNote');
  if (!note || !note.parentNode) return null;
  bar = document.createElement('div');
  bar.id = 'marketWallet';
  bar.setAttribute('aria-live', 'polite');
  bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin:0 0 12px;padding:10px 14px;border-radius:14px;background:#fffdf8;border:1px solid #ece2cf;box-shadow:0 8px 18px -18px #4a423085,inset 0 1px 0 #fff';
  note.parentNode.insertBefore(bar, note);
  return bar;
}

function renderMarketBar(packSets) {
  const bar = ensureMarketBar();
  if (!bar) return;
  const doneSets = packSets.filter(s => setMissing(s) === 0).length;
  const dust = save.stardust;
  const freeBadge = save.shelf.free ? '今日免费已领' : '今日免费可领';
  bar.innerHTML = `
    <div style="display:flex;align-items:baseline;gap:8px">
      <span style="font-size:11px;letter-spacing:.14em;color:var(--faint)">当前星辰</span>
      <b id="marketStardust" style="font-size:18px;line-height:1;color:var(--gold);font-variant-numeric:tabular-nums">${esc(fmt(dust))}</b>
    </div>
    <div style="display:flex;align-items:center;gap:10px;font-size:11.5px;color:var(--muted);font-variant-numeric:tabular-nums">
      <span>${esc(freeBadge)}</span>
      <span aria-hidden="true" style="opacity:.4">·</span>
      <span>成套 ${doneSets}/${packSets.length}</span>
    </div>`;
}

function shelfCards() {
  // 每天的货架固定：用日期做种子，从 R+ 卡里取三张
  let seed = 0;
  for (const ch of todayKey()) seed = Math.imul(seed ^ ch.charCodeAt(0), 131) >>> 0;
  const rnd = Pool.rngFrom(seed || 1);
  const poolIds = pool.byTier.slice(1).flat();
  const picked = [];
  while (picked.length < 3 && picked.length < poolIds.length) {
    const id = poolIds[Math.floor(rnd() * poolIds.length)];
    if (!picked.includes(id)) picked.push(id);
  }
  return picked;
}

function rotateCards() {
  const slot = Math.floor(Date.now() / (6 * 3600 * 1000));
  const rnd = Pool.rngFrom(slot || 1);
  const ids = pool.byTier.slice(2).flat();
  const picked = [];
  while (picked.length < 3 && picked.length < ids.length) {
    const id = ids[Math.floor(rnd() * ids.length)];
    if (!picked.includes(id)) picked.push(id);
  }
  return picked;
}

function renderRotateShelf() {
  const el4 = $('rotateShelf');
  if (!el4) return;
  const ids = rotateCards();
  el4.innerHTML = ids.map(id => {
    const c = pool.card(id);
    const price = Econ.cardPrice(pool.tierIndex(id));
    const owned = !!save.cards[id];
    const lack = Math.max(0, price - save.stardust);
    const disabled = owned || lack > 0;
    const label = owned ? '已拥有' : (lack > 0 ? `星辰不足（缺 ${lack}）` : `${price} 星辰`);
    const tip = lack > 0 && !owned ? ` title="${esc(`需要 ${price} 星辰，还差 ${lack} 星辰`)}"` : '';
    return `<div class="shop-row" style="flex-direction:column;align-items:stretch;gap:8px">
      <div style="display:flex;justify-content:space-between;gap:6px"><b title="${esc(c.name_cn)}">${esc(c.name_cn)}</b><span class="muted">${esc(c.rarity)}</span></div>
      <div style="display:flex;gap:6px;align-items:center">${Face.face(c, { size: 64 })}<span class="muted">${esc(c.system)}</span></div>
      <button class="btn" type="button" data-rot="${esc(id)}"${tip}${disabled ? ' disabled' : ''}>${esc(label)}</button>
    </div>`;
  }).join('');
  el4.querySelectorAll('[data-rot]').forEach(b => {
    b.onclick = () => {
      const id = b.dataset.rot;
      const price = Econ.cardPrice(pool.tierIndex(id));
      if (save.stardust < price) { toast('星辰不够'); return; }
      save.stardust -= price;
      grantCard(id);
      toast(`入手「${pool.card(id).name_cn}」`);
    };
  });
  const left = 6 * 3600 * 1000 - (Date.now() % (6 * 3600 * 1000));
  const hh = Math.floor(left / 3600000), mm = Math.floor((left % 3600000) / 60000);
  const t = $('rotateTimer');
  if (t) t.textContent = `· ${hh} 小时 ${mm} 分后更换`;
  clearTimeout(rotateTimer);
  rotateTimer = setTimeout(renderRotateShelf, 60000);
}

export function renderMarket() {
  if (save.shelf.date !== todayKey()) {
    save.shelf = { date: todayKey(), free: false };
    persist();
  }
  const packSets = pool.sets.filter(s => s.ids.length >= 4);
  renderMarketBar(packSets);

  const ids = shelfCards();
  const note = $('shelfNote');
  if (note) note.textContent = `每天更换 · 第一张可免费领取（${save.shelf.free ? '今日已领' : '今日未领'}）`;
  $('shelf').innerHTML = ids.map((id, i) => {
    const c = pool.card(id);
    const price = i === 0 ? 0 : Econ.cardPrice(pool.tierIndex(id));
    const owned = !!save.cards[id];
    const freeUsed = i === 0 && save.shelf.free;
    const lack = Math.max(0, price - save.stardust);
    const disabled = owned || freeUsed || lack > 0;
    const label = owned
      ? '已拥有'
      : (freeUsed
        ? '今日已领'
        : (lack > 0 ? `星辰不足（缺 ${lack}）` : (price ? `用 ${price} 星辰兑换` : '免费领取')));
    const tip = lack > 0 && !owned && !freeUsed ? ` title="${esc(`需要 ${price} 星辰，还差 ${lack} 星辰`)}"` : '';
    return `<div class="shop-row" style="flex-direction:column;align-items:stretch;gap:8px">
      <div style="display:flex;justify-content:space-between;gap:6px"><b title="${esc(c.name_cn)}">${esc(c.name_cn)}</b><span class="muted">${esc(c.rarity)}</span></div>
      <div style="display:flex;gap:6px;align-items:center">${Face.face(c, { size: 64 })}<span class="muted">${esc(c.system)}</span></div>
      <button class="btn" type="button" data-shelf="${esc(id)}"${tip}${disabled ? ' disabled' : ''}>${esc(label)}</button>
    </div>`;
  }).join('');
  $('shelf').querySelectorAll('[data-shelf]').forEach(b => {
    b.onclick = () => {
      const id = b.dataset.shelf;
      const i = ids.indexOf(id);
      const price = i === 0 ? 0 : Econ.cardPrice(pool.tierIndex(id));
      if (i === 0 && save.shelf.free) { toast('今天的免费已经领过'); return; }
      if (save.stardust < price) { toast('星辰不够'); return; }
      save.stardust -= price;
      if (i === 0) save.shelf.free = true;
      grantCard(id);
      sfx.buy();
      toast(`入手「${pool.card(id).name_cn}」`);
    };
  });

  const rotateBlock = $('rotateBlock');
  if (rotateBlock) rotateBlock.hidden = !FEATURES.rotateShelf;
  if (FEATURES.rotateShelf) renderRotateShelf();

  const tiles = [
    {
      key: 'ten',
      theme: packTheme('ten'),
      emblem: '<span style="font-size:21px;line-height:1">✦</span>',
      name: '十连',
      subHtml: '第 10 抽保 SR',
      tip: '十连 · 第 10 抽保底 SR 以上',
      cost: Econ.TEN_PULL_COST,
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
        tip: complete
          ? `未收录包 · 图鉴已收齐（${ownedCount}/${pool.size}），无需购买`
          : `未收录包 · 必出 1 张未收录符号（优先 SR/SSR/UR，当前缺 ${remaining} 张）`,
        cost: Econ.SHOP.unowned,
        complete,
      };
    })()] : []),
    ...(FEATURES.rarePack ? [{
      key: 'rare',
      theme: packTheme('rare'),
      emblem: '<span style="font-size:20px;line-height:1">❖</span>',
      name: '稀有包',
      subHtml: '只出 R 及以上',
      tip: '稀有包 · 只出 R 及以上品质',
      cost: Econ.SHOP.rare,
    }] : []),
    ...packSets.map(s => {
      const total = s.ids.length;
      const miss = setMissing(s);
      const owned = total - miss;
      const pity = miss > 0 && miss <= 2;
      const done = miss === 0;
      const subHtml = done
        ? `<span style="font-variant-numeric:tabular-nums">${owned}/${total}</span> · <span style="color:var(--gold);font-weight:600">已齐</span>`
        : (pity
          ? `<span style="font-variant-numeric:tabular-nums">${owned}/${total}</span> <span style="display:inline-block;padding:0 5px;border-radius:99px;background:#f4eefb;color:var(--violet);font-weight:600;font-size:9.5px">保底缺卡</span>`
          : `<span style="font-variant-numeric:tabular-nums">${owned}/${total}</span>`);
      const tip = done
        ? `${s.name} · 已收 ${owned}/${total}（已齐）`
        : (pity
          ? `${s.name} · 已收 ${owned}/${total}（仅差 ${miss} 张 · 触发成套保底）`
          : `${s.name} · 已收 ${owned}/${total}（差 ${miss} 张）`);
      return {
        key: 'set:' + s.id,
        theme: packTheme(s.id),
        emblem: setEmblem(s),
        name: s.name,
        subHtml,
        tip,
        cost: Econ.setPackCost(total),
      };
    }),
  ];
  $('shop').innerHTML = tiles.map(t => {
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
    return `<div class="pack-tile" title="${esc(t.tip)}" style="display:flex;flex-direction:column;align-items:center;border-top:2px solid ${t.theme.accent}44">
      <div class="tile-mark" aria-hidden="true" style="background:${t.theme.bg};box-shadow:0 10px 16px -12px ${t.theme.shadow},inset 0 1px 0 #ffffff5c">${t.emblem}</div>
      <p class="tile-name" style="white-space:normal;overflow:visible;text-overflow:clip;line-height:1.3;min-height:2.6em;display:flex;align-items:center;justify-content:center;word-break:break-word">${esc(t.name)}</p>
      <p class="tile-sub" style="margin:2px 0 8px;line-height:1.35">${t.subHtml}</p>
      <button class="btn tile-btn" data-buy="${esc(t.key)}" type="button" style="margin-top:auto"${btnTip}${disabled ? ' disabled aria-disabled="true"' : ''}>${btnLabel}</button>
    </div>`;
  }).join('');
  $('shop').querySelectorAll('[data-buy]').forEach(b => {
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

  const pl = $('pityLine');
  if (pl) pl.innerHTML = pityLine();
}


