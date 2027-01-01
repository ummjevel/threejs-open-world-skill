#!/usr/bin/env python3
"""osm2world.py — 오픈스트리트맵(OSM) 자료를 게임 좌표 모듈(osmdata.js)로 바꾼다.

쓰는 법:
  python3 osm2world.py map.json game/osmdata.js --origin <위도>,<경도> [--floor 3.6] [--levels 5] [--round 0.5]
    map.json  openstreetmap.org 의 /api/0.6/map.json?bbox=서,남,동,북 응답, 또는 같은 elements 형식의 Overpass 응답
    --origin  게임 좌표 (0, 0)이 될 곳. 플레이어가 시작하는 곳 근처로 잡는다
    --floor   한 층 높이(m) · --levels 층수 정보가 없는 건물의 층수 · --round 좌표 반올림(m)
나오는 것: export const OSM = { bounds, buildings: [{ id, name, levels, h, known, P, parts, holes?, holesSolid? }], roads: [{ kind, name, lanes, width, oneway, line, reversed?, roundabout? }], areas: [{ kind, P, holes? }], points: [{ kind, x, z }] }
  좌표는 [x, z] m, x 동쪽(+), z 남쪽(+). parts 는 건물 윤곽을 나눈 볼록 다각형(충돌용)이다. known 이 false 면 층수를 짐작한 건물이다.
  holes      안뜰(다각형 관계의 안쪽 고리) 목록. 있을 때만 적는다. parts 는 안뜰을 덮지 않는다 → 안뜰에 들어가면 막히지 않는다. 지붕과 벽을 그릴 때도 holes 를 뺀다.
             holesSolid 가 true 면 안뜰을 조각에 반영하지 못해 parts 가 안뜰까지 덮은 건물이다(드물다. 끝에 수를 찍는다).
  oneway     일방통행이면 true. 차는 line 의 점 순서대로만 달린다. oneway=yes/true/1, 회전교차로(junction=roundabout), 자동차 전용도로(highway=motorway)가 해당한다. oneway=no/false/0 은 false.
  reversed   원본이 oneway=-1(그린 방향의 반대로 달리는 길)이라 line 의 점 순서를 뒤집어 달리는 방향에 맞췄다는 표시. 있을 때만 적는다.
  roundabout 회전교차로의 한 구간. 있을 때만 적는다.
라이선스: OSM 자료는 ODbL 이다. 화면에 "© OpenStreetMap contributors" 를 적는다. 이 스크립트의 결과도 OSM 에서 나온 자료다(references/licensing.md).
시험: python3 scripts/tests/test_osm2world.py (합성 지도 tests/osm_synth.json → 기대값 tests/osm_expect.json)

변환식: x = (경도 − 경도0) · 111320 · cos(위도0), z = −(위도 − 위도0) · 110540.
  수 km 안에서는 평면으로 봐도 된다. 위도·경도 1도의 길이는 위도에 따라 조금 달라서, 1 km 떨어진 곳에서 몇 m 어긋날 수 있다.
"""
import argparse, json, math, os, re, sys, tempfile

WIDTH = {'motorway': 16, 'trunk': 15, 'primary': 13, 'secondary': 13, 'tertiary': 9, 'residential': 6.5, 'unclassified': 7, 'living_street': 6, 'service': 4.5, 'pedestrian': 8, 'footway': 2.5, 'path': 2, 'cycleway': 2.5, 'steps': 3}; LANE = 3.3
AREAS = [('water', lambda t: t.get('natural') == 'water' or t.get('waterway') == 'riverbank'), ('grass', lambda t: t.get('leisure') in ('park', 'garden', 'pitch') or t.get('landuse') in ('grass', 'forest') or t.get('natural') in ('wood', 'scrub')), ('parking', lambda t: t.get('amenity') == 'parking'), ('plaza', lambda t: t.get('place') == 'square' or (t.get('highway') == 'pedestrian' and t.get('area') == 'yes'))]
POINTS = [('tree', lambda t: t.get('natural') == 'tree'), ('signal', lambda t: t.get('highway') == 'traffic_signals'), ('crossing', lambda t: t.get('highway') == 'crossing'), ('bus_stop', lambda t: t.get('highway') == 'bus_stop'), ('station', lambda t: t.get('railway') in ('subway_entrance', 'station'))]

