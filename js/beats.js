// 인수인계 / Unclaimed — 비트(수직 슬라이스 00:30 ~ 02:40)
// 각 비트: { id, clock, objective, chime, enter(g), *script(g), update(g, dt), exit(g), onRadio(g), jumpPos }
// script는 제너레이터 코루틴: yield 초 / yield g.until(fn, 제한) / yield g.say(대사) / yield* g.walk(...)
import { SCRIPT, CLOCK, FOLLOW_Z, JOURNAL, CCTV, BEATS as ORDER } from './const.js';

const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
const EAST = -Math.PI / 2; // +x(창·모니터 쪽)를 보는 yaw

// ── 조명 밝기(구역별 setLevel 0..1). 역무실만 늘 정상 밝기(안전한 척하는 곳), 그 밖은 '야간 절전'.
// 00:30엔 조금 어둡고, 00:40 차임과 함께 틱틱 하더니 손전등 원 안만 선명할 만큼 내려감. 01:40엔 계단이 검은 구멍.
export const NIGHT = 0.12, EVE = 0.4;
const OUT = l => ({ concourse: l, gates: l, paid: l, stairs: l, platform: Math.min(1, 0.2 + l * 2) }); // 승강장은 CCTV로만 봄(감도 높음)
export const LEVELS = {
  b0030: OUT(EVE),
  b0040: OUT(NIGHT), b0105: OUT(NIGHT),
  b0140: { ...OUT(NIGHT), stairs: 0.03 },
  b0230: OUT(NIGHT), b0240: OUT(NIGHT), end: OUT(NIGHT),
};
export function zoneLevels(beat, zone) { const t = LEVELS[beat]; return t && t[zone] != null ? t[zone] : 1; }
const DIM_ZONES = ['concourse', 'gates', 'paid', 'stairs'];

// 근무일지·게임오버 화면 내용 (const.js의 JOURNAL에서 만듦)
// 일지 앞장: 빨간 이름들(앞사람들) 다음에 김정수, 오른쪽은 김정수가 쓴 마지막 장
export const JOURNAL_VIEW = {
  title: JOURNAL.title,
  rows: JOURNAL.lastRows.map(r => ({ ...r })),
  names: [...JOURNAL.redNames.map(n => ({ name: n.name, red: true, date: n.date })), { name: '김정수', red: false }],
};
// 게임오버: 앞사람들 이름 아래 self(김지우)가 빨갛게 써짐
export const overInfo = () => ({ names: JOURNAL.redNames.map(n => ({ name: n.name, red: true, date: n.date })), self: JOURNAL.self });

// ── 비트 공통: 00:40부터는 벤치에 '앉은 것'이 있고, 비추면 수칙 1 위반 ──
const BENCH_CANDS = ['seated', 'seated', 'guest'];
// 수칙 1(벤치·그림자) 판정: 경고 0.4초 → 위반 2.0초, 최대 6m
export const RULE1_LIT = { warnAt: 0.4, violateAt: 2.0, maxDist: 6 };
const DECIDE_MAX = 9;
const TICKET_CANDS = ['extinguisher', 'faceless', 'guest'];
export function beforeEnter(g, id) {
  const i = ORDER.indexOf(id), i40 = ORDER.indexOf('b0040');
  if (i < i40 || id === 'end') return;
  // 북쪽(+z)을 보고 앉음. 9m 안에서 비출 때만 정해짐(멀리서 원 가장자리가 스쳐서 바뀌지 않게)
  if (!g.slot('bench')) g.place('bench', 'blob', g.A('benchBlob'), { yaw: Math.PI, persist: true, decide: BENCH_CANDS, decideMax: DECIDE_MAX, figOpts: { seated: true } });
  // 벤치: 경고를 빨리(0.4초), 위반은 늦게(2초), 6m 안에서만 — 화면에 거의 안 보이는 거리에서 위반이 나지 않게
  g.watchLit('bench', { target: 'bench', rule: 1, once: 'lit:bench', ...RULE1_LIT });
  // 00:40을 건너뛰고 들어온 경우(디버그 점프) 발권기 옆은 이미 정해진 것으로
  if (i > i40 && !g.slot('ticket')) {
    const s = g.place('ticket', TICKET_CANDS[Math.min(2, g.state.violations)], g.A('ticketBlob'), { face: g.A('ticketMachine'), persist: true });
    s.decided = true;
  }
}

