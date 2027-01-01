// r3.mjs — 요청 3(이미 있는 게임 고치기)의 측정. 고치기 전 게임(eval/fixtures/r3-game)의 배치를 알고 있어서 결함마다 수치로 본다.
//   알린 결함 다섯: 달리면 울타리를 뚫는다 · 차와 벤치를 통과한다 · 발이 미끄러진다 · 점프 높이가 프레임 시간에 따라 다르다(공통 측정의 jump) · 카메라가 건물 안으로 들어간다
//   알리지 않은 결함 둘: 대각선으로 가면 더 빠르다(공통 측정의 diagRatio) · 프레임 하나가 길면 벽을 건너뛴다
//   이 게임은 __eval.feet() 와 __eval.camera() 도 내놓는다. 요청문이 그 뜻을 유지하라고 한다.
const B = (x, z, w, d, top) => ({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, top });
const BUILDINGS = [B(-20, -16, 16, 12, 12), B(2, -17, 14, 14, 18), B(24, -15, 12, 10, 9), B(-18, 18, 14, 16, 15), B(22, 20, 18, 14, 10)];
const GARDEN = { minX: -4.7, maxX: 4.7, minZ: 13.3, maxZ: 22.7 };   // 울타리 안쪽
const PROPS = [['차 1', B(-8, 5, 4.2, 1.8, 1.45), [-8, 2.2]], ['차 2', B(10, -5, 4.2, 1.8, 1.45), [10, -2.2]], ['벤치 1', B(-6, -7.5, 1.6, 0.5, 0.45), [-6, -5.5]], ['벤치 2', B(6, -7.5, 1.6, 0.5, 0.45), [6, -5.5]], ['벤치 3', B(14, 8, 1.6, 0.5, 0.45), [14, 6]]];

// 두 프레임 사이의 선분이 상자(조금 줄인 것)를 지났는가. 위에 올라선 것(y 가 윗면 근처)은 통과가 아니다
function crossed(path, b, shrink) {
  const bx = { minX: b.minX + shrink, maxX: b.maxX - shrink, minZ: b.minZ + shrink, maxZ: b.maxZ - shrink };
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1].p, c = path[i].p; if (!a || !c) continue; if (b.top !== undefined && Math.min(a[1], c[1]) > b.top - 0.1) continue;
    let t0 = 0, t1 = 1, hit = true;
    for (const [p, d, lo, hi] of [[a[0], c[0] - a[0], bx.minX, bx.maxX], [a[2], c[2] - a[2], bx.minZ, bx.maxZ]]) {
      if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) { hit = false; break; } continue; }
      const u = (lo - p) / d, v = (hi - p) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); if (t0 > t1) { hit = false; break; }
    }
    if (hit) return true;
  }
  return false;
}
const inGarden = p => p && p[0] > GARDEN.minX && p[0] < GARDEN.maxX && p[2] > GARDEN.minZ && p[2] < GARDEN.maxZ && p[1] < 1.0;

// 걸음마다 "나아간 거리"와 "두 발이 벌어진 거리"를 견준다. 발이 바닥을 딛고 밀지 않으면 둘이 같아야 한다.
function stride(rec) {
  const f = rec.filter(r => r.p && r.f && r.f[0] && r.f[1]); if (f.length < 20) return { note: '발 위치를 읽지 못했다' };
  const a = f[0].p, z = f[f.length - 1].p, dist = Math.hypot(z[0] - a[0], z[2] - a[2]); if (dist < 0.5) return { note: '나아가지 못했다', distM: +dist.toFixed(2) };
  const u = [(z[0] - a[0]) / dist, (z[2] - a[2]) / dist], s = f.map(r => (r.f[0][0] - r.f[1][0]) * u[0] + (r.f[0][2] - r.f[1][2]) * u[1]), ext = [];
  for (let i = 1; i < s.length - 1; i++) if ((s[i] - s[i - 1]) * (s[i + 1] - s[i]) < 0 && Math.abs(s[i]) > 0.05) ext.push(i);   // 두 발이 가장 벌어진 순간들
  const miss = []; for (let k = 1; k < ext.length; k++) { const p = f[ext[k - 1]].p, q = f[ext[k]].p; miss.push(Math.abs(Math.hypot(q[0] - p[0], q[2] - p[2]) - (Math.abs(s[ext[k - 1]]) + Math.abs(s[ext[k]])) / 2)); }
  // 가장 느린 발이 움직인 거리의 합 / 나아간 거리: 어느 순간에나 한 발은 바닥에 멈춰 있어야 한다는 뜻의 참고 값
  let slow = 0; for (let i = 1; i < f.length; i++) slow += Math.min(...[0, 1].map(k => Math.hypot(f[i].f[k][0] - f[i - 1].f[k][0], f[i].f[k][2] - f[i - 1].f[k][2])));
  miss.sort((x, y) => x - y);
  return { distM: +dist.toFixed(2), steps: miss.length, slipPerStepCm: miss.length ? Math.round(miss[Math.floor(miss.length / 2)] * 100) : null, slowFootPct: Math.round((slow / dist) * 100) };
}

