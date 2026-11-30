// 인수인계 / Unclaimed — 「막차 이후」(hunt) 데이터: 튜닝 값·물건·수칙 조각·메모·대사.
// 좌표는 전부 layout.js(지도 담당)에 있다. 여기서는 다시 내보내기만 한다(game.js가 D.ANCHORS·D.CCTV를 봄).
// 기획: docs/HUNT.md
import * as L from './layout.js';

export const ANCHORS = {
  ...(L.ANCHORS || {}),
  guestPark: [-200, -60, -200],   // 1·2장 '손님' 자리(엔진이 꼭 요구함) — 이 모드에선 안 쓰므로 지도 밖 아래에 치워 둠
};
export const CCTV = L.CCTV || [];
export const NAV_BOUNDS = L.NAV_BOUNDS || null;
// 시작 화면 뒤 장면: 비상등만 켜진 솔고개 승강장 동쪽에서 서쪽 점검 통로(그것이 나오는 곳) 쪽을 봄. 원은 오른쪽(글씨에 안 가리게)
export const TITLE_SCENE = L.TITLE_SCENE || { pos: [9.5, 29.6], yaw: 1.62, pitch: 0.03, aim: { x: 0.42, y: 0.02 }, dark: [] };
export const BEATS = ['intro', 'hunt', 'end'];
export const CLOCK = { intro: '01:12', hunt: '01:12', end: '' };
export const START_CLOCK = [1, 12];          // 판 시작 시각(01:12) — 실제 1초 = 시계 1초
export const PROGRESS_KEY = 'unclaimed.hunt';

// ── 소리 크기(경로 거리 m) — HUNT.md §3 표 ──
export const NOISE = {
  crouch: 1.5, walk: 5, brisk: 14,
  breath: 2.5, pant: 6, gasp: 7,
  door: 4, doorRun: 10, locker: 4, pickup: 2,
  radio: 9, can: 10, bottle: 15, pa: 30, panel: 8, motor: 60,
};

// ── 플레이어 ──
export const PLAYER_H = {
  run: 3.4, runTired: 2.6,
  stamina: 8, staminaRegen: 0.6,             // 뛰기 기운(초), 안 뛸 때 초당 회복(뛴 시간 대비)
  pantSec: 4, pantEvery: 1.1,                // 다 쓰면 4초 헐떡임(1.1초마다 소리)
  breathMax: 10,                             // 숨 참기 최대(초)
  breathEvery: 1.5, breathNear: 3,           // 그것이 3m 안이면 1.5초마다 숨소리(숨 안 참으면)
  breathRegen: 1.6,                          // 숨 참기 회복(참은 시간 대비 배속)
  throwSpeed: 9, throwUp: 3.2,               // 던지기 처음 속도(m/s)·위로
  reach: 1.0,                                // 잡히는 거리(m)
  hideReach: 1.5,                            // 숨은 자리 바로 앞에서 숨소리를 들으면 끌려 나옴
};

// ── 그것 ──
export const IT = {
  speed: { roam: 1.1, investigate: 1.7, chase: 2.85, search: 1.35 },
  perItem: { hear: 1.12, speed: 1.05 },      // 물건 하나 모을 때마다
  chaseHear: 8,                              // 이 경로 거리 안에서 플레이어 소리를 들으면 추격
  loseAfter: 2.5,                            // 추격 중 이만큼 아무 소리도 못 들으면 놓침
  listen: [3, 6],                            // 소리 난 곳에서 귀 기울이는 시간
  search: [15, 25],                          // 놓친 근처 뒤지는 시간
  searchRadius: 7,                           // 뒤지는 범위(경로 m)
  hideCheck: 2.6,                            // 숨는 곳 앞에서 멈춰 듣는 시간
  doorPause: 0.9,                            // 닫힌 문 앞에서 멈칫 → 쾅
  wakeAt: [40, 60],                          // 판 시작 뒤 깨는 시각(초)
  quietPush: 90,                             // 이만큼 아무 일 없으면 플레이어 쪽 구역으로 몰려옴
  coolAfterChase: [30, 45],                  // 추격 뒤엔 이만큼 멀어짐
  roamBand: [15, 35],                        // 평소 배회: 플레이어와 경로 거리 이 범위 안
  stride: { walk: 1.5, run: 2.6 },          // 다리 한 주기(두 걸음) 거리 m — props 'it'의 userData.stride와 같게
  breathEvery: [4, 7], clickEvery: [0.9, 1.8],
  nearFlicker: 6,                            // 이 거리 안이면 근처 형광등 틱틱
  heartFar: 14,                              // 심장 소리가 들리기 시작하는 거리
};

