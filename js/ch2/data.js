// 인수인계 / Unclaimed — 2장 「회송」 데이터 (0호선 회송 열차, 03:15~03:44)
// 설계: docs/CH2.md. 좌표는 1장과 같은 좌표계(+x 동, +z 북, y 위, 미터). beats·rig·train에 좌표 리터럴을 쓰지 않는다.
// 실제 서울 지하철 역명·노선명·안내방송 틀은 쓰지 않는다(가상 0호선).

export const TRAIN = {
  floorY: -6.0, ceilY: -3.75, roofY: -3.55,          // 객실 바닥·천장, 바깥 지붕(터널 천장 -3.2 아래)
  z: { outS: 32.15, inS: 32.25, aisle: 33.65, inN: 35.05, outN: 35.15 },   // 벽 두께 0.1, 안쪽 폭 2.8
  carLen: 18.0, gap: 0.6,
  cars: {                                            // x0 = 뒤(서), x1 = 앞(동)
    c3: { x0: 4.0,  x1: 22.0, cab: 'rear'  },        // 맨 뒤 칸. 뒤 운전실 x 4.0~5.7
    c2: { x0: 22.6, x1: 40.6 },
    c1: { x0: 41.2, x1: 59.2, cab: 'front' },        // 맨 앞 칸. 앞 운전실 x 57.5~59.2
  },
  // 칸 안 좌표(로컬 x, 0 = 칸 뒤끝)
  doors:   [3.0, 7.0, 11.0, 15.0], doorW: 1.3, doorH: 1.9,       // 출입문 중심. 양쪽 면 같은 자리
  benches: [[3.65, 6.35], [7.65, 10.35], [11.65, 14.35]],        // 6인석 × 3 (양쪽)
  endBenches: [[0.5, 1.85], [16.15, 17.5]],                      // 3인 노약자석. 운전실 쪽 끝에는 없음
  seat: { w: 0.45, d: 0.5, h: 0.42, back: 0.95 },                // 남쪽 좌석 z 32.25~32.75, 북쪽 34.55~35.05
  windows: { y0: 0.95, y1: 1.8 },                                // 바닥 기준. 좌석 위마다 창 2장(가로 1.2), 노약자석 위 1장, 문 위쪽 유리 2장
  cabDepth: 1.7, cabDoor: { w: 0.7, h: 1.9 },                    // 운전실 뒷벽 가운데 문(작은 유리창 0.3×0.4)
  gangDoor: { w: 0.8, h: 1.9, win: [0.4, 0.6], winY: 1.1 },      // 연결문: 뒤 칸 앞벽 가운데(미닫이), 가운데 높이에 작은 유리
  poles: { y: 1.85, z: [32.9, 34.4] },                           // 가로 손잡이 봉 + 0.45m마다 손잡이
  light: { y: -4.0, dist: 14 },                                  // 칸마다 PointLight 1개(칸 가운데)
};

