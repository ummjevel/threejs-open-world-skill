// crosswalk.js — 횡단보도를 건너는 사람(PED). 거리의 사람(npclife.js)이 어디로 돌아가고, 어디서 기다리고, 언제 건너는지를 정한다.
//   규칙과 신호는 signals.js 가 갖고 있다. 여기서는 그 약속(curbOf · canCross · standBy · stepOn · stepOff)만 부른다.
//   1) 길: 격자의 칸마다 걷는 값을 매기고(보도 1, 골목 차도 비싸게, 큰길 차도 더 비싸게, 횡단보도 1) 가장 싼 길을 찾는다. 그래서 횡단보도가 가까우면 그쪽으로 돌고, 너무 멀면 그대로 건넌다.
//      값은 "돌아가도 되는 거리"에서 정한다: 차도를 그냥 건너는 데 드는 웃돈 = WALKX.detour(큰길) | WALKX.alley(골목, 가는 쪽과 오는 쪽을 합쳐 두 배)
//      벽·건물·무거운 소품은 runner.js 의 격자(gridOf)를 그대로 쓴다. 돌려주는 길 = [[x, z, 표시?] …]. 표시 = { c 횡단보도(아니면 null), side 출발한 쪽, go 1 들어서는 연석 | 2 횡단보도 어귀 | 0 나오는 연석, … }
//   2) 기다리기·건너기: 사람마다 h.life.xw 하나(onCross 가 만들고 dropCross 가 지운다). 상태: come 다가간다 → wait 연석의 자리에서 기다린다 → on 건넌다
//   3) 뒷정리: 도망, 싸움, 쓰러짐, 퇴장, 목적 바뀜은 매 프레임 살펴서 놓아주고(HOOKS.update), 0.5초마다 c.on · c.wait 에 남은 이름을 지운다.
import { HOOKS, ctx, clamp, resolve, TEST } from './core.js';
import { gridOf } from './runner.js';
import { CROSS, curbOf, canCross, walkLight, stepOn, stepOff, standBy } from './signals.js';

// ── 수치 표 ────────────────────────────────────────────────────────────
export const WALKX = {
  bigLanes: 4,                     // 이 차로 수부터 큰길로 본다
  detour: 60, alley: 12,           // 횡단보도로 돌아가는 거리의 한계(m): 큰길 · 골목
  edge: 0,                         // 차도 끝에서 이만큼(m) 안쪽부터 차도로 친다
  strip: 2, verge: 2,              // 건물이 큰길에 붙어 보도가 없는 곳: 차도 끝에서 이만큼(m) 안쪽까지는 길가로 보고 걷는다 · 그 값(벽에서 먼 쪽은 두 배. 골목은 빼 둔다. 주차된 차 옆이 길가로 잡힌다)
  gap: 0.8, back: 0.85, rows: 4, most: 8,   // 기다리는 자리의 옆 간격 · 뒷줄 간격(m) · 줄 수 · 한쪽에 서는 사람 수
  swing: 1.5,                      // 차로 중심선에서 이보다 가까운 자리(m)에는 서지 않는다(우회전하는 차가 모퉁이를 스친다)
  near: 4.5, ready: 1.7,           // 연석에서 이 거리(m) 안에 오면 자리를 잡는다 · 초록불이면 멈추지 않고 들어서는 거리(m)
  react: [0.2, 0.9],               // 신호가 바뀌고 발을 떼기까지(초)
  look: [0.9, 1.5],                // 신호 없는 곳에서 좌우를 살피는 시간(초)
  hurry: 1.4,                      // 깜박이는데 아직 차도 위일 때의 걸음 배율
  see: 3, patience: 10, push: 1.4, // 횡단보도가 아닌 곳: 이 시간(초) 안에 올 차가 있으면 기다린다 · 이만큼 기다렸으면 · 이 시간까지 줄여 본다
  safe: 1.1,                       // 횡단보도에서도 이 시간(초) 안에 앞을 지날 차가 있으면 멈칫한다(신호를 어긴 차, 플레이어의 차)
  far: 12, sweep: 0.5,             // 뒷정리: 횡단보도에서 이보다 멀면(m) 지운다 · 살피는 간격(초)
  greedy: 1.12,                    // 어림 거리에 곱하는 값. 1 이면 가장 싼 길, 조금 크면 살펴보는 칸이 크게 준다
  max: 90000,                      // 길찾기에서 살펴볼 칸 수의 상한
};
const hyp = Math.hypot, D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
let seed = 20261228; const R = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };   // 공용 난수의 순서를 건드리지 않는다
const span = r => r[0] + R() * (r[1] - r[0]);
export const crossStat = { paths: 0, ms: 0, msMax: 0, via: 0, jayBig: 0, jayAlley: 0, waits: 0, walks: 0, drops: 0, swept: 0 };   // 시험·보고용

