// nav.js — 길을 따라가는 안내. 목적지까지의 길을 찾아 지도(hud.js)에 선으로 긋고, 차를 몰 때는 "80 m 앞 우회전" 을 띄운다.
//   걷기 · 킥보드 · 사무실: runner.js 의 findPath(격자 A*). 벽과 건물을 돌아가는 길이다.
//   자동차 · 버스: traffic.js 의 차로 그래프에서 최단 경로를 찾는다(다익스트라). 지금 차로와 차가 향한 쪽에서 출발하고, 돌아서야 하면 유턴 값을 더한다.
//     목적지에서 걷는 거리가 짧은 차로 끝까지 간 뒤, 거기서부터 걸어갈 길은 점선으로 잇는다.
//   회전: 길을 따라 방향이 바뀐 만큼을 더한다. 점 하나의 꺾임이 아니라 16 m 창의 합을 보고, 이어진 굽이 전체가 35도를 넘으면 회전이다.
//     heading 이 줄어드는 쪽이 오른쪽이다(앞 = (sin h, cos h), 카메라는 뒤에 있다).
//   다른 모듈이 읽는 것: ctx.nav = { on 길을 찾았는가, left 남은 거리(m), draw(g, S, sc, cx, cz) 지도에 선 긋기 }. 길을 못 찾으면 on 이 false 이고 hud.js 가 직선을 긋는다.
import { $, ctx, HOOKS, TEST } from './core.js';
import { findPath } from './runner.js';

// ── 수치 표 ────────────────────────────────────────────────────────────
export const GUIDE = {
  every: 1, tidy: 2.5, retry: 4,                 // 다시 계산하는 가장 짧은 간격(초) · 걷다가 길에서 조금 벗어나 있을 때 다시 펴는 간격 · 길을 못 찾았을 때 다시 해 보는 간격
  off: { walk: 6, car: 14, tail: 20 },           // 이만큼(m) 벗어나면 다시 찾는다(tail: 차가 내릴 곳을 지난 뒤)
  goal: { soft: 3, hard: 15 },                   // 목적지가 움직인 거리(m): soft 넘으면 다음 차례에, hard 넘으면 바로 다시 찾는다
  look: { back: 12, walk: 20, car: 45 },         // 지금 자리를 길 위에서 찾을 때 살피는 범위(m): 뒤 · 앞
  start: { far: 45, near: 9, side: 1.5, turn: 14, uturn: 90 },   // 출발 차로 고르기: 가장 먼 거리, 가장 가까운 차로보다 더 멀어도 되는 거리, 옆 거리 1 m 의 값, 방향 1 rad 의 값, 돌아서야 할 때의 값(m)
  cost: { lane: 6, turn: 12, uturn: 80, walk: 2.5 },             // 차로 한 칸 바꾸기, 좌우 회전, 유턴의 값(m), 내려서 걷는 1 m 의 값
  end: { more: 20, n: 6 },                       // 내릴 곳 후보: 가장 가까운 차로보다 이만큼(m) 더 먼 것까지, 많아야 n 곳
  win: 16, bend: 0.22, turn: 0.61,              // 방향 변화를 더하는 창(m), 굽기 시작한 것으로 보는 합(rad), 회전으로 보는 합(35도)
  now: 20, then: 60,                             // 이보다 가까우면(m) 거리를 빼고 말한다 · 다음 회전이 이보다 가까이 이어지면 함께 알린다
  wrong: 1.2,                                    // 길과 반대로 이만큼(초) 달리면 다시 찾는다
  line: { car: 5, walk: 3, edge: 3, pink: '#ff5d9e', dark: '#120f24' },
};
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), hyp = Math.hypot;

// ── 지금 길 ────────────────────────────────────────────────────────────
// X, Z 점 · H 진행 방향 · J 교차로 안(연결로) 표시 · S 처음부터의 거리. 0 … w 는 차로 가는 길, w … n-1 은 걷는 길
const R = { on: false, car: false, n: 0, w: 0, X: [], Z: [], H: [], J: [], S: [], turns: [], i: 0, s: 0, off: 0, px: 0, pz: 0, ut: false, wk: '', cr: false, tx: 0, tz: 0 };
const clear = () => { R.n = R.X.length = R.Z.length = R.H.length = R.J.length = R.S.length = R.turns.length = R.i = R.w = 0; R.s = R.off = 0; R.on = R.ut = false; };
function add(x, z, h, j) { const n = R.n; let d = 0; if (n) { d = hyp(x - R.X[n - 1], z - R.Z[n - 1]); if (d < 0.05) return; } R.X.push(x); R.Z.push(z); R.H.push(h); R.J.push(j); R.S.push(n ? R.S[n - 1] + d : 0); R.n++; }

