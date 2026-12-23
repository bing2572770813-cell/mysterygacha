/* 符号抽卡 · 入口：取数据 → 建卡池 → 建存档 → 交给 app/boot 起视图。
   纯逻辑在 js/core/*，卡面渲染在 js/ui/face.js，界面在 js/app/*。 */
import { ctx } from './app/ctx.js';
import { $ } from './app/dom.js';

/* 启动分段计时：各处打 performance mark，?act=perf 会把差值打出来，
   查「首屏这 100ms 花在哪」不用再猜。 */
const mark = name => { try { performance.mark('mystica:' + name); } catch {} };
mark('start');

// 分片加载：索引由构建内联在页面上（省一次往返），再并行取各套分片；取不到就退回整包
async function loadPoolData() {
  document.body.dataset.loading = '1';
  try {
    let index = null;
    const inline = document.getElementById('poolIndex');
    if (inline) {
      try { index = JSON.parse(inline.textContent); } catch { index = null; }
    }
    if (!index) {
      const idxRes = await fetch('data/index.json');
      if (!idxRes.ok) throw new Error('no-index');
      index = await idxRes.json();
    }
    const urls = index.poolFile ? [index.poolFile] : Object.values(index.shards || {});
    const parts = await Promise.all(urls.map(u => fetch(u).then(r => {
      if (!r.ok) throw new Error('分片加载失败 ' + u);
      return r.json();
    })));
    /* 发布态是列式（键只写一次），这里还原成逐张的对象数组 */
    const cards = parts.flatMap(part => {
      if (!Array.isArray(part)) {
        const { keys, col } = part;
        const kLen = keys.length;
        const cols = new Array(kLen);
        for (let j = 0; j < kLen; j++) cols[j] = col[keys[j]];
        const n = cols[0] ? cols[0].length : 0;
        const out = new Array(n);
        for (let i = 0; i < n; i++) {
          const o = {};
          for (let j = 0; j < kLen; j++) {
            const v = cols[j][i];
            if (v !== null) o[keys[j]] = v;
          }
          out[i] = o;
        }
        return out;
      }
      return part;
    });
    return { ...index, cards };
  } catch (e) {
    const r = await fetch('data/cards.json');
    if (!r.ok) throw new Error('卡池加载失败 ' + r.status);
    return r.json();
  } finally {
    document.body.dataset.loading = '';
  }
}

/* 体系图版：可选资源。取不到就整段不渲染，卡池与抽卡不受影响。 */
async function loadPlates() {
  try {
    const pr = await fetch('img/plates/plates.json');
    if (pr.ok) return (await pr.json()) || {};
  } catch {}
  return {};
}

/* 卡面真图：有的卡用原版图，没有的回落字形。 */
async function loadArt() {
  try {
    const ar = await fetch('img/cards/manifest.json');
    if (ar.ok) return (await ar.json()) || {};
  } catch {}
  return {};
}

(async () => {
  /* 图版表与卡面清单和卡池互不依赖，一开始就一起发；
     图版表只在点开卡详情时用，不阻塞首屏可交互（到账后原地填入 ctx.plates）。 */
  ctx.plates = {};
  const platesPromise = loadPlates().then(plates => {
    if (plates && typeof plates === 'object') {
      for (const [setId, entry] of Object.entries(plates)) {
        if (entry && typeof entry === 'object' && entry.file) ctx.plates[setId] = { file: entry.file };
      }
    }
  });
  const artPromise = loadArt();

  let data;
  try {
    data = await loadPoolData();
  } catch (err) {
    const el = $('loadFail');
    if (el) el.hidden = false;
    const retry = $('loadRetry');
    if (retry) retry.onclick = () => location.reload();
    document.title = '卡池加载失败';
    return;
  }

  mark('data');
  ctx.pool = window.MysticaPool.createPool(data);
  ctx.data = data;
  mark('pool');
  window.__cardArt = await artPromise;
  mark('assets');
  void platesPromise;

  /* 存档要在卡池之后读（旧存档里可能有不存在的卡），
     其余模块也要在存档就位之后再载入，所以这里是动态 import。 */
  const { initSave } = await import('./app/store.js');
  initSave();
  mark('modules');

  const { boot } = await import('./app/boot.js');
  boot();
  mark('boot');
})().catch(err => {
  document.body.insertAdjacentHTML('afterbegin', `<pre style="color:#f88;padding:16px">加载失败：${err.message}</pre>`);
});
