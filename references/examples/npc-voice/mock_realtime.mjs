// 시험용 가짜 Realtime 서버: 공식 문서에서 확인한 이벤트 순서만 흉내 낸다(연결 헤더, session.update, response.create → 오디오 조각 → 전사 → response.done).
import http from 'node:http'; import crypto from 'node:crypto';
const VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse', 'marin', 'cedar']; const seen = {};
const frame = (op, p, fin = 1) => { const n = p.length, h = n < 126 ? Buffer.from([(fin ? 0x80 : 0) | op, n]) : n < 65536 ? Buffer.from([(fin ? 0x80 : 0) | op, 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = (fin ? 0x80 : 0) | op; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })(); return Buffer.concat([h, p]); };
const srv = http.createServer((q, s) => { if (q.method === 'POST' && q.url === '/v1/audio/speech') { let b = ''; q.on('data', d => b += d); q.on('end', () => { const j = JSON.parse(b); if (!/^Bearer test-/.test(q.headers.authorization || '')) { s.writeHead(401, { 'Content-Type': 'application/json' }); return s.end(JSON.stringify({ error: { message: 'bad key' } })); }
  if (j.model === 'tts-1-hd' && j.instructions) { s.writeHead(400, { 'Content-Type': 'application/json' }); return s.end(JSON.stringify({ error: { message: 'instructions not supported' } })); } if (j.response_format !== 'pcm') { s.writeHead(400); return s.end('{}'); }
  const N = Math.round((0.3 + j.input.length * 0.09) * 24000), pcm = Buffer.alloc(N * 2); for (let i = 0; i < N; i++) pcm.writeInt16LE(Math.round(Math.sin(i * 0.07) * 5000), i * 2); s.writeHead(200, { 'Content-Type': 'audio/pcm' }); s.end(pcm); }); return; } s.writeHead(404); s.end(); });
srv.on('upgrade', (req, sock) => {
  const auth = req.headers.authorization || '';
  if (!/^Bearer test-/.test(auth)) { const b = JSON.stringify({ error: { message: 'Incorrect API key provided.' } }); sock.end(`HTTP/1.1 401 Unauthorized\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(b)}\r\n\r\n${b}`); return; }
  if (!/model=gpt-realtime-2\.1/.test(req.url)) { sock.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
  const acc = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acc}\r\n\r\n`);
  const send = o => sock.write(frame(1, Buffer.from(JSON.stringify(o)))); let buf = Buffer.alloc(0), voice = null, spoke = false;
  send({ type: 'session.created', session: {} });
  sock.on('data', d => { buf = Buffer.concat([buf, d]); for (;;) { if (buf.length < 2) return; let n = buf[1] & 127, o = 2; if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); o = 4; } else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); o = 10; } if (!(buf[1] & 0x80)) { console.log('MOCK: 마스크 없는 클라이언트 프레임!'); sock.destroy(); return; } const m = buf.subarray(o, o + 4); o += 4; if (buf.length < o + n) return; const p = Buffer.from(buf.subarray(o, o + n)); for (let i = 0; i < n; i++) p[i] ^= m[i & 3]; const op = buf[0] & 15; buf = buf.subarray(o + n); if (op === 8) { sock.end(); return; } if (op === 10) { console.log('MOCK: pong 받음'); continue; } if (op !== 1) continue; on(JSON.parse(p.toString('utf8'))); } });
  function on(ev) {
    if (ev.type === 'session.update') { const s = ev.session || {}, v = s.audio && s.audio.output && s.audio.output.voice; if (s.type !== 'realtime' || !VOICES.includes(v) || (spoke && v !== voice)) return send({ type: 'error', error: { message: 'bad session ' + v } }); voice = v; return send({ type: 'session.updated', session: s }); }
    if (ev.type === 'response.create') {
      const r = ev.response || {}, id = r.metadata && r.metadata.id, text = String(r.instructions || '').split('다음 문장만 정확히 그대로 말한다:\n').pop(); const k = voice + '/' + id; seen[k] = (seen[k] || 0) + 1;
      if (r.conversation !== 'none' || !Array.isArray(r.input)) return send({ type: 'error', error: { message: 'need conversation none' } });
      if (id === 'queue_02' && seen[k] === 1) return send({ type: 'error', error: { type: 'rate_limit_error', message: 'Rate limit reached' } });
      const said = id === 'bump_02' && seen[k] === 1 ? '네, ' + text : id === 'rain_01' ? text + ' 그렇죠?' : text;       // bump_02 는 첫 번째만 틀리고, rain_01 은 끝까지 틀린다
      const sec = 0.3 + said.length * 0.09, N = Math.round(sec * 24000), pcm = Buffer.alloc(N * 2); for (let i = 0; i < N; i++) pcm.writeInt16LE(Math.round(Math.sin(i * 0.05) * 6000), i * 2);
      spoke = true; send({ type: 'response.created', response: { id: 'r1' } });
      const b64 = pcm.toString('base64'), a = b64.slice(0, Math.floor(b64.length / 8) * 4), b = b64.slice(a.length);        // 4의 배수로 잘라야 각 조각이 온전한 base64 다
      sock.write(frame(9, Buffer.from('hi')));                                                                      // ping
      send({ type: 'response.output_audio.delta', delta: a });                                                      // 큰 프레임(64비트 길이일 수 있다)
      const j = Buffer.from(JSON.stringify({ type: 'response.output_audio.delta', delta: b })), h = Math.floor(j.length / 2); sock.write(frame(1, j.subarray(0, h), 0)); sock.write(frame(0, j.subarray(h), 1));   // 조각난 메시지
      send({ type: 'response.output_audio.done' }); send({ type: 'response.output_audio_transcript.done', transcript: said });
      send({ type: 'response.done', response: { status: 'completed', metadata: r.metadata, output: [{ type: 'message', content: [{ type: 'output_audio', transcript: said }] }] } }); send({ type: 'rate_limits.updated' });
    }
  }
});
srv.listen(8765, '127.0.0.1', () => console.log('MOCK 준비'));
