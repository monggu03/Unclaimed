// 인수인계 / Unclaimed — 1장 데이터: 솔고개역 배치·앵커·경로·CCTV·수칙지·대사·근무일지·비트 순서
// (공용 숫자 RES·EYE·PLAYER·IDS·PALETTE는 js/const.js) 바꿀 땐 메인 세션과 상의.
// 단위: 미터. y 위쪽. B1 바닥 y=0, 천장 3.0. 승강장 바닥 y=-6.
// 방향: +x = 동쪽(셔터 쪽), +z = 북쪽(개찰구 → 유료 구역 → 계단 → 승강장 쪽).

// 공간 경계 (AABB, x0..x1, z0..z1). station.js가 이걸 기준으로 벽을 세움.
export const AREAS = {
  office:    { x0: 0,  x1: 7,  z0: 0,  z1: 6,  y: 0, label: '역무실' },
  concourse: { x0: 7,  x1: 30, z0: 0,  z1: 8,  y: 0, label: '비유료 대합실' },
  paid:      { x0: 7,  x1: 24, z0: 8,  z1: 16, y: 0, label: '유료 구역' },
  toilet:    { x0: 25, x1: 29, z0: 8,  z1: 12, y: 0, label: '화장실 앞 통로(막다른 곳)' },
  stairs:    { x0: 14, x1: 18, z0: 16, z1: 21, yTop: 0, yBottom: -3, label: '계단 (z16에서 y0 → z21에서 y-3)' },
  landing:   { x0: 14, x1: 18, z0: 21, z1: 23, y: -3, label: '계단참 (z22.5에 출입 통제 체인)' },
  stairs2:   { x0: 14, x1: 18, z0: 23, z1: 26, yTop: -3, yBottom: -6, label: '아래 계단 (플레이어 못 감, 보이기만)' },
  platform:  { x0: 0,  x1: 40, z0: 26, z1: 32, y: -6, label: '승강장 (CCTV로만 봄)' },
  tracks:    { x0: 0,  x1: 40, z0: 32, z1: 36, y: -7.2, label: '선로' },
};
export const CEILING = 3.0;
// 플레이어가 걸을 수 있는 곳: office, concourse, paid, toilet, stairs, landing(z<=22.4). 승강장 쪽은 불가.
export const CHAIN_Z = 22.5; // 계단참 체인 위치
export const FOLLOW_Z = 19.0; // 01:40 목소리 비트 중 이 z를 넘어 내려가면 '따라감' 위반

// 구조물 위치 (station.js가 만들고 rig.js가 참조)
export const OFFICE = {
  window: { x: 7, z0: 1.0, z1: 4.2, y0: 1.0, y1: 2.2 },   // 동쪽 벽 유리창
  door:   { x: 7, z0: 4.8, z1: 5.8 },                       // 동쪽 벽 문(닫혀 있음, 열리지 않음)
  desk:   { x0: 5.2, x1: 6.8, z0: 1.2, z1: 3.8, h: 0.78 }, // 창가 책상, 앉으면 동쪽(창)을 봄
};
export const GATES = { z: 8, units: [10, 11.2, 12.4, 13.6, 14.8, 16, 17.2, 18.4, 19.6], emergency: { x0: 7.8, x1: 9.4 } };
export const SHUTTER = { x: 30, z0: 1, z1: 7 };
export const ELEVATOR = { z: 16, x0: 20.5, x1: 22 };

