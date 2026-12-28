// regression.mjs — 회귀 시험. 통합할 때마다 돌린다: 시작 → 걷기 → 달리기 → 점프 → 벽 → 월드 오가기 → 시간대 → (있으면) 탈것·타격 → 그리기 비용.
//   게임이 갖춰야 하는 손잡이: window.__g { player, cam, keys, worlds, cur, go, sim, step }. setHour · toggleVehicle 은 있으면 쓴다.
//   수치는 "움직였는가"를 보는 느슨한 기준이다. 정확한 값은 출력에서 지난번과 견준다.
export default async ({ p, ev, shot, check, log }) => {
  await p.waitForTimeout(500);
  const run = async (name, f, ok) => { try { const r = await ev(f); check(name, ok(r), r); return r; } catch (e) { check(name, false, String(e.message).split('\n')[0]); return null; } };
  await run('시작', () => { const w = __g.cur, P = __g.player; __g.sim(60, 1 / 60); return { world: w.key, cols: w.cols.length, polys: (w.cols.polys || []).length, props: (w.props || []).length, vehicles: (w.vehicles || []).length, humans: (w.humans || []).length, spawnClear: +__h.clear(w, P.x, P.z).d.toFixed(2) }; }, r => r.spawnClear > 0.2);
  const mv = await run('걷기·달리기', () => {
    const g = __g, P = g.player, s = __h.open(g.cur, P.x, P.z, 3) || P, best = { walk2s: 0, run2s: 0 };
    for (const h of [0, 1.57, 3.14, -1.57]) { __h.put(s.x, s.z, h); let a = [P.x, P.z]; g.keys.KeyW = true; g.sim(120, 1 / 60); best.walk2s = Math.max(best.walk2s, Math.hypot(P.x - a[0], P.z - a[1])); g.keys.KeyW = false; g.sim(30, 1 / 60);
      __h.put(s.x, s.z, h); a = [P.x, P.z]; g.keys.KeyW = g.keys.ShiftLeft = true; g.sim(120, 1 / 60); best.run2s = Math.max(best.run2s, Math.hypot(P.x - a[0], P.z - a[1])); g.keys.KeyW = g.keys.ShiftLeft = false; g.sim(30, 1 / 60); }
    return { walk2s: +best.walk2s.toFixed(2), run2s: +best.run2s.toFixed(2) };
  }, r => r.walk2s > 1.5 && r.run2s > r.walk2s * 1.5);
  await run('점프', () => { const g = __g, P = g.player; const s = __h.open(g.cur, P.x, P.z, 2) || P; __h.put(s.x, s.z); g.keys.Space = true; let top = 0; for (let i = 0; i < 70; i++) { if (i === 12) g.keys.Space = false; g.sim(1, 1 / 60); top = Math.max(top, P.jy || 0); } return { height: +top.toFixed(2), landed: Math.abs(P.jy || 0) < 0.05 }; }, r => r.height > 0.4 && r.landed);
  await run('높은 벽을 뚫지 않는다', () => {
    const g = __g, P = g.player, w = g.cur; let n = 0, deep = 0; const tall = c => c.tall && c.top === undefined, L = [...w.cols.filter(tall).map(c => [(c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2, Math.hypot(c.x1 - c.x0, c.z1 - c.z0) / 2]), ...(w.cols.polys || []).filter(P => P.top === undefined).map(P => { const x = P.reduce((t, p) => t + p[0], 0) / P.length, z = P.reduce((t, p) => t + p[1], 0) / P.length; return [x, z, Math.max(...P.map(p => Math.hypot(p[0] - x, p[1] - z)))]; })].slice(0, 12);
    for (const [cx, cz, r] of L) for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + 0.2, x = cx + Math.cos(a) * (r + 1.2), z = cz + Math.sin(a) * (r + 1.2); if (!__h.inB(w, x, z, 0.6) || __h.clear(w, x, z).d < 0.5) continue; __h.put(x, z, Math.atan2(cx - x, cz - z)); g.keys.KeyW = g.keys.ShiftLeft = true; g.sim(60, 1 / 30); g.keys.KeyW = g.keys.ShiftLeft = false; if (g.cur !== w) g.go(w.key); n++; if (__h.clear(w, P.x, P.z, c => c.top === undefined).d < -0.05) deep++; }
    return { tries: n, through: deep };
  }, r => r.through === 0);
  const start = await ev(() => { __g.go(__g.cur.key); __g.sim(5, 1 / 30); return __g.cur.key; }); await shot('R_start');
  for (const k of await ev(() => Object.keys(__g.worlds))) { const r = await ev(k => { const g = __g, P = g.player; g.go(k); g.sim(60, 1 / 30); return { world: g.cur.key, finite: [P.x, P.z, P.heading].every(Number.isFinite), clear: +__h.clear(g.cur, P.x, P.z).d.toFixed(2) }; }, k); check('월드 ' + k, r.world === k && r.finite && r.clear > 0.1, r); }
  await ev(k => { __g.go(k); }, start);
  if (await ev(() => !!__g.setHour)) await run('시간대', () => { for (const h of [5.5, 9, 13, 19, 23, 0]) { __g.setHour(h); __g.sim(3, 1 / 60); } __g.setHour(13); return 'ok'; }, () => true);
  if (await ev(() => !!__g.toggleVehicle && (__g.cur.vehicles || []).some(v => !v.ai))) await run('탈것', () => {
    const g = __g, P = g.player, w = g.cur, L = w.vehicles.filter(v => !v.ai); let reach = 0, pick = null; for (const v of L) { __h.put(v.x + 1.6, v.z); if (Math.hypot(v.x - P.x, v.z - P.z) < 3.2) { reach++; pick = pick || v; } } if (!pick) return { reachable: 0, of: L.length };
    __h.put(pick.x + 1.6, pick.z); g.toggleVehicle(); g.sim(5, 1 / 60); const on = !!P.veh, a = [P.x, P.z]; g.keys.KeyW = true; g.sim(180, 1 / 60); g.keys.KeyW = false; const d = Math.hypot(P.x - a[0], P.z - a[1]); g.sim(60, 1 / 60); if (P.veh) g.toggleVehicle(); g.sim(10, 1 / 60); return { reachable: reach, of: L.length, on, drove3s: +d.toFixed(1), off: !P.veh };
  }, r => r.reachable === r.of && r.on && r.drove3s > 1 && r.off);
  if (await ev(() => typeof __q !== 'undefined' && !!__q.renderer)) log('그리기', JSON.stringify(await ev(() => { const i = __q.renderer.info; i.autoReset = false; i.reset(); __g.step(1); const r = { calls: i.render.calls, triangles: i.render.triangles, textures: i.memory.textures, geometries: i.memory.geometries }; i.autoReset = true; return r; })));
  if (mv) log('기준 비교용 수치', JSON.stringify(mv));
};
