/* 进度：收集里程碑、每日委托（含全清奖励）、成套收录与体系奖杯联动。 */
import { ctx } from './../ctx.js';
import { $, esc, fmt, toast } from './../dom.js';
import { sfx } from './../sfx.js';
import { persist, ensureQuests, claimQuest, checkTrophies, todayKey } from './../store.js';
import { OFF_QUESTS, OFF_TROPHIES } from './../features.js';

const Quests = window.MysticaQuests;
const Trophy = window.MysticaTrophy;
const pool = ctx.pool;
const save = ctx.save;
const renderAll = () => ctx.renderAll();

const OFF_Q = new Set(OFF_QUESTS);

/* 阶梯式收集里程碑：在保留既有 0.25/0.5/0.75/1 键值兼容旧存档的基础上，补齐前期 5%/10% 目标。 */
const MILESTONES = [
  { at: 0.05, reward: 80, name: '初入秘库' },
  { at: 0.1, reward: 140, name: '十分之一' },
  { at: 0.25, reward: 240, name: '四分之一' },
  { at: 0.5, reward: 480, name: '过半' },
  { at: 0.75, reward: 900, name: '四分之三' },
  { at: 1, reward: 2000, name: '全收集' },
];

const justClaimed = new Set();
function markClaimed(key) {
  justClaimed.add(key);
  setTimeout(() => {
    justClaimed.delete(key);
  }, 1100);
}

function claimFlashStyle(key) {
  if (!justClaimed.has(key)) return '';
  return 'border-color:#c9a856;box-shadow:0 0 0 2px #c9a85644,0 10px 20px -16px #7e5f2388;background:#fffaf0';
}

function readyCardStyle(isReady, isClaimed) {
  if (isClaimed) return '';
  if (isReady) return 'border-color:#c9a856aa;box-shadow:0 10px 22px -18px #7e5f2377,inset 0 1px 0 #fff';
  return '';
}

