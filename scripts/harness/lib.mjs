// lib.mjs — 시험 실행기가 함께 쓰는 도구: 헤드리스 크롬 띄우기, 게임 파일과 CDN 파일을 로컬에서 돌려주기.
//   서버를 띄우지 않는다. 브라우저의 모든 요청을 가로채서 GAME_DIR 과 TEST_HOME/node_modules 의 파일로 답한다 → 인터넷이 막힌 곳에서도 돈다.
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';

export const CFG = {
  game: path.resolve(process.env.GAME_DIR || 'game'),          // 시험할 게임 폴더(index.html 이 있는 곳)
  home: path.resolve(process.env.TEST_HOME || 'test'),         // node_modules(three, playwright-core …)가 있는 폴더
  shots: path.resolve(process.env.SHOT_DIR || 'shots'),        // 화면을 저장할 폴더
  w: +(process.env.VW || 1100), h: +(process.env.VH || 680),
  readyMs: +(process.env.READY_MS || 300000),                  // 게임이 준비될 때까지 기다리는 한도(ms). 소프트웨어 렌더러는 느리다
  missOk: new RegExp(process.env.MISS_OK || 'bgm|favicon'),    // 없어도 되는 파일 이름
  patch: process.env.PATCH ? JSON.parse(process.env.PATCH) : [],   // 파일을 고치지 않고 돌려줄 때만 바꾼다: [{ "file": "core.js", "re": "let q = 2", "to": "let q = 0" }]
};
export const ORIGIN = 'http://game.test/';
const MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', flac: 'audio/flac', wav: 'audio/wav', woff2: 'font/woff2', wasm: 'application/wasm', glb: 'model/gltf-binary' };
const type = f => MIME[f.split('.').pop().toLowerCase()] || 'application/octet-stream';

export function chromePath() {
  const win = ['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].map(k => process.env[k] && path.join(process.env[k], 'Google', 'Chrome', 'Application', 'chrome.exe'));   // Windows 의 기본 설치 자리
  const list = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ...win];
  const p = list.find(f => f && fs.existsSync(f)); if (!p) throw new Error('크롬을 찾지 못했다. CHROME_PATH 에 실행 파일 경로를 넣는다.'); return p;
}
const need = () => createRequire(path.join(CFG.home, 'package.json'));
// 브라우저 시험을 돌릴 수 없는 까닭을 한 줄로 돌려준다. 돌릴 수 있으면 null 이다. preflight.mjs 가 시험 전에 부른다.
export function envProblem() {
  try { chromePath(); } catch (e) { return e.message; }
  try { need().resolve('playwright-core'); } catch { return `TEST_HOME 에 playwright-core 가 없다: ${CFG.home} (setup.sh 를 먼저 돌린다)`; }
  return null;
}
export async function launch() {
  if (!fs.existsSync(path.join(CFG.game, 'index.html'))) throw new Error(`GAME_DIR 에 index.html 이 없다: ${CFG.game}`);
  const why = envProblem(); if (why) throw new Error(why); const { chromium } = need()('playwright-core');
  // SwiftShader: GPU 없이 WebGL 을 소프트웨어로 그린다. --no-sandbox 는 컨테이너에서 root 로 돌 때만 쓴다(크롬이 root 에서는 샌드박스를 거부한다). 자기 게임만 열기 때문에 감수한다.
  const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']; if (process.getuid && process.getuid() === 0) args.push('--no-sandbox');
  return chromium.launch({ executablePath: chromePath(), args });
}

// 요청 가로채기. stat 에 없는 파일(miss)과 버전 차이(ver)를 적어 돌려준다.
export async function serve(page, extra = {}) {
  const stat = { miss: [], ver: new Set() };
  await page.route('**/*', r => {
    const u = r.request().url().split('#')[0];
    if (extra[u] !== undefined) return r.fulfill({ contentType: 'text/html', body: extra[u] });
    if (u.startsWith(ORIGIN)) {
      const f = decodeURIComponent(u.slice(ORIGIN.length).split('?')[0]) || 'index.html', fp = path.resolve(CFG.game, f);
      if (!fp.startsWith(CFG.game + path.sep) || !fs.existsSync(fp)) { if (!CFG.missOk.test(f)) { stat.miss.push(f); console.log('MISS', f); } return r.fulfill({ status: 404, body: '' }); }
      const ps = CFG.patch.filter(p => p.file === f); if (!ps.length) return r.fulfill({ path: fp, contentType: type(f) });
      let s = fs.readFileSync(fp, 'utf8'); for (const p of ps) { const n = s.replace(new RegExp(p.re), p.to); if (n === s) console.log('PATCH 자리 없음', p.file, p.re); s = n; } return r.fulfill({ body: s, contentType: type(f) });
    }
    const m = u.match(/^https:\/\/cdn\.jsdelivr\.net\/npm\/((?:@[^/]+\/)?[^@/]+)(?:@([^/]+))?\/(.+)$/);
    if (m) {
      const dir = path.join(CFG.home, 'node_modules', m[1]), fp = path.join(dir, m[3].split('?')[0]);
      if (fs.existsSync(fp)) {
        if (m[2]) { const have = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version, k = `${m[1]} 게임 ${m[2]} / 시험 ${have}`; if (have !== m[2] && !stat.ver.has(k)) { stat.ver.add(k); console.log('버전이 다르다:', k); } }
        return r.fulfill({ path: fp, contentType: type(fp) });
      }
      if (r.request().resourceType() === 'script') { stat.miss.push(u); console.log('MISS CDN', u); }
    }
    return r.abort();                                          // 글꼴과 바깥 요청은 끊는다
  });
  return stat;
}
export const quiet = t => /404|ERR_FAILED|GPU stall|GroupMarkerNotSet/.test(t);
export const FATAL = /SyntaxError|does not provide an export|Failed to resolve module|Unexpected (token|identifier|end|strict)|has already been declared/;   // 준비되기 전에 이 오류가 나면 기다려도 뜨지 않는다
