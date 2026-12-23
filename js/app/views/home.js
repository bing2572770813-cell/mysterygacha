/* 首页与进度概览：资源条、等级宝箱、收集统计、最近收录。 */
import { ctx } from './../ctx.js';
import { OFF_TROPHIES } from './../features.js';
import { $, esc, fmt, toast } from './../dom.js';
import { persist, levelState, stats, freshAnalytics, HIGH_PITY_LIMIT } from './../store.js';
import { openCard } from './../card.js';
import { pityLine } from './../pull.js';

const Econ = window.MysticaEconomy;
const Trophy = window.MysticaTrophy;
const Face = window.MysticaFace;
const OFF_T = new Set(OFF_TROPHIES);
const pool = ctx.pool;
const renderAll = () => ctx.renderAll();

let lastHomeSig = '';

const TIER_ORDER = [4, 3, 2, 1, 0];

export function pityPillTone(tier, pity) {
  const cap = tier === 'UR' ? Econ.PITY.ur : Econ.PITY.ssr;
  const ratio = cap > 0 ? pity / cap : 1;
  if (ratio <= 0.45) return 'early';
  if (ratio <= 0.80) return 'mid';
  return 'late';
}

export function formatAvgPity(sum, hits) {
  if (!Number.isFinite(hits) || hits <= 0 || !Number.isFinite(sum) || sum <= 0) return '—';
  return `${(sum / hits).toFixed(1)} 抽`;
}

function renderPullAnalytics(el, save, ls) {
  if (!el) return;
  const an = save.analytics || freshAnalytics();
  const pity = save.pity || Econ.newPity();
  const totalPulls = save.pulls || 0;
  const tracked = an.trackedPulls || 0;
  const odds = Econ.levelOdds(ls.level);

  const legacyNote = tracked < totalPulls
    ? `<p class="analytics-note">${tracked === 0
      ? `历史存档共 ${esc(fmt(totalPulls))} 抽；实测概率与保底统计自本次更新后开始记录。`
      : `历史存档共 ${esc(fmt(totalPulls))} 抽；以下概率与保底统计基于更新后记录的 ${esc(fmt(tracked))} 抽。`}</p>`
    : '';

  const rowsHtml = TIER_ORDER.map(idx => {
    const name = Econ.TIER_NAMES[idx];
    const count = (an.tierCounts && an.tierCounts[idx]) || 0;
    const obs = tracked > 0 ? `${((count / tracked) * 100).toFixed(1)}%` : '—';
    const exp = `${odds[idx].toFixed(1)}%`;
    const avg = idx === 4
      ? formatAvgPity(an.pitySums?.ur, an.pityHits?.ur)
      : (idx === 3
        ? formatAvgPity(an.pitySums?.ssr, an.pityHits?.ssr)
        : (idx === 2 ? formatAvgPity(an.pitySums?.sr, an.pityHits?.sr) : '—'));
    return `<tr>
      <td class="analytics-tier tier-${esc(name)}">${esc(name)}</td>
      <td class="is-num is-strong">${esc(fmt(count))}</td>
      <td class="is-num">${esc(obs)}</td>
      <td class="is-num is-muted">${esc(exp)}</td>
      <td class="is-num${avg === '—' ? ' is-muted' : ''}">${esc(avg)}</td>
    </tr>`;
  }).join('');

  const recentHits = Array.isArray(an.recentHighPity) ? an.recentHighPity : [];
  const pillsHtml = recentHits.length
    ? `<div class="pity-history-pills">${recentHits.slice().reverse().map(item => {
      const card = pool.card(item.id);
      const name = card ? card.name_cn : item.id;
      const tone = pityPillTone(item.tier, item.pity);
      return `<button class="pity-hit-pill is-${tone}" type="button" data-card="${esc(item.id)}" title="${esc(`查看「${name}」详情`)}"><span class="pity-hit-tier">${esc(item.tier)}</span><span class="pity-hit-name">${esc(name)}</span><span class="pity-hit-num">· ${item.pity} 抽</span></button>`;
    }).join('')}</div>`
    : '<p class="pity-history-empty">暂无 SSR / UR 抽卡记录，去主页撕开卡包吧。</p>';

  el.innerHTML = `<div class="analytics-summary">
      <div class="analytics-metric">
        <span class="analytics-label">总抽数</span>
        <b class="analytics-val">${esc(fmt(totalPulls))} 抽</b>
      </div>
      <div class="analytics-metric">
        <span class="analytics-label">累计消耗</span>
        <b class="analytics-val is-gold">${esc(fmt(an.stardustSpent || 0))} 星辰</b>
      </div>
      <div class="analytics-metric">
        <span class="analytics-label">当前保底</span>
        <b class="analytics-val is-pity">SR ${pity.sr}/${Econ.PITY.sr} · SSR ${pity.ssr}/${Econ.PITY.ssr} · UR ${pity.ur}/${Econ.urLimit(pity)}</b>
      </div>
    </div>
    ${legacyNote}
    <div class="analytics-table-wrap">
      <table class="analytics-table">
        <thead>
          <tr>
            <th scope="col">稀有度</th>
            <th scope="col" class="is-num">次数</th>
            <th scope="col" class="is-num">实测概率</th>
            <th scope="col" class="is-num">当前期望</th>
            <th scope="col" class="is-num">平均保底</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
    <div class="pity-history">
      <h3 class="pity-history-title">高稀有保底记录（最近 ${HIGH_PITY_LIMIT} 次 SSR / UR）</h3>
      ${pillsHtml}
    </div>`;
}

