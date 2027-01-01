#!/usr/bin/env python3
"""check_glb.py — 만든 GLB 를 넣기 전에 검사한다(Blender 없이 돈다).

쓰는 법: python3 check_glb.py <파일.glb | 폴더>... [--max-flip 0]
보는 것:
  1) 법선과 어긋난 면: 삼각형의 감는 방향으로 구한 법선이 정점 법선과 반대인 것. 뒷면 제거 때문에 안 보이거나 조명이 거꾸로 먹는다
  2) 재질: 이름, 불투명도, 섞기 방식. 유리가 불투명(1.00)으로 나오면 같은 이름의 다른 재질이 쓰인 것이다
  3) 안팎이 뒤집힌 덩어리: 닫힌 형상(모든 모서리를 면 두 개가 나눠 쓰는 덩어리)의 부피 부호가 음수인 것. 감는 방향과 정점 법선이 함께 뒤집히면 1) 로는 잡히지 않는다.
     양면 재질이면 보이기는 하지만 구석 음영(AO)이 거꾸로 구워지고, 한 면 재질로 바꾸는 순간 사라진다. 닫히지 않은 형상(판, 뚜껑 없는 통)은 판정하지 않는다
  4) 삼각형 수와 파일 크기
끝 코드: 0 통과 · 1 어긋나거나 뒤집힌 면이 --max-flip 보다 많다
"""
import json, os, struct, sys

CT = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}; NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}

def load(path):
    b = open(path, 'rb').read()
    if b[:4] != b'glTF': raise ValueError('GLB 가 아니다')
    n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); o = 20 + n; m = struct.unpack('<I', b[o:o + 4])[0]; return j, b[o + 8:o + 8 + m]

def read(j, bin_, i):
    a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; f, sz = CT[a['componentType']]; n = NC[a['type']]; st = v.get('byteStride') or sz * n; o = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    return [struct.unpack_from('<' + f * n, bin_, o + k * st) for k in range(a['count'])]

def inside_out(P, I):                                            # 안팎이 뒤집힌 닫힌 덩어리의 삼각형 수
    key = {}; vid = []
    for p in P: vid.append(key.setdefault((round(p[0], 4), round(p[1], 4), round(p[2], 4)), len(key)))   # 같은 자리의 정점은 하나로 본다
    T = [(vid[I[k]], vid[I[k + 1]], vid[I[k + 2]]) for k in range(0, len(I) - 2, 3)]; T = [t for t in T if len(set(t)) == 3]
    par = list(range(len(key)))
    def find(a):
        while par[a] != a: par[a] = par[par[a]]; a = par[a]
        return a
    for a, b, c in T: par[find(a)] = find(b); par[find(b)] = find(c)
    pos = [None] * len(key)
    for p, v in zip(P, vid): pos[v] = p
    comp = {}
    for t in T: comp.setdefault(find(t[0]), []).append(t)
    bad = 0
    for ts in comp.values():
        edges = {}
        for a, b, c in ts:
            for u, v in ((a, b), (b, c), (c, a)): edges[(min(u, v), max(u, v))] = edges.get((min(u, v), max(u, v)), 0) + 1
        if any(n != 2 for n in edges.values()): continue          # 닫히지 않은 형상(판, 뚜껑 없는 통)은 안팎을 정할 수 없다
        dire = set(); mixed = False                                 # 닫힌 형상에서 면들이 같은 쪽으로 감겨 있으면, 모서리마다 두 면이 서로 반대 방향으로 지난다
        for a, b, c in ts:
            for u, v in ((a, b), (b, c), (c, a)):
                if (u, v) in dire: mixed = True
                dire.add((u, v))
        if mixed: bad += len(ts); continue                          # 감는 방향이 섞인 덩어리: 일부 면만 뒤집혀 있다
        vol = 0.0
        for a, b, c in ts:
            A, B, C = pos[a], pos[b], pos[c]; vol += (A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[1] - B[1] * C[0])) / 6
        if vol < -1e-9: bad += len(ts)
    return bad

