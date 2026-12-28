#!/bin/bash
# 게임을 Cloudflare Pages 에 올린다. 처음 한 번은 브라우저가 열려 Cloudflare 로그인을 묻는다. 키나 토큰을 파일에 적지 않는다.
#
#   bash tools/pages/deploy_pages.sh                 # 만들어서 올린다 → https://<프로젝트>.pages.dev
#   bash tools/pages/deploy_pages.sh --build-only    # dist/pages 만 만든다(올리지 않는다)
#   bash tools/pages/deploy_pages.sh --preview       # 본 주소는 그대로 두고 미리보기 주소에만 올린다
#   CF_PAGES_PROJECT=다른이름 bash tools/pages/deploy_pages.sh
#
# 필요한 것: Node 22.12 이상. esbuild 와 wrangler 는 npx 가 받아 온다(Node 에 맞는 판을 스크립트가 고른다).
# 하는 일: game/ 을 dist/pages 로 복사 → 게임 js 의 주석을 지움(공개되는 파일에 작업 메모를 남기지 않는다) → 화면에 쓰지 않는 본사빌딩 입주사 목록을 뺌
#          → _headers(검색 제외, vendor 오래 캐시)와 404.html 을 넣음 → 온라인 순위 서버(cloud/)를 붙임 → 한도와 키를 검사 → 올림
# 순위 기록은 Cloudflare D1 데이터베이스(<프로젝트>-scores)에 따로 있다. 다시 올려도 기록은 그대로다. 이 스크립트는 기록을 고치거나 지우지 않는다.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"; SRC="$ROOT/game"; OUT="$ROOT/dist/pages"
PROJECT="${CF_PAGES_PROJECT:-my-game}"; DB="$PROJECT-scores"; DIST="$ROOT/dist"; BRANCH=main; BUILD_ONLY=0
for a in "$@"; do case "$a" in --build-only) BUILD_ONLY=1;; --preview) BRANCH=preview;; *) echo "모르는 옵션: $a"; exit 2;; esac; done
command -v node >/dev/null || { echo "Node 가 없습니다. https://nodejs.org 에서 22.19 이상을 설치하세요."; exit 1; }
# wrangler 는 판마다 요구하는 Node 가 다르다. 22.19 이상이면 가장 새 4.x, 22.12~22.18 이면 그 Node 를 받아 주는 마지막 판(4.172.1, 2026-12-08)을 쓴다
WV="$(node -p 'const [a,b]=process.versions.node.split(".").map(Number); a>22||(a===22&&b>=19)?"4":a===22&&b>=12?"4.172.1":""')"
[ -n "$WV" ] || { echo "Node 22.12 이상이 필요합니다. 지금: $(node -v)"; exit 1; }
[ -f "$SRC/index.html" ] || { echo "game/index.html 이 없습니다: $SRC"; exit 1; }

