/* WebGL 糖纸卡包：程序化网格 + 箔纸高光 + 两段式蓄力撕开着色器，无任何贴图资源。
   提供 create(canvas) → { ok, paused, setTilt, tear, reset, destroy }；失败时返回 { ok:false }，由 CSS 卡包兜底。
   画布不可见（离屏 / 切出主页 / 遮罩或弹窗打开 / 页面隐藏）时自动暂停 60fps 循环，回到可见后无缝恢复。 */
((root) => {
  const VERT = `
    precision highp float;
    attribute vec2 aPos;
    varying vec2 vUv;
    varying float vZ;
    varying float vPeel;
    varying float vZip;
    varying float vCurl;
    uniform float uTime;
    uniform vec2 uTilt;
    uniform float uTear;
    uniform float uScale;
    uniform float uTension;

    void main() {
      // 将画布网格映射为带外沿阴影留白的卡包局部 UV（packUv ∈ [0,1] 对应卡包本体）
      vec2 packUv = aPos / vec2(0.87, 0.91) * 0.5 + 0.5;
      vUv = packUv;
      float u = clamp(packUv.x, 0.0, 1.0);
      float v = clamp(packUv.y, 0.0, 1.0);

      // 主体枕形鼓起：边缘向热压侧缝与上下压褶收束，中心丰盈饱满
      float vBody = clamp((v - 0.115) / 0.77, 0.0, 1.0);
      float sx = pow(max(sin(3.14159265 * u), 0.0001), 0.72);
      float sy = pow(max(sin(3.14159265 * vBody), 0.0001), 0.78);
      float sidePinch = smoothstep(0.0, 0.075, u) * smoothstep(1.0, 0.925, u);
      float breath = 1.0 + sin(uTime * 1.35) * 0.022;
      float puff = sx * sy * sidePinch * breath;
      float z = puff * 0.25;

      // 顶部与底部热压鳍边压平 + 锯齿棱线微起伏
      float crimpTop = smoothstep(0.868, 0.896, v);
      float crimpBot = smoothstep(0.132, 0.104, v);
      float crimp = clamp(crimpTop + crimpBot, 0.0, 1.0);
      z *= (1.0 - 0.94 * crimp);
      z += sin(u * 158.0) * 0.013 * crimp;

      // 两侧斜切热压封边微折起
      float sideBevel = 1.0 - sidePinch;
      z += sideBevel * 0.012 * (1.0 - crimp);

      // 两段式撕包：0..0.26 为蓄力绷紧，0.26..1.0 为自左向右的拉链式卷曲剥离
      float coil = max(uTension, smoothstep(0.0, 0.26, uTear) * (1.0 - smoothstep(0.26, 0.44, uTear)));
      float peelRaw = clamp((uTear - 0.24) / 0.76, 0.0, 1.0);
      float zip = smoothstep(0.0, 1.0, clamp(peelRaw * 1.52 - u * 0.52, 0.0, 1.0));
      float zipEase = zip * zip * (3.0 - 2.0 * zip);

      float band = smoothstep(0.866, 0.888, packUv.y);
      vec2 p = aPos;

      // 蓄力段：垂直微压紧、横向微撑开，撕裂线处细密蓄力震颤
      p.y *= (1.0 - coil * 0.036);
      p.x *= (1.0 + coil * 0.016);
      float seamProximity = exp(-pow((v - 0.878) * 14.0, 2.0));
      float seamJitter = sin(u * 48.0 + uTear * 92.0) * 0.009 * coil * seamProximity;
      p.y += seamJitter;
      z += coil * 0.028 * puff;

      // 剥离段：顶部封口带自左向右真实向后上方卷曲剥离（完整保留在画布视野内，不裁切锯齿边）
      float stripFrac = clamp((packUv.y - 0.882) / 0.118, 0.0, 1.0);
      float curlAmt = band * zipEase;
      float curlAngle = curlAmt * (1.15 + stripFrac * 1.65);
      float curlLiftY = sin(curlAngle) * 0.045 + curlAmt * (0.095 + stripFrac * 0.065);
      float curlShiftX = curlAmt * (0.14 + stripFrac * 0.18) + (1.0 - cos(curlAngle)) * 0.05;
      float curlDepthZ = sin(curlAngle) * 0.24 + curlAmt * 0.15;

      p.y += curlLiftY;
      p.x += curlShiftX;
      z += curlDepthZ;

      // 撕开后主体略微向内舒展微仰
      float bodyOpen = (1.0 - band) * smoothstep(0.28, 0.85, uTear);
      z += bodyOpen * 0.035 * smoothstep(0.60, 0.88, v);

      p *= uScale;

      // 固定典雅微倾 + 指针 3D 视差倾斜与呼吸微摆
      float idleRock = sin(uTime * 0.85) * 0.008;
      float ang = -0.068 + uTilt.y * 0.052 + idleRock;
      float cs = cos(ang), sn = sin(ang);
      p = vec2(p.x * cs - p.y * sn, p.x * sn + p.y * cs);

      // 3D 倾斜透视位移：随 uTilt 产生真实前后景深
      float tiltZ = (uTilt.y * aPos.x * 0.18 - uTilt.x * aPos.y * 0.16);
      float z3d = z + tiltZ;
      p.x += uTilt.y * 0.036 * aPos.y;
      p.y -= uTilt.x * 0.036 * aPos.x;

      vZ = z;
      vPeel = peelRaw;
      vZip = zipEase;
      vCurl = curlAmt * stripFrac;

      float persp = 1.0 - z3d * 0.28;
      gl_Position = vec4(p.x * 0.91, p.y * 0.95, -z3d * 0.20, persp);
    }`;

  const FRAG = `
    precision highp float;
    varying vec2 vUv;
    varying float vZ;
    varying float vPeel;
    varying float vZip;
    varying float vCurl;
    uniform float uTime;
    uniform float uTear;
    uniform vec2 uTilt;
    uniform float uTension;

    // 卡包外轮廓 SDF（含上下锯齿压褶与左右撕口 V 型缺口）
    float packSdf(vec2 uv) {
      vec2 p = abs(uv - 0.5) * 2.0;
      // 顶部与底部精细锯齿封口边
      float tooth = abs(fract(uv.x * 26.0) - 0.5) * 0.022;
      float topBotMask = smoothstep(0.78, 0.96, p.y);
      float maxY = 1.0 - tooth * topBotMask;

      float r = 0.048;
      vec2 halfExt = vec2(1.0, maxY);
      vec2 q = max(p - (halfExt - r), 0.0);
      float d = length(q) - r;

      // 左右两侧撕口处 V 型起撕缺口（v = 0.878）
      float notchY = abs(uv.y - 0.878);
      float notchDepth = max(0.0, 0.028 - notchY * 1.45);
      float sideMask = smoothstep(0.86, 0.995, p.x);
      d += notchDepth * sideMask;
      return d;
    }

    // 徽章与浮雕高度场：返回 (height, goldMask, waxMask, rimMask)
    vec4 reliefSample(vec2 uv) {
      float inBody = smoothstep(0.125, 0.145, uv.y) * smoothstep(0.875, 0.855, uv.y);
      vec2 bp = abs(uv - vec2(0.5, 0.5));

      // 香槟金双线花丝内框与四角菱花铆钉
      float outerFrame = max(
        smoothstep(0.0068, 0.0012, abs(bp.x - 0.405)) * step(bp.y, 0.342),
        smoothstep(0.0056, 0.0010, abs(bp.y - 0.342)) * step(bp.x, 0.405)
      );
      float innerFrame = max(
        smoothstep(0.0042, 0.0009, abs(bp.x - 0.372)) * step(bp.y, 0.310),
        smoothstep(0.0036, 0.0008, abs(bp.y - 0.310)) * step(bp.x, 0.372)
      );
      // 四角装饰星钉与花丝拐角
      vec2 cornerP = bp - vec2(0.372, 0.310);
      float cornerRivet = smoothstep(0.015, 0.006, length(cornerP));
      float cornerDiamond = smoothstep(0.026, 0.014, abs(cornerP.x) + abs(cornerP.y))
                          * (1.0 - smoothstep(0.016, 0.008, abs(cornerP.x) + abs(cornerP.y)));

      // 上下封口鎏金压线
      float topRule = smoothstep(0.0062, 0.0012, abs(uv.y - 0.876));
      float botRule = smoothstep(0.0062, 0.0012, abs(uv.y - 0.124));

      // 中央浮雕星盘罗经与档案徽章（按 214×288 纵横比校正为正圆，位于 v = 0.605）
      vec2 ec = vec2((uv.x - 0.5) * 0.76, uv.y - 0.605);
      vec2 dc = abs(ec);
      float eR = length(ec);
      float eAng = atan(ec.y, ec.x);

      float ringOuter = smoothstep(0.0052, 0.0010, abs(eR - 0.148));
      float ringMid   = smoothstep(0.0036, 0.0008, abs(eR - 0.122));
      float ringInner = smoothstep(0.0046, 0.0009, abs(eR - 0.078));
      // 十二宫刻度与八芒星芒
      float ticks = smoothstep(0.945, 0.990, abs(cos(eAng * 6.0))) * step(0.124, eR) * step(eR, 0.146);
      float star8 = smoothstep(0.0052, 0.0009, abs(cos(eAng * 4.0) * eR)) * smoothstep(0.142, 0.016, eR);
      float d1 = smoothstep(0.0050, 0.0009, abs(dc.x + dc.y - 0.168));
      float d2 = smoothstep(0.0038, 0.0008, abs(dc.x + dc.y - 0.126));
      float coreSun = smoothstep(0.024, 0.014, eR);

      float emblem = max(
        max(max(d1, d2 * 0.65), max(ringOuter * 0.92, ringMid * 0.60)),
        max(max(ringInner * 0.94, ticks * 0.78), max(star8 * 0.72, coreSun * 0.90))
      ) * inBody;

      // 立体凸起的中下部火漆/鎏金典藏圆章（v = 0.345）
      vec2 sealUv = vec2((uv.x - 0.5) * 0.76, uv.y - 0.345);
      float sealR = length(sealUv);
      float sealAng = atan(sealUv.y, sealUv.x);
      float sealWobble = 0.0036 * sin(sealAng * 7.0) + 0.0016 * cos(sealAng * 13.0);
      float sealEdge = 0.070 + sealWobble;
      float sealDisk = smoothstep(sealEdge + 0.004, sealEdge - 0.004, sealR);
      // 外圈凸起鎏金章环 + 内圈凹刻 + 中央星印
      float sealOuterRim = smoothstep(0.009, 0.002, abs(sealR - (sealEdge - 0.011))) * sealDisk;
      float sealInnerStar = smoothstep(0.005, 0.001, abs(sin(sealAng * 4.0) * sealR)) * smoothstep(0.040, 0.008, sealR) * sealDisk;
      float sealCenter = smoothstep(0.016, 0.007, sealR);
      float sealDome = smoothstep(sealEdge, 0.012, sealR) * 0.68 + sealOuterRim * 0.45 + sealCenter * 0.35;

      float frameGold = max(
        max(outerFrame * 0.94, innerFrame * 0.66),
        max(max(cornerRivet * 0.98, cornerDiamond * 0.74), max(topRule, botRule) * 0.86)
      ) * inBody;
      float goldMask = clamp(max(frameGold, emblem), 0.0, 1.0);
      float height = goldMask * 0.42 + sealDome * 0.95;
      float sealRimMask = clamp(sealOuterRim * 0.88 + sealInnerStar * 0.58 + sealCenter * 0.68, 0.0, 1.0);
      return vec4(height, goldMask, sealDisk, sealRimMask);
    }

    void main() {
      vec2 uv = vUv;
      float d = packSdf(uv);

      // 撕开时：干净裁切包体与卷起撕条之间的拉伸网格，形成清晰物理撕缝
      float seamGapBand = step(0.864, uv.y) * step(uv.y, 0.890);
      float seamOpened = smoothstep(0.03, 0.16, vZip);
      if (seamGapBand * seamOpened > 0.35) discard;

      // 撕开后顶部封口带沿拉链进度缓缓淡出
      float bandMask = smoothstep(0.884, 0.896, uv.y);
      float zipFade = smoothstep(0.55, 1.0, clamp(vPeel * 1.38 - clamp(uv.x, 0.0, 1.0) * 0.38, 0.0, 1.0));
      float tearAlpha = 1.0 - bandMask * zipFade;
      if (tearAlpha <= 0.01) discard;

      // 柔和贴地接触阴影：在轮廓外围绘制随倾斜与撕开响应的暖金灰阴影
      vec2 shadowOffset = vec2(-0.024 - uTilt.y * 0.018, 0.028 + uTilt.x * 0.016);
      float dShadow = packSdf(uv + shadowOffset);
      float contactShadow = smoothstep(0.115, -0.008, dShadow) * (1.0 - smoothstep(-0.006, 0.006, d));
      float tightShadow = smoothstep(0.032, -0.004, dShadow) * (1.0 - smoothstep(-0.004, 0.004, d));
      float shadowAlpha = (contactShadow * 0.145 + tightShadow * 0.135) * (1.0 - smoothstep(0.45, 0.95, uTear)) * tearAlpha;

      // 抗锯齿外轮廓蒙版
      float edgeMask = smoothstep(0.007, -0.005, d);
      if (edgeMask <= 0.001) {
        if (shadowAlpha <= 0.002) discard;
        vec3 shadowCol = vec3(0.44, 0.33, 0.17);
        gl_FragColor = vec4(shadowCol, shadowAlpha);
        return;
      }

      // ── 1. 明亮雪花石膏 / 象牙亚麻基底（#faf6ee → #f8f4eb → #efe7d6） ──
      vec3 topCol = vec3(0.986, 0.974, 0.946);
      vec3 midCol = vec3(0.973, 0.957, 0.922);
      vec3 botCol = vec3(0.937, 0.906, 0.839);
      vec3 baseCol = mix(topCol, midCol, smoothstep(0.0, 0.48, uv.y));
      baseCol = mix(baseCol, botCol, smoothstep(0.48, 1.0, uv.y));

      // 细腻棉浆雪花石膏纸纹与亚麻织纹
      float grain = fract(sin(dot(floor(uv * vec2(220.0, 290.0)), vec2(12.9898, 78.233))) * 43758.5453);
      float fineGrain = fract(sin(dot(floor(uv * vec2(96.0, 128.0)), vec2(39.346, 11.135))) * 24634.6345);
      float linenX = sin(uv.x * 360.0);
      float linenY = sin(uv.y * 360.0);
      float weave = (linenX * linenY) * 0.0048 + (linenX + linenY) * 0.0018;
      baseCol += (grain - 0.5) * 0.014 + (fineGrain - 0.5) * 0.008 + weave;

      // ── 2. 顶部与底部香槟金热压锯齿封口带 & 两侧斜切热压侧缝 ──
      float crimpTop = smoothstep(0.874, 0.892, uv.y);
      float crimpBot = smoothstep(0.126, 0.108, uv.y);
      float crimp = clamp(crimpTop + crimpBot, 0.0, 1.0);
      float ridgePhase = uv.x * 158.0;
      float ridge = 0.5 + 0.5 * sin(ridgePhase);
      float ridgeDeriv = cos(ridgePhase);

      // 压褶处呈更温润的拉丝香槟金箔质感
      vec3 crimpFoil = vec3(0.928, 0.874, 0.754);
      baseCol = mix(baseCol, crimpFoil, crimp * 0.84);
      // 封口沟槽微暗线
      float heatGroove = exp(-pow((uv.y - 0.876) * 95.0, 2.0)) + exp(-pow((uv.y - 0.124) * 95.0, 2.0));
      baseCol *= (1.0 - heatGroove * 0.085);

      // 两侧斜切热压封边（u < 0.068 与 u > 0.932）
      float leftBevel = smoothstep(0.072, 0.012, uv.x);
      float rightBevel = smoothstep(0.928, 0.988, uv.x);
      float sideBevel = clamp(leftBevel + rightBevel, 0.0, 1.0) * (1.0 - crimp * 0.5);
      float sideCrease = exp(-pow((uv.x - 0.064) * 90.0, 2.0)) + exp(-pow((uv.x - 0.936) * 90.0, 2.0));
      baseCol = mix(baseCol, vec3(0.934, 0.888, 0.788), sideBevel * 0.45);
      baseCol *= (1.0 - sideCrease * 0.065 * (1.0 - crimp));

      // ── 3. 浮雕采样与解析法线计算（枕形曲面 + 压褶棱线 + 侧边斜切 + 凸起徽章火漆） ──
      vec4 relC = reliefSample(uv);
      float eps = 0.0032;
      float hX = reliefSample(uv + vec2(eps, 0.0)).x - relC.x;
      float hY = reliefSample(uv + vec2(0.0, eps)).x - relC.x;

      // 枕形曲面解析梯度
      float uClamped = clamp(uv.x, 0.0, 1.0);
      float vBody = clamp((uv.y - 0.115) / 0.77, 0.0, 1.0);
      float dPuffX = cos(3.14159265 * uClamped) * sin(3.14159265 * vBody) * 0.42 * (1.0 - crimp);
      float dPuffY = sin(3.14159265 * uClamped) * cos(3.14159265 * vBody) * 0.34 * (1.0 - crimp);

      // 侧边斜切斜面法线
      float dBevelX = (leftBevel * 0.48 - rightBevel * 0.48) * (1.0 - crimp * 0.4);
      // 压褶棱线法线
      float dCrimpX = ridgeDeriv * 0.42 * crimp;
      // 卷曲撕条倾角法线
      float dCurlY = -vCurl * 1.15;

      vec3 N = normalize(vec3(
        -(dPuffX + dBevelX + dCrimpX + hX * 26.0),
        -(dPuffY + hY * 26.0 + dCurlY),
        1.0
      ));
      // 随指针倾斜与微呼吸轻微偏转法线，增强 3D 立体反光
      vec2 breathTilt = vec2(sin(uTime * 0.9) * 0.04, cos(uTime * 0.7) * 0.05);
      N = normalize(vec3(
        N.x + (uTilt.y + breathTilt.y) * 0.34,
        N.y - (uTilt.x + breathTilt.x) * 0.30,
        N.z
      ));

      // ── 4. 材质分色：雪花石膏纸箔 + 拉丝香槟金花丝 + 凸起朱砂鎏金火漆章 ──
      float goldMask = relC.y;
      float sealDisk = relC.z;
      float sealRimMask = relC.w;

      // 中央徽章柔和日光金晕托衬
      vec2 ec = vec2((uv.x - 0.5) * 0.76, uv.y - 0.605);
      float emblemGlow = exp(-dot(ec, ec) * 34.0) * smoothstep(0.14, 0.20, uv.y) * smoothstep(0.86, 0.80, uv.y);
      baseCol += vec3(0.036, 0.025, 0.005) * emblemGlow;

      // 拉丝香槟金（#bd8e32 / #8b6014，增强雪花石膏表面辨识度与金属质感）
      float brushNoise = sin(uv.x * 240.0 + uv.y * 55.0) * 0.042;
      vec3 goldBase = vec3(0.745, 0.560, 0.205) + brushNoise;
      vec3 goldDeep = vec3(0.545, 0.375, 0.095);
      vec3 goldCol = mix(goldDeep, goldBase, 0.52 + 0.48 * N.y);

      vec3 albedo = mix(baseCol, goldCol, goldMask * 0.90);

      // 立体火漆典藏圆章投影与朱砂鎏金上色
      vec2 sealUv = vec2((uv.x - 0.5) * 0.76, uv.y - 0.345);
      float sealShadow = smoothstep(0.092, 0.065, length(sealUv - vec2(0.008, -0.012))) * (1.0 - sealDisk);
      albedo *= (1.0 - sealShadow * 0.16);

      vec3 waxBright = vec3(0.790, 0.275, 0.195);
      vec3 waxDeep   = vec3(0.530, 0.155, 0.110);
      vec3 waxCol = mix(waxBright, waxDeep, smoothstep(0.022, 0.074, length(sealUv)));
      // 火漆浮雕金印描边
      waxCol = mix(waxCol, vec3(0.95, 0.78, 0.46), sealRimMask * 0.68);
      albedo = mix(albedo, waxCol, sealDisk);

      // ── 5. 物理感日光照明 + 各向异性拉丝箔纸高光 + 轮廓边缘光分离 ──
      vec3 V = normalize(vec3(0.0, 0.0, 1.0));
      vec3 L1 = normalize(vec3(-0.42 + uTilt.y * 0.32, 0.56 - uTilt.x * 0.28, 0.72));
      vec3 L2 = normalize(vec3(0.55, -0.35, 0.55));
      vec3 H1 = normalize(L1 + V);

      // 柔和包裹漫反射（保持日光雪花石膏通透，不发灰暗）
      float ndl1 = max(dot(N, L1), 0.0);
      float wrapDiff = clamp((dot(N, L1) + 0.58) / 1.58, 0.0, 1.0);
      float fillDiff = max(dot(N, L2), 0.0) * 0.22;

      vec3 lit = albedo * (0.76 + 0.24 * wrapDiff + fillDiff * 0.14);

      // 金属度权重：箔纸本体带轻度缎面金属感，压褶、花丝金边与火漆金环金属感更强
      float metallic = clamp(0.18 + goldMask * 0.68 + crimp * 0.42 + sealRimMask * 0.55 + sideBevel * 0.22, 0.0, 1.0);

      // 各向异性拉丝高光（沿斜向拉丝切线拉伸）
      vec3 T = normalize(vec3(0.86, 0.51, 0.0));
      vec3 B = normalize(cross(N, T));
      float th = dot(T, H1);
      float bh = dot(B, H1);
      float nh = max(dot(N, H1), 0.0);
      float aniso = exp(-(th * th * 14.0 + bh * bh * 145.0));
      float isoSpec = pow(nh, mix(18.0, 52.0, metallic));

      // 随倾斜与时间缓缓掠过的日光鎏金箔光带
      float sweepPos = 0.52 + uTilt.y * 0.34 - uTilt.x * 0.16 + sin(uTime * 0.65) * 0.14;
      float diagCoord = uv.x * 0.72 + uv.y * 0.42;
      float sweepBand = exp(-pow((diagCoord - sweepPos) * 5.2, 2.0));

      vec3 foilHighlight = mix(vec3(1.0, 0.985, 0.935), vec3(1.0, 0.915, 0.695), metallic * 0.75);
      lit += foilHighlight * (aniso * (0.14 + metallic * 0.34) + isoSpec * (0.07 + metallic * 0.26));
      lit += vec3(1.0, 0.975, 0.890) * sweepBand * (0.075 + goldMask * 0.24 + crimp * 0.16);

      // 火漆圆章高光点
      float waxSpec = pow(nh, 36.0) * sealDisk * (1.0 - sealRimMask * 0.5);
      lit += vec3(1.0, 0.88, 0.76) * waxSpec * 0.32;

      // 压褶棱面高光与暗沟对比
      lit += vec3(0.055, 0.044, 0.020) * (ridge - 0.5) * crimp;

      // 枕形纵深体积感与菲涅尔边缘光（与明亮雪花石膏背景清晰分离）
      lit += vZ * 0.065;
      float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.8);
      lit += vec3(1.0, 0.96, 0.86) * fresnel * 0.18;

      // 外边缘精致香槟金压边描线，增强实体箔袋厚度感
      float outerRimLine = smoothstep(-0.022, -0.004, d) * smoothstep(0.005, -0.004, d);
      lit = mix(lit, vec3(0.76, 0.59, 0.27), outerRimLine * 0.42);
      // 卷曲顶部封条背面柔和暗衬
      lit *= (1.0 - vCurl * 0.18);

      // ── 6. 增强两段式撕包仪式光效：蓄力聚光 + 撕口暖金溢光 + 拉链前沿箔边闪耀 ──
      float seamDist = abs(uv.y - 0.876);
      float tearFront = clamp(vPeel * 1.42, 0.0, 1.15);
      float openedMask = smoothstep(tearFront + 0.06, tearFront - 0.10, uv.x) * smoothstep(0.20, 0.34, uTear);

      // 阶段一：蓄力时沿撕口线从左侧缺口向右聚起暖金辉光
      float tensionReach = smoothstep(0.0, 0.28, uTension + uTear);
      float tensionLine = exp(-seamDist * seamDist * 2600.0) * max(uTension * 0.65, smoothstep(0.02, 0.28, uTear))
                        * mix(1.0, smoothstep(1.0, 0.0, uv.x * 0.65), 1.0 - tensionReach);

      // 阶段二：撕开缝隙在包体上缘与撕条下缘溢出丰沛暖金辉光
      float bodyEdgeDist = max(0.0, 0.864 - uv.y);
      float stripEdgeDist = max(0.0, uv.y - 0.890);
      float rimDist = mix(bodyEdgeDist, stripEdgeDist, bandMask);
      float spillCore = exp(-rimDist * rimDist * 1800.0) * openedMask;
      float spillWash = exp(-bodyEdgeDist * 11.0) * openedMask * (1.0 - bandMask);

      // 撕裂前沿（拉链点）锐利箔边闪光
      float frontDist = length(vec2((uv.x - tearFront) * 1.5, (uv.y - 0.864) * 5.8));
      float zipSpark = exp(-frontDist * frontDist * 85.0) * smoothstep(0.24, 0.34, uTear) * (1.0 - smoothstep(0.92, 1.0, uTear));
      // 撕开边缘箔纸切口微闪
      float tornEdgeGlint = exp(-rimDist * rimDist * 6500.0) * openedMask * (0.65 + 0.35 * sin(uv.x * 110.0 + uTime * 8.0));

      lit += vec3(1.0, 0.82, 0.34) * (tensionLine * 0.82 + spillWash * 0.56);
      lit += vec3(1.0, 0.94, 0.66) * (spillCore * 1.10 + tornEdgeGlint * 0.72);
      lit += vec3(1.0, 0.99, 0.88) * zipSpark * 1.35;

      // 边缘抗锯齿合成接触阴影
      float packAlpha = edgeMask * tearAlpha;
      vec3 finalCol = mix(vec3(0.44, 0.33, 0.17), lit, edgeMask);
      float finalAlpha = max(packAlpha, shadowAlpha);

      gl_FragColor = vec4(finalCol, finalAlpha);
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

  // 静态网格数据：全模块复用，context 恢复时无需重新计算（36×48 兼顾曲面柔顺、卷曲撕条与 <16.6ms 帧预算）
  const NX = 36;
  const NY = 48;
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
        idx[k++] = a;
        idx[k++] = a + 1;
        idx[k++] = a + NX + 1;
        idx[k++] = a + 1;
        idx[k++] = a + NX + 2;
        idx[k++] = a + NX + 1;
      }
    }
    MESH_POS = pos;
    MESH_IDX = idx;
    return { pos, idx };
  }

  function isStageHidden(doc) {
    if (!doc) return false;
    if (doc.hidden) return true;
    const bodyView = doc.body?.dataset ? doc.body.dataset.view : '';
    if (bodyView && bodyView !== 'home') return true;
    if (typeof doc.getElementById === 'function') {
      const homeView = doc.getElementById('view-home');
      if (homeView && (homeView.hidden || (homeView.classList && !homeView.classList.contains('is-active'))))
        return true;
      const resOv = doc.getElementById('resultOverlay');
      if (resOv && resOv.hidden === false) return true;
      const tenOv = doc.getElementById('tenOverlay');
      if (tenOv && tenOv.hidden === false) return true;
      const cutin = doc.getElementById('cutin');
      if (cutin && cutin.hidden === false) return true;
      const dlg = doc.getElementById('dialog');
      if (dlg?.open) return true;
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
    const nativeCancelRAF =
      typeof root.cancelAnimationFrame === 'function' ? root.cancelAnimationFrame.bind(root) : () => {};

    let parkedFxCb = null;
    let activeFxId = 0;
    let lastFxCb = null;
    let synthToken = -1000;
    let parkedToken = 0;
    let fxBurstUntil = 0;
    let fxNeedInitialPaint = true;

    function isAmbientFxLoop(fn) {
      if (typeof fn !== 'function' || fn.name !== 'loop') return false;
      try {
        return String(fn).indexOf('drawFrame') !== -1;
      } catch {
        return false;
      }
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
        activeFxId = nativeRAF((ts) => {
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
        activeFxId = nativeRAF((ts) => {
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
      root.addEventListener(
        'resize',
        () => {
          fxNeedInitialPaint = true;
          syncFxGate();
        },
        { passive: true }
      );
    }
    document.addEventListener(
      'click',
      (e) => {
        const t =
          e?.target && typeof e.target.closest === 'function' ? e.target.closest('#pouch, #drawOne, #drawTen') : null;
        if (t) wakeAmbientFx(2200);
      },
      { capture: true, passive: true }
    );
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
      const attrs = {
        antialias: true,
        alpha: true,
        premultipliedAlpha: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance',
      };
      gl = canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs);
    } catch (e) {
      return { ok: false };
    }
    if (!gl || gl.isContextLost?.()) {
      console.warn('no-webgl');
      return { ok: false };
    }

    const { pos, idx } = getMesh();
    const pouch = canvas.closest?.('.pouch') || canvas.parentElement || null;
    const doc = typeof document !== 'undefined' ? document : null;

    let vs = null;
    let fs = null;
    let prog = null;
    let vbo = null;
    let ibo = null;
    let uTime = null;
    let uTilt = null;
    let uTear = null;
    let uScale = null;
    let uTension = null;
    let ready = false;
    let contextLost = false;
    let alive = true;

    function disposeGL() {
      if (!gl || gl.isContextLost?.()) return;
      if (vbo) gl.deleteBuffer(vbo);
      if (ibo) gl.deleteBuffer(ibo);
      if (prog) gl.deleteProgram(prog);
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      vbo = ibo = prog = vs = fs = null;
    }

    function initGL() {
      if (!gl || gl.isContextLost?.()) return false;
      vs = compile(gl, gl.VERTEX_SHADER, VERT);
      fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
      if (!vs || !fs) {
        disposeGL();
        return false;
      }
      prog = gl.createProgram();
      if (!prog) {
        disposeGL();
        return false;
      }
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
      if (aPos < 0) {
        disposeGL();
        return false;
      }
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

    let tear = 0;
    let scale = 1;
    let tiltX = 0;
    let tiltY = 0;
    let wantX = 0;
    let wantY = 0;
    let tension = 0;
    let wantTension = 0;
    let raf = 0;
    let elapsed = 0;
    let lastNow = 0;
    let tearing = false;
    let tearTimer = 0;
    let tearDone = null;
    let pageVisible = !doc || !doc.hidden;
    let inView = true;

    const motion =
      typeof module === 'object' && module.exports && typeof require === 'function'
        ? require('./motion.js')
        : root?.MysticaMotion || null;
    const mql = root.matchMedia ? root.matchMedia(motion?.QUERY || '(prefers-reduced-motion: reduce)') : null;

    function isReducedMotion() {
      return Boolean(motion?.prefersReducedMotion({ root, document: doc, mql }));
    }

    function isHomeVisible() {
      if (!doc) return true;
      const bodyView = doc.body?.dataset ? doc.body.dataset.view : '';
      if (bodyView && bodyView !== 'home') return false;
      const homeView = typeof doc.getElementById === 'function' ? doc.getElementById('view-home') : null;
      if (homeView && (homeView.hidden || (homeView.classList && !homeView.classList.contains('is-active'))))
        return false;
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
      if (dlg?.open) return true;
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
        return !(tear >= 1 && scale <= 0.6);
      }
      if (reduced) return false;
      return Math.abs(wantX - tiltX) > EPS || Math.abs(wantY - tiltY) > EPS || Math.abs(wantTension - tension) > EPS;
    }

    function drawFrame(dt) {
      if (!alive || !ready || contextLost) return;
      if (gl.isContextLost?.()) {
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
        const lerp = 1 - 0.86 ** step;
        tiltX += (wantX - tiltX) * lerp;
        tiltY += (wantY - tiltY) * lerp;
        tension += (wantTension - tension) * (1 - 0.78 ** step);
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
      if (!isActive()) {
        lastNow = 0;
        return;
      }
      const reduced = isReducedMotion();
      const dt = lastNow ? Math.min(0.05, Math.max(0, (now - lastNow) / 1000)) : 1 / 60;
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
      interObs = new IntersectionObserver((entries) => {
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
      get ok() {
        return alive && ready && !contextLost;
      },
      get paused() {
        return !raf;
      },
      get active() {
        return isActive();
      },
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
        tearTimer = setTimeout(
          () => {
            tearTimer = 0;
            const cb = tearDone;
            tearDone = null;
            if (cb) cb();
          },
          reduced ? 110 : 420
        );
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
        if (resizeObs) {
          resizeObs.disconnect();
          resizeObs = null;
        }
        if (interObs) {
          interObs.disconnect();
          interObs = null;
        }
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
