// api.js — 순위 서버의 공통 부분. 응답 꼴 · 출처 검사 · 데이터베이스 읽기.
import { RULE } from './rules.js';
export const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
export const fail = (code, status) => json({ error: code }, status);
/** 우리 페이지에서 온 JSON 만 읽는다. 아니면 null */
export async function body(request, max = 4096) {
  const o = request.headers.get('origin'); if (!o || o !== new URL(request.url).origin) return null;
  if (!/^application\/json\b/.test(request.headers.get('content-type') || '')) return null;
  const t = await request.text(); if (t.length > max) return null; try { const v = JSON.parse(t); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
}
// 한 곳에서 몰아치는 요청을 막는다. 주소는 이 서버 인스턴스의 메모리에만 1분 두고, 데이터베이스와 로그에는 적지 않는다. 인스턴스가 여럿이면 저마다 세므로 느슨한 제한이다
const HITS = new Map(); let hitAt = 0;
export function crowded(request, kind, max) {
  const ip = request.headers.get('cf-connecting-ip'); if (!ip || ip === '127.0.0.1' || ip === '::1') return false; const now = Date.now(); if (now - hitAt > 60e3) { HITS.clear(); hitAt = now; }
  const k = kind + ip, n = (HITS.get(k) || 0) + 1; HITS.set(k, n); return n > max;
}
const SEEN = 'seq NOT IN (SELECT seq FROM hidden)', HID = 'SELECT COUNT(*) AS n FROM hidden h JOIN scores s ON s.seq = h.seq WHERE s.course = ?1';      // 가린 기록은 몇 개 안 되므로 따로 세어 뺀다(줄마다 견주면 읽는 줄이 두 배가 된다)
/** 순위표: 위에서 RULE.show 줄과 전체 개수(RULE.count 까지만 센다) */
//   fresh 가 아니면 이 서버 인스턴스가 RULE.memo 안에 읽어 둔 것을 그대로 준다. 같은 요청이 몰려도 하루에 읽을 수 있는 줄 수를 아낀다. 개수는 더 오래(RULE.memoN) 기억하고, 올린 만큼 더한다
const MEMO = new Map(), COUNT = new Map();
export async function board(db, course, fresh) {
  const m = MEMO.get(course), now = Date.now(); if (m && !fresh && now - m.at < RULE.memo) return m.v;
  const c = COUNT.get(course), old = !c || now - c.at > RULE.memoN, q = [db.prepare(`SELECT seq, name, pts, text, at FROM scores WHERE course = ?1 AND ${SEEN} ORDER BY pts DESC, seq LIMIT ?2`).bind(course, RULE.show)];
  if (old) q.push(db.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM scores WHERE course = ?1 LIMIT ?2)').bind(course, RULE.count), db.prepare(HID).bind(course));
  const [a, b, h] = await db.batch(q); if (old) COUNT.set(course, { at: now, n: b.results[0].n >= RULE.count ? RULE.count : b.results[0].n - h.results[0].n }); else if (fresh) c.n = Math.min(RULE.count, c.n + 1);
  const v = { rows: a.results, total: Math.max(a.results.length, COUNT.get(course).n) }; MEMO.set(course, { at: now, v }); return v;
}
/** 이 기록의 순위(1부터). 같은 점수면 먼저 올린 사람이 위다. RULE.count 위 밖이면 0 */
export async function rankOf(db, course, pts, seq) {
  const up = '(pts > ?2 OR (pts = ?2 AND seq < ?3))', [a, h] = await db.batch([db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM scores WHERE course = ?1 AND ${up} LIMIT ?4)`).bind(course, pts, seq, RULE.count), db.prepare(`${HID} AND ${up.replace(/pts/g, 's.pts').replace(/seq/g, 's.seq')}`).bind(course, pts, seq)]);
  const n = a.results[0].n; return n >= RULE.count ? 0 : n - h.results[0].n + 1;
}
