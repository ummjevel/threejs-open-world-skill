// avatars.js — 사람 모델(외형): 불러오기, 재질, 옷·머리·피부 색 변형, 체형, 소품, 지연 로딩. 동작은 people.js 쪽이 맡는다.
// 원본은 Microsoft Rocketbox(MIT) 성인 아바타. 뼈대가 성별마다 똑같아서(81본 Bip01) 머리와 몸(옷)을 따로 골라 붙인다 → 얼굴 54 × 옷 44 중 90가지 조합.
//   rb/pk/meta.json                   공용 뼈대 2벌, 머리·몸마다 피부·머리카락 기준 밝기
//   rb/pk/<머리>.bin   묶음: 형상 bin · 색 c · 노멀 n · 마스크 m(R 머리카락 · G 거칠기 · B 피부) · 머리카락 조각 색 h·알파 a · 안경 g·ga
//   rb/pk/b_<몸>.bin   묶음: 형상 bin · 색 c · 노멀 n · 마스크 m(R 상의 0 · 고정 0.5 · 하의 1, G 거칠기, B 피부)
// 새 얼굴(hm·hf)은 머리 모양·나이·골격은 한 모델에서, 이목구비는 다른 모델에서 가져와 섞어 구운 것이다(실제 인물이 아니다).
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three';
import { BUST } from './bustdata.js';

// ── 수치 표 ────────────────────────────────────────────────────────────
const DIR = 'rb/';
const MAT = {
  normal: 0.9,            // 노멀 맵 세기 (옷 주름·얼굴 굴곡)
  skinRough: 1.0,         // 거칠기 맵에 곱하는 값 (맵: 피부≈0.5, 천≈0.85, 눈≈0.1)
  skinWarm: 0.22,         // 빛이 스치는 경계에 더하는 붉은 기(피부 속 산란 흉내). 0이면 끔
  hairAlpha: 0.42,        // 머리카락·속눈썹 알파 자르기 기준
  hairRough: 0.9,         // 머리카락 조각은 반사를 거의 없앤다(납작한 판이라 하늘이 비치면 회색 판으로 보인다)
  env: 0.85,              // 하늘 반사 세기 (눈·안경 반사광)
  aniso: 4,
};
const LAZY = { eager: 4, gapMs: 60, ticks: 6, texMs: 2500 };   // 처음에 기다리는 인물 수, 뒤에서 받을 때 간격, 진행 막대 칸 수(people.js와 맞춤), 처음 그림을 기다리는 한도
const TAN = [0.90, 0.85, 0.80];                    // look.tan = 1 일 때 피부에 곱하는 값(선형). 음수면 밝아진다
const NECK = { from: 15, to: 21, sink: 0.9 };      // 다른 몸에 붙인 머리: 눈에서 이만큼(cm) 아래부터 목·가슴 피부를 옷 안쪽으로 조금 밀어 넣는다

// 처음 16종(얼굴 = 옷이 같은 모델). role: 'street' 거리 보행자 · 'office' 사무실 직원 · 'both' 어디든.
const BASE = {
  jacketF: ['Female_Adult_04', 'f004', 'street'],     // 가죽 봄버 재킷 + 카고 바지 + 부츠
  denimM: ['Male_Adult_12', 'm007', 'street'],        // 데님 재킷 + 청바지 + 흰 운동화
  hoodF: ['Female_Adult_12', 'f012', 'street'],       // 집업 후디 + 데님 반바지 + 스니커즈
  trackM: ['Male_Adult_10', 'm024', 'street'],        // 트랙 재킷
  teeF: ['Female_Adult_08', 'f008', 'street'],        // 프린트 티 + 청바지
  windM: ['Male_Adult_17', 'm022', 'street'],         // 바람막이 (모자를 쓰고 있다)
  plaidM: ['Delivery_Male_01', 'm112', 'street'],     // 체크 셔츠 + 비니 + 수염 (배달 기사)
  hoodM: ['Male_Adult_18', 'm023', 'street'],         // 후드를 쓴 회색 후디
  bootsF: ['Female_Adult_07', 'f007', 'street'],      // 재킷 + 청바지 + 롱부츠
  navyM: ['Business_Male_02', 'm008', 'office'],      // 남색 정장
  blazerF: ['Business_Female_02', 'f015', 'office'],  // 붉은 블레이저 + 안경 (중년)
  suitM: ['Business_Male_05', 'm016', 'office'],      // 검은 정장 + 보라 셔츠
  suitF: ['Business_Female_04', 'f020', 'office'],    // 줄무늬 바지 정장
  blouseF: ['Female_Adult_15', 'f018', 'office'],     // 블라우스 + 치마 + 부츠
  oxfordM: ['Male_Adult_08', 'm014', 'both'],         // 소매 걷은 셔츠 + 진 (비즈니스 캐주얼)
  pinkF: ['Female_Adult_05', 'f005', 'both'],         // 캐주얼 블레이저 + 청바지
};
const OLD = new Set(Object.values(BASE).map(b => b[1]));   // 텍스처 이름 규칙이 다른(rb/ 바로 아래) 모델

