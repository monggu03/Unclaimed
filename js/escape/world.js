// 인수인계 / Unclaimed — 「막차 이후」 방탈출판(escape) 지도 (World 담당)
// = hunt 지도 전부(js/hunt/world.js buildHuntWorld) + 방탈출 장치. 좌표는 js/escape/layout.js, 기획은 docs/ESCAPE.md §5.
// hunt 지도에 거는 것(X): 1장 역무실 전화·열쇠함은 빼고 움직이는 것으로 다시 · 대합실 남쪽 벽에 '환승통로' 문 자리 ·
//   화장실 칸 안으로 들어감 · 창고 선반·드럼·통 비움 · 빈터 뒷벽에 리프트 구멍 · 구역 셋(loop·loopDim·loopDimE, 라이트 없이 형광등 관 + 채움)
// 실시간 라이트는 hunt 그대로(구역 5 + 경광등 + 손전등 = 7). 환승통로는 라이트 없이 채움만(고르게 밝은 통로).
//
// world (hunt world 계약 + 아래)
//   locks.{officeDoor, loopDoor, stairsGate, trackGate} = { id, door, interact, locked(읽기), isLocked(), setLocked(b) }   처음엔 전부 잠김
//   keypads.keybox = { mesh('keypad:keybox'), pos, open(), close(), isOpen() } · keypads.hoist = { mesh('keypad:hoist'), pos }
//   phone = { mesh('phone'), pos, ring(on), lift(), reset(), isRinging(), isLifted() } · coatStand = { mesh, pos, fall(), reset(), isFallen() }
//   monitorFlash(on) · fusePanel = { mesh('fusePanel'), pos, setFuse(on), hasFuse() }
//   stallTanks.{A,B} = { mesh('tank:A'|'tank:B'), pos, open(b), isOpen() } · handDryer = { mesh, pos, run(sec), isRunning() } · shutterGhost = { mesh, pos, set(on), isOn() }
//   loop = { start, exit, farEnd(‘longer’이면 옮겨짐), fwdDoor·backDoor = { id, mesh, pos }, sign.set(n), anomalies[이름|번호].set(on)·isOn(), reset(), speaker, zones, setLevel(v) }
//   storage = { slots[5] { x, z, yaw }, shelf { pos, x0..z1 }, lane[[x,z]…] } · tunnelCall = { callAt, from, to, niche }
//   hoist = { mesh, cage, gate, pos, set(f) 0 위 → 1 도착(문 열림), get(), ride(u) 0 → 1 타고 올라감, passable(읽기)·isPassable(), keypad, exitZone, cageY() }
//   constructionLog = { mesh('constructionLog'), pos, setDate('MM.DD'), date() } · wakePoints.{office, restroom{A,B}, loop, storage, tunnel, binteo}
//   exitZone = hoist.exitZone · anchors(+ escapeStart·escapeLook·loopStart·loopExit) · itemSpots·throwSpots·scrapSpots(창고 바뀐 자리 반영)
import * as THREE from 'three';
import { buildHuntWorld } from '../hunt/world.js';
import * as H from '../hunt/layout.js';
import * as E from './layout.js';
import { plateTex, setLiveTex, tex, LOOP_EYES, FUSE_SLOT, OFFICE_ATLAS } from '../textures.js';

export const ESC_ZONES = ['loop', 'loopDim', 'loopDimE'];
const LP = E.LOOP, X0 = LP.x0, Z0 = LP.z0, Z1 = LP.z1, ZC = LP.zc, CHL = LP.h, LEN = LP.len, LENL = LP.len * LP.longK;
const ux = u => X0 + u;
const LOOP_FILL = 0.55;
// 환승통로 면 → 구역(꺼지는 등 둘레만 따로)
function loopZoneAt(x) {
  const u = x - X0;
  if (u >= LP.dim.core[0] && u <= LP.dim.core[1]) return 'loopDim';
  for (const [a, b] of LP.dim.edge) if (u >= a && u <= b) return 'loopDimE';
  return 'loop';
}
const inLoop = (x, y, z) => z < -1.25 && z > -5.3 && y > -1 && y < 3.4;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const P3 = a => ({ x: a[0], y: a[1], z: a[2] });
// 이상현상 이름(rig·data.js) ↔ 기획 번호(§4)
export const ANOMALY_IDS = { posterEyes: 1, posterSame: 2, clockBack: 3, lightOut: 4, signRed: 5, figure: 6, lineBend: 8, twoExt: 9, coatBench: 10, mirrorSign: 11, longer: 13, wrongNumber: 14 };

export function buildWorld(scene) {
  const LD = E.LOOP_DOOR;
  return buildHuntWorld(scene, {
    zones: ESC_ZONES,
    zoneOf: (x, y, z) => inLoop(x, y, z) ? [loopZoneAt(x), 0] : null,
    chunk: (x, y, z) => inLoop(x, y, z) ? 'lp' : null,
    pvs: { lp: 'lp' },
    lights: Object.fromEntries(ESC_ZONES.map(z => [z, [null, 0, 0, 0, LOOP_FILL]])),
    station: { phone: false, keybox: false, southDoor: { x0: LD.x0, x1: LD.x1, h: LD.h, wall: 'plaster' } },
    storage: 'escape', stalls: 'walkIn', binteoBackGaps: [[E.HOIST.x0, E.HOIST.x1, E.HOIST.gateH]],
    navBounds: E.NAV_BOUNDS, regionOf: E.regionOf,
    build: buildEscape,
  });
}

