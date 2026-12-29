/* 概率与卡池详情弹窗：三标签（当前概率 / 卡池列表 / 规则与保底），复用共享 #dialog。 */
import { ctx } from './ctx.js';
import { $, esc, openDialog, clearDialogReturnStack } from './dom.js';
import { levelState } from './store.js';
import { openCard } from './card.js';

const Econ = window.MysticaEconomy;
const Draw = window.MysticaDraw;
const OddsReport = window.MysticaOddsReport;

const TABS = Object.freeze([
  { id: 'odds', label: '当前概率' },
  { id: 'pool', label: '卡池列表' },
  { id: 'rules', label: '规则与保底' },
]);

function capLabel(report, t) {
  const lim = OddsReport.formatPct(t.limitPct);
  if (report.poolKind === 'base') {
    if (t.rarity === 'R') return `固定 ${lim}`;
    if (t.rarity === 'N') return `随等级递减（下限 ${lim}）`;
    return `满级上限 ${lim}`;
  }
  return `满级参考 ${lim}`;
}

function renderOddsTab(report) {
  const rowsHtml = report.tiers.map(t => `<tr class="pd-row">
    <td class="pd-tier tier-${esc(t.rarity)}">${esc(t.rarity)}</td>
    <td class="pd-num pd-pct">${OddsReport.formatPct(t.pct)}</td>
    <td class="pd-num">${t.ownedCount} / ${t.total} 张</td>
    <td class="pd-num pd-cap">${esc(capLabel(report, t))}</td>
  </tr>`).join('');

  const urLabel = report.urSeen ? 'UR' : '首张 UR';
  let setBanner = '';
  if (report.setPity.eligible) {
    if (report.setPity.active) {
      setBanner = `<div class="pd-set-banner is-active"><b>成套保底已触发</b> · 仅差 ${report.setPity.missing} 张，购买本卡包必出未收录卡。</div>`;
    } else if (report.setPity.completed) {
      setBanner = `<div class="pd-set-banner is-done"><b>套系已集齐</b> · 本包全部 ${report.totalCards} 张符号已全部收录。</div>`;
    } else {
      setBanner = `<div class="pd-set-banner"><b>成套保底</b> · 当前还差 ${report.setPity.missing} 张（仅差 1–2 张时购买必出未收录卡）。</div>`;
    }
  } else if (report.isTen) {
    setBanner = '<div class="pd-set-banner"><b>十连保底</b> · 一次抽取 10 张，第 10 抽必定为 SR 或以上稀有度。</div>';
  }

  return `
    <div class="pd-table-wrap">
      <table class="pd-table" aria-label="实时稀有度概率表">
        <thead>
          <tr>
            <th scope="col">稀有度</th>
            <th scope="col" class="pd-num">实时概率</th>
            <th scope="col" class="pd-num">收录数量</th>
            <th scope="col" class="pd-num">满级参考 (Lv.${report.maxLevel})</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
    ${setBanner}
    <div class="pd-pity-box">
      <h3 class="pd-box-title">当前保底进度</h3>
      <div class="pd-pity-grid">
        <div class="pd-pity-pill">SR+ 剩 <b>${report.pityLeft.sr} / ${report.pityCaps.sr}</b> 抽</div>
        <div class="pd-pity-pill">SSR+ 剩 <b>${report.pityLeft.ssr} / ${report.pityCaps.ssr}</b> 抽</div>
        <div class="pd-pity-pill is-ur">${urLabel} 剩 <b>${report.pityLeft.ur} / ${report.pityCaps.ur}</b> 抽</div>
      </div>
    </div>
    <p class="pd-foot-note">SSR 与 UR 保底必出未收录卡；接近集齐时自动提高未收录卡权重。</p>`;
}

function renderPoolTab(report) {
  const sections = report.tiers.map(t => {
    const items = t.cards.map(c => `<button class="pd-card-item${c.owned ? ' is-owned' : ' is-unowned'}" type="button" data-pool-card="${esc(c.id)}">
      <span class="pd-card-name">${esc(c.name)}</span>
      <span class="pd-card-mark">${c.owned ? '已收' : '未收'}</span>
    </button>`).join('');
    return `<section class="pd-tier-group">
      <header class="pd-tier-head">
        <span class="pd-tier-badge tier-${esc(t.rarity)}">${esc(t.rarity)}</span>
        <span class="pd-tier-rate">${OddsReport.formatPct(t.pct)}</span>
        <span class="pd-tier-count">已收 ${t.ownedCount} / ${t.total}</span>
      </header>
      <div class="pd-card-grid">${items}</div>
    </section>`;
  }).join('');

  return `<p class="pd-pool-summary">本卡池共 <b>${report.totalCards}</b> 张符号 · 已收录 <b>${report.ownedCards}</b> / ${report.totalCards}（点击条目查看详情）</p>
    <div class="pd-pool-scroll">${sections}</div>`;
}

