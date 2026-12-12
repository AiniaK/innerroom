# 睡貓陶瓶上的小貓（照房主給的四視圖：黑白貓蜷成圓圓的一團，臉埋在前腳和尾巴上睡覺）。
# 在 Blender 裡：圓圓的身體（底平、邊圓的一團）＋頭（口鼻、兩頰）＋耳朵＋收在下巴下的兩隻前腳＋沿著下緣繞過來的尾巴，
# 熔成一整塊（體素重建網格）、抹順，再減面、塗上黑白花紋，寫成 cat.bin 給 room.js 讀。
# 座標（公尺）：x 往右、y 往上（貓躺的那個面上，從瓶子正面看）、z 朝外（離開瓶面，也就是貓的背朝的方向）。建模時乘 100 用公分。
# 用法：/Applications/Blender.app/Contents/MacOS/Blender -b -P models/cat-vase/make_cat.py
# cat.bin：Uint32 頂點數、索引數；Float32 位置×3、法線×3、顏色×3；Uint32 索引
import bpy, bmesh, math, struct, os
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'cat.bin')
CM = 100.0
bpy.ops.wm.read_factory_settings(use_empty=True)
col = bpy.context.scene.collection
FLOOR = -0.0010

def sm(e0, e1, x):
    t = min(1, max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t)
def link(ob): col.objects.link(ob); return ob
def mesh_from(name, fn, seg=64):   # 單位球 → 用 fn 把每一點搬到想要的位置（公尺）
    me = bpy.data.meshes.new(name); bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg * 3 // 4, radius=1)
    for v in bm.verts: v.co = fn(v.co.normalized()) * CM
    bm.to_mesh(me); bm.free(); return link(bpy.data.objects.new(name, me))