// 옷 색 변형: h=색상 회전(도), s=채도 배율, v=밝기 배율, mul=곱할 색, add=더할 색(검은 옷에 색을 넣을 때)
const T = (h = 0, s = 1, v = 1, mul = null, add = null) => ({ h, s, v, mul, add });
// 등장 인물 표. ★ 순서가 곧 AV 색인이다. 색인 1 = 플레이어 기본(game.js가 mkHuman(1)로 시작).
// 0~31: [기본 모델, { top, bot } 색 변형, 소품, 체형]   32~: L(얼굴, 옷, 역할, { top, bot, hair, tan, 체형, props, hat })
// 체형: s 키 배율 · fat 몸통·팔다리 굵기(±) · belly 배 · leg 다리 길이 · sh 어깨 너비 · sink 목을 옷 안으로 밀어 넣는 깊이(cm).  hair = 머리카락 색(16진수), tan = 피부 톤(+ 어둡게)
// 소품: 'shades' 선글라스 'specs:색' 뿔테 'wire:색' 가는 테 'cap:색' 'beanie:색' 'phones' 헤드폰 'buds' 이어폰 'mask:색' 'badge:끈 색' 사원증 'pack:색' 배낭 'tote:색' 에코백
const L = (head, body, role, o = {}) => ({ head, body, role, ...o });
const LOOKS = [
  ['denimM', null, [], { s: 1.0 }],
  ['jacketF', null, []],                                                             // ★ 플레이어 기본 (체형도 원본 그대로)
  ['navyM', null, [], { s: 0.98 }],
  ['hoodF', null, ['phones'], { s: 0.95 }],
  ['suitF', null, [], { s: 0.97 }],
  ['trackM', null, [], { s: 0.97 }],
  ['blazerF', null, [], { s: 0.95, fat: 0.07 }],
  ['windM', null, [], { s: 0.97 }],
  ['blouseF', null, [], { s: 0.98 }],
  ['plaidM', null, ['pack:3a4a3a'], { s: 0.99, fat: 0.05 }],
  ['oxfordM', null, [], { s: 1.02, fat: 0.03, sh: 1.03 }],
  ['teeF', null, ['shades'], { s: 0.96, fat: -0.03 }],
  ['suitM', null, [], { s: 1.03 }],
  ['hoodM', null, ['pack:1f1f24'], { s: 1.01, fat: -0.03 }],
  ['pinkF', null, [], { s: 0.95 }],
  ['bootsF', null, [], { s: 0.96 }],
  // 같은 모델의 다른 옷 색 + 소품 → 같은 사람이 여러 명 보이는 느낌을 줄인다
  ['trackM', { top: T(220, 0.9, 0.9) }, ['shades'], { s: 0.94, fat: 0.06 }],         // 빨강 → 파랑 트랙 재킷
  ['navyM', { top: T(0, 0.05, 1.3), bot: T(0, 0.05, 1.3) }, [], { s: 0.95, fat: 0.08 }],   // 남색 → 차콜 정장
  ['teeF', { top: T(0, 1, 1, [0.5, 0.85, 0.8]), bot: T(0, 0.5, 0.5) }, ['pack:7a2f2f'], { s: 0.93 }],   // 청록 티 + 진한 청바지
  ['denimM', { top: T(0, 0.15, 0.5), bot: T(0, 0.6, 0.65) }, ['cap:7a1f1f'], { s: 1.04 }],   // 블랙 데님
  ['blouseF', { top: T(105, 0.9, 0.9) }, [], { s: 0.95 }],                           // 파랑 → 와인색 블라우스
  ['windM', { top: T(155, 1, 0.9) }, [], { s: 0.95, fat: 0.08 }],                    // 파랑 → 주황 바람막이
  ['suitF', { top: T(0, 0, 2.4, null, [0.02, 0.02, 0.025]), bot: T(0, 0, 2.4, null, [0.02, 0.02, 0.025]) }, [], { s: 0.94, fat: 0.05 }],   // 검정 → 회색 정장
  ['plaidM', { top: T(130, 0.9, 0.9), bot: T(0, 0.7, 0.6) }, ['shades'], { s: 1.0, fat: 0.1 }],   // 빨강 → 초록 체크
  ['pinkF', { top: T(-140, 1, 0.95) }, [], { s: 0.93, fat: 0.05 }],                  // 분홍 → 하늘색 블레이저
  ['oxfordM', { top: T(0, 0, 1.08), bot: T(0, 0.2, 0.45) }, [], { s: 0.98 }],        // 흰 셔츠 + 검은 바지
  ['hoodM', { bot: T(0, 0.5, 2.2, [0.8, 0.9, 1.1]) }, ['phones'], { s: 0.97 }],
  ['jacketF', { bot: T(0, 0.1, 0.3) }, ['shades'], { s: 0.96 }],                     // 검은 카고 바지
  ['bootsF', { bot: T(0, 0.3, 0.45) }, ['pack:2b3340'], { s: 0.94, fat: 0.06 }],
  ['suitM', { top: T(-60), bot: T(-60) }, [], { s: 0.99, fat: 0.06 }],               // 보라 → 파랑 셔츠
  ['hoodF', { top: T(200), bot: T(0, 0.4, 1.25) }, [], { s: 0.92 }],                 // 초록 → 분홍 줄무늬 후디
  ['blazerF', { top: T(205, 0.8, 0.8), bot: T(0, 0.2, 1) }, [], { s: 0.93, fat: 0.12 }],   // 붉은색 → 청록 블레이저
  // ── 새 얼굴 (32~) ──
  L('hm01', 'm025', 'office', { s: 0.97, props: ['specs:17171a', 'badge:1f4fa0'] }),                    // 32 30대 · 흰 셔츠 + 검은 바지, 뿔테, 사원증
  L('hf12', 'f002', 'office', { s: 0.95, fat: -0.03, props: ['badge:c23a7a'] }),                         // 33 20대 · 긴 생머리, 흰 니트 + 치마
  L('hm04', 'm012', 'office', { s: 0.94, fat: 0.13, belly: 0.10, props: ['badge:1f4fa0'] }),             // 34 50대 · 이마가 넓은 반백, 회색 셔츠 + 면바지
  L('hf18', 'f014', 'office', { s: 0.95 }),                                                              // 35 30대 · 단발, 남색 정장
  L('hm08', 'm020', 'office', { s: 0.99, fat: -0.04 }),                                                  // 36 30대 · 차콜 정장
  L('hf05', 'f016', 'office', { s: 0.92, fat: 0.12 }),                                                   // 37 50대 · 짧은 파마머리, 갈색 치마 정장
  L('hm02', 'm013', 'both', { s: 0.97, fat: 0.03 }),                                                     // 38 30대 · 회색 재킷 + 체크 셔츠 + 청바지
  L('hf13', 'f009', 'both', { s: 0.95, props: ['badge:222831'] }),                                       // 39 20대 · 갈색 긴 웨이브, 카디건
  L('hm14', 'm003', 'both', { s: 1.0, fat: -0.06, hair: '3a2f2b', props: ['buds'] }),                    // 40 20대 · 넘긴 머리, 베이지 니트, 이어폰
  L('hf07', 'f017', 'both', { s: 0.94, props: ['tote:e6dcc6'] }),                                        // 41 20대 · 갈색 단발, 베이지 카디건, 에코백
  L('hm07', 'm010', 'both', { s: 0.96, fat: 0.12, belly: 0.07 }),                                        // 42 40대 · 아가일 니트 + 청바지
  L('hf11', 'f005', 'office', { s: 0.93, fat: 0.06, top: T(0, 0.25, 0.8), props: ['wire:3a3230'] }),     // 43 40대 · 낮게 묶은 머리, 회분홍 블레이저, 안경
  L('hm13', 'm018', 'office', { s: 0.98, top: T(0, 1, 1, [0.62, 0.74, 0.95]), props: ['badge:222831'] }),   // 44 30대 · 턱수염, 하늘색 셔츠 + 넥타이 + 청바지
  L('hf17', 'f020', 'office', { s: 0.96, top: T(0, 0.6, 1.6, null, [0.01, 0.012, 0.03]), bot: T(0, 0.6, 1.6, null, [0.01, 0.012, 0.03]) }),   // 45 30대 · 뒤로 넘긴 머리, 남색 바지 정장
  L('hm09', 'm008', 'office', { s: 0.98, fat: -0.04, top: T(0, 0, 0.55), bot: T(0, 0, 0.55) }),          // 46 20대 · 가르마 머리, 검은 정장
  L('hf15', 'f015', 'office', { s: 0.92, fat: 0.10, top: T(-150, 0.35, 0.9), props: ['badge:1f4fa0'] }), // 47 60대 · 반백 단발 + 안경, 청회색 블레이저
  L('hm03', 'm027', 'street', { s: 0.98, fat: -0.07, props: ['pack:23262e', 'buds'] }),                  // 48 20대 · 앞머리 내린 학생, 갈색 후디, 배낭
  L('hf14', 'f012', 'street', { s: 0.94, fat: -0.02, top: T(0, 0, 3.2, null, [0.05, 0.05, 0.055]) }),    // 49 20대 · 앞머리 + 묶은 머리, 회색 후디
  L('hm06', 'm009', 'street', { s: 0.94, fat: 0.08, belly: 0.08, props: ['cap:2d3b2f'] }),               // 50 70대 · 벗어진 흰머리, 등산 조끼, 모자
  L('hf08', 'f001', 'street', { s: 0.95 }),                                                              // 51 20대 · 하나로 묶은 머리, 분홍 셔츠 + 청바지
  L('hm12', 'm107', 'street', { s: 0.97, fat: 0.05, hat: 'e8e4da' }),                                    // 52 40대 · 안전모 + 안전 조끼 (공사 작업자)
  L('hf02', 'f013', 'street', { s: 0.95, fat: -0.03, props: ['buds'] }),                                 // 53 20대 · 운동복 (민소매 + 트레이닝 바지)
  L('hm11', 'm171', 'street', { s: 0.95, fat: 0.05 }),                                                   // 54 60대 · 경비원 제복
  L('hf10', 'f006', 'street', { s: 0.94, props: ['mask:f1f2f3'] }),                                      // 55 20대 · 올림머리, 초록 티 + 청바지, 마스크
  L('hm15', 'm026', 'street', { s: 0.99, fat: -0.05, props: ['buds'] }),                                 // 56 30대 · 달리기 복장
  L('hf06', 'f002', 'street', { s: 0.92, fat: 0.15, top: T(0, 1, 0.8, [0.75, 0.55, 0.62]), bot: T(0, 0.2, 0.5) }),   // 57 50대 · 묶은 머리, 자주 니트 + 치마
  L('hm05', 'm004', 'street', { s: 0.95, fat: 0.04, props: ['wire:6b5a3a'] }),                           // 58 60대 · 흰머리, 트위드 재킷, 안경
  L('hf09', 'f019', 'street', { s: 0.96 }),                                                              // 59 30대 · 짧은 커트, 조끼 + 청바지
  L('hm17', 'm017', 'street', { s: 0.98 }),                                                              // 60 30대 · 뒤로 묶은 긴 머리, 검은 티 + 청바지
  L('hf04', 'f011', 'both', { s: 0.96 }),                                                                // 61 30대 · 곱슬 올림머리, 니트 원피스 + 부츠
  L('hm19', 'm002', 'street', { s: 0.95, fat: 0.24, belly: 0.16 }),                                      // 62 40대 · 통통한 체형, 줄무늬 폴로 + 반바지
  L('hf03', 'f110', 'street', { s: 0.94 }),                                                              // 63 30대 · 조리복 (음식점 직원)
  L('hm16', 'm104', 'street', { s: 0.97, sink: 2.4, props: ['cap:26405f'] }),                                       // 64 30대 · 파란 작업복 + 모자 (설비 기사)
  L('hf16', 'f007', 'street', { s: 0.94, top: T(0, 0.1, 0.8), props: ['mask:26272b'] }),                 // 65 30대 · 묶은 머리, 검은 재킷 + 부츠, 검은 마스크
  L('hm18', 'm024', 'street', { s: 0.99, fat: -0.06, top: T(0, 0, 0.55), props: ['beanie:33363c'] }),    // 66 20대 · 밝게 염색한 머리, 검은 트랙 재킷, 비니
  L('hf01', 'f003', 'street', { s: 0.94, top: T(-55, 0.55, 0.85) }),                                     // 67 20대 · 검은 긴 단발, 민소매 + 검은 바지
  L('hm10', 'm112', 'street', { s: 0.94, fat: 0.10, belly: 0.06, top: T(215, 0.5, 0.75), bot: T(0, 0.3, 0.6) }),   // 68 60대 · 반백 수염, 남색 체크 셔츠
  L('hf19', 'f009', 'both', { s: 0.98, top: T(0, 0.3, 0.8) }),                                           // 69 30대 · 검은 단발(외국인), 회색 카디건
  // 위에서 받은 얼굴과 옷의 다른 조합(자산 추가 없음) → 두 층 직원 23명씩이 전부 다른 얼굴이 된다
  L('hm16', 'm025', 'office', { s: 0.96, fat: 0.05, top: T(0, 1, 1, [0.70, 0.82, 1.0]), bot: T(0, 1, 1.6, null, [0.004, 0.006, 0.014]), props: ['badge:222831'] }),   // 70 30대 · 짧은 머리, 하늘색 셔츠 + 남색 바지
  L('hf10', 'f001', 'office', { s: 0.94, top: T(0, 0.08, 1.35), bot: T(0, 0.3, 0.4), props: ['badge:1f4fa0'] }),        // 71 20대 · 올림머리, 흰 셔츠 + 검은 바지
  L('hm15', 'm020', 'office', { s: 0.98, top: T(0, 1, 1.3, null, [0, 0.005, 0.022]), bot: T(0, 1, 1.3, null, [0, 0.005, 0.022]) }),   // 72 30대 · 남색 정장
  L('hf09', 'f014', 'office', { s: 0.95, fat: 0.03, top: T(0, 0, 2.6, null, [0.03, 0.03, 0.032]), bot: T(0, 0, 2.6, null, [0.03, 0.03, 0.032]), props: ['wire:2c2c30'] }),   // 73 30대 · 짧은 커트 + 안경, 회색 정장
  L('hm19', 'm013', 'office', { s: 0.95, fat: 0.20, belly: 0.12, top: T(0, 0.5, 0.8), props: ['specs:2a1c14'] }),       // 74 40대 · 통통한 체형, 재킷 + 뿔테
  L('hf08', 'f009', 'both', { s: 0.94, top: T(0, 0.2, 1.5), props: ['badge:c23a7a'] }),                                  // 75 20대 · 묶은 머리, 회색 카디건
  L('hm03', 'm003', 'office', { s: 0.97, fat: -0.06, top: T(0, 0.15, 0.35), props: ['badge:1f4fa0'] }),                 // 76 20대 · 앞머리 내린 신입, 짙은 회색 니트
  L('hf16', 'f017', 'office', { s: 0.94, fat: 0.05, top: T(0, 0.6, 0.6, [0.8, 0.9, 1.1]), props: ['mask:f1f2f3'] }),    // 77 30대 · 묶은 머리, 남회색 카디건, 마스크
  // 사무실에서만 나오던 얼굴의 평상복(자산 추가 없음) → 거리에서도 50명까지 같은 얼굴이 없다
  L('hm08', 'm007', 'street', { s: 0.98, top: T(0, 0.9, 0.75), bot: T(0, 0.3, 0.45) }),                                 // 78 30대 · 진한 청재킷 + 검은 바지
  L('hf12', 'f008', 'street', { s: 0.95, fat: -0.03, top: T(0, 0, 1.35), props: ['tote:2b3a55'] }),                     // 79 20대 · 긴 생머리, 흰 티 + 청바지, 남색 에코백
  L('hm09', 'm022', 'street', { s: 0.98, fat: -0.04, sink: 2.2, top: T(0, 0.12, 0.6) }),                                           // 80 20대 · 가르마 머리, 회색 바람막이
  L('hf18', 'f004', 'street', { s: 0.95, top: T(0, 0.15, 0.55), bot: T(0, 0.3, 0.5) }),                                 // 81 20대 · 단발, 검은 가죽 재킷
  L('hm01', 'm014', 'street', { s: 0.97, fat: 0.02, top: T(0, 0.15, 1.05), props: ['pack:1f2730'] }),                   // 82 30대 · 흰 셔츠 + 진, 배낭
  L('hf17', 'f007', 'street', { s: 0.96, top: T(8, 0.7, 2.4), props: ['buds'] }),                                       // 83 30대 · 뒤로 묶은 머리, 베이지 재킷 + 부츠
  L('hm13', 'm027', 'street', { s: 0.98, fat: 0.06, top: T(180, 0.5, 1.1), props: ['cap:20242c'] }),                    // 84 30대 · 턱수염, 남회색 후디, 모자
  L('hf05', 'f009', 'street', { s: 0.91, fat: 0.16, top: T(-35, 1.4, 0.8), props: ['tote:5a3b2e'] }),                   // 85 50대 · 짧은 파마머리, 와인색 카디건, 가방
  L('hm04', 'm009', 'street', { s: 0.94, fat: 0.14, belly: 0.12, top: T(170, 0.5, 0.45) }),                             // 86 50대 · 반백, 남색 조끼
  L('hf11', 'f001', 'street', { s: 0.93, fat: 0.07, top: T(-140, 0.45, 0.95) }),                                        // 87 40대 · 낮게 묶은 머리, 하늘색 셔츠 + 청바지
  L('hf15', 'f017', 'street', { s: 0.90, fat: 0.12, top: T(-20, 0.9, 0.7) }),                                           // 88 60대 · 반백 단발 + 안경, 갈색 카디건
  L('m008', 'm010', 'street', { s: 0.97, top: T(0, 0.2, 0.75), props: ['mask:f1f2f3'] }),                               // 89 30대 · 아가일 니트 + 청바지, 마스크
];
export const PLAYER_AVATAR = 1, CAST = LOOKS.length;      // CAST: 등장 인물 수. AV 의 그 뒤 자리는 플레이어가 갈아입은 모습이다(dress)
export const castOf = i => AV[i] && AV[i].cast !== undefined ? AV[i].cast : i;   // 갈아입은 모습 → 원래 인물

