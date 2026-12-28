// face.js — 살아 있는 얼굴: 눈 깜박임, 눈동자의 움직임, 말할 때의 턱.
//   · 눈은 미끄러지듯 움직이지 않는다. 한곳에 머물다가(0.5~2.8초) 아주 빠르게 옮겨 간다(각도 10°에 0.05초쯤). 옮겨 가는 동안의 빠르기는 천천히 → 빠르게 → 천천히(최소 저크)다.
//   · 볼 것이 있으면(가까운 플레이어) 눈이 먼저 가고 고개가 뒤따른다. 고개가 도는 동안 눈은 그 사람을 계속 본다. 고개는 locomotion.js 가 돌린다.
//   · 깜박임은 2~6초에 한 번, 크게 눈을 옮길 때 함께 일어나기 쉽다. 쓰러진 사람은 눈을 감고 있다.
//   · 말풍선이 뜨면 h.mouth 가 생긴다(runner.js say). 음성이 있으면 voice.js 가 소리의 크기 곡선(env)을 함께 주고, 없으면 글자 수에 맞춘 음절 박자로 턱을 연다.
//   카메라에서 가까운 사람만 한다. 얼굴 뼈는 동작 파일에 들어 있지 않으므로 처음 값(q0 · p0)에서 매번 새로 놓는다.
//   눈과 눈꺼풀을 다루는 방식(머물기와 빠른 이동, 시선을 옮길 때의 깜박임)은 Zambrini/squirrel-view-opus-5-6 (MIT) film.py 의 연기 자료를 참고했다.
import * as THREE from 'three';
import { HOOKS, TEST } from './core.js';

export const EYES = {
  near: 13,                                      // 이 거리(m) 안의 사람만 한다
  yaw: 0.5, pitch: 0.26,                         // 눈동자가 돌아가는 한계(rad)
  see: 1.15,                                     // 고개 방향에서 이 각도(rad)보다 옆에 있는 것은 눈으로 좇지 않는다(고개가 먼저 돈다)
  mind: 5,                                       // 이 거리(m) 안의 플레이어와 눈을 맞춘다
  hold: [0.55, 1.7], idle: [0.7, 2.9],           // 머무는 시간(초): 사람을 볼 때(두 눈·입 사이를 오간다) · 딴 데를 볼 때
  dart: [0.022, 0.13],                           // 옮겨 가는 시간(초) = 앞 값 + 뒤 값 × 각도(rad)
  blink: [2, 6], shut: 0.07, wait: 0.025, open: 0.13,   // 깜박임 사이(초) · 감는 · 감고 있는 · 뜨는 시간(초)
  lid: [-1.15, 0.5],                             // 다 감았을 때 위·아래 눈꺼풀 뼈의 이동(cm). hitreact.js FACE.lid 와 같다
  jaw: 0.095,                                    // 말할 때 턱이 가장 크게 벌어지는 각도(rad)
};
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1), _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _w = new THREE.Quaternion(), _p = new THREE.Vector3();   // 머리 뼈 기준: X 위 · Y 앞 · Z 왼쪽
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mj = x => { x = clamp(x, 0, 1); return x * x * x * (10 - 15 * x + 6 * x * x); }, span = r => r[0] + Math.random() * (r[1] - r[0]), gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.75;

function make(h) {
  const B = h.bones, g = n => B[n], F = { le: g('Bip01_LEye'), re: g('Bip01_REye'), lt: g('Bip01_LEyeBlinkTop'), rt: g('Bip01_REyeBlinkTop'), lb: g('Bip01_LEyeBlinkBottom'), rb: g('Bip01_REyeBlinkBottom'), jaw: g('Bip01_MJaw'), head: g('Bip01_Head') };
  if (!F.le || !F.re || !F.head) return { none: true };
  for (const b of [F.le, F.re, F.jaw]) if (b && !b.userData.q0) b.userData.q0 = b.quaternion.clone();
  for (const b of [F.lt, F.rt, F.lb, F.rb]) if (b && b.userData.p0 === undefined) b.userData.p0 = b.position.x;
  return Object.assign(F, { o: h.o, y: 0, p: 0, fy: 0, fp: 0, oy: 0, op: 0, t: 9, d: 0.05, next: Math.random(), mode: '', bt: span(EYES.blink) * Math.random(), bk: -1, down: 0, lid: 0, on: false, jawOn: false });
}
const eye = (b, y, p) => { b.quaternion.copy(_q.setFromAxisAngle(X, y)).multiply(_r.setFromAxisAngle(Z, -p)).multiply(b.userData.q0); };
function lids(F, k, down) {                       // k 감은 정도 0~1 · down 아래를 보는 만큼 위 눈꺼풀이 따라 내려온다
  const u = Math.max(k, clamp(down, 0, 0.4)) * EYES.lid[0], l = k * EYES.lid[1]; for (const [b, v] of [[F.lt, u], [F.rt, u], [F.lb, l], [F.rb, l]]) if (b) b.position.x = b.userData.p0 + v;
}
function rest(h, F) { if (!F.on) return; F.on = false; eye(F.le, 0, 0); eye(F.re, 0, 0); if (!(h.hr && h.hr.faceOn)) { lids(F, F.down > 0.5 ? 1 : 0, 0); if (F.jawOn) { F.jaw.quaternion.copy(F.jaw.userData.q0); F.jawOn = false; } } }

