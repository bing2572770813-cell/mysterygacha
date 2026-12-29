// 发版前回归：构建 → 单测 → 内容审计 → 组装 dist，并检查产物。
// 用法：node tools/regression.mjs
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, dirStats, fromRoot } from './lib/common.mjs';
const steps = [];
let failed = 0;

function summarizeFailure(out, errMsg) {
  const lines = String(out || '').split('\n');
  const tapBlocks = [];
  let inBlock = false;
  for (const line of lines) {
    if (/^\s*not ok\b/.test(line)) {
      inBlock = true;
      tapBlocks.push(line);
      continue;
    }
    if (inBlock) {
      tapBlocks.push(line);
      if (/^\s*\.\.\.\s*$/.test(line)) inBlock = false;
    }
  }
  if (tapBlocks.length) {
    const firstFail = tapBlocks.find((l) => /^\s*not ok\b/.test(l))?.trim() || '单元测试失败';
    const failCount = String(out).match(/^# fail (\d+)/m)?.[1];
    const tail = failCount ? `${firstFail}（共 ${failCount} 项失败）` : firstFail;
    const errHints = lines.filter((l) => /^#\s*(?:[A-Z]\w*Error\b|at\s+)/.test(l)).slice(0, 12);
    const detailLines = [...errHints, ...tapBlocks].slice(0, 80);
    return { tail, detail: detailLines.join('\n') };
  }
  const nonEmpty = lines.filter((l) => l.trim());
  const diagLines = nonEmpty.filter((l) => /(?:^\s*✖|\bAssertionError\b|\b[A-Z]\w*Error\b|\bError:)/.test(l));
  const tailLines = nonEmpty.slice(-20);
  const seen = new Set();
  const detailLines = [...diagLines.slice(0, 20), ...tailLines].filter((l) => {
    if (seen.has(l)) return false;
    seen.add(l);
    return true;
  });
  if (!detailLines.length && errMsg) detailLines.push(errMsg);
  const tail = (diagLines[0] || detailLines.slice(-2).join(' | ') || errMsg || '命令执行失败').trim();
  return { tail, detail: detailLines.join('\n') };
}

function run(name, cmd, check) {
  const started = Date.now();
  let out = '';
  let errMsg = '';
  let ok = true;
  const full = cmd.replace(/^node\b/, JSON.stringify(process.execPath));
  try {
    out = execSync(full, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    ok = false;
    out = [e.stdout, e.stderr].filter(Boolean).join('\n');
    errMsg = e.message || '';
  }
  if (ok && check) ok = check(out);
  if (!ok) failed++;
  const summary = ok
    ? { tail: out.trim().split('\n').slice(-2).join(' | '), detail: '' }
    : summarizeFailure(out, errMsg);
  steps.push({ name, ok, ms: Date.now() - started, tail: summary.tail, detail: summary.detail });
}

run('构建卡池（含 schema 校验）', 'node tools/build-pool.mjs', (out) => out.includes('校验通过'));
run('模块接线自检', 'node tools/lint-imports.mjs', (out) => out.includes('接线完整'));
run('未使用 CSS 门禁', 'node tools/dead-css.mjs', (out) => /疑似没人用 0 个/.test(out));
run('令牌对比度门禁', 'node tools/check-contrast.mjs', (out) => out.includes('对比度全部通过'));
/* 除了「没有失败」，还要求真的跑到了测试：命令写错时 --test 可能零测试通过 */
run(
  '单元测试',
  'node --test test/core.test.mjs test/app.test.mjs test/headers.test.mjs test/foley-a11y.test.mjs test/perf-hardening.test.mjs test/deploy.test.mjs test/dead-css.test.mjs test/lore-links.test.mjs test/pack3d.test.mjs test/cardback.test.mjs test/catalog-share.test.mjs test/glyphs.test.mjs test/motion-synth.test.mjs test/pool-prng.test.mjs test/quests-trophy.test.mjs test/timeline.test.mjs test/economy-odds.test.mjs',
  (out) => {
    const pass = Number((out.match(/pass (\d+)/) || [0, 0])[1]);
    return /fail 0/.test(out) && pass >= 30;
  }
);
run('内容审计（0 error / 0 warn）', 'node tools/audit.mjs', (out) => /error 0 \/ warn 0/.test(out));
run('图像资产体检', 'node tools/asset-audit.mjs', (out) => out.includes('资产齐全'));
run('组装 dist', 'node tools/build-site.mjs', (out) => /dist\/ 已生成/.test(out));
run('首屏体积（gzip 预算内）', 'node tools/size-audit.mjs', (out) => out.includes('在预算内'));

/* 卡表完成度：只报不拦。数字倒退时一眼能看见，不必专门去跑 status */
let statusLine = '（未生成，跑 npm run status）';
try {
  statusLine = execSync(`${JSON.stringify(process.execPath)} tools/card-status.mjs --print`, {
    cwd: ROOT,
    encoding: 'utf8',
  })
    .split('\n')[0]
    .replace(/^卡表：/, '');
} catch {}
steps.push({ name: '卡表完成度（只报不拦）', ok: true, ms: 0, tail: statusLine });

// 产物检查
const DIST = fromRoot('dist');
const must = [
  'index.html',
  'about.html',
  'sources.html',
  'privacy.html',
  '404.html',
  '_headers',
  'css/tokens.css',
  'css/style.css',
  'js/game.js',
  'js/lib.js',
  'sw.js',
  'data/index.json',
  'data/pool.json',
  'data/lore.json',
  'fonts/sub',
];
const missing = must.filter((p) => !existsSync(join(DIST, p)));
const distOk = missing.length === 0;
if (!distOk) failed++;
const size = existsSync(DIST) ? dirStats(DIST) : { files: 0, bytes: 0 };
steps.push({
  name: 'dist 关键文件齐全',
  ok: distOk,
  ms: 0,
  tail: distOk ? `${size.files} 个文件 ${(size.bytes / 1024).toFixed(0)}KB` : `缺：${missing.join(', ')}`,
});

console.log('\n发版回归');
for (const s of steps) {
  console.log(`${s.ok ? '✔' : '✖'} ${s.name.padEnd(22, ' ')} ${String(s.ms + 'ms').padStart(7)}  ${s.tail}`);
  if (!s.ok && s.detail) {
    for (const line of s.detail.split('\n')) {
      console.log(`    ${line}`);
    }
  }
}
console.log(failed ? `\n${failed} 项未通过，不要发布。` : '\n全部通过，可以发布。');
process.exit(failed ? 1 : 0);
