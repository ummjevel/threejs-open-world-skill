#!/bin/bash
# run-test.sh — 헤드리스 시험을 차례를 지켜 돌린다. 여러 담당이 함께 써도 동시에 SLOTS 개까지만 돈다.
# 쓰는 법: GAME_DIR=<게임> TEST_HOME=<시험 폴더> run-test.sh <시나리오|real> [제한초=300]
#   시나리오: 파일 경로, 또는 harness/scenarios 의 이름(regression, monkey, arrow-keys, camera-check, placement-check, seat-check)
#   real    : 시작 화면부터 눌러 보는 실제 흐름 시험(realflow.mjs)
# 예: TEST_OPTS='{"worlds":["town"],"q":0}' VW=800 VH=500 run-test.sh regression 300
# 왜 차례를 지키나: 소프트웨어 렌더러는 CPU 를 많이 쓴다. CPU 2개에서 10개를 한꺼번에 돌리면 전부 시간 초과가 난다.
# 메모리도 본다: 헤드리스 크롬 하나가 0.6~1.9GB 를 쓴다. 8GB 에서 3개를 돌리자 크롬이 메모리 부족으로 죽었다(Target crashed).
#   SLOTS 동시에 도는 수(기본 CPU 수) · MINFREE_MB 남은 메모리가 이보다 적으면 기다린다(기본 2300, /proc/meminfo 에 MemAvailable 이 있는 리눅스에서만 본다. 0 이면 보지 않는다)
# flock 이 없으면(맥, Windows Git Bash) 차례와 메모리를 보지 않고 바로 돌린다. timeout 이 없으면(맥) 제한 시간 없이 돌린다. 둘 다 그렇다고 한 줄 찍는다
HERE="$(cd "$(dirname "$0")" && pwd)"; H="$HERE/harness"
[ $# -ge 1 ] || { sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
CPU=$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 2); SLOTS="${SLOTS:-$CPU}"; MINFREE_MB="${MINFREE_MB:-2300}"; LOCK="${LOCK_PREFIX:-/tmp/chrome}"; LIMIT="${2:-300}"
if [ "$1" = real ]; then set -- "$H/realflow.mjs"; else set -- "$H/play.mjs" "$1"; fi
run() { if command -v timeout >/dev/null; then timeout "$LIMIT" node "$@"; else echo "(timeout 이 없어 제한 시간 없이 돌린다)"; node "$@"; fi 2>&1 | grep --line-buffered -v ' 404 \|Failed to load resource: net::ERR_FAILED'; local c=${PIPESTATUS[0]}; [ "$c" = 124 ] && echo "제한 시간 ${LIMIT}초를 넘겨 멈췄다"; return "$c"; }
mem_ok() { [ "$MINFREE_MB" -gt 0 ] 2>/dev/null && [ -r /proc/meminfo ] || return 0; local m; m="$(awk '/MemAvailable/ {print int($2 / 1024)}' /proc/meminfo)"; [ -z "$m" ] || [ "$m" -ge "$MINFREE_MB" ]; }   # Git Bash 의 /proc/meminfo 에는 MemAvailable 이 없다. 값을 못 읽으면 막지 않는다
if ! command -v flock >/dev/null; then echo "(flock 이 없어 차례 없이 돌린다)"; run "$@"; exit $?; fi
for i in $(seq 1 900); do
  for k in $(seq 0 $((SLOTS - 1))); do
    exec {fd}>"$LOCK.$k.lock"; if flock -n "$fd" && mem_ok; then run "$@"; exit $?; fi; exec {fd}>&-
  done
  [ "$i" = 1 ] && echo "빈자리를 기다린다(동시에 ${SLOTS}개까지, 남은 메모리 ${MINFREE_MB}MB 이상)"; sleep 2
done
echo "30분 동안 빈자리가 나지 않았다"; exit 9
