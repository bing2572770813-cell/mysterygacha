/* 秘典索引与线索录（Grimoire Index & Clue Archive）：零 innerHTML、零稀有度，
   支持「全部图版 / 已批注 / 已书签 / 线索录」快捷切换、八分册筛选、搜索与线索取至案头。 */
import { ctx } from '../ctx.js';
import { $, h } from '../dom.js';
import { hayOf, folioCode, clueOf } from '../entries.js';
import { openCard } from '../card.js';
import { annotatedIds, getNote } from '../store.js';

const Face = window.MysticaFace;
const pool = ctx.pool;
const data = ctx.data;

export const bstate = { tab: 'all', volume: '', status: '', page: 0, sig: '' };
const PAGE_SIZE = 36;
const SEARCH_DEBOUNCE_MS = 100;

const VOLUMES = [
  { id: 'cn', name: '中国册', sets: ['set-hexagrams', 'set-taoist'] },
  { id: 'eu', name: '欧洲册', sets: ['set-alchemy', 'set-metals', 'set-tarot', 'set-kabbalah', 'set-goetia'] },
  { id: 'north', name: '北陆册', sets: ['set-runes', 'set-norse', 'set-ogham', 'set-celtic'] },
  { id: 'med', name: '地中海册', sets: ['set-egypt', 'set-mesopotamia', 'set-slavic'] },
  { id: 'asia', name: '亚洲册', sets: ['set-mantra', 'set-eastasia'] },
  { id: 'amer', name: '新大陆册', sets: ['set-mesoamerica', 'set-polynesia', 'set-inuit'] },
  { id: 'afr', name: '非洲册', sets: ['set-africa'] },
  { id: 'misc', name: '散见册', sets: ['set-misc'] },
];

let searchTimer = 0;

function scheduleSearchRender() {
  const input = $('search');
  const val = input ? input.value : '';
  if (searchTimer) { clearTimeout(searchTimer); searchTimer = 0; }
  bstate.page = 0;
  if (!val) { renderBinder(); return; }
  searchTimer = setTimeout(() => { searchTimer = 0; renderBinder(); }, SEARCH_DEBOUNCE_MS);
}

function renderVolumes(discoveredCount) {
  const row = $('volumeRow');
  if (!row) return;
  const save = ctx.save;
  const count = id => {
    if (!id) return [discoveredCount, pool.size];
    const v = VOLUMES.find(x => x.id === id);
    const ids = v.sets.flatMap(s => pool.set(s)?.ids || []);
    let hit = 0;
    for (const x of ids) if (save.cards[x]) hit++;
    return [hit, ids.length];
  };
  const items = [['', '全册'], ...VOLUMES.map(v => [v.id, v.name])];
  row.replaceChildren(...items.map(([id, name]) => {
    const [a, b] = count(id);
    const on = bstate.volume === id;
    return h('button', {
      class: on ? 'volume is-on' : 'volume',
      type: 'button',
      dataset: { vol: id },
      'aria-pressed': on ? 'true' : 'false',
      onClick: () => { bstate.volume = id; bstate.page = 0; renderBinder(); },
    },
      h('span', { class: 'volume-name', text: name }),
      h('span', { class: 'volume-count', text: `${a}/${b}` }),
    );
  }));
}

function renderPager(pages, totalCount) {
  const nav = $('binderPager');
  if (!nav) return;
  if (pages <= 1) { nav.hidden = true; return; }
  nav.hidden = false;
  const start = bstate.page * PAGE_SIZE + 1;
  const end = Math.min(totalCount, (bstate.page + 1) * PAGE_SIZE);
  nav.replaceChildren(
    h('button', {
      class: 'pager-btn',
      type: 'button',
      disabled: bstate.page === 0,
      text: '上一页',
      onClick: () => { bstate.page = Math.max(0, bstate.page - 1); renderBinder(); },
    }),
    h('span', { class: 'pager-info', 'aria-live': 'polite', text: `${bstate.page + 1} / ${pages} · ${start}–${end}` }),
    h('button', {
      class: 'pager-btn',
      type: 'button',
      disabled: bstate.page >= pages - 1,
      text: '下一页',
      onClick: () => { bstate.page += 1; renderBinder(); },
    }),
  );
}

function buildIndexCard(c, { discovered, fav, note }, navList) {
  const code = folioCode(c);
  if (!discovered) {
    return h('article', { class: 'idx-card is-clue', dataset: { card: c.id } },
      h('div', { class: 'idx-clue-top' },
        h('span', { class: 'idx-folio', text: code }),
        h('span', { class: 'idx-seal-tag', text: '未启封线索' }),
      ),
      h('div', { class: 'idx-clue-emblem', 'aria-hidden': 'true', text: '✧' }),
      h('p', { class: 'idx-clue-text', text: clueOf(c) }),
      h('button', {
        class: 'btn tiny idx-summon-btn',
        type: 'button',
        text: '取至案头启封',
        onClick: () => {
          if (typeof ctx.summonCard === 'function') ctx.summonCard(c.id);
        },
      }),
    );
  }

  const faceNode = Face && typeof Face.faceElement === 'function'
    ? Face.faceElement(c, { size: 96 })
    : h('div', { class: 'glyph glyph-text', text: c.glyph || '' });

  return h('button', {
    class: `idx-card is-discovered${fav ? ' is-fav' : ''}${note ? ' is-noted' : ''}`,
    type: 'button',
    dataset: { card: c.id },
    'aria-label': `${c.name_cn}，${c.tradition}${note ? '，有手札批注' : ''}`,
    onClick: () => openCard(c.id, { list: navList }),
  },
    h('span', { class: 'idx-card-top' },
      h('span', { class: 'idx-folio', text: code }),
      h('span', { class: 'idx-badges' },
        note ? h('span', { class: 'idx-badge-note', title: '已有手札批注', text: '注' }) : null,
        fav ? h('span', { class: 'idx-badge-fav', title: '已加书签', text: '★' }) : null,
      ),
    ),
    h('span', { class: 'idx-face', 'aria-hidden': 'true' }, faceNode),
    h('span', { class: 'idx-name', text: c.name_cn }),
    h('span', { class: 'idx-trad', text: c.tradition }),
    note ? h('span', { class: 'idx-note-snippet', text: note.slice(0, 28) }) : null,
  );
}