// ── 1. 걷는 값의 지도 ──────────────────────────────────────────────────
// cls: 1 보도 2 횡단보도 3 골목 차도 4 큰길 차도, id: 횡단보도 번호 또는 도로 번호, cost: 1 m 를 걷는 값
const maps = new WeakMap(), pt = { u: 0, a: 0, d: 0 };
function toRoad(r, x, z) {                                                     // 도로 중심선에서의 거리 pt.d, 부호 있는 옆 거리 pt.u(진행 방향의 오른쪽이 +. signals.js 의 n 과 같은 쪽)
  pt.d = 1e9; const P = r.P; for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], ex = b[0] - a[0], ez = b[1] - a[1], L2 = ex * ex + ez * ez || 1, t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / L2, 0, 1), dx = x - a[0] - ex * t, dz = z - a[1] - ez * t, d = hyp(dx, dz); if (d < pt.d) { pt.d = d; pt.u = (dz * ex - dx * ez) / Math.sqrt(L2) >= 0 ? d : -d; } }
  return pt;
}
export const isBig = r => (r.lanes || 0) >= WALKX.bigLanes;
export function walkMap(w) {
  let M = maps.get(w); if (M) return M; if (!w.cross || !w.traffic) return null; const G = gridOf(w), n = G.nx * G.nz, roads = [...new Set([...w.traffic.graph.lanes.map(L => L.road), ...w.cross.map(c => c.r)])].filter(Boolean);
  M = { G, roads, cls: new Uint8Array(n).fill(1), id: new Uint8Array(n), cost: new Float32Array(n).fill(1) };
  const D = new Float32Array(n).fill(1e9), OX = new Float32Array(n), OZ = new Float32Array(n), hit = [];
  roads.forEach((r, ri) => { const big = isBig(r), H = r.wd / 2, half = H - WALKX.edge, k = 1 + (big ? WALKX.detour : WALKX.alley * 2) / r.wd, P = r.P, strip = big ? WALKX.strip : 0; hit.length = 0;
    for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], x0 = Math.min(a[0], b[0]) - half, x1 = Math.max(a[0], b[0]) + half, z0 = Math.min(a[1], b[1]) - half, z1 = Math.max(a[1], b[1]) + half, ex = b[0] - a[0], ez = b[1] - a[1], L2 = ex * ex + ez * ez || 1;
      for (let j = Math.max(0, Math.ceil((z0 - G.z0) / G.c)); j <= Math.min(G.nz - 1, Math.floor((z1 - G.z0) / G.c)); j++) for (let q = Math.max(0, Math.ceil((x0 - G.x0) / G.c)); q <= Math.min(G.nx - 1, Math.floor((x1 - G.x0) / G.c)); q++) { const x = G.x0 + q * G.c, z = G.z0 + j * G.c, t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / L2, 0, 1), c = j * G.nx + q, dx = x - a[0] - ex * t, dz = z - a[1] - ez * t, d = hyp(dx, dz); if (d >= half || d >= D[c]) continue; if (D[c] === 1e9) hit.push(c); D[c] = d; OX[c] = dx / (d || 1); OZ[c] = dz / (d || 1); } }
    for (const c of hit) { const dep = H - D[c], out = H + 0.75 - D[c], side = dep < strip && G.B[cellOf(G, G.x0 + (c % G.nx) * G.c + OX[c] * out, G.z0 + ((c / G.nx) | 0) * G.c + OZ[c] * out)]; D[c] = 1e9; if (M.cls[c] === 4 && !big) continue;
      if (side) { if (M.cls[c] === 1) M.cost[c] = Math.max(M.cost[c], WALKX.verge * (dep > 1.2 ? 2 : 1)); continue; } M.cls[c] = big ? 4 : 3; M.id[c] = ri; M.cost[c] = Math.max(k, M.cost[c]); } });   // side: 건물이 차도에 붙어 보도가 없는 곳의 길가. 값을 조금만 매겨 길을 따라 걷게 한다
  w.cross.forEach((c, ci) => { const e = c.half + c.band, b = Math.max(1, c.band - 0.35); for (let j = Math.max(0, Math.floor((c.z - e - G.z0) / G.c)); j <= Math.min(G.nz - 1, Math.ceil((c.z + e - G.z0) / G.c)); j++) for (let q = Math.max(0, Math.floor((c.x - e - G.x0) / G.c)); q <= Math.min(G.nx - 1, Math.ceil((c.x + e - G.x0) / G.c)); q++) { const dx = G.x0 + q * G.c - c.x, dz = G.z0 + j * G.c - c.z, k = j * G.nx + q; if (Math.abs(dx * c.tx + dz * c.tz) < b && Math.abs(dx * c.nx + dz * c.nz) < c.half && M.cls[k] > 1 && M.roads[M.id[k]] === c.r) { M.cls[k] = 2; M.id[k] = ci; M.cost[k] = 1; } } });
  // 이어진 칸 묶음(comp): 서로 갈 수 없는 두 곳이면 찾아보지 않고 바로 안다(못 찾는 길을 끝까지 뒤지면 수십 ms 가 든다)
  const comp = M.comp = new Uint16Array(n), Q = new Int32Array(n); let id = 0; for (let k = 0; k < n; k++) { if (G.B[k] || comp[k] || id > 65000) continue; id++; let a = 0, b = 0; Q[b++] = k; comp[k] = id; while (a < b) { const q = Q[a++], i = q % G.nx, j = (q / G.nx) | 0; if (i > 0 && !G.B[q - 1] && !comp[q - 1]) { comp[q - 1] = id; Q[b++] = q - 1; } if (i < G.nx - 1 && !G.B[q + 1] && !comp[q + 1]) { comp[q + 1] = id; Q[b++] = q + 1; } if (j > 0 && !G.B[q - G.nx] && !comp[q - G.nx]) { comp[q - G.nx] = id; Q[b++] = q - G.nx; } if (j < G.nz - 1 && !G.B[q + G.nx] && !comp[q + G.nx]) { comp[q + G.nx] = id; Q[b++] = q + G.nx; } } }
  maps.set(w, M); for (const c of w.cross) for (const s of [1, -1]) slotsOf(w, c, s); return M;
}
const cellOf = (G, x, z) => clamp(Math.round((z - G.z0) / G.c), 0, G.nz - 1) * G.nx + clamp(Math.round((x - G.x0) / G.c), 0, G.nx - 1);
/** 서 있어도 되는 보도인가(벽도 차도도 아닌 칸) */
export const onWalk = (w, x, z) => { const M = walkMap(w); if (!M) return true; const k = cellOf(M.G, x, z); return !M.G.B[k] && M.cls[k] === 1; };
/** 그 자리의 바닥: 1 보도 2 횡단보도 3 골목 차도 4 큰길 차도 */
export const groundAt = (w, x, z) => { const M = walkMap(w); return M ? M.cls[cellOf(M.G, x, z)] : 1; };
function clear(M, x0, z0, x1, z1, lo, hi) { const G = M.G, n = Math.ceil(hyp(x1 - x0, z1 - z0) / (G.c * 0.45)); for (let i = 1; i <= n; i++) { const k = cellOf(G, x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n); if (G.B[k] || M.cls[k] < lo || M.cls[k] > hi) return false; } return true; }
function snap(M, x, z) {                                                       // 막힌 칸이면 6 m 안의 가장 가까운 빈칸
  const G = M.G, k0 = cellOf(G, x, z); if (!G.B[k0]) return k0; const i0 = k0 % G.nx, j0 = (k0 / G.nx) | 0; let best = -1, bd = 1e9;
  for (let r = 1; r <= 6 / G.c && best < 0; r++) for (let j = Math.max(0, j0 - r); j <= Math.min(G.nz - 1, j0 + r); j++) for (let i = Math.max(0, i0 - r); i <= Math.min(G.nx - 1, i0 + r); i++) { if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) !== r) continue; const k = j * G.nx + i; if (G.B[k]) continue; const d = hyp(i - i0, j - j0) + (M.cls[k] > 1 ? 3 : 0); if (d < bd) { bd = d; best = k; } }
  return best;
}
const HK = [], HF = [];
const push = (k, f) => { let i = HK.length; HK.push(k); HF.push(f); while (i) { const p = (i - 1) >> 1; if (HF[p] <= f) break; HK[i] = HK[p]; HF[i] = HF[p]; i = p; } HK[i] = k; HF[i] = f; };
const pop = () => { const r = HK[0], k = HK.pop(), f = HF.pop(), n = HK.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && HF[c + 1] < HF[c]) c++; if (HF[c] >= f) break; HK[i] = HK[c]; HF[i] = HF[c]; i = c; } HK[i] = k; HF[i] = f; } return r; };
/** 횡단보도를 따지는 길찾기. false = 이어지지 않은 곳(다른 방법으로 찾아도 없다), null = 못 찾음(부르는 쪽이 runner.js findPath 로 대신한다) */
//   avoid: 막힌 자리 둘레의 가벼운 물건(입간판·고깔). 격자에는 없는 것들이라 한 번 막힌 사람만 이것을 피해 다시 찾는다
export function crossPath(w, x0, z0, x1, z1, avoid) { const t0 = performance.now(), back = avoid && avoid.length ? wallUp(w, avoid) : null; let P = search(w, x0, z0, x1, z1); if (back) { for (const k of back) walkMap(w).G.B[k] = 0; if (!P) P = search(w, x0, z0, x1, z1); } const t = performance.now() - t0, S = crossStat; S.paths++; S.ms += t; S.msMax = Math.max(S.msMax, t); return P; }
function wallUp(w, props) { const G = walkMap(w).G, L = []; for (const p of props) { if (p.dead || p.y > 1.1) continue; const r = (p.hl || 0) + (p.cr || p.r || 0.25) + 0.45, i0 = Math.max(0, Math.ceil((p.x - r - G.x0) / G.c)), i1 = Math.min(G.nx - 1, Math.floor((p.x + r - G.x0) / G.c)), j0 = Math.max(0, Math.ceil((p.z - r - G.z0) / G.c)), j1 = Math.min(G.nz - 1, Math.floor((p.z + r - G.z0) / G.c)); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * G.nx + i; if (!G.B[k] && hyp(G.x0 + i * G.c - p.x, G.z0 + j * G.c - p.z) < r) { G.B[k] = 1; L.push(k); } } } return L; }
function search(w, x0, z0, x1, z1) {
  const M = walkMap(w); if (!M) return null; const G = M.G, { cls, id, cost } = M, { nx, nz, B, g, from, st } = G, a = snap(M, x0, z0), e = snap(M, x1, z1); if (a < 0 || e < 0) return null; if (M.comp[a] !== M.comp[e]) return false; const T = ++G.tick, ex = e % nx, ez = (e / nx) | 0;
  if (!B[e] && cls[e] === 1 && clear(M, x0, z0, x1, z1, 1, 1)) return [[x1, z1]];
  const hv = k => { const dx = Math.abs(k % nx - ex), dz = Math.abs(((k / nx) | 0) - ez); return (Math.max(dx, dz) + 0.4142 * Math.min(dx, dz)) * WALKX.greedy; };
  HK.length = HF.length = 0; g[a] = 0; from[a] = -1; st[a] = T; push(a, hv(a)); let n = 0, ok = false;
  while (HK.length && n < WALKX.max) { const f0 = HF[0], k = pop(); if (k === e) { ok = true; break; } const i = k % nx, j = (k / nx) | 0, g0 = g[k]; if (f0 > g0 + hv(k) + 1e-3) continue; n++;   // 더 싼 길로 이미 살펴본 칸은 건너뛴다
    for (let q8 = 0; q8 < 8; q8++) { const di = D8[q8][0], dj = D8[q8][1], u = i + di, v = j + dj; if (u < 0 || v < 0 || u >= nx || v >= nz) continue; const q = v * nx + u; if (B[q] || (di && dj && (B[j * nx + u] || B[v * nx + i]))) continue; const c = g0 + (di && dj ? 1.4142 : 1) * (cost[k] + cost[q]) * 0.5; if (st[q] === T && g[q] <= c) continue; st[q] = T; g[q] = c; from[q] = k; push(q, c + hv(q)); } }
  if (!ok) return null; const I = []; for (let k = e; k >= 0; k = from[k]) I.push(k); I.reverse(); const N = I.length, px = k => G.x0 + (k % nx) * G.c, pz = k => G.z0 + ((k / nx) | 0) * G.c, out = []; let sx = x0, sz = z0, i = 0;
  const put = (x, z, m) => { out.push(m ? [x, z, m] : [x, z]); sx = x; sz = z; };
  while (i < N) {                                                              // 바닥이 같은 토막끼리 묶고, 토막 안에서만 곧게 편다
    const c0 = cls[I[i]]; let j = i; if (c0 === 1) while (j + 1 < N && cls[I[j + 1]] === 1) j++; else if (c0 === 2) while (j + 1 < N && cls[I[j + 1]] === 2 && id[I[j + 1]] === id[I[i]]) j++; else while (j + 1 < N && cls[I[j + 1]] > 2) j++;
    const bx = i ? px(I[i - 1]) : x0, bz = i ? pz(I[i - 1]) : z0, ax = j < N - 1 ? px(I[j + 1]) : x1, az = j < N - 1 ? pz(I[j + 1]) : z1;
    if (c0 === 2) { const c = w.cross[id[I[i]]], u0 = (bx - c.x) * c.nx + (bz - c.z) * c.nz, u1 = (ax - c.x) * c.nx + (az - c.z) * c.nz, s1 = u1 > 0 ? 1 : -1, us = (x0 - c.x) * c.nx + (z0 - c.z) * c.nz, curb = i > 0 || Math.abs(us) > c.half - 0.8, side = i ? (u0 > 0 ? 1 : -1) : curb ? (us > 0 ? 1 : -1) : -s1;   // curb: 차도 끝에 서서 길을 잡았으면 연석에서 출발하는 것으로 본다(신호를 건너뛰지 않게)
      if (side !== s1 && j < N - 1) { const A = entryOf(w, c, side), E = entryOf(w, c, s1); if (curb) put(A[0], A[1], { c, r: c.r, side, go: 1 }); put(E[0], E[1], { c, r: c.r, side, go: 0 }); i = j + 1; crossStat.via++; continue; } }
    else if (c0 > 2) { const r = M.roads[id[I[(i + j) >> 1]]], s0 = Math.sign(toRoad(r, bx, bz).u) || 1, s1 = Math.sign(toRoad(r, ax, az).u) || 1;
      if (i && j < N - 1 && s0 !== s1 && hyp(ax - bx, az - bz) < r.wd * 1.7 + 3) { put(bx, bz, { c: null, r, side: s0, go: 1 }); put(ax, az, { c: null, r, side: s0, go: 0 }); i = j + 1; isBig(r) ? crossStat.jayBig++ : crossStat.jayAlley++; continue; } }
    const j1 = j + 1; if (c0 === 1) {                                         // 횡단보도와 닿은 끝의 칸은 뺀다: 연석보다 차도 쪽에 있어서, 두면 차도 끝까지 나갔다가 연석으로 되돌아온다
      const near = (k, q) => { const c = w.cross[id[q]], dx = px(k) - c.x, dz = pz(k) - c.z; return Math.abs(dx * c.nx + dz * c.nz) < c.half + 0.6 && Math.abs(dx * c.tx + dz * c.tz) < c.band + 1; };
      if (j < N - 1 && cls[I[j + 1]] === 2) while (j >= i && near(I[j], I[j1])) j--; if (i && cls[I[i - 1]] === 2) { const q = I[i - 1]; while (i <= j && near(I[i], q)) i++; } }
    const lo = c0 === 1 ? 1 : 2, hi = c0 === 1 ? 1 : 4; while (i <= j) { let b = Math.min(j, i + 60); while (b > i && !clear(M, sx, sz, px(I[b]), pz(I[b]), lo, hi)) b--; put(px(I[b]), pz(I[b])); i = b + 1; } i = j1;
  }
  if (!B[cellOf(G, x1, z1)]) { const q = out[out.length - 1]; if (q[2]) out.push([x1, z1]); else { q[0] = x1; q[1] = z1; } } else if (out[out.length - 1][2]) out.push([px(e), pz(e)]);
  // 연석 바로 앞뒤의 자잘한 꺾임을 없앤다: 앞뒤 점을 곧장 이을 수 있으면 가운데 점을 뺀다
  for (let k = 0; k < 3; k++) { let ch = false; for (let i = 0; i < out.length - 1; i++) { if (out[i][2]) continue; const p = i ? out[i - 1] : [x0, z0], q = out[i + 1]; if (clear(M, p[0], p[1], q[0], q[1], 1, 1)) { out.splice(i--, 1); ch = true; } } if (!ch) break; }
  return out;
}

