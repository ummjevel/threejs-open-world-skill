// voice.js — 사람들의 목소리. 미리 만들어 둔 음성(voice/<묶음>_<목소리 키>.mp3 + voice/index.json)을 말풍선에 맞춰 튼다. 실행 중에 합성하지 않는다.
//   say(h, text)(runner.js)가 불리면 그 글자의 음성을 그 사람의 목소리로 튼다(글자가 똑같아야 찾는다). 음성이 없으면 말풍선만 뜬다.
//   목소리 키: f1 f2 m1 m2. 사람마다 생김새로 하나가 정해지고 바뀌지 않는다. 정해진 인물(점원 등)은 h.voice = 'f2' 처럼 고정한다.
//   말씨도 목소리 키를 따른다: f1 차분하고 공손함 · f2 밝고 말이 많음 · m1 낮고 차분함 · m2 무뚝뚝함. 대사를 쓸 때 이 넷에 맞춘다.
//   묶음: 대사를 쓰임새별로 나눈 것(life 한 줄 말 · talk 대화 · eat 가게). 묶음 × 목소리마다 mp3 한 파일이고, 처음 쓸 때 받아서 푼다.
//         푼 소리는 1초에 0.2 MB쯤 메모리를 쓴다 → 한 줄 말 묶음만 미리 받고, 나머지는 쓸 때 받는다. 오래 안 쓴 묶음은 내려놓는다(KEEP 개까지 둔다).
// 음성은 tools/voice(gen_voices.mjs → pack_voices.py)가 만든다. AI 합성 음성이다(크레딧에 적는다).
import { HOOKS } from './core.js';
import { onSay } from './runner.js';
import * as AU from './audio.js';

const DIR = 'voice/', KEEP = 6, MAXLIVE = 3, NEAR = 28;        // 풀어 둔 묶음 수 · 동시에 말하는 사람 수 · 이보다 먼 사람의 말은 틀지 않는다(m)
export const VOICES = ['f1', 'f2', 'm1', 'm2'];
let IDX = null, PL = null; const byText = new Map(), bufs = new Map(), live = new Map(); let tick = 0;   // bufs: 파일 → { buf, p(받는 중), t(마지막으로 쓴 때) } · live: 사람 → 소리 마디
const norm = t => String(t == null ? '' : t).trim();
fetch(DIR + 'index.json').then(r => (r.ok ? r.json() : null)).then(j => { if (!j || !j.packs) return; IDX = j; for (const id in j.lines) byText.set(norm(j.lines[id].t), id); warm('life'); }).catch(() => { /* 음성 없이 돈다 */ });

// 그 사람의 목소리 키. 여자·남자 두 개씩을 생김새 번호로 나눈다(같은 사람은 늘 같은 목소리)
export function voiceKey(h) { if (!h) return VOICES[0]; if (h.voice) return h.voice; const odd = (h.av | 0) & 1; return h.fem ? (odd ? 'f2' : 'f1') : (odd ? 'm2' : 'm1'); }
function clipOf(text, key) { if (!IDX) return null; const id = byText.get(norm(text)); if (!id) return null; const L = IDX.lines[id], P = IDX.packs[L.p], V = P && P[key], c = V && V.clips[id]; return c ? { file: V.file, off: c[0], dur: c[1] } : null; }
export function has(text, key) { if (key) return !!clipOf(text, key); return VOICES.some(k => clipOf(text, k)); }

function load(file) {
  let e = bufs.get(file); if (e) { e.t = ++tick; return e; }
  const ac = AU.voiceCtx(); if (!ac) return null;                                 // 아직 소리를 낼 수 없다(시작 전)
  e = { buf: null, t: ++tick, p: null }; bufs.set(file, e);
  e.p = fetch(DIR + file).then(r => { if (!r.ok) throw new Error(file + ' ' + r.status); return r.arrayBuffer(); }).then(a => ac.decodeAudioData(a)).then(b => { e.buf = b; e.p = null; trimCache(); }).catch(() => { bufs.delete(file); });
  return e;
}
function trimCache() { if (bufs.size <= KEEP) return; const old = [...bufs].filter(([f, e]) => e.buf && !f.startsWith('life_')).sort((a, b) => a[1].t - b[1].t); while (bufs.size > KEEP && old.length) bufs.delete(old.shift()[0]); }
// 묶음을 미리 받아 둔다(대화를 걸 수 있게 됐을 때 등). key 를 안 주면 그 묶음의 모든 목소리
export function warm(pack, key) { if (!IDX || !IDX.packs[pack]) return; for (const k in IDX.packs[pack]) if (!key || k === key) load(IDX.packs[pack][k].file); }

// 말풍선 없이 목소리만 튼다. 음성 길이(초)를 돌려준다. 그 글자의 음성이 없으면 0. 아직 받는 중이면 이번에는 소리 없이 길이만 돌려준다
export function speak(h, text) {
  const c = h && clipOf(text, voiceKey(h)); if (!c) return 0;
  const e = load(c.file); if (!e || !e.buf) return c.dur;
  if (PL && Math.hypot(h.x - PL.x, h.z - PL.z) > NEAR) return c.dur;
  hush(h); if (live.size >= MAXLIVE) return c.dur;
  const src = AU.speech(e.buf, Math.max(0, c.off - 0.015), c.dur + 0.05, h.x, h.z); if (!src) return c.dur;
  live.set(h, src); src.addEventListener('ended', () => { if (live.get(h) === src) live.delete(h); });
  return c.dur;
}
export function hush(h) { if (!h) { for (const k of [...live.keys()]) hush(k); return; } const s = live.get(h); if (!s) return; live.delete(h); try { s.stop(); } catch (e) { /* 이미 끝난 소리 */ } }

onSay((h, text) => speak(h, text));
HOOKS.update.push((dt, w, player) => { PL = player; });
HOOKS.begin.push(() => { warm('life'); });                                        // 시작 버튼 뒤에야 소리를 풀 수 있다
HOOKS.enter.push(() => { hush(); });                                              // 월드를 옮기면 하던 말을 끊는다
(HOOKS.home = HOOKS.home || []).push(() => { hush(); });
