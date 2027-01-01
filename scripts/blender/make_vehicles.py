# make_vehicles.py — Blender(bpy)로 가벼운 차량과 거리 시설 GLB를 절차적으로 만든다.
# 실행: PYTHONPATH=<bpy 를 설치한 폴더> python3 make_vehicles.py [출력 폴더=./models]
# 준비: pip install --target <폴더> bpy   (약 1 GB)
#
# 만드는 방법(차량)
#   1) 차 길이 방향(z)으로 단면 고리(반쪽 8점 → 좌우 대칭 14점)를 세워 이어 붙인다(로프트). 지붕선(top)·어깨선(belt)이 실루엣을 정한다.
#   2) 서브디비전 1단계로 둥글린 뒤, 목표 치수(L·W·H)에 맞게 다시 늘린다.
#   3) 바퀴 자리에 원기둥을 불리언으로 파서 휠 아치/휠하우스를 만든다.
#   4) 전조등·후미등·그릴·번호판·문 틈은 차체 표면에 광선을 쏘아 살짝 띄워 붙이는 "판(데칼)"으로 만든다(삼각형이 적게 든다).
#   5) 정점마다 반구 방향으로 광선을 쏘아 구석 음영(AO)을 계산해 정점 색에 넣는다(차체 아래·휠하우스가 어두워진다).
# 좌표: 게임과 같다. x 오른쪽(+x가 왼쪽 바퀴 쪽), y 위, z 앞(정면 +z), 단위 m, 원점은 바닥 중앙. 내보낼 때 축 변환을 하지 않는다(export_yup=False).
# 재질 이름(게임 쪽 vehmodels.js가 이름으로 찾아 바꾼다): Body(도색) · Glass · Trim(정점 색으로 검정/흰색/은색) · head · tail · sign · Wheel
#   거리 시설: Metal(정점 색) · Glass · lamp · red · yellow · green · Leaf · Bark
import bpy, bmesh, math, os, sys, random
from mathutils import Vector
from mathutils.bvhtree import BVHTree

OUT = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('-') else os.path.join(os.getcwd(), 'models')

# ── 수치 표 ─────────────────────────────────────────────────────────────
# L 길이 · W 너비 · H 높이 · clear 바닥 간격 · wr/ww 바퀴 반지름/폭 · axles 앞·뒤 축 z
# top 지붕선 [(z, y)…] (뒤→앞) · belt 어깨선 높이(뒤, 앞) · ws/rg 앞유리/뒷유리 z 범위 · side 옆유리 z 범위 · pillars 기둥 z
# rail 지붕 가장자리 너비 비율 · drop 지붕 가장자리가 지붕선보다 낮은 정도 · tip 앞뒤 끝 고리의 축소 비율(x, y) · taper 평면에서 앞뒤가 좁아지는 정도
# hl/tl 전조등/후미등 (x0, x1, y0, y1) (x는 반너비 비율) · grille/intake 그릴/하단 흡기구 y 범위 · plate 번호판 y(앞, 뒤) · seams 문 틈 z · handles 손잡이 z
CARS = {
    'sedan': dict(L=4.90, W=1.86, H=1.46, clear=0.18, wr=0.33, ww=0.22, axles=(1.47, -1.40),
                  top=[(-2.45, .90), (-2.36, 1.03), (-1.95, 1.08), (-1.55, 1.09), (-0.85, 1.43), (-0.2, 1.46), (0.35, 1.44), (1.15, 1.05), (1.6, 1.01), (2.0, .96), (2.34, .87), (2.45, .74)],
                  belt=(1.00, 0.95), ws=(0.35, 1.15), rg=(-1.55, -0.85), side=(-1.25, 0.85), pillars=[-0.2],
                  hl=(.44, .88, .62, .77), tl=(.42, .88, .80, .95), grille=(.50, .73), intake=(.25, .37), plate=(.38, .50), seams=[1.02, -0.2, -0.97], handles=[-0.08, -0.86]),
    'suv': dict(L=4.70, W=1.89, H=1.69, clear=0.23, wr=0.37, ww=0.24, axles=(1.42, -1.33),
                top=[(-2.35, 1.0), (-2.27, 1.16), (-2.05, 1.24), (-1.6, 1.64), (-0.6, 1.69), (0.4, 1.66), (1.12, 1.22), (1.6, 1.18), (1.95, 1.14), (2.25, 1.05), (2.35, .90)],
                belt=(1.19, 1.13), ws=(0.4, 1.12), rg=(-2.05, -1.6), side=(-1.85, 0.85), pillars=[-0.2, -1.2],
                hl=(.46, .88, .82, .96), tl=(.55, .88, .94, 1.14), grille=(.62, .93), intake=(.30, .46), plate=(.47, .59), seams=[1.0, -0.2, -0.92], handles=[-0.08, -0.82], rails=(-1.5, 0.3), clad=True),
    'hatch': dict(L=4.00, W=1.72, H=1.50, clear=0.17, wr=0.30, ww=0.20, axles=(1.22, -1.20),
                  top=[(-2.0, .92), (-1.92, 1.06), (-1.75, 1.12), (-1.3, 1.46), (-0.5, 1.50), (0.3, 1.47), (1.0, 1.06), (1.4, 1.02), (1.68, .97), (1.91, .88), (2.0, .74)],
                  belt=(1.06, 0.98), ws=(0.3, 1.0), rg=(-1.75, -1.3), side=(-1.55, 0.72), pillars=[-0.15, -1.08],
                  hl=(.46, .88, .66, .80), tl=(.58, .88, .82, 1.02), grille=(.52, .74), intake=(.24, .36), plate=(.38, .50), seams=[0.86, -0.15, -0.78], handles=[-0.03, -0.68]),
}
CARS['taxi'] = dict(CARS['sedan'], sign=True)
BUS = dict(L=11.0, W=2.50, H=3.05, clear=0.33, wr=0.50, ww=0.30, axles=(2.95, -2.35),
           top=[(-5.5, 2.92), (-5.4, 3.05), (-5.15, 3.05), (-4.9, 3.05), (4.9, 3.05), (5.15, 3.05), (5.4, 3.05), (5.5, 2.92)],
           belt=(1.38, 1.38), ws=None, rg=None, side=(-4.9, 4.9), pillars=[-3.5, -2.05, -0.6, 0.85, 2.3, 3.75],
           rail=0.95, drop=0.36, tip=(0.96, 0.95), taper=0.02, sill=0.9, tipcrease=0.5, crease=0.75)
VAN = dict(L=5.10, W=1.74, H=1.97, clear=0.30, wr=0.31, ww=0.20, axles=(1.80, -1.35), z0=0.68, z1=2.55,
           top=[(0.68, 1.93), (0.76, 1.97), (1.25, 1.97), (1.72, 1.94), (2.34, 1.16), (2.47, 1.02), (2.55, 0.80)],
           belt=(1.14, 1.14), ws=(1.72, 2.34), rg=None, side=(1.0, 2.1), pillars=[], tip=(1.0, 1.0, 0.86, 0.8), taper=0.05, rail=0.86, sill=0.8,
           box=(-2.55, 0.60, 0.80, 2.56, 0.88))          # 탑(화물칸): z0, z1, y0, y1, 반너비
ARCH = 0.055                                             # 휠 아치가 바퀴보다 큰 정도(m)
DECAL = 0.02                                             # 판(데칼)을 차체에서 띄우는 거리(m)
AO_RAYS, AO_DIST, AO_MIN = 28, 1.3, 0.28                 # 구석 음영: 광선 수, 최대 거리, 가장 어두운 밝기
LOD_TRIS = 620                                           # 먼 거리용 단순 모델의 차체 삼각형 목표
WHEEL_SEG = 15                                           # 바퀴 둘레 분할(3의 배수: 바큇살 5개)
# 정점 색(선형 값). Trim/Metal 재질은 흰색 바탕에 이 색이 곱해진다.
C_DARK, C_WHITE, C_SILVER, C_TIRE = (0.02, 0.02, 0.024), (0.82, 0.82, 0.8), (0.42, 0.44, 0.46), (0.012, 0.012, 0.014)
C_BAR = (0.16, 0.165, 0.175)                             # 그릴 가로살(어두운 은색)
MI = {'Body': 0, 'Glass': 1, 'Trim': 2, 'head': 3, 'tail': 4, 'sign': 5}