// ── 차로 그래프 ────────────────────────────────────────────────────────
// 그래프마다 한 번만 만든다: 차로 번호, 나란한 차로(같은 구간 · 같은 방향), 마주 오는 안쪽 차로
const nets = new WeakMap();
function netOf(G) {
  let N = nets.get(G); if (N) return N; const ls = G.lanes, no = new Map(), by = new Map(), gk = (L, d) => L.id + (d > 0 ? '+' : '-'); ls.forEach((L, i) => { no.set(L, i); const k = gk(L, L.dir); if (!by.has(k)) by.set(k, []); by.get(k).push(L); });
  const sib = ls.map(L => by.get(gk(L, L.dir))), opp = ls.map(L => (by.get(gk(L, -L.dir)) || []).find(o => o.k === 0) || null), n = ls.length;
  N = { ls, no, sib, opp, g: new Float64Array(n), done: new Uint8Array(n), from: new Int32Array(n), via: new Array(n).fill(null), out: new Array(n).fill(null), ends: null, all: null, ex: 1e9, ez: 1e9 }; nets.set(G, N); return N;
}
const laneX = (L, f) => { const q = Math.min(L.n - 1.001, Math.max(0, f * (L.n - 1))), i = q | 0; return L.X[i] + (L.X[i + 1] - L.X[i]) * (q - i); }, laneZ = (L, f) => { const q = Math.min(L.n - 1.001, Math.max(0, f * (L.n - 1))), i = q | 0; return L.Z[i] + (L.Z[i + 1] - L.Z[i]) * (q - i); };
const laneT = (L, f) => L.T[Math.min(L.n - 1, Math.max(0, Math.round(f * (L.n - 1))))];
// 차로에서 (x, z)에 가장 가까운 점. 결과는 NP 에 적는다
const NP = { d: 0, f: 0 };
function nearOn(L, x, z) { let b = 1e18, k = 0; for (let i = 0; i < L.n; i++) { const dx = L.X[i] - x, dz = L.Z[i] - z, d = dx * dx + dz * dz; if (d < b) { b = d; k = i; } } NP.d = Math.sqrt(b); NP.f = k / (L.n - 1); return NP; }
// 내릴 곳 후보: 바깥 차로 위에서 목적지에 가까운 점 몇 곳과, 거기서부터 걷는 길. 목적지가 그대로면 다시 쓰지 않는다
function endsOf(w, N, tx, tz) {
  if (N.ends && hyp(N.ex - tx, N.ez - tz) < 1) return N.ends; const C = []; for (const L of N.ls) { if (L.k !== N.sib[N.no.get(L)].length - 1) continue; nearOn(L, tx, tz); const x = laneX(L, NP.f), z = laneZ(L, NP.f); if (x < w.b.x0 + 4 || x > w.b.x1 - 4 || z < w.b.z0 + 4 || z > w.b.z1 - 4) continue; C.push({ L, f: NP.f, d: NP.d, x, z, P: null, len: 0 }); }
  C.sort((a, b) => a.d - b.d); const E = C.filter(c => c.d < C[0].d + GUIDE.end.more).slice(0, GUIDE.end.n);
  for (const e of E) { e.P = findPath(w, e.x, e.z, tx, tz); if (e.P) { let x = e.x, z = e.z; for (const p of e.P) { e.len += hyp(p[0] - x, p[1] - z); x = p[0]; z = p[1]; } } else { e.P = [[tx, tz]]; e.len = e.d * 1.5; } }
  N.ends = E; N.all = C; N.ex = tx; N.ez = tz; return E;
}
// 길에 점을 넣는다. 차로 A 의 fa 에서 나란한 차로 B 의 fb 까지: 가는 동안 부드럽게 옆으로 옮긴다
function addLane(A, fa, B, fb) { const n = Math.max(1, Math.ceil((fb - fa) * A.len / 2)); for (let i = 0; i <= n; i++) { const u = i / n, f = fa + (fb - fa) * u, m = A === B ? 0 : u * u * (3 - 2 * u); add(laneX(A, f) * (1 - m) + laneX(B, f) * m, laneZ(A, f) * (1 - m) + laneZ(B, f) * m, laneT(m < 0.5 ? A : B, f), 0); } }
function addTurn(C, f0) { for (let i = Math.round(f0 * (C.n - 1)); i < C.n; i++) add(C.X[i], C.Z[i], C.T[i], 1); }
function addBack(A, B) { const n = A.n - 1, x0 = A.X[n], z0 = A.Z[n], h = A.T[n], x3 = B.X[0], z3 = B.Z[0], k = Math.max(5, hyp(x3 - x0, z3 - z0) * 0.7), sx = Math.sin(h) * k, sz = Math.cos(h) * k; for (let i = 0; i <= 8; i++) { const u = i / 8, v = 1 - u, a = v * v * v + 3 * v * v * u, b = 3 * v * u * u + u * u * u, c = 3 * v * u; add(a * x0 + b * x3 + c * sx, a * z0 + b * z3 + c * sz, h + Math.PI * u, 2); } }   // 유턴: 마주 오는 안쪽 차로로 왼쪽으로 돈다

