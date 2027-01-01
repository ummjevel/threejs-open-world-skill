#!/bin/bash
# chrome-lock.sh — 헤드리스 크롬을 쓰는 명령이 한 번에 하나만 돌게 한다. 평가 실행들과 측정기가 함께 쓴다.
# 쓰는 법: chrome-lock.sh <명령…>      예: chrome-lock.sh node shot.mjs
#   EVAL_LOCK 잠금 폴더(기본: 이 파일 옆의 chrome.lock) · EVAL_HOLD 한 번에 잡고 있을 수 있는 초(기본 420). 넘기면 명령을 멈춘다
# flock 이 없는 곳(Windows Git Bash, 맥)에서도 돌도록 mkdir 로 잠근다. 잡은 쪽이 죽어 남은 잠금은 EVAL_HOLD + 60초 뒤에 푼다.
[ $# -ge 1 ] || { sed -n '2,4p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
LOCK="${EVAL_LOCK:-$(cd "$(dirname "$0")" && pwd)/chrome.lock}"; HOLD="${EVAL_HOLD:-420}"; STALE=$((HOLD + 60)); t0=$SECONDS
until mkdir "$LOCK" 2>/dev/null; do
  made="$(stat -c %Y "$LOCK" 2>/dev/null || date +%s)"
  if [ $(( $(date +%s) - made )) -gt "$STALE" ]; then rmdir "$LOCK" 2>/dev/null; continue; fi
  sleep 3
done
trap 'rmdir "$LOCK" 2>/dev/null' EXIT
# 같은 폴더에 chrome-exit.cjs 가 있으면 node 에 먼저 읽힌다(크롬의 종료 통지가 늦게 오는 Windows 에서 닫기가 멈추는 것을 막는다)
GUARD="$(cd "$(dirname "$0")" && { pwd -W 2>/dev/null || pwd; })/chrome-exit.cjs"; [ -f "$GUARD" ] && export NODE_OPTIONS="--require=$GUARD ${NODE_OPTIONS:-}"
[ $((SECONDS - t0)) -gt 2 ] && echo "(차례를 $((SECONDS - t0))초 기다렸다)"
if command -v timeout > /dev/null; then timeout -k 5 "$HOLD" "$@"; else "$@"; fi; c=$?
[ "$c" = 124 ] && echo "잡고 있을 수 있는 시간 ${HOLD}초를 넘겨 멈췄다"
exit "$c"
