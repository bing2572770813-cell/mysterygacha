// 组装可部署目录 dist/：只带运行时需要的文件，确定性、幂等生成并做静态页完整性自检。
import { copyFileSync, mkdirSync, rmSync, existsSync, readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, posix } from 'node:path';
import { createHash } from 'node:crypto';
import { dirStats, fromRoot, readJSON, ROOT, walkFiles, writeJSON } from './lib/common.mjs';
import { deriveMetaCsp, injectSecurityMeta, readGlobalHeaders } from './lib/headers.mjs';
import { FEATURES } from '../js/app/features.js';

const DIST = fromRoot('dist');

if (existsSync(DIST)) rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

const items = [
  'index.html', 'about.html', 'sources.html', 'privacy.html', '404.html', 'robots.txt', 'manifest.webmanifest', 'sw.js',
  'css/tokens.css', 'css/style.css', 'css/page.css', 'css/lazy',
  'js/game.js', 'js/core', 'js/ui', 'js/app',
  'fonts/sub', 'fonts/OFL.txt',   // 字体是 SIL OFL：分发时必须随附许可证文本
  'data/index.json', 'data/lore.json', 'data/sets',
  'img/apple-touch-icon.png', 'img/icon-192.png', 'img/icon-512.png', 'img/og-image.png',
  'img/plates', 'img/cards', 'img/thumbs',
];

/* 自己递归复制：某些平台上 node 的 fs.cpSync 复制目录不稳定，
   按排序后的文件逐个 copyFileSync 既稳定又保证确定性。 */
