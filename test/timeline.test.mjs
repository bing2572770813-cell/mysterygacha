import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const Timeline = require('../js/ui/timeline.js');

/* 确定性虚拟时钟：便于精确验证计时器数量、分桶合并与毫秒顺序 */
function createFakeClock() {
  let now = 0;
  let nextId = 1;
  const tasks = new Map();
  const rafs = new Map();
  let setTimeoutCalls = 0;
  let clearTimeoutCalls = 0;
  let rafCalls = 0;
  let cancelRafCalls = 0;

  return {
    get now() {
      return now;
    },
    get setTimeoutCalls() {
      return setTimeoutCalls;
    },
    get clearTimeoutCalls() {
      return clearTimeoutCalls;
    },
    get rafCalls() {
      return rafCalls;
    },
    get cancelRafCalls() {
      return cancelRafCalls;
    },
    get pendingTimers() {
      return tasks.size;
    },
    get pendingRafs() {
      return rafs.size;
    },
    setTimeout(fn, ms) {
      setTimeoutCalls++;
      const id = nextId++;
      tasks.set(id, { id, at: now + Math.max(0, Number(ms) || 0), fn });
      return id;
    },
    clearTimeout(id) {
      clearTimeoutCalls++;
      tasks.delete(id);
    },
    requestAnimationFrame(fn) {
      rafCalls++;
      const id = nextId++;
      rafs.set(id, { id, fn });
      return id;
    },
    cancelAnimationFrame(id) {
      cancelRafCalls++;
      rafs.delete(id);
    },
    flushRaf() {
      const batch = [...rafs.values()];
      rafs.clear();
      for (const item of batch) item.fn(now);
    },
    advance(ms) {
      const target = now + ms;
      while (true) {
        let earliest = null;
        for (const t of tasks.values()) {
          if (t.at <= target && (!earliest || t.at < earliest.at || (t.at === earliest.at && t.id < earliest.id))) {
            earliest = t;
          }
        }
        if (!earliest) break;
        now = earliest.at;
        tasks.delete(earliest.id);
        earliest.fn();
      }
      now = target;
    },
  };
}