// ── 2. 연석의 자리 ─────────────────────────────────────────────────────
// 횡단보도의 쪽마다 설 자리 목록: 건너는 방향의 오른쪽부터 채운다(마주 오는 무리와 갈라진다). 벽과 시설에 막힌 자리는 뺀다
const slots = new WeakMap(), _t = { x: 0, z: 0 };
const openSpot = (w, x, z) => { _t.x = x; _t.z = z; resolve(_t, 0.36, w.cols); if (hyp(_t.x - x, _t.z - z) > 0.04) return false; for (const p of w.props || []) if (!p.dead && !(p.y > 1.1) && Math.abs(p.x - x) < 3 && Math.abs(p.z - z) < 3) { const s = Math.sin(p.dir || 0), c = Math.cos(p.dir || 0), t = clamp((x - p.x) * s + (z - p.z) * c, -(p.hl || 0), p.hl || 0); if (hyp(x - p.x - s * t, z - p.z - c * t) < (p.cr || p.r || 0.25) + 0.32) return false; } return true; };
// 곧장 건널 수 있는 옆 위치 목록(0.2 m 간격). 연석의 기둥까지 비껴가는 줄이 있으면 그것만, 없으면 차도 위만 본다. 횡단보도에 걸쳐 주차된 차가 있으면 그 폭은 빠진다
const lanes = new WeakMap();
function lanesOf(w, c) {
  let A = lanes.get(c); if (A) return A; A = []; const e = c.band - 0.35; for (const m of [CROSS.back, 0.3]) if (!A.length) for (let a = -e; a <= e + 1e-6; a += 0.2) { let ok = true; for (let u = -c.half - m; u <= c.half + m && ok; u += 0.3) { _t.x = c.x + c.nx * u + c.tx * a; _t.z = c.z + c.nz * u + c.tz * a; const x = _t.x, z = _t.z; resolve(_t, 0.4, w.cols); if (hyp(_t.x - x, _t.z - z) > 0.02) ok = false; } if (ok) A.push(a); }
  lanes.set(c, A); return A;
}
function laneAt(w, c, a) { let b = clamp(a, -c.band + 0.35, c.band - 0.35), bd = 1e9; for (const q of lanesOf(w, c)) if (Math.abs(q - a) < bd) { bd = Math.abs(q - a); b = q; } return b; }
const swept = (w, x, z) => { const G = w.traffic.graph, m = WALKX.swing ** 2; for (const T of [G.lanes, G.turns]) for (const L of T) for (let i = 0; i < L.n; i++) if ((L.X[i] - x) ** 2 + (L.Z[i] - z) ** 2 < m) return true; return false; };
function slotsOf(w, c, side) {
  let S = slots.get(c); if (!S) slots.set(c, S = { 1: null, '-1': null }); if (S[side]) return S[side]; const L = S[side] = [], q = curbOf(c, side), rs = side * (c.nz * c.tx - c.nx * c.tz) >= 0 ? 1 : -1, W = WALKX, p0 = W.gap / 2 * rs, lat = []; for (const a of lanesOf(w, c).slice().sort((a, b) => Math.abs(a - p0) - Math.abs(b - p0))) if (lat.every(b => Math.abs(a - b) > W.gap - 0.05)) lat.push(a);
  const wide = []; for (let a = c.band + 0.2; a < c.band + 3; a += W.gap) wide.push(a * rs, -a * rs);                    // 너비 안에 자리가 모자라면 바로 옆에도 선다
  const fill = (lat, strict) => { for (let r = 0; r < W.rows; r++) for (const a of lat) { if (L.length >= W.most) return; const o = r * W.back, x = q[0] + c.nx * side * o + c.tx * a, z = q[1] + c.nz * side * o + c.tz * a; if (onWalk(w, x, z) && openSpot(w, x, z) && !(strict && swept(w, x, z)) && L.every(s => hyp(s.x - x, s.z - z) > 0.7)) L.push({ x, z, a, who: null }); } };
  fill(lat, true); if (L.length < 3) fill(wide, true); if (L.length < 3) fill(lat.length ? lat : [p0], false); return L;
}
function entryOf(w, c, side) { const q = curbOf(c, side), a = laneAt(w, c, 0); return [q[0] + c.tx * a, q[1] + c.tz * a]; }

