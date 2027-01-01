#!/usr/bin/env python3
"""test_osm2world.py — osm2world.py 를 합성 지도로 시험한다. 브라우저도 인터넷도 필요 없다.

쓰는 법: python3 scripts/tests/test_osm2world.py        끝 코드 0 = 통과, 1 = 실패
보는 것:
  일방통행  oneway=yes/true/1 → true · no/false/0 → false · -1 → true 이고 점 순서를 뒤집음(reversed) · 회전교차로와 자동차 전용도로는 태그가 없어도 true
  안뜰      다각형 관계의 안쪽 고리가 holes 로 나온다 · 볼록 조각(parts)의 넓이 합 = 바깥 − 안뜰 · 안뜰 안의 점은 어느 조각에도 들지 않는다
            옛 방식(태그가 바깥 선에 있음) · 열린 선 둘을 이어야 하는 윤곽 · 안뜰 둘 · 구성원에 좌표가 든 형식(Overpass out geom) · 너무 작은 구멍
  덮어쓰기  입력이 틀리면 있던 출력 파일을 건드리지 않는다
입력 osm_synth.json 은 실제 장소가 아니다(원점 위도 10, 경도 20 에 m 단위 도형을 그린 것). 기대값은 osm_expect.json 에 있다.
"""
import json, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__)); TOOL = os.path.join(HERE, '..', 'osm2world.py'); sys.path.insert(0, os.path.join(HERE, '..'))
import osm2world as O

fails = 0
def check(name, ok, more=''):
    global fails; fails += not ok; print('통과' if ok else '실패', name, more if not ok or more == '' else '')
    return ok
def read_js(fp):
    """osmdata.js 를 다시 읽는다: 구역마다 한 줄에 원소 하나."""
    s = open(fp, encoding='utf-8').read(); D = {}
    for k in ('buildings', 'roads', 'areas', 'points'):
        m = re.search(r'^ %s: \[\n(.*?)^ \],$' % k, s, re.S | re.M); D[k] = [json.loads(l.strip().rstrip(',')) for l in m.group(1).splitlines() if l.strip()] if m else None
    return D
area = lambda P: abs(O.area2([tuple(p) for p in P])) / 2
key = lambda ring: sorted(map(tuple, ring))                     # 고리는 시작점과 감는 방향이 달라도 같은 것으로 본다
inside = lambda C, p: sum(O.inpoly([tuple(q) for q in c], tuple(p)) for c in C)

