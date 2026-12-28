# 순위 서버 예 (Cloudflare Pages Functions + D1)

실제로 쓴 코드의 사본이다. 게임에 맞춰 바꿀 곳은 정해져 있다.

| 파일 | 하는 일 | 바꿀 곳 |
|---|---|---|
| `schema.sql` | 표 세 개와 고치기·지우기·덮어쓰기를 막는 트리거 | 없음 |
| `rules.js` | 닉네임 검사, 기록 검사, 점수 계산 | `missions.js` 를 가져오는 줄과 `judge()`. 게임의 점수 식을 그대로 쓴다 |
| `api.js` | 응답 꼴, 출처 검사, 순위 읽기, 몰아치는 요청 막기 | 없음 |
| `functions/api/run.js` · `scores.js` | `POST /api/run`, `GET·POST /api/scores` | 없음 |
| `ranks.js` | 게임 쪽 모듈. 서버가 없으면 조용히 꺼진다 | 화면 문구 |
| `scores.sh` | 기록 보기, 내려받기, 화면에서 가리기 | 프로젝트 이름, 코스 이름 |
| `test/` | `pserve.sh` 로 로컬 서버와 로컬 D1 을 띄우고 `api.mjs`(서버) · `rank.mjs`(브라우저) | 폴더 경로 |

배포는 `../pages-deploy/deploy_pages.sh` 가 함께 한다. 서버의 까닭과 한계는 `../../online-ranking.md` 를 읽는다.
