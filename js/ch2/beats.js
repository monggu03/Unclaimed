// 인수인계 / Unclaimed — 2장 「회송」 비트 (03:15 ~ 03:44). chapter.beats로 game에 들어감(js/ch2/index.js)
// 비트 표: docs/CH2.md §5. 판정 수치: data.js RULES(§6). 장치(문·연결문·반사·열차)는 rig.js가 g에 더한 함수로 부른다.
//   b0315 승차 → b0317 수칙지 → b0322 새터말 → b0326 불 꺼진 칸 → b0331 안골 → b0336 세나루 철교 → end 빈터   (+ 조기 엔딩 leave)
// 형식은 1장 beats.js와 같다: { enter(g), *script(g), update(g, dt), exit(g), onRadio(g), onInteract(g, id), jumpPos, objective }
// 공포 원칙: 손님은 움직이는 순간 0초(옮기는 건 g.visAny가 거짓일 때나 깜빡임 속). 큰 사건 직전 0.7초 무음. 점프스케어는 b0336 돌아봄 하나.
//
// 정차역 비트(b0322 새터말·b0331 안골·end 빈터)는 열차가 '실제로 멈춘 뒤' 시작한다(수정 1라운드). 감속은 앞 비트 끝(arriveAt)에서:
//   앞 비트 … 다음 역 방송 → 감속(brake, 할 일 '다음 역까지' 그대로) → 멈춤 '(열차가 멈춘다)' → 다음 비트(시계·할 일·연결문 안내가 이때 바뀜, 체크포인트)
// 달리는 동안 할 일은 '다음 역까지'(연결문 쪽 45초 힌트 발소리 없음 — 수칙 6과 부딪힘). 연결문 프롬프트는 '연결문 (운행 중)'(rig.label).
import { SCRIPT, CLOCK, BEATS as ORDER, ANCHORS as AN, RULES, PHONE, ENDCARD, ENDCARD_LEAVE, REDPEN_OVER, TRAIN } from './data.js';
import { RULEBOOK as RULEBOOK1, JOURNAL } from '../ch1/data.js';

const EAST = -Math.PI / 2, NORTH = Math.PI, SOUTH = 0;
const BI = id => ORDER.indexOf(id);
const aisle = x => [x, TRAIN.floorY, TRAIN.z.aisle];
const SEAT_Y = RULES.seat.headY;                       // 좌석 판정점(머리 높이) y −5.0
const seatHead = (g, a) => { const p = typeof a === 'string' ? g.A(a) : g.vec(a); return g.vec([p.x, SEAT_Y, p.z]); };
const DECIDED = ['seated', 'faceless', 'guest'];       // 위반 수 기준으로 정해지는 것(§6)
const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
// 할 일 문구
const OBJ_RIDE = '다음 역까지 (정차하면 앞 칸으로)';   // 달리는 동안: 앞(+x) 방향은 터널에 들 때 앞쪽 연결문이 덜컹이는 소리로
const OBJ_CROSS = '다음 칸으로 (연결문 [E] 꾹)';      // 정차한 뒤에만
const OBJ_PLACE = '휴대폰 두기 [E]';                    // 프롬프트 '휴대폰 두기'와 같은 말
// 안골의 남자: 얼굴 없는 남자 체형(props faceless { build:'man' }) — 앉으면 seated { faceless, build:'man' }
const DOORMAN_FIG = { build: 'man' };
const DOORMAN_SEAT_FIG = { faceless: true, seat: 'train', build: 'man' };

// 게임오버: 1장 근무일지의 앞사람들 아래 김지우
export const overInfo = () => ({ names: JOURNAL.redNames.map(n => ({ name: n.name, red: true, date: n.date })), self: JOURNAL.self });

