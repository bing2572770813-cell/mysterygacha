import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const PACK3D_SRC = readFileSync(new URL('../js/ui/pack3d.js', import.meta.url), 'utf8');
const MOTION_SRC = readFileSync(new URL('../js/ui/motion.js', import.meta.url), 'utf8');

function createClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => {
      for (const c of cls) set.add(c);
    },
    remove: (...cls) => {
      for (const c of cls) set.delete(c);
    },
    contains: (c) => set.has(c),
    toggle: (c, force) => {
      const on = force !== undefined ? Boolean(force) : !set.has(c);
      if (on) set.add(c);
      else set.delete(c);
      return on;
    },
  };
}

function createEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      const list = listeners.get(type);
      if (!list) return;
      for (const fn of [...list]) fn(event);
    },
    listenerCount(type) {
      return listeners.get(type)?.size || 0;
    },
  };
}

function createMockGL({ compileOk = true, linkOk = true, contextLost = false } = {}) {
  let lost = contextLost;
  const uniforms = {};
  const calls = { drawElements: 0, deleteBuffer: 0, deleteProgram: 0, deleteShader: 0 };
  let idSeq = 1;

  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    ELEMENT_ARRAY_BUFFER: 0x8893,
    STATIC_DRAW: 0x88e4,
    FLOAT: 0x1406,
    BLEND: 0x0be2,
    SRC_ALPHA: 0x0302,
    ONE_MINUS_SRC_ALPHA: 0x0303,
    ONE: 1,
    COLOR_BUFFER_BIT: 0x4000,
    TRIANGLES: 0x0004,
    UNSIGNED_SHORT: 0x1403,
    isContextLost: () => lost,
    setContextLost: (v) => {
      lost = Boolean(v);
    },
    createShader: (type) => ({ id: idSeq++, type }),
    shaderSource: () => {},
    compileShader: () => {},
    getShaderParameter: () => compileOk,
    getShaderInfoLog: () => (compileOk ? '' : 'mock compile error'),
    deleteShader: () => {
      calls.deleteShader++;
    },
    createProgram: () => ({ id: idSeq++ }),
    attachShader: () => {},
    linkProgram: () => {},
    getProgramParameter: () => linkOk,
    getProgramInfoLog: () => (linkOk ? '' : 'mock link error'),
    deleteProgram: () => {
      calls.deleteProgram++;
    },
    useProgram: () => {},
    createBuffer: () => ({ id: idSeq++ }),
    bindBuffer: () => {},
    bufferData: () => {},
    deleteBuffer: () => {
      calls.deleteBuffer++;
    },
    getAttribLocation: () => 0,
    enableVertexAttribArray: () => {},
    vertexAttribPointer: () => {},
    getUniformLocation: (_prog, name) => name,
    uniform1f: (loc, v) => {
      uniforms[loc] = v;
    },
    uniform2f: (loc, x, y) => {
      uniforms[loc] = [x, y];
    },
    clearColor: () => {},
    enable: () => {},
    blendFuncSeparate: () => {},
    viewport: () => {},
    clear: () => {},
    drawElements: () => {
      calls.drawElements++;
    },
    uniforms,
    calls,
  };
  return gl;
}