def tube(name, pts, radius_at, zs=0.92):
    cu = bpy.data.curves.new(name, 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = 1.0; cu.bevel_resolution = 8; cu.use_fill_caps = True
    sp = cu.splines.new('NURBS'); n = len(pts); sp.points.add(n - 1); sp.use_endpoint_u = True; sp.order_u = 4; sp.resolution_u = 18
    for i, p in enumerate(pts):
        t = i / (n - 1); sp.points[i].co = (p[0] * CM, p[1] * CM, p[2] * CM, 1); sp.points[i].radius = radius_at(t) * CM
    ob = link(bpy.data.objects.new(name, cu)); bpy.context.view_layer.objects.active = ob; ob.select_set(True); bpy.ops.object.convert(target='MESH'); ob.select_set(False)
    for v in ob.data.vertices: v.co.z = (v.co.z - 0) * zs
    return ob

# ---- 身體：圓圓的一團（俯視是橢圓，側看是饅頭形：底平、邊緣圓、頂部飽滿） ----
BA, BB, BC = 0.0215, 0.0172, 0.0158   # 半長（x）、半寬（y）、高（z）
BX, BY = -0.0025, 0.0006              # 身體中心（頭在右邊，身體稍微偏左）
def dome(n):
    x, y, z = n.x, n.y, n.z
    r = math.sqrt(x * x + y * y)
    zz = BC * (z ** 0.8 if z > 0 else z * 0.15)              # 底面幾乎是平的，頂部飽滿圓潤
    k = 1 + 0.05 * (1 - abs(z))                              # 腰側稍微鼓
    p = Vector((BX + x * BA * k, BY + y * BB * k, zz + 0.0012))
    p.z += 0.0012 * math.exp(-((x + 0.35) ** 2 + (y - 0.1) ** 2) / 0.25) * max(0, z)   # 背部最高點偏左（臀和背拱起來）
    return p
parts = [mesh_from('body', dome, 72)]
# 大腿：後腳收在身體左下方，側面圓圓地鼓出來一點
parts.append(mesh_from('thigh', lambda n: Vector((-0.0125 + n.x * 0.0085, -0.0078 + n.y * 0.0072, 0.0035 + n.z * 0.0068)), 40))

# ---- 頭：右側，額頭朝外（看得到）、口鼻朝下（-y）稍微朝右，枕在前腳和尾巴上 ----
H = Vector((0.0138, -0.0040, 0.0086))          # 頭的中心（低低地枕在前腳上）
FW = Vector((0.28, -0.88, 0.2)).normalized()   # 臉朝的方向：往下埋向前腳和尾巴（睡著了，不是抬頭）
UP = Vector((-0.08, 0.3, 0.95)).normalized()   # 頭頂（耳朵長的那邊）：朝外，從外面看到的是額頭和耳朵
UP = (UP - FW * UP.dot(FW)).normalized(); SIDE = FW.cross(UP).normalized()
def headf(n):
    f, u, s = n.dot(FW), n.dot(UP), n.dot(SIDE)
    p = FW * (f * 0.0074) + UP * (u * 0.0070) + SIDE * (s * 0.0082)          # 稍寬的圓頭
    p += FW * (0.0026 * max(0, f) ** 3 * max(0, 1 - 1.6 * abs(s)) * max(0, 1 - 1.2 * max(0, u + 0.25)))   # 口鼻往前突一點
    p += SIDE * (0.0010 * s * max(0, f) * max(0, 1 - abs(u + 0.3) * 2))       # 兩頰（鬍鬚墊）
    p -= UP * (0.0008 * max(0, -u) ** 2)                                       # 下巴收
    return H + p
parts.append(mesh_from('head', headf, 72))
# 耳朵（照真實貓耳）：底部寬、往上收成稍圓的尖端；正面是凹進去的耳窩，背面是飽滿的弧面，邊緣是薄薄的耳廓。
# 每隻耳朵用自己的座標：axis 往上長、front 朝前（耳窩那面）、side 左右；EAR_H 高、EAR_W 底部半寬
EARS = []; EAR_H, EAR_W, EAR_T, EAR_CUP = 0.0074, 0.0050, 0.0016, 0.0014   # 耳朵厚度至少 0.9 公釐，熔合時才不會破洞
ear_w = lambda v: EAR_W * (1 - v) ** 0.8 * (1 - 0.15 * v)          # 寬度：底部寬、往上收；尖端稍微圓
def ear_mesh(base, axis, front, side):
    NU, NV = 14, 16; me = bpy.data.meshes.new('ear'); bm = bmesh.new(); F, B = [], []
    for i in range(NV + 1):
        v = i / NV * 0.97; w = ear_w(v); t = EAR_T * (1 - 0.42 * v); rf, rb = [], []
        for j in range(NU + 1):
            u = -1 + 2 * j / NU; cup = EAR_CUP * (1 - u * u) * (1 - v) ** 0.6          # 正面往後凹（耳窩），中間最深
            c = base + side * (u * w) + axis * (v * EAR_H)
            rf.append(bm.verts.new((c + front * (t / 2 - cup)) * CM))
            rb.append(bm.verts.new((c + front * (-t / 2 - cup * 0.55 - 0.0005 * (1 - u * u) * (1 - v))) * CM))   # 背面跟著彎、再鼓一點
        F.append(rf); B.append(rb)
    for i in range(NV):
        for j in range(NU):
            bm.faces.new((F[i][j], F[i][j + 1], F[i + 1][j + 1], F[i + 1][j]))
            bm.faces.new((B[i][j], B[i + 1][j], B[i + 1][j + 1], B[i][j + 1]))
        for j in (0, NU): bm.faces.new((F[i][j], F[i + 1][j], B[i + 1][j], B[i][j]) if j == 0 else (F[i][j], B[i][j], B[i + 1][j], F[i + 1][j]))   # 兩側的耳廓邊
    for j in range(NU): bm.faces.new((F[NV][j], F[NV][j + 1], B[NV][j + 1], B[NV][j]))   # 尖端
    for j in range(NU): bm.faces.new((F[0][j], B[0][j], B[0][j + 1], F[0][j + 1]))   # 耳根封起來：要是封閉的一塊，熔合時才不會破
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.normal_update(); bm.to_mesh(me); bm.free(); return link(bpy.data.objects.new('ear', me))   # 面一律朝外（不然熔合時會破）
# 先做一隻（頭的 -SIDE 那一側），另一隻用頭的左右對稱面鏡射過去：兩隻耳朵一模一樣
sd = -1
axis = (UP * 0.9 + SIDE * (0.36 * sd) - FW * 0.22).normalized()            # 往上、往外，稍微往後倒（睡著時放鬆）
front = (FW - axis * FW.dot(axis)).normalized(); side = axis.cross(front).normalized()
front = (front + side * (0.35 * sd)).normalized(); front = (front - axis * front.dot(axis)).normalized(); side = axis.cross(front).normalized()   # 耳窩稍微朝外
base = H + UP * 0.0046 + SIDE * (0.0040 * sd) - axis * 0.0012                # 耳根埋進頭裡一點
ear = ear_mesh(base, axis, front, side); parts.append(ear); EARS.append((base, axis, front, side))
refl_p = lambda q: q - SIDE * (2 * (q - H).dot(SIDE)); refl_v = lambda q: q - SIDE * (2 * q.dot(SIDE))
me2 = ear.data.copy(); ob2 = link(bpy.data.objects.new('ear2', me2))
for v in me2.vertices: v.co = refl_p(v.co / CM) * CM
bm = bmesh.new(); bm.from_mesh(me2); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me2); bm.free()
parts.append(ob2); EARS.append((refl_p(base), refl_v(axis), refl_v(front), refl_v(side)))
# 前腳：兩隻白白的前腳收在下巴下面（從正面看得到）
PAWS = [Vector((0.0098, -0.0128, 0.0040)), Vector((0.0158, -0.0122, 0.0034))]
for c in PAWS: parts.append(mesh_from('paw', lambda n, c=c: c + Vector((n.x * 0.0036, n.y * 0.0030, n.z * 0.0026)), 32))
parts.append(tube('arm', [(0.003, -0.006, 0.0055), (0.0075, -0.0112, 0.0046), (0.0098, -0.0128, 0.0040)], lambda t: 0.0031 - 0.0004 * t))
# 尾巴：從左後方沿著身體下緣繞到前面，尾巴尖收到臉旁（下巴下面）
TAIL = [(-0.0225, 0.0015, 0.0032), (-0.0215, -0.0105, 0.0030), (-0.012, -0.0182, 0.0029), (0.0, -0.0196, 0.0030), (0.0105, -0.0178, 0.0031), (0.0185, -0.0142, 0.0034), (0.0215, -0.0088, 0.0038)]
parts.append(tube('tail', TAIL, lambda t: 0.0036 - 0.0010 * t, 0.9))

