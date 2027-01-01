# -*- coding: utf-8 -*-
"""건물 부품(GLB) 생성 스크립트 — Blender 5.x (bpy 모듈, 화면 없이 돈다)

실행:  PYTHONPATH=<bpy 를 설치한 폴더> python3 make_buildings.py [결과 폴더=./models] [--still]
준비:  pip install --target <폴더> bpy   (약 1 GB. 시스템 파이썬에 섞지 않으려고 따로 둔다)
결과:  <결과 폴더>/bldg_*.glb   (--still 을 주면 blender_still.png 도 렌더한다. Cycles CPU, 표본 32)

설계 요약
- 일반 건물은 "부품 묶음(kit)"이다. 한 칸(bay) 폭 × 한 층 높이짜리 부품을 로더(buildings.js)가 InstancedMesh로 w×h×d에 맞게 조립한다.
    g*  1층 한 칸          m*  중간층 한 칸(유리가 여기 들어 있어 창마다 불을 켤 수 있다)
    t   난간/코니스 한 칸   vf  세로 부재(기둥·멀리언). 높이 1 m로 만들고 로더가 y로 늘린다
    hb  가로 부재(층 사이 띠·슬래브). 폭 1 m로 만들고 로더가 x로 늘린다
    cg/cm/ct 모서리(1층/중간(늘림)/꼭대기)    *_lo  멀리서 쓰는 단순판
- 창틀·기둥·띠·차양은 전부 실제 지오메트리다. 삼각형을 아끼려고 "늘려 쓰는 부재"에 요철을 몰아 넣었다.
- 구석 음영(AO)은 주변 부품을 3×3칸으로 조립한 상태에서 BVH 레이캐스트로 정점 색(COLOR_0)에 굽는다.
- 재질 이름 규칙(로더가 읽는다):  glass* = 밤에 불 켜지는 창유리,  gls* = 유리색을 따르는 불투명 패널,  *_T = 건물별 벽 색(tint)을 곱하는 면
- 좌표는 three.js 기준(x 오른쪽, y 위, z 바깥쪽)으로 만들고 Blender(z 위)로 돌려서 넣는다. glTF로 내보내면 다시 y 위가 된다.
"""
import bpy, json, math, os, sys
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
_args = [a for a in sys.argv[1:] if not a.startswith('-')]
OUT = os.path.abspath(_args[0]) if _args else os.path.join(os.getcwd(), 'models')
STILL = os.path.join(OUT, 'blender_still.png')

# ── 상수 표 ────────────────────────────────────────────────────────────
AO_RAYS = 40          # 정점(면 모서리)마다 쏘는 광선 수
AO_DIST = 2.6         # 이 거리 안의 가림만 센다 (m)
AO_MIN = 0.32         # 가장 어두운 값
AO_GLASS = 0.45       # 유리에 AO를 얼마나 먹일지 (유리가 지저분해 보이지 않게 약하게)
# 재질: sRGB 색, 금속성, 거칠기
MATS = {
    'glass':    ('#a9b8c0', 0.60, 0.08),   # 창유리 (건물별 유리색을 곱한다)
    'glsp':     ('#6f8288', 0.60, 0.28),   # 스팬드럴(층 사이 불투명 유리)
    'frame':    ('#23272c', 0.30, 0.60),   # 어두운 창틀
    'alu_dark': ('#2e3338', 0.70, 0.45),
    'alu':      ('#b9bec4', 0.80, 0.38),
    'steel':    ('#8b919c', 0.85, 0.32),
    'wall_T':   ('#ffffff', 0.0, 0.92),    # 벽 (tint 곱)
    'wall2_T':  ('#d2d2d2', 0.0, 0.88),    # 벽 보조색 (tint 곱)
    'trim':     ('#d6d4cd', 0.0, 0.85),    # 흰 테두리
    'base':     ('#5a5651', 0.0, 0.70),    # 어두운 걸레받이 돌
    'granite':  ('#a8a297', 0.0, 0.62),
    'granite2': ('#7f7a72', 0.0, 0.66),
    'conc':     ('#a9a69f', 0.0, 0.95),
    'signback': ('#30343b', 0.0, 0.70),
    'blind':    ('#d9d4c6', 0.0, 0.90),
    'awn1':     ('#2f7d5b', 0.0, 0.85), 'awn2': ('#c8452f', 0.0, 0.85), 'awn3': ('#2b4d8c', 0.0, 0.85),
    'wood':     ('#7a4a2c', 0.0, 0.70),
    'roof':     ('#5d6068', 0.0, 0.95),
    'inner':    ('#1c2026', 0.0, 1.00),
    'white':    ('#cfcfca', 0.0, 0.80),
    'tank':     ('#d9c23a', 0.0, 0.70),
    'copper':   ('#4f9a86', 0.2, 0.60),
    'accent':   ('#5d7fa3', 0.0, 0.85),
    'lamp':     ('#f1ecdd', 0.0, 0.50),
    'hedge':    ('#3f7a45', 0.0, 0.95),
    'soffit':   ('#c4c1b9', 0.0, 0.90),
}

def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c]

# ── 메시 빌더 ──────────────────────────────────────────────────────────
class B:
    """면 목록을 모으는 작은 빌더. lo=True 이면 d(세부)가 False가 되어 자잘한 형상을 건너뛴다."""
    def __init__(s, lo=False):
        s.v = []; s.f = []; s.lo = lo; s.d = not lo

    def poly(s, pts, mat, smooth=False):
        i = len(s.v); s.v += [Vector(p) for p in pts]; s.f.append((list(range(i, i + len(pts))), mat, smooth))

    def box(s, x0, x1, y0, y1, z0, z1, mat, faces='FLRTB'):
        P = s.poly
        if 'F' in faces: P([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], mat)
        if 'K' in faces: P([(x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)], mat)
        if 'R' in faces: P([(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)], mat)
        if 'L' in faces: P([(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)], mat)
        if 'T' in faces: P([(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)], mat)
        if 'B' in faces: P([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], mat)

    def cbox(s, x0, x1, y0, y1, z0, z1, mat, c=0.05, faces='FLRTB'):
        """앞쪽 세로 모서리 두 개를 깎은(베벨) 상자."""
        if s.lo: return s.box(x0, x1, y0, y1, z0, z1, mat, faces)
        P = s.poly
        if 'F' in faces:
            P([(x0 + c, y0, z1), (x1 - c, y0, z1), (x1 - c, y1, z1), (x0 + c, y1, z1)], mat)
            P([(x0, y0, z1 - c), (x0 + c, y0, z1), (x0 + c, y1, z1), (x0, y1, z1 - c)], mat)
            P([(x1 - c, y0, z1), (x1, y0, z1 - c), (x1, y1, z1 - c), (x1 - c, y1, z1)], mat)
        if 'R' in faces: P([(x1, y0, z1 - c), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1 - c)], mat)
        if 'L' in faces: P([(x0, y0, z0), (x0, y0, z1 - c), (x0, y1, z1 - c), (x0, y1, z0)], mat)
        if 'T' in faces: P([(x0, y1, z1 - c), (x0 + c, y1, z1), (x1 - c, y1, z1), (x1, y1, z1 - c), (x1, y1, z0), (x0, y1, z0)], mat)
        if 'B' in faces: P([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1 - c), (x1 - c, y0, z1), (x0 + c, y0, z1), (x0, y0, z1 - c)], mat)

    def rect(s, x0, x1, y0, y1, z, mat):
        s.poly([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], mat)

    def cyl(s, cx, cz, r, y0, y1, n, mat, top=True, bot=False, a0=0.0, a1=2 * math.pi, r2=None, mats=None, smooth=True):
        """원기둥(또는 원뿔대·호). mats 를 주면 면마다 재질을 고른다(mats(i))."""
        r2 = r if r2 is None else r2
        full = abs(a1 - a0 - 2 * math.pi) < 1e-6
        ring = lambda rr, y: [(cx + math.sin(a0 + (a1 - a0) * i / n) * rr, y, cz + math.cos(a0 + (a1 - a0) * i / n) * rr) for i in range(n + 1)]
        lo_, hi_ = ring(r, y0), ring(r2, y1)
        for i in range(n):
            m = mats(i) if mats else mat
            s.poly([lo_[i], lo_[i + 1], hi_[i + 1], hi_[i]], m, smooth and not mats)
        if top and r2 > 1e-6: s.poly(hi_[:-1] if full else hi_ + [(cx, y1, cz)], mat)
        if bot: s.poly(list(reversed(lo_[:-1] if full else lo_ + [(cx, y0, cz)])), mat)

    def add(s, other, M=None):
        i = len(s.v); s.v += [(M @ p) if M else p.copy() for p in other.v]
        s.f += [([k + i for k in idx], m, sm) for idx, m, sm in other.f]

    def tris(s):
        return sum(len(f[0]) - 2 for f in s.f)