function createHarness({ reducedMotion = false, glOpts = {} } = {}) {
  let rafId = 0;
  const rafQueue = new Map();
  let timerId = 0;
  const timers = new Map();
  const mutObservers = [];
  const interObservers = [];
  const resizeObservers = [];

  const winEvents = createEventTarget();
  const docEvents = createEventTarget();
  const pouchEvents = createEventTarget();
  const canvasEvents = createEventTarget();
  const mqlEvents = createEventTarget();

  const homeView = { hidden: false, classList: createClassList(['view', 'is-active']) };
  const resultOverlay = { hidden: true };
  const tenOverlay = { hidden: true };
  const cutin = { hidden: true };
  const dialog = Object.assign({ open: false }, createEventTarget());

  const elements = {
    'view-home': homeView,
    resultOverlay,
    tenOverlay,
    cutin,
    dialog,
  };

  const doc = Object.assign(docEvents, {
    hidden: false,
    body: {
      dataset: { view: 'home' },
      classList: createClassList(),
    },
    documentElement: {
      classList: createClassList(),
      dataset: {},
    },
    getElementById: (id) => elements[id] || null,
  });

  const mql = Object.assign(mqlEvents, { matches: reducedMotion });

  const pouch = Object.assign(pouchEvents, {
    classList: createClassList(['pouch', 'has-3d']),
    dataset: { gl: 'ok' },
  });

  const gl = createMockGL(glOpts);
  const canvas = Object.assign(canvasEvents, {
    width: 0,
    height: 0,
    parentElement: pouch,
    closest: (sel) => (sel === '.pouch' ? pouch : null),
    getBoundingClientRect: () => ({ width: 214, height: 288 }),
    getContext: () => gl,
  });

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.disconnected = false;
      mutObservers.push(this);
    }
    observe() {}
    disconnect() {
      this.disconnected = true;
    }
  }

  class MockIntersectionObserver {
    constructor(cb) {
      this.cb = cb;
      this.disconnected = false;
      interObservers.push(this);
    }
    observe() {}
    disconnect() {
      this.disconnected = true;
    }
  }

  class MockResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.disconnected = false;
      resizeObservers.push(this);
    }
    observe() {}
    disconnect() {
      this.disconnected = true;
    }
  }

  const sandbox = {
    console: { warn: () => {}, log: () => {}, error: () => {} },
    devicePixelRatio: 2,
    document: doc,
    MutationObserver: MockMutationObserver,
    IntersectionObserver: MockIntersectionObserver,
    ResizeObserver: MockResizeObserver,
    matchMedia: () => mql,
    addEventListener: winEvents.addEventListener.bind(winEvents),
    removeEventListener: winEvents.removeEventListener.bind(winEvents),
    requestAnimationFrame(cb) {
      const id = ++rafId;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    setTimeout(fn, ms) {
      const id = ++timerId;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    Float32Array,
    Uint16Array,
    Math,
    Number,
    Boolean,
    Date,
    String,
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(MOTION_SRC, ctx, { filename: 'motion.js' });
  vm.runInContext(PACK3D_SRC, ctx, { filename: 'pack3d.js' });

  let now = 1000;
  function stepFrame(dtMs = 16.67) {
    now += dtMs;
    const entries = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, cb] of entries) cb(now);
    return entries.length;
  }

  function flushTimers() {
    const entries = [...timers.entries()];
    timers.clear();
    for (const [, t] of entries) t.fn();
    return entries.length;
  }

  function triggerMutations() {
    for (const mo of mutObservers) {
      if (!mo.disconnected) mo.cb([]);
    }
  }

  function setIntersecting(isIntersecting) {
    for (const io of interObservers) {
      if (!io.disconnected) io.cb([{ target: canvas, isIntersecting }]);
    }
  }

  return {
    Pack3D: sandbox.MysticaPack3D,
    canvas,
    pouch,
    gl,
    doc,
    mql,
    elements,
    rafQueue,
    timers,
    mutObservers,
    interObservers,
    resizeObservers,
    stepFrame,
    flushTimers,
    triggerMutations,
    setIntersecting,
  };
}

test('pack3d: create() returns { ok: false } fallback when canvas or WebGL is unavailable', () => {
  const { Pack3D } = createHarness();
  assert.deepEqual({ ...Pack3D.create(null) }, { ok: false });
  assert.deepEqual({ ...Pack3D.create({}) }, { ok: false });
  assert.deepEqual({ ...Pack3D.create({ getContext: () => null }) }, { ok: false });
  assert.deepEqual(
    {
      ...Pack3D.create({
        getContext: () => {
          throw new Error('boom');
        },
      }),
    },
    { ok: false }
  );

  const lostGl = createMockGL({ contextLost: true });
  assert.deepEqual({ ...Pack3D.create({ getContext: () => lostGl }) }, { ok: false });

  const badCompileGl = createMockGL({ compileOk: false });
  assert.deepEqual({ ...Pack3D.create({ getContext: () => badCompileGl }) }, { ok: false });
  assert.ok(badCompileGl.calls.deleteShader >= 1, 'failed shader should be deleted');
});

