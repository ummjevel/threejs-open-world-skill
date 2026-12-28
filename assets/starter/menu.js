// menu.js — Tab 메뉴. 자주 쓰지 않는 단축키는 여기에 모은다(시간, 화질, 날씨, 음악 …). 화면 요소는 이 모듈이 직접 만들어 붙인다.
//   여닫기: Tab · Esc · 닫기 단추 · 바깥 누르기. 닫는 길이 하나뿐이면 "메뉴가 안 닫힌다"는 일이 생긴다.
//   줄 추가: ROWS 에 { name, val, set } 을 넣는다. 다른 모듈은 addRow() 로 넣는다.
import { HOOKS, QUALITY, getQuality, setQuality, getHour, setHour } from './core.js';

const hhmm = h => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor(h % 1 * 60)).padStart(2, '0')}`;
const ROWS = [
  { name: '시간', val: () => hhmm(getHour()), set: d => setHour(getHour() + d * 0.5) },
  { name: '화질', val: () => QUALITY[getQuality()].name, set: d => setQuality(getQuality() + d) },
];
const KEYS = [['W A S D', '이동(화면 기준)'], ['↑ ← → ↓', '전진 · 방향 전환 · 돌아서기'], ['Shift', '달리기'], ['Space', '점프'], ['E', '행동'], ['마우스', '끌기: 시점 · 휠: 거리']];

const st = document.createElement('style'); st.textContent = `
#tabmenu{position:fixed;inset:0;z-index:40;display:none;place-items:center;background:rgba(9,10,18,.4)}
#tabmenu.on{display:grid}
#tabmenu .box{width:min(520px,92vw);max-height:92vh;overflow:auto;box-sizing:border-box;padding:22px 24px;border-radius:12px;background:rgba(20,22,34,.95);border:1px solid rgba(255,255,255,.14)}
#tabmenu .hd,#tabmenu .r{display:flex;align-items:center;gap:10px}#tabmenu .hd{justify-content:space-between;margin-bottom:12px;font-size:24px;font-weight:800}
#tabmenu .r{padding:6px 8px;border-radius:6px}#tabmenu .r.sel{background:rgba(255,93,158,.22)}#tabmenu .r span{flex:1;font-weight:600}#tabmenu .r b{min-width:120px;text-align:center}
#tabmenu button{all:unset;cursor:pointer;padding:5px 12px;border-radius:6px;background:rgba(255,255,255,.14);font-size:14px;font-weight:700}#tabmenu button:hover,#tabmenu button:focus-visible{background:var(--cyan);color:#111}
#tabmenu .k{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:6px 16px;margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,.14);font-size:13px}`;
const M = document.createElement('div'); M.id = 'tabmenu'; M.setAttribute('role', 'dialog'); M.setAttribute('aria-label', '메뉴'); document.head.append(st); document.body.append(M);
let open = false, sel = 0;
function build() { M.innerHTML = `<div class="box"><div class="hd">메뉴<button class="x">닫기 ✕</button></div>${ROWS.map((r, i) => `<div class="r" data-i="${i}"><span>${r.name}</span><button data-d="-1" aria-label="${r.name} 이전">◀</button><b></b><button data-d="1" aria-label="${r.name} 다음">▶</button></div>`).join('')}<div class="k">${KEYS.map(([k, t]) => `<div><kbd>${k}</kbd> ${t}</div>`).join('')}</div></div>`; draw(); }
function draw() { M.querySelectorAll('.r').forEach((e, i) => { e.classList.toggle('sel', i === sel); e.querySelector('b').textContent = ROWS[i].val(); }); }
export function addRow(row) { ROWS.push(row); build(); }
export function toggleMenu(on = !open) { open = on; M.classList.toggle('on', open); if (open) draw(); }
M.addEventListener('click', e => { if (e.target === M || e.target.closest('.x')) return toggleMenu(false); const b = e.target.closest('[data-d]'), r = e.target.closest('.r'); if (!r) return; sel = +r.dataset.i; if (b) { ROWS[sel].set(+b.dataset.d); b.blur(); } draw(); });
// 메뉴가 키를 게임보다 먼저 받는다. true 를 돌려주면 게임은 그 키를 쓰지 않는다.
HOOKS.modal = e => {
  if (e.code === 'Tab') { toggleMenu(); return true; } if (!open) return false;
  if (e.code === 'Escape') toggleMenu(false); else if (e.code === 'ArrowUp' || e.code === 'ArrowDown') { sel = (sel + (e.code === 'ArrowUp' ? -1 : 1) + ROWS.length) % ROWS.length; draw(); } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { ROWS[sel].set(e.code === 'ArrowLeft' ? -1 : 1); draw(); } return true;
};
build(); const hint = document.getElementById('hint'); if (hint) hint.onclick = () => toggleMenu(true);
