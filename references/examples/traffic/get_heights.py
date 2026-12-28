#!/usr/bin/env python3
"""건물 높이 자료에서 우리 구역만 뽑는다. 파이썬 기본 모듈만 쓴다(설치할 것 없음).

자료: "Building-level residential material stock and embodied carbon dataset for South Korea"
      Seo, B., Park, S., et al. (2026), Zenodo, https://doi.org/10.5281/zenodo.25470797, CC BY 4.0
쓰는 법: bash tools/heights/get_heights.sh        (내려받기 566 MB → 뽑기 → heights.json 수십 KB)
      python3 get_heights.py <Gyeonggi…gpkg> <heights.json>
나오는 것: heights.json = { source, license, origin, buildings: [[x, z, 높이 m | null, 층 | null, 넓이 m², [윤곽 x, z …]] …] }. 좌표는 게임 좌표(m).
"""
import json, math, sqlite3, struct, sys

LAT0, LON0 = 37.5000, 127.0000            # 게임 좌표 (0, 0). 자기 지도의 원점으로 바꾼다(real-place.md 2장)
R = 1100                                  # 이 거리(m) 안의 건물만

# ── EPSG:5179 (GRS80 횡메르카토르, 중앙 경선 127.5, 원점 위도 38, 축척 0.9996, 가산 1,000,000 · 2,000,000) ──
A, F = 6378137.0, 1 / 298.257222101
E2 = F * (2 - F); EP2 = E2 / (1 - E2); K0 = 0.9996; L0 = math.radians(127.5); P0 = math.radians(38)
def arc(p):
    e4, e6 = E2 ** 2, E2 ** 3
    return A * ((1 - E2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * p - (3 * E2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * math.sin(2 * p) + (15 * e4 / 256 + 45 * e6 / 1024) * math.sin(4 * p) - (35 * e6 / 3072) * math.sin(6 * p))
def fwd(lat, lon):
    p, l = math.radians(lat), math.radians(lon); s, c, t = math.sin(p), math.cos(p), math.tan(p) ** 2
    n = A / math.sqrt(1 - E2 * s * s); q = EP2 * c * c; a = (l - L0) * c
    x = K0 * n * (a + (1 - t + q) * a ** 3 / 6 + (5 - 18 * t + t * t + 72 * q - 58 * EP2) * a ** 5 / 120) + 1e6
    y = K0 * (arc(p) - arc(P0) + n * math.tan(p) * (a * a / 2 + (5 - t + 9 * q + 4 * q * q) * a ** 4 / 24 + (61 - 58 * t + t * t + 600 * q - 330 * EP2) * a ** 6 / 720)) + 2e6
    return x, y
X0, Y0 = fwd(LAT0, LON0)
# 게임 좌표는 위경도를 곧장 편 것이다(x = Δ경도 × 111320 × cos, z = −Δ위도 × 110540). 두 좌표계의 차이를 구역 안에서 1차식으로 맞춘다
def fit():
    d = 0.004; cx = 111320 * math.cos(math.radians(LAT0)); xe, ye = fwd(LAT0, LON0 + d); xn, yn = fwd(LAT0 + d, LON0)
    a, b, c, e = (xe - X0), (xn - X0), (ye - Y0), (yn - Y0); det = a * e - b * c; gx, gz = d * cx, -d * 110540
    return lambda X, Y: (((X - X0) * e - (Y - Y0) * b) / det * gx, ((Y - Y0) * a - (X - X0) * c) / det * gz)
game = fit()

def rings(blob):
    """GeoPackage 형상(GPKG 머리 + WKB)에서 바깥 윤곽들을 읽는다."""
    fl = blob[3]; env = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[(fl >> 1) & 7]; i = 8 + env; out = []
    def geom(i):
        bo = '<' if blob[i] else '>'; t = struct.unpack_from(bo + 'I', blob, i + 1)[0]; i += 5; dim = 2 + (1 if t // 1000 in (1, 2) or t & 0x80000000 else 0) + (2 if t // 1000 == 3 else 0); k = (t & 0xffff) % 1000
        n = struct.unpack_from(bo + 'I', blob, i)[0]; i += 4
        if k == 3:
            for r in range(n):
                m = struct.unpack_from(bo + 'I', blob, i)[0]; i += 4; v = struct.unpack_from(bo + 'd' * m * dim, blob, i); i += 8 * m * dim
                if r == 0: out.append([(v[j * dim], v[j * dim + 1]) for j in range(m)])
        elif k in (6, 7):
            for _ in range(n): i = geom(i)
        else: raise ValueError('다루지 않는 형상 %d' % t)
        return i
    geom(i); return out

def main(src, dst):
    db = sqlite3.connect('file:%s?mode=ro' % src.replace('?', '%3f').replace('#', '%23'), uri=True); q = db.execute
    tab, gcol, srs = q('SELECT table_name, column_name, srs_id FROM gpkg_geometry_columns').fetchone(); print('표', tab, '형상 칸', gcol, '좌표계', srs)
    if srs != 5179: sys.exit('좌표계가 EPSG:5179 가 아니다: %s' % srs)
    cols = [r[1] for r in q('PRAGMA table_info("%s")' % tab)]; pk = next((r[1] for r in q('PRAGMA table_info("%s")' % tab) if r[5]), 'fid')
    for c in ('Height_gf_m', 'Stories_gf'):
        if c not in cols: sys.exit('칸이 없다: %s (있는 칸: %s)' % (c, ', '.join(cols)))
    idx = 'rtree_%s_%s' % (tab, gcol); has = q("SELECT 1 FROM sqlite_master WHERE name = ?", (idx,)).fetchone(); sql = 'SELECT t."%s", t.Height_gf_m, t.Stories_gf FROM "%s" t' % (gcol, tab)
    rows = q(sql + ' JOIN "%s" r ON t."%s" = r.id WHERE r.minx < ? AND r.maxx > ? AND r.miny < ? AND r.maxy > ?' % (idx, pk), (X0 + R, X0 - R, Y0 + R, Y0 - R)) if has else q(sql)
    out = []; r1 = lambda v: round(v * 10) / 10
    for blob, h, n in rows:
        if blob is None: continue
        for ring in rings(blob):
            P = [game(*p) for p in ring]; P = P[:-1] if len(P) > 1 and P[0] == P[-1] else P; m = len(P)
            if m < 3: continue
            ar = sum(P[i][0] * P[(i + 1) % m][1] - P[(i + 1) % m][0] * P[i][1] for i in range(m)) / 2; cx, cz = sum(p[0] for p in P) / m, sum(p[1] for p in P) / m
            if math.hypot(cx, cz) > R: continue
            out.append([r1(cx), r1(cz), None if h is None else r1(h), None if n is None else int(n), round(abs(ar)), [r1(v) for p in P for v in p]])
    out.sort(key=lambda b: math.hypot(b[0], b[1]))
    json.dump({'source': 'Seo et al. (2026), Zenodo 10.5281/zenodo.25470797', 'license': 'CC BY 4.0', 'changes': '원점 둘레 %d m 만 뽑고 좌표를 게임 좌표로 옮김' % R, 'origin': [LAT0, LON0], 'buildings': out}, open(dst, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
    print('건물 %d동 (높이 있음 %d, 층수 있음 %d) → %s' % (len(out), sum(b[2] is not None for b in out), sum(b[3] is not None for b in out), dst))
if __name__ == '__main__':
    if len(sys.argv) != 3: sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
