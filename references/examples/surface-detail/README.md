# 표면 디테일 예제(surface-detail)

실제로 쓴 코드의 사본이다. 설명은 `../../surface-detail.md` 에 있다. 그대로 돌지는 않는다. 각 파일의 머리말에 기대는 변수를 적었다.

| 파일 | 내용 |
|---|---|
| `textures.js` | 이어지는 얼룩 그림(`dirtMap`), 카펫 타일, 바닥색에 곱하는 등불 재질(`poolMat`) |
| `wall-window.glsl` | 켜진 창의 방 상자, 맞은편 건물 윤곽, 벽 밑동의 흙물과 젖음 |
| `edge-pass.glsl` | 깊이로 찾는 모서리. OutputPass 에 끼운다 |
| `sign-mirror.js` | 젖은 바닥에 비친 간판. 인스턴스 네모 한 묶음 |
| `board.mjs` | 고정 시점 목록을 찍는 시험. 자리와 시험 손잡이(`__g`, `__ms`, `__wx`)는 게임마다 고친다 |
| `pair.py` | 두 판의 화면을 나란히 붙인다 |
| `cost.mjs` · `qual.mjs` | 그리기 시간 견주기 · 화질 × 월드 × 날씨마다 셰이더 오류와 검은 화면 찾기 |

three.js r188 에서 썼다. `<color_fragment>` 같은 셰이더 조각 이름은 버전이 바뀌면 다시 확인한다.
