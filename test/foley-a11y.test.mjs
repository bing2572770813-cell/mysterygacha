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

  assert.equal(resolveShortcut({ key: 'Escape', target: body }, { revealing: true, activeModal: 'result' }), 'skip-ceremony');
  assert.equal(resolveShortcut({ key: 'Escape', target: body }, { activeModal: 'dialog' }), 'close-modal');
  assert.equal(resolveShortcut({ key: 'Escape', target: body }, { filterPanelOpen: true }), 'close-filter');

  assert.equal(resolveShortcut({ key: 'ArrowLeft', target: body }, { activeModal: 'ten' }), 'modal-prev');
  assert.equal(resolveShortcut({ key: 'ArrowRight', target: body }, { activeModal: 'result' }), 'modal-next');
  assert.equal(resolveShortcut({ key: 'ArrowRight', target: body }, { activeModal: null }), null);

  assert.equal(resolveShortcut({ key: ' ', code: 'Space', target: body }, { view: 'home', interactive: false }), 'draw-space');
  assert.equal(resolveShortcut({ key: ' ', code: 'Space', target: btn }, { view: 'home', interactive: true }), null);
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
  for (const key of ['1', '0', 'D', '←', '→', '?', 'Esc']) {
    assert.ok(html.includes(`<kbd class="kbd">${key}</kbd>`), `包含按键 ${key}`);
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
