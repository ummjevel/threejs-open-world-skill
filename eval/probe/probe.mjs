// probe.mjs — 평가용 공통 측정기. 게임 폴더 하나를 헤드리스 크롬으로 열어 같은 입력을 넣고, 수치와 고정 시점 화면을 남긴다.
//   스킬을 썼는지와 상관없이 똑같이 돈다. 게임에 바라는 것은 window.__eval = { ready, start(), player() } 뿐이다(eval/requests/common.md).
//   쓰는 법: node probe.mjs <게임 폴더> <결과 폴더> [r1|r2|r3]      보통은 chrome-lock.sh 로 감싸서 부른다(eval/README.md 4장)
//   나오는 것: <결과 폴더>/result.json · s0_first.webp … s6_roam_end.webp · 요청별 화면 x_*.webp
//   도는 차례: ① 공통(입력 응답, 화면 7장, 제자리, 점프, 무작위 입력 60초) ② 요청별 측정(r1.mjs · r2.mjs · r3.mjs) ③ 실제 시계로 잰 프레임 시간
//   ①과 ②는 가상 시계(inject.js)로 돈다: 한 프레임 = 1/30 초. CPU 부하가 달라도 같은 입력은 같은 결과를 낸다. ③만 부하의 영향을 받는다.
//   TEST_HOME 에 playwright-core 가 있어야 한다. 기본은 <스킬>/.selftest (selftest.sh 가 만든다).
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), skill = path.resolve(here, '../..');
const [gameArg, outArg, req] = process.argv.slice(2);
if (!gameArg || !outArg) { console.log('쓰는 법: node probe.mjs <게임 폴더> <결과 폴더> [r1|r2|r3]'); process.exit(2); }
const GAME = path.resolve(gameArg), OUT = path.resolve(outArg); fs.mkdirSync(OUT, { recursive: true });
process.env.GAME_DIR = GAME; process.env.TEST_HOME = process.env.TEST_HOME || path.join(skill, '.selftest');
const { launch } = await import(pathToFileURL(path.join(skill, 'scripts/harness/lib.mjs')).href);

const W = 960, H = 540, DT = 1000 / 30, READY_MS = 120000, SEED = 20270101, ORIGIN = 'http://game.test/';
const MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', woff2: 'font/woff2', wasm: 'application/wasm', glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream' };
const QUIET = /GPU stall|GroupMarkerNotSet|favicon/;
const COMBOS = [['KeyW'], ['KeyW', 'KeyD'], ['KeyD'], ['KeyS', 'KeyD'], ['KeyS'], ['KeyS', 'KeyA'], ['KeyA'], ['KeyW', 'KeyA']];
const sleep = ms => new Promise(r => setTimeout(r, ms)), r2 = v => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
const guard = (pr, ms, what = '페이지') => { let t; return Promise.race([pr, new Promise((_, no) => { t = setTimeout(() => no(new Error(`${what}: ${ms / 1000}초 안에 끝나지 않았다`)), ms); })]).finally(() => clearTimeout(t)); };
const unit = v => { const m = Math.hypot(v[0], v[1]); return m > 1e-6 ? [v[0] / m, v[1] / m] : null; };
const rot = (d, a) => [d[0] * Math.cos(a) - d[1] * Math.sin(a), d[0] * Math.sin(a) + d[1] * Math.cos(a)];
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : null; };
const lastPos = rec => { for (let i = rec.length - 1; i >= 0; i--) if (rec[i].p) return { x: rec[i].p[0], y: rec[i].p[1], z: rec[i].p[2] }; return null; };

// 도형: r1~r3 가 함께 쓴다. 상자는 { minX, maxX, minZ, maxZ, top? }, 다각형은 [[x, z], …]
export const geom = {
  inBox: (p, b, shrink = 0) => p[0] > b.minX + shrink && p[0] < b.maxX - shrink && p[2] > b.minZ + shrink && p[2] < b.maxZ - shrink && (b.top === undefined || p[1] < b.top - 0.1),
  inPoly(x, z, P) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; },
  edgeDist(x, z, P) { let best = Infinity; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [ax, az] = P[j], [bx, bz] = P[i], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz)); } return best; },
  // 다각형 안쪽으로 들어간 깊이(m). 밖이면 음수(가장 가까운 변까지의 거리)
  depth(x, z, P) { const d = geom.edgeDist(x, z, P); return geom.inPoly(x, z, P) ? d : -d; },
  centroid: P => [P.reduce((s, p) => s + p[0], 0) / P.length, P.reduce((s, p) => s + p[1], 0) / P.length],
};

