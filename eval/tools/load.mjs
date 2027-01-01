// load.mjs — 컴퓨터 전체의 CPU 사용률과 남은 메모리를 1분마다 한 줄씩 적는다. 평가가 도는 동안 뒤에서 돌린다.
//   쓰는 법: node load.mjs <기록 파일> [분=120]        구간 요약: node load.mjs --between <기록 파일> <시작 ISO 시각> <끝 ISO 시각>
//   요약은 시작 값, 끝 값, 평균, 95% 를 넘긴 시간의 비율이다. 상한에 걸린 실행이 부하 때문인지 볼 때 쓴다.
import fs from 'node:fs'; import os from 'node:os';
const a = process.argv.slice(2);
if (a[0] === '--between') {
  const t0 = Date.parse(a[2]), t1 = Date.parse(a[3]), v = fs.readFileSync(a[1], 'utf8').trim().split('\n').map(l => l.split(' ')).filter(l => Date.parse(l[0]) >= t0 && Date.parse(l[0]) <= t1 + 60000).map(l => +l[1]);
  if (!v.length) { console.log('그 구간의 기록이 없다'); process.exit(1); }
  console.log(`시작 ${v[0]}% · 끝 ${v[v.length - 1]}% · 평균 ${Math.round(v.reduce((s, x) => s + x, 0) / v.length)}% · 95% 넘긴 시간 ${Math.round((v.filter(x => x > 95).length / v.length) * 100)}% (${v.length}번 잼)`); process.exit(0);
}
if (!a[0]) { console.log('쓰는 법: node load.mjs <기록 파일> [분=120]'); process.exit(2); }
const sum = () => os.cpus().reduce((s, c) => { const t = c.times; s.idle += t.idle; s.all += t.user + t.nice + t.sys + t.idle + t.irq; return s; }, { idle: 0, all: 0 });
let prev = sum(), left = +(a[1] || 120);
const tick = () => { const n = sum(), pct = Math.round(100 * (1 - (n.idle - prev.idle) / (n.all - prev.all || 1))); prev = n; fs.appendFileSync(a[0], `${new Date().toISOString()} ${pct} ${(os.freemem() / 2 ** 30).toFixed(1)}GB\n`); };
setTimeout(() => { tick(); const h = setInterval(() => { tick(); if (--left <= 0) clearInterval(h); }, 60000); }, 3000);
