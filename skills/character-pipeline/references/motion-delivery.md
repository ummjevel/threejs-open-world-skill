# 만드는 순서 2: 동작에서 게임 안까지

읽을 때: 뼈대가 있는 모델에 동작을 입힐 때, 파일을 줄일 때, three.js 에서 불러올 때. 앞 단계는 [build-order.md](build-order.md) 에 있다.
three.js 에 대한 설명은 r188 의 소스를 읽거나 실행해 확인했다(2027-01-01). 다른 판이면 다시 확인한다.

목차: 1 동작 고르기 · 2 다른 뼈대로 옮기기 · 3 단계별 세부 수준(LOD) · 4 압축과 묶기 · 5 three.js 에서 불러오기 · 6 치우기

## 1. 동작 고르기

- 필요한 동작을 표로 적는다: 이름, 길이, 반복하는가, 제자리인가, 어디서 이어지고 어디로 가는가.
- **이동은 제자리 클립으로 통일한다.** 위치는 게임이 옮긴다. 클립에 이동이 들어 있으면 모델이 앞으로 갔다가 되돌아온다. `check_character.py` 가 클립마다 뿌리의 수평 이동을 찍는다 [구현 완료].
- 첫 묶음은 서기, 걷기, 뛰기다. 이 셋의 발이 맞은 뒤에 나머지를 더한다.
- 걷기의 자연 속도를 재고 재생 빠르기를 맞추는 법, 발을 땅에 고정하는 법은 [characters-motion.md](../../../references/characters-motion.md) 3장에 있다 [제작 사례].

## 2. 다른 뼈대로 옮기기(리타기팅)

두 길이 있다. 먼저 길을 고른다.

| 상황 | 길 |
|---|---|
| 뼈 이름과 쉬는 자세가 같다 | 옮길 것이 없다. 같은 클립을 그대로 재생한다. 키만 다르면 골반의 이동량에 다리 길이 비율을 곱한다 |
| 뼈 구성이 비슷하고 쉬는 자세가 조금 다르다(두 발 인물의 T 자세와 A 자세, Mixamo → 다른 기성 몸) | `SkeletonUtils.retargetClip` + 뼈마다 보정 행렬 [설계 제안] |
| 쉬는 자세와 축이 크게 다르다(BVH 등) | 마디의 방향으로 옮긴다. [characters-motion.md](../../../references/characters-motion.md) 9장 [제작 사례] |

`retargetClip(target, source, clip, options)` 을 쓸 때 [설계 제안]:

```js
import { retargetClip } from 'three/addons/utils/SkeletonUtils.js';
// 왼쪽이 내 모델(target)의 뼈, 오른쪽이 동작 쪽(source)의 뼈다. 거꾸로 적으면 오류 없이 트랙이 0개인 클립이 나온다
const names = { Hips: 'mixamorigHips', LeftUpLeg: 'mixamorigLeftUpLeg' /* … 모든 뼈 */ };
const clip = retargetClip(targetSkinnedMesh, sourceSkinnedMesh, sourceClip, {
  names,
  hip: 'mixamorigHips',          // 동작 쪽의 골반 이름. 기본값이 'hip' 이라 적지 않으면 골반이 움직이지 않는다
  scale: targetLeg / sourceLeg,  // 다리 길이의 비율. 골반의 위치에만 곱해진다
  // localOffsets: { 내 뼈 이름: Matrix4 }  두 쉬는 자세의 차이. 팔이 벌어지거나 비틀리면 이것이 빠진 것이다
});
if (!clip.tracks.length) throw new Error('이름 표의 방향이나 철자를 확인한다');
```

- 스킨 없이 뼈만 든 동작 파일을 그대로 넘기면 `Cannot read properties of undefined (reading 'bones')` 로 멈춘다. 이름 표가 틀린 것이 아니다. `source` 자리에 `new THREE.Skeleton(뼈 배열)` 을 넘긴다(표본으로 확인). 뼈 배열은 `traverse` 로 `isBone` 인 것을 모은다.
- 이름 표의 방향은 표본 모델로 돌려 확인했다. 바르게 적으면 트랙 20개, 거꾸로 적으면 0개다. 쉬는 자세가 다른 두 모델로는 시험하지 않았다.
- 게임을 켤 때마다 옮기지 않는다. 한 번 옮겨 파일로 굽는다.
- 옮긴 뒤에 볼 것: 두 모델을 나란히 세워 같은 순간을 견준다. 어깨, 손, 골반, 발, 물건을 잡는 자리를 본다.
- 디딘 발은 옮기면 반드시 조금 어긋난다. 다리 IK 로 다시 고정한다.
- 팔이 몸을 뚫으면 체형 차이다. 위팔을 조금 벌리는 보정을 클립 전체에 더한다.

