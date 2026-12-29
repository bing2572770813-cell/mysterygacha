// 首屏体积审计：只统计「打开页面必须先下」的文件，按组和单文件列出，超预算就退非零。
// 真正决定用户等待的是压缩后的传输量（Pages / Cloudflare 都会 gzip），所以预算按 gzip 算。
// 用法：node tools/size-audit.mjs [--budget 260]
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gzipSync, brotliCompressSync, constants } from 'node:zlib';
import { arg, fromRoot, walkFiles } from './lib/common.mjs';

const DIST = fromRoot('dist');
/* 合并基线约 223 KB gzip（卡池数据 78 KB + 脚本 100 KB + 页面与入口 26 KB + 字体 16 KB + 清单 4 KB；
   Domain 4 将运行时注入 CSS 迁入 css/style.css 后页面与入口略增至 ~26 KB，总首屏较 Wave 3 255 KB 净降 32 KB）；
   默认总预算设 260 KB，同时对各分组设细分 gzip 预算，防止单一模块无意识膨胀；仍可通过 --budget 覆盖总预算。 */
const BUDGET_KB = Number(arg('--budget', '260'));
const GROUP_BUDGETS_KB = {
  '卡池数据': 100,
  '脚本': 105,
  '页面与入口': 28,
  '字体': 42,
  '清单': 8,
};

if (!existsSync(DIST)) { console.error('没有 dist/，先跑 node tools/build-site.mjs'); process.exit(1); }

/* 已经压缩过的格式不再压，按原大小算 */
const PRECOMPRESSED = new Set(['.webp', '.png', '.jpg', '.jpeg', '.woff2', '.gz', '.br']);

const rows = [];
const add = (p, group) => {
  if (!existsSync(p)) return;
  const st = statSync(p);
  if (!st.isFile()) return;
  const rel = p.slice(DIST.length + 1).replace(/\\/g, '/');
  const buf = readFileSync(p);
  const pre = PRECOMPRESSED.has(extname(rel).toLowerCase());
  rows.push({
    rel, group, bytes: st.size,
    gz: pre ? st.size : gzipSync(buf, { level: 9 }).length,
    br: pre ? st.size : brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 8 } }).length,
  });
};
const addDir = (dir, group, skipRel = null) => {
  for (const p of walkFiles(dir)) {
    const rel = p.slice(DIST.length + 1).replace(/\\/g, '/');
    if (skipRel && skipRel.has(rel)) continue;
    add(p, group);
  }
};

/* index.html 发布态已内联 poolIndex（data/index.json），避免重复计入首屏体积；
   css/page.css 仅供 about/sources/privacy 静态页使用，不属于首页首屏；
   astrolabe.js、share.js 与非首页视图按需懒加载，不属于首屏阻塞资源。 */
