/* 「草原」（房主用 Unreal 做的影像作品）：清晨的盆地草原。訪客可以在盆地裡走，也可以走上一圈寬寬的稜線，
 * 從稜線往下看外面的大平原：樹林、草原、一條蜿蜒的大河，再遠是一圈有森林、岩壁和雪峰的山脈。盆地是封閉的：右邊岩壁上一道細細的瀑布沖下來，
 * 變成小溪穿過草原，流進盆底最低處的一座湖（湖面映著天空、太陽和四周的山壁）。
 * 時間固定在清晨：太陽在缺口的方向，剛升起，粉橘色的光從缺口斜斜照進盆地，盆底還有一層薄霧。
 * 右側的岩壁不能爬上去，也不能從上面走下來（其他草坡再陡都能走）；稜線的外緣是盡頭。
 * 全部是自己寫的著色器（不用 three 的燈光）：地形的光影在進來時一次算好（含稜線的長影子）；
 * 草：寬一點、有弧度、法線做成圓弧的草葉，柔和的天空光為主，加上包覆的側光和逆光時透出的光，一大片緊密地長著，跟著訪客移動，
 * 遠處的草慢慢變矮，接上同色的地面（不用網點淡出）。草裡點綴一片一片的圓仔花（千日紅）。
 * 聲音（即時合成）：風吹過草（越往稜線上越大）、小溪的水聲（從最近的溪段傳來）、四周偶爾的晨鳥。
 * 介面和其他作品空間相同：init(THREE)、enter({THREE, ac, out})、tick(dt, input)、render(renderer, camera, pose, input)、exit()、dispose()。 */
