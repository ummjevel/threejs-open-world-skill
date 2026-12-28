#!/usr/bin/env node
// build_lines.mjs — 게임의 대사를 모아 lines.json 의 lines 를 다시 만든다(목소리 표와 엔진 설정은 그대로 둔다).
// 쓰는 법: node tools/voice/build_lines.mjs [게임 폴더 또는 lines_*.js 파일 …]   (안 주면 저장소의 game/)
//   · 한 줄 말: npclife.js 의 SAY 표 → 묶음 life, 목소리 넷 다
//   · 모듈별 대사: lines_<이름>.js(순수 자료, export default { id, lines: [{ k, t, who, tone }] }) → 묶음 = id. who 가 'any' 면 넷 다, 아니면 그 목소리 하나
//   · 같은 글자가 두 번 나오면 한 줄로 합친다(게임은 글자로 음성을 찾는다)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const args = process.argv.slice(2).filter(a => !a.startsWith('--')), srcs = args.length ? args : [path.join(ROOT, 'game')];
const cfgPath = path.join(HERE, 'lines.json'), CFG = JSON.parse(fs.readFileSync(cfgPath, 'utf8')), ALL = CFG.defaultVoices;
const out = [], byText = new Map(); let merged = 0;
const add = (id, text, voices, style, pack) => { text = String(text).trim(); const o = byText.get(text); if (o) { o.voices = [...new Set([...o.voices, ...voices])]; merged++; return; } const L = { id, text, style: style || '', voices, pack }; byText.set(text, L); out.push(L); };
const files = [];
for (const s of srcs) { if (fs.statSync(s).isDirectory()) { const np = path.join(s, 'npclife.js'); if (fs.existsSync(np)) files.push(np); for (const f of fs.readdirSync(s).sort()) if (/^lines_.*\.js$/.test(f)) files.push(path.join(s, f)); } else files.push(s); }
const STYLE = { bump: '갑자기 부딪혀서 놀란 듯 짧게.', queue: '줄을 서서 혼잣말하듯.', rain: '혼잣말하듯 작게.', late: '급해서 중얼거리듯 빠르게.', watch: '옆 사람에게 작게 말하듯.', avoid: '작게 중얼거리듯.', phone: '전화 통화하듯 편하게.', leave: '퇴근길에 혼잣말하듯 편하게.' };
for (const f of files) {
  if (path.basename(f) === 'npclife.js') { const m = fs.readFileSync(f, 'utf8').match(/const SAY = (\{[\s\S]*?\n\});/); if (!m) { console.log('SAY 표를 찾지 못함:', f); continue; } const SAY = (0, eval)('(' + m[1] + ')'); let n = 0; for (const [g, arr] of Object.entries(SAY)) arr.forEach((t, i) => { add(`${g}_${String(i + 1).padStart(2, '0')}`, t, [...ALL], STYLE[g], 'life'); n++; }); console.log(`life: ${n}문장 (${path.relative(ROOT, f)})`); continue; }
  const M = (await import(pathToFileURL(f).href)).default; let n = 0, rec = 0;
  for (const L of M.lines) { const v = L.who === 'any' || !L.who ? [...ALL] : [].concat(L.who); for (const k of v) if (!ALL.includes(k)) throw new Error(`${f}: 모르는 목소리 키 ${k} (${L.k})`); add(`${M.id}_${L.k}`, L.t, v, L.tone, M.id); n++; rec += v.length; }
  console.log(`${M.id}: ${n}문장 · 녹음 ${rec}개 (${path.relative(ROOT, f)})`);
}
const ids = new Set(); for (const L of out) { if (ids.has(L.id)) throw new Error('id 가 겹친다: ' + L.id); ids.add(L.id); if (L.voices.length === ALL.length && ALL.every(k => L.voices.includes(k))) delete L.voices; }
CFG.lines = out; fs.writeFileSync(cfgPath, JSON.stringify(CFG, null, 1));
const per = {}; for (const L of out) for (const k of (L.voices || ALL)) per[k] = (per[k] || 0) + 1;
console.log(`lines.json: ${out.length}문장 · 녹음 ${Object.values(per).reduce((a, b) => a + b, 0)}개 (${Object.entries(per).map(([k, n]) => k + ' ' + n).join(' · ')})${merged ? ' · 합친 중복 ' + merged : ''}`);
