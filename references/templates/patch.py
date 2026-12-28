#!/usr/bin/env python3
"""patch.py — {{담당 이름}} 담당이 소유하지 않은 파일에 넣는 가장 작은 변경.

쓰는 법: python3 patch.py <게임 폴더>      (되풀이해도 안전하다)
바꾸는 것:
  core.js   ① {{왜 필요한지 한 줄}}
규칙: 옛 문자열이 없으면 멈춘다(다른 담당이 먼저 바꿨다는 뜻이다). 이미 적용됐으면 넘어간다. 한 줄 단위로 바꾼다.
      옛 문자열에 줄 번호나 바뀌기 쉬운 주석을 넣지 않는다. 짧고 하나뿐인 문자열을 고른다.
"""
import os, sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else sys.exit(__doc__)
PATCHES = {
    # 'core.js': [("옛 문자열", "새 문자열")],
}

def apply(name, pairs, optional=False):
    path = os.path.join(ROOT, name); s = open(path, encoding='utf-8').read(); n = 0
    for old, new in pairs:
        if new in s: continue                                             # 이미 적용됨
        if old not in s:
            if optional: print(f'건너뜀(자리 없음): {name}: {old[:60]}'); continue
            sys.exit(f'{name}: 옛 문자열을 찾지 못했다 → {old[:80]}')
        if s.count(old) > 1: sys.exit(f'{name}: 같은 문자열이 {s.count(old)}곳에 있다. 더 길게 잡는다 → {old[:80]}')
        s = s.replace(old, new, 1); n += 1
    if n: open(path, 'w', encoding='utf-8').write(s)
    print(f'{name}: {n}곳 바꿈')

for name, pairs in PATCHES.items(): apply(name, pairs)