test('pack3d: exposes public API surface and guards non-finite tilt values', () => {
  const h = createHarness();
  const pack = h.Pack3D.create(h.canvas);

  assert.equal(pack.ok, true);
  assert.equal(pack.paused, true, 'must start paused at rest (no idle 60fps burn)');
  assert.equal(typeof pack.setTilt, 'function');
  assert.equal(typeof pack.tear, 'function');
  assert.equal(typeof pack.reset, 'function');
  assert.equal(typeof pack.destroy, 'function');
  assert.equal(h.gl.calls.drawElements, 1, 'renders initial resting frame once');

  // Non-finite inputs must be ignored without waking rAF
  pack.setTilt(Number.NaN, 0.5);
  pack.setTilt(0.5, Number.POSITIVE_INFINITY);
  assert.equal(pack.paused, true);

  // Valid tilt wakes rAF and clamps to [-1, 1]
  pack.setTilt(3, -5);
  assert.equal(pack.paused, false);
  for (let i = 0; i < 80 && !pack.paused; i++) h.stepFrame();
  assert.equal(pack.paused, true, 'settles back to paused once tilt converges');
  assert.deepEqual(h.gl.uniforms.uTilt, [1, -1]);

  pack.destroy();
});

test('pack3d: auto-pauses when hidden, offscreen, view switched, or overlay opened, and resumes cleanly', () => {
  const h = createHarness();
  const pack = h.Pack3D.create(h.canvas);

  // 1. Visibility change
  pack.setTilt(0.6, -0.4);
  assert.equal(pack.paused, false);
  h.doc.hidden = true;
  h.doc.dispatch('visibilitychange');
  assert.equal(pack.paused, true, 'pauses on document.hidden');
  h.doc.hidden = false;
  h.doc.dispatch('visibilitychange');
  pack.setTilt(0.4, 0.2);
  assert.equal(pack.paused, false, 'resumes interaction after visible');

  // 2. View switch away from home
  h.doc.body.dataset.view = 'binder';
  h.triggerMutations();
  assert.equal(pack.paused, true, 'pauses when leaving home view');
  h.doc.body.dataset.view = 'home';
  h.triggerMutations();

  // 3. Result overlay opened
  pack.setTilt(-0.5, 0.5);
  assert.equal(pack.paused, false);
  h.elements.resultOverlay.hidden = false;
  h.triggerMutations();
  assert.equal(pack.paused, true, 'pauses when resultOverlay opens');
  h.elements.resultOverlay.hidden = true;
  h.triggerMutations();

  // 4. IntersectionObserver offscreen
  pack.setTilt(0.5, 0.5);
  assert.equal(pack.paused, false);
  h.setIntersecting(false);
  assert.equal(pack.paused, true, 'pauses when scrolled offscreen');
  h.setIntersecting(true);
  pack.setTilt(0.2, -0.2);
  assert.equal(pack.paused, false, 'accepts tilt again when back onscreen');

  pack.destroy();
});

test('pack3d: respects MysticaMotion prefers-reduced-motion and body.reduce-motion', () => {
  const h = createHarness({ reducedMotion: true });
  const pack = h.Pack3D.create(h.canvas);

  assert.equal(pack.paused, true);
  pack.setTilt(0.8, -0.8);
  assert.equal(pack.paused, true, 'reduced motion does not start tilt rAF');
  assert.deepEqual(h.gl.uniforms.uTilt, [0, 0]);

  let doneCount = 0;
  pack.tear(() => {
    doneCount++;
  });
  assert.equal(pack.paused, true, 'reduced motion tear does not run 60fps rAF');
  assert.equal(h.timers.size, 1);
  const [firstTimer] = h.timers.values();
  assert.equal(firstTimer.ms, 110, 'reduced motion uses shortened tear timer');
  h.flushTimers();
  assert.equal(doneCount, 1);
  pack.destroy();

  // Toggle body.reduce-motion dynamically at runtime
  const h2 = createHarness({ reducedMotion: false });
  const pack2 = h2.Pack3D.create(h2.canvas);
  pack2.setTilt(0.7, 0.3);
  assert.equal(pack2.paused, false);
  h2.doc.body.classList.add('reduce-motion');
  h2.triggerMutations();
  assert.equal(pack2.paused, true, 'adding body.reduce-motion stops rAF immediately');
  assert.deepEqual(h2.gl.uniforms.uTilt, [0, 0]);
  pack2.destroy();
});

