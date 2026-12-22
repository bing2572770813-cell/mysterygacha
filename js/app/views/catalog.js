/* 田野目录视图：800 张档案的实时分面检索（关键词、文化传统索引签、母题标签、元素、建档状态）。
   未建档条目呈现为「线索签」（编号、传统、母题线索），点击即可开启研读并解锁为完整图版。 */
import { ctx } from '../ctx.js';
import { $, h, clearEl, fmt, toast } from '../dom.js';
import { renderPlateMedia } from '../plate.js';
import { isDiscovered, pinToCompare, stats } from '../store.js';

const PAGE_SIZE = 48;

export const filterState = {
  query: '',
  tradition: '',
  motif: '',
  element: '',
  status: 'all', // 'all' | 'discovered' | 'clue' | 'bookmarked'
  page: 0,
};

let filtersBound = false;

export function setMotifFilter(motifId) {
  filterState.motif = filterState.motif === motifId ? '' : motifId;
  filterState.page = 0;
  ctx.navigate('catalog');
  renderCatalog();
}

export function resetFilters() {
  filterState.query = '';
  filterState.tradition = '';
  filterState.motif = '';
  filterState.element = '';
  filterState.status = 'all';
  filterState.page = 0;
  const searchInput = $('catalogSearch');
  if (searchInput) searchInput.value = '';
  const elSelect = $('filterElement');
  if (elSelect) elSelect.value = '';
  renderCatalog();
}

export function bindCatalogControls() {
  if (filtersBound) return;
  filtersBound = true;

  const searchInput = $('catalogSearch');
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      filterState.query = searchInput.value;
      filterState.page = 0;
      renderCatalog();
    });
  }

  const clearBtn = $('catalogClearBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', resetFilters);
  }

  const elSelect = $('filterElement');
  if (elSelect) {
    elSelect.addEventListener('change', () => {
      filterState.element = elSelect.value;
      filterState.page = 0;
      renderCatalog();
    });
  }
}

export function populateElementSelect() {
  const elSelect = $('filterElement');
  if (!elSelect || !ctx.catalog) return;
  clearEl(elSelect);
  elSelect.appendChild(h('option', { value: '' }, '全部元素'));
  for (const item of ctx.catalog.facets.elements) {
    elSelect.appendChild(h('option', { value: item.name }, `${item.name}（${item.count}）`));
  }
  elSelect.value = filterState.element;
}

function renderIndexCard(entry, discovered, pinnedSlot) {
  if (!discovered) {
    const clue = ctx.catalog.getClue(entry.id);
    return h('article', {
      class: 'index-card is-clue',
      dataset: { card: entry.id, state: 'clue' },
    },
      h('div', { class: 'index-card-top' },
        h('span', { class: 'mono-code' }, entry.catNo),
        h('span', { class: 'clue-stamp' }, '线索签'),
      ),
      h('div', { class: 'clue-body' },
        h('p', { class: 'clue-tradition' }, entry.tradition),
        h('p', { class: 'clue-system' }, entry.system),
        h('p', { class: 'clue-hint' }, clue ? clue.hintLine : ''),
      ),
      h('div', { class: 'index-card-foot' },
        h('button', {
          class: 'btn btn-tiny btn-accent',
          type: 'button',
          onclick: () => ctx.openCard(entry.id),
        }, '开启研读 · 解锁图版'),
        h('button', {
          class: 'btn btn-tiny btn-outline',
          type: 'button',
          title: '解锁并钉入对照台',
          onclick: () => {
            const s = pinToCompare(entry.id);
            toast(`已解锁并钉入对照台 ${s === 0 ? 'A' : 'B'} 栏：${entry.name_cn}`);
          },
        }, '对照'),
      ),
    );
  }

  return h('article', {
    class: `index-card is-discovered${pinnedSlot >= 0 ? ' is-pinned' : ''}`,
    dataset: { card: entry.id, state: 'discovered' },
  },
    h('div', { class: 'index-card-top' },
      h('span', { class: 'mono-code' }, entry.catNo),
      h('span', { class: 'tradition-pill' }, entry.tradition),
    ),
    h('button', {
      class: 'index-card-main',
      type: 'button',
      'aria-label': `查阅 ${entry.catNo} ${entry.name_cn}`,
      onclick: () => ctx.openCard(entry.id),
    },
      renderPlateMedia(entry, { variant: 'thumb', className: 'plate-media index-plate' }),
      h('div', { class: 'index-card-text' },
        h('h3', { class: 'index-card-name' }, entry.name_cn),
        entry.name_orig && entry.name_orig !== '—'
          ? h('p', { class: 'index-card-orig' }, entry.name_orig)
          : null,
        h('p', { class: 'index-card-sys' }, entry.system),
      ),
    ),
    h('div', { class: 'index-card-motifs' },
      entry.motifLabels.slice(0, 2).map(lbl => h('span', { class: 'motif-tag-mini' }, lbl)),
    ),
    h('div', { class: 'index-card-foot' },
      h('button', {
        class: 'btn btn-tiny btn-outline',
        type: 'button',
        onclick: () => ctx.openCard(entry.id),
      }, '研读详签'),
      h('button', {
        class: `btn btn-tiny ${pinnedSlot >= 0 ? 'btn-vermilion' : 'btn-accent'}`,
        type: 'button',
        onclick: () => {
          const s = pinToCompare(entry.id);
          toast(`已钉入对照台 ${s === 0 ? 'A' : 'B'} 栏：${entry.name_cn}`);
        },
      }, pinnedSlot === 0 ? '对照 A 栏' : pinnedSlot === 1 ? '对照 B 栏' : '钉入对照'),
    ),
  );
}

