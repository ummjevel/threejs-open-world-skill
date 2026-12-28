// core.js — 렌더러, 조명, 시간대, 화질, 월드 도구, 충돌, 확장 지점(HOOKS). 다른 모듈은 모두 여기서 가져다 쓴다.
//   좌표: x 동쪽(+), z 남쪽(+), y 위(+), 단위 m. 방향 θ 의 앞 = (sin θ, cos θ), 왼쪽 = (cos θ, −sin θ). 모델은 +z 를 본다.
import * as THREE from 'three';
import { inside, polyDist, prepPoly } from './geo2d.js';
export { THREE, inside };

export const $ = id => document.getElementById(id);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const angLerp = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * Math.min(1, t);
let seed = 20260101;                                     // 씨앗을 고정해 두면 배치가 늘 같아서 시험 결과를 견줄 수 있다
export const rnd = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// 시험 옵션: 실행기가 넣는다. { worlds: ['town'], start: 'town', q: 0 } = 만들 월드, 시작 월드, 화질
export const TEST = !!window.__TEST;
export const TOPT = (typeof window.__TEST === 'object' && window.__TEST) || {};
const urlQ = new URLSearchParams(location.search).get('q');   // 주소 끝의 ?q=0 으로 화질을 낮춰 시작할 수 있다(실제 흐름 시험, 느린 기기)

// ── 확장 지점 ──────────────────────────────────────────────────────────
// 모듈은 game.js 를 고치지 않고 여기에 함수를 등록해 끼어든다.
//   modal(e) → true 면 게임이 그 키를 쓰지 않는다(메뉴) · begin(player) 시작 단추를 누른 직후 · update(dt, w, player) 매 프레임(카메라 전)
//   late(dt, w, player, camera) 카메라 뒤 · key(e, player) 키 누름 · enter(w, player) 월드 진입 · built(w) 월드를 만든 직후 한 번
export const HOOKS = { modal: null, begin: [], update: [], late: [], key: [], enter: [], built: [] };
export const ctx = { cur: null, clock: 0, goal: null };       // 모듈끼리 나눠 쓰는 상태: 지금 월드, 지난 시간, 목적지 { world, x, z, label }

// ── 렌더러와 화질 ──────────────────────────────────────────────────────
export const QUALITY = [
  { name: '낮음', pr: 1, shadow: 1024, far: 45 },             // pr 픽셀 비율 상한 · shadow 그림자 맵 한 변 · far 그림자가 지는 거리(m)
  { name: '중간', pr: 1.25, shadow: 2048, far: 70 },
  { name: '높음', pr: 1.5, shadow: 2048, far: 95 },
];
export const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: TEST });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;               // 색을 덜 바꾼다. 흰 벽이 야광처럼 뜨지 않는다
export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 900);
const hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1), sun = new THREE.DirectionalLight(0xffffff, 1);
sun.castShadow = true; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; scene.add(hemi, sun, sun.target); scene.fog = new THREE.Fog(0xffffff, 120, 620);
let qLevel = clamp(TOPT.q ?? (urlQ !== null ? +urlQ : 1), 0, 2) | 0;
export const getQuality = () => qLevel;
export function setQuality(i) {
  qLevel = (i + QUALITY.length) % QUALITY.length; const Q = QUALITY[qLevel], c = sun.shadow.camera;
  renderer.setPixelRatio(Math.min(devicePixelRatio, Q.pr)); sun.shadow.mapSize.set(Q.shadow, Q.shadow); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  c.left = c.bottom = -Q.far; c.right = c.top = Q.far; c.near = 1; c.far = 400; c.updateProjectionMatrix(); resize();
}
export function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);

