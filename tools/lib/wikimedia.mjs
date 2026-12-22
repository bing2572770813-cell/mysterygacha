/* Wikimedia Commons HTTP 抓取公共模块：统一 IPv4 优先、接口地址与可配置重试策略。 */
import dns from 'node:dns';
import { writeFileSync } from 'node:fs';

dns.setDefaultResultOrder('ipv4first');

export const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
export const DEFAULT_USER_AGENT = 'symbol-gacha/0.9 (static symbol card game)';
export const sleep = ms => new Promise(r => setTimeout(r, ms));

async function requestWithRetry(url, {
  userAgent = DEFAULT_USER_AGENT,
  tries = 5,
  retryMode = 'linear',
  delayMs = 400,
  parse,
}) {
  const headers = { 'user-agent': userAgent };
  if (retryMode === 'backoff429') {
    let wait = delayMs;
    for (let i = 1; i <= tries; i++) {
      const r = await fetch(url, { headers });
      if (r.status === 429) { await sleep(wait); wait *= 2; continue; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await parse(r);
    }
    throw new Error('HTTP 429');
  }
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await fetch(url, { headers });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await parse(r);
    } catch (e) {
      if (i === tries) throw e;
      await sleep(delayMs * i);
    }
  }
}

export function fetchCommonsJson(url, opts = {}) {
  const { retryMode = 'linear' } = opts;
  const delayMs = opts.delayMs ?? (retryMode === 'backoff429' ? 5000 : 400);
  return requestWithRetry(url, { ...opts, delayMs, parse: r => r.json() });
}

export function downloadCommonsFile(url, dest, opts = {}) {
  const { retryMode = 'linear' } = opts;
  const delayMs = opts.delayMs ?? (retryMode === 'backoff429' ? 5000 : 500);
  return requestWithRetry(url, {
    ...opts,
    delayMs,
    parse: async r => {
      const buf = Buffer.from(await r.arrayBuffer());
      writeFileSync(dest, buf);
      return buf.length;
    },
  });
}