// ── 내보내는 것 ────────────────────────────────────────────────────────
// AV[i] = { file, tex, role: 'office'|'street'|'both', female, base, head, body, variant, props, shape, i } — 길이만 쓰던 기존 코드와도 호환.
export const AV = LOOKS.map((r, i) => {
  const a = Array.isArray(r) ? { head: BASE[r[0]][1], body: BASE[r[0]][1], role: BASE[r[0]][2], ...(r[1] || {}), props: r[2], ...(r[3] || {}), base: r[0], file: BASE[r[0]][0] } : { ...r, props: r.props || [], base: r.head + '+' + r.body, file: r.body };
  const { s = 1, fat = 0, belly = 0, leg = 1, sh = 1 } = a;
  return { ...a, i, tex: a.body, female: /^h?f/.test(a.head), variant: a.top || a.bot ? { top: a.top, bot: a.bot } : null, shape: { s, fat, belly, leg, sh } };
});
export const avatars = [];                            // avatars[i] = 원본 모델(Group). 단위 cm, 정면 +z. people.js가 복제해서 쓴다.
// 역할마다 꺼내는 순서. 앞에서부터 차례로 돌린다. 목록 하나에 같은 얼굴이 두 번 나오지 않고(거리 50명, 사무실 33명), 성별·나이·옷이 고루 섞이며
// 한국의 신도시 거리답게 외국인 얼굴은 여덟 명에 한 명쯤이다. 얼굴이 겹치는 16~31(옷 색만 다른 변형)은 여기서 뺐다(C 키로는 나온다).
const ORDER = {
  street: [48, 41, 50, 59, 5, 57, 64, 49, 38, 10, 65, 54, 55, 66, 79, 62, 78, 51, 3, 58, 81, 52, 39, 80, 83, 42, 0, 67, 84, 61, 82, 85, 56, 15, 63, 86, 87, 60, 53, 14, 40, 88, 68, 89, 11, 7, 9, 69, 13, 27],
  office: [32, 33, 34, 39, 36, 37, 38, 41, 44, 45, 42, 35, 2, 47, 70, 71, 40, 43, 46, 61, 74, 73, 72, 12, 75, 76, 14, 77, 10, 8, 4, 6, 69],
};
const rot = {};
export function pickAvatar(role) {
  const c = ORDER[role] || AV.map(a => a.i); rot[role] = ((rot[role] ?? -1) + 1) % c.length; return c[rot[role]];
}
// 검사용: 같은 얼굴이 다시 나올 때까지 가장 짧은 간격(명)
export const faceGap = role => { const c = ORDER[role], n = c.length; let g = n; for (let i = 0; i < n; i++) for (let d = 1; d < n; d++) if (AV[c[i]].head === AV[c[(i + d) % n]].head) { g = Math.min(g, d); break; } return g; };
// 뒤에서 받은 인물은 무대의 대역과 바꿔 끼운다. 그 순간 그림 여러 장(1536² 등)이 한 프레임에 올라가 0.1~0.25초 멈췄다(내장 그래픽에서 잰 값).
// → 바꿔 끼우기 전에 그림을 한 프레임에 하나씩 미리 올린다. uploader 는 game.js 가 넣는다(renderer.initTexture). 없으면 예전처럼 처음 그릴 때 올라간다.
let uploader = null; export const setUploader = f => { uploader = f; };
const nextFrame = () => new Promise(r => { let d = false; const f = () => { if (!d) { d = true; r(); } }; requestAnimationFrame(f); setTimeout(f, 150); });
async function warmLook(a) { if (!uploader) return; for (const t of [...Object.values(heads[a.head].t), ...Object.values(bodies[a.body].t)]) { if (!t || !t.isTexture || !t.image || t.userData.warm) continue; t.userData.warm = 1; try { uploader(t); } catch (e) { /* 미리 올리지 못해도 처음 그릴 때 올라간다 */ } await nextFrame(); } }
let allDone; export const avatarsReady = new Promise(r => { allDone = r; });   // 뒤에서 받는 것까지 전부 끝나면 풀린다

// ── 재질 ───────────────────────────────────────────────────────────────
// 부위 하나(형상 + 그림)가 파일 하나다: 'PAK1' + 머리말 길이 + JSON {이름: [시작, 길이, 형식]} + 내용 (묶기: tools/pack_people.py)
const packs = {}, pack = n => packs[n] || (packs[n] = fetch(`${DIR}pk/${n}.bin`).then(r => { if (!r.ok) throw new Error('pack ' + n + ' ' + r.status); return r.arrayBuffer(); }).then(b => {
  const hl = new DataView(b).getUint32(4, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, hl))), o = 8 + hl; delete packs[n];   // 다 읽으면 원본 버퍼를 붙잡고 있지 않는다
  return { bin: b.slice(o + H.bin[0], o + H.bin[0] + H.bin[1]), url: k => H[k] ? URL.createObjectURL(new Blob([new Uint8Array(b, o + H[k][0], H[k][1])], { type: H[k][2] })) : '' };
}));
const TL = new THREE.TextureLoader(), wait = [];       // wait: 받는 중인 그림(지연 로딩에서 다 받은 뒤에 바꿔 끼운다)
const tex = (url, srgb) => { let ok; const p = new Promise(r => { ok = () => { URL.revokeObjectURL(url); r(); }; }), t = TL.load(url, ok, undefined, ok); wait.push(p);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAT.aniso; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };   // 머리카락 조각 일부는 UV가 0~1 밖에 있다 → 반복
const lin = c => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace), tanOf = t => new THREE.Vector3(...TAN.map(v => v ** (t || 0)));

