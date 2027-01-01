#!/usr/bin/env python3
"""publish_plan.py — 아티팩트를 업데이트할 때 무엇을 올리고 지울지 계산한다(올리지는 않는다).

쓰는 법:
  python3 publish_plan.py                 게시본 사본(pub)과 통합본(game)을 견주어 묶음별 파일 목록을 JSON 으로 낸다
  python3 publish_plan.py --done          업데이트가 끝난 뒤 게시본 사본을 통합본과 같게 맞춘다
환경변수: GAME_ROOT(작업 뿌리) · GAME_DIR(통합본) · PUB_DIR(게시본 사본, 기본 <작업 뿌리>/pub)

왜: 한 번에 올릴 수 있는 양과 한 버전이 담는 파일 수가 정해져 있다(아래 LIMIT). 올리는 파일과 지우는 파일은 한 호출에 합쳐서 센다. 바뀐 것만 올리면 빠르고, 지운 파일을 빠뜨리지 않는다.
묶음이 여럿이면 index.html 과 js 를 마지막 묶음에 둔다 → 새 코드가 아직 없는 자산을 찾는 틈이 생기지 않는다.
"""
import filecmp, json, os, shutil, sys

LIMIT = {'files': 256, 'file_mb': 32, 'call_mb': 64, 'total': 512}   # files = 한 호출의 올리기 + 지우기 합계, total = 한 버전이 담는 파일 수.   # 2026-12 에 확인한 아티팩트 도구의 한도. 도구 설명이 바뀌었으면 고친다
SKIP = {'.DS_Store', 'node_modules', 'shots', '.git'}
ROOT = os.environ.get('GAME_ROOT', os.getcwd()); GAME = os.path.abspath(os.environ.get('GAME_DIR', os.path.join(ROOT, 'game'))); PUB = os.path.abspath(os.environ.get('PUB_DIR', os.path.join(ROOT, 'pub')))

def files(d):
    out = set()
    for r, ds, fs in os.walk(d):
        ds[:] = [x for x in ds if x not in SKIP]; out |= {os.path.relpath(os.path.join(r, f), d).replace(os.sep, '/') for f in fs if f not in SKIP}
    return out

def main():
    for _s in (sys.stdout, sys.stderr): hasattr(_s, 'reconfigure') and _s.reconfigure(encoding='utf-8')   # 출력은 UTF-8 로 고정한다. Windows 의 기본 인코딩(cp949 등)에 없는 글자를 찍다가 UnicodeEncodeError 로 멈췄다
    if not os.path.isfile(os.path.join(GAME, 'index.html')): sys.exit(f'통합본에 index.html 이 없다: {GAME}')
    if os.path.commonpath([GAME, PUB]) in (GAME, PUB): sys.exit('GAME_DIR 과 PUB_DIR 은 서로 다른 폴더여야 한다')
    g, p = files(GAME), files(PUB); up = sorted(f for f in g if f not in p or not filecmp.cmp(os.path.join(GAME, f), os.path.join(PUB, f), shallow=False)); rm = sorted(p - g)
    if '--done' in sys.argv:
        for f in up: os.makedirs(os.path.dirname(os.path.join(PUB, f)), exist_ok=True); shutil.copy2(os.path.join(GAME, f), os.path.join(PUB, f))
        for f in rm: os.remove(os.path.join(PUB, f))
        print(f'게시본 사본을 맞췄다: 바뀐 파일 {len(up)}개, 지운 파일 {len(rm)}개'); return
    mb = lambda f: os.path.getsize(os.path.join(GAME, f)) / 1048576; big = [f for f in up if mb(f) > LIMIT['file_mb']]
    code = [f for f in up if f.endswith(('.js', '.html', '.css'))]; order = [f for f in up if f not in code] + sorted(code, key=lambda f: f == 'index.html'); calls, cur, size = [], [], 0.0
    for f in order:
        if cur and (len(cur) >= LIMIT['files'] or size + mb(f) > LIMIT['call_mb'] * 0.95): calls.append(cur); cur, size = [], 0.0
        cur.append(f); size += mb(f)
    if cur: calls.append(cur)
    print(f'올릴 파일 {len(up)}개({sum(map(mb, up)):.1f}MB) · 지울 파일 {len(rm)}개 · 호출 {len(calls)}번')
    if big: print('!! 파일 하나가 한도를 넘는다(압축하거나 나눈다):', ', '.join(f'{f} {mb(f):.1f}MB' for f in big))
    for i, c in enumerate(calls, 1): print(f'--- 묶음 {i}/{len(calls)}: {len(c)}개 {sum(map(mb, c)):.1f}MB'); print(json.dumps([{'as': f, 'path': os.path.join(GAME, f)} for f in c], ensure_ascii=False))
    new = [f for f in up if f not in p]; peak = len(p) + len(new)
    if len(g) > LIMIT['total']: print(f"!! 통합본의 파일이 {len(g)}개다. 한 버전은 {LIMIT['total']}개까지 담는다 → 작은 자산을 묶는다(pack_assets.py)")
    elif peak > LIMIT['total']: print(f"!! 새 파일을 더한 순간 {peak}개가 되어 한도({LIMIT['total']}개)를 넘는다 → 코드가 더는 쓰지 않는 옛 파일을 먼저 지우는 호출을 앞에 둔다(그 사이 열린 화면이 깨지지 않는 파일만)")
    if rm:
        room = LIMIT['files'] - (len(calls[-1]) if calls else LIMIT['files']); first = rm[:max(0, room)]; rest = rm[len(first):]
        if first: print(f'REMOVE(마지막 올리기 호출에 함께 넣는다, {len(first)}개)', json.dumps(first, ensure_ascii=False))
        for k in range(0, len(rest), LIMIT['files']): print(f"REMOVE(지우기만 하는 호출: files 는 [], {len(rest[k:k + LIMIT['files']])}개)", json.dumps(rest[k:k + LIMIT['files']], ensure_ascii=False))
    if up or rm: print('올린 뒤: python3 publish_plan.py --done')

if __name__ == '__main__': main()