function jaw(h, F, dt) {
  const m = h.mouth; let a = 0;
  if (m) {
    m.t += dt; if (m.t > m.d) h.mouth = null;
    else if (m.env) a = m.env[Math.min(m.env.length - 1, Math.floor(m.t * m.rate))] || 0;                      // 실제 음성의 크기
    else { const s = m.t * 6.2, i = Math.floor(s), n = Math.sin(i * 12.9898 + m.d * 78.233) * 43758.5453, r = n - Math.floor(n); a = (r < 0.12 ? 0.08 : 0.35 + 0.6 * r) * Math.sin(Math.PI * (s - i)) * Math.min(1, (m.d - m.t) * 6); }   // 음절마다 크기가 다르고, 가끔 쉰다
  }
  F.ja = (F.ja || 0) + (a - (F.ja || 0)) * Math.min(1, dt * 22); if (F.ja < 0.01 && !F.jawOn) return;
  F.jawOn = F.ja >= 0.01; F.jaw.quaternion.copy(F.jaw.userData.q0).multiply(_q.setFromAxisAngle(Z, EYES.jaw * (F.jawOn ? F.ja : 0)));
}

function live(h, F, dt, player) {
  F.on = true; const busy = h.hr && h.hr.faceOn, ko = h.k && h.k.ph !== 'up';
  F.down += ((ko ? 1 : 0) - F.down) * Math.min(1, dt * 7);
  // 볼 것: 고개를 돌려 보는 플레이어. 머리 뼈 기준의 각도로 바꾼다
  let gy = 0, gp = 0, see = false;
  if (!ko && h !== player.h && Math.hypot(player.x - h.x, player.z - h.z) < EYES.mind) {
    F.head.getWorldPosition(_p); F.head.getWorldQuaternion(_w); _p.set(player.x - _p.x, (player.y || 0) + 1.6 - _p.y - 0.06, player.z - _p.z).applyQuaternion(_w.invert());
    const y = Math.atan2(_p.z, _p.y); if (Math.abs(y) < EYES.see) { gy = y; gp = Math.atan2(_p.x, Math.hypot(_p.y, _p.z)); see = true; }
  }
  const mode = see ? 'see' : 'idle'; F.t += dt; F.next -= dt;
  if (mode !== F.mode || F.next <= 0) {           // 다음 자리로 옮긴다
    F.mode = mode; F.fy = F.y; F.fp = F.p; F.next = span(see ? EYES.hold : EYES.idle);
    if (see) { F.oy = gauss() * 0.045; F.op = gauss() * 0.04; } else { const away = Math.random() < 0.45 ? 0 : 1; F.oy = away * gauss() * 0.3; F.op = -0.05 + away * gauss() * 0.09; }
    const a = Math.hypot(clamp(gy + F.oy, -EYES.yaw, EYES.yaw) - F.y, clamp(gp + F.op, -EYES.pitch, EYES.pitch) - F.p); F.t = 0; F.d = EYES.dart[0] + EYES.dart[1] * a; if (a > 0.3 && F.bk < 0 && Math.random() < 0.55) F.bk = 0;
  }
  const ty = clamp(gy + F.oy, -EYES.yaw, EYES.yaw), tp = clamp(gp + F.op, -EYES.pitch, EYES.pitch), e = mj(F.t / F.d); F.y = F.fy + (ty - F.fy) * e; F.p = F.fp + (tp - F.fp) * e;   // 다 옮긴 뒤(e = 1)에는 목표를 그대로 좇는다: 고개가 돌아도 눈은 그 사람에게 머문다
  eye(F.le, F.y, F.p); eye(F.re, F.y, F.p);
  // 깜박임
  if (F.bk < 0 && (F.bt -= dt) <= 0) F.bk = 0; let k = 0;
  if (F.bk >= 0) { F.bk += dt; const a = F.bk, s = EYES.shut, w = s + EYES.wait; k = a < s ? mj(a / s) : a < w ? 1 : 1 - mj((a - w) / EYES.open); if (a > w + EYES.open) { F.bk = -1; F.bt = span(EYES.blink); k = 0; } }
  F.lid = Math.max(k, F.down); if (busy) return;   // 맞은 순간의 표정은 hitreact.js 가 맡는다
  lids(F, F.lid, -F.p * 1.1); if (F.jaw && !ko) jaw(h, F, dt);
}
HOOKS.late.push((dt, w, player, camera) => {
  if (dt <= 0) return; const c = camera.position;
  for (const h of w.humans) {
    let F = h.face; const near = h.g.visible && h.bones && Math.hypot(h.x - c.x, h.z - c.z) < EYES.near; if (!near) { if (F && F.on) rest(h, F); if (h.mouth && (h.mouth.t += dt) > h.mouth.d) h.mouth = null; continue; }
    if (!F || F.o !== h.o) F = h.face = make(h); if (F.none) continue; live(h, F, dt, player);       // 대역 모델이 진짜 모델로 바뀌면 뼈도 바뀐다
  }
});
if (TEST) window.__face = { EYES, make, eye, lids };
