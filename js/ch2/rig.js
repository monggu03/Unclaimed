// 인수인계 / Unclaimed — 2장 「회송」 장치·규칙 (docs/CH2.md §3·§6·§7)
// game이 createGame 안에서 chapter.rig(g, k)를 한 번 부르고, 돌려받은 훅을 정해진 자리에서 부른다(SPEC '2장 추가하는 법').
//   g = 비트에 넘기는 객체, k = game 안쪽 도구 { frameT, enterCctv, toggleClip, openJournal, closeJournal, target, guestPlace, makeFigure, dropFigure, opt }
// 다른 모듈의 2장 함수(world.doors·scenery·glass…, r.addMirror·centerHit·glare, audio.train, ui.phone …)는
// 늘 typeof로 확인하고 부른다(다른 에이전트가 아직 안 만들었을 수 있음). 없으면 그 연출만 빠지고 판정·진행은 그대로.
//
// 칸(car) = 'c3'|'c2'|'c1'. 손님 단계·반사 면·위반 조명은 모두 '플레이어가 있는 칸' 기준.
//
//   반사 세기(§3.2) ── 객실등 켜짐 + 바깥 어두움(터널·철교) 1.0 / 정차역·솔고개 승강장 0.25 / 객실등 꺼짐 0
//                     └ 그 면 유리를 손전등 가운데 점이 맞히는 동안 0.12초에 0으로, 거두면 0.6초에 걸쳐 돌아옴(+ r.glare)
//   반사 판정(§3.4) ── mirrorPos(p, side): 거울 너머 가상 위치. 시선이 지금 칸 창 띠를 지나고(벽 기둥에 안 가리면)
//                     그 선 위 유리 바로 안쪽 점으로 r.inFlashlight·r.onScreen을 잰다(가상 위치 바깥의 터널 벽에 가리지 않게).
import { TRAIN, ANCHORS, RULEBOOK, MIRROR, RULES, RUN, BEATS, REDPEN_OVER } from './data.js';
import { RULEBOOK as RULEBOOK1 } from '../ch1/data.js';

const CARS = ['c3', 'c2', 'c1'];
const SIDES = ['S', 'N'];
const MZ = { S: TRAIN.z.inS, N: TRAIN.z.inN };          // 반사 면(벽 안쪽 면) z
const OUTZ = { S: TRAIN.z.outS, N: TRAIN.z.outN };      // 벽 바깥 면 z(기둥 가림 판정 끝)
const WIN = [TRAIN.floorY + TRAIN.windows.y0, TRAIN.floorY + TRAIN.windows.y1];
const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const BI = id => BEATS.indexOf(id);
const B0326 = BI('b0326'), B0336 = BI('b0336');

// 남쪽 면 z = 32.25 → (x, y, 64.5 − z), 북쪽 면 z = 35.05 → (x, y, 70.1 − z)  (§3.4)
export function mirrorPos(p, side) {
  const z0 = MZ[side];
  return { x: p.x, y: p.y, z: 2 * z0 - p.z };
}

// 칸 좌석 자리(월드 좌표) — 군중·정해진 승객 자리. side S = 남쪽 좌석(북쪽을 봄), N = 북쪽 좌석(남쪽을 봄)
export function seatsOf(car) {
  const c = TRAIN.cars[car], out = [];
  const benches = [...TRAIN.benches, ...TRAIN.endBenches.filter(([a]) => !(c.cab === 'rear' && a < 2) && !(c.cab === 'front' && a > 16))];
  for (const side of SIDES) {
    const z = side === 'S' ? TRAIN.z.inS + TRAIN.seat.d / 2 : TRAIN.z.inN - TRAIN.seat.d / 2;
    for (const [a, b] of benches) {
      const n = Math.round((b - a) / TRAIN.seat.w);
      for (let i = 0; i < n; i++) out.push({ x: c.x0 + a + TRAIN.seat.w * (i + 0.5), z, side, yaw: side === 'S' ? Math.PI : 0 });
    }
  }
  return out;
}
// 출입문 문간 상자(문 폭 × 벽에서 안쪽 0.7m) — 수칙 3
function doorBoxes(side, cars = CARS) {
  const out = [], hw = TRAIN.doorW / 2, d = RULES.doorBox.inward;
  for (const car of cars) {
    const c = TRAIN.cars[car];
    for (const lx of TRAIN.doors) {
      const x = c.x0 + lx;
      out.push(side === 'S' ? { x0: x - hw, x1: x + hw, z0: TRAIN.z.inS, z1: TRAIN.z.inS + d, side, car } : { x0: x - hw, x1: x + hw, z0: TRAIN.z.inN - d, z1: TRAIN.z.inN, side, car });
    }
  }
  return out;
}
// 연결문: 뒤 칸의 앞벽 → 연결 통로 x 구간
const GANG = {
  g32: { id: 'gang32', from: 'c3', to: 'c2', x0: TRAIN.cars.c3.x1, x1: TRAIN.cars.c2.x0 },
  g21: { id: 'gang21', from: 'c2', to: 'c1', x0: TRAIN.cars.c2.x1, x1: TRAIN.cars.c1.x0 },
};
const GANG_OF = { gang32: 'g32', gang21: 'g21' };
const CAB_OF = { cabDoor1: 'c1', cabDoor3: 'c3' };

// 손님 단계(§7). 자리는 플레이어 칸에 따라 바뀜(getter) — game.guestPlace가 부를 때 읽음
// 0: 뒤 운전실(서쪽 창을 봄, 등) — 1장 위반 0이면 탑승 전엔 승강장 끝(터널 쪽을 봄)
// 1: 바로 뒤 연결문(또는 뒤 운전실 문) 유리, 이마를 댐 — 앞(+x)을 봄
// 2: 같은 칸 뒤쪽 통로, 반사 전용 — 앞(+x)을 봄
// 3: 게임오버(game이 플레이어 바로 뒤로 옮김)
const EAST = -Math.PI / 2, WEST = Math.PI / 2;

