// 找样式表里已经没人用的选择器。
// 只从「规则头」抽类名/ID（跳过 url(...) 之类），再去 HTML 与 JS 里找引用；
// 动态拼出来的类名（r-${rarity}、tier-${x}）按前缀放过，所以结果是候选而非结论。
// 用法：node tools/dead-css.mjs
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';

function walk(dir, ext, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, ext, out);
    else if (ext.some(e => n.endsWith(e))) out.push(p);
  }
  return out;
}

const css = readFileSync(join(ROOT, 'css/style.css'), 'utf8');
const sources = [
  ...walk(join(ROOT, 'js'), ['.js']),
  ...readdirSync(ROOT)
    .filter(n => n.endsWith('.html'))
    .map(n => join(ROOT, n)),
]
  .map(f => readFileSync(f, 'utf8'))
  .join('\n');

/* 动态拼接的前缀：这些前缀的类名不该被判死 */
const DYNAMIC = [
  'r-',
  'tier-',
  'is-',
  'glyph',
  'card',
  'chip',
  'pack',
  'set',
  'recipe',
  'quest',
  'trophy',
  'volume',
  'shop',
  'rarity',
  'mat',
  'milestone',
  'view-',
  'dock',
  'flip',
];

const names = new Map();
for (const rule of css.matchAll(/([^{}]+)\{/g)) {
  const head = rule[1].trim();
  if (head.startsWith('@')) continue; // @media / @font-face 的头
  for (const m of head.matchAll(/\.([a-zA-Z][\w-]*)/g))
    if (!names.has(m[1])) names.set(m[1], 'class');
  for (const m of head.matchAll(/#([a-zA-Z][\w-]*)/g)) if (!names.has(m[1])) names.set(m[1], 'id');
}

const dead = [];
for (const [name, kind] of names) {
  if (/^[0-9a-f]{3,8}$/i.test(name)) continue; // 十六进制色值
  if (DYNAMIC.some(p => name.startsWith(p))) continue;
  if (new RegExp(name.replace(/[-]/g, '\\-')).test(sources)) continue;
  dead.push({ name, kind });
}

console.log(`样式表里 ${names.size} 个选择器名，疑似没人用 ${dead.length} 个`);
for (const d of dead) console.log(`  ${d.kind === 'id' ? '#' : '.'}${d.name}`);
