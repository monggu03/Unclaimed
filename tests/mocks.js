// Game 담당 테스트용 가짜 모듈 — SPEC API(라운드 1~3 약속 포함) 모양을 전부 흉내 낸다.
// game.js는 이제 대체 분기 없이 약속된 함수를 바로 부르므로, 새 약속이 생기면 여기에도 채울 것.
import * as THREE from 'three';
import { IDS } from '../js/const.js';
import { AREAS, ANCHORS, OFFICE, GATES, CHAIN_Z } from '../js/ch1/data.js';   // 가짜 world = 1장 역을 상자로

const v3 = a => new THREE.Vector3(a[0], a[1], a[2]);
const phong = c => new THREE.MeshPhongMaterial({ color: c, shininess: 0 });

// ───────── world ─────────
export function buildWorld(scene) {
  const occluders = [];
  const walk = [AREAS.office, AREAS.concourse, AREAS.paid, AREAS.toilet, AREAS.stairs, { ...AREAS.landing, z1: CHAIN_Z - 0.1 }];
  const box = (x0, x1, y0, y1, z0, z1, color, occ = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(.02, x1 - x0), y1 - y0, Math.max(.02, z1 - z0)), phong(color));
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    scene.add(m); if (occ) occluders.push(m); return m;
  };
  // 바닥
  for (const a of [AREAS.office, AREAS.concourse, AREAS.paid, AREAS.toilet, AREAS.landing, AREAS.platform]) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(a.x1 - a.x0, a.z1 - a.z0), phong(0x55534f));
    f.rotation.x = -Math.PI / 2; f.position.set((a.x0 + a.x1) / 2, a.y || 0, (a.z0 + a.z1) / 2); scene.add(f);
  }
  const st = AREAS.stairs, stairGeo = new THREE.PlaneGeometry(st.x1 - st.x0, Math.hypot(5, 3));
  const stair = new THREE.Mesh(stairGeo, phong(0x5a5852));
  stair.rotation.x = -Math.atan2(5, 3); stair.position.set(16, -1.5, 18.5); scene.add(stair); // 법선이 위를 향하는 경사면
  // 벽 (가림 판정용)
  const H = 3, T = .1;
  box(0, 7, 0, H, -T, 0, 0x8a8c86); box(0, 7, 0, H, 6, 6 + T, 0x8a8c86); box(-T, 0, 0, H, 0, 6, 0x8a8c86);  // 역무실 남·북·서
  box(7 - T / 2, 7 + T / 2, 0, H, 0, OFFICE.window.z0, 0x8a8c86);                                          // 동쪽 벽 (창 앞)
  box(7 - T / 2, 7 + T / 2, 0, OFFICE.window.y0, OFFICE.window.z0, OFFICE.window.z1, 0x8a8c86);              // 창 아래
  box(7 - T / 2, 7 + T / 2, OFFICE.window.y1, H, OFFICE.window.z0, OFFICE.window.z1, 0x8a8c86);              // 창 위
  box(7 - T / 2, 7 + T / 2, 0, H, OFFICE.window.z1, OFFICE.door.z0, 0x8a8c86);
  box(7 - T / 2, 7 + T / 2, 2.1, H, OFFICE.door.z0, OFFICE.door.z1, 0x8a8c86);
  box(7 - T / 2, 7 + T / 2, 0, H, OFFICE.door.z1, 6, 0x8a8c86);
  box(7, 30, 0, H, -T, 0, 0x9a9c96); box(30, 30 + T, 0, H, 0, 8, 0x6a6c66);                                 // 대합실 남·동(셔터)
  box(7, 7 + T, 0, H, 6, 16, 0x9a9c96); box(24, 24 + T, 0, H, 8, 16, 0x9a9c96);                             // 유료 구역 서·동
  box(7, 14, 0, H, 16, 16 + T, 0x9a9c96); box(18, 24, 0, H, 16, 16 + T, 0x9a9c96);                          // 유료 구역 북
  box(24, 25, 0, H, 8, 8 + T, 0x9a9c96); box(29, 30, 0, H, 8, 8 + T, 0x9a9c96);
  box(25 - T, 25, 0, H, 8, 12, 0x9a9c96); box(29, 29 + T, 0, H, 8, 12, 0x9a9c96); box(25, 29, 0, H, 12, 12 + T, 0x9a9c96);
  box(14 - T, 14, -6, H, 16, 26, 0x777972); box(18, 18 + T, -6, H, 16, 26, 0x777972);                      // 계단 양옆
  // 개찰구(낮음, 가림 아님)
  for (const x of GATES.units) box(x - .25, x + .25, 0, 1.0, GATES.z - .3, GATES.z + .3, 0x6f7a80, false);
  box(7, 7.8, 0, 1.0, GATES.z - .05, GATES.z + .05, 0x6f7a80, false);
  // 책상·발권기·벤치
  box(OFFICE.desk.x0, OFFICE.desk.x1, 0, OFFICE.desk.h, OFFICE.desk.z0, OFFICE.desk.z1, 0x6b5440, false);
  box(17.6, 18.4, 0, 1.6, 0, .7, 0x3f5a70, false);
  box(23, 25, 0, .45, .3, .9, 0x5c4a3a, false);
  const chain = box(14, 18, .8, .85, CHAIN_Z - .02, CHAIN_Z + .02, 0xc0a020, false);
  chain.userData.shakes = [];
  chain.shake = (s = 1) => { chain.userData.shakes.push([s, performance.now()]); };   // 라운드 2 약속: 흔들리다 1.5초에 멈춤(가짜는 기록만)

  // 문·비상게이트
  const doorPivot = new THREE.Group(); doorPivot.position.set(OFFICE.door.x, 0, OFFICE.door.z0); scene.add(doorPivot);
  const doorMesh = new THREE.Mesh(new THREE.BoxGeometry(.06, 2.1, OFFICE.door.z1 - OFFICE.door.z0), phong(0x4d5a52));
  doorMesh.position.set(0, 1.05, (OFFICE.door.z1 - OFFICE.door.z0) / 2); doorPivot.add(doorMesh); occluders.push(doorMesh);
  doorMesh.userData.interact = { id: IDS.officeDoor, label: '문 열기/닫기' };
  let doorIsOpen = false, doorIsLocked = false;
  const officeDoor = {
    mesh: doorMesh,
    open() { if (doorIsLocked) return false; doorIsOpen = true; doorPivot.rotation.y = Math.PI / 2; return true; },
    close() { doorIsOpen = false; doorPivot.rotation.y = 0; },
    isOpen: () => doorIsOpen, lock(b) { doorIsLocked = !!b; }, isLocked: () => doorIsLocked,
  };
  const eg = GATES.emergency;
  const gateMesh = box(eg.x0, eg.x1, 0, 1.0, GATES.z - .04, GATES.z + .04, 0xc42a22, false);
  gateMesh.userData.interact = { id: IDS.emergencyGate, label: '비상게이트' };
  let gateIsOpen = false;
  const emergencyGate = { open() { gateIsOpen = true; gateMesh.scale.x = .1; }, close() { gateIsOpen = false; gateMesh.scale.x = 1; }, isOpen: () => gateIsOpen };

  // 상호작용 물건
  const interactables = new Map();
  const item = (id, label, p, size, color) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(...size), phong(color)); m.position.copy(p); scene.add(m);
    m.userData.interact = { id, label }; interactables.set(id, m); return m;
  };
  item(IDS.clipboard, '수칙지', v3(ANCHORS.clipboard).add(new THREE.Vector3(0, .02, 0)), [.25, .03, .33], 0xd8d0b0);
  item(IDS.journal, '근무일지', v3(ANCHORS.journal).add(new THREE.Vector3(0, .02, 0)), [.25, .04, .33], 0x334466);
  item(IDS.radio, '무전기', v3(ANCHORS.radio).add(new THREE.Vector3(0, .1, 0)), [.07, .2, .05], 0x222222);
  item(IDS.chair, '의자', v3(ANCHORS.officeChair).add(new THREE.Vector3(0, .45, 0)), [.5, .9, .5], 0x303038);
  const mon = item(IDS.monitor, '모니터', v3(ANCHORS.officeMonitor).add(new THREE.Vector3(0, .25, 0)), [.08, .4, .6], 0x111111);
  item(IDS.lightSwitch, '조명 스위치', v3(ANCHORS.officeSwitch), [.04, .12, .08], 0xeeeeee);
  item(IDS.gateButton, '비상게이트 버튼', v3(ANCHORS.gateButton).add(new THREE.Vector3(0, .04, 0)), [.15, .08, .12], 0xaa2222);
  interactables.set(IDS.emergencyGate, gateMesh);
  interactables.set(IDS.officeDoor, doorMesh);
  const monitorMesh = new THREE.Mesh(new THREE.PlaneGeometry(.55, .36), new THREE.MeshBasicMaterial({ color: 0x223322 }));
  monitorMesh.position.copy(mon.position).add(new THREE.Vector3(-.05, 0, 0)); monitorMesh.rotation.y = -Math.PI / 2; scene.add(monitorMesh);

  // 구역 조명 (7개 + 손전등 = 8)
  const zones = {};
  const zone = (name, pts, inten = 6) => {
    const lights = pts.map(p => { const l = new THREE.PointLight(0xdfe8ff, inten, 16, 1.4); l.position.set(...p); scene.add(l); return l; });
    let on = true, emerg = false, flickT = 0, level = 1, half = false;
    // 대합실 '절반 소등'(setHalf)은 동쪽 등(두 번째)만 끔
    const apply = () => lights.forEach((l, i) => { l.intensity = (on && flickT <= 0 && !(half && i > 0)) ? (emerg ? inten * .25 : inten * level) : 0; l.color.setHex(emerg ? 0xc42a22 : 0xdfe8ff); });
    zones[name] = {
      setOn(b) { on = !!b; apply(); }, isOn: () => on, flicker(s) { flickT = s; apply(); }, setEmergency(b) { emerg = !!b; apply(); }, isEmergency: () => emerg,
      setLevel(v) { level = Math.max(0, Math.min(1, v)); apply(); }, setHalf(b) { half = !!b; apply(); }, isHalf: () => on && half,
      _tick(dt) { if (flickT > 0) { flickT -= dt; if (flickT <= 0) apply(); } },
    };
  };
  zone('office', [[3.5, 2.8, 3]], 4);
  zone('concourse', [[13, 2.8, 4], [24, 2.8, 4]]);
  zone('gates', [[13, 2.8, 8.5]], 3);
  zone('paid', [[16, 2.8, 12]]);
  zone('stairs', [[16, 1, 20]], 3);
  zone('platform', [[20, -3.5, 29]], 8);
  scene.add(new THREE.AmbientLight(0x404050, .25));

  // 걷기 판정
  const inRect = (a, x, z) => x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1;
  function floorAt(x, z) {
    if (inRect(AREAS.stairs, x, z)) return -3 * (z - 16) / 5;
    if (inRect(walk[5], x, z)) return -3;
    for (const a of walk.slice(0, 4)) if (inRect(a, x, z)) return 0;
    return null;
  }
  const blockers = () => {
    const b = [
      [6.9, 7.1, 0, OFFICE.door.z0], [6.9, 7.1, OFFICE.door.z1, 6.0],    // 역무실 동쪽 벽
      [7.0, eg.x0, 7.9, 8.1], [eg.x1, 24, 7.9, 8.1],                      // 개찰구 줄
      [AREAS.office.x1 - .1, AREAS.office.x1 + .1, 6, 8],                 // 역무실 북쪽 바깥
    ];
    if (!doorIsOpen) b.push([6.9, 7.1, OFFICE.door.z0, OFFICE.door.z1]);
    if (!gateIsOpen) b.push([eg.x0, eg.x1, 7.9, 8.1]);
    return b;
  };
  const ok = (x, z, r) => {
    for (const [dx, dz] of [[-r, -r], [r, -r], [-r, r], [r, r], [0, 0]]) if (floorAt(x + dx, z + dz) == null) return false;
    for (const [x0, x1, z0, z1] of blockers()) if (x + r > x0 && x - r < x1 && z + r > z0 && z - r < z1) return false;
    return true;
  };
  function moveCircle(pos, dx, dz, r) {
    if (ok(pos.x + dx, pos.z, r)) pos.x += dx;
    if (ok(pos.x, pos.z + dz, r)) pos.z += dz;
    const y = floorAt(pos.x, pos.z); if (y != null) pos.y = y;
    return pos;
  }
  const anchors = {}; for (const k in ANCHORS) anchors[k] = v3(ANCHORS[k]);
  let clock = '';
  return {
    floorAt, moveCircle, occluders, zones, anchors, interactables, emergencyGate, officeDoor, monitorMesh, chain,
    isFree: (x, z, r = 0.28) => ok(x, z, r),
    setClock(t) { clock = t; }, get clock() { return clock; },
    update(dt) { for (const z in zones) zones[z]._tick(dt); },
  };
}

