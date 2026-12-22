/* WebGL 糖纸卡包：程序化网格 + 片元着色，无任何贴图资源。
   提供 create(canvas) → { ok, setTilt, tear, reset, pause, resume, renderOnce, destroy }；失败时返回 { ok:false }，由 CSS 卡包兜底。 */
(function (root) {
  'use strict';

  const VERT = `
    precision highp float;
    attribute vec2 aPos;
    varying vec2 vUv;
    varying float vZ;
    uniform vec2 uTilt;
    uniform float uTear;
    uniform float uScale;

    void main() {
      vUv = aPos * 0.5 + 0.5;
      float u = vUv.x, v = vUv.y;

      // 枕形鼓起
      float puff = sin(3.14159 * u) * sin(3.14159 * v);
      float z = puff * 0.20;

      // 两端封口压平 + 棱线起伏
      float crimp = clamp(smoothstep(0.12, 0.0, v) + smoothstep(0.88, 1.0, v), 0.0, 1.0);
      z *= (1.0 - 0.92 * crimp);
      z += sin(u * 140.0) * 0.010 * crimp;

      // 撕开：顶部一带飞出去
      float band = smoothstep(0.87, 1.0, v);
      float t = uTear * uTear;
      vec2 p = aPos;
      p.y += band * t * 1.15;
      p.x += band * t * 0.6 * (v - 0.87) * 2.0;

      p *= uScale;

      // 固定微倾 + 鼠标视差
      float ang = -0.075 + uTilt.y * 0.05;
      float cs = cos(ang), sn = sin(ang);
      p = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs);
      p.x += uTilt.y * 0.04 * aPos.y;
      p.y -= uTilt.x * 0.04 * aPos.x;

      vZ = z;
      gl_Position = vec4(p.x * 0.80, p.y * 0.92, z * 0.6, 1.0);
    }`;

  const FRAG = `
    precision highp float;
    varying vec2 vUv;
    varying float vZ;
    uniform float uTime;
    uniform float uTear;

    void main() {
      vec2 uv = vUv;

      // 圆角矩形的 SDF
      vec2 p = abs(uv - 0.5) * 2.0;
      float r = 0.12;
      vec2 q = max(p - (1.0 - r), 0.0);
      float d = length(q) - r;
      if (d > 0.0) discard;

      // 底色
      vec3 top = vec3(0.60, 0.52, 0.90);
      vec3 mid = vec3(0.34, 0.26, 0.66);
      vec3 bot = vec3(0.52, 0.40, 0.82);
      vec3 col = mix(top, mid, smoothstep(0.0, 0.55, uv.y));
      col = mix(col, bot, smoothstep(0.55, 1.0, uv.y));

      // 封口带：深色 + 竖向棱线
      float crimp = clamp(smoothstep(0.13, 0.10, uv.y) + smoothstep(0.87, 0.90, uv.y), 0.0, 1.0);
      float ridge = 0.5 + 0.5 * sin(uv.x * 170.0);
      col = mix(col, vec3(0.13, 0.10, 0.30), crimp * 0.92);
      col += (ridge - 0.5) * 0.20 * crimp;

      // 斜向流光
      float phase = fract(uTime * 0.10);
      float band = exp(-pow((uv.x * 0.75 + uv.y * 0.45 - phase * 1.7), 2.0) * 55.0);
      col += band * 0.28;

      // 星点：稀疏，只在中段
      vec2 cell = floor(uv * vec2(38.0, 52.0));
      float sp = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
      float sparkMask = smoothstep(0.20, 0.36, uv.y) * smoothstep(0.80, 0.64, uv.y)
                      * smoothstep(0.12, 0.28, uv.x) * smoothstep(0.88, 0.72, uv.x);
      col += step(0.997, sp) * 0.35 * sparkMask;

      // 鼓起体积 + 左右明暗 + 封口内侧窄高光
      col += vZ * 0.22;
      float side = smoothstep(0.0, 0.34, uv.x) * (1.0 - smoothstep(0.66, 1.0, uv.x));
      col *= 0.84 + 0.26 * side;
      col += smoothstep(0.030, 0.0, abs(uv.y - 0.135)) * 0.10;
      col += smoothstep(0.030, 0.0, abs(uv.y - 0.865)) * 0.10;

      // 边缘压暗
      col *= 1.0 - clamp(d * 2.4, 0.0, 1.0) * 0.42;

      // 撕开时顶部淡出
      float bandMask = smoothstep(0.87, 1.0, uv.y);
      float alpha = 1.0 - bandMask * smoothstep(0.15, 0.75, uTear);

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

  // 静态网格数据：全模块复用，context 恢复时无需重新计算
  const NX = 40, NY = 56;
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

  function create(canvas) {
    if (!canvas || typeof canvas.getContext !== 'function') return { ok: false };
    let gl = null;
    try {
      const attrs = { antialias: true, alpha: true, premultipliedAlpha: false };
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

    let vs = null, fs = null, prog = null, vbo = null, ibo = null;
    let uTime = null, uTilt = null, uTear = null, uScale = null;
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

      gl.clearColor(0, 0, 0, 0);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      viewportW = 0;
      viewportH = 0;
      return true;
    }

    let viewportW = 0, viewportH = 0;
    if (!initGL()) return { ok: false };
    ready = true;

    let tear = 0, scale = 1, tiltX = 0, tiltY = 0, wantX = 0, wantY = 0;
    let raf = 0, elapsed = 0, lastNow = 0;
    let tearing = false, tearTimer = 0, tearDone = null;
    let paused = false;
    let pageVisible = typeof document === 'undefined' ? true : !document.hidden;
    let inView = true;

    const mql = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;
    let reducedMotion = !!(mql && mql.matches);

    function isReducedMotion() {
      return reducedMotion || Boolean(
        typeof document !== 'undefined'
        && document.body
        && document.body.classList
        && document.body.classList.contains('reduce-motion')
      );
    }

    function isActive() {
      return alive && ready && !contextLost && pageVisible && inView && (!paused || tearing);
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
      if (canvas.width !== w || canvas.height !== h || viewportW !== w || viewportH !== h) {
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        gl.viewport(0, 0, w, h);
        viewportW = w;
        viewportH = h;
      }
      return true;
    }

    function drawFrame(dt) {
      if (!alive || !ready || contextLost) return;
      if (gl.isContextLost && gl.isContextLost()) {
        handleContextLost();
        return;
      }
      const reduced = isReducedMotion();
      const step = dt > 0 ? dt * 60 : 1;
      const lerp = 1 - Math.pow(0.92, step);
      tiltX += (wantX - tiltX) * lerp;
      tiltY += (wantY - tiltY) * lerp;

      if (tearing) {
        tear = Math.min(1, tear + 0.045 * step);
        if (tear > 0.55) scale = Math.max(0.55, scale - 0.02 * step);
      }

      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(uTime, elapsed);
      const idleX = reduced ? 0 : Math.sin(elapsed * 0.9) * 0.12;
      const idleY = reduced ? 0 : Math.cos(elapsed * 0.7) * 0.10;
      gl.uniform2f(uTilt, tiltX + idleX, tiltY + idleY);
      gl.uniform1f(uTear, tear);
      gl.uniform1f(uScale, scale);
      gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
    }

    function frame(now) {
      raf = 0;
      if (!isActive()) { lastNow = 0; return; }
      const reduced = isReducedMotion();
      const dt = lastNow ? Math.min(0.05, Math.max(0, (now - lastNow) / 1000)) : 0;
      lastNow = now;
      if (!reduced) elapsed += dt;

      drawFrame(dt);

      const tearFinished = tearing && tear >= 1 && scale <= 0.56;
      if (!tearFinished && (!reduced || tearing)) {
        raf = requestAnimationFrame(frame);
      } else {
        lastNow = 0;
      }
    }

    function startLoop() {
      if (!isActive()) return;
      if (isReducedMotion() && !tearing) {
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
        startLoop();
      } else {
        stopLoop();
        wantX = 0;
        wantY = 0;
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
        if (pouch) {
          pouch.classList.add('has-3d');
          pouch.dataset.gl = 'ok';
        }
        if (isActive()) {
          resize();
          startLoop();
        }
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
      if (resize() && isReducedMotion() && !tearing) drawFrame(0);
    }

    function onVisibilityChange() {
      pageVisible = !document.hidden;
      syncActivity();
    }

    function onMotionChange(e) {
      reducedMotion = !!(e && e.matches);
      if (isReducedMotion() && !tearing) {
        stopLoop();
        wantX = 0;
        wantY = 0;
        if (isActive()) drawFrame(0);
      } else {
        syncActivity();
      }
    }

    canvas.addEventListener('webglcontextlost', handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', handleContextRestored, false);
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    if (mql) {
      if (typeof mql.addEventListener === 'function') mql.addEventListener('change', onMotionChange);
      else if (typeof mql.addListener === 'function') mql.addListener(onMotionChange);
    }

    let resizeObs = null;
    if (typeof ResizeObserver === 'function') {
      resizeObs = new ResizeObserver(onResize);
      resizeObs.observe(canvas);
    } else if (typeof root.addEventListener === 'function') {
      root.addEventListener('resize', onResize, { passive: true });
    }

    let interObs = null;
    if (typeof IntersectionObserver === 'function') {
      interObs = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.target === canvas && inView !== entry.isIntersecting) {
            inView = entry.isIntersecting;
            syncActivity();
          }
        }
      });
      interObs.observe(canvas);
    }

    resize();
    startLoop();

    return {
      get ok() { return alive && ready && !contextLost; },
      setTilt(x, y) {
        if (!isActive() || isReducedMotion()) return;
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        wantX = Math.max(-1, Math.min(1, x));
        wantY = Math.max(-1, Math.min(1, y));
      },
      pause() {
        paused = true;
        stopLoop();
        wantX = 0;
        wantY = 0;
      },
      resume() {
        const wasPaused = paused;
        paused = false;
        if (!inView && alive && ready && !contextLost) {
          const r = canvas.getBoundingClientRect();
          const vh = root.innerHeight || Infinity;
          if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh) {
            inView = true;
          }
        }
        if (wasPaused || !raf) syncActivity();
      },
      renderOnce() {
        if (!alive || !ready || contextLost) return;
        if (!resize()) return;
        drawFrame(0);
      },
      tear(done) {
        if (!alive || !ready || contextLost) {
          if (done) done();
          return;
        }
        if (tearing) return;
        tearing = true;
        tearDone = typeof done === 'function' ? done : null;
        startLoop();
        clearTimeout(tearTimer);
        tearTimer = setTimeout(() => {
          tearTimer = 0;
          const cb = tearDone;
          tearDone = null;
          if (cb) cb();
        }, 420);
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
        stopLoop();
        if (isActive()) {
          resize();
          startLoop();
        }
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
        if (!resizeObs && typeof root.removeEventListener === 'function') {
          root.removeEventListener('resize', onResize);
        }
        if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
          document.removeEventListener('visibilitychange', onVisibilityChange);
        }
        if (mql) {
          if (typeof mql.removeEventListener === 'function') mql.removeEventListener('change', onMotionChange);
          else if (typeof mql.removeListener === 'function') mql.removeListener(onMotionChange);
        }
        if (resizeObs) { resizeObs.disconnect(); resizeObs = null; }
        if (interObs) { interObs.disconnect(); interObs = null; }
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
