/* WebGL 糖纸卡包：程序化网格 + 箔纸高光 + 两段式蓄力撕开着色器，无任何贴图资源。
   提供 create(canvas) → { ok, paused, setTilt, tear, reset, destroy }；失败时返回 { ok:false }，由 CSS 卡包兜底。
   画布不可见（离屏 / 切出主页 / 遮罩或弹窗打开 / 页面隐藏）时自动暂停 60fps 循环，回到可见后无缝恢复。 */
(function (root) {
  'use strict';

  const VERT = `
    precision highp float;
    attribute vec2 aPos;
    varying vec2 vUv;
    varying float vZ;
    varying float vPeel;
    uniform vec2 uTilt;
    uniform float uTear;
    uniform float uScale;
    uniform float uTension;

    void main() {
      vUv = aPos * 0.5 + 0.5;
      float u = vUv.x, v = vUv.y;

      // 枕形鼓起
      float puff = sin(3.14159 * u) * sin(3.14159 * v);
      float z = puff * 0.21;

      // 两端封口压平 + 棱线起伏
      float crimp = clamp(smoothstep(0.12, 0.0, v) + smoothstep(0.88, 1.0, v), 0.0, 1.0);
      z *= (1.0 - 0.92 * crimp);
      z += sin(u * 140.0) * 0.011 * crimp;

      // 两段式撕包：0..0.26 为蓄力绷紧，0.26..1.0 为自左向右的拉链式剥离
      float coil = max(uTension, smoothstep(0.0, 0.26, uTear) * (1.0 - smoothstep(0.26, 0.42, uTear)));
      float peelRaw = clamp((uTear - 0.24) / 0.76, 0.0, 1.0);
      float zip = smoothstep(0.0, 1.0, clamp(peelRaw * 1.48 - u * 0.48, 0.0, 1.0));
      float zipEase = zip * zip * (3.0 - 2.0 * zip);

      float band = smoothstep(0.865, 0.89, v);
      vec2 p = aPos;

      // 蓄力微压缩 + 撕裂线处轻微震颤
      p.y *= (1.0 - coil * 0.032);
      p.x *= (1.0 + coil * 0.014);
      float seamJitter = sin(u * 42.0 + uTear * 85.0) * 0.008 * coil * smoothstep(0.75, 0.88, v);
      p.y += seamJitter;

      // 顶部封口带自左向右卷起飞离
      float peelLift = band * zipEase;
      p.y += peelLift * 1.18;
      p.x += peelLift * (0.48 + (v - 0.865) * 2.2);
      z += peelLift * 0.16;

      p *= uScale;

      // 固定微倾 + 指针视差
      float ang = -0.072 + uTilt.y * 0.055;
      float cs = cos(ang), sn = sin(ang);
      p = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs);
      p.x += uTilt.y * 0.042 * aPos.y;
      p.y -= uTilt.x * 0.042 * aPos.x;

      vZ = z;
      vPeel = peelRaw;
      gl_Position = vec4(p.x * 0.80, p.y * 0.92, z * 0.6, 1.0);
    }`;

  const FRAG = `
    precision highp float;
    varying vec2 vUv;
    varying float vZ;
    varying float vPeel;
    uniform float uTime;
    uniform float uTear;
    uniform vec2 uTilt;
    uniform float uTension;

    void main() {
      vec2 uv = vUv;

      // 构成主义硬边矩形轮廓（微倒角 SDF）
      vec2 p = abs(uv - 0.5) * 2.0;
      float r = 0.025;
      vec2 q = max(p - (1.0 - r), 0.0);
      float d = length(q) - r;
      if (d > 0.0) discard;

      // 表现主义乌墨版画纸底（#141318）
      vec3 obsidian = vec3(0.082, 0.078, 0.098);
      vec3 charcoal = vec3(0.125, 0.120, 0.148);
      vec3 vermilion = vec3(0.722, 0.133, 0.094);
      vec3 cobalt = vec3(0.094, 0.169, 0.431);
      vec3 ochre = vec3(0.902, 0.702, 0.196);
      vec3 vellum = vec3(0.955, 0.935, 0.890);

      vec3 col = mix(charcoal, obsidian, smoothstep(0.0, 1.0, uv.y));

      // 构成主义斜切朱红楔块（El Lissitzky Red Wedge）
      float inBody = smoothstep(0.115, 0.125, uv.y) * smoothstep(0.885, 0.875, uv.y);
      float wedgeDiag = uv.x * 0.92 + uv.y * 0.68;
      float redWedge = smoothstep(0.84, 0.848, wedgeDiag) * (1.0 - smoothstep(1.16, 1.168, wedgeDiag)) * inBody;
      col = mix(col, vermilion, redWedge * 0.94);

      // 左下群青几何色面
      float bluePlane = (1.0 - smoothstep(0.36, 0.368, uv.x)) * (1.0 - smoothstep(0.46, 0.468, uv.y)) * inBody;
      col = mix(col, cobalt, bluePlane * 0.88);

      // 木刻纸面微粒纹
      float grain = fract(sin(dot(floor(uv * vec2(170.0, 230.0)), vec2(12.9898, 78.233))) * 43758.5453);
      col += (grain - 0.5) * 0.032;

      // 顶部与底部硬边压纹封口带 + 镉黄结构线
      float crimp = clamp(smoothstep(0.115, 0.10, uv.y) + smoothstep(0.885, 0.90, uv.y), 0.0, 1.0);
      float ridge = 0.5 + 0.5 * sin(uv.x * 120.0);
      col = mix(col, vec3(0.055, 0.052, 0.068), crimp * 0.92);
      col += (ridge - 0.5) * 0.05 * crimp;

      float topRule = smoothstep(0.009, 0.002, abs(uv.y - 0.88));
      float botRule = smoothstep(0.009, 0.002, abs(uv.y - 0.12));
      col = mix(col, ochre, max(topRule, botRule) * 0.92);

      // 构成主义硬边内框
      vec2 bp = abs(uv - vec2(0.5, 0.5));
      float outerFrame = max(
        smoothstep(0.008, 0.002, abs(bp.x - 0.43)) * step(bp.y, 0.35),
        smoothstep(0.007, 0.002, abs(bp.y - 0.35)) * step(bp.x, 0.43)
      ) * inBody;
      col = mix(col, vellum, outerFrame * 0.82);

      // 抽象主义 / 至上主义中央徽章（同心圆 + 错位红盘 + 正交轴线）
      vec2 ec = vec2((uv.x - 0.5) * 1.32, uv.y - 0.57);
      float er = length(ec);
      float ringOuter = smoothstep(0.010, 0.002, abs(er - 0.155)) * inBody;
      float ringInner = smoothstep(0.007, 0.002, abs(er - 0.095)) * inBody;
      float diskCore = smoothstep(0.058, 0.052, length(ec - vec2(-0.025, 0.018))) * inBody;
      float axisH = smoothstep(0.006, 0.001, abs(ec.y)) * step(abs(ec.x), 0.24) * inBody;
      float axisV = smoothstep(0.006, 0.001, abs(ec.x)) * step(abs(ec.y), 0.22) * inBody;
      float diagBar = smoothstep(0.012, 0.003, abs(ec.x * 0.72 - ec.y * 0.72)) * step(er, 0.21) * inBody;

      col = mix(col, ochre, max(ringOuter, diagBar) * 0.92);
      col = mix(col, vellum, max(axisH, axisV) * 0.85);
      col = mix(col, vellum, ringInner * 0.9);
      col = mix(col, vermilion, diskCore * 0.95);

      // 中下部群青几何印章（带白边与朱红点）
      vec2 sealUv = vec2((uv.x - 0.5) * 0.78, uv.y - 0.335);
      float sealR = length(sealUv);
      float sealDisk = smoothstep(0.068, 0.062, sealR);
      float sealRim = smoothstep(0.008, 0.002, abs(sealR - 0.062));
      float sealDot = smoothstep(0.020, 0.014, sealR);
      col = mix(col, cobalt, sealDisk);
      col = mix(col, vellum, sealRim * 0.92);
      col = mix(col, ochre, sealDot * 0.95);

      // 克制斜向版画微光
      float phase = fract(uTime * 0.055);
      float tiltShift = uTilt.y * 0.24 - uTilt.x * 0.12;
      float diag = uv.x * 0.72 + uv.y * 0.44 + tiltShift;
      float sheen = exp(-pow(diag - phase * 1.8, 2.0) * 48.0);
      col += vellum * sheen * (0.07 + ringOuter * 0.20 + outerFrame * 0.16) * (1.0 - crimp * 0.7);

      // 指针漫反射
      vec2 specPos = vec2(0.5 + uTilt.y * 0.22, 0.52 - uTilt.x * 0.20);
      float spec = exp(-dot(uv - specPos, uv - specPos) * 5.5);
      col += vellum * spec * 0.055 * (1.0 - crimp);

      // 纸函微鼓明暗
      col += vZ * 0.16;
      float side = smoothstep(0.0, 0.28, uv.x) * (1.0 - smoothstep(0.72, 1.0, uv.x));
      col *= 0.88 + 0.16 * side;

      // 撕口光缝：蓄力时沿封口线燃起朱红-镉黄光带
      float seamDist = abs(uv.y - 0.88);
      float tensionGlow = max(uTension * 0.60, smoothstep(0.02, 0.30, uTear));
      float seamLine = exp(-seamDist * seamDist * 2200.0) * tensionGlow;
      float burstMask = smoothstep(0.12, 0.0, seamDist) * smoothstep(0.22, 0.72, uTear);
      col += mix(vermilion, ochre, 0.55) * (seamLine * 1.05 + burstMask * 0.65);

      // 边缘硬边压暗
      col *= 1.0 - clamp(d * 3.0, 0.0, 1.0) * 0.35;

      // 撕开时顶部封条沿拉链进度淡出
      float bandMask = smoothstep(0.872, 0.902, uv.y);
      float zipFade = smoothstep(0.0, 0.65, clamp(vPeel * 1.45 - uv.x * 0.45, 0.0, 1.0));
      float alpha = 1.0 - bandMask * zipFade;

      gl_FragColor = vec4(col, alpha);
    }`;

  function compile(gl, type, src) {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('shader', gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  // 静态网格数据：全模块复用，context 恢复时无需重新计算（32×44 兼顾曲面柔顺与 <16.6ms 帧预算）
  const NX = 32, NY = 44;
  let MESH_POS = null;
  let MESH_IDX = null;
  function getMesh() {
    if (MESH_POS && MESH_IDX) return { pos: MESH_POS, idx: MESH_IDX };
    const pos = new Float32Array((NX + 1) * (NY + 1) * 2);
    let p = 0;
    for (let j = 0; j <= NY; j++) {
      const y = (j / NY) * 2 - 1;
      for (let i = 0; i <= NX; i++) {
        pos[p++] = (i / NX) * 2 - 1;
        pos[p++] = y;
      }
    }
    const idx = new Uint16Array(NX * NY * 6);
    let k = 0;
    for (let j = 0; j < NY; j++) {
      for (let i = 0; i < NX; i++) {
        const a = j * (NX + 1) + i;
        idx[k++] = a; idx[k++] = a + 1; idx[k++] = a + NX + 1;
        idx[k++] = a + 1; idx[k++] = a + NX + 2; idx[k++] = a + NX + 1;
      }
    }
    MESH_POS = pos;
    MESH_IDX = idx;
    return { pos, idx };
  }

  function isStageHidden(doc) {
    if (!doc) return false;
    if (doc.hidden) return true;
    const bodyView = doc.body && doc.body.dataset ? doc.body.dataset.view : '';
    if (bodyView && bodyView !== 'home') return true;
    if (typeof doc.getElementById === 'function') {
      const homeView = doc.getElementById('view-home');
      if (homeView && (homeView.hidden || (homeView.classList && !homeView.classList.contains('is-active')))) return true;
      const resOv = doc.getElementById('resultOverlay');
      if (resOv && resOv.hidden === false) return true;
      const tenOv = doc.getElementById('tenOverlay');
      if (tenOv && tenOv.hidden === false) return true;
      const cutin = doc.getElementById('cutin');
      if (cutin && cutin.hidden === false) return true;
      const dlg = doc.getElementById('dialog');
      if (dlg && dlg.open) return true;
    }
    return false;
  }

  /* 离屏/隐藏态全局零 rAF 协调器：当主页不可见、遮罩/弹窗打开或标签页隐藏时，
     一并挂起背景星尘画布（#fx）的常驻 rAF 循环，恢复可见后无缝续画，零修改 js/app/wire.js。 */
  let fxGateInstalled = false;
  function installAmbientFxGate() {
    if (fxGateInstalled) return;
    if (typeof document === 'undefined' || typeof root.requestAnimationFrame !== 'function') return;
    if (typeof document.getElementById !== 'function' || !document.getElementById('fx')) return;
    fxGateInstalled = true;

    const nativeRAF = root.requestAnimationFrame.bind(root);
    const nativeCancelRAF = typeof root.cancelAnimationFrame === 'function'
      ? root.cancelAnimationFrame.bind(root)
      : (() => {});

    let parkedFxCb = null;
    let activeFxId = 0;
    let lastFxCb = null;
    let synthToken = -1000;
    let parkedToken = 0;
    let fxBurstUntil = 0;
    let fxNeedInitialPaint = true;

    function isAmbientFxLoop(fn) {
      if (typeof fn !== 'function' || fn.name !== 'loop') return false;
      try { return String(fn).indexOf('drawFrame') !== -1; } catch { return false; }
    }

    function shouldPauseFx() {
      if (isStageHidden(document)) return true;
      if (fxNeedInitialPaint) return false;
      return Date.now() >= fxBurstUntil;
    }

    function syncFxGate() {
      if (shouldPauseFx()) {
        if (activeFxId) {
          nativeCancelRAF(activeFxId);
          activeFxId = 0;
          if (lastFxCb && !parkedFxCb) parkedFxCb = lastFxCb;
        }
      } else if (parkedFxCb) {
        const cb = parkedFxCb;
        parkedFxCb = null;
        parkedToken = 0;
        lastFxCb = cb;
        activeFxId = nativeRAF(ts => {
          activeFxId = 0;
          fxNeedInitialPaint = false;
          cb(ts);
        });
      }
    }

    function wakeAmbientFx(ms) {
      if (isStageHidden(document)) return;
      if (ms > 0) {
        fxBurstUntil = Math.max(fxBurstUntil, Date.now() + ms);
      } else {
        fxNeedInitialPaint = true;
      }
      syncFxGate();
    }

    root.requestAnimationFrame = function gatedRAF(cb) {
      if (isAmbientFxLoop(cb)) {
        lastFxCb = cb;
        if (shouldPauseFx()) {
          parkedFxCb = cb;
          parkedToken = --synthToken;
          return parkedToken;
        }
        activeFxId = nativeRAF(ts => {
          activeFxId = 0;
          fxNeedInitialPaint = false;
          cb(ts);
        });
        return activeFxId;
      }
      return nativeRAF(cb);
    };

    root.cancelAnimationFrame = function gatedCancelRAF(id) {
      if (id && id === parkedToken) {
        parkedFxCb = null;
        lastFxCb = null;
        parkedToken = 0;
        return;
      }
      if (id && id === activeFxId) {
        activeFxId = 0;
        lastFxCb = null;
      }
      return nativeCancelRAF(id);
    };

    root.__mysticaWakeFx = wakeAmbientFx;

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) fxNeedInitialPaint = true;
      syncFxGate();
    });
    if (typeof root.addEventListener === 'function') {
      root.addEventListener('resize', () => {
        fxNeedInitialPaint = true;
        syncFxGate();
      }, { passive: true });
    }
    document.addEventListener('click', e => {
      const t = e && e.target && typeof e.target.closest === 'function'
        ? e.target.closest('#pouch, #drawOne, #drawTen')
        : null;
      if (t) wakeAmbientFx(2200);
    }, { capture: true, passive: true });
    if (typeof MutationObserver === 'function') {
      const watch = (el, attrs) => {
        if (!el) return;
        new MutationObserver(() => {
          if (!isStageHidden(document)) fxNeedInitialPaint = true;
          syncFxGate();
        }).observe(el, { attributes: true, attributeFilter: attrs });
      };
      watch(document.body, ['class', 'data-view']);
      watch(document.getElementById('view-home'), ['class', 'hidden']);
      watch(document.getElementById('resultOverlay'), ['hidden']);
      watch(document.getElementById('tenOverlay'), ['hidden']);
      watch(document.getElementById('cutin'), ['hidden']);
      const dlg = document.getElementById('dialog');
      watch(dlg, ['open']);
      if (dlg && typeof dlg.addEventListener === 'function') {
        dlg.addEventListener('close', () => {
          fxNeedInitialPaint = true;
          syncFxGate();
        });
      }
    }
  }

  installAmbientFxGate();

  function create(canvas) {
    if (!canvas || typeof canvas.getContext !== 'function') return { ok: false };
    let gl = null;
    try {
      const attrs = { antialias: true, alpha: true, premultipliedAlpha: false, depth: false, stencil: false, powerPreference: 'high-performance' };
      gl = canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs);
    } catch (e) {
      return { ok: false };
    }
    if (!gl || (gl.isContextLost && gl.isContextLost())) {
      console.warn('no-webgl');
      return { ok: false };
    }

    const { pos, idx } = getMesh();
    const pouch = (canvas.closest && canvas.closest('.pouch')) || canvas.parentElement || null;
    const doc = typeof document !== 'undefined' ? document : null;

    let vs = null, fs = null, prog = null, vbo = null, ibo = null;
    let uTime = null, uTilt = null, uTear = null, uScale = null, uTension = null;
    let ready = false;
    let contextLost = false;
    let alive = true;

    function disposeGL() {
      if (!gl || (gl.isContextLost && gl.isContextLost())) return;
      if (vbo) gl.deleteBuffer(vbo);
      if (ibo) gl.deleteBuffer(ibo);
      if (prog) gl.deleteProgram(prog);
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      vbo = ibo = prog = vs = fs = null;
    }

    function initGL() {
      if (!gl || (gl.isContextLost && gl.isContextLost())) return false;
      vs = compile(gl, gl.VERTEX_SHADER, VERT);
      fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
      if (!vs || !fs) { disposeGL(); return false; }
      prog = gl.createProgram();
      if (!prog) { disposeGL(); return false; }
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        console.warn('link', gl.getProgramInfoLog(prog));
        disposeGL();
        return false;
      }
      gl.useProgram(prog);

      vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
      ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);

      const aPos = gl.getAttribLocation(prog, 'aPos');
      if (aPos < 0) { disposeGL(); return false; }
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      uTime = gl.getUniformLocation(prog, 'uTime');
      uTilt = gl.getUniformLocation(prog, 'uTilt');
      uTear = gl.getUniformLocation(prog, 'uTear');
      uScale = gl.getUniformLocation(prog, 'uScale');
      uTension = gl.getUniformLocation(prog, 'uTension');

      gl.clearColor(0, 0, 0, 0);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      return true;
    }

    if (!initGL()) return { ok: false };
    ready = true;

    let tear = 0, scale = 1, tiltX = 0, tiltY = 0, wantX = 0, wantY = 0;
    let tension = 0, wantTension = 0;
    let raf = 0, elapsed = 0, lastNow = 0;
    let tearing = false, tearTimer = 0, tearDone = null;
    let pageVisible = !doc || !doc.hidden;
    let inView = true;

    const mql = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;

    function isReducedMotion() {
      const sys = !!(mql && mql.matches);
      const app = !!(doc && doc.body && doc.body.classList && doc.body.classList.contains('reduce-motion'));
      return sys || app;
    }

    function isHomeVisible() {
      if (!doc) return true;
      const bodyView = doc.body && doc.body.dataset ? doc.body.dataset.view : '';
      if (bodyView && bodyView !== 'home') return false;
      const homeView = typeof doc.getElementById === 'function' ? doc.getElementById('view-home') : null;
      if (homeView && (homeView.hidden || (homeView.classList && !homeView.classList.contains('is-active')))) return false;
      return true;
    }

    function isOverlayOpen() {
      if (!doc || typeof doc.getElementById !== 'function') return false;
      const resOv = doc.getElementById('resultOverlay');
      if (resOv && resOv.hidden === false) return true;
      const tenOv = doc.getElementById('tenOverlay');
      if (tenOv && tenOv.hidden === false) return true;
      const cutin = doc.getElementById('cutin');
      if (cutin && cutin.hidden === false) return true;
      const dlg = doc.getElementById('dialog');
      if (dlg && dlg.open) return true;
      return false;
    }

    function isActive() {
      return alive && ready && !contextLost && pageVisible && inView && isHomeVisible() && !isOverlayOpen();
    }

    function stopLoop() {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      lastNow = 0;
    }

    function resize() {
      if (!alive || !ready || contextLost) return false;
      const r = canvas.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const dpr = Math.min(2, root.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(r.width * dpr));
      const h = Math.max(1, Math.round(r.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      return true;
    }

    const EPS = 0.002;

    function needsAnimation() {
      const reduced = isReducedMotion();
      if (tearing) {
        if (reduced) return false;
        return !(tear >= 1 && scale <= 0.60);
      }
      if (reduced) return false;
      return Math.abs(wantX - tiltX) > EPS
        || Math.abs(wantY - tiltY) > EPS
        || Math.abs(wantTension - tension) > EPS;
    }

    function drawFrame(dt) {
      if (!alive || !ready || contextLost) return;
      if (gl.isContextLost && gl.isContextLost()) {
        handleContextLost();
        return;
      }
      const reduced = isReducedMotion();
      const step = dt > 0 ? dt * 60 : 1;
      if (reduced) {
        tiltX = 0;
        tiltY = 0;
        tension = 0;
      } else {
        const lerp = 1 - Math.pow(0.86, step);
        tiltX += (wantX - tiltX) * lerp;
        tiltY += (wantY - tiltY) * lerp;
        tension += (wantTension - tension) * (1 - Math.pow(0.78, step));
        if (Math.abs(wantX - tiltX) <= EPS) tiltX = wantX;
        if (Math.abs(wantY - tiltY) <= EPS) tiltY = wantY;
        if (Math.abs(wantTension - tension) <= EPS) tension = wantTension;
      }

      if (tearing) {
        // 两段速度曲线：蓄力段利落，撕开段加速弹飞
        const speed = tear < 0.26 ? 0.042 : 0.056;
        tear = Math.min(1, tear + speed * step);
        if (tear > 0.56) scale = Math.max(0.58, scale - 0.022 * step);
      }

      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(uTime, elapsed);
      gl.uniform2f(uTilt, reduced ? 0 : tiltX, reduced ? 0 : tiltY);
      gl.uniform1f(uTear, reduced ? 0 : tear);
      gl.uniform1f(uScale, reduced ? 1 : scale);
      gl.uniform1f(uTension, reduced ? 0 : tension);
      gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
    }

    function frame(now) {
      raf = 0;
      if (!isActive()) { lastNow = 0; return; }
      const reduced = isReducedMotion();
      const dt = lastNow ? Math.min(0.05, Math.max(0, (now - lastNow) / 1000)) : (1 / 60);
      lastNow = now;
      if (!reduced) elapsed += dt;

      drawFrame(dt);

      if (needsAnimation()) {
        raf = requestAnimationFrame(frame);
      } else {
        lastNow = 0;
      }
    }

    function startLoop() {
      if (!isActive()) return;
      if (!needsAnimation()) {
        stopLoop();
        drawFrame(0);
        return;
      }
      if (!raf) {
        lastNow = 0;
        raf = requestAnimationFrame(frame);
      }
    }

    function syncActivity() {
      if (isActive()) {
        resize();
        if (needsAnimation()) {
          startLoop();
        } else {
          stopLoop();
          if (isReducedMotion()) {
            wantX = 0;
            wantY = 0;
            wantTension = 0;
            tension = 0;
          }
          drawFrame(0);
        }
      } else {
        stopLoop();
        wantX = 0;
        wantY = 0;
        tiltX = 0;
        tiltY = 0;
        wantTension = 0;
        tension = 0;
      }
    }

    function flushTearDone() {
      if (tearTimer) {
        clearTimeout(tearTimer);
        tearTimer = 0;
      }
      const cb = tearDone;
      tearDone = null;
      tearing = false;
      tear = 0;
      scale = 1;
      tension = 0;
      wantTension = 0;
      if (cb) cb();
    }

    function handleContextLost(e) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      if (contextLost) return;
      contextLost = true;
      ready = false;
      stopLoop();
      if (pouch) {
        pouch.classList.remove('has-3d');
        pouch.dataset.gl = 'lost';
      }
      if (tearing || tearDone) flushTearDone();
    }

    function handleContextRestored() {
      if (!alive) return;
      if (initGL()) {
        contextLost = false;
        ready = true;
        tearing = false;
        tear = 0;
        scale = 1;
        tension = 0;
        wantTension = 0;
        if (pouch) {
          pouch.classList.add('has-3d');
          pouch.dataset.gl = 'ok';
        }
        syncActivity();
      } else {
        contextLost = true;
        ready = false;
        if (pouch) {
          pouch.classList.remove('has-3d');
          pouch.dataset.gl = 'fallback';
        }
      }
    }

    function onResize() {
      if (!isActive()) return;
      if (resize() && !raf) drawFrame(0);
    }

    function onVisibilityChange() {
      pageVisible = !doc || !doc.hidden;
      syncActivity();
    }

    function onMotionChange() {
      syncActivity();
    }

    function onPouchDown() {
      if (!isActive() || isReducedMotion() || tearing) return;
      wantTension = 0.85;
      startLoop();
    }

    function onPouchRelease() {
      wantTension = 0;
      if (isActive() && !isReducedMotion()) startLoop();
    }

    canvas.addEventListener('webglcontextlost', handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', handleContextRestored, false);
    root.addEventListener('resize', onResize, { passive: true });
    if (doc) {
      doc.addEventListener('visibilitychange', onVisibilityChange);
    }
    if (pouch && typeof pouch.addEventListener === 'function') {
      pouch.addEventListener('pointerdown', onPouchDown, { passive: true });
      pouch.addEventListener('pointerup', onPouchRelease, { passive: true });
      pouch.addEventListener('pointercancel', onPouchRelease, { passive: true });
      pouch.addEventListener('pointerleave', onPouchRelease, { passive: true });
    }
    if (mql) {
      if (typeof mql.addEventListener === 'function') mql.addEventListener('change', onMotionChange);
      else if (typeof mql.addListener === 'function') mql.addListener(onMotionChange);
    }

    let resizeObs = null;
    if (typeof ResizeObserver === 'function') {
      resizeObs = new ResizeObserver(onResize);
      resizeObs.observe(canvas);
    }

    let interObs = null;
    if (typeof IntersectionObserver === 'function') {
      interObs = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.target === canvas) {
            inView = entry.isIntersecting;
            syncActivity();
          }
        }
      });
      interObs.observe(canvas);
    }

    // 监听主页激活态、遮罩层、弹窗与 reduce-motion 变化：隐藏即停帧，恢复即续画
    const mutObservers = [];
    let dlgEl = null;
    if (doc && typeof MutationObserver === 'function') {
      const watch = (el, attrs) => {
        if (!el) return;
        const mo = new MutationObserver(syncActivity);
        mo.observe(el, { attributes: true, attributeFilter: attrs });
        mutObservers.push(mo);
      };
      watch(doc.body, ['class', 'data-view']);
      if (typeof doc.getElementById === 'function') {
        watch(doc.getElementById('view-home'), ['class', 'hidden']);
        watch(doc.getElementById('resultOverlay'), ['hidden']);
        watch(doc.getElementById('tenOverlay'), ['hidden']);
        watch(doc.getElementById('cutin'), ['hidden']);
        dlgEl = doc.getElementById('dialog');
        watch(dlgEl, ['open']);
        if (dlgEl && typeof dlgEl.addEventListener === 'function') {
          dlgEl.addEventListener('close', syncActivity);
        }
      }
    }

    syncActivity();

    return {
      get ok() { return alive && ready && !contextLost; },
      get paused() { return !raf; },
      get active() { return isActive(); },
      setTilt(x, y) {
        if (!isActive() || isReducedMotion()) return;
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        wantX = Math.max(-1, Math.min(1, x));
        wantY = Math.max(-1, Math.min(1, y));
        startLoop();
      },
      tear(done) {
        if (typeof root.__mysticaWakeFx === 'function') root.__mysticaWakeFx(2200);

        if (!alive || !ready || contextLost) {
          if (done) done();
          return;
        }
        if (tearing) return;
        tearing = true;
        wantTension = 0;
        tearDone = typeof done === 'function' ? done : null;

        const reduced = isReducedMotion();
        if (!reduced) {
          startLoop();
        } else if (isActive()) {
          drawFrame(0);
        }

        clearTimeout(tearTimer);
        tearTimer = setTimeout(() => {
          tearTimer = 0;
          const cb = tearDone;
          tearDone = null;
          if (cb) cb();
        }, reduced ? 110 : 420);
      },
      reset() {
        if (tearTimer) {
          clearTimeout(tearTimer);
          tearTimer = 0;
        }
        tearDone = null;
        tearing = false;
        tear = 0;
        scale = 1;
        tension = 0;
        wantTension = 0;
        stopLoop();
        syncActivity();
      },
      destroy() {
        if (!alive) return;
        alive = false;
        ready = false;
        stopLoop();
        if (tearTimer) {
          clearTimeout(tearTimer);
          tearTimer = 0;
        }
        tearDone = null;
        canvas.removeEventListener('webglcontextlost', handleContextLost, false);
        canvas.removeEventListener('webglcontextrestored', handleContextRestored, false);
        root.removeEventListener('resize', onResize);
        if (doc) {
          doc.removeEventListener('visibilitychange', onVisibilityChange);
        }
        if (pouch && typeof pouch.removeEventListener === 'function') {
          pouch.removeEventListener('pointerdown', onPouchDown);
          pouch.removeEventListener('pointerup', onPouchRelease);
          pouch.removeEventListener('pointercancel', onPouchRelease);
          pouch.removeEventListener('pointerleave', onPouchRelease);
        }
        if (dlgEl && typeof dlgEl.removeEventListener === 'function') {
          dlgEl.removeEventListener('close', syncActivity);
        }
        if (mql) {
          if (typeof mql.removeEventListener === 'function') mql.removeEventListener('change', onMotionChange);
          else if (typeof mql.removeListener === 'function') mql.removeListener(onMotionChange);
        }
        if (resizeObs) { resizeObs.disconnect(); resizeObs = null; }
        if (interObs) { interObs.disconnect(); interObs = null; }
        for (const mo of mutObservers) mo.disconnect();
        mutObservers.length = 0;
        disposeGL();
        if (pouch) {
          pouch.classList.remove('has-3d');
          delete pouch.dataset.gl;
        }
      },
    };
  }

  root.MysticaPack3D = { create };
})(typeof window !== 'undefined' ? window : globalThis);
