#!/usr/bin/env python3
"""test_merge_survey.py — merge_survey.py 를 합성 조사 자료로 시험한다. 브라우저도 인터넷도 필요 없다.

쓰는 법: python3 scripts/tests/test_merge_survey.py        끝 코드 0 = 통과, 1 = 실패
보는 것:
  형식 통일  옛 형식(건물 배열, conf, seen)과 새 형식({ meta, buildings, fronts }, ev)이 같은 결과로 합쳐진다
  가게 전면  fronts 의 가게가 건물의 shops 와 합쳐진다(근거가 좋은 쪽이 바탕, 빈칸만 채움). 건물 조사에 없는 건물도 생긴다
  근거 등급  등급별 수가 BLDG_META.ev 와 출력에 찍힌다 · 메모로 보이는 상호는 업종 이름으로 바뀐다
  조사 정보  meta 의 본 날짜 · 본 곳 · 조작 횟수가 BLDG_META.surveys 에 남고 조작 횟수는 더해진다(옛 이름 source · browserOps 도 읽는다)
  새지 않음  조사 메모(src, notes, unit, wall, glass, night)가 게임 모듈에 들어가지 않는다
  덮어쓰기   읽을 건물이 없으면 있던 출력 파일을 건드리지 않는다. 깨진 파일 하나는 건너뛰고 계속한다
입력은 survey_*.json(지어낸 건물과 가게), 기대값은 survey_expect.json 이다.
"""
import json, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__)); TOOL = os.path.join(HERE, '..', 'merge_survey.py'); fails = 0
def check(name, ok, more=''):
    global fails; fails += not ok; print('통과' if ok else '실패', name, more if not ok else ''); return ok
def read_js(fp):
    s = open(fp, encoding='utf-8').read(); m = re.search(r'^export const BLDG_META = (.*);$', s, re.M)
    return json.loads(m.group(1)), {json.loads(a): json.loads(b) for a, b in re.findall(r'^  ("[^"]+"): (\{.*\}),$', s, re.M)}, s

def main():
    for _s in (sys.stdout, sys.stderr): hasattr(_s, 'reconfigure') and _s.reconfigure(encoding='utf-8')   # 출력은 UTF-8 로 고정한다. Windows 의 기본 인코딩(cp949 등)에 없는 글자를 찍다가 UnicodeEncodeError 로 멈췄다
    X = json.load(open(os.path.join(HERE, 'survey_expect.json'), encoding='utf-8')); src = [os.path.join(HERE, f) for f in ('survey_a_old.json', 'survey_b.json', 'survey_c_fronts.json', 'survey_d_broken.json', 'survey_e_empty.json')]
    with tempfile.TemporaryDirectory() as T:
        out = os.path.join(T, 'bldgdata.js'); r = subprocess.run([sys.executable, TOOL, out] + src, capture_output=True, text=True, encoding='utf-8')
        if not check('합치기가 돈다(깨진 파일이 섞여 있어도)', r.returncode == 0 and os.path.exists(out), r.stderr[-300:]): return 1
        M, B, raw = read_js(out)
        check('건물 목록', sorted(B) == sorted(X['BLDG']), str(sorted(B)))
        for i, w in X['BLDG'].items():
            b = B.get(i, {}); bad = {k: b.get(k) for k in w if k != 'shops' and b.get(k) != w[k]}
            check(f'건물 {i}: 칸(옛 conf → ev, 빈칸 채우기)', not bad, json.dumps(bad, ensure_ascii=False))
            check(f"건물 {i}: 가게 {len(w['shops'])}줄(전면 합치기, 근거 등급, 폭, 유형)", b.get('shops') == w['shops'], json.dumps(b.get('shops'), ensure_ascii=False))
        bad = {k: M.get(k) for k in X['META'] if M.get(k) != X['META'][k]}; check('BLDG_META: 등급별 수, 조작 횟수 합, 조사별 정보', not bad, json.dumps(bad, ensure_ascii=False))
        leak = [w for w in X['absent'] if w in raw]; check('조사 메모와 호수가 게임 모듈에 들어가지 않는다', not leak, str(leak))
        miss = [w for w in X['stdout'] if w not in r.stdout]; check('출력에 등급별 수 · 바꾼 상호 수 · 조작 횟수 · 건너뛴 파일을 찍는다', not miss, str(miss) + r.stdout[-400:])
        # 같은 입력으로 다시 돌려도 같은 결과(합친 시각만 다르다)
        out2 = os.path.join(T, 'again.js'); subprocess.run([sys.executable, TOOL, out2] + src[::-1], capture_output=True, text=True, encoding='utf-8'); M2, B2, _ = read_js(out2)
        check('파일 순서를 바꿔도 건물과 등급별 수가 같다', {k: sorted(map(json.dumps, v['shops'])) for k, v in B2.items()} == {k: sorted(map(json.dumps, v['shops'])) for k, v in B.items()} and M2['ev'] == M['ev'], json.dumps(M2['ev']))
        # 읽을 건물이 없으면 있던 파일을 건드리지 않는다
        keep = os.path.join(T, 'keep.js'); open(keep, 'w').write('KEEP'); r3 = subprocess.run([sys.executable, TOOL, keep, src[3], src[4], os.path.join(T, 'none.json')], capture_output=True, text=True, encoding='utf-8')
        check('읽은 건물이 없으면 실패로 끝나고 있던 출력은 그대로다', r3.returncode != 0 and open(keep).read() == 'KEEP' and not [f for f in os.listdir(T) if f.endswith('.tmp')], f'code {r3.returncode}')
    print(f'끝: 실패 {fails}'); return 1 if fails else 0

if __name__ == '__main__': sys.exit(main())
