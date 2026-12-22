// 发版前回归：构建 → 单测 → 内容审计 → 组装 dist，并检查产物。
// 用法：node tools/regression.mjs
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';
const steps = [];
let failed = 0;

function run(name, cmd, check) {
  const started = Date.now();
  let out = '';
  let ok = true;
  const full = cmd.replace(/^node\b/, JSON.stringify(process.execPath));
  try {
    out = execSync(full, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    ok = false;
    out = (e.stdout || '') + (e.stderr || '') + (e.message || '');
  }
  if (ok && check) ok = check(out);
  if (!ok) failed++;
  steps.push({ name, ok, ms: Date.now() - started, tail: out.trim().split('\n').slice(-2).join(' | ') });
}

run('构建卡池（含 schema 校验）', 'node tools/build-pool.mjs', out => out.includes('校验通过'));
run('模块接线自检', 'node tools/lint-imports.mjs', out => out.includes('接线完整'));
/* 除了「没有失败」，还要求真的跑到了测试：命令写错时 --test 可能零测试通过 */
run('单元测试', 'node --test test/core.test.mjs test/app.test.mjs', out => {
  const pass = Number((out.match(/pass (\d+)/) || [0, 0])[1]);
  return /fail 0/.test(out) && pass >= 30;
});
run('内容审计（0 error / 0 warn）', 'node tools/audit.mjs', out => /error 0 \/ warn 0/.test(out));
run('图像资产体检', 'node tools/asset-audit.mjs', out => out.includes('资产齐全'));
run('组装 dist', 'node tools/build-site.mjs', out => /dist\/ 已生成/.test(out));
run('首屏体积（gzip 预算内）', 'node tools/size-audit.mjs', out => out.includes('在预算内'));

/* 卡表完成度：只报不拦。数字倒退时一眼能看见，不必专门去跑 status */
let statusLine = '（未生成，跑 npm run status）';
try {
  statusLine = execSync(`${JSON.stringify(process.execPath)} tools/card-status.mjs --print`, { cwd: ROOT, encoding: 'utf8' })
    .split('\n')[0].replace(/^卡表：/, '');
} catch {}
steps.push({ name: '卡表完成度（只报不拦）', ok: true, ms: 0, tail: statusLine });

// 产物检查
const DIST = join(ROOT, 'dist');
const must = ['index.html', 'about.html', 'sources.html', 'privacy.html', '404.html',
  'css/style.css', 'js/game.js', 'sw.js', 'data/index.json', 'data/pool.json', 'fonts/sub'];
const missing = must.filter(p => !existsSync(join(DIST, p)));
const distOk = missing.length === 0;
if (!distOk) failed++;
function walk(dir) {
  let n = 0, b = 0;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) { const r = walk(p); n += r.n; b += r.b; } else { n++; b += st.size; }
  }
  return { n, b };
}
const size = existsSync(DIST) ? walk(DIST) : { n: 0, b: 0 };
steps.push({ name: 'dist 关键文件齐全', ok: distOk, ms: 0, tail: distOk ? `${size.n} 个文件 ${(size.b / 1024).toFixed(0)}KB` : `缺：${missing.join(', ')}` });

// 发布态图源清单必须已精简（不含构建期署名字段）
{
  const STRIPPED = ['title', 'license', 'licenseUrl', 'artist', 'page', 'label'];
  const artPath = join(DIST, 'img/cards/manifest.json');
  const platePath = join(DIST, 'img/plates/plates.json');
  let ok = false;
  let detail = '';
  try {
    const artRaw = readFileSync(artPath, 'utf8');
    const plateRaw = readFileSync(platePath, 'utf8');
    const art = JSON.parse(artRaw);
    const plates = JSON.parse(plateRaw);
    const leaked = STRIPPED.filter(k => artRaw.includes(`"${k}"`) || plateRaw.includes(`"${k}"`));
    const platesFlat = Object.values(plates).length > 0 && Object.values(plates).every(v => typeof v === 'string');
    const artCompact = art && art.v === 1 && Array.isArray(art.ids) && art.ex && typeof art.ex === 'object';
    ok = leaked.length === 0 && platesFlat && artCompact;
    detail = ok
      ? `卡面 ${(artRaw.length / 1024).toFixed(1)}KB · 图版 ${(plateRaw.length / 1024).toFixed(1)}KB`
      : (leaked.length ? `残留字段：${leaked.join(', ')}` : '清单格式非精简态');
  } catch (e) {
    detail = e.message;
  }
  if (!ok) failed++;
  steps.push({ name: 'dist 图源清单已精简', ok, ms: 0, tail: detail });
}

console.log('\n发版回归');
for (const s of steps) {
  console.log(`${s.ok ? '✔' : '✖'} ${s.name.padEnd(22, ' ')} ${String(s.ms + 'ms').padStart(7)}  ${s.tail}`);
}
console.log(failed ? `\n${failed} 项未通过，不要发布。` : '\n全部通过，可以发布。');
process.exit(failed ? 1 : 0);




