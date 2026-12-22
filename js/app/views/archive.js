/* 档案室：委托、里程碑、成套奖励、合成配方。 */
import { ctx } from './../ctx.js';
import { $, esc, toast } from './../dom.js';
import { sfx } from './../sfx.js';
import { persist, ensureQuests, claimQuest, questTrack, gainExp, checkTrophies } from './../store.js';
import { openCard } from './../card.js';
import { showResult } from './../pull.js';
import { FEATURES, OFF_QUESTS } from './../features.js';

const Synth = window.MysticaSynth;
const Quests = window.MysticaQuests;
const pool = ctx.pool;
const save = ctx.save;
const renderAll = () => ctx.renderAll();

const OFF_Q = new Set(OFF_QUESTS);

function renderQuests() {
  ensureQuests();
  const el2 = $('questList');
  if (!el2) return;
  el2.innerHTML = save.quests.items.map(item => {
    const def = Quests.def(item.id);
    if (!def || OFF_Q.has(def.id)) return '';
    const progress = Number.isFinite(Number(item.progress)) ? Math.max(0, Number(item.progress)) : 0;
    const target = Number.isFinite(Number(def.target)) && Number(def.target) > 0 ? Number(def.target) : 1;
    const done = progress >= target;
    const pct = Math.max(0, Math.min(100, Math.round((progress / target) * 100)));
    return `<div class="quest${item.claimed ? ' is-claimed' : ''}">
      <div class="quest-head"><span class="quest-name">${esc(def.name)}</span><span class="quest-count">${progress}/${target}</span></div>
      <div class="quest-bar"><i style="width:${pct}%"></i></div>
      <div class="quest-foot">
        <span class="quest-reward">+${Number(def.reward) || 0} 星辰</span>
        <button class="btn" type="button" data-quest="${esc(def.id)}" ${done && !item.claimed ? '' : 'disabled'}>${item.claimed ? '已领取' : '领取'}</button>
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
  el2.innerHTML = MILESTONES.map(m => {
    const need = Math.ceil(total * m.at);
    const done = owned >= need;
    const claimed = save.milestones.includes(m.at);
    const pct = Math.max(0, Math.min(100, Math.round((owned / need) * 100)));
    return `<div class="milestone${claimed ? ' is-claimed' : ''}">
      <div class="ms-head"><span>${esc(m.name)}</span><b>${Math.round(m.at * 100)}%</b></div>
      <div class="ms-bar"><i style="width:${pct}%"></i></div>
      <div class="ms-foot">
        <span class="ms-count">${owned}/${need}</span>
        <button class="btn" type="button" data-ms="${esc(m.at)}" ${done && !claimed ? '' : 'disabled'}>${claimed ? '已领取' : '+' + (Number(m.reward) || 0) + ' 星辰'}</button>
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
  setList.innerHTML = pool.sets.map(s => {
    const owned = s.ids.filter(id => save.cards[id]).length;
    const done = owned === s.ids.length;
    const claimed = save.setsClaimed.includes(s.id);
    const pct = Math.max(0, Math.min(100, Math.round((owned / s.ids.length) * 100)));
    const reward = s.reward || {};
    return `<div class="set-row">
      <div class="set-head"><span class="set-name">${esc(s.name)}</span><span class="set-count">${owned} / ${s.ids.length}</span></div>
      <div class="set-bar"><i style="width:${pct}%"></i></div>
      <div class="set-foot">
        <span>${done ? (claimed ? '奖励已领取' : `成套奖励：${Number(reward.stardust) || 0} 星辰`) : `${pct}% · 还差 ${s.ids.length - owned} 张`}</span>
        <button class="btn" type="button" data-claim="${esc(s.id)}" ${done && !claimed ? '' : 'disabled'}>${claimed ? '已领取' : '领取'}</button>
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

  const synthBlock = $('synthBlock');
  if (synthBlock) synthBlock.hidden = !FEATURES.synth;
  if (!FEATURES.synth) return;
  const recipeList = $('recipeList');
  const inv = save.cards;
  const craftable = pool.recipes.filter(r => Synth.check(inv, r, save.stardust).ok).length;
  const note = $('craftNote');
  if (note) note.textContent = `配方 ${pool.recipes.length} 条，当前可合成 ${craftable} 条 · 合成会从图鉴里扣掉材料，只剩一张的材料会被直接消耗`;
  recipeList.innerHTML = pool.recipes.map(r => {
    const out = pool.card(r.output);
    const mats = r.inputs.map(id => {
      const c = pool.card(id);
      const have = Number.isFinite(Number(inv[id])) ? Math.max(0, Number(inv[id])) : 0;
      const label = esc(c ? c.name_cn : id);
      return `<span class="mat${have ? '' : ' lack is-link'}" data-card="${esc(id)}">${label}${have ? ' ×' + have : ''}</span>`;
    }).join('<span class="arrow">+</span>');
    const ok = Synth.check(inv, r, save.stardust).ok;
    const cost = Number(r.cost) || 0;
    const missing = r.inputs.filter(id => !inv[id]).map(id => esc((pool.card(id) || {}).name_cn || id)).join('、') || '星辰不足';
    return `<div class="recipe">
      <div class="recipe-head"><span class="recipe-name">${esc(r.name)}</span><span class="recipe-cost">${cost ? cost + ' 星辰' : '免费'}</span></div>
      <div class="recipe-body">${mats}<span class="arrow">→</span><span class="mat">${esc(out.name_cn)} (${esc(out.rarity)})</span></div>
      <div class="recipe-foot"><span class="muted">${esc(r.desc)}${
        ok ? '' : `　<b class="lack-hint">缺 ${missing}</b>`
      }</span><button class="btn" type="button" data-craft="${esc(r.id)}" ${ok ? '' : 'disabled'}>合成</button></div>
    </div>`;
  }).join('');
  recipeList.querySelectorAll('[data-craft]').forEach(b => {
    b.onclick = () => craft(b.dataset.craft);
  });
  recipeList.querySelectorAll('.mat.is-link').forEach(el => {
    el.onclick = () => openCard(el.dataset.card);
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCard(el.dataset.card); } };
  });
}

function craft(recipeId) {
  const r = pool.recipes.find(x => x.id === recipeId);
  const chk = Synth.check(save.cards, r, save.stardust);
  if (!chk.ok) { toast(chk.reason); return; }
  /* 只剩一张的材料会被吃出图鉴：动手前说清会失去哪几张，别等收藏数掉了才发现 */
  const lastCopies = [...new Set(r.inputs)].filter(id => (save.cards[id] || 0) <= 1);
  if (lastCopies.length) {
    const names = lastCopies.map(id => (pool.card(id) || {}).name_cn || id).join('、');
    if (!confirm(`${names} 你只有一张，合成后它们会从图鉴里消失。继续？`)) return;
  }
  const hadOutput = !!save.cards[r.output];
  save.stardust -= r.cost || 0;
  Synth.apply(save.cards, r);
  const out = pool.card(r.output);
  save.cards[r.output] = (save.cards[r.output] || 0) + 1;
  save.synths += 1;
  questTrack('synth');
  gainExp(30);
  checkTrophies();
  persist(); renderAll();
  showResult({ id: r.output, isNew: !hadOutput, dust: 0, tier: pool.tierIndex(r.output), synth: true });
  toast(`合成出「${out.name_cn}」`);
}

