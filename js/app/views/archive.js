/* 进度：收集里程碑、每日委托（含全清奖励）、成套收录与体系奖杯联动。 */
import { ctx } from './../ctx.js';
import { $, esc, fmt, toast } from './../dom.js';
import { sfx } from './../sfx.js';
import { persist, levelState, ensureQuests, claimQuest, checkTrophies, todayKey, stats, freshAnalytics, HIGH_PITY_LIMIT } from './../store.js';
import { OFF_QUESTS, OFF_TROPHIES } from './../features.js';
import { COLLECTION_MILESTONES, PACK_SET_MIN_CARDS } from './../progression.js';
import { openCard } from './../card.js';

const Econ = window.MysticaEconomy;
const Quests = window.MysticaQuests;
const Trophy = window.MysticaTrophy;
const Face = window.MysticaFace;
const pool = ctx.pool;
const save = ctx.save;
const renderAll = () => ctx.renderAll();

const OFF_Q = new Set(OFF_QUESTS);
const OFF_T = new Set(OFF_TROPHIES);
const TIER_ORDER = [4, 3, 2, 1, 0];
let lastOverviewSig = '';

const TONE_CLASS = { early: 'is-early', mid: 'is-mid', late: 'is-late' };

export function pityPillTone(tier, pity, { isFirstUr = false, cap: customCap = 0 } = {}) {
  const firstUrCap = (Econ.PITY && Econ.PITY.urFirst) || 50;
  const cap = customCap > 0
    ? customCap
    : (tier === 'UR' ? (isFirstUr ? firstUrCap : Econ.PITY.ur) : Econ.PITY.ssr);
  const ratio = cap > 0 ? pity / cap : 1;
  if (ratio <= 0.45) return 'early';
  if (ratio <= 0.80) return 'mid';
  return 'late';
}

export function formatAvgPity(sum, hits) {
  if (!Number.isFinite(hits) || hits <= 0 || !Number.isFinite(sum) || sum <= 0) return '—';
  return `${(sum / hits).toFixed(1)} 抽`;
}

export function nonDrawSpendTotal(curSave) {
  const nd = curSave && curSave.nonDrawSpent;
  if (typeof nd === 'number' && Number.isFinite(nd)) return Math.max(0, Math.floor(nd));
  if (!nd || typeof nd !== 'object') return 0;
  const explicit = Number(nd.total);
  if (Number.isFinite(explicit) && explicit >= 0) return Math.floor(explicit);
  let sum = 0;
  for (const k of ['shelf', 'reroll', 'vault', 'boost', 'direct']) {
    const v = Number(nd[k]);
    if (Number.isFinite(v) && v > 0) sum += Math.floor(v);
  }
  return sum;
}

function packLabel(key, activePool = pool) {
  if (!key || key === 'base') return '基础卡包（免费单抽）';
  if (key === 'ten') return '十连抽';
  if (key === 'rare') return '稀有卡包';
  if (typeof key === 'string' && key.startsWith('set:')) {
    const id = key.slice(4);
    const s = activePool && typeof activePool.set === 'function' ? activePool.set(id) : null;
    return s && s.name ? s.name : id;
  }
  return String(key);
}

