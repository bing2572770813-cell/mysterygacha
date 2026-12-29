// 程序化拟音引擎、快捷键守卫与 WCAG 2.2 AA 实时播报单元测试
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { AUDIO_STORAGE_KEY, createSoundEngine } from '../js/ui/sound.js';

globalThis.MysticaMotion = createRequire(import.meta.url)('../js/ui/motion.js');
import {
  isTypingTarget,
  resolveShortcut,
  formatDrawAnnouncement,
  formatBinderAnnouncement,
  formatAudioAnnouncement,
  shortcutsDialogHtml,
} from '../js/app/shortcuts.js';

function makeMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
    dump: () => Object.fromEntries(map),
  };
}

function makeFakeAudioContext() {
  const stats = { created: 0, resumed: 0, oscs: 0, noises: 0, filters: 0 };
  const makeParam = (val = 0) => ({
    value: val,
    setValueAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    exponentialRampToValueAtTime(v) { this.value = v; },
    cancelScheduledValues() {},
  });
  class FakeAudioContext {
    constructor() {
      stats.created++;
      this.state = 'suspended';
      this.currentTime = 0;
      this.sampleRate = 44100;
      this.destination = { kind: 'dest' };
    }
    resume() {
      stats.resumed++;
      this.state = 'running';
      return Promise.resolve();
    }
    createGain() {
      return { gain: makeParam(1), connect() {} };
    }
    createOscillator() {
      stats.oscs++;
      return {
        type: 'sine',
        frequency: makeParam(440),
        detune: makeParam(0),
        connect() {},
        start() {},
        stop() {},
      };
    }
    createBiquadFilter() {
      stats.filters++;
      return { type: 'lowpass', frequency: makeParam(1000), Q: makeParam(1), connect() {} };
    }
    createBuffer(_ch, len, rate) {
      const data = new Float32Array(len);
      return { sampleRate: rate, getChannelData: () => data };
    }
    createBufferSource() {
      stats.noises++;
      return { buffer: null, connect() {}, start() {} };
    }
  }
  return { FakeAudioContext, stats };
}

test('sound: 默认静音、不创建 AudioContext，取消静音后懒解锁并持久化', () => {
  const storage = makeMemoryStorage();
  const { FakeAudioContext, stats } = makeFakeAudioContext();
  const eng = createSoundEngine({ storage, AudioContext: FakeAudioContext, matchMedia: () => ({ matches: false }), document: null });

  assert.equal(eng.isMuted(), true);
  assert.equal(eng.packTear(), false);
  assert.equal(stats.created, 0, '静音时不初始化 AudioContext');

  eng.setMuted(false);
  assert.equal(eng.isMuted(), false);
  assert.equal(storage.getItem(AUDIO_STORAGE_KEY), '0');
  assert.equal(stats.created, 1);
  assert.equal(stats.resumed, 1);
  assert.equal(eng.getState().externalAssets, 0);

  // 新建实例从 localStorage 恢复未静音偏好
  const eng2 = createSoundEngine({ storage, AudioContext: FakeAudioContext, matchMedia: () => ({ matches: false }), document: null });
  assert.equal(eng2.isMuted(), false);

  eng2.toggleMuted();
  assert.equal(eng2.isMuted(), true);
  assert.equal(storage.getItem(AUDIO_STORAGE_KEY), '1');
});

test('sound: prefers-reduced-motion: reduce 下默认保持静音，显式开启后才发声', () => {
  const storage = makeMemoryStorage();
  const { FakeAudioContext, stats } = makeFakeAudioContext();
  const reduced = createSoundEngine({
    storage,
    defaultMuted: false,
    AudioContext: FakeAudioContext,
    matchMedia: q => ({ matches: q.includes('prefers-reduced-motion') }),
    document: null,
  });

  assert.equal(reduced.isReducedMotion(), true);
  assert.equal(reduced.isMuted(), true, '未显式取消静音时在弱化动效下自动静音');
  assert.equal(reduced.cardFlip(), false);
  assert.equal(stats.created, 0);

  reduced.setMuted(false);
  assert.equal(reduced.isMuted(), false, '用户显式开启后允许发声');
  assert.equal(reduced.cardFlip(), true);
  assert.ok(stats.noises >= 1 && stats.oscs >= 1);
});

