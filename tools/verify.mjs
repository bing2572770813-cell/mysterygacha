// 一把梭：把发布前该跑的全跑一遍——回归、冒烟、界面、离线、性能预算。
// 每轮改动后跑这个，避免漏掉某一项（上一轮就是漏看了 CI 的结论才发现）。
// 用法：node tools/verify.mjs [--url https://...]
import { execFileSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const URL_ = arg('--url', '');
const requireBrowser = !!process.env.MYSTICA_REQUIRE_BROWSER;

/* 环境：浏览器路径与依赖检查统一交给各子工具（tools/lib/harness.mjs）；
   缺了按「跳过」退出（码 2），在这里显示成 ◌ 并单独计数。
   设了 MYSTICA_REQUIRE_BROWSER 时，跳过视为失败，避免绿勾零覆盖。 */
const steps = [
  ['回归（构建/接线/单测/审计/资产/体积/dist）', ['tools/regression.mjs']],
  ['冒烟（部署形态）', ['tools/smoke.mjs', ...(URL_ ? ['--url', URL_] : [])]],
  ['界面（视图与错误态）', ['tools/check-ui.mjs', ...(URL_ ? ['--url', URL_] : [])]],
  ['离线（Service Worker）', ['tools/check-offline.mjs']],
  ['交互边界（连点/快捷键/收尾）', ['tools/check-edges.mjs']],
  ['性能预算（启动/CLS/LCP/交互）', ['tools/perf-budget.mjs']],
];

const results = [];
const t0 = Date.now();
for (const [name, args] of steps) {
  const started = Date.now();
  let state = 'pass', tail = '';
  try {
    const out = execFileSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    tail = out.trim().split('\n').slice(-1)[0] || '';
  } catch (e) {
    // 退出码 2 = 环境缺失（没有 playwright-core / 浏览器），与「检查失败」分开；
    // 设了 MYSTICA_REQUIRE_BROWSER 时，跳过也按失败处理
    state = e.status === 2 && !requireBrowser ? 'skip' : 'fail';
    const out = (e.stdout || '') + (e.stderr || '');
    tail = out.trim().split('\n').filter(l => l.trim()).slice(-2).join(' | ') || e.message;
  }
  results.push({ name, state, ms: Date.now() - started, note: tail });
}

const MARK = { pass: '✔', fail: '✖', skip: '◌' };
const pad = (s, n) => s + ' '.repeat(Math.max(0, n - [...s].length));
console.log('\n全量验证');
for (const r of results) {
  console.log(`${MARK[r.state]} ${pad(r.name, 40)} ${String(r.ms + 'ms').padStart(7)}  ${r.note}`);
}
const failed = results.filter(r => r.state === 'fail').length;
const skipped = results.filter(r => r.state === 'skip').length;
console.log(`\n共 ${results.length} 组，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s — `
  + (failed ? `${failed} 组失败` : skipped ? `通过，${skipped} 组跳过（环境缺浏览器，未覆盖）` : '全部通过'));
process.exit(failed || (requireBrowser && skipped) ? 1 : 0);
