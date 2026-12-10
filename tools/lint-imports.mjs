// 模块接线自检：每个 import 到的名字必须在目标文件里 export，每个动态 import 的路径必须存在。
// 拆模块之后最容易出错的就是这类「名字对不上」，构建和单测都不会报，只有浏览器点了才炸。
// 用法：node tools/lint-imports.mjs
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (n.endsWith('.js')) out.push(p);
  }
  return out;
}

const files = [join(ROOT, 'js/game.js'), ...walk(join(ROOT, 'js/app')), ...walk(join(ROOT, 'js/core')), ...walk(join(ROOT, 'js/ui'))];
const rel = p => relative(ROOT, p).replace(/\\/g, '/');

/* 收集每个文件的导出名 */
const exportsOf = new Map();
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  const names = new Set();
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of src.matchAll(/^export\s*\{([^}]+)\}/gm)) {
    for (const part of m[1].split(',')) {
      const n = part.trim().split(/\s+as\s+/).pop().trim();
      if (n) names.add(n);
    }
  }
  exportsOf.set(normalize(f), names);
}

const problems = [];
let checkedImports = 0, checkedFiles = 0;

for (const f of files) {
  const src = readFileSync(f, 'utf8');
  checkedFiles++;

  /* 静态 import：文件存在 + 名字有导出 */
  for (const m of src.matchAll(/import\s+(?:([^'"]+?)\s+from\s+)?['"]([^'"]+)['"]/g)) {
    const clause = (m[1] || '').trim();
    const spec = m[2];
    if (!spec.startsWith('.')) continue;                      // 第三方/浏览器内置不查
    const target = normalize(join(dirname(f), spec));
    if (!existsSync(target)) { problems.push(`${rel(f)}: 找不到 ${spec}`); continue; }
    if (!clause) continue;
    const named = /\{([^}]*)\}/.exec(clause);
    if (!named) continue;                                     // `import x from` 这种本项目没有
    const set = exportsOf.get(target);
    for (const part of named[1].split(',')) {
      const n = part.trim().split(/\s+as\s+/)[0].trim();
      if (!n) continue;
      checkedImports++;
      if (set && !set.has(n)) problems.push(`${rel(f)}: ${spec} 没有导出 ${n}`);
    }
  }

  /* 动态 import：路径要存在 */
  for (const m of src.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    const spec = m[1];
    if (!spec.startsWith('.')) continue;
    const target = normalize(join(dirname(f), spec));
    if (!existsSync(target)) problems.push(`${rel(f)}: 动态 import 找不到 ${spec}`);
  }
}

/* 反过来查：有 export 但没人引用的，只提示不报错 */
console.log(`检查 ${checkedFiles} 个文件、${checkedImports} 个具名导入`);
if (problems.length) {
  for (const p of problems) console.log('✖ ' + p);
  console.log(`\n${problems.length} 处接线问题`);
  process.exit(1);
}
console.log('接线完整');
