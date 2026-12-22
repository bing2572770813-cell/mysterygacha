// 抓所罗门七十二柱封印：Commons 的 "Category:Sigils of demons" 里有 "NN-Name seal.png" 系列。
// 按柱号对应，文件名必须含该柱名，否则不用。输出 png 到 img/cards/ 并合并 manifest.json。
import { mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fromRoot, readJSON, writeJSON } from './lib/common.mjs';
import {
  COMMONS_API,
  downloadFile,
  fetchImageInfo,
  fetchJSON,
  stripHtml,
} from './lib/wikimedia.mjs';

const OUT = fromRoot('img/cards');
const WIDTH = 480;
const ACCEPT = /public domain|cc0/i;

const cards = readJSON(fromRoot('data/cards.json')).cards.filter(c => c.set === 'set-goetia');

const catUrl = `${COMMONS_API}?action=query&format=json&list=categorymembers&cmtype=file&cmlimit=500&cmtitle=${encodeURIComponent('Category:Sigils of demons')}`;
const listing = await fetchJSON(catUrl, { tries: 6 });
const files = listing.query.categorymembers.map(m => m.title.replace(/^File:/, ''));

/* NN-Name seal.png / NN-Name seal01.png：先按柱号归组，优先无编号后缀的那张 */
const byRank = new Map();
for (const f of files) {
  const m = /^(\d{2,3})-(.+?) seal(\d+)?\.(png|jpg|jpeg)$/i.exec(f);
  if (!m) continue;
  const rank = Number(m[1]);
  const name = m[2];
  const suffix = m[3] ? Number(m[3]) : 0;
  const cur = byRank.get(rank);
  if (!cur || suffix < cur.suffix) byRank.set(rank, { file: f, name, suffix });
}

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true });
const manifestPath = join(OUT, 'manifest.json');
const manifest = readJSON(manifestPath, {});

const stats = { ok: 0, have: 0, missing: [], license: [], mismatch: [] };

for (const c of cards) {
  const rank = Number(c.number);
  const hit = byRank.get(rank);
  const dest = join(OUT, c.id + '.png');
  if (!hit) {
    stats.missing.push(`${rank} ${c.name_orig}`);
    continue;
  }
  const norm = s => s.toLowerCase().replace(/[^a-z]/g, '');
  if (norm(hit.name) !== norm(c.name_orig)) {
    stats.mismatch.push(`${rank} ${hit.name} vs ${c.name_orig}`);
    continue;
  }
  if (existsSync(dest) && manifest[c.id]) {
    stats.have++;
    continue;
  }

  let ii;
  try {
    ii = await fetchImageInfo(hit.file, { width: WIDTH, tries: 6 });
  } catch {
    stats.missing.push(`${rank} ${c.name_orig} api`);
    continue;
  }
  if (!ii) {
    stats.missing.push(`${rank} ${c.name_orig} noimage`);
    continue;
  }
  const md = ii.extmetadata || {};
  const license = stripHtml(md.LicenseShortName && md.LicenseShortName.value);
  if (!ACCEPT.test(license)) {
    stats.license.push(`${rank} ${c.name_orig} — ${license}`);
    continue;
  }

  try {
    if (!existsSync(dest)) await downloadFile(ii.thumburl, dest, { tries: 6 });
  } catch {
    stats.missing.push(`${rank} ${c.name_orig} dl`);
    continue;
  }

  manifest[c.id] = {
    file: `img/cards/${c.id}.webp`,
    title: hit.file,
    license,
    artist: stripHtml(md.Artist && md.Artist.value),
    page: ii.descriptionurl,
  };
  stats.ok++;
}

writeJSON(manifestPath, manifest, 2);
console.log(`下载 ${stats.ok}，已有 ${stats.have}，清单共 ${Object.keys(manifest).length}`);
if (stats.missing.length) console.log('缺：' + stats.missing.slice(0, 12).join(' / '));
if (stats.mismatch.length) console.log('名字不符：' + stats.mismatch.slice(0, 8).join(' / '));
if (stats.license.length) console.log('许可不符：' + stats.license.slice(0, 8).join(' / '));
