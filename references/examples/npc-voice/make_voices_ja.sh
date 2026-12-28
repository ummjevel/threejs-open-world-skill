#!/bin/bash
# 게임 대사 전체를 일본어 음성으로 만든다(Irodori-TTS v5-Small, 맥 로컬, API 키 없음).
#
#   bash <저장소>/tools/voice/make_voices_ja.sh              # 전부(이미 만든 것은 건너뛴다)
#   bash <저장소>/tools/voice/make_voices_ja.sh --limit 8    # 시험 삼아 8개만
#   bash <저장소>/tools/voice/make_voices_ja.sh --ids talk_huh,bump_02 --reseed 1   # 그 대사만 다시 뽑기
#
# try_irodori.sh 가 깔아 둔 환경(tools/voice/.irodori)과 기준 음성(tools/voice/voice_ref/irodori)을 쓴다.
# 결과: <저장소>/voice_src_ja/<목소리>/<id>.wav. 도중에 멈춰도(Ctrl+C) 다시 실행하면 이어서 만든다.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$HERE/.irodori/Irodori-TTS"
PY="$REPO/.venv/bin/python"

[ -x "$PY" ] && [ -d "$REPO/irodori_tts" ] || {
  echo "Irodori-TTS 환경이 없습니다. 먼저 한 번 실행해 주세요: bash $HERE/try_irodori.sh"
  exit 1
}
[ -f "$HERE/lines_ja.json" ] || { echo "일본어 대본(lines_ja.json)이 없습니다."; exit 1; }

# 맥이 잠들면 생성이 멈춘다. 도는 동안 잠들지 않게 한다(화면은 꺼져도 된다).
KEEP=""
if [ "$(uname -s)" = "Darwin" ] && command -v caffeinate >/dev/null 2>&1; then KEEP="caffeinate -i"; fi

status=0
# 공식 저장소는 꾸러미로 설치되지 않는다. 저장소 폴더를 파이썬 경로에 넣어야 irodori_tts 를 찾는다.
( cd "$REPO" && IRODORI_REPO="$REPO" PYTHONPATH="$REPO" $KEEP "$PY" "$HERE/gen_irodori_lines.py" "$@" ) || status=$?
exit $status
