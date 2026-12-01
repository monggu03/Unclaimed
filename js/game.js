// 인수인계 / Unclaimed — 게임 로직
// 고정 스텝 60Hz 로직 + rAF 렌더. 비트(beats.js)는 제너레이터 코루틴으로 진행한다.
//   yield 2.5            → 2.5초(게임 시간) 기다림
//   yield g.until(fn, t) → fn()이 참이 될 때까지(t초 넘으면 false를 돌려받음)
//   yield g.say(line)    → 대사(소리 + 자막)가 끝날 때까지
//   yield                → 다음 스텝
//   yield* g.walk(...)   → 인물을 경로대로 걷게 함
// 장(chapter)마다 다른 것(배치·대사·비트·역·1장 장치)은 bootGame({ chapter })로 받는다. 이 파일엔 장 좌표·비트 이름이 없다.
//   chapter.data(장 데이터) · chapter.beats(BEAT_DEFS 등) · chapter.buildWorld · chapter.rig(g, k)(장 장치·규칙 훅) · chapter.intro · chapter.titleScene
import { EYE, PLAYER } from './const.js';
import { createInput, KEYMAP } from './input.js';

const STEP = 1 / 60;
const LIT_ON = 0.5, LIT_WARN = 0.6, LIT_VIOLATE = 1.2, DECIDE_AT = 0.05;
const DECIDE_CORE = 0.9;                  // decideHold가 있는 자리(발권기 옆): 빛 중심(가운데 점 근처)에 들어야 — inFlashlight 안쪽 원은 1
const STARE_MAX = 2.0, STARE_BLINK = 0.5; // 손님을 정면으로 2초 넘게 보면 그 구역이 0.5초 꺼짐(그 사이 자세가 바뀌거나 사라짐)
const STARE_CAP = 2;                      // 응시 깜빡임(맨눈·CCTV 합쳐서)은 비트당 최대 2번 — 책상에서 2초마다 깜빡이지 않게
const GUEST_RETURN = 15;                  // 사라진 손님은 그 자리를 15초 동안 안 볼 때 돌아옴
const CCTV_STARE = 2.5;                   // CCTV로 손님을 2.5초 넘게 보면 잡음 한 번 → 손님이 그 카메라를 봄(승강장이면 비어 있음)
const COLLAPSE_DARK = 0.7;                // 게임오버: 뭉개짐이 이만큼 진행되면 소등
const DOOR_STAND = 1.5;                   // 문을 열어 버린 게임오버: 손님이 문간에 서 있는 시간(초)
const SKIP_HOLD = 1.0;                    // intro: E를 1초 길게 누르면 건너뜀(실제 시간)
const SKIP_HINT_AT = 3.0;                 // 첫 판에도 intro 3초 뒤부터 건너뛰기 안내
const DECIDE_DIP = [0.3, 0.15];           // '정해지는' 순간 손전등이 반드시 한 번 어두워짐(내가 비춰서 바뀌었다) — renderer.flashlight.dip
const AIM_CONE = 0.045;                   // E 조준 허용치: 화면 가운데에서 약 2.6° 안에 들어온 가장 가까운 대상
const AIM_FAR = 2.0;
const HINT_AFTER = 45;                    // 할 일이 이만큼 진행 없으면 메모가 한 번 깜빡이고, 그쪽에서 작은 발소리
const HINT_STEP_MAX = 4.0, HINT_STEP_MIN = 1.5; // 힌트 발소리: 목표 쪽으로 최대 4m 앞에서(목표가 1.5m 안이면 안 냄)
const ZOOM_FOV = 0.42;                    // 수칙 3 얼굴 확인: 당겨 볼 때 fov 배율(70° → 약 29°, 저해상도에서도 눈이 몇 픽셀은 되게)
const ZOOM_ASSIST = 0.6;                  // 당기는 동안 시선을 얼굴 쪽으로 이만큼(남은 각도의 60%) 보정
const LEAN_FOV = 0.1, LEAN_RADIUS = 0.2;  // '비추는 중' 진행: 다 차면 fov는 10% 좁아지고 손전등 원은 20% 모임(UI 막대 대신)
const BODY_GAP = 0.5; // 사람 형체와 플레이어 중심 사이 최소 거리 (서로 뚫고 지나가지 않게)
const WALK_LOOK = 0.45, WALK_WAIT = 3.0;  // 걷는 인물: 앞 0.45m 안 경로에 플레이어가 있으면 멈춰 기다리고, 3초 넘으면 살짝 비켜 감
const BODY_KINDS = new Set(['senior', 'drunk', 'faceless', 'guest']);
// 인물 종류별 '머리(판정점)' 높이. props가 userData.headY를 주면 그걸 씀.
const HEAD_Y = { senior: 1.55, drunk: 1.5, faceless: 1.55, guest: 1.78, seated: 1.0, shadow: 1.3, blob: 0.55, extinguisher: 0.35 };
const yawTo = (dx, dz) => Math.atan2(-dx, -dz); // yaw 0 = -z (beats는 g.yawTo)
const wrapAng = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// 키가 '실제로' 눌려 있는가. UI는 게임오버·끝 카드에서 R(다시 하기)을 먼저 가로채므로(stopImmediatePropagation)
// input이 그 keydown을 못 본다 → ui.init()보다 먼저(이 모듈을 불러올 때) window에 건다.
const rawHeld = new Set();
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', e => rawHeld.add(e.code), true);
  window.addEventListener('keyup', e => rawHeld.delete(e.code), true);
  window.addEventListener('blur', () => rawHeld.clear());
}

// ─────────────────────────────────────────────
// 모듈 연결 (main.js와 tests/game.html이 같이 씀)
// chapter: 장 하나(js/ch1/index.js의 chapter). buildWorld를 따로 넘기면 장의 것 대신 씀(테스트의 가짜 world)
export function bootGame({ THREE, buildWorld, Renderer, audio, ui, makeFigure, canvas, chapter, carry, goChapter }) {
  if (!chapter || !chapter.beats) throw new Error('[game] bootGame: chapter가 없음 — js/ch1/index.js의 chapter를 넘길 것');
  const D = chapter.data || {};
  const scene = new THREE.Scene();
  const renderer = new Renderer(canvas);
  const world = (buildWorld || chapter.buildWorld)(scene);
  renderer.setScene(scene);
  renderer.setOccluders(world.occluders);
  renderer.setupCCTV(D.CCTV || [], world.monitorMesh);
  if (typeof audio.setPlaces === 'function') audio.setPlaces(D.SOUND_PLACES || null);   // pos 없는 소리의 기본 자리(장마다)
  if (typeof ui.useChapter === 'function') ui.useChapter(D, { n: chapter.id });       // CCTV 채널·수칙지·'일곱 줄'·장 문구
  ui.init();
  const game = createGame({ THREE, scene, world, renderer, audio, ui, makeFigure, canvas, chapter, carry, goChapter });
  return { scene, renderer, world, game, chapter };
}

// ── 진행 저장(이어하기) ── 장이 끝 카드를 띄울 때 chapter.progress(g)를 저장하고, 시작 화면의 '이어하기'와 다음 장이 읽는다.
// 모양: { chapter: 다음 장 번호, v: 끝낸 장의 위반 수, flags: { … }, at: 저장 시각(ms) }
export const PROGRESS_KEY = 'unclaimed.progress';
export function loadProgress() {
  try { const o = JSON.parse(localStorage.getItem(PROGRESS_KEY) || 'null'); return o && typeof o === 'object' && o.chapter ? o : null; } catch (e) { return null; }
}
export function saveProgress(p) {
  if (!p || typeof p !== 'object') return null;
  const o = { ...p, at: Date.now() };
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(o)); } catch (e) { /* 사생활 보호 모드 등 */ }
  return o;
}

