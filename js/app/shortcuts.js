/* 键盘快捷键解析、输入态守卫、快捷键速查表与 WCAG 2.2 AA 实时播报格式化。 */
const TYPING = new Set(['input', 'textarea', 'select']);
const RANK = { N: 0, R: 1, SR: 2, SSR: 3, UR: 4 };

export function isTypingTarget(t) {
  if (!t || typeof t !== 'object') return false;
  if (TYPING.has(String(t.tagName || '').toLowerCase()) || t.isContentEditable) return true;
  return typeof t.closest === 'function' && Boolean(t.closest('input, textarea, select, [contenteditable="true"]'));
}

export function resolveShortcut(e, s = {}) {
  if (!e) return null;
  const key = String(e.key || '');
  const code = String(e.code || '');
  const {
    view = 'home',
    activeModal = null,
    shortcutsOpen = false,
    revealing = false,
    filterPanelOpen = false,
    tooltipOpen = false,
    interactive = false,
    charShortcuts = true,
  } = s;

  if (key === 'Escape')
    return tooltipOpen
      ? 'close-tooltip'
      : revealing
        ? 'skip-ceremony'
        : activeModal
          ? 'close-modal'
          : filterPanelOpen
            ? 'close-filter'
            : null;
  if (e.altKey || e.ctrlKey || e.metaKey || isTypingTarget(e.target)) return null;
  if (charShortcuts && (key === '?' || (code === 'Slash' && e.shiftKey))) {
    return shortcutsOpen ? 'close-shortcuts' : !activeModal ? 'open-shortcuts' : null;
  }
  if ((key === 'ArrowLeft' || key === 'ArrowRight') && (activeModal === 'ten' || activeModal === 'result')) {
    return key === 'ArrowLeft' ? 'modal-prev' : 'modal-next';
  }
  if (activeModal || view !== 'home') return null;
  if (charShortcuts && key === '1' && !e.shiftKey) return 'draw-one';
  if (charShortcuts && key === '0' && !e.shiftKey) return 'draw-ten';
  if (charShortcuts && (key === 'h' || key === 'H') && !e.shiftKey) return 'open-history';
  if (charShortcuts && (key === 'd' || key === 'D') && !e.shiftKey) return 'open-details';
  if (code === 'Space' && !interactive) return 'draw-space';
  return null;
}

export function formatDrawAnnouncement(items, pool) {
  const list = Array.isArray(items) ? items : items ? [items] : [];
  if (!list.length || !pool || typeof pool.card !== 'function') return '';
  if (list.length === 1) {
    const r = list[0];
    const c = pool.card(r.id);
    if (!c) return '';
    const st = r.synth ? (r.isNew ? '合成新收录' : '合成已有') : r.isNew ? '新收录' : `重复，拆解 ${r.dust || 0} 星辰`;
    return `抽取完成：获得 ${c.rarity} 稀有度「${c.name_cn}」（${st}）`;
  }
  let best = null;
  let bestR = -1;
  let news = 0;
  let dust = 0;
  for (const r of list) {
    const c = pool.card(r.id);
    if (r.isNew) news++;
    else dust += Number(r.dust || 0);
    if (c && (RANK[c.rarity] ?? 0) > bestR) {
      bestR = RANK[c.rarity] ?? 0;
      best = c;
    }
  }
  return `抽取完成：获得 ${list.length} 张卡牌${best ? `，最高稀有度 ${best.rarity} — ${best.name_cn}` : ''}，新收录 ${news} 张，重复拆解 ${dust} 星辰`;
}

export const formatBinderAnnouncement = (shown, total) =>
  shown <= 0 ? '图鉴筛选结果：未找到匹配的符号卡' : `图鉴筛选结果：共 ${shown} 张符号卡（全图鉴 ${total} 张）`;
export const formatAudioAnnouncement = (muted) => (muted ? '音效已静音' : '音效已开启');

export function shortcutsDialogHtml(opts = {}) {
  const charShortcuts = opts.charShortcuts !== false;
  const rows = [
    [['1'], '单抽 · 主页直接撕开一包'],
    [['0'], '十连抽 · 主页直接开启十连'],
    [['D'], '主页打开基础卡池的概率与卡池详情'],
    [['Space'], '主页空白处撕开卡包'],
    [['H'], '主页打开抽卡记录弹窗'],
    [['←', '→'], '卡牌详情或十连结果中切换上一张 / 下一张'],
    [['?'], '打开或关闭键盘快捷键说明'],
    [['Esc'], '跳过抽卡演出，或关闭当前弹窗与筛选面板'],
    [['Tab'], '在弹窗与交互控件间顺序移动焦点'],
  ];
  const toggleRow = `<div class="set-row shortcut-toggle-row">
    <div class="set-row-text">
      <span class="set-row-title">单键快捷键</span>
      <span class="set-row-desc">关闭后停用 1 / 0 / D / H / ? 单键触发，避免语音输入误触</span>
    </div>
    <button class="btn tiny" id="shortcutsToggle" type="button" aria-pressed="${charShortcuts ? 'true' : 'false'}">${charShortcuts ? '开' : '关'}</button>
  </div>`;
  const statusNote = `<p class="muted shortcut-intro" id="shortcutsStatusNote"${charShortcuts ? ' hidden' : ''}>单键快捷键（1 / 0 / D / H / ?）已停用；Esc、Tab、Space 与方向键仍可正常使用。</p>`;
  return `${toggleRow}${statusNote}<p class="muted shortcut-intro">输入框聚焦时快捷键自动暂停，不会干扰搜索或存档编辑。</p><ul class="shortcut-list">${rows.map(([ks, d]) => `<li class="shortcut-row"><span class="shortcut-keys">${ks.map((k) => `<kbd class="kbd">${k}</kbd>`).join('<span class="shortcut-sep" aria-hidden="true">/</span>')}</span><span class="shortcut-desc">${d}</span></li>`).join('')}</ul>`;
}
