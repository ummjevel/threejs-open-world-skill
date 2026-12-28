# NPC 목소리 예제(npc-voice)

이 폴더는 **실제로 쓴 코드의 사본**이다. 방법은 `../../npc-voice.md` 에 있다. 먼저 그 문서를 읽는다.

- 키와 토큰은 들어 있지 않다. 생성기는 환경변수 `OPENAI_API_KEY` 에서만 읽는다.
- 절대 경로는 없다. `gen_voices.mjs` 머리말의 실행 예 한 줄에서 경로를 `<저장소>` 로 바꿨다. 그 밖의 코드는 원본과 같다.
- 도구 셋(`gen_voices.mjs`, `pack_voices.py`, `build_lines.mjs`)은 저장소의 `tools/voice/` 에 있다고 본다. 두 단계 위를 저장소 뿌리로 잡고 결과를 `<뿌리>/voice_src/` 에 쓴다. 옮길 때 그 자리에 둔다. 이 폴더에서 바로 돌릴 때는 `--out` 과 `--src` 로 다른 곳을 준다.
- `lines.json` 은 본보기다. 실제 파일에서 설정은 그대로 두고 대사는 10줄만 남겼다(실제는 249문장). 견본 문장에서 장소 이름을 뺐다.
- `voice.js` 는 혼자 돌지 않는다. 게임의 `HOOKS`, 말풍선 모듈의 `onSay`, 소리 모듈의 `voiceCtx()` 와 `speech()` 가 있어야 한다(`../../npc-voice.md` 9장). 스타터에는 뒤의 셋이 없다.
- Supertonic 3 생성기는 넣지 않았다. 2026-12-26 에 결과를 확인하지 못했다. 핵심 줄은 `../../npc-voice.md` 5장에 있다.
- 필요한 것: Node 18 이상, Python 3, ffmpeg(묶을 때).

| 파일 | 하는 일 |
|---|---|
| `lines.json` | 목소리 표(키 → 엔진의 목소리 이름과 말투 지시), 엔진 설정, 비교표, 대사 목록 |
| `build_lines.mjs` | 게임의 `lines_*.js` 와 한 줄 말 표를 모아 `lines.json` 의 대사 목록을 다시 쓴다. 같은 글자는 한 줄로 합친다 |
| `gen_voices.mjs` | 생성기. Realtime(WebSocket)과 전용 TTS(HTTP) 두 길. 의존 패키지 없음 |
| `pack_voices.py` | 무음 자르기, 크기 맞추기, 묶음 × 목소리마다 mp3 한 파일, `index.json`, 듣기용 WAV |
| `try_irodori.sh` · `gen_irodori.py` · `make_voices_ja.sh` · `gen_irodori_lines.py` | 로컬 엔진(Irodori-TTS v5)을 설치하고 견본, 이어서 전체를 만든다. 키가 필요 없다. 끊겨도 바뀐 줄만 이어서 만든다(`../../npc-voice.md` 12장) |
| `lines_ja.sample.json` · `chk_ja.py` | 연기 태그가 든 일본어 대본의 본보기 10줄 · 한국어 원문과 어긋난 줄, 태그의 꼴을 찾는 검사기 |
| `voice.js` | 게임 쪽 재생 모듈. 글자로 조각을 찾아 그 사람의 자리에서 튼다 |
| `mock_realtime.mjs` | 시험용 가짜 서버. `127.0.0.1:8765` 에서 Realtime 의 이벤트 순서와 전용 TTS 를 흉내 낸다 |

## 가짜 서버로 돌려 보기

키 없이 생성기와 묶는 도구를 끝까지 돌린다. 결과는 스킬 폴더 밖에 둔다.

```bash
T=$(mktemp -d)
node mock_realtime.mjs &                                   # 127.0.0.1:8765
export OPENAI_API_KEY=test-local                           # 가짜 서버는 test- 로 시작하는 값만 받는다. 진짜 키를 넣지 않는다
VOICE_API_URL=http://127.0.0.1:8765 node gen_voices.mjs --out=$T/voice_src
VOICE_WS_URL=ws://127.0.0.1:8765/v1/realtime node gen_voices.mjs --engine=realtime --model=gpt-realtime-2.1-mini --only=f1,m2 --out=$T/voice_rt
python3 pack_voices.py --src $T/voice_src
kill %1
```

2026-12-26 에 이 사본들로 돌린 결과다.

| 돌린 것 | 결과 |
|---|---|
| 전용 TTS 길 | 33개를 만들었다(녹음 28 + 견본 5). 실패 0. 다시 돌리면 "새로 만들 것 0개" |
| Realtime 길(`f1`, `m2`) | 14개를 만들었다. 실패 0. 두 문장은 2번째에 통과했다(틀린 전사, 한도 오류). 한 문장은 △ 로 남았다(끝까지 틀린 전사). 가짜 서버가 pong 을 20번 받았다 |
| 틀린 키 | "연결 거절: HTTP/1.1 401 Unauthorized" 를 찍는다. 끝말이 "만든 것이 없습니다…" 로 바뀐다. 끝 코드 1 |
| 키 없음 | 넣는 법을 알려 준다. 끝 코드 2 |
| Realtime 길에 `f2`(nova) | 가짜 서버가 세션을 거절한다. nova 는 Realtime 목소리 목록에 없다 |
| 묶기 | mp3 8개(묶음 2 × 목소리 4), `index.json`, 듣기용 `samples.wav` 와 `lines_demo.wav` |
| 모으기 | 임시 게임 폴더(한 줄 말 3문장, 자료 파일 3문장)에서 5문장, 녹음 17개. 같은 글자 1건을 합쳤다 |

## 알아 둘 것

- 가짜 서버가 주는 소리는 사인파다. 음질은 볼 수 없다. 프로토콜과 오류 처리만 본다.
- 가짜 서버의 포트(8765)는 코드에 적혀 있다. 이미 쓰는 중이면 뜨지 않는다.
- `build_lines.mjs` 는 한 줄 말을 `npclife.js` 의 `const SAY = { … }` 표에서 정규식과 `eval` 로 뽑는다. 프로젝트에 맞게 고친다. 자기 저장소의 파일에만 쓴다. 쓰면 옆의 `lines.json` 을 덮어쓴다.
- `pack_voices.py` 의 머리말은 듣기용 파일을 mp3 라고 적었다. 실제로는 WAV 로 나온다. 끝을 줄이는 길이는 주석에 6 ms, 코드에 0.008초로 적혀 있다.
- 생성기의 기본 엔진은 `lines.json` 의 `engine` 이다. 본보기는 12/26 의 값(`tts-1-hd`)이다. 엔진은 아직 정해지지 않았다.
- 음성은 AI 합성이다. 게임에 넣으면 크레딧에 적는다.