/* 轻量级 DOM 模拟：用于验证 #flipWrap / #cutin / #skipCeremony / body 的类与 ARIA 不变量 */
function createMockEl(id, { textContent = '', hidden = false } = {}) {
  const classes = new Set();
  const attrs = new Map();
  const dataset = {};
  return {
    id,
    textContent,
    hidden,
    dataset,
    classList: {
      add(...names) {
        for (const n of names) classes.add(n);
      },
      remove(...names) {
        for (const n of names) classes.delete(n);
      },
      contains(name) {
        return classes.has(name);
      },
      toArray() {
        return [...classes];
      },
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
  };
}

function withMockDom(elements, fn) {
  const origDoc = globalThis.document;
  const byId = new Map(elements.map((el) => [el.id, el]));
  const body = createMockEl('body');
  globalThis.document = {
    body,
    getElementById(id) {
      return byId.get(id) || null;
    },
  };
  try {
    return fn({ byId, body });
  } finally {
    if (origDoc === undefined) globalThis.document = undefined;
    else globalThis.document = origDoc;
  }
}

test('公开 API 导出与链式调用契约', () => {
  assert.equal(typeof Timeline.create, 'function');
  const clock = createFakeClock();
  const tl = Timeline.create({
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    requestAnimationFrame: clock.requestAnimationFrame,
    cancelAnimationFrame: clock.cancelAnimationFrame,
    reducedMotion: false,
  });

  assert.equal(
    tl.at(10, () => {}),
    tl
  );
  assert.equal(
    tl.stage('flip', 20, () => {}),
    tl
  );
  assert.equal(
    tl.raf(() => {}),
    tl
  );
  assert.equal(
    tl.onEnd(() => {}),
    tl
  );
  assert.equal(tl.isFastMode, false);
  assert.deepEqual(tl.state, {
    running: false,
    finished: false,
    skipped: false,
    canceled: false,
    total: 3,
    fastMode: false,
    currentStage: null,
    bucketCount: 2,
  });
  assert.equal(tl.run(), tl);
  assert.equal(tl.state.running, true);
  assert.equal(tl.cancel(), tl);
  assert.equal(tl.state.canceled, true);
  assert.equal(tl.state.finished, true);
});

test('时间顺序：乱序注册稳定排序、同毫秒保序、负数/NaN/Infinity 归零', () => {
  const clock = createFakeClock();
  const log = [];
  const tl = Timeline.create({
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    reducedMotion: false,
  });

  tl.at(300, () => log.push('t300-a'))
    .at(-50, () => log.push('neg'))
    .at(Number.NaN, () => log.push('nan'))
    .at(Number.POSITIVE_INFINITY, () => log.push('inf'))
    .at(100, () => log.push('t100-a'))
    .at(300, () => log.push('t300-b'))
    .at(100, () => log.push('t100-b'))
    .onEnd(() => log.push('end'))
    .run();

  clock.advance(400);
  assert.deepEqual(log, ['neg', 'nan', 'inf', 't100-a', 't100-b', 't300-a', 't300-b', 'end']);
});

test('性能分桶与记忆化：同毫秒回调合并为单计时器，fastMode 合并为单批次', () => {
  const clock = createFakeClock();
  const fired = [];
  const tl = Timeline.create({
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    reducedMotion: false,
  });

  // 6 个步骤但只有 2 个不同毫秒桶（100ms 与 250ms）
  tl.at(100, () => fired.push(1))
    .at(100, () => fired.push(2))
    .at(100, () => fired.push(3))
    .at(250, () => fired.push(4))
    .at(250, () => fired.push(5))
    .at(250, () => fired.push(6));

  assert.equal(tl.state.bucketCount, 2, '应将 6 个步骤合并为 2 个毫秒桶');
  tl.run();
  // 2 个桶 + 1 个结束计时器 = 3 次 setTimeout（而非 7 次）
  assert.equal(clock.setTimeoutCalls, 3);
  clock.advance(300);
  assert.deepEqual(fired, [1, 2, 3, 4, 5, 6]);

  // fastMode 下 5 个不同毫秒步骤应合并为 1 个 0ms 批次 + 1 个 1ms 收尾 = 2 次 setTimeout
  const fastClock = createFakeClock();
  const fastLog = [];
  const fastTl = Timeline.create({
    setTimeout: fastClock.setTimeout,
    clearTimeout: fastClock.clearTimeout,
    reducedMotion: true,
  });
  fastTl
    .at(0, () => fastLog.push('a'))
    .at(200, () => fastLog.push('b'))
    .at(500, () => fastLog.push('c'))
    .at(900, () => fastLog.push('d'))
    .raf(() => fastLog.push('r'))
    .onEnd(() => fastLog.push('done'))
    .run();

  assert.equal(fastClock.setTimeoutCalls, 2, 'fastMode 应只分配 1 个批次计时器 + 1 个收尾计时器');
  fastClock.advance(2);
  assert.deepEqual(fastLog, ['a', 'r', 'b', 'c', 'd', 'done']);
});

test('边界输入与错误隔离：空时间轴、非函数回调、运行后追加无效、单段抛错不阻断后续', () => {
  const clock = createFakeClock();
  let ended = 0;

  // 空时间轴仍正常收尾
  const emptyTl = Timeline.create({
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    reducedMotion: false,
  });
  emptyTl
    .at(10, null)
    .stage('bad', 20, undefined)
    .raf('not-fn')
    .onEnd(() => {
      ended++;
    })
    .run();
  assert.equal(emptyTl.state.total, 0);
  assert.equal(emptyTl.state.bucketCount, 0);
  clock.advance(5);
  assert.equal(ended, 1);
  assert.equal(emptyTl.state.finished, true);

  // 运行后/结束后追加 at/stage 不应修改步骤表
  emptyTl.at(10, () => {
    ended += 10;
  });
  assert.equal(emptyTl.state.total, 0);

  // 单段抛错不影响后续段落与 onEnd
  const log = [];
  const errTl = Timeline.create({
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    reducedMotion: false,
  });
  errTl
    .at(10, () => {
      log.push('before');
      throw new Error('boom');
    })
    .at(20, () => log.push('after'))
    .onEnd(() => log.push('done'))
    .run();
  clock.advance(50);
  assert.deepEqual(log, ['before', 'after', 'done']);
});

test('skip / cancel 幂等性与 RAF 取消清理', () => {
  const clock = createFakeClock();
  const log = [];
  let endPayload = null;
  let endCount = 0;

  const tl = Timeline.create({
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    requestAnimationFrame: clock.requestAnimationFrame,
    cancelAnimationFrame: clock.cancelAnimationFrame,
    reducedMotion: false,
  });
  tl.raf(() => log.push('raf-pre'))
    .at(50, () => log.push('step-50'))
    .onEnd((info) => {
      endCount++;
      endPayload = info;
    })
    .run();

  tl.raf(() => log.push('raf-live'));
  assert.equal(clock.pendingRafs, 2);

  tl.skip();
  tl.skip(); // 二次 skip 幂等
  tl.cancel(); // 结束后 cancel 幂等
  assert.equal(endCount, 1);
  assert.deepEqual(endPayload, { skipped: true });
  assert.equal(clock.pendingTimers, 0);
  assert.equal(clock.pendingRafs, 0);

  clock.flushRaf();
  clock.advance(100);
  assert.deepEqual(log, []);
});

test('独占模式：默认新时间轴自动取消前一个未结束时间轴，concurrent 互不干扰', async () => {
  const fired = [];
  const t1 = Timeline.create();
  t1.at(40, () => fired.push('t1')).run();
  const t2 = Timeline.create();
  t2.at(20, () => fired.push('t2')).run();
  assert.equal(t1.state.canceled, true, '新默认时间轴启动时应取消旧时间轴');

  const t3 = Timeline.create({ concurrent: true });
  t3.at(25, () => fired.push('t3')).run();
  assert.equal(t2.state.canceled, false, 'concurrent 时间轴不应取消已有默认时间轴');

  await new Promise((res) => setTimeout(res, 70));
  assert.deepEqual(fired, ['t2', 't3']);
});

test('DOM 与 ARIA 不变量：翻牌阶段标记、aria-busy、skipCeremony 标签、跳过后补全 is-revealed', () => {
  const flipWrap = createMockEl('flipWrap');
  const cutin = createMockEl('cutin', { hidden: false });
  cutin.classList.add('show');
  const skipBtn = createMockEl('skipCeremony', { textContent: '跳过', hidden: false });

  withMockDom([flipWrap, cutin, skipBtn], ({ body }) => {
    body.classList.add('shake-ur');
    const clock = createFakeClock();
    const tl = Timeline.create({
      setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout,
      reducedMotion: false,
    });

    tl.stage('celebrate', 0, () => {})
      .stage('flip', 100, () => {
        flipWrap.classList.add('is-front');
      })
      .onEnd(() => {})
      .run();

    // 启动瞬间：is-poised + aria-busy + skipCeremony WCAG 2.5.3 标签与快捷键语义
    assert.equal(flipWrap.classList.contains('is-poised'), true);
    assert.equal(flipWrap.getAttribute('aria-busy'), 'true');
    assert.equal(skipBtn.getAttribute('aria-label'), '跳过演出');
    assert.ok(
      skipBtn.getAttribute('aria-label').startsWith(skipBtn.textContent),
      'aria-label 应以可见文本开头满足 WCAG 2.5.3'
    );
    assert.equal(skipBtn.getAttribute('aria-keyshortcuts'), 'Escape');

    // 0ms 阶段：记录命名阶段
    clock.advance(0);
    assert.equal(tl.state.currentStage, 'celebrate');
    assert.equal(flipWrap.dataset.stage, 'celebrate');

    // 100ms 翻牌：移出 is-poised 与 aria-busy；到达收尾即使距翻牌不足 180ms 也保证补全 is-revealed
    clock.advance(105);
    assert.equal(tl.state.finished, true);
    assert.equal(flipWrap.classList.contains('is-poised'), false);
    assert.equal(flipWrap.getAttribute('aria-busy'), null);
    assert.equal(flipWrap.classList.contains('is-revealed'), true, '收尾时应确保已翻面卡获得 is-revealed 光晕');
    assert.equal(flipWrap.dataset.stage, undefined);

    // 跳过场景：skip() 清理 cutin / shake-ur / skipBtn / is-poised，并在 onEnd 翻面后补全 is-revealed
    const flipWrap2 = createMockEl('flipWrap');
    const cutin2 = createMockEl('cutin', { hidden: false });
    cutin2.classList.add('show');
    const skipBtn2 = createMockEl('skipCeremony', { textContent: '跳过', hidden: false });
    withMockDom([flipWrap2, cutin2, skipBtn2], ({ body: body2 }) => {
      body2.classList.add('shake-ur');
      const clock2 = createFakeClock();
      const tl2 = Timeline.create({
        setTimeout: clock2.setTimeout,
        clearTimeout: clock2.clearTimeout,
        reducedMotion: false,
      });
      tl2
        .at(500, () => {})
        .onEnd(() => {
          flipWrap2.classList.add('is-front');
        })
        .run();

      assert.equal(flipWrap2.classList.contains('is-poised'), true);
      tl2.skip();

      assert.equal(cutin2.hidden, true);
      assert.equal(cutin2.classList.contains('show'), false);
      assert.equal(cutin2.getAttribute('aria-hidden'), 'true');
      assert.equal(skipBtn2.hidden, true);
      assert.equal(body2.classList.contains('shake-ur'), false);
      assert.equal(flipWrap2.classList.contains('is-poised'), false);
      assert.equal(flipWrap2.getAttribute('aria-busy'), null);
      assert.equal(flipWrap2.classList.contains('is-revealed'), true, '跳过演出后已翻面卡应补全 is-revealed');
    });

    // 取消场景：cancel() 清理 is-poised 与 is-revealed，且不触发 onEnd
    const flipWrap3 = createMockEl('flipWrap');
    withMockDom([flipWrap3], () => {
      let ended3 = 0;
      const clock3 = createFakeClock();
      const tl3 = Timeline.create({
        setTimeout: clock3.setTimeout,
        clearTimeout: clock3.clearTimeout,
        reducedMotion: false,
      });
      tl3
        .at(200, () => {})
        .onEnd(() => {
          ended3++;
        })
        .run();
      flipWrap3.classList.add('is-revealed');
      tl3.cancel();
      assert.equal(ended3, 0);
      assert.equal(flipWrap3.classList.contains('is-poised'), false);
      assert.equal(flipWrap3.classList.contains('is-revealed'), false);
      assert.equal(flipWrap3.getAttribute('aria-busy'), null);
    });
  });
});

test('弱化动效与低功耗模式：支持 opts.reducedMotion / lowPower / respectReducedMotion 与 body.reduce-motion', () => {
  assert.equal(Timeline.create({ reducedMotion: true }).isFastMode, true);
  assert.equal(Timeline.create({ lowPower: true }).isFastMode, true);
  assert.equal(Timeline.create({ respectReducedMotion: false }).isFastMode, false);

  withMockDom([], ({ body }) => {
    body.classList.add('reduce-motion');
    assert.equal(Timeline.create().isFastMode, true, 'body.reduce-motion 开启时应自动进入 fastMode');
    assert.equal(Timeline.create({ respectReducedMotion: false }).isFastMode, false);
  });
});
