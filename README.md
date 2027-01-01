**한국어** · [English](README.en.md)

# threejs-open-world-skill

실제 거리를 브라우저 3D 게임으로 옮기는 방법을 담은 에이전트 스킬입니다. three.js로 만들고, 빌드 과정이 없습니다.

상가 거리와 사무실 두 층을 옮긴 3인칭 오픈월드 게임을 AI 에이전트와 함께 만들며 배운 것을 정리했습니다. 잘된 방법과 함께 실패한 과정, 직접 잰 수치를 남겼습니다.

문서는 한국어로 쓰여 있습니다.

## 들어 있는 것

| 위치 | 내용 |
|---|---|
| [`SKILL.md`](SKILL.md) | 작업 순서와 문서 목차. 여기서 시작합니다 |
| [`references/`](references) | 주제별 문서 29개: 구조, 그래픽, 인물 동작, 물리, 교통과 길 안내, NPC, 소리, 시험, 배포 |
| [`references/examples/`](references/examples) | 게임에서 실제로 쓴 코드의 사본 |
| [`references/templates/`](references/templates) | 에이전트에게 주는 작업 지침과 인계 문서 양식 |
| [`scripts/`](scripts) | 작업 폴더 만들기, 지도 자료 변환, Blender 모델 제작, 화면 없는 브라우저로 하는 시험 |
| [`assets/starter/`](assets/starter) | 바로 실행되는 최소 게임 |

## 설치

Claude Code에서는 스킬 폴더에 내려받습니다. 폴더 이름은 스킬 이름과 같은 `threejs-open-world-game`으로 둡니다.

```bash
git clone https://github.com/ummjevel/threejs-open-world-skill ~/.claude/skills/threejs-open-world-game
```

그다음 "우리 동네를 걸어 다닐 수 있는 3D 게임으로 만들어줘"처럼 요청합니다. 에이전트 없이 문서만 읽어도 됩니다.

최소 게임을 직접 실행하고 시험하려면 Node.js와 Chrome 또는 Chromium이 필요합니다.

```bash
bash ~/.claude/skills/threejs-open-world-game/scripts/setup.sh ~/my-game
source ~/my-game/env.sh
run-test.sh regression
```

## 읽기 전에

- 문서의 항목에는 상태가 붙어 있습니다. `[구현 완료]`는 이 저장소의 코드로 실행해 확인한 것, `[제작 사례]`는 게임을 만들며 겪은 것, `[설계 제안]`은 아직 확인하지 않은 것입니다.
- `references/examples/`의 코드는 게임에서 떼어 낸 사본이라 그대로 실행되지 않는 것이 있습니다. 폴더마다 README가 있습니다.
- 게임 소스, 건물 조사 자료, 사무실 배치는 들어 있지 않습니다.

## 참고한 자료

### 기법을 배운 곳

| 자료 | 배운 것 | 이용 조건 |
|---|---|---|
| [Zambrini/squirrel-view-opus-5-6](https://github.com/Zambrini/squirrel-view-opus-5-6) | 해 쪽 안개와 색 마무리, 눈 깜박임과 시선 | MIT. 생각을 참고하고 코드는 새로 썼습니다 |
| [Rneayan/gyeongbokgung-procedural-3d](https://github.com/Rneayan/gyeongbokgung-procedural-3d) | 표면의 때와 낡음, 고정 시점으로 전후 비교하기 | 오픈소스가 아닙니다(All rights reserved). 생각만 참고했고 코드와 그림은 쓰지 않았습니다 |
| [The Level Design Book](https://book.leveldesignbook.com/process/env-art) | 환경 아트의 순서 | 문서 참고 |
| GDC 2010 [What Happened Here? Environmental Storytelling](https://www.gdcvault.com/play/1012647) | 흔적으로 이야기하는 공간 | 발표 소개 참고 |
| GDC 2021 [Census: The Systemic Backbone](https://gdcvault.com/play/1027360/) | 게임 속 인물의 일과와 관계 | 발표 소개 참고 |
| [Recast Navigation](https://recastnav.com/) | 길 찾기의 구조 | 문서 참고 |

### 게임과 도구에 쓴 것

| 자료 | 쓴 곳 | 라이선스 |
|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) | 3D 엔진 | MIT |
| [n8ao](https://github.com/N8python/n8ao) | 주변광 차폐 | CC0 |
| [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) | 사람 모델과 기본 동작 | MIT |
| [CMU Motion Capture Database](http://mocap.cs.cmu.edu/) | 격투와 일어나기 동작 | 사이트의 이용 조건 |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | 건물 윤곽, 도로, 신호등 위치 | ODbL. © OpenStreetMap contributors |
| [Seo et al. (2026)](https://doi.org/10.5281/zenodo.25470797) | 건물 높이와 층수 | CC BY 4.0 |
| [Irodori-TTS](https://github.com/Aratako/Irodori-TTS) | 인물의 목소리 | MIT |
| [ACE-Step 1.5](https://github.com/ACE-Step/ACE-Step-1.5) | 배경음 | MIT |

CMU 자료의 출처 문구: The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.

모델 파일과 지도 자료는 이 저장소에 없습니다. 쓰는 방법과 조건은 [`references/licensing.md`](references/licensing.md)에 정리했습니다.

### 살펴보고 쓰지 않은 것

목소리 엔진을 고를 때 [Pokka](https://huggingface.co/bgub/pokka)와 [audio.cpp GGUF 모음](https://huggingface.co/audio-cpp/audio.cpp-gguf)도 검토했습니다.

게임을 만드는 일반적인 방법 가운데 아래 항목은 살펴보고 넣지 않았습니다.

| 살펴본 것 | 쓰지 않은 까닭 |
|---|---|
| 간접광을 미리 굽는 조명 | 시각과 날씨가 바뀌는 거리에서는 구운 빛이 맞지 않게 됩니다. 별도 스킬로 다룰 예정입니다 |
| 캐릭터 제작(얼굴, 머리카락, 뼈대, 옷감) | 이 스킬은 공개된 사람 모델과 동작을 가져와 고쳐 씁니다. 처음부터 만드는 방법은 별도 스킬로 다룰 예정입니다 |
| 지형 생성과 침식, 서식 조건을 따르는 식생 | 실제 거리는 땅과 길의 모양이 지도에서 정해집니다. 식물은 가로수와 화단이면 충분했습니다 |
| 스캔한 3D 자산과 재질 사진 | 파일이 크고 자산마다 이용 조건이 다릅니다. 재질은 캔버스로, 건물과 차량은 Blender 스크립트로 만듭니다 |
| 픽셀 아트 | 실제 장소를 알아볼 수 있게 옮긴다는 목적과 맞지 않습니다 |
| 게임 엔진 편집기 연결 | 빌드 없이 파일만으로 도는 구성이라 연결할 편집기가 없습니다 |
| 그림과 모델을 만드는 유료 서비스 | 사용자의 컴퓨터에서 도는 도구로 충분했습니다. 쓰게 될 때의 지출 규칙만 [`asset-pipeline.md`](references/asset-pipeline.md) 9장에 적었습니다 |

화면 효과 가운데 쓰지 않은 것은 [`film-look.md`](references/film-look.md) 10장에 있습니다.

## 라이선스

이 저장소의 문서와 코드는 [MIT](LICENSE)입니다. 위 표의 자료는 각자의 조건을 따릅니다.