export function renderCatalog() {
  if (!ctx.catalog || !ctx.save) return;

  const st = stats();
  const discoveredMap = ctx.save.discovered || {};
  const bookmarks = new Set(ctx.save.bookmarks || []);
  const [cmpA, cmpB] = ctx.save.compare || [null, null];

  // 1. 文化传统索引分栏（Tabbed Index Dividers）
  const tradRow = $('traditionTabs');
  if (tradRow) {
    clearEl(tradRow);
    tradRow.appendChild(
      h('button', {
        class: `index-tab${filterState.tradition === '' ? ' is-active' : ''}`,
        type: 'button',
        dataset: { tradition: '' },
        onclick: () => { filterState.tradition = ''; filterState.page = 0; renderCatalog(); },
      },
        h('span', null, '全部传统'),
        h('span', { class: 'tab-count' }, String(ctx.catalog.size)),
      ),
    );
    for (const t of ctx.catalog.facets.traditions) {
      tradRow.appendChild(
        h('button', {
          class: `index-tab${filterState.tradition === t.name ? ' is-active' : ''}`,
          type: 'button',
          dataset: { tradition: t.name },
          onclick: () => {
            filterState.tradition = filterState.tradition === t.name ? '' : t.name;
            filterState.page = 0;
            renderCatalog();
          },
        },
          h('span', null, t.name),
          h('span', { class: 'tab-count' }, String(t.count)),
        ),
      );
    }
  }

  // 2. 母题标签筛选条
  const motifRow = $('motifFacets');
  if (motifRow) {
    clearEl(motifRow);
    motifRow.appendChild(
      h('button', {
        class: `motif-chip${filterState.motif === '' ? ' is-active' : ''}`,
        type: 'button',
        onclick: () => { filterState.motif = ''; filterState.page = 0; renderCatalog(); },
      }, '全部母题'),
    );
    for (const m of ctx.catalog.facets.motifs) {
      motifRow.appendChild(
        h('button', {
          class: `motif-chip${filterState.motif === m.id ? ' is-active' : ''}`,
          type: 'button',
          dataset: { motif: m.id },
          onclick: () => {
            filterState.motif = filterState.motif === m.id ? '' : m.id;
            filterState.page = 0;
            renderCatalog();
          },
        }, `${m.label} (${m.count})`),
      );
    }
  }

  // 3. 建档状态分段控件
  const statusRow = $('statusFacets');
  if (statusRow) {
    clearEl(statusRow);
    const items = [
      { id: 'all', label: `全部档案 (${st.total})` },
      { id: 'discovered', label: `已建档 (${st.discovered})` },
      { id: 'clue', label: `线索签 (${st.clues})` },
      { id: 'bookmarked', label: `已摘录 (${st.bookmarks})` },
    ];
    for (const it of items) {
      statusRow.appendChild(
        h('button', {
          class: `status-pill${filterState.status === it.id ? ' is-active' : ''}`,
          type: 'button',
          dataset: { status: it.id },
          onclick: () => {
            filterState.status = it.id;
            filterState.page = 0;
            renderCatalog();
          },
        }, it.label),
      );
    }
  }

  // 4. 实时检索
  const matches = ctx.catalog.search({
    query: filterState.query,
    tradition: filterState.tradition,
    motif: filterState.motif,
    element: filterState.element,
    status: filterState.status,
    discovered: discoveredMap,
    bookmarks,
  });

  const totalPages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  if (filterState.page >= totalPages) filterState.page = totalPages - 1;
  const start = filterState.page * PAGE_SIZE;
  const slice = matches.slice(start, start + PAGE_SIZE);

  const countEl = $('catalogCount');
  if (countEl) {
    countEl.textContent = `检出 ${fmt(matches.length)} / ${fmt(st.total)} 条田野档案 · 已建档 ${fmt(st.discovered)} 条 · 覆盖 ${st.traditionsCovered} 个传统`;
  }

  const clearBtn = $('catalogClearBtn');
  if (clearBtn) {
    const hasFilter = Boolean(filterState.query || filterState.tradition || filterState.motif || filterState.element || filterState.status !== 'all');
    clearBtn.hidden = !hasFilter;
  }

  // 5. 渲染目录网格
  const grid = $('catalogGrid');
  const empty = $('catalogEmpty');
  if (grid) {
    clearEl(grid);
    if (slice.length) {
      const frag = document.createDocumentFragment();
      for (const entry of slice) {
        const pinnedSlot = cmpA === entry.id ? 0 : (cmpB === entry.id ? 1 : -1);
        frag.appendChild(renderIndexCard(entry, isDiscovered(entry.id), pinnedSlot));
      }
      grid.appendChild(frag);
    }
  }
  if (empty) empty.hidden = matches.length > 0;

  // 6. 翻页控件
  const pager = $('catalogPager');
  if (pager) {
    clearEl(pager);
    pager.hidden = totalPages <= 1;
    if (totalPages > 1) {
      pager.appendChild(
        h('button', {
          class: 'btn btn-tiny btn-outline',
          type: 'button',
          disabled: filterState.page <= 0,
          onclick: () => {
            filterState.page = Math.max(0, filterState.page - 1);
            renderCatalog();
            if (grid) grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
          },
        }, '← 上一页'),
      );
      pager.appendChild(
        h('span', { class: 'pager-info mono-code' }, `第 ${filterState.page + 1} / ${totalPages} 页`),
      );
      pager.appendChild(
        h('button', {
          class: 'btn btn-tiny btn-outline',
          type: 'button',
          disabled: filterState.page >= totalPages - 1,
          onclick: () => {
            filterState.page = Math.min(totalPages - 1, filterState.page + 1);
            renderCatalog();
            if (grid) grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
          },
        }, '下一页 →'),
      );
    }
  }
}
