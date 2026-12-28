// game.js — 진입점. 입력, 플레이어, 카메라, 월드 이동, 매 프레임 갱신, 시작 화면. 기능은 여기에 넣지 말고 모듈을 만들어 mods.js 에 한 줄 넣는다.
import { THREE, $, clamp, angLerp, TEST, TOPT, HOOKS, ctx, scene, camera, renderer, worlds, mat, mkWorld, ground, block, resolve, floorAt, isFree, inside, followSun, setHour, getHour, rnd , sightBlocked } from './core.js';
import './mods.js';

// ── 수치 표 ────────────────────────────────────────────────────────────
const WALK = {
  speed: 1.8, run: 6, accel: 7, decel: 11,   // 걷기 · 달리기 최고 속도(m/s), 가속 · 감속(m/s²)
  steer: 2.4, turn: 9,                       // ← → 로 도는 빠르기(rad/s), 몸이 입력 방향으로 도는 빠르기(1/s)
  jump: 7.2, gravity: 20, r: 0.4,            // 도약 속도(m/s) → 높이 약 1.3 m, 중력(m/s²), 충돌 반지름(m)
};
const CAM = { step: 0.2, margin: 0.3, near: 0.6, eye: 1.5 };   // 벽 검사 간격 · 벽에서 떼는 여유 · 가장 가까운 거리 · 보는 높이(m)

// ── 입력 ───────────────────────────────────────────────────────────────
const player = { x: 0, z: 0, heading: 0, jy: 0, sp: 0, vy: 0, air: false, busy: null, obj: null };
const keys = {}, cam = { yaw: 0, pitch: 0.25, zoom: 1, d: null, idle: 9, drag: false }; let started = false;
const K = (...c) => c.some(k => keys[k]), clearKeys = () => { for (const k in keys) keys[k] = false; };
const GAMEKEYS = ['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
addEventListener('keydown', e => {
  if (started && GAMEKEYS.includes(e.code)) e.preventDefault(); if (e.repeat) return; if (!started) return; keys[e.code] = true;
  if (HOOKS.modal && HOOKS.modal(e)) { clearKeys(); return; }                       // 메뉴가 열려 있으면 키는 메뉴가 쓴다
  if (e.code === 'KeyE') { const a = nearAct(); if (a) a.fn(); }
  for (const f of HOOKS.key) f(e, player);
});
addEventListener('keyup', e => { keys[e.code] = false; }); addEventListener('blur', clearKeys);
const cv = $('gl');
cv.addEventListener('pointerdown', e => { cam.drag = true; cv.setPointerCapture(e.pointerId); }); cv.addEventListener('pointerup', () => { cam.drag = false; });
cv.addEventListener('pointermove', e => { if (!cam.drag) return; cam.yaw -= e.movementX * 0.005; cam.pitch = clamp(cam.pitch + e.movementY * 0.004, 0.05, 1.3); cam.idle = 0; });
cv.addEventListener('wheel', e => { cam.zoom = clamp(cam.zoom * (e.deltaY > 0 ? 1.1 : 0.9), 0.5, 2.6); e.preventDefault(); }, { passive: false });
// 가까운 행동 지점 하나. 높은 벽 너머의 것은 고르지 않는다(벽 너머 단추를 누를 수 있던 결함)
const nearAct = () => ctx.cur.acts.filter(a => Math.hypot(a.x - player.x, a.z - player.z) < a.r && !sightBlocked(ctx.cur, player.x, player.z, a.x, a.z)).sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z))[0];