(function () {
  const SRC = (document.currentScript && document.currentScript.src) || location.href;   // 石頭模型、貼圖的路徑以這支程式為準
  const L = 210, N = 316, STEP = (2 * L) / (N - 1);        // 盆地的地形格子：420 × 420 公尺，每 1.33 公尺一點
  const AX = 85, AZ = 120, ZC = -20;                         // 盆地：橢圓，稜線內緣 x 半徑 85、z 半徑 120，中心往前 20 公尺
  const Q_IN = 0.9, Q_OUT = 1.06, Q_WALK = 1.04;             // 稜線的平台：從 q 0.9 到 1.06；訪客最遠走到 1.04
  const SUN = [-0.72, 0.27, -0.676];                         // 太陽：左前方，仰角約 15 度（從稜線較低的那一段照進盆地）
  const PLAIN = -92;                                         // 外面平原的高度（比盆底低 90 公尺）
  const SUN_SEEN = 10 * Math.PI / 180;                       // 天上看到的太陽：比打光的方向低一點（仰角約 10 度），剛好貼著遠山的稜線、被遮掉一點；照在草原上的光還是用 SUN
  const START = { x: 6, z: 34, yaw: 0.3 };                   // 出發點：盆地靠近這一端，面向缺口與太陽那一側
  const MAXSLOPE = 0.85;                                     // 右側岩壁那一段比這個更陡（約 40 度）的地方，訪客和狼都走不上去；其他地方再陡都可以走
  const S = { on: false, x: START.x, z: START.z, y: 0, t: 0 };
  let THREE, scene, mats = [], geos = [], texs = [], U, HG = null, VG = null, TREE = null, F = null, CL = null, CREEK = [], RIVER = [], skyMesh, grass, flowers, stoneTex = null, STONEM = null, LOD = [], QL = { q: 1, ft: 16, t: 0, gpu: false }, coarse = false;
  const keepM = (m) => (mats.push(m), m), keepG = (g) => (geos.push(g), g);
  const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, k) => a + (b - a) * k;

  /* ---------- 雜訊 ---------- */
  function hash(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
  function vnoise(x, y) { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
  function fbm(x, y, o = 5) { let s = 0, a = 0.5, f = 1, n = 0; for (let k = 0; k < o; k++) { s += a * vnoise(x * f, y * f); n += a; a *= 0.5; f *= 2.03; } return s / n; }
  // 折線的格子索引：每條水路的線段先分到格子裡，查距離時只看附近那幾段（載入快很多）；超過 R 的距離只回傳「R 以外」
  const PIDX = new WeakMap();
  function pidx(P) { let g = PIDX.get(P); if (g) return g; const R = P === RIVER ? 90 : 14, C = R > 30 ? 120 : 16, m = new Map();
    for (let k = 0; k < P.length - 1; k++) { const [ax, az] = P[k], [bx, bz] = P[k + 1];
      for (let cx = Math.floor((Math.min(ax, bx) - R) / C); cx <= Math.floor((Math.max(ax, bx) + R) / C); cx++) for (let cz = Math.floor((Math.min(az, bz) - R) / C); cz <= Math.floor((Math.max(az, bz) + R) / C); cz++) {
        const key = (cx + 32768) * 65536 + (cz + 32768); let l = m.get(key); if (!l) m.set(key, l = []); l.push(k); } }
    g = { R, C, m }; PIDX.set(P, g); return g; }
  const segsNear = (P, x, z) => { const g = pidx(P); return g.m.get((Math.floor(x / g.C) + 32768) * 65536 + (Math.floor(z / g.C) + 32768)); };
  function polyNear(P, x, z) {   // 離折線最近的距離，和在折線上的位置（第幾段 + 段內比例）
    const ks = segsNear(P, x, z); if (!ks) return [pidx(P).R + 1, 0];
    let best = 1e9, at = 0; for (const k of ks) { const [ax, az] = P[k], [bx, bz] = P[k + 1], dx = bx - ax, dz = bz - az;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1), d = Math.hypot(x - ax - dx * t, z - az - dz * t); if (d < best) { best = d; at = k + t; } } return [best, at]; }
  const lvlAt = (LV, at) => { const k = Math.min(LV.length - 2, Math.floor(at)); return lerp(LV[k], LV[k + 1], at - k); };
  // 小溪的河道：先照水位（只降不升）挖出淺淺的河床，兩岸再緩緩接回原本的地面
  function carveCreek(h, P, LV, x, z, wid) {   // 小溪：一道平緩的淺溝（瀑布那段深一點），水就畫在溝底的地面上
    if (!LV || !LV.length) return h; const [d, at] = polyNear(P, x, z); if (d > wid + 8) return h;
    const k = Math.min(LV.length - 2, Math.floor(at)), sl = (LV[k] - LV[k + 1]) / (Math.hypot(P[k + 1][0] - P[k][0], P[k + 1][1] - P[k][1]) || 1), dep = lerp(0.3, 0.5, sstep(0.12, 0.35, sl));
    const lv = lvlAt(LV, at), t = d / wid; return Math.min(h, d < wid ? lv - dep + 0.1 + (dep + 0.05) * t * t : lv + 0.15 + (d - wid) * 0.5);
  }
  function polyDist(P, x, z) { const ks = segsNear(P, x, z); if (!ks) return pidx(P).R + 1; let best = 1e9; for (const k of ks) { const [ax, az] = P[k], [bx, bz] = P[k + 1], dx = bx - ax, dz = bz - az;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1); best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t)); } return best; }

  /* ---------- 地形 ---------- */
  const qOf = (x, z) => Math.hypot(x / AX, (z - ZC) / AZ);   // 1 ≈ 稜線
  const thOf = (x, z) => Math.atan2((z - ZC) / AZ, x / AX);
  const SUNTH = Math.atan2(SUN[2] / AZ, SUN[0] / AX);
  const NOTCH = [Math.cos(SUNTH) * AX, ZC + Math.sin(SUNTH) * AZ];   // 缺口的位置（稜線上，太陽那邊）
  function angDist(a, b) { let d = Math.abs(a - b) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; }
  function rimH(th) {   // 稜線的高度：一圈封閉的山稜，約 15～30 公尺（站在盆底看得到後面的遠山）；太陽那邊是一段低低的鞍部，晨光從那裡照進來
    const n = fbm(Math.cos(th) * 2.2 + 7, Math.sin(th) * 2.2 + 3, 4), saddle = Math.exp(-Math.pow(angDist(th, SUNTH), 2) / 0.18);
    const n2 = fbm(Math.cos(th) * 7 + 2, Math.sin(th) * 7 + 9, 3);   // 太陽那一側的稜線高高低低：低處透進一道道光，高處投下長長的影子
    return lerp(15 + 12 * n + 3 * Math.exp(-Math.pow(angDist(th, Math.PI / 2), 2) / 0.4), 9 + 13 * n2, saddle);
  }
  // 外面的平原：緩緩起伏，靠近遠山時慢慢升高；大河的河道一路壓低、壓平
  function plainH(x, z) {
    const d = Math.hypot(x, z);
    let h = PLAIN + (fbm(x * 0.0035 + 4, z * 0.0035 + 9, 4) - 0.5) * 26 + (fbm(x * 0.02, z * 0.02, 3) - 0.5) * 5 + sstep(1100, 2900, d) * 150;
    const dr = RIVER.length ? polyDist(RIVER, x, z) : 1e9; h = lerp(h, PLAIN - 4 + (fbm(x * 0.0035 + 4, z * 0.0035 + 9, 4) - 0.5) * 10, 1 - sstep(14, 70, dr)); h -= 2.2 * (1 - sstep(6, 16, dr));
    return h;
  }
  // 湖：盆底最低的地方積成的一座湖。湖岸用角度上的雜訊做出彎彎曲曲的形狀；lakeDm = 離湖岸幾公尺（湖裡是負的）
  const LAKE = { x: -24, z: -16, rx: 17, rz: 24, y: -0.85 };
  const lakeR = (a) => (1 + 0.3 * (fbm(Math.cos(a) * 1.4 + 31, Math.sin(a) * 1.4 + 17, 3) - 0.5)) / Math.hypot(Math.cos(a) / LAKE.rx, Math.sin(a) / LAKE.rz);
  function lakeDm(x, z) { const dx = x - LAKE.x, dz = z - LAKE.z; if (Math.abs(dx) > 45 || Math.abs(dz) > 50) return 99; return Math.hypot(dx, dz) - lakeR(Math.atan2(dz, dx)); }
  function lakeShape(h, x, z) {   // 湖底往中間慢慢變深（最深約 2.5 公尺）；湖岸外 10 公尺內緩緩接回原本的地面
    const dm = lakeDm(x, z); if (dm > 10) return h;
    if (dm < 0) return LAKE.y + 0.1 - 0.75 * (1 - Math.exp(dm * 0.22));   // 淺淺的湖：走得進去，最深到膝蓋上面一點
    return lerp(LAKE.y + 0.1 + dm * 0.06, h, sstep(0, 10, dm));
  }
  function heightAt(x, z) { return carveCreek(baseHeight(x, z), CREEK, CL, x, z, 2.2); }
  function cliffOf(th) { const cn = fbm(Math.cos(th) * 3.2 + 11, Math.sin(th) * 3.2 + 5, 3);   // 岩壁係數（0～1）：盆地右側那幾段岩壁
    return clamp(sstep(0.15, 0.6, Math.cos(th)) * (1 - Math.exp(-Math.pow(angDist(th, SUNTH), 2) / 0.3)) * sstep(0.3, 0.5, cn) * 1.2, 0, 1); }
  function baseHeight(x, z) {
    const q = qOf(x, z), th = thOf(x, z), R = rimH(th);
    let h = (fbm(x * 0.018 + 3, z * 0.018 + 9, 4) - 0.5) * 2.6 + 0.6 * Math.sin(x * 0.045) * Math.cos(z * 0.035);   // 盆底：緩緩的起伏
    const t = clamp((q - 0.46) / (Q_IN - 0.46), 0, 1);
    // 右側是岩壁：沿著牆忽強忽弱（有的地方是陡壁、有的地方退成陡坡），底線高低不一，壁面有突出的岩塊和凹進去的地方
    const cliff = cliffOf(th);   // 只有右邊幾段是岩壁，其他是草坡
    const tt = clamp(t + (fbm(x * 0.035 + 2, z * 0.035 + 8, 3) - 0.5) * 0.34, 0, 1);
    const bowl = Math.pow(t, 1.75), wall = sstep(0.58, 0.82, tt) * 0.8 + 0.2 * tt;   // 岩壁：稜線下面窄窄的一段陡壁（下面接緩緩的草坡）
    const knobs = (fbm(x * 0.07 + 4, z * 0.07 + 1, 4) - 0.5) * 0.3 * R * cliff * Math.sin(Math.PI * tt) + (fbm(x * 0.2, z * 0.2, 2) - 0.5) * 1.5 * cliff;
    h += R * (bowl + (wall - bowl) * cliff) + knobs + (fbm(x * 0.06, z * 0.06, 4) - 0.5) * 3.5 * t * (1 - sstep(0.85, Q_IN, q));
    if (q > Q_IN) h = lerp(h, R + (fbm(x * 0.05, z * 0.05, 3) - 0.5) * 2.2, sstep(Q_IN - 0.02, Q_IN + 0.03, q));   // 稜線頂：寬寬的平台
    if (q > Q_OUT) { const k = clamp((q - Q_OUT) / 0.42, 0, 1); h = lerp(h, plainH(x, z), 1 - Math.pow(1 - k, 2.2)); h += (fbm(x * 0.08, z * 0.08, 3) - 0.5) * 8 * Math.sin(Math.PI * k); }   // 外側：陡陡地落到平原
    return lakeShape(h, x, z);
  }
  function hAt(x, z) {   // 從格子內插（走路用）
    const fx = clamp((x + L) / STEP, 0, N - 1.001), fz = clamp((z + L) / STEP, 0, N - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const a = HG[j * N + i], b = HG[j * N + i + 1], c = HG[(j + 1) * N + i], d = HG[(j + 1) * N + i + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  /* ---------- 共用的大氣：距離霧 + 盆底的薄霧（隨高度變淡），朝太陽的方向帶暖色 ---------- */
  const ATM = `
    uniform vec3 uSun; uniform vec3 uSunV; uniform vec3 uSunCol; uniform vec3 uCam; uniform vec3 uHaze; uniform vec3 uHazeSun; uniform float uFogD; uniform float uMistD; uniform float uMistY; uniform float uMistH; uniform float uT;
    vec3 atmos(vec3 col, vec3 wp){
      vec3 d = wp - uCam; float dist = length(d); vec3 dir = d / max(dist, 1e-3);
      vec3 haze = mix(uHaze, uHazeSun, pow(max(dot(dir, uSunV), 0.0), 5.0));
      float h0 = uCam.y - uMistY, h1 = wp.y - uMistY, dh = h1 - h0;
      float e0 = exp(-max(h0, 0.0) / uMistH), e1 = exp(-max(h1, 0.0) / uMistH);
      float fm = abs(dh) > 0.05 ? clamp(uMistH * (e0 - e1) / dh, 0.0, 1.0) : e0;
      float od = min(dist, 400.0) * uMistD * fm + dist * uFogD;
      return mix(col, haze, 1.0 - exp(-od));
    }
    float cs_h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
    float cs_n(vec2 p){ vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f); return mix(mix(cs_h(i), cs_h(i + vec2(1, 0)), u.x), mix(cs_h(i + vec2(0, 1)), cs_h(i + vec2(1, 1)), u.x), u.y); }
    float cloudSh(vec3 wp){ vec2 q = wp.xz * 0.0042 - vec2(0.8, -0.6) * uT * 0.02; return smoothstep(0.56, 0.78, cs_n(q) * 0.65 + cs_n(q * 2.3 + 4.0) * 0.35); }`;
  const NOISE = `
    float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vn(vec2 p){ vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
      return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y); }
    float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int k = 0; k < 5; k++){ s += a * vn(p); p = p * 2.03 + 17.0; a *= 0.5; } return s / 0.97; }`;
  const WP = `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
  const shader = (vs, fs, o = {}) => keepM(new THREE.ShaderMaterial(Object.assign({ uniforms: Object.assign({}, U, o.uniforms || {}), vertexShader: vs, fragmentShader: fs }, o.opts || {})));
  const DERIV = { extensions: { derivatives: true } };
  // 地面的草色（近處接在草的下面，遠處就是草原本身的顏色）
  const GRASS_BASE = [0.13, 0.25, 0.15], GRASS_TOP = [0.42, 0.53, 0.26];   // 偏橄欖、帶一點黃的綠，不要太鮮

  /* ---------- 水面（小溪、大河共用）：清澈的淺水，看得見一顆顆鵝卵石的河底（越到中間越深、越青綠），
   * 順著水流慢慢移動的白色亮紋，再映著一點清晨的天空和太陽的反光 ---------- */
  function waterRibbon(pts2, widthFn, yFn, bed) {
    const pos = [], flow = [], uv = [], stp = [], idx = [], ACR = [-1, -0.5, 0, 0.5, 1]; let arc = 0, wmax = 0.5;
    const ys = pts2.map(([x, z], k) => yFn(k, x, z));
    for (let k = 0; k < pts2.length; k++) { const k0 = Math.max(0, k - 1), k1 = Math.min(pts2.length - 1, k + 1), a = pts2[k0], b = pts2[k1], dx = b[0] - a[0], dz = b[1] - a[1], dl = Math.hypot(dx, dz) || 1, w = widthFn(k);
      const [x, z] = pts2[k], y = ys[k], st = (ys[k0] - ys[k1]) / dl; if (k) arc += Math.hypot(x - pts2[k - 1][0], z - pts2[k - 1][1]); wmax = Math.max(wmax, w);   // st：這裡的水往下掉得多陡（瀑布）
      ACR.forEach((u) => { pos.push(x - dz / dl * w * u, y, z + dx / dl * w * u); flow.push(dx / dl, dz / dl); uv.push(arc, u * w); stp.push(st); });
      if (k) for (let c = 0; c < 4; c++) { const a0 = (k - 1) * 5 + c, b0 = k * 5 + c; idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1); } }
    const g = keepG(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('flow', new THREE.Float32BufferAttribute(flow, 2)); g.setAttribute('suv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('stp', new THREE.Float32BufferAttribute(stp, 1)); g.setIndex(idx);
    return new THREE.Mesh(g, shader(`attribute vec2 flow; attribute vec2 suv; attribute float stp; varying vec2 vF; varying vec2 vS; varying float vSt; varying vec3 vW; void main(){ vF = flow; vS = suv; vSt = stp; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      `${ATM} ${NOISE} uniform float uBed; uniform float uHalf; uniform float uLY; uniform vec2 uLakeC; varying vec2 vF; varying vec2 vS; varying float vSt; varying vec3 vW;
      vec3 vor(vec2 p){ vec2 i = floor(p), f = fract(p); float d1 = 9.0, d2 = 9.0; float id = 0.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){ vec2 o = vec2(x, y), c = o + 0.15 + 0.7 * vec2(h21(i + o), h21(i + o + 7.3)); float d = length(f - c); if (d < d1){ d2 = d1; d1 = d; id = h21(i + o + 3.1); } else if (d < d2) d2 = d; }
        return vec3(d1, d2 - d1, id); }
      void main(){ vec2 t = normalize(vF); float along = vS.x, side = vS.y, acr = side / uHalf;
        float deep = 1.0 - acr * acr;                                                               // 中間深、兩岸淺，平滑地過渡
        // 河底的鵝卵石，透過水面輕輕晃動（晃動往下游漂）
        vec2 wob = vec2(vn(vec2(along * 1.6 - uT * 1.1, side * 2.0)), vn(vec2(along * 1.6 - uT * 0.9 + 5.0, side * 2.0 + 3.0))) - 0.5;
        vec3 v1 = vor(vW.xz * 3.2 + wob * 0.3), v2 = vor(vW.xz * 7.5 + wob * 0.45 + 11.0);
        float peb = smoothstep(0.55, 0.15, v1.x), peb2 = smoothstep(0.5, 0.12, v2.x);
        vec3 stone = mix(vec3(0.2, 0.22, 0.2), mix(vec3(0.36, 0.36, 0.33), vec3(0.5, 0.47, 0.4), v1.z), peb * (0.55 + 0.45 * v1.z));
        stone = mix(stone, mix(vec3(0.3, 0.32, 0.3), vec3(0.45, 0.43, 0.38), v2.z), peb2 * 0.45 * (1.0 - peb));
        vec3 bedC = mix(stone, vec3(0.1, 0.27, 0.27), 0.3 + 0.42 * deep);
        // 順著水流往下游漂的白色亮紋（沿著河的長度方向拉長）
        float st = fbm(vec2(along * 0.7 - uT * 0.6, side * 2.6)); float foam = smoothstep(0.62, 0.8, st) * (0.4 + 0.6 * vn(vec2(along * 2.2 - uT * 1.3, side * 7.0))) * (0.4 + 0.6 * deep);
        vec3 v = normalize(vW - uCam); vec3 nrm = normalize(vec3(wob.x * 0.22, 1.0, wob.y * 0.22)); vec3 r = reflect(v, nrm);
        float f = 0.06 + 0.7 * pow(1.0 - max(dot(-v, nrm), 0.0), 5.0);
        vec3 sky = mix(vec3(0.82, 0.8, 0.84), vec3(0.55, 0.62, 0.76), clamp(r.y * 2.0, 0.0, 1.0)); sky = mix(sky, vec3(1.0, 0.86, 0.7), pow(max(dot(r, uSun), 0.0), 6.0));
        vec3 under = mix(vec3(0.14, 0.2, 0.2), bedC, uBed);
        vec3 c = mix(under, sky, mix(0.35, f, uBed)) + vec3(0.92, 0.95, 0.96) * foam * 0.4 * uBed + vec3(1.0, 0.92, 0.8) * pow(max(dot(r, uSun), 0.0), 160.0) * 2.0;
        c = mix(c, vec3(0.17, 0.2, 0.17), smoothstep(0.75, 1.0, abs(acr)) * 0.45 * uBed);           // 岸邊濕濕的、淺淺的
        float still = (1.0 - smoothstep(uLY + 0.03, uLY + 0.25, vW.y)) * (1.0 - smoothstep(0.0, 34.0, distance(vW.xz, uLakeC)));
        c = mix(c, mix(vec3(0.14, 0.19, 0.19), vec3(0.62, 0.62, 0.66), clamp(0.06 + 0.7 * pow(1.0 - max(dot(-normalize(vW - uCam), vec3(0.0, 1.0, 0.0)), 0.0), 5.0), 0.0, 1.0)), still * 0.7);
        // 瀑布：很陡的那段是白色、一條條往下沖的水，邊上透出一點濕濕的深色岩面
        float fall = smoothstep(0.2, 0.55, vSt);
        if (fall > 0.0){ float s1 = fbm(vec2(side * 2.6, along * 0.45 - uT * 2.4)), s2 = vn(vec2(side * 8.0, along * 1.5 - uT * 4.2));
          float wsh = smoothstep(0.5, 0.85, s1 * 0.6 + s2 * 0.4);
          vec3 wc = mix(vec3(0.2, 0.23, 0.23), vec3(0.85, 0.88, 0.9), wsh * 0.85) * (0.82 + 0.25 * uSunCol.r);
          c = mix(c, wc, fall); }
        gl_FragColor = vec4(atmos(c, vW), 1.0); }`, { uniforms: { uBed: { value: bed }, uHalf: { value: wmax }, uLY: { value: LAKE.y }, uLakeC: { value: new THREE.Vector2(LAKE.x, LAKE.z) } }, opts: { side: THREE.DoubleSide } }));
    // 岩壁腳下：一叢叢的灌木和蕨類（坡度剛緩下來、旁邊就是陡壁的地方）
    { const shrubs = [], ferns = []; let tries = 0;
      while ((shrubs.length < (coarse ? 90 : 200) || ferns.length < (coarse ? 120 : 300)) && tries++ < 40000) {
        const th = R(tries * 1.31) * Math.PI * 2, q = 0.55 + R(tries * 2.77) * 0.38, x = Math.cos(th) * AX * q, z = ZC + Math.sin(th) * AZ * q;
        const sl = (xx, zz) => Math.max(Math.abs(hAt(xx + 1, zz) - hAt(xx - 1, zz)), Math.abs(hAt(xx, zz + 1) - hAt(xx, zz - 1))) / 2;
        const s0 = sl(x, z); if (s0 > 0.42 || s0 < 0.08) continue;
        const ux = Math.cos(th), uz = Math.sin(th) * AX / AZ, ul = Math.hypot(ux, uz), up = sl(x + ux / ul * 4, z + uz / ul * 4); if (up < 0.6) continue;   // 往外 4 公尺就是陡壁
        const item = [x, hAt(x, z), z, 0, R(tries * 5.1), visAt(x, z)];
        if (R(tries * 3.3) < 0.4) { if (shrubs.length < (coarse ? 90 : 200)) { item[3] = 0.5 + R(tries * 7.7) * 0.9; shrubs.push(item); } }
        else if (ferns.length < (coarse ? 120 : 300)) { item[3] = 0.6 + R(tries * 9.9) * 0.6; ferns.push(item); } }
      { const parts = []; [[0, 0.32, 0, 0.42], [0.3, 0.24, 0.1, 0.3], [-0.28, 0.25, -0.06, 0.32], [0.05, 0.42, -0.2, 0.28]].forEach(([x, y, z, r], k) => { const g = new THREE.SphereGeometry(r, coarse ? 8 : 12, coarse ? 6 : 9), pp = g.attributes.position;
          for (let i = 0; i < pp.count; i++) { const a = pp.getX(i), b = pp.getY(i), c = pp.getZ(i), nn = 1 + (fbm(a * 4 + k * 3, b * 4 + c * 3 + k, 3) - 0.5) * 0.6; pp.setXYZ(i, a * nn, b * nn * 0.8, c * nn); } g.computeVertexNormals(); g.translate(x, y, z); parts.push(withColor(g, [0.2, 0.32, 0.14])); });
        place(mergeG(parts), shrubs, (it, m4) => [[0.9 + 0.2 * it[4], 1, 0.9], m4.compose(V3(it[0], it[1] - 0.1, it[2]), q4.setFromEuler(e.set(0, it[4] * 6.28, 0)), V3(it[3], it[3] * (0.8 + 0.4 * it[4]), it[3]))], instVS(true)); }
      { const parts = []; for (let f = 0; f < 7; f++) { const a = f / 7 * Math.PI * 2, g = new THREE.PlaneGeometry(0.16, 0.9, 1, 8), pp = g.attributes.position;   // 一片羽狀的葉：從中心往外伸、往下垂，邊緣一齒一齒
          for (let i = 0; i < pp.count; i++) { const v = pp.getY(i) / 0.9 + 0.5, u = pp.getX(i), wv = Math.sin(Math.PI * Math.min(1, v * 1.1)) * (0.75 + 0.25 * Math.abs(Math.sin(v * 22))); pp.setXYZ(i, u * wv, v * 0.55 - v * v * 0.35, v * 0.75); }
          g.computeVertexNormals(); g.rotateY(a); parts.push(withColor(g, [0.22, 0.4, 0.17])); }
        place(mergeG(parts), ferns, (it, m4) => [[0.9 + 0.2 * it[4], 1, 0.85], m4.compose(V3(it[0], it[1] - 0.05, it[2]), q4.setFromEuler(e.set(0, it[4] * 6.28, 0)), V3(it[3], it[3], it[3]))], instVS(true)); } }
  }
  const visAt = (x, z) => { const i = clamp(Math.round((x + L) / STEP), 0, N - 1), j = clamp(Math.round((z + L) / STEP), 0, N - 1); return VG[j * N + i]; };

  /* ---------- 草原上的其他東西：帶穗的高草、孤樹、從缺口照進來的光束、空中飄的細毛、蝴蝶、蜻蜓、偶爾飛過的鳥群 ---------- */
  function extras(blade, inst, PLACE, ext) {
    const V3 = (x, y, z) => new THREE.Vector3(x, y, z), WDv = V3(0.8, 0, -0.6);
    // 從你的眼睛看過去，這一點的背後是不是湖面（1 = 是）：小白點、飄的細毛擋在湖面前面時不畫，湖面上才不會有白點
    const OVERLAKE = `float overLake(vec3 p){ vec3 d = p - uCam; if (d.y > -1e-3) return 0.0; float t = (${LAKE.y.toFixed(2)} - uCam.y) / d.y; if (t < 0.0) return 0.0;
      vec2 e = (uCam.xz + d.xz * t - vec2(${LAKE.x.toFixed(1)}, ${LAKE.z.toFixed(1)})) / vec2(${LAKE.rx.toFixed(1)}, ${LAKE.rz.toFixed(1)}); return 1.0 - smoothstep(1.1, 1.45, dot(e, e)); }
      float groundBehind(vec3 p){ vec3 d = normalize(p - uCam); for (int k = 1; k <= 5; k++){ vec3 q = p + d * (float(k * k) * 2.5); if (hfAt(q.xz).r > q.y) return 1.0; } return 0.0; }`;   // 這一點的背後是不是地面（0 = 背後是天空：白點不畫，才不會像星星浮在天上）
    // 帶穗的高草：一片一片地長，比一般的草高；頂端是一團軟軟的毛絨穗（長短、胖瘦、顏色不一），逆光時整團亮起來
    { const SEED = `
        vec2 wp; vec4 hf; float gh, H, wa, sEdge; mat3 rotY;
        void seedSetup(){ wp = placeAt(); hf = hfAt(wp); float dist = length(wp - uCam.xz);
          gh = step(aRnd.w, hf.b * (0.2 + 0.5 * smoothstep(0.45, 0.72, vn(wp * 0.06 + 11.0)))) * smoothstep(uR * 0.9, uR * 0.4, dist) * freeAt(wp);   // 整片草原零星都有，有些地方比較密
          sEdge = smoothstep(uR * 0.35, uR * 0.85, dist); gh *= step(sEdge * 0.8, fract(aRnd.y * 3.17));   // 靠近真草範圍的邊緣：穗比一般的草更早變矮、變稀（高高的淺色穗最容易露出邊界）
          H = (0.8 + 0.4 * aRnd.x) * gh; float ang = 2.2143 + (aRnd.z - 0.5) * 1.3, ca = cos(ang), sa = sin(ang); rotY = mat3(ca, 0.0, -sa, 0.0, 1.0, 0.0, sa, 0.0, ca); wa = windAt(wp); }   // 莖要比一般的草（最高約 1.3 公尺）高，穗才露得出來
        vec3 stemAt(float y){ float w = ((0.05 + 0.65 * wa) * (0.8 + 0.4 * aRnd.x) + sin(uT * (1.6 + aRnd.y) + aRnd.z * 30.0) * 0.05) * y * y;
          vec3 l = rotY * vec3(0.0, y * H, 0.1 * y * y * H) + vec3(0.8, 0.0, -0.6) * w * H; l.y -= 0.3 * w * w * H; { vec2 pd; float k = wolfK(wp, pd); float a = k * (0.8 + 0.5 * aRnd.y) * y, hy = l.y; l.xz += pd * hy * sin(a); l.y = hy * cos(a); } return vec3(wp.x, hf.r - 0.04, wp.y) + l; }`;
      const NS = coarse ? 1800 : 5000, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', blade.attributes.position); g.setIndex(blade.index); inst(g, NS);
      // 莖：細細的，上面一段帶一點米色
      const stem = new THREE.Mesh(g, shader(`${ATM} ${NOISE} ${PLACE} ${SEED} varying float vY; varying float vVis; varying vec3 vW;
        void main(){ seedSetup(); float y = position.y; vec3 p = stemAt(y) + rotY * vec3((position.x - 0.5) * 0.006 * step(0.001, gh), 0.0, 0.0);
          vY = y; vVis = hf.g; vW = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); if (gh < 0.02) gl_Position = vec4(0.0, 0.0, 2.0, 1.0); }`,
        `${ATM} varying float vY; varying float vVis; varying vec3 vW; void main(){ vec3 a = mix(vec3(0.24, 0.36, 0.15), vec3(0.5, 0.55, 0.32), vY);
          vec3 light = vec3(0.7, 0.7, 0.76) * (0.75 + 0.25 * vY) + uSunCol * vVis * (1.0 - 0.6 * cloudSh(vW)) * 0.5; gl_FragColor = vec4(atmos(a * light, vW), 1.0); }`, { uniforms: ext, opts: { side: THREE.DoubleSide } }));
      stem.frustumCulled = false; scene.add(stem);
      // 穗：一團軟軟的毛絨。先在畫布上畫好（中間較密的芯，外圍幾百根極細、彎彎的半透明絨毛，邊緣漸漸淡掉），
      // 再貼在莖的頂端、永遠轉向你，所以從哪個角度看都是一團蓬鬆的紡錘形；跟著莖一起被風吹
      const pc = document.createElement('canvas'); pc.width = 96; pc.height = 320; { const g2 = pc.getContext('2d'), W2 = 96, H2 = 320, cx = W2 / 2;
        const env = (y) => Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, y))), 0.75);   // 紡錘形：兩端細、中間胖
        const core = g2.createLinearGradient(0, 0, W2, 0); core.addColorStop(0, 'rgba(255,250,235,0)'); core.addColorStop(0.5, 'rgba(255,250,235,0.55)'); core.addColorStop(1, 'rgba(255,250,235,0)');
        g2.fillStyle = core; for (let y = 6; y < H2 - 6; y += 2) { const w = env(y / H2) * 16; g2.fillRect(cx - w, y, w * 2, 2); }
        g2.lineCap = 'round';
        for (let k = 0; k < 520; k++) { const y0 = 10 + Math.random() * (H2 - 30), e = env(y0 / H2), side = Math.random() < 0.5 ? -1 : 1, len = (10 + Math.random() * 30) * e, a = 0.12 + Math.random() * 0.22;
          g2.strokeStyle = `rgba(255,${246 + Math.floor(Math.random() * 9)},${225 + Math.floor(Math.random() * 25)},${a.toFixed(2)})`; g2.lineWidth = 0.6 + Math.random() * 0.6;
          g2.beginPath(); g2.moveTo(cx + side * Math.random() * 4, y0); g2.quadraticCurveTo(cx + side * len * 0.5, y0 - len * 0.55, cx + side * len * 0.9, y0 - len * 1.1 + Math.random() * 6); g2.stroke(); } }
      const ptex = new THREE.CanvasTexture(pc); ptex.colorSpace = THREE.SRGBColorSpace; texs.push(ptex);
      const pg = new THREE.InstancedBufferGeometry(); { const P = [], idx = []; for (let r = 0; r <= 4; r++) P.push(-0.5, r / 4, 0, 0.5, r / 4, 0); for (let r = 0; r < 4; r++) { const a = r * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        pg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); pg.setIndex(idx); }
      pg.setAttribute('aOff', g.attributes.aOff); pg.setAttribute('aRnd', g.attributes.aRnd); pg.instanceCount = NS; geos.push(pg);   // 跟莖用同一組位置和亂數
      const plume = new THREE.Mesh(pg, shader(`${ATM} ${NOISE} ${PLACE} ${SEED} varying vec2 vUv; varying float vVis; varying vec3 vW; varying vec3 vTint; varying float vFade;
        void main(){ seedSetup(); vFade = 1.0 - sEdge * 0.85; float r1 = fract(aRnd.y * 7.31), r2 = fract(aRnd.y * 13.7), r3 = fract(aRnd.x * 5.71); float y = position.y, t = mix(0.8 - 0.2 * r1, 1.03, y); vec3 c = stemAt(min(t, 1.0)); if (t > 1.0) c += normalize(stemAt(1.0) - stemAt(0.95)) * (t - 1.0) * H;   // 沿著莖的頂端（再往上多一點）   // 穗的長短不一
          vec3 ax = normalize(stemAt(1.0) - stemAt(0.7)); vec3 side = normalize(cross(ax, normalize(uCam - c)));
          vec3 p = c + side * position.x * (0.05 + 0.05 * r2) * step(0.001, gh);   // 胖瘦不一
          vTint = r3 < 0.4 ? vec3(0.95, 0.92, 0.84) : (r3 < 0.65 ? vec3(0.92, 0.8, 0.64) : (r3 < 0.85 ? vec3(0.93, 0.86, 0.88) : vec3(0.82, 0.87, 0.7)));   // 米白、淺褐、粉銀、嫩綠
          vUv = vec2(position.x + 0.5, y); vVis = hf.g; vW = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); if (gh < 0.02) gl_Position = vec4(0.0, 0.0, 2.0, 1.0); }`,
        `${ATM} uniform sampler2D uMap; varying vec2 vUv; varying float vVis; varying vec3 vW; varying vec3 vTint; varying float vFade; void main(){ vec4 t = texture2D(uMap, vUv); if (t.a < 0.01) discard;
          vec3 v = normalize(vW - uCam); float back = pow(clamp(dot(v, uSun), 0.0, 1.0), 2.0);
          vec3 light = vec3(0.74, 0.74, 0.8) + uSunCol * vVis * (1.0 - 0.6 * cloudSh(vW)) * (0.45 + 2.6 * back);   // 逆光時整團亮起來
          gl_FragColor = vec4(atmos(t.rgb * vTint * light, vW), t.a * vFade); }`, { uniforms: Object.assign({ uMap: { value: ptex } }, ext), opts: { side: THREE.DoubleSide, transparent: true, depthWrite: false } }));
      plume.frustumCulled = false; plume.renderOrder = 4; scene.add(plume);
      // 遠處的芒草穗：真的穗只畫到身邊（約 19 公尺）；更遠的地方用一顆顆細長的小白點代替，用同一張分布圖（穗多的那片，遠處也一樣多），從真穗消失的地方接上
      { const NP = coarse ? 9000 : 26000, fp = new THREE.BufferGeometry(), off = new Float32Array(NP * 2), rn = new Float32Array(NP * 4);
        for (let k = 0; k < NP; k++) { const a = Math.random() * Math.PI * 2, q = Math.sqrt(Math.random()) * 0.9; off[k * 2] = Math.cos(a) * AX * q; off[k * 2 + 1] = ZC + Math.sin(a) * AZ * q; for (let c = 0; c < 4; c++) rn[k * 4 + c] = Math.random(); }
        fp.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NP * 3), 3)); fp.setAttribute('aOff', new THREE.BufferAttribute(off, 2)); fp.setAttribute('aRnd', new THREE.BufferAttribute(rn, 4)); geos.push(fp);
        const m = shader(`${ATM} ${NOISE} ${PLACE} ${OVERLAKE} uniform float uPR; varying float vA; varying vec3 vW; varying vec3 vTint; varying float vVis;
          void main(){ vec2 wp = aOff; vec4 hf = hfAt(wp); float dist = length(wp - uCam.xz);
            float keep = step(aRnd.w, hf.b * (0.2 + 0.5 * smoothstep(0.45, 0.72, vn(wp * 0.06 + 11.0)))) * freeAt(wp) * step(aRnd.y, 0.4) * step(${(LAKE.y + 0.25).toFixed(2)}, hf.r);   // 和近處的穗同一個分布（只留約四成，不要太密）；湖裡、湖岸邊不長
            float wa = windAt(wp), H = 0.95 + 0.35 * aRnd.x; vec3 p = vec3(wp.x + WD.x * wa * 0.4, hf.r + H - 0.2 * wa, wp.y + WD.y * wa * 0.4);   // 跟著風擺
            vec4 mv = viewMatrix * vec4(p, 1.0); float px = uPR * 0.11 / max(-mv.z, 0.1);   // 遠看的穗約 11 公分長：在畫面上該有多大
            vA = keep * smoothstep(uR * 0.7, uR, dist) * clamp(px / 3.0, 0.0, 1.0) * (1.0 - overLake(p)) * groundBehind(p);   // 太遠、小到不到幾個像素時不再縮小，改成變淡（不會一閃一閃）
            float r3 = fract(aRnd.x * 5.71); vTint = r3 < 0.4 ? vec3(0.95, 0.92, 0.84) : (r3 < 0.65 ? vec3(0.92, 0.8, 0.64) : (r3 < 0.85 ? vec3(0.93, 0.86, 0.88) : vec3(0.82, 0.87, 0.7)));   // 和近處的穗同樣的顏色
            vW = p; vVis = hf.g; gl_PointSize = max(px, 3.0); gl_Position = projectionMatrix * mv; if (vA < 0.01) gl_Position = vec4(0.0, 0.0, 2.0, 1.0); }`,
          `${ATM} varying float vA; varying vec3 vW; varying vec3 vTint; varying float vVis; void main(){ vec2 q = (gl_PointCoord - 0.5) * 2.0; float a = 1.0 - smoothstep(0.35, 1.0, length(vec2(q.x * 4.2, q.y)));   // 細長的一點，像遠看的一根穗
            vec3 light = vec3(0.62, 0.62, 0.66) + uSunCol * vVis * (1.0 - 0.6 * cloudSh(vW)) * 0.35;   // 不發光：和一般的草一樣受光，不會逆光亮起來
            gl_FragColor = vec4(atmos(vTint * 0.78 * light, vW), a * vA * 0.85); }`, { uniforms: Object.assign({ uPR: { value: 400 } }, ext), opts: { transparent: true, depthWrite: false } });
        const pts = new THREE.Points(fp, m); pts.frustumCulled = false; pts.renderOrder = 4; scene.add(pts); F = F || {}; F.farPlume = m; } }

    // 一般的上色：自己的顏色 ×（天空光 + 被太陽照到的部分）；會被雲影遮住
    const litMat = (o = {}) => shader(`attribute vec3 color; uniform float uSway; uniform float uT; varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vH;
      void main(){ vC = color; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vH = position.y;
        w.xz += vec2(0.8, -0.6) * uSway * (sin(uT * 0.9 + w.x * 0.2) * 0.6 + sin(uT * 2.1 + w.z * 0.7) * 0.25) * max(position.y - 2.5, 0.0) * 0.012;   // 樹冠輕輕搖
        vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      `${ATM} ${NOISE} uniform float uVis; uniform float uAlpha; uniform float uLeaf; varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vH;
      void main(){ vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n; float wrap = clamp((dot(n, uSun) + 0.4) / 1.4, 0.0, 1.0);
        vec3 col = vC; if (uLeaf > 0.5) { float lf = vn(vW.xz * 2.6 + vW.y * 2.1) * 0.6 + vn(vW.xy * 6.0 + vW.z) * 0.4; col *= 0.7 + 0.6 * lf; col *= 0.6 + 0.4 * smoothstep(4.5, 9.5, vH); }   // 樹葉一叢一叢的明暗，下半部、裡面暗
        vec3 v = normalize(vW - uCam); float back = pow(clamp(dot(v, uSun), 0.0, 1.0), 4.0) * uLeaf;
        vec3 c = col * (mix(vec3(0.3, 0.32, 0.42), vec3(0.98, 0.94, 0.88), 0.5 * n.y + 0.5) * 0.72 + uSunCol * uVis * (1.0 - 0.6 * cloudSh(vW)) * (wrap * 0.85 + back * 0.6));
        gl_FragColor = vec4(atmos(c, vW), uAlpha); }`, { uniforms: { uVis: { value: o.vis === undefined ? 1 : o.vis }, uAlpha: { value: o.alpha || 1 }, uLeaf: { value: o.leaf ? 1 : 0 }, uSway: { value: o.sway ? 1 : 0 } },
        opts: Object.assign({ side: THREE.DoubleSide }, o.alpha ? { transparent: true, depthWrite: false } : {}) });
    const colorize = (g, c) => { if (!g.attributes.normal) g.computeVertexNormals(); const q = g.index ? g.toNonIndexed() : g; const a = new Float32Array(q.attributes.position.count * 3), cc = typeof c === 'function' ? null : c;
      for (let i = 0; i < q.attributes.position.count; i++) { const col = cc || c(q.attributes.position.getX(i), q.attributes.position.getY(i), q.attributes.position.getZ(i)); a[i * 3] = col[0]; a[i * 3 + 1] = col[1]; a[i * 3 + 2] = col[2]; }
      q.setAttribute('color', new THREE.BufferAttribute(a, 3)); return q; };
    const mergeAll = (list) => { const P = [], Nn = [], C = []; list.forEach((g) => { const pa = g.attributes.position, na = g.attributes.normal, ca = g.attributes.color; for (let i = 0; i < pa.count; i++) { P.push(pa.getX(i), pa.getY(i), pa.getZ(i)); Nn.push(na.getX(i), na.getY(i), na.getZ(i)); C.push(ca.getX(i), ca.getY(i), ca.getZ(i)); } g.dispose(); });
      const r = keepG(new THREE.BufferGeometry()); r.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); r.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3)); r.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); return r; };
    const limb = (a, b, r0, r1) => { const d = b.clone().sub(a), L2 = d.length(), g = new THREE.CylinderGeometry(r1, r0, L2, 7, 1); g.translate(0, L2 / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d.normalize())); g.translate(a.x, a.y, a.z); return g; };

    // 孤樹：微微彎的樹幹分成五根主枝、再分小枝；樹冠是好幾團凹凸的葉叢
    if (TREE) { const T0 = TREE, wood = [], R0 = (k) => hash(k * 5.3 + 3, k * 1.7 + 8), bark = [0.3, 0.25, 0.2];
      T0.limbs.forEach(([a, b, r0, r1]) => wood.push(colorize(limb(V3(...a), V3(...b), r0, r1), bark)));
      const wm = new THREE.Mesh(mergeAll(wood), litMat({ vis: 0.8 })); scene.add(wm);
      const leaves = []; T0.crowns.forEach(([cx, cy, cz, r], k) => { const g = new THREE.SphereGeometry(r, 18, 12), p = g.attributes.position;
        for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nn = 1 + (fbm(x * 1.2 + k * 7, y * 1.2 + z * 0.9 + k, 3) - 0.5) * 0.6; p.setXYZ(i, x * nn, y * nn * 0.8, z * nn); }
        g.computeVertexNormals(); g.translate(cx, cy, cz); leaves.push(colorize(g, [0.24 + 0.04 * R0(k), 0.38 + 0.05 * R0(k + 1), 0.15])); });
      const lm = new THREE.Mesh(mergeAll(leaves), litMat({ vis: 1, leaf: true, sway: true })); scene.add(lm); }

    // 從缺口照進來的光束：幾道很淡的暖光，斜斜地穿過晨霧落進盆地；朝著太陽看時最明顯
    { const sd = U.uSun.value, D = V3(-sd.x, -sd.y, -sd.z), A0 = V3(NOTCH[0] * 1.08, 7, NOTCH[1] * 1.06), pos = [], uv = [], info = [], idx = []; let n = 0;
      for (let b = 0; b < 8; b++) { const off = V3((hash(b, 1) - 0.5) * 36, (hash(b, 2) - 0.2) * 10, (hash(b, 3) - 0.5) * 36), A = A0.clone().add(off), len = 90 + hash(b, 4) * 70, wdt = 3 + hash(b, 5) * 7;
        for (const [u, v] of [[-1, 0], [1, 0], [-1, 1], [1, 1]]) { pos.push(A.x, A.y, A.z); uv.push(u, v); info.push(len, wdt, hash(b, 6)); }
        idx.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); n += 4; }
      const g = keepG(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aQ', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('info', new THREE.Float32BufferAttribute(info, 3)); g.setIndex(idx);
      const m = new THREE.Mesh(g, shader(`attribute vec2 aQ; attribute vec3 info; uniform vec3 uCam; uniform vec3 uD; varying vec2 vUv; varying float vSeed; varying vec3 vW;
        void main(){ vec3 A = position, P0 = A + uD * info.x * aQ.y; vec3 toCam = normalize(uCam - P0); vec3 side = normalize(cross(uD, toCam));   // 繞著光束的方向轉向你，看起來是一道立體的光
          vec3 P = P0 + side * aQ.x * info.y * (0.6 + 0.6 * aQ.y); vUv = aQ; vSeed = info.z; vW = P; gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0); }`,
        `${ATM} ${NOISE} varying vec2 vUv; varying float vSeed; varying vec3 vW; void main(){ float across = 1.0 - smoothstep(0.2, 1.0, abs(vUv.x)), along = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
          float flick = 0.65 + 0.35 * vn(vec2(vUv.x * 2.0 + vSeed * 9.0, vUv.y * 3.0 - uT * 0.05)); vec3 v = normalize(vW - uCam); float face = 0.25 + 0.75 * pow(max(dot(v, uSun), 0.0), 2.0);
          float a = across * along * flick * face * 0.06 * (1.0 - 0.7 * cloudSh(vW)); gl_FragColor = vec4(vec3(1.0, 0.86, 0.66) * a, a); }`,
        { uniforms: { uD: { value: D } }, opts: { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide } }));
      m.frustumCulled = false; m.renderOrder = 6; scene.add(m); }

    // 空中飄的細毛（像蒲公英的種子），在你四周慢慢順風飄、上下浮；逆光時一閃一閃（湖上不飄：映在湖面上會像湖裡有白點）
    { const NP = coarse ? 260 : 600, pos = new Float32Array(NP * 3), sd2 = new Float32Array(NP * 4); for (let i = 0; i < NP; i++) { pos[i * 3] = Math.random() * 28; pos[i * 3 + 2] = Math.random() * 28; for (let c = 0; c < 4; c++) sd2[i * 4 + c] = Math.random(); }
      const g = keepG(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(sd2, 4));
      const m = new THREE.Points(g, shader(`${NOISE} uniform sampler2D uHF; uniform vec3 uCam; uniform float uT; uniform float uPR; attribute vec4 seed; varying float vB; varying vec3 vW;
        vec4 hfAt(vec2 wp){ return texture2D(uHF, (((wp + ${L.toFixed(1)}) / ${(2 * L).toFixed(1)}) * ${(N - 1).toFixed(1)} + 0.5) / ${N.toFixed(1)}); } ${OVERLAKE}
        void main(){ vec2 drift = vec2(0.8, -0.6) * uT * (0.35 + 0.4 * seed.x) + vec2(sin(uT * 0.3 + seed.y * 20.0), cos(uT * 0.27 + seed.z * 20.0)) * 0.8;
          vec2 wp = uCam.xz + mod(position.xz + drift - uCam.xz + 14.0, 28.0) - 14.0; vec4 hf = hfAt(wp);
          vec3 p = vec3(wp.x, hf.r + 0.4 + seed.w * 3.2 + sin(uT * (0.5 + seed.x) + seed.y * 30.0) * 0.25, wp.y); vec4 mv = viewMatrix * vec4(p, 1.0);
          float d = -mv.z; vB = smoothstep(14.0, 8.0, length(wp - uCam.xz)) * hf.g * step(${(LAKE.y + 0.25).toFixed(2)}, hf.r) * (1.0 - overLake(p)) * groundBehind(p); vW = p; gl_PointSize = clamp(uPR * 0.03 / max(d, 0.1), 1.0, 6.0); gl_Position = projectionMatrix * mv; }`,
        `${ATM} varying float vB; varying vec3 vW; void main(){ vec2 c = gl_PointCoord - 0.5; float r = length(c); if (r > 0.5) discard; vec3 v = normalize(vW - uCam);
          float glint = pow(max(dot(v, uSun), 0.0), 6.0); float a = smoothstep(0.5, 0.1, r) * vB * (0.25 + 1.2 * glint); gl_FragColor = vec4(vec3(1.0, 0.95, 0.85), a); }`,
        { uniforms: { uHF: ext.uHF, uPR: { value: 800 } }, opts: { transparent: true, depthWrite: false } }));
      m.frustumCulled = false; m.renderOrder = 7; scene.add(m); F = F || {}; F.fluffMat = m.material; }

    // 蝴蝶（山上樸素的：褐色眼蝶、米白絹粉蝶、灰褐小灰蝶）：停在陽光照到的花草上，翅膀慢慢開合曬太陽；偶爾飛一小段再停下
    F = F || {}; F.bugs = [];
    const wingTex = (kind) => { const c = document.createElement('canvas'); c.width = 128; c.height = 192; const g = c.getContext('2d');
      const fore = new Path2D('M0 64 C30 30 80 8 122 14 C128 40 118 78 104 96 C70 104 30 104 0 104 Z'), hind = new Path2D('M0 100 C40 98 86 104 96 124 C98 150 78 178 50 184 C26 186 8 168 0 150 Z');
      const base = [['#8c6b4b', '#5c4431'], ['#eeebe2', '#d6d2c6'], ['#b7b1a6', '#8d877d']][kind];   // 山上樸素的蝴蝶：褐色的眼蝶、米白的絹粉蝶、灰褐的小灰蝶
      for (const path of [hind, fore]) { const gr = g.createRadialGradient(0, 100, 4, 0, 100, 130); gr.addColorStop(0, base[1]); gr.addColorStop(0.45, base[0]); gr.addColorStop(1, base[0]); g.fillStyle = gr; g.fill(path); }
      const eye = (x, y, r) => { g.fillStyle = '#d9b25a'; g.beginPath(); g.arc(x, y, r * 1.45, 0, Math.PI * 2); g.fill(); g.fillStyle = '#1e1a16'; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.fillStyle = '#f4f1e8'; g.beginPath(); g.arc(x + r * 0.2, y - r * 0.2, r * 0.32, 0, Math.PI * 2); g.fill(); };   // 眼紋：黃圈、黑底、白點
      g.save(); g.clip(fore);
      if (kind === 0) { g.fillStyle = 'rgba(214,190,150,.35)'; g.beginPath(); g.ellipse(84, 52, 26, 12, -0.5, 0, Math.PI * 2); g.fill(); eye(98, 34, 6); }   // 眼蝶：前翅一道淡淡的亮帶，翅尖一個眼紋
      if (kind === 1) { g.strokeStyle = 'rgba(48,46,42,.7)'; g.lineWidth = 2.2; for (const [x1, y1] of [[116, 22], [120, 50], [108, 82], [70, 100]]) { g.beginPath(); g.moveTo(0, 90); g.quadraticCurveTo(x1 * 0.45, (90 + y1) / 2, x1, y1); g.stroke(); } g.lineWidth = 2; g.stroke(fore); }   // 絹粉蝶：深灰色的翅脈
      if (kind === 2) { g.fillStyle = '#3a342e'; for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(60 + k * 10, 92 - k * 12, 2.4, 0, Math.PI * 2); g.fill(); } g.strokeStyle = '#f3f0e8'; g.lineWidth = 3; g.stroke(fore); }   // 小灰蝶：一排小黑點、白色細邊
      g.restore(); g.save(); g.clip(hind);
      if (kind === 0) { eye(46, 150, 5); eye(66, 142, 3.5); }
      if (kind === 1) { g.strokeStyle = 'rgba(48,46,42,.7)'; g.lineWidth = 2.2; for (const [x1, y1] of [[90, 130], [76, 168], [44, 182]]) { g.beginPath(); g.moveTo(0, 104); g.quadraticCurveTo(x1 * 0.45, (104 + y1) / 2, x1, y1); g.stroke(); } g.lineWidth = 2; g.stroke(hind); }
      if (kind === 2) { g.fillStyle = '#3a342e'; for (let k = 0; k < 5; k++) { g.beginPath(); g.arc(30 + k * 12, 168 - k * 9, 2.2, 0, Math.PI * 2); g.fill(); } g.fillStyle = '#c9864a'; g.beginPath(); g.arc(62, 160, 3, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#f3f0e8'; g.lineWidth = 3; g.stroke(hind); }
      g.restore(); g.strokeStyle = 'rgba(40,35,30,.28)'; g.lineWidth = 1;   // 翅脈
      for (const [x1, y1] of [[110, 30], [114, 60], [100, 88], [80, 120], [70, 160], [40, 178]]) { g.beginPath(); g.moveTo(0, 100); g.quadraticCurveTo(x1 * 0.4, (100 + y1) / 2, x1, y1); g.stroke(); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; texs.push(t); return t; };
    const wingMat = (tex) => shader(`varying vec2 vUv; varying vec3 vN; varying vec3 vW; void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      `${ATM} uniform sampler2D uMap; varying vec2 vUv; varying vec3 vN; varying vec3 vW; void main(){ vec4 t = texture2D(uMap, vUv); if (t.a < 0.5) discard; vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
        vec3 v = normalize(vW - uCam); float wrap = clamp((dot(n, uSun) + 0.4) / 1.4, 0.0, 1.0), thru = pow(max(dot(v, uSun), 0.0), 2.0);   // 逆光時陽光從翅膀透過來
        vec3 c = t.rgb * (vec3(0.6, 0.62, 0.7) + uSunCol * (1.0 - 0.6 * cloudSh(vW)) * (wrap * 0.8 + thru * 0.7)); gl_FragColor = vec4(atmos(c, vW), 1.0); }`, { uniforms: { uMap: { value: tex } }, opts: { side: THREE.DoubleSide } });
    const sunlitSpot = (x0, z0, r) => { for (let tries = 0; tries < 30; tries++) { const x = x0 + (Math.random() - 0.5) * 2 * r, z = z0 + (Math.random() - 0.5) * 2 * r; if (qOf(x, z) < 0.85 && visAt(x, z) > (tries < 20 ? 0.6 : 0.25) && polyDist(CREEK, x, z) > 1.5 && lakeDm(x, z) > 1.5) return [x, hAt(x, z) + 0.7 + Math.random() * 0.25, z]; } return null; };   // 找不到陽光，半陰的地方也可以
    const wtex = [0, 1, 2].map(wingTex), wmats = wtex.map(wingMat), bodyMat = litMat({ vis: 1 });
    // 身體：頭（前）、胸、細長的腹（後）、兩根前端膨大的觸角；牠的前方是 +z
    const bodyGeo = mergeAll([colorize(new THREE.SphereGeometry(0.0032, 8, 6).translate(0, 0, 0.0085), [0.12, 0.11, 0.1]), colorize(new THREE.SphereGeometry(0.0042, 8, 6).scale(1, 1, 1.4), [0.18, 0.16, 0.14]),
      colorize(new THREE.CylinderGeometry(0.0028, 0.0012, 0.02, 6).rotateX(Math.PI / 2).translate(0, 0, -0.014), [0.2, 0.18, 0.15]),
      ...[-1, 1].map((sx) => colorize(limb(V3(sx * 0.0015, 0.001, 0.01), V3(sx * 0.006, 0.007, 0.024), 0.0004, 0.0004), [0.12, 0.11, 0.1])),
      ...[-1, 1].map((sx) => colorize(new THREE.SphereGeometry(0.0011, 6, 4).translate(sx * 0.006, 0.007, 0.024), [0.12, 0.11, 0.1]))]);
    for (let b = 0; b < (coarse ? 8 : 14); b++) { const k = b % 3, sz = k === 2 ? 0.75 : 1;
      const wing = (side) => { const g = new THREE.PlaneGeometry(0.032, 0.048); g.translate(0.016, 0, 0); g.rotateX(-Math.PI / 2); g.scale(1, 1, -1);   // 鉸鏈在身體上（x=0），畫布上方（前翅）朝 +z
        if (side < 0) g.scale(-1, 1, 1); return new THREE.Mesh(keepG(g), wmats[k]); };
      const grp = new THREE.Group(), wl = wing(-1), wr = wing(1); grp.add(new THREE.Mesh(bodyGeo, bodyMat), wl, wr); grp.scale.setScalar(1.25 * sz); scene.add(grp);
      const home = b < 6 ? [START.x + (Math.random() - 0.5) * 16, START.z - 3 - Math.random() * 14] : CREEK[60 + Math.floor(Math.random() * 80)];   // 出發點前面、平地小溪沿岸（不在瀑布的岩坡上）
      const at = sunlitSpot(home[0], home[1], 8) || [home[0], hAt(home[0], home[1]) + 0.75, home[1]];
      grp.position.set(...at); grp.rotation.y = Math.random() * 6.28; F.bugs.push({ kind: 'fly', grp, wl, wr, home, t: Math.random() * 10, next: 4 + Math.random() * 14, from: null, to: null, fT: 0, ph: Math.random() * 6 }); }
    // 蜻蜓：停在小溪邊的草尖上，翅膀平平張開，偶爾振一下翅膀、換個位置
    for (let b = 0; b < 7; b++) { const mat = litMat({ vis: 1 }), wmat = litMat({ vis: 1, alpha: 0.4 }), grp = new THREE.Group();
      grp.add(new THREE.Mesh(keepG(colorize(new THREE.CylinderGeometry(0.0022, 0.0016, 0.07, 6).rotateX(Math.PI / 2).translate(0, 0, -0.012), b % 3 === 2 ? [0.75, 0.28, 0.16] : [0.14, 0.45, 0.78])), mat), new THREE.Mesh(keepG(colorize(new THREE.SphereGeometry(0.0045, 8, 6).translate(0, 0, 0.026), [0.2, 0.35, 0.4])), mat));
      const wings = []; for (const [sx, zz] of [[1, 0.012], [-1, 0.012], [1, 0.0], [-1, 0.0]]) { const g = new THREE.CircleGeometry(1, 12); g.scale(0.022, 0.0045, 1); g.translate(0.022, 0, 0); g.rotateX(-Math.PI / 2); if (sx < 0) g.scale(-1, 1, 1); g.translate(0, 0, zz);
        const w = new THREE.Mesh(keepG(colorize(g, [0.9, 0.93, 0.95])), wmat); wings.push(w); grp.add(w); }
      const ci = 50 + Math.floor(b / 7 * 70 + Math.random() * 6), [cx, cz] = CREEK[ci], side = Math.random() < 0.5 ? -1 : 1, px = cx + side * (0.9 + Math.random() * 0.8), pz = cz + (Math.random() - 0.5) * 2;   // 出發點附近那段小溪
      grp.position.set(px, hAt(px, pz) + 0.95, pz); grp.rotation.y = Math.random() * 6.28; grp.scale.setScalar(1.7); scene.add(grp);
      F.bugs.push({ kind: 'drag', grp, wings, home: [cx, cz], t: Math.random() * 10, next: 6 + Math.random() * 15, from: null, to: null, fT: 0, ph: 0 }); }
    // 鳥群：偶爾一小群鳥從高空飛過
    F.birds = []; F.flockT = 12 + Math.random() * 20;
    for (let b = 0; b < 8; b++) { const mat = litMat({ vis: 0.6 }), grp = new THREE.Group(), body = new THREE.Mesh(keepG(colorize(new THREE.SphereGeometry(0.09, 6, 4).scale(0.7, 0.6, 1.8), [0.16, 0.15, 0.16])), mat);
      const wing = (s) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.08, s * 0.42, 0, -0.02, 0, 0, -0.1], 3)); g.computeVertexNormals(); return new THREE.Mesh(keepG(colorize(g, [0.16, 0.15, 0.16])), mat); };
      const wl = wing(-1), wr = wing(1); grp.add(body, wl, wr); grp.visible = false; scene.add(grp); F.birds.push({ grp, wl, wr, off: V3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 8), ph: Math.random() * 6 }); }
  }
  // 和草一樣的風（顯示卡上 windAt 的同一個算法），讓停在草尖的蝴蝶、蜻蜓跟著草一起動
  function gustJS(x, z, t) { const qx = x * 0.05 - 0.8 * t * 0.32, qz = z * 0.05 + 0.6 * t * 0.32; return vnoise(qx, qz) * 0.6 + vnoise(qx * 2.4 + 7, qz * 2.4 + 7) * 0.3 + vnoise(qx * 5 + 3, qz * 5 + 3) * 0.1; }
  const windJS = (x, z, t) => sstep(0.42, 0.86, Math.max(gustJS(x, z, t), gustJS(x, z, t - 0.6) * 0.85));
  function fauna(dt) {
    if (!F || !F.bugs) return; const t = S.t;
    const near = (coarse ? 12 : 19) * 0.7;
    for (const b of F.bugs) { b.t += dt; b.grp.visible = Math.hypot(b.grp.position.x - S.x, b.grp.position.z - S.z) < near;
      if (!b.to) { b.next -= dt;
        if (!b.rest) b.rest = b.grp.position.clone();
        const wa = windJS(b.rest.x, b.rest.z, t), lean = (0.05 + 0.72 * wa) * 0.75;   // 停著：跟著草尖一起被風吹
        b.grp.position.set(b.rest.x + 0.8 * lean, b.rest.y - 0.3 * lean * lean, b.rest.z - 0.6 * lean);
        const pd = Math.hypot(b.rest.x - S.x, b.rest.z - S.z);
        if ((pd < 2.6 || (wa > 0.7 && Math.random() < dt * 1.5)) && b.next > 0.3) { b.next = 0; b.flee = true; }   // 有人走近、或大陣風吹來：飛走
        if (b.kind === 'fly') { const open = 0.25 + 1.25 * (0.5 + 0.5 * Math.cos(b.t * 0.7 + b.ph)); b.wl.rotation.z = -open; b.wr.rotation.z = open; }   // 停著：翅膀慢慢開合曬太陽
        else { const q = Math.max(0, Math.sin(b.t * 9)) * (Math.sin(b.t * 0.6 + b.ph) > 0.93 ? 0.25 : 0); b.wings.forEach((w, i) => (w.rotation.z = (i % 2 ? -1 : 1) * q)); }   // 偶爾振一下翅膀
        if (b.next <= 0) { const r = b.flee ? 9 : (b.kind === 'fly' ? 4 : 3); let to = null; const ax = b.grp.position.x - S.x, az = b.grp.position.z - S.z, al = Math.hypot(ax, az) || 1;
          for (let k = 0; k < 30 && !to; k++) { let x = b.grp.position.x + (Math.random() - 0.5) * 2 * r, z = b.grp.position.z + (Math.random() - 0.5) * 2 * r;
            if (b.flee) { x += ax / al * r * 0.6; z += az / al * r * 0.6; if (Math.hypot(x - S.x, z - S.z) < 5) continue; }   // 往離開你的方向飛
            if (qOf(x, z) > 0.85 || (b.kind === 'fly' && lakeDm(x, z) < 1.5)) continue; if (b.kind === 'fly' && (visAt(x, z) < (k < 20 ? 0.5 : 0.2) || polyDist(CREEK, x, z) < 1.5)) continue; if (b.kind === 'drag' && Math.abs(polyDist(CREEK, x, z) - 1.4) > 1.0 && lakeDm(x, z) > 2) continue;
            to = new THREE.Vector3(x, hAt(x, z) + (b.kind === 'fly' ? 0.7 + Math.random() * 0.25 : 0.85), z); }
          if (to) { b.from = b.grp.position.clone(); b.to = to; b.fT = 0; b.dur = b.from.distanceTo(to) / ((b.kind === 'fly' ? 1.2 : 2.5) * (b.flee ? 1.8 : 1)) + 0.4; } else b.next = 3; b.flee = false; } }
      else { b.fT += dt / b.dur; const k = Math.min(1, b.fT), e = k * k * (3 - 2 * k), p = b.from.clone().lerp(b.to, e); p.y += Math.sin(Math.PI * k) * (b.kind === 'fly' ? 0.6 : 0.3) + (b.kind === 'fly' ? Math.sin(b.t * 7) * 0.05 : 0);
        b.grp.position.copy(p); b.grp.rotation.y = Math.atan2(b.to.x - b.from.x, b.to.z - b.from.z);
        if (b.kind === 'fly') { const f = 0.9 + 0.75 * Math.sin(b.t * 24); b.wl.rotation.z = -f; b.wr.rotation.z = f; } else b.wings.forEach((w, i) => (w.rotation.z = (i % 2 ? -1 : 1) * Math.sin(b.t * 60) * 0.35));
        if (k >= 1) { b.rest = b.to.clone(); b.to = null; b.next = (b.kind === 'fly' ? 6 : 10) + Math.random() * 16; b.grp.rotation.y += (Math.random() - 0.5) * 2; } } }
    // 鳥群
    F.flockT -= dt;
    if (F.flockT < 0 && !F.flock) { const a = Math.random() * Math.PI * 2, dist = 90 + Math.random() * 90, dir = new THREE.Vector3(Math.cos(a + Math.PI / 2), 0, Math.sin(a + Math.PI / 2));
      const c = new THREE.Vector3(S.x + Math.cos(a) * dist * 0.4, S.y + 45 + Math.random() * 35, S.z + Math.sin(a) * dist * 0.4); F.flock = { p: c.clone().addScaledVector(dir, -220), dir, life: 0 }; F.birds.forEach((b) => (b.grp.visible = true)); }
    if (F.flock) { const fl = F.flock; fl.life += dt; fl.p.addScaledVector(fl.dir, 13 * dt);
      F.birds.forEach((b, i) => { const p = fl.p.clone().add(b.off).addScaledVector(fl.dir, -Math.abs(i - 3.5) * 2.2); b.grp.position.copy(p); b.grp.rotation.y = Math.atan2(fl.dir.x, fl.dir.z); b.grp.scale.setScalar(2.2);
        const fl2 = Math.sin(t * 9 + b.ph) * (Math.sin(t * 0.8 + b.ph) > 0.3 ? 0.7 : 0.1); b.wl.rotation.z = fl2; b.wr.rotation.z = -fl2; });
      if (fl.life > 36) { F.flock = null; F.flockT = 35 + Math.random() * 45; F.birds.forEach((b) => (b.grp.visible = false)); } }
  }

  /* ---------- 石頭模型：rocks.bin（models/rocks/make_rocks.py 做的，七顆各約 700 面）＋ 顏色、法線貼圖；載入好了才放進場景 ---------- */
  function rocks(list) {
    const url = (f) => new URL('../models/rocks/' + f + '?v=1', SRC).href, sc0 = scene;
    const tl = new THREE.TextureLoader(), tex = (f) => { const t = tl.load(url(f)); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; texs.push(t); return t; };
    const diff = tex('diff.jpg'), nor = tex('nor.jpg');
    fetch(url('rocks.bin')).then((r) => r.arrayBuffer()).then((buf) => { if (scene !== sc0) return;
      const dv = new DataView(buf), n = dv.getUint32(0, true); let o = 4; const kinds = [];
      for (let k = 0; k < n; k++) { const nv = dv.getUint32(o, true), ni = dv.getUint32(o + 4, true); o += 8;
        const f = (c) => { const a = new Float32Array(buf.slice(o, o + nv * c * 4)); o += nv * c * 4; return a; }, P = f(3), Nn = f(3), UV = f(2), I = new Uint16Array(buf.slice(o, o + ni * 2)); o += ni * 2; o = (o + 3) & ~3;
        const g = keepG(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(Nn, 3)); g.setAttribute('uv', new THREE.BufferAttribute(UV, 2)); g.setIndex(new THREE.BufferAttribute(I, 1));
        let r = 0; for (let v = 0; v < nv; v++) r = Math.max(r, Math.hypot(P[v * 3], P[v * 3 + 2])); kinds.push({ g, r, items: [] }); }
      list.forEach((it) => kinds[Math.floor(hash(it[0] * 3.1 + 1, it[2] * 1.7 + 2) * n) % n].items.push(it));
      const mat = shader(`attribute vec4 aI; uniform vec3 uCam; varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying vec4 vI;
        void main(){ vUv = uv; vI = aI; vN = normalize(mat3(modelMatrix * instanceMatrix) * normal); vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vec3 b = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; w.xyz = mix(b - vec3(0.0, 0.05, 0.0), w.xyz, smoothstep(${(coarse ? 12 : 19).toFixed(1)}, ${(coarse ? 12 * 0.6 : 19 * 0.6).toFixed(1)}, length(b.xz - uCam.xz)));   // 石頭藏在草裡：草沒有長到的遠處就不顯示
          vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        `${ATM} uniform sampler2D uDiff; uniform sampler2D uNor; varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying vec4 vI;
        void main(){ vec3 N = normalize(vN), dp1 = dFdx(vW), dp2 = dFdy(vW); vec2 du1 = dFdx(vUv), du2 = dFdy(vUv);   // 法線貼圖（用螢幕上的變化算切線，不必另外存）
          vec3 p2 = cross(dp2, N), p1 = cross(N, dp1), T = p2 * du1.x + p1 * du2.x, B = p2 * du1.y + p1 * du2.y; float iv = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
          vec3 n = normalize(mat3(T * iv, B * iv, N) * (texture2D(uNor, vUv).xyz * 2.0 - 1.0));
          vec3 a = texture2D(uDiff, vUv).rgb * vI.xyz;
          vec3 amb = mix(vec3(0.3, 0.32, 0.42), vec3(0.98, 0.94, 0.88), 0.5 * n.y + 0.5); float wrap = clamp((dot(n, uSun) + 0.3) / 1.3, 0.0, 1.0);
          vec3 c = a * (amb * 0.7 + uSunCol * vI.w * (1.0 - 0.6 * cloudSh(vW)) * wrap * 0.95); gl_FragColor = vec4(atmos(c, vW), 1.0); }`,
        { uniforms: { uDiff: { value: diff }, uNor: { value: nor } }, opts: DERIV });
      const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e = new THREE.Euler();
      kinds.forEach(({ g, r, items }) => { if (!items.length) return; const im = new THREE.InstancedMesh(g, mat, items.length), ai = new Float32Array(items.length * 4);
        items.forEach((it, i) => { const s = it[3] * 1.15 / r, t = 1.25 + 0.3 * it[4]; ai.set([t, t, t * 0.97, it[5]], i * 4);
          im.setMatrixAt(i, m4.compose(new THREE.Vector3(it[0], it[1], it[2]), q4.setFromEuler(e.set((it[4] - 0.5) * 0.25, it[4] * 40.0, (hash(it[0], it[2]) - 0.5) * 0.25)), new THREE.Vector3(s, s * (0.8 + 0.4 * hash(it[2], it[0])), s))); });
        g.setAttribute('aI', new THREE.InstancedBufferAttribute(ai, 4)); im.frustumCulled = false; scene.add(im);
        // 草的遮罩：把這顆石頭貼地那一圈（埋進地裡、或離地很近的頂點）的外框畫進去，草就剛好長到石頭邊
        const P = g.attributes.position.array, v = new THREE.Vector3(), { m, SM, cs } = STONEM;
        items.forEach((it, i) => { im.getMatrixAt(i, m4); const pts = [];
          for (let k = 0; k < P.length; k += 3) { v.set(P[k], P[k + 1], P[k + 2]).applyMatrix4(m4); if (v.y < hAt(v.x, v.z) + 0.12) pts.push([v.x, v.z]); }
          if (pts.length < 3) return; pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
          const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], hi = [];   // 外框（凸包）
          for (const q of pts) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
          for (let k = pts.length - 1; k >= 0; k--) { const q = pts[k]; while (hi.length > 1 && cr(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
          const H = lo.slice(0, -1).concat(hi.slice(0, -1)); if (H.length < 3) return;
          let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; H.forEach(([x, z]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); });
          for (let j = Math.max(0, Math.floor((z0 + L) / cs)); j <= Math.min(SM - 1, Math.ceil((z1 + L) / cs)); j++) for (let ii = Math.max(0, Math.floor((x0 + L) / cs)); ii <= Math.min(SM - 1, Math.ceil((x1 + L) / cs)); ii++) {
            const q = [(ii + 0.5) * cs - L, (j + 0.5) * cs - L]; let inside = true; for (let k = 0; k < H.length; k++) if (cr(H[k], H[(k + 1) % H.length], q) < 0) { inside = false; break; }
            if (inside) m[j * SM + ii] = 255; } }); });
    stoneTex.needsUpdate = true;
    }).catch(() => {});
  }

  /* ---------- 小溪兩岸：圓潤的淺灰白石頭（一堆一堆，有的半泡在水裡）、水面上的小圓葉、水邊的小花 ---------- */
  /* ---------- 白狼（房主做的模型：models/wolf/wolf-lite.glb，骨架 + 13 個動作；make_wolf.py 瘦身、quantize-glb.mjs --small 壓縮） ---------- */
  let W = null, WFR = null;   // 狼：{ holder, mixer, act{}, pose, q[] 排好要做的事, bond 劇本… }；WFR：判斷在不在畫面裡
  // 讀 GLB：節點（骨頭）、蒙皮網格、動作。支援 quantize-glb.mjs 的格式（座標 16 位元＋還原用的偏移縮放、法線／顏色／權重是正規化的整數、旋轉 16 位元）
  function parseSkinnedGlb(buf) {
    const dv = new DataView(buf); let off = 12, json = null, bin = 0;
    while (off < buf.byteLength) { const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true); if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len))); else if (type === 0x004e4942) bin = off + 8; off += 8 + len; }
    const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }, ARR = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array, 5122: Int16Array, 5120: Int8Array }, DIV = { 5121: 255, 5122: 32767, 5120: 127, 5123: 65535 };
    const raw = (i) => { const a = json.accessors[i], n = SIZE[a.type], C = ARR[a.componentType]; let arr;
      if (a.bufferView !== undefined) { const bv = json.bufferViews[a.bufferView], st = bin + (bv.byteOffset || 0) + (a.byteOffset || 0); arr = new C(buf.slice(st, st + a.count * n * C.BYTES_PER_ELEMENT)); } else arr = new C(a.count * n);
      if (a.sparse) { const sp = a.sparse, IC = ARR[sp.indices.componentType], ib = json.bufferViews[sp.indices.bufferView], vb = json.bufferViews[sp.values.bufferView];   // 稀疏資料（形狀變化只動到大腿附近的頂點）
        const is = bin + (ib.byteOffset || 0) + (sp.indices.byteOffset || 0), vs = bin + (vb.byteOffset || 0) + (sp.values.byteOffset || 0);
        const idx = new IC(buf.slice(is, is + sp.count * IC.BYTES_PER_ELEMENT)), val = new C(buf.slice(vs, vs + sp.count * n * C.BYTES_PER_ELEMENT));
        for (let k = 0; k < sp.count; k++) for (let j = 0; j < n; j++) arr[idx[k] * n + j] = val[k * n + j]; }
      return { a, n, arr }; };
    const floats = (i) => { const { a, n, arr } = raw(i); if (arr instanceof Float32Array) return arr; const f = new Float32Array(arr.length);
      if (a.extras && a.extras.q) { const { o, s } = a.extras.q; for (let j = 0; j < arr.length; j++) f[j] = o[j % n] + s[j % n] * arr[j] / 32767; }
      else { const d = a.normalized ? DIV[a.componentType] : 1; for (let j = 0; j < arr.length; j++) f[j] = Math.max(-1, arr[j] / d); }
      return f; };
    const attr = (i) => { const { a, n, arr } = raw(i); if (a.extras && a.extras.q) return new THREE.BufferAttribute(floats(i), n); return new THREE.BufferAttribute(arr, n, !!a.normalized); };
    const skin = json.skins[0], jointSet = new Set(skin.joints);
    const nodes = json.nodes.map((n, i) => { const o = jointSet.has(i) ? new THREE.Bone() : new THREE.Group(); o.name = 'w' + i; o.userData.bone = n.name;
      if (n.translation) o.position.fromArray(n.translation); if (n.rotation) o.quaternion.fromArray(n.rotation); if (n.scale) o.scale.fromArray(n.scale); return o; });
    json.nodes.forEach((n, i) => (n.children || []).forEach((c) => nodes[i].add(nodes[c])));
    const root = new THREE.Group(); json.scenes[0].nodes.forEach((i) => root.add(nodes[i])); root.updateMatrixWorld(true);
    const ibm = floats(skin.inverseBindMatrices), bones = skin.joints.map((j) => nodes[j]), inv = bones.map((_, k) => new THREE.Matrix4().fromArray(ibm, k * 16));
    const skeleton = new THREE.Skeleton(bones, inv), meshes = [];
    json.nodes.forEach((n, i) => { if (n.mesh === undefined) return; json.meshes[n.mesh].primitives.forEach((p, k) => {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', attr(p.attributes.POSITION)); g.setAttribute('normal', attr(p.attributes.NORMAL));
      if (p.attributes.COLOR_0 !== undefined) g.setAttribute('color', attr(p.attributes.COLOR_0));
      g.setAttribute('skinIndex', attr(p.attributes.JOINTS_0)); g.setAttribute('skinWeight', attr(p.attributes.WEIGHTS_0)); g.setIndex(attr(p.indices));
      if (p.targets && p.targets.length) {   // 形狀變化（FoldedThigh：坐下、趴下時大腿肌肉的體積修正），存的是和原本形狀的差
        g.morphAttributes.position = p.targets.map((t) => attr(t.POSITION)); if (p.targets[0].NORMAL !== undefined) g.morphAttributes.normal = p.targets.map((t) => attr(t.NORMAL)); g.morphTargetsRelative = true; }
      g.userData.mat = json.materials[p.material].name; meshes.push({ g, parent: nodes[i], name: 'wm' + i + '_' + k, weights: json.meshes[n.mesh].weights }); }); });
    const clips = {};
    (json.animations || []).forEach((an) => { const tracks = an.channels.map((ch) => { const smp = an.samplers[ch.sampler], name = 'w' + ch.target.node, t = floats(smp.input), v = floats(smp.output);
        if (ch.target.path === 'rotation') return new THREE.QuaternionKeyframeTrack(name + '.quaternion', t, v);
        if (ch.target.path === 'translation') return new THREE.VectorKeyframeTrack(name + '.position', t, v);
        if (ch.target.path === 'scale') return new THREE.VectorKeyframeTrack(name + '.scale', t, v);
        if (ch.target.path === 'weights') return json.meshes[json.nodes[ch.target.node].mesh].primitives.map((_, k) => new THREE.NumberKeyframeTrack('wm' + ch.target.node + '_' + k + '.morphTargetInfluences', t, v));   // 每一塊網格都要跟著動
        return null; }).flat().filter(Boolean);
      clips[an.name] = new THREE.AnimationClip(an.name, -1, tracks); });
    return { root, meshes, skeleton, clips };
  }
  // 狼的材質：和草原其他東西一樣的天光＋太陽（包覆的側光），毛在逆光時邊緣透亮；會跟著骨架動。uGlow：化成光時用
  function wolfMaterial(hair) {
    return keepM(new THREE.ShaderMaterial({ uniforms: Object.assign({}, U, { uVis: { value: 1 }, uGlow: { value: 0 }, uDis: { value: 0 }, uAlpha: { value: 1 }, uWB: { value: 0 }, uCov: { value: 0 }, uGC: grass ? grass.material.uniforms.uGC : { value: null }, uHair: { value: hair ? 1 : 0 } }), side: THREE.DoubleSide,
      vertexShader: `#include <common>
        #include <morphtarget_pars_vertex>
        #include <skinning_pars_vertex>
        attribute vec3 color; varying vec3 vC; varying vec3 vN; varying vec3 vW; varying vec3 vL;
        void main(){ vC = pow(color, vec3(1.0 / 2.2)); vec3 objectNormal = normal;   // 模型的顏色是線性值，換成和草原其他東西一樣的顏色空間
          #include <morphnormal_vertex>
          #include <skinbase_vertex>
          #include <skinnormal_vertex>
          vec3 transformed = position;
          #include <morphtarget_vertex>
          #include <skinning_vertex>
          vL = transformed; vN = normalize(mat3(modelMatrix) * objectNormal); vec4 w = modelMatrix * vec4(transformed, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `${ATM} ${NOISE} uniform float uVis; uniform float uGlow; uniform float uDis; uniform float uAlpha; uniform float uWB; uniform float uCov; uniform sampler2D uGC; uniform float uHair; varying vec3 vC; varying vec3 vN; varying vec3 vW; varying vec3 vL;
        void main(){ vec3 n = normalize(vN); vec3 v = normalize(vW - uCam);   // 毛片是雙面的：背面也用原本朝外的方向打光（翻過來會變成朝向身體裡面，看起來灰暗）
          float wrap = clamp((dot(n, uSun) + 0.45) / 1.45, 0.0, 1.0), rim = pow(1.0 - abs(dot(n, -v)), 2.0), back = pow(max(dot(v, uSun), 0.0), 3.0);
          vec3 amb = mix(vec3(0.42, 0.44, 0.52), vec3(1.0, 0.97, 0.92), 0.5 * n.y + 0.5);
          vec3 c = vC * (amb * 0.62 + uSunCol * uVis * (1.0 - 0.5 * cloudSh(vW)) * (wrap * 0.9 + (0.25 + 0.6 * back) * rim * uHair));   // 逆光時毛的邊緣透亮
          // 遠處沒有畫真的草：用草的顏色把身體下半段蓋起來，草尖高高低低（一根根直向的雜訊），看起來像腳藏在草裡
          if (uCov > 0.0) { float hy = vW.y - uWB; vec2 vd2 = normalize(vW.xz - uCam.xz); float sc = dot(vW.xz, vec2(-vd2.y, vd2.x));
            float bl = vn(vec2(sc * 9.0, 3.7)) * 0.65 + vn(vec2(sc * 31.0, 9.1)) * 0.35, hc = 0.5 + 0.4 * bl;   // 草叢的高低（約 0.5～0.9 公尺）
            float tip = vn(vec2(sc * 70.0, 1.3));                                                                  // 一根根草尖：越上面越稀疏
            float m = (1.0 - smoothstep(hc - 0.03, hc + 0.01, hy)) * step(smoothstep(hc * 0.55, hc, hy) * 0.8, tip) * uCov;
            vec3 gc = texture2D(uGC, (((vW.xz + ${L.toFixed(1)}) / ${(2 * L).toFixed(1)}) * ${(N - 1).toFixed(1)} + 0.5) / ${N.toFixed(1)}).rgb;   // 腳下地面的顏色（和遠處的草地同一個）
            vec3 g = gc * mix(1.0, 1.07, smoothstep(hc * 0.5, hc, hy));   // 地面顏色已經算好光影：直接用，不再另外打光（不然會比旁邊的草地暗一階）；草尖稍亮
            g *= 1.0 - 0.22 * cloudSh(vW);   // 雲影：和地面同一套
            { vec2 WD2 = normalize(vec2(0.8, -0.6)), q0 = vW.xz * 0.05 - WD2 * uT * 0.32; float wn = vn(q0) * 0.6 + vn(q0 * 2.4 + 7.0) * 0.3 + vn(q0 * 5.0 + 3.0) * 0.1;   // 遠處的草浪：和地面同一套算法，草浪經過時假草跟著變亮
              float wa = smoothstep(0.42, 0.86, wn), streak = vn(vec2(dot(vW.xz, WD2) * 0.6, dot(vW.xz, vec2(-WD2.y, WD2.x)) * 4.0) - WD2 * uT * 1.2);
              g *= 1.0 + wa * (0.34 + 0.14 * streak) - 0.1; g = mix(g, g * vec3(1.12, 1.1, 0.88), wa * 0.6); }
            c = mix(c, g, m); }
          // 化成光：毛的邊緣先透出暖光、身體微微提亮；接著從腳下往上、不規則地一點一點散開，散開的邊緣是亮金色
          vec3 warm = vec3(1.0, 0.86, 0.62);
          c = mix(c, c * 1.2 + warm * 0.08, uGlow * 0.6) + warm * uGlow * (0.12 + 1.3 * rim * (0.6 + 0.4 * uHair));
          if (uDis > 0.0) { float f = (0.6 * vn(vL.xz * 9.0 + vL.y * 5.0) + 0.4 * vn(vL.xy * 26.0 + 3.0)) * 0.55 + clamp(vL.y / 1.3, 0.0, 1.0) * 0.45;
            if (f < uDis) discard; float edge = 1.0 - smoothstep(0.0, 0.06, f - uDis); c = mix(c, warm * 2.4, edge); }
          gl_FragColor = vec4(atmos(c, vW), uAlpha); }` }));
  }
  function wolfLoad() {
    const sc0 = scene;
    return fetch(new URL('../models/wolf/wolf-lite.glb?v=4', SRC).href).then((r) => r.arrayBuffer()).then((buf) => { if (scene !== sc0) return;
      const P = parseSkinnedGlb(buf), mHair = wolfMaterial(true), mBody = wolfMaterial(false);
      P.meshes.forEach(({ g, parent, name, weights }) => { keepG(g); const m = new THREE.SkinnedMesh(g, g.userData.mat === 'Guard_hairs' ? mHair : mBody); m.name = name; m.frustumCulled = false;
        if (g.morphAttributes.position) { m.updateMorphTargets(); if (weights) weights.forEach((w, k) => { m.morphTargetInfluences[k] = w; }); } parent.add(m); });
      P.root.updateMatrixWorld(true); P.root.traverse((m) => { if (m.isSkinnedMesh) m.bind(P.skeleton, m.matrixWorld); });   // 先更新位置再綁骨架
      const holder = new THREE.Group(), tilt = new THREE.Group(); holder.scale.setScalar(WS); holder.add(tilt); tilt.add(P.root); scene.add(holder);   // tilt：上下坡時身體跟著傾斜
      const mixer = new THREE.AnimationMixer(P.root), act = {}; for (const k in P.clips) act[k] = mixer.clipAction(P.clips[k]);
      const byBone = {}; P.root.traverse((o) => { if (o.userData.bone) byBone[o.userData.bone] = o; });
      holder.updateMatrixWorld(true); const rq = P.root.getWorldQuaternion(new THREE.Quaternion());   // 眼珠朝前的方向（眼珠骨頭自己的座標）：模型的前方是 -x
      const eyes = ['EyeL', 'EyeR'].map((n) => byBone[n]).filter(Boolean).map((b) => [b, new THREE.Vector3(-1, 0, 0).applyQuaternion(rq).applyQuaternion(b.getWorldQuaternion(new THREE.Quaternion()).invert())]);   // 用原本的骨頭名稱找（新版模型的節點編號不一樣）
      // 上得去的稜線：從盆底（q 0.55）直直往上到稜線（q 0.96），一路都不太陡、不經過湖
      const ridges = [];
      // 閉眼：取睡覺動作裡眼皮閉著的樣子（上下眼皮，和眨眼時會微微移動的眼珠），點頭致意時慢慢闔上
      const lids = ['LidTopL', 'LidBottomL', 'LidTopR', 'LidBottomR', 'EyeL', 'EyeR'].map((n) => { const b = byBone[n], tk = (c, k) => b && P.clips[c] && P.clips[c].tracks.find((t) => t.name === b.name + '.' + k), tq = tk('Sleep', 'quaternion'), tp = tk('Sleep', 'position'), oq = tk('Sit', 'quaternion'), op = tk('Sit', 'position');
        return tq && tp && oq && op ? [b, new THREE.Quaternion().fromArray(tq.values, Math.floor(tq.times.length / 2) * 4), new THREE.Vector3().fromArray(tp.values, Math.floor(tp.times.length / 2) * 3),
          new THREE.Quaternion().fromArray(oq.values, 0), new THREE.Vector3().fromArray(op.values, 0)] : null; }).filter(Boolean);   // 張開的眼皮：坐姿動作一開始的樣子   // 閉著的眼皮：上眼皮往下、下眼皮往上（主要是位置，再加一點轉動）
      for (let k = 0; k < 72; k++) { const th = (k / 72) * Math.PI * 2; let ok = true, px = null, pz = null;
        for (let q = 0.55; q <= 0.965 && ok; q += 0.01) { const x = Math.cos(th) * AX * q, z = ZC + Math.sin(th) * AZ * q;
          const lx = -Math.sin(th) * AX, lz = Math.cos(th) * AZ, ll = Math.hypot(lx, lz) / 1.2;   // 稜線要有寬度：中線左右各 1.2 公尺也不能是岩壁
          if (lakeDm(x, z) < 2) ok = false; else if (wallS(x, z) > WSTEEP - 0.05 || wallS(x + lx / ll, z + lz / ll) > WSTEEP - 0.03 || wallS(x - lx / ll, z - lz / ll) > WSTEEP - 0.03) ok = false; px = x; pz = z; }
        if (ok) ridges.push(th); }
      // 找路用的格子（2 公尺一格）：太陡（岩壁）、孤樹旁邊不能走（湖很淺，可以涉水走過去）；盆地外圍由 q 值另外限制
      const GC = 2, GX0 = -AX, GZ0 = ZC - AZ, GW = Math.ceil((2 * AX) / GC) + 1, GH = Math.ceil((2 * AZ) / GC) + 1, qv = new Float32Array(GW * GH), bad = new Uint8Array(GW * GH);
      for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) { const x = GX0 + i * GC, z = GZ0 + j * GC, k = j * GW + i; qv[k] = qOf(x, z);
        bad[k] = (wallS(x, z) > WSTEEP && lakeDm(x, z) > 0) || (TREE && Math.hypot(x - TREE.x, z - TREE.z) < 2.6) ? 1 : 0; }
      const grid = { GC, GX0, GZ0, GW, GH, qv, bad };
      W = { holder, tilt, mixer, act, grid, extra: null, adds: [], bones: P.skeleton.bones, look: 0, neck: [[byBone.Chest, 0.2], [byBone.Ruff, 0.4], [byBone.Skull, 0.4]], cur: null, mats: [mHair, mBody], ridges, lids, blink: 0, eyes, eyeQ: new THREE.Quaternion(), x: 0, z: 0, head: 0, pose: 'stand', q: [], step: null, side: 1, px: S.x, pz: S.z, vsp: 0, near: 0, still: 0 };
      wolfReset(); }).catch((e) => console.warn('狼的模型沒有載入', e));
  }
  const WS = 1.8;   // 狼的大小：模型的 1.8 倍
  const WGAIT = { Walk: 0.9 * WS, Trot: 2.04 * WS, Gallop: 5.3 * WS };   // 每個步態原本的速度（公尺／秒，量腳掌貼地時往後移的速度，腳才不會滑）
  const rnd = (a, b) => a + Math.random() * (b - a), wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  // 姿勢的三層：站立／活動（0）、坐（1：Sit、Howl）、趴（2：LieDown、Sleep）。層與層之間用房主做的過場動作：
  // 站 → 坐：SitDown；坐 → 趴：LowerToRest；坐 → 站：RiseSit；趴、睡 → 站：RiseDown；趴下途中要站：依進度混合相鄰兩支 Rise…
  const WONCE = new Set(['Shake', 'SitDown', 'LowerToRest', 'RiseSit', 'RiseQuarter', 'RiseHalf', 'RiseThreeQuarter', 'RiseDown']), GAITS = ['Walk', 'Trot', 'Gallop'], HEADS = ['Drink', 'Sniff', 'LookUp'];
  const RISE = [[0, 'RiseSit'], [0.25, 'RiseQuarter'], [0.452, 'RiseHalf'], [0.655, 'RiseThreeQuarter'], [1, 'RiseDown']];
  function wolfPlay(name, o = {}) { if (!W || !W.act[name]) return; const a = W.act[name], fade = o.fade === undefined ? 0.45 : o.fade;
    if (W.cur === name && !o.once && !o.rev && !WONCE.has(name)) return;
    const prev = W.cur ? W.act[W.cur] : null, ph = prev && GAITS.includes(W.cur) && GAITS.includes(name) ? prev.time / prev.getClip().duration : null;   // 走、小跑、奔跑互切：保留步態相位
    if (prev && W.cur !== name) prev.fadeOut(fade); if (W.extra) { W.extra.fadeOut(fade); W.extra = null; }
    const once = o.once || WONCE.has(name); a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity); a.clampWhenFinished = once; a.timeScale = (o.rev ? -1 : 1) * (o.speed || 1);
    if (o.from != null) a.time = o.from; else if (o.rev) a.time = a.getClip().duration; else if (ph != null) a.time = ph * a.getClip().duration;
    a.setEffectiveWeight(1); if (fade > 0 && W.cur !== name) a.fadeIn(fade); a.play(); W.cur = name; }
  // 起身：依趴下的進度（0 = 還坐著、1 = 完全趴下）選兩支相鄰的 Rise… 一起播，權重照進度分配
  function wolfRise(ph, dur) { let i = 0; while (i < RISE.length - 2 && ph > RISE[i + 1][0]) i++;
    const [p0, c0] = RISE[i], [p1, c1] = RISE[i + 1], w0 = clamp((ph - p0) / (p1 - p0), 0, 1), w = w0 * w0 * (3 - 2 * w0), speed = 0.88 / dur;
    if (W.cur) W.act[W.cur].fadeOut(0.15); if (W.extra) W.extra.fadeOut(0.15);
    [[W.act[c0], 1 - w], [W.act[c1], w]].forEach(([a, wt]) => { a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.timeScale = speed; a.setEffectiveWeight(wt); a.fadeIn(0.15); a.play(); });
    W.cur = w >= 0.5 ? c1 : c0; W.extra = W.act[w >= 0.5 ? c0 : c1]; }
  // 從目前的樣子回到站姿（fast：被嚇到、要跑開時）
  function toStand(fast, run) { const c = W.cur, a = c && W.act[c], d = run ? 0.69 : fast ? 0.75 : 0.88;   // run：接奔跑，起身更快、提早接上
    if (c === 'SitDown' && a.time < a.getClip().duration - 0.05) return [{ clip: 'SitDown', rev: true, from: a.time, speed: 1 / 0.45, t: a.time * 0.45, fade: 0.1, pose: 'stand' }];   // 坐下到一半：快速倒退回去
    if (c === 'LowerToRest') return [{ rise: a.time / a.getClip().duration, t: d - 0.1, pose: 'stand' }];   // 趴下到一半：不用等趴完，直接起身
    if (c && c.startsWith('Rise')) return [{ t: Math.max(0, (a.getClip().duration - a.time) / Math.abs(a.timeScale) - 0.1), pose: 'stand' }];   // 已經在起身了：讓它做完
    if (W.pose === 'sleep') return [{ clip: 'LieDown', t: 0.25, fade: 0.2 }, { rise: 1, t: d - 0.1, pose: 'stand' }];   // 睡著：約 0.2 秒的甦醒反應再起身
    if (W.pose === 'lie') return [{ rise: 1, t: d - 0.1, pose: 'stand' }];
    if (W.pose === 'sit') return [{ clip: 'RiseSit', t: d - 0.1, fade: 0.15, speed: 0.88 / d, pose: 'stand' }];
    return []; }
  const SIT_SEQ = () => [{ clip: 'SitDown', t: 1.76, fade: 0.3, pose: 'sit' }, { clip: 'Sit', t: 0.01, fade: 0.25 }];   // 從站姿坐下
  const LIE_SEQ = () => [{ clip: 'Sit', t: 0.5, fade: 0.25 }, { clip: 'LowerToRest', t: 2.84, fade: 0.3, pose: 'lie' }, { clip: 'LieDown', t: 0.01, fade: 0.3 }];   // 從坐姿趴下
  function toSit() { if (W.pose === 'sit') return [];
    if (W.pose === 'lie' || W.pose === 'sleep') return [...(W.pose === 'sleep' ? [{ clip: 'LieDown', t: 0.9, fade: 0.6, pose: 'lie' }] : []), { clip: 'LowerToRest', rev: true, t: 2.84, fade: 0.3, pose: 'sit' }, { clip: 'Sit', t: 0.01, fade: 0.3 }];   // 趴 → 坐：趴下的動作倒著播
    return [...toStand(), ...SIT_SEQ()]; }
  function toLie() { if (W.pose === 'lie') return []; if (W.pose === 'sleep') return [{ clip: 'LieDown', t: 1, fade: 0.6, pose: 'lie' }];
    return [...(W.pose === 'sit' ? [] : [...toStand(), ...SIT_SEQ()]), ...LIE_SEQ()]; }
  // 狼能走的地方：不爬到稜線外面；平常在盆地裡（已經在高處時只准往下走）。湖很淺，可以涉水
  function wolfOK(x, z) { const lim = W.ridgeOK ? 1.0 : Math.max(0.86, qOf(W.x, W.z) + 0.004);
    return qOf(x, z) < lim && !(TREE && Math.hypot(x - TREE.x, z - TREE.z) < 2.2); }
  // 坡度：地面的傾斜（高度差／水平距離）。只有右側岩壁那一段、坡度 0.85（約 40 度）以上的地方擋路：訪客和狼用同一個標準
  const wallS = (x, z) => (Math.cos(thOf(x, z)) > 0.12 && cliffOf(thOf(x, z)) > 0.15 ? steepAt(x, z) : 0);   // 擋路的坡度：只有岩壁那一段的陡處算數，其他地方再陡都走得過去（訪客和狼同一套）
  const WSTEEP = MAXSLOPE, steepAt = (x, z) => Math.hypot(hAt(x + 0.7, z) - hAt(x - 0.7, z), hAt(x, z + 0.7) - hAt(x, z - 0.7)) / 1.4;
  const stepOK = (x, z) => { const s1 = wallS(x, z); return s1 < WSTEEP || s1 < wallS(W.x, W.z) - 0.01; };   // 岩壁不踩上去（已經在岩壁陡處時，可以往緩的地方走）
  function wolfSpot(nearVisitor) {   // 隨便找一個盆地裡的地方：多半在訪客看得到的範圍（25～60 公尺），但不會太靠近訪客
    for (let k = 0; k < 60; k++) { const a = rnd(0, 6.283), fromV = nearVisitor && Math.random() < 0.6, r = fromV ? rnd(25, 60) : rnd(8, 40);
      const x = (fromV ? S.x : W.x) + Math.sin(a) * r, z = (fromV ? S.z : W.z) + Math.cos(a) * r;
      if (qOf(x, z) < 0.78 && lakeDm(x, z) > 3 && Math.hypot(x - S.x, z - S.z) > 15 && steepAt(x, z) < 0.5) return [x, z]; }
    return [W.x, W.z]; }
  function shoreSpot() { const a = rnd(0, 6.283), r = lakeR(a) + 0.95; return { x: LAKE.x + Math.cos(a) * r, z: LAKE.z + Math.sin(a) * r, head: Math.atan2(-Math.cos(a), -Math.sin(a)) }; }
  const outHead = (x, z) => Math.atan2(x / (AX * AX), (z - ZC) / (AZ * AZ));   // 從盆地往外看的方向
  function ridgeRoute(th, q0, q1) { const r = [], n = Math.ceil(Math.abs(q1 - q0) / 0.025); for (let k = 1; k <= n; k++) { const q = q0 + (q1 - q0) * k / n; r.push([Math.cos(th) * AX * q, ZC + Math.sin(th) * AZ * q]); } return r; }   // 稜線上下：沿著驗證過的中線走（每 2 公尺左右一個點）
  function ridgePts(th) { return { low: [Math.cos(th) * AX * 0.55, ZC + Math.sin(th) * AZ * 0.55], top: [Math.cos(th) * AX * 0.95, ZC + Math.sin(th) * AZ * 0.95] }; }
  // 每次進草原：狼在哪裡、正在做什麼，完全隨機
  function wolfReset() { if (!W) return;
    Object.assign(W, { gone: false, soak: false, bond: null, light: null, q: [], step: null, near: 0, still: 0, fleeing: false, fleeRun: false, vdPrev: null, closing: 0, ridgeOK: false, px: S.x, pz: S.z }); W.holder.visible = true;
    W.mats.forEach((m) => { m.uniforms.uGlow.value = 0; m.uniforms.uDis.value = 0; m.uniforms.uAlpha.value = 1; m.transparent = false; }); W.nod = 0; W.lookP = 0; W.blink = 0; W.eyeQ.identity(); W.look = 0; W.lookVel = 0; if (W.motes) { W.motes.visible = false; W.halo.visible = false; }
    let kind = ['walk', 'idle', 'sniff', 'sit', 'rest', 'sleep', 'drink', 'ridge'][Math.floor(Math.random() * 8)]; if (kind === 'ridge' && !W.ridges.length) kind = 'idle';
    let p; if (kind === 'drink') p = shoreSpot(); else if (kind === 'ridge' && W.ridges.length) { const th = W.ridges[Math.floor(Math.random() * W.ridges.length)], t = ridgePts(th).top; p = { x: t[0], z: t[1], head: outHead(t[0], t[1]) }; W.ridgeOK = true; W.th = th; }
    else { W.x = START.x; W.z = START.z; const s = wolfSpot(true); p = { x: s[0], z: s[1], head: rnd(0, 6.283) }; }
    W.x = p.x; W.z = p.z; W.head = p.head; W.pose = 'stand'; W.cur = null; W.extra = null; wolfUnlook(); W.mixer.stopAllAction();
    const first = { walk: ['Walk'], idle: ['Stand'], sniff: ['Sniff'], sit: ['Sit', 'sit'], rest: ['LieDown', 'lie'], sleep: ['Sleep', 'sleep'], drink: ['Drink'], ridge: ['Stand'] }[kind];
    if (first[1]) W.pose = first[1]; wolfPlay(first[0], { fade: 0 });
    if (kind === 'walk') { const s = wolfSpot(true); W.q = [{ go: s, gait: 'Walk' }]; }
    else if (kind === 'sleep') W.q = [{ clip: 'Sleep', t: rnd(40, 140), fade: 0, pose: 'sleep' }];
    else if (kind === 'ridge') W.q = ridgeStay();
    else W.q = [{ clip: first[0], t: rnd(4, 14), fade: 0 }];
    wolfPlace(); }
  function ridgeStay() { const howl = Math.random() < 0.6;   // 在稜線上望著外面，有時坐下來嚎叫（只在稜線上嚎叫）
    return [{ face: outHead(W.x, W.z) }, { clip: 'Stand', t: rnd(8, 16) }, ...(howl ? [...SIT_SEQ(), { clip: 'Sit', t: 1 }, { fn: () => howlSound(1.15) }, { clip: 'Howl', once: true, t: 5.1, fade: 0.5 }, { clip: 'Sit', t: rnd(4, 9), fade: 0.6 }] : []),
      { fn: () => { const l = ridgePts(W.th).low; W.q = [...toStand(), { go: l, gait: 'Walk', route: ridgeRoute(W.th, 0.95, 0.55) }, { fn: () => { W.ridgeOK = false; } }]; } }]; }
  // 狼自己決定接下來做什麼；訪客待得越久，越可能找個地方睡（劇本只有在牠睡著時才會開始）
  function wolfPlan() {
    const pSleep = 0.4 + 4 * Math.min(1, S.t / 240);
    const opts = [['wander', 3], ['sniff', 1.3], ['dig', 0.6], ['lookup', 0.8], ['sit', 1.2], ['drink', 0.9], ['ridge', W.ridges.length ? 0.6 : 0], ['rest', 0.8], ['sleep', pSleep]];
    let r = Math.random() * opts.reduce((s, o) => s + o[1], 0), kind = 'wander'; for (const [k, w] of opts) { if ((r -= w) < 0) { kind = k; break; } }
    const s = toStand(), gait = Math.random() < 0.25 ? 'Trot' : 'Walk';
    if (kind === 'drink') { const p = shoreSpot(); s.push({ go: [p.x, p.z], gait }, { face: p.head }, { clip: 'Drink', t: rnd(6, 12) }, { clip: 'Stand', t: rnd(2, 4) }); }
    else if (kind === 'ridge') { W.th = W.ridges[Math.floor(Math.random() * W.ridges.length)]; const R = ridgePts(W.th);
      s.push({ go: R.low, gait: 'Trot' }, { fn: () => { W.ridgeOK = true; } }, { go: R.top, gait: 'Walk', route: ridgeRoute(W.th, 0.55, 0.95) }, { fn: () => { W.q = ridgeStay(); } }); }
    else { s.push({ go: wolfSpot(true), gait });
      if (kind === 'wander') s.push({ clip: 'Stand', t: rnd(3, 8), watch: true });
      if (kind === 'sniff') s.push({ clip: 'Sniff', t: rnd(4, 9) });
      if (kind === 'dig') s.push({ clip: 'Sniff', t: rnd(1.5, 3) }, { clip: 'Dig', t: rnd(2.5, 4.5) }, { clip: 'Sniff', t: 2 });
      if (kind === 'lookup') s.push({ clip: 'LookUp', once: true, t: 4.3 }, { clip: 'Stand', t: 2 });
      if (kind === 'sit') s.push({ clip: 'Stand', t: 1.5 }, ...SIT_SEQ(), { clip: 'Sit', t: rnd(8, 22) });
      if (kind === 'rest' || kind === 'sleep') s.push({ clip: 'Stand', t: 1.5 }, ...SIT_SEQ(), ...LIE_SEQ(), { clip: 'LieDown', t: kind === 'rest' ? rnd(15, 40) : rnd(3, 6) });
      if (kind === 'sleep') s.push({ clip: 'Sleep', t: rnd(70, 160), fade: 0.86, pose: 'sleep' }); }   // 先趴好、短暫承接趴姿，再淡入睡眠
    W.q = s; }
  // 朝目標走；前面是湖、太陡或盆地外時，左右偏一點找路
  // 找路（A*）：一次算出繞過陡坡、孤樹的整條路（湖可以直接涉水走過去），再拉成幾段長直線（只在需要的地方轉彎，不會一路左右修正）
  function wolfPath(tx, tz) { const G = W.grid, lim = W.ridgeOK ? 1.0 : Math.max(0.86, qOf(W.x, W.z) + 0.02), NN = G.GW * G.GH;
    const free = (k) => !G.bad[k] && G.qv[k] < lim, idx = (x, z) => [clamp(Math.round((x - G.GX0) / G.GC), 0, G.GW - 1), clamp(Math.round((z - G.GZ0) / G.GC), 0, G.GH - 1)];
    const nearFree = (i, j) => { for (let r = 0; r < 10; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const ii = i + di, jj = j + dj; if (ii >= 0 && jj >= 0 && ii < G.GW && jj < G.GH && free(jj * G.GW + ii)) return jj * G.GW + ii; } return -1; };
    const [si, sj] = idx(W.x, W.z), [gi, gj] = idx(tx, tz), s0 = nearFree(si, sj), g0 = nearFree(gi, gj); if (s0 < 0 || g0 < 0) return null;
    const gs = new Float32Array(NN).fill(Infinity), from = new Int32Array(NN).fill(-1), done = new Uint8Array(NN), heap = [];
    const push = (f, k) => { heap.push([f, k]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
    const pop = () => { const top = heap[0], end = heap.pop(); if (heap.length) { heap[0] = end; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
    const hx = g0 % G.GW, hz = (g0 / G.GW) | 0, H = (k) => { const dx = Math.abs(k % G.GW - hx), dz = Math.abs(((k / G.GW) | 0) - hz); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    gs[s0] = 0; push(H(s0), s0); let n = 0, bestK = s0, bestH = H(s0);
    while (heap.length && n++ < 40000) { const [, k] = pop(); if (done[k]) continue; done[k] = 1; if (k === g0) break; if (H(k) < bestH) { bestH = H(k); bestK = k; } const ci = k % G.GW, cj = (k / G.GW) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const ii = ci + di, jj = cj + dj; if (ii < 0 || jj < 0 || ii >= G.GW || jj >= G.GH) continue;
        const k2 = jj * G.GW + ii; if (done[k2] || !free(k2) || (di && dj && (!free(cj * G.GW + ii) || !free(jj * G.GW + ci)))) continue;   // 斜著走不切過障礙的角
        const g = gs[k] + (di && dj ? 1.414 : 1); if (g < gs[k2]) { gs[k2] = g; from[k2] = k; push(g + H(k2), k2); } } }
    const end = done[g0] ? g0 : bestK;   // 目的地被岩壁圍住、走不到：改走到最接近它、又走得到的地方
    const cells = []; for (let k = end; k >= 0; k = from[k]) cells.push([G.GX0 + (k % G.GW) * G.GC, G.GZ0 + ((k / G.GW) | 0) * G.GC]); cells.reverse(); if (end === g0 && wallS(tx, tz) < WSTEEP) cells.push([tx, tz]);   // 終點太陡：停在最近走得到的地方
    const see = (a, b) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]), n2 = Math.ceil(d / 0.8); for (let t = 1; t < n2; t++) { const [i, j] = idx(a[0] + (b[0] - a[0]) * t / n2, a[1] + (b[1] - a[1]) * t / n2); if (!free(j * G.GW + i)) return false; } for (let t = 1; t < n2 * 2; t++) if (wallS(a[0] + (b[0] - a[0]) * t / (n2 * 2), a[1] + (b[1] - a[1]) * t / (n2 * 2)) > WSTEEP - 0.05) return false; return true; };   // 格子之間的窄岩壁也要避開
    const path = []; let cur = [W.x, W.z], c = 0;   // 拉直：從目前的點，一路看到最遠還看得到的那一點
    while (c < cells.length - 1) { let far = c + 1; for (let k = cells.length - 1; k > c + 1; k--) if (see(cur, cells[k])) { far = k; break; } path.push(cells[far]); cur = cells[far]; c = far; }
    if (!path.length) path.push(cells[cells.length - 1]);   // 起點和終點在同一格
    return path; }
  // 朝某一點走：頭先轉、身體慢慢轉；轉彎時也一直往前走（最慢一半速度），所以是繞小弧線，不會原地踏步
  function wolfSteer(dt, tx, tz, v, gait, last) { const dx = tx - W.x, dz = tz - W.z, d = Math.hypot(dx, dz), want = Math.atan2(dx, dz), dh = wrapA(want - W.head);
    W.head += clamp(dh, -(gait === 'Walk' ? 1.6 : 2.4) * dt, (gait === 'Walk' ? 1.6 : 2.4) * dt); W.lookH = want;   // 頭先轉向要去的方向
    const sp = v * Math.max(0.5, Math.cos(dh)) * (last ? Math.min(1, 0.45 + d / 2.5) : 1), nx = W.x + Math.sin(W.head) * sp * dt, nz = W.z + Math.cos(W.head) * sp * dt;
    let moved = false; if (stepOK(nx, nz)) { W.x = nx; W.z = nz; moved = true; }
    else { const side = dh >= 0 ? 1 : -1; for (const a of [0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6]) { const h = W.head + a * side, x = W.x + Math.sin(h) * sp * dt, z = W.z + Math.cos(h) * sp * dt;   // 前面是岩壁：往旁邊偏一點，沿著岩壁邊走過去（身體也跟著轉），不爬上去
      if (stepOK(x, z)) { W.x = x; W.z = z; W.head += Math.sign(a * side) * Math.min(Math.abs(a), 2.4 * dt); moved = true; break; } } }
    W.blk = moved ? 0 : (W.blk || 0) + dt;
    wolfPlay(gait, { fade: 0.35 }); W.act[gait].timeScale = clamp(sp / WGAIT[gait], 0.55, 1.4); return d; }
  function wolfMove(dt, tx, tz, v, gait) { if (Math.hypot(tx - W.x, tz - W.z) < 0.6) return true; wolfSteer(dt, tx, tz, v, gait, true); return false; }   // 跟著訪客的足跡走（路一定走得通）
  function wolfGo(dt, st) {   // 照規劃好的路走
    if (!st.path) { st.path = st.route ? st.route.slice() : (st.free ? null : wolfPath(st.go[0], st.go[1])) || [st.go]; st.pi = 0; st.best = 1e9; st.still = 0; W.blk = 0; }
    if (W.blk > 0.6) { st.re = (st.re || 0) + 1; if (st.re > 2) { wolfPlay('Stand', { fade: 0.35 }); return true; } st.route = null; st.free = false; st.path = wolfPath(st.go[0], st.go[1]) || [st.go]; st.pi = 0; st.best = 1e9; W.blk = 0; }   // 被岩壁擋住：從現在的位置重新找路；試了兩次還走不了就放棄這個目的地
    while (st.pi < st.path.length - 1 && Math.hypot(st.path[st.pi][0] - W.x, st.path[st.pi][1] - W.z) < 1.6) st.pi++;
    const [tx, tz] = st.path[st.pi], last = st.pi === st.path.length - 1, d = wolfSteer(dt, tx, tz, WGAIT[st.gait], st.gait, last);
    const left = d + (st.path.length - 1 - st.pi); if (left < st.best - 0.05) { st.best = left; st.still = 0; } else st.still += dt;   // 4 秒都沒有更接近：放棄這個目的地
    return (last && d < 0.6) || st.still > 4; }
  // 轉身：頭先轉過去，身體邊走邊沿著小弧線轉（走多少、腳就踏多少，不會原地平移旋轉）；坐著、趴著時只轉頭
  function wolfFace(dt, h, tight) { const dh = wrapA(h - W.head); W.lookH = h;   // tight：幾乎原地踏步轉身（轉半圈約移動 1 公尺）
    if (Math.abs(dh) < 0.06 || W.pose !== 'stand') { if (W.pose === 'stand') wolfPlay('Stand', { fade: 0.35 }); return true; }
    const ts = tight ? 0.45 : 0.75, v = WGAIT.Walk * ts, R = (tight ? 0.17 : 0.55) * WS, w = Math.min(v / R, Math.abs(dh) / Math.max(dt, 1e-4));
    wolfPlay('Walk', { fade: 0.3 }); W.act.Walk.timeScale = ts; W.head += Math.sign(dh) * w * dt;
    const nx = W.x + Math.sin(W.head) * v * dt, nz = W.z + Math.cos(W.head) * v * dt; if ((W.bond || wolfOK(nx, nz)) && stepOK(nx, nz)) { W.x = nx; W.z = nz; }
    return false; }
  // 轉頭看訪客：動作播完之後，再把胸口、脖子、頭各轉一點（最多約 83 度）
  const WQ = { a: null, b: null, r: null, Y: null };
  function wolfLook(dt) { if (!WQ.a) { WQ.a = new THREE.Quaternion(); WQ.b = new THREE.Quaternion(); WQ.r = new THREE.Quaternion(); WQ.Y = new THREE.Vector3(0, 1, 0); }
    const lim = W.light != null ? 1.15 : 1.45, want = W.lookH != null ? clamp(wrapA(W.lookH - W.head), -lim, lim) : W.lookV ? clamp(wrapA(Math.atan2(S.x - W.x, S.z - W.z) - W.head), -lim, lim) : 0;
    { const T = W.light != null ? 0.55 : W.lookH != null ? 0.25 : 0.45, om = 2 / T, x = om * dt, ex = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);   // 平滑地加速、減速（不會一開始就猛轉）
      const ch = W.look - want, tmp = ((W.lookVel || 0) + om * ch) * dt; W.lookVel = ((W.lookVel || 0) - om * tmp) * ex; W.look = want + (ch + tmp) * ex; }
    if (Math.abs(W.look) < 0.003) return;
    W.holder.updateMatrixWorld(true); const wt = W.light != null ? [0.15, 0.4, 0.45] : null;   // 化成光時：胸口、脖子多分擔一些
    W.neck.forEach(([b, k], i) => { if (b) boneAdd(b, WQ.Y, W.look * (wt ? wt[i] : k)); }); }
  // 骨頭的額外轉動（繞世界的某個軸）：記下來，下一格先還原
  function boneAdd(b, axis, ang) { b.parent.getWorldQuaternion(WQ.a); WQ.r.setFromAxisAngle(axis, ang);
    WQ.b.copy(WQ.a).invert().multiply(WQ.r).multiply(WQ.a); b.quaternion.premultiply(WQ.b); W.adds.push([b, WQ.b.clone().invert()]); b.updateMatrixWorld(true); }
  // 動作系統在骨頭的值沒變時不會重寫，所以先把上一格加上的轉動還原，免得一格一格累加
  function wolfUnlook() { for (let i = W.adds.length - 1; i >= 0; i--) W.adds[i][0].quaternion.premultiply(W.adds[i][1]); W.adds.length = 0;
    if (W.lidSave) { W.lidSave.forEach(([b, q, p]) => { b.quaternion.copy(q); b.position.copy(p); }); W.lidSave = null; } }
  function wolfBlink() { if ((!W.blink && W.light == null) || !W.lids.length) return;   // 化成光的整段：眼皮由這裡接管（坐姿動作本身會眨眼，不要在點頭閉眼後又多眨一次）；下一格先還原
    W.lidSave = W.lids.map(([b, q, p, oq, op]) => { const s0 = [b, b.quaternion.clone(), b.position.clone()]; if (W.light != null) { b.quaternion.copy(oq); b.position.copy(op); } b.quaternion.slerp(q, W.blink); b.position.lerp(p, W.blink); return s0; }); }
  // 一步一步做排好的事
  function wolfRun(dt) {
    if (!W.step) { if (!W.q.length) { if (W.bond) return; wolfPlan(); }   // 劇本進行中：沒事時由 wolfBond 決定
      W.step = W.q.shift(); W.step.e = 0; const st = W.step;
      if ((st.clip && HEADS.includes(st.clip) && GAITS.includes(W.cur)) || (st.go && HEADS.includes(W.cur))) {   // 走跑 ⇄ 喝水、嗅聞、仰望：中間先短暫站一下（減速、重新分配重心）
        W.q.unshift(st); W.step = { clip: 'Stand', t: 0.38, e: 0 }; wolfPlay('Stand', { fade: 0.3 }); return; }
      if (st.rise !== undefined) wolfRise(st.rise, st.t + 0.1); if (st.clip) wolfPlay(st.clip, st); if (st.clip === 'Sleep') W.pose = 'sleep'; else if (st.clip && W.pose === 'sleep') W.pose = 'lie'; if (st.fn) { st.fn(); W.step = null; return; } }   // 一開始睡就算睡著
    const st = W.step; st.e += dt; let done = false;
    if (st.go) done = wolfGo(dt, st);
    else if (st.face !== undefined) done = wolfFace(dt, st.face === 'visitor' ? Math.atan2(S.x - W.x, S.z - W.z) : st.face, st.tight) || st.e > 8;
    else done = st.e >= st.t;
    if (done) { if (st.pose) W.pose = st.pose; W.step = null; }
  }
  // 訪客靠太近：小跑離開；訪客跑著追過來（run）：奔跑逃開，跑遠一點，甩開之後先小跑、再走幾步才停下
  function wolfFlee(run) {
    const a0 = Math.atan2(W.x - S.x, W.z - S.z), far = run ? [45, 65] : [28, 40]; let tgt = null, dir = null;
    for (let k = 0; k < 24 && !tgt; k++) { const a = a0 + (k % 2 ? 1 : -1) * Math.floor((k + 1) / 2) * 0.25, r = rnd(far[0], far[1]), x = W.x + Math.sin(a) * r, z = W.z + Math.cos(a) * r;
      if (qOf(x, z) < 0.8 && lakeDm(x, z) > 3 && steepAt(x, z) < 0.5) { tgt = [x, z]; dir = a; } }
    if (!tgt) { tgt = wolfSpot(false); dir = Math.atan2(tgt[0] - W.x, tgt[1] - W.z); }
    W.fleeing = true; W.fleeRun = !!run; W.ridgeOK = false; W.step = null;
    const ext = (d) => { const x = tgt[0] + Math.sin(dir) * d, z = tgt[1] + Math.cos(dir) * d; return qOf(x, z) < 0.84 ? [x, z] : null; }, slow = [];
    if (run) { const p1 = ext(7), p2 = ext(10); if (p1) slow.push({ go: p1, gait: 'Trot' }); if (p2) slow.push({ go: p2, gait: 'Walk' }); }   // 慢慢減速
    W.q = [...toStand(true, run), { go: tgt, gait: run ? 'Gallop' : 'Trot' }, ...slow, { clip: 'Stand', t: rnd(3, 6), watch: true }, { fn: () => { W.fleeing = false; W.fleeRun = false; } }]; }
  // 劇本：睡著的狼被輕輕靠近 → 醒來 → 跟在訪客後面約 2 公尺 → 稜線上一起看外面 20 秒 → 化成光
  const WFACE = 3.5;   // 醒來後，訪客在這個距離外（啟動劇本是 4.5 公尺內）才轉身面向訪客；更近就只在原地站起
  function wolfBondStart() {
    W.bond = { phase: 'wake', trail: [[W.x, W.z], [S.x, S.z]], ti: 0, moving: false, idle: 0, next: rnd(3, 5), waiting: false, last: null, hold: true }; W.step = null;   // hold：你開始走之前，牠待在原地
    W.q = [{ clip: 'LieDown', t: 2.8, fade: 1.6, pose: 'lie' }, { rise: 1, t: 0.78, pose: 'stand' },   // 慢慢抬頭、轉頭看你，再起身
      { fn: () => { if (Math.hypot(S.x - W.x, S.z - W.z) > WFACE) W.q.unshift({ face: 'visitor', tight: true }); } },   // 你在 3.5 公尺外：幾乎原地踏步轉身面向你；更近就只在原地站起（不然畫面裡的狼會突然變得很大）
      { clip: 'Stand', t: 1.2 }, { fn: () => { W.bond.phase = 'follow'; } }]; }
  function wolfBond(dt) {
    const B = W.bond, T = B.trail, last = T[T.length - 1];
    if (Math.hypot(S.x - last[0], S.z - last[1]) > 0.4) T.push([S.x, S.z]);   // 訪客走過的路（狼照著走，不會卡住）
    if (B.phase === 'follow') {
      while (B.ti < T.length - 1 && Math.hypot(T[B.ti][0] - W.x, T[B.ti][1] - W.z) < 0.6) B.ti++;
      let L = Math.hypot(T[B.ti][0] - W.x, T[B.ti][1] - W.z); for (let k = B.ti; k < T.length - 1; k++) L += Math.hypot(T[k + 1][0] - T[k][0], T[k + 1][1] - T[k][1]); L += Math.hypot(S.x - T[T.length - 1][0], S.z - T[T.length - 1][1]);
      if (B.ti > 40) { T.splice(0, B.ti - 2); B.ti = 2; }
      const ridgeNow = qOf(S.x, S.z) > 0.92 && W.still > 1.5;
      // 走在你旁邊：你身旁約 2.2 公尺（身體邊緣約 1.7 公尺）、稍微落後一點；醒來時在哪一側就走哪一側，那一側走不了就換邊，兩邊都不行才跟在後面
      if (W.vsp > 0.4) B.hd = Math.atan2(W.vvx, W.vvz); if (B.hd == null) B.hd = Math.atan2(W.x - S.x, W.z - S.z) + Math.PI / 2;
      const fx = Math.sin(B.hd), fz = Math.cos(B.hd), rx = Math.cos(B.hd), rz = -Math.sin(B.hd);
      if (!B.side) B.side = ((W.x - S.x) * rx + (W.z - S.z) * rz) >= 0 ? 1 : -1;
      const spot = (sd) => [S.x + rx * sd * 2.2 - fx * 0.3, S.z + rz * sd * 2.2 - fz * 0.3], spotOK = (p) => qOf(p[0], p[1]) < 1.02 && wallS(p[0], p[1]) < WSTEEP && !(TREE && Math.hypot(p[0] - TREE.x, p[1] - TREE.z) < 2.2);
      { const dA = Math.hypot(spot(B.side)[0] - W.x, spot(B.side)[1] - W.z), dB = Math.hypot(spot(-B.side)[0] - W.x, spot(-B.side)[1] - W.z); if (dB + 1.5 < dA && spotOK(spot(-B.side))) B.side = -B.side; }   // 你掉頭時，另一側比較近就換邊，不用繞過去
      if (!spotOK(spot(B.side)) && spotOK(spot(-B.side))) B.side = -B.side;
      const side = spotOK(spot(B.side)), tg = side ? spot(B.side) : T[Math.min(B.ti, T.length - 1)], err = side ? Math.hypot(tg[0] - W.x, tg[1] - W.z) : L - 3;
      const walking = W.vsp > 0.4; if (walking) B.hold = false;
      if (B.hold && !W.step && !W.q.length && W.pose === 'stand' && Math.hypot(S.x - W.x, S.z - W.z) > WFACE && Math.abs(wrapA(Math.atan2(S.x - W.x, S.z - W.z) - W.head)) > 1.0) { W.q = [{ face: 'visitor', tight: true }, { clip: 'Stand', t: 1 }]; return; }   // 你退到遠一點、牠背對著你：轉身面向你
      if (W.step || W.q.length) {   // 正在做等待動作：你一走開、或在稜線上停下來，就不等了
        if (!B.waiting || !(walking || (!B.hold && err > 3) || ridgeNow)) return;
        B.waiting = false; W.step = null; W.q = []; if (!ridgeNow) { W.q = toStand(); return; } }
      if (walking || (!B.hold && err > (B.moving ? 0.5 : 1.2))) {   // 你走牠就走；你停下來時，牠走到你旁邊再停（剛醒來、你還沒走之前，牠待在原地）
        if (W.pose !== 'stand') { W.q = toStand(); return; }
        B.moving = true; B.idle = 0; B.next = rnd(2.5, 5);
        const along = side ? (tg[0] - W.x) * fx + (tg[1] - W.z) * fz : err;   // 落後（正）或超前（負）多少
        const v = walking ? clamp(W.vsp + along * 1.3, 0.6, 14) : clamp(err * 1.2, 0.6, WGAIT.Walk), gait = v > 6.5 ? 'Gallop' : v > 3.0 ? 'Trot' : 'Walk';
        const ahead = walking && side ? Math.min(3, 1 + W.vsp) : 0, aim = [tg[0] + fx * ahead, tg[1] + fz * ahead];   // 走路時瞄準前方一點：和你同方向前進，不會左右晃
        wolfSteer(dt, aim[0], aim[1], v, gait, !walking); W.act[gait].timeScale = clamp(v / WGAIT[gait], 0.55, 1.3);
      } else {   // 你停牠就等：先轉頭看你；等著等著，會換不同的等待動作
        B.moving = false; B.idle += dt; if (W.pose === 'stand' && !W.step && !W.q.length) wolfPlay('Stand', { fade: 0.35 });   // 停下來等你：做自己的事，不一直轉過來看
        // 稜線上：走到訪客旁邊，一起望著外面
        if (ridgeNow) { const oh = outHead(S.x, S.z), lx = Math.cos(oh), lz = -Math.sin(oh), sd = ((W.x - S.x) * lx + (W.z - S.z) * lz) >= 0 ? 1 : -1;
          let sx = S.x + lx * sd * 2.6 - Math.sin(oh) * 0.3, sz = S.z + lz * sd * 2.6 - Math.cos(oh) * 0.3; if (wallS(sx, sz) > WSTEEP) { sx = S.x - lx * sd * 2.6; sz = S.z - lz * sd * 2.6; }
          B.phase = 'ridge'; B.at = [S.x, S.z];
          W.q = [...toStand(), { go: [sx, sz], gait: 'Walk' }, { face: oh }, { clip: 'Stand', t: 6 }, ...SIT_SEQ(), { clip: 'Sit', t: 12.1 }, { fn: wolfLightStart }];   // 一起安靜地望著外面（劇本裡不嚎叫）
          W.q.forEach((s) => { if (s.go) s.free = true; }); return; }
        if (B.idle > B.next) {   // 等待動作：坐下、趴下、低頭嗅聞、抬頭仰望、自然站立（不連續重複同一個）
          const wet = lakeDm(W.x, W.z) < 0.3, opts = (wet ? ['stand', 'lookup'] : ['stand', 'sniff', 'lookup', 'sit', 'lie']).filter((k) => k !== B.last), k = opts[Math.floor(Math.random() * opts.length)]; B.last = k;   // 站在水裡：只會自然站立、抬頭仰望
          W.q = { stand: () => [...toStand(), { clip: 'Stand', t: rnd(5, 9), watch: true }], sniff: () => [...toStand(), { clip: 'Sniff', t: rnd(4, 7) }],
            lookup: () => [...toStand(), { clip: 'LookUp', once: true, t: 4.3 }, { clip: 'Stand', t: 1.5 }], sit: () => [...toSit(), { clip: 'Sit', t: rnd(6, 12) }],
            lie: () => [...toLie(), { clip: 'LieDown', t: rnd(8, 15) }] }[k]();
          B.waiting = true; B.next = B.idle + rnd(1.5, 4); }
      }
    } else if (B.phase === 'ridge' && Math.hypot(S.x - B.at[0], S.z - B.at[1]) > 3) {   // 還沒看完就走開了：站起來繼續跟
      B.phase = 'follow'; W.step = null; W.q = toStand(); B.trail = [[W.x, W.z], [S.x, S.z]]; B.ti = 0; }
  }
  // 化成光（約 16 秒）：先慢慢轉頭看你、點一下頭，再轉回去望著外面；同時毛的邊緣透出暖光、光暈亮起來、身體漸漸變透明；
  // 5～9.6 秒 身體從腳下往上一點一點散開，散開的地方飄出光點往上升；之後光暈慢慢淡去，光點飄散。這次造訪不會再出現
  function wolfLightStart() { W.bond.phase = 'light'; W.light = 0; W.farHowl = false; W.blink = 0; W.lookP = 0; W.q = [{ clip: 'Sit', t: 1e9 }];
    if (!W.motes) { const n = 420, pos = new Float32Array(n * 3), vel = new Float32Array(n * 3), dl = new Float32Array(n), rr = new Float32Array(n), g = keepG(new THREE.BufferGeometry());
      for (let k = 0; k < n; k++) { vel[k * 3] = rnd(-0.15, 0.15); vel[k * 3 + 1] = rnd(0.3, 0.9); vel[k * 3 + 2] = rnd(-0.15, 0.15); rr[k] = Math.random(); }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aV', new THREE.BufferAttribute(vel, 3)); g.setAttribute('aD', new THREE.BufferAttribute(dl, 1)); g.setAttribute('aR', new THREE.BufferAttribute(rr, 1));
      const m = keepM(new THREE.ShaderMaterial({ uniforms: { uAge: { value: 0 }, uPR: { value: 400 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: `attribute vec3 aV; attribute float aD; attribute float aR; uniform float uAge; uniform float uPR; varying float vA; varying float vR;
          void main(){ float t = uAge - aD; vec3 p = position + aV * max(t, 0.0) + vec3(sin(t * 1.3 + aR * 20.0), 0.0, cos(t * 1.1 + aR * 13.0)) * 0.15 * max(t, 0.0);
            vA = step(0.0, t) * smoothstep(0.0, 0.25, t) * (1.0 - smoothstep(1.5, 4.5 + 1.5 * aR, t)); vR = aR;
            vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = uPR * (0.03 + 0.04 * aR) * (1.0 + 0.8 * (1.0 - smoothstep(0.0, 1.0, t))) / -mv.z; }`,
        fragmentShader: `varying float vA; varying float vR; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); a *= a;
          gl_FragColor = vec4(mix(vec3(1.0, 0.85, 0.6), vec3(1.0, 0.97, 0.9), vR) * vA * a * 1.4, 1.0); }` }));
      W.motes = new THREE.Points(g, m); W.motes.frustumCulled = false; W.motes.renderOrder = 5; scene.add(W.motes);
      // 光暈：一片永遠面向你的柔光（不被草擋住）
      const hm = keepM(new THREE.ShaderMaterial({ uniforms: { uI: { value: 0 } }, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
        vertexShader: `varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform float uI; varying vec2 vU; void main(){ vec2 q = (vU - 0.5) * 2.0; float r2 = dot(q, q);
          float a = (exp(-r2 * 3.0) * 0.55 + exp(-r2 * 12.0) * 0.45) * (1.0 - smoothstep(0.6, 1.0, sqrt(r2)));
          gl_FragColor = vec4(vec3(1.0, 0.88, 0.68) * a * uI * 0.55, 1.0); }` }));
      W.halo = new THREE.Mesh(keepG(new THREE.PlaneGeometry(1, 1)), hm); W.halo.frustumCulled = false; W.halo.renderOrder = 6; scene.add(W.halo); }
    // 光點從身體各處飄出：越低的地方越早（跟著身體由下往上散開）
    const p = W.motes.geometry.attributes.position, dl = W.motes.geometry.attributes.aD, av = W.motes.geometry.attributes.aV, v = new THREE.Vector3(), base = hAt(W.x, W.z); W.holder.updateMatrixWorld(true);
    const oh = outHead(W.x, W.z);   // 光點往盆地外飄：大致朝著牠望著的方向（左右散開約 ±35 度），一邊微微上升
    for (let k = 0; k < p.count; k++) { const a = oh + rnd(-0.6, 0.6), sp = rnd(0.7, 1.6); av.setXYZ(k, Math.sin(a) * sp, rnd(0.15, 0.55), Math.cos(a) * sp);
      W.bones[Math.floor(Math.random() * W.bones.length)].getWorldPosition(v);
      p.setXYZ(k, v.x + rnd(-0.35, 0.35), v.y + rnd(-0.3, 0.3), v.z + rnd(-0.35, 0.35)); dl.setX(k, 5 + clamp((v.y - base) / (1.3 * WS), 0, 1) * 4.6 + rnd(-0.3, 0.5)); }
    p.needsUpdate = true; dl.needsUpdate = true; av.needsUpdate = true; W.motes.material.uniforms.uAge.value = 0; W.motes.visible = true;
    W.halo.position.set(W.x, base + 0.55 * WS, W.z); W.halo.visible = true; }
  function wolfLightTick(dt) { W.light += dt; const t = W.light;
    // 頭：0.2 秒起慢慢轉向你 → 停一下 → 2.0～3.3 秒點頭（慢慢低下、停一下、更慢地抬起）→ 停一下 → 3.7 秒起轉回去望著外面
    if (t > 0.2 && t < 3.7) W.lookH = Math.atan2(S.x - W.x, S.z - W.z); else if (t >= 3.7 && t < 5.6) W.lookH = W.head;
    { let want = 0; if (t > 0.2 && t < 3.7 && W.eyes.length) { const ep = W.eyes[0][0].getWorldPosition(WQ.EP = WQ.EP || new THREE.Vector3()), c = U.uCam.value;   // 牠坐著比你高：看你時頭也往下低一點（補上高低差的七成，最多約 18 度），剩下的由眼珠補
        want = clamp(Math.atan2(ep.y - c.y, Math.hypot(c.x - ep.x, c.z - ep.z)) * 0.7, 0, 0.32); }
      W.lookP = (W.lookP || 0) + (want - (W.lookP || 0)) * (1 - Math.exp(-dt * 2.2)); }
    const nd = t - 2.0, ease = (x) => x * x * (3 - 2 * x); W.nod = nd <= 0 || nd >= 1.3 ? 0 : nd < 0.5 ? ease(nd / 0.5) : nd < 0.65 ? 1 : 1 - ease((nd - 0.65) / 0.65);
    W.blink = t < 2.0 || t > 3.0 ? 0 : t < 2.3 ? ease((t - 2.0) / 0.3) : t < 2.6 ? 1 : 1 - ease((t - 2.6) / 0.4);   // 點頭致意時閉眼：低頭時闔上，頭到最低就開始睜開（約 1 秒）
    W.mats.forEach((m) => { m.uniforms.uGlow.value = sstep(0, 4.4, t); m.uniforms.uDis.value = t < 5 ? 0 : 0.04 + 0.98 * sstep(5, 9.6, t);
      m.uniforms.uAlpha.value = 1 - 0.5 * sstep(2.2, 5.4, t) - 0.25 * sstep(5.4, 8.4, t); m.transparent = t > 2.2; });   // 身體漸漸變透明
    W.motes.material.uniforms.uAge.value = t;
    const hs = (1.9 + 0.5 * sstep(0, 10, t)) * WS; W.halo.scale.set(hs, hs, 1); W.halo.material.uniforms.uI.value = sstep(0.3, 4.4, t) * (1 - sstep(8.4, 13, t));
    if (t > 9.8) W.holder.visible = false;
    if (t > 16) { W.motes.visible = false; W.halo.visible = false; W.gone = true;
      if (!W.farHowl) { W.farHowl = true; const oh = outHead(W.x, W.z);   // 光點完全散去之後，停一下，從牠望著的方向、稜線外很遠的地方傳來一聲狼嚎
        howlSound(0.8, { x: W.x + Math.sin(oh) * 150, y: hAt(W.x, W.z) + 20, z: W.z + Math.cos(oh) * 150 }, 3.2); } } }
  // 黑眼珠看向訪客：只在化成光時轉頭看你、點頭致意的那段（約 0.3～3.8 秒）；眼珠朝你轉（最多約 25 度，再多靠轉頭），平滑地跟過去。閉眼時也維持看著你（睜開時不會再動一下）；轉回去望著外面時回到正中間
  function wolfEyes(dt) { if (!W.eyes.length) return; const E = WQ.E || (WQ.E = { f: new THREE.Vector3(), d: new THREE.Vector3(), p: new THREE.Vector3(), q: new THREE.Quaternion(), t: new THREE.Quaternion(), c: new THREE.Quaternion(), I: new THREE.Quaternion() });
    W.holder.updateMatrixWorld(true); const b0 = W.eyes[0][0]; b0.getWorldPosition(E.p); b0.getWorldQuaternion(E.q); E.f.copy(W.eyes[0][1]).applyQuaternion(E.q).normalize();
    E.d.copy(U.uCam.value).sub(E.p); const dist = E.d.length(); E.d.normalize();
    E.c.identity(); if (W.light != null && W.light > 0.3 && W.light < 3.8 && dist < 15 && E.f.dot(E.d) > 0.5) {
      E.t.setFromUnitVectors(E.f, E.d); const ang = 2 * Math.acos(clamp(E.t.w, -1, 1)); E.c.slerp(E.t, ang > 0.44 ? 0.44 / ang : 1); }
    W.eyeQ.slerp(E.c, 1 - Math.exp(-dt * 7)); if (W.eyeQ.w < 0) W.eyeQ.set(-W.eyeQ.x, -W.eyeQ.y, -W.eyeQ.z, -W.eyeQ.w); const a = 2 * Math.acos(clamp(W.eyeQ.w, -1, 1)); if (a < 1e-3) return;
    const sn = Math.sin(a / 2), ax = (WQ.EA = WQ.EA || new THREE.Vector3()).set(W.eyeQ.x / sn, W.eyeQ.y / sn, W.eyeQ.z / sn); W.eyes.forEach(([b]) => boneAdd(b, ax, a)); }
  // 點頭：繞著頭的左右軸（跟著頭轉的方向）往下再回來
  const WNOD = 0.42;
  function wolfNod() { const an = (W.nod || 0) * WNOD + (W.lookP || 0); if (!an) return; const hy = W.head + W.look, ax = (WQ.N = WQ.N || new THREE.Vector3()).set(Math.cos(hy), 0, -Math.sin(hy));   // 點頭＋看你時往下低的角度
    W.holder.updateMatrixWorld(true); boneAdd(W.neck[1][0], ax, an * 0.6); boneAdd(W.neck[2][0], ax, an * 0.4); }   // 主要從脖子根部帶動，頭跟著
  // 模型的前方是 -x：朝向角 head（0 = 往 +z）→ 繞 y 轉 head + 90 度；上下坡時身體跟著前後傾
  function wolfPlace() { const h = hAt(W.x, W.z); W.holder.position.set(W.x, h, W.z); W.holder.rotation.y = W.head + Math.PI / 2;
    const fx = Math.sin(W.head) * 1.4, fz = Math.cos(W.head) * 1.4, pitch = Math.atan((hAt(W.x + fx, W.z + fz) - hAt(W.x - fx, W.z - fz)) / 2.8);
    W.tilt.rotation.z = -pitch * (W.pose === 'stand' ? 0.8 : 0.5); const GR = coarse ? 12 : 19, cov = sstep(GR * 0.75, GR, Math.hypot(W.x - S.x, W.z - S.z)) * sstep(1, 3, lakeDm(W.x, W.z));   // 離你越遠（真的草畫不到）、不在湖邊，才用假草蓋住腳
    W.mats.forEach((m) => { m.uniforms.uVis.value = visAt(W.x, W.z); m.uniforms.uWB.value = h; m.uniforms.uCov.value = cov; });
    U.uWolf.value.set(W.x, W.z, Math.sin(W.head), Math.cos(W.head)); const st = W.pose === 'stand'; U.uWolfK.value.set(0.5 * WS, (st ? 0.17 : 0.32) * WS, W.gone || (W.light != null && W.light > 5) ? 0 : st ? 0.65 : 1); }   // 告訴草：狼的身體在哪裡
  function wolfTick(dt, inp) { if (!W || W.gone) return; W.lookH = null;
    const mv = Math.hypot(S.x - W.px, S.z - W.pz), kv = Math.min(1, dt * 4); if (dt > 0) { W.vvx = (W.vvx || 0) + ((S.x - W.px) / dt - (W.vvx || 0)) * kv; W.vvz = (W.vvz || 0) + ((S.z - W.pz) / dt - (W.vvz || 0)) * kv; }
    W.px = S.x; W.pz = S.z; W.vsp += ((dt > 0 ? mv / dt : 0) - W.vsp) * kv;   // 訪客走多快、往哪裡走
    W.still = W.vsp < 0.3 ? W.still + dt : 0;
    const vd = Math.hypot(W.x - S.x, W.z - S.z), running = W.vsp > 3, crouch = inp && inp.crouch > 0.5;
    const cl = W.vdPrev != null && dt > 0 ? (W.vdPrev - vd) / dt : 0; W.vdPrev = vd; W.closing = (W.closing || 0) + (cl - (W.closing || 0)) * Math.min(1, dt * 4);
    const chase = running && W.closing > 1.5 && vd < 24;   // 訪客跑著、而且正朝狼靠近：在追
    if (W.light !== null && W.light !== undefined) wolfLightTick(dt);
    else if (W.bond) wolfBond(dt);
    else if (W.pose === 'sleep') {   // 睡著：跑過來會嚇醒；輕輕靠近、在旁邊待一會兒，牠就醒來跟著你
      if (running && vd < 12) wolfFlee(true);   // 跑過來會把牠嚇醒，直接跑掉
      else if (vd < 4.5 && !running) { W.near += dt; if (W.near > 3.5) wolfBondStart(); } else W.near = Math.max(0, W.near - dt); }
    else if (chase && !W.fleeRun) wolfFlee(true);   // 被追：奔跑逃開（小跑到一半被追，也會加速）
    else if (!W.fleeing && vd < (crouch ? 6 : running ? 16 : 10)) wolfFlee(false);   // 醒著：保持距離
    { const st = W.step, B = W.bond, calm = !!(st && !st.go && st.face === undefined && ['Stand', 'Sit', 'LieDown'].includes(st.clip)) || !!(B && B.phase === 'follow' && !B.moving && !(st && ['Sniff', 'LookUp', 'Dig', 'Drink'].includes(st.clip)));
      if (S.t > (W.gNext || 0)) { W.gEnd = S.t + rnd(2, 3); W.gNext = S.t + rnd(12, 30); }   // 偶爾瞄一眼：每 12～30 秒一次，看 2～3 秒
      W.lookV = W.light == null && W.pose !== 'sleep' && ((B && B.phase === 'wake') || (calm && vd < 25 && S.t < W.gEnd)); }   // 剛睡醒時看著你；其他時候靠近了才偶爾看一下，遠的時候做自己的事
    { const dm = lakeDm(W.x, W.z), B = W.bond, st = W.step;   // 走過湖中間比較深的地方，毛濕透了：上岸走開一點後，先停下來甩水再繼續（逃跑時先不甩）
      if (dm < -5) W.soak = true;
      else if (W.soak && dm > 1.6 && W.pose === 'stand' && W.light == null && !W.fleeing) { const SH = [{ clip: 'Stand', t: 0.35, fade: 0.3 }, { clip: 'Shake', t: 1.85, fade: 0.2 }];
        if (B && B.phase === 'follow') { W.soak = false; B.waiting = false; W.step = null; W.q = [...SH, { clip: 'Stand', t: 0.3, fade: 0.3 }]; }   // 劇本裡跟著你：甩完再追上來
        else if (!B && (!st || st.go || st.clip === 'Stand')) { W.soak = false; W.step = null; W.q.unshift(...SH, ...(st ? [st] : [])); } } }   // 甩完接著走原本的路
    wolfRun(dt); wolfUnlook(); W.mixer.update(dt); wolfPlace(); wolfLook(dt); wolfNod(); wolfBlink(); wolfEyes(dt);
    { const m = Math.hypot(W.x - (W.wx ?? W.x), W.z - (W.wz ?? W.z)); W.wx = W.x; W.wz = W.z;   // 涉水：每走約 1.1 公尺，腳邊起一圈漣漪（和訪客同一組）
      if (RIP[0].v && lakeDm(W.x, W.z) < -0.2 && W.holder.visible !== false) { W.ripW = (W.ripW || 0) + m; if (W.ripW > 1.1) { W.ripW = 0; const r = RIP[RIP.i % 16].v;
        if (S.t - r.z > 5.5) { RIP.i++; r.set(W.x + Math.sin(W.head) * 0.5 * WS + (Math.random() - 0.5) * 0.3, W.z + Math.cos(W.head) * 0.5 * WS + (Math.random() - 0.5) * 0.3, S.t, 1.4); } } } } }

  function riverside() {
    const R = (s) => hash(s * 1.93 + 0.7, s * 5.31 + 2.1), stones = [], blooms = [];
    const path = CREEK;
    for (let k = 2; k < path.length - 1; k++) {
      if (CL[k] - CL[k + 1] > 0.12 || lakeDm(path[k][0], path[k][1]) < 1) continue;   // 瀑布（很陡）那段、已經進到湖裡的那段：不放
      const [x, z] = path[k], [x2, z2] = path[k + 1], dl = Math.hypot(x2 - x, z2 - z) || 1, nx = -(z2 - z) / dl, nz = (x2 - x) / dl, w = 0.4;
      const nF = Math.floor(R(k + 0.45) * 10); for (let m = 0; m < nF; m++) { const side = R(k * 37 + m) < 0.5 ? -1 : 1, off = w + 0.6 + R(k * 41 + m) * 3.2, along = (R(k * 43 + m) - 0.5) * 3;
        const fx = x + nx * off * side + (x2 - x) / dl * along, fz = z + nz * off * side + (z2 - z) / dl * along; blooms.push([fx, hAt(fx, fz), fz, R(k * 47 + m), R(k * 53 + m), visAt(fx, fz)]); }
    }
    // 湖邊的小花（一段一段，不是整圈都有）
    for (let k = 0; k < 160; k++) { const a = k / 160 * Math.PI * 2, r = lakeR(a); if (fbm(Math.cos(a) * 3 + 5, Math.sin(a) * 3 + 8, 2) < 0.45) continue;
      const nF = Math.floor(R(k + 500.45) * 6); for (let m = 0; m < nF; m++) { const d = r + 1.2 + R(k * 41 + m + 500) * 3, b = a + (R(k * 43 + m + 500) - 0.5) * 0.05, fx = LAKE.x + Math.cos(b) * d, fz = LAKE.z + Math.sin(b) * d;
        blooms.push([fx, hAt(fx, fz), fz, R(k * 47 + m + 500), R(k * 53 + m + 500), visAt(fx, fz)]); } }
    // 石頭：自然散落在整個盆地（不管溪和湖在哪裡），有的落在水邊、有的半泡在淺水裡
    { let tries = 0; while (stones.length < (coarse ? 200 : 320) && tries++ < 20000) {
        const x = (R(tries * 3.1) * 2 - 1) * AX * 1.05, z = ZC + (R(tries * 5.7) * 2 - 1) * AZ * 1.05, q = qOf(x, z);
        if (q > Q_OUT - 0.02 || (q > 0.86 && q < Q_IN + 0.03)) continue;                               // 盆底、坡上、稜線頂都可以；稜線邊緣的陡處不要
        if (fbm(x * 0.03 + 9, z * 0.03 + 2, 3) < 0.5) continue;                                      // 一片一片地出現，不是平均撒
        const sl = Math.max(Math.abs(hAt(x + 1, z) - hAt(x - 1, z)), Math.abs(hAt(x, z + 1) - hAt(x, z - 1))) / 2; if (sl > 0.3) continue;   // 岩壁、陡坡上沒有
        if (polyDist(CREEK, x, z) < 0.5 || lakeDm(x, z) < -3) continue;
        const n = R(tries * 7.3) < 0.6 ? 1 : 2 + Math.floor(R(tries * 9.1) * 4);
        for (let m = 0; m < n; m++) { const sx = x + (R(tries + m * 1.3) - 0.5) * 2.4 * (n > 1), sz = z + (R(tries + m * 2.9) - 0.5) * 2.4 * (n > 1), sc = 0.15 + Math.pow(R(tries * 11 + m), 2.5) * (m ? 0.5 : 1.1);
          if (polyDist(CREEK, sx, sz) < 1.6 + sc * 1.4) continue;   // 河道（淺溝）上不放石頭
          stones.push([sx, hAt(sx, sz) - sc * 0.12, sz, sc, R(tries * 13 + m), visAt(sx, sz)]); } } }
    // 石頭佔的地方：一張遮罩，草、花、穗都不長在石頭上（石頭模型載入後，照每顆石頭實際貼地的形狀畫進去，見 rocks()）
    { const SM = 2048, cs = 2 * L / SM, m = new Uint8Array(SM * SM); STONEM = { m, SM, cs };
      stoneTex = new THREE.DataTexture(m, SM, SM, THREE.RedFormat, THREE.UnsignedByteType); stoneTex.magFilter = stoneTex.minFilter = THREE.LinearFilter; stoneTex.needsUpdate = true; texs.push(stoneTex); }
    const lit = `${ATM} varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vV; void main(){ vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
        vec3 amb = mix(vec3(0.3, 0.32, 0.42), vec3(0.98, 0.94, 0.88), 0.5 * n.y + 0.5); float wrap = clamp((dot(n, uSun) + 0.45) / 1.45, 0.0, 1.0);
        vec3 c = vC * (amb * 0.75 + uSunCol * vV * (1.0 - 0.6 * cloudSh(vW)) * wrap * 0.8); gl_FragColor = vec4(atmos(c, vW), 1.0); }`;
    const instVS = (wind) => `${NOISE} attribute vec3 color; attribute vec4 aI; varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vV; uniform float uT; uniform vec3 uCam;
      void main(){ vC = color * aI.xyz; vV = aI.w; vN = normalize(mat3(modelMatrix * instanceMatrix) * normal); vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        ${wind ? `vec3 b = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; vec2 WD = normalize(vec2(0.8, -0.6));
        vec2 q0 = b.xz * 0.05 - WD * uT * 0.32, q1 = b.xz * 0.05 - WD * (uT - 0.6) * 0.32;
        float n0 = vn(q0) * 0.6 + vn(q0 * 2.4 + 7.0) * 0.3 + vn(q0 * 5.0 + 3.0) * 0.1, n1 = vn(q1) * 0.6 + vn(q1 * 2.4 + 7.0) * 0.3 + vn(q1 * 5.0 + 3.0) * 0.1;
        float wa = smoothstep(0.42, 0.86, max(n0, n1 * 0.85)) + sin(uT * 2.6 + b.x * 3.1) * 0.05;   // 和草同一陣風
        float hh = max(w.y - b.y, 0.0); w.xz += WD * (0.05 + 0.72 * wa) * hh * hh * 2.2; w.y -= 0.35 * wa * wa * hh * hh * 1.2;
        float keep = smoothstep(${(coarse ? 12 : 19).toFixed(1)}, ${(coarse ? 12 * 0.5 : 19 * 0.5).toFixed(1)}, length(b.xz - uCam.xz)); w.xyz = mix(b, w.xyz, keep);   // 跟草一樣，遠了就不顯示` : ''}
        vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
    const place = (geo, list, mk, vs) => { const im = new THREE.InstancedMesh(geo, shader(vs || instVS(), lit, { opts: { side: THREE.DoubleSide } }), list.length), ai = new Float32Array(list.length * 4), m4 = new THREE.Matrix4();
      list.forEach((it, i) => { const [col, mat] = mk(it, m4); ai.set([col[0], col[1], col[2], it[5]], i * 4); im.setMatrixAt(i, mat); });
      geo.setAttribute('aI', new THREE.InstancedBufferAttribute(ai, 4)); im.frustumCulled = false; scene.add(im); };
    const withColor = (g, c) => { if (!g.attributes.normal) g.computeVertexNormals(); const q = g.index ? g.toNonIndexed() : g; if (!q.attributes.normal) q.computeVertexNormals(); const a = new Float32Array(q.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = c[0]; a[i + 1] = c[1]; a[i + 2] = c[2]; } q.setAttribute('color', new THREE.BufferAttribute(a, 3)); return q; };
    const mergeG = (list) => { const P = [], Nn = [], C = []; list.forEach((g) => { const pa = g.attributes.position, na = g.attributes.normal, ca = g.attributes.color; for (let i = 0; i < pa.count; i++) { P.push(pa.getX(i), pa.getY(i), pa.getZ(i)); Nn.push(na.getX(i), na.getY(i), na.getZ(i)); C.push(ca.getX(i), ca.getY(i), ca.getZ(i)); } g.dispose(); });
      const r = keepG(new THREE.BufferGeometry()); r.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); r.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3)); r.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); return r; };
    const q4 = new THREE.Quaternion(), e = new THREE.Euler(), V3 = (x, y, z) => new THREE.Vector3(x, y, z);
    // 石頭：Poly Haven 的「長苔蘚的石頭」（rock_moss_set_02，CC0）七種形狀，隨機挑一種、轉個方向、大小不一，自然散落
    rocks(stones);
    WFR = { f: new THREE.Frustum(), m: new THREE.Matrix4(), s: new THREE.Sphere(new THREE.Vector3(), 3.4) }; wolfLoad();
    // 水邊的小花：藍色一串串的穗狀花、粉色的小花團；細細的莖會隨風搖
    { const stem = (h) => withColor(new THREE.CylinderGeometry(0.004, 0.006, h, 4).translate(0, h / 2, 0), [0.3, 0.45, 0.18]);
      const spike = () => { const parts = [stem(0.42)]; for (let i = 0; i < 9; i++) { const y = 0.26 + i * 0.019, r = 0.013 * (1 - i / 11); parts.push(withColor(new THREE.SphereGeometry(r, 5, 3).translate(Math.sin(i * 2.4) * 0.006, y, Math.cos(i * 2.4) * 0.006), [0.36, 0.46, 0.86])); } return mergeG(parts); };
      const puff = () => { const parts = [stem(0.3)]; for (let i = 0; i < 5; i++) parts.push(withColor(new THREE.SphereGeometry(0.011, 5, 3).translate(Math.cos(i * 1.26) * 0.014, 0.3 + (i % 2) * 0.008, Math.sin(i * 1.26) * 0.014), [0.95, 0.62, 0.72])); return mergeG(parts); };
      const sway = true;
      const MAXB = coarse ? 650 : 1800; if (blooms.length > MAXB) { const k = blooms.length / MAXB; for (let i = 0; i < MAXB; i++) blooms[i] = blooms[Math.floor(i * k)]; blooms.length = MAXB; }   // 花的數量上限（手機少一點），平均地挑
      [[spike, 0.45, 0.78], [puff, 0.78, 1.01]].forEach(([mk, a, b]) => { const list = blooms.filter((f) => f[3] >= a && f[3] < b); if (!list.length) return;
        place(mk(), list, (it, m4) => [[1, 1, 1], m4.compose(V3(it[0], it[1], it[2]), q4.setFromEuler(e.set((it[4] - 0.5) * 0.3, it[4] * 6.28, 0)), V3(1, 0.8 + 0.5 * it[4], 1).multiplyScalar(1.4))], instVS(sway)); }); }
  }

  /* ---------- 湖面：平靜的水，細細的漣漪；映著天空、太陽和四周的山壁（山壁的輪廓用稜線高度表算，不另外畫一次場景）；
   * 岸邊淺的地方看得到湖底，越往中間越深、越暗 ---------- */
  const RIP = Array.from({ length: 16 }, () => ({ v: null }));   // 漣漪：位置 x、z，開始的時間，強弱
  function lakeMesh(hfTex) {
    RIP.forEach((r) => { r.v = new THREE.Vector4(0, 0, -99, 0); }); RIP.i = 0; RIP.walk = 0;
    const SEG = 128, pos = [LAKE.x, LAKE.y, LAKE.z], idx = [];
    for (let k = 0; k < SEG; k++) { const a = k / SEG * Math.PI * 2, r = lakeR(a) + 3; pos.push(LAKE.x + Math.cos(a) * r, LAKE.y, LAKE.z + Math.sin(a) * r); idx.push(0, 1 + (k + 1) % SEG, 1 + k); }
    const g = keepG(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    // 稜線高度表：每個方向上，盆地邊緣最高的地方
    const RN = 256, rim = new Uint16Array(RN * 4), toH = THREE.DataUtils.toHalfFloat;
    for (let k = 0; k < RN; k++) { const th = k / RN * Math.PI * 2; let mx = -1e9; for (let q = 0.6; q <= 1.0; q += 0.04) mx = Math.max(mx, hAt(Math.cos(th) * AX * q, ZC + Math.sin(th) * AZ * q)); rim[k * 4] = toH(mx); }
    const rimTex = new THREE.DataTexture(rim, RN, 1, THREE.RGBAFormat, THREE.HalfFloatType); rimTex.wrapS = THREE.RepeatWrapping; rimTex.magFilter = rimTex.minFilter = THREE.LinearFilter; rimTex.needsUpdate = true; texs.push(rimTex);
    return new THREE.Mesh(g, shader(WP, `${ATM} ${NOISE} uniform sampler2D uHF; uniform sampler2D uRim; uniform float uLY; varying vec3 vW;
      uniform vec4 uRip[16];
      float wv(vec2 p){ return vn(p * 0.6 + vec2(uT * 0.04, uT * 0.015)) * 0.7 + vn(p * 1.7 + vec2(-uT * 0.03, uT * 0.05)) * 0.3 + 0.0 * vn(p * 5.3 + vec2(uT * 0.3, -uT * 0.2)) * 0.1; }
      vec3 skyC(vec3 r){ float s = max(dot(r, uSunV), 0.0);
        vec3 hor = mix(vec3(0.80, 0.77, 0.80), vec3(0.98, 0.79, 0.62), pow(s, 2.5)); vec3 c = mix(hor, vec3(0.45, 0.54, 0.68), smoothstep(0.14, 0.75, r.y));
        return c + vec3(1.0, 0.82, 0.62) * (pow(s, 60.0) * 0.45 + pow(s, 7.0) * 0.16); }
      void main(){
        float hT = texture2D(uHF, (((vW.xz + ${L.toFixed(1)}) / ${(2 * L).toFixed(1)}) * ${(N - 1).toFixed(1)} + 0.5) / ${N.toFixed(1)}).r, dep = uLY - hT; if (dep < 0.0) discard;
        vec3 d = vW - uCam; float dist = length(d); vec3 v = d / dist;
        vec2 p = vW.xz; float w0 = wv(p), e = 0.12, k = 0.03 / (1.0 + dist * 0.04);
        vec2 g = vec2(-(wv(p + vec2(e, 0.0)) - w0) / e * k, -(wv(p + vec2(0.0, e)) - w0) / e * k);
        for (int i = 0; i < 16; i++){ vec4 rp = uRip[i]; float age = uT - rp.z; if (age < 0.0 || age > 5.5) continue;   // 漣漪：一圈一圈往外擴散、慢慢變淡
          vec2 dv = p - rp.xy; float d = length(dv) + 1e-3, x = d - age * 0.85; if (abs(x) > 1.6) continue; float env = exp(-x * x * 2.2) * exp(-age * 0.45) * rp.w / (1.0 + d * 0.35) * smoothstep(0.0, 0.3, d) * (1.0 - smoothstep(3.5, 5.5, age));   // 最後慢慢淡到完全消失
          g += dv / d * sin(x * 11.0) * env * 0.5; }
        vec3 n = normalize(vec3(g.x, 1.0, g.y)); vec3 r = reflect(v, n); r.y = abs(r.y);
        // 反射：天空，或四周的山壁（從這一點沿著反射方向走到盆地邊緣，看山有多高）
        vec2 rd = normalize(r.xz); float ax = ${(AX * 0.95).toFixed(2)}, az = ${(AZ * 0.95).toFixed(2)}; vec2 o = vec2(vW.x, vW.z - ${ZC.toFixed(1)});
        float A = rd.x * rd.x / (ax * ax) + rd.y * rd.y / (az * az), B = 2.0 * (o.x * rd.x / (ax * ax) + o.y * rd.y / (az * az)), C = o.x * o.x / (ax * ax) + o.y * o.y / (az * az) - 1.0;
        float t = (-B + sqrt(max(B * B - 4.0 * A * C, 0.0))) / (2.0 * A); vec2 hit = o + rd * t;
        float th = atan(hit.y / ${AZ.toFixed(1)}, hit.x / ${AX.toFixed(1)}), H = texture2D(uRim, vec2(th / 6.2831853 + 1.0, 0.5)).r;
        float wall = smoothstep(-0.015, 0.015, (H - vW.y) / t - r.y / max(length(r.xz), 1e-3));
        float lit = clamp(dot(-normalize(hit), normalize(uSun.xz)), 0.0, 1.0);
        vec3 wc = mix(vec3(0.17, 0.22, 0.19), vec3(0.48, 0.45, 0.4), lit * 0.8); wc = mix(wc, mix(uHaze, uHazeSun, pow(max(dot(normalize(vec3(rd.x, 0.15, rd.y)), uSun), 0.0), 5.0)) * 0.9, 1.0 - exp(-t * 0.0045));   // 倒影比山本身暗一點
        vec3 refl = mix(skyC(r), wc, wall) + vec3(1.0, 0.9, 0.75) * pow(max(dot(r, uSunV), 0.0), 400.0) * 3.0 * (1.0 - wall);
        // 水裡：淺的地方看到湖底的小石子，深的地方暗暗的青綠
        float peb = vn(p * 3.0) * 0.6 + vn(p * 9.0) * 0.4; vec3 bedC = mix(vec3(0.24, 0.24, 0.2), vec3(0.36, 0.34, 0.28), peb);
        vec3 body = mix(bedC * 0.8, vec3(0.07, 0.14, 0.15), 0.9 * smoothstep(0.0, 0.6, max(dep, 0.0)));   // 淺湖：腳邊看得到湖底
        float f = 0.1 + 0.9 * pow(1.0 - max(dot(-v, n), 0.0), 5.0);
        vec3 c = mix(body, refl, clamp(f, 0.0, 1.0));         c *= 1.0 - 0.15 * cloudSh(vW);
        gl_FragColor = vec4(atmos(c, vW), smoothstep(0.0, 0.16, dep)); }`, { opts: { transparent: true }, uniforms: { uHF: { value: hfTex }, uRim: { value: rimTex }, uLY: { value: LAKE.y }, uRip: { value: RIP.map((r) => r.v) } } }));
  }

  /* ---------- 建立空間 ---------- */
  function init(T) {
    if (scene) return;
    THREE = T; scene = new THREE.Scene(); LOD = []; QL = { q: 1, ft: 16, t: 0, gpu: false };
    coarse = (typeof matchMedia !== 'undefined' && matchMedia('(pointer:coarse)').matches) || (navigator.hardwareConcurrency || 8) <= 4;
    const V = (a) => new THREE.Vector3(...a);
    U = { uWolf: { value: new THREE.Vector4(0, 0, 0, 1) }, uWolfK: { value: V([1, 0.7, 0]) }, uSun: { value: V(SUN).normalize() }, uSunV: { value: V([SUN[0], 0, SUN[2]]).normalize().multiplyScalar(Math.cos(SUN_SEEN)).setY(Math.sin(SUN_SEEN)) }, uSunCol: { value: V([0.86, 0.69, 0.53]) }, uCam: { value: V([0, 0, 0]) }, uHaze: { value: V([0.77, 0.76, 0.8]) }, uHazeSun: { value: V([0.97, 0.82, 0.66]) },
      uFogD: { value: 0.00042 }, uMistD: { value: 0.02 }, uMistY: { value: -1.5 }, uMistH: { value: 4.0 }, uT: { value: 0 } };

    // 水路：右邊岩壁上的細瀑布沖下來，變成小溪彎彎地穿過草原，流進湖裡（最後一點在湖裡，接得上湖面）
    const ctrl = [[34, 52], [32.5, 47.5], [31.5, 43], [28.5, 37], [27, 32], [21, 22], [12, 15], [4, 10], [-3, 3], [-8, -1], [-14, -6]];
    CREEK = new THREE.CatmullRomCurve3(ctrl.map(([x, z]) => new THREE.Vector3(x, 0, z))).getSpacedPoints(160).map((p) => [p.x, p.z]);
    CREEK = CREEK.map(([x, z], k) => { const a = CREEK[Math.max(0, k - 1)], b = CREEK[Math.min(CREEK.length - 1, k + 1)], dx = b[0] - a[0], dz = b[1] - a[1], dl = Math.hypot(dx, dz) || 1;   // 自然的小彎：大彎套小彎，不規則
      const o = (fbm(k * 0.09 + 3, 7.1, 3) - 0.5) * 3.2 + (vnoise(k * 0.35 + 9, 2.3) - 0.5) * 0.7; return [x - dz / dl * o, z + dx / dl * o]; });
    const riv = [[-1900, -1300], [-1300, -760], [-820, -560], [-470, -430], [-300, -200], [-360, 60], [-560, 300], [-470, 560], [-160, 700], [260, 760], [700, 640], [1200, 820], [2000, 900]];
    RIVER = new THREE.CatmullRomCurve3(riv.map(([x, z]) => new THREE.Vector3(x, 0, z))).getSpacedPoints(220).map((p) => [p.x, p.z]);
    // 水位：沿著小溪往下游走，水位只降不升（遇到隆起的地方就挖成小河谷）；出了缺口接著往下
    { const base = (x, z) => (Math.abs(x) < L - 2 && Math.abs(z) < L - 2 ? baseHeight(x, z) : plainH(x, z)) - 0.1;
      CL = []; CREEK.forEach(([x, z], k) => CL.push(k ? Math.max(LAKE.y + 0.25, Math.min(CL[k - 1] - 0.01, base(x, z))) : base(x, z))); }   // 溪溝的底不低於湖面：湖水不會灌進溪溝，小溪一路流到湖岸才接上湖
    // 小溪和瀑布的水：畫進一張遮罩（每格約 8 公分），由地面直接畫出來 → 水永遠貼著地面、邊緣是平順的曲線
    // R 有沒有水、G 是不是瀑布（岩壁上的細水）、B A 流向
    const WATER = (() => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; CREEK.forEach(([x, z]) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); });
      const S = Math.max(x1 - x0, z1 - z0) + 4, WN = coarse ? 512 : 768, cs = S / WN, ox = x0 - 2, oz = z0 - 2, m = new Uint8Array(WN * WN * 4);
      const fallAt = (k) => sstep(0.15, 0.5, (CL[Math.max(0, k - 2)] - CL[Math.min(CL.length - 1, k + 2)]) / (4 * Math.hypot(CREEK[1][0] - CREEK[0][0], CREEK[1][1] - CREEK[0][1])));
      for (let k = 0; k < CREEK.length - 1; k++) { const [ax, az] = CREEK[k], [bx, bz] = CREEK[k + 1]; if (lakeDm(ax, az) < -2) break;
        const f = fallAt(k), hw = lerp(0.2 + 0.14 * fbm(k * 0.2, 1.3, 2), 0.05 + 0.03 * fbm(k * 0.5, 4.1, 2), f), dx = bx - ax, dz = bz - az, dl = Math.hypot(dx, dz) || 1;
        for (let j = Math.max(0, Math.floor((Math.min(az, bz) - hw - oz) / cs)); j <= Math.min(WN - 1, Math.ceil((Math.max(az, bz) + hw - oz) / cs)); j++)
          for (let i = Math.max(0, Math.floor((Math.min(ax, bx) - hw - ox) / cs)); i <= Math.min(WN - 1, Math.ceil((Math.max(ax, bx) + hw - ox) / cs)); i++) {
            const px = ox + (i + 0.5) * cs, pz = oz + (j + 0.5) * cs, t = clamp(((px - ax) * dx + (pz - az) * dz) / (dl * dl), 0, 1), d = Math.hypot(px - ax - dx * t, pz - az - dz * t), cov = 1 - sstep(hw * 0.55, hw, d), n = (j * WN + i) * 4;
            if (cov * 255 > m[n]) { m[n] = cov * 255; m[n + 1] = f * 255; m[n + 2] = (dx / dl * 0.5 + 0.5) * 255; m[n + 3] = (dz / dl * 0.5 + 0.5) * 255; } } }
      const t = new THREE.DataTexture(m, WN, WN, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; texs.push(t);
      return { tex: t, box: new THREE.Vector3(ox, oz, S) }; })();

    // 盆地的地形格子：高度 → 法線 → 太陽照不照得到（沿著太陽方向看有沒有山擋住，邊緣軟軟的）→ 顏色
    const WANT_TREE = false;   // 孤樹：房主說先拿掉
    if (WANT_TREE) { const tx = -36, tz = -40, ty = heightAt(tx, tz), crowns = [], limbs = [], R0 = (k) => hash(k * 3.7 + 1, k * 9.1 + 2), P = (x, y, z) => [tx + x, ty + y, tz + z];
      const t1 = P(0.15, 2.2, 0), t2 = P(0.3, 4.0, -0.2); limbs.push([P(0, -0.3, 0), t1, 0.45, 0.36], [t1, t2, 0.36, 0.28]);
      for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + R0(k) * 0.8, h0 = 3.0 + R0(k + 5) * 1.2, from = P(0.2, h0, -0.1), len = 2.2 + R0(k + 7);
        const to = [from[0] + Math.cos(a) * len, from[1] + 1.6 + R0(k + 2) * 1.4, from[2] + Math.sin(a) * len]; limbs.push([from, to, 0.22, 0.12]);
        crowns.push([to[0], to[1] + 0.6, to[2], 2.0 + R0(k + 11) * 0.5]);
        for (let m = 0; m < 3; m++) { const b = a + (m - 1) * 0.75, l2 = 1.1 + R0(k * 3 + m) * 0.6, end = [to[0] + Math.cos(b) * l2, to[1] + 0.5 + R0(k * 3 + m + 1) * 0.8, to[2] + Math.sin(b) * l2];
          limbs.push([to, end, 0.11, 0.05]); crowns.push([end[0], end[1] + 0.25, end[2], 1.45 + R0(k * 5 + m) * 0.5]); } }
      crowns.push([tx + 0.3, ty + 7.6, tz - 0.2, 2.6], [tx + 0.2, ty + 6.0, tz, 2.4]);   // 中間厚厚的一團，把樹幹上段也包住
      TREE = { x: tx, z: tz, y: ty, crowns, limbs }; }
    HG = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) HG[j * N + i] = heightAt(-L + i * STEP, -L + j * STEP);
    const vis = VG = new Float32Array(N * N), nrm = new Float32Array(N * N * 3), dens = new Float32Array(N * N), sd = U.uSun.value;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, x = -L + i * STEP, z = -L + j * STEP, hx = HG[j * N + Math.min(N - 1, i + 1)] - HG[j * N + Math.max(0, i - 1)], hz = HG[Math.min(N - 1, j + 1) * N + i] - HG[Math.max(0, j - 1) * N + i];
      const nx = -hx / (2 * STEP), nz = -hz / (2 * STEP), nl = Math.hypot(nx, 1, nz); nrm[k * 3] = nx / nl; nrm[k * 3 + 1] = 1 / nl; nrm[k * 3 + 2] = nz / nl;
      const y0 = HG[k] + 0.4; let v = 1, t = 1.5;
      while (t < 520) { const px = x + sd.x * t, pz = z + sd.z * t; if (px < -L || px > L || pz < -L || pz > L) break;
        const gap = y0 + sd.y * t - hAt(px, pz); if (gap < 0) { v = 0; break; } v = Math.min(v, gap / (t * 0.035)); t *= 1.07; t += 0.6; }
      if (TREE && Math.hypot(x - TREE.x, z - TREE.z) < 120) for (const [cx, cy, cz, cr] of TREE.crowns) {   // 孤樹的影子（樹冠擋住低低的陽光）
        const ox = cx - x, oy = cy - y0, oz = cz - z, t2 = ox * sd.x + oy * sd.y + oz * sd.z; if (t2 <= 0) continue;
        const d = Math.hypot(ox - sd.x * t2, oy - sd.y * t2, oz - sd.z * t2); if (d < cr * 1.05) v *= lerp(0.3, 1, sstep(cr * 0.5, cr * 1.05, d)); }
      vis[k] = clamp(v, 0, 1);
      const q = qOf(x, z), slope = 1 - nrm[k * 3 + 1], dc = polyDist(CREEK, x, z);
      dens[k] = (1 - sstep(0.22, 0.4, slope)) * (1 - sstep(Q_OUT, Q_OUT + 0.04, q)) * sstep(0.6, 1.2, dc) * sstep(0.2, 1.4, lakeDm(x, z));   // 湖裡、湖邊一圈濕地不長草
    }
    // 給草用的地形貼圖：R 高度、G 陽光、B 草的密度
    const hf = new Uint16Array(N * N * 4), toH = THREE.DataUtils.toHalfFloat;
    for (let k = 0; k < N * N; k++) { hf[k * 4] = toH(HG[k]); hf[k * 4 + 1] = toH(vis[k]); hf[k * 4 + 2] = toH(dens[k]); hf[k * 4 + 3] = 0; }
    const hfTex = new THREE.DataTexture(hf, N, N, THREE.RGBAFormat, THREE.HalfFloatType); hfTex.magFilter = hfTex.minFilter = THREE.LinearFilter; hfTex.needsUpdate = true; texs.push(hfTex);

    // 盆地的地形網格：顏色（草地、岩壁、濕的河床）和光影在這裡一次算好
    const sc = U.uSunCol.value;
    const plainCol = (x, z, ny, ndl) => { const m = fbm(x * 0.01, z * 0.01, 3), wood = sstep(0.5, 0.72, fbm(x * 0.0045 + 21, z * 0.0045 + 4, 4)), dr = polyDist(RIVER, x, z);   // 大平原的地面顏色（盆地外圈也用這個，接得起來）
      let a = [lerp(0.26, 0.4, m), lerp(0.4, 0.5, m), lerp(0.14, 0.2, m)]; a = a.map((v, ci) => lerp(v, [0.2, 0.3, 0.14][ci], 0.4 * wood * (1 - sstep(10, 30, 60 - dr))));   // 樹林底下只深一點點、邊緣柔和
      const rock = sstep(0.3, 0.5, 1 - ny); a = a.map((v, ci) => lerp(v, [0.38, 0.38, 0.37][ci], rock)); return bake(a, ny, ndl, 1, 0.6 * (1 - rock)); };
    const bake = (a, ny, ndl, v, grassK) => { const amb = 0.5 + 0.24 * ny, sunK = v * (1.0 * ndl + 0.2 * grassK); return [a[0] * (amb * 0.88 + sc.x * sunK), a[1] * (amb * 0.93 + sc.y * sunK), a[2] * (amb * 1.08 + sc.z * sunK)]; };
    const tg = keepG(new THREE.PlaneGeometry(2 * L, 2 * L, N - 1, N - 1)); tg.rotateX(-Math.PI / 2);
    const tp = tg.attributes.position, col = new Float32Array(tp.count * 3), rk = new Float32Array(tp.count), gcol = new Uint16Array(N * N * 4);   // gcol：每一格地面的顏色，給草的根部用
    for (let n = 0; n < tp.count; n++) {
      const x = tp.getX(n), z = tp.getZ(n), i = Math.round((x + L) / STEP), j = Math.round((z + L) / STEP), k = j * N + i; tp.setY(n, HG[k]);
      const ny = nrm[k * 3 + 1], slope = 1 - ny, ndl = Math.max(0, nrm[k * 3] * sd.x + ny * sd.y + nrm[k * 3 + 2] * sd.z), m = fbm(x * 0.05, z * 0.05, 3), m2 = fbm(x * 0.3, z * 0.3, 2);
      let a = GRASS_BASE.map((c, ci) => lerp(c, GRASS_TOP[ci], 0.35 + 0.25 * m)); { const hi = sstep(0.8, 0.95, qOf(x, z)); a = a.map((c, ci) => lerp(c, [0.3, 0.38, 0.22][ci], hi * 0.6)); }   // 高處的草色淡一點、不要螢光綠
      { const k = 1 - sstep(Q_OUT - 0.02, Q_OUT + 0.22, qOf(x, z)); a = a.map((c, ci) => c * lerp(1, [0.85, 0.88, 0.8][ci], k)); }   // 盆地裡的草地：暗一點、少一點黃，和近處的草在中間接上（地面、假草、草根都用這個顏色）                              // 草地（和草葉同一個顏色）
      const rock = sstep(0.24, 0.42, slope), rc = 0.36 + 0.12 * m2; rk[n] = rock; a = a.map((c, ci) => lerp(c, [rc, rc, rc * 0.96][ci], rock));   // 岩壁
      const [dcr, atc] = polyNear(CREEK, x, z), ci = Math.min(CL.length - 2, Math.floor(atc)), fallK = sstep(0.12, 0.35, (CL[ci] - CL[ci + 1]) / (Math.hypot(CREEK[ci + 1][0] - CREEK[ci][0], CREEK[ci + 1][1] - CREEK[ci][1]) || 1));
      const wet = Math.max(1 - sstep(0.5, 1.2, dcr), 0.45 * (1 - sstep(0.2, 1.6 + 1.2 * fbm(x * 0.3, z * 0.3, 2), lakeDm(x, z))), (1 - sstep(0.4, 1.4 + 0.8 * fbm(x * 0.4, z * 0.4, 2), dcr)) * fallK); a = a.map((c, ci) => lerp(c, [0.2, 0.23, 0.2][ci], wet * 0.8));   // 溪邊、湖邊、瀑布兩旁：濕濕的深色地面
      const ob = sstep(Q_OUT - 0.02, Q_OUT + 0.22, qOf(x, z)), b0 = bake(a, ny, ndl, vis[k], dens[k]), pc = ob > 0 ? plainCol(x, z, ny, ndl) : b0, b = b0.map((v, ci) => lerp(v, pc[ci], ob));   // 稜線外：漸漸換成大平原的顏色和光影
      col[n * 3] = b[0]; col[n * 3 + 1] = b[1]; col[n * 3 + 2] = b[2];
      gcol[k * 4] = toH(b[0]); gcol[k * 4 + 1] = toH(b[1]); gcol[k * 4 + 2] = toH(b[2]); gcol[k * 4 + 3] = 0;
    }
    const gTex = new THREE.DataTexture(gcol, N, N, THREE.RGBAFormat, THREE.HalfFloatType); gTex.magFilter = gTex.minFilter = THREE.LinearFilter; gTex.needsUpdate = true; texs.push(gTex);
    tg.setAttribute('color', new THREE.BufferAttribute(col, 3)); tg.setAttribute('rk', new THREE.BufferAttribute(rk, 1)); tg.computeVertexNormals();
    const cliffTex = (f) => { const t = new THREE.TextureLoader().load(new URL('../models/cliff/' + f + '?v=1', SRC).href); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; texs.push(t); return t; };   // 岩壁的照片貼圖
    const CLD = cliffTex('diff.jpg'), CLN = cliffTex('nor.jpg');
    const groundFS = `${ATM} ${NOISE} uniform sampler2D uWM; uniform vec3 uWB; uniform sampler2D uCD; uniform sampler2D uCN; uniform float uWave; varying vec3 vNrm; varying float vRk; varying vec3 vC; varying vec3 vW;
      vec3 cl3(sampler2D t, vec2 a, vec2 b, vec2 c, float m, float f){ vec3 A = texture2D(t, a).rgb, B = texture2D(t, b).rgb, C = texture2D(t, c).rgb; return mix(mix(A, B, m), mix(B, C, m), f); }
      void main(){ vec3 dx = dFdx(vW), dy = dFdy(vW); vec3 n = normalize(cross(dx, dy)); if (n.y < 0.0) n = -n; float steep = max(smoothstep(0.5, 0.75, 1.0 - n.y), smoothstep(0.05, 0.6, vRk)), inB = 1.0 - smoothstep(${Q_IN.toFixed(2)}, ${(Q_OUT + 0.02).toFixed(2)}, length(vec2(vW.x / ${AX.toFixed(1)}, (vW.z - ${ZC.toFixed(1)}) / ${AZ.toFixed(1)})));   // inB：在盆地裡（稜線以內）   // 岩石：和地面顏色同一個判斷（顏色是岩石的地方就貼岩石照片、沒有草浪）
        float g = vn(vW.xz * 0.35) * 0.5 + vn(vW.xz * 1.7) * 0.3 + vn(vW.xz * 6.0) * 0.2;
        vec3 rock = vC;
        if (steep > 0.01){   // 岩壁：Poly Haven「Rock Face 03」的照片（取明暗和凹凸，顏色沿用灰綠的岩色），從兩個水平方向投影上去，每 7 公尺重複一次
          vec3 sn = normalize(vNrm); vec2 wq = pow(abs(sn.xz), vec2(4.0)); wq /= wq.x + wq.y + 1e-4;   // 用平滑的法線決定投影方向（不會沿著三角形出現斜紋）
          // 兩種尺寸、轉了方向的同一張照片，交界跟著一大片一大片的雜訊變化 → 看不出重複
          float mixK = smoothstep(0.35, 0.65, vn(vW.xz * 0.035 + vW.y * 0.02 + 5.0)); mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
          vec2 wp = vec2(vn(vW.xz * 0.013 + vW.y * 0.01 + 1.0), vn(vW.xz * 0.013 - vW.y * 0.01 + 8.0)) * 9.0 + vec2(vn(vW.xz * 0.06 + 3.0), vn(vW.zx * 0.06 + 5.0)) * 1.5;   // 大範圍扭曲：花紋不會整齊地一格一格重複
          vec2 ux = (vW.zy + wp) / 8.0, uz = (vW.xy + wp.yx) / 8.0, ux2 = rot * (vW.zy - wp) / 21.0 + 0.37, uz2 = rot * (vW.xy - wp.yx) / 21.0 + 0.61;
          vec2 ux3 = mat2(0.6, 0.8, -0.8, 0.6) * (vW.zy + wp * 2.0) / 53.0 + 0.13, uz3 = mat2(0.6, 0.8, -0.8, 0.6) * (vW.xy + wp.yx * 2.0) / 53.0 + 0.79;   // 遠處用的大尺寸
          float farK = smoothstep(18.0, 55.0, distance(vW, uCam));   // 近處：8 公尺和 21 公尺的照片交錯；遠處：21 公尺和 53 公尺（細紋在遠處排得太密就看得出重複）
          vec3 dX = cl3(uCD, ux, ux2, ux3, mixK, farK), dZ = cl3(uCD, uz, uz2, uz3, mixK, farK);
          vec3 nX = cl3(uCN, ux, ux2, ux3, mixK, farK) * 2.0 - 1.0, nZ = cl3(uCN, uz, uz2, uz3, mixK, farK) * 2.0 - 1.0;
          float lum = dot(dX * wq.x + dZ * wq.y, vec3(0.3, 0.59, 0.11));
          float gul = vn(vec2((vW.x - vW.z) * 0.06 + vn(vW.xz * 0.03) * 2.0, vW.y * 0.012)), strata = vn(vec2(vW.y * 0.22 + (vW.x + vW.z) * 0.035 + vn(vW.xz * 0.02) * 3.0, (vW.x + vW.z) * 0.008));
          lum *= (0.62 + 0.7 * gul) * (0.85 + 0.3 * strata) * (0.85 + 0.3 * vn(vec2((vW.x - vW.z) * 0.15, vW.y * 0.02)));   // 大範圍的結構：順坡往下的深色溝痕、斜斜的岩層、雨水流過的條紋
          float bump = dot(nX.xy, vec2(-uSun.z * sign(sn.x), uSun.y)) * wq.x + dot(nZ.xy, vec2(uSun.x * sign(sn.z), uSun.y)) * wq.y;   // 凹凸：朝太陽的一側亮、背光的一側暗
          vec2 rp = vec2((vW.x - vW.z) * 0.7, vW.y); float moss = smoothstep(0.55, 0.75, fbm(rp * 0.09 + 3.0)) * 0.5 + smoothstep(0.32, 0.18, lum) * 0.25;   // 苔蘚：一片一片，凹處多一點
          rock = vC * (0.42 + 1.4 * lum) * (1.0 + bump * 0.8); rock = mix(rock, rock * vec3(0.72, 0.95, 0.58), moss); }
        vec3 c = mix(vC * (0.9 + 0.2 * g), rock, steep);
        { vec2 WD = normalize(vec2(0.8, -0.6)), q0 = vW.xz * 0.05 - WD * uT * 0.32; float wn = vn(q0) * 0.6 + vn(q0 * 2.4 + 7.0) * 0.3 + vn(q0 * 5.0 + 3.0) * 0.1;   // 遠處的草浪：和草同一陣風
          float wa = smoothstep(0.42, 0.86, wn), far = smoothstep(${(coarse ? 7 : 12).toFixed(1)}, ${(coarse ? 13 : 20).toFixed(1)}, distance(vW.xz, uCam.xz)) * (1.0 - steep) * uWave * inB;   // uWave：盆地裡才有草浪，盆地外的大地沒有
          float streak = vn(vec2(dot(vW.xz, WD) * 0.6, dot(vW.xz, vec2(-WD.y, WD.x)) * 4.0) - WD * uT * 1.2);
          c *= 1.0 + far * (wa * (0.34 + 0.14 * streak) - 0.1); c = mix(c, c * vec3(1.12, 1.1, 0.88), wa * far * 0.6); }   // 風吹過的地方：草葉被壓低、翻出亮亮的一面，帶一點逆光的淡黃
        vec2 wq = (vW.xz - uWB.xy) / uWB.z; if (wq.x > 0.0 && wq.y > 0.0 && wq.x < 1.0 && wq.y < 1.0){ vec4 wm = texture2D(uWM, wq); if (wm.r > 0.004){   // 小溪、瀑布的細水
          vec2 fl = wm.ba * 2.0 - 1.0; vec3 v = normalize(vW - uCam), rr = reflect(v, vec3(0.0, 1.0, 0.0)); float fr = 0.16 + 0.6 * pow(1.0 - abs(v.y), 5.0);
          vec3 sky = mix(vec3(0.68, 0.71, 0.77), vec3(0.98, 0.84, 0.68), pow(max(dot(rr, uSun), 0.0), 6.0));
          float gl = vn(vW.xz * 3.0 - fl * uT * 0.5 + vec2(0.0, vW.y * 0.8 + uT * 0.6 * wm.g)) * vn(vW.xz * 7.0 - fl * uT * 0.8 + 3.0 + vec2(vW.y * 1.6 + uT * 0.9 * wm.g, 0.0));
          vec3 under = mix(c * 0.55 + vec3(0.02, 0.06, 0.07), c * 0.42, wm.g);
          vec3 w = mix(under, sky, fr * (1.0 - 0.7 * wm.g)) + vec3(0.9, 0.92, 0.95) * smoothstep(0.32, 0.6, gl) * (0.04 + 0.1 * wm.g);
          c = mix(c, w, wm.r); } }
        c *= 1.0 - (0.08 + 0.14 * uWave * inB) * cloudSh(vW); gl_FragColor = vec4(atmos(c, vW), 1.0); }`;   // 雲影：盆地外從高處看會變成一大塊，淡一點
    scene.add(new THREE.Mesh(tg, shader(`attribute vec3 color; attribute float rk; varying vec3 vC; varying vec3 vW; varying vec3 vNrm; varying float vRk; void main(){ vC = color; vNrm = normal; vRk = rk; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`, groundFS, { opts: DERIV, uniforms: { uWM: { value: WATER.tex }, uWB: { value: WATER.box }, uCD: { value: CLD }, uCN: { value: CLN }, uWave: { value: 1 } } })));

    // 外面的大平原（在盆地格子外面）：草原、一片片樹林下的深色地面、大河的河道；光影也一次算好
    { const SZ = 6400, SEGS = coarse ? 180 : 400, g = keepG(new THREE.PlaneGeometry(SZ, SZ, SEGS, SEGS)); g.rotateX(-Math.PI / 2);
      const p = g.attributes.position, c = new Float32Array(p.count * 3), H = new Float32Array(p.count);
      for (let n = 0; n < p.count; n++) { const x = p.getX(n), z = p.getZ(n); H[n] = (Math.abs(x) < L - 2 && Math.abs(z) < L - 2) ? Math.min(plainH(x, z), heightAt(x, z)) - 3 : plainH(x, z); p.setY(n, H[n]); }
      g.computeVertexNormals(); const nn = g.attributes.normal;
      for (let n = 0; n < p.count; n++) { const x = p.getX(n), z = p.getZ(n), ny = nn.getY(n), ndl = Math.max(0, nn.getX(n) * sd.x + ny * sd.y + nn.getZ(n) * sd.z), m = fbm(x * 0.01, z * 0.01, 3);
        const b = plainCol(x, z, ny, ndl); c[n * 3] = b[0]; c[n * 3 + 1] = b[1]; c[n * 3 + 2] = b[2]; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      const m = new THREE.Mesh(g, shader(`attribute vec3 color; varying vec3 vC; varying vec3 vW; varying vec3 vNrm; varying float vRk; void main(){ vC = color; vNrm = normal; vRk = 0.0; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`, groundFS, { opts: DERIV, uniforms: { uWM: { value: WATER.tex }, uWB: { value: new THREE.Vector3(0, 0, 0.01) }, uCD: { value: CLD }, uCN: { value: CLN }, uWave: { value: 0 } } }));   // 大平原也用同一支地面著色器（盆地外沒有小溪：遮罩範圍給一個不會命中的位置）
      m.frustumCulled = false; scene.add(m);
      // 平原上的樹：一片片樹林和零散的樹，圓圓的闊葉樹和尖尖的針葉樹；不長在河邊和盆地的外坡上
      const R = (s) => hash(s * 1.37, s * 7.11), pick = [], NT = coarse ? 1000 : 2600;
      for (let s = 0; pick.length < NT && s < NT * 30; s++) { const ang = R(s) * Math.PI * 2, d = 230 + Math.pow(R(s + 0.5), 0.8) * 1900, x = Math.cos(ang) * d, z = Math.sin(ang) * d;
        if (qOf(x, z) < 1.62) continue; const wood = fbm(x * 0.0045 + 21, z * 0.0045 + 4, 4), dr = polyDist(RIVER, x, z);
        if (dr < 22) continue; const want = wood > 0.58 ? 0.85 : (dr < 60 ? 0.12 : 0.03); if (R(s + 0.25) > want) continue;
        pick.push([x, plainH(x, z), z, 7 + R(s + 0.7) * 9, R(s + 0.9) < (wood > 0.6 ? 0.45 : 0.15) ? 1 : 0, R(s + 0.3)]); }
      for (let s2 = 0, nb = 0; nb < (coarse ? 500 : 1400) && s2 < 90000; s2++) {   // 灌木：樹林邊緣多、草原上零散
        const ang = R(s2 + 0.11) * Math.PI * 2, d = 200 + Math.pow(R(s2 + 0.61), 0.7) * 1500, x = Math.cos(ang) * d, z = Math.sin(ang) * d;
        if (qOf(x, z) < 1.6) continue; const wood = fbm(x * 0.0045 + 21, z * 0.0045 + 4, 4), dr = polyDist(RIVER, x, z); if (dr < 16) continue;
        const want = wood > 0.5 && wood < 0.62 ? 0.7 : (dr < 50 ? 0.25 : 0.05); if (R(s2 + 0.37) > want) continue;
        pick.push([x, plainH(x, z), z, 1.6 + R(s2 + 0.77) * 2.2, 2, R(s2 + 0.53)]); nb++; }
      const lumpy = (r, seed) => { const g = new THREE.SphereGeometry(r, coarse ? 6 : 8, coarse ? 4 : 6),   // 手機：遠處的樹面數少一點
        p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + (fbm(x * 4 + seed, y * 4 + z * 3 + seed, 3) - 0.5) * 0.55; p.setXYZ(i, x * k, y * k, z * k); } g.computeVertexNormals(); return g; };
      const treeMesh = (kind) => {
        const parts = [];
        if (kind === 0) { [[0, 0.62, 0, 0.36], [0.2, 0.56, 0.08, 0.26], [-0.18, 0.58, -0.1, 0.27], [0.04, 0.8, -0.05, 0.25], [-0.08, 0.5, 0.18, 0.22]].forEach(([x, y, z, r], k) => parts.push([lumpy(r, k * 3.3).translate(x, y, z), [0.2, 0.33, 0.13]]));
          parts.push([new THREE.CylinderGeometry(0.03, 0.05, 0.42, 4, 1, true).translate(0, 0.21, 0), [0.27, 0.21, 0.15]]); }
        else if (kind === 1) { [[0.42, 0.38, 0.45], [0.33, 0.36, 0.72], [0.22, 0.32, 0.96]].forEach(([r, h, y]) => parts.push([new THREE.ConeGeometry(r, h, 6, 1, true).translate(0, y, 0), [0.12, 0.22, 0.15]]));
          parts.push([new THREE.CylinderGeometry(0.025, 0.04, 0.4, 4, 1, true).translate(0, 0.2, 0), [0.25, 0.2, 0.15]]); }
        else { [[0, 0.32, 0, 0.42], [0.3, 0.24, 0.1, 0.3], [-0.28, 0.25, -0.06, 0.32]].forEach(([x, y, z, r], k) => parts.push([lumpy(r, k * 5.1 + 2).translate(x, y, z).scale(1, 0.75, 1), [0.24, 0.36, 0.15]])); }
        const P = [], Nn = [], C = [], LY = []; parts.forEach(([gg, col]) => { const q = gg.index ? gg.toNonIndexed() : gg; if (!q.attributes.normal) q.computeVertexNormals(); const pa = q.attributes.position, na = q.attributes.normal;
          for (let i = 0; i < pa.count; i++) { P.push(pa.getX(i), pa.getY(i), pa.getZ(i)); Nn.push(na.getX(i), na.getY(i), na.getZ(i)); C.push(...col); LY.push(pa.getY(i)); } gg.dispose(); });
        const geo = keepG(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.setAttribute('ly', new THREE.Float32BufferAttribute(LY, 1));
        const list = pick.filter((t) => t[4] === kind), ai = new Float32Array(list.length);
        const im = new THREE.InstancedMesh(geo, shader(
          `attribute vec3 color; attribute float ly; attribute float aV; varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vLy; varying float vVr; void main(){ vC = color; vLy = ly; vVr = aV; vN = normalize(mat3(modelMatrix * instanceMatrix) * normal); vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
          `${ATM} ${NOISE} varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vLy; varying float vVr; void main(){ vec3 n = normalize(vN); float wrap = clamp((dot(n, uSun) + 0.35) / 1.35, 0.0, 1.0);
            vec3 col = vC * (0.85 + 0.3 * vVr) * mix(vec3(1.0), vec3(1.12, 1.08, 0.85), step(0.7, vVr)) * (0.9 + 0.2 * vn(vW.xz * 0.9 + vW.y));   // 每棵樹的綠稍有不同，有幾棵偏黃
            float occ = 0.55 + 0.45 * smoothstep(0.25, 0.9, vLy);   // 樹冠下半部、裡面比較暗
            vec3 c = col * occ * (vec3(0.46, 0.5, 0.6) * (0.6 + 0.4 * n.y) + uSunCol * wrap * 1.1 * (1.0 - 0.6 * cloudSh(vW))); gl_FragColor = vec4(atmos(c, vW), 1.0); }`), list.length);
        const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), e = new THREE.Euler();
        list.forEach((t, i) => { const sc = t[3] * (kind === 1 ? 1.3 : 1); ai[i] = t[5]; m4.compose(new THREE.Vector3(t[0], t[1] - 0.3, t[2]), q4.setFromEuler(e.set(0, t[5] * 6.28, 0)), new THREE.Vector3(sc * (0.85 + 0.3 * t[5]), sc * (0.9 + 0.25 * R(i + 0.5)), sc * (0.85 + 0.3 * t[5]))); im.setMatrixAt(i, m4); });
        geo.setAttribute('aV', new THREE.InstancedBufferAttribute(ai, 1)); im.frustumCulled = false; scene.add(im); };
      treeMesh(0); treeMesh(1); treeMesh(2);
    }
    // 水：岩壁上的瀑布和盆地裡的小溪、湖、平原上的大河
    scene.add(lakeMesh(hfTex));
    scene.add(waterRibbon(RIVER, () => 10, () => PLAIN - 4.6 + 1.2, 0));
    riverside();

    // 天空：清晨的漸層（地平線靠太陽那邊是粉橘色，往上是淡淡的藍灰）、太陽與光暈、被晨光染成粉色的雲
    skyMesh = new THREE.Mesh(keepG(new THREE.SphereGeometry(5000, 48, 24)), shader(
      `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
      `${ATM} ${NOISE} varying vec3 vD; void main(){ vec3 d = normalize(vD); float s = max(dot(d, uSunV), 0.0), y = d.y;
        vec3 hor = mix(vec3(0.80, 0.77, 0.80), vec3(0.98, 0.79, 0.62), pow(s, 2.5)); vec3 mid = mix(vec3(0.72, 0.74, 0.81), vec3(0.93, 0.80, 0.74), pow(s, 4.0));
        vec3 c = mix(hor, mid, smoothstep(0.0, 0.16, y)); c = mix(c, vec3(0.45, 0.54, 0.68), smoothstep(0.14, 0.75, y)); if (y < 0.0) c = mix(hor, uHaze, smoothstep(0.0, -0.12, y));
        vec2 uv = d.xz / (y + 0.12) * 1.3; float cl = fbm(uv * 0.9 + vec2(uT * 0.004, 0.0)), cl2 = fbm(uv * 2.3 - 5.0);
        float cov = smoothstep(0.5, 0.78, cl * 0.75 + cl2 * 0.3) * smoothstep(0.02, 0.2, y) * (1.0 - smoothstep(0.6, 0.95, y));
        vec3 lit = mix(vec3(0.86, 0.79, 0.82), vec3(1.0, 0.8, 0.64), pow(s, 2.0)), shade = vec3(0.56, 0.56, 0.64);
        c = mix(c, mix(shade, lit, smoothstep(0.35, 0.8, cl2)), cov * 0.85);
        c += vec3(1.0, 0.82, 0.62) * (pow(s, 900.0) * 3.0 + pow(s, 60.0) * 0.45 + pow(s, 7.0) * 0.16) * (1.0 - cov * 0.6);
        gl_FragColor = vec4(c, 1.0); }`, { opts: { side: THREE.BackSide, depthWrite: false } }));
    skyMesh.renderOrder = -10; skyMesh.frustumCulled = false; scene.add(skyMesh);

    // 平原盡頭的山脈：一層一層柔和的山。前面是長滿草和樹的圓圓山丘，中間是藍灰色的山，最後面是高一點的山，只有最高的頂上有一點雪；
    // 山和山之間掛著雲帶。山的輪廓圓緩，不做尖刺和懸崖；太陽照到的那面帶一點暖、背光那面偏藍，越遠越淡（大河流出去的地方讓出一道河谷）
    { const R0 = 2200, R1 = 7800, P = 1.4, NA = coarse ? 540 : 1080, NR = coarse ? 56 : 110;
      const rTh = [Math.atan2(-1300, -1900), Math.atan2(900, 2000)];   // 大河流出去的兩個方向
      const ang = (th, f, sd, o = 4) => fbm(Math.cos(th) * f + sd * 7.3, Math.sin(th) * f + sd * 3.1, o);   // 沿著一圈變化的雜訊（頭尾接得起來）
      const LAY = [[2850, 380, 170, 320, 3.2, 1], [3950, 650, 460, 800, 2.6, 2], [5700, 1000, 820, 1550, 2.2, 3]];   // 每一層：離中心多遠、多寬、最低、最高、沿著一圈有幾座、種子
      const mtnH = (x, z) => { const r = Math.hypot(x, z), th = Math.atan2(z, x);
        let gap = 1; for (const t of rTh) gap *= 1 - 0.4 * Math.exp(-Math.pow(angDist(th, t), 2) / 0.06);   // 河谷：寬寬緩緩地低下去
        let h = lerp(-125, -60, sstep(2200, 3000, r)), e = 0;
        for (let l = 0; l < LAY.length; l++) { const [c, w, lo, hi, f, sd] = LAY[l], pk = ang(th, f, sd, 3), sh = (ang(th, f * 0.6, sd + 9, 3) - 0.5) * w * 0.9;   // 山脊線前後彎一彎
          const top = lerp(lo, hi, sstep(0.22, 0.78, pk)) * (l < 2 ? gap : 1), d = Math.abs(r - c - sh) / w;
          const v = -60 + (top + 60) * Math.exp(-Math.pow(d, 1.35) * 1.6) * (1 + 0.1 * (fbm(x * 0.0025 + l, z * 0.0025, 3) - 0.5));
          e += Math.exp(v / 70); }
        return Math.max(h, 70 * Math.log(e)) * (1 - sstep(7200, R1, r)) + h * sstep(7200, R1, r); };   // 幾層疊在一起，交界圓圓地接起來
      const C = NR + 1, cnt = (NA + 1) * C, pos = new Float32Array(cnt * 3), H = new Float32Array(cnt), mi = new Float32Array(cnt * 2), idx = [];
      const rOf = (i) => R0 + (R1 - R0) * Math.pow(i / NR, P);
      for (let a = 0; a <= NA; a++) { const th = a / NA * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
        for (let i = 0; i <= NR; i++) { const r = rOf(i), k = a * C + i; H[k] = a === NA ? H[i] : mtnH(c * r, s * r); pos[k * 3] = c * r; pos[k * 3 + 1] = H[k]; pos[k * 3 + 2] = s * r; }
        if (a) for (let i = 0; i < NR; i++) { const k = (a - 1) * C + i; idx.push(k, k + C, k + 1, k + 1, k + C, k + C + 1); } }
      for (let pass = 0; pass < 1; pass++) { const T = H.slice();   // 輕輕抹平比網格還細的起伏
        for (let a = 0; a < NA; a++) for (let i = 1; i < NR; i++) { const k = a * C + i, l = ((a + NA - 1) % NA) * C + i, r = ((a + 1) % NA) * C + i;
          H[k] = T[k] * 0.4 + (T[l] + T[r] + T[k - 1] + T[k + 1]) * 0.15; }
        for (let i = 0; i <= NR; i++) H[NA * C + i] = H[i]; }
      for (let k = 0; k < cnt; k++) pos[k * 3 + 1] = H[k];
      const hLook = (x, z) => { const r = Math.hypot(x, z); if (r < R0 || r > R1) return null; let th = Math.atan2(z, x); if (th < 0) th += Math.PI * 2;
        const fa = th / (Math.PI * 2) * NA, fi = Math.pow((r - R0) / (R1 - R0), 1 / P) * NR, a = Math.min(NA - 1, Math.floor(fa)), i = Math.min(NR - 1, Math.floor(fi)), u = fa - a, v = fi - i, k = a * C + i;
        return lerp(lerp(H[k], H[k + 1], v), lerp(H[k + C], H[k + C + 1], v), u); };
      const sd = U.uSun.value;
      for (let a = 0; a <= NA; a++) for (let i = 0; i <= NR; i++) { const k = a * C + i, x = pos[k * 3], z = pos[k * 3 + 2], h = H[k];
        let sh = 1; for (let t = 25, s = 0; s < 44 && sh > 0; s++, t *= 1.11) { const g = hLook(x + sd.x * t, z + sd.z * t); if (g === null) break; sh = Math.min(sh, clamp((h + 3 + sd.y * t - g) / (t * 0.045), 0, 1)); }   // 往太陽走，看有沒有山擋住（邊緣軟軟的）
        const aa = a % NA, nb = (da, di) => H[((aa + da + NA) % NA) * C + clamp(i + di, 0, NR)];
        const avg = (nb(-3, 0) + nb(3, 0) + nb(0, -3) + nb(0, 3) + nb(-2, -2) + nb(2, 2) + nb(-2, 2) + nb(2, -2)) / 8;
        mi[k * 2] = sh; mi[k * 2 + 1] = clamp(0.8 + (h - avg) / 220, 0.4, 1.15); }   // 山谷裡暗一點、山脊亮一點
      const g = keepG(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('mi', new THREE.BufferAttribute(mi, 2)); g.setIndex(idx); g.computeVertexNormals();
      const mtn = new THREE.Mesh(g, shader(`attribute vec2 mi; varying vec2 vM; varying vec3 vW; varying vec3 vN; void main(){ vM = mi; vN = normal; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        `${ATM} ${NOISE} varying vec2 vM; varying vec3 vW; varying vec3 vN; void main(){
          vec3 n = normalize(vN); vec2 bp = vW.xz * 0.006; float b0 = fbm(bp), bx = fbm(bp + vec2(0.05, 0.0)), bz = fbm(bp + vec2(0.0, 0.05));
          n = normalize(n - vec3(bx - b0, 0.0, bz - b0) * 5.0);   // 坡面上淡淡的起伏
          float y = vW.y, g = fbm(vW.xz * 0.004 + 3.0), g2 = fbm(vW.xz * 0.02);
          vec3 green = mix(vec3(0.24, 0.32, 0.18), vec3(0.13, 0.2, 0.14), smoothstep(0.4, 0.65, g)) * (0.85 + 0.3 * g2);   // 草坡和一片片樹林
          vec3 hill = mix(vec3(0.3, 0.33, 0.3), vec3(0.36, 0.38, 0.4), g2);   // 高一點的地方：灰綠色的草和岩
          vec3 alb = mix(green, hill, smoothstep(380.0, 800.0, y + 150.0 * (g - 0.5)));
          float snow = smoothstep(1180.0, 1300.0, y + 160.0 * (g2 - 0.5) + 100.0 * (n.y - 0.7));   // 只有最高的頂上有雪
          alb = mix(alb, vec3(0.9, 0.91, 0.95), snow);
          float ndl = max(dot(n, uSun), 0.0), sh = vM.x * (1.0 - 0.4 * cloudSh(vW));
          vec3 amb = mix(vec3(0.3, 0.38, 0.58), vec3(0.5, 0.58, 0.74), n.y * 0.5 + 0.5) * vM.y;
          vec3 c = alb * (mix(uSunCol, vec3(0.8), 0.3) * 1.6 * smoothstep(0.0, 0.8, ndl) * sh + amb * 0.7);
          vec3 d = vW - uCam; float dist = length(d); vec3 dir = d / dist;
          vec3 hz = mix(uHaze, uHazeSun, pow(max(dot(dir, uSunV), 0.0), 5.0));
          float HH = 650.0, y0 = max(uCam.y + 92.0, 0.0), y1 = max(y + 92.0, 0.0), dh = y1 - y0, e0 = exp(-y0 / HH), e1 = exp(-y1 / HH);
          float fm = abs(dh) > 1.0 ? HH * (e0 - e1) / dh : e0;   // 空氣越高越稀薄：山腳霧濛濛的，山頂清楚一點
          gl_FragColor = vec4(mix(c, hz, 1.0 - exp(-dist * uFogD * 1.05 * fm)), 1.0); }`, { opts: DERIV }));
      mtn.frustumCulled = false; scene.add(mtn); }
    // 山間的雲帶：掛在前山和後山之間，一團一團、有斷有續，慢慢飄；朝太陽那邊透著暖光
    for (const [R, y0, hh, sp, sd] of [[3350, 60, 300, 1, 1], [4750, 300, 380, -0.7, 2], [6400, 650, 400, 0.5, 3]]) {
      const SEG = 360, pos = [], uv = [], idx = [];
      for (let s = 0; s <= SEG; s++) { const th = s / SEG * Math.PI * 2; for (let r = 0; r <= 1; r++) { pos.push(Math.cos(th) * R, y0 + r * hh, Math.sin(th) * R); uv.push(s / SEG, r); }
        if (s) { const a = (s - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
      const g = keepG(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
      const m = new THREE.Mesh(g, shader(`varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        `${ATM} ${NOISE} varying vec2 vUv; varying vec3 vW; void main(){ float t = uT * 0.0004 * ${sp.toFixed(1)};
          vec2 q = vec2(vUv.x * 110.0 + t * 110.0 + ${sd * 17}.0, vUv.y * 2.4); float n = fbm(q) * 0.7 + fbm(q * 2.6 + 5.0) * 0.3;
          float band = smoothstep(0.35, 0.62, fbm(vec2(vUv.x * 18.0 + t * 18.0 + ${sd * 5}.0, 1.0 + ${sd}.0)));   // 有的地方有雲、有的地方沒有
          float a = smoothstep(0.32 + 0.42 * vUv.y, 0.6 + 0.35 * vUv.y, n) * smoothstep(0.0, 0.3, vUv.y) * band;   // 上緣一團團鼓起來，下緣淡淡地融進山裡
          vec3 v = normalize(vW - uCam); float sf = pow(max(dot(v, uSunV), 0.0), 3.0);
          vec3 c = mix(vec3(0.8, 0.8, 0.85), vec3(1.0, 0.87, 0.76), sf) * mix(0.82, 1.02, vUv.y);
          gl_FragColor = vec4(atmos(c, vW), a * 0.85); }`, { opts: { transparent: true, depthWrite: false, side: THREE.DoubleSide } }));
      m.frustumCulled = false; m.renderOrder = 4; scene.add(m); }

    // 盆底的晨霧：幾片很淡、慢慢飄的霧，多在遠處和低處；走近時會淡掉，不會撞上一片硬邊
    for (const [x, z, w, d, y] of [[-10, -70, 90, 40, 2.5], [20, -40, 70, 35, 1.6], [-30, -20, 60, 30, 3.5], [35, 10, 50, 30, 1.2], [-300, -150, 700, 400, 6], [-400, 400, 800, 500, 8]]) {
      const g = keepG(new THREE.PlaneGeometry(w, d, 1, 1)); g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, shader(WP, `${ATM} ${NOISE} uniform vec2 uC; uniform vec2 uS; uniform sampler2D uHF; varying vec3 vW; void main(){ vec2 q = (vW.xz - uC) / uS; float edge = (1.0 - smoothstep(0.25, 0.5, abs(q.x))) * (1.0 - smoothstep(0.2, 0.5, abs(q.y)));
          float n = fbm(vW.xz * (0.03 * 90.0 / uS.x) + vec2(uT * 0.01, uT * 0.004)); vec3 vd = normalize(vW - uCam); vec2 hq = (vW.xz + ${L.toFixed(1)}) / ${(2 * L).toFixed(1)}; float inG = step(abs(hq.x - 0.5), 0.49) * step(abs(hq.y - 0.5), 0.49), above = vW.y - texture2D(uHF, (hq * ${(N - 1).toFixed(1)} + 0.5) / ${N.toFixed(1)}).r;
          float a = mix(1.0, smoothstep(0.0, 3.0, above), inG) * mix(1.0, smoothstep(0.02, 0.14, abs(vd.y)), step(300.0, uS.x)) * smoothstep(0.35, 0.8, n) * edge * 0.4 * smoothstep(4.0, 22.0, distance(vW, uCam));
          vec3 v = normalize(vW - uCam); vec3 c = mix(uHaze, uHazeSun, pow(max(dot(v, uSunV), 0.0), 3.0)) * 1.04; gl_FragColor = vec4(c, a); }`,
        { uniforms: { uC: { value: new THREE.Vector2(x, z) }, uS: { value: new THREE.Vector2(w, d) }, uHF: { value: hfTex } }, opts: { transparent: true, depthWrite: false } }));
      m.position.set(x, (Math.abs(x) < L && Math.abs(z) < L ? hAt(x, z) : plainH(x, z)) + y, z); m.renderOrder = 5; scene.add(m); }

    // 草：一大片寬一點、有弧度的草葉，跟著訪客（以訪客為中心、四周一圈），在顯示卡上照著地形擺放、隨風擺動
    const R = coarse ? 12 : 19, NB = coarse ? 60000 : 230000, NF = coarse ? 1400 : 4200, SEGB = 5;
    const blade = new THREE.InstancedBufferGeometry(); { const p = []; for (let s = 0; s <= SEGB; s++) p.push(0, s / SEGB, 0, 1, s / SEGB, 0); const idx = [];
      for (let s = 0; s < SEGB; s++) { const a = s * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      blade.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); blade.setIndex(idx); }
    const inst = (g, n) => { const off = new Float32Array(n * 2), rnd = new Float32Array(n * 4); for (let k = 0; k < n; k++) { off[k * 2] = (Math.random() * 2 - 1) * R; off[k * 2 + 1] = (Math.random() * 2 - 1) * R; for (let c = 0; c < 4; c++) rnd[k * 4 + c] = Math.random(); }
      g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 2)); g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnd, 4)); g.instanceCount = n; geos.push(g); LOD.push([g, n]); return g; };
    const PLACE = `
      attribute vec2 aOff; attribute vec4 aRnd; uniform sampler2D uHF; uniform float uR;
      vec4 hfAt(vec2 wp){ return texture2D(uHF, (((wp + ${L.toFixed(1)}) / ${(2 * L).toFixed(1)}) * ${(N - 1).toFixed(1)} + 0.5) / ${N.toFixed(1)}); }
      vec2 placeAt(){ return uCam.xz + mod(aOff - uCam.xz + uR, 2.0 * uR) - uR; }
      uniform vec4 uWolf; uniform vec3 uWolfK;   // 狼的身體：中心 xz、朝向；半身長、半寬、有沒有狼
      float wolfK(vec2 wp, out vec2 pd){ vec2 r = wp - uWolf.xy; float a = clamp(dot(r, uWolf.zw), -uWolfK.x, uWolfK.x); vec2 o = r - uWolf.zw * a; float d = length(o);
        pd = d > 1e-3 ? o / d : vec2(-uWolf.w, uWolf.z); return uWolfK.z * (1.0 - smoothstep(uWolfK.y * 0.35, uWolfK.y * 1.35, d)); }   // 1 = 被身體壓住，往外側倒（邊緣慢慢變弱）
      uniform sampler2D uST; float freeAt(vec2 wp){ return step(texture2D(uST, (wp + ${L.toFixed(1)}) / ${(2 * L).toFixed(1)}).r, 0.3); }   // 1 = 這裡沒有石頭
      // 風：一團一團不規則的陣風，從上風處滑過來（形狀、強弱每次都不一樣）；風團經過時草被壓低，過後慢慢回彈
      float gustN(vec2 wp, float t){ vec2 wd = normalize(vec2(0.8, -0.6)); vec2 q = wp * 0.05 - wd * t * 0.32; return vn(q) * 0.6 + vn(q * 2.4 + 7.0) * 0.3 + vn(q * 5.0 + 3.0) * 0.1; }
      float windAt(vec2 wp){ float now = gustN(wp, uT), late = gustN(wp, uT - 0.6);   // 回彈：比風團晚一點才鬆開
        return smoothstep(0.42, 0.86, max(now, late * 0.85)); }
      const vec2 WD = vec2(0.8, -0.6);`;
    const ext = { uHF: { value: hfTex }, uR: { value: R }, uRE: { value: R }, uGC: { value: gTex }, uST: { value: stoneTex } };
    grass = new THREE.Mesh(inst(blade, NB), shader(
      `${ATM} ${NOISE} ${PLACE} varying float vY; varying float vX; varying float vVis; varying vec3 vW; varying float vVar; varying vec3 vNr; varying float vWind; uniform sampler2D uGC; varying vec3 vGround; varying float vRootK; varying float vEdge; uniform float uRE;
      vec3 bez(vec3 a, vec3 b, vec3 c, vec3 d, float t){ float u = 1.0 - t; return u*u*u*a + 3.0*u*u*t*b + 3.0*u*t*t*c + t*t*t*d; }
      vec3 bezD(vec3 a, vec3 b, vec3 c, vec3 d, float t){ float u = 1.0 - t; return 3.0*u*u*(b - a) + 6.0*u*t*(c - b) + 3.0*t*t*(d - c); }
      void main(){ vec2 wp = placeAt(); vec4 hf = hfAt(wp); float dist = length(wp - uCam.xz);
        float gh = step(aRnd.w, hf.b) * smoothstep(uR, uR * 0.5, dist) * freeAt(wp);                       // 遠處慢慢變矮（不淡出）
        float edge = smoothstep(uRE * 0.45, uRE * 0.95, length(wp - uCam.xz)); gh *= step(edge * 0.45, aRnd.y);   // 靠近真草範圍的邊緣：草稍微變稀（uRE：外圍草的半徑，手機腳邊那圈密草也用同一個）
        float patchH = 0.75 + 0.5 * vn(wp * 0.09);
        float H = (0.6 + 0.45 * aRnd.x) * patchH * gh, y01 = position.y, xs = position.x;
        float Wd = 0.034 * (0.7 + 0.6 * aRnd.y) * (1.0 - pow(1.0 - (1.08 - y01), 2.0) * 0.0) * (1.0 - pow(y01, 1.6)) * gh;
        float lean = 0.16 + (aRnd.y - 0.5) * 0.3 + (vn(wp * 0.5 + uT * 0.08) - 0.5) * 0.2;   // 平常大致直立，只微微彎
        vec3 p1 = vec3(0.0), p2 = vec3(0.0, 0.4, 0.0), p3 = vec3(0.0, 0.75, 0.12 * sign(lean)), p4 = vec3(0.0, cos(lean), sin(lean));   // 下半直、上半慢慢彎下來
        vec3 cv = bez(p1, p2, p3, p4, y01), cd = bezD(p1, p2, p3, p4, y01);
        float ang = 2.2143 + (aRnd.z - 0.5) * 1.3, ca = cos(ang), sa = sin(ang);   // 葉片大致朝著風的方向（±37°）
        mat3 rotY = mat3(ca, 0.0, -sa, 0.0, 1.0, 0.0, sa, 0.0, ca);
        vec3 local = rotY * vec3((xs - 0.5) * Wd, cv.y * H, cv.z * H);
        // 風：沿著風向往前壓，越上面壓得越多
        float wa = windAt(wp); float soft = 0.7 + 0.6 * aRnd.x;   // 有的草軟、有的硬
        float flutter = sin(uT * (2.2 + 1.6 * aRnd.y) + aRnd.z * 40.0) * (0.04 + 0.06 * wa);   // 每根草各自的抖動
        float w = ((0.05 + 0.72 * wa) * soft + flutter) * y01 * y01; vec3 wdir = vec3(WD.x, 0.0, WD.y);
        local += wdir * w * H; local.y -= 0.35 * w * w * H;
        { vec2 pd; float k = wolfK(wp, pd) * (0.75 + 0.5 * aRnd.x); float a = k * (0.9 + 0.7 * aRnd.y) * y01, hy = local.y;   // 狼的身體把草擠開：從根部往上越彎越多，每根彎法不太一樣
          local.xz += pd * hy * sin(a) + vec2(pd.y, -pd.x) * hy * k * 0.25 * (aRnd.z - 0.5); local.y = hy * cos(a); }
        // 法線：沿著彎弧的方向，再往左右兩側斜一點（看起來像圓弧的草，不是一片薄紙）；遠一點就慢慢朝上
        vec3 nb = rotY * normalize(vec3(0.0, -cd.z, cd.y)); vec3 side = rotY * vec3(1.0, 0.0, 0.0);
        vec3 nr = normalize(nb + side * (xs - 0.5) * 1.2); nr = normalize(mix(nr, vec3(0.0, 1.0, 0.0), smoothstep(2.0, 14.0, dist) * 0.5));
        vec3 p = vec3(wp.x, hf.r - 0.04, wp.y) + local;
        // 側面朝著你時，在畫面上把草葉稍微撐寬，不會變成一條細線
        vec4 mv = viewMatrix * vec4(p, 1.0); vec3 fn = rotY * vec3(0.0, 0.0, 1.0); vec3 vd = normalize(uCam - p);
        float vdn = abs(dot(fn, vd)); mv.x += (1.0 - vdn) * (1.0 - vdn) * (xs - 0.5) * Wd * 0.6;
        vGround = texture2D(uGC, (((wp + ${L.toFixed(1)}) / ${(2 * L).toFixed(1)}) * ${(N - 1).toFixed(1)} + 0.5) / ${N.toFixed(1)}).rgb; vRootK = 0.55 + 0.45 * step(0.5, fract(aRnd.z * 13.7));   // 根部用腳下地面的顏色：有的一模一樣、有的只是接近
        vEdge = edge; vWind = wa; vY = y01; vX = xs; vVis = hf.g; vW = p; vVar = fract(aRnd.x * 7.31 + vn(wp * 0.25) * 0.6); vNr = nr;
        gl_Position = projectionMatrix * mv; if (gh < 0.02) gl_Position = vec4(0.0, 0.0, 2.0, 1.0); }`,
      `${ATM} varying float vY; varying float vX; varying float vVis; varying vec3 vW; varying float vVar; varying vec3 vNr; varying float vWind; varying vec3 vGround; varying float vRootK; varying float vEdge;
      void main(){ vec3 base = vec3(${GRASS_BASE.join(', ')}), top = vec3(${GRASS_TOP.join(', ')});
        top *= mix(vec3(0.95, 0.97, 1.0), vec3(1.06, 1.04, 0.96), vVar);   // 顏色只差一點點
        top = mix(top, vec3(0.62, 0.56, 0.36), step(0.88, fract(vVar * 5.3)) * 0.6);   // 少數草葉的上半段帶點枯黃，和穗的顏色接得上（少一點、淡一點，不要比遠處的草地黃太多）
        vec3 a = mix(base, top, smoothstep(0.0, 0.95, vY)) ;   // 根部不再壓暗
        vec3 n = normalize(vNr); if (!gl_FrontFacing) n = -n; n = normalize(vec3(n.x, abs(n.y) * 0.6 + 0.4, n.z));
        vec3 v = normalize(uCam - vW);
        vec3 amb = mix(vec3(0.26, 0.28, 0.4), vec3(1.0, 0.94, 0.84), 0.5 * n.y + 0.5);                     // 天空光：上面暖白、下面偏藍
        float wrap = clamp((dot(n, uSun) + 0.5) / 1.5, 0.0, 1.0);                                          // 包覆的陽光
        float back = clamp((dot(v, -uSun) + 0.5) / 1.5, 0.0, 1.0); back = back * back * vY;                // 逆光時從草葉裡透出來的光
        vec3 light = amb * 0.8 + uSunCol * vVis * (1.0 - 0.6 * cloudSh(vW)) * (wrap * 0.38 + back * 0.9);
        float sheen = smoothstep(0.3, 1.0, vWind) * vY; light *= 1.0 + 0.32 * sheen; a = mix(a, a * vec3(1.08, 1.06, 0.9), sheen);
        float spk = step(0.993, fract(sin(dot(floor(vW * 55.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453)) * smoothstep(0.7, 1.0, vY) * vVis * (1.0 - cloudSh(vW)) * pow(clamp(dot(-v, uSun), 0.0, 1.0), 2.0) * (0.5 + 0.5 * sin(uT * 4.0 + vW.x * 30.0));
        light += vec3(1.0, 0.97, 0.9) * spk * 6.0;   // 露珠   // 被風壓彎的草反光，一道道亮帶在草原上滾過
        vec3 gc = vGround * (1.0 - 0.22 * cloudSh(vW)); vec3 col = mix(gc, a * light * vec3(1.12, 1.12, 1.22), 1.0 - vRootK * (1.0 - smoothstep(0.0, 0.5, vY)));   // 根部慢慢融進地面的顏色
        { float wa = vWind; vec3 far = gc * (0.9 + wa * 0.4); far = mix(far, far * vec3(1.12, 1.1, 0.88), wa * 0.6);   // 遠處地面在這一點的樣子（地面顏色＋草浪變亮＋雲影，和地面同一套）（地面顏色＋草浪變亮＋雲影，和地面同一套）
          col = mix(col, far * (0.96 + 0.08 * vVar), vEdge * 0.85); }   // 越接近真草範圍的邊緣，草葉越像遠處的地面：邊界慢慢淡掉，不是一條線
        gl_FragColor = vec4(atmos(col, vW), 1.0); }`, { uniforms: ext, opts: { side: THREE.DoubleSide } }));
    grass.frustumCulled = false; scene.add(grass);
    if (coarse) {   // 手機：草的總量少一點，但訪客腳邊（約一步半內）另外補一圈密草，兩步多之後淡出、接上外圍的草，低頭看還是茂密的
      const RN = 2.4, NN = Math.round(NB * (RN / R) * (RN / R)), ng = new THREE.InstancedBufferGeometry(); ng.setAttribute('position', blade.attributes.position); ng.setIndex(blade.index);
      const off = new Float32Array(NN * 2), rnd = new Float32Array(NN * 4); for (let k = 0; k < NN; k++) { off[k * 2] = (Math.random() * 2 - 1) * RN; off[k * 2 + 1] = (Math.random() * 2 - 1) * RN; for (let c = 0; c < 4; c++) rnd[k * 4 + c] = Math.random(); }
      ng.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 2)); ng.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnd, 4)); ng.instanceCount = NN; geos.push(ng);
      const nm = keepM(grass.material.clone()); nm.uniforms = Object.assign({}, grass.material.uniforms, { uR: { value: RN } });   // 其他設定（時間、風、光）跟外圍的草共用
      const near = new THREE.Mesh(ng, nm); near.frustumCulled = false; scene.add(near); }
    // 草裡的圓仔花（千日紅）：細細的莖頂著一顆微微拉長的小圓球，表面是一層層紙質的小苞片（一圈一圈、明暗交錯），花頭下面有兩片小葉
    const fg = new THREE.InstancedBufferGeometry(); { const P = [], C = [], PT = [];
      const tri = (a, b, c, col, part) => { P.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) { C.push(...col); PT.push(part); } };
      const RX = 0.0105, RY = 0.0135, CY = 0.012, SEG = 7, RING = 5;   // 花頭：橢圓球，寬約 2 公分、高約 2.7 公分
      const hp = (j, i) => { const th = j / RING * Math.PI, ph = (i + (j % 2) * 0.5) / SEG * Math.PI * 2, r = Math.sin(th) * (1 + 0.08 * (j % 2)); return [Math.cos(ph) * r * RX, CY - Math.cos(th) * RY, Math.sin(ph) * r * RX]; };
      for (let j = 0; j < RING; j++) for (let i = 0; i < SEG; i++) {   // 每一圈的苞片：上緣亮、下面暗一點，一圈圈交錯，看起來是一片片疊起來的
        const a = hp(j, i), b = hp(j, i + 1), c = hp(j + 1, i), d = hp(j + 1, i + 1), lo = 0.72 + 0.06 * j, hi = 0.95 + 0.04 * ((i + j) % 2);
        tri(a, c, b, [lo, lo, lo], 0); if (j < RING - 1) tri(b, c, d, [hi, hi, hi], 0); }
      for (const sx of [-1, 1]) { const lf = [[0, 0.001, 0], [sx * 0.03, 0.004, 0.006], [sx * 0.026, 0.006, -0.007], [sx * 0.045, 0.01, 0]]; const g = [0.28, 0.45, 0.2];   // 花頭下面的兩片小葉
        tri(lf[0], lf[1], lf[2], g, 1); tri(lf[1], lf[3], lf[2], g, 1); }
      for (const [x0, x1] of [[-0.0015, 0.0015]]) { tri([x0, -1, 0], [x1, -1, 0], [x1, 0, 0], [0.3, 0.46, 0.2], 2); tri([x0, -1, 0], [x1, 0, 0], [x0, 0, 0], [0.3, 0.46, 0.2], 2); }
      fg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); fg.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); fg.setAttribute('part', new THREE.Float32BufferAttribute(PT, 1)); }
    flowers = new THREE.Mesh(inst(fg, NF), shader(
      `${ATM} ${NOISE} ${PLACE} attribute vec3 color; attribute float part; varying vec3 vW; varying float vVis; varying vec3 vC; varying float vPart;
      void main(){ vec2 wp = placeAt(); vec4 hf = hfAt(wp); float dist = length(wp - uCam.xz); float pch = vn(wp * 0.07 + 3.0) * 0.7 + vn(wp * 0.21) * 0.3; float keep = freeAt(wp) * step(aRnd.w, hf.b * 0.9) * smoothstep(uR, uR * 0.6, dist) * step(smoothstep(uR * 0.45, uR * 0.9, dist) * 0.9, fract(aRnd.y * 5.3)) * step(0.52, pch) * step(aRnd.y, smoothstep(0.52, 0.75, pch) * 1.4);   // 一片一片聚在一起
        float H = (0.45 + 0.35 * aRnd.x) * keep; float w = windAt(wp) * 0.7; vec3 head = vec3(wp.x + WD.x * w * H * 0.6, hf.r + H * (1.0 - 0.15 * w * w), wp.y + WD.y * w * H * 0.6);
        { vec2 pd; float k = wolfK(wp, pd); float a = k * (0.8 + 0.5 * aRnd.y), hh = head.y - hf.r; head.xz += pd * hh * sin(a); head.y = hf.r + hh * cos(a); }
        float ang = aRnd.z * 6.2832, ca = cos(ang), sa = sin(ang); vec3 lp = position;
        vec3 p; if (part > 1.5) { float k = -lp.y; vec3 base = vec3(wp.x, hf.r, wp.y); p = mix(head, base, k); p.x += lp.x * keep * ca; p.z += lp.x * keep * sa; }   // 莖：從地面接到花
        else { float tilt = 0.1 + 0.2 * aRnd.y; lp = vec3(lp.x, lp.y * cos(tilt) - lp.z * sin(tilt), lp.y * sin(tilt) + lp.z * cos(tilt)); lp = vec3(ca * lp.x + sa * lp.z, lp.y, -sa * lp.x + ca * lp.z); p = head + lp * keep * (0.85 + 0.4 * aRnd.y); }
        float cz = vn(wp * 0.035 + 20.0); vec3 hc = cz < 0.5 ? vec3(0.62, 0.1, 0.36) : (cz < 0.68 ? vec3(0.95, 0.78, 0.26) : vec3(0.93, 0.91, 0.86)); hc *= 0.9 + 0.2 * aRnd.x;   // 花色：一片一片，多半是紫紅，有的是黃色、白色
        vC = part < 0.5 ? hc * color.r : color;
        vW = p; vVis = hf.g; vPart = part; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); if (keep < 0.01) gl_Position = vec4(0.0, 0.0, 2.0, 1.0); }`,
      `${ATM} varying vec3 vW; varying float vVis; varying vec3 vC; varying float vPart; void main(){ vec3 v = normalize(vW - uCam); float back = pow(max(dot(v, uSun), 0.0), 3.0);
        vec3 light = vec3(0.68, 0.68, 0.74) + uSunCol * vVis * (1.0 - 0.6 * cloudSh(vW)) * (0.45 + (vPart < 0.5 ? 0.45 : 0.3) * back);
        gl_FragColor = vec4(atmos(vC * light, vW), 1.0); }`, { uniforms: ext, opts: { side: THREE.DoubleSide } }));
    flowers.frustumCulled = false; scene.add(flowers);
    extras(blade, inst, PLACE, ext);
  }

  /* ---------- 聲音：風吹過草、小溪、晨鳥（帶一點開闊的回音） ---------- */
  const A = { ac: null };
  function noiseBuf(ac, sec, pink) { const n = ac.sampleRate * sec, b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0); let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (pink) { b0 = 0.997 * b0 + w * 0.029; b1 = 0.985 * b1 + w * 0.032; b2 = 0.95 * b2 + w * 0.048; d[i] = (b0 + b1 + b2 + w * 0.05) * 2.2; } else d[i] = w; } return b; }
  function openIR(ac) { const n = Math.round(ac.sampleRate * 3), b = ac.createBuffer(2, n, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let lp = 0; for (let i = 0; i < n; i++) { const t = i / ac.sampleRate; lp += ((Math.random() * 2 - 1) - lp) * 0.5; d[i] = lp * Math.exp(-t * 1.8) * Math.min(1, t / 0.08); } } return b; }
  function panner(ac, ref, roll) { const p = ac.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = roll; return p; }
  const setPos = (p, x, y, z) => { if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z); };
  function audioStart(ac, out) {
    if (!ac) return; A.ac = ac; const t0 = ac.currentTime;
    A.out = ac.createGain(); A.out.gain.value = 0; A.out.connect(out || ac.destination); A.out.gain.setTargetAtTime(1, t0, 1.5);
    A.verb = ac.createConvolver(); A.verb.buffer = openIR(ac); const vg = ac.createGain(); vg.gain.value = 0.5; A.verb.connect(vg).connect(A.out);
    const pink = noiseBuf(ac, 5, true), white = noiseBuf(ac, 3, false); A.srcs = [];
    // 背景音樂：房主選的輕柔曲子（grassland/music.m4a，約 75 秒），小小聲地循環。用串流播放，不必整首解開放進記憶體（手機省記憶體）
    try { const el = new Audio(new URL('grassland/music.m4a?v=1', SRC).href); el.loop = true; el.preload = 'auto'; el.playsInline = true;
      const mg = ac.createGain(); mg.gain.value = 0.14; ac.createMediaElementSource(el).connect(mg); mg.connect(A.out); A.music = el; A.mW = { last: -1, stuck: 0, tries: 0, at: 0 };
      el.addEventListener('ended', () => { if (A.music !== el) return; try { el.currentTime = 0; } catch (e) {} el.play().catch(() => {}); });   // 循環時跳不回開頭（有的瀏覽器、伺服器會拒絕）：自己從頭再播
      // 回音：送進草原的空間殘響，再加上左右兩道慢慢變小、變悶的回聲（像碰到遠處山壁再傳回來）
      const vs = ac.createGain(); vs.gain.value = 0.9; mg.connect(vs).connect(A.verb);
      [[0.42, -0.6], [0.63, 0.6]].forEach(([dt, pan]) => { const d = ac.createDelay(2), fb = ac.createGain(), lp = ac.createBiquadFilter(), wet = ac.createGain(), pn = ac.createStereoPanner ? ac.createStereoPanner() : null;
        d.delayTime.value = dt; fb.gain.value = 0.38; lp.type = 'lowpass'; lp.frequency.value = 2200; wet.gain.value = 0.32; if (pn) pn.pan.value = pan;
        mg.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(wet); (pn ? wet.connect(pn) : wet).connect(A.out); });
      const go = () => { if (A.music === el && el.paused) el.play().catch(() => {}); }; go();
      window.addEventListener('pointerdown', go, { once: true }); window.addEventListener('keydown', go, { once: true }); } catch (e) {}   // 有的瀏覽器要等點一下畫面才肯播
    const loop = (buf, rate) => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate || 1; s.start(t0, Math.random() * 2); A.srcs.push(s); return s; };
    const w1 = loop(pink, 0.7), wb = ac.createBiquadFilter(); wb.type = 'bandpass'; wb.frequency.value = 520; wb.Q.value = 0.5; A.wind = ac.createGain(); A.wind.gain.value = 0.05; w1.connect(wb).connect(A.wind).connect(A.out);
    const w2 = loop(white, 1), rb = ac.createBiquadFilter(); rb.type = 'bandpass'; rb.frequency.value = 3800; rb.Q.value = 0.6; A.rustle = ac.createGain(); A.rustle.gain.value = 0.012; w2.connect(rb).connect(A.rustle).connect(A.out);
    /* 小溪的水聲拿掉了（房主覺得不好聽） */ 
    A.pBird = panner(ac, 6, 1); const bl = ac.createBiquadFilter(); bl.type = 'lowpass'; bl.frequency.value = 6000; A.pBird.connect(bl); bl.connect(A.out); bl.connect(A.verb);
    A.next = t0 + 2.5;
    if (!A.howlBuf || A.howlAc !== ac) { A.howlBuf = null; A.howlAc = ac;   // 狼嚎：房主給的錄音（grassland/howl.m4a，約 5 秒）
      fetch(new URL('grassland/howl.m4a?v=1', SRC).href).then((r) => r.arrayBuffer()).then((b) => new Promise((ok, no) => ac.decodeAudioData(b, ok, no))).then((buf) => { if (A.howlAc === ac) A.howlBuf = buf; }).catch(() => {}); }
    // 狼嚎的回聲：碰到盆地四周的山壁再傳回來，左右各一道、越傳越悶、越小；狼越遠，送進來的越多
    A.howlEcho = ac.createGain(); A.howlEcho.connect(A.verb);
    [[0.48, -0.7, 0.42], [0.83, 0.7, 0.36], [1.31, -0.2, 0.3]].forEach(([dt, pan, fbv]) => { const d = ac.createDelay(3), fb = ac.createGain(), lp = ac.createBiquadFilter(), wet = ac.createGain(), pn = ac.createStereoPanner ? ac.createStereoPanner() : null;
      d.delayTime.value = dt; fb.gain.value = fbv; lp.type = 'lowpass'; lp.frequency.value = 1700; wet.gain.value = 0.55; if (pn) pn.pan.value = pan;
      A.howlEcho.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(wet); (pn ? wet.connect(pn) : wet).connect(A.out); });
  }
  // 狼嚎：聲音從狼的位置傳過來。越遠越小聲、高音越少（空氣吸掉），也晚一點點才聽到（聲音每秒走 343 公尺）；遠的時候回聲比例變大
  function howlSound(lag, at, boost) { if (!A.ac || !A.howlBuf || !W) return; const ac = A.ac, x = at ? at.x : W.x, y = at ? at.y : hAt(W.x, W.z) + 0.75 * WS, z = at ? at.z : W.z, bo = boost || 1;   // at：從別的地方傳來（化成光之後，遠方的那一聲）
    const d = Math.hypot(x - S.x, y - S.y, z - S.z), far = sstep(12, 90, d), REF = 10, att = REF / (REF + Math.max(0, d - REF)), t = ac.currentTime + lag + d / 343;
    const src = ac.createBufferSource(); src.buffer = A.howlBuf; src.playbackRate.value = 0.97 + Math.random() * 0.06;   // 每次音高差一點點
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 14000 * Math.pow(0.16, far); lp.Q.value = 0.5;
    const dry = ac.createGain(); dry.gain.value = 0.75 * bo; const p = panner(ac, REF, 1); setPos(p, x, y, z);
    src.connect(lp); lp.connect(dry).connect(p).connect(A.out);
    const es = ac.createGain(); es.gain.value = 0.75 * bo * att * (0.12 + 1.1 * far); lp.connect(es).connect(A.howlEcho);   // 回聲不跟著位置：從四面八方回來
    src.start(t); }
  function chirps(t) {   // 一隻晨鳥：兩到五聲短短的鳴叫，有時是一串顫音
    const ac = A.ac, ang = Math.random() * Math.PI * 2, r = 25 + Math.random() * 60; setPos(A.pBird, S.x + Math.cos(ang) * r, S.y + 4 + Math.random() * 10, S.z + Math.sin(ang) * r);
    const trill = Math.random() < 0.3, k = trill ? 8 + Math.floor(Math.random() * 6) : 2 + Math.floor(Math.random() * 4), f0 = 2400 + Math.random() * 1500;
    for (let i = 0; i < k; i++) { const s = t + i * (trill ? 0.07 : 0.16 + Math.random() * 0.08), o = ac.createOscillator(), g = ac.createGain(), f = f0 * (trill ? 1 + 0.04 * Math.sin(i) : 0.9 + Math.random() * 0.25);
      o.frequency.setValueAtTime(f, s); o.frequency.exponentialRampToValueAtTime(f * (trill ? 1.15 : 1.35), s + 0.04); o.frequency.exponentialRampToValueAtTime(f * 0.85, s + (trill ? 0.06 : 0.11));
      g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(trill ? 0.06 : 0.1, s + 0.012); g.gain.exponentialRampToValueAtTime(0.0003, s + (trill ? 0.065 : 0.13));
      o.connect(g).connect(A.pBird); o.start(s); o.stop(s + 0.15); }
  }
  function audioTick(cam) {
    if (!A.ac) return; const ac = A.ac, now = ac.currentTime, Ls = ac.listener, f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), u = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    if (Ls.positionX) { Ls.positionX.value = cam.position.x; Ls.positionY.value = cam.position.y; Ls.positionZ.value = cam.position.z; Ls.forwardX.value = f.x; Ls.forwardY.value = f.y; Ls.forwardZ.value = f.z; Ls.upX.value = u.x; Ls.upY.value = u.y; Ls.upZ.value = u.z; }
    else { Ls.setPosition(cam.position.x, cam.position.y, cam.position.z); Ls.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
    const high = sstep(4, 30, S.y - 1.6), gust = 0.6 + 0.4 * Math.sin(now * 0.31) * Math.sin(now * 0.17 + 1);
    A.wind.gain.setTargetAtTime((0.035 + 0.07 * high) * gust, now, 0.5); A.rustle.gain.setTargetAtTime(0.012 * gust * (1 - 0.6 * high), now, 0.5);
    if (A.next < now + 0.2) { chirps(A.next); A.next += 3 + Math.random() * 7; }
    // 音樂的看門狗（和主房間的音樂同一套）：每 1.5 秒看一次。被暫停（手機鎖螢幕、來電、別的 App 出聲）就再播；播完停住就從頭播；
    // 卡住很久沒前進（網路斷斷續續）才重新載入、接回原本的位置，而且一次比一次等久，最多三次
    const el = A.music, w = A.mW, pn = performance.now() / 1000;
    if (el && w && pn > w.at) { w.at = pn + 1.5;
      if (ac.state !== 'running') ac.resume().catch(() => {});   // 被暫停、或 Safari 的「被打斷」（換輸出裝置、睡眠喚醒）
      if (el.ended) { try { el.currentTime = 0; } catch (e) {} el.play().catch(() => {}); w.stuck = 0; }
      else if (el.paused) { el.play().catch(() => {}); w.stuck = 0; }
      else if (Math.abs(el.currentTime - w.last) < 0.01) { if (++w.stuck >= 8 * (1 + w.tries) && w.tries < 3) { w.tries++; w.stuck = 0; const t = el.currentTime, src = el.currentSrc;
          if (src) { el.src = src; el.addEventListener('loadedmetadata', () => { try { el.currentTime = t; } catch (e) {} }, { once: true }); el.play().catch(() => {}); } } }
      else { w.stuck = 0; w.tries = 0; }
      w.last = el.currentTime; }
  }
  // 離開時：聲音淡出，音樂跟著淡出後停掉
  function audioStop() { if (!A.ac) return; if (A.music) { const el = A.music; A.music = null; setTimeout(() => { el.pause(); el.removeAttribute('src'); el.load(); }, 1600); } const o = A.out, ac = A.ac; o.gain.setTargetAtTime(0, ac.currentTime, 0.3); const ss = A.srcs; setTimeout(() => { ss.forEach((s) => { try { s.stop(); } catch (e) {} }); try { o.disconnect(); } catch (e) {} }, 1600); A.ac = null; }

  /* ---------- 每一格 ---------- */
  // 能不能從 (x0,z0) 走到 (x1,z1)：在稜線外緣以內，而且不會太陡（岩壁爬不上去、也走不下去）
  function canStep(x0, z0, x1, z1) {
    if (qOf(x1, z1) > Q_WALK) return false;
    if (TREE && Math.hypot(x1 - TREE.x, z1 - TREE.z) < 0.75) return false;   // 孤樹的樹幹
    const d = Math.hypot(x1 - x0, z1 - z0); if (d < 1e-5) return true;
    const ux = (x1 - x0) / d, uz = (z1 - z0) / d, s1 = wallS(x1 + ux * 0.3, z1 + uz * 0.3);   // 和狼同一套規則：只有岩壁那一段的陡處（坡度 0.85 以上）不能走；已經在陡處時，往緩的地方可以走
    return s1 < MAXSLOPE || s1 < wallS(x0, z0) - 0.01;
  }
  function tick(dt, inp) {
    if (!S.on) return null;
    S.t += dt; U.uT.value = S.t; fauna(dt); wolfTick(dt, inp);
    const px = S.x, pz = S.z;
    // 畫面跟不上時，草、花、穗的數量自動減少（最少到三成）；順了再慢慢加回來
    if (dt > 0 && dt < 0.25) QL.ft += (dt * 1000 - QL.ft) * 0.06; QL.t += dt;
    if (QL.t > 1.2) { QL.t = 0; const q0 = QL.q; const T = window.__FRAME_MS || 16.7; if (QL.ft > T * 1.38) QL.q = Math.max(0.3, QL.q * 0.8); else if (QL.ft < T * 1.08) QL.q = Math.min(1, QL.q * 1.08);   // 手機每秒畫 30 次：以 33 ms 為準，不會誤以為太慢而一直減草
      if (QL.q !== q0) LOD.forEach(([g, n]) => { g.instanceCount = Math.round(n * QL.q); }); }
    const sp = (inp.run ? 4.2 : 1.9) * (inp.crouch > 0.5 ? 0.5 : 1) * dt;
    const fx = -Math.sin(inp.yaw), fz = -Math.cos(inp.yaw), rx = Math.cos(inp.yaw), rz = -Math.sin(inp.yaw);
    const dx = (fx * inp.mz + rx * inp.mx) * sp, dz = (fz * inp.mz + rz * inp.mx) * sp;
    if (dx || dz) { if (canStep(S.x, S.z, S.x + dx, S.z + dz)) { S.x += dx; S.z += dz; } else if (canStep(S.x, S.z, S.x + dx, S.z)) S.x += dx; else if (canStep(S.x, S.z, S.x, S.z + dz)) S.z += dz; }   // 擋住時沿著邊滑過去
    { const moved = Math.hypot(S.x - px, S.z - pz); if (RIP[0].v && lakeDm(S.x, S.z) < -0.1) {   // 在湖裡走：每走一小步，腳邊就起一圈漣漪
        RIP.walk += moved; if (RIP.walk > (inp.run ? 1.1 : 0.7)) { RIP.walk = 0; const r = RIP[RIP.i % 16].v; if (S.t - r.z > 5.5) { RIP.i++; r.set(S.x + (Math.random() - 0.5) * 0.3, S.z + (Math.random() - 0.5) * 0.3, S.t, inp.run ? 1.3 : 1); } } } }   // 最舊的那圈還沒淡完就先不起新的（不會突然消失）
    const ground = hAt(S.x, S.z), eye = ground + (inp.crouch > 0.5 ? 1.0 : 1.8);   // 站著 1.8 公尺、蹲下 1.0 公尺
    S.y = S.y ? S.y + (eye - S.y) * (1 - Math.pow(0.001, dt)) : eye;
    return { x: S.x, y: S.y, z: S.z, leave: false };
  }
  function render(renderer, camera, pose, inp) {
    if (!QL.gpu) { QL.gpu = true; try { const gl = renderer.getContext(), di = gl.getExtension('WEBGL_debug_renderer_info'), name = di ? gl.getParameter(di.UNMASKED_RENDERER_WEBGL) : '';   // 內建顯示卡、手機：一開始就用比較少的草
        if (coarse || /Intel|Mali|Adreno|PowerVR|SwiftShader/i.test(name)) { QL.q = 0.5; LOD.forEach(([g, n]) => { g.instanceCount = Math.round(n * QL.q); }); } } catch (e) {} }
    camera.position.set(pose.x, pose.y, pose.z); camera.rotation.set(inp.pitch, inp.yaw, 0);
    const near = camera.near, far = camera.far; camera.near = 0.08; camera.far = 9000; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    U.uCam.value.copy(camera.position); skyMesh.position.copy(camera.position); if (F && F.fluffMat) F.fluffMat.uniforms.uPR.value = renderer.domElement.height * camera.projectionMatrix.elements[5] * 0.5; if (F && F.farPlume) F.farPlume.uniforms.uPR.value = renderer.domElement.height * camera.projectionMatrix.elements[5] * 0.5;
    audioTick(camera);
    if (W && !W.gone && W.light == null) { WFR.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); WFR.f.setFromProjectionMatrix(WFR.m); WFR.s.center.set(W.x, W.holder.position.y + 1.2, W.z); W.holder.visible = WFR.f.intersectsSphere(WFR.s); }   // 不在畫面裡就不畫狼
    if (W && W.motes) { W.motes.material.uniforms.uPR.value = renderer.domElement.height * camera.projectionMatrix.elements[5] * 0.5; W.halo.quaternion.copy(camera.quaternion); }   // 光暈永遠面向你
    const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
    renderer.render(scene, camera);
    renderer.toneMapping = tm; camera.near = near; camera.far = far; camera.updateProjectionMatrix();
  }
  function enter(o) {
    init(o.THREE); S.on = true; S.x = START.x; S.z = START.z; S.y = 0; S.t = 0; wolfReset();   // 每次進來，狼的位置和狀態重新隨機
    audioStart(o.ac, o.out);
  }
  function exit() { S.on = false; audioStop(); }
  function dispose() {
    if (!scene) return;
    geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); texs.forEach((t) => t.dispose());
    geos = []; mats = []; texs = []; scene = null; HG = null; skyMesh = grass = flowers = null; F = null; TREE = null; W = null;
  }
  window.GrasslandSpace = { init, enter, exit, tick, render, dispose, startYaw: START.yaw, state: S, get wolf() { return W; }, steepAt: (x, z) => steepAt(x, z), wallS: (x, z) => wallS(x, z),   // 檢查用：地面坡度、擋路的岩壁坡度
    note: '清晨的盆地草原，可以走上稜線，看看外面的世界', exitHint: ['點「離開作品」回到房間', '按 Esc 回到房間'], get on() { return S.on; } };
})();
