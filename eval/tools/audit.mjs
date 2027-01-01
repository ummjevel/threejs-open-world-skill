// audit.mjs — 실행의 기록(JSONL)에서 스킬을 불러오거나 스킬 파일을 읽은 흔적을 찾는다. 본문은 찍지 않는다.
//   쓰는 법: node audit.mjs <기록.jsonl> [실행 폴더의 이름]
//   찍는 것: 모델 · Skill 도구 호출 · 도구 입력에 나온 스킬 경로 · 스킬 이름이 나온 줄의 수(목록에 떠 있기만 해도 센다) · 실행 폴더 밖의 경로
import fs from 'node:fs';
const [file, run = ''] = process.argv.slice(2); if (!file) { console.log('쓰는 법: node audit.mjs <기록.jsonl> [실행 폴더의 이름]'); process.exit(2); }
const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean), models = {}, tools = {}, skills = [], reads = {}, outside = {}; let listed = 0, bad = 0;
for (const l of lines) {
  if (/threejs-open-world/.test(l)) listed++;
  let o; try { o = JSON.parse(l); } catch { bad++; continue; }
  const m = o.message; if (!m) continue; if (m.model) models[m.model] = (models[m.model] || 0) + 1;
  for (const c of Array.isArray(m.content) ? m.content : []) {
    if (c.type !== 'tool_use') continue; tools[c.name] = (tools[c.name] || 0) + 1; if (c.name === 'Skill') skills.push(JSON.stringify(c.input).slice(0, 120));
    const s = JSON.stringify(c.input).replaceAll('\\\\', '/');
    for (const p of s.match(/[^\s"'`]*(?:SKILL\.md|_cond\/|threejs-open-world|\/skills\/|-discarded)[^\s"'`]*/g) || []) reads[p] = (reads[p] || 0) + 1;
    for (const p of s.match(/(?:[A-Za-z]:|\/[a-z])\/Users\/[^\s"'`;|)]*/g) || []) if (!run || !p.includes('/' + run)) outside[p] = (outside[p] || 0) + 1;
  }
}
console.log(JSON.stringify({ lines: lines.length, bad, models, tools, skillCalls: skills, skillPaths: reads, linesNamingSkill: listed, outsidePaths: outside }, null, 1));
