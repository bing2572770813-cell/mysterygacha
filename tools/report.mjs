// 产物体检：按类别统计 dist 体积、估算 gzip、检查关键页面指标。
// 用法：node tools/report.mjs
import { statSync, readFileSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fromRoot, walkFiles } from './lib/common.mjs';

const DIST = fromRoot('dist');
if (!existsSync(DIST)) {
  console.error('先跑 node tools/build-site.mjs');
  process.exit(1);
}

const files = walkFiles(DIST);

const kind = p => {
  const e = extname(p);
  if (e === '.html') return 'HTML';
  if (e === '.css') return 'CSS';
  if (e === '.js') return 'JS';
  if (e === '.json') return '数据';
  if (e === '.ttf' || e === '.woff2') return '字体';
  if (e === '.webp' || e === '.png' || e === '.jpg' || e === '.jpeg' || e === '.svg') return '图像';
  return '其他';
};

const rows = {};
let total = 0,
  gzTotal = 0;
for (const f of files) {
  const buf = readFileSync(f);
  const k = kind(f);
  const gz = ['.html', '.css', '.js', '.json'].includes(extname(f))
    ? gzipSync(buf).length
    : buf.length;
  rows[k] = rows[k] || { n: 0, raw: 0, gz: 0 };
  rows[k].n++;
  rows[k].raw += buf.length;
  rows[k].gz += gz;
  total += buf.length;
  gzTotal += gz;
}

console.log('体积构成（dist/，' + files.length + ' 个文件）');
console.log('类别   文件数      原始        gzip');
for (const [k, v] of Object.entries(rows).sort((a, b) => b[1].raw - a[1].raw)) {
  console.log(
    `${k.padEnd(4, ' ')}  ${String(v.n).padStart(6)}  ${(v.raw / 1024).toFixed(0).padStart(8)}KB  ${(v.gz / 1024).toFixed(0).padStart(8)}KB`,
  );
}
console.log(
  `${'合计'.padEnd(4, ' ')}  ${String(files.length).padStart(6)}  ${(total / 1024).toFixed(0).padStart(8)}KB  ${(gzTotal / 1024).toFixed(0).padStart(8)}KB`,
);

const top = files
  .map(f => ({ f, s: statSync(f).size }))
  .sort((a, b) => b.s - a.s)
  .slice(0, 6);
console.log('\n最大的六个文件');
for (const t of top)
  console.log(
    `  ${(t.s / 1024).toFixed(0).padStart(5)}KB  ${t.f.replace(DIST + '/', '').replace(/\\/g, '/')}`,
  );

// 页面指标
const html = readFileSync(join(DIST, 'index.html'), 'utf8');
const checks = [
  ['viewport 已声明', /name="viewport"/.test(html)],
  ['title 存在', /<title>[^<]+<\/title>/.test(html)],
  ['meta description', /name="description"/.test(html)],
  ['og 元信息', /property="og:title"/.test(html)],
  ['favicon 内联', /rel="icon"/.test(html)],
  ['无阻塞式外部脚本', !/<script[^>]+src="https?:/.test(html)],
  [
    '字体已声明 font-display',
    /font-display:\s*swap/.test(readFileSync(join(DIST, 'css/style.css'), 'utf8')),
  ],
  ['语言已声明', /<html lang="zh-CN"/.test(html)],
];
console.log('\n页面指标');
let bad = 0;
for (const [name, ok] of checks) {
  if (!ok) bad++;
  console.log(`  ${ok ? '✔' : '✖'} ${name}`);
}

// 对比度检查（WCAG 2.1，针对纯文本 4.5:1）
function hex2rgb(h) {
  const x = h.replace('#', '');
  return [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16) / 255);
}
function lin(c) {
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function lum(h) {
  const [r, g, b] = hex2rgb(h);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function ratio(a, b) {
  const la = lum(a),
    lb = lum(b);
  const hi = Math.max(la, lb),
    lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}
const cssText = readFileSync(join(DIST, 'css/style.css'), 'utf8');
const tok = name => {
  const key = '--' + name + ':';
  const i = cssText.indexOf(key);
  if (i < 0) return null;
  const seg = cssText.slice(i + key.length, i + key.length + 24);
  const m = seg.match(/#[0-9a-fA-F]{3,8}/);
  return m ? m[0] : null;
};
const pairs = [
  ['正文', tok('ink'), tok('paper')],
  ['次要文字', tok('muted'), tok('paper')],
  ['提示文字', tok('faint'), tok('paper')],
  ['金色强调', tok('gold'), tok('paper')],
  ['卡片正文', '#4a3d55', '#fffdf8'],
];
console.log('\n对比度（AA 需 ≥4.5）');
for (const [name, fg, bg] of pairs) {
  if (!fg || !bg) {
    bad++;
    console.log(`  ✖ ${name} 取色失败`);
    continue;
  }
  const r = ratio(fg, bg);
  const ok = r >= 4.5;
  if (!ok) bad++;
  console.log(`  ${ok ? '✔' : '✖'} ${name.padEnd(6, ' ')} ${r.toFixed(2)}`);
}

// 首屏预算（含合并后的 js/lib.js、ESM js/app/* 与单文件卡池 data/pool.json）
const first = ['index.html', 'css/style.css', 'js/game.js', 'js/lib.js', 'data/pool.json'];
let firstRaw = 0;
for (const f of first) {
  const p = join(DIST, f);
  if (existsSync(p)) firstRaw += statSync(p).size;
}
for (const dir of ['js/core', 'js/ui', 'js/app']) {
  for (const p of walkFiles(join(DIST, dir))) firstRaw += statSync(p).size;
}
let fontRaw = 0;
for (const p of walkFiles(join(DIST, 'fonts/sub'))) fontRaw += statSync(p).size;
console.log(
  `\n首屏（文档+脚本+样式+卡池+字体）：${((firstRaw + fontRaw) / 1024).toFixed(0)}KB，预算 1200KB`,
);
if (firstRaw + fontRaw > 1200 * 1024) {
  bad++;
  console.log('  ✖ 超出首屏预算');
} else console.log('  ✔ 在预算内');

process.exit(bad ? 1 : 0);
