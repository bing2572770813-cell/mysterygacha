/* 单张卡：卡面标记、详情对话框、收藏、兑换。 */
import { ctx } from './ctx.js';
import { $, esc, fmt, toast, openDialog, closeDialog } from './dom.js';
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

export function openCard(id, opts = {}) {
  const c = pool.card(id);
  if (!c) return false;
  const related = (c.related || []).map(rid => pool.card(rid)).filter(Boolean);
  const relatedHtml = related.length
    ? `<p class="muted card-related">关联：${related.map(r => `<button class="link-inline" type="button" data-rel="${r.id}">${r.name_cn}</button>`).join('、')}</p>` : '';
  const moreHtml = plateHtml(c) + relatedHtml;
  const body = cardMarkup(id, `<div class="result-actions">
    <button class="btn" type="button" id="cardFav">${save.fav.includes(id) ? '取消收藏' : '收藏'}</button>
  </div>`, moreHtml);
  /* 未拥有的卡只留一条「定向兑换」：市场里买现成卡是随机价，这里花三倍价买任意一张。
     以前这里还有一个原价按钮，等于同一个结果两个价钱，用户没法判断该按哪个。 */
  const unowned = !save.cards[c.id];
  const price = Econ.cardPrice(pool.tierIndex(c.id)) * 3;
  const dust = save.stardust;
  const lack = Math.max(0, price - dust);
  const canAfford = lack === 0;
  const buyTip = canAfford ? '' : ` title="${esc(`需要 ${fmt(price)} 星辰，还差 ${fmt(lack)} 星辰`)}"`;
  const buyLabel = canAfford
    ? `用 ${fmt(price)} 星辰收下`
    : `星辰不足（还差 ${fmt(lack)}）`;
  const buyHtml = unowned
    ? `<div class="basis-box target-exchange">
         <p class="basis-title">定向兑换</p>
         <p class="target-exchange-meta">
           <span>需要 <b>${esc(fmt(price))} 星辰</b></span>
           <span class="target-exchange-balance">当前 <b>${esc(fmt(dust))} 星辰</b></span>
           ${canAfford ? '' : `<span class="target-exchange-shortfall">还差 ${esc(fmt(lack))} 星辰</span>`}
         </p>
         <p class="muted">市场货架上的卡是这个价的三分之一，但只能买到当天刷出来的那几张。</p>
         <p class="target-exchange-actions"><button class="btn${canAfford ? ' primary' : ''}" type="button" id="targetBuy"${buyTip}${canAfford ? '' : ' disabled aria-disabled="true"'}>${esc(buyLabel)}</button></p>
       </div>`
    : '';
  const dlg = $('dialog');
  if (dlg && dlg.open) {
    if (ctx.closeCardSilently) ctx.closeCardSilently();
    else dlg.close();
  }
  openDialog(`${c.tradition} · ${c.name_cn}`, body + buyHtml);
  if (ctx.onCardOpen) ctx.onCardOpen(c.id, opts);
  const tbuy = $('targetBuy');
  if (tbuy) tbuy.onclick = () => { if (targetedBuy(c.id, price)) $('dialog').close(); };
  $('cardFav').onclick = () => { toggleFav(id); openCard(id, { history: 'none' }); };
  document.querySelectorAll('#dialogBody [data-rel]').forEach(b => {
    b.onclick = () => openCard(b.dataset.rel);
  });
  return true;
}

// ── 对话框 ──
function targetedBuy(id, price) {
  if (save.cards[id]) { toast('已经拥有了'); return false; }
  if (save.stardust < price) { toast(`还差 ${price - save.stardust} 星辰`); return false; }
  save.stardust -= price;
  sfx.buy(); questTrack('exchange');
  grantCard(id);
  toast(`收下「${pool.card(id).name_cn}」`);
  return true;
}

