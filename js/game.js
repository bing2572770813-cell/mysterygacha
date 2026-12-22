/* 静谧圣物匣 · 入口：载入 800 枚藏品目录 → 构建编目索引 → 迁移并初始化 v2 存档 → 启动三室视图。 */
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
    if (!r.ok) throw new Error('藏品目录加载失败 ' + r.status);
    return r.json();
  } finally {
    document.body.dataset.loading = '';
  }
}

async function loadPlates() {
  try {
    const pr = await fetch('img/plates/plates.json');
    if (pr.ok) return (await pr.json()) || {};
  } catch {}
  return {};
}

async function loadArt() {
  try {
    const ar = await fetch('img/cards/manifest.json');
    if (ar.ok) return (await ar.json()) || {};
  } catch {}
  return {};
}

function showFatalError(message) {
  const pre = document.createElement('pre');
  pre.className = 'fatal-error';
  pre.textContent = `加载失败：${String(message || '未知错误')}`;
  document.body.prepend(pre);
}

(async () => {
  const assets = Promise.all([loadPlates(), loadArt()]);

  let data;
  try {
    data = await loadPoolData();
  } catch {
    const el = $('loadFail');
    if (el) el.hidden = false;
    const retry = $('loadRetry');
    if (retry) retry.onclick = () => location.reload();
    document.title = '静谧圣物匣 · 目录加载失败';
    return;
  }

  mark('data');
  ctx.pool = window.MysticaPool.createPool(data);
  ctx.data = data;
  ctx.catalog = window.MysticaReliquary.buildCatalog(data.cards);
  mark('pool');

  const [plates, art] = await assets;
  ctx.plates = plates;
  window.__cardArt = art;
  mark('assets');

  const { initSave } = await import('./app/store.js');
  initSave();
  mark('modules');

  const { boot } = await import('./app/boot.js');
  boot();
  mark('boot');
})().catch(err => {
  showFatalError(err && err.message ? err.message : String(err));
});
