// 首屏体积审计：只统计「打开页面必须先下」的文件，按组和单文件列出，超预算就退非零。
// 真正决定用户等待的是压缩后的传输量（Pages / Cloudflare 都会 gzip），所以预算按 gzip 算。
// 用法：node tools/size-audit.mjs [--budget 260]
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, brotliCompressSync, constants } from 'node:zlib';
import { arg, fromRoot, walkFiles } from './lib/common.mjs';

const DIST = fromRoot('dist');

/* 已经压缩过的格式不再压，按原大小算 */
const PRECOMPRESSED = new Set(['.webp', '.png', '.jpg', '.jpeg', '.woff2', '.gz', '.br']);
/* js/ui/audio.js 在用户首次交互时按需动态加载，不属于首屏阻塞资源。 */
const LAZY_SCRIPTS = new Set(['js/ui/audio.js']);

export function collectBootFiles(distDir = DIST) {
  const rows = [];
  const add = (p, group) => {
    if (!existsSync(p)) return;
    const st = statSync(p);
    if (!st.isFile()) return;
    const rel = p.slice(distDir.length + 1).replace(/\\/g, '/');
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
      const rel = p.slice(distDir.length + 1).replace(/\\/g, '/');
      if (skipRel && skipRel.has(rel)) continue;
      add(p, group);
    }
  };

  /* index.html 发布态已内联 poolIndex（data/index.json），避免重复计入首屏体积；
     css/page.css 仅供 about/sources/privacy 静态页使用，不属于首页首屏。 */
  const indexHtmlPath = join(distDir, 'index.html');
  const hasInlinePoolIndex = existsSync(indexHtmlPath)
    && /<script\b[^>]*\bid=["']poolIndex["']/i.test(readFileSync(indexHtmlPath, 'utf8'));

  for (const f of ['index.html', 'css/style.css', 'js/game.js']) {
    add(join(distDir, f), '页面与入口');
  }
  if (!hasInlinePoolIndex) add(join(distDir, 'data/index.json'), '卡池数据');
  add(join(distDir, 'data/pool.json'), '卡池数据');
  add(join(distDir, 'img/cards/manifest.json'), '图源清单');
  add(join(distDir, 'img/plates/plates.json'), '图源清单');

  if (existsSync(join(distDir, 'js/lib.js'))) {
    add(join(distDir, 'js/lib.js'), '脚本');
  } else {
    addDir(join(distDir, 'js/core'), '脚本');
    addDir(join(distDir, 'js/ui'), '脚本', LAZY_SCRIPTS);
  }
  addDir(join(distDir, 'js/app'), '脚本');
  addDir(join(distDir, 'data/sets'), '卡池分片');
  addDir(join(distDir, 'fonts/sub'), '字体');
  return rows;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  /* Wave 3 合并基线约 246 KB gzip（800/800 完整释义 pool.json 90 KB + 子集字体 37 KB + lib.js 32 KB + app 67 KB + 入口 21 KB + 精简图源清单 2 KB）；
     默认预算设 260 KB 防止后续无意识膨胀，仍可通过 --budget 覆盖。 */
  const BUDGET_KB = Number(arg('--budget', '260'));

  if (!existsSync(DIST)) { console.error('没有 dist/，先跑 node tools/build-site.mjs'); process.exit(1); }

  const rows = collectBootFiles(DIST);
  const total = rows.reduce((a, r) => a + r.bytes, 0);
  const totalGz = rows.reduce((a, r) => a + r.gz, 0);
  const totalBr = rows.reduce((a, r) => a + r.br, 0);
  const groups = new Map();
  for (const r of rows) {
    const g = groups.get(r.group) || { raw: 0, gz: 0 };
    g.raw += r.bytes; g.gz += r.gz;
    groups.set(r.group, g);
  }

  console.log('=== 首屏体积 ===');
  console.log(`${rows.length} 个文件　原始 ${(total / 1024).toFixed(0)} KB　gzip ${(totalGz / 1024).toFixed(0)} KB　brotli ${(totalBr / 1024).toFixed(0)} KB（预算按 gzip ${BUDGET_KB} KB）`);
  for (const [g, v] of [...groups].sort((a, b) => b[1].raw - a[1].raw)) {
    console.log(`  ${g.padEnd(6, '　')} 原始 ${(v.raw / 1024).toFixed(0).padStart(4)} KB　gzip ${(v.gz / 1024).toFixed(0).padStart(4)} KB　${((v.raw / total) * 100).toFixed(0).padStart(3)}%`);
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
    console.log(`  ${k.padEnd(8)} 原始 ${(v.raw / 1024).toFixed(0).padStart(4)} KB　gzip ${(v.gz / 1024).toFixed(0).padStart(4)} KB`);
  }

  const over = totalGz / 1024 - BUDGET_KB;
  if (over > 0) {
    console.log(`\n超出预算 ${over.toFixed(0)} KB（gzip）`);
    process.exit(1);
  }
  console.log('\n在预算内');
}


