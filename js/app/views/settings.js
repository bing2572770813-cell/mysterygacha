/* 设置与说明：音效、降级、存档导入导出、玩法与数值说明。 */
import { ctx, SAVE_VERSION } from './../ctx.js';
import { $, toast, openDialog } from './../dom.js';
import { sfx } from './../sfx.js';
import { persist, resetSave, freshSave } from './../store.js';
import { FEATURES } from './../features.js';

const Econ = window.MysticaEconomy;
const save = ctx.save;
const renderAll = () => ctx.renderAll();

export function renderHint() {
  const el = $('firstHint');
  if (!el) return;
  el.hidden = !!save.seenHint;
  const close = $('hintClose');
  if (close) close.onclick = () => { save.seenHint = true; persist(); el.hidden = true; };
}

export function renderSound() {
  const b = $('soundToggle');
  b.textContent = save.sound ? '音效 开' : '音效 关';
  b.setAttribute('aria-pressed', save.sound ? 'true' : 'false');
}
$('soundToggle').onclick = () => {
  save.sound = !save.sound;
  persist(); renderSound();
  if (save.sound) sfx.coin();
  toast(save.sound ? '音效已开启' : '音效已关闭');
};

export function openSettings() {
  openDialog('设置', `
    <div class="set-row"><span>音效</span><button class="btn tiny" id="setSound" type="button">${save.sound ? '开' : '关'}</button></div>
    <div class="set-row"><span>弱化动效</span><button class="btn tiny" id="setMotion" type="button">${document.body.classList.contains('reduce-motion') ? '开' : '关'}</button></div>
    <p class="muted" style="margin-top:10px">进度只存在这台设备的浏览器里。导出、导入、清空都在页脚的「存档数据」里。</p>`);
  $('setSound').onclick = () => { save.sound = !save.sound; persist(); renderSound(); $('setSound').textContent = save.sound ? '开' : '关'; };
  $('setMotion').onclick = () => {
    const on = document.body.classList.toggle('reduce-motion');
    $('setMotion').textContent = on ? '开' : '关';
  };
}

// 「说明」改成设置面板；玩法与概率说明放在里面的一节
export function openHelp() {
  openDialog('说明', `
    <p><b>怎么玩</b></p>
    <dl class="detail-grid">
      <dt>抽卡</dt><dd>撕开一包（免费、可无限）或买十连 / 成套包；稀有度 N→R→SR→SSR→UR</dd>
      <dt>收录</dt><dd>抽到的卡进图鉴，按体系分组；重复卡自动拆成星辰，新卡额外 +10</dd>
      <dt>差一张</dt><dd>某套只剩 1–2 张时，买该套卡包<b>必出缺的那张</b>（成套保底）</dd>
      <dt>定向兑换</dt><dd>任意未拥有的卡可在详情里直接兑换，价格为随机价的三倍（兜底手段）</dd>
      <dt>目标</dt><dd>每日三个委托、四档收集里程碑、21 套各自奖励${FEATURES.synth ? '，合成 30 条配方含二级链条' : ''}</dd>
    </dl>
    <p style="margin-top:12px"><b>数值</b></p>
    <dl class="detail-grid">
      <dt>概率</dt><dd>Lv1：N 51% / R 30% / SR 14% / SSR 4% / UR 1%，随等级移向上限（N 39 / SR 20 / SSR 8 / UR 3）</dd>
      <dt>保底</dt><dd>10 抽内 SR+，50 抽内 SSR+；首张 UR 前 50 抽、之后 80 抽</dd>
      <dt>回收</dt><dd>N 1 / R 2 / SR 5 / SSR 20 / UR 100 星辰</dd>
      <dt>定价</dt><dd>市场随机 20–1200；定向兑换为三倍；十连 100</dd>
    </dl>
    <p class="muted">个人非商业项目，仅作符号学与文化史的娱乐化呈现，不含任何仪式操作指导。</p>`);
}

