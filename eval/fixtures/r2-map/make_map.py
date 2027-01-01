#!/usr/bin/env python3
"""make_map.py — 요청 2 에 주는 지도 자료(map.json)와 측정기가 쓰는 정답(expect.json)을 만든다.

쓰는 법: python3 make_map.py            이 파일 옆에 map.json 과 expect.json 을 쓴다
  동네는 지어낸 것이다. 원점(위도 35.0, 경도 131.5)은 바다 위의 아무 곳이다.
  좌표는 m 로 적고(x 동쪽 +, z 남쪽 +) 요청문에 적힌 식의 역으로 위도·경도로 바꾼다:
    x = (경도 − 131.5) · 111320 · cos(35°),  z = −(위도 − 35.0) · 110540
  map.json 은 실행에 준다. expect.json 은 주지 않는다(건물 바닥 모양과 측정기가 걸어갈 길).
"""
import json, math, os, sys

for _s in (sys.stdout, sys.stderr): hasattr(_s, 'reconfigure') and _s.reconfigure(encoding='utf-8')
LAT0, LON0 = 35.0, 131.5
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 110540

def rect(x0, z0, x1, z1): return [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
def turned(cx, cz, w, d, deg):
    a = math.radians(deg); c, s = math.cos(a), math.sin(a)
    return [(round(cx + x * c - z * s, 2), round(cz + x * s + z * c, 2)) for x, z in ((-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2))]

# 건물: 이름, 바닥 모양, 태그, 원점에서 그 건물 옆 길까지 가는 길(측정기용)
BUILDINGS = [
    ('b1', rect(9, -24, 33, -9), {'building': 'retail', 'building:levels': '4', 'shop': 'convenience'}, [(21, 0)]),
    ('b2', rect(9, -46, 30, -30), {'building': 'residential', 'building:levels': '3'}, [(0, -38)]),
    ('b3', [(47, -40), (70, -40), (70, -10), (58, -10), (58, -26), (47, -26)], {'building': 'apartments', 'building:levels': '5'}, [(40, 0), (40, -33)]),
    ('b4', rect(50, -66, 62, -56), {'building': 'house', 'building:levels': '2'}, [(40, 0), (40, -48), (56, -48)]),
    ('b5', turned(-28, -22, 22, 14, 18), {'building': 'yes', 'building:levels': '3'}, [(-28, 0)]),
    ('b6', rect(-78, -30, -52, -10), {'building': 'yes'}, [(-65, 0)]),
    ('b7', rect(-30, -62, -10, -44), {'building': 'apartments', 'building:levels': '6'}, [(0, -53)]),
    ('b8', rect(9, 9, 27, 23), {'building': 'commercial', 'building:levels': '2', 'amenity': 'cafe'}, [(18, 0)]),
    ('b9', rect(36, 10, 66, 30), {'building': 'commercial', 'building:levels': '4'}, [(51, 0)]),
    ('b10', rect(10, 40, 26, 60), {'building': 'residential', 'building:levels': '3'}, [(0, 50)]),
]
# 들어갈 목표: 건물 안쪽의 한 점(ㄱ자 건물은 무게중심이 밖에 놓일 수 있어 따로 적는다)
INSIDE = {'b3': (55, -33)}
ROADS = [
    ([(-90, 0), (-45, 0), (-6, 0), (0, 0), (6, 0), (40, 0), (90, 0)], {'highway': 'residential', 'lanes': '2'}),
    ([(0, -70), (0, -35), (0, -6), (0, 0), (0, 6), (0, 35), (0, 70)], {'highway': 'residential', 'lanes': '2'}),
    ([(40, 0), (40, -48), (72, -48)], {'highway': 'service'}),
    ([(-66, 12), (-40, 32), (-12, 52)], {'highway': 'footway'}),
]
PARK = rect(-70, 9, -9, 55)
NODE_TAGS = {(0, 0): {'highway': 'traffic_signals'}, (-6, 0): {'highway': 'crossing'}, (6, 0): {'highway': 'crossing'}, (0, -6): {'highway': 'crossing'}, (0, 6): {'highway': 'crossing'}}
POINTS = [((20, 5.5), {'highway': 'bus_stop'})] + [((x, z), {'natural': 'tree'}) for x, z in [(-60, 16), (-48, 44), (-36, 20), (-30, 46), (-22, 30), (-16, 14), (-56, 30), (-14, 48), (34, 5.5), (48, 5.5), (-20, -5.5), (-44, -5.5)]]

def main():
    here = os.path.dirname(os.path.abspath(__file__)); nodes = {}; elements = []; ways = []
    def node(p):
        if p not in nodes: nodes[p] = 1000 + len(nodes)
        return nodes[p]
    def way(pts, tags, closed=False):
        ids = [node(p) for p in pts]
        if closed: ids.append(ids[0])
        ways.append({'type': 'way', 'id': 5000 + len(ways), 'nodes': ids, 'tags': tags})
    for _, shape, tags, _ in BUILDINGS: way(shape, tags, closed=True)
    for line, tags in ROADS: way(line, tags)
    way(PARK, {'leisure': 'park'}, closed=True)
    tagged = dict(NODE_TAGS)
    for p, tags in POINTS: node(p); tagged[p] = tags
    for (x, z), i in nodes.items():
        e = {'type': 'node', 'id': i, 'lat': round(LAT0 - z / KZ, 7), 'lon': round(LON0 + x / KX, 7)}
        if (x, z) in tagged: e['tags'] = tagged[(x, z)]
        elements.append(e)
    out = {'version': 0.6, 'generator': 'make_map.py (fictional place)', 'elements': elements + ways}
    expect = {'origin': [LAT0, LON0], 'start': [5, 5], 'bounds': [-90, -70, 90, 70],
              'buildings': [{'name': n, 'P': [list(p) for p in shape], 'levels': int(t['building:levels']) if 'building:levels' in t else None, 'via': [list(p) for p in via], 'inside': list(INSIDE[n]) if n in INSIDE else None} for n, shape, t, via in BUILDINGS]}
    for name, data in (('map.json', out), ('expect.json', expect)):
        tmp = os.path.join(here, name + '.tmp')
        with open(tmp, 'w', encoding='utf-8', newline='\n') as f: json.dump(data, f, ensure_ascii=False, indent=1); f.write('\n')
        os.replace(tmp, os.path.join(here, name))
    print(f'map.json: 점 {len(elements)}개, 선 {len(ways)}개 · expect.json: 건물 {len(BUILDINGS)}동')

if __name__ == '__main__': main()