## 3. 단계별 세부 수준(LOD)

사람의 비용은 셋이다. **동작 계산, 그리기 횟수, 삼각형.** 사람이 많으면 대개 앞의 둘이 먼저 걸린다. 무엇이 걸렸는지 재고 줄인다.

**동작을 솎기** [제작 사례]. 지난 프로젝트의 값이다. 메시는 바꾸지 않고 계산만 줄였다.

| 카메라에서의 거리 | 하는 일 |
|---|---|
| 14 m 안 | 모두 한다. 숨쉬기와 손가락까지 |
| 22 m 안 | 디딘 발 고정 |
| 28 m 밖 | 두 프레임에 한 번. 뼈 보정은 하지 않는다 |
| 55 m 밖 | 네 프레임에 한 번 |
| 90 m 밖 | 그리지도 계산하지도 않는다 |

- 건너뛴 프레임의 시간을 모아 다음에 한꺼번에 준다. 버리면 먼 사람이 느리게 걷는다.
- 쓰러진 사람은 멀어도 솎지 않는다. 서 있는 자세가 남아 보인다.
- 화면 밖을 거리만으로 판단한 시험은 틀린 결과를 낸다([characters-motion.md](../../../references/characters-motion.md) 10장).

**메시 바꾸기** [설계 제안]. 지난 프로젝트는 하지 않았다.

| 단계 | 거리의 시작값 | 삼각형 | 뺄 것 |
|---|---|---|---|
| 0 | 10 m 안 | 전부 | 없다 |
| 1 | 10~30 m | 40 % | 손가락, 입안, 머리카락 조각의 절반 |
| 2 | 30 m 밖 | 10~15 % | 얼굴의 굴곡, 재질을 하나로 |

