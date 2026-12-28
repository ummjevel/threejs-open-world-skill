# 구조: 파일, HOOKS, 월드 객체, 약속

읽을 때: 새 게임의 틀을 잡을 때, 모듈을 새로 만들 때, 병렬로 나누기 전.
실제로 도는 본보기는 `assets/starter/` 에 있다(파일 7개). 2026-12-25 에 시험 여덟 가지를 돌려 모두 통과했다(`test-deploy.md` 1장).

목차: 1 구성 · 2 버전 · 3 파일 나누기 · 4 HOOKS · 5 월드와 사람 객체 · 6 좌표 · 7 갱신 순서 · 8 불러오기 · 9 성능 · 10 자주 틀리는 것 · 11 추가할 자리
상태 표시([구현 완료] · [제작 사례] · [설계 제안])의 뜻은 `SKILL.md` 에 있다.

## 1. 구성 [구현 완료]

- 게임은 빌드 없이 도는 ES 모듈 묶음이다. `index.html` 의 importmap 이 three.js 를 jsDelivr 에서 읽는다.
- 이렇게 하는 까닭은 두 가지다. 아티팩트는 정적 파일만 내보낸다. 파일 하나만 바꿔도 바로 업데이트할 수 있다.
- 모듈 하나가 기능 하나를 맡는다. 모듈은 불러오는 순간 `HOOKS` 에 스스로 등록한다. `game.js` 는 기능이 늘어도 커지지 않는다.

## 2. 버전 [제작 사례]

시작할 때 `npm view three version` 으로 최신 버전을 확인한다. `setup.sh` 가 이 일을 한다.

| 패키지 | 2026-12-25 에 확인한 버전 | 쓰는 곳 |
|---|---|---|
| three | 0.188.0 | 렌더러 |
| n8ao | 2.1.2 | 구석 음영(AO) 패스 |
| pretendard | 1.3.9 | 본문 글꼴 |
| playwright-core | 1.66.1 | 시험만 |

three r188 에서 확인한 것:
- 없어졌다: `SSRPass`, `GTAOPass`, `SAOPass`, `SSAOPass`, `TAARenderPass`, `Water2`, `Refractor`. 구석 음영은 `n8ao` 로 대신한다.
- 있다: `CSM`(여러 단 그림자), `LUTPass`, `BokehPass`, `FilmPass`, `AfterimagePass`, `Reflector`, `Water`, `Sky`, `WebGLRenderer.compileAsync`.
- `material.envMapIntensity` 는 그 재질에 `envMap` 이 직접 있을 때만 먹는다. `scene.environment` 만 있으면 `scene.environmentIntensity` 를 쓴다.
- `objects/Impostor.js` 는 `three/webgpu` 를 부르는 실험 기능이다. WebGL 구성에 섞지 않는다.

## 3. 파일 나누기 [제작 사례]

원칙: 한 파일은 주인이 한 명이다. 큰 파일은 병렬 작업을 시작하기 전에 나눈다. 여러 명이 한 파일을 고치면 통합할 때 손으로 합쳐야 한다.

| 묶음 | 파일 예 | 맡는 일 |
|---|---|---|
| 바탕(통합 담당만 고친다) | `core.js` `game.js` `mods.js` `geo2d.js` | 렌더러, 시간대, 충돌, 입력, 플레이어, 카메라, 갱신 순서 |
| 장소 | `osm.js` → `osm_ground.js` `osm_bldg.js` `osm_props.js`, `osmdata.js` | 바닥·도로 / 건물 / 가로 시설과 교통 / 좌표 자료 |
| 실내 | `office.js` `interior.js` `furniture.js` | 방과 벽 / 천장·창·조명 / 가구 |
| 사람 | `avatars.js` `locomotion.js` `moves.js` `down.js` `ragdoll.js` `npc.js` `peoplephys.js` | 모형 / 걷기 / 격투 / 일어남 / 넘어짐 / 행동 / 사람 물리 |
| 물리 | `physics.js` `vehicle.js` `traffic.js` `breakables.js` | 소품 / 탈것 / 교통 / 부서짐 |
| 겉모습 | `materials.js` `trees.js` `weather.js` `contact.js` `sky.js` `fx.js` | 재질 / 나무 / 날씨 / 접지 그림자 / 하늘 / 효과 |
| 상호작용 | `interact.js` `climb.js` `riding.js` | 앉기·들기·타기 / 오르기 / 탄 자세 |
| 화면과 소리 | `hud.js` `menu.js` `title.js` `mission.js` `audio.js` | HUD / 메뉴 / 첫 화면 / 미션 / 소리 |

