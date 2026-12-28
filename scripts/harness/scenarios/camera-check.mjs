// camera-check.mjs — 카메라가 벽 속이나 월드 밖으로 나가지 않는지 격자로 센다. 사람 눈으로 한 장씩 보는 대신 수천 경우를 수치로 본다.
//   실내에서는 시작 위치에서 걸어갈 수 있는 자리만 본다. 실외에서 월드 가장자리에 섰을 때 카메라가 경계 밖으로 나가는 것은 세기만 하고 실패로 보지 않는다.
//   환경변수: GAP=4(격자 간격 m) · MAX=1500(월드마다 볼 경우의 수 상한)
//   필요한 손잡이: __q.camera, w.b(경계), 높은 충돌체의 tall 표시. 실내 월드에 w.ceil(천장 높이 m)이 있으면 천장도 본다.
export default async ({ ev, check }) => {
  const GAP = +(process.env.GAP || 4), MAX = +(process.env.MAX || 1500);
  for (const key of await ev(() => Object.keys(__g.worlds))) {
    const r = await ev(([key, GAP, MAX]) => {
      const g = __g, P = g.player, cam = __q.camera; g.go(key); const w = g.cur, combos = [[0.24, 1], [0.08, 2.2], [0.9, 1], [1.25, 0.5]], tall = c => c.tall || (c.top === undefined && Array.isArray(c)), R = { world: key, cases: 0, skipped: 0, inWall: 0, outside: 0, underGround: 0, aboveCeiling: 0, closerThan1m: 0, minMargin: 9, bad: [] };
      const nx = Math.ceil((w.b.x1 - w.b.x0) / GAP), nz = Math.ceil((w.b.z1 - w.b.z0) / GAP), total = nx * nz * 4 * combos.length, skip = Math.max(1, Math.ceil(total / MAX)), can = w.indoor ? __h.reach(w) : () => true; let i = 0;
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) for (let k = 0; k < 4; k++) for (const [pitch, zoom] of combos) {
        if (i++ % skip) continue; const x = w.b.x0 + (a + 0.5) * GAP, z = w.b.z0 + (b + 0.5) * GAP; if (!__h.inB(w, x, z, 0.6) || !can(x, z) || __h.clear(w, x, z).d < 0.42) { R.skipped++; continue; }     // 벽 속에서 시작한 경우는 시험이 틀린 것이므로 뺀다
        __h.put(x, z, k * Math.PI / 2 + 0.2); g.cam.pitch = pitch; g.cam.zoom = zoom; g.cam.d = null; g.sim(2, 1 / 30); if (g.cur !== w) { g.go(key); continue; } const c = cam.position, d = __h.clear(w, c.x, c.z, tall).d; R.cases++; let bad = '';
        if (d < 0) { R.inWall++; bad += 'wall '; } if (!__h.inB(w, c.x, c.z)) { R.outside++; if (w.indoor) bad += 'out '; } if (c.y < 0.05) { R.underGround++; bad += 'ground '; } if (w.ceil && c.y > w.ceil) { R.aboveCeiling++; bad += 'ceil '; }
        if (Math.hypot(c.x - P.x, c.z - P.z) < 1) R.closerThan1m++; R.minMargin = Math.min(R.minMargin, +d.toFixed(2)); if (bad && R.bad.length < 5) R.bad.push([bad, +P.x.toFixed(1), +P.z.toFixed(1), +g.cam.yaw.toFixed(2), pitch, zoom]);
      }
      g.cam.zoom = 1; g.cam.pitch = 0.25; R.indoor = !!w.indoor; return R;
    }, [key, GAP, MAX]);
    check('카메라 ' + key, r.cases > 0 && r.inWall + (r.indoor ? r.outside : 0) + r.underGround + r.aboveCeiling === 0, r);
  }
};
