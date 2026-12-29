/* 设置与说明：音效、降级、离线缓存清理、存档导入确认与备份恢复、选择性重置、玩法与数值说明。 */
import { ctx } from './../ctx.js';
import { $, esc, fmt, toast, announce, openDialog } from './../dom.js';
import { sfx } from './../sfx.js';
import { shortcutsDialogHtml } from './../shortcuts.js';
import { persist, resetSave, freshSave, importSave, migrate, levelState } from './../store.js';
import { openPackDetails } from './../pack-details.js';
import { FEATURES } from './../features.js';
import { COLLECTION_MILESTONES } from './../progression.js';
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

export const BACKUP_KEY = 'mystica-save-backup-1';
const CACHE_PREFIX = 'mystica-';
const KNOWN_SAVE_KEYS = ['v', 'cards', 'pulls', 'stardust', 'pity', 'exp', 'history', 'achieved'];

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

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${Math.round(n)} B`;
}

function formatBackupTime(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return '未知时间';
  const d = new Date(n);
  if (Number.isNaN(d.getTime())) return '未知时间';
  const p = v => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function saveMetrics(s) {
  const src = s && typeof s === 'object' ? s : {};
  return {
    cards: src.cards && typeof src.cards === 'object' ? Object.keys(src.cards).length : 0,
    pulls: Math.max(0, Math.floor(Number(src.pulls) || 0)),
    stardust: Math.max(0, Math.floor(Number(src.stardust) || 0)),
    history: Array.isArray(src.history) ? src.history.length : 0,
  };
}

export function parseIncomingSave(raw) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) {
    throw new Error('存档内容为空，请先粘贴或选择 JSON 存档');
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const detail = err && err.message ? err.message : '语法错误';
    throw new Error(`JSON 解析失败：${detail}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('存档格式无效：顶层必须是 JSON 对象');
  }
  const hasKnownKey = KNOWN_SAVE_KEYS.some(k => Object.prototype.hasOwnProperty.call(parsed, k));
  if (!hasKnownKey) {
    throw new Error('存档结构无效：缺少必要的存档字段（如 cards、pulls 或 stardust）');
  }
  const migrated = migrate(parsed, { strict: true });
  return { migrated, rawJson: text };
}