function copyTree(src, dest) {
  const st = statSync(src);
  if (st.isDirectory()) {
    mkdirSync(dest, { recursive: true });
    for (const n of readdirSync(src).sort()) copyTree(join(src, n), join(dest, n));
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

/* 清洗 Wikimedia 署名字段里的残余 HTML 标签（先删 display:none 重复块，再剥标签） */
const stripHtml = s => (typeof s === 'string'
  ? s.replace(/<span[^>]*display\s*:\s*none[^>]*>[\s\S]*?<\/span>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  : s);

/* 卡面清单分层：
   - dist/img/cards/manifest-full.json：完整署名元数据（已剥离 HTML），供 loadAttribution() 按需懒加载；
   - dist/img/cards/manifest.json：紧凑运行时清单（_c: 1），只带 ids / noThumb / ver，首屏冷启动约 2–5 KB gz。 */
{
  const distManifestPath = join(DIST, 'img/cards/manifest.json');
  if (existsSync(distManifestPath)) {
    const raw = readJSON(distManifestPath);
    const sortedIds = Object.keys(raw).sort();
    const cleanedFull = {};
    const noThumb = [];
    const ver = {};
    for (const id of sortedIds) {
      const entry = raw[id];
      if (!entry || typeof entry !== 'object') continue;
      const cleanEntry = { ...entry };
      if (cleanEntry.artist !== undefined) cleanEntry.artist = stripHtml(cleanEntry.artist);
      if (cleanEntry.title !== undefined) cleanEntry.title = stripHtml(cleanEntry.title);
      cleanedFull[id] = cleanEntry;
      if (!cleanEntry.thumb) noThumb.push(id);
      if (cleanEntry.v != null && cleanEntry.v !== '') {
        const vk = String(cleanEntry.v);
        if (!ver[vk]) ver[vk] = [];
        ver[vk].push(id);
      }
    }
    writeJSON(join(DIST, 'img/cards/manifest-full.json'), cleanedFull);
    writeJSON(distManifestPath, { _c: 1, ids: sortedIds, noThumb, ver });
  }
}

/* 体系图版清单分层：
   - dist/img/plates/plates-full.json：完整署名元数据（已剥离 HTML），供 loadAttribution() 按需懒加载；
   - dist/img/plates/plates.json：运行时精简映射（仅 setId -> { file }，原始体积 < 1 KB），供卡详情按需拉取。 */
{
  const distPlatesPath = join(DIST, 'img/plates/plates.json');
  if (existsSync(distPlatesPath)) {
    const raw = readJSON(distPlatesPath);
    const sortedSetIds = Object.keys(raw).sort();
    const cleanedFull = {};
    const slimPlates = {};
    for (const setId of sortedSetIds) {
      const entry = raw[setId];
      if (!entry || typeof entry !== 'object') continue;
      const cleanEntry = { ...entry };
      if (cleanEntry.artist !== undefined) cleanEntry.artist = stripHtml(cleanEntry.artist);
      if (cleanEntry.title !== undefined) cleanEntry.title = stripHtml(cleanEntry.title);
      cleanedFull[setId] = cleanEntry;
      if (cleanEntry.file) slimPlates[setId] = { file: cleanEntry.file };
    }
    writeJSON(join(DIST, 'img/plates/plates-full.json'), cleanedFull);
    writeFileSync(distPlatesPath, JSON.stringify(slimPlates));
  }
}

// 运行时用不到、且界面不再展示的字段从分片里去掉（构建用完整数据，发布用精简数据）；
// meaning / flavor / source / related 已拆至按需懒加载的 data/lore.json，不随首屏 pool.json 下发。
const RUNTIME_DROP = ['cite', 'citeLevel', 'rarity_basis', 'rarityHint', 'meaning', 'flavor', 'source', 'related'];
const setsDir = join(DIST, 'data/sets');
if (existsSync(setsDir)) {
  for (const f of readdirSync(setsDir).filter(n => n.endsWith('.json')).sort()) {
    const p = join(setsDir, f);
    const arr = readJSON(p);
    const slim = arr.map(c => { const o = { ...c }; for (const k of RUNTIME_DROP) delete o[k]; return o; });
    writeJSON(p, slim);
  }

  /* 发布形态把 21 个分片合成一个 pool.json：启动时本来就要全量，
     分片只会多出 20 次往返。构建目录里仍保留分片，方便按套查看。 */
  const idxPath = join(DIST, 'data/index.json');
  const index = readJSON(idxPath);
  const shardFiles = Object.values(index.shards || {});
  const cards = [];
  for (const rel of shardFiles) {
    const p = join(DIST, rel);
    if (existsSync(p)) cards.push(...readJSON(p));
  }
  /* 列式存放：800 张卡字段名重复八百遍太贵，键只写一次，值按字段排成数组。
     体积减半，JSON.parse 的输入也小一半；运行时由 game.js 还原成对象数组。
     同时按卡序内嵌紧凑卡面版本表 art（-1 无图 / 0 默认版本 / N 指定版本），省去首屏 manifest.json 往返。 */
  const keys = [...new Set(cards.flatMap(c => Object.keys(c)))];
  const col = {};
  for (const k of keys) col[k] = cards.map(c => (c[k] === undefined ? null : c[k]));
  const rawArtManifest = readJSON(fromRoot('img/cards/manifest.json'), {});
  const artV = [];
  const artNoThumb = [];
  for (let i = 0; i < cards.length; i++) {
    const entry = rawArtManifest[cards[i].id];
    if (!entry || typeof entry !== 'object') {
      artV.push(-1);
    } else {
      if (!entry.thumb) artNoThumb.push(i);
      if (entry.v != null && entry.v !== '') {
        artV.push(/^\d+$/.test(String(entry.v)) ? Number(entry.v) : String(entry.v));
      } else {
        artV.push(0);
      }
    }
  }
  const artMeta = artNoThumb.length ? { v: artV, nt: artNoThumb } : { v: artV };
  writeJSON(join(DIST, 'data/pool.json'), { v: 1, keys, col, art: artMeta });
  index.shards = {};
  index.poolFile = 'data/pool.json';
  if (!index.loreFile) index.loreFile = 'data/lore.json';
  writeJSON(idxPath, index);
  for (const f of readdirSync(setsDir)) rmSync(join(setsDir, f), { force: true });
  rmSync(setsDir, { recursive: true, force: true });
}

// 托管配置放到站点根：/dist/_headers
// 同时从 deploy/_headers 的 /* 段派生 HTML <meta> 回退（GitHub Pages 会忽略 _headers）
const headersSrc = join(ROOT, 'deploy/_headers');
const globalHeaders = readGlobalHeaders(headersSrc);
const metaCsp = deriveMetaCsp(globalHeaders['Content-Security-Policy'] || '');
const metaReferrer = globalHeaders['Referrer-Policy'] || '';
if (existsSync(headersSrc)) copyFileSync(headersSrc, join(DIST, '_headers'));

// 从卡池、清单、子集字体与 package.json 实时派生统计，杜绝静态页手写数字漂移
const pkg = readJSON(fromRoot('package.json'), { version: '0.9.0' });
const stats = readJSON(fromRoot('data/cards.json'));
const uniq = k => new Set(stats.cards.map(c => c[k])).size;
const bySys = new Map();
let glyphChars = 0;
let glyphSvg = 0;
for (const c of stats.cards) {
  const e = bySys.get(c.system) || { real: 0, rec: 0 };
  if (String(c.glyph).startsWith('svg:')) { e.rec++; glyphSvg++; }
  else { e.real++; glyphChars++; }
  bySys.set(c.system, e);
}
const lv = stats.cards.reduce((a, c) => (a[c.citeLevel] = (a[c.citeLevel] || 0) + 1, a), {});
const total = stats.cards.length;
const pct = n => `${Math.round((n / Math.max(1, total)) * 100)}%`;
const citeStats = `条目级 ${lv.entry || 0} 张（${pct(lv.entry || 0)}）· 卷级 ${lv.volume || 0} 张（${pct(lv.volume || 0)}）· 仅书名 ${lv.book || 0} 张（${pct(lv.book || 0)}）`;
const NOTES = readJSON(fromRoot('tools/src/system-notes.json'));
const LVNAME = { entry: '条目级', volume: '卷级', book: '仅书名' };
const basisTable = Object.entries(NOTES).filter(([k]) => !k.startsWith('_'))
  .map(([name, n]) => `<tr><td>${name}</td><td>${n.work}<br><span class="meta">${n.version} · ${n.note}</span></td><td>${LVNAME[n.level] || n.level}</td></tr>`)
  .join('\n');
const glyphTable = [...bySys.entries()]
  .sort((a, b) => (b[1].real + b[1].rec) - (a[1].real + a[1].rec) || a[0].localeCompare(b[0]))
  .map(([name, e]) => `<tr><td>${name}</td><td>${e.real + e.rec}</td><td>${e.real}</td><td>${e.rec}</td></tr>`)
  .join('\n');
const PLATES = readJSON(fromRoot('img/plates/plates.json'), {});
const setName = id => (stats.sets.find(s => s.id === id) || {}).name || id;
const plateTable = Object.entries(PLATES)
  .map(([setId, p]) => `<tr><td>${setName(setId)}</td><td>${p.title}<br><span class="meta">${p.license}${p.artist ? ' · ' + p.artist : ''}</span></td><td><a href="${p.page}" rel="noopener noreferrer">Commons</a></td></tr>`)
  .join('\n');
const ART = readJSON(fromRoot('img/cards/manifest.json'), {});
const artCount = new Map();
let artCovered = 0;
for (const c of stats.cards) {
  if (ART[c.id]) {
    artCount.set(c.set, (artCount.get(c.set) || 0) + 1);
    artCovered++;
  }
}
const artPct = pct(artCovered);
const artTable = [...new Set(stats.cards.map(c => c.set))]
  .map(id => {
    const setTotal = stats.cards.filter(c => c.set === id).length;
    const art = artCount.get(id) || 0;
    return `<tr><td>${setName(id)}</td><td>${art} / ${setTotal}</td><td>${art === 0 ? '无逐卡原图' : art === setTotal ? '全部使用原图' : '部分使用原图'}</td></tr>`;
  })
  .join('\n');

// 子集字体实时统计（来源于 dist/fonts/sub/*.woff2）
const FONT_LABELS = {
  'NotoSansDevanagari.woff2': 'Noto Sans Devanagari',
  'NotoSansEgyptianHieroglyphs-Regular.woff2': 'Noto Sans Egyptian Hieroglyphs',
  'NotoSansHebrew.woff2': 'Noto Sans Hebrew',
  'NotoSansRunic-Regular.woff2': 'Noto Sans Runic',
  'NotoSansSymbols-Regular.woff2': 'Noto Sans Symbols',
  'NotoSansSymbols2-Regular.woff2': 'Noto Sans Symbols 2',
};
const subFontsDir = join(DIST, 'fonts/sub');
const fontFiles = existsSync(subFontsDir)
  ? readdirSync(subFontsDir).filter(n => n.endsWith('.woff2')).sort()
  : [];
const fontBytes = fontFiles.reduce((acc, n) => acc + statSync(join(subFontsDir, n)).size, 0);
const fontNames = fontFiles.map(n => FONT_LABELS[n] || n.replace(/\.woff2$/, '')).join(' / ');
const fontSizeKB = (fontBytes / 1024).toFixed(1);

/* 运行时要用的索引比构建用的索引小：notes / arts 只给来源页用，recipes 所属合成功能已下线。
   顺手把它内联进首页——省一次往返，卡池分片可以立刻开始下。 */
const indexPath = join(DIST, 'data/index.json');
let inlineIndex = '';
if (existsSync(indexPath)) {
  const slim = readJSON(indexPath);
  delete slim.notes;
  delete slim.arts;
  if (!FEATURES.synth) delete slim.recipes;
  const json = JSON.stringify(slim);
  writeFileSync(indexPath, json);
  inlineIndex = `<script id="poolIndex" type="application/json">${json}</script>`;
}

/* 模块预载：发布态已将全部首屏 ES 模块打包进单一 dist/js/game.js，
   因此仅需预载 data/pool.json 与 js/game.js（不再单独拉取 manifest.json 或 16 个零散模块）。 */
const LAZY_PRELOAD_SKIP = new Set([
  'js/app/card.js',
  'js/app/catalog.js',
  'js/app/dev-hooks.js',
  'js/app/entries.js',
  'js/app/pack-details.js',
  'js/app/share.js',
  'js/app/views/archive.js',
  'js/app/views/astrolabe.js',
  'js/app/views/binder.js',
  'js/app/views/history.js',
  'js/app/views/market.js',
  'js/app/views/settings.js',
  'js/app/views/trophy.js',
]);
const BUNDLE_COLD_ESM = process.env.MYSTICA_NO_BUNDLE !== '1';
const modulePreload = (BUNDLE_COLD_ESM
  ? [
      '<link rel="preload" href="data/pool.json" as="fetch" crossorigin="anonymous">',
      '<link rel="modulepreload" href="js/game.js">',
    ]
  : [
      '<link rel="preload" href="data/pool.json" as="fetch" crossorigin="anonymous">',
      '<link rel="modulepreload" href="js/game.js">',
      '<link rel="modulepreload" href="js/ui/sound.js">',
      ...walkFiles(join(DIST, 'js/app'), { ext: '.js', sort: true })
        .map(p => p.slice(DIST.length + 1).replace(/\\/g, '/'))
        .filter(f => !LAZY_PRELOAD_SKIP.has(f))
        .map(f => `<link rel="modulepreload" href="${f}">`),
    ]
).join('\n');

/* 安全 CSS 精简（零依赖、确定性）：保留引号字符串与 url(...)，剥离注释与冗余空白，不改写 calc() 与选择器空格语义。 */
function minifyCss(css) {
  const tokens = [];
  const masked = css.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|url\((?:[^()'"\\]|\\.)*\)|\/\*[\s\S]*?\*\//g, m => {
    if (m.startsWith('/*')) return '';
    const idx = tokens.push(m) - 1;
    return `__CSS_TOK_${idx}__`;
  });
  const compact = masked
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,])\s*/g, (m, ch) => (ch === ':' ? m : ch))
    .replace(/;\}/g, '}')
    .trim();
  return compact.replace(/__CSS_TOK_(\d+)__/g, (_, i) => tokens[Number(i)]);
}

