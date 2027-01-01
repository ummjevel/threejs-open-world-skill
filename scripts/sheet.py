#!/usr/bin/env python3
"""sheet.py — 화면 여러 장을 한 장으로 붙인다. 그림을 한 장씩 보는 것보다 훨씬 싸게 확인할 수 있다.

쓰는 법: python3 sheet.py 결과.jpg 화면1.jpg 화면2.jpg … [--cols 3] [--width 520]
필요한 것: Pillow (pip install pillow)
"""
import os, sys
from PIL import Image, ImageDraw

for _s in (sys.stdout, sys.stderr): hasattr(_s, 'reconfigure') and _s.reconfigure(encoding='utf-8')   # 출력은 UTF-8 로 고정한다. Windows 의 기본 인코딩(cp949 등)에 없는 글자를 찍다가 UnicodeEncodeError 로 멈췄다
args = sys.argv[1:]; opt = {'--cols': 3, '--width': 520}
for k in list(opt):
    if k in args: i = args.index(k); opt[k] = int(args[i + 1]); del args[i:i + 2]
if len(args) < 2: sys.exit(__doc__)
W, cols = opt['--width'], min(opt['--cols'], len(args) - 1); ims = []
for f in args[1:]:
    im = Image.open(f).convert('RGB'); im = im.resize((W, round(im.height * W / im.width)), Image.LANCZOS); d = ImageDraw.Draw(im); name = os.path.splitext(os.path.basename(f))[0]; d.rectangle([0, 0, 9 + 7 * len(name), 17], fill=(0, 0, 0)); d.text((5, 3), name, fill=(255, 255, 255)); ims.append(im)
rows = [ims[i:i + cols] for i in range(0, len(ims), cols)]; H = [max(im.height for im in r) for r in rows]; out = Image.new('RGB', (W * cols, sum(H)), (20, 20, 24)); y = 0
for r, h in zip(rows, H):
    for i, im in enumerate(r): out.paste(im, (i * W, y))
    y += h
out.save(args[0], quality=82); print(args[0], out.size)