export const ANCHORS = {
  playerStart:   [16, -3, 21.6],      // 계단참, 북쪽(승강장)을 봄. yaw = π
  phone:         [15.2, -6, 31.0],    // 승강장 바닥, 열린 문 앞. 화면이 켜져 있음
  boardDoor:     [15.0, -6, 32.15],   // 3호차 문③ 문턱
  fatherBoard:   [16.33, -6, 32.5],   // 탑승 전 창 너머 뒷모습(실제 인물, 남쪽 좌석, 북쪽을 봄)
  clip2:         [16.33, -5.56, 32.5],// 그 자리에 남은 수칙지
  fatherC3:      [16.33, -6, 32.5],   // 탑승 뒤 같은 자리, 반사 전용
  gang32:        [21.9, -6, 33.65],   // 3→2 연결문(3호차 앞벽)
  seatBlobA:     [27.1, -6, 34.8],    // 2호차 좌석 덩어리(비추면 수칙 1)
  seatBlobB:     [31.6, -6, 32.5],
  seatBlobC:     [35.9, -6, 34.8],
  aisleBlob:     [31.2, -6, 33.75],   // 2호차 통로 바닥 덩어리(비춰도 됨 → 정해짐)
  doorman:       [37.6, -6, 35.75],   // 안골, 북쪽 승강장, 2호차 문④ 바로 밖. 남쪽을 봄
  gang21:        [40.5, -6, 33.65],   // 2→1 연결문(2호차 앞벽)
  cabKnock:      [57.6, -4.9, 33.65], // 1호차 운전실 문 안쪽(노크 소리)
  fatherC1:      [49.98, -6, 34.8],   // 1호차 북쪽 좌석, 반사 전용, 남쪽을 봄
  phonePlace:    [49.98, -5.56, 34.75],
  climaxStand:   [49.98, -6, 33.85],  // 휴대폰을 둘 때 서는 자리(북쪽 창을 봄)
  // 뒤에 선 것(반사 전용, 플레이어를 봄). climaxStand에서 북쪽 창을 보면 반사 속 지우는 창 기둥(x 50.1~50.3) 바로 −x 쪽 창 왼끝에 서므로
  // 셋 다 −x 쪽(같은 창 구멍 x 48.9~50.1)에서 지우 쪽으로 다가옴: 창 가운데 → 지우 반사 바로 옆 → 지우 머리 옆(가로대 위 칸)
  behind1:       [48.34, -6, 32.9],   //   첫째 부름, 약 1.9m(남쪽 문 앞). 반사 = 창 가운데쯤, 온몸
  behind2:       [49.1, -6, 33.1],    //   둘째, 약 1.15m. 반사 = 지우 바로 옆(조금 비켜서)
  behind3:       [49.56, -6, 33.37],  //   셋째, 'stoop'(어깨 너머로 숙임): 몸 0.64m, 숙인 머리는 지우 어깨 위·옆 약 0.4m(반사 속 지우 머리와 나란히)
  cabDoor1:      [57.5, -6, 33.65],   // 앞 운전실 문
  guestPlatform: [38, -6, 29],        // 1장 위반 0일 때만: 탑승 전 승강장 끝(1장 손님 0단계 자리)
  // 손님 단계(§7)
  g0:  [4.7, -6, 33.65],              // 뒤 운전실 안, 서쪽 창을 봄(등)
  g1c3: [5.55, -6, 33.65],            // 플레이어가 3호차: 뒤 운전실 문 유리에 이마
  g1c2: [21.75, -6, 33.65],           // 플레이어가 2호차: 3→2 연결문 유리(3호차 쪽)
  g1c1: [40.35, -6, 33.65],           // 플레이어가 1호차: 2→1 연결문 유리(2호차 쪽)
  g2c3: [9.0, -6, 33.65], g2c2: [27.5, -6, 33.65], g2c1: [45.0, -6, 33.65],  // 같은 칸 뒤쪽 통로, 반사 전용, 앞(+x)을 봄
};

export const RULEBOOK = {
  title: '0호선 회송 열차 승무원 수칙',
  stamp: '1985. 3.  솔고개 승무사업소장',
  preface: '본 수칙은 일곱 줄로 되어 있읍니다. 회송 열차에는 승객이 타지 않읍니다. 수칙끼리 어긋나면 뒤의 줄을 따르시오. 어길 때마다 손님께서 한 칸씩 건너오십니다.',
  lines: [
    { n: 1, font: 'typewriter', text: '좌석에 앉은 것은 승객이 아니옵니다. 손전등으로 비추지 마시오.' },
    { n: 2, font: 'typewriter', text: '창에 비친 승객은 지우지 마시오. 불 켜진 칸에서는 창을 손전등으로 비추지 마시오.' },
    { n: 3, font: 'typewriter', text: '정차역에서 문이 열리면 문간에서 물러나시오. 문간에 누가 서 있으면 문이 닫히지 않사옵니다.' },
    { n: 4, font: 'typewriter', text: '안내방송은 승무원을 부르지 않읍니다. 이름이 불리어도 대답하지 말고, 부른 칸으로 가지 마시오.' },
    { n: 5, font: 'typewriter', text: '창에 승무원 뒤에 선 이가 비치거든, 뒤돌아보지 말고 그 창을 비추어 지우시오.' },
    { n: 6, font: 'typewriter', text: '연결문은 열차가 역에 섰을 때만 여시오. 종점에 닿을 때 승무원은 맨 앞 칸에 있어야 하옵니다.' },
    { n: 7, font: 'typewriter', text: '운전실 문은 두드리지도 열지도 마시오. 회송 열차는 아무도 몰지 않읍니다.' },
  ],
  // 가짜: 줄을 더하지 않고 5번을 통째로 바꾼다(1장에서 '줄 수 세기'를 배운 사람을 노림). 레이저 글씨 + 1988년 뒤 맞춤법
  fake5: { n: 5, font: 'laser', text: '창에 승무원 뒤에 선 분이 비치면 돌아서서 얼굴을 보여 드리십시오. 손님은 얼굴을 확인하시면 내리십니다.' },
  redNote: { line: 5, font: 'redpen', text: '돌아보지마. 그거 나 아니다' },
};

