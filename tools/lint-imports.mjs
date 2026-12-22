// 模块接线自检：每个 import 到的名字必须在目标文件里 export，每个动态 import 的路径必须存在；
// 同时检查 js/ 内的未使用的具名导入、零调用方的导出、ES 模块循环依赖，以及 window.Mystica* 全局引用是否都有对应导出。
// 拆模块之后最容易出错的就是这类「名字对不上 / 死导出 / 死导入 / 循环依赖 / 全局漏挂」，构建和单测都不会报，只有浏览器点了才炸。
// 用法：node tools/lint-imports.mjs
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';

function walk(dir, exts = ['.js'], out = []) {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, exts, out);
    else if (exts.some(ext => n.endsWith(ext))) out.push(p);
  }
  return out;
}

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* 去掉 static import 语句与普通字符串字面量，便于检测具名导入是否在文件体中被实际引用 */
function stripImportsAndStrings(src) {
  return src
    .replace(/\bimport\s+(?:[^'";]+?\s+from\s+)?['"][^'"]+['"]\s*;?/g, ' ')
    .replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, "''");
}

const IDENT_BOUNDARY_BEFORE = '(?<![A-Za-z0-9_$])(?<!(?<!\\.)\\.)';

function isIdentUsed(body, name) {
  return new RegExp(`${IDENT_BOUNDARY_BEFORE}${escapeRe(name)}(?![A-Za-z0-9_$])`).test(body);
}

/* 清掉注释、保留字符串字面量，避免注释里的示例代码触发误报 */
function stripComments(src) {
  return src.replace(
    /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    m => (m.startsWith('/*') || m.startsWith('//') ? '' : m)
  );
}

/* 从对象字面量体（花括号内部文本）提取顶层键名，跳过嵌套 [] / {} / () */
function parseObjectKeys(body) {
  const keys = new Set();
  let depth = 0, part = '';
  const flush = () => {
    const s = part.trim();
    part = '';
    if (!s || s.startsWith('...')) return;
    const m = /^(?:(?:get|set|async)\s+)?([A-Za-z_$][\w$]*)\s*(?::|\(|$)/.exec(s);
    if (m) keys.add(m[1]);
  };
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '{' || ch === '[' || ch === '(') { depth++; part += ch; }
    else if (ch === '}' || ch === ']' || ch === ')') { depth = Math.max(0, depth - 1); part += ch; }
    else if (ch === ',' && depth === 0) flush();
    else part += ch;
  }
  flush();
  return keys;
}

/* 从源码指定位置开始的 `{ ... }` 里提取顶层键名 */
function extractBraceKeys(src, openIdx) {
  if (openIdx < 0 || src[openIdx] !== '{') return null;
  let depth = 0;
  for (let i = openIdx; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return parseObjectKeys(src.slice(openIdx + 1, i));
    }
  }
  return null;
}

const files = walk(join(ROOT, 'js')).map(normalize).sort();
const rel = p => relative(ROOT, p).replace(/\\/g, '/');

/* 收集每个文件的导出名与 Mystica* 全局定义 */
const exportsOf = new Map();
const definedGlobals = new Map();       // MysticaX -> normalized file path
const globalMembers = new Map();        // MysticaX -> Set<string> | null
const cleanSrcOf = new Map();

for (const f of files) {
  const clean = stripComments(readFileSync(f, 'utf8'));
  cleanSrcOf.set(f, clean);

  const names = new Set();
  for (const m of clean.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of clean.matchAll(/^export\s*\{([^}]+)\}/gm)) {
    for (const part of m[1].split(',')) {
      const n = part.trim().split(/\s+as\s+/).pop().trim();
      if (n) names.add(n);
    }
  }
  exportsOf.set(f, names);

  /* 收集 (root|window|globalThis).Mystica* = ... 的全局定义 */
  for (const m of clean.matchAll(/\b(?:root|window|globalThis)\.(Mystica[A-Za-z0-9_$]*)\s*=(?!=)\s*/g)) {
    const gName = m[1];
    definedGlobals.set(gName, f);
    const rhsStart = m.index + m[0].length;
    let members = null;
    if (clean[rhsStart] === '{') {
      members = extractBraceKeys(clean, rhsStart);
    } else {
      // UMD 工厂末尾的 `return { ... };`
      let lastReturn = -1;
      for (const rm of clean.matchAll(/\breturn\s*\{/g)) lastReturn = rm.index + rm[0].length - 1;
      if (lastReturn >= 0) members = extractBraceKeys(clean, lastReturn);
    }
    globalMembers.set(gName, members);
  }
}

/* 收集 index.html 引入的经典脚本，确保被引用的 Mystica* 全局真的挂到了页面上 */
const htmlScripts = new Set();
const indexPath = join(ROOT, 'index.html');
if (existsSync(indexPath)) {
  const html = readFileSync(indexPath, 'utf8');
  for (const m of html.matchAll(/<script\b[^>]*\bsrc=['"]([^'"]+)['"]/gi)) {
    const src = m[1];
    if (!src.startsWith('http') && !src.startsWith('//')) {
      htmlScripts.add(normalize(join(ROOT, src)));
    }
  }
}