/* 零依赖确定性 JS 瘦身：词法级保留字符串、模板字面量与正则字面量，
   安全剔除注释、空行与行首缩进（保留换行以 100% 兼容 ASI）。 */
const REGEX_PREV_KW = new Set([
  'return', 'case', 'throw', 'in', 'of', 'typeof', 'void', 'delete',
  'new', 'yield', 'await', 'else', 'do', 'export', 'default',
]);
function minifyJs(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  let prevTok = '';
  let prevChar = '';
  const tplStack = [];

  const updatePrev = ch => {
    prevChar = ch;
    prevTok = '';
  };

  while (i < n) {
    const ch = src[i];

    // 单引号 / 双引号字符串
    if (ch === '"' || ch === "'") {
      const q = ch;
      out += ch;
      i++;
      while (i < n) {
        const c = src[i++];
        out += c;
        if (c === '\\' && i < n) out += src[i++];
        else if (c === q) break;
      }
      updatePrev(q);
      continue;
    }

    // 模板字符串（支持嵌套 ${...}）
    if (ch === '`') {
      out += ch;
      i++;
      while (i < n) {
        const c = src[i++];
        out += c;
        if (c === '\\' && i < n) out += src[i++];
        else if (c === '$' && src[i] === '{') {
          out += src[i++];
          tplStack.push(1);
          updatePrev('{');
          break;
        } else if (c === '`') {
          updatePrev('`');
          break;
        }
      }
      continue;
    }

    // 模板插值结束恢复模板字符串扫描
    if (ch === '}' && tplStack.length > 0) {
      const depth = tplStack[tplStack.length - 1] - 1;
      if (depth === 0) {
        tplStack.pop();
        out += '}';
        i++;
        while (i < n) {
          const c = src[i++];
          out += c;
          if (c === '\\' && i < n) out += src[i++];
          else if (c === '$' && src[i] === '{') {
            out += src[i++];
            tplStack.push(1);
            updatePrev('{');
            break;
          } else if (c === '`') {
            updatePrev('`');
            break;
          }
        }
        continue;
      }
      tplStack[tplStack.length - 1] = depth;
      out += ch;
      i++;
      updatePrev('}');
      continue;
    }
    if (ch === '{' && tplStack.length > 0) {
      tplStack[tplStack.length - 1]++;
      out += ch;
      i++;
      updatePrev('{');
      continue;
    }

    // 行注释
    if (ch === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < n && src[i] !== '\n') i++;
      continue;
    }

    // 块注释
    if (ch === '/' && src[i + 1] === '*') {
      let hasNewline = false;
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') hasNewline = true;
        i++;
      }
      i += 2;
      out += hasNewline ? '\n' : ' ';
      continue;
    }

    // 正则字面量判定（避免把正则里的 // 或 /* 当成注释）
    if (ch === '/') {
      const canBeRegex = !prevChar
        || '([{:;,=!?&|^~+-*%<>\n'.includes(prevChar)
        || REGEX_PREV_KW.has(prevTok);
      if (canBeRegex) {
        out += ch;
        i++;
        let inClass = false;
        while (i < n) {
          const c = src[i++];
          out += c;
          if (c === '\\' && i < n) out += src[i++];
          else if (c === '[') inClass = true;
          else if (c === ']') inClass = false;
          else if (c === '/' && !inClass) break;
          else if (c === '\n') break;
        }
        while (i < n && /[a-z]/i.test(src[i])) out += src[i++];
        updatePrev('/');
        continue;
      }
    }

    // 标识符/关键字跟踪
    if (/[A-Za-z_$]/.test(ch)) {
      let start = i;
      while (i < n && /[A-Za-z0-9_$]/.test(src[i])) i++;
      const word = src.slice(start, i);
      out += word;
      prevTok = word;
      prevChar = word[word.length - 1];
      continue;
    }

    // 空白处理：保留换行，去掉行首缩进和连续空行
    if (ch === '\r') { i++; continue; }
    if (ch === '\n') {
      if (out.length && out[out.length - 1] !== '\n') out += '\n';
      i++;
      while (i < n && (src[i] === ' ' || src[i] === '\t' || src[i] === '\r' || src[i] === '\n')) i++;
      continue;
    }
    if (ch === ' ' || ch === '\t') {
      while (i < n && (src[i] === ' ' || src[i] === '\t')) i++;
      if (out.length && out[out.length - 1] !== '\n' && out[out.length - 1] !== ' ') out += ' ';
      continue;
    }

    out += ch;
    i++;
    updatePrev(ch);
  }
  return out.trim() + '\n';
}

