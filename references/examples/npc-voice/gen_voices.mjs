#!/usr/bin/env node
// gen_voices.mjs — NPC 대사의 음성을 OpenAI Realtime API(gpt-realtime-2.1-mini)로 미리 만든다. 의존 패키지 없음(Node 18 이상).
//
// 쓰는 법(맥의 터미널, OPENAI_API_KEY 가 환경변수에 있는 셸에서):
//   node <저장소>/tools/voice/gen_voices.mjs
// 옵션: --samples 견본만 · --only=f1,m2 그 목소리만 · --force 있는 것도 다시 · --jobs=3 동시 연결 수 · --dry 목록만 · --debug 받은 이벤트 이름 출력
//       --compare 엔진 비교용 견본만 만든다(lines.json 의 compare 표: 큰 실시간 모델, 전용 TTS 등). 결과는 voice_src/_compare/<엔진>/<목소리>_<번호>.wav
//       --model=gpt-realtime-2.1 모델 바꾸기(기본은 lines.json 의 model)
//
// 하는 일
//   1) tools/voice/lines.json 을 읽는다(목소리 표 + 대사 목록).
//   2) 목소리마다 WebSocket 연결을 하나 연다. 한 세션에서는 목소리를 바꿀 수 없기 때문이다(공식 안내).
//   3) 대사마다 response.create 를 보낸다. conversation: "none" 이라 앞 대사가 다음 대사에 섞이지 않는다.
//   4) 받은 PCM(24 kHz, 16비트, 모노)을 voice_src/<목소리 키>/<대사 id>.wav 로 쓴다.
//   5) 모델이 말한 글자(전사)를 대사와 견준다. 다르면 다시 만든다(3번까지). OpenAI 안내: 이 모델의 음성은 원문과 글자 그대로 같지 않을 수 있다.
//   6) voice_src/manifest.json 에 결과를 적는다. 다음에 돌리면 바뀐 대사만 다시 만든다.
//
// 보안: API 키는 환경변수 OPENAI_API_KEY(또는 저장소 루트의 .env 한 줄)에서만 읽는다. 화면·파일·기록에 쓰지 않는다.
import fs from 'node:fs'; import path from 'node:path'; import tls from 'node:tls'; import net from 'node:net'; import crypto from 'node:crypto'; import https from 'node:https'; import http from 'node:http';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const arg = k => { const a = process.argv.slice(2).find(s => s === '--' + k || s.startsWith('--' + k + '=')); return a ? (a.includes('=') ? a.slice(a.indexOf('=') + 1) : true) : null; };
const CFG = JSON.parse(fs.readFileSync(arg('lines') || path.join(HERE, 'lines.json'), 'utf8'));
const OUT = path.resolve(arg('out') || path.join(ROOT, 'voice_src')), MAN = path.join(OUT, 'manifest.json');
const ENGINE = arg('engine') || (CFG.engine && CFG.engine.api) || 'realtime';      // realtime = Realtime API(WebSocket) · speech = 전용 TTS(POST /v1/audio/speech)
const MODEL = arg('model') || (CFG.engine && CFG.engine.model) || CFG.model || 'gpt-realtime-2.1-mini';
const URL_ = process.env.VOICE_WS_URL || 'wss://api.openai.com/v1/realtime';      // VOICE_WS_URL 은 시험용(가짜 서버)
const RATE = 24000, TRIES = 3, LINE_MS = 45000, JOBS = Math.max(1, Math.min(6, +(arg('jobs') || 3)));
const DEBUG = !!arg('debug');