export function computePackBreakdown(curSave, activePool = pool) {
  const rows = [];
  const raw = curSave && curSave.packStats;
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).length > 0) {
    for (const [key, item] of Object.entries(raw)) {
      if (!item || typeof item !== 'object') continue;
      const pulls = Math.max(0, Math.floor(Number(item.pulls) || 0));
      if (pulls <= 0) continue;
      const spend = Math.max(0, Math.floor(Number(item.spend) || 0));
      const tiers = Array.isArray(item.tiers) ? [0, 1, 2, 3, 4].map(i => Math.max(0, Math.floor(Number(item.tiers[i]) || 0))) : [0, 0, 0, 0, 0];
      const srPlus = tiers[2] + tiers[3] + tiers[4];
      rows.push({
        key,
        label: packLabel(key, activePool),
        pulls,
        spend,
        spendKnown: true,
        tiers,
        srPlusRate: (srPlus / pulls) * 100,
        ssr: tiers[3],
        ur: tiers[4],
      });
    }
  } else if (Array.isArray(curSave && curSave.history) && curSave.history.length > 0) {
    const map = new Map();
    for (const h of curSave.history) {
      if (!h) continue;
      const key = typeof h.kind === 'string' && h.kind ? h.kind : 'base';
      const cur = map.get(key) || { pulls: 0, tiers: [0, 0, 0, 0, 0] };
      cur.pulls += 1;
      const ti = typeof h.tier === 'number' && h.tier >= 0 && h.tier < 5 ? h.tier : 0;
      cur.tiers[ti] += 1;
      map.set(key, cur);
    }
    for (const [key, item] of map) {
      const srPlus = item.tiers[2] + item.tiers[3] + item.tiers[4];
      rows.push({
        key,
        label: packLabel(key, activePool),
        pulls: item.pulls,
        spend: 0,
        spendKnown: key === 'base',
        tiers: item.tiers,
        srPlusRate: item.pulls > 0 ? (srPlus / item.pulls) * 100 : 0,
        ssr: item.tiers[3],
        ur: item.tiers[4],
      });
    }
  }
  rows.sort((a, b) => b.pulls - a.pulls || a.label.localeCompare(b.label, 'zh-CN'));
  return rows;
}