lerp = lambda a, b, t: a + (b - a) * t
def sstep(t): t = max(0.0, min(1.0, t)); return t * t * (3 - 2 * t)
def poly(pts, z):
    if z <= pts[0][0]: return pts[0][1]
    for (a, ya), (b, yb) in zip(pts, pts[1:]):
        if z <= b: return lerp(ya, yb, (z - a) / (b - a))
    return pts[-1][1]
def lin(c): return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)      # sRGB → 선형
def hexc(h): return lin(((h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255))

# ── 재질 ────────────────────────────────────────────────────────────────
def material(name, col=(0.8, 0.8, 0.8), metal=0.0, rough=0.5, emit=None, strength=1.0, alpha=1.0):
    m = bpy.data.materials.get(name)
    if m: return m                                        # 같은 파일 안에서는 같은 이름 = 같은 재질. 파일을 넘어 남지 않게 reset() 이 재질을 지운다
    m = bpy.data.materials.new(name)
    try: m.use_nodes = True
    except Exception: pass
    nt = m.node_tree; b = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if b is None:
        b = nt.nodes.new('ShaderNodeBsdfPrincipled'); o = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None) or nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(b.outputs[0], o.inputs[0])
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
    if emit: b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = strength
    if alpha < 1: b.inputs['Alpha'].default_value = alpha; m.blend_method = 'BLEND' if hasattr(m, 'blend_method') else None
    return m
def car_materials():
    return [material('Body', hexc(0xd8dade), 0.5, 0.35), material('Glass', (0.01, 0.014, 0.02), 0.9, 0.08), material('Trim', (1, 1, 1), 0.0, 0.6),
            material('head', hexc(0xdfe4ea), 0, 0.2, hexc(0xffe9a0), 1.2), material('tail', hexc(0xb01020), 0, 0.3, hexc(0xff1f33), 1.0), material('sign', hexc(0xfff06a), 0, 0.4, hexc(0xffe040), 0.8)]

# ── bmesh 도구 ──────────────────────────────────────────────────────────
def col_layer(bm): return bm.loops.layers.float_color.get('Color') or bm.loops.layers.float_color.new('Color')
def paint(bm, f, c):
    cl = col_layer(bm)
    for l in f.loops: l[cl] = (*c, 1)
def face(bm, vs, mi, c):
    try: f = bm.faces.new(vs)
    except ValueError: return None
    f.material_index = mi; paint(bm, f, c); return f
def box(bm, x0, x1, y0, y1, z0, z1, mi, c, taper=0.0):
    # 직육면체. taper는 윗면을 안쪽으로 줄이는 양(m)
    t = taper; v = [bm.verts.new(p) for p in [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), (x0 + t, y1, z0 + t), (x1 - t, y1, z0 + t), (x1 - t, y1, z1 - t), (x0 + t, y1, z1 - t)]]
    for q in [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]: face(bm, [v[i] for i in q], mi, c)
def tube(bm, pts, radii, seg, mi, c, cap=(True, True), squash=1.0):
    # 꺾은선 pts를 따라 seg각형 단면을 훑어 만든 관. radii는 점마다의 반지름
    pts = [Vector(p) for p in pts]; rings = []
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        up = Vector((1, 0, 0)) if abs(d.y) > 0.9 else Vector((0, 1, 0))
        u = up.cross(d).normalized(); v = d.cross(u); r = radii[i] if isinstance(radii, (list, tuple)) else radii
        rings.append([bm.verts.new(p + (u * math.cos(a) + v * math.sin(a) * squash) * r) for a in [2 * math.pi * k / seg for k in range(seg)]])
    for a, b in zip(rings, rings[1:]):
        for k in range(seg): face(bm, [a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]], mi, c)
    if cap[0]: face(bm, rings[0][::-1], mi, c)
    if cap[1]: face(bm, rings[-1], mi, c)
def blob(bm, center, scale, sub, mi, c, rng, noise=0.18, cut=None):
    # 울퉁불퉁한 덩어리(잎 뭉치, 관목). cut이 있으면 그 높이 아래의 점을 눌러 바닥을 평평하게 한다
    tmp = bmesh.new(); bmesh.ops.create_icosphere(tmp, subdivisions=sub, radius=1.0)
    vs = []
    for v in tmp.verts:
        k = 1 + (rng.random() - 0.5) * 2 * noise; p = Vector((v.co.x * scale[0] * k, v.co.y * scale[1] * k, v.co.z * scale[2] * k)) + Vector(center)
        if cut is not None and p.y < cut: p.y = cut
        vs.append(bm.verts.new(p))
    for f in tmp.faces: face(bm, [vs[v.index] for v in f.verts], mi, c)
    tmp.free()
def finish(bm, name, mats, sharp=40, flat=False):
    # bmesh → 메시 오브젝트. 삼각형으로 나누고, 매끈한 음영 + 각도 기준 날카로운 모서리를 준다
    bmesh.ops.triangulate(bm, faces=bm.faces[:]); me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in mats: me.materials.append(m)
    if flat: me.shade_flat()
    else: me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(sharp))
    ca = me.color_attributes.get('Color')
    if ca: me.color_attributes.active_color = ca; me.color_attributes.render_color_index = list(me.color_attributes).index(ca)
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); return ob
def evaluated(ob):
    dg = bpy.context.evaluated_depsgraph_get(); dg.update(); return bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
def hemi(n):
    out = []
    for i in range(n):
        y = math.sqrt(1 - (i + 0.5) / n); r = math.sqrt(1 - y * y); a = i * 2.39996323; out.append((r * math.cos(a), y, r * math.sin(a)))
    return out
HEMI = hemi(AO_RAYS)
def bake_ao(bm, skip=(), extra=None, lo=AO_MIN, dist=AO_DIST, ground=True):
    # 정점마다 법선 주위 반구로 광선을 쏴서 막힌 비율만큼 정점 색을 어둡게 한다. extra = 추가로 가리는 물체(바퀴 등)의 (점, 면) 목록
    bm.verts.ensure_lookup_table(); bm.faces.ensure_lookup_table(); bm.verts.index_update(); bm.normal_update()
    vs = [v.co.copy() for v in bm.verts]; fs = [[v.index for v in f.verts] for f in bm.faces]
    if extra:
        for ev, ef in extra: o = len(vs); vs += ev; fs += [[i + o for i in f] for f in ef]
    bvh = BVHTree.FromPolygons(vs, fs); cl = col_layer(bm); ao = {}
    for v in bm.verts:
        n = v.normal if v.normal.length > 0.5 else Vector((0, 1, 0)); t = Vector((1, 0, 0)) if abs(n.y) > 0.9 else Vector((0, 1, 0))
        u = t.cross(n).normalized(); w = n.cross(u); o = v.co + n * 0.03; hit = 0
        for hx, hy, hz in HEMI:
            d = u * hx + n * hy + w * hz
            if ground and d.y < -1e-4 and -o.y / d.y < dist: hit += 1; continue
            if bvh.ray_cast(o, d, dist)[0] is not None: hit += 1
        ao[v.index] = lerp(lo, 1.0, (1 - hit / len(HEMI)) ** 0.9)
    for f in bm.faces:
        if f.material_index in skip: continue
        for l in f.loops: c = l[cl]; k = ao[l.vert.index]; l[cl] = (c[0] * k, c[1] * k, c[2] * k, 1)