// ───────── props ─────────
const KIND_COL = { senior: 0x4a6a3a, drunk: 0x6a5a4a, faceless: 0x8a8a8a, guest: 0x050505, extinguisher: 0xc42a22, blob: 0x18161c, seated: 0x5a5a66, shadow: 0x000000 };
export function makeFigure(kind) {
  const g = new THREE.Group(); g.userData.kind = kind;
  const col = KIND_COL[kind] ?? 0x888888;
  const add = (w, h, d, y, c = col) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), phong(c)); m.position.y = y; g.add(m); return m; };
  if (kind === 'extinguisher') add(.18, .55, .18, .28);
  else if (kind === 'blob') { const m = new THREE.Mesh(new THREE.SphereGeometry(.5, 8, 6), phong(col)); m.position.y = .55; m.scale.set(1, 1.1, .8); g.add(m); }
  else if (kind === 'seated') { add(.45, .6, .4, .75); g.userData.face = add(.22, .26, .22, 1.2); }
  else {
    const s = kind === 'guest' ? 1.1 : 1;
    add(.45 * s, .8 * s, .25 * s, .95 * s); add(.35 * s, .8 * s, .2 * s, .4 * s);
    g.userData.face = add(.22, .26, .22, 1.55 * s);
    if (kind === 'guest') { add(.08, 1.2, .08, .7).position.x = .3; add(.08, 1.2, .08, .7).position.x = -.3; }
  }
  g.userData.hasEyes = kind === 'drunk' || kind === 'senior';
  g.userData.setPose = pose => { g.userData.pose = pose; };
  g.userData.setGrowth = v => { g.userData.growth = v; g.scale.setScalar(.6 + v * .7); };
  // props 약속: 이 인물만의 자원 해제(가짜 모듈은 인물마다 지오메트리·재질을 새로 만듦)
  g.userData.dispose = () => g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  return g;
}

