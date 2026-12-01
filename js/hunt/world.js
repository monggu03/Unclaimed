// 인수인계 / Unclaimed — 「막차 이후」(hunt) 지도 (World 담당). chapter.buildWorld(js/hunt/index.js)
// 막차 끊긴 솔고개역(1장 역을 js/ch1/station.js buildStation·buildPlatformBlock으로 다시 짓고 조금 바꿈) + 지하 2층 방 셋 +
// 동쪽 터널(145m, 대피소 넷, 멈춘 보선 작업차) + 공사 중 폐역 '빈터역'. 좌표는 전부 js/hunt/layout.js.
// 기획: docs/HUNT.md §2·§7. 평면 지도(어떤 (x,z)에도 바닥 한 층) → nav.js가 navFree·floorAt으로 2D 격자를 만듦.
//
// world = SPEC 기본 계약(floorAt·moveCircle·isFree·occluders·zones·anchors·interactables·update·monitorMesh·setClock) +
//   navFree(x,z,r) · regionOf(x,z) · doors · hideSpots · itemSpots · throwSpots · noteSpots · scrapSpots ·
//   exitPanel · shutter · paPanel · speakers · lair · exitZone  (+ bounds · floors · zoneAt · officeDoor · emergencyGate · chain)
//
// 조명: 실시간 라이트 8개 한도 = 손전등 1 + 구역 라이트 5(office·concourse·paid·platform·binteo) + 셔터 경광등 1 → 7개(1개는 장·인물 몫으로 남김).
//   나머지 구역(gates·stairs·dorm·restroom·machine·lounge·storage·tunnel)은 형광등 관 + 재질 채움만. 터널 비상등은 관 + 번짐 판(라이트 아님).
//   라이트는 벽을 못 막으므로 재질마다 '방 상자' 덧대기(roomClip): 라이트마다 비추는 상자 밖이면 그 라이트를 안 받음
//   (역무실 불이 숙직실 벽 너머로, 승강장 불이 창고 안으로 새지 않게).
import * as THREE from 'three';
import { createKit } from '../worldkit.js';
import { buildStation, buildPlatformBlock, platformFixtures, stairProfile, zoneOf as zoneOf1, EM } from '../ch1/station.js';
import { GATES } from '../ch1/data.js';
import { PALETTE } from '../const.js';
import { plateTex, stationSignTex } from '../textures.js';
import * as L from './layout.js';

export const ZONE_NAMES = ['office', 'concourse', 'gates', 'paid', 'stairs', 'platform', 'dorm', 'restroom', 'machine', 'lounge', 'storage', 'tunnel', 'binteo'];
const CH = L.CEIL, B2C = L.B2_CEIL, PT = L.PLAT_CEIL, TY = L.TRACK_Y, TC = L.TUN.ceil;
const SPLIT_X = [0, 18.5, 182], SPLIT_Z = [6.5, 9.5];
const WT = 'wallTile', PL = 'plaster', RC = 'rawConcrete';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
// 정적 면 버킷을 자리로 나눔(worldkit chunk): 터널은 24m 토막, 서쪽 터널, 지하 2층 방·승강장, 지하 1층 동·서. 화면 밖 토막은 그리지 않음
function chunk(x, y, z) {
  if (x > 40.02 && x < 182) return 't' + Math.min(5, Math.floor((x - 40) / 24));
  if (x < -0.02) return 'w';
  if (x >= 182) return x < 206 ? 'b0' : 'b1';
  if (x > 13.7 && x < 18.3 && z > 16.05 && z < 25.95) return 's';
  if (y < -1) return z < 25.81 ? (x < 13.5 ? 'rm' : 'rl') : 'p';   // 뒷벽 두께(문설주·인방 밑면)는 승강장 쪽
  return x < 18.5 ? 'a' : 'c';
}
// 자리별 보이는 자리(PVS): 카메라가 있는 자리 → 늘 그릴 자리. 벽 너머(지하 1층 ↔ 지하 2층 방 ↔ 터널 깊은 곳)는 안 그림.
// 자리: a·c = 지하 1층 서·동, s = 계단, p = 솔고개 승강장(+선로), rm = 기계실, rl = 휴게실·창고, w = 서쪽 터널·통로, t0..t5 = 동쪽 터널 24m 토막, b0·b1 = 빈터역
// 문으로만 이어진 곳은 world가 문 상태를 보고 더함(pvsExtra). 안개(exp2 0.068)로 25m 너머는 거의 검정이라 터널은 이웃 토막까지만
const PVS = {
  a: 'a c s', c: 'a c s', s: 'a c s p w t0', p: 's p w t0 t1', rm: 'rm', rl: 'rl', w: 's p w t0',
  t0: 's p w t0 t1 t2', t1: 'p s w t0 t1 t2', t2: 't1 t2 t3', t3: 't2 t3 t4', t4: 't3 t4 t5 b0', t5: 't4 t5 b0 b1',
  b0: 't4 t5 b0 b1', b1: 't5 b0 b1',
};
const PVS_SETS = Object.fromEntries(Object.entries(PVS).map(([k, v]) => [k, new Set(v.split(' '))]));

// 면 가운데 → (구역, 반쪽). 지하 1층은 1장 zoneOf(+ 숙직실·화장실·바깥), 그 아래는 여기서
export function zoneOf(x, y, z) {
  if (y > -1) {
    if (x > 30.1 && z < 8.2) return ['concourse', 1];          // 셔터 밖 계단(채움 없는 재질만 씀)
    if (x < 6.95 && z > 6.1 && z < 16.5) return ['dorm', 0];
    if (x > 24.1 && z > 12.1 && z < 16.6) return ['restroom', 0];
    return zoneOf1(x, y, z);
  }
  if (x > 182) return ['binteo', 0];
  if (x > 40.02 || x < -0.02) return ['tunnel', 0];
  if (x > 13.5 && x < 18.5 && z > 16.05 && z < 25.95) return (y < -4.4 && z > 25.4) ? ['platform', 0] : ['stairs', 0];
  if (z > 17.5 && z < 25.95) {
    if (x < 13.5) return ['machine', 0];
    if (x > 18.5 && x < 29.25) return ['lounge', 0];
    if (x >= 29.25 && x < 39.5) return ['storage', 0];
  }
  return ['platform', 0];
}
// 구역 라이트: [위치, 세기, 거리, 감쇠, 채움] (null 위치 = 라이트 없이 채움만)
const LIGHTS = {
  office: [[3.6, 2.3, 3.0], 5.5, 8, 1.2, 0.20],
  concourse: [[19.5, 2.3, 3.8], 9, 12.5, 1.0, 0.17],
  gates: [null, 0, 0, 0, 0.17],
  paid: [[15.5, 2.3, 12.8], 7, 10, 1.0, 0.16],
  stairs: [null, 0, 0, 0, 0.16],
  platform: [[20.0, -2.7, 29.0], 10, 22, 1.0, 0.19],
  dorm: [null, 0, 0, 0, 0.22],
  restroom: [null, 0, 0, 0, 0.24],
  machine: [null, 0, 0, 0, 0.2],
  lounge: [null, 0, 0, 0, 0.24],
  storage: [null, 0, 0, 0, 0.2],
  tunnel: [null, 0, 0, 0, 0.07],
  binteo: [[207.0, -3.0, 29.5], 8, 20, 1.0, 0.13],
};
// 라이트가 비추는 상자(roomClip): 라이트 이름 → [[min, max], [min, max]?] (상자 밖 0.5m에 걸쳐 사라짐)
const CLIP = {
  office: [[[-0.3, -0.5, -0.3], [6.92, 3.6, 6.02]]],
  concourse: [[[6.98, -0.5, -0.3], [30.02, 3.6, 8.05]], [[24.9, -0.5, 7.9], [29.1, 3.6, 12.02]]],
  paid: [[[6.98, -0.5, 7.95], [24.02, 3.6, 16.1]], [[13.9, -3.4, 16.0], [18.1, 3.6, 21.6]]],
  platform: [[[-0.1, -7.6, 25.97], [40.1, -2.0, 36.1]], [[13.9, -6.4, 21.0], [18.1, -2.0, 26.0]]],
  binteo: [[[182.2, -7.6, 25.97], [230.1, -2.0, 36.8]]],
  beacon: [[[17.0, -0.5, -0.3], [30.02, 3.6, 8.05]], [[29.9, -0.5, 0.9], [40.0, 8.0, 7.1]]],
};
const BEACON = { pos: [29.88, 2.72, 7.42], color: 0xff5a1e, I: 6, dist: 14 };

