#!/usr/bin/env python3
"""check_character.py — 뼈대가 든 캐릭터 GLB 를 게임에 넣기 전에 검사한다(표준 라이브러리만 쓴다).

쓰는 법: python3 check_character.py <파일.glb | 폴더>... [--height 1.4 2.1] [--max-tris 15000]
보는 것:
  1) 키와 발 높이: 바인드 자세로 스키닝한 정점을 월드 좌표(m)로 재서 구한다. 메시의 min/max 만 보면 cm 단위를 놓친다
  2) 가중치: 합이 1 에서 벗어난 정점, 합이 0 인 정점, 없는 관절을 가리키는 정점
  3) 둘째 묶음(JOINTS_1): three.js 의 GLTFLoader 는 정점마다 4개(JOINTS_0)만 쓴다. 버려지는 가중치의 크기를 잰다
  4) 뼈: 수, 겹친 이름, 음수이거나 고르지 않은 배율
  5) 삼각형·재질·그리는 덩어리(primitive) 수(뼈에 붙인 소품까지), 그림 크기와 펼쳤을 때의 메모리 어림
  6) 모프 목록, 동작 목록(길이, 뿌리와 그 부모의 수평 이동)
보지 않는 것: 정면의 방향, UV 겹침, 관절이 접힌 모양, 옷 관통, 발 미끄러짐
법선과 뒤집힌 면은 저장소의 scripts/blender/check_glb.py 로 본다.
끝 코드: 0 통과 · 1 결함 있음 · 2 검사하지 못함(압축된 형상, 스킨 없음, 읽을 수 없는 파일)
"""
import argparse, json, math, os, struct, sys

COMPONENT = {5120: ('b', 1, 127), 5121: ('B', 1, 255), 5122: ('h', 2, 32767), 5123: ('H', 2, 65535), 5125: ('I', 4, 1), 5126: ('f', 4, 1)}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
COMPRESSED = ('KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_meshopt_compression')
WEIGHT_TOL = 0.02          # 가중치 합이 1 에서 이만큼 벗어나면 결함
LOST_TOL = 0.05            # 둘째 묶음에서 한 정점이 이보다 많이 잃으면 결함
FLOOR_TOL = 0.03           # 가장 낮은 정점이 바닥(y=0)에서 벗어나도 되는 거리(m)
SCALE_TOL = 0.01           # 뼈 배율의 세 축이 이보다 다르면 알린다
TRAVEL_MIN = 0.05          # 끝났을 때 뿌리가 이보다 멀리 있으면 제자리 동작이 아니다(m)
SWAY_MAX = 0.25            # 도중에 이보다 멀리 갔다 오면 알린다(m). 걸을 때 좌우로 흔들리는 것은 이보다 작다
HEIGHT_SAMPLES = 20000     # 키를 잴 때 쓰는 정점 수의 상한
MIP_FACTOR = 4 / 3         # 밉맵을 더한 그림 메모리


class Unsupported(Exception):
    """이 스크립트가 읽지 못하는 파일"""


def load_glb(path):
    with open(path, 'rb') as f:
        data = f.read()
    if data[:4] != b'glTF' or len(data) < 20:
        raise Unsupported('GLB 가 아니다')
    size = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20 + size])
    start = 20 + size
    if start + 8 > len(data):
        return doc, b''
    length = struct.unpack_from('<I', data, start)[0]
    return doc, data[start + 8:start + 8 + length]


def read_accessor(doc, blob, index):
    acc = doc['accessors'][index]
    if 'sparse' in acc or 'bufferView' not in acc:
        raise Unsupported('희소(sparse) 접근자나 압축된 접근자는 읽지 못한다')
    view = doc['bufferViews'][acc['bufferView']]
    fmt, size, top = COMPONENT[acc['componentType']]
    width = WIDTH[acc['type']]
    stride = view.get('byteStride') or size * width
    base = view.get('byteOffset', 0) + acc.get('byteOffset', 0)
    rows = [struct.unpack_from('<' + fmt * width, blob, base + i * stride) for i in range(acc['count'])]
    return [tuple(v / top for v in row) for row in rows] if acc.get('normalized') else rows


# ── 행렬(열 우선, glTF 와 같다) ─────────────────────────────────────────
IDENTITY = (1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)