# ── 차체 로프트 ─────────────────────────────────────────────────────────
def ring(S, z, tip=None):
    L, hw = S['L'], S['W'] / 2; z0, z1 = S.get('z0', -L / 2), S.get('z1', L / 2)
    top = poly(S['top'], z); bl = min(top - 0.03, lerp(S['belt'][0], S['belt'][1], (z - z0) / (z1 - z0))); g = sstep((top - bl - 0.03) / 0.25)
    e = min(z - z0, z1 - z); w = hw * (1 - S.get('taper', 0.08) * (1 - sstep(e / 0.8)) ** 2)
    bot = S['clear'] + 0.10 * (1 - sstep(e / 0.6)); rail = S.get('rail', 0.74); drop = S.get('drop', 0.05)
    p = [(0, bot), (S.get('sill', 0.72) * w, bot), (w, bot + 0.14), (w, (bot + bl) / 2 + 0.05), (0.975 * w, bl),
         (lerp(0.86, rail, g) * w, top - lerp(0.03, drop, g)), (lerp(0.5, 0.42 if rail < 0.8 else 0.55, g) * w, top), (0, top + 0.015)]
    if tip:
        t = S.get('tip', (0.9, 0.86)); sx, sy = (t[0], t[1]) if tip == 'r' or len(t) < 4 else (t[2], t[3]); yc = (bot + top) / 2
        p = [(x * sx, yc + (y - yc) * sy) for x, y in p]
    return p, g
def loft(S):
    zs = set(z for z, _ in S['top'])
    for k in ('ws', 'rg', 'side'):
        if S.get(k): zs.update(S[k])
    for pz in S['pillars']: zs.update((pz - 0.05, pz + 0.05))
    zs = sorted(zs); out = [zs[0]]
    for z in zs[1:]:
        if z - out[-1] > 0.02: out.append(z)
    zs = out; bm = bmesh.new(); cr = bm.edges.layers.float.new('crease_edge'); rings = []; gs = []
    for i, z in enumerate(zs):
        half, g = ring(S, z, 'r' if i == 0 else 'f' if i == len(zs) - 1 else None); gs.append(g)
        rings.append([bm.verts.new((x, y, z)) for x, y in half + [(-x, y) for x, y in half[-2:0:-1]]])
    inr = lambda r, z: r and r[0] - 1e-6 <= z <= r[1] + 1e-6
    for i in range(len(zs) - 1):
        zm = (zs[i] + zs[i + 1]) / 2; cab = min(gs[i], gs[i + 1]) > 0.02 or max(gs[i], gs[i + 1]) > 0.9
        for k in range(14):
            f = bm.faces.new((rings[i][k], rings[i][(k + 1) % 14], rings[i + 1][(k + 1) % 14], rings[i + 1][k])); ks = k if k < 7 else 13 - k
            pil = any(abs(zm - pz) < 0.05 for pz in S['pillars'])
            if (ks == 4 and inr(S['side'], zm) and not pil and cab) or (ks in (5, 6) and (inr(S.get('ws'), zm) or inr(S.get('rg'), zm))): f.material_index = 1
        for k in (4, 10):                                                     # 어깨선을 살짝 세워 유리 아래 경계가 또렷하게
            e = bm.edges.get((rings[i][k], rings[i + 1][k]))
            if e: e[cr] = S.get('crease', 0.6) if cab else 0.4
        for k in (2, 12):
            e = bm.edges.get((rings[i][k], rings[i + 1][k]))
            if e: e[cr] = S.get('crease', 0.6) * 0.6
    for rg_ in (rings[0], rings[-1]):
        for k in range(14):
            e = bm.edges.get((rg_[k], rg_[(k + 1) % 14]))
            if e: e[cr] = S.get('tipcrease', 0.25)
    bm.faces.new(rings[0]); bm.faces.new(rings[-1][::-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new('loft'); bm.to_mesh(me); bm.free()
    for m in car_materials(): me.materials.append(m)                       # 재질 칸이 있어야 면의 재질 번호가 수정자를 거쳐도 남는다
    ob = bpy.data.objects.new('loft', me); bpy.context.scene.collection.objects.link(ob)
    ob.modifiers.new('s', 'SUBSURF').levels = 1; me2 = evaluated(ob); ob.modifiers.clear(); ob.data = me2
    # 둥글리면 조금 줄어들므로 목표 치수로 다시 늘린다
    L, hw = S['L'], S['W'] / 2; z0, z1 = S.get('z0', -L / 2), S.get('z1', L / 2)
    xs = [v.co.x for v in me2.vertices]; ys = [v.co.y for v in me2.vertices]; zz = [v.co.z for v in me2.vertices]
    for v in me2.vertices:
        v.co.x *= hw / max(xs); v.co.y = lerp(S['clear'], S['H'], (v.co.y - min(ys)) / (max(ys) - min(ys))); v.co.z = lerp(z0, z1, (v.co.z - min(zz)) / (max(zz) - min(zz)))
    return ob
def cut_arches(ob, S):
    # 바퀴 자리를 원기둥으로 판다(바깥쪽에서 0.36 m 깊이까지만 → 휠하우스 안쪽 벽이 남는다)
    hw = S['W'] / 2; rc = S['wr'] + ARCH; bm = bmesh.new(); n = 0
    for za in S['axles']:
        if S.get('box') and za < 0: continue                                  # 탑차 뒷바퀴는 탑 아래에 드러나 있다
        for sx in (1, -1):
            r1 = [bm.verts.new((sx * (hw - S['ww'] - 0.1), S['wr'] + rc * math.sin(a), za + rc * math.cos(a))) for a in [2 * math.pi * k / 20 for k in range(20)]]
            r2 = [bm.verts.new((sx * (hw + 0.4), v.co.y, v.co.z)) for v in r1]
            for k in range(20): bm.faces.new((r1[k], r1[(k + 1) % 20], r2[(k + 1) % 20], r2[k]))
            bm.faces.new(r1); bm.faces.new(r2); n += 1
    if not n: bm.free(); return
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); me = bpy.data.meshes.new('cut'); bm.to_mesh(me); bm.free()
    cu = bpy.data.objects.new('cut', me); bpy.context.scene.collection.objects.link(cu)
    m = ob.modifiers.new('b', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = cu; m.solver = 'EXACT'
    me2 = evaluated(ob); ob.modifiers.clear(); ob.data = me2; bpy.data.objects.remove(cu)

# ── 판(데칼): 평면 사각형을 격자로 나눠 차체 표면에 투영 ─────────────────
def decal(bm, bvh, corners, d, mi, c, nx=2, ny=1, off=DECAL, ridge=0.0, wrap=0.0):
    # wrap>0 이면 쏘는 방향뿐 아니라 닿은 면의 바깥 방향으로도 그만큼 띄운다(굽은 모서리에서 차체가 판을 뚫고 나오지 않게)
    # corners = 사각형 네 꼭짓점(차 바깥의 한 평면 위, 왼아래→오른아래→오른위→왼위), d = 쏘는 방향. ridge>0이면 가운데 줄을 더 띄워 볼록한 띠로 만든다
    d = Vector(d).normalized(); a, b, cc, e = [Vector(p) for p in corners]; grid = []
    for j in range(ny + 1):
        row = []
        for i in range(nx + 1):
            u, v = i / nx, j / ny; p = (a.lerp(b, u)).lerp(e.lerp(cc, u), v); hit = bvh.ray_cast(p, d, 30); h = hit[0]
            k = off + (ridge if 0 < j < ny else 0); row.append(bm.verts.new(h - d * k + (hit[1] if hit[1].dot(d) < 0 else -hit[1]) * wrap) if h is not None else None)
        grid.append(row)
    for j in range(ny):
        for i in range(nx):
            q = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]]
            if None in q: continue
            f = face(bm, q, mi, c)
            if f: f.normal_update(); (f.normal.dot(d) > 0) and f.normal_flip()
def front(bm, bvh, x0, x1, y0, y1, mi, c, s=1, skew=0.0, **k):                 # 앞(s=1)·뒤(s=-1)에서 쏘는 판. skew = 바깥쪽 끝을 위로 올리는 양
    decal(bm, bvh, [(x0, y0, s * 9), (x1, y0 + skew, s * 9), (x1, y1 + skew, s * 9), (x0, y1, s * 9)], (0, 0, -s), mi, c, **k)
