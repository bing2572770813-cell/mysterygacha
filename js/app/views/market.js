/* 集市：每日货架、六小时轮换、卡包售卖、保底提示。 */
import { ctx } from './../ctx.js';
import { $, esc, toast } from './../dom.js';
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
    return `<div class="shop-row" style="flex-direction:column;align-items:stretch;gap:8px">
      <div style="display:flex;justify-content:space-between"><b>${esc(c.name_cn)}</b><span class="muted">${esc(c.rarity)}</span></div>
      <div style="display:flex;gap:6px;align-items:center">${Face.face(c, { size: 64 })}<span class="muted">${esc(c.system)}</span></div>
      <button class="btn" type="button" data-rot="${esc(id)}" ${owned ? 'disabled' : ''}>${owned ? '已拥有' : price + ' 星辰'}</button>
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
  const ids = shelfCards();
  $('shelfNote').textContent = `每天更换 · 第一张可免费领取（${save.shelf.free ? '今日已领' : '今日未领'}）`;
  $('shelf').innerHTML = ids.map((id, i) => {
    const c = pool.card(id);
    const price = i === 0 ? 0 : Econ.cardPrice(pool.tierIndex(id));
    const owned = !!save.cards[id];
    return `<div class="shop-row" style="flex-direction:column;align-items:stretch;gap:8px">
      <div style="display:flex;justify-content:space-between"><b>${esc(c.name_cn)}</b><span class="muted">${esc(c.rarity)}</span></div>
      <div style="display:flex;gap:6px;align-items:center">${Face.face(c, { size: 64 })}<span class="muted">${esc(c.system)}</span></div>
      <button class="btn" type="button" data-shelf="${esc(id)}" ${owned ? 'disabled' : ''}>${owned ? '已拥有' : price ? `用 ${price} 星辰兑换` : '免费领取'}</button>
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
    { key: 'ten', name: '十连', sub: '第 10 抽保 SR', cost: Econ.TEN_PULL_COST },
    ...(FEATURES.rarePack ? [{ key: 'rare', name: '稀有包', sub: '只出 R 及以上', cost: Econ.SHOP.rare }] : []),
    ...pool.sets.filter(s => s.ids.length >= 4).map(s => {
    const miss = setMissing(s);
    const tag = miss === 0 ? '已齐' : (miss <= 2 ? `差 ${miss} 张 · 保底` : `差 ${miss} 张`);
    return { key: 'set:' + s.id, name: s.name, sub: `${s.ids.length} 张 · ${tag}`, cost: Econ.setPackCost(s.ids.length) };
  }),
  ];
  $('shop').innerHTML = tiles.map(t => `
    <div class="pack-tile">
      <div class="tile-mark">✧</div>
      <p class="tile-name">${esc(t.name)}</p>
      <p class="tile-sub">${esc(t.sub)}</p>
      <button class="btn tile-btn" data-buy="${esc(t.key)}" type="button">${Number(t.cost) || 0} 星辰</button>
    </div>`).join('');
  $('shop').querySelectorAll('[data-buy]').forEach(b => {
    b.onclick = () => {
      const key = b.dataset.buy;
      if (key === 'ten') tenPull(Econ.TEN_PULL_COST);
      else if (key === 'rare') drawAndShow('rare', Econ.SHOP.rare);
      else {
        const s = pool.set(key.slice(4));
        drawAndShow(key, s ? Econ.setPackCost(s.ids.length) : Econ.setPackCost(1));
      }
    };
  });

  const pl = $('pityLine');
  if (pl) pl.innerHTML = pityLine();
}