// ── 3. 차가 오는가 ─────────────────────────────────────────────────────
// (x, z) 에서 (dx, dz) 쪽으로 len m 걷는 길을 sec 초 안에 지나갈 차. 차의 앞길과 걷는 길을 직선으로 보고 만나는 점까지의 시간을 잰다. 정지선에 서는 중인 차와 이 횡단보도에 양보하는 차는 뺀다
function carSoon(w, x, z, dx, dz, len, sec, c, vmin = 0.6) {
  for (const o of w.vehicles) { const vx = o.vx || 0, vz = o.vz || 0, sp = hyp(vx, vz); if (sp < vmin) continue; const rx = x - o.x, rz = z - o.z; if (rx > 60 || rx < -60 || rz > 60 || rz < -60) continue; const a = o.ai; if (a && (a.red || (c && a.yl === c))) continue;
    const ux = vx / sp, uz = vz / sp, det = ux * dz - uz * dx; if (Math.abs(det) < 0.2) continue; const s = (rx * dz - rz * dx) / det, q = (rx * uz - rz * ux) / det, hl = (o.hl || 2) + (o.cr || 0.9), m = (o.cr || 0.9) + 0.5; if (s < -hl || q < -m || q > len + m) continue; if ((s - hl) / sp < sec) return o; }
  return null;
}
// 신호가 없는 곳에서 볼 쪽: 가장 가까이 다가오는 차, 없으면 왼쪽을 먼저 보고 오른쪽을 본다(가까운 차로의 차는 왼쪽에서 온다)
function lookAt(w, h, X, dt) {
  X.lt = (X.lt || 0) + dt; let b = null, bd = 32; for (const o of w.vehicles) { const dx = o.x - h.x, dz = o.z - h.z, d = hyp(dx, dz); if (d < bd && (o.vx || 0) * dx + (o.vz || 0) * dz < -0.8 * d) { bd = d; b = o; } }
  const k = X.lt < 0.8 ? 1 : -1; X.look.x = b ? b.x : h.x + X.dz * k * 9 + X.dx * 3; X.look.z = b ? b.z : h.z - X.dx * k * 9 + X.dz * 3;
}

