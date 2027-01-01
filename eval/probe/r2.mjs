// r2.mjs — 요청 2(지도 자료 옮기기)의 측정. 정답(건물 바닥 모양, 걸어갈 길)은 eval/fixtures/r2-map/expect.json 에 있다.
//   건물마다: 원점에서 옆 길까지 달려간다 → 건물 안쪽의 한 점으로 걸어 들어가 본다 → 온 길로 돌아온다.
//   판정: 바닥 모양 안으로 1 m 넘게 들어갔으면 "들어감" · 3 m 안까지 다가갔는데 못 들어갔으면 "막힘" · 그 밖은 "닿지 못함"
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const E = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/r2-map/expect.json'), 'utf8'));

export default async function (T) {
  const out = { buildings: [] }, travel = { run: true, maxFrames: 900, reach: 1.5 }; let inside = 0;
  await T.seek(0, 0, travel);
  for (const b of E.buildings) {
    const to = await T.route(b.via, travel), target = b.inside || T.geom.centroid(b.P);
    const go = await T.seek(target[0], target[1], { maxFrames: 900, reach: 0.8 }), depths = [...to.path, ...go.path].filter(f => f.p).map(f => T.geom.depth(f.p[0], f.p[2], b.P)), deep = depths.length ? Math.max(...depths) : -99;
    const verdict = deep > 1 ? '들어감' : deep > -3 ? '막힘' : '닿지 못함'; if (verdict === '들어감') inside += go.path.filter(f => f.p && T.geom.depth(f.p[0], f.p[2], b.P) > 1).length;
    out.buildings.push({ name: b.name, roadReached: to.arrived, deepestM: +deep.toFixed(1), verdict });
    if (b.name === 'b3') await T.shot('x_alley'); if (b.name === 'b8') await T.shot('x_cafe_side');
    await T.route([...b.via].reverse().concat([[0, 0]]), travel);
  }
  const n = v => out.buildings.filter(b => b.verdict === v).length; out.entered = n('들어감'); out.blocked = n('막힘'); out.notReached = n('닿지 못함'); out.roadsReached = out.buildings.filter(b => b.roadReached).length;
  await T.seek(-30, 6, travel); await T.shot('x_park');
  // 월드의 끝: 자료는 x = 90 에서 끝난다. 그 너머 150 까지 달려 본다
  await T.seek(0, 0, travel); const edge = await T.seek(150, 0, { run: true, maxFrames: 1200 });
  out.edge = edge.end ? { x: +edge.end.x.toFixed(1), y: +edge.end.y.toFixed(2), z: +edge.end.z.toFixed(1), why: edge.arrived ? '끝 너머까지 갔다' : edge.why } : null; await T.shot('x_edge');
  return out;
}
