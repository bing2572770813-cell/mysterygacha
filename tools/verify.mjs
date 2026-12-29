// 一把梭：把发布前该跑的全跑一遍——回归、冒烟、界面、离线、性能预算。
// 每轮改动后跑这个，避免漏掉某一项（上一轮就是漏看了 CI 的结论才发现）。
// 用法：node tools/verify.mjs [--browser-only] [--url https://...]
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { ROOT, arg, fromRoot, hasFlag, isTruthyEnv } from './lib/common.mjs';
import { findChrome } from './lib/harness.mjs';

const URL_ = arg('--url', '');
const BROWSER_ONLY = hasFlag('--browser-only');
const REQUIRE_BROWSER = isTruthyEnv('MYSTICA_REQUIRE_BROWSER');

if (BROWSER_ONLY && !existsSync(fromRoot('dist'))) {
  console.error('没有 dist/，请先构建产物（node tools/build-site.mjs 或 npm run check）后再跑 --browser-only');
  process.exit(1);
}

/* 环境：浏览器路径可以显式给；缺了就由各工具自己以「跳过」退出（码 2）。
   跳过在这里显示成 ◌ 并单独计数——以前它显示成 ✔，等于绿勾但零覆盖。
   CI 中设置 MYSTICA_REQUIRE_BROWSER=1 时，缺失浏览器或跳过一律视为失败。 */
const hasBrowser = !isTruthyEnv('MYSTICA_NO_BROWSER') && Boolean(findChrome());

const allSteps = [
  ['回归（构建/接线/单测/审计/资产/体积/dist）', ['tools/regression.mjs'], false],
  ['冒烟（部署形态）', ['tools/smoke.mjs', ...(URL_ ? ['--url', URL_] : [])], false],
  ['界面（视图与错误态）', ['tools/check-ui.mjs', ...(URL_ ? ['--url', URL_] : [])], true],
  ['离线（Service Worker）', ['tools/check-offline.mjs'], true],
  ['交互边界（连点/快捷键/收尾）', ['tools/check-edges.mjs'], true],
  ['性能预算（启动/CLS/LCP/交互）', ['tools/perf-budget.mjs'], true],
];
const steps = BROWSER_ONLY ? allSteps.filter(([, , needsBrowser]) => needsBrowser) : allSteps;

const results = [];
const t0 = Date.now();
for (const [name, args, needsBrowser] of steps) {
  if (needsBrowser && !hasBrowser) {
    if (REQUIRE_BROWSER) {
      results.push({ name, state: 'fail', ms: 0, note: '没有浏览器（MYSTICA_REQUIRE_BROWSER=1，跳过视为失败）' });
    } else {
      results.push({ name, state: 'skip', ms: 0, note: '没有浏览器，跳过' });
    }
    continue;
  }
  const started = Date.now();
  let state = 'pass';
  let tail = '';
  try {
    const out = execFileSync(process.execPath, args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    tail = out.trim().split('\n').slice(-1)[0] || '';
  } catch (e) {
    // 退出码 2 = 环境缺失（没有 playwright-core / 浏览器），MYSTICA_REQUIRE_BROWSER=1 时同样视为失败
    state = e.status === 2 && !REQUIRE_BROWSER ? 'skip' : 'fail';
    const out = (e.stdout || '') + (e.stderr || '');
    tail =
      out
        .trim()
        .split('\n')
        .filter((l) => l.trim())
        .slice(-2)
        .join(' | ') || e.message;
  }
  results.push({ name, state, ms: Date.now() - started, note: tail });
}

const MARK = { pass: '✔', fail: '✖', skip: '◌' };
const pad = (s, n) => s + ' '.repeat(Math.max(0, n - [...s].length));
console.log('\n全量验证');
for (const r of results) {
  console.log(`${MARK[r.state]} ${pad(r.name, 40)} ${String(r.ms + 'ms').padStart(7)}  ${r.note}`);
}
const failed = results.filter((r) => r.state === 'fail').length;
const skipped = results.filter((r) => r.state === 'skip').length;
const gateFailed = failed > 0 || (REQUIRE_BROWSER && skipped > 0);
console.log(
  `\n共 ${results.length} 组，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s — ` +
    (gateFailed
      ? `${failed} 组失败${skipped ? `，${skipped} 组跳过` : ''}`
      : skipped
        ? `通过，${skipped} 组跳过（环境缺浏览器，未覆盖）`
        : '全部通过')
);
process.exit(gateFailed ? 1 : 0);