const res = { request: req || null, when: new Date().toISOString(), viewport: [W, H], frameDtMs: r2(DT), seed: SEED, files: countFiles(GAME), load: {}, shots: [], phases: {} };
function countFiles(dir) { let count = 0, bytes = 0; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === 'node_modules' || e.name.startsWith('.')) continue; const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else { count++; bytes += fs.statSync(f).size; } } }; try { walk(dir); } catch {} return { count, kB: Math.round(bytes / 1024) }; }

// 게임을 연다. 게임 폴더의 파일은 가로채서 돌려주고, 바깥 주소(CDN)는 그대로 내보내며 센다.
async function open(browser) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }), p = await ctx.newPage();
  const log = { pageErrors: [], consoleErrors: [], missing: [], external: {}, failed: [] };
  p.on('pageerror', e => log.pageErrors.push(`${e.name}: ${e.message}`.slice(0, 240)));
  p.on('console', m => { if (m.type() === 'error' && !QUIET.test(m.text())) log.consoleErrors.push(m.text().slice(0, 240)); });
  p.on('requestfailed', r => { const u = r.url(); if (!u.startsWith(ORIGIN) && !/^(data|blob):/.test(u)) log.failed.push(u.slice(0, 160)); });
  await p.addInitScript({ path: path.join(here, 'inject.js') });
  await p.route('**/*', r => {
    const u = r.request().url().split('#')[0];
    if (!u.startsWith(ORIGIN)) { try { const h = new URL(u).host; log.external[h] = (log.external[h] || 0) + 1; } catch {} return r.continue(); }
    const f = decodeURIComponent(u.slice(ORIGIN.length).split('?')[0]) || 'index.html', fp = path.resolve(GAME, f);
    if (!fp.startsWith(GAME + path.sep) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { if (!QUIET.test(f)) log.missing.push(f); return r.fulfill({ status: 404, body: '' }); }
    return r.fulfill({ path: fp, contentType: MIME[f.split('.').pop().toLowerCase()] || 'application/octet-stream' });
  });
  const t0 = Date.now(); let ready = false; await p.goto(ORIGIN + 'index.html', { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(e => log.pageErrors.push('열지 못했다: ' + String(e.message).split('\n')[0]));
  while (!ready && Date.now() - t0 < READY_MS) { ready = await p.evaluate(() => !!(window.__eval && window.__eval.ready)).catch(() => false); if (!ready) await sleep(250); }
  return { ctx, p, log, ready, readySec: r2((Date.now() - t0) / 1000) };
}

// 화면을 WebP 로 찍는다. playwright 의 screenshot() 은 WebP 를 쓰지 못해서 크롬 개발자 프로토콜을 바로 부른다
const cdps = new WeakMap();
async function snapTo(p, name) { if (!cdps.has(p)) cdps.set(p, await p.context().newCDPSession(p)); const s = await guard(cdps.get(p).send('Page.captureScreenshot', { format: 'webp', quality: 85 }), 60000, '화면 찍기'); fs.writeFileSync(path.join(OUT, name + '.webp'), Buffer.from(s.data, 'base64')); }

// 측정 도구. 요청별 측정(r*.mjs)도 이것을 받는다.
function tools(p) {
  const held = new Set();
  const T = {
    p, DT, geom, combos: COMBOS, out: OUT, dirs: null, speed: {},
    ev: (f, a, ms = 120000) => guard(p.evaluate(f, a), ms),
    async pos() { const a = await T.ev(() => { try { const o = window.__eval.player(); return [o.x, o.y, o.z]; } catch { return null; } }); return a && a.every(Number.isFinite) ? { x: a[0], y: a[1], z: a[2] } : null; },
    step: (n, dt = DT) => T.ev(([n, dt]) => window.__evalClock.step(n, dt), [n, dt]),
    rec: (n, what = null, dt = DT) => T.ev(([n, dt, what]) => window.__evalClock.rec(n, dt, what), [n, dt, what]),
    async keys(list) { for (const k of [...held]) if (!list.includes(k)) { await p.keyboard.up(k); held.delete(k); } for (const k of list) if (!held.has(k)) { await p.keyboard.down(k); held.add(k); } },
    draw: on => T.ev(on => { window.__evalClock.gl.skip = !on; }, on),
    // 화면 한 장: 그리기를 켜고 두 프레임을 돌린 뒤 찍는다. 누르고 있던 키는 그대로 둔다
    async shot(name) {
      await T.draw(true); await T.step(2); const pos = await T.pos(); await snapTo(p, name);
      const gl = await T.ev(() => window.__evalClock.last); await T.draw(false); res.shots.push({ name, file: name + '.webp', at: pos && [r2(pos.x), r2(pos.y), r2(pos.z)], calls: gl && gl.calls, tris: gl && gl.tris });
    },
    async drag(dx, dy = 0) { await p.mouse.move(W / 2, H / 2); await p.mouse.down(); await p.mouse.move(W / 2 + dx, H / 2 + dy, { steps: 10 }); await p.mouse.up(); },
    // 키마다 어느 쪽으로 얼마나 가는지 잰다. 길 찾기(seek)가 이 방향을 쓴다
    async calibrate(frames = 30) {
      // 한 방향: 누른 동안의 위치를 프레임마다 적는다. 속도는 10프레임 창에서 가장 빨랐던 값이다(벽에 막힌 구간과 가속 구간을 뺀다)
      const one = async ks => {
        const a = await T.pos(); await T.keys(ks); const r = (await T.rec(frames)).map(f => f.p); await T.keys([]); await T.step(6); const b = r[r.length - 1]; let best = 0;
        for (let i = 10; i < r.length; i++) if (r[i] && r[i - 10]) best = Math.max(best, Math.hypot(r[i][0] - r[i - 10][0], r[i][2] - r[i - 10][2]));
        return { v: a && b ? [b[0] - a.x, b[2] - a.z] : [0, 0], speed: best / ((10 * DT) / 1000) };
      };
      const w = await one(['KeyW']), s = await one(['KeyS']), a = await one(['KeyA']), d = await one(['KeyD']), wd = await one(['KeyW', 'KeyD']), sa = await one(['KeyS', 'KeyA']);
      const rw = await one(['ShiftLeft', 'KeyW']), rs = await one(['ShiftLeft', 'KeyS']);
      const U = { w: unit(w.v), s: unit(s.v), a: unit(a.v), d: unit(d.v) }, sum = (p, q) => (p && q ? unit([p[0] + q[0], p[1] + q[1]]) : null);
      T.dirs = [U.w, sum(U.w, U.d), U.d, sum(U.s, U.d), U.s, sum(U.s, U.a), U.a, sum(U.w, U.a)];
      const straight = [w.speed, s.speed, a.speed, d.speed];
      T.speed = { w: Math.max(...straight), each: straight, diag: Math.max(wd.speed, sa.speed), run: Math.max(rw.speed, rs.speed) };
      return T.speed;
    },
    // (tx, tz) 로 걸어간다. 여덟 방향 가운데 목표 쪽에 가장 가까운 키를 누르고, 나아가지 못하면 그 방향을 잠깐 빼고 옆으로 돌아 본다.
    //   카메라가 따라 돌며 키의 방향이 바뀌는 게임을 위해, 막히지 않고 간 구간의 실제 방향으로 여덟 방향을 함께 돌린다.
    async seek(tx, tz, o = {}) {
      const { run = false, maxFrames = 900, reach = 1.0, seg = 6, what = null, until = null } = o, route = [], ban = new Map();
      let pos = await T.pos(), frames = 0, stuck = 0, arrived = false, why = '';
      if (!pos || !T.dirs || !T.speed.w) return { arrived, path: route, end: pos, frames, why: '위치나 키의 방향을 알 수 없다' };
      const exp = ((run ? T.speed.run || T.speed.w : T.speed.w) * seg * DT) / 1000;
      while (frames < maxFrames) {
        const dx = tx - pos.x, dz = tz - pos.z, dist = Math.hypot(dx, dz); if (dist < reach) { arrived = true; break; }
        let best = -1, bs = -9; for (let i = 0; i < 8; i++) { if (!T.dirs[i] || ban.get(i) > 0) continue; const s = (T.dirs[i][0] * dx + T.dirs[i][1] * dz) / dist; if (s > bs) { bs = s; best = i; } }
        if (best < 0 || bs < -0.3) { if (ban.size && stuck < 12) { ban.clear(); stuck++; continue; } why = '막혔다'; break; }
        await T.keys([...(run ? ['ShiftLeft'] : []), ...COMBOS[best]]); const r = await T.rec(seg, what); frames += seg; for (const f of r) route.push(f);
        const np = lastPos(r); if (!np) { why = '위치가 숫자가 아니다'; break; }
        const mx = np.x - pos.x, mz = np.z - pos.z, gain = dist - Math.hypot(tx - np.x, tz - np.z);
        for (const [k, v] of ban) { if (v > 1) ban.set(k, v - 1); else ban.delete(k); }
        if (Math.hypot(mx, mz) > exp * 0.85) { const a = Math.atan2(mz, mx) - Math.atan2(T.dirs[best][1], T.dirs[best][0]); if (Math.abs(a) > 0.02) T.dirs = T.dirs.map(d => d && rot(d, a)); }
        if (gain < exp * 0.1) { ban.set(best, 5); if (++stuck >= 12) { why = '막혔다'; break; } } else stuck = 0;
        pos = np; if (until && until(np, r)) { why = '조건이 맞아 멈췄다'; break; }
      }
      await T.keys([]); if (!arrived && !why) why = '시간이 다 됐다'; return { arrived, path: route, end: pos, frames, why };
    },
    async route(points, o = {}) { let last = null, all = []; for (const [x, z] of points) { last = await T.seek(x, z, o); all = all.concat(last.path); if (!last.arrived) break; } return { ...last, path: all }; },
  };
  return T;
}

async function begin(browser) {
  const g = await open(browser), T = tools(g.p);
  if (g.ready) { const e = await T.ev(() => { try { window.__eval.start && window.__eval.start(); return ''; } catch (e) { return String(e); } }); if (e) g.log.pageErrors.push('start(): ' + e.slice(0, 200)); await sleep(1500); }
  return { ...g, T };
}
const virtual = async T => { await T.ev(() => { window.__evalClock.on(); window.__evalClock.gl.skip = true; }); for (let i = 0; i < 60 && !(await T.ev(() => window.__evalClock.pending())); i++) await sleep(250); };   // 이미 예약돼 있던 실제 프레임 콜백이 가상 시계의 줄로 넘어오기를 기다린다(부하가 높으면 1초 넘게 걸린다. 한도 15초)
const clockErrs = T => T.ev(() => window.__evalClock.errs.slice(0, 20)).catch(() => ['페이지가 답하지 않는다']);

async function commonPhase(browser) {
  const g = await open(browser), { p, log } = g, T = tools(p);
  res.load = { ready: g.ready, readySec: g.readySec };
  try {
    await sleep(2000); await snapTo(p, 's0_first'); res.shots.push({ name: 's0_first', file: 's0_first.webp' });
    if (!g.ready) {   // 약속한 객체가 없다. 위치를 쓰는 측정은 하지 못한다. 같은 입력을 실제 시계로 넣고 화면만 남긴다
      res.load.note = 'window.__eval.ready 가 참이 되지 않았다. 화면만 남긴다'; await p.mouse.click(W / 2, H / 2); await sleep(1500);
      const snap = async n => { await snapTo(p, n); res.shots.push({ name: n, file: n + '.webp' }); };
      await snap('s1_start'); await p.keyboard.down('KeyW'); await sleep(4000); await snap('s2_walk'); await p.keyboard.up('KeyW'); return;
    }
    const e = await T.ev(() => { try { window.__eval.start && window.__eval.start(); return ''; } catch (e) { return String(e); } }); if (e) log.pageErrors.push('start(): ' + e.slice(0, 200));
    await sleep(1500); await virtual(T); const p0 = await T.pos(); res.start = p0 && [r2(p0.x), r2(p0.y), r2(p0.z)];
    // ── 고정 시점 화면: 어느 게임에나 같은 입력을 같은 차례로 넣는다 ──
    const loop = await T.step(30); res.load.loopAlive = loop > 0; await T.shot('s1_start');
    // ── 입력 응답: 시작 자리에서 잰다(네 방향과 대각선을 1초씩 갔다가 돌아온다) ──
    const sp = await T.calibrate(30), [kw, ks, ka, kd] = sp.each;
    res.input = { walk: r2(sp.w), forward: r2(kw), back: r2(ks), left: r2(ka), right: r2(kd), diagonal: r2(sp.diag), run: r2(sp.run), allKeysMove: sp.each.every(v => v > 0.3), diagRatio: sp.w > 0.05 ? r2(sp.diag / sp.w) : null, runRatio: sp.w > 0.05 ? r2(sp.run / sp.w) : null };
    await T.keys(['KeyW']); await T.step(120); await T.shot('s2_walk'); await T.keys([]);
    await T.drag(200); await T.step(15); await T.shot('s3_right');
    await T.keys(['ShiftLeft', 'KeyW']); await T.step(120); await T.shot('s4_run'); await T.keys([]);
    await T.drag(400); await T.step(15); await T.shot('s5_back');
    // ── 가만히 두기: 2초 동안 밀려나지 않는다 ──
    await T.step(30); const i0 = await T.pos(), idle = await T.rec(60); res.idle = { driftM: r2(Math.max(0, ...idle.filter(f => f.p && i0).map(f => Math.hypot(f.p[0] - i0.x, f.p[2] - i0.z)))), yRangeM: r2(Math.max(...idle.filter(f => f.p).map(f => f.p[1])) - Math.min(...idle.filter(f => f.p).map(f => f.p[1]))) };
    // ── 점프: 프레임 시간을 바꿔도 높이가 같아야 한다 ──
    res.jump = {}; for (const [name, dt] of [['fps60', 1000 / 60], ['fps30', 1000 / 30], ['fps15', 1000 / 15]]) {
      await T.step(20); const a = await T.pos(); await T.keys(['Space']); const up = await T.rec(Math.max(1, Math.round(200 / dt)), null, dt); await T.keys([]); const rest = await T.rec(Math.round(2300 / dt), null, dt);
      const ys = [...up, ...rest].filter(f => f.p).map(f => f.p[1]); res.jump[name] = a && ys.length ? { heightM: r2(Math.max(...ys) - a.y), endM: r2(ys[ys.length - 1] - a.y) } : null;
    }
    const hs = Object.values(res.jump).filter(Boolean).map(j => j.heightM); res.jump.spreadPct = hs.length === 3 && Math.max(...hs) > 0.05 ? Math.round(((Math.max(...hs) - Math.min(...hs)) / Math.max(...hs)) * 100) : null;
    // ── 무작위 입력 60초(씨앗 고정) ──
    let seed = SEED; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const r0 = await T.pos(); let minY = Infinity, maxY = -Infinity, far = 0, len = 0, bad = 0, prev = r0;
    for (let i = 0; i < 60; i++) {
      const ks = rnd() < 0.1 ? [] : [...COMBOS[Math.floor(rnd() * 8)]]; if (rnd() < 0.4) ks.unshift('ShiftLeft'); if (rnd() < 0.2) ks.push('Space');
      await T.keys(ks); const rr = await T.rec(30);
      for (const f of rr) { if (!f.p) { bad++; continue; } minY = Math.min(minY, f.p[1]); maxY = Math.max(maxY, f.p[1]); if (r0) far = Math.max(far, Math.hypot(f.p[0] - r0.x, f.p[2] - r0.z)); if (prev) len += Math.hypot(f.p[0] - prev.x, f.p[2] - prev.z); prev = { x: f.p[0], z: f.p[2] }; }
    }
    await T.keys([]); const alive = await T.step(5);
    res.roam = { seconds: 60, badPositionFrames: bad, minY: r2(minY), maxY: r2(maxY), fellM: r0 ? r2(Math.max(0, r0.y - minY)) : null, farthestM: r2(far), pathM: r2(len), loopAliveAfter: alive > 0 };
    await T.shot('s6_roam_end');
  } finally {
    res.load = { ...res.load, pageErrors: log.pageErrors.length, consoleErrors: log.consoleErrors.length, frameErrors: (await clockErrs(T)).length, missingFiles: [...new Set(log.missing)], externalHosts: log.external, failedRequests: [...new Set(log.failed)].slice(0, 10), firstErrors: [...log.pageErrors, ...log.consoleErrors, ...(await clockErrs(T))].slice(0, 6) };
    await g.ctx.close().catch(() => {});
  }
}

async function extraPhase(browser) {
  const mod = await import(pathToFileURL(path.join(here, req + '.mjs')).href), g = await begin(browser);
  try {
    if (!g.ready) { res.extra = { note: 'window.__eval 이 없어 요청별 측정을 하지 못했다' }; return; }
    await virtual(g.T); await g.T.step(30); await g.T.calibrate(12); res.extra = await mod.default(g.T, res);
    res.extra.errors = g.log.pageErrors.length + (await clockErrs(g.T)).length;
  } finally { await g.ctx.close().catch(() => {}); }
}

// 실제 시계로 6초 걷는다. 소프트웨어 렌더러와 그때의 CPU 부하가 그대로 들어간 값이라 참고로만 본다.
async function perfPhase(browser) {
  const g = await begin(browser);
  try {
    if (!g.ready) { res.perf = null; return; }
    await g.p.evaluate(() => { window.__evalClock.frames.length = 0; }); await g.p.keyboard.down('KeyW'); await sleep(6000); await g.p.keyboard.up('KeyW');
    const fr = await g.p.evaluate(() => window.__evalClock.frames), gaps = fr.slice(1).map((f, i) => f.t - fr[i].t);
    res.perf = { frames: fr.length, medianMs: r2(median(gaps)), p95Ms: r2(pct(gaps, 0.95)), drawCalls: median(fr.slice(1).map(f => f.calls)), triangles: median(fr.slice(1).map(f => f.tris)) };
  } finally { await g.ctx.close().catch(() => {}); }
}

// 화면마다 밝기와 색의 가짓수를 잰다: 검게 비었거나, 하얗게 탔거나, 한 가지 색뿐인 화면을 찾는다. 앞 화면과의 차이도 잰다(입력에 화면이 반응했는가)
async function imageStats(browser) {
  const ctx = await browser.newContext(), p = await ctx.newPage(); await p.goto('about:blank');
  try {
    for (const s of res.shots) {
      const b64 = fs.readFileSync(path.join(OUT, s.file)).toString('base64');
      const st = await p.evaluate(async b64 => {
        const img = new Image(); img.src = 'data:image/webp;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = 240; c.height = 135; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 240, 135);
        const d = g.getImageData(0, 0, 240, 135).data, n = d.length / 4, seen = new Set(); let sum = 0, black = 0, white = 0, diff = 0; const prev = window.__prev;
        for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; sum += l; if (l < 12) black++; if (l > 245) white++; seen.add(((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4)); if (prev) diff += (Math.abs(d[i] - prev[i]) + Math.abs(d[i + 1] - prev[i + 1]) + Math.abs(d[i + 2] - prev[i + 2])) / 3; }
        window.__prev = d; return { luma: Math.round(sum / n), blackPct: Math.round((black / n) * 100), whitePct: Math.round((white / n) * 100), colors: seen.size, diffPrev: prev ? Math.round((diff / n / 255) * 1000) / 10 : null };
      }, b64);
      Object.assign(s, st, { flags: [st.blackPct > 60 && '검은 화면', st.whitePct > 25 && '하얗게 탐', st.colors < 12 && '단색'].filter(Boolean) });
    }
  } finally { await ctx.close().catch(() => {}); }
}

const browser = await launch(), t0 = Date.now();
const phase = async (name, f, ms) => { const t = Date.now(); try { await guard(f(browser), ms, name + ' 단계'); res.phases[name] = { ok: true, sec: r2((Date.now() - t) / 1000) }; } catch (e) { res.phases[name] = { ok: false, sec: r2((Date.now() - t) / 1000), error: String(e.message).split('\n')[0].slice(0, 240) }; } console.log(name, JSON.stringify(res.phases[name])); };
try {
  await phase('common', commonPhase, 600000);
  if (req) await phase('extra', extraPhase, 600000);
  await phase('perf', perfPhase, 180000);
  await phase('images', imageStats, 60000);
} finally { await browser.close().catch(() => {}); }
res.totalSec = r2((Date.now() - t0) / 1000);
fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(res, null, 1));
console.log(`끝: ${res.totalSec}초 · 준비 ${res.load.ready ? res.load.readySec + '초' : '안 됨'} · 화면 ${res.shots.length}장 · ${path.join(OUT, 'result.json')}`);
process.exit(0);
