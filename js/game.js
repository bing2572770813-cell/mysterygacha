/* 符号抽卡 · 入口：取数据 → 建卡池 → 建存档 → 交给 app/boot 起视图。
   纯逻辑在 js/core/*，卡面渲染在 js/ui/face.js，界面在 js/app/*。 */
import { ctx } from './app/ctx.js';
import { $ } from './app/dom.js';

// 分片加载：先取索引（约 6KB），再并行取各套分片；索引缺失时退回整包
async function loadPoolData() {
  document.body.dataset.loading = '1';
  try {
    const idxRes = await fetch('data/index.json');
    if (!idxRes.ok) throw new Error('no-index');
    const index = await idxRes.json();
    const urls = Object.values(index.shards || {});
    const parts = await Promise.all(urls.map(u => fetch(u).then(r => {
      if (!r.ok) throw new Error('分片加载失败 ' + u);
      return r.json();
    })));
    return { ...index, cards: parts.flat() };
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

  ctx.pool = window.MysticaPool.createPool(data);
  ctx.data = data;
  ctx.plates = await loadPlates();
  window.__cardArt = await loadArt();

  /* 存档要在卡池之后读（旧存档里可能有不存在的卡），
     其余模块也要在存档就位之后再载入，所以这里是动态 import。 */
  const { initSave } = await import('./app/store.js');
  initSave();

  const { boot } = await import('./app/boot.js');
  boot();
})().catch(err => {
  document.body.insertAdjacentHTML('afterbegin', `<pre style="color:#f88;padding:16px">加载失败：${err.message}</pre>`);
});
