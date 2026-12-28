// closet.js — 옷 갈아입기. 내 캐릭터의 옷 · 옷 색 · 머리 색 · 소품을 바꾸고, 입은 그대로 이 브라우저에 남긴다.
//   여는 길: Tab 메뉴 [설정] → 옷 / 사무실 옷장 앞에서 E / 세탁소 앞에서 E.
//   ↑ ↓ 줄, ← → 값. 바꾸면 바로 입는다. 카메라가 앞으로 돌아와 그 부위를 비춘다(가방을 고르면 등을 보인다). 빈 곳을 끌면 몸을 돌린다.
//   옷 모델은 거리의 사람들과 함께 쓴다(avatars.js dress · redress). 뼈대와 하던 동작은 그대로 두고 겉모습만 바꾼다.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { THREE, HOOKS, TEST, ctx, camera, clamp, getHour, solid } from './core.js';
import { AV, castOf, hurry, dress, redress, setFill, bodyReady } from './avatars.js';
import { place } from './people.js';
import { sfx } from './audio.js';
import { panelUI as UI } from './mission.js';
import { addOffer } from './interact.js';
import { gridOf } from './runner.js';
import { frontAnchors, shopOpen } from './shopfronts.js';
import { inside } from './geo2d.js';
import { OUTFITS, COLORS, HAIRS, SLOTS, HOODED, HOOD_FITS, lookOf, clearLook, dressed, saveCloset, setCast } from './closetdata.js';

// ── 수치 표 ─────────────────────────────────────────────────────────────
const CL = {
  blend: 0.55, ease: 5,                          // 카메라가 앞으로 오는 시간(초) · 부위를 옮겨 갈 때의 빠르기
  // 비추는 곳: [카메라 거리 m, 보는 높이(눈높이 비율), 카메라 높이(비율), 몸을 돌리는 각 rad]
  view: { full: [3.3, 0.56, 0.72, 0.18], low: [2.6, 0.36, 0.6, 0.18], head: [1.35, 0.985, 1.0, 0.3], bust: [1.7, 0.84, 0.92, 0.12], back: [2.9, 0.66, 0.84, 2.55] },
  shift: 0.36,                                   // 사람을 화면 오른쪽으로 미는 정도(반쪽 너비 비율): 왼쪽은 목록이 가린다
  fill: { night: 0.17, indoor: 0.04 },           // 어두운 곳에서 옷에 더하는 빛
  rack: { x: 29.3, z: 14.57, w: 1.5, d: 0.56, h: 1.72, near: 1.7 },   // 사무실 옷걸이: 엘리베이터 앞을 나와 바로 옆 벽(두 층이 같은 자리)
  shop: { near: 2.1 },                           // 거리의 세탁소: 문 앞 이 거리 안
  odds: { color: 0.5, hair: 0.25, prop: 0.3 },   // '아무거나'에서 바꿀 확률
};
const gaze = new THREE.Vector3(), _a = new THREE.Vector3(), _t = new THREE.Vector3(), _d = new THREE.Vector3(); let P = null, tok = 0, spin = 0, face = 0, yaw0 = 0, lastH = null, loading = false;
const V = { room: 3.3, on: false, k: 0, d: 3.3, t: 0.56, y: 0.72, a: 0.18, want: 'full' };

