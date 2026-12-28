#!/bin/bash
# check-syntax.sh — ES 모듈 문법 검사. 쓰는 법: check-syntax.sh <게임 폴더>
# 왜 그냥 node --check 를 쓰지 않나: .js 를 CommonJS 로 보고 넘어가 ESM 오류(겹친 선언, await 자리 등)를 놓친 적이 있다. 그래서 .mjs 로 복사해 검사한다.
# 놓치는 것: import 한 이름이 실제로 있는지는 문법 검사로 알 수 없다. 아래에서 상대 경로 import 만 따로 확인한다.
D="${1:-.}"; [ -d "$D" ] || { echo "폴더가 없다: $D"; exit 2; }
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT; bad=0; n=0; ref=0
while IFS= read -r f; do
  n=$((n + 1)); cp "$f" "$T/c.mjs"; e="$(node --check "$T/c.mjs" 2>&1)" || { bad=$((bad + 1)); echo "${f#"$D"/}: $(echo "$e" | grep -m1 'Error' || echo "$e" | head -1) (줄 $(echo "$e" | grep -m1 -o 'c.mjs:[0-9]*' | cut -d: -f2))"; }
done < <(find "$D" -name '*.js' -not -path '*/node_modules/*' -not -path '*/draco/*' | sort)
node - "$D" <<'JS' || ref=1
// 상대 경로 import 의 파일과 이름이 있는지 본다. "A.drawSign is not a function"(내보내지 않은 함수) 같은 실수를 실행 전에 잡는다.
const fs = require('fs'), path = require('path'), D = process.argv[2]; let bad = 0; const src = {}, strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const read = f => src[f] ??= fs.existsSync(f) ? strip(fs.readFileSync(f, 'utf8')) : null;
function names(f, seen = new Set()) { const s = read(f), N = new Set(); if (s == null || seen.has(f)) return N; seen.add(f);
  for (const m of s.matchAll(/export\s+(?:async\s+)?(?:function\*?|class)\s+([\w$]+)/g)) N.add(m[1]);
  for (const m of s.matchAll(/export\s+(?:const|let|var)\s+([^;]*)/g)) { const t = m[1]; const a = t.match(/^\s*[{[]([^}\]]*)[}\]]/); if (a) a[1].split(',').forEach(x => N.add(x.split(':').pop().split('=')[0].trim())); else { let d = 0, cur = ''; const parts = []; for (const c of t) { if ('([{'.includes(c)) d++; if (')]}'.includes(c)) d--; if (c === ',' && d === 0) { parts.push(cur); cur = ''; } else cur += c; } parts.push(cur); for (const x of parts) { const k = x.match(/^\s*([\w$]+)\s*(=|$)/); if (k) N.add(k[1]); } } }
  for (const m of s.matchAll(/export\s*\{([^}]*)\}\s*(?:from\s*['"]([^'"]+)['"])?/g)) m[1].split(',').forEach(x => { const k = x.trim().split(/\s+as\s+/).pop(); if (k) N.add(k); });
  for (const m of s.matchAll(/export\s*\*\s*from\s*['"](\.[^'"]+)['"]/g)) names(path.resolve(path.dirname(f), m[1]), seen).forEach(x => N.add(x));
  if (/export\s+default/.test(s)) N.add('default'); return N; }
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.name === 'node_modules' || e.name === 'draco' ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []);
for (const f of walk(D)) { const s = read(f), rel = path.relative(D, f);
  for (const m of s.matchAll(/(?:^|;)\s*(?:import|export)\s+(?:([^'";]*?)\s+from\s+)?['"](\.[^'"]+)['"]/gm)) { const g = path.resolve(path.dirname(f), m[2]); if (!fs.existsSync(g)) { console.log(`${rel}: import 할 파일이 없다 → ${m[2]}`); bad++; continue; }
    const list = m[1] && m[1].match(/\{([^}]*)\}/); if (!list || /^[;\s]*export/.test(m[0])) continue; const have = names(g); for (const x of list[1].split(',')) { const k = x.trim().split(/\s+as\s+/)[0]; if (k && !have.has(k)) { console.log(`${rel}: ${m[2]} 에 없는 이름 → ${k}`); bad++; } } }
  for (const m of s.matchAll(/import\s*\*\s*as\s+([\w$]+)\s+from\s+['"](\.[^'"]+)['"]/g)) { const g = path.resolve(path.dirname(f), m[2]); if (!fs.existsSync(g)) continue; const have = names(g), used = new Set([...s.matchAll(new RegExp('(?<![\\w$.])' + m[1].replace(/\$/g, '\\$') + '\\.([\\w$]+)\\s*\\(', 'g'))].map(x => x[1])); for (const k of used) if (!have.has(k)) console.log(`${rel}: (확인) ${m[1]}.${k}() 는 ${m[2]} 에 없다. 있는지 보고 부르는 코드면 넘어간다`); } }
process.exit(bad ? 1 : 0);
JS
echo "문법 검사 끝: 파일 ${n}개, 문법 오류 ${bad}개, import 문제 $([ $ref = 0 ] && echo 없음 || echo 있음)"; [ "$bad" = 0 ] && [ "$ref" = 0 ]