test('sound: 无头环境缺失或抛出 AudioContext / localStorage 错误时绝不抛错', () => {
  const brokenStorage = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceededError'); },
  };
  const throwingCtor = function () { throw new Error('NotAllowedError'); };

  const eng1 = createSoundEngine({ storage: brokenStorage, AudioContext: null, document: null });
  assert.equal(eng1.setMuted(false), false);
  assert.equal(eng1.packTear(), false);
  assert.equal(eng1.reveal('UR'), false);

  const eng2 = createSoundEngine({ storage: brokenStorage, AudioContext: throwingCtor, document: null });
  assert.equal(eng2.setMuted(false), false);
  assert.equal(eng2.packTear(), false);
  assert.equal(eng2.chime('trophy'), false);
});

test('sound: 拆包、翻牌与 N/R/SR/SSR/UR 分档拟音按稀有度递进合成', () => {
  const storage = makeMemoryStorage({ [AUDIO_STORAGE_KEY]: '0' });
  const { FakeAudioContext, stats } = makeFakeAudioContext();
  const eng = createSoundEngine({ storage, AudioContext: FakeAudioContext, matchMedia: () => ({ matches: false }), document: null });

  assert.equal(eng.packTear(), true);
  assert.ok(stats.noises >= 2, '拆包合成滤波噪声脉冲');

  const flipBefore = stats.noises;
  assert.equal(eng.cardFlip(), true);
  assert.ok(stats.noises > flipBefore, '翻牌合成纸声瞬态');

  const oscCounts = {};
  for (const tier of ['N', 'R', 'SR', 'SSR', 'UR']) {
    const before = stats.oscs;
    assert.equal(eng.reveal(tier), true);
    oscCounts[tier] = stats.oscs - before;
  }
  assert.ok(oscCounts.N < oscCounts.R, 'R 泛音多于 N');
  assert.ok(oscCounts.R < oscCounts.SR, 'SR 泛音多于 R');
  assert.ok(oscCounts.SR < oscCounts.SSR, 'SSR 和弦多于 SR');
  assert.ok(oscCounts.SSR < oscCounts.UR, 'UR 古寺铜磬泛音最丰富');

  for (const kind of ['coin', 'buy', 'trophy', 'complete', 'unmute', 'click']) {
    assert.equal(eng.chime(kind), true);
  }
});

test('shortcuts: isTypingTarget 正确拦截表单输入元素', () => {
  assert.equal(isTypingTarget({ tagName: 'INPUT' }), true);
  assert.equal(isTypingTarget({ tagName: 'textarea' }), true);
  assert.equal(isTypingTarget({ tagName: 'SELECT' }), true);
  assert.equal(isTypingTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isTypingTarget({ tagName: 'SPAN', closest: sel => sel.includes('input') }), true);
  assert.equal(isTypingTarget({ tagName: 'BUTTON' }), false);
  assert.equal(isTypingTarget(null), false);
});

