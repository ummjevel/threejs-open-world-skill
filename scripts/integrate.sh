#!/bin/bash
# integrate.sh — 담당 한 명의 결과를 통합본에 넣는다.
# 쓰는 법:
#   integrate.sh <담당>                  기준본과 달라진 파일, patch.py 유무만 보여 준다(아무것도 고치지 않는다)
#   integrate.sh <담당> <파일…>          백업 → 소유 파일 복사 → patch.py → mods.js 줄 합치기 → 재적용 스크립트 → 문법 검사
#   integrate.sh --rollback <담당>       그 담당을 넣기 직전으로 되돌린다
# 환경변수: GAME_ROOT(작업 뿌리) · GAME_DIR(통합본) · WORK_DIR(담당 폴더들) · BASE_DIR(기준본) · BAK_DIR(백업) · REAPPLY_DIR(재적용 스크립트 *.py)
# 재적용 스크립트: 통합하면서 손으로 고친 것은 담당이 소유 파일을 다시 내면 덮인다. 그래서 고친 내용을 되풀이해도 안전한 스크립트로 적어 두고 매번 다시 돌린다.
ROOT="${GAME_ROOT:-$PWD}"; DST="${GAME_DIR:-$ROOT/game}"; WORK="${WORK_DIR:-$ROOT/work}"; BASE="${BASE_DIR:-$ROOT/base/game}"; BAK="${BAK_DIR:-$ROOT/bak}"; RE="${REAPPLY_DIR:-$ROOT/reapply}"
HERE="$(cd "$(dirname "$0")" && pwd)"; [ $# -ge 1 ] || { sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
if [ "$1" = --rollback ]; then B="$BAK/pre_$2"; [ -n "$2" ] && [ -f "$B/index.html" ] || { echo "백업이 없다: $B"; exit 2; }; rm -rf "${DST:?}.undo" && mv "$DST" "$DST.undo" && cp -a "$B" "$DST" && echo "되돌렸다. 되돌리기 전 상태: $DST.undo"; exit; fi
N="$1"; shift; SRC="$WORK/$N/game"; PATCH="$WORK/$N/patch.py"; [ -d "$SRC" ] || { echo "담당 폴더가 없다: $SRC"; exit 2; }
if [ $# -eq 0 ]; then echo "== $N: 기준본과 다른 파일"; diff -rq "$BASE" "$SRC" 2>/dev/null | grep -v 'node_modules\|/shots' | sed "s|$BASE|기준본|g; s|$SRC|담당|g"; [ -f "$PATCH" ] && echo "patch.py 있음" || echo "patch.py 없음"; exit 0; fi
for f in "$@"; do [ -e "$SRC/$f" ] || { echo "담당 폴더에 없는 파일: $f (아무것도 고치지 않았다)"; exit 2; }; done
mkdir -p "$BAK"; rm -rf "${BAK:?}/pre_${N:?}"; cp -a "$DST" "$BAK/pre_$N"; bad=0
for f in "$@"; do mkdir -p "$(dirname "$DST/$f")"; if [ -d "$SRC/$f" ]; then mkdir -p "$DST/$f"; cp -a "$SRC/$f/." "$DST/$f/"; else cp -a "$SRC/$f" "$DST/$f"; fi && echo "복사 $f"; done
if [ -f "$PATCH" ]; then if python3 "$PATCH" "$DST"; then echo "패치 적용됨"; else echo "!! 패치 실패: 옛 문자열이 바뀌었는지 본다"; bad=1; fi; fi
python3 - "$SRC/mods.js" "$DST/mods.js" <<'PY'
# mods.js 는 모든 담당이 한 줄씩 넣는 파일이다. 주석이 달라도 경로가 같으면 같은 줄로 본다(예전에 같은 모듈이 두 번 들어갔다).
import re, sys
def rd(p):
    try: return open(p, encoding='utf-8').read().splitlines()
    except FileNotFoundError: return []
path = lambda l: (m := re.match(r"\s*import\s+['\"](\./[^'\"]+)['\"]", l)) and m.group(1)
a, b = rd(sys.argv[1]), rd(sys.argv[2]); have = {path(l) for l in b} - {None}; add = [l for l in a if path(l) and path(l) not in have]
if add: open(sys.argv[2], 'w', encoding='utf-8').write('\n'.join(b + add) + '\n'); print('mods.js 에 추가:', *add, sep='\n  ')
PY
if [ -d "$RE" ]; then for s in "$RE"/*.py; do [ -e "$s" ] || continue; python3 "$s" "$DST" || { echo "!! 재적용 실패: $s"; bad=1; }; done; fi
bash "$HERE/check-syntax.sh" "$DST" || bad=1
[ $bad = 0 ] && echo "통합 끝. 다음: run-test.sh regression, run-test.sh monkey" || { echo "문제가 있다. 되돌리기: integrate.sh --rollback $N"; exit 1; }