// wide: 차로만으로는 목적지 앞까지 갈 수 없을 때(큰길 하나는 게임의 다른 차도와 이어지지 않는다). 갈 수 있는 차로 가운데 걷는 거리가 가장 짧아지는 곳에서 내린다
function planCar(w, x, z, h, tx, tz, wide = false) {
  const G = w.traffic.graph, N = netOf(G), { ls, no, sib, opp, g, done, from, via, out } = N, K = GUIDE.cost, Q = GUIDE.start, E = wide ? N.all : endsOf(w, N, tx, tz); if (!E.length) return false;
  // 출발: 차 둘레의 차로와 연결로. 값 = 옆 거리 + 방향 차이(돌아서야 하면 유턴 값)
  const src = []; let dm = 1e9; const near = L => { nearOn(L, x, z); if (NP.d > Q.far) return; const a = Math.abs(wrap(laneT(L, NP.f) - h)); src.push({ L, f: NP.f, d: NP.d, c: NP.d * Q.side + (a > 1.9 ? Q.uturn : a * Q.turn) }); if (NP.d < dm) dm = NP.d; };
  for (const L of ls) near(L); for (const C of G.turns) near(C);
  g.fill(1e9); done.fill(0); via.fill(null); out.fill(null); let best = 1e9, bE = null, bF = 0, bL = -1;
  const relax = (O, c, p, C, I) => { const k = no.get(O); if (k === undefined || c >= g[k]) return; g[k] = c; from[k] = p; via[k] = C; out[k] = I; };
  // 차로 L 의 자리 f(거기까지의 값 c)에서 나가는 길 모두. p = 이전 차로 번호(출발이면 -1 - 출발 번호)
  const leave = (L, f, c, p) => { const i = no.get(L), len = L.len * (1 - f); for (const I of sib[i]) { const cl = c + len + K.lane * Math.abs(I.k - L.k); for (const C of I.next) { if (!C.turn) { relax(C, cl, p, null, I); continue; } relax(C.next[0], cl + C.len + (Math.abs(wrap(C.T[C.n - 1] - C.T[0])) > 0.6 ? K.turn : 0), p, C, I); } } const B = opp[i], m = L.n - 1; if (B && L.X[m] > w.b.x0 + 12 && L.X[m] < w.b.x1 - 12 && L.Z[m] > w.b.z0 + 12 && L.Z[m] < w.b.z1 - 12) relax(B, c + len + K.uturn + K.lane * L.k, p, null, sib[i][0]); };
  const arrive = (L, f, c, p) => { for (const e of E) if (e.L.id === L.id && e.L.dir === L.dir && (wide || e.f >= f - 0.01)) { const ef = Math.max(e.f, f), t = c + (ef - f) * L.len + K.lane * Math.abs(e.L.k - L.k) + (wide ? hyp(laneX(e.L, ef) - tx, laneZ(e.L, ef) - tz) * 1.4 : e.len) * K.walk; if (t < best) { best = t; bE = e; bF = ef; bL = p; } } };
  src.forEach((s, i) => { if (s.d > dm + Q.near) return; if (s.L.turn) relax(s.L.next[0], s.c + s.L.len * (1 - s.f), -1 - i, s.L, null); else { arrive(s.L, s.f, s.c, -1 - i); leave(s.L, s.f, s.c, -1 - i); } });
  for (;;) { let k = -1, b = 1e9; for (let i = 0; i < g.length; i++) if (!done[i] && g[i] < b) { b = g[i]; k = i; } if (k < 0 || b >= best) break; done[k] = 1; arrive(ls[k], 0, b, k); leave(ls[k], 0, b, k); }
  if (!bE) return !wide && planCar(w, x, z, h, tx, tz, true);
  // 거꾸로 되짚어 차로 순서를 얻고, 앞에서부터 점을 넣는다
  const seq = []; let k = bL; while (k >= 0) { seq.push(k); k = from[k]; } const s0 = src[-1 - k]; seq.reverse(); let L = s0.L, f = s0.f; if (L.turn) { addTurn(L, f); L = ls[seq.shift()]; f = 0; }
  for (const q of seq) { const I = out[q], C = via[q], O = ls[q]; addLane(L, f, I, 1); if (C) addTurn(C, 0); else if (O.id === I.id && O.dir !== I.dir) addBack(I, O); L = O; f = 0; }
  addLane(L, f, bE.L, bF); R.w = R.n - 1; for (const p of (wide ? findPath(w, laneX(bE.L, bF), laneZ(bE.L, bF), tx, tz) : bE.P) || [[tx, tz]]) add(p[0], p[1], 0, 0); R.ut = Math.abs(wrap(R.H[0] - h)) > 1.9; findTurns(); return R.n > 1;
}
// 굽이 찾기: 앞뒤 8 m(창 16 m)의 방향 변화 합이 같은 쪽으로 이어지는 곳을 한 덩어리로 묶는다. 덩어리의 합이 35도를 넘고, 창 하나의 합이나 교차로 하나의 합이 35도를 넘으면 회전이다(천천히 굽은 길은 알리지 않는다).
// 한 덩어리 안에 꺾는 교차로가 둘 이상이면(짧은 구간을 두고 잇달아 우회전) 하나씩 나눈다
const dirOf = (a, j) => j === 2 ? 'uturn' : a < 0 ? 'right' : 'left';
function findTurns() {
  const { H, S, J, turns } = R, n = R.w + 1, U = new Float32Array(n), W = GUIDE.win / 2, K = GUIDE.turn; for (let i = 1; i < n; i++) U[i] = U[i - 1] + wrap(H[i] - H[i - 1]); let a = 0, b = 0, c0 = -1, sg = 0, pk = 0;
  const put = (p, q, j) => { const A = U[q] - U[p], u0 = U[p], u1 = U[q]; while (p < q && Math.abs(U[p] - u0) < Math.abs(A) * 0.08) p++; while (q > p && Math.abs(u1 - U[q]) < Math.abs(A) * 0.12) q--; turns.push({ s: S[p], e: S[q], a: A, kind: dirOf(A, j) }); };
  const close = c1 => {
    const A = U[c1] - U[c0], X = []; if (Math.abs(A) < K || A * sg < 0) return; for (let i = c0; i <= c1; i++) { if (!J[i]) continue; let q = i; while (q < c1 && J[q + 1]) q++; const p = Math.max(c0, i - 1), e = Math.min(c1, q + 1); if ((U[e] - U[p]) * sg > K) X.push(p, e, J[i]); i = q; }
    if (X.length > 3) for (let i = 0; i < X.length; i += 3) put(X[i], X[i + 1], X[i + 2]); else if (X.length || pk > K) put(c0, c1, X.length ? X[2] : 0); };
  for (let i = 0; i < n; i++) { while (S[i] - S[a] > W) a++; while (b < n - 1 && S[b] - S[i] < W) b++; const v = U[b] - U[a], t = Math.abs(v) > GUIDE.bend ? Math.sign(v) : 0; if (t !== sg) { if (sg) close(i - 1); c0 = i; pk = 0; sg = t; } if (sg) pk = Math.max(pk, Math.abs(v)); } if (sg) close(n - 1);
}
function plan(w, P, car, t) {
  clear(); R.car = car && !!(w.traffic && w.traffic.graph); R.tx = t.x; R.tz = t.z; let ok = false;
  if (R.car) ok = planCar(w, P.x, P.z, P.veh.heading, t.x, t.z);
  if (!ok) { clear(); R.car = false; const Q = findPath(w, P.x, P.z, t.x, t.z); if (Q) { add(P.x, P.z, 0, 0); for (const q of Q) add(q[0], q[1], 0, 0); ok = true; if (R.n < 2) add(t.x, t.z + 0.1, 0, 0); } }
  R.on = ok; R.px = P.x; R.pz = P.z; return ok;
}
// 지금 자리를 길 위에서 찾는다(지나온 부분은 그리지 않는다)
function track(x, z) {
  const { X, Z, S, n } = R, s0 = R.s - GUIDE.look.back, s1 = R.s + (R.car ? GUIDE.look.car : GUIDE.look.walk); let i = R.i, b = 1e9; while (i > 0 && S[i] > s0) i--; const from = R.s;
  for (; i < n - 1 && S[i] <= s1; i++) { const ex = X[i + 1] - X[i], ez = Z[i + 1] - Z[i], L = ex * ex + ez * ez || 1e-6, u = Math.max(0, Math.min(1, ((x - X[i]) * ex + (z - Z[i]) * ez) / L)), qx = X[i] + ex * u, qz = Z[i] + ez * u, s = S[i] + Math.sqrt(L) * u; if (s < s0 || s > s1) continue; const d = hyp(x - qx, z - qz), c = d + Math.abs(s - from) * 0.02; if (c < b) { b = c; R.i = i; R.s = s; R.off = d; R.px = qx; R.pz = qz; } }
}