// ───────── renderer (inFlashlight·onScreen은 카메라 정면 각도로 근사) ─────────
export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false });
    this.gl.setSize(480, 270, false);
    this.camera = new THREE.PerspectiveCamera(70, 16 / 9, .05, 120);
    const spot = new THREE.SpotLight(0xfff0d0, 40, 20, .42, .35, 1.3);
    spot.position.set(0, 0, 0); spot.target.position.set(0, 0, -1);
    this.camera.add(spot); this.camera.add(spot.target);
    let on = false; spot.intensity = 0; // 실제 Renderer처럼 기본은 꺼짐
    const flick = this.flickLog = []; // 손전등 떨림 기록 (경고 0.35 등)
    const dips = this.dipLog = [];    // 라운드 2 약속: dip(depth, dur) — 반드시 한 번 어두워졌다 돌아옴 (decide 순간 [0.3, 0.15])
    this.flashlight = { light: spot, power: 1, radius: 1, aim: null, flicker(s) { flick.push(s); }, dip(d = 0.3, s = 0.15) { dips.push([d, s]); }, get on() { return on; }, set on(v) { on = !!v; spot.intensity = on ? 40 : 0; } };
    // 렌더 레이어(라운드 1): 'cctv' = CCTV 카메라에만, 'eye' = 플레이어 눈에만
    this.layers = { cctv: 1, eye: 2 };
    this.camera.layers.enable(this.layers.eye);
    this.fx = { flash: 0, red: 0, fade: 1, collapse: 0, shake: 0, lowres: true };
    this.occ = []; this.cctv = null; this.cams = {};
    this.ray = new THREE.Raycaster();
    this._p = new THREE.Vector3(); this._f = new THREE.Vector3();
  }
  setScene(s) { this.scene = s; s.add(this.camera); }
  snap() { this.camera.updateMatrixWorld(); }
  setOccluders(m) { this.occ = m || []; }
  setupCCTV(list, monitorMesh) {
    for (const c of list) { const cam = new THREE.PerspectiveCamera(c.fov, 16 / 9, .1, 80); cam.position.set(...c.pos); cam.lookAt(...c.target); cam.layers.enable(this.layers.cctv); this.cams[c.ch] = cam; }
    this.monitor = monitorMesh;
  }
  cctvMode(ch) { if (ch != null && !this.cams[ch]) return false; this.cctv = ch == null ? null : ch; return true; }
  onCCTV(pos, ch = this.cctv) {
    const cam = this.cams[ch]; if (!cam) return 0;
    const f = new THREE.Vector3(); cam.getWorldDirection(f);
    const to = pos.clone().sub(cam.position); if (to.length() > 45) return 0;
    const a = f.angleTo(to.normalize()), half = Math.atan(Math.tan(cam.fov * Math.PI / 360) * 16 / 9);
    return a < half ? Math.max(.02, 1 - a / half) : 0;
  }
  _blocked(pos) {
    this.camera.getWorldPosition(this._p);
    const to = pos.clone().sub(this._p), d = to.length();
    this.ray.set(this._p, to.normalize()); this.ray.far = Math.max(0, d - .25);
    return this.ray.intersectObjects(this.occ, false).length > 0;
  }
  _angle(pos) {
    this.camera.getWorldPosition(this._p); this.camera.getWorldDirection(this._f);
    const to = pos.clone().sub(this._p); const d = to.length();
    return { a: this._f.angleTo(to), d };
  }
  inFlashlight(pos, radius = .3) {
    if (!this.flashlight.on || this.cctv != null) return 0;
    const { a, d } = this._angle(pos); if (d > 12) return 0;
    const A = .40, eff = a - Math.atan(radius / Math.max(d, .1));
    if (eff > A) return 0;
    let v = eff <= A * .55 ? 1 : 1 - (eff - A * .55) / (A * .45);
    if (d > 9) v *= Math.max(0, 1 - (d - 9) / 3); // 실제 Renderer의 LIT_FAR(9m, +3m에서 0)와 같게
    if (this._blocked(pos)) return 0;
    return Math.max(0, Math.min(1, v));
  }
  onScreen(pos) {   // (radius는 실제 Renderer처럼 받기만 함)
    if (this.cctv != null) return 0;
    const { a } = this._angle(pos);
    if (a > .95) return 0;
    if (this._blocked(pos)) return 0;
    return Math.max(.02, 1 - a / .95);
  }
  render() {
    if (!this.scene) return;
    const cam = this.cctv != null ? this.cams[this.cctv] : this.camera;
    const f = this.fx;
    this.gl.setClearColor(f.red > .05 ? 0x400000 : 0x000000);
    this.gl.render(this.scene, cam || this.camera);
  }
}

