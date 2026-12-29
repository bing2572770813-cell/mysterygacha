// 模块接线自检：每个 import 到的名字必须在目标文件里 export，每个动态 import 的路径必须存在；
// 同时检查 js/ 内的 ES 模块循环依赖，以及 window.Mystica* 全局引用是否都有对应导出。
// 拆模块之后最容易出错的就是这类「名字对不上 / 循环依赖 / 全局漏挂」，构建和单测都不会报，只有浏览器点了才炸。
// 用法：node tools/lint-imports.mjs
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { fromRoot, ROOT, walkFiles } from './lib/common.mjs';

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

const files = walkFiles(fromRoot('js'), { ext: '.js' }).map(normalize).sort();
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

/* 收集 index.html 引入的经典脚本，以及 lazy-lib.js 按需加载的经典脚本，确保被引用的 Mystica* 全局都有明确加载源 */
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
const lazyLibPath = normalize(join(ROOT, 'js/app/lazy-lib.js'));
if (cleanSrcOf.has(lazyLibPath)) {
  for (const m of cleanSrcOf.get(lazyLibPath).matchAll(/\bloadClassicScript\(\s*['"]([^'"]+)['"]/g)) {
    htmlScripts.add(normalize(join(ROOT, m[1])));
  }
}

const problems = [];
const deps = new Map(files.map(f => [f, new Set()]));
let checkedImports = 0, checkedFiles = 0, checkedGlobals = 0, dagEdges = 0;

/* 严格模块分层约束（DAG 边界）：
   - js/core/：纯逻辑核心，禁止依赖 js/ui/、js/app/、js/game.js
   - js/ui/：通用 UI 组件，禁止依赖 js/app/（含 views）或 js/game.js
   - js/app/views/：视图层，禁止跨视图互相依赖，禁止反向依赖入口/编排器（boot/router/wire/game）
   - js/app/（非编排器）：共享应用层，禁止反向依赖 js/app/views/ 或 js/game.js */
const ORCHESTRATORS = new Set(['js/app/boot.js', 'js/app/router.js', 'js/app/wire.js', 'js/app/dev-hooks.js']);

function classifyLayer(relPath) {
  if (relPath.startsWith('js/core/')) return 'core';
  if (relPath.startsWith('js/ui/')) return 'ui';
  if (relPath.startsWith('js/app/views/')) return 'view';
  if (ORCHESTRATORS.has(relPath)) return 'orchestrator';
  if (relPath.startsWith('js/app/')) return 'app';
  if (relPath === 'js/game.js') return 'entry';
  return 'other';
}

function checkLayerBoundary(fromFile, toFile, kind) {
  const fromRel = rel(fromFile);
  const toRel = rel(toFile);
  const fromLayer = classifyLayer(fromRel);
  const toLayer = classifyLayer(toRel);

  if (fromLayer === 'core' && (toLayer === 'ui' || toLayer === 'app' || toLayer === 'view' || toLayer === 'orchestrator' || toLayer === 'entry')) {
    problems.push(`分层违规(${kind})：${fromRel} (core) 禁止导入 ${toRel} (${toLayer})`);
  } else if (fromLayer === 'ui' && (toLayer === 'app' || toLayer === 'view' || toLayer === 'orchestrator' || toLayer === 'entry')) {
    problems.push(`分层违规(${kind})：${fromRel} (ui) 禁止导入 ${toRel} (${toLayer})`);
  } else if (fromLayer === 'view' && (toLayer === 'view' || toLayer === 'orchestrator' || toLayer === 'entry')) {
    problems.push(`分层违规(${kind})：${fromRel} (view) 禁止导入 ${toRel} (${toLayer})`);
  } else if (fromLayer === 'app' && (toLayer === 'view' || toLayer === 'entry')) {
    problems.push(`分层违规(${kind})：${fromRel} (app) 禁止导入 ${toRel} (${toLayer})`);
  }
}

function isRelativeSpec(spec) {
  return spec.startsWith('./') || spec.startsWith('../');
}

for (const f of files) {
  const src = cleanSrcOf.get(f);
  checkedFiles++;

  /* 静态 import：必须为相对路径 + 文件存在 + 名字有导出 + 分层检查 + 记录依赖边 */
  for (const m of src.matchAll(/\bimport\s+(?:([^'"\n;]+?)\s+from\s+)?['"]([^'"]+)['"]/g)) {
    const clause = (m[1] || '').trim();
    const spec = m[2];
    if (!isRelativeSpec(spec)) {
      problems.push(`${rel(f)}: 禁止使用非相对/外部裸说明符 import "${spec}"`);
      continue;
    }
    const target = normalize(join(dirname(f), spec));
    if (!existsSync(target)) { problems.push(`${rel(f)}: 找不到 ${spec}`); continue; }
    if (!deps.get(f).has(target)) { deps.get(f).add(target); dagEdges++; }
    checkLayerBoundary(f, target, 'import');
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

  /* 静态 re-export：export { ... } from './...' / export * from './...' */
  for (const m of src.matchAll(/\bexport\s+(?:\*|\{([^}]*)\})\s+from\s+['"]([^'"]+)['"]/g)) {
    const spec = m[2];
    if (!isRelativeSpec(spec)) {
      problems.push(`${rel(f)}: 禁止使用非相对/外部裸说明符 re-export "${spec}"`);
      continue;
    }
    const target = normalize(join(dirname(f), spec));
    if (!existsSync(target)) { problems.push(`${rel(f)}: re-export 找不到 ${spec}`); continue; }
    if (!deps.get(f).has(target)) { deps.get(f).add(target); dagEdges++; }
    checkLayerBoundary(f, target, 're-export');
    if (m[1]) {
      const set = exportsOf.get(target);
      for (const part of m[1].split(',')) {
        const n = part.trim().split(/\s+as\s+/)[0].trim();
        if (!n) continue;
        checkedImports++;
        if (set && !set.has(n)) problems.push(`${rel(f)}: re-export ${spec} 没有导出 ${n}`);
      }
    }
  }

  /* 动态 import：必须为相对路径 + 路径要存在 + 纳入分层与循环依赖检测 */
  for (const m of src.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    const spec = m[1];
    if (!isRelativeSpec(spec)) {
      problems.push(`${rel(f)}: 禁止使用非相对/外部裸说明符动态 import("${spec}")`);
      continue;
    }
    const target = normalize(join(dirname(f), spec));
    if (!existsSync(target)) { problems.push(`${rel(f)}: 动态 import 找不到 ${spec}`); continue; }
    if (!deps.get(f).has(target)) { deps.get(f).add(target); dagEdges++; }
    checkLayerBoundary(f, target, 'dynamic import');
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

console.log(`检查 ${checkedFiles} 个文件、${checkedImports} 个具名导入、${dagEdges} 条 DAG 依赖边、${seenCycles.size} 个循环依赖、${checkedGlobals} 处全局引用（定义 ${definedGlobals.size} 个 Mystica*）`);
if (problems.length) {
  for (const p of problems) console.log('✖ ' + p);
  console.log(`\n${problems.length} 处接线问题`);
  process.exit(1);
}
console.log('接线完整');