def T(x=0, y=0, z=0): return Matrix.Translation((x, y, z))
def S(x=1, y=1, z=1): return Matrix.Diagonal((x, y, z, 1))
def RY(a): return Matrix.Rotation(a, 4, 'Y')

# ── AO 굽기 (BVH 레이캐스트 → 면 모서리별 값) ─────────────────────────
def _hemi(n_rays):
    out = []
    for i in range(n_rays):                       # 코사인 가중 반구 (피보나치 배치)
        u = (i + 0.5) / n_rays; r = math.sqrt(u); a = i * 2.399963
        out.append((r * math.cos(a), r * math.sin(a), math.sqrt(1 - u)))
    return out
HEMI = _hemi(AO_RAYS)

def bake_ao(tb, ctx_polys, remap=None):
    """tb: 최종 위치로 옮긴 B. ctx_polys: [(점 목록)] 주변 형상. 반환: 면별 모서리 AO 목록."""
    verts, polys = [], []
    for pts in ctx_polys:
        i = len(verts); verts += pts; polys.append(list(range(i, i + len(pts))))
    bvh = BVHTree.FromPolygons(verts, polys, all_triangles=False, epsilon=0.0)
    res = []
    for idx, mat, sm in tb.f:
        P = [tb.v[i] for i in idx]; c = sum(P, Vector()) / len(P)
        n = Vector()
        for k in range(len(P)): n += (P[k] - c).cross(P[(k + 1) % len(P)] - c)
        if n.length < 1e-12: res.append([1.0] * len(P)); continue
        n.normalize(); t = n.orthogonal().normalized(); bt = n.cross(t)
        row = []; glass = mat.startswith('glass')
        for p in P:
            ao = 1.0
            # 모서리에서 살짝 안쪽·바깥으로 띄워서 쏜다. 표본이 다른 부재 속에 묻혀 있으면(거의 모든 광선이 바로 막힘) 면 중심 쪽으로 더 들어가 다시 잰다.
            for inset in ((0.36, 0.48) if glass else (0.14, 0.3, 0.46)):
                o = p + (c - p) * inset + n * 0.02
                if remap: o = remap(o)
                occ = 0.0; hits = 0; near = 0
                for hx, hy, hz in HEMI:
                    h = bvh.ray_cast(o, t * hx + bt * hy + n * hz, AO_DIST)
                    if h[0] is not None: occ += 1.0 - h[3] / AO_DIST; hits += 1; near += h[3] < 0.3
                ao = 1.0 - occ / AO_RAYS
                if not (hits >= AO_RAYS * 0.9 and near >= AO_RAYS * 0.6): break
            ao = AO_MIN + (1 - AO_MIN) * max(0.0, min(1.0, ao)) ** 1.25
            if glass: ao = 1 - (1 - ao) * AO_GLASS
            row.append(ao)
        res.append(row)
    return res

def polys_of(b, M=None):
    return [[(M @ b.v[i]) if M else b.v[i] for i in idx] for idx, _, _ in b.f]

GROUND = [[Vector((-200, 0, -200)), Vector((-200, 0, 200)), Vector((200, 0, 200)), Vector((200, 0, -200))]]

# ── 공통 부품 함수 ─────────────────────────────────────────────────────
def storefront(b, bw, gh, *, pier=0.3, pier_z=0.1, pier_mat='wall_T', plinth=0.3, glass_z=-0.3, lintel_y=3.6, lintel_top=None,
               lintel_z=0.05, lintel_mat='wall_T', panes=3, door=False, awning=None, canopy=False, glass='glass'):
    """1층 한 칸: 양옆 반쪽 기둥 + 걸레받이 + 들어간 진열창(창틀) + 상인방(간판 자리) [+ 문, 차양, 캐노피]. 간판 자리를 돌려준다."""
    h = bw / 2; xi = h - pier; lt = gh if lintel_top is None else lintel_top; c = 0.04 if b.d and pier > 0.1 else 0
    if pier > 0:
        for sx in (-1, 1):                        # 반쪽 기둥: 옆 칸의 반쪽과 붙어 온전한 기둥이 된다
            xa, xb = (-h, -xi) if sx < 0 else (xi, h)
            if sx < 0:
                b.rect(xa, xb - c, 0, lintel_y, pier_z, pier_mat)
                if c: b.poly([(xb - c, 0, pier_z), (xb, 0, pier_z - c), (xb, lintel_y, pier_z - c), (xb - c, lintel_y, pier_z)], pier_mat)
                b.poly([(xb, 0, pier_z - c), (xb, 0, glass_z), (xb, lintel_y, glass_z), (xb, lintel_y, pier_z - c)], pier_mat)
            else:
                b.rect(xa + c, xb, 0, lintel_y, pier_z, pier_mat)
                if c: b.poly([(xa, 0, pier_z - c), (xa + c, 0, pier_z), (xa + c, lintel_y, pier_z), (xa, lintel_y, pier_z - c)], pier_mat)
                b.poly([(xa, 0, glass_z), (xa, 0, pier_z - c), (xa, lintel_y, pier_z - c), (xa, lintel_y, glass_z)], pier_mat)
    b.box(-h, h, lintel_y, lt, glass_z, lintel_z, lintel_mat, 'FB' + ('T' if lt < gh - 0.01 or lintel_z > 0.1 else ''))   # 상인방
    if lt < gh: b.rect(-h, h, lt, gh, glass_z, 'inner')
    gz = glass_z
    if b.lo:
        b.rect(-xi, xi, 0, lintel_y, gz, glass); return (0, (lintel_y + lt) / 2, bw - 0.5, lt - lintel_y - 0.2, lintel_z + 0.02)
    b.rect(-xi, xi, 0, lintel_y, gz, 'frame')                                   # 창틀 바탕(어두운 판) — 유리를 2 cm 앞에 조금 작게 얹는다
    fw = 0.07; w = 2 * xi
    if door:
        dw = min(1.9, w - 0.5); side = (w - dw) / 2
        if side > 0.35:
            for sx in (-1, 1):
                x0 = sx * (dw / 2 + fw) if sx > 0 else -xi + fw; x1 = xi - fw if sx > 0 else -dw / 2 - fw
                b.box(x0 - 0.0, x1, 0, plinth, gz, gz + 0.09, 'base', 'FT'); b.rect(x0, x1, plinth + fw, lintel_y - fw, gz + 0.02, glass)
        b.rect(-dw / 2, dw / 2, 2.45, lintel_y - fw, gz + 0.02, glass)             # 문 위 고정창
        b.box(-dw / 2 - 0.06, dw / 2 + 0.06, 2.33, 2.45, gz, gz + 0.1, 'alu_dark', 'FTB')
        for sx in (-1, 1):                                                          # 유리문 두 짝 + 손잡이
            x0, x1 = (-dw / 2 + 0.04, -0.02) if sx < 0 else (0.02, dw / 2 - 0.04)
            b.rect(x0, x1, 0.12, 2.3, gz + 0.03, glass)
            hx = -0.14 if sx < 0 else 0.10
            b.box(hx, hx + 0.04, 0.85, 1.45, gz + 0.03, gz + 0.11, 'steel', 'FLRTB')
        b.box(-dw / 2, dw / 2, 0, 0.12, gz, gz + 0.05, 'alu_dark', 'FT')
        if canopy:                                                                  # 문 위 캐노피
            b.box(-dw / 2 - 0.5, dw / 2 + 0.5, 2.62, 2.78, max(lintel_z, pier_z), max(lintel_z, pier_z) + 1.5, 'alu_dark', 'FLRTB')
            b.box(-dw / 2 - 0.5, dw / 2 + 0.5, 2.78, 2.82, max(lintel_z, pier_z), max(lintel_z, pier_z) + 1.56, 'alu', 'FLRT')
    else:
        b.box(-xi, xi, 0, plinth, gz, gz + 0.09, 'base', 'FT')                      # 걸레받이
        pw = (w - fw * (panes + 1)) / panes
        for k in range(panes):
            x0 = -xi + fw + k * (pw + fw); b.rect(x0, x0 + pw, plinth + fw, lintel_y - fw, gz + 0.02, glass)
    if awning:                                                                      # 천 차양: 경사면 + 앞 드림 + 옆 삼각
        z0 = max(lintel_z, pier_z); y1 = lintel_y + 0.12; y0 = lintel_y - 0.42; z1 = z0 + 1.0; a = xi + 0.05
        b.poly([(-a, y0, z1), (a, y0, z1), (a, y1, z0), (-a, y1, z0)], awning)
        b.poly([(-a, y0 - 0.22, z1), (a, y0 - 0.22, z1), (a, y0, z1), (-a, y0, z1)], awning)
        b.poly([(-a, y0, z1), (-a, y1, z0), (-a, y0, z0)], awning); b.poly([(a, y0, z1), (a, y0, z0), (a, y1, z0)], awning)
        b.poly([(a, y0, z1), (-a, y0, z1), (-a, y0, z0), (a, y0, z0)], awning)
    return (0, (lintel_y + lt) / 2, bw - 0.5, lt - lintel_y - 0.2, lintel_z + 0.02)

