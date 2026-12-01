// 인수인계 / Unclaimed — 「막차 이후」 방탈출판(escape) 데이터. docs/ESCAPE.md
// hunt 데이터(js/hunt/data.js)를 그대로 받고(소리 크기·플레이어·물건·대사 기본) 방탈출에 맞게 덮어쓴다.
// 좌표: hunt 지도(js/hunt/layout.js) + 방탈출 장치(js/escape/layout.js, 지도 담당)
export * from '../hunt/data.js';
import * as HD from '../hunt/data.js';
import * as EL from './layout.js';

export const ANCHORS = { ...HD.ANCHORS, ...(EL.ANCHORS || {}) };
export const NAV_BOUNDS = EL.NAV_BOUNDS || HD.NAV_BOUNDS;
export const BEATS = ['intro', 'escape', 'end'];
export const CLOCK = { intro: '', escape: '', end: '' };   // 화면 시계 없음(벽시계 퍼즐과 헷갈리지 않게)
export const PROGRESS_KEY = 'unclaimed.escape';

// 그것: 평소 잠듦. 실수하면 깨어나 쫓고, 놓치면 사라짐 — hunt보다 덜 잡히게
export const IT = {
  ...HD.IT,
  speed: { roam: 1.1, investigate: 1.6, chase: 2.6, search: 1.3 },
  perItem: { hear: 1, speed: 1 },
  search: [8, 12],
  wakePause: 1.5,              // 깬 뒤 비명 → 멈칫
  vanishFar: 12,               // 놓친 뒤 이만큼(경로) 멀거나 화면 밖이면 사라짐
};

// ── 방 ──
export const ROOMS = [
  null,
  { n: 1, id: 'office', name: '숙직실', objective: '역무실 문 열쇠 — 벽 열쇠함' },
  { n: 2, id: 'concourse', name: '대합실', objective: '환승통로 문 — 전원이 나갔다' },
  { n: 3, id: 'loop', name: '환승통로', objective: '그대로면 앞으로, 달라졌으면 뒤로' },
  { n: 4, id: 'storage', name: '지하 2층', objective: '선로 출입문 열쇠 — 창고' },
  { n: 5, id: 'tunnel', name: '동쪽 터널', objective: '터널을 따라 빈터역으로' },
  { n: 6, id: 'binteo', name: '빈터역', objective: '공사 리프트' },
];
// 지역(world.regionOf) → 방 번호
export const ROOM_OF = {
  office: 1, dorm: 1, concourse: 2, paid: 2, restroom: 2, toilet: 2, outside: 2, loop: 3,
  stairs: 4, machine: 4, lounge: 4, storage: 4, platform: 4, westway: 4,
  tunnel: 5, binteo: 6, binteoOffice: 6,
};

// ── 퍼즐 ──
export const PUZZLE = {
  clockHours: [1, 12], clockMinStep: 15,       // 멈춘 벽시계: 1~12시, 15분 단위(정각·15·30·45 — 저해상도 바늘로도 읽히게)
  phoneAt: [55, 95], phoneRing: 18, phoneEvery: 2.4,
  knockEvery: [5.5, 8.5],
  dryer: 4,
  loopNeed: 5, loopChance: 0.6, loopMonWalk: 6, loopMonNear: 7,
  storageWake: 4, storageBump: 0.9, storageBreath: 1.2,
  hoistSec: 15, hoistPulse: 0.5, hoistDates: [[3, 1, 28], [4, 1, 30], [9, 1, 30], [10, 1, 31], [11, 1, 30]],   // [월, 일 처음, 끝]
  wrongFree: 1,                               // 비밀번호는 한 번까지 봐줌(두 번째에 깸)
};
// 환승통로 이상현상: 지도가 켜는 것(world.loop.anomalies[id]) + rig가 하는 것(echo·name)
export const LOOP_ANOMALIES = ['posterEyes', 'posterSame', 'clockBack', 'lightOut', 'signRed', 'figure', 'lineBend', 'twoExt', 'coatBench', 'mirrorSign', 'longer', 'wrongNumber', 'echo', 'name'];
export const LOOP_RIG = new Set(['echo', 'name']);

// ── 이 판의 수칙(1985 수칙지 조각) — 방마다 한 장, 찾은 건 다음 판에도 남음 ──
export const RULEBOOK = {
  title: '솔고개역 야간 근무자 수칙 (1985)',
  preface: '찢어진 조각을 모은 것. 빈 줄은 아직 못 찾은 조각.',
  stamp: '솔고개역',
  lines: [
    { n: 1, text: '새벽에 울리는 전화는 받지 마시오.', font: 'typewriter' },
    { n: 2, text: '안에서 두드리는 문은 열지 마시오.', font: 'typewriter' },
    { n: 3, text: '통로가 달라졌으면 돌아가시오. 그대로면 앞으로 가시오.', font: 'typewriter' },
    { n: 4, text: '천을 덮은 것은 깨우지 마시오. 숙여서, 조용히 지나가시오.', font: 'typewriter' },
    { n: 5, text: '터널에서 이름을 부르면 대피소에 숨어 숨을 참으시오.', font: 'typewriter' },
    { n: 6, text: '그것은 귀로 봅니다. 뛰지 마시오.', font: 'typewriter' },
    { n: 7, text: '리프트는 시끄럽습니다. 다 내려올 때까지 버티시오.', font: 'typewriter' },
  ],
  redNote: { line: 4, text: '넷인데 다섯이다. 숨 쉬는 게 있다' },
};
export const SCRAP_FIRST = 1;
// 수칙 n → 놓을 자리 id(js/hunt/layout.js SCRAP_SPOTS)
export const SCRAP_AT = { 1: 'desk', 2: 'restroom', 3: 'concourseAd', 4: 'landing', 5: 'platformW', 6: 'dormBed', 7: 'binteo' };

