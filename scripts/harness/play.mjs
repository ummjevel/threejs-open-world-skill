// play.mjs — 헤드리스 시험 실행기. 게임을 시험 모드(window.__TEST)로 띄우고 시나리오를 돌린다.
//   쓰는 법: GAME_DIR=<게임> TEST_HOME=<시험 폴더> [TEST_OPTS='{"worlds":["town"],"q":0}'] [VW=640 VH=400] node play.mjs 시나리오.mjs
//   보통은 run-test.sh 로 부른다(동시에 도는 수를 제한한다).
//   시나리오: export default async ({ p, ev, shot, check, press, sim, log }) => { … }
//     ev(함수, 인자) 페이지 안에서 실행 · sim(프레임, dt) 갱신만 · press('KeyE') 키 한 번 · shot('이름') 화면 저장 · check('이름', 참/거짓, 덧붙일 값) 판정
//   끝 코드: 0 통과 · 1 실패한 판정, 예외, 없는 파일이 있음 · 2 뜨지 않음
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch, serve, CFG, ORIGIN, quiet, FATAL } from './lib.mjs';

const file = process.argv[2]; if (!file) { console.log('쓰는 법: node play.mjs 시나리오.mjs'); process.exit(2); }
const here = path.dirname(fileURLToPath(import.meta.url)), scn = [path.resolve(file), path.join(here, 'scenarios', file), path.join(here, 'scenarios', file + '.mjs')].find(f => fs.existsSync(f)); if (!scn) { console.log('시나리오가 없다:', file); process.exit(2); }
const b = await launch(), p = await b.newPage({ viewport: { width: CFG.w, height: CFG.h } }); let errs = 0, fails = 0, ready = false, fatal = null;
p.on('console', m => { if (m.type() === 'error' && !quiet(m.text())) console.log('ERR', m.text().slice(0, 400)); });
p.on('pageerror', e => { errs++; const t = `${e.name}: ${e.message}`; console.log('PAGEERR', t.slice(0, 300), (e.stack || '').split('\n')[1] || ''); if (!ready && FATAL.test(t)) fatal = t; });
await p.addInitScript(o => { window.__TEST = o; }, process.env.TEST_OPTS ? JSON.parse(process.env.TEST_OPTS) : true);
await p.addInitScript({ path: path.join(here, 'page-helpers.js') });
const stat = await serve(p), t0 = Date.now(); await p.goto(ORIGIN + 'index.html');
while (!ready && !fatal && Date.now() - t0 < CFG.readyMs) { ready = await p.evaluate(() => !!window.ready).catch(() => false); if (!ready) await new Promise(r => setTimeout(r, 250)); }
if (!ready) { console.log(fatal ? '모듈이 읽히지 않아 멈춘다(문법이나 import 이름을 본다)' : `준비되지 않았다(${CFG.readyMs / 1000}초). window.ready = true 를 언제 넣는지 본다`); await b.close(); process.exit(2); }
console.log(`준비 ${((Date.now() - t0) / 1000).toFixed(1)}초`);

const ev = (f, a) => p.evaluate(f, a), check = (name, ok, more = '') => { if (!ok) fails++; console.log(ok ? '통과' : '실패', name, typeof more === 'string' ? more : JSON.stringify(more)); return ok; };
const shot = async n => { fs.mkdirSync(CFG.shots, { recursive: true }); const f = path.join(CFG.shots, n + '.jpg'); await ev(() => __g.step(1)); await p.screenshot({ path: f, type: 'jpeg', quality: 80 }); console.log('화면', f); };
const press = code => ev(c => { dispatchEvent(new KeyboardEvent('keydown', { code: c })); __g.sim(1, 1 / 60); dispatchEvent(new KeyboardEvent('keyup', { code: c })); }, code), sim = (n = 30, dt = 1 / 30) => ev(([n, dt]) => { __g.sim(n, dt); }, [n, dt]);
try { await (await import(pathToFileURL(scn).href)).default({ p, ev, shot, check, press, sim, log: (...a) => console.log(...a) }); } catch (e) { fails++; console.log('시나리오 예외:', String(e.message).split('\n')[0]); }
if (stat.miss.length) console.log('없는 파일(실패로 센다. 없어도 되는 파일은 MISS_OK 정규식에 넣는다):', [...new Set(stat.miss)].join(', '));
console.log(`끝: 실패 ${fails}, 페이지 예외 ${errs}, 없는 파일 ${stat.miss.length}`); await b.close(); process.exit(fails || errs || stat.miss.length ? 1 : 0);