def corner(b, cs, y0, y1, mat, p=0.0, c=0.06, top=False, bot=False):
    """모서리 기둥. 원점이 건물 모서리, +x·+z 가 바깥. p 만큼 벽보다 튀어나오고 바깥 세로 모서리를 깎는다."""
    if b.lo: c = 0.0
    P = b.poly
    P([(-cs, y0, p), (p - c, y0, p), (p - c, y1, p), (-cs, y1, p)], mat)
    if c: P([(p - c, y0, p), (p, y0, p - c), (p, y1, p - c), (p - c, y1, p)], mat)
    P([(p, y0, p - c), (p, y0, -cs), (p, y1, -cs), (p, y1, p - c)], mat)
    if p > 0:
        P([(-cs, y0, 0), (-cs, y0, p), (-cs, y1, p), (-cs, y1, 0)], mat); P([(p, y0, -cs), (0, y0, -cs), (0, y1, -cs), (p, y1, -cs)], mat)
    if top: P([(-cs, y1, p), (p - c, y1, p), (p, y1, p - c), (p, y1, -cs), (-cs, y1, -cs)], mat)
    if bot: P([(-cs, y0, -cs), (p, y0, -cs), (p, y0, p - c), (p - c, y0, p), (-cs, y0, p)], mat)

def parapet(b, bw, ph, *, y0=0.0, z_wall=0.0, zg=-0.2, mat='wall_T', cope='trim', cope_z=0.1, back=-0.35):
    """난간 한 칸: 벽 + 위 덮개(코핑) + 안쪽 면."""
    h = bw / 2
    b.box(-h, h, y0, ph - 0.14, zg, z_wall, mat, 'F' + ('B' if y0 < 0 else ''))
    b.box(-h, h, ph - 0.14, ph, back, cope_z, cope, 'FTBK' if b.d else 'FT')
    if b.d: b.rect(h, -h, 0.3, ph - 0.14, back, mat) if False else b.poly([(h, 0.3, back), (-h, 0.3, back), (-h, ph - 0.14, back), (h, ph - 0.14, back)], mat)

# ── 부품 묶음 정의 ─────────────────────────────────────────────────────
# 각 함수는 {세트 정보(meta)}, {부품이름: 함수(b)}, {간판자리} 를 돌려준다.
def kit_tower(style):
    """유리 커튼월 오피스 타워. a = 가는 격자(세로 핀 + 스팬드럴), b = 가로 차양 띠. 저층부(p_)는 석재."""
    if style == 'a': bw, fh, gh, ph, cs = 3.0, 3.9, 5.0, 1.5, 0.25
    else: bw, fh, gh, ph, cs = 3.6, 3.9, 5.0, 1.6, 0.3
    P = {}; signs = {}
    def m(b): b.rect(-bw / 2, bw / 2, 0, fh, 0, 'glass')
    P['m'] = m
    if style == 'a':
        def hb(b):
            b.box(-.5, .5, 0, 0.95, 0, 0.05, 'glsp', 'FTB' if b.d else 'F')
            if b.d: b.box(-.5, .5, 0.95, 1.01, 0, 0.09, 'alu_dark', 'FTB'); b.box(-.5, .5, -0.03, 0.03, 0, 0.09, 'alu_dark', 'FTB')
        def vf(b):
            if b.d: b.box(-0.035, 0.035, 0, 1, 0, 0.15, 'alu_dark', 'FLR')
        meta_vf = 0.5
        def t(b):
            b.rect(-bw / 2, bw / 2, 0, ph - 0.14, 0.03, 'glsp'); b.box(-bw / 2, bw / 2, ph - 0.14, ph, -0.4, 0.12, 'alu', 'FTBK' if b.d else 'FT')
            if b.d: b.poly([(bw / 2, 0.3, -0.4), (-bw / 2, 0.3, -0.4), (-bw / 2, ph - 0.14, -0.4), (bw / 2, ph - 0.14, -0.4)], 'conc')
        def cm(b): corner(b, cs, 0, 1, 'alu_dark', p=0.15, c=0.04)
        def ct(b): corner(b, cs, 0, ph, 'alu', p=0.15, c=0.04, top=True)
    else:
        def hb(b):
            b.box(-.5, .5, 0, 1.05, 0, 0.08, 'trim', 'FTB' if b.d else 'F')
            if b.d: b.box(-.5, .5, 1.05, 1.17, 0, 0.5, 'alu', 'FTB')          # 가로 차양 선반
        def vf(b):
            if b.d: b.box(-0.03, 0.03, 0, 1, 0, 0.06, 'alu_dark', 'FLR')
        meta_vf = 1.0
        def t(b):
            b.box(-bw / 2, bw / 2, 0, ph - 0.16, -0.1, 0.08, 'trim', 'F'); b.box(-bw / 2, bw / 2, ph - 0.16, ph, -0.4, 0.5, 'alu', 'FTBK' if b.d else 'FT')
            if b.d: b.poly([(bw / 2, 0.3, -0.4), (-bw / 2, 0.3, -0.4), (-bw / 2, ph - 0.16, -0.4), (bw / 2, ph - 0.16, -0.4)], 'conc')
        def cm(b): corner(b, cs, 0, 1, 'trim', p=0.1, c=0.05)
        def ct(b): corner(b, cs, 0, ph, 'trim', p=0.1, c=0.05, top=True)
    P.update(hb=hb, vf=vf, t=t, cm=cm, ct=ct)
    lm = 'alu_dark' if style == 'a' else 'trim'
    def g(b): signs['g'] = storefront(b, bw, gh, pier=0.18, pier_z=0.12, pier_mat='granite2', plinth=0.4, glass_z=-0.25, lintel_y=4.1, lintel_z=0.1, lintel_mat=lm, panes=2)
    def gd(b): storefront(b, bw, gh, pier=0.18, pier_z=0.12, pier_mat='granite2', plinth=0.4, glass_z=-0.25, lintel_y=4.1, lintel_z=0.1, lintel_mat=lm, door=True, canopy=True)
    def cg(b): corner(b, cs, 0, gh, 'granite2', p=0.15, c=0.05)
    P.update(g=g, gd=gd, cg=cg)
    # 저층부(포디엄): 돌 벽에 뚫린 큰 창
    pb, pf, pg, pp, pc = (3.0 if style == 'a' else 3.6), 4.2, 5.0, 1.3, 0.6; zg = -0.28
    def p_vf(b): b.cbox(-0.4, 0.4, 0, 1, zg, 0.14, 'wall_T', 0.05, 'FLR')
    def p_hb(b):
        b.box(-.5, .5, -0.3, 1.0, zg, 0.0, 'wall_T', 'FTB' if b.d else 'F')
        if b.d: b.box(-.5, .5, 0.92, 1.0, 0, 0.08, 'wall2_T', 'FTB'); b.rect(-.5, .5, 1.0, 1.06, zg + 0.03, 'frame'); b.rect(-.5, .5, -0.36, -0.3, zg + 0.03, 'frame')
    def p_m(b):
        b.rect(-pb / 2, pb / 2, 0.6, pf, zg, 'glass')
        if b.d: b.box(-0.035, 0.035, 0.6, pf, zg, zg + 0.06, 'frame', 'FLR')
    def p_t(b):
        b.box(-pb / 2, pb / 2, -0.3, 0.45, zg, 0.0, 'wall_T', 'FB'); b.box(-pb / 2, pb / 2, 0.45, 0.7, zg, 0.3, 'wall2_T', 'FTB')
        b.box(-pb / 2, pb / 2, 0.7, pp, -0.45, 0.14, 'wall_T', 'FTK' if b.d else 'FT')
    def p_g(b): signs['p_g'] = storefront(b, pb, pg, pier=0.4, pier_z=0.14, plinth=0.4, glass_z=-0.32, lintel_y=3.7, lintel_top=pg - 0.3, lintel_z=0.02, panes=2)
    def p_gd(b): storefront(b, pb, pg, pier=0.4, pier_z=0.14, plinth=0.4, glass_z=-0.32, lintel_y=3.7, lintel_top=pg - 0.3, lintel_z=0.02, door=True, canopy=True)
    def p_cg(b): corner(b, pc, 0, pg, 'wall_T', p=0.14)
    def p_cm(b): corner(b, pc, 0, 1, 'wall_T', p=0.14)
    def p_ct(b): corner(b, pc, 0, pp, 'wall_T', p=0.14, top=True)
    P.update(p_vf=p_vf, p_hb=p_hb, p_m=p_m, p_t=p_t, p_g=p_g, p_gd=p_gd, p_cg=p_cg, p_cm=p_cm, p_ct=p_ct)
    sets = {'': dict(bw=bw, fh=fh, gh=gh, ph=ph, cs=cs, vf=meta_vf, hb=1), 'p_': dict(bw=pb, fh=pf, gh=pg, ph=pp, cs=pc, vf=1.0, hb=1)}
    return sets, P, signs