echo "1/3 만드는 중 → dist/pages"
rm -rf "$OUT"; mkdir -p "$OUT"; cp -R "$SRC/." "$OUT/"; find "$OUT" -name '.DS_Store' -delete
sed '/^  dodam: {"name"/d' "$SRC/bldgdata.js" > "$OUT/bldgdata.js"
( cd "$OUT" && npx --yes esbuild@0.28.2 ./*.js title/*.js --outdir=. --outbase=. --allow-overwrite --minify-whitespace --charset=utf8 --log-level=warning )
cp "$HERE/_headers" "$HERE/404.html" "$OUT/"
# 순위 서버: api/ 로 오는 요청만 서버 코드가 받는다. 나머지 파일은 예전처럼 그냥 내려간다(요청 수에 들지 않는다)
rm -rf "$DIST/functions" "$DIST/wrangler.toml"; cp -R "$ROOT/cloud/functions" "$DIST/functions"; cp "$ROOT/cloud/api.js" "$ROOT/cloud/schema.sql" "$DIST/"
sed "s#'../game/missions.js'#'./pages/missions.js'#" "$ROOT/cloud/rules.js" > "$DIST/rules.js"
echo '{"version":1,"include":["/api/*"],"exclude":[]}' > "$OUT/_routes.json"
toml() { printf 'name = "%s"\npages_build_output_dir = "./pages"\ncompatibility_date = "2026-12-01"\n\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "%s"\ndatabase_id = "%s"\n' "$PROJECT" "$DB" "$1" > "$DIST/wrangler.toml"; }

echo "2/3 검사"
node - "$OUT" <<'JS'
const fs = require('fs'), path = require('path'), R = process.argv[2]; let n = 0, sum = 0; const bad = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { walk(p); continue; } const s = fs.statSync(p).size; n++; sum += s; if (s > 25 * 1048576) bad.push('25 MiB 를 넘음: ' + path.relative(R, p));
  if (/\.(js|json|html|md|txt)$/.test(p) && !p.includes('vendor')) { const t = fs.readFileSync(p, 'utf8'); if (/\bsk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY/.test(t)) bad.push('키처럼 보이는 글자: ' + path.relative(R, p)); }
  if (/(^|\/)\.env|\.pem$/.test(p)) bad.push('올리면 안 되는 파일: ' + path.relative(R, p)); } })(R);
if (n > 20000) bad.push('파일이 20,000개를 넘음'); console.log(`  파일 ${n}개 · ${(sum / 1048576).toFixed(1)} MB`); if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
JS
[ "$BUILD_ONLY" = 1 ] && { toml 00000000-0000-0000-0000-000000000000; echo "만들기만 했습니다: $OUT"; exit 0; }

echo "3/3 올리는 중 ($PROJECT, $BRANCH)"
W="npx --yes wrangler@$WV"; cd "$ROOT/dist"
who="$($W whoami 2>&1 || true)"; case "$who" in *"logged in"*) ;; *) $W login;; esac
list="$($W pages project list --json 2>/dev/null || true)"; case "$list" in *"\"$PROJECT\""*) ;; *) $W pages project create "$PROJECT" --production-branch=main;; esac
if [ "$BRANCH" = main ]; then
  # 데이터베이스: 있으면 그대로 쓰고, 없을 때만 만든다
  dbid() { $W d1 list --json | node -e 'let t="";process.stdin.on("data",d=>t+=d).on("end",()=>{let a=[];try{a=JSON.parse(t.slice(t.indexOf("[")))}catch{}const x=a.find(d=>d.name===process.argv[1]);process.stdout.write(x?String(x.uuid||x.database_id||""):"")})' "$DB"; }
  T="$(mktemp -d)"; cd "$T"; ID="$(dbid)" || { echo "데이터베이스 목록을 읽지 못했습니다. 위의 글을 그대로 붙여 주세요."; exit 1; }
  [ -n "$ID" ] || { echo "순위 데이터베이스를 만듭니다: $DB"; $W d1 create "$DB" --location=apac --no-update-config; ID="$(dbid)" || true; }
  [ -n "$ID" ] || { echo "순위 데이터베이스를 찾지 못했습니다. 위의 글을 그대로 붙여 주세요."; exit 1; }
  toml "$ID"; cd "$DIST"; rmdir "$T" 2>/dev/null || true; 
  # 표와 잠금(트리거)이 다 있으면 건너뛴다. SQL 파일을 넣는 동안에는 데이터베이스가 잠깐 멈추기 때문이다
  has="$($W d1 execute "$DB" --remote --yes --json --command="SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('runs','runs_at','scores','scores_rank','hidden','scores_no_update','scores_no_delete','scores_no_replace')" 2>/dev/null || true)"
  case "$has" in *'"n": 8'*|*'"n":8'*) echo "순위 데이터베이스: 준비되어 있습니다.";; *) $W d1 execute "$DB" --remote --yes --file=schema.sql;; esac
  $W pages deploy --branch=main --commit-dirty=true
else
  # 미리보기에는 순위 서버를 붙이지 않는다(시험하다가 진짜 순위에 기록이 남지 않게). 게임은 이 컴퓨터의 순위표를 쓴다
  rm -rf "$DIST/functions" "$OUT/_routes.json"; $W pages deploy "$OUT" --project-name="$PROJECT" --branch="$BRANCH" --commit-dirty=true
fi
echo; if [ "$BRANCH" = main ]; then echo "끝났습니다. 사람들에게 줄 주소: https://$PROJECT.pages.dev"; echo "(위의 영문·숫자로 시작하는 주소는 이번에 올린 판만 가리킵니다. 처음 만든 프로젝트는 몇 분 동안 보안 연결 오류가 날 수 있습니다. 기다렸다가 새로 고치세요.)"
else echo "끝났습니다. 위에 나온 미리보기 주소로 여세요. 본 주소는 그대로입니다."; fi