// 앵커: 이름 → [x, y, z]. 사람·물건이 설 자리, 이벤트 위치. (y는 바닥 높이)
export const ANCHORS = {
  playerStart:      [4.2, 0, 3.4],
  seniorStart:      [3.0, 0, 2.2],
  seniorExit:       [29.4, 0, 4.0],
  officeChair:      [4.6, 0, 2.5],     // 여기서 E → CCTV 모드
  officeMonitor:    [6.3, 0.78, 2.5],  // 책상 위 모니터(4분할 화면)
  officeSwitch:     [6.92, 1.3, 4.5],  // 역무실 안쪽 벽 조명 스위치
  officeDoorIn:     [6.5, 0, 5.3],
  officeDoorOut:    [7.6, 0, 5.3],     // 노크하는 쪽
  officeWindowOut:  [7.45, 0, 2.6],    // 손님 2단계 자리(창 바로 밖)
  officeCorner:     [0.12, 0, 5.4],     // 소등 중 그림자(어둑시니)가 서는 구석
  clipboard:        [5.6, 0.79, 3.4],
  journal:          [5.6, 0.79, 1.6],
  radio:            [6.5, 0.79, 3.55],
  gateButton:       [6.5, 0.79, 1.45], // 비상게이트 버튼 패널(책상 위)
  wallClock:        [0.02, 2.2, 3.0],  // 역무실 서쪽 벽 시계
  ticketMachine:    [18, 0, 0.45],     // 00:40 '덩어리'가 서는 발권기 옆
  ticketBlob:       [16.4, 0, 0.9],   // 발권기 옆 타일 벽 앞(CCTV2에서 사람으로 읽히게)
  bench:            [24, 0, 0.6],      // 벤치(남쪽 벽, 북쪽을 보고 앉음)
  benchBlob:        [24, 0, 0.75],     // 벤치에 '앉은 것' (비추면 위반)
  gatesInside:      [13, 0, 9.3],      // 01:05/03:15 승객이 서는 자리(개찰구 안쪽)
  emergencyGate:    [8.6, 0, 8],
  guestStage0:      [38, -6, 29],      // 손님 0단계: 승강장 끝 (터널 쪽을 봄)
  guestStage1:      [16, 0, 8.9],      // 손님 1단계: 개찰구 바로 안쪽 (역무실 쪽을 봄)
  guestStage2:      [7.45, 0, 2.6],    // 손님 2단계: 역무실 유리창 밖
  guestStage3:      [5.0, 0, 4.6],     // 손님 3단계: 역무실 안 (게임오버)
  stairsTop:        [16, 0, 16.2],
  stairsLanding:    [16, -3, 22],
  stairsVoice:      [16, -5, 25],      // 01:40 "신입아, 여기야" 소리 나는 곳
  elevatorCorner:   [22.7, 0, 15.4],   // 어둑시니 그림자 자리(고장 난 엘리베이터 옆)
  shutter:          [29.6, 0, 4.0],
  // ── 1장 비트에서 쓰는 소리·동선 자리 (beats.js·rig.js가 이름으로 씀) ──
  seniorOutDoor:    [9.6, 0, 5.0],     // 선임이 역무실 문을 나서서 서는 곳
  concourseMid:     [20, 0, 4.4],      // 대합실 가운데(출구로 가는 길)
  gateFront:        [10.5, 0, 5.6],    // 개찰구 바깥 앞
  gatesFront:       [10.5, 0, 6.5],    // 01:40 디버그 점프 자리(개찰구 앞)
  paidLamp:         [15.5, 2.8, 12],   // 00:40 돌아오는 길에 1.5초 꺼지는 유료 구역 형광등
  chainMid:         [16, -2.2, 22.5],  // 01:40 체인 소리
  stairsVoiceNear:  [16, -1.5, 22.3],  // 01:40 둘째 부름부터(체인 앞에서)
  doorOutNear:      [7.12, 1.15, 5.3], // 02:40 둘째 부름(문 가까이)
  doorBehind:       [7.08, 1.5, 5.3],  // 02:40 셋째 부름(문 바로 뒤)
  officeCornerStep: [0.55, 0, 5.15],   // 02:30 소등 직후 구석 발소리
  guestCh3Cut:      [31, -6, 29.3],    // 02:40 CH3 컷: 손님이 카메라를 정면으로 보는 자리(약 9.5m)
};

// 1장 걷는 경로·연속 발소리 자리 (점 배열)
export const ROUTES = {
  seniorInOffice: [[3.0, 0, 4.7], [6.2, 0, 5.3]],                       // 00:30 선임: 역무실 안 → 문 앞
  drunkOut:       [[11.0, 0, 9.4], [8.6, 0, 9.3], [8.6, 0, 7.2]],        // 01:05 취객: 비상게이트를 지나 나감
  stairsUp:       [[16, -5.5, 25.5], [16, -4, 23.8], [16, -3, 22.4]],    // 01:40 계단을 올라오는 발소리(체인 앞에서 멈춤)
  doorToWindow:   [[7.6, 0, 4.6], [7.55, 0, 3.8], [7.5, 0, 3.0]],        // 02:30 노크2 뒤: 문 → 창
  windowAway:     [[8.4, 0, 2.6], [10.3, 0, 2.2], [12.8, 0, 1.8]],       // 02:30 불을 켜면 창밖 발소리가 멀어짐
};

