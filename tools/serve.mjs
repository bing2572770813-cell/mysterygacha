// 本地静态服务器：把线上那几件事做对——HTTP/2（可选）、gzip、正确的 MIME、入口不缓存。
// python -m http.server 不压缩，本地量的体积和时间会比线上差一大截。
// 用法：node tools/serve.mjs [--port 8899] [--dir dist] [--http2]
//   --http2 需要 _tmp/tls/{cert,key}.pem（自签证书，浏览器上下文要忽略证书错误）。
import { createServer as createHttp1 } from 'node:http';
import { createSecureServer } from 'node:http2';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { join, extname, normalize, dirname, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';
const arg = (n, d) => {
  const i = process.argv.indexOf(n);
  return i > 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg('--port', 8899));
const DIR = normalize(join(ROOT, arg('--dir', 'dist')));
const HTTP2 = process.argv.includes('--http2');
const CERT = join(ROOT, '_tmp/tls/cert.pem');
const KEY = join(ROOT, '_tmp/tls/key.pem');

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

const send = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(body);
};

/* 同一个处理函数同时服务 HTTP/1.1 与 HTTP/2：
   HTTP/2 那边响应头要写成对象，用 res.respond 与否的差异在 respond 里抹平 */
function handle(req, res, h2) {
  const headers = req.headers;
  const accept = headers['accept-encoding'] || '';
  const write = (code, hdrs, body) => {
    if (h2) res.respond({ ':status': code, ...hdrs }, body);
    else {
      res.writeHead(code, hdrs);
      res.end(body);
    }
  };

  let url;
  try {
    url = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch {
    return write(400, { 'content-type': 'text/plain' }, 'bad request');
  }
  let file = normalize(join(DIR, url === '/' ? 'index.html' : url));
  if (file !== DIR && !file.startsWith(DIR + sep))
    return write(403, { 'content-type': 'text/plain' }, 'forbidden');
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) return write(404, { 'content-type': 'text/plain' }, 'not found');

  const ext = extname(file).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const cache = ext === '.html' ? 'no-cache' : 'public, max-age=0, must-revalidate';
  const wantGzip = COMPRESS.has(ext) && /\bgzip\b/.test(accept);

  if (!wantGzip) {
    const size = statSync(file).size;
    if (h2) {
      res.respond({
        ':status': 200,
        'content-type': type,
        'cache-control': cache,
        'content-length': size,
      });
      createReadStream(file).pipe(res);
    } else {
      res.writeHead(200, { 'content-type': type, 'cache-control': cache, 'content-length': size });
      createReadStream(file).pipe(res);
    }
    return;
  }

  const body = gzipSync(readFileSync(file), { level: 6 });
  write(
    200,
    {
      'content-type': type,
      'cache-control': cache,
      'content-encoding': 'gzip',
      'content-length': body.length,
      vary: 'Accept-Encoding',
    },
    body,
  );
}

if (HTTP2) {
  if (!existsSync(CERT) || !existsSync(KEY)) {
    console.error('缺少 _tmp/tls/cert.pem 或 key.pem；先用 openssl 生成，或去掉 --http2');
    process.exit(1);
  }
  createSecureServer(
    { cert: readFileSync(CERT), key: readFileSync(KEY), allowHTTP1: true },
    (req, res) => {
      handle(req, res, !res.writeHead); // h2 的 res 没有 writeHead
    },
  ).listen(PORT, '127.0.0.1', () => {
    console.log(`静态服务 https://127.0.0.1:${PORT}（HTTP/2 + gzip，目录 ${DIR}）`);
  });
} else {
  createHttp1((req, res) => handle(req, res, false)).listen(PORT, '127.0.0.1', () => {
    console.log(`静态服务 http://127.0.0.1:${PORT}（gzip 开启，目录 ${DIR}）`);
  });
}
