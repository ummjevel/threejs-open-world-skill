// signals.js — 신호등과 횡단보도의 규칙. 차(traffic.js)와 사람(npclife.js)이 같은 답을 얻는다. 등을 그리는 일도 여기서 한다.
//   자리: 실제 지도(OSM)의 신호등 점(osmdata.js SIGNALS). 신호 주기는 공개된 자료가 없어서 지어낸 값이다(SIG).
//   w.cross  횡단보도 목록(osm_ground.js 가 만든다). 한 개 = { id, x, z 가운데, tx, tz 길 방향, nx, nz 건너는 방향, half 차도 반폭, band 폭의 절반(길 방향), sig 신호(없으면 null), ax 길의 신호 축, on 건너는 사람(Map: 사람 → 출발한 쪽), wait 기다리는 사람(Map) }
//   w.lines  정지선 목록 { x, z, r 도로, dir, c 그 앞의 횡단보도 }. buildSignals 가 차로마다 L.marks 로 옮긴다
//   사람 쪽 약속(보행자 모듈이 쓰는 함수):
//     nearCross(w, x, z, r)     가까운 횡단보도(없으면 null). r = 찾는 거리(m)
//     curbOf(c, side)           기다리는 자리 [x, z]. side = +1 | −1 (nx, nz 쪽이 +). 차도 끝에서 CROSS.back m 뒤
//     canCross(w, c, side, v)   지금 걷기 시작해도 되는가. v = 걷는 속도(m/s). 신호가 있으면 남은 시간으로, 없으면 다가오는 차의 도착 시간으로 정한다
//     walkLight(c)              'walk' | 'blink' | 'stop' | null(신호 없음)
//     stepOn(c, h, side) · stepOff(c, h)   건너기 시작 · 끝. 사이에는 차가 정지선에 선다. 반드시 짝을 맞춘다(사라질 때도 stepOff)
//     standBy(c, h, side) · standOff(c, h)   연석에서 기다리기 시작 · 끝. 신호가 없는 곳에서는 기다리는 사람을 보고 차가 선다
import { THREE, HOOKS, ctx, getHour, TEST } from './core.js';
import { SIGNALS } from './osmdata.js';
import { LENS } from './vehmodels.js';
import { breakable } from './breakables.js';

// ── 수치 표 ────────────────────────────────────────────────────────────
export const SIG = {
  yellow: 3, allRed: 1.6,                          // 노란불, 모두 빨간불(초)
  green: { junction: [22, 20], mid: [30, 15] },    // 축마다 초록(초). 단일 횡단보도의 둘째 축 = 보행
  speed: 1.15,                                     // 보행 신호 시간을 정하는 걸음(m/s). 길이가 이 시간보다 길면 초록을 늘린다
  wave: 11,                                        // 옆 신호와 어긋나는 시간 = 거리 ÷ 이 속도(m/s)
  reach: 34,                                       // 신호 점에서 이 거리(m) 안의 교차점을 한 교차로로 묶는다
  turnStop: 1.3,                                   // 빨간불 우회전: 멈췄다가 가기까지(초)
  day: 1.5, night: 2.3,                            // 켜진 등의 밝기
};
export const CROSS = { back: 0.9, side: 1.9, safe: 1.6, seeCar: 60, yieldMax: 14 };   // 연석에서 물러선 거리, 차로 중심에서 옆으로 이만큼 안의 사람 앞에서 선다, 신호 없는 곳에서 더 두는 시간(초), 살피는 거리(m), 서 있는 사람 때문에 차가 기다리는 최대 시간(초)