def side(bm, bvh, z0, z1, y0, y1, mi, c, s=1, **k):                            # 옆(s=1: +x쪽)에서 쏘는 판
    decal(bm, bvh, [(s * 4, y0, z0), (s * 4, y0, z1), (s * 4, y1, z1), (s * 4, y1, z0)], (-s, 0, 0), mi, c, **k)
def tree_of(bm): bm.faces.ensure_lookup_table(); bm.verts.ensure_lookup_table(); return BVHTree.FromBMesh(bm)

# ── 바퀴 ────────────────────────────────────────────────────────────────
def wheel_mesh(r, w, name):
    # 축이 x인 회전체. 바깥쪽(+x) 면에만 림·바큇살을 넣고 안쪽은 막기만 한다. 오른쪽 바퀴는 노드를 y축으로 180° 돌려 쓴다
    bm = bmesh.new(); n = WHEEL_SEG; prof = [(w / 2 - 0.055, 0.17 * r), (w / 2 - 0.02, 0.62 * r), (w / 2, 0.68 * r), (w * 0.36, r), (-w * 0.36, r), (-w / 2, 0.7 * r)]
    rings = [[bm.verts.new((x, rr * math.cos(2 * math.pi * k / n), rr * math.sin(2 * math.pi * k / n))) for k in range(n)] for x, rr in prof]
    face(bm, rings[0], 0, C_SILVER); face(bm, rings[-1][::-1], 0, C_TIRE)
    for i, (a, b) in enumerate(zip(rings, rings[1:])):
        for k in range(n): face(bm, [a[k], b[k], b[(k + 1) % n], a[(k + 1) % n]], 0, (C_DARK if k % 3 == 0 else C_SILVER) if i == 0 else C_SILVER if i == 1 else C_TIRE)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    vs = [v.co.copy() for v in bm.verts]; fs = [[v.index for v in f.verts] for f in bm.faces]
    ob = finish(bm, name, [material('Wheel', (1, 1, 1), 0.2, 0.6)], sharp=35); return ob, (vs, fs)
def place_wheels(S, wob, occ):
    hw = S['W'] / 2; x = hw - S['ww'] / 2 - 0.03; out = []; extra = []
    for nm, sx, za in [('wheel_fl', 1, S['axles'][0]), ('wheel_fr', -1, S['axles'][0]), ('wheel_rl', 1, S['axles'][1]), ('wheel_rr', -1, S['axles'][1])]:
        o = wob if not out else bpy.data.objects.new(nm, wob.data); o.name = nm
        if out: bpy.context.scene.collection.objects.link(o)
        o.location = (sx * x, S['wr'], za); o.rotation_euler = (0, 0 if sx > 0 else math.pi, 0); out.append(o)
        extra.append(([Vector((sx * v.x + sx * x, v.y + S['wr'], sx * v.z + za)) for v in occ[0]], occ[1]))
    return out, extra

# ── 차량 조립 ───────────────────────────────────────────────────────────
def start_chassis(S):
    ob = loft(S); cut_arches(ob, S); bm = bmesh.new(); bm.from_mesh(ob.data); bpy.data.objects.remove(ob)
    cl = col_layer(bm); hw = S['W'] / 2; rc = S['wr'] + ARCH
    for f in bm.faces:
        paint(bm, f, (1, 1, 1))
        for za in S['axles']:                                                 # 불리언이 만든 휠하우스 안쪽 면은 검은 부품으로
            if all(abs(v.co.x) > hw - S['ww'] - 0.12 and math.hypot(v.co.y - S['wr'], v.co.z - za) < rc + 0.004 for v in f.verts): f.material_index = MI['Trim']; paint(bm, f, C_DARK)
    return bm
def mirror_pair(bm, S, z, y):                                                  # 사이드미러: 둥근 덩어리 + 짧은 받침
    hw = S['W'] / 2
    for s in (1, -1):
        tmp = bmesh.new(); bmesh.ops.create_cube(tmp, size=1); bmesh.ops.subdivide_edges(tmp, edges=tmp.edges[:], cuts=1, use_grid_fill=True)
        vs = []
        for v in tmp.verts:
            p = v.co.normalized().lerp(v.co * 1.6, 0.45); vs.append(bm.verts.new((s * (hw + 0.075 + p.x * 0.07), y + 0.07 + p.y * 0.1, z + p.z * 0.08 - abs(p.x) * 0.0)))
        for f in tmp.faces: face(bm, [vs[v.index] for v in f.verts], MI['Trim'] if f.calc_center_median().z > 0.3 else MI['Body'], C_DARK if f.calc_center_median().z > 0.3 else (1, 1, 1))
        tmp.free(); box(bm, s * (hw - 0.06), s * (hw + 0.05), y, y + 0.04, z - 0.04, z + 0.04, MI['Trim'], C_DARK)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
def car_details(bm, S):
    hw = S['W'] / 2; bl = S['belt']; T = MI['Trim']
    if S.get('sign'): box(bm, -0.2, 0.2, S['H'] - 0.02, S['H'] + 0.13, -0.28, -0.12, MI['sign'], (1, 1, 1), taper=0.025)
    bvh = tree_of(bm); hl, tl = S['hl'], S['tl']
    for s in (1, -1):
        front(bm, bvh, s * (hl[0] * hw - 0.025), s * (hl[1] * hw + 0.02), hl[2] - 0.02, hl[3] + 0.02, T, C_DARK, 1, skew=0.05, nx=10, ny=4, off=0.006, wrap=0.012)       # 전조등 테두리
        front(bm, bvh, s * hl[0] * hw, s * hl[1] * hw, hl[2], hl[3], MI['head'], (1, 1, 1), 1, skew=0.05, nx=10, ny=4, off=0.010, wrap=0.018)
        front(bm, bvh, s * tl[0] * hw, s * tl[1] * hw, tl[2], tl[3], MI['tail'], (1, 1, 1), -1, skew=0.03, nx=8, ny=3, off=0.010, wrap=0.012)
        front(bm, bvh, s * 0.55 * hw, s * 0.9 * hw, S['intake'][0], S['intake'][1] - 0.01, T, C_DARK, 1, nx=2, ny=1)          # 앞 범퍼 양쪽 공기 구멍
        for z in S['seams']: side(bm, bvh, z - 0.008, z + 0.008, S['clear'] + 0.14, lerp(bl[0], bl[1], 0.5) - 0.03, T, C_DARK, s, nx=1, ny=3, off=0.006)
        for z in S['handles']: side(bm, bvh, z - 0.17, z - 0.02, lerp(bl[0], bl[1], 0.5) - 0.12, lerp(bl[0], bl[1], 0.5) - 0.08, T, C_SILVER, s, nx=1, ny=2, off=0.004, ridge=0.022)
        side(bm, bvh, S['axles'][1] + S['wr'] + 0.16, S['axles'][0] - S['wr'] - 0.16, S['clear'] + 0.02, S['clear'] + 0.12, T, C_DARK, s, nx=4, ny=1, off=0.012)   # 옆 하단 몰딩
        if S.get('clad'):                                                     # SUV: 휠 아치 둘레 검은 플라스틱
            for za in S['axles']:
                r0, r1 = S['wr'] + ARCH + 0.005, S['wr'] + ARCH + 0.075; N = 8
                for k in range(N):
                    a0, a1 = math.pi * (k / N * 1.08 - 0.04), math.pi * ((k + 1) / N * 1.08 - 0.04); P = lambda r, a: (s * 4, S['wr'] + r * math.sin(a), za + r * math.cos(a))
                    decal(bm, bvh, [P(r0, a0), P(r0, a1), P(r1, a1), P(r1, a0)], (-s, 0, 0), T, C_DARK, nx=2, ny=2, off=0.012, wrap=0.012)
        if S.get('rails'): decal(bm, bvh, [(s * 0.60 * hw, 4, S['rails'][0]), (s * 0.60 * hw, 4, S['rails'][1]), (s * 0.66 * hw, 4, S['rails'][1]), (s * 0.66 * hw, 4, S['rails'][0])], (0, -1, 0), T, C_SILVER, nx=4, ny=2, off=0.0, ridge=0.05)
    front(bm, bvh, -0.36 * hw, 0.36 * hw, S['grille'][0], S['grille'][1], T, C_DARK, 1, nx=6, ny=2, off=0.012)                 # 그릴
    gy0, gy1 = S['grille'][0] + 0.02, S['grille'][1] - 0.022; n = max(3, round((gy1 - gy0) / 0.038))
    for i in range(n): y = gy0 + (gy1 - gy0) * (i + 0.5) / n; front(bm, bvh, -0.345 * hw, 0.345 * hw, y - 0.007, y + 0.007, T, C_BAR, 1, nx=6, ny=2, off=0.014, ridge=0.016)   # 그릴 가로살
    for sx in (1, -1): front(bm, bvh, sx * 0.348 * hw, sx * 0.372 * hw, S['grille'][0], S['grille'][1], T, C_SILVER, 1, nx=2, ny=4, off=0.014, ridge=0.01)                       # 그릴 양옆 테두리
    front(bm, bvh, -0.40 * hw, 0.40 * hw, S['grille'][1] - 0.012, S['grille'][1] + 0.014, T, C_SILVER, 1, nx=4, ny=2, off=0.012, ridge=0.02)   # 그릴 위 크롬 띠
    front(bm, bvh, -0.5 * hw, 0.5 * hw, S['intake'][0], S['intake'][1], T, C_DARK, 1, nx=4, ny=1)                                  # 하단 흡기구
    front(bm, bvh, -0.26, 0.26, S['plate'][0], S['plate'][1], T, C_WHITE, 1, nx=2, ny=1, off=0.03)                                 # 앞 번호판(글자 없음)
    front(bm, bvh, -0.26, 0.26, tl[2] - 0.16, tl[2] - 0.04, T, C_WHITE, -1, nx=2, ny=1, off=0.03)                                  # 뒤 번호판
    front(bm, bvh, tl[0] * hw * -1, tl[0] * hw, tl[3] - 0.045, tl[3] - 0.015, MI['tail'], (1, 1, 1), -1, nx=4, ny=1)             # 후미등 사이 얇은 띠
    front(bm, bvh, -0.62 * hw, 0.62 * hw, S['clear'] + 0.1, S['clear'] + 0.24, T, C_DARK, -1, nx=4, ny=1)                          # 뒤 범퍼 하단
    mirror_pair(bm, S, S['ws'][1] - 0.12, lerp(bl[0], bl[1], 0.75) - 0.02)
