// 抓卡面用图：目前只覆盖塔罗（Rider–Waite 1910 全 78 张，公有领域）。
// 输出 img/cards/<card-id>.png 与 img/cards/manifest.json；webp 由 tools/art-to-webp.py 转换。
import { mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fromRoot, readJSON, writeJSON } from './lib/common.mjs';
import { downloadFile, fetchImageInfo, stripHtml } from './lib/wikimedia.mjs';

const OUT = fromRoot('img/cards');
const WIDTH = 480;
const CONCURRENCY = 8;

const cards = readJSON(fromRoot('data/cards.json')).cards;

const SUIT = { wands: 'Wands', cups: 'Cups', swords: 'Swords', pentacles: 'Pentacles' };
const RANK = { 1: 'Ace', 11: 'Page', 12: 'Knight', 13: 'Queen', 14: 'King' };

/* 卡 → Commons 文件名。塔罗两套命名都是可推导的，不做模糊匹配。 */
function commonsTitle(c) {
  const major = /^tarot-(\d\d)$/.exec(c.id);
  if (major) return `File:RWS Tarot 1910 - ${major[1]} ${c.name_orig}.png`;
  const minor = /^tarot-([a-z]+)-(\d\d)$/.exec(c.id);
  if (minor) {
    const suit = SUIT[minor[1]];
    const n = Number(minor[2]);
    if (!suit) return null;
    const paren = RANK[n] ? ` (${RANK[n]})` : '';
    return `File:RWS Tarot 1910 - ${suit} ${minor[2]}${paren}.png`;
  }
  return null;
}

async function one(c) {
  const title = commonsTitle(c);
  if (!title) return null;
  const ii = await fetchImageInfo(title, { width: WIDTH, tries: 5 });
  if (!ii) throw new Error('无图 ' + title);
  const dest = join(OUT, c.id + '.png');
  const size = existsSync(dest) ? 0 : await downloadFile(ii.thumburl, dest, { tries: 5 });
  const md = ii.extmetadata || {};
  return [
    c.id,
    {
      file: `img/cards/${c.id}.webp`,
      title: title.replace(/^File:/, ''),
      license: stripHtml(md.LicenseShortName && md.LicenseShortName.value),
      artist: stripHtml(md.Artist && md.Artist.value),
      page: ii.descriptionurl,
      bytes: size,
    },
  ];
}

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true });

const targets = cards.filter(c => commonsTitle(c));
console.log(`待抓 ${targets.length} 张`);
const manifestPath = join(OUT, 'manifest.json');
const manifest = readJSON(manifestPath, {});

let done = 0,
  failed = [];
const queue = targets.slice();
async function worker() {
  while (queue.length) {
    const c = queue.shift();
    try {
      const res = await one(c);
      if (res) manifest[res[0]] = res[1];
      done++;
      if (done % 10 === 0 || done < 4) console.log(`  ${done}/${targets.length}`);
    } catch (e) {
      failed.push(`${c.id}: ${e.message}`);
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

writeJSON(manifestPath, manifest, 2);
console.log(`完成 ${Object.keys(manifest).length} 张，失败 ${failed.length}`);
for (const f of failed.slice(0, 10)) console.log('  ✗ ' + f);