// ───────── audio (아무것도 안 함, 호출 기록만) ─────────
const alog = [];
const NAMES = new Set(['knock', 'beep', 'chime', 'switch', 'door', 'gate', 'radioIn', 'radioOut', 'static', 'footstep', 'stepOther', 'paper', 'flicker',
  'phoneRing', 'phoneHang', 'stinger', 'gameover', 'decide', 'breath', 'chain', 'handset', 'handle', 'trainFar', 'warn', 'clunk', 'flashlight']);
export const audio = {
  log: alog,
  has: name => NAMES.has(name),   // 라운드 3 약속
  // 실제 audio.voiceDuration 자리(가짜는 예전 game 대체식과 같은 길이: say가 기다리는 시간이 그대로)
  voiceDuration: (speaker, text) => Math.max(0.95, String(text).length * 0.07 + 0.45),
  init() { alog.push(['init']); }, setListener() {}, ambience(on) { alog.push(['ambience', on]); },
  play(name, o) { alog.push(['play', name, o && o.pos ? 'pos' : '', performance.now(), o && o.pos ? +(+o.pos.y).toFixed(2) : null, o && o.volume != null ? o.volume : null, o && o.pos ? [+(+o.pos.x).toFixed(2), +(+o.pos.z).toFixed(2)] : null]); }, // [.., 시각, pos.y, volume, [x,z]]
  voice(speaker, text, o = {}) { alog.push(['voice', speaker, text, o.radio ? 'radio' : '', o.fake ? 'fake' : '', o.volume ?? null, performance.now()]); return new Promise(r => setTimeout(r, text.length * 70)); },
  silence(s) { alog.push(['silence', s]); }, setViolation(n) { alog.push(['setViolation', n]); }, setVolume() {},
  // 라운드 1 약속(소리): 호출 기록만
  stopAll() { alog.push(['stopAll']); }, hush(on, fade, floor) { alog.push(['hush', !!on, fade ?? null, floor ?? null, performance.now()]); }, setBoost(on) { alog.push(['setBoost', !!on]); },
  suspend() { alog.push(['suspend']); }, resume() { alog.push(['resume']); },
};