def build_car(kind, S):
    bm = start_chassis(S); car_details(bm, S)
    wob, occ = wheel_mesh(S['wr'], S['ww'], 'wheel'); wheels, extra = place_wheels(S, wob, occ)
    bmesh.ops.triangulate(bm, faces=bm.faces[:]); bake_ao(bm, skip=(MI['Glass'], MI['head'], MI['tail'], MI['sign']), extra=extra)
    ch = finish(bm, 'chassis', car_materials(), sharp=38); return [ch] + wheels + [build_lod(ch, S)]
def build_bus(S):
    bm = start_chassis(S); hw = S['W'] / 2; T = MI['Trim']; G = MI['Glass']; L2 = S['L'] / 2
    box(bm, -0.8, 0.8, S['H'] - 0.02, S['H'] + 0.2, -3.6, -1.2, T, C_WHITE, taper=0.08)                      # 지붕 냉방기
    box(bm, -0.7, 0.7, S['H'] - 0.02, S['H'] + 0.14, 1.0, 3.6, T, C_WHITE, taper=0.08)                       # 지붕 가스통 덮개
    for s in (1, -1):                                                                                           # 큰 거울(앞 모서리에서 내려오는 팔)
        tube(bm, [(s * (hw - 0.05), 2.5, L2 - 0.15), (s * (hw + 0.22), 2.45, L2 + 0.12), (s * (hw + 0.24), 2.2, L2 + 0.14)], 0.02, 4, T, C_DARK)
        box(bm, s * (hw + 0.16), s * (hw + 0.32), 1.75, 2.2, L2 + 0.10, L2 + 0.17, T, C_DARK)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bvh = tree_of(bm)
    front(bm, bvh, -0.84 * hw, 0.84 * hw, 1.28, 2.52, G, (1, 1, 1), 1, nx=18, ny=8, off=0.02)                  # 앞유리
    front(bm, bvh, -0.72 * hw, 0.72 * hw, 2.58, 2.86, T, C_DARK, 1, nx=4, ny=1, off=0.012)                   # 행선지 표시창
    front(bm, bvh, -0.8 * hw, 0.8 * hw, 1.7, 2.6, G, (1, 1, 1), -1, nx=14, ny=6, off=0.02)                   # 뒷유리
    front(bm, bvh, -0.5 * hw, 0.5 * hw, 0.5, 1.05, T, C_DARK, -1, nx=3, ny=1, off=0.012)                     # 엔진 덮개 통풍구
    front(bm, bvh, -0.26, 0.26, 0.62, 0.74, T, C_WHITE, 1, nx=2, ny=1, off=0.03); front(bm, bvh, -0.26, 0.26, 1.15, 1.27, T, C_WHITE, -1, nx=2, ny=1, off=0.03)
    front(bm, bvh, -0.92 * hw, 0.92 * hw, 0.36, 0.56, T, C_DARK, 1, nx=4, ny=1, off=0.014)                   # 앞 범퍼
    for s in (1, -1):
        front(bm, bvh, s * 0.52 * hw, s * 0.9 * hw, 0.74, 0.96, MI['head'], (1, 1, 1), 1, nx=3, ny=1)
        front(bm, bvh, s * 0.74 * hw, s * 0.92 * hw, 1.05, 1.6, MI['tail'], (1, 1, 1), -1, nx=1, ny=3)
        for a, b in [(-L2 + 0.25, S['axles'][1] - 0.75), (S['axles'][1] + 0.75, S['axles'][0] - 0.75), (S['axles'][0] + 0.75, L2 - 0.25)]:
            side(bm, bvh, a, b, 1.10, 1.30, T, C_WHITE, s, nx=3, ny=1, off=0.012)                                 # 창 아래 흰 띠
            side(bm, bvh, a, b, S['clear'] + 0.03, S['clear'] + 0.2, T, C_DARK, s, nx=3, ny=1, off=0.012)         # 하단 치마
    for z0, z1 in [(3.95, 5.0), (-0.75, 0.55)]:                                                                # 승하차문(차 오른쪽 = −x)
        side(bm, bvh, z0, z1, 0.45, 2.62, T, C_DARK, -1, nx=2, ny=4, off=0.014); m = (z0 + z1) / 2
        side(bm, bvh, z0 + 0.07, m - 0.03, 0.62, 2.52, G, (1, 1, 1), -1, nx=1, ny=4, off=0.026); side(bm, bvh, m + 0.03, z1 - 0.07, 0.62, 2.52, G, (1, 1, 1), -1, nx=1, ny=4, off=0.026)
    wob, occ = wheel_mesh(S['wr'], S['ww'], 'wheel'); wheels, extra = place_wheels(S, wob, occ)
    bmesh.ops.triangulate(bm, faces=bm.faces[:]); bake_ao(bm, skip=(G, MI['head'], MI['tail']), extra=extra, dist=2.0)
    ch = finish(bm, 'chassis', car_materials()[:5], sharp=38); return [ch] + wheels + [build_lod(ch, S, 900 if S['L'] > 8 else LOD_TRIS)]