# ---- 熔成一整塊、抹順 ----
bpy.ops.object.select_all(action='DESELECT')
for ob in parts:
    ob.select_set(True); bpy.context.view_layer.objects.active = ob; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); cat = parts[0]
bpy.ops.object.select_all(action='DESELECT'); cat.select_set(True); bpy.context.view_layer.objects.active = cat
cat.data.remesh_voxel_size = 0.012; bpy.ops.object.voxel_remesh()   # 0.12 公釐的體素：薄的耳朵也熔得完整
md = cat.modifiers.new('s', 'CORRECTIVE_SMOOTH'); md.factor = 0.7; md.iterations = 10; md.use_only_smooth = True; bpy.ops.object.modifier_apply(modifier='s')
md = cat.modifiers.new('l', 'LAPLACIANSMOOTH'); md.lambda_factor = 0.5; md.iterations = 3; bpy.ops.object.modifier_apply(modifier='l')
for v in cat.data.vertices:
    if v.co.z < FLOOR * CM: v.co.z = FLOOR * CM
md = cat.modifiers.new('d', 'DECIMATE'); md.ratio = min(1.0, 7000 / max(1, len(cat.data.polygons))); md.use_collapse_triangulate = True; bpy.ops.object.modifier_apply(modifier='d')
bm = bmesh.new(); bm.from_mesh(cat.data); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(cat.data); bm.free(); cat.data.update()

# ---- 花紋（照四視圖）：背、臀是黑的；左側一道白色寬弧、一條白帶從左下彎進背中央；尾巴整條黑；
#      頭黑，鼻樑一道白、口鼻和下巴白，鼻頭淡粉，閉著的眼睛是兩道細線；前腳白；耳朵內側淡粉 ----
BLACK, WHITE, PINK, EARC, LID = (0.04, 0.04, 0.045), (0.9, 0.88, 0.84), (0.78, 0.52, 0.52), (0.36, 0.27, 0.27), (0.015, 0.012, 0.012)
mix = lambda a, b, k: tuple(a[i] + (b[i] - a[i]) * k for i in range(3))
def tail_param(p):   # 離尾巴中心線多近、在尾巴的哪一段
    best, at = 9.0, 0.0
    for i in range(len(TAIL) - 1):
        a, b = Vector(TAIL[i]), Vector(TAIL[i + 1]); d = b - a; t = max(0, min(1, (p - a).dot(d) / d.length_squared)); q = (p - (a + d * t)).length
        if q < best: best, at = q, (i + t) / (len(TAIL) - 1)
    return best, at
