// rules.js — 순위에 올리는 값의 검사와 점수 계산. 서버(functions/api)만 쓴다. 다른 것에 기대지 않아 Node 에서 그대로 시험한다.
//   점수는 게임이 보낸 값을 쓰지 않는다. 미션마다의 기록(성공 여부 · 걸린 시간 · 남은 개수)만 받아, 게임과 같은 식(missions.js)으로 다시 셈한다.
import { MISSIONS, LOADS, courseOf, missionOf, medalFor, pointsFor, recordText } from '../game/missions.js';

export const RULE = {
  name: 10,                 // 닉네임 글자 수
  show: 50,                 // 한 번에 보여 주는 줄 수
  count: 1000,              // 순위와 개수를 세는 한도(하루에 읽을 수 있는 줄 수를 아낀다)
  life: 6 * 3600e3,         // 코스를 시작하고 이 안에 올려야 한다(ms)
  fast: 0.25,               // 금메달 기준의 이 비율보다 빠른 기록은 받지 않는다
  slack: 3000,              // 시계 오차로 봐 주는 시간(ms)
  runs: 300,                // 1분에 받는 시작 수(전체). 넘으면 잠시 거절한다
  mine: 20,                 // 한 곳(같은 인터넷 주소)에서 1분에 받는 시작 수와 올리기 수
  keep: 24 * 3600e3,        // 이보다 오래된 시작 표는 가끔 치운다(ms). 순위 기록은 치우지 않는다
  memoN: 60e3,              // 기록 개수를 다시 세지 않는 시간(ms)
  memo: 10e3,               // 읽어 둔 순위표를 다시 읽지 않는 시간(ms). 서버 인스턴스마다 따로 기억한다
};
// 글자 · 숫자 · 빈칸과 몇 가지 부호만. 보이지 않는 글자와 글자 방향을 바꾸는 부호는 뺀다
const OK = /^[\p{L}\p{M}\p{N} ._\-~!?♥★]+$/u;
const BAD = ['시발', '씨발', 'ㅅㅂ', '병신', 'ㅂㅅ', '개새', '좆', '지랄', '니미', '보지', '자지', '섹스', '창녀', '한남충', '김치녀', 'fuck', 'shit', 'bitch', 'cunt', 'nigger', 'nigga', 'faggot', 'nazi', 'hitler', 'porn', 'sex'];
/** 닉네임을 다듬는다. 쓸 수 없으면 null */
export function cleanName(s) {
  if (typeof s !== 'string' || s.length > 80) return null; const n = s.normalize('NFC').replace(/\s+/g, ' ').trim(); if (!n) return null;
  if ([...n].length > RULE.name || !OK.test(n)) return null; const low = n.toLowerCase().replace(/[\s._\-~!?♥★0-9]/g, ''); if (BAD.some(b => low.includes(b))) return null;
  if ((n.match(/\p{N}/gu) || []).length >= 7) return null;                      // 전화번호 · 사번처럼 긴 숫자는 받지 않는다
  return n;
}
const num = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
/** 코스의 기록을 검사하고 점수를 낸다. res = [{ id, ok, t, v }]. 맞지 않으면 null → { pts, text, detail, secs } */
export function judge(courseId, res) {
  const c = courseOf(courseId); if (!c || !c.board || !Array.isArray(res) || res.length !== c.missions.length) return null;
  let pts = 0, secs = 0, wins = 0; const detail = [];
  for (let i = 0; i < res.length; i++) {
    const r = res[i], m = missionOf(c.missions[i]); if (!r || r.id !== m.id || typeof r.ok !== 'boolean') return null;
    if (!r.ok) { detail.push({ id: m.id, ok: false }); continue; }               // 실패했거나 건너뛴 미션
    const by = m.medal.by, least = (by === 'time' ? m.medal.gold : m.limit * 0.2) * RULE.fast; if (!num(r.t, least, m.limit + 0.5)) return null;
    let v = Math.round(r.t * 10) / 10, keep = 0;
    if (by !== 'time') { const L = LOADS[m.load]; if (!num(r.v, 0, L.n) || !Number.isInteger(r.v)) return null; v = r.v; keep = L.up ? 1 - v / L.n : v / L.n; if (L.up ? v >= L.n : v <= 0) return null; }
    const medal = medalFor(m, v), p = pointsFor(m, medal, r.t, keep); pts += p; secs += r.t; wins++; detail.push({ id: m.id, ok: true, t: Math.round(r.t * 1000) / 1000, v, medal, pts: p });
  }
  if (!wins) return null;
  const one = res.length === 1; return { pts, secs, detail, text: one ? recordText(missionOf(c.missions[0]), detail[0].v) : `${wins} / ${res.length} 성공` };
}
export const boards = () => new Set(['rush', 'short', 'day'].filter(id => courseOf(id) && courseOf(id).board));
export { MISSIONS };