def build_van(S):
    bm = start_chassis(S); hw = S['W'] / 2; T = MI['Trim']; z0, z1, y0, y1, bw = S['box']
    box(bm, -bw, bw, y0, y1, z0, z1, T, C_WHITE)                                                               # 탑(화물칸)
    box(bm, -0.42, 0.42, 0.42, y0, z0 + 0.1, S['z0'] + 0.3, T, C_DARK)                                         # 차대
    box(bm, -bw, bw, 0.42, 0.56, z0 - 0.04, z0 + 0.05, T, C_DARK)                                              # 뒤 범퍼
    for s in (1, -1):
        box(bm, s * (bw - 0.24), s * (bw - 0.02), 0.62, y0 + 0.0, S['axles'][1] - 0.45, S['axles'][1] + 0.45, T, C_DARK)   # 뒷바퀴 흙받이
        box(bm, s * (bw - 0.2), s * (bw - 0.04), 0.5, 0.78, 0.0, 0.55, T, C_DARK)                                # 옆 공구함/연료통
    bvh = tree_of(bm)
    for s in (1, -1):
        front(bm, bvh, s * 0.5 * hw, s * 0.93 * hw, 0.70, 0.88, MI['head'], (1, 1, 1), 1, nx=3, ny=1)
        front(bm, bvh, s * 0.66 * bw, s * 0.93 * bw, y0 + 0.12, y0 + 0.26, MI['tail'], (1, 1, 1), -1, nx=1, ny=1)
        side(bm, bvh, 0.98 - 0.008, 0.98 + 0.008, 0.5, 1.12, T, C_DARK, s, nx=1, ny=2, off=0.006)
        side(bm, bvh, 1.02, 1.17, 1.0, 1.04, T, C_DARK, s, nx=1, ny=2, off=0.004, ridge=0.02)
        side(bm, bvh, z0 + 0.04, z1 - 0.04, y0 + 0.02, y0 + 0.09, T, C_SILVER, s, nx=1, ny=1, off=0.008)        # 탑 아래 알루미늄 테
        side(bm, bvh, z0 + 0.04, z1 - 0.04, y1 - 0.09, y1 - 0.02, T, C_SILVER, s, nx=1, ny=1, off=0.008)
    front(bm, bvh, -0.4 * hw, 0.4 * hw, 0.74, 0.86, T, C_DARK, 1, nx=2, ny=1, off=0.012); front(bm, bvh, -0.85 * hw, 0.85 * hw, 0.36, 0.56, T, C_DARK, 1, nx=4, ny=1, off=0.014)
    front(bm, bvh, -0.26, 0.26, 0.58, 0.70, T, C_WHITE, 1, nx=2, ny=1, off=0.03); front(bm, bvh, -0.26, 0.26, 0.60, 0.72, T, C_WHITE, -1, nx=1, ny=1, off=0.02)
    front(bm, bvh, -0.008, 0.008, y0 + 0.06, y1 - 0.06, T, C_DARK, -1, nx=1, ny=1, off=0.006)                 # 뒷문 가운데 틈
    for x0, x1 in [(-bw + 0.03, -bw + 0.09), (bw - 0.09, bw - 0.03)]: front(bm, bvh, x0, x1, y0 + 0.03, y1 - 0.03, T, C_SILVER, -1, nx=1, ny=1, off=0.008)
    mirror_pair(bm, S, S['ws'][1] - 0.2, 1.3)
    wob, occ = wheel_mesh(S['wr'], S['ww'], 'wheel'); wheels, extra = place_wheels(S, wob, occ)
    bmesh.ops.triangulate(bm, faces=bm.faces[:]); bake_ao(bm, skip=(MI['Glass'], MI['head'], MI['tail']), extra=extra)
    ch = finish(bm, 'chassis', car_materials()[:5], sharp=38); return [ch] + wheels + [build_lod(ch, S, 900 if S['L'] > 8 else LOD_TRIS)]

# ── 먼 거리용 단순 모델(LOD) ────────────────────────────────────────────
def build_lod(chassis, S, target=LOD_TRIS):
    # 차체 메시를 복사해 재질을 둘(Body, Trim)로 줄이고(유리·등·바퀴는 정점 색으로만 표현) 데시메이트로 삼각형을 줄인다
    bm = bmesh.new(); bm.from_mesh(chassis.data); cl = col_layer(bm); T = MI['Trim']
    flat = {MI['Glass']: (0.012, 0.018, 0.03), MI['head']: hexc(0xe8e2c8), MI['tail']: hexc(0x9a1420), MI['sign']: hexc(0xffe040)}
    small = [f for f in bm.faces if f.material_index == T and f.calc_area() < 0.004]          # 문 틈·손잡이 같은 잔 조각은 뺀다
    bmesh.ops.delete(bm, geom=small, context='FACES')
    for f in bm.faces:
        if f.material_index in flat: paint(bm, f, flat[f.material_index]); f.material_index = T
    n0 = len(bm.faces); me = bpy.data.meshes.new('lod'); bm.to_mesh(me); bm.free()
    for m in car_materials()[:3]: me.materials.append(m)
    ob = bpy.data.objects.new('lod', me); bpy.context.scene.collection.objects.link(ob)
    d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = min(1.0, target / n0); me2 = evaluated(ob); ob.modifiers.clear(); ob.data = me2
    bm = bmesh.new(); bm.from_mesh(me2); hw = S['W'] / 2; x = hw - S['ww'] / 2 - 0.03; n = 8
    for za in S['axles']:                                                                      # 바퀴: 8각 원판(타이어 + 은색 휠)
        for sx in (1, -1):
            xo, xi = sx * (x + S['ww'] / 2), sx * (x - S['ww'] / 2); P = lambda xx, rr, k: (xx, S['wr'] + rr * math.sin(2 * math.pi * k / n), za + rr * math.cos(2 * math.pi * k / n))
            ro = [bm.verts.new(P(xo, S['wr'], k)) for k in range(n)]; ri = [bm.verts.new(P(xi, S['wr'], k)) for k in range(n)]; rh = [bm.verts.new(P(xo + sx * 0.002, S['wr'] * 0.62, k)) for k in range(n)]
            for k in range(n): face(bm, [ro[k], ro[(k + 1) % n], ri[(k + 1) % n], ri[k]], T, C_TIRE)
            face(bm, ro, T, C_TIRE); face(bm, rh, T, C_SILVER)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bpy.data.objects.remove(ob)
    return finish(bm, 'lod', car_materials()[:3], sharp=38)

# ── 거리 시설 ───────────────────────────────────────────────────────────
G_POLE, G_DARKM, G_BLUE, G_WOOD, G_YEL = hexc(0x8b919c), hexc(0x2a2d33), hexc(0x2f6fd0), hexc(0x8b6f52), hexc(0xf2c230)
def prop_mats(): return [material('Metal', (1, 1, 1), 0.1, 0.6), material('Glass', hexc(0x9fd8ff), 0.2, 0.1, alpha=0.35), material('lamp', hexc(0xfff1d0), 0, 0.3, hexc(0xffe9c0), 1.3),
                         material('red', hexc(0xff3b30), 0, 0.3, hexc(0xff3b30), 1.3), material('yellow', hexc(0xffc21a), 0, 0.3, hexc(0xffc21a), 1.3), material('green', hexc(0x21d07a), 0, 0.3, hexc(0x21d07a), 1.3),
                         material('Leaf', (1, 1, 1), 0, 0.9), material('Bark', (1, 1, 1), 0, 0.9)]
PM = {'Metal': 0, 'Glass': 1, 'lamp': 2, 'red': 3, 'yellow': 4, 'green': 5, 'Leaf': 6, 'Bark': 7}
def mk_lamp():
    # 가로등: 기둥은 원점, 팔은 +z로 굽어 2.2 m 지점에 등(기존 street.js 가로등과 같은 방향·높이)
    bm = bmesh.new(); M = PM['Metal']
    tube(bm, [(0, 0, 0), (0, 0.5, 0), (0, 0.55, 0), (0, 7.2, 0)], [0.16, 0.16, 0.11, 0.075], 8, M, G_POLE, cap=(False, False))
    arc = [(0, 7.2 + 0.9 * math.sin(a), 0.9 * (1 - math.cos(a))) for a in [math.pi / 2 * k / 4 for k in range(5)]] + [(0, 8.12, 1.7)]
    tube(bm, arc, [0.075, 0.07, 0.065, 0.06, 0.055, 0.05], 6, M, G_POLE, cap=(False, True))
    box(bm, -0.19, 0.19, 8.02, 8.16, 1.6, 2.75, M, G_DARKM, taper=0.05)
    face(bm, [bm.verts.new(p) for p in [(-0.15, 8.015, 1.75), (0.15, 8.015, 1.75), (0.15, 8.015, 2.68), (-0.15, 8.015, 2.68)]], PM['lamp'], (1, 1, 1))
    bake_ao(bm, skip=(PM['lamp'],), lo=0.5); return finish(bm, 'lamp', prop_mats(), sharp=50)
