/* 档案室：委托、里程碑、成套奖励、合成配方。 */
import { ctx } from './../ctx.js';
import { $, toast } from './../dom.js';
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
    const done = item.progress >= def.target;
    const pct = Math.round((item.progress / def.target) * 100);
    return `<div class="quest${item.claimed ? ' is-claimed' : ''}">
      <div class="quest-head"><span class="quest-name">${def.name}</span><span class="quest-count">${item.progress}/${def.target}</span></div>
      <div class="quest-bar"><i style="width:${pct}%"></i></div>
      <div class="quest-foot">
        <span class="quest-reward">+${def.reward} 星辰</span>
        <button class="btn" type="button" data-quest="${def.id}" ${done && !item.claimed ? '' : 'disabled'}>${item.claimed ? '已领取' : '领取'}</button>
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
    return `<div class="milestone${claimed ? ' is-claimed' : ''}">
      <div class="ms-head"><span>${m.name}</span><b>${Math.round(m.at * 100)}%</b></div>
      <div class="ms-bar"><i style="width:${Math.min(100, Math.round((owned / need) * 100))}%"></i></div>
      <div class="ms-foot">
        <span class="ms-count">${owned}/${need}</span>
        <button class="btn" type="button" data-ms="${m.at}" ${done && !claimed ? '' : 'disabled'}>${claimed ? '已领取' : '+' + m.reward + ' 星辰'}</button>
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
    const pct = Math.round((owned / s.ids.length) * 100);
    const reward = s.reward || {};
    return `<div class="set-row">
      <div class="set-head"><span class="set-name">${s.name}</span><span class="set-count">${owned} / ${s.ids.length}</span></div>
      <div class="set-bar"><i style="width:${pct}%"></i></div>
      <div class="set-foot">
        <span>${done ? (claimed ? '奖励已领取' : `成套奖励：${reward.stardust || 0} 星辰`) : `${pct}% · 还差 ${s.ids.length - owned} 张`}</span>
        <button class="btn" type="button" data-claim="${s.id}" ${done && !claimed ? '' : 'disabled'}>${claimed ? '已领取' : '领取'}</button>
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
  const summary = Synth.summarizeRecipes(inv, pool.recipes, save.stardust);
  const note = $('craftNote');
  if (note) note.textContent = `配方 ${summary.total} 条，当前可合成 ${summary.ready} 条 · 仅消耗多余副本，图鉴最后一张永久保留`;
  recipeList.innerHTML = summary.items.map(({ recipe: r, status: st }) => {
    const out = pool.card(r.output);
    const matMap = new Map(st.materials.map(m => [m.id, m]));
    const mats = r.inputs.map(id => {
      const c = pool.card(id);
      const m = matMap.get(id);
      const have = m ? m.owned : (inv[id] || 0);
      const cls = !m || m.missing ? ' lack is-link' : (m.onlyLastCopy ? ' lack is-link' : '');
      const label = !have ? '' : (m && m.onlyLastCopy ? ` ×${have} (仅1张)` : ` ×${have}`);
      return `<span class="mat${cls}" data-card="${id}">${c ? c.name_cn : id}${label}</span>`;
    }).join('<span class="arrow">+</span>');
    let hint = '';
    if (!st.ok) {
      if (st.missing.length) {
        hint = `缺 ${st.missing.map(m => (pool.card(m.id) || {}).name_cn || m.id).join('、')}`;
      } else if (st.onlyLastCopy.length) {
        hint = `需多余副本：${st.onlyLastCopy.map(m => (pool.card(m.id) || {}).name_cn || m.id).join('、')}（保留最后一张）`;
      } else if (!st.stardustOk) {
        hint = `星辰不足（还差 ${st.stardustShortfall}）`;
      } else {
        hint = st.reason;
      }
    }
    return `<div class="recipe">
      <div class="recipe-head"><span class="recipe-name">${r.name}</span><span class="recipe-cost">${r.cost ? r.cost + ' 星辰' : '免费'}</span></div>
      <div class="recipe-body">${mats}<span class="arrow">→</span><span class="mat">${out.name_cn} (${out.rarity})${st.outputOwned ? ' · 已收录' : ''}</span></div>
      <div class="recipe-foot"><span class="muted">${r.desc}${
        st.ok ? '' : `　<b class="lack-hint">${hint}</b>`
      }</span><button class="btn" type="button" data-craft="${r.id}" ${st.ok ? '' : 'disabled'}>合成</button></div>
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
  const res = Synth.synthesize(save.cards, r, save.stardust);
  if (!res.ok) { toast(res.reason); return; }
  const hadOutput = res.outputOwned;
  save.stardust -= res.cost;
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