// ── 공통 ──
// 안내방송: 늘어진 차임 → 방송(자막 [방송]). 손님 방송도 같은 틀
function* pa(g, line, o) { g.sfx('paChime', { volume: 0.8 }); yield 1.0; yield g.say(line, o); }
// 출입문 차임: 위반 1+면 둘째 음이 반음 틀어짐(소리 모듈) — 소리 자막도
function doorChime(g) { g.sfx('doorChime'); if (g.state.violations >= 1) g.caption('차임이 어긋나게 울린다', 2200); }
// 다음 역에 섬: 감속(brake) → 실제로 멈추면 소리 자막 '(열차가 멈춘다)'. 시계·할 일·연결문 안내는 이 뒤(다음 비트)에 바뀐다
function* arriveAt(g, key) {
  g.arrive(key); g.sfx('brake', { volume: 0.8 });
  yield g.until(() => g.stopped(), RULES.stopWait);
  g.sfx('brake', { volume: 0.35 });
  g.caption('열차가 멈춘다', 1600);
  g.log('stopped', key);
}
// 앞쪽 연결문이 덜컹(터널에 들며 바람에) — 어느 쪽이 앞인지, 그리고 시선을 칸 길이 방향(양쪽 창이 다 보임)으로
function frontRattle(g, anchor = 'gang32') {
  const a = g.A(anchor), p = g.vec([a.x, TRAIN.floorY + 1.1, a.z]);
  g.audio.play('door', { pos: p, lock: true, volume: 0.45 });
  g.run(function* () { yield 0.32; g.audio.play('door', { pos: p, lock: true, volume: 0.35 }); });
  g.captionAt('앞쪽 연결문이 덜컹인다', p, 1800);
  g.log('front rattle', anchor);
}
// 할 일 힌트(game의 45초 힌트와 같은 모양을 지금 바로): 메모가 한 번 깜빡 + 종이 소리 + 목표 쪽 작은 발소리(최대 4m 앞) [+ 토스트]
function hintToward(g, target, toast) {
  const ob = g.state.objective;
  if (ob) { g.ui.objective(null); g.run(function* () { yield 0.35; if (g.state.objective === ob) g.ui.objective(ob); }); }
  g.sfx('paper', { volume: 0.7 });
  const p = g.player.pos, t = g.vec(target), dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz);
  if (d > 1.5) {
    const k = Math.min(1, 4.0 / d), st = g.vec([p.x + dx * k, p.y, p.z + dz * k]);
    g.sfx('stepOther', { pos: st, volume: 0.55 }); g.captionAt('발소리', st, 1300);
  }
  if (toast) g.ui.toast(toast, 3400);
  g.log('hint now', ob);
}
// 탑승: 들고 온 1장 수칙지 7번('막차 이후 들어오는 열차에는 절대 타지 마시오')에 빨간 줄 엿보기 — 위반 수는 그대로
// ui.ruleBroken(n)은 지금 장 수칙지(useChapter)의 줄을 그리므로, 그 한 번만 1장 수칙지로 바꿔 끼웠다가 되돌린다(장 번호는 그대로)
function peekCh1Seven(g) {
  const ui = g.ui, line = RULEBOOK1.lines.find(l => l.n === 7), n = g.chapter.id;
  const swap = typeof ui.useChapter === 'function';
  try {
    if (swap) ui.useChapter({ RULEBOOK: RULEBOOK1 }, { n });
    ui.ruleBroken(7, { rulebook: RULEBOOK1, line, self: true });
  } catch (e) { console.error('[ch2] ruleBroken', e); }
  finally { if (swap) ui.useChapter({ RULEBOOK: g.data.RULEBOOK }, { n }); }
  if (g.clipOpen()) g.refreshClipboard();
  g.log('peek ch1 seven');
}
// 비춰서 위반한 좌석 → 그 자리에 실제로 앉은 것이 정해짐(안 보일 때). 그 뒤 이 자리도 수칙 1 대상
function decideSeat(g, name, pos, yaw, from) {
  const kind = DECIDED[Math.min(2, g.state.violations)];
  const head = g.vec([pos.x, SEAT_Y, pos.z]);
  g.run(function* () {
    yield g.until(() => !g.visAny(head));
    if (from) g.remove(from);
    const s = g.place(name, kind, [pos.x, TRAIN.floorY, pos.z], { yaw, persist: true, pose: kind === 'guest' ? 'stoop' : undefined, figOpts: kind === 'seated' ? { faceless: true, seat: 'train' } : undefined });
    s.decided = true;
    if (kind === 'seated' && s.obj.userData.setPose) s.obj.userData.setPose('train');   // 원점 = 좌석 한가운데 바닥
    g.log('seat decided', name, kind);
    watchSeat(g, name);
  }, 'persist');
}
// 수칙 1: 좌석에 앉은 것(덩어리·정해진 승객·안골의 남자)을 비추면 0.4초 경고 → 2.0초 위반(6m)
function watchSeat(g, name, o = {}) {
  if (!g.slot(name)) return;
  g.watchLit('seat:' + name, {
    target: () => { const s = g.slot(name); return s ? g.vec([s.obj.position.x, SEAT_Y + (o.dy || 0), s.obj.position.z]) : null; },
    rule: 1, once: 'seat1:' + name, warnAt: RULES.seat.warn, violateAt: RULES.seat.violate, maxDist: RULES.seat.maxDist, radius: RULES.seat.radius,
    onWarn: () => { const s = g.slot(name); if (s && s.kind === 'blob') s.obj.scale.setScalar(1.15); if (o.onWarn) o.onWarn(); },
    onViolate: o.onViolate,
  });
}
// 빈자리(반사 승객이 앉은 자리) — 수칙 1: 비추는 동안 방석이 꺼짐(world.cushion(pos, k), k 0..1 = scale.y 1→0.7) + 경고 때 cushion 소리
// at = 앵커 이름 또는 [x, y, z]. when()이 거짓이면 판정 안 함(예: 휴대폰을 둘 자리를 조준하는 동안)
function watchEmptySeat(g, key, at, when) {
  const head = () => seatHead(g, at);
  const w = g.world;
  let lastK = 0;
  const cushion = k => { k = Math.max(0, Math.min(1, k)); if (Math.abs(k - lastK) < 0.02 && !(k === 0 && lastK > 0)) return; lastK = k; if (typeof w.cushion === 'function') { try { w.cushion(head(), k); } catch (e) { /* */ } } };
  return g.watchLit('empty:' + key, {
    target: () => (when && !when() ? null : head()),
    rule: 1, once: 'seat1:' + key, warnAt: RULES.seat.warn, violateAt: RULES.seat.violate, maxDist: RULES.seat.maxDist, radius: RULES.seat.radius,
    onTick: acc => cushion(acc / RULES.seat.warn),      // 비추는 만큼 꺼지고, 거두면 천천히 돌아옴
    onWarn: () => {
      const p = head();
      g.sfx('cushion', { pos: p }); g.captionAt('빈자리가 꺼진다', p, 1400);
      cushion(1);
    },
    onViolate: () => { const p = typeof at === 'string' ? g.A(at) : g.vec(at); decideSeat(g, 'seat:' + key, p, p.z < TRAIN.z.aisle ? NORTH : SOUTH, key); const m = g.mwatchOf && g.mwatchOf('win:' + key); if (m) m.fired = true; },
  });
}
// 수칙 2: 불 켜진 칸, 창에 비친 승객(가상 위치)을 손전등으로 0.4초 → 고개를 돌림 + fog, 2.0초 → 위반 → 실제 좌석으로 정해짐
// (rig.mirrorLit: 그 면 유리를 손전등 가운데가 실제로 맞히는 동안만)
// 같은 승객의 빈자리(수칙 1)와 창(수칙 2)을 한 손전등이 같이 비추면 — 위반은 행동 하나에 하나: 먼저 찬 쪽만(나머지는 꺼 둠)
function watchWindow(g, key, targets, when, onViolate) {
  g.mwatch('win:' + key, {
    target: targets, rule: 2, once: 'win2:' + key,
    when: () => !!g.flags.rulesRead && g.state.beat !== 'b0336' && (!when || when()),
    onWarn: who => {
      g.sfx('fog', { volume: 0.7 }); g.captionAt('유리에 김이 서린다', null, 1200);
      const o = who && who.obj; const f = o && o.userData.face;
      if (f && f.rotation) {                                            // 반사 속 승객이 고개를 돌려 지우를 봄(가상의 지우 쪽)
        const side = g.player.pos.z < TRAIN.z.aisle ? 'S' : 'N', mp = g.mirrorPos(g.player.pos, side === 'S' ? 'N' : 'S');
        const want = g.yawTo(mp.x - o.position.x, mp.z - o.position.z) - o.rotation.y;
        f.rotation.y = Math.max(-1.1, Math.min(1.1, Math.atan2(Math.sin(want), Math.cos(want))));
      }
    },
    onViolate: who => { const w = g.watchOf && g.watchOf('empty:' + key); if (w) w.fired = true; if (onViolate) onViolate(who); },
    linked: () => { const w = g.watchOf && g.watchOf('empty:' + key); return !!(w && w.fired); },
    defer: () => { const w = g.watchOf && g.watchOf('empty:' + key); return !!(w && !w.fired && w.value > 0.5); },   // 빈자리 자체를 비추는 중이면 수칙 1이 더 구체적
  });
}
// 반사 전용 인물(slot) — 안 보일 때만 놓음. at = 앵커 이름 또는 [x, y, z]
function placeReflection(g, name, kind, at, yaw, pose, figOpts) {
  if (g.slot(name)) return g.slot(name);
  const s = g.place(name, kind, typeof at === 'string' ? g.A(at) : at, { yaw, pose, figOpts });
  if (pose && s.obj.userData.setPose) s.obj.userData.setPose(pose);
  g.mirrorOnly(s.obj);
  return s;
}
const headOf = (g, name, hy) => { const s = g.slot(name); return s ? g.headOfObj(s.obj, hy) : null; };

