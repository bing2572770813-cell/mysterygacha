/* 双版对照台（Side-by-Side Comparative Plate Viewer）：
   并置两张馆藏图版，对齐文化传统、体系、时代、元素与文献出处，自动标出共同母题与对照差异。 */
import { ctx } from '../ctx.js';
import { $, h, clearEl, toast, announce } from '../dom.js';
import { renderPlateMedia } from '../plate.js';
import { setComparePair, swapCompare, clearCompareSlot, pinToCompare } from '../store.js';

export function pickRandomCrossPair() {
  if (!ctx.catalog) return null;
  const pair = ctx.catalog.pickCrossTraditionPair(Math.random, ctx.save.compare || []);
  if (pair[0] && pair[1]) {
    setComparePair(pair[0], pair[1]);
    const a = ctx.catalog.byId.get(pair[0]);
    const b = ctx.catalog.byId.get(pair[1]);
    toast(`已载入跨传统对照：${a.name_cn}（${a.tradition}）× ${b.name_cn}（${b.tradition}）`);
    announce(`已载入双版对照 ${a.name_cn} 与 ${b.name_cn}`);
  }
  return pair;
}

function renderSlotCard(slotIndex, entry, otherEntry) {
  const label = slotIndex === 0 ? 'A 栏图版' : 'B 栏图版';

  if (!entry) {
    // 提供快速检索下拉以便直接在对照台选版
    const select = h('select', {
      class: 'slot-picker',
      'aria-label': `选择${label}`,
      onchange: e => {
        if (e.target.value) pinToCompare(e.target.value, slotIndex);
      },
    },
      h('option', { value: '' }, `— 从 800 张档案中挑选${label} —`),
      ctx.catalog.entries.map(e => h('option', { value: e.id }, `${e.catNo} · ${e.name_cn}（${e.tradition}）`)),
    );

    return h('div', { class: 'compare-slot is-empty', dataset: { slot: String(slotIndex) } },
      h('div', { class: 'compare-slot-head' },
        h('span', { class: 'slot-tag' }, label),
        h('span', { class: 'muted' }, '空置'),
      ),
      h('div', { class: 'compare-empty-box' },
        h('p', { class: 'compare-empty-title' }, '尚未钉入图版'),
        h('p', { class: 'muted' }, '可在田野目录点击任意卡片的「钉入对照」，或直接从下方挑选，或点击「随机跨传统对照」。'),
        select,
      ),
    );
  }

  const sharedSet = new Set(
    otherEntry ? entry.motifs.filter(m => otherEntry.motifs.includes(m)) : [],
  );

  return h('article', { class: 'compare-slot is-filled', dataset: { slot: String(slotIndex), card: entry.id } },
    h('div', { class: 'compare-slot-head' },
      h('div', { class: 'compare-slot-id' },
        h('span', { class: 'slot-tag' }, label),
        h('span', { class: 'mono-code' }, entry.catNo),
      ),
      h('div', { class: 'compare-slot-btns' },
        h('button', {
          class: 'btn btn-tiny btn-outline',
          type: 'button',
          onclick: () => ctx.openCard(entry.id),
        }, '详签'),
        h('button', {
          class: 'btn btn-tiny',
          type: 'button',
          onclick: () => clearCompareSlot(slotIndex),
        }, '移出'),
      ),
    ),
    renderPlateMedia(entry, { variant: 'full', eager: true, className: 'plate-media compare-plate' }),
    h('div', { class: 'compare-slot-info' },
      h('h3', { class: 'compare-card-name' }, entry.name_cn),
      entry.name_orig && entry.name_orig !== '—'
        ? h('p', { class: 'compare-card-orig' }, entry.name_orig)
        : null,
      h('p', { class: 'compare-card-sub' }, `${entry.tradition} · ${entry.system} · ${entry.era}`),
      h('div', { class: 'motif-tags' },
        entry.motifs.map((mId, idx) => h('span', {
          class: sharedSet.has(mId) ? 'motif-tag-shared' : 'motif-tag-contrast',
        }, entry.motifLabels[idx])),
      ),
      h('p', { class: 'compare-card-meaning' }, entry.meaning),
      entry.flavor ? h('blockquote', { class: 'compare-card-flavor' }, entry.flavor) : null,
    ),
  );
}

export function renderCompare() {
  const host = $('compareDesk');
  if (!host || !ctx.catalog || !ctx.save) return;

  const [idA, idB] = ctx.save.compare || [null, null];
  const entryA = idA ? ctx.catalog.byId.get(idA) : null;
  const entryB = idB ? ctx.catalog.byId.get(idB) : null;

  clearEl(host);

  // 工具栏
  host.appendChild(
    h('div', { class: 'compare-toolbar' },
      h('div', { class: 'compare-toolbar-copy' },
        h('h2', { class: 'view-title' }, '双版对照台'),
        h('p', { class: 'view-lede' }, '并置两张跨文化馆藏图版，对照源流、元素与共享母题；绿标为共同母题，朱红标为对照差异。'),
      ),
      h('div', { class: 'compare-toolbar-actions' },
        h('button', {
          id: 'btnRandomPair',
          class: 'btn btn-accent',
          type: 'button',
          onclick: pickRandomCrossPair,
        }, '随机跨传统对照'),
        h('button', {
          id: 'btnSwapPair',
          class: 'btn btn-outline',
          type: 'button',
          disabled: !entryA && !entryB,
          onclick: () => swapCompare(),
        }, '交换左右 ⇄'),
      ),
    ),
  );

  // 双栏图版展示区
  host.appendChild(
    h('div', { class: 'compare-stage' },
      renderSlotCard(0, entryA, entryB),
      renderSlotCard(1, entryB, entryA),
    ),
  );

  // 对齐元数据与共同/差异母题分析表
  if (entryA && entryB) {
    const analysis = ctx.catalog.compare(entryA.id, entryB.id);
    if (analysis) {
      const synthesis = h('section', { class: 'compare-analysis' },
        h('h3', { class: 'compare-sec-title' }, '比较图像学摘要'),
        h('p', { class: 'compare-summary' }, analysis.sharedSummary),
        h('div', { class: 'compare-pills-grid' },
          h('div', { class: 'compare-pill-group is-shared' },
            h('h4', null, '共同母题'),
            analysis.sharedMotifs.length
              ? h('div', { class: 'motif-tags' },
                analysis.sharedMotifs.map(m => h('span', { class: 'motif-tag-shared' }, m.label)),
              )
              : h('p', { class: 'muted' }, '无直接重叠母题（呈异源对照）'),
          ),
          h('div', { class: 'compare-pill-group is-contrast' },
            h('h4', null, '对照维度'),
            h('ul', { class: 'contrast-list' },
              analysis.contrasts.map(line => h('li', null, line)),
            ),
          ),
        ),
        h('div', { class: 'compare-table-wrap' },
          h('table', { class: 'compare-table' },
            h('thead', null,
              h('tr', null,
                h('th', { scope: 'col' }, '对照项'),
                h('th', { scope: 'col' }, `${entryA.catNo} ${entryA.name_cn}`),
                h('th', { scope: 'col' }, `${entryB.catNo} ${entryB.name_cn}`),
              ),
            ),
            h('tbody', null,
              analysis.rows.map(row => h('tr', { class: row.match ? 'is-match' : '' },
                h('th', { scope: 'row' }, row.label),
                h('td', null, row.a),
                h('td', null, row.b),
              )),
            ),
          ),
        ),
      );
      host.appendChild(synthesis);
    }
  }
}