// 머리: 마스크로 머리카락 색·피부 톤을 바꾸고, 빛과 그늘의 경계에 붉은 기를 살짝 더해 왁스 같은 느낌을 줄인다(값싼 산란 흉내).
const HAIR_GLSL = 'c = mix(c, uHair.rgb * pow(clamp(dot(c, vec3(0.3, 0.6, 0.1)) * uHair.w, 0.08, 4.0), 0.8), K * step(1e-4, uHair.w));';   // 밝기 결은 남기고 색만 바꾼다
const FILL = { value: 0 }, NOFILL = { value: 0 }; export const setFill = v => { FILL.value = v; };   // 옷장을 연 동안 갈아입은 사람에게만 더하는 빛(어두운 밤거리에서도 옷 색이 보이게)
const fillOf = a => a.cast === undefined ? NOFILL : FILL, FILL_GLSL = 'outgoingLight += diffuseColor.rgb * uFill;\n#include <opaque_fragment>';
function headMat(H, a) {
  const m = new THREE.MeshStandardMaterial({ map: H.t.c, normalMap: H.t.n, normalScale: new THREE.Vector2(MAT.normal, MAT.normal), roughnessMap: H.t.m, roughness: MAT.skinRough, metalness: 0, envMapIntensity: MAT.env });
  const u = { uFill: fillOf(a), uWarm: { value: MAT.skinWarm }, uSkin: { value: tanOf(a.tan) }, uHair: { value: hairU(a, H.hl) } };
  m.onBeforeCompile = sh => { Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uWarm, uFill; uniform vec3 uSkin; uniform vec4 uHair;')
      .replace('#include <map_fragment>', `#include <map_fragment>\n{ vec4 mk = texture2D(roughnessMap, vRoughnessMapUv); vec3 c = diffuseColor.rgb * mix(vec3(1.0), uSkin, mk.b); float K = mk.r; ${HAIR_GLSL} diffuseColor.rgb = c; }`)
      .replace('#include <opaque_fragment>', `{ float lum = dot(outgoingLight, vec3(0.3, 0.6, 0.1)); float edge = exp(-pow((lum - 0.22) * 5.0, 2.0));
        outgoingLight += diffuseColor.rgb * vec3(0.55, 0.12, 0.06) * edge * uWarm; }\n${FILL_GLSL}`); };
  m.customProgramCacheKey = () => 'avSkin2'; return m;
}
const hairU = (a, mean) => { if (!a.hair || !mean) return new THREE.Vector4(0, 0, 0, 0); const c = new THREE.Color(parseInt(a.hair, 16)); return new THREE.Vector4(c.r, c.g, c.b, 1 / mean); };
// 머리카락·속눈썹 조각: 알파로 잘라 내고 양면으로 그린다. 반투명 섞기를 쓰지 않으므로 깊이 기록이 살아 있어 뒤 배경이 비치는 정렬 문제가 없다.
function hairMat(H, a) {
  const m = new THREE.MeshStandardMaterial({ map: H.t.h, alphaMap: H.t.a, alphaTest: MAT.hairAlpha, side: THREE.DoubleSide, roughness: MAT.hairRough, metalness: 0, envMapIntensity: MAT.env }), u = { uFill: fillOf(a), uHair: { value: hairU(a, H.hs) } };
  // 조각의 법선은 머리 중심에서 바깥쪽으로 다시 잡아 두었다(roundNormals). 뒷면에서 법선을 뒤집지 않게 해서 앞뒤가 같은 밝기로 보이게 한다.
  m.onBeforeCompile = sh => { Object.assign(sh.uniforms, u); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uHair; uniform float uFill;').replace('#include <opaque_fragment>', FILL_GLSL).replace('#include <map_fragment>', `#include <map_fragment>\n{ vec3 c = diffuseColor.rgb; float K = 1.0; ${HAIR_GLSL} diffuseColor.rgb = c; }`)
    .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\n normal *= faceDirection;\n#endif').replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularF90 = 0.15;'); };   // 스치는 각도의 하늘 반사를 줄인다(검은 머리 가장자리가 회색 띠로 보인다)
  m.customProgramCacheKey = () => 'avHair2'; return m;
}
// 옷: 마스크의 구역(상의·하의)마다 색을 3×3 행렬(+더할 색)로 바꾸고, 피부 구역은 얼굴 피부색에 맞춘다. 텍스처를 새로 만들지 않는다.
const ID3 = { M: new THREE.Matrix3(), A: new THREE.Vector3() };
function bodyMat(B, H, a) {
  const top = a.top ? tintMat(a.top) : ID3, bot = a.bot ? tintMat(a.bot) : ID3, skin = tanOf(a.tan);
  if (a.head !== a.body) { const h = lin(H.sc), b = lin(B.sc), f = (x, y) => THREE.MathUtils.clamp(x / Math.max(y, 0.01), 0.2, 7); skin.multiply(new THREE.Vector3(f(h.r, b.r), f(h.g, b.g), f(h.b, b.b))); }   // 손·팔·다리를 새 얼굴의 피부색에 맞춘다(B.sc = 그 옷의 원래 얼굴 뺨 색)
  const m = new THREE.MeshStandardMaterial({ map: B.t.c, normalMap: B.t.n, normalScale: new THREE.Vector2(MAT.normal, MAT.normal), roughnessMap: B.t.m, roughness: MAT.skinRough, metalness: 0, envMapIntensity: MAT.env });
  const u = { uFill: fillOf(a), uTopM: { value: top.M }, uTopA: { value: top.A }, uBotM: { value: bot.M }, uBotA: { value: bot.A }, uSkin: { value: skin } };
  m.onBeforeCompile = sh => { Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform mat3 uTopM, uBotM; uniform vec3 uTopA, uBotA, uSkin; uniform float uFill;').replace('#include <opaque_fragment>', FILL_GLSL)
      .replace('#include <map_fragment>', `#include <map_fragment>
      { vec4 mk = texture2D(roughnessMap, vRoughnessMapUv); vec3 c = diffuseColor.rgb; float cloth = 1.0 - mk.b, mT = (1.0 - smoothstep(0.12, 0.38, mk.r)) * cloth, mB = smoothstep(0.62, 0.88, mk.r) * cloth;
        c = mix(c, c * uSkin, mk.b); c = mix(c, max(uTopM * c + uTopA, 0.0), mT); c = mix(c, max(uBotM * c + uBotA, 0.0), mB); diffuseColor.rgb = c; }`); };
  m.customProgramCacheKey = () => 'avCloth2'; return m;
}
// to: 정해진 색으로 물들인다. mean = 그 구역의 원래 평균 밝기. 밝기의 결(주름·무늬)만 남기고 평균이 그 색이 되게 한다. 아주 어두운 옷은 결을 덜 키운다(그림의 잡티가 드러난다)
function tintMat({ h = 0, s = 1, v = 1, mul, add, to, mean = 0.1 }) {
  if (to) { const c = new THREE.Color(to), k = Math.min(0.68 / Math.max(mean, 0.004), 9), b = Math.max(0, 1 - k * mean), W = [0.3 * k, 0.6 * k, 0.1 * k]; return { M: new THREE.Matrix3().set(c.r * W[0], c.r * W[1], c.r * W[2], c.g * W[0], c.g * W[1], c.g * W[2], c.b * W[0], c.b * W[1], c.b * W[2]), A: new THREE.Vector3(c.r * b, c.g * b, c.b * b) }; }
  const a = h * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a), k = (1 - c) / 3, q = sn / Math.sqrt(3), W = [0.3, 0.6, 0.1];
  const H = new THREE.Matrix3().set(c + k, k - q, k + q, k + q, c + k, k - q, k - q, k + q, c + k);                       // (1,1,1) 축 회전 = 색상 회전
  const S = new THREE.Matrix3().set(W[0] * (1 - s) + s, W[1] * (1 - s), W[2] * (1 - s), W[0] * (1 - s), W[1] * (1 - s) + s, W[2] * (1 - s), W[0] * (1 - s), W[1] * (1 - s), W[2] * (1 - s) + s);
  const m = mul || [1, 1, 1], D = new THREE.Matrix3().set(m[0] * v, 0, 0, 0, m[1] * v, 0, 0, 0, m[2] * v);
  return { M: D.multiply(S).multiply(H), A: new THREE.Vector3(...(add || [0, 0, 0])) };
}

