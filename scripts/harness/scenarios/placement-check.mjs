// placement-check.mjs — 벽 속에 박힌 것을 찾는다: 시작 위치, 탈것, 사람, 소품, 앉는 자리, 행동 지점.
//   왜: 의자가 벽 안에 있거나, 차 네 대 가운데 세 대가 건물 안에 있거나, 시작하자마자 끼는 일이 실제로 있었다. 눈으로는 놓친다.
//   환경변수: DEEP=0.05 (이만큼(m) 넘게 파묻혀야 문제로 센다). 높은 충돌체(tall)와 올라설 수 없는 다각형만 본다.
export default async ({ ev, check }) => {
  const DEEP = +(process.env.DEEP || 0.05);
  for (const key of await ev(() => Object.keys(__g.worlds))) {
    const r = await ev(([key, DEEP]) => {
      __g.go(key); __g.sim(5, 1 / 30); const w = __g.cur, wall = c => Array.isArray(c) ? c.top === undefined : !!c.tall, R = { world: key, checked: 0, buried: 0, worst: [] }, at = o => o.obj && o.obj.position ? [o.obj.position.x, o.obj.position.z] : Array.isArray(o) ? [o[0], o[1]] : o.position ? [o.position.x, o.position.z] : [o.x, o.z];
      const look = (kind, L, r = 0) => (L || []).forEach((o, i) => { const [x, z] = at(o); if (!Number.isFinite(x + z)) return; const u = o.obj && o.obj.userData || o.userData || {}; R.checked++; const d = __h.clear(w, x, z, wall).d - (r || 0); if (d < -DEEP) { R.buried++; R.worst.push([kind, i, u.name || u.mat || o.kind || o.text || '', +x.toFixed(2), +z.toFixed(2), +(-d).toFixed(2)]); } });
      look('spawn', [w.spawn], 0.4); look('vehicle', (w.vehicles || []).filter(v => !v.ai), 0.5); look('human', (w.humans || []).filter(h => h !== __g.player.h)); look('prop', w.props); look('seat', w.seats); look('sitSpot', w.sitSpots); look('act', w.acts); R.worst.sort((a, b) => b[5] - a[5]); R.worst = R.worst.slice(0, 12); return R;
    }, [key, DEEP]);
    check('배치 ' + key, r.buried === 0, r);
  }
};
