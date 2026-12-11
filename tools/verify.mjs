// 一把梭：把发布前该跑的全跑一遍——回归、冒烟、界面、离线、性能预算。
// 每轮改动后跑这个，避免漏掉某一项（上一轮就是漏看了 CI 的结论才发现）。
// 用法：node tools/verify.mjs [--url https://...]
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const URL_ = arg('--url', '');

/* 环境：python 与 chromium 路径可以显式给，缺了就让各工具自己跳过 */
const PY = process.env.MYSTICA_PY || (process.platform === 'win32' ? 'python' : 'python3');
const hasBrowser = !!(process.env.MYSTICA_CHROME
  || existsSync(join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'))
  || existsSync('/usr/bin/google-chrome') || existsSync('/usr/bin/chromium'));

const steps = [
  ['回归（构建/接线/单测/审计/资产/体积/dist）', ['tools/regression.mjs'], true],
  ['冒烟（部署形态）', ['tools/smoke.mjs', '--python', PY, ...(URL_ ? ['--url', URL_] : [])], true],
  ['界面（视图与错误态）', ['tools/check-ui.mjs', ...(URL_ ? ['--url', URL_] : [])], hasBrowser],
  ['离线（Service Worker）', ['tools/check-offline.mjs'], hasBrowser],
  ['交互边界（连点/快捷键/收尾）', ['tools/check-edges.mjs'], hasBrowser],
  ['性能预算（启动/CLS/LCP/交互）', ['tools/perf-budget.mjs'], hasBrowser],
];

const results = [];
const t0 = Date.now();
for (const [name, args, needed] of steps) {
  if (!needed) { results.push({ name, ok: true, ms: 0, note: '跳过（没有浏览器）' }); continue; }
  const started = Date.now();
  let ok = true, tail = '';
  try {
    const out = execFileSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    tail = out.trim().split('\n').slice(-1)[0] || '';
  } catch (e) {
    ok = false;
    const out = (e.stdout || '') + (e.stderr || '');
    tail = out.trim().split('\n').filter(l => l.trim()).slice(-2).join(' | ') || e.message;
  }
  results.push({ name, ok, ms: Date.now() - started, note: tail });
}

const pad = (s, n) => s + ' '.repeat(Math.max(0, n - [...s].length * 1));
console.log('\n全量验证');
for (const r of results) {
  console.log(`${r.ok ? '✔' : '✖'} ${pad(r.name, 40)} ${String(r.ms + 'ms').padStart(7)}  ${r.note}`);
}
const failed = results.filter(r => !r.ok).length;
console.log(`\n共 ${results.length} 组，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s — ${failed ? failed + ' 组失败' : '全部通过'}`);
process.exit(failed ? 1 : 0);


