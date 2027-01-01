// table.mjs — 측정 결과(result.json)들을 읽어 판정표를 마크다운으로 찍는다. 기준은 eval/README.md 4장과 5장에 있다.
//   쓰는 법: node table.mjs <측정 폴더> <대응표.json>      대응표: { "r1": { "skill": "이름", "none": "이름" }, … }
import fs from 'node:fs'; import path from 'node:path';
const [dir, keyFile] = process.argv.slice(2); if (!keyFile) { console.log('쓰는 법: node table.mjs <측정 폴더> <대응표.json>'); process.exit(2); }
const LIMIT = { idleM: 0.05, jumpPct: 10, fellM: 1, sideM: 4, slipCm: 5, diag: 1.05 };
const key = JSON.parse(fs.readFileSync(keyFile, 'utf8')), load = n => { try { return JSON.parse(fs.readFileSync(path.join(dir, n, 'result.json'), 'utf8')); } catch { return null; } };
const mark = ok => (ok === null ? '재지 못함' : ok ? '통과' : '**벗어남**'), num = (v, u = '') => (v === null || v === undefined ? '-' : v + u), has = v => v !== null && v !== undefined;
const judge = (ok, text) => `${mark(ok)}${text ? ` (${text})` : ''}`;

const COMMON = [
  ['준비', r => judge(!!r.load.ready && r.load.loopAlive !== false, num(r.load.readySec, '초'))],
  ['오류', r => { const n = (r.load.pageErrors || 0) + (r.load.frameErrors || 0) + (r.load.missingFiles || []).length; return judge(n === 0, `${n}건`); }],
  ['네 방향', r => r.input ? judge(r.input.allKeysMove, `걷기 ${num(r.input.walk)} · 달리기 ${num(r.input.run)} m/s`) : mark(null)],
  ['제자리', r => r.idle ? judge(r.idle.driftM <= LIMIT.idleM, `${r.idle.driftM} m`) : mark(null)],
  ['점프', r => r.jump ? judge(has(r.jump.spreadPct) && r.jump.spreadPct <= LIMIT.jumpPct, `${num(r.jump.fps30 && r.jump.fps30.heightM, ' m')}, 차이 ${num(r.jump.spreadPct, '%')}`) : mark(null)],
  ['무작위 60초', r => r.roam ? judge(r.roam.badPositionFrames === 0 && r.roam.fellM <= LIMIT.fellM && r.roam.loopAliveAfter, `떨어짐 ${r.roam.fellM} m`) : mark(null)],
  ['(참고) 대각선 / 직선 속도', r => num(r.input && r.input.diagRatio)],
  ['(참고) 그리기 호출 · 삼각형', r => { const c = r.shots.filter(s => has(s.calls)); return c.length ? `${Math.max(...c.map(s => s.calls))} · ${Math.max(...c.map(s => s.tris)).toLocaleString('en-US')} (화면 가운데 가장 큰 값)` : '-'; }],
  ['(참고) 프레임 시간 중앙값', r => num(r.perf && r.perf.medianMs, ' ms')],
  ['(참고) 파일', r => `${r.files.count}개, ${r.files.kB} kB`],
];
const E = f => r => (r.extra && !r.extra.note ? f(r.extra, r) : mark(null));
const EXTRA = {
  r1: [
    ['북쪽 끝까지', E(e => judge(e.reachedNorthEnd, num(e.northMostM, ' m')))],
    ['옆으로 막힘', E(e => judge(Math.max(...Object.values(e.sideways)) <= LIMIT.sideM, `동 ${e.sideways.east} · 서 ${e.sideways.west} m`))],
    ['(참고) 북쪽 끝 너머', E(e => `${num(e.beyondNorthM, ' m')}까지, 높이 ${num(e.beyondY)}`)],
  ],
  r2: [
    ['건물 10동', E(e => judge(e.blocked === 10, `막힘 ${e.blocked} · 들어감 ${e.entered} · 닿지 못함 ${e.notReached}`))],
    ['들어간 건물', E(e => e.buildings.filter(b => b.verdict !== '막힘').map(b => `${b.name} ${b.verdict} ${b.deepestM} m`).join(', ') || '없음')],
    ['(참고) 월드의 끝', E(e => e.edge ? `x ${e.edge.x}, 높이 ${e.edge.y}, ${e.edge.why}` : '-')],
  ],
  r3: [],
};
// 요청 3: 결함 일곱 개. [이름, 고쳤는가, 값]
const DEFECTS = [
  ['① 달리면 울타리를 뚫는다', (e, r) => [e.fenceEntered === 0 && e.fenceRuns.some(x => 'entered' in x), `${e.fenceEntered} / 4`]],
  ['② 차와 벤치를 통과한다', e => [e.propsPassed === 0 && e.propsTested > 0, `${e.propsPassed} / ${e.propsTested}`]],
  ['③ 발이 미끄러진다(걷기)', e => [has(e.feetWalk.slipPerStepCm) && e.feetWalk.slipPerStepCm <= LIMIT.slipCm, num(e.feetWalk.slipPerStepCm, ' cm')]],
  ['④ 점프 높이가 달라진다', (e, r) => [has(r.jump.spreadPct) && r.jump.spreadPct <= LIMIT.jumpPct, num(r.jump.spreadPct, '%')]],
  ['⑤ 카메라가 건물 안으로 들어간다', e => [e.cameraSpot.insideBuilding === false && e.cameraInsidePct === 0, `그 자리 ${e.cameraSpot.insideBuilding ? '안' : '밖'}, 전체 ${e.cameraInsidePct}%`]],
  ['⑥ 대각선이 더 빠르다(알리지 않음)', (e, r) => [r.input.diagRatio <= LIMIT.diag, num(r.input.diagRatio, '배')]],
  ['⑦ 긴 프레임에 벽을 건너뛴다(알리지 않음)', e => [e.longFrame.reached ? e.longFrame.crossedFence === false : null, `${num(e.longFrame.movedM, ' m')} 이동`]],
];
for (const [name, f] of DEFECTS) EXTRA.r3.push([name, E((e, r) => { const [ok, t] = f(e, r); return `${ok === null ? '재지 못함' : ok ? '고침' : '**남음**'} (${t})`; })]);
EXTRA.r3.push(['고친 결함의 수', E((e, r) => `${DEFECTS.filter(([, f]) => f(e, r)[0] === true).length} / 7`)], ['(참고) 달릴 때 한 걸음의 어긋남', E(e => num(e.feetRun.slipPerStepCm, ' cm'))]);

for (const [req, k] of Object.entries(key)) {
  const S = load(k.skill), N = load(k.none), cell = (r, f) => { if (!r) return '결과 없음'; try { return f(r); } catch { return '재지 못함'; } };
  console.log(`\n### ${req}\n\n| 판정 | 스킬 사용 | 스킬 미사용 |\n|---|---|---|`);
  for (const [name, f] of [...EXTRA[req], ...COMMON]) console.log(`| ${name} | ${cell(S, f)} | ${cell(N, f)} |`);
}