// ── 물건 ──
export const ITEMS = {
  fuse: { label: '퓨즈', prompt: '퓨즈 줍기' },
  key: { label: '셔터 열쇠', prompt: '열쇠 줍기' },
  card: { label: '사원증', prompt: '사원증 줍기' },
};
export const ITEM_KINDS = ['fuse', 'key', 'card'];
export const THROWN = { can: { label: '빈 캔', noise: 'can', sfx: 'canLand' }, bottle: { label: '유리병', noise: 'bottle', sfx: 'bottleBreak' } };
export const THROW_COUNT = [6, 8];
export const SHUTTER = { sec: 15, passAt: 0.6, motorEvery: 0.5 };
export const PA = { uses: 3, cool: 40 };
export const RADIO = { crackle: [90, 180], hint: [60, 110], fake: 0.3 };

// ── 생존 수칙 조각(1985 수칙지가 찢겨 흩어짐). Q로 모아 봄. n 순서와 줍는 순서는 다를 수 있음 ──
export const RULEBOOK = {
  title: '솔고개역 야간 근무자 수칙 (1985)',
  preface: '찢어진 조각을 모은 것. 빈 줄은 아직 못 찾은 조각.',
  stamp: '솔고개역',
  lines: [
    { n: 1, text: '뛰지 마시오. 그것은 귀로 봅니다.', font: 'typewriter' },
    { n: 2, text: '문을 두드려도 열지 마시오. 이름을 불러도 대답하지 마시오.', font: 'typewriter' },
    { n: 3, text: '숨었으면 숨을 참으시오. 가까이 오면 숨소리도 들립니다.', font: 'typewriter' },
    { n: 4, text: '불빛은 괜찮습니다. 그것은 빛을 모릅니다.', font: 'typewriter' },
    { n: 5, text: '무전기는 꺼 두시오. 관제가 부르는 소리가 관제가 아닐 수 있습니다.', font: 'typewriter' },
    { n: 6, text: '형광등이 떨면 가까이 있는 것입니다.', font: 'typewriter' },
    { n: 7, text: '셔터는 시끄럽습니다. 다 열릴 때까지 버티시오.', font: 'typewriter' },
  ],
  redNote: { line: 7, text: '안 열린다 아무도 못 나갔다' },
};
export const SCRAP_FIRST = 1;                // 역무실 책상(scrapSpots 'desk')에 늘 놓이는 조각

// ── 이야기 메모(고정 자리, 안 읽어도 깸) — noteSpots 순서대로 ──
export const NOTES = [
  { title: '선임 쪽지', font: 'pen', body: '먼저 간다.\n셔터 내려갔으면 제어반으로 올려.\n퓨즈, 열쇠, 사원증.\n\n뛰지 마.' },
  { title: '근무일지 (찢김)', font: 'print', body: '00:30 인수 — 김지우\n02:40 노크. 열지 않음.\n03:15 회송 열차 통과. 탑승자 없음(?)\n\n이름 칸이 다 차 있다. 전부 같은 글씨.' },
  { title: '선임 휴대폰 (보내지 못한 문자)', font: 'print', body: '지우 씨 미안해요\n교대하면 다 끝나는 줄 알았어\n그거 문 앞에서 내 목소리로 불러요\n대답하지 마요' },
  { title: '1985년 신문 (복사본)', font: 'print', body: '회송 열차 터널 안 정차 사고\n— 승무원 1명 실종, 수색 중단\n"빈터역 공사 무기한 연기"' },
  { title: '공사 일지 — 빈터역', font: 'typewriter', body: '야간 작업 중지.\n작업자들이 터널에서 이름 부르는 소리를 들었다고 함.\n대피소에 숨으면 지나간다고들 한다.' },
  { title: '아버지 (편지 조각)', font: 'pen', body: '지우야, 아빠는 이 일 오래 했다.\n무서운 건 없었어. 그냥\n뒤에서 숨 쉬는 소리가 났을 뿐이야.' },
];