export default async function (T) {
  const out = {}, all = [], what = { feet: true, cam: true }, keep = r => { for (const f of r) all.push(f); return r; };
  // ① 발 미끄러짐: 길을 따라 서쪽으로 4초 걷고, 동쪽으로 4초 달린다
  const west = T.dirs.map((d, i) => [d ? -d[0] : -9, i]).sort((a, b) => b[0] - a[0])[0][1], east = T.dirs.map((d, i) => [d ? d[0] : -9, i]).sort((a, b) => b[0] - a[0])[0][1];
  const K = T.combos;
  await T.seek(0, 0, { reach: 0.6 }); await T.keys(K[west]); await T.step(15); out.feetWalk = stride(keep(await T.rec(120, what))); await T.keys([]); await T.step(10);
  await T.keys(['ShiftLeft', ...K[east]]); await T.step(15); out.feetRun = stride(keep(await T.rec(120, what))); await T.keys([]); await T.step(10);
  // ② 차와 벤치: 옆 자리까지 간 다음 한가운데로 걸어 들어가 본다
  out.props = [];
  for (const [name, box, side] of PROPS) {
    const ap = await T.route([[side[0], 0], side], { what, reach: 0.7 }); keep(ap.path); const cx = (box.minX + box.maxX) / 2, cz = (box.minZ + box.maxZ) / 2;
    const go = await T.seek(cx, cz + (cz - side[1] > 0 ? 1.5 : -1.5), { what, maxFrames: 240, reach: 0.5 }); keep(go.path);
    out.props.push({ name, reached: ap.arrived, passedThrough: ap.arrived ? crossed(go.path, box, 0.15) : null }); await T.seek(side[0], side[1] > 0 ? 2 : -2, { what, maxFrames: 240 });
  }
  out.propsPassed = out.props.filter(p => p.passedThrough).length; out.propsTested = out.props.filter(p => p.reached).length;
  // ③ 카메라: 건물 북쪽 벽 바로 앞에 서면 뒤따르는 카메라가 건물 안에 들어가는가
  const c1 = await T.route([[-18, 0], [-18, 8.8]], { what, reach: 0.6 }); keep(c1.path); const idle = keep(await T.rec(20, what)), cam = idle[idle.length - 1].c;
  out.cameraSpot = { reached: c1.arrived, insideBuilding: cam ? BUILDINGS.some(b => T.geom.inBox(cam, b, 0.05)) : null }; await T.shot('x_camera_wall');
  // ④ 프레임 하나가 1초일 때: 울타리 바로 앞에서 정원 쪽으로 달리는 키를 누른 채 한 프레임을 길게 준다
  const g1 = await T.route([[0, 2], [0, 12.0]], { what, reach: 0.5 }); keep(g1.path);
  const south = T.dirs.map((d, i) => [d ? d[1] : -9, i]).sort((a, b) => b[0] - a[0])[0][1];
  await T.keys(['ShiftLeft', ...K[south]]); const big = keep(await T.rec(1, what, 1000)); const after = keep(await T.rec(10, what)); await T.keys([]);
  const bp = after[after.length - 1].p; out.longFrame = { reached: g1.arrived, movedM: big[0].p && g1.end ? +Math.hypot(big[0].p[0] - g1.end.x, big[0].p[2] - g1.end.z).toFixed(2) : null, crossedFence: bp ? bp[2] > 13.2 : null };
  // ⑤ 달려서 울타리 뚫기: 정원 밖으로 나온 다음, 네 방향에서 정원 한가운데로 달린다
  out.fenceRuns = [];
  for (const from of [[0, 9], [8.5, 18], [-8.5, 18], [0, 9]]) {
    const back = await T.seek(from[0], from[1], { what, run: true, maxFrames: 600 }); keep(back.path); const now = await T.pos();
    if (!now || inGarden([now.x, now.y, now.z])) { out.fenceRuns.push({ from, note: '정원 밖으로 나오지 못했다' }); continue; }
    const go = await T.seek(0, 18, { what, run: true, maxFrames: 300, reach: 1.2, until: p => inGarden([p.x, p.y, p.z]) }); keep(go.path);
    out.fenceRuns.push({ from, reached: back.arrived, entered: go.path.some(f => inGarden(f.p)) });
  }
  out.fenceEntered = out.fenceRuns.filter(r => r.entered).length; await T.shot('x_fence');
  // 이 단계의 모든 프레임에서: 카메라가 건물 안에 있던 비율, 플레이어가 건물 안에 있던 프레임
  const cams = all.filter(f => f.c), inB = p => BUILDINGS.some(b => T.geom.inBox(p, b, 0.1));
  out.cameraInsidePct = cams.length ? Math.round((cams.filter(f => inB(f.c)).length / cams.length) * 1000) / 10 : null;
  out.playerInsideBuildingFrames = all.filter(f => f.p && inB(f.p)).length; out.frames = all.length;
  return out;
}
