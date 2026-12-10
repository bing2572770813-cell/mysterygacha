/* 单张卡：卡面标记、详情对话框、收藏、兑换。 */
import { ctx } from './ctx.js';
import { $, toast, openDialog, closeDialog } from './dom.js';
import { sfx } from './sfx.js';
import { persist, checkTrophies, questTrack, grantCard } from './store.js';
import { plateHtml } from './entries.js';

const Econ = window.MysticaEconomy;
const Face = window.MysticaFace;
const pool = ctx.pool;
const save = ctx.save;
const renderAll = () => ctx.renderAll();

export function cardMarkup(id, extra = '', moreExtra = '') {
  const c = pool.card(id);
  const chips = [
    ['体系', c.system], ['元素', c.element], ['行星', c.planet], ['金属', c.metal],
    ['颜色', c.color], ['数字', c.number], ['方位', c.direction], ['时代', c.era],
  ].filter(([, v]) => v && v !== '—');
  const setIds = pool.set(c.set)?.ids || [];
  // 卡号：只有「本身就有序列」的体系用体系序号（柱号、卦序、卢恩序），
  // 其余体系的 number 是象征数字（如五行之数），直接拿来当卡号会撞号
  const SEQ_SETS = new Set(['set-goetia', 'set-hexagrams', 'set-runes', 'set-tarot']);
  const seq = (SEQ_SETS.has(c.set) && /^\d+$/.test(String(c.number)))
    ? String(c.number)
    : String(setIds.indexOf(c.id) + 1);
  const no = seq.padStart(3, '0');
  const prefix = (c.set || '').replace('set-', '').slice(0, 2).toUpperCase();
  const chipHtml = ([k, v]) => `<span class="chip">${k} <b>${v}</b></span>`;
  const restChips = chips.slice(3).map(chipHtml).join('');
  return `<article class="card r-${c.rarity}">
    <span class="card-frame" aria-hidden="true"></span>
    <div class="card-top"><span>${c.tradition} · ${c.system}</span><span class="card-meta"><span class="card-no">${prefix}-${no}</span><span class="tier-badge">${c.rarity}</span></span></div>
    <div class="card-face"><span class="card-seal" aria-hidden="true">${String(c.system).slice(0, 2)}</span>${Face.face(c, { size: 240 })}</div>
    <h2 class="card-name">${c.name_cn}</h2>
    <p class="card-orig">${c.name_orig}</p>
    <p class="card-flavor">${c.flavor}</p>
    <p class="card-meaning">${c.meaning}</p>
    <div class="chips">${chips.slice(0, 3).map(chipHtml).join('')}</div>
    ${(restChips || moreExtra) ? `<details class="card-more"><summary>更多</summary>${restChips ? `<div class="chips">${restChips}</div>` : ''}${moreExtra}</details>` : ''}
    ${extra}
  </article>`;
}

export function toggleFav(id) {
  const i = save.fav.indexOf(id);
  if (i >= 0) save.fav.splice(i, 1); else { save.fav.push(id); questTrack('fav'); }
  persist(); renderAll();
  if (!$('resultOverlay').hidden) {
    const btn = $('resultBody').querySelector('[data-fav]');
    if (btn) btn.textContent = save.fav.includes(id) ? '取消收藏' : '收藏';
  }
  toast(save.fav.includes(id) ? '已收藏' : '已取消');
}

export function openCard(id) {
  const c = pool.card(id);
  const owned = !!save.cards[id];
  const related = (c.related || []).map(rid => pool.card(rid)).filter(Boolean);
  const relatedHtml = related.length
    ? `<p class="muted card-related">关联：${related.map(r => r.name_cn).join('、')}</p>` : '';
  const moreHtml = plateHtml(c) + relatedHtml;
  const body = cardMarkup(id, `<div class="result-actions">
    <button class="btn" type="button" id="cardFav">${save.fav.includes(id) ? '取消收藏' : '收藏'}</button>
    ${owned ? '' : '<button class="btn primary" type="button" id="cardBuy">兑换这张</button>'}
  </div>`, moreHtml);
  const unowned = !save.cards[c.id];
  const price = Econ.cardPrice(pool.tierIndex(c.id)) * 3;
  const buyHtml = unowned
    ? `<div class="basis-box" style="background:#f4f0fb;border-color:#e2d8f2">
         <p class="basis-title">定向兑换</p>
         <p>用 <b>${price} 星辰</b> 直接收下这张卡（市场随机价的三倍）。</p>
         <p><button class="btn" type="button" id="targetBuy">临下</button></p>
       </div>`
    : '';
  openDialog(`${c.tradition} · ${c.name_cn}`, body + buyHtml);
  const tbuy = $('targetBuy');
  if (tbuy) tbuy.onclick = () => { targetedBuy(c.id, price); $('dialog').close(); };
  $('cardFav').onclick = () => { toggleFav(id); $('dialog').close(); openCard(id); };
  const buy = $('cardBuy');
  if (buy) buy.onclick = () => { buyCard(id); $('dialog').close(); };
}

export function buyCard(id) {
  const c = pool.card(id);
  const price = Econ.cardPrice(pool.tierIndex(id));
  if (save.cards[id]) { toast('已经有了这张'); return; }
  if (save.stardust < price) { toast('星辰不够'); return; }
  save.stardust -= price;
  save.cards[id] = 1;
  checkTrophies();
  persist(); renderAll(); toast(`兑换到「${c.name_cn}」`);
}

// ── 对话框 ──
export function targetedBuy(id, price) {
  if (save.cards[id]) { toast('已经拥有了'); return; }
  if (save.stardust < price) { toast(`还差 ${price - save.stardust} 星辰`); return; }
  save.stardust -= price;
  sfx.buy(); questTrack('exchange');
  grantCard(id);
  toast(`收下「${pool.card(id).name_cn}」`);
}