function renderPullAnalytics(el, curSave, ls) {
  if (!el) return;
  const an = curSave.analytics || freshAnalytics();
  const pity = curSave.pity || Econ.newPity();
  const totalPulls = curSave.pulls || 0;
  const tracked = an.trackedPulls || 0;
  const odds = Econ.levelOdds(ls.level);
  const drawSpent = Math.max(0, Math.floor(Number(an.stardustSpent) || 0));
  const otherSpent = nonDrawSpendTotal(curSave);
  const totalSpent = drawSpent + otherSpent;

  const legacyNote = tracked < totalPulls
    ? `<p class="analytics-note">${tracked === 0
      ? `历史累计 ${esc(fmt(totalPulls))} 抽；此前抽卡未计入分档统计，新抽卡将自动记录。`
      : `历史累计 ${esc(fmt(totalPulls))} 抽；以下分档概率与保底基于已记录的 ${esc(fmt(tracked))} 抽（早期抽卡未计入）。`}</p>`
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
  const firstUrCap = (Econ.PITY && Econ.PITY.urFirst) || 50;
  const urHitsTotal = Number(an.pityHits?.ur) || 0;
  const urRecentCount = recentHits.reduce((n, it) => n + (it && it.tier === 'UR' ? 1 : 0), 0);
  const firstUrIdx = (urHitsTotal > 0 && urHitsTotal === urRecentCount)
    ? recentHits.findIndex(it => it && it.tier === 'UR' && it.pity <= firstUrCap)
    : -1;

  const pillsHtml = recentHits.length
    ? `<div class="pity-history-pills">${recentHits.map((item, origIdx) => ({ item, origIdx })).reverse().map(({ item, origIdx }) => {
      const card = pool.card(item.id);
      const name = card ? card.name_cn : item.id;
      const isFirstUr = item.tier === 'UR' && origIdx === firstUrIdx;
      const activeCap = item.tier === 'UR' ? (isFirstUr ? firstUrCap : Econ.PITY.ur) : Econ.PITY.ssr;
      const toneCls = TONE_CLASS[pityPillTone(item.tier, item.pity, { isFirstUr })] || 'is-late';
      const tip = `查看「${name}」详情（第 ${item.pity}/${activeCap} 抽命中${isFirstUr ? ' · 首张 UR 保底 50' : ''}）`;
      return `<button class="pity-hit-pill ${toneCls}" type="button" data-card="${esc(item.id)}" title="${esc(tip)}"><span class="pity-hit-tier">${esc(item.tier)}</span><span class="pity-hit-name">${esc(name)}</span><span class="pity-hit-num">· ${item.pity} 抽</span></button>`;
    }).join('')}</div>`
    : '<p class="pity-history-empty">暂无 SSR / UR 抽卡记录，前往主页抽卡后将自动统计。</p>';

  const packRows = computePackBreakdown(curSave, pool);
  const packsHtml = packRows.length
    ? `<div class="analytics-packs">
        <h3 class="pity-history-title">分卡包统计（消耗与出率）</h3>
        <div class="analytics-table-wrap">
          <table class="analytics-table analytics-pack-table">
            <thead>
              <tr>
                <th scope="col">卡包</th>
                <th scope="col" class="is-num">抽数</th>
                <th scope="col" class="is-num">消耗</th>
                <th scope="col" class="is-num">SR+ 率</th>
                <th scope="col" class="is-num">SSR / UR</th>
              </tr>
            </thead>
            <tbody>${packRows.map(r => `<tr>
              <td class="analytics-pack-name">${esc(r.label)}</td>
              <td class="is-num is-strong">${esc(fmt(r.pulls))}</td>
              <td class="is-num${r.spend > 0 ? '' : ' is-muted'}">${r.spendKnown ? (r.spend > 0 ? `${esc(fmt(r.spend))} 星辰` : '免费') : '—'}</td>
              <td class="is-num">${r.srPlusRate.toFixed(1)}%</td>
              <td class="is-num">${r.ssr} / ${r.ur}</td>
            </tr>`).join('')}</tbody>
          </table>
        </div>
      </div>`
    : '';

  const spendBreakHtml = otherSpent > 0
    ? `<span class="analytics-sub">抽卡 ${esc(fmt(drawSpent))} · 市场/兑换 ${esc(fmt(otherSpent))}</span>`
    : '';

  el.innerHTML = `<div class="analytics-summary">
      <div class="analytics-metric">
        <span class="analytics-label">总抽数</span>
        <b class="analytics-val">${esc(fmt(totalPulls))} 抽</b>
      </div>
      <div class="analytics-metric">
        <span class="analytics-label">累计消耗</span>
        <b class="analytics-val is-gold">${esc(fmt(totalSpent))} 星辰</b>
        ${spendBreakHtml}
      </div>
      <div class="analytics-metric">
        <span class="analytics-label">当前保底</span>
        <b class="analytics-val is-pity">SR ${pity.sr}/${Econ.PITY.sr} · SSR ${pity.ssr}/${Econ.PITY.ssr} · UR ${pity.ur}/${Econ.urLimit(pity)}</b>
      </div>
    </div>
    <div class="analytics-bar">
      <span class="analytics-qualify">实测概率汇总全部卡包（含十连保底、成套保底与历史等级变动）；对比列为当前 Lv.${ls.level} 基础单抽概率。</span>
      <button class="btn tiny analytics-history-btn" type="button" data-open-history="1">查看抽卡记录</button>
    </div>
    ${legacyNote}
    <div class="analytics-table-wrap">
      <table class="analytics-table">
        <thead>
          <tr>
            <th scope="col">稀有度</th>
            <th scope="col" class="is-num">次数</th>
            <th scope="col" class="is-num">混合实测</th>
            <th scope="col" class="is-num">基础期望</th>
            <th scope="col" class="is-num">平均保底</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
    ${packsHtml}
    <div class="pity-history">
      <h3 class="pity-history-title">高稀有保底记录（最近 ${HIGH_PITY_LIMIT} 次 SSR / UR）</h3>
      ${pillsHtml}
    </div>`;
}

const justClaimed = new Set();
let claimFlashRev = 0;
let lastArchiveSig = '';
function markClaimed(key) {
  justClaimed.add(key);
  claimFlashRev++;
  setTimeout(() => {
    justClaimed.delete(key);
    claimFlashRev++;
  }, 1100);
}

function cardStateClass(key, isReady, isClaimed) {
  if (justClaimed.has(key)) return ' is-just-claimed';
  if (!isClaimed && isReady) return ' is-ready';
  return '';
}

