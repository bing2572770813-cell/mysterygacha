// 确定性清单合并器：以现有 img/cards/manifest.json 为基线，按文件名排序合并 tools/manifests/*.json 片段。
// 任意两份片段定义了相同卡 ID 时直接报错退出；同时清洗全量条目的 artist/title 中的原始 HTML 标签。
// 用法：node tools/merge-manifests.mjs
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fromRoot, readJSON } from './lib/common.mjs';

const MANIFEST_PATH = fromRoot('img/cards/manifest.json');
const FRAGMENTS_DIR = fromRoot('tools/manifests');

export function stripHtml(str) {
  if (typeof str !== 'string') return str;
  return str
    .replace(/<span[^>]*display\s*:\s*none[^>]*>[\s\S]*?<\/span>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanEntry(entry) {
  const out = { ...entry };
  if (out.artist !== undefined) out.artist = stripHtml(out.artist);
  if (out.title !== undefined) out.title = stripHtml(out.title);
  return out;
}

const base = existsSync(MANIFEST_PATH) ? readJSON(MANIFEST_PATH) : {};
const merged = {};
let htmlCleaned = 0;

for (const [id, entry] of Object.entries(base)) {
  if (!entry || typeof entry !== 'object') continue;
  const cleaned = cleanEntry(entry);
  if (cleaned.artist !== entry.artist || cleaned.title !== entry.title) htmlCleaned++;
  merged[id] = cleaned;
}

const fragmentFiles = existsSync(FRAGMENTS_DIR)
  ? readdirSync(FRAGMENTS_DIR).filter(n => n.endsWith('.json')).sort()
  : [];

const ownerById = new Map();
const collisions = [];
let fragmentEntries = 0;

for (const file of fragmentFiles) {
  const fullPath = join(FRAGMENTS_DIR, file);
  const frag = readJSON(fullPath);
  if (!frag || typeof frag !== 'object' || Array.isArray(frag)) {
    console.error(`✖ 清单片段格式无效（应为 JSON 对象）：tools/manifests/${file}`);
    process.exit(1);
  }
  for (const id of Object.keys(frag).sort()) {
    if (ownerById.has(id)) {
      collisions.push(`${id}（同时出现在 ${ownerById.get(id)} 与 ${file}）`);
      continue;
    }
    ownerById.set(id, file);
    const entry = frag[id];
    if (!entry || typeof entry !== 'object') {
      console.error(`✖ 清单片段条目无效：${file} -> ${id}`);
      process.exit(1);
    }
    const cleaned = cleanEntry(entry);
    if (cleaned.artist !== entry.artist || cleaned.title !== entry.title) htmlCleaned++;
    merged[id] = cleaned;
    fragmentEntries++;
  }
}

if (collisions.length) {
  console.error(`✖ 发现 ${collisions.length} 处公会清单片段 ID 冲突：`);
  for (const c of collisions.slice(0, 30)) console.error('  - ' + c);
  process.exit(1);
}

const sorted = {};
for (const id of Object.keys(merged).sort()) {
  sorted[id] = merged[id];
}

writeFileSync(MANIFEST_PATH, JSON.stringify(sorted, null, 2) + '\n', 'utf8');
console.log(
  `✔ 清单合并完成：${Object.keys(sorted).length} 条（合并 ${fragmentFiles.length} 份片段 / ${fragmentEntries} 条覆盖，清洗 HTML 标签 ${htmlCleaned} 处）`
);