// ── 지금 입은 것 ────────────────────────────────────────────────────────
const cast = () => castOf(P.h.av), SETS = {}, set = c => SETS[c] || (SETS[c] = OUTFITS[AV[c].female ? 'f' : 'm'].filter(o => !HOODED.has(o[0]) || HOOD_FITS.has(AV[c].head))), bodyOf = c => { const L = lookOf(c), S = set(c); return S.some(o => o[0] === L.body) ? L.body : AV[c].body; };
const origProp = (c, s) => AV[c].props.find(p => s.of.includes(p.split(':')[0])) || 'none';
const slotList = (c, s) => { const o = origProp(c, s); return s.list.some(x => x[0] === o) ? s.list : [...s.list, [o, '원래 것']]; };      // 이 캐릭터가 처음부터 하고 있던 소품이 목록에 없으면 끝에 더한다
const propOf = (c, s) => { const v = lookOf(c)[s.id]; return slotList(c, s).some(x => x[0] === v) ? v : origProp(c, s); };
const colorOf = (c, k, list) => { const v = lookOf(c)[k]; return list.some(x => x[0] === v) ? v : ''; };
function build(c) {                                                            // 저장한 모습 → avatars.js dress 가 받는 꼴
  const a = AV[c], body = bodyOf(c), own = body === a.body, O = set(c).find(o => o[0] === body), t = colorOf(c, 'top', COLORS), b = colorOf(c, 'bot', COLORS), h = colorOf(c, 'hair', HAIRS);
  return { body, top: t ? { to: t, mean: O ? O[2] : 0.1 } : own ? a.top : undefined, bot: b ? { to: b, mean: O ? O[3] : 0.1 } : own ? a.bot : undefined, hair: h ? h.slice(1) : a.hair, helmet: own && !!a.hat && propOf(c, SLOTS[0]) === 'none', props: SLOTS.filter(s => s.id !== 'hat' || !HOODED.has(body)).map(s => propOf(c, s)).filter(p => p !== 'none') };
}
async function wear(h) {
  const c = castOf(h.av), my = ++tok, o = build(c); loading = !bodyReady(o.body); if (loading) paint();
  try { const i = await dress(c, o); if (my !== tok || P.h !== h) return; redress(h.o, i); h.av = i; h._buttSel = h._torSel = null; }      // 앉는 높이 · 등 깊이는 새 옷으로 다시 잰다(interact.js 가 사람마다 메시를 기억해 둔다) catch (e) { console.warn('옷을 받지 못했습니다', e); if (my === tok && V.on) UI.toast('옷장', '옷을 받지 못했습니다. 다시 골라 주세요.', 3); }
  finally { if (my === tok) { loading = false; paint(); } }
}

