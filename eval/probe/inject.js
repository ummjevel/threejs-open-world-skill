// inject.js — 게임보다 먼저 페이지에 들어가서 시계와 그리기 호출을 감싼다. probe.mjs 가 addInitScript 로 넣는다.
//   왜 시계를 감싸나: 소프트웨어 렌더러의 프레임 수는 그때그때의 CPU 부하에 따라 달라진다. 같은 입력이 같은 결과를 내도록,
//     준비가 끝난 뒤에는 requestAnimationFrame 을 측정기가 직접 돌리고 performance.now 와 Date.now 를 그 걸음에 맞춘다(가상 시계).
//   왜 그리기를 감싸나: 프레임마다 그리기 호출 수와 삼각형 수를 센다. 화면을 찍지 않는 구간에서는 그리기를 건너뛰어 시간을 아낀다(skip).
(() => {
  if (window.__evalClock) return;
  const perf = performance, realNow = perf.now.bind(perf), realDate = Date.now, realRAF = window.requestAnimationFrame.bind(window), realCAF = window.cancelAnimationFrame.bind(window);
  let virt = false, t = 0, dateBase = 0, id = 1e6, lastTs = -1; const q = new Map();
  const G = { calls: 0, tris: 0, skip: false }, frames = [];   // frames: 실제 시계로 돌 때 프레임마다 { t, calls, tris }
  const arr = o => o && isFinite(o.x) && isFinite(o.y) && isFinite(o.z) ? [+o.x.toFixed(4), +o.y.toFixed(4), +o.z.toFixed(4)] : null;
  const C = window.__evalClock = {
    errs: [], last: null, frames, gl: G,
    pending: () => q.size,
    on() { if (!virt) { virt = true; t = realNow(); dateBase = realDate() - t; } },
    // step(n, dtMs): 가상 시계를 dtMs 씩 n 번 나아가며, 그때까지 예약된 콜백을 부른다. 돌린 콜백 수를 돌려준다(0 이면 게임의 루프가 멈춘 것이다)
    step(n, dtMs) {
      let ran = 0;
      for (let i = 0; i < n; i++) {
        t += dtMs; const run = [...q.values()]; q.clear(); G.calls = 0; G.tris = 0;
        for (const f of run) { try { f(t); ran++; } catch (e) { C.errs.push(String((e && e.stack) || e).slice(0, 300)); } }
      }
      C.last = { calls: G.calls, tris: Math.round(G.tris) }; return ran;
    },
    // rec(n, dtMs, what): 한 프레임씩 나아가며 위치를 적는다. what = { feet, cam } 이면 __eval.feet(), __eval.camera() 도 적는다
    rec(n, dtMs, what) {
      const out = [], e = window.__eval, get = f => { try { return f(); } catch { return null; } };
      for (let i = 0; i < n; i++) {
        C.step(1, dtMs); const r = { p: arr(get(() => e.player())) };
        if (what && what.feet && e.feet) { const f = get(() => e.feet()); r.f = f ? [arr(f.l), arr(f.r)] : null; }
        if (what && what.cam && e.camera) r.c = arr(get(() => e.camera()));
        out.push(r);
      }
      return out;
    },
  };
  window.requestAnimationFrame = f => {
    if (virt) { q.set(++id, f); return id; }
    return realRAF(ts => {
      if (ts !== lastTs) { frames.push({ t: ts, calls: G.calls, tris: Math.round(G.tris) }); if (frames.length > 6000) frames.shift(); G.calls = 0; G.tris = 0; lastTs = ts; }
      if (virt) { q.set(++id, f); return; }   // 가상 시계로 넘어간 뒤에 도착한 콜백은 줄에 세운다
      f(ts);
    });
  };
  window.cancelAnimationFrame = i => { if (!q.delete(i)) realCAF(i); };
  perf.now = () => (virt ? t : realNow());
  Date.now = () => (virt ? Math.round(dateBase + t) : realDate());

  const tri = (mode, n) => (mode === 4 ? n / 3 : mode === 5 || mode === 6 ? Math.max(0, n - 2) : 0);
  for (const K of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!K) continue; const proto = K.prototype;
    const wrap = (name, count) => { const o = proto[name]; if (!o) return; proto[name] = function (...a) { G.calls++; G.tris += count(a); if (G.skip) return; return o.apply(this, a); }; };
    wrap('drawArrays', a => tri(a[0], a[2])); wrap('drawElements', a => tri(a[0], a[1])); wrap('drawRangeElements', a => tri(a[0], a[3]));
    wrap('drawArraysInstanced', a => tri(a[0], a[2]) * a[3]); wrap('drawElementsInstanced', a => tri(a[0], a[1]) * a[4]);
  }
})();
