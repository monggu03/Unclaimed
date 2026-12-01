// 인수인계 / Unclaimed — 1장 솔고개역 (World 담당). chapter.buildWorld(js/ch1/index.js)
// 1985년에 지은 낡은 역. 공용 부품(js/worldkit.js)으로 짓는다: 정적인 면은 (구역, 반쪽, 텍스처)별로 한 메시로 합쳐 그린다.
// 조명: 구역마다 PointLight 1개 + 형광등 인스턴스 + 재질 emissive '채움'(긴 대합실이 한쪽만 밝지 않게).
// 1장 전용 API: officeDoor·emergencyGate·chain·monitorMesh·setClock·wallClock·zoneOf (SPEC world 계약 + 1장)
import * as THREE from 'three';
import { AREAS, CEILING, CHAIN_Z, CHAIN_Z as CHAIN_Z0, OFFICE, GATES, SHUTTER, ELEVATOR, ANCHORS, CCTV } from './data.js';
import { IDS, PALETTE } from '../const.js';
import { tex, OFFICE_ATLAS } from '../textures.js';
import { createKit } from '../worldkit.js';

const CH = CEILING;
export const ZONE_NAMES = ['office', 'concourse', 'gates', 'paid', 'stairs', 'platform'];
// 경계는 data.js AREAS·GATES에서 읽음. 형광등 그룹으로 면을 나누는 선: 대합실은 가운데에서 서/동, 개찰구 줄 앞뒤 1.5m가 'gates'
const SPLIT_X = [(AREAS.concourse.x0 + AREAS.concourse.x1) / 2], SPLIT_Z = [GATES.z - 1.5, GATES.z + 1.5];
const WALK_ZMAX = CHAIN_Z - 0.1;          // 계단참: 체인 10cm 앞까지
const STAIR = { x0: AREAS.stairs.x0, x1: AREAS.stairs.x1 };
const WALK_FLAT = [AREAS.office, AREAS.concourse, AREAS.paid, AREAS.toilet];   // 평평하게 걷는 곳(계단·계단참은 floorAt에서 따로)
// 대합실 비상등: 위치·거리·세기 배율(1.2 × 0.9)·붉은 채움
export const EM = { pos: [9.4, 2.45, 0.8], dist: 5.5, k: 1.08, fill: 0.6 };
// 바닥 유도등 번짐 판(벽·바닥): 크기(m)와 세기
const GUIDE_HALO = { w: 0.9, h: 0.5, kWall: 0.3, kFloor: 0.22 };
export const PLATFORM_CEIL = -2.2;                                  // 승강장 천장(선로 위까지). 터널 천장은 -3.2
// 계단·승강장 형광등 자리(1장 §6, 2장 승강장 블록이 같이 씀). fx(구역, x, y, z, alongX, part, tilt)
export function platformFixtures(fx, zones = {}) {
  const ZS = zones.stairs || 'stairs', ZP = zones.platform || 'platform', PT = PLATFORM_CEIL;
  const sl = Math.atan(0.6);
  for (const z of [17.2, 19.2]) fx(ZS, 16, stairFloor(z) + 3 - 0.04, z, true, 0, sl);
  fx(ZS, 16, -0.035, 22.0); fx(ZS, 16, stairFloor(24.6) + 3 - 0.05, 24.6, true, 0, Math.PI / 4);
  for (const z of [28.0, 30.4]) for (let x = 2.0; x < 39; x += 2.4) fx(ZP, x, PT - 0.045, z);
}
export const KEYBOX = { x0: 0.62, x1: 0.94, y0: 1.32, y1: 1.74 };   // 역무실 열쇠함(남쪽 벽 z 0, 남서쪽 구석)
const PILOT = 0xff7a1a;                                             // 스위치 표시등(주황 네온)

// 면 중심 → (구역, 반쪽). 대합실은 가운데(SPLIT_X) 기준 서쪽(0)/동쪽+화장실(1).
// 면 중심은 면에서 1cm 앞이라, 벽 두께(0.2)만큼 바깥 면도 그 공간 쪽에 들도록 여유를 둠(값은 예전 숫자와 같음)
export function zoneOf(x, y, z) {
  const A = AREAS;
  if (y < A.platform.y + 1.6 && z > A.stairs2.z1 - 0.6) return ['platform', 0];               // 승강장 + 아래 계단 끝
  if (z > A.stairs.z0 + 0.05 && x > A.stairs.x0 - 0.5 && x < A.stairs.x1 + 0.5) return ['stairs', 0];
  if (x < A.office.x1 && z < A.office.z1 + 0.3 && y > -1) return ['office', 0];
  const paidX = x >= A.paid.x0 - 0.1 && x <= A.paid.x1 + 0.3;
  if (paidX && z > SPLIT_Z[1]) return ['paid', 0];
  if (paidX && z > SPLIT_Z[0]) return ['gates', 0];
  return ['concourse', x >= SPLIT_X[0] ? 1 : 0];
}
// 계단 구간의 바닥 높이(보이는 계단 + 계단참 + 아래 계단). AREAS.stairs·landing·stairs2·platform에서
export function stairFloor(z) {
  const S = AREAS.stairs, LD = AREAS.landing, S2 = AREAS.stairs2;
  if (z <= S.z0) return S.yTop;
  if (z <= S.z1) return S.yTop + (S.yBottom - S.yTop) * (z - S.z0) / (S.z1 - S.z0);
  if (z <= LD.z1) return LD.y;
  if (z <= S2.z1) return S2.yTop + (S2.yBottom - S2.yTop) * (z - S2.z0) / (S2.z1 - S2.z0);
  return AREAS.platform.y;
}
// hunt: 계단 모양을 따로(위 계단 · 계단참 · 아래 계단). P = { z: [z0, 참 시작, 참 끝, z1], y: [y0, 참 y, 참 y, y1], n: [위 칸 수, 아래 칸 수] } → (z) → 바닥 높이
export function stairProfile(P) {
  const [z0, z1, z2, z3] = P.z, [y0, y1, y2, y3] = P.y;
  return z => z <= z0 ? y0 : z <= z1 ? y0 + (y1 - y0) * (z - z0) / (z1 - z0) : z <= z2 ? y1 : z <= z3 ? y2 + (y3 - y2) * (z - z2) / (z3 - z2) : y3;
}

