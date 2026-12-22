// 抓卡面用图：目前只覆盖塔罗（Rider–Waite 1910 全 78 张，公有领域）。
// 输出 img/cards/<card-id>.png 与 img/cards/manifest.json；webp 由 tools/art-to-webp.py 转换。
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
const CONCURRENCY = 8;

const cards = JSON.parse(readFileSync(join(ROOT, 'data/cards.json'), 'utf8')).cards;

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

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJSON(url, tries = 5) {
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

async function download(url, dest, tries = 5) {
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await fetch(url, { headers: UA });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      writeFileSync(dest, buf);
      return buf.length;
    } catch (e) {
      if (i === tries) throw e;
      await sleep(500 * i);
    }
  }
}

async function one(c) {
  const title = commonsTitle(c);
  if (!title) return null;
  const url = `${API}?action=query&format=json&titles=${encodeURIComponent(title)}&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=${WIDTH}`;
  const j = await getJSON(url);
  const page = Object.values(j.query.pages)[0];
  const ii = page && page.imageinfo && page.imageinfo[0];
  if (!ii) throw new Error('无图 ' + title);
  const dest = join(OUT, c.id + '.png');
  const size = existsSync(dest) ? 0 : await download(ii.thumburl, dest);
  const md = ii.extmetadata || {};
  const strip = s =>
    String(s || '')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  return [
    c.id,
    {
      file: `img/cards/${c.id}.webp`,
      title: title.replace(/^File:/, ''),
      license: strip(md.LicenseShortName && md.LicenseShortName.value),
      artist: strip(md.Artist && md.Artist.value),
      page: ii.descriptionurl,
      bytes: size,
    },
  ];
}

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true });

const targets = cards.filter(c => commonsTitle(c));
console.log(`待抓 ${targets.length} 张`);
const manifestPath = join(OUT, 'manifest.json');
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};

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

writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log(`完成 ${Object.keys(manifest).length} 张，失败 ${failed.length}`);
for (const f of failed.slice(0, 10)) console.log('  ✗ ' + f);