/* 普通脚本（core/ui）在发布态合成一个文件：少多次往返。
   它们都是自执行、往 window 上挂名字的写法，按原顺序拼接即可；
   若存在共享底层工具 js/core/prng.js 且未显式写在 index.html 中，则前置并入 lib.js。 */
{
  const htmlPath = join(DIST, 'index.html');
  let html = readFileSync(htmlPath, 'utf8');
  const tags = [...html.matchAll(/<script src="(js\/(?:core|ui)\/[^"]+)"><\/script>\r?\n?/g)];
  if (tags.length > 1 && process.env.MYSTICA_NO_MERGE !== '1') {
    const mergePaths = tags.map(m => m[1]);
    const prngRel = 'js/core/prng.js';
    if (existsSync(join(DIST, prngRel)) && !mergePaths.includes(prngRel)) {
      mergePaths.unshift(prngRel);
    }
    const parts = mergePaths.map(rel => readFileSync(join(DIST, rel), 'utf8'));
    writeFileSync(join(DIST, 'js/lib.js'), parts.join('\n;\n'));
    /* 先把第一个标签换成合并后的，再把剩下的删掉 */
    html = html.replace(tags[0][0], `<script src="js/lib.js"></script>\n`);
    html = html.replace(/<script src="js\/(?:core|ui)\/[^"]+"><\/script>\r?\n?/g, '');
    writeFileSync(htmlPath, html);
    for (const rel of mergePaths) rmSync(join(DIST, rel), { force: true });
    // synth.js 仅保留供单测引用，运行时不加载，不随 dist 分发
    rmSync(join(DIST, 'js/core/synth.js'), { force: true });
    for (const dir of ['js/core', 'js/ui']) {
      const d = join(DIST, dir);
      if (existsSync(d) && readdirSync(d).length === 0) rmSync(d, { recursive: true, force: true });
    }
  }
}

