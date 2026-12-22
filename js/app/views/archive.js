/* 进度：收集里程碑、每日委托、成套收录奖励。 */
import { ctx } from './../ctx.js';
import { $, esc, toast } from './../dom.js';
import { sfx } from './../sfx.js';
import { persist, ensureQuests, claimQuest, checkTrophies } from './../store.js';
import { OFF_QUESTS } from './../features.js';

const Quests = window.MysticaQuests;
const pool = ctx.pool;
const save = ctx.save;
const renderAll = () => ctx.renderAll();

const OFF_Q = new Set(OFF_QUESTS);

function renderQuests() {
  ensureQuests();
  const el2 = $('questList');
  if (!el2) return;
  el2.innerHTML = save.quests.items.map((item, i) => {
    const def = Quests.def(item.id);
    if (!def || OFF_Q.has(def.id)) return '';
    const progress = Number.isFinite(Number(item.progress)) ? Math.max(0, Number(item.progress)) : 0;
    const target = Number.isFinite(Number(def.target)) && Number(def.target) > 0 ? Number(def.target) : 1;
    const done = progress >= target;
    const pct = Math.max(0, Math.min(100, Math.round((progress / target) * 100)));
    const nameId = `quest-name-${i}`;
    const btnId = `quest-btn-${i}`;
    return `<div class="quest${item.claimed ? ' is-claimed' : ''}">
      <div class="quest-head"><span class="quest-name" id="${nameId}">${esc(def.name)}</span><span class="quest-count">${progress}/${target}</span></div>
      <div class="quest-bar"><i style="width:${pct}%"></i></div>
      <div class="quest-foot">
        <span class="quest-reward">+${Number(def.reward) || 0} 星辰</span>
        <button class="btn" id="${btnId}" type="button" data-quest="${esc(def.id)}" aria-labelledby="${nameId} ${btnId}" ${done && !item.claimed ? '' : 'disabled'}>${item.claimed ? '已领取' : '领取'}</button>
      </div>
    </div>`;
  }).join('');
  el2.querySelectorAll('[data-quest]').forEach(b => {
    b.onclick = () => claimQuest(b.dataset.quest);
  });
}

const MILESTONES = [
  { at: 0.25, reward: 200, name: '四分之一' },
  { at: 0.5, reward: 400, name: '过半' },
  { at: 0.75, reward: 800, name: '四分之三' },
  { at: 1, reward: 2000, name: '全收集' },
];

function renderMilestones() {
  const el2 = $('milestoneList');
  if (!el2) return;
  const owned = Object.keys(save.cards).length;
  const total = pool.size;
  el2.innerHTML = MILESTONES.map((m, i) => {
    const need = Math.ceil(total * m.at);
    const done = owned >= need;
    const claimed = save.milestones.includes(m.at);
    const pct = Math.max(0, Math.min(100, Math.round((owned / need) * 100)));
    const nameId = `ms-name-${i}`;
    const btnId = `ms-btn-${i}`;
    return `<div class="milestone${claimed ? ' is-claimed' : ''}">
      <div class="ms-head"><span id="${nameId}">${esc(m.name)}</span><b>${Math.round(m.at * 100)}%</b></div>
      <div class="ms-bar"><i style="width:${pct}%"></i></div>
      <div class="ms-foot">
        <span class="ms-count">${owned}/${need}</span>
        <button class="btn" id="${btnId}" type="button" data-ms="${esc(m.at)}" aria-labelledby="${nameId} ${btnId}" ${done && !claimed ? '' : 'disabled'}>${claimed ? '已领取' : '+' + (Number(m.reward) || 0) + ' 星辰'}</button>
      </div>
    </div>`;
  }).join('');
  el2.querySelectorAll('[data-ms]').forEach(b => {
    b.onclick = () => {
      const at = Number(b.dataset.ms);
      const m = MILESTONES.find(x => x.at === at);
      if (!m || save.milestones.includes(at)) return;
      if (Object.keys(save.cards).length < Math.ceil(pool.size * at)) return;
      save.milestones.push(at);
      save.stardust += m.reward;
      sfx.coin(); persist(); renderAll();
      toast(`里程碑：${m.name} +${m.reward} 星辰`);
    };
  });
}

export function renderArchive() {
  renderMilestones();
  renderQuests();
  const setList = $('setList');
  setList.innerHTML = pool.sets.map((s, i) => {
    const owned = s.ids.filter(id => save.cards[id]).length;
    const done = owned === s.ids.length;
    const claimed = save.setsClaimed.includes(s.id);
    const pct = Math.max(0, Math.min(100, Math.round((owned / s.ids.length) * 100)));
    const reward = s.reward || {};
    const nameId = `set-name-${i}`;
    const btnId = `set-btn-${i}`;
    return `<div class="set-row">
      <div class="set-head"><span class="set-name" id="${nameId}">${esc(s.name)}</span><span class="set-count">${owned} / ${s.ids.length}</span></div>
      <div class="set-bar"><i style="width:${pct}%"></i></div>
      <div class="set-foot">
        <span>${done ? (claimed ? '奖励已领取' : `成套奖励：${Number(reward.stardust) || 0} 星辰`) : `${pct}% · 还差 ${s.ids.length - owned} 张`}</span>
        <button class="btn" id="${btnId}" type="button" data-claim="${esc(s.id)}" aria-labelledby="${nameId} ${btnId}" ${done && !claimed ? '' : 'disabled'}>${claimed ? '已领取' : '领取'}</button>
      </div>
    </div>`;
  }).join('');
  setList.querySelectorAll('[data-claim]').forEach(b => {
    b.onclick = () => {
      const s = pool.set(b.dataset.claim);
      if (!s || save.setsClaimed.includes(s.id)) return;
      save.setsClaimed.push(s.id);
      save.stardust += s.reward?.stardust || 0;
      checkTrophies(); sfx.complete(); persist(); renderAll();
      toast(`「${s.name}」成套 · +${s.reward?.stardust || 0} 星辰`);
    };
  });
}