const hyp = Math.hypot, wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// ── 교차로 만들기 ──────────────────────────────────────────────────────
// graph = traffic.js buildGraph 의 결과. 차로마다 L.marks = [{ s 정지할 자리(앞범퍼), c 횡단보도, q 횡단보도에서 이 차로의 옆 위치, J, ax, id }] 를 단다
export function buildSignals(w, graph) {
  const S = w.signals = { J: [], poles: [], heads: [], t: 0, lum: SIG.day, off: false, nb: -1 }; let id = 0;
  for (const [x, z] of SIGNALS.nodes) {
    const N = graph.nodes.filter(n => n.roads.size > 1 && hyp(n.p[0] - x, n.p[1] - z) < SIG.reach); if (!N.length) continue;
    const set = new Set(N), app = graph.lanes.filter(L => set.has(L.b) && !set.has(L.a)); if (!app.length) continue;
    const big = app.reduce((a, L) => L.road.wd > a.road.wd ? L : a), th = big.T[big.n - 1], J = { x, z, mid: false, th, N: set, app: [], ph: 0, st: 0, cross: [] };
    for (const L of app) { const ax = Math.abs(Math.cos(wrap(L.T[L.n - 1] - th))) > 0.7 ? 0 : 1; J.app.push({ L, ax }); L.sigJ = J; L.sigAx = ax; } S.J.push(J);
  }
  for (const c of w.cross) if (c.mid) { const J = { x: c.x, z: c.z, mid: true, th: Math.atan2(c.tx, c.tz), N: new Set(), app: [], ph: 0, st: 0, cross: [c] }; c.sig = J; c.ax = 0; S.J.push(J); }
  for (const c of w.cross) if (!c.sig) { const J = S.J.find(J => !J.mid && hyp(J.x - c.x, J.z - c.z) < SIG.reach + 6 && [...J.N].some(n => n.roads.has(c.r) && hyp(n.p[0] - c.x, n.p[1] - c.z) < 26)); if (J) { c.sig = J; c.ax = Math.abs(Math.cos(wrap(Math.atan2(c.tx, c.tz) - J.th))) > 0.7 ? 0 : 1; J.cross.push(c); } }
  for (const J of S.J) {                                                        // 초록 길이: 다른 축의 길을 건너는 사람이 끝까지 갈 수 있게
    const need = ax => Math.max(0, ...J.cross.filter(c => c.ax === ax).map(c => (c.half * 2 + CROSS.back * 2) / SIG.speed + 6)), g = J.mid ? SIG.green.mid : SIG.green.junction;
    J.g = [Math.max(g[0], J.mid ? 0 : need(1)), Math.max(g[1], need(0))]; J.cycle = J.g[0] + J.g[1] + 2 * (SIG.yellow + SIG.allRed); J.off = (hyp(J.x, J.z) / SIG.wave) % J.cycle;
  }
  for (const L of graph.lanes) { L.marks = [];
    for (const c of w.cross) { if (c.r !== L.road) continue; const at = along(L, c.x, c.z, c.tx, c.tz, c.half + 2); if (at == null) continue;
      const ln = w.lines.find(l => l.c === c && l.dir === L.dir), i = Math.min(L.n - 1, Math.round(at / L.st)), q = (L.X[i] - c.x) * c.nx + (L.Z[i] - c.z) * c.nz, s0 = ln ? along(L, ln.x, ln.z, c.tx, c.tz, c.half + 4) : null, J = c.sig && (c.sig.mid || L.sigJ === c.sig) && ln ? c.sig : null;
      L.marks.push({ id: id++, s: Math.max(0.5, (s0 ?? at - c.band - 1.2) - 0.5), c, q, J, ax: J ? c.ax : 0, end: at + c.band + 0.5 }); }
    if (L.sigJ && !L.marks.some(m => m.J)) L.marks.push({ id: id++, s: Math.max(0.5, L.len - 0.6), c: null, q: 0, J: L.sigJ, ax: L.sigAx, end: L.len });   // 횡단보도를 그리지 않은 진입로는 차로 끝에 선다
    L.marks.sort((a, b) => a.s - b.s); }
  tickSignals(w, 0);
  return S;
}
// 차로 L 을 따라가다 (x, z) 를 지나는 거리(m). 길 방향(tx, tz)으로 0 이 되는 자리를 찾는다. 옆으로 far 넘게 떨어졌으면 null
function along(L, x, z, tx, tz, far) {
  let p = null; for (let i = 0; i < L.n; i++) { const a = (L.X[i] - x) * tx + (L.Z[i] - z) * tz; if (p !== null && (p <= 0) !== (a <= 0)) { const u = p / (p - a), px = L.X[i - 1] + (L.X[i] - L.X[i - 1]) * u, pz = L.Z[i - 1] + (L.Z[i] - L.Z[i - 1]) * u; if (hyp(px - x, pz - z) < far) return (i - 1 + u) * L.st; } p = a; }
  return null;
}

