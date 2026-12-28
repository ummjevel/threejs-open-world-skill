# 형상 조각을 작은 이진 파일로: 위치 int16, 노멀 int8, UV int16, 뼈 번호·가중치 uint8, 색인 uint16
import json, struct, numpy as np
def pack(path, parts, sex, extra=None, order=('body', 'head', 'hair', 'glasses')):
    g = []; P = []; N = []; U = []; S = []; W = []; I = []; v0 = i0 = 0
    for k in order:
        if k not in parts: continue
        q = parts[k]; used = np.unique(q['idx']); re = np.zeros(len(q['p']), np.int64); re[used] = np.arange(len(used)); idx = re[q['idx']]
        w = q['sw'][used]; w = w / np.maximum(w.sum(1, keepdims=True), 1e-6); wi = np.floor(w * 255 + .5).astype(int); wi[np.arange(len(wi)), wi.argmax(1)] += 255 - wi.sum(1)
        P.append(q['p'][used]); N.append(q['n'][used]); U.append(q['u'][used]); S.append(q['si'][used]); W.append(wi); I.append(idx.ravel() + v0); g.append([k, v0, len(used), i0, idx.size]); v0 += len(used); i0 += idx.size
    P, N, U = map(np.vstack, (P, N, U)); ps = float(np.abs(P).max()) / 32767; us = float(np.abs(U).max()) / 32767; assert v0 < 65536
    pad = lambda b: b + b'\0' * (-len(b) % 4)
    blk = [pad(np.round(P / ps).astype('<i2').tobytes()), pad(np.round(U / us).astype('<i2').tobytes()), pad(np.round(np.clip(N, -1, 1) * 127).astype('i1').tobytes()), pad(np.vstack(S).astype('u1').tobytes()), pad(np.vstack(W).astype('u1').tobytes()), pad(np.concatenate(I).astype('<u2').tobytes())]
    h = pad(json.dumps({'sex': sex, 'nv': v0, 'ni': i0, 'ps': ps, 'us': us, 'g': g, **(extra or {})}, separators=(',', ':')).encode().ljust(4)); h = h.replace(b'\0', b' ')
    open(path, 'wb').write(struct.pack('<4sI', b'AVP1', len(h)) + h + b''.join(blk)); return sum(map(len, blk)) + len(h) + 8
