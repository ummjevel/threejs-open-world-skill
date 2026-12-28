#!/bin/bash
# 온라인 순위의 기록을 본다. 기록은 Cloudflare D1(<프로젝트>-scores)에 있다. 고치거나 지우는 명령은 없다(데이터베이스가 거절한다).
#
#   bash tools/pages/scores.sh                    # 코스마다 위 10줄
#   bash tools/pages/scores.sh --export           # 전체 기록을 scores-날짜.csv 로 내려받는다(지금 폴더에)
#   bash tools/pages/scores.sh --hide 12 "까닭"    # 12번 기록을 화면에서 가린다(기록은 그대로 남는다)
#   bash tools/pages/scores.sh --unhide 12        # 다시 보인다
set -euo pipefail
PROJECT="${CF_PAGES_PROJECT:-my-game}"; DB="$PROJECT-scores"
WV="$(node -p 'const [a,b]=process.versions.node.split(".").map(Number); a>22||(a===22&&b>=19)?"4":a===22&&b>=12?"4.172.1":""')"
[ -n "$WV" ] || { echo "Node 22.12 이상이 필요합니다. 지금: $(node -v)"; exit 1; }
HERE="$PWD"; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT; cd "$T"
q() { npx --yes "wrangler@$WV" d1 execute "$DB" --remote --yes --json --command "$1" > "$T/out.json" || { cat "$T/out.json"; exit 1; }; }
num() { case "$1" in ''|*[!0-9]*) echo "기록 번호를 숫자로 적어 주세요."; exit 2;; esac; }
case "${1:-}" in
  --hide) num "${2:-}"; why="$(printf '%s' "${3:-}" | sed "s/'/''/g")"; q "INSERT OR IGNORE INTO hidden (seq, why, at) SELECT seq, '$why', unixepoch() * 1000 FROM scores WHERE seq = $2"; echo "$2번 기록을 화면에서 가렸습니다. 기록은 그대로 남아 있습니다.";;
  --unhide) num "${2:-}"; q "DELETE FROM hidden WHERE seq = $2"; echo "$2번 기록이 다시 보입니다.";;
  --export) q "SELECT s.seq, s.course, s.name, s.pts, s.text, s.detail, s.at, h.seq IS NOT NULL AS hidden FROM scores s LEFT JOIN hidden h ON h.seq = s.seq ORDER BY s.seq"; F="$HERE/scores-$(date +%Y%m%d-%H%M).csv"
    node -e 'const fs=require("fs"),t=fs.readFileSync(process.argv[1],"utf8"),r=JSON.parse(t.slice(t.indexOf("[")))[0].results,K=["seq","course","name","pts","text","at","hidden","detail"],c=v=>{v=String(v);if(/^[=+\-@\t]/.test(v))v="\x27"+v;return /[",\n]/.test(v)?"\""+v.replace(/"/g,"\"\"")+"\"":v};fs.writeFileSync(process.argv[2],"\ufeff"+[K.join(",")].concat(r.map(o=>K.map(k=>c(k==="at"?new Date(o.at+9*3600e3).toISOString().slice(0,19).replace("T"," "):o[k])).join(","))).join("\n")+"\n");console.log(r.length+"개를 적었습니다: "+process.argv[2])' "$T/out.json" "$F";;
  "") q "SELECT seq, course, name, pts, text, at FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY course ORDER BY pts DESC, seq) AS n FROM scores WHERE seq NOT IN (SELECT seq FROM hidden)) WHERE n <= 10 ORDER BY course, n"
    node -e 'const t=require("fs").readFileSync(process.argv[1],"utf8"),r=JSON.parse(t.slice(t.indexOf("[")))[0].results,N={rush:"출근 러시",short:"오전 근무",day:"본사빌딩의 하루"};let c="",i=0;if(!r.length)console.log("아직 기록이 없습니다.");for(const o of r){if(o.course!==c){c=o.course;i=0;console.log("\n["+(N[c]||c)+"]")}console.log(`  ${++i}. ${o.name}  ${o.text}  ${o.pts}점  (기록 번호 ${o.seq}, ${new Date(o.at+9*3600e3).toISOString().slice(5,16).replace("T"," ")})`)}' "$T/out.json";;
  *) echo "모르는 옵션: $1"; exit 2;;
esac
