/* 设置、凡例与手札存档（导出 / 导入含 v1->v2 迁移 / 清空）。零 innerHTML。 */
import { ctx } from '../ctx.js';
import { $, h, toast, openDialog } from '../dom.js';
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
  const b = $('soundToggle');
  if (!b || !ctx.save) return;
  b.textContent = ctx.save.sound ? '声效 开' : '声效 关';
  b.setAttribute('aria-pressed', ctx.save.sound ? 'true' : 'false');
}

export function bindSoundToggle() {
  const b = $('soundToggle');
  if (!b || b.dataset.bound) return;
  b.dataset.bound = '1';
  b.onclick = () => {
    ctx.save.sound = !ctx.save.sound;
    persist();
    renderSound();
    if (ctx.save.sound) sfx.note();
    toast(ctx.save.sound ? '书房声效已开启' : '书房声效已静音');
  };
}

export function openSettings() {
  const soundBtn = h('button', {
    class: 'btn tiny',
    id: 'setSound',
    type: 'button',
    text: ctx.save.sound ? '开' : '关',
    onClick: () => {
      ctx.save.sound = !ctx.save.sound;
      persist();
      renderSound();
      soundBtn.textContent = ctx.save.sound ? '开' : '关';
    },
  });

  const motionOn = document.body.classList.contains('reduce-motion');
  const motionBtn = h('button', {
    class: 'btn tiny',
    id: 'setMotion',
    type: 'button',
    text: motionOn ? '开' : '关',
    onClick: () => {
      const on = document.body.classList.toggle('reduce-motion');
      writeMotionPref(on);
      motionBtn.textContent = on ? '开' : '关';
      toast(on ? '已开启弱化动效' : '已恢复常规动效');
    },
  });

  const body = h('div', { class: 'settings-body' },
    h('div', { class: 'set-row' }, h('span', { text: '书房声效' }), soundBtn),
    h('div', { class: 'set-row' }, h('span', { text: '弱化动效（关闭 3D 翻牌与微尘）' }), motionBtn),
    h('p', { class: 'muted', style: { marginTop: '12px' }, text: '手札记录与个人批注仅存于当前设备的浏览器本地存储，零服务器上传。导出或迁移请使用页脚「手札存档」。' }),
  );
  openDialog('书房设置', body);
}

export function openHelp() {
  const items = [
    ['案头展开', '在「单版研读」或「三牌展开（溯源 · 观照 · 远象）」间自由切换；三牌位仅作比较符号学研读视角，点击黄铜图版即可 3D 翻开细读。'],
    ['手札批注', '每一张图版都支持撰写与保存个人研究批注，纯文本存于本地 v2 手札；在「索引 → 已批注」中可随时回看。'],
    ['跨传统共鸣', '检视图版时，系统会依据元素、天象、材质与释义母题，在其它文化传统中检索 2–4 张共鸣图版，一键跨文化对照。'],
    ['线索录', '全典共收录 800 版符号文献。尚未启封的条目以「线索卡」呈现传统、时代与象数提示，可随时取至案头启封，无任何抽卡门槛。'],
  ];

  const dl = h('dl', { class: 'detail-grid' },
    items.flatMap(([dt, dd]) => [h('dt', { text: dt }), h('dd', { text: dd })]),
  );

  const body = h('div', { class: 'help-body' },
    h('p', { class: 'help-lead', text: '《暗夜秘典手札》是一部面向比较符号学与文化史爱好者的静态电子图典。' }),
    dl,
    h('p', { class: 'muted', style: { marginTop: '14px' }, text: '凡例声明：本站所有条目均作符号学史与图像源流呈现，标注公共领域文献出处，不构成任何仪式指导或功效承诺。' }),
  );
  openDialog('凡例与说明', body);
}

function importSaveText(raw) {
  try {
    importSave(raw);
    ctx.renderAll();
    const dlg = $('dialog');
    if (dlg && dlg.open) dlg.close();
    toast('手札已导入并完成版本校验');
    return true;
  } catch (err) {
    toast(err && err.message ? err.message : '存档无法识别');
    return false;
  }
}

export function openSaveData() {
  const saveBox = h('textarea', {
    id: 'saveBox',
    spellcheck: 'false',
    'aria-label': '手札存档 JSON 数据',
    value: JSON.stringify(ctx.save),
  });

  const fileInput = h('input', {
    type: 'file',
    id: 'importFile',
    accept: '.json,application/json',
    hidden: true,
    onChange: async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        saveBox.value = text;
        importSaveText(text);
      } catch {
        toast('文件读取失败');
      } finally {
        fileInput.value = '';
      }
    },
  });

  const clearBtn = h('button', {
    class: 'btn',
    id: 'clearSave',
    type: 'button',
    text: '清空手札',
    onClick: () => {
      if (clearBtn.dataset.armed) {
        resetSave(freshSave());
        persist();
        ctx.renderAll();
        const dlg = $('dialog');
        if (dlg && dlg.open) dlg.close();
        toast('已清空手札记录');
      } else {
        clearBtn.dataset.armed = '1';
        clearBtn.textContent = '再点一次确认清空';
      }
    },
  });

  const body = h('div', { class: 'save-data-body' },
    h('p', { class: 'muted', text: '手札存档（含已启封图版、书签与全部批注）仅存在当前设备的浏览器里。兼容导入旧版 v1 存档并自动无损升级为 v2。' }),
    saveBox,
    h('div', { class: 'row' },
      h('button', {
        class: 'btn',
        id: 'exportCopy',
        type: 'button',
        text: '复制 JSON',
        onClick: async () => {
          const text = JSON.stringify(ctx.save);
          saveBox.value = text;
          try { await navigator.clipboard.writeText(text); toast('已复制到剪贴板'); } catch { toast('复制失败，请手动全选'); }
        },
      }),
      h('button', {
        class: 'btn',
        id: 'exportFile',
        type: 'button',
        text: '下载备份',
        onClick: () => {
          const blob = new Blob([JSON.stringify(ctx.save, null, 2)], { type: 'application/json' });
          const a = document.createElement('a');
          const d = new Date();
          const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
          a.href = URL.createObjectURL(blob);
          a.download = `nocturne-grimoire-save-${stamp}.json`;
          a.click();
          URL.revokeObjectURL(a.href);
        },
      }),
      h('button', {
        class: 'btn primary',
        id: 'importSave',
        type: 'button',
        text: '导入数据',
        onClick: () => importSaveText(saveBox.value),
      }),
      h('button', {
        class: 'btn',
        id: 'importFileBtn',
        type: 'button',
        text: '从文件导入',
        onClick: () => { fileInput.value = ''; fileInput.click(); },
      }),
      clearBtn,
    ),
    fileInput,
  );

  openDialog('手札存档', body);
}