const tokens = {
  '{{version}}': pkg.version || '0.9.0',
  '{{glyphTable}}': glyphTable,
  '{{glyphChars}}': glyphChars,
  '{{glyphSvg}}': glyphSvg,
  '{{citeStats}}': citeStats,
  '{{basisTable}}': basisTable,
  '{{plateTable}}': plateTable,
  '{{artTable}}': artTable,
  '{{artCovered}}': artCovered,
  '{{artPct}}': artPct,
  '{{fontCount}}': fontFiles.length,
  '{{fontNames}}': fontNames,
  '{{fontSizeKB}}': fontSizeKB,
  '{{cards}}': stats.cards.length,
  '{{sets}}': stats.sets.length,
  '{{systems}}': uniq('system'),
  '{{traditions}}': uniq('tradition'),
  '{{recipes}}': stats.recipes.length,
  '<!--{{poolIndex}}-->': inlineIndex,
  '<!--{{modulePreload}}-->': modulePreload,
};

const htmlFiles = readdirSync(DIST).filter(n => n.endsWith('.html')).sort();
for (const f of htmlFiles) {
  const p = join(DIST, f);
  let html = readFileSync(p, 'utf8');
  let changed = false;
  for (const [k, v] of Object.entries(tokens)) {
    if (html.includes(k)) { html = html.split(k).join(String(v)); changed = true; }
  }
  const withMeta = injectSecurityMeta(html, { csp: metaCsp, referrerPolicy: metaReferrer });
  if (withMeta !== html) { html = withMeta; changed = true; }
  if (changed) writeFileSync(p, html);
}

