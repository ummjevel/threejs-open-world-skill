#!/usr/bin/env python3
"""인물 부위별 묶기: 형상(.bin)과 그림(.jpg/.png)을 부위 하나당 파일 하나로 합친다.
사용: pack_people.py <원본 rb 폴더> <game 폴더>
형식: 'PAK1' + u32 머리말 길이 + JSON {이름: [시작, 길이, 형식]} + 내용 (4바이트 맞춤)
이유: 아티팩트 한 버전에 담을 수 있는 파일은 512개까지다. 요청 수도 줄어든다."""
import sys, os, json, struct, re, shutil
if len(sys.argv) != 3: sys.exit(__doc__)
src, game = sys.argv[1], sys.argv[2]
# 입력을 먼저 확인한다. 예전에는 출력 폴더부터 비워서, 입력 경로가 틀리면 있던 자산을 지운 뒤에 오류가 났다.
if not os.path.isdir(os.path.join(src, 'p')) or not os.path.isfile(os.path.join(src, 'p', 'meta.json')): sys.exit(f'원본 폴더가 아니다(<원본>/p/meta.json 이 있어야 한다): {src}')
if not os.path.isdir(game): sys.exit(f'game 폴더가 없다: {game}')
final = os.path.join(game, 'rb/pk'); out = final + '.tmp'                # 임시 폴더에 다 만든 뒤에 바꿔치기한다. 도중에 실패하면 있던 묶음은 그대로 남는다
if os.path.isdir(out): shutil.rmtree(out)
os.makedirs(out)
MIME = {'jpg': 'image/jpeg', 'png': 'image/png', 'bin': 'application/octet-stream'}
P = lambda f: os.path.join(src, f)
names = sorted({f[:-4] for f in os.listdir(P('p')) if f.endswith('.bin')})
def write(name, parts):
    blob, H = b'', {}
    for k, f in parts:
        if not os.path.exists(P(f)): continue
        d = open(P(f), 'rb').read(); H[k] = [len(blob), len(d), MIME[f.rsplit('.', 1)[1]]]; blob += d + b'\0' * (-len(d) % 4)
    h = json.dumps(H, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
    open(os.path.join(out, name + '.bin'), 'wb').write(b'PAK1' + struct.pack('<I', len(h)) + h + blob); return H
n = 0
for s in names:
    if s == 'helmet': write(s, [('bin', 'p/helmet.bin')]); n += 1; continue
    if s.startswith('h_'):                                  # 원래 얼굴: 색·노멀·머리카락 그림은 rb/ 바로 아래에 있다
        k = s[2:]; parts = [('bin', f'p/{s}.bin'), ('c', f'{k}_head.jpg'), ('n', f'{k}_head_n.jpg'), ('m', f'p/{s}_m.jpg'), ('h', f'{k}_hair.jpg'), ('a', f'{k}_hair_a.png'), ('g', f'{k}_glasses.jpg'), ('ga', f'{k}_glasses_a.png')]
    elif s.startswith('b_') and os.path.exists(P(s[2:] + '_body.jpg')):
        k = s[2:]; parts = [('bin', f'p/{s}.bin'), ('c', f'{k}_body.jpg'), ('n', f'{k}_body_n.jpg'), ('m', f'p/{s}_m.jpg')]
    elif s.startswith('b_'): parts = [('bin', f'p/{s}.bin'), ('c', f'p/{s}_c.jpg'), ('n', f'p/{s}_n.jpg'), ('m', f'p/{s}_m.jpg')]
    else: parts = [('bin', f'p/{s}.bin'), ('c', f'p/{s}_c.jpg'), ('n', f'p/{s}_n.jpg'), ('m', f'p/{s}_m.jpg'), ('h', f'p/{s}_h.jpg'), ('a', f'p/{s}_ha.png'), ('g', 'f015_glasses.jpg'), ('ga', 'f015_glasses_a.png')] if s == 'hf15' else [('bin', f'p/{s}.bin'), ('c', f'p/{s}_c.jpg'), ('n', f'p/{s}_n.jpg'), ('m', f'p/{s}_m.jpg'), ('h', f'p/{s}_h.jpg'), ('a', f'p/{s}_ha.png')]
    H = write(s, parts); n += 1
    if not {'bin', 'c', 'n', 'm'} <= set(H): print('빠진 그림:', s, sorted(H))
shutil.copy(P('p/meta.json'), os.path.join(out, 'meta.json'))
if n < 2: shutil.rmtree(out); sys.exit('묶을 것이 없다. 있던 묶음은 그대로 두었다')
old = final + '.old'
if os.path.isdir(old): shutil.rmtree(old)
if os.path.isdir(final): os.rename(final, old)
os.rename(out, final); out = final
if os.path.isdir(old): shutil.rmtree(old)
print('묶음', n, '개,', round(sum(os.path.getsize(os.path.join(out, f)) for f in os.listdir(out)) / 1e6, 2), 'MB')
