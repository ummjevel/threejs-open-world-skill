# 인물 굽기 예제(avatar-bake)

이 폴더는 **실제로 돌린 코드의 사본**이다. 새 프로젝트에서 그대로 돌지는 않는다. 방법을 읽고 옮겨 쓴다.

- 경로가 작업 폴더(`./ava/src`)에 묶여 있다. 옮길 때 경로부터 바꾼다.
- `finish.py` 의 `OLD` 부분은 먼저 만들어 둔 16종의 1차 자산(색·법선·거칠기 그림)에 기댄다. 그 자산이 없으면 이 부분을 뺀다.
- 다시 돌려 확인하지 않았다. 원본 내려받기가 4.5 GB 다.
- Blender 는 쓰지 않는다. 파이썬(numpy, OpenCV, Pillow, numba, scipy, scikit-learn)과 Node(three.js 의 FBXLoader)를 쓴다.

| 파일 | 하는 일 |
|---|---|
| `bake.sh` | 전체 순서: 내려받기 → 형상 덤프 → 얼굴 → 몸 → 마무리. 약 6~8분 |
| `fbx.txt` `t1.txt` `t2.txt` | 받을 파일 목록(Microsoft Rocketbox 저장소의 경로) |
| `dump.mjs` | FBX 를 읽어 재질 종류별 정점·뼈 가중치를 원시 파일로 쓴다. 뼈 번호를 성별 공통 순서로 바꾼다 |
| `avlib.py` | 공통 도구: 덤프 읽기, UV 래스터화, 머리카락·피부 마스크 |
| `headspec.py` | 새 얼굴 목록. A = 머리 모양·나이·골격, B = 이목구비, 톤, 머리 색, 부위별 비율 |
| `heads.py` `bake_heads.py` | 얼굴 섞기와 굽기. 색 1024, 법선 512, 마스크 256, 머리카락 조각 768 |
| `bodies.py` | 몸(옷) 굽기. 색 768, 법선 512, 마스크 384(R 색 바꾸기 구역, G 거칠기, B 피부) |
| `encode.py` | 해상도와 JPEG 품질을 한곳에서 정한다 |
| `pack.py` | 형상을 작은 이진 파일로: 위치 int16, 법선 int8, UV int16, 뼈 번호·가중치 uint8, 색인 uint16 |
| `finish.py` | 공용 뼈대와 피부·머리카락 기준 밝기(`meta.json`)를 만들고 게임 폴더로 복사한다 |
| `pack_people.py` | 부위 하나(형상 + 그림)를 파일 하나로 묶는다. 384개 → 99개 |
| `avatars.js` | 게임 쪽 로더. 묶음 읽기, 마스크로 머리 색·피부 톤·옷 색 바꾸기, 머리와 몸 조합, 소품, 지연 로딩 |
| `bake_bust.py` | 옷마다 원래 짝이던 머리의 목·가슴 살을 떼어 낸다(`wardrobe.md` 4장) |
| `closet.js` · `closetdata.js` | 옷 갈아입기의 화면·카메라와 옷·색·소품 목록(`wardrobe.md`) |

라이선스: Microsoft Rocketbox 는 MIT 다. 고지를 남긴다(`templates/NOTICE.md`). 새 얼굴은 라이브러리 모델끼리만 섞는다. 실제 사람을 본뜨지 않는다.