function countClaimable(owned, total, today) {
  const msList = Array.isArray(save.milestones) ? save.milestones : [];
  const setsClaimed = Array.isArray(save.setsClaimed) ? save.setsClaimed : [];
  let count = 0;
  let totalDust = 0;

  for (const m of COLLECTION_MILESTONES) {
    const need = Math.ceil(total * m.at);
    if (owned >= need && !msList.includes(m.at)) { count += 1; totalDust += m.reward; }
  }

  const items = Array.isArray(save.quests && save.quests.items) ? save.quests.items : [];
  const qSum = Quests.summary ? Quests.summary(items, OFF_QUESTS) : { claimable: 0, allDone: false };
  for (const it of items) {
    const d = it && Quests.def(it.id);
    if (d && !OFF_Q.has(d.id) && !it.claimed && Quests.isDone(it)) {
      count += 1;
      totalDust += Number(d.reward) || 0;
    }
  }
  if (qSum.allDone && save.dailyBonusDate !== today) {
    count += 1;
    totalDust += Number(Quests.DAILY_BONUS) || 100;
  }

  for (const s of pool.sets) {
    const sOwned = s.ids.filter(id => save.cards[id]).length;
    if (sOwned === s.ids.length && !setsClaimed.includes(s.id)) {
      count += 1;
      totalDust += Number(s.reward && s.reward.stardust) || 0;
    }
  }
  return { count, totalDust };
}

function claimAllReady() {
  ensureQuests();
  if (!Array.isArray(save.milestones)) save.milestones = [];
  if (!Array.isArray(save.setsClaimed)) save.setsClaimed = [];
  const owned = Object.keys(save.cards || {}).length;
  const total = pool.size || 1;
  const today = todayKey();
  let claimedCount = 0;
  let gainedDust = 0;

  for (const m of COLLECTION_MILESTONES) {
    const need = Math.ceil(total * m.at);
    if (owned >= need && !save.milestones.includes(m.at)) {
      save.milestones.push(m.at);
      save.stardust += m.reward;
      markClaimed('ms:' + m.at);
      claimedCount += 1;
      gainedDust += m.reward;
    }
  }

  const items = Array.isArray(save.quests && save.quests.items) ? save.quests.items : [];
  for (const it of items) {
    const d = it && Quests.def(it.id);
    if (d && !OFF_Q.has(d.id) && !it.claimed && Quests.isDone(it)) {
      it.claimed = true;
      const rew = Number(d.reward) || 0;
      save.stardust += rew;
      markClaimed('q:' + d.id);
      claimedCount += 1;
      gainedDust += rew;
    }
  }

  const qSum = Quests.summary ? Quests.summary(items, OFF_QUESTS) : { allDone: false };
  if (qSum.allDone && save.dailyBonusDate !== today) {
    const bonus = Number(Quests.DAILY_BONUS) || 100;
    save.dailyBonusDate = today;
    save.stardust += bonus;
    markClaimed('daily-bonus');
    claimedCount += 1;
    gainedDust += bonus;
  }

  for (const s of pool.sets) {
    if (!save.setsClaimed.includes(s.id) && s.ids.every(id => save.cards[id])) {
      save.setsClaimed.push(s.id);
      const dust = Number(s.reward && s.reward.stardust) || 0;
      save.stardust += dust;
      markClaimed('set:' + s.id);
      claimedCount += 1;
      gainedDust += dust;
    }
  }

  if (claimedCount <= 0) return;
  checkTrophies();
  sfx.complete();
  persist();
  renderAll();
  toast(`已一键领取 ${claimedCount} 项奖励 · +${fmt(gainedDust)} 星辰`);
}

