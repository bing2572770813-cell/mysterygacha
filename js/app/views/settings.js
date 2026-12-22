/* 档案数据管理（导出 / 导入 v1·v2 存档 / 重置）与博物学说明弹窗。零 innerHTML 安全构建。 */
import { ctx } from '../ctx.js';
import { h, openDialog, closeDialog, toast } from '../dom.js';
import { freshSave, importSave, resetSave, stats } from '../store.js';

export function openSaveData() {
  const st = stats();
  const textarea = h('textarea', {
    id: 'saveBox',
    class: 'save-box',
    rows: '7',
    'aria-label': '存档 JSON 数据',
  });
  textarea.value = JSON.stringify(ctx.save, null, 2);

  const fileInput = h('input', {
    id: 'importFile',
    type: 'file',
    accept: '.json,application/json',
    hidden: true,
  });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      importSave(text);
      ctx.renderAll();
      toast('档案数据已导入（兼容 v1 → v2 自动迁移）');
      closeDialog();
    } catch (err) {
      toast(err && err.message ? err.message : '存档无法识别');
    }
  });

  let armedReset = false;
  const resetBtn = h('button', {
    id: 'resetSaveBtn',
    class: 'btn btn-vermilion',
    type: 'button',
    onclick: () => {
      if (!armedReset) {
        armedReset = true;
        resetBtn.textContent = '再次点击确认清空';
        return;
      }
      resetSave(freshSave());
      ctx.renderAll();
      toast('已重置田野档案进度');
      closeDialog();
    },
  }, '清空本地档案');

  const content = h('div', { class: 'settings-sheet' },
    h('p', { class: 'muted' }, `当前本地存档版本 v${ctx.save.v} · 已建档 ${st.discovered} / ${st.total} 条 · 已摘录 ${st.bookmarks} 条。支持导入旧版 v1 存档并自动保留全部已收录图版。`),
    textarea,
    fileInput,
    h('div', { class: 'settings-actions' },
      h('button', {
        id: 'copySaveBtn',
        class: 'btn btn-outline',
        type: 'button',
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(textarea.value);
            toast('已复制档案 JSON');
          } catch {
            textarea.select();
            toast('请手动复制文本框内容');
          }
        },
      }, '复制 JSON'),
      h('button', {
        id: 'importTextBtn',
        class: 'btn btn-accent',
        type: 'button',
        onclick: () => {
          try {
            importSave(textarea.value);
            ctx.renderAll();
            toast('已导入并同步档案');
            closeDialog();
          } catch (err) {
            toast(err && err.message ? err.message : '存档格式无效');
          }
        },
      }, '导入文本框'),
      h('button', {
        id: 'importFileBtn',
        class: 'btn btn-outline',
        type: 'button',
        onclick: () => fileInput.click(),
      }, '从文件导入'),
      resetBtn,
    ),
  );

  openDialog('田野档案数据（v2）', content);
}

export function openGuide() {
  const content = h('div', { class: 'guide-sheet' },
    h('h3', null, '博物学田野档案 · 使用说明'),
    h('ul', { class: 'guide-list' },
      h('li', null, '每日沉思引题：按日期确定性生成一道比较图像学主题，可进行单张静观抽取或「过去 / 现在 / 未来」三牌展阅。'),
      h('li', null, '线索签与建档：尚未查阅的条目以线索签呈现馆藏编号、传统与母题线索；抽取或点击研读即可解锁完整博物馆图版。'),
      h('li', null, '实时分面检索：支持跨 800 张档案按关键词、19 个文化传统索引分栏、10 类图像母题、元素及建档状态即时筛选。'),
      h('li', null, '双版对照台：可将任意两张图版钉入 A / B 栏，或一键生成「随机跨传统对照」，自动标出共同母题与文化差异。'),
    ),
    h('p', { class: 'muted' }, '学术与合规声明：本站全部条目仅作符号学史、民俗学与比较图像学呈现，不作任何超自然功效承诺或仪式操作指导。'),
  );
  openDialog('档案编目说明', content);
}
