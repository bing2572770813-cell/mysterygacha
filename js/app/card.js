/* 藏品详情与线索笺弹窗：全程安全 DOM 构造，无稀有度标签、无货币兑换。 */
import { ctx } from './ctx.js';
import { $, h, buildPlateMedia, openDialog, toast } from './dom.js';
import { isDiscovered, isFav, toggleFav } from './store.js';

function cleanVal(v) {
  const s = String(v ?? '').trim();
  return s && s !== '—' && s !== '-' ? s : '';
}

function buildMetaList(card) {
  const fields = [
    ['文化传统', card.tradition],
    ['符号体系', card.system],
    ['文献年代', card.era],
    ['元素', card.element],
    ['行星', card.planet],
    ['金石', card.metal],
    ['色相', card.color],
    ['数序', card.number],
    ['方位', card.direction],
  ];
  const dl = h('dl', { class: 'specimen-meta' });
  for (const [label, raw] of fields) {
    const val = cleanVal(raw);
    if (!val) continue;
    dl.appendChild(h('div', { class: 'meta-cell' },
      h('dt', null, label),
      h('dd', null, val),
    ));
  }
  return dl;
}

export function openCard(id, opts = {}) {
  const card = ctx.pool && ctx.pool.card(id);
  if (!card) return false;

  const Rel = window.MysticaReliquary;
  const catalogNo = ctx.catalog ? ctx.catalog.catalogNo(card.id) : 'No. 000';
  const discovered = isDiscovered(card.id);

  if (typeof ctx.onCardOpen === 'function') {
    ctx.onCardOpen(card.id, { history: opts.history || 'push' });
  }

  if (!discovered) {
    const idx = ctx.catalog ? (ctx.catalog.indexById.get(card.id) ?? 0) : 0;
    const clue = Rel ? Rel.clueForCard(card, idx) : { catalogNo, tradition: card.tradition, hintLine: card.system || '' };
    const slip = h('div', { class: 'clue-dialog' },
      h('div', { class: 'clue-dialog-seal', 'aria-hidden': 'true' }, '◇'),
      h('p', { class: 'clue-dialog-no' }, `${clue.catalogNo} · ${clue.tradition}`),
      h('p', { class: 'clue-dialog-hint' }, clue.hintLine),
      h('p', { class: 'clue-dialog-note' }, '此枚图版尚未在静室或占阵中遇逢。待日后启封之时，其完整图版、文献释义与出处将在此显现。'),
    );
    openDialog(`档案线索 · ${clue.catalogNo}`, slip);
    return true;
  }

  const favOn = isFav(card.id);
  const encounters = (ctx.save && ctx.save.discovered && ctx.save.discovered[card.id]) || 1;

  const favBtn = h('button', {
    class: 'btn' + (favOn ? ' is-fav-active' : ''),
    id: 'modalFavBtn',
    type: 'button',
    'aria-pressed': favOn ? 'true' : 'false',
    onClick: () => {
      const next = toggleFav(card.id);
      favBtn.textContent = next ? '已藏于案头' : '收藏至案头';
      favBtn.setAttribute('aria-pressed', next ? 'true' : 'false');
      favBtn.classList.toggle('is-fav-active', next);
      toast(next ? '已收录至案头收藏' : '已移出案头收藏');
      ctx.renderAll();
    },
  }, favOn ? '已藏于案头' : '收藏至案头');

  const copyBtn = h('button', {
    class: 'btn subtle',
    type: 'button',
    onClick: async () => {
      const url = typeof ctx.cardUrl === 'function' ? ctx.cardUrl(card.id) : `#card/${card.id}`;
      try {
        await navigator.clipboard.writeText(url);
        toast('已复制条目链接');
      } catch {
        toast('已定位至条目链接');
      }
    },
  }, '复制条目链接');

  const body = h('article', { class: 'specimen-dialog' },
    h('div', { class: 'specimen-dialog-plate' },
      h('div', { class: 'plate-frame' },
        buildPlateMedia(card, { thumb: false, eager: true }),
      ),
      h('p', { class: 'plate-caption' }, `${catalogNo} · 遇逢 ${encounters} 次`),
    ),
    h('div', { class: 'specimen-dialog-info' },
      h('p', { class: 'specimen-kicker' }, `${card.tradition}${cleanVal(card.system) ? ' · ' + card.system : ''}`),
      h('h3', { class: 'specimen-name' }, card.name_cn),
      cleanVal(card.name_orig) ? h('p', { class: 'specimen-orig' }, card.name_orig) : null,
      cleanVal(card.flavor) ? h('blockquote', { class: 'specimen-quote' }, `「${card.flavor}」`) : null,
      h('p', { class: 'specimen-meaning' }, card.meaning),
      buildMetaList(card),
      cleanVal(card.source) ? h('p', { class: 'specimen-source' },
        h('span', { class: 'source-label' }, '文献出处：'),
        card.source,
      ) : null,
      h('div', { class: 'specimen-actions' }, favBtn, copyBtn),
    ),
  );

  openDialog(`${card.name_cn} · ${catalogNo}`, body);
  return true;
}