def mk_signal():
    # 신호등: 기둥은 원점, 가로 팔은 +z로 6 m, 등은 −x를 본다(기존과 같음). 왼쪽부터 빨강·노랑·초록
    bm = bmesh.new(); M = PM['Metal']; col = hexc(0x5d6068)
    tube(bm, [(0, 0, 0), (0, 0.6, 0), (0, 0.65, 0), (0, 6.6, 0)], [0.2, 0.2, 0.14, 0.11], 8, M, col, cap=(False, True))
    tube(bm, [(0, 6.2, 0), (0, 6.3, 3.0), (0, 6.32, 6.1)], [0.09, 0.075, 0.06], 6, M, col, cap=(False, True))
    tube(bm, [(0, 5.0, 0), (0, 6.2, 1.8)], 0.035, 4, M, col, cap=(False, False))
    box(bm, -0.16, 0.16, 5.62, 6.08, 4.3, 6.0, M, G_DARKM)
    for nm, z in [('red', 4.62), ('yellow', 5.15), ('green', 5.68)]:
        vs = [bm.verts.new((-0.165, 5.85 + 0.15 * math.sin(a), z + 0.15 * math.cos(a))) for a in [2 * math.pi * k / 10 for k in range(10)]]
        f = face(bm, vs, PM[nm], (1, 1, 1)); f.normal_update(); (f.normal.x > 0) and f.normal_flip()
        hood = [(-0.165 - dx, 5.85 + 0.17 * math.sin(a), z + 0.17 * math.cos(a)) for a in [math.pi * k / 4 for k in range(5)] for dx in (0, 0.2)]     # 햇빛 가리개
        hv = [bm.verts.new(p) for p in hood]
        for k in range(4): face(bm, [hv[2 * k], hv[2 * k + 1], hv[2 * k + 3], hv[2 * k + 2]], M, G_DARKM)
    box(bm, -0.12, 0.12, 2.55, 3.15, 0.14, 0.34, M, G_DARKM)                                                   # 보행 신호 상자
    bake_ao(bm, skip=(PM['red'], PM['yellow'], PM['green']), lo=0.5); return finish(bm, 'signal', prop_mats(), sharp=50)
def mk_shelter():
    # 버스 정류장: 긴 쪽이 x(5.4 m), 뒷벽은 −z, 열린 쪽은 +z, 노선 안내판은 x=+3.3(기존과 같음)
    bm = bmesh.new(); M = PM['Metal']
    for i in range(4):                                                                                          # 살짝 휜 지붕
        za, zb = -0.95 + i * 0.5, -0.95 + (i + 1) * 0.5; ya, yb = 2.52 + 0.10 * math.sin(i / 4 * math.pi), 2.52 + 0.10 * math.sin((i + 1) / 4 * math.pi)
        v = [bm.verts.new(p) for p in [(-2.8, ya, za), (2.8, ya, za), (2.8, yb, zb), (-2.8, yb, zb), (-2.8, ya + 0.07, za), (2.8, ya + 0.07, za), (2.8, yb + 0.07, zb), (-2.8, yb + 0.07, zb)]]
        # 면을 감는 방향은 box() 와 같게 한다(바깥에서 볼 때 반시계). 예전에는 여섯 면이 모두 거꾸로여서 지붕이 통째로 안팎이 뒤집혀 있었다(check_glb.py 가 잡는다)
        for q in [(0, 1, 2, 3), (7, 6, 5, 4), (3, 7, 4, 0), (1, 5, 6, 2)] + ([(0, 4, 5, 1)] if i == 0 else []) + ([(2, 6, 7, 3)] if i == 3 else []): face(bm, [v[k] for k in q], M, hexc(0xdfe3e8) if q in [(0, 1, 2, 3), (7, 6, 5, 4)] else G_BLUE)
    for px in (-2.6, 0, 2.6): tube(bm, [(px, 0, -0.78), (px, 2.55, -0.78)], 0.05, 6, M, G_POLE, cap=(False, False))
    for px in (-2.6, 2.6): tube(bm, [(px, 0, 0.7), (px, 2.6, 0.7)], 0.04, 6, M, G_POLE, cap=(False, False))
    box(bm, -2.55, 2.55, 0.35, 2.3, -0.80, -0.76, PM['Glass'], (1, 1, 1)); box(bm, -2.62, -2.58, 0.35, 2.3, -0.74, 0.3, PM['Glass'], (1, 1, 1))
    box(bm, -2.6, 2.6, 0.28, 0.35, -0.82, -0.74, M, G_POLE); box(bm, -2.6, 2.6, 2.3, 2.37, -0.82, -0.74, M, G_POLE)
    box(bm, -1.5, 1.5, 0.44, 0.5, -0.62, -0.2, M, G_WOOD)                                                      # 벤치
    for px in (-1.3, 1.3): box(bm, px - 0.03, px + 0.03, 0, 0.44, -0.55, -0.27, M, G_DARKM)
    box(bm, 2.98, 3.62, 0.0, 2.5, -0.06, 0.06, M, G_BLUE)                                                      # 노선 안내판(글자 없는 흰 판)
    for s in (1, -1): face(bm, [bm.verts.new((x, y, s * 0.065)) for x, y in ([(3.04, 0.9), (3.56, 0.9), (3.56, 2.05), (3.04, 2.05)] if s > 0 else [(3.56, 0.9), (3.04, 0.9), (3.04, 2.05), (3.56, 2.05)])], M, C_WHITE)
    bake_ao(bm, skip=(PM['Glass'],), lo=0.45); return finish(bm, 'shelter', prop_mats(), sharp=40)
def mk_bollard():
    bm = bmesh.new(); M = PM['Metal']; n = 10; prof = [(0.0, 0.1), (0.52, 0.09), (0.52, 0.092), (0.64, 0.092), (0.64, 0.09), (0.84, 0.09), (0.9, 0.06)]
    rings = [[bm.verts.new((r * math.cos(2 * math.pi * k / n), y, r * math.sin(2 * math.pi * k / n))) for k in range(n)] for y, r in prof]
    for i, (a, b) in enumerate(zip(rings, rings[1:])):
        if i in (1, 3): continue
        for k in range(n): face(bm, [a[k], b[k], b[(k + 1) % n], a[(k + 1) % n]], M, G_YEL if i == 2 else hexc(0x4a4e56))
    for a, b in ((rings[1], rings[2]), (rings[3], rings[4])):
        for k in range(n): a[k].co = b[k].co                                   # 띠 경계는 같은 자리(색만 끊긴다)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5); face(bm, [v for v in bm.verts if abs(v.co.y - 0.9) < 1e-4], M, hexc(0x4a4e56))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bake_ao(bm, lo=0.5); return finish(bm, 'bollard', prop_mats(), sharp=45)