// ── 시간대 ─────────────────────────────────────────────────────────────
// 시각별 조명 표. 두 줄 사이는 섞는다. 밤은 보라가 아니라 남색으로, 주변광은 어둡게 잡아 물체가 스스로 빛나 보이지 않게 한다.
const KEYS = [
  { h: 0, sun: 0.35, sunC: 0x9fb6ff, hemi: 0.45, sky: 0x111a30, gnd: 0x1b2233, el: 48 },
  { h: 5, sun: 0.35, sunC: 0x9fb6ff, hemi: 0.45, sky: 0x1a2440, gnd: 0x1f2636, el: 40 },
  { h: 6.5, sun: 1.6, sunC: 0xffc59a, hemi: 0.9, sky: 0xc9b8c4, gnd: 0x6d6470, el: 10 },
  { h: 9, sun: 2.7, sunC: 0xfff0d8, hemi: 1.3, sky: 0xa9c8e6, gnd: 0x8c8a84, el: 36 },
  { h: 13, sun: 3.1, sunC: 0xfffaf0, hemi: 1.4, sky: 0x9cc3e8, gnd: 0x96938c, el: 58 },
  { h: 17, sun: 2.5, sunC: 0xffdcae, hemi: 1.2, sky: 0xb5c4d8, gnd: 0x8a8278, el: 26 },
  { h: 19, sun: 1.2, sunC: 0xff9a68, hemi: 0.8, sky: 0xc98f86, gnd: 0x5c5058, el: 7 },
  { h: 20.5, sun: 0.4, sunC: 0x9fb6ff, hemi: 0.5, sky: 0x243056, gnd: 0x232a3c, el: 35 },
  { h: 24, sun: 0.35, sunC: 0x9fb6ff, hemi: 0.45, sky: 0x111a30, gnd: 0x1b2233, el: 48 },
];
let hour = 13; const sunDir = new THREE.Vector3(), _c0 = new THREE.Color(), _c1 = new THREE.Color();
export const getHour = () => hour;
export function setHour(h) {
  hour = ((h % 24) + 24) % 24; let i = 0; while (i < KEYS.length - 2 && KEYS[i + 1].h <= hour) i++; const A = KEYS[i], B = KEYS[i + 1], t = (hour - A.h) / (B.h - A.h), mix = k => A[k] + (B[k] - A[k]) * t, col = (k, out) => out.copy(_c0.setHex(A[k])).lerp(_c1.setHex(B[k]), t);
  sun.intensity = mix('sun'); hemi.intensity = mix('hemi'); col('sunC', sun.color); col('sky', hemi.color); hemi.groundColor.copy(_c0.setHex(A.gnd)).lerp(_c1.setHex(B.gnd), t);
  scene.background = (scene.background || new THREE.Color()).copy(hemi.color); scene.fog.color.copy(hemi.color);
  const el = mix('el') * Math.PI / 180, az = (hour - 12) / 12 * Math.PI; sunDir.set(Math.cos(el) * -Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az) * 0.6).normalize();
}
export function followSun(x, z) { sun.target.position.set(x, 0, z); sun.position.set(x, 0, z).addScaledVector(sunDir, 160); }   // 그림자 범위가 플레이어를 따라다닌다

// ── 월드 ───────────────────────────────────────────────────────────────
export const worlds = {};
// b = { x0, z0, x1, z1 } 경계. cols 의 원소는 AABB { x0, z0, x1, z1, tall, top }, cols.polys 의 원소는 볼록 다각형(tall, top 은 속성).
//   tall = 카메라도 막는 높은 물체 · top = 윗면 높이(m). top 이 있으면 그 위에 올라설 수 있다.
export function mkWorld(key, name, b, spawn, opt = {}) {
  const w = { key, name, b, spawn, group: new THREE.Group(), cols: [], acts: [], props: [], vehicles: [], humans: [], cam: { dist: 6 }, ...opt }; w.cols.polys = []; w.group.visible = false; scene.add(w.group); return worlds[key] = w;
}
// 표면 종류를 재질에 적어 둔다: asphalt · paving · brick · curb · grass · water · marking · roof · wall · floor. 날씨·발소리 모듈이 이 표시를 찾는다.
export const mat = (color, surf, rough = 0.85) => { const m = new THREE.MeshStandardMaterial({ color, roughness: rough }); if (surf) m.userData.surf = surf; return m; };
export function ground(w, x0, z0, x1, z1, material, y = 0) { const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), material); m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); m.receiveShadow = true; w.group.add(m); return m; }
// 상자 하나 = 보이는 모양 + 충돌체. 두 가지를 같은 수치로 한 번에 만들어야 "보이지 않는 벽"이 생기지 않는다.
// (x0, z0)와 (x1, z1) 사이를 높은 물체(tall)가 막는가. 상호작용 대상을 고를 때 쓴다: 벽 너머의 단추나 의자는 고르지 않는다.
//   두 끝점을 품은 상자는 뺀다(벽에 붙은 단추, 벽에 기대 선 사람). 낮은 가구 너머는 손이 닿으므로 막지 않는다.
export function sightBlocked(w, x0, z0, x1, z1) {
  const dx = x1 - x0, dz = z1 - z0, e = 0.03;
  for (const c of w.cols) { if (!c.tall) continue; if ((x0 > c.x0 - e && x0 < c.x1 + e && z0 > c.z0 - e && z0 < c.z1 + e) || (x1 > c.x0 - e && x1 < c.x1 + e && z1 > c.z0 - e && z1 < c.z1 + e)) continue;
    let t0 = 0, t1 = 1, hit = true; for (const [o, d, lo, hi] of [[x0, dx, c.x0, c.x1], [z0, dz, c.z0, c.z1]]) { if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { hit = false; break; } } else { let a = (lo - o) / d, b = (hi - o) / d; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) { hit = false; break; } } }
    if (hit) return true; }
  for (const Q of w.cols.polys) { if (!Q.tall) continue; for (let k = 0; k < Q.length; k++) { const a = Q[k], b = Q[(k + 1) % Q.length], ex = b[0] - a[0], ez = b[1] - a[1], den = dx * ez - dz * ex; if (Math.abs(den) < 1e-9) continue; const t = ((a[0] - x0) * ez - (a[1] - z0) * ex) / den, u = ((a[0] - x0) * dz - (a[1] - z0) * dx) / den; if (t > 0.02 && t < 0.98 && u >= 0 && u <= 1) return true; } }
  return false;
}
export function block(w, x, z, sx, sz, h, material, { a = 0, tall = h > 2, climb = h <= 2.1 } = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(sx, h, sz), material); m.position.set(x, h / 2, z); m.rotation.y = a; m.castShadow = m.receiveShadow = true; w.group.add(m);
  if (Math.abs(Math.sin(2 * a)) < 1e-6) { const f = Math.abs(Math.cos(a)) > 0.5, X = f ? sx : sz, Z = f ? sz : sx, c = { x0: x - X / 2, z0: z - Z / 2, x1: x + X / 2, z1: z + Z / 2, tall }; if (climb) c.top = h; w.cols.push(c); }
  else { const c = Math.cos(a), s = Math.sin(a), P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [x + u * sx / 2 * c + v * sz / 2 * s, z - u * sx / 2 * s + v * sz / 2 * c]); P.tall = tall; if (climb) P.top = h; w.cols.polys.push(prepPoly(P)); }
  return m;
}