def area2(P): return sum(P[i][0] * P[(i + 1) % len(P)][1] - P[(i + 1) % len(P)][0] * P[i][1] for i in range(len(P)))
def cross(o, a, b): return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
def clean(P):
    """겹친 점과 거의 일직선인 점을 뺀다. 감는 방향은 넓이가 양수가 되게 맞춘다."""
    Q = [p for i, p in enumerate(P) if p != P[i - 1]] if len(P) > 1 else P[:]
    ch = True
    while ch and len(Q) > 3:
        ch = False
        for i in range(len(Q)):
            a, b, c = Q[i - 1], Q[i], Q[(i + 1) % len(Q)]
            if abs(cross(a, b, c)) < 0.02 * (math.dist(a, c) + 1e-6): Q.pop(i); ch = True; break
    return Q if area2(Q) > 0 else Q[::-1]
def convex(P): return all(cross(P[i - 1], P[i], P[(i + 1) % len(P)]) > -1e-9 for i in range(len(P)))
def triangulate(P):
    """귀 자르기: 오목한 윤곽을 삼각형으로 나눈다. 스스로 꼬인 윤곽이면 None.
    먼저 변 위에 다른 점이 걸친 귀는 피하고(느슨한 판정), 그래서 자를 귀가 없을 때만 안쪽에 점이 없는 귀를 자른다(엄격한 판정).
    안뜰을 다리로 이은 윤곽은 같은 좌표가 두 번 나오고 일직선인 점이 생기므로 두 번째 판정이 있어야 끝까지 간다."""
    I, T = list(range(len(P))), []
    while len(I) > 3:
        cut = False
        for lim in (-1e-9, 1e-9):
            for k in range(len(I)):
                a, b, c = P[I[k - 1]], P[I[k]], P[I[(k + 1) % len(I)]]; t = cross(a, b, c)
                if lim > 0 and abs(t) <= 1e-9: I.pop(k); cut = True; break      # 일직선이거나 접힌 점: 넓이가 없으니 삼각형 없이 뺀다
                if t <= 1e-9: continue
                if any(cross(a, b, p) >= lim and cross(b, c, p) >= lim and cross(c, a, p) >= lim for p in (P[j] for j in I) if p not in (a, b, c)): continue
                T.append([a, b, c]); I.pop(k); cut = True; break
            if cut: break
        if not cut: return None
    T.append([P[i] for i in I]); return T