export function writePreImportBackup(currentSave = ctx.save) {
  try {
    const payload = {
      savedAt: Date.now(),
      save: JSON.parse(JSON.stringify(currentSave)),
    };
    localStorage.setItem(BACKUP_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function readPreImportBackup() {
  try {
    const raw = localStorage.getItem(BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.save || typeof parsed.save !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function restorePreImportBackup() {
  const backup = readPreImportBackup();
  if (!backup) return false;
  importSave(backup.save);
  renderSound();
  renderHint();
  renderAll();
  return true;
}

export async function inspectOfflineCaches() {
  const cApi = typeof caches !== 'undefined' ? caches : null;
  if (!cApi || typeof cApi.keys !== 'function') {
    return { supported: false, cacheCount: 0, entryCount: 0, mediaCount: 0, usageBytes: 0 };
  }
  try {
    const allKeys = await cApi.keys();
    const matched = allKeys.filter(k => String(k).startsWith(CACHE_PREFIX));
    const keys = matched.length ? matched : allKeys;
    let entryCount = 0;
    let mediaCount = 0;
    for (const k of keys) {
      try {
        const cache = await cApi.open(k);
        const reqs = await cache.keys();
        entryCount += reqs.length;
        for (const req of reqs) {
          if (/\.(?:webp|png|jpe?g|svg|woff2)(?:\?|$)/i.test(req.url || '')) mediaCount += 1;
        }
      } catch {}
    }
    let usageBytes = 0;
    try {
      if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        if (est && Number.isFinite(est.usage)) usageBytes = est.usage;
      }
    } catch {}
    return { supported: true, cacheCount: keys.length, entryCount, mediaCount, usageBytes };
  } catch {
    return { supported: false, cacheCount: 0, entryCount: 0, mediaCount: 0, usageBytes: 0 };
  }
}

export async function clearOfflineCaches() {
  const info = await inspectOfflineCaches();
  const cApi = typeof caches !== 'undefined' ? caches : null;
  if (!cApi || typeof cApi.keys !== 'function') {
    return { supported: false, clearedCaches: 0, clearedEntries: 0 };
  }
  try {
    const allKeys = await cApi.keys();
    const matched = allKeys.filter(k => String(k).startsWith(CACHE_PREFIX));
    const keys = matched.length ? matched : allKeys;
    let clearedCaches = 0;
    for (const k of keys) {
      if (await cApi.delete(k)) clearedCaches += 1;
    }
    return { supported: true, clearedCaches, clearedEntries: info.entryCount };
  } catch {
    return { supported: false, clearedCaches: 0, clearedEntries: 0 };
  }
}

function formatCacheDesc(info) {
  if (!info.supported) return '当前环境不支持离线缓存管理';
  if (info.entryCount <= 0) return '当前无离线或图片缓存（不影响本地存档）';
  const sizeStr = formatBytes(info.usageBytes);
  const mediaStr = info.mediaCount > 0 ? `，含 ${info.mediaCount} 项图片/字体` : '';
  return `已缓存 ${info.entryCount} 项资源${mediaStr}${sizeStr ? `（约 ${sizeStr}）` : ''}；清理不影响本地存档`;
}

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
    <div class="setting-row setting-cache">
      <div class="setting-row-text">
        <span class="setting-row-title">离线与图片缓存</span>
        <span class="setting-row-desc" id="offlineCacheDesc">正在统计离线缓存…</span>
      </div>
      <button class="btn tiny" id="clearOfflineCache" type="button">清理缓存</button>
    </div>
    <p class="muted settings-note">进度仅保存在当前设备的浏览器本地存储中；如需导出、导入或选择性重置，请点击页脚「存档数据」。</p>`);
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

  const refreshCacheUi = async () => {
    const info = await inspectOfflineCaches();
    const descEl = $('offlineCacheDesc');
    if (descEl) descEl.textContent = formatCacheDesc(info);
    const btn = $('clearOfflineCache');
    if (btn) btn.disabled = !info.supported || info.entryCount <= 0;
  };
  refreshCacheUi();

  const clearCacheBtn = $('clearOfflineCache');
  if (clearCacheBtn) {
    clearCacheBtn.onclick = async () => {
      const res = await clearOfflineCaches();
      await refreshCacheUi();
      if (!res.supported) {
        toast('当前环境不支持离线缓存清理');
      } else if (res.clearedEntries > 0 || res.clearedCaches > 0) {
        toast(`已清理 ${res.clearedEntries} 项离线缓存`);
      } else {
        toast('当前没有可清理的离线缓存');
      }
    };
  }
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

function showImportError(msg) {
  const errEl = $('saveImportError');
  if (errEl) {
    errEl.textContent = msg;
    errEl.hidden = false;
  }
  toast(msg);
}

function openImportConfirm(rawJson, migrated) {
  const cur = saveMetrics(ctx.save);
  const inc = saveMetrics(migrated);
  openDialog('确认导入存档', `
    <p class="muted">导入将覆盖当前浏览器中的存档。请核对以下数据对比，确认无误后再继续：</p>
    <table class="save-diff-table">
      <thead>
        <tr>
          <th scope="col">项目</th>
          <th scope="col" class="is-num">当前存档</th>
          <th scope="col" class="is-num">待导入存档</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>已收录符号</td><td class="is-num">${esc(fmt(cur.cards))} 张</td><td class="is-num is-strong">${esc(fmt(inc.cards))} 张</td></tr>
        <tr><td>累计抽数</td><td class="is-num">${esc(fmt(cur.pulls))} 抽</td><td class="is-num is-strong">${esc(fmt(inc.pulls))} 抽</td></tr>
        <tr><td>当前星辰</td><td class="is-num">${esc(fmt(cur.stardust))}</td><td class="is-num is-strong">${esc(fmt(inc.stardust))}</td></tr>
        <tr><td>抽卡记录</td><td class="is-num">${esc(fmt(cur.history))} 条</td><td class="is-num is-strong">${esc(fmt(inc.history))} 条</td></tr>
      </tbody>
    </table>
    <p class="muted save-diff-note">确认覆盖前，系统会自动将当前存档备份至本地存储，可在「存档数据」中一键恢复。</p>
    <div class="row">
      <button class="btn" id="cancelImportBtn" type="button">返回修改</button>
      <button class="btn primary" id="confirmImportBtn" type="button">确认覆盖导入</button>
    </div>`);

  const cancelBtn = $('cancelImportBtn');
  if (cancelBtn) {
    cancelBtn.onclick = () => {
      openSaveData(rawJson);
    };
  }
  const confirmBtn = $('confirmImportBtn');
  if (confirmBtn) {
    confirmBtn.onclick = () => {
      try {
        writePreImportBackup(ctx.save);
        importSave(rawJson);
        renderSound();
        renderHint();
        renderAll();
        const dlg = $('dialog');
        if (dlg && dlg.open) dlg.close();
        toast('存档已导入（已自动备份原存档）');
      } catch (err) {
        const msg = (err && err.message) ? err.message : '存档导入失败';
        openSaveData(rawJson);
        showImportError(msg);
      }
    };
  }
}

function beginImportFlow(raw) {
  try {
    const { migrated, rawJson } = parseIncomingSave(raw);
    openImportConfirm(rawJson, migrated);
    return true;
  } catch (err) {
    const msg = (err && err.message) ? err.message : '存档格式无效';
    showImportError(msg);
    return false;
  }
}

function performSelectiveReset(preservePrefs) {
  const prevSound = !sfx.isMuted();
  const prevSeenHint = Boolean(ctx.save && ctx.save.seenHint);
  const next = freshSave();
  if (preservePrefs) {
    next.sound = prevSound;
    next.seenHint = prevSeenHint;
  }
  resetSave(next);
  if (!preservePrefs) {
    writeMotionPref(false);
    applyMotionPref(false);
    writeAutoSkipPref(false);
    setSingleKeyShortcutsEnabled(true);
    sfx.setMuted(true);
  }
  persist();
  renderSound();
  renderHint();
  renderAll();
}

/* 存档数据对话框：导出、安全导入确认、备份恢复、选择性重置。 */
export function openSaveData(initialText = null) {
  const backup = readPreImportBackup();
  const backupBarHtml = backup ? (() => {
    const bm = saveMetrics(backup.save);
    return `<div class="save-backup-bar">
      <span>导入前备份（${esc(formatBackupTime(backup.savedAt))} · ${esc(fmt(bm.cards))} 张 / ${esc(fmt(bm.pulls))} 抽）</span>
      <button class="btn tiny" id="restoreBackupBtn" type="button">恢复备份</button>
    </div>`;
  })() : '';

  const histLen = Array.isArray(ctx.save.history) ? ctx.save.history.length : 0;

  openDialog('存档数据', `
    <p class="muted">存档仅保存在当前设备的浏览器本地存储中。更换设备时，请先复制下方 JSON 文本或下载文件，再于新设备导入。</p>
    ${backupBarHtml}
    <textarea id="saveBox" spellcheck="false"></textarea>
    <div class="save-error" id="saveImportError" role="alert" hidden></div>
    <div class="row">
      <button class="btn" id="exportCopy" type="button">导出并复制</button>
      <button class="btn" id="exportFile" type="button">下载文件</button>
      <button class="btn" id="importSave" type="button">导入这份数据</button>
      <button class="btn" id="importFileBtn" type="button">从文件导入</button>
    </div>
    <div class="save-reset-box">
      <label class="save-opt"><input type="checkbox" id="preservePrefs" checked> 重置存档时保留偏好设置（音效、弱化动效、自动跳过、快捷键）</label>
      <div class="row">
        <button class="btn" id="clearHistorySave" type="button"${histLen > 0 ? '' : ' disabled'}>仅清空抽卡记录</button>
        <button class="btn" id="clearSave" type="button">清除数据</button>
      </div>
    </div>
    <input type="file" id="importFile" accept=".json,application/json" hidden>`);

  const saveBox = $('saveBox');
  saveBox.value = initialText !== null ? String(initialText) : JSON.stringify(save);

  const preserveBox = $('preservePrefs');
  if (preserveBox && preserveBox.checked === undefined) preserveBox.checked = true;

  const restoreBtn = $('restoreBackupBtn');
  if (restoreBtn) {
    restoreBtn.onclick = () => {
      if (restoreBtn.dataset.armed) {
        if (restorePreImportBackup()) {
          const dlg = $('dialog');
          if (dlg && dlg.open) dlg.close();
          toast('已恢复导入前备份');
        } else {
          toast('未找到可恢复的备份');
        }
      } else {
        restoreBtn.dataset.armed = '1';
        restoreBtn.textContent = '再点一次确认恢复';
      }
    };
  }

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
  $('importSave').onclick = () => beginImportFlow($('saveBox').value);

  const fileInput = $('importFile');
  $('importFileBtn').onclick = () => { fileInput.value = ''; fileInput.click(); };
  fileInput.onchange = async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      $('saveBox').value = text;
      beginImportFlow(text);
    } catch {
      showImportError('存档文件读取失败，请重新选择有效的 JSON 文件');
    } finally {
      fileInput.value = '';
    }
  };

  const clearHistBtn = $('clearHistorySave');
  if (clearHistBtn) {
    clearHistBtn.onclick = () => {
      if (!Array.isArray(ctx.save.history) || ctx.save.history.length === 0) return;
      if (clearHistBtn.dataset.armed) {
        ctx.save.history = [];
        persist();
        renderAll();
        $('saveBox').value = JSON.stringify(ctx.save);
        clearHistBtn.disabled = true;
        clearHistBtn.textContent = '仅清空抽卡记录';
        delete clearHistBtn.dataset.armed;
        toast('抽卡记录已清空（图鉴与保底已保留）');
      } else {
        clearHistBtn.dataset.armed = '1';
        clearHistBtn.textContent = '再点一次确认清空记录';
      }
    };
  }

  $('clearSave').onclick = () => {
    if ($('clearSave').dataset.armed) {
      const keepPrefs = preserveBox ? preserveBox.checked !== false : true;
      performSelectiveReset(keepPrefs);
      const dlg = $('dialog');
      if (dlg && dlg.open) dlg.close();
      toast(keepPrefs ? '本地存档已清空（偏好设置已保留）' : '本地存档与偏好设置已全部重置');
    } else {
      $('clearSave').dataset.armed = '1';
      $('clearSave').textContent = '再点一次确认';
    }
  };
}
