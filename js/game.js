// 인수인계 / Unclaimed — 게임 로직
// 고정 스텝 60Hz 로직 + rAF 렌더. 비트(beats.js)는 제너레이터 코루틴으로 진행한다.
//   yield 2.5            → 2.5초(게임 시간) 기다림
//   yield g.until(fn, t) → fn()이 참이 될 때까지(t초 넘으면 false를 돌려받음)
//   yield g.say(line)    → 대사(소리 + 자막)가 끝날 때까지
//   yield                → 다음 스텝
//   yield* g.walk(...)   → 인물을 경로대로 걷게 함
import { EYE, PLAYER, ANCHORS, CCTV, RULEBOOK, BEATS as ORDER, CLOCK, SCRIPT, AREAS, OFFICE, ENDCARD } from './const.js';
import { createInput } from './input.js';
import { BEAT_DEFS, beforeEnter, JOURNAL_VIEW, overInfo, zoneLevels } from './beats.js';

export const STEP = 1 / 60;
const LIT_ON = 0.5, LIT_WARN = 0.6, LIT_VIOLATE = 1.2, DECIDE_AT = 0.05, SEEN_AT = 0.3;
const STARE_MAX = 2.0, STARE_BLINK = 0.5; // 손님을 정면으로 2초 넘게 보면 그 구역이 0.5초 꺼짐(그 사이 자세가 바뀌거나 사라짐)
export const STARE_CAP = 2;               // 응시 깜빡임(맨눈·CCTV 합쳐서)은 비트당 최대 2번 — 책상에서 2초마다 깜빡이지 않게
export const GUEST_RETURN = 15;           // 사라진 손님은 그 자리를 15초 동안 안 볼 때 돌아옴
const CCTV_STARE = 2.5;                   // CCTV로 손님을 2.5초 넘게 보면 잡음 한 번 → 손님이 그 카메라를 봄(승강장이면 비어 있음)
export const CH3_CUT_POS = [31, -6, 29.3]; // 02:40 CH3 컷: 손님이 카메라를 정면으로 보고 서는 자리(카메라에서 약 9.5m — 앞뒤가 보이게)
const COLLAPSE_DARK = 0.7;                // 게임오버: 뭉개짐이 이만큼 진행되면 소등
const SKIP_HOLD = 1.0;                    // intro: E를 1초 길게 누르면 건너뜀(실제 시간)
const SKIP_HINT_AT = 3.0;                 // 첫 판에도 intro 3초 뒤부터 건너뛰기 안내
const DECIDE_DIP = [0.3, 0.15];           // '정해지는' 순간 손전등이 반드시 한 번 어두워짐(내가 비춰서 바뀌었다) — renderer.flashlight.dip
const DECIDE_FLICK = 0.12;                // (dip이 없는 렌더러) 대신 짧은 떨림
const AIM_CONE = 0.045;                   // E 조준 허용치: 화면 가운데에서 약 2.6° 안에 들어온 가장 가까운 대상
const AIM_FAR = 2.0;
const HINT_AFTER = 90;
const BODY_GAP = 0.5; // 사람 형체와 플레이어 중심 사이 최소 거리 (서로 뚫고 지나가지 않게)
const BODY_KINDS = new Set(['senior', 'drunk', 'faceless', 'guest']);
// 인물 종류별 '머리(판정점)' 높이. props가 userData.headY를 주면 그걸 씀.
const HEAD_Y = { senior: 1.55, drunk: 1.5, faceless: 1.55, guest: 1.78, seated: 1.0, shadow: 1.3, blob: 0.55, extinguisher: 0.35 };
// 손님 단계 자리
const GUEST_STAGES = [
  { a: 'guestStage0', pose: 'back', yaw: -Math.PI / 2 },   // 승강장 끝, 터널(+x) 쪽을 봄 → CCTV 3번에 등이 보임
  { a: 'guestStage1', pose: 'facing', faceA: 'officeChair' }, // 개찰구 안쪽, 역무실 쪽을 봄
  { a: 'guestStage2', pose: 'glass', yaw: Math.PI / 2 },    // 역무실 유리창 밖, 안(-x)을 봄
  { a: 'guestStage3', pose: 'facing', faceA: 'officeDoorIn' },
];
export const yawTo = (dx, dz) => Math.atan2(-dx, -dz); // yaw 0 = -z
const wrapAng = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// 다른 모듈 호출을 감싸서, 메서드가 없거나 터져도 루프가 멈추지 않게 (첫 번째만 콘솔에 알림)
function guard(obj, name) {
  const warned = new Set(), sub = {};
  return new Proxy({}, {
    get(_, k) {
      if (typeof k === 'symbol') return undefined;
      const v = obj ? obj[k] : undefined;
      if (typeof v === 'function') return (...a) => {
        try { return v.apply(obj, a); } catch (e) { if (!warned.has(k)) { warned.add(k); console.error(`[game] ${name}.${k}() 오류:`, e); } }
      };
      if (v && typeof v === 'object' && !Array.isArray(v) && !v.isObject3D) return sub[k] || (sub[k] = guard(v, name + '.' + k));
      if (v === undefined) return (...a) => { if (!warned.has(k)) { warned.add(k); console.warn(`[game] ${name}.${k} 없음 (SPEC API)`); } };
      return v;
    },
  });
}

// ─────────────────────────────────────────────
// 모듈 연결 (main.js와 tests/game.html이 같이 씀)
export function bootGame({ THREE, buildWorld, Renderer, audio, ui, makeFigure, canvas }) {
  canvas = canvas || document.getElementById('game');
  const scene = new THREE.Scene();
  const renderer = new Renderer(canvas);
  const world = buildWorld(scene);
  renderer.setScene(scene);
  renderer.setOccluders(world.occluders || []);
  renderer.setupCCTV(CCTV, world.monitorMesh);
  ui.init();
  const game = createGame({ THREE, scene, world, renderer, audio, ui, figures: { make: makeFigure }, canvas });
  return { scene, renderer, world, game };
}

