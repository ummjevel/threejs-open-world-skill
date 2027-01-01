#!/usr/bin/env python3
"""pack_assets.py — 작은 자산 여러 개를 파일 하나(PAK1)로 묶는다.

왜: 아티팩트 한 버전에 담을 수 있는 파일은 512개다. 인물 한 벌이 형상 1개와 그림 3~6장이면 90벌에 400개가 넘는다.
    부위 하나(형상 + 그림)를 파일 하나로 묶으면 파일 수와 요청 수가 함께 준다.

쓰는 법:
  pack_assets.py one  <결과.bin> <이름=파일>...     파일 몇 개를 한 묶음으로. 이름은 묶음 안에서 부르는 이름
  pack_assets.py each <원본 폴더> <결과 폴더> [--sep _]
        이름의 줄기가 같은 파일끼리 한 묶음으로. 예: hero.bin, hero_c.jpg, hero_n.jpg → hero.bin {bin, c, n}
        줄기 = 다른 파일의 이름(확장자 뺀 것)과 같은 가장 긴 앞부분. 짝이 없는 파일은 혼자 한 묶음이 된다
  pack_assets.py list <묶음.bin>                   들어 있는 것 보기

형식: 'PAK1' + u32 머리말 길이(리틀 엔디언) + JSON {이름: [시작, 길이, MIME]} + 내용(각각 4바이트 맞춤)
읽는 코드(자바스크립트)는 references/test-deploy.md 5장에 있다.
"""
import json, os, struct, sys

MIME = {'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp', 'json': 'application/json', 'mp3': 'audio/mpeg', 'wav': 'audio/wav'}
mime = lambda f: MIME.get(f.rsplit('.', 1)[-1].lower(), 'application/octet-stream')

def write(out, parts):                                   # parts = [(이름, 파일 경로)]
    blob, head = b'', {}
    for name, path in parts:
        if name in head: sys.exit(f'이름이 겹친다: {name} ({out})')
        d = open(path, 'rb').read(); head[name] = [len(blob), len(d), mime(path)]; blob += d + b'\0' * (-len(d) % 4)
    h = json.dumps(head, separators=(',', ':'), ensure_ascii=False).encode('utf8'); h += b' ' * (-len(h) % 4)
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with open(out, 'wb') as f: f.write(b'PAK1' + struct.pack('<I', len(h)) + h + blob)
    return head

def read(path):
    b = open(path, 'rb').read()
    if b[:4] != b'PAK1': sys.exit(f'PAK1 묶음이 아니다: {path}')
    hl = struct.unpack('<I', b[4:8])[0]; return json.loads(b[8:8 + hl].decode('utf8')), 8 + hl, b

def each(src, dst, sep):
    files = sorted(f for f in os.listdir(src) if os.path.isfile(os.path.join(src, f)) and not f.startswith('.'))
    stems = {f.rsplit('.', 1)[0] for f in files}; groups = {}
    for f in files:
        stem, ext = (f.rsplit('.', 1) + [''])[:2]; key, part = stem, ext or 'data'
        for i in range(len(stem) - 1, 0, -1):            # 가장 긴 앞부분부터 찾는다
            if stem[i] == sep and stem[:i] in stems: key, part = stem[:i], stem[i + 1:]; break
        groups.setdefault(key, []).append((part, os.path.join(src, f)))
    n0 = len(files); total = 0
    for key, parts in sorted(groups.items()):
        out = os.path.join(dst, key + '.bin'); head = write(out, parts); total += os.path.getsize(out)
        print(f'{key}.bin  {len(parts)}개  {os.path.getsize(out) / 1024:.0f} KB  [{", ".join(head)}]')
    print(f'파일 {n0}개 → 묶음 {len(groups)}개, {total / 1048576:.2f} MB')

def main():
    for _s in (sys.stdout, sys.stderr): hasattr(_s, 'reconfigure') and _s.reconfigure(encoding='utf-8')   # 출력은 UTF-8 로 고정한다. Windows 의 기본 인코딩(cp949 등)에 없는 글자를 찍다가 UnicodeEncodeError 로 멈췄다
    a = sys.argv[1:]
    if len(a) >= 3 and a[0] == 'one':
        parts = []
        for x in a[2:]:
            if '=' not in x: sys.exit(f'이름=파일 꼴로 쓴다: {x}')
            n, p = x.split('=', 1); parts.append((n, p))
        head = write(a[1], parts); print(f'{a[1]}  {len(head)}개  {os.path.getsize(a[1]) / 1024:.0f} KB')
    elif len(a) >= 3 and a[0] == 'each':
        sep = a[a.index('--sep') + 1] if '--sep' in a else '_'
        if os.path.abspath(a[1]) == os.path.abspath(a[2]): sys.exit('원본 폴더와 결과 폴더는 달라야 한다')
        each(a[1], a[2], sep)
    elif len(a) == 2 and a[0] == 'list':
        head, off, b = read(a[1])
        for n, (s, l, m) in head.items(): print(f'{n:12s} {l:9d} B  {m}')
        print(f'머리말 {off} B, 전체 {len(b)} B')
    else: print(__doc__); sys.exit(2)

if __name__ == '__main__': main()