function countClaimable(owned, total, today) {
  const msList = Array.isArray(save.milestones) ? save.milestones : [];
  const setsClaimed = Array.isArray(save.setsClaimed) ? save.setsClaimed : [];
  let count = 0;
  let totalDust = 0;

  for (const m of MILESTONES) {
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

  for (const m of MILESTONES) {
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

  const summaryHtml = `<div class="quest-summary" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:10px 14px;border-radius:14px;background:#fffdf8;border:1px solid ${bonusReady ? '#c9a856aa' : '#ece2cf'};${claimFlashStyle('daily-bonus')}">
    <div style="min-width:0;flex:1 1 180px">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <b style="font-size:12.5px;color:var(--ink)">每日全清奖励</b>
        <span style="font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums">今日完成 ${qSum.done} / ${qSum.total}</span>
      </div>
      <div class="quest-bar" role="progressbar" aria-label="每日委托全清进度" aria-valuenow="${qSum.done}" aria-valuemin="0" aria-valuemax="${Math.max(1, qSum.total)}" style="margin:6px 0 0"><i style="width:${bonusPct}%"></i></div>
    </div>
    <button class="btn${bonusReady ? ' primary' : ''}" type="button" id="claimDailyBonus" style="flex:0 0 auto;min-height:40px;padding:6px 13px;font-size:11.5px;border-radius:9px" ${bonusReady ? '' : 'disabled'}>${bonusClaimed ? '今日已领取' : (bonusReady ? `领取 +${bonusReward} 星辰` : `全清 +${bonusReward} 星辰`)}</button>
  </div>`;

  const rowsHtml = items.map((item, i) => {
    const def = Quests.def(item.id);
    if (!def || OFF_Q.has(def.id)) return '';
    const progress = Number.isFinite(Number(item.progress)) ? Math.max(0, Number(item.progress)) : 0;
    const target = Number.isFinite(Number(def.target)) && Number(def.target) > 0 ? Number(def.target) : 1;
    const done = progress >= target;
    const ready = done && !item.claimed;
    const pct = Math.max(0, Math.min(100, Math.round((progress / target) * 100)));
    const reward = Number(def.reward) || 0;
    const flashKey = 'q:' + def.id;
    const style = claimFlashStyle(flashKey) || readyCardStyle(ready, item.claimed);
    const badge = def.category
      ? `<span style="display:inline-block;padding:1px 7px;border-radius:99px;background:#f4eefb;color:var(--violet);font-size:10px;font-weight:600;margin-right:6px">${esc(def.category)}</span>`
      : '';
    const descHtml = def.desc
      ? `<p style="margin:3px 0 0;font-size:11px;color:var(--faint);line-height:1.45">${esc(def.desc)}</p>`
      : '';
    const btnText = item.claimed
      ? (justClaimed.has(flashKey) ? '已到账 ✓' : '已领取')
      : (ready ? `领取 +${reward} 星辰` : '进行中');
    const nameId = `quest-name-${i}`;
    const btnId = `quest-btn-${i}`;

    return `<div class="quest${item.claimed ? ' is-claimed' : ''}"${style ? ` style="${style}"` : ''}>
      <div class="quest-head">
        <span class="quest-name" id="${nameId}">${badge}${esc(def.name)}</span>
        <span class="quest-count">${progress} / ${target}</span>
      </div>
      ${descHtml}
      <div class="quest-bar" role="progressbar" aria-label="${esc(def.name)}进度" aria-valuenow="${Math.min(progress, target)}" aria-valuemin="0" aria-valuemax="${target}"><i style="width:${pct}%"></i></div>
      <div class="quest-foot">
        <span class="quest-reward">奖励 +${reward} 星辰${ready ? ' · 可领取' : ''}</span>
        <button class="btn${ready ? ' primary' : ''}" id="${btnId}" type="button" data-quest="${esc(def.id)}" aria-labelledby="${nameId} ${btnId}" ${ready ? '' : 'disabled'}>${esc(btnText)}</button>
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
  const nextMs = MILESTONES.find(m => !save.milestones.includes(m.at));
  const nextNeed = nextMs ? Math.ceil(total * nextMs.at) : total;
  const nextHint = nextMs
    ? (owned >= nextNeed
      ? `「${nextMs.name}」已达成，可立即领取 +${nextMs.reward} 星辰`
      : `距下一里程碑「${nextMs.name}」还差 ${nextNeed - owned} 张（+${nextMs.reward} 星辰）`)
    : '已达成全部图鉴收集里程碑';

  const claimAllHtml = pendingCount >= 2
    ? `<button class="btn primary" type="button" id="claimAllArchive" style="flex:0 0 auto;min-height:36px;padding:5px 12px;font-size:11.5px;border-radius:9px">一键领取 ${pendingCount} 项（+${fmt(pending.totalDust)} 星辰）</button>`
    : `<span style="font-size:11px;font-weight:600;color:${pendingCount > 0 ? 'var(--violet)' : 'var(--faint)'}" role="status" aria-live="polite">${pendingCount > 0 ? `有 ${pendingCount} 项奖励可领取` : '暂无待领奖励'}</span>`;

  const overviewHtml = `<div style="grid-column:1 / -1;padding:11px 14px;border-radius:14px;background:#fffdf8;border:1px solid ${pendingCount > 0 ? '#c9a856aa' : '#ece2cf'};box-shadow:0 8px 18px -18px #4a423085,inset 0 1px 0 #fff">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <span style="font-size:12.5px;font-weight:700;color:var(--ink)">图鉴总进度 · <span style="color:var(--gold);font-variant-numeric:tabular-nums">${owned} / ${total}</span>（${overallPct}%）</span>
      ${claimAllHtml}
    </div>
    <div class="ms-bar" role="progressbar" aria-label="图鉴总收集进度" aria-valuenow="${owned}" aria-valuemin="0" aria-valuemax="${total}" style="height:5px;margin:7px 0 6px"><i style="width:${overallPct}%"></i></div>
    <div style="font-size:11px;color:var(--muted)">${esc(nextHint)}</div>
  </div>`;

  const cardsHtml = MILESTONES.map((m, i) => {
    const need = Math.ceil(total * m.at);
    const done = owned >= need;
    const claimed = save.milestones.includes(m.at);
    const ready = done && !claimed;
    const pct = Math.max(0, Math.min(100, Math.round((owned / need) * 100)));
    const flashKey = 'ms:' + m.at;
    const style = claimFlashStyle(flashKey) || readyCardStyle(ready, claimed);
    const btnText = claimed
      ? (justClaimed.has(flashKey) ? '已到账 ✓' : '已领取')
      : (ready ? `领取 +${m.reward}` : `+${m.reward} 星辰`);
    const nameId = `ms-name-${i}`;
    const btnId = `ms-btn-${i}`;

    return `<div class="milestone${claimed ? ' is-claimed' : ''}"${style ? ` style="${style}"` : ''}>
      <div class="ms-head"><span id="${nameId}">${esc(m.name)}</span><b>${Math.round(m.at * 100)}%</b></div>
      <div class="ms-bar" role="progressbar" aria-label="${esc(m.name)}里程碑进度" aria-valuenow="${Math.min(owned, need)}" aria-valuemin="0" aria-valuemax="${need}"><i style="width:${pct}%"></i></div>
      <div class="ms-foot">
        <span class="ms-count">${Math.min(owned, need)} / ${need}</span>
        <button class="btn${ready ? ' primary' : ''}" id="${btnId}" type="button" data-ms="${esc(m.at)}" aria-labelledby="${nameId} ${btnId}" ${ready ? '' : 'disabled'}>${esc(btnText)}</button>
      </div>
    </div>`;
  }).join('');

  el2.innerHTML = overviewHtml + cardsHtml;
  const claimAllBtn = $('claimAllArchive');
  if (claimAllBtn) claimAllBtn.onclick = claimAllReady;
  el2.querySelectorAll('[data-ms]').forEach(b => {
    b.onclick = () => {
      const at = Number(b.dataset.ms);
      const m = MILESTONES.find(x => x.at === at);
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

export function renderArchive() {
  renderMilestones();
  renderQuests();
  const setList = $('setList');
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

  const headerHtml = `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;padding:10px 14px;border-radius:14px;background:#fffdf8;border:1px solid #ece2cf;font-size:11.5px;color:var(--muted)">
    <span>已集齐 <b style="color:var(--ink);font-variant-numeric:tabular-nums">${setsDoneCount} / ${pool.sets.length}</b> 套${setsReadyCount > 0 ? ` · <b style="color:var(--violet)">${setsReadyCount} 套可领奖</b>` : ''}</span>
    <span style="font-size:11px;color:var(--gold)">${esc(trophyHint)}</span>
  </div>`;

  const rowsHtml = entries.map(({ s, total, owned, miss, done, claimed, ready, pct }, i) => {
    const dust = Number(s.reward && s.reward.stardust) || 0;
    const flashKey = 'set:' + s.id;
    const style = claimFlashStyle(flashKey) || readyCardStyle(ready, claimed);
    const pityTag = !done && miss <= 2 && total >= 4
      ? '<span style="display:inline-block;margin-left:6px;padding:0 6px;border-radius:99px;background:#f4eefb;color:var(--violet);font-size:10px;font-weight:600">市场保底缺卡</span>'
      : '';
    const statusText = done
      ? (claimed ? '成套奖励已领取' : `成套奖励：+${fmt(dust)} 星辰`)
      : `${pct}% · 还差 ${miss} 张 · 成套 +${fmt(dust)} 星辰`;
    const btnText = claimed
      ? (justClaimed.has(flashKey) ? '已到账 ✓' : '已领取')
      : (ready ? `领取 +${dust}` : '未齐');
    const nameId = `set-name-${i}`;
    const btnId = `set-btn-${i}`;

    return `<div class="set-row"${style ? ` style="${style}"` : ''}>
      <div class="set-head">
        <span class="set-name" id="${nameId}">${esc(s.name)}${pityTag}</span>
        <span class="set-count">${owned} / ${total}</span>
      </div>
      <div class="set-bar" role="progressbar" aria-label="${esc(s.name)}收集进度" aria-valuenow="${owned}" aria-valuemin="0" aria-valuemax="${total}"><i style="width:${pct}%"></i></div>
      <div class="set-foot">
        <span>${esc(statusText)}</span>
        <button class="btn${ready ? ' primary' : ''}" id="${btnId}" type="button" data-claim="${esc(s.id)}" aria-labelledby="${nameId} ${btnId}" ${ready ? '' : 'disabled'}>${esc(btnText)}</button>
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
