/* WebGL 糖纸卡包：程序化网格 + 片元着色，无任何贴图资源。
   提供 create(canvas) → { ok, setTilt, tear, destroy }；失败时返回 { ok:false }，由 CSS 卡包兜底。 */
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
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('shader', gl.getShaderInfoLog(sh));
      return null;
    }
    return sh;
  }

  function create(canvas) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false });
    if (!gl) { console.warn('no-webgl'); return { ok: false }; }
    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return { ok: false };
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('link', gl.getProgramInfoLog(prog));
      return { ok: false };
    }
    gl.useProgram(prog);

    // 网格
    const NX = 40, NY = 56;
    const pos = [];
    const idx = [];
    for (let j = 0; j <= NY; j++) {
      for (let i = 0; i <= NX; i++) {
        pos.push((i / NX) * 2 - 1, (j / NY) * 2 - 1);
      }
    }
    for (let j = 0; j < NY; j++) {
      for (let i = 0; i < NX; i++) {
        const a = j * (NX + 1) + i;
        idx.push(a, a + 1, a + NX + 1, a + 1, a + NX + 2, a + NX + 1);
      }
    }
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.STATIC_DRAW);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);

    const aPos = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uTime = gl.getUniformLocation(prog, 'uTime');
    const uTilt = gl.getUniformLocation(prog, 'uTilt');
    const uTear = gl.getUniformLocation(prog, 'uTear');
    const uScale = gl.getUniformLocation(prog, 'uScale');

    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    let tear = 0, scale = 1, tiltX = 0, tiltY = 0, wantX = 0, wantY = 0;
    let raf = 0, t0 = performance.now(), alive = true;
    let tearing = false;

    function resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(r.width * dpr));
      const h = Math.max(1, Math.round(r.height * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, canvas.width, canvas.height);
    }

    function frame(now) {
      if (!alive) return;
      resize();
      const t = (now - t0) / 1000;
      tiltX += (wantX - tiltX) * 0.08;
      tiltY += (wantY - tiltY) * 0.08;

      if (tearing) {
        tear = Math.min(1, tear + 0.045);
        if (tear > 0.55) scale = Math.max(0.55, scale - 0.02);
      }

      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(uTime, t);
      gl.uniform2f(uTilt, tiltX + Math.sin(t * 0.9) * 0.12, tiltY + Math.cos(t * 0.7) * 0.10);
      gl.uniform1f(uTear, tear);
      gl.uniform1f(uScale, scale);
      gl.drawElements(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0);
      if (!(tearing && tear >= 1 && scale <= 0.56)) raf = requestAnimationFrame(frame);
    }
    resize();
    raf = requestAnimationFrame(frame);

    return {
      ok: true,
      setTilt(x, y) { wantX = Math.max(-1, Math.min(1, x)); wantY = Math.max(-1, Math.min(1, y)); },
      tear(done) {
        if (tearing) return;
        tearing = true;
        setTimeout(() => { if (done) done(); }, 420);
      },
      reset() {
        tearing = false; tear = 0; scale = 1;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(frame);
      },
      destroy() { alive = false; cancelAnimationFrame(raf); },
    };
  }

  root.MysticaPack3D = { create };
})(window);