// ── 4. 한 사람의 건너기 ────────────────────────────────────────────────
const active = new Set(), OUT = { hold: false, x: 0, z: 0, th: 0, v: 0 };
export const crossing = () => active;
/** 놓아준다. 사라질 때, 도망갈 때, 맞았을 때, 목적이 바뀌었을 때 부른다(여러 번 불러도 된다) */
export function dropCross(h) { const L = h.life, X = L && L.xw; if (!X) return; if (X.c) stepOff(X.c, h); if (X.slot && X.slot.who === h) X.slot.who = null; L.xw = null; active.delete(h); }
function begin(h, L, m, A, E, st) {
  const d = hyp(E[0] - A[0], E[1] - A[1]) || 1, X = L.xw = { path: L.path, c: m.c, r: m.r, side: m.side, st, slot: null, dx: (E[0] - A[0]) / d, dz: (E[1] - A[1]) / d, len: d, x: A[0], z: A[1], go: 0, t: 0, lt: 0, still: 0, pause: 0, stay: false, mv: null, look: { x: 0, z: 0 }, eyes: false }; if (m.c) { X.dx = -m.c.nx * m.side; X.dz = -m.c.nz * m.side; } active.add(h); return X;
}
/** 걷는 중(L.st === 'go')에 매 프레임 부른다. null = 평소대로 걷는다. 아니면 OUT: hold 면 (x, z) 에 가서 th 를 보고 선다, 아니면 속도 v 로 L.path[L.pi] 를 향해 걷는다 */
export function onCross(w, h, L, dt, v) {
  const P = L.path; let X = L.xw, t = P[L.pi], m = t[2]; if (X && X.path !== P) { dropCross(h); X = null; }
  if (!X) { if (!m) return null; const nx = P[L.pi + 1];
    if (!m.go) {                                                               // 건너는 도중에 놓였다가 돌아왔거나 차도 위에서 길을 잡았다: 남은 길을 마저 건넌다
      const c = m.c, u = c ? ((h.x - c.x) * c.nx + (h.z - c.z) * c.nz) * m.side : 0; if (!c || u < -c.half - 0.2 || !nx) { if (nx && hyp(t[0] - h.x, t[1] - h.z) < 0.8) L.pi++; return null; }
      if (u > c.half - 0.4) { const q = entryOf(w, c, m.side); P.splice(L.pi, 0, [q[0], q[1], { c, r: m.r, side: m.side, go: 1 }]); return null; }   // 들어서기 전에 놓였다: 연석에서 다시 기다린다
      X = begin(h, L, m, [h.x, h.z], t, 'on'); { const a = laneAt(w, c, (h.x - c.x) * c.tx + (h.z - c.z) * c.tz), e = c.half + CROSS.back; t[0] = c.x - c.nx * m.side * e + c.tx * a; t[1] = c.z - c.nz * m.side * e + c.tz * a; } stepOn(c, h, m.side); }
    else { if (!nx || hyp(t[0] - h.x, t[1] - h.z) > WALKX.near) return null; X = begin(h, L, m, t, nx, 'come');
      if (m.c) { for (const s of slotsOf(w, m.c, m.side)) if (!s.who) { s.who = h; X.slot = s; X.x = s.x; X.z = s.z; break; } } else { let n = 0; for (const o of active) if (o !== h && o.life.xw && !o.life.xw.c && o.life.xw.st !== 'on' && hyp(o.life.xw.x - X.x, o.life.xw.z - X.z) < 0.7) n++; if (n) { const k = (n % 2 ? 1 : -1) * Math.ceil(n / 2) * WALKX.gap, x = X.x - X.dz * k, z = X.z + X.dx * k; if (onWalk(w, x, z)) { X.x = x; X.z = z; } } } } }
  const c = X.c, W = WALKX; X.t += dt;
  if (X.st !== 'on') {
    const d = hyp(X.x - h.x, X.z - h.z), at = d < 0.35 || X.stay || X.st === 'wait', back = c ? ((h.x - c.x) * c.nx + (h.z - c.z) * c.nz) * X.side - c.half : d; if (at && X.st === 'come') { X.st = 'wait'; X.t = 0; X.go = span(c && c.sig ? W.react : W.look); X.eyes = !(c && c.sig); X.lt = 0; if (c) standBy(c, h, X.side); crossStat.waits++; }
    let ok = false; if (at || (c && c.sig && back < W.ready)) { if (c) ok = canCross(w, c, X.side, Math.max(0.9, v)) && !carSoon(w, h.x, h.z, X.dx, X.dz, c.half * 2 + 1, W.safe, c, 2); else ok = !carSoon(w, X.x, X.z, X.dx, X.dz, X.len, X.t > W.patience ? W.push : isBig(X.r) ? X.len / Math.max(0.9, v) + 1 : W.see, null); }
    if (X.eyes) lookAt(w, h, X, dt); if (X.st === 'wait' && (ok || X.eyes)) X.go -= dt;                              // 신호가 없는 곳에서는 살피는 시간이 먼저 흐른다
    if (ok && (X.st === 'come' || X.go <= 0)) { const E = P[L.pi + 1]; const a = c ? laneAt(w, c, (h.x - c.x) * c.tx + (h.z - c.z) * c.tz) : 0; if (c) { const e = c.half + CROSS.back; E[0] = c.x - c.nx * X.side * e + c.tx * a; E[1] = c.z - c.nz * X.side * e + c.tz * a; stepOn(c, h, X.side);
        if (Math.abs((h.x - c.x) * c.tx + (h.z - c.z) * c.tz - a) > 0.35) { const g = c.half + 0.35; P.splice(L.pi + 1, 0, [c.x + c.nx * X.side * g + c.tx * a, c.z + c.nz * X.side * g + c.tz * a, { c, r: X.r, side: X.side, go: 2 }]); } } if (X.slot) { if (X.slot.who === h) X.slot.who = null; X.slot = null; } X.st = 'on'; X.t = 0; L.pi++; crossStat.walks++; }
    else { OUT.hold = true; OUT.x = X.x; OUT.z = X.z; OUT.th = Math.atan2(X.dx, X.dz); OUT.v = v; return OUT; }
  }
  // 건너는 중: 곧장 걷는다. 깜박이면 서두르고, 코앞으로 차가 지나가면 멈칫한다
  if (P[L.pi][2] && P[L.pi][2].go === 2 && (hyp(P[L.pi][0] - h.x, P[L.pi][1] - h.z) < 0.45 || X.t > 5)) L.pi++;                           // go 2 = 횡단보도 어귀. 너비 밖에 서 있던 사람이 먼저 지난다
  const u = c ? ((h.x - c.x) * c.nx + (h.z - c.z) * c.nz) * X.side : 0, out = c ? u < -c.half - 0.25 : hyp(P[L.pi][0] - h.x, P[L.pi][1] - h.z) < 0.7;
  if (X.eyes) { if (X.t < 1.4) lookAt(w, h, X, dt); else X.eyes = false; }
  if (out) { dropCross(h); if (L.pi < P.length - 1) L.pi++; return null; }
  OUT.hold = false; OUT.v = v; if (c && c.sig && u < c.half && walkLight(c) !== 'walk') OUT.v = v * W.hurry;
  if (carSoon(w, h.x, h.z, X.dx, X.dz, 1.3, W.safe, c, 1.5) && X.pause < 4) { X.pause += dt; OUT.v = 0; } else if (X.pause > 0 && OUT.v) X.pause = Math.max(0, X.pause - dt * 0.5);
  return OUT;
}

