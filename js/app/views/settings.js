/* 设置与说明：音效、降级、存档导入导出、玩法与数值说明。 */
import { ctx } from './../ctx.js';
import { $, toast, announce, openDialog } from './../dom.js';
import { sfx } from './../sfx.js';
import { shortcutsDialogHtml } from './../shortcuts.js';
import { persist, resetSave, freshSave, importSave, levelState } from './../store.js';
import { openPackDetails } from './../pack-details.js';
import { FEATURES } from './../features.js';
import { COLLECTION_MILESTONES } from './../progression.js';
import { loadStylesheet } from './../lazy-lib.js';

if (typeof window !== 'undefined' && typeof window.HTMLLinkElement === 'function') {
  await loadStylesheet('css/lazy/settings.css');
}
import {
  SHORTCUTS_KEY,
  AUTO_SKIP_KEY,
  isSingleKeyShortcutsEnabled,
  setSingleKeyShortcutsEnabled,
  readAutoSkipPref,
  writeAutoSkipPref,
  isAutoSkipEnabled,
  readMotionPref,
  writeMotionPref,
  applyMotionPref,
  renderHint,
  renderSound,
  toggleSound,
  bindSoundToggles,
} from './../prefs.js';

const Econ = window.MysticaEconomy;

const save = ctx.save;
const renderAll = () => ctx.renderAll();

applyMotionPref(readMotionPref());
bindSoundToggles();

export {
  SHORTCUTS_KEY,
  AUTO_SKIP_KEY,
  isSingleKeyShortcutsEnabled,
  setSingleKeyShortcutsEnabled,
  readAutoSkipPref,
  writeAutoSkipPref,
  isAutoSkipEnabled,
  renderHint,
  renderSound,
  toggleSound,
};