function buildEscape(c) {
  const { kit, Fz, makeDoor, doors, addFloor, st, step, scene, sh } = c;
  const { box, face, plate, quad, solo, interact, hitBox, halo, colliders, dynamicCols, seg, root, Z, zones, zmat } = kit;
  const upd = [];                  // 매 프레임(dt)
  const add = g => { root.add(g); return g; };
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  // 물건에 붙어 같이 움직이는 잡기 상자(보이지 않음) — interact 전에 붙이면 같은 id를 받음
  const hitIn = (parent, cx, cy, cz, sx, sy, sz) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), hitMat); m.position.set(cx, cy, cz); m.name = 'hit'; m.castShadow = m.receiveShadow = false; parent.add(m); return m; };
  const basic = hex => { const m = new THREE.MeshBasicMaterial({ color: hex }); return m; };
  const AW = 128, OPR = k => { const e = 0.06, [x, y, w, h] = OFFICE_ATLAS[k]; return { t: 'officeProps', r: [(x + e) / AW, 1 - (y + h - e) / AW, (x + w - e) / AW, 1 - (y + e) / AW] }; };
  const OPz = (k, zone) => Object.assign(OPR(k), { zone, part: 0 });
  const approach = (cur, tgt, sp) => cur < tgt ? Math.min(tgt, cur + sp) : Math.max(tgt, cur - sp);

  // ════════════════════════════════════════════
  // ① 숙직실·역무실
  // ════════════════════════════════════════════
  // 열쇠함(남쪽 벽 남서쪽 구석): 초록 철함 + 문(앞면에 4자리 숫자판). 안쪽 판 = 1장 열쇠 걸이 그림
  const KB = E.KEYBOX, kbW = KB.x1 - KB.x0, kbH = KB.y1 - KB.y0;
  const keyboxG = new THREE.Group(); keyboxG.name = 'keybox';
  keyboxG.add(solo('keyboxBody', () => {
    const G = OPz('boxGreen', 'office');
    box(KB.x0 + 0.02, KB.y0 + 0.02, 0.004, KB.x1 - 0.02, KB.y1 - 0.02, 0.006, { pz: OPz('keyBox', 'office') });
    box(KB.x0, KB.y0, 0, KB.x0 + 0.02, KB.y1, KB.d, G); box(KB.x1 - 0.02, KB.y0, 0, KB.x1, KB.y1, KB.d, G);
    box(KB.x0, KB.y0, 0, KB.x1, KB.y0 + 0.02, KB.d, G); box(KB.x0, KB.y1 - 0.02, 0, KB.x1, KB.y1, KB.d, G);
  }, { zone: ['office', 0] }));
  const kbPivot = new THREE.Group(); kbPivot.name = 'keyboxDoor'; kbPivot.position.set(KB.x0, KB.y0, KB.d);
  kbPivot.add(solo('keyboxLeaf', () => box(0.003, 0.003, 0, kbW - 0.003, kbH - 0.003, 0.016, { pz: Fz('keyCabDoor', 'office'), all: OPz('boxGreen', 'office') }), { zone: ['office', 0] }));
  keyboxG.add(kbPivot);
  hitIn(keyboxG, (KB.x0 + KB.x1) / 2, (KB.y0 + KB.y1) / 2, KB.d / 2 + 0.03, kbW + 0.12, kbH + 0.12, KB.d + 0.1);
  add(keyboxG); interact(keyboxG, 'keypad:keybox', '열쇠함');
  colliders.push({ x0: KB.x0, z0: 0, x1: KB.x1, z1: KB.d });
  const kb = { f: 0, t: 0 };
  upd.push(dt => { kb.f = approach(kb.f, kb.t, dt * 2.2); kbPivot.rotation.y = -1.8 * (1 - (1 - kb.f) ** 2); });
  const keypads = {
    keybox: { id: 'keypad:keybox', mesh: keyboxG, pos: { x: (KB.x0 + KB.x1) / 2, y: (KB.y0 + KB.y1) / 2, z: KB.d + 0.05 }, open() { kb.t = 1; }, close() { kb.t = 0; kb.f = 0; }, isOpen: () => kb.t > 0 },
  };

  // 책상 전화(1장 자리): 몸통 + 수화기(울리면 덜덜 · 들면 옆에 눕힘) + 빨간 표시등
  const PH = E.PHONE;
  const phoneG = new THREE.Group(); phoneG.name = 'phone'; phoneG.position.set(PH.x, PH.y, PH.z);
  phoneG.add(solo('phoneBase', () => {
    box(-0.12, 0, -0.12, 0.12, 0.055, 0.12, Fz('phone', 'office'));
    box(0.0, 0.055, -0.08, 0.1, 0.07, 0.08, { top: OPz('cream', 'office'), side: Fz('phone', 'office'), bot: null });   // 숫자판
    box(-0.1, 0.055, -0.115, -0.05, 0.075, -0.075, Fz('phone', 'office')); box(-0.1, 0.055, 0.075, -0.05, 0.075, 0.115, Fz('phone', 'office'));   // 거치대
  }, { zone: ['office', 0] }));
  const handset = solo('phoneHandset', () => {
    box(-0.03, 0, -0.12, 0.03, 0.035, 0.12, Fz('phone', 'office'));
    box(-0.035, -0.02, -0.12, 0.035, 0.0, -0.06, Fz('phone', 'office')); box(-0.035, -0.02, 0.06, 0.035, 0.0, 0.12, Fz('phone', 'office'));
  }, { zone: ['office', 0] });
  const HS0 = { p: new THREE.Vector3(-0.075, 0.095, 0), r: new THREE.Euler(0, 0, 0) }, HS1 = { p: new THREE.Vector3(-0.3, 0.02, 0.06), r: new THREE.Euler(0, 1.1, Math.PI / 2) };
  handset.position.copy(HS0.p); phoneG.add(handset);
  const phLampMat = basic(0x2a0808);
  const phLamp = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, 0.02), phLampMat); phLamp.position.set(0.09, 0.062, -0.1); phoneG.add(phLamp);
  hitIn(phoneG, 0, 0.06, 0, 0.32, 0.18, 0.32);
  add(phoneG); interact(phoneG, 'phone', '전화');
  const ph = { ring: false, lifted: false, t: 0 };
  function phonePose() {
    if (ph.lifted) { handset.position.copy(HS1.p); handset.rotation.copy(HS1.r); return; }
    handset.position.copy(HS0.p); handset.rotation.set(0, 0, 0);
  }
  upd.push(dt => {
    ph.t += dt;
    if (ph.ring && !ph.lifted) {
      const on = (ph.t % 2.4) < 1.5;   // 울림 1.5초 · 쉼 0.9초(rig 소리 간격 2.4초와 같은 결)
      handset.position.set(HS0.p.x, HS0.p.y + (on ? Math.abs(Math.sin(ph.t * 47)) * 0.006 : 0), HS0.p.z);
      handset.rotation.set(on ? Math.sin(ph.t * 61) * 0.05 : 0, 0, on ? Math.sin(ph.t * 53) * 0.06 : 0);
      phLampMat.color.setHex(on && (ph.t * 6 % 1) < 0.5 ? 0xff3a2a : 0x2a0808);
    }
  });
  const phone = {
    id: 'phone', mesh: phoneG, pos: { x: PH.x, y: PH.y + 0.08, z: PH.z },
    ring(on) { ph.ring = !!on; ph.t = 0; if (!on) { phLampMat.color.setHex(0x2a0808); phonePose(); } },
    lift() { ph.lifted = true; ph.ring = false; phLampMat.color.setHex(0x2a0808); phonePose(); },
    reset() { ph.lifted = false; ph.ring = false; phLampMat.color.setHex(0x2a0808); phonePose(); },
    isRinging: () => ph.ring, isLifted: () => ph.lifted,
  };

  // 코트 걸이(숙직실 문 옆): 기둥 + 긴 코트 + 중절모 → 어둠 속 사람 모양. fall(): 방 쪽(+z)으로 넘어감(0.7초)
  const CO = E.COAT;
  const coatPivot = new THREE.Group(); coatPivot.name = 'coatStand'; coatPivot.position.set(CO.x, 0, CO.z);
  coatPivot.add(solo('coatStandBody', () => {
    const D = Fz('darkMetal', 'dorm'), C = Fz('coatCloth', 'dorm');
    box(-0.24, 0, -0.025, 0.24, 0.03, 0.025, D); box(-0.025, 0, -0.24, 0.025, 0.03, 0.24, D);
    box(-0.018, 0.03, -0.018, 0.018, 1.78, 0.018, Fz('deskSide', 'dorm'));
    box(-0.23, 1.47, -0.1, 0.23, 1.58, 0.11, C);                                   // 어깨
    box(-0.25, 0.42, -0.13, 0.25, 1.47, 0.13, C);                                  // 몸통(긴 코트)
    box(-0.33, 0.8, -0.08, -0.25, 1.5, 0.08, C); box(0.25, 0.8, -0.08, 0.33, 1.5, 0.08, C);   // 소매
    box(-0.08, 1.52, -0.12, 0.08, 1.66, 0.1, C);                                   // 깃
    box(-0.17, 1.72, -0.17, 0.17, 1.74, 0.17, D); box(-0.1, 1.74, -0.1, 0.1, 1.86, 0.1, D);   // 모자
  }, { zone: ['dorm', 0] }));
  add(coatPivot);
  const co = { fallen: false, t: 0 };
  dynamicCols.push(() => co.fallen ? null : { x0: CO.x - 0.2, z0: CO.z - 0.2, x1: CO.x + 0.2, z1: CO.z + 0.2 });
  upd.push(dt => {
    if (!co.fallen) return;
    co.t += dt;
    const k = Math.min(1, co.t / 0.62), th = 1.5 * k * k - (k >= 1 ? 0.04 * Math.max(0, Math.sin((co.t - 0.62) * 22)) * Math.exp(-(co.t - 0.62) * 6) : 0);
    coatPivot.rotation.set(th, 0, 0.18 * k);
  });
  const coatStand = {
    mesh: coatPivot, pos: { x: CO.x, y: 1.1, z: CO.z },
    fall() { if (!co.fallen) { co.fallen = true; co.t = 0; } },
    reset() { co.fallen = false; co.t = 0; coatPivot.rotation.set(0, 0, 0); },
    isFallen: () => co.fallen,
  };

  // CCTV 모니터 얼굴(갑툭튀): 모니터 바로 앞 판을 잠깐 보임(렌더가 모니터 재질을 다시 써도 상관없게)
  const mon = st.monitorMesh;
  const faceMat = new THREE.MeshBasicMaterial({ map: tex('cctvFace') }); faceMat.name = 'cctvFace';
  const monFace = new THREE.Mesh(mon.geometry, faceMat); monFace.name = 'monitorFace';
  monFace.position.copy(mon.position); monFace.rotation.copy(mon.rotation); monFace.translateZ(0.003); monFace.visible = false;
  (mon.parent || root).add(monFace);
  const monitorFlash = on => { monFace.visible = !!on; };

  // ════════════════════════════════════════════
  // ② 대합실·화장실
  // ════════════════════════════════════════════
  // 환승통로 문(대합실 남쪽 벽): 문짝(방화문) · 문틀 · 문 뒤 어두운 앞방(걸을 수 없음) · '환승통로' 판 · 문 위 표시등(퓨즈 꽂으면 초록)
  const LD = E.LOOP_DOOR, ldc = (LD.x0 + LD.x1) / 2;
  const loopDoor = makeDoor('loopDoor', { hinge: [LD.x0, LD.z], along: [1, 0], len: LD.x1 - LD.x0, swing: 1, open: Math.PI / 2, inside: 'concourse', tex: ['fireDoor', 'darkMetal'], h: LD.h });
  {
    const zn = 'concourse', M = Fz('metal', zn);
    face('px', [LD.x0, 0, LD.vest], [LD.x0, LD.h, 0], Fz('concrete', zn)); face('nx', [LD.x1, 0, LD.vest], [LD.x1, LD.h, 0], Fz('concrete', zn));
    box(LD.x0, 0, LD.vest, LD.x1, 0, -0.2, { top: Fz('concrete', zn) }); box(LD.x0, LD.h, LD.vest, LD.x1, LD.h, 0, { bot: Fz('concrete', zn) });
    face('pz', [LD.x0, 0, LD.vest], [LD.x1, LD.h, LD.vest], Fz('fireDoor', zn));
    box(LD.x0 - 0.06, 0, 0, LD.x0, LD.h + 0.06, 0.025, M, { occl: false }); box(LD.x1, 0, 0, LD.x1 + 0.06, LD.h + 0.06, 0.025, M, { occl: false });
    box(LD.x0 - 0.06, LD.h, 0, LD.x1 + 0.06, LD.h + 0.06, 0.025, M, { occl: false });
    plate('pz', ldc, LD.h + 0.36, 0.012, 1.0, 0.3, Fz(plateTex('loopDoor', '환승통로', { bg: '#e2bb32', fg: '#1c1b18' }), zn));
  }
  const ldLampMat = basic(0x3a0c0a);
  const ldLamp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.05), ldLampMat); ldLamp.name = 'loopDoorLamp'; ldLamp.position.set(LD.x1 + 0.2, LD.h + 0.1, 0.03); add(ldLamp);
  const ldGlow = add(solo('loopDoorGlow', () => { halo('pz', LD.x1 + 0.2, LD.h + 0.1, 0.06, 0.12, 0.12, 0x7cff8a, 1.4); halo('pz', LD.x1 + 0.2, LD.h + 0.1, 0.06, 0.8, 0.7, 0x50e070, 0.3); }));
  ldGlow.visible = false;

  // 분전반(대합실 남쪽 벽): 열린 문(바깥 '고압' 판) + 속(차단기 줄 · '환승' 퓨즈 칸). setFuse(on): 퓨즈 보임 + 칸 표시등 + 환승통로 문 위 불
  const FP = E.FUSE_PANEL, fw = FP.x1 - FP.x0, fhh = FP.y1 - FP.y0;
  const fuseG = new THREE.Group(); fuseG.name = 'fusePanel';
  fuseG.add(solo('fuseBody', () => {
    const zn = 'concourse', D = Fz('darkMetal', zn);
    box(FP.x0 + 0.02, FP.y0 + 0.02, 0.0, FP.x1 - 0.02, FP.y1 - 0.02, 0.03, { pz: Fz('fuseIn', zn) });
    box(FP.x0, FP.y0, 0, FP.x0 + 0.02, FP.y1, FP.d, D); box(FP.x1 - 0.02, FP.y0, 0, FP.x1, FP.y1, FP.d, D);
    box(FP.x0, FP.y0, 0, FP.x1, FP.y0 + 0.02, FP.d, D); box(FP.x0, FP.y1 - 0.02, 0, FP.x1, FP.y1, FP.d, D);
    box(ldc + 0.66, FP.y1, 0.0, FP.x0 + 0.06, FP.y1 + 0.03, 0.03, Fz('metal', zn), { occl: false });   // 배선 몰딩(문 쪽으로)
  }, { zone: ['concourse', 0] }));
  const fpDoor = new THREE.Group(); fpDoor.position.set(FP.x1, FP.y0, FP.d); fpDoor.rotation.y = 1.95;
  fpDoor.add(solo('fuseDoor', () => box(-fw, 0, 0, 0, fhh, 0.02, { pz: Fz('elecPanel', 'concourse'), all: Fz('darkMetal', 'concourse') }), { zone: ['concourse', 0] }));
  fuseG.add(fpDoor);
  const fuseAt = [FP.x0 + 0.02 + (fw - 0.04) * FUSE_SLOT.u, FP.y1 - 0.02 - (fhh - 0.04) * FUSE_SLOT.v, 0.06];
  const fuseMesh = new THREE.Group(); fuseMesh.name = 'fuse'; fuseMesh.position.set(...fuseAt);
  { const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.045, 0.045), zmat('concourse', 0, 'ceramic')); fuseMesh.add(body);
    for (const s of [-1, 1]) { const cap = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.055, 0.055), zmat('concourse', 0, 'metal')); cap.position.x = s * 0.1; fuseMesh.add(cap); } }
  fuseMesh.visible = false; fuseG.add(fuseMesh);
  const fpLampMat = basic(0x3a0c0a);
  const fpLamp = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.02), fpLampMat); fpLamp.position.set(FP.x1 - 0.08, FP.y1 - 0.08, 0.04); fuseG.add(fpLamp);
  hitIn(fuseG, (FP.x0 + FP.x1) / 2, (FP.y0 + FP.y1) / 2, FP.d / 2 + 0.04, fw + 0.1, fhh + 0.1, FP.d + 0.12);
  add(fuseG); interact(fuseG, 'fusePanel', '분전반');
  colliders.push({ x0: FP.x0, z0: 0, x1: FP.x1, z1: FP.d });
  let fuseOn = false;
  const fusePanel = {
    id: 'fusePanel', mesh: fuseG, pos: { x: (FP.x0 + FP.x1) / 2, y: (FP.y0 + FP.y1) / 2, z: FP.d + 0.05 },
    setFuse(on) { fuseOn = !!on; fuseMesh.visible = fuseOn; fpLampMat.color.setHex(fuseOn ? 0x7cff8a : 0x3a0c0a); ldLampMat.color.setHex(fuseOn ? 0x8cff9a : 0x3a0c0a); ldGlow.visible = fuseOn; },
    hasFuse: () => fuseOn,
  };

  // 화장실 칸 물탱크 둘(변기 뒤): 몸통(속·물 보임) + 뚜껑(열면 벽 쪽으로 젖혀짐). 칸 안으로 들어갈 수 있음(X.stalls 'walkIn')
  const TK = E.TANKS, stallTanks = {};
  for (const k of ['A', 'B']) {
    const cx = TK[k], zn = 'restroom', C = Fz('ceramic', zn);
    const g = new THREE.Group(); g.name = 'tank:' + k;
    g.add(solo('tankBody:' + k, () => {
      box(cx - 0.2, TK.y0, TK.z0, cx + 0.2, TK.y1, TK.z1, { side: C, top: null, bot: C });
      face('px', [cx - 0.18, TK.y0 + 0.05, TK.z0 + 0.02], [cx - 0.18, TK.y1, TK.z1 - 0.02], C); face('nx', [cx + 0.18, TK.y0 + 0.05, TK.z0 + 0.02], [cx + 0.18, TK.y1, TK.z1 - 0.02], C);
      face('pz', [cx - 0.18, TK.y0 + 0.05, TK.z0 + 0.02], [cx + 0.18, TK.y1, TK.z0 + 0.02], C); face('nz', [cx - 0.18, TK.y0 + 0.05, TK.z1 - 0.02], [cx + 0.18, TK.y1, TK.z1 - 0.02], C);
      for (const [a, b, p, q] of [[cx - 0.2, cx - 0.18, TK.z0, TK.z1], [cx + 0.18, cx + 0.2, TK.z0, TK.z1], [cx - 0.2, cx + 0.2, TK.z0, TK.z0 + 0.02], [cx - 0.2, cx + 0.2, TK.z1 - 0.02, TK.z1]]) box(a, TK.y1 - 0.001, p, b, TK.y1, q, { top: C });
      box(cx - 0.18, TK.y1 - 0.12, TK.z0 + 0.02, cx + 0.18, TK.y1 - 0.12, TK.z1 - 0.02, { top: Fz('tankWater', zn) });
      box(cx + 0.12, TK.y1 - 0.12, TK.z0 - 0.02, cx + 0.16, TK.y1 - 0.08, TK.z0, Fz('metal', zn));   // 손잡이
    }, { zone: [zn, 0] }));
    const lid = new THREE.Group(); lid.name = 'tankLid:' + k; lid.position.set(cx, TK.y1, TK.z1 + 0.005);
    lid.add(solo('tankLidM:' + k, () => box(-0.21, 0, -(TK.z1 - TK.z0) - 0.02, 0.21, 0.035, 0, C), { zone: [zn, 0] }));
    g.add(lid);
    hitIn(g, cx, (TK.y0 + TK.y1) / 2 + 0.03, (TK.z0 + TK.z1) / 2, 0.5, 0.6, 0.32);
    add(g); interact(g, 'tank:' + k, '물탱크');
    const tk = { f: 0, t: 0 };
    upd.push(dt => { tk.f = approach(tk.f, tk.t, dt * 3); lid.rotation.x = 1.45 * tk.f; });
    stallTanks[k] = { id: 'tank:' + k, mesh: g, pos: { x: cx, y: TK.y1, z: (TK.z0 + TK.z1) / 2 }, open(b = true) { tk.t = b ? 1 : 0; }, isOpen: () => tk.t > 0 };
  }

  // 손 건조기(화장실 동쪽 벽): run(sec) 동안 표시등 초록 + 미세하게 떨림
  const DR = E.DRYER;
  const dryerG = add(solo('handDryer', () => {
    const zn = 'restroom';
    box(DR.x - 0.11, DR.y - 0.15, DR.z - 0.16, 30.0, DR.y + 0.15, DR.z + 0.16, { nx: Fz('dryer', zn), side: Fz('ceramic', zn), top: Fz('ceramic', zn), bot: Fz('ceramic', zn) });
    box(DR.x - 0.08, DR.y - 0.2, DR.z - 0.05, DR.x - 0.0, DR.y - 0.15, DR.z + 0.05, Fz('darkMetal', zn));
  }, { zone: ['restroom', 0] }));
  const drLampMat = basic(0x1a2a1a);
  const drLamp = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.02, 0.02), drLampMat); drLamp.position.set(DR.x - 0.115, DR.y + 0.1, DR.z + 0.1); dryerG.add(drLamp);
  const dr = { t: 0, k: 0 };
  upd.push(dt => {
    if (dr.t > 0) { dr.t = Math.max(0, dr.t - dt); dr.k += dt; dryerG.position.set(Math.sin(dr.k * 90) * 0.0015, Math.cos(dr.k * 77) * 0.001, 0); drLampMat.color.setHex(dr.t > 0 ? 0x6aff7a : 0x1a2a1a); if (dr.t === 0) dryerG.position.set(0, 0, 0); }
  });
  const handDryer = { mesh: dryerG, pos: { x: DR.x, y: DR.y, z: DR.z }, run(sec) { dr.t = Math.max(0, +sec || 0); if (!dr.t) { drLampMat.color.setHex(0x1a2a1a); dryerG.position.set(0, 0, 0); } }, isRunning: () => dr.t > 0 };

  // 셔터 너머 그림자(가짜): 닫힌 출구 셔터 안쪽 면에 사람 모양 그림자(반투명). 셔터가 조금이라도 올라가면 숨김
  const GH = E.GHOST;
  const ghostMat = new THREE.MeshBasicMaterial({ map: tex('ghostShadow'), color: 0x000000, transparent: true, opacity: 0.62, depthWrite: false }); ghostMat.name = 'shutterGhost';
  const ghost = new THREE.Mesh(new THREE.PlaneGeometry(GH.w, GH.h), ghostMat); ghost.name = 'shutterGhost';
  ghost.rotation.y = -Math.PI / 2; ghost.position.set(GH.x, GH.y0 + GH.h / 2, GH.z); ghost.visible = false; ghost.renderOrder = 2; ghost.castShadow = ghost.receiveShadow = false;
  add(ghost);
  let ghostOn = false;
  upd.push(() => { ghost.visible = ghostOn && sh.f < 0.02; });
  const shutterGhost = { mesh: ghost, pos: { x: GH.x, y: GH.y0 + GH.h * 0.6, z: GH.z }, set(on) { ghostOn = !!on; ghost.visible = ghostOn && sh.f < 0.02; }, isOn: () => ghostOn };

  // ════════════════════════════════════════════
  // ③ 환승통로(8번출구식): 대합실 남쪽 빈 땅에 따로. 처음 벽 = 뒤 비상문, 끝벽 = 앞 비상문(+문 위 숫자·비상구 표지)
  // ════════════════════════════════════════════
  const zU = u => loopZoneAt(ux(u));
  const S = (t, u, o) => Object.assign({ t, zone: zU(u), part: 0 }, o || {});
  addFloor({ x0: X0, x1: ux(LENL), z0: Z0, z1: Z1, y: 0 });
  function shell(a, b) {
    box(ux(a), 0, Z0, ux(b), 0, Z1, { top: 'loopFloor' });
    box(ux(a), CHL, Z0, ux(b), CHL, Z1, { bot: 'loopCeil' });
    face('pz', [ux(a), 0, Z0], [ux(b), CHL, Z0], 'loopWall');
    face('nz', [ux(a), 0, Z1], [ux(b), CHL, Z1], 'loopWall');
  }
  { const cuts = [0, LP.dim.edge[0][0], LP.dim.core[0], LP.dim.core[1], LP.dim.edge[1][1], LEN]; for (let i = 0; i + 1 < cuts.length; i++) shell(cuts[i], cuts[i + 1]); }
  face('px', [X0, 0, Z0], [X0, CHL, Z1], 'loopWall');
  colliders.push({ x0: X0 - 0.2, z0: Z0 - 0.2, x1: ux(LENL) + 0.2, z1: Z0 }, { x0: X0 - 0.2, z0: Z1, x1: ux(LENL) + 0.2, z1: Z1 + 0.2 },
    { x0: X0 - 0.2, z0: Z0, x1: X0, z1: Z1 }, { x0: ux(LENL), z0: Z0, x1: ux(LENL) + 0.2, z1: Z1 });
  // 'longer': 24 → 36m. 늘어난 토막(껍데기·안내선·형광등)은 따로 묶어 보였다 숨김, 끝벽 묶음은 옮김
  const extG = add(solo('loopExt', () => {
    shell(LEN, LENL);
    plate('py', ux((LEN - 0.7 + LENL - 0.7) / 2), 0.004, LP.line.z, LENL - LEN, LP.line.w, { t: 'loopLine', uv: 'f', ru: (LENL - LEN) / 0.6 });
  }));
  extG.visible = false;
  // 비상문(끝벽 묶음 로컬: 벽면 x 0, 통로는 -x) — 문짝·문틀·문 위 숫자·비상구 표지(초록/빨강)
  const DW = LP.door.w, DH = LP.door.h;
  function fireDoorSet(name, sgn) {   // sgn +1: 처음 벽(+x를 봄), -1: 끝벽(-x를 봄). 로컬 x 0 = 벽면
    const k = sgn > 0 ? 'px' : 'nx', X = v => sgn * v;
    const g = new THREE.Group(); g.name = name;
    g.add(solo(name + ':leaf', () => {
      box(Math.min(X(0.005), X(0.05)), 0, ZC - DW / 2, Math.max(X(0.005), X(0.05)), DH, ZC + DW / 2, { [k]: 'fireDoor', side: 'metal', top: 'metal', bot: null });
      for (const [z0, z1] of [[ZC - DW / 2 - 0.07, ZC - DW / 2], [ZC + DW / 2, ZC + DW / 2 + 0.07]]) box(Math.min(0, X(0.07)), 0, z0, Math.max(0, X(0.07)), DH + 0.07, z1, 'metal');
      box(Math.min(0, X(0.07)), DH, ZC - DW / 2, Math.max(0, X(0.07)), DH + 0.07, ZC + DW / 2, 'metal');
    }, { zone: ['loop', 0] }));
    hitIn(g, X(0.2), DH / 2, ZC, 0.4, DH, DW + 0.1);
    return g;
  }
  function exitSign(name, red, sgn) {
    const k = sgn > 0 ? 'px' : 'nx', X = v => sgn * v;
    return solo(name, () => {
      box(Math.min(0, X(0.1)), DH + 0.16, ZC - 0.3, Math.max(0, X(0.1)), DH + 0.4, ZC + 0.3, { [k]: { t: red ? 'exitSignRed' : 'exitSign', basic: true }, side: 'darkMetal', top: 'darkMetal', bot: 'darkMetal' });
      halo(k, X(0.1), DH + 0.28, ZC, 1.1, 0.7, red ? 0xd0302a : 0x2f9e57, 0.32);
    }, { zone: ['loop', 0] });
  }
  const farG = new THREE.Group(); farG.name = 'loopFar'; farG.position.x = ux(LEN);
  farG.add(solo('loopFarWall', () => face('nx', [0, 0, Z0], [0, CHL, Z1], 'loopWall'), { zone: ['loop', 0] }));
  const fwdDoorG = fireDoorSet('loopFwdDoor', -1); farG.add(fwdDoorG);
  const fwdSignG = exitSign('loopFwdSign', false, -1), fwdSignR = exitSign('loopFwdSignRed', true, -1); fwdSignR.visible = false; farG.add(fwdSignG, fwdSignR);
  farG.add(solo('loopDoorNum', () => { box(-0.02, DH + 0.075, ZC - 0.1, 0, DH + 0.15, ZC + 0.1, 'darkMetal'); }, { zone: ['loop', 0] }));
  const numPlate = solo('loopDoorNumFace', () => plate('nx', -0.022, DH + 0.112, ZC, 0.14, 0.14, { t: 'loopDoorNum', glow: 0.35 }), { zone: ['loop', 0] });
  farG.add(numPlate);
  add(farG); interact(fwdDoorG, 'loop:fwd', '앞 비상문');
  const backG = new THREE.Group(); backG.name = 'loopBack'; backG.position.x = X0;
  const backDoorG = fireDoorSet('loopBackDoor', 1); backG.add(backDoorG, exitSign('loopBackSign', false, 1));
  add(backG); interact(backDoorG, 'loop:back', '뒤 비상문');
  let longOn = false;
  dynamicCols.push(() => longOn ? null : seg(ux(LEN), Z0, ux(LEN), Z1, 0.1));
  // 처음 표지판(천장에 매단 노랑, 앞뒤 양면): '환승통로 →  n'
  { const x = ux(LP.sign.u), y = LP.sign.y, w = LP.sign.w, h = LP.sign.h;
    box(x - 0.012, y - h / 2, ZC - w / 2, x + 0.012, y + h / 2, ZC + w / 2, S('darkMetal', LP.sign.u));
    plate('nx', x - 0.014, y, ZC, w, h, { t: 'loopSign', glow: 0.5 }); plate('px', x + 0.014, y, ZC, w, h, { t: 'loopSign', glow: 0.5 });
    for (const dz of [-0.42, 0.42]) box(x - 0.006, y + h / 2, ZC + dz - 0.006, x + 0.006, CHL, ZC + dz + 0.006, S('metal', LP.sign.u), { occl: false }); }
  // 광고 넷(왼쪽 벽) — 틀은 고정, 그림은 보통/같은 얼굴 둘을 갈아 보임. 안과 광고는 눈동자가 따로
  const posters = [], irises = [];
  const IR = 0.12, EYE_RX = LOOP_EYES.rx / LOOP_EYES.w - IR / 2 - 0.006;
  for (const P of LP.posters) {
    const x = ux(P.u), zn = zU(P.u);
    box(x - 0.54, 0.71, Z0, x + 0.54, 2.19, Z0 + 0.02, { pz: S('metal', P.u), side: S('metal', P.u), top: S('metal', P.u), bot: S('metal', P.u) }, { occl: false });
    const a = add(solo('poster:' + P.tex, () => plate('pz', x, 1.45, Z0 + 0.024, 1.0, 1.4, P.tex), { zone: [zn, 0] }));
    const b = add(solo('posterSame:' + P.tex, () => plate('pz', x, 1.45, Z0 + 0.024, 1.0, 1.4, LP.posterSame), { zone: [zn, 0] }));
    b.visible = false;
    posters.push({ a, b });
    if (P.eyes) for (const [ex, ey] of LOOP_EYES.eyes) {
      const cx = x - 0.5 + ex / LOOP_EYES.w, cy = 1.45 + 0.7 - ey / LOOP_EYES.h * 1.4;
      const g = add(solo('iris', () => plate('pz', 0, 0, 0, IR, IR, 'loopIris'), { zone: [zn, 0] }));
      g.position.set(cx + 0.075, cy - 0.008, Z0 + 0.03);
      irises.push({ g, cx, cy, z: Z0 + 0.03 });
    }
  }
  // 역명판(오른쪽 벽) — 보통 / 거울 글씨
  const SN = LP.stationSign, snx = ux(SN.u);
  box(snx - SN.w / 2 - 0.04, SN.y - SN.h / 2 - 0.04, Z1 - 0.018, snx + SN.w / 2 + 0.04, SN.y + SN.h / 2 + 0.04, Z1, S('darkMetal', SN.u), { occl: false });
  const signA = add(solo('loopStationSign', () => plate('nz', snx, SN.y, Z1 - 0.021, SN.w, SN.h, 'stationSign'), { zone: [zU(SN.u), 0] }));
  const signM = add(solo('loopStationSignMirror', () => plate('nz', snx, SN.y, Z1 - 0.021, SN.w, SN.h, { t: 'stationSign', flipU: true }), { zone: [zU(SN.u), 0] }));
  signM.visible = false;
  // 벤치(오른쪽 벽) + 앉아 있는 코트(머리 없음)
  const BE = LP.bench, bx0 = ux(BE.u0), bx1 = ux(BE.u1), bu = (BE.u0 + BE.u1) / 2;
  box(bx0, 0.42, Z1 - BE.d - 0.04, bx1, 0.46, Z1 - 0.04, { top: S('benchSeat', bu), side: S('metal', bu), bot: S('darkMetal', bu) });
  box(bx0, 0.5, Z1 - 0.1, bx1, 0.9, Z1 - 0.05, { nz: S('benchSeat', bu, { rot: 1, uv: 'f' }), side: S('metal', bu) });
  for (const x of [bx0 + 0.08, (bx0 + bx1) / 2, bx1 - 0.08]) { box(x - 0.03, 0, Z1 - BE.d, x + 0.03, 0.42, Z1 - 0.08, S('darkMetal', bu), { occl: false }); box(x - 0.02, 0.42, Z1 - 0.1, x + 0.02, 0.9, Z1 - 0.04, S('darkMetal', bu), { occl: false }); }
  colliders.push({ x0: bx0, z0: Z1 - BE.d - 0.06, x1: bx1, z1: Z1 });
  const coatBench = add(solo('loopCoat', () => {
    const x = ux(bu + 0.25), C = 'coatCloth';
    box(x - 0.2, 0.46, Z1 - 0.5, x + 0.2, 0.6, Z1 - 0.12, C);
    box(x - 0.22, 0.6, Z1 - 0.34, x + 0.22, 1.18, Z1 - 0.1, C);
    box(x - 0.25, 1.12, Z1 - 0.32, x + 0.25, 1.27, Z1 - 0.1, C);
    box(x - 0.08, 1.27, Z1 - 0.28, x + 0.08, 1.36, Z1 - 0.12, C);
    box(x - 0.31, 0.56, Z1 - 0.42, x - 0.22, 1.16, Z1 - 0.15, C); box(x + 0.22, 0.56, Z1 - 0.42, x + 0.31, 1.16, Z1 - 0.15, C);
    box(x - 0.2, 0.12, Z1 - 0.53, x + 0.2, 0.46, Z1 - 0.49, C);
  }, { zone: [zU(bu), 0] }));
  coatBench.visible = false;
  // 벽시계(오른쪽 벽, 초침 째깍) — 'clockBack'이면 거꾸로
  const CK = LP.clock, ckZone = zU(CK.u);
  const clockG = new THREE.Group(); clockG.name = 'loopClock'; clockG.position.set(ux(CK.u), CK.y, Z1 - 0.025);
  { const f = new THREE.Mesh(new THREE.CylinderGeometry(CK.r, CK.r, 0.045, 24), [zmat(ckZone, 0, 'darkMetal'), zmat(ckZone, 0, 'clock'), zmat(ckZone, 0, 'darkMetal')]);
    f.rotation.x = -Math.PI / 2; clockG.add(f); }
  const hand = (w, len, d, mat, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, len, d).translate(0, len / 2 - 0.03, 0), mat); m.position.z = z; clockG.add(m); return m; };
  const hH = hand(0.016, 0.13, 0.008, zmat(ckZone, 0, 'phone'), -0.03), hM = hand(0.012, 0.19, 0.006, zmat(ckZone, 0, 'phone'), -0.036), hS = hand(0.008, 0.21, 0.004, zmat(ckZone, 0, 'extBody'), -0.042);
  add(clockG);
  const [ckh, ckm] = CK.time.split(':').map(Number);
  const ck = { acc: 0, sec: 0, mins: ckm, back: false };   // 초침은 1초마다 한 칸(거꾸로면 반대로), 분침은 따라서 천천히
  function clockPose() {
    hS.rotation.z = ck.sec / 60 * Math.PI * 2; hM.rotation.z = ck.mins / 60 * Math.PI * 2; hH.rotation.z = (ckh + ck.mins / 60) / 12 * Math.PI * 2;
  }
  upd.push(dt => {
    const dir = ck.back ? -1 : 1;
    ck.acc += dt; ck.mins += dir * dt / 60;
    while (ck.acc >= 1) { ck.acc -= 1; ck.sec = (ck.sec + dir + 60) % 60; }
    clockPose();
  });
  // 소화기(오른쪽 벽 아래) + '소화기' 판. 'twoExt'면 옆에 하나 더
  function extinguisher(x, u) {
    box(x - 0.12, 0, Z1 - 0.3, x + 0.12, 0.05, Z1 - 0.06, S('darkMetal', u));
    box(x - 0.08, 0.05, Z1 - 0.26, x + 0.08, 0.58, Z1 - 0.1, { nz: S('extBody', u), side: S('extBody', u, { uv: 'f' }), top: S('darkMetal', u), bot: null });
    box(x - 0.03, 0.58, Z1 - 0.21, x + 0.03, 0.66, Z1 - 0.15, S('darkMetal', u)); box(x - 0.02, 0.62, Z1 - 0.3, x + 0.02, 0.65, Z1 - 0.15, S('metal', u));
    box(x + 0.08, 0.2, Z1 - 0.2, x + 0.1, 0.56, Z1 - 0.17, S('phone', u));
  }
  extinguisher(ux(LP.ext.u), LP.ext.u);
  plate('nz', ux((LP.ext.u + LP.ext.u2) / 2), 0.95, Z1 - 0.005, 0.42, 0.13, S(plateTex('ext', '소화기', { bg: '#a8231d', fg: '#f2f0e6' }), LP.ext.u));
  const ext2 = add(solo('loopExt2', () => extinguisher(ux(LP.ext.u2), LP.ext.u2), { zone: [zU(LP.ext.u2), 0] }));
  ext2.visible = false;
  // 천장 스피커
  { const x = ux(LP.speaker.u); box(x - 0.17, CHL - 0.04, ZC - 0.17, x + 0.17, CHL, ZC + 0.17, { side: S('metal', LP.speaker.u), bot: null, top: null }); plate('ny', x, CHL - 0.041, ZC, 0.32, 0.32, S('loopSpeaker', LP.speaker.u)); }
  // 바닥 안내선: 처음 ~ 꺾는 자리(고정) · 꺾는 자리 ~ 끝(보통) · 꺾여 벽으로(‘lineBend’)
  const LN = LP.line, lineSeg = (a, b) => plate('py', ux((a + b) / 2), 0.004, LN.z, b - a, LN.w, { t: 'loopLine', uv: 'f', ru: (b - a) / 0.6 });
  lineSeg(LN.u0, LN.bend);
  const lineB = add(solo('loopLineB', () => { const cuts = [LN.bend, LP.dim.edge[0][0], LP.dim.core[0], LP.dim.core[1], LP.dim.edge[1][1], LEN - 0.7]; for (let i = 0; i + 1 < cuts.length; i++) lineSeg(cuts[i], cuts[i + 1]); }));
  const lineD = add(solo('loopLineBend', () => {
    const A = [ux(LN.bend), LN.z], B = [ux(LN.bend + 0.62), Z0 + 0.06], L = Math.hypot(B[0] - A[0], B[1] - A[1]), d = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], n = [d[1] * LN.w / 2, -d[0] * LN.w / 2];
    quad([[A[0] - n[0], 0.0045, A[1] - n[1]], [B[0] - n[0], 0.0045, B[1] - n[1]], [B[0] + n[0], 0.0045, B[1] + n[1]], [A[0] + n[0], 0.0045, A[1] + n[1]]], [[0, 0], [L / 0.6, 0], [L / 0.6, 1], [0, 1]], 'loopLine');
    plate('pz', B[0], 0.3, Z0 + 0.004, LN.w, 0.6, { t: 'loopLine', uv: 'f', rot: 1, rv: 1 });
  }));
  lineD.visible = false;
  // 끝에 서 있는 사람(가짜 — 어두운 형체, 처음 쪽을 봄)
  const figG = add(solo('loopFigure', () => {
    const x = ux(LP.figureU), z = ZC, C = 'shadowCloth';
    box(x - 0.08, 0, z - 0.17, x + 0.08, 0.86, z - 0.03, C); box(x - 0.08, 0, z + 0.03, x + 0.08, 0.86, z + 0.17, C);
    box(x - 0.13, 0.84, z - 0.23, x + 0.13, 1.46, z + 0.23, C);
    box(x - 0.1, 0.8, z - 0.33, x + 0.06, 1.42, z - 0.23, C); box(x - 0.1, 0.8, z + 0.23, x + 0.06, 1.42, z + 0.33, C);
    box(x - 0.07, 1.44, z - 0.07, x + 0.07, 1.52, z + 0.07, C);
    box(x - 0.11, 1.52, z - 0.1, x + 0.11, 1.78, z + 0.1, C);
  }, { zone: ['loop', 0] }));
  figG.visible = false;
  // 형광등(가운데 줄): 고장·깜빡임 없음. 꺼지는 등 하나는 'loopDim' 구역, 늘어난 토막 등은 묶음 'loopExt'
  const loopFixtures = fx => {
    for (let k = 0, u = LP.lampFirst; u < LENL; k++, u += LP.lampEvery) {
      const zn = k === LP.dimLamp ? 'loopDim' : 'loop';
      fx(zn, ux(u), CHL - 0.045, ZC, true, 0, 0, true, Object.assign({ dead: false, sick: false }, u > LEN ? { group: 'loopExt' } : {}));
    }
  };
  // 눈동자: 보통은 끝(+x) 쪽을 봄. 'posterEyes'면 카메라를 따라감(그리기마다)
  let eyesOn = false;
  const _cw = new THREE.Vector3();
  const prevBR = scene.onBeforeRender;
  scene.onBeforeRender = function (r, s, camera, rt) {
    if (prevBR) prevBR.call(this, r, s, camera, rt);
    if (!eyesOn || !camera) return;
    camera.getWorldPosition(_cw);
    for (const I of irises) {
      const dx = _cw.x - I.cx, dy = _cw.y - I.cy, dz = _cw.z - I.z, nd = Math.hypot(dx, dy, dz) || 1;
      I.g.position.set(I.cx + clamp(dx / nd * 0.16, -EYE_RX, EYE_RX), I.cy + clamp(dy / nd * 0.06, -0.012, 0.012), I.z);
      I.g.updateMatrixWorld(true);
    }
  };
  const eyesRest = () => { for (const I of irises) { I.g.position.set(I.cx + 0.075, I.cy - 0.008, I.z); I.g.updateMatrixWorld(true); } };
  // 숫자: 처음 표지판 = n, 문 위 = n(‘wrongNumber’면 다른 숫자)
  let signN = 0, wrongOn = false;
  const wrongOf = n => (n + 3) % 10;
  const applyNums = () => { setLiveTex('loopSign', signN); setLiveTex('loopDoorNum', wrongOn ? wrongOf(signN) : signN); };
  const farEnd = { x: LP.farEnd.x, z: LP.farEnd.z };
  const fwdPos = { x: ux(LEN) - 0.6, z: ZC }, backPos = { x: X0 + 0.6, z: ZC };
  const dimTube = () => Z.loopDim.tubes.find(t => t.mesh.name === 'tubes:loopDim') || Z.loopDim.tubes[0];
  // 이상현상: set(on)은 켬/끔만(되돌리면 처음과 같음)
  const AN = {};
  const flag = { };
  const def = (name, on, off) => { AN[name] = { id: ANOMALY_IDS[name], name, set(b) { b = !!b; if (flag[name] === b) return; flag[name] = b; (b ? on : off)(); }, isOn: () => !!flag[name] }; };
  def('posterEyes', () => { eyesOn = true; for (const I of irises) { I.g.position.set(I.cx, I.cy, I.z); I.g.updateMatrixWorld(true); } }, () => { eyesOn = false; eyesRest(); });   // 켜면 일단 정면, 그리기마다 카메라 쪽
  def('posterSame', () => { for (const p of posters) { p.a.visible = false; p.b.visible = true; } for (const I of irises) I.g.visible = false; },
    () => { for (const p of posters) { p.a.visible = true; p.b.visible = false; } for (const I of irises) I.g.visible = true; });
  def('clockBack', () => { ck.back = true; }, () => { ck.back = false; });
  def('lightOut', () => { const t = dimTube(); if (t) t.dead = true; zones.loopDim.setLevel(0.2); zones.loopDimE.setLevel(0.58); },
    () => { const t = dimTube(); if (t) t.dead = false; zones.loopDim.setLevel(1); zones.loopDimE.setLevel(1); });
  def('signRed', () => { fwdSignG.visible = false; fwdSignR.visible = true; }, () => { fwdSignG.visible = true; fwdSignR.visible = false; });
  def('figure', () => { figG.visible = true; }, () => { figG.visible = false; });
  def('lineBend', () => { lineB.visible = false; lineD.visible = true; }, () => { lineB.visible = true; lineD.visible = false; });
  def('twoExt', () => { ext2.visible = true; }, () => { ext2.visible = false; });
  def('coatBench', () => { coatBench.visible = true; }, () => { coatBench.visible = false; });
  def('mirrorSign', () => { signA.visible = false; signM.visible = true; }, () => { signA.visible = true; signM.visible = false; });
  const setLong = b => {
    longOn = b; extG.visible = b;
    const L = b ? LENL : LEN; farG.position.x = ux(L); farG.updateMatrixWorld(true);
    figG.position.x = ux(L) - ux(LEN); figG.updateMatrixWorld(true);
    farEnd.x = ux(L - (LEN - LP.figureU)); fwdPos.x = ux(L) - 0.6;
  };
  def('longer', () => setLong(true), () => setLong(false));
  def('wrongNumber', () => { wrongOn = true; applyNums(); }, () => { wrongOn = false; applyNums(); });
  const anomalies = {};
  for (const k in AN) anomalies[k] = AN[k];
  for (const k in AN) Object.defineProperty(anomalies, AN[k].id, { value: AN[k], enumerable: false });
  const loop = {
    start: Object.assign({}, LP.start), exit: Object.assign({}, LP.exit), farEnd,
    fwdDoor: { id: 'loop:fwd', mesh: fwdDoorG, pos: fwdPos }, backDoor: { id: 'loop:back', mesh: backDoorG, pos: backPos },
    sign: { set(n) { signN = Math.max(0, Math.min(9, n | 0)); applyNums(); }, get: () => signN },
    doorNumber: () => wrongOn ? wrongOf(signN) : signN,                         // 끝 비상문 위 숫자(보통 = sign)
    clock: { group: clockG, hands: () => ({ h: hH.rotation.z, m: hM.rotation.z, s: hS.rotation.z }), isBack: () => ck.back },
    anomalies,
    reset() { for (const k in AN) AN[k].set(false); },
    speaker: { x: ux(LP.speaker.u), y: CHL - 0.05, z: ZC },
    bounds: { x0: X0, x1: ux(LEN), x1Long: ux(LENL), z0: Z0, z1: Z1 },
    zones: ESC_ZONES.slice(),
    setLevel(v) { for (const z of ESC_ZONES) zones[z].setLevel(z === 'loop' || !flag.lightOut ? v : v * (z === 'loopDim' ? 0.2 : 0.58)); },
    isLong: () => longOn,
  };
  for (const k in AN) flag[k] = false;

  // ════════════════════════════════════════════
  // ④ 계단 위 셔터 문 · 창고(형체 자리·안쪽 선반) · 선로 출입문
  // ════════════════════════════════════════════
  const SG = E.STAIRS_GATE;
  const sgPanel = add(solo('stairsGate', () => {
    face('nz', [SG.x0, -SG.h, SG.z - 0.05], [SG.x1, 0, SG.z - 0.05], Fz('shutter', 'paid'));
    face('pz', [SG.x0, -SG.h, SG.z + 0.05], [SG.x1, 0, SG.z + 0.05], Fz('shutter', 'stairs'));
  }, { occl: true }));
  sgPanel.position.y = SG.h;
  const sgBar = add(solo('stairsGateBar', () => box(SG.x0, -0.09, SG.z - 0.07, SG.x1, 0.012, SG.z + 0.07, Fz('darkMetal', 'paid'))));
  const sgHit = hitBox('door:stairsGate', '셔터 문', (SG.x0 + SG.x1) / 2, 1.2, SG.z, SG.x1 - SG.x0, 2.4, 0.4);
  interact(sgPanel, 'door:stairsGate', '셔터 문'); sgHit.userData.interact = sgPanel.userData.interact;
  const sg = { f: 0, target: 0, locked: false };
  const sgSet = f => { sg.f = clamp(f, 0, 1); sgPanel.scale.y = Math.max(0.015, 1 - sg.f); sgBar.position.y = SG.h * sg.f; };
  sgSet(0);
  dynamicCols.push(() => sg.f >= SG.passAt ? null : seg(SG.x0, SG.z, SG.x1, SG.z, 0.09));
  upd.push(dt => { if (sg.f !== sg.target) sgSet(approach(sg.f, sg.target, dt * 0.8)); });
  doors.stairsGate = {
    id: 'stairsGate', pos: { x: (SG.x0 + SG.x1) / 2, z: SG.z }, w: SG.x1 - SG.x0, mesh: sgPanel, inside: 'stairs',
    open() { if (sg.locked) return false; sg.target = 1; return true; },
    close() { sg.target = 0; return true; },
    isOpen: () => sg.target > 0,
    toggle(loud) { return sg.target > 0 ? doors.stairsGate.close(loud) : doors.stairsGate.open(loud); },
    setOpen(f) { sg.target = clamp(+f || 0, 0, 1); },
    lock(b) { sg.locked = !!b; }, isLocked: () => sg.locked,
    progress: () => sg.f, passable: () => sg.f >= SG.passAt,
  };
  // 선로 출입문(승강장 동쪽 끝 벽 x 40 통로): 철망 여닫이 + 틀 + '관계자외 출입금지'
  const TG = E.TRACK_GATE;
  const trackGate = makeDoor('trackGate', { hinge: TG.hinge, along: TG.along, len: TG.len, swing: TG.swing, open: TG.open, inside: 'tunnel', tex: ['meshGate', 'meshGate'], h: TG.h, thin: TG.thin });
  const tgFrame = solo('trackGateFrame', () => {
    const M = Fz('darkMetal', 'platform'), t = TG.thin / 2 + 0.008, L = TG.len;
    for (const [a, b] of [[0.01, 0.06], [L - 0.06, L - 0.01], [L / 2 - 0.025, L / 2 + 0.025]]) box(a, 0, -t, b, TG.h - 0.02, t, M);
    for (const [y0, y1] of [[0, 0.05], [TG.h - 0.07, TG.h - 0.02], [0.95, 0.99]]) box(0.01, y0, -t, L - 0.01, y1, t, M);
    for (const k of ['pz', 'nz']) plate(k, L * 0.27, 1.32, k === 'pz' ? t + 0.002 : -t - 0.002, 0.52, 0.16, Fz(plateTex('noEntry', '관계자외 출입금지', { bg: '#e6e2d4', fg: '#a8281f', w: 64 }), 'platform'));
  }, { zone: ['platform', 0] });
  trackGate.mesh.add(tgFrame); tgFrame.traverse(o => { o.userData.interact = trackGate.mesh.userData.interact; });
  plate('nx', 39.985, -3.1, (TG.hinge[1] + TG.hinge[1] + TG.len) / 2, 1.0, 0.3, Fz(plateTex('trackGate', '선로 출입문'), 'platform'));
  // 창고: 휴게실 틈 막기(상자) · 안쪽 선반(열쇠 자리) · 형체 자리 충돌
  const SO = E.STORAGE;
  { const zn = 'storage', y = -6, CB = Fz('cardboard', zn), GB = SO.gapBlock;
    for (const [z0, z1, h0, h1] of [[GB.z0 + 0.02, 19.6, 0, 0.58], [19.6, GB.z1 - 0.02, 0, 0.64], [GB.z0 + 0.06, 19.56, 0.58, 1.08], [19.64, GB.z1 - 0.06, 0.64, 1.15], [19.2, 20.0, 1.08, GB.h]])
      box(GB.x0 + 0.02, y + h0, z0, GB.x1 - 0.02, y + h1, z1, { all: CB, bot: null });
    colliders.push({ x0: GB.x0, z0: GB.z0, x1: GB.x1, z1: GB.z1 });
    const SH = SO.shelf, M = Fz('metal', zn), DK = Fz('darkMetal', zn);
    for (const x of [SH.x0, SH.x1 - 0.05]) for (const z of [SH.z0, SH.z1 - 0.05]) box(x, y, z, x + 0.05, y + SH.h, z + 0.05, M, { occl: false });
    for (const yy of [0.1, 0.75, 1.4, SH.h - 0.04]) box(SH.x0, y + yy, SH.z0, SH.x1, y + yy + 0.04, SH.z1, { top: DK, side: M, bot: DK }, { occl: false });
    for (const [x0, x1, yy, hh] of [[SH.x0 + 0.08, SH.x0 + 0.6, 0.14, 0.42], [SH.x0 + 0.7, SH.x0 + 1.2, 0.14, 0.32], [SH.x0 + 1.25, SH.x1 - 0.08, 0.14, 0.5], [SH.x0 + 0.1, SH.x0 + 0.55, 0.79, 0.3], [SH.x0 + 0.1, SH.x0 + 0.7, 1.44, 0.28], [SH.x0 + 1.1, SH.x1 - 0.1, 1.44, 0.3]])
      box(x0, y + yy, SH.z0 + 0.05, x1, y + yy + hh, SH.z1 - 0.05, { all: CB, bot: null });
    colliders.push({ x0: SH.x0, z0: SH.z0, x1: SH.x1, z1: SH.z1 });
    for (const [x, z] of SO.slots) colliders.push({ x0: x - 0.22, z0: z - 0.22, x1: x + 0.22, z1: z + 0.22 });
  }
  const laneMid = SO.lane.slice(0, -1).map((p, i) => [(p[0] + SO.lane[i + 1][0]) / 2, (p[1] + SO.lane[i + 1][1]) / 2]);
  const storage = {
    slots: SO.slots.map(([x, z]) => { let best = laneMid[0], bd = 1e9; for (const m of laneMid) { const d = Math.hypot(m[0] - x, m[1] - z); if (d < bd) { bd = d; best = m; } } return { x, z, yaw: E.yawTo(best[0] - x, best[1] - z) }; }),
    shelf: { pos: P3(SO.shelf.key), x0: SO.shelf.x0, x1: SO.shelf.x1, z0: SO.shelf.z0, z1: SO.shelf.z1 },
    lane: SO.lane.map(p => p.slice()),
  };

  // ════════════════════════════════════════════
  // ⑥ 빈터역 공사 리프트(뒷벽 구멍 뒤 승강로) · 제어반 · 공사 일지
  // ════════════════════════════════════════════
  const HO = E.HOIST, hcx = (HO.x0 + HO.x1) / 2, TOP = HO.y0 + HO.H, RC = 'rawConcrete';
  { const zn = 'binteo', R = Fz(RC, zn, { yb: HO.y0 });
    face('px', [HO.x0, HO.y0 - 0.25, HO.z0], [HO.x0, TOP + 2.8, 25.8], R); face('nx', [HO.x1, HO.y0 - 0.25, HO.z0], [HO.x1, TOP + 2.8, 25.8], R);
    face('pz', [HO.x0, HO.y0 - 0.25, HO.z0], [HO.x1, TOP + 2.8, HO.z0], R);
    face('nz', [HO.x0, HO.y0 + HO.gateH, 25.8], [HO.x1, TOP, 25.8], R); face('nz', [HO.x0, TOP + 2.4, 25.8], [HO.x1, TOP + 2.8, 25.8], R);
    face('ny', [HO.x0, HO.y0 + HO.gateH, 25.8], [HO.x1, HO.y0 + HO.gateH, 26.0], R);
    face('ny', [HO.x0, TOP + 2.8, HO.z0], [HO.x1, TOP + 2.8, 25.8], R);
    box(HO.x0, HO.y0 - 0.25, HO.z0, HO.x1, HO.y0 - 0.25, 25.85, { top: Fz('rubble', zn) });
    box(HO.x0, HO.y0 - 0.25, 25.85, HO.x1, HO.y0, 26.0, { top: Fz('darkMetal', zn), pz: Fz('hazard', zn), nz: Fz('darkMetal', zn) });   // 문턱
    for (const x of [hcx - 0.8, hcx + 0.8]) box(x - 0.04, HO.y0 - 0.25, HO.z0, x + 0.04, TOP + 2.8, HO.z0 + 0.08, Fz('metal', zn), { occl: false });   // 안내 레일
    for (const [y, lab] of [[HO.y0 + 1.25, 'B2 승강장'], [HO.y0 + 3.0 + 1.25, 'B1'], [TOP + 1.25, '1F']]) plate('px', HO.x0 + 0.004, y, 24.0, 0.48, 0.14, Fz(plateTex('hoist:' + lab, lab, { bg: '#d8b13a', fg: '#1c1b18', w: 48 }), zn));
    // 위(땅): 승강로 앞쪽이 밖으로 열림 — 바닥·옆벽·낮은 담·가로등
    box(HO.x0, TOP, 25.8, HO.x1, TOP, 28.6, { top: Fz('screed', zn) });
    face('px', [HO.x0, TOP, 25.8], [HO.x0, TOP + 2.4, 28.6], Fz('outWall', zn)); face('nx', [HO.x1, TOP, 25.8], [HO.x1, TOP + 2.4, 28.6], Fz('outWall', zn));
    face('nz', [HO.x0, TOP, 28.6], [HO.x1, TOP + 1.1, 28.6], Fz('hazard', zn));
    box(hcx + 0.9, TOP, 28.3, hcx + 0.98, TOP + 3.0, 28.38, Fz('darkMetal', zn), { occl: false });
    plate('ny', hcx + 0.9, TOP + 3.0, 28.1, 0.3, 0.16, { t: 'streetLamp', basic: true }); halo('ny', hcx + 0.9, TOP + 2.98, 28.1, 2.6, 2.6, 0xffa040, 0.55); halo('nz', hcx, TOP + 1.2, 28.58, 3.2, 2.4, 0xff9a40, 0.25);
    colliders.push({ x0: HO.x0 - 0.2, z0: HO.z0 - 0.2, x1: HO.x0, z1: 26.0 }, { x0: HO.x1, z0: HO.z0 - 0.2, x1: HO.x1 + 0.2, z1: 26.0 }, { x0: HO.x0, z0: HO.z0 - 0.2, x1: HO.x1, z1: HO.z0 });
  }
  // 바구니(움직임): 바닥 판 · 기둥 · 철망 세 면 · 지붕 · 작은 등. 로컬 y 0 = 바구니 바닥 윗면
  const CX0 = HO.x0 + 0.1, CX1 = HO.x1 - 0.1, CZ0 = HO.z0 + 0.1, CZ1 = 25.84, CH2 = 2.32;
  const cage = add(solo('hoistCage', () => {
    const zn = 'binteo', M = Fz('metal', zn), D = Fz('darkMetal', zn), MG = Fz('meshGate', zn);
    box(CX0, -0.22, CZ0, CX1, 0, CZ1, { top: M, side: Fz('hazard', zn), bot: D });
    for (const x of [CX0, CX1 - 0.06]) for (const z of [CZ0, CZ1 - 0.06]) box(x, 0, z, x + 0.06, CH2, z + 0.06, D);
    for (const [x0, z0, x1, z1] of [[CX0, CZ0, CX1, CZ0 + 0.06], [CX0, CZ1 - 0.06, CX1, CZ1], [CX0, CZ0, CX0 + 0.06, CZ1], [CX1 - 0.06, CZ0, CX1, CZ1]]) { box(x0, CH2 - 0.06, z0, x1, CH2, z1, D); box(x0, 1.0, z0, x1, 1.05, z1, D); }
    for (const k of ['pz', 'nz']) face(k, [CX0 + 0.06, 0.02, CZ0 + 0.03], [CX1 - 0.06, CH2 - 0.06, CZ0 + 0.03], MG);
    for (const k of ['px', 'nx']) { face(k, [CX0 + 0.03, 0.02, CZ0 + 0.06], [CX0 + 0.03, CH2 - 0.06, CZ1 - 0.06], MG); face(k, [CX1 - 0.03, 0.02, CZ0 + 0.06], [CX1 - 0.03, CH2 - 0.06, CZ1 - 0.06], MG); }
    for (const k of ['py', 'ny']) face(k, [CX0 + 0.06, CH2 - 0.03, CZ0 + 0.06], [CX1 - 0.06, CH2 - 0.03, CZ1 - 0.06], MG);
    box(CX1 - 0.32, 0.95, CZ0 + 0.07, CX1 - 0.08, 1.3, CZ0 + 0.2, { pz: Fz('hoistPanel', zn), side: D });
    box(hcx - 0.1, CH2 - 0.12, (CZ0 + CZ1) / 2 - 0.06, hcx + 0.1, CH2 - 0.06, (CZ0 + CZ1) / 2 + 0.06, { bot: { t: 'lampRun', glow: 0.9 }, side: D });
    halo('ny', hcx, CH2 - 0.13, (CZ0 + CZ1) / 2, 1.2, 1.2, 0xffd9a0, 0.35);
  }, { zone: ['binteo', 0] }));
  // 승강장 쪽 문(철망 미닫이): 바구니가 도착하면 동쪽 벽 속으로 밀려 열림
  const GH2 = HO.gateH - 0.08;
  const hGate = add(solo('hoistGate', () => {
    const zn = 'binteo', D = Fz('darkMetal', zn), MG = Fz('meshGate', zn), z = 25.92;
    for (const k of ['pz', 'nz']) face(k, [HO.x0 + 0.05, HO.y0 + 0.05, z], [HO.x1 - 0.05, HO.y0 + GH2 - 0.05, z], MG);
    for (const [x0, x1] of [[HO.x0, HO.x0 + 0.05], [HO.x1 - 0.05, HO.x1], [hcx - 0.025, hcx + 0.025]]) box(x0, HO.y0, z - 0.02, x1, HO.y0 + GH2, z + 0.02, D);
    for (const [y0, y1] of [[0, 0.05], [GH2 - 0.05, GH2], [1.05, 1.1]]) box(HO.x0, HO.y0 + y0, z - 0.02, HO.x1, HO.y0 + y1, z + 0.02, D);
    plate('pz', hcx - 0.7, HO.y0 + 1.5, z + 0.025, 0.6, 0.18, Fz(plateTex('hoistWarn', '탑승 금지', { bg: '#e6e2d4', fg: '#a8281f' }), zn));
  }, { zone: ['binteo', 0] }));
  // 제어반(숫자판) · 공사 일지 판
  const HP = HO.panel;
  const hPanel = add(solo('hoistPanel', () => {
    const zn = 'binteo';
    box(HP.x0, HP.y0, 26.0, HP.x1, HP.y1, 26.13, { pz: Fz('hoistPanel', zn), side: Fz('darkMetal', zn), top: Fz('darkMetal', zn), bot: Fz('darkMetal', zn) });
    box((HP.x0 + HP.x1) / 2 - 0.025, HP.y1, 26.0, (HP.x0 + HP.x1) / 2 + 0.025, -2.2, 26.05, Fz('darkMetal', zn), { occl: false });   // 전선관
  }, { zone: ['binteo', 0] }));
  hitIn(hPanel, (HP.x0 + HP.x1) / 2, (HP.y0 + HP.y1) / 2, 26.1, HP.x1 - HP.x0 + 0.12, HP.y1 - HP.y0 + 0.12, 0.25);
  interact(hPanel, 'keypad:hoist', '리프트 제어반');
  keypads.hoist = { id: 'keypad:hoist', mesh: hPanel, pos: { x: (HP.x0 + HP.x1) / 2, y: (HP.y0 + HP.y1) / 2, z: 26.18 } };
  const LB = E.LOG_BOARD;
  const logG = add(solo('constructionLog', () => {
    box(LB.x0 - 0.03, LB.y0 - 0.03, 26.0, LB.x1 + 0.03, LB.y1 + 0.03, 26.02, Fz('darkMetal', 'binteo'));
    plate('pz', (LB.x0 + LB.x1) / 2, (LB.y0 + LB.y1) / 2, 26.024, LB.x1 - LB.x0, LB.y1 - LB.y0, Fz('constructionLog', 'binteo'));
  }, { zone: ['binteo', 0] }));
  hitIn(logG, (LB.x0 + LB.x1) / 2, (LB.y0 + LB.y1) / 2, 26.06, LB.x1 - LB.x0 + 0.1, LB.y1 - LB.y0 + 0.1, 0.12);
  interact(logG, 'constructionLog', '공사 일지');
  let logDate = '';
  const constructionLog = { id: 'constructionLog', mesh: logG, pos: { x: (LB.x0 + LB.x1) / 2, y: (LB.y0 + LB.y1) / 2, z: 26.05 }, setDate(d) { logDate = String(d || ''); setLiveTex('constructionLog', logDate); }, date: () => logDate };
  // 바구니 상태: f = 도착(0 위 → 1 승강장, rig가 모터 15초 동안 올림), u = 타고 올라감(0 → 1). 문은 도착해 있고 안 올라갈 때만 열림
  const hs = { f: 0, u: 0, gate: 0 };
  const cageY = () => hs.u > 0 ? HO.y0 + HO.H * hs.u : HO.y0 + HO.H * (1 - hs.f);
  addFloor({ x0: HO.x0, x1: HO.x1, z0: HO.z0, z1: 25.99, y: (x, z, nav) => nav ? HO.y0 : cageY() });
  dynamicCols.push(() => hs.gate > 0.9 ? null : seg(HO.x0 + (HO.x1 - HO.x0) * hs.gate, 25.93, HO.x1, 25.93, 0.06));
  const hoistPose = () => { cage.position.y = cageY(); hGate.position.x = (HO.x1 - HO.x0 - 0.05) * hs.gate; };
  upd.push(dt => { const tgt = hs.f >= 0.999 && hs.u <= 0.001 ? 1 : 0; if (hs.gate !== tgt) hs.gate = approach(hs.gate, tgt, dt / 0.9); hoistPose(); });
  const exitZone = { x0: CX0 + 0.2, x1: CX1 - 0.2, z0: CZ0 + 0.2, z1: CZ1 - 0.45 };
  const hoist = {
    mesh: cage, cage, gate: hGate, pos: { x: hcx, y: HO.y0 + 1.2, z: 26.0 },
    set(f) { hs.f = clamp(+f || 0, 0, 1); if (hs.f < 1) hs.u = 0; hoistPose(); },
    get: () => hs.f,
    ride(u) { if (hs.f < 0.999) return false; hs.u = clamp(+u || 0, 0, 1); hoistPose(); return true; },
    riding: () => hs.u,
    get passable() { return hs.gate > 0.9; }, isPassable: () => hs.gate > 0.9,
    keypad: keypads.hoist, exitZone, cageY, top: TOP,
    inside: (x, z) => x >= HO.x0 && x <= HO.x1 && z >= HO.z0 && z <= 25.99,
  };

  // ════════════════════════════════════════════
  // 잠금 · 깨는 자리 · hunt 자리 고치기
  // ════════════════════════════════════════════
  // door: 문 API(world.doors[id]). 역무실 문은 hunt가 지도 끝에서 doors.officeDoor로 감싸므로 그 전엔 1장 문(st.officeDoor) 그대로
  const lockOf = (id, getDoor, iid) => ({
    id, interact: iid,
    get door() { return getDoor(); },
    get locked() { return getDoor().isLocked(); }, isLocked: () => getDoor().isLocked(),
    setLocked(b) { const d = getDoor(); d.lock(!!b); if (b && d.isOpen()) d.close(); },
  });
  const locks = {
    officeDoor: lockOf('officeDoor', () => doors.officeDoor || st.officeDoor, 'officeDoor'),
    loopDoor: lockOf('loopDoor', () => loopDoor, 'door:loopDoor'),
    stairsGate: lockOf('stairsGate', () => doors.stairsGate, 'door:stairsGate'),
    trackGate: lockOf('trackGate', () => trackGate, 'door:trackGate'),
  };
  for (const k in locks) locks[k].setLocked(true);
  const W = E.WAKE;
  const wakePoints = {
    office: P3(W.office),
    restroom: Object.assign(P3(W.restroomA), { A: P3(W.restroomA), B: P3(W.restroomB) }),
    loop: farEnd,
    storage: Object.assign({ x: storage.slots[2].x, y: -6, z: storage.slots[2].z }, { slots: storage.slots }),
    tunnel: P3(W.tunnel),
    binteo: P3(W.binteo),
  };
  const tunnelCall = { callAt: E.TUNNEL_CALL.callAt, from: Object.assign({}, E.TUNNEL_CALL.from), to: Object.assign({}, E.TUNNEL_CALL.to), niche: Object.assign({}, E.TUNNEL_CALL.niche) };
  const mv = (id, pos) => E.MOVE_SPOTS[id] || pos;
  const itemSpots = H.ITEM_SPOTS.filter(s => !E.DROP_ITEM_SPOTS.includes(s.id)).map(s => ({ id: s.id, region: s.region, far: s.far, b2: s.b2, pos: P3(s.pos) }));
  const throwSpots = H.THROW_SPOTS.map(s => { const p = mv(s.id, s.pos); return { id: s.id, region: E.regionOf(p[0], p[2]), pos: P3(p) }; });
  const scrapSpots = H.SCRAP_SPOTS.map(s => ({ id: s.id, region: s.region, pos: P3(mv(s.id, s.pos)) }));

  // 처음 상태
  fusePanel.setFuse(false); phone.reset(); hoist.set(0); loop.sign.set(0); constructionLog.setDate('11.27'); clockPose();

  return {
    fixtures: loopFixtures,
    afterFinish() {
      // 늘어난 토막 형광등을 그 묶음으로(같이 보였다 숨김)
      for (const n of ['tubes:loop:loopExt', 'fixtures:loop:loopExt']) { const o = root.getObjectByName(n); if (o) extG.add(o); }
    },
    update(dt) { for (const f of upd) f(dt); },
    api: {
      escape: true,
      anchors: kit.anchorsOf(E.ANCHORS),
      locks, keypads, phone, coatStand, monitorFlash, fusePanel, stallTanks, handDryer, shutterGhost,
      loop, storage, tunnelCall, hoist, constructionLog, wakePoints,
      itemSpots, throwSpots, scrapSpots,
      exitZone,
    },
  };
}