// ── 갱신 ───────────────────────────────────────────────────────────────
function movePlayer(dt, w) {
  if (player.busy) { player.jy = player.busy.y || 0; return; }                      // 상호작용 모듈이 위치와 자세를 직접 정하는 동안
  // 방향키는 몸 기준: ↑ 몸이 향한 쪽으로 계속 앞으로, ← → 방향 전환, ↓ 돌아서서 걷기. WASD 는 화면(카메라) 기준이다.
  const aUp = K('ArrowUp'), aBack = K('ArrowDown') && !aUp, fwd = (K('KeyW') ? 1 : 0) - (K('KeyS') ? 1 : 0), side = (K('KeyD') ? 1 : 0) - (K('KeyA') ? 1 : 0), arrow = (K('ArrowLeft') ? 1 : 0) - (K('ArrowRight') ? 1 : 0), wasd = fwd || side;
  if (!aBack) player.backTh = null; else if (player.backTh == null) player.backTh = player.heading + Math.PI;   // 누른 순간의 반대쪽을 기억한다(계속 도는 것을 막는다)
  const body = aUp || (!wasd && !aBack), turn = aUp ? arrow - side : arrow;
  if (body && turn) player.heading += turn * WALK.steer * dt; else if (aBack) player.backTh += arrow * WALK.steer * dt; else cam.yaw += arrow * 2 * dt;
  if (body && (aUp || arrow) && cam.idle > 0.8) cam.yaw = angLerp(cam.yaw, player.heading, dt * 4);            // 마우스로 둘러보는 중이면 기다린다
  let mx = Math.sin(cam.yaw) * fwd - Math.cos(cam.yaw) * side, mz = Math.cos(cam.yaw) * fwd + Math.sin(cam.yaw) * side;
  if (aUp || aBack) { const t = aUp ? player.heading : player.backTh; mx = Math.sin(t); mz = Math.cos(t); }
  let want = 0; if (mx || mz) { const th = Math.atan2(mx, mz), off = Math.cos(th - player.heading); player.heading = angLerp(player.heading, th, dt * WALK.turn); want = (K('ShiftLeft', 'ShiftRight') ? WALK.run : WALK.speed) * clamp(off * 1.25 + 0.25, 0.2, 1); }
  player.sp = want > player.sp ? Math.min(want, player.sp + WALK.accel * dt) : Math.max(want, player.sp - WALK.decel * dt);
  // 높이: 윗면(top)이 있는 물체 위로 뛰어오르면 그 윗면이 바닥이 된다
  // 뛰는 높이는 등가속 운동의 정확한 식으로 구한다(y += v·dt − ½·g·dt²). 속도를 먼저 줄이는 식은 30 Hz 화면에서 9 cm 낮게 뛰었다(scenarios/jump-dt.mjs)
  if (K('Space') && !player.air) { player.air = true; player.vy = WALK.jump; }
  const gy = floorAt(w, player.x, player.z, player.jy);
  if (player.air) { player.jy += player.vy * dt - 0.5 * WALK.gravity * dt * dt; player.vy -= WALK.gravity * dt; if (player.jy <= gy && player.vy <= 0) { player.jy = gy; player.air = false; } } else if (player.jy > gy + 0.03) { player.air = true; player.vy = 0; } else player.jy = gy;
  // 이동: 한 걸음이 반지름의 절반을 넘지 않게 나눠 옮긴다 → 빨라도 얇은 벽을 건너뛰지 않는다
  const dist = player.sp * dt, n = Math.max(1, Math.ceil(dist / (WALK.r * 0.5))), sx = Math.sin(player.heading) * dist / n, sz = Math.cos(player.heading) * dist / n, x0 = player.x, z0 = player.z;
  for (let i = 0; i < n; i++) { player.x += sx; player.z += sz; resolve(player, WALK.r, w.cols, player.jy); }
  player.x = clamp(player.x, w.b.x0 + 0.5, w.b.x1 - 0.5); player.z = clamp(player.z, w.b.z0 + 0.5, w.b.z1 - 0.5);
  const real = Math.hypot(player.x - x0, player.z - z0) / Math.max(dt, 1e-3); if (real < player.sp * 0.6) player.sp = Math.max(real, player.sp - WALK.decel * 2 * dt);   // 벽에 막히면 발도 멈춘다
}
const blockedCam = (w, x, z) => w.cols.some(c => c.tall && x > c.x0 - CAM.margin && x < c.x1 + CAM.margin && z > c.z0 - CAM.margin && z < c.z1 + CAM.margin) || w.cols.polys.some(P => P.tall && inside(P, x, z, CAM.margin)) || x < w.b.x0 || x > w.b.x1 || z < w.b.z0 || z > w.b.z1;
function moveCamera(dt, w) {
  const want = w.cam.dist * cam.zoom, cp = Math.cos(cam.pitch), dx = -Math.sin(cam.yaw) * cp, dz = -Math.cos(cam.yaw) * cp; let d = want;
  for (let t = CAM.step; t <= want; t += CAM.step) if (blockedCam(w, player.x + dx * t, player.z + dz * t)) { d = Math.max(CAM.near, t - CAM.step); break; }
  if (blockedCam(w, player.x + dx * d, player.z + dz * d)) d = 0.05;                   // 벽에 붙어 설 자리도 없으면 눈 위치에서 본다
  cam.d = cam.d == null || d < cam.d ? d : cam.d + (d - cam.d) * Math.min(1, dt * 4);   // 당길 때는 바로, 멀어질 때는 천천히
  let y = player.jy + CAM.eye + Math.sin(cam.pitch) * cam.d; if (w.ceil) y = Math.min(y, w.ceil - 0.25); player.obj.visible = cam.d > 0.5;
  camera.position.set(player.x + dx * cam.d, y, player.z + dz * cam.d); camera.lookAt(player.x + (cam.d < 0.5 ? Math.sin(cam.yaw) : 0), player.jy + CAM.eye, player.z + (cam.d < 0.5 ? Math.cos(cam.yaw) : 0)); followSun(player.x, player.z);
}
function hud(w) {
  const a = nearAct(), p = $('prompt'), g = ctx.goal, h = getHour(); p.style.display = a ? 'block' : 'none'; if (a) p.innerHTML = `<kbd>E</kbd> ${a.text}`;
  $('loc').textContent = w.name; $('clock').textContent = `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor(h % 1 * 60)).padStart(2, '0')}`; $('goal').textContent = g && g.world === w.key ? `${g.label} ${Math.hypot(g.x - player.x, g.z - player.z).toFixed(1)} m` : '';
}
// 창(메뉴 등)이 열려 있는가. 마우스로 창을 열면 keydown 이 오지 않아, 누르고 있던 키가 남는다. 창을 가진 모듈은 HOOKS.modal 로 키를 가로채므로 뜻 없는 키를 넣어 보면 안다
const _probe = { code: 'Probe', key: '', repeat: true, preventDefault() {}, stopPropagation() {} };
const modalOpen = () => { try { return !!(HOOKS.modal && HOOKS.modal(_probe)); } catch { return false; } };
function update(dt) {
  if (modalOpen()) clearKeys();                                                      // 창이 열려 있는 동안에는 누르고 있던 키를 놓은 것으로 본다(realflow.mjs 가 확인한다)
  const w = ctx.cur; ctx.clock += dt; cam.idle += dt; movePlayer(dt, w); for (const f of HOOKS.update) f(dt, w, player);
  player.obj.position.set(player.x, player.jy, player.z); player.obj.rotation.y = player.heading; moveCamera(dt, w); for (const f of HOOKS.late) f(dt, w, player, camera); hud(w);
}