function apiKey() {
  let k = process.env.OPENAI_API_KEY || '';
  if (!k) { try { const m = fs.readFileSync(path.join(ROOT, '.env'), 'utf8').match(/^\s*OPENAI_API_KEY\s*=\s*["']?([^"'\s#]+)/m); if (m) k = m[1]; } catch { /* .env 없음 */ } }
  return k;
}

// ── 최소 WebSocket 클라이언트(RFC 6455). 서버 → 클라이언트 프레임은 마스크가 없고, 클라이언트 → 서버는 마스크를 건다 ──
function wsConnect(url, headers) {
  return new Promise((resolve, reject) => {
    const u = new URL(url), secure = u.protocol === 'wss:', port = +u.port || (secure ? 443 : 80), key = crypto.randomBytes(16).toString('base64');
    const sock = secure ? tls.connect({ host: u.hostname, port, servername: u.hostname }) : net.connect({ host: u.hostname, port });
    let buf = Buffer.alloc(0), open = false, frag = [], fragOp = 0; const ws = { onmessage: null, onclose: null, closed: false };
    const frame = (op, payload) => {                                       // 클라이언트 프레임: FIN + opcode, 마스크 비트, 길이, 마스크 4바이트, 마스크를 건 내용
      const n = payload.length, head = n < 126 ? Buffer.from([0x80 | op, 0x80 | n]) : n < 65536 ? Buffer.from([0x80 | op, 0x80 | 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | op; b[1] = 0x80 | 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })();
      const mask = crypto.randomBytes(4), body = Buffer.alloc(n); for (let i = 0; i < n; i++) body[i] = payload[i] ^ mask[i & 3];
      sock.write(Buffer.concat([head, mask, body]));
    };
    ws.send = obj => { if (!ws.closed) frame(1, Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj), 'utf8')); };
    ws.close = () => { if (ws.closed) return; ws.closed = true; try { frame(8, Buffer.alloc(0)); } catch { /* 이미 끊김 */ } sock.end(); };
    const fail = e => { if (!open) reject(e); else if (!ws.closed) { ws.closed = true; ws.onclose && ws.onclose(e); } };
    sock.setTimeout(60000, () => { fail(new Error('연결 시간 초과')); sock.destroy(); });
    sock.on('error', fail); sock.on('close', () => fail(new Error('서버가 연결을 닫았습니다')));
    sock.on(secure ? 'secureConnect' : 'connect', () => {
      const h = { Host: u.host, Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13', ...headers };
      sock.write(`GET ${u.pathname}${u.search} HTTP/1.1\r\n` + Object.entries(h).map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n');
    });
    sock.on('data', d => {
      buf = Buffer.concat([buf, d]);
      if (!open) {
        const e = buf.indexOf('\r\n\r\n'); if (e < 0) return; const head = buf.subarray(0, e).toString('latin1'), status = head.split('\r\n')[0];
        if (!/^HTTP\/1\.1 101/.test(status)) { const body = buf.subarray(e + 4).toString('utf8').slice(0, 600); let msg = body; try { msg = JSON.parse(body).error.message; } catch { /* JSON 아님 */ } reject(new Error(`연결 거절: ${status}${msg ? ' · ' + msg : ''}`)); sock.destroy(); return; }
        const acc = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
        if (!head.toLowerCase().includes('sec-websocket-accept: ' + acc.toLowerCase())) { reject(new Error('WebSocket 응답 키가 맞지 않습니다')); sock.destroy(); return; }
        open = true; buf = buf.subarray(e + 4); resolve(ws);
      }
      for (;;) {                                                             // 프레임 풀기: 길이가 7비트·16비트·64비트 세 가지, 조각난 메시지(opcode 0)는 이어 붙인다
        if (buf.length < 2) return; const fin = buf[0] & 0x80, op = buf[0] & 15, masked = buf[1] & 0x80; let n = buf[1] & 127, o = 2;
        if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); o = 4; } else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); o = 10; }
        if (masked) o += 4; if (buf.length < o + n) return;
        let p = buf.subarray(o, o + n); if (masked) { const m = buf.subarray(o - 4, o); p = Buffer.from(p); for (let i = 0; i < n; i++) p[i] ^= m[i & 3]; }
        buf = buf.subarray(o + n);
        if (op === 9) { frame(10, p); continue; } if (op === 10) continue;      // ping → pong
        if (op === 8) { ws.closed = true; const code = p.length >= 2 ? p.readUInt16BE(0) : 0; ws.onclose && ws.onclose(new Error(`서버가 닫음(${code}) ${p.subarray(2).toString('utf8')}`)); sock.end(); return; }
        if (op === 1 || op === 2) { fragOp = op; frag = [p]; } else if (op === 0) frag.push(p);
        if (fin) { const all = frag.length === 1 ? frag[0] : Buffer.concat(frag); frag = []; if (fragOp === 1 && ws.onmessage) { try { ws.onmessage(JSON.parse(all.toString('utf8'))); } catch (e) { console.error('  이벤트 처리 오류:', e.message); } } }
      }
    });
  });
}