// ════════════════════════════════════════════
// 승강장 블록: 위 계단 · 계단참(체인) · 아래 계단 · 승강장 · 선로 · 양 끝 터널 (예전 buildWorld §3·§4를 그대로 옮김)
// 1장은 buildWorld 안에서 같은 자리·같은 순서로 불러 예전과 똑같이 짓고, 2장(js/ch2/train.js)은 kit.solo 안에서 불러
// 따로 움직이는 그룹으로 쓴다(열차가 떠나면 블록이 -x로 흘러감).
//   o = { walkable: false        2장처럼 승강장을 걷는 장: 기둥·벤치·계단 벽 충돌을 kit.colliders 대신 돌려주는 cols에(장이 넣고 뺌),
//                                위 계단 꼭대기에 내려진 셔터, 승강장 천장 얼룩
//         parent: kit.root       따로 만드는 메시(손잡이·체인)를 붙일 곳
//         zones: { stairs, platform }   구역 이름(1장 = 'stairs'·'platform', 2장 = 둘 다 'platform')
//         chain: 'hung'|'fallen' 계단참 체인(1장 = 걸려 있음 + shake, 2장 = 바닥에 풀려 있음, 충돌 없음)
//         tunnelEnds: true       양 끝 터널 막음 면(x -20·60). 2장은 터널이 계속 이어지므로 false
//         ── hunt(js/hunt/world.js)가 더한 것 (기본값은 예전 그대로) ──
//         tunnels: true          양 끝 터널 구간(x -20..0, 40..60)과 깊은 곳 신호등. false면 안 지음(장이 따로)
//         trackX: [-20, 60]      선로 바닥·레일·전차선 x 범위
//         topShutter: true       walkable일 때 위 계단 꼭대기에 내려진 셔터(false = 계단이 유료 구역으로 열려 있음)
//         backDoors: [[x0, x1, h]]  뒷벽(z 26)에 뚫는 문 자리(바닥에서 h 높이까지 비움, 위는 같은 타일로 인방)
//         endGaps: { 0: [z0, z1, h], 40: [z0, z1, h] }  양 끝 벽(x 0·40)에 뚫는 통로 자리 + 끝 난간을 그 앞에서 끊음
//         risersBoth: false      계단 챌판을 양면으로(아래에서 올려다볼 때도 보이게)
//         stairs: null           계단 모양(stairProfile의 P). 없으면 1장 그대로(위 0.6 경사 · 참 z 21..23 · 아래 45°) }
// → { chain, tick(dt), cols }   tick = world.update에서 매 프레임(체인 흔들림)
export function buildPlatformBlock(kit, o = {}) {
  const { root, zmat, face, box, plate, quad, halo, colliders } = kit;
  const P = o.parent || root, ZS = (o.zones && o.zones.stairs) || 'stairs';
  const WT = 'wallTile', cols = [];
  // ── 계단 · 계단참 · 아래 계단 ──
  const SX0 = STAIR.x0, SX1 = STAIR.x1;
  function steps(z0, z1, y0, y1, n) {
    const run = (z1 - z0) / n, rise = (y0 - y1) / n;
    for (let i = 0; i < n; i++) {
      const za = z0 + i * run, zb = za + run, yt = y0 - (i + 1) * rise, yr = y0 - i * rise;
      quad([[SX0, yt, zb], [SX1, yt, zb], [SX1, yt, za], [SX0, yt, za]], [[0, 1], [4, 1], [4, 0], [0, 0]], 'stepTread');
      quad([[SX1, yt, za], [SX0, yt, za], [SX0, yr, za], [SX1, yr, za]], [[0, 0], [4, 0], [4, 1], [0, 1]], 'stepRiser');
      // hunt: 아래(승강장)에서 올려다봐도 디딤판 앞면이 보이게(1장 챌판은 위에서 보는 쪽만)
      if (o.risersBoth) quad([[SX0, yt, za], [SX1, yt, za], [SX1, yr, za], [SX0, yr, za]], [[0, 0], [4, 0], [4, 1], [0, 1]], 'stepRiser');
    }
  }
  const PR = o.stairs || null, SF = PR ? stairProfile(PR) : stairFloor;
  if (PR) {
    steps(PR.z[0], PR.z[1], PR.y[0], PR.y[1], PR.n[0]);
    box(SX0, PR.y[1], PR.z[1], SX1, PR.y[1], PR.z[2], { top: 'floorStone' });
    steps(PR.z[2], PR.z[3], PR.y[2], PR.y[3], PR.n[1]);
  } else {
    steps(16, 21, 0, -3, 20);
    box(SX0, -3, 21, SX1, -3, 23, { top: 'floorStone' });
    steps(23, 26, -3, -6, 18);
  }
  // 옆벽(경사를 따라 띠가 내려감)과 천장
  const SZ = PR ? PR.z : [16, 21, 23, 26];
  for (let i = 0; i + 1 < SZ.length; i++) {
    const za = SZ[i], zb = SZ[i + 1], fa = SF(za), fb = SF(zb);
    const uv = (z, y, f) => [z / 4, (y - f) / 3];
    // 서쪽 벽 안쪽(+x): 오른쪽 = -z
    quad([[SX0, fb - 0.3, zb], [SX0, fa - 0.3, za], [SX0, fa + 3, za], [SX0, fb + 3, zb]], [uv(-zb, fb - 0.3, fb), uv(-za, fa - 0.3, fa), uv(-za, fa + 3, fa), uv(-zb, fb + 3, fb)], WT);
    quad([[SX1, fa - 0.3, za], [SX1, fb - 0.3, zb], [SX1, fb + 3, zb], [SX1, fa + 3, za]], [uv(za, fa - 0.3, fa), uv(zb, fb - 0.3, fb), uv(zb, fb + 3, fb), uv(za, fa + 3, fa)], WT);
    quad([[SX0, fa + 3, za], [SX1, fa + 3, za], [SX1, fb + 3, zb], [SX0, fb + 3, zb]], [[SX0 / 2.4, za / 2.4], [SX1 / 2.4, za / 2.4], [SX1 / 2.4, zb / 2.4], [SX0 / 2.4, zb / 2.4]], 'ceilPanel');
  }
  (o.walkable ? cols : colliders).push({ x0: SX0 - 0.2, z0: 16, x1: SX0, z1: 26 }, { x0: SX1, z0: 16, x1: SX1 + 0.2, z1: 26 });
  // 손잡이(벽 따라 경사)
  const railMat = zmat(ZS, 0, 'metal');
  for (let i = 0; i + 1 < SZ.length; i++) for (const x of [SX0 + 0.07, SX1 - 0.07]) {
    const za = SZ[i] + (i === 0 ? 0.3 : 0), zb = SZ[i + 1], ya = SF(za) + 0.88, yb = SF(zb) + 0.88;
    const len = Math.hypot(zb - za, yb - ya), m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, len), railMat);
    m.position.set(x, (ya + yb) / 2, (za + zb) / 2); m.rotation.x = Math.atan2(ya - yb, zb - za); m.castShadow = m.receiveShadow = true; P.add(m);
  }
  // 체인 + '야간 출입 통제' 판
  const chain = new THREE.Group(); chain.name = 'chain';
  if (o.chain === 'fallen') fallenChain(kit, SX0, SX1, PR ? (PR.z[1] + PR.z[2]) / 2 : CHAIN_Z, PR ? PR.y[1] : -3);
  else { const linkMat = zmat(ZS, 0, 'metal'), n = 26, y0 = -3 + 0.95, sag = 0.28;
    const lg = new THREE.BoxGeometry(4 / n * 1.2, 0.05, 0.018);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, x = SX0 + t * (SX1 - SX0), y = y0 - sag * (1 - (2 * t - 1) ** 2);
      const m = new THREE.Mesh(lg, linkMat); m.position.set(x, y, CHAIN_Z);
      m.rotation.z = Math.atan(sag * (2 * t - 1)); m.rotation.x = i % 2 ? Math.PI / 2 : 0;
      m.castShadow = true; chain.add(m);
    }
    for (const x of [SX0 + 0.02, SX1 - 0.02]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 0.05), linkMat); e.position.set(x, y0, CHAIN_Z); chain.add(e); }
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.4), zmat(ZS, 0, 'chainSign'));
    sg.material.side = THREE.DoubleSide;
    sg.position.set(16, y0 - sag - 0.23, CHAIN_Z - 0.01); sg.rotation.y = Math.PI; sg.castShadow = true; sg.receiveShadow = true;
    const wire = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.05, 0.005), linkMat); wire.position.set(16, y0 - sag - 0.02, CHAIN_Z);
    chain.add(sg, wire);
  }
  P.add(chain);
  // chain.shake(strength=1): 누가 잡아당긴 듯 체인이 흔들리다 1.5초에 걸쳐 멈춤(가운데가 가장 크게, 양 끝 고리는 고정, 판은 따라 흔들림).
  // world.update(게임이 매 프레임 부름)가 진행. update가 안 불리는 곳(테스트 페이지 등)에서 부르면 자체 타이머(rAF)로.
  const CHAIN_SHAKE = { dur: 1.5, amp: 0.1, hz: 1.7 };
  const chainParts = chain.children.map(m => {
    const b = m.position.clone(), t = (b.x - SX0) / (SX1 - SX0);
    const w = m === chain.children[chain.children.length - 1] || m.geometry.type === 'PlaneGeometry' ? 1 : Math.max(0, 1 - (2 * t - 1) ** 2);
    return { m, base: b, rx: m.rotation.x, w };
  });
  const cshake = { t: 0, on: false, s: 1, self: false, last: 0 };
  let lastWorldUpd = -1e9;
  function chainTick(dt) {
    if (!cshake.on) return;
    cshake.t += dt;
    const done = cshake.t >= CHAIN_SHAKE.dur, k = done ? 0 : 1 - cshake.t / CHAIN_SHAKE.dur, env = k * k;
    const ph = cshake.t * Math.PI * 2 * CHAIN_SHAKE.hz, sw = CHAIN_SHAKE.amp * cshake.s * env * Math.sin(ph);
    const jit = 0.012 * cshake.s * env * Math.sin(ph * 2.7 + 1.3);
    const bob = 0.022 * cshake.s * env * Math.sin(ph * 2 + 0.4), roll = 0.16 * cshake.s * env * Math.sin(ph * 1.3 + 0.7);
    for (const p of chainParts) {
      p.m.position.z = p.base.z + (sw + jit * (1 - p.w)) * p.w;
      p.m.position.y = p.base.y + (Math.abs(sw) * 0.18 + bob) * p.w;   // 흔들리면 가운데가 들썩임(정면에서 봐도 읽히게)
      if (p.m.geometry.type === 'PlaneGeometry') { p.m.rotation.x = -sw * 2.2; p.m.rotation.z = roll; }   // 판이 앞뒤로 젖혀지고 좌우로 기우뚱
    }
    if (done) cshake.on = false;
  }
  chain.shake = (strength = 1) => {
    cshake.s = Math.max(0, Math.min(2, +strength || 0)); cshake.t = 0; cshake.on = cshake.s > 0;
    // 최근 0.25초 안에 world.update가 불렸으면 그쪽이 진행, 아니면 자체 타이머
    cshake.self = performance.now() - lastWorldUpd > 250;
    if (cshake.on && cshake.self && typeof requestAnimationFrame === 'function') {
      let prev = performance.now();
      const loop = now => { if (!cshake.on || !cshake.self) return; chainTick(Math.min(0.1, (now - prev) / 1000)); prev = now; if (cshake.on) requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }
    return true;
  };
  chain.isShaking = () => cshake.on;

  // ── 승강장 · 선로 · 터널 ──
  const PY = -6, PT = PLATFORM_CEIL, TY = AREAS.tracks.y;    // 바닥, 천장, 선로 바닥
  const [TX0, TX1] = o.trackX || [-20, 60];
  box(0, PY, 26, 40, PY, 31.7, { top: 'floorStone' });
  box(0, PY, 31.7, 40, PY, 32, { top: 'edge' });
  plate('py', 20, PY + 0.004, 31.15, 40, 0.3, 'tactile');
  face('pz', [0, TY, 32], [40, PY, 32], 'concrete');
  box(TX0, TY, 32, TX1, TY, 36, { top: 'track' });
  for (const rz of [34 - 0.72, 34 + 0.72]) box(TX0, TY, rz - 0.035, TX1, TY + 0.15, rz + 0.035, { top: 'rail', side: 'rail' }, { occl: false });
  box(TX0, -2.92, 33.99, TX1, -2.9, 34.01, 'darkMetal', { occl: false });           // 전차선
  box(0, PT, 26, 40, PT, 36, { bot: 'ceilPanel' });
  // 건너편 벽(z 36)
  face('nz', [0, TY, 36], [40, PY, 36], 'concrete');
  face('nz', [0, PY, 36], [40, -3, 36], { t: WT, yb: PY });
  face('nz', [0, -3, 36], [40, PT, 36], 'tileUpper');
  // 뒷벽(z 26) — 계단 입구 x 14..18 (+ hunt: backDoors 문 자리)
  const cutSpans = (spans, gaps) => { let out = spans; for (const [g0, g1] of gaps) out = out.flatMap(([a, b]) => g1 <= a || g0 >= b ? [[a, b]] : [[a, g0], [g1, b]].filter(([p, q]) => q - p > 1e-3)); return out; };
  const BD = o.backDoors || [];
  for (const [a, b] of cutSpans([[0, SX0], [SX1, 40]], BD)) { face('pz', [a, PY, 26], [b, -3, 26], { t: WT, yb: PY }); face('pz', [a, -3, 26], [b, PT, 26], 'tileUpper'); }
  for (const [a, b, h] of BD) { face('pz', [a, PY + h, 26], [b, -3, 26], { t: WT, yb: PY }); face('pz', [a, -3, 26], [b, PT, 26], 'tileUpper'); }
  box(SX0, -3, 25.8, SX1, PT, 26, { pz: 'tileUpper', bot: 'metal' });
  // 양 끝 벽 + 터널 입구 (+ hunt: endGaps 통로 자리)
  for (const [x, k] of [[0, 'px'], [40, 'nx']]) {
    const G = o.endGaps && o.endGaps[x];
    for (const [a, b] of G ? cutSpans([[26, 32]], [G]) : [[26, 32]]) face(k, [x, PY, a], [x, -3, b], { t: WT, yb: PY });
    if (G) face(k, [x, PY + G[2], G[0]], [x, -3, G[1]], { t: WT, yb: PY });
    face(k, [x, -3, 26], [x, PT, 32], 'tileUpper');
    face(k, [x, -3.2, 32], [x, PT, 36], 'concrete');
  }
  if (o.tunnels !== false) {
    for (const [x0, x1, endK, endX] of [[-20, 0, 'px', -20], [40, 60, 'nx', 60]]) {
      face('pz', [x0, TY, 32], [x1, -3.2, 32], 'tunnel');
      face('nz', [x0, TY, 36], [x1, -3.2, 36], 'tunnel');
      face('ny', [x0, -3.2, 32], [x1, -3.2, 36], 'tunnel');
      if (o.tunnelEnds !== false) face(endK, [endX, TY, 32], [endX, -3.2, 36], 'darkMetal');
    }
    // 터널 깊이 빨간 신호등 (발광)
    plate('nx', 57, -5.4, 35.9, 0.12, 0.12, { t: 'signal', basic: true }); plate('pz', 56.8, -5.4, 32.05, 0.12, 0.12, { t: 'signal', basic: true });
    plate('px', -17, -5.4, 35.9, 0.12, 0.12, { t: 'signal', basic: true });
  }
  // 기둥
  for (const x of [4, 10, 22, 28, 34]) { box(x - 0.3, PY, 27.3, x + 0.3, -3, 27.9, { side: { t: WT, yb: PY } }, { col: false }); box(x - 0.3, -3, 27.3, x + 0.3, PT, 27.9, { side: 'tileUpper' }); }
  // 벤치
  for (const x of [7, 25, 31]) { box(x - 0.9, PY + 0.42, 26.2, x + 0.9, PY + 0.46, 26.65, { top: 'benchSeat', side: 'metal' }); box(x - 0.9, PY + 0.5, 26.05, x + 0.9, PY + 0.88, 26.1, 'benchSeat'); for (const bx of [x - 0.8, x + 0.8]) box(bx - 0.03, PY, 26.25, bx + 0.03, PY + 0.42, 26.6, 'darkMetal', { occl: false }); }
  // 역명판·광고·표지
  for (const x of [8, 20, 32]) plate('nz', x, -4.35, 35.98, 2.4, 0.9, 'stationSign');
  for (const x of [5, 30]) plate('pz', x, -4.35, 26.02, 2.4, 0.9, 'stationSign');
  box(25.5, -5.3, 35.9, 26.5, -3.86, 36, { nz: null, side: 'lightbox', top: 'lightbox', bot: 'lightbox' }, { occl: false });
  plate('nz', 26.0, -4.58, 35.898, 0.92, 1.29, 'adAcademy');
  plate('pz', 16, -2.6, 26.005, 2.0, 0.4, 'guideYellow');
  plate('pz', 12.6, -5.55, 26.012, 0.5, 0.19, { t: 'exitGuide', basic: true });
  halo('pz', 12.6, -5.55, 26.012, GUIDE_HALO.w, GUIDE_HALO.h, PALETTE.sign, GUIDE_HALO.kWall); halo('py', 12.6, -6.0, 26.2, GUIDE_HALO.w, GUIDE_HALO.h, PALETTE.sign, GUIDE_HALO.kFloor);
  // 승강장 끝 난간
  for (const x of [0.7, 39.3]) {
    const G = o.endGaps && o.endGaps[x < 20 ? 0 : 40], z1 = G ? G[0] - 0.2 : 31.5;   // 끝 벽 통로 앞에서 끊음
    face('px', [x, PY, 26.2], [x, PY + 1.05, z1], 'railing', { occl: false });
    face('nx', [x, PY, 26.2], [x, PY + 1.05, z1], 'railing', { occl: false });
    for (let z = 26.2; z <= z1 + 0.01; z += (G ? (z1 - 26.2) / Math.ceil((z1 - 26.2) / 1.06) : 1.06)) box(x - 0.025, PY, z - 0.025, x + 0.025, PY + 1.07, z + 0.025, 'metal', { occl: false });
    if (G && o.walkable) cols.push({ x0: x - 0.04, z0: 26.0, x1: x + 0.04, z1 });
  }

  if (o.walkable) {
    // 기둥·벤치는 1장에선 충돌이 없었음(승강장을 못 걸음) → 걷는 장에서만
    for (const x of [4, 10, 22, 28, 34]) cols.push({ x0: x - 0.3, z0: 27.3, x1: x + 0.3, z1: 27.9 });
    for (const x of [7, 25, 31]) cols.push({ x0: x - 0.9, z0: 26.0, x1: x + 0.9, z1: 26.68 });
    // 위 계단 꼭대기(유료 구역 입구): 내려진 셔터 + 인방
    if (o.topShutter !== false) {
      box(SX0, 2.5, 15.9, SX1, 3.0, 16.1, { pz: WT, bot: 'metal', top: null });
      face('pz', [SX0, 0, 16.0], [SX1, 2.5, 16.0], 'shutter');
      box(SX0, 0, 15.98, SX1, 0.06, 16.06, 'darkMetal', { occl: false });
    }
    // 승강장 천장 얼룩(1장은 §2에서 붙임)
    for (const [x, z, k, w] of [[6.0, 29.0, 'ceilStain', 1.3], [20.6, 30.6, 'ceilHole', 0.6], [33.0, 27.6, 'ceilStain', 1.1], [12.0, 34.0, 'ceilStain', 1.4]])
      plate('ny', x, PT - 0.004, z, w, w * (k === 'ceilHole' ? 1 : 0.8), k);
  }
  return {
    chain, cols,
    tick(dt) { lastWorldUpd = performance.now(); if (cshake.on) { cshake.self = false; chainTick(dt); } },
  };
}
// 2장: 계단참 체인이 바닥에 풀려 있음(면 병합 — 메시를 따로 만들지 않음). 양 끝 고리는 벽에 남고 고리 하나씩 늘어짐
function fallenChain(kit, SX0, SX1, CHAIN_Z = CHAIN_Z0, y = -3) {
  const { box, plate } = kit;
  const n = 30;
  let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, x = SX0 + 0.3 + t * (SX1 - SX0 - 0.6), z = CHAIN_Z + 0.12 * Math.sin(t * 7.1) + (r() - 0.5) * 0.05;
    const w = 0.07, flat = i % 2 === 0;
    box(x - w, y, z - (flat ? 0.018 : 0.006), x + w, y + (flat ? 0.012 : 0.03), z + (flat ? 0.018 : 0.006), 'metal', { occl: false });
  }
  for (const [x, d] of [[SX0 + 0.02, 1], [SX1 - 0.02, -1]]) {
    box(x - 0.02, y + 0.91, CHAIN_Z - 0.025, x + 0.02, y + 0.99, CHAIN_Z + 0.025, 'metal', { occl: false });              // 벽 고리
    box(x + d * 0.005 - 0.008, y + 0.6, CHAIN_Z - 0.008, x + d * 0.005 + 0.008, y + 0.92, CHAIN_Z + 0.008, 'metal', { occl: false });   // 늘어진 고리
  }
  plate('py', 16.35, y + 0.008, CHAIN_Z + 0.32, 0.8, 0.4, { t: 'chainSign', rot: 0 });   // '야간 출입 통제' 판이 바닥에 엎어지지 않고 누워 있음
}