def main():
    for _s in (sys.stdout, sys.stderr): hasattr(_s, 'reconfigure') and _s.reconfigure(encoding='utf-8')   # 출력은 UTF-8 로 고정한다. Windows 의 기본 인코딩(cp949 등)에 없는 글자를 찍다가 UnicodeEncodeError 로 멈췄다
    X = json.load(open(os.path.join(HERE, 'osm_expect.json'), encoding='utf-8')); src = os.path.join(HERE, 'osm_synth.json')
    with tempfile.TemporaryDirectory() as T:
        out = os.path.join(T, 'osmdata.js'); r = subprocess.run([sys.executable, TOOL, src, out, '--origin', '%s,%s' % tuple(X['origin'])], capture_output=True, text=True, encoding='utf-8')
        if not check('변환기가 돈다', r.returncode == 0 and os.path.exists(out), r.stderr[-300:]): return 1
        D = read_js(out); check('출력에 네 구역이 있다', all(D[k] is not None for k in D), str({k: D[k] is not None for k in D}))
        # ── 도로 ──
        R = {r['name']: r for r in D['roads']}
        for name, w in X['roads'].items():
            g = R.get(name)
            if not check(f'도로 {name}: 있다', g is not None): continue
            ok = g['oneway'] is w['oneway'] and g['line'] == w['line'] and bool(g.get('reversed')) == bool(w.get('reversed')) and bool(g.get('roundabout')) == bool(w.get('roundabout')) and ('lanes' not in w or g['lanes'] == w['lanes'])
            check(f"도로 {name}: oneway={w['oneway']}" + (' · 뒤집음' if w.get('reversed') else '') + (' · 회전교차로' if w.get('roundabout') else ''), ok, json.dumps({k: g.get(k) for k in ('oneway', 'reversed', 'roundabout', 'line')}))
        check('도로 수', len(D['roads']) == len(X['roads']), f"{len(D['roads'])} / {len(X['roads'])}")
        # ── 건물 ──
        B = {b['id']: b for b in D['buildings']}
        for i, w in X['buildings'].items():
            b = B.get(i)
            if not check(f'건물 {i}: 있다', b is not None, str(sorted(B))): continue
            H = b.get('holes', []); C = b['parts']
            check(f"건물 {i}: 안뜰 {len(w['holes'])}개가 holes 로 나온다", sorted(map(key, H)) == sorted(map(key, w['holes'])), json.dumps(H))
            got = sum(area(c) for c in C); check(f"건물 {i}: 조각 넓이 합 {w['area']} m²(바깥 − 안뜰)", abs(got - w['area']) < 0.5, f'{got:.1f}')
            check(f'건물 {i}: 조각이 모두 볼록하다', all(O.convex(O.clean([tuple(p) for p in c])) for c in C), '')
            bad = [p for p in w['outside'] if inside(C, p)]; check(f'건물 {i}: 안뜰과 바깥의 점은 어느 조각에도 들지 않는다', not bad, json.dumps(bad))
            bad = [p for p in w['inside'] if inside(C, p) != 1]; check(f'건물 {i}: 건물 안의 점은 조각 하나에만 든다', not bad, json.dumps(bad))
            check(f'건물 {i}: holesSolid 표시가 없다', 'holesSolid' not in b, '')
            for k in ('levels', 'known', 'name', 'h'):
                if k in w: check(f'건물 {i}: {k} = {w[k]}', b[k] == w[k], str(b[k]))
            if 'parts' in w: check(f"건물 {i}: 조각 {w['parts']}개", len(C) == w['parts'], str(len(C)))
        dup = [i for i in X['absent'] if i in B]; check('관계의 바깥 선·안쪽 선이 건물로 한 번 더 들어가지 않는다', not dup, str(dup))
        check('건물 수', len(B) == len(X['buildings']), f"{len(B)} / {len(X['buildings'])}")
        # ── 구역과 점 ──
        A = [{'kind': a['kind'], 'area': round(area(a['P'])), 'holes': sorted(map(key, a.get('holes', [])))} for a in D['areas']]; W = [{**a, 'holes': sorted(map(key, a['holes']))} for a in X['areas']]
        check('구역: 공원에 연못 구멍이 있고, 연못은 따로 들어간다', sorted(A, key=lambda a: a['kind']) == sorted(W, key=lambda a: a['kind']), json.dumps(A))
        check('점', D['points'] == X['points'], json.dumps(D['points']))
        # ── 통계(함수를 직접 불러 본다) ──
        _, S = O.convert(json.load(open(src, encoding='utf-8'))['elements'], *X['origin']); check('통계', S == X['stats'], json.dumps(S))
        check('요약에 뒤집은 길과 안뜰 수를 찍는다', '방향을 뒤집은 길 2개' in r.stdout and '안뜰 6개' in r.stdout, r.stdout[-300:])
        # ── 틀린 입력으로 있던 파일을 덮지 않는다 ──
        keep = os.path.join(T, 'keep.js'); open(keep, 'w').write('KEEP'); bad = os.path.join(T, 'bad.json'); open(bad, 'w').write('{"elements": [')
        for label, a in (('깨진 JSON', bad), ('없는 파일', os.path.join(T, 'none.json'))):
            r2 = subprocess.run([sys.executable, TOOL, a, keep, '--origin', '10,20'], capture_output=True, text=True, encoding='utf-8')
            check(f'{label}: 실패로 끝나고 있던 출력은 그대로다', r2.returncode != 0 and open(keep).read() == 'KEEP' and os.listdir(T).count('keep.js') == 1 and not [f for f in os.listdir(T) if f.endswith('.tmp')], f'code {r2.returncode}')
    print(f'끝: 실패 {fails}'); return 1 if fails else 0

if __name__ == '__main__': sys.exit(main())