const problems = [];
const deps = new Map(files.map(f => [f, new Set()]));
const usedExports = new Map(files.map(f => [f, new Set()]));
let checkedImports = 0, checkedFiles = 0, checkedGlobals = 0;

function markExportUsed(target, name) {
  const set = usedExports.get(target);
  if (set) set.add(name);
}

function markAllExportsUsed(target) {
  const exps = exportsOf.get(target);
  const set = usedExports.get(target);
  if (exps && set) for (const n of exps) set.add(n);
}

function recordNamespaceUsage(body, alias, target) {
  const re = new RegExp(`${IDENT_BOUNDARY_BEFORE}${escapeRe(alias)}\\.([A-Za-z_$][\\w$]*)`, 'g');
  let matched = false;
  for (const pm of body.matchAll(re)) {
    matched = true;
    markExportUsed(target, pm[1]);
  }
  if (!matched && isIdentUsed(body, alias)) markAllExportsUsed(target);
}

function recordDynamicImportUsage(f, src) {
  for (const m of src.matchAll(/\b(?:const|let|var)\s+(\{[^}]*\}|[A-Za-z_$][\w$]*)\s*=\s*await\s+import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    const lhs = m[1].trim();
    const spec = m[2];
    if (!spec.startsWith('.')) continue;
    const target = normalize(join(dirname(f), spec));
    if (!exportsOf.has(target)) continue;
    if (lhs.startsWith('{')) {
      for (const part of lhs.slice(1, -1).split(',')) {
        const n = part.trim().split(/\s*:\s*/)[0].trim();
        if (n) markExportUsed(target, n);
      }
    } else {
      const re = new RegExp(`${IDENT_BOUNDARY_BEFORE}${escapeRe(lhs)}\\.([A-Za-z_$][\\w$]*)`, 'g');
      let matched = false;
      for (const pm of src.matchAll(re)) {
        matched = true;
        markExportUsed(target, pm[1]);
      }
      if (!matched) markAllExportsUsed(target);
    }
  }
}

for (const f of files) {
  const src = cleanSrcOf.get(f);
  const body = stripImportsAndStrings(src);
  const importedLocals = [];
  checkedFiles++;

  /* 静态 import：文件存在 + 名字有导出 + 记录依赖边 + 记录导出调用方 */
  for (const m of src.matchAll(/\bimport\s+(?:([^'";]+?)\s+from\s+)?['"]([^'"]+)['"]/g)) {
    const clause = (m[1] || '').trim();
    const spec = m[2];
    if (!spec.startsWith('.')) continue;                      // 第三方/浏览器内置不查
    const target = normalize(join(dirname(f), spec));
    if (!existsSync(target)) { problems.push(`${rel(f)}: 找不到 ${spec}`); continue; }
    deps.get(f).add(target);
    if (!clause) continue;
    const ns = /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(clause);
    if (ns) recordNamespaceUsage(body, ns[1], target);
    const named = /\{([^}]*)\}/.exec(clause);
    if (!named) continue;                                     // `import x from` 这种本项目没有
    const set = exportsOf.get(target);
    for (const part of named[1].split(',')) {
      const segs = part.trim().split(/\s+as\s+/);
      const n = (segs[0] || '').trim();
      const local = (segs[1] || segs[0] || '').trim();
      if (!n) continue;
      checkedImports++;
      markExportUsed(target, n);
      importedLocals.push({ local, spec });
      if (set && !set.has(n)) problems.push(`${rel(f)}: ${spec} 没有导出 ${n}`);
    }
  }

  /* 静态 re-export：export { ... } from './...' / export * from './...' */
  for (const m of src.matchAll(/\bexport\s+(?:\*|\{([^}]*)\})\s+from\s+['"]([^'"]+)['"]/g)) {
    const spec = m[2];
    if (!spec.startsWith('.')) continue;
    const target = normalize(join(dirname(f), spec));
    if (!existsSync(target)) { problems.push(`${rel(f)}: re-export 找不到 ${spec}`); continue; }
    deps.get(f).add(target);
    if (m[1]) {
      const set = exportsOf.get(target);
      for (const part of m[1].split(',')) {
        const n = part.trim().split(/\s+as\s+/)[0].trim();
        if (!n) continue;
        checkedImports++;
        markExportUsed(target, n);
        if (set && !set.has(n)) problems.push(`${rel(f)}: re-export ${spec} 没有导出 ${n}`);
      }
    } else {
      markAllExportsUsed(target);
    }
  }

  /* 动态 import：路径要存在 + 记录解构或命名空间调用的导出 */
  for (const m of src.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    const spec = m[1];
    if (!spec.startsWith('.')) continue;
    const target = normalize(join(dirname(f), spec));
    if (!existsSync(target)) problems.push(`${rel(f)}: 动态 import 找不到 ${spec}`);
  }
  recordDynamicImportUsage(f, src);

  /* 未使用的具名导入检查 */
  for (const { local, spec } of importedLocals) {
    if (!isIdentUsed(body, local)) {
      problems.push(`${rel(f)}: 导入了未使用的 ${local}（来自 ${spec}）`);
    }
  }

  /* 全局引用检查：window.Mystica* / globalThis.Mystica* / root.Mystica*（排除赋值左侧） */
  const aliases = new Map();
  for (const m of src.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:window|globalThis|root)\.(Mystica[A-Za-z0-9_$]*)\b(?!\s*\.)/g)) {
    aliases.set(m[1], m[2]);
  }
  for (const m of src.matchAll(/\b(?:window|globalThis|root)\.(Mystica[A-Za-z0-9_$]*)\b(?:\.([A-Za-z_$][\w$]*)\b)?(?!\s*=(?!=))/g)) {
    const gName = m[1];
    const member = m[2];
    checkedGlobals++;
    if (!definedGlobals.has(gName)) {
      problems.push(`${rel(f)}: 引用了未定义的全局对象 ${gName}`);
      continue;
    }
    const defFile = definedGlobals.get(gName);
    if (htmlScripts.size && !htmlScripts.has(defFile)) {
      problems.push(`${rel(f)}: 全局对象 ${gName}（定义于 ${rel(defFile)}）未在 index.html 引入`);
    }
    if (member) {
      const members = globalMembers.get(gName);
      if (members && !members.has(member)) {
        problems.push(`${rel(f)}: ${gName} 没有导出成员 ${member}`);
      }
    }
  }
  for (const [alias, gName] of aliases) {
    const members = globalMembers.get(gName);
    if (!members) continue;
    const re = new RegExp(`(?<!\\.)\\b${alias}\\.([A-Za-z_$][\\w$]*)`, 'g');
    for (const m of src.matchAll(re)) {
      const member = m[1];
      if (!members.has(member)) {
        problems.push(`${rel(f)}: ${alias}（${gName}）没有导出成员 ${member}`);
      }
    }
  }
}

