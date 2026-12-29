/* 按需加载非首屏经典脚本（卡面/符印/翻牌/时间轴/概率报告）与懒加载视图样式表。
   单测环境若全局对象已挂载或无真实浏览器 DOM，则同步命中/立即完成，零额外开销。 */

const scriptPending = new Map();
const cssPending = new Map();

export function loadClassicScript(src, globalName) {
  if (typeof window !== 'undefined' && globalName && window[globalName]) {
    return Promise.resolve(window[globalName]);
  }
  if (scriptPending.has(src)) return scriptPending.get(src);
  const isRealBrowser = typeof window !== 'undefined' && typeof window.HTMLScriptElement === 'function';
  if (!isRealBrowser || typeof document === 'undefined' || !document.head || typeof document.createElement !== 'function') {
    return Promise.resolve(typeof window !== 'undefined' && globalName ? window[globalName] : undefined);
  }
  const p = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve(typeof window !== 'undefined' && globalName ? window[globalName] : true);
    s.onerror = () => {
      scriptPending.delete(src);
      reject(new Error('Failed to load ' + src));
    };
    document.head.appendChild(s);
  });
  scriptPending.set(src, p);
  return p;
}

export function ensureFace() {
  if (typeof window !== 'undefined' && window.MysticaFace && window.MysticaGlyphs) {
    return Promise.resolve(window.MysticaFace);
  }
  return Promise.all([
    loadClassicScript('js/ui/glyphs.js', 'MysticaGlyphs'),
    loadClassicScript('js/ui/face.js', 'MysticaFace'),
  ]).then(() => (typeof window !== 'undefined' ? window.MysticaFace : undefined));
}

export function ensureRevealLib() {
  if (typeof window !== 'undefined' && window.MysticaFace && window.MysticaGlyphs && window.MysticaCardBack && window.MysticaTimeline) {
    return Promise.resolve();
  }
  return Promise.all([
    loadClassicScript('js/ui/glyphs.js', 'MysticaGlyphs'),
    loadClassicScript('js/ui/face.js', 'MysticaFace'),
    loadClassicScript('js/ui/cardback.js', 'MysticaCardBack'),
    loadClassicScript('js/ui/timeline.js', 'MysticaTimeline'),
  ]).then(() => undefined);
}

export function ensureOddsReport() {
  return loadClassicScript('js/core/odds-report.js', 'MysticaOddsReport');
}

export function loadStylesheet(href) {
  if (typeof document === 'undefined' || !document.head || typeof document.createElement !== 'function') {
    return Promise.resolve();
  }
  if (cssPending.has(href)) return cssPending.get(href);
  if (typeof document.querySelector === 'function' && document.querySelector(`link[rel="stylesheet"][href="${href}"]`)) {
    const ok = Promise.resolve();
    cssPending.set(href, ok);
    return ok;
  }
  const isRealBrowser = typeof window !== 'undefined' && typeof window.HTMLLinkElement === 'function';
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  if (!isRealBrowser) {
    document.head.appendChild(link);
    const ok = Promise.resolve();
    cssPending.set(href, ok);
    return ok;
  }
  const p = new Promise(resolve => {
    link.onload = () => resolve();
    link.onerror = () => {
      cssPending.delete(href);
      resolve();
    };
    document.head.appendChild(link);
  });
  cssPending.set(href, p);
  return p;
}
