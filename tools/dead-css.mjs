// 找样式表里已经没人用的选择器与 :root 自定义属性，发现未引用项即返回非零退出码。
// 只从「规则头」抽类名/ID（先剥注释，跳过 @ 规则与 url(...)），再去去注释后的 HTML 与可达 JS 模块里找引用；
// 动态拼出来的类名（r-${rarity}、tier-${x}）按前缀放过。
// 用法：node tools/dead-css.mjs [--root <dir>]
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, normalize, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { arg, ROOT } from './lib/common.mjs';

export const DEFAULT_CSS_FILES = ['css/tokens.css', 'css/style.css', 'css/page.css'];

/* 动态拼接的前缀：仅保留真实由模板字符串拼接的稀有度/演出前缀 */
export const DYNAMIC = ['r-', 'tier-'];

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function stripCssComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '');
}

export function stripHtmlComments(src) {
  return src.replace(/<!--[\s\S]*?-->/g, '');
}

/* 清掉注释、保留字符串字面量，与 tools/lint-imports.mjs 保持一致 */
export function stripJsComments(src) {
  return src.replace(
    /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    m => (m.startsWith('/*') || m.startsWith('//') ? '' : m)
  );
}

function resolveLocalPath(root, fromFile, rawSpec) {
  const cleanSpec = rawSpec.split(/[?#]/)[0].trim();
  if (!cleanSpec || /^(?:https?:|\/\/|data:|blob:)/i.test(cleanSpec)) return null;
  if (cleanSpec.startsWith('/')) return normalize(join(root, cleanSpec.slice(1)));
  return normalize(join(dirname(fromFile), cleanSpec));
}

function resolveModuleEdge(root, fromFile, rawSpec) {
  const cleanSpec = rawSpec.split(/[?#]/)[0].trim();
  if (!cleanSpec) return null;
  if (cleanSpec.startsWith('./') || cleanSpec.startsWith('../')) {
    return normalize(join(dirname(fromFile), cleanSpec));
  }
  if (cleanSpec.startsWith('/')) {
    return normalize(join(root, cleanSpec.slice(1)));
  }
  return null;
}

/* 从 HTML <script src="..."> 入口出发，沿静态 import / export ... from / 动态 import(...) 边收集可达 JS 模块 */
export function collectReachableJs(root, htmlEntries) {
  const queue = [];
  const visited = new Set();
  const enqueue = target => {
    if (!target || visited.has(target) || !existsSync(target)) return;
    visited.add(target);
    queue.push(target);
  };

  for (const { file, cleanText } of htmlEntries) {
    for (const m of cleanText.matchAll(/<script\b[^>]*\bsrc=['"]([^'"]+)['"]/gi)) {
      enqueue(resolveLocalPath(root, file, m[1]));
    }
  }

  const reachable = [];
  const edgePatterns = [
    /\bimport\s+(?:[^'";]+?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bexport\s+(?:\*(?:\s+as\s+[A-Za-z_$][\w$]*)?|\{[^}]*\})\s+from\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];

  while (queue.length > 0) {
    const file = queue.shift();
    const cleanText = stripJsComments(readFileSync(file, 'utf8'));
    reachable.push({ file, cleanText });
    for (const re of edgePatterns) {
      for (const m of cleanText.matchAll(re)) {
        enqueue(resolveModuleEdge(root, file, m[1]));
      }
    }
    for (const m of cleanText.matchAll(/\bloadClassicScript\s*\(\s*['"]([^'"]+)['"]/g)) {
      enqueue(resolveLocalPath(root, join(root, 'index.html'), m[1]));
    }
  }

  return reachable;
}

/* 提取样式表所有 :root 块内声明的 --* 自定义属性名 */
export function extractRootCustomProps(cleanCss) {
  const props = new Set();
  for (const block of cleanCss.matchAll(/(?:^|[,}\s{]):root(?=\s*[,{])[^{]*\{([^}]*)\}/g)) {
    for (const m of block[1].matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)) {
      props.add(m[1]);
    }
  }
  return [...props];
}

export function auditDeadCss({ root = ROOT, cssRelPaths = DEFAULT_CSS_FILES } = {}) {
  const expandedCssPaths = [...cssRelPaths];
  if (cssRelPaths === DEFAULT_CSS_FILES) {
    const lazyCssDir = join(root, 'css/lazy');
    if (existsSync(lazyCssDir)) {
      for (const n of readdirSync(lazyCssDir).filter(f => f.endsWith('.css')).sort()) {
        expandedCssPaths.push(`css/lazy/${n}`);
      }
    }
  }
  const cssFiles = expandedCssPaths
    .map(p => normalize(join(root, p)))
    .filter(p => existsSync(p));

  const cssEntries = cssFiles.map(file => ({
    file,
    relPath: relative(root, file).replace(/\\/g, '/'),
    cleanCss: stripCssComments(readFileSync(file, 'utf8')),
  }));

  const htmlFiles = existsSync(root)
    ? readdirSync(root)
        .filter(n => n.endsWith('.html'))
        .sort()
        .map(n => normalize(join(root, n)))
    : [];

  const htmlEntries = htmlFiles.map(file => ({
    file,
    cleanText: stripHtmlComments(readFileSync(file, 'utf8')),
  }));

  const reachableJsEntries = collectReachableJs(root, htmlEntries);
  const sources = [
    ...htmlEntries.map(e => e.cleanText),
    ...reachableJsEntries.map(e => e.cleanText),
  ].join('\n');

  const combinedCss = cssEntries.map(e => e.cleanCss).join('\n');
  const names = new Map();
  for (const rule of combinedCss.matchAll(/([^{}]+)\{/g)) {
    const head = rule[1].trim();
    if (!head || head.startsWith('@')) continue;              // @media / @font-face / @keyframes 的头
    for (const m of head.matchAll(/\.([a-zA-Z][\w-]*)/g)) if (!names.has(m[1])) names.set(m[1], 'class');
    for (const m of head.matchAll(/#([a-zA-Z][\w-]*)/g)) if (!names.has(m[1])) names.set(m[1], 'id');
  }

  const deadSelectors = [];
  for (const [name, kind] of names) {
    if (/^[0-9a-f]{3,8}$/i.test(name)) continue;              // 十六进制色值
    if (DYNAMIC.some(p => name.startsWith(p))) continue;
    if (new RegExp(`(?<![\\w-])${escapeRegex(name)}(?![\\w-])`).test(sources)) continue;
    deadSelectors.push({ name, kind });
  }

  let customPropCount = 0;
  const deadCustomProps = [];
  for (const entry of cssEntries) {
    const props = extractRootCustomProps(entry.cleanCss);
    customPropCount += props.length;
    const isSharedTokens = entry.relPath === 'css/tokens.css';
    const varCorpus = `${isSharedTokens ? combinedCss : entry.cleanCss}\n${sources}`;
    for (const prop of props) {
      const refRe = new RegExp(`var\\(\\s*${escapeRegex(prop)}(?=\\s*[,)])`);
      if (!refRe.test(varCorpus)) {
        deadCustomProps.push({ file: entry.relPath, name: prop });
      }
    }
  }

  return {
    cssFiles,
    htmlFiles,
    reachableJs: reachableJsEntries.map(e => relative(root, e.file).replace(/\\/g, '/')),
    selectorCount: names.size,
    deadSelectors,
    customPropCount,
    deadCustomProps,
  };
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const root = resolve(arg('--root', ROOT));
  const res = auditDeadCss({ root });
  console.log(
    `样式表里 ${res.selectorCount} 个选择器名，疑似没人用 ${res.deadSelectors.length} 个；:root 自定义属性 ${res.customPropCount} 个，未使用 ${res.deadCustomProps.length} 个（扫描 ${res.cssFiles.length} 个 CSS 文件、${res.reachableJs.length} 个可达 JS 文件）`
  );
  for (const d of res.deadSelectors) console.log(`  ✖ ${d.kind === 'id' ? '#' : '.'}${d.name}`);
  for (const v of res.deadCustomProps) console.log(`  ✖ ${v.file}: ${v.name}`);
  if (res.deadSelectors.length > 0 || res.deadCustomProps.length > 0) {
    process.exit(1);
  }
}
