// GET  /api/scores?course=rush            → { rows: [{ seq, name, pts, text, at }], total }
// POST /api/scores { run, name, res }     → { seq, rank, pts, text, name, rows, total }
//   기록은 덧붙이기만 한다. 고치거나 지우는 주소는 없고, 데이터베이스도 막는다(schema.sql).
//   IP 주소와 브라우저 정보는 저장하지 않는다(몰아치는 요청을 막으려고 메모리에서 1분만 센다). 남는 것은 닉네임 · 코스 · 기록 · 시각뿐이다.
import { body, json, fail, crowded, board, rankOf } from '../../api.js';
import { RULE, boards, cleanName, judge } from '../../rules.js';
export async function onRequestGet({ request, env }) {
  const c = new URL(request.url).searchParams.get('course'); if (!boards().has(c)) return fail('bad', 400);
  try { return json(await board(env.DB, c)); } catch (e) { console.error('board', e && e.message); return fail('down', 503); }
}
export async function onRequestPost({ request, env }) {
  const b = await body(request); if (!b || typeof b.run !== 'string' || !/^[0-9a-f-]{36}$/.test(b.run)) return fail('bad', 400); if (crowded(request, 's', RULE.mine)) return fail('busy', 429);
  const name = cleanName(b.name); if (!name) return fail('name', 400); const now = Date.now(), db = env.DB;
  try {
    const run = await db.prepare('SELECT course, at FROM runs WHERE id = ?1').bind(b.run).first(); if (!run || now - run.at > RULE.life) return fail('run', 409);
    const r = judge(run.course, b.res); if (!r || r.secs * 1000 > now - run.at + RULE.slack) return fail('record', 400);          // 걸렸다는 시간보다 덜 지났다
    let seq; try { seq = (await db.prepare('INSERT INTO scores (run, course, name, pts, text, detail, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) RETURNING seq').bind(b.run, run.course, name, r.pts, r.text, JSON.stringify(r.detail), now).first()).seq; }
    catch (e) { if (!/append-only|UNIQUE/i.test(String(e && e.message))) throw e; const o = await db.prepare('SELECT seq, name, pts, text FROM scores WHERE run = ?1').bind(b.run).first(); if (!o) throw e; return json({ ...o, again: true, rank: await rankOf(db, run.course, o.pts, o.seq), ...await board(db, run.course) }); }   // 이미 올린 판(응답을 못 받고 다시 누른 때): 처음 기록을 그대로 돌려준다
    return json({ seq, name, pts: r.pts, text: r.text, rank: await rankOf(db, run.course, r.pts, seq), ...await board(db, run.course, true) });
  } catch (e) { console.error('score', e && e.message); return fail('down', 503); }
}