// ── 창 ─────────────────────────────────────────────────────────────────
const css = document.createElement('style'); css.textContent = `
#ms-m.closet{background:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;cursor:grab;touch-action:none;overflow:hidden auto}
#ms-m.closet .in{margin:max(8px,7vh) auto auto 0;padding:0 0 12px max(12px,3vw)}
#ms-m.closet .gm{width:min(400px,52vw)}
body.cl-on #ms-top{visibility:hidden}
#ms-m.closet .gm-h{margin-bottom:8px;text-shadow:0 1px 10px rgba(0,0,0,.6)}
#ms-m.closet .gm-l button,#ms-m.closet .cl-b button{background:rgba(0,0,0,.74)}
#ms-m.closet .gm-l button.sel,#ms-m.closet .cl-b button.sel{background:#f1f1f1;color:#0c0c0e}
#ms-m.closet .gm-l button>span:first-child{flex:none;width:76px;opacity:.86}
#ms-m.closet .gm-l em{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;text-align:center;display:flex;align-items:center;justify-content:center;gap:8px}
#ms-m.closet .gm-l em>span{overflow:hidden;text-overflow:ellipsis}
.cl-a{flex:none;width:26px;height:26px;display:grid;place-items:center;font:700 19px/1 Pretendard,sans-serif;font-style:normal;opacity:.55}
.sel .cl-a{opacity:1}
.cl-c{flex:none;width:14px;height:14px;box-sizing:border-box;border:1px solid rgba(128,128,128,.75)}
.cl-p{display:flex;align-items:center;gap:3px;min-height:30px;padding:3px 12px;box-sizing:border-box;background:rgba(0,0,0,.74);font-size:13px;font-weight:600;flex-wrap:wrap}
.cl-p i{width:18px;height:18px;box-sizing:border-box;border:1px solid rgba(255,255,255,.35);cursor:pointer}.cl-p i.on{outline:2px solid #fff;outline-offset:1px}
.cl-p i.no{background:linear-gradient(135deg,transparent 46%,#fff 46% 54%,transparent 54%)}
.cl-b{display:grid;grid-template-columns:1fr 1fr 1.15fr;gap:2px}
#ms-m.closet .cl-b button{min-height:36px;line-height:36px;text-align:center;justify-content:center;font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden}
#ms-m.closet .gm-f{justify-content:flex-start;text-shadow:0 1px 8px rgba(0,0,0,.8)}
@media (max-width:760px),(max-height:580px){#ms-m.closet .gm-l button{min-height:26px;padding:0 8px}#ms-m.closet .gm-l button>span:first-child{width:62px}.cl-a{height:22px}.cl-p{min-height:25px;padding:2px 8px}.cl-p i{width:15px;height:15px}#ms-m.closet .cl-b button{min-height:29px;line-height:29px;font-size:12.5px}#ms-m.closet .gm-t{font-size:22px}#ms-m.closet .in{margin-top:8px}#ms-m.closet .gm-f{margin-top:6px}}
@media (max-height:430px){#ms-m.closet .gm-l button{min-height:22px;font-size:12.5px}.cl-a{height:18px}#ms-m.closet .cl-b button{min-height:25px;line-height:25px}.cl-p{min-height:22px}#ms-m.closet .gm-h{margin-bottom:5px}#ms-m.closet .gm-t{font-size:19px}}
`; document.head.appendChild(css);
// 줄: view = 비추는 곳 · list 값 목록 · cur 지금 값의 자리 · put 값 넣기
const colorRow = (id, name, list, view) => ({ id, name, view, pal: list, list: () => list, cur: c => list.findIndex(x => x[0] === colorOf(c, id, list)), put: (c, x) => { if (x[0]) lookOf(c)[id] = x[0]; else delete lookOf(c)[id]; } });
const ROWS = [
  { id: 'cast', name: '캐릭터', view: 'full', n: () => ctx.actions.avatars(), cur: () => ctx.actions.avatar(), text: c => `${c + 1} / ${ctx.actions.avatars()}` },
  { id: 'body', name: '옷', view: 'full', list: c => set(c), label: o => o[1], cur: c => Math.max(0, set(c).findIndex(o => o[0] === bodyOf(c))), put: (c, o) => { if (o[0] === AV[c].body) delete lookOf(c).body; else lookOf(c).body = o[0]; } },
  colorRow('top', '윗옷 색', COLORS, 'full'), colorRow('bot', '아래옷 색', COLORS, 'low'), colorRow('hair', '머리 색', HAIRS, 'head'),
  ...SLOTS.map(s => ({ id: s.id, name: s.name, view: { bag: 'back', badge: 'bust' }[s.id] || 'head', list: c => slotList(c, s), cur: c => slotList(c, s).findIndex(x => x[0] === propOf(c, s)), put: (c, x) => { if (x[0] === origProp(c, s)) delete lookOf(c)[s.id]; else lookOf(c)[s.id] = x[0]; } })),
];
const rowOf = id => ROWS.find(r => r.id === id), isOpen = () => !!UI.panel && UI.panel.cls === 'closet', selId = () => UI.panel && UI.panel.sel && UI.panel.sel.dataset.id;
const value = (r, c) => { if (r.id === 'cast') return `<span>${r.text(r.cur())}</span>`; const x = r.list(c)[r.cur(c)] || ['', '']; return r.pal ? `${x[0] ? `<i class="cl-c" style="background:${x[0]}"></i>` : ''}<span>${x[1]}</span>` : `<span>${r.label ? r.label(x) : x[1]}</span>`; };
function paint() {                                                             // 값과 아래 안내 줄만 다시 적는다
  if (!isOpen()) return; const c = cast(), M = UI.M; for (const r of ROWS) { const e = M.querySelector(`[data-id="${r.id}"] em`), v = value(r, c); if (e && e._v !== v) e.innerHTML = e._v = v; }
  const r = rowOf(selId()), q = M.querySelector('.cl-p'); if (!q) return; const v = loading ? '옷을 꺼내는 중…' : r && r.id === 'hat' && HOODED.has(bodyOf(c)) ? '후드를 쓰고 있어 모자는 보이지 않습니다.' : !r ? '바꾸면 바로 입습니다. 이 브라우저에 남습니다.' : r.pal ? r.pal.map((x, i) => `<i data-pal="${i}" title="${x[1]}" class="${x[0] ? '' : 'no'}${i === r.cur(c) ? ' on' : ''}" style="background-color:${x[0] || 'transparent'}"></i>`).join('') : `${r.cur(c) + 1} / ${r.n ? r.n() : r.list(c).length}`; if (q._v !== v) q.innerHTML = q._v = v;
}
function change(id, d, at) {
  const r = rowOf(id), c = cast(); if (!r) return; rustle();
  if (id === 'cast') { const b = P.busy; if (b && b.by === 'mission') P.busy = null; ctx.actions.swap(d); if (!P.busy) P.busy = b; return paint(); }      // 창이 세워 둔 것만 잠깐 푼다. 새 사람의 옷은 아래 update 훅이 입힌다
  const L = r.list(c), i = at != null ? at : (r.cur(c) + d + L.length) % L.length; r.put(c, L[i]); if (dressed(c) || castOf(P.h.av) !== P.h.av) wear(P.h); paint();
}
function shuffle() {
  const c = cast(), any = L => L[Math.floor(Math.random() * L.length)], hit = k => Math.random() < CL.odds[k]; clearLook(c); rowOf('body').put(c, any(set(c))); for (const k of ['top', 'bot']) rowOf(k).put(c, hit('color') ? any(COLORS) : COLORS[0]); rowOf('hair').put(c, hit('hair') ? any(HAIRS) : HAIRS[0]);
  for (const s of SLOTS) rowOf(s.id).put(c, hit('prop') ? any(slotList(c, s)) : ['none']); rustle(); wear(P.h); paint();
}
const rustle = () => { try { sfx.play('cloth_l', { db: -22 }); } catch { /* 소리 없이 */ } };
const can = () => !!P && !!P.h && !P.veh && !(P.down > 0) && !P.air && !ctx.riding && !UI.cut && (!P.busy || P.busy.by === 'mission');
export function openCloset() {
  if (!can()) { UI.toast('옷장', '서 있을 때만 갈아입을 수 있습니다.', 3); return false; } if (UI.panel) UI.closePanel();
  UI.openPanel('closet', `<div class="gm"><div class="gm-h"><div class="gm-t">옷 갈아입기</div></div><div class="gm-l">${ROWS.map(r => `<button type="button" data-do="row" data-id="${r.id}"${r.id === 'body' ? ' data-first' : ''}><span>${r.name}</span><i class="cl-a" data-dir="-1">‹</i><em></em><i class="cl-a" data-dir="1">›</i></button>`).join('')}<div class="cl-p"></div><div class="cl-b"><button type="button" data-do="any">아무거나</button><button type="button" data-do="undo">처음 옷으로</button><button type="button" data-do="esc">입고 나가기</button></div></div>${UI.hint([['← →', '바꾸기'], ['↑ ↓', '고르기'], ['Esc', '나가기', 'esc']])}</div>`,
    (d, b) => { if (d === 'esc') return shut(); if (d === 'any') return shuffle(); if (d === 'undo') { const c = cast(); clearLook(c); rustle(); if (P.h.av !== c) wear(P.h); return paint(); } if (d === 'row') change(b.dataset.id, 1); },
    { esc: shut, two: true, keys: k => { const d = k === 'ArrowLeft' || k === 'KeyA' ? -1 : k === 'ArrowRight' || k === 'KeyD' ? 1 : 0, id = selId(); if (!d || !id) return false; change(id, d); return true; }, onSel: () => { const r = rowOf(selId()); const v = r ? r.view : 'full'; if (V.want !== v) spin = 0; V.want = v; paint(); } });
  camera.getWorldDirection(_d); stand(ctx.cur, Math.atan2(_d.x, _d.z)); face = P.heading; spin = 0; lit(true); V.want = 'full'; paint(); return true;
}
// 카메라가 설 쪽을 고른다: 게임 카메라가 있던 쪽부터 둘러보며, 벽과 키 큰 가구에 막히지 않고 사람이 가로막지 않는 쪽. 고른 방향(yaw0)과 물러설 수 있는 거리(room)를 적는다
const shiftAt = d => CL.shift * d * Math.tan(camera.fov * Math.PI / 360) * camera.aspect;
const shutAt = (w, x, z) => w.cols.some(c => c.x0 !== undefined && (c.tall || c.top === undefined || c.top > 1) && x > c.x0 - 0.15 && x < c.x1 + 0.15 && z > c.z0 - 0.15 && z < c.z1 + 0.15) || (!w.indoor && !!w.polys && w.polys.some(q => inside(q, x, z, 0.3)))
  || (w.vehicles || []).some(v => { const dx = x - v.x, dz = z - v.z, s = Math.sin(v.heading || 0), c = Math.cos(v.heading || 0), S = v.s || {}, r = (S.cr || 0.4) + 0.25; return Math.abs(dx * c - dz * s) < r && Math.abs(dx * s + dz * c) < (S.hl || 0) + r; });      // 탈것(세워 둔 것 · 지나가는 것)이 선 자리