// ───────── ui (console에 찍고, 상태를 들고 있음) ─────────
const ulog = [];
const say = (...a) => { ulog.push(a); console.log('[ui]', ...a.map(x => typeof x === 'object' ? JSON.stringify(x) : x)); };
let overlay = null, sub = null, obj = null, clk = null, clip = false;
const btn = (id, text, fn) => { const b = document.createElement('button'); b.id = id; b.textContent = text; b.style.cssText = 'position:absolute;left:40%;top:45%;font-size:20px;z-index:9'; b.onclick = () => { b.remove(); fn && fn(); }; overlay.appendChild(b); return b; };
export const ui = {
  log: ulog,
  state: { clipboard: null, objective: null, prompt: null, radio: null, cctv: null, gameOver: false, endCard: null, paused: false, subtitle: null, clock: '' },
  init() {
    overlay = document.getElementById('overlay');
    const mk = (css) => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;color:#ddd;font:14px sans-serif;' + css; overlay.appendChild(d); return d; };
    sub = mk('left:0;right:0;bottom:16px;text-align:center'); obj = mk('left:12px;top:10px;color:#e8d79a'); clk = mk('right:12px;top:10px');
    say('init');
  },
  title(onStart) { say('title'); btn('start', '시작', onStart); },
  // 기록: ['subtitle', speaker, src, text, ms, 시각(ms), where]
  subtitle(text, o = {}) { ui.state.subtitle = text; sub.textContent = (o.src === 'phone' ? '[전화] ' : o.src === 'radio' ? '[무전] ' : '') + (o.where ? `(${o.where}) ` : '') + text; say('subtitle', o.speaker, o.src, text, o.ms, performance.now(), o.where || null); },
  prompt(label) { ui.state.prompt = label; },
  hold() {},
  objective(text) { ui.state.objective = text; obj.textContent = text || ''; say('objective', text); },
  clock(text) { ui.state.clock = text; clk.textContent = text; say('clock', text); },
  clipboard: {
    open(st) { clip = true; ui.state.clipboard = st; say('clipboard.open', st.lines.filter(l => l.struck).map(l => l.n).join(','), st.extra ? 'extra8' : ''); },
    close() { clip = false; say('clipboard.close'); }, isOpen: () => clip,
    update(st) { ui.state.clipboard = st; say('clipboard.update', st.lines.filter(l => l.struck).map(l => l.n).join(','), st.extra ? 'extra8' : ''); },
  },
  journal: { show(j) { say('journal.show', j.title); }, hide() { say('journal.hide'); } },
  radio(s) { if (ui.state.radio !== s) say('radio', s); ui.state.radio = s; },
  cctv(info) { if (!!info !== !!ui.state.cctv || (info && info.ch !== ui.state.cctv.ch)) say('cctv', info ? info.ch : null); ui.state.cctv = info; },
  timeCard(text, ms) { say('timeCard', text, ms); },
  fadeBlack(on, ms) { ui.state.black = !!on; say('fadeBlack', on, ms); },
  gameOver(info, onRetry) {
    if (info == null) { ui.state.gameOver = false; const b = document.getElementById('retry'); b && b.remove(); say('gameOver.close'); return; }
    ui.state.gameOver = true; ui.state.gameOverInfo = info; say('gameOver', info.names.join(','), info.rule ?? null, !!info.quick, !!info.seven); btn('retry', '다시 하기', () => { ui.state.gameOver = false; onRetry(); });
  },
  // 라운드 1 약속(UI)
  ruleBroken(n) { say('ruleBroken', n); },
  skipHint(p) { if (ui.state.skipHint !== p) say('skipHint', p); ui.state.skipHint = p; },
  endCard(info, onRestart) { ui.state.endCard = info; say('endCard', info); btn('restart', '처음부터', () => { ui.state.endCard = null; onRestart(); }); },
  pause(on, h) { ui.state.paused = on; ui.state.pauseWait = false; if (h) ui._pauseH = h; say('pause', on); },   // '계속하기' = MOCK.ui._pauseH.resume()
  pauseWait(on) { ui.state.pauseWait = !!on; say('pauseWait', !!on); },   // 라운드 3: 메뉴만 닫고 '화면을 클릭하면 계속합니다'
  flashlight(on) { if (ui.state.flashlight !== on) say('flashlight', on); ui.state.flashlight = on; },   // 라운드 3: HUD 손전등 표시
  // 설정: 실제 UI처럼 등록 즉시 한 번 알리고, setSettings로 바꾸면 다시 알림
  settings: { sens: 1, volume: 0.8, subs: true, lowres: true, reduceFlicker: false, shake: 1, boost: false, invertY: false },
  _setFns: [],
  onSettings(fn) { ui._setFns.push(fn); fn({ ...ui.settings }); },
  setSettings(p) { Object.assign(ui.settings, p); for (const f of ui._setFns) f({ ...ui.settings }); },
  toast(t) { say('toast', t); },
  hud(on) { say('hud', on); }, crosshair() {},
  loading() {},
  reset() { say('reset'); ui.state.gameOver = false; ui.state.endCard = null; ui.state.black = false; ui.state.pauseWait = false; clip = false; for (const id of ['retry', 'restart']) { const b = document.getElementById(id); b && b.remove(); } },
};
