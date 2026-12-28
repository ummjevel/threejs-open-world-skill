// act-los.mjs — 벽 너머의 행동 지점(w.acts)을 E 로 쓸 수 있는가. 쓸 수 있으면 실패다.
//   ① 있는 벽: 행동 지점마다 둘레에 서 보고, 사이에 높은 벽이 있는 자리에서 E 를 눌러 행동이 실행되는지 센다. 벽이 없는 자리에서는 실행돼야 한다(시험이 엉뚱한 것을 막지 않았는지).
//   ② 끼운 벽: 행동 지점 가까이에 높은 벽이 없는 게임(스타터가 그렇다)에서는 ①만으로 "벽 너머"를 시험하지 못한다. 그래서 트인 자리에 서서
//      E 가 되는지 본 뒤 → 사이에 높은 충돌체를 임시로 넣고(상자 한 번, 비스듬히 놓을 수 있는 다각형 한 번) 막히는지 → 낮은 물체(책상 높이)는 막지 않는지 → 치우면 다시 되는지 본다.
//      넣은 충돌체는 예외가 나도 반드시 뺀다. 끝난 뒤 충돌체 수가 처음과 같은지도 확인한다.
//   쓰는 법: run-test.sh act-los      LOS_LOW=0 이면 "낮은 물체 너머는 실행된다" 판정을 뺀다(낮은 가구도 막기로 한 게임)
//   필요한 것: w.acts = [{ x, z, r, text, fn }], 충돌체 약속(w.cols 의 { x0, z0, x1, z1, tall, top }, w.cols.polys 의 볼록 다각형 + tall)
export default async ({ ev, check, log }) => {
  const LOW = process.env.LOS_LOW !== '0';
  const r = await ev(async () => {
    const g = __g, P = g.player, out = { acts: 0, blockedSpots: 0, firedThroughWall: 0, openSpots: 0, firedInOpen: 0, ex: [], syn: { tried: 0, box: 0, poly: 0, low: 0, after: 0, small: 0, noOpen: 0, left: 0, ex: [] } }, S = out.syn;
    const prep = await import('./geo2d.js').then(m => m.prepPoly, () => null);      // 게임의 다각형 준비 함수(감싸는 원, 감는 방향). 없으면 아래에서 직접 채운다
    const E = () => { dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' })); g.sim(1, 1 / 60); dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE' })); g.sim(1, 1 / 60); };
    for (const key in g.worlds) { g.go(key); g.sim(5, 1 / 60); const w = g.cur, n0 = w.cols.length, p0 = (w.cols.polys || []).length;
      for (const a of w.acts || []) { out.acts++; const fn = a.fn; let n = 0; a.fn = () => { n++; };
        try {
          // ① 있는 벽
          for (let k = 0; k < 24; k++) for (const q of [0.5, 0.8]) { const d = a.r * q, x = a.x + Math.cos(k * Math.PI / 12) * d, z = a.z + Math.sin(k * Math.PI / 12) * d; if (!__h.inB(w, x, z, 0.5) || __h.clear(w, x, z).d < 0.45) continue;
            const wall = __h.sight(w, x, z, a.x, a.z); __h.put(x, z, Math.atan2(a.x - x, a.z - z)); n = 0; E();
            if (wall) { out.blockedSpots++; if (n) { out.firedThroughWall++; if (out.ex.length < 4) out.ex.push([key, a.text, +x.toFixed(1), +z.toFixed(1)]); } } else { out.openSpots++; if (n) out.firedInOpen++; } }
          // ② 끼운 벽. 벽은 플레이어 몸(반지름 0.4 m 안팎)에 닿지 않게 0.62 m 넘게 떼고, 행동 지점을 품지 않게 둔다 → 행동 반경이 0.95 m 보다 작으면 끼울 틈이 없다
          const d = a.r * 0.85; if (d < 0.8) { S.small++; continue; } let done = false;
          for (const k of [0, 2, 4, 6, 1, 3, 5, 7]) { const th = k * Math.PI / 4, ux = Math.cos(th), uz = Math.sin(th), x = a.x + ux * d, z = a.z + uz * d; if (!__h.inB(w, x, z, 0.5) || __h.clear(w, x, z).d < 0.45 || __h.sight(w, x, z, a.x, a.z)) continue;
            const stand = () => { __h.put(x, z, Math.atan2(a.x - x, a.z - z)); return Math.hypot(P.x - x, P.z - z) < 0.05; }, fire = () => { if (!stand()) return -1; n = 0; E(); return n; };
            if (fire() <= 0) continue;                                                // 트인 자리인데도 실행되지 않으면(더 가까운 다른 행동 지점 등) 다른 방향에서 본다
            const dw = Math.max(0.62, d / 2), mx = x - ux * dw, mz = z - uz * dw, axis = k % 2 === 0, hx = axis ? (Math.abs(ux) > 0.5 ? 0.05 : 1.2) : 0.08, hz = axis ? (Math.abs(uz) > 0.5 ? 0.05 : 1.2) : 0.08;
            const box = (tall, top) => { const c = { x0: mx - hx, z0: mz - hz, x1: mx + hx, z1: mz + hz, tall }; if (top) c.top = top; return c; };
            const poly = () => { const Q = [[-0.05, -1.2], [0.05, -1.2], [0.05, 1.2], [-0.05, 1.2]].map(([u, v]) => [mx + ux * u - uz * v, mz + uz * u + ux * v]); Q.tall = true; if (prep) prep(Q); else { Q.c = [mx, mz, 1.21]; Q.s = __h.area(Q) > 0 ? 1 : -1; } return Q; };
            const withCol = (list, c, f) => { list.push(c); try { return f(); } finally { const i = list.indexOf(c); if (i >= 0) list.splice(i, 1); } };
            S.tried++; done = true; const note = what => { if (S.ex.length < 6) S.ex.push([key, a.text, what, +x.toFixed(1), +z.toFixed(1)]); };
            if (withCol(w.cols, box(true), fire) !== 0) { S.box++; note('상자'); }
            if (w.cols.polys && withCol(w.cols.polys, poly(), fire) !== 0) { S.poly++; note('다각형'); }
            if (withCol(w.cols, box(false, 0.75), fire) > 0) S.low++;
            if (fire() > 0) S.after++; break; }
          if (!done) S.noOpen++;
        } finally { a.fn = fn; } }
      S.left += w.cols.length - n0 + (w.cols.polys || []).length - p0; }
    return out; });
  const S = r.syn; log(JSON.stringify(r)); check('행동 지점이 있다', r.acts > 0, r.acts);
  check('벽 너머에서는 행동이 실행되지 않는다(있는 벽)', r.firedThroughWall === 0, `${r.firedThroughWall} / ${r.blockedSpots}`);
  if (r.openSpots) check('벽이 없으면 실행된다', r.firedInOpen > 0, `${r.firedInOpen} / ${r.openSpots}`);
  if (!r.blockedSpots) log('참고: 벽을 사이에 둔 자리가 원래는 없다. 아래의 끼운 벽으로만 판정한다');
  check('끼운 벽으로 시험한 행동 지점이 있다', S.tried > 0, `${S.tried} / ${r.acts} (반경이 작아 못 끼움 ${S.small}, 트인 자리 없음 ${S.noOpen})`);
  check('높은 상자를 끼우면 실행되지 않는다', S.box === 0, `뚫림 ${S.box} / ${S.tried} ${JSON.stringify(S.ex.filter(e => e[2] === '상자'))}`);
  check('높은 다각형을 끼우면 실행되지 않는다', S.poly === 0, `뚫림 ${S.poly} / ${S.tried} ${JSON.stringify(S.ex.filter(e => e[2] === '다각형'))}`);
  if (LOW) check('낮은 물체(tall 아님) 너머는 실행된다', S.low === S.tried, `${S.low} / ${S.tried}`);
  check('벽을 치우면 다시 실행된다', S.after === S.tried, `${S.after} / ${S.tried}`);
  check('끼운 충돌체를 모두 치웠다', S.left === 0, S.left);
};