function renderRulesTab(report) {
  const biasRows = report.tiers.map(t => {
    const startText = `${Math.round(t.biasStart * 100)}%`;
    const maxText = `${Math.round(t.biasMax * 100)}%`;
    const ownedPct = `${Math.round(t.ownedRatio * 100)}%`;
    const liveText = t.missingCount === 0
      ? '已全收'
      : (t.biasChance > 0 ? OddsReport.formatPct(t.biasChance * 100, 1) : '未触发');
    return `<tr>
      <td class="pd-tier tier-${esc(t.rarity)}">${esc(t.rarity)}</td>
      <td class="pd-num">${startText}</td>
      <td class="pd-num">${maxText}</td>
      <td class="pd-num">${t.ownedCount}/${t.total} (${ownedPct})</td>
      <td class="pd-num pd-pct">${liveText}</td>
    </tr>`;
  }).join('');

  const setRuleExtra = report.setPity.eligible
    ? (report.setPity.active
      ? `（本套当前差 ${report.setPity.missing} 张，已触发）`
      : (report.setPity.completed ? '（本套系已集齐）' : `（本套当前差 ${report.setPity.missing} 张）`))
    : '';

  return `<div class="pd-rules-list">
    <section class="pd-rule-card">
      <h3 class="pd-box-title">稀有度保底与十连保底</h3>
      <ul class="pd-rule-ul">
        <li><b>SR+ 保底</b>：每 <b>${report.pityCaps.sr}</b> 抽内必出 SR 或以上（当前剩 ${report.pityLeft.sr} 抽）。</li>
        <li><b>SSR+ 保底</b>：每 <b>${report.pityCaps.ssr}</b> 抽内必出 SSR 或以上，触发时同档必出未收录卡（当前剩 ${report.pityLeft.ssr} 抽）。</li>
        <li><b>UR 保底</b>：首次 <b>${report.pityCaps.urFirst}</b> 抽、之后每 <b>${report.pityCaps.urStandard}</b> 抽必出 UR，触发时必出未收录卡（当前剩 ${report.pityLeft.ur} 抽）。</li>
        <li><b>十连保底</b>：十连抽的第 10 抽必定为 SR 或以上。</li>
      </ul>
    </section>
    <section class="pd-rule-card">
      <h3 class="pd-box-title">成套保底</h3>
      <p class="pd-rule-p">市场成套卡包在仅差 <b>1–2</b> 张未收录卡时，购买该套卡包 <b>100% 必出缺卡</b>${esc(setRuleExtra)}。</p>
    </section>
    <section class="pd-rule-card">
      <h3 class="pd-box-title">同档防重复偏置（长尾保护）</h3>
      <p class="pd-rule-p">当某档在本包内的收录比例达到阈值后，抽到重复卡时会按递增概率重抽为同档、同包内的未收录卡（绝不跨档或跨包）。</p>
      <div class="pd-table-wrap">
        <table class="pd-table pd-bias-table" aria-label="同档防重复偏置表">
          <thead>
            <tr>
              <th scope="col">档位</th>
              <th scope="col" class="pd-num">阈值</th>
              <th scope="col" class="pd-num">上限</th>
              <th scope="col" class="pd-num">当前收录</th>
              <th scope="col" class="pd-num">当前重抽</th>
            </tr>
          </thead>
          <tbody>${biasRows}</tbody>
        </table>
      </div>
    </section>
  </div>`;
}

export function renderPackDetailsMarkup(report, activeTab = 'odds', deferPool = false) {
  const tabsHtml = TABS.map(tab => {
    const selected = tab.id === activeTab;
    return `<button class="pd-tab${selected ? ' is-active' : ''}" id="pdTab-${tab.id}" type="button" role="tab" aria-selected="${selected ? 'true' : 'false'}" aria-controls="pdPanel-${tab.id}" tabindex="${selected ? '0' : '-1'}" data-pd-tab="${tab.id}">${tab.label}</button>`;
  }).join('');

  const poolHtml = deferPool && activeTab !== 'pool' ? '' : renderPoolTab(report);

  return `<div class="pd-wrap">
    <div class="pd-meta">
      <span class="pd-lv-pill">Lv.${report.level} 实时概率</span>
      <span class="pd-meta-count">已收 ${report.ownedCards} / ${report.totalCards} 张</span>
    </div>
    <div class="pd-tablist" role="tablist" aria-label="卡池详情分页">${tabsHtml}</div>
    <div class="pd-panel" id="pdPanel-odds" role="tabpanel" aria-labelledby="pdTab-odds"${activeTab === 'odds' ? '' : ' hidden'}>${renderOddsTab(report)}</div>
    <div class="pd-panel" id="pdPanel-pool" role="tabpanel" aria-labelledby="pdTab-pool"${activeTab === 'pool' ? '' : ' hidden'}>${poolHtml}</div>
    <div class="pd-panel" id="pdPanel-rules" role="tabpanel" aria-labelledby="pdTab-rules"${activeTab === 'rules' ? '' : ' hidden'}>${renderRulesTab(report)}</div>
  </div>`;
}