test('pack3d: 2-stage tear advances uTear, invokes callback once, and reset() restores clean state', () => {
  const h = createHarness();
  const pack = h.Pack3D.create(h.canvas);

  let doneCalls = 0;
  pack.tear(() => {
    doneCalls++;
  });
  pack.tear(() => {
    doneCalls += 10;
  }); // duplicate while tearing must be ignored
  assert.equal(pack.paused, false);

  // Step through Stage 1 (tension build-up: 0..0.26)
  for (let i = 0; i < 4; i++) h.stepFrame();
  const stage1Tear = h.gl.uniforms.uTear;
  assert.ok(stage1Tear > 0 && stage1Tear < 0.26, `expected stage 1 uTear in (0, 0.26), got ${stage1Tear}`);

  // Step through Stage 2 (zipper peel: 0.26..1.0)
  for (let i = 0; i < 24; i++) h.stepFrame();
  const stage2Tear = h.gl.uniforms.uTear;
  assert.ok(stage2Tear > 0.6, `expected stage 2 uTear > 0.6, got ${stage2Tear}`);
  assert.ok(h.gl.uniforms.uScale < 1, 'pack scales down during late tear');

  h.flushTimers();
  assert.equal(doneCalls, 1, 'tear callback invoked exactly once');

  // Reset restores uniforms and pauses cleanly
  pack.reset();
  assert.equal(pack.paused, true);
  assert.equal(h.gl.uniforms.uTear, 0);
  assert.equal(h.gl.uniforms.uScale, 1);
  assert.equal(h.gl.uniforms.uTension, 0);

  // Calling reset() mid-tear cancels pending timer without invoking callback
  let canceledCalls = 0;
  pack.tear(() => {
    canceledCalls++;
  });
  assert.equal(h.timers.size, 1);
  pack.reset();
  assert.equal(h.timers.size, 0);
  h.flushTimers();
  assert.equal(canceledCalls, 0);

  pack.destroy();
});

test('pack3d: handles webglcontextlost/restored and idempotent destroy() cleanup', () => {
  const h = createHarness();
  const pack = h.Pack3D.create(h.canvas);

  let flushed = 0;
  pack.tear(() => {
    flushed++;
  });
  assert.equal(pack.ok, true);

  let prevented = false;
  h.gl.setContextLost(true);
  h.canvas.dispatch('webglcontextlost', {
    preventDefault: () => {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
  assert.equal(pack.ok, false);
  assert.equal(pack.paused, true);
  assert.equal(h.pouch.classList.contains('has-3d'), false);
  assert.equal(h.pouch.dataset.gl, 'lost');
  assert.equal(flushed, 1, 'pending tear callback flushed on context loss');

  h.gl.setContextLost(false);
  h.canvas.dispatch('webglcontextrestored');
  assert.equal(pack.ok, true);
  assert.equal(h.pouch.classList.contains('has-3d'), true);
  assert.equal(h.pouch.dataset.gl, 'ok');

  pack.destroy();
  assert.equal(pack.ok, false);
  assert.equal(h.gl.calls.deleteBuffer, 2);
  assert.equal(h.gl.calls.deleteProgram, 1);
  assert.equal(h.gl.calls.deleteShader, 2);
  assert.ok(h.mutObservers.every((mo) => mo.disconnected));
  assert.ok(h.interObservers.every((io) => io.disconnected));
  assert.ok(h.resizeObservers.every((ro) => ro.disconnected));

  // Idempotent second destroy
  pack.destroy();
  assert.equal(h.gl.calls.deleteProgram, 1);
});