def kit_office(style):
    """창이 뚫린 석재/콘크리트 오피스. a = 가로 띠가 강한 격자, b = 굵은 세로 기둥과 좁은 창."""
    P = {}; signs = {}
    if style == 'a':
        bw, fh, gh, ph, cs = 3.6, 3.6, 4.6, 1.3, 0.5; zg = -0.22
        def m(b):
            b.rect(-bw / 2, bw / 2, 0.6, fh, zg, 'glass')
            if b.d: b.box(-0.035, 0.035, 0.6, fh, zg, zg + 0.06, 'frame', 'FLR'); b.rect(-bw / 2, bw / 2, 2.55, 2.61, zg + 0.03, 'frame')
        def hb(b):
            b.box(-.5, .5, -0.25, 0.95, zg, 0.0, 'wall_T', 'FTB' if b.d else 'F')
            if b.d: b.box(-.5, .5, 0.87, 0.95, 0, 0.07, 'wall2_T', 'FTB'); b.rect(-.5, .5, 0.95, 1.01, zg + 0.03, 'frame'); b.rect(-.5, .5, -0.31, -0.25, zg + 0.03, 'frame')
        def vf(b):
            b.cbox(-0.3, 0.3, 0, 1, zg, 0.12, 'wall_T', 0.04, 'FLRT')
            if b.d: b.rect(-0.36, -0.3, 0, 1, zg + 0.03, 'frame'); b.rect(0.3, 0.36, 0, 1, zg + 0.03, 'frame')
        def t(b): parapet(b, bw, ph, y0=-0.25, zg=zg, cope='wall2_T', cope_z=0.14)
        lt = gh - 0.25; pz = 0.12; pr = 0.3; gz = -0.3; ly = 3.55; lz = 0.0
    else:
        bw, fh, gh, ph, cs = 2.8, 3.6, 4.6, 1.6, 0.7; zg = -0.3
        def m(b):
            b.rect(-bw / 2, bw / 2, 0.7, fh, zg, 'glass')
            if b.d: b.rect(-bw / 2, bw / 2, 2.6, 2.67, zg + 0.03, 'frame')
        def hb(b):
            b.box(-.5, .5, 0, 1.0, zg, -0.05, 'wall2_T', 'FTB' if b.d else 'F')
            if b.d: b.box(-.5, .5, 1.0, 1.06, zg, 0.0, 'alu_dark', 'FTB')
        def vf(b):
            b.cbox(-0.45, 0.45, 0, 1, zg, 0.18, 'wall_T', 0.06, 'FLRT')
            if b.d: b.rect(-0.51, -0.45, 0, 1, zg + 0.03, 'frame'); b.rect(0.45, 0.51, 0, 1, zg + 0.03, 'frame')
        def t(b):
            b.box(-bw / 2, bw / 2, 0, 0.5, zg, 0.32, 'wall2_T', 'FTB'); b.box(-bw / 2, bw / 2, 0.5, ph, -0.45, 0.18, 'wall_T', 'FTK' if b.d else 'FT')
        lt = gh; pz = 0.18; pr = 0.45; gz = -0.35; ly = 3.7; lz = 0.1
    def g(b): signs['g'] = storefront(b, bw, gh, pier=pr, pier_z=pz, plinth=0.3, glass_z=gz, lintel_y=ly, lintel_top=lt, lintel_z=lz, panes=2 if style == 'a' else 1)
    def gd(b): storefront(b, bw, gh, pier=pr, pier_z=pz, plinth=0.3, glass_z=gz, lintel_y=ly, lintel_top=lt, lintel_z=lz, door=True, canopy=True)
    def cg(b): corner(b, cs, 0, gh, 'wall_T', p=pz)
    def cm(b): corner(b, cs, 0, 1, 'wall_T', p=pz)
    def ct(b): corner(b, cs, 0, ph, 'wall_T', p=pz, top=True)
    P.update(m=m, hb=hb, vf=vf, t=t, g=g, gd=gd, cg=cg, cm=cm, ct=ct)
    return {'': dict(bw=bw, fh=fh, gh=gh, ph=ph, cs=cs, vf=1.0, hb=1)}, P, signs

