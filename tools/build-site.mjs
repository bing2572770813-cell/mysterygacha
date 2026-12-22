// 组装可部署目录 dist/：只带运行时需要的文件。
import { copyFileSync, mkdirSync, rmSync, existsSync, readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';
const DIST = join(ROOT, 'dist');

if (existsSync(DIST)) rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

const items = [
  'index.html', 'about.html', 'sources.html', 'privacy.html', '404.html', 'robots.txt', 'manifest.webmanifest', 'sw.js',
  'css/style.css', 'css/page.css',
  'js/game.js', 'js/core', 'js/ui', 'js/app',
  'fonts/sub', 'fonts/OFL.txt',   // 字体是 SIL OFL：分发时必须随附许可证文本
  'data/index.json', 'data/sets',
  'img/apple-touch-icon.png', 'img/icon-192.png', 'img/icon-512.png', 'img/og-image.png',
  'img/plates', 'img/cards', 'img/thumbs',
];
let bytes = 0, files = 0;

/* 自己递归复制：这台机器上 node 的 fs.cpSync 复制目录会直接崩进程（0xC0000409），
   单文件 copyFileSync 正常，所以按文件走。 */
function copyTree(src, dest) {
  const st = statSync(src);
  if (st.isDirectory()) {
    mkdirSync(dest, { recursive: true });
    for (const n of readdirSync(src)) copyTree(join(src, n), join(dest, n));
  } else {
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(src, dest);
  }
}

for (const item of items) {
  const src = join(ROOT, item);
  if (!existsSync(src)) { console.warn('缺文件：', item); continue; }
  copyTree(src, join(DIST, item));
}
// 运行时用不到、且界面不再展示的字段从分片里去掉（构建用完整数据，发布用精简数据）
const RUNTIME_DROP = ['cite', 'citeLevel', 'rarity_basis', 'rarityHint'];
const setsDir = join(DIST, 'data/sets');
if (existsSync(setsDir)) {
  for (const f of readdirSync(setsDir).filter(n => n.endsWith('.json'))) {
    const p = join(setsDir, f);
    const arr = JSON.parse(readFileSync(p, 'utf8'));
    const slim = arr.map(c => { const o = { ...c }; for (const k of RUNTIME_DROP) delete o[k]; return o; });
    writeFileSync(p, JSON.stringify(slim));
  }

  /* 发布形态把 21 个分片合成一个 pool.json：启动时本来就要全量，
     分片只会多出 20 次往返。构建目录里仍保留分片，方便按套查看。 */
  const idxPath = join(DIST, 'data/index.json');
  const index = JSON.parse(readFileSync(idxPath, 'utf8'));
  const files = Object.values(index.shards || {});
  const cards = [];
  for (const rel of files) {
    const p = join(DIST, rel);
    if (existsSync(p)) cards.push(...JSON.parse(readFileSync(p, 'utf8')));
  }
  /* 列式存放：800 张卡字段名重复八百遍太贵，键只写一次，值按字段排成数组。
     体积减半，JSON.parse 的输入也小一半；运行时由 game.js 还原成对象数组。 */
  const keys = [...new Set(cards.flatMap(c => Object.keys(c)))];
  const col = {};
  for (const k of keys) col[k] = cards.map(c => (c[k] === undefined ? null : c[k]));
  writeFileSync(join(DIST, 'data/pool.json'), JSON.stringify({ v: 1, keys, col }));
  index.shards = {};
  index.poolFile = 'data/pool.json';
  writeFileSync(idxPath, JSON.stringify(index));
  for (const f of readdirSync(setsDir)) rmSync(join(setsDir, f), { force: true });
  rmSync(setsDir, { recursive: true, force: true });
}

// 托管配置放到站点根：/dist/_headers
const headersSrc = join(ROOT, 'deploy/_headers');
if (existsSync(headersSrc)) copyFileSync(headersSrc, join(DIST, '_headers'));

// 把卡池规模注入静态页，避免文案写死（内容增长后不用手改）
const stats = JSON.parse(readFileSync(join(ROOT, 'data/cards.json'), 'utf8'));
const uniq = k => new Set(stats.cards.map(c => c[k])).size;
const bySys = new Map();
for (const c of stats.cards) {
  const e = bySys.get(c.system) || { real: 0, rec: 0 };
  if (String(c.glyph).startsWith('svg:')) e.rec++; else e.real++;
  bySys.set(c.system, e);
}
const lv = stats.cards.reduce((a, c) => (a[c.citeLevel] = (a[c.citeLevel] || 0) + 1, a), {});
const total = stats.cards.length;
const pct = n => `${Math.round((n / total) * 100)}%`;
const citeStats = `条目级 ${lv.entry || 0} 张（${pct(lv.entry || 0)}）· 卷级 ${lv.volume || 0} 张（${pct(lv.volume || 0)}）· 仅书名 ${lv.book || 0} 张（${pct(lv.book || 0)}）`;
const NOTES = JSON.parse(readFileSync(join(ROOT, 'tools/src/system-notes.json'), 'utf8'));
const LVNAME = { entry: '条目级', volume: '卷级', book: '仅书名' };
const basisTable = Object.entries(NOTES).filter(([k]) => !k.startsWith('_'))
  .map(([name, n]) => `<tr><td>${name}</td><td>${n.work}<br><span class="meta">${n.version} · ${n.note}</span></td><td>${LVNAME[n.level] || n.level}</td></tr>`)
  .join('\n');
const glyphTable = [...bySys.entries()]
  .sort((a, b) => (b[1].real + b[1].rec) - (a[1].real + a[1].rec))
  .map(([name, e]) => `<tr><td>${name}</td><td>${e.real + e.rec}</td><td>${e.real}</td><td>${e.rec}</td></tr>`)
  .join('\n');
const platesPath = join(ROOT, 'img/plates/plates.json');
const PLATES = existsSync(platesPath) ? JSON.parse(readFileSync(platesPath, 'utf8')) : {};
const setName = id => (stats.sets.find(s => s.id === id) || {}).name || id;
const plateTable = Object.entries(PLATES)
  .map(([setId, p]) => `<tr><td>${setName(setId)}</td><td>${p.title}<br><span class="meta">${p.license}${p.artist ? ' · ' + p.artist : ''}</span></td><td><a href="${p.page}" rel="noopener">Commons</a></td></tr>`)
  .join('\n');
const ART = existsSync(join(ROOT, 'img/cards/manifest.json')) ? JSON.parse(readFileSync(join(ROOT, 'img/cards/manifest.json'), 'utf8')) : {};
const artCount = new Map();
for (const c of stats.cards) if (ART[c.id]) artCount.set(c.set, (artCount.get(c.set) || 0) + 1);
const setNameOf = id => (stats.sets.find(s => s.id === id) || {}).name || id;
const artTable = [...new Set(stats.cards.map(c => c.set))]
  .map(id => {
    const total = stats.cards.filter(c => c.set === id).length;
    const art = artCount.get(id) || 0;
    return `<tr><td>${setNameOf(id)}</td><td>${art} / ${total}</td><td>${art === 0 ? '无逐卡原图' : art === total ? '全部使用原图' : '部分使用原图'}</td></tr>`;
  })
  .join('\n');

const artCredits = Object.entries(ART)
  .map(([id, a]) => {
    const c = stats.cards.find(x => x.id === id);
    const name = c ? c.name_cn : id;
    const who = (a.artist || "").replace(/[<>]/g, "");
    return `<tr><td>${name}</td><td>${a.title}${who ? '<br><span class="meta">' + who + '</span>' : ''}</td><td><a href="${a.page}" rel="noopener">${a.license}</a></td></tr>`;
  })
  .join('\n');

/* 运行时要用的索引比构建用的索引小：notes / arts 只给来源页用。
   顺手把它内联进首页——省一次往返，卡池分片可以立刻开始下。 */
const indexPath = join(DIST, 'data/index.json');
let inlineIndex = '';
if (existsSync(indexPath)) {
  const full = JSON.parse(readFileSync(indexPath, 'utf8'));
  const { notes, arts, ...slim } = full;
  const json = JSON.stringify(slim);
  writeFileSync(indexPath, json);
  inlineIndex = `<script id="poolIndex" type="application/json">${json}</script>`;
}

/* 模块预载：模块图有六七层深，靠浏览器逐层发现要串好几轮往返，
   这里把清单摊平，首屏一次并发取完。 */
const moduleFiles = [];
(function collectJs(dir, prefix) {
  if (!existsSync(dir)) return;
  for (const n of readdirSync(dir).sort()) {
    const p = join(dir, n);
    const st = statSync(p);
    if (st.isDirectory()) collectJs(p, prefix + n + '/');
    else if (n.endsWith('.js')) moduleFiles.push(prefix + n);
  }
})(join(DIST, 'js'), 'js/');
const modulePreload = moduleFiles
  .filter(f => f.startsWith('js/app/'))   // core/ui 是普通脚本，预载会重复下载
  .map(f => `<link rel="modulepreload" href="${f}">`)
  .join('\n');

/* 11 个普通脚本（core/ui）在发布态合成一个文件：少 10 次往返。
   它们都是自执行、往 window 上挂名字的写法，按原顺序拼接即可。 */
{
  const htmlPath = join(DIST, 'index.html');
  let html = readFileSync(htmlPath, 'utf8');
  const tags = [...html.matchAll(/<script src="(js\/(?:core|ui)\/[^"]+)"><\/script>\r?\n?/g)];
  if (tags.length > 1 && process.env.MYSTICA_NO_MERGE !== '1') {
    const parts = tags.map(m => readFileSync(join(DIST, m[1]), 'utf8'));
    writeFileSync(join(DIST, 'js/lib.js'), parts.join('\n;\n'));
    /* 先把第一个标签换成合并后的，再把剩下的删掉 */
    html = html.replace(tags[0][0], `<script src="js/lib.js"></script>\n`);
    html = html.replace(/<script src="js\/(?:core|ui)\/[^"]+"><\/script>\r?\n?/g, '');
    writeFileSync(htmlPath, html);
    for (const m of tags) rmSync(join(DIST, m[1]), { force: true });
    for (const dir of ['js/core', 'js/ui']) {
      const d = join(DIST, dir);
      if (existsSync(d) && readdirSync(d).length === 0) rmSync(d, { recursive: true, force: true });
    }
  }
}

const tokens = {
  '{{glyphTable}}': glyphTable,
  '{{citeStats}}': citeStats,
  '{{basisTable}}': basisTable,
  '{{plateTable}}': plateTable,
  '{{artTable}}': artTable,
  '{{cards}}': stats.cards.length,
  '{{sets}}': stats.sets.length,
  '{{systems}}': uniq('system'),
  '{{traditions}}': uniq('tradition'),
  '{{recipes}}': stats.recipes.length,
  '<!--{{poolIndex}}-->': inlineIndex,
  '<!--{{modulePreload}}-->': modulePreload,
};
for (const f of readdirSync(DIST).filter(n => n.endsWith('.html'))) {
  const p = join(DIST, f);
  let html = readFileSync(p, 'utf8');
  let changed = false;
  for (const [k, v] of Object.entries(tokens)) {
    if (html.includes(k)) { html = html.split(k).join(String(v)); changed = true; }
  }
  if (changed) writeFileSync(p, html);
}

/* Service Worker 预缓存清单与版本号：必须在 index 精简、lib 合并和 HTML 模板替换之后执行，
   这样 SHELL 与最终产物一一对应，版本号也能覆盖所有最终文本产物（不含 sw.js 自身）。 */
{
  const swPath = join(DIST, 'sw.js');
  const collectRel = (relDir, ext) => {
    const out = [];
    const base = join(DIST, relDir);
    if (!existsSync(base)) return out;
    (function walkRel(dir, prefix) {
      for (const n of readdirSync(dir).sort()) {
        const p = join(dir, n);
        const st = statSync(p);
        if (st.isDirectory()) walkRel(p, prefix + n + '/');
        else if (!ext || n.toLowerCase().endsWith(ext)) out.push(prefix + n);
      }
    })(base, relDir + '/');
    return out;
  };

  const shell = [
    './',
    'index.html',
    'manifest.webmanifest',
    'css/style.css',
    'css/page.css',
    'js/game.js',
  ];
  if (existsSync(join(DIST, 'js/lib.js'))) {
    shell.push('js/lib.js');
  } else {
    shell.push(...collectRel('js/core', '.js'), ...collectRel('js/ui', '.js'));
  }
  for (const f of ['data/pool.json', 'img/cards/manifest.json', 'img/plates/plates.json']) {
    if (existsSync(join(DIST, f))) shell.push(f);
  }
  shell.push(...collectRel('js/app', '.js'));
  shell.push(...collectRel('fonts/sub', '.woff2'));

  const TEXT = new Set(['.html', '.js', '.css', '.json', '.txt', '.webmanifest']);
  const texts = [];
  (function collect(dir) {
    for (const n of readdirSync(dir).sort()) {
      const p = join(dir, n);
      if (p === swPath) continue;
      const st = statSync(p);
      if (st.isDirectory()) collect(p);
      else if (TEXT.has(p.slice(p.lastIndexOf('.')).toLowerCase())) texts.push(p);
    }
  })(DIST);
  const hash = createHash('sha1');
  for (const p of texts) hash.update(p.slice(DIST.length).replace(/\\/g, '/')).update(readFileSync(p));
  const version = hash.digest('hex').slice(0, 8);

  if (!existsSync(swPath)) { console.warn('缺 sw.js，离线缓存不生效'); }
  else {
    let sw = readFileSync(swPath, 'utf8');
    if (!sw.includes('__VERSION__')) console.warn('sw.js 里没有 __VERSION__ 占位');
    if (!/\/\*__SHELL__\*\/\s*\[[^\]]*\]/.test(sw)) console.warn('sw.js 里没有 __SHELL__ 占位');
    sw = sw
      .replaceAll('__VERSION__', version)
      .replace(/\/\*__SHELL__\*\/\s*\[[^\]]*\]/, JSON.stringify(shell));
    writeFileSync(swPath, sw);
  }
}

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else { bytes += st.size; files++; }
  }
}
walk(DIST);
console.log(`dist/ 已生成：${files} 个文件，${(bytes / 1024).toFixed(0)} KB`);