// ─────────────────────────────────────────────
export function createGame({ THREE, scene, world, renderer, audio: audioRaw, ui: uiRaw, figures, canvas }) {
  const audio = guard(audioRaw, 'audio'), uiG = guard(uiRaw, 'ui');
  // 검은 화면이 화면을 다 덮는 동안은 렌더를 건너뛴다(마지막 프레임 유지) → fadeBlack을 지켜봄
  const black = { on: false, at: 0 };   // at = 다 덮이는 frameT
  const fadeBlack = (on, ms = 700) => { black.on = !!on; black.at = frameT + Math.max(0, +ms || 0) / 1000 + 0.05; return uiG.fadeBlack(on, ms); };
  const ui = new Proxy({}, { get: (_, k) => (k === 'fadeBlack' ? fadeBlack : uiG[k]) });
  // 다른 모듈의 새 함수(라운드 1 약속)는 아직 없을 수 있음 → 있을 때만 부름(없다고 경고하지 않음)
  const fnOf = (o, k) => !!o && typeof o[k] === 'function';
  const uiOpt = (k, ...a) => (fnOf(uiRaw, k) ? ui[k](...a) : undefined);
  const auOpt = (k, ...a) => (fnOf(audioRaw, k) ? audio[k](...a) : undefined);
  // 새 소리 이름(chain·handle·handset)은 소리 모듈이 아는 것만 (모르는 이름은 audio가 경고를 냄)
  const canPlay = n => { const e = audioRaw && audioRaw.engine; return !e || typeof e['s_' + n] === 'function'; };
  const sfx = (n, o) => (canPlay(n) ? audio.play(n, o) : null);
  const make = typeof figures === 'function' ? figures : (figures && (figures.make || figures.makeFigure));
  canvas = canvas || renderer.canvas || renderer.domElement || document.getElementById('game');
  const input = createInput(canvas);
  const cam = renderer.camera;
  cam.rotation.order = 'YXZ';
  const fx = renderer.fx || (renderer.fx = {});
  const R = (fn, ...a) => { try { return renderer[fn] ? renderer[fn](...a) : undefined; } catch (e) { console.error('[game] renderer.' + fn, e); } };

  const vec = p => p == null ? null : p.isVector3 ? p.clone() : Array.isArray(p) ? new THREE.Vector3(p[0], p[1], p[2]) : new THREE.Vector3(p.x, p.y || 0, p.z);
  const A = n => { const w = world.anchors && world.anchors[n]; return w ? vec(w) : ANCHORS[n] ? vec(ANCHORS[n]) : null; };
  const floorAt = (x, z) => { try { const y = world.floorAt ? world.floorAt(x, z) : 0; return typeof y === 'number' ? y : null; } catch (e) { return null; } };

  // ── 상태 ──
  const state = {
    beat: null, violations: 0, officeLight: true, flashlight: true, struck: new Set(), checkpoint: null,
    mode: 'title',     // title | play | dying | over | end
    paused: false, cctv: null, objective: null, t: 0, playT: 0, control: true,
    lastRule: null, deaths: 0,
  };
  // 설정(ui.onSettings): 화면 흔들림 배수 0..1, 깜빡임 줄이기
  const opt = { shake: 1, reduceFlicker: false };
  const player = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, crouch: false, eye: EYE.stand, stride: 0, moving: false, bob: 0 };
  const radio = { rx: false, busy: false, held: false, lastIdle: -99 };
  const ev = { clipOpen: 0, clipClose: 0, gateOpen: 0, gateClose: 0, light: 0, radio: 0, door: 0, cctv: 0 };
  let flags = { fake8: false };
  let once = new Set();
  let local = {};
  let beatT = 0, objT = 0, objHint = null, blackout = 0, frameT = 0, lastLockLoss = -9, lastCctvExit = -9;
  let cctvTime = {}, lastCh = 2, journalOpen = false, clipOpen = false;
  let target = null; // 지금 E로 쓸 수 있는 것
  const zoneOff = {}; // 구역별 강제 소등 끝 시각
  let endDark = false, dyingDark = false, titleView = false;
  let flashKill = 0, stareCool = 0; // flashKill>0이면 손전등이 잠깐 죽음(손님 응시 깜빡임)
  let breathBeat = null;            // 경고 숨소리는 비트당 한 번(그림자를 스칠 때마다 나지 않게)
  const BASE_FOV = cam.fov;         // 수칙 3 얼굴 확인의 짧은 당겨 보기(fov)가 끝나면 여기로
  let zoomTask = null;
  let overFlash = 0;                // 게임오버: 돌아보는 순간 형광등이 잠깐 켜짐(state.t 기준 끝 시각)
  let subHiUntil = 0;               // 무전·전화 자막이 화면에 남아 있는 끝 시각(state.t) — 낮은 대사가 덮지 않게
  let peek = null;                  // 00:40 첫 CCTV: CH3를 0.2초 먼저 보여 주는 중 { want }
  const skip = { p: 0, wake: -9, shown: null, t0: null };
  let introSeen = false;
  try { introSeen = localStorage.getItem('unclaimed.introSeen') === '1'; } catch (e) { /* */ }
  const lastLight = {}, lastLevel = {}, lastEm = {};

  // ── 인물/물건 자리(slot) ──
  const slots = new Map(); // name → { name, kind, obj, persist, decide, pose, stride, onDecide }
  function makeFig(kind, opts) {
    let o = null;
    try { o = make ? make(kind, opts || undefined) : null; } catch (e) { console.error('[game] makeFigure(' + kind + ')', e); }
    if (!o) { o = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.6, 0.3), new THREE.MeshPhongMaterial({ color: 0x222222 })); o.geometry.translate(0, 0.8, 0); o.userData.gameOwned = true; }
    o.userData.kind = o.userData.kind || kind;
    return o;
  }
  function setPose(obj, pose) { if (pose && obj.userData.setPose) { try { obj.userData.setPose(pose); } catch (e) { console.error(e); } } }
  // 장면에서 뺀 인물의 '그 인물만의' 자원을 내림 (다시 하기마다 쌓이지 않게).
  // 공용 GLB 지오메트리·공용 재질은 절대 지우지 않는다 — 인물이 가진 것은 props의 userData.dispose()가 안다.
  function disposeFig(obj) {
    if (!obj) return;
    const ud = obj.userData || {};
    if (typeof ud.dispose === 'function') { try { ud.dispose(); } catch (e) { console.error('[game] figure.dispose', e); } return; }
    // props가 dispose를 아직 안 주면: 인물마다 새로 만드는 스켈레톤(뼈 텍스처)만 해제
    obj.traverse(o => { if (o.isSkinnedMesh && o.skeleton && typeof o.skeleton.dispose === 'function') o.skeleton.dispose(); });
    if (ud.gameOwned) { obj.geometry.dispose(); obj.material.dispose(); } // makeFig의 대체 상자(이 파일이 만든 것)
  }
  function dropFig(obj) { scene.remove(obj); disposeFig(obj); }
  function place(name, kind, pos, o = {}) {
    pos = vec(pos);
    let s = slots.get(name);
    if (s && (s.kind !== kind || JSON.stringify(s.figOpts || null) !== JSON.stringify(o.figOpts || null))) { dropFig(s.obj); s = null; }
    if (!s) { const obj = makeFig(kind, o.figOpts); scene.add(obj); s = { name, kind, obj, stride: 0, figOpts: o.figOpts || null }; slots.set(name, s); }
    const y = pos.y != null ? pos.y : floorAt(pos.x, pos.z) || 0;
    s.obj.position.set(pos.x, y, pos.z);
    if (o.face) { const f = vec(o.face); s.obj.rotation.y = yawTo(f.x - pos.x, f.z - pos.z); }
    else if (o.yaw != null) s.obj.rotation.y = o.yaw;
    if (o.pose) { s.pose = o.pose; setPose(s.obj, o.pose); }
    if ('persist' in o) s.persist = !!o.persist;
    if ('decide' in o) s.decide = o.decide || null;
    if ('decideMax' in o) s.decideMax = o.decideMax || 0;   // 이 거리(m) 안에서만 '비추면 정해짐'
    if ('onDecide' in o) s.onDecide = o.onDecide;
    s.obj.visible = true;
    s.obj.updateMatrixWorld(true);
    return s;
  }
  function remove(name) { const s = slots.get(name); if (s) { dropFig(s.obj); slots.delete(name); } }
  // 렌더 레이어: 'cctv'(CCTV에만) | 'eye'(맨눈에만) | null(둘 다). Renderer가 layers를 모르면 false
  function setLayer(obj, which) {
    const L = renderer.layers; if (!obj || !L) return false;
    const n = which == null ? 0 : L[which] != null ? L[which] : +which;
    obj.traverse(o => o.layers.set(n));
    return true;
  }
  function headOf(x) {
    const s = typeof x === 'string' ? slots.get(x) : null;
    const obj = s ? s.obj : x && x.isObject3D ? x : null;
    if (!obj) return null;
    const kind = s ? s.kind : obj.userData.kind;
    const hy = obj.userData.headY != null ? obj.userData.headY : HEAD_Y[kind] != null ? HEAD_Y[kind] : 1.5;
    const p = new THREE.Vector3(); obj.getWorldPosition(p); p.y += hy * (obj.scale ? obj.scale.y : 1);
    return p;
  }

  // ── 손님 ──
  const guest = { obj: makeFig('guest'), stage: -1, stare: 0, stares: 0, hidden: false, away: 0, blinks: 0 }; // blinks = 이 비트의 응시 깜빡임 수
  scene.add(guest.obj);
  function guestPlace(stage, nearPlayer) {
    const st = GUEST_STAGES[clamp(stage, 0, 3)];
    let p = A(st.a);
    if (nearPlayer) { const f = fwd(); p = new THREE.Vector3(player.pos.x - f.x * 0.9, player.pos.y, player.pos.z - f.z * 0.9); }
    guest.obj.position.copy(p);
    if (nearPlayer) guest.obj.rotation.y = yawTo(player.pos.x - p.x, player.pos.z - p.z);
    else if (st.faceA) { const f = A(st.faceA); guest.obj.rotation.y = yawTo(f.x - p.x, f.z - p.z); }
    else guest.obj.rotation.y = st.yaw;
    setPose(guest.obj, st.pose);
    guest.obj.visible = true;
    guest.obj.updateMatrixWorld(true);
    guest.stage = stage;
    guest.stare = 0; guest.stares = 0; guest.hidden = false; guest.away = 0; guest.ccStare = 0; guest.ccFaced = null; guest.held = false;
  }
  // 손님이 p(카메라·플레이어)를 정면으로 봄. 바꾸는 순간은 깜빡임·잡음에 가려서만 부를 것
  function guestFace(p, pose = 'facing') {
    p = vec(p); const o = guest.obj.position;
    guest.obj.rotation.y = yawTo(p.x - o.x, p.z - o.z);
    setPose(guest.obj, pose);
    guest.obj.updateMatrixWorld(true);
  }
  const camPos = ch => { const c = CCTV.find(c => c.ch === ch); return c ? vec(c.pos) : null; };
  // CCTV 화면에 잡음 한 번 (렌더러가 따로 API를 주면 그걸, 아니면 같은 채널을 다시 걸어 채널 전환 잡음을 냄)
  function cctvStatic(vol = 0.5) {
    if (state.cctv == null) return;
    if (typeof renderer.cctvStatic === 'function') R('cctvStatic');
    else { R('cctvMode', null); R('cctvMode', state.cctv); }
    audio.play('static', { volume: vol });
  }
  function guestHeadAt(stage) { const p = A(GUEST_STAGES[clamp(stage, 0, 3)].a); p.y += HEAD_Y.guest; return p; }
  // 손님은 보이는 동안 절대 옮기지 않는다. 깜빡임(전체 소등) 중이거나, 지금 자리와 갈 자리 모두 안 보일 때만.
  function updateGuest(dt) {
    if (state.mode !== 'play') return;
    const want = clamp(state.violations, 0, 2);
    if (guest.stage === want) { updateStare(dt); return; }
    const oldH = headOf(guest.obj), newH = guestHeadAt(want);
    let ok;
    if (blackout > 0) ok = lit(oldH, 0.5) <= DECIDE_AT && lit(newH, 0.5) <= DECIDE_AT;
    else ok = (guest.hidden || !seen(oldH)) && !seen(newH);
    if (ok) guestPlace(want);
  }
  // 정면으로 오래 보여 주지 않기: 손님 머리를 2초 넘게 보면 그 구역 조명과 손전등이 0.5초 죽고,
  // 그 사이 손님이 자세를 바꾸거나(첫 번째) 사라진다(두 번째). 사라진 손님은 그 자리를 15초 동안 안 볼 때 돌아옴.
  // 깜빡임은 비트당 STARE_CAP번까지(무한 반복하면 '연출'이 아니라 고장처럼 보임). 그 뒤엔 그냥 서 있다.
  function guestHide() { guest.hidden = true; guest.away = 0; guest.obj.visible = false; }
  function updateStare(dt) {
    const h = headOf(guest.obj);
    if (guest.hidden) {   // 돌아오는 순간도 절대 안 보여 줌(CCTV 화면·책상 모니터 포함)
      if (guest.held) return;          // 연출이 잡아 둔 동안(02:40 문 앞)엔 안 돌아옴
      if (!seen(h)) { guest.away += dt; if (guest.away > GUEST_RETURN) { guest.hidden = false; guest.obj.visible = true; setPose(guest.obj, GUEST_STAGES[guest.stage].pose); guest.ccFaced = null; log('guest back', guest.stage); } }
      else guest.away = 0;
      return;
    }
    if (state.cctv != null) { guest.stare = 0; updateCctvStare(dt); return; }
    guest.ccStare = 0;
    if (guest.stage < 1 || guest.stage > 2) { guest.stare = 0; return; }
    if (state.t < stareCool || guest.blinks >= STARE_CAP) { guest.stare = 0; return; }
    const v = R('onScreen', h);                  // 정면 가까이(화면 가운데 쪽)로 보고 있을 때만
    if (typeof v === 'number' && v > 0.55 && dist2(h) < 18) guest.stare += dt; else guest.stare = Math.max(0, guest.stare - dt * 0.5);
    if (guest.stare < STARE_MAX) return;
    guest.stare = 0;
    const stage = guest.stage, zs = stage === 2 ? ['concourse', 'office'] : ['gates', 'concourse', 'paid'];
    stareCool = state.t + STARE_BLINK + 0.3;
    guest.blinks++;
    blink(zs, STARE_BLINK);
    killFlash(STARE_BLINK);
    log('stare', stage, guest.stares + 1);
    run(function* () {
      yield STARE_BLINK * 0.4;                   // 완전히 어두워진 뒤에
      if (guest.stage !== stage || state.mode !== 'play') return;
      guest.stares++;
      if (guest.stares % 2 === 1) guestFace(player.pos);   // 첫 깜빡임 뒤: 플레이어를 정면으로 보고 서 있다
      else guestHide();
    }, 'persist');
  }
  // CCTV로 손님을 오래 보고 있으면(2.5초) 잡음이 한 번 지나가고, 그 뒤엔 손님이 그 카메라를 보고 있다.
  // 승강장(0단계)은 CCTV에서 너무 작아 돌아보는 게 안 보이므로: 잡음이 지나간 뒤 승강장이 비어 있다.
  function updateCctvStare(dt) {
    if (guest.hidden || !guest.obj.visible || peek || guest.held) { guest.ccStare = 0; return; }
    const ch = state.cctv;
    if (guest.ccFaced === ch || guest.blinks >= STARE_CAP) { guest.ccStare = 0; return; }
    if (onCh(headOf(guest.obj), ch)) guest.ccStare += dt; else guest.ccStare = Math.max(0, guest.ccStare - dt);
    if (guest.ccStare < CCTV_STARE) return;
    guest.ccStare = 0; guest.ccFaced = ch; guest.blinks++;
    cctvStatic(0.55);
    if (guest.stage === 0) guestHide(); else guestFace(camPos(ch));
    log('stare cctv', ch, guest.stage, guest.stage === 0 ? 'empty' : 'facing');
  }
  function killFlash(sec) { flashKill = Math.max(flashKill, sec); if (renderer.flashlight) renderer.flashlight.on = false; }

  // ── 시야 판정 ──
  function fwd() { return new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw)); }
  function lit(pos, radius = 0.3) {
    if (!pos || state.cctv != null || !state.flashlight) return 0;
    const v = R('inFlashlight', pos, radius);
    return typeof v === 'number' ? v : 0;
  }
  function cctvSees(ch, pos) {
    const c = CCTV.find(c => c.ch === ch); if (!c) return false;
    const cp = vec(c.pos), f = vec(c.target).sub(cp).normalize(), to = pos.clone().sub(cp);
    const d = to.length(); if (d > 45) return false;
    to.normalize();
    const half = Math.atan(Math.tan(c.fov * Math.PI / 360) * 16 / 9);
    return f.angleTo(to) < half;
  }
  const onCh = (pos, ch) => { if (typeof renderer.onCCTV === 'function') { const v = R('onCCTV', pos, ch); return typeof v === 'number' && v > 0; } return cctvSees(ch, pos); };
  const monPos = new THREE.Vector3();
  // 화면 어디에든 걸치면 '보임' (손님·사라짐·바뀜은 이 기준으로 절대 안 보여 줌). CCTV 전체 화면과 책상 모니터(2×2)까지.
  function seen(pos) {
    if (!pos) return false;
    if (state.cctv != null) return onCh(pos, state.cctv);
    const v = R('onScreen', pos);
    if (typeof v === 'number' && v > 0) return true;
    const mon = world.monitorMesh;
    if (mon && mon.isObject3D) {
      mon.getWorldPosition(monPos);
      if (dist2(monPos) < 3.5 && (R('onScreen', monPos, 0.2) || 0) > 0) for (const c of CCTV) if (onCh(pos, c.ch)) return true;
    }
    return false;
  }
  // 맨눈으로 화면에 걸침 (CCTV·책상 모니터 제외)
  const seenDirect = pos => { if (!pos || state.cctv != null) return false; const v = R('onScreen', pos); return typeof v === 'number' && v > 0; };
  // 정면으로 보고 있음 (SPEC: onScreen > 0.3)
  const looking = pos => { if (!pos || state.cctv != null) return false; const v = R('onScreen', pos); return typeof v === 'number' && v > SEEN_AT; };
  const dist2 = p => { p = vec(p); return Math.hypot(p.x - player.pos.x, p.z - player.pos.z); };
  const inOffice = (m = 0.25) => { const o = AREAS.office; return player.pos.x > o.x0 + m && player.pos.x < o.x1 - m && player.pos.z > o.z0 + m && player.pos.z < o.z1 - m; };
  const nearDoor = (r = 0.9) => Math.hypot(player.pos.x - OFFICE.door.x, player.pos.z - (OFFICE.door.z0 + OFFICE.door.z1) / 2) < r;

  // ── 수칙 판정: lit(target) 누적 ──
  const watchers = new Map();
  function watchLit(key, cfg) {
    const w = Object.assign({ acc: 0, warned: false, fired: false, radius: 0.3 }, cfg);
    if (w.once && once.has(w.once)) w.fired = true;
    watchers.set(key, w);
    return w;
  }
  function updateWatchers(dt) {
    for (const [, w] of watchers) {
      if (w.fired) continue;
      const pos = typeof w.target === 'function' ? w.target() : headOf(w.target);
      if (!pos) continue;
      const v = lit(pos, w.radius);
      const on = v > LIT_ON && (!w.maxDist || dist2(pos) < w.maxDist);
      w.acc = on ? w.acc + dt : Math.max(0, w.acc - dt * 0.5);
      w.value = v;
      if (w.reachAt) { if (w.acc >= w.reachAt) { w.fired = true; w.onReach && w.onReach(); } continue; }
      if (!w.rule) continue;
      if (!w.warned && w.acc >= (w.warnAt || LIT_WARN)) { w.warned = true; warnSignal(pos); w.onWarn && w.onWarn(); }
      else if (w.warned && w.acc < 0.1) w.warned = false;
      if (w.acc >= (w.violateAt || LIT_VIOLATE)) {
        w.fired = true; w.onViolate && w.onViolate();
        if (w.once) violateOnce(w.once, w.rule); else violate(w.rule);
      }
    }
  }
  // 경고: 뒤에서 숨소리 + 그림자가 부풂 + 화면이 살짝 붉어짐 (위반보다 반드시 먼저)
  function warnSignal() {
    const f = fwd(), back = new THREE.Vector3(player.pos.x - f.x * 1.2, player.pos.y + 1.5, player.pos.z - f.z * 1.2);
    if (breathBeat !== state.beat) { breathBeat = state.beat; audio.play('breath', { pos: back, volume: 0.8 }); } // 숨소리는 비트당 한 번(나머지 신호는 매번)
    audio.play('warn', { dur: 1.0 });                            // 경고 저음
    fx.red = Math.max(fx.red || 0, 0.15);
    if (renderer.flashlight && renderer.flashlight.flicker) renderer.flashlight.flicker(0.35); // 손전등이 잠깐 떨림
    const sh = slots.get('shadow');
    if (sh && sh.obj.userData.setGrowth) { sh.growth = Math.min(1, (sh.growth || 0) + 0.3); sh.obj.userData.setGrowth(sh.growth); }
  }

  // ── '비추면 정해진다' ──
  function decideSlot(name) {
    const s = slots.get(name); if (!s || !s.decide) return;
    const kind = s.decide[clamp(state.violations, 0, s.decide.length - 1)];
    const p = s.obj.position.clone(), yaw = s.obj.rotation.y, cb = s.onDecide;
    remove(name);
    const ns = place(name, kind, p, { yaw, persist: s.persist, decide: null, pose: kind === 'guest' ? 'facing' : undefined });
    ns.decided = true;
    const hp = headOf(name);
    audio.play('decide', { pos: hp });
    // '내가 비춰서 바뀌었다'가 느껴지게: 바뀌는 그 순간 손전등이 반드시 한 번 어두워졌다 돌아옴(확률 떨림이 아니라 dip)
    const fl = renderer.flashlight;
    try {
      if (fl && typeof fl.dip === 'function') fl.dip(DECIDE_DIP[0], DECIDE_DIP[1]);
      else if (fl && typeof fl.flicker === 'function') fl.flicker(DECIDE_FLICK);
    } catch (e) { /* */ }
    log('decide', name, kind);
    cb && cb(kind);
  }
  function updateDecide() {
    if (state.cctv != null || !state.flashlight) return;
    for (const [name, s] of slots) {
      if (!s.decide) continue;
      const h = headOf(name);
      if (s.decideMax && dist2(h) > s.decideMax) continue;
      if (lit(h, 0.45) > DECIDE_AT) decideSlot(name);
    }
  }

  // ── 조명 ──
  // 조명 단계: 형광(밝기는 비트별 zoneLevels) → 위반 1: 대합실 절반 소등 → 위반 2: 유료 구역 소등 + 대합실 전체 붉은 비상등
  // 게임오버(dying): 뭉개지는 게 보이게 전부 켜졌다가(COLLAPSE_DARK에서) 전부 꺼짐
  const dying = () => state.mode === 'dying';
  function zoneWanted(z) {
    if (dying() && state.t < overFlash) return true;   // 돌아보는 순간 형광등이 잠깐 → 손님 실루엣
    if (endDark || dyingDark || state.mode === 'over' || blackout > 0) return false;
    if (zoneOff[z] && state.t < zoneOff[z]) return false;
    if (dying()) return true;
    if (titleView && state.mode === 'title') return !(z === 'concourse' || z === 'gates');
    if (z === 'office') return state.officeLight;
    if (z === 'concourse') return state.violations < 1 || canHalf(); // SPEC: 위반 1회부터 대합실은 '절반' 소등(setHalf). 없으면 전부 끔
    if (z === 'paid') return state.violations < 2;
    return true;
  }
  function zoneLevel(z) {
    if (dying()) return 1;
    if (z === 'concourse' && state.violations >= 2) return 1;  // 비상등은 절전과 무관
    const lv = zoneLevels(state.beat, z);
    return typeof lv === 'number' ? lv : 1;
  }
  const zoneEm = z => z === 'concourse' && state.violations >= 2 && !dying();
  const canHalf = () => !!(world.zones && world.zones.concourse && typeof world.zones.concourse.setHalf === 'function');
  function applyLights(force) {
    const zs = world.zones || {};
    for (const z in zs) {
      const zz = zs[z]; if (!zz) continue;
      try {
        if (typeof zz.setLevel === 'function') { const lv = zoneLevel(z); if (force || lastLevel[z] !== lv) { lastLevel[z] = lv; zz.setLevel(lv); } }
        if (typeof zz.setEmergency === 'function') { const em = zoneEm(z); if (force || lastEm[z] !== em) { lastEm[z] = em; zz.setEmergency(em); } }
        const want = zoneWanted(z);
        if (force || lastLight[z] !== want) { lastLight[z] = want; zz.setOn(want); }
      } catch (e) { console.error('[game] zone', z, e); }
    }
    if (canHalf()) {
      const half = state.violations === 1 && !dying();   // 위반 2부터는 대합실 전체가 붉은 비상등(창밖 손님이 역광 실루엣)
      if (force || lastLight._half !== half) { lastLight._half = half; try { zs.concourse.setHalf(half); } catch (e) { console.error('[game] concourse.setHalf', e); } }
    }
  }
  function blink(zones, dur = 0.25, silent) { for (const z of zones) zoneOff[z] = state.t + dur; if (!silent) audio.play('flicker'); applyLights(); }
  // 구역 형광등이 잠깐 틱틱 (비트 전환 '절전' 등)
  function flickerZones(zones, sec = 0.8) { for (const z of zones) { const zz = world.zones && world.zones[z]; if (zz && zz.flicker) try { zz.flicker(sec); } catch (e) { /* */ } } audio.play('flicker'); }
  function setOfficeLight(on) { state.officeLight = !!on; applyLights(); }

  // ── 위반 ──
  function violate(n) {
    if (state.mode !== 'play') return false;
    state.violations++;
    if (!state.struck.has(n)) state.struck.add(n);
    state.lastRule = n;
    if (clipOpen) refreshClip();
    uiOpt('ruleBroken', n);                     // 어떤 수칙을 어겼는지: 수칙지 그 줄이 빨갛게 그어지는 '엿보기'
    audio.play('beep'); audio.play('stinger');
    fx.red = 0.75; fx.shake = Math.max(fx.shake || 0, 0.5 * opt.shake);
    log('violate', n, '→', state.violations);
    if (state.violations >= 3) { startGameOver(); return true; }
    blackout = 0.25;
    audio.play('flicker');
    audio.setViolation(state.violations);
    applyLights();
    return true;
  }
  function violateOnce(key, n) { if (once.has(key)) return false; once.add(key); return violate(n); }
  // 그 자리에서 끝나는 위반(02:40 문을 열어 줌): 남은 위반 수와 상관없이 게임오버. 이유 줄은 그 수칙
  function fatal(n) {
    if (state.mode !== 'play') return false;
    state.violations = Math.max(3, state.violations + 1);
    state.struck.add(n); state.lastRule = n;
    if (clipOpen) refreshClip();
    uiOpt('ruleBroken', n);
    audio.play('beep'); audio.play('stinger');
    fx.red = 0.75; fx.shake = Math.max(fx.shake || 0, 0.5 * opt.shake);
    log('violate', n, 'fatal');
    startGameOver();
    return true;
  }

  // ── 코루틴 ──
  const tasks = [];
  function norm(w) {
    if (w == null) { let f = false; return { ready: () => f || !(f = true) }; }
    if (typeof w === 'number') { const end = state.t + w - 1e-9; return { ready: () => state.t >= end }; }
    if (typeof w === 'function') return { ready: w };
    if (typeof w.ready === 'function') return w;
    if (typeof w.then === 'function') { const o = { done: false, ready: () => o.done }; w.then(v => { o.done = true; o.value = v; }, () => { o.done = true; }); return o; }
    return norm(null);
  }
  function run(fn, scope = 'beat', ...args) {
    const gen = typeof fn === 'function' ? fn(g, ...args) : fn;
    if (!gen || typeof gen.next !== 'function') return null;
    const t = { gen, scope, w: null, dead: false };
    tasks.push(t);
    return t;
  }
  function kill(pred) { for (const t of tasks) if (pred(t)) t.dead = true; }
  function runTasks() {
    for (const t of tasks.slice()) {
      let guardN = 0;
      try {
        while (!t.dead && (!t.w || t.w.ready())) {
          const r = t.gen.next(t.w ? t.w.value : undefined);
          if (t.dead) break;
          if (r.done) { t.dead = true; break; }
          t.w = norm(r.value);
          if (++guardN > 64) break;
        }
      } catch (e) { console.error('[game] 비트 코루틴 오류', e); t.dead = true; }
    }
    for (let i = tasks.length - 1; i >= 0; i--) if (tasks[i].dead) tasks.splice(i, 1);
  }
  const wait = s => norm(s);
  function until(fn, timeout) {
    const t0 = state.t;
    const o = { value: undefined, ready() { if (fn()) { o.value = true; return true; } if (timeout != null && state.t - t0 >= timeout) { o.value = false; return true; } return false; } };
    return o;
  }
  // 자막이 한 자씩 찍히는 시간(UI 약속): 손님 ~150ms/자, 무전 60~90ms/자 → 다 찍힌 뒤에도 읽을 시간이 남게
  const typeSec = (speaker, src, text) => { const n = [...text].length; return speaker === 'guest' ? n * 0.15 : src === 'radio' ? n * 0.08 : 0; };
  function say(line, o = {}) {
    if (!line) return wait(0);
    const text = line.t || '', src = line.src || 'voice';
    let vd = null;
    try { if (audioRaw && typeof audioRaw.voiceDuration === 'function') vd = audioRaw.voiceDuration(line.s, text, { radio: src === 'radio', fake: !!o.fake }); } catch (e) { vd = null; }
    const dur0 = typeof vd === 'number' && isFinite(vd) ? Math.max(1.0, vd + 0.35) : Math.max(1.3, text.length * 0.07 + 0.8);
    const ty = typeSec(line.s, src, text);
    const dur = Math.max(dur0, ty + 0.3);                       // 다 찍히기 전에 다음 줄로 넘어가지 않게
    const ms = Math.round(Math.max(dur0 * 1000 + 500, (ty + 1.6) * 1000));
    const where = o.where != null ? o.where : line.where;
    ui.subtitle(text, where ? { speaker: line.s, src, ms, where } : { speaker: line.s, src, ms });
    if (src === 'radio' || src === 'phone') subHiUntil = Math.max(subHiUntil, state.t + ms / 1000 * Math.max(1, g.timeScale));
    const pos = o.pos ? vec(o.pos) : undefined;
    const vo = { pos, radio: src === 'radio', phone: src === 'phone' };
    if (o.fake) vo.fake = true;              // 가짜 무전: 닫히는 '칙'이 없고 쉬익만 남음(소리 모듈)
    if (o.volume != null) vo.volume = o.volume;
    try { const p = audioRaw && audioRaw.voice && audioRaw.voice(line.s, text, vo); if (p && p.catch) p.catch(() => {}); }
    catch (e) { console.error('[game] audio.voice', e); }
    log('say', line.s, text, ms, where || null);
    return wait(dur);
  }
  // 무전·전화 자막이 이제 화면에 없음 (낮은 대사·다음 사건이 반전 대사를 덮지 않게 기다릴 때)
  const subQuiet = () => state.t >= subHiUntil;
  // 소리 자막(설정 '소리 자막'이 켜져 있을 때만 UI가 보여 줌): 노크·전화벨처럼 듣지 못하면 막히는 소리
  function caption(text, ms = 1600, dir) { ui.subtitle(text, dir != null ? { src: 'sound', ms, dir } : { src: 'sound', ms }); }
  // 위치가 있는 소리 자막: 왼쪽/오른쪽이면 ←/→ (dir -1/0/1)
  function captionAt(text, pos, ms = 1600) {
    let dir = 0;
    if (pos) {
      const p = vec(pos), dx = p.x - player.pos.x, dz = p.z - player.pos.z, d = Math.hypot(dx, dz) || 1;
      const side = (dx * Math.cos(player.yaw) - dz * Math.sin(player.yaw)) / d; // 오른쪽 벡터 (cos, -sin)
      dir = side > 0.35 ? 1 : side < -0.35 ? -1 : 0;
    }
    caption(text, ms, dir);
  }
  function* walk(name, pts, speed = 1.1) {
    for (const raw of pts) {
      const P = vec(raw);
      for (;;) {
        const s = slots.get(name); if (!s) return;
        const o = s.obj.position, d = Math.hypot(P.x - o.x, P.z - o.z);
        let dx = P.x - o.x, dz = P.z - o.z;
        if (d < 0.04) break;
        const st = Math.min(d, speed * STEP);
        // 플레이어를 뚫고 지나가지 않게: 다음 걸음이 플레이어 쪽으로 BODY_GAP 안에 들어가면 플레이어를 끼고 돌아감
        let nx = o.x + dx / d * st, nz = o.z + dz / d * st;
        const ppx = player.pos.x, ppz = player.pos.z;
        const pd0 = Math.hypot(o.x - ppx, o.z - ppz), pd1 = Math.hypot(nx - ppx, nz - ppz);
        if (pd1 < BODY_GAP && pd1 < pd0 && Math.abs(o.y - player.pos.y) < 1.5) {
          if (Math.hypot(P.x - ppx, P.z - ppz) < BODY_GAP + 0.15 && d < 1.0) break; // 경유점이 플레이어 바로 옆이면 지난 것으로
          let tx = ppz - o.z, tz = o.x - ppx; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl; // 플레이어 둘레 접선
          if (tx * dx + tz * dz < 0) { tx = -tx; tz = -tz; }
          nx = o.x + tx * st; nz = o.z + tz * st;
          if (Math.hypot(nx - ppx, nz - ppz) < pd0 - 1e-4) { yield; continue; }
          dx = tx; dz = tz;
        }
        o.x = nx; o.z = nz;
        const fy = floorAt(o.x, o.z); o.y = fy != null ? fy : P.y;
        s.obj.rotation.y += wrapAng(yawTo(dx, dz) - s.obj.rotation.y) * Math.min(1, STEP * 8);
        s.stride = (s.stride || 0) + st;
        if (s.stride > 0.72) { s.stride = 0; audio.play('stepOther', { pos: o.clone() }); }
        s.walkPhase = (s.walkPhase || 0) + st / 1.44; // 한 걸음 주기 ≈ 1.44m (발소리 0.72m마다)
        if (typeof s.obj.userData.setWalk === 'function') s.obj.userData.setWalk(s.walkPhase % 1);
        yield;
      }
    }
    const s = slots.get(name);
    if (s && typeof s.obj.userData.setWalk === 'function') s.obj.userData.setWalk(null); // 다 걸으면 원래 자세
  }

  // ── 문·게이트 ──
  const door = () => world.officeDoor || null, egate = () => world.emergencyGate || null;
  const doorOpen = () => { const d = door(); return !!(d && d.isOpen && d.isOpen()); };
  const doorLocked = () => { const d = door(); return !!(d && d.isLocked && d.isLocked()); };
  function openDoor(silent) { const d = door(); if (!d || doorOpen()) return; if (doorLocked()) return; d.open(); ev.door++; if (!silent) audio.play('door', { pos: doorPos() }); }
  function closeDoor(silent) { const d = door(); if (!d || !doorOpen()) return; d.close(); ev.door++; if (!silent) audio.play('door', { pos: doorPos(), close: true }); }
  function lockDoor(on) { const d = door(); if (d && d.lock) d.lock(!!on); }
  const doorPos = () => new THREE.Vector3(OFFICE.door.x, 1.1, (OFFICE.door.z0 + OFFICE.door.z1) / 2);
  const gateOpen = () => { const e = egate(); return !!(e && e.isOpen && e.isOpen()); };
  function openGate(silent) { const e = egate(); if (!e || gateOpen()) return; e.open(); ev.gateOpen++; if (!silent) audio.play('gate', { pos: A('emergencyGate') }); }
  function closeGate(silent) { const e = egate(); if (!e || !gateOpen()) return; e.close(); ev.gateClose++; if (!silent) audio.play('gate', { pos: A('emergencyGate'), close: true }); }

  // ── 수칙지·일지 ──
  function clipState() {
    const st = {
      title: RULEBOOK.title, preface: RULEBOOK.preface, stamp: RULEBOOK.stamp, redNote: RULEBOOK.redNote,
      lines: RULEBOOK.lines.map(l => ({ n: l.n, text: l.text, font: l.font, struck: state.struck.has(l.n) })),
    };
    if (flags.fake8) st.extra = { n: RULEBOOK.fake8.n, text: RULEBOOK.fake8.text, font: RULEBOOK.fake8.font };
    return st;
  }
  // 열린 수칙지 갱신 (UI 추가 API clipboard.update가 있으면 그걸로 — 새로 그어진 줄만 애니메이션)
  function refreshClip() {
    if (!clipOpen) return;
    if (uiRaw && uiRaw.clipboard && typeof uiRaw.clipboard.update === 'function') ui.clipboard.update(clipState());
    else ui.clipboard.open(clipState());
  }
  function openClip() { if (clipOpen) return; if (journalOpen) closeJournal(); clipOpen = true; ev.clipOpen++; ui.clipboard.open(clipState()); audio.play('paper'); }
  function closeClip() { if (!clipOpen) return; clipOpen = false; ev.clipClose++; ui.clipboard.close(); audio.play('paper', { volume: 0.6 }); }
  function toggleClip() { clipOpen ? closeClip() : openClip(); }
  function openJournal() { if (clipOpen) closeClip(); journalOpen = true; ui.journal.show(JOURNAL_VIEW); audio.play('paper'); }
  function closeJournal() { if (!journalOpen) return; journalOpen = false; ui.journal.hide(); audio.play('paper', { volume: 0.6 }); }

  // ── CCTV ──
  const clockText = () => { const c = CLOCK[state.beat] || '00:00', s = Math.floor(beatT) % 60; return `${c}:${String(s).padStart(2, '0')}`; };
  const cctvInfo = ch => { const c = CCTV.find(c => c.ch === ch); return { ch, label: c ? c.label : '', time: clockText() }; };
  function enterCctv(ch) {
    if (state.cctv != null) return;
    if (clipOpen) closeClip(); if (journalOpen) closeJournal();
    ch = ch || lastCh;
    // 00:40 처음 켤 때: 잡음과 함께 CH3(승강장 끝, 등 돌린 손님)이 0.2초 먼저 스침 — 위반 0이어도 손님을 한 번은 봄
    const peekNow = state.beat === 'b0040' && ch !== 3 && !once.has('peek3') && CCTV.find(c => c.ch === 3);
    const first = peekNow ? 3 : ch;
    if (R('cctvMode', first) === false) return;
    state.cctv = first; ev.cctv++;
    ui.cctv(cctvInfo(first)); ui.prompt(null);
    audio.play('static', { volume: peekNow ? 0.6 : 0.35 });
    if (peekNow) {
      once.add('peek3'); peek = { want: ch };
      log('peek', 3);
      run(function* () {
        yield 0.2;
        if (!peek || state.cctv !== 3) return;
        const want = peek.want; peek = null;
        setCh(want);
      }, 'persist');
    }
  }
  function setCh(ch) {
    if (state.cctv == null || !CCTV.find(c => c.ch === ch) || state.cctv === ch) return;
    if (R('cctvMode', ch) === false) return;
    peek = null;
    state.cctv = lastCh = ch; ui.cctv(cctvInfo(ch)); audio.play('static', { volume: 0.3 });
  }
  function exitCctv() {
    if (state.cctv == null) return;
    lastCh = peek ? peek.want : state.cctv; peek = null;
    state.cctv = null; lastCctvExit = frameT; R('cctvMode', null); ui.cctv(null);
  }
  // 저절로 바뀌는 화면(02:40): 조작을 잠깐 막고 ch를 sec초 보여 줌. 손님이 그 카메라를 보고 서 있다(바뀌는 순간은 화면 전환에 가려짐)
  function* monitorCut(ch, sec = 1.5) {
    const ctl = state.control;
    state.control = false; ui.prompt(null);
    if (clipOpen) closeClip(); if (journalOpen) closeJournal();
    if (state.cctv != null) exitCctv();
    if (R('cctvMode', ch) === false) { state.control = ctl; return; }
    if (guest.stage === 0 && ch === 3) {   // 승강장 끝(16m)이면 앞뒤가 안 보임 → 카메라 앞 9.5m에 정면으로 (바뀌는 순간은 화면 전환에 가려짐)
      const p = vec(CH3_CUT_POS);
      guest.obj.position.copy(p); guest.hidden = false; guest.obj.visible = true;
      guestFace(camPos(3));
    }
    state.cctv = ch; ui.cctv(cctvInfo(ch));
    audio.play('static', { volume: 0.6 });
    log('cut', ch, guest.obj.userData.pose || null);
    yield sec;
    const keep = lastCh;
    exitCctv(); lastCh = keep;
    audio.play('static', { volume: 0.4 });
    state.control = ctl;
  }

  // 짧게 당겨 보기: 화면 fov를 sec초 동안 좁혔다가 되돌림 (수칙 3 얼굴 확인 — 답을 글로 알려 주지 않고 눈으로 보게)
  function zoom(toFov = BASE_FOV * 0.62, sec = 1.2) {
    if (zoomTask) zoomTask.dead = true;
    const setFov = f => { cam.fov = f; cam.updateProjectionMatrix(); };
    const ease = x => x * x * (3 - 2 * x);
    zoomTask = run(function* () {
      const tin = Math.min(0.28, sec * 0.25), tout = Math.min(0.4, sec * 0.35), hold = Math.max(0, sec - tin - tout);
      for (let t = 0; t < tin; t += STEP) { setFov(BASE_FOV + (toFov - BASE_FOV) * ease(t / tin)); yield; }
      setFov(toFov); yield hold;
      for (let t = 0; t < tout; t += STEP) { setFov(toFov + (BASE_FOV - toFov) * ease(t / tout)); yield; }
      setFov(BASE_FOV); zoomTask = null;
    }, 'persist');
    log('zoom', +toFov.toFixed(1), sec);
  }
  function resetZoom() { if (zoomTask) { zoomTask.dead = true; zoomTask = null; } if (cam.fov !== BASE_FOV) { cam.fov = BASE_FOV; cam.updateProjectionMatrix(); } }

  // ── 무전 ──
  function* radioLine(line, mode = 'rx') {
    if (mode === 'rx') audio.play('radioIn');
    ui.radio(mode);
    yield say(line);
    ui.radio(radio.held ? 'tx' : 'idle');
    if (mode === 'rx') audio.play('radioOut', { volume: 0.6 });
  }
  function radioDown() {
    const b = BEAT_DEFS[state.beat];
    if (!b || b.noRadio) return;
    radio.held = true; ev.radio++;
    ui.radio('tx'); audio.play('static', { volume: 0.25 });
    if (radio.rx) { violateOnce('answer:' + state.beat, 4); log('radio: 수신 중 대답'); return; }
    if (radio.busy) return;
    if (b.onRadio && b.onRadio(g)) return;
    if (state.t - radio.lastIdle < 10) return;
    radio.lastIdle = state.t;
    run(function* () {
      radio.busy = true;
      yield until(() => !radio.held, 4);
      yield 0.8;
      yield* radioLine(SCRIPT.controlIdle, 'rx');
      radio.busy = false;
    });
  }
  function radioUp() {
    if (!radio.held) return;
    radio.held = false;
    ui.radio(radio.rx ? 'rx' : 'idle'); audio.play('radioOut', { volume: 0.5 });
  }

  // ── 상호작용 ──
  const ray = new THREE.Raycaster();
  const tmpV = new THREE.Vector3(), tmpD = new THREE.Vector3(), tmpC = new THREE.Vector3(), tmpBox = new THREE.Box3(); // 매 프레임 재사용
  function interactInfo(o) {
    const roots = world.interactables;
    while (o) {
      if (o.userData && o.userData.interact) return o.userData.interact;
      if (roots) for (const [id, r] of roots) if (r === o) return { id, label: (r.userData.interact || {}).label || id };
      o = o.parent;
    }
    return null;
  }
  // 레이 대상: interactables + 장면 안에서 userData.interact가 붙은 것 전부(따로 둔 잡기 상자 포함) + 가림 벽
  let rayList = null, rayListN = -1;
  function buildRayList() {
    const set = new Set(world.interactables ? world.interactables.values() : []);
    (world.root || scene).traverse(o => { if (o.userData && o.userData.interact && !(o.parent && o.parent.userData && o.parent.userData.interact)) set.add(o); });
    for (const o of world.occluders || []) set.add(o);
    rayList = [...set]; rayListN = world.interactables ? world.interactables.size : 0;
  }
  // 상자 위에서 시선(반직선)에 가장 가까운 점 (두 번 투영해 근사)
  const tmpQ = new THREE.Vector3(), tmpP = new THREE.Vector3(), boxCache = new Map();
  function nearestOnBox(box, o, d, out) {
    let t = Math.max(0, tmpP.copy(box.getCenter(tmpC)).sub(o).dot(d));
    box.clampPoint(tmpP.copy(d).multiplyScalar(t).add(o), out);
    for (let i = 0; i < 2; i++) { t = Math.max(0, tmpP.copy(out).sub(o).dot(d)); box.clampPoint(tmpP.copy(d).multiplyScalar(t).add(o), out); }
    return out;
  }
  // 대상의 월드 상자 (매 프레임 다시 재지 않게 0.25초 캐시 — 문·게이트는 움직이므로 오래 두지 않음)
  function boxOf(id, r) {
    let c = boxCache.get(id);
    if (!c) { c = { box: new THREE.Box3(), t: -9 }; boxCache.set(id, c); }
    if (frameT - c.t > 0.25 || frameT < c.t) { c.box.setFromObject(r); c.t = frameT; }
    return c.box;
  }
  function blockedTo(p, d) {
    if (!(world.occluders || []).length) return false;
    tmpP.copy(p).sub(tmpV).normalize();
    ray.set(tmpV, tmpP); ray.far = Math.max(0, d - 0.06); ray.near = 0;
    let hs = [];
    try { hs = ray.intersectObjects(world.occluders, true); } catch (e) { hs = []; }
    return hs.some(h => h.object.visible && !interactInfo(h.object));
  }
  function findTarget() {
    const roots = world.interactables; if (!roots || !roots.size) return null;
    cam.getWorldPosition(tmpV); cam.getWorldDirection(tmpD);
    ray.set(tmpV, tmpD); ray.far = AIM_FAR; ray.near = 0;
    if (!rayList || rayListN !== roots.size) buildRayList();
    const list = rayList;
    let hits = [], wallAt = Infinity;
    try { hits = ray.intersectObjects(list, true); } catch (e) { hits = []; }
    for (const h of hits) {
      if (!h.object.visible) continue;
      const info = interactInfo(h.object);
      if (info) return { id: info.id, label: info.label, dist: h.distance };
      wallAt = h.distance; break; // 벽이 먼저 맞음 → 원뿔 판정은 그 벽 앞쪽만
    }
    // 원뿔 허용치: 화면 가운데에서 AIM_CONE(≈2.6°) 안에 들어온 가장 가까운 대상 (모니터·비상게이트·스위치를 '정확히' 겨누지 않아도)
    let best = null;
    for (const [id, r] of roots) {
      if (!r || r.visible === false) continue;
      const q = nearestOnBox(boxOf(id, r), tmpV, tmpD, tmpQ);
      const to = tmpP.copy(q).sub(tmpV), d = to.length();
      if (d > AIM_FAR || d > wallAt + 0.15) continue;
      const a = d < 0.05 ? 0 : tmpD.angleTo(to);
      if (a > AIM_CONE) continue;
      if (best && d >= best.dist) continue;
      if (blockedTo(q, d)) continue;
      best = { id, label: (r.userData.interact || {}).label || id, dist: d };
    }
    if (best) return best;
    // 작은 물건(스위치·버튼)을 위해 시선 근처 넓은 원뿔(물건 중심 기준)로 한 번 더
    let bestA = 0.16;
    for (const [id, r] of roots) {
      const c = boxOf(id, r).getCenter(tmpQ), d = c.distanceTo(tmpV); if (d > 1.8 || d < 0.05) continue;
      const a = tmpD.angleTo(tmpC.copy(c).sub(tmpV)); if (a > bestA) continue;
      if (blockedTo(c, d)) continue;
      bestA = a; best = { id, label: (r.userData.interact || {}).label || id, dist: d };
    }
    return best;
  }
  function labelFor(t) {
    switch (t.id) {
      case 'officeDoor': return doorLocked() ? '잠겨 있다' : doorOpen() ? '문 닫기' : '문 열기';
      case 'emergencyGate': return gateOpen() ? '비상게이트 닫기' : '비상게이트 열기';
      case 'gateButton': return '비상게이트 열림 버튼';
      case 'lightSwitch': return state.officeLight ? '불 끄기' : '불 켜기';
      case 'chair': case 'monitor': return 'CCTV 보기';
      case 'clipboard': return clipOpen ? '수칙지 내려놓기' : '수칙지 보기';
      case 'journal': return journalOpen ? '근무일지 덮기' : '근무일지 보기';
      case 'radio': return '무전기 (R 송신)';
      default: return t.label || t.id;
    }
  }
  function interact() {
    const t = target; if (!t) return;
    const b = BEAT_DEFS[state.beat];
    if (b && b.onInteract && b.onInteract(g, t.id)) return;
    switch (t.id) {
      case 'officeDoor':
        if (doorLocked()) { audio.play('door', { pos: doorPos(), lock: true }); ui.toast('잠겨 있다'); }
        else if (doorOpen()) closeDoor(); else openDoor();
        break;
      case 'emergencyGate': gateOpen() ? closeGate() : openGate(); break;
      case 'gateButton': audio.play('switch', { pos: A('gateButton') }); if (!gateOpen()) openGate(); else closeGate(); break;
      case 'lightSwitch': setOfficeLight(!state.officeLight); ev.light++; audio.play('switch', { pos: A('officeSwitch') }); break;
      case 'chair': case 'monitor': enterCctv(); break;
      case 'clipboard': toggleClip(); break;
      case 'journal': journalOpen ? closeJournal() : openJournal(); break;
      case 'radio': ui.toast('[R]을 누르고 있으면 송신'); break;   // [R]: 키를 바꾸면 UI가 바꾼 키로 보여 줌
    }
  }

  // ── 플레이어 ──
  function setPlayer(x, z, yaw, pitch) {
    player.pos.x = x; player.pos.z = z;
    const y = floorAt(x, z); player.pos.y = y != null ? y : 0;
    if (yaw != null) player.yaw = yaw;
    if (pitch != null) player.pitch = pitch;
    updateCamera(0);
    R('snap');
  }
  function lookAt(x, y, z) {
    if (x && typeof x === 'object') { const v = vec(x); x = v.x; y = v.y; z = v.z; }
    const ey = player.pos.y + player.eye, dx = x - player.pos.x, dz = z - player.pos.z;
    player.yaw = yawTo(dx, dz); player.pitch = Math.atan2(y - ey, Math.hypot(dx, dz));
    updateCamera(0);
    R('snap');
  }
  function movePlayer(dt) {
    const kl = input.keyLook();
    player.yaw += kl.yaw * dt; player.pitch = clamp(player.pitch + kl.pitch * dt, -1.35, 1.35);
    const fw = (input.down('forward') ? 1 : 0) - (input.down('back') ? 1 : 0);
    const st = (input.down('right') ? 1 : 0) - (input.down('left') ? 1 : 0);
    const brisk = input.down('brisk') && !player.crouch;
    const speed = player.crouch ? PLAYER.crouch : brisk ? PLAYER.brisk : PLAYER.walk;
    const fx_ = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
    const len = Math.hypot(fw, st) || 1;
    const vx = (fx_ * fw + rx * st) / len * speed, vz = (fz * fw + rz * st) / len * speed;
    const ox = player.pos.x, oz = player.pos.z;
    if (fw || st) {
      if (world.moveCircle) { try { world.moveCircle(player.pos, vx * dt, vz * dt, PLAYER.radius); } catch (e) { console.error('[game] moveCircle', e); } }
      else { player.pos.x += vx * dt; player.pos.z += vz * dt; }
    }
    if (fw || st) bodyBlock(ox, oz);
    const moved = Math.hypot(player.pos.x - ox, player.pos.z - oz);
    player.moving = moved > 1e-4;
    player.stride += moved; player.bob += moved * (brisk ? 7.5 : 6.5);
    const strideLen = player.crouch ? 0.6 : brisk ? 0.95 : 0.75;
    if (player.stride > strideLen) { player.stride = 0; audio.play('footstep', { mode: player.crouch ? 'crouch' : brisk ? 'brisk' : 'walk' }); }
  }
  // 사람 형체(선임·취객·달걀귀신·손님 1~2단계)를 플레이어가 뚫고 지나가지 않게: 더 가까워지는 걸음만 막음(겹쳐 있어도 빠져나갈 수 있음)
  function bodyBlock(ox, oz) {
    const p = player.pos, bodies = [];
    if (guest.obj.visible && guest.stage >= 1 && guest.stage <= 2) bodies.push(guest.obj.position);
    for (const s of slots.values()) if (s.obj.visible && BODY_KINDS.has(s.kind)) bodies.push(s.obj.position);
    if (!bodies.length) return;
    const hit = (x, z) => bodies.some(b => Math.abs(b.y - p.y) < 1.5 && Math.hypot(x - b.x, z - b.z) < BODY_GAP && Math.hypot(x - b.x, z - b.z) < Math.hypot(ox - b.x, oz - b.z));
    if (!hit(p.x, p.z)) return;
    const ok = (x, z) => !hit(x, z) && (typeof world.isFree !== 'function' || world.isFree(x, z, PLAYER.radius));
    if (ok(p.x, oz)) p.z = oz; else if (ok(ox, p.z)) p.x = ox; else { p.x = ox; p.z = oz; }
    const y = floorAt(p.x, p.z); if (y != null) p.y = y;
  }
  function updateCamera(dt) {
    const wantEye = player.crouch ? EYE.crouch : EYE.stand;
    player.eye = dt ? player.eye + (wantEye - player.eye) * Math.min(1, dt * 10) : player.eye;
    const bob = player.moving ? Math.sin(player.bob) * 0.025 * opt.shake : 0;   // 설정 '화면 흔들림'이 걸음 흔들림에도
    cam.position.set(player.pos.x, player.pos.y + player.eye + bob, player.pos.z);
    cam.rotation.set(player.pitch, player.yaw, 0);
    cam.updateMatrixWorld(true);
  }

  // ── 목표·힌트 ──
  function objective(text, hintPos) {
    state.objective = text || null; objHint = hintPos ? vec(hintPos) : null; objT = 0;
    ui.objective(state.objective);
    log('objective', state.objective);
  }
  function hintCheck() {
    if (!state.objective || state.cctv != null || clipOpen) return;
    if (objT < HINT_AFTER) return;
    objT = 0;
    const text = state.objective;
    ui.objective(null);
    run(function* () { yield 0.35; if (state.objective === text) ui.objective(text); });
    audio.play('paper', { volume: 0.7 });
    if (objHint) audio.play('flicker', { pos: objHint });
    log('hint', text);
  }

  // ── 비트 진행 ──
  function resetRadio() { radio.rx = false; radio.busy = false; ui.radio(BEAT_DEFS[state.beat] && BEAT_DEFS[state.beat].noRadio ? 'hidden' : radio.held ? 'tx' : 'idle'); }
  function enterBeat(id, restoring) {
    const def = BEAT_DEFS[id]; if (!def) { console.error('[game] 없는 비트', id); return; }
    const prev = BEAT_DEFS[state.beat];
    if (prev && prev.exit && !restoring) { try { prev.exit(g); } catch (e) { console.error(e); } }
    kill(t => t.scope === 'beat');
    for (const [k, w] of watchers) if (!w.persist) watchers.delete(k);
    state.beat = id; beatT = 0; cctvTime = {}; local = {}; g.local = local;
    guest.blinks = 0; breathBeat = null; guest.held = false;   // 응시 깜빡임·경고 숨소리는 비트마다 새로
    resetRadio();
    ui.clock(CLOCK[id] || '');
    if (CLOCK[id] && typeof world.setClock === 'function') { try { world.setClock(CLOCK[id]); } catch (e) { console.error(e); } } // 역무실 벽시계
    if (def.chime) {
      audio.play('chime');
      if (state.violations >= 1) caption('차임이 어긋나게 울린다', 2200);   // 위반 1·2: 한 음이 반음 틀어진 차임 — 소리로만 오던 신호를 자막으로도
    }
    objective(def.objective || null);
    try { beforeEnter(g, id); def.enter && def.enter(g); } catch (e) { console.error('[game] enter ' + id, e); }
    if (!restoring) state.checkpoint = snapshot();
    if (def.script) run(def.script);
    log('beat', id);
  }
  function next() { const i = ORDER.indexOf(state.beat); if (i >= 0 && i < ORDER.length - 1) enterBeat(ORDER[i + 1]); }

  function snapshot() {
    const ps = [];
    for (const [, s] of slots) if (s.persist) ps.push({ name: s.name, kind: s.kind, figOpts: s.figOpts, pos: s.obj.position.toArray(), yaw: s.obj.rotation.y, pose: s.pose, decide: s.decide, decideMax: s.decideMax || 0, decided: !!s.decided });
    return {
      beat: state.beat, violations: state.violations, struck: [...state.struck],
      player: { x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: player.yaw, pitch: player.pitch, crouch: player.crouch },
      officeLight: state.officeLight, flashlight: state.flashlight, door: doorOpen(), gate: gateOpen(),
      slots: ps, once: [...once], flags: { ...flags },
    };
  }
  function clearWorldState() {
    kill(() => true); watchers.clear();
    for (const [name] of [...slots]) remove(name);
    exitCctv(); if (clipOpen) closeClip(); if (journalOpen) closeJournal();
    blackout = 0; for (const k in zoneOff) delete zoneOff[k]; endDark = false; dyingDark = false; stareCool = 0; overFlash = 0; subHiUntil = 0; peek = null;
    resetZoom();
    if (flashKill > 0) { flashKill = 0; if (renderer.flashlight) renderer.flashlight.on = state.flashlight; }
    radio.rx = radio.busy = false; radio.held = false; state.control = true;
    fx.collapse = 0; fx.fade = 1; fx.red = 0; fx.flash = 0; fx.shake = 0;
    ui.prompt(null);
  }
  function restore(snap) {
    snap = snap || state.checkpoint; if (!snap) return;
    const cur = BEAT_DEFS[state.beat];
    if (cur && cur.exit) { try { cur.exit(g); } catch (e) { console.error(e); } }
    clearWorldState();
    uiReset();
    auOpt('stopAll'); auOpt('hush', false);
    if (snap.beat !== 'intro') audio.ambience(true); // gameover가 환경음을 끔
    state.violations = snap.violations; state.struck = new Set(snap.struck);
    once = new Set(snap.once); flags = { ...snap.flags }; g.flags = flags;
    for (const s of snap.slots) {
      const ns = place(s.name, s.kind, s.pos, { yaw: s.yaw, pose: s.pose, persist: true, decide: s.decide, decideMax: s.decideMax || 0, figOpts: s.figOpts });
      ns.decided = s.decided;
    }
    player.crouch = snap.player.crouch; player.eye = player.crouch ? EYE.crouch : EYE.stand;
    setPlayer(snap.player.x, snap.player.z, snap.player.yaw, snap.player.pitch);
    state.officeLight = snap.officeLight; setFlashlight(snap.flashlight, true);
    lockDoor(false);
    if (snap.door) openDoor(true); else closeDoor(true);
    if (snap.gate) openGate(true); else closeGate(true);
    audio.setViolation(clamp(state.violations, 0, 2));
    state.mode = 'play'; state.paused = false; ui.pause(false);
    guestPlace(clamp(state.violations, 0, 2));
    applyLights(true);
    ui.fadeBlack(false, 400);
    enterBeat(snap.beat, true);
    state.checkpoint = snap;
    R('snap');
    input.lock();
    log('restore', snap.beat, 'violations', state.violations);
  }
  function resetRun() {
    titleView = false;
    if (renderer.flashlight && renderer.flashlight.aim) renderer.flashlight.aim = null;
    clearWorldState();
    auOpt('stopAll'); auOpt('hush', false);   // 앞 판의 소리(무전·전화벨·긴 효과음)가 새 판에 남지 않게
    state.violations = 0; state.struck = new Set(); once = new Set(); flags = { fake8: false }; g.flags = flags;
    state.officeLight = true; setFlashlight(true, true); state.playT = 0; lastCh = 2; // 처음부터면 CCTV도 2번부터
    lockDoor(false); closeDoor(true); closeGate(true);
    audio.setViolation(0);
    state.beat = null;
    guestPlace(0);
    applyLights(true);
  }

  // ── 게임오버 ──
  // 조명이 '확' 다 켜진 채(형광등 전부, 손전등도 그대로) 화면이 160→80→40으로 뭉개지고, 0.7쯤에서 전부 꺼짐
  // → 정적 3초 → 뒤에서 beep → 돌아보면 손님 → 근무일지
  function startGameOver() {
    state.mode = 'dying'; dyingDark = false; overFlash = 0;
    endDark = false; resetZoom();               // 02:40 문을 열어 끝난 경우도 같은 연출(조명이 확 켜졌다가 뭉개짐)
    state.deaths++;
    const quick = state.deaths >= 2;            // 두 번째 죽음부터: 정적을 줄이고, UI도 짧은 연출(info.quick)
    exitCctv(); if (clipOpen) closeClip(); if (journalOpen) closeJournal();
    ui.objective(null); ui.prompt(null); ui.hud(false); ui.subtitle(null, {});
    kill(() => true); watchers.clear(); // 걷던 인물들도 멈춤
    radio.rx = radio.busy = false;
    if (flashKill > 0) { flashKill = 0; if (renderer.flashlight) renderer.flashlight.on = state.flashlight; }
    applyLights(true);
    flickerZones(Object.keys(world.zones || {}), 0.3);   // 틱틱 하더니 전부 환하게
    log('gameover');
    run(function* () {
      yield 0.35;
      audio.play('gameover', { dur: 1.5 }); // 모든 소리가 빨려 들어감 — 화면이 뭉개지는 것과 같이
      for (let t = 0; t < 1.5; t += STEP) {
        fx.collapse = t / 1.5;
        if (!dyingDark && fx.collapse >= COLLAPSE_DARK) {
          dyingDark = true; applyLights(); setFlashlight(false, true); audio.play('flicker', { volume: 0.6 });
          log('gameover dark');
        }
        yield;
      }
      fx.collapse = 1;
      const hush = quick ? 1.5 : 3;
      audio.silence(hush);
      yield hush;
      guestPlace(3, true); // 뒤에 와 있다
      const f = fwd();
      audio.play('beep', { pos: new THREE.Vector3(player.pos.x - f.x * 0.8, player.pos.y + 1.3, player.pos.z - f.z * 0.8) });
      yield 0.9;
      // 유일한 점프스케어: 돌아보면 거기 있다
      const y0 = player.yaw;
      if (opt.shake >= 0.3) {
        for (let t = 0; t < 0.22; t += STEP) { player.yaw = y0 + Math.PI * (t / 0.22); player.pitch *= 0.8; updateCamera(0); yield; }
      } else { fx.fade = 0; yield 0.1; fx.fade = 1; }   // 흔들림을 줄인 설정: 강제로 돌리지 않고 화면 컷
      player.yaw = y0 + Math.PI; player.pitch = 0.06; updateCamera(0);
      // 돌아보는 순간 형광등이 0.15초 켜짐 → 손님 실루엣. (깜빡임 줄이기면 Render가 flash를 알아서 제한)
      overFlash = state.t + (opt.reduceFlicker ? 0.3 : 0.15); applyLights();   // 깜빡임 줄이기: 한 번 켜졌다 꺼지는 간격을 넓게
      setFlashlight(true, true); R('snap'); fx.collapse = 0.2; fx.shake = 1 * opt.shake; fx.flash = 0.8; // 0.35 넘으면 손전등 원이 사라짐(Render)
      audio.play('stinger');
      log('gameover scare');
      yield 0.45;
      setFlashlight(false, true); fx.fade = 0;
      yield 0.7;
      state.mode = 'over';
      input.unlock();
      const info = overInfo();
      if (state.lastRule != null) info.rule = state.lastRule;   // 마지막으로 어긴 수칙 → "수칙 n — …"
      if (quick) info.quick = true;
      ui.gameOver(info, () => retry());
    }, 'persist');
  }
  // fromUi: UI 버튼이 부른 것(오버레이는 UI가 닫음). R키면 game이 ui.gameOver(null)로 닫기를 요청.
  function retry() { if (state.mode !== 'over') return; auOpt('init'); auOpt('stopAll'); restore(); }
  // 화면 위 것들을 전부 치움 (UI의 추가 API reset이 있으면 그걸, 없으면 아는 것만)
  function uiReset() {
    black.on = false;                            // UI reset이 검은 화면도 걷음
    if (uiRaw && typeof uiRaw.reset === 'function') { ui.reset(); return; }
    ui.subtitle(null, {}); ui.prompt(null); ui.objective(null); ui.cctv(null); ui.fadeBlack(false, 0); ui.hud(true);
  }

  // ── intro 건너뛰기: E를 1초(실제 시간) 길게 누르면 b0030으로 ──
  // 안내: 한 번 본 적이 있거나, intro 중에 키를 누르거나, 첫 판이라도 intro 3초가 지나면 보임
  function setSkipHint(v) {
    const k = v == null ? null : Math.round(v * 50) / 50;
    if (k === skip.shown) return;
    skip.shown = k; uiOpt('skipHint', k);
  }
  // 누른 시간은 실제 시계로(프레임이 느려도 1초는 1초)
  function updateSkip(rdt) {
    const on = state.mode === 'play' && !state.paused && state.beat === 'intro';
    if (!on) { skip.p = 0; skip.t0 = null; if (skip.shown != null) setSkipHint(null); return; }
    const now = performance.now();
    if (input.down('use')) {
      if (skip.t0 == null) skip.t0 = now - skip.p * SKIP_HOLD * 1000;
      skip.p = Math.min(1, (now - skip.t0) / (SKIP_HOLD * 1000)); skip.wake = frameT;
    } else { skip.t0 = null; skip.p = Math.max(0, skip.p - rdt * 2); }
    const show = skip.p > 0 || introSeen || frameT - skip.wake < 3 || beatT >= SKIP_HINT_AT;   // 첫 판에도 3초 뒤부터
    setSkipHint(show ? skip.p : null);
    if (skip.p >= 1) skipIntro();
  }
  function markIntroSeen() { introSeen = true; try { localStorage.setItem('unclaimed.introSeen', '1'); } catch (e) { /* */ } }
  // 건너뛰어도 intro가 끝까지 갔을 때와 같은 상태로: 전화·자막·시간 카드를 치우고, 검은 화면에서 b0030이 페이드인
  // (수칙지·일지·무전기·HUD·환경음·조작은 intro.exit이 평소처럼 맞춤)
  function skipIntro() {
    if (state.beat !== 'intro' || state.mode !== 'play') return;
    skip.p = 0; setSkipHint(null);
    kill(t => t.scope === 'beat');
    auOpt('stopAll');
    if (clipOpen) closeClip(); if (journalOpen) closeJournal();
    uiReset();
    ui.hud(false); ui.fadeBlack(true, 0);
    markIntroSeen();
    log('skip intro');
    next();
  }

  // ── 끝 ──
  function finish() {
    state.mode = 'end';
    exitCctv(); ui.objective(null); ui.prompt(null); ui.hud(false);
    input.unlock();
    const s = Math.floor(state.playT);
    // time = 역 시계(02:40 — 여기까지). 실제로 걸린 시간은 playTime으로 따로. rows·hook = 근무일지 마지막 줄과 2장 훅(UI가 그림)
    ui.endCard({ violations: state.violations, time: CLOCK.end || '02:40', playTime: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`,
      rows: ENDCARD ? ENDCARD.rows : undefined, hook: ENDCARD ? ENDCARD.hook : undefined }, () => restartAll());
  }
  function restartAll() { auOpt('init'); auOpt('stopAll'); resetRun(); uiReset(); state.mode = 'play'; state.paused = false; input.lock(); enterBeat(ORDER[0]); }

  function setFlashlight(on, silent) {
    state.flashlight = !!on;
    if (renderer.flashlight) renderer.flashlight.on = state.flashlight && !(flashKill > 0);
    if (!silent) audio.play('switch', { volume: 0.35 });
  }
  const pauseHandlers = {
    resume: () => { auOpt('init'); if (state.mode === 'play') { setPaused(false); input.lock(); } },   // 버튼 = 사용자 제스처 → 소리 다시 켜기
    restart: () => { auOpt('init'); setPaused(false); restartAll(); },
  };
  function setPaused(on) {
    if (state.paused === on) return;
    state.paused = on; ui.pause(on, pauseHandlers); input.clear();
    if (on) input.unlock(); // 멈춤 메뉴를 마우스로 누를 수 있게
    if (on && radio.held) radioUp();
    if (on) auOpt('suspend'); else auOpt('resume');
    log('pause', on);
  }

  // ── 사건 처리 (프레임마다) ──
  function processInput() {
    for (const e of input.drain()) {
      if (!e.down) { if (e.action === 'radio') radioUp(); continue; }
      if (e.repeat) continue;
      if (state.beat === 'intro' && state.mode === 'play') skip.wake = frameT;   // intro 중 아무 키 → 건너뛰기 안내
      if (state.mode === 'over') { if (e.action === 'radio') retry(); continue; }
      if (state.mode !== 'play') continue;
      if (e.action === 'pause') {
        // 멈춤 중 Esc는 아무것도 안 함: 재개는 '계속하기'나 화면 클릭으로만(포인터 락은 클릭이 있어야 걸림 — Esc로 풀면 시점이 죽은 채 진행됨)
        if (state.paused) continue;
        if (frameT - lastLockLoss < 0.35) continue;   // 같은 Esc로 포인터 락이 먼저 풀림(아래에서 처리됨)
        if (state.cctv != null) exitCctv();
        else if (journalOpen) closeJournal();
        else setPaused(!state.paused);
        continue;
      }
      if (state.paused || !state.control) continue;
      switch (e.action) {
        case 'light': setFlashlight(!state.flashlight); break;
        case 'crouch': player.crouch = !player.crouch; break;
        case 'rules': toggleClip(); break;
        case 'use': if (state.cctv != null) exitCctv(); else if (journalOpen) closeJournal(); else interact(); break;
        case 'radio': radioDown(); break;
        case 'ch1': setCh(1); break;
        case 'ch2': setCh(2); break;
        case 'ch3': setCh(3); break;
        case 'ch5': setCh(5); break;
      }
    }
  }
  // 실제 브라우저: 포인터 락 중 Esc는 브라우저가 먼저 먹고 락을 푼다.
  // CCTV 중이었거나(또는 같은 Esc로 방금 CCTV에서 나왔으면) CCTV 나가기만 — 멈춤 메뉴는 띄우지 않음. 화면을 클릭하면 다시 잡힘.
  input.onLockChange(on => {
    if (on) return;
    lastLockLoss = frameT;
    if (state.mode !== 'play') return;
    if (state.cctv != null || frameT - lastCctvExit < 0.35) {
      exitCctv();
      if (!state.paused) ui.toast('화면을 클릭하면 다시 둘러봅니다', 2200);
      return;
    }
    setPaused(true);
  });
  // 화면 클릭: 진행 중인데 포인터 락이 풀려 있으면 다시 잡음. 멈춤 중이면 이어 하기(멈춤 패널 안을 누른 건 빼고)
  input.onCanvasClick(e => {
    if (state.mode !== 'play') return;
    if (state.paused) {
      const t = e && e.target;
      if (t && t.closest && t.closest('.p-in, .u-set')) return;
      pauseHandlers.resume();
      return;
    }
    if (!input.isLocked()) input.lock();
  });
  if (typeof input.onLockError === 'function') input.onLockError(() => { if (state.mode === 'play' && !state.paused) ui.toast('화면을 클릭하면 계속합니다', 2600); });
  if (uiRaw && typeof uiRaw.onSettings === 'function') uiRaw.onSettings(s => {
    if (!s) return;
    if (s.sens != null) input.sens = +s.sens;
    if (s.volume != null) audio.setVolume(+s.volume);
    if (s.lowres != null) fx.lowres = !!s.lowres;
    if (s.reduceFlicker != null) { opt.reduceFlicker = !!s.reduceFlicker; renderer.reduceFlicker = opt.reduceFlicker; world.reduceFlicker = opt.reduceFlicker; }
    if (s.boost != null) auOpt('setBoost', !!s.boost);
    if (s.invertY != null) input.invertY = !!s.invertY;
    if (s.shake != null && isFinite(+s.shake)) opt.shake = clamp(+s.shake, 0, 1);
  });
  // 탭을 숨기거나 창을 떠나면 멈춤(소리도 멈춤), 돌아오면 멈춤 메뉴에서 이어 하기
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (state.mode === 'play') setPaused(true); auOpt('suspend'); }
    else if (!(state.mode === 'play' && state.paused)) auOpt('resume');
  });
  window.addEventListener('blur', () => { if (state.mode === 'play' && !state.paused) setPaused(true); });
  if (canvas && canvas.addEventListener) canvas.addEventListener('webglcontextlost', () => {
    log('webglcontextlost');
    if (state.mode === 'play' && !state.paused) setPaused(true);
  });

  // ── 고정 스텝 ──
  function step(dt) {
    state.t += dt; beatT += dt; objT += dt;
    if (state.mode === 'play') state.playT += dt;
    if (state.mode === 'play' && state.control && state.cctv == null) movePlayer(dt);
    updateCamera(dt);
    if (blackout > 0) blackout = Math.max(0, blackout - dt);
    if (flashKill > 0) { flashKill = Math.max(0, flashKill - dt); if (!(flashKill > 0) && renderer.flashlight) renderer.flashlight.on = state.flashlight; }
    applyLights();
    runTasks();
    if (state.mode === 'play') {
      if (state.cctv != null) cctvTime[state.cctv] = (cctvTime[state.cctv] || 0) + dt;
      updateWatchers(dt);
      updateDecide();
      updateGuest(dt);
      hintCheck();
      const def = BEAT_DEFS[state.beat];
      if (def && def.update) { try { def.update(g, dt); } catch (e) { console.error('[game] update', e); } }
    }
  }
  const listenerPos = new THREE.Vector3(), listenerFwd = new THREE.Vector3();
  let last = performance.now(), acc = 0, cctvTick = -1;
  function frame(now) {
    requestAnimationFrame(frame);
    const rdt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
    frameT += rdt;
    processInput();
    const look = input.takeLook();
    const running = (state.mode === 'play' && !state.paused) || state.mode === 'dying';
    if (running) {
      if (state.mode === 'play' && state.control && state.cctv == null) { player.yaw += look.yaw; player.pitch = clamp(player.pitch + look.pitch, -1.35, 1.35); }
      acc += rdt * g.timeScale;
      let n = 0;
      while (acc >= STEP && n < 600) { acc -= STEP; step(STEP); n++; }
      if (n >= 600) acc = 0;
    } else acc = 0;
    // 연출 값 감쇠
    fx.red = Math.max(0, (fx.red || 0) - rdt * 1.1);
    fx.flash = Math.max(0, (fx.flash || 0) - rdt * 1.6);
    fx.shake = Math.max(0, (fx.shake || 0) - rdt * 1.5);
    // 상호작용 대상
    if (state.mode === 'play' && state.control && state.cctv == null && !state.paused) {
      const t = findTarget(); const lbl = t ? labelFor(t) : null;
      target = t;
      if (lbl !== (g._lastPrompt || null)) { g._lastPrompt = lbl; ui.prompt(lbl); }
    } else if (g._lastPrompt) { g._lastPrompt = null; target = null; ui.prompt(null); }
    if (state.cctv != null) { const s = Math.floor(beatT); if (s !== cctvTick) { cctvTick = s; ui.cctv(cctvInfo(state.cctv)); } }
    updateSkip(rdt);
    try { world.update && world.update(rdt, frameT); } catch (e) { console.error('[game] world.update', e); }
    cam.getWorldPosition(listenerPos); cam.getWorldDirection(listenerFwd);
    audio.setListener(listenerPos, listenerFwd);
    // 멈춤 중이거나 검은 화면이 다 덮었으면 그리지 않음(마지막 프레임이 그대로 남음) — 멈춤 뒤에 매 프레임 수백 draw call을 버리지 않게
    const covered = state.paused || (black.on && frameT >= black.at);
    if (!covered) R('render', rdt, frameT);
    g.rendered = !covered;
  }

  // ── 디버그 ──
  const logs = [];
  function log(...a) { logs.push([+state.t.toFixed(2), ...a]); if (logs.length > 400) logs.shift(); if (g.verbose) console.log('[game]', ...a); }

  // 비트에 넘기는 객체
  const g = {
    THREE, scene, world, renderer, audio, ui, input, state, player, guest, ev, radio,
    flags, local, dt: STEP, timeScale: 1, verbose: false, logs,
    A, vec, wait, until, say, caption, captionAt, subQuiet, sfx, run, walk, next, objective, violate, violateOnce, fatal, place, remove, setLayer,
    // 환경음 바닥: hush(on, fade=0.6, floor=0.12) — 소리 모듈이 floor를 모르면 그냥 끔
    hush: (on, fade, floor) => (fade == null && floor == null ? auOpt('hush', !!on) : floor == null ? auOpt('hush', !!on, fade) : auOpt('hush', !!on, fade == null ? 0.6 : fade, floor)),
    monitorCut, doorPos, markIntroSeen, skipIntro, log, zoom,
    // 손님을 연출이 잡아 둠(on): 안 보이게 하고, 비트가 끝날 때까지 돌아오지 않음 (02:40 — 이제 문 앞에 있다)
    guestHold: on => { if (on) { guestHide(); guest.held = true; } else { guest.held = false; } },
    checkpoint: () => { state.checkpoint = snapshot(); log('checkpoint', state.beat); },
    slot: n => slots.get(n) || null, slots, head: headOf, seen, looking, lit, watchLit, unwatch: k => watchers.delete(k), watchers,
    isDecided: n => { const s = slots.get(n); return !!(s && s.decided); }, decideNow: decideSlot,
    distTo: dist2, inOffice, nearDoor, inCctv: () => state.cctv != null, cctvTime: ch => cctvTime[ch] || 0, resetCctvTime: ch => { cctvTime[ch] = 0; },
    openDoor, closeDoor, lockDoor, doorOpen, doorLocked, openGate, closeGate, gateOpen,
    setOfficeLight, blink, flickerZones, setFlashlight, setPlayer, lookAt, radioLine, seenDirect, titleScene,
    clipOpen: () => clipOpen, journalOpen: () => journalOpen, refreshClipboard: () => refreshClip(), closeClip,
    setControl: on => { state.control = !!on; if (!on) { exitCctv(); ui.prompt(null); } },
    setEndDark: on => { endDark = !!on; applyLights(); },
    finish, restore, retry, snapshot, enterBeat, jump, start, step, advance, getTarget: () => target,
  };

  function jump(id) {
    if (!BEAT_DEFS[id]) return false;
    const keep = { violations: state.violations, struck: [...state.struck] };
    clearWorldState();
    state.violations = keep.violations; state.struck = new Set(keep.struck);
    state.mode = 'play'; state.paused = false; ui.pause(false); state.control = true;
    uiReset();
    auOpt('hush', false);
    lockDoor(false);
    if (id !== 'intro') audio.ambience(true);
    guestPlace(clamp(state.violations, 0, 2));
    applyLights(true);
    const jp = BEAT_DEFS[id].jumpPos;
    if (jp) { const p = A(jp[0]) || vec(jp[0]); setPlayer(p.x, p.z, jp[1] || 0, 0); }
    state.beat = null;
    enterBeat(id);
    return true;
  }
  // 시작 화면 뒤 배경: 불 꺼진 대합실, 손전등 원 안의 역명판, 원 가장자리의 덩어리 하나
  function titleScene(o = {}) {
    if (state.mode !== 'title') return false;
    titleView = true;
    const p = o.pos || [12.5, 4.0];
    setPlayer(p[0], p[1], o.yaw != null ? o.yaw : -0.3, o.pitch != null ? o.pitch : 0.06);
    setFlashlight(true, true);
    if (renderer.flashlight) renderer.flashlight.aim = o.aim || null;   // 원을 글씨 옆으로(오버레이에 안 가리게)
    if (o.blob !== false) place('titleBlob', 'blob', o.blob || [15.9, 0, 0.9], { face: [p[0], 0, p[1]] });
    applyLights(true);
    R('snap');
    return true;
  }
  function start() {
    resetRun();
    state.mode = 'play';
    input.lock();
    enterBeat(ORDER[0]);
  }
  function advance(sec) { const n = Math.round(sec / STEP); for (let i = 0; i < n; i++) { processInput(); step(STEP); } }

  // 처음 상태
  const ps = A('playerStart');
  setPlayer(ps.x, ps.z, 0, 0);
  setFlashlight(true, true);
  guestPlace(0);
  applyLights(true);
  requestAnimationFrame(frame);

  window.UNCLAIMED = {
    state, jump, violate, world, renderer, setPlayer, game: g, player, lookAt,
    aim(id) { const o = world.interactables && world.interactables.get(id); if (!o) return false; const c = new THREE.Vector3(); new THREE.Box3().setFromObject(o).getCenter(c); lookAt(c.x, c.y, c.z); return true; },
    advance, start, retry, restore, logs, titleScene,
    fresh() { resetRun(); uiReset(); state.mode = 'play'; state.paused = false; ui.pause(false); },
    get local() { return g.local; },
    get timeScale() { return g.timeScale; }, set timeScale(v) { g.timeScale = v; },
    get target() { return target; },
    get skipP() { return skip.p; },   // intro 건너뛰기 진행(0..1) — 테스트가 실제 시간 대신 게임 상태로 판정
    key(code, down = true) { input.inject(code, down); },
    press(code) { input.inject(code, true); input.inject(code, false); },
    slots: () => [...slots.values()].map(s => ({ name: s.name, kind: s.kind, pos: s.obj.position.toArray().map(v => +v.toFixed(2)), decided: !!s.decided })),
    guest: () => ({ stage: guest.stage, pos: guest.obj.position.toArray().map(v => +v.toFixed(2)), yaw: +guest.obj.rotation.y.toFixed(3), pose: guest.obj.userData.pose || null, visible: guest.obj.visible }),
    clip: () => clipOpen,
  };
  return g;
}