// ── b0317 창에 비친 아버지: 터널에 들어 창이 거울이 되면, '창에 비친 자리'가 화면에 들어오는 때(rig.windowSeat) 객실등 깜빡 → 그 사이 그 자리에.
// 남자가 앉았던 자리(fatherC3)가 보이면 그 자리, 아니면 지금 보이는 다른 자리. revealMax초 동안 창을 안 보면 원래 자리에 깜빡임과 함께.
function* revealFather(g, L) {
  const R = RULES.ride, t0 = g.state.t, home = g.A('fatherC3');
  let pick = null;
  while (!pick && g.state.t - t0 < R.revealMax) {
    if (g.car() === 'c3' && !g.clipOpen() && !g.phoneIsOpen()) pick = g.windowSeat('c3', home);
    if (!pick) yield R.revealPoll;
  }
  const how = pick ? (pick.prefer ? 'home' : 'seen') : 'timeout';
  if (!pick) pick = { x: home.x, z: home.z };
  g.blink(['c3'], 0.3);
  yield 0.1;                                               // 객실등이 꺼진 사이(반사 세기 0)에 앉힘
  const yaw = pick.z < TRAIN.z.aisle ? NORTH : SOUTH;
  const at = [pick.x, TRAIN.floorY, pick.z];
  placeReflection(g, 'fatherC3', 'senior', at, yaw, 'seated');
  L.fatherSeat = at; L.fatherT = g.state.t;
  g.log('fatherC3', +pick.x.toFixed(2), +pick.z.toFixed(2), how);
  // 처음 창에서 볼 때: decide 틱 + 0.7초 환경음 낮춤(아무 일도 안 일어남 — 손전등이 닿지 않는 곳)
  g.onSeenInWindow('fatherC3', () => headOf(g, 'fatherC3', 1.0), () => {
    L.seenT = g.state.t;
    g.sfx('decide', { volume: 0.8 }); g.hush(true, 0.1, 0.3);
    g.run(function* () { yield 0.7; g.hush(false); });
  });
  watchWindow(g, 'fatherC3', () => { const s = g.slot('fatherC3'); return s ? [{ p: headOf(g, 'fatherC3', 1.0), obj: s.obj }] : []; },
    () => g.car() === 'c3', () => decideSeat(g, 'seat:fatherC3', g.vec(at), yaw, 'fatherC3'));
}

// ── 정차역: 건너편 칸으로 건널 때까지 기다리고(40초마다 closeWarn), 건너고 6초 뒤 closeWarn + 차임 → 3초 뒤 닫힘 ──
// 닫히는 순간 문간 상자 안이면 튕김 + 수칙 3(정차마다 한 번). 새터말에서 어기면 다음 닫힘에 아무도 없는데 한 번 더 튕김
// 출입문이 닫히면 열어 둔 연결문도 닫힘(통로에 서 있으면 비킨 뒤) — 열어 둔 채 출발해 달리는 중에 수칙 4·6 없이 오가지 않게
function* stopDoors(g, o) {
  const L = g.local;
  L.doorsOpen = true;
  g.run(function* () {                                  // 문턱 밖으로는 못 나감 — 붙어 서면 한 번 '…내릴 데가 아니다.'
    while (L.doorsOpen) {
      if (!L.exitToast && g.atThreshold()) { L.exitToast = true; g.ui.toast('…내릴 데가 아니다.', 2200); }
      yield;
    }
  });
  let ghost = false;
  for (;;) {
    // 건널 때까지
    while (g.car() !== o.target) {
      const ok = yield g.until(() => g.car() === o.target, RULES.closeWarnEvery);
      if (!ok) { doorChime(g); yield g.say(SCRIPT.closeWarn); }
    }
    if (!L.crossedT) { L.crossedT = g.state.t; g.log('crossed', o.target); }
    g.run(function* () { yield g.until(() => !g.inGap(o.gang, 1.2)); if (g.car() === o.target) g.gangClose(o.gang); });   // 건넌 뒤 연결문은 저절로 닫힘
    const stay = yield g.until(() => g.car() !== o.target, RULES.crossCloseDelay);
    if (stay) continue;                                  // 도로 건너감 → 다시 기다림
    // 닫기: 차임 + closeWarn → 3초
    for (;;) {
      doorChime(g); g.say(SCRIPT.closeWarn);
      yield RULES.doorBox.warnBefore;
      const box = g.inDoorBox();
      if (box || ghost) {
        g.bounceDoors(); g.sfx('doorBounce', { pos: g.vec([(box ? (box.x0 + box.x1) / 2 : g.player.pos.x), TRAIN.floorY + 1, box ? (box.z0 + box.z1) / 2 : TRAIN.z.aisle]) });
        g.caption('문이 닫히다 다시 열린다', 1800);
        g.log('door bounce', o.stop, box ? 'player' : 'ghost');
        if (box) {
          const v = g.violateOnce('door3:' + o.stop, 3);
          if (v && o.onViolate) o.onViolate();
          if (v && o.ghost) ghost = true;               // 보이지 않는 것이 탐(새터말)
        } else ghost = false;
        yield 3.0;
        continue;
      }
      break;
    }
    g.closeDoors(); g.sfx('doorClose'); g.caption('문이 닫힌다', 1400);
    L.doorsOpen = false;
    for (const id of ['g32', 'g21']) {
      if (!g.gangIsOpen(id)) continue;
      g.run(function* () { yield g.until(() => !g.inGap(id, 0.2)); g.gangClose(id); g.log('gang auto close', id); }, 'persist');
    }
    g.log('doors closed', o.stop);
    break;
  }
}

