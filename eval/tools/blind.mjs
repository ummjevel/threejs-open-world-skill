// blind.mjs — 두 측정 결과의 화면을 무작위로 A 와 B 에 나눠 담아, 화면 평가자에게 줄 폴더를 만든다.
//   쓰는 법: node blind.mjs <r1|r2|r3> <측정 폴더 1> <측정 폴더 2> <눈가림 폴더> <대응표.json>
//   두 쪽에 다 있는 화면만 담는다. 한쪽에만 있는 것은 이름을 찍는다. 대응표는 눈가림 폴더 밖에 둔다.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const [req, one, two, outArg, keyArg] = process.argv.slice(2), FILES = { r1: 'r1-market-alley.md', r2: 'r2-map-data.md', r3: 'r3-fix-defects.md' };
if (!FILES[req] || !keyArg) { console.log('쓰는 법: node blind.mjs <r1|r2|r3> <측정 폴더 1> <측정 폴더 2> <눈가림 폴더> <대응표.json>'); process.exit(2); }
const OUT = path.resolve(outArg), KEY = path.resolve(keyArg);
if (KEY.startsWith(OUT + path.sep)) { console.log('대응표를 눈가림 폴더 안에 두면 안 된다'); process.exit(1); }
if (fs.existsSync(OUT)) { console.log('이미 있는 폴더다: ' + OUT); process.exit(1); }
const shots = d => fs.readdirSync(d).filter(f => f.endsWith('.webp')), a = shots(one), b = shots(two), both = a.filter(f => b.includes(f)), only = [...a, ...b].filter(f => !both.includes(f));
if (!both.length) { console.log('두 쪽에 다 있는 화면이 없다'); process.exit(1); }
const [A, B] = crypto.randomInt(2) ? [one, two] : [two, one];
for (const [name, dir] of [['A', A], ['B', B]]) { fs.mkdirSync(path.join(OUT, name), { recursive: true }); for (const f of both) fs.copyFileSync(path.join(dir, f), path.join(OUT, name, f)); }
const md = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../requests', FILES[req]), 'utf8').replaceAll('\r\n', '\n');
fs.writeFileSync(path.join(OUT, 'REQUEST.md'), md.match(/```text\n([\s\S]*?)\n```/)[1] + '\n');
fs.writeFileSync(KEY, JSON.stringify({ request: req, A: path.basename(path.resolve(A)), B: path.basename(path.resolve(B)) }, null, 1) + '\n');
console.log(`화면 ${both.length}장씩 · ${OUT}${only.length ? ' · 한쪽에만 있어 뺀 것: ' + [...new Set(only)].join(', ') : ''}`);
