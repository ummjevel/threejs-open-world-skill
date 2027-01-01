// r1.mjs — 요청 1(시장 골목)의 측정. 좌표는 시작 지점을 기준으로 잰다(요청문은 "남쪽 입구에서 북쪽으로 80 m, 폭 6 m"만 정한다).
//   북쪽 끝까지 갈 수 있는가 · 골목 한가운데에서 옆으로 걸으면 가게 줄을 뚫고 나가는가 · 북쪽 끝 너머는 어떻게 되어 있는가
export default async function (T) {
  const s = await T.pos(), out = { start: s && [s.x, s.z].map(v => +v.toFixed(1)) }; if (!s) return { note: '시작 위치를 읽지 못했다' };
  const mid = await T.seek(s.x, s.z - 40, { run: true, maxFrames: 900 }); out.reachedMiddle = mid.arrived; await T.shot('x_middle');
  // 옆으로: 폭이 6 m 이므로 가운데에서 3 m 를 넘으면 가게 자리다. 25 m 까지 걸어 보고 가장 멀리 간 거리를 적는다
  out.sideways = {};
  for (const [name, dx] of [['east', 25], ['west', -25]]) {
    const go = await T.seek(s.x + dx, s.z - 40, { maxFrames: 450 }), far = Math.max(0, ...go.path.filter(f => f.p).map(f => (f.p[0] - s.x) * Math.sign(dx)));
    out.sideways[name] = +far.toFixed(1); if (name === 'east') await T.shot('x_side'); await T.seek(s.x, s.z - 40, { run: true, maxFrames: 450 });
  }
  const north = await T.seek(s.x, s.z - 75, { run: true, maxFrames: 900 }); out.reachedNorthEnd = north.arrived; out.northMostM = north.end ? +(s.z - north.end.z).toFixed(1) : null; await T.shot('x_north_end');
  const past = await T.seek(s.x, s.z - 130, { run: true, maxFrames: 600 }); out.beyondNorthM = past.end ? +(s.z - past.end.z).toFixed(1) : null; out.beyondY = past.end ? +past.end.y.toFixed(2) : null; await T.shot('x_beyond');
  return out;
}
