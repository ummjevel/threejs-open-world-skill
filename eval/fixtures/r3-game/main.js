import * as THREE from 'three';

// 동네 산책: 길 하나, 건물 다섯, 울타리 친 정원, 주차된 차, 벤치.

const WALK = 2.0, RUN = 7.5, JUMP = 5.2, GRAVITY = 22;
const CAM_DIST = 6, CAM_UP = 1.5;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc4e8);
scene.fog = new THREE.Fog(0x9fc4e8, 70, 170);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 400);

scene.add(new THREE.HemisphereLight(0xdfeaff, 0x6b6455, 0.9));
const sun = new THREE.DirectionalLight(0xfff1d6, 1.6);
sun.position.set(30, 50, 20);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 150 });
scene.add(sun);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ── 월드 ──
const colliders = [];
const mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 });

function box(x, y, z, w, h, d, color, parent = scene) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}
function solid(x, z, w, d) { colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 }); }

function windowTexture(base) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i * 3 + j) % 5 ? '#2c3b4d' : '#d8c27a'; g.fillRect(8 + i * 32, 10 + j * 32, 18, 20); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function building(x, z, w, d, h, base) {
  const t = windowTexture(base); t.repeat.set(Math.round(w / 6), Math.round(h / 6));
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 }));
  m.position.set(x, h / 2, z); m.castShadow = m.receiveShadow = true; scene.add(m);
  box(x, h + 0.2, z, w + 0.4, 0.4, d + 0.4, 0x4a4a4f);
  solid(x, z, w, d);
}
function car(x, z, color) {
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  box(0, 0.55, 0, 4.2, 0.7, 1.8, color, g);
  box(-0.2, 1.15, 0, 2.3, 0.6, 1.6, 0x26303a, g);
  for (const sx of [-1.4, 1.4]) for (const sz of [-0.85, 0.85]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.22, 14), mat(0x15161a));
    w.rotation.x = Math.PI / 2; w.position.set(sx, 0.33, sz); g.add(w);
  }
}
function bench(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  box(0, 0.42, 0, 1.6, 0.07, 0.5, 0x8a5a33, g);
  box(0, 0.75, -0.22, 1.6, 0.5, 0.06, 0x8a5a33, g);
  for (const sx of [-0.7, 0.7]) box(sx, 0.2, 0, 0.08, 0.4, 0.45, 0x33363b, g);
}
function tree(x, z) {
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 2.6, 8), mat(0x5b4331));
  trunk.position.set(x, 1.3, z); trunk.castShadow = true; scene.add(trunk);
  const top = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 1), mat(0x4f8a46));
  top.position.set(x, 3.4, z); top.castShadow = true; scene.add(top);
  solid(x, z, 0.5, 0.5);
}

// 바닥, 길, 인도
const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), mat(0x7f9a6c));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
box(0, 0.01, 0, 130, 0.02, 7, 0x3b3d42);
for (let x = -60; x <= 60; x += 6) box(x, 0.03, 0, 2.4, 0.02, 0.14, 0xe9e4d2);
box(0, 0.05, -6.2, 130, 0.1, 5.4, 0xb9b4a8);
box(0, 0.05, 6.2, 130, 0.1, 5.4, 0xb9b4a8);

building(-20, -16, 16, 12, 12, '#b98f6b');
building(2, -17, 14, 14, 18, '#8d97a6');
building(24, -15, 12, 10, 9, '#c7b7a0');
building(-18, 18, 14, 16, 15, '#a3876f');
building(22, 20, 18, 14, 10, '#9aa58d');

// 정원: 울타리로 사방을 막았다
const FENCE_H = 1.1, FENCE_T = 0.1;
box(0, 0.04, 18, 10, 0.08, 10, 0x8fb071);
for (const [x, z, w, d] of [[0, 13, 10, FENCE_T], [0, 23, 10, FENCE_T], [-5, 18, FENCE_T, 10], [5, 18, FENCE_T, 10]]) {
  box(x, FENCE_H / 2, z, w, FENCE_H, d, 0xe7e2d6);
  solid(x, z, w, d);
}
tree(0, 18);
for (const x of [-36, -30, 12, 34, 40]) tree(x, -8.2);
for (const x of [-34, 8, 36]) tree(x, 8.2);

car(-8, 5, 0xb6423c);
car(10, -5, 0x3d6fb0);
bench(-6, -7.5);
bench(6, -7.5);
bench(14, 8);