def color_at(p, nrm):
    x, y, z = p.x, p.y, p.z
    # 耳朵：只有正面的耳窩裡是淡粉，邊緣留一圈黑色耳廓；耳背、頭和身體都不會染到
    for base, axis, front, side in EARS:
        r = p - base; v = r.dot(axis) / EAR_H
        if 0.0 < v < 1.05 and (p - H).length > 0.0068:
            w = max(1e-5, ear_w(min(v, 0.97))); u = r.dot(side) / w; d = r.dot(front)
            if abs(u) < 1.4 and abs(d) < 0.004:   # 這一點在耳朵上：預設黑色，只有正面的耳窩是淡粉
                k = sm(0.3, 0.6, nrm.dot(front)) * (1 - sm(0.55, 0.75, abs(u))) * sm(0.1, 0.22, v) * (1 - sm(0.68, 0.82, v)) * (1 if d < EAR_T else 0)
                return mix(BLACK, EARC, k)
    # 頭
    hr = p - H
    if hr.length < 0.0098 and p.x > 0.0055:   # 只在頭上（不要畫到後面的身體）
        f, u, s = hr.dot(FW) / 0.0074, hr.dot(UP) / 0.007, hr.dot(SIDE) / 0.0082
        if f > 0.95 and abs(s) < 0.13 and -0.55 < u < -0.2: return PINK                          # 鼻頭
        for sd in (-1, 1):   # 閉著的眼睛：一道往下彎的細線
            ex, eu = s - 0.42 * sd, u - 0.12
            if f > 0.55 and abs(ex) < 0.2 and abs(eu + 1.6 * ex * ex) < 0.045: return LID
        blaze = (1 - sm(0.12, 0.2, abs(s) - max(0, -u) * 0.35)) * sm(-0.2, 0.25, f) * (1 - sm(0.55, 0.8, u))   # 鼻樑一道白，往下慢慢變寬
        muzzle = sm(0.55, 0.85, f) * (1 - sm(-0.05, 0.25, u)) * (1 - sm(0.55, 0.75, abs(s)))                 # 口鼻
        chin = sm(0.3, 0.6, -u) * sm(0.1, 0.5, f)                                                           # 下巴
        return mix(BLACK, WHITE, max(blaze, muzzle, chin))
    # 前腳
    for c in PAWS:
        if (p - c).length < 0.0045 and p.y < -0.0095: return WHITE
    # 尾巴（中段一圈白）
    td, ta = tail_param(p)
    if td < 0.0042 and p.z < 0.0068: return BLACK   # 尾巴整條黑色
    # 身體：俯視座標（以身體中心）＋高度
    bx, by = (x - BX) / BA, (y - BY) / BB; hz = z / (BC + 0.0024)
    ang = math.atan2(by, bx); rr = math.hypot(bx, by)
    w = 0.0
    w = max(w, sm(0.62, 0.78, rr) * sm(1.75, 2.15, abs(ang)) * (1 - sm(0.55, 0.75, hz)))             # 左側外緣一道寬寬的白弧
    band_r = math.hypot(bx + 0.05, by + 0.2)                                                          # 白帶：從左下彎進背中央
    w = max(w, (1 - sm(0.1, 0.17, abs(band_r - 0.58))) * sm(-2.9, -2.3, ang if ang < 1.0 else ang - 6.283) * sm(0.1, 0.3, hz))
    w = max(w, (1 - sm(0.45, 0.7, math.hypot((bx - 0.25) / 0.7, (by + 0.55) / 0.35))) * (1 - sm(0.45, 0.65, hz)))   # 頭前面的胸口白
    return mix(BLACK, WHITE, w)

me = cat.data; pos, nrm, cols, idx = [], [], [], []
for v in me.vertices:
    p = Vector((v.co.x / CM, v.co.y / CM, v.co.z / CM)); n = v.normal.copy()
    pos.append(p); nrm.append(n); cols.append(color_at(p, n))
for poly in me.polygons: idx.extend(poly.vertices[:3])
out = bytearray(struct.pack('<II', len(pos), len(idx)))
out += struct.pack('<%df' % (len(pos) * 3), *[c for t in pos for c in t])
out += struct.pack('<%df' % (len(nrm) * 3), *[c for t in nrm for c in t])
out += struct.pack('<%df' % (len(cols) * 3), *[c for t in cols for c in t])
out += struct.pack('<%dI' % len(idx), *idx)
open(OUT, 'wb').write(out); print('CAT verts', len(pos), 'tris', len(idx) // 3, 'bytes', len(out))