test('shortcuts: resolveShortcut 精准处理 1/0/?/Esc/←/→/Space 与守卫边界', () => {
  const btn = { tagName: 'BUTTON' };
  const body = { tagName: 'BODY' };
  const input = { tagName: 'INPUT' };

  assert.equal(resolveShortcut({ key: '1', target: body }, { view: 'home' }), 'draw-one');
  assert.equal(resolveShortcut({ key: '0', target: body }, { view: 'home' }), 'draw-ten');
  assert.equal(resolveShortcut({ key: 'h', target: body }, { view: 'home' }), 'open-history');
  assert.equal(resolveShortcut({ key: 'h', target: body }, { view: 'binder' }), null);
  assert.equal(resolveShortcut({ key: 'h', target: body }, { view: 'home', activeModal: 'dialog' }), null);
  assert.equal(resolveShortcut({ key: 'h', target: input }, { view: 'home' }), null);
  assert.equal(resolveShortcut({ key: 'h', ctrlKey: true, target: body }, { view: 'home' }), null);
  assert.equal(resolveShortcut({ key: 'd', target: body }, { view: 'home' }), 'open-details');
  assert.equal(resolveShortcut({ key: 'D', target: body }, { view: 'home' }), 'open-details');
  assert.equal(resolveShortcut({ key: 'd', target: body }, { view: 'market' }), null);
  assert.equal(resolveShortcut({ key: 'd', target: body }, { view: 'home', activeModal: 'dialog' }), null);
  assert.equal(resolveShortcut({ key: 'd', target: input }, { view: 'home' }), null);
  assert.equal(resolveShortcut({ key: 'd', ctrlKey: true, target: body }, { view: 'home' }), null);
  assert.equal(resolveShortcut({ key: '1', target: body }, { view: 'binder' }), null);
  assert.equal(resolveShortcut({ key: '0', target: body }, { view: 'home', activeModal: 'dialog' }), null);
  assert.equal(resolveShortcut({ key: '1', target: input }, { view: 'home' }), null);
  assert.equal(resolveShortcut({ key: '1', ctrlKey: true, target: body }, { view: 'home' }), null);

  assert.equal(resolveShortcut({ key: '?', shiftKey: true, target: body }, { view: 'binder' }), 'open-shortcuts');
  assert.equal(resolveShortcut({ key: '?', shiftKey: true, target: input }, { view: 'binder' }), null);
  assert.equal(resolveShortcut({ key: '?', shiftKey: true, target: body }, { view: 'home', activeModal: 'dialog', shortcutsOpen: true }), 'close-shortcuts');
  assert.equal(resolveShortcut({ key: '?', shiftKey: true, target: body }, { view: 'home', activeModal: 'dialog', shortcutsOpen: false }), null);

  assert.equal(resolveShortcut({ key: 'Escape', target: body }, { tooltipOpen: true, activeModal: 'dialog', filterPanelOpen: true }), 'close-tooltip');
  assert.equal(resolveShortcut({ key: 'Escape', target: body }, { revealing: true, activeModal: 'result' }), 'skip-ceremony');
  assert.equal(resolveShortcut({ key: 'Escape', target: body }, { activeModal: 'dialog' }), 'close-modal');
  assert.equal(resolveShortcut({ key: 'Escape', target: body }, { filterPanelOpen: true }), 'close-filter');

  assert.equal(resolveShortcut({ key: 'ArrowLeft', target: body }, { activeModal: 'ten' }), 'modal-prev');
  assert.equal(resolveShortcut({ key: 'ArrowRight', target: body }, { activeModal: 'result' }), 'modal-next');
  assert.equal(resolveShortcut({ key: 'ArrowRight', target: body }, { activeModal: null }), null);

  assert.equal(resolveShortcut({ key: ' ', code: 'Space', target: body }, { view: 'home', interactive: false }), 'draw-space');
  assert.equal(resolveShortcut({ key: ' ', code: 'Space', target: btn }, { view: 'home', interactive: true }), null);

  // WCAG 2.2 SC 2.1.4：关闭单键快捷键后，1 / 0 / ? 返回 null，非字符键 Esc / ← / → / Space 保持有效
  assert.equal(resolveShortcut({ key: '1', target: body }, { view: 'home', charShortcuts: false }), null);
  assert.equal(resolveShortcut({ key: '0', target: body }, { view: 'home', charShortcuts: false }), null);
  assert.equal(resolveShortcut({ key: '?', shiftKey: true, target: body }, { view: 'home', charShortcuts: false }), null);
  assert.equal(resolveShortcut({ key: '?', shiftKey: true, target: body }, { view: 'binder', charShortcuts: false }), null);
  assert.equal(resolveShortcut({ key: '?', code: 'Slash', shiftKey: true, target: body }, { view: 'home', activeModal: 'dialog', shortcutsOpen: true, charShortcuts: false }), null);
  assert.equal(resolveShortcut({ key: 'Escape', target: body }, { revealing: true, activeModal: 'result', charShortcuts: false }), 'skip-ceremony');
  assert.equal(resolveShortcut({ key: 'Escape', target: body }, { activeModal: 'dialog', charShortcuts: false }), 'close-modal');
  assert.equal(resolveShortcut({ key: 'Escape', target: body }, { filterPanelOpen: true, charShortcuts: false }), 'close-filter');
  assert.equal(resolveShortcut({ key: 'ArrowLeft', target: body }, { activeModal: 'ten', charShortcuts: false }), 'modal-prev');
  assert.equal(resolveShortcut({ key: 'ArrowRight', target: body }, { activeModal: 'result', charShortcuts: false }), 'modal-next');
  assert.equal(resolveShortcut({ key: ' ', code: 'Space', target: body }, { view: 'home', interactive: false, charShortcuts: false }), 'draw-space');
  assert.equal(resolveShortcut({ key: ' ', code: 'Space', target: btn }, { view: 'home', interactive: true, charShortcuts: false }), null);
});

