#!/usr/bin/env python3
"""check_character.py 시험. 작은 사람 대용(상자)을 GLB 로 만들어, 멀쩡한 것은 통과하고 일부러 넣은 결함은 잡히는지 본다.
쓰는 법: python3 test_check_character.py   끝 코드: 실패 수"""
import json, os, struct, subprocess, sys, tempfile

TOOL = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'check_character.py')


def make_glb(path, unit=1.0, root_scale=1.0, weight=1.0, second=0.0, names=('hip', 'head'), travel=0.0, back=False, lift=0.0, prop=False, via=1, skin=True, used=()):
    """높이 1.7 의 상자. 아래 네 점은 골반, 위 네 점은 머리 뼈에 붙는다. unit 은 형상과 뼈의 단위, root_scale 은 뿌리 노드의 배율."""
    blob, views, accs = bytearray(), [], []

    def add(fmt, kind, rows, comp, **extra):
        start = len(blob)
        for r in rows:
            blob.extend(struct.pack('<' + fmt * len(r), *r))
        size = len(blob) - start
        blob.extend(b'\0' * (-len(blob) % 4))
        views.append({'buffer': 0, 'byteOffset': start, 'byteLength': size})
        accs.append({'bufferView': len(views) - 1, 'componentType': comp, 'count': len(rows), 'type': kind, **extra})
        return len(accs) - 1

    pts = [(x * .2 * unit, y * unit, z * .15 * unit) for y in (lift, 1.7 + lift) for z in (-1, 1) for x in (-1, 1)]
    low, high = [min(p[k] for p in pts) for k in range(3)], [max(p[k] for p in pts) for k in range(3)]
    at = {'POSITION': add('f', 'VEC3', pts, 5126, min=low, max=high),
          'JOINTS_0': add('B', 'VEC4', [(0 if i < 4 else 1, 0, 0, 0) for i in range(8)], 5121),
          'WEIGHTS_0': add('f', 'VEC4', [(weight - second, 0, 0, 0)] * 8, 5126)}
    if second:
        at['JOINTS_1'] = add('B', 'VEC4', [(0, 0, 0, 0)] * 8, 5121)
        at['WEIGHTS_1'] = add('f', 'VEC4', [(second, 0, 0, 0)] * 8, 5126)
    faces = (0, 1, 3, 0, 3, 2, 4, 7, 5, 4, 6, 7, 0, 5, 1, 0, 4, 5, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3)
    idx = add('H', 'SCALAR', [(i,) for i in faces], 5123)
    move = lambda y: (1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -y * unit, 0, 1)
    inv = add('f', 'MAT4', [move(.9), move(1.5)], 5126)
    path_z = (0, travel, 0) if back else (0, travel / 2, travel)
    times = add('f', 'SCALAR', [(0.0,), (.5,), (1.0,)], 5126, min=[0], max=[1])
    keys = add('f', 'VEC3', [(0, .9 * unit if via == 1 else 0, z * unit) for z in path_z], 5126)      # via: 이동을 담는 노드(1 골반, 0 관절이 아닌 부모)
    body = {'mesh': 0, 'name': 'body', **({'skin': 0} if skin else {})}
    doc = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'extensionsUsed': list(used), 'buffers': [{'byteLength': len(blob)}],
           'nodes': [{'name': 'root', 'children': [1, 3] + [4] * prop, 'scale': [root_scale] * 3}, {'name': names[0], 'translation': [0, .9 * unit, 0], 'children': [2]},
                     {'name': names[1], 'translation': [0, .6 * unit, 0]}, body] + [{'name': 'bag', 'mesh': 0}] * prop,
           'meshes': [{'name': 'body', 'primitives': [{'attributes': at, 'indices': idx}]}], 'skins': [{'joints': [1, 2], 'inverseBindMatrices': inv}],
           'animations': [{'name': 'walk', 'channels': [{'sampler': 0, 'target': {'node': via, 'path': 'translation'}}], 'samplers': [{'input': times, 'output': keys}]}],
           'bufferViews': views, 'accessors': accs}
    js = json.dumps(doc).encode()
    js += b' ' * (-len(js) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(blob)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(blob), b'BIN\0') + blob)


CASES = [   # 이름, 만들 때의 값, 추가 인자, 기대하는 끝 코드, 출력에 있어야 하는 말
    ('멀쩡한 파일', {}, [], 0, '키 1.700 m'),
    ('cm 형상 + 뿌리 배율 0.01', {'unit': 100, 'root_scale': .01}, [], 0, '키 1.700 m'),
    ('cm 단위 그대로', {'unit': 100}, [], 1, 'cm 단위로 보인다'),
    ('가중치 합 0.8', {'weight': .8}, [], 1, '가중치 합이 1 에서'),
    ('가중치 0', {'weight': 0.0}, [], 1, '모두 0 인 정점 8개'),
    ('둘째 묶음 0.2', {'second': .2}, [], 1, '둘째 묶음(WEIGHTS_1)'),
    ('겹친 뼈 이름', {'names': ('bone', 'bone')}, [], 1, '이름이 겹친 뼈'),
    ('제자리 동작', {}, [], 0, 'walk: 1.00초, 제자리'),
    ('앞으로 가는 동작', {'travel': 1.3}, [], 0, '뿌리가 1.30 m 간다'),
    ('cm 형상에서 앞으로 가는 동작', {'unit': 100, 'root_scale': .01, 'travel': 1.3}, [], 0, '뿌리가 1.30 m 간다'),
    ('갔다가 돌아오는 동작', {'travel': .8, 'back': True}, [], 0, '0.80 m 갔다가 돌아온다'),
    ('부모 노드에 담긴 이동', {'travel': 1.3, 'via': 0}, [], 0, '뿌리가 1.30 m 간다'),
    ('바닥에서 떠 있음', {'lift': .2}, [], 1, 'y = 0.200 m'),
    ('뼈에 붙인 소품도 센다', {'prop': True}, [], 0, '삼각형 24'),
    ('삼각형 예산', {}, ['--max-tris', '10'], 1, '예산 10개를 넘는다'),
    ('키 범위 바꾸기', {}, ['--height', '0.5', '1.2'], 1, '범위 0.5~1.2 m 밖'),
    ('압축된 파일', {'used': ('EXT_meshopt_compression',)}, [], 2, '검사하지 못함'),
    ('스킨 없음', {'skin': False}, [], 2, '스킨이 걸린 메시가 없다'),
]


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding='utf-8', errors='replace')
    failed = 0
    with tempfile.TemporaryDirectory() as tmp:
        for name, made, extra, code, text in CASES:
            path = os.path.join(tmp, 'case.glb')
            make_glb(path, **made)
            r = subprocess.run([sys.executable, TOOL, path, *extra], capture_output=True, encoding='utf-8')
            ok = r.returncode == code and text in r.stdout
            failed += not ok
            print('통과' if ok else '실패', name)
            if not ok:
                print(f'  끝 코드 {r.returncode}(기대 {code})\n{r.stdout}{r.stderr}')
    print(f'{len(CASES)}건 가운데 실패 {failed}')
    sys.exit(failed)


if __name__ == '__main__':
    main()
