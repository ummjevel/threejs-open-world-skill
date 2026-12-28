// seat-check.mjs — 앉은 사람의 등이 의자 등받이를 얼마나 뚫는지 잰다. 뼈 위치가 아니라 실제 살갗 정점(스키닝 뒤)으로 잰다.
//   왜: 뼈로 재면 등 두께(옷·머리카락)를 놓친다. 실제로 최대 17.8 cm, 중앙값 9.1 cm 뚫려 있던 것을 이 방법으로 찾았다.
//   환경변수: Z0=-0.25(의자 가운데에서 등받이 앞면까지, 앞이 +) · K=-0.131(높이에 따른 기울기) · REF=0.82(기울기 기준 높이) · Y0=0.58 Y1=1.06(재는 높이) · HW=0.21(등받이 반폭) · N=6(재는 횟수) · WARM=120(자리를 옮긴 뒤 기다리는 프레임. 이 값을 900 으로 늘렸을 때만 통과하면, 보정이 늦게 끝나는 것이다) · LIMIT=0.03(허용 m)
//   보이는 사람만 잰다. 멀어서 숨긴 사람은 게임이 자세 보정을 미뤄 두므로, 억지로 보이게 해서 재면 없는 문제가 나온다. 그래서 플레이어를 자리 근처로 옮겨 가며 잰다.
//   필요한 것: w.seats = [[x, z, 방향], …], 앉은 사람 h.ai.role === 'sit' (또는 __g.seated() 가 [{ h, seat }] 를 돌려준다)
export default async ({ p, ev, check, log }) => { await p.waitForTimeout(3000);                            // 늦게 불러오는 인물 모델을 기다린다
  const E = (k, d) => +(process.env[k] || d), O = { Z0: E('Z0', -0.25), K: E('K', -0.131), REF: E('REF', 0.82), Y0: E('Y0', 0.58), Y1: E('Y1', 1.06), HW: E('HW', 0.21), N: E('N', 6), WARM: E('WARM', 120) }, LIMIT = E('LIMIT', 0.03); let any = false;
  for (const key of await ev(() => Object.keys(__g.worlds).filter(k => (__g.worlds[k].seats || []).length || __g.seated))) {
    const r = await ev(([key, O]) => {
      const g = __g, T = __q.THREE, v = new T.Vector3(), out = {}; g.go(key); g.sim(10, 1 / 30); const w = g.cur; let n = 0;
      for (let t = 0; t < O.N; t++) { const at = (w.seats || [])[Math.floor((t + 0.5) / O.N * w.seats.length)], o = at && __h.open(w, at[0], at[1], 0.6, 12); if (o) __h.put(o.x, o.z); g.sim(O.WARM, 1 / 30);
        const L = g.seated ? g.seated() : w.humans.filter(h => h !== g.player.h && h.ai && h.ai.role === 'sit' && !h.ai.busy && !h.k).map(h => ({ h, seat: w.seats.reduce((b, s) => { const d = Math.hypot(s[0] - h.x, s[1] - h.z); return d < b[0] ? [d, s] : b; }, [0.3, null])[1] })).filter(o => o.seat);
        for (const { h, seat: s } of L) { const sn = Math.sin(s[2]), cs = Math.cos(s[2]); if (!h.g.visible) continue; h.g.updateMatrixWorld(true); let pen = -9, py = 0; n++;
          h.g.traverse(o => { if (!o.isSkinnedMesh || !o.visible) return; const c = o.geometry.attributes.position.count; for (let i = 0; i < c; i += 2) { o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld); if (v.y < O.Y0 || v.y > O.Y1) continue; const dx = v.x - s[0], dz = v.z - s[1]; if (Math.abs(dx * cs - dz * sn) > O.HW) continue; const d = O.Z0 + O.K * (v.y - O.REF) - (dx * sn + dz * cs); if (d > pen) { pen = d; py = v.y; } } });
          if (pen > -9) { const k = h.av ?? h.name ?? 'h'; if (pen > (out[k] ? out[k].pen : -9)) out[k] = { pen, y: +py.toFixed(2), at: [+h.x.toFixed(1), +h.z.toFixed(1)] }; } } }
      const a = Object.entries(out).sort((x, y) => y[1].pen - x[1].pen), cm = v => +(v * 100).toFixed(1); return { world: key, measured: n, kinds: a.length, maxCm: a.length ? cm(a[0][1].pen) : null, medianCm: a.length ? cm(a[a.length >> 1][1].pen) : null, over1cm: a.filter(x => x[1].pen > 0.01).length, worst: a.slice(0, 4).map(([k, v]) => ({ who: k, cm: cm(v.pen), y: v.y, at: v.at })) };
    }, [key, O]);
    if (r.measured) { any = true; check('등받이 ' + key, r.maxCm / 100 <= LIMIT, r); }
  }
  if (!any) log('앉은 사람이 없어 재지 않았다');
};