// hunt 지도. 다른 모드(escape)는 buildHuntWorld(scene, X)로 같은 지도에 더 얹음 — X 없이 부르면 hunt 그대로(해시 비교로 확인)
export function buildWorld(scene) { return buildHuntWorld(scene); }
// X(전부 선택) = { zones: [더할 구역], zoneOf(x,y,z) → [구역, 반쪽] | null(먼저 봄), chunk(x,y,z) → 자리 | null, pvs: { 자리: '보이는 자리 …' },
//   lights: { 구역: [위치|null, 세기, 거리, 감쇠, 채움] }, clip: { 구역: [[min,max]…] }, station: buildStation에 더할 o,
//   storage: 'escape'(창고 선반·드럼·통을 비움), stalls: 'walkIn'(칸 안으로 들어감: 칸막이만 충돌, 물탱크는 장이), binteoBackGaps: [[x0, x1, h]](빈터 뒷벽 구멍),
//   navBounds, regionOf, build(ctx) → ext = { api, update(dt), fixtures(fx), afterFinish(), pvsSkip: [물체], pvsExtra(cell, x, z, out) } }
export function buildHuntWorld(scene, X = {}) {
  const zOf = X.zoneOf ? (x, y, z) => X.zoneOf(x, y, z) || zoneOf(x, y, z) : zoneOf;
  const chk = X.chunk ? (x, y, z) => X.chunk(x, y, z) || chunk(x, y, z) : chunk;
  const PVSS = X.pvs ? Object.assign({}, PVS_SETS, Object.fromEntries(Object.entries(X.pvs).map(([k, v]) => [k, new Set(v.split(' '))]))) : PVS_SETS;
  const extraFloors = [];                                                     // 다른 모드가 더한 바닥(먼저 봄): { x0,x1,z0,z1, y: 숫자 | (x, z, nav) → 높이|null }
  const kit = createKit(scene, { zones: X.zones ? [...ZONE_NAMES, ...X.zones] : ZONE_NAMES, zoneOf: zOf, splitX: SPLIT_X, splitZ: SPLIT_Z, em: { fill: EM.fill, k: EM.k }, chunk: chk });
  const { root, Z, zmat, face, box, wall, plate, quad, solo, interact, hitBox, halo, occluders, colliders, dynamicCols, interactables, seg, updateZones } = kit;
  const Fz = (t, zone, o) => Object.assign({ t, zone, part: 0 }, o || {});   // 구역을 정해 둔 면
  const sh = { f: 0, beacon: false, bt: 0 };                                  // 셔터 상태(floorAt이 처음부터 봄)
  const stairY = stairProfile(L.STAIRS);

  // ════════════════════════════════════════════
  // 1. 지하 1층: 1장 솔고개역(buildStation) + 숙직실 문 자리·셔터·화장실 입구·뜯은 개찰구·열린 비상게이트
  // ════════════════════════════════════════════
  const st = buildStation(kit, Object.assign({
    dormDoor: Object.assign({ wall: PL }, L.DORM_DOOR), lockers: false, shutter: 'moving',
    toiletOpen: Object.assign({ wall: 'tileWhite' }, L.TOILET_OPEN), gateGone: L.GATE_GONE, gateFixed: true,
    noInteract: ['clipboard', 'journal', 'radio', 'gateButton'],
  }, X.station));

  // ════════════════════════════════════════════
  // 2. 승강장 블록(계단 끝까지 걸음, 체인은 바닥에) — 뒷벽에 지하 2층 문 셋, 양 끝 벽에 통로
  // ════════════════════════════════════════════
  const block = buildPlatformBlock(kit, {
    walkable: true, chain: 'fallen', topShutter: false, tunnels: false, trackX: [-20, 40], risersBoth: true, stairs: L.STAIRS,
    backDoors: L.BACK_DOORS, endGaps: { 0: [30.2, 32, 2.8], 40: [30.3, 32, 2.8] },
  });
  colliders.push(...block.cols);
  // 뒷벽(z 25.8..26) 충돌: 문 자리·계단 입구 빼고
  { let spans = [[0, 14], [18, 40]]; for (const [a, b] of L.BACK_DOORS) spans = spans.flatMap(([p, q]) => b <= p || a >= q ? [[p, q]] : [[p, a], [b, q]].filter(([u, v]) => v - u > 1e-3));
    for (const [a, b] of spans) colliders.push({ x0: a, z0: 25.8, x1: b, z1: 26.0 }); }
  // 양 끝 벽 충돌(통로 자리 빼고)
  colliders.push({ x0: -0.2, z0: 26, x1: 0, z1: 30.2 }, { x0: 40, z0: 26, x1: 40.2, z1: 30.3 });

  // ── 공용: 방 껍데기(바닥·천장·안쪽 벽 + 충돌 + 문 자리 옆면·인방) ──
  // r = { x0,x1,z0,z1, y, top, floor, ceil, wall, zone, sides: { s|n|w|e: { gaps: [[a,b,h]], t: 두께, skip, face: 텍스처 } } }
  function roomShell(r) {
    const { x0, x1, z0, z1, y, top } = r, zn = r.zone, W = s => Fz((r.sides && r.sides[s] && r.sides[s].face) || r.wall, zn, { yb: y });
    if (r.floor) box(x0, y, z0, x1, y, z1, { top: Fz(r.floor, zn) });
    if (r.ceil) box(x0, top, z0, x1, top, z1, { bot: Fz(r.ceil, zn) });
    for (const s of ['s', 'n', 'w', 'e']) {
      const o = (r.sides && r.sides[s]) || {};
      if (o.skip) continue;
      const T = o.t || 0.2, gaps = o.gaps || [];
      const alongX = s === 's' || s === 'n';
      const a0 = alongX ? x0 - 0.2 : z0, a1 = alongX ? x1 + 0.2 : z1;
      let spans = [[a0, a1]];
      for (const [g0, g1] of gaps) spans = spans.flatMap(([p, q]) => g1 <= p || g0 >= q ? [[p, q]] : [[p, g0], [g1, q]].filter(([u, v]) => v - u > 1e-3));
      const fk = { s: 'pz', n: 'nz', w: 'px', e: 'nx' }[s];
      const c0 = { s: z0 - T, n: z1, w: x0 - T, e: x1 }[s], c1 = c0 + T;
      const mk = (p, q, ya, yb2, f, col) => alongX ? box(p, ya, c0, q, yb2, c1, f, { col }) : box(c0, ya, p, c1, yb2, q, f, { col });
      for (const [p, q] of spans) mk(p, q, y, top, { [fk]: W(s) }, !o.noCol);
      for (const [g0, g1, h] of gaps) {
        mk(g0, g1, y + h, top, { [fk]: W(s), bot: Fz('metal', zn) }, false);                    // 인방
        // 문 자리 옆면(벽 두께)
        if (alongX) { face('px', [g0, y, c0], [g0, y + h, c1], Fz('metal', zn)); face('nx', [g1, y, c0], [g1, y + h, c1], Fz('metal', zn)); }
        else { face('pz', [c0, y, g0], [c1, y + h, g0], Fz('metal', zn)); face('nz', [c0, y, g1], [c1, y + h, g1], Fz('metal', zn)); }
      }
    }
  }
  // 상자 하나에 구역 면(모든 면 같은 텍스처, 밑면 없음)
  const blk = (x0, y0, z0, x1, y1, z1, t, zn, o = {}) => box(x0, y0, z0, x1, y1, z1, { all: Fz(t, zn), bot: null, ...(o.f || {}) }, { col: !!o.col, occl: o.occl });

  // ── 공용: 여닫이 문 ──
  const doors = {}, doorList = [];
  const step = (cur, tgt, sp, dt) => { const d = tgt - cur; return Math.abs(d) < 1e-3 ? tgt : cur + d * Math.min(1, dt * sp); };
  function makeDoor(id, D) {
    const [hx, hz] = D.hinge, [ax, az] = D.along, len = D.len, h = D.h || L.DOOR_H, t = D.thin || 0.045, yb = D.y0 || 0;
    const th0 = Math.atan2(-az, ax), s = D.swing;
    const cx = hx + ax * len / 2, cz = hz + az * len / 2;
    const fy = floorAt(cx, cz) ?? 0;
    // 문짝 로컬 +z 쪽 = 월드 (sin th0, cos th0). 여는 쪽(방 안) = swing -1이면 +z, +1이면 -z
    const nx = Math.sin(th0), nz = Math.cos(th0);
    const zP = zOf(cx + nx * 0.4, fy + 1, cz + nz * 0.4)[0], zN = zOf(cx - nx * 0.4, fy + 1, cz - nz * 0.4)[0];
    const [tA, tB] = D.tex;
    const pivot = new THREE.Group(); pivot.name = 'doorPivot:' + id;
    pivot.position.set(hx, fy, hz); pivot.rotation.y = th0;
    const leaf = solo('door:' + id, () => {
      box(0.01, yb, -t / 2, len - 0.01, h - 0.02, t / 2, { pz: Fz(tA, zP), nz: Fz(tB, zN), side: Fz('deskSide', zP), top: Fz('deskSide', zP), bot: null });
      // 손잡이(양쪽)
      for (const zz of [t / 2 + 0.025, -t / 2 - 0.025]) box(len - 0.16, yb + 0.95 - (D.stall ? 0.1 : 0), zz - 0.012, len - 0.06, yb + 0.98 - (D.stall ? 0.1 : 0), zz + 0.012, Fz('metal', zz > 0 ? zP : zN));
    }, { zone: [zP, 0] });
    pivot.add(leaf); root.add(pivot);
    occluders.push(...leaf.children.filter(m => m.isMesh));
    interact(leaf, 'door:' + id, '문 열기/닫기');
    // 문간 판정 상자(열렸을 때만): 젖혀진 문짝 대신 빈 문간을 봐도 E가 뜨게
    const gap = hitBox('door:' + id, '문 열기/닫기', cx, fy + h / 2, cz, Math.abs(ax) * len + 0.25, h, Math.abs(az) * len + 0.25);
    gap.name = 'hit:doorGap:' + id; gap.userData.interact = leaf.userData.interact; gap.visible = false;
    const d = { id, ang: 0, target: 0, speed: 6, locked: false, len, hx, hz, th0, s, pivot, gap, max: D.open };
    dynamicCols.push(() => { if (d.target !== 0) return null; const a = th0 + s * d.ang; return seg(hx, hz, hx + Math.cos(a) * len, hz - Math.sin(a) * len, t / 2 + 0.01); });
    doorList.push(d);
    const api = {
      id, pos: { x: cx, z: cz }, w: len, mesh: leaf, inside: D.inside,
      open(loud) { if (d.locked) return false; d.target = d.max; d.speed = loud ? 16 : 6; return true; },
      close(loud) { d.target = 0; d.speed = loud ? 14 : 6; return true; },
      isOpen() { return d.target !== 0; },
      toggle(loud) { return d.target !== 0 ? api.close(loud) : api.open(loud); },
      setOpen(f) { d.target = d.max * clamp(+f || 0, 0, 1); d.speed = 7; },      // 칸 문 연출(숨을 때 rig가 0으로)
      lock(b) { d.locked = !!b; }, isLocked: () => d.locked,
      progress: () => d.max ? d.ang / d.max : 0,
    };
    doors[id] = api;
    return api;
  }

  // ── 공용: 숨는 사물함(문짝이 열리는 함). 로컬 틀: 앞면 z 0(문, -z로 열림), 깊이 +z, 폭 x -w/2..w/2 ──
  const lockerList = [];
  function makeLocker(H) {
    const S = H.locker, zn = zOf(H.at[0], (floorAt(H.at[0], H.at[1]) ?? 0) + 1, H.at[1])[0];
    const fy = floorAt(H.at[0], H.at[1]) ?? 0;
    const hgt = S.h || 1.85;
    let w, d, pos, rotY;
    if (S.face === 'nz') { w = S.x1 - S.x0; d = S.z1 - S.z0; pos = [(S.x0 + S.x1) / 2, fy, S.z0]; rotY = 0; }
    else if (S.face === 'px') { w = S.z1 - S.z0; d = S.x1 - S.x0; pos = [S.x1, fy, (S.z0 + S.z1) / 2]; rotY = -Math.PI / 2; }
    else { w = S.z1 - S.z0; d = S.x1 - S.x0; pos = [S.x0, fy, (S.z0 + S.z1) / 2]; rotY = Math.PI / 2; }
    const g = new THREE.Group(); g.name = 'locker:' + H.id; g.position.set(...pos); g.rotation.y = rotY;
    const hw = w / 2, e = 0.02;
    // 몸통: 바깥 옆·위 + 안쪽(숨은 시점에서 보이는 면) + 문틀
    const body = solo('lockerBody:' + H.id, () => {
      box(-hw, 0, 0, hw, hgt, d, { px: Fz('deskSide', zn), nx: Fz('deskSide', zn), top: Fz('deskSide', zn), bot: null, pz: null, nz: null });
      face('px', [-hw + e, 0.05, 0], [-hw + e, hgt - e, d - e], Fz('darkMetal', zn));
      face('nx', [hw - e, 0.05, 0], [hw - e, hgt - e, d - e], Fz('darkMetal', zn));
      face('nz', [-hw, 0.05, d - e], [hw, hgt - e, d - e], Fz('darkMetal', zn));
      face('ny', [-hw, hgt - e, 0], [hw, hgt - e, d], Fz('darkMetal', zn));
      box(-hw, 0, 0, hw, 0.05, d, { top: Fz('darkMetal', zn), nz: Fz('deskSide', zn), bot: null });
      box(-hw, hgt - 0.04, -0.01, hw, hgt, 0.01, Fz('deskSide', zn));
    }, { zone: [zn, 0], occl: true });
    g.add(body);
    // 문짝(경첩 쪽: 'both' = 두 짝)
    const hingeWorld = { x0: [S.x0, null], x1: [S.x1, null], z0: [null, S.z0], z1: [null, S.z1] };
    const leaves = [];
    const mkLeaf = (side, lw) => {   // side -1: 로컬 -hw 경첩(문짝은 +x로), +1: 로컬 +hw 경첩(문짝은 -x로)
      const p = new THREE.Group(); p.position.set(side * hw, 0, 0);
      const lf = solo('lockerDoor:' + H.id + side, () => {
        const a = side < 0 ? 0.005 : -lw + 0.005, b = side < 0 ? lw - 0.005 : -0.005;
        box(a, 0.06, -0.022, b, hgt - 0.05, 0, { nz: Fz('lockerVent', zn), pz: Fz('lockerVent', zn, { flipU: true }), side: Fz('deskSide', zn), top: Fz('deskSide', zn), bot: null });
        const hxl = side < 0 ? b - 0.06 : a + 0.04;
        box(hxl, hgt * 0.5, -0.04, hxl + 0.02, hgt * 0.5 + 0.12, -0.022, Fz('metal', zn));
      }, { zone: [zn, 0], occl: true });
      p.add(lf); g.add(p); leaves.push({ p, side });
      return lf;
    };
    let hingeSide;
    if (S.hinge === 'both') { mkLeaf(-1, hw); mkLeaf(1, hw); }
    else {
      // 경첩 월드 자리 → 로컬 x 부호
      const hw2 = hingeWorld[S.hinge], c = new THREE.Vector3(...pos);
      const wpt = new THREE.Vector3(hw2[0] ?? c.x, 0, hw2[1] ?? c.z).sub(c);
      const lx = wpt.x * Math.cos(rotY) - wpt.z * Math.sin(rotY);
      hingeSide = lx < 0 ? -1 : 1; mkLeaf(hingeSide, w);
    }
    root.add(g);
    // 잡기: 함 전체(문짝 포함)를 'hide:<id>' 하나로
    interact(g, 'hide:' + H.id, '숨기');
    const st0 = { f: 0, target: 0, leaves };
    lockerList.push(st0);
    return { setOpen(f) { st0.target = clamp(+f || 0, 0, 1); }, isOpen: () => st0.target > 0, mesh: g, progress: () => st0.f };
  }

  // ════════════════════════════════════════════
  // 3. 역무실: 북쪽 사물함 넷(가운데 둘은 숨는 곳) · 방송 패널 · 숙직실 문
  // ════════════════════════════════════════════
  // 사물함 셋(x 2.15..3.8): 서쪽 둘이 숨는 곳, 동쪽 하나는 보통. 소파와 사이를 넉넉히(숙직실 문으로 가는 길)
  box(3.25, 0, 5.55, 3.8, 1.85, 6.0, { nz: { t: 'locker', uv: 'f' }, side: 'deskSide', top: 'deskSide' });
  colliders.push({ x0: 2.15, z0: 5.55, x1: 3.8, z1: 6.0 });
  // 방송 패널(북쪽 벽, 포스터 동쪽)
  const paPanel = solo('paPanel', () => {
    box(5.55, 1.2, 5.94, 6.15, 1.65, 6.0, { nz: Fz('paPanel', 'office'), side: Fz('deskSide', 'office'), top: Fz('deskSide', 'office'), bot: Fz('deskSide', 'office') });
    box(5.6, 1.66, 5.97, 5.64, 3.0, 5.99, Fz('metal', 'office'));            // 배선 몰딩
    box(6.02, 1.1, 5.92, 6.1, 1.2, 5.99, Fz('phone', 'office'));              // 마이크 받침
  }, { zone: ['office', 0] });
  root.add(paPanel);
  interact(paPanel, 'paPanel', '구내 방송');
  { const h = hitBox('paPanel', '구내 방송', 5.85, 1.42, 5.88, 0.7, 0.55, 0.2); h.userData.interact = paPanel.userData.interact; }

  // ════════════════════════════════════════════
  // 4. 숙직실 (x 0..6.9, z 6.2..16): 장판, 침대 둘(하나 밑에 숨음), 옷장(숨음), 탁자, 텔레비전, 냉장고
  // ════════════════════════════════════════════
  {
    const zn = 'dorm';
    box(0, 0, 6.0, 6.9, 0, 16, { top: Fz('jangpan', zn) });
    box(0, CH, 6.2, 6.9, CH, 16, { bot: Fz('texTile', zn) });
    wall(-0.2, 6.2, 0, 16.2, 0, CH, { px: Fz(PL, zn) });
    wall(-0.2, 16.0, 6.9, 16.2, 0, CH, { nz: Fz(PL, zn) });
    face('nx', [6.9, 0, 6.2], [6.9, CH, 16.0], Fz(PL, zn));                  // 동쪽(유료 구역 서쪽 벽 안면)
    // 걸레받이
    box(0, 0, 15.96, 6.9, 0.1, 16.0, Fz('deskSide', zn), { occl: false });
    // 침대 A(숨는 곳: 서쪽 벽, z 8.45..10.35) · 침대 B(z 11.9..13.8)
    for (const [za, zb] of [[8.45, 10.35], [11.9, 13.8]]) {
      for (const [lx, lz] of [[0.05, za + 0.05], [0.85, za + 0.05], [0.05, zb - 0.1], [0.85, zb - 0.1]]) box(lx, 0, lz, lx + 0.05, 0.32, lz + 0.05, Fz('darkMetal', zn), { occl: false });
      box(0, 0.32, za, 0.95, 0.4, zb, { top: Fz('sheet', zn), side: Fz('deskSide', zn), bot: Fz('darkMetal', zn) });
      box(0.02, 0.4, za + 0.02, 0.93, 0.56, zb - 0.02, { top: Fz('blanket', zn), side: Fz('blanket', zn), bot: null });
      box(0.08, 0.56, za + 0.08, 0.88, 0.66, za + 0.5, { all: Fz('sheet', zn), bot: null });       // 베개
      box(0, 0.32, za - 0.04, 0.95, 0.9, za, Fz('deskSide', zn));                                    // 머리판
      colliders.push({ x0: 0, z0: za - 0.04, x1: 0.95, z1: zb });
    }
    // 신발장(문 옆) · 옷걸이 못 · 달력
    blk(1.7, 0, 6.2, 2.7, 0.55, 6.5, 'deskSide', zn, { col: true });
    for (const x of [3.2, 3.6, 4.0]) box(x, 1.6, 6.2, x + 0.03, 1.64, 6.25, Fz('metal', zn), { occl: false });
    plate('pz', 3.6, 1.25, 6.21, 0.5, 0.75, Fz('sofa', zn));                  // 걸어 둔 점퍼
    // 탁자 + 의자 둘
    box(2.9, 0.7, 9.7, 3.9, 0.74, 10.7, { top: Fz('deskTop', zn), side: Fz('deskSide', zn), bot: Fz('deskSide', zn) });
    for (const [lx, lz] of [[2.93, 9.73], [3.83, 9.73], [2.93, 10.63], [3.83, 10.63]]) box(lx, 0, lz, lx + 0.04, 0.7, lz + 0.04, Fz('darkMetal', zn), { occl: false });
    colliders.push({ x0: 2.9, z0: 9.7, x1: 3.9, z1: 10.7 });
    for (const cz of [9.25, 11.15]) {
      box(3.15, 0.42, cz - 0.2, 3.65, 0.46, cz + 0.2, Fz('chairFab', zn), { occl: false }); box(3.15, 0.46, cz > 10 ? cz + 0.16 : cz - 0.2, 3.65, 0.85, cz > 10 ? cz + 0.2 : cz - 0.16, Fz('chairFab', zn), { occl: false });
      for (const [lx, lz] of [[3.17, cz - 0.18], [3.6, cz - 0.18], [3.17, cz + 0.15], [3.6, cz + 0.15]]) box(lx, 0, lz, lx + 0.03, 0.42, lz + 0.03, Fz('darkMetal', zn), { occl: false });
    }
    // 텔레비전 장 + 브라운관
    box(6.4, 0, 8.8, 6.9, 0.55, 10.0, { top: Fz('deskTop', zn), side: Fz('deskSide', zn), nx: Fz('deskFront', zn), bot: null }, { col: true });
    box(6.45, 0.55, 9.0, 6.85, 0.95, 9.55, { nx: Fz('crtFront', zn), side: Fz('crtBody', zn), top: Fz('crtBody', zn), bot: null });
    // 냉장고(북동쪽 구석)
    box(6.3, 0, 15.3, 6.9, 1.25, 15.95, { nx: Fz('ceramic', zn), side: Fz('ceramic', zn), top: Fz('ceramic', zn), bot: null }, { col: true });
    box(6.27, 0.7, 15.85, 6.3, 0.95, 15.88, Fz('darkMetal', zn), { occl: false });
    // 전기난로 · 선풍기
    blk(3.0, 0, 15.5, 3.4, 0.55, 15.8, 'darkMetal', zn, { col: true });
    box(4.6, 0, 15.55, 4.9, 0.05, 15.85, Fz('darkMetal', zn)); box(4.73, 0.05, 15.68, 4.77, 1.0, 15.72, Fz('metal', zn), { occl: false }); box(4.55, 0.95, 15.62, 4.95, 1.3, 15.66, Fz('darkMetal', zn), { occl: false });
    plate('nz', 1.6, 1.6, 15.99, 0.6, 0.45, Fz('notice', zn));
    plate('px', 0.01, 1.6, 11.1, 0.36, 0.5, Fz('paperInspect', zn));          // 벽에 붙은 종이
    // 숙직실 문 + 문틀 + 이름판
    for (const x of [L.DORM_DOOR.x0 - 0.04, L.DORM_DOOR.x1]) box(x, 0, 5.98, x + 0.04, L.DOOR_H + 0.03, 6.22, Fz('metal', 'office'), { occl: false });
    box(L.DORM_DOOR.x0 - 0.04, L.DOOR_H, 5.98, L.DORM_DOOR.x1 + 0.04, L.DOOR_H + 0.04, 6.22, Fz('metal', 'office'), { occl: false });
    plate('nz', (L.DORM_DOOR.x0 + L.DORM_DOOR.x1) / 2, L.DOOR_H + 0.22, 5.975, 0.8, 0.24, Fz(plateTex('dorm', '숙직실'), 'office'));
    // 바닥 얼룩
    for (const [x, z, w] of [[2.2, 7.4, 0.9], [4.9, 12.2, 1.1], [1.6, 14.9, 0.7]]) plate('py', x, 0.004, z, w, w * 0.8, Fz('stain1', zn));
  }

  // ════════════════════════════════════════════
  // 5. 화장실 (x 24.2..30, z 12.2..16): 통로 끝 입구, 세면대·거울, 소변기 둘, 북동쪽 칸 둘(숨는 곳)
  // ════════════════════════════════════════════
  {
    const zn = 'restroom', TW = 'tileWhite';
    box(24.2, 0, 12.0, 30, 0, 16, { top: Fz('tileSmall', zn) });
    box(24.2, CH, 12.2, 30, CH, 16, { bot: Fz('texTile', zn) });
    face('px', [24.2, 0, 12.2], [24.2, CH, 16], Fz(TW, zn));
    wall(24.2, 16.0, 30.2, 16.2, 0, CH, { nz: Fz(TW, zn) });
    wall(30.0, 12.0, 30.2, 16.0, 0, CH, { nx: Fz(TW, zn) });
    face('pz', [24.2, 0, 12.2], [24.8, CH, 12.2], Fz(TW, zn)); face('pz', [29.2, 0, 12.2], [30.0, CH, 12.2], Fz(TW, zn));
    colliders.push({ x0: 24.2, z0: 12.0, x1: 24.8, z1: 12.2 }, { x0: 29.2, z0: 12.0, x1: 30.0, z1: 12.2 });
    // 입구 문틀 + 표지(통로 쪽)
    const TO = L.TOILET_OPEN;
    plate('nz', (TO.x0 + TO.x1) / 2, TO.h + 0.3, 11.995, 1.0, 0.3, Fz(plateTex('restroom', '화장실'), 'concourse', { part: 1 }));
    plate('nz', TO.x0 - 0.3, TO.h + 0.3, 11.995, 0.3, 0.3, Fz('toiletSignM', 'concourse', { part: 1 }));
    plate('nz', TO.x1 + 0.3, TO.h + 0.3, 11.995, 0.3, 0.3, Fz('toiletSignW', 'concourse', { part: 1 }));
    // 세면대(서쪽 벽) + 거울
    box(24.2, 0.78, 12.8, 24.78, 0.83, 14.6, { top: Fz('ceramic', zn), side: Fz('ceramic', zn), bot: Fz('ceramic', zn) });
    box(24.2, 0, 12.85, 24.7, 0.78, 14.55, { px: Fz('stallPanel', zn), side: Fz('stallPanel', zn), top: null, bot: null });
    for (const z of [13.25, 14.15]) { plate('py', 24.5, 0.835, z, 0.36, 0.28, Fz('drain', zn)); box(24.22, 0.83, z - 0.02, 24.3, 1.0, z + 0.02, Fz('metal', zn), { occl: false }); }
    colliders.push({ x0: 24.2, z0: 12.8, x1: 24.78, z1: 14.6 });
    plate('px', 24.21, 1.55, 13.7, 1.6, 0.8, Fz('mirror', zn));
    // 소변기 둘(북쪽 벽 서쪽)
    for (const x of [25.1, 25.9]) { box(x - 0.2, 0.4, 15.62, x + 0.2, 1.05, 16.0, { all: Fz('ceramic', zn), bot: Fz('ceramic', zn) }); colliders.push({ x0: x - 0.2, z0: 15.62, x1: x + 0.2, z1: 16.0 }); }
    // 칸 둘: 칸막이(양면), 앞판(문 자리 빼고), 변기
    const SP = Fz('stallPanel', zn);
    for (const x of [27.3, 28.65]) box(x - 0.02, 0.15, 14.5, x + 0.02, 1.95, 16.0, { all: SP, bot: null });
    for (const [a, b] of [[27.3, 27.45], [28.5, 28.8], [29.85, 30.0]]) box(a, 0.15, 14.48, b, 1.95, 14.52, { all: SP, bot: null });
    box(27.28, 1.95, 14.46, 30.0, 2.02, 14.54, Fz('metal', zn));               // 위 가로대
    for (const cx of [27.97, 29.32]) {
      box(cx - 0.19, 0, 15.45, cx + 0.19, 0.42, 15.98, { all: Fz('ceramic', zn) });
      box(cx - 0.21, 0.42, 15.4, cx + 0.21, 0.45, 15.98, Fz('ceramic', zn));
      if (X.stalls !== 'walkIn') box(cx - 0.2, 0.45, 15.85, cx + 0.2, 0.95, 15.99, Fz('ceramic', zn));   // 물통(walkIn이면 장이 여닫는 것으로)
      box(cx + 0.28, 0.75, 15.98, cx + 0.42, 0.88, 16.0, Fz('metal', zn), { occl: false });   // 휴지걸이
    }
    if (X.stalls !== 'walkIn') colliders.push({ x0: 27.28, z0: 14.46, x1: 30.0, z1: 16.0 });
    else {   // 칸 안으로 들어감: 칸막이·앞판 기둥·변기만 충돌
      for (const x of [27.3, 28.65]) colliders.push({ x0: x - 0.02, z0: 14.5, x1: x + 0.02, z1: 16.0 });
      for (const [a, b] of [[27.3, 27.45], [28.5, 28.8], [29.85, 30.0]]) colliders.push({ x0: a, z0: 14.48, x1: b, z1: 14.52 });
      for (const cx of [27.97, 29.32]) colliders.push({ x0: cx - 0.21, z0: 15.4, x1: cx + 0.21, z1: 16.0 });
    }
    // 대걸레 양동이 · 휴지통
    blk(29.45, 0, 12.4, 29.85, 0.35, 12.8, 'bin', zn, { col: true, occl: false });
    box(24.9, 0, 15.0, 25.25, 0.5, 15.35, Fz('bin', zn), { col: true, occl: false });
    for (const [x, z, w] of [[26.8, 13.4, 1.0], [28.6, 14.1, 0.7]]) plate('py', x, 0.004, z, w, w * 0.8, Fz('stain2', zn));
  }
  makeDoor('stallA', L.DOORS.stallA); makeDoor('stallB', L.DOORS.stallB);

  // ════════════════════════════════════════════
  // 6. 대합실: 뜯어 낸 개찰구 자리 · 셔터(움직임) · 제어반 · 경광등 · 셔터 밖 출구 계단
  // ════════════════════════════════════════════
  for (const k of L.GATE_GONE) {
    const x = GATES.units[0] - 0.6 + k * 1.2;
    box(x - 0.18, 0, GATES.z - 0.7, x + 0.18, 0.012, GATES.z + 0.7, Fz('darkMetal', 'gates'), { occl: false });   // 남은 받침판
    for (const [dx, dz] of [[-0.08, -0.4], [0.07, 0.35], [0.02, -0.05]]) box(x + dx - 0.015, 0, GATES.z + dz - 0.015, x + dx + 0.015, 0.09, GATES.z + dz + 0.015, Fz('phone', 'gates'), { occl: false });   // 잘린 전선
  }
  // 화장실 통로 입구 양옆 벽 끝면(1장 벽은 대합실 쪽 면만 있어 비스듬히 보면 틈이 보임)
  face('px', [25.0, 0, 8.0], [25.0, CH, 8.2], Fz(WT, 'concourse', { part: 1 })); face('nx', [29.0, 0, 8.0], [29.0, CH, 8.2], Fz(WT, 'concourse', { part: 1 }));
  // 셔터(올라간 정도 f: 0 = 닫힘). 판은 위(y 2.6)를 기준으로 줄어듦, 아래 턱은 판 밑을 따라감
  const SH = L.SHUTTER, SH_H = SH.y1 - SH.y0;
  const shutterPanel = solo('shutterPanel', () => {
    face('nx', [29.98, -SH_H, SH.z0], [29.98, 0, SH.z1], Fz('shutter', 'concourse', { part: 1 }));
    face('px', [29.995, -SH_H, SH.z0], [29.995, 0, SH.z1], Fz('shutter', 'concourse', { part: 1 }));
  }, { zone: ['concourse', 1], occl: true });
  shutterPanel.position.y = SH.y1; root.add(shutterPanel);
  const shutterBar = solo('shutterBar', () => box(29.9, -0.09, SH.z0, 29.99, 0.012, SH.z1, Fz('darkMetal', 'concourse', { part: 1 })), { zone: ['concourse', 1] });
  root.add(shutterBar);
  const passable = () => sh.f >= SH.passAt;
  function setShutter(f) {
    sh.f = clamp(+f || 0, 0, 1);
    shutterPanel.scale.y = Math.max(0.015, 1 - sh.f);
    shutterBar.position.y = SH.y1 - SH_H * (1 - sh.f);
  }
  setShutter(0);
  dynamicCols.push(() => passable() ? null : seg(29.95, SH.z0, 29.95, SH.z1, 0.09));
  // 셔터 제어반(동쪽 벽, 셔터 북쪽 z 7.3..7.9): 퓨즈 · 열쇠 · 카드 칸 + 표시등. 꽂힌 물건과 표시등은 따로 보였다 숨김
  const EP = { x: 29.85, z0: 7.3, z1: 7.9, y0: 0.95, y1: 1.75 };
  const epAt = (u, v) => [EP.x - 0.012, EP.y1 - v * (EP.y1 - EP.y0), EP.z0 + u * (EP.z1 - EP.z0)];   // 판 텍스처 (u 0..1 왼→오, v 0..1 위→아래)
  const exitPanelG = solo('exitPanel', () => {
    box(EP.x, EP.y0, EP.z0, 30.0, EP.y1, EP.z1, { nx: Fz('exitPanel', 'concourse', { part: 1 }), side: Fz('darkMetal', 'concourse', { part: 1 }), top: Fz('darkMetal', 'concourse', { part: 1 }), bot: Fz('darkMetal', 'concourse', { part: 1 }) });
    box(29.95, EP.y1, 7.58, 29.99, CH, 7.62, Fz('metal', 'concourse', { part: 1 }));   // 배선 몰딩
  }, { zone: ['concourse', 1] });
  root.add(exitPanelG);
  interact(exitPanelG, 'exitPanel', '셔터 제어반');
  { const h = hitBox('exitPanel', '셔터 제어반', 29.8, 1.35, 7.6, 0.3, 0.95, 0.75); h.userData.interact = exitPanelG.userData.interact; }
  const slotMat = c => new THREE.MeshPhongMaterial({ color: c, shininess: 0, specular: 0 });
  const slotMesh = (name, sx, sy, sz, c, p, extra) => { const g = new THREE.Group(); g.name = 'slot:' + name; const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), slotMat(c)); g.add(m); if (extra) extra(g); g.position.set(...p); g.visible = false; exitPanelG.add(g); return g; };
  const slots = {
    fuse: slotMesh('fuse', 0.03, 0.035, 0.16, 0xd8d2c0, epAt(0.703, 0.331), g => { for (const s of [-1, 1]) { const c = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.04, 0.025), slotMat(0xb8302a)); c.position.z = s * 0.07; g.add(c); } }),
    key: slotMesh('key', 0.05, 0.035, 0.012, 0xc8a24a, epAt(0.703, 0.55), g => { const s = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.01), slotMat(0x9a7a32)); s.position.x = 0.03; g.add(s); }),
    card: slotMesh('card', 0.004, 0.055, 0.085, 0xe8e6dc, epAt(0.703, 0.765), g => { const s = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.012, 0.06), slotMat(0x3a6aa0)); s.position.y = 0.015; g.add(s); }),
  };
  for (const k in slots) slots[k].position.x -= k === 'card' ? 0.03 : 0.02;
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x2a0c0a }); lampMat.name = 'exitLamp';
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.045, 0.045), lampMat); lamp.position.set(...epAt(0.1875, 0.9375)); lamp.position.x -= 0.005; lamp.name = 'exitLampBulb'; exitPanelG.add(lamp);
  const lampGlow = solo('exitLampGlow', () => { const p = epAt(0.1875, 0.9375); halo('nx', p[0] - 0.02, p[1], p[2], 0.07, 0.07, 0x60ff80, 1.6); halo('nx', p[0] - 0.02, p[1], p[2], 0.5, 0.4, 0x50e070, 0.3); });
  lampGlow.visible = false; root.add(lampGlow);
  const exitPanel = {
    mesh: exitPanelG, pos: { x: EP.x, y: (EP.y0 + EP.y1) / 2, z: (EP.z0 + EP.z1) / 2 },
    slots: Object.keys(slots),
    setSlot(kind, on) { if (slots[kind]) slots[kind].visible = !!on; return !!slots[kind]; },
    hasSlot: kind => !!(slots[kind] && slots[kind].visible),
    setLamp(on) { lampMat.color.setHex(on ? 0x8cff9a : 0x2a0c0a); lampGlow.visible = !!on; },
  };
  // 경광등(셔터 북쪽 위): 켜면 주황 라이트가 돌듯 맥동 + 등 껍데기 번짐
  const beaconLight = new THREE.PointLight(BEACON.color, 0, BEACON.dist, 1.2); beaconLight.name = 'light:beacon'; beaconLight.position.set(BEACON.pos[0] - 0.4, BEACON.pos[1] - 0.1, BEACON.pos[2] - 0.3); root.add(beaconLight);
  const beaconG = solo('beacon', () => { box(29.86, 2.62, 7.34, 30.0, 2.66, 7.5, Fz('darkMetal', 'concourse', { part: 1 })); }, { zone: ['concourse', 1] });
  root.add(beaconG);
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0x3a160c }); beaconMat.name = 'beaconDome';
  const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.12, 8), beaconMat); dome.position.set(29.93, 2.72, 7.42); dome.name = 'beaconDome'; root.add(dome);
  const beaconGlow = solo('beaconGlow', () => { halo('nx', 29.86, 2.72, 7.42, 0.9, 0.7, BEACON.color, 0.8); halo('ny', 29.7, 2.995, 7.3, 1.6, 1.6, BEACON.color, 0.45); });
  const beaconGlowMesh = beaconGlow.children.find(m => m.isMesh); if (beaconGlowMesh) beaconGlowMesh.material = beaconGlowMesh.material.clone();
  beaconGlow.visible = false; root.add(beaconGlow);
  const shutter = {
    set: setShutter, get: () => sh.f, passable,
    beacon(on) { sh.beacon = !!on; if (!on) { beaconLight.intensity = 0; beaconMat.color.setHex(0x3a160c); beaconGlow.visible = false; } },
    isBeacon: () => sh.beacon,
    mesh: shutterPanel, z0: SH.z0, z1: SH.z1, x: SH.x,
  };
  // 셔터 밖 출구 계단(바깥): 문턱 → 계단(동쪽으로 오름) → 위 땅(밤). 바깥 재질은 채움 없음(손전등·가로등 번짐만)
  {
    const C1 = { zone: 'concourse', part: 1 }, OS = L.OUT_STAIR;
    const fz = t => Object.assign({ t }, C1);
    box(30.0, 0, 1.0, OS.x0, 0, 7.0, { top: fz('screed') });
    { const n = 20, run = (OS.x1 - OS.x0) / n, rise = OS.y1 / n;
      for (let i = 0; i < n; i++) {
        const xa = OS.x0 + i * run, xb = xa + run, yt = (i + 1) * rise, yr = i * rise;
        quad([[xa, yt, 7.0], [xb, yt, 7.0], [xb, yt, 1.0], [xa, yt, 1.0]], [[0, 1], [4, 1], [4, 0], [0, 0]], fz('stepTread'));
        quad([[xa, yr, 1.0], [xa, yr, 7.0], [xa, yt, 7.0], [xa, yt, 1.0]], [[0, 0], [4, 0], [4, 1], [0, 1]], fz('stepRiser'));   // 챌판은 셔터 쪽(-x)을 봄
      } }
    box(OS.x1, OS.y1, 1.0, 40.0, OS.y1, 7.0, { top: fz('screed') });
    // 양옆 벽 + 천장(계단을 따라 3m 위) + 끝(밤하늘·가로등)
    for (const [z, k] of [[1.0, 'pz'], [7.0, 'nz']]) {
      face(k, [30.2, 0, z], [OS.x0, 3.0, z], fz('outWall'));
      face(k, [OS.x1, OS.y1, z], [40, OS.y1 + 3.4, z], fz('outWall'));
      const P = [[OS.x0, -0.05, z], [OS.x1, OS.y1 - 0.05, z], [OS.x1, OS.y1 + 3.0, z], [OS.x0, 3.0, z]];
      const UV = P.map(p => [p[0] / 1.2, p[1] / 0.6]);
      quad(k === 'pz' ? P : [P[1], P[0], P[3], P[2]], k === 'pz' ? UV : [UV[1], UV[0], UV[3], UV[2]], fz('outWall'));
    }
    colliders.push({ x0: 30.2, z0: 0.8, x1: 40, z1: 1.0 }, { x0: 30.2, z0: 7.0, x1: 40, z1: 7.2 }, { x0: 39.6, z0: 1.0, x1: 39.8, z1: 7.0 });
    quad([[30.2, 3.0, 7.0], [OS.x1 + 0.6, OS.y1 + 3.0, 7.0], [OS.x1 + 0.6, OS.y1 + 3.0, 1.0], [30.2, 3.0, 1.0]].map(p => p).reverse(), [[0, 0], [1, 0], [1, 1], [0, 1]], fz('outWall'));
    face('nx', [39.6, OS.y1, 1.0], [39.6, OS.y1 + 3.4, 7.0], { t: 'sky', basic: true });
    plate('nx', 39.55, OS.y1 + 2.0, 5.3, 0.22, 0.14, { t: 'streetLamp', basic: true });
    halo('nx', 39.5, OS.y1 + 2.0, 5.3, 3.2, 2.6, 0xffa040, 0.6);
    halo('py', 38.6, OS.y1 + 0.01, 4.6, 3.4, 4.4, 0xffa040, 0.3);
    halo('py', 35.8, 2.42, 4.0, 3.0, 5.0, 0x8090b0, 0.06);
    plate('nx', 39.55, OS.y1 + 1.0, 2.6, 0.8, 0.3, { t: plateTex('outExit', '0호선 솔고개역 1번 출구', { w: 96, bg: '#2b3a2e' }), ...C1 });
    // 셔터 위 바깥 면(셔터 통 뒤)
    face('px', [30.2, SH.y1, SH.z0], [30.2, CH, SH.z1], fz('outWall'));
    face('pz', [30.0, 0, 1.0], [30.2, SH.y1, 1.0], fz('outWall')); face('nz', [30.0, 0, 7.0], [30.2, SH.y1, 7.0], fz('outWall'));
  }

  // ════════════════════════════════════════════
  // 7. 지하 2층 방: 기계실 · 승무원 휴게실 · 창고 (승강장 뒷벽 z 26에 문)
  // ════════════════════════════════════════════
  const B2Y = -6;
  const [mD, lD, sD] = L.BACK_DOORS;
  roomShell({ zone: 'machine', x0: 1, x1: 13, z0: 18, z1: 25.8, y: B2Y, top: B2C, floor: 'concrete', ceil: 'concrete', wall: 'concrete', sides: { n: { gaps: [mD] } } });
  roomShell({ zone: 'lounge', x0: 19, x1: 29, z0: 18, z1: 25.8, y: B2Y, top: B2C, floor: 'vinyl', ceil: 'texTile', wall: PL, sides: { n: { gaps: [lD] }, e: { t: 0.5, gaps: [[L.LOUNGE_STORAGE_GAP.z0, L.LOUNGE_STORAGE_GAP.z1, L.DOOR_H]] } } });
  roomShell({ zone: 'storage', x0: 29.5, x1: 39, z0: 18, z1: 25.8, y: B2Y, top: B2C, floor: 'concrete', ceil: 'concrete', wall: 'concrete', sides: { n: { gaps: [sD] }, w: { skip: true } } });
  // 휴게실 ↔ 창고 통로 바닥(벽 두께)
  box(29, B2Y, L.LOUNGE_STORAGE_GAP.z0, 29.5, B2Y, L.LOUNGE_STORAGE_GAP.z1, { top: Fz('concrete', 'storage') });
  face('px', [29.5, B2Y, 18], [29.5, B2C, L.LOUNGE_STORAGE_GAP.z0], Fz('concrete', 'storage')); face('px', [29.5, B2Y, L.LOUNGE_STORAGE_GAP.z1], [29.5, B2C, 25.8], Fz('concrete', 'storage'));
  face('px', [29.5, B2Y + L.DOOR_H, L.LOUNGE_STORAGE_GAP.z0], [29.5, B2C, L.LOUNGE_STORAGE_GAP.z1], Fz('concrete', 'storage'));
  // 승강장 쪽 문틀 + 이름판
  for (const [[a, b], id, label] of [[mD, 'machine', '기계실'], [lD, 'lounge', '승무원 휴게실'], [sD, 'storage', '창고']]) {
    for (const x of [a - 0.06, b]) box(x, B2Y, 26.0, x + 0.06, B2Y + L.DOOR_H + 0.06, 26.05, Fz('metal', 'platform'), { occl: false });
    box(a - 0.06, B2Y + L.DOOR_H, 26.0, b + 0.06, B2Y + L.DOOR_H + 0.06, 26.05, Fz('metal', 'platform'), { occl: false });
    plate('pz', (a + b) / 2, B2Y + L.DOOR_H + 0.3, 26.012, id === 'lounge' ? 1.2 : 0.8, 0.24, Fz(plateTex(id, label, { w: id === 'lounge' ? 60 : 40 }), 'platform'));
  }
  // ── 기계실 ──
  {
    const zn = 'machine', y = B2Y;
    // 공조기(AHU, 숨는 곳: 서쪽 벽과 사이 틈)
    box(2.0, y, 18.3, 5.0, y + 2.3, 20.8, { pz: Fz('ahu', zn), side: Fz('deskSide', zn), top: Fz('darkMetal', zn), bot: null }, { col: true });
    box(2.6, y + 2.3, 19.0, 3.4, B2C, 19.8, Fz('pipePaint', zn));                     // 덕트
    box(3.4, -3.6, 19.15, 13.0, -3.1, 19.65, Fz('pipePaint', zn), { occl: false });   // 천장 덕트(동쪽으로)
    // 펌프 둘 + 배관
    for (const x of [7.0, 8.9]) { box(x, y, 18.4, x + 1.2, y + 0.9, 19.5, { all: Fz('pipePaint', zn), bot: null }, { col: true }); box(x + 0.5, y + 0.9, 18.85, x + 0.7, B2C, 19.05, Fz('pipePaint', zn), { occl: false }); }
    box(6.6, y + 0.35, 19.6, 10.6, y + 0.55, 19.8, Fz('pipePaint', zn), { occl: false });
    // 배전반(남쪽 벽 동쪽) + 분전함(동쪽 벽)
    for (const x of [10.6, 11.6]) box(x, y, 18.0, x + 0.95, y + 2.0, 18.5, { pz: Fz('elecPanel', zn), side: Fz('deskSide', zn), top: Fz('deskSide', zn), bot: null }, { col: true });
    box(12.6, y + 1.0, 21.0, 13.0, y + 1.7, 22.0, { nx: Fz('elecPanel', zn), side: Fz('deskSide', zn), top: Fz('deskSide', zn), bot: Fz('deskSide', zn) });
    for (let k = 0; k < 4; k++) box(12.9, y + 1.7, 21.15 + k * 0.22, 12.95, B2C, 21.2 + k * 0.22, Fz('phone', zn), { occl: false });   // 위로 가는 전선
    // 작업대(북쪽 벽 서쪽) + 공구 · 공구 사물함(숨는 곳)
    box(2.0, y + 0.82, 25.1, 4.6, y + 0.87, 25.8, { top: Fz('deskTop', zn), side: Fz('deskSide', zn), bot: Fz('deskSide', zn) });
    for (const x of [2.03, 4.52]) box(x, y, 25.12, x + 0.05, y + 0.82, 25.78, Fz('darkMetal', zn), { occl: false });
    colliders.push({ x0: 2.0, z0: 25.1, x1: 4.6, z1: 25.8 });
    box(2.3, y + 0.87, 25.3, 2.7, y + 1.0, 25.55, Fz('bin', zn), { occl: false }); box(4.0, y + 0.87, 25.4, 4.3, y + 0.92, 25.7, Fz('darkMetal', zn), { occl: false });
    plate('nz', 3.3, y + 1.6, 25.79, 1.2, 0.9, Fz('notice', zn));
    // 바닥 배수구 · 얼룩 · 쌓인 파이프
    plate('py', 6.5, y + 0.004, 22.5, 0.3, 0.3, Fz('drain', zn));
    for (const [x, z, w] of [[6.0, 22.0, 1.4], [9.5, 24.0, 1.0], [3.2, 23.2, 0.9]]) plate('py', x, y + 0.004, z, w, w * 0.8, Fz('stain0', zn));
    for (let k = 0; k < 3; k++) box(7.0, y + k * 0.12, 24.9 + k * 0.02, 10.0, y + 0.1 + k * 0.12, 25.0 + k * 0.02, Fz('pipePaint', zn), { occl: false });
    colliders.push({ x0: 7.0, z0: 24.85, x1: 10.0, z1: 25.1 });
  }
  // ── 승무원 휴게실 ──
  {
    const zn = 'lounge', y = B2Y;
    // 2층 침대(남쪽 벽, x 24.6..26.6): 아래 칸 밑에 숨음
    const bx0 = 24.6, bx1 = 26.6;
    for (const x of [bx0, bx1 - 0.06]) for (const z of [18.02, 18.89]) box(x, y, z, x + 0.06, y + 1.95, z + 0.06, Fz('darkMetal', zn), { occl: false });
    for (const yy of [0.3, 1.35]) {
      box(bx0, y + yy, 18.02, bx1, y + yy + 0.06, 18.95, { top: Fz('sheet', zn), side: Fz('darkMetal', zn), bot: Fz('darkMetal', zn) });
      box(bx0 + 0.04, y + yy + 0.06, 18.05, bx1 - 0.04, y + yy + 0.2, 18.92, { top: Fz('blanket', zn), side: Fz('blanket', zn), bot: null });
    }
    box(bx0, y + 1.6, 18.92, bx1, y + 1.66, 18.96, Fz('darkMetal', zn), { occl: false });   // 위 칸 난간
    colliders.push({ x0: bx0, z0: 18.0, x1: bx1, z1: 18.95 });
    // 탁자 + 의자 넷
    box(21.4, y + 0.72, 21.8, 23.0, y + 0.76, 23.0, { top: Fz('deskTop', zn), side: Fz('deskSide', zn), bot: Fz('deskSide', zn) });
    for (const [lx, lz] of [[21.43, 21.83], [22.93, 21.83], [21.43, 22.93], [22.93, 22.93]]) box(lx, y, lz, lx + 0.04, y + 0.72, lz + 0.04, Fz('darkMetal', zn), { occl: false });
    colliders.push({ x0: 21.4, z0: 21.8, x1: 23.0, z1: 23.0 });
    for (const [cx, cz] of [[21.8, 21.4], [22.6, 21.4], [21.8, 23.4], [22.6, 23.4]]) {
      const zb = cz < 22 ? cz - 0.2 : cz + 0.16;
      box(cx - 0.2, y + 0.42, cz - 0.2, cx + 0.2, y + 0.46, cz + 0.2, Fz('chairFab', zn), { occl: false });
      box(cx - 0.2, y + 0.46, zb, cx + 0.2, y + 0.85, zb + 0.04, Fz('chairFab', zn), { occl: false });
      for (const [lx, lz] of [[cx - 0.18, cz - 0.18], [cx + 0.15, cz - 0.18], [cx - 0.18, cz + 0.15], [cx + 0.15, cz + 0.15]]) box(lx, y, lz, lx + 0.03, y + 0.42, lz + 0.03, Fz('darkMetal', zn), { occl: false });
    }
    // 소파(북쪽 벽) · 텔레비전
    box(23.6, y, 25.1, 26.4, y + 0.42, 25.8, { all: Fz('sofa', zn), bot: null }, { col: true });
    box(23.6, y + 0.42, 25.6, 26.4, y + 0.85, 25.8, { all: Fz('sofa', zn), bot: null });
    box(19.0, y, 22.2, 19.5, y + 0.6, 23.4, { top: Fz('deskTop', zn), side: Fz('deskSide', zn), bot: null }, { col: true });
    box(19.05, y + 0.6, 22.5, 19.45, y + 1.0, 23.05, { px: Fz('crtFront', zn), side: Fz('crtBody', zn), top: Fz('crtBody', zn), bot: null });
    // 싱크대(동쪽 벽) + 밥솥 · 전자레인지
    box(28.4, y, 22.6, 29.0, y + 0.85, 25.0, { top: Fz('ceramic', zn), px: null, side: Fz('deskSide', zn), nx: Fz('deskFront', zn), bot: null }, { col: true });
    box(28.5, y + 0.85, 24.2, 28.95, y + 1.12, 24.65, Fz('crtBody', zn), { occl: false });
    box(28.55, y + 0.85, 22.75, 28.9, y + 1.05, 23.1, Fz('ceramic', zn), { occl: false });
    plate('py', 28.7, y + 0.855, 23.5, 0.36, 0.36, Fz('drain', zn));
    // 사물함 넷(서쪽 벽, 둘째가 숨는 곳) — 나머지 셋
    for (const [z0, z1] of [[18.5, 19.05], [19.6, 20.15], [20.15, 20.7]]) box(19.0, y, z0, 19.55, y + 1.85, z1, { px: { t: 'locker', uv: 'f', zone: zn }, side: Fz('deskSide', zn), top: Fz('deskSide', zn) });
    colliders.push({ x0: 19.0, z0: 18.5, x1: 19.55, z1: 20.7 });
    // 게시판 · 달력 · 시계
    plate('nz', 21.2, y + 1.6, 25.79, 1.2, 0.9, Fz('notice', zn));
    plate('pz', 22.5, y + 1.5, 18.01, 0.36, 0.5, Fz('paperInspect', zn));
    for (const [x, z, w] of [[24.6, 23.6, 1.2], [21.0, 20.0, 0.8]]) plate('py', x, y + 0.004, z, w, w * 0.8, Fz('stain1', zn));
  }
  // ── 창고 ──
  {
    const zn = 'storage', y = B2Y;
    // 선반 셋(철제, 칸마다 상자)
    const rack = (x0, x1, z0, z1) => {
      for (const x of [x0, (x0 + x1) / 2, x1 - 0.05]) for (const z of [z0, z1 - 0.05]) box(x, y, z, x + 0.05, y + 2.1, z + 0.05, Fz('metal', zn), { occl: false });
      for (const yy of [0.12, 0.82, 1.5, 2.06]) box(x0, y + yy, z0, x1, y + yy + 0.04, z1, { top: Fz('darkMetal', zn), side: Fz('metal', zn), bot: Fz('darkMetal', zn) }, { occl: false });
      let s = Math.round(x0 * 7 + z0 * 3);
      const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
      for (const yy of [0.16, 0.86, 1.54]) for (let x = x0 + 0.1; x < x1 - 0.5; x += 0.55 + r() * 0.3) { if (r() < 0.25) continue; const hh = 0.25 + r() * 0.3, ww = 0.35 + r() * 0.15; box(x, y + yy, z0 + 0.05, x + ww, y + yy + hh, z1 - 0.05, { all: Fz('cardboard', zn), bot: null }); }
      colliders.push({ x0, z0, x1, z1 });
    };
    if (X.storage !== 'escape') { rack(30.6, 35.0, 18.9, 19.5); rack(30.6, 35.0, 21.8, 22.4); rack(36.6, 38.4, 22.4, 23.0); }   // escape: 형체 사이로 지나가는 길(선반은 장이)
    // 상자 더미(북동쪽 구석, 동쪽 벽과 사이 1m 틈 = 숨는 곳)
    for (const [x0, z0, x1, z1, h] of [[36.9, 18.05, 38.0, 18.95, 1.05], [36.95, 18.95, 37.95, 19.9, 0.8], [37.0, 18.15, 37.9, 18.9, 1.65]]) box(x0, y + (h > 1.5 ? 1.05 : 0), z0, x1, y + h, z1, { all: Fz('cardboard', zn), bot: null });
    colliders.push({ x0: 36.9, z0: 18.0, x1: 38.0, z1: 19.9 });
    // 레일 토막 · 케이블 드럼 · 청소 수레
    for (let k = 0; k < 3; k++) box(31.0, y + k * 0.16, 24.75 + k * 0.05, 34.8, y + 0.15 + k * 0.16, 24.9 + k * 0.05, Fz('metal', zn), { occl: false });
    colliders.push({ x0: 31.0, z0: 24.7, x1: 34.8, z1: 25.05 });
    if (X.storage !== 'escape') {
      box(37.6, y, 24.4, 38.8, y + 0.9, 25.6, { all: Fz('pipePaint', zn), bot: null }, { col: true });
      blk(33.2, y, 20.4, 33.9, y + 0.8, 20.9, 'bin', zn, { col: true, occl: false });
    }
    // 책상(서쪽 벽 북쪽, 신문 복사본) + 의자
    box(29.6, y + 0.72, 24.9, 30.95, y + 0.76, 25.75, { top: Fz('deskTop', zn), side: Fz('deskSide', zn), bot: Fz('deskSide', zn) });
    for (const [lx, lz] of [[29.63, 24.93], [30.88, 24.93], [29.63, 25.68], [30.88, 25.68]]) box(lx, y, lz, lx + 0.04, y + 0.72, lz + 0.04, Fz('darkMetal', zn), { occl: false });
    colliders.push({ x0: 29.6, z0: 24.9, x1: 30.95, z1: 25.75 });
    for (const [x, z, w] of [[34.0, 23.3, 1.2], [31.6, 20.7, 0.9]]) plate('py', x, y + 0.004, z, w, w * 0.8, Fz('stain2', zn));
  }
  makeDoor('machineDoor', L.DOORS.machineDoor); makeDoor('loungeDoor', L.DOORS.loungeDoor); makeDoor('storageDoor', L.DOORS.storageDoor);

  // ════════════════════════════════════════════
  // 8. 서쪽: 점검 통로(x -10..0, 승강장 높이) · 서쪽 터널(선로) · 쇠창살(굴)
  // ════════════════════════════════════════════
  {
    const zn = 'tunnel', y = -6, R = { t: 'tunnelRun', zone: zn, yb: TY };
    box(-12, y, 30.2, 0, y, 32, { top: Fz('concrete', zn) });
    face('pz', [-12, TY, 32], [0, y, 32], Fz('concrete', zn));                 // 통로 끝면(선로 쪽)
    wall(-12.2, 30.0, 0, 30.2, y, TC, { pz: R });                               // 남쪽 벽
    face('nz', [-20, TY, 36], [0, TC, 36], R);                                  // 서쪽 터널 건너편 벽
    face('ny', [-20, TC, 30.2], [0, TC, 36], Fz('tunnel', zn));                 // 천장
    face('px', [-20, TY, 32], [-20, TC, 36], Fz('darkMetal', zn));             // 서쪽 끝(안개 속)
    face('px', [-12, y, 30.2], [-12, TC, 32], Fz('tunnel', zn));                // 굴 막다른 벽
    face('px', [-12, TY, 32], [-12, y, 32.01], Fz('tunnel', zn));
    // 굴: 남쪽 벽에 뚫린 검은 배수 구멍 + 부서진 콘크리트 조각
    plate('pz', -11.0, y + 0.75, 30.21, 1.3, 1.2, Fz('phone', zn));
    for (const [x, z, s] of [[-11.4, 30.9, 0.25], [-10.6, 31.5, 0.18], [-11.7, 31.6, 0.3]]) box(x - s, y, z - s, x + s, y + s * 0.8, z + s, Fz('rubble', zn), { occl: false });
    // 통로 난간(선로 쪽)
    box(-10, y + 1.0, 31.82, 0, y + 1.04, 31.88, Fz('metal', zn), { occl: false }); box(-10, y + 0.5, 31.83, 0, y + 0.53, 31.87, Fz('metal', zn), { occl: false });
    for (let x = -10; x <= 0.01; x += 1.25) box(x - 0.02, y, 31.83, x + 0.02, y + 1.05, 31.87, Fz('metal', zn), { occl: false });
    colliders.push({ x0: -10, z0: 31.82, x1: 0, z1: 31.88 });
    // 승강장 쪽 '관계자외 출입금지' 판, 열린 철망문
    plate('px', 0.012, -4.1, 29.6, 0.8, 0.24, Fz(plateTex('noEntryW', '관계자외 출입금지', { w: 56, bg: '#8a2a22' }), 'platform'));
    box(0.05, y, 30.18, 0.1, y + 1.1, 30.2, Fz('metal', 'platform'), { occl: false });
    box(0.06, y + 0.05, 29.1, 0.09, y + 1.05, 30.18, { all: Fz('railing', 'platform'), bot: null }, { occl: false });   // 활짝 열린 철망문(끝 벽에 붙음)
    for (const [x, z, w] of [[-3.5, 31.0, 1.2], [-7.6, 30.8, 0.9]]) plate('py', x, y + 0.004, z, w, w * 0.8, Fz('stain2', zn));
    plate('pz', -5.5, -4.2, 30.21, 1.6, 0.3, Fz(plateTex('westway', '서쪽 점검 통로', { w: 64 }), zn));
  }
  // 휜 쇠창살(굴 입구): open()하면 바깥으로 젖혀짐
  const lairPivot = new THREE.Group(); lairPivot.name = 'lairPivot'; lairPivot.position.set(-10, -6, 30.25); root.add(lairPivot);
  const lairG = solo('lairGrate', () => {
    face('px', [0.0, 0.02, 0.02], [0.0, 2.55, 1.72], Fz('grate', 'tunnel'));
    face('nx', [-0.005, 0.02, 0.02], [-0.005, 2.55, 1.72], Fz('grate', 'tunnel'));
    for (const yy of [0.02, 1.25, 2.5]) box(-0.03, yy, 0, 0.03, yy + 0.06, 1.74, Fz('darkMetal', 'tunnel'));
    box(-0.03, 0, 0, 0.03, 2.6, 0.06, Fz('darkMetal', 'tunnel'));
  }, { zone: ['tunnel', 0], occl: true });
  lairPivot.add(lairG); lairG.rotation.set(0.04, -0.12, 0.03);                  // 처음부터 살짝 휨
  const lairSt = { t: -1, open: false };
  const lairReset = () => { lairSt.open = false; lairSt.t = -1; lairPivot.rotation.y = 0; lairG.rotation.set(0.04, -0.12, 0.03); return true; };
  const lair = { pos: { x: -10, y: -6, z: 31.1 }, mesh: lairG, open() { if (!lairSt.open) { lairSt.open = true; lairSt.t = 0; } return true; }, isOpen: () => lairSt.open, close: lairReset, reset: lairReset };

  // ════════════════════════════════════════════
  // 9. 동쪽: 승강장 끝 작은 계단 → 터널(x 40..185) · 대피소 넷 · 보선 작업차 · 비상등
  // ════════════════════════════════════════════
  // 계단 옆 사각(남쪽 벽 · 동쪽 벽 · 천장) + 계단(동쪽으로 내려감)
  function sideSteps(xa, xb, ya, yb, n, zn) {   // x 방향 계단 z 30.3..32: xa에서 ya → xb에서 yb
    const run = (xb - xa) / n, rise = (yb - ya) / n, up = rise > 0;
    for (let i = 0; i < n; i++) {
      const x0 = xa + i * run, x1 = x0 + run, yt = ya + (i + 1) * rise, yr = ya + i * rise;
      quad([[x0, yt, 32], [x1, yt, 32], [x1, yt, 30.3], [x0, yt, 30.3]], [[0, 1], [1.7, 1], [1.7, 0], [0, 0]], Fz('stepTread', zn));
      // 챌판: 양면(오르내리는 쪽 다 보이게)
      quad([[x0, Math.min(yt, yr), 32], [x0, Math.min(yt, yr), 30.3], [x0, Math.max(yt, yr), 30.3], [x0, Math.max(yt, yr), 32]], [[0, 0], [1.7, 0], [1.7, 1], [0, 1]], Fz('stepRiser', zn));
      quad([[x0, Math.min(yt, yr), 30.3], [x0, Math.min(yt, yr), 32], [x0, Math.max(yt, yr), 32], [x0, Math.max(yt, yr), 30.3]], [[0, 0], [1.7, 0], [1.7, 1], [0, 1]], Fz('stepRiser', zn));
      // 선로 쪽 옆면(z 32)
      const yh = up ? yt : yr;
      quad([[x0, TY, 32], [x1, TY, 32], [x1, yh, 32], [x0, yh, 32]], [[0, 0], [run, 0], [run, yh - TY], [0, yh - TY]], Fz('concrete', zn));
    }
  }
  {
    const zn = 'tunnel';
    sideSteps(40, 41.6, -6, -7.2, 8, zn);
    box(41.6, TY, 30.3, 42.6, TY, 32, { top: Fz('concrete', zn) });
    wall(40, 30.1, 42.8, 30.3, TY, TC, { pz: { t: 'tunnelRun', zone: zn, yb: TY } });
    wall(42.6, 30.3, 42.8, 32, TY, TC, { nx: { t: 'tunnelRun', zone: zn, yb: TY } });
    face('ny', [40, TC, 30.3], [42.6, TC, 32], Fz('tunnel', zn));
    box(40.05, -6 + 0.85, 30.33, 42.5, -6 + 0.89, 30.37, Fz('metal', zn), { occl: false });   // 손잡이(남쪽 벽)
    plate('nx', 39.988, -4.1, 31.15, 0.8, 0.24, Fz(plateTex('noEntryE', '관계자외 출입금지', { w: 56, bg: '#8a2a22' }), 'platform'));
    plate('nx', 39.988, -3.75, 31.15, 0.9, 0.24, Fz(plateTex('trackWarn', '선로 출입 주의', { w: 56, bg: '#c7a23a', fg: '#1c1b17' }), 'platform'));
    // 선로 출입 금지 바리케이드(솔고개 쪽 선로는 못 감): x 41.45
    for (const [z0, z1] of [[32.15, 34.3], [34.5, 36.55]]) {
      box(41.3, TY + 0.55, z0, 41.42, TY + 0.85, z1, { all: Fz('hazard', zn), bot: null }, { occl: false });
      for (const z of [z0 + 0.08, z1 - 0.12]) for (const dx of [-0.15, 0.15]) box(41.36 + dx - 0.02, TY, z, 41.36 + dx + 0.02, TY + 0.9, z + 0.04, Fz('metal', zn), { occl: false });
    }
    colliders.push({ x0: 41.25, z0: 32.0, x1: 41.5, z1: 36.7 });
  }
  // 터널 몸통
  const TX0 = 40, TX1 = 185, NW = L.NICHE.w, ND = L.NICHE.d, NHY = TY + L.NICHE.h;
  {
    const zn = 'tunnel', R = { t: 'tunnelRun', zone: zn, yb: TY };
    box(TX0, TY, 32, L.BUFFER_X + 0.6, TY, 36.7, { top: Fz('trackRun', zn) });
    for (const rz of L.TUN.rail) box(TX0, TY, rz - 0.035, L.BUFFER_X + 0.3, TY + 0.15, rz + 0.035, { top: Fz('rail', zn), side: Fz('rail', zn) }, { occl: false });
    box(TX0, TC - 0.2, 33.99, TX1, TC - 0.18, 34.01, Fz('darkMetal', zn), { occl: false });   // 전차선
    face('pz', [42.6, TY, 32], [182.4, TC, 32], R);                                         // 남쪽 벽
    // 북쪽 벽(대피소 구멍) + 대피소
    let spans = [[TX0, TX1]];
    for (const nx of L.NICHES) { const g0 = nx - NW / 2, g1 = nx + NW / 2; spans = spans.flatMap(([p, q]) => g1 <= p || g0 >= q ? [[p, q]] : [[p, g0], [g1, q]].filter(([u, v]) => v - u > 1e-3)); }
    for (const [p, q] of spans) face('nz', [p, TY, 36.7], [q, TC, 36.7], R);
    face('px', [TX0, TY, 36.0], [TX0, TC, 36.7], R);                                        // 솔고개 쪽 벽 턱(z 36 → 36.7)
    face('ny', [TX0, TC, 32], [TX1, TC, 36.7], Fz('tunnel', zn));
    for (const nx of L.NICHES) {
      const a = nx - NW / 2, b = nx + NW / 2;
      face('nz', [a, NHY, 36.7], [b, TC, 36.7], R);
      box(a, TY, 36.7, b, TY, 36.7 + ND, { top: Fz('concrete', zn) });
      face('px', [a, TY, 36.7], [a, NHY, 36.7 + ND], Fz('tunnel', zn)); face('nx', [b, TY, 36.7], [b, NHY, 36.7 + ND], Fz('tunnel', zn));
      face('nz', [a, TY, 36.7 + ND], [b, NHY, 36.7 + ND], Fz('tunnel', zn)); face('ny', [a, NHY, 36.7], [b, NHY, 36.7 + ND], Fz('tunnel', zn));
      plate('nz', nx, NHY + 0.22, 36.685, 0.62, 0.25, { t: 'nicheSign', basic: true, basicK: 0.9 });
      halo('nz', nx, NHY + 0.22, 36.67, 1.0, 0.5, PALETTE.sign, 0.28);
      // 대피소 안: 비상 전화함(빨강) · 바닥 물 얼룩
      box(b - 0.35, TY + 1.0, 36.7 + ND - 0.12, b - 0.1, TY + 1.4, 36.7 + ND, { nz: { t: 'signal', zone: zn }, side: Fz('darkMetal', zn), top: Fz('darkMetal', zn), bot: null }, { occl: false });
      plate('py', nx, TY + 0.004, 37.2, 1.0, 0.7, Fz('stain2', zn));
      colliders.push({ x0: a - 0.2, z0: 36.7, x1: a, z1: 37.9 }, { x0: b, z0: 36.7, x1: b + 0.2, z1: 37.9 });
    }
    // 신호등(남쪽 벽) · 거리 안내판
    for (const x of [62, 176]) { plate('pz', x, -5.4, 32.02, 0.13, 0.13, { t: 'signal', basic: true }); box(x - 0.12, -5.65, 32.0, x + 0.12, -5.15, 32.08, Fz('darkMetal', zn), { occl: false }); halo('pz', x, -5.4, 32.03, 0.5, 0.5, 0xc42a22, 0.22); }
    plate('pz', 120, -5.4, 32.02, 0.13, 0.13, { t: 'signalY', basic: true });
    for (const [x, key, label] of [[48, 'tunE1', '빈터역 138m →'], [97, 'tunE2', '← 솔고개 55m   빈터역 88m →'], [150, 'tunE3', '← 솔고개 108m   빈터역 35m →']]) plate('pz', x, -4.7, 32.015, label.length > 12 ? 2.2 : 1.3, 0.3, Fz(plateTex(key, label, { w: label.length > 12 ? 112 : 64, bg: '#202a3a' }), zn));
    // 케이블 받침(남쪽 벽, 6m마다)
    for (let x = 45; x < 182; x += 6) box(x, -5.2, 32.0, x + 0.05, -4.9, 32.22, Fz('darkMetal', zn), { occl: false });
    // 바닥 웅덩이
    for (const x of [58, 77, 103, 129, 158, 171]) plate('py', x, TY + 0.003, 35.6 + ((x * 7) % 9) / 10, 1.4, 0.9, Fz('stain1', zn));
  }
  // 보선 작업차(멈춤): 바퀴·차대·짐칸·작은 운전석·짐(공구함·케이블·기름통)
  {
    const zn = 'tunnel', C = L.CART, cz = (C.z0 + C.z1) / 2;
    box(C.x0 + 0.2, TY + 0.15, C.z0 + 0.15, C.x1 - 0.2, TY + 0.5, C.z1 - 0.15, Fz('darkMetal', zn));
    for (const x of [C.x0 + 0.6, C.x1 - 0.6]) for (const z of L.TUN.rail) box(x - 0.3, TY + 0.05, z - 0.06, x + 0.3, TY + 0.55, z + 0.06, Fz('phone', zn));
    box(C.x0, TY + 0.5, C.z0, C.x1, TY + 0.95, C.z1, { top: Fz('darkMetal', zn), side: Fz('cartBody', zn), px: Fz('hazard', zn), nx: Fz('hazard', zn), bot: Fz('darkMetal', zn) });
    for (const z of [C.z0, C.z1 - 0.05]) box(C.x0, TY + 0.95, z, C.x1 - 1.1, TY + 1.25, z + 0.05, Fz('cartBody', zn), { occl: false });
    box(C.x1 - 1.1, TY + 0.95, C.z0, C.x1, TY + 2.35, C.z1, { all: Fz('cartBody', zn), bot: null });
    box(C.x1 - 1.12, TY + 1.55, C.z0 + 0.2, C.x1 - 1.1, TY + 2.1, C.z1 - 0.2, Fz('phone', zn));            // 운전석 창(검정)
    box(C.x1 - 0.6, TY + 2.35, cz - 0.08, C.x1 - 0.44, TY + 2.5, cz + 0.08, Fz('beacon', zn));             // 꺼진 경광등
    box(C.x0 + 0.3, TY + 0.95, C.z0 + 0.25, C.x0 + 0.95, TY + 1.3, C.z0 + 0.7, { all: Fz('signal', zn), bot: null });   // 공구함
    box(C.x0 + 1.3, TY + 0.95, cz + 0.2, C.x0 + 1.9, TY + 1.15, cz + 0.8, Fz('phone', zn));                // 케이블 뭉치
    box(C.x0 + 2.0, TY + 0.95, C.z0 + 0.3, C.x0 + 2.3, TY + 1.35, C.z0 + 0.55, Fz('pipePaint', zn));        // 기름통
    colliders.push({ x0: C.x0, z0: C.z0, x1: C.x1, z1: C.z1 });
  }

  // ════════════════════════════════════════════
  // 10. 빈터역(x 185..230): 마감 안 된 콘크리트, 비계·방수포·시멘트 포대, 막힌 계단('공사 중'), 북쪽 작은 역무실
  // ════════════════════════════════════════════
  const BY = -6, BD = L.BINTEO_DOOR;
  {
    const zn = 'binteo', RW = { t: RC, zone: zn, yb: BY };
    // 서쪽 끝 계단(선로 → 승강장, 동쪽으로 오름) + 옆 사각
    sideSteps(183.4, 185, TY, BY, 8, zn);
    box(182.4, TY, 30.3, 183.4, TY, 32, { top: Fz('concrete', zn) });
    wall(182.2, 30.1, 185, 30.3, TY, TC, { pz: { t: 'tunnelRun', zone: zn, yb: TY } });
    wall(182.2, 30.3, 182.4, 32, TY, TC, { px: { t: 'tunnelRun', zone: zn, yb: TY } });
    face('ny', [182.4, TC, 30.3], [185, TC, 32], Fz('tunnel', zn));
    box(182.5, TY + 0.85, 30.33, 184.95, TY + 0.89, 30.37, Fz('metal', zn), { occl: false });
    // 승강장 바닥 · 가장자리 · 선로 자리(차막이 너머는 잔해)
    box(185, BY, 26, 230, BY, 31.7, { top: Fz('screed', zn) });
    box(185, BY, 31.7, 230, BY, 32, { top: Fz('concrete', zn) });
    face('pz', [185, TY, 32], [230, BY, 32], RW);
    box(L.BUFFER_X + 0.6, TY, 32, 230, TY, 36.7, { top: Fz('rubble', zn) });
    let s = 9; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let x = 192; x < 229; x += 2.2 + r() * 2.5) { const w = 1.0 + r() * 1.4, h = 0.3 + r() * 0.7, z0 = 32.2 + r() * 1.5; box(x, TY, z0, x + w, TY + h, Math.min(36.6, z0 + 1.2 + r() * 2), { all: Fz('rubble', zn), bot: null }, { occl: false }); if (r() < 0.5) box(x + 0.2, TY + h, z0 + 0.3, x + 0.25, TY + h + 0.6, z0 + 0.35, Fz('darkMetal', zn), { occl: false }); }
    // 차막이(빨강·노랑 줄, 붉은 등)
    box(L.BUFFER_X, TY, 33.0, L.BUFFER_X + 0.6, TY + 1.1, 35.0, { nx: Fz('hazard', zn), side: Fz('darkMetal', zn), top: Fz('darkMetal', zn), bot: null });
    box(L.BUFFER_X - 0.05, TY + 0.55, 33.3, L.BUFFER_X, TY + 0.85, 34.7, Fz('signal', zn));
    plate('nx', L.BUFFER_X - 0.01, TY + 1.25, 34.0, 0.14, 0.14, { t: 'signal', basic: true }); halo('nx', L.BUFFER_X - 0.03, TY + 1.25, 34.0, 0.6, 0.6, 0xc42a22, 0.3);
    box(L.BUFFER_X + 0.1, TY + 1.1, 33.95, L.BUFFER_X + 0.14, TY + 1.25, 34.05, Fz('darkMetal', zn), { occl: false });
    colliders.push({ x0: L.BUFFER_X, z0: 32.9, x1: L.BUFFER_X + 0.6, z1: 35.1 });
    // 건너편 벽 · 끝 벽 · 천장
    face('nz', [185, TY, 36.7], [230, PT, 36.7], RW);
    face('nx', [230, TY, 26], [230, PT, 36.7], RW);
    colliders.push({ x0: 230, z0: 26, x1: 230.2, z1: 32 });
    face('ny', [185, PT, 26], [230, PT, 36.7], Fz(RC, zn));
    // 서쪽 끝 벽(x 185): 계단 통로·선로 위는 머리벽만
    face('px', [185, BY, 26], [185, PT, 30.3], RW);
    face('px', [185, TC, 30.3], [185, PT, 36.7], RW);
    colliders.push({ x0: 184.8, z0: 26, x1: 185, z1: 30.3 });
    // 뒷벽(z 26): 역무실 문 · 막힌 계단 입구
    const BG = X.binteoBackGaps || [], cutG = sp => { let out = sp; for (const [g0, g1] of BG) out = out.flatMap(([p, q]) => g1 <= p || g0 >= q ? [[p, q]] : [[p, g0], [g1, q]].filter(([u, v]) => v - u > 1e-3)); return out; };
    for (const [a, b] of cutG([[185, BD.x0], [BD.x1, 216], [220, 230]])) face('pz', [a, BY, 26], [b, PT, 26], RW);
    for (const [g0, g1, h] of BG) face('pz', [g0, BY + h, 26], [g1, PT, 26], RW);
    face('pz', [BD.x0, BY + L.DOOR_H, 26], [BD.x1, PT, 26], RW);
    for (const [a, b] of cutG([[185, 199.8], [212.2, 215.8], [220.2, 230]])) colliders.push({ x0: a, z0: 25.8, x1: b, z1: 26.0 });
    // 기둥(마감 안 됨, 몇 개는 철근이 삐죽)
    for (const x of [191, 197, 203, 209, 215, 221, 227]) {
      box(x - 0.3, BY, 28.6, x + 0.3, PT, 29.2, { side: RW, top: null, bot: null }, { col: true });
      if (x % 4 === 3) for (const dx of [-0.2, 0.15]) box(x + dx, PT - 0.5, 28.65, x + dx + 0.03, PT, 28.68, Fz('darkMetal', zn), { occl: false });
    }
    // 역명판(아직 안 단 것 하나는 기대 세움, 하나는 비닐에 반쯤)
    const sign = stationSignTex('binteoHunt', { name: '빈터', roman: 'Binteo', hanja: '空垈', prev: '안골', next: '', wear: 60, grime: true });
    plate('nz', 199, -4.35, 36.68, 2.4, 0.9, Fz(sign, zn));
    quad([[226.0, BY, 26.55], [228.4, BY, 26.55], [228.4, BY + 0.88, 26.05], [226.0, BY + 0.88, 26.05]], [[0, 0], [1, 0], [1, 1], [0, 1]], Fz(sign, zn));
    // 비계(x 188..196, 뒷벽 앞) + 늘어뜨린 방수포(숨는 곳: 그 뒤) + 발판
    for (const x of [188, 190, 192, 194, 196]) for (const z of [26.1, 27.3]) box(x - 0.025, BY, z - 0.025, x + 0.025, PT - 0.1, z + 0.025, Fz('metal', zn), { occl: false });
    for (const yy of [-5.0, -3.7, -2.6]) for (const z of [26.1, 27.3]) box(188, yy, z - 0.02, 196, yy + 0.04, z + 0.02, Fz('metal', zn), { occl: false });
    box(188, -3.66, 26.1, 196, -3.6, 27.3, { top: Fz('deskTop', zn), bot: Fz('deskTop', zn), side: Fz('deskSide', zn) }, { occl: false });
    for (const k of ['pz', 'nz']) face(k, [188.1, -5.45, 27.38], [195.9, -2.45, 27.38], Fz('tarp', zn));
    box(188.1, -2.5, 27.33, 195.9, -2.42, 27.4, Fz('tarp', zn), { occl: false });
    colliders.push({ x0: 187.95, z0: 26.0, x1: 196.05, z1: 27.42 });
    // 시멘트 포대 더미
    for (let k = 0; k < 9; k++) { const row = (k / 3) | 0, i = k % 3; const x0 = 197.25 + i * 0.72 + (row % 2) * 0.2, y0 = BY + row * 0.28; box(x0, y0, 26.15, x0 + 0.68, y0 + 0.28, 26.98, { pz: Fz('cementBag', zn), nz: Fz('cementBag', zn), top: Fz('cementBag', zn, { r: [0, 0, 1, 0.3] }), side: Fz('cementBag', zn), bot: null }, { occl: false }); }
    colliders.push({ x0: 197.2, z0: 26.1, x1: 199.6, z1: 27.0 });
    // 철근 다발 · 거푸집 판 · 작업등 삼각대 · 바닥 분필선
    for (let k = 0; k < 5; k++) box(200.0, BY + k * 0.03, 30.6 + k * 0.05, 207.5, BY + 0.03 + k * 0.03, 30.63 + k * 0.05, Fz('darkMetal', zn), { occl: false });
    for (let k = 0; k < 4; k++) box(212.0, BY + k * 0.04, 26.2, 214.4, BY + 0.03 + k * 0.04, 27.4, { top: Fz('deskTop', zn), side: Fz('deskSide', zn), bot: null }, { occl: false });
    colliders.push({ x0: 212.0, z0: 26.2, x1: 214.4, z1: 27.4 });
    for (const [dx, dz] of [[-0.3, -0.2], [0.3, -0.2], [0, 0.3]]) box(223.0 + dx * 0.5, BY, 30.0 + dz * 0.5, 223.03 + dx * 0.5, BY + 1.5, 30.03 + dz * 0.5, Fz('darkMetal', zn), { occl: false });
    box(222.85, BY + 1.5, 29.95, 223.2, BY + 1.75, 30.2, Fz('beacon', zn), { occl: false });
    for (let x = 187; x < 229; x += 3.1) plate('py', x, BY + 0.004, 31.2, 1.4, 0.06, Fz('sheet', zn));
    for (const [x, z, w] of [[194.5, 30.2, 1.6], [205.0, 28.0, 1.2], [219.0, 31.0, 1.4], [225.0, 29.0, 1.0]]) plate('py', x, BY + 0.005, z, w, w * 0.8, Fz('stain0', zn));
    // 막힌 계단(x 216..220, 북쪽으로 오르다 콘크리트 벽) + '공사 중' 판 + 현수막
    { const n = 13, za = 26, zb = 22.2, run = (za - zb) / n, rise = (BY + (za - zb) * 0.6 - BY) / n;
      for (let i = 0; i < n; i++) {
        const z0 = za - i * run, z1 = z0 - run, yt = BY + (i + 1) * rise, yr = BY + i * rise;
        quad([[216, yt, z0], [220, yt, z0], [220, yt, z1], [216, yt, z1]], [[0, 0], [4, 0], [4, 1], [0, 1]], Fz('stepTread', zn));
        quad([[216, yr, z0], [220, yr, z0], [220, yt, z0], [216, yt, z0]], [[0, 0], [4, 0], [4, 1], [0, 1]], Fz('stepRiser', zn));
      }
      const ytop = BY + (za - zb) * 0.6;
      for (const [x, k] of [[216, 'px'], [220, 'nx']]) face(k, [x, BY, 22.0], [x, PT + 2.2, 26], RW);
      face('pz', [216, ytop, 22.2], [220, PT + 2.2, 22.2], RW);
      quad([[216, PT, 26], [216, ytop + 2.4, 22.2], [220, ytop + 2.4, 22.2], [220, PT, 26]], [[0, 0], [0, 2], [2, 2], [2, 0]], Fz(RC, zn));
      colliders.push({ x0: 215.8, z0: 22.0, x1: 216, z1: 26 }, { x0: 220, z0: 22.0, x1: 220.2, z1: 26 }, { x0: 216, z0: 21.9, x1: 220, z1: 22.2 });
      plate('pz', 218, ytop + 1.0, 22.22, 1.6, 0.8, Fz('gongsaBoard', zn));
      box(216.05, BY + 0.95, 25.9, 219.95, BY + 1.0, 25.93, { all: Fz('hazard', zn) }, { occl: false });
      for (const x of [216.05, 219.95]) box(x - 0.03, BY, 25.88, x + 0.03, BY + 1.05, 25.95, Fz('metal', zn), { occl: false });
      plate('pz', 218, PT - 0.42, 26.03, 3.6, 0.68, Fz('banner', zn));
    }
    // 작업용 임시 형광등 전선(천장에서 늘어짐)
    for (let x = 188.5; x < 229; x += 6) box(x - 0.01, PT - 0.5, 28.99, x + 0.01, PT, 29.01, Fz('phone', zn), { occl: false });
  }
  // 빈터역 역무실(x 200..212, z 19..25.8)
  roomShell({ zone: 'binteo', x0: 200, x1: 212, z0: 19, z1: 25.8, y: BY, top: B2C, floor: 'screed', ceil: RC, wall: RC, sides: { n: { gaps: [[BD.x0, BD.x1, L.DOOR_H]] } } });
  {
    const zn = 'binteo', y = BY;
    box(202.5, y + 0.74, 19.2, 204.5, y + 0.78, 20.2, { top: Fz('deskTop', zn), side: Fz('deskSide', zn), bot: Fz('deskSide', zn) });
    box(202.55, y, 19.25, 203.1, y + 0.74, 20.15, { nz: Fz('deskFront', zn), side: Fz('deskSide', zn), top: null, bot: null });
    for (const [lx, lz] of [[204.42, 19.22], [204.42, 20.12]]) box(lx, y, lz, lx + 0.04, y + 0.74, lz + 0.04, Fz('darkMetal', zn), { occl: false });
    colliders.push({ x0: 202.5, z0: 19.2, x1: 204.5, z1: 20.2 });
    box(203.7, y + 0.42, 20.45, 204.15, y + 0.46, 20.9, Fz('chairFab', zn), { occl: false }); box(203.7, y + 0.46, 20.86, 204.15, y + 0.9, 20.9, Fz('chairFab', zn), { occl: false });
    box(204.1, y + 0.78, 19.4, 204.3, y + 0.98, 19.6, Fz('metal', zn), { occl: false });                    // 주전자
    box(210.5, y + 1.2, 19.0, 211.9, y + 1.24, 19.5, { top: Fz('deskTop', zn), bot: Fz('deskSide', zn), side: Fz('deskSide', zn) });   // 선반 + 안전모
    for (const x of [210.8, 211.4]) box(x - 0.15, y + 1.24, 19.1, x + 0.15, y + 1.4, 19.4, Fz('cartBody', zn), { occl: false });
    plate('pz', 207.0, y + 1.6, 19.01, 1.6, 1.0, Fz('notice', zn));
    blk(210.8, y, 24.8, 211.3, y + 0.6, 25.3, 'darkMetal', zn, { col: true });                           // 석유난로
    plate('nz', 202.0, y + 1.5, 25.79, 0.36, 0.5, Fz('paperInspect', zn));
    for (const [x, z, w] of [[206.0, 22.6, 1.4], [209.3, 20.6, 0.9]]) plate('py', x, y + 0.004, z, w, w * 0.8, Fz('stain1', zn));
    for (const x of [BD.x0 - 0.06, BD.x1]) box(x, y, 26.0, x + 0.06, y + L.DOOR_H + 0.06, 26.05, Fz('metal', zn), { occl: false });
    box(BD.x0 - 0.06, y + L.DOOR_H, 26.0, BD.x1 + 0.06, y + L.DOOR_H + 0.06, 26.05, Fz('metal', zn), { occl: false });
    plate('pz', (BD.x0 + BD.x1) / 2, y + L.DOOR_H + 0.3, 26.012, 0.8, 0.24, Fz('officePlate', zn));
  }
  makeDoor('binteoDoor', L.DOORS.binteoDoor);
  makeDoor('dormDoor', L.DOORS.dormDoor);

  // ════════════════════════════════════════════
  // 11. 숨는 곳(사물함 문짝 · 잡기 상자)
  // ════════════════════════════════════════════
  const hideSpots = L.HIDE.map(H => {
    const fy = floorAt(H.at[0], H.at[1]) ?? H.eye[1] - 1.5;
    const spot = { id: H.id, kind: H.kind, region: H.region, at: { x: H.at[0], z: H.at[1] }, eye: { x: H.eye[0], y: H.eye[1], z: H.eye[2] }, yaw: H.yaw, out: { x: H.at[0], z: H.at[1] }, y: fy };
    if (H.locker) { const lk = makeLocker(H); spot.setOpen = lk.setOpen; spot.mesh = lk.mesh; spot.progress = lk.progress; }
    else {
      const [cx, cy, cz, sx, sy, sz] = H.box;
      const hb = hitBox('hide:' + H.id, '숨기', cx, cy, cz, sx, sy, sz); hb.name = 'hit:hide:' + H.id;
      interact(hb, 'hide:' + H.id, '숨기'); spot.mesh = hb;
      if (H.door) { const d = doors[H.door]; spot.setOpen = f => d.setOpen(f); spot.door = H.door; spot.progress = d.progress; }
    }
    return spot;
  });

  // ════════════════════════════════════════════
  // 12. CCTV 카메라(실물) · 방송 스피커
  // ════════════════════════════════════════════
  for (const c of L.CCTV) {
    const p = new THREE.Vector3(...c.pos), t = new THREE.Vector3(...c.target), dir = t.clone().sub(p).normalize();
    const g = new THREE.Group(); g.name = 'cctv' + c.ch;
    const [zn, part] = zOf(p.x, p.y - 1, p.z);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 0.22), [0, 1, 2, 3, 4].map(() => zmat(zn, part, 'cctvBody')).concat([zmat(zn, part, 'cctvLens')]));
    body.position.copy(p).addScaledVector(dir, -0.16);
    body.lookAt(body.position.clone().sub(dir));
    const inStair = p.x > 14 && p.x < 18 && p.z > 16, ceil = inStair ? stairY(p.z) + 3 : p.y > -1 ? CH : p.x > 40 ? TC : PT, armH = Math.max(0.05, ceil - body.position.y);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.03, armH, 0.03), zmat(zn, part, 'darkMetal'));
    arm.position.set(body.position.x, body.position.y + armH / 2, body.position.z);
    for (const m of [body, arm]) { m.castShadow = m.receiveShadow = true; g.add(m); }
    root.add(g);
  }
  const speakers = {};
  for (const k in L.SPEAKERS) {
    const [x, y, z] = L.SPEAKERS[k]; speakers[k] = { x, y, z };
    const ceil = y > -1 ? CH : x > 40 && x < 185 ? TC : PT, zn = zOf(x, y - 0.5, z);
    const spk = solo('speaker:' + k, () => {
      box(x - 0.015, y + 0.12, z - 0.015, x + 0.015, ceil, z + 0.015, Fz('darkMetal', zn[0], { part: zn[1] }));
      box(x - 0.13, y - 0.1, z - 0.13, x + 0.13, y + 0.12, z + 0.13, { side: Fz('ceramic', zn[0], { part: zn[1] }), top: Fz('ceramic', zn[0], { part: zn[1] }), bot: Fz('phone', zn[0], { part: zn[1] }) });
    }, { zone: [zn[0], zn[1]] });
    root.add(spk);
  }

  // ── 다른 모드가 얹는 것(escape): 정적 면·문·장치. 형광등·라이트·마무리 전에(X.build 없으면 아무것도 안 함) ──
  const ext = X.build ? (X.build({ kit, THREE, L, Fz, blk, roomShell, makeDoor, doors, doorList, floorAt, addFloor: f => extraFloors.push(f), zoneOf: zOf, st, block, stairY, step, clamp, hideSpots, sh, scene }) || {}) : {};

  // ════════════════════════════════════════════
  // 13. 형광등 · 구역 라이트 · 터널 비상등 번짐
  // ════════════════════════════════════════════
  const fx = kit.fixture;   // (구역, x, y, z, alongX, part, tilt, em, o)
  for (const x of [2.2, 5.0]) for (const z of [1.9, 4.3]) fx('office', x, CH - 0.045, z);
  for (const z of [2.4, 5.4]) for (let x = 8.8, k = 0; x < 29.5; x += 2.4, k++) fx('concourse', x, CH - 0.045, z, true, x >= 18.5 ? 1 : 0, 0, z > 5 ? k % 2 === 0 : k === 0);
  for (const z of [9.3, 11.1]) fx('concourse', 27.0, CH - 0.045, z, false, 1, 0, z < 10);
  for (let x = 8.6; x < 23.6; x += 2.4) fx('gates', x, CH - 0.045, GATES.z);
  for (const z of [11.4, 14.4]) for (let x = 8.6; x < 23.6; x += 2.4) fx('paid', x, CH - 0.045, z);
  platformFixtures((zn, ...a) => { if (zn !== 'stairs') fx(zn, ...a); });                    // 승강장 줄만(계단은 hunt 모양에 맞춰 아래)
  { const sl = Math.atan((L.STAIRS.y[0] - L.STAIRS.y[1]) / (L.STAIRS.z[1] - L.STAIRS.z[0]));
    for (const z of [18.3, 19.7]) fx('stairs', 16, stairY(z) + 3 - 0.045, z, true, 0, sl);
    fx('stairs', 16, L.STAIRS.y[1] + 3 - 0.035, (L.STAIRS.z[1] + L.STAIRS.z[2]) / 2, true, 0, 0, true);
    for (const z of [22.7, 24.6]) fx('stairs', 16, stairY(z) + 3 - 0.045, z, true, 0, sl, z < 23); }
  for (const z of [9.0, 13.2]) fx('dorm', 3.45, CH - 0.045, z, true, 0, 0, z < 10);
  for (const x of [25.8, 28.4]) fx('restroom', x, CH - 0.045, 13.4, true, 0, 0, x < 27);
  for (const x of [4.0, 9.5]) for (const z of [20.6, 23.8]) fx('machine', x, B2C - 0.045, z, true, 0, 0, x < 5 && z < 21);
  for (const x of [22.0, 26.0]) fx('lounge', x, B2C - 0.045, 22.0, true, 0, 0, x < 23);
  for (const [x, z] of [[32.8, 20.65], [32.8, 23.6], [37.4, 21.4]]) fx('storage', x, B2C - 0.045, z, true, 0, 0, z < 21);
  // 터널 비상등(북쪽 벽, 대피소 위와 그 사이): 관 + 철망 등갓, 번짐은 아래 tunnelGlow
  const TUN_LAMPS = [47, 56, 70, 84, 97, 110, 123, 136, 150, 164, 177];
  for (const x of TUN_LAMPS) { fx('tunnel', x, -4.32, 36.55, true, 0, 0, true); box(x - 0.66, -4.4, 36.6, x + 0.66, -4.22, 36.7, Fz('darkMetal', 'tunnel'), { occl: false }); }
  fx('tunnel', -4.5, TC - 0.06, 31.1, true, 0, 0, true);                                         // 서쪽 점검 통로 하나
  fx('tunnel', -16, -4.32, 35.9, true, 0, 0, true);
  for (let x = 188.5; x < 229; x += 6) fx('binteo', x, PT - 0.55, 29.0, true, 0, ((x * 13) % 7 - 3) * 0.025, x < 200);
  for (const x of [203.5, 208.5]) fx('binteo', x, B2C - 0.045, 22.4, true, 0, 0, x < 205);
  if (ext.fixtures) ext.fixtures(fx);
  kit.buildTubes({ dead: ['concourse', 'paid', 'platform', 'machine', 'storage', 'binteo'], seed: 5 });
  // 터널 비상등 번짐(관 하나마다 벽·바닥): 구역 밝기·비상(붉은빛)에 맞춰 update가 색을 바꿈
  const tunGlow = solo('tunnelGlow', () => {
    for (const x of [...TUN_LAMPS]) { halo('nz', x, -4.32, 36.68, 2.6, 1.1, 0xffffff, 0.3); halo('nz', x, -4.32, 36.675, 0.9, 0.35, 0xffffff, 0.35); halo('py', x, TY + 0.01, 35.9, 3.4, 1.4, 0xffffff, 0.13); }
    halo('py', -4.5, -6 + 0.01, 31.1, 3.0, 1.6, 0xffffff, 0.16);
    halo('nz', -16, -4.32, 35.98, 2.6, 1.1, 0xffffff, 0.3);
  });
  const tunGlowMesh = tunGlow.children.find(m => m.isMesh); tunGlowMesh.material = tunGlowMesh.material.clone(); tunGlowMesh.material.name = 'tunnelGlow';
  root.add(tunGlow);
  const binGlow = solo('binteoGlow', () => { for (let x = 188.5; x < 229; x += 6) halo('py', x, BY + 0.01, 29.2, 3.4, 2.4, 0xffffff, 0.08); });
  const binGlowMesh = binGlow.children.find(m => m.isMesh); binGlowMesh.material = binGlowMesh.material.clone(); binGlowMesh.material.name = 'binteoGlow';
  root.add(binGlow);

  kit.zoneLights(X.lights ? Object.assign({}, LIGHTS, X.lights) : LIGHTS);
  Z.concourse.halfPos = new THREE.Vector3(13.0, 2.3, 3.8);
  Z.concourse.emPos = new THREE.Vector3(...EM.pos); Z.concourse.emDist = EM.dist;

  // ════════════════════════════════════════════
  kit.finish();
  // 바깥 계단 재질: 구역(대합실 동쪽) 채움을 받지 않음(손전등·가로등 번짐만)
  for (const t of ['screed', 'stepTread', 'stepRiser', 'outWall']) { const m = zmat('concourse', 1, t); m.userData.fillK = 0; }
  Z.concourse.apply();
  if (ext.afterFinish) ext.afterFinish();
  // 방 상자 덧대기(라이트가 벽 너머로 새지 않게)
  const clipLights = [], CLIPS = X.clip ? Object.assign({}, CLIP, X.clip) : CLIP;
  for (const zn in CLIPS) { const l = zn === 'beacon' ? beaconLight : Z[zn] && Z[zn].light; if (l) clipLights.push({ l, boxes: CLIPS[zn] }); }
  const rclip = installRoomClip(root, clipLights);

  // ════════════════════════════════════════════
  // 14. 걷기: floorAt(바닥 조각) · navFree(정적 충돌만, 문은 열린 것으로, 셔터 밖 없음)
  // ════════════════════════════════════════════
  // floorAt는 위(문·사물함 만들 때)에서도 쓰므로 함수 선언(hoisting)
  kit.motion(floorAt);
  // 정적 충돌 상자를 4m 칸에 나눠 담음(격자 만들 때 빠르게)
  const CB = 4, cbuck = new Map();
  for (const c of colliders) for (let i = Math.floor(c.x0 / CB); i <= Math.floor(c.x1 / CB); i++) for (let j = Math.floor(c.z0 / CB); j <= Math.floor(c.z1 / CB); j++) { const k = i + ',' + j; if (!cbuck.has(k)) cbuck.set(k, []); cbuck.get(k).push(c); }
  const OFF = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];
  function navFree(x, z, r = 0.3) {
    if (floorAtNav(x, z) == null) return false;
    for (const [ox, oz] of OFF) if (floorAtNav(x + ox * r, z + oz * r) == null) return false;
    const seen = new Set();
    for (let i = Math.floor((x - r) / CB); i <= Math.floor((x + r) / CB); i++) for (let j = Math.floor((z - r) / CB); j <= Math.floor((z + r) / CB); j++) {
      const list = cbuck.get(i + ',' + j); if (!list) continue;
      for (const c of list) { if (seen.has(c)) continue; seen.add(c); const qx = clamp(x, c.x0, c.x1), qz = clamp(z, c.z0, c.z1); if ((x - qx) ** 2 + (z - qz) ** 2 < r * r - 1e-6) return false; }   // 딱 r 거리(1장 역무실 문 1.0m 양쪽 0.3)는 지나감
    }
    return true;
  }

  // ── 자리별 숨기기(PVS): 그리기(render) 한 번마다 카메라 자리에서 안 보이는 자리의 면·물건을 잠깐 숨겼다가 끝나면 되돌림.
  //    렌더 밖(상호작용·손전등 가림 레이캐스트)에서는 늘 전부 보임. 버킷은 worldkit chunk 키(|@자리), 따로 만든 물건은 경계 상자 가운데로
  const pvsList = new Map(), pvsSkip = new Set([tunGlow, binGlow, lampGlow, beaconGlow, ...doorList.map(d => d.pivot), ...(ext.pvsSkip || [])]);   // 문짝은 양쪽에서 보이므로 늘 그림
  { const bb = new THREE.Box3(), bc = new THREE.Vector3();
    const add = (ck, o) => { if (!pvsList.has(ck)) pvsList.set(ck, []); pvsList.get(ck).push(o); };
    for (const o of root.children) {
      if (pvsSkip.has(o) || o.isLight) continue;
      const key = o.userData && o.userData.bucket;
      if (key) { const m = /\|@([^|]+)/.exec(key); if (m) add(m[1], o); continue; }
      if (/^(tubes:|fixtures:|halos|hit:)/.test(o.name)) continue;
      if (o.isMesh && o.material && o.material.visible === false) continue;
      bb.setFromObject(o); if (bb.isEmpty()) continue; bb.getCenter(bc);
      add(chk(bc.x, bc.y, bc.z), o);
    } }
  const pvs = { on: true, hidden: [], last: null, extra: new Set() };
  const _cp = new THREE.Vector3();
  const dOpen = id => { const d = doorList.find(q => q.id === id); return !!d && d.ang > 0.02; };
  // 문·계단으로만 보이는 자리 더하기
  function pvsExtra(cell, x, z, out) {
    out.clear();
    const mOpen = dOpen('machineDoor'), lOpen = dOpen('loungeDoor') || dOpen('storageDoor');
    if ((cell === 'a' || cell === 'c') && z > 8.5) out.add('p');                          // 유료 구역에서 계단 아래로
    if (cell === 'p' && Math.abs(x - 16) < 5) { out.add('a'); out.add('c'); }             // 계단 입구 앞에서 위로
    if (cell === 'p' || cell === 'w' || cell === 't0' || cell === 's') { if (mOpen) out.add('rm'); if (lOpen) out.add('rl'); }
    if ((cell === 'rm' && mOpen) || (cell === 'rl' && lOpen)) for (const k of ['s', 'p', 'w', 't0']) out.add(k);
    if (cell === 'rm' && mOpen && lOpen) out.add('rl');
    if (cell === 'rl' && lOpen && mOpen) out.add('rm');
    if (ext.pvsExtra) ext.pvsExtra(cell, x, z, out);
    return out;
  }
  const prevBefore = scene.onBeforeRender, prevAfter = scene.onAfterRender;
  scene.onBeforeRender = function (r, s, camera, rt) {
    if (prevBefore) prevBefore.call(this, r, s, camera, rt);
    if (!pvs.on || !camera) return;
    camera.getWorldPosition(_cp);
    const cell = chk(_cp.x, _cp.y, _cp.z);
    const vis = PVSS[cell], ex = pvsExtra(cell, _cp.x, _cp.z, pvs.extra);
    pvs.last = cell;
    if (!vis) return;
    for (const [ck, list] of pvsList) if (!vis.has(ck) && !ex.has(ck)) for (const o of list) if (o.visible) { o.visible = false; pvs.hidden.push(o); }
  };
  scene.onAfterRender = function (r, s, camera) {
    for (const o of pvs.hidden) o.visible = true;
    pvs.hidden.length = 0;
    if (prevAfter) prevAfter.call(this, r, s, camera);
  };

  // ════════════════════════════════════════════
  // 15. 매 프레임
  // ════════════════════════════════════════════
  const _c = new THREE.Color(), WARM = new THREE.Color(0xfff2d8), RED = new THREE.Color(PALETTE.emergency);
  let clock = 0;
  function update(dt = 1 / 60) {
    dt = clamp(dt || 0, 0, 0.1); clock += dt;
    block.tick(dt);
    updateZones(dt);
    st.tick(dt);
    for (const d of doorList) { d.ang = step(d.ang, d.target, d.speed, dt); d.pivot.rotation.y = d.th0 + d.s * d.ang; d.gap.visible = d.target !== 0; }
    for (const lk of lockerList) {
      lk.f = step(lk.f, lk.target, 7, dt);
      for (const { p, side } of lk.leaves) p.rotation.y = -side * lk.f * 1.75;
    }
    // 쇠창살: 0.45초에 걸쳐 바깥(승강장 쪽 +x)으로 확 젖혀짐
    if (lairSt.open && lairSt.t >= 0) { lairSt.t += dt; const k = Math.min(1, lairSt.t / 0.45); lairPivot.rotation.y = -1.25 * (1 - (1 - k) ** 3); lairG.rotation.z = 0.03 + 0.12 * k; }
    // 경광등: 1.1초에 한 바퀴 도는 듯 맥동
    if (sh.beacon) {
      sh.bt += dt; const ph = (sh.bt / 1.1) % 1, pulse = Math.pow(Math.max(0, Math.cos(ph * Math.PI * 2)), 3);
      beaconLight.intensity = BEACON.I * (0.15 + 0.85 * pulse);
      beaconMat.color.setRGB(0.35 + 0.65 * pulse, 0.12 + 0.3 * pulse, 0.05);
      beaconGlow.visible = true; if (beaconGlowMesh) beaconGlowMesh.material.color.setScalar(0.25 + 0.75 * pulse);
    }
    // 터널·빈터 번짐: 구역 밝기(깜빡임 포함) × 비상등이면 붉게
    const tz = Z.tunnel, tb = kit.zones.tunnel.bright();
    tunGlowMesh.material.color.copy(tz.em ? RED : WARM).multiplyScalar(tb * (tz.em ? 0.8 : 1));
    tunGlow.visible = tb > 0.01;
    const bz = Z.binteo, bb = kit.zones.binteo.bright();
    binGlowMesh.material.color.copy(bz.em ? RED : WARM).multiplyScalar(bb * (bz.em ? 0.7 : 1));
    binGlow.visible = bb > 0.01;
    if (ext.update) ext.update(dt);
    rclip.sync();
  }

  // ════════════════════════════════════════════
  // 16. world
  // ════════════════════════════════════════════
  // 1장 역무실 문을 doors 모양으로(상호작용 id는 1장 그대로 'officeDoor')
  {
    const od = st.officeDoor;
    doors.officeDoor = {
      id: 'officeDoor', pos: { x: L.DOORS.officeDoor.pos[0], z: L.DOORS.officeDoor.pos[1] }, w: L.DOORS.officeDoor.w, mesh: od.mesh, inside: 'office',
      open(loud) { st.doorSpeed(loud ? 16 : 7); return od.open(); },
      close(loud) { st.doorSpeed(loud ? 14 : 7); return od.close(); },
      isOpen: () => od.isOpen(),
      toggle(loud) { return od.isOpen() ? doors.officeDoor.close(loud) : doors.officeDoor.open(loud); },
      setOpen(f) { if (f > 0.5) od.open(); else od.close(); },
      lock: b => od.lock(b), isLocked: () => od.isLocked(),
      progress: () => st.doorAngle() / -2.5,
    };
  }
  const anchors = kit.anchorsOf(L.ANCHORS);
  const P3 = a => ({ x: a[0], y: a[1], z: a[2] });
  root.updateMatrixWorld(true);
  update(0);
  return kit.makeWorld({
    anchors, update, monitorMesh: st.monitorMesh, setClock: st.setClock, wallClock: { set: st.setClock, group: st.clock },
    officeDoor: st.officeDoor, emergencyGate: st.emergencyGate, chain: block.chain,
    navFree, regionOf: X.regionOf || L.regionOf, zoneAt: (x, y, z) => zOf(x, y, z)[0], zoneOf: zOf,
    doors, hideSpots,
    itemSpots: L.ITEM_SPOTS.map(s => ({ id: s.id, region: s.region, far: s.far, b2: s.b2, pos: P3(s.pos) })),
    throwSpots: L.THROW_SPOTS.map(s => ({ id: s.id, region: L.regionOf(s.pos[0], s.pos[2]), pos: P3(s.pos) })),
    noteSpots: L.NOTE_SPOTS.map(s => ({ id: s.id, region: s.region, pos: P3(s.pos) })),
    scrapSpots: L.SCRAP_SPOTS.map(s => ({ id: s.id, region: s.region, pos: P3(s.pos) })),
    exitPanel, shutter, paPanel, speakers, lair,
    exitZone: Object.assign({}, L.EXIT_ZONE),
    bounds: Object.assign({}, X.navBounds || L.BOUNDS), navBounds: Object.assign({}, X.navBounds || L.BOUNDS), floors: extraFloors.length ? [...extraFloors, ...L.FLOORS] : L.FLOORS,
    beaconLight,
    // 자리별 숨기기(성능): pvs.setOn(false)로 끔(검사·디버그), cellOf(x,y,z) = 그 점의 자리 이름
    pvs: { setOn(b) { pvs.on = !!b; }, isOn: () => pvs.on, cellOf: chk, last: () => pvs.last, cells: () => [...pvsList.keys()] },
    ...(ext.api || {}),
  });

  // ── 바닥 높이 ──
  function floorY(f, x, z) {
    if (typeof f.y === 'number') return f.y;
    switch (f.y) {
      case 'stairs': return stairY(z);
      case 'stepsE': return -6 - L.STEPS_E_DROP * (x - f.x0) / (f.x1 - f.x0);
      case 'stepsW': return TY + L.STEPS_E_DROP * (x - f.x0) / (f.x1 - f.x0);
      case 'binteoStairs': return -6 + (26 - z) * 0.6;
      case 'outStair': { const O = L.OUT_STAIR; return x <= O.x0 ? 0 : x >= O.x1 ? O.y1 : O.y1 * (x - O.x0) / (O.x1 - O.x0); }
    }
    return null;
  }
  function floorAtImpl(x, z, gate, nav) {
    for (const f of extraFloors) {
      if (x < f.x0 || x > f.x1 || z < f.z0 || z > f.z1) continue;
      const y = typeof f.y === 'function' ? f.y(x, z, nav) : f.y;
      if (y != null) return y;
    }
    for (const f of L.FLOORS) {
      if (x < f.x0 || x > f.x1 || z < f.z0 || z > f.z1) continue;
      if (f.gated && !gate) continue;
      return floorY(f, x, z);
    }
    return null;
  }
  function floorAt(x, z) { return floorAtImpl(x, z, sh.f >= L.SHUTTER.passAt); }
  function floorAtNav(x, z) { return floorAtImpl(x, z, false, true); }
}