def kit_shop(style):
    """간판 달린 근린상가. a = 밝은 타일 벽에 층마다 간판 판, b = 슬래브가 튀어나온 어두운 패널 건물."""
    P = {}; signs = {}
    if style == 'a':
        bw, fh, gh, ph, cs = 4.2, 3.3, 4.0, 1.1, 0.4; zg = -0.15
        def wallstrip(b): b.box(-bw / 2, bw / 2, 0, 1.05, zg, 0, 'wall_T', 'FTB' if b.d else 'F')
        def win(b):
            b.rect(-bw / 2, bw / 2, 0.9, fh, zg, 'glass')
            if b.d:
                for x in (-0.7, 0.7): b.rect(x - 0.03, x + 0.03, 1.05, fh, zg + 0.03, 'frame')
                b.rect(-bw / 2, bw / 2, 1.05, 1.11, zg + 0.03, 'frame')
        def m(b):
            wallstrip(b); win(b); b.box(-1.85, 1.85, 0.14, 0.93, 0, 0.09, 'signback', 'FTBLR' if b.d else 'F'); signs['m'] = (0, 0.535, 3.6, 0.71, 0.10)
        def m2(b):                                   # 간판 없는 칸: 에어컨 실외기
            wallstrip(b); win(b)
            if b.d: b.box(0.5, 1.4, 0.2, 0.85, 0, 0.36, 'white', 'FTBLR'); b.rect(0.58, 1.1, 0.28, 0.77, 0.365, 'frame'); b.box(0.45, 1.45, 0.14, 0.2, 0, 0.4, 'alu_dark', 'FLRB')
        def vf(b): b.box(-0.22, 0.22, 0, 1, zg, 0.06, 'wall_T', 'FLRT')
        def t(b): parapet(b, bw, ph, zg=zg, cope='wall2_T', cope_z=0.1)
        sf = dict(pier=0.22, pier_z=0.06, plinth=0.3, glass_z=-0.25, lintel_y=2.95, lintel_top=gh, lintel_z=0.16, lintel_mat='signback', panes=3)
        P.update(m=m, m2=m2, vf=vf, t=t); hbf = 0
    else:
        bw, fh, gh, ph, cs = 5.0, 3.5, 4.2, 1.2, 0.35; zg = -0.2
        def hb(b): b.box(-.5, .5, -0.18, 0.2, zg, 0.3, 'conc', 'FTB')
        def vf(b): b.box(-0.2, 0.2, 0, 1, zg, 0.22, 'wall_T', 'FLRT')
        def win(b):
            b.rect(-bw / 2, bw / 2, 0, fh, zg, 'glass')
            if b.d:
                for x in (-0.85, 0.85): b.rect(x - 0.03, x + 0.03, 0.2, fh, zg + 0.03, 'frame')
                b.rect(-bw / 2, bw / 2, 0.2, 0.27, zg + 0.03, 'frame'); b.rect(-bw / 2, bw / 2, 1.1, 1.15, zg + 0.03, 'frame')
        def m(b): win(b); b.box(-2.15, 2.15, 2.38, 3.27, zg, 0.14, 'signback', 'FTBLR' if b.d else 'F'); signs['m'] = (0, 2.825, 4.2, 0.8, 0.15)
        def m2(b):
            win(b)
            if b.d: b.rect(-2.2, 2.2, 2.0, 3.3, zg + 0.025, 'blind')
        def t(b): parapet(b, bw, ph, y0=-0.18, zg=zg, cope='alu_dark', cope_z=0.3, mat='wall_T')
        sf = dict(pier=0.2, pier_z=0.22, plinth=0.25, glass_z=-0.25, lintel_y=3.05, lintel_top=gh - 0.18, lintel_z=0.26, lintel_mat='signback', panes=3)
        P.update(m=m, m2=m2, vf=vf, hb=hb, t=t); hbf = 1
    def g(b): signs['g'] = storefront(b, bw, gh, **sf)
    def ga(b): storefront(b, bw, gh, awning='awn1', **sf)
    def gb(b): storefront(b, bw, gh, awning='awn2', **sf)
    def gc(b): storefront(b, bw, gh, awning='awn3', **{**sf, 'door': True})
    def gd(b): storefront(b, bw, gh, **{**sf, 'door': True})
    pz = sf['pier_z']
    def cg(b): corner(b, cs, 0, gh, 'wall_T', p=pz)
    def cm(b): corner(b, cs, 0, 1, 'wall_T', p=pz)
    def ct(b): corner(b, cs, 0, ph, 'wall_T', p=pz, top=True)
    P.update(g=g, ga=ga, gb=gb, gc=gc, gd=gd, cg=cg, cm=cm, ct=ct)
    for k in ('ga', 'gb', 'gc', 'gd'): signs[k] = None      # g 와 같은 자리
    return {'': dict(bw=bw, fh=fh, gh=gh, ph=ph, cs=cs, vf=1.0, hb=hbf)}, P, signs

def kit_apt():
    """판상형 아파트. f_ = 발코니 면(긴 변), b_ = 복도·계단실 면, s_ = 옆 벽(박공). core* = 튀어나온 계단실."""
    bw, fh, ph, cs = 3.4, 2.8, 1.2, 0.3; gh = fh; P = {}
    # 발코니 면
    def f_hb(b): b.box(-.5, .5, -0.1, 0.1, -0.06, 0.1, 'trim', 'FTB' if b.d else 'F')
    def f_vf(b): b.box(-0.11, 0.11, 0, 1, -0.3, 0.18, 'wall_T', 'FLRT')
    def bal(b, ac=False, ground=False):
        b.box(-bw / 2, bw / 2, 0, 1.15, -0.3, 0.03, 'base' if ground else 'wall_T', 'FT')          # 발코니 난간벽
        b.rect(-bw / 2, bw / 2, 1.0, fh, -0.08, 'glass')
        if b.d:
            b.rect(-bw / 2, bw / 2, 1.15, 1.21, -0.05, 'frame')
            b.rect(-0.03, 0.03, 1.21, fh, -0.05, 'frame')
            if ac: b.box(-1.3, -0.4, 0.25, 0.9, 0.03, 0.12, 'alu', 'FTBLR'); b.rect(-1.22, -0.48, 0.32, 0.83, 0.125, 'frame')
    def f_m(b): bal(b)
    def f_m2(b): bal(b, ac=True)
    def f_g(b): bal(b, ground=True)
    def f_t(b):
        b.box(-bw / 2, bw / 2, 0, 0.55, -0.3, 0.1, 'accent', 'FB'); b.box(-bw / 2, bw / 2, 0.55, ph, -0.4, 0.16, 'trim', 'FTBK' if b.d else 'FT')
    # 복도·계단실 면: 넓은 벽 기둥(vf) + 창 사이 띠(hb) + 작은 창
    def b_vf(b): b.box(-1.05, 1.05, 0, 1, -0.12, 0.04, 'wall_T', 'FLR')
    def b_hb(b): b.box(-.5, .5, -0.8, 0.95, -0.12, 0.0, 'wall_T', 'FTB' if b.d else 'F')
    def b_m(b):
        b.rect(-bw / 2, bw / 2, 0.8, 2.1, -0.12, 'glass')
        if b.d: b.rect(-0.03, 0.03, 0.8, 2.1, -0.09, 'frame')
    def b_g(b): b.rect(-bw / 2, bw / 2, 0, fh, -0.12, 'glass') if False else (b.rect(-bw / 2, bw / 2, 0.8, 2.1, -0.12, 'glass'), b.box(-bw / 2, bw / 2, 0, 0.95, -0.12, 0.06, 'base', 'FT'))
    def b_t(b): b.box(-bw / 2, bw / 2, -0.8, 0.55, -0.12, 0.0, 'wall_T', 'F'); b.box(-bw / 2, bw / 2, 0.55, ph, -0.4, 0.16, 'trim', 'FTBK' if b.d else 'FT')
    # 옆 벽: 민벽 + 층선, 가운데 칸만 작은 창
    def s_hb(b):
        if b.d: b.box(-.5, .5, -0.04, 0.04, 0, 0.04, 'wall2_T', 'FTB')
    def s_m(b): b.rect(-bw / 2, bw / 2, 0, fh, 0, 'wall_T')
    def s_m2(b):
        x0, x1, y0, y1, r = -0.6, 0.6, 0.95, 2.05, -0.14
        b.rect(-bw / 2, x0, 0, fh, 0, 'wall_T'); b.rect(x1, bw / 2, 0, fh, 0, 'wall_T'); b.rect(x0, x1, 0, y0, 0, 'wall_T'); b.rect(x0, x1, y1, fh, 0, 'wall_T')
        if b.d:
            b.poly([(x0, y0, r), (x0, y0, 0), (x0, y1, 0), (x0, y1, r)], 'wall2_T'); b.poly([(x1, y0, 0), (x1, y0, r), (x1, y1, r), (x1, y1, 0)], 'wall2_T')
            b.poly([(x0, y0, 0), (x0, y0, r), (x1, y0, r), (x1, y0, 0)], 'wall2_T'); b.poly([(x0, y1, r), (x0, y1, 0), (x1, y1, 0), (x1, y1, r)], 'wall2_T')
        b.rect(x0, x1, y0, y1, r if b.d else 0.0 - 0.0, 'glass') if b.d else b.rect(x0, x1, y0, y1, 0, 'glass')
    def s_g(b): b.rect(-bw / 2, bw / 2, 0.9, fh, 0, 'wall_T'); b.box(-bw / 2, bw / 2, 0, 0.9, 0, 0.06, 'base', 'FT')
    def s_t(b): b.box(-bw / 2, bw / 2, 0, 0.55, -0.1, 0.0, 'accent', 'F'); b.box(-bw / 2, bw / 2, 0.55, ph, -0.4, 0.16, 'trim', 'FTBK' if b.d else 'FT')
    # 계단실: 폭 3 m, 1.6 m 돌출, 층마다 반 층 어긋난 세로 창
    cw, cd = 1.5, 1.6
    def core(b):
        b.rect(-cw, -0.45, 0, fh, cd, 'wall_T'); b.rect(0.45, cw, 0, fh, cd, 'wall_T'); b.rect(-0.45, 0.45, 0, 0.5, cd, 'wall_T'); b.rect(-0.45, 0.45, 2.3, fh, cd, 'wall_T')
        b.rect(-0.45, 0.45, 0.5, 2.3, cd - (0.1 if b.d else 0), 'glass')
        if b.d: b.poly([(-0.45, 0.5, cd - 0.1), (-0.45, 0.5, cd), (-0.45, 2.3, cd), (-0.45, 2.3, cd - 0.1)], 'wall2_T'); b.poly([(0.45, 0.5, cd), (0.45, 0.5, cd - 0.1), (0.45, 2.3, cd - 0.1), (0.45, 2.3, cd)], 'wall2_T')
        b.box(-cw, cw, 0, fh, 0, cd, 'wall_T', 'LR')
    def core_g(b):
        b.box(-cw, cw, 0, fh, 0, cd, 'wall_T', 'LR'); b.rect(-cw, -0.8, 0, fh, cd, 'wall_T'); b.rect(0.8, cw, 0, fh, cd, 'wall_T'); b.rect(-0.8, 0.8, 2.3, fh, cd, 'wall_T')
        b.rect(-0.8, 0.8, 0, 2.3, cd - 0.12, 'glass')
        if b.d: b.box(-0.03, 0.03, 0, 2.3, cd - 0.12, cd - 0.06, 'frame', 'FLR'); b.box(-1.4, 1.4, 2.4, 2.56, cd, cd + 1.3, 'trim', 'FLRTB')
    def core_t(b):
        b.box(-cw, cw, 0, 3.4, -1.2, cd, 'wall_T', 'FLRK'); b.box(-cw - 0.15, cw + 0.15, 3.4, 3.6, -1.35, cd + 0.15, 'trim', 'FLRTBK')
    P.update(f_hb=f_hb, f_vf=f_vf, f_m=f_m, f_m2=f_m2, f_g=f_g, f_t=f_t, b_vf=b_vf, b_hb=b_hb, b_m=b_m, b_g=b_g, b_t=b_t,
             s_hb=s_hb, s_m=s_m, s_m2=s_m2, s_g=s_g, s_t=s_t, core=core, core_g=core_g, core_t=core_t)
    def cg(b): corner(b, cs, 0, gh, 'base', p=0.06)
    def cm(b): corner(b, cs, 0, 1, 'wall_T', p=0.06)
    def ct(b): corner(b, cs, 0, ph, 'trim', p=0.16, top=True)
    for pre in ('f_', 'b_', 's_'): P[pre + 'cg'] = cg; P[pre + 'cm'] = cm; P[pre + 'ct'] = ct
    base = dict(bw=bw, fh=fh, gh=gh, ph=ph, cs=cs)
    return {'f_': dict(base, vf=1.0, hb=1), 'b_': dict(base, vf=1.0, hb=1), 's_': dict(base, vf=0, hb=1)}, P, {}

