# 옛 16종 머리·몸도 압축 형식으로, 공용 뼈대·피부/머리카락 기준 밝기(meta.json) 만들기 → game/rb/p 로 복사
import sys, glob, shutil; sys.path.insert(0, './ava/src'); from avlib import *; from heads import OUT, RAW, rough, lum; import encode; from pack import pack; from headspec import H as SPEC
G = './ava/game/rb/'; P = G + 'p/'; os.makedirs(P, exist_ok=True)
OLD = 'f004 m007 f012 m024 f008 m022 m112 m023 f007 m008 f015 m016 f020 f018 m014 f005'.split(); lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
rd = lambda p, n=None: (lambda im: np.asarray(im.resize((n, n), Image.LANCZOS) if n else im).astype(np.float32) / 255)(Image.open(p))
encode.run(); meta = {'heads': {}, 'bodies': {}}
def headmeta(k, cpath, hm, hpath, apath):
    n = 512; c = rd(cpath, n)[..., :3]; sk = (ell(n, .5, .37, .13, .11) > .9) & (ell(n, .5, .41, .085, .05) < .1) & (ell(n, .5, .34, .055, .06) < .1); L = lum(lin(c)); m = cv2.resize(hm, (n, n))
    d = dict(sc=[round(float(v), 4) for v in np.median(c[sk], 0)], hl=round(float((L * m).sum() / max(m.sum(), 1)), 5) if m.sum() > 500 else 0)
    if hpath and os.path.exists(hpath): h = rd(hpath, n)[..., :3]; a = rd(apath, n); a = a if a.ndim == 2 else a[..., 0]; d['hs'] = round(float((lum(lin(h)) * (a > .4)).sum() / max((a > .4).sum(), 1)), 5)
    meta['heads'][k] = d
for k in OLD:
    g = geo(k); s = g['_']['sex']; hm, _, _, isl = hairmask(k, 512); pack(f'{OUT}h_{k}.bin', {q: g[q] for q in ('head', 'hair', 'glasses') if q in g}, s)
    im = cv2.resize(isl.astype(np.float32), (512, 512)); r = rd(f'{G}{k}_head_r.jpg', 512); r = r if r.ndim == 2 else r[..., 0]
    Image.fromarray((np.dstack([hm, r, np.clip(1 - hm - im, 0, 1)]) * 255).astype(np.uint8)).save(f'{OUT}h_{k}_m.jpg', quality=72, subsampling=0, optimize=True); headmeta(k, f'{G}{k}_head.jpg', hm, f'{G}{k}_hair.jpg', f'{G}{k}_hair_a.png')
for k in SPEC:
    if os.path.exists(OUT + k + '_c.jpg'): headmeta(k, f'{OUT}{k}_c.jpg', rd(f'{OUT}{k}_m.jpg')[..., 0], f'{OUT}{k}_h.jpg', f'{OUT}{k}_ha.png')
g = geo('m107'); pack(OUT + 'helmet.bin', {'glasses': g['x_helmet']}, 'm')
for f in glob.glob(OUT + 'b_*.bin'): b = open(f, 'rb').read(); n = int.from_bytes(b[4:8], 'little'); meta['bodies'][os.path.basename(f)[2:-4]] = {'sc': json.loads(b[8:8 + n])['sc']}
S = json.load(open(R + 'geo/skel.json')); rr = lambda a, d: [round(float(v), d) + 0 for v in a]
meta['rig'] = {s: {'nodes': [[n[0], n[1], rr(n[2], 4), rr(n[3], 6), rr(n[5], 6) if n[5] else 0] for n in S[s]['nodes']], 'order': S[s]['order'], 'quat': rr(S[s]['mesh']['quat'], 7), 'bind': rr(S[s]['mesh']['bind'], 6)} for s in 'mf'}
json.dump(meta, open(OUT + 'meta.json', 'w'), separators=(',', ':'))
for f in os.listdir(P): os.remove(P + f)
for f in os.listdir(OUT): shutil.copy(OUT + f, P + f)
sz = lambda pat: round(sum(os.path.getsize(f) for f in glob.glob(P + pat)) / 1e6, 2); print('전체', sz('*'), 'MB / 머리', sz('h[mf]*'), '몸(새)', sz('b_*'), '옛 머리', sz('h_*'), 'meta', sz('meta.json'), '파일 수', len(os.listdir(P)))
print({k: v['sc'] for k, v in list(meta['heads'].items())[:3]}, {k: (v['hl'], v.get('hs')) for k, v in meta['heads'].items()})
