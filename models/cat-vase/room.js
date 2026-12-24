/* 睡貓陶瓶：一只圓胖的素燒陶瓶（短頸、厚厚的瓶口），瓶肩上蜷著一隻睡著的黑白貓。
   three.js r158（全域 THREE），尺寸照實物估計：瓶身直徑約 12 公分、含瓶口高約 13.5 公分。
   瓶身在這裡用程式做；小貓在 Blender 裡做（make_cat.py → cat.bin），躺在瓶肩上被牠壓出來的一個淺窩裡。
   用法：CatVase.load() → Promise<{ root, meshes, height, tick() }>；root 原點在瓶子高度的正中央。 */
(function () {
  'use strict';
  const SY = 0.87, HGT = 0.1355, YC = 0.055, OFF = HGT * SY / 2;   // SY：整只瓶子壓扁（高度 87%）；含瓶口總高、瓶身最胖處的高度（輪廓的單位，未壓扁）；原點在壓扁後高度的一半

  // 輪廓（半徑, 高度），由瓶底往上：圓胖的瓶身 → 收進瓶頸 → 往外翻的厚瓶口 → 瓶口內側往下
  const PROFILE = [[0, 0], [0.026, 0.0008], [0.041, 0.005], [0.051, 0.014], [0.0575, 0.028], [0.0605, 0.045], [0.0605, 0.058], [0.0585, 0.071],
    [0.0535, 0.084], [0.0455, 0.095], [0.0355, 0.1035], [0.0265, 0.1095], [0.0215, 0.1145], [0.0198, 0.1205], [0.0201, 0.1265],
    [0.0218, 0.1305], [0.0222, 0.1335], [0.0205, 0.1355], [0.0175, 0.1357], [0.0152, 0.1342], [0.0143, 0.1305], [0.0141, 0.124], [0.0136, 0.112]];
  const OUTER_N = 20;   // 前 20 點是外面（之後是瓶口內側）
  let OUTER = null;   // 外輪廓加密後的平順曲線（load 時用 THREE 算）
  const outerPts = () => OUTER || (OUTER = new THREE.SplineCurve(PROFILE.slice(0, OUTER_N).map(([r, y]) => new THREE.Vector2(r, y))).getPoints(110).map((v) => [Math.max(0, v.x), v.y]));

  // 手捏的不規則：半徑隨角度、高度微微起伏，瓶口稍微歪一點
  const wob = (a, y) => 1 + 0.011 * Math.sin(2 * a + 0.7) + 0.007 * Math.sin(3 * a + 2.1 + y * 30) + 0.004 * Math.sin(5 * a + y * 70);
  // 瓶頸往右後方偏：左前方的瓶肩留給貓更多空間（手捏的陶瓶本來就不對稱）
  const neckOff = (y) => { const k = (Math.min(1, Math.max(0, (y - 0.084) / 0.032))) ** 2 * (3 - 2 * Math.min(1, Math.max(0, (y - 0.084) / 0.032))); return [0.013 * k, -0.006 * k]; };
  const lipTilt = (a, y) => (y > 0.118 ? 0.0012 * Math.sin(a - 0.4) * (y - 0.118) / 0.0175 : 0);

  // 陶土的顏色：下面偏紅褐、肩上偏橘亮，一塊塊深淺不一，淡淡的拉坯與刷痕（不畫點點，房主只要土色的底）
  function clayCanvas() {
    const W = 1024, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, H, 0, 0); gr.addColorStop(0, '#a16a48'); gr.addColorStop(0.35, '#b87f59'); gr.addColorStop(0.62, '#c48d63'); gr.addColorStop(0.82, '#c99568'); gr.addColorStop(1, '#c08c62');   // 淡淡的沙色橘褐（素燒，不是亮橘）
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    let s = 7; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 70; i++) { const x = R() * W, y = R() * H, r = 30 + R() * 110, light = R() < 0.5;   // 一塊塊深淺（燒的時候火色不均）
      const rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, light ? 'rgba(222,178,132,.22)' : 'rgba(128,76,50,.16)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg; for (const dx of [-W, 0, W]) { g.save(); g.translate(dx, 0); g.fillRect(x - r, y - r, 2 * r, 2 * r); g.restore(); } }
    for (let i = 0; i < 140; i++) { const y = R() * H; g.strokeStyle = `rgba(${R() < 0.5 ? '90,48,30' : '220,160,110'},${0.04 + R() * 0.05})`; g.lineWidth = 1 + R() * 3;   // 拉坯、刷過的細痕
      g.beginPath(); g.moveTo(R() * W, y); g.lineTo(R() * W + 200, y + (R() - 0.5) * 6); g.stroke(); }
    return c;
  }
  function bumpCanvas() {
    const W = 512, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#808080'; g.fillRect(0, 0, W, H);
    let s = 3; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 60; i++) { const y = R() * H, v = R() < 0.5 ? 110 : 150; g.strokeStyle = `rgba(${v},${v},${v},.35)`; g.lineWidth = 1; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y + (R() - 0.5) * 4); g.stroke(); }
    return c;
  }

  // 瓶身：照輪廓轉一圈（u 繞一圈、v 由下往上），外面和瓶口內側各一片
  function lathe(pts, segs, flipNormals, dent) {
    const pos = [], uv = [], idx = [], n = pts.length;
    for (let i = 0; i <= segs; i++) { const a = Math.PI + i / segs * Math.PI * 2;   // 從背面開始繞：接縫在背後
      for (let j = 0; j < n; j++) { const [r0, y] = pts[j], r = r0 * wob(a, y), yy = y + lipTilt(a, y);
        const no = neckOff(y), vx = Math.sin(a) * r + no[0], vy = yy * SY - OFF, vz = Math.cos(a) * r + no[1];
        if (dent) { const v = press(new THREE.Vector3(vx, vy, vz), y); pos.push(v.x, v.y, v.z); }
        else pos.push(vx, vy, vz);
        uv.push(i / segs, y / HGT); } }
    for (let i = 0; i < segs; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j, b = (i + 1) * n + j;
      if (flipNormals) idx.push(a, a + 1, b, b, a + 1, b + 1); else idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }

  // 瓶身在某個方向上的表面距離（貼貓用）：沿著從瓶身中心出發的方向，找輪廓上的交點
  function surfaceAt(dir) {
    const a = Math.atan2(dir.x, dir.z); let lo = 0.02, hi = 0.09;
    const inside = (t) => { const y = (YC * SY + dir.y * t) / SY, rr = Math.hypot(dir.x, dir.z) * t; let r = 0;
      const P = outerPts(); for (let j = 0; j < P.length - 1; j++) { const [r0, y0] = P[j], [r1, y1] = P[j + 1]; if (y >= y0 && y <= y1) { r = r0 + (r1 - r0) * (y - y0) / ((y1 - y0) || 1); break; } }
      return rr < r * wob(a, y); };
    for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (inside(m)) lo = m; else hi = m; } return lo;
  }

  /* ---------- 小貓躺的位置，和牠把瓶子壓出來的窩 ---------- */
  const CS = 0.92;   // 小貓的大小（房主說再小一點：之前的 80%）
  const sm = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  // 貓躺在瓶肩比較平的上半部（左前方），窩的底面比瓶面平：P0 窩的中心，N 窩的「上」，T 往右、B 往上坡
  let FR = null;
  const frame = () => { if (FR) return FR;
    const d0 = new THREE.Vector3(-0.36, 0.62, 0.7).normalize(), C = new THREE.Vector3(0, YC * SY - OFF, 0), Rs = surfaceAt(d0), Y = new THREE.Vector3(0, 1, 0);
    const h = new THREE.Vector3(d0.x, 0, d0.z).normalize(), el = Math.asin(d0.y) + 0.5;   // 窩的底面比瓶面再平約 29 度（貓躺得平平穩穩）
    const N = h.clone().multiplyScalar(Math.cos(el)).addScaledVector(Y, Math.sin(el)).normalize(), B = Y.clone().addScaledVector(N, -N.y).normalize(), T = new THREE.Vector3().crossVectors(B, N).normalize();
    return (FR = { d0, C, Rs, N, T, B, P0: C.clone().addScaledVector(d0, Rs - 0.0078) }); };
  // 窩的形狀（窩的座標）：中間最低，往外慢慢翹起來的淺碗；ell = 離窩中心多遠（1 = 貓的外緣）
  // 貓在窩裡轉的角度（從瓶子正面看逆時針 70 度）：貓、窩的形狀、陰影一起轉
  const ROT = 70 * Math.PI / 180, rot = (x, y, a = ROT) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
  const ell = (x, y) => { const [u, v] = rot(x, y, -ROT); return Math.hypot((u + 0.0015 * CS) / (0.026 * CS), (v + 0.0025 * CS) / (0.023 * CS)); };
  const bowl = (x, y) => { const e = ell(x, y); return 0.0032 * (e < 1.4 ? e * e : 1.96 + 2 * 1.4 * (e - 1.4) * Math.exp(-(e - 1.4))); };   // 往外翹起來的淺碗，外圈慢慢緩下來
  // 把瓶面上的一點壓到窩上：窩裡完全照窩的形狀，往外慢慢接回原本的瓶面；高的那側（靠瓶頸）切下去，低的那側把陶土擠出來一點（像小小的平台托著貓）
  function press(v, py) { const F = frame(), r = v.clone().sub(F.P0), x = r.dot(F.T), y = r.dot(F.B), s = r.dot(F.N), e = ell(x, y);
    let w = 1 - sm(0.8, 2.3, e); if (w <= 0) return v; w *= 1 - sm(0.106, 0.118, py);   // 窩的邊緣：長長的緩坡接回瓶面；瓶頸不動
    const d = s - bowl(x, y); return v.addScaledVector(F.N, d > 0 ? -d * w : 0.012 * Math.tanh(-d / 0.012) * w); }   // 擠出來的陶土也是柔柔地收

  /* ---------- 插在瓶裡的狗尾草：細長的莖從瓶口伸出來、各自往不同方向斜，頂端是一串毛茸茸的穗，重重地垂下來一點 ---------- */
  function foxtails(root) {
    const out = [], mouthY = 0.1357 * SY - OFF, nx = neckOff(0.13)[0], nz = neckOff(0.13)[1];
    const stemMat = new THREE.MeshStandardMaterial({ color: 0x8a9c62, roughness: 0.8 }), coreMat = new THREE.MeshStandardMaterial({ color: 0xc8c39a, roughness: 0.9 });
    // 絨毛的圖：中間較密的芯，外圍幾百根極細、彎彎的半透明毛，往穗尖的方向斜；紡錘形，兩端細、中間胖
    const pc = document.createElement('canvas'); pc.width = 96; pc.height = 320; { const g2 = pc.getContext('2d'), W2 = 96, H2 = 320, cx = W2 / 2;
      let s2 = 17; const Q = () => ((s2 = (s2 * 16807) % 2147483647) / 2147483647);
      const env = (y) => Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, y))), 0.6);
      const core = g2.createLinearGradient(0, 0, W2, 0); core.addColorStop(0, 'rgba(250,247,236,0)'); core.addColorStop(0.5, 'rgba(250,247,236,0.85)'); core.addColorStop(1, 'rgba(250,247,236,0)');
      g2.fillStyle = core; for (let y = 6; y < H2 - 4; y += 2) { const w = env(y / H2) * 18; g2.fillRect(cx - w, y, w * 2, 2); }
      g2.lineCap = 'round';
      for (let k = 0; k < 1300; k++) { const y0 = 8 + Q() * (H2 - 16), e = env(y0 / H2), side = Q() < 0.5 ? -1 : 1, len = (14 + Q() * 28) * e, a = 0.2 + Q() * 0.32, gg = 242 + Math.floor(Q() * 13);
        g2.strokeStyle = `rgba(${gg},${gg - 2},${222 + Math.floor(Q() * 26)},${a.toFixed(2)})`; g2.lineWidth = 0.7 + Q() * 0.8;
        g2.beginPath(); g2.moveTo(cx + side * Q() * 5, y0); g2.quadraticCurveTo(cx + side * len * 0.55, y0 - len * 0.35, cx + side * len * 0.95, y0 - len * 0.8 + Q() * 5); g2.stroke(); } }
    const ptex = new THREE.CanvasTexture(pc); ptex.colorSpace = THREE.SRGBColorSpace;
    // 帶子永遠轉向看的人（和草原的芒草一樣），但照房間的燈光打亮（不會自己發光）：用一般的材質，只把頂點擺成面向鏡頭的帶子
    const camO = { value: new THREE.Vector3() };   // 鏡頭的位置（換到瓶子自己的座標裡）
    const plumeMat = new THREE.MeshStandardMaterial({ map: ptex, color: 0xf2eee2, roughness: 0.95, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide, alphaTest: 0.02 });
    plumeMat.onBeforeCompile = (sh) => { sh.uniforms.uCamO = camO;
      sh.vertexShader = 'attribute vec3 aC; attribute vec3 aT; uniform vec3 uCamO;\n' + sh.vertexShader
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(uCamO - aC);')
        .replace('#include <begin_vertex>', 'vec3 transformed = aC + normalize(cross(normalize(aT), uCamO - aC)) * position.x * 0.02;'); };
    const faceCam = (m) => { m.onBeforeRender = (r, sc, cam) => { camO.value.copy(cam.position); m.worldToLocal(camO.value); }; };
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x9aae6c, roughness: 0.8, side: THREE.DoubleSide });
    let s = 5; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    // 每一根：往哪個方向斜（從上面看的角度）、斜多少、露出瓶口多長、穗多長
    const STEMS = [[-2.3, 0.5, 0.078, 0.038], [-0.9, 0.3, 0.098, 0.042], [0.5, 0.62, 0.065, 0.034], [1.6, 0.38, 0.088, 0.04], [2.8, 0.7, 0.055, 0.032], [-1.5, 0.16, 0.104, 0.036]];   // 莖短一點
    const tubeAlong = (curve, t0, t1, rad, N, RS) => {   // 沿著曲線一段做管子，粗細照 rad(0~1)
      const pos = [], uv = [], idx = [];
      for (let i = 0; i <= N; i++) { const u = i / N, t = t0 + (t1 - t0) * u, c = curve.getPointAt(t), fr = curve.computeFrenetFrames(1, false), tg = curve.getTangentAt(t);
        const nn = new THREE.Vector3(0, 1, 0).cross(tg); if (nn.lengthSq() < 1e-6) nn.set(1, 0, 0); nn.normalize(); const bb = tg.clone().cross(nn).normalize(), r = rad(u);
        for (let j = 0; j <= RS; j++) { const a = j / RS * Math.PI * 2, v = c.clone().addScaledVector(nn, Math.cos(a) * r).addScaledVector(bb, Math.sin(a) * r); pos.push(v.x, v.y, v.z); uv.push(j / RS * 2, u * 3); } }
      for (let i = 0; i < N; i++) for (let j = 0; j < RS; j++) { const a = i * (RS + 1) + j, b = a + RS + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g; };
    for (const [ang, lean, len, spike] of STEMS) {
      const dir = new THREE.Vector3(Math.cos(ang) * Math.sin(lean), Math.cos(lean), Math.sin(ang) * Math.sin(lean)), side = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
      const b0 = new THREE.Vector3(nx + (R() - 0.5) * 0.008, mouthY - 0.03, nz + (R() - 0.5) * 0.008), m0 = new THREE.Vector3(nx + Math.cos(ang) * 0.004, mouthY, nz + Math.sin(ang) * 0.004);
      const pts = [b0, m0]; const L = len + spike;
      for (let k = 1; k <= 6; k++) { const t = k / 6, droop = Math.pow(t, 2.0) * (0.5 + lean) * 1.05;   // 越往上越彎，穗的重量讓尖端垂下來
        const d = dir.clone().multiplyScalar(Math.cos(droop)).addScaledVector(side, Math.sin(droop)).normalize(); const p = pts[pts.length - 1].clone().addScaledVector(d, L / 6); p.y -= 0.004 * t * t; pts.push(p); }
      const curve = new THREE.CatmullRomCurve3(pts), ts = len / (len + spike + 0.03) + 0.1;   // ts：穗從曲線的哪裡開始
      out.push(new THREE.Mesh(tubeAlong(curve, 0, ts + 0.02, (u) => 0.0009 - 0.0003 * u, 40, 6), stemMat));
      out.push(new THREE.Mesh(tubeAlong(curve, ts, ts + (1 - ts) * 0.84, (u) => 0.0017 * Math.pow(Math.sin(Math.PI * (0.06 + 0.94 * u)), 0.7), 28, 10), coreMat));   // 穗的芯：細細的，在穗尖前就收成尖，整根藏在絨毛裡
      // 絨毛：和草原的芒草同一種做法——畫好的一團蓬鬆絨毛（芯較密、外圍幾百根極細彎彎的半透明毛、邊緣漸漸淡掉），
      // 貼在沿著穗的一條帶子上，帶子永遠轉向你，所以從哪個角度看都是一串毛茸茸的穗
      { const N = 24, pos = [], cen = [], tan = [], uv = [], idx = [];
        for (let i = 0; i <= N; i++) { const u = i / N, t = ts - 0.01 + (1 - ts + 0.01) * u, c = curve.getPointAt(Math.min(1, t)), tg = curve.getTangentAt(Math.min(1, t));
          for (const x of [-0.5, 0.5]) { pos.push(x, u, 0); cen.push(c.x, c.y, c.z); tan.push(tg.x, tg.y, tg.z); uv.push(x + 0.5, u); } }
        for (let i = 0; i < N; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(cen, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(tan, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
        g.boundingSphere = new THREE.Sphere(curve.getPointAt(0.9), 0.08);
        const pl = new THREE.Mesh(g, plumeMat); pl.renderOrder = 3; pl.frustumCulled = false; faceCam(pl); out.push(pl); }
    }
    // 幾片細長的葉子，從瓶口斜斜地伸出來
    for (const [ang, len] of [[-1.2, 0.07], [0.9, 0.06], [2.3, 0.05]]) {
      const g = new THREE.PlaneGeometry(0.0045, len, 1, 10), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const y = p.getY(i) / len + 0.5, w = Math.max(0, Math.sin(Math.PI * Math.min(1, y * 1.05))) ** 0.7; p.setX(i, p.getX(i) * w); p.setZ(i, -0.02 * y * y); p.setY(i, y * len); }
      g.computeVertexNormals(); const m = new THREE.Mesh(g, leafMat); m.position.set(nx + Math.cos(ang) * 0.006, mouthY - 0.004, nz + Math.sin(ang) * 0.006); m.rotation.set(0, -ang + Math.PI / 2, 0); m.rotateX(0.5); out.push(m); }
    out.forEach((o) => { if (o.isMesh && o.material !== plumeMat) o.castShadow = true; root.add(o); }); return out;   // 絨毛的帶子也交回去：拿起來看時才會一起換到檢視的圖層
  }

  function load(url) {
    const root = new THREE.Group(), meshes = [];
    const clayMap = new THREE.CanvasTexture(clayCanvas()); clayMap.colorSpace = THREE.SRGBColorSpace; clayMap.wrapS = THREE.RepeatWrapping; clayMap.anisotropy = 4;
    const bump = new THREE.CanvasTexture(bumpCanvas()); bump.wrapS = THREE.RepeatWrapping;
    const clay = new THREE.MeshStandardMaterial({ map: clayMap, bumpMap: bump, bumpScale: 0.0006, roughness: 0.92, metalness: 0 });
    const inner = new THREE.MeshStandardMaterial({ color: 0x6b3f28, roughness: 0.95, side: THREE.DoubleSide });   // 兩面都畫：從哪邊看瓶口內側都不會透空
    const put = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; root.add(o); meshes.push(o); return o; };
    put(lathe(outerPts(), 180, false, true), clay);   // 外面（貓躺的地方壓凹）
    put(lathe(PROFILE.slice(OUTER_N - 3), 72, true), inner);   // 瓶口內側（往裡面看是暗的）
    { const g = new THREE.CircleGeometry(0.0136, 24); g.rotateX(-Math.PI / 2); g.translate(neckOff(0.112)[0], 0.112 * SY - OFF, neckOff(0.112)[1]); put(g, new THREE.MeshStandardMaterial({ color: 0x241a14, roughness: 1 })); }   // 瓶頸深處

    foxtails(root).forEach((o) => meshes.push(o));
    // 貓和窩接觸的地方：一圈淡淡的陰影（貼在窩上）
    const F = frame(), onBed = (x, y, z) => F.P0.clone().addScaledVector(F.T, x).addScaledVector(F.B, y).addScaledVector(F.N, bowl(x, y) + z);
    { const g = new THREE.CircleGeometry(1, 48), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const [x, y] = rot((p.getX(i) * 0.025 - 0.0015) * CS, (p.getY(i) * 0.022 - 0.0025) * CS), v = onBed(x, y, 0.0003); p.setXYZ(i, v.x, v.y, v.z); }
      const al = new Float32Array(p.count); al[0] = 1; g.setAttribute('alpha', new THREE.BufferAttribute(al, 1));
      const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: 'attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(0.12,0.06,0.03, 0.34 * smoothstep(0.0, 0.6, vA)); }' });
      const o = new THREE.Mesh(g, m); o.renderOrder = 2; root.add(o); }

    // 小貓：Blender 做的（make_cat.py → cat.bin），躺進窩裡；牠的底面照著窩的淺碗彎
    const base = String(url || 'models/cat-vase').split('?')[0].replace(/\/$/, '');
    return fetch(base + '/cat.bin?v=5').then((r) => r.arrayBuffer()).then((buf) => {
      const dv = new DataView(buf), nv = dv.getUint32(0, true), ni = dv.getUint32(4, true); let o = 8;
      const f = (n) => { const a = new Float32Array(buf.slice(o, o + n * 4)); o += n * 4; return a; }, P = f(nv * 3); f(nv * 3); const COL = f(nv * 3), I = new Uint32Array(buf.slice(o, o + ni * 4));
      for (let k = 0; k < nv; k++) { const [x, y] = rot(P[k * 3] * CS, P[k * 3 + 1] * CS), v = onBed(x, y, P[k * 3 + 2] * CS - 0.0004); P[k * 3] = v.x; P[k * 3 + 1] = v.y; P[k * 3 + 2] = v.z; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(COL, 3)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.computeVertexNormals();
      put(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0 }));
      return { root, meshes, height: HGT * SY, width: 0.122, tick() {} }; });
  }
  window.CatVase = { load };
})();