// ─────────────────────────────────────────────
function createGame({ THREE, scene, world, renderer, audio, ui, makeFigure, canvas, chapter, carry = null, goChapter = null }) {
  // ── 장 ── 데이터·비트. 장 장치·규칙 훅(R)은 g를 만든 뒤에 chapter.rig(g, K)로 (아래 '장 장치')
  const D = chapter.data || {}, B = chapter.beats;
  const BEAT_DEFS = B.BEAT_DEFS, ORDER = D.BEATS || Object.keys(BEAT_DEFS), CLOCK = D.CLOCK || {}, CCTV = D.CCTV || [];
  const INTRO = chapter.intro ? chapter.intro.beat : null;   // E를 길게 눌러 건너뛸 수 있는 첫 비트(검은 화면)
  const INTRO_KEY = (chapter.intro && chapter.intro.seenKey) || `unclaimed.ch${chapter.id}.introSeen`;
  let R = null;
  // 검은 화면이 화면을 다 덮는 동안은 렌더를 건너뛴다(마지막 프레임 유지) → fadeBlack을 지켜봄
  const black = { on: false, at: 0 };   // at = 다 덮이는 frameT
  const fadeBlack = (on, ms = 700) => { black.on = !!on; black.at = frameT + Math.max(0, +ms || 0) / 1000 + 0.05; return ui.fadeBlack(on, ms); };
  // 이번 라운드에 생긴 다른 모듈 함수(audio.has, ui.pauseWait, ui.flashlight)는 typeof로 확인하고 부름
  const has = (o, k) => typeof o[k] === 'function';
  const sfx = (n, o) => (!has(audio, 'has') || audio.has(n) ? audio.play(n, o) : null);   // 소리 모듈이 아는 이름만
  const input = createInput(canvas);
  const cam = renderer.camera;
  cam.rotation.order = 'YXZ';
  const fx = renderer.fx;

  const vec = p => p == null ? null : p.isVector3 ? p.clone() : Array.isArray(p) ? new THREE.Vector3(p[0], p[1], p[2]) : new THREE.Vector3(p.x, p.y || 0, p.z);
  const A = n => { const w = world.anchors[n]; return w ? vec(w) : D.ANCHORS && D.ANCHORS[n] ? vec(D.ANCHORS[n]) : null; };
  const floorAt = (x, z) => { try { const y = world.floorAt(x, z); return typeof y === 'number' ? y : null; } catch (e) { return null; } };

  // ── 상태 ──
  const state = {
    beat: null, violations: 0, officeLight: true, flashlight: true, struck: new Set(), checkpoint: null,
    mode: 'title',     // title | play | dying | over | end
    paused: false, pauseWait: false, cctv: null, objective: null, t: 0, playT: 0, control: true,
    lastRule: null, deaths: 0,
  };
  // 설정(ui.onSettings): 화면 흔들림 배수 0..1, 깜빡임 줄이기
  const opt = { shake: 1, reduceFlicker: false };
  const player = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, roll: 0, crouch: false, eye: EYE.stand, stride: 0, moving: false, bob: 0 };
  const radio = { rx: false, busy: false, held: false, lastIdle: -99 };
  let radioGate = false;           // 다시 하기를 R로 눌렀으면 그 R을 뗄 때까지 무전 입력을 받지 않음(다시 하기 키 = 무전 키)
  const ev = { clipOpen: 0, clipClose: 0, gateOpen: 0 };
  let flags = {};                  // 장이 정함(R.flags()) — 판마다 새로
  const memo = {};                 // 한 판의 기억: 체크포인트로 되돌려도 남음(처음부터 하면 지움) — 1장: 02:40에 문을 연 적이 있나
  let once = new Set();
  let local = {};
  let beatT = 0, objT = 0, objHint = null, blackout = 0, frameT = 0, lastLockLoss = -9, lastCctvExit = -9;
  let cctvTime = {}, lastCh = null, journalOpen = false, clipOpen = false;   // lastCh: 처음엔 R.cctvFirst
  let target = null; // 지금 E로 쓸 수 있는 것
  const zoneOff = {}; // 구역별 강제 소등 끝 시각
  let endDark = false, dyingDark = false, titleView = false, titleDark = new Set();
  let flashKill = 0, stareCool = 0; // flashKill>0이면 손전등이 잠깐 죽음(손님 응시 깜빡임)
  let breathBeat = null;            // 경고 숨소리는 비트당 한 번(그림자를 스칠 때마다 나지 않게)
  const BASE_FOV = cam.fov;         // 수칙 3 얼굴 확인의 짧은 당겨 보기(fov)가 끝나면 여기로
  let zoomTask = null;
  const lean = { want: 0, t: -9, v: 0 }; // '비추는 중' 진행(0..1): 매 스텝 g.lean(p)로 요청, 요청이 끊기면 0으로 돌아감
  let dyingTask = null, dyingDone = null; // 게임오버 연출 코루틴 / 끝(카드 띄우기). 두 번째 죽음부터는 키·클릭으로 넘김
  let overFlash = 0;                // 게임오버: 돌아보는 순간 형광등이 잠깐 켜짐(state.t 기준 끝 시각)
  let subHiUntil = 0;               // 무전·전화 자막이 화면에 남아 있는 끝 시각(state.t) — 낮은 대사가 덮지 않게
  let peek = null;                  // 00:40 첫 CCTV: CH3를 0.2초 먼저 보여 주는 중 { want }
  const skip = { p: 0, wake: -9, shown: null, t0: null };
  let introSeen = false;
  try { introSeen = localStorage.getItem(INTRO_KEY) === '1'; } catch (e) { /* */ }
  const lastLight = {}, lastLevel = {}, lastEm = {};

  // ── 인물/물건 자리(slot) ──
  const slots = new Map(); // name → { name, kind, obj, persist, decide, pose, stride, onDecide }
  function makeFig(kind, opts) {
    let o = null;
    try { o = makeFigure(kind, opts || undefined); } catch (e) { console.error('[game] makeFigure(' + kind + ')', e); }
    if (!o) { o = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.6, 0.3), new THREE.MeshPhongMaterial({ color: 0x222222 })); o.geometry.translate(0, 0.8, 0); o.userData.gameOwned = true; }
    o.userData.kind = o.userData.kind || kind;
    return o;
  }
  function setPose(obj, pose) { if (pose && obj.userData.setPose) { try { obj.userData.setPose(pose); } catch (e) { console.error(e); } } }
  // 장면에서 뺀 인물의 '그 인물만의' 자원을 내림 (다시 하기마다 쌓이지 않게).
  // 공용 GLB 지오메트리·공용 재질은 절대 지우지 않는다 — 인물이 가진 것은 props의 userData.dispose()가 안다.
  function disposeFig(obj) {
    if (!obj) return;
    const ud = obj.userData;
    if (ud.gameOwned) { obj.geometry.dispose(); obj.material.dispose(); return; } // makeFig의 대체 상자(이 파일이 만든 것)
    try { ud.dispose(); } catch (e) { console.error('[game] figure.dispose', e); }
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
    if ('decideHold' in o) { s.decideHold = o.decideHold || 0; s.decideAcc = 0; } // 빛 중심에 이만큼(초) 비춰야 정해짐(0 = 원 가장자리에 닿자마자)
    s.obj.visible = true;
    s.obj.updateMatrixWorld(true);
    return s;
  }
  function remove(name) { const s = slots.get(name); if (s) { dropFig(s.obj); slots.delete(name); } }
  // 렌더 레이어: 'cctv'(CCTV에만) | 'eye'(맨눈에만) | null(둘 다)
  function setLayer(obj, which) {
    const L = renderer.layers;
    const n = which == null ? 0 : L[which] != null ? L[which] : +which;
    obj.traverse(o => o.layers.set(n));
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
    const st = R.guestStages[clamp(stage, 0, R.guestStages.length - 1)];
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
    if (R.onGuest) R.onGuest(stage, !!nearPlayer);   // 장 훅(2장: 반사 전용 레이어)
  }
  // 손님이 p(카메라·플레이어)를 정면으로 봄. 바꾸는 순간은 깜빡임·잡음에 가려서만 부를 것
  function guestFace(p, pose = 'facing') {
    p = vec(p); const o = guest.obj.position;
    guest.obj.rotation.y = yawTo(p.x - o.x, p.z - o.z);
    setPose(guest.obj, pose);
    guest.obj.updateMatrixWorld(true);
  }
  const camPos = ch => { const c = CCTV.find(c => c.ch === ch); return c ? vec(c.pos) : null; };
  // CCTV 화면에 잡음 한 번: 같은 채널을 다시 걸면 렌더러가 채널 전환 잡음을 냄
  function cctvStatic(vol = 0.5) {
    if (state.cctv == null) return;
    renderer.cctvMode(null); renderer.cctvMode(state.cctv);
    audio.play('static', { volume: vol });
  }
  function guestHeadAt(stage) { const p = A(R.guestStages[clamp(stage, 0, R.guestStages.length - 1)].a); p.y += HEAD_Y.guest; return p; }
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
      if (!seen(h)) { guest.away += dt; if (guest.away > GUEST_RETURN) { guest.hidden = false; guest.obj.visible = true; setPose(guest.obj, R.guestStages[guest.stage].pose); guest.ccFaced = null; log('guest back', guest.stage); } }
      else guest.away = 0;
      return;
    }
    if (state.cctv != null) { guest.stare = 0; updateCctvStare(dt); return; }
    guest.ccStare = 0;
    if (guest.stage < 1 || guest.stage > 2 || (R.stare && !R.stare(guest.stage))) { guest.stare = 0; return; }
    if (state.t < stareCool || guest.blinks >= STARE_CAP) { guest.stare = 0; return; }
    const v = renderer.onScreen(h);              // 정면 가까이(화면 가운데 쪽)로 보고 있을 때만
    if (v > 0.55 && dist2(h) < 18) guest.stare += dt; else guest.stare = Math.max(0, guest.stare - dt * 0.5);
    if (guest.stare < STARE_MAX) return;
    guest.stare = 0;
    const stage = guest.stage, zs = R.stareZones(stage);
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
  function killFlash(sec) { flashKill = Math.max(flashKill, sec); renderer.flashlight.on = false; }

  // ── 시야 판정 ──
  function fwd() { return new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw)); }
  function lit(pos, radius = 0.3) {
    if (!pos || state.cctv != null || !state.flashlight) return 0;
    return renderer.inFlashlight(pos, radius);
  }
  const onCh = (pos, ch) => renderer.onCCTV(pos, ch) > 0;
  const monPos = new THREE.Vector3();
  // 화면 어디에든 걸치면 '보임' (손님·사라짐·바뀜은 이 기준으로 절대 안 보여 줌). CCTV 전체 화면과 책상 모니터(2×2)까지.
  function seen(pos) {
    if (!pos) return false;
    if (state.cctv != null) return onCh(pos, state.cctv);
    if (renderer.onScreen(pos) > 0) return true;
    if (world.monitorMesh) {
      world.monitorMesh.getWorldPosition(monPos);
      if (dist2(monPos) < 3.5 && renderer.onScreen(monPos, 0.2) > 0) for (const c of CCTV) if (onCh(pos, c.ch)) return true;
    }
    return false;
  }
  const dist2 = p => { p = vec(p); return Math.hypot(p.x - player.pos.x, p.z - player.pos.z); };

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
      if (w.onTick) w.onTick(w.acc);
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
    renderer.flashlight.flicker(0.35);                           // 손전등이 잠깐 떨림
    const sh = slots.get('shadow');
    if (sh) { sh.growth = Math.min(1, (sh.growth || 0) + 0.3); sh.obj.userData.setGrowth(sh.growth); }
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
    // '내가 비춰서 바뀌었다'가 느껴지게: 바뀌는 그 순간 손전등이 반드시 한 번 어두워졌다 돌아옴(확률 떨림이 아니라 dip) + 작은 '틱' + 소리 자막
    audio.play('decide', { pos: hp });
    renderer.flashlight.dip(DECIDE_DIP[0], DECIDE_DIP[1]);
    captionAt('틱', hp, 900);
    log('decide', name, kind);
    cb && cb(kind);
  }
  function updateDecide() {
    if (state.cctv != null || !state.flashlight) return;
    for (const [name, s] of slots) {
      if (!s.decide) continue;
      const h = headOf(name);
      if (s.decideMax && dist2(h) > s.decideMax) continue;
      if (s.decideHold) {   // 빛 중심(가운데 점 근처)에 decideHold초 넘게 비춰야 — 정해지는 순간을 똑바로 보게
        s.decideAcc = lit(h, 0.3) >= DECIDE_CORE ? s.decideAcc + STEP : Math.max(0, s.decideAcc - STEP);
        if (s.decideAcc >= s.decideHold) decideSlot(name);
      } else if (lit(h, 0.45) > DECIDE_AT) decideSlot(name);
    }
  }

  // ── 조명 ──
  // 여기서는 장과 무관한 것만: 게임오버(dying)는 뭉개지는 게 보이게 전부 켜졌다가(COLLAPSE_DARK에서) 전부 꺼짐, 위반 깜빡임(blackout)·
  // 구역 강제 소등(blink)·끝 소등(endDark)·시작 화면. 그 밖의 '평소' 값(위반 단계별 소등·비상등·절반, 비트별 밝기)은 장 규칙(R.zoneOn 등)
  const dying = () => state.mode === 'dying';
  function zoneWanted(z) {
    if (dying() && state.t < overFlash) return true;   // 돌아보는 순간 형광등이 잠깐 → 손님 실루엣
    if (endDark || dyingDark || state.mode === 'over' || blackout > 0) return false;
    if (zoneOff[z] && state.t < zoneOff[z]) return false;
    if (dying()) return true;
    if (titleView && state.mode === 'title') return !titleDark.has(z);
    return R.zoneOn(z);
  }
  function zoneLevel(z) {
    if (dying()) return 1;
    return R.zoneLevel(z);
  }
  const zoneEm = z => R.zoneEmergency(z) && !dying();
  function applyLights(force) {
    const zs = world.zones;
    for (const z in zs) {
      const zz = zs[z];
      const lv = zoneLevel(z); if (force || lastLevel[z] !== lv) { lastLevel[z] = lv; zz.setLevel(lv); }
      const em = zoneEm(z); if (force || lastEm[z] !== em) { lastEm[z] = em; zz.setEmergency(em); }
      const want = zoneWanted(z);
      if (force || lastLight[z] !== want) { lastLight[z] = want; zz.setOn(want); }
    }
    const H = R.half;                                  // 장 규칙: 한 구역의 절반 소등 { zone, on() } — zone이 바뀌면(2장: 지금 칸) 앞 구역은 되돌림
    if (H && zs[H.zone]) {
      const half = H.on() && !dying();
      if (lastLight._halfZone && lastLight._halfZone !== H.zone) { if (zs[lastLight._halfZone]) zs[lastLight._halfZone].setHalf(false); force = true; }
      lastLight._halfZone = H.zone;
      if (force || lastLight._half !== half) { lastLight._half = half; zs[H.zone].setHalf(half); }
    }
  }
  function blink(zones, dur = 0.25, silent) { for (const z of zones) zoneOff[z] = state.t + dur; if (!silent) audio.play('flicker'); applyLights(); }
  // 구역 형광등이 잠깐 틱틱 (비트 전환 '절전' 등)
  function flickerZones(zones, sec = 0.8) { for (const z of zones) world.zones[z].flicker(sec); audio.play('flicker'); }
  function setOfficeLight(on) { state.officeLight = !!on; applyLights(); }

  // ── 위반 ──
  function violate(n) {
    if (state.mode !== 'play') return false;
    state.violations++;
    if (!state.struck.has(n)) state.struck.add(n);
    state.lastRule = n;
    if (clipOpen) refreshClip();
    ui.ruleBroken(n);                           // 어떤 수칙을 어겼는지: 수칙지 그 줄이 빨갛게 그어지는 '엿보기'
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
  // 그 자리에서 끝나는 위반: 남은 위반 수와 상관없이 게임오버. 이유 줄은 그 수칙.
  // how.door(02:40 문을 열어 줌): 위반 신호(삑·엿보기) 없이 곧바로 문간의 손님 → 카드에는 '본 수칙은 일곱 줄…'(info.seven)
  // how.at([x,y,z] — 2장 돌아봄): door와 같은 연출을 장이 정한 자리에서(손님 자세 how.pose, 앞 어둠 how.pre초). how.redpen = 카드의 빨간 밑줄 { line, text, mark }
  function fatal(n, how = {}) {
    if (state.mode !== 'play') return false;
    state.violations = Math.max(3, state.violations + 1);
    state.struck.add(n); state.lastRule = n;
    if (clipOpen) refreshClip();
    const scare = !!(how.door || how.at);
    if (!scare) {
      ui.ruleBroken(n);
      audio.play('beep'); audio.play('stinger');
      fx.red = 0.75; fx.shake = Math.max(fx.shake || 0, 0.5 * opt.shake);
    }
    log('violate', n, 'fatal', how.door ? 'door' : how.at ? 'at' : '');
    startGameOver(scare ? 'door' : 'behind', how);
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
    const vdo = { radio: src === 'radio', fake: !!o.fake };
    if (src === 'pa') vdo.pa = true;                             // 안내방송(2장): 작은 스피커·객실 울림
    const vd = audio.voiceDuration(line.s, text, vdo);
    const dur0 = isFinite(vd) ? Math.max(1.0, vd + 0.35) : Math.max(1.3, text.length * 0.07 + 0.8);
    const ty = typeSec(line.s, src, text);
    const dur = Math.max(dur0, ty + 0.3);                       // 다 찍히기 전에 다음 줄로 넘어가지 않게
    const ms = Math.round(Math.max(dur0 * 1000 + 500, (ty + 1.6) * 1000));
    const where = o.where != null ? o.where : line.where;
    ui.subtitle(text, where ? { speaker: line.s, src, ms, where } : { speaker: line.s, src, ms });
    if (src === 'radio' || src === 'phone' || src === 'pa') subHiUntil = Math.max(subHiUntil, state.t + ms / 1000 * Math.max(1, g.timeScale));
    const pos = o.pos ? vec(o.pos) : undefined;
    const vo = { pos, radio: src === 'radio', phone: src === 'phone' };
    if (o.fake) vo.fake = true;              // 가짜 무전: 닫히는 '칙'이 없고 쉬익만 남음(소리 모듈)
    if (src === 'pa') vo.pa = true;
    if (o.volume != null) vo.volume = o.volume;
    audio.voice(line.s, text, vo).catch(() => {});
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
  // 인물이 경로대로 걷는다. 플레이어를 뚫고 지나가지 않게: 앞 WALK_LOOK 안 경로에 플레이어가 BODY_GAP보다 가까이 있으면
  // 그 자리에 서서 기다리고(비켜 주면 다시 걸음), WALK_WAIT초가 지나도 그대로면 플레이어 둘레로 살짝 비켜 간다.
  const setWalk = (s, ph) => { if (typeof s.obj.userData.setWalk === 'function') s.obj.userData.setWalk(ph); };  // 대체 상자 모델엔 없음
  function inPath(o, ux, uz, len) {   // 플레이어가 o에서 (ux,uz) 방향 len 안의 길에 BODY_GAP보다 가까이 있나(앞쪽만)
    const px = player.pos.x - o.x, pz = player.pos.z - o.z, pr = px * ux + pz * uz;
    if (pr <= 0) return false;
    const k = Math.min(pr, len);
    return Math.hypot(px - ux * k, pz - uz * k) < BODY_GAP;
  }
  function* walk(name, pts, speed = 1.1) {
    let waited = 0;
    for (const raw of pts) {
      const P = vec(raw);
      for (;;) {
        const s = slots.get(name); if (!s) return;
        const o = s.obj.position;
        let dx = P.x - o.x, dz = P.z - o.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.04) break;
        const ppx = player.pos.x, ppz = player.pos.z, level = Math.abs(o.y - player.pos.y) < 1.5;
        if (level && d < 1.0 && Math.hypot(P.x - ppx, P.z - ppz) < BODY_GAP + 0.15) break; // 경유점이 플레이어 바로 옆이면 지난 것으로
        dx /= d; dz /= d;
        const st = Math.min(d, speed * STEP);
        let nx = o.x + dx * st, nz = o.z + dz * st;
        if (level && inPath(o, dx, dz, Math.min(d, WALK_LOOK))) {
          if (waited < WALK_WAIT) {   // 멈춰 서서 기다림
            if (waited === 0) { setWalk(s, null); log('walk wait', name); }
            waited += STEP; yield; continue;
          }
          // 오래 기다렸다: 플레이어 둘레 접선 쪽으로 살짝 비켜 감(가는 방향에 가까운 쪽, 막혔으면 반대쪽)
          const pd0 = Math.hypot(o.x - ppx, o.z - ppz);
          let tx = ppz - o.z, tz = o.x - ppx; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
          if (tx * dx + tz * dz < 0) { tx = -tx; tz = -tz; }
          const free = (x, z) => world.isFree(x, z, 0.2);
          if (!free(o.x + tx * st, o.z + tz * st)) { tx = -tx; tz = -tz; }
          // 바깥으로 조금 벌리며(플레이어에게 더 다가가지 않게) 접선을 따라감
          const ax = (o.x - ppx) / (pd0 || 1), az = (o.z - ppz) / (pd0 || 1), out = pd0 < BODY_GAP + 0.25 ? 0.5 : 0;
          const bx = tx + ax * out, bz = tz + az * out, bl = Math.hypot(bx, bz) || 1;
          nx = o.x + bx / bl * st; nz = o.z + bz / bl * st;
          if (Math.hypot(nx - ppx, nz - ppz) < Math.min(pd0, BODY_GAP) - 1e-4) { yield; continue; }
          dx = bx / bl; dz = bz / bl;
          if (waited < WALK_WAIT + STEP) log('walk sidestep', name);
          waited = WALK_WAIT + STEP;
        } else if (waited > 0 && waited < WALK_WAIT) waited = 0;   // 비켜 줬으면 처음부터 다시 기다릴 수 있게
        else if (waited >= WALK_WAIT && Math.hypot(o.x - ppx, o.z - ppz) > 2) waited = 0;
        o.x = nx; o.z = nz;
        const fy = floorAt(o.x, o.z); o.y = fy != null ? fy : P.y;
        s.obj.rotation.y += wrapAng(yawTo(dx, dz) - s.obj.rotation.y) * Math.min(1, STEP * 8);
        s.stride = (s.stride || 0) + st;
        if (s.stride > 0.72) { s.stride = 0; audio.play('stepOther', { pos: o.clone() }); }
        s.walkPhase = (s.walkPhase || 0) + st / 1.44; // 한 걸음 주기 ≈ 1.44m (발소리 0.72m마다)
        setWalk(s, s.walkPhase % 1);
        yield;
      }
    }
    const s = slots.get(name);
    if (s) setWalk(s, null); // 다 걸으면 원래 자세
  }

  // ── 수칙지·일지 ──
  function clipState() {
    const RB = D.RULEBOOK || { lines: [] };
    const st = {
      title: RB.title, preface: RB.preface, stamp: RB.stamp, redNote: RB.redNote,
      lines: RB.lines.map(l => ({ n: l.n, text: l.text, font: l.font, struck: state.struck.has(l.n) })),
    };
    const ex = R.clipExtra(flags);   // 장이 더하는 줄(1장: 02:40 여덟째 줄)
    if (ex) st.extra = ex;
    const rp = R.clipReplace ? R.clipReplace(flags) : null;   // 장이 갈아 끼우는 줄(2장: 03:36 가짜 5번) — { n, text, font } 또는 그 배열
    if (rp) for (const r of [].concat(rp)) st.lines = st.lines.map(l => l.n === r.n ? { ...l, text: r.text, font: r.font || l.font, replaced: true } : l);
    return R.clipState ? R.clipState(st) || st : st;           // 장이 보여 줄 종이를 통째로 바꿀 수 있음(2장: 새 수칙지를 줍기 전엔 1장 수칙지)
  }
  // 열린 수칙지 갱신 (새로 그어진 줄만 애니메이션)
  function refreshClip() { if (clipOpen) ui.clipboard.update(clipState()); }
  function openClip() { if (clipOpen) return; if (journalOpen) closeJournal(); clipOpen = true; ev.clipOpen++; ui.clipboard.open(clipState()); audio.play('paper'); }
  function closeClip() { if (!clipOpen) return; clipOpen = false; ev.clipClose++; ui.clipboard.close(); audio.play('paper', { volume: 0.6 }); }
  function toggleClip() { clipOpen ? closeClip() : openClip(); }
  function openJournal() { if (clipOpen) closeClip(); journalOpen = true; ui.journal.show(B.JOURNAL_VIEW); audio.play('paper'); }
  function closeJournal() { if (!journalOpen) return; journalOpen = false; ui.journal.hide(); audio.play('paper', { volume: 0.6 }); }

  // ── CCTV ──
  const clockText = () => { const c = CLOCK[state.beat] || '00:00', s = Math.floor(beatT) % 60; return `${c}:${String(s).padStart(2, '0')}`; };
  const cctvInfo = ch => { const c = CCTV.find(c => c.ch === ch); return { ch, label: c ? c.label : '', time: clockText() }; };
  function enterCctv(ch) {
    if (state.cctv != null) return;
    if (clipOpen) closeClip(); if (journalOpen) closeJournal();
    ch = ch || lastCh;
    // 장이 정한 순간 처음 켤 때(1장: 00:40): 잡음과 함께 다른 채널(CH3 승강장 끝, 등 돌린 손님)이 0.2초 먼저 스침 — 위반 0이어도 손님을 한 번은 봄
    const pk = R.cctvPeek(ch);
    const peekNow = pk != null && !once.has('peek' + pk) && CCTV.find(c => c.ch === pk);
    const first = peekNow ? pk : ch;
    if (renderer.cctvMode(first) === false) return;
    state.cctv = first;
    ui.cctv(cctvInfo(first)); ui.prompt(null);
    audio.play('static', { volume: peekNow ? 0.6 : 0.35 });
    if (peekNow) {
      once.add('peek' + pk); peek = { want: ch };
      log('peek', pk);
      run(function* () {
        yield 0.2;
        if (!peek || state.cctv !== pk) return;
        const want = peek.want; peek = null;
        setCh(want);
      }, 'persist');
    }
  }
  function setCh(ch) {
    if (state.cctv == null || !CCTV.find(c => c.ch === ch) || state.cctv === ch) return;
    if (renderer.cctvMode(ch) === false) return;
    peek = null;
    state.cctv = lastCh = ch; ui.cctv(cctvInfo(ch)); audio.play('static', { volume: 0.3 });
  }
  function exitCctv() {
    if (state.cctv == null) return;
    lastCh = peek ? peek.want : state.cctv; peek = null;
    state.cctv = null; lastCctvExit = frameT; renderer.cctvMode(null); ui.cctv(null);
  }
  // 저절로 바뀌는 화면(1장 02:40): 조작을 잠깐 막고 ch를 sec초 보여 줌. 손님이 그 카메라를 보고 서 있다(바뀌는 순간은 화면 전환에 가려짐)
  function* monitorCut(ch, sec = 1.5) {
    const ctl = state.control;
    state.control = false; ui.prompt(null);
    if (clipOpen) closeClip(); if (journalOpen) closeJournal();
    if (state.cctv != null) exitCctv();
    if (renderer.cctvMode(ch) === false) { state.control = ctl; return; }
    const cut = R.cutGuest(guest.stage, ch);   // 장이 정한 자리(1장: 승강장 끝(16m)이면 앞뒤가 안 보임 → 카메라 앞 9.5m에 정면으로). 바뀌는 순간은 화면 전환에 가려짐
    if (cut) {
      const p = vec(cut);
      guest.obj.position.copy(p); guest.hidden = false; guest.obj.visible = true;
      guestFace(camPos(ch));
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

  // 짧게 당겨 보기: 화면 fov를 sec초 동안 좁혔다가 되돌림 (수칙 3 얼굴 확인 — 답을 글로 알려 주지 않고 눈으로 보게).
  // focus(얼굴 위치)가 있으면 당기는 동안 시선을 그쪽으로 ZOOM_ASSIST만큼 보정(마우스는 그대로 같이 먹음)
  const setFov = f => { cam.fov = f; cam.updateProjectionMatrix(); };
  const ease = x => x * x * (3 - 2 * x);
  function zoom(toFov = BASE_FOV * ZOOM_FOV, sec = 1.2, focus = null) {
    if (zoomTask) zoomTask.dead = true;
    const from = cam.fov, F = vec(focus);
    let dYaw = 0, dPitch = 0;
    if (F) {
      const dx = F.x - player.pos.x, dz = F.z - player.pos.z, ey = player.pos.y + player.eye;
      dYaw = wrapAng(yawTo(dx, dz) - player.yaw) * ZOOM_ASSIST;
      dPitch = (Math.atan2(F.y - ey, Math.hypot(dx, dz)) - player.pitch) * ZOOM_ASSIST;
    }
    zoomTask = run(function* () {
      const tin = Math.min(0.28, sec * 0.25), tout = Math.min(0.4, sec * 0.35), hold = Math.max(0, sec - tin - tout);
      let k0 = 0;
      for (let t = 0; t < tin; t += STEP) {
        const k = ease(t / tin);
        setFov(from + (toFov - from) * k);
        player.yaw += dYaw * (k - k0); player.pitch = clamp(player.pitch + dPitch * (k - k0), -1.35, 1.35); k0 = k;
        yield;
      }
      player.yaw += dYaw * (1 - k0); player.pitch = clamp(player.pitch + dPitch * (1 - k0), -1.35, 1.35);
      setFov(toFov); yield hold;
      for (let t = 0; t < tout; t += STEP) { setFov(toFov + (BASE_FOV - toFov) * ease(t / tout)); yield; }
      setFov(BASE_FOV); zoomTask = null;
    }, 'persist');
    log('zoom', +toFov.toFixed(1), sec, F ? +(dYaw / ZOOM_ASSIST).toFixed(3) : null);
  }
  function resetZoom() {
    if (zoomTask) { zoomTask.dead = true; zoomTask = null; }
    lean.want = 0; lean.v = 0; renderer.flashlight.radius = 1;
    if (cam.fov !== BASE_FOV) setFov(BASE_FOV);
  }
  // '비추는 중' 진행이 느껴지게(UI 막대 없이): 요청된 p만큼 화면이 조금씩 당겨지고 손전등 원이 모임. 요청이 끊기면 서서히 원래대로
  function updateLean(dt) {
    const want = state.t - lean.t <= STEP * 1.5 ? lean.want : 0;
    if (!want && !lean.v) return;
    lean.v += (want - lean.v) * Math.min(1, dt * 10);
    if (Math.abs(lean.v) < 1e-3 && !want) lean.v = 0;
    renderer.flashlight.radius = 1 - LEAN_RADIUS * lean.v;
    if (!zoomTask) setFov(BASE_FOV * (1 - LEAN_FOV * lean.v));
  }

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
    radio.held = true;
    ui.radio('tx'); audio.play('static', { volume: 0.25 });
    if (radio.rx) { violateOnce('answer:' + state.beat, 4); log('radio: 수신 중 대답'); return; }
    if (radio.busy) return;
    if (b.onRadio && b.onRadio(g)) return;
    const idleLine = D.SCRIPT && D.SCRIPT.controlIdle;   // 아무 때나 부르면 오는 관제 정시 응답(장 대사)
    if (!idleLine) return;
    if (state.t - radio.lastIdle < 10) return;
    radio.lastIdle = state.t;
    run(function* () {
      radio.busy = true;
      yield until(() => !radio.held, 4);
      yield 0.8;
      yield* radioLine(idleLine, 'rx');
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
  const tmpV = new THREE.Vector3(), tmpD = new THREE.Vector3(), tmpC = new THREE.Vector3(); // 매 프레임 재사용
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
  // 이름(prompt)과 E는 장이 정함(R.label·R.interact — 1장: 문·비상게이트·스위치·의자·수칙지…). 장이 모르는 id는 물건에 붙은 label
  function labelFor(t) {
    const l = R.label(t.id);
    return l != null ? l : t.label || t.id;
  }
  function interact() {
    const t = target; if (!t) return;
    const b = BEAT_DEFS[state.beat];
    if (b && b.onInteract && b.onInteract(g, t.id)) return;
    R.interact(t.id);
  }

  // ── 플레이어 ──
  function setPlayer(x, z, yaw, pitch) {
    player.pos.x = x; player.pos.z = z;
    const y = floorAt(x, z); player.pos.y = y != null ? y : 0;
    if (yaw != null) player.yaw = yaw;
    if (pitch != null) player.pitch = pitch;
    updateCamera(0);
    renderer.snap();
  }
  function lookAt(x, y, z) {
    if (x && typeof x === 'object') { const v = vec(x); x = v.x; y = v.y; z = v.z; }
    const ey = player.pos.y + player.eye, dx = x - player.pos.x, dz = z - player.pos.z;
    player.yaw = yawTo(dx, dz); player.pitch = Math.atan2(y - ey, Math.hypot(dx, dz));
    updateCamera(0);
    renderer.snap();
  }
  function movePlayer(dt) {
    const kl = input.keyLook();
    player.yaw += kl.yaw * dt; player.pitch = clamp(player.pitch + kl.pitch * dt, -1.35, 1.35);
    const fw = (input.down('forward') ? 1 : 0) - (input.down('back') ? 1 : 0);
    const st = (input.down('right') ? 1 : 0) - (input.down('left') ? 1 : 0);
    if (R.canMove && !R.canMove()) { player.moving = false; return; }   // 장 훅: 숨어 있는 동안 못 움직임(hunt)
    const brisk = input.down('brisk') && !player.crouch;
    const mode = player.crouch ? 'crouch' : brisk ? 'brisk' : 'walk';
    const sp0 = player.crouch ? PLAYER.crouch : brisk ? PLAYER.brisk : PLAYER.walk;
    const sp1 = R.moveSpeed ? R.moveSpeed(mode, sp0, !!(fw || st)) : null;   // 장 훅: 걸음 빠르기를 장이 정함(hunt: 뛰기 3.4·기운)
    const speed = sp1 != null && isFinite(sp1) ? sp1 : sp0;
    const fx_ = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
    const len = Math.hypot(fw, st) || 1;
    const vx = (fx_ * fw + rx * st) / len * speed, vz = (fz * fw + rz * st) / len * speed;
    const ox = player.pos.x, oz = player.pos.z;
    if (fw || st) { world.moveCircle(player.pos, vx * dt, vz * dt, PLAYER.radius); bodyBlock(ox, oz); }
    const moved = Math.hypot(player.pos.x - ox, player.pos.z - oz);
    player.moving = moved > 1e-4;
    player.stride += moved; player.bob += moved * (brisk ? 7.5 : 6.5);
    const strideLen = player.crouch ? 0.6 : brisk ? 0.95 : 0.75;
    if (player.stride > strideLen) { player.stride = 0; audio.play('footstep', { mode }); if (R.onStep) R.onStep(mode); }   // 장 훅: 한 걸음(hunt: 발소리 = 소리 사건)
  }
  // 사람 형체(선임·취객·달걀귀신·손님 1~2단계)를 플레이어가 뚫고 지나가지 않게: 더 가까워지는 걸음만 막음(겹쳐 있어도 빠져나갈 수 있음)
  function bodyBlock(ox, oz) {
    const p = player.pos, bodies = [];
    if (guest.obj.visible && guest.stage >= 1 && guest.stage <= 2 && !(R.guestSolid && !R.guestSolid(guest.stage))) bodies.push(guest.obj.position);   // 장 훅: 반사에만 있는 손님은 몸이 없음(2장)
    for (const s of slots.values()) if (s.obj.visible && BODY_KINDS.has(s.kind)) bodies.push(s.obj.position);
    if (!bodies.length) return;
    const hit = (x, z) => bodies.some(b => Math.abs(b.y - p.y) < 1.5 && Math.hypot(x - b.x, z - b.z) < BODY_GAP && Math.hypot(x - b.x, z - b.z) < Math.hypot(ox - b.x, oz - b.z));
    if (!hit(p.x, p.z)) return;
    const ok = (x, z) => !hit(x, z) && world.isFree(x, z, PLAYER.radius);
    if (ok(p.x, oz)) p.z = oz; else if (ok(ox, p.z)) p.x = ox; else { p.x = ox; p.z = oz; }
    const y = floorAt(p.x, p.z); if (y != null) p.y = y;
  }
  function updateCamera(dt) {
    const eyeH = R.eyeHeight ? R.eyeHeight() : null;   // 장 훅: 눈높이를 장이 정함(hunt: 숨은 자리)
    const wantEye = eyeH != null ? eyeH : player.crouch ? EYE.crouch : EYE.stand;
    player.eye = dt ? player.eye + (wantEye - player.eye) * Math.min(1, dt * 10) : player.eye;
    const bob = player.moving ? Math.sin(player.bob) * 0.025 * opt.shake : 0;   // 설정 '화면 흔들림'이 걸음 흔들림에도
    cam.position.set(player.pos.x, player.pos.y + player.eye + bob, player.pos.z);
    cam.rotation.set(player.pitch, player.yaw, player.roll || 0);   // roll: 장이 정함(2장: 열차 흔들림)
    cam.updateMatrixWorld(true);
  }

  // ── 목표·힌트 ──
  function objective(text, hintPos) {
    state.objective = text || null; objHint = hintPos ? vec(hintPos) : null; objT = 0;
    ui.objective(state.objective);
    log('objective', state.objective);
  }
  // 할 일이 HINT_AFTER초 진행 없으면: 메모가 한 번 깜빡이고(종이 소리), 목표 쪽에서 작은 발소리가 이끈다(최대 4m 앞, 소리 자막도)
  function hintCheck() {
    if (!state.objective || state.cctv != null || clipOpen) return;
    if (objT < HINT_AFTER) return;
    objT = 0;
    const text = state.objective;
    ui.objective(null);
    run(function* () { yield 0.35; if (state.objective === text) ui.objective(text); });
    audio.play('paper', { volume: 0.7 });
    let step = null;
    if (objHint) {
      const dx = objHint.x - player.pos.x, dz = objHint.z - player.pos.z, d = Math.hypot(dx, dz);
      if (d > HINT_STEP_MIN) {
        const k = Math.min(1, HINT_STEP_MAX / d);
        step = new THREE.Vector3(player.pos.x + dx * k, player.pos.y, player.pos.z + dz * k);
        audio.play('stepOther', { pos: step, volume: 0.55 });
        captionAt('발소리', step, 1300);
      }
    }
    log('hint', text, step ? [+step.x.toFixed(2), +step.z.toFixed(2)] : null);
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
    if (CLOCK[id] && world.setClock) world.setClock(CLOCK[id]);   // 장 world의 벽시계(1장: 역무실)
    if (def.chime) {
      audio.play('chime');
      if (state.violations >= 1) caption('차임이 어긋나게 울린다', 2200);   // 위반 1·2: 한 음이 반음 틀어진 차임 — 소리로만 오던 신호를 자막으로도
    }
    objective(def.objective || null);
    try { B.beforeEnter && B.beforeEnter(g, id); def.enter && def.enter(g); } catch (e) { console.error('[game] enter ' + id, e); }
    if (!restoring) state.checkpoint = snapshot();
    if (def.script) run(def.script);
    log('beat', id);
  }
  function next() { const i = ORDER.indexOf(state.beat); if (i >= 0 && i < ORDER.length - 1) enterBeat(ORDER[i + 1]); }

  function snapshot() {
    const ps = [];
    for (const [, s] of slots) if (s.persist) ps.push({ name: s.name, kind: s.kind, figOpts: s.figOpts, pos: s.obj.position.toArray(), yaw: s.obj.rotation.y, pose: s.pose, decide: s.decide, decideMax: s.decideMax || 0, decideHold: s.decideHold || 0, decided: !!s.decided });
    return {
      beat: state.beat, violations: state.violations, struck: [...state.struck],
      player: { x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: player.yaw, pitch: player.pitch, crouch: player.crouch },
      officeLight: state.officeLight, flashlight: state.flashlight, ...R.snapshot(),   // 장 장치 상태(1장: door·gate)
      slots: ps, once: [...once], flags: { ...flags },
    };
  }
  function clearWorldState() {
    kill(() => true); watchers.clear(); dyingTask = null;
    for (const [name] of [...slots]) remove(name);
    exitCctv(); if (clipOpen) closeClip(); if (journalOpen) closeJournal();
    blackout = 0; for (const k in zoneOff) delete zoneOff[k]; endDark = false; dyingDark = false; stareCool = 0; overFlash = 0; subHiUntil = 0; peek = null;
    resetZoom();
    if (flashKill > 0) { flashKill = 0; renderer.flashlight.on = state.flashlight; }
    radio.rx = radio.busy = false; radio.held = false; state.control = true;
    fx.collapse = 0; fx.fade = 1; fx.red = 0; fx.flash = 0; fx.shake = 0;
    ui.prompt(null);
  }
  // 다시 하기를 무전 키로 눌렀으면(그 키가 아직 눌려 있으면) 뗄 때까지 무전 입력을 받지 않음
  const radioKeyHeld = () => KEYMAP.radio.some(c => rawHeld.has(c));
  window.addEventListener('keyup', e => { if (radioGate && KEYMAP.radio.includes(e.code)) { radioGate = false; log('radio gate off'); } }, true);
  window.addEventListener('blur', () => { radioGate = false; });
  function restore(snap) {
    snap = snap || state.checkpoint; if (!snap) return;
    const cur = BEAT_DEFS[state.beat];
    if (cur && cur.exit) { try { cur.exit(g); } catch (e) { console.error(e); } }
    clearWorldState();
    uiReset();
    audio.stopAll(); audio.hush(false);
    if (snap.beat !== INTRO) audio.ambience(true); // gameover가 환경음을 끔
    state.violations = snap.violations; state.struck = new Set(snap.struck);
    once = new Set(snap.once); flags = { ...snap.flags }; g.flags = flags;
    for (const s of snap.slots) {
      const ns = place(s.name, s.kind, s.pos, { yaw: s.yaw, pose: s.pose, persist: true, decide: s.decide, decideMax: s.decideMax || 0, decideHold: s.decideHold || 0, figOpts: s.figOpts });
      ns.decided = s.decided;
    }
    player.crouch = snap.player.crouch; player.eye = player.crouch ? EYE.crouch : EYE.stand;
    setPlayer(snap.player.x, snap.player.z, snap.player.yaw, snap.player.pitch);
    state.officeLight = true;                      // 역무실 조명은 늘 켜진 채로 다시(꺼 둔 채 저장됐어도 — 위반 수는 그대로)
    setFlashlight(snap.flashlight, true);
    R.restore(snap);                               // 장 장치(1장: 문 잠금 풀고 문·게이트를 저장된 대로)
    audio.setViolation(clamp(state.violations, 0, 2));
    state.mode = 'play'; state.paused = false; state.pauseWait = false; ui.pause(false);
    guestPlace(clamp(state.violations, 0, 2));
    applyLights(true);
    fadeBlack(false, 400);
    enterBeat(snap.beat, true);
    state.checkpoint = snap;
    renderer.snap();
    radioGate = radioKeyHeld();
    input.lock();
    log('restore', snap.beat, 'violations', state.violations, radioGate ? 'radio gate' : '');
  }
  function resetRun() {
    titleView = false;
    renderer.flashlight.aim = null;
    clearWorldState();
    audio.stopAll(); audio.hush(false);   // 앞 판의 소리(무전·전화벨·긴 효과음)가 새 판에 남지 않게
    for (const k in memo) delete memo[k];
    const v0 = clamp(Math.floor(+R.startViolations() || 0), 0, 2);   // 장이 정하는 시작 위반(2장: 1장 끝 위반 − 1)
    state.violations = v0; state.struck = new Set(); once = new Set(); flags = R.flags(); g.flags = flags;
    state.officeLight = true; setFlashlight(true, true); state.playT = 0; lastCh = R.cctvFirst; // 처음부터면 CCTV도 처음 채널부터
    R.reset();                                     // 장 장치(1장: 문 열림·잠금 풀고 닫기, 비상게이트 닫기)
    audio.setViolation(v0);
    state.beat = null;
    guestPlace(v0);
    applyLights(true);
  }

  // ── 게임오버 ──
  // 'behind'(위반 3번): 조명이 '확' 다 켜진 채(형광등 전부, 손전등도 그대로) 화면이 160→80→40으로 뭉개지고 0.7쯤에서 전부 꺼짐
  //   → 정적 3초 → 뒤에서 beep → 돌아보면 손님 → 근무일지
  // 'door'(02:40 문을 열어 줌): 열린 문틈은 어둠 → 0.6초 무음 → 문간 정면에 손님(형광등이 확 켜짐, 손전등도), DOOR_STAND초 서 있음
  //   → 같은 뭉개짐·소등 → 근무일지('본 수칙은 일곱 줄로…' — info.seven)
  // 점프스케어는 이 둘뿐(한 판에 하나). 두 번째 죽음부터는 정적을 줄이고(info.quick), 키·클릭으로 바로 근무일지로 넘길 수 있음.
  function startGameOver(kind = 'behind', how = {}) {
    state.mode = 'dying'; dyingDark = false; overFlash = 0;
    endDark = kind === 'door'; resetZoom();
    state.deaths++;
    const quick = state.deaths >= 2;
    exitCctv(); if (clipOpen) closeClip(); if (journalOpen) closeJournal();
    ui.objective(null); ui.prompt(null); ui.hud(false); ui.subtitle(null, {});
    kill(() => true); watchers.clear(); // 걷던 인물들도 멈춤
    radio.rx = radio.busy = false;
    if (flashKill > 0) { flashKill = 0; renderer.flashlight.on = state.flashlight; }
    const info = B.overInfo ? B.overInfo() : { names: [] };
    if (state.lastRule != null) info.rule = state.lastRule;   // 마지막으로 어긴 수칙 → "수칙 n — …"
    if (kind === 'door' && !how.at) info.seven = true;         // 이유 줄 대신 수칙지 머리말 '일곱 줄'(UI)
    if (how.redpen) info.redpen = how.redpen;                  // 이유 줄 대신 그 줄과 빨간 펜 밑줄(2장: 가짜 5번을 따라 돌아봄)
    if (quick) info.quick = true;
    dyingDone = () => {
      dyingTask = null; dyingDone = null;
      state.mode = 'over';
      input.unlock();
      ui.gameOver(info, () => retry());
    };
    applyLights(true);
    if (kind === 'behind') flickerZones(Object.keys(world.zones), 0.3);   // 틱틱 하더니 전부 환하게
    log('gameover', kind);
    dyingTask = run(kind === 'door' ? doorScare : behindScare, 'persist', quick, how);
  }
  // 뭉개짐(collapse 0→1): COLLAPSE_DARK에서 전부 소등 + 손전등 꺼짐
  function* collapseOut(sec) {
    audio.play('gameover', { dur: sec }); // 모든 소리가 빨려 들어감 — 화면이 뭉개지는 것과 같이
    for (let t = 0; t < sec; t += STEP) {
      fx.collapse = Math.max(fx.collapse, t / sec);
      if (!dyingDark && fx.collapse >= COLLAPSE_DARK) {
        dyingDark = true; applyLights(); setFlashlight(false, true); audio.play('flicker', { volume: 0.6 });
        log('gameover dark');
      }
      yield;
    }
    fx.collapse = 1;
  }
  // 손님을 보는 순간: 형광등이 확 + 손전등 + 번쩍·흔들림·충격음 (돌아보기는 흔들림 설정이 낮으면 강제로 돌리지 않고 컷)
  function scareHit(hold) {
    overFlash = state.t + hold; applyLights();
    setFlashlight(true, true); renderer.snap(); fx.collapse = 0.2; fx.shake = 1 * opt.shake; fx.flash = 0.8; // 0.35 넘으면 손전등 원이 사라짐(Render)
    audio.play('stinger');
    log('gameover scare');
  }
  function* turnTo(yaw, pitch, sec) {
    const y0 = player.yaw, p0 = player.pitch, dy = wrapAng(yaw - y0);
    if (opt.shake >= 0.3) {
      for (let t = 0; t < sec; t += STEP) { const k = t / sec; player.yaw = y0 + dy * k; player.pitch = p0 + (pitch - p0) * k; updateCamera(0); yield; }
    } else { fx.fade = 0; yield 0.1; fx.fade = 1; }   // 흔들림을 줄인 설정: 강제로 돌리지 않고 화면 컷
    player.yaw = y0 + dy; player.pitch = pitch; updateCamera(0);
  }
  function* behindScare(_, quick) {
    yield 0.35;
    yield* collapseOut(1.5);
    const hush = quick ? 1.5 : 3;
    audio.silence(hush);
    yield hush;
    guestPlace(3, true); // 뒤에 와 있다
    const f = fwd();
    audio.play('beep', { pos: new THREE.Vector3(player.pos.x - f.x * 0.8, player.pos.y + 1.3, player.pos.z - f.z * 0.8) });
    yield 0.9;
    // 돌아보면 거기 있다
    yield* turnTo(player.yaw + Math.PI, 0.06, 0.22);
    // 돌아보는 순간 형광등이 0.15초 켜짐 → 손님 실루엣. (깜빡임 줄이기면 한 번 켜졌다 꺼지는 간격을 넓게, flash는 Render가 제한)
    scareHit(opt.reduceFlicker ? 0.3 : 0.15);
    yield 0.45;
    setFlashlight(false, true); fx.fade = 0;
    yield 0.7;
    dyingDone();
  }
  function* doorScare(_, quick, how = {}) {
    // 문을 연 그 순간(문짝이 아직 문간을 가림) 손님이 문 바로 앞(장이 정한 문간 R.doorway)에 서 있다 — 움직이는 순간은 없음
    // how.at이면 그 자리(2장: 돌아본 쪽 0.5m 앞). 이때는 손전등도 끄고 어둠에서 시작(켜 둔 손전등에 미리 보이지 않게)
    const p = vec(how.at || R.doorway);
    if (how.at) setFlashlight(false, true);
    guest.obj.position.copy(p); guest.obj.rotation.y = yawTo(player.pos.x - p.x, player.pos.z - p.z);
    setPose(guest.obj, how.pose || 'facing'); guest.obj.visible = true; guest.hidden = false; guest.held = true; guest.obj.updateMatrixWorld(true);
    if (R.onGuest) R.onGuest(3, true);
    log('door guest', [+p.x.toFixed(2), +p.z.toFixed(2)]);
    yield how.pre != null ? how.pre : 0.35;      // 열린 문틈: 어둠뿐
    audio.silence(0.6); yield 0.6;               // 큰 사건 직전 무음
    const h = headOf(guest.obj), ey = player.pos.y + player.eye;
    yield* turnTo(yawTo(h.x - player.pos.x, h.z - player.pos.z), Math.atan2(h.y - ey, Math.hypot(h.x - player.pos.x, h.z - player.pos.z)), 0.12);
    endDark = false;                             // 형광등이 '확' 다 켜짐(dying = 전부) — 문간에 검은 구멍 같은 손님
    scareHit(0.15);
    fx.collapse = 0.1; fx.flash = 0.6;
    yield DOOR_STAND;                            // 문간에 서 있다
    yield* collapseOut(1.2);
    yield 0.4;
    fx.fade = 0;
    yield 0.6;
    dyingDone();
  }
  // 두 번째 죽음부터: 게임오버 연출 중 아무 키·클릭 → 바로 근무일지
  function skipDying() {
    if (state.mode !== 'dying' || state.deaths < 2 || !dyingTask || !dyingDone) return false;
    dyingTask.dead = true;
    overFlash = 0; endDark = false; dyingDark = true; applyLights(true); setFlashlight(false, true);
    fx.collapse = 1; fx.fade = 0; fx.flash = 0; fx.shake = 0;
    audio.stopAll();
    log('gameover skip');
    dyingDone();
    return true;
  }
  function retry() { if (state.mode !== 'over') return; audio.init(); audio.stopAll(); if (R.retry) { R.retry(); return; } restore(); }   // 장 훅: 다시 하기를 장이 정함(hunt: 처음부터 새 판)
  // 화면 위 것들을 전부 치움(검은 화면 포함)
  function uiReset() { black.on = false; ui.reset(); }

  // ── intro 건너뛰기: 장의 첫 비트(chapter.intro.beat, 1장 'intro')에서 E를 1초(실제 시간) 길게 누르면 다음 비트로 ──
  // 안내: 한 번 본 적이 있거나, intro 중에 키를 누르거나, 첫 판이라도 intro 3초가 지나면 보임
  function setSkipHint(v) {
    const k = v == null ? null : Math.round(v * 50) / 50;
    if (k === skip.shown) return;
    skip.shown = k; ui.skipHint(k);
  }
  // 누른 시간은 실제 시계로(프레임이 느려도 1초는 1초)
  function updateSkip(rdt) {
    const on = state.mode === 'play' && !state.paused && INTRO != null && state.beat === INTRO;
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
  function markIntroSeen() { introSeen = true; try { localStorage.setItem(INTRO_KEY, '1'); } catch (e) { /* */ } }
  // 건너뛰어도 intro가 끝까지 갔을 때와 같은 상태로: 전화·자막·시간 카드를 치우고, 검은 화면에서 다음 비트(1장 b0030)가 페이드인
  // (수칙지·일지·무전기·HUD·환경음·조작은 intro.exit이 평소처럼 맞춤)
  function skipIntro() {
    if (INTRO == null || state.beat !== INTRO || state.mode !== 'play') return;
    skip.p = 0; setSkipHint(null);
    kill(t => t.scope === 'beat');
    audio.stopAll();
    if (clipOpen) closeClip(); if (journalOpen) closeJournal();
    uiReset();
    ui.hud(false); fadeBlack(true, 0);
    markIntroSeen();
    log('skip intro');
    next();
  }

  // ── 끝 ──
  // o = { card(끝 카드 — 기본 D.ENDCARD), time(마지막 줄 시각 — 기본 CLOCK.end), onNext(다음 장 버튼) }
  // 장에 progress(g)가 있으면 끝 카드가 뜰 때 진행을 저장하고, 다음 장(chapter.next)으로 가는 버튼을 단다(bootGame의 goChapter)
  function finish(o = {}) {
    state.mode = 'end';
    exitCctv(); ui.objective(null); ui.prompt(null); ui.hud(false);
    input.unlock();
    const s = Math.floor(state.playT);
    let saved = null;
    if (typeof chapter.progress === 'function') { try { saved = saveProgress(chapter.progress(g)); log('progress', saved); } catch (e) { console.error('[game] progress', e); } }
    const onNext = o.onNext || (chapter.next && goChapter ? () => goChapter(chapter.next) : null);
    // time = 장 시계의 끝(CLOCK.end, 1장 02:40 — 여기까지). 실제로 걸린 시간은 playTime으로 따로. rows·hook = 근무일지 마지막 줄과 다음 장 훅(UI가 그림)
    const EC = o.card || D.ENDCARD;
    const info = { violations: state.violations, time: o.time != null ? o.time : CLOCK.end || '', playTime: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`,
      rows: EC ? EC.rows : undefined, hook: EC ? EC.hook : undefined };
    if (EC && EC.title) info.title = EC.title;
    if (onNext) ui.endCard(info, () => restartAll(), { onNext });
    else ui.endCard(info, () => restartAll());
    return saved;
  }
  function restartAll() { audio.init(); audio.stopAll(); resetRun(); uiReset(); state.mode = 'play'; state.paused = false; state.pauseWait = false; radioGate = radioKeyHeld(); input.lock(); enterBeat(ORDER[0]); }

  function setFlashlight(on, silent) {
    state.flashlight = !!on;
    renderer.flashlight.on = state.flashlight && !(flashKill > 0);
    if (has(ui, 'flashlight')) ui.flashlight(state.flashlight);   // HUD 손전등 표시
    if (!silent) audio.play('switch', { volume: 0.35 });
  }
  const pauseHandlers = {
    resume: () => { audio.init(); if (state.mode === 'play') { setPaused(false); input.lock(); } },   // 버튼 = 사용자 제스처 → 소리 다시 켜기
    restart: () => { audio.init(); setPaused(false); restartAll(); },
  };
  function setPaused(on) {
    if (state.paused === on) return;
    if (!on && state.pauseWait) setPauseWait(false);
    state.paused = on; state.pauseWait = false; ui.pause(on, pauseHandlers); input.clear();
    if (on) input.unlock(); // 멈춤 메뉴를 마우스로 누를 수 있게
    if (on && radio.held) radioUp();
    if (on) audio.suspend(); else audio.resume();
    log('pause', on);
  }
  // 멈춤 중 Esc: 메뉴만 닫고 '화면을 클릭하면 계속합니다' 대기(게임은 그대로 멈춤) ↔ 대기 중 Esc는 메뉴를 다시 엶.
  // 재개는 '계속하기'나 화면 클릭으로만 — 포인터 락은 클릭이 있어야 걸리므로 Esc로 재개하면 시점이 죽은 채 진행됨.
  // (UI가 pauseWait을 아직 모르면 예전처럼 멈춤 중 Esc는 무시)
  function setPauseWait(on) {
    if (!state.paused || !has(ui, 'pauseWait')) return;
    state.pauseWait = !!on; ui.pauseWait(state.pauseWait);
    log('pause wait', state.pauseWait);
  }

  // ── 사건 처리 (프레임마다) ──
  function processInput() {
    for (const e of input.drain()) {
      if (!e.down) { if (R.onActionUp && state.mode === 'play' && R.onActionUp(e.action, e)) continue; if (e.action === 'radio') radioUp(); continue; }
      if (e.repeat) continue;
      if (INTRO != null && state.beat === INTRO && state.mode === 'play') skip.wake = frameT;   // intro 중 아무 키 → 건너뛰기 안내
      if (state.mode === 'dying') { skipDying(); continue; }                  // 두 번째 죽음부터: 아무 키 → 바로 근무일지
      if (state.mode === 'over') { if (e.action === 'radio') retry(); continue; }
      if (state.mode !== 'play') continue;
      if (e.action === 'pause') {
        if (state.paused) { setPauseWait(!state.pauseWait); continue; }
        if (frameT - lastLockLoss < 0.35) continue;   // 같은 Esc로 포인터 락이 먼저 풀림(아래에서 처리됨)
        if (state.cctv != null) exitCctv();
        else if (journalOpen) closeJournal();
        else setPaused(true);
        continue;
      }
      if (state.paused || !state.control) continue;
      if (e.action === 'radio' && radioGate) { log('radio gated'); continue; }   // 다시 하기에 쓴 R을 아직 안 뗐음
      if (R.onAction && R.onAction(e.action, e)) continue;   // 장 훅: 장이 먼저 받는 행동(hunt: 던지기·무전기 켜고 끄기·숨기 중 E)
      switch (e.action) {
        case 'light': setFlashlight(!state.flashlight); break;
        case 'crouch': player.crouch = !player.crouch; break;
        case 'rules': toggleClip(); break;
        case 'use': if (R.onUse && R.onUse()) break; if (state.cctv != null) exitCctv(); else if (journalOpen) closeJournal(); else interact(); break;
        case 'radio': radioDown(); break;
        default: if (/^ch\d+$/.test(e.action)) setCh(+e.action.slice(2));   // CCTV 채널 키(ch1·ch2·ch3·ch5 …) — 장의 CCTV에 없는 채널은 setCh가 무시
      }
    }
  }
  // 실제 브라우저: 포인터 락 중 Esc는 브라우저가 먼저 먹고 락을 푼다.
  // CCTV 중이었거나(또는 같은 Esc로 방금 CCTV에서 나왔으면) CCTV 나가기만 — 멈춤 메뉴는 띄우지 않음. 화면을 클릭하면 다시 잡힘.
  input.onLockChange(on => {
    if (on) return;
    lastLockLoss = frameT;
    if (state.mode !== 'play') return;
    if (R.lockFree && R.lockFree()) return;   // 장 훅: 장이 일부러 포인터를 풀었음(escape: 숫자판을 마우스로 누르게) — 멈추지 않음
    if (state.cctv != null || frameT - lastCctvExit < 0.35) {
      exitCctv();
      if (!state.paused) ui.toast('화면을 클릭하면 다시 둘러봅니다', 2200);
      return;
    }
    setPaused(true);
  });
  // 화면 클릭: 진행 중인데 포인터 락이 풀려 있으면 다시 잡음. 멈춤(메뉴·대기) 중이면 이어 하기(멈춤 패널 안을 누른 건 빼고).
  // 게임오버 연출 중(두 번째 죽음부터)이면 바로 근무일지로
  input.onCanvasClick(e => {
    if (state.mode === 'dying') { skipDying(); return; }
    if (state.mode !== 'play') return;
    if (state.paused) {
      const t = e && e.target;
      if (t && t.closest && t.closest('.p-in, .u-set')) return;
      pauseHandlers.resume();
      return;
    }
    if (!input.isLocked()) input.lock();
  });
  input.onLockError(() => { if (state.mode === 'play' && !state.paused) ui.toast('화면을 클릭하면 계속합니다', 2600); });
  ui.onSettings(s => {
    if (!s) return;
    if (s.sens != null) input.sens = +s.sens;
    if (s.volume != null) audio.setVolume(+s.volume);
    if (s.lowres != null) fx.lowres = !!s.lowres;
    if (s.reduceFlicker != null) { opt.reduceFlicker = !!s.reduceFlicker; renderer.reduceFlicker = opt.reduceFlicker; world.reduceFlicker = opt.reduceFlicker; }
    if (s.boost != null) audio.setBoost(!!s.boost);
    if (s.invertY != null) input.invertY = !!s.invertY;
    if (s.shake != null && isFinite(+s.shake)) opt.shake = clamp(+s.shake, 0, 1);
  });
  // 탭을 숨기거나 창을 떠나면 멈춤(소리도 멈춤), 돌아오면 멈춤 메뉴에서 이어 하기
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (state.mode === 'play') setPaused(true); audio.suspend(); }
    else if (!(state.mode === 'play' && state.paused)) audio.resume();
  });
  window.addEventListener('blur', () => { if (state.mode === 'play' && !state.paused) setPaused(true); });
  canvas.addEventListener('webglcontextlost', () => {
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
    if (flashKill > 0) { flashKill = Math.max(0, flashKill - dt); if (!(flashKill > 0)) renderer.flashlight.on = state.flashlight; }
    applyLights();
    runTasks();
    if (state.mode === 'play') {
      if (state.cctv != null) cctvTime[state.cctv] = (cctvTime[state.cctv] || 0) + dt;
      updateWatchers(dt);
      updateDecide();
      updateGuest(dt);
      hintCheck();
      updateLean(dt);
      const def = BEAT_DEFS[state.beat];
      try { if (B.ruleStep) B.ruleStep(g, dt); if (def && def.update) def.update(g, dt); } catch (e) { console.error('[game] update', e); } // ruleStep = 비트와 무관한 수칙(1장 수칙 2: 역무실 조명)
    }
    if (R.step) { try { R.step(dt, state.mode); } catch (e) { console.error('[game] rig.step', e); } }   // 장 장치 매 스텝(진행·게임오버 연출 중) — 2장: 반사·열차·흔들림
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
      if (state.mode === 'play' && state.control && state.cctv == null) { player.yaw += look.yaw; player.pitch = clamp(player.pitch + look.pitch, -1.35, 1.35); if (R.clampLook) R.clampLook(player); }   // 장 훅: 시선 범위(hunt: 숨은 자리)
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
    const po = R.promptOverride ? R.promptOverride() : undefined;   // 장 훅: 겨누기 대신 장이 정한 안내(hunt: 숨어 있으면 'E 나오기'만)
    if (po !== undefined && state.mode === 'play' && !state.paused) {
      target = null;
      if (po !== (g._lastPrompt || null)) { g._lastPrompt = po; ui.prompt(po); }
    } else if (state.mode === 'play' && state.control && state.cctv == null && !state.paused) {
      const t = findTarget(); const lbl = t ? labelFor(t) : null;
      target = t;
      if (lbl !== (g._lastPrompt || null)) { g._lastPrompt = lbl; ui.prompt(lbl); }
    } else if (g._lastPrompt) { g._lastPrompt = null; target = null; ui.prompt(null); }
    if (state.cctv != null) { const s = Math.floor(beatT); if (s !== cctvTick) { cctvTick = s; ui.cctv(cctvInfo(state.cctv)); } }
    updateSkip(rdt);
    world.update(rdt, frameT);
    cam.getWorldPosition(listenerPos); cam.getWorldDirection(listenerFwd);
    audio.setListener(listenerPos, listenerFwd);
    // 멈춤 중이거나 검은 화면이 다 덮었으면 그리지 않음(마지막 프레임이 그대로 남음) — 멈춤 뒤에 매 프레임 수백 draw call을 버리지 않게
    const covered = state.paused || (black.on && frameT >= black.at);
    if (!covered) renderer.render(rdt, frameT);
    g.rendered = !covered;
  }

  // ── 디버그 ──
  const logs = [];
  function log(...a) { logs.push([+state.t.toFixed(2), ...a]); if (logs.length > 400) logs.shift(); if (g.verbose) console.log('[game]', ...a); }

  // 비트에 넘기는 객체
  const g = {
    THREE, scene, world, renderer, audio, ui, input, state, player, guest, ev, radio,
    flags, local, dt: STEP, timeScale: 1, verbose: false, logs,
    A, vec, yawTo, until, say, caption, captionAt, subQuiet, sfx, run, walk, next, objective, violate, violateOnce, fatal, place, remove, setLayer,
    warn: warnSignal, fadeBlack,
    // '비추는 중' 진행(0..1)을 매 스텝 알려 주면 화면이 조금씩 당겨지고 손전등 원이 모임(끊기면 원래대로)
    lean: p => { lean.want = clamp(+p || 0, 0, 1); lean.t = state.t; },
    // 환경음 바닥: hush(on, fade, floor) — 빠진 값은 소리 모듈 기본(fade 0.6, floor 0.12)
    hush: (on, fade, floor) => audio.hush(!!on, fade, floor),
    monitorCut, markIntroSeen, log, zoom,
    // 손님을 연출이 잡아 둠(on): 안 보이게 하고, 비트가 끝날 때까지 돌아오지 않음 (02:40 — 이제 문 앞에 있다)
    guestHold: on => { if (on) { guestHide(); guest.held = true; } else { guest.held = false; } },
    checkpoint: () => { state.checkpoint = snapshot(); log('checkpoint', state.beat); },
    slot: n => slots.get(n) || null, head: headOf, seen, lit, watchLit, unwatch: k => watchers.delete(k), watchOf: k => watchers.get(k) || null,
    isDecided: n => { const s = slots.get(n); return !!(s && s.decided); }, decideNow: decideSlot,
    distTo: dist2, inCctv: () => state.cctv != null, cctvTime: ch => cctvTime[ch] || 0, resetCctvTime: ch => { cctvTime[ch] = 0; },
    setOfficeLight, blink, flickerZones, setFlashlight, setPlayer, radioLine, titleScene,
    clipOpen: () => clipOpen, journalOpen: () => journalOpen, refreshClipboard: () => refreshClip(), closeClip,
    setControl: on => { state.control = !!on; if (!on) { exitCctv(); ui.prompt(null); } },
    setEndDark: on => { endDark = !!on; applyLights(); },
    finish, start,
    chapter, data: D,   // 지금 장(비트가 장 데이터를 직접 볼 때)
    memo,               // 한 판의 기억(체크포인트로 되돌려도 남음, 처음부터면 지움)
    carry,              // 앞 장에서 넘어온 것(main이 진행 저장에서 읽음): { v, flags } 또는 null
    goChapter,          // (n) → 다른 장으로(main이 줌. 테스트 페이지엔 없을 수 있음)
    go: id => enterBeat(id),   // 순서(BEATS) 밖의 비트로(2장: 조기 엔딩 leave)
    saveProgress, loadProgress,
  };

  // ── 장 장치 ── 장 전용 장치·규칙 훅(1장: js/ch1/rig.js). g를 받아 만들고, api는 g에 더함(비트가 g.openDoor 등으로 씀).
  // 장이 안 주는 훅은 아래 기본값(장치 없음·늘 켜짐). K = 비트에는 안 보이는 game 안쪽 도구
  const K = { frameT: () => frameT, enterCctv, exitCctv, toggleClip, openJournal, closeJournal,
    target: () => target, guestPlace, makeFigure: makeFig, dropFigure: dropFig, opt,
    restartAll, updateCamera, collapseOut, turnTo, scareHit, setDyingDark: on => { dyingDark = !!on; applyLights(); }, setOverFlash: sec => { overFlash = state.t + sec; applyLights(); } };
  R = Object.assign({
    api: {}, snapshot: () => ({}), restore() {}, reset() {}, jump() {}, flags: () => ({}),
    zoneOn: () => true, zoneLevel: z => (B.zoneLevels ? B.zoneLevels(state.beat, z) : 1), zoneEmergency: () => false, half: null,
    guestStages: null, stareZones: () => Object.keys(world.zones), doorway: null,
    cctvFirst: CCTV.length ? CCTV[0].ch : null, cctvPeek: () => null, cutGuest: () => null,
    clipExtra: () => null, label: () => undefined, interact() {}, startViolations: () => 0,
  }, typeof chapter.rig === 'function' ? chapter.rig(g, K) : {});
  if (!R.guestStages) throw new Error('[game] 장에 손님 단계 자리(rig().guestStages)가 없음');
  Object.assign(g, R.api);
  flags = R.flags(); g.flags = flags;
  lastCh = R.cctvFirst;

  function jump(id) {
    if (!BEAT_DEFS[id]) return false;
    const keep = { violations: state.violations, struck: [...state.struck] };
    clearWorldState();
    state.violations = keep.violations; state.struck = new Set(keep.struck);
    state.mode = 'play'; state.paused = false; ui.pause(false); state.control = true;
    uiReset();
    audio.hush(false);
    R.jump(id);                                    // 장 장치(1장: 문 잠금 풀기 / 2장: 그 비트에 맞는 열차 상태)
    if (id !== INTRO) audio.ambience(true);
    guestPlace(clamp(state.violations, 0, 2));
    applyLights(true);
    const jp = BEAT_DEFS[id].jumpPos;
    if (jp) { const p = A(jp[0]) || vec(jp[0]); setPlayer(p.x, p.z, jp[1] || 0, 0); }
    state.beat = null;
    enterBeat(id);
    return true;
  }
  // 시작 화면 뒤 배경: 장이 정함(chapter.titleScene — 1장: 불 꺼진 대합실, 손전등 원 안의 역명판, 원 가장자리의 덩어리 하나)
  // o = { pos:[x,z], yaw, pitch, aim:{x,y}, blob:[x,y,z]|없음, dark:[이 화면에서 꺼 둘 구역] }
  function titleScene(o = {}) {
    if (state.mode !== 'title') return false;
    titleView = true; titleDark = new Set(o.dark || []);
    const ps = A('playerStart'), p = o.pos || [ps.x, ps.z];
    setPlayer(p[0], p[1], o.yaw != null ? o.yaw : -0.3, o.pitch != null ? o.pitch : 0.06);
    setFlashlight(true, true);
    renderer.flashlight.aim = o.aim || null;   // 원을 글씨 옆으로(오버레이에 안 가리게)
    if (o.blob) place('titleBlob', 'blob', o.blob, { face: [p[0], 0, p[1]] });
    applyLights(true);
    renderer.snap();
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
    fresh() { resetRun(); uiReset(); state.mode = 'play'; state.paused = false; state.pauseWait = false; ui.pause(false); },
    get local() { return g.local; },
    get timeScale() { return g.timeScale; }, set timeScale(v) { g.timeScale = v; },
    get target() { return target; },
    get radioGate() { return radioGate; },
    get skipP() { return skip.p; },   // intro 건너뛰기 진행(0..1) — 테스트가 실제 시간 대신 게임 상태로 판정
    key(code, down = true) { input.inject(code, down); },
    press(code) { input.inject(code, true); input.inject(code, false); },
    slots: () => [...slots.values()].map(s => ({ name: s.name, kind: s.kind, pos: s.obj.position.toArray().map(v => +v.toFixed(2)), decided: !!s.decided })),
    guest: () => ({ stage: guest.stage, pos: guest.obj.position.toArray().map(v => +v.toFixed(2)), yaw: +guest.obj.rotation.y.toFixed(3), pose: guest.obj.userData.pose || null, visible: guest.obj.visible }),
    clip: () => clipOpen,
  };
  return g;
}