/* 补充扫描 test/ 与 tools/ 对 js/ 导出的引用，避免单测专用导出被误报为零调用方 */
const extraConsumers = [
  ...walk(join(ROOT, 'test'), ['.js', '.mjs']),
  ...walk(join(ROOT, 'tools'), ['.js', '.mjs']),
].map(normalize);

for (const f of extraConsumers) {
  const src = stripComments(readFileSync(f, 'utf8'));
  const body = stripImportsAndStrings(src);
  for (const m of src.matchAll(/\bimport\s+(?:([^'";]+?)\s+from\s+)?['"]([^'"]+)['"]/g)) {
    const clause = (m[1] || '').trim();
    const spec = m[2];
    if (!spec.startsWith('.')) continue;
    const target = normalize(join(dirname(f), spec));
    if (!exportsOf.has(target) || !clause) continue;
    const ns = /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(clause);
    if (ns) recordNamespaceUsage(body, ns[1], target);
    const named = /\{([^}]*)\}/.exec(clause);
    if (named) {
      for (const part of named[1].split(',')) {
        const n = part.trim().split(/\s+as\s+/)[0].trim();
        if (n) markExportUsed(target, n);
      }
    }
  }
  recordDynamicImportUsage(f, src);
}

/* 零调用方导出检查 */
let checkedExports = 0;
for (const f of files) {
  const exps = exportsOf.get(f);
  if (!exps || !exps.size) continue;
  const used = usedExports.get(f) || new Set();
  for (const name of exps) {
    checkedExports++;
    if (!used.has(name)) {
      problems.push(`${rel(f)}: 导出了未被使用的 ${name}`);
    }
  }
}

/* ES 模块循环依赖检查（三色 DFS，按规范轮转去重） */
const color = new Map(); // 0/undefined=未访 1=在栈 2=完成
const stack = [];
const seenCycles = new Set();

function dfs(u) {
  color.set(u, 1);
  stack.push(u);
  for (const v of deps.get(u) || []) {
    if (!deps.has(v)) continue;
    const c = color.get(v) || 0;
    if (c === 1) {
      const cyc = stack.slice(stack.indexOf(v));
      const minIdx = cyc.reduce((best, cur, idx) => (rel(cur) < rel(cyc[best]) ? idx : best), 0);
      const canonical = [...cyc.slice(minIdx), ...cyc.slice(0, minIdx)];
      const key = canonical.map(rel).join(' -> ');
      if (!seenCycles.has(key)) {
        seenCycles.add(key);
        problems.push(`循环依赖：${[...canonical, canonical[0]].map(rel).join(' → ')}`);
      }
    } else if (c === 0) {
      dfs(v);
    }
  }
  stack.pop();
  color.set(u, 2);
}

for (const f of files) {
  if (!color.get(f)) dfs(f);
}

console.log(`检查 ${checkedFiles} 个文件、${checkedImports} 个具名导入、${checkedExports} 个具名导出、${checkedGlobals} 处全局引用（定义 ${definedGlobals.size} 个 Mystica*）`);
if (problems.length) {
  for (const p of problems) console.log('✖ ' + p);
  console.log(`\n${problems.length} 处接线问题`);
  process.exit(1);
}
console.log('接线完整');