function renderQuests() {
  ensureQuests();
  const el2 = $('questList');
  if (!el2) return;
  const today = todayKey();
  const items = Array.isArray(save.quests && save.quests.items) ? save.quests.items : [];
  const qSum = Quests.summary
    ? Quests.summary(items, OFF_QUESTS)
    : { total: items.length, done: 0, claimed: 0, claimable: 0, allDone: false };
  const bonusReward = Number(Quests.DAILY_BONUS) || 100;
  const bonusClaimed = save.dailyBonusDate === today;
  const bonusReady = qSum.allDone && !bonusClaimed;
  const bonusPct = qSum.total > 0 ? Math.round((qSum.done / qSum.total) * 100) : 0;

  const summaryHtml = `<div class="quest-summary${cardStateClass('daily-bonus', bonusReady, bonusClaimed)}">
    <div class="quest-summary-main">
      <div class="quest-summary-head">
        <b>每日全清奖励</b>
        <span>今日完成 ${qSum.done} / ${qSum.total}</span>
      </div>
      <div class="quest-bar quest-summary-bar" role="progressbar" aria-label="每日委托全清进度" aria-valuenow="${qSum.done}" aria-valuemin="0" aria-valuemax="${Math.max(1, qSum.total)}"><i style="width:${bonusPct}%"></i></div>
    </div>
    <button class="btn quest-summary-btn${bonusReady ? ' primary' : ''}" type="button" id="claimDailyBonus" ${bonusReady ? '' : 'disabled'}>${bonusClaimed ? '今日已领取' : (bonusReady ? `领取 +${bonusReward} 星辰` : `全清 +${bonusReward} 星辰`)}</button>
  </div>`;

  const rowsHtml = items.map(item => {
    const def = Quests.def(item.id);
    if (!def || OFF_Q.has(def.id)) return '';
    const progress = Number.isFinite(Number(item.progress)) ? Math.max(0, Number(item.progress)) : 0;
    const target = Number.isFinite(Number(def.target)) && Number(def.target) > 0 ? Number(def.target) : 1;
    const done = progress >= target;
    const ready = done && !item.claimed;
    const pct = Math.max(0, Math.min(100, Math.round((progress / target) * 100)));
    const reward = Number(def.reward) || 0;
    const flashKey = 'q:' + def.id;
    const stateCls = cardStateClass(flashKey, ready, item.claimed);
    const badge = def.category
      ? `<span class="quest-cat">${esc(def.category)}</span>`
      : '';
    const descHtml = def.desc
      ? `<p class="quest-desc">${esc(def.desc)}</p>`
      : '';
    const btnText = item.claimed
      ? (justClaimed.has(flashKey) ? '已到账 ✓' : '已领取')
      : (ready ? `领取 +${reward} 星辰` : '进行中');

    return `<div class="quest${item.claimed ? ' is-claimed' : ''}${stateCls}">
      <div class="quest-head">
        <span class="quest-name">${badge}${esc(def.name)}</span>
        <span class="quest-count">${progress} / ${target}</span>
      </div>
      ${descHtml}
      <div class="quest-bar" role="progressbar" aria-label="${esc(def.name)}进度" aria-valuenow="${Math.min(progress, target)}" aria-valuemin="0" aria-valuemax="${target}"><i style="width:${pct}%"></i></div>
      <div class="quest-foot">
        <span class="quest-reward">奖励 +${reward} 星辰${ready ? ' · 可领取' : ''}</span>
        <button class="btn${ready ? ' primary' : ''}" type="button" data-quest="${esc(def.id)}" ${ready ? '' : 'disabled'}>${esc(btnText)}</button>
      </div>
    </div>`;
  }).join('');

  el2.innerHTML = summaryHtml + rowsHtml;

  const bonusBtn = $('claimDailyBonus');
  if (bonusBtn) {
    bonusBtn.onclick = () => {
      const curToday = todayKey();
      const curSum = Quests.summary ? Quests.summary(save.quests && save.quests.items, OFF_QUESTS) : { allDone: false };
      if (!curSum.allDone || save.dailyBonusDate === curToday) return;
      save.dailyBonusDate = curToday;
      save.stardust += bonusReward;
      markClaimed('daily-bonus');
      sfx.complete();
      persist();
      renderAll();
      toast(`每日委托全清奖励 · +${bonusReward} 星辰`);
    };
  }

  el2.querySelectorAll('[data-quest]').forEach(b => {
    b.onclick = () => {
      const id = b.dataset.quest;
      markClaimed('q:' + id);
      claimQuest(id);
    };
  });
}