test('a11y: 实时播报格式化与快捷键弹窗结构完整', () => {
  const fakePool = {
    card: id => ({
      a: { id: 'a', name_cn: '乾卦', rarity: 'R' },
      b: { id: 'b', name_cn: '贤者之石', rarity: 'UR' },
    }[id]),
  };
  const singleNew = formatDrawAnnouncement([{ id: 'a', isNew: true, dust: 10 }], fakePool);
  assert.match(singleNew, /抽取完成.*R.*乾卦.*新收录/);

  const singleDup = formatDrawAnnouncement([{ id: 'a', isNew: false, dust: 2 }], fakePool);
  assert.match(singleDup, /重复，拆解 2 星辰/);

  const tenMsg = formatDrawAnnouncement([
    { id: 'a', isNew: false, dust: 2 },
    { id: 'b', isNew: true, dust: 10 },
  ], fakePool);
  assert.match(tenMsg, /抽取完成：获得 2 张卡牌，最高稀有度 UR — 贤者之石/);

  assert.equal(formatBinderAnnouncement(0, 800), '图鉴筛选结果：未找到匹配的符号卡');
  assert.match(formatBinderAnnouncement(42, 800), /共 42 张符号卡/);

  assert.equal(formatAudioAnnouncement(true), '音效已静音');
  assert.equal(formatAudioAnnouncement(false), '音效已开启');

  const html = shortcutsDialogHtml();
  for (const key of ['1', '0', 'D', 'H', '←', '→', '?', 'Esc']) {
    assert.ok(html.includes(`<kbd class="kbd">${key}</kbd>`), `包含按键 ${key}`);
  }
  assert.match(html, /id="shortcutsToggle"[^>]*aria-pressed="true"[^>]*>开</);
  assert.match(html, /id="shortcutsStatusNote"[^>]*hidden/);

  const offHtml = shortcutsDialogHtml({ charShortcuts: false });
  assert.match(offHtml, /id="shortcutsToggle"[^>]*aria-pressed="false"[^>]*>关</);
  assert.doesNotMatch(offHtml, /id="shortcutsStatusNote"[^>]*hidden/);
});