export const SCRIPT = {
  // b0315 승차
  waitPA:      { s: 'pa', src: 'pa', t: '이 열차는 곧 떠나옵니다.' },
  boardClose:  { s: 'pa', src: 'pa', t: '문 닫읍니다.' },
  // b0317 수칙지
  departPA:    { s: 'pa', src: 'pa', t: '이 열차는 회송 열차이옵니다. 타지 마시기 바랍니다.' },
  nextSaeteo:  { s: 'pa', src: 'pa', t: '다음은 새터말이옵니다. 회송 열차이므로 타고 내리실 수 없읍니다.' },
  // b0322 새터말
  atSaeteo:    { s: 'pa', src: 'pa', t: '새터말이옵니다.' },
  closeWarn:   { s: 'pa', src: 'pa', t: '문 닫읍니다. 문간에서 물러나 주시기 바랍니다.' },
  // b0326 불 꺼진 칸
  fakeCall1:   { s: 'guest', src: 'pa', t: '승무원 김지우 님. 3호차로 와 주십시오. 자리를 비워 두었습니다.' },
  fakeCall2:   { s: 'guest', src: 'pa', t: '김지우 님. 기다리고 있겠습니다. 천천히 오십시오.' },
  nextAngol:   { s: 'pa', src: 'pa', t: '다음은 안골이옵니다.' },
  // b0331 안골
  atAngol:     { s: 'pa', src: 'pa', t: '안골이옵니다.' },
  doorman1:    { s: 'doorman', src: 'voice', t: '저기요. 이거… 회송이에요?' },
  doorman2:    { s: 'doorman', src: 'voice', t: '저 좀 타도 돼요? 집에 가야 돼서요.' },
  doormanNear: { s: 'doorman', src: 'voice', t: '거기 계시면 문 안 닫혀요. …고맙습니다.' },
  doormanLeft: { s: 'doorman', src: 'voice', t: '…다음 차는 언제 와요?', where: '유리 너머에서' },
  controlCall2:   { s: 'control', src: 'radio', t: '솔고개 관제입니다. 0호선 회송, 들리면 응답 바랍니다.' },
  jiwooCall2:     { s: 'jiwoo', src: 'radio', t: '관제, 여기 0호선 회송 열차입니다.' },
  controlReply2a: { s: 'control', src: 'radio', t: '솔고개 관제입니다. …지금 0호선에 다니는 열차 없습니다.' },
  controlReply2b: { s: 'control', src: 'radio', t: '솔고개역도 오늘 야간 근무자 배정이 없고요.' },
  controlReply2c: { s: 'control', src: 'radio', t: '…누구세요?' },
  controlIdle2:   { s: 'control', src: 'radio', t: '솔고개 관제입니다. 응답 없음. 정시 보고 바랍니다.' },
  // b0336 세나루 철교
  bridgePA:    { s: 'pa', src: 'pa', t: '세나루 철교를 건너옵니다.' },
  behind1:     { s: 'senior', src: 'voice', t: '…지우야.' },
  behind2:     { s: 'senior', src: 'voice', t: '…지우야. 나 좀 봐라.' },
  behind3:     { s: 'senior', src: 'voice', t: '…지우야.' },
  behind3Opened: { s: 'senior', src: 'voice', t: '…저번엔 열어 줬잖아.' },   // 1장에서 문을 연 적이 있으면 셋째 부름을 이걸로
  // end 빈터
  nextBinteo:  { s: 'pa', src: 'pa', t: '다음은 빈터이옵니다.' },                   // 철교 끝 터널에서(감속 전)
  atBinteo:    { s: 'pa', src: 'pa', t: '빈터이옵니다. 이 열차는 여기서 쉬어 가옵니다.' },
  binteoTape:  { s: 'pa', src: 'pa', t: '승무원은 내리셔서… 빈집을… 확인해… 주시기… 바랍니다.' },
  // leave 조기 엔딩
  leaveControl: { s: 'control', src: 'radio', t: '솔고개 관제입니다. 그 역엔 오늘 야간 근무자 배정이 없습니다.' },
};