def mk_ginkgo(name, h, w, nblob, seed):
    # 은행나무: 곧은 줄기 + 위로 뻗는 가지 + 잎 덩어리 여러 개(위로 갈수록 좁아지는 긴 달걀꼴 수관)
    rng = random.Random(seed); bm = bmesh.new(); B, Lf = PM['Bark'], PM['Leaf']; bark = hexc(0x6b5644)
    tube(bm, [(0, 0, 0), (0.03, h * 0.22, 0.02), (-0.02, h * 0.5, 0.03), (0.0, h * 0.8, 0)], [0.2 * w / 3.6 + 0.08, 0.15 * w / 3.6 + 0.06, 0.09, 0.04], 6, B, bark, cap=(False, True))
    cen = []
    for i in range(nblob):
        t = i / (nblob - 1); y = lerp(h * 0.42, h * 0.88, t); rad = w / 2 * (0.95 - 0.55 * t) * (0.9 + rng.random() * 0.25); a = i * 2.4 + rng.random(); off = w * 0.26 * (1 - t)
        cen.append(((math.cos(a) * off, y, math.sin(a) * off), rad))
    for (c, rad) in cen:
        blob(bm, c, (rad, rad * (1.05 + rng.random() * 0.3), rad), 2, Lf, tuple(0.82 + rng.random() * 0.18 for _ in range(1)) * 3, rng, noise=0.2)
    for (c, rad) in cen[:3]: tube(bm, [(0, c[1] - rad * 1.3, 0), (c[0] * 0.8, c[1] - rad * 0.3, c[2] * 0.8)], [0.07, 0.035], 4, B, bark, cap=(False, False))
    bake_ao(bm, lo=0.38, dist=1.6, ground=False); return finish(bm, name, prop_mats(), flat=True)
def mk_pine():
    # 다듬은 소나무: 굽은 줄기 + 층층이 납작한 잎 판
    rng = random.Random(7); bm = bmesh.new(); B, Lf = PM['Bark'], PM['Leaf']; bark = hexc(0x6a4634)
    tube(bm, [(0, 0, 0), (0.18, 0.9, 0.05), (-0.1, 1.8, -0.05), (0.12, 2.6, 0.08), (0.0, 3.1, 0)], [0.15, 0.12, 0.1, 0.07, 0.04], 5, B, bark, cap=(False, True))
    pads = [((0.05, 3.15, 0.0), 0.95), ((0.85, 2.45, 0.25), 0.75), ((-0.75, 2.2, -0.35), 0.72), ((-0.2, 2.65, 0.7), 0.6), ((0.35, 1.75, -0.65), 0.55)]
    for c, r in pads:
        blob(bm, c, (r, r * 0.36, r), 2, Lf, (0.85 + rng.random() * 0.15,) * 3, rng, noise=0.14, cut=c[1] - r * 0.12)
        tube(bm, [(0.05, c[1] - 0.45, 0), (c[0] * 0.9, c[1] - 0.05, c[2] * 0.9)], [0.05, 0.03], 4, B, bark, cap=(False, False))
    bake_ao(bm, lo=0.4, dist=1.2, ground=False); return finish(bm, 'pine', prop_mats(), flat=True)
def mk_fir():
    # 전나무: 곧은 줄기 + 아래로 갈수록 넓어지는 원뿔 층 6단(층마다 조금씩 돌려 놓는다)
    rng = random.Random(5); bm = bmesh.new(); B, Lf = PM['Bark'], PM['Leaf']; bark = hexc(0x4f3a2c); h = 8.2
    tube(bm, [(0, 0, 0), (0, h * 0.5, 0), (0, h * 0.93, 0)], [0.17, 0.1, 0.03], 6, B, bark, cap=(False, True))
    n = 6
    for i in range(n):
        t = i / (n - 1); y0 = lerp(1.15, h * 0.72, t); r = lerp(1.75, 0.55, t) * (0.94 + rng.random() * 0.12); hh = lerp(2.3, 2.0, t); c = (0.8 + rng.random() * 0.2,) * 3
        tube(bm, [(0, y0, 0), (0, y0 + hh * 0.45, 0), (0, y0 + hh, 0)], [r, r * 0.5, 0.03], 9, Lf, c, cap=(True, True))
    bake_ao(bm, lo=0.4, dist=1.4, ground=False); return finish(bm, 'fir', prop_mats(), flat=True)
def mk_shrub():
    rng = random.Random(3); bm = bmesh.new(); blob(bm, (0, 0.34, 0), (0.62, 0.42, 0.62), 2, PM['Leaf'], (1, 1, 1), rng, noise=0.16, cut=0.0)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(v.co.y < 1e-4 for v in f.verts)], context='FACES'); bake_ao(bm, lo=0.4, dist=0.8); return finish(bm, 'shrub', prop_mats(), flat=True)
def mk_hedge():
    # 낮은 생울타리(0.9 × 0.8 × 5.2 m, 긴 쪽이 z — 기존 화단 상자와 같은 크기)
    rng = random.Random(5); bm = bmesh.new(); nz = 8; prof = [(0.45, 0.0), (0.47, 0.45), (0.36, 0.74), (0.0, 0.82), (-0.36, 0.74), (-0.47, 0.45), (-0.45, 0.0)]; rings = []
    for i in range(nz + 1):
        z = -2.6 + 5.2 * i / nz; k = 0.8 if i in (0, nz) else 1
        rings.append([bm.verts.new((x * k * (1 + (rng.random() - .5) * .16), y * (1 + (rng.random() - .5) * .14) * (0.92 if i in (0, nz) else 1), z + (rng.random() - .5) * .1)) for x, y in prof])
    for a, b in zip(rings, rings[1:]):
        for k in range(len(prof) - 1): face(bm, [a[k], a[k + 1], b[k + 1], b[k]], PM['Leaf'], (0.86 + rng.random() * 0.14,) * 3)
    face(bm, rings[0][::-1], PM['Leaf'], (0.9,) * 3); face(bm, rings[-1], PM['Leaf'], (0.9,) * 3)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bake_ao(bm, lo=0.4, dist=0.8); return finish(bm, 'hedge', prop_mats(), flat=True)

# ── 내보내기 ────────────────────────────────────────────────────────────
def reset():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    for m in list(bpy.data.meshes): bpy.data.meshes.remove(m)
    for m in list(bpy.data.materials): bpy.data.materials.remove(m)   # 재질도 지운다. 남겨 두면 material() 이 같은 이름의 옛 재질을 돌려준다 → 차량의 불투명한 Glass 가 정류장 유리에 쓰였다(불투명도 1.00)
def tris(obs): return sum(len(o.data.polygons) for o in obs if o.name != 'lod')
def export(name, obs):
    path = os.path.join(OUT, name + '.glb'); bpy.ops.object.select_all(action='DESELECT')
    kw = dict(filepath=path, export_format='GLB', export_yup=False, export_apply=False, export_texcoords=False, export_normals=True, export_animations=False,
              export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True, export_cameras=False, export_lights=False)
    bpy.ops.export_scene.gltf(**kw)
    print('OUT %-12s tris=%5d  %s  %.0f KB' % (name, tris(obs), ' '.join('%s=%d' % (o.name, len(o.data.polygons)) for o in obs if o.name in ('chassis', 'wheel_fl', 'lod', 'lamp')), os.path.getsize(path) / 1024))

def main():
    for _s in (sys.stdout, sys.stderr): hasattr(_s, 'reconfigure') and _s.reconfigure(encoding='utf-8')   # 출력은 UTF-8 로 고정한다. Windows 의 기본 인코딩(cp949 등)에 없는 글자를 찍다가 UnicodeEncodeError 로 멈췄다
    os.makedirs(OUT, exist_ok=True); bpy.ops.wm.read_factory_settings(use_empty=True)
    only = [a[2:] for a in sys.argv if a.startswith('--')]
    for kind, S in CARS.items():
        if only and kind not in only: continue
        reset(); export('car_' + kind, build_car(kind, S))
    if not only or 'bus' in only: reset(); export('car_bus', build_bus(BUS))
    if not only or 'van' in only: reset(); export('car_van', build_van(VAN))
    if not only or 'props' in only:
        reset(); obs = [mk_lamp(), mk_signal(), mk_shelter(), mk_bollard(), mk_ginkgo('ginkgo_a', 6.6, 3.6, 5, 11), mk_ginkgo('ginkgo_b', 5.0, 2.5, 4, 23), mk_pine(), mk_fir(), mk_shrub(), mk_hedge()]
        for o in obs: print('  prop %-9s tris=%d' % (o.name, len(o.data.polygons)))
        export('street_props', obs)
if __name__ == '__main__':            # import 만 해서는 아무것도 지우지 않는다. main() 은 Blender 장면을 비우고 시작한다(read_factory_settings)
    main()