def kit_dept():
    """베이지 석재 백화점형. 도드라진 돌 판, 층 사이 돌림띠, 큰 진열창과 차양, 모서리 원통 탑."""
    bw, fh, gh, ph, cs = 6.0, 5.0, 5.6, 1.9, 0.0; P = {}; signs = {}
    def panel(b, x0, x1, y0, y1, mat='wall_T'):          # 가장자리를 비스듬히 깎은 돌 판 (줄눈이 실제로 들어가 보인다)
        if b.lo: return b.rect(x0, x1, y0, y1, 0.05, mat)
        c = 0.06; z = 0.06
        b.rect(x0 + c, x1 - c, y0 + c, y1 - c, z, mat)
        b.poly([(x0, y0, 0), (x1, y0, 0), (x1 - c, y0 + c, z), (x0 + c, y0 + c, z)], mat); b.poly([(x1, y0, 0), (x1, y1, 0), (x1 - c, y1 - c, z), (x1 - c, y0 + c, z)], mat)
        b.poly([(x1, y1, 0), (x0, y1, 0), (x0 + c, y1 - c, z), (x1 - c, y1 - c, z)], mat); b.poly([(x0, y1, 0), (x0, y0, 0), (x0 + c, y0 + c, z), (x0 + c, y1 - c, z)], mat)
    def m(b):
        for i in range(2):
            for j in range(2): panel(b, -3 + i * 3 + 0.02, i * 3 - 0.02, 0.14 + j * 2.43, 0.14 + (j + 1) * 2.43 - 0.04)
        if b.d: b.rect(-3, 3, 0, fh, 0, 'wall2_T')        # 줄눈 바탕
    def m2(b):                                           # 좁고 긴 창이 있는 칸
        for sx in (-1, 1):
            for j in range(2): panel(b, (-3 if sx < 0 else 0.9) + 0.02, (-0.9 if sx < 0 else 3) - 0.02, 0.14 + j * 2.43, 0.14 + (j + 1) * 2.43 - 0.04)
            if b.d: b.rect(-3 if sx < 0 else 0.9, -0.9 if sx < 0 else 3, 0, fh, 0, 'wall2_T')
        r = -0.3
        b.rect(-0.9, 0.9, 0, 0.7, 0, 'wall2_T'); b.rect(-0.9, 0.9, 4.5, fh, 0, 'wall2_T'); b.rect(-0.9, 0.9, 0.7, 4.5, r, 'glass')
        if b.d:
            b.poly([(-0.9, 0.7, r), (-0.9, 0.7, 0), (-0.9, 4.5, 0), (-0.9, 4.5, r)], 'wall_T'); b.poly([(0.9, 0.7, 0), (0.9, 0.7, r), (0.9, 4.5, r), (0.9, 4.5, 0)], 'wall_T')
            b.poly([(-0.9, 0.7, 0), (-0.9, 0.7, r), (0.9, 0.7, r), (0.9, 0.7, 0)], 'wall_T'); b.poly([(-0.9, 4.5, r), (-0.9, 4.5, 0), (0.9, 4.5, 0), (0.9, 4.5, r)], 'wall_T')
            b.box(-0.03, 0.03, 0.7, 4.5, r, r + 0.06, 'frame', 'FLR'); b.rect(-0.9, 0.9, 2.55, 2.62, r + 0.03, 'frame')
    def hb(b): b.box(-.5, .5, -0.13, 0.13, 0, 0.14, 'wall2_T', 'FTB' if b.d else 'F')
    def t(b):
        b.box(-3, 3, 0, 0.5, 0, 0.2, 'wall_T', 'FTB'); b.box(-3, 3, 0.5, 0.85, 0, 0.45, 'wall2_T', 'FTB'); b.box(-3, 3, 0.85, 1.05, 0, 0.6, 'wall_T', 'FTB')
        b.box(-3, 3, 1.05, ph, -0.5, 0.12, 'wall_T', 'FTK' if b.d else 'FT')
    sf = dict(pier=0.7, pier_z=0.16, plinth=0.45, glass_z=-0.4, lintel_y=4.3, lintel_top=gh - 0.13, lintel_z=0.08, panes=3)
    def g(b): signs['g'] = storefront(b, bw, gh, awning='awn1', **sf)
    def g2(b): storefront(b, bw, gh, **sf)
    def gd(b):
        storefront(b, bw, gh, **{**sf, 'door': True})
        if b.d: b.box(-2.6, 2.6, 3.1, 3.5, 0.16, 2.4, 'alu_dark', 'FLRTB'); b.box(-2.7, 2.7, 3.5, 3.58, 0.16, 2.5, 'copper', 'FLRT')   # 큰 캐노피
    # 모서리 원통 탑: 원점은 건물 모서리. 바깥쪽 270° 만 만든다 (안쪽은 건물에 묻힌다).
    R = 4.2; N = 15; A0, A1 = -math.pi / 2, math.pi; cx = cz = -R * 0.45
    def cyl_g(b):
        b.cyl(cx, cz, R + 0.12, 0, 0.5, N, 'base', top=True, a0=A0, a1=A1, smooth=False)
        b.cyl(cx, cz, R, 0.5, gh, N, 'wall_T', top=False, a0=A0, a1=A1, mats=lambda i: 'glass' if i % 5 in (1, 3) else 'wall_T')
    def cyl_m(b): b.cyl(cx, cz, R, 0, 1, N, 'wall_T', top=False, a0=A0, a1=A1, mats=lambda i: 'glass' if i % 5 == 2 else 'wall_T')
    def cyl_r(b): b.cyl(cx, cz, R + 0.16, -0.14, 0.14, N, 'wall2_T', top=True, bot=True, a0=A0, a1=A1, smooth=False)
    def cyl_t(b):
        b.cyl(cx, cz, R + 0.2, 0, 0.5, N, 'wall_T', top=True, bot=True, a0=A0, a1=A1, smooth=False)
        b.cyl(cx, cz, R + 0.5, 0.5, 1.0, 20, 'wall2_T', top=True, bot=True, smooth=False)
        b.cyl(cx, cz, R - 0.1, 1.0, 2.6, 20, 'wall_T', top=False, mats=lambda i: 'glass' if i % 2 else 'wall_T')
        b.cyl(cx, cz, R + 0.3, 2.6, 2.9, 20, 'wall2_T', top=True, bot=True, smooth=False)
        b.cyl(cx, cz, R + 0.1, 2.9, 5.6, 20, 'copper', top=False, r2=0.25)
        b.cyl(cx, cz, 0.12, 5.6, 7.4, 6, 'steel', top=True)
    P.update(m=m, m2=m2, hb=hb, t=t, g=g, g2=g2, gd=gd, cyl_g=cyl_g, cyl_m=cyl_m, cyl_r=cyl_r, cyl_t=cyl_t)
    signs['g2'] = None
    return {'': dict(bw=bw, fh=fh, gh=gh, ph=ph, cs=cs, vf=0, hb=1)}, P, signs

