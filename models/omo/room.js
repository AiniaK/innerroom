/* OMO：像獎杯一樣的小雕像。照參考圖，OMO 的身體是六塊圓潤的「鵝卵石」（頭、胸、兩隻手臂、大腿、小腿），塊與塊之間留著細縫，
   半透明的淡紫藍色，邊緣亮、正面透；胸腔裡亮著一團暖光，腰間一圈暖橘色的光點慢慢繞著轉、各自上下浮動。
   OMO 懸浮在黑色烤漆的雙層圓台上方，圓台上緣一圈金邊、頂面一片霧面淡紫玻璃，正面一塊刻著「OMO」的黃銅小牌。
   全部在這裡用程式做出來（three.js r158，全域 THREE）。單位：OMO 的身高約 1（main.js 依 WK.omo.H 縮放）。
   用法：OmoTrophy.load() → Promise<{ root, meshes, height, width, tick(dt), setEnvMap(tex) }>；root 原點在整座雕像高度的正中央。 */
(function () {
  'use strict';
  const Y0 = 0.3775, BASE_UP = 0.05;   // Y0：整座（底座底 -0.21 到頭頂 0.965）高度的一半，把原點移到正中央；BASE_UP：底座往上移，OMO 只懸浮一點點

  /* ---------- 身體：磨砂的半透明玻璃。中間深一點的藍紫、往邊緣變淡紫、最邊緣帶點粉；輪廓一道細細的亮邊（玻璃的厚度），
     亮邊內側一圈很淡的倒角光；表面有很細的磨砂顆粒；靠近胸口的光，表面和邊緣都被染成暖橘色 ---------- */
  const BODY_VS = `
    varying vec3 vN; varying vec3 vP; varying vec3 vW; varying vec3 vO;
    void main(){ vO = position; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vP = mv.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * mv; }`;
  const BODY_FS = `
    uniform vec3 uCore; uniform float uCoreR; uniform float uGlow; varying vec3 vN; varying vec3 vP; varying vec3 vW; varying vec3 vO;
    float hs(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
    float vn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(hs(i), hs(i + vec3(1, 0, 0)), f.x), mix(hs(i + vec3(0, 1, 0)), hs(i + vec3(1, 1, 0)), f.x), f.y),
                 mix(mix(hs(i + vec3(0, 0, 1)), hs(i + vec3(1, 0, 1)), f.x), mix(hs(i + vec3(0, 1, 1)), hs(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
    void main(){ vec3 n = normalize(vN), v = normalize(-vP); float ndv = abs(dot(n, v)), f = 1.0 - ndv;
      float grain = vn3(vO * 160.0) * 0.55 + vn3(vO * 420.0) * 0.45, cloud = vn3(vO * 22.0 + 3.0);   // 磨砂的細顆粒、玻璃裡淡淡的雲霧
      vec3 deep = vec3(0.46, 0.5, 0.88), lilac = vec3(0.78, 0.76, 0.98), edgeC = vec3(1.0, 0.9, 1.0);
      vec3 c = mix(deep, lilac, smoothstep(0.05, 0.9, f) * 0.85 + 0.15 * cloud);
      vec3 L = normalize((viewMatrix * vec4(-0.45, 0.85, 0.55, 0.0)).xyz); float wrap = clamp(dot(n, L) * 0.5 + 0.5, 0.0, 1.0);
      c *= (0.62 + 0.62 * wrap) * (0.86 + 0.2 * grain);   // 左上亮、右下暗，有立體感
      c += vec3(0.62, 0.62, 1.0) * pow(ndv, 3.0) * 0.18 * (0.6 + 0.4 * wrap);   // 裡面透出來的光：正對你的地方像有光從玻璃裡面透出來
      c += vec3(0.95, 0.95, 1.0) * pow(max(dot(reflect(-v, n), L), 0.0), 8.0) * 0.36;   // 左上方大而柔的反光（磨砂，不是一個小亮點）
      float rim = smoothstep(0.74, 0.96, f), bevel = smoothstep(0.48, 0.62, f) * (1.0 - smoothstep(0.64, 0.78, f));   // 輪廓的細亮邊、內側的倒角光
      c += edgeC * rim * 1.05 + lilac * bevel * 0.22;
      float d = distance(vW, uCore) / uCoreR, warm = exp(-d * d * 1.4) * uGlow;   // 胸口的光：越近越暖，邊緣也染上橘色
      c += vec3(1.0, 0.5, 0.18) * warm * 0.85 + vec3(1.0, 0.8, 0.5) * exp(-d * d * 7.0) * uGlow * 0.25 + vec3(1.0, 0.66, 0.4) * rim * exp(-d * d * 0.5) * uGlow * 0.7;
      float a = clamp(0.66 + 0.3 * smoothstep(0.25, 0.95, f) + 0.12 * warm + 0.05 * (grain - 0.5), 0.0, 0.97);
      gl_FragColor = vec4(c, a); }`;

  /* ---------- 永遠面向你的柔光（胸口的光、身體四周淡淡的光暈） ---------- */
  const GLOW_VS = `
    uniform float uSize; varying vec2 vUv;
    void main(){ vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); float s = length(modelViewMatrix[0].xyz);
      mv.xy += position.xy * uSize * s; vUv = position.xy; gl_Position = projectionMatrix * mv; }`;
  const GLOW_FS = `
    uniform vec3 uCol; uniform float uI; uniform float uK; varying vec2 vUv;
    void main(){ float r = length(vUv); float a = exp(-r * r * uK) * (1.0 - smoothstep(0.75, 1.0, r)) * uI; gl_FragColor = vec4(uCol, a); }`;
  const glow = (size, col, k, i) => {
    const g = new THREE.PlaneGeometry(2, 2), m = new THREE.ShaderMaterial({ uniforms: { uSize: { value: size }, uCol: { value: new THREE.Color(...col) }, uI: { value: i }, uK: { value: k } },
      vertexShader: GLOW_VS, fragmentShader: GLOW_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.raycast = () => {}; return o; };

  /* ---------- 一塊扁扁的光石（照參考圖量出來的外形）：沿著長軸 s（-1 下端到 1 上端），寬度 w(s) = (1 - s²)^e × (1 + a·tanh(1.6 s))：
     e 是兩端的圓或尖（0.5 圓、越大越收尖，上下分開設定 eT／eB），a 讓最寬處偏上（正）或偏下；side 讓右半邊比左半邊飽滿（正）；
     bend 讓整塊微微彎；橫切面是圓角的扁方形（sq 越大正面越平）；寬度量出最大值後正規化，rx 就是實際的半寬 ---------- */
  function pebble(o, seed) {
    const W = (s) => Math.pow(Math.max(1 - s * s, 0), s > 0 ? o.eT : o.eB) * (1 + o.a * Math.tanh(1.6 * s));
    let mx = 0; for (let k = 0; k <= 400; k++) mx = Math.max(mx, W(-1 + k / 200));
    const g = new THREE.SphereGeometry(1, 80, 64), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), rr = Math.hypot(x, z);
      if (rr < 1e-6) { p.setXYZ(i, o.bend * o.rx * y * y, y * o.ry, 0); continue; }
      const ux = x / rr, uz = z / rr, se = Math.pow(Math.pow(Math.abs(ux), o.sq) + Math.pow(Math.abs(uz), o.sq), -1 / o.sq), w = W(y) / mx;   // 圓角扁方形的橫切面、這一層的寬度
      const bump = 1 + 0.02 * Math.sin(3.1 * x + 2.3 * y + seed) * Math.sin(2.7 * z - 1.9 * y + seed * 1.7);
      p.setXYZ(i, (ux * se * w * o.rx * (1 + o.side * Math.sign(ux) * Math.abs(ux)) + o.bend * o.rx * y * y) * bump, y * o.ry, uz * se * w * o.rz * bump); }
    g.computeVertexNormals(); return g; }

  // 身體的六塊（OMO 身高約 1；x 往右、y 往上、z 朝你），位置、長寬、傾斜都照參考圖量：rx 半寬、ry 半長、rz 半厚；rz 傾斜（z 軸，負 = 上端偏右）、ry 側轉（y 軸）
  const PARTS = [
    { p: [0.0, 0.867, 0.0], rx: 0.077, ry: 0.099, rz: 0.054, eT: 0.5, eB: 0.52, a: 0.1, side: 0.0, bend: 0.0, sq: 2.3, tz: -0.18, ty: 0.15 },        // 頭：斜放的蛋
    { p: [0.016, 0.631, 0.0], rx: 0.084, ry: 0.124, rz: 0.06, eT: 0.3, eB: 0.4, a: 0.28, side: 0.07, bend: -0.05, sq: 2.6, tz: -0.13, ty: 0.2 },  // 胸：頂部寬而飽滿、近乎平頂，往下收，下緣是飽滿圓潤的弧，右半邊飽滿一點
    { p: [-0.13, 0.534, 0.012], rx: 0.034, ry: 0.148, rz: 0.025, eT: 0.56, eB: 0.6, a: 0.16, side: -0.34, bend: -0.12, sq: 2.4, tz: -0.34, ty: 0.3 },  // 左手臂：外側（遠離身體）飽滿外凸的大弧，內側（靠身體）接近直線、只帶一點點外凸；最寬在上段，兩端窄而圓
    { p: [0.154, 0.536, -0.008], rx: 0.038, ry: 0.126, rz: 0.027, eT: 0.56, eB: 0.58, a: 0.14, side: 0.34, bend: 0.12, sq: 2.4, tz: 0.27, ty: -0.2 },  // 右手臂：和左手對稱（外側飽滿、內側接近直線），比左手短、寬一點
    { p: [-0.009, 0.354, 0.01], rx: 0.084, ry: 0.158, rz: 0.058, eT: 0.5, eB: 0.5, a: 0.1, side: 0.1, bend: 0.14, sq: 2.5, tz: -0.4, ty: 0.25 },  // 大腿：像一粒米，細長的橢圓，兩端都圓，一邊稍平、一端稍窄
    { p: [0.004, 0.125, -0.016], rx: 0.053, ry: 0.148, rz: 0.04, eT: 0.5, eB: 0.52, a: 0.12, side: 0.12, bend: 0.16, sq: 2.4, tz: -0.4, ty: 0.1 },   // 小腿：也像一粒米，比大腿細長，右緣外凸、左緣較直
  ];
  const CORE = [0.038, 0.65, 0.03];   // 胸口的光
  const IDLE = { ph: [0, 1.3, 2.1, 3.4, 4.2, 5.1], amp: [1.1, 0.7, 1.2, 1.2, 0.8, 1.3] };   // 待機時每一塊的錯開時間與浮動幅度（頭、胸、左手、右手、大腿、小腿）
  const RING = { c: [0.005, 0.5, 0.0], r: 0.35, tilt: 0.2, n: 40 };   // 腰間的光點環：中心、半徑、往前傾（前低後高）、光點數

  // 圓圓軟軟的光點（畫布上畫一次）
  function dotTex() { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
  // 黃銅小牌上的字
  // 名牌上的字（後台「創作」可以改）：英文字母之間空一格、太長就縮小字；畫在同一張畫布上，改字時重畫
  function drawPlaque(c, text) { const g = c.getContext('2d'); g.clearRect(0, 0, 512, 160);
    const gr = g.createLinearGradient(0, 0, 512, 160); gr.addColorStop(0, '#b8924a'); gr.addColorStop(0.45, '#e2c27f'); gr.addColorStop(0.55, '#d4b06a'); gr.addColorStop(1, '#9c7838');
    g.fillStyle = gr; g.fillRect(0, 0, 512, 160); g.strokeStyle = 'rgba(70,48,15,0.55)'; g.lineWidth = 6; g.strokeRect(14, 14, 484, 132);
    const tx = /^[\x20-\x7e]+$/.test(text) ? text.toUpperCase().split('').join(' ') : text, FONT = (px) => `600 ${px}px "Cormorant Garamond", "Noto Serif TC", "Songti TC", "Times New Roman", serif`;
    let px = 92; g.font = FONT(px); while (px > 30 && g.measureText(tx).width > 440) { px -= 2; g.font = FONT(px); }
    g.fillStyle = 'rgba(60,40,12,0.85)'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.save(); g.translate(256, 84); g.scale(1, 0.92); g.fillText(tx, 0, 0); g.restore(); }
  function plaqueTex(text) { const c = document.createElement('canvas'); c.width = 512; c.height = 160; drawPlaque(c, text);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }

  function load() {
    const root = new THREE.Group(), meshes = [], fig = new THREE.Group(), lit = [];
    root.add(fig); fig.position.y = -Y0;

    let plateMat = null;
    /* 底座：黑色烤漆的雙層圓台、上緣金邊、頂面霧面淡紫玻璃、正面黃銅小牌 */
    const lacq = new THREE.MeshStandardMaterial({ color: 0x15141b, roughness: 0.28, metalness: 0.15 }), gold = new THREE.MeshStandardMaterial({ color: 0xcfa65c, roughness: 0.32, metalness: 0.95 });
    lit.push(lacq, gold);
    const base = new THREE.Group(); base.position.y = BASE_UP; fig.add(base);
    const put = (geo, m, y) => { const o = new THREE.Mesh(geo, m); o.position.y = y; o.castShadow = true; o.receiveShadow = true; base.add(o); meshes.push(o); return o; };
    put(new THREE.CylinderGeometry(0.2, 0.205, 0.05, 72), lacq, -0.235);
    put(new THREE.CylinderGeometry(0.156, 0.16, 0.085, 72), lacq, -0.1675);
    put(new THREE.TorusGeometry(0.157, 0.0045, 10, 96).rotateX(Math.PI / 2), gold, -0.126);
    put(new THREE.TorusGeometry(0.201, 0.004, 10, 96).rotateX(Math.PI / 2), gold, -0.211);
    { const gm = new THREE.MeshStandardMaterial({ color: 0xb9b4ee, roughness: 0.55, metalness: 0.0, emissive: 0x6c63c9, emissiveIntensity: 0.35, transparent: true, opacity: 0.85 }); lit.push(gm);
      put(new THREE.CylinderGeometry(0.15, 0.15, 0.012, 72), gm, -0.119); }   // 頂面的霧面玻璃（被 OMO 的光微微照亮）
    { const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.1605, 0.1605, 0.042, 48, 1, true, -0.42, 0.84), new THREE.MeshStandardMaterial({ map: plaqueTex('OMO'), roughness: 0.35, metalness: 0.7, side: THREE.FrontSide }));
      pl.position.y = -0.17; base.add(pl); meshes.push(pl); lit.push(pl.material); plateMat = pl.material; }   // 弧形貼在圓台正面（圓柱的 0 度就是正前方）
    // 底部像貼紙一樣貼著 QR code（後台「創作」上傳；沒有上傳就不貼）：拿起作品往上翻就看得到。白色圓角貼紙、留一圈白邊；從底下看是正的（不左右相反，手機才掃得到）
    const qr = new THREE.Group(); qr.position.set(0, -0.2605, 0); qr.rotation.x = Math.PI / 2; qr.visible = false; base.add(qr);   // 圓台底面（朝下）
    const qrMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });   // 不受房間明暗影響，黑白分明、掃得到
    { const S = 0.12, R = 0.018, sh = new THREE.Shape(); sh.moveTo(-S + R, -S); sh.lineTo(S - R, -S); sh.quadraticCurveTo(S, -S, S, -S + R); sh.lineTo(S, S - R); sh.quadraticCurveTo(S, S, S - R, S);
      sh.lineTo(-S + R, S); sh.quadraticCurveTo(-S, S, -S, S - R); sh.lineTo(-S, -S + R); sh.quadraticCurveTo(-S, -S, -S + R, -S);
      const paper = new THREE.Mesh(new THREE.ShapeGeometry(sh, 6), new THREE.MeshBasicMaterial({ color: 0xf7f5f0, toneMapped: false })); paper.position.z = 0.0006; qr.add(paper); meshes.push(paper);   // 貼紙
      const code = new THREE.Mesh(new THREE.PlaneGeometry(0.205, 0.205), qrMat); code.position.z = 0.0012; qr.add(code); meshes.push(code); }
    let qrPath = null, plateText = 'OMO';
    const setPlate = (text) => { text = (text || '').trim() || 'OMO'; if (text === plateText) return; plateText = text; drawPlaque(plateMat.map.image, text); plateMat.map.needsUpdate = true; };   // 名牌上的字：空白時是「OMO」
    const setQR = (path) => { if (path === qrPath) return; qrPath = path || null;
      if (!qrPath) { qr.visible = false; if (qrMat.map) { qrMat.map.dispose(); qrMat.map = null; qrMat.needsUpdate = true; } return; }
      new THREE.TextureLoader().load(qrPath, (tx) => { if (qrPath !== path) { tx.dispose(); return; }
        tx.colorSpace = THREE.SRGBColorSpace; tx.magFilter = THREE.NearestFilter; tx.minFilter = THREE.LinearFilter; tx.generateMipmaps = false;   // 方塊邊緣保持銳利
        if (qrMat.map) qrMat.map.dispose(); qrMat.map = tx; qrMat.needsUpdate = true; qr.visible = true; }, undefined, () => { if (qrPath === path) qr.visible = false; }); };

    /* 身體 */
    const bodyMat = new THREE.ShaderMaterial({ uniforms: { uCore: { value: new THREE.Vector3() }, uCoreR: { value: 0.1 }, uGlow: { value: 1 } }, vertexShader: BODY_VS, fragmentShader: BODY_FS,
      transparent: true, depthWrite: false });
    const body = new THREE.Group(); fig.add(body);
    const segs = PARTS.map((P, k) => { const m = new THREE.Mesh(pebble(P, k * 1.7), bodyMat); m.position.set(...P.p); m.rotation.set(0, P.ty, P.tz, 'YXZ'); m.renderOrder = 2; body.add(m); meshes.push(m); return m; });

    /* 胸口的光、身體四周的光暈 */
    const core = new THREE.Group(); core.position.set(...CORE); body.add(core);   // 跟著胸那一塊一起浮動（見 tick）
    const coreHot = glow(0.032, [1.0, 0.95, 0.84], 3.0, 0.85), coreWarm = glow(0.11, [1.0, 0.52, 0.16], 3.2, 0.42);
    coreHot.renderOrder = 4; coreWarm.renderOrder = 3; core.add(coreWarm, coreHot); meshes.push(coreWarm, coreHot);
    const aura = glow(0.66, [0.6, 0.56, 1.0], 2.2, 0.22); aura.position.set(0.03, 0.5, -0.05); aura.renderOrder = 1; body.add(aura); meshes.push(aura);

    /* 腰間的光點環 */
    const ring = new THREE.Group(); ring.position.set(...RING.c); ring.rotation.x = RING.tilt; body.add(ring);
    const N = RING.n, pos = new Float32Array(N * 3), seed = []; for (let i = 0; i < N; i++) seed.push([Math.random() * 6.283, 0.6 + Math.random() * 0.8, (Math.random() - 0.5) * 0.02]);
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const tex = dotTex();
    // 光點繞到身體後面時，隔著磨砂玻璃看：清楚的點淡掉，換成一團大大、模糊、帶一點淡紫的柔光；繞出來再變回清楚
    // 做法：每一格畫面算「從眼睛到這顆光點的視線，穿過身體哪幾塊、穿得多深」（每塊身體當成一顆橢圓球），用 0～1 的 hid 表示；疊加混色下顏色乘 0 就看不見
    const front = new Float32Array(N * 3).fill(1), back = new Float32Array(N * 3), pgF = pg.clone(), pgB = pg.clone();
    pgF.setAttribute('position', pg.attributes.position); pgB.setAttribute('position', pg.attributes.position);   // 位置共用同一份
    pgF.setAttribute('color', new THREE.BufferAttribute(front, 3)); pgB.setAttribute('color', new THREE.BufferAttribute(back, 3));
    const dotM = new THREE.PointsMaterial({ map: tex, color: new THREE.Color(1.0, 0.72, 0.36), size: 0.018, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true });
    const haloM = new THREE.PointsMaterial({ map: tex, color: new THREE.Color(1.0, 0.62, 0.22), size: 0.075, sizeAttenuation: true, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true });
    const fogM = new THREE.PointsMaterial({ map: tex, color: new THREE.Color(0.95, 0.68, 0.62), size: 0.06, sizeAttenuation: true, transparent: true, opacity: 0.34, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true });   // 玻璃後面：糊成一團的光
    const fog2M = new THREE.PointsMaterial({ map: tex, color: new THREE.Color(0.78, 0.6, 0.85), size: 0.13, sizeAttenuation: true, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true });   // 再外面一圈很淡的淡紫散光
    const dots = new THREE.Points(pgF, dotM), halos = new THREE.Points(pgF, haloM), fogs = new THREE.Points(pgB, fogM), fogs2 = new THREE.Points(pgB, fog2M);
    [dots, halos, fogs, fogs2].forEach((o) => { o.frustumCulled = false; o.raycast = () => {}; o.renderOrder = 5; ring.add(o); meshes.push(o); });
    const inv = PARTS.map(() => new THREE.Matrix4()), cL = new THREE.Vector3(), pW = new THREE.Vector3(), pL = new THREE.Vector3(), dL = new THREE.Vector3();
    dots.onBeforeRender = (renderer, scene, camera) => {   // 用這一次畫面的相機算（房間、拿起來看都對）
      segs.forEach((m, k) => inv[k].copy(m.matrixWorld).invert());
      for (let i = 0; i < N; i++) { pW.fromArray(pos, i * 3).applyMatrix4(ring.matrixWorld); let hid = 0;
        for (let k = 0; k < segs.length && hid < 1; k++) { const P = PARTS[k];
          cL.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inv[k]).divide(dL.set(P.rx, P.ry, P.rz)); pL.copy(pW).applyMatrix4(inv[k]).divide(dL);   // 換到這塊身體自己的座標，再縮成單位球
          dL.subVectors(pL, cL); const tt = Math.min(1, Math.max(0, -cL.dot(dL) / dL.lengthSq())), md = cL.addScaledVector(dL, tt).length();   // 視線離這塊身體中心最近多近
          hid = Math.max(hid, 1 - Math.min(1, Math.max(0, (md - 0.82) / 0.26))); }
        hid = hid * hid * (3 - 2 * hid); front[i * 3] = front[i * 3 + 1] = front[i * 3 + 2] = 1 - hid; back[i * 3] = back[i * 3 + 1] = back[i * 3 + 2] = hid; }
      pgF.attributes.color.needsUpdate = true; pgB.attributes.color.needsUpdate = true; };

    let t = Math.random() * 10, spin = 0;
    const wp = new THREE.Vector3(), ws = new THREE.Vector3();
    const api = {
      root, meshes, height: 1.175, width: 0.76, setQR, setPlate,
      setEnvMap(e) { lit.forEach((m) => { m.envMap = e; m.envMapIntensity = 0.9; m.needsUpdate = true; }); },
      tick(dt) { t += dt; spin += dt * 0.16;
        // 待機（照 OMO 日常動態的「待機」）：整體慢慢上下漂（約 4.5 秒一個來回）；每一塊各自錯開浮動——上下（幅度、快慢各不同）、一點點左右飄、約 1 度的擺轉
        const bp = t * 1.4; body.position.y = Math.sin(bp) * 0.0106;
        segs.forEach((m, k) => { const P = PARTS[k], ph = IDLE.ph[k], a = IDLE.amp[k];
          m.position.set(P.p[0] + Math.cos(t * 0.7 + ph) * 0.0022, P.p[1] - Math.sin(t * (1.1 + a * 0.25) + ph) * 0.0062 * a, P.p[2]);
          m.rotation.z = P.tz - Math.sin(t * 0.6 + ph) * 0.021; });
        core.position.set(CORE[0] + segs[1].position.x - PARTS[1].p[0], CORE[1] + segs[1].position.y - PARTS[1].p[1], CORE[2]);
        const br = 0.78 + 0.22 * Math.sin(bp * 1.12);   // 胸口的光：約 4 秒一次呼吸
        bodyMat.uniforms.uGlow.value = br; coreHot.material.uniforms.uI.value = 0.85 * br; coreWarm.material.uniforms.uI.value = 0.42 * br;
        core.getWorldPosition(wp); root.getWorldScale(ws); bodyMat.uniforms.uCore.value.copy(wp); bodyMat.uniforms.uCoreR.value = 0.13 * ws.x;
        for (let i = 0; i < N; i++) { const s = seed[i], a = (i / N) * Math.PI * 2 + spin, r = RING.r + s[2];   // 每顆光點各自上下浮動
          pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 1] = Math.sin(t * s[1] + s[0]) * 0.018; pos[i * 3 + 2] = Math.sin(a) * r; }
        pg.attributes.position.needsUpdate = true;
        dotM.size = 0.018 * ws.x * (0.92 + 0.08 * br); haloM.size = 0.075 * ws.x; fogM.size = 0.06 * ws.x; fog2M.size = 0.13 * ws.x; },   // 光點的大小用世界單位：跟著整座雕像的縮放
    };
    api.tick(0);
    return Promise.resolve(api);
  }
  window.OmoTrophy = { load };
})();
