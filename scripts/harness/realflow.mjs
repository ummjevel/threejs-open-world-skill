// realflow.mjs — 실제 흐름 시험. 시험 모드를 쓰지 않는다: iframe 안에서 시작 단추를 누르고, 메뉴를 네 가지 길로 여닫고, 걸어 본다.
//   왜: 시험 모드는 시작 화면을 건너뛴다. 그래서 시작 화면과 메뉴의 id 가 겹쳐 게임을 시작하지 못하는 문제를 놓친 적이 있다.
//   쓰는 법: GAME_DIR=<게임> TEST_HOME=<시험 폴더> node realflow.mjs      화질은 ?q=0 으로 낮춘다(높은 화질은 헤드리스 크롬이 메모리 부족으로 죽는다)
//   화면 요소 이름이 다르면 FLOW 로 바꾼다: FLOW='{"start":"#start","title":"#title","menu":"#tabmenu","close":"#tabmenu .x","hint":"#hint","key":"Tab","walk":"w","probe":"#goal","query":"?q=0"}'
//   probe = 걸으면 글자가 바뀌는 요소(남은 거리 등). 없으면 ""
import fs from 'node:fs'; import path from 'node:path';
import { launch, serve, CFG, ORIGIN, quiet } from './lib.mjs';

const F = { start: '#start', title: '#title', menu: '#tabmenu', close: '#tabmenu .x', hint: '#hint', key: 'Tab', walk: 'w', probe: '#goal', query: '?q=0', ...JSON.parse(process.env.FLOW || '{}') };
const b = await launch(), p = await b.newPage({ viewport: { width: 680, height: 460 } }); let fails = 0, errs = 0; const wait = ms => p.waitForTimeout(ms);
const check = (n, ok, more = '') => { if (!ok) fails++; console.log(ok ? '통과' : '실패', n, more); };
p.on('console', m => { if (m.type() === 'error' && !quiet(m.text())) console.log('ERR', m.text().slice(0, 300)); }); p.on('pageerror', e => { errs++; console.log('PAGEERR', e.message); });
await p.addInitScript(() => { try { Object.defineProperty(window, 'devicePixelRatio', { get: () => 0.5 }); } catch {} });   // 그릴 픽셀을 줄인다
const OUT = 'http://outer.test/'; const stat = await serve(p, { [OUT]: `<body style="margin:0;background:#222"><button id="outside">바깥</button><iframe id="g" src="${ORIGIN}index.html${F.query}" style="display:block;width:680px;height:420px;border:0" allow="autoplay; fullscreen"></iframe></body>` });
await p.goto(OUT); const f = await (await p.waitForSelector('#g')).contentFrame();
const ok = await f.waitForFunction(s => { const e = document.querySelector(s); return e && !e.disabled && getComputedStyle(e).display !== 'none'; }, F.start, { timeout: CFG.readyMs }).then(() => true, () => false); check('시작 단추가 켜진다', ok); if (!ok) { await b.close(); process.exit(1); }
const seen = s => f.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(), c = getComputedStyle(e); return c.display !== 'none' && c.visibility !== 'hidden' && +c.opacity > 0.05 && r.width > 0 && r.height > 0; }, s);
const dup = await f.evaluate(() => { const n = {}; for (const e of document.querySelectorAll('[id]')) n[e.id] = (n[e.id] || 0) + 1; return Object.keys(n).filter(k => n[k] > 1); }); check('겹치는 id 가 없다', !dup.length, dup.join(', '));
check('시작 전에는 메뉴가 닫혀 있다', !(await seen(F.menu))); await f.click(F.start, { timeout: 20000 }).catch(() => {}); await wait(1500); check('시작하면 첫 화면이 사라진다', !(await seen(F.title)));
const key = async k => { await p.keyboard.press(k); await wait(500); };
await key(F.key); check(`${F.key} 로 열린다`, await seen(F.menu)); fs.mkdirSync(CFG.shots, { recursive: true }); await p.screenshot({ path: path.join(CFG.shots, 'real_menu.jpg'), type: 'jpeg', quality: 80 });
await key(F.key); check(`${F.key} 로 닫힌다`, !(await seen(F.menu))); await key(F.key); await key('Escape'); check('Esc 로 닫힌다', !(await seen(F.menu)));
await key(F.key); await f.click(F.close, { timeout: 8000 }).catch(() => {}); await wait(400); check('닫기 단추로 닫힌다', !(await seen(F.menu)));
await key(F.key); await f.click(F.menu, { position: { x: 4, y: 4 }, timeout: 8000 }).catch(() => {}); await wait(400); check('바깥을 눌러 닫힌다', !(await seen(F.menu)));
if (F.hint) { await f.click(F.hint, { timeout: 8000 }).catch(() => {}); await wait(400); check('안내 글자를 눌러 열린다', await seen(F.menu)); await key('Escape'); }
if (F.probe) { const t = () => f.evaluate(s => document.querySelector(s)?.textContent, F.probe), a = await t(); await p.keyboard.down(F.walk); await wait(2500); await p.keyboard.up(F.walk); const z = await t(); check('메뉴를 닫은 뒤 걸을 수 있다', a !== z, `${a} → ${z}`); }
// 걷는 키를 누른 채 마우스로 메뉴를 열면 keydown 이 오지 않는다. 이때도 캐릭터는 멈춰야 한다(메뉴 뒤에서 계속 걸어가던 결함)
if (F.probe && F.hint) { const t = () => f.evaluate(s => document.querySelector(s)?.textContent, F.probe); await p.keyboard.down(F.walk); await wait(1200); await f.click(F.hint, { timeout: 8000, force: true }).catch(() => {}); await wait(600); const a = await t(), open = await seen(F.menu); await wait(1800); const z = await t(); await p.keyboard.up(F.walk);
  check('걷는 중에 안내 글자를 눌러도 메뉴가 열린다', open); check('메뉴가 열려 있는 동안 캐릭터가 멈춰 있다', a === z, `${a} → ${z}`); await key('Escape'); }
await p.screenshot({ path: path.join(CFG.shots, 'real_play.jpg'), type: 'jpeg', quality: 80 }); if (stat.miss.length) console.log('없는 파일:', [...new Set(stat.miss)].join(', '));
console.log(`끝: 실패 ${fails}, 페이지 예외 ${errs}, 없는 파일 ${stat.miss.length}`); await b.close(); process.exit(fails || errs || stat.miss.length ? 1 : 0);
