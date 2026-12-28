// POST /api/run { course } → { run }   코스를 시작했다는 표. 서버가 시각을 적어 두고, 기록을 올릴 때 "그만한 시간이 정말 지났는가"를 본다. 표 하나로 한 번만 올릴 수 있다.
import { body, json, fail, crowded } from '../../api.js';
import { RULE, boards } from '../../rules.js';
export async function onRequestPost({ request, env }) {
  const b = await body(request); if (!b || !boards().has(b.course)) return fail('bad', 400); if (crowded(request, 'r', RULE.mine)) return fail('busy', 429); const now = Date.now();
  try {
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM runs WHERE at > ?1 LIMIT ?2)').bind(now - 60e3, RULE.runs).first(); if (n.n >= RULE.runs) return fail('busy', 429);
    const id = crypto.randomUUID(); await env.DB.prepare('INSERT INTO runs (id, course, at) VALUES (?1, ?2, ?3)').bind(id, b.course, now).run(); if (Math.random() < 0.01) await env.DB.prepare('DELETE FROM runs WHERE at < ?1').bind(now - RULE.keep).run(); return json({ run: id });
  } catch (e) { console.error('run', e && e.message); return fail('down', 503); }
}