// ════════════════════════════════════════════
// 지하 1층(역무실 · 대합실 · 개찰구 · 유료 구역 · 화장실 앞): 1장 buildWorld §1·§2를 그대로 옮김.
// 1장은 o 없이 불러 예전과 똑같이 짓고, hunt(js/hunt/world.js)는 아래 o로 몇 군데만 바꿔 같은 역을 다시 씀.
//   o = { dormDoor: { x0, x1, h, wall }   역무실 북쪽 벽에 숙직실 문 자리(벽을 나눠 짓고, 숙직실 쪽 면 = wall 텍스처) — 문짝은 hunt가
//         lockers: false                  역무실 북쪽 사물함 묶음을 안 지음(hunt가 숨는 사물함으로 다시 지음)
//         shutter: 'moving'               출구 셔터 면·바닥 턱·충돌을 빼고(hunt가 움직이는 셔터를 따로) 벽·인방·통만 지음
//         toiletOpen: { x0, x1, h, wall } 화장실 앞 통로 북쪽 벽에 화장실 입구 + 남녀 문 판·픽토그램 빼기
//         gateGone: [k]                   뜯어 낸 개찰구 함 번호(0..9, x = 9.4 + 1.2k) — 그 함과 양옆 날개·충돌이 없음
//         gateFixed: true                 비상게이트가 열린 채 고정(E 대상·판정 상자 없음, 날개 충돌은 열린 자리)
//         noInteract: [id]                책상 물건 중 E 대상에서 뺄 id(모양은 그대로)
//         phone: false · keybox: false    책상 전화기 · 남서쪽 열쇠함을 안 지음(escape가 움직이는 것으로 다시 지음)
//         southDoor: { x0, x1, h, wall }   대합실 남쪽 벽에 문 자리(벽을 나눠 짓고, 바깥 쪽 면 = wall) — 문짝은 장이 }
// → { officeDoor, emergencyGate, monitorMesh, setClock, clock, doorSpeed(k), tick(dt) }   tick = world.update에서 매 프레임(문·게이트)
export function buildStation(kit, o = {}) {
  const { root, zmat, face, box, wall, plate, solo, interact, hitBox, halo, occluders, colliders, dynamicCols, interactables, seg } = kit;
  const keepI = id => !(o.noInteract && o.noInteract.includes(id));

  // ════════════════════════════════════════════
  // 1. 역무실 (x 0..7, z 0..6)
  // ════════════════════════════════════════════
  const O = AREAS.office, W = OFFICE.window, D = OFFICE.door, DK = OFFICE.desk;
  const PL = 'plaster', WT = 'wallTile';
  box(0, 0, 0, 7, 0, 6, { top: 'vinyl' });                                  // 바닥 (x 0..7)
  box(0, CH, 0, 6.9, CH, 6, { bot: 'texTile' });                            // 천장
  wall(-0.2, -0.2, 0, 6.2, 0, CH, { px: PL });                              // 서
  wall(-0.2, -0.2, 6.9, 0, 0, CH, { pz: PL });                              // 남
  if (o.dormDoor) {                                                         // 북(hunt: 숙직실 문 자리)
    const DD = o.dormDoor, f = { nz: PL, pz: DD.wall };
    wall(-0.2, 6.0, DD.x0, 6.2, 0, CH, f); wall(DD.x1, 6.0, 6.9, 6.2, 0, CH, f);
    box(DD.x0, DD.h, 6.0, DD.x1, CH, 6.2, { nz: PL, pz: DD.wall, bot: 'metal' });
  } else wall(-0.2, 6.0, 6.9, 6.2, 0, CH, { nz: PL });                      // 북
  // 동쪽 벽(x 6.9..7.1): 창(z 1.0..4.2, y 1.0..2.2)과 문(z 4.8..5.8)
  wall(6.9, 0, 7.1, W.z0, 0, CH, { nx: PL, px: WT, pz: PL });
  box(6.9, 0, W.z0, 7.1, W.y0, W.z1, { nx: PL, px: WT, top: 'metal' }, { col: true });
  box(6.9, W.y1, W.z0, 7.1, CH, W.z1, { nx: PL, px: WT, bot: 'metal' });
  wall(6.9, W.z1, 7.1, D.z0, 0, CH, { nx: PL, px: WT, nz: 'metal', pz: 'metal' });
  box(6.9, 2.1, D.z0, 7.1, CH, D.z1, { nx: PL, px: WT, bot: 'metal' });
  wall(6.9, D.z1, 7.1, 6.0, 0, CH, { nx: PL, px: WT, nz: 'metal' });
  // 창틀 + 유리
  box(6.88, W.y0 - 0.03, W.z0, 7.12, W.y0, W.z1, 'metal', { occl: false });
  box(6.97, W.y0, 2.98, 7.03, W.y1, 3.02, 'metal', { occl: false });
  for (const [a, b] of [[W.z0, W.z0 + 0.03], [W.z1 - 0.03, W.z1]]) box(6.95, W.y0, a, 7.05, W.y1, b, 'metal', { occl: false });
  const glassTex = tex('glass').clone(); glassTex.repeat.set(2, 1); glassTex.needsUpdate = true;
  const glassMat = new THREE.MeshPhongMaterial({ map: glassTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, shininess: 0, specular: 0x000000, color: 0x8d979c });
  glassMat.forceSinglePass = true;   // 투명 DoubleSide를 앞뒤 두 번 그리지 않음(얇은 유리 한 장이라 순서 문제 없음)
  { const g = new THREE.Mesh(new THREE.PlaneGeometry(W.z1 - W.z0, W.y1 - W.y0), glassMat); g.rotation.y = Math.PI / 2; g.position.set(7.0, (W.y0 + W.y1) / 2, (W.z0 + W.z1) / 2); g.name = 'officeGlass'; g.renderOrder = 2; root.add(g); }
  // 문틀(양쪽)
  for (const x of [6.86, 7.1]) { box(x, 0, D.z0 - 0.05, x + 0.04, 2.15, D.z0, 'metal', { occl: false }); box(x, 0, D.z1, x + 0.04, 2.15, D.z1 + 0.05, 'metal', { occl: false }); box(x, 2.1, D.z0 - 0.05, x + 0.04, 2.15, D.z1 + 0.05, 'metal', { occl: false }); }
  plate('px', 7.106, 2.28, (D.z0 + D.z1) / 2, 0.8, 0.24, 'officePlate');
  // 책상: 상판 + 서랍장 + 가림판
  box(DK.x0, DK.h - 0.04, DK.z0, DK.x1, DK.h, DK.z1, { top: 'deskTop', side: 'deskSide', bot: 'deskSide' }, { col: true });
  box(DK.x0 + 0.05, 0, DK.z1 - 0.5, DK.x1 - 0.05, DK.h - 0.04, DK.z1 - 0.03, { nx: 'deskFront', side: 'deskSide', top: null });
  box(DK.x1 - 0.08, 0.12, DK.z0 + 0.02, DK.x1 - 0.05, DK.h - 0.04, DK.z1 - 0.5, 'deskSide');
  for (const z of [DK.z0 + 0.03, DK.z0 + 0.07]) box(DK.x0 + 0.04, 0, z, DK.x0 + 0.08, DK.h - 0.04, z + 0.04, 'deskSide');
  // 사물함(북쪽 벽), 서류함(서쪽 벽), 소파, 탁자
  if (o.lockers !== false) box(1.4, 0, 5.55, 3.6, 1.85, 6.0, { nz: { t: 'locker', uv: 'f', ru: 4 }, side: 'deskSide', top: 'deskSide' }, { col: true });
  box(0, 0, 0.55, 0.42, 1.7, 1.9, { px: { t: 'filing', uv: 'f', ru: 2 }, side: 'deskSide', top: 'deskSide' }, { col: true });
  box(0, 0, 3.4, 0.75, 0.42, 4.9, { all: 'sofa', bot: null }, { col: true });
  box(0, 0.42, 3.4, 0.2, 0.82, 4.9, { all: 'sofa', bot: null });
  for (const z of [3.4, 4.75]) box(0.2, 0.42, z, 0.72, 0.58, z + 0.15, 'sofa');
  box(1.8, 0.66, 0.02, 2.9, 0.7, 0.55, { top: 'deskTop', side: 'deskSide' }, { col: true });
  for (const [x, z] of [[1.83, 0.05], [2.83, 0.05], [1.83, 0.48], [2.83, 0.48]]) box(x, 0, z, x + 0.04, 0.66, z + 0.04, 'deskSide', { occl: false });
  box(2.05, 0.7, 0.18, 2.23, 0.92, 0.36, 'metal', { occl: false });              // 주전자
  box(2.45, 0.7, 0.22, 2.53, 0.8, 0.3, 'ceramic', { occl: false });
  box(2.6, 0.7, 0.26, 2.68, 0.8, 0.34, 'ceramic', { occl: false });
  plate('pz', 3.9, 1.7, 0.012, 1.2, 0.9, 'notice');
  box(4.95, 0, 4.0, 5.25, 0.38, 4.3, 'bin', { occl: false });                   // 휴지통
  // 책상 위 전화기
  if (o.phone !== false) {
    box(6.3, DK.h, 2.95, 6.55, DK.h + 0.06, 3.2, 'phone', { occl: false });
    box(6.33, DK.h + 0.06, 2.96, 6.42, DK.h + 0.1, 3.19, 'phone', { occl: false });
  }
  // 역무실 소품(한 아틀라스 = 한 draw call): 근무 교대표, 2026 달력, 1985 안전 포스터, 노선도 액자, 열쇠함, 걸어 둔 근무복, 탁상 선풍기, 보온병·컵.
  // 문·창·스위치·책상 위 상호작용 물건·북서쪽 구석(어둑시니 자리)은 비워 둠. 전부 벽에 붙거나 가구 위라 걷는 길을 막지 않음(열쇠함만 충돌 상자)
  const OP = k => { const AW = 128, e = 0.06, [x, y, w, h] = OFFICE_ATLAS[k]; return { t: 'officeProps', r: [(x + e) / AW, 1 - (y + h - e) / AW, (x + w - e) / AW, 1 - (y + e) / AW] }; };
  {
    const solid = k => OP(k);
    // 근무 교대표(남쪽 벽, 책상 뒤) + 마커 받침
    box(4.8, 1.12, 0.0, 6.0, 1.87, 0.025, { pz: OP('board'), side: solid('alu'), top: solid('alu'), bot: solid('alu') }, { occl: false });
    box(4.95, 1.09, 0.0, 5.85, 1.12, 0.06, solid('tray'), { occl: false });
    // 달력(서쪽 벽, 서류함과 시계 사이)
    plate('px', 0.006, 1.5, 2.38, 0.34, 0.49, OP('calendar'));
    // 노선도 액자(서쪽 벽, 소파 위)
    box(0.0, 1.22, 3.62, 0.03, 1.77, 4.68, { px: OP('routeMap'), side: solid('wood'), top: solid('wood'), bot: solid('wood') }, { occl: false });
    // 북쪽 벽: 근무복(옷걸이 못), 안전 포스터
    box(4.13, 1.83, 5.95, 4.17, 1.87, 6.0, solid('hook'), { occl: false });
    plate('nz', 4.15, 1.47, 5.955, 0.52, 0.78, OP('uniform'));
    plate('nz', 5.02, 1.6, 5.995, 0.45, 0.7, OP('poster'));
    // 열쇠함: 남서쪽 구석(남쪽 벽, 서류함 옆). 문·조명 스위치와 방 반대편 — 처음 하는 사람이 문 옆 초록 함을 스위치로 착각했음(라운드 2)
    if (o.keybox !== false) {
      box(KEYBOX.x0, KEYBOX.y0, 0.0, KEYBOX.x1, KEYBOX.y1, 0.07, { pz: OP('keyBox'), side: solid('boxGreen'), top: solid('boxGreen'), bot: solid('boxGreen') }, { occl: false });
      colliders.push({ x0: KEYBOX.x0, z0: 0, x1: KEYBOX.x1, z1: 0.07 });
    }
    // 탁상 선풍기(서류함 위, 방 쪽을 봄)
    box(0.12, 1.7, 1.12, 0.32, 1.73, 1.32, solid('darkPlastic'), { occl: false });
    box(0.2, 1.73, 1.205, 0.235, 1.9, 1.235, solid('cream'), { occl: false });
    box(0.15, 1.88, 1.17, 0.27, 1.98, 1.27, solid('cream'), { occl: false });
    plate('px', 0.285, 1.96, 1.22, 0.3, 0.3, OP('fan'));
    // 보온병·머그컵(책상 남쪽 끝, 근무일지·모니터·전화로 가는 시선 밖)
    box(5.31, DK.h, 2.06, 5.39, DK.h + 0.26, 2.14, { side: OP('thermos'), top: solid('capRed'), bot: null }, { occl: false });
    box(5.33, DK.h + 0.26, 2.08, 5.37, DK.h + 0.29, 2.12, solid('capRed'), { occl: false });
    box(5.72, DK.h, 2.9, 5.79, DK.h + 0.09, 2.97, { side: OP('mug'), top: solid('coffee'), bot: null }, { occl: false });
  }

  // 모니터 (화면은 Render가 CCTV 텍스처를 붙이는 MeshBasic 판)
  const MON = ANCHORS.officeMonitor;
  const monitorGroup = solo('monitor', () => {
    const [mx, my, mz] = MON;
    box(mx - 0.12, my, mz - 0.13, mx + 0.12, my + 0.03, mz + 0.13, 'crtBody');
    box(mx - 0.03, my + 0.03, mz - 0.04, mx + 0.03, my + 0.1, mz + 0.04, 'crtBody');
    box(mx - 0.16, my + 0.1, mz - 0.26, mx + 0.12, my + 0.44, mz + 0.26, { nx: 'crtFront', side: 'crtBody', top: 'crtBody', bot: 'crtBody' });
    box(mx + 0.12, my + 0.15, mz - 0.18, mx + 0.32, my + 0.4, mz + 0.18, 'crtBody');
  }, { zone: ['office', 0] });
  root.add(monitorGroup);
  const monitorMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.2475), new THREE.MeshBasicMaterial({ map: tex('noSignal') }));
  monitorMesh.rotation.y = -Math.PI / 2;
  monitorMesh.position.set(MON[0] - 0.163, MON[1] + 0.275, MON[2]);
  monitorMesh.name = 'monitorScreen';
  root.add(monitorMesh);
  interact(monitorMesh, IDS.monitor, 'CCTV 보기');
  // 모니터 판정 상자(보이지 않음): 화면 판(0.44×0.25)만이 아니라 브라운관 몸통 전체. interactables(Map)는 화면 판 그대로
  { const [mx, my, mz] = MON, mh = hitBox(IDS.monitor, 'CCTV 보기', mx + 0.06, my + 0.26, mz, 0.56, 0.54, 0.62);
    mh.name = 'hit:monitorBody'; mh.userData.interact = monitorMesh.userData.interact; }
  // 의자 (서쪽에 등받이, 동쪽=창을 봄)
  const CHA = ANCHORS.officeChair;
  const chair = solo('chair', () => {
    const [cx, , cz] = CHA;
    box(cx - 0.23, 0.42, cz - 0.23, cx + 0.23, 0.5, cz + 0.23, 'chairFab');
    box(cx - 0.3, 0.55, cz - 0.21, cx - 0.25, 0.98, cz + 0.21, 'chairFab');
    box(cx - 0.29, 0.48, cz - 0.03, cx - 0.25, 0.56, cz + 0.03, 'darkMetal');
    box(cx - 0.025, 0.08, cz - 0.025, cx + 0.025, 0.42, cz + 0.025, 'darkMetal');
    box(cx - 0.28, 0.03, cz - 0.02, cx + 0.28, 0.07, cz + 0.02, 'darkMetal');
    box(cx - 0.02, 0.03, cz - 0.28, cx + 0.02, 0.07, cz + 0.28, 'darkMetal');
  }, { zone: ['office', 0] });
  root.add(chair);
  interact(chair, IDS.chair, 'CCTV 보기');
  // 책상 위 물건들
  const deskThing = (id, label, fn, hit) => { const g = solo(id, fn, { zone: ['office', 0] }); root.add(g); if (!keepI(id)) return g; interact(g, id, label); if (hit) { const h = hitBox(id, label, ...hit); interact(h, id, label); interactables.set(id, g); g.add(h); h.position.sub(g.position); } return g; };
  const CB = ANCHORS.clipboard, JN = ANCHORS.journal, RD = ANCHORS.radio, GB = ANCHORS.gateButton, SW = ANCHORS.officeSwitch, WC = ANCHORS.wallClock;
  deskThing(IDS.clipboard, '수칙지 보기', () => box(CB[0] - 0.12, CB[1] - 0.01, CB[2] - 0.16, CB[0] + 0.12, CB[1] + 0.005, CB[2] + 0.16, { top: { t: 'clipboard', rot: 1 }, side: 'deskTop', bot: null }));
  deskThing(IDS.journal, '근무일지 보기', () => box(JN[0] - 0.11, JN[1] - 0.01, JN[2] - 0.15, JN[0] + 0.11, JN[1] + 0.025, JN[2] + 0.15, { top: { t: 'journal', rot: 1 }, side: 'ceramic', bot: null }));
  deskThing(IDS.radio, '무전기', () => {
    box(RD[0] - 0.06, RD[1] - 0.01, RD[2] - 0.07, RD[0] + 0.06, RD[1] + 0.05, RD[2] + 0.07, 'deskSide');
    box(RD[0] - 0.02, RD[1] + 0.02, RD[2] - 0.035, RD[0] + 0.015, RD[1] + 0.21, RD[2] + 0.035, { nx: 'radio', side: 'phone', top: 'phone' });
    box(RD[0] - 0.005, RD[1] + 0.21, RD[2] + 0.012, RD[0] + 0.007, RD[1] + 0.33, RD[2] + 0.024, 'phone');
    box(RD[0] - 0.061, RD[1] + 0.02, RD[2] + 0.04, RD[0] - 0.05, RD[1] + 0.035, RD[2] + 0.06, 'signal');
  });
  deskThing(IDS.gateButton, '비상게이트 버튼', () => {
    box(GB[0] - 0.09, GB[1] - 0.01, GB[2] - 0.08, GB[0] + 0.09, GB[1] + 0.07, GB[2] + 0.08, { top: { t: 'gateBtn', rot: 1 }, side: 'deskSide', bot: null });
    box(GB[0] - 0.03, GB[1] + 0.07, GB[2] - 0.035, GB[0] + 0.03, GB[1] + 0.1, GB[2] + 0.025, { all: 'signal' });
  });
  // 조명 스위치(동쪽 벽 안쪽, 문 바로 왼쪽): 1985년식 3구 베이클라이트 판을 짙은 나무 받침에 올리고, 노출 배선 몰딩이 천장까지 올라감.
  // 크림 벽 위 짙은 사각 + 세로 줄이라 방 어디서든 '스위치'로 읽힘. 주황 표시등은 발광 번짐 판(라이트 아님)이라 불을 꺼도 보임.
  // 잡기 상자는 0.38×0.42(문 판정 z 4.8과 안 겹치게 z 4.31..4.69)
  const WX = 6.9;   // 동쪽 벽 안쪽 면
  deskThing(IDS.lightSwitch, '조명 스위치', () => {
    box(WX - 0.025, SW[1] - 0.14, SW[2] - 0.1, WX, SW[1] + 0.14, SW[2] + 0.1, { nx: OP('swBlock'), side: OP('wood'), top: OP('wood'), bot: OP('wood') });
    box(WX - 0.038, SW[1] - 0.09, SW[2] - 0.07, WX - 0.025, SW[1] + 0.09, SW[2] + 0.07, { nx: OP('switch3'), side: OP('darkPlastic'), top: OP('darkPlastic'), bot: OP('darkPlastic') });
  }, [WX - 0.11, SW[1], SW[2], 0.22, 0.42, 0.38]);
  // 배선 몰딩은 고정 소품(역무실 아틀라스 메시)에: 스위치 상호작용 상자(aim·원뿔 판정 중심)가 천장까지 늘어나지 않게
  box(WX - 0.016, SW[1] + 0.14, SW[2] - 0.018, WX, CH, SW[2] + 0.018, { nx: OP('conduit'), side: OP('conduit'), top: null, bot: null }, { occl: false });
  { const lampY = SW[1] + 0.09 - 0.18 * 2.5 / 18;   // 판 텍스처 위에서 2.5px = 표시등 창
    halo('nx', WX - 0.038, lampY, SW[2], 0.04, 0.03, PILOT, 1.6);    // 표시등 알(가까이서 점)
    halo('nx', WX - 0.038, lampY, SW[2], 0.15, 0.12, PILOT, 0.2);    // 번짐(160×90 어둠 속에서도 2~3칸 주황 점)
  }
  // 벽시계 + 바늘
  const clock = new THREE.Group(); clock.name = 'wallClock';
  { const face = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.035, 16), [zmat('office', 0, 'darkMetal'), zmat('office', 0, 'clock'), zmat('office', 0, 'darkMetal')]);
    face.rotation.z = -Math.PI / 2; face.castShadow = face.receiveShadow = true; clock.add(face);
    // 원기둥 윗면 UV는 원형으로 0..1 → 시계 텍스처가 그대로 앉음
  }
  const handMat = zmat('office', 0, 'phone');
  const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.085, 0.016).translate(0, 0.035, 0), handMat);
  const minHand = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.125, 0.011).translate(0, 0.055, 0), handMat);
  hourHand.position.x = 0.022; minHand.position.x = 0.028;
  clock.add(hourHand, minHand);
  clock.position.set(WC[0] + 0.0175, WC[1], WC[2]);
  root.add(clock);
  // o.snap: 시침을 정확히 그 시 눈금에(분만큼 안 넘어감) — 방탈출판 열쇠함 번호(멈춘 시계를 읽는 퍼즐)가 저해상도에서 헷갈리지 않게
  //   이때 읽기 쉽게 한 번 모양도 바꿈: 시계 1.5배, 시침은 짧고 굵게, 분침은 길고 빨갛게(일직선이 돼도 어느 쪽이 시침인지 보이게)
  let puzzleLook = false;
  function setClock(text, o = {}) {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(text || '')); if (!m) return;
    const h = +m[1] % 12, mi = +m[2];
    if (o && o.snap && !puzzleLook) {
      puzzleLook = true;
      clock.scale.setScalar(1.5);
      hourHand.scale.set(1, 0.85, 2.6);
      minHand.scale.set(1, 1.22, 1.15);
      minHand.material = new THREE.MeshPhongMaterial({ color: 0xa81c1c, emissive: 0x2a0505, shininess: 4 });
    }
    minHand.rotation.x = -mi / 60 * Math.PI * 2;
    hourHand.rotation.x = -(h + (o && o.snap ? 0 : mi / 60)) / 12 * Math.PI * 2;
  }
  setClock('00:30');

  // 역무실 문 (여닫이, 바깥(+x)으로 열림, 경첩 z=5.8)
  // 열린 각 약 143°: 문짝이 바깥 벽 쪽으로 젖혀져 문간 앞(대합실 ↔ 개찰구 길)을 가로막지 않음. 열린 문짝은 충돌에서 빠지므로
  // 사람이 지나가는 자리에 문짝이 서 있지 않게(라운드 3: 93° → 143°, 드나들다 문짝·문틀에 걸린다는 플레이테스트)
  const DOOR_OPEN = -2.5;
  const doorPivot = new THREE.Group(); doorPivot.name = 'officeDoorPivot';
  doorPivot.position.set(7.0, 0, D.z1);
  const doorPanel = solo('officeDoor', () => box(-0.025, 0, -(D.z1 - D.z0) + 0.01, 0.025, 2.08, -0.01, { px: 'doorOut', nx: 'doorIn', side: 'deskSide', top: 'deskSide' }), { zone: ['concourse', 0] });
  // 안쪽 면은 역무실 채움을 받게
  doorPanel.children.forEach(m => { if (m.material.name.includes('doorIn')) m.material = zmat('office', 0, 'doorIn'); });
  { const lever = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.025, 0.12).translate(0, 0, -0.06), zmat('concourse', 0, 'metal')); lever.position.set(0.045, 1.0, -0.88); doorPanel.add(lever); const lv2 = lever.clone(); lv2.position.x = -0.045; doorPanel.add(lv2); }
  doorPivot.add(doorPanel); root.add(doorPivot);
  occluders.push(...doorPanel.children.filter(m => m.isMesh));
  interact(doorPanel, IDS.officeDoor, '문 열기/닫기');
  const door = { ang: 0, target: 0, locked: false, L: D.z1 - D.z0, speed: 7 };   // speed: 여닫는 빠르기(hunt: 세게 열면 빠르게)
  const officeDoor = {
    open() { if (door.locked) return false; door.target = DOOR_OPEN; return true; },
    close() { door.target = 0; return true; },
    isOpen() { return door.target !== 0; },
    lock(b) { door.locked = !!b; },
    isLocked() { return door.locked; },
    mesh: doorPanel,
  };
  // 충돌은 닫혀 있거나 닫히는 중인 문짝만(열린·열리는 문짝은 빠짐). 닫히는 문짝에 끼이면 canStep이 빠져나가게 해 줌
  dynamicCols.push(() => { if (door.target !== 0) return null; const a = door.ang; return seg(7.0, D.z1, 7.0 - Math.sin(a) * door.L, D.z1 - Math.cos(a) * door.L, 0.03); });
  // 문간 판정 상자(보이지 않음, 문이 열렸을 때만 켬): 젖혀진 문짝은 역무실 안에서 벽에 가려 안 보이므로 빈 문간을 봐도 '문 닫기'가 뜨게.
  // interactables(Map)는 문짝 그대로
  const doorGap = hitBox(IDS.officeDoor, '문 열기/닫기', 7.0, 1.04, (D.z0 + D.z1) / 2, 0.2, 2.08, D.z1 - D.z0);
  doorGap.name = 'hit:officeDoorGap'; doorGap.userData.interact = doorPanel.userData.interact; doorGap.visible = false;

  // ════════════════════════════════════════════
  // 2. 대합실 / 개찰구 / 유료 구역 / 화장실 앞
  // ════════════════════════════════════════════
  box(7, 0, 0, 30, 0, 8, { top: 'floorStone' });
  box(7, 0, 8, 24, 0, 16, { top: 'floorStone' });
  box(24, 0, 8, 25, 0, 8.2, { top: 'floorStone' });
  box(25, 0, 8, 29, 0, 12, { top: 'floorStone' });
  box(7, CH, 0, 30, CH, 8, { bot: 'ceilPanel' });
  box(7, CH, 8, 24, CH, 16, { bot: 'ceilPanel' });
  box(24, CH, 8, 29, CH, 12, { bot: 'ceilPanel' });
  wall(6.9, 6.0, 7.1, 16.2, 0, CH, { px: WT });                               // 대합실·유료 구역 서쪽
  if (o.southDoor) {                                                         // 남쪽(escape: 환승통로 문 자리)
    const SD = o.southDoor, f = { pz: WT, nz: SD.wall };
    wall(6.9, -0.2, SD.x0, 0, 0, CH, { pz: WT }); wall(SD.x1, -0.2, 30.2, 0, 0, CH, { pz: WT });
    box(SD.x0, SD.h, -0.2, SD.x1, CH, 0, Object.assign({ bot: 'metal' }, f));
  } else wall(6.9, -0.2, 30.2, 0, 0, CH, { pz: WT });                         // 남쪽
  // 동쪽 벽 + 셔터
  wall(30, -0.2, 30.2, SHUTTER.z0, 0, CH, { nx: WT, pz: 'metal' });
  wall(30, SHUTTER.z1, 30.2, 8.2, 0, CH, { nx: WT, nz: 'metal' });
  box(30, 2.6, SHUTTER.z0, 30.2, CH, SHUTTER.z1, { nx: WT });
  if (o.shutter !== 'moving') {
    face('nx', [29.98, 0.08, SHUTTER.z0], [29.98, 2.6, SHUTTER.z1], 'shutter');
    box(29.9, 0, SHUTTER.z0, 29.98, 0.09, SHUTTER.z1, 'darkMetal', { col: true });
    colliders.push({ x0: 29.85, z0: SHUTTER.z0, x1: 30.05, z1: SHUTTER.z1 });
  }
  box(29.72, 2.6, SHUTTER.z0 - 0.05, 30, 2.98, SHUTTER.z1 + 0.05, 'metal');
  plate('nx', 29.715, 2.79, 4.0, 0.64, 0.32, { t: 'exitSign', basic: true });
  halo('nx', 29.70, 2.79, 4.0, 1.9, 0.95, PALETTE.sign, 0.55);
  // 북쪽 짜투리, 유료 구역 동쪽, 화장실 앞 통로
  wall(23.9, 8.0, 25.0, 8.2, 0, CH, { nz: WT });
  wall(29.0, 8.0, 30.2, 8.2, 0, CH, { nz: WT });
  wall(24.0, 8.2, 24.2, 16.2, 0, CH, { nx: WT });
  wall(24.8, 8.2, 25.0, 12.2, 0, CH, { px: WT });
  wall(29.0, 8.2, 29.2, 12.2, 0, CH, { nx: WT });
  if (o.toiletOpen) {                                                       // hunt: 통로 끝 화장실 입구(화장실 쪽 면 = wall)
    const TO = o.toiletOpen, f = { nz: WT, pz: TO.wall };
    wall(24.8, 12.0, TO.x0, 12.2, 0, CH, f); wall(TO.x1, 12.0, 29.2, 12.2, 0, CH, f);
    box(TO.x0, TO.h, 12.0, TO.x1, CH, 12.2, { nz: WT, pz: TO.wall, bot: 'metal' });
  } else wall(24.8, 12.0, 29.2, 12.2, 0, CH, { nz: WT });
  // 유료 구역 북쪽 벽: 계단 입구(x 14..18), 엘리베이터(x 20.5..22)
  wall(6.9, 16.0, STAIR.x0, 16.2, 0, CH, { nz: WT, px: WT });
  wall(STAIR.x1, 16.0, ELEVATOR.x0, 16.2, 0, CH, { nz: WT, nx: WT, px: 'metal' });
  wall(ELEVATOR.x1, 16.0, 24.2, 16.2, 0, CH, { nz: WT, nx: 'metal' });
  box(STAIR.x0, 2.5, 16.0, STAIR.x1, CH, 16.2, { nz: WT, bot: 'metal', pz: WT });
  box(ELEVATOR.x0, 2.25, 16.0, ELEVATOR.x1, CH, 16.2, { nz: WT, bot: 'metal' });
  colliders.push({ x0: ELEVATOR.x0, z0: 15.95, x1: ELEVATOR.x1, z1: 16.2 });
  // 엘리베이터: 문 + 틀 + 버튼 + '점검 중' 종이
  plate('nz', (ELEVATOR.x0 + ELEVATOR.x1) / 2, 1.1, 16.05, ELEVATOR.x1 - ELEVATOR.x0, 2.2, 'elevDoor', { occl: true });
  box(ELEVATOR.x0 - 0.06, 0, 15.93, ELEVATOR.x0 + 0.04, 2.3, 16.0, 'metal', { occl: false });
  box(ELEVATOR.x1 - 0.04, 0, 15.93, ELEVATOR.x1 + 0.06, 2.3, 16.0, 'metal', { occl: false });
  box(ELEVATOR.x0 - 0.06, 2.2, 15.93, ELEVATOR.x1 + 0.06, 2.3, 16.0, 'metal', { occl: false });
  plate('nz', 21.05, 1.52, 16.035, 0.33, 0.44, 'paperInspect');
  plate('nz', 22.2, 1.1, 15.995, 0.1, 0.2, 'elevPanel');
  box(21.1, 2.36, 15.97, 21.4, 2.46, 16.0, 'darkMetal', { occl: false });
  // 기둥
  for (const [x, z] of [[11.0, 4.0], [25.0, 4.0], [11.0, 12.6], [21.0, 12.6]]) wall(x - 0.35, z - 0.35, x + 0.35, z + 0.35, 0, CH, WT);
  // 표지: 역명판(남쪽 벽, 유료 구역 서쪽 벽), 타는 곳, 유도등
  plate('pz', 14.0, 2.1, 0.02, 2.4, 0.9, 'stationSign');
  plate('px', 7.12, 2.1, 12.2, 2.4, 0.9, 'stationSign');
  box(13.75, 2.55, 0, 14.25, 2.58, 0.03, 'metal', { occl: false });
  plate('nz', 16.0, 2.75, 15.995, 1.8, 0.4, 'guideNavy');
  plate('pz', 21.6, 0.45, 0.012, 0.5, 0.19, { t: 'exitGuide', basic: true });
  plate('px', 7.112, 0.45, 14.2, 0.5, 0.19, { t: 'exitGuide', basic: true });
  // 바닥 유도등: 벽과 바닥에 초록 빛 웅덩이
  // (라운드 2: 초록 번짐이 표지보다 커서 '색 포인트'가 과했음 → 판 0.9×0.5, 세기 .3/.22)
  halo('pz', 21.6, 0.45, 0.012, GUIDE_HALO.w, GUIDE_HALO.h, PALETTE.sign, GUIDE_HALO.kWall); halo('py', 21.6, 0.0, 0.2, GUIDE_HALO.w, GUIDE_HALO.h, PALETTE.sign, GUIDE_HALO.kFloor);
  halo('px', 7.112, 0.45, 14.2, GUIDE_HALO.w, GUIDE_HALO.h, PALETTE.sign, GUIDE_HALO.kWall); halo('py', 7.3, 0.0, 14.2, GUIDE_HALO.h, GUIDE_HALO.w, PALETTE.sign, GUIDE_HALO.kFloor);
  // 가짜 광고: 바랜 치과 (라이트박스)
  box(9.5, 0.98, 0, 10.5, 2.4, 0.08, { pz: null, side: 'lightbox', top: 'lightbox', bot: 'lightbox' }, { occl: false });
  plate('pz', 10.0, 1.69, 0.082, 0.92, 1.29, { t: 'adDentist', glow: 0.2 });   // 바랜 라이트박스: 불이 아직 약하게 들어옴
  halo('pz', 10.0, 1.69, 0.09, 1.9, 2.0, 0xb9cfd4, 0.16); halo('py', 10.0, 0.0, 0.55, 1.6, 1.1, 0xb9cfd4, 0.1);
  // 발권기 + 교통카드 충전기
  box(17.55, 0, 0, 18.45, 1.72, 0.55, { pz: 'ticketFront', side: { t: 'machineSide', uv: 'f' }, top: 'darkMetal' }, { col: true });
  box(18.65, 0, 0, 19.45, 1.6, 0.5, { pz: 'chargerFront', side: { t: 'machineSide', uv: 'f' }, top: 'darkMetal' }, { col: true });
  plate('pz', 19.05, 1.27, 0.502, 0.6, 0.33, { t: 'screenGlow', basic: true, basicK: 0.55 });
  // 벤치(남쪽 벽, 북쪽을 봄)
  { const [bx] = ANCHORS.bench;
    box(bx - 1.0, 0.42, 0.2, bx + 1.0, 0.46, 0.68, { top: 'benchSeat', side: 'metal', bot: 'darkMetal' }, { col: true });
    box(bx - 1.0, 0.5, 0.08, bx + 1.0, 0.9, 0.13, { pz: { t: 'benchSeat', rot: 1, uv: 'f' }, side: 'metal' });
    for (const x of [bx - 0.92, bx, bx + 0.92]) { box(x - 0.03, 0, 0.25, x + 0.03, 0.42, 0.62, 'darkMetal', { occl: false }); box(x - 0.02, 0.42, 0.1, x + 0.02, 0.9, 0.16, 'darkMetal', { occl: false }); }
    colliders.push({ x0: bx - 1.0, z0: 0, x1: bx + 1.0, z1: 0.68 });
  }
  box(26.3, 0, 0.05, 26.7, 0.62, 0.45, 'bin', { col: true, occl: false });
  // 음료 자판기(남쪽 벽, 휴지통 옆): 진열창만 켜져 있어 어둠 속에서 차갑게 빛남
  box(27.2, 0, 0.0, 28.25, 1.82, 0.78, { pz: { t: 'vendFront', glow: 0.6 }, side: 'vendSide', top: 'vendSide', bot: null }, { col: true });
  box(27.17, 1.82, 0.0, 28.28, 1.9, 0.8, 'vendSide');
  // 바닥 웅덩이는 약하게(.3은 바닥에 흰 판처럼 떴음, 라운드 2 → .14), 벽 번짐은 그대로
  halo('py', 27.72, 0.0, 1.3, 1.8, 1.3, 0xd8e2dc, 0.14); halo('pz', 27.72, 1.1, 0.0, 2.4, 2.6, 0xd8e2dc, 0.14);
  // 개찰구: 함(10대: x 9.4 + 1.2k), 통로 9곳(units), 날개, 비상게이트, 난간
  const GZ0 = GATES.z - 0.65, GZ1 = GATES.z + 0.65;
  const gone = new Set(o.gateGone || []), cabX = k => GATES.units[0] - 0.6 + k * 1.2;
  for (let k = 0; k <= GATES.units.length; k++) {
    if (gone.has(k)) continue;
    const x = cabX(k);
    box(x - 0.13, 0, GZ0, x + 0.13, 1.0, GZ1, { side: 'gateSide', px: 'gateSide', nx: 'gateSide', top: 'gateTop', pz: 'gateEnd', nz: 'gateEnd', bot: null }, { col: true });
  }
  for (const ux of GATES.units) {
    if ([...gone].some(k => Math.abs(cabX(k) - ux) < 0.7)) continue;     // 뜯어 낸 함 양옆 통로는 날개도 없음
    for (const s of [-1, 1]) box(ux + s * 0.47 - (s > 0 ? 0.43 : 0), 0.45, GATES.z - 0.012, ux + s * 0.47 + (s < 0 ? 0.43 : 0), 0.92, GATES.z + 0.012, { pz: 'gateFlap', nz: 'gateFlap', side: 'gateFlap', top: 'gateFlap' }, { occl: false });
    colliders.push({ x0: ux - 0.48, z0: GATES.z - 0.05, x1: ux + 0.48, z1: GATES.z + 0.05 });
  }
  const EG = GATES.emergency;
  box(EG.x0 - 0.06, 0, GATES.z - 0.06, EG.x0 + 0.06, 1.05, GATES.z + 0.06, 'metal', { col: true, occl: false });
  // 서쪽 난간(x 7.1..7.74), 동쪽 난간(마지막 함 ~ x 24)
  const lastCab = GATES.units[GATES.units.length - 1] + 0.6 + 0.13;
  for (const [a, b] of [[7.1, EG.x0 - 0.06], [lastCab, 24.0]]) {
    face('pz', [a, 0, GATES.z], [b, 1.0, GATES.z], 'railing', { occl: false });
    face('nz', [a, 0, GATES.z], [b, 1.0, GATES.z], 'railing', { occl: false });
    for (let x = a; x <= b + 0.01; x += Math.max(0.6, (b - a) / Math.ceil((b - a) / 1.0))) box(x - 0.025, 0, GATES.z - 0.025, x + 0.025, 1.02, GATES.z + 0.025, 'metal', { occl: false });
    colliders.push({ x0: a, z0: GATES.z - 0.06, x1: b, z1: GATES.z + 0.06 });
  }
  // 비상게이트 날개 (경첩 x0, 유료 구역(+z)으로 열림)
  const gatePivot = new THREE.Group(); gatePivot.name = 'emergencyGatePivot';
  gatePivot.position.set(EG.x0 + 0.06, 0, GATES.z);
  const gateLeafLen = EG.x1 - EG.x0 - 0.12;
  const gateLeaf = solo('emergencyGate', () => {
    box(0, 0.12, -0.02, gateLeafLen, 0.96, 0.02, { pz: 'emGate', nz: { t: 'emGate', flipU: false }, side: 'metal', top: 'metal', bot: 'metal' });
    box(0, 0.08, -0.03, 0.05, 1.0, 0.03, 'metal');
  }, { zone: ['gates', 0] });
  gatePivot.add(gateLeaf); root.add(gatePivot);
  if (!o.gateFixed) {
    // 판정 상자(보이지 않음): 날개 전체 + '비상' 글씨를 넉넉히(위에서 내려다봐도, 비스듬히 봐도 E가 뜨게)
    const gateHit = hitBox(IDS.emergencyGate, '비상게이트', (EG.x0 + EG.x1) / 2, 0.62, GATES.z, gateLeafLen + 0.16, 1.24, 0.5);
    interact(gateLeaf, IDS.emergencyGate, '비상게이트'); interact(gateHit, IDS.emergencyGate, '비상게이트');
    interactables.set(IDS.emergencyGate, gateLeaf);
    gateLeaf.add(gateHit); // 판정 상자는 날개와 함께 (열려도 문짝을 보면 닫을 수 있게) — 위치는 아래에서 보정
    gateHit.position.set(gateLeafLen / 2, 0.62, 0);
    // 게이트 자리 전체(기둥~첫 함): 열려 있을 때 빈 통로를 봐도 '닫기'가 뜨게. 날개 상자와 같은 id
    { const gx0 = EG.x0 - 0.14, gx1 = EG.x1 + 0.04;
      const gf = hitBox(IDS.emergencyGate, '비상게이트', (gx0 + gx1) / 2, 0.65, GATES.z, gx1 - gx0, 1.3, 0.56); gf.name = 'hit:emergencyGateFrame';
      gf.userData.interact = gateLeaf.userData.interact;   // interactables(Map)는 날개 그대로
    }
  }
  const egate = { ang: 0, target: 0 };
  if (o.gateFixed) { egate.ang = egate.target = -Math.PI / 2; gatePivot.rotation.y = egate.ang; }   // hunt: 열린 채 고정
  const emergencyGate = {
    open() { egate.target = -Math.PI / 2; return true; },
    close() { egate.target = 0; return true; },
    isOpen() { return egate.target !== 0; },
    mesh: gateLeaf,
  };
  dynamicCols.push(() => { const a = egate.ang, hx = EG.x0 + 0.06, hz = GATES.z; return seg(hx, hz, hx + Math.cos(a) * gateLeafLen, hz - Math.sin(a) * gateLeafLen, 0.04); });
  // 화장실 앞 통로: 양쪽 문(닫힘), 픽토그램, 배수구 (hunt: 문 판 대신 통로 끝 입구)
  if (!o.toiletOpen) {
    plate('px', 25.005, 1.02, 10.9, 0.9, 2.04, 'toiletDoor', { occl: true });
    plate('nx', 28.995, 1.02, 10.9, 0.9, 2.04, 'toiletDoor', { occl: true });
    plate('px', 25.01, 2.32, 10.9, 0.3, 0.3, 'toiletSignM');
    plate('nx', 28.99, 2.32, 10.9, 0.3, 0.3, 'toiletSignW');
  }
  plate('py', 27.0, 0.004, 11.3, 0.2, 0.2, 'drain');
  // 바닥 얼룩
  { let s = 11; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const spots = [[9, 1.2], [15.5, 2.5], [21, 1.0], [24.2, 1.1], [27.5, 6.0], [11, 6.8], [19, 5.5], [13.5, 10.5], [18.5, 14.5], [22.5, 15.2], [16, 15.0], [27.2, 10.8], [26.4, 8.8], [8.2, 14.5], [3.5, 1.2], [5.6, 4.6], [1.0, 5.3]];
    for (const [x, z] of spots) { const w = 0.6 + r() * 0.9, d = 0.5 + r() * 0.8; plate('py', x, 0.004 + r() * 0.002, z, w, d, ['stain0', 'stain1', 'stain2'][(r() * 3) | 0]); }
  }

  // 천장 얼룩·빠진 패널(반복 무늬가 보이지 않게 따로 붙임)
  for (const [x, z, k, w] of [[10.2, 3.0, 'ceilStain', 1.2], [16.8, 6.0, 'ceilHole', 0.6], [22.6, 2.2, 'ceilStain', 0.9], [27.0, 5.4, 'ceilStain', 1.4], [13.4, 12.0, 'ceilStain', 1.0], [19.8, 14.4, 'ceilHole', 0.6], [26.6, 10.2, 'ceilStain', 1.0], [9.6, 9.0, 'ceilStain', 0.8], [2.4, 3.4, 'ceilStain', 0.9], [5.6, 0.9, 'ceilStain', 0.6]])
    plate('ny', x, CH - 0.004, z, w, w * (k === 'ceilHole' ? 1 : 0.8), k);
  for (const [x, z, k, w] of [[6.0, 29.0, 'ceilStain', 1.3], [20.6, 30.6, 'ceilHole', 0.6], [33.0, 27.6, 'ceilStain', 1.1], [12.0, 34.0, 'ceilStain', 1.4]])
    plate('ny', x, -2.2 - 0.004, z, w, w * (k === 'ceilHole' ? 1 : 0.8), k);

  // 문·게이트 움직임(world.update가 매 프레임). 문 빠르기는 door.speed(1장 = 7)
  function tick(dt) {
    const step = (cur, tgt, sp) => { const d = tgt - cur; return Math.abs(d) < 1e-3 ? tgt : cur + d * Math.min(1, dt * sp); };
    door.ang = step(door.ang, door.target, door.speed); doorPivot.rotation.y = door.ang; doorGap.visible = door.target !== 0;
    egate.ang = step(egate.ang, egate.target, 6); gatePivot.rotation.y = egate.ang;
  }
  return {
    officeDoor, emergencyGate, monitorMesh, setClock, clock, tick,
    doorSpeed(k) { door.speed = k; },     // hunt: 세게 연 문은 빠르게
    doorAngle: () => door.ang,
  };
}