// CCTV 채널 (4번은 원래 없음)
export const CCTV = [
  { ch: 1, label: '개찰구',   pos: [20.5, 2.7, 10.6], target: [11, 0.9, 8.6],  fov: 52 },
  { ch: 2, label: '대합실',   pos: [8.2, 2.7, 7.4],   target: [16.6, 1.0, 0.9], fov: 32 },
  { ch: 3, label: '승강장',   pos: [22, -3.6, 31.4],  target: [38, -5.0, 29], fov: 40 },
  { ch: 5, label: '화장실 앞', pos: [25.4, 2.7, 8.4], target: [27.5, 0.8, 11.8], fov: 70 },
];

// 수칙지. font: typewriter(1985 원본) | laser(손님이 끼워 넣은 가짜) | redpen(김정수 메모)
export const RULEBOOK = {
  title: '솔고개역 야간 근무자 수칙',
  stamp: '1985. 3.  솔고개역장',
  preface: '본 수칙은 일곱 줄로 되어 있읍니다. 수칙끼리 어긋나면 뒤의 줄을 따르시오. 어길 때마다 손님께서 역무실로 한 칸씩 가까이 오십니다.',
  lines: [
    { n: 1, font: 'typewriter', text: '어둠 속의 것은 비추는 순간 정해지옵니다. 수칙을 어길수록 나쁘게 정해지옵니다. 벤치에 앉은 것과 그림자는 비추지 마시오.' },
    { n: 2, font: 'typewriter', text: '역무실 조명은 첫차 시각까지 끄지 마시오.' },
    { n: 3, font: 'typewriter', text: '개찰구 안에 남은 이는 반드시 손전등으로 얼굴을 비춰 보고, 눈이 있는 이만 내보내시오.' },
    { n: 4, font: 'typewriter', text: '누가 부르거나 청하여도 대답하지 마시오. 관제는 언제나 "솔고개 관제입니다"로 시작하옵니다.' },
    { n: 5, font: 'typewriter', text: 'CCTV에 4번 화면이 나타나면 즉시 넘기고 뒤를 돌아보지 마시오.' },
    { n: 6, font: 'typewriter', text: '역무실 문을 두드리면 조명을 끄고, 멈출 때까지 대답하지 마시오.' },
    { n: 7, font: 'typewriter', text: '막차 이후 들어오는 열차에는 절대 타지 마시오.' },
  ],
  fake8: { n: 8, font: 'laser', text: '문을 두드리는 분이 성함을 세 번 부르시면 대답하시고 문을 열어 주세요.' },
  redNote: { line: 6, font: 'redpen', text: '세번 불러도 열면 안되' },
};

// 대사. speaker: cityhall | jiwoo | senior | control | drunk | guest
export const SCRIPT = {
  intro: [
    { s: 'cityhall', src: 'phone', t: '여보세요. 김지우 님 되시죠? 구청 복지정책과입니다.' },
    { s: 'cityhall', src: 'phone', t: '고 김정수 님 일로 연락드렸습니다.' },
    { s: 'cityhall', src: 'phone', t: '…시신을 인수하시겠습니까?' },
    { s: 'jiwoo', src: 'voice', t: '……' },
    { s: 'cityhall', src: 'phone', t: '인수하지 않으시면 무연고 사망자로 처리됩니다.' },
    { s: 'jiwoo', src: 'voice', t: '…장례 치를 돈이 없어요. 포기하겠습니다.' },
  ],
  senior: { s: 'senior', src: 'voice', t: '…밥은 먹고 다니냐.' },
  drunkAsk: { s: 'drunk', src: 'voice', t: '저기요… 문 좀 열어 주세요. 막차 놓쳤어요.' },
  drunkLeave: { s: 'drunk', src: 'voice', t: '여기 혼자 있어요? …이 역에?' },
  fakeRadio: { s: 'senior', src: 'radio', t: '…신입아. 승강장 좀 내려와 봐.' },
  stairsVoice: { s: 'senior', src: 'voice', t: '신입아, 여기야.', where: '계단 아래에서' },
  controlCall: { s: 'jiwoo', src: 'radio', t: '관제, 여기 솔고개역입니다.' },
  controlReply: { s: 'control', src: 'radio', t: '솔고개 관제입니다. …김정수 씨요? 그분 석 달 전에 퇴사 처리됐는데요.' },
  controlIdle: { s: 'control', src: 'radio', t: '솔고개 관제입니다. 특이 사항 없으면 정시 보고 바랍니다.' },
  knock1: { s: 'guest', src: 'voice', t: '계세요? 불 켜진 거 다 보여요.' },
  knock1Dark: { s: 'guest', src: 'voice', t: '계세요? 안에 계신 거 다 알아요.' },   // 노크 전에 이미 불을 꺼 둔 경우(수칙 2 위반 뒤)
  knock2: { s: 'guest', src: 'voice', t: '…손님, 문 좀 열어 주시겠습니까?' },
  // 02:40 소등 뒤: 가짜 여덟째 줄("성함을 세 번 부르시면… 열어 주세요")대로 이름을 세 번 부른다. 셋째는 선임의 목소리(=김정수).
  knock3: { s: 'guest', src: 'voice', t: '김지우 씨.' },
  knock4: { s: 'guest', src: 'voice', t: '…김지우 씨.' },
  knock5: { s: 'senior', src: 'voice', t: '…지우야.' },
};