// ── 방 상자 덧대기: 재질마다(MeshPhong) 점광원별로 '비추는 상자' 밖이면 그 빛을 0으로 (0.5m에 걸쳐 부드럽게) ──
// lights = [{ l: PointLight, boxes: [[min,max], [min,max]?] }]. 라이트 위치는 sync()가 월드 좌표로 유니폼에 옮김(비상등·절반 소등 때 자리가 바뀜)
function installRoomClip(root, lights) {
  const N = lights.length;
  if (!N) return { sync() {} };
  const U = {
    uRcPos: { value: lights.map(() => new THREE.Vector3()) },
    uRcMin: { value: [] }, uRcMax: { value: [] },
  };
  for (const { boxes } of lights) for (let k = 0; k < 2; k++) {
    const b = boxes[k];
    U.uRcMin.value.push(b ? new THREE.Vector3(...b[0]) : new THREE.Vector3(1e6, 1e6, 1e6));
    U.uRcMax.value.push(b ? new THREE.Vector3(...b[1]) : new THREE.Vector3(-1e6, -1e6, -1e6));
  }
  const HEAD = `varying vec3 vRcW;\nuniform vec3 uRcPos[ ${N} ];\nuniform vec3 uRcMin[ ${N * 2} ];\nuniform vec3 uRcMax[ ${N * 2} ];
float rcBox( vec3 p, vec3 a, vec3 b ) { vec3 d = max( max( a - p, p - b ), 0.0 ); return 1.0 - smoothstep( 0.0, 0.5, length( d ) ); }
float rcClip( vec3 lpv ) {
	vec3 lw = transpose( mat3( viewMatrix ) ) * ( lpv - viewMatrix[ 3 ].xyz );
	for ( int k = 0; k < ${N}; k ++ ) if ( distance( lw, uRcPos[ k ] ) < 0.05 ) return max( rcBox( vRcW, uRcMin[ 2 * k ], uRcMax[ 2 * k ] ), rcBox( vRcW, uRcMin[ 2 * k + 1 ], uRcMax[ 2 * k + 1 ] ) );
	return 1.0;
}\n`;
  const CHUNK = THREE.ShaderChunk.lights_fragment_begin.replace('getPointLightInfo( pointLight, geometryPosition, directLight );',
    'getPointLightInfo( pointLight, geometryPosition, directLight );\n\t\tdirectLight.color *= rcClip( pointLight.position );');
  const done = new Set();
  root.traverse(o => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || !m.isMeshPhongMaterial || done.has(m) || Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile')) continue;
      done.add(m);
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, U);
        sh.vertexShader = 'varying vec3 vRcW;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
#ifdef USE_INSTANCING
	vRcW = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xyz;
#else
	vRcW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
#endif`);
        sh.fragmentShader = HEAD + sh.fragmentShader.replace('#include <lights_fragment_begin>', CHUNK);
      };
      m.customProgramCacheKey = () => 'hunt-rclip' + N;
      m.needsUpdate = true;
    }
  });
  const _v = new THREE.Vector3();
  return {
    count: done.size,
    sync() { lights.forEach(({ l }, i) => U.uRcPos.value[i].copy(l.getWorldPosition(_v))); },
  };
}