function renderMilestones() {
  const el2 = $('milestoneList');
  if (!el2) return;
  if (!Array.isArray(save.milestones)) save.milestones = [];
  const owned = Object.keys(save.cards || {}).length;
  const total = pool.size || 1;
  const overallPct = Math.max(0, Math.min(100, Math.round((owned / total) * 100)));
  const today = todayKey();
  const pending = countClaimable(owned, total, today);
  const pendingCount = pending.count;
  const nextMs = COLLECTION_MILESTONES.find(m => !save.milestones.includes(m.at));
  const nextNeed = nextMs ? Math.ceil(total * nextMs.at) : total;
  const nextHint = nextMs
    ? (owned >= nextNeed
      ? `「${nextMs.name}」已达成，可立即领取 +${nextMs.reward} 星辰`
      : `距下一里程碑「${nextMs.name}」还差 ${nextNeed - owned} 张（+${nextMs.reward} 星辰）`)
    : '已达成全部图鉴收集里程碑';

  const claimAllHtml = pendingCount >= 2
    ? `<button class="btn primary claim-all-btn" type="button" id="claimAllArchive">一键领取 ${pendingCount} 项（+${fmt(pending.totalDust)} 星辰）</button>`
    : `<span class="ms-status${pendingCount > 0 ? ' is-accent' : ''}" role="status" aria-live="polite">${pendingCount > 0 ? `有 ${pendingCount} 项奖励可领取` : '暂无待领奖励'}</span>`;

  const overviewHtml = `<div class="ms-overview${pendingCount > 0 ? ' is-ready' : ''}">
    <div class="ms-overview-head">
      <span class="ms-overview-title">图鉴总进度 · <span class="is-gold tnum">${owned} / ${total}</span>（${overallPct}%）</span>
      ${claimAllHtml}
    </div>
    <div class="ms-bar ms-overview-bar" role="progressbar" aria-label="图鉴总收集进度" aria-valuenow="${owned}" aria-valuemin="0" aria-valuemax="${total}"><i style="width:${overallPct}%"></i></div>
    <div class="ms-overview-hint">${esc(nextHint)}</div>
  </div>`;

  const cardsHtml = COLLECTION_MILESTONES.map(m => {
    const need = Math.ceil(total * m.at);
    const done = owned >= need;
    const claimed = save.milestones.includes(m.at);
    const ready = done && !claimed;
    const pct = Math.max(0, Math.min(100, Math.round((owned / need) * 100)));
    const flashKey = 'ms:' + m.at;
    const stateCls = cardStateClass(flashKey, ready, claimed);
    const btnText = claimed
      ? (justClaimed.has(flashKey) ? '已到账 ✓' : '已领取')
      : (ready ? `领取 +${m.reward}` : `+${m.reward} 星辰`);

    return `<div class="milestone${claimed ? ' is-claimed' : ''}${stateCls}">
      <div class="ms-head"><span>${esc(m.name)}</span><b>${Math.round(m.at * 100)}%</b></div>
      <div class="ms-bar" role="progressbar" aria-label="${esc(m.name)}里程碑进度" aria-valuenow="${Math.min(owned, need)}" aria-valuemin="0" aria-valuemax="${need}"><i style="width:${pct}%"></i></div>
      <div class="ms-foot">
        <span class="ms-count">${Math.min(owned, need)} / ${need}</span>
        <button class="btn${ready ? ' primary' : ''}" type="button" data-ms="${esc(m.at)}" ${ready ? '' : 'disabled'}>${esc(btnText)}</button>
      </div>
    </div>`;
  }).join('');

  el2.innerHTML = overviewHtml + cardsHtml;
  const claimAllBtn = $('claimAllArchive');
  if (claimAllBtn) claimAllBtn.onclick = claimAllReady;
  el2.querySelectorAll('[data-ms]').forEach(b => {
    b.onclick = () => {
      const at = Number(b.dataset.ms);
      const m = COLLECTION_MILESTONES.find(x => x.at === at);
      if (!m || save.milestones.includes(at)) return;
      if (Object.keys(save.cards || {}).length < Math.ceil(pool.size * at)) return;
      save.milestones.push(at);
      save.stardust += m.reward;
      markClaimed('ms:' + at);
      sfx.complete();
      persist();
      renderAll();
      toast(`里程碑达成：${m.name} · +${fmt(m.reward)} 星辰`);
    };
  });
}