// ── 매 프레임 ──────────────────────────────────────────────────────────
let last = -9, bad = 0, me = null, big = false, runs = 0;
HOOKS.late.push((dt, w, P) => {
  me = P; const t = ctx.goal && ctx.goal.world === w.key ? ctx.goal : w.acts[0], v = P.veh, car = !!v && (v.kind === 'car' || v.kind === 'bus'); if (!t) { if (R.on) clear(); nav.on = false; tell(null); return; }
  const now = ctx.clock, moved = hyp(t.x - R.tx, t.z - R.tz), fresh = R.wk !== w.key || R.cr !== car || moved > GUIDE.goal.hard; if (R.on && !fresh) track(P.x, P.z);
  const wrong = R.on && R.car && !R.ut && v && R.i < R.w && v.speed > 3 && Math.cos(v.heading - R.H[R.i]) < -0.3; bad = wrong ? bad + dt : 0;
  const lost = !R.on ? now - last > GUIDE.retry : moved > GUIDE.goal.soft || bad > GUIDE.wrong || R.off > (!R.car ? GUIDE.off.walk : R.i >= R.w ? GUIDE.off.tail : GUIDE.off.car) || (!R.car && R.off > 1.5 && now - last > GUIDE.tidy);
  if (fresh || (lost && Math.abs(now - last) >= GUIDE.every)) { R.wk = w.key; R.cr = car; last = now; bad = 0; runs++; plan(w, P, car, t); }
  nav.on = R.on; nav.left = R.on ? R.off + R.S[R.n - 1] - R.s : hyp(t.x - P.x, t.z - P.z);
  if (R.ut && Math.abs(wrap(R.H[R.i] - v.heading)) < 1) R.ut = false; guide(car);
});