// ── 형상 조각 ──────────────────────────────────────────────────────────
let META = null;
// .bin = 'AVP1' + 머리말 길이 + JSON + 위치 int16×3 · UV int16×2 · 법선 int8×3 · 뼈 번호 u8×4 · 가중치 u8×4 · 색인 u16 (굽기: w2/AVA/src/pack.py)
function readBin(b) {
  const hl = new DataView(b).getUint32(4, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 8, hl))); let o = 8 + hl;
  const take = (C, n) => { const a = new C(b, o, n); o += Math.ceil(a.byteLength / 4) * 4; return a; }, P = take(Int16Array, H.nv * 3), U = take(Int16Array, H.nv * 2), N = take(Int8Array, H.nv * 3), si = take(Uint8Array, H.nv * 4), sw = take(Uint8Array, H.nv * 4), idx = take(Uint16Array, H.ni);
  const pos = Float32Array.from(P, v => v * H.ps), uv = Float32Array.from(U, v => v * H.us), nor = new Int8Array(H.nv * 4); for (let i = 0; i < H.nv; i++) for (let e = 0; e < 3; e++) nor[i * 4 + e] = N[i * 3 + e];
  return { nv: H.nv, ni: H.ni, pos, uv, nor, si, sw, idx, g: H.g.map(([k, v0, nv, i0, ni]) => ({ k, v0, nv, i0, ni })) };
}
const grp = (p, k) => p.g.find(g => g.k === k);
// 머리카락·속눈썹 조각(납작한 판)의 법선을 머리 중심에서 바깥쪽을 향하게 바꾼다 → 두피에 그린 머리카락과 같은 밝기로 이어진다.
function roundNormals(p, l) {
  const g = grp(p, 'hair'); if (!g) return; const v = new THREE.Vector3();
  for (let i = g.v0; i < g.v0 + g.nv; i++) { v.set(p.pos[i * 3], p.pos[i * 3 + 1] + (l.ez - 9), p.pos[i * 3 + 2] - (l.ey + 1)).normalize(); p.nor[i * 4] = v.x * 127; p.nor[i * 4 + 1] = v.y * 127; p.nor[i * 4 + 2] = v.z * 127; }   // 메시 좌표: z가 위, -y가 앞
}
// 소품을 붙일 기준점(눈, 머리 꼭대기, 귀 폭, 등)을 메시에서 잰다. 좌표는 아바타 공간(x 오른쪽, y 위, z 앞, cm).
function headMarks(p, female) {
  const g = grp(p, 'head'), P = p.pos, U = p.uv, eye = [[0, 0, 0, 0], [0, 0, 0, 0]]; let top = 0, earX = 0, back = 0, skullX = 0, skullBack = 0;
  for (let i = g.v0; i < g.v0 + g.nv; i++) { const x = P[i * 3], y = P[i * 3 + 2], z = -P[i * 3 + 1], u = U[i * 2], v = U[i * 2 + 1]; if (u > 0.19 && u < 0.33 && v < 0.15 && Math.abs(Math.abs(x) - 3.2) < 1.6 && Math.abs(y - (female ? 161.6 : 168.6)) < 1.6 && z > (female ? 1.5 : 8)) { const e = eye[x > 0 ? 0 : 1]; e[0] += x; e[1] += y; e[2] += z; e[3]++; } }   // 눈알은 머리 텍스처 왼쪽 아래 조각을 쓴다
  const E = eye.map(e => e[3] ? e.slice(0, 3).map(v => v / e[3]) : null), ok = E[0] && E[1], ey = ok ? (E[0][1] + E[1][1]) / 2 : (female ? 161 : 169), ez = ok ? E[0][2] : 9, ex = ok ? Math.abs(E[0][0] - E[1][0]) / 2 : 3.2;
  for (let i = g.v0; i < g.v0 + g.nv; i++) { const x = P[i * 3], y = P[i * 3 + 2], z = -P[i * 3 + 1]; if (y > top) top = y; if (Math.abs(y - ey) < 2.5) { earX = Math.max(earX, Math.abs(x)); back = Math.min(back, z); } if (y > ey + 3) { skullX = Math.max(skullX, Math.abs(x)); skullBack = Math.min(skullBack, z); } }
  return { ex, ey, ez, top, earX, back, skullX, skullBack };
}
function bodyMarks(p, ey) {
  const P = p.pos; let backZ = 0, chestZ = 0, shY = 0;
  for (let i = 0; i < p.nv; i++) { const x = P[i * 3], y = P[i * 3 + 2], z = -P[i * 3 + 1]; if (Math.abs(x) < 14 && y > ey - 45 && y < ey - 25) { backZ = Math.min(backZ, z); chestZ = Math.max(chestZ, z); } if (Math.abs(Math.abs(x) - 12) < 3 && y < ey - 15) shY = Math.max(shY, y); }   // 후드·머리카락 높이는 빼고 어깨만
  // front(x, y): 그 자리에서 옷 표면이 얼마나 앞에 있는가 / side(y): 그 높이에서 몸통(팔 제외)의 반폭
  const front = (x, y, r = 3.5) => { let m = -99; for (let i = 0; i < p.nv; i++) if (Math.abs(P[i * 3] - x) < r && Math.abs(P[i * 3 + 2] - y) < r) m = Math.max(m, -P[i * 3 + 1]); return m > -50 ? m : chestZ; };
  const side = y => { let m = 0; for (let i = 0; i < p.nv; i++) if (Math.abs(P[i * 3 + 2] - y) < 4 && Math.abs(P[i * 3]) < 26) m = Math.max(m, Math.abs(P[i * 3])); return m; };
  // top3(x): 어깨를 앞뒤로 나눈 두 자리의 윗면 [앞쪽, 뒤쪽] (배낭 끈이 넘어가는 곳)
  const top3 = x => [2.5, -4.5].map(z0 => { let m = -99; for (let i = 0; i < p.nv; i++) if (Math.abs(P[i * 3] - x) < 2.6 && Math.abs(-P[i * 3 + 1] - z0) < 2.8 && P[i * 3 + 2] < ey - 14) m = Math.max(m, P[i * 3 + 2]); return new THREE.Vector3(x, (m > 0 ? m : shY - 1) + 0.7, z0); });
  // skin(x, y): 그 자리에서 앞을 향한 삼각형 위의 정확한 깊이(정점 사이도 본다). 정점이 드문 남자 옷의 가슴에서 끈이 묻히지 않게 한다
  const T = p.idx, skin = (x, y) => { let m = -99; for (let i = 0; i < p.ni; i += 3) { const a = T[i] * 3, b = T[i + 1] * 3, c = T[i + 2] * 3, ax = P[a] - x, bx = P[b] - x, cx = P[c] - x; if ((ax > 0 && bx > 0 && cx > 0) || (ax < 0 && bx < 0 && cx < 0)) continue; const ay = P[a + 2] - y, by = P[b + 2] - y, cy = P[c + 2] - y; if ((ay > 0 && by > 0 && cy > 0) || (ay < 0 && by < 0 && cy < 0)) continue;
    const u = bx * cy - cx * by, v = cx * ay - ax * cy, w = ax * by - bx * ay, d = u + v + w; if (Math.abs(d) < 1e-6 || u * d < 0 || v * d < 0 || w * d < 0) continue; m = Math.max(m, -(P[a + 1] * u + P[b + 1] * v + P[c + 1] * w) / d); } return m; };
  return { backZ, chestZ, shY, front, side, top3, skin };
}
// 몸 + 머리를 한 메시로 합친다(드로콜은 재질 수만큼). 같은 조합은 한 번만 만든다. 'neck' = 다른 머리를 붙였을 때만 그리는 목 안쪽 채움(옷깃 사이가 비지 않게)
const geos = {};
// 갈아입은 사람의 모자: 올려 묶은 머리나 부푼 머리가 모자를 뚫고 나오지 않게, 모자 테 위의 머리(살·머리카락)를 모자 안으로 눌러 넣는다. 모자는 보통 머리통에 맞춘 크기로 만든다(fitHat)
const HAT = { depth: 19.4, wide: 8.9, in: 0.93, tilt: { cap: 0.09, beanie: 0.12 }, rise: { cap: 1.5, beanie: 2.2 }, side: { cap: 0.75, beanie: 0.8 }, low: { cap: 0, beanie: 0.6 } };
const hatOf = a => { if (a.cast === undefined) return ''; const p = (a.props || []).find(q => /^(cap|beanie)/.test(q)); return p ? p.split(':')[0] : ''; };
const fitHat = L => ({ ...L, skullBack: Math.max(L.skullBack, L.ez - HAT.depth), skullX: Math.min(L.skullX, HAT.wide) });
function tuck(pos, v0, Hp, hat) {
  const { cy: c0, rx, rz, zc } = dome(fitHat(Hp.l), HAT.rise[hat], HAT.side[hat]), cy = c0 - HAT.low[hat], ry = Hp.l.top - c0 + HAT.rise[hat], C = Math.cos(HAT.tilt[hat]), S = Math.sin(HAT.tilt[hat]);
  for (const q of Hp.p.g) if (q.k === 'head' || q.k === 'hair') for (let i = v0 + q.v0; i < v0 + q.v0 + q.nv; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 2] - cy, z = -pos[i * 3 + 1] - zc, y1 = y * C - z * S, z1 = y * S + z * C, w = THREE.MathUtils.smoothstep(y1, -2.4, -0.4); if (w <= 0) continue;
    const e = Math.sqrt((x / rx) ** 2 + (Math.max(y1, 0) / ry) ** 2 + (z1 / rz) ** 2); if (e <= HAT.in) continue; const k = 1 + (HAT.in / e - 1) * w, y2 = y1 > 0 ? y1 * k : y1, z2 = z1 * k; pos[i * 3] = x * k; pos[i * 3 + 2] = y2 * C + z2 * S + cy; pos[i * 3 + 1] = -(-y2 * S + z2 * C + zc);
  }
}
// 다른 머리를 붙인 사람의 목·가슴·어깨 살: 머리마다 목 아래 살이 원래 옷깃 모양대로만 있어서, 목이 파인 다른 옷을 입으면 빈틈이 보인다.
// → 그 옷과 원래 짝이던 머리의 살 조각(bustdata.js)을 붙이고, 얼굴에 딸린 조각은 그 밑으로 더 밀어 넣는다. 색은 옷에 가슴 살이 있으면 그 살에서(on = 'body'), 없으면 그 얼굴의 볼에서(on = 'head', 모든 머리가 같은 얼굴 UV 틀을 쓴다) 가져온다
const FILL_AT = { in: 0.12, sink: 3.4, uv: [0.418, 0.645], k: 0.0004 };
const bustOf = a => a.head !== a.body ? BUST[a.body] : undefined, busts = {};
function bustPart(k) {
  if (busts[k]) return busts[k]; const [P, nor, si, sw, idx, at] = BUST[k], c = at || FILL_AT.uv, nv = P.length / 3, pos = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  for (let i = 0; i < nv; i++) { for (let e = 0; e < 3; e++) pos[i * 3 + e] = P[i * 3 + e] / 100 - nor[i * 3 + e] / 127 * FILL_AT.in; uv[i * 2] = c[0] + pos[i * 3] * FILL_AT.k; uv[i * 2 + 1] = c[1] + (pos[i * 3 + 2] - 140) * FILL_AT.k; }
  const n4 = new Int8Array(nv * 4); for (let i = 0; i < nv; i++) for (let e = 0; e < 3; e++) n4[i * 4 + e] = nor[i * 3 + e]; return busts[k] = { on: at ? 'body' : 'head', nv, ni: idx.length, pos, nor: n4, uv, si, sw, idx };
}
function geometry(a, Bp, Hp) {
  const F = bustOf(a) ? bustPart(a.body) : null, sink = F ? Math.max(FILL_AT.sink, a.sink || 0) : a.sink ?? NECK.sink, hat = hatOf(a), key = a.body + '+' + a.head + sink + (hat ? '+' + hat : '') + (F ? '+b' : ''); if (geos[key]) return geos[key]; const swap = a.head !== a.body, ps = [Bp.p, Hp.p], nv = ps[0].nv + ps[1].nv + (F ? F.nv : 0), g = new THREE.BufferGeometry(), kinds = [];
  const pos = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), nor = new Int8Array(nv * 4), si = new Uint8Array(nv * 4), sw = new Uint8Array(nv * 4), idx = new Uint16Array(ps[0].ni + ps[1].ni + (F ? F.ni : 0)); let v0 = 0, i0 = 0;
  for (const p of ps) { let more = 0; if (F && p === (F.on === 'body' ? Bp.p : Hp.p)) { pos.set(F.pos, v0 * 3); uv.set(F.uv, v0 * 2); nor.set(F.nor, v0 * 4); si.set(F.si, v0 * 4); sw.set(F.sw, v0 * 4); for (let i = 0; i < F.ni; i++) idx[i0 + i] = F.idx[i] + v0; v0 += F.nv; i0 += more = F.ni; }      // 살 조각은 색을 가져오는 묶음(몸 또는 머리) 바로 앞에 두어 함께 그린다(드로콜이 늘지 않는다)
    pos.set(p.pos, v0 * 3); uv.set(p.uv, v0 * 2); nor.set(p.nor, v0 * 4); si.set(p.si, v0 * 4); sw.set(p.sw, v0 * 4); for (let i = 0; i < p.ni; i++) idx[i0 + i] = p.idx[i] + v0; for (const q of p.g) if (q.k !== 'neck') { const m = more && q.k === F.on ? more : 0; g.addGroup(i0 + q.i0 - m, q.ni + m + (swap && q.k === 'body' && grp(p, 'neck') ? grp(p, 'neck').ni : 0), kinds.length); kinds.push(q.k); } v0 += p.nv; i0 += p.ni; }
  if (swap) { const h = grp(Hp.p, 'head'), o = ps[0].nv + (F ? F.nv : 0); for (let i = o + h.v0; i < o + h.v0 + h.nv; i++) { const d = THREE.MathUtils.clamp((Hp.l.ey - pos[i * 3 + 2] - NECK.from) / (NECK.to - NECK.from), 0, 1) * sink; if (d > 0 && (F || uv[i * 2 + 1] > 0.2)) for (let e = 0; e < 3; e++) pos[i * 3 + e] -= nor[i * 4 + e] / 127 * d; } }
  if (hat) tuck(pos, ps[0].nv + (F ? F.nv : 0), Hp, hat);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.userData.kinds = kinds; return geos[key] = g;
}

// ── 뼈대와 체형 ────────────────────────────────────────────────────────
// 키: 뼈의 자리(부모 기준 위치)에 s 를 곱하고, 바인드 역행렬 앞에 s 배율을 곱한다 → 모델 배율(0.01)은 그대로라서 발 고정·격투·랙돌이 뼈의 월드 위치를 그대로 믿어도 된다.
// 굵기: 바인드 역행렬 앞에 뼈마다 가로 방향 배율을 곱한다. 역행렬은 자식 뼈로 번지지 않으므로 뼈의 자리는 바뀌지 않고 살만 부푼다.
// 뼈 축: x = 뼈 길이 방향. 몸통은 y = 앞, z = 옆.
function girth(name, S) {                             // [길이, 앞뒤, 옆]
  const f = S.fat, b = S.belly, n = name.replace(/^Bip01_([LR]_)?/, '');
  if (n === 'Pelvis') return [1, 1 + f * 0.95 + b * 0.35, 1 + f * 0.85]; if (n === 'Spine') return [1, 1 + f * 1.05 + b * 1.3, 1 + f * 0.95 + b * 0.5]; if (n === 'Spine1') return [1, 1 + f * 1.0 + b * 1.0, 1 + f * 0.85 + b * 0.35];
  if (n === 'Spine2') return [1, 1 + f * 0.7 + b * 0.25, 1 + f * 0.55]; if (n === 'Neck') return [1, 1 + f * 0.5, 1 + f * 0.5]; if (n === 'Clavicle') return [1, 1 + f * 0.4, 1 + f * 0.4];
  if (n === 'UpperArm') return [1, 1 + f, 1 + f]; if (n === 'Forearm') return [1, 1 + f * 0.7, 1 + f * 0.7]; if (n === 'Hand' || n.startsWith('Finger')) return [1, 1 + f * 0.25, 1 + f * 0.25];
  if (n === 'Thigh') return [S.leg, 1 + f * 0.85, 1 + f * 0.85]; if (n === 'Calf') return [S.leg, 1 + f * 0.7, 1 + f * 0.7]; return [1, 1, 1];
}
const ANKLE = 9;                                       // 발목 높이(cm): 다리 길이를 바꿀 때 골반 높이를 다시 잡는 기준
function rig(a) {
  const R = META.rig[a.female ? 'f' : 'm'], S = a.shape, by = {}, g = new THREE.Group(), inv = {}, m = new THREE.Matrix4();
  for (const [name, parent, p, q, iv] of R.nodes) {
    const b = new THREE.Bone(), pl = parent ? girth(parent, S)[0] : 1; b.name = name; b.quaternion.fromArray(q); b.position.set(p[0] * pl, p[1], p[2]);
    if (!parent) b.position.y = ANKLE + (p[1] - ANKLE) * S.leg; if (name.endsWith('Clavicle')) b.position.z *= (1 + S.fat * 0.25) * S.sh; if (name.endsWith('UpperArm')) b.position.x *= (1 + S.fat * 0.25) * S.sh; if (name.endsWith('Thigh')) b.position.z *= 1 + S.fat * 0.3;
    b.position.multiplyScalar(S.s); (parent ? by[parent] : g).add(b); by[name] = b;
    if (iv) { const [l, y, z] = girth(name, S); inv[name] = new THREE.Matrix4().fromArray(iv).premultiply(m.makeScale(l * S.s, y * S.s, z * S.s)); }
  }
  return { g, by, inv, order: R.order, quat: R.quat, bind: new THREE.Matrix4().fromArray(R.bind) };
}