// ── 전용 TTS(Speech API, POST /v1/audio/speech). 이 API 의 모델은 2027-01-06 에 종료된다. 그 전에 만들어 둔 파일은 계속 쓸 수 있다 ──
const API = process.env.VOICE_API_URL || 'https://api.openai.com';                 // VOICE_API_URL 은 시험용(가짜 서버)
function speechPCM(key, model, voice, text, instructions, speed) {
  return new Promise((resolve, reject) => {
    const u = new URL('/v1/audio/speech', API), body = JSON.stringify({ model, voice, input: text, response_format: 'pcm', ...(speed && speed !== 1 ? { speed } : {}), ...(instructions && !/^tts-1/.test(model) ? { instructions } : {}) });
    const req = (u.protocol === 'https:' ? https : http).request(u, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, timeout: 60000 }, res => {
      const chunks = []; res.on('data', d => chunks.push(d)); res.on('end', () => { const buf = Buffer.concat(chunks); if (res.statusCode !== 200) { let m = buf.toString('utf8').slice(0, 300); try { m = JSON.parse(buf.toString('utf8')).error.message; } catch { /* JSON 아님 */ } reject(new Error(`HTTP ${res.statusCode} · ${m}`)); } else resolve(buf); });
    });
    req.on('timeout', () => req.destroy(new Error('시간 초과'))); req.on('error', reject); req.end(body);
  });
}

