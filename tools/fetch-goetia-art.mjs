// 抓所罗门七十二柱封印：Commons 的 "Category:Sigils of demons" 里有 "NN-Name seal.png" 系列。
// 按柱号对应，文件名必须含该柱名，否则不用。输出 png 到 img/cards/ 并合并 manifest.json。
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import dns from 'node:dns';

dns.setDefaultResultOrder('ipv4first');
const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';
const OUT = join(ROOT, 'img/cards');
const API = 'https://commons.wikimedia.org/w/api.php';
const UA = { 'user-agent': 'symbol-gacha/0.9 (static symbol card game)' };
const WIDTH = 480;
const ACCEPT = /public domain|cc0/i;

const cards = JSON.parse(readFileSync(join(ROOT, 'data/cards.json'), 'utf8')).cards.filter(
  c => c.set === 'set-goetia',
);

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJSON(url, tries = 6) {
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await fetch(url, { headers: UA });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) {
      if (i === tries) throw e;
      await sleep(400 * i);
    }
  }
}
async function download(url, dest, tries = 6) {
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await fetch(url, { headers: UA });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
      return true;
    } catch (e) {
      if (i === tries) throw e;
      await sleep(500 * i);
    }
  }
}

const catUrl = `${API}?action=query&format=json&list=categorymembers&cmtype=file&cmlimit=500&cmtitle=${encodeURIComponent('Category:Sigils of demons')}`;
const listing = await getJSON(catUrl);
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
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};

const strip = s =>
  String(s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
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

  const url = `${API}?action=query&format=json&titles=${encodeURIComponent('File:' + hit.file)}&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=${WIDTH}`;
  let j;
  try {
    j = await getJSON(url);
  } catch {
    stats.missing.push(`${rank} ${c.name_orig} api`);
    continue;
  }
  const page = Object.values(j.query.pages)[0];
  const ii = page && page.imageinfo && page.imageinfo[0];
  if (!ii) {
    stats.missing.push(`${rank} ${c.name_orig} noimage`);
    continue;
  }
  const md = ii.extmetadata || {};
  const license = strip(md.LicenseShortName && md.LicenseShortName.value);
  if (!ACCEPT.test(license)) {
    stats.license.push(`${rank} ${c.name_orig} — ${license}`);
    continue;
  }

  try {
    if (!existsSync(dest)) await download(ii.thumburl, dest);
  } catch {
    stats.missing.push(`${rank} ${c.name_orig} dl`);
    continue;
  }

  manifest[c.id] = {
    file: `img/cards/${c.id}.webp`,
    title: hit.file,
    license,
    artist: strip(md.Artist && md.Artist.value),
    page: ii.descriptionurl,
  };
  stats.ok++;
}

writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log(`下载 ${stats.ok}，已有 ${stats.have}，清单共 ${Object.keys(manifest).length}`);
if (stats.missing.length) console.log('缺：' + stats.missing.slice(0, 12).join(' / '));
if (stats.mismatch.length) console.log('名字不符：' + stats.mismatch.slice(0, 8).join(' / '));
if (stats.license.length) console.log('许可不符：' + stats.license.slice(0, 8).join(' / '));