def check(path):
    j, bin_ = load(path); mats = j.get('materials', []); bad = 0; tris = 0; rows = []; sus = 0
    owner = {}                                                   # 메시 번호 → 노드 이름
    for nd in j.get('nodes', []):
        if 'mesh' in nd: owner[nd['mesh']] = nd.get('name', '?')
    for mi, me in enumerate(j.get('meshes', [])):
        for pr in me['primitives']:
            if 'KHR_draco_mesh_compression' in pr.get('extensions', {}): rows.append(f'  Draco 로 압축된 조각은 검사하지 못한다: {owner.get(mi, me.get("name", "?"))}'); continue
            if pr.get('mode', 4) != 4 or 'NORMAL' not in pr['attributes']: continue
            P = read(j, bin_, pr['attributes']['POSITION']); N = read(j, bin_, pr['attributes']['NORMAL']); I = [x[0] for x in read(j, bin_, pr['indices'])] if 'indices' in pr else list(range(len(P)))
            mat = mats[pr['material']] if 'material' in pr else {}; flip = 0
            for k in range(0, len(I) - 2, 3):
                a, b, c = P[I[k]], P[I[k + 1]], P[I[k + 2]]; u = [b[q] - a[q] for q in range(3)]; v = [c[q] - a[q] for q in range(3)]
                g = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]); s = [sum(N[I[k + q]][d] for q in range(3)) for d in range(3)]
                if sum(g[d] * s[d] for d in range(3)) < -1e-9: flip += 1
            t = (len(I) // 3); tris += t
            w = inside_out(P, I)
            if w: sus += w; rows.append(f'  안팎이 뒤집힌 덩어리의 면 {w}/{t}: {owner.get(mi, me.get("name", "?"))} · 재질 {mat.get("name", "-")}')
            if flip and not mat.get('doubleSided'): bad += flip; rows.append(f'  법선과 어긋난 면 {flip}/{t}: {owner.get(mi, me.get("name", "?"))} · 재질 {mat.get("name", "-")}')
    print(f'{os.path.basename(path)}  {os.path.getsize(path) / 1024:.0f} KB  삼각형 {tris}  법선과 어긋난 면 {bad}  안팎이 뒤집힌 면 {sus}')
    dr = [r for r in rows if 'Draco' in r]; rows = [r for r in rows if 'Draco' not in r] + ([f'  Draco 로 압축된 조각 {len(dr)}개는 검사하지 못했다'] if dr else [])
    for r in rows: print(r)
    for m in mats:
        a = m.get('pbrMetallicRoughness', {}).get('baseColorFactor', [1, 1, 1, 1])[3]; mode = m.get('alphaMode', 'OPAQUE')
        if a < 1 or mode != 'OPAQUE' or 'glass' in m.get('name', '').lower(): print(f'  재질 {m.get("name", "-"):10s} 불투명도 {a:.2f}  {mode}{"  양면" if m.get("doubleSided") else ""}')
    return bad + sus

def main():
    for _s in (sys.stdout, sys.stderr): hasattr(_s, 'reconfigure') and _s.reconfigure(encoding='utf-8')   # 출력은 UTF-8 로 고정한다. Windows 의 기본 인코딩(cp949 등)에 없는 글자를 찍다가 UnicodeEncodeError 로 멈췄다
    a = [x for x in sys.argv[1:] if not x.startswith('--')]; lim = int(sys.argv[sys.argv.index('--max-flip') + 1]) if '--max-flip' in sys.argv else 0
    if not a: print(__doc__); sys.exit(2)
    files = []
    for x in a: files += sorted(os.path.join(x, f) for f in os.listdir(x) if f.endswith('.glb')) if os.path.isdir(x) else [x]
    bad = sum(check(f) for f in files); print(f'파일 {len(files)}개, 어긋나거나 뒤집힌 면 합계 {bad}'); sys.exit(1 if bad > lim else 0)

if __name__ == '__main__': main()