// ── 월드 ───────────────────────────────────────────────────────────────
export function go(key, at) {
  const w = worlds[key]; if (!w) return; if (ctx.cur) ctx.cur.group.visible = false; ctx.cur = w; w.group.visible = true; const s = at || w.spawn;
  Object.assign(player, { x: s.x, z: s.z, heading: s.heading || 0, jy: 0, vy: 0, sp: 0, air: false, busy: null }); cam.yaw = player.heading; cam.d = null; cam.zoom = 1; w.group.add(player.obj); for (const f of HOOKS.enter) f(w, player);
}
function buildTown() {                                                               // 비스듬한 건물, 반듯한 건물, 올라설 수 있는 상자가 있는 작은 거리
  const w = mkWorld('town', '거리', { x0: -60, z0: -60, x1: 60, z1: 60 }, { x: 0, z: 18, heading: Math.PI }), wall = [0xb9aea0, 0x9aa3ad, 0xc4b59a, 0x8f9a8c].map(c => mat(c, 'wall'));
  ground(w, -60, -60, 60, 60, mat(0x8d8a84, 'paving')); ground(w, -4, -60, 4, 60, mat(0x4a4d52, 'asphalt'), 0.01);
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) block(w, s * (16 + rnd() * 3), -44 + i * 22, 12, 14, 9 + rnd() * 12, wall[(i + (s > 0 ? 2 : 0)) % 4], { a: i % 2 ? s * 0.45 : 0, tall: true, climb: false });
  for (let i = 0; i < 6; i++) block(w, -6 + (i % 2) * 12, 12 - i * 7, 1.2, 1.2, 0.5 + (i % 3) * 0.3, mat(0xa8763e));
  w.acts.push({ x: 0, z: 26, r: 2, text: '건물로 들어가기', fn: () => go('room') }); return w;
}
function buildRoom() {                                                               // 실내: 층고 4 m, 벽 안쪽에 카메라가 갇히는 방
  const w = mkWorld('room', '실내', { x0: -12, z0: -9, x1: 12, z1: 9 }, { x: 0, z: 6, heading: Math.PI }, { indoor: true, ceil: 4, cam: { dist: 4 } }), white = mat(0xd9d6cf, 'wall');
  ground(w, -12, -9, 12, 9, mat(0x9b8f80, 'floor')); for (const [x, z, sx, sz] of [[0, -9.1, 24.4, 0.2], [0, 9.1, 24.4, 0.2], [-12.1, 0, 0.2, 18], [12.1, 0, 0.2, 18], [-4, -4, 0.2, 10]]) block(w, x, z, sx, sz, 4, white, { tall: true, climb: false });
  for (let i = 0; i < 3; i++) block(w, 5, -5 + i * 3.4, 1.6, 0.8, 0.74, mat(0xc9b48f)); w.acts.push({ x: 0, z: 8, r: 1.6, text: '밖으로 나가기', fn: () => go('town', { x: 0, z: 23, heading: Math.PI }) }); return w;
}