모듈을 쓰는 규칙:
- 조정할 수치는 파일 위쪽 표 하나에 모으고, 단위와 뜻을 적는다. 사용자가 "조금 더 빠르게"라고 하면 표만 고친다.
- 새 화면 요소는 그 모듈이 직접 DOM 을 만들어 붙인다. `index.html` 을 여러 명이 고치지 않게 된다.
- 다른 모듈이 쓰는 내보내기 이름과 인자는 바꾸지 않는다. 바꿔야 하면 보고서에 적는다.
- 난수는 씨앗을 고정한다. 배치가 늘 같아야 시험 결과를 견줄 수 있다.

## 4. HOOKS [구현 완료]

`core.js` 가 함수 목록을 두고, 모듈이 거기에 함수를 넣는다.

| 이름 | 부르는 때 | 쓰는 예 |
|---|---|---|
| `built(w)` | 월드를 다 만든 직후 한 번 | 소품·표지판 더하기 |
| `begin(player)` | 시작 단추를 누른 직후 | 소리 켜기(브라우저는 사용자 입력 뒤에만 소리를 허락한다) |
| `enter(w, player)` | 월드에 들어갈 때 | 음악 바꾸기 |
| `update(dt, w, player)` | 매 프레임, 이동 뒤 카메라 앞 | 행동, 자세 보정, 날씨 |
| `late(dt, w, player, camera)` | 카메라가 정해진 뒤 | 카메라 흔들림, 실내 카메라 |
| `key(e, player)` | 키를 눌렀을 때 | 새 행동 |
| `hit(w, player, hits, S)` | 플레이어의 타격이 닿았을 때 | 효과, 소리 |
| `modal(e)` 하나 | 다른 키 처리보다 먼저 | 메뉴. `true` 를 돌려주면 게임이 키를 쓰지 않는다 |
| `act()` 하나 | E 키와 화면 안내가 함께 부른다 | 지금 할 일 하나 `{ text, fn }` |
| `light(L, sunDir, hour)` | 시각별 조명 값을 만든 직후 | 날씨와 계절이 조명을 고친다 |

| `home()` | 첫 화면으로 돌아갈 때 | 첫 화면을 다시 만든다 |
| `ride()` 하나 | 예전 타기 키(F) | 탈것만 고른다 |
| `travel({ from, to, at, player }, done)` 하나 | 월드를 옮길 때 | 이동 장면을 보여 주고 끝나면 `done()` 을 부른다. 모듈이 없으면 화면을 어둡게 했다가 넘어간다 |

- 스타터에 있는 것: `modal` `begin` `update` `late` `key` `enter` `built`. 나머지(`hit` `act` `light` `home` `ride` `travel`)는 지난 프로젝트에만 있다. [제작 사례]
- `begin(course, player)` 은 시작할 때마다 불린다. 첫 화면으로 돌아갔다 오면 두 번 이상 불린다. 한 번만 할 일은 모듈이 스스로 막는다. [제작 사례]
- `modal` 은 여러 모듈이 쓴다. 앞의 함수를 이어 부른다: `const f = HOOKS.modal; HOOKS.modal = e => mine(e) || (f ? f(e) : false);`
- `game.js` 는 매 프레임 뜻 없는 키 `{ code: 'Probe', repeat: true }` 를 `modal` 에 넣어 창이 열려 있는지 본다. 창 모듈은 모르는 `code` 에 아무 일도 하지 않아야 한다(`controls-ui.md` 4장).

공용 값을 여러 모듈이 고쳐야 할 때는 `light` 처럼 "값을 만든 직후 고칠 기회"를 훅으로 둔다. 모듈끼리 서로의 값을 덮어쓰지 않게 된다.

[제작 사례] 훅 하나가 예외를 던지면 프레임 루프가 멈춘다. 훅을 부를 때마다 `try` 로 감싸고, 시험에서는 그대로 던진다(`test-deploy.md` 11장). 스타터는 아직 감싸지 않는다.