def bridge(P, H):
    """안쪽 고리 H(넓이 음수 방향)를 윤곽 P(넓이 양수 방향)에 다리 하나로 이어, 구멍 없는 윤곽 하나로 만든다(열쇠 구멍 모양). 못 이으면 None.
    H 에서 가장 동쪽인 점 M 에서 동쪽으로 선을 그어 P 와 처음 만나는 변을 찾고, 그 변의 끝점이나 그 사이를 가리는 오목한 점 가운데 M 에서 보이는 점에 잇는다."""
    m = max(range(len(H)), key=lambda i: H[i]); M = H[m]; hit = None
    for i in range(len(P)):
        a, b = P[i], P[(i + 1) % len(P)]
        if a[1] == b[1] or not min(a[1], b[1]) <= M[1] <= max(a[1], b[1]): continue
        x = a[0] + (M[1] - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
        if x >= M[0] - 1e-9 and (hit is None or x < hit[0]): hit = (x, i)
    if hit is None: return None
    x, i = hit; a, b = P[i], P[(i + 1) % len(P)]; X = (x, M[1])
    if math.dist(X, a) < 1e-9: v = i
    elif math.dist(X, b) < 1e-9: v = (i + 1) % len(P)
    else:
        v = i if a[0] > b[0] else (i + 1) % len(P); V = P[v]; tri = (M, X, V) if cross(M, X, V) > 0 else (M, V, X); best = None
        for j in range(len(P)):
            p = P[j]
            if p == V or cross(P[j - 1], p, P[(j + 1) % len(P)]) >= 0: continue      # 오목한 점만 사이를 가릴 수 있다
            if all(cross(tri[k], tri[(k + 1) % 3], p) >= -1e-9 for k in range(3)):
                d = math.dist(M, p); key = (-(p[0] - M[0]) / (d or 1), d)             # 동쪽 방향과 이루는 각이 가장 작은 점, 같으면 가까운 점
                if best is None or key < best[0]: best = (key, j)
        if best: v = best[1]
    def opens(j):                                                                     # j 번째 점에서 M 쪽이 윤곽 안인가. 앞서 놓은 다리의 끝은 같은 좌표가 두 번 나오므로 열린 쪽을 고른다
        a, q, b = P[j - 1], P[j], P[(j + 1) % len(P)]; l, r = cross(a, q, M) >= -1e-9, cross(q, b, M) >= -1e-9
        return (l and r) if cross(a, q, b) > 0 else (l or r)
    same = [j for j in range(len(P)) if P[j] == P[v]]
    if len(same) > 1: v = next((j for j in same if opens(j)), v)
    K = P[:v + 1] + H[m:] + H[:m + 1] + P[v:]
    return [p for k, p in enumerate(K) if p != K[k - 1]]
def parts(P, H=()):
    """볼록 분해: 삼각형으로 나눈 뒤, 합쳐도 볼록한 이웃끼리 합친다(조각이 적을수록 충돌 검사가 싸다).
    H 는 안뜰 고리 목록이다. 동쪽 것부터 바깥 윤곽에 다리로 이은 뒤 나누므로 조각이 안뜰을 덮지 않는다. 넓이가 맞지 않으면 None."""
    if not H and convex(P): return [P]
    K = P
    for h in sorted(H, key=lambda h: -max(p[0] for p in h)):
        K = bridge(K, h if area2(h) < 0 else h[::-1])
        if K is None: return None
    T = triangulate(K)
    if T is None: return None
    go = True
    while go:
        go = False
        for i in range(len(T)):
            for j in range(i + 1, len(T)):
                A, B = T[i], T[j]
                for a in range(len(A)):
                    u, v = A[a], A[(a + 1) % len(A)]
                    if u in B and B[(B.index(v) + 1) % len(B)] == u if v in B else False:
                        b = B.index(v); M = A[:a + 1] + [B[(b + 2 + k) % len(B)] for k in range(len(B) - 2)] + A[a + 1:]
                        if convex(M): T[i] = M; T.pop(j); go = True
                        break
                if go: break
            if go: break
    C = [c for c in (clean(t) for t in T) if len(c) >= 3 and area2(c) / 2 > 0.01]
    want = (area2(P) - sum(abs(area2(h)) for h in H)) / 2; got = sum(area2(c) for c in C) / 2
    return C if abs(want - got) <= max(0.5, 0.01 * want) and all(convex(c) for c in C) else None
def inpoly(P, p):
    """점 p 가 다각형 P 안에 있는가(홀짝 규칙)."""
    x, z = p; c = False
    for i in range(len(P)):
        a, b = P[i - 1], P[i]
        if (a[1] > z) != (b[1] > z) and x < a[0] + (z - a[1]) * (b[0] - a[0]) / (b[1] - a[1]): c = not c
    return c
def chain(L):
    """끝점이 같은 선들을 이어 닫힌 고리로 만든다. 닫히지 않는 것은 버린다."""
    L = [l[:] for l in L if l and len(l) > 1]; R = []
    while L:
        r = L.pop(0)
        while r[0] != r[-1]:
            k = next((i for i, l in enumerate(L) if l[0] == r[-1] or l[-1] == r[-1]), None)
            if k is None: break
            l = L.pop(k); r += (l if l[0] == r[-1] else l[::-1])[1:]
        if r[0] == r[-1] and len(r) > 3: R.append(r)
    return R
def number(v):
    m = re.match(r'\s*([0-9]+(?:\.[0-9]+)?)', str(v or '')); return float(m.group(1)) if m else None
def oneway(t):
    """도로 태그 → (일방통행인가, 점 순서를 뒤집어야 하는가, 뜻을 모르는 값인가).
    oneway=-1 은 "그린 방향의 반대로만 달린다"는 뜻이다. 이것을 그냥 일방통행으로 옮기면 차가 거꾸로 달린다.
    회전교차로와 자동차 전용도로는 oneway 가 없어도 일방통행이다(OSM 의 약속). oneway=no 가 적혀 있으면 그 말을 따른다.
    reversible · alternating 처럼 시간에 따라 바뀌는 길은 정해진 방향이 없으므로 일방통행으로 보지 않고 수만 센다."""
    v = str(t.get('oneway', '')).strip().lower()
    if v in ('-1', 'reverse'): return True, True, False
    if v in ('yes', 'true', '1'): return True, False, False
    if v in ('no', 'false', '0'): return False, False, False
    return (t.get('junction') == 'roundabout' or t.get('highway') == 'motorway') and not v, False, bool(v)
HOLE_MIN = 4                                                    # 이보다 작은 안뜰(m²)은 뺀다. 사람이 들어설 수 없는 채광 구멍이다
FEATURE = lambda t: bool(t.get('building') or t.get('building:part') or any(f(t) for _, f in AREAS))

def convert(E, lat0, lon0, floor=3.6, levels=5, q=0.5):
    """OSM elements 목록 → (자료, 통계). 자료 = { bounds, buildings, roads, areas, points }. 건물도 도로도 없으면 ValueError."""
    kx, ky = 111320 * math.cos(math.radians(lat0)), 110540
    def xz(lat, lon): r = lambda v: round(round(v / q) * q, 3) + 0.0; return (r((lon - lon0) * kx), r(-(lat - lat0) * ky))
    node = {e['id']: e for e in E if e['type'] == 'node' and 'lat' in e}; way = {e['id']: e for e in E if e['type'] == 'way'}
    def line(w):
        if 'geometry' in w: return [xz(g['lat'], g['lon']) for g in w['geometry'] if g]
        return [xz(node[i]['lat'], node[i]['lon']) for i in w.get('nodes', []) if i in node]
    def rings(rel):
        """관계의 구성원을 역할별로 이어 (바깥 고리들, 안쪽 고리들)로 돌려준다. 구성원에 좌표가 들어 있으면(Overpass 의 out geom) 그것을 쓴다."""
        ml = lambda m: line(m) if 'geometry' in m else line(way[m['ref']]) if m.get('ref') in way else None
        mem = [m for m in rel.get('members', []) if m.get('type') == 'way']
        return chain([ml(m) for m in mem if m.get('role') in ('outer', '', None)]), chain([ml(m) for m in mem if m.get('role') == 'inner'])
    B, roads, areas, pts, used = [], [], [], [], set(); S = {'bad': 0, 'holes': 0, 'holeBldg': 0, 'holesSolid': 0, 'holesSmall': 0, 'reversed': 0, 'roundabout': 0, 'onewayOdd': 0}
    def add(P, t, eid, H=()):
        P = clean(P[:-1] if P[0] == P[-1] else P)
        if len(P) < 3 or area2(P) / 2 < 8: return
        H = [h for h in (clean(h[:-1] if h[0] == h[-1] else h) for h in H) if len(h) >= 3]; n = len(H); H = [h for h in H if area2(h) / 2 >= HOLE_MIN]; S['holesSmall'] += n - len(H)
        if t.get('building') or t.get('building:part'):
            C = parts(P, H); solid = False
            if C is None and H: C = parts(P); solid = C is not None                 # 안뜰을 반영하지 못했다. 건물을 통째로 빼는 것보다 막힌 덩어리로 두는 편이 낫다
            if C is None: S['bad'] += 1; return
            lv, h = number(t.get('building:levels')), number(t.get('height')); known = bool(lv or h); lv = lv or (max(1, round(h / floor)) if h else levels)
            b = {'id': eid, 'name': t.get('name', ''), 'levels': int(lv), 'h': round(h or lv * floor, 1), 'known': known, 'P': P, 'parts': C}
            if H: b['holes'] = H; S['holes'] += len(H); S['holeBldg'] += 1
            if solid: b['holesSolid'] = True; S['holesSolid'] += 1
            B.append(b); return
        k = next((k for k, f in AREAS if f(t)), None)
        if k: areas.append({'kind': k, 'P': P, **({'holes': H} if H else {})})
    for e in E:
        t = e.get('tags', {})
        if e['type'] == 'relation' and t.get('type') == 'multipolygon':
            outer, inner = rings(e); refs = [m['ref'] for m in e.get('members', []) if m.get('type') == 'way' and m.get('role') in ('outer', '', None) and m.get('ref') in way]
            if not FEATURE(t): t = next((way[r].get('tags', {}) for r in refs if FEATURE(way[r].get('tags', {}))), t)   # 옛 방식: 태그가 관계가 아니라 바깥 선에 있다
            if not FEATURE(t): continue
            used |= set(refs)                                                         # 바깥 선은 관계가 대신한다. 선으로 한 번 더 넣으면 안뜰 없는 건물이 겹친다
            # 안쪽 고리는 그것을 품은 바깥 고리 가운데 가장 작은 것에 붙인다(안뜰 안에 또 건물이 있는 경우)
            own = {i: [] for i in range(len(outer))}
            for h in inner:
                c = [i for i, r in enumerate(outer) if sum(inpoly(r, p) for p in h[:-1]) * 2 >= len(h) - 1]
                if c: own[min(c, key=lambda i: abs(area2(outer[i])))].append(h)
            for i, r in enumerate(outer): add(r, t, f"r{e['id']}" + (f'_{i}' if i else ''), own[i])
    for e in E:
        t = e.get('tags', {})
        if e['type'] == 'way' and t:
            L = line(e)
            if len(L) < 2: continue
            if t.get('highway') and t.get('area') != 'yes':
                ln = number(t.get('lanes')); ow, rev, odd = oneway(t); S['onewayOdd'] += odd
                r = {'kind': t['highway'], 'name': t.get('name', ''), 'lanes': int(ln) if ln else None, 'width': round(number(t.get('width')) or (ln * LANE if ln else WIDTH.get(t['highway'], 5)), 1), 'oneway': ow, 'line': L[::-1] if rev else L}
                if rev: r['reversed'] = True; S['reversed'] += 1
                if t.get('junction') == 'roundabout': r['roundabout'] = True; S['roundabout'] += 1
                roads.append(r)
            elif L[0] == L[-1] and e['id'] not in used: add(L, t, f"w{e['id']}")
        elif e['type'] == 'node' and t and 'lat' in e:
            k = next((k for k, f in POINTS if f(t)), None)
            if k: x, z = xz(e['lat'], e['lon']); pts.append({'kind': k, 'x': x, 'z': z})
    A = [p for b in B for p in b['P']] + [p for r in roads for p in r['line']]
    if not A: raise ValueError('건물도 도로도 없다. bbox 순서(서,남,동,북)와 파일 내용을 본다.')
    b = {'x0': min(p[0] for p in A), 'z0': min(p[1] for p in A), 'x1': max(p[0] for p in A), 'z1': max(p[1] for p in A)}
    return {'bounds': b, 'buildings': B, 'roads': roads, 'areas': areas, 'points': pts}, S

def main():
    for _s in (sys.stdout, sys.stderr): hasattr(_s, 'reconfigure') and _s.reconfigure(encoding='utf-8')   # 출력은 UTF-8 로 고정한다. Windows 의 기본 인코딩(cp949 등)에 없는 글자를 찍다가 UnicodeEncodeError 로 멈췄다
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument('src'); ap.add_argument('out'); ap.add_argument('--origin', required=True); ap.add_argument('--floor', type=float, default=3.6); ap.add_argument('--levels', type=int, default=5); ap.add_argument('--round', type=float, default=0.5); o = ap.parse_args()
    try: lat0, lon0 = map(float, o.origin.split(','))
    except ValueError: sys.exit('--origin 은 "위도,경도" 다. 예: --origin 37.5,127.0')
    # 입력을 먼저 다 읽고 바꾼 뒤에 쓴다. 틀린 입력으로 있던 osmdata.js 를 빈 파일로 덮지 않는다
    try: E = json.load(open(o.src, encoding='utf-8'))['elements']; D, S = convert(E, lat0, lon0, o.floor, o.levels, o.round)
    except (OSError, ValueError, KeyError, TypeError) as e: sys.exit(f'{o.src}: 읽지 못했다 - {e}')
    b, js = D['bounds'], lambda v: json.dumps(v, ensure_ascii=False, separators=(',', ':'))
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(os.path.abspath(o.out)), suffix='.tmp')
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        f.write('// osmdata.js — 자동 생성(osm2world.py). 직접 고치지 않는다. 지도 자료 © OpenStreetMap contributors (ODbL). 좌표 [x 동쪽, z 남쪽] m\n'); f.write(f"export const OSM = {{ credit: '© OpenStreetMap contributors', bounds: {js(b)},\n")
        for k in ('buildings', 'roads', 'areas', 'points'): f.write(f' {k}: [\n' + ''.join('  ' + js(v) + ',\n' for v in D[k]) + ' ],\n')
        f.write('};\n')
    os.replace(tmp, o.out); B = D['buildings']
    print(f"건물 {len(B)}개(층수 확인 {sum(x['known'] for x in B)}개, 나머지는 {o.levels}층으로 둠) · 볼록 조각 {sum(len(x['parts']) for x in B)}개 · 도로 {len(D['roads'])}개 · 구역 {len(D['areas'])}개 · 점 {len(D['points'])}개 · 꼬인 윤곽이라 뺀 건물 {S['bad']}개")
    print(f"안뜰 {S['holes']}개(건물 {S['holeBldg']}개, 조각에 반영하지 못한 건물 {S['holesSolid']}개, {HOLE_MIN} m² 보다 작아 뺀 안뜰 {S['holesSmall']}개) · 일방통행 {sum(r['oneway'] for r in D['roads'])}개(방향을 뒤집은 길 {S['reversed']}개, 회전교차로 {S['roundabout']}개, 뜻을 모르는 oneway 값 {S['onewayOdd']}개)")
    print(f"범위 {b['x1'] - b['x0']:.0f} × {b['z1'] - b['z0']:.0f} m → {o.out}")

if __name__ == '__main__': main()
