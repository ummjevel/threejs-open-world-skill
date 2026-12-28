// monkey.mjs — 무작위 조작 안정성 시험. 월드마다 SEC 초(게임 시간) 동안 키를 마구 누르고 NaN · 예외 · 끼임을 센다. 씨앗이 고정이라 되풀이할 수 있다.
//   환경변수: SEC=60 · SEED=1234 · TAP='KeyJ,KeyK,KeyE' (한 번 누르는 키) · HOLD='KeyW,KeyA,…' (누르고 있는 키)
//   끼임(stuck)은 벽을 향해 걷고 있을 때도 세므로 0 이 아니어도 된다. 지난번보다 크게 늘었는지만 본다.
export default async ({ p, ev, check }) => {
  await p.waitForTimeout(500); const SEC = +(process.env.SEC || 60), SEED = +(process.env.SEED || 1234);
  const hold = (process.env.HOLD || 'KeyW,KeyA,KeyD,KeyS,ArrowUp,ArrowLeft,ShiftLeft,Space').split(','), tap = (process.env.TAP || 'KeyE,KeyJ,KeyK,KeyF,KeyQ,KeyR,KeyZ,KeyC').split(',');
  for (const key of await ev(() => Object.keys(__g.worlds))) {
    const r = await ev(([key, SEC, SEED, hold, tap]) => {
      const g = __g, P = g.player; let s = SEED; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647; if (P.veh && g.toggleVehicle) g.toggleVehicle(); g.go(key); g.sim(20, 1 / 30);
      let nan = 0, ex = 0, dist = 0, stuck = 0, frames = 0, lx = P.x, lz = P.z; const msg = {}, t0 = performance.now(), note = e => { ex++; const m = (e.stack || e.message).split('\n').slice(0, 2).join(' | ').slice(0, 220); msg[m] = (msg[m] || 0) + 1; };
      for (let i = 0; i < SEC * 2; i++) {
        for (const k of hold) g.keys[k] = rnd() < (k === 'KeyW' ? 0.7 : 0.16); if (rnd() < 0.8) g.cam.yaw += (rnd() - 0.5) * 1.2;
        if (rnd() < 0.5) { const c = tap[Math.floor(rnd() * tap.length)]; try { dispatchEvent(new KeyboardEvent('keydown', { code: c })); g.sim(1, 1 / 30); dispatchEvent(new KeyboardEvent('keyup', { code: c })); } catch (e) { note(e); } }
        try { g.sim(15, 1 / 30); frames += 15; } catch (e) { note(e); }
        if (![P.x, P.z, P.jy || 0, P.heading, P.sp || 0].every(Number.isFinite)) { nan++; Object.assign(P, { x: lx, z: lz, jy: 0, sp: 0, heading: 0 }); } for (const h of g.cur.humans || []) if (!Number.isFinite(h.x + h.z)) { nan++; h.x = h.z = 0; }
        const d = Math.hypot(P.x - lx, P.z - lz); if (g.cur.key !== key) g.go(key); else { dist += Math.min(d, 60); if (g.keys.KeyW && d < 0.05 && !P.busy && !(P.down > 0)) stuck++; } lx = P.x; lz = P.z;
      }
      for (const k of hold) g.keys[k] = false; g.sim(30, 1 / 30); return { world: key, nan, exceptions: ex, messages: msg, meters: Math.round(dist), stuckHalfSec: stuck, msPerFrame: +((performance.now() - t0) / Math.max(1, frames)).toFixed(2) };
    }, [key, SEC, SEED, hold, tap]);
    check('무작위 조작 ' + key, r.nan === 0 && r.exceptions === 0 && r.meters > 1, r);
  }
};