// ── 시작 ───────────────────────────────────────────────────────────────
const body = new THREE.Group(), torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.1, 6, 14), mat(0x3b5a8c)), nose = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.2), mat(0xe8c9a4)); torso.position.y = 0.85; nose.position.set(0, 1.45, 0.26); body.add(torso, nose); body.traverse(o => { o.castShadow = true; }); player.obj = body;
const BUILD = { town: buildTown, room: buildRoom };
// 자산을 읽는 부분은 하나가 실패해도 게임이 뜨게 한다: await Promise.allSettled([loadA(), loadB()])
for (const k of TOPT.worlds || Object.keys(BUILD)) BUILD[k]?.(); for (const k in worlds) for (const f of HOOKS.built) f(worlds[k]);
ctx.goal = { world: 'town', x: 0, z: -50, label: '목적지' }; go(TOPT.start || Object.keys(worlds)[0]); update(0.016); renderer.render(scene, camera);
let last = 0; const frame = t => { const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t; if (started) { update(dt); renderer.render(scene, camera); } requestAnimationFrame(frame); };
const begin = () => { if (started) return; started = true; $('title').style.display = 'none'; cv.focus({ preventScroll: true }); for (const f of HOOKS.begin) f(player); };
$('start').disabled = false; $('start').textContent = '시작'; $('start').onclick = begin; addEventListener('keydown', e => { if (e.code === 'Enter' && !started) begin(); });
// 시험 손잡이: 시험에서는 스스로 돌지 않는다. sim 이 시간을 정하므로 결과가 늘 같다. sim = 갱신만(빠르다), step = 갱신 + 그리기
if (TEST) { begin(); const sim = (n = 1, dt = 1 / 30) => { for (let i = 0; i < n; i++) update(dt); }; window.__g = { player, cam, keys, worlds, WALK, go, setHour, isFree, sim, step: (n, dt) => { sim(n, dt); renderer.render(scene, camera); }, get cur() { return ctx.cur; } }; window.ready = true; } else requestAnimationFrame(frame);