// ── 03:36 사건: 휴대폰을 둠 → '1'이 꺼짐(E로 닫을 때까지) → 0.7초 무음 → 깜빡 → 5번이 가짜로 + 손전등이 떨리다 죽음 → 뒤에서 세 번 부름 ──
// 사건 동안: 환경음(철교 열차 소리) hush, 부르는 목소리 크게(RULES.behind.voice). 지움은 둘째 부름부터(손전등을 켠 채 창을 보던 사람도 뒤에 선 것을 먼저 봄)
const BEHIND = [['behind1', 'facing', 'behind1'], ['behind2', 'facing', 'behind2'], ['behind3', 'stoop', 'behind3']];
function* climax(g) {
  const L = g.local, E = g.event, P = RULES.phoneRead;
  g.objective(null);
  g.unwatch('empty:fatherC1');                         // 사건 동안은 수칙 5가 뒤의 줄(좌석·창 판정 쉼)
  g.flags.phone = 'placed'; g.syncProps();
  g.sfx('paper', { volume: 0.3 });
  // 휴대폰을 두는 순간 창(북쪽) 쪽으로 부드럽게 돌려세움 — 들어오는 쪽(서쪽)에서 비스듬히 두어도 '뒤'가 늘 등 뒤에 오게
  // 서는 자리도 climaxStand로 부드럽게 옮김: 창 속 '뒤에 선 것'(behind1~3)은 이 자리 기준으로 맞춰 둔 앵커라, ±0.2m를 벗어나면 기둥·지우 반사에 가림
  const st = g.A('climaxStand');
  L.face = { t0: g.state.t, y0: g.player.yaw, p0: g.player.pitch, dy: wrapA(NORTH - g.player.yaw), p1: -0.12,
             x0: g.player.pos.x, z0: g.player.pos.z, x1: st.x, z1: st.z };
  // '1'이 꺼지는 휴대폰: 스스로 닫히지 않음 — E로 닫고(UI가 '1'이 꺼지는 걸 다 보여 준 뒤 닫음), 닫혀야 사건. 오래 안 닫으면 할 일 '휴대폰 닫기 [E]'
  g.phoneRead(PHONE, { time: CLOCK.b0336, ms: P.ms });
  L.readT = g.state.t;
  yield g.until(() => {
    if (!L.closeHint && !g.phoneClosing() && !g.phoneReadDone() && g.state.t - L.readT >= P.closeHint) { L.closeHint = true; g.objective('휴대폰 닫기 [E]'); }
    return g.phoneReadDone();
  });
  if (L.closeHint) g.objective(null);
  g.log('phone closed', +(g.state.t - L.readT).toFixed(2));
  g.audio.silence(0.7); yield 0.7;                     // 큰 사건 직전 무음
  g.blink([g.car()], 0.2);                             // 객실등 0.2초 깜빡
  g.guestHold(true);                                   // 손님은 이제 '뒤에 선 것'(반사 전용 같은 모습)
  g.flags.fake5 = true; g.refreshClipboard(); g.sfx('paper', { volume: 0.7 });
  g.flashOut();                                        // 손전등이 떨리다 2.5초 죽음 — 창을 비추던 사람도 창 속의 그것을 봄
  g.hush(true, 0.4);                                   // 철교 열차 소리를 가라앉힘('…지우야'가 묻히지 않게)
  g.log('fake5');
  for (let i = 0; i < 3; i++) {
    if (i > 0) { if (!E.on) return; g.blink([g.car()], 0.2); }
    yield 0.1;                                         // 깜빡임(객실등이 꺼져 반사 세기 0) 한가운데에서 옮김
    if (i > 0 && !E.on) return;
    const [a, pose, line] = BEHIND[i];
    g.behindAt(a, pose); L.call = i + 1; L.at = a;
    g.resetGlassHit('N');                              // 지움은 부를 때마다 0부터(비추던 중이어도 같은 틱에 지워지지 않게)
    if (i === 0) { yield 0.15; E.on = true; L.evT = g.state.t; L.turnT = 0; L.yaw0 = g.player.yaw; g.resetGlassHit('N'); }
    const hp = g.A(a); hp.y += pose === 'stoop' ? 1.58 : 1.78;   // 머리 높이(props STOOP_HEAD)
    const ln = i === 2 && g.flags.opened ? SCRIPT.behind3Opened : SCRIPT[line];
    g.say(ln, { pos: hp, volume: RULES.behind.voice });
    if (i === 0) { g.objective('수칙지 확인 (Q)', null); g.sfx('breath', { pos: hp, volume: 0.6 }); }
    g.log('behind', i + 1);
    if (i < 2) yield g.until(() => !E.on, RULES.behind.gap);
  }
  L.thirdT = g.state.t;
  const done = yield g.until(() => !E.on, RULES.behind.afterThird);
  if (done || !E.on) return;
  // 못 지움: 수칙 5 위반(+1) — 깜빡임에 손님은 위반 단계 자리로, 사건 끝
  E.on = false; L.failed = true;
  g.behindAt(null); g.remove('fatherC1');
  g.guestHold(false);
  g.objective(null);
  g.hush(false);
  g.log('behind fail');
  g.violate(5);
  L.over = true;
}
function climaxUpdate(g, dt) {
  const L = g.local, E = g.event;
  if (g.state.mode !== 'play') return;
  // 휴대폰을 둔 순간: faceSec초에 걸쳐 창 쪽으로(마우스보다 우선)
  if (L.face) {
    const k = Math.min(1, (g.state.t - L.face.t0) / RULES.phoneRead.faceSec), e = k * k * (3 - 2 * k);
    g.player.yaw = L.face.y0 + L.face.dy * e;
    g.player.pitch = L.face.p0 + (L.face.p1 - L.face.p0) * e;
    if (L.face.x1 != null) { g.player.pos.x = L.face.x0 + (L.face.x1 - L.face.x0) * e; g.player.pos.z = L.face.z0 + (L.face.z1 - L.face.z0) * e; }
    if (k >= 1) L.face = null;
  }
  if (!E.on) return;
  // 돌아봄: 사건이 켜질 때 보던 방향에서 turnFrom°를 넘게 돌았고, 카메라 수평 방향이 '뒤에 선 것'의 실제 자리 쪽 ±turnDeg° 안을 turnHold초
  // (처음 grace초는 봐줌) → 즉시 게임오버. 서쪽에서 비스듬히 휴대폰을 두고 가만히 있으면 죽지 않게
  const a = g.A(L.at), p = g.player.pos, dx = a.x - p.x, dz = a.z - p.z, d = Math.hypot(dx, dz) || 1;
  const fx = -Math.sin(g.player.yaw), fz = -Math.cos(g.player.yaw);
  const ang = Math.acos(Math.max(-1, Math.min(1, (fx * dx + fz * dz) / d))) * 180 / Math.PI;
  const turned = Math.abs(wrapA(g.player.yaw - (L.yaw0 != null ? L.yaw0 : g.player.yaw))) * 180 / Math.PI;
  if (g.state.t - L.evT >= RULES.behind.grace && ang <= RULES.behind.turnDeg && turned >= RULES.behind.turnFrom) L.turnT += dt; else L.turnT = 0;
  if (L.turnT >= RULES.behind.turnHold) {
    E.on = false; L.turned = true;
    g.behindAt(null);
    const at = [p.x + fx * 0.5, p.y, p.z + fz * 0.5];        // 돌아본 자리 0.5m 앞에 손님 얼굴(이 장의 단 하나의 점프스케어)
    g.log('turned', +ang.toFixed(1), +turned.toFixed(1));
    g.fatal(5, { at, pose: 'stoop', redpen: REDPEN_OVER, pre: 0.1 });
    return;
  }
  // 지움: 둘째 부름부터, 북쪽 창을 eraseHold초 이어서 비춤 → 섬광, 반사가 하얗게 지워짐(손님도, 아버지도) → 0.7초 무음 → 사건 끝
  if ((L.call || 0) >= RULES.behind.eraseFrom && g.glassHitT('N') >= RULES.behind.eraseHold && g.mirrorBase('N') > 0.5) {
    E.on = false; L.erased = true;
    g.behindAt(null); g.remove('fatherC1');
    g.objective(null);
    g.audio.silence(0.7);
    g.log('erased', L.call);
    g.run(function* () { yield 0.7; g.guestHold(false); g.hush(false); });
  }
}

// 안골의 남자: 역과 같이 미끄러져 들어와 섬(역 그룹이 아직 안 보이면 같이 숨김). 스스로 들어오지 않는다
function ensureDoorman(g) {
  if (g.flags.doormanIn) return null;
  const s0 = g.slot('doorman'); if (s0) return s0;
  const dm = g.A('doorman'), off = g.stopOffset('angol');
  const s = g.place('doorman', 'faceless', [dm.x + (off != null ? off : 200), dm.y, dm.z], { yaw: SOUTH, figOpts: DOORMAN_FIG });
  s.obj.visible = off != null;
  return s;
}
function followDoorman(g, until) {
  const dm = g.A('doorman');
  g.run(function* () {
    while (!until()) {
      const d = g.slot('doorman'), o = g.stopOffset('angol');
      if (d) { d.obj.visible = o != null; if (o != null) d.obj.position.x = dm.x + o; }
      yield;
    }
  });
}
// 통로 덩어리가 정해질 때(바닥에 앉은 사람 / 웅크린 손님) 자세 — 체크포인트로 되돌려도 남게 slot.pose에도
const aisleDecided = g => kind => {
  const s = g.slot('aisleBlob'); if (!s) return;
  const pose = kind === 'guest' ? 'stoop' : kind === 'seated' ? 'floor' : null;
  if (pose) { s.pose = pose; if (s.obj.userData.setPose) s.obj.userData.setPose(pose); }
};

