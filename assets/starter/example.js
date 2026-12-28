// example.js — 확장 모듈의 본보기. 새 기능은 이 파일을 복사해 시작한다.
//   하는 일: 거리에 표지판을 세우고 천천히 돌린다. 가까이 가면 E 로 시간을 세 시간 넘긴다.
//   규칙: ① 조정할 수치는 위쪽 표에 둔다 ② 월드에 더하는 일은 built 에서 한다 ③ 매 프레임 일은 update 에서, 한 번에 끝나는 양만 한다 ④ 다른 파일은 고치지 않는다
import { THREE, HOOKS, TEST, block, isFree, mat, getHour, setHour } from './core.js';

const SIGN = { x: 6.5, z: 20, r: 2, spin: 0.6, height: 2.4 };   // 자리(m), 행동이 되는 거리(m), 도는 빠르기(rad/s), 높이(m)
let board = null;

HOOKS.built.push(w => {
  if (w.key !== 'town') return; if (!isFree(w, SIGN.x, SIGN.z)) { console.warn('example.js: 표지판 자리가 막혀 있다'); return; }   // 놓기 전에 빈자리인지 본다
  block(w, SIGN.x, SIGN.z, 0.16, 0.16, SIGN.height, mat(0x55585e), { tall: false, climb: false });
  board = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.7, 0.08), mat(0xd9a441)); board.position.set(SIGN.x, SIGN.height, SIGN.z); board.castShadow = true; w.group.add(board);
  w.acts.push({ x: SIGN.x, z: SIGN.z, r: SIGN.r, text: '세 시간 뒤로', fn: () => setHour(getHour() + 3) });
});
HOOKS.update.push(dt => { if (board) board.rotation.y += SIGN.spin * dt; });
if (TEST) window.__example = { SIGN, get board() { return board; } };   // 시험에서 들여다볼 손잡이
