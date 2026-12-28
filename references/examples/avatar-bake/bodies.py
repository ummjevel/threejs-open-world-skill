# 몸(옷) 굽기: 색 768 · 노멀 512 · 마스크 384(R 색 바꾸기 금지, G 거칠기, B 피부). 옛 16종은 마스크만 만든다.
import sys, os, time; sys.path.insert(0, './ava/src'); from avlib import *; from pack import pack
from heads import grade, rough, OUT, RAW
from sklearn.mixture import GaussianMixture
SK = json.load(open(R + 'geo/skel.json'))
def world(sex):
    from numpy.linalg import inv
    return {n[0]: inv(np.array(n[5]).reshape(4, 4).T) for n in SK[sex]['nodes'] if n[5]}        # 바인드 자세의 뼈 위치
HX = {s: abs(world(s)['Bip01_L_Hand'][0, 3]) for s in 'mf'}
# ax = 맨팔이 시작되는 |x|(cm, 없으면 손만), legs = 맨다리 높이 범위(cm), chest = 가슴·목 피부가 보이는 높이 이상, lock = 밝은 셔츠는 색을 바꾸지 않는다
B = dict(
 m025={}, m020=dict(lock=1), m018={}, m013={}, m012={}, m010={}, m027=dict(ax=28), m003=dict(ax=HX['m'] - 2), m009={}, m004={}, m107={}, m104={}, m171={}, m026=dict(ax=14, legs=(8, 70), chest=128), m017=dict(ax=22), m002=dict(ax=22, legs=(8, 62)),
 f003=dict(ax=10, chest=115), f013=dict(ax=10, chest=115), f002=dict(legs=(4, 62)), f009=dict(lock=1, vneck=118), f017=dict(ax=HX['f'] - 2), f016=dict(legs=(4, 62), vneck=118), f014=dict(lock=1), f001=dict(ax=26, vneck=122), f006=dict(ax=18, chest=122), f019=dict(ax=16, vneck=116), f011=dict(legs=(25, 68), vneck=116), f110=dict(ax=30))
OLD = dict(f004=dict(vneck=116), m007=dict(ax=HX['m'] - 2), f012=dict(legs=(8, 66), vneck=116), m024={}, f008=dict(ax=16), m022={}, m112={}, m023={}, f007=dict(vneck=116), m008=dict(lock=1), f015={}, m016={}, f020=dict(vneck=114), f018=dict(legs=(25, 66), vneck=116), m014=dict(ax=30), f005=dict(ax=HX['f'] - 2))
def regions(g, sex):
    """UV 조각마다 상의(0)·하의(2)·신발/장신구(1) 를 정한다: 그 조각의 정점이 어느 뼈에 매여 있는지로 판단"""
    nv = len(g['u']); key = np.round(np.column_stack([g['u'], g['p'] / 50]), 4); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel(); from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
    t = inv[g['idx']]; e = np.vstack([t[:, :2], t[:, 1:]]); n = inv.max() + 1; _, lab_ = connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)), directed=False); isl = lab_[inv]; names = SK[sex]['order']
    W = lambda keys: sum(g['sw'][:, k] * np.isin(g['si'][:, k], [i for i, q in enumerate(names) if any(w in q for w in keys)]) for k in range(4)); foot, leg = W(('Foot', 'Toe')), W(('Thigh', 'Calf')); out = np.zeros(nv)
    for c in range(isl.max() + 1): m = isl == c; f, l = foot[m].mean(), leg[m].mean(); zz = g['p'][m][:, 2]; out[m] = 1 if (f > .35 and zz.max() < 40) or (f + l > .6 and zz.max() < 16) else 2 if l + f > .55 and zz.mean() < 82 else 0
    y, x = 1 - g['u'][:, 1] % 1, g['u'][:, 0] % 1; tz = ((y < .44) if sex == 'm' else (y > .55)) & ((x < .29) | (x > .71)) & (leg > .3); out[tz & (out == 0)] = 2      # 다리 조각의 자리는 성별마다 같다: 상의와 한 조각으로 붙은 모델 보정
    return out
