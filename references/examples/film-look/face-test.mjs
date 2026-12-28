import fs from 'node:fs';
export default async ({ p, ev }) => { await p.waitForTimeout(2500);
  const r = await ev(async () => {
    const g = __g, P = g.player, core = await import('./core.js'), { camera, composer, renderer, THREE } = __q, w = core.ctx.cur, E = renderer.domElement, out = {}, log = [], ok = (n, c, v = '') => log.push((c ? 'OK  ' : 'BAD ') + n + ' ' + v);
    const { say } = await import('./runner.js'); core.setHour(11);
    // 멀쩡히 서 있는 진짜 모델 두 명을 플레이어 앞에 세운다
    const { addRunner } = await import('./runner.js'); const { AV } = await import('./avatars.js').catch(() => ({})), rk = AV ? AV.map((a, i) => [i, a]).filter(([, a]) => a && (a.rb || /rb|pk/i.test(JSON.stringify(a).slice(0, 80)))) : []; log.push('인물 ' + (AV ? AV.length : '?'));
    const hs = []; for (let i = 0; i < 60 && hs.length < 2; i++) { const h = addRunner(w, i, P.x, P.z + 2, 0, { look: true }); if (h.bones && h.bones.Bip01_LEye && hs.every(o => o.fem !== h.fem)) hs.push(h); else { w.group.remove(h.g); w.humans.splice(w.humans.indexOf(h), 1); } }
    ok('얼굴 뼈가 있는 두 사람', hs.length === 2); const h = hs[0]; const put = (h, a, d) => { h.x = P.x + Math.sin(P.heading + a) * d; h.z = P.z + Math.cos(P.heading + a) * d; h.heading = P.heading + a + Math.PI; };
    const sim = (n, dt = 1 / 60, f) => { for (let i = 0; i < n; i++) { put(h, 0, 1.6); if (hs[1]) put(hs[1], 0.7, 2.2); g.sim(1, dt); f && f(i); } };
    sim(30); const F = h.face; ok('얼굴이 붙었다', F && !F.none && F.on, F && F.mode);
    // 머리 기준 앞 방향 확인
    const hf = h.cal && h.cal.hf; ok('머리 뼈의 앞 = Y', hf && hf.y > 0.95, hf && [hf.x, hf.y, hf.z].map(v => v.toFixed(2)).join());
    // 1) 깜박임: 30초
    let n = 0, was = false, mx = 0, closed = 0, N = 0, darts = 0; const g1 = []; sim(1800, 1 / 60, () => { const k = F.lid; N++; if (k > 0.5) closed++; if (k > 0.9 && !was) { n++; was = true; } if (k < 0.1) was = false; mx = Math.max(mx, Math.abs(F.le.position ? F.lt.position.x - F.lt.userData.p0 : 0)); g1.push(F.y); if (F.t < F.d) darts++; });
    ok('30초에 깜박임 5~18번', n >= 5 && n <= 18, n); ok('감은 시간 비율 2~8%', closed / N > 0.01 && closed / N < 0.08, (100 * closed / N).toFixed(1) + '%'); ok('위 눈꺼풀 이동 1.15', Math.abs(mx - 1.15) < 0.02, mx.toFixed(2));
    let v = 0; for (let i = 1; i < g1.length; i++) v = Math.max(v, Math.abs(g1[i] - g1[i - 1]) * 60); ok('눈은 대부분 머문다(옮기는 시간 10% 아래)', darts / g1.length < 0.1 && darts > 5, (100 * darts / g1.length).toFixed(1) + '%');   // 눈의 속도로 재지 않는다: 고개가 흔들리는 만큼 눈이 반대로 돌기 때문이다
    ok('옮길 때는 빠르다(초당 1rad 이상)', v > 1, v.toFixed(1));
    // 2) 눈이 플레이어를 본다
    let err = 0, m = 0; const a = new THREE.Vector3(), q = new THREE.Quaternion(); sim(300, 1 / 60, i => { if (i < 60 || F.mode !== 'see' || F.t < F.d) return; F.head.getWorldPosition(a); F.head.getWorldQuaternion(q); const f = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), F.y)); f.applyQuaternion(q); const t = new THREE.Vector3(P.x - a.x, 0, P.z - a.z).normalize(); f.y = 0; f.normalize(); err += Math.acos(Math.min(1, f.dot(t))); m++; }); ok('시선과 플레이어 방향의 차이', m > 50 && err / m < 0.13, m + '프레임 평균 ' + (err / m).toFixed(3) + ' rad');
    // 3) 말할 때 턱
    let jm = 0, jn = 0, pj = 0; say(h, '안녕하세요. 오늘은 날이 참 좋네요.', 3); sim(200, 1 / 60, i => { jm = Math.max(jm, F.ja); if (F.ja > 0.3 && pj <= 0.3) jn++; pj = F.ja; if (i === 40) out.talk0 = 1; }); ok('말하는 동안 턱이 열린다', jm > 0.4 && jn >= 3, jm.toFixed(2) + ' 열림 ' + jn); sim(30); ok('끝나면 닫힌다', F.ja < 0.02 && !h.mouth, F.ja.toFixed(3));
    // 화면
    const cap = (n, tgt, dist, yawOff = 0) => { const hp = new THREE.Vector3(); tgt.bones.Bip01_Head.getWorldPosition(hp); const y = tgt.heading + yawOff; P.h.g.visible = false; camera.position.set(hp.x + Math.sin(y) * dist, hp.y + 0.1, hp.z + Math.cos(y) * dist); camera.lookAt(hp.x, hp.y + 0.08, hp.z); const fv = camera.fov; camera.fov = 26; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); w.group.updateMatrixWorld(true); composer.render(); camera.fov = fv; camera.updateProjectionMatrix(); out[n] = E.toDataURL('image/jpeg', 0.92); P.h.g.visible = true; };
    delete out.talk0; const FM = __face, set = (h, y, p, lid, jaw) => { const F = h.face; FM.eye(F.le, y, p); FM.eye(F.re, y, p); FM.lids(F, lid, -p); if (jaw !== undefined) F.jaw.quaternion.copy(F.jaw.userData.q0).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), FM.EYES.jaw * jaw)); };
    for (const [i, H] of hs.entries()) { if (!H.face || H.face.none) continue; for (const [n, y, p, l, j] of [['a', 0, 0, 0, 0], ['b', 0.4, 0, 0, 0], ['c', -0.4, 0, 0, 0], ['d', 0, -0.2, 0, 0], ['e', 0, 0, 0.5, 0], ['f', 0, 0, 1, 0], ['g', 0, 0, 0, 0.5], ['h', 0, 0, 0, 1]]) { set(H, y, p, l, j); cap('face' + i + n, H, 0.95); } set(H, 0, 0, 0, 0); }
    // 4) 멀어지면 처음 값으로 돌아온다
    const px = P.x; F.y = 0.3; for (let i = 0; i < 30; i++) { h.x = P.x + 40; h.z = P.z; g.sim(1, 1 / 60); } ok('멀어지면 쉰다', !F.on && Math.abs(F.lt.position.x - F.lt.userData.p0) < 1e-6 && F.le.quaternion.angleTo(F.le.userData.q0) < 5e-3, [F.on, h.face === F, (F.lt.position.x - F.lt.userData.p0).toFixed(4), F.le.quaternion.angleTo(F.le.userData.q0).toFixed(5), h.x - P.x].join());
    ok('이름', true, hs.map(h => h.o.name || h.o.key || '?').join());
    return { out, log }; });
  for (const k in r.out) fs.writeFileSync(`shots/${k}.jpg`, Buffer.from(r.out[k].split(',')[1], 'base64')); console.log(r.log.join('\n')); if (r.log.some(l => l.startsWith('BAD'))) process.exitCode = 1; };