// ── 신호 상태 ──────────────────────────────────────────────────────────
// 한 주기 = 축 0 초록 → 노랑 → 모두 빨강 → 축 1 초록 → 노랑 → 모두 빨강. J.st: 0 축0초록 1 축0노랑 2 빨강 3 축1초록 4 축1노랑 5 빨강, J.left = 이 상태의 남은 시간
export function tickSignals(w, dt) {
  const S = w.signals; if (!S) return; S.t += dt; let ch = false;
  for (const J of S.J) { let t = (S.t + J.off) % J.cycle, k = 0; const D = J.D || (J.D = [J.g[0], SIG.yellow, SIG.allRed, J.g[1], SIG.yellow, SIG.allRed]); while (k < 5 && t >= D[k]) t -= D[k++]; J.left = D[k] - t; const b = k === 0 || k === 3 ? J.left < blinkTime(J, k === 0 ? 1 : 0) : false; if (J.st !== k || J.bl !== b) { J.st = k; J.bl = b; J.ch = ch = true; } }
  if (ch) S.dirty = true;
}
const blinkTime = (J, ax) => { const B = J.B || (J.B = [0, 1].map(a => Math.max(5, ...J.cross.filter(c => c.ax === a).map(c => (c.half * 2) / SIG.speed)))); return B[ax]; };
/** 축 ax 로 달리는 차의 등: 'g' | 'y' | 'r' */
export const carLight = (J, ax) => J.st === ax * 3 ? 'g' : J.st === ax * 3 + 1 ? 'y' : 'r';
/** 횡단보도 c 의 보행 등. 그 길의 차가 빨간불이고 다른 축이 초록일 때 걷는다 */
export const walkLight = c => { const J = c.sig; if (!J) return null; if (J.st !== (1 - c.ax) * 3) return 'stop'; return J.bl ? 'blink' : 'walk'; };