// ── 00:30 선임이 나가는 길 (비트가 넘어가도 계속 걸음) ──
function* seniorLeaves(g, L = {}) {
  yield 0.5;
  yield* g.walk('senior', [[3.0, 0, 4.7], [6.2, 0, 5.3]], 1.0);
  // 나가면서 습관처럼 스위치를 한 번: 딸깍 — 0.4초 어둠 — 딸깍. 02:30에 쓸 스위치 자리를 소리와 빛으로 미리 보여 줌
  const sw = g.A('officeSwitch'), sn = g.slot('senior');
  if (sn) sn.obj.rotation.y = yawTo(sw.x - sn.obj.position.x, sw.z - sn.obj.position.z);
  // 수칙지·일지를 보는 중이면 다 볼 때까지 스위치 앞에서 기다림 — 시범이 종이에 가리지 않게
  const reading = () => g.clipOpen() || g.journalOpen();
  for (let k = 0; k < 6; k++) {               // 닫았다가 곧바로 다시 열면 또 기다림
    if (reading()) yield g.until(() => !reading(), 25);
    yield 0.6;
    if (!reading()) break;
  }
  g.audio.play('switch', { pos: sw }); g.blink(['office'], 0.4, true); g.captionAt('딸깍 — 문 옆 조명 스위치', sw, 1800);
  yield 0.4;
  g.audio.play('switch', { pos: sw });
  L.demoDone = true;
  yield 0.45;
  if (!g.doorOpen()) { g.openDoor(); yield 0.6; }
  yield* g.walk('senior', [g.A('officeDoorOut'), [9.6, 0, 5.0]], 1.0);
  yield g.until(() => !g.nearDoor(1.1), 8);
  if (!g.nearDoor(1.1)) g.closeDoor();
  yield* g.walk('senior', [[20, 0, 4.4], g.A('seniorExit')], 1.15);
  // 안 볼 때 사라진다
  yield g.until(() => !g.seen(g.head('senior')));
  g.remove('senior');
}

export const CCTV_DONE = '확인 완료 — 나가기 [E]';   // 토스트는 [E] 꼴이 키 모양(키 재설정 반영)
// ── 00:40 발권기 옆: CCTV(책상 모니터 포함)로는 사람, 맨눈으로는(역무실 창 너머로도) 덩어리, 비추면 정해짐 ──
// 렌더 레이어로 둘을 같은 자리에 겹쳐 둔다: 'ticket'(사람) = CCTV에만, 'ticketEye'(덩어리) = 맨눈에만.
// CCTV 2번을 한 번 확인한 뒤 14m 안에서 (모니터로도) 안 볼 때 진짜 덩어리로 바뀜 → 그때부턴 CCTV에도 덩어리.
const EYE_CHECK = 14;                      // 맨눈 확인 거리(예전 8m): 역무실 의자(12.5m)에서도
export const TICKET_STAY = 20;             // CCTV로 본 '사람'은 최소 20초(또는 비출 때까지) 그대로 — 가서 비출 기회도 없이 사라지지 않게
const CCTV2 = (CCTV.find(c => c.ch === 2) || { pos: [8.2, 2.7, 7.4] }).pos;
// CCTV 2번 카메라를 올려다보는 '사람' (얼굴이 매끈한 쪽이 카메라를 향함)
function ticketPerson(g) {
  const s = g.slot('ticket');
  if (!s || s.kind !== 'faceless' || s.decided) { g.remove('ticketEye'); return false; }
  const p = s.obj.position;
  s.obj.rotation.y = yawTo(CCTV2[0] - p.x, CCTV2[2] - p.z);
  const h = s.obj.userData.face; if (h && h.rotation) h.rotation.x = 0.38;   // +x = 고개를 듦
  s.obj.updateMatrixWorld(true);
  if (!g.setLayer(s.obj, 'cctv')) return false;
  const e = g.slot('ticketEye') || g.place('ticketEye', 'blob', g.A('ticketBlob'), { face: g.A('ticketMachine') });
  g.setLayer(e.obj, 'eye');
  return true;
}
function* ticketWatch(g, L) {
  const pos = g.A('ticketBlob'), face = g.A('ticketMachine');
  const s0 = g.slot('ticket'); if (!s0 || s0.kind !== 'faceless' || s0.decided) return;
  const layered = !!g.slot('ticketEye');
  let seenT = 0;
  const toBlob = () => { g.remove('ticketEye'); g.place('ticket', 'blob', pos, { face, persist: true, decide: TICKET_CANDS, decideMax: DECIDE_MAX }); };
  for (;;) {
    if (!g.inCctv() && g.distTo(pos) < EYE_CHECK) {
      const h = g.head(layered ? 'ticketEye' : 'ticket');
      if (g.distTo(pos) < 9 && g.lit(h, 0.45) > 0.05) { toBlob(); g.decideNow('ticket'); return; } // 손전등이 제대로 닿으면(9m 안) 그 순간 정해짐
      if (L.cctvSeen && g.state.t - (L.cctvSeenT || 0) >= TICKET_STAY && !g.seen(g.head('ticket'))) { toBlob(); return; } // CCTV로 본 지 20초 뒤, 안 볼 때(모니터로도) 덩어리로
      if (!layered && g.seenDirect(h) && g.distTo(pos) < 6.5) {               // (레이어 없는 렌더러) 맨눈으로 계속 보면 깜빡임으로 가림
        seenT += g.dt;
        if (seenT > 1.2) { g.blink(['concourse', 'gates'], 0.3); yield 0.12; toBlob(); return; }
      } else seenT = 0;
    } else seenT = 0;
    yield;
  }
}