function syncShortcutToggleUi(on) {
  for (const id of ['setShortcuts', 'shortcutsToggle']) {
    const btn = $(id);
    if (btn) {
      btn.textContent = on ? '开' : '关';
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }
  const note = $('shortcutsStatusNote');
  if (note) note.hidden = on;
}

function toggleCharShortcuts() {
  const on = setSingleKeyShortcutsEnabled(!isSingleKeyShortcutsEnabled());
  syncShortcutToggleUi(on);
  const msg = on ? '已开启单键快捷键' : '已关闭单键快捷键';
  toast(msg);
  announce(msg);
  return on;
}

export function openShortcuts() {
  const enabled = isSingleKeyShortcutsEnabled();
  openDialog('键盘快捷键', shortcutsDialogHtml({ charShortcuts: enabled }));
  const toggleBtn = $('shortcutsToggle');
  if (toggleBtn) toggleBtn.onclick = toggleCharShortcuts;
  const dlg = $('dialog');
  if (dlg && dlg.dataset) {
    dlg.dataset.shortcutsDialog = '1';
    if (!dlg.dataset.shortcutsCloseBound && typeof dlg.addEventListener === 'function') {
      dlg.dataset.shortcutsCloseBound = '1';
      dlg.addEventListener('close', () => {
        if (dlg.dataset) delete dlg.dataset.shortcutsDialog;
      });
    }
  }
}

export function openSettings() {
  const soundOn = !sfx.isMuted();
  const motionOn = document.body.classList.contains('reduce-motion');
  const autoSkipOn = isAutoSkipEnabled();
  const shortcutsOn = isSingleKeyShortcutsEnabled();
  openDialog('设置', `
    <div class="setting-row">
      <div class="setting-row-text">
        <span class="setting-row-title">音效</span>
        <span class="setting-row-desc">拆包、翻牌与稀有度揭示的拟音提示</span>
      </div>
      <button class="btn tiny" id="setSound" type="button" aria-pressed="${soundOn ? 'true' : 'false'}">${soundOn ? '开' : '关'}</button>
    </div>
    <div class="setting-row">
      <div class="setting-row-text">
        <span class="setting-row-title">弱化动效</span>
        <span class="setting-row-desc">关闭背景星尘与 3D 倾斜动画，减少视觉晃动</span>
      </div>
      <button class="btn tiny" id="setMotion" type="button" aria-pressed="${motionOn ? 'true' : 'false'}">${motionOn ? '开' : '关'}</button>
    </div>
    <div class="setting-row">
      <div class="setting-row-text">
        <span class="setting-row-title">自动跳过动画</span>
        <span class="setting-row-desc">跳过拆包、翻牌与 SSR/UR 揭示演出，直接显示结果</span>
      </div>
      <button class="btn tiny" id="setAutoSkip" type="button" aria-pressed="${autoSkipOn ? 'true' : 'false'}">${autoSkipOn ? '开' : '关'}</button>
    </div>
    <div class="setting-row">
      <div class="setting-row-text">
        <span class="setting-row-title">单键快捷键</span>
        <span class="setting-row-desc">关闭后停用 1 / 0 / D / H / ? 单键触发，避免语音输入误触</span>
      </div>
      <button class="btn tiny" id="setShortcuts" type="button" aria-pressed="${shortcutsOn ? 'true' : 'false'}">${shortcutsOn ? '开' : '关'}</button>
    </div>
    <p class="muted settings-note">进度仅保存在当前设备的浏览器本地存储中；如需导出、导入或清空，请点击页脚「存档数据」。</p>`);
  $('setSound').onclick = toggleSound;
  $('setMotion').onclick = () => {
    const on = document.body.classList.toggle('reduce-motion');
    writeMotionPref(on);
    const btn = $('setMotion');
    btn.textContent = on ? '开' : '关';
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    toast(on ? '已开启弱化动效' : '已关闭弱化动效');
  };
  $('setAutoSkip').onclick = () => {
    const next = !isAutoSkipEnabled();
    writeAutoSkipPref(next);
    const btn = $('setAutoSkip');
    if (btn) {
      btn.textContent = next ? '开' : '关';
      btn.setAttribute('aria-pressed', next ? 'true' : 'false');
    }
    const msg = next ? '已开启自动跳过动画' : '已关闭自动跳过动画';
    toast(msg);
    announce(msg);
  };
  $('setShortcuts').onclick = toggleCharShortcuts;
}

// 「说明」改成设置面板；玩法与概率说明放在里面的一节
export function openHelp() {
  const lv = levelState().level;
  const odds = Econ.levelOdds(lv);
  const lim = Econ.ODDS_LIMIT || Econ.levelOdds(Econ.MAX_LEVEL);
  const liveLine = `Lv.${lv}：N ${odds[0].toFixed(2)}% / R ${odds[1].toFixed(2)}% / SR ${odds[2].toFixed(2)}% / SSR ${odds[3].toFixed(2)}% / UR ${odds[4].toFixed(2)}%`;
  const limitLine = `N ${lim[0]}% / R ${lim[1]}% / SR ${lim[2]}% / SSR ${lim[3]}% / UR ${lim[4]}%`;
  const milestoneCount = COLLECTION_MILESTONES.length;
  const setCount = ctx.pool && Array.isArray(ctx.pool.sets) ? ctx.pool.sets.length : 0;
  openDialog('说明', `
    <p><b>玩法规则</b></p>
    <dl class="detail-grid">
      <dt>抽卡</dt><dd>主页单抽免费且不限次数，也可消耗星辰进行十连抽或购买套系卡包；稀有度分为 N / R / SR / SSR / UR 五档</dd>
      <dt>收录</dt><dd>抽到的卡片自动计入图鉴并按体系归类；重复卡转化为星辰，首次收录额外 +10 星辰</dd>
      <dt>成套保底</dt><dd>某套系仅剩 1–2 张未收录时，购买该套系卡包<b>必出未收录卡</b></dd>
      <dt>定向兑换</dt><dd>任意未收录卡片均可在卡片详情页直接用星辰兑换，价格为今日货架价的三倍</dd>
      <dt>目标</dt><dd>包含每日 3 项委托、${milestoneCount} 档收集里程碑、${setCount} 套系集齐奖励${FEATURES.synth ? '及 30 条卡片合成配方' : ''}</dd>
    </dl>
    <p class="settings-sub"><b>数值规则</b></p>
    <dl class="detail-grid">
      <dt>概率</dt><dd>${liveLine}，随等级移向上限（${limitLine}）</dd>
      <dt>保底</dt><dd>10 抽内 SR+，50 抽内 SSR+；首张 UR 前 50 抽、之后 80 抽</dd>
      <dt>回收</dt><dd>N 1 / R 2 / SR 5 / SSR 20 / UR 100 星辰</dd>
      <dt>定价</dt><dd>今日货架 20–1200 星辰；定向兑换为三倍；十连抽 100 星辰</dd>
    </dl>
    <div class="row">
      <button class="btn" id="helpOpenDetails" type="button">查看实时概率与卡池详情</button>
    </div>
    <p class="muted">个人非商业项目，仅作符号学与文化史的娱乐化呈现，不含任何仪式操作指导。</p>`);
  const detailsBtn = $('helpOpenDetails');
  if (detailsBtn) detailsBtn.onclick = () => openPackDetails('base');
}

function importSaveText(raw) {
  try {
    importSave(raw);
    renderSound();
    renderHint();
    renderAll(); $('dialog').close(); toast('存档已导入');
    return true;
  } catch {
    toast('存档格式无效，请粘贴或选择本网站导出的 JSON 存档');
    return false;
  }
}

/* 存档数据对话框：导出、导入、清空。 */
export function openSaveData() {
    openDialog('存档数据', `
      <p class="muted">存档仅保存在当前设备的浏览器本地存储中。更换设备时，请先复制下方 JSON 文本或下载文件，再于新设备导入。</p>
      <textarea id="saveBox" spellcheck="false"></textarea>
      <div class="row">
        <button class="btn" id="exportCopy" type="button">导出并复制</button>
        <button class="btn" id="exportFile" type="button">下载文件</button>
        <button class="btn" id="importSave" type="button">导入这份数据</button>
        <button class="btn" id="importFileBtn" type="button">从文件导入</button>
        <button class="btn" id="clearSave" type="button">清除数据</button>
      </div>
      <input type="file" id="importFile" accept=".json,application/json" hidden>`);
    $('saveBox').value = JSON.stringify(save);
    $('exportCopy').onclick = async () => {
      const text = JSON.stringify(save);
      $('saveBox').value = text;
      try { await navigator.clipboard.writeText(text); toast('存档 JSON 已复制'); } catch { toast('复制失败，请手动全选文本框内容后复制'); }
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
    $('importSave').onclick = () => importSaveText($('saveBox').value);
    const fileInput = $('importFile');
    $('importFileBtn').onclick = () => { fileInput.value = ''; fileInput.click(); };
    fileInput.onchange = async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        $('saveBox').value = text;
        importSaveText(text);
      } catch {
        toast('存档文件读取失败，请重新选择有效的 JSON 文件');
      } finally {
        fileInput.value = '';
      }
    };
    $('clearSave').onclick = () => {
      if ($('clearSave').dataset.armed) {
        resetSave(freshSave()); persist(); renderSound(); renderHint(); renderAll(); $('dialog').close(); toast('本地存档已清空');
      } else {
        $('clearSave').dataset.armed = '1';
        $('clearSave').textContent = '再点一次确认';
      }
    };
}