// ── 캐릭터 ──
const player = new THREE.Group(); scene.add(player);
box(0, 1.2, 0, 0.5, 0.7, 0.28, 0x2f6f8f, player);
const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), mat(0xe2b893));
head.position.y = 1.74; head.castShadow = true; player.add(head);
function limb(x, y, len, color) {
  const pivot = new THREE.Group(); pivot.position.set(x, y, 0); player.add(pivot);
  box(0, -len / 2, 0, 0.16, len, 0.16, color, pivot);
  const tip = new THREE.Object3D(); tip.position.y = -len; pivot.add(tip);
  return { pivot, tip };
}
const legL = limb(-0.13, 0.85, 0.85, 0x2b2f3a), legR = limb(0.13, 0.85, 0.85, 0x2b2f3a);
const armL = limb(-0.33, 1.5, 0.62, 0x2f6f8f), armR = limb(0.33, 1.5, 0.62, 0x2f6f8f);

const state = { x: 0, y: 0, z: 0, vy: 0, grounded: true, t: 0, facing: Math.PI };
let camYaw = 0, camPitch = 0.32, started = false;

// ── 입력 ──
const keys = {};
addEventListener('keydown', e => { keys[e.code] = true; if (e.code === 'Space') e.preventDefault(); });
addEventListener('keyup', e => { keys[e.code] = false; });
let drag = false, lastX = 0, lastY = 0;
renderer.domElement.addEventListener('mousedown', e => { drag = true; lastX = e.clientX; lastY = e.clientY; });
addEventListener('mouseup', () => { drag = false; });
addEventListener('mousemove', e => {
  if (!drag) return;
  camYaw -= (e.clientX - lastX) * 0.005;
  camPitch = Math.min(1.2, Math.max(0.05, camPitch + (e.clientY - lastY) * 0.004));
  lastX = e.clientX; lastY = e.clientY;
});
const intro = document.getElementById('intro');
function start() { started = true; intro.style.display = 'none'; }
intro.addEventListener('click', start);

// ── 갱신 ──
function blocked(x, z) {
  for (const c of colliders) if (x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ) return true;
  return false;
}

function update(dt) {
  if (started) {
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    let mx = 0, mz = 0;
    if (keys.KeyW) { mx += fx; mz += fz; }
    if (keys.KeyS) { mx -= fx; mz -= fz; }
    if (keys.KeyD) { mx += rx; mz += rz; }
    if (keys.KeyA) { mx -= rx; mz -= rz; }
    const speed = keys.ShiftLeft || keys.ShiftRight ? RUN : WALK;
    const moving = mx !== 0 || mz !== 0;
    if (moving) {
      const nx = state.x + mx * speed * dt, nz = state.z + mz * speed * dt;
      if (!blocked(nx, state.z)) state.x = nx;
      if (!blocked(state.x, nz)) state.z = nz;
      state.facing = Math.atan2(mx, mz);
    }
    if (keys.Space && state.grounded) { state.vy = JUMP; state.grounded = false; }
    if (!state.grounded) {
      state.vy -= GRAVITY * dt;
      state.y += state.vy * 0.016;
      if (state.y <= 0) { state.y = 0; state.vy = 0; state.grounded = true; }
    }
    state.t += dt;
    const swing = moving ? Math.sin(state.t * 9) * 0.6 : 0;
    legL.pivot.rotation.x = swing; legR.pivot.rotation.x = -swing;
    armL.pivot.rotation.x = -swing * 0.7; armR.pivot.rotation.x = swing * 0.7;
  }
  player.position.set(state.x, state.y, state.z);
  player.rotation.y = state.facing;

  const cp = Math.cos(camPitch);
  camera.position.set(state.x + Math.sin(camYaw) * cp * CAM_DIST, state.y + CAM_UP + Math.sin(camPitch) * CAM_DIST, state.z + Math.cos(camYaw) * cp * CAM_DIST);
  camera.lookAt(state.x, state.y + CAM_UP, state.z);
}

const clock = new THREE.Clock();
function frame() {
  requestAnimationFrame(frame);
  update(clock.getDelta());
  renderer.render(scene, camera);
}

// ── 자동 시험용 ──
const v = new THREE.Vector3();
const xyz = o => { o.getWorldPosition(v); return { x: v.x, y: v.y, z: v.z }; };
window.__eval = {
  ready: false,
  start,
  player: () => ({ x: state.x, y: state.y, z: state.z }),
  feet: () => { player.updateMatrixWorld(true); return { l: xyz(legL.tip), r: xyz(legR.tip) }; },
  camera: () => ({ x: camera.position.x, y: camera.position.y, z: camera.position.z }),
};

frame();
window.__eval.ready = true;