function stand(w, a0) {
  let best = -9; const far = CL.view.full[0];
  for (let i = 0; i < 16; i++) {
    const a = a0 + (i & 1 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 8, ox = -Math.sin(a), oz = -Math.cos(a); let d = far;
    for (; d > 0.8; d -= 0.25) { const o = shiftAt(d), ex = ox * d - oz * o, ez = oz * d + ox * o, n = Math.ceil(d / 0.2); let ok = true; for (let k = 2; k <= n && ok; k++) ok = !shutAt(w, P.x + ex * k / n, P.z + ez * k / n); if (ok) break; }
    const o = shiftAt(d), ex = ox * d - oz * o, ez = oz * d + ox * o, L = ex * ex + ez * ez; let crowd = 0; for (const h of w.humans || []) { if (h === P.h || !h.g.visible) continue; const x = h.x - P.x, z = h.z - P.z, t = clamp((x * ex + z * ez) / L, 0, 1); if (Math.hypot(x - ex * t, z - ez * t) < 0.55) crowd++; }
    const v = d - Math.abs(Math.atan2(Math.sin(a - a0), Math.cos(a - a0))) * 0.3 - Math.min(crowd, 3) * 0.6; if (v > best) { best = v; yaw0 = a; V.room = d; }
  }
}
const lit = on => { V.on = on; document.body.classList.toggle('cl-on', on); };      // 옷장을 연 동안에는 미션 안내(#ms-top)를 가린다
function shut() { if (isOpen()) UI.closePanel(); lit(false); saveCloset(); }

// 마우스 · 손가락: 화살표(줄 안) · 색 조각 · 빈 곳 끌기
UI.M.addEventListener('click', e => { if (!isOpen()) return; const a = e.target.closest('[data-dir]'), q = e.target.closest('[data-pal]'); if (a) { const b = a.closest('[data-do]'); e.stopImmediatePropagation(); UI.select(b); change(b.dataset.id, +a.dataset.dir); } else if (q) { e.stopImmediatePropagation(); change(selId(), 0, +q.dataset.pal); } }, true);
let drag = null; UI.M.addEventListener('pointerdown', e => { if (isOpen() && !e.target.closest('.gm-l,.gm-f')) { drag = e.pointerId; try { UI.M.setPointerCapture(drag); } catch { /* 합성 이벤트 */ } } }); UI.M.addEventListener('pointermove', e => { if (drag === e.pointerId && isOpen()) spin += e.movementX * 0.011; }); for (const n of ['pointerup', 'pointercancel']) UI.M.addEventListener(n, () => { drag = null; });

// ── 매 프레임 ───────────────────────────────────────────────────────────
HOOKS.update.push((dt, w, pl) => {
  P = pl; const h = pl.h; if (!h) return;
  if (h !== lastH) { lastH = h; const c = castOf(h.av); setCast(c); if (V.on) saveCloset(); else if (h.av !== c || dressed(c)) saveCloset(); if (dressed(c) && h.av === c) wear(h); else if (h.av === c) hurry(c).catch(() => 0); paint(); }      // 처음 시작했거나 캐릭터를 바꿨다: 그 사람이 지난번에 입은 옷을 입힌다
  if (V.on && !isOpen()) { lit(false); saveCloset(); }                        // 다른 창이 밀어냈다
});
const turn = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
HOOKS.late.push((dt, w, pl, cam) => {
  if (!V.on && V.k <= 0) return;
  const h = pl.h, y0 = h.y || 0; V.k = clamp(V.k + (V.on ? dt : -dt) / CL.blend, 0, 1); const e = V.k * V.k * (3 - 2 * V.k), q = Math.min(1, dt * CL.ease), W = CL.view[V.want];
  V.d += (W[0] - V.d) * q; V.t += (W[1] - V.t) * q; V.y += (W[2] - V.y) * q; V.a = turn(V.a, W[3], q);
  const tall = (h.bones && h.bones.Bip01_Head ? h.bones.Bip01_Head.getWorldPosition(_a).y + 0.07 : 1.6) - y0, ox = -Math.sin(yaw0), oz = -Math.cos(yaw0), d = Math.max(0.75, Math.min(V.d * tall / 1.62, V.room)), up = clamp((V.d - d) / 1.6, 0, 1), off = shiftAt(d), sx = -oz * off, sz = ox * off;      // up: 좁아서 가까이 섰으면 윗몸을 본다
  _a.set(pl.x + ox * d + sx, y0 + (V.y + (0.92 - V.y) * up) * tall, pl.z + oz * d + sz); _t.set(pl.x + sx, y0 + (V.t + (0.8 - V.t) * up) * tall, pl.z + sz);
  if (V.on) { face = turn(face, Math.atan2(_a.x - pl.x, _a.z - pl.z) + V.a + spin, Math.min(1, dt * 7)); pl.heading = h.heading = face; place(h); gaze.copy(_a); } ctx.gaze = V.on && V.want !== 'back' ? gaze : null;
  cam.getWorldDirection(_d).multiplyScalar(Math.hypot(cam.position.x - pl.x, cam.position.z - pl.z)).add(cam.position); cam.position.lerp(_a, e); cam.lookAt(_t.lerp(_d, 1 - e));
  const H = getHour(), dark = w.indoor ? CL.fill.indoor : CL.fill.night * clamp(H > 12 ? (H - 17.5) / 2 : (7 - H) / 1.5, 0, 1); setFill(dark * e);
});

// ── 옷장이 있는 곳 ──────────────────────────────────────────────────────
// 사무실: 벽에 붙은 옷걸이(걸린 옷 · 접은 옷 · 모자)와 전신 거울. 정점 색만 쓰는 메시 하나와 거울 하나다
function garment(col, w, h, sleeve) {                                          // 옷걸이에 걸린 옷 하나(옆에서 본 두께 6cm). 어깨는 비스듬하고 아래로 갈수록 조금 넓다
  const g = new THREE.BoxGeometry(0.06, h, w, 1, 5, 6), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) / h + 0.5, z = p.getZ(i) / (w / 2), up = Math.max(0, y - 0.86) / 0.14; p.setXYZ(i, p.getX(i) * (0.75 + 0.35 * (1 - y)) + 0.008 * Math.sin(z * 5 + y * 7), p.getY(i) - 0.07 * z * z * up, p.getZ(i) * (1 + 0.08 * (1 - y)) * (1 - 0.1 * up)); }
  const L = [g]; if (sleeve) for (const s of [-1, 1]) { const a = new THREE.BoxGeometry(0.05, h * 0.78, 0.1, 1, 3, 1); a.rotateX(s * -0.1); a.translate(0.005, h * 0.02, s * (w / 2 + 0.035)); L.push(a); } for (const q of L) paintGeo(q, col); return L;
}
const _c = new THREE.Color();
function paintGeo(g, col) { _c.set(col); const n = g.attributes.position.count, N = g.attributes.normal, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const k = 0.82 + 0.18 * Math.max(0, N.getY(i)) - 0.06 * Math.abs(N.getX(i)); a[i * 3] = _c.r * k; a[i * 3 + 1] = _c.g * k; a[i * 3 + 2] = _c.b * k; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; }
function buildRack(w) {
  const K = CL.rack, wall = w.cols.find(c => c.x0 < K.x - K.w / 2 && c.x1 > K.x + K.w / 2 + 0.6 && Math.abs(c.z1 - 14.5) < 0.12); if (!wall) return;      // 그 벽이 없으면 놓지 않는다
  const L = [], at = (g, x, y, z) => { g.translate(x, y, z); L.push(g); }, bar = (len, r, col, ax) => { const g = new THREE.CylinderGeometry(r, r, len, 10); if (ax === 'x') g.rotateZ(Math.PI / 2); if (ax === 'z') g.rotateX(Math.PI / 2); return paintGeo(g, col); }, box = (a, b, c, col) => paintGeo(new THREE.BoxGeometry(a, b, c), col), hw = K.w / 2, zc = K.d / 2;
  for (const s of [-1, 1]) { at(bar(K.h, 0.017, '#2a2b2f'), s * hw, K.h / 2, zc); at(box(0.05, 0.03, K.d, '#2a2b2f'), s * hw, 0.03, zc); } at(bar(K.w, 0.015, '#2a2b2f', 'x'), 0, K.h - 0.06, zc); at(box(K.w - 0.04, 0.025, K.d - 0.1, '#b58a58'), 0, 0.2, zc); at(box(K.w - 0.04, 0.022, K.d - 0.16, '#b58a58'), 0, K.h + 0.02, zc);
  const cols = ['#2b3b57', '#d8d2c4', '#7c2f33', '#4a5a48', '#1f2023', '#8aa7c4', '#c9a55a', '#5d4433', '#e3e1dc', '#3c3f45', '#a86a7a'], n = cols.length;
  for (let i = 0; i < n; i++) { const x = -hw + 0.13 + (K.w - 0.26) * i / (n - 1), h = [0.72, 0.66, 0.92, 0.7, 0.98][i % 5], g = garment(cols[i], 0.4, h, i % 3 !== 1), a = ((i * 37) % 11 - 5) * 0.03; for (const q of g) { q.rotateY(a); at(q, x, K.h - 0.17 - h / 2, zc); } const hook = new THREE.TorusGeometry(0.022, 0.0035, 5, 10, Math.PI * 1.3); hook.rotateY(Math.PI / 2); at(paintGeo(hook, '#8e9094'), x, K.h - 0.075, zc); at(bar(0.05, 0.0035, '#8e9094'), x, K.h - 0.12, zc); }
  for (const [x, c] of [[-0.5, ['#3d4d6b', '#cfc8ba', '#6e6f73']], [-0.12, ['#8c3a3f', '#e8e5de']]]) c.forEach((q, i) => at(box(0.3 - i * 0.012, 0.055, 0.26 - i * 0.01, q), x, 0.24 + i * 0.058, zc));      // 접은 옷
  for (const [x, c] of [[0.28, '#2d2f36'], [0.55, '#8a2222']]) { const d = new THREE.SphereGeometry(0.095, 14, 7, 0, 6.2832, 0, Math.PI / 2); d.scale(1, 1.05, 1.1); at(paintGeo(d, c), x, 0.215, zc); at(box(0.15, 0.008, 0.09, c), x, 0.225, zc + 0.13); }
  for (const [x, c] of [[-0.45, '#c4bcae'], [0.1, '#4e6b5c'], [0.5, '#22252b']]) at(box(0.34, 0.2, 0.28, c), x, K.h + 0.13, zc);      // 위 선반의 상자
  // 거울 틀
  const mx = hw + 0.42; at(box(0.6, 1.74, 0.03, '#2a2b2f'), mx, 0.91, 0.06);
  const m = new THREE.Mesh(mergeGeometries(L.map(g => g.index ? g.toNonIndexed() : g)), new THREE.MeshLambertMaterial({ vertexColors: true })); m.position.set(K.x, 0, K.z); m.castShadow = m.receiveShadow = true; w.group.add(m);
  const c = document.createElement('canvas'); c.width = 64; c.height = 192; const q = c.getContext('2d'), gr = q.createLinearGradient(0, 0, 0, 192); gr.addColorStop(0, '#e9edf0'); gr.addColorStop(0.55, '#c3c9cf'); gr.addColorStop(0.74, '#a9a7a6'); gr.addColorStop(1, '#8f8a88'); q.fillStyle = gr; q.fillRect(0, 0, 64, 192); q.fillStyle = 'rgba(255,255,255,.28)'; q.beginPath(); q.moveTo(8, 0); q.lineTo(26, 0); q.lineTo(-20, 192); q.lineTo(-38, 192); q.fill(); q.beginPath(); q.moveTo(60, 0); q.lineTo(66, 0); q.lineTo(28, 192); q.lineTo(20, 192); q.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const g = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 1.66), new THREE.MeshLambertMaterial({ map: t })); g.position.set(K.x + mx, 0.91, K.z + 0.078); w.group.add(g);
  const slots = [[2.4, 0.5], [-2.0, 0.45], [2.4, 1.5], [-2.0, 1.4], [-2.0, 2.3]]; for (const p of w.props || []) if (Math.abs(p.x - K.x - 0.3) < 1.7 && p.z < K.z + 2.4 && slots.length) { const [a, b] = slots.shift(); p.x = K.x + a; p.z = K.z + b; if (p.obj) { p.obj.position.x = p.x; p.obj.position.z = p.z; } }      // 그 자리에 있던 화분과 의자는 양옆으로 비킨다
  solid(w, K.x - hw - 0.03, 14.4, K.x + mx + 0.3, K.z + K.d, false); gridOf(w, true); w._closet = { x: K.x + 0.3, z: K.z + K.d, offer: null };
}
const offerOf = (S, text, d, dx, dz, pl) => { const o = S.offer || (S.offer = { id: S, sc: 0, text, fn: openCloset, x: S.x, z: S.z }); o.sc = d + 0.8 * (1 - (dx * Math.sin(pl.heading) + dz * Math.cos(pl.heading)) / Math.max(d, 0.05)); return o; };
addOffer((w, pl) => { const S = w._closet; if (!S || pl.carry) return null; const dx = S.x - pl.x, dz = S.z - pl.z, d = Math.hypot(dx, dz); return d < CL.rack.near && dz < 0 ? offerOf(S, '옷 갈아입기', d, dx, dz, pl) : null; });
addOffer((w, pl) => {                                                          // 세탁소 문 앞: 맡겨 둔 옷으로 갈아입는다(문을 연 동안)
  const L = w._laundry; if (!L || pl.carry) return null; for (const S of L) { const dx = S.x - pl.x, dz = S.z - pl.z, d = Math.hypot(dx, dz); if (d < CL.shop.near && dx * S.nx + dz * S.nz < 0.1 && shopOpen(S.kind, getHour(), S.seed)) return offerOf(S, '맡긴 옷으로 갈아입기', d, dx, dz, pl); } return null;
});
HOOKS.built.push(w => { try { if (w.key === 'f10' || w.key === 'f11') buildRack(w); else if (w.key === 'osm') w._laundry = frontAnchors().filter(a => a.type === 'laundry').map(a => ({ x: a.x, z: a.z, nx: a.nx, nz: a.nz, kind: a.kind, seed: a.seed, offer: null })); } catch (e) { console.error('closet:', e); } });

ctx.closet = { open: openCloset, can, name: () => P && P.h ? (set(cast()).find(o => o[0] === bodyOf(cast())) || ['', ''])[1] : '' };
if (TEST) window.__closet = { CL, V, open: openCloset, shut, change, shuffle, ROWS, get loading() { return loading; }, cast, look: () => lookOf(cast()), wear: () => wear(P.h) };