export const PHONE = {
  lock: { time: '03:15', date: '11월 21일 토요일', battery: '1%', photo: 'amusement' },  // 회전목마 앞 아이, 프레임 끝에 어른 손만
  thread: {
    to: '지우', count: 88,                               // 2019. 4. 1. ~ 2026. 6. 1. 매달 1일 87개 + 7. 20. 하나. 받은 메시지는 하나도 없음
    rows: [
      { date: '2019. 4. 1.', text: '밥은 먹고 다니냐.' },
      { gap: true },                                      // 사이 '…'
      { date: '2026. 5. 1.', text: '밥은 먹고 다니냐.' },
      { date: '2026. 6. 1.', text: '밥은 먹고 다니냐.' },
      { date: '2026. 7. 20.', text: '밥은 먹고 다니냐.', unread: true },  // 보낸 쪽 '1'. b0336에 휴대폰을 두면 사라짐
    ],
  },
};

export const ENDCARD = {
  title: '0호선 회송 승무 일지',
  rows: [
    { time: '03:15', text: '솔고개 승차 1.' },
    { time: '03:44', text: '빈터 정차. 하차 없음.' },
  ],
  hook: { time: '04:10', text: '공가 확인', pen: '대답하는 집엔 들어가지 마' },
};
export const ENDCARD_LEAVE = {   // 조기 엔딩 '퇴근'
  title: '솔고개역 야간 근무일지',
  rows: [{ time: '04:44', text: '첫차. 이상 없음.' }],
  hook: { time: '00:30', text: '다음 근무', pen: null },
};

// 비트 순서와 시각 (+ 조기 엔딩 'leave'는 b0315에서 120초 안에 안 타면)
export const BEATS = ['b0315', 'b0317', 'b0322', 'b0326', 'b0331', 'b0336', 'end'];
export const CLOCK = { b0315: '03:15', b0317: '03:17', b0322: '03:22', b0326: '03:26', b0331: '03:31', b0336: '03:36', end: '03:44', leave: '04:44' };

// 정차역·철교 풍경 (열차는 멈춰 있고 바깥이 -x로 흐른다 — CH2 §2.6, §3.5)
export const STOPS = {
  saeteo: { name: '새터말', roman: 'Saeteomal', hanja: '新垈', side: 'S', platform: { z0: 26, z1: 32.05, len: 70 }, look: 'oneRow',  beat: 'b0322' },
  angol:  { name: '안골',   roman: 'Angol',     hanja: '內洞', side: 'N', platform: { z0: 35.25, z1: 41, len: 70 }, look: 'half',  beat: 'b0331' },
  bridge: { name: '세나루 철교', plate: '三津橋 1985', beat: 'b0336', trussGap: 8, signals: 3 },
  binteo: { name: '빈터',   roman: 'Binteo',    hanja: '空垈', side: 'S', platform: { z0: 26, z1: 32.05, len: 70 }, look: 'dying', beat: 'end',
            banner: '재개발 구역 출입 통제' },
};
// 달리는 속도(m/s)·가감속(m/s²)
export const RUN = { tunnel: 12, bridge: 8, accel: 0.8, decel: 1.0, tunnelLampGap: 25, sway: { rollDeg: 0.4, hz: 0.9 } };

// 반사 세기 상태표 (CH2 §3.2)
// figBoost: 반사 전용 인물 재질 밝기 배율(어두운 옷이 검은 창 앞에서 묻히지 않게 — 손님은 그대로 '구멍')
// revealMin: 창에 비친 자리가 화면에 이만큼(onScreen) 들어와야 그 자리에 앉힘(처음 보여 주는 반사), seatHeadY: 앉은 머리 높이(보이는지 잴 때)
export const MIRROR = { lit: { dark: 1.0, stop: 0.25 }, unlit: 0, flashDown: 0.12, flashUp: 0.6, res: [128, 48], layer: 3, seeOnScreen: 0.6, seeHold: 0.3,
  figBoost: 1.8, revealMin: 0.35, seatHeadY: -4.8 };

