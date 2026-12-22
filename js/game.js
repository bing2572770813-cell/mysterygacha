/* 博物学田野档案 · 入口：取数据 → 建卡池 → 迁移/载入 v2 存档 → 启动田野目录与对照台。 */
import { ctx } from './app/ctx.js';
import { $ } from './app/dom.js';

const mark = name => { try { performance.mark('mystica:' + name); } catch {} };
mark('start');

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
  } catch {
    const r = await fetch('data/cards.json');
    if (!r.ok) throw new Error('卡池加载失败 ' + r.status);
    return r.json();
  } finally {
    document.body.dataset.loading = '';
  }
}

async function loadArt() {
  try {
    const ar = await fetch('img/cards/manifest.json');
    if (ar.ok) return (await ar.json()) || {};
  } catch {}
  return {};
}

(async () => {
  const artPromise = loadArt();

  let data;
  try {
    data = await loadPoolData();
  } catch {
    const el = $('loadFail');
    if (el) el.hidden = false;
    const retry = $('loadRetry');
    if (retry) retry.onclick = () => location.reload();
    document.title = '档案目录加载失败';
    return;
  }

  mark('data');
  ctx.pool = window.MysticaPool.createPool(data);
  ctx.data = data;
  mark('pool');
  window.__cardArt = await artPromise;
  mark('assets');

  const { initSave } = await import('./app/store.js');
  initSave();
  mark('modules');

  const { boot } = await import('./app/boot.js');
  boot();
  mark('boot');
})().catch(err => {
  const pre = document.createElement('pre');
  pre.style.color = '#8c3b2b';
  pre.style.padding = '16px';
  pre.textContent = `加载失败：${err && err.message ? err.message : String(err)}`;
  document.body.prepend(pre);
});
