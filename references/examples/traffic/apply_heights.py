#!/usr/bin/env python3
"""heights.json 의 건물을 게임 건물(osmdata.js BUILDINGS)과 맞춰 game/heightdata.js 를 만든다.
쓰는 법: python3 tools/heights/apply_heights.py [--dry]   (표만 보려면 --dry)
맞추는 법: 윤곽이 겹치는 넓이가 게임 건물의 35% 를 넘는 자료들 가운데 가장 큰 것. 층수가 없으면 높이 ÷ 3.6 m.
"""
import json, os, re, sys
H = os.path.dirname(os.path.abspath(__file__)); R = os.path.normpath(H + '/../..'); GAME = R + '/game'
D = json.load(open(H + '/heights.json', encoding='utf8')); src = open(GAME + '/osmdata.js', encoding='utf8').read()
rows = src.split('export const BUILDINGS = `')[1].split('`')[0].split('\n')
def inside(P, x, z):
    c = False; n = len(P); j = n - 1
    for i in range(n):
        if (P[i][1] > z) != (P[j][1] > z) and x < (P[j][0] - P[i][0]) * (z - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]: c = not c
        j = i
    return c
B = [dict(x=b[0], z=b[1], h=b[2], n=b[3], P=[(b[5][i], b[5][i + 1]) for i in range(0, len(b[5]), 2)]) for b in D['buildings']]
for b in B: b['bb'] = (min(p[0] for p in b['P']), max(p[0] for p in b['P']), min(p[1] for p in b['P']), max(p[1] for p in b['P']))
out = {}; print('%-5s %-14s %6s %6s %6s %5s' % ('id', '이름', '자료층', '높이', '겹침%', '조각'))
for i, l in enumerate(rows):
    name, lv, ps = l.split('|'); P = [(float(a), -float(b)) for a, b in (q.split(',') for q in ps.split())]; x0, x1, z0, z1 = min(p[0] for p in P), max(p[0] for p in P), min(p[1] for p in P), max(p[1] for p in P); st = max(1.0, (x1 - x0) / 30)
    G = []; x = x0 + st / 2
    while x < x1:
        z = z0 + st / 2
        while z < z1:
            if inside(P, x, z): G.append((x, z))
            z += st
        x += st
    hit = []
    for b in B:
        if b['bb'][0] > x1 or b['bb'][1] < x0 or b['bb'][2] > z1 or b['bb'][3] < z0: continue
        k = sum(inside(b['P'], *g) for g in G)
        if k: hit.append((k / len(G), b))
    good = [q for q in hit if q[0] > 0.35 and (q[1]['n'] or q[1]['h'])]; k = 'b%02d' % i
    if good:
        f, b = max(good, key=lambda q: q[0]); n = b['n'] or round(b['h'] / 3.6); out[k] = [n, b['h']]
        print('%-5s %-14s %6s %6s %6d %5d  OSM %s' % (k, name[:14], n, b['h'], f * 100, len(hit), lv or '-'))
    else: print('%-5s %-14s   없음 (겹친 자료 %d개)' % (k, name[:14], len(hit)))
if '--dry' not in sys.argv:
    s = "// heightdata.js — 건물의 지상 층수와 높이(자동 생성: tools/heights/apply_heights.py, 직접 고치지 않는다). 한 줄 = [층, 높이 m | null]\n// 자료: Seo, B., Park, S., et al. (2026). Building-level residential material stock and embodied carbon dataset for South Korea. Zenodo 10.5281/zenodo.25470797, CC BY 4.0. 우리 구역만 뽑아 건물 번호에 맞췄다.\nexport const HEIGHT = " + json.dumps(out, separators=(', ', ': ')).replace('], ', '],\n  ') + ";\n"
    open(GAME + '/heightdata.js', 'w', encoding='utf8').write(s); print('→ game/heightdata.js', len(out), '동')
