# raw/*.png → out/*.jpg|png : 해상도와 품질을 한곳에서 정한다(새 자산 합계 20MB 이하)
import glob, os
from PIL import Image
from concurrent.futures import ThreadPoolExecutor
SRC, OUT = './ava/src/raw/', './ava/src/out/'
#            크기(None=그대로), 품질, 색차 표본(0 = 4:4:4)
SPEC = {'head_c': (None, 80, 1), 'head_n': (None, 74, 0), 'head_m': (None, 72, 0), 'head_h': (576, 72, 2), 'body_c': (None, 78, 2), 'body_n': (None, 72, 0), 'body_m': (None, 70, 0)}
HA = 640                                               # 머리카락 알파(PNG, 16단계 회색)
def one(p):
    k = os.path.basename(p)[:-4]; t = k.split('_')[-1]
    im = Image.open(p)
    if t == 'ha': im.resize((HA, HA), Image.LANCZOS).point(lambda v: (v >> 4) * 17).save(OUT + k + '.png', optimize=True); return
    s, q, ss = SPEC[('body_' if k.startswith('b_') else 'head_') + t]; (im.resize((s, s), Image.LANCZOS) if s else im).save(OUT + k + '.jpg', quality=q, subsampling=ss, optimize=True)
def run():
    for f in glob.glob(OUT + '*'):
        if not f.endswith('.bin'): os.remove(f)
    with ThreadPoolExecutor(2) as ex: list(ex.map(one, glob.glob(SRC + '*.png')))
if __name__ == '__main__': run()