function renderArchiveOverview() {
  const curSave = ctx.save;
  const owned = Object.keys(curSave.cards || {});
  const an = curSave.analytics;
  const recentRow = $('recentRow');
  if (recentRow && !recentRow.dataset.delegated) {
    recentRow.dataset.delegated = '1';
    recentRow.addEventListener('click', e => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-card]') : null;
      if (btn && btn.dataset.card) openCard(btn.dataset.card);
    });
  }
  const chestBtn = $('chestBtn');
  if (chestBtn && !chestBtn.dataset.bound) {
    chestBtn.dataset.bound = '1';
    chestBtn.onclick = () => {
      const s = ctx.save;
      const n = s.chestReady, v = s.chestValue;
      if (n <= 0) return;
      s.chestReady = 0; s.chestValue = 0;
      s.stardust += v;
      persist(); renderAll(); toast(`开启 ${n} 个宝箱 +${v} 星辰`);
    };
  }
  const analyticsEl = $('pullAnalytics');
  if (analyticsEl && !analyticsEl.dataset.delegated) {
    analyticsEl.dataset.delegated = '1';
    analyticsEl.addEventListener('click', e => {
      const histBtn = e.target && e.target.closest ? e.target.closest('[data-open-history]') : null;
      if (histBtn) {
        if (typeof ctx.openHistory === 'function') ctx.openHistory();
        return;
      }
      const btn = e.target && e.target.closest ? e.target.closest('[data-card]') : null;
      if (btn && btn.dataset.card) openCard(btn.dataset.card);
    });
  }
  const homeStatsEl = $('homeStats');
  const sig = [
    ctx.rev, curSave.exp, curSave.chestReady, curSave.chestValue, curSave.pulls,
    owned.length, curSave.fav.length, curSave.achieved.length,
    owned.slice(-8).join(','),
    curSave.pity?.sr, curSave.pity?.ssr, curSave.pity?.ur, curSave.pity?.urSeen ? 1 : 0,
    an?.trackedPulls, an?.stardustSpent, an?.recentHighPity?.length,
    nonDrawSpendTotal(curSave),
    curSave.packStats ? Object.keys(curSave.packStats).length : 0,
    Array.isArray(curSave.history) ? curSave.history.length : 0,
  ].join('|');
  if (sig === lastOverviewSig && homeStatsEl && homeStatsEl.childElementCount && (!analyticsEl || analyticsEl.childElementCount)) return;
  lastOverviewSig = sig;

  const ls = levelState();
  const levelNum = $('levelNum');
  if (levelNum) levelNum.textContent = ls.level;
  const levelFill = $('levelFill');
  if (levelFill) levelFill.style.width = Math.min(100, (ls.exp / ls.need) * 100) + '%';
  const levelText = $('levelText');
  if (levelText) levelText.textContent = `经验 ${ls.exp} / ${ls.need}`;
  if (chestBtn) {
    chestBtn.hidden = curSave.chestReady <= 0;
    if (curSave.chestReady > 0) {
      chestBtn.textContent = `领取宝箱 ×${curSave.chestReady}（+${fmt(curSave.chestValue)} 星辰）`;
    }
  }

  if (homeStatsEl) {
    const st = stats();
    const achievedShown = curSave.achieved.filter(id => !OFF_T.has(id)).length;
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
  }

  renderPullAnalytics(analyticsEl, curSave, levelState());

  const favSet = new Set(curSave.fav);
  const recent = owned.slice(-8).reverse().map(id => pool.card(id)).filter(Boolean);
  const recentWrap = $('recentWrap');
  if (recentWrap) recentWrap.hidden = recent.length === 0;
  if (recentRow) {
    recentRow.innerHTML = recent
      .map(c => Face.miniCard(c, { owned: true, fav: favSet.has(c.id) }))
      .join('');
  }
}