// ── 세우기와 등 ────────────────────────────────────────────────────────
// 차의 신호등은 교차로 건너편 오른쪽에 선다(정지선에 선 운전자가 본다). 보행 신호등은 횡단보도 양 끝에서 맞은편을 본다. help = osm_props.js 의 자리 검사 { edge, hits, inMap }
export function placeSignals(w, { edge, hits, zone }) {
  const S = w.signals; if (!S || !S.J.length) return; const near = (x, z, m) => x > w.b.x0 - m && x < w.b.x1 + m && z > w.b.z0 - m && z < w.b.z1 + m, car = [], ped = [];
  for (const J of S.J) {
    const A = [];                                                               // 들어오는 길마다 하나: [길 가운데의 점, 방향, 차도 반폭, 축, 살피기 시작할 거리]
    if (J.mid) { const c = J.cross[0]; for (const d of [1, -1]) if (d > 0 || !c.r.one) A.push([c.x, c.z, c.tx * d, c.tz * d, c.half, 0, c.band + 1]); }
    else for (const { L, ax } of J.app) if (L.k === 0) { const t = L.T[L.n - 1], n = L.b.p; A.push([n[0], n[1], Math.sin(t), Math.cos(t), L.road.wd / 2, ax, 4]); }
    for (const [cx, cz, hx, hz, half, ax, D0] of A) { const rx = -hz, rz = hx; let hit = null;
      for (let d = D0; d < D0 + 26 && !hit; d += 0.7) for (const o of [1.1, 1.8, 2.6]) { const x = cx + hx * d + rx * (half + o), z = cz + hz * d + rz * (half + o); if (edge(x, z) > 0.75 && !zone(x, z, 0.25) && !hits(x, z, 0, 0.2, 0, 0.1)) { hit = [x, z]; break; } }
      if (hit && near(hit[0], hit[1], 42)) { car.push([hit[0], hit[1], Math.atan2(-hz, hx)]); S.poles.push({ J, ax }); } }
    for (const c of J.cross) for (const s of [1, -1]) { let hit = null; for (const e of [c.band + 0.5, -c.band - 0.5, c.band + 1.2, -c.band - 1.2]) { const x = c.x + c.nx * s * (c.half + 0.75) + c.tx * e, z = c.z + c.nz * s * (c.half + 0.75) + c.tz * e; if (edge(x, z) > 0.4 && !hits(x, z, 0, 0.1, 0, 0.05)) { hit = [x, z]; break; } }
      if (hit && near(hit[0], hit[1], 42)) { ped.push([hit[0], hit[1], Math.atan2(-c.nx * s, -c.nz * s)]); S.heads.push({ c }); } }
  }
  const n0 = (w.breaks || []).length; breakable(w, 'signal_r', car); breakable(w, 'pedsig', ped); const B = (w.breaks || []).slice(n0); let i = 0; for (const p of S.poles) p.rec = B[i++]; for (const p of S.heads) p.rec = B[i++];
  // 켜진 등: 등마다 원판 하나. 색은 인스턴스 색, 자리는 상태에 따라 옮긴다(그리기 호출 2번)
  const mat = () => new THREE.MeshBasicMaterial({ fog: true, toneMapped: true }), lamp = S.lamp = new THREE.InstancedMesh(new THREE.CircleGeometry(LENS.r, 18).rotateY(-Math.PI / 2), mat(), Math.max(1, S.poles.length)), man = S.man = new THREE.InstancedMesh(manGeo(S.heads.length), manMat(), Math.max(1, S.heads.length));
  for (const m of [lamp, man]) { m.userData.noShadow = m.userData.dynamic = true; m.castShadow = m.receiveShadow = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.setColorAt(0, _c.set(0)); w.group.add(m); } lamp.name = 'signalLamp'; man.name = 'signalMan'; S.dirty = true; lampsOut(w); lamp.computeBoundingSphere(); man.computeBoundingSphere();
}
const _c = new THREE.Color(), _o = new THREE.Object3D(), _z = new THREE.Matrix4().makeScale(0, 0, 0), LIT = { r: [1, .1, .06], y: [1, .62, .08], g: [.08, .95, .5] };
function manGeo(n) { const g = new THREE.PlaneGeometry(LENS.ped.s, LENS.ped.s); g.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, n)), 1)); return g; }
function manMat() {                                                             // 선 사람 · 걷는 사람 그림(직접 그린 단순한 도형). 왼쪽 칸 = 선 사람
  const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 128, 64); g.strokeStyle = g.fillStyle = '#fff'; g.lineCap = g.lineJoin = 'round'; const dot = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }, ln = (w, ...p) => { g.lineWidth = w; g.beginPath(); p.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.stroke(); };
  dot(32, 11, 6); ln(13, [32, 26], [32, 36]); ln(5, [23, 24], [22, 40]); ln(5, [41, 24], [42, 40]); ln(6, [28, 40], [28, 58]); ln(6, [36, 40], [36, 58]);
  dot(98, 11, 6); ln(11, [97, 25], [95, 37]); ln(5, [95, 23], [84, 31], [80, 39]); ln(5, [99, 23], [108, 32], [114, 33]); ln(6, [94, 39], [88, 48], [79, 57]); ln(6, [97, 39], [105, 47], [106, 58]);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.MeshBasicMaterial({ map: t }); m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aCell;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv.x = vMapUv.x * 0.5 + aCell * 0.5;'); }; m.customProgramCacheKey = () => 'pedman'; return m;
}
function lampsOut(w) {                                                          // 상태가 바뀐 프레임에만 등의 자리와 색을 고친다
  const S = w.signals, k = S.lum; if (!S.lamp) return; const alive = p => p.rec && w.breaks.includes(p.rec);
  S.poles.forEach((p, i) => { const l = carLight(p.J, p.ax), r = p.rec; if (!alive(p)) { S.lamp.setMatrixAt(i, _z); return; } const s = Math.sin(r.ry), c = Math.cos(r.ry), z = LENS.z[l === 'r' ? 0 : l === 'y' ? 1 : 2]; _o.position.set(r.x + LENS.x * c + z * s, LENS.y, r.z - LENS.x * s + z * c); _o.rotation.set(0, r.ry, 0); _o.scale.set(1, 1, 1); _o.updateMatrix(); S.lamp.setMatrixAt(i, _o.matrix); const q = LIT[l]; S.lamp.setColorAt(i, _c.setRGB(q[0] * k, q[1] * k, q[2] * k)); });
  const A = S.man.geometry.attributes.aCell; S.heads.forEach((p, i) => { const l = walkLight(p.c), r = p.rec, go = l !== 'stop'; if (!alive(p) || (l === 'blink' && S.off)) { S.man.setMatrixAt(i, _z); return; } const s = Math.sin(r.ry), c = Math.cos(r.ry), z = LENS.ped.z; _o.position.set(r.x + z * s, LENS.ped.y[go ? 1 : 0], r.z + z * c); _o.rotation.set(0, r.ry, 0); _o.scale.set(1, 1, 1); _o.updateMatrix(); S.man.setMatrixAt(i, _o.matrix); const q = LIT[go ? 'g' : 'r']; S.man.setColorAt(i, _c.setRGB(q[0] * k, q[1] * k, q[2] * k)); A.setX(i, go ? 1 : 0); });
  A.needsUpdate = S.lamp.instanceMatrix.needsUpdate = S.man.instanceMatrix.needsUpdate = S.lamp.instanceColor.needsUpdate = S.man.instanceColor.needsUpdate = true; S.dirty = false;
}

