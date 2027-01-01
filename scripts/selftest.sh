#!/bin/bash
# selftest.sh — 이 스킬의 시험을 모두 차례로 돌리고 요약한다. 시험 대상은 스킬에 든 스타터(assets/starter)와 변환 스크립트다.
# 쓰는 법: selftest.sh [시나리오마다 제한초=300]
# 끝 코드: 0 = 모두 돌았고 모두 통과 · 1 이상 = 실패한 시험의 수 · 77 = 실패는 없지만 건너뛴 시험이 있다
# 도는 것(차례대로, 한 번에 하나씩):
#   파이썬    tests/test_osm2world.py · tests/test_merge_survey.py
#   문법      check-syntax.sh <스타터>
#   브라우저  run-test.sh regression · monkey · real · arrow-keys · camera-check · placement-check · seat-check · act-los · jump-dt
# 브라우저 시험에는 node, 크롬, playwright-core 가 필요하다. TEST_HOME 에 playwright-core 가 있으면 그것을 쓰고,
#   없으면 <스킬>/.selftest 에 npm 으로 설치한다(인터넷 필요). 설치하지 못했거나 크롬이 없으면 브라우저 시험을 "건너뜀"으로 센다. 통과로 세지 않는다.
# 판정을 하나도 하지 않고 끝난 시나리오는 "판정 없음"으로 따로 센다. 스타터에는 앉은 사람이 없어 seat-check 가 그렇다.
# 기록과 화면: <스킬>/.selftest/logs/<시험>.log · <스킬>/.selftest/shots
# 시험이 결함을 잡는지 볼 때: PATCH='[{"file":"game.js","re":"옛 코드","to":"결함"}]' selftest.sh → 끝 코드가 0 이 아니어야 한다(파일은 고치지 않는다)
HERE="$(cd "$(dirname "$0")" && pwd)"; SKILL="$(cd "$HERE/.." && pwd)"; LIMIT="${1:-300}"; OUT="$SKILL/.selftest"; LOGS="$OUT/logs"
BROWSER="regression monkey real arrow-keys camera-check placement-check seat-check act-los jump-dt"
mkdir -p "$LOGS" || { echo "기록 폴더를 만들지 못했다: $LOGS"; exit 2; }
[ -e "${TEST_HOME:-}/node_modules/playwright-core" ] || TEST_HOME="$OUT"
export GAME_DIR="$SKILL/assets/starter" TEST_HOME SHOT_DIR="$OUT/shots" PYTHONDONTWRITEBYTECODE=1   # 자기 게임의 env.sh 를 읽은 셸에서도 스타터를 시험한다
pass=0; fail=0; skip=0; none=0; nonames=""

# one <이름> <plain|browser> <명령…>: 시험 하나를 돌려 기록하고 한 줄로 찍는다. 실패하면 기록에서 까닭이 될 줄을 덧붙인다.
one() {
  local name="$1" kind="$2" log="$LOGS/$1.log" t0=$SECONDS c st; shift 2
  "$@" > "$log" 2>&1; c=$?
  if [ "$c" != 0 ]; then st="실패"; fail=$((fail + 1))
  elif [ "$kind" = browser ] && ! grep -qE '^(통과|실패) ' "$log"; then st="판정 없음"; none=$((none + 1)); nonames="$nonames $name"
  else st="통과"; pass=$((pass + 1)); fi
  echo "[$st] $name ($((SECONDS - t0))초, 끝 코드 $c) $(tail -n 1 "$log")"
  [ "$st" = "실패" ] && { grep -E '^(실패|PAGEERR|MISS|시나리오 예외)' "$log" | head -n 8; tail -n 4 "$log"; } | awk '!seen[$0]++' | sed 's/^/      /'
  return 0
}
skipped() { echo "[건너뜀] $1: $2"; skip=$((skip + 1)); }

# python3 이 이름만 있고 돌지 않는 곳이 있다(Windows 의 스토어 연결). 실제로 도는 것을 고른다.
PY=""; for c in python3 python "py -3"; do $c -c 'import sys; sys.exit(sys.version_info < (3, 8))' > /dev/null 2>&1 && { PY="$c"; break; }; done
NODE=""; command -v node > /dev/null && NODE="$(node -v)"
echo "== selftest: 스타터 $GAME_DIR · python ${PY:-없음} · node ${NODE:-없음} =="

for t in test_osm2world test_merge_survey; do
  if [ -n "$PY" ]; then one "$t" plain $PY "$HERE/tests/$t.py"; else skipped "$t" "Python 3.8 이상을 찾지 못했다"; fi
done
if [ -n "$NODE" ]; then one check-syntax plain bash "$HERE/check-syntax.sh" "$GAME_DIR"; else skipped check-syntax "node 가 없다"; fi

# 브라우저 시험을 돌릴 수 있는지 먼저 본다. 돌릴 수 없으면 까닭(why)을 남기고 모두 건너뛴다.
why=""; [ -n "$NODE" ] || why="node 가 없다"
if [ -z "$why" ] && [ ! -e "$TEST_HOME/node_modules/playwright-core" ]; then
  V="$(sed -n 's#.*npm/three@\([0-9.]*\)/build.*#\1#p' "$GAME_DIR/index.html" | head -n 1)"   # 스타터가 부르는 three 버전에 맞춘다
  echo "시험 도구를 설치한다: $TEST_HOME (three ${V:-최신}, playwright-core)"
  ( cd "$TEST_HOME" && { [ -f package.json ] || echo '{ "private": true, "type": "module" }' > package.json; } && npm i --no-audit --no-fund "three${V:+@$V}" playwright-core ) > "$LOGS/npm-install.log" 2>&1 || why="시험 도구를 설치하지 못했다(기록: $LOGS/npm-install.log)"
fi
if [ -z "$why" ]; then if found="$(node "$HERE/harness/preflight.mjs" 2>&1)"; then echo "$found · 시험 폴더 $TEST_HOME"; else why="$found"; fi; fi
for s in $BROWSER; do
  if [ -n "$why" ]; then skipped "$s" "$why"; else one "$s" browser bash "$HERE/run-test.sh" "$s" "$LIMIT"; fi
done

echo "== 요약: 통과 $pass · 실패 $fail · 건너뜀 $skip · 판정 없음 $none${nonames:+ ($(echo $nonames))} · 기록 $LOGS =="
[ "$skip" -gt 0 ] && echo "건너뛴 시험은 돌지 않았다. 통과로 보지 않는다(끝 코드 77)."
[ "$fail" -gt 0 ] && exit "$fail"; [ "$skip" -gt 0 ] && exit 77; exit 0
