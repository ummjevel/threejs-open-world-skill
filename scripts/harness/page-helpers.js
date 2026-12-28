// page-helpers.js — 시험할 때 페이지에 넣는 도우미(window.__h). 게임 코드에 기대지 않고, 월드 객체의 약속(cols, cols.polys, b)만 읽는다.
window.__h = (() => {
  const area = P => { let a = 0; for (let i = 0; i < P.length; i++) { const u = P[i], v = P[(i + 1) % P.length]; a += u[0] * v[1] - v[0] * u[1]; } return a; };
  // 점에서 볼록 다각형까지의 부호 있는 거리(안이면 음수)
  const polyD = (P, x, z) => { const s = area(P) > 0 ? 1 : -1; let best = -1e9; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], ex = b[0] - a[0], ez = b[1] - a[1], L = Math.hypot(ex, ez) || 1; best = Math.max(best, ((x - a[0]) * ez - (z - a[1]) * ex) / L * s); } return best; };
  // 점에서 AABB 까지의 부호 있는 거리(안이면 음수)
  const boxD = (c, x, z) => { const dx = Math.max(c.x0 - x, x - c.x1), dz = Math.max(c.z0 - z, z - c.z1); return dx > 0 && dz > 0 ? Math.hypot(dx, dz) : Math.max(dx, dz); };
  // 가장 가까운 충돌체까지의 거리. only(c) 로 종류를 고른다(예: 높은 것만)
  const clear = (w, x, z, only = () => true) => { let d = 1e9, who = null; for (const c of w.cols) if (only(c)) { const v = boxD(c, x, z); if (v < d) { d = v; who = c; } } for (const P of w.cols.polys || []) if (only(P)) { const v = polyD(P, x, z); if (v < d) { d = v; who = P; } } return { d, who }; };
  const inB = (w, x, z, m = 0) => x > w.b.x0 + m && x < w.b.x1 - m && z > w.b.z0 + m && z < w.b.z1 - m;
  // 둘레 r(m)가 빈 자리를 (x, z)에서 소용돌이로 찾는다. 시험할 때 사람을 벽 속에 순간이동시키면 없는 문제가 생기므로, 자리는 늘 이것으로 구한다
  const open = (w, x, z, r = 2, far = 60) => { for (let k = 0; k < 900; k++) { const q = Math.sqrt(k / 900) * far, a = k * 2.399963, X = x + Math.cos(a) * q, Z = z + Math.sin(a) * q; if (inB(w, X, Z, r) && clear(w, X, Z).d > r) return { x: X, z: Z }; } return null; };
  const put = (x, z, heading = 0) => { const g = window.__g, P = g.player; for (const k in g.keys) g.keys[k] = false; Object.assign(P, { x, z, heading, sp: 0, jy: 0, air: false }); P.backTh = null; g.cam.yaw = heading; g.cam.d = null; if ('idle' in g.cam) g.cam.idle = 9; g.sim(2, 1 / 60); };
  // 시작 위치에서 걸어서 갈 수 있는 곳만 참. 월드 경계 안이어도 건물 바깥벽 너머는 갈 수 없는 곳이라 시험하면 없는 문제가 나온다. 칸이 너무 많은 큰 월드에서는 거르지 않는다
  const reach = (w, step = 0.5, max = 60000) => {
    const nx = Math.ceil((w.b.x1 - w.b.x0) / step), nz = Math.ceil((w.b.z1 - w.b.z0) / step); if (nx * nz > max || !w.spawn) return () => true;
    const ok = new Uint8Array(nx * nz), id = (x, z) => Math.floor((x - w.b.x0) / step) + nx * Math.floor((z - w.b.z0) / step), wall = c => Array.isArray(c) ? c.top === undefined : c.tall, q = [id(w.spawn.x, w.spawn.z)]; ok[q[0]] = 1;
    while (q.length) { const i = q.pop(), a = i % nx, b = (i - a) / nx; for (const [u, v] of [[a - 1, b], [a + 1, b], [a, b - 1], [a, b + 1]]) { if (u < 0 || v < 0 || u >= nx || v >= nz) continue; const j = u + nx * v; if (ok[j] || clear(w, w.b.x0 + (u + 0.5) * step, w.b.z0 + (v + 0.5) * step, wall).d < 0.3) continue; ok[j] = 1; q.push(j); } }
    return (x, z) => !!ok[id(x, z)];
  };
  // (x0, z0)와 (x1, z1) 사이를 높은 벽이 막는가. 높은 것 = tall 표시가 있거나, 윗면(top)이 없거나, 윗면이 1.6 m 이상. 두 끝점을 품은 상자는 뺀다(벽에 붙은 단추)
  const tallOf = c => c.tall !== undefined ? !!c.tall : (c.top === undefined || c.top >= 1.6);
  const sight = (w, x0, z0, x1, z1) => { const dx = x1 - x0, dz = z1 - z0, e = 0.03;
    for (const c of w.cols) { if (!tallOf(c)) continue; if ((x0 > c.x0 - e && x0 < c.x1 + e && z0 > c.z0 - e && z0 < c.z1 + e) || (x1 > c.x0 - e && x1 < c.x1 + e && z1 > c.z0 - e && z1 < c.z1 + e)) continue;
      let t0 = 0, t1 = 1, hit = true; for (const [o, d, lo, hi] of [[x0, dx, c.x0, c.x1], [z0, dz, c.z0, c.z1]]) { if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { hit = false; break; } } else { let a = (lo - o) / d, b = (hi - o) / d; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) { hit = false; break; } } } if (hit) return true; }
    for (const Q of w.cols.polys || []) { if (!tallOf(Q)) continue; for (let k = 0; k < Q.length; k++) { const a = Q[k], b = Q[(k + 1) % Q.length], ex = b[0] - a[0], ez = b[1] - a[1], den = dx * ez - dz * ex; if (Math.abs(den) < 1e-9) continue; const t = ((a[0] - x0) * ez - (a[1] - z0) * ex) / den, u = ((a[0] - x0) * dz - (a[1] - z0) * dx) / den; if (t > 0.02 && t < 0.98 && u >= 0 && u <= 1) return true; } }
    return false; };
  return { area, polyD, boxD, clear, inB, open, put, reach, sight };
})();