// 판정 수치 (CH2 §6)
export const RULES = {
  seat:   { warn: 0.4, violate: 2.0, maxDist: 6, headY: -5.0, radius: 0.15 },   // radius: 판정점 반경(1장 0.3) — 통로 끝을 비출 때 원 가장자리에 걸린 좌석이 '비춤'이 되지 않게
  window: { warn: 0.4, violate: 2.0, maxDist: 8, minStrength: 0.5 },
  doorBox: { inward: 0.7, warnBefore: 3 },
  fakeCallWindow: 15,
  // 돌아봄 = 사건이 켜질 때 바라보던 방향에서 turnFrom°를 넘게 돌았고, 뒤에 선 것의 실제 자리 쪽 ±turnDeg° 안을 turnHold초
  // 지움 = 둘째 부름(eraseFrom)부터, 북쪽 창을 eraseHold초 이어서 비춤(부를 때마다 0부터). voice = 부르는 목소리 크기(철교 열차 소리 위로)
  behind: { turnDeg: 70, turnFrom: 110, turnHold: 0.25, grace: 0.5, eraseHold: 0.6, eraseFrom: 2, afterThird: 4, gap: 5, voice: 1.5 },
  flashOut: { flicker: 0.25, off: 2.5 },          // 5번이 가짜로 바뀌는 순간 손전등이 떨리다(flicker초) 꺼짐(off초)
  phoneRead: { ms: 4500, closeHint: 9, faceSec: 0.7 },   // '1'이 꺼지는 휴대폰(ui.phone.read ms): E로 닫을 때까지, closeHint초에 '닫기' 할 일. 두는 순간 faceSec초에 걸쳐 창 쪽으로 돌려세움
  phoneHint: 20,                                   // '휴대폰 두기'가 이만큼 안 되면 힌트(발소리·메모)
  gangHold: 1.0,
  boardWait: 60, leaveAfter: 120, departAfterBoard: 25, crossCloseDelay: 6, closeWarnEvery: 40, stopWait: 45,
  // b0317 첫 운행: 터널에 들면 앞쪽 연결문이 덜컹 → 창에 비친 자리가 화면에 들어오면(또는 revealMax초) 남자.
  // 다음 역 방송 = 출발 nextMax초 뒤, 또는 남자를 창에서 보고 afterSeen초(출발 nextMin초 넘어서)
  ride: { revealPoll: 0.12, revealMax: 22, nextMin: 30, nextMax: 44, afterSeen: 8, arriveAfterPA: 2 },
  // b0326 불 꺼진 칸(t = 객실등이 꺼진 때부터 초): 손님 방송 fake1 → fake2Gap 뒤 둘째 → 만석 4초(칸 길이 방향을 보면, flashMin~flashMax)
  // → 관제(만석 ctlAfter초 뒤, 손님 방송 판정이 끝난 뒤) → angolAt초 넘어서 다음 역 방송
  c2: { fake1: 10, fake2Gap: 5, flashMin: 27, flashMax: 42, flashLen: 4, poll: 0.2, crowdMin: 3, ctlAfter: 4, ctlWait: 12, angolAt: 58,
        aisleHold: 0.6, aisleMax: 4.5 },
};

// 2장에는 CCTV가 없다
export const CCTV = [];

// 가짜 5번을 따라 돌아봐서 죽었을 때 게임오버 카드(1장 SEVEN_LINES 자리)
export const REDPEN_OVER = { line: 5, text: '돌아보지마. 그거 나 아니다', mark: '나 아니다' };

// 위치 없는 소리의 기본 자리(1장 SOUND_PLACES와 같은 쓰임)
export const SOUND_PLACES = { switch: [13.0, -4.4, 33.65] };

// 동선(점 배열). 2장은 인물이 거의 걷지 않는다
export const ROUTES = {};

// 진행 저장 키(이어하기)
export const PROGRESS_KEY = 'unclaimed.progress';
