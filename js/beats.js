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
const TICKET_CANDS = ['extinguisher', 'faceless', 'guest'];
export function beforeEnter(g, id) {
  const i = ORDER.indexOf(id), i40 = ORDER.indexOf('b0040');
  if (i < i40 || id === 'end') return;
  if (!g.slot('bench')) g.place('bench', 'blob', g.A('benchBlob'), { yaw: Math.PI, persist: true, decide: BENCH_CANDS, figOpts: { seated: true } }); // 북쪽(+z)을 보고 앉음
  // 벤치: 경고를 빨리(0.4초), 위반은 늦게(2초) — 스치듯 비춘 처음 하는 사람이 억울하지 않게
  g.watchLit('bench', { target: 'bench', rule: 1, once: 'lit:bench', warnAt: 0.4, violateAt: 2.0 });
  // 00:40을 건너뛰고 들어온 경우(디버그 점프) 발권기 옆은 이미 정해진 것으로
  if (i > i40 && !g.slot('ticket')) {
    const s = g.place('ticket', TICKET_CANDS[Math.min(2, g.state.violations)], g.A('ticketBlob'), { face: g.A('ticketMachine'), persist: true });
    s.decided = true;
  }
}

// ── 00:30 선임이 나가는 길 (비트가 넘어가도 계속 걸음) ──
function* seniorLeaves(g) {
  yield 0.5;
  yield* g.walk('senior', [[3.0, 0, 4.7], [6.2, 0, 5.3]], 1.0);
  // 나가면서 습관처럼 스위치를 한 번: 딸깍 — 0.4초 어둠 — 딸깍. 02:30에 쓸 스위치 자리를 소리와 빛으로 미리 보여 줌
  const sw = g.A('officeSwitch'), sn = g.slot('senior');
  if (sn) sn.obj.rotation.y = yawTo(sw.x - sn.obj.position.x, sw.z - sn.obj.position.z);
  yield 0.35;
  g.audio.play('switch', { pos: sw }); g.blink(['office'], 0.4, true); g.caption('딸깍 — 문 옆 조명 스위치', 1500);
  yield 0.4;
  g.audio.play('switch', { pos: sw });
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

// ── 00:40 발권기 옆: CCTV(책상 모니터 포함)로는 사람, 맨눈으로는(역무실 창 너머로도) 덩어리, 비추면 정해짐 ──
// 렌더 레이어로 둘을 같은 자리에 겹쳐 둔다: 'ticket'(사람) = CCTV에만, 'ticketEye'(덩어리) = 맨눈에만.
// CCTV 2번을 한 번 확인한 뒤 14m 안에서 (모니터로도) 안 볼 때 진짜 덩어리로 바뀜 → 그때부턴 CCTV에도 덩어리.
const EYE_CHECK = 14;                      // 맨눈 확인 거리(예전 8m): 역무실 의자(12.5m)에서도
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
  const toBlob = () => { g.remove('ticketEye'); g.place('ticket', 'blob', pos, { face, persist: true, decide: TICKET_CANDS }); };
  for (;;) {
    if (!g.inCctv() && g.distTo(pos) < EYE_CHECK) {
      const h = g.head(layered ? 'ticketEye' : 'ticket');
      if (g.distTo(pos) < 9 && g.lit(h, 0.45) > 0.05) { toBlob(); g.decideNow('ticket'); return; } // 손전등이 제대로 닿으면(9m 안) 그 순간 정해짐
      if (L.cctvSeen && !g.seen(g.head('ticket'))) { toBlob(); return; }      // CCTV로 본 뒤, 안 볼 때(모니터로도) 덩어리로
      if (!layered && g.seenDirect(h) && g.distTo(pos) < 6.5) {               // (레이어 없는 렌더러) 맨눈으로 계속 보면 깜빡임으로 가림
        seenT += g.dt;
        if (seenT > 1.2) { g.blink(['concourse', 'gates'], 0.3); yield 0.12; toBlob(); return; }
      } else seenT = 0;
    } else seenT = 0;
    yield;
  }
}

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
function* stairsCalls(g, L) {
  yield 2.5;
  while (!L.done && !L.followed) {
    g.say(SCRIPT.stairsVoice, { pos: g.A('stairsVoice') });
    yield g.until(() => L.done || L.followed, 14);
  }
}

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
    g.watchLit('shadow', { target: 'shadow', rule: 1, once: 'lit:shadow' });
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
      for (const line of SCRIPT.intro) { yield g.say(line); yield 0.45; }
      g.audio.play('phoneHang'); yield 1.6;
      g.ui.timeCard('석 달 뒤', 2400); yield 3.0;
      g.ui.timeCard('솔고개역, 00:30', 2400); yield 2.9;
      g.next();
    },
    exit(g) {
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
      g.run(seniorLeaves, 'persist');
      yield g.until(() => g.ev.clipClose > c0);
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
      L.cctvSeen = true;
      if (!g.isDecided('ticket')) {
        yield g.until(() => !g.inCctv() || g.isDecided('ticket'));
        g.objective('발권기 옆 확인', g.A('ticketMachine'));
        yield g.until(() => g.isDecided('ticket'));
        yield 1.5;
        g.objective('CCTV 2번 다시 확인', g.A('officeChair'));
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
      g.watchLit('drunkFace', { target: 'drunk', reachAt: 1.0, maxDist: 7, onReach: () => { L.checked = true; } });
      g.run(function* () {
        yield g.until(() => g.distTo(g.A('gatesInside')) < 5.5 && !g.inCctv());
        yield 0.4;
        if (!g.gateOpen()) yield g.say(SCRIPT.drunkAsk, { pos: g.head('drunk') });
      });
      yield g.until(() => L.checked || g.ev.gateOpen > g0);
      if (L.checked && g.ev.gateOpen === g0) {
        yield 0.5;
        g.objective('비상게이트 열어 주기', g.A('emergencyGate'));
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
      g.audio.play('radioIn'); g.radio.rx = true; g.ui.radio('rx');
      yield 0.4;
      yield g.say(SCRIPT.fakeRadio);          // 호출부호 없음. 수신 중 R = 대답 = 수칙 4 위반
      yield 0.5;
      g.radio.rx = false; g.ui.radio(g.radio.held ? 'tx' : 'idle'); g.audio.play('radioOut', { volume: 0.6 });
      L.rxDone = true;
      const t0 = g.state.t;
      g.objective('관제에 확인 (R)', null);
      g.run(stairsCalls, 'beat', L);
      g.run(function* () { // 따라 내려가면 위반
        yield g.until(() => g.player.pos.z > FOLLOW_Z);
        L.followed = true;
        g.violateOnce('follow', 4);
      });
      yield g.until(() => L.done || g.state.t - t0 > 60);
      L.done = true;
      g.objective(null);
      yield 2.0;
      g.next();
    },
    onRadio(g) {
      const L = g.local;
      if (!L.rxDone || L.calling || L.done) return false;
      L.calling = true;
      g.run(function* () {
        g.radio.busy = true;
        g.ui.radio('tx');
        yield g.say(SCRIPT.controlCall);
        g.ui.radio(g.radio.held ? 'tx' : 'idle');
        yield 0.8;
        yield* g.radioLine(SCRIPT.controlReply, 'rx');
        g.radio.busy = false;
        L.done = true;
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
      yield 2.5;
      g.audio.silence(0.7); yield 0.7;            // 큰 사건 직전 무음
      const out = g.A('officeDoorOut'), voice = out.clone(); voice.y += 1.5;
      g.audio.play('knock', { pos: out }); g.caption('똑똑똑 — 역무실 문을 두드린다', 1400);
      L.knocking = true;
      g.run(shadowTask, 'beat', L);
      yield 1.4;
      g.say(SCRIPT.knock1, { pos: voice });
      g.objective('불 끄기 (스위치)', g.A('officeSwitch'));          // 할 일 = 행동 안내 (스위치 자리는 00:30에 선임이 보여 줌)
      g.run(function* () { yield g.until(() => !g.state.officeLight || !L.knocking); if (g.state.objective === '불 끄기 (스위치)') g.objective(null); });
      // 수칙 6: 두드리면 조명을 끄고, 멈출 때까지
      const off = yield g.until(() => !g.state.officeLight, 6.6);  // 노크부터 약 8초
      if (!off) g.violateOnce('knock6', 6);
      g.run(function* () { // 노크 중에 다시 켜면 대답한 것
        yield g.until(() => !g.state.officeLight || !L.knocking);
        if (!L.knocking) return;
        yield g.until(() => g.state.officeLight || !L.knocking);
        if (L.knocking) g.violateOnce('knock6', 6);
      });
      yield 8.0;
      g.audio.play('knock', { pos: out, volume: 0.8 }); g.caption('똑똑똑', 1800);
      yield 8.5;
      g.audio.play('knock', { pos: out }); g.caption('똑똑똑', 1400);
      yield 1.4;
      yield g.say(SCRIPT.knock2, { pos: voice });
      yield 1.2;
      L.knocking = false;                           // 노크가 멈춤
      // 수칙 2: 멈춘 뒤에는 다시 켜야 함 (10초)
      const on = yield g.until(() => g.state.officeLight, 10);
      if (!on) { g.violateOnce('dark2', 2); yield g.until(() => g.state.officeLight); }
      L.stop = true;
      g.lockDoor(false);
      g.objective(null);                            // 02:40의 '수칙지 확인'이 새 할 일로 다시 붙게
      yield 1.0;
      g.next();
    },
    exit(g) { g.lockDoor(false); },
  },

  // 7. 여덟째 줄
  b0240: {
    id: 'b0240', clock: CLOCK.b0240, objective: '수칙지 확인 (Q)', chime: true, jumpPos: ['playerStart', EAST],
    enter(g) { g.flags.fake8 = true; g.lockDoor(false); g.refreshClipboard(); },
    *script(g) {
      const o0 = g.ev.clipOpen;
      g.objective('수칙지 확인 (Q)', g.A('clipboard'));
      yield g.until(() => g.ev.clipOpen > o0 || g.clipOpen());
      yield 2.0;
      g.audio.silence(3);
      g.setEndDark(true); g.setFlashlight(false, true);
      g.objective(null);
      yield 0.4;
      g.closeClip();
      g.ui.fadeBlack(true, 900);
      yield 2.2;
      g.next();
    },
  },

  end: {
    id: 'end', clock: CLOCK.end, objective: null, noRadio: true,
    enter(g) { g.finish(); },
  },
};