export function renderBinder() {
  const save = ctx.save;
  const discoveredCount = Object.keys(save.cards).length;
  const notedSet = new Set(annotatedIds());
  const favSet = new Set(save.fav);

  const system = $('filterSystem')?.value || '';
  const element = $('filterElement')?.value || '';
  const statusSel = $('filterStatus')?.value || bstate.status;
  const rawQuery = $('search')?.value || '';
  const q = rawQuery.trim().toLowerCase();

  const vol = VOLUMES.find(v => v.id === bstate.volume);
  const volSets = vol ? new Set(vol.sets) : null;

  const list = data.cards.filter(c => {
    const isDisc = Boolean(save.cards[c.id]);
    const isNoted = notedSet.has(c.id);
    if (volSets && !volSets.has(c.set)) return false;
    if (bstate.tab === 'noted' && !isNoted) return false;
    if (bstate.tab === 'fav' && !favSet.has(c.id)) return false;
    if (bstate.tab === 'clues' && isDisc) return false;
    if (statusSel === 'discovered' && !isDisc) return false;
    if (statusSel === 'clues' && isDisc) return false;
    if (statusSel === 'noted' && !isNoted) return false;
    if (system && c.system !== system) return false;
    if (element && c.element !== element) return false;
    if (q) {
      const noteText = getNote(c.id).toLowerCase();
      if (!hayOf(c).includes(q) && !noteText.includes(q)) return false;
    }
    return true;
  });

  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  if (bstate.page >= pages) bstate.page = pages - 1;
  const pageList = list.slice(bstate.page * PAGE_SIZE, (bstate.page + 1) * PAGE_SIZE);
  const discoveredNav = list.filter(c => Boolean(save.cards[c.id])).map(c => c.id);

  renderVolumes(discoveredCount);

  const tabMap = [
    ['tabAll', 'all'],
    ['tabNoted', 'noted'],
    ['tabFav', 'fav'],
    ['tabClues', 'clues'],
  ];
  for (const [id, key] of tabMap) {
    const el = $(id);
    if (el) {
      el.classList.toggle('is-on', bstate.tab === key);
      el.setAttribute('aria-pressed', bstate.tab === key ? 'true' : 'false');
    }
  }
  const notedTab = $('tabNoted');
  if (notedTab) notedTab.textContent = `已批注 (${notedSet.size})`;

  const statsEl = $('binderStats');
  if (statsEl) {
    const pct = Math.floor((discoveredCount / pool.size) * 100);
    statsEl.textContent = `全典 ${pool.size} 版 · 已启封 ${discoveredCount} 版（${pct}%）· 批注 ${notedSet.size} 条 · 未启封线索 ${pool.size - discoveredCount} 条`;
  }
  const countEl = $('binderCount');
  if (countEl) {
    countEl.textContent = `当前检索 ${list.length} / ${pool.size} 版`;
  }

  const grid = $('binderGrid');
  if (grid) {
    grid.replaceChildren(...pageList.map(c => buildIndexCard(c, {
      discovered: Boolean(save.cards[c.id]),
      fav: favSet.has(c.id),
      note: getNote(c.id),
    }, discoveredNav)));
  }

  const empty = $('binderEmpty');
  if (empty) {
    empty.hidden = list.length > 0;
    empty.textContent = bstate.tab === 'noted'
      ? '尚未写下任何手札批注 · 在案头翻开图版即可落笔'
      : bstate.tab === 'fav'
        ? '尚未夹入书签 · 在图版详情中点击「加入书签」'
        : bstate.tab === 'clues'
          ? '当前筛选范围内已全部启封'
          : '未检索到符合条件的图版';
  }
  renderPager(pages, list.length);
}

export function fillFilters() {
  const systems = [...new Set(data.cards.map(c => c.system))];
  const elements = [...new Set(data.cards.map(c => c.element).filter(e => e && e !== '—'))];
  const sysEl = $('filterSystem');
  if (sysEl) {
    sysEl.replaceChildren(
      h('option', { value: '', text: '全部符号体系' }),
      ...systems.map(s => h('option', { value: s, text: s })),
    );
  }
  const elemEl = $('filterElement');
  if (elemEl) {
    elemEl.replaceChildren(
      h('option', { value: '', text: '全部元素象' }),
      ...elements.map(e => h('option', { value: e, text: e })),
    );
  }
  const statusEl = $('filterStatus');
  if (statusEl) {
    statusEl.replaceChildren(
      h('option', { value: '', text: '全部状态' }),
      h('option', { value: 'discovered', text: '已启封' }),
      h('option', { value: 'clues', text: '未启封线索' }),
      h('option', { value: 'noted', text: '已批注' }),
    );
    statusEl.onchange = () => { bstate.status = statusEl.value; bstate.page = 0; renderBinder(); };
  }
  const searchEl = $('search');
  if (searchEl) searchEl.oninput = scheduleSearchRender;
}