// ── 5. 강변으로 건너가는 산책 ──────────────────────────────────────────
// 신호가 있는 큰길의 건너편(하천 쪽)에는 가게 문이 없어서 건너는 사람이 저절로 생기지 않는다. 플레이어가 가까우면 산책하는 사람의 목적지를 건너편 보도로 준다
export const PARK = { near: 60, want: 4, out: [4, 15], lat: [3, 24], stay: [8, 18], from: 130 };   // 플레이어와의 거리(m), 그 횡단보도를 건너려는 사람 수, 건너편 연석에서 떨어진 거리·옆 거리(m), 서서 쉬는 시간(초), 데려올 사람의 거리(m)
const farSide = new WeakMap();
function sideOf(w, c, doors) { let s = farSide.get(c); if (s === undefined) { const n = [0, 0]; for (const d of doors) if (hyp(d.px - c.x, d.pz - c.z) < 220) n[(d.px - c.x) * c.nx + (d.pz - c.z) * c.nz > 0 ? 0 : 1]++; s = n[0] && !n[1] ? -1 : n[1] && !n[0] ? 1 : 0; farSide.set(c, s); } return s; }
/** 건너갈 사람이 모자란 횡단보도와 건너편의 자리 { c, x, z, th }. 모자라지 않으면 null. people = 거리의 사람, doors = 문 */
export function parkTrip(w, player, people, doors) {
  for (const c of w.cross || []) { if (!c.sig || !isBig(c.r) || hyp(c.x - player.x, c.z - player.z) > PARK.near) continue; const s = sideOf(w, c, doors); if (!s) continue;
    let n = 0; for (const h of people) { const L = h.life, P = L.path; if (!L.on) continue; if (L.goal && L.goal.park === c && L.goal.fresh) { n++; continue; } if (P) for (let i = L.pi; i < P.length; i++) if (P[i][2] && P[i][2].c === c) { n++; break; } } if (n >= PARK.want) continue;
    for (let k = 0; k < 12; k++) { const o = c.half + span(PARK.out), a = span(PARK.lat) * (R() < 0.5 ? 1 : -1), x = c.x + c.nx * s * o + c.tx * a, z = c.z + c.nz * s * o + c.tz * a; if (x < w.b.x0 + 4 || x > w.b.x1 - 4 || z < w.b.z0 + 4 || z > w.b.z1 - 4 || !onWalk(w, x, z) || !openSpot(w, x, z) || people.some(h => h.life.on && h.life.goal && hyp(h.life.goal.x - x, h.life.goal.z - z) < 1.6)) continue; return { c, x, z, th: Math.atan2(c.nx * s, c.nz * s) + (R() - 0.5) * 0.8 }; } }
  return null;
}
export const parkStay = () => span(PARK.stay);

