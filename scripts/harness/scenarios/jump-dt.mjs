// jump-dt.mjs — 갱신 빈도가 달라도 점프 높이가 같은가(30~144 Hz). 화면 주사율이 다른 기기에서 뛰는 높이가 달라지면 "올라갈 수 있는 것"이 기기마다 달라진다.
//   원인이 되는 식: vy -= g·dt; y += vy·dt (속도를 먼저 줄인다) → 30 Hz 에서 약 9~15 cm 낮게 뛴다.  바른 식: y += vy·dt − ½·g·dt²; vy -= g·dt
//   쓰는 법: run-test.sh jump-dt     허용 차이는 JUMP_TOL_CM(기본 1)
export default async ({ ev, check, log }) => {
  const tol = +(process.env.JUMP_TOL_CM || 1);
  const r = await ev(() => { const g = __g, P = g.player, w = g.cur, s = __h.open(w, P.x, P.z, 1.5) || P, out = {};
    for (const hz of [30, 45, 60, 90, 120, 144]) { __h.put(s.x, s.z, 0); if ('vy' in P) P.vy = 0; g.sim(20, 1 / hz); dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })); let m = 0;
      for (let i = 0; i < hz * 2.5; i++) { g.sim(1, 1 / hz); if (i === 2) dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' })); m = Math.max(m, P.jy || 0); } dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' })); out[hz] = +m.toFixed(4); }
    return out; });
  const h = Object.values(r), d = (Math.max(...h) - Math.min(...h)) * 100; log('주사율별 최고 높이(m)', JSON.stringify(r));
  check('점프를 했다', Math.max(...h) > 0.2, Math.max(...h)); check(`주사율별 점프 높이 차이가 ${tol} cm 이하`, d <= tol, d.toFixed(2) + ' cm');
};
