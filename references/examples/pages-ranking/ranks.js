// ranks.js — 여러 사람이 함께 쓰는 온라인 순위. 서버(cloud/ → Cloudflare Pages 의 api/)가 있는 곳에서만 켜지고, 없으면(아티팩트 · 로컬) 조용히 꺼져 있다. 그때는 mission.js 가 예전처럼 이 브라우저의 순위표를 쓴다.
//   순서: 코스의 첫 미션을 시작하면 begin(코스) 가 서버에서 표를 받는다 → 끝나면 submit(이름, 미션별 기록) → 서버가 점수를 다시 셈해 덧붙이고 순위를 돌려준다.
//   서버에서 온 글자는 다른 사람이 적은 것이다. 화면에 넣을 때 반드시 esc() 를 거친다(mission.js).
const API = 'api/', WAIT = 8000, FRESH = 15000;                                  // 응답을 기다리는 시간(ms) · 받아 둔 순위표를 다시 묻지 않는 시간(ms)
export const NAME_MAX = 10;                                                    // 닉네임 글자 수(cloud/rules.js RULE.name 과 같다)
const B = new Map(); let on = null, run = null, course = null, asking = null;     // on: null 아직 모름 · true · false   B: 코스 → { rows, total, at }
async function call(path, data) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), WAIT);
  try {
    const r = await fetch(API + path, { signal: ac.signal, cache: 'no-store', credentials: 'same-origin', ...(data ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) } : {}) });
    if (!/^application\/json\b/.test(r.headers.get('content-type') || '')) throw Object.assign(new Error('none'), { code: 'none' });      // 서버가 없는 곳은 404 페이지나 index.html 을 준다
    const o = await r.json(); if (!r.ok || !o || o.error) throw Object.assign(new Error(o && o.error || r.status), { code: o && o.error || 'down' }); return o;
  } catch (e) { throw e.code && typeof e.code === 'string' ? e : Object.assign(new Error('down'), { code: 'down' }); } finally { clearTimeout(t); }
}
const line = e => e && typeof e.name === 'string' && Number.isFinite(e.pts) && typeof e.text === 'string' ? { seq: e.seq | 0, name: e.name.slice(0, 40), pts: Math.round(e.pts), text: e.text.slice(0, 40) } : null;
const keep = (id, o) => { const b = { rows: (Array.isArray(o.rows) ? o.rows : []).map(line).filter(Boolean), total: Number(o.total) || 0, at: Date.now() }; B.set(id, b); on = true; return b; };
export const online = () => on === true;
export const boardNow = id => B.get(id) || null;
/** 순위표를 받는다. 최근에 받은 것이 있으면 그대로 쓴다. 서버가 없으면 null */
export async function load(id, force) {
  const b = B.get(id); if (on === false) return null; if (b && !force && Date.now() - b.at < FRESH) return b;
  try { return keep(id, await call('scores?course=' + encodeURIComponent(id))); } catch (e) { if (e.code === 'none') on = false; return b || null; }
}
/** 코스의 첫 미션을 시작했다(mission.js run). 표는 뒤에서 받는다(게임은 기다리지 않는다) */
export function begin(id) {
  run = null; course = id; if (on === false) return; const me = asking = call('run', { course: id }).then(o => { if (asking === me) { run = String(o.run || ''); on = true; } }).catch(e => { if (e.code === 'none') on = false; });
}
export const ready = () => !!run;
/** 기록을 올린다 → { rank, seq, pts, … }. 실패하면 { code } 를 던진다: name 쓸 수 없는 닉네임 · run · record 받을 수 없는 기록 · busy 잠시 뒤에 · down 연결 안 됨 */
export async function submit(name, res) {
  if (asking) await asking; if (!run) throw Object.assign(new Error('down'), { code: on === false ? 'none' : 'run' }); const id = course, o = await call('scores', { run, name, res });
  keep(id, o); return { seq: o.seq | 0, rank: o.rank | 0, pts: Math.round(o.pts), name: String(o.name), text: String(o.text) };
}
export const WHY = { name: '쓸 수 없는 닉네임입니다. 다른 닉네임을 글자와 숫자로 열 글자까지 적어 주세요.', run: '이번 판은 온라인 순위에 올릴 수 없습니다. 이 컴퓨터에만 저장했습니다.', record: '이번 기록은 온라인 순위에 올릴 수 없습니다. 이 컴퓨터에만 저장했습니다.', busy: '사람이 몰려 잠시 받지 못합니다. 조금 뒤에 다시 눌러 주세요.', down: '연결이 끊겨 올리지 못했습니다. 다시 눌러 주세요.' };