// ── 사람 쪽 약속 ───────────────────────────────────────────────────────
export function nearCross(w, x, z, r = 30) { let b = null, bd = r; for (const c of w.cross || []) { const d = hyp(c.x - x, c.z - z); if (d < bd) { bd = d; b = c; } } return b; }
export const curbOf = (c, side) => [c.x + c.nx * side * (c.half + CROSS.back), c.z + c.nz * side * (c.half + CROSS.back)];
export function stepOn(c, h, side) { c.wait.delete(h); c.on.set(h, side); }
export function stepOff(c, h) { c.on.delete(h); c.wait.delete(h); }
export function standBy(c, h, side) { if (!c.wait.has(h)) c.wait.set(h, side); }
export const standOff = (c, h) => { c.wait.delete(h); };
export function canCross(w, c, side, v = 1.3) {
  const need = (c.half * 2 + CROSS.back) / Math.max(0.6, v); if (c.sig) return walkLight(c) === 'walk' || (walkLight(c) === 'blink' && c.sig.left > need + 1.5);
  for (const o of w.vehicles) { const dx = c.x - o.x, dz = c.z - o.z, d = hyp(dx, dz); if (d > CROSS.seeCar) continue; const sp = hyp(o.vx || 0, o.vz || 0); if (d < c.half + c.band + (o.hl || 2) && Math.abs(dx * c.tx + dz * c.tz) < c.band + (o.hl || 2) + (o.cr || 1) && Math.abs(dx * c.nx + dz * c.nz) < c.half) { if (sp > 0.3) return false; continue; }
    if (sp < 0.6) continue; const ap = (dx * o.vx + dz * o.vz) / (sp * d || 1); if (ap < 0.9 || Math.abs(dx * c.nx + dz * c.nz) > c.half + 2) continue; if (o.ai && o.ai.yl === c) continue; if (d / sp < need + CROSS.safe) return false; }
  return true;
}
// ── 차 쪽 ──────────────────────────────────────────────────────────────
/** 차로의 옆 위치 q 로 지나갈 차가 횡단보도 c 앞에서 서야 하는가. 건너는 사람이 앞에 있거나 그쪽으로 오고 있으면 선다. 신호가 없는 곳은 기다리는 사람에게도 선다 */
export function mustYield(c, q, player) {
  for (const [h, side] of c.on) { const u = (h.x - c.x) * c.nx + (h.z - c.z) * c.nz, to = -side; if (Math.abs(u - q) < CROSS.side + 0.6 || ((q - u) * to > 0 && Math.abs(u - q) < c.half * 2)) return true; }
  if (!c.sig && c.wait.size) return true;
  if (player && !player.veh && !player.on && !(player.jy > 0.7)) { const dx = player.x - c.x, dz = player.z - c.z, a = dx * c.tx + dz * c.tz, u = dx * c.nx + dz * c.nz; if (Math.abs(a) < c.band + 0.4 && Math.abs(u) < c.half + 0.25 && Math.abs(u - q) < CROSS.side + 1.6) return true; }
  return false;
}
HOOKS.update.push((dt, w) => {
  const S = w.signals; if (!S || !S.lamp) return; if (dt > 0) tickSignals(w, dt);
  const off = Math.floor(ctx.clock * 2) % 2 === 1, h = getHour(), lum = h > 6.5 && h < 18.8 ? SIG.day : SIG.night; if (off !== S.off && S.J.some(J => J.bl)) S.dirty = true; S.off = off;    // 초록불이 깜박이는 동안
  if (lum !== S.lum || S.nb !== w.breaks.length) { S.lum = lum; S.nb = w.breaks.length; S.dirty = true; } if (S.dirty) lampsOut(w);
});
if (TEST) window.__sig = { SIG, CROSS, carLight, walkLight, canCross, mustYield, nearCross, curbOf, stepOn, stepOff, standBy, standOff };
