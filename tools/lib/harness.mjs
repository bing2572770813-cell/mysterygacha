/* 各套自检共用的本地服务、浏览器探测、视口预设、错误监控与无障碍检查。

   统一走 `tools/serve.mjs`（与 npm run dev / 性能预算 / 线上安全头一致）。
   探测不到浏览器时必须算「跳过」（退出码 2），不能算「通过」：
   verify 会把它显示成 ◌ 并单独计数。CI 里设 MYSTICA_REQUIRE_BROWSER=1，
   让跳过直接变成失败，避免绿勾其实零覆盖。
   MYSTICA_NO_BROWSER=1 用来本地反向验证这条跳过语义。 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { ROOT, isTruthyEnv } from './common.mjs';

export { ROOT };

export const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  mobile: { width: 390, height: 844 },
};

export const STATIC_PAGES = ['/about.html', '/privacy.html', '/sources.html', '/404.html'];

/* 跳过：退出码 2 是「环境缺失」，1 才是「检查失败」 */
export function skip(what, why) {
  const msg = `跳过 ${what}：${why}`;
  if (isTruthyEnv('MYSTICA_REQUIRE_BROWSER')) {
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
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) || null;
}

/* 明确要浏览器：返回可执行文件路径；缺了什么就按跳过处理 */
export function needBrowser(what) {
  if (isTruthyEnv('MYSTICA_NO_BROWSER')) skip(what, '按 MYSTICA_NO_BROWSER 当作没有浏览器');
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
    const req = httpRequest(url, { timeout: 2000 }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.end();
  });
}

/* 在严格 CSP（script-src 'self'，无 'unsafe-eval'）下，Playwright 的 page.waitForFunction
   在 rAF 轮询时会调用页面内 eval() 而触发 EvalError；改用 Node 侧循环调用 page.evaluate
   （走 CDP Runtime.callFunctionOn，不触发页面 eval），保持真实 CSP 强制生效。 */
export async function waitFor(page, fn, { timeout = 20000, interval = 25, label = '' } = {}) {
  const deadline = Date.now() + timeout;
  let lastErr = null;
  while (true) {
    try {
      const val = await page.evaluate(fn);
      if (val) return val;
      lastErr = null;
    } catch (e) {
      if (!/Execution context was destroyed|Cannot find context/i.test(String(e?.message || e))) throw e;
      lastErr = e;
    }
    if (Date.now() >= deadline) {
      const suffix = label ? ` (${label})` : '';
      const extra = lastErr ? `: ${lastErr.message}` : '';
      throw new Error(`waitFor timed out after ${timeout}ms${suffix}${extra}`);
    }
    await page.waitForTimeout(interval);
  }
}

export async function waitForAppReady(page, { timeout = 20000 } = {}) {
  return waitFor(page, () => Boolean(window.__mystica && document.getElementById('poolCount')?.textContent === '800'), {
    timeout,
    interval: 25,
    label: 'app ready',
  });
}

/* 起一份 serve.mjs：dir 相对项目根（'dist' 或 '.'），端口各自不同以免相撞。
   捕获 stderr 便于启动失败时给出明确诊断，并在进程退出时自动清理子进程。 */
export async function startServer({ dir = 'dist', port } = {}) {
  const stderrChunks = [];
  const proc = spawn(process.execPath, [join(ROOT, 'tools/serve.mjs'), '--port', String(port), '--dir', dir], {
    cwd: ROOT,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  proc.stderr?.on('data', (chunk) => {
    if (stderrChunks.length < 20) stderrChunks.push(String(chunk));
  });

  let exited = false;
  let exitCode = null;
  proc.once('exit', (code) => {
    exited = true;
    exitCode = code;
  });

  const stop = () => {
    process.off('exit', stop);
    if (!exited && !proc.killed) {
      try {
        proc.kill('SIGTERM');
      } catch {}
    }
  };
  process.once('exit', stop);

  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    if (exited) break;
    try {
      if ((await httpOnce(base + '/index.html')) === 200) {
        return { base, stop };
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }

  stop();
  const errTail = stderrChunks.join('').trim();
  const why = exited ? `进程提前退出（code=${exitCode}）` : '健康检查超时';
  throw new Error(`静态服务没起来（端口 ${port}，目录 ${dir}，${why}）${errTail ? '\n' + errTail : ''}`);
}

/* 统一挂载页面级错误监控：pageerror、console.error、失败请求、HTTP>=400 与 CSP 违规。 */
export async function attachMonitors(page, { ignoreFailedUrl = null, ignoreHttpStatus = null } = {}) {
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];
  const httpErrors = [];

  page.on('pageerror', (e) => pageErrors.push(`pageerror: ${e.message || e}`));
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`console: ${m.text()}`);
  });
  page.on('requestfailed', (req) => {
    const url = req.url();
    const errText = req.failure()?.errorText || 'failed';
    if (ignoreFailedUrl?.(url, errText)) return;
    failedRequests.push(`reqfail: ${url} (${errText})`);
  });
  page.on('response', (res) => {
    const status = res.status();
    if (status < 400) return;
    const url = res.url();
    if (ignoreHttpStatus?.(url, status)) return;
    httpErrors.push(`http ${status}: ${url}`);
  });

  await page.addInitScript(() => {
    window.__cspViolations = window.__cspViolations || [];
    document.addEventListener('securitypolicyviolation', (e) => {
      window.__cspViolations.push(`${location.pathname}:${e.violatedDirective}:${e.blockedURI || 'inline'}`);
    });
  });

  const getCspViolations = async () => {
    try {
      return await page.evaluate(() => window.__cspViolations || []);
    } catch {
      return [];
    }
  };

  return {
    async getIssues() {
      const cspViolations = (await getCspViolations()).map((v) => `csp: ${v}`);
      return {
        pageErrors: [...pageErrors],
        consoleErrors: [...consoleErrors],
        failedRequests: [...failedRequests],
        httpErrors: [...httpErrors],
        cspViolations,
        all: [...pageErrors, ...consoleErrors, ...failedRequests, ...httpErrors, ...cspViolations],
      };
    },
    async reset() {
      pageErrors.length = 0;
      consoleErrors.length = 0;
      failedRequests.length = 0;
      httpErrors.length = 0;
      try {
        await page.evaluate(() => {
          window.__cspViolations = [];
        });
      } catch {}
    },
  };
}