// ── 소품 ───────────────────────────────────────────────────────────────
// 간단한 지오메트리를 뼈에 붙인다. 아바타 공간(cm)에서 만들고 뼈 기준 좌표로 바꿔 둔다 → 걷거나 고개를 돌리면 따라 움직인다.
const PM = {};                                         // 소품 재질 저장소(공유)
const pmat = (key, o) => PM[key] || (PM[key] = new THREE.MeshStandardMaterial({ metalness: 0, envMapIntensity: MAT.env, ...o }));
const box = (w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); return g; };
const V = (x, y, z) => new THREE.Vector3(x, y, z);
// 끈: 점들을 잇는 납작한 띠. w 너비, t 두께, side = 띠의 너비 방향
function ribbon(pts, w, t, side = V(1, 0, 0)) {
  const gs = []; for (let i = 0; i + 1 < pts.length; i++) { const d = pts[i + 1].clone().sub(pts[i]), len = d.length(), y = d.clone().normalize(), z = side.clone().cross(y).normalize(), x = y.clone().cross(z); const g = new THREE.BoxGeometry(w, len + t, t); g.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(pts[i].clone().addScaledVector(d, 0.5))); gs.push(g); } return gs;
}
// 안경테: 둥근 사각 고리 2 + 코걸이 + 다리 2. r = 테 굵기, k = 렌즈 크기, sq = 네모난 정도
function frames(L, r, k, sq) {
  const gs = [], y = L.ey - 0.05, z = L.ez + 1.75, w = L.ex * 0.76 * k, h = w * 0.80, tx = Math.min(L.earX, L.ex * 2.2) - 0.1, N = 22;
  for (const s of [1, -1]) {
    const c = new THREE.CatmullRomCurve3(Array.from({ length: N }, (_, i) => { const a = i / N * Math.PI * 2, C = Math.cos(a), S = Math.sin(a), e = 2 / sq; return V(Math.sign(C) * Math.abs(C) ** e * w, Math.sign(S) * Math.abs(S) ** e * h, 0); }), true), g = new THREE.TubeGeometry(c, 28, r, 5, true); g.rotateY(s * 0.13); g.translate(s * (L.ex + 0.12), y, z); gs.push(g);
    const len = z - (L.ez - 8.6); gs.push(box(r * 1.5, r * 2.6, len, s * tx, y + h * 0.45, z - len / 2 - 0.75)); gs.push(box(Math.max(tx - L.ex - w + 0.5, 0.4), r * 2.6, r * 1.8, s * (L.ex + w + tx) / 2, y + h * 0.45, z - 0.55, 0, s * 0.35)); }
  gs.push(box((L.ex - w) * 2 + 0.5, r * 2, r * 1.8, 0, y + h * 0.25, z + 0.1)); return mergeGeometries(gs.map(g => g.index ? g.toNonIndexed() : g));
}
const dome = (L, up, side, tilt) => { const cy = L.ey + 4.4, ry = L.top - cy + up, rx = L.skullX + side, zf = L.ez + 2.2, zc = (zf + L.skullBack) / 2 - 0.4, rz = (zf - L.skullBack) / 2 + 0.9 + (side - 0.7); const g = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(rx, ry, rz); return { g, cy, rx, rz, zc }; };
// 사원증 그림: 위쪽 = 카드(이름은 ○○○), 맨 아래 띠 = 끈 색
const cards = {}; function cardTex(col) {
  if (cards[col]) return cards[col]; const c = document.createElement('canvas'); c.width = 128; c.height = 224; const x = c.getContext('2d'), h = '#' + col.toString(16).padStart(6, '0'); x.fillStyle = '#f7f8fa'; x.fillRect(0, 0, 128, 200); x.fillStyle = h; x.fillRect(0, 0, 128, 34); x.fillRect(0, 200, 128, 24);
  x.fillStyle = '#c9d2dc'; x.fillRect(36, 48, 56, 68); x.fillStyle = '#8b98a6'; x.beginPath(); x.arc(64, 76, 14, 0, 7); x.fill(); x.fillRect(44, 94, 40, 22); x.fillStyle = '#222'; x.font = 'bold 24px sans-serif'; x.textAlign = 'center'; x.fillText('○○○', 64, 148); x.fillStyle = '#9aa3ad'; x.fillRect(28, 164, 72, 6); x.fillRect(38, 177, 52, 5);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAT.aniso; return cards[col] = t;
}
let capT = null; function capTex() {                  // 모자 바느질선(여섯 폭)과 숨구멍: 흰 바탕에 옅은 선 → 색은 재질 색으로
  if (capT) return capT; const c = document.createElement('canvas'); c.width = 384; c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 384, 64); for (let k = 0; k <= 6; k++) { const u = (k * 64 + 32) % 384; x.fillStyle = 'rgba(0,0,0,.42)'; x.fillRect(u - 1, 0, 2, 64); x.fillStyle = 'rgba(0,0,0,.14)'; x.fillRect(u - 4, 0, 1, 64); x.fillRect(u + 3, 0, 1, 64); x.fillStyle = 'rgba(0,0,0,.6)'; x.beginPath(); x.arc(u + 32, 26, 2, 0, 7); x.fill(); } x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(0, 0, 384, 3);
  capT = new THREE.CanvasTexture(c); capT.colorSpace = THREE.SRGBColorSpace; return capT;
}
const flatUV = (g, u, v) => { const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, u, v); return g; };
const HEAD = 'Bip01_Head', CHEST = 'Bip01_Spine2';
// 소품마다 [뼈, 지오메트리, 재질] 목록을 낸다. L = 기준점, P = { h: 머리 조각, b: 몸 조각 }
const PROP = {
  shades(L) {                                          // 선글라스: 렌즈 2 + 코걸이 + 다리 2
    const gs = [], y = L.ey + 0.05, z = L.ez + 1.95, w = L.ex * 0.86, tx = Math.min(L.earX, L.ex * 2.25) + 0.2;
    for (const s of [1, -1]) { const g = new THREE.SphereGeometry(1, 16, 10); g.scale(w, w * 0.74, 0.3); g.rotateY(s * 0.16); g.translate(s * (L.ex + 0.1), y, z - 0.25); gs.push(g);
      const len = z - (L.ez - 9); gs.push(box(0.26, 0.42, len, s * tx, y + 0.45, z - len / 2 - 0.7)); gs.push(box(tx - L.ex - w + 1.3, 0.42, 0.28, s * (L.ex + w + tx) / 2 - s * 0.3, y + 0.45, z - 0.65, 0, s * 0.42)); }
    gs.push(box(1.7, 0.38, 0.28, 0, y + 0.4, z - 0.12)); return [[HEAD, mergeGeometries(gs), pmat('shades', { color: 0x08080a, roughness: 0.08, envMapIntensity: MAT.env * 2 })]];
  },
  specs: (L, color = 0x17171a) => [[HEAD, frames(L, 0.2, 1.0, 3.2), pmat('specs' + color, { color, roughness: 0.35 })]],              // 뿔테
  wire: (L, color = 0x6b5a3a) => [[HEAD, frames(L, 0.08, 0.95, 2.4), pmat('wire' + color, { color, roughness: 0.3, metalness: 0.6 })]],   // 가는 금속테
  cap(L, color = 0x1d2733) {                           // 야구 모자: 앞판이 서 있는 여섯 폭 모자 + 양옆이 휜 챙
    const { cy, rx, rz, zc } = dome(L, 1.5, 0.75), H = L.top - cy + 1.5, g = new THREE.SphereGeometry(1, 24, 9, 0, Math.PI * 2, 0, Math.PI / 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), f = Math.max(0, z), k = 1 + 0.07 * Math.sin(Math.min(1, y * 1.15) * Math.PI) * (0.4 + f); p.setXYZ(i, x * rx * k, Math.pow(y, 0.86) * H + f * y * 0.7, z * rz * k); } g.computeVertexNormals();
    const band = new THREE.CylinderGeometry(1, 1, 2.0, 24, 1, true); band.scale(rx, 1, rz); band.translate(0, -1.0, 0); flatUV(band, 0.02, 0.05);
    const brim = new THREE.BoxGeometry(2, 0.4, 1, 12, 1, 5), q = brim.attributes.position; for (let i = 0; i < q.count; i++) { const u = q.getX(i), t = q.getZ(i) + 0.5, w = rx * 0.93, e = Math.sqrt(Math.max(0, 1 - u * u)); q.setXYZ(i, u * w * (1 - 0.1 * t * u * u), q.getY(i) - 1.7 - 1.5 * u * u * (0.35 + 0.65 * t) - 1.3 * t, e * (rz * 0.98 + 6.6 * t * (0.35 + 0.65 * e)) - (1 - e) * 0.6); } brim.computeVertexNormals(); flatUV(brim, 0.02, 0.05);
    const m = mergeGeometries([g, band, brim]); m.rotateX(-0.09); m.translate(0, cy, zc); return [[HEAD, m, pmat('cap' + color, { color, map: capTex(), roughness: 0.88, side: THREE.DoubleSide })]];
  },
  beanie(L, color = 0x33363c) {                        // 비니: 조금 높은 반구 + 접은 단
    const { g: d, cy, rx, rz, zc } = dome(L, 2.2, 0.8), p = d.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.012 * Math.sin(a * 26); p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k); } d.computeVertexNormals();
    d.scale(1.02, 1, 1.05); const fold = new THREE.TorusGeometry(1, 0.06, 8, 28); fold.rotateX(Math.PI / 2); fold.scale(rx * 1.02, 34, rz * 1.04); fold.translate(0, -0.6, 0); const g = mergeGeometries([d, fold]); g.rotateX(-0.12); g.translate(0, cy - 0.6, zc); return [[HEAD, g, pmat('beanie' + color, { color, roughness: 0.95 })]];
  },
  phones(L, color = 0x18181b) {                        // 헤드폰: 머리 위 띠 + 귀 덮개 2
    const y = L.ey - 1.2, z = L.ez - 9.6, R = L.earX + 1.2, gs = [], arc = new THREE.TorusGeometry(1, 0.07, 6, 24, Math.PI); arc.scale(R, L.top - y + 0.9, R * 1.3); arc.translate(0, y, z); gs.push(arc);
    for (const s of [1, -1]) { const c = new THREE.CylinderGeometry(3.3, 2.7, 2.4, 20); c.rotateZ(-s * Math.PI / 2); c.translate(s * (R + 0.2), y, z); gs.push(c); } return [[HEAD, mergeGeometries(gs), pmat('phones' + color, { color, roughness: 0.4 })]];
  },
  buds(L, color = 0xf3f4f6, P) {                       // 무선 이어폰: 귓구멍 자리(머리 텍스처의 같은 UV)에 알과 기둥
    const gs = []; for (const u of [0.258, 0.742]) { const c = atUV(P.h, u, 0.652, 1)[0], s = Math.sign(c.x), b = new THREE.SphereGeometry(0.62, 8, 6); b.translate(c.x + s * 0.35, c.y, c.z + 0.2); gs.push(b, box(0.42, 1.9, 0.42, c.x + s * 0.55, c.y - 1.1, c.z + 0.55, 0.25)); }
    return [[HEAD, mergeGeometries(gs), pmat('buds' + color, { color, roughness: 0.3 })]];
  },
  mask(L, color = 0xf1f2f3, P) {                       // 마스크: 얼굴 표면을 UV 격자로 떠서 바깥으로 띄우고 매끄럽게 한다 + 귀 끈
    const nu = 14, nv = 11, pt = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const a = i / nu * 2 - 1, b = j / nv, top = 0.685 - 0.020 * a * a - 0.012 * Math.abs(a), bot = 0.520 + 0.055 * a * a; const u = 0.5 + a * 0.142, v = top + (bot - top) * b, [q, n] = atUV(P.h, u, v, 5); pt.push({ q, n, a, b }); }
    const at = (i, j) => pt[j * (nu + 1) + i]; for (let k = 0; k < 4; k++) { const cp = pt.map(p => p.q.clone()); for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const s = V(0, 0, 0); let c = 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + di, y = j + dj; if (x < 0 || y < 0 || x > nu || y > nv) continue; s.add(cp[y * (nu + 1) + x]); c++; } at(i, j).q.lerp(s.multiplyScalar(1 / c), i % nu && j % nv ? 0.6 : 0.15); } }
    const pos = [], uv = [], ix = []; for (const p of pt) { const k = Math.exp(-(p.a * p.a) / 0.22) * Math.sin(Math.PI * Math.min(1, 0.12 + p.b * 0.9)); p.q.addScaledVector(V(p.n.x, p.n.y * 0.3, p.n.z).normalize(), 0.55).add(V(0, 0, 1.15 * k)); pos.push(p.q.x, p.q.y, p.q.z); uv.push(p.a, p.b); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const o = j * (nu + 1) + i; ix.push(o, o + nu + 1, o + 1, o + 1, o + nu + 1, o + nu + 2); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); const gs = [g];
    for (const i of [0, nu]) { const s = Math.sign(at(i, 0).q.x), e = V(s * (L.earX - 0.5), L.ey - 2.2, L.ez - 10.2); for (const [j, dy] of [[1, 1.4], [nv - 1, -1.6]]) gs.push(...ribbon([at(i, j).q.clone(), e.clone().add(V(0, dy, 1.2)), e.clone().add(V(0, dy * 0.2, 0))], 0.28, 0.12, V(0, 1, 0))); }
    return [[HEAD, mergeGeometries(gs), pmat('mask' + color, { color, roughness: 0.92, side: THREE.DoubleSide })]];
  },
  badge(L, color = 0x1f4fa0) {                         // 사원증 목걸이: 목 옆에서 가슴 가운데로 모이는 끈 + 카드
    const gs = [], cy = L.ey - 47, f = (x, y) => V(x, y, L.front(x, y, 2.6) + 0.55), m = f(0, cy); for (const s of [1, -1]) { const pts = [V(s * 7.0, L.shY + 3.2, L.front(s * 7, L.shY + 1, 3) * 0.2 - 2), f(s * 7.4, L.shY - 2), f(s * 6.0, L.shY - 9), f(s * 3.6, L.shY - 18), V(s * 0.5, cy, m.z)]; gs.push(...ribbon(pts, 1.15, 0.12).map(g => flatUV(g, 0.5, 0.05))); }
    const card = new THREE.BoxGeometry(5.8, 9, 0.22), u = card.attributes.uv; for (let i = 0; i < u.count; i++) u.setY(i, 0.107 + u.getY(i) * 0.893); card.rotateX(-0.06); card.translate(0, cy - 5.6, Math.max(m.z, L.front(0, cy - 7, 4) + 0.3) + 0.35); gs.push(card);
    return [[CHEST, mergeGeometries(gs), pmat('badge' + color, { map: cardTex(color), roughness: 0.55 })]];
  },
  tote(L, color = 0xe6dcc6) {                          // 에코백: 왼쪽 어깨에 걸친 긴 끈 + 납작한 천 가방
    const y1 = L.ey - 56, x = L.side(y1 - 14) + 3.4, w = 33, h = 35, d = 4.5, gs = [], bag = new THREE.BoxGeometry(d, h, w, 2, 4, 5), p = bag.attributes.position; for (let i = 0; i < p.count; i++) { const ny = p.getY(i) / (h / 2), nz = p.getZ(i) / (w / 2), k = (1 - 0.75 * Math.max(0, ny) ** 2) * (1 - 0.35 * nz * nz); p.setX(i, p.getX(i) * k + (p.getX(i) > 0 ? 1.2 * (1 - nz * nz) * (1 - ny * ny) : 0)); } bag.computeVertexNormals(); bag.translate(x, y1 - h / 2, 0); gs.push(bag);
    const sh = V(13.5, L.shY + 0.9, -1); for (const o of [-0.7, 0.9]) gs.push(...ribbon([V(x + o, y1 - 3, 8), V(x - 1.5 + o * 0.5, y1 + 14, 6), sh.clone().add(V(o, -2.6, 6.2)), sh.clone().add(V(o, 0, 0)), sh.clone().add(V(o, -3.2, -7)), V(x - 1.5 + o * 0.5, y1 + 14, -7), V(x + o, y1 - 3, -8)], 2.2, 0.22, V(1, 0, 0))); return [[CHEST, mergeGeometries(gs), pmat('tote' + color, { color, roughness: 0.95 })]];
  },
  pack(L, color = 0x2b3340) {                          // 백팩: 등에 붙는 둥근 상자 + 어깨끈
    const top = L.ey - 20, h = 38, w = 27, d = 12, z = L.backZ - d / 2 + 1.2, gs = [], body = new THREE.BoxGeometry(w, h, d, 3, 3, 2), p = body.attributes.position;          // 모서리를 눌러 둥글게
    for (let i = 0; i < p.count; i++) { const nx = p.getX(i) / (w / 2), ny = p.getY(i) / (h / 2), nz = p.getZ(i) / (d / 2), k = 1 - 0.10 * (nx * nx * ny * ny + nx * nx * nz * nz * 0.5 + ny * ny * nz * nz * 0.6); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * (nz < 0 ? k : 1)); }
    body.computeVertexNormals(); body.translate(0, top - h / 2, z); gs.push(body, box(w * 0.72, h * 0.36, 3, 0, top - h * 0.68, z - d / 2 - 0.8));
    for (const s of [1, -1]) { const f = (x, y) => V(s * x, y, Math.max(L.front(s * x, y, 2.4), L.skin(s * x, y), L.skin(s * (x - 2.1), y), L.skin(s * (x + 2.1), y)) + 0.8), top3 = L.top3(s * 10.5);      // 끈: 등판 위 → 어깨 → 가슴 앞 → 옆구리 뒤
      gs.push(...ribbon([V(s * 8.5, top - 4, L.backZ + 0.4), V(s * 9.8, top3[1].y - 1.2, top3[1].z - 1), top3[1], top3[0], ...[3, 5.5, 8, 10.5, 13, 15.5, 18, 20.5, 23].map(d => f(10.6 + d * d * 0.0045, L.shY - d)), V(s * 15.5, top - 27, L.backZ + 6)], 4.6, 0.55).map(g => g)); }
    return [[CHEST, mergeGeometries(gs), pmat('pack' + color, { color, roughness: 0.8 })]];
  },
};
// 머리 조각에서 UV (u, v) 자리의 표면 위치·법선(아바타 공간). 가까운 정점 n개의 평균 — 모든 머리가 같은 얼굴 UV 틀을 쓰기에 가능하다.
function atUV(p, u, v, n = 4) {
  const g = grp(p, 'head'), near = []; for (let i = g.v0; i < g.v0 + g.nv; i++) { const d = (p.uv[i * 2] - u) ** 2 + (p.uv[i * 2 + 1] - v) ** 2; if (near.length < n || d < near[near.length - 1][0]) { near.push([d, i]); near.sort((a, b) => a[0] - b[0]); if (near.length > n) near.pop(); } }
  const q = V(0, 0, 0), m = V(0, 0, 0); let s = 0; for (const [d, i] of near) { const w = 1 / (d + 1e-5); q.add(V(p.pos[i * 3], p.pos[i * 3 + 2], -p.pos[i * 3 + 1]).multiplyScalar(w)); m.add(V(p.nor[i * 4], p.nor[i * 4 + 2], -p.nor[i * 4 + 1]).multiplyScalar(w)); s += w; } return [q.multiplyScalar(1 / s), m.normalize()];
}