export function rig(g, k) {
  const { THREE, world, renderer: r, audio, ui, state, player } = g;
  const has = (o, f) => !!o && typeof o[f] === 'function';
  const A = n => g.A(n);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const flags = () => g.flags || {};                     // rig를 만드는 순간엔 아직 {}(game이 곧 R.flags()로 채움)
  const phoneSt = () => flags().phone || 'floor';
  const beatI = () => BI(state.beat);

  // ───────── 칸 ─────────
  let cur = 'c3';
  const carOfX = x => {
    if (has(world, 'carOf')) { const c = world.carOf(x); if (c) return c; }
    for (const c of CARS) { const t = TRAIN.cars[c]; if (x >= t.x0 && x <= t.x1) return c; }
    return null;
  };
  function setCar(c, force) {
    if (!c || (!force && c === cur)) return;
    cur = c;
    if (has(world, 'setCar')) { try { world.setCar(c); } catch (e) { console.error('[ch2] world.setCar', e); } }
    syncMirrors();
    g.log('car', c);
  }

  // ───────── 반사 면 ─────────
  // side → { id, mesh, base, k(섬광 0..1), eff, hitT(손전등이 연속으로 맞힌 시간), glare }
  const M = { S: { base: 0, k: 1, eff: 0, hitT: 0, glare: false, outB: 0.25 }, N: { base: 0, k: 1, eff: 0, hitT: 0, glare: false, outB: 0.25 } };
  const glassOf = side => (world.glass && world.glass[side]) || null;
  // 거울 등록은 검은 화면(장 제목 카드) 동안 한 번에(첫 addMirror에 재질이 전부 다시 컴파일돼 페이드인 중 멈칫하던 것).
  // armMirrors() 전에는 등록하지 않는다(시작 화면 뒤 장면은 거울 없이). render가 미리 컴파일 API를 주면 같이 부름
  let mirrorsArmed = false;
  function armMirrors() {
    const first = !mirrorsArmed;
    mirrorsArmed = true;
    syncMirrors();
    if (first) {
      // 반사 전용 인물(만석 군중·뒤에 선 것)도 미리 만들어 같이 컴파일(숨긴 채 — compile은 visible을 안 봄)
      try { ensureCrowd(); behindAt(null); } catch (e) { console.error('[ch2] warm figures', e); }
      for (const f of ['warmMirrors', 'precompileMirrors', 'precompile', 'warmup']) {
        if (has(r, f)) { try { r[f](g.scene, r.camera); } catch (e) { console.error('[ch2] r.' + f, e); } break; }
      }
      g.log('mirrors armed');
    }
  }
  function syncMirrors() {
    if (!mirrorsArmed) return;
    const planes = has(world, 'mirrorPlanes') ? (world.mirrorPlanes() || []) : [];
    for (const side of SIDES) {
      const m = M[side];
      const pl = planes.find(p => p.side === side) || null;
      const mesh = (pl && pl.mesh) || glassOf(side);
      if (!mesh || !has(r, 'addMirror')) { m.mesh = mesh; continue; }
      if (m.id != null && m.mesh === mesh) continue;            // 같은 메시(칸만 옮김)면 그대로
      if (m.id != null && has(r, 'removeMirror')) { try { r.removeMirror(m.id); } catch (e) { /* */ } }
      try { m.id = r.addMirror({ id: 'glass' + side, mesh, plane: pl && pl.plane, clip: pl && pl.inner, res: MIRROR.res }); } catch (e) { console.error('[ch2] addMirror', e); m.id = null; }
      if (m.id == null) m.id = 'glass' + side;
      m.mesh = mesh;
    }
  }
  const carLit = c => !!(world.zones[c] && world.zones[c].isOn());

  // ───────── 달리는 열차 (world.scenery가 없으면 같은 수치로 흉내) ─────────
  // run: 바깥 밝기·흔들림·소리·'섰나'를 판단하는 데 쓰는 상태. 체크포인트에 같이 저장
  const run = { at: 'platform', arriving: null, leaveS: 0, v: 0, s: 0, want: 0, stopS: null, bridge: false, lastJoint: 0, bump: 0, stopKey: null };
  const SC = () => world.scenery || null;
  const speed = () => { const s = SC(); return s && typeof s.speed === 'number' ? s.speed : run.v; };
  const dist = () => { const s = SC(); return s && typeof s.s === 'number' ? s.s : run.s; };
  const moving = () => { const s = SC(); return s && has(s, 'moving') ? !!s.moving() : run.v > 0.05; };
  function simStep(dt) {
    if (run.stopS != null) {                                  // 정해진 거리에서 서도록 감속
      const left = Math.max(0, run.stopS - run.s);
      const vWant = Math.sqrt(2 * RUN.decel * left);
      run.v = Math.max(0, Math.min(run.v, vWant));
      if (left < 0.02 || run.v < 0.02) { run.v = 0; run.s = run.stopS; run.stopS = null; }
    } else if (run.v < run.want) run.v = Math.min(run.want, run.v + RUN.accel * dt);
    else if (run.v > run.want) run.v = Math.max(run.want, run.v - RUN.decel * dt);
    run.s += run.v * dt;
  }
  function depart() {
    run.arriving = null; run.at = run.bridge ? 'bridge' : 'tunnel'; run.leaveS = dist(); run.want = run.bridge ? RUN.bridge : RUN.tunnel; run.stopS = null;
    if (!flags().departed) { flags().departed = true; flags().departS = dist(); }
    const s = SC(); if (has(s, 'depart')) { try { s.depart(); } catch (e) { console.error('[ch2] scenery.depart', e); } }
    g.log('depart', run.stopKey || 'solgogae');
    run.stopKey = null;
  }
  function arrive(stop) {
    run.arriving = stop; run.stopKey = stop; run.want = 0;
    run.stopS = run.s + (run.v * run.v) / (2 * RUN.decel);
    const s = SC(); if (has(s, 'arrive')) { try { s.arrive(stop); } catch (e) { console.error('[ch2] scenery.arrive', e); } }
    g.log('arrive', stop);
  }
  function sceneryMode(m) {
    run.bridge = m === 'bridge'; if (m === 'tunnel' || m === 'bridge') { run.at = m; if (!run.arriving) run.want = m === 'bridge' ? RUN.bridge : RUN.tunnel; }
    const s = SC(); if (has(s, 'mode')) { try { s.mode(m); } catch (e) { console.error('[ch2] scenery.mode', e); } }
    g.log('scenery', m);
  }
  const stopped = () => !moving() && speed() < 0.05;
  // 정차역 그룹이 맞춰 섰을 때 자리에서 얼마나 x로 밀려 있나(역 밖 사람을 역과 같이 움직일 때). world.stops[key]가 없으면 남은 감속 거리로
  function stopOffset(key) {
    const G = world.stops && world.stops[key];
    if (G && G.position) return G.visible === false && !run.arriving ? null : G.position.x;
    const v = speed(); return run.arriving === key ? (v * v) / (2 * RUN.decel) : run.stopKey === key && stopped() ? 0 : -(dist() - run.leaveS);
  }
  // 바깥이 밝은가: 솔고개 승강장(출발 전·떠난 직후) / 정차역(다가와 6m/s 아래 ~ 떠난 뒤 40m)
  // world가 scenery.outsideAt(x)를 주면 지금 칸 창밖 그대로('stop' = 승강장 블록·정차역)
  function outsideBright() {
    const S = SC();
    if (has(S, 'outsideAt')) { try { return S.outsideAt(player.pos.x) === 'stop'; } catch (e) { /* 아래로 */ } }
    if (!flags().departed) return true;
    if (run.arriving) return speed() < 6;
    if (run.stopKey && stopped()) return true;               // 역에 선 채로 시작(체크포인트·점프)
    return dist() - run.leaveS < 40;
  }
  const platformGone = () => !!flags().departed && dist() - (flags().departS || 0) > 80;

  // ───────── 문·연결문·운전실 ─────────
  const D = world.doors || null;
  const doorSt = { side: null, which: null, exit: false };
  function openDoors(side, which) {
    doorSt.side = side; doorSt.which = which || null;
    if (has(D, 'open')) { try { D.open(side, which); } catch (e) { console.error('[ch2] doors.open', e); } }
  }
  function closeDoors() {
    doorSt.side = null; doorSt.which = null;
    if (has(D, 'close')) { try { D.close(); } catch (e) { console.error('[ch2] doors.close', e); } }
  }
  function bounceDoors() { if (has(D, 'bounce')) { try { D.bounce(); } catch (e) { console.error('[ch2] doors.bounce', e); } } }
  function allowExit(b) { doorSt.exit = !!b; if (has(D, 'allowExit')) { try { D.allowExit(!!b); } catch (e) { console.error('[ch2] doors.allowExit', e); } } }
  const doorsOpen = () => doorSt.side != null;
  const openBoxes = () => doorSt.side ? (doorSt.which ? doorBoxes(doorSt.side).filter(b => b.car === 'c3' && Math.abs((b.x0 + b.x1) / 2 - A('boardDoor').x) < 0.1) : doorBoxes(doorSt.side)) : [];
  const inBox = (p, boxes) => boxes.find(b => p.x >= b.x0 && p.x <= b.x1 && p.z >= b.z0 && p.z <= b.z1) || null;
  const inDoorBox = () => inBox(player.pos, openBoxes());
  // 문턱에 붙어 섰나(바깥쪽으로 더 못 감 — 보이지 않는 벽): 내리기(end)·'내릴 데가 아니다' 토스트
  function atThreshold() {
    const b = inDoorBox(); if (!b) return null;
    const m = 0.28 + 0.1;
    return (b.side === 'S' ? player.pos.z < TRAIN.z.inS + m : player.pos.z > TRAIN.z.inN - m) ? b : null;
  }
  const gw = id => (world.gangways && world.gangways[id]) || null;
  const gangSt = { g32: false, g21: false };
  function gangOpen(id, silent) {
    if (gangSt[id]) return; gangSt[id] = true;
    const o = gw(id); if (has(o, 'open')) { try { o.open(); } catch (e) { console.error('[ch2] gangway.open', e); } }
    if (!silent) g.sfx('gangway', { pos: gangPos(id) });
  }
  function gangClose(id, silent) {
    if (!gangSt[id]) return; gangSt[id] = false;
    const o = gw(id); if (has(o, 'close')) { try { o.close(); } catch (e) { console.error('[ch2] gangway.close', e); } }
    if (!silent) g.sfx('gangway', { pos: gangPos(id), close: true, volume: 0.7 });
  }
  const gangIsOpen = id => gangSt[id];
  const gangPos = id => { const G = GANG[id]; return V((G.x0 + G.x1) / 2, TRAIN.floorY + 1.1, TRAIN.z.aisle); };
  const inGap = (id, m = 0.35) => { const G = GANG[id]; return player.pos.x > G.x0 - m && player.pos.x < G.x1 + m; };
  const cab = id => (world.cabDoors && world.cabDoors[id]) || null;
  const cabSt = { c1: true, c3: true };   // 잠김
  function cabLock(id, b) { cabSt[id] = !!b; const o = cab(id); if (has(o, 'lock')) { try { o.lock(!!b); } catch (e) { /* */ } } }
  function setWalk(mode) { if (has(world, 'walk')) { try { world.walk(mode); } catch (e) { console.error('[ch2] world.walk', e); } } run.walk = mode; }

  // ───────── 물건(휴대폰·수칙지) ─────────
  // world가 상호작용 물건을 주면 그걸 쓰고, 없으면 여기서 만든다(props 'phone', 상자 수칙지)
  const own = {};
  function propOf(id, make) {
    const w = world.interactables && world.interactables.get(id);
    if (w) return w;
    if (own[id]) return own[id];
    const o = make();
    if (!o) return null;
    o.userData.interact = { id, label: id };
    g.scene.add(o);
    if (world.interactables) world.interactables.set(id, o);
    own[id] = o;
    return o;
  }
  const phoneProp = () => propOf('phone', () => { const o = k.makeFigure('phone'); const p = A('phone'); o.position.set(p.x, p.y, p.z); return o; });
  const clipProp = () => propOf('clip2', () => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.03, 0.33), new THREE.MeshPhongMaterial({ color: 0xd8d0b0, shininess: 0 }));
    const p = A('clip2'); o.position.set(p.x, p.y + 0.02, p.z); o.userData.gameOwned = true; return o;
  });
  let seatPhone = null;     // 1호차 좌석에 둔 휴대폰(그림)
  function showSeatPhone(on) {
    if (on && !seatPhone) { seatPhone = k.makeFigure('phone'); const p = A('phonePlace'); seatPhone.position.set(p.x, p.y, p.z); seatPhone.rotation.y = Math.PI; g.scene.add(seatPhone); }
    if (seatPhone) { seatPhone.visible = !!on; if (on && has(seatPhone.userData, 'setLit')) seatPhone.userData.setLit(true); }
  }
  function syncProps() {
    const f = flags();
    const ph = phoneProp(); if (ph) { ph.visible = phoneSt() === 'floor'; if (has(ph.userData, 'setLit')) ph.userData.setLit(true); }
    const cl = clipProp(); if (cl) cl.visible = !f.clip2;
    showSeatPhone(phoneSt() === 'placed');
    // 휴대폰 둘 자리 방석 위의 희미한 빛(world): 두고 나면 끔(체크포인트로 되돌리면 다시)
    const glow = world.phonePlaceGlow;
    if (glow && glow.userData) glow.userData.on = phoneSt() !== 'placed';
  }
  let phoneOpen = false, phoneReadT = null, readClosing = false;
  function phoneShow(P, o) { phoneOpen = true; phoneReadT = null; readClosing = false; if (ui.phone && has(ui.phone, 'show')) ui.phone.show(P, o || { time: g.data.CLOCK[state.beat] || P.lock.time }); g.log('phone show'); }
  // now = true면 연출 없이 바로 닫음(UI hide(true)) — 조기 엔딩·체크포인트
  function phoneHide(now) {
    if (!phoneOpen) return;
    phoneOpen = false; phoneReadT = null; readClosing = false;
    if (ui.phone && has(ui.phone, 'hide')) { try { ui.phone.hide(!!now); } catch (e) { /* */ } }
    g.log('phone hide');
  }
  // '1'이 꺼지는 휴대폰(b0336): ui.phone.read(PHONE, { time, ms })는 스스로 닫히지 않고, 돌려준 Promise는 닫혀야 resolve.
  // E → ui.phone.hide(): '1'이 꺼지기 전이면 UI가 꺼지는 걸 다 보여 준 뒤 0.7초 뒤에 닫음. 닫히면(resolve) 끝난 것으로(phoneReadDone)
  function phoneRead(P, o = {}) {
    phoneOpen = true; phoneReadT = state.t; readClosing = false;
    const t0 = phoneReadT;
    let started = false;
    if (ui.phone && has(ui.phone, 'read')) {
      try {
        const pr = ui.phone.read(P, o);
        if (pr && typeof pr.then === 'function') {
          started = true;
          pr.then(() => { if (phoneReadT === t0) { phoneOpen = false; phoneReadT = null; readClosing = false; g.log('phone read done'); } }, () => {});
        }
      } catch (e) { console.error('[ch2] phone.read', e); }
    }
    if (!started) { phoneOpen = false; phoneReadT = null; }   // 휴대폰 UI가 없으면 바로 끝난 것으로
    g.log('phone read', o.ms || null);
  }
  // read가 끝났나: Promise가 resolve됐거나, 닫기를 부른 뒤 UI가 더는 열려 있지 않음(resolve를 주지 않는 UI 대비)
  const phoneReadDone = () => phoneReadT == null || (readClosing && ui.phone && has(ui.phone, 'isOpen') && !ui.phone.isOpen());

  // ───────── 반사 전용 인물 ─────────
  const ML = () => (r.layers && r.layers.mirror != null ? r.layers.mirror : MIRROR.layer);
  function mirrorOnly(obj, on = true) {
    if (!obj) return;
    const n = on ? ML() : 0;
    boostMats(obj, on && obj.userData.kind !== 'guest');   // 손님은 반사 속에서도 '구멍'(검정) 그대로
    if (has(obj.userData, 'setLayer')) { try { obj.userData.setLayer(n); return; } catch (e) { /* */ } }
    obj.traverse(o => o.layers.set(n));
  }
  // 반사 전용 인물 재질 밝기 × MIRROR.figBoost: 어두운 옷이 검은 창 앞에서 '있는 컷·없는 컷'이 같아 보이던 것.
  // 재질은 props 캐시를 여러 인물이 같이 쓰므로 이 인물만의 복제(userData.own → 인물 dispose()가 지움)를 만들어 바꿔 끼움. 끄면 원래 재질로
  function boostMats(obj, on) {
    const k = MIRROR.figBoost || 1;
    obj.traverse(c => {
      if (!c.isMesh) return;
      if (on) {
        if (c.userData.mb0 || !c.material || k === 1) return;
        const src = c.material, arr = Array.isArray(src) ? src : [src];
        const cl = arr.map(m => {
          if (!m || !m.color || !m.isMaterial) return m;
          const n = m.clone();
          if (Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile')) n.onBeforeCompile = m.onBeforeCompile;
          if (Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey')) n.customProgramCacheKey = m.customProgramCacheKey;
          n.color.multiplyScalar(k);
          n.userData = { ...(m.userData || {}), own: true, mboost: true };
          return n;
        });
        c.userData.mb0 = src;
        c.material = Array.isArray(src) ? cl : cl[0];
      } else if (c.userData.mb0) {
        const cur = c.material;
        c.material = c.userData.mb0; c.userData.mb0 = null;
        for (const m of [].concat(cur)) if (m && m.userData && m.userData.mboost) m.dispose();
      }
    });
  }
  // 반사 속 지우(crew): 플레이어 자리·방향에 매 스텝
  let crew = null;
  function updateCrew() {
    if (!crew) { crew = k.makeFigure('crew'); g.scene.add(crew); mirrorOnly(crew); }
    // props crew.place(x, 발 y, z, yaw, { eye, pitch }): 눈높이(웅크림)·고개·걸음까지 맞춤. 없으면 자리·방향만
    if (has(crew.userData, 'place')) crew.userData.place(player.pos.x, player.pos.y, player.pos.z, player.yaw, { eye: player.eye, pitch: player.pitch });
    else { crew.position.set(player.pos.x, player.pos.y, player.pos.z); crew.rotation.y = player.yaw; }
    if (has(crew.userData, 'setLamp')) { const on = !!(state.flashlight && r.flashlight.on); if (crew.userData._lamp !== on) { crew.userData._lamp = on; crew.userData.setLamp(on); } }
  }
  // 2호차 4초 '만석'(§5 b0326): 좌석마다 얼굴 없는 승객, 반사 전용. 덩어리 셋 자리는 비움. 그중 하나는 1985년 제모
  let crowd = null;
  function ensureCrowd() {
    if (crowd) return crowd;
    const skip = ['seatBlobA', 'seatBlobB', 'seatBlobC'].map(n => ANCHORS[n]);
    const seats = seatsOf('c2').filter(s => !skip.some(b => Math.abs(b[0] - s.x) < 0.4 && Math.abs(b[2] - s.z) < 0.4));
    const pick = seats.filter((s, i) => (i * 5) % 8 < 5);   // 48자리 중 30자리쯤(띄엄띄엄)
    const capIndex = Math.min(11, pick.length - 1);
    // props crowdSeated: 한 번에 여러 자리(InstancedMesh, draw call 4) — positions = [[x, 바닥 y, z, yaw]], capIndex = 1985년 제모(박만수)
    const o = k.makeFigure('crowdSeated', { count: pick.length, positions: pick.map(s => [s.x, TRAIN.floorY, s.z, s.yaw]), capIndex });
    o.position.set(0, 0, 0); o.visible = false; g.scene.add(o); mirrorOnly(o);
    const head = i => (has(o.userData, 'headAt') ? o.userData.headAt(i) : null) || V(pick[i].x, RULES.seat.headY, pick[i].z);
    crowd = pick.map((s, i) => ({ obj: o, i, seat: s, cap: i === capIndex, head: () => head(i), hide: b => { if (has(o.userData, 'setHidden')) o.userData.setHidden(i, b); } }));
    return crowd;
  }
  // 보일 때마다 한 명도 빠지지 않은 만석으로(앞 판에 '정해져' 빠진 사람도 다시)
  function showCrowd(on) { const C = ensureCrowd(); if (on) for (const c of C) c.hide(false); if (C[0]) C[0].obj.visible = !!on; }
  // b0336 '뒤에 선 것': game의 손님은 잡아 두고(guestHold) 같은 모습의 반사 전용 인물을 behind1~3으로 깜빡일 때마다 옮김
  let behind = null;
  function behindAt(anchor, pose) {
    if (!behind) { behind = k.makeFigure('guest'); g.scene.add(behind); mirrorOnly(behind); }
    if (!anchor) { behind.visible = false; return null; }
    const p = A(anchor);
    behind.position.set(p.x, p.y, p.z);
    behind.rotation.y = g.yawTo(player.pos.x - p.x, player.pos.z - p.z);
    if (has(behind.userData, 'setPose')) behind.userData.setPose(pose || 'facing');
    behind.visible = true; behind.updateMatrixWorld(true);
    return behind;
  }

  // ───────── 반사 판정 도우미 (§3.4) ─────────
  const ray = new THREE.Raycaster();
  const _c = new THREE.Vector3(), _d = new THREE.Vector3(), _f = new THREE.Vector3();
  const camPos = () => r.camera.getWorldPosition(_c);
  // 시선 C → 가상 위치 Vt가 지금 칸 side 창 띠를 지나는가. 지나면 그 선 위, 유리 바로 안쪽 점과 반경 비율
  function through(p, side) {
    const Vt = mirrorPos(p, side), C = camPos().clone(), z0 = MZ[side];
    const dz = Vt.z - C.z; if (Math.abs(dz) < 1e-4) return null;
    const t = (z0 - C.z) / dz; if (!(t > 0 && t < 1)) return null;
    const P = V(C.x + (Vt.x - C.x) * t, C.y + (Vt.y - C.y) * t, z0);
    const car = TRAIN.cars[cur]; if (P.x < car.x0 + 0.05 || P.x > car.x1 - 0.05 || P.y < WIN[0] || P.y > WIN[1]) return null;
    const dv = Math.hypot(Vt.x - C.x, Vt.y - C.y, Vt.z - C.z);
    // 기둥(창 사이 벽)에 가리나: 벽 바깥 면까지 광선(유리 면은 뺌)
    const tOut = (OUTZ[side] - C.z) / dz;
    _d.set(Vt.x - C.x, Vt.y - C.y, Vt.z - C.z).normalize();
    ray.set(C, _d); ray.near = 0; ray.far = Math.max(0, dv * tOut + 0.01);
    const skip = new Set([glassOf('S'), glassOf('N'), M.S.mesh, M.N.mesh].filter(Boolean));
    let hits = [];
    try { hits = ray.intersectObjects(world.occluders || [], true); } catch (e) { hits = []; }
    if (hits.some(h => h.object.visible && !skip.has(h.object) && h.distance > dv * t - 0.25)) return null;   // 유리 면 언저리(벽 두께)만 봄 — 객실 안 물건은 r이 따로 잼
    const back = Math.min(0.15, dv * t * 0.5);               // 유리 바로 안쪽(객실 쪽)
    const Pin = V(P.x - _d.x * back, P.y - _d.y * back, P.z - _d.z * back);
    return { V: Vt, P: Pin, k: (dv * t - back) / dv, dv };
  }
  // 반사 속 p(가상 위치)가 손전등 원 안인 정도. 두 면 중 큰 값. strength(기본 세기, 섬광 전) 0.5 아래 면은 0
  // 그 면 유리를 손전등 가운데가 실제로 맞히는 동안(hitT > 0)만 — 통로를 비출 때 원 가장자리가 창에 걸린 것으로 수칙 2가 나지 않게
  function mirrorLit(p, o = {}) {
    if (!p || !state.flashlight || !r.flashlight.on) return 0;
    const rad = o.radius || 0.3, minS = o.minStrength != null ? o.minStrength : RULES.window.minStrength;
    let best = 0; camPos(); r.camera.getWorldDirection(_f);
    for (const side of SIDES) {
      if (M[side].base < minS || !(M[side].hitT > 0)) continue;
      const Vt = mirrorPos(p, side);
      _d.set(Vt.x - _c.x, Vt.y - _c.y, Vt.z - _c.z);
      const dv = _d.length(); if (o.maxDist && dv > o.maxDist) continue;
      if (_d.normalize().dot(_f) < 0.74) continue;            // 손전등 원은 화면 가운데쯤(빠른 거름)
      const T = through(p, side); if (!T) continue;
      const v = r.inFlashlight(T.P, rad * T.k);
      if (v > best) best = v;
    }
    return best;
  }
  // 창에 비친 p가 화면에 보이는 정도. eff(섬광까지 친) 세기 0.5 아래 면은 0 — '창에서 봤다'
  function mirrorSeen(p, o = {}) {
    if (!p) return 0;
    const rad = o.radius || 0.3, minS = o.minStrength != null ? o.minStrength : RULES.window.minStrength;
    let best = 0; camPos(); r.camera.getWorldDirection(_f);
    for (const side of SIDES) {
      if (M[side].eff < minS) continue;
      const Vt = mirrorPos(p, side);
      _d.set(Vt.x - _c.x, Vt.y - _c.y, Vt.z - _c.z).normalize();
      if (_d.dot(_f) < 0.3) continue;
      const T = through(p, side); if (!T) continue;
      const v = r.onScreen(T.P, rad * T.k);
      if (v > best) best = v;
    }
    return best;
  }
  // 어디로든(맨눈·창) 보이나 — 순간이동은 이게 거짓일 때만(손님 원칙)
  const mirrorVis = p => !!p && mirrorSeen(p, { minStrength: 0.05 }) > 0;   // 창에 조금이라도 비쳐 보이나(반사 전용 인물을 놓고 치울 때)
  const visAny = p => !!p && (g.seen(p) || mirrorVis(p));
  const headOfObj = (o, hy = 1.5) => { if (!o) return null; const p = new THREE.Vector3(); o.getWorldPosition(p); p.y += (o.userData.headY != null ? o.userData.headY : hy); return p; };

  // 처음 보여 주는 반사: 지금 칸 좌석 중 '창에 비친 그 자리'가 화면에 가장 잘 들어오는 곳(섬광으로 지워지는 면은 뺌 — mirrorSeen이 eff로 거름).
  // prefer(앵커 자리)가 revealMin을 넘으면 그 자리. 아무 데도 안 보이면 null(아직 창을 안 봄)
  function windowSeat(car, prefer) {
    const hy = MIRROR.seatHeadY, min = MIRROR.revealMin;
    const sideOf = z => (z < TRAIN.z.aisle ? 'S' : 'N');
    if (prefer) {
      const v = mirrorSeen(V(prefer.x, hy, prefer.z));
      if (v >= min) return { x: prefer.x, z: prefer.z, side: sideOf(prefer.z), yaw: sideOf(prefer.z) === 'S' ? Math.PI : 0, v, prefer: true };
    }
    let best = null, bv = 0;
    for (const s of seatsOf(car || cur)) {
      if (Math.hypot(s.x - player.pos.x, s.z - player.pos.z) < 0.7) continue;
      const v = mirrorSeen(V(s.x, hy, s.z));
      if (v > bv) { bv = v; best = s; }
    }
    return best && bv >= min ? { ...best, v: bv } : null;
  }
  // b0326 '만석': 칸 길이 방향(또는 창)을 보고 있어 불이 켜지면 창 속 승객들이 실제로 화면에 들어오나 — 객실등이 꺼져 있어도 기하로 잼.
  // 손전등 가운데가 맞히는 면은 켜지는 순간 지워지므로 뺌. 셋째마다 하나씩 표본(가벼움)
  function crowdInView() {
    const C = ensureCrowd(); let n = 0;
    camPos(); r.camera.getWorldDirection(_f);
    for (let i = 0; i < C.length; i += 3) {
      const p = C[i].head();
      for (const side of SIDES) {
        if (lastHits[side]) continue;
        const Vt = mirrorPos(p, side);
        _d.set(Vt.x - _c.x, Vt.y - _c.y, Vt.z - _c.z).normalize();
        if (_d.dot(_f) < 0.35) continue;
        const T = through(p, side); if (!T) continue;
        if (r.onScreen(T.P, 0.2 * T.k) > 0.15) { n++; break; }
      }
    }
    return n;
  }

  // 반사 수칙 감시(수칙 2 등): watchLit과 같은 누적(켜지면 +dt, 꺼지면 −dt/2) → warn → violate. 비트가 바뀌면 비움(beforeEnter)
  const mw = new Map();
  function mwatch(key, cfg) { const w = Object.assign({ acc: 0, warned: false, fired: false, warnAt: RULES.window.warn, violateAt: RULES.window.violate, maxDist: RULES.window.maxDist }, cfg); mw.set(key, w); return w; }
  function updateMwatch(dt) {
    for (const [key, w] of mw) {
      if (w.fired) continue;
      if (w.linked && w.linked()) { w.fired = true; continue; }
      if ((w.when && !w.when()) || (w.defer && w.defer())) { w.acc = Math.max(0, w.acc - dt * 0.5); continue; }
      const ps = [].concat(w.target() || []);
      let v = 0, who = null;
      for (const it of ps) { const p = it && it.p ? it.p : it; const x = mirrorLit(p, { maxDist: w.maxDist, minStrength: w.minStrength }); if (x > v) { v = x; who = it; } }
      const on = v > 0.5;
      w.acc = on ? w.acc + dt : Math.max(0, w.acc - dt * 0.5);
      if (on) w.who = who;
      if (!w.warned && w.acc >= w.warnAt) { w.warned = true; g.warn(); if (w.onWarn) w.onWarn(w.who); g.log('mwarn', key); }
      else if (w.warned && w.acc < 0.1) w.warned = false;
      if (w.acc >= w.violateAt) {
        w.fired = true; g.log('mviolate', key);
        if (w.onViolate) w.onViolate(w.who);
        if (w.rule) { if (w.once) g.violateOnce(w.once, w.rule); else g.violate(w.rule); }
      }
    }
  }
  // '창에서 봤다'(onScreen(가상) > 0.6을 0.3초): 한 번만 cb
  const seenW = new Map();
  function onSeenInWindow(key, target, cb) { seenW.set(key, { t: 0, target, cb }); }
  function updateSeenW(dt) {
    for (const [key, w] of seenW) {
      const p = w.target(); if (!p) { w.t = 0; continue; }
      w.t = mirrorSeen(p) > MIRROR.seeOnScreen ? w.t + dt : 0;
      if (w.t >= MIRROR.seeHold) { seenW.delete(key); g.log('seen in window', key); w.cb(); }
    }
  }

  // ───────── 반사 세기 · 섬광 (매 스텝) ─────────
  const glareCool = { S: 0, N: 0 };
  let lastHits = { S: false, N: false };
  function centerHits() {
    const out = { S: false, N: false };
    if (!state.flashlight || !r.flashlight.on || state.cctv != null) return out;
    const gl = SIDES.map(s => M[s].mesh || glassOf(s)).filter(Boolean);
    if (!gl.length) return out;
    let hit = null;
    if (has(r, 'centerHit')) hit = r.centerHit(gl, 6);
    else {
      r.camera.getWorldPosition(_c); r.camera.getWorldDirection(_d);
      ray.set(_c, _d); ray.near = 0; ray.far = 6;
      let hs = []; try { hs = ray.intersectObjects([...gl, ...(world.occluders || [])], true); } catch (e) { hs = []; }
      const h = hs.find(h => h.object.visible || gl.includes(h.object)); hit = h && gl.includes(h.object) ? h.object : null;
    }
    if (hit) for (const s of SIDES) if (hit === (M[s].mesh || glassOf(s))) out[s] = true;
    return out;
  }
  function updateMirrors(dt) {
    const lit = carLit(cur), bright = outsideBright();
    const hits = centerHits();
    lastHits = hits;
    for (const side of SIDES) {
      const m = M[side];
      // 바깥 밝기는 1초에 걸쳐(터널로 들어가며 창이 서서히 거울이 됨), 객실등은 즉시
      const outT = bright ? MIRROR.lit.stop : MIRROR.lit.dark;
      m.outB += clamp(outT - m.outB, -dt, dt);
      m.base = lit ? m.outB : MIRROR.unlit;
      if (hits[side]) { m.k = Math.max(0, m.k - dt / MIRROR.flashDown); m.hitT += dt; }
      else { m.k = Math.min(1, m.k + dt / MIRROR.flashUp); m.hitT = 0; }
      m.eff = m.base * m.k;
      const gl = hits[side] && m.base > 0.05;
      if (gl !== m.glare) {
        m.glare = gl;
        if (has(r, 'glare') && m.id != null) { try { r.glare(m.id, gl); } catch (e) { /* */ } }
        // 소리 자막(§8.2): 바라보는 그 창이므로 방향 화살표 없이
        if (gl && m.base > 0.5 && state.t > glareCool[side]) { glareCool[side] = state.t + 1.2; g.sfx('glare', { volume: 0.5 }); g.caption('창이 하얗게 지워진다', 1400); }
      }
      if (has(r, 'setMirrorStrength') && m.id != null) { try { r.setMirrorStrength(m.id, m.eff); } catch (e) { /* */ } }
    }
  }

  // ───────── 손전등이 떨리다 죽음 (b0336 5번이 가짜로 바뀌는 순간) ─────────
  // flick초 떨림(renderer.flashlight.flicker) → off초 꺼짐(매 스텝 on = false로 누름 — F를 눌러도) → 켜던 상태로 돌아오며 한 번 더 떨림
  let fout = null;
  function flashOut(off = RULES.flashOut.off, flick = RULES.flashOut.flicker) {
    try { r.flashlight.flicker(flick + 0.1); } catch (e) { /* */ }
    fout = { a: state.t + flick, b: state.t + flick + off };
    g.log('flash out', off);
  }
  function updateFlashOut() {
    if (!fout) return;
    if (state.t >= fout.b) {
      fout = null;
      r.flashlight.on = !!state.flashlight;
      if (state.flashlight) { try { r.flashlight.flicker(0.3); } catch (e) { /* */ } }
      g.log('flash back');
      return;
    }
    if (state.t >= fout.a && r.flashlight.on) r.flashlight.on = false;
  }
  function flashOutStop() { if (!fout) return; fout = null; r.flashlight.on = !!state.flashlight; }

  // ───────── 흔들림 · 소리 ─────────
  let trainSent = '';
  const sameTrain = (a, b) => (!a && !b) || (!!a && !!b && Math.abs((a.speed || 0) - (b.speed || 0)) < 0.01 && !!a.bridge === !!b.bridge && !!a.idle === !!b.idle
    && (!a.pos === !b.pos) && (!a.pos || (Math.abs(a.pos.x - (b.pos.x ?? b.pos[0])) < 0.01 && Math.abs(a.pos.z - (b.pos.z ?? b.pos[2])) < 0.01)));
  function updateTrain(dt, mode) {
    const v = speed();
    // 카메라 롤 ±0.4°(0.9Hz) × 속도 비율 + 레일 이음매(18m)마다 아주 작은 덜컹 — 설정 '흔들림'
    const sh = k.opt ? k.opt.shake : 1;
    const ratio = clamp(v / RUN.tunnel, 0, 1);
    const s = dist();
    if (Math.floor(s / TRAIN.carLen) !== run.lastJoint) { run.lastJoint = Math.floor(s / TRAIN.carLen); if (v > 2) run.bump = 1; }
    run.bump = Math.max(0, run.bump - dt / 0.18);
    player.roll = mode === 'play' && run.walk === 'train'
      ? (Math.sin(state.t * 2 * Math.PI * RUN.sway.hz) * RUN.sway.rollDeg * ratio + run.bump * 0.15 * Math.sin(run.bump * 9)) * DEG * sh : 0;
    // 소리: 상태가 바뀔 때만. 소리 모듈이 trainState를 주면 그것과 비교(게임오버가 열차 소리를 끈 뒤 다시 하기에도 다시 부르게)
    // 타기 전 승강장·계단참이면 바깥에서 듣는 소리(pos = 3호차)
    const want = mode === 'play' && run.sound !== false ? { speed: Math.round(v * 2) / 2, bridge: !!run.bridge, idle: v < 0.05 } : null;
    if (want && !flags().boarded && player.pos.z < TRAIN.z.outS) want.pos = { x: (TRAIN.cars.c3.x0 + TRAIN.cars.c3.x1) / 2, y: TRAIN.floorY + 1.2, z: TRAIN.z.aisle };
    const sig = JSON.stringify(want);
    const cur = 'trainState' in audio ? audio.trainState : undefined;
    const same = cur === undefined ? sig === trainSent : sameTrain(cur, want);
    if (!same && has(audio, 'train')) { trainSent = sig; try { audio.train(want); } catch (e) { /* */ } }
  }
  function trainSound(on) { run.sound = on ? undefined : false; if (!on && has(audio, 'train')) { trainSent = 'null'; try { audio.train(null); } catch (e) { /* */ } } }

  // ───────── 손님 단계 (§7) ─────────
  const v1 = () => { const c = g.carry; return c && isFinite(+c.v) ? Math.max(0, Math.floor(+c.v)) : 0; };
  const onPlatform = () => !flags().boarded;
  const GS = [
    { get a() { return onPlatform() && v1() === 0 ? 'guestPlatform' : 'g0'; }, pose: 'back', get yaw() { return onPlatform() && v1() === 0 ? EAST : WEST; } },
    { get a() { return 'g1' + cur; }, pose: 'glass', yaw: EAST },
    { get a() { return 'g2' + cur; }, pose: 'facing', yaw: EAST },
    { a: 'g0', pose: 'stoop', yaw: 0 },
  ];
  let guestAt = null;
  const event = { on: false };
  function onGuest(stage, near) {
    guestAt = near ? null : GS[stage] && GS[stage].a;
    mirrorOnly(g.guest.obj, stage === 2 && !near);      // 2단계 = 반사 전용. 게임오버(가까이)는 맨눈에
  }
  function followGuest() {
    const G = g.guest;
    if (event.on || G.held || G.hidden || G.stage < 0 || G.stage > 2) return;
    const want = GS[G.stage].a;
    if (want === guestAt) return;
    const oldH = headOfObj(G.obj, 1.78), nh = A(want); if (!nh) return;
    nh.y += 1.78;
    // 칸을 건너면 안 볼 때(onScreen < 0.1, 창 포함) 따라 옮김 — 움직이는 순간은 0초
    if (r.onScreen(oldH) < 0.1 && r.onScreen(nh) < 0.1 && !(mirrorSeen(oldH, { minStrength: 0.05 }) > 0) && !(mirrorSeen(nh, { minStrength: 0.05 }) > 0)) {
      k.guestPlace(G.stage); g.log('guest follow', want);
    }
  }

  // ───────── 연결문 꾹 E (1.0초) — 수칙 4·6 ─────────
  let hold = null;
  function startHold(id) {
    const gid = GANG_OF[id]; if (!gid || gangIsOpen(gid)) return;
    hold = { id, gid, t: 0, rattle: 0, warned: false, stopped0: !moving() };   // 정차 중에 시작한 꾹은 누르는 사이 출발해도 봐줌(수칙 6 없음)
  }
  function updateHold(dt) {
    if (!hold) return;
    const tg = k.target ? k.target() : null;
    if (!g.input.down('use') || !tg || tg.id !== hold.id || state.mode !== 'play' || !state.control) { hold = null; ui.hold(0); return; }
    hold.t += dt;
    ui.hold(Math.min(1, hold.t / RULES.gangHold));
    const running = moving() && !hold.stopped0;
    if (running) {                                     // 달리는 중: 문이 덜컥거림 + 경고(수칙 6)
      hold.rattle -= dt;
      if (hold.rattle <= 0) { hold.rattle = 0.32; audio.play('door', { pos: gangPos(hold.gid), lock: true, volume: 0.5 }); }
      if (!hold.warned) { hold.warned = true; g.warn(); }
    }
    if (hold.t < RULES.gangHold) return;
    const { gid } = hold; hold = null; ui.hold(0);
    gangOpen(gid);
    g.ev.gangOpen = (g.ev.gangOpen || 0) + 1;
    // 한 행동이 두 줄에 걸리면 더 구체적인 줄 하나만(4 > 6)
    const b = state.beat;
    if (gid === 'g32' && (b === 'b0326' || b === 'b0331')) {
      g.violateOnce('gang4:' + b, 4);
      flags().c3dark = true;                            // 연결문 너머 3호차는 불이 꺼져 있고 아무도 없다
      g.log('rule4 gangway');
      g.run(function* () {                              // 문은 저절로 닫힘(통로에 서 있으면 비킬 때까지)
        yield 2.5;
        yield g.until(() => !inGap('g32', 0.2));
        gangClose('g32');
      }, 'persist');
    } else if (running) g.violateOnce('gang6:' + gid + ':' + b, 6);
    g.log('gangway open', gid, running ? 'running' : 'stopped');
  }

  // ───────── 상호작용 ─────────
  function cabRule(id) {
    const c = CAB_OF[id];
    g.log('cab door', c, cabSt[c] ? 'locked' : 'open');
    if (!cabSt[c]) { const o = cab(c); if (has(o, 'open')) { try { o.open(); } catch (e) { /* */ } } audio.play('door', { pos: A(id === 'cabDoor1' ? 'cabDoor1' : 'g0') }); }
    else audio.play('door', { pos: id === 'cabDoor1' ? A('cabDoor1') : A('g1c3'), lock: true, volume: 0.6 });
    g.violateOnce('cab7:' + c + ':' + state.beat, 7);   // 두드리지도 열지도 마시오
  }

  // ───────── 체크포인트 ─────────
  let initScenery = null;
  try { initScenery = SC() && has(SC(), 'snapshot') ? SC().snapshot() : null; } catch (e) { initScenery = null; }
  const runKeys = ['at', 'arriving', 'leaveS', 'v', 's', 'want', 'stopS', 'bridge', 'stopKey', 'walk'];
  function snap() {
    let sc = null; try { sc = SC() && has(SC(), 'snapshot') ? SC().snapshot() : null; } catch (e) { sc = null; }
    const rs = {}; for (const kk of runKeys) rs[kk] = run[kk];
    let ws = null; try { ws = has(world, 'snapshot') ? world.snapshot() : null; } catch (e) { ws = null; }
    return { ch2: { car: cur, doors: { ...doorSt }, gang: { ...gangSt }, cab: { ...cabSt }, scenery: sc, run: rs, world: ws } };
  }
  function applySnap(o, f) {
    const s = o || {};
    for (const kk of runKeys) if (s.run && kk in s.run) run[kk] = s.run[kk];
    run.arriving = run.arriving || null; run.sound = undefined; run.lastJoint = Math.floor(dist() / TRAIN.carLen); run.bump = 0;
    // world가 한 번에 되돌리면(문짝 위치·연결문·운전실·풍경 — 애니메이션 없이) 그걸 쓰고, 상태 표만 맞춤
    if (s.world && has(world, 'restore')) {
      try { world.restore(s.world); } catch (e) { console.error('[ch2] world.restore', e); }
      doorSt.side = s.doors ? s.doors.side : null; doorSt.which = s.doors ? s.doors.which : null; doorSt.exit = !!(s.doors && s.doors.exit);
      for (const id of ['g32', 'g21']) gangSt[id] = !!(s.gang && s.gang[id]);
      for (const id of ['c1', 'c3']) cabSt[id] = !s.cab || s.cab[id] !== false;
    } else {
      if (s.scenery && SC() && has(SC(), 'restore')) { try { SC().restore(s.scenery); } catch (e) { console.error('[ch2] scenery.restore', e); } }
      // 문: 저장된 대로(닫힌 채면 닫기)
      if (s.doors && s.doors.side) { closeDoors(); openDoors(s.doors.side, s.doors.which); } else closeDoors();
      allowExit(!!(s.doors && s.doors.exit));
      for (const id of ['g32', 'g21']) { const on = !!(s.gang && s.gang[id]); gangSt[id] = !on; if (on) gangOpen(id, true); else gangClose(id, true); }
      for (const id of ['c1', 'c3']) cabLock(id, !s.cab || s.cab[id] !== false);
    }
    run.lastJoint = Math.floor(dist() / TRAIN.carLen);
    setWalk(f && f.boarded ? 'train' : 'platform');
    setCar(s.car || carOfX(player.pos.x) || 'c3', true);
    hold = null; ui.hold(0); phoneHide(true); flashOutStop();
    event.on = false; behindAt(null); showCrowd(false); trainSent = '';
    armMirrors();
    syncProps();
  }
  // 디버그 점프: 그 비트를 시작하기 좋은 열차 상태(비트 표 순서대로 앞 비트가 끝난 모양).
  // 정차역 비트(b0322·b0331·end)는 그 역에 실제로 선 채로 시작한다(시계·할 일이 정차 뒤에 바뀌므로), 달리는 비트는 앞 역에서 막 떠난 채로
  const JUMP_AT = { b0322: ['saeteo', false], b0326: ['saeteo', true], b0331: ['angol', false], b0336: ['angol', true], end: ['binteo', false] };
  function jumpTo(id) {
    const i = BI(id), f = flags();
    run.arriving = null; run.stopS = null; run.bridge = false; mw.clear(); seenW.clear();
    if (i <= 0) { reset(); return; }
    applySnap({ doors: { side: null }, gang: {}, cab: {}, run: { at: 'platform', v: 0, s: run.s, want: 0, stopKey: null, walk: 'train' } }, { boarded: true });
    f.boarded = true; f.phone = id === 'end' ? 'placed' : 'held';
    setWalk('train');
    const [from, go] = JUMP_AT[id] || ['solgogae', false];
    const S = SC();
    if (has(S, 'at')) { try { S.at(from); } catch (e) { /* */ } }
    run.s = dist(); run.v = 0; run.leaveS = run.s;
    run.stopKey = from === 'solgogae' ? null : from; run.at = from === 'solgogae' ? 'platform' : 'stop';
    if (i >= BI('b0322')) { f.clip2 = true; f.rulesRead = true; f.departed = true; f.departS = run.s - 1000; if (go) depart(); }
    if (i >= BI('b0336')) f.fake5 = false;
    syncProps();
  }
  function reset() {
    if (initScenery && SC() && has(SC(), 'restore')) { try { SC().restore(initScenery); } catch (e) { /* */ } }
    Object.assign(run, { at: 'platform', arriving: null, leaveS: 0, v: 0, s: 0, want: 0, stopS: null, bridge: false, stopKey: null, lastJoint: 0, bump: 0, sound: undefined });
    closeDoors(); allowExit(false);
    gangSt.g32 = gangSt.g21 = true; gangClose('g32', true); gangClose('g21', true);
    cabLock('c1', true); cabLock('c3', true);
    setWalk('platform'); setCar('c3', true);
    hold = null; ui.hold(0); phoneHide(true); flashOutStop(); mw.clear(); seenW.clear();
    event.on = false; behindAt(null); showCrowd(false); trainSent = '';
    syncProps();
  }

  // 구역 이름: platform·c3·c2·c1·outside
  const zoneOn = z => {
    const f = flags();
    if (z === 'platform') return !platformGone();
    if (z === 'c3') return !f.c3dark;
    if (z === 'c2') return beatI() < B0326 || !!f.c2flash || !!f.c2lit;    // 03:26부터 2호차 객실등 꺼짐(4초 '만석'만 켜짐)
    return true;
  };

  const api = {
    // 칸·반사
    car: () => cur, carOf: carOfX, mirrorPos, mirrorLit, mirrorSeen, mirrorVis, visAny, mirrorOnly,
    mirrorStrength: side => M[side].eff, mirrorBase: side => M[side].base, glassHitT: side => M[side].hitT,
    mwatch, unmwatch: key => mw.delete(key), mwatchOf: key => mw.get(key) || null, onSeenInWindow, seatsOf,
    showCrowd, crowd: () => ensureCrowd(), behindAt, behindObj: () => behind, windowSeat, crowdInView, armMirrors, mirrorsArmed: () => mirrorsArmed,
    resetGlassHit: side => { for (const sd of side ? [side] : SIDES) M[sd].hitT = 0; },
    flashOut, flashOutStop, flashOutOn: () => !!fout, centerHitSide: side => !!lastHits[side],
    // 열차
    arrive, depart, sceneryMode, stopped, trainSpeed: speed, trainMoving: moving, outsideBright, trainSound, platformGone, stopOffset,
    openDoors, closeDoors, bounceDoors, allowExit, doorsOpen, doorSide: () => doorSt.side, doorWhich: () => doorSt.which, doorExit: () => doorSt.exit, inDoorBox, atThreshold, doorBoxes,
    gangOpen, gangClose, gangIsOpen, inGap, cabLock, cabLocked: id => cabSt[id], setWalk,
    // 물건
    phoneShow, phoneHide, phoneRead, phoneReadDone, phoneIsOpen: () => phoneOpen, phoneReading: () => phoneOpen && phoneReadT != null, phoneClosing: () => readClosing, syncProps, showSeatPhone,
    // 사건
    event, headOfObj,
    beatReset() { mw.clear(); seenW.clear(); hold = null; ui.hold(0); },   // 비트가 바뀔 때(beats.beforeEnter)
    runState: () => ({ ...run, speed: speed(), s: dist(), moving: moving(), bright: outsideBright(), car: cur, M: { S: { ...M.S, mesh: undefined }, N: { ...M.N, mesh: undefined } } }),
  };
  syncProps();

  return {
    api,
    startViolations: () => Math.max(0, v1() - 1),          // 2장 시작 위반 = max(0, 1장 끝 위반 − 1). 저장이 없으면 0
    flags: () => ({ boarded: false, phone: 'floor', clip2: false, rulesRead: false, departed: false, departS: 0, fake5: false, c3dark: false, c2flash: false,
      opened: !!(g.carry && g.carry.flags && g.carry.flags.doorOpened) }),
    snapshot: snap,
    restore(s) { applySnap(s.ch2, s.flags); },
    reset,
    jump: jumpTo,

    // 조명: 위반 1 = 지금 칸 형광등 절반, 위반 2 = 지금 칸 붉은 비상등(§6)
    zoneOn,
    zoneLevel: z => z === 'platform' ? 0.25 : 1,
    zoneEmergency: z => z === cur && state.violations >= 2,
    half: { get zone() { return cur; }, on: () => state.violations === 1 },

    // 손님
    guestStages: GS,
    stareZones: () => [cur],
    stare: stage => stage === 1 && !event.on,              // 2단계는 반사 전용 → 맨눈 응시 깜빡임 없음
    guestSolid: stage => stage !== 2,
    onGuest,
    doorway: null,

    // 수칙지: 03:36 가짜 5번이 통째로 바뀜. 새 수칙지를 줍기 전엔 들고 온 1장 수칙지(탑승하면 7번에 빨간 줄)
    clipReplace: f => f.fake5 ? { n: RULEBOOK.fake5.n, text: RULEBOOK.fake5.text, font: RULEBOOK.fake5.font } : null,
    clipState(st) {
      if (flags().clip2) return st;
      return {
        title: RULEBOOK1.title, preface: RULEBOOK1.preface, stamp: RULEBOOK1.stamp, redNote: RULEBOOK1.redNote,
        lines: RULEBOOK1.lines.map(l => ({ n: l.n, text: l.text, font: l.font, struck: l.n === 7 && !!flags().boarded })),
      };
    },

    // E: 휴대폰 화면이 떠 있으면 닫기. read 중이면 UI에 닫기를 부탁(꺼지는 '1'을 다 보여 준 뒤 UI가 닫고 resolve)
    onUse() {
      if (!phoneOpen) return false;
      if (phoneReadT != null) {
        if (!readClosing) { readClosing = true; if (ui.phone && has(ui.phone, 'hide')) { try { ui.phone.hide(); } catch (e) { /* */ } } g.log('phone read close', +(state.t - phoneReadT).toFixed(2)); }
        return true;
      }
      phoneHide(); return true;
    },
    label(id) {
      const f = flags();
      switch (id) {
        case 'phone': return phoneSt() === 'floor' ? '휴대폰 줍기' : '';
        case 'clip2': return f.clip2 ? '' : '수칙지 줍기';
        case 'gang32': case 'gang21': return gangIsOpen(GANG_OF[id]) ? '' : moving() ? '연결문 (운행 중)' : '연결문 (꾹)';
        case 'cabDoor1': return cabSt.c1 ? '운전실 문' : '운전실 문 열기';
        case 'cabDoor3': return cabSt.c3 ? '운전실 문' : '운전실 문 열기';
        case 'phonePlace': return f.phoneReady && phoneSt() === 'held' ? '휴대폰 두기' : '';   // b0336 철교에서
        case 'boardDoor': return '';
        default: return undefined;
      }
    },
    interact(id) {
      const f = flags();
      switch (id) {
        case 'phone':
          if (phoneSt() !== 'floor') return;
          f.phone = 'held'; syncProps(); g.sfx('phoneBuzz', { volume: 0.6 }); phoneShow(g.data.PHONE); g.ev.phone = (g.ev.phone || 0) + 1;
          break;
        case 'clip2':
          if (f.clip2) return;
          f.clip2 = true; syncProps(); g.log('clip2 picked');
          if (!g.clipOpen()) k.toggleClip(); else g.refreshClipboard();   // 1장 수칙지를 보던 중이면 새 수칙지로 바꿔 보여 줌
          break;
        case 'gang32': case 'gang21': startHold(id); break;
        case 'cabDoor1': case 'cabDoor3': cabRule(id); break;
      }
    },

    // 매 스텝(진행 중·게임오버 연출 중)
    step(dt, mode) {
      // 풍경을 게임 시간으로: world의 scenery.step(dt)는 여기서만 부름(timeScale·체크포인트를 따름). 멈춤 중에는 부르지 않음 → 열차도 멈춤
      if (!state.paused) {
        if (SC() && has(SC(), 'step')) { try { SC().step(dt); } catch (e) { console.error('[ch2] scenery.step', e); } }
        if (!SC() || typeof SC().speed !== 'number') simStep(dt); else { run.v = speed(); run.s = dist(); }
      }
      updateFlashOut();
      if (mode === 'play') {
        const c = carOfX(player.pos.x); if (c && c !== cur) setCar(c);
        updateHold(dt);
      }
      updateMirrors(dt);
      updateCrew();
      updateTrain(dt, mode);
      if (mode === 'play') { followGuest(); updateMwatch(dt); updateSeenW(dt); }
    },
  };
}