def multiply(a, b):
    return tuple(sum(a[k * 4 + r] * b[c * 4 + k] for k in range(4)) for c in range(4) for r in range(4))


def local_matrix(node):
    if 'matrix' in node:
        return tuple(node['matrix'])
    x, y, z, w = node.get('rotation', (0, 0, 0, 1))
    sx, sy, sz = node.get('scale', (1, 1, 1))
    tx, ty, tz = node.get('translation', (0, 0, 0))
    return ((1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
            2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
            2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1)


def world_matrices(doc):
    nodes = doc.get('nodes', [])
    parent = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
    done = {}

    def world(i):
        if i not in done:
            mine = local_matrix(nodes[i])
            done[i] = multiply(world(parent[i]), mine) if i in parent else mine
        return done[i]
    return [world(i) for i in range(len(nodes))], parent


def skin_point(point, joints, weights, matrices):
    total = sum(weights) or 1
    out = [0.0, 0.0, 0.0]
    for j, w in zip(joints, weights):
        if w:
            m = matrices[j]
            for r in range(3):
                out[r] += w / total * (m[r] * point[0] + m[4 + r] * point[1] + m[8 + r] * point[2] + m[12 + r])
    return out


# ── 검사 ────────────────────────────────────────────────────────────────
def check_weights(joints, weights, more, count):
    off = zero = missing = lost = 0
    worst_lost = 0.0
    for i, (j, w) in enumerate(zip(joints, weights)):
        rest = sum(more[i]) if more else 0
        total = sum(w) + rest
        zero += sum(w) <= 1e-6
        off += total > 1e-6 and abs(total - 1) > WEIGHT_TOL
        missing += any(v > 0 and k >= count for k, v in zip(j, w))
        lost += rest > LOST_TOL
        worst_lost = max(worst_lost, rest)
    return {'off': off, 'zero': zero, 'missing': missing, 'lost': lost, 'worst_lost': worst_lost}


def image_size(doc, blob, image):
    if 'bufferView' not in image:
        return None
    view = doc['bufferViews'][image['bufferView']]
    start = view.get('byteOffset', 0)
    d = blob[start:start + view['byteLength']]
    if d[:8] == b'\x89PNG\r\n\x1a\n':
        return struct.unpack('>II', d[16:24])
    if d[:2] == b'\xff\xd8':
        i = 2
        while i + 9 < len(d):
            if d[i] != 0xFF:
                i += 1
                continue
            if 0xC0 <= d[i + 1] <= 0xCF and d[i + 1] not in (0xC4, 0xC8, 0xCC):
                h, w = struct.unpack('>HH', d[i + 5:i + 9])
                return w, h
            i += 2 + struct.unpack('>H', d[i + 2:i + 4])[0]
    return None


def clip_rows(doc, blob, worlds, parent, joints):
    """동작마다 길이와, 뿌리 쪽 노드가 수평으로 간 거리(m): 끝났을 때의 거리와 도중의 가장 먼 거리."""
    jset = set(joints)
    roots = {j for j in joints if parent.get(j) not in jset}
    roots |= {c for r in roots for c in doc['nodes'][r].get('children', []) if c in jset}   # 뿌리 바로 아래의 골반까지
    for r in list(roots):
        while r in parent:                                 # 관절이 아닌 부모 노드에 이동을 담은 파일도 있다
            r = parent[r]
            roots.add(r)
    rows = []
    for n, anim in enumerate(doc.get('animations', [])):
        duration = travel = far = 0.0
        for ch in anim['channels']:
            sampler = anim['samplers'][ch['sampler']]
            duration = max(duration, read_accessor(doc, blob, sampler['input'])[-1][0])
            node = ch['target'].get('node')
            if ch['target']['path'] != 'translation' or node not in roots:
                continue
            keys = read_accessor(doc, blob, sampler['output'])
            if sampler.get('interpolation') == 'CUBICSPLINE':
                keys = keys[1::3]
            base = worlds[parent[node]] if node in parent else IDENTITY
            for key in keys:
                d = [b - a for a, b in zip(keys[0], key)]
                gone = math.hypot(*(base[r] * d[0] + base[4 + r] * d[1] + base[8 + r] * d[2] for r in (0, 2)))
                far = max(far, gone)
            travel = max(travel, gone)
        rows.append((anim.get('name', f'#{n}'), duration, travel, far))
    return rows


def check(path, low, high, max_tris):
    doc, blob = load_glb(path)
    squeezed = [e for e in COMPRESSED if e in doc.get('extensionsUsed', [])]
    if squeezed:
        raise Unsupported(f'압축된 파일이다({", ".join(squeezed)}). 압축하기 전의 파일로 검사한다')
    nodes, skins = doc.get('nodes', []), doc.get('skins', [])
    skinned = [n for n in nodes if 'mesh' in n and 'skin' in n]
    if not skinned:
        raise Unsupported('스킨이 걸린 메시가 없다')
    worlds, parent = world_matrices(doc)
    fails, notes = [], []
    tris = prims = verts = 0
    bottom, top = math.inf, -math.inf
    total = {'off': 0, 'zero': 0, 'missing': 0, 'lost': 0, 'worst_lost': 0.0}
    used_joints, morphs = [], []
    for node in skinned:
        skin, mesh = skins[node['skin']], doc['meshes'][node['mesh']]
        joints = skin['joints']
        used_joints += [j for j in joints if j not in used_joints]
        inverse = read_accessor(doc, blob, skin['inverseBindMatrices']) if 'inverseBindMatrices' in skin else [IDENTITY] * len(joints)
        matrices = [multiply(worlds[j], m) for j, m in zip(joints, inverse)]
        morphs += [m for m in mesh.get('extras', {}).get('targetNames', []) if m not in morphs]
        for prim in mesh['primitives']:
            at = prim['attributes']
            if 'JOINTS_0' not in at or 'WEIGHTS_0' not in at:
                fails.append(f'{mesh.get("name", "메시")}: 스킨이 걸렸는데 JOINTS_0 이나 WEIGHTS_0 이 없다')
                continue
            pos = read_accessor(doc, blob, at['POSITION'])
            jj, ww = read_accessor(doc, blob, at['JOINTS_0']), read_accessor(doc, blob, at['WEIGHTS_0'])
            more = read_accessor(doc, blob, at['WEIGHTS_1']) if 'WEIGHTS_1' in at else None
            part = check_weights(jj, ww, more, len(joints))
            total = {k: max(total[k], part[k]) if k == 'worst_lost' else total[k] + part[k] for k in total}
            prims += 1
            verts += len(pos)
            tris += (doc['accessors'][prim['indices']]['count'] if 'indices' in prim else len(pos)) // 3
            if part['missing']:
                continue                                   # 없는 관절을 가리키면 키를 잴 수 없다
            step = max(1, len(pos) // HEIGHT_SAMPLES)
            for i in range(0, len(pos), step):
                y = skin_point(pos[i], jj[i], ww[i], matrices)[1]
                bottom, top = min(bottom, y), max(top, y)

    for node in nodes:                                     # 뼈에 붙인 안경, 가방처럼 스킨이 없는 메시
        if 'mesh' in node and 'skin' not in node:
            for prim in doc['meshes'][node['mesh']]['primitives']:
                prims += 1
                tris += doc['accessors'][prim.get('indices', prim['attributes']['POSITION'])]['count'] // 3
    height = top - bottom
    if total['missing']:
        fails.append(f'없는 관절을 가리키는 정점 {total["missing"]}개')
    if total['zero']:
        fails.append(f'첫 묶음의 가중치가 모두 0 인 정점 {total["zero"]}개. three.js 는 첫 번째로 적힌 관절에 붙인다')
    if total['off']:
        fails.append(f'가중치 합이 1 에서 {WEIGHT_TOL} 넘게 벗어난 정점 {total["off"]}개')
    if total['lost']:
        fails.append(f'둘째 묶음(WEIGHTS_1)에서 {LOST_TOL} 넘게 잃는 정점 {total["lost"]}개(최대 {total["worst_lost"]:.2f}). 내보낼 때 정점마다 뼈 4개로 줄인다')
    elif total['worst_lost'] > 0:
        notes.append(f'둘째 묶음의 가중치가 버려진다(최대 {total["worst_lost"]:.2f})')
    if height > 0 and not low <= height <= high:
        hint = ' cm 단위로 보인다' if low <= height / 100 <= high else ' 100배 작게 보인다' if low <= height * 100 <= high else ''
        fails.append(f'키 {height:.3f} m 가 범위 {low}~{high} m 밖이다.{hint}')
    elif height > 0 and abs(bottom) > FLOOR_TOL:
        fails.append(f'가장 낮은 정점이 y = {bottom:.3f} m 다. 원점을 발바닥에 둔다')
    if max_tris and tris > max_tris:
        fails.append(f'삼각형 {tris}개가 예산 {max_tris}개를 넘는다')

    names = [nodes[j].get('name', '') for j in used_joints]
    twins = sorted({n for n in names if n and names.count(n) > 1})
    if twins:
        fails.append(f'이름이 겹친 뼈: {", ".join(twins[:5])}. 이름으로 찾는 코드와 동작이 엉뚱한 뼈에 붙는다')
    for j in used_joints:
        s = nodes[j].get('scale', (1, 1, 1))
        if min(s) <= 0 or max(s) - min(s) > SCALE_TOL * max(s):
            notes.append(f'뼈 {nodes[j].get("name", j)} 의 배율이 고르지 않거나 음수다: {[round(v, 3) for v in s]}')
    sizes = [image_size(doc, blob, im) for im in doc.get('images', [])]
    memory = sum(w * h * 4 * MIP_FACTOR for w, h in filter(None, sizes)) / 2**20
    blend = [m.get('name', '-') for m in doc.get('materials', []) if m.get('alphaMode') == 'BLEND']
    if blend:
        notes.append(f'반투명(BLEND) 재질: {", ".join(blend)}. 머리카락이면 겹친 순서가 틀릴 수 있다')

    print(f'{os.path.basename(path)}  {os.path.getsize(path) / 1024:.0f} KB')
    print(f'  키 {height:.3f} m  바닥 {bottom:.3f} m  뼈 {len(used_joints)}  삼각형 {tris}  정점 {verts}  그리는 덩어리 {prims}  재질 {len(doc.get("materials", []))}' if height > 0 else f'  키를 재지 못했다  뼈 {len(used_joints)}  삼각형 {tris}')
    unread = sizes.count(None)
    print(f'  그림 {len(sizes)}장  펼친 크기 약 {memory:.1f} MB' + (f' (크기를 읽지 못한 그림 {unread}장은 빠졌다)' if unread else ''))
    if morphs:
        print(f'  모프 {len(morphs)}개: {", ".join(morphs[:8])}{" …" if len(morphs) > 8 else ""}')
    for name, duration, travel, far in clip_rows(doc, blob, worlds, parent, used_joints):
        text = f'뿌리가 {travel:.2f} m 간다' if travel > TRAVEL_MIN else f'뿌리가 {far:.2f} m 갔다가 돌아온다' if far > SWAY_MAX else '제자리'
        print(f'  동작 {name}: {duration:.2f}초, {text}')
    for text in notes:
        print('  알림:', text)
    for text in fails:
        print('  결함:', text)
    return len(fails)


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding='utf-8', errors='replace')      # Windows 콘솔(cp949)에서 멈추지 않게
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('paths', nargs='+')
    p.add_argument('--height', nargs=2, type=float, default=(1.4, 2.1), metavar=('최소', '최대'), help='키의 범위(m). 어린이나 괴물이면 바꾼다')
    p.add_argument('--max-tris', type=int, default=0, help='삼각형 예산. 0 이면 보지 않는다')
    a = p.parse_args()
    files = [f for q in a.paths for f in ([os.path.join(q, n) for n in sorted(os.listdir(q)) if n.lower().endswith('.glb')] if os.path.isdir(q) else [q])]
    bad = skipped = 0
    for f in files:
        try:
            bad += check(f, *a.height, a.max_tris) > 0
        except (Unsupported, OSError, ValueError, KeyError, IndexError, struct.error) as e:
            skipped += 1
            print(f'{os.path.basename(f)}\n  검사하지 못함: {type(e).__name__}: {e}')
    print(f'파일 {len(files)}개: 결함 {bad}, 검사하지 못함 {skipped}')
    sys.exit(1 if bad else 2 if skipped or not files else 0)


if __name__ == '__main__':
    main()
