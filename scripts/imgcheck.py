#!/usr/bin/env python3
# 시험 화면이 멀쩡한지 숫자로 거른다. 사람이 보기 전에 돌린다. 쓰는 법: imgcheck.py 그림.jpg [그림2 …]   하나라도 걸리면 종료 코드 1
#   구멍  주위는 밝은데 그 점만 완전히 검은 픽셀의 비율(셰이더에서 NaN 이 나면 이렇게 찍힌다). 밤 화면의 검은 하늘은 세지 않는다
#   단색  화면 전체의 밝기 표준편차가 3 아래(그리기 전에 찍었거나 화면이 비었다)
#   탐    밝기 255 인 픽셀이 30 % 를 넘는다(노출이나 블룸이 터졌다)
# JPEG 은 완전한 0 을 흐리므로 12 아래를 검정으로 본다. PNG 면 --png 를 붙여 0 만 센다.
import sys, cv2, numpy as np
for _s in (sys.stdout, sys.stderr): hasattr(_s, 'reconfigure') and _s.reconfigure(encoding='utf-8')   # 출력은 UTF-8 로 고정한다. Windows 의 기본 인코딩(cp949 등)에 없는 글자를 찍다가 UnicodeEncodeError 로 멈췄다
args = [a for a in sys.argv[1:] if not a.startswith('--')]; lim = 1 if '--png' in sys.argv else 12; bad = 0
for f in args:
    a = cv2.imread(f)
    if a is None: print(f'못 읽음  {f}'); bad += 1; continue
    g = cv2.cvtColor(a, cv2.COLOR_BGR2GRAY); m = cv2.medianBlur(g, 7); hole = float(((a.max(axis=2) < lim) & (m > 60)).mean()); sd = float(g.std()); burn = float((g >= 255).mean())
    why = [w for w, c in (('구멍', hole > 2e-3 if lim > 1 else hole > 2e-5), ('단색', sd < 3), ('탐', burn > 0.3)) if c]; bad += bool(why)
    print(f"{'나쁨' if why else '좋음'}  구멍 {hole:.5f}  편차 {sd:5.1f}  탐 {burn:.3f}  {f}  {' '.join(why)}")
sys.exit(1 if bad else 0)