export function buildWorld(scene) {
  const kit = createKit(scene, { zones: ZONE_NAMES, zoneOf, splitX: SPLIT_X, splitZ: SPLIT_Z, em: { fill: EM.fill, k: EM.k } });
  const { root, Z, zmat, updateZones } = kit;

  // ════════════════════════════════════════════
  // 1·2. 지하 1층 (buildStation — hunt도 같이 씀)
  // ════════════════════════════════════════════
  const st = buildStation(kit);
  const { officeDoor, emergencyGate, monitorMesh, setClock, clock } = st;

  // ════════════════════════════════════════════
  // 3·4. 승강장 블록: 계단 · 계단참 · 아래 계단 · 승강장 · 선로 · 터널 (buildPlatformBlock — 2장 열차도 같이 씀)
  // ════════════════════════════════════════════
  const SX0 = STAIR.x0, SX1 = STAIR.x1, PT = PLATFORM_CEIL;
  const block = buildPlatformBlock(kit);
  const chain = block.chain;

  // ════════════════════════════════════════════
  // 5. CCTV 카메라(실물)
  // ════════════════════════════════════════════
  for (const c of CCTV) {
    const p = new THREE.Vector3(...c.pos), t = new THREE.Vector3(...c.target), dir = t.clone().sub(p).normalize();
    const g = new THREE.Group(); g.name = 'cctv' + c.ch;
    const [zn, part] = zoneOf(p.x, p.y - 1, p.z);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 0.22), [zmat(zn, part, 'cctvBody'), zmat(zn, part, 'cctvBody'), zmat(zn, part, 'cctvBody'), zmat(zn, part, 'cctvBody'), zmat(zn, part, 'cctvBody'), zmat(zn, part, 'cctvLens')]);
    body.position.copy(p).addScaledVector(dir, -0.16);
    body.lookAt(body.position.clone().sub(dir));   // +z가 렌즈 반대 → 렌즈(-z 면, 재질 5)가 앞으로
    const ceil = p.y > -1 ? CH : PT, armH = ceil - body.position.y;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.03, armH, 0.03), zmat(zn, part, 'darkMetal'));
    arm.position.set(body.position.x, body.position.y + armH / 2, body.position.z);
    for (const m of [body, arm]) { m.castShadow = m.receiveShadow = true; g.add(m); }
    root.add(g);
  }

  // ════════════════════════════════════════════
  // 6. 형광등 · 구역 라이트
  // ════════════════════════════════════════════
  const fx = kit.fixture;   // (구역, x, y, z, alongX, part, tilt, em)
  for (const x of [2.2, 5.0]) for (const z of [1.9, 4.3]) fx('office', x, CH - 0.045, z);
  // 대합실 비상등(em): 역무실 창 시선(z≈2.5)과 겹치는 남쪽 줄은 창 위에 가리는 첫 칸만, 나머지는 북쪽 줄 한 칸 걸러 → 창밖 손님 머리 뒤에 빨간 점이 '눈'처럼 겹치지 않게
  for (const z of [2.4, 5.4]) for (let x = 8.8, k = 0; x < 29.5; x += 2.4, k++) fx('concourse', x, CH - 0.045, z, true, x >= 18.5 ? 1 : 0, 0, z > 5 ? k % 2 === 0 : k === 0);
  for (const z of [9.3, 11.1]) fx('concourse', 27.0, CH - 0.045, z, false, 1, 0, z < 10);
  for (let x = 8.6; x < 23.6; x += 2.4) fx('gates', x, CH - 0.045, GATES.z);
  for (const z of [11.4, 14.4]) for (let x = 8.6; x < 23.6; x += 2.4) fx('paid', x, CH - 0.045, z);
  platformFixtures(fx);
  // 고장 난 관은 대합실·유료 구역·승강장에만(씨앗 5)
  kit.buildTubes({ dead: ['concourse', 'paid', 'platform'], seed: 5 });
  // 구역 라이트: [위치, 세기, 거리, 감쇠, 채움]. 천장에서 0.7m 아래(2.3): 천장 바로 밑(2.55)이면 천장에 하얀(비상 땐 붉은) 얼룩이 맺힘
  const LY = 2.3;
  const LIGHTS = {
    office: [[3.6, LY, 3.0], 5.5, 8, 1.2, 0.20],
    concourse: [[19.5, LY, 3.8], 9, 12.5, 1.0, 0.17],
    gates: [[15.0, LY, 8.3], 6.5, 9.5, 1.0, 0.17],
    paid: [[15.5, LY, 12.8], 7, 10, 1.0, 0.16],
    stairs: [[16.0, -0.4, 20.6], 4.5, 7.5, 1.0, 0.15],
    platform: [[33.5, -2.7, 29.0], 10, 15, 1.0, 0.19],
  };
  kit.zoneLights(LIGHTS);
  Z.concourse.halfPos = new THREE.Vector3(13.0, LY, 3.8);
  // 비상등: 역무실 창 밖 손님(7.45, 2.6) 바로 뒤 대합실 쪽에서 → 역광 실루엣. 거리는 짧게(7.5m): 라이트는 벽을 못 막으니 역무실 안까지 붉게 새지 않게
  // (라운드 2) 기둥(11,4)이 화면에서 가장 밝은 빨강이 되던 것: 라이트를 창 쪽 남쪽 벽 가까이(9.4, 2.45, 0.8: 0.5면 벽 광고 위에 붉은 얼룩), 거리 5.5m, 세기 ×0.9, 채움 .6
  Z.concourse.emPos = new THREE.Vector3(...EM.pos); Z.concourse.emDist = EM.dist;

  // ════════════════════════════════════════════
  kit.finish();
  // 문·게이트도 그 자리 구역 채움을 받도록 이미 zmat로 만듦

  // ───────── 걷기 ─────────
  const inR = (a, x, z) => x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1;
  function floorAt(x, z) {
    for (const a of WALK_FLAT) if (inR(a, x, z)) return a.y;
    if (x >= SX0 && x <= SX1 && z >= AREAS.stairs.z0 && z <= WALK_ZMAX) return stairFloor(z);   // 계단 → 계단참(체인 앞까지)
    return null;
  }
  kit.motion(floorAt);

  // ───────── 앵커 ─────────
  const anchors = kit.anchorsOf(ANCHORS);

  // ───────── 매 프레임 ─────────
  function update(dt = 1 / 60) {
    dt = Math.min(Math.max(dt || 0, 0), 0.1);
    block.tick(dt);   // 체인 흔들림
    updateZones(dt);   // 형광등 깜빡임·고장 난 관(부품의 자체 시계)
    st.tick(dt);       // 역무실 문·비상게이트
  }

  root.updateMatrixWorld(true);
  return kit.makeWorld({
    anchors, update, monitorMesh, chain, officeDoor, emergencyGate,
    setClock, wallClock: { set: setClock, group: clock },
    zoneOf,
  });
}
