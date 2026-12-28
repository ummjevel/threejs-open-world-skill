// geo2d.js — 평면 도형 도구. 점은 [x, z], 다각형은 볼록한 점 목록이다. three.js 에 기대지 않으므로 시험하기 쉽다.

// 부호 있는 넓이. 감는 방향을 알아내는 데 쓴다.
export const area2 = P => { let a = 0; for (let i = 0; i < P.length; i++) { const u = P[i], v = P[(i + 1) % P.length]; a += u[0] * v[1] - v[0] * u[1]; } return a; };

// 충돌 다각형을 등록하기 전에 부른다: 감싸는 원(c = [x, z, 반지름])과 감는 방향(s)을 적어 두어, 멀리 있는 것을 바로 건너뛴다.
export function prepPoly(P) {
  const x = P.reduce((t, p) => t + p[0], 0) / P.length, z = P.reduce((t, p) => t + p[1], 0) / P.length;
  P.c = [x, z, Math.max(...P.map(p => Math.hypot(p[0] - x, p[1] - z)))]; P.s = area2(P) > 0 ? 1 : -1; return P;
}

// 점에서 볼록 다각형까지의 부호 있는 거리와 바깥쪽 법선. 안이면 음수다. 꼭짓점 수와 감는 방향에 상관없이 동작한다.
//   모서리 바깥에서는 실제 거리보다 짧게 나온다(변의 연장선 기준). 밀어내기에는 충분하다.
export function polyDist(P, x, z, out) {
  const s = P.s || (area2(P) > 0 ? 1 : -1); let best = -1e9, nx = 0, nz = 0;
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], ex = b[0] - a[0], ez = b[1] - a[1], L = Math.hypot(ex, ez) || 1, d = ((x - a[0]) * ez - (z - a[1]) * ex) / L * s;
    if (d > best) { best = d; nx = ez / L * s; nz = -ex / L * s; }
  }
  if (out) { out.nx = nx; out.nz = nz; } return best;
}
export const inside = (P, x, z, m = 0) => !(P.c && (x - P.c[0]) ** 2 + (z - P.c[1]) ** 2 > (P.c[2] + Math.max(m, 0)) ** 2) && polyDist(P, x, z) <= m;

// 가운데 (x, z), 크기 w × d, 방향 a 인 직사각형의 네 점
export const rect = (x, z, w, d, a = 0) => [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([u, v]) => [x + u * Math.cos(a) + v * Math.sin(a), z - u * Math.sin(a) + v * Math.cos(a)]);