// ── 지도의 선(hud.js 가 부른다) ────────────────────────────────────────
// g 는 이미 진행 방향으로 돌려져 있다. S 지도의 크기(px), sc 1 m 의 px, cx · cz 지도 가운데의 월드 좌표
const NONE = [], DASH = [7, 5], DASHB = [9, 3];
function draw(g, S, sc, cx, cz) {
  big = S > 300; const h = S / 2, X = R.X, Z = R.Z, at = (x, z) => g.lineTo((x - cx) * sc + h, (z - cz) * sc + h), C = GUIDE.line, wide = R.car && R.i < R.w ? C.car : C.walk; g.lineJoin = 'round';
  g.beginPath(); g.moveTo((me.x - cx) * sc + h, (me.z - cz) * sc + h); at(R.px, R.pz); let i = R.i + 1;
  if (R.car && R.i < R.w) { for (; i <= R.w; i++) at(X[i], Z[i]); g.lineCap = 'round'; g.strokeStyle = C.dark; g.lineWidth = wide + C.edge; g.stroke(); g.strokeStyle = C.pink; g.lineWidth = wide; g.stroke(); g.lineCap = 'butt'; g.beginPath(); g.moveTo((X[R.w] - cx) * sc + h, (Z[R.w] - cz) * sc + h); }
  for (; i < R.n; i++) at(X[i], Z[i]); const o = R.car && R.i < R.w ? 0 : (R.s - R.off) * sc;                    // 점선의 무늬는 길에 붙어 있다(걸어도 흐르지 않는다)
  g.setLineDash(DASHB); g.lineDashOffset = o + 1; g.strokeStyle = C.dark; g.lineWidth = C.walk + C.edge; g.stroke(); g.setLineDash(DASH); g.lineDashOffset = o; g.strokeStyle = C.pink; g.lineWidth = C.walk; g.stroke(); g.setLineDash(NONE); g.lineDashOffset = 0; g.lineJoin = 'miter';
}

