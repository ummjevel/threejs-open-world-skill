// shot.mjs — 화면 한 장을 WebP 로 찍거나, 이미 있는 JPG·PNG 를 WebP 로 바꾼다. 두 조건의 실행에 똑같이 준다.
//   찍기:   node shot.mjs <게임 폴더 또는 주소> <나올 파일.webp> [--wait 밀리초=1500] [--size 960x540] [--js "찍기 전에 페이지에서 돌릴 코드"]
//   바꾸기: node shot.mjs --convert <그림 파일…>      같은 자리에 확장자만 .webp 로 바꾼 파일을 만든다
//   게임 폴더를 주면 서버 없이 연다. window.__eval.ready 가 참이 될 때까지(한도 90초) 기다리고, --js 를 돌리고, --wait 만큼 더 기다린 뒤 찍는다.
//   이 파일 옆의 node_modules 에 playwright-core 가 있어야 한다. 크롬은 CHROME_PATH 또는 기본 설치 자리에서 찾는다.
import fs from 'node:fs'; import path from 'node:path'; import { chromium } from 'playwright-core';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i < 0 ? d : a.splice(i, 2)[1]; };
const convert = a[0] === '--convert', wait = +opt('--wait', 1500), [W, H] = opt('--size', '960x540').split('x').map(Number), js = opt('--js', '');
if (a.length < 2) { console.log('쓰는 법: node shot.mjs <게임 폴더 또는 주소> <나올 파일.webp> [--wait 밀리초] [--size 960x540] [--js "코드"]  ·  node shot.mjs --convert <그림 파일…>'); process.exit(2); }
const MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', wav: 'audio/wav', woff2: 'font/woff2', wasm: 'application/wasm', glb: 'model/gltf-binary' };
const mime = f => MIME[f.split('.').pop().toLowerCase()] || 'application/octet-stream', ORIGIN = 'http://game.test/';
const chrome = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ...['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].map(k => process.env[k] && path.join(process.env[k], 'Google/Chrome/Application/chrome.exe'))].find(f => f && fs.existsSync(f));
if (!chrome) { console.log('크롬을 찾지 못했다. CHROME_PATH 에 실행 파일 경로를 넣는다.'); process.exit(1); }
const b = await chromium.launch({ executablePath: chrome, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
let code = 0;
try {
  const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }), p = await ctx.newPage();
  if (convert) {
    for (const f of a.slice(1)) {
      const b64 = await p.evaluate(async u => { const i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/webp', 0.85).split(',')[1]; }, `data:${mime(f)};base64,${fs.readFileSync(f).toString('base64')}`);
      const out = f.replace(/\.[^.]+$/, '') + '.webp'; fs.writeFileSync(out, Buffer.from(b64, 'base64')); console.log(out);
    }
  } else {
    const isUrl = /^https?:/.test(a[0]), GAME = path.resolve(a[0]), out = a[1].replace(/\.[^.\\/]+$/, '') + '.webp';
    if (!isUrl) await p.route(ORIGIN + '**', r => { const fp = path.resolve(GAME, decodeURIComponent(r.request().url().slice(ORIGIN.length).split(/[?#]/)[0]) || 'index.html'); return fp.startsWith(GAME + path.sep) && fs.existsSync(fp) && fs.statSync(fp).isFile() ? r.fulfill({ path: fp, contentType: mime(fp) }) : r.fulfill({ status: 404, body: '' }); });
    await p.goto(isUrl ? a[0] : ORIGIN + 'index.html', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const ready = await p.waitForFunction(() => window.__eval && window.__eval.ready, null, { timeout: 90000, polling: 250 }).then(() => true, () => false);
    if (js) await p.evaluate(js); await p.waitForTimeout(wait);
    const cdp = await ctx.newCDPSession(p), s = await cdp.send('Page.captureScreenshot', { format: 'webp', quality: 85 });
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, Buffer.from(s.data, 'base64')); console.log(`${out}${ready ? '' : ' (window.__eval.ready 가 참이 되지 않은 채로 찍었다)'}`);
  }
} catch (e) { console.log('실패: ' + String(e.message).split('\n')[0]); code = 1; } finally { await b.close().catch(() => {}); }
process.exit(code);
