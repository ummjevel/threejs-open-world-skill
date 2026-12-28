#!/bin/bash
# setup.sh — 새 게임의 작업 폴더를 만든다: 최소 틀(assets/starter)을 풀고, 시험 도구를 설치한다.
# 쓰는 법: setup.sh <작업 폴더> [three 버전]      버전을 안 주면 npm 에서 최신 버전을 확인해 쓴다
# 만드는 것:
#   <작업 폴더>/game        지금 게임(통합본)
#   <작업 폴더>/base/game   기준본. 병렬 작업을 시작할 때 game 을 복사해 두고 읽기만 한다
#   <작업 폴더>/work        담당별 작업 폴더가 들어갈 곳(work/<담당>/game, work/<담당>/patch.py)
#   <작업 폴더>/test        시험 폴더(node_modules)
#   <작업 폴더>/tools       이 스크립트들의 사본. 프로젝트에 맞게 고쳐도 스킬 원본은 그대로다
#   <작업 폴더>/env.sh      환경변수 모음. 새 셸에서 source 로 읽는다
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"; [ -n "$1" ] || { sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
mkdir -p "$1"; ROOT="$(cd "$1" && pwd)"; V="${2:-$(npm view three version 2>/dev/null)}"; [ -n "$V" ] || { echo "three 의 최신 버전을 확인하지 못했다. 두 번째 인자로 준다. 예: setup.sh $1 0.188.0"; exit 3; }
if [ -e "$ROOT/game/index.html" ]; then echo "game 폴더가 이미 있어 틀은 풀지 않는다"; else mkdir -p "$ROOT/game"; cp -R "$HERE/../assets/starter/." "$ROOT/game/"; sed -i.bak "s#npm/three@[0-9.]*/#npm/three@$V/#g" "$ROOT/game/index.html" && rm -f "$ROOT/game/index.html.bak"; echo "틀을 풀었다(three $V)"; fi
mkdir -p "$ROOT/base" "$ROOT/work" "$ROOT/test"; [ -e "$ROOT/base/game" ] || cp -R "$ROOT/game" "$ROOT/base/game"
if [ -e "$ROOT/tools" ]; then echo "tools 폴더가 이미 있어 그대로 둔다"; else mkdir -p "$ROOT/tools"; cp -R "$HERE/." "$ROOT/tools/"; chmod +x "$ROOT/tools/"*.sh "$ROOT/tools/"*.py; fi   # 압축을 풀면 실행 권한이 사라질 수 있어 사본에 다시 준다
cd "$ROOT/test"; [ -f package.json ] || echo '{ "private": true, "type": "module" }' > package.json
# --legacy-peer-deps: n8ao 가 바라는 짝 패키지의 three 버전 범위가 최신 three 와 어긋나 설치가 막히는 것을 피한다(시험에는 쓰지 않는 패키지다)
npm i --no-audit --no-fund --legacy-peer-deps "three@$V" playwright-core n8ao >/dev/null; echo "시험 도구: three $(node -p "require('./node_modules/three/package.json').version") · playwright-core $(node -p "require('./node_modules/playwright-core/package.json').version") · n8ao $(node -p "require('./node_modules/n8ao/package.json').version")"
cat > "$ROOT/env.sh" <<EOF
export GAME_ROOT="$ROOT" GAME_DIR="$ROOT/game" TEST_HOME="$ROOT/test" SHOT_DIR="$ROOT/test/shots"
export PATH="$ROOT/tools:\$PATH"
EOF
echo "다음: source $ROOT/env.sh && check-syntax.sh \$GAME_DIR && run-test.sh regression && run-test.sh real"