// ── 회전 안내(차를 탔을 때만, 지도 바로 위) ────────────────────────────
const NAME = { right: '우회전', left: '좌회전', uturn: '유턴', goal: '목적지' };
const ICON = { right: 'M6 21v-9a4 4 0 0 1 4-4h9M14.5 3.5 19 8l-4.5 4.5', left: 'M18 21v-9a4 4 0 0 0-4-4H5M9.5 3.5 5 8l4.5 4.5', uturn: 'M17.5 21V9.5a5 5 0 0 0-10 0v7M3.2 12.6l4.3 4.3 4.3-4.3', goal: 'M12 21.2s6.3-6.1 6.3-10.9a6.3 6.3 0 0 0-12.6 0c0 4.8 6.3 10.9 6.3 10.9zM12 10.2v.1' };
let box = null;
function mount() {
  const css = document.createElement('style'); css.textContent = `#nav-t{position:absolute;left:0;bottom:100%;margin-bottom:9px;display:none;align-items:center;gap:9px;white-space:nowrap;font-size:18px;font-weight:700;line-height:1.15;text-shadow:1px 1px 0 #120f24,-1px 1px 0 #120f24,1px -1px 0 #120f24,-1px -1px 0 #120f24,0 0 5px rgba(12,8,24,.9),0 2px 9px rgba(12,8,24,.8)}
#nav-t svg{width:36px;height:36px;flex:none;fill:none;stroke-linecap:round;stroke-linejoin:round;overflow:visible}
#nav-t .d{stroke:#120f24;stroke-width:7.2}#nav-t .p{stroke:var(--pink,#ff5d9e);stroke-width:3.6}
#nav-t b{font-size:26px}#nav-t small{display:block;font-size:14px;font-weight:600;margin-top:2px}`; document.head.append(css);
  box = document.createElement('div'); box.id = 'nav-t'; box.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="d"/><path class="p"/></svg><div><span></span><small></small></div>'; $('mapwrap').append(box);
}
// 바뀐 때에만 화면을 고친다. m = 거리(m, 0 이면 거리를 빼고 말한다), next = 이어지는 회전, wl = 내려서 걸을 거리(m)
const on = { kind: null, m: 0, next: null, wl: 0 };
function tell(kind, m = 0, next = null, wl = 0) {
  if (kind === on.kind && m === on.m && next === on.next && wl === on.wl) return; on.kind = kind; on.m = m; on.next = next; on.wl = wl; if (!box) mount(); box.style.display = kind ? 'flex' : 'none'; if (!kind) return;
  for (const p of box.querySelectorAll('path')) p.setAttribute('d', ICON[kind]); box.querySelector('span').innerHTML = m ? `<b class="num">${m} m</b> 앞 ${NAME[kind]}` : NAME[kind]; const s = box.querySelector('small'); s.textContent = next ? `이어서 ${NAME[next]}` : wl ? `내려서 ${wl} m 걷기` : ''; s.style.display = s.textContent ? '' : 'none';
}
const far = d => d < GUIDE.now ? 0 : Math.round(d / 10) * 10;
function guide(car) {
  if (!car || !R.on || !R.car || (big && innerHeight < 690)) return tell(null); if (R.ut) return tell('uturn'); const T = R.turns, end = R.S[R.w]; let i = 0; while (i < T.length && T[i].e <= R.s) i++;
  if (i < T.length) { const a = T[i], b = T[i + 1]; return tell(a.kind, far(a.s - R.s), b ? b.s - a.e < GUIDE.then ? b.kind : null : end - a.e < GUIDE.then ? 'goal' : null); }
  const wl = Math.round((R.S[R.n - 1] - Math.max(R.s, end)) / 5) * 5, d = far(end - R.s); tell('goal', d, null, !d && wl >= 10 ? wl : 0);
}
export const nav = ctx.nav = { on: false, left: 0, draw };
HOOKS.home.push(() => { clear(); R.wk = ''; nav.on = false; tell(null); });
if (TEST) window.__nav = { R, GUIDE, plan, netOf, nav, get runs() { return runs; }, get text() { return box && box.style.display !== 'none' ? box.innerText.replace(/\s*\n+\s*/g, ' / ') : ''; } };
