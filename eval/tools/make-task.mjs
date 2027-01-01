// make-task.mjs — 실행 폴더를 만들고, 그 실행에 줄 지시문 TASK.md 를 쓴다.
//   요청 파일(eval/requests/*.md)에는 판정 방법과 심어 둔 결함이 함께 적혀 있다. 그래서 ```text 칸만 뽑아서 준다. 요청 파일의 경로는 실행에 알려 주지 않는다.
//   쓰는 법: node make-task.mjs <r1|r2|r3> <실행 폴더> <chrome-lock.sh 경로> [스킬 폴더]      스킬 폴더를 주면 스킬 사용 조건이다
//   두 조건의 TASK.md 는 스킬 문단과 실행 폴더 경로만 달라야 한다. 만든 뒤 diff 로 본다.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const E = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), [req, runArg, lockArg, skillArg] = process.argv.slice(2);
const FILES = { r1: 'r1-market-alley.md', r2: 'r2-map-data.md', r3: 'r3-fix-defects.md' };
if (!FILES[req] || !runArg || !lockArg) { console.log('쓰는 법: node make-task.mjs <r1|r2|r3> <실행 폴더> <chrome-lock.sh 경로> [스킬 폴더]'); process.exit(2); }
const slash = p => path.resolve(p).replaceAll('\\', '/'), RUN = slash(runArg), LOCK = slash(lockArg), SHOT = path.posix.join(path.posix.dirname(LOCK), 'shot.mjs');
if (fs.existsSync(RUN)) { console.log('이미 있는 폴더다. 실행마다 새 폴더를 쓴다: ' + RUN); process.exit(1); }
if (!fs.existsSync(LOCK)) { console.log('잠금 스크립트가 없다: ' + LOCK); process.exit(1); }
if (!fs.existsSync(SHOT)) { console.log('촬영 도구가 잠금 스크립트 옆에 없다: ' + SHOT); process.exit(1); }
if (skillArg && !fs.existsSync(path.join(skillArg, 'SKILL.md'))) { console.log('SKILL.md 가 없다: ' + skillArg); process.exit(1); }

const read = f => fs.readFileSync(path.join(E, 'requests', f), 'utf8').replaceAll('\r\n', '\n');
const block = f => { const m = read(f).match(/```text\n([\s\S]*?)\n```/); if (!m) throw new Error('text 칸이 없다: ' + f); return m[1]; };
const skillLine = () => { const m = read('common.md').match(/^- 스킬 사용: `(.+)`$/m); if (!m) throw new Error('common.md 에 스킬 문단이 없다'); return m[1].replaceAll('{SKILL}', slash(skillArg)) + '\n\n'; };
const fill = s => s.replaceAll('{RUN}', RUN).replaceAll('{LOCK}', LOCK).replaceAll('{SHOT}', SHOT);
const text = (skillArg ? skillLine() : '') + block(FILES[req]) + '\n\n' + fill(block('common.md')) + '\n';
const left = text.match(/\{[A-Z]+\}/g); if (left) throw new Error('바꾸지 못한 자리: ' + left.join(' '));

fs.mkdirSync(path.join(RUN, 'game'), { recursive: true });
if (req === 'r2') { fs.mkdirSync(path.join(RUN, 'input')); fs.copyFileSync(path.join(E, 'fixtures/r2-map/map.json'), path.join(RUN, 'input/map.json')); }
if (req === 'r3') for (const f of ['index.html', 'main.js']) fs.copyFileSync(path.join(E, 'fixtures/r3-game', f), path.join(RUN, 'game', f));
fs.writeFileSync(path.join(RUN, 'TASK.md'), text);
console.log(`${RUN}/TASK.md · ${text.length}자`);
