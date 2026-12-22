/* 设置、馆藏说明与本地档案导入导出：全程安全 DOM 构造，零 innerHTML。 */
import { ctx } from '../ctx.js';
import { $, h, toast, openDialog, closeDialog } from '../dom.js';
import { sfx } from '../sfx.js';
import { persist, resetSave, freshSave, importSave } from '../store.js';

const MOTION_KEY = 'mystica-reduce-motion';

function readMotionPref() {
  try { return localStorage.getItem(MOTION_KEY) === '1'; } catch { return false; }
}

function writeMotionPref(on) {
  try { localStorage.setItem(MOTION_KEY, on ? '1' : '0'); } catch {}
}

function applyMotionPref(on) {
  if (typeof document !== 'undefined' && document.body && document.body.classList) {
    document.body.classList.toggle('reduce-motion', !!on);
  }
}

applyMotionPref(readMotionPref());

export function renderSound() {
  const btn = $('soundToggle');
  if (!btn || !ctx.save) return;
  btn.textContent = ctx.save.sound ? '清音 开' : '清音 关';
  btn.setAttribute('aria-pressed', ctx.save.sound ? 'true' : 'false');
}

export function toggleSound() {
  if (!ctx.save) return;
  ctx.save.sound = !ctx.save.sound;
  persist();
  renderSound();
  if (ctx.save.sound) sfx.chime();
  toast(ctx.save.sound ? '清音已开启' : '清音已关闭');
}

export function openSettings() {
  const soundBtn = h('button', {
    class: 'btn tiny',
    id: 'setSound',
    type: 'button',
    onClick: () => {
      toggleSound();
      soundBtn.textContent = ctx.save.sound ? '开' : '关';
    },
  }, ctx.save && ctx.save.sound ? '开' : '关');

  const motionBtn = h('button', {
    class: 'btn tiny',
    id: 'setMotion',
    type: 'button',
    onClick: () => {
      const on = document.body.classList.toggle('reduce-motion');
      writeMotionPref(on);
      motionBtn.textContent = on ? '开' : '关';
      toast(on ? '已开启弱化动效' : '已关闭弱化动效');
    },
  }, document.body && document.body.classList && document.body.classList.contains('reduce-motion') ? '开' : '关');

  const content = h('div', { class: 'settings-panel' },
    h('div', { class: 'set-row' }, h('span', null, '静室清音'), soundBtn),
    h('div', { class: 'set-row' }, h('span', null, '弱化动效'), motionBtn),
    h('p', { class: 'muted', style: { marginTop: '14px' } }, '典藏记录仅保存在当前浏览器的本地存储中。如需备份或迁移旧版存档，请在页脚打开「档案数据」。'),
  );
  openDialog('设置', content);
}

export function openHelp() {
  const dl = h('dl', { class: 'help-list' },
    h('dt', null, '静室抽签'),
    h('dd', null, '每次自八百枚公共领域符号图版中平权静取一枚，呈示其图像、文献出处与文化脉络，不设稀有度分级或抽卡保底。'),
    h('dt', null, '三牌占阵'),
    h('dd', null, '于素色垫布上布设「过去 / 现在 / 未来」三枚图版，可逐枚启封或全部展开，并生成基于比较符号学特征的静观映照。'),
    h('dt', null, '线索典藏'),
    h('dd', null, '按 19 个文化传统编排全部 800 枚藏品。未遇逢条目以档案线索笺形式收录，遇逢后即亮起为完整图版。'),
    h('dt', null, '旧档兼容'),
    h('dd', null, '若此设备曾留存旧版 v1 存档，系统将自动无损迁移已收录的卡牌编号与收藏记录至 v2 圣物匣档案。'),
  );

  const content = h('div', { class: 'help-panel' },
    dl,
    h('p', { class: 'muted', style: { marginTop: '14px' } }, '本馆为非商业符号学史与图像文化典藏，仅作历史文献整理与静观阅读，不含任何仪式指导、超自然功效或运势承诺。'),
  );
  openDialog('馆藏说明', content);
}

function handleImportText(raw) {
  try {
    importSave(raw);
    ctx.renderAll();
    closeDialog();
    toast('已导入并迁移档案');
    return true;
  } catch {
    toast('档案格式无法识别');
    return false;
  }
}

export function openSaveData() {
  const box = h('textarea', {
    id: 'saveBox',
    spellcheck: 'false',
    'aria-label': '档案 JSON 数据',
    value: JSON.stringify(ctx.save),
  });

  const fileInput = h('input', {
    type: 'file',
    id: 'importFile',
    accept: '.json,application/json',
    hidden: true,
  });

  fileInput.onchange = async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      box.value = text;
      handleImportText(text);
    } catch {
      toast('文件读取失败');
    } finally {
      fileInput.value = '';
    }
  };

  const clearBtn = h('button', {
    class: 'btn subtle',
    id: 'clearSave',
    type: 'button',
    onClick: () => {
      if (clearBtn.dataset.armed) {
        resetSave(freshSave());
        persist();
        ctx.renderAll();
        closeDialog();
        toast('已重置本地档案');
      } else {
        clearBtn.dataset.armed = '1';
        clearBtn.textContent = '再点一次确认重置';
      }
    },
  }, '重置档案');

  const content = h('div', { class: 'save-panel' },
    h('p', { class: 'muted' }, '支持导入 v1 旧版存档与 v2 圣物匣备份（JSON）。数据仅留存于本地设备。'),
    box,
    h('div', { class: 'save-actions' },
      h('button', {
        class: 'btn',
        id: 'exportCopy',
        type: 'button',
        onClick: async () => {
          const text = JSON.stringify(ctx.save);
          box.value = text;
          try { await navigator.clipboard.writeText(text); toast('已复制档案 JSON'); }
          catch { toast('复制失败，请手动全选文本框'); }
        },
      }, '复制档案'),
      h('button', {
        class: 'btn',
        id: 'exportFile',
        type: 'button',
        onClick: () => {
          const blob = new Blob([JSON.stringify(ctx.save, null, 2)], { type: 'application/json' });
          const a = document.createElement('a');
          const d = new Date();
          const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
          a.href = URL.createObjectURL(blob);
          a.download = `sanctuary-reliquary-${stamp}.json`;
          a.click();
          URL.revokeObjectURL(a.href);
        },
      }, '下载备份'),
      h('button', {
        class: 'btn primary',
        id: 'importSave',
        type: 'button',
        onClick: () => handleImportText(box.value),
      }, '导入此份数据'),
      h('button', {
        class: 'btn',
        id: 'importFileBtn',
        type: 'button',
        onClick: () => { fileInput.value = ''; fileInput.click(); },
      }, '从文件导入'),
      clearBtn,
    ),
    fileInput,
  );

  openDialog('档案数据', content);
}