- 기성 모델에 낮은 단계가 들어 있으면 그것부터 쓴다. Rocketbox 가 그렇다([choosing-source.md](choosing-source.md) 3장).
- 모든 단계가 **같은 뼈대**를 쓴다. 단계마다 `SkinnedMesh` 를 만들고 같은 `Skeleton` 에 묶으면 동작은 한 번만 계산한다.
- 자동으로 줄이면 어깨와 얼굴이 먼저 무너진다. 줄인 뒤 자세 시트를 다시 본다.
- 바꾸는 거리와 되돌리는 거리를 10 % 쯤 벌린다. 같으면 경계에서 깜박인다.
- 도구: [glTF-Transform](https://gltf-transform.dev/)(4.5.1, MIT)의 simplify, [gltfpack](https://github.com/zeux/meshoptimizer/tree/master/gltf)(1.3.0, MIT)의 `-si 0.4`. 써 보지 않았다.

## 4. 압축과 묶기

| 방법 | 줄어드는 것 | 상태 |
|---|---|---|
| 그림 크기를 줄인다 | 받는 양과 그림 메모리 | [제작 사례] 먼저 한다 |
| 형상을 정수로 줄여 부위 하나를 파일 하나로 묶는다 | 받는 양, 요청 수 | [제작 사례] [굽는 예제](../../../references/examples/avatar-bake/README.md), [pack_assets.py](../../../scripts/pack_assets.py) |
| GLB + meshopt | 받는 양 | [설계 제안] 표준이라 도구가 많다 |
| KTX2 그림 | 받는 양과 그림 메모리 | [설계 제안] 풀어 주는 파일을 함께 실어야 한다 |

- 지난 프로젝트는 몸 한 벌이 가운데 값 218 KB, 머리 하나가 302 KB 다(그림 포함). 사람 묶음 전체는 약 36 MB 다.
- 새로 시작하면 GLB 로 시작한다 [설계 제안]. 자체 형식은 사람이 수십 명이고 부품을 나눌 때 값을 한다.
- 순서: 검사 → LOD → 그림 줄이기 → 압축 → 게임에서 확인. 압축한 파일은 검사 도구가 읽지 못한다.

```bash
gltfpack -i hero.glb -o hero.opt.glb -c -kn      # -c: meshopt 압축, -kn: 이름이 있는 노드를 남긴다(뼈와 소품 자리를 이름으로 찾으므로)
```

- 압축한 뒤 **뼈 이름, 클립 이름, 모프 이름이 남았는지** 게임에서 출력해 본다. 이름이 사라지면 동작이 조용히 멈춘다.
- 정수로 줄이면 아주 얇은 틈(눈꺼풀, 입술, 겹친 옷)이 닿을 수 있다. 얼굴을 가까이에서 전후로 견준다.

## 5. three.js 에서 불러오기

```js
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);   // 압축하지 않았으면 이 부분을 뺀다
export async function loadCharacter(url) {
  const gltf = await loader.loadAsync(url);
  gltf.scene.updateMatrixWorld(true);                                 // 경계 구를 재기 전에 반드시 부른다
  gltf.scene.traverse(o => { if (o.isSkinnedMesh) { o.castShadow = true; o.computeBoundingSphere(); o.boundingSphere.radius *= 1.5; } });   // 복제본이 물려받는다
  const byName = new Map(gltf.animations.map(c => [c.name, c]));
  return function spawn() {                                           // 부를 때마다 한 사람
    const body = clone(gltf.scene);                                   // Object3D.clone() 은 뼈대를 나눠 쓴다. 반드시 이것을 쓴다
    const mixer = new THREE.AnimationMixer(body);
    const play = name => { const c = byName.get(name); if (!c) throw new Error('없는 클립: ' + name); return mixer.clipAction(c).play(); };
    return { body, mixer, play };
  };
}
```

- 상태: [설계 제안]. 읽기, 경계 구, `clone` 은 Node 에서 표본 모델과 cm 단위 모델로 확인했다. 압축을 푸는 부분과 화면은 확인하지 않았다.
- `clone` 은 뼈대를 따로 만들고 형상과 재질은 나눠 쓴다. 한 사람의 재질 색을 바꾸면 모두 바뀐다. 바꿀 재질만 `material.clone()` 한다.
- 경계 구를 1.5배로 키운 까닭: three.js 는 처음 자세로 잰 경계로 화면 밖인지를 정한다. 동작이 그 밖으로 나가면 화면 안에서도 사라진다. 표본의 걷기는 1.17배가 필요했다. 경계 구는 원본에서 한 번 잰다. 복제한 직후에 재면 행렬이 아직 갱신되지 않아 구가 몸에서 벗어난다. 그렇게 했더니 cm 단위 모델의 정점이 모두 구 밖에 있었다. 눕거나 구르는 동작은 직접 재서 더 키운다.
- 지난 프로젝트는 `frustumCulled = false` 로 아예 끄고 90 m 밖만 숨겼다 [제작 사례]. 사라지는 일은 없지만 **카메라 뒤의 사람도 그린다.** 사람이 모이는 곳에서는 경계를 키우는 쪽을 먼저 쓴다.
- 정면이 +Z 인지 첫 화면에서 본다. 반대면 내보낼 때 고친다. 게임 코드에 180° 를 넣지 않는다.
- 먼저 뜨고 나중에 바꿔 끼운다: 플레이어와 처음 몇 명만 기다리고, 나머지는 같은 성별의 대역으로 세운다 [제작 사례]. 늦게 온 모델이 고른 옷을 덮어쓰는 문제는 [wardrobe.md](../../../references/wardrobe.md) 8장에 있다.
- 파일을 받지 못하면 대역을 남기고 경고를 찍는다. 확인: 파일 이름을 바꿔 놓고 게임이 뜨는지 본다.

## 6. 치우기

- 사람을 장면에서 빼는 것만으로는 메모리가 돌아오지 않는다. 뼈대마다 뼈의 값을 담은 작은 그림이 있다.
- **상황** 지난 프로젝트에서 인물이 나타났다 사라질 때마다 `renderer.info.memory.textures` 가 한 사람에 2씩 늘었다. **원인** 장면에서만 뺐다. **해결** 아래 세 줄이다. 같은 게임의 다른 모듈은 `skeleton.dispose()` 로 30번 만들고 치운 뒤 371 → 371 을 확인했다 [제작 사례].

```js
mixer.stopAllAction(); mixer.uncacheRoot(body);
body.traverse(o => { if (o.isSkinnedMesh) o.skeleton.dispose(); });
body.removeFromParent();                         // 형상과 재질은 나눠 쓰므로 마지막 한 사람까지 지우지 않는다
```
