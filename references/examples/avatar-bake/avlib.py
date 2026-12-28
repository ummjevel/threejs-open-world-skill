# 공통 도구: 덤프한 기하·텍스처 읽기, UV 래스터화, 머리카락/피부 마스크
import numpy as np, cv2, json, os
from PIL import Image
import numba as nb
R = './ava/src/'
def tga(code, name, size=1024):
    for s in ('', '_a'):
        p = f'{R}tga/{code}_{name}{s}.tga'
        if os.path.exists(p): break
    else: return None
    im = Image.open(p); im = im.convert('RGBA' if im.mode == 'RGBA' else 'RGB'); a = np.asarray(im)
    return cv2.resize(a, (size, size), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
def geo(code):
    J = json.load(open(f'{R}geo/{code}.json')); b = open(f'{R}geo/{code}.bin', 'rb').read(); G = {}
    for q in J['parts']:
        f = lambda k, n, t: np.frombuffer(b, t, q['nv'] * n, q[k]).reshape(-1, n).copy()
        G[q['k']] = dict(p=f('p', 3, np.float32), n=f('n', 3, np.float32), u=f('u', 2, np.float32), si=f('si', 4, np.uint32), sw=f('sw', 4, np.float32), idx=np.frombuffer(b, np.uint32, q['ni'], q['idx']).reshape(-1, 3).copy())
    G['_'] = J; return G
@nb.njit(cache=True)
def _rast(px, tri, val, W, H, out, cov):
    for t in range(tri.shape[0]):
        a, b, c = tri[t]; x0, y0 = px[a]; x1, y1 = px[b]; x2, y2 = px[c]; d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(d) < 1e-9: continue
        for y in range(max(0, int(np.floor(min(y0, y1, y2) - 0.5))), min(H, int(np.ceil(max(y0, y1, y2) + 0.5)) + 1)):
            for x in range(max(0, int(np.floor(min(x0, x1, x2) - 0.5))), min(W, int(np.ceil(max(x0, x1, x2) + 0.5)) + 1)):
                X = x + 0.5; Y = y + 0.5; w1 = ((X - x0) * (y2 - y0) - (x2 - x0) * (Y - y0)) / d; w2 = ((x1 - x0) * (Y - y0) - (X - x0) * (y1 - y0)) / d; w0 = 1 - w1 - w2
                e = -0.06
                if w0 >= e and w1 >= e and w2 >= e:
                    inside = w0 >= 0 and w1 >= 0 and w2 >= 0
                    if cov[y, x] == 2 or (cov[y, x] == 1 and not inside): continue
                    for k in range(val.shape[1]): out[y, x, k] = w0 * val[a, k] + w1 * val[b, k] + w2 * val[c, k]
                    cov[y, x] = 2 if inside else 1
def raster(g, val, size=512):
    """UV 평면에 정점 값을 칠한다. 결과 (size,size,k), 덮임 마스크"""
    val = np.asarray(val, np.float64).reshape(len(g['u']), -1); t = g['idx'].astype(np.int64); u = g['u'].astype(np.float64)[t]; u = u - np.floor(u.mean(1, keepdims=True)); px = u.reshape(-1, 2); val = val[t].reshape(-1, val.shape[1])   # UV 가 0~1 밖이면 안으로 옮긴다
    px[:, 0] *= size; px[:, 1] = (1 - px[:, 1]) * size; out = np.zeros((size, size, val.shape[1])); cov = np.zeros((size, size), np.uint8); _rast(px, np.arange(len(px)).reshape(-1, 3), val, size, size, out, cov); return out, cov > 0
def ell(size, cx, cy, rx, ry, soft=0.25):
    y, x = np.mgrid[0:size, 0:size]; d = np.sqrt((((x + .5) / size - cx) / rx) ** 2 + (((y + .5) / size - cy) / ry) ** 2); return np.clip((1 + soft - d) / (2 * soft), 0, 1).astype(np.float32)
gb = lambda a, s: cv2.GaussianBlur(a, (0, 0), s)
lab = lambda a: cv2.cvtColor(a[..., :3].astype(np.float32), cv2.COLOR_RGB2LAB)
def lowpass(img, m, s):
    w = gb(m.astype(np.float32), s); return gb(img * m[..., None], s) / np.maximum(w, 1e-4)[..., None], w
BALD = {'m015', 'm023'}                                   # 머리카락이 없는 머리
SIDE = {'m012', 'm010', 'm153', 'm104', 'm018', 'm107', 'm004', 'm171', 'm110', 'm022', 'm112'}    # 옆머리에서만 표본을 뽑는다
CLOSE = {'f001': 41, 'f019': 31, 'f006': 31, 'm019': 31, 'f018': 25, 'm001': 61, 'm010': 31, 'f015': 25}
HISL = {'f001', 'f002', 'f003', 'f006', 'f007', 'f008', 'f009', 'f011', 'f012', 'f013', 'f015', 'f018', 'f019', 'f020', 'f017', 'm017'}
_hm = {}
def hairmask(code, size=1024):
    """머리 텍스처에서 머리카락 확률(0~1)과 얼굴 피부 평균색. 두피 위쪽·얼굴 가운데에서 뽑은 표본으로 2-클래스 색 모형을 만든다."""
    if code in _hm: return _hm[code]
    from sklearn.mixture import GaussianMixture
    n = 512; c = tga(code, 'head_color', n); G = geo(code)['head']; _, cov = raster(G, G['u'], n); L = lab(c); Lb = gb(L, 1.2); F = np.dstack([Lb, gb(np.abs(L[..., 0] - gb(L[..., 0], 3)), 3)])
    y, x = np.mgrid[0:n, 0:n] / n
    skin = (ell(n, .5, .37, .13, .11) > .9) & (ell(n, .5, .41, .085, .05) < .1) & (ell(n, .5, .34, .055, .06) < .1) & cov
    face = ell(n, .5, .335, .16, .16, .12)
    if code == 'f110': hs = cov & (((x > .15) & (x < .30)) | ((x > .70) & (x < .85))) & (y > .22) & (y < .42)
    elif code in SIDE: hs = cov & (((x > .10) & (x < .27)) | ((x > .73) & (x < .9))) & (y > .13) & (y < .24)
    else: hs = cov & (y < .115) & (np.abs(x - .5) > .13)
    core = ell(n, .5, .355, .125, .13, .12); med = np.median(c[skin], 0); rng = np.random.default_rng(1)
    if code in BALD: hm = np.zeros((n, n), np.float32)
    else:
        pick = lambda m, k=6000: F[m][rng.integers(0, m.sum(), k)]
        neck = cov & (np.abs(x - .5) < .1) & (y > .52) & (y < .62); sk = np.vstack([pick(skin)] + ([pick(neck, 3000)] if neck.sum() > 200 else []))
        gs = GaussianMixture(3, random_state=0, reg_covar=6).fit(sk); gh = GaussianMixture(3, random_state=0, reg_covar=6).fit(pick(hs)); X = F.reshape(-1, 4)
        lr = (gh.score_samples(X) - gs.score_samples(X)).reshape(n, n); p = 1 / (1 + np.exp(-np.clip(lr, -20, 20) * .7)); p = gb(p.astype(np.float32), 1.0)
        prior = np.ones((n, n), np.float32); core = ell(n, .5, .355, .125, .13, .12); prior *= 1 - core                       # 눈·코·입 둘레는 피부
        below = np.clip((y - .43) / .03, 0, 1) * np.clip((.80 - y) / .02, 0, 1) * (np.abs(x - .5) < .33); lum_s, lum_h = L[skin][:, 0].mean(), np.median(L[hs][:, 0])
        prior *= 1 - below * (.0 if False else 1) * (L[..., 0] > (lum_h + 10)).astype(np.float32)                              # 턱 아래 그늘은 아주 어두울 때만 머리카락으로 본다
        hm = np.clip((p * prior - .3) / .4, 0, 1)
    isl = (x < .37) & (y > .60) & ~((x > .02) & (y < .60)); isl = (y > .63) & (x < .16) | (y > .83) & (x > .15) & (x < .37); hm[isl] = 0                                                  # 입 안, 눈알 조각
    if code in ('m169', 'm171', 'f110'): hm[(y > .62)] = 0                                                                   # 모자 조각
    if code == 'f110': hm[y < .16] = 0
    if code in ('m022', 'm112', 'm110'): hm[:] = 0                                                                              # 모자를 쓴 머리: 색을 바꾸지 않는다
    if code in CLOSE: hm = np.maximum(hm, cv2.morphologyEx(hm.astype(np.float32), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (CLOSE[code],) * 2)) * (1 - core))                  # 밝은 머리: 머리선의 빈틈을 메운다
    _, lb = cv2.connectedComponents(cv2.erode(cov.astype(np.uint8), np.ones((3, 3), np.uint8))); mainc = cv2.dilate((lb == lb[int(.42 * n), n // 2]).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0      # 얼굴~목 조각
    if code in HISL: k = cov & ~mainc & ~isl & (y > .55) & (x > .16) & ~((code == 'f012') & (x < .5)) & ~((code == 'f002') & (x < .32)); hm[k] = 1        # 묶은 머리·긴 머리 조각은 통째로 머리카락
    hm = np.where(cov, hm, 0).astype(np.float32); _hm[code] = (cv2.resize(hm, (size, size), interpolation=cv2.INTER_LINEAR), med, cov, isl); return _hm[code]
