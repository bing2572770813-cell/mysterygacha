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
        const n = col[keys[0]].length;
        const out = new Array(n);
        for (let i = 0; i < n; i++) {
          const o = {};
          for (const k of keys) if (col[k][i] !== null) o[k] = col[k][i];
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

/* 兼容发布态精简图版表（{ [setId]: file }）与源码完整表（{ [setId]: { file, ... } }） */
export function expandPlates(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [setId, val] of Object.entries(raw)) {
    const file = typeof val === 'string' ? val : val && typeof val === 'object' ? val.file : '';
    if (typeof file === 'string' && file) out[setId] = { file };
  }
  return out;
}

/* 兼容发布态精简卡面清单（{ _c: 1, ids, noThumb, v2 } 或 { v: 1, ids, ex }）与源码完整清单（{ [id]: { file, thumb?, v?, ... } }） */
export function expandArt(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  if (raw._c === 1 && Array.isArray(raw.ids)) {
    const noThumb = new Set(Array.isArray(raw.noThumb) ? raw.noThumb : []);
    const v2 = new Set(Array.isArray(raw.v2) ? raw.v2 : []);
    for (const id of raw.ids) {
      if (typeof id !== 'string' || !id) continue;
      const item = { file: `img/cards/${id}.webp` };
      if (!noThumb.has(id)) item.thumb = `img/thumbs/${id}.webp`;
      if (v2.has(id)) item.v = 2;
      out[id] = item;
    }
    return out;
  }
  if (raw.v === 1 && Array.isArray(raw.ids)) {
    for (const id of raw.ids) {
      if (typeof id === 'string' && id) {
        out[id] = { file: `img/cards/${id}.webp`, thumb: `img/thumbs/${id}.webp` };
      }
    }
    if (raw.ex && typeof raw.ex === 'object') {
      for (const [id, e] of Object.entries(raw.ex)) {
        if (!e || typeof e !== 'object') continue;
        const item = {};
        if (e.file) item.file = e.file;
        if (e.thumb) item.thumb = e.thumb;
        if (e.v) item.v = e.v;
        out[id] = item;
      }
    }
    return out;
  }
  for (const [id, e] of Object.entries(raw)) {
    if (!e || typeof e !== 'object') continue;
    const item = {};
    if (e.file) item.file = e.file;
    if (e.thumb) item.thumb = e.thumb;
    if (e.v) item.v = e.v;
    out[id] = item;
  }
  return out;
}

/* 体系图版：可选资源。取不到就整段不渲染，卡池与抽卡不受影响。 */
async function loadPlates() {
  try {
    const pr = await fetch('img/plates/plates.json');
    if (pr.ok) return expandPlates(await pr.json());
  } catch {}
  return {};
}

/* 卡面真图：有的卡用原版图，没有的回落字形。 */
async function loadArt() {
  try {
    const ar = await fetch('img/cards/manifest.json');
    if (ar.ok) return expandArt(await ar.json());
  } catch {}
  return {};
}

if (!globalThis.__MYSTICA_TEST__) {
(async () => {
  /* 图版表与卡面清单和卡池互不依赖，一开始就一起发，
     别让两个小 JSON 串行等两轮往返。 */
  const assets = Promise.all([loadPlates(), loadArt()]);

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
  const [plates, art] = await assets;
  ctx.plates = plates;
  window.__cardArt = art;
  mark('assets');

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
}
