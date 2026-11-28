# 草原的石頭：Poly Haven「rock_moss_set_02」（CC0，https://polyhaven.com/a/rock_moss_set_02）
# 讀 1k 的 glTF，每顆石頭移到原點、減面到約 700 個三角形，寫成 rocks.bin（自訂的簡單格式，草原直接讀）
# 用法：/Applications/Blender.app/Contents/MacOS/Blender -b -P models/rocks/make_rocks.py -- 來源.gltf
# rocks.bin：Uint32 顆數；每顆：Uint32 頂點數、索引數，Float32 位置×3、法線×3、UV×2，Uint16 索引（補齊到 4 位元組）
import bpy, bmesh, struct, sys, os
SRC = sys.argv[sys.argv.index('--') + 1]; OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'rocks.bin'); TRIS = 700
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=SRC)
out = bytearray(); obs = sorted([o for o in bpy.context.scene.objects if o.type == 'MESH'], key=lambda o: o.name); out += struct.pack('<I', len(obs))
for ob in obs:
    ob.location = (0, 0, 0); bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    nf = len(ob.data.polygons); md = ob.modifiers.new('d', 'DECIMATE'); md.ratio = min(1, TRIS / nf); md.use_collapse_triangulate = True; bpy.ops.object.modifier_apply(modifier='d')
    me = ob.data; bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); me.update()
    ul = me.uv_layers.active.data; key, pos, nrm, uvs, idx = {}, [], [], [], []
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index; uv = tuple(round(c, 5) for c in ul[li].uv); k = (vi, uv)
            if k not in key:
                key[k] = len(pos); v = me.vertices[vi]; pos.append((v.co.x, v.co.z, -v.co.y)); n = v.normal; nrm.append((n.x, n.z, -n.y)); uvs.append((uv[0], 1 - uv[1]))   # Blender 的 z 朝上 → 網頁的 y 朝上
            idx.append(key[k])
    out += struct.pack('<II', len(pos), len(idx))
    for arr in (pos, nrm, uvs): out += struct.pack('<%df' % (len(arr) * len(arr[0])), *[c for t in arr for c in t])
    out += struct.pack('<%dH' % len(idx), *idx)
    while len(out) % 4: out += b'\0'
    print(ob.name, len(pos), len(idx) // 3)
open(OUT, 'wb').write(out); print('bytes', len(out))