/* 存档数据对话框：导出、导入、清空。 */
export function openSaveData() {
    openDialog('存档数据', `
      <p class="muted">存档只存在这台设备的浏览器里。换设备时导出这段文本或文件，再到新设备导入。</p>
      <textarea id="saveBox" spellcheck="false"></textarea>
      <div class="row">
        <button class="btn" id="exportCopy" type="button">导出并复制</button>
        <button class="btn" id="exportFile" type="button">下载文件</button>
        <button class="btn" id="importSave" type="button">导入这份数据</button>
        <button class="btn" id="clearSave" type="button">清除数据</button>
      </div>`);
    $('saveBox').value = JSON.stringify(save);
    $('exportCopy').onclick = async () => {
      const text = JSON.stringify(save);
      $('saveBox').value = text;
      try { await navigator.clipboard.writeText(text); toast('已复制'); } catch { toast('复制失败，请手动全选'); }
    };
    $('exportFile').onclick = () => {
      const blob = new Blob([JSON.stringify(save, null, 1)], { type: 'application/json' });
      const a = document.createElement('a');
      const d = new Date();
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
      a.href = URL.createObjectURL(blob);
      a.download = `symbol-gacha-save-${stamp}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    };
    const isPlainObj = v => v && typeof v === 'object' && !Array.isArray(v);
    const num = (v, def = 0) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : def);
    function sanitizeImportedSave(next) {
      if (!isPlainObj(next) || next.v !== SAVE_VERSION) throw new Error('版本不符');
      const base = freshSave();
      const validCards = ctx.pool && ctx.pool.cards;
      base.stardust = num(next.stardust, base.stardust);
      base.exp = num(next.exp, 0);
      base.pulls = Math.floor(num(next.pulls, 0));
      base.synths = Math.floor(num(next.synths, 0));
      base.chestReady = Math.floor(num(next.chestReady, 0));
      base.chestValue = num(next.chestValue, 0);
      base.opened = Math.floor(num(next.opened, 0));
      base.sound = typeof next.sound === 'boolean' ? next.sound : base.sound;
      base.seenHint = !!next.seenHint;
      if (isPlainObj(next.cards)) {
        for (const [id, count] of Object.entries(next.cards)) {
          if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
          if (validCards && !validCards.has(id)) continue;
          const n = Math.floor(num(count, 0));
          if (n > 0) base.cards[id] = n;
        }
      }
      if (Array.isArray(next.fav)) {
        base.fav = [...new Set(next.fav.filter(id => typeof id === 'string' && (!validCards || validCards.has(id))))];
      }
      if (isPlainObj(next.pity)) {
        base.pity = {
          sr: Math.floor(num(next.pity.sr, 0)),
          ssr: Math.floor(num(next.pity.ssr, 0)),
          ur: Math.floor(num(next.pity.ur, 0)),
          urSeen: !!next.pity.urSeen,
        };
      }
      if (Array.isArray(next.achieved)) {
        base.achieved = [...new Set(next.achieved.filter(id => typeof id === 'string'))];
      }
      if (Array.isArray(next.setsClaimed)) {
        base.setsClaimed = [...new Set(next.setsClaimed.filter(id => typeof id === 'string'))];
      }
      if (isPlainObj(next.shelf)) {
        base.shelf = { date: typeof next.shelf.date === 'string' ? next.shelf.date : '', free: !!next.shelf.free };
      }
      if (isPlainObj(next.quests)) {
        const items = Array.isArray(next.quests.items)
          ? next.quests.items
            .filter(it => isPlainObj(it) && typeof it.id === 'string')
            .map(it => ({ id: it.id, progress: Math.floor(num(it.progress, 0)), claimed: !!it.claimed }))
          : [];
        base.quests = { date: typeof next.quests.date === 'string' ? next.quests.date : '', items };
      }
      if (Array.isArray(next.milestones)) {
        base.milestones = [...new Set(next.milestones.filter(m => Number.isFinite(Number(m))).map(Number))];
      }
      if (isPlainObj(next.free)) {
        base.free = { date: typeof next.free.date === 'string' ? next.free.date : '', used: Math.floor(num(next.free.used, 0)) };
      }
      return base;
    }
    $('importSave').onclick = () => {
      try {
        const next = JSON.parse($('saveBox').value);
        resetSave(sanitizeImportedSave(next));
        persist(); renderAll(); $('dialog').close(); toast('已导入');
      } catch (e) { toast('存档无法识别'); }
    };
    $('clearSave').onclick = () => {
      if ($('clearSave').dataset.armed) {
        resetSave(freshSave()); persist(); renderAll(); $('dialog').close(); toast('已清空');
      } else {
        $('clearSave').dataset.armed = '1';
        $('clearSave').textContent = '再点一次确认';
      }
    };
}