def kit_common():
    """모든 건물이 같이 쓰는 것: 옥상 바닥, 속 상자(틈으로 하늘이 비치지 않게), 옥상 설비."""
    P = {}
    def roof(b): b.poly([(-.5, 0, .5), (.5, 0, .5), (.5, 0, -.5), (-.5, 0, -.5)], 'roof')
    def inner(b): b.box(-.5, .5, 0, 1, -.5, .5, 'inner', 'FKLRT')
    def r_hvac(b):
        b.box(-1.2, 1.2, 0.25, 1.65, -0.8, 0.8, 'alu', 'FKLRT'); b.box(-1.1, -0.9, 0, 0.25, -0.7, 0.7, 'alu_dark', 'FKLR'); b.box(0.9, 1.1, 0, 0.25, -0.7, 0.7, 'alu_dark', 'FKLR')
        if b.d:
            b.rect(-1.0, 1.0, 0.45, 1.45, 0.805, 'frame'); b.cyl(-0.55, 0, 0.42, 1.65, 1.75, 10, 'alu_dark'); b.cyl(0.55, 0, 0.42, 1.65, 1.75, 10, 'alu_dark')
    def r_stair(b):
        b.box(-1.6, 1.6, 0, 3.0, -1.4, 1.4, 'conc', 'FKLR'); b.box(-1.75, 1.75, 3.0, 3.2, -1.55, 1.55, 'trim', 'FKLRTB')
        if b.d: b.rect(-0.5, 0.5, 0, 2.1, 1.405, 'alu_dark')
    def r_cool(b):
        b.cyl(0, 0, 1.35, 0.3, 2.3, 14, 'white', top=False); b.cyl(0, 0, 1.1, 2.3, 2.7, 14, 'alu_dark', top=True, r2=0.95); b.cyl(0, 0, 0.9, 0, 0.3, 8, 'alu_dark', top=False)
    def r_tank(b):
        b.cyl(0, 0, 1.5, 0.5, 2.6, 16, 'tank', top=False); b.cyl(0, 0, 1.5, 2.6, 2.95, 16, 'tank', top=True, r2=0.5)
        for sx in (-1, 1):
            for sz in (-1, 1): b.box(sx * 1.0 - 0.08, sx * 1.0 + 0.08, 0, 0.5, sz * 1.0 - 0.08, sz * 1.0 + 0.08, 'alu_dark', 'FKLR')
    def r_ant(b):
        b.box(-0.07, 0.07, 0, 7, -0.07, 0.07, 'steel', 'FKLRT')
        if b.d: b.box(-0.9, 0.9, 5.2, 5.28, -0.03, 0.03, 'steel', 'FKTB'); b.box(-0.6, 0.6, 6.1, 6.18, -0.03, 0.03, 'steel', 'FKTB'); b.box(-0.5, 0.5, 0, 0.3, -0.5, 0.5, 'conc', 'FKLRT')
    def r_mech(b):                                        # 탑 위 기계실(늘려 쓴다): 루버 줄무늬 상자
        b.box(-.5, .5, 0, 1, -.5, .5, 'alu', 'FKLRT')
        if b.d:
            for k in range(4):
                y = 0.25 + k * 0.15
                b.box(-.5, .5, y, y + 0.06, -.5, .5, 'alu_dark', 'FKLR') if False else None
                b.rect(-.42, .42, y, y + 0.08, 0.502, 'alu_dark'); b.poly([(.42, y, -.502), (-.42, y, -.502), (-.42, y + 0.08, -.502), (.42, y + 0.08, -.502)], 'alu_dark')
    P.update(roof=roof, inner=inner, r_hvac=r_hvac, r_stair=r_stair, r_cool=r_cool, r_tank=r_tank, r_ant=r_ant, r_mech=r_mech)
    return {}, P, {}

# ── 굽기용 미니 외벽(3칸 × [1층 + 3층 + 난간]) ─────────────────────────
def face_layout(Sx, pre, names, nb, nf, over=None):
    """한 면의 부품 배치 목록 [(이름, 행렬)]. buildings.js 의 조립 규칙과 같다."""
    bw, fh, gh, ph = Sx['bw'], Sx['fh'], Sx['gh'], Sx['ph']; out = []; over = over or {}
    has = lambda n: (pre + n) in names
    for i in range(nb):
        x = (i - (nb - 1) / 2) * bw
        if has('g'): out.append((over.get(('g', i), pre + 'g'), T(x, 0, 0)))
        for j in range(nf): out.append((over.get(('m', i, j), pre + 'm'), T(x, gh + j * fh, 0)))
        if has('t'): out.append((over.get(('t', i), pre + 't'), T(x, gh + nf * fh, 0)))
    if Sx.get('vf') and has('vf'):
        n = int(round(nb / Sx['vf']))
        for k in range(n + 1): out.append((pre + 'vf', T(-nb * bw / 2 + k * bw * Sx['vf'], gh, 0) @ S(1, nf * fh, 1)))
    if Sx.get('hb') and has('hb'):
        for j in range(nf): out.append((pre + 'hb', T(0, gh + j * fh, 0) @ S(nb * bw, 1, 1)))
    return out