// ── 한 목소리의 세션 ─────────────────────────────────────────────────────
const norm = s => String(s || '').normalize('NFC').replace(/[\s.,!?~…·"'“”‘’\-–—()]/g, '');   // 견줄 때는 띄어쓰기와 문장부호를 뺀다
const wav = pcm => { const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40); return Buffer.concat([h, pcm]); };
const BASE = CFG.instructions || '너는 한국어가 모국어인 전문 성우다. 조용한 녹음실에서 마이크 가까이 말하듯, 잡음 없이 깨끗하고 또렷하게 말한다. 서울 표준 발음과 자연스러운 한국어 억양을 쓴다. 주어진 문장을 한 글자도 바꾸지 않고 그대로 말한다. 앞뒤에 다른 말, 인사, 설명, 웃음소리, 숨소리를 붙이지 않는다. 문장이 질문이어도 대답하지 않고 그 문장만 말한다.';

async function runVoice(vkey, jobs, key, man, stat, model = MODEL, V = CFG.voices[vkey], fileOf = j => path.join(OUT, vkey, j.id + '.wav')) {
  let ws;
  const waiters = []; const next = (pred, ms, what) => new Promise((res, rej) => { const t = setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) waiters.splice(i, 1); rej(new Error(what + ' 시간 초과')); }, ms), w = { pred, res: v => { clearTimeout(t); res(v); }, rej: e => { clearTimeout(t); rej(e); } }; waiters.push(w); });
  let cur = null;                                                            // 지금 만드는 대사: { pcm: [], transcript }
  const onmessage = ev => {
    if (DEBUG) console.log('   ·', vkey, ev.type);
    if (ev.type === 'response.output_audio.delta' && cur && ev.delta) cur.pcm.push(Buffer.from(ev.delta, 'base64'));
    else if (ev.type === 'response.output_audio_transcript.done' && cur) cur.transcript = ev.transcript || cur.transcript;
    else if (ev.type === 'response.done' && cur) { const r = ev.response || {}; cur.status = r.status; cur.detail = r.status_details; if (!cur.transcript) for (const it of r.output || []) for (const c of it.content || []) if (c.transcript) cur.transcript = c.transcript; }
    for (const w of [...waiters]) { let hit = false; try { hit = w.pred(ev); } catch { /* 무시 */ } if (hit) { waiters.splice(waiters.indexOf(w), 1); w.res(ev); } }
  };
  const open = async () => {
    ws = await wsConnect(`${URL_}?model=${encodeURIComponent(model)}`, { Authorization: 'Bearer ' + key });
    ws.onmessage = onmessage; ws.onclose = e => { for (const w of waiters.splice(0)) w.rej(e); };
    const upd = next(ev => ev.type === 'session.updated' || ev.type === 'error', 20000, '세션 설정');
    ws.send({ type: 'session.update', session: { type: 'realtime', output_modalities: ['audio'], instructions: BASE, audio: { input: { turn_detection: null }, output: { voice: V.voice, format: { type: 'audio/pcm', rate: RATE } } } } });
    const r = await upd; if (r.type === 'error') throw new Error('세션 설정 거절: ' + JSON.stringify(r.error || r).slice(0, 400));
  };
  await open();
  let bad = 0;
  for (const j of jobs) {
    if (bad >= 3) { stat.fail.push(`${vkey}: 실패가 3번 이어져 이 목소리를 멈췄습니다(남은 대사 ${jobs.length - jobs.indexOf(j)}개)`); console.log(`  ✗ 목소리 ${vkey}: 실패가 3번 이어져 멈춥니다`); break; }
    let best = null;
    for (let t = 1; t <= TRIES; t++) {
      try {
        if (ws.closed) await open();
        cur = { pcm: [], transcript: '' };
        const done = next(ev => ev.type === 'response.done' || ev.type === 'error', LINE_MS, '응답');
        const style = [V.style, j.style].filter(Boolean).join(' '), strict = t > 1 ? ' 반드시 아래 문장과 글자가 똑같아야 한다.' : '';
        ws.send({ type: 'response.create', response: { conversation: 'none', metadata: { id: j.id }, output_modalities: ['audio'], input: [], instructions: `${BASE}${style ? '\n말투: ' + style : ''}${strict}\n다음 문장만 정확히 그대로 말한다:\n${j.text}` } });
        const r = await done; if (r.type === 'error') { const m = JSON.stringify(r.error || r).slice(0, 300); if (/rate.?limit/i.test(m)) { await new Promise(s => setTimeout(s, 4000 * t)); } throw new Error(m); }
        const pcm = Buffer.concat(cur.pcm), sec = pcm.length / 2 / RATE, same = norm(cur.transcript) === norm(j.text);
        if (cur.status !== 'completed' || sec < 0.15) throw new Error(`상태 ${cur.status} ${JSON.stringify(cur.detail || '').slice(0, 200)} · ${sec.toFixed(2)}초`);
        if (!best || same) best = { pcm, sec, transcript: cur.transcript, same, tries: t };
        if (same) break;
      } catch (e) { if (t === TRIES && !best) { stat.fail.push(`${vkey}/${j.id}: ${e.message}`); console.log(`  ✗ ${vkey}/${j.id} ${e.message}`); } else if (DEBUG) console.log('   다시:', e.message); }
    }
    cur = null; if (!best) { bad++; continue; } bad = 0;
    const f = fileOf(j); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, wav(best.pcm));
    man[`${vkey}/${j.id}`] = { text: j.text, voice: V.voice, style: [V.style, j.style].filter(Boolean).join(' '), model, sec: +best.sec.toFixed(2), same: best.same, transcript: best.same ? undefined : best.transcript, tries: best.tries };
    stat.ok++; stat.sec += best.sec; if (!best.same) stat.diff.push(`${vkey}/${j.id}: "${j.text}" → "${best.transcript}"`);
    console.log(`  ${best.same ? '✓' : '△'} ${vkey}/${j.id} ${best.sec.toFixed(1)}초${best.tries > 1 ? ' (' + best.tries + '번째)' : ''}  ${j.text}`);
    fs.writeFileSync(MAN, JSON.stringify(man, null, 1));
  }
  ws.close();
}