export function openPackDetails(kind = 'base', opts = {}) {
  const pool = ctx.pool;
  const save = ctx.save;
  if (!pool || !save) return null;

  const initialTab = TABS.some(t => t.id === opts.tab) ? opts.tab : 'odds';
  const report = OddsReport.buildPackReport(pool, Econ, Draw, {
    kind,
    level: levelState().level,
    pity: save.pity,
    owned: save.cards,
  });

  const title = `${report.packName} · 概率与卡池`;
  const dlg = $('dialog');
  if (!opts.restoring) clearDialogReturnStack();
  if (dlg && dlg.dataset) {
    delete dlg.dataset.inspCard;
    delete dlg.dataset.shortcutsDialog;
  }

  openDialog(title, renderPackDetailsMarkup(report, initialTab, true));

  const body = $('dialogBody');
  if (!body || typeof body.querySelectorAll !== 'function') return report;

  const tabBtns = [...body.querySelectorAll('[role="tab"]')];
  const panels = new Map(TABS.map(t => [t.id, $(`pdPanel-${t.id}`)]));
  const allPackIds = report.tiers.flatMap(t => t.cards.map(c => c.id));
  let currentTab = initialTab;
  let poolRendered = initialTab === 'pool';

  const ensurePoolRendered = () => {
    if (poolRendered) return;
    const panel = panels.get('pool');
    if (panel) panel.innerHTML = renderPoolTab(report);
    poolRendered = true;
  };

  const activateTab = (tabId, focusTab = false) => {
    currentTab = tabId;
    if (tabId === 'pool') ensurePoolRendered();
    for (const btn of tabBtns) {
      const on = btn.dataset.pdTab === tabId;
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.setAttribute('tabindex', on ? '0' : '-1');
      if (btn.classList) btn.classList.toggle('is-active', on);
      if (on && focusTab && typeof btn.focus === 'function') {
        try { btn.focus({ preventScroll: true }); } catch {}
      }
    }
    for (const [id, panel] of panels) {
      if (panel) panel.hidden = id !== tabId;
    }
  };

  for (const btn of tabBtns) {
    btn.onclick = () => activateTab(btn.dataset.pdTab, false);
  }

  const tablist = body.querySelector('[role="tablist"]');
  if (tablist && typeof tablist.addEventListener === 'function') {
    tablist.addEventListener('keydown', e => {
      const curIdx = tabBtns.indexOf(document.activeElement);
      if (curIdx < 0) return;
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (curIdx + 1) % tabBtns.length;
      else if (e.key === 'ArrowLeft') nextIdx = (curIdx - 1 + tabBtns.length) % tabBtns.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = tabBtns.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        activateTab(tabBtns[nextIdx].dataset.pdTab, true);
      }
    });
  }

  const poolPanel = panels.get('pool');
  if (poolPanel && typeof poolPanel.addEventListener === 'function') {
    poolPanel.addEventListener('click', e => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-pool-card]') : null;
      if (btn && btn.dataset && btn.dataset.poolCard) {
        const cardId = btn.dataset.poolCard;
        const savedTab = currentTab;
        openCard(cardId, {
          list: allPackIds,
          inPlace: true,
          history: 'none',
          returnTo: {
            label: `返回${report.packName}`,
            restore: () => openPackDetails(kind, { tab: savedTab, focusCard: cardId, restoring: true }),
          },
        });
      }
    });
  }

  if (opts.focusCard && poolPanel && typeof poolPanel.querySelector === 'function') {
    const escCss = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape
      : s => String(s).replace(/["\\]/g, '\\$&');
    const target = poolPanel.querySelector(`[data-pool-card="${escCss(opts.focusCard)}"]`);
    if (target && typeof target.focus === 'function') {
      try { target.focus({ preventScroll: true }); } catch {}
    }
  }

  return report;
}
