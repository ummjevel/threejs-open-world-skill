# 새 얼굴 굽기: 머리 모양·나이·골격은 A, 이목구비는 B 에서. 같은 UV 틀을 쓰므로 텍스처와 형상을 부위별 비율로 섞는다.
import sys, os; sys.path.insert(0, './ava/src'); from avlib import *
from scipy.spatial import cKDTree
OUT = './ava/src/out/'; os.makedirs(OUT, exist_ok=True); RAW = './ava/src/raw/'          # RAW: 무손실 중간본 → encode.py 가 품질을 정해 JPG 로 만든다
CN, NN, MN, HN = 1024, 512, 256, 768                       # 해상도: 색, 노멀, 마스크(R 머리카락 · G 거칠기 · B 피부), 머리카락 조각
TONE = dict(light=(214, 163, 131), mid=(207, 154, 122), warm=(205, 150, 114), tan=(187, 135, 102), ruddy=(203, 144, 115))
HAIR = dict(black=(43, 38, 36), soft=(55, 45, 40), dark=(68, 52, 43), brown=(99, 70, 52), ash=(118, 98, 84), pepper=(92, 88, 86), grey=(142, 138, 134), white=(186, 183, 178))
F = dict(eye=1.0, brow=.9, nose=.95, mouth=.85, base=.7)       # 부위별 B 비율 기본값
def wmap(n, w, soft=.35):
    W = ell(n, .5, .335, .155, .165, soft) * w['base']
    for k, L in dict(nose=[(.5, .335, .05, .072)], mouth=[(.5, .408, .075, .042)], brow=[(.43, .248, .075, .022), (.57, .248, .075, .022)], eye=[(.432, .285, .066, .036), (.568, .285, .066, .036)]).items():
        for c in L: M = ell(n, *c, .45); W = W * (1 - M) + M * w[k]
    return W
lum = lambda c: c[..., 0] * .3 + c[..., 1] * .6 + c[..., 2] * .1
def recolor(c, m, target, g=.95):
    l = lum(c).astype(np.float32); m = m.astype(np.float32); mu = (l * m).sum() / max(m.sum(), 1); s = .03 * len(l); LH = gb(l * m * m, s) / np.maximum(gb(m * m, s), 1e-3); LH = np.where(gb(m, s) > .02, LH, mu)
    r = np.clip(l / np.maximum(LH, 1e-3), .2, 1.9) ** g * np.clip(LH / mu, .5, 1.6) ** .45; return np.clip(np.array(target, np.float32) / 255 * r[..., None], 0, 1)
def grade(c): p = Image.fromarray((np.clip(c, 0, 1) * 255 + .5).astype(np.uint8)); from PIL import ImageEnhance as E; return E.Color(E.Contrast(p).enhance(1.04)).enhance(1.06)
def bleed(rgb, a, it=10):
    w = (a > .1).astype(np.float32); rgb = rgb.copy()
    for _ in range(it):
        ww = cv2.blur(w, (9, 9)); m = (w == 0) & (ww > 1e-3)
        if not m.any(): break
        f = cv2.blur(rgb * w[..., None], (9, 9)) / np.maximum(ww, 1e-3)[..., None]; rgb[m] = f[m]; w[m] = 1
    if (w == 0).any(): rgb[w == 0] = rgb[w > 0].mean(0)
    return rgb