// ── 엔진 비교 견본(--compare): 같은 문장을 엔진·목소리마다 만들어 귀로 고른다 ─────────────────────
if (arg('compare')) {
  const key = apiKey(); if (!key) { console.error('OPENAI_API_KEY 가 없습니다. export OPENAI_API_KEY=<키> 를 이 터미널에서 먼저 실행하세요(키는 채팅에 붙이지 마세요).'); process.exit(2); }
  const C = CFG.compare, dir = path.join(OUT, '_compare'), stat = { ok: 0, sec: 0, fail: [], diff: [] }, log = {}; let made = 0;
  console.log(`엔진 비교 견본: 엔진 ${C.engines.length}가지 · 문장 ${C.texts.length}개\n저장 위치: ${dir}`);
  for (const E of C.engines) {
    if (E.api !== 'realtime' && E.api !== 'speech') continue;                     // 이 컴퓨터에서 합성하는 엔진(supertonic)은 try_supertonic.sh 가 만든다
    for (const v of E.voices) {
      const jobs = C.texts.map((t, i) => ({ id: `${v}_${i + 1}`, text: t })), fileOf = j => path.join(dir, E.id, j.id + '.wav');
      try {
        if (E.api === 'realtime') await runVoice(`${E.id}:${v}`, jobs, key, log, stat, E.model, { voice: v, style: C.style || '' }, fileOf);
        else for (const j of jobs) { const pcm = await speechPCM(key, E.model, v, j.text, `${BASE}${C.style ? '\n말투: ' + C.style : ''}`); fs.mkdirSync(path.dirname(fileOf(j)), { recursive: true }); fs.writeFileSync(fileOf(j), wav(pcm)); stat.ok++; console.log(`  ✓ ${E.id}:${v}/${j.id} ${(pcm.length / 2 / RATE).toFixed(1)}초  ${j.text}`); }
        made++;
      } catch (e) { stat.fail.push(`${E.id}:${v} ${e.message}`); console.log(`  ✗ ${E.id}:${v} ${e.message}`); }
    }
  }
  console.log(`\n끝. 만든 것 ${stat.ok}개 · 실패 ${stat.fail.length}개${stat.diff.length ? ' · 글자가 다른 것 ' + stat.diff.length + '개' : ''}`); if (stat.fail.length) console.log('실패:\n  ' + stat.fail.join('\n  '));
  console.log(stat.ok ? '\n이제 Claude에게 "비교 견본 만들었어"라고 알려 주세요.' : '\n만든 것이 없습니다. 위의 오류 문구를 Claude에게 그대로 알려 주세요(키는 빼고).'); process.exit(0);
}

// ── 목록 만들기와 실행 ───────────────────────────────────────────────────
const man = (() => { try { return JSON.parse(fs.readFileSync(MAN, 'utf8')); } catch { return {}; } })();
const only = arg('only') ? String(arg('only')).split(',') : null, force = !!arg('force');
const all = [];
if (CFG.sample) for (const v of CFG.sampleVoices || []) { CFG.voices['_' + v] = { voice: v, style: '' }; all.push({ v: '_' + v, id: 'sample', text: CFG.sample }); }
if (!arg('samples')) for (const L of CFG.lines) for (const v of (L.voices || CFG.defaultVoices)) all.push({ v, id: L.id, text: L.text, style: L.style });
const todo = all.filter(j => { if (only && !only.includes(j.v)) return false; const V = CFG.voices[j.v]; if (!V) { console.log('목소리 표에 없음:', j.v); return false; } const m = man[`${j.v}/${j.id}`], st = [V.style, j.style].filter(Boolean).join(' ');
  return force || !m || m.text !== j.text || m.voice !== V.voice || m.style !== st || m.model !== MODEL || !fs.existsSync(path.join(OUT, j.v, j.id + '.wav')); });