// ── 대사(자막만, 사람 목소리 합성 없음) ──
export const SCRIPT = {
  introCard: '솔고개역, 01:12',
  retryCard: n => `솔고개역, 01:12 — ${n}번째 근무`,
  wake: '(서쪽 통로 끝에서 쇠창살이 끌린다)',
  knock: { s: 'guest', src: 'voice', t: '김지우 씨.' },
  knock2: { s: 'guest', src: 'voice', t: '…김지우 씨. 안에 있죠.' },
  mimic: [
    { s: 'senior', src: 'voice', t: '지우야… 이리 와 봐.' },
    { s: 'senior', src: 'voice', t: '지우 씨, 나야. 문 좀.' },
    { s: 'senior', src: 'voice', t: '괜찮아. 나와도 돼.' },
  ],
  // 관제(무전): 진짜 힌트 — {place}는 물건이 있는 구역 이름
  radioReal: [
    '솔고개, 여기 관제. {item} 마지막 기록이 {place} 쪽이다. 이상.',
    '솔고개, 관제. {place}에 {item} 두고 갔다는 보고 있었다. 확인 바람.',
  ],
  // 가짜(그것이 관제를 흉내): 호출 부호를 '솔고개 역무실'로 틀리게 부름, 장소는 그것 근처
  radioFake: [
    '솔고개 역무실, 관제. {place}로 지금 바로 내려오세요.',
    '솔고개 역무실, 관제입니다. {place}에 {item} 있어요. 확인해 주세요.',
  ],
  radioOn: '무전기 켬', radioOff: '무전기 끔',
  panelNeed: kinds => `제어반 — ${kinds} 필요`,
  panelPut: '제어반에 넣기',
  panelReady: '셔터 올리기',
  shutterGo: '(셔터 모터가 돈다 — 역 전체에 울린다)',
  shutterPass: '이제 숙이면 셔터 밑으로 나갈 수 있다',
  paNone: '방송: 더 쓸 수 없다',
  paCool: '방송: 잠시 뒤에',
  myBreath: '(내 숨소리)',
  got: label => `${label} 챙김`,
  firstTips: 'Shift 뛰기는 시끄럽다 · C 숙이기 · Space 숨 참기 · E 숨기',
};

// 구역 이름(무전 힌트·근무일지) — world.regionOf 값 → 사람 말
export const PLACE = {
  office: '역무실', dorm: '숙직실', concourse: '대합실', paid: '개찰구 안쪽', restroom: '화장실', stairs: '계단',
  machine: '기계실', lounge: '승무원 휴게실', storage: '창고', platform: '승강장', westway: '서쪽 점검 통로',
  tunnel: '동쪽 터널', binteo: '빈터역', binteoOffice: '빈터역 역무실', outside: '바깥',
};

// 근무일지(죽음 카드) 아래 한 줄: 왜 잡혔나(공정함 — 무슨 소리를 냈는지)
export const CAUSE = {
  caught: '소리 없이 걷다가 마주쳤다', pulled: '숨은 곳 바로 앞에서 숨소리를 들었다', door: '문 앞에 서 있었다. 문을 열어 줬다',
};
export const HEARD = {   // 그것이 마지막으로 들은 플레이어 소리 → 죽음 사인
  brisk: '뛰는 발소리를 듣고 왔다', walk: '걷는 발소리를 듣고 왔다', crouch: '숙여 걷는 소리까지 들었다', breath: '숨소리를 들었다',
  pant: '헐떡이는 소리를 듣고 왔다', gasp: '참았던 숨이 터지는 소리를 들었다', door: '문 여닫는 소리를 듣고 왔다',
  radio: '무전기 소리를 듣고 왔다', pickup: '물건 줍는 소리를 들었다',
};