test('a11y: updateDialog 保留弹窗内焦点、处理边界禁用与关联链接回退，且关闭时还回原触发者', async () => {
  const { openDialog, updateDialog } = await import('../js/app/dom.js');
  const prevDoc = globalThis.document;

  const makeNode = (id = '', attrs = {}) => {
    const attrMap = new Map(Object.entries(attrs));
    const listeners = new Map();
    const node = {
      id,
      textContent: '',
      innerHTML: '',
      disabled: false,
      hidden: false,
      open: false,
      isConnected: true,
      setAttribute(k, v) { attrMap.set(k, String(v)); },
      getAttribute(k) { return attrMap.has(k) ? attrMap.get(k) : null; },
      addEventListener(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      focus() { globalThis.document.activeElement = node; },
      showModal() { node.open = true; },
      close() {
        if (!node.open) return;
        node.open = false;
        for (const fn of listeners.get('close') || []) fn({ type: 'close' });
      },
    };
    return node;
  };

  const nodes = new Map();
  const body = makeNode('dialogBody');
  const title = makeNode('dialogTitle');
  const closeBtn = makeNode('dialogClose');
  const dlg = makeNode('dialog');
  const main = makeNode('main');
  const trigger = makeNode('openCardTrigger');
  let bodyChildren = new Map();

  body.contains = el => [...bodyChildren.values()].includes(el);
  dlg.contains = el => el === dlg || el === closeBtn || el === body || body.contains(el);
  dlg.querySelector = sel => {
    if (sel === '#dialogClose') return closeBtn;
    if (bodyChildren.has(sel)) return bodyChildren.get(sel);
    return null;
  };

  for (const n of [body, title, closeBtn, dlg, main, trigger]) nodes.set(n.id, n);

  globalThis.document = {
    body: makeNode('body'),
    activeElement: trigger,
    getElementById: id => {
      if (nodes.has(id)) return nodes.get(id);
      if (bodyChildren.has(`#${id}`)) return bodyChildren.get(`#${id}`);
      return null;
    },
    querySelector: sel => dlg.querySelector(sel) || (sel === '#openCardTrigger' ? trigger : null),
  };

  const setBodyControls = list => {
    // 模拟 innerHTML 替换：旧节点脱离文档，焦点落回 document.body
    for (const old of bodyChildren.values()) {
      old.isConnected = false;
      if (globalThis.document.activeElement === old) globalThis.document.activeElement = globalThis.document.body;
    }
    bodyChildren = new Map();
    for (const [sel, el] of list) bodyChildren.set(sel, el);
  };

  try {
    // 1. 打开弹窗记录 trigger 并聚焦 #dialogClose
    openDialog('卡片 A', '<p>A</p>');
    assert.equal(dlg.open, true);
    assert.equal(globalThis.document.activeElement, closeBtn);

    // 2. 在 #cardFav 上原地更新：焦点恢复到新 #cardFav
    const fav1 = makeNode('cardFav');
    const prev1 = makeNode('cardPrev');
    const next1 = makeNode('cardNext');
    setBodyControls([['#cardFav', fav1], ['#cardPrev', prev1], ['#cardNext', next1]]);
    fav1.focus();

    const fav2 = makeNode('cardFav');
    const prev2 = makeNode('cardPrev');
    const next2 = makeNode('cardNext');
    updateDialog('卡片 A', '<p>A fav</p>', {
      afterRender: () => setBodyControls([['#cardFav', fav2], ['#cardPrev', prev2], ['#cardNext', next2]]),
    });
    assert.equal(globalThis.document.activeElement, fav2, '#cardFav 原地更新后应保持焦点');

    // 3. 在 #cardNext 上到达末张（#cardNext 禁用）：回退到 #cardPrev
    next2.focus();
    const prev3 = makeNode('cardPrev');
    const next3 = makeNode('cardNext');
    next3.disabled = true;
    updateDialog('卡片末张', '<p>last</p>', {
      fallbackSelectors: { '#cardPrev': ['#cardNext', '#dialogClose'], '#cardNext': ['#cardPrev', '#dialogClose'] },
      afterRender: () => setBodyControls([['#cardPrev', prev3], ['#cardNext', next3]]),
    });
    assert.equal(globalThis.document.activeElement, prev3, '#cardNext 禁用时应回退到 #cardPrev');

    // 4. 在 #cardPrev 上到达首张（#cardPrev 禁用）：回退到 #cardNext
    prev3.focus();
    const prev4 = makeNode('cardPrev');
    prev4.disabled = true;
    const next4 = makeNode('cardNext');
    updateDialog('卡片首张', '<p>first</p>', {
      fallbackSelectors: { '#cardPrev': ['#cardNext', '#dialogClose'], '#cardNext': ['#cardPrev', '#dialogClose'] },
      afterRender: () => setBodyControls([['#cardPrev', prev4], ['#cardNext', next4]]),
    });
    assert.equal(globalThis.document.activeElement, next4, '#cardPrev 禁用时应回退到 #cardNext');

    // 5. 激活 [data-rel] 链接后该链接不再存在：回退到 #dialogClose
    const relBtn = makeNode('', { 'data-rel': 'card-2' });
    setBodyControls([['[data-rel="card-2"]', relBtn], ['#cardPrev', prev4], ['#cardNext', next4]]);
    relBtn.focus();
    updateDialog('关联卡', '<p>rel</p>', {
      afterRender: () => setBodyControls([['#cardPrev', makeNode('cardPrev')], ['#cardNext', makeNode('cardNext')]]),
    });
    assert.equal(globalThis.document.activeElement, closeBtn, '关联链接移除后应回退到 #dialogClose');

    // 6. 关闭弹窗后焦点仍还回最初打开时的 trigger
    dlg.close();
    assert.equal(globalThis.document.activeElement, trigger, '关闭弹窗应还回原触发元素');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('sound: pack3d.js 与 timeline.js 不重复注入旧版 MysticaAudio 造成双重发声', async () => {
  const { readFileSync } = await import('node:fs');
  const pack3dSrc = readFileSync(new URL('../js/ui/pack3d.js', import.meta.url), 'utf8');
  const timelineSrc = readFileSync(new URL('../js/ui/timeline.js', import.meta.url), 'utf8');
  assert.doesNotMatch(pack3dSrc, /js\/ui\/audio\.js/, 'pack3d.js 不应再动态注入 js/ui/audio.js');
  assert.doesNotMatch(pack3dSrc, /MysticaAudio/, 'pack3d.js 不应触发重复的 MysticaAudio 音效');
  assert.doesNotMatch(timelineSrc, /MysticaAudio/, 'timeline.js 不应触发重复的 MysticaAudio 音效');
});

test('a11y: dom.js 统一焦点捕获、过滤不可聚焦祖先与 preserveFocusIn 保持容器焦点', async () => {
  const {
    describeTrigger,
    isFocusableElement,
    captureFocusTrigger,
    restoreFocus,
    preserveFocusIn,
  } = await import('../js/app/dom.js');
  const prevDoc = globalThis.document;

  const makeEl = ({ id = '', attrs = {}, disabled = false, hidden = false, hiddenAncestor = false } = {}) => {
    const attrMap = new Map(Object.entries(attrs));
    const el = {
      id,
      disabled,
      hidden,
      isConnected: true,
      getAttribute: k => (attrMap.has(k) ? attrMap.get(k) : null),
      closest: sel => (hiddenAncestor && /hidden|inert/.test(sel) ? {} : null),
      focus() { globalThis.document.activeElement = el; },
    };
    return el;
  };

  try {
    const main = makeEl({ id: 'main' });
    const body = makeEl({ id: 'body' });
    globalThis.document = {
      body,
      activeElement: body,
      getElementById: id => (id === 'main' ? main : null),
      querySelector: () => null,
    };

    // 1. 支持空值筛选属性（如 data-vol=""）与特殊字符转义
    const volAll = makeEl({ attrs: { 'data-vol': '' } });
    assert.equal(describeTrigger(volAll), '[data-vol=""]');
    const specialBuy = makeEl({ attrs: { 'data-buy': 'set:set-runes' } });
    assert.match(describeTrigger(specialBuy), /^\[data-buy="set\\:set-runes"\]|\[data-buy="set:set-runes"\]$/);

    // 2. isFocusableElement 拦截禁用、隐藏、aria-hidden 与隐藏祖先
    assert.equal(isFocusableElement(makeEl()), true);
    assert.equal(isFocusableElement(makeEl({ disabled: true })), false);
    assert.equal(isFocusableElement(makeEl({ hidden: true })), false);
    assert.equal(isFocusableElement(makeEl({ attrs: { 'aria-hidden': 'true' } })), false);
    assert.equal(isFocusableElement(makeEl({ hiddenAncestor: true })), false);

    // 3. captureFocusTrigger 与 restoreFocus 在原节点失效时回退到 fallbackElement
    const hiddenTrigger = makeEl({ id: 'oldBtn', hiddenAncestor: true });
    const drawOne = makeEl({ id: 'drawOne' });
    const captured = captureFocusTrigger(hiddenTrigger);
    assert.ok(captured && captured.selector === '#oldBtn');
    assert.equal(restoreFocus(captured, { fallbackElement: drawOne }), true);
    assert.equal(globalThis.document.activeElement, drawOne);

    // 4. preserveFocusIn 在容器 innerHTML 替换后按选择器恢复焦点，禁用时按回退顺序恢复
    const btnPrev1 = makeEl({ attrs: { 'data-page': 'prev' } });
    const btnNext1 = makeEl({ attrs: { 'data-page': 'next' } });
    let items = new Map([['[data-page="prev"]', btnPrev1], ['[data-page="next"]', btnNext1]]);
    const container = {
      contains: el => [...items.values()].includes(el),
      querySelector: sel => items.get(sel) || null,
    };
    btnPrev1.focus();

    const btnPrev2 = makeEl({ attrs: { 'data-page': 'prev' }, disabled: true });
    const btnNext2 = makeEl({ attrs: { 'data-page': 'next' } });
    preserveFocusIn(container, () => {
      btnPrev1.isConnected = false;
      globalThis.document.activeElement = body;
      items = new Map([['[data-page="prev"]', btnPrev2], ['[data-page="next"]', btnNext2]]);
    }, {
      fallbackSelectors: { '[data-page="prev"]': ['[data-page="next"]'] },
    });
    assert.equal(globalThis.document.activeElement, btnNext2, '上一页禁用后焦点应回退到下一页');
  } finally {
    globalThis.document = prevDoc;
  }
});

test('a11y: WCAG 2.2 静态结构守卫（键盘滚动、Label in Name、抽卡记录语义、星图 summary、底部导航防遮挡、统一焦点助手）', async () => {
  const { readFileSync } = await import('node:fs');
  const pullSrc = readFileSync(new URL('../js/app/pull.js', import.meta.url), 'utf8');
  const pdSrc = readFileSync(new URL('../js/app/pack-details.js', import.meta.url), 'utf8');
  const marketSrc = readFileSync(new URL('../js/app/views/market.js', import.meta.url), 'utf8');
  const cardSrc = readFileSync(new URL('../js/app/card.js', import.meta.url), 'utf8');
  const historySrc = readFileSync(new URL('../js/app/views/history.js', import.meta.url), 'utf8');
  const astroSrc = readFileSync(new URL('../js/ui/astrolabe.js', import.meta.url), 'utf8');
  const wireSrc = readFileSync(new URL('../js/app/wire.js', import.meta.url), 'utf8');
  const styleCss = readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');

  // 1. 可滚动溢出容器可键盘聚焦
  assert.match(pullSrc, /class="result-stage"[^>]*tabindex="0"[^>]*role="region"[^>]*aria-label=/, '.result-stage 应可键盘聚焦');
  const pdWrapMatches = pdSrc.match(/class="pd-table-wrap"[^>]*tabindex="0"[^>]*role="region"[^>]*aria-label=/g) || [];
  assert.equal(pdWrapMatches.length, 2, '卡池详情两张表容器 .pd-table-wrap 均应可键盘聚焦');
  assert.match(pdSrc, /class="pd-rules-list"[^>]*tabindex="0"[^>]*role="region"[^>]*aria-label=/, '.pd-rules-list 应可键盘聚焦');

  // 2 & 3. Label in Name
  assert.match(marketSrc, /class="tile-detail-btn"[^>]*aria-label="[^"]*详情[^"]*"[^>]*>详情<\/button>/, '市场详情按钮 aria-label 必须包含可见文本「详情」');
  assert.doesNotMatch(cardSrc, /id="cardShare"[^>]*aria-label="保存卡面图片"/, '#cardShare 不应再使用拆分「存图」的冲突 aria-label');

  // 4. 抽卡记录语义与星图 summary 不嵌套标题
  assert.match(historySrc, /class="history-summary"[^>]*aria-live="polite"/, '抽卡记录应含 polite 实时状态区');
  assert.equal((historySrc.match(/<th\s+scope="col"/g) || []).length, 6, '抽卡记录表头 6 列均应声明 scope="col"');
  assert.match(historySrc, /updateDialog\(/, '抽卡记录筛选重绘应通过 updateDialog 保持焦点');
  assert.match(styleCss, /\.history-table-wrap\s*\{[^}]*scroll-padding-top\s*:/, '抽卡记录滚动容器应设置 scroll-padding-top 防吸顶表头遮挡');
  assert.doesNotMatch(astroSrc, /summary\.innerHTML\s*=\s*`<h[1-6]\b/, '星图目录 <summary> 内不应嵌套标题元素');

  // 6. 底部固定导航防焦点遮挡
  assert.match(styleCss, /html\s*\{[^}]*scroll-padding-bottom\s*:\s*calc\(96px/, 'html 应设置 >= 84px 的 scroll-padding-bottom 避免 .dock 遮挡焦点');

  // 7. wire.js 复用 dom.js 焦点管理助手而非重复实现
  assert.match(wireSrc, /import\s*\{[^}]*captureFocusTrigger[^}]*restoreFocus[^}]*\}\s*from\s*'\.\/dom\.js'/, 'wire.js 应复用 dom.js 的焦点捕获与恢复助手');
  assert.doesNotMatch(wireSrc, /const describeTrigger\s*=/, 'wire.js 不应保留重复的 describeTrigger 实现');
});