export function renderArchive() {
  renderArchiveOverview();
  ensureQuests();
  const setList = $('setList');
  const today = todayKey();
  const qItems = Array.isArray(save.quests && save.quests.items) ? save.quests.items : [];
  const qSig = qItems.map(i => `${i.id}:${i.progress}:${i.claimed ? 1 : 0}`).join(',');
  const archSig = `${ctx.rev}|${today}|${claimFlashRev}|${save.stardust}|${Object.keys(save.cards || {}).length}|${(save.milestones || []).length}|${(save.setsClaimed || []).length}|${save.dailyBonusDate || ''}|${qSig}`;
  if (archSig === lastArchiveSig && setList && setList.childElementCount) return;
  lastArchiveSig = archSig;

  renderMilestones();
  renderQuests();
  if (!setList) return;
  if (!Array.isArray(save.setsClaimed)) save.setsClaimed = [];

  const entries = pool.sets.map((s, idx) => {
    const total = s.ids.length;
    const owned = s.ids.filter(id => save.cards[id]).length;
    const miss = total - owned;
    const done = miss === 0;
    const claimed = save.setsClaimed.includes(s.id);
    const ready = done && !claimed;
    const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((owned / total) * 100))) : 0;
    return { s, idx, total, owned, miss, done, claimed, ready, pct };
  });

  const setsDoneCount = entries.filter(e => e.done).length;
  const setsReadyCount = entries.filter(e => e.ready).length;
  const nextSetTrophy = Trophy && Trophy.nextInCategory
    ? Trophy.nextInCategory('setsDone', setsDoneCount, save.achieved, OFF_TROPHIES)
    : null;
  const trophyHint = nextSetTrophy
    ? `下一成套奖杯「${nextSetTrophy.name}」：集齐 ${nextSetTrophy.need} 套（+${nextSetTrophy.reward} 星辰）`
    : '已解锁全部体系成套奖杯';

  // 排序：可领取置顶 → 接近完成（百分比高、差张少） → 已领取置底
  entries.sort((a, b) => {
    const rank = e => (e.ready ? 0 : (!e.claimed ? 1 : 2));
    const ra = rank(a), rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (!a.claimed && !b.claimed) {
      if (b.pct !== a.pct) return b.pct - a.pct;
      if (a.miss !== b.miss) return a.miss - b.miss;
    }
    return a.idx - b.idx;
  });

  const headerHtml = `<div class="set-summary">
    <span>已集齐 <b class="tnum">${setsDoneCount} / ${pool.sets.length}</b> 套${setsReadyCount > 0 ? ` · <b class="is-accent">${setsReadyCount} 套可领奖</b>` : ''}</span>
    <span class="set-summary-hint">${esc(trophyHint)}</span>
  </div>`;

  const rowsHtml = entries.map(({ s, total, owned, miss, done, claimed, ready, pct }) => {
    const dust = Number(s.reward && s.reward.stardust) || 0;
    const flashKey = 'set:' + s.id;
    const stateCls = cardStateClass(flashKey, ready, claimed);
    const pityTag = !done && miss <= 2 && total >= PACK_SET_MIN_CARDS
      ? '<span class="pity-pill">市场保底缺卡</span>'
      : '';
    const statusText = done
      ? (claimed ? '成套奖励已领取' : `成套奖励：+${fmt(dust)} 星辰`)
      : `${pct}% · 还差 ${miss} 张 · 成套 +${fmt(dust)} 星辰`;
    const btnText = claimed
      ? (justClaimed.has(flashKey) ? '已到账 ✓' : '已领取')
      : (ready ? `领取 +${dust}` : '未齐');

    return `<div class="set-row${stateCls}">
      <div class="set-head">
        <span class="set-name">${esc(s.name)}${pityTag}</span>
        <span class="set-count">${owned} / ${total}</span>
      </div>
      <div class="set-bar" role="progressbar" aria-label="${esc(s.name)}收集进度" aria-valuenow="${owned}" aria-valuemin="0" aria-valuemax="${total}"><i style="width:${pct}%"></i></div>
      <div class="set-foot">
        <span>${esc(statusText)}</span>
        <button class="btn${ready ? ' primary' : ''}" type="button" data-claim="${esc(s.id)}" ${ready ? '' : 'disabled'}>${esc(btnText)}</button>
      </div>
    </div>`;
  }).join('');

  setList.innerHTML = headerHtml + rowsHtml;
  setList.querySelectorAll('[data-claim]').forEach(b => {
    b.onclick = () => {
      const s = pool.set(b.dataset.claim);
      if (!s || save.setsClaimed.includes(s.id)) return;
      if (s.ids.some(id => !save.cards[id])) return;
      save.setsClaimed.push(s.id);
      const rewardDust = Number(s.reward && s.reward.stardust) || 0;
      save.stardust += rewardDust;
      markClaimed('set:' + s.id);
      checkTrophies();
      sfx.complete();
      persist();
      renderAll();
      toast(`「${s.name}」成套奖励 · +${fmt(rewardDust)} 星辰`);
    };
  });
}