// ── 불러오기 ───────────────────────────────────────────────────────────
const partP = {}, heads = {}, bodies = {};
const loadHead = k => partP['h' + k] || (partP['h' + k] = (async () => {
  const f = await pack(OLD.has(k) ? 'h_' + k : k), p = readBin(f.bin), t = { c: tex(f.url('c'), true), n: tex(f.url('n')), m: tex(f.url('m')) }; if (grp(p, 'hair')) { t.h = tex(f.url('h'), true); t.a = tex(f.url('a')); } if (grp(p, 'glasses')) { t.g = tex(f.url('g'), true); t.ga = tex(f.url('ga')); }
  const l = headMarks(p, /^h?f/.test(k)); roundNormals(p, l); return heads[k] = { p, t, l, ...META.heads[k] };
})());
const loadBody = k => partP['b' + k] || (partP['b' + k] = (async () => { const f = await pack('b_' + k), p = readBin(f.bin); return bodies[k] = { p, t: { c: tex(f.url('c'), true), n: tex(f.url('n')), m: tex(f.url('m')) }, ...META.bodies[k] }; })());
let helmet = null; const loadHat = () => partP.hat || (partP.hat = pack('helmet').then(f => { helmet = readBin(f.bin); }));
const loadLook = a => Promise.all([loadHead(a.head), loadBody(a.body), a.hat && loadHat()]);
function matsOf(a) {
  if (a._m) return a._m; const H = heads[a.head], B = bodies[a.body];
  return a._m = [...B.p.g, ...H.p.g].filter(g => g.k !== 'neck').map(({ k }) => k === 'body' ? bodyMat(B, H, a) : k === 'head' ? headMat(H, a) : k === 'hair' ? hairMat(H, a) : H.gm || (H.gm = new THREE.MeshStandardMaterial({ map: H.t.g, alphaMap: H.t.ga, transparent: true, depthWrite: false, roughness: 0.12, metalness: 0, envMapIntensity: MAT.env * 1.4 })));
}
function propsOf(a, r) {                              // 소품을 뼈 기준 좌표로 바꿔 둔다(인물마다 한 번). 체형 배율도 여기서 같이 먹는다.
  if (a._p) return a._p; const H = heads[a.head], B = bodies[a.body], hat = hatOf(a), L0 = { ...H.l, ...bodyMarks(B.p, H.l.ey) }, out = [];
  for (const spec of a.props) { const [name, col] = spec.split(':'), L = !hat ? L0 : name === hat ? { ...L0, ...fitHat(H.l) } : name === 'phones' ? { ...L0, top: L0.top + 2.2 } : L0; for (const [bone, geo, mat] of PROP[name](L, col ? parseInt(col, 16) : undefined, { h: H.p, b: B.p })) { geo.applyMatrix4(r.inv[bone]); out.push([bone, geo, mat]); } }
  if (a.hat) { const g = new THREE.BufferGeometry(), p = helmet; g.setAttribute('position', new THREE.BufferAttribute(p.pos.slice(), 3)); g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from({ length: p.nv * 3 }, (_, i) => p.nor[((i / 3) | 0) * 4 + i % 3] / 127), 3)); g.setIndex(new THREE.BufferAttribute(p.idx, 1)); g.applyMatrix4(r.bind); g.applyMatrix4(r.inv[HEAD]); const color = parseInt(a.hat, 16); out.push([HEAD, g, pmat('hat' + color, { color, roughness: 0.35, side: THREE.DoubleSide })]); }
  return a._p = out;
}
const addProps = (a, r, find) => { for (const [bone, geo, mat] of propsOf(a, r)) { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.userData.avProp = true; find(bone).add(m); } };
// 인물 i 의 원본을 만든다. from 이 다르면 대역: i 의 체형(뼈대)에 from 의 형상·재질을 입힌다 → 골반 높이가 같아서 나중에 형상만 바꿔 끼우면 된다.
function makeAvatar(i, from = i) {
  const a = AV[i], f = AV[from], r = a._r || (a._r = rig(a)), g = SkeletonUtils.clone(r.g), by = {}; g.traverse(b => { if (b.isBone) by[b.name] = b; });
  attachMesh(g, f, r, n => by[n]); if (from === i) addProps(a, r, n => by[n]); return g;
}
function attachMesh(g, f, r, find) {
  const sm = new THREE.SkinnedMesh(geometry(f, bodies[f.body], heads[f.head]), matsOf(f)); sm.name = 'body'; sm.quaternion.fromArray(r.quat); sm.castShadow = true; sm.frustumCulled = false; g.add(sm); sm.bind(new THREE.Skeleton(r.order.map(find), r.order.map(n => r.inv[n])), r.bind);
}
// 지연 로딩: 아직 못 받은 인물 자리에 이미 받은 인물을 대역으로 둔다. people.js가 대역을 복제하면 그 복제본을 적어 두었다가,
// 진짜 모델이 오면 뼈대(와 진행 중인 동작)는 그대로 두고 메시·재질·소품만 바꿔 끼운다. 모든 아바타가 같은 뼈 이름을 쓰기에 가능하다.
const pend = {}, ready = i => { if (!pend[i]) return; avatars[i] = makeAvatar(i); pend[i].forEach(c => upgrade(c, i)); delete pend[i]; };
/** 아직 대역인 인물을 차례보다 먼저 받는다(플레이어가 그 캐릭터를 골랐을 때). 이미 받았으면 바로 끝난다 */
export async function hurry(i) { if (!pend[i]) return; const n = wait.length; await loadLook(AV[i]); await Promise.all(wait.slice(n)); ready(i); }
// 지금 보고 있는 월드에 있는 인물이면 그림을 미리 풀어 둔다(바꿔 끼우는 순간 멈칫하지 않게). 다른 층의 인물은 풀지 않는다 — 안 보이는 그림까지 풀면 메모리를 1GB 가까이 쓴다.
const onStage = c => { while (c.parent) c = c.parent; return !!c.isScene; };
const decodeLook = a => Promise.all([...Object.values(heads[a.head].t), ...Object.values(bodies[a.body].t)].map(t => t.image && t.image.decode ? t.image.decode().catch(() => 0) : 0));
function standIn(i, from) {
  const g = makeAvatar(i, from), list = pend[i] = [];
  g.clone = function (rec) { const c = THREE.Object3D.prototype.clone.call(this, rec); list.push(c); return c; };   // SkeletonUtils.clone이 부른다
  return g;
}
function upgrade(c, i) {
  const a = AV[i], old = [], by = {}; c.traverse(m => { if (m.isSkinnedMesh || m.userData.avProp) old.push(m); if (m.isBone) by[m.name] = m; }); if (a._r.order.some(n => !by[n])) return;
  old.forEach(m => { m.parent.remove(m); if (m.isSkinnedMesh) m.skeleton.dispose(); }); attachMesh(c, a, a._r, n => by[n]); addProps(a, a._r, n => by[n]);
}
// onOne: 진행 막대용(LAZY.ticks번 부른다). 플레이어와 처음 몇 명만 기다리고, 나머지는 뒤에서 받아 바꿔 끼운다.
export async function loadAvatars(onOne = () => {}, { lazy = true, mine = PLAYER_AVATAR } = {}) {      // mine: 지난번에 고른 내 캐릭터(먼저 받는다)
  META = await (await fetch(DIR + 'pk/meta.json')).json();
  const first = lazy ? [...new Set([mine, PLAYER_AVATAR, ...AV.map(a => a.i)])].slice(0, LAZY.eager) : AV.map(a => a.i), rest = [...new Set([...ORDER.street, ...ORDER.office, ...AV.map(a => a.i)])].filter(i => !first.includes(i));
  let ticks = 0; const tick = () => { if (ticks++ < LAZY.ticks) onOne(); };
  await Promise.all(first.map(i => loadLook(AV[i]).then(tick))); await Promise.race([Promise.all(wait.splice(0)), new Promise(r => setTimeout(r, LAZY.texMs))]);   // 처음 몇 명의 그림은 잠깐만 기다린다(흰 사람이 보이지 않게)
  for (const i of first) avatars[i] = makeAvatar(i);
  for (const i of rest) { const same = first.filter(j => AV[j].female === AV[i].female); avatars[i] = standIn(i, (same.length ? same : first)[i % (same.length || first.length)]); }
  while (ticks < LAZY.ticks) tick();
  (async () => {
    for (const i of rest) {
      await new Promise(r => setTimeout(r, LAZY.gapMs));
      if (!pend[i]) continue;                                                      // 플레이어가 골라서 먼저 받았다(hurry)
      try { await loadLook(AV[i]); await Promise.all(wait.splice(0)); if (pend[i] && pend[i].some(onStage)) { await decodeLook(AV[i]); await warmLook(AV[i]); } } catch (e) { console.warn('avatar load failed', i, AV[i].base); continue; }   // 실패하면 대역이 그대로 남는다
      ready(i);
    }
    allDone();
  })();
}
// ── 갈아입기(closet.js) ────────────────────────────────────────────────
// 인물 base 에게 옷 body 를 입힌 모습을 AV 의 새 자리에 만들고 그 번호를 돌려준다. 같은 옷이면 같은 번호다(앉은 높이 같은 값이 번호마다 저장된다). 옷의 그림은 거리의 사람들과 함께 쓴다.
// o = { body, top, bot, hair, props } · top · bot = 색 변형(T 꼴 또는 { to, mean }) · 없으면 원래대로
const worn = new Map();
export const bodyReady = b => !!bodies[b];
export async function dress(base, o = {}) {
  const b = AV[base], body = o.body || b.body, key = base + '|' + body; let i = worn.get(key); if (i === undefined) { worn.set(key, i = AV.length); AV.push(null); AV[i] = { ...b, i, cast: base, role: 'me', body, tex: body, file: body, base: b.head + '+' + body, _m: null, _p: null, _r: null }; }
  const a = AV[i]; await loadLook({ head: b.head, body, hat: b.hat }); await warmLook(a);
  const old = [a._m, a._p]; Object.assign(a, { top: o.top, bot: o.bot, hair: o.hair, props: o.props || [], sink: o.sink ?? b.sink, hat: o.helmet ? b.hat : undefined, _m: null, _p: null, _r: b._r || (b._r = rig(b)) }); a.variant = a.top || a.bot ? { top: a.top, bot: a.bot } : null;
  avatars[i] = makeAvatar(i); a._old = old; return i;
}
// 이미 서 있는 사람(o = h.o)의 겉모습만 바꾼다. 뼈대와 하던 동작은 그대로다. 옛 재질과 소품 모양은 돌려준다
export function redress(o, i) {
  for (const k in pend) { const j = pend[k].indexOf(o); if (j >= 0) pend[k].splice(j, 1); }      // 대역 모델을 입고 있던 사람이면 바꿔 끼울 목록에서 뺀다(진짜 모델이 늦게 와도 지금 고른 옷을 덮어쓰지 않게)
  const a = AV[i], by = {}, gone = []; let sm = null; o.traverse(m => { if (m.isSkinnedMesh) sm = m; if (m.isBone) by[m.name] = m; if (m.userData.avProp) gone.push(m); });
  if (sm && sm.geometry === geometry(a, bodies[a.body], heads[a.head])) { sm.material = matsOf(a); for (const m of gone) m.parent.remove(m); addProps(a, a._r, n => by[n]); } else upgrade(o, i);      // 옷이 그대로면(색 · 소품만) 자세를 건드리지 않는다
  if (a._old) { const [m, p] = a._old; a._old = null; for (const q of m || []) if (q !== heads[a.head].gm) q.dispose(); for (const q of p || []) q[1].dispose(); }
}
// 성능 보고용: 인물별 삼각형 수
export const avatarStats = () => AV.map(a => ({ i: a.i, file: a.file, role: a.role, head: a.head, body: a.body, tris: heads[a.head] && bodies[a.body] ? (heads[a.head].p.ni + bodies[a.body].p.ni) / 3 : 0 }));
