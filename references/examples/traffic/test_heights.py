"""합성 GeoPackage 로 get_heights.py 를 시험한다: 좌표 변환, 색인 있음·없음, 빈 값, 여러 조각, 범위 밖."""
import json, math, os, sqlite3, struct, subprocess, sys, tempfile
H = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, H); import get_heights as G
def pt(x, z): return G.fwd(G.LAT0 - z / 110540, G.LON0 + x / (111320 * math.cos(math.radians(G.LAT0))))
def poly(P): return struct.pack('<BII', 1, 3, 1) + struct.pack('<I', len(P) + 1) + b''.join(struct.pack('<dd', *pt(*p)) for p in P + P[:1])
hd = b'GP\0\1' + struct.pack('<i', 5179); sq = lambda x, z, s=10: [(x - s, z - s), (x + s, z - s), (x + s, z + s), (x - s, z + s)]
rows = [(hd + poly(sq(100, -200)), 33.5, 9), (hd + poly(sq(-300, 50, 5)), None, None), (hd + struct.pack('<BII', 1, 6, 2) + poly(sq(500, 500)) + poly(sq(540, 500)), 60.0, 20), (hd + poly(sq(3000, 0)), 10.0, 3)]
for idx in (True, False):
    d = tempfile.mkdtemp(); f = d + '/t.gpkg'; c = sqlite3.connect(f); c.execute('CREATE TABLE gpkg_geometry_columns(table_name, column_name, geometry_type_name, srs_id, z, m)'); c.execute("INSERT INTO gpkg_geometry_columns VALUES('b','geom','GEOMETRY',5179,0,0)"); c.execute('CREATE TABLE b(fid INTEGER PRIMARY KEY, geom BLOB, Height_gf_m REAL, Stories_gf INTEGER)')
    if idx: c.execute('CREATE VIRTUAL TABLE rtree_b_geom USING rtree(id, minx, maxx, miny, maxy)')
    for i, (g, h, n) in enumerate(rows):
        c.execute('INSERT INTO b VALUES(?,?,?,?)', (i + 1, g, h, n)); P = [p for r in G.rings(g) for p in r]
        if idx: c.execute('INSERT INTO rtree_b_geom VALUES(?,?,?,?,?)', (i + 1, min(p[0] for p in P), max(p[0] for p in P), min(p[1] for p in P), max(p[1] for p in P)))
    c.commit(); c.close(); subprocess.run([sys.executable, H + '/get_heights.py', f, d + '/o.json'], check=True); B = json.load(open(d + '/o.json'))['buildings']
    assert len(B) == 4, len(B); a = next(b for b in B if b[3] == 9); assert abs(a[0] - 100) < .2 and abs(a[1] + 200) < .2 and a[2] == 33.5 and abs(a[4] - 400) < 3, a; assert any(b[2] is None and b[3] is None for b in B); assert sum(b[3] == 20 for b in B) == 2
print('통과')