// ── 숨은 단서(메모) — NOTE_SPOTS 순서: 책상 · 숙직실 탁자 · 셋째 대피소 · 창고 책상 · 빈터역 책상 · 휴게실 탁자 ──
export const NOTES = [
  { title: '선임 쪽지', font: 'pen', body: '먼저 간다. 문은 잠가 뒀어. 위험해서.\n열쇠는 벽 열쇠함에.\n번호는 역무실 벽시계가 멈춘 시각이야.\n(3시 15분이면 0315)\n\n새벽에 전화 와도 받지 마.\n뛰지 마.' },
  { title: '근무일지 (찢김)', font: 'print', body: '02:10 화장실 칸 안에서 노크. 열지 않음.\n02:40 환승통로가 끝나지 않음.\n      표지판 숫자를 셀 것. 다섯.\n\n이름 칸이 다 차 있다. 전부 같은 글씨.' },
  { title: '선임 휴대폰 (보내지 못한 문자)', font: 'print', body: '지우 씨 터널에서 내 목소리 들려도\n대답하지 마요\n대피소에 숨어서 숨 참아요\n그거 그냥 지나가요' },
  { title: '창고 물품 대장', font: 'print', body: '홍보용 마네킹 ......... 4\n방수포 ................ 5\n\n(연필로) 4개인데 왜 다섯이지' },
  { title: '공사 일지 — 빈터역', font: 'typewriter', body: '야간 작업 중지.\n공사 리프트 제어반 번호는 착공일(벽 공정표).\n리프트 내려오는 소리가 크다. 다 내려올 때까지 숨어 있을 것.' },
  { title: '1985년 신문 (복사본)', font: 'print', body: '회송 열차 터널 안 정차 사고\n— 승무원 1명 실종, 수색 중단\n"빈터역 공사 무기한 연기"' },
];

export const SCRIPT = {
  ...HD.SCRIPT,
  introCard: '솔고개역, 01:12',
  retryCard: n => `솔고개역, 01:12 — ${n}번째 근무`,
  firstTips: 'E 살펴보기 · C 숙이기 · Space 숨 참기 · 잘못 건드리면 그것이 깹니다',
  locked: '잠겨 있다',
  lockedPower: '잠겨 있다 — 전원이 없다',
  lockedKey: '잠겨 있다 — 열쇠가 필요하다',
  keyboxTitle: '열쇠함', hoistTitle: '공사 리프트',
  keyboxHint: '시·분', hoistHint: '월·일',   // 숫자판 아래 마스킹테이프 메모(자리 형식만 — 어디서 찾는지는 메모가 말함)
  keyboxOk: '역무실 문 열쇠를 챙겼다',
  wrong1: '(벽 너머에서 뭔가 뒤척인다)',
  phoneVoice: { s: 'guest', src: 'phone', t: '김지우 씨.' },
  phoneCap: '(책상 전화가 울린다)',
  knockCap: '(칸 안에서 똑… 똑)',
  fuseGot: '퓨즈를 챙겼다',
  fuseNone: '분전반 — 퓨즈가 빠져 있다',
  fuseIn: '환승통로 문에 불이 들어왔다',
  trackKey: '선로 출입문 열쇠를 챙겼다',
  loopName: { s: 'guest', src: 'pa', t: '…김지우 씨.' },
  tunnelCall: { s: 'senior', src: 'voice', t: '지우야… 이리 와 봐.' },
  hoistGo: '(리프트가 내려온다 — 시끄럽다)',
  hoistReady: '리프트에 올라타라',
};
// 죽음 카드 한 줄: 무엇이 그것을 깨웠나(없으면 hunt처럼 마지막으로 들은 소리)
export const WAKE_WHY = {
  keypad: '비밀번호를 두 번 틀렸다', phone: '새벽 전화를 받았다', stall: '안에서 두드리는 칸을 열었다',
  loopFwd: '달라진 걸 못 보고 앞으로 갔다', loopBack: '그대로였는데 돌아갔다',
  storage: '천 덮인 것을 깨웠다', tunnel: '이름을 부를 때 숨지 않았다', hoist: '리프트 소리를 듣고 왔다', hoistKey: '리프트 비밀번호를 두 번 틀렸다',
};