// ── 6. 뒷정리 ──────────────────────────────────────────────────────────
let sweepT = 0;
HOOKS.update.push((dt, w) => {
  if (!w.cross || dt <= 0) return; if (!maps.has(w) && w.key === 'osm') walkMap(w);                                  // 첫 프레임에 한 번 만든다
  for (const h of active) { const L = h.life, X = L && L.xw; if (!X) { active.delete(h); continue; } if (!L.on || h.k || h.fight || h.react || h.stag || X.path !== L.path || ctx.clock - L.last > 0.3) { crossStat.drops++; dropCross(h); } }
  if ((sweepT -= dt) > 0) return; sweepT = WALKX.sweep;
  for (const c of w.cross) { if (c.on.size) for (const h of c.on.keys()) if (gone(c, h)) { crossStat.swept++; stepOff(c, h); } if (c.wait.size) for (const h of c.wait.keys()) if (gone(c, h)) { crossStat.swept++; stepOff(c, h); } }
});
const gone = (c, h) => !h.life || !h.life.on || hyp(h.x - c.x, h.z - c.z) > WALKX.far + c.half || !h.life.xw || h.life.xw.c !== c;
if (TEST) window.__xw = { WALKX, crossStat, walkMap, crossPath, slotsOf, lanesOf, onWalk, groundAt, PARK, parkTrip, isBig, crossing, dropCross, carSoon };
