/* 各套自检共用的本地服务与浏览器探测。

   以前 smoke / 界面 / 离线 / 交互边界四套各自 spawn `python -m http.server`：
   机器上没有 python 就直接红（提示还写成「检查 --python 路径」），而且测的是
   HTTP/1.0、不压缩的形态——与线上（gzip + HTTP/2）不是一回事。现在统一走
   `tools/serve.mjs`，和 npm run dev / 性能预算量的是同一份东西。

   探测不到浏览器时必须算「跳过」（退出码 2），不能算「通过」：
   verify 会把它显示成 ◌ 并单独计数。CI 里设 MYSTICA_REQUIRE_BROWSER=1，
   让跳过直接变成失败，避免绿勾其实零覆盖。
   MYSTICA_NO_BROWSER=1 用来本地反向验证这条跳过语义。 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = dirname(fileURLToPath(import.meta.url)) + '/../..';

/* 跳过：退出码 2 是「环境缺失」，1 才是「检查失败」 */
export function skip(what, why) {
  const msg = `跳过 ${what}：${why}`;
  if (process.env.MYSTICA_REQUIRE_BROWSER) {
    console.error(`${msg}（MYSTICA_REQUIRE_BROWSER=1，跳过视为失败）`);
    process.exit(1);
  }
  console.log(msg);
  process.exit(2);
}

export function findChrome() {
  const candidates = [
    process.env.MYSTICA_CHROME,
    join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'),
    join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1243/chrome-win64/chrome.exe'),
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean);
  return candidates.find(p => existsSync(p)) || null;
}

/* 明确要浏览器：返回可执行文件路径；缺了什么就按跳过处理 */
export function needBrowser(what) {
  if (process.env.MYSTICA_NO_BROWSER) skip(what, '按 MYSTICA_NO_BROWSER 当作没有浏览器');
  const exe = findChrome();
  if (!exe) skip(what, '没找到浏览器（用 MYSTICA_CHROME 指一个 chrome）');
  return exe;
}

export async function loadChromium(what) {
  try {
    return await import('playwright-core');
  } catch {
    skip(what, '缺 playwright-core（npm i --no-save playwright-core@1.49.0）');
  }
}

function httpOnce(url) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(url, { timeout: 2000 }, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.end();
  });
}

/* 起一份 serve.mjs：dir 相对项目根（'dist' 或 '.'），端口各自不同以免相撞 */
export async function startServer({ dir = 'dist', port, logRequests = false } = {}) {
  const args = [join(ROOT, 'tools/serve.mjs'), '--port', String(port), '--dir', dir];
  if (logRequests) args.push('--log-requests');
  const proc = spawn(process.execPath, args, {
    cwd: ROOT, stdio: logRequests ? ['ignore', 'pipe', 'ignore'] : 'ignore',
  });
  const requests = [];
  if (logRequests && proc.stdout) {
    let buf = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', chunk => {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line.startsWith('REQ ')) requests.push(line.slice(4));
      }
    });
  }
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    try {
      if (await httpOnce(base + '/index.html') === 200) {
        requests.length = 0;
        return { base, stop: () => proc.kill(), requests, clearRequests: () => { requests.length = 0; } };
      }
    } catch {}
    await new Promise(r => setTimeout(r, 150));
  }
  proc.kill();
  throw new Error(`静态服务没起来（端口 ${port}，目录 ${dir}）——单独跑 node tools/serve.mjs --port ${port} --dir ${dir} 看报错`);
}