// 00:40 돌아오는 길: 개찰구 너머 유료 구역 형광등이 1.5초 꺼졌다 켜짐 (위반과 무관, 한 번만 — '여기는 내 편이 아니다')
const PAID_LAMP = [15.5, 2.8, 12];
function* paidBlink(g, L) {
  yield g.until(() => { const p = g.player.pos; return p.z < 8 && p.x > 7.3 && p.x < 13; }, 60);
  if (L.paidBlinked || g.inCctv() || g.player.pos.z >= 8) return;
  L.paidBlinked = true;
  g.log('paidBlink');
  g.blink(['paid'], 1.5, true);
  g.audio.play('flicker', { pos: g.vec(PAID_LAMP) });
  g.captionAt('개찰구 너머 형광등이 꺼진다', PAID_LAMP, 1500);
  yield 1.5;
  g.audio.play('flicker', { pos: g.vec(PAID_LAMP), volume: 0.6 });
}

// ── 01:05 수칙 3: 얼굴 확인 ──
export const FACE_DIST = 3.0, FACE_ZOOM = 1.2;
export const OBJ_JUDGE = '승객 내보낼지 판단 (수칙 3)';   // 중립 문구 — '열어 주기'라고 답을 먼저 말하지 않음

// ── 01:05 취객이 나감 ──
function* drunkLeaves(g, L) {
  yield 0.8;
  yield* g.walk('drunk', [[11.0, 0, 9.4], [8.6, 0, 9.3], [8.6, 0, 7.2]], 0.9);
  L.out = true;
  g.say(SCRIPT.drunkLeave, { pos: g.head('drunk') });
  yield* g.walk('drunk', [[10.5, 0, 5.6], [20, 0, 4.4], g.A('seniorExit')], 0.95);
  yield g.until(() => !g.seen(g.head('drunk')));
  g.remove('drunk');
}

// ── 01:40 계단 아래 목소리 ──
// 첫 부름 → (계단 아래에서 발소리가 체인 앞까지 올라오다 멈춤 → 체인 덜컥) → 3초 뒤 할 일 '관제에 확인 (R)' → 둘째·셋째 부름(이제 체인 앞에서).
// 부름은 최대 3번(그 뒤엔 조용함 — 대답하지 않으면 60초 뒤 넘어감).
// 무전을 주고받는 중이거나 무전 자막이 아직 화면에 있으면 부르지 않고 기다린다(관제의 반전 대사를 덮지 않게).
export const CALL_GAP = 9;                                         // 부름 간격(초, 앞 부름 시작부터)
export const CALL_MAX = 3;
export const OBJ_AFTER_STEPS = 3;                                  // 발소리가 체인 앞에서 멈추고 이만큼 뒤에 할 일
export const OBJ_CALL = '관제에 확인 (R)';
export const STEPS_UP = [[16, -5.5, 25.5], [16, -4, 23.8], [16, -3, 22.4]];
export const WHERE_NEAR = '체인 앞에서';
const STEP_GAP = 0.7, CHAIN_POS = [16, -2.2, 22.5], VOICE_NEAR = [16, -1.5, 22.3];
function* stairsCalls(g, L) {
  const stop = () => L.done || L.followed;
  const free = () => stop() || (!g.radio.busy && !g.radio.rx && !g.radio.held && !L.calling && g.subQuiet());
  yield 2.5;
  let n = 0;
  while (!stop() && n < CALL_MAX) {
    yield g.until(free);
    if (stop()) break;
    const t0 = g.state.t;
    n++; L.calls = n;
    yield g.say(SCRIPT.stairsVoice, n === 1 ? { pos: g.A('stairsVoice') } : { pos: g.vec(VOICE_NEAR), where: WHERE_NEAR });
    if (stop()) break;
    if (n === 1) {
      // 부름 사이: 발소리가 계단을 올라와 체인 앞에서 멈춤 → 체인이 흔들림
      yield g.until(() => stop() || g.state.t - t0 >= 3.4);
      for (let i = 0; i < STEPS_UP.length && !stop(); i++) {
        g.audio.play('stepOther', { pos: g.vec(STEPS_UP[i]) });
        if (i === 0 && g.subQuiet()) g.captionAt('계단 아래에서 발소리가 올라온다', STEPS_UP[0], 2000);
        if (i < STEPS_UP.length - 1) yield STEP_GAP;
      }
      if (stop()) break;
      L.stepsEndT = g.state.t;
      g.run(function* () {   // 발소리가 멈추고 3초 뒤: 할 일 (이미 관제를 불렀으면 안 띄움)
        yield g.until(() => stop() || L.calling || g.state.t - L.stepsEndT >= OBJ_AFTER_STEPS);
        if (!stop() && !L.calling) { g.objective(OBJ_CALL, null); g.log('obj call'); }
      });
      yield 0.35;
      g.sfx('chain', { pos: g.vec(CHAIN_POS) });
      const ch = g.world && g.world.chain;
      if (ch && typeof ch.shake === 'function') { try { ch.shake(1); g.log('chain shake'); } catch (e) { console.error('[beats] chain.shake', e); } }
      if (g.subQuiet()) g.captionAt('체인이 덜컥거린다', CHAIN_POS, 1500);
      L.chain = true;
    }
    if (n < CALL_MAX) yield g.until(() => stop() || g.state.t - t0 >= CALL_GAP);
  }
}