## 5. 월드와 사람 객체 [제작 사례]

월드 `w`:

| 칸 | 뜻 |
|---|---|
| `key, name, group, b{x0,z0,x1,z1}, spawn{x,z,heading}, indoor` | 이름, 그림 묶음, 경계, 시작 위치, 실내인가 |
| `cols` | AABB 충돌체 `{x0,z0,x1,z1, tall, top}` 목록. `tall` 은 카메라도 막는다. `top` 은 올라설 수 있는 윗면 높이(m)다 |
| `cols.polys` | 볼록 다각형 충돌체 `[[x,z]…]`. 속성으로 `top`, 감싸는 원 `c` 를 단다 |
| `props, vehicles, humans, peds, parked, breaks` | 소품, 탈것, 사람, 보행자, 주차 차량, 부서지는 시설 |
| `acts` | E 로 하는 구역 행동 `{x, z, r, text, fn}` |
| `seats, sitSpots, labels` | 앉는 자리, 지도 글자 |

스타터에 있는 칸은 `key name group b spawn indoor cols cols.polys acts` 다. 나머지는 지난 프로젝트의 것이다.

플레이어: `{ x, z, heading, jy(발 높이), sp(속도), air, busy, veh, hp, down, carry }`

- `player.busy = { y, by }` 를 두면 `game.js` 가 이동·충돌·자세를 건드리지 않는다. 앉기, 타기, 오르기 모듈이 그동안 위치와 자세를 직접 정한다. 끝나면 `null` 로 되돌린다.
- `ctx` 는 모듈끼리 나누는 상태다: `cur`(지금 월드), `clock`, `goal{world,x,z,label}`, `actions`(메뉴가 부르는 동작), `wx`(날씨 값), `begin` `enter` `home`(시작, 월드 옮기기, 첫 화면으로). 스타터에는 `cur` `clock` `goal` 이 있다.

재질 표시: `material.userData.surf = 'asphalt' | 'paving' | 'brick' | 'curb' | 'grass' | 'water' | 'marking' | 'roof'`, 잎은 `material.userData.leaf = true`. 날씨, 계절, 발소리 모듈이 이 표시를 찾는다. 표시가 없으면 그 표면은 비에 젖지 않는다.

소품 표시: `obj.userData = { sit(앉는 높이), hp(부서지기까지), top(윗면 높이), mat(재질 이름) }`

## 6. 좌표 [구현 완료]

- x 는 동쪽(+), z 는 남쪽(+), y 는 위(+)다. 단위는 m 다. 북쪽 좌표 n 은 `z = −n` 이다.
- 방향 θ 의 앞은 `(sin θ, cos θ)`, 왼쪽은 `(cos θ, −sin θ)` 다. 모델은 +z 를 본다.
- 이 약속을 지침 첫 장에 적는다. 담당마다 다르게 잡으면 차가 옆으로 달리고 사람이 거꾸로 걷는다.

## 7. 갱신 순서 [구현 완료]

```
입력 → 플레이어 이동 → 탈것·사람 → HOOKS.update → 소품 → 카메라 → HOOKS.late → HUD → 그리기
```

- [제작 사례] **상황** 빨리 달리면 손이 손잡이에서 밀린다. **원인** 탈것이 옮겨지기 전에 손 위치를 계산했다. **해결** 자세 보정은 탈것 이동 뒤(`HOOKS.update`)에 한다.
- [제작 사례] **상황** 기본 자세가 보정 자세를 매 프레임 덮는다. **해결** 기본 동작 → 절차적 보정 순서로 두고, 손댄 뼈는 적어 두었다가 다음 프레임 전에 되돌린다(`keep` / `restore`).

## 8. 불러오기 [제작 사례]

