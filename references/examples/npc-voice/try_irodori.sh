#!/bin/bash
# Irodori-TTS v5 (일본어) 연기 견본을 맥에서 만든다. API 키가 필요 없다.
#
#   bash <저장소>/tools/voice/try_irodori.sh            # 전부 만든다
#   bash <저장소>/tools/voice/try_irodori.sh --only f2 --seed 7   # 그 목소리만 다른 사람으로
#   bash <저장소>/tools/voice/try_irodori.sh --device cpu         # 가속 없이
#
# 하는 일
#   1) 공식 저장소(Aratako/Irodori-TTS, MIT)를 확인한 판으로 받는다  → tools/voice/.irodori/
#   2) 그 안에 파이썬 환경을 만든다(uv). 맥에서는 MPS 를 쓰는 PyTorch 가 깔린다
#   3) 모델(Aratako/Irodori-TTS-v5-Small, 4.75 GB)을 Hugging Face 에서 받는다. 로그인이 필요 없다
#   4) act_ja.json 의 대사를 만든다 → tools/voice/voice_try/irodori-v5/
# 처음 한 번은 내려받기 때문에 오래 걸린다. 두 번째부터는 생성만 한다.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="$HERE/.irodori"
REPO="$WORK/Irodori-TTS"
PIN="f3c7855777276a46fc8114034226fb2288b53424"   # 2026-12-25. 문서와 코드를 읽고 확인한 판
OUT="$HERE/voice_try/irodori-v5"

say() { printf '\n== %s\n' "$1"; }

if [ "$(uname -s)" != "Darwin" ]; then
  echo "알림: 맥이 아닙니다. 그대로 진행하지만 이 스크립트는 맥(터미널)에서 쓰도록 만들었습니다."
fi
command -v git >/dev/null 2>&1 || { echo "git 이 없습니다. 'xcode-select --install' 을 먼저 실행해 주세요."; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "python3 이 없습니다."; exit 1; }
mkdir -p "$WORK"

say "1/4 uv 확인"
if command -v uv >/dev/null 2>&1; then
  UV="uv"
  echo "있음: $(uv --version)"
else
  echo "uv 가 없어 작업 폴더 안에 따로 깝니다(시스템은 건드리지 않습니다)."
  [ -x "$WORK/.uvenv/bin/uv" ] || {
    python3 -m venv "$WORK/.uvenv"
    "$WORK/.uvenv/bin/python" -m pip install -q --upgrade pip
    "$WORK/.uvenv/bin/python" -m pip install -q uv
  }
  UV="$WORK/.uvenv/bin/uv"
  echo "설치: $("$UV" --version)"
fi

say "2/4 공식 저장소 받기 (${PIN:0:7})"
if [ ! -d "$REPO/.git" ]; then
  git init -q "$REPO"
  git -C "$REPO" remote add origin https://github.com/Aratako/Irodori-TTS.git
fi
if [ "$(git -C "$REPO" rev-parse -q --verify HEAD 2>/dev/null || true)" != "$PIN" ]; then
  git -C "$REPO" fetch -q --depth 1 origin "$PIN"
  git -C "$REPO" checkout -q FETCH_HEAD
fi
echo "저장소: $REPO"

say "3/4 파이썬 환경 만들기 (처음에는 몇 분 걸립니다)"
( cd "$REPO" && "$UV" sync --extra cpu )

say "4/4 견본 만들기"
status=0
# 공식 저장소는 꾸러미로 설치되지 않는다. 저장소 폴더를 파이썬 경로에 넣어야 irodori_tts 를 찾는다.
( cd "$REPO" && IRODORI_REPO="$REPO" PYTHONPATH="$REPO${PYTHONPATH:+:$PYTHONPATH}" "$UV" run --no-sync python "$HERE/gen_irodori.py" --plan "$HERE/act_ja.json" --out "$OUT" "$@" ) || status=$?

if [ "$(uname -s)" = "Darwin" ]; then
  open "$OUT" 2>/dev/null || true
fi
exit $status