/* 构建期完整性校验：
   1. 任何 dist/*.html 不得残留未替换的 {{...}} 占位符；
   2. 所有站内 href / src 引用都必须指向 dist/ 中真实存在的文件。 */
{
  const issues = [];
  for (const f of htmlFiles) {
    const html = readFileSync(join(DIST, f), 'utf8');
    const leftover = html.match(/\{\{[a-zA-Z0-9_]+\}\}/g);
    if (leftover) issues.push(`${f} 残留未替换占位符：${[...new Set(leftover)].join(', ')}`);

    for (const m of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
      const ref = m[1].trim();
      if (!ref || ref.startsWith('#') || /^(?:https?:|data:|mailto:|javascript:|tel:)/i.test(ref)) continue;
      const clean = ref.split('#')[0].split('?')[0].replace(/^\//, '');
      if (!clean) continue;
      if (!existsSync(join(DIST, clean))) issues.push(`${f} 断链：${ref}`);
    }
  }
  if (issues.length) {
    console.error('静态页构建校验失败：\n  - ' + issues.join('\n  - '));
    process.exit(1);
  }
}

/* 零依赖确定性首屏 ES 模块打包器：
   将 js/game.js 及其首屏依赖图（含启动期动态导入的 store.js / boot.js 及全部静态依赖）
   打包为单一 dist/js/game.js，保留原始按需求值顺序（先建 ctx.pool 再求值 store/boot），
   同时通过 globalThis.__mysticaReq 向懒加载视图暴露同一份单例模块，避免重复请求与状态分裂。 */
function resolveDistRel(fromRel, spec) {
  return posix.normalize(posix.join(posix.dirname(fromRel), spec));
}

function parseNamedClause(clause) {
  return clause
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(part => {
      const m = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(part);
      return m ? { imported: m[1], local: m[2] } : { imported: part, local: part };
    });
}

function formatDestructure(items) {
  return items.map(({ imported, local }) => (imported === local ? local : `${imported}: ${local}`)).join(', ');
}

function bundleColdBootModules() {
  const ENTRY = 'js/game.js';
  const BOOT_DYNAMIC = new Set(['js/app/store.js', 'js/app/boot.js']);
  const bundled = new Set();
  const order = [];
  const queue = [ENTRY];

  while (queue.length > 0) {
    const rel = queue.shift();
    if (bundled.has(rel)) continue;
    const full = join(DIST, rel);
    if (!existsSync(full)) continue;
    bundled.add(rel);
    if (rel !== ENTRY) order.push(rel);
    const src = minifyJs(readFileSync(full, 'utf8'));
    for (const m of src.matchAll(/^import\s+\{([^}]*)\}\s+from\s+['"]([^'"]+)['"];?/gm)) {
      const target = resolveDistRel(rel, m[2]);
      if (!LAZY_PRELOAD_SKIP.has(target)) queue.push(target);
    }
    for (const m of src.matchAll(/^export\s+\{([^}]*)\}\s+from\s+['"]([^'"]+)['"];?/gm)) {
      const target = resolveDistRel(rel, m[2]);
      if (!LAZY_PRELOAD_SKIP.has(target)) queue.push(target);
    }
    if (rel === ENTRY) {
      for (const dyn of BOOT_DYNAMIC) queue.push(dyn);
    }
  }
  order.sort();

  const transformModule = (rel, isEntry) => {
    let code = minifyJs(readFileSync(join(DIST, rel), 'utf8'));
    const exported = [];

    // 1. 静态 import { ... } from '...'
    code = code.replace(/^import\s+\{([^}]*)\}\s+from\s+['"]([^'"]+)['"];?\s*$/gm, (_, clause, spec) => {
      const target = resolveDistRel(rel, spec);
      const items = parseNamedClause(clause);
      if (!items.length) return '';
      return `const { ${formatDestructure(items)} } = __req(${JSON.stringify(target)});`;
    });

    // 2. 静态 re-export: export { a as b } from '...'
    code = code.replace(/^export\s+\{([^}]*)\}\s+from\s+['"]([^'"]+)['"];?\s*$/gm, (_, clause, spec) => {
      const target = resolveDistRel(rel, spec);
      const items = parseNamedClause(clause);
      const pairs = items.map(({ imported, local }) => `${local}: __re_${local}.${imported}`).join(', ');
      return `const __re_mod = __req(${JSON.stringify(target)});\nObject.assign(__exp, { ${items.map(({ imported, local }) => `${local}: __re_mod.${imported}`).join(', ')} });`;
    });

    // 3. 导出声明：export const / export function / export async function（注意 $ 不属于 \w，不能用 \b）
    code = code.replace(/^export\s+(const|let|var)\s+([A-Za-z_$][\w$]*)(?![A-Za-z0-9_$])/gm, (_, kw, name) => {
      exported.push([name, name]);
      return `${kw} ${name}`;
    });
    code = code.replace(/^export\s+(async\s+)?function\s+([A-Za-z_$][\w$]*)(?![A-Za-z0-9_$])/gm, (_, asyncKw, name) => {
      exported.push([name, name]);
      return `${asyncKw || ''}function ${name}`;
    });
    code = code.replace(/^export\s+\{([^}]*)\};?\s*$/gm, (_, clause) => {
      for (const { imported, local } of parseNamedClause(clause)) exported.push([local, imported]);
      return '';
    });

    // 4. 动态 import('...')：已打包模块改为同步 __req，未打包懒加载模块重写为相对 js/game.js 的路径
    code = code.replace(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g, (_, spec) => {
      const target = resolveDistRel(rel, spec);
      if (bundled.has(target)) {
        return `Promise.resolve(__req(${JSON.stringify(target)}))`;
      }
      let nextSpec = posix.relative(posix.dirname(ENTRY), target);
      if (!nextSpec.startsWith('.')) nextSpec = './' + nextSpec;
      return `import(${JSON.stringify(nextSpec)})`;
    });

    if (!isEntry && exported.length) {
      const assign = exported.map(([expName, localName]) => (expName === localName ? expName : `${expName}: ${localName}`)).join(', ');
      code += `\nObject.assign(__exp, { ${assign} });`;
    }
    return code;
  };

  const parts = [
    'const __reg = Object.create(null);',
    'const __cache = Object.create(null);',
    'function __req(id) {',
    '  if (__cache[id]) return __cache[id];',
    '  const exp = Object.create(null);',
    '  __cache[id] = exp;',
    '  __reg[id](exp, __req);',
    '  return exp;',
    '}',
    'globalThis.__mysticaReq = __req;',
  ];
  for (const rel of order) {
    parts.push(`__reg[${JSON.stringify(rel)}] = (__exp, __req) => {\n${transformModule(rel, false)}\n};`);
  }
  parts.push(transformModule(ENTRY, true));
  writeFileSync(join(DIST, ENTRY), parts.join('\n'));

  // 重写懒加载模块中指向已打包首屏模块的静态 import，使其共享同一份 __mysticaReq 单例
  for (const full of walkFiles(join(DIST, 'js/app'), { ext: '.js', sort: true })) {
    const rel = full.slice(DIST.length + 1).replace(/\\/g, '/');
    if (bundled.has(rel)) continue;
    let src = minifyJs(readFileSync(full, 'utf8'));
    let changed = false;
    src = src.replace(/^import\s+\{([^}]*)\}\s+from\s+['"]([^'"]+)['"];?\s*$/gm, (m, clause, spec) => {
      const target = resolveDistRel(rel, spec);
      if (!bundled.has(target)) return m;
      changed = true;
      const items = parseNamedClause(clause);
      return `const { ${formatDestructure(items)} } = globalThis.__mysticaReq(${JSON.stringify(target)});`;
    });
    if (changed) writeFileSync(full, src);
  }

  // 删除已并入 dist/js/game.js 的首屏模块源文件
  for (const rel of order) rmSync(join(DIST, rel), { force: true });
}