export function renderHome() {
  const save = ctx.save;
  const owned = Object.keys(save.cards);
  const an = save.analytics;
  const sig = [
    ctx.rev, save.stardust, save.exp, save.pulls, save.chestReady, save.chestValue,
    owned.length, save.fav.length, save.achieved.length,
    save.pity?.sr, save.pity?.ssr, save.pity?.ur, save.pity?.urSeen ? 1 : 0,
    an?.trackedPulls, an?.stardustSpent, an?.recentHighPity?.length,
  ].join('|');
  const recentRow = $('recentRow');
  if (recentRow && !recentRow.dataset.delegated) {
    recentRow.dataset.delegated = '1';
    recentRow.addEventListener('click', e => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-card]') : null;
      if (btn && btn.dataset.card) openCard(btn.dataset.card);
    });
  }
  const analyticsEl = $('pullAnalytics');
  if (analyticsEl && !analyticsEl.dataset.delegated) {
    analyticsEl.dataset.delegated = '1';
    analyticsEl.addEventListener('click', e => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-card]') : null;
      if (btn && btn.dataset.card) openCard(btn.dataset.card);
    });
  }
  const homeStatsEl = $('homeStats');
  if (sig === lastHomeSig && homeStatsEl && homeStatsEl.childElementCount && (!analyticsEl || analyticsEl.childElementCount)) return;
  lastHomeSig = sig;

  const ls = levelState();
  $('stardust').textContent = fmt(save.stardust);
  $('levelNum').textContent = ls.level;
  $('uniqueCount').textContent = owned.length;
  $('poolCount').textContent = pool.size;
  $('levelFill').style.width = Math.min(100, (ls.exp / ls.need) * 100) + '%';
  $('levelText').textContent = `经验 ${ls.exp} / ${ls.need}`;

  const drawTen = $('drawTen');
  if (drawTen) {
    const cost = Econ.TEN_PULL_COST;
    const lack = Math.max(0, cost - save.stardust);
    const affordable = lack === 0;
    drawTen.classList.toggle('is-unaffordable', !affordable);
    if (affordable) {
      drawTen.removeAttribute('data-unaffordable');
      drawTen.removeAttribute('title');
    } else {
      drawTen.setAttribute('data-unaffordable', 'true');
      drawTen.setAttribute('title', `星辰不足，需要 ${cost} 星辰，还差 ${lack} 星辰`);
    }
    const costEl = $('drawTenCost');
    if (costEl) {
      costEl.textContent = affordable ? `${fmt(cost)} 星辰` : `${fmt(cost)} 星辰 · 缺 ${fmt(lack)}`;
    }
  }

  const homePity = $('homePityLine');
  if (homePity) homePity.innerHTML = pityLine();

  const chestBtn = $('chestBtn');
  chestBtn.hidden = save.chestReady <= 0;
  if (save.chestReady > 0) {
    chestBtn.textContent = `领取宝箱 ×${save.chestReady}（+${fmt(save.chestValue)} 星辰）`;
  }
  if (!chestBtn.dataset.bound) {
    chestBtn.dataset.bound = '1';
    chestBtn.onclick = () => {
      const s = ctx.save;
      const n = s.chestReady, v = s.chestValue;
      s.chestReady = 0; s.chestValue = 0;
      s.stardust += v;
      persist(); renderAll(); toast(`开启 ${n} 个宝箱 +${v} 星辰`);
    };
  }

  // 进度概览
  const st = stats();
  const achievedShown = save.achieved.filter(id => !OFF_T.has(id)).length;
  const statItems = [
    ['收录', st.unique + '/' + pool.size],
    ['成套', st.setsDone + '/' + pool.sets.length],
    ['奖杯', achievedShown + '/' + (Trophy.TROPHIES.length - OFF_TROPHIES.length)],
  ];
  homeStatsEl.replaceChildren(...statItems.map(([k, v]) => {
    const row = document.createElement('div');
    row.className = 'stat';
    const label = document.createElement('span');
    label.textContent = String(k);
    const val = document.createElement('b');
    val.textContent = String(v);
    row.append(label, val);
    return row;
  }));

  // 抽卡统计
  renderPullAnalytics(analyticsEl, save, ls);

  // 最近收录
  const favSet = new Set(save.fav);
  const recent = owned.slice(-8).reverse().map(id => pool.card(id)).filter(Boolean);
  $('recentWrap').hidden = recent.length === 0;
  if (recentRow) {
    recentRow.innerHTML = recent
      .map(c => Face.miniCard(c, { owned: true, fav: favSet.has(c.id) }))
      .join('')
      .replaceAll('loading="lazy"', 'loading="eager"');
  }
}