- **상황** 모델 파일 하나가 없어서 불러오는 화면에서 멈췄다. **원인** `Promise.all` 은 하나만 실패해도 전체가 실패한다. **해결** 꼭 필요한 것만 `Promise.all` 에 두고 나머지는 `Promise.allSettled` 로 받는다. 없으면 절차적 모형으로 대신한다.
- 사람 모델은 단순한 모습부터 보이고, 다 받으면 바꾼다. 바꾼 뒤에는 모형마다 한 번 잰 값(앉은 자세 보정 등)을 다시 잰다. 캐시 열쇠에 형상의 `uuid` 와 크기를 넣으면 저절로 된다.
- 게시본이 갱신될 때 위치를 잃지 않게, 아티팩트가 제공하면 `window.claude?.hot` 의 `snapshot` 과 `ready` 로 월드·위치·시각을 넘긴다. 없으면 그냥 시작한다.
- `?q=0` 처럼 주소로 화질을 낮춰 시작하는 길을 만든다. 느린 기기와 실제 흐름 시험에 필요하다.

## 9. 성능 [제작 사례]

중간 화질에서 잰 값: 그리기 호출 약 765~1,150, 삼각형 약 0.5~1.0M(실제 지도 월드). 사무용 노트북의 프레임 수는 재지 못했다. 처음 배포할 때 화면 구석에 프레임 시간을 띄워 확인한다. 2026-12-26 에 실제 기기 두 대에서 잰 값과 재는 법은 `test-deploy.md` 10장에 있다.

| 방법 | 효과 |
|---|---|
| 같은 모형은 `InstancedMesh` 로 묶는다 | 차 44대도 그리기 호출은 차종 수만큼이다 |
| 구역(약 36 m) 단위로 묶는다 | 보이지 않는 구역을 통째로 거를 수 있다 |
| 먼 나무(66 m 밖)는 교차판 3장으로 바꾼다 | 나무당 삼각형 32개 |
| 먼 사람은 2~4프레임에 한 번 갱신한다 | 28 m, 55 m 를 경계로 삼았다 |
| 먼 그림자 단은 고정물만 담고 가끔 다시 그린다 | 카메라가 14 m 움직였을 때만 갱신했다 |
| 움직이지 않는 물체는 `matrixAutoUpdate` 를 끈다 | 월드 만든 직후(`built` 뒤) 한 번 얼린다 |
| 화질을 3단계 + 자동으로 둔다 | 평균 프레임이 31 ms 를 넘으면 한 단계 내리고, 18.5 ms 아래로 12초 지속되면 올린다. 간격만 보면 30 Hz 화면에서 까닭 없이 내려간다. 조건은 `quality-auto.md` 에 있다 |

## 10. 자주 틀리는 것 [제작 사례]

| 증상 | 원인 | 처방 |
|---|---|---|
| 벽을 세게 들이받으면 게임이 멈춘다 | 내보내지 않은 함수를 `A.drawSign()` 으로 불렀다. 그 길을 지날 때만 터진다 | `check-syntax.sh` 가 이름을 미리 확인한다. 무작위 시험을 함께 돌린다 |
| 소품이 건드리기 전까지 원점에 그려진다 | 리팩터링 중 `position.set` 이 주석 뒤로 밀렸다 | 고친 뒤 화면 한 장은 꼭 본다 |
| 같은 모듈이 두 번 돈다 | `mods.js` 에 주석만 다른 같은 import 가 두 줄 들어갔다 | 경로로 견줘 합친다(`integrate.sh`) |
| 시작 단추가 눌리지 않는다 | 새 메뉴의 id 가 첫 화면의 id 와 같았다 | id 앞에 모듈 이름을 붙인다. `run-test.sh real` 이 겹친 id 를 센다 |

## 11. 추가할 자리

미션 구조는 `missions.md` 로 옮겼다.

<!-- 추가할 자리: 모델을 읽는 모듈을 스타터에 넣을 때의 확장 지점. 만든 뒤 확인한 것을 적는다. -->
- [설계 제안] 스타터에는 자산을 기다리는 확장 지점이 없다. `game.js` 가 월드를 바로 짓고 `window.ready` 를 켠다. 모델을 읽는 모듈을 넣으려면 "불러오기" 확장 지점(예: `HOOKS.load`, `Promise` 를 돌려준다)이 먼저 있어야 한다. 없으면 시험 도중에 건물이 생겨 결과가 달라진다.
- [설계 제안] `core.js` 의 `block()` 에서 충돌체 등록만 떼어 `collider()` 로 내보낸다. GLB 건물과 상자가 같은 수치로 막힌다.