// ── 충돌 ───────────────────────────────────────────────────────────────
export const STEP = 0.14;                                      // 이만큼은 발을 들지 않고도 올라선다(m)
const _o = { nx: 0, nz: 0 };
// 반지름 r 인 원(p)을 충돌체 밖으로 밀어낸다. feet = 발 높이(m). 발이 윗면 가까이 있으면 막지 않는다(그 위에 선다).
export function resolve(p, r, cols, feet = 0) {
  let hit = false;
  for (const c of cols) {
    if (c.top !== undefined && feet >= c.top - STEP) continue; const nx = clamp(p.x, c.x0, c.x1), nz = clamp(p.z, c.z0, c.z1), dx = p.x - nx, dz = p.z - nz, d2 = dx * dx + dz * dz; if (d2 >= r * r) continue; hit = true;
    if (d2 > 1e-8) { const d = Math.sqrt(d2); p.x = nx + dx / d * r; p.z = nz + dz / d * r; }
    else { const m = [p.x - c.x0, c.x1 - p.x, p.z - c.z0, c.z1 - p.z], k = m.indexOf(Math.min(...m)); if (k === 0) p.x = c.x0 - r; else if (k === 1) p.x = c.x1 + r; else if (k === 2) p.z = c.z0 - r; else p.z = c.z1 + r; }
  }
  for (const P of cols.polys || []) {
    if (P.top !== undefined && feet >= P.top - STEP) continue; if ((p.x - P.c[0]) ** 2 + (p.z - P.c[1]) ** 2 > (P.c[2] + r) ** 2) continue;
    const d = polyDist(P, p.x, p.z, _o); if (d < r) { p.x += _o.nx * (r - d); p.z += _o.nz * (r - d); hit = true; }
  }
  return hit;
}
// 발밑 바닥 높이. 윗면이 있는 물체 위에 있고 발이 그 높이까지 올라와 있으면 그 윗면이 바닥이다.
export function floorAt(w, x, z, feet) {
  let y = 0; for (const c of w.cols) if (c.top !== undefined && c.top > y && feet >= c.top - STEP && x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1) y = c.top;
  for (const P of w.cols.polys) if (P.top !== undefined && P.top > y && feet >= P.top - STEP && inside(P, x, z)) y = P.top; return y;
}
// 이 자리에 반지름 r 이 들어가는가. 시작 위치, 차, 소품을 놓기 전에 부른다.
export const isFree = (w, x, z, r = 0.45) => { const p = { x, z }; return x > w.b.x0 + r && x < w.b.x1 - r && z > w.b.z0 + r && z < w.b.z1 - r && !resolve(p, r, w.cols, 0); };

setQuality(qLevel); setHour(13);
if (TEST) window.__q = { THREE, renderer, scene, camera, setQuality, getQuality };
