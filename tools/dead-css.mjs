// 找样式表里已经没人用的选择器，发现未引用选择器即返回非零退出码。
// 只从「规则头」抽类名/ID（先剥注释，跳过 @ 规则与 url(...)），再去 HTML 与 JS 里找引用；
// 动态拼出来的类名（r-${rarity}、tier-${x}）按前缀放过。
// 用法：node tools/dead-css.mjs
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fromRoot, ROOT, walkFiles } from './lib/common.mjs';

const CSS_FILES = ['css/style.css', 'css/page.css']
  .map(p => fromRoot(p))
  .filter(p => existsSync(p));

const css = CSS_FILES
  .map(f => readFileSync(f, 'utf8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

const sources = [
  ...walkFiles(fromRoot('js'), { ext: '.js' }),
  ...readdirSync(ROOT).filter(n => n.endsWith('.html')).map(n => join(ROOT, n)),
].map(f => readFileSync(f, 'utf8')).join('\n');

/* 动态拼接的前缀：这些前缀的类名不该被判死 */
const DYNAMIC = ['r-', 'tier-', 'is-', 'glyph', 'card', 'chip', 'pack', 'set', 'recipe',
  'quest', 'trophy', 'volume', 'shop', 'rarity', 'mat', 'milestone', 'view-', 'dock', 'flip'];

/* 已知历史遗留（在 css/style.css:391 保留，待后续 CSS 清理轨道移除） */
const KNOWN_LEGACY = new Set(['arrow']);

const names = new Map();
for (const rule of css.matchAll(/([^{}]+)\{/g)) {
  const head = rule[1].trim();
  if (!head || head.startsWith('@')) continue;              // @media / @font-face / @keyframes 的头
  for (const m of head.matchAll(/\.([a-zA-Z][\w-]*)/g)) if (!names.has(m[1])) names.set(m[1], 'class');
  for (const m of head.matchAll(/#([a-zA-Z][\w-]*)/g)) if (!names.has(m[1])) names.set(m[1], 'id');
}

const dead = [];
for (const [name, kind] of names) {
  if (/^[0-9a-f]{3,8}$/i.test(name)) continue;              // 十六进制色值
  if (DYNAMIC.some(p => name.startsWith(p))) continue;
  if (KNOWN_LEGACY.has(name)) continue;
  if (new RegExp(`(?<![\\w-])${name.replace(/[-]/g, '\\-')}(?![\\w-])`).test(sources)) continue;
  dead.push({ name, kind });
}

console.log(`样式表里 ${names.size} 个选择器名，疑似没人用 ${dead.length} 个（扫描 ${CSS_FILES.length} 个 CSS 文件）`);
for (const d of dead) console.log(`  ✖ ${d.kind === 'id' ? '#' : '.'}${d.name}`);
if (dead.length > 0) {
  process.exit(1);
}
