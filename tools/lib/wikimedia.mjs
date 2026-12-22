// Wikimedia Commons 抓取公共客户端：IPv4 优先、重试与 429 退避、imageinfo 查询与下载。
import dns from 'node:dns';
import { writeFileSync } from 'node:fs';

dns.setDefaultResultOrder('ipv4first');

export const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
export const DEFAULT_UA = { 'user-agent': 'symbol-gacha/0.9 (static symbol card game)' };

export const sleep = ms => new Promise(r => setTimeout(r, ms));

export const stripHtml = s =>
  String(s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

async function fetchWithRetry(
  url,
  { tries = 5, backoffMs = 400, handle429 = false, ua = DEFAULT_UA } = {},
) {
  let wait429 = 5000;
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await fetch(url, { headers: ua });
      if (handle429 && r.status === 429) {
        if (i === tries) throw new Error('HTTP 429');
        await sleep(wait429);
        wait429 *= 2;
        continue;
      }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r;
    } catch (e) {
      if (i === tries) throw e;
      await sleep(backoffMs * i);
    }
  }
  throw new Error('request failed');
}

export async function fetchJSON(url, opts = {}) {
  const r = await fetchWithRetry(url, { backoffMs: 400, ...opts });
  return await r.json();
}

export async function downloadFile(url, dest, opts = {}) {
  const r = await fetchWithRetry(url, { backoffMs: 500, ...opts });
  const buf = Buffer.from(await r.arrayBuffer());
  writeFileSync(dest, buf);
  return buf.length;
}

export async function fetchImageInfo(
  title,
  { width = 480, props = 'url|extmetadata', ...opts } = {},
) {
  const fullTitle = title.startsWith('File:') ? title : `File:${title}`;
  const url = `${COMMONS_API}?action=query&format=json&titles=${encodeURIComponent(fullTitle)}&prop=imageinfo&iiprop=${props}&iiurlwidth=${width}`;
  const j = await fetchJSON(url, opts);
  const page = Object.values((j && j.query && j.query.pages) || {})[0];
  return (page && page.imageinfo && page.imageinfo[0]) || null;
}
