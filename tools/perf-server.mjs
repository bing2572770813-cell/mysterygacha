// 性能测量用的最小服务器：静态托管 dist/，并接收页面 POST 的测量结果。
// 用法：node tools/perf-server.mjs [port]
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const PORT = Number(process.argv[2] || 8900);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
};

http.createServer(async (req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/perf')) {
    let body = '';
    for await (const chunk of req) body += chunk;
    console.log('PERF', body);
    res.writeHead(204).end();
    return;
  }
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  const file = join(ROOT, url === '/' ? 'index.html' : url);
  try {
    const buf = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(buf);
  } catch {
    res.writeHead(404).end('not found');
  }
}).listen(PORT, '127.0.0.1', () => console.log('perf server on', PORT));
