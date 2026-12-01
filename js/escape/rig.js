// 인수인계 / Unclaimed — 「막차 이후」 방탈출판(escape) 장 장치. docs/ESCAPE.md
// hunt 장치(js/hunt/rig.js — 플레이어 소리·숨기·숨 참기·던지기·그것·죽음·근무일지)를 그대로 쓰고, 그 위에 방·퍼즐·착각·갑툭튀를 얹는다.
//   그것은 평소 잠듦(autoWake 끔). 실수(틀린 비밀번호·전화 받기·두드리는 칸 열기·통로 판단 틀림·천 덮인 것 깨우기·터널에서 안 숨기)
//   → wake(): 그 방의 깨는 자리에 나타나 비명 → 멈칫 → 추격. 놓치면 수색 뒤 안 보이는 데서 사라짐(다시 잠).
// 지도 장치(world.locks·keypads·loop·storage·hoist …)와 ui.keypad·room, 소리 이름은 있을 때만 부른다.
import { rig as huntRig } from '../hunt/rig.js';

const pad2 = n => String(n).padStart(2, '0');
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
const CIRCLED = ['', '①', '②', '③', '④', '⑤', '⑥'];

export function rig(g, K) {
  const { THREE, world, ui, audio, player, state, renderer } = g;
  const D = g.data, P = D.PUZZLE, S = D.SCRIPT, IT = D.IT;
  const E = {};                      // 이 판의 방탈출 상태
  let C = null;                      // hunt 장치 속(core)
  const has = (o, k) => !!o && typeof o[k] === 'function';
  const call = (o, k, ...a) => { if (has(o, k)) { try { return o[k](...a); } catch (e) { console.error('[escape] ' + k, e); } } return undefined; };
  const P3 = p => p == null ? null : Array.isArray(p) ? { x: p[0], y: p[1], z: p[2] } : p;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const log = (...a) => g.log('[escape]', ...a);
  const posOf = o => { if (!o) return null; if (o.pos) return P3(o.pos); const m = o.mesh || o.obj || (o.isObject3D ? o : null); if (!m) return null; const b = new THREE.Box3().setFromObject(m), c = new THREE.Vector3(); b.getCenter(c); return { x: c.x, y: c.y, z: c.z }; };
  const V3 = p => { p = P3(p); return new THREE.Vector3(p.x, p.y != null ? p.y : (C ? C.floorAt(p.x, p.z) || 0 : 0), p.z); };
  const pp = () => ({ x: player.pos.x, y: player.pos.y, z: player.pos.z });

  const hooks = huntRig(g, K, {
    autoWake: false, events: false, radio: false, items: false, clock: false,
    spawn: core => { C = core; spawn(); },
    interact, label, step, onState, onBegin: begin, onReset: reset, onNoise, why, roomName, exitZone, gotList, onWin,
  });
  C = hooks.api.hunt.core;

  // ── 잠긴 문 ──
  const lockIds = new Map();   // 상호작용 id → [이름, 잠금]
  function lockFor(id) {
    if (!lockIds.size) {
      for (const [k, lk] of Object.entries(world.locks || {})) {
        const d = lk.door || lk;
        const ids = [lk.id, lk.interact, d && d.mesh && d.mesh.userData && d.mesh.userData.interact && d.mesh.userData.interact.id, 'door:' + k, k];
        for (const i of ids) if (i) lockIds.set(i, [k, lk]);
      }
    }
    return lockIds.get(id) || null;
  }
  const isLocked = k => { const lk = world.locks && world.locks[k]; return !!(lk && (typeof lk.locked === 'function' ? lk.locked() : has(lk, 'isLocked') ? lk.isLocked() : lk.locked)); };
  const setLock = (k, on) => { const lk = world.locks && world.locks[k]; if (lk) call(lk, 'setLocked', !!on); };

  // ── 깸·사라짐 ──
  function wakePoint(where) {
    const w = world.wakePoints && world.wakePoints[where];
    return P3(w && (w.pos || w)) || P3(g.A('itStart'));
  }
  function wake(where, whyKey, o = {}) {
    const m = C.mon;
    if (m.mode === 'chase') return;
    E.wakeWhy = whyKey;
    E.patrol = false; E.vanishPending = false;
    const wp = o.at || wakePoint(where);
    if (wp && (m.mode === 'dormant' || o.move !== false)) m.place(wp.x, wp.z, null, yawTo(player.pos.x - wp.x, player.pos.z - wp.z));
    m.alert(pp(), o.pause != null ? o.pause : IT.wakePause);
    log('wake', where, whyKey);
  }
  function vanish() {
    C.mon.sleep();
    E.vanishPending = false; E.patrol = false; E.wakeWhy = null;
    if (E.loopMon) E.loopMon = false;
    // 창고의 그것은 다시 천 밑으로
    const real = E.figs && E.figs.find(f => f.real);
    if (real && !E.storageAsleep) { call(real.obj.userData, 'cover'); real.obj.visible = true; E.storageAsleep = true; }
    log('vanish');
  }
  function onState(mode, prev) {
    if (mode === 'roam' && prev === 'search') E.vanishPending = true;   // 놓침 → 수색 끝 → 안 보이면 사라짐
  }

  // ── 판 준비(물건·퍼즐 정답) ──
  function spawn() {
    const rng = C.rng;
    // ① 멈춘 벽시계 = 열쇠함 번호
    const hh = P.clockHours[0] + Math.floor(rng() * (P.clockHours[1] - P.clockHours[0] + 1));
    const mm = Math.floor(rng() * (60 / P.clockMinStep)) * P.clockMinStep;
    E.clock = `${pad2(hh)}:${pad2(mm)}`; E.code = pad2(hh) + pad2(mm);
    // ② 두드리는 칸, 퓨즈는 다른 칸 물탱크
    E.knock = rng() < 0.5 ? 'A' : 'B'; E.tank = E.knock === 'A' ? 'B' : 'A';
    // ④ 진짜 자리
    E.realSlot = Math.floor(rng() * 5);
    // ⑥ 공사 일지 날짜 = 리프트 번호
    const dd = P.hoistDates[Math.floor(rng() * P.hoistDates.length)];
    const day = dd[1] + Math.floor(rng() * (dd[2] - dd[1] + 1));
    E.date = `${pad2(dd[0])}.${pad2(day)}`; E.hoistCode = pad2(dd[0]) + pad2(day);
    E.phoneAt = C.rr(P.phoneAt[0], P.phoneAt[1]);
    // 던질 것(환승통로 밖)
    const ts = C.shuffle((world.throwSpots || []).slice());
    const n = Math.min(ts.length, 6);
    for (let i = 0; i < n; i++) {
      const kind = rng() < 0.7 ? 'can' : 'bottle';
      C.addThing('throw:' + i, C.placeAt(C.makeItem(kind), ts[i].pos), D.THROWN[kind].label + ' 줍기').userData.throwKind = kind;
    }
    C.R.throwN = n;
    // 수칙 조각: 아직 못 찾은 줄만, 그 줄의 방에
    const sspots = world.scrapSpots || [];
    for (const l of D.RULEBOOK.lines) {
      if (C.store.scraps.includes(l.n)) continue;
      const s = sspots.find(x => x.id === D.SCRAP_AT[l.n]);
      if (s) C.addThing('scrap:' + l.n, C.placeAt(C.makeItem('scrap'), s.pos), '수칙 조각 줍기');
    }
    // 메모(고정)
    (world.noteSpots || []).forEach((s, i) => { if (D.NOTES[i]) C.addThing('note:' + i, C.placeAt(C.makeItem('note'), s.pos), '읽기'); });
    // ④ 창고: 천 덮인 형체 다섯(하나가 진짜)
    E.figs = [];
    const slots = (world.storage && world.storage.slots) || [];
    const seeds = C.shuffle(slots.map((_, i) => i % 2));   // 천 모양 두 가지 — 진짜도 꼭 같은 모양 짝이 있음
    slots.forEach((sl, i) => {
      const real = i === E.realSlot;
      const obj = K.makeFigure(real ? 'it' : 'mannequin', { covered: true, seed: seeds[i] });
      const s = P3(sl);
      obj.position.set(s.x, C.floorAt(s.x, s.z) || -6, s.z);
      obj.rotation.y = sl.yaw || 0;
      g.scene.add(obj);
      E.figs.push({ obj, real, slot: s, yaw: sl.yaw || 0, fallen: false });
    });
    E.storageAsleep = E.figs.some(f => f.real);
    const shelf = world.storage && world.storage.shelf;
    if (shelf) C.addThing('trackKey', C.placeAt(C.makeItem('trackKey'), shelf.pos || shelf), '선로 출입문 열쇠 줍기');
    log('puzzle', { clock: E.clock, knock: E.knock, real: E.realSlot, date: E.date });
  }

  // ── 판 시작·끝 ──
  function begin() {
    for (const k of ['officeDoor', 'loopDoor', 'stairsGate', 'trackGate']) setLock(k, true);
    call(world.wallClock, 'set', E.clock, { snap: true }); call(world, 'setClock', E.clock, { snap: true });
    ui.clock('');   // 화면 시계 없음 — 이 방의 '시계'는 멈춘 벽시계 하나뿐
    call(world.constructionLog, 'setDate', E.date);
    call(world.shutterGhost, 'set', true);
    call(world.fusePanel, 'setFuse', false);
    call(world.loop && world.loop.sign, 'set', 0);
    call(world.hoist, 'set', 0);
    E.roomMax = 0;
    enterRoom(1);
  }
  function reset() {
    for (const f of (E.figs || [])) { try { K.dropFigure(f.obj); } catch (e) { /* */ } }
    stopHandle('breathH'); stopHandle('hoistH'); stopHandle('humH');
    if (E.keypad) closeKeypad();
    if (E.loopAnom) setAnom(E.loopAnom, false);
    call(world.phone, 'ring', false);
    call(world, 'monitorFlash', false);
    call(world.coatStand, 'reset');
    call(world.keypads && world.keypads.keybox, 'close');
    call(world.handDryer, 'run', 0);
    for (const k of Object.keys(E)) delete E[k];
    Object.assign(E, {
      roomMax: 0, wakeWhy: null, vanishPending: false,
      code: '', clock: '', knock: 'A', tank: 'B', realSlot: 0, date: '', hoistCode: '',
      wrong: { keybox: 0, hoist: 0 }, keypad: null, keyboxOpen: false,
      phoneAt: 9e9, ring: null, phoneDone: false, coatDone: false, ghostDone: false, ghostT: 0,
      knockT: 3, stallOpened: false, fuse: false, fuseIn: false,
      inLoop: false, loopCount: 0, loopAnom: null, lastAnom: null, loopMon: false, loopT: 0, loopName: false, loopN: 0,
      figs: [], storageAsleep: false, fakeFell: false, trackKey: false,
      called: false, patrol: false, nichePaused: false,
      hoist: null, hoistReady: false,
    });
    lockIds.clear();
  }
  function stopHandle(k) { const h = E[k]; if (h && typeof h.stop === 'function') { try { h.stop(); } catch (e) { /* */ } } E[k] = null; }

  // ── 방 ──
  function enterRoom(n) {
    if (n <= E.roomMax) return;
    E.roomMax = n;
    const r = D.ROOMS[n];
    g.objective(r.objective);
    if (n > 1 && has(ui, 'room')) call(ui, 'room', r.name);
    log('room', n);
  }
  function roomName() { const r = D.ROOMS[E.roomMax || 1]; return r ? `${CIRCLED[r.n]} ${r.name}` : undefined; }
  function gotList() { return []; }
  function why(cause, def) {
    if (!E.wakeWhy) return def;
    const w = D.WAKE_WHY[E.wakeWhy] || def;
    return cause === 'pulled' ? `${w} — 숨은 곳 앞에서 숨소리를 들었다` : w;
  }
  function exitZone() { return E.hoistReady && world.hoist ? world.hoist.exitZone || null : null; }
  function onWin() { stopHandle('hoistH'); C.sfx('scareHit2', {}); }

  // ── 비밀번호 ──
  function openKeypad(which) {
    if (!has(ui, 'keypad')) { ui.toast('(숫자판 UI 없음)', 1500); return; }
    if (which === 'keybox' && E.keyboxOpen) return;
    if (which === 'hoist' && E.hoist) return;
    E.keypad = which;
    C.sfx('switch', { volume: 0.25 });
    const at = V3(keypadPos(which));
    ui.keypad({ open: true, title: which === 'keybox' ? S.keyboxTitle : S.hoistTitle, hint: which === 'keybox' ? S.keyboxHint : S.hoistHint, style: which === 'keybox' ? 'keybox' : 'hoist', digits: 4,
      onEnter: code => enterCode(which, String(code)), onClose: () => { E.keypad = null; g.input.lock(); },
      onPress: () => C.sfx('keypadBeep', { pos: at, volume: 0.6 }) });
    g.input.unlock();   // 숫자판을 마우스로도 누르게(멈춤 메뉴는 안 뜸 — lockFree). 닫으면 다시 잡음
  }
  function closeKeypad() { const was = !!E.keypad; E.keypad = null; call(ui, 'keypad', { open: false }); if (was) g.input.lock(); }
  function keypadPos(which) { return posOf(world.keypads && world.keypads[which]) || pp(); }
  function enterCode(which, code) {
    if (E.keypad !== which) return;
    const want = which === 'keybox' ? E.code : E.hoistCode, at = keypadPos(which);
    if (code === want) {
      call(ui, 'keypad', { feedback: 'ok' });
      C.sfx('keypadBeep', { ok: true, pos: V3(at) });
      g.run(function* () { yield 0.7; closeKeypad(); solved(which); }, 'persist');
      return;
    }
    call(ui, 'keypad', { feedback: 'bad' });
    C.sfx('keypadBeep', { ok: false, pos: V3(at) });
    C.noise(at, 3, 'keypad');
    E.wrong[which]++;
    log('wrong code', which, code, 'want', want);
    if (E.wrong[which] > P.wrongFree) { closeKeypad(); wake(which === 'keybox' ? 'office' : 'binteo', which === 'keybox' ? 'keypad' : 'hoistKey'); }
    else g.caption(S.wrong1, 2600);
  }
  function solved(which) {
    if (which === 'keybox') {
      E.keyboxOpen = true;
      call(world.keypads && world.keypads.keybox, 'open');
      setLock('officeDoor', false);
      C.sfx('pickup', { kind: 'metal' });
      g.caption(S.keyboxOk, 2400);
      // 갑툭튀: CCTV 모니터에 얼굴 3프레임
      const mp = posOf(world.monitorMesh) || keypadPos('keybox');
      call(world, 'monitorFlash', true); C.sfx('faceFlash', { pos: V3(mp) });
      g.run(function* () { yield 0.13; call(world, 'monitorFlash', false); }, 'persist');
    } else if (which === 'hoist') startHoist();
  }

  // ── ⑥ 리프트 ──
  function hoistPos() { return posOf(world.hoist) || pp(); }
  function startHoist() {
    E.hoist = { f: 0, pulse: 0 };
    E.hoistH = C.sfx('hoistMotor', { dur: P.hoistSec + 0.5, pos: V3(hoistPos()) });
    g.caption(S.hoistGo, 3000);
    if (C.mon.mode === 'dormant') { const wp = wakePoint('binteo'); if (wp) C.mon.place(wp.x, wp.z, null, 0); C.mon.wake(); }
    E.wakeWhy = 'hoist';
    log('hoist start');
  }
  function stepHoist(dt) {
    const H = E.hoist; if (!H || E.hoistReady) return;
    H.f = Math.min(1, H.f + dt / P.hoistSec);
    call(world.hoist, 'set', H.f);
    H.pulse -= dt;
    if (H.pulse <= 0) { H.pulse = P.hoistPulse; C.noise(hoistPos(), D.NOISE.motor, 'motor', { continuous: true }); }
    if (H.f >= 1) { E.hoistReady = true; stopHandle('hoistH'); C.sfx('shutterStop', { pos: V3(hoistPos()) }); g.caption(S.hoistReady, 3000); }
  }

  // ── ③ 환승통로 ──
  const L = () => world.loop || null;
  function setAnom(a, on) {
    if (!a || D.LOOP_RIG.has(a)) return;
    const an = L() && L().anomalies && L().anomalies[a];
    call(an, 'set', !!on);
  }
  function anomPool() {
    const A = (L() && L().anomalies) || {};
    return D.LOOP_ANOMALIES.filter(a => a !== E.lastAnom && (D.LOOP_RIG.has(a) || A[a]));
  }
  function teleportLoop(to, first) {
    g.fadeBlack(true, 0);
    C.sfx('fireDoor', {});
    const t = P3(to);
    g.setPlayer(t.x, t.z, t.yaw != null ? t.yaw : player.yaw, 0);
    g.run(function* () { yield first ? 0.4 : 0.22; g.fadeBlack(false, first ? 600 : 320); }, 'persist');
  }
  function newLoop(first) {
    if (E.loopAnom) setAnom(E.loopAnom, false);
    let a = null;
    if (!E.loopMon && C.rng() < P.loopChance) { const pool = anomPool(); if (pool.length) a = C.pick(pool); }
    E.loopAnom = a; if (a) E.lastAnom = a;
    if (a) setAnom(a, true);
    E.loopT = 0; E.loopName = false; E.loopN++;
    call(L().sign, 'set', E.loopCount);
    teleportLoop(L().start, first);
    if (E.loopMon) {
      // 틀린 다음 통로: 끝에 서 있음 — 다가가거나 몇 초 지나면 걸어옴(뒤 비상문으로 빠지면 끝)
      const fe = P3(L().farEnd), s = P3(L().start);
      C.mon.sleep();
      C.mon.place(fe.x, fe.z, null, yawTo(s.x - fe.x, s.z - fe.z));
      C.mon.wake(); C.mon.hold = 999; C.mon.holdListen = true;
    }
    log('loop', E.loopN, 'count', E.loopCount, 'anomaly', a, E.loopMon ? 'MONSTER' : '');
  }
  function enterLoop() {
    E.inLoop = true; E.loopCount = 0; E.loopMon = false; E.loopN = 0;
    if (!E.humH) E.humH = C.sfx('loopHum', {});
    enterRoom(3);
    newLoop(true);
  }
  function loopDoor(dir) {
    if (E.loopMon) {   // 벌칙 통로: 어느 문으로든 나가면 끝(숫자 0 그대로)
      vanish(); E.loopMon = false; newLoop();
      return;
    }
    const ok = (dir === 'fwd') === (E.loopAnom == null);
    if (ok) E.loopCount++;
    else { E.loopCount = 0; E.loopMon = true; E.wakeWhy = dir === 'fwd' ? 'loopFwd' : 'loopBack'; }
    log('loop judge', dir, E.loopAnom, ok ? 'ok' : 'WRONG', E.loopCount);
    if (E.loopCount >= P.loopNeed) { exitLoop(); return; }
    newLoop();
  }
  function exitLoop() {
    if (E.loopAnom) setAnom(E.loopAnom, false);
    E.loopAnom = null; E.inLoop = false;
    stopHandle('humH');
    setLock('stairsGate', false);
    teleportLoop(L().exit, false);
    enterRoom(4);
  }
  function stepLoop(dt) {
    if (!E.inLoop) return;
    E.loopT += dt;
    const s = P3(L().start), fe = P3(L().farEnd);
    if (E.loopMon && C.mon.mode === 'roam' && C.mon.hold > 100) {
      if (dist(player.pos, fe) < P.loopMonNear || E.loopT > P.loopMonWalk) { C.mon.hold = 0; C.mon.alert(pp(), 0.6); }
    }
    // 가짜 사람(이상현상 figure): 다가가면 사라짐
    if (E.loopAnom === 'figure' && dist(player.pos, fe) < 6) { setAnom('figure', false); E.loopAnom = 'figureGone'; C.sfx('decide', {}); }
    // 천장 스피커에서 내 이름(자막)
    if (E.loopAnom === 'name' && !E.loopName && dist(player.pos, s) > dist(s, fe) * 0.45) { E.loopName = true; g.say(S.loopName, { pos: V3({ x: (s.x + fe.x) / 2, y: player.pos.y + 2.6, z: (s.z + fe.z) / 2 }) }); }
  }

  // ── 소리 사건 엿듣기: 창고의 천 덮인 것·통로 발소리 메아리 ──
  function onNoise(p, r, kind, o) {
    if (E.inLoop && E.loopAnom === 'echo' && o.player && (kind === 'walk' || kind === 'brisk' || kind === 'crouch')) {
      g.run(function* () { yield 0.34; if (has(audio, 'has') && audio.has('footstepEcho')) audio.play('footstepEcho', { mode: kind }); else audio.play('footstep', { mode: kind, volume: 0.75 }); }, 'persist');
    }
    if (E.storageAsleep && C.mon.mode === 'dormant') {
      const real = E.figs.find(f => f.real); if (!real) return;
      if (kind === 'crouch' || kind === 'pickup' || kind === 'keypad') return;
      const lim = kind === 'breath' ? P.storageBreath : kind === 'walk' ? 2.5 : Math.min(r, P.storageWake);
      if (Math.hypot(p.x - real.slot.x, p.z - real.slot.z) > lim + 0.5) return;
      const d = C.nav.pathDist(real.slot.x, real.slot.z, p.x, p.z, lim + 1, real.slot.y, p.y);
      if (d <= lim) storageWake(kind);
    }
  }
  function storageWake(kind) {
    const real = E.figs.find(f => f.real); if (!real || !E.storageAsleep) return;
    E.storageAsleep = false;
    stopHandle('breathH');
    const u = real.obj.userData;
    if (has(u, 'uncover')) { call(u, 'uncover', { dur: 1.1 }); C.R.figHideUntil = state.t + 1.1; }   // 천이 미끄러지며 일어섬 → 그다음부터 쫓는 그것
    g.run(function* () { yield has(u, 'uncover') ? 1.1 : 0.2; real.obj.visible = false; }, 'persist');
    wake('storage', 'storage', { at: { x: real.slot.x, z: real.slot.z }, pause: IT.wakePause + 0.4 });
    log('storage wake', kind);
  }
  function stepStorage(dt) {
    if (!E.figs || !E.figs.length) return;
    const real = E.figs.find(f => f.real);
    if (E.storageAsleep && real) {
      const ph = E.breathH && has(E.breathH, 'phase') ? E.breathH.phase() : (state.t * 0.22) % 1;
      call(real.obj.userData, 'setBreath', ph);   // 천의 들썩임 = 숨소리 단계
      const d = dist(player.pos, real.slot), sameFloor = Math.abs(player.pos.y - real.slot.y) < 2;
      if (sameFloor && d < 14 && !E.breathH) E.breathH = C.sfx('itSleepBreath', { pos: V3({ ...real.slot, y: real.slot.y + 1.2 }), phase: ph });
      else if ((!sameFloor || d > 16) && E.breathH) stopHandle('breathH');
      if (sameFloor && d < P.storageBump && !C.R.hidden) storageWake('bump');
    }
    // 가짜 하나가 쓰러짐(판당 한 번, 안 깸)
    if (!E.fakeFell) {
      for (const f of E.figs) {
        if (f.real || f.fallen) continue;
        if (dist(player.pos, f.slot) < 1.7 && Math.abs(player.pos.y - f.slot.y) < 2) {
          E.fakeFell = true; f.fallen = true;
          if (C.rng() < 0.55) {
            C.sfx('mannequinFall', { pos: V3({ ...f.slot, y: f.slot.y + 0.8 }) });
            // 플레이어 반대쪽으로 쓰러짐(props: dir 0 = -z 쪽, π/2 = +x 쪽 — 모델 회전과 무관한 월드 방향)
            const dir = Math.atan2(f.slot.x - player.pos.x, -(f.slot.z - player.pos.z));
            if (has(f.obj.userData, 'fall')) call(f.obj.userData, 'fall', { dir });
          }
          break;
        }
      }
    }
  }

  // ── ⑤ 터널: 부르는 소리 → 지나감 ──
  function stepTunnel() {
    const TC = world.tunnelCall; if (!TC) return;
    const rg = C.regionOf(player.pos.x, player.pos.z);
    if (!E.called && rg === 'tunnel' && player.pos.x > TC.callAt) {
      E.called = true; enterRoom(5);
      const from = P3(TC.from), to = P3(TC.to);
      g.say(S.tunnelCall, { pos: V3({ ...from, y: (C.floorAt(from.x, from.z) || -7.2) + 1.7 }) });
      g.run(function* () {
        yield 4.5;
        if (!C.R.on || C.mon.mode !== 'dormant') return;
        C.mon.place(from.x, from.z, null, yawTo(to.x - from.x, to.z - from.z));
        C.mon.wake(); C.mon.hold = 0;
        C.mon.goTo(to.x, to.z, IT.speed.roam);
        E.patrol = true; E.nichePaused = false; E.wakeWhy = 'tunnel';
        log('tunnel patrol');
      }, 'persist');
    }
    if (E.patrol) {
      const m = C.mon, to = P3(TC.to);
      if (m.mode !== 'roam') { E.patrol = false; return; }   // 들었다 → 보통 추격
      if (dist(m.pos, to) < 1.4) { vanish(); return; }
      if (C.R.hidden && !E.nichePaused && dist(m.pos, C.R.hidden.at) < 1.8) { E.nichePaused = true; m.hold = 2.6; m.holdListen = true; }
    }
  }

  // ── 매 스텝(hunt 장치가 부름) ──
  function step(dt) {
    const rg = E.inLoop ? 'loop' : C.regionOf(player.pos.x, player.pos.z);
    const rn = D.ROOM_OF[rg];
    if (rn && rn > E.roomMax && rn !== 3) enterRoom(rn);
    // 놓친 뒤 사라짐
    if (E.vanishPending && C.mon.mode !== 'chase') {
      const h = C.headOf(), onScr = has(renderer, 'onScreen') ? renderer.onScreen(V3(h)) > 0 : false;
      const pd = C.R.pd;
      if (!onScr || !(pd < IT.vanishFar)) vanish();
    }
    stepPhone(dt);
    stepFakes(dt);
    stepKnock(dt);
    stepLoop(dt);
    stepStorage(dt);
    stepTunnel(dt);
    stepHoist(dt);
  }
  // ① 전화
  function phonePos() { return posOf(world.phone) || g.A('officeMonitor') || pp(); }
  function stepPhone(dt) {
    if (E.phoneDone) return;
    if (!E.ring) {
      if (state.playT >= E.phoneAt && E.roomMax <= 2) { E.ring = { t: 0, next: 0 }; call(world.phone, 'ring', true); g.captionAt(S.phoneCap, V3(phonePos()), 2600); log('phone ring'); }
      return;
    }
    E.ring.t += dt; E.ring.next -= dt;
    if (E.ring.next <= 0) { E.ring.next = P.phoneEvery; C.sfx('phoneRingOld', { pos: V3(phonePos()) }); }
    if (E.ring.t >= P.phoneRing) { E.ring = null; E.phoneDone = true; call(world.phone, 'ring', false); }
  }
  // ① 코트·② 셔터 너머 그림자(가짜)
  function stepFakes(dt) {
    const cs = world.coatStand;
    if (cs && !E.coatDone) {
      const p = posOf(cs);
      if (p && dist(player.pos, p) < 5 && Math.abs(player.pos.y - (p.y || 0)) < 3 && has(renderer, 'inFlashlight') && renderer.inFlashlight(V3({ ...p, y: (p.y || 0) + 0.2 }), 0.4) > 0.3) {
        E.coatDone = true; call(cs, 'fall'); C.sfx('coatFall', { pos: V3(p) });
      }
    }
    const gh = world.shutterGhost;
    if (gh && !E.ghostDone && E.roomMax >= 2) {
      const p = posOf(gh);
      const lit = p && has(renderer, 'inFlashlight') ? renderer.inFlashlight(V3(p), 0.5) > 0.15 : false;
      if (lit || (p && dist(player.pos, p) < 4)) E.ghostT += dt;
      if (E.ghostT > 0.35) { E.ghostDone = true; call(gh, 'set', false); }
    }
  }
  // ② 칸 안 노크
  function stallDoor(x) { return (world.doors && world.doors['stall' + x]) || null; }
  function tankPos(x) { return posOf(world.stallTanks && world.stallTanks[x]); }
  function stepKnock(dt) {
    if (E.stallOpened || E.roomMax < 2) return;
    const rg = C.regionOf(player.pos.x, player.pos.z);
    if (rg !== 'restroom' && rg !== 'toilet') return;
    const d = stallDoor(E.knock);
    if (d && has(d, 'isOpen') && d.isOpen()) return;
    E.knockT -= dt;
    if (E.knockT > 0) return;
    E.knockT = C.rr(P.knockEvery[0], P.knockEvery[1]);
    const tp = tankPos(E.knock); if (!tp) return;
    const kp = V3({ ...tp, y: (tp.y || 0) + 0.2 });
    C.sfx('stallKnock', { pos: kp });
    g.captionAt(S.knockCap, kp, 1800);
  }
  function openKnockStall() {
    const d = stallDoor(E.knock);
    try { d.open(false); } catch (e) { /* */ }
    C.sfx('door', { pos: V3({ ...posOf(d), y: player.pos.y + 1.1 }) });
    E.stallOpened = true;
    const tp = tankPos(E.knock) || posOf(d);
    C.sfx('scareHit1', {});
    renderer.fx.flash = Math.max(renderer.fx.flash || 0, 0.55); renderer.fx.shake = 0.7 * (K.opt ? K.opt.shake : 1);   // 번쩍·흔들림(게임오버용 scareHit은 화면이 뭉개진 채 남아서 안 씀)
    wake('restroom', 'stall', { at: { x: tp.x, z: tp.z }, pause: IT.wakePause + 0.8 });
  }

  // ── 상호작용(hunt 장치보다 먼저) ──
  function label(id) {
    if (E.keypad) return null;
    const lf = lockFor(id);
    if (lf && isLocked(lf[0])) return lf[0] === 'loopDoor' ? '환승통로 문' : '문 (잠김)';
    if (lf && lf[0] === 'loopDoor') return '환승통로로';
    if (id === 'keypad:keybox') return E.keyboxOpen ? null : '열쇠함 — 번호 누르기';
    if (id === 'keypad:hoist') return E.hoist ? null : '리프트 제어반 — 번호 누르기';
    if (id === 'phone') return E.ring ? '전화 받기' : null;
    if (id === 'fusePanel') return E.fuseIn ? null : E.fuse ? '퓨즈 꽂기' : '분전반';
    if (id.startsWith('tank:')) { const x = id.slice(5); return x === E.tank && !E.fuse ? '물탱크 뚜껑 열기' : '물탱크'; }
    if (id === 'loop:fwd') return '앞 비상문';
    if (id === 'loop:back') return '뒤 비상문';
    if (id === 'trackKey') return '선로 출입문 열쇠 줍기';
    return undefined;
  }
  function interact(id) {
    if (E.keypad) return true;
    const lf = lockFor(id);
    if (lf) {
      const [k] = lf;
      if (isLocked(k)) {
        C.sfx('handle', { pos: V3({ ...pp(), y: player.pos.y + 1 }) });
        g.caption(k === 'loopDoor' ? S.lockedPower : k === 'officeDoor' || k === 'trackGate' ? S.lockedKey : S.locked, 1800);
        return true;
      }
      if (k === 'loopDoor') { enterLoop(); return true; }
      return false;   // 열린 문: hunt 장치가 여닫음(소리 사건 포함)
    }
    if (id === 'door:stall' + E.knock && !E.stallOpened) { const d = stallDoor(E.knock); if (d && has(d, 'isOpen') && !d.isOpen()) { openKnockStall(); return true; } }
    if (id === 'keypad:keybox') { openKeypad('keybox'); return true; }
    if (id === 'keypad:hoist') { openKeypad('hoist'); return true; }
    if (id === 'phone') {
      if (!E.ring) return true;
      E.ring = null; E.phoneDone = true; call(world.phone, 'ring', false); call(world.phone, 'lift');
      g.say(S.phoneVoice);
      g.run(function* () { yield 1.9; if (C.R.on) wake('office', 'phone'); }, 'persist');
      return true;
    }
    if (id.startsWith('tank:')) {
      const x = id.slice(5);
      call(world.stallTanks && world.stallTanks[x], 'open', true);   // 뚜껑을 엶(물탱크 안이 보임)
      if (x === E.tank && !E.fuse) {
        E.fuse = true;
        C.sfx('pickup', { kind: 'metal' }); C.noise(pp(), D.NOISE.pickup, 'pickup', { player: true });
        g.caption(S.fuseGot, 2200);
        const hp = posOf(world.handDryer);
        if (hp) { C.sfx('handDryer', { dur: P.dryer, pos: V3(hp) }); call(world.handDryer, 'run', P.dryer); }
      } else C.sfx('paper', { volume: 0.3 });
      return true;
    }
    if (id === 'fusePanel') {
      if (E.fuseIn) return true;
      if (!E.fuse) { g.caption(S.fuseNone, 2000); return true; }
      E.fuseIn = true; call(world.fusePanel, 'setFuse', true); setLock('loopDoor', false);
      C.sfx('fuseIn', { pos: V3(posOf(world.fusePanel) || pp()) });
      g.caption(S.fuseIn, 2400);
      g.objective('환승통로로');
      return true;
    }
    if (id === 'loop:fwd' || id === 'loop:back') { loopDoor(id === 'loop:fwd' ? 'fwd' : 'back'); return true; }
    if (id === 'trackKey') {
      C.dropThing('trackKey'); E.trackKey = true; setLock('trackGate', false);
      C.sfx('pickup', { kind: 'metal' }); C.noise(pp(), D.NOISE.pickup, 'pickup', { player: true });
      g.caption(S.trackKey, 2200);
      g.objective('승강장 동쪽 끝 — 선로 출입문');
      return true;
    }
    return false;
  }

  // ── 디버그·테스트 ──
  const dbg = {
    get E() { return E; },
    wake, vanish, enterLoop, loopDoor, solved, enterCode, openKeypad, storageWake, startHoist,
    answers: () => ({ code: E.code, clock: E.clock, knock: E.knock, tank: E.tank, real: E.realSlot, date: E.date, hoist: E.hoistCode }),
    info: () => ({ room: E.roomMax, inLoop: E.inLoop, loop: E.loopCount, anomaly: E.loopAnom, loopMon: E.loopMon, fuse: E.fuse, fuseIn: E.fuseIn, keybox: E.keyboxOpen, trackKey: !!E.trackKey, hoist: E.hoist ? +E.hoist.f.toFixed(2) : 0, ready: E.hoistReady, wakeWhy: E.wakeWhy, it: C.mon.mode, asleep: E.storageAsleep }),
  };
  hooks.api = { ...hooks.api, escape: dbg };
  const basePrompt = hooks.promptOverride;
  hooks.promptOverride = () => (E.keypad ? null : basePrompt());
  hooks.lockFree = () => !!E.keypad;
  return hooks;
}