def bake_kit(sets, parts):
    """부품마다 (hi, lo) 빌더와 AO를 만든다. 반환 {이름: (B, ao)} — lo 는 이름 뒤에 _lo."""
    built = {}
    for name, fn in parts.items():
        for lo in (False, True):
            b = B(lo); fn(b); built[name + ('_lo' if lo else '')] = b
    res = {}
    for name in parts:
        pre = next((p for p in sorted(sets, key=len, reverse=True) if p and name.startswith(p)), '' if '' in sets else None)
        role = name[len(pre):] if pre is not None else name
        Sx = sets.get(pre) if pre is not None else None
        M = Matrix.Identity(4); ctx = list(GROUND); remap = None
        if Sx and (role[0] in 'mgt' and not role.startswith('g_') or role in ('vf', 'hb')) and (pre + 'm') in parts:
            over = {}
            if role.startswith('m'): over[('m', 1, 1)] = name; M = T(0, Sx['gh'] + Sx['fh'], 0)
            elif role.startswith('g'): over[('g', 1)] = name
            elif role == 't': M = T(0, Sx['gh'] + 3 * Sx['fh'], 0); xm = 0.27 * Sx['bw']; remap = lambda o, xm=xm: Vector((max(-xm, min(xm, o.x)), o.y, o.z))
            elif role == 'vf':                    # 늘려 쓰는 부재는 끝점이 다른 부재 속에 묻힌다 → 가운데 층·가운데 칸의 대표 위치에서 잰다
                M = T(-Sx['bw'] / 2 if Sx['vf'] >= 1 else 0, Sx['gh'], 0) @ S(1, 3 * Sx['fh'], 1)
                ym = Sx['gh'] + 1.5 * Sx['fh']; remap = lambda o, ym=ym: Vector((o.x, ym + (0.12 if o.y > ym else -0.12), o.z))
            elif role == 'hb':
                M = T(0, Sx['gh'] + Sx['fh'], 0) @ S(3 * Sx['bw'], 1, 1)
                xm = 0.27 * Sx['bw']; remap = lambda o, xm=xm: Vector((xm if o.x > 0 else -xm, o.y, o.z))
            for pn, PM in face_layout(Sx, pre, parts, 3, 3, over): ctx += polys_of(built[pn], PM)
            ctx.append([Vector((-30, 0, -0.6)), Vector((30, 0, -0.6)), Vector((30, 60, -0.6)), Vector((-30, 60, -0.6))])   # 뒤로 새는 광선 막이
        elif name == 'roof' or name == 'inner': ctx = []
        else: ctx = (list(GROUND) if role.endswith('g') or name.startswith('r_') else []) + polys_of(built[name])   # 땅에 닿는 부품만 바닥 음영을 받는다
        for suf in ('', '_lo'):
            b = built[name + suf]
            if not b.f: continue
            tb = B(); tb.add(b, M); res[name + suf] = (b, bake_ao(tb, ctx, remap))
    return res

# ── Blender 메시/재질/내보내기 ─────────────────────────────────────────
_mats = {}
def bmat(name):
    if name in _mats: return _mats[name]
    hexc, metal, rough = MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    bs = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bs.inputs['Base Color'].default_value = (*srgb(hexc), 1); bs.inputs['Metallic'].default_value = metal; bs.inputs['Roughness'].default_value = rough
    _mats[name] = m; return m

def to_object(name, b, ao, parent=None):
    """빌더 → Blender 오브젝트. 같은 자리의 점은 합친다(매끈한 면의 법선을 위해). AO는 면 모서리 색 'Col'."""
    key = {}; verts = []; faces = []
    for idx, mat, sm in b.f:
        f = []
        for i in idx:
            p = b.v[i]; k = (round(p.x, 4), round(p.y, 4), round(p.z, 4))
            if k not in key: key[k] = len(verts); verts.append((p.x, -p.z, p.y))        # three(y 위) → Blender(z 위)
            f.append(key[k])
        faces.append(f)
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces)
    names = []
    for _, mat, _ in b.f:
        if mat not in names: names.append(mat); me.materials.append(bmat(mat))
    col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); li = 0
    for pi, (idx, mat, sm) in enumerate(b.f):
        me.polygons[pi].material_index = names.index(mat); me.polygons[pi].use_smooth = sm
        for k in range(len(idx)):
            a = ao[pi][k]; col.data[li].color = (a, a, a, 1); li += 1
    me.color_attributes.active_color = col; me.color_attributes.render_color_index = 0
    me.update(); me.validate()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    if parent: ob.parent = parent
    return ob

def clear_scene():
    for ob in list(bpy.data.objects): bpy.data.objects.remove(ob, do_unlink=True)
    for me in list(bpy.data.meshes): bpy.data.meshes.remove(me)

def export(fname):
    os.makedirs(OUT, exist_ok=True); fp = os.path.join(OUT, fname)
    bpy.ops.export_scene.gltf(filepath=fp, export_format='GLB', export_yup=True, export_apply=False, export_extras=True, export_vertex_color='ACTIVE',
                              export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True, export_animations=False,
                              export_skins=False, export_morph=False, export_texcoords=False, export_normals=True, export_materials='EXPORT')
    return fp

def export_kit(kind, kit):
    sets, parts, signs = kit
    res = bake_kit(sets, parts)
    clear_scene()
    root = bpy.data.objects.new(kind, None); bpy.context.scene.collection.objects.link(root)
    sg = {k: (list(v) if v else list(signs[k.rstrip('abcd2') if False else ('p_g' if k.startswith('p_') else 'g')])) for k, v in signs.items()} if signs else {}
    root['meta'] = json.dumps({'sets': sets, 'signs': sg})
    tri = {}
    for name, (b, ao) in res.items(): to_object(name, b, ao, root); tri[name] = b.tris()
    fp = export('bldg_%s.glb' % kind)
    print('%-10s parts=%d  %6.1f KB  tris: %s' % (kind, len(res), os.path.getsize(fp) / 1024, ' '.join('%s=%d' % kv for kv in tri.items() if not kv[0].endswith('_lo'))))
    return res

# ── Blender 쪽 확인용 스틸 (Cycles) ────────────────────────────────────
def render_still(kits):
    clear_scene(); sc = bpy.context.scene
    for m in _mats.values():                              # 정점 색 AO를 바탕색에 곱해 보이게 한다 (내보낸 뒤에만 바꾼다)
        nt = m.node_tree; bs = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'
        mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1
        mx.inputs[6].default_value = bs.inputs['Base Color'].default_value[:]; nt.links.new(a.outputs['Color'], mx.inputs[7]); nt.links.new(mx.outputs[2], bs.inputs['Base Color'])
    x = 0
    for kind, (sets, parts, signs), res in kits:          # 종류별 외벽 견본(4칸 × 4층)을 나란히 세운다
        for pre, Sx in sets.items():
            if pre in ('b_', 's_'): continue
            f = B(); aos = []; nb = 4
            for pn, M in face_layout(Sx, pre, parts, nb, 4):
                pb, pao = res[pn]; f.add(pb, M); aos += pao
            ob = to_object(kind + pre, f, aos); wd = nb * Sx['bw']; ob.location = (x + wd / 2, 17, 0); ob.rotation_euler = (0, 0, math.pi); x += wd + 3
    bpy.ops.mesh.primitive_plane_add(size=600); bpy.context.object.data.materials.append(bmat('conc'))
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']
    sky = w.node_tree.nodes.new('ShaderNodeTexSky'); w.node_tree.links.new(sky.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = 0.35
    sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 3.5; so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so); so.rotation_euler = (math.radians(-55), 0, math.radians(25))
    cam = bpy.data.cameras.new('cam'); cam.lens = 24; co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
    co.location = (x / 2 + 30, 110, 26); d = Vector((x / 2, 0, 8)) - co.location; co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 32; sc.cycles.use_denoising = False; sc.render.resolution_x = 1280; sc.render.resolution_y = 720
    sc.render.filepath = STILL; sc.render.image_settings.file_format = 'PNG'; bpy.ops.render.render(write_still=True); print('still →', STILL)

KITS = [('tower_a', lambda: kit_tower('a')), ('tower_b', lambda: kit_tower('b')), ('office_a', lambda: kit_office('a')), ('office_b', lambda: kit_office('b')),
        ('shop_a', lambda: kit_shop('a')), ('shop_b', lambda: kit_shop('b')), ('apt', kit_apt), ('dept', kit_dept), ('common', kit_common)]

if __name__ == '__main__':
    for _s in (sys.stdout, sys.stderr): hasattr(_s, 'reconfigure') and _s.reconfigure(encoding='utf-8')   # 출력은 UTF-8 로 고정한다. Windows 의 기본 인코딩(cp949 등)에 없는 글자를 찍다가 UnicodeEncodeError 로 멈췄다
    clear_scene(); done = []
    for kind, fn in KITS:
        kit = fn(); done.append((kind, kit, export_kit(kind, kit)))
    tot = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT) if f.startswith('bldg_'))
    print('GLB 합계 %.1f KB' % (tot / 1024))
    if '--still' in sys.argv: render_still([k for k in done if k[0] != 'common'])
