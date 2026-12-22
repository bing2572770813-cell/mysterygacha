/* 静室抽签（Single Card Draw）：一次静启一枚博物馆级历史符号图版，配完整文献考据。 */
import { ctx } from '../ctx.js';
import { $, h, clear, buildPlateMedia, announce, toast } from '../dom.js';
import { isFav, toggleFav, recordDiscovery, reliquaryStats } from '../store.js';
import { openCard } from '../card.js';
import { sfx } from '../sfx.js';

let currentCard = null;
let lastOutcome = null;

function cleanVal(v) {
  const s = String(v ?? '').trim();
  return s && s !== '—' && s !== '-' ? s : '';
}

function buildCorrespondenceChips(card) {
  const pairs = [
    ['年代', card.era],
    ['元素', card.element],
    ['色相', card.color],
    ['金石', card.metal],
    ['行星', card.planet],
    ['方位', card.direction],
  ].filter(([, v]) => cleanVal(v));

  if (!pairs.length) return null;
  const list = h('div', { class: 'specimen-chips' });
  for (const [label, val] of pairs) {
    list.appendChild(h('span', { class: 'meta-chip' },
      h('span', { class: 'meta-chip-k' }, label),
      h('span', { class: 'meta-chip-v' }, val),
    ));
  }
  return list;
}

export function drawOnePlate() {
  const Rel = window.MysticaReliquary;
  const cards = ctx.data && ctx.data.cards ? ctx.data.cards : [];
  if (!Rel || !cards.length) return null;
  const picked = Rel.drawSingle(cards, { excludeId: currentCard ? currentCard.id : null });
  if (!picked) return null;
  currentCard = picked;
  lastOutcome = recordDiscovery(picked.id, 'single');
  sfx.unveil();
  renderSanctuary();
  announce(`已启封图版：${picked.name_cn}，${picked.tradition}`);
  return picked;
}

function renderSealedLectern() {
  const st = reliquaryStats();
  return h('div', { class: 'lectern-sealed' },
    h('button', {
      class: 'sealed-plate-btn',
      id: 'drawPlateBtn',
      type: 'button',
      'aria-label': '静取一签，启封一枚符号图版',
      onClick: drawOnePlate,
    },
      h('span', { class: 'sealed-inner' },
        h('span', { class: 'sealed-ornament', 'aria-hidden': 'true' }, '◇'),
        h('span', { class: 'sealed-title' }, '静室待启'),
        h('span', { class: 'sealed-sub' }, `典藏 ${st.total} 枚历史符号图版`),
        h('span', { class: 'sealed-cta' }, '轻触启封一签'),
      ),
    ),
    h('p', { class: 'lectern-note' }, '无稀有度分级，无抽卡计数。每次静取均自八百枚文献图版中平权偶遇。'),
  );
}

function renderUnveiledLectern(card) {
  const catalogNo = ctx.catalog ? ctx.catalog.catalogNo(card.id) : 'No. 000';
  const favOn = isFav(card.id);
  const encounters = (ctx.save && ctx.save.discovered && ctx.save.discovered[card.id]) || 1;
  const stampText = lastOutcome && lastOutcome.isNew ? '初遇入匣' : `第 ${encounters} 次遇逢`;

  const favBtn = h('button', {
    class: 'btn' + (favOn ? ' is-fav-active' : ''),
    type: 'button',
    'aria-pressed': favOn ? 'true' : 'false',
    onClick: () => {
      const next = toggleFav(card.id);
      toast(next ? '已收录至案头收藏' : '已移出案头收藏');
      renderSanctuary();
    },
  }, favOn ? '已藏于案头' : '收藏至案头');

  return h('article', { class: 'specimen-sheet is-unveiling', dataset: { card: card.id } },
    h('div', { class: 'specimen-sheet-visual' },
      h('button', {
        class: 'plate-frame-btn',
        type: 'button',
        'aria-label': `展开 ${card.name_cn} 详细档案`,
        onClick: () => openCard(card.id),
      },
        h('div', { class: 'plate-frame' },
          buildPlateMedia(card, { thumb: false, eager: true }),
        ),
      ),
      h('div', { class: 'plate-footnote' },
        h('span', null, catalogNo),
        h('span', { class: 'plate-stamp' }, stampText),
      ),
    ),
    h('div', { class: 'specimen-sheet-body' },
      h('p', { class: 'specimen-kicker' }, `${card.tradition}${cleanVal(card.system) ? ' · ' + card.system : ''}`),
      h('h2', { class: 'specimen-name' }, card.name_cn),
      cleanVal(card.name_orig) ? h('p', { class: 'specimen-orig' }, card.name_orig) : null,
      cleanVal(card.flavor) ? h('blockquote', { class: 'specimen-quote' }, `「${card.flavor}」`) : null,
      h('p', { class: 'specimen-meaning' }, card.meaning),
      buildCorrespondenceChips(card),
      cleanVal(card.source) ? h('p', { class: 'specimen-source' },
        h('span', { class: 'source-label' }, '文献出处：'),
        card.source,
      ) : null,
      h('div', { class: 'specimen-actions' },
        h('button', {
          class: 'btn primary',
          id: 'drawPlateBtn',
          type: 'button',
          onClick: drawOnePlate,
        }, '再启一签'),
        favBtn,
        h('button', {
          class: 'btn subtle',
          type: 'button',
          onClick: () => openCard(card.id),
        }, '完整档案'),
      ),
    ),
  );
}

export function renderSanctuary() {
  const st = reliquaryStats();
  const countEl = $('sanctuaryCount');
  if (countEl) countEl.textContent = `已启藏品 ${st.discovered} / ${st.total}`;

  const stage = $('sanctuaryStage');
  if (!stage) return;
  clear(stage);
  stage.appendChild(currentCard ? renderUnveiledLectern(currentCard) : renderSealedLectern());
}

export function resetSanctuaryState() {
  currentCard = null;
  lastOutcome = null;
}