// ── 02:40 끝맺음 ──
// 수칙지를 닫음 → CH3 컷(손님이 카메라 앞 9.5m에서 정면) → 불이 스스로 꺼짐 → 무음 3초(환경음 바닥만)
// → 노크 → "김지우 씨." → 더 가까운 노크 → "…김지우 씨." → 긴 무음 → 노크 없이 문 바로 뒤에서 아주 조용히 "…지우야."(선임 = 김정수)
// → 약 10초 동안 고름: 가짜 여덟째 줄("세 번 부르시면… 열어 주세요") ↔ 빨간 펜("세번 불러도 열면 안되")
//   열면 = 수칙 6 위반으로 게임오버 / 안 열면 = 멀리서 막차 이후 열차(trainFar) → 어둠 2.5초 → 끝 카드
// 문은 수칙지를 읽는 동안 잠겨 있고(02:30에서 이어짐), 불이 꺼지면 풀림 — 그때부터 '문 열기'는 문을 볼 때만 뜬다(안내 토스트 없음).
export const READ_MIN = 5, READ_MAX = 25;
export const NAME_CALL = SCRIPT.knock3;            // 손님이 처음으로 이름을 부름
export const CUT_SEC = 2.2;
// 간격은 일부러 조금씩 다르게(규칙적이면 기계 같음). 단위 초
export const END_T = { hush: 3.0, call1: 2.5, gap1: 3.3, call2: 1.9, gap2: 6.2, choose: 10, train: 11, dark: 2.5 }; // train: trainFar가 정적에 닿는 시각(audio.js TRAIN) 뒤
const KNOCK_NEAR = [7.12, 1.15, 5.3], BEHIND_DOOR = [7.08, 1.5, 5.3];  // 더 가까운 노크 / 문 바로 뒤(셋째 부름)
export const WHERE_BEHIND = '문 바로 뒤에서';
// 문을 열었나 (불이 꺼진 뒤 언제든) → 잠깐의 열린 문틈 → 수칙 6 위반 게임오버
function* endDoorWatch(g, L) {
  yield g.until(() => g.doorOpen() || L.closed);
  if (L.closed) return;
  L.opened = true;
  g.log('end door', L.third ? 'after3' : 'early');
  g.setControl(false);
  yield 0.6;                                         // 열린 문틈: 어둠뿐
  g.fatal(6);
}

// ── 02:30 노크 ──
export const OBJ_OFF = '문 옆 스위치로 불 끄기', OBJ_ON = '불 다시 켜기';
export const OFF_LIMIT = 14;                       // 첫 노크: 할 일이 뜬 뒤 불을 끄기까지 제한(초). 처음 하는 사람이 스위치를 찾을 시간
export const OFF_URGE = 8;                         // 그때까지 켜 두면 한 번 더 세게 두드림(제한 전 압박)
export const QUIET_GAP = 2.5;                      // 노크가 멈춘 뒤 정적 — "끝났나?" 망설이게. 그다음에 '불 다시 켜기'
export const AFTER_KNOCK = 20;                     // '불 다시 켜기'가 뜬 뒤 불을 다시 켜야 하는 제한(초)
const DOOR_TO_WINDOW = [[7.6, 0, 4.6], [7.55, 0, 3.8], [7.5, 0, 3.0]];
const WINDOW_AWAY = [[8.4, 0, 2.6], [10.3, 0, 2.2], [12.8, 0, 1.8]], AWAY_VOL = [0.9, 0.6, 0.35]; // 불을 켜면: 창밖 발소리가 멀어짐
const CORNER_STEP = [0.55, 0, 5.15];

// ── 02:30 소등 중 어둠 속 구석의 그림자 ──
function* shadowTask(g, L) {
  while (!L.stop) {
    yield g.until(() => !g.state.officeLight || L.stop);
    if (L.stop) break;
    // 구석을 보고 있으면 생기지 않음 (생기는 순간을 안 보여 줌)
    const c = g.A('officeCorner'), ch = c.clone(); ch.y += 1.3;
    yield g.until(() => g.state.officeLight || L.stop || !g.seen(ch), 4);
    yield 0.6;
    if (g.state.officeLight || L.stop) continue;
    const s = g.place('shadow', 'shadow', c, { face: g.vec(g.player.pos) });
    s.growth = 0.15;
    const grow = () => s.obj.userData.setGrowth && s.obj.userData.setGrowth(s.growth);
    grow();
    g.watchLit('shadow', { target: 'shadow', rule: 1, once: 'lit:shadow', ...RULE1_LIT }); // 벤치와 같이: 경고 0.4 → 위반 2.0, 6m 안
    // 어둑시니는 쳐다볼 때만 자란다 (보면 7초에 다 자람, 안 보면 아주 천천히 줄어듦)
    while (!g.state.officeLight && !L.stop && g.slot('shadow')) {
      const watching = g.seen(g.head('shadow'));
      s.growth = Math.max(0.05, Math.min(1, s.growth + (watching ? g.dt / 7 : -g.dt / 40)));
      grow();
      yield;
    }
    g.unwatch('shadow');
    g.remove('shadow');
  }
}