const LAZY_SCRIPTS = new Set([
  'js/core/odds-report.js',
  'js/ui/astrolabe.js',
  'js/ui/cardback.js',
  'js/ui/face.js',
  'js/ui/glyphs.js',
  'js/ui/timeline.js',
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
const indexHtml = existsSync(join(DIST, 'index.html')) ? readFileSync(join(DIST, 'index.html'), 'utf8') : '';
const indexInlined = indexHtml.includes('id="poolIndex"');
const entryFiles = ['index.html', 'css/tokens.css', 'css/style.css', 'js/game.js', 'data/pool.json'];
if (!indexInlined) entryFiles.push('data/index.json');
const entryFileSet = new Set(entryFiles);

/* 校验懒加载清单与首屏入口清单一致，防止遗漏预载或漏算首屏 manifest */
const accountingErrors = [];
for (const m of indexHtml.matchAll(/<link\b[^>]*rel=["']modulepreload["'][^>]*href=["']([^"']+)["']/gi)) {
  const href = m[1].replace(/^\.\//, '');
  if (LAZY_SCRIPTS.has(href)) {
    accountingErrors.push(`LAZY_SCRIPTS 中的模块仍被 index.html modulepreload：${href}`);
  }
}
const gameJsPath = join(DIST, 'js/game.js');
if (existsSync(gameJsPath)) {
  const gameSrc = readFileSync(gameJsPath, 'utf8');
  const FALLBACK_ONLY_JSON = new Set([
    'data/cards.json',
    'img/plates/plates-full.json',
    'img/plates/plates.json',
    'img/cards/manifest-full.json',
    ...(indexInlined ? ['data/index.json', 'img/cards/manifest.json'] : []),
  ]);
  for (const m of gameSrc.matchAll(/\bfetch\(\s*['"]([^'"]+\.json)['"]\s*\)/g)) {
    const url = m[1].replace(/^\.\//, '');
    if (FALLBACK_ONLY_JSON.has(url)) continue;
    if (!entryFileSet.has(url)) {
      accountingErrors.push(`js/game.js 首屏拉取的 JSON 清单未计入 entryFiles：${url}`);
    }
  }
}
for (const f of entryFiles) {
  const group = f.startsWith('data/')
    ? '卡池数据'
    : (f.startsWith('js/') ? '脚本' : (f === 'img/cards/manifest.json' ? '清单' : '页面与入口'));
  add(join(DIST, f), group);
}
add(join(DIST, 'js/lib.js'), '脚本');
addDir(join(DIST, 'js/core'), '脚本', LAZY_SCRIPTS);
addDir(join(DIST, 'js/ui'), '脚本', LAZY_SCRIPTS);
addDir(join(DIST, 'js/app'), '脚本', LAZY_SCRIPTS);
addDir(join(DIST, 'data/sets'), '卡池分片');
addDir(join(DIST, 'fonts/sub'), '字体');

const total = rows.reduce((a, r) => a + r.bytes, 0);
const totalGz = rows.reduce((a, r) => a + r.gz, 0);
const totalBr = rows.reduce((a, r) => a + r.br, 0);
const groups = new Map();
for (const r of rows) {
  const g = groups.get(r.group) || { raw: 0, gz: 0 };
  g.raw += r.bytes; g.gz += r.gz;
  groups.set(r.group, g);
}

console.log('=== 首屏体积（实测 vs 预算 / 余量）===');
const totalGzKb = totalGz / 1024;
const totalHeadroom = BUDGET_KB - totalGzKb;
console.log(`${rows.length} 个文件　原始 ${(total / 1024).toFixed(1)} KB　gzip ${totalGzKb.toFixed(1)} KB　brotli ${(totalBr / 1024).toFixed(1)} KB（总预算 ${BUDGET_KB} KB gzip，余量 ${totalHeadroom >= 0 ? '+' : ''}${totalHeadroom.toFixed(1)} KB）`);

const breaches = [...accountingErrors];
for (const [g, v] of [...groups].sort((a, b) => b[1].raw - a[1].raw)) {
  const gzKb = v.gz / 1024;
  const gBudget = GROUP_BUDGETS_KB[g];
  const headroom = gBudget !== undefined ? gBudget - gzKb : null;
  const mark = headroom !== null && headroom < 0 ? '✖' : '✔';
  if (headroom !== null && headroom < 0) {
    breaches.push(`${g} 超出分组预算 ${(-headroom).toFixed(1)} KB（实测 ${gzKb.toFixed(1)} KB / 预算 ${gBudget} KB）`);
  }
  const budgetStr = gBudget !== undefined
    ? ` / 预算 ${String(gBudget).padStart(3)} KB  余量 ${(headroom >= 0 ? '+' : '') + headroom.toFixed(1).padStart(5)} KB`
    : '';
  console.log(`  ${mark} ${g.padEnd(6, '　')} 原始 ${(v.raw / 1024).toFixed(1).padStart(5)} KB　gzip ${gzKb.toFixed(1).padStart(5)} KB${budgetStr}　${((v.raw / total) * 100).toFixed(0).padStart(3)}%`);
}
console.log('--- 最大的 10 个（按原始大小）---');
for (const r of [...rows].sort((a, b) => b.bytes - a.bytes).slice(0, 10)) {
  console.log(`  ${(r.bytes / 1024).toFixed(1).padStart(6)} KB → ${(r.gz / 1024).toFixed(1).padStart(5)} KB gz  ${r.rel}`);
}

const byExt = new Map();
for (const r of rows) {
  const k = extname(r.rel) || '(无扩展名)';
  const e = byExt.get(k) || { raw: 0, gz: 0 };
  e.raw += r.bytes; e.gz += r.gz;
  byExt.set(k, e);
}
console.log('--- 按类型 ---');
for (const [k, v] of [...byExt].sort((a, b) => b[1].raw - a[1].raw)) {
  console.log(`  ${k.padEnd(8)} 原始 ${(v.raw / 1024).toFixed(1).padStart(5)} KB　gzip ${(v.gz / 1024).toFixed(1).padStart(5)} KB`);
}

if (totalHeadroom < 0) {
  breaches.unshift(`总计超出预算 ${(-totalHeadroom).toFixed(1)} KB（实测 ${totalGzKb.toFixed(1)} KB / 预算 ${BUDGET_KB} KB gzip）`);
}
if (breaches.length > 0) {
  console.log('');
  for (const b of breaches) console.log(`✖ ${b}`);
  process.exit(1);
}
console.log(`\n在预算内（总余量 +${totalHeadroom.toFixed(1)} KB gzip）`);


