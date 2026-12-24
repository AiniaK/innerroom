// 萱草（作品「人生解放學」）：霧白壓克力花磚插著一枝萱草、兩個花苞和幾片葉子，花朝房間微微低頭。花是黏土質感，和房間的家具一樣。
// 花和葉的形狀來自實物掃描：CC0 ノカンゾウ Orange Daylily（ffish.asia / floraZia.com，CC0），整理過：拿掉色卡、清掉掃描碎屑、
// 補上折斷的一根雄蕊的花藥、減面到約 2.1 萬面、把斜的花莖扶正、浮在外面的那片葉子移回葉叢底部。照片貼圖不用了：
// 花的顏色是從掃描貼圖取色、抹平雜色後歸成幾個黏土色塊，存在頂點上（daylily.glb 的 COLOR_0）。花苞是程式做的（掃描裡沒有）。
// The vase is made here in code. The whole thing stands about 22.5 cm tall on the shelf.
(() => {
const T = THREE;
const VER = '2026-12-24d';

// a small GLB reader: just the three meshes of daylily.glb (no node transforms), quantized by tools/quantize-glb.mjs
function parseGlb(buf) {
  const dv = new DataView(buf); let off = 12, json = null, bin = 0;
  while (off < buf.byteLength) { const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len))); else if (type === 0x004e4942) bin = off + 8; off += 8 + len; }
  const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, ARR = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array, 5122: Int16Array, 5120: Int8Array };
  const acc = (i) => { const a = json.accessors[i], bv = json.bufferViews[a.bufferView], n = SIZE[a.type], C = ARR[a.componentType], s = bin + (bv.byteOffset || 0) + (a.byteOffset || 0);
    const raw = new C(buf.slice(s, s + a.count * n * C.BYTES_PER_ELEMENT));
    if (a.extras && a.extras.q) { const { o, s: k } = a.extras.q, f = new Float32Array(raw.length); for (let j = 0; j < raw.length; j++) f[j] = o[j % n] + k[j % n] * raw[j] / 32767; return new T.BufferAttribute(f, n); }
    if (a.normalized && (C === Uint16Array || C === Uint8Array)) { const m = C === Uint16Array ? 65535 : 255, f = new Float32Array(a.count * 3); for (let j = 0; j < a.count; j++) for (let c = 0; c < 3; c++) f[j * 3 + c] = raw[j * n + c] / m; return new T.BufferAttribute(f, 3); }   // vertex colours (rgb only)
    if (a.normalized && C === Int16Array) { const f = new Float32Array(raw.length); for (let j = 0; j < raw.length; j++) f[j] = Math.max(-1, raw[j] / 32767); return new T.BufferAttribute(f, n); }
    return new T.BufferAttribute(raw, n); };
  const out = {};
  for (const nd of json.nodes) { if (nd.mesh === undefined) continue; const p = json.meshes[nd.mesh].primitives[0], g = new T.BufferGeometry();
    g.setAttribute('position', acc(p.attributes.POSITION)); if (p.attributes.NORMAL !== undefined) g.setAttribute('normal', acc(p.attributes.NORMAL));
    if (p.attributes.COLOR_0 !== undefined) g.setAttribute('color', acc(p.attributes.COLOR_0)); if (p.indices !== undefined) g.setIndex(acc(p.indices));
    out[nd.name] = g; }
  return out;
}
const grad = new T.DataTexture(new Uint8Array([150, 150, 150, 255, 178, 178, 178, 255, 202, 202, 202, 255, 222, 222, 222, 255, 238, 238, 238, 255, 250, 250, 250, 255, 255, 255, 255, 255]), 7, 1);   // the room's clay shading (main.js clayGrad)
grad.minFilter = grad.magFilter = T.LinearFilter; grad.generateMipmaps = false; grad.needsUpdate = true;
const clay = (o) => new T.MeshToonMaterial(Object.assign({ gradientMap: grad, fog: false }, o));
// inside the frosted block the stems and leaves are still drawn, but milkier the deeper they go (seen through the frost);
// M takes the mesh's own coordinates to the block's (x, z about its middle, y up from its foot); B = [half width, height, half depth]
const hide = (m, M, B) => { const key = 'frost' + B.map((v) => v.toFixed(4)).join(','); m.onBeforeCompile = (s) => { s.uniforms.uBlk = { value: M.clone() };
    s.vertexShader = 'uniform mat4 uBlk;\nvarying vec3 vBk;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBk = (uBlk * vec4(position, 1.)).xyz;');
    s.fragmentShader = 'varying vec3 vBk;\n' + s.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
      if (abs(vBk.x) < ${B[0].toFixed(4)} && abs(vBk.z) < ${B[2].toFixed(4)} && vBk.y < ${B[1].toFixed(4)}) {
        float d = clamp((${B[1].toFixed(4)} - vBk.y) / .05, 0., 1.);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(.84, .89, .82), .22 + .4 * d); }`); };
  m.customProgramCacheKey = () => key; return m; };

function load(url) {
  const base = String(url || 'models/daylily').split('?')[0].replace(/\/$/, '');
  return fetch(base + '/daylily.glb?v=' + VER).then((r) => { if (!r.ok) throw Error('萱草載入失敗 ' + r.status); return r.arrayBuffer(); }).then((buf) => build(parseGlb(buf)));
}

function build(G) {
  const root = new T.Group(), inner = new T.Group(), meshes = []; root.add(inner);
  const put = (g, m, o = {}) => { const x = new T.Mesh(g, m); x.castShadow = o.cast !== false; x.receiveShadow = true; (o.to || inner).add(x); meshes.push(x); return x; };

  // a frosted acrylic block vase (milky white, the stems inside showing faintly), edges gently rounded,
  // with a slot in the top for the stems. The frost is faked with plain transparency, a brighter, more solid rim where the faces turn
  // away, and a faint glow of its own: real frosted transmission would draw the whole room again every frame.
  const BW = .07, BH = .07, BD = .07, BR = .006;   // a cube
  const bg = new T.BoxGeometry(BW, BH, BD, 10, 10, 10), bp = bg.attributes.position, v = new T.Vector3(), cIn = new T.Vector3(BW / 2 - BR, BH / 2 - BR, BD / 2 - BR);
  for (let i = 0; i < bp.count; i++) { v.fromBufferAttribute(bp, i); const q = v.clone().clamp(cIn.clone().negate(), cIn); v.sub(q).normalize().multiplyScalar(BR).add(q); bp.setXYZ(i, v.x, v.y + BH / 2, v.z); }
  bg.computeVertexNormals();
  const frost = new T.MeshStandardMaterial({ color: 0xf6f6f3, roughness: .45, metalness: 0, transparent: true, opacity: .66, depthWrite: false, emissive: 0xffffff, emissiveIntensity: .2 });
  frost.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>',
    'float fr=pow(1.-abs(dot(normalize(normal),normalize(vViewPosition))),1.6);diffuseColor.a=mix(diffuseColor.a,.95,fr);outgoingLight+=fr*.1;\n#include <opaque_fragment>'); };
  const block = put(bg, frost); block.renderOrder = 3;
  const slot = put(new T.CircleGeometry(.0095, 28), new T.MeshBasicMaterial({ color: 0xc9c7c1, transparent: true, opacity: .55, depthWrite: false }), { cast: false });   // the hole the stems go into
  // in meshes: it moves to the held layer with the rest
  slot.rotation.x = -Math.PI / 2; slot.scale.set(1.5, 1, 1); slot.position.set(0, BH + .0004, 0); slot.renderOrder = 4;

  // the scan, model units → metres: the stem's foot rests near the bottom of the vase, the flower turned to the room
  const S = POSE.S, FOOT = .012, at = (x, y, z) => new T.Vector3(x * S, FOOT + y * S, z * S);
  const stemAt = (g, y) => { const p = g.attributes.position, c = new T.Vector3(); let n = 0;   // where the (upright) stem is at height y
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i) - y) < .08 && Math.hypot(p.getX(i), p.getZ(i)) < .6) { c.x += p.getX(i); c.z += p.getZ(i); n++; }
    return n ? c.set(c.x / n, y, c.z / n) : c.set(0, y, 0); };
  for (const g of [G.flower, G.anther]) stretch(g, POSE.y0, POSE.stretch);   // a longer stem: the flower stands higher above the vase
  const y0 = POSE.y0 * POSE.stretch, knot = stemAt(G.flower, y0), foot = stemAt(G.flower, .4);
  const BOX = [BW / 2 - .0015, BH - .0005, BD / 2 - .0015];   // the inside of the block, where stems and leaves are hidden
  const plant = new T.Group(); plant.scale.setScalar(S); plant.position.y = FOOT; inner.add(plant);
  { const p = G.flower.attributes.position, col = G.flower.attributes.color, c = new T.Color(), st = new T.Color(0x6e9a48), lo = new T.Color(0x5d8a3e);   // the stem in clay green (the scan read it pale); the petals a touch deeper
    for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = 1 - ss(y0 - .9, y0 + .3, y);
      c.fromBufferAttribute(col, i).multiply(new T.Color(.97, .88, .82)).lerp(c.clone().copy(lo).lerp(st, ss(0, y0, y)), k); col.setXYZ(i, c.r, c.g, c.b); }
    col.needsUpdate = true; }
  for (const g of [G.flower, G.anther]) nod(g, y0, y0 + POSE.y1 - POSE.y0, POSE.nod);
  plant.updateMatrix(); put(G.flower, hide(clay({ vertexColors: true, side: T.DoubleSide }), plant.matrix, BOX), { to: plant });
  put(G.anther, clay({ color: 0x8a4a22 }), { to: plant, cast: false });   // the anther put back on the stamen that had snapped
  // the leaves come up out of the water with the stem, their feet gathered against it
  { const g = G.leaves, p = g.attributes.position, col = new Float32Array(p.count * 3), c = new T.Color(), a = new T.Color(0x8fae52), b = new T.Color(0x72a04a), e = new T.Color(0x5c883e);
    let top = 0; for (let i = 0; i < p.count; i++) top = Math.max(top, p.getY(i));
    for (let i = 0; i < p.count; i++) { const t = p.getY(i) / top; c.copy(a).lerp(b, ss(0, .35, t)).lerp(e, ss(.6, 1, t)); c.toArray(col, i * 3); }
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    const lv = new T.Group(); lv.scale.setScalar(S * POSE.leafS); lv.position.copy(at(foot.x, 0, foot.z)).add(new T.Vector3(POSE.lx, -.003, POSE.lz)); lv.rotation.y = POSE.leafYaw; inner.add(lv);
    lv.updateMatrix(); put(g, hide(clay({ vertexColors: true, side: T.DoubleSide }), lv.matrix, BOX), { to: lv }); }

  // two buds where the flower's stalk leaves the stem, standing up behind it as on the site's photo: long, green, warming to yellow at the tip
  const stalkM = clay({ color: 0x6e9a48 }), budM = clay({ vertexColors: true });
  const k0 = at(knot.x, knot.y, knot.z);
  for (const [d, R, L, ripe, sl] of POSE.buds) {
    const bd = new T.Vector3(...d).normalize(), b0 = k0.clone().addScaledVector(bd, sl);
    put(new T.TubeGeometry(new T.CatmullRomCurve3([k0, k0.clone().lerp(b0, .5).add(new T.Vector3(0, .002, 0)), b0]), 8, .0019, 7), stalkM);
    const b = put(bud(R, L, ripe), budM); b.position.copy(b0); b.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), bd);
  }

  // turn about its own middle when held: centre it on the origin
  const box = new T.Box3().setFromObject(inner), ctr = box.getCenter(new T.Vector3()), size = box.getSize(new T.Vector3());
  inner.position.sub(ctr);
  return { root, meshes, height: size.y, tick() {} };
}
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// a closed bud along +Y: club-shaped with six faint seams, green at the foot, yellow toward the tip (the riper one blushing orange)
function bud(R, L, ripe) {
  const pts = []; for (let i = 0; i <= 24; i++) { const s = i / 24; pts.push(new T.Vector2(Math.max(1e-4, R * Math.pow(Math.sin(Math.PI * Math.min(1, s * .97 + .02)), .55) * (1 - .2 * s) * (1 - .55 * ss(.82, 1, s))), s * L)); }
  const g = new T.LatheGeometry(pts, 28), p = g.attributes.position, col = [], c = new T.Color();
  const g0 = new T.Color(0x6a9440), g1 = new T.Color(0xa6bb52), g2 = new T.Color(ripe ? 0xe8b04c : 0xcfc260), red = new T.Color(0xcf6a32);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), s = p.getY(i) / L, a = Math.atan2(z, x), k = 1 + .045 * Math.cos(6 * a);
    p.setX(i, x * k); p.setZ(i, z * k);
    c.copy(g0).lerp(g1, ss(.1, .55, s)).lerp(g2, ss(.55, .95, s)); if (ripe) c.lerp(red, ss(.75, 1, s) * .35);
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  return g;
}
// lengthen the stem: everything below y0 is drawn out by k, everything above moves up with it
function stretch(g, y0, k) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setY(i, y < y0 ? y * k : y + y0 * (k - 1)); }
  p.needsUpdate = true; g.computeBoundingSphere();
}
// the scanned flower faces the sky; the stalk just under it bends so the flower nods toward the room (the stem in the vase stays straight)
function nod(g, y0, y1, ang) {
  const p = g.attributes.position, n = g.attributes.normal, v = new T.Vector3(), q = new T.Quaternion(), X = new T.Vector3(1, 0, 0), piv = new T.Vector3(0, y0, 0);
  const s = (y) => { const t = Math.min(1, Math.max(0, (y - y0) / (y1 - y0))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = s(y); if (k <= 0) continue;
    q.setFromAxisAngle(X, ang * k); v.fromBufferAttribute(p, i).sub(piv).applyQuaternion(q).add(piv); p.setXYZ(i, v.x, v.y, v.z);
    if (n) { v.fromBufferAttribute(n, i).applyQuaternion(q); n.setXYZ(i, v.x, v.y, v.z); } }
  p.needsUpdate = true; if (n) n.needsUpdate = true; g.computeBoundingSphere();
}
const POSE = { S: .021, y0: 2.6, y1: 4.6, nod: .55, stretch: 1.75, leafS: 1.35, lx: .002, lz: -.004, leafYaw: -Math.PI / 2,
  buds: [[[-.62, 1, -.3], .0066, .06, true, .03], [[.95, 1, -.25], .0054, .05, false, .036]] };
window.Daylily = { load, POSE };
})();
