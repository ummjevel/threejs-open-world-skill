// arrow-keys.mjs — 방향키의 뜻이 지켜지는지 본다. 진짜 키 입력을 쓴다(페이지에 이벤트를 만들어 넣지 않는다).
//   약속: ↑ = 몸이 지금 향한 쪽으로 계속 · ← → = 방향 전환 · ↓ = 돌아서서 걷기 · WASD = 화면 기준.
//   왜: 걷는 중에 ↑ 를 누르면 카메라 앞쪽으로 휙 돌거나 멈추던 문제를 사용자가 바로 알아챘다.
export default async ({ p, ev, check }) => {
  const spot = await ev(() => { const g = __g, P = g.player; return __h.open(g.cur, P.x, P.z, 7) || __h.open(g.cur, P.x, P.z, 3) || { x: P.x, z: P.z }; });
  const hold = async ms => ev(n => { for (let i = 0; i < n; i++) __g.sim(1, 1 / 60); }, Math.round(ms / 16.7));
  const st = () => ev(() => { const P = __g.player; return { sp: +P.sp.toFixed(2), head: +(P.heading * 57.2958).toFixed(0), x: +P.x.toFixed(2), z: +P.z.toFixed(2) }; }), diff = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
  const reset = () => ev(s => { __h.put(s.x, s.z, 0); }, spot), down = k => p.keyboard.down(k), up = k => p.keyboard.up(k);
  await reset(); await down('w'); await hold(800); const a = await st(); await down('ArrowUp'); await hold(100); const b = await st(); await up('w'); await hold(400); const c = await st(); await up('ArrowUp');
  check('W 로 걷다가 ↑ 를 더해도 멈추지 않는다', b.sp > a.sp * 0.8 && c.sp > a.sp * 0.8 && diff(a.head, c.head) < 10, { a, b, c });
  await reset(); await down('d'); await hold(900); await up('d'); const d = await st(); await down('ArrowUp'); await hold(500); const e = await st(); await up('ArrowUp');
  check('옆으로 가다가 ↑ = 가던 방향 그대로', diff(d.head, e.head) < 12 && e.sp > 0.8, { d, e });
  await reset(); await down('ArrowUp'); await hold(500); const f = await st(); await down('ArrowRight'); await hold(500); await up('ArrowRight'); const h = await st(); await up('ArrowUp');
  check('↑ 를 누른 채 → = 걸으며 오른쪽으로 돈다', diff(f.head, h.head) > 25 && h.sp > 0.8 && h.head < f.head, { f, h });
  await reset(); const i = await st(); await down('ArrowDown'); await hold(1200); const j = await st(); await up('ArrowDown');
  check('↓ = 돌아서서 걷고, 계속 돌지 않는다', diff(i.head + 180, j.head) < 15 && j.sp > 0.8, { i, j });
  await ev(() => { __g.sim(30, 1 / 60); });
};