// ── 비트 공통 ── 비트가 바뀔 때마다: 반사 감시 비움 + 남아 있는 좌석 것들의 수칙 1을 다시 검(once라 한 번 어긴 자리는 안 침)
export function beforeEnter(g, id) {
  g.beatReset();
  for (const n of ['seatBlobA', 'seatBlobB', 'seatBlobC']) if (g.slot(n)) watchSeat(g, n, { onViolate: () => blobDecide(g, n) });
  for (const n of ['doormanSeat', 'seat:fatherC3', 'seat:crowd']) if (g.slot(n)) watchSeat(g, n);
  // 체크포인트로 되돌린 통로 덩어리: 아직이면 onDecide를 다시 붙이고, 정해졌으면 자세를 다시
  const ab = g.slot('aisleBlob');
  if (ab && !ab.decided) ab.onDecide = aisleDecided(g);
  else if (ab && ab.pose && ab.obj.userData.setPose) ab.obj.userData.setPose(ab.pose);
}
function blobDecide(g, n) {
  const s = g.slot(n); if (!s) return;
  const p = s.obj.position.clone(), yaw = s.obj.rotation.y;
  decideSeat(g, n, p, yaw, null);
}

export const BEAT_DEFS = {
  // ── 03:15 승차 ──
  b0315: {
    id: 'b0315', clock: CLOCK.b0315, objective: null, jumpPos: ['playerStart', NORTH],
    enter(g) {
      const p = g.A('playerStart'); g.setPlayer(p.x, p.z, NORTH, 0);
      g.setWalk('platform'); g.openDoors('S', 'board');
      g.syncProps();
      if (!g.slot('fatherBoard') && g.flags.phone === 'floor') {
        const s = g.place('fatherBoard', 'senior', g.A('fatherBoard'), { yaw: NORTH, pose: 'seated' });   // 창 너머 남쪽 좌석, 북쪽을 봄(뒷모습)
        if (s.obj.userData.setPose) s.obj.userData.setPose('seated');
      }
      g.setControl(false); g.fadeBlack(true, 0); g.ui.hud(false); g.ui.radio('hidden');
    },
    *script(g) {
      const L = g.local, ui = g.ui;
      g.armMirrors();                                  // 거울 등록은 검은 화면(장 카드) 동안 — 첫 컴파일 멈칫을 페이드인 앞에서 끝냄
      yield 0.6;
      if (typeof ui.chapterCard === 'function') { yield ui.chapterCard({ n: 2, title: '회송', sub: '0호선 회송 열차' }, 4800); yield 0.4; }
      ui.timeCard(CLOCK.b0315, 2400); yield 2.8;
      g.fadeBlack(false, 1400); ui.hud(true); ui.radio('idle'); g.setControl(true);
      g.objective('승강장으로', g.A('phone'));
      // 아래에서 열차가 웅웅거림(정차 공회전) — rig가 audio.train({ idle })
      yield g.until(() => g.player.pos.y < TRAIN.floorY + 0.4 && g.player.pos.z > 25.8);
      L.platT = g.state.t; g.log('on platform');
      if (g.flags.phone === 'floor') {
        g.objective('휴대폰 줍기 [E]', g.A('phone'));
        // 열린 문 앞 바닥에서 휴대폰이 한 번 떤다 — 시선을 문 쪽으로(바로 옆 창 너머에 남자의 뒷모습)
        g.sfx('phoneBuzz', { pos: g.A('phone') }); g.captionAt('승강장 바닥에서 휴대폰이 떤다', g.A('phone'), 1600);
      }
      // 승강장에 내려선 뒤 60초: 문 차임 + waitPA(문은 안 닫힘). 타지 않고 승강장에 있는 시간이 120초면 조기 엔딩
      g.run(function* () {
        let out = 0, waited = false;
        while (!g.flags.boarded) {
          if (g.player.pos.z < TRAIN.z.outS) out += g.dt;
          if (!waited && g.state.t - L.platT >= RULES.boardWait) { waited = true; doorChime(g); g.run(pa, 'beat', SCRIPT.waitPA); }
          if (out >= RULES.leaveAfter) { g.log('leave'); g.go('leave'); return; }
          yield;
        }
      });
      // 휴대폰을 주운 뒤, 창 너머 남자는 안 보는 사이 사라진다
      g.run(function* () {
        yield g.until(() => g.flags.phone !== 'floor');
        yield g.until(() => !g.slot('fatherBoard') || !g.visAny(headOf(g, 'fatherBoard', 1.0)));
        g.remove('fatherBoard'); g.log('father gone');
      });
      // 휴대폰 없이 타면 문이 안 닫힘 — 승강장 바닥에서 휴대폰이 떤다
      g.run(function* () {
        for (;;) {
          yield g.until(() => g.flags.phone !== 'floor' || g.player.pos.z > TRAIN.z.inS + 0.2);
          if (g.flags.phone !== 'floor') return;
          g.sfx('phoneBuzz', { pos: g.A('phone') }); g.captionAt('승강장 바닥에서 휴대폰이 떤다', g.A('phone'), 1600);
          yield 12;
        }
      });
      yield g.until(() => g.flags.phone !== 'floor');
      g.objective('휴대폰 돌려주기', g.A('boardDoor'));
      // 문턱을 넘음 → 1장 수칙지 7번 빨간 줄 → 2초 뒤(안쪽까지 들어오면) 문 닫힘
      yield g.until(() => g.player.pos.z > TRAIN.z.outS);
      g.flags.boarded = true; g.log('boarded');
      peekCh1Seven(g);
      yield 2.0;
      yield g.until(() => g.player.pos.z > TRAIN.z.inS + 0.35);
      g.say(SCRIPT.boardClose);
      doorChime(g);
      yield 0.6;
      g.closeDoors(); g.sfx('doorClose'); g.caption('문이 닫힌다', 1400);
      g.setWalk('train');
      g.objective(null);
      yield 1.4;
      g.next();
    },
  },

  // ── 조기 엔딩 '퇴근' (b0315에서 120초 안에 안 탐) ──
  leave: {
    id: 'leave', clock: CLOCK.b0315, objective: null, noRadio: true,
    *script(g) {
      g.setControl(false);
      g.phoneHide(true);                               // 휴대폰을 들고 있었으면 바로 내려놓음
      if (g.ui.phone && typeof g.ui.phone.isOpen === 'function' && g.ui.phone.isOpen() && typeof g.ui.phone.hide === 'function') g.ui.phone.hide(true);
      g.ui.clock(CLOCK.b0315);                         // 04:44는 시간 카드와 함께
      g.say(SCRIPT.boardClose);
      doorChime(g); yield 0.6;
      g.closeDoors(); g.sfx('doorClose'); g.caption('문이 닫힌다', 1400);
      yield 1.2;
      // 문이 닫히고 열차가 떠남(trainFar away — 승강장에서 듣는 멀어지는 열차). 화면은 그 사이 어두워짐
      g.trainSound(false);
      const c3 = TRAIN.cars.c3;
      g.sfx('trainFar', { away: true, from: { x: (c3.x0 + c3.x1) / 2, y: TRAIN.floorY + 1.2, z: TRAIN.z.aisle }, to: { x: 120, y: TRAIN.floorY + 1.2, z: TRAIN.z.aisle } });
      yield 1.5;
      g.fadeBlack(true, 2600);
      yield 4.6;
      g.ui.timeCard(CLOCK.leave, 2600); g.ui.clock(CLOCK.leave); yield 3.0;
      g.sfx('trainFar');                               // 첫차
      g.caption('아래에서 열차가 들어온다', 2400);
      yield 6.0;
      yield* g.radioLine(SCRIPT.leaveControl, 'rx');
      yield 1.5;
      g.finish({ card: ENDCARD_LEAVE, time: CLOCK.leave });
    },
  },

  // ── 03:17 수칙지 → 출발 → (터널) 창에 비친 아버지 → 새터말에 실제로 멈출 때까지 ──
  b0317: {
    id: 'b0317', clock: CLOCK.b0317, objective: '수칙지 줍기 [E]', jumpPos: [aisle(14.0), EAST],
    enter(g) { g.syncProps(); },
    *script(g) {
      const L = g.local, R = RULES.ride;
      if (!g.flags.clip2) g.objective('수칙지 줍기 [E]', g.A('clip2'));
      const c0 = g.ev.clipClose, t0 = g.state.t;
      // 수칙지를 처음 닫을 때(또는 탑승 25초 뒤) 출발
      g.run(function* () {
        yield g.until(() => (g.flags.clip2 && g.ev.clipClose > c0) || g.state.t - t0 >= RULES.departAfterBoard);
        yield 0.8;
        g.depart(); L.departT = g.state.t;
        yield 1.6;
        yield* pa(g, SCRIPT.departPA);
        // 터널로 들어서 창이 거울이 되는 때: 앞쪽 연결문이 덜컹(앞이 어느 쪽인지 + 칸 길이 방향으로 시선) → 창에 비친 자리가 보이면 남자
        yield g.until(() => !g.outsideBright(), 30);
        L.tunnelT = g.state.t;
        frontRattle(g, 'gang32');
        yield* revealFather(g, L);
        // 다음 역 방송: 출발 nextMax초 뒤, 또는 창에서 남자를 보고 afterSeen초(출발 nextMin초 넘어서)
        yield g.until(() => { const ride = g.state.t - L.departT; return ride >= R.nextMax || (L.seenT != null && ride >= R.nextMin && g.state.t - L.seenT >= R.afterSeen); });
        yield* pa(g, SCRIPT.nextSaeteo);
        yield R.arriveAfterPA;
        yield* arriveAt(g, 'saeteo');                  // 실제로 멈춘 뒤 다음 비트(03:22)
        L.go = true;
      });
      // 수칙 1: 남자가 앉은 빈자리(수칙지를 읽은 뒤, 창에 남자가 있는 동안)
      g.run(function* () {
        yield g.until(() => g.flags.rulesRead && L.fatherSeat);
        watchEmptySeat(g, 'fatherC3', L.fatherSeat, () => !!g.slot('fatherC3'));
      });
      yield g.until(() => g.flags.clip2);
      g.objective('수칙지 확인 (Q)', null);
      yield g.until(() => g.ev.clipClose > c0 && !g.clipOpen());
      g.flags.rulesRead = true;
      g.objective(OBJ_RIDE);                           // 달리는 중: 힌트 자리 없음(연결문 쪽 발소리 힌트는 수칙 6과 부딪힘)
      yield g.until(() => L.go);
      g.next();
    },
  },

  // ── 03:22 새터말 (멈춘 채로 시작) ──
  b0322: {
    id: 'b0322', clock: CLOCK.b0322, objective: null, jumpPos: [aisle(19.9), EAST],
    *script(g) {
      if (!g.stopped()) yield* arriveAt(g, 'saeteo');
      yield 0.6;
      doorChime(g); g.openDoors('S'); g.sfx('doorOpen'); g.caption('문이 열린다', 1400);
      yield 0.8;
      g.run(pa, 'beat', SCRIPT.atSaeteo);
      if (g.car() === 'c3') g.objective(OBJ_CROSS, g.A('gang32'));
      // 그 사이 3호차의 남자 반사가 사라짐(늘 한 칸 앞으로)
      g.run(function* () { yield g.until(() => !g.slot('fatherC3') || !g.mirrorVis(headOf(g, 'fatherC3', 1.0))); g.remove('fatherC3'); });   // 반사 전용 → 창에 안 비칠 때
      g.run(function* () { yield g.until(() => g.car() === 'c2'); g.objective(null); });
      yield* stopDoors(g, { stop: 'saeteo', side: 'S', target: 'c2', gang: 'g32', ghost: true });
      yield 1.5;
      g.depart();
      yield 1.0;
      g.next();
    },
  },

  // ── 03:26 불 꺼진 칸 → 안골에 실제로 멈출 때까지 ──
  // t(객실등이 꺼진 때부터): 10 손님 방송 → 5초 뒤 둘째 → 27~42 만석 4초(칸 길이 방향을 보면) → 4초 뒤 관제(선택) → 58 넘어 다음 역 방송 → 감속 → 멈춤
  b0326: {
    id: 'b0326', clock: CLOCK.b0326, objective: OBJ_RIDE, jumpPos: [aisle(24.0), EAST],
    enter(g) {
      g.flags.c2lit = true;                            // 들어서자마자 틱틱 하더니 꺼짐(스크립트)
      const blob = (n, a) => { if (!g.slot(n)) g.place(n, 'blob', g.A(a), { yaw: g.A(a).z < TRAIN.z.aisle ? NORTH : SOUTH, persist: true, figOpts: { seated: true } }); };
      blob('seatBlobA', 'seatBlobA'); blob('seatBlobB', 'seatBlobB'); blob('seatBlobC', 'seatBlobC');
      for (const n of ['seatBlobA', 'seatBlobB', 'seatBlobC']) watchSeat(g, n, { onViolate: () => blobDecide(g, n) });
      // 통로 덩어리: 비춰도 됨 → 정해짐(위반 0 우산, 1 바닥에 앉은 사람, 2 웅크린 손님).
      // 가까이(aisleMax m) 와서 빛 중심에 aisleHold초 비출 때만 — 들어서는 순간 원 가장자리에 걸려 아무도 못 보고 정해지던 것
      const C = RULES.c2;
      if (!g.slot('aisleBlob')) g.place('aisleBlob', 'blob', g.A('aisleBlob'), { yaw: EAST, persist: true, decide: ['lostItem', 'seated', 'guest'], decideMax: C.aisleMax, decideHold: C.aisleHold, onDecide: aisleDecided(g) });
      g.crowd();                                        // 4초 '만석' 인물을 미리(숨겨 둠)
    },
    *script(g) {
      const L = g.local, C = RULES.c2;
      g.objective(OBJ_RIDE);
      g.flickerZones(['c2'], 0.6); yield 0.7;
      g.flags.c2lit = false; g.log('c2 dark');
      L.t0 = g.state.t;
      const at = sec => g.until(() => g.state.t - L.t0 >= sec);
      // 손님 방송: 차임 → fakeCall1(레이저 자막) → fake2Gap초 뒤 둘째
      g.run(function* () {
        yield at(C.fake1 - 1);
        g.sfx('paChime', { volume: 0.8, clean: true }); yield 1.0;   // 손님 방송: 차임부터 히스 없이 지나치게 깨끗하게
        L.fakeT = g.state.t; g.log('fakeCall1');
        yield g.say(SCRIPT.fakeCall1);
        yield C.fake2Gap;
        yield g.say(SCRIPT.fakeCall2);
        L.fakeDone = g.state.t;
      });
      // 만석 4초: 손님 방송이 끝난 뒤, 칸 길이 방향(또는 창)을 보고 있어 불이 켜지면 창 속 승객들이 화면에 들어올 때(늦어도 flashMax)
      g.run(function* () {
        yield at(C.flashMin);
        yield g.until(() => L.fakeDone != null || g.state.t - L.t0 >= C.flashMax);
        let poll = 0;
        yield g.until(() => {
          if (g.state.t - L.t0 >= C.flashMax) return true;
          if (g.state.t < poll) return false;
          poll = g.state.t + C.poll;
          return g.car() === 'c2' && !g.clipOpen() && g.crowdInView() >= C.crowdMin;
        });
        g.flags.c2flash = true; g.showCrowd(true); g.sfx('flicker', { volume: 0.6 }); g.log('c2 flash', +(g.state.t - L.t0).toFixed(1));
        watchWindow(g, 'crowd', () => g.crowd().map(c => ({ p: c.head(), seat: c.seat, c })),
          () => g.flags.c2flash && g.car() === 'c2',
          who => { if (who && who.seat) { who.c.hide(true); decideSeat(g, 'seat:crowd', who.seat, who.seat.yaw, null); } });   // 그 승객은 창에서 빠지고 실제 좌석에
        yield C.flashLen;
        g.flags.c2flash = false; g.sfx('flicker', { volume: 0.5 });
        yield 0.05;
        g.showCrowd(false); g.unmwatch('win:crowd'); g.log('c2 flash end');
        L.flashEnd = g.state.t;
      });
      // 관제(선택, §8.1 — 안골 문간 대사와 겹치지 않게 여기로): 만석 ctlAfter초 뒤, 손님 방송 판정(15초)이 끝난 뒤
      g.run(function* () {
        yield g.until(() => L.flashEnd != null && g.state.t - L.flashEnd >= C.ctlAfter && L.fakeT != null && g.state.t - L.fakeT > RULES.fakeCallWindow + 1);
        yield g.until(() => g.subQuiet() && !g.radio.busy, 6);
        L.ctlAsk = g.state.t;                           // 부르는 중에 R을 눌러도 대답으로(끝난 뒤에 이어 감)
        yield* g.radioLine(SCRIPT.controlCall2, 'rx');
        L.ctlSaid = true; L.ctlAsk = g.state.t;
        yield g.until(() => L.answered || g.state.t - L.ctlAsk >= C.ctlWait);
        if (L.answered) yield g.until(() => L.ctlDone, 40);
        else { yield 1.0; yield* g.radioLine(SCRIPT.controlIdle2, 'rx'); }
        L.ctlEnd = g.state.t;
      });
      yield g.until(() => L.ctlEnd != null && g.state.t - L.t0 >= C.angolAt);
      yield 1.0;
      yield* pa(g, SCRIPT.nextAngol);
      yield RULES.ride.arriveAfterPA;
      // 안골: 남자는 역과 같이 안개 너머에서 미끄러져 들어와 섬. 1호차 창에는 이미 남자가 앉아 있다(늘 한 칸 앞 — 2호차에 있는 동안 놓음)
      if (g.car() !== 'c1') placeReflection(g, 'fatherC1', 'senior', 'fatherC1', SOUTH, 'seated');
      ensureDoorman(g); followDoorman(g, () => false);
      yield* arriveAt(g, 'angol');                     // 실제로 멈춘 뒤 다음 비트(03:31)
      g.next();
    },
    // R: 관제가 부른 뒤 12초 안이면 대답(위반 아님) / 손님 방송 뒤 15초 안이면 수칙 4
    onRadio(g) {
      const L = g.local;
      if (L.ctlAsk != null && !L.answered && g.state.t - L.ctlAsk <= RULES.c2.ctlWait) { L.answered = true; g.run(controlAnswer, 'beat', L); return true; }
      if (L.fakeT == null || g.state.t - L.fakeT > RULES.fakeCallWindow) return false;
      g.log('answer fake call');
      g.violateOnce('fake4', 4);
      return true;
    },
    exit(g) { g.flags.c2flash = false; g.flags.c2lit = false; g.showCrowd(false); },
  },

  // ── 03:31 안골 (멈춘 채로 시작) ──
  b0331: {
    id: 'b0331', clock: CLOCK.b0331, objective: null, jumpPos: [aisle(37.5), EAST],
    *script(g) {
      const L = g.local;
      if (g.car() !== 'c1') placeReflection(g, 'fatherC1', 'senior', 'fatherC1', SOUTH, 'seated');
      // 2호차 문④ 바로 밖에 남자(서 있음, 얼굴이 매끈한 남자). 체크포인트·점프로 왔으면 역에 선 자리에 다시
      ensureDoorman(g); followDoorman(g, () => L.departed);
      if (!g.stopped()) yield* arriveAt(g, 'angol');
      yield 0.6;
      doorChime(g); g.openDoors('N'); g.sfx('doorOpen'); g.caption('문이 열린다', 1400);
      L.stopT = g.state.t;
      yield 0.8;
      g.run(pa, 'beat', SCRIPT.atAngol);
      if (g.car() !== 'c1') g.objective(OBJ_CROSS, g.A('gang21'));
      g.run(function* () { yield g.until(() => g.car() === 'c1'); g.objective(null); });
      g.run(function* () {
        yield 3.2;
        if (!g.slot('doorman') || L.boarded) return;
        yield g.say(SCRIPT.doorman1, { pos: headOf(g, 'doorman', 1.55) });
        yield 4.0;
        if (!g.slot('doorman') || L.boarded) return;
        yield g.say(SCRIPT.doorman2, { pos: headOf(g, 'doorman', 1.55) });
      });
      yield* stopDoors(g, { stop: 'angol', side: 'N', target: 'c1', gang: 'g21', onViolate: () => doormanBoards(g, L) });
      // 닫히면 남자가 유리 너머 "…다음 차는 언제 와요?" — 열차가 떠나며 멀어짐
      if (g.slot('doorman') && !L.boarded) g.say(SCRIPT.doormanLeft, { pos: headOf(g, 'doorman', 1.55), where: SCRIPT.doormanLeft.where });
      yield 1.5;
      L.departed = true;
      g.depart();
      g.run(function* () {                              // 남자는 승강장과 같이 −x로 흘러가다 안 보일 때 사라짐
        const x0 = g.A('doorman').x;
        for (;;) {
          const d = g.slot('doorman'); if (!d) return;
          const o = g.stopOffset('angol');
          if (o != null) d.obj.position.x = x0 + o;
          if ((o == null || o < -60) && !g.visAny(headOf(g, 'doorman', 1.55))) { g.remove('doorman'); return; }
          yield;
        }
      }, 'persist');
      yield 1.0;
      g.next();
    },
  },

  // ── 03:36 세나루 철교 → 빈터에 실제로 멈출 때까지 ──
  b0336: {
    id: 'b0336', clock: CLOCK.b0336, objective: null, jumpPos: [aisle(42.5), EAST],
    enter(g) { g.flags.phoneReady = false; },
    *script(g) {
      const L = g.local;
      yield g.until(() => g.car() === 'c1');
      // (들어설 때의 운전실 노크는 뺐다 — 시선을 북쪽 창에서 빼앗음)
      // 북쪽 창에 남자(반사 전용, 남쪽을 봄). 안 보일 때 앉힘
      g.run(function* () {
        const h = g.A('fatherC1'); h.y = SEAT_Y;
        if (!g.slot('fatherC1')) yield g.until(() => !g.mirrorVis(h));         // 반사 전용 → 창에 안 비칠 때(디버그 점프로 바로 왔을 때)
        if (!g.slot('fatherC1')) placeReflection(g, 'fatherC1', 'senior', 'fatherC1', SOUTH, 'seated');
        g.log('fatherC1');
      });
      // 수칙 1(그 빈자리) — 휴대폰을 둘 수 있게 된 뒤(phoneReady)에는 판정 안 함: 두려고 조준하는 2초가 위반이 되어 '1'을 빨간 화면이 덮던 것
      watchEmptySeat(g, 'fatherC1', 'fatherC1', () => !g.flags.phoneReady);
      yield 15.0;
      g.sceneryMode('bridge');
      yield* pa(g, SCRIPT.bridgePA);
      g.flags.phoneReady = true;
      g.objective(OBJ_PLACE, g.A('phonePlace'));
      // phoneHint초 안에 못 두면: 메모 깜빡 + 그 자리 쪽 발소리 + 토스트
      g.run(function* () {
        yield g.until(() => L.placed, RULES.phoneHint);
        if (L.placed) return;
        hintToward(g, g.A('phonePlace'), '창에 비친 그 사람 자리에 둔다');
        g.log('phone hint');
      });
      yield g.until(() => L.placed);
      yield* climax(g);
      if (L.turned || g.state.mode !== 'play') return;
      g.flags.phoneReady = false;
      yield g.until(() => !g.event.on);
      yield 6.0;
      g.sceneryMode('tunnel');                          // 철교 끝 터널
      yield 4.0;
      yield* pa(g, SCRIPT.nextBinteo);
      yield RULES.ride.arriveAfterPA;
      yield* arriveAt(g, 'binteo');                    // 실제로 멈춘 뒤 다음 비트(03:44)
      g.next();
    },
    update: climaxUpdate,
    onInteract(g, id) {
      const L = g.local;
      if (id !== 'phonePlace') return false;
      if (!g.flags.phoneReady || L.placed || g.flags.phone !== 'held') return true;
      L.placed = true; g.log('phone placed');
      return true;
    },
    exit(g) {
      g.event.on = false; g.behindAt(null); g.flags.phoneReady = false;
      g.flashOutStop(); g.hush(false);
      if (g.phoneIsOpen()) g.phoneHide(true);
    },
  },

  // ── 03:44 빈터 (멈춘 채로 시작) ──
  end: {
    id: 'end', clock: CLOCK.end, objective: null, jumpPos: ['climaxStand', NORTH],
    *script(g) {
      const L = g.local;
      if (!g.stopped()) yield* arriveAt(g, 'binteo');
      yield 0.6;
      doorChime(g); g.openDoors('S'); g.sfx('doorOpen'); g.caption('문이 열린다', 1400);
      g.allowExit(true);                                // 이번엔 문턱이 열림
      yield 0.8;
      yield* pa(g, SCRIPT.atBinteo);
      yield 0.6;
      yield g.say(SCRIPT.binteoTape);                   // 테이프가 늘어짐
      // 3초 뒤 앞 운전실 문이 저절로 철컥(잠금이 풀림 — 유혹, 수칙 7)
      g.run(function* () {
        yield 3.0;
        g.cabLock('c1', false);
        g.audio.play('door', { pos: g.A('cabDoor1'), unlock: true, volume: 0.7 }); g.captionAt('철컥', g.A('cabDoor1'), 1400);
        g.log('cab unlock');
      });
      const near = () => { const x = g.player.pos.x, c = TRAIN.cars[g.car()]; let best = null; for (const d of TRAIN.doors) { const dx = c.x0 + d; if (!best || Math.abs(dx - x) < Math.abs(best - x)) best = dx; } return g.vec([best, TRAIN.floorY, TRAIN.z.outS]); };
      g.objective('내리기', near());
      // 문턱을 넘거나(문간 바깥쪽에 붙어 서서) 내리면 암전 → 끝 카드
      L.thrT = 0;
      yield g.until(() => {
        if (g.player.pos.z < TRAIN.z.outS) return true;
        L.thrT = g.atThreshold() ? L.thrT + g.dt : 0;
        return L.thrT >= 0.5;
      });
      g.log('got off');
      g.setControl(false);
      g.fadeBlack(true, 900);
      yield 1.0;
      g.trainSound(false);
      yield 1.2;
      g.finish({ card: ENDCARD });
    },
  },
};