const by = {}; for (const j of todo) (by[j.v] = by[j.v] || []).push(j);
console.log(`엔진 ${ENGINE} · 모델 ${MODEL} · 대사 ${all.length}개 가운데 새로 만들 것 ${todo.length}개 · 목소리 ${Object.keys(by).length}가지 · 동시 연결 ${JOBS}개\n저장 위치: ${OUT}`);
if (arg('dry')) { for (const j of todo) console.log(' ', j.v, j.id, j.text); process.exit(0); }
if (!todo.length) { console.log('새로 만들 것이 없습니다.'); process.exit(0); }
const key = apiKey();
if (!key) { console.error('\nOPENAI_API_KEY 가 없습니다. 이 터미널에서 환경변수로 넣은 뒤 다시 실행하세요.\n  예) export OPENAI_API_KEY=<키>   (키는 채팅이나 파일에 붙이지 마세요. 저장소 루트의 .env 한 줄 OPENAI_API_KEY=… 도 읽습니다)'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const stat = { ok: 0, sec: 0, fail: [], diff: [] }, queue = Object.keys(by), t0 = Date.now();
if (ENGINE === 'speech') {                                                        // 전용 TTS: 글자를 그대로 읽으므로 전사 검사가 없다. tts-1 계열은 말투 지시를 받지 않는다
  const q = todo.slice(), dead = new Set(), sleep = ms => new Promise(r => setTimeout(r, ms));
  await Promise.all(Array.from({ length: Math.min(JOBS, q.length) }, async () => { for (let j; (j = q.shift());) {
    const V = CFG.voices[j.v], style = [V.style, j.style].filter(Boolean).join(' '); if (dead.has(j.v)) continue; let pcm = null, err = '';
    for (let t = 1; t <= TRIES && !pcm; t++) { try { pcm = await speechPCM(key, MODEL, V.voice, j.text, `${BASE}${style ? '\n말투: ' + style : ''}`, V.speed); } catch (e) { err = e.message; if (/HTTP 40[0134]/.test(err)) break; await sleep(1500 * t); } }
    if (!pcm || pcm.length < RATE * 0.3) { stat.fail.push(`${j.v}/${j.id}: ${err || '빈 소리'}`); console.log(`  ✗ ${j.v}/${j.id} ${err}`); if (/HTTP 40[0134]/.test(err)) { dead.add(j.v); console.log(`  ✗ 목소리 ${j.v}(${V.voice}): 이 엔진에서 쓸 수 없어 건너뜁니다`); } continue; }
    const f = path.join(OUT, j.v, j.id + '.wav'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, wav(pcm)); const sec = pcm.length / 2 / RATE;
    man[`${j.v}/${j.id}`] = { text: j.text, voice: V.voice, style, model: MODEL, sec: +sec.toFixed(2), same: true, tries: 1 }; stat.ok++; stat.sec += sec; console.log(`  ✓ ${j.v}/${j.id} ${sec.toFixed(1)}초  ${j.text}`);
  } }));
} else await Promise.all(Array.from({ length: Math.min(JOBS, queue.length) }, async () => { for (let v; (v = queue.shift());) { try { await runVoice(v, by[v], key, man, stat); } catch (e) { stat.fail.push(`${v}: ${e.message}`); console.log(`  ✗ 목소리 ${v}: ${e.message}`); } } }));
fs.writeFileSync(MAN, JSON.stringify(man, null, 1));
console.log(`\n끝. 만든 것 ${stat.ok}개(합계 ${stat.sec.toFixed(0)}초 분량) · 실패 ${stat.fail.length}개 · 글자가 다른 것 ${stat.diff.length}개 · 걸린 시간 ${((Date.now() - t0) / 1000).toFixed(0)}초`);
if (stat.diff.length) console.log('글자가 다른 것(△, 들어 보고 판단):\n  ' + stat.diff.join('\n  '));
if (stat.fail.length) console.log('실패:\n  ' + stat.fail.join('\n  '));
console.log(stat.ok ? '\n이제 Claude에게 "목소리 만들었어"라고 알려 주세요. 파일을 가져가서 게임에 넣습니다.' : '\n만든 것이 없습니다. 위의 오류 문구를 Claude에게 그대로 알려 주세요(키는 빼고).');
process.exit(stat.fail.length && !stat.ok ? 1 : 0);