/* 确定性关闭单抽结果层（处理演出未结束时先跳过再关闭，并在时间轴 onEnd 后确认保持隐藏） */
export async function dismissResultOverlay(page, { timeout = 8000 } = {}) {
  const deadline = Date.now() + timeout;
  let hiddenSince = 0;
  while (Date.now() < deadline) {
    const state = await page.evaluate(() => ({
      resultHidden: document.getElementById('resultOverlay')?.hidden ?? true,
      cutinHidden: document.getElementById('cutin')?.hidden ?? true,
      skipHidden: document.getElementById('skipCeremony')?.hidden ?? true,
    }));
    if (state.resultHidden && state.cutinHidden && state.skipHidden) {
      if (!hiddenSince) hiddenSince = Date.now();
      // pull.js 非大奖时间轴在 360ms 触发 onEnd 并再次设 ov.hidden = false；确认连续隐藏 >= 450ms 即彻底收尾
      if (Date.now() - hiddenSince >= 450) return;
      await page.waitForTimeout(60);
      continue;
    }
    hiddenSince = 0;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(80);
  }
  throw new Error('dismissResultOverlay timed out');
}

/* 确定性关闭十连结果层 */
export async function dismissTenOverlay(page, { timeout = 8000 } = {}) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const hidden = await page.evaluate(() => document.getElementById('tenOverlay')?.hidden ?? true);
    if (hidden) return;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(80);
  }
  throw new Error('dismissTenOverlay timed out');
}

/* 无障碍与布局基础审计：lang、title、地标、跳转链接、标题层级、横向溢出、可见图片完整性。 */
export async function auditA11y(
  page,
  { expectSkipLink = true, expectNav = true, checkImages = true, checkOverflow = true } = {}
) {
  return page.evaluate(
    ({ expectSkipLink, expectNav, checkImages, checkOverflow }) => {
      const issues = [];
      const lang = document.documentElement.getAttribute('lang') || '';
      if (lang !== 'zh-CN') issues.push(`lang=${lang || '缺失'}`);
      if (!document.title || !document.title.trim()) issues.push('缺少 title');

      const header = document.querySelector('header');
      const nav = document.querySelector('nav');
      const main = document.querySelector('main');
      const footer = document.querySelector('footer');
      if (!header) issues.push('缺少 <header>');
      if (expectNav && !nav) issues.push('缺少 <nav>');
      if (!main) issues.push('缺少 <main>');
      if (!footer) issues.push('缺少 <footer>');

      if (expectSkipLink) {
        const skip = document.querySelector('a.skip-link[href="#main"]');
        if (!skip) issues.push('缺少跳到主内容链接');
        if (!document.getElementById('main')) issues.push('缺少 #main 目标');
      }

      // 标题层级：仅检查可见标题（排除 hidden 视图中的标题）
      const isVisible = (el) => {
        if (!el) return false;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 || rect.height > 0 || el.classList.contains('sr-only');
      };
      const headings = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].filter(isVisible);
      const levels = headings.map((h) => Number(h.tagName.slice(1)));
      if (!levels.includes(1)) issues.push('缺少可见 <h1>');
      for (let i = 1; i < levels.length; i++) {
        if (levels[i] > levels[i - 1] + 1) {
          issues.push(`标题跳级 h${levels[i - 1]} -> h${levels[i]}`);
        }
      }

      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      if (checkOverflow && overflow > 1) issues.push(`横向溢出 ${overflow}px`);

      let brokenImgs = 0;
      let totalImgs = 0;
      if (checkImages) {
        for (const img of document.querySelectorAll('img')) {
          if (!isVisible(img)) continue;
          totalImgs++;
          if (!img.complete || img.naturalWidth === 0) brokenImgs++;
        }
        if (brokenImgs > 0) issues.push(`${brokenImgs} 张可见图片未加载`);
      }

      return {
        ok: issues.length === 0,
        issues,
        metrics: {
          lang,
          headings: levels.length,
          overflow,
          totalImgs,
          brokenImgs,
        },
      };
    },
    { expectSkipLink, expectNav, checkImages, checkOverflow }
  );
}

/* 检查当前焦点元素是否具有可见焦点指示（outline 或 box-shadow） */
export async function checkFocusVisible(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) {
      return { ok: false, tag: el?.tagName || 'NONE', id: '', outline: 'none', boxShadow: 'none' };
    }
    const st = getComputedStyle(el);
    const hasOutline = st.outlineStyle !== 'none' && Number.parseFloat(st.outlineWidth || '0') > 0;
    const hasShadow = st.boxShadow && st.boxShadow !== 'none';
    return {
      ok: hasOutline || hasShadow,
      tag: el.tagName,
      id: el.id || el.className || '',
      outline: `${st.outlineWidth} ${st.outlineStyle}`,
      boxShadow: hasShadow ? 'set' : 'none',
    };
  });
}