def bake(code, z, new=True):
    G = geo(code); g = G['body']; sex = G['_']['sex']; n = 512; c = tga(code, 'body_color', n)[..., :3]; pm, cov = raster(g, g['p'], n); X = np.abs(pm[..., 0]); Z = pm[..., 2]; L = lab(c); F = np.dstack([gb(L, 1.0), gb(np.abs(L[..., 0] - gb(L[..., 0], 3)), 3)])
    hw = np.zeros(len(g['p'])); names = SK[sex]['order']; hb = [i for i, k in enumerate(names) if 'Hand' in k or ('Finger' in k)]
    for k in range(4): hw += g['sw'][:, k] * np.isin(g['si'][:, k], hb)
    hm, _ = raster(g, hw, n); hand = cov & (hm[..., 0] > .5) & (X > HX[sex] - 2)
    rng = np.random.default_rng(1); pick = lambda m, k=5000: F[m][rng.integers(0, m.sum(), k)]
    med = np.median(c[hand], 0); dk = np.abs(L - np.median(L[hand], 0)).sum(-1) < 40; gs = GaussianMixture(3, random_state=0, reg_covar=8).fit(pick(hand & dk))
    cloth = cov & (X < 13) & (Z > 92) & (Z < (122 if sex == 'f' else 130)); gc = GaussianMixture(4, random_state=0, reg_covar=8).fit(np.vstack([pick(cloth), pick(cov & (X < 25) & (Z > 75) & (Z < 92), 2500)] + ([] if z.get('legs') else [pick(cov & (Z > 30) & (Z < 75), 2500)])))
    lr = (gs.score_samples(F.reshape(-1, 4)) - gc.score_samples(F.reshape(-1, 4))).reshape(n, n); p = 1 / (1 + np.exp(-np.clip(lr + 1, -20, 20) * .6))
    zone = np.zeros((n, n), np.float32); zone[X > z.get('ax', HX[sex] - 7)] = 1
    if 'legs' in z: zone[(Z > z['legs'][0]) & (Z < z['legs'][1]) & (X < 40)] = 1
    if 'chest' in z: zone[Z > z['chest']] = 1
    if 'vneck' in z: zone[(Z > z['vneck']) & (X < 9)] = 1
    m = np.clip((p * zone - .3) / .4, 0, 1); m[hand & (hm[..., 0] > .8) & (np.abs(L - np.median(L[hand], 0)).sum(-1) < 75)] = 1; m = cv2.medianBlur((m * 255).astype(np.uint8), 5).astype(np.float32) / 255 * cov; m = gb(cv2.dilate(m, np.ones((3, 3), np.uint8)), .8)
    sel = (m > .8) & cov; sc = np.median(c[sel], 0) if sel.sum() > 50 else med
    lock = np.clip((gb(c.min(-1).astype(np.float32), 1) - .45) / .15, 0, 1) * (X < 30) if z.get('lock') else np.zeros((n, n), np.float32)
    rg, _ = raster(g, regions(g, sex), n); rg = np.round(rg[..., 0]).clip(0, 2).astype(np.uint8); rg[~cov] = cv2.dilate(rg, np.ones((7, 7), np.uint8))[~cov]; reg = rg.astype(np.float32) / 2; reg = np.where((reg < .25) & (lock > .5), .5, reg)
    ms = 384; r8 = lambda a: cv2.resize(a.astype(np.float32), (ms, ms), interpolation=cv2.INTER_AREA); sp = tga(code, 'body_specular', ms)[..., :3].mean(-1)
    Image.fromarray((np.dstack([cv2.resize(reg, (ms, ms), interpolation=cv2.INTER_NEAREST), rough(sp), r8(m)]).clip(0, 1) * 255).astype(np.uint8)).save(f'{RAW}b_{code}_m.png', compress_level=1)
    if new:
        cc = tga(code, 'body_color', 768)[..., :3]; grade(cc).save(f'{RAW}b_{code}_c.png', compress_level=1); Image.fromarray((tga(code, 'body_normal', 512)[..., :3] * 255).astype(np.uint8)).save(f'{RAW}b_{code}_n.png', compress_level=1)
    # 목 채움: 원래 머리의 목·가슴 윗부분을 안쪽으로 밀어 함께 담는다(다른 머리를 붙였을 때 옷깃 사이가 비지 않게). UV 는 손 피부 한 점
    hd = G['head']; hmk, hmed, _, _ = hairmask(code, 512); uu = hd['u']; hi = hmk[np.clip(((1 - uu[:, 1]) * 512).astype(int), 0, 511), np.clip((uu[:, 0] * 512).astype(int), 0, 511)] < .5; zc = 168.6 if sex == 'm' else 161.4
    ok = hi & (hd['p'][:, 2] < zc - 13) & (uu[:, 1] > .10) & (uu[:, 1] < .56) & ((uu[:, 0] > .38) | (uu[:, 1] > .40)); t = hd['idx'][ok[hd['idx']].all(1)]; hv = np.where(hw > .95)[0]; hc = lab(c)[np.clip(((1 - g['u'][hv, 1] % 1) * 512).astype(int), 0, 511), np.clip((g['u'][hv, 0] % 1 * 512).astype(int), 0, 511)]; best = hv[np.abs(hc - np.median(L[hand], 0)).sum(1).argmin()]
    parts = {'body': g}
    if len(t): parts['neck'] = dict(p=(hd['p'] - hd['n'] * 1.3).astype(np.float32), n=hd['n'], u=np.repeat(g['u'][best][None], len(uu), 0), si=hd['si'], sw=hd['sw'], idx=t)
    pack(f'{OUT}b_{code}.bin', parts, sex, {'sc': [round(float(v), 4) for v in hmed]}, order=('body', 'neck')); v = c * (1 - m[..., None]) + np.array([0, 1, .9]) * m[..., None] * (.3 + .7 * c.mean(-1, keepdims=True)); rc = np.array([[.2, .2, .2], [1, 0, 0], [.2, .3, 1]])[(reg * 2).round().astype(int)]; v = v * .6 + rc * .4 * cov[..., None]; return v, sc
if __name__ == '__main__':
    al = [(k, z, True) for k, z in B.items()] + [(k, z, False) for k, z in OLD.items()]; want = sys.argv[1:]; al = [a for a in al if not want or a[0] in want]; C = 11; q = 178; S = np.zeros((-(-len(al)//C)*q, C*q, 3), np.uint8); t = time.time()
    for i, (k, z, nw) in enumerate(al):
        v, sc = bake(k, z, nw); v = cv2.resize((np.clip(v, 0, 1) * 255).astype(np.uint8), (q, q), interpolation=cv2.INTER_AREA).copy(); cv2.putText(v, k, (3, 12), 0, .42, (255, 255, 0), 1); S[i//C*q:(i//C+1)*q, i%C*q:(i%C+1)*q] = v; print(k, [int(x*255) for x in sc], sum(os.path.getsize(OUT + f) for f in os.listdir(OUT) if f.startswith('b_' + k)) // 1024, 'KB', round(time.time() - t), flush=True)
    Image.fromarray(S).save('bm.jpg', quality=86)