// 근무일지. 앞장에 빨간 글씨로 적힌 이름 = 수칙을 세 번 어긴 전임자들. 김정수는 검은 글씨(석 달 전까지 근무).
export const JOURNAL = {
  title: '솔고개역 야간 근무일지',
  redNames: [
    { name: '박만수', date: '1986. 11. 3.' },
    { name: '최영길', date: '1991. 2. 17.' },
    { name: '정순례', date: '1997. 8. 9.' },
    { name: '한동욱', date: '2003. 12. 24.' },
    { name: '오세진', date: '2011. 5. 30.' },
    { name: '윤하늘', date: '2019. 1. 12.' },
  ],
  lastRows: [ // 마지막 장: 김정수가 쓴 일지(퇴사일 뒤에도 '이상 없음'이 이어짐 — 오타 그대로)
    { time: '01:00', text: '이상 없음. 김정수' },
    { time: '02:00', text: '이상 없음. 김정수' },
    { time: '03:00', text: '이상없음 됬다. 김정수' },
  ],
  self: '김지우',
};

// 끝 카드 근무일지: 마지막 줄 아래에 아직 오지 않은 시각과 빨간 펜(2장 훅 — 수칙 7, 막차 이후 열차)
// 문을 열어 버린 게임오버: 수칙지 머리말의 '일곱 줄'이 답이었다는 것을 보여 줌(가짜 여덟째 줄 복선 회수)
export const SEVEN_LINES = { quote: '본 수칙은 일곱 줄로 되어 있읍니다.', mark: '일곱 줄' };

export const ENDCARD = {
  rows: [{ time: '02:40', text: '이상 없음.' }],
  hook: { time: '03:15', text: '회송', pen: '타지 마' },
};

// 비트 순서 (수직 슬라이스). game.js가 실제 진행을 맡음.
export const BEATS = ['intro', 'b0030', 'b0040', 'b0105', 'b0140', 'b0230', 'b0240', 'end'];
export const CLOCK = { intro: '', b0030: '00:30', b0040: '00:40', b0105: '01:05', b0140: '01:40', b0230: '02:30', b0240: '02:40', end: '02:40' };

// 소리 기본 자리 (audio.setPlaces): 소리 정의가 pos 없이 불릴 때 쓰는 1장 자리 (예전 audio.js의 CH1 표, 값은 그대로)
const at3 = (a, dy = 0) => ({ x: a[0], y: a[1] + dy, z: a[2] });
export const SOUND_PLACES = {
  knock: at3(ANCHORS.officeDoorOut, 1.25),   // 노크: 역무실 문 바깥
  door: at3(ANCHORS.officeDoorIn, 1.0),      // 문 여닫이·잠금·잠금 풀림·문손잡이: 문 안쪽 손잡이 높이
  switch: at3(ANCHORS.officeSwitch),         // 벽 조명 스위치 (pos 없는 손전등 딸깍도 여기 — 예전 그대로)
  gate: at3(ANCHORS.emergencyGate, 0.8),     // 비상게이트
  chain: at3(ANCHORS.stairsTop, 0.85),       // 계단 입구 체인
  train: { from: { x: 56, y: -5.4, z: 34 }, to: { x: 21, y: -5.4, z: 34 } }, // trainFar: 동쪽 터널 → 아래층 승강장 정차 위치
  doorway: { x: OFFICE.door.x, z: (OFFICE.door.z0 + OFFICE.door.z1) / 2, r: 0.9 }, // 이 안의 현장 대사 = '문 바로 뒤'(_nearDoor)
};