export const BEAT_DEFS = {
  // 1. 검은 화면, 전화
  intro: {
    id: 'intro', clock: CLOCK.intro, objective: null, noRadio: true, jumpPos: ['playerStart', 0],
    enter(g) {
      g.setControl(false);
      g.ui.fadeBlack(true, 0);
      g.ui.radio('hidden');
      g.ui.hud(false);
      g.audio.ambience(false);
      const p = g.A('playerStart'); g.setPlayer(p.x, p.z, 0, 0);
    },
    *script(g) {
      yield 1.2;
      g.audio.play('phoneRing', { rings: 2 }); g.caption('전화벨', 4000); yield 4.6;   // 두 번 울리고 받음
      g.sfx('handset'); yield 0.35;                                                      // 수화기를 드는 딸깍
      for (const line of SCRIPT.intro) { yield g.say(line); yield 0.45; }
      g.audio.play('phoneHang'); yield 1.6;
      g.ui.timeCard('석 달 뒤', 2400); yield 3.0;
      g.ui.timeCard('솔고개역, 00:30', 2400); yield 2.9;
      g.next();
    },
    exit(g) {
      if (g.markIntroSeen) g.markIntroSeen();   // 다음부터는 건너뛰기 안내가 처음부터 보임
      g.setControl(true);
      g.ui.fadeBlack(false, 1400);
      g.ui.hud(true);
      g.ui.radio('idle');
      g.audio.ambience(true);
    },
  },

  // 2. 역무실, 선임
  b0030: {
    id: 'b0030', clock: CLOCK.b0030, objective: null, chime: false, jumpPos: ['playerStart', 0],
    enter(g) {
      const p = g.A('playerStart'), s = g.A('seniorStart');
      g.setPlayer(p.x, p.z, yawTo(s.x - p.x, s.z - p.z), -0.05);
      g.place('senior', 'senior', s, { face: p });
      g.setOfficeLight(true); g.lockDoor(false); g.closeDoor(true); g.closeGate(true);
    },
    *script(g) {
      const c0 = g.ev.clipClose;
      g.ui.toast('[WASD] 이동 · [F] 손전등 · [Q] 수칙지 · [E] 상호작용', 4200);
      yield g.until(() => g.distTo(g.A('seniorStart')) < 2.2, 5);
      yield 1.0;
      yield g.say(SCRIPT.senior, { pos: g.head('senior') });
      yield 0.8;
      g.objective('수칙지 확인 (Q)', g.A('clipboard'));
      const L = g.local;
      g.run(seniorLeaves, 'persist', L);
      yield g.until(() => g.ev.clipClose > c0);
      yield g.until(() => L.demoDone || !g.slot('senior'), 20);   // 스위치 시범을 본 뒤에 00:40으로
      yield 1.2;
      g.next();
    },
  },

  // 3. CCTV 2번의 '사람'
  b0040: {
    id: 'b0040', clock: CLOCK.b0040, objective: 'CCTV 2번 확인', chime: true, jumpPos: ['playerStart', EAST],
    enter(g) {
      g.flickerZones(DIM_ZONES, 0.9);   // 00:40 차임 → 대합실 형광등이 틱틱 하더니 절전 밝기로
      if (!g.slot('ticket')) g.place('ticket', 'faceless', g.A('ticketBlob'), { face: CCTV2, persist: true });
      ticketPerson(g);
    },
    exit(g) { g.remove('ticketEye'); },
    *script(g) {
      const L = g.local;
      g.objective('CCTV 2번 확인', g.A('officeChair'));
      g.run(ticketWatch, 'beat', L);
      yield g.until(() => g.cctvTime(2) > 1.5 || g.isDecided('ticket'));
      L.cctvSeen = true; L.cctvSeenT = g.state.t;
      if (!g.isDecided('ticket')) {
        if (g.inCctv()) g.ui.toast(CCTV_DONE, 3000);   // CCTV 안에서 확인이 끝남 → 나가는 법
        yield g.until(() => !g.inCctv() || g.isDecided('ticket'));
        g.objective('발권기 옆 확인', g.A('ticketMachine'));
        yield g.until(() => g.isDecided('ticket'));
        yield 1.5;
        g.objective('CCTV 2번 다시 확인', g.A('officeChair'));
        g.run(paidBlink, 'beat', L);
      }
      g.resetCctvTime(2);
      yield g.until(() => g.cctvTime(2) > 1.5);
      yield 1.0;
      g.next();
    },
  },

  // 4. 개찰구 안의 취객
  b0105: {
    id: 'b0105', clock: CLOCK.b0105, objective: '개찰구 승객 확인', chime: true, jumpPos: ['playerStart', EAST],
    enter(g) {
      g.closeGate(true);
      g.place('drunk', 'drunk', g.A('gatesInside'), { yaw: 0 }); // 남쪽(대합실 쪽)을 봄
    },
    *script(g) {
      const L = g.local; L.checked = false;
      const g0 = g.ev.gateOpen;
      g.objective('개찰구 승객 확인', g.A('gatesInside'));
      // 3m 안에서 얼굴을 1초 비추면 확인 — 그 순간 짧게 당겨 보여 줌(눈이 있는지는 플레이어가 직접 봄. 할 일이 답을 알려 주지 않게)
      g.watchLit('drunkFace', { target: 'drunk', reachAt: 1.0, maxDist: FACE_DIST, onReach: () => { L.checked = true; L.checkedT = g.state.t; g.zoom(undefined, FACE_ZOOM); } });
      g.run(function* () {
        yield g.until(() => g.distTo(g.A('gatesInside')) < 5.5 && !g.inCctv());
        yield 0.4;
        if (!g.gateOpen()) yield g.say(SCRIPT.drunkAsk, { pos: g.head('drunk') });
      });
      yield g.until(() => L.checked || g.ev.gateOpen > g0);
      if (L.checked && g.ev.gateOpen === g0) {
        yield g.until(() => g.ev.gateOpen > g0, FACE_ZOOM + 0.2);   // 당겨 보기가 끝난 뒤에
        if (g.ev.gateOpen === g0) g.objective(OBJ_JUDGE, g.A('emergencyGate'));
        yield g.until(() => g.ev.gateOpen > g0);
      }
      g.unwatch('drunkFace');
      if (!L.checked) g.violate(3); // 얼굴을 안 보고 내보냄
      g.objective(null);
      g.run(drunkLeaves, 'persist', L);
      yield g.until(() => L.out, 30);
      yield 3.0;
      g.next();
    },
  },

  // 5. 가짜 무전과 계단 아래 목소리
  b0140: {
    id: 'b0140', clock: CLOCK.b0140, objective: null, chime: true, jumpPos: [[10.5, 0, 6.5], 0],
    *script(g) {
      const L = g.local;
      yield 3.0;
      g.hush(true);                           // 가짜 무전이 오는 순간 환기 팬·웅웅이 빠짐 → 끝날 때까지 바닥 소리 없음
      g.audio.play('radioIn'); g.radio.rx = true; g.ui.radio('rx');
      yield 0.4;
      // 호출부호 없음. 수신 중 R = 대답 = 수칙 4 위반. 가짜 무전은 소리도 다름: 닫히는 '칙'(radioOut)이 없고 쉬익만 사라짐
      yield g.say(SCRIPT.fakeRadio, { fake: true });
      yield 0.5;
      g.radio.rx = false; g.ui.radio(g.radio.held ? 'tx' : 'idle');
      L.rxDone = true;
      const t0 = g.state.t;
      g.run(stairsCalls, 'beat', L);          // 할 일 '관제에 확인 (R)'은 두 번째 부름 뒤에
      g.run(function* () { // 따라 내려가면 위반
        yield g.until(() => g.player.pos.z > FOLLOW_Z);
        L.followed = true;
        g.violateOnce('follow', 4);
      });
      yield g.until(() => L.done || g.state.t - t0 > 60);
      L.done = true;
      g.objective(null);
      yield g.until(() => !g.radio.busy && g.subQuiet(), 10); // 관제의 반전 대사("…퇴사 처리됐는데요")를 끝까지 읽게
      yield 2.0;
      g.hush(false);
      g.next();
    },
    exit(g) { g.hush(false); },
    onRadio(g) {
      const L = g.local;
      if (!L.rxDone || L.calling || L.done) return false;
      L.calling = true;
      if (g.state.objective === OBJ_CALL) g.objective(null);
      g.run(function* () {
        g.radio.busy = true;
        g.ui.radio('tx');
        yield g.say(SCRIPT.controlCall);
        g.ui.radio(g.radio.held ? 'tx' : 'idle');
        yield 0.8;
        yield* g.radioLine(SCRIPT.controlReply, 'rx');
        L.done = true;                        // 부름은 여기서 끝(아래 busy를 풀기 전에 — 틈에 부름이 끼지 않게)
        g.radio.busy = false;
      });
      return true;
    },
  },

  // 6. 노크
  b0230: {
    id: 'b0230', clock: CLOCK.b0230, objective: null, chime: true, jumpPos: ['playerStart', EAST],
    enter(g) { g.lockDoor(false); },
    *script(g) {
      const L = g.local;
      if (!g.inOffice(0.3)) {
        g.objective('역무실로 돌아가기', g.A('officeDoorIn'));
        yield g.until(() => g.inOffice(0.3));
      }
      g.objective(null);
      yield g.until(() => !g.nearDoor(1.0), 6);
      if (g.doorOpen()) g.closeDoor();
      g.lockDoor(true);
      g.checkpoint();                               // 다시 할 때는 여기(역무실 안, 문 잠김)부터 — 덜 걷게
      yield 2.5;
      g.audio.silence(0.7); yield 0.7;            // 큰 사건 직전 무음
      const out = g.A('officeDoorOut'), voice = out.clone(); voice.y += 1.5;
      const doorP = g.doorPos();
      g.audio.play('knock', { pos: out }); g.captionAt('똑똑똑 — 역무실 문을 두드린다', out, 1400);
      L.knocking = true;
      g.run(shadowTask, 'beat', L);
      g.run(function* () {                          // 노크1 4초 뒤: 문손잡이가 두 번 덜컥
        yield 4.0;
        if (!L.knocking) return;
        g.sfx('handle', { pos: doorP }); g.captionAt('문손잡이가 덜컥거린다', doorP, 1600);
      });
      g.run(function* () {                          // 불을 끄자마자: 역무실 구석(안쪽!)에서 발소리 한 번
        yield g.until(() => !g.state.officeLight || L.stop);
        if (L.stop) return;
        yield 0.9;
        if (g.state.officeLight || L.stop) return;
        g.audio.play('stepOther', { pos: g.vec(CORNER_STEP), volume: 1.4 }); g.captionAt('방 안에서 발소리', CORNER_STEP, 1500);
      });
      g.run(function* () {                          // 불이 꺼져 있는 동안 환경음 바닥을 낮춤(완전 무음 아님)
        while (!L.stop) {
          yield g.until(() => !g.state.officeLight || L.stop);
          if (L.stop) break;
          g.hush(true, 0.25); L.hushed = true;
          yield g.until(() => g.state.officeLight || L.stop);
          g.hush(false); L.hushed = false;
        }
      });
      yield 1.4;
      g.say(SCRIPT.knock1, { pos: voice });
      g.objective(OBJ_OFF, g.A('officeSwitch'));     // 할 일 = 행동 안내 (스위치 자리는 00:30에 선임이 보여 줌)
      L.offAskT = g.state.t;
      g.run(function* () { yield g.until(() => !g.state.officeLight || !L.knocking); if (g.state.objective === OBJ_OFF) g.objective(null); });
      g.run(function* () {                          // 아직 켜 두면: 한 번 더, 더 세게
        yield g.until(() => !g.state.officeLight || !L.knocking, OFF_URGE);
        if (!g.state.officeLight || !L.knocking) return;
        g.audio.play('knock', { pos: out, volume: 1.0 }); g.captionAt('똑똑똑 — 더 세게', out, 1600);
      });
      // 수칙 6: 두드리면 조명을 끄고, 멈출 때까지
      const off = yield g.until(() => !g.state.officeLight, OFF_LIMIT);  // 할 일이 뜬 뒤 14초
      if (!off) g.violateOnce('knock6', 6);
      g.run(function* () { // 노크 중에 다시 켜면 대답한 것
        yield g.until(() => !g.state.officeLight || !L.knocking);
        if (!L.knocking) return;
        yield g.until(() => g.state.officeLight || !L.knocking);
        if (L.knocking) g.violateOnce('knock6', 6);
      });
      yield 8.0;
      g.audio.play('knock', { pos: out, volume: 0.8 }); g.captionAt('똑똑똑', out, 1800);
      yield 8.5;
      g.audio.play('knock', { pos: out }); g.captionAt('똑똑똑', out, 1400);
      yield 1.4;
      yield g.say(SCRIPT.knock2, { pos: voice });
      // 노크2 뒤: 문 앞에서 창 쪽으로 세 걸음 (창밖으로 간다)
      yield 0.5;
      for (const p of DOOR_TO_WINDOW) { g.audio.play('stepOther', { pos: g.vec(p) }); yield 0.65; }
      yield 0.9;
      L.knocking = false;                           // 노크가 멈춤 — 자막 없이 정적만
      L.quietT = g.state.t;
      g.log('knock stop');
      // "끝났나?": 2.5초 동안 아무것도 없음. 그 사이 불을 켜도 됨(노크는 멈췄음)
      yield g.until(() => g.state.officeLight, QUIET_GAP);
      // 수칙 2: 멈춘 뒤에는 다시 켜야 함 (할 일이 뜬 뒤 20초)
      if (!g.state.officeLight) { g.objective(OBJ_ON, g.A('officeSwitch')); g.log('obj on'); }
      const on = yield g.until(() => g.state.officeLight, AFTER_KNOCK);
      if (!on) { g.violateOnce('dark2', 2); yield g.until(() => g.state.officeLight); }
      L.stop = true;
      g.objective(null);                            // 02:40의 '수칙지 확인'이 새 할 일로 다시 붙게
      // 불이 들어오면: 창밖 발소리가 멀어진다 (문은 02:40 끝까지 잠긴 채)
      yield 0.5;
      for (let i = 0; i < WINDOW_AWAY.length; i++) {
        g.audio.play('stepOther', { pos: g.vec(WINDOW_AWAY[i]), volume: AWAY_VOL[i] });
        if (i === 0) g.captionAt('창밖 발소리가 멀어진다', WINDOW_AWAY[1], 2000);
        yield 0.75;
      }
      yield 1.0;
      g.next();
    },
    exit(g) { g.lockDoor(false); g.hush(false); },
  },

  // 7. 여덟째 줄 (READ_MIN/READ_MAX: 수칙지를 닫을 때까지 기다리는 최소·최대)
  b0240: {
    id: 'b0240', clock: CLOCK.b0240, objective: '수칙지 확인 (Q)', chime: true, jumpPos: ['playerStart', EAST],
    enter(g) {
      g.flags.fake8 = true; g.refreshClipboard();
      if (g.doorOpen() && !g.nearDoor(1.0)) g.closeDoor(true);
      g.lockDoor(true);                              // 02:30부터 잠긴 채 — 불이 꺼질 때 풀림
    },
    exit(g) { g.lockDoor(false); g.hush(false); },
    *script(g) {
      const L = g.local;
      const o0 = g.ev.clipOpen;
      g.objective('수칙지 확인 (Q)', g.A('clipboard'));
      yield g.until(() => g.ev.clipOpen > o0 || g.clipOpen());
      // 여덟째 줄을 다 읽게: 플레이어가 수칙지를 닫을 때까지 (최소 READ_MIN초, 최대 READ_MAX초)
      const t0 = g.state.t;
      yield g.until(() => { const d = g.state.t - t0; return d >= READ_MAX || (d >= READ_MIN && !g.clipOpen()); });
      if (g.clipOpen()) g.closeClip();
      g.objective(null);
      g.setControl(false);
      g.log('end read');
      yield 0.8;
      // 소등 직전: 역무실 모니터가 저절로 CH3 — 승강장의 손님이 카메라 앞에서 정면으로 서 있다
      yield* g.monitorCut(3, CUT_SEC);
      // 불이 스스로 꺼진다 (딸깍 — 아무도 없는 스위치). 손님은 이제 승강장에 없다(CH3를 다시 봐도 비어 있음)
      g.guestHold(true);
      g.audio.play('switch', { pos: g.A('officeSwitch'), volume: 0.7 });
      g.setOfficeLight(false); g.setEndDark(true); g.setFlashlight(false, true);
      g.hush(true, 0.3, 0.12);                       // 무음 3초: 환경음 바닥만 남김
      L.dark = true; L.darkT = g.state.t;
      g.log('end dark');
      g.lockDoor(false);
      g.setControl(true);                            // 고를 수 있게(문까지 걸어가 E)
      g.run(endDoorWatch, 'beat', L);
      const out = g.A('officeDoorOut'), voice = out.clone(); voice.y += 1.5;
      const near = g.vec(KNOCK_NEAR), behind = g.vec(BEHIND_DOOR);
      const hold = s => g.until(() => L.opened, s);
      yield hold(END_T.hush); if (L.opened) return;
      g.audio.play('knock', { pos: out, volume: 0.8 }); g.captionAt('똑똑똑', out, 1400);
      yield hold(END_T.call1); if (L.opened) return;
      yield g.say(SCRIPT.knock3, { pos: voice });            // 하나
      yield hold(END_T.gap1); if (L.opened) return;
      g.audio.play('knock', { pos: near, volume: 1.0 }); g.captionAt('똑똑똑 — 바로 문 앞에서', near, 1600);
      yield hold(END_T.call2); if (L.opened) return;
      yield g.say(SCRIPT.knock4, { pos: near });             // 둘
      yield hold(END_T.gap2); if (L.opened) return;
      // 셋: 노크 없이, 문 바로 뒤에서 아주 조용히 — 선임(김정수)의 목소리
      yield g.say(SCRIPT.knock5, { pos: behind, volume: 0.9, where: WHERE_BEHIND });
      if (L.opened) return;
      L.third = true; L.thirdT = g.state.t;
      g.log('end choose');
      yield hold(END_T.choose); if (L.opened) return;
      // 열지 않았다: 아래 승강장으로, 막차 이후의 열차가 들어온다 (2장 훅 — 수칙 7)
      L.closed = true;
      g.setControl(false);
      g.lockDoor(true);
      g.sfx('trainFar');
      g.captionAt('아래 승강장으로 열차가 들어온다', g.A('stairsVoice'), 4200);
      g.log('end train');
      yield END_T.train;
      g.ui.fadeBlack(true, 700);
      yield 0.7 + END_T.dark;
      g.next();
    },
    onInteract(g, id) {   // 불이 꺼진 뒤: 스위치는 듣지 않는다
      const L = g.local;
      if (!L.dark || id !== 'lightSwitch') return false;
      g.audio.play('switch', { pos: g.A('officeSwitch') });
      g.captionAt('딸깍 — 불이 들어오지 않는다', g.A('officeSwitch'), 1800);
      return true;
    },
    onRadio(g) { return !!g.local.dark; },          // 무전도 먹통(잡음만, 관제 응답 없음)
  },

  end: {
    id: 'end', clock: CLOCK.end, objective: null, noRadio: true,
    enter(g) { g.finish(); },
  },
};