def offmain(cov): _, lb = cv2.connectedComponents(cv2.erode(cov.astype(np.uint8), np.ones((5, 5), np.uint8))); return cov & ~(cv2.dilate((lb == lb[int(.42 * len(cov)), len(cov) // 2]).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0)
def rough(sp): return np.clip(.92 - 1.55 * sp, .08, 1)
def vnorm(p, idx):
    key = np.round(p, 3); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel(); fn = np.cross(p[idx[:, 1]] - p[idx[:, 0]], p[idx[:, 2]] - p[idx[:, 0]]); a = np.zeros((inv.max() + 1, 3))
    for k in range(3): np.add.at(a, inv[idx[:, k]], fn)
    a /= np.maximum(np.linalg.norm(a, axis=1, keepdims=True), 1e-9); return a[inv]
def eyes(G):                                                    # 눈알 정점: UV 조각과 3D 위치를 함께 본다(같은 UV 구역에 다른 조각이 있는 모델이 있다)
    u, p = G['head']['u'], G['head']['p']; m = G['_']['sex'] == 'm'; return (u[:, 0] > .185) & (u[:, 0] < .34) & (u[:, 1] < .14) & (np.abs(np.abs(p[:, 0]) - 3.2) < 1.6) & (np.abs(p[:, 2] - (168.6 if m else 161.6)) < 1.6) & (p[:, 1] < (-8 if m else -1.5))      # 눈알 중심은 같은 성별이면 모든 모델이 똑같다 → 옮기지 않는다
def mirror(M, flipx=False):                                      # 앞머리가 왼쪽 이마를 덮은 모델: 눈썹 위쪽은 오른쪽 절반을 뒤집어 쓴다
    n = len(M); x = (np.arange(n) + .5) / n; k = np.clip((x - .47) / .06, 0, 1)[None, :]; y = (np.arange(n) + .5) / n; t = np.clip((.345 - y) / .05, 0, 1)[:, None]; W = (1 - k) * t; F_ = M[:, ::-1].copy()
    if flipx: F_[..., 0] *= -1
    return M * (1 - W[..., None]) + F_ * W[..., None] if M.ndim == 3 else M * (1 - W) + F_ * W
FRINGE = {'f013', 'f003', 'f110'}
def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def make(name, A, B=None, w=None, geo_=.75, tone=None, hair='black', wide=0, jaw=0, long=0, nose=0, keep=.5, drop=None, hairg=.95):
    w = {**F, **(w or {})}; GA = geo(A); hA, _, covA, isl = hairmask(A, CN); a = tga(A, 'head_color', CN)[..., :3]; na = tga(A, 'head_normal', NN)[..., :3] * 2 - 1; sa = tga(A, 'head_specular', MN)[..., :3].mean(-1)
    n = CN; islA = cv2.resize(isl.astype(np.uint8), (n, n), interpolation=cv2.INTER_NEAREST) > 0; cov = cv2.resize(covA.astype(np.uint8), (n, n), interpolation=cv2.INTER_NEAREST) > 0
    y, x = np.mgrid[0:n, 0:n] / n; face = (ell(n, .5, .34, .14, .15) > .8)
    sm = np.where(cov & ~islA, 1 - hA, 0) * (lum(a) > .12); LA, _ = lowpass(a, sm, .035 * n); ck = (ell(n, .5, .37, .13, .11) > .9) & (ell(n, .5, .41, .085, .05) < .1) & (ell(n, .5, .34, .055, .06) < .1); mA = np.median(LA[ck & (sm > .5)], 0); D = a / np.maximum(LA, .02)
    H = GA['head']; hp = H['p'].copy(); eyeV = eyes(GA); mouthV = (H['u'][:, 0] < .16) & (H['u'][:, 1] < .4); tplV = ~(eyeV | mouthV) & (H['u'][:, 1] > .36)
    disp = np.zeros_like(hp)
    if B:
        GB = geo(B); hB, _, covB, _ = hairmask(B, n); b = tga(B, 'head_color', n)[..., :3]; cB = cv2.resize(covB.astype(np.uint8), (n, n), interpolation=cv2.INTER_NEAREST) > 0
        smb = np.where(cB, 1 - hB, 0) * (lum(b) > .12); LB, _ = lowpass(b, smb, .035 * n); DB = b / np.maximum(LB, .02); fr = B in FRINGE
        if fr: DB = mirror(DB); hB = mirror(hB)
        W = wmap(n, w) * np.clip(1 - gb(hA, 5) * 1.6, 0, 1) * np.clip(1 - gb(hB.astype(np.float32), 9) * 2.6, 0, 1); W = W * np.clip((y - .200) / .035, 0, 1) if fr else W; W = gb(W.astype(np.float32), 3); D = D * (1 - W[..., None]) + DB * W[..., None]
        eb = (x > .15) & (x < .37) & (y > .83) & cB & cov; 
        Wn = cv2.resize(W, (NN, NN), interpolation=cv2.INTER_AREA)[..., None]; nb_ = tga(B, 'head_normal', NN)[..., :3] * 2 - 1; na = na * (1 - Wn) + (mirror(nb_, True) if fr else nb_) * Wn; na /= np.maximum(np.linalg.norm(na, axis=-1, keepdims=True), 1e-6)
        Wm = cv2.resize(W, (MN, MN), interpolation=cv2.INTER_AREA); sa = sa * (1 - Wm) + tga(B, 'head_specular', MN)[..., :3].mean(-1) * Wm
        # 형상: B 의 표면 위치를 UV 평면에 칠해 두고, A 의 정점을 같은 UV 의 B 위치 쪽으로 당긴다
        N = 512; PB, cv = raster(GB['head'], GB['head']['p'], N); PB = PB.astype(np.float32); cv = cv.astype(np.float32); PB = mirror(PB, True) if fr else PB; cv = mirror(cv) if fr else cv; u = H['u'][tplV]; ix = np.clip(u[:, 0] * N - .5, 0, N - 1.001).astype(np.float32); iy = np.clip((1 - u[:, 1]) * N - .5, 0, N - 1.001).astype(np.float32)
        smp = lambda M: cv2.remap(M.astype(np.float32), ix[None], iy[None], cv2.INTER_LINEAR)[0]; cw = smp(cv.astype(np.float32)); pb = smp(PB) / np.maximum(cw, 1e-3)[..., None] if PB.ndim == 3 else None
        WG = gb(wmap(256, {k: min(1, v * geo_ / .75) if k != 'base' else geo_ * .9 for k, v in w.items()}, .5), 5); wg = cv2.remap(WG, (ix / 2)[None], (iy / 2)[None], cv2.INTER_LINEAR)[0]; wg[cw < .98] = 0; d = (pb - hp[tplV]) * wg[:, None]; ln = np.linalg.norm(pb - hp[tplV], axis=1); d *= np.clip(2.2 - ln, 0, 1)[:, None] ** .5; disp[tplV] = d
        tv = np.where(tplV)[0]; tree = cKDTree(hp[tv])
        def idw(q): dd, ii = tree.query(q, 6); ww = 1 / (dd + .15) ** 2; ww *= np.clip(1.6 - dd / 3, 0, 1); return (disp[tv][ii] * ww[..., None]).sum(1) / np.maximum(ww.sum(1), 1e-4)[:, None]
        oth = ~tplV & ~eyeV; disp[oth] = idw(hp[oth])
    tgt = np.array(TONE[tone] if tone else mA * 255) / 255; Ln = tgt * (np.maximum(LA, .02) / mA) ** keep; skin = np.clip(Ln * D, 0, 1)
    out = skin * (1 - hA[..., None]) + (recolor(a, hA, HAIR[hair], hairg) if hair else a) * hA[..., None]
    ei = (x > .15) & (x < .37) & (y > .83) & cov & islA; out[ei] = a[ei]
    if B: out[eb & ei] = b[eb & ei]
    out[islA & ~((x > .15) & (y > .83))] = a[islA & ~((x > .15) & (y > .83))]; out[~cov] = gb(np.where(cov[..., None], out, 0).astype(np.float32), 3)[~cov] / np.maximum(gb(cov.astype(np.float32), 3), 1e-2)[~cov][..., None]
    if A in ('m169', 'm171', 'f110', 'f012', 'f002', 'f006'): k = offmain(cov) & (y > .60) & (x > .16) & ~ei & (hA < .5); out[k] = a[k]                        # 모자·장신구 조각은 원래 색
    grade(out).save(f'{RAW}{name}_c.png', compress_level=1); Image.fromarray(((na * .5 + .5) * 255 + .5).clip(0, 255).astype(np.uint8)).save(f'{RAW}{name}_n.png', compress_level=1)
    hm = cv2.resize(hA, (MN, MN), interpolation=cv2.INTER_AREA); im = cv2.resize((islA | offmain(cov)).astype(np.float32), (MN, MN), interpolation=cv2.INTER_AREA)
    Image.fromarray((np.dstack([hm, rough(sa), np.clip(1 - hm - im, 0, 1)]) * 255).astype(np.uint8)).save(f'{RAW}{name}_m.png', compress_level=1)
    # 형상 저장: 머리 + 머리카락 조각 + 안경
    parts = {'head': dict(H, p=hp + disp)}; m = np.ones(len(H['idx']), bool)
    if drop == 'cap': tu = H['u'][H['idx']]; m = ~((tu[..., 1].max(1) < .42) & ~eyeV[H['idx']].any(1) & (hp[H['idx']][..., 2].mean(1) > 165))      # 모자 조각 떼기
    n0 = vnorm(hp, H['idx']); parts['head']['n'] = H['n'] + (vnorm(hp + disp, H['idx']) - n0)
    parts['head']['idx'] = H['idx'][m]
    if 'hair' in GA:
        g = GA['hair']; parts['hair'] = dict(g, p=g['p'] + (idw(g['p']) if B else 0))
        op = tga(A, 'opacity_color', HN); al = op[..., 3] if op.shape[-1] == 4 else lum(op); c = recolor(op[..., :3], al > .5, HAIR[hair], hairg) if hair else op[..., :3]; grade(bleed(c, al)).save(f'{RAW}{name}_h.png', compress_level=1)
        Image.fromarray((al * 255).astype(np.uint8)).point(lambda v: (v >> 4) * 17).save(f'{RAW}{name}_ha.png', compress_level=1)
    if 'glasses' in GA: parts['glasses'] = GA['glasses']
    ez = 169. if GA['_']['sex'] == 'm' else 161.
    for q in parts.values():                                                    # 개인차: 얼굴 너비·턱 너비·길이 (머리카락까지 같은 식으로 움직인다)
        p = q['p']; h = p[:, 2] - ez; up = ss(-15, -10, h); low = ss(-1, -7, h) * up; q['p'] = np.column_stack([p[:, 0] * (1 + up * wide + low * jaw), p[:, 1], p[:, 2] + up * long * np.clip(-h, 0, 9) * -1]).astype(np.float32)
        q['n'] = (q['n'] / np.maximum(np.linalg.norm(q['n'], axis=1, keepdims=True), 1e-6)).astype(np.float32)
    return parts, GA['_']['sex']