if (BUNDLE_COLD_ESM) {
  bundleColdBootModules();
}

/* 发布态瘦身：压缩 dist/css/*.css 与 dist/js/**\/*.js（保留 sw.js 供版本号校验），
   显著减小首屏传输字节与解析耗时，同时保持 100% 确定性与零外部依赖。 */
if (process.env.MYSTICA_NO_MINIFY !== '1') {
  for (const p of walkFiles(join(DIST, 'css'), { ext: '.css', sort: true })) {
    writeFileSync(p, minifyCss(readFileSync(p, 'utf8')));
  }
  for (const p of walkFiles(join(DIST, 'js'), { ext: '.js', sort: true })) {
    writeFileSync(p, minifyJs(readFileSync(p, 'utf8')));
  }
}

/* Service Worker 版本号：在所有 HTML/JSON/JS 产物落盘之后计算内容哈希，
   确保任何页面统计、CSP 或脚本改动都会确定性地更新缓存版本。 */
{
  const TEXT = new Set(['.html', '.js', '.css', '.json', '.txt', '.webmanifest']);
  const swPath = join(DIST, 'sw.js');
  const texts = walkFiles(DIST, {
    sort: true,
    filter: p => p !== swPath && TEXT.has(p.slice(p.lastIndexOf('.')).toLowerCase()),
  });
  const hash = createHash('sha1');
  for (const p of texts) hash.update(p.slice(DIST.length)).update(readFileSync(p));
  if (existsSync(swPath)) hash.update('/sw.js').update(readFileSync(swPath));
  const version = hash.digest('hex').slice(0, 8);

  if (!existsSync(swPath)) { console.warn('缺 sw.js，离线缓存不生效'); }
  else {
    const sw = readFileSync(swPath, 'utf8');
    if (!sw.includes('__VERSION__')) console.warn('sw.js 里没有 __VERSION__ 占位');
    writeFileSync(swPath, sw.replaceAll('__VERSION__', version));
  }
}

const { files, bytes } = dirStats(DIST);
console.log(`dist/ 已生成：${files} 个文件，${(bytes / 1024).toFixed(0)} KB`);