// 관제와 주고받음(b0326, R로 대답했을 때): jiwooCall2 → 2a → 2b → 1.5초 → 2c → 끊김(닫히는 '칙' 없이)
function* controlAnswer(g, L) {
  yield g.until(() => L.ctlSaid, 8);
  g.radio.busy = true;
  g.ui.radio('tx');
  yield g.say(SCRIPT.jiwooCall2);
  g.ui.radio(g.radio.held ? 'tx' : 'idle');
  yield 0.8;
  yield* g.radioLine(SCRIPT.controlReply2a, 'rx');
  yield* g.radioLine(SCRIPT.controlReply2b, 'rx');
  yield 1.5;
  g.audio.play('radioIn'); g.ui.radio('rx');
  yield g.say(SCRIPT.controlReply2c);
  g.audio.play('static', { volume: 0.6 });         // 닫히는 '칙' 없이 끊김
  g.ui.radio(g.radio.held ? 'tx' : 'idle');
  g.radio.busy = false;
  L.ctlDone = true;
}

// 안골: 닫힐 때 문간에 있었다 → "…고맙습니다." → 남자가 타서 2호차 좌석에 앉음(실제 faceless, 그 뒤 이 자리도 수칙 1 대상)
function doormanBoards(g, L) {
  L.boarded = true;
  g.say(SCRIPT.doormanNear, { pos: headOf(g, 'doorman', 1.55) });
  const seats = g.seatsOf('c2').filter(s => s.side === 'S');
  const seat = seats.reduce((a, b) => Math.abs(b.x - 36.9) < Math.abs(a.x - 36.9) ? b : a);
  g.run(function* () {
    yield 2.5;
    const sh = g.vec([seat.x, SEAT_Y, seat.z]);
    yield g.until(() => !g.visAny(headOf(g, 'doorman', 1.55)) && !g.visAny(sh));
    g.remove('doorman');
    const s = g.place('doormanSeat', 'seated', [seat.x, TRAIN.floorY, seat.z], { yaw: seat.yaw, persist: true, figOpts: DOORMAN_SEAT_FIG });
    if (s.obj.userData.setPose) s.obj.userData.setPose('train');
    g.flags.doormanIn = true;
    g.log('doorman seated');
    watchSeat(g, 'doormanSeat');
  }, 'persist');
}
