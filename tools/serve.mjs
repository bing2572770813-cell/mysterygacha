// 本地静态服务器：把线上那几件事做对——gzip、正确的 MIME、入口不缓存。
// python -m http.server 不压缩，本地量的体积和时间会比线上差一大截。
// 用法：node tools/serve.mjs [--port 8899] [--dir dist]
import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { join, extname, normalize, dirname, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const PORT = Number(arg('--port', 8899));
const DIR = normalize(join(ROOT, arg('--dir', 'dist')));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};
/* 线上会压缩的类型；图片与字体本身就压过 */
const COMPRESS = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt']);

const send = (res, code, body) => { res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' }); res.end(body); };

createServer((req, res) => {
  let url;
  try { url = decodeURIComponent((req.url || '/').split('?')[0]); } catch { return send(res, 400, 'bad request'); }
  let file = normalize(join(DIR, url === '/' ? 'index.html' : url));
  if (file !== DIR && !file.startsWith(DIR + sep)) return send(res, 403, 'forbidden');
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) return send(res, 404, 'not found');

  const ext = extname(file).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const cache = ext === '.html' ? 'no-cache' : 'public, max-age=0, must-revalidate';
  const wantGzip = COMPRESS.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '');

  if (!wantGzip) {
    res.writeHead(200, { 'content-type': type, 'cache-control': cache, 'content-length': statSync(file).size });
    return createReadStream(file).pipe(res);
  }
  const body = gzipSync(readFileSync(file), { level: 6 });
  res.writeHead(200, {
    'content-type': type, 'cache-control': cache,
    'content-encoding': 'gzip', 'content-length': body.length, vary: 'Accept-Encoding',
  });
  res.end(body);
}).listen(PORT, '127.0.0.1', () => {
  console.log(`静态服务 http://127.0.0.1:${PORT}（gzip 开启，目录 ${DIR}）`);
});
