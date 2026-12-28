import sys, glob, os
from PIL import Image, ImageDraw, ImageFont
out, A, B, w, *ks = sys.argv[1:]; w = int(w); F = glob.glob('/usr/share/fonts/**/NotoSansCJK*Bold*', recursive=True) + glob.glob('/usr/share/fonts/**/Nanum*Bold*.ttf', recursive=True); ft = ImageFont.truetype(F[0], 20) if F else None
R = []
for k in ks:
    a, b = glob.glob(f'shots/{A}/{k}*.jpg'), glob.glob(f'shots/{B}/{k}*.jpg')
    if not a or not b: print('없음', k); continue
    x, y = Image.open(a[0]).convert('RGB'), Image.open(b[0]).convert('RGB'); h = w * x.height // x.width; R.append((os.path.basename(a[0])[:-4], x.resize((w, h), Image.LANCZOS), y.resize((w, h), Image.LANCZOS)))
h = R[0][1].height; S = Image.new('RGB', (w * 2 + 6, (h + 6) * len(R)), '#111'); d = ImageDraw.Draw(S)
for i, (n, x, y) in enumerate(R):
    S.paste(x, (0, i * (h + 6))); S.paste(y, (w + 6, i * (h + 6)))
    for q, t in ((8, n + ' · 지금'), (w + 14, '시험판')): d.text((q, i * (h + 6) + 6), t, font=ft, fill='white', stroke_width=3, stroke_fill='#111')
S.save(out, quality=88)
