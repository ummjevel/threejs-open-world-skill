# 공기 · 색 마무리 · 얼굴 예제(film-look)

실제로 쓴 코드의 사본이다. 설명은 `../../film-look.md` 에 있다. 그대로 돌지는 않는다. 게임의 다음 것들이 있어야 한다.

| 파일 | 기대는 것 |
|---|---|
| `air.js` | `core.js` 의 `csm`(CSM), `composer`(OutputPass 를 담은 EffectComposer), `HOOKS.light` · `update` · `late`, `lighting.js` 의 `sunSeen()`(해가 가리지 않고 화면 안에 있는 정도 0~1). CSM 이 없으면 유니폼을 `onBeforeCompile` 에서 건다 |
| `face.js` | `w.humans` 의 사람 객체(`h.bones` 뼈 이름표, `h.g` 묶음, `h.k` 쓰러짐, `h.hr.faceOn` 맞은 표정), Bip01 얼굴 뼈 |
| `face-test.mjs` | 시험 손잡이 `__g` · `__q`, `runner.js` 의 `addRunner` · `say`. 결과 화면은 `shots/` 에 쓴다 |

- 하늘 셰이더 쪽의 짝: `air.js` 가 `L.hazeS`(선형 색 여섯 값)를 남긴다. 하늘은 지평선 색에 `앞 셋 × pow(mu, 4) + 뒤 셋 × pow(mu, 40)` 을 더한다. `mu` 는 시선과 해의 내적이다.
- 뼈 이름, 눈꺼풀이 움직이는 축과 거리는 인물 모델마다 다르다. 표(`EYES`)와 `eye()` · `lids()` 를 고친다.
- 생각의 출처: Zambrini/squirrel-view-opus-5-6(MIT, Copyright 2026 Zambrini). 코드는 새로 썼다.
