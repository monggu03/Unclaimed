// 인수인계 / Unclaimed — 2장 「회송」 world (World 담당). chapter.buildWorld (js/ch2/index.js)
// 0호선 1985년형 회송 열차 3량 + 솔고개 승강장 블록(1장 station.js buildPlatformBlock) + 달리는 바깥(터널·정차역 3·세나루 철교).
// 열차와 플레이어는 월드에서 움직이지 않는다. scenery가 거리 s만큼 바깥을 -x로 민다: 선로 좌표 u = 월드 x + s.
//   구간(section): 솔고개 블록(u -20..60) · 정차역(stopGroup, 승강장 70m) · 철교(u0..u1). 구간 밖은 '터널'(벽·천장·선로를 매 프레임 잘라 그리고 UV는 u에 붙임)
// 라이트 6: 손전등(render) + platform(블록) + c3·c2·c1(객실) + outside(터널 등 → 정차역 형광등 → 철교 신호를 한 라이트가 옮겨 다님)
// 면은 (구역, 반쪽, 텍스처)별로 합쳐 그림(worldkit). 따로 움직이는 건 문짝(인스턴스)·연결문·운전실 문·풍경 묶음뿐.
// 계약: /tmp/ch2contract.md World 절, 설계 docs/CH2.md §2·§3.3·§3.5·§9. 2장 전용 API는 파일 끝 makeWorld.
import * as THREE from 'three';
import { TRAIN, ANCHORS, STOPS, RUN } from '../../../../js/ch2/data.js';
import { PALETTE } from '../../../../js/const.js';
import { tex, CAR_ATLAS, CAR_ATLAS_SIZE, stationSignTex } from '../../../../js/textures.js';
import { createKit } from '../worldkit.js';
import { buildPlatformBlock, platformFixtures, stairFloor, PLATFORM_CEIL } from '../ch1/station.js';

export const ZONE_NAMES = ['platform', 'c3', 'c2', 'c1', 'outside'];
const CARS = ['c3', 'c2', 'c1'];                                   // 뒤(서) → 앞(동)
const T = TRAIN, C = T.cars, FY = T.floorY, CY = T.ceilY, RY = T.roofY, TZ = T.z, L = T.carLen;
const SKIRT = -6.85;                                               // 차체 옆면 아래 끝(스커트)
const DW = T.doorW / 2;                                            // 문짝 한 장 폭 0.65
const WY0 = FY + T.windows.y0, WY1 = FY + T.windows.y1;            // 창 띠 y -5.05..-4.2
const DH = FY + T.doorH;                                           // 출입문 윗틀
const TY = -7.2, TUNC = -3.2, PT = PLATFORM_CEIL;                  // 선로 바닥, 터널 천장, 승강장 천장(1장과 같음)
const RAIL_Z = [34 - 0.72, 34 + 0.72], RAIL_TOP = TY + 0.15;
const XMIN = -90, XMAX = 150;                                      // 바깥 풍경을 그리는 월드 x 범위(그 밖은 안개)
const RZ = [31.3, 36.7];                                           // 달리는 터널 벽 z(역·블록 구간 32/36보다 넓게: 차체와 85cm — 객실 불빛이 벽을 하얗게 비추지 않게)
const GANG = { g32: { iid: 'gang32', rear: 'c3', front: 'c2' }, g21: { iid: 'gang21', rear: 'c2', front: 'c1' } };
const GD = T.gangDoor, CD = T.cabDoor;
const BLOCK_U = [-20, 60];                                         // 솔고개 블록이 차지하는 선로 구간(s = 0에서 월드 x와 같음)
const BLOCK_GONE = 80;                                             // 블록이 이만큼 흘러가면 숨김(§3.5)
const STOP_PLAT = { x0: (C.c3.x0 + C.c1.x1) / 2 - 35, x1: (C.c3.x0 + C.c1.x1) / 2 + 35 };   // 정차역 승강장(열린 문과 맞춰 섰을 때 월드 x)
const APPROACH = 170;                                              // arrive 뒤 서기까지 최소 거리(역이 안개 너머에서 나타나게)
const BRIDGE_AHEAD = 45;                                           // mode('bridge'|'tunnel') 뒤 열차 앞에서 갱도 입구까지
const FOG = { tunnel: [0x050607, 0.068], bridge: [0x0b0e13, 0.034] };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
const mod = (a, n) => ((a % n) + n) % n;

// 재질 빛 가림(셰이더 덧대기): 점광원 중 keeps(둘)와 같은 자리의 것만 그대로, 나머지는 k배. keeps는 매 그리기마다 그 카메라 시점 좌표로
const LM_CHUNK = THREE.ShaderChunk.lights_fragment_begin.replace('getPointLightInfo( pointLight, geometryPosition, directLight );',
  'getPointLightInfo( pointLight, geometryPosition, directLight );\n\t\t{ float d0 = distance( pointLight.position, uKeep[ 0 ] ); if ( d0 > 0.02 && distance( pointLight.position, uKeep[ 1 ] ) > 0.02 ) directLight.color *= uOther; else if ( d0 <= 0.02 ) directLight.color *= uOwn; }');
// own = keeps[0] 라이트 배율(객실 천장: 천장 바로 밑 라이트가 둥근 얼룩을 만들지 않게 줄이고 채움으로)
function lightMask(mat, keeps, k, extra, own = 1) {
  if (mat.userData.lightMask || !mat.isMeshPhongMaterial) return;
  const U = { uKeep: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uOther: { value: k }, uOwn: { value: own } };
  mat.userData.lightMask = U;
  mat.onBeforeCompile = sh => {
    sh.uniforms.uKeep = U.uKeep; sh.uniforms.uOther = U.uOther; sh.uniforms.uOwn = U.uOwn;
    sh.fragmentShader = 'uniform vec3 uKeep[ 2 ];\nuniform float uOther;\nuniform float uOwn;\n' + sh.fragmentShader.replace('#include <lights_fragment_begin>', LM_CHUNK);
    if (extra) extra.patch(sh);
  };
  mat.customProgramCacheKey = () => 'unclaimed-lmask' + (extra ? '-' + extra.key : '');
  mat.onBeforeRender = (r, s, cam) => { for (let i = 0; i < 2; i++) U.uKeep.value[i].setFromMatrixPosition(keeps[i].matrixWorld).applyMatrix4(cam.matrixWorldInverse); };
  mat.needsUpdate = true;
}

// 열차 안 면 → 칸 구역(반쪽 1 = 앞(+x) 절반 — 위반 1의 '형광등 절반'), 그 밖(바깥 면·연결 통로·풍경) → outside
export function zoneOf(x, y, z) {
  if (z > TZ.inS - 0.005 && z < TZ.inN + 0.005 && y > FY - 0.05 && y < CY + 0.05)
    for (const id of CARS) { const c = C[id]; if (x > c.x0 + 0.05 && x < c.x1 - 0.05) return [id, x > (c.x0 + c.x1) / 2 ? 1 : 0]; }
  return ['outside', 0];
}
export function carOf(x) {
  if (x < C.c3.x0 || x > C.c1.x1) return null;
  if (x < (C.c3.x1 + C.c2.x0) / 2) return 'c3';
  if (x < (C.c2.x1 + C.c1.x0) / 2) return 'c2';
  return 'c1';
}
// 칸 창(로컬 x): 6인석마다 2장(1.2m), 노약자석 위 1장, 운전실 옆창. 운전실 쪽 끝에는 노약자석 없음
function carWindows(id) {
  const c = C[id], out = [];
  for (const [a, b] of T.benches) out.push([a + 0.05, a + 1.25], [b - 1.25, b - 0.05]);
  T.endBenches.forEach(([a, b], k) => { if ((c.cab === 'rear' && k === 0) || (c.cab === 'front' && k === 1)) return; const m = (a + b) / 2; out.push([m - 0.6, m + 0.6]); });
  if (c.cab === 'rear') out.push([0.35, 1.25]);
  if (c.cab === 'front') out.push([L - 1.25, L - 0.35]);
  return out.sort((p, q) => p[0] - q[0]);
}
function carBenches(id) {
  const c = C[id], out = T.benches.map(b => [...b, 6]);
  T.endBenches.forEach(([a, b], k) => { if ((c.cab === 'rear' && k === 0) || (c.cab === 'front' && k === 1)) return; out.push([a, b, 3]); });
  return out;
}

// ───────── 작은 기하 빌더(문짝·철교 모듈·풍경처럼 따로 움직이는 메시) ─────────
// face 방향 규칙은 worldkit과 같음: 바깥에서 볼 때 BL→BR→TR→TL 반시계
const FACE = {
  px: { ax: 0, n: [1, 0, 0], r: [0, 0, -1], u: [0, 1, 0] }, nx: { ax: 0, n: [-1, 0, 0], r: [0, 0, 1], u: [0, 1, 0] },
  pz: { ax: 2, n: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] }, nz: { ax: 2, n: [0, 0, -1], r: [-1, 0, 0], u: [0, 1, 0] },
  py: { ax: 1, n: [0, 1, 0], r: [1, 0, 0], u: [0, 0, -1] }, ny: { ax: 1, n: [0, -1, 0], r: [-1, 0, 0], u: [0, 0, -1] },
};
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
class Geo {
  constructor() { this.p = []; this.n = []; this.uv = []; this.i = []; }
  quad(P, N, UV) { const b = this.p.length / 3; for (let k = 0; k < 4; k++) { this.p.push(P[k][0], P[k][1], P[k][2]); this.n.push(N[0], N[1], N[2]); this.uv.push(UV[k][0], UV[k][1]); } this.i.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  // 상자 면 하나. uv = [u0, v0, u1, v1] (BL → TR) 또는 (P) => [[u,v]×4]
  face(kind, lo, hi, uv) {
    const F = FACE[kind], ax = F.ax, c = F.n[ax] > 0 ? hi[ax] : lo[ax], ia = ax === 0 ? 2 : 0, ib = ax === 1 ? 2 : 1, pts = [];
    for (const a of [lo[ia], hi[ia]]) for (const b of [lo[ib], hi[ib]]) { const p = [0, 0, 0]; p[ax] = c; p[ia] = a; p[ib] = b; pts.push(p); }
    pts.sort((p, q) => dot3(p, F.u) - dot3(q, F.u) || dot3(p, F.r) - dot3(q, F.r));
    const P = [pts[0], pts[1], pts[3], pts[2]];
    const UV = typeof uv === 'function' ? uv(P) : [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]];
    this.quad(P, F.n, UV);
  }
  // uv: 모든 면에 같은 것(배열 [u0,v0,u1,v1] 또는 (P) => UV 함수) 또는 면별 { px, nx, … }(없는 면은 건너뜀)
  box(lo, hi, uv) { const per = uv && !Array.isArray(uv) && typeof uv === 'object'; for (const k of ['px', 'nx', 'py', 'ny', 'pz', 'nz']) { const u = per ? uv[k] : uv; if (u) this.face(k, lo, hi, u); } }
  // 비스듬한 각기둥(트러스 사재): a→b 축, 단면 w(z쪽) × h(축에 수직, xy 평면)
  beam(a, b, w, h, uv) {
    const d = [b[0] - a[0], b[1] - a[1]], len = Math.hypot(d[0], d[1]), nx = -d[1] / len * h / 2, ny = d[0] / len * h / 2, z0 = a[2] - w / 2, z1 = a[2] + w / 2;
    const A0 = [a[0] - nx, a[1] - ny], A1 = [a[0] + nx, a[1] + ny], B0 = [b[0] - nx, b[1] - ny], B1 = [b[0] + nx, b[1] + ny];
    const U = [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]], nn = [nx / (h / 2), ny / (h / 2), 0];
    this.quad([[A0[0], A0[1], z1], [B0[0], B0[1], z1], [B1[0], B1[1], z1], [A1[0], A1[1], z1]], [0, 0, 1], U);
    this.quad([[B0[0], B0[1], z0], [A0[0], A0[1], z0], [A1[0], A1[1], z0], [B1[0], B1[1], z0]], [0, 0, -1], U);
    this.quad([[A1[0], A1[1], z1], [B1[0], B1[1], z1], [B1[0], B1[1], z0], [A1[0], A1[1], z0]], nn, U);
    this.quad([[A0[0], A0[1], z0], [B0[0], B0[1], z0], [B0[0], B0[1], z1], [A0[0], A0[1], z1]], [-nn[0], -nn[1], 0], U);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.i); g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}
// 매 프레임 다시 채우는 사각형 묶음(터널 벽·등·창 빛 웅덩이). 쓰지 않은 자리는 drawRange로 잘라 냄
class Dyn {
  constructor(max, mat, name, o = {}) {
    this.max = max; this.n = 0; this.col = !!o.color;
    const g = new THREE.BufferGeometry();
    this.P = new Float32Array(max * 12); this.N = new Float32Array(max * 12); this.U = new Float32Array(max * 8);
    g.setAttribute('position', new THREE.BufferAttribute(this.P, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(this.N, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(this.U, 2).setUsage(THREE.DynamicDrawUsage));
    if (this.col) { this.Cc = new Float32Array(max * 12); g.setAttribute('color', new THREE.BufferAttribute(this.Cc, 3).setUsage(THREE.DynamicDrawUsage)); }
    const idx = []; for (let q = 0; q < max; q++) idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3);
    g.setIndex(idx); g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, mat); this.mesh.name = name; this.mesh.frustumCulled = false;
    this.mesh.castShadow = !!o.cast; this.mesh.receiveShadow = !!o.receive;
    if (o.order != null) this.mesh.renderOrder = o.order;
  }
  begin() { this.n = 0; }
  quad(P, N, UV, c) {
    if (this.n >= this.max) return;
    const q = this.n++;
    for (let k = 0; k < 4; k++) { this.P.set(P[k], q * 12 + k * 3); this.N.set(N, q * 12 + k * 3); this.U[q * 8 + k * 2] = UV[k][0]; this.U[q * 8 + k * 2 + 1] = UV[k][1]; if (this.col) this.Cc.set(c, q * 12 + k * 3); }
  }
  end() {
    const g = this.mesh.geometry;
    g.setDrawRange(0, this.n * 6);
    for (const k of ['position', 'normal', 'uv', 'color']) if (g.attributes[k]) { g.attributes[k].needsUpdate = true; g.attributes[k].clearUpdateRanges(); g.attributes[k].addUpdateRange(0, this.n * 4 * g.attributes[k].itemSize); }
  }
}

export function buildWorld(scene) {
  const CXM = CARS.map(id => (C[id].x0 + C[id].x1) / 2);
  const kit = createKit(scene, { zones: ZONE_NAMES, zoneOf, splitX: CXM, em: { fill: 0.6, k: 1.08 }, fog: FOG.tunnel, ambient: [0x5a6688, 0.24] });
  const { root, Z, zmat, face, box, plate, quad, solo, interact, hitBox, halo, colliders, dynamicCols, interactables, seg, updateZones, occluders } = kit;

  // 아틀라스 칸 → kit 면 spec(r = UV 범위). 단색 칸은 가운데만 찍음
  const [AW, AH] = CAR_ATLAS_SIZE;
  const AT = (k, o = {}) => { const [x, y, w, h] = CAR_ATLAS[k], e = w <= 4 ? 1.2 : 0.06; return Object.assign({ t: 'carAtlas', r: [(x + e) / AW, 1 - (y + h - e) / AH, (x + w - e) / AW, 1 - (y + e) / AH] }, o); };
  const ATr = k => AT(k).r;
  const WALL_IN = { t: 'carWallIn', yb: FY }, BODY = { t: 'carBody', yb: SKIRT };
  const partOf = (id, x) => x > (C[id].x0 + C[id].x1) / 2 ? 1 : 0;
  const inZ = (id, x, o = {}) => Object.assign({ zone: id, part: partOf(id, x) }, o);   // 벽 두께 안쪽 면(창턱·문틀)도 칸 구역 채움을 받게

  // ════════════════════════════════════════════
  // 1. 솔고개 승강장 블록(1장과 같은 승강장·선로·터널·계단·계단참) — 따로 움직이는 그룹
  // ════════════════════════════════════════════
  const blockG = new THREE.Group(); blockG.name = 'platformBlock'; root.add(blockG);
  let blk = null;
  const blockFaces = solo('platformBlockFaces', () => {
    blk = buildPlatformBlock(kit, { walkable: true, parent: blockG, zones: { stairs: 'platform', platform: 'platform' }, chain: 'fallen', tunnelEnds: false });
    // 1장 승강장 CCTV(3번)가 그대로 매달려 있음
    box(21.88, -3.72, 31.3, 22.12, -3.6, 31.52, 'cctvBody', { occl: false }); box(21.985, -3.6, 31.385, 22.015, PT, 31.415, 'darkMetal', { occl: false });
  }, { zone: ['platform', 0], occl: true });
  blockG.add(blockFaces);
  const blockCols = blk.cols;
  // 승강장 형광등(블록과 함께 움직임): 심야라 세 개에 하나만 살아 있음. 계단 위 둘은 나감, 계단참 하나는 켜짐
  { let k = 0;
    platformFixtures((zn, x, y, z, along, part, tilt) => {
      const i = k++, onPlat = y < -2;
      kit.fixture(zn, x, y, z, along, part, tilt, null, { group: 'block', dead: onPlat ? i % 3 !== 1 : i < 2, sick: onPlat && i === 13 });
    }, { stairs: 'platform', platform: 'platform' });
  }

  // ════════════════════════════════════════════
  // 2. 객차 3량 (정적 면 — 칸 구역 채움, 문짝 자리는 비움)
  // ════════════════════════════════════════════
  const winList = {};                                 // 칸 → [[월드 xa, xb, 반쪽]] (창 빛 웅덩이·바깥 유리)
  const doorList = [];                                // 출입문 { car, side, i, n, x, part, f, target, speed }
  const glassQuads = [];                              // 바깥 얇은 유리(모든 창)
  // 구멍 뚫린 벽 평면: kind 'pz'|'nz'(평면 z = c, 가로 = x) / 'px'|'nx'(평면 x = c, 가로 = z). holes = [[a, b, y0, y1]]
  function wallPlane(kind, c, h0, h1, y0, y1, holes, spec, o = {}) {
    const zWall = kind === 'pz' || kind === 'nz', cuts = new Set([h0, h1]);
    for (const [a, b] of holes) { if (a > h0 && a < h1) cuts.add(a); if (b > h0 && b < h1) cuts.add(b); }
    const xs = [...cuts].sort((p, q) => p - q);
    const rect = (a, b, ya, yb) => { if (yb - ya < 1e-4 || b - a < 1e-4) return; const sp = typeof spec === 'function' ? spec((a + b) / 2) : spec; face(kind, zWall ? [a, ya, c] : [c, ya, a], zWall ? [b, yb, c] : [c, yb, b], sp, o); };
    for (let i = 0; i + 1 < xs.length; i++) {
      const a = xs[i], b = xs[i + 1], m = (a + b) / 2;
      const cov = holes.filter(hh => hh[0] <= m && hh[1] >= m).map(hh => [hh[2], hh[3]]).sort((p, q) => p[0] - q[0]);
      let y = y0;
      for (const [ya, yb] of cov) { if (ya > y) rect(a, b, y, Math.min(ya, y1)); y = Math.max(y, yb); }
      if (y < y1) rect(a, b, y, y1);
    }
  }
  // 구멍 둘레(벽 두께 t0..t1): 아랫면(창턱)·윗면·옆면
  function reveals(zWall, t0, t1, holes, specOf) {
    for (const [a, b, ya, yb] of holes) {
      const sp = specOf((a + b) / 2, ya);
      if (zWall) {
        if (ya > FY + 0.01) face('py', [a, ya, t0], [b, ya, t1], sp.sill || sp);
        face('ny', [a, yb, t0], [b, yb, t1], sp); face('px', [a, ya, t0], [a, yb, t1], sp); face('nx', [b, ya, t0], [b, yb, t1], sp);
      } else {
        if (ya > FY + 0.01) face('py', [t0, ya, a], [t1, ya, b], sp.sill || sp);
        face('ny', [t0, yb, a], [t1, yb, b], sp); face('pz', [t0, ya, a], [t1, yb, a], sp); face('nz', [t0, ya, b], [t1, yb, b], sp);
      }
    }
  }
  const cabSpan = id => { const c = C[id]; return c.cab === 'rear' ? [c.x0, c.x0 + T.cabDepth] : c.cab === 'front' ? [c.x1 - T.cabDepth, c.x1] : null; };
  const inCab = (id, x) => { const s = cabSpan(id); return !!s && x > s[0] && x < s[1]; };
  const CAB_WALL = { t: 'cabWall', yb: FY };

  // ───────── 방석 윗면(좌석 칸마다) + world.cushion ─────────
  // 칸 하나 윗면 = x 3줄(양 가장자리 CU_RIM, 가운데) × z 3줄(뒤 끝 CU_BACK, 가운데, 앞 끝 CU_LIP). 꺼질 때는 안쪽 네 점만 내려감 →
  // 테두리는 높이 그대로라 이웃 칸·등받이 쪽과 틈이 없고, 비탈 조각의 법선을 다시 셈해 형광등 아래 움푹 팬 그늘이 읽힘
  // CU_DROP: 보이는 방석(천 씌운 판 + 밑 틀) 두께 0.15m의 30% — scale.y 1 → 0.7. 0.09m 판만 쳐서 2.7cm였을 땐 저해상도에서 안 읽혔음
  const CU_RIM = 0.08, CU_LIP = 0.12, CU_BACK = 0.07, CU_DROP = 0.15 * 0.3;
  const seatCells = [];
  function cushionTops(id, side, X0, X1, n, zw, zf, spec) {
    const y = FY + T.seat.h, w = (X1 - X0) / n, D = Math.abs(zf - zw), sg = Math.sign(zf - zw), zs = [zw, zw + sg * CU_BACK, zf - sg * CU_LIP, zf];
    for (let k = 0; k < n; k++) {
      const a = X0 + k * w, b = a + w, xs = [a, a + CU_RIM, b - CU_RIM, b];
      const U = x => { const t = (x - X0) / (X1 - X0); return (side === 'S' ? t : 1 - t) * n / 2; }, Vv = z => 1 - Math.abs(z - zw) / D;   // 원래 한 장 윗면과 같은 UV(앞 끝 v 0)
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        const xa = xs[i], xb = xs[i + 1], za = zs[j], zb = zs[j + 1], zmax = Math.max(za, zb), zmin = Math.min(za, zb);
        quad([[xa, y, zmax], [xb, y, zmax], [xb, y, zmin], [xa, y, zmin]], [[U(xa), Vv(zmax)], [U(xb), Vv(zmax)], [U(xb), Vv(zmin)], [U(xa), Vv(zmin)]], spec);
      }
      seatCells.push({ car: id, side, part: spec.part, key: id + ':' + side + ':' + seatCells.length, x0: a, x1: b, xi: [a + CU_RIM, b - CU_RIM], zi: [zs[1], zs[2]], zw, zf, y, k: 0, mesh: null, verts: null, quads: null });
    }
  }
  function buildCar(id, ci) {
    const c = C[id], x0 = c.x0, x1 = c.x1, mid = (x0 + x1) / 2, cab = cabSpan(id);
    const doorsX = T.doors.map(d => x0 + d), wins = carWindows(id).map(([a, b]) => [x0 + a, x0 + b]);
    winList[id] = wins.map(([a, b]) => [a, b, partOf(id, (a + b) / 2)]);
    // 바닥·천장·지붕
    const ix0 = c.cab === 'rear' ? cab[1] : x0 + 0.1, ix1 = c.cab === 'front' ? cab[0] : x1 - 0.1;
    box(x0, FY - 0.18, TZ.outS, x1, FY - 0.18, TZ.outN, { bot: 'darkMetal' });
    box(ix0, FY, TZ.inS, ix1, FY, TZ.inN, { top: 'carFloor' });
    if (cab) box(cab[0] + 0.1 * (c.cab === 'rear' ? 1 : 0), FY, TZ.inS, cab[1] - 0.1 * (c.cab === 'front' ? 1 : 0), FY, TZ.inN, { top: AT('floorDark') });
    box(ix0, CY, TZ.inS, ix1, CY, TZ.inN, { bot: { t: 'carCeil', uv: 'f', ru: Math.round((ix1 - ix0) / 1.2), rot: 0 } });
    if (cab) box(cab[0], CY, TZ.inS, cab[1], CY, TZ.inN, { bot: CAB_WALL });
    box(x0, RY, TZ.outS, x1, RY, TZ.outN, { top: 'carRoof' });
    // 지붕 위 환기 장치 둘(바깥에서 실루엣)
    for (const lx of [5.2, 12.8]) box(x0 + lx - 0.6, RY, TZ.aisle - 0.45, x0 + lx + 0.6, RY + 0.16, TZ.aisle + 0.45, { top: 'carRoof', side: 'darkMetal', bot: null }, { occl: false });
    // 옆벽(남·북): 문·창 구멍. 안쪽 = 객실 벽(운전실은 운전실 벽), 바깥 = 차체 도장
    for (const side of ['S', 'N']) {
      const zi = side === 'S' ? TZ.inS : TZ.inN, zo = side === 'S' ? TZ.outS : TZ.outN, inK = side === 'S' ? 'pz' : 'nz', outK = side === 'S' ? 'nz' : 'pz';
      const zlo = Math.min(zi, zo), zhi = Math.max(zi, zo);
      const doorH = doorsX.map(d => [d - DW, d + DW, FY, DH]), winH = wins.map(([a, b]) => [a, b, WY0, WY1]);
      wallPlane(inK, zi, x0 + 0.1, x1 - 0.1, FY, CY, [...doorH, ...winH], x => inCab(id, x) ? CAB_WALL : WALL_IN);
      wallPlane(outK, zo, x0, x1, SKIRT, RY, [...doorsX.map(d => [d - DW, d + DW, FY, DH]), ...winH], BODY);
      reveals(true, zlo, zhi, winH, x => inZ(id, x, AT('alu', { sill: inZ(id, x, AT('alu')) })));
      reveals(true, zlo, zhi, doorH, x => inZ(id, x, AT('steel')));
      // 문턱판(바깥으로 조금 나옴), 문 아래 스커트 안쪽
      for (const d of doorsX) {
        box(d - DW, FY - 0.02, zlo - 0.06, d + DW, FY + 0.004, zhi, { top: inZ(id, d, AT('threshold')), side: AT('steelDark'), bot: null }, { occl: false });
      }
      // 충돌: 문과 문 사이 벽
      const edges = [x0, ...doorsX.flatMap(d => [d - DW, d + DW]), x1];
      for (let k = 0; k + 1 < edges.length; k += 2) colliders.push({ x0: edges[k], z0: zlo, x1: edges[k + 1], z1: zhi });
      // 창틀(안쪽, 알루미늄 테 + 가운데 가로대: 위쪽 1/3이 열리던 1985년 창), 바깥 고무 테
      for (const [a, b] of wins) {
        const sgn = side === 'S' ? 1 : -1, zf = zi + sgn * 0.012, zf2 = zi, cab_ = inCab(id, (a + b) / 2);
        const fr = (xa, ya, xb, yb) => box(xa, ya, Math.min(zf, zf2), xb, yb, Math.max(zf, zf2), inZ(id, (xa + xb) / 2, AT('alu')), { occl: false });
        fr(a, WY0, b, WY0 + 0.03); fr(a, WY1 - 0.03, b, WY1); fr(a, WY0, a + 0.03, WY1); fr(b - 0.03, WY0, b, WY1);
        if (!cab_) fr(a, WY1 - 0.29, b, WY1 - 0.265);
        if (!cab_ && b - a > 1) fr((a + b) / 2 - 0.012, WY1 - 0.29, (a + b) / 2 + 0.012, WY1);   // 위쪽 미닫이 가운데 테
        glassQuads.push({ kind: outK, a, b, y0: WY0, y1: WY1, c: zo - sgn * 0.02 });
      }
    }
    // 좌석(6인석·노약자석) + 손잡이 봉 + 손잡이
    const poleZ = { S: T.poles.z[0], N: T.poles.z[1] }, yR = FY + T.poles.y;
    for (const side of ['S', 'N']) {
      const sg = side === 'S' ? 1 : -1, zw = side === 'S' ? TZ.inS : TZ.inN, zf = zw + sg * T.seat.d;
      const zlo = Math.min(zw, zf), zhi = Math.max(zw, zf), frontK = side === 'S' ? 'pz' : 'nz', backK = side === 'S' ? 'nz' : 'pz';
      for (const [a, b, n] of carBenches(id)) {
        const X0 = x0 + a, X1 = x0 + b, moq = { t: 'seatMoq', uv: 'f', ru: n / 2, rot: side === 'S' ? 0 : 2 };
        const mq = (x, o) => inZ(id, x, Object.assign({}, moq, o));
        // 방석: 앞면·양 끝은 상자 면, 윗면은 좌석 한 칸(0.45m)마다 3×2 조각(world.cushion이 그 칸 안쪽 점만 내려 '꺼짐'을 만듦)
        box(X0, FY + T.seat.h - 0.09, zlo, X1, FY + T.seat.h, zhi, { top: null, [frontK]: mq((X0 + X1) / 2, { rot: 0 }), [backK]: null, px: AT('steelDark'), nx: AT('steelDark'), bot: null });
        cushionTops(id, side, X0, X1, n, zw, zf, mq((X0 + X1) / 2, { r: null, uv: null }));
        // 방석 밑 판(난방기 망)
        const zb = zw + sg * (T.seat.d - 0.07);
        box(X0 + 0.03, FY + 0.03, Math.min(zw, zb), X1 - 0.03, FY + T.seat.h - 0.09, Math.max(zw, zb), { [frontK]: { t: 'carAtlas', r: ATr('vent'), uv: 'f' }, top: null, bot: null, px: AT('steelDark'), nx: AT('steelDark'), [backK]: null });
        // 등받이(살짝 뒤로 누움)
        { const zb0 = zw + sg * 0.11, zb1 = zw + sg * 0.035, yb0 = FY + T.seat.h + 0.03, yb1 = FY + T.seat.back;
          const P = side === 'S' ? [[X0, yb0, zb0], [X1, yb0, zb0], [X1, yb1, zb1], [X0, yb1, zb1]] : [[X1, yb0, zb0], [X0, yb0, zb0], [X0, yb1, zb1], [X1, yb1, zb1]];
          quad(P, [[0, 0], [n / 2, 0], [n / 2, 1], [0, 1]], mq((X0 + X1) / 2, { r: null }));
          box(X0, yb1 - 0.02, Math.min(zw, zb1), X1, yb1 + 0.02, Math.max(zw, zb1), AT('steel'), { occl: false });          // 등받이 위 테
          for (const xe of [X0, X1]) quad(side === 'S' ? [[xe, yb0, zw], [xe, yb0, zb0], [xe, yb1, zb1], [xe, yb1, zw]] : [[xe, yb0, zb0], [xe, yb0, zw], [xe, yb1, zw], [xe, yb1, zb1]], [[0, 0], [1, 0], [1, 1], [0, 1]], AT('steelDark'));
        }
        // 팔걸이·기둥(문 쪽 끝): 스테인리스 관, 바닥에서 손잡이 봉까지
        for (const xe of [X0, X1]) {
          const nearDoor = doorsX.some(d => Math.abs(Math.abs(xe - d) - DW) < 0.05);
          box(xe - 0.02, FY + T.seat.h, zlo, xe + 0.02, FY + T.seat.h + 0.22, zhi, AT('steel'), { occl: false });
          if (nearDoor) { const zp = zf - sg * 0.03; box(xe - 0.02, FY, zp - 0.02, xe + 0.02, yR, zp + 0.02, AT('steel'), { occl: false }); colliders.push({ x0: xe - 0.03, z0: zp - 0.03, x1: xe + 0.03, z1: zp + 0.03 }); }
        }
        colliders.push({ x0: X0, z0: Math.min(zw, side === 'S' ? TZ.outS : TZ.outN), x1: X1, z1: Math.max(zf, side === 'S' ? TZ.outS : TZ.outN) });
        // 손잡이 봉(좌석 위 가로) + 천장에 매단 받침 + 0.45m마다 손잡이(띠 + 네모 고리)
        const zr = poleZ[side];
        box(X0, yR - 0.015, zr - 0.015, X1, yR + 0.015, zr + 0.015, inZ(id, (X0 + X1) / 2, AT('steel')), { occl: false });
        for (const xs of [X0 + 0.1, X1 - 0.1]) box(xs - 0.012, yR, zr - 0.012, xs + 0.012, CY, zr + 0.012, inZ(id, xs, AT('steel')), { occl: false });
        for (let k = 0; k < n; k++) {
          const hx = X0 + T.seat.w * (k + 0.5), hs = inZ(id, hx, AT('handle')), hz = zr, yt = yR - 0.02, yb = yR - 0.2;
          // 띠 + 네모 고리: 안 보이는 면(띠 위·아래, 고리 모서리끼리 맞닿는 면)은 빼고 손잡이 하나 20면(예전 30면) — 손잡이가 칸 면 수의 절반이었음
          box(hx - 0.012, yb, hz - 0.004, hx + 0.012, yt, hz + 0.004, { side: hs, top: null, bot: null }, { occl: false });
          box(hx - 0.038, yb - 0.012, hz - 0.006, hx + 0.038, yb, hz + 0.006, { pz: hs, nz: hs, py: hs, ny: hs }, { occl: false });
          box(hx - 0.038, yb - 0.11, hz - 0.006, hx + 0.038, yb - 0.098, hz + 0.006, { pz: hs, nz: hs, py: hs, ny: hs }, { occl: false });
          box(hx - 0.05, yb - 0.11, hz - 0.006, hx - 0.038, yb, hz + 0.006, { pz: hs, nz: hs, px: hs, nx: hs }, { occl: false });
          box(hx + 0.038, yb - 0.11, hz - 0.006, hx + 0.05, yb, hz + 0.006, { pz: hs, nz: hs, px: hs, nx: hs }, { occl: false });
        }
        if (n === 3) plate(frontK === 'pz' ? 'pz' : 'nz', (X0 + X1) / 2, FY + 1.86, zw + sg * 0.006, 0.5, 0.125, inZ(id, (X0 + X1) / 2, AT('seatSign')));
      }
      // 광고 띠(창 위): 좌석 위마다 광고 하나, 문 위엔 노선도
      const adK = ['ad0', 'ad1', 'ad2', 'ad3'];
      T.benches.forEach(([a, b], k) => { const xm = x0 + (a + b) / 2; plate(side === 'S' ? 'pz' : 'nz', xm, CY - 0.24, zw + sg * 0.008, 0.95, 0.38, inZ(id, xm, AT(adK[(k + ci + (side === 'N' ? 2 : 0)) % 4]))); box(xm - 0.49, CY - 0.45, Math.min(zw, zw + sg * 0.02), xm + 0.49, CY - 0.43, Math.max(zw, zw + sg * 0.02), inZ(id, xm, AT('alu')), { occl: false }); });
      doorsX.forEach((d, k) => {
        const wk = side === 'S' ? 'pz' : 'nz', zp = zw + sg * 0.008, lft = side === 'S' ? -1 : 1;   // 객실에서 문을 볼 때 왼쪽
        if (k === 1 || k === 2) plate(wk, d, CY - 0.18, zp, 0.8, 0.14, inZ(id, d, AT('route')));
        plate(wk, d + lft * 0.55, DH + 0.1, zp, 0.15, 0.11, inZ(id, d, AT('doorNo' + ((2 - ci) * 4 + k))));            // '3-3' 꼴(호차-문), 문 위 왼쪽
        { const xs = d + (side === 'S' ? 0.64 : 0.9);                                                                    // N면은 +x 쪽에 호차-문 번호가 있어 그 너머
          plate(wk, xs, DH + 0.1, zp, 0.48, 0.105, inZ(id, xs, AT(side === 'S' ? 'dirR' : 'dirL'))); }                  // 진행 방향 스티커: 문 위 열차 앞(+x) 쪽, 화살표가 +x를 가리킴
        if (k === 0 || k === 3) plate(wk, d + (k === 0 ? -1 : 1) * (DW + 0.16), FY + 1.05, zp, 0.13, 0.1, inZ(id, d, AT('emergency')));
      });
    }
    // 천장: 형광등 두 줄(아래 fixture), 가운데 환기 선풍기, 스피커
    for (let lx = 3.0; lx < L - 1.5; lx += 4.5) { const xf = x0 + lx; if (cab && xf > cab[0] - 0.4 && xf < cab[1] + 0.4) continue; plate('ny', xf, CY - 0.012, TZ.aisle, 0.52, 0.52, inZ(id, xf, AT('fan'))); box(xf - 0.08, CY - 0.012, TZ.aisle - 0.08, xf + 0.08, CY, TZ.aisle + 0.08, AT('steelDark'), { occl: false }); }
    for (const lx of [5.0, 13.0]) plate('ny', x0 + lx, CY - 0.006, TZ.aisle, 0.22, 0.16, inZ(id, x0 + lx, AT('speaker')));
    // 바닥 닳은 자국(통로 가운데), 칸 바깥 번호·행선 표시
    { let s = 31 + ci * 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
      for (let k = 0; k < 6; k++) { const xs = ix0 + 0.8 + r() * (ix1 - ix0 - 1.6); plate('py', xs, FY + 0.004, TZ.aisle + (r() - 0.5) * 0.6, 0.8 + r() * 0.6, 0.6 + r() * 0.4, inZ(id, xs, { t: ['stain0', 'stain1', 'stain2'][(r() * 3) | 0] })); }
    }
    for (const side of ['S', 'N']) {
      const zo = side === 'S' ? TZ.outS : TZ.outN, k = side === 'S' ? 'nz' : 'pz', dz = side === 'S' ? -0.006 : 0.006;
      for (const lx of [0.95, L - 0.95]) if (!(c.cab === 'rear' && lx < 2) && !(c.cab === 'front' && lx > L - 2)) plate(k, x0 + lx, FY + 2.05, zo + dz, 0.5, 0.125, AT('carNo' + (2 - ci)));
      plate(k, x0 + 9.0, FY + 2.07, zo + dz, 0.62, 0.19, { t: 'destSign', basic: true });                 // 옆 행선 표시 '회송'(LED)
      halo(k, x0 + 9.0, FY + 2.07, zo + dz * 2, 1.0, 0.45, 0xff9a2a, 0.12);
    }
    // 바닥 아래: 대차 둘 + 기기 상자(바깥에서 어두운 틈)
    for (const lx of [2.4, L - 2.4]) {
      const bx = x0 + lx;
      box(bx - 1.15, -6.98, 32.85, bx + 1.15, -6.62, 35.15 - 0.7, AT('bogie'), { occl: false });
      for (const ax of [-0.95, 0.95]) for (const wz of RAIL_Z) box(bx + ax - 0.42, RAIL_TOP, wz - 0.05, bx + ax + 0.42, -6.62, wz + 0.05, AT('wheel'), { occl: false });
    }
    box(x0 + 4.2, -6.72, 32.55, x1 - 4.2, -6.2, 34.75, AT('bogie'), { occl: false });
    // 앞·뒤 벽
    buildEnds(id, ci);
    if (cab) buildCab(id, ci);
  }

  // 칸 끝 벽: 연결 통로 쪽(출입구 0.8m, 뒤 칸 앞벽에만 연결문) / 열차 끝(운전실 앞창 셋 + 행선 표시 + 등)
  function buildEnds(id, ci) {
    const c = C[id], w = GD.w / 2 + 0.0, gz0 = TZ.aisle - GD.w / 2, gz1 = TZ.aisle + GD.w / 2;
    for (const end of ['rear', 'front']) {
      const xo = end === 'rear' ? c.x0 : c.x1, xi = end === 'rear' ? c.x0 + 0.1 : c.x1 - 0.1;
      const inK = end === 'rear' ? 'px' : 'nx', outK = end === 'rear' ? 'nx' : 'px', isCab = c.cab === end;
      if (!isCab) {
        const hole = [[gz0, gz1, FY, FY + GD.h]];
        wallPlane(inK, xi, TZ.inS, TZ.inN, FY, CY, hole, WALL_IN);
        wallPlane(outK, xo, TZ.outS, TZ.outN, SKIRT, RY, [[gz0 - 0.05, gz1 + 0.05, FY, FY + GD.h + 0.05]], BODY);
        reveals(false, Math.min(xi, xo), Math.max(xi, xo), hole, z => inZ(id, (xi + xo) / 2 + (end === 'rear' ? 0.01 : -0.01), AT('steel')));
        // 위 호차 표지(안쪽): '3호차' 큰 숫자 + 칸 번호(처음 하는 사람이 저해상도에서 못 읽던 0.48m 번호판을 키움)
        plate(inK, xi + (end === 'rear' ? 0.006 : -0.006), FY + GD.h + 0.19, TZ.aisle, 0.72, 0.27, inZ(id, xi, AT('carBig' + (2 - ci))));
        colliders.push({ x0: Math.min(xi, xo), z0: TZ.outS, x1: Math.max(xi, xo), z1: gz0 }, { x0: Math.min(xi, xo), z0: gz1, x1: Math.max(xi, xo), z1: TZ.outN });
      } else {
        // 운전실 앞벽(열차 끝): 운전석 창·가운데 비상문 창·조수석 창
        const sgn = end === 'rear' ? -1 : 1, drvS = end === 'rear';         // 뒤 운전실은 서쪽을 보므로 운전석이 남쪽
        const holes = [[32.42, 33.22, FY + 1.0, FY + 1.78], [33.42, 33.88, FY + 1.05, FY + 1.75], [34.08, 34.88, FY + 1.0, FY + 1.78]];
        wallPlane(inK, xi, TZ.inS, TZ.inN, FY, CY, holes, CAB_WALL);
        wallPlane(outK, xo, TZ.outS, TZ.outN, SKIRT, RY, holes, BODY);
        reveals(false, Math.min(xi, xo), Math.max(xi, xo), holes, () => ({ t: 'carAtlas', r: ATr('rubber'), zone: id, part: 0 }));
        for (const [a, b, y0, y1] of holes) glassQuads.push({ kind: outK, a, b, y0, y1, c: xo - sgn * 0.02 });
        const fx = xo + sgn * 0.006;
        plate(outK, fx, FY + 1.93, TZ.aisle, 0.75, 0.22, { t: 'destSign', basic: true });                  // 앞 행선 표시 '회송'
        halo(outK, fx + sgn * 0.01, FY + 1.93, TZ.aisle, 1.3, 0.6, 0xff9a2a, 0.16);
        plate(outK, fx, FY + 0.62, TZ.aisle, 0.4, 0.2, AT('headlight', { zone: 'outside' }));             // 꺼진 전조등(회송)
        for (const z of [32.55, 34.75]) { plate(outK, fx, FY + 0.6, z, 0.16, 0.16, { t: 'signal', basic: true }); halo(outK, fx + sgn * 0.01, FY + 0.6, z, 0.5, 0.4, 0xc42a22, 0.18); }   // 미등(빨강)
        plate(outK, fx, FY + 2.12, TZ.aisle + 0.75, 0.34, 0.11, AT('cabBack', { zone: 'outside' }));    // 편성 번호
        box(Math.min(xo, fx), FY + 1.0, drvS ? 32.6 : 34.66, Math.max(xo, fx) + 0.002, FY + 1.5, drvS ? 32.62 : 34.68, AT('black', { zone: 'outside' }), { occl: false });   // 와이퍼
        // 비상문 윤곽(가운데 창 아래로), 연결 고리
        box(Math.min(xo, fx), FY + 0.05, 33.38, Math.max(xo, fx), FY + 0.07, 33.92, AT('rubber', { zone: 'outside' }), { occl: false });
        box(xo + sgn * 0.0, -6.5, 33.45, xo + sgn * 0.35, -6.3, 33.85, 'darkMetal', { occl: false });
        colliders.push({ x0: Math.min(xi, xo), z0: TZ.outS, x1: Math.max(xi, xo), z1: TZ.outN });
      }
    }
  }
  // 연결 통로(두 칸 사이 0.6m): 고무 주름 벽·지붕, 바닥판
  function buildGangway(gid) {
    const G = GANG[gid], xa = C[G.rear].x1, xb = C[G.front].x0, z0 = TZ.aisle - 0.5, z1 = TZ.aisle + 0.5, top = FY + 2.02;
    box(xa, FY - 0.02, z0, xb, FY, z1, { top: AT('threshold', { zone: 'outside' }) });
    face('pz', [xa, FY, z0], [xb, top, z0], 'bellows'); face('nz', [xa, FY, z1], [xb, top, z1], 'bellows');
    face('nz', [xa, FY - 0.1, z0 - 0.02], [xb, top + 0.05, z0 - 0.02], 'bellows'); face('pz', [xa, FY - 0.1, z1 + 0.02], [xb, top + 0.05, z1 + 0.02], 'bellows');
    face('ny', [xa, top, z0], [xb, top, z1], 'bellows'); face('py', [xa, top + 0.05, z0 - 0.02], [xb, top + 0.05, z1 + 0.02], 'bellows');
    colliders.push({ x0: xa, z0: z0 - 0.05, x1: xb, z1: z0 }, { x0: xa, z0: z1, x1: xb, z1: z1 + 0.05 });
  }
  // 운전실: 칸막이(가운데 문)·운전대(계기)·운전석·뒤 판
  const needles = [];
  function buildCab(id, ci) {
    const c = C[id], rear = c.cab === 'rear', [ca, cb] = cabSpan(id);
    const px = rear ? cb : ca, pIn = rear ? 'px' : 'nx', pCab = rear ? 'nx' : 'px', pt = rear ? -0.08 : 0.08;   // 칸막이 객실 쪽 면 x, 운전실 쪽 면 x + pt
    const dz0 = TZ.aisle - CD.w / 2, dz1 = TZ.aisle + CD.w / 2, hole = [[dz0, dz1, FY, FY + CD.h]];
    wallPlane(pIn, px, TZ.inS, TZ.inN, FY, CY, hole, WALL_IN);
    wallPlane(pCab, px + pt, TZ.inS, TZ.inN, FY, CY, hole, CAB_WALL);
    reveals(false, Math.min(px, px + pt), Math.max(px, px + pt), hole, () => inZ(id, px - pt, AT('steel')));
    plate(pIn, px + (rear ? 0.006 : -0.006), FY + CD.h + 0.16, TZ.aisle, 0.48, 0.12, inZ(id, px - pt * 2, AT('cabSign')));
    plate(pIn, px + (rear ? 0.006 : -0.006), FY + 1.75, rear ? TZ.aisle + 0.95 : TZ.aisle - 0.95, 0.72, 0.27, inZ(id, px - pt * 2, AT('carBig' + (2 - ci))));   // 호차 표지(문 옆 벽)
    colliders.push({ x0: Math.min(px, px + pt), z0: TZ.inS, x1: Math.max(px, px + pt), z1: dz0 }, { x0: Math.min(px, px + pt), z0: dz1, x1: Math.max(px, px + pt), z1: TZ.inN });
    // 운전대: 앞창 아래, 운전석 쪽(뒤 운전실 = 남, 앞 운전실 = 북)에 비스듬한 계기판
    const fx = rear ? ca + 0.1 : cb - 0.1, dir = rear ? 1 : -1;            // 앞벽 안쪽 면 x, 운전실 안쪽 방향
    const drvZ = rear ? [TZ.inS + 0.02, TZ.aisle - 0.38] : [TZ.aisle + 0.38, TZ.inN - 0.02], othZ = rear ? [TZ.aisle + 0.38, TZ.inN - 0.02] : [TZ.inS + 0.02, TZ.aisle - 0.38];
    const xb0 = Math.min(fx, fx + dir * 0.62), xb1 = Math.max(fx, fx + dir * 0.62);
    box(xb0, FY, drvZ[0], xb1, FY + 0.84, drvZ[1], { side: AT('cabPaint'), top: null, bot: null }, { col: true });
    { const yb = FY + 0.84, yt = FY + 1.0, xa = fx + dir * 0.62, xc = fx + dir * 0.06;   // 비스듬한 윗면: 운전석 쪽이 낮음
      const P = rear ? [[xa, yb, drvZ[1]], [xa, yb, drvZ[0]], [xc, yt, drvZ[0]], [xc, yt, drvZ[1]]] : [[xa, yb, drvZ[0]], [xa, yb, drvZ[1]], [xc, yt, drvZ[1]], [xc, yt, drvZ[0]]];
      const r = ATr('console');
      quad(P, [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]], { t: 'carAtlas', r: null, zone: id, part: 0 });
      // 가운데 계기 바늘(따로 움직임): 판 위 계기 자리(아틀라스 u .41, v .69)
      const u = 0.41, v = 0.69, zA = rear ? drvZ[1] + (drvZ[0] - drvZ[1]) * u : drvZ[0] + (drvZ[1] - drvZ[0]) * u;
      const px_ = xa + (xc - xa) * v, py_ = yb + (yt - yb) * v;
      const tilt = new THREE.Group(), spin = new THREE.Group(); tilt.position.set(px_, py_ + 0.004, zA);
      const th = Math.atan2(yt - yb, Math.abs(xc - xa)); tilt.rotation.z = rear ? -th : th;      // 판 기울기(운전석 쪽을 봄)
      const nd = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.003, 0.046).translate(0, 0, -0.017), new THREE.MeshBasicMaterial({ color: 0xd89a3a }));   // 야광 호박색(빨강은 수칙·비상등·이름에만)
      nd.name = 'gaugeNeedle:' + id; nd.castShadow = false; spin.add(nd); tilt.add(spin); root.add(tilt);
      needles.push({ id, spin, base: -0.6, t: 0 });
    }
    box(xb0, FY, othZ[0], xb1, FY + 0.8, othZ[1], { side: AT('cabPaint'), top: AT('consoleTop'), bot: null }, { col: true });
    // 운전석(높은 의자) + 받침
    const sx = fx + dir * 0.95, sz = (drvZ[0] + drvZ[1]) / 2;
    box(sx - 0.22, FY + 0.52, sz - 0.22, sx + 0.22, FY + 0.6, sz + 0.22, AT('cabSeat'), { occl: false });
    box(sx - 0.03, FY, sz - 0.03, sx + 0.03, FY + 0.52, sz + 0.03, AT('steelDark'), { occl: false });
    { const bx = sx + dir * 0.22; box(Math.min(bx, bx + dir * 0.06), FY + 0.6, sz - 0.2, Math.max(bx, bx + dir * 0.06), FY + 1.12, sz + 0.2, AT('cabSeat'), { occl: false }); }
    // 뒷벽(칸막이 운전실 쪽): 소화기 함, 열쇠함 같은 판
    plate(pCab, px + pt + (rear ? -0.006 : 0.006), FY + 1.3, rear ? 32.75 : 34.55, 0.3, 0.2, AT('intercom', { zone: id, part: 0 }));
  }

  CARS.forEach((id, ci) => buildCar(id, ci));
  buildGangway('g32'); buildGangway('g21');

  // 형광등(칸마다 두 줄, 운전실 빼고) — 위반 1이면 앞 절반(반쪽 1)이 꺼짐
  for (const id of CARS) {
    const c = C[id], cab = cabSpan(id), a = c.cab === 'rear' ? cab[1] + 0.15 : c.x0 + 0.25, b = c.cab === 'front' ? cab[0] - 0.15 : c.x1 - 0.25;
    const n = Math.floor((b - a) / 1.25), x0 = a + ((b - a) - n * 1.25) / 2 + 0.625;
    for (const z of [33.1, 34.2]) for (let k = 0; k < n; k++) { const x = x0 + k * 1.25; kit.fixture(id, x, CY - 0.045, z, true, partOf(id, x), 0, k % 4 === 1); }
  }

  // ════════════════════════════════════════════
  // 3. 출입문 문짝(인스턴스 — 안쪽 면 = 칸·반쪽별, 바깥 면 = outside 하나)
  // ════════════════════════════════════════════
  // 문짝 한 장(로컬): 가로 x -DW/2..DW/2, 높이 0..1.9(바닥 기준), 안쪽 면 z = 0(+z가 객실 쪽), 두께 0.08 바깥으로. 위쪽 유리 구멍
  const LT = 0.08, LW = DW, LWX = [-0.2, 0.2], LWY = [0.98, 1.74];
  const leafIn = new Geo(), leafOut = new Geo();
  { const lo = (a, b, y0, y1) => [[a, y0, -LT], [b, y1, 0]];
    const pieces = [[-LW / 2, LW / 2, 0, LWY[0]], [-LW / 2, LW / 2, LWY[1], T.doorH], [-LW / 2, LWX[0], LWY[0], LWY[1]], [LWX[1], LW / 2, LWY[0], LWY[1]]];
    const paint = ATr('doorPaint'), rub = ATr('rubber'), bodyUV = P => P.map(p => [p[0] / 3, (FY + p[1] - SKIRT) / 3.3]);
    for (const [a, b, y0, y1] of pieces) {
      const [l, h] = lo(a, b, y0, y1);
      leafIn.face('pz', l, h, paint);
      leafOut.face('nz', l, h, bodyUV);
      if (y0 > 0.01) leafIn.face('ny', l, h, paint); if (y1 < T.doorH - 0.01) leafIn.face('py', l, h, paint);
    }
    // 창 구멍 옆면(안쪽 재질)
    leafIn.face('px', [LWX[0], LWY[0], -LT], [LWX[0], LWY[1], 0], ATr('alu')); leafIn.face('nx', [LWX[1], LWY[0], -LT], [LWX[1], LWY[1], 0], ATr('alu'));
    leafIn.face('py', [LWX[0], LWY[0], -LT], [LWX[1], LWY[0], 0], ATr('alu')); leafIn.face('ny', [LWX[0], LWY[1], -LT], [LWX[1], LWY[1], 0], ATr('alu'));
    // 문짝 끝(맞닿는 고무·주머니 쪽), 윗면
    leafIn.face('px', [LW / 2, 0, -LT], [LW / 2, T.doorH, 0], rub); leafIn.face('nx', [-LW / 2, 0, -LT], [-LW / 2, T.doorH, 0], rub);
    leafIn.face('py', [-LW / 2, T.doorH, -LT], [LW / 2, T.doorH, 0], paint);
    // '문에 기대지 마시오' 스티커(안쪽, 창 아래)
    const wr = ATr('doorWarn'); leafIn.face('pz', [-0.13, 0.78, 0.002], [0.13, 0.88, 0.002], wr);
  }
  const leafGeoIn = leafIn.build(), leafGeoOut = leafOut.build();
  // 재질은 병합 메시와 따로(variant 'inst'): 같은 재질을 인스턴스·병합 메시가 같이 쓰면 그릴 때마다 셰이더 프로그램이 바뀜(수정 1라운드)
  const leafInMesh = {}, leafOutMesh = new THREE.InstancedMesh(leafGeoOut, zmat('outside', 0, 'carBody', 'inst'), 48);
  leafOutMesh.name = 'doorLeaves:out'; leafOutMesh.castShadow = leafOutMesh.receiveShadow = true; leafOutMesh.userData.noMirror = true; root.add(leafOutMesh); occluders.push(leafOutMesh);
  for (const id of CARS) for (const p of [0, 1]) {
    const m = new THREE.InstancedMesh(leafGeoIn, zmat(id, p, 'carAtlas', 'inst'), 8); m.name = 'doorLeaves:' + id + ':' + p; m.castShadow = m.receiveShadow = true;
    leafInMesh[id + p] = { m, n: 0 }; root.add(m); occluders.push(m);
  }
  CARS.forEach((id, ci) => {
    T.doors.forEach((d, i) => {
      for (const side of ['S', 'N']) {
        const x = C[id].x0 + d, part = partOf(id, x), slot = leafInMesh[id + part];
        const o = { car: id, side, i, n: `${3 - ci}-${i + 1}`, x, part, f: 0, target: 0, bounce: 0, inIdx: [slot.n, slot.n + 1], slot, outIdx: [doorList.length * 2, doorList.length * 2 + 1] };
        slot.n += 2; doorList.push(o);
      }
    });
  });
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s1 = new THREE.Vector3(1, 1, 1), _s0 = new THREE.Vector3(0, 0, 0), _qN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI), _q0 = new THREE.Quaternion();
  function placeLeaves(o) {
    const e = smooth(o.f), hidden = o.f > 0.995, zIn = o.side === 'S' ? TZ.inS - 0.005 : TZ.inN + 0.005;
    for (let k = 0; k < 2; k++) {
      const sgn = k === 0 ? -1 : 1, x = o.x + sgn * (LW / 2 + e * LW * 0.98);
      _v.set(x, FY, zIn); _q.copy(o.side === 'S' ? _q0 : _qN);
      _m4.compose(_v, _q, hidden ? _s0 : _s1);
      o.slot.m.setMatrixAt(o.inIdx[k], _m4); leafOutMesh.setMatrixAt(o.outIdx[k], _m4);
    }
    o.slot.m.instanceMatrix.needsUpdate = true; leafOutMesh.instanceMatrix.needsUpdate = true;
  }
  for (const o of doorList) placeLeaves(o);
  for (const k in leafInMesh) { leafInMesh[k].m.count = leafInMesh[k].n; leafInMesh[k].m.computeBoundingSphere(); }
  leafOutMesh.computeBoundingSphere();

  // ════════════════════════════════════════════
  // 4. 연결문(미닫이)·운전실 문(여닫이) — 따로 움직이는 그룹
  // ════════════════════════════════════════════
  const smallGlassMat = new THREE.MeshPhongMaterial({ map: tex('glass'), transparent: true, depthWrite: false, side: THREE.DoubleSide, shininess: 0, specular: 0x000000, color: 0x8d979c });
  smallGlassMat.forceSinglePass = true; smallGlassMat.name = 'smallGlass';
  // 문짝(판 + 작은 유리 구멍) 면을 lo..hi 기준으로: plane = 'x'(판이 yz 평면, 두께 x) | 'z'
  function panelWithWindow(t0, t1, a0, a1, h, win, specA, specB, zz) {   // x 두께 t0..t1, 가로(z) a0..a1, 높이 0..h, win = [za, zb, ya, yb], zz = 테두리 구역 { zone, part }
    const [wa, wb, wy0, wy1] = win, pcs = [[a0, a1, 0, wy0], [a0, a1, wy1, h], [a0, wa, wy0, wy1], [wb, a1, wy0, wy1]], E = k => AT(k, zz);
    for (const [za, zb, ya, yb] of pcs) { face('nx', [t0, FY + ya, za], [t0, FY + yb, zb], specA); face('px', [t1, FY + ya, za], [t1, FY + yb, zb], specB); }
    for (const k of ['pz', 'nz']) face(k, [t0, FY, a0], [t1, FY + h, a1], E('rubber'));
    face('py', [t0, FY + h, a0], [t1, FY + h, a1], E('steel'));
    face('py', [t0, FY + wy0, wa], [t1, FY + wy0, wb], E('alu')); face('ny', [t0, FY + wy1, wa], [t1, FY + wy1, wb], E('alu'));
    face('pz', [t0, FY + wy0, wa], [t1, FY + wy1, wa], E('alu')); face('nz', [t0, FY + wy0, wb], [t1, FY + wy1, wb], E('alu'));
  }
  function glassPanel(x, za, zb, ya, yb) { const g = new THREE.Mesh(new THREE.PlaneGeometry(zb - za, yb - ya), smallGlassMat); g.rotation.y = Math.PI / 2; g.position.set(x, (ya + yb) / 2, (za + zb) / 2); g.renderOrder = 2; g.name = 'doorGlass'; return g; }
  const gangways = {}, gangState = {};
  for (const gid in GANG) {
    const G = GANG[gid], rc = C[G.rear], xw = rc.x1 - 0.05, za = TZ.aisle - GD.w / 2, zb = TZ.aisle + GD.w / 2;
    const win = [TZ.aisle - GD.win[0] / 2, TZ.aisle + GD.win[0] / 2, GD.winY, GD.winY + GD.win[1]];
    const cn = 'carDoor' + (2 - CARS.indexOf(G.rear));                                  // 이 문이 속한 칸(뒤 칸) 번호 — 양쪽 면에 같은 숫자('3호차 쪽 문')
    const grp = solo('gangDoor:' + gid, () => {
      panelWithWindow(xw - 0.025, xw + 0.025, za, zb, GD.h, win, inZ(G.rear, rc.x1 - 0.3, AT('doorPaint')), { t: 'carAtlas', r: ATr('doorPaint'), zone: 'outside' }, { zone: G.rear, part: 1 });
      plate('nx', xw - 0.027, FY + 0.7, TZ.aisle, 0.27, 0.36, inZ(G.rear, rc.x1 - 0.3, AT(cn)));
      plate('px', xw + 0.027, FY + 0.7, TZ.aisle, 0.27, 0.36, { t: 'carAtlas', r: ATr(cn), zone: 'outside' });
    }, { occl: true });
    grp.add(glassPanel(xw, win[0], win[1], FY + win[2], FY + win[3]));
    { const h = hitBox(G.iid, '연결문 (꾹)', xw, FY + GD.h / 2, TZ.aisle, 0.3, GD.h, GD.w + 0.1); grp.add(h); }
    root.add(grp); occluders.push(...grp.children.filter(m => m.isMesh && m.material !== smallGlassMat && m.name.indexOf('hit:') !== 0));
    interact(grp, G.iid, '연결문 (꾹)');
    const st = { f: 0, target: 0 }; gangState[gid] = st;
    gangways[gid] = {
      open() { st.target = 1; return true; }, close() { st.target = 0; return true; },
      isOpen() { return st.target === 1; }, progress() { return st.f; }, mesh: grp, id: G.iid,
    };
    dynamicCols.push(() => st.f > 0.97 ? null : seg(xw, za + st.f * GD.w, xw, zb + st.f * GD.w, 0.03));
  }
  const cabDoors = {}, cabState = {};
  for (const id of ['c1', 'c3']) {
    const c = C[id], rear = c.cab === 'rear', [ca, cb] = cabSpan(id), px = rear ? cb - 0.04 : ca + 0.04;
    const z0 = TZ.aisle - CD.w / 2, z1 = TZ.aisle + CD.w / 2, hz = z1;          // 경첩 = 북쪽 끝
    const pivot = new THREE.Group(); pivot.name = 'cabDoorPivot:' + id; pivot.position.set(px, 0, hz);
    const win = [-CD.w / 2 - 0.15, -CD.w / 2 + 0.15, 1.35, 1.75];               // 판 로컬 z(경첩 0 → -w), 작은 유리 0.3×0.4
    const leaf = solo('cabDoor:' + id, () => panelWithWindow(-0.02, 0.02, -CD.w + 0.01, -0.01, CD.h - 0.01, win, rear ? { t: 'carAtlas', r: ATr('cabPaint'), zone: id, part: 0 } : inZ(id, px - 0.3, AT('doorPaint')), rear ? inZ(id, px + 0.3, AT('doorPaint')) : { t: 'carAtlas', r: ATr('cabPaint'), zone: id, part: 0 }, { zone: id, part: partOf(id, px) }), { occl: true });
    leaf.add(glassPanel(0, win[0], win[1], FY + win[2], FY + win[3]));
    const h = hitBox(id === 'c1' ? 'cabDoor1' : 'cabDoor3', '운전실 문', 0, FY + CD.h / 2, -CD.w / 2, 0.24, CD.h, CD.w); leaf.add(h);
    pivot.add(leaf); root.add(pivot);
    occluders.push(...leaf.children.filter(m => m.isMesh && m.material !== smallGlassMat && m.name.indexOf('hit:') !== 0));
    const iid = id === 'c1' ? 'cabDoor1' : 'cabDoor3';
    interact(leaf, iid, '운전실 문');
    const st = { ang: 0, target: 0, locked: true, sgn: rear ? 1 : -1 }; cabState[id] = st;
    cabDoors[id] = {
      lock(b) { st.locked = !!b; return true; }, isLocked() { return st.locked; },
      open() { if (st.locked) return false; st.target = st.sgn * 1.75; return true; }, close() { st.target = 0; return true; },
      isOpen() { return st.target !== 0; }, mesh: leaf, pivot, id: iid,
    };
    dynamicCols.push(() => { if (st.target !== 0 && Math.abs(st.ang) > 0.3) return null; const a = st.ang; return seg(px, hz, px - Math.sin(a) * CD.w, hz - Math.cos(a) * CD.w, 0.03); });
  }

  // ════════════════════════════════════════════
  // 5. 유리: 반사 면(지금 칸 두 장, render가 거울로 씀) + 바깥 얇은 유리(모든 창, 한 메시)
  // ════════════════════════════════════════════
  // 반사 면: 칸 길이 18m × 창 띠 0.85m, 벽 안쪽 면에서 1cm 바깥. 문짝 자리는 문짝이 있는 만큼만(열리면 문간엔 유리가 없음)
  const MIR_Z = { S: TZ.inS - 0.01, N: TZ.inN + 0.01 }, MIR_H = WY1 - WY0, MIR_YC = (WY0 + WY1) / 2;
  const mirrorMat = () => new THREE.MeshBasicMaterial({ color: 0x0b0e12, transparent: true, opacity: 0.25, depthWrite: false });
  const glass = {}, mirrorQ = 1 + 4 + 8;                 // 문 사이 띠 5개 + 문마다 문짝 둘
  let curCar = 'c3';
  for (const side of ['S', 'N']) {
    const g = new THREE.BufferGeometry(), P = new Float32Array(mirrorQ * 12), N = new Float32Array(mirrorQ * 12), U = new Float32Array(mirrorQ * 8), idx = [];
    for (let q = 0; q < mirrorQ; q++) { idx.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3); for (let k = 0; k < 4; k++) N[q * 12 + k * 3 + 2] = 1; }
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, mirrorMat()); m.name = 'mirror:' + side; m.renderOrder = 2; m.castShadow = m.receiveShadow = false;
    if (side === 'N') m.rotation.y = Math.PI;
    m.userData = { side, car: curCar, mirror: true };
    root.add(m); glass[side] = m;
  }
  // 로컬(메시 기준) 띠를 그 칸 문 상태로 다시 채움. S: 로컬 x = 월드 x − x0, N(π 회전): 로컬 x = x1 − 월드 x
  function refreshGlass(side) {
    const m = glass[side], c = C[curCar], g = m.geometry, P = g.attributes.position.array, U = g.attributes.uv.array, h = MIR_H / 2;
    const loc = x => side === 'S' ? x - c.x0 : c.x1 - x;
    const spans = [], ds = doorList.filter(o => o.car === curCar && o.side === side).sort((p, q) => p.x - q.x);
    let a = c.x0;
    for (const o of ds) { spans.push([a, o.x - DW]); const gap = smooth(o.f) * LW * 0.98; spans.push([o.x - DW, Math.max(o.x - DW, o.x - gap)], [Math.min(o.x + DW, o.x + gap), o.x + DW]); a = o.x + DW; }
    spans.push([a, c.x1]);
    for (let q = 0; q < mirrorQ; q++) {
      const [xa, xb] = spans[q] || [0, 0];
      let la = loc(xa), lb = loc(xb); if (la > lb) [la, lb] = [lb, la];
      if (xb - xa < 1e-4) la = lb = 0;
      const pts = [[la, -h], [lb, -h], [lb, h], [la, h]];
      for (let k = 0; k < 4; k++) { P[q * 12 + k * 3] = pts[k][0]; P[q * 12 + k * 3 + 1] = pts[k][1]; P[q * 12 + k * 3 + 2] = 0; U[q * 8 + k * 2] = pts[k][0] / L; U[q * 8 + k * 2 + 1] = (pts[k][1] + h) / MIR_H; }
    }
    g.attributes.position.needsUpdate = true; g.attributes.uv.needsUpdate = true; g.computeBoundingSphere(); g.computeBoundingBox();
    m.position.set(side === 'S' ? c.x0 : c.x1, MIR_YC, MIR_Z[side]); m.updateMatrixWorld(true);
    m.userData.car = curCar;
  }
  const planes = {
    S: { plane: new THREE.Plane(new THREE.Vector3(0, 0, 1), -MIR_Z.S), inner: new THREE.Plane(new THREE.Vector3(0, 0, 1), -(MIR_Z.S + 0.005)) },
    N: { plane: new THREE.Plane(new THREE.Vector3(0, 0, -1), MIR_Z.N), inner: new THREE.Plane(new THREE.Vector3(0, 0, -1), MIR_Z.N - 0.005) },
  };
  function setCar(id) { if (!C[id]) return false; curCar = id; refreshGlass('S'); refreshGlass('N'); return true; }
  setCar('c3');
  // 바깥 얇은 유리(먼지·얼룩, 반사 없음): 다른 칸 창과 승강장에서 본 창이 비어 보이지 않게
  { const g = new Geo();
    for (const q of glassQuads) { const zW = q.kind === 'pz' || q.kind === 'nz'; g.face(q.kind, zW ? [q.a, q.y0, q.c] : [q.c, q.y0, q.a], zW ? [q.b, q.y1, q.c] : [q.c, q.y1, q.b], P => P.map(p => [(zW ? p[0] : p[2]) / 1.6, p[1] / 1.2])); }
    const gt = tex('glass').clone(); gt.needsUpdate = true;
    const mat = new THREE.MeshPhongMaterial({ map: gt, transparent: true, depthWrite: false, side: THREE.DoubleSide, shininess: 0, specular: 0x000000, color: 0x8d979c, opacity: 0.9 });
    mat.forceSinglePass = true; mat.name = 'carGlass';
    const m = new THREE.Mesh(g.build(), mat); m.name = 'carGlass'; m.renderOrder = 1; m.castShadow = m.receiveShadow = false; root.add(m);
  }

  // ════════════════════════════════════════════
  // 6. 정차역 3곳(stopGroup 한 틀) — 열린 문과 맞춰 섰을 때의 월드 좌표로 짓고, 달릴 땐 그룹째 x로 밂
  // ════════════════════════════════════════════
  const stops = {};
  const LOOK = { oneRow: { k: 0.75, fill: 0.11 }, half: { k: 0.62, fill: 0.1 }, dying: { k: 0.42, fill: 0.075 } };
  const PREV_NEXT = { saeteo: ['솔고개', '안골'], angol: ['새터말', '빈터'], binteo: ['안골', ''] };
  function stopGroup(key) {
    const S = STOPS[key], south = S.side === 'S', X0 = STOP_PLAT.x0, X1 = STOP_PLAT.x1, WT = 'wallTile';
    const pz0 = south ? S.platform.z0 : 32, pz1 = south ? 36 : S.platform.z1;                   // 역 단면 전체 z(뒷벽 ~ 건너편 벽)
    const edge = south ? S.platform.z1 : S.platform.z0, back = south ? S.platform.z0 : S.platform.z1, far = south ? 36 : 32;
    const pk = south ? 'pz' : 'nz', fk = south ? 'nz' : 'pz';                                     // 뒷벽 면 방향(승강장 쪽을 봄), 건너편 벽 면 방향
    const sign = stationSignTex(key, { name: S.name, roman: S.roman, hanja: S.hanja, prev: PREV_NEXT[key][0], next: PREV_NEXT[key][1], wear: S.look === 'dying' ? 70 : 30, grime: S.look === 'dying' });
    const g = new THREE.Group(); g.name = 'stop:' + key; g.visible = false;
    let seed = { saeteo: 3, angol: 5, binteo: 9 }[key]; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const faces = solo('stopFaces:' + key, () => {
      const pzA = Math.min(edge, back), pzB = Math.max(edge, back), eIn = south ? edge - 0.35 : edge + 0.35;
      // 승강장 바닥·끝선·점자 블록·승강장 끝 면
      box(X0, FY, south ? back : eIn, X1, FY, south ? eIn : back, { top: 'floorStone' });
      box(X0, FY, Math.min(eIn, edge), X1, FY, Math.max(eIn, edge), { top: 'edge' });
      plate('py', (X0 + X1) / 2, FY + 0.004, south ? edge - 0.85 : edge + 0.85, X1 - X0, 0.3, 'tactile');
      face(south ? 'pz' : 'nz', [X0, TY, edge], [X1, FY, edge], 'concrete');
      // 선로(바닥·레일), 천장, 건너편 벽(콘크리트 밑 + 타일 + 위 타일), 뒷벽
      box(X0, TY, south ? edge : 32, X1, TY, south ? 36 : edge, { top: 'track' });
      for (const rz of RAIL_Z) box(X0, TY, rz - 0.035, X1, RAIL_TOP, rz + 0.035, { top: 'rail', side: 'rail' }, { occl: false });
      box(X0, PT, pz0, X1, PT, pz1, { bot: 'ceilPanel' });
      face(fk, [X0, TY, far], [X1, FY, far], 'concrete'); face(fk, [X0, FY, far], [X1, -3, far], { t: WT, yb: FY }); face(fk, [X0, -3, far], [X1, PT, far], 'tileUpper');
      const stairX = key === 'binteo' ? [46.5, 50.5] : null;
      for (const [a, b] of stairX ? [[X0, stairX[0]], [stairX[1], X1]] : [[X0, X1]]) { face(pk, [a, FY, back], [b, -3, back], { t: WT, yb: FY }); face(pk, [a, -3, back], [b, PT, back], 'tileUpper'); }
      // 양 끝 벽(승강장 쪽) + 선로 위 갱도 입구 머리(터널 천장 -3.2 ~ 승강장 천장)
      for (const [x, k] of [[X0, 'px'], [X1, 'nx']]) {
        face(k, [x, FY, pzA], [x, -3, pzB], { t: WT, yb: FY }); face(k, [x, -3, pzA], [x, PT, pzB], 'tileUpper');
        face(k, [x, TUNC, south ? edge : 32], [x, PT, south ? 36 : edge], 'concrete');
      }
      // 기둥 줄(뒷벽 쪽)
      const pzc = south ? back + 1.6 : back - 1.6;
      for (let x = X0 + 4; x < X1 - 2; x += 6) { if (stairX && x > stairX[0] - 1 && x < stairX[1] + 1) continue; box(x - 0.3, FY, pzc - 0.3, x + 0.3, -3, pzc + 0.3, { side: { t: WT, yb: FY } }); box(x - 0.3, -3, pzc - 0.3, x + 0.3, PT, pzc + 0.3, { side: 'tileUpper' }); }
      // 역명판: 건너편 벽에 12m마다, 뒷벽에 몇 장
      for (let x = X0 + 8; x < X1 - 4; x += 12) plate(fk, x, -4.35, far + (south ? -0.02 : 0.02), 2.4, 0.9, sign);
      for (let x = X0 + 14; x < X1 - 4; x += 24) plate(pk, x, -4.35, back + (south ? 0.02 : -0.02), 2.4, 0.9, sign);
      // 건너편 벽 광고 라이트박스(빈터는 불 꺼지고 찢김)
      for (const [x, ad] of [[X0 + 20, 'adDentist'], [X0 + 44, 'adAcademy2']]) {
        const zf = far + (south ? -0.1 : 0.1);
        box(x - 0.5, -5.3, Math.min(far, zf), x + 0.5, -3.86, Math.max(far, zf), { [fk]: null, side: 'lightbox', top: 'lightbox', bot: 'lightbox' }, { occl: false });
        if (S.look !== 'dying') plate(fk, x, -4.58, zf + (south ? -0.002 : 0.002), 0.92, 1.29, { t: ad, glow: S.look === 'oneRow' ? 0.12 : 0.06 });
        else plate(fk, x, -4.7, zf + (south ? -0.002 : 0.002), 0.92, 0.9, 'stain1');
      }
      // 벤치
      const benches = key === 'saeteo' ? [X0 + 22, X0 + 46] : key === 'angol' ? [X0 + 30, X0 + 52] : [X0 + 18];
      for (const x of benches) { const zA = south ? back + 0.2 : back - 0.65, zB = zA + 0.45, zk = south ? back + 0.05 : back - 0.1; box(x - 0.9, FY + 0.42, zA, x + 0.9, FY + 0.46, zB, { top: 'benchSeat', side: 'metal' }); box(x - 0.9, FY + 0.5, zk, x + 0.9, FY + 0.88, zk + 0.05, 'benchSeat'); for (const bx of [x - 0.8, x + 0.8]) box(bx - 0.03, FY, zA + 0.05, bx + 0.03, FY + 0.42, zB - 0.05, 'darkMetal', { occl: false }); }
      // 바닥·천장 얼룩
      for (let k = 0; k < (S.look === 'dying' ? 16 : 8); k++) plate('py', X0 + 2 + r() * (X1 - X0 - 4), FY + 0.004 + r() * 0.002, Math.min(back, edge) + 0.6 + r() * (Math.abs(edge - back) - 1.2), 0.6 + r() * 0.9, 0.5 + r() * 0.8, ['stain0', 'stain1', 'stain2'][(r() * 3) | 0]);
      for (let k = 0; k < (S.look === 'dying' ? 9 : 4); k++) { const w = 0.8 + r() * 0.6; plate('ny', X0 + 3 + r() * (X1 - X0 - 6), PT - 0.004, Math.min(back, far) + 1 + r() * (Math.abs(far - back) - 2), w, w * 0.8, r() < 0.3 ? 'ceilHole' : 'ceilStain'); }
      // 출구 안내
      plate(pk, X0 + 26, -5.55, back + (south ? 0.012 : -0.012), 0.5, 0.19, { t: 'exitGuide', basic: true });
      halo(pk, X0 + 26, -5.55, back + (south ? 0.012 : -0.012), 0.9, 0.5, PALETTE.sign, 0.3);
      if (key === 'binteo') {
        // 출구 계단(남쪽으로 올라감) + 계단 위 가로등 하나 + '재개발 구역 출입 통제' 현수막
        const [sa, sb] = stairX, z0s = back, z1s = back - 5.5, ytop = FY + 3.4;
        const n = 20, run = (z0s - z1s) / n, rise = (ytop - FY) / n;
        for (let i = 0; i < n; i++) { const za = z0s - i * run, zb = za - run, yt = FY + (i + 1) * rise, yr = FY + i * rise; quad([[sa, yt, zb], [sb, yt, zb], [sb, yt, za], [sa, yt, za]], [[0, 1], [4, 1], [4, 0], [0, 0]], 'stepTread'); quad([[sb, yr, za], [sa, yr, za], [sa, yt, za], [sb, yt, za]], [[0, 0], [4, 0], [4, 1], [0, 1]], 'stepRiser'); }
        face('px', [sa, FY - 0.3, z1s], [sa, ytop + 3, z0s], { t: WT, yb: FY }); face('nx', [sb, FY - 0.3, z1s], [sb, ytop + 3, z0s], { t: WT, yb: FY });
        quad([[sa, PT, z0s], [sb, PT, z0s], [sb, ytop + 2.6, z1s], [sa, ytop + 2.6, z1s]], [[0, 0], [2, 0], [2, 3], [0, 3]], 'ceilPanel');
        face('pz', [sa, ytop, z1s], [sb, ytop + 2.6, z1s], 'tunnel');                                       // 계단 끝 = 바깥 밤(어둠)
        plate('pz', (sa + sb) / 2 + 1.1, ytop + 1.6, z1s + 0.05, 0.22, 0.14, { t: 'streetLamp', basic: true });   // 가로등
        box((sa + sb) / 2 + 1.07, ytop, z1s + 0.02, (sa + sb) / 2 + 1.13, ytop + 1.55, z1s + 0.06, 'darkMetal', { occl: false });
        halo('pz', (sa + sb) / 2 + 1.1, ytop + 1.6, z1s + 0.08, 2.4, 1.8, 0xffa040, 0.5);
        halo('py', (sa + sb) / 2 + 0.6, ytop + 0.01, z1s + 0.9, 2.6, 1.6, 0xffa040, 0.22);
        plate('pz', (sa + sb) / 2, -2.75, back + 0.03, 3.6, 0.68, 'banner');                                 // 계단 입구 위 현수막
        plate(fk, X0 + 33, -4.0, far - 0.03, 3.6, 0.68, 'banner');                                           // 건너편 벽에도 한 장
        plate('pz', sb + 1.6, -2.6, back + 0.02, 2.0, 0.4, 'guideYellow');
        // 출입 통제 띠(계단 앞을 가로지름)
        box(sa + 0.05, FY + 0.95, back + 0.25, sb - 0.05, FY + 1.0, back + 0.28, { all: 'tactile' }, { occl: false });
        for (const x of [sa + 0.05, sb - 0.05]) box(x - 0.03, FY, back + 0.22, x + 0.03, FY + 1.05, back + 0.31, 'metal', { occl: false });
      }
    }, { zone: ['outside', 0], occl: false });
    g.add(faces);
    // 형광등: 승강장 위 두 줄. look: oneRow = 한 줄만, half = 하나 걸러, dying = 반 넘게 나가고 몇 개가 틱틱
    const rows = south ? [28.0, 30.4] : [37.0, 39.4], kk = { n: 0 };
    for (const z of rows) for (let x = X0 + 1.5; x < X1 - 1; x += 2.4) {
      const i = kk.n++, rr = r();
      const dead = S.look === 'oneRow' ? z === rows[0] : S.look === 'half' ? i % 2 === 1 : (i % 5 !== 0 && i % 7 !== 3) || rr < 0.15;   // dying: 열에 여덟쯤 나감
      kit.fixture('outside', x, PT - 0.045, z, true, 0, 0, null, { group: key, dead, sick: S.look === 'dying' ? !dead && rr > 0.8 : S.look === 'half' && i === 7 });
    }
    const st = { key, S, g, south, light: new THREE.Vector3((X0 + X1) / 2, -3.0, south ? 29.2 : 38.1), look: LOOK[S.look], sStop: null, platZ: south ? [S.platform.z0 + 0.3, edge] : [edge, S.platform.z1 - 0.3] };
    root.add(g);
    return st;
  }
  for (const key of ['saeteo', 'angol', 'binteo']) stops[key] = stopGroup(key);

  // ════════════════════════════════════════════
  // 7. 세나루 철교: 8m 트러스 모듈(인스턴스), 갱도 입구 둘, 검은 강, 불 꺼진 아파트 실루엣, 밤하늘, 노란 점멸 신호 셋
  // ════════════════════════════════════════════
  const BR = STOPS.bridge, TG = BR.trussGap;
  const bridgeG = new THREE.Group(); bridgeG.name = 'bridge'; bridgeG.visible = false; root.add(bridgeG);
  const trussIM = (() => {
    const g = new Geo(), uv = P => P.map(p => [(p[0] + p[2]) / 0.6, p[1] / 0.6]), zs = [[30.75, 31.05], [36.95, 37.25]];
    for (const [za, zb] of zs) {
      const zc = (za + zb) / 2;
      g.box([0, -8.7, za], [TG, -7.45, zb], uv);                                    // 아래 현(트러스 밑)
      g.box([0, -1.85, za + 0.03], [TG, -1.55, zb - 0.03], uv);                     // 위 현
      g.box([-0.13, -8.7, za - 0.02], [0.13, -1.55, zb + 0.02], uv);                // 기둥(8m마다)
      g.beam([0.16, -8.3, zc], [TG - 0.16, -1.95, zc], 0.22, 0.2, [0, 0, 6, 0.4]);   // 사재
      g.box([TG / 2 - 0.05, -8.7, za + 0.02], [TG / 2 + 0.05, -1.55, zb - 0.02], uv);   // 가운데 가는 수직재
    }
    g.box([-0.09, -1.85, 31.0], [0.09, -1.62, 37.0], uv);                           // 위 가로보
    g.beam([0.2, 31.1, -1.7], [TG - 0.2, 36.9, -1.7], 0.1, 0.12, [0, 0, 6, 0.3]);   // 위 가새(xz 평면 → 아래서 y/z 바꿔 넣음)
    { const n = g.p.length / 3 - 16; for (let k = n; k < n + 16; k++) { const y = g.p[k * 3 + 1], z = g.p[k * 3 + 2]; g.p[k * 3 + 1] = z; g.p[k * 3 + 2] = y; const ny = g.n[k * 3 + 1], nz = g.n[k * 3 + 2]; g.n[k * 3 + 1] = nz; g.n[k * 3 + 2] = ny; }
      for (let t = g.i.length - 24; t < g.i.length; t += 3) { const a = g.i[t + 1]; g.i[t + 1] = g.i[t + 2]; g.i[t + 2] = a; } }   // y↔z 바꾸면 감기는 방향이 뒤집힘
    g.box([-0.15, -8.05, 31.0], [0.15, -7.4, 37.0], uv);                            // 바닥 가로보
    for (const zc of [33.3, 34.7]) g.box([0, -7.95, zc - 0.16], [TG, -7.4, zc + 0.16], uv);   // 세로보(레일 밑)
    for (let k = 0; k < 14; k++) { const x = k * TG / 14 + 0.06; g.box([x, -7.4, 32.55], [x + 0.24, -7.22, 35.45], P => P.map(p => [p[0] * 2, p[2] * 0.4])); }   // 침목(틈 사이로 강이 보임)
    for (const rz of RAIL_Z) g.box([0, -7.22, rz - 0.035], [TG, RAIL_TOP, rz + 0.035], uv);
    for (const [za, zb] of [[31.1, 31.2], [36.8, 36.9]]) g.box([0, -7.4, za], [TG, -6.4, zb], P => P.map(p => [p[0] / 0.6, p[1] / 0.6]));   // 낮은 난간 판
    const m = new THREE.InstancedMesh(g.build(), zmat('outside', 0, 'truss', 'inst'), 40); m.name = 'bridgeTruss'; m.count = 0; m.castShadow = false; m.receiveShadow = true; m.frustumCulled = false;
    bridgeG.add(m); return m;
  })();
  // 갱도 입구(철교 앞뒤): 콘크리트 머리벽 + 명판. 로컬 x = 0이 입구 면
  function portal(name, kind) {
    const k = kind, plateK = kind;
    const grp = solo(name, () => {
      wallPlane(k, 0, 6, 62, -24, 7, [[RZ[0], RZ[1], TY, TUNC]], 'concrete');
      plate(plateK, k === 'px' ? 0.02 : -0.02, -2.5, 34, 1.8, 0.6, 'plate1985');
    }, { zone: ['outside', 0] });
    grp.visible = false; bridgeG.add(grp); return grp;
  }
  const portalA = portal('portalA', 'px'), portalB = portal('portalB', 'nx');
  // 첫 기둥 안쪽 명판(창 높이, 양쪽): 지나갈 때 읽힘
  const bridgePlates = solo('bridgePlates', () => { plate('pz', 0.5, -4.6, 31.27, 0.9, 0.3, 'plate1985'); plate('nz', 0.5, -4.6, 36.73, 0.9, 0.3, 'plate1985'); box(0.03, -4.8, 31.05, 0.97, -4.4, 31.25, 'truss'); box(0.03, -4.8, 36.75, 0.97, -4.4, 36.95, 'truss'); }, { zone: ['outside', 0] });
  bridgeG.add(bridgePlates);
  const riverTex = tex('river');
  const river = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), zmat('outside', 0, 'river')); river.rotation.x = -Math.PI / 2; river.name = 'river'; river.receiveShadow = false; river.frustumCulled = false; bridgeG.add(river);
  const cityTex = tex('city').clone(); cityTex.wrapS = THREE.RepeatWrapping; cityTex.repeat.set(5, 1); cityTex.needsUpdate = true;
  // 하늘·실루엣은 카메라 먼 면(80m) 안: 지금 칸 가운데를 따라다님(아주 먼 배경처럼 움직이지 않음). 실루엣 밑단 = 눈높이 1.5° 아래
  const CITY = { r: 64, h: 12, y0: -6.1 }, SKY_R = 70;
  const city = new THREE.Mesh(new THREE.CylinderGeometry(CITY.r, CITY.r, CITY.h, 48, 1, true), new THREE.MeshBasicMaterial({ map: cityTex, color: 0xffffff, side: THREE.BackSide, alphaTest: 0.5, fog: false }));
  city.name = 'cityline'; bridgeG.add(city);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(SKY_R, 24, 12), new THREE.MeshBasicMaterial({ map: tex('sky'), side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.name = 'nightSky'; sky.renderOrder = -1; bridgeG.add(sky);
  for (const o of [city, sky]) o.castShadow = o.receiveShadow = false;
  const signals = [36, 116, 196].map((du, k) => ({ du, side: k % 2 ? 'S' : 'N', ph: k * 0.37 })), SIG_Y = -4.62;   // 창 높이(창 띠 가운데)

  // ════════════════════════════════════════════
  // 8. 달리는 터널(구간 밖): 벽·천장·선로·레일을 매 프레임 구간 틈에 맞춰 자르고, 등·빛 웅덩이
  // ════════════════════════════════════════════
  const runMat = {
    wall: zmat('outside', 0, 'tunnelRun'), track: zmat('outside', 0, 'trackRun'), rail: zmat('outside', 0, 'railRun'),
  };
  for (const k in runMat) runMat[k].userData.fillK = 0;      // 터널은 채움 없이 늘 어둡게(등 빛만)
  for (const n of ['carBody', 'carRoof', 'bellows', 'darkMetal']) zmat('outside', 0, n).userData.fillK = 0.45;
  zmat('outside', 0, 'truss').userData.fillK = 1; zmat('outside', 0, 'truss', 'inst').userData.fillK = 1; zmat('outside', 0, 'river').userData.fillK = 0.6;
  zmat('outside', 0, 'carBody', 'inst').userData.fillK = 0.45;
  zmat('c3', 0, 'cabWall').userData.fillK = 0.55; zmat('c1', 1, 'cabWall').userData.fillK = 0.55;
  const runWall = new Dyn(48, runMat.wall, 'tunnelRun:walls', { receive: true });
  const runTrack = new Dyn(8, runMat.track, 'tunnelRun:track', { receive: true });
  const runRail = new Dyn(24, runMat.rail, 'tunnelRun:rails');
  const lampMat = new THREE.MeshBasicMaterial({ map: tex('lampRun') }); lampMat.name = 'tunnelLamp';
  const runLamps = new Dyn(16, lampMat, 'tunnelRun:lamps');
  const haloT = tex('halo'), spillT = tex('spill');
  const addMat = (t, name) => { const m = new THREE.MeshBasicMaterial({ map: t, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }); m.name = name; return m; };
  const runHalos = new Dyn(40, addMat(haloT, 'tunnelRun:halos'), 'tunnelRun:halos', { color: true, order: 3 });
  const spill = new Dyn(240, addMat(spillT, 'windowSpill'), 'windowSpill', { color: true, order: 3 });
  for (const d of [runWall, runTrack, runRail, runLamps, runHalos, spill]) root.add(d.mesh);

  // ════════════════════════════════════════════
  // 9. 형광등·구역 라이트 → 마무리
  // ════════════════════════════════════════════
  kit.buildTubes({ dead: [], seed: 11, parents: { block: blockG, saeteo: stops.saeteo.g, angol: stops.angol.g, binteo: stops.binteo.g } });
  const LY = T.light.y;
  const LIGHTS = {
    platform: [[18.0, -3.9, 28.6], 8, 18, 1.0, 0.19],
    c3: [[CXM[0], LY, TZ.aisle], 5.2, T.light.dist, 1.0, 0.25],
    c2: [[CXM[1], LY, TZ.aisle], 5.2, T.light.dist, 1.0, 0.25],
    c1: [[CXM[2], LY, TZ.aisle], 5.2, T.light.dist, 1.0, 0.25],
    outside: [[30, -4.4, 35.6], 0, 10, 1.4, 0],
  };
  kit.zoneLights(LIGHTS);
  CARS.forEach((id, k) => { Z[id].halfPos = new THREE.Vector3(CXM[k] - 4.5, LY, TZ.aisle); });
  const PLAT_LIGHT = new THREE.Vector3(...LIGHTS.platform[0]);
  kit.finish();
  // 빛 가림: PointLight는 벽을 못 막으므로(그림자 없음) 재질마다 '자기 구역 라이트(+바깥)'만 온전히 받고 다른 라이트는 k배.
  // 3호차 불이 2호차 끝·터널 벽·승강장 천장을 비추지 않게(2호차 불 꺼짐, 창이 거울이 되는 어두운 바깥). 손전등(SpotLight)은 그대로
  const L_OUT = Z.outside.light, L_PLAT = Z.platform.light;
  for (const id of CARS) for (const p of [0, 1]) for (const m of Z[id].mats[p]) { const ceil = /\|carCeil$/.test(m.name); if (ceil) m.userData.fillK = 1.35; lightMask(m, [Z[id].light, L_OUT], 0.03, null, ceil ? 0.3 : 1); }
  for (const m of Z.platform.mats[0]) lightMask(m, [L_PLAT, L_OUT], 0.3);
  // 달리는 터널 벽: 불 켜진 칸의 창 앞만 창 모양으로 밝게(벽 무늬에 곱해지는 빛 — 가산 판은 무늬 없이 뿌옇게 떴음)
  const NW = 40, winU = { value: Array.from({ length: NW }, () => new THREE.Vector3()) }, winC = { value: new THREE.Color(1.0, 0.92, 0.78) };
  const winSpans = [];
  for (const id of CARS) { for (const [a, b, part] of winList[id]) winSpans.push({ id, a, b, part }); for (const d of T.doors) { const x = C[id].x0 + d; winSpans.push({ id, a: x - 0.45, b: x + 0.45, part: partOf(id, x) }); } }
  const WIN_PATCH = { key: 'win', patch(sh) {
    sh.uniforms.uWin = winU; sh.uniforms.uWinC = winC;
    sh.vertexShader = 'varying vec3 vWPos;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n#ifdef USE_INSTANCING\n\tvWPos = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xyz;\n#else\n\tvWPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\n#endif');
    sh.fragmentShader = `varying vec3 vWPos;\nuniform vec3 uWin[ ${NW} ];\nuniform vec3 uWinC;\n` + sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
	{ float yv = smoothstep( ${(FY + 0.3).toFixed(2)}, ${(FY + 0.95).toFixed(2)}, vWPos.y ) * ( 1.0 - smoothstep( ${(FY + 1.8).toFixed(2)}, ${(FY + 2.7).toFixed(2)}, vWPos.y ) );
	  float wl = 0.0;
	  if ( yv > 0.0 ) for ( int i = 0; i < ${NW}; i ++ ) { vec3 w = uWin[ i ]; if ( w.z <= 0.0 ) continue; wl += w.z * smoothstep( w.x - 0.5, w.x + 0.15, vWPos.x ) * ( 1.0 - smoothstep( w.y - 0.15, w.y + 0.5, vWPos.x ) ); }
	  reflectedLight.indirectDiffuse += uWinC * ( wl * yv ) * diffuseColor.rgb; }`);
  } };
  const winLit = new Set([runMat.wall, zmat('outside', 0, 'truss'), zmat('outside', 0, 'truss', 'inst'), zmat('outside', 0, 'plate1985')]);   // 창 바로 바깥에서 창 빛을 받는 것(터널 벽·철교 트러스·명판)
  for (const m of Z.outside.mats[0]) { const run = Object.values(runMat).includes(m); lightMask(m, run ? [L_OUT, L_OUT] : [L_OUT, L_PLAT], run ? 0.05 : 0.28, winLit.has(m) ? WIN_PATCH : null); }
  function updateWinLight() {
    let i = 0;
    for (const w of winSpans) {
      if (i >= NW) break;
      const z = Z[w.id], b = z.on ? z.level * z.k * z.gain * (z.half && w.part === 1 ? 0 : 1) * (z.em ? 0.35 : 1) : 0;
      winU.value[i++].set(w.a, w.b, b * WIN_K);
    }
    for (; i < NW; i++) winU.value[i].set(0, 0, 0);
  }
  const WIN_K = 1.5;

  // ───────── world.cushion(pos, k): 빈자리 방석이 꺼짐 ─────────
  // pos(Vector3 또는 [x,y,z])에 가장 가까운 좌석 칸(같은 칸·같은 쪽, 0.3m 안). k 0..1 → 가운데가 방석 두께의 30%만큼 내려감(scale.y 1 → 0.7).
  // 방석 윗면은 병합 메시 안의 칸별 조각이라 그 칸 점만 옮기고 비탈 조각 법선을 다시 셈(draw call 그대로). k를 빼면 지금 k. 칸이 없으면 null
  function cellAt(pos) {
    if (!pos) return null;
    const x = pos.x ?? pos[0], z = pos.z ?? pos[2], car = carOf(x), side = z > TZ.aisle ? 'N' : 'S';
    let best = null, bd = 0.3;
    for (const c of seatCells) { if (c.car !== car || c.side !== side) continue; if (Math.abs(z - (c.zw + c.zf) / 2) > T.seat.d / 2 + 0.4) return null; const d = x < c.x0 ? c.x0 - x : x > c.x1 ? x - c.x1 : 0; if (d < bd || (d === 0 && best && bd === 0 && Math.abs(x - (c.x0 + c.x1) / 2) < Math.abs(x - (best.x0 + best.x1) / 2))) { bd = d; best = c; } }
    return best;
  }
  function bindCell(c) {
    if (c.verts) return true;
    const E = 1e-4, zlo = Math.min(c.zw, c.zf) - E, zhi = Math.max(c.zw, c.zf) + E, inCell = (P, i) => Math.abs(P[i * 3 + 1] - c.y) < E && P[i * 3] > c.x0 - E && P[i * 3] < c.x1 + E && P[i * 3 + 2] > zlo && P[i * 3 + 2] < zhi;
    for (const m of root.children) {
      if (!m.isMesh || m.name !== c.car + '|' + c.part + '|seatMoq') continue;
      const P = m.geometry.attributes.position.array, n = P.length / 3, quads = [], verts = [];
      for (let q = 0; q + 3 < n; q += 4) {
        if (!(inCell(P, q) && inCell(P, q + 1) && inCell(P, q + 2) && inCell(P, q + 3))) continue;
        quads.push(q);
        for (let i = q; i < q + 4; i++) if ((Math.abs(P[i * 3] - c.xi[0]) < E || Math.abs(P[i * 3] - c.xi[1]) < E) && (Math.abs(P[i * 3 + 2] - c.zi[0]) < E || Math.abs(P[i * 3 + 2] - c.zi[1]) < E)) verts.push(i);
      }
      if (quads.length) { c.mesh = m; c.quads = quads; c.verts = verts; return true; }
    }
    return false;
  }
  const _ca = new THREE.Vector3(), _cb = new THREE.Vector3(), _cn = new THREE.Vector3();
  function setCushion(c, k) {
    k = clamp(+k || 0, 0, 1);
    if (!bindCell(c)) return null;
    if (Math.abs(k - c.k) < 1e-4) return c.k;
    c.k = k;
    const g = c.mesh.geometry, P = g.attributes.position.array, N = g.attributes.normal.array, y = c.y - CU_DROP * k;
    for (const i of c.verts) P[i * 3 + 1] = y;
    for (const q of c.quads) {   // 대각선 둘의 외적 = 휜 조각의 평균 법선
      _ca.set(P[(q + 2) * 3] - P[q * 3], P[(q + 2) * 3 + 1] - P[q * 3 + 1], P[(q + 2) * 3 + 2] - P[q * 3 + 2]);
      _cb.set(P[(q + 3) * 3] - P[(q + 1) * 3], P[(q + 3) * 3 + 1] - P[(q + 1) * 3 + 1], P[(q + 3) * 3 + 2] - P[(q + 1) * 3 + 2]);
      _cn.crossVectors(_ca, _cb).normalize();
      for (let i = q; i < q + 4; i++) { N[i * 3] = _cn.x; N[i * 3 + 1] = _cn.y; N[i * 3 + 2] = _cn.z; }
    }
    g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true;
    // 팬 자리 그늘(검은 둥근 알파 판, 팬 바닥 바로 위): 비탈에 가장자리가 묻혀 움푹한 곳 바닥만 어두워짐 — 형광등 채움이 비탈 음영을 덮어도 읽히게
    if (!c.decal && k > 0) {
      const w = c.xi[1] - c.xi[0], d = Math.abs(c.zi[1] - c.zi[0]);
      c.decal = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.05, d * 1.05).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: haloT, transparent: true, opacity: 0, depthWrite: false }));
      c.decal.position.set((c.x0 + c.x1) / 2, y, (c.zi[0] + c.zi[1]) / 2); c.decal.name = 'cushionDent:' + c.key; c.decal.renderOrder = 1; c.decal.raycast = () => {}; c.decal.castShadow = c.decal.receiveShadow = false;
      root.add(c.decal);
    }
    if (c.decal) { c.decal.visible = k > 0.01; c.decal.position.y = y + 0.004; c.decal.material.opacity = 0.7 * k; }
    return c.k;
  }
  function cushion(pos, k) {
    const c = cellAt(pos); if (!c) return null;
    return k === undefined ? c.k : setCushion(c, k);
  }

  // ───────── 상호작용 물건·판정 프록시(1장 방식: visible=false 재질) ─────────
  const A = ANCHORS;
  // 휴대폰(승강장 바닥, 켜진 화면이 위를 봄) — rig가 줍기에 맞춰 visible을 바꿈. setLit(on)
  const phone = new THREE.Group(); phone.name = 'phone';
  { const [px, py, pz] = A.phone, body = new THREE.MeshPhongMaterial({ color: 0x2a2c30, shininess: 0, specular: 0 });
    const scr = new THREE.MeshBasicMaterial({ color: 0xb8d4e8 }); scr.name = 'phoneScreen';
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.008, 0.095), body), bot = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 0.095), body);
    bot.position.set(0, 0.006, 0.05); lid.position.set(0, 0.004, -0.048);   // 펼친 폴더폰(뚜껑 쪽 화면)
    const sc = new THREE.Mesh(new THREE.PlaneGeometry(0.038, 0.05), scr); sc.rotation.x = -Math.PI / 2; sc.position.set(0, 0.0085, -0.05);
    const keys = new THREE.Mesh(new THREE.PlaneGeometry(0.036, 0.06), new THREE.MeshPhongMaterial({ color: 0x8a8c90, shininess: 0, emissive: 0x15202a })); keys.rotation.x = -Math.PI / 2; keys.position.set(0, 0.0125, 0.05);
    for (const m of [lid, bot, sc, keys]) { m.castShadow = true; m.receiveShadow = true; phone.add(m); }
    phone.position.set(px, py, pz); phone.rotation.y = 0.5;
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ map: haloT, color: 0x5a7a96, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.rotation.x = -Math.PI / 2; glow.position.set(0, 0.003, -0.05); glow.renderOrder = 3; glow.name = 'phoneGlow'; phone.add(glow);
    const hb = hitBox('phone', '휴대폰 줍기', px, py + 0.2, pz, 0.7, 0.4, 0.7); hb.position.sub(phone.position); hb.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.5); phone.add(hb);   // 바닥을 대충 내려다봐도 걸리게(0.36 → 0.7m)
    phone.userData.lit = true;
    phone.userData.setLit = on => { phone.userData.lit = !!on; scr.color.set(on ? 0xb8d4e8 : 0x101418); glow.visible = !!on; };
    blockG.add(phone); interact(phone, 'phone', '휴대폰 줍기');
  }
  // 수칙지 클립보드(3호차 남쪽 좌석, 남자가 앉았던 자리)
  const clip2 = solo('clip2', () => { const [cx, cy, cz] = A.clip2; box(cx - 0.12, cy - 0.005, cz - 0.16, cx + 0.12, cy + 0.01, cz + 0.16, { top: { t: 'clipboard', rot: 3 }, side: 'deskTop', bot: null }, { occl: false }); }, { zone: ['c3', 0] });
  { const [cx, cy, cz] = A.clip2, h = hitBox('clip2', '수칙지 줍기', cx, cy + 0.04, cz, 0.36, 0.14, 0.42); clip2.add(h); }
  root.add(clip2); interact(clip2, 'clip2', '수칙지 줍기');
  // 휴대폰 둘 자리: 판정 = 그 좌석 한 칸 전체(0.45 × 0.5, 방석 위 0.5m 높이) — 처음 하는 사람이 0.5m 상자를 못 맞혀 42초 막혔음.
  // 방석 위에 아주 희미한 빛 웅덩이(가산, 1호차 객실등 밝기를 따름): '여기'가 저절로 눈에 들어오게. 반사에도 비침
  const placeCell = (() => { const [x, , z] = A.phonePlace, side = z > TZ.aisle ? 'N' : 'S'; return seatCells.find(c => c.side === side && x >= c.x0 - 1e-3 && x <= c.x1 + 1e-3 && carOf(x) === c.car) || null; })();
  const placeGlow = (() => {
    const [x, , z] = A.phonePlace, cx = placeCell ? (placeCell.x0 + placeCell.x1) / 2 : x, cz = placeCell ? (placeCell.zw + placeCell.zf) / 2 : z;
    const h = hitBox('phonePlace', '휴대폰 두기', cx, FY + T.seat.h + 0.25, cz, T.seat.w, 0.5, T.seat.d); interact(h, 'phonePlace', '휴대폰 두기');
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.7).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: haloT, color: 0x000000, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.set(cx, FY + T.seat.h + 0.004, cz); m.renderOrder = 3; m.name = 'phonePlaceGlow'; m.castShadow = m.receiveShadow = false; m.raycast = () => {};
    m.userData.base = new THREE.Color(0x6a6458); m.userData.on = true; root.add(m);
    return m;
  })();
  const boardHit = (() => { const [x, , z] = A.boardDoor, h = hitBox('boardDoor', '타기', x, FY + 0.95, z, T.doorW, T.doorH, 0.3); interact(h, 'boardDoor', '타기'); return h; })();
  const boardDoorO = () => doorList.find(o => o.side === 'S' && o.car === 'c3' && Math.abs(o.x - A.boardDoor[0]) < 0.1);
  // rig가 물건 그룹을 숨기면(visible = false) 판정 상자도 같이 숨김: 레이캐스터는 부모가 숨어도 자식을 맞히고, game은 맞은 메시 자신의 visible만 봄
  for (const g of [phone, clip2]) {
    let vis = true; const hits = g.children.filter(c => c.name.indexOf('hit:') === 0);
    Object.defineProperty(g, 'visible', { configurable: true, get: () => vis, set: v => { vis = !!v; for (const h of hits) h.visible = vis; } });
  }
  interactables.set('gang32', gangways.g32.mesh); interactables.set('gang21', gangways.g21.mesh);
  interactables.set('cabDoor1', cabDoors.c1.mesh); interactables.set('cabDoor3', cabDoors.c3.mesh);

  // ════════════════════════════════════════════
  // 10. 문 API
  // ════════════════════════════════════════════
  const DOOR_T = 0.8, BOUNCE_T = 0.35;
  let exitOK = false;
  const pickDoors = (side, which) => {
    let list = doorList.filter(o => o.side === side);
    if (which == null || which === 'all') return list;
    const ws = Array.isArray(which) ? which : [which], bd = A.boardDoor;
    return list.filter(o => ws.some(w => w === 'board' ? (o.car === 'c3' && Math.abs(o.x - bd[0]) < 0.1)
      : typeof w === 'number' ? doorList.filter(q => q.side === side).indexOf(o) === w
        : typeof w === 'string' ? (w === o.n || w === o.car || w === o.car + ':' + (o.i + 1))
          : w && typeof w === 'object' ? (!w.car || w.car === o.car) && (w.n == null || w.n === o.i + 1) && (w.x == null || Math.abs(w.x - o.x) < 0.7) : false));
  };
  const doors = {
    // side 'S'|'N', which: 없음 = 그쪽 전부 / 'board' = 3호차 문③(탑승) / '3-3'(호차-문) / 'c3' / { car, n(1..4) } / { x } / 배열
    open(side, which) { const ds = pickDoors(side, which); for (const o of ds) { o.target = 1; o.bounce = 0; } return ds.length; },
    close() { let n = 0; for (const o of doorList) if (o.target) { o.target = 0; o.bounce = 0; n++; } return n; },
    isOpen() { return doorList.some(o => o.target === 1 || o.f > 0.01); },
    // 닫히다 튕겨 다시 열림(수칙 3): 닫히는 중이거나 방금 닫힌 문짝이 '퉁' 하고 다시 열려 그대로 열려 있음 — 다시 닫으려면 close()
    bounce() { let n = 0; for (const o of doorList) if ((o.target === 0 && o.f > 0.001) || o.justClosed > 0) { o.target = 1; o.bounce = BOUNCE_T; n++; } return n; },
    // 문간 상자(문 폭 × 벽에서 안쪽 0.7m): 열렸거나 열리는·닫히는 중인 그쪽 문
    boxes(side) {
      return doorList.filter(o => o.side === side && (o.target === 1 || o.f > 0.02)).map(o => {
        const z0 = side === 'S' ? TZ.inS : TZ.inN - 0.7, z1 = side === 'S' ? TZ.inS + 0.7 : TZ.inN;
        return { x0: o.x - DW, x1: o.x + DW, z0, z1, side, car: o.car, n: o.n, i: o.i, open: o.f };
      });
    },
    allowExit(b) { exitOK = !!b; return exitOK; },
    exitAllowed() { return exitOK; },
    progress() { let m = 0; for (const o of doorList) m = Math.max(m, o.f); return m; },   // 0 닫힘 ~ 1 다 열림(가장 많이 열린 문)
    moving() { return doorList.some(o => (o.target === 1 && o.f < 1) || (o.target === 0 && o.f > 0)); },
    list() { return doorList.map(o => ({ car: o.car, side: o.side, n: o.n, x: o.x, f: +o.f.toFixed(3), target: o.target })); },
    snapshot() { return doorList.map(o => [o.target, +o.f.toFixed(3)]); },
    restore(s) { if (!Array.isArray(s)) return; s.forEach((v, k) => { const o = doorList[k]; if (!o || !v) return; o.target = v[0] ? 1 : 0; o.f = clamp(+v[1] || 0, 0, 1); o.bounce = 0; placeLeaves(o); }); refreshGlass('S'); refreshGlass('N'); },
  };
  function stepDoors(dt) {
    let dirty = false;
    for (const o of doorList) {
      o.justClosed = Math.max(0, (o.justClosed || 0) - dt);
      const want = o.target, sp = o.bounce > 0 ? 1 / BOUNCE_T : 1 / DOOR_T;
      if (o.bounce > 0) o.bounce -= dt;
      if (o.f !== want) {
        const was = o.f;
        o.f = want ? Math.min(1, o.f + dt * sp) : Math.max(0, o.f - dt * sp);
        if (was > 0 && o.f === 0) o.justClosed = 0.6;
        placeLeaves(o); if (o.car === curCar) dirty = true;
      }
    }
    if (dirty) { refreshGlass('S'); refreshGlass('N'); }
  }

  // ════════════════════════════════════════════
  // 11. 걷기: walk('platform') = 승강장 블록 + 열린 문 + 객실 / walk('train') = 객실만(+ 열린 연결 통로·운전실)
  // ════════════════════════════════════════════
  let walkMode = 'platform', blockColsIn = false;
  function syncBlockCols() {
    const want = walkMode === 'platform' && sc.blockOn && sc.s < 0.01;
    if (want === blockColsIn) return;
    blockColsIn = want;
    if (want) colliders.push(...blockCols); else for (const b of blockCols) { const k = colliders.indexOf(b); if (k >= 0) colliders.splice(k, 1); }
  }
  const SXA = 14, SXB = 18;
  function floorAt(x, z) {
    // 객실(운전실 빼고)
    for (const id of CARS) {
      const c = C[id], cab = cabSpan(id);
      const a = c.cab === 'rear' ? cab[1] : c.x0 + 0.1, b = c.cab === 'front' ? cab[0] : c.x1 - 0.1;
      if (z >= TZ.inS && z <= TZ.inN) {
        if (x >= a && x <= b) return FY;
        // 운전실(수칙 7)은 문이 열려도 바닥이 없음: 문간에서 들여다볼 수만 있다(안은 비어 있고 계기 바늘만 떪). 걸어 들어가 계기판 앞에 서던 것 막음
      }
    }
    // 연결 통로(연결문이 열렸을 때만)
    for (const gid in GANG) {
      const G = GANG[gid], xa = C[G.rear].x1 - 0.1, xb = C[G.front].x0 + 0.1;
      if (x >= xa && x <= xb && Math.abs(z - TZ.aisle) <= 0.5) return gangState[gid].f > 0.7 ? FY : null;
    }
    // 열린 출입문 문턱(타기 전 승강장에서, 또는 내리기가 허락됐을 때)
    const outOK = walkMode === 'platform' || exitOK;
    if (outOK && (z < TZ.inS || z > TZ.inN)) for (const o of doorList) {
      if (o.f < 0.6 || Math.abs(x - o.x) > DW) continue;
      if (o.side === 'S' && z >= TZ.outS - 0.3 && z < TZ.inS) return FY;
      if (o.side === 'N' && z <= TZ.outN + 0.3 && z > TZ.inN) return FY;
    }
    // 솔고개 승강장 블록(떠나기 전, 승강장 걷기일 때만)
    if (walkMode === 'platform' && sc.blockOn && sc.s < 0.01) {
      if (x >= SXA && x <= SXB && z >= 16.6 && z <= 26) return stairFloor(z);
      if (x >= 0.72 && x <= 39.28 && z >= 26 && z <= 31.95) return FY;
    }
    // 정차역 승강장(내리기가 허락되고 그 역에 섰을 때)
    if (exitOK && sc.v < 0.01 && sc.stopAt && stops[sc.stopAt]) {
      const st = stops[sc.stopAt];
      if (x >= STOP_PLAT.x0 + 1 && x <= STOP_PLAT.x1 - 1 && z >= st.platZ[0] && z <= st.platZ[1]) return FY;
    }
    return null;
  }
  kit.motion(floorAt);
  function walk(mode) { if (mode !== 'platform' && mode !== 'train') return walkMode; walkMode = mode; syncBlockCols(); return walkMode; }

  // ════════════════════════════════════════════
  // 12. 달리는 바깥(scenery): s, v, 구간, 터널 기하, outside 라이트, 창 빛, 철교, 안개
  // ════════════════════════════════════════════
  // sc.stations[key] = sStop(그 역에 맞춰 섰을 때의 s) | null. 역 구간 u = [sStop + STOP_PLAT.x0 - 0.5, sStop + STOP_PLAT.x1 + 0.5]
  const sc = { s: 0, v: 0, phase: 'stopped', stopAt: 'solgogae', target: null, blockOn: true, bridge: null, stations: { saeteo: null, angol: null, binteo: null }, focus: null, t: 0, fogK: 0 };
  const listeners = {};
  const emit = (ev, a) => { for (const fn of listeners[ev] || []) { try { fn(a); } catch (e) { console.error('[train] scenery.' + ev, e); } } };
  const FRONT = C.c1.x1, REAR = C.c3.x0;
  const stopSpan = sStop => [sStop + STOP_PLAT.x0 - 0.5, sStop + STOP_PLAT.x1 + 0.5];
  function sectionsW() {   // 지금 구간들의 월드 x 범위
    const out = [];
    if (sc.blockOn) out.push([BLOCK_U[0] - sc.s, BLOCK_U[1] - sc.s, 'block']);
    for (const k in sc.stations) if (sc.stations[k] != null) { const [a, b] = stopSpan(sc.stations[k]); out.push([a - sc.s, b - sc.s, k]); }
    if (sc.bridge) out.push([sc.bridge.u0 - sc.s, (sc.bridge.u1 ?? Infinity) - sc.s, 'bridge']);
    return out;
  }
  const cruise = () => {
    const B = sc.bridge; if (!B) return RUN.tunnel;
    const uf = sc.s + FRONT + 40, ur = sc.s + REAR;
    return (uf > B.u0 && ur < (B.u1 ?? Infinity)) ? RUN.bridge : RUN.tunnel;
  };
  function kinematics(dt) {
    if (sc.phase === 'stopped') { sc.v = 0; return; }
    const vc = cruise(), vb = sc.target ? Math.sqrt(2 * RUN.decel * Math.max(0, sc.target.sStop - sc.s)) : Infinity;
    if (vb < sc.v) sc.v = vb;                                          // 감속 곡선: 남은 거리에서 정확히 서는 속도(1.0m/s²)
    else if (sc.v < Math.min(vc, vb)) sc.v = Math.min(vc, vb, sc.v + RUN.accel * dt);
    else if (sc.v > vc) sc.v = Math.max(vc, sc.v - RUN.decel * dt);
    let ns = sc.s + sc.v * dt;
    if (sc.target) {
      const left = sc.target.sStop - ns;
      if (left <= 0.0015 || (sc.v < 0.03 && left < 0.03)) {
        ns = sc.target.sStop; sc.v = 0; sc.phase = 'stopped'; sc.stopAt = sc.target.key; const k = sc.target.key; sc.target = null; sc.s = ns; emit('arrive', k); return;
      }
    }
    sc.s = ns;
  }
  // 구간 정리: 뒤로 다 빠진 역·철교는 내림, 블록은 80m 넘으면 숨김
  function prune() {
    for (const k in sc.stations) { const v = sc.stations[k]; if (v != null && stopSpan(v)[1] - sc.s < XMIN - 10 && sc.stopAt !== k && (!sc.target || sc.target.key !== k)) sc.stations[k] = null; }
    if (sc.bridge && sc.bridge.u1 != null && sc.bridge.u1 - sc.s < XMIN - 30) sc.bridge = null;
    if (sc.blockOn && sc.s > BLOCK_GONE) { sc.blockOn = false; emit('blockGone'); }
  }
  const scenery = {
    get s() { return sc.s; }, get speed() { return sc.v; }, get phase() { return sc.phase; }, get stopAt() { return sc.phase === 'stopped' ? sc.stopAt : null; },
    get arriving() { return sc.target ? sc.target.key : null; },
    moving() { return sc.v > 0.01 || sc.phase !== 'stopped'; },
    // 'tunnel' | 'stop' | 'bridge' (인자 없으면 지금 바깥). mode('bridge') = 앞에 갱도 출구를 두고 철교로(속도 8), mode('tunnel') = 철교 끝 갱도로.
    // mode('stop', key) = 그 역에 맞춰 선 채로 바로(디버그 점프·체크포인트용, 'solgogae'면 출발 전). 키가 없고 다가가는 역도 없으면 그 자리에 섬
    mode(m, a) {
      if (m == null) return outsideAt(sc.focus ?? CXM[CARS.indexOf(curCar)]);
      if (m === 'bridge') {
        const o = a || {};
        if (!sc.bridge || sc.bridge.u1 != null) sc.bridge = { u0: o.instant ? sc.s + REAR - 120 : sc.s + FRONT + (o.ahead ?? BRIDGE_AHEAD), u1: null };
        return 'bridge';
      }
      if (m === 'tunnel') {
        const o = a || {};
        if (sc.bridge && sc.bridge.u1 == null) sc.bridge.u1 = Math.max(o.instant ? sc.s + REAR - 60 : sc.s + FRONT + (o.ahead ?? BRIDGE_AHEAD), sc.bridge.u0 + 80);
        if (sc.phase === 'stopped' && !sc.target && o.go) scenery.depart();
        return 'tunnel';
      }
      if (m === 'stop') {
        const key = typeof a === 'string' ? a : (sc.target ? sc.target.key : sc.stopAt);
        if (key === 'solgogae' || stops[key]) return scenery.at(key);
        sc.v = 0; sc.phase = 'stopped'; sc.target = null; sc.stopAt = null; apply(); return 'stop';   // 역 없이 그 자리에 섬
      }
      return null;
    },
    // 감속해 열린 문과 맞춰 섬. 역은 열차 앞 안개 너머에서 미끄러져 들어온다
    arrive(key) {
      if (!stops[key]) return false;
      if (sc.phase === 'stopped' && sc.stopAt === key && sc.stations[key] != null) return true;
      let sStop = sc.s + Math.max(APPROACH, sc.v * sc.v / (2 * RUN.decel) + 60);
      if (sc.phase === 'stopped') sStop = sc.s + APPROACH + 50;
      const B = sc.bridge;
      if (B) {                                                          // 철교 위에서 부르면 역 60m 앞에서 철교를 끝냄
        const need = stopSpan(sStop)[0] - 60;
        if (B.u1 == null || B.u1 > need) B.u1 = Math.max(need, Math.max(B.u0 + 80, sc.s + FRONT + 30));
        if (stopSpan(sStop)[0] - 60 < B.u1) sStop = B.u1 + 60 - (STOP_PLAT.x0 - 0.5);
      }
      sc.stations[key] = sStop; sc.target = { key, sStop };
      if (sc.phase === 'stopped') { sc.phase = 'run'; emit('depart', sc.stopAt); sc.stopAt = null; }
      return true;
    },
    depart() {
      if (sc.phase !== 'stopped') return false;
      sc.phase = 'run'; const k = sc.stopAt; sc.stopAt = null; emit('depart', k); return true;
    },
    // 그 역에 선 채로 바로 놓음(시간 0). 'solgogae' = 출발 전(블록 + s 0)
    at(key) {
      sc.target = null; sc.v = 0; sc.phase = 'stopped'; sc.bridge = null;
      for (const k in sc.stations) sc.stations[k] = null;
      if (key === 'solgogae' || !stops[key]) { sc.s = 0; sc.blockOn = true; sc.stopAt = 'solgogae'; }
      else { sc.s = Math.max(sc.s, BLOCK_GONE + 400); sc.blockOn = false; sc.stations[key] = sc.s; sc.stopAt = key; }
      apply(true); return true;
    },
    // 게임 시간으로 진행(rig가 매 스텝 부름). 이것만이 열차를 움직인다 — 멈춤·게임오버 카드·체크포인트 중엔 안 불리므로 열차도 선다
    step(dt) { advance(Math.min(Math.max(+dt || 0, 0), 0.1)); },
    eta() { if (!sc.target) return sc.phase === 'stopped' ? 0 : null; const d = sc.target.sStop - sc.s; return sc.v > 0.1 ? d / Math.max(0.5, sc.v) + sc.v / (2 * RUN.decel) : d / 4; },
    outsideAt: x => outsideAt(x),
    // 바깥 밝기 0..1(그 x 창밖): 정차역 형광등 0.25~0.75, 터널 등이 지나갈 때 살짝, 철교 0.05
    brightAt: x => brightAt(x),
    focus(x) { sc.focus = typeof x === 'number' ? x : null; },
    // 카메라 흔들림 도우미: roll(rad) = ±0.4° 0.9Hz × 속도비, bump = 레일 이음매(18m)마다 0.18초 덜컹(0..1)
    sway(t) { const k = sc.v / RUN.tunnel; return { roll: Math.sin(t * Math.PI * 2 * RUN.sway.hz) * RUN.sway.rollDeg * Math.PI / 180 * k, bump: sc.v > 2 ? Math.max(0, 1 - mod(sc.s, L) / (sc.v * 0.18)) : 0 }; },
    on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); return () => { listeners[ev] = listeners[ev].filter(f => f !== fn); }; },
    snapshot() { return JSON.parse(JSON.stringify({ s: sc.s, v: sc.v, phase: sc.phase, stopAt: sc.stopAt, target: sc.target, blockOn: sc.blockOn, bridge: sc.bridge, stations: sc.stations })); },
    restore(o) {
      if (!o || typeof o !== 'object') return false;
      sc.s = +o.s || 0; sc.v = +o.v || 0; sc.phase = o.phase === 'stopped' ? 'stopped' : 'run'; sc.stopAt = o.stopAt || null;
      sc.target = o.target && stops[o.target.key] ? { key: o.target.key, sStop: +o.target.sStop } : null;
      sc.blockOn = o.blockOn != null ? !!o.blockOn : sc.s < BLOCK_GONE;
      sc.bridge = o.bridge ? { u0: +o.bridge.u0, u1: o.bridge.u1 == null ? null : +o.bridge.u1 } : null;
      for (const k in sc.stations) sc.stations[k] = o.stations && o.stations[k] != null ? +o.stations[k] : null;
      apply(true); return true;
    },
    sections: () => sectionsW().map(([a, b, k]) => ({ key: k, x0: +a.toFixed(2), x1: Number.isFinite(b) ? +b.toFixed(2) : null })),
  };
  function outsideAt(x) {
    for (const [a, b, k] of sectionsW()) if (x >= a && x <= b) return k === 'bridge' ? 'bridge' : k === 'block' ? 'stop' : 'stop';
    return 'tunnel';
  }
  function brightAt(x) {
    const u = x + sc.s;
    for (const [a, b, k] of sectionsW()) if (x >= a && x <= b) {
      if (k === 'bridge') return 0.05;
      if (k === 'block') return Z.platform.light.intensity > 0 ? 0.25 : 0;
      return 0.25 + 0.5 * stops[k].look.k * (Z.outside.on ? 1 : 0);
    }
    const lamp = 25 * Math.round((u - 12.5) / 25) + 12.5;
    return 0.08 * Math.max(0, 1 - Math.abs(lamp - u) / 6);
  }

  // 구간 틈(터널) 계산 → 벽·천장·선로·레일·등
  const _P = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], _UV = [[0, 0], [0, 0], [0, 0], [0, 0]];
  const setQ = (a, b) => { for (let k = 0; k < 4; k++) { _P[k][0] = a[k][0]; _P[k][1] = a[k][1]; _P[k][2] = a[k][2]; _UV[k][0] = b[k][0]; _UV[k][1] = b[k][1]; } };
  let freeSpans = [];
  function computeFree() {
    const sec = sectionsW().map(([a, b]) => [Math.max(XMIN, a), Math.min(XMAX, b)]).filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0]);
    const out = []; let x = XMIN;
    for (const [a, b] of sec) { if (a > x) out.push([x, a]); x = Math.max(x, b); }
    if (x < XMAX) out.push([x, XMAX]);
    freeSpans = out;
  }
  const isFreeX = x => freeSpans.some(([a, b]) => x >= a && x <= b);
  function buildRun() {
    const uo = mod(sc.s, 300);                                         // UV는 u에 붙임(300 = 6·1.2·25의 배수라 이음 없음)
    runWall.begin(); runTrack.begin(); runRail.begin();
    for (const [a, b] of freeSpans) {
      const ua = (a + uo), ub = (b + uo);
      const [zs, zn] = RZ;
      setQ([[a, TY, zs], [b, TY, zs], [b, TUNC, zs], [a, TUNC, zs]], [[ua / 6, 0], [ub / 6, 0], [ub / 6, 1], [ua / 6, 1]]); runWall.quad(_P, [0, 0, 1], _UV);
      setQ([[b, TY, zn], [a, TY, zn], [a, TUNC, zn], [b, TUNC, zn]], [[ub / 6, 0], [ua / 6, 0], [ua / 6, 1], [ub / 6, 1]]); runWall.quad(_P, [0, 0, -1], _UV);
      setQ([[a, TUNC, zn], [b, TUNC, zn], [b, TUNC, zs], [a, TUNC, zs]], [[ua / 6, 0.2], [ub / 6, 0.2], [ub / 6, 0.3], [ua / 6, 0.3]]); runWall.quad(_P, [0, -1, 0], _UV);
      setQ([[a, TY, zn], [b, TY, zn], [b, TY, zs], [a, TY, zs]], [[ua / 1.2, -zn / 1.2], [ub / 1.2, -zn / 1.2], [ub / 1.2, -zs / 1.2], [ua / 1.2, -zs / 1.2]]); runTrack.quad(_P, [0, 1, 0], _UV);
      // 구간(역·블록·철교 입구)과 맞닿는 곳: 좁은 벽(32/36)에서 넓은 벽으로 넘어가는 턱
      for (const [x, k] of [[a, 1], [b, -1]]) {
        if (x <= XMIN + 1e-3 || x >= XMAX - 1e-3) continue;
        const u1 = 0.25, u0 = 0;
        if (k > 0) { setQ([[x, TY, 32], [x, TY, zs], [x, TUNC, zs], [x, TUNC, 32]], [[u0, 0], [u1, 0], [u1, 1], [u0, 1]]); runWall.quad(_P, [1, 0, 0], _UV); setQ([[x, TY, zn], [x, TY, 36], [x, TUNC, 36], [x, TUNC, zn]], [[u0, 0], [u1, 0], [u1, 1], [u0, 1]]); runWall.quad(_P, [1, 0, 0], _UV); }
        else { setQ([[x, TY, zs], [x, TY, 32], [x, TUNC, 32], [x, TUNC, zs]], [[u0, 0], [u1, 0], [u1, 1], [u0, 1]]); runWall.quad(_P, [-1, 0, 0], _UV); setQ([[x, TY, 36], [x, TY, zn], [x, TUNC, zn], [x, TUNC, 36]], [[u0, 0], [u1, 0], [u1, 1], [u0, 1]]); runWall.quad(_P, [-1, 0, 0], _UV); }
      }
      for (const rz of RAIL_Z) {
        setQ([[a, RAIL_TOP, rz + 0.035], [b, RAIL_TOP, rz + 0.035], [b, RAIL_TOP, rz - 0.035], [a, RAIL_TOP, rz - 0.035]], [[0, 0], [1, 0], [1, 1], [0, 1]]); runRail.quad(_P, [0, 1, 0], _UV);
        setQ([[a, TY, rz + 0.035], [b, TY, rz + 0.035], [b, RAIL_TOP, rz + 0.035], [a, RAIL_TOP, rz + 0.035]], [[0, 0], [1, 0], [1, 0.3], [0, 0.3]]); runRail.quad(_P, [0, 0, 1], _UV);
        setQ([[b, TY, rz - 0.035], [a, TY, rz - 0.035], [a, RAIL_TOP, rz - 0.035], [b, RAIL_TOP, rz - 0.035]], [[0, 0], [1, 0], [1, 0.3], [0, 0.3]]); runRail.quad(_P, [0, 0, -1], _UV);
      }
    }
    runWall.end(); runTrack.end(); runRail.end();
    // 터널 등: u = 25k + 12.5, k 짝수 = 북쪽 벽, 홀수 = 남쪽 벽(높이 -4.4)
    runLamps.begin();
    const k0 = Math.ceil((XMIN + sc.s - 12.5) / 25), k1 = Math.floor((XMAX + sc.s - 12.5) / 25);
    for (let k = k0; k <= k1; k++) {
      const x = 25 * k + 12.5 - sc.s; if (!isFreeX(x - 0.3) || !isFreeX(x + 0.3)) continue;
      const north = mod(k, 2) === 0, z = north ? RZ[1] - 0.015 : RZ[0] + 0.015, y = -4.4;
      if (north) setQ([[x + 0.16, y - 0.1, z], [x - 0.16, y - 0.1, z], [x - 0.16, y + 0.1, z], [x + 0.16, y + 0.1, z]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      else setQ([[x - 0.16, y - 0.1, z], [x + 0.16, y - 0.1, z], [x + 0.16, y + 0.1, z], [x - 0.16, y + 0.1, z]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      runLamps.quad(_P, [0, 0, north ? -1 : 1], _UV);
    }
    runLamps.end();
  }
  // 창 빛 웅덩이 + 등 번짐(가산): 칸마다 지금 밝기로. 그 창 바깥에 승강장이 있으면 바닥에, 터널이면 벽에, 철교면 없음
  const SPILL_C = [1.0, 0.93, 0.8], EM_C = [0.9, 0.18, 0.12];
  function platformAt(x, side) {   // 그 x, 그 면 바깥에 승강장 바닥이 있으면 바닥 z 범위(가장자리 쪽)
    if (sc.blockOn && side === 'S' && x >= 0.5 - sc.s && x <= 39.5 - sc.s) return [30.3, 31.95];
    for (const k in sc.stations) { const v = sc.stations[k]; if (v == null) continue; const st = stops[k]; if ((st.S.side === side) && x >= STOP_PLAT.x0 + v - sc.s && x <= STOP_PLAT.x1 + v - sc.s) return side === 'S' ? [30.4, 32.0] : [35.3, 36.9]; }
    return null;
  }
  const onBridge = x => !!sc.bridge && x >= sc.bridge.u0 - sc.s && x <= (sc.bridge.u1 ?? Infinity) - sc.s;
  function buildSpill() {
    spill.begin(); runHalos.begin();
    for (const id of CARS) {
      const z = Z[id], base = z.on ? z.level * z.k * z.gain : 0; if (base <= 0.01) continue;
      const col = z.em ? EM_C : SPILL_C;
      for (const [a, b, part] of winList[id]) {
        const bb = base * (z.half && part === 1 ? 0 : 1) * (z.em ? 0.45 : 1); if (bb <= 0.01) continue;
        for (const side of ['S', 'N']) {
          const xm = (a + b) / 2; if (onBridge(xm)) continue;
          const pl = platformAt(xm, side), c = [col[0] * bb, col[1] * bb, col[2] * bb];
          if (pl) {
            const k = 0.24, cc = c.map(v => v * k), y = FY + 0.006, [za, zb] = pl;
            setQ([[a - 0.15, y, zb], [b + 0.15, y, zb], [b + 0.35, y, za], [a - 0.35, y, za]], [[0, 0], [1, 0], [1, 1], [0, 1]]); spill.quad(_P, [0, 1, 0], _UV, cc);
          } else {
            if (isFreeX(xm)) continue;                                      // 달리는 터널 벽은 셰이더 창 빛(updateWinLight)
            const k = 0.16, cc = c.map(v => v * k), zw = side === 'S' ? 32.012 : 35.988, y0 = FY + 0.45, y1 = FY + 2.35;
            if (side === 'S') setQ([[a - 0.3, y0, zw], [b + 0.3, y0, zw], [b + 0.3, y1, zw], [a - 0.3, y1, zw]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
            else setQ([[b + 0.3, y0, zw], [a - 0.3, y0, zw], [a - 0.3, y1, zw], [b + 0.3, y1, zw]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
            spill.quad(_P, [0, 0, side === 'S' ? 1 : -1], _UV, cc);
          }
        }
      }
    }
    // 열차 끝 등: 뒤(3호차) 미등이 선로·벽을 붉게, 앞(1호차) 전조등 자국이 희미하게 — 운전실 창 너머가 완전한 검정이 아니게(뒤 운전실의 손님 실루엣이 읽히게)
    if (!onBridge(REAR - 3)) {
      const c = [0.22, 0.03, 0.025], y = TY + 0.02;
      setQ([[REAR - 7, y, 35.9], [REAR - 0.2, y, 35.9], [REAR - 0.2, y, 32.1], [REAR - 7, y, 32.1]], [[0, 0], [1, 0], [1, 1], [0, 1]]); spill.quad(_P, [0, 1, 0], _UV, c);
      for (const [zw, nz] of [[isFreeX(REAR - 3) ? RZ[0] + 0.012 : 32.012, 1], [isFreeX(REAR - 3) ? RZ[1] - 0.012 : 35.988, -1]]) {
        const cc = c.map(v => v * 0.6);
        if (nz > 0) setQ([[REAR - 6, TY, zw], [REAR - 0.2, TY, zw], [REAR - 0.2, TY + 2.2, zw], [REAR - 6, TY + 2.2, zw]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
        else setQ([[REAR - 0.2, TY, zw], [REAR - 6, TY, zw], [REAR - 6, TY + 2.2, zw], [REAR - 0.2, TY + 2.2, zw]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
        spill.quad(_P, [0, 0, nz], _UV, cc);
      }
    }
    if (!onBridge(REAR - 3)) { const c = [0.08, 0.01, 0.008], x = REAR - 3.5; setQ([[x, TY, 36.4], [x, TY, 31.6], [x, TY + 3.6, 31.6], [x, TY + 3.6, 36.4]], [[0, 0], [1, 0], [1, 1], [0, 1]]); spill.quad(_P, [1, 0, 0], _UV, c); }   // 미등이 터널 먼지에 번진 붉은 기(뒤 운전실 창 너머)
    if (!onBridge(FRONT + 4)) { const c = [0.07, 0.07, 0.065], y = TY + 0.02; setQ([[FRONT + 0.3, y, 35.6], [FRONT + 11, y, 35.6], [FRONT + 11, y, 32.4], [FRONT + 0.3, y, 32.4]], [[0, 0], [1, 0], [1, 1], [0, 1]]); spill.quad(_P, [0, 1, 0], _UV, c); }
    // 터널 등 번짐(벽)
    const k0 = Math.ceil((XMIN + sc.s - 12.5) / 25), k1 = Math.floor((XMAX + sc.s - 12.5) / 25), lampOn = Z.outside.on ? Z.outside.k : 0;
    if (lampOn > 0) for (let k = k0; k <= k1; k++) {
      const x = 25 * k + 12.5 - sc.s; if (!isFreeX(x - 0.3) || !isFreeX(x + 0.3)) continue;
      const north = mod(k, 2) === 0, z = north ? RZ[1] - 0.02 : RZ[0] + 0.02, y = -4.4, c = [0.55 * lampOn, 0.42 * lampOn, 0.26 * lampOn];
      if (north) setQ([[x + 1.3, y - 0.9, z], [x - 1.3, y - 0.9, z], [x - 1.3, y + 0.9, z], [x + 1.3, y + 0.9, z]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      else setQ([[x - 1.3, y - 0.9, z], [x + 1.3, y - 0.9, z], [x + 1.3, y + 0.9, z], [x - 1.3, y + 0.9, z]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      runHalos.quad(_P, [0, 0, north ? -1 : 1], _UV, c);
    }
    // 철교 신호(노란 점멸) 번짐
    if (sc.bridge) for (const sg of signals) {
      const x = sc.bridge.u0 + sg.du - sc.s; if (x < XMIN || x > XMAX || (sc.bridge.u1 != null && x > sc.bridge.u1 - sc.s)) continue;
      const on = signalOn(sg), z = sg.side === 'N' ? 36.93 : 31.07, y = SIG_Y, c = [0.9 * on, 0.65 * on, 0.15 * on];
      if (on <= 0.01) continue;
      if (sg.side === 'N') setQ([[x + 0.8, y - 0.6, z], [x - 0.8, y - 0.6, z], [x - 0.8, y + 0.6, z], [x + 0.8, y + 0.6, z]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      else setQ([[x - 0.8, y - 0.6, z], [x + 0.8, y - 0.6, z], [x + 0.8, y + 0.6, z], [x - 0.8, y + 0.6, z]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      runHalos.quad(_P, [0, 0, sg.side === 'N' ? -1 : 1], _UV, c);
    }
    spill.end(); runHalos.end();
  }
  const signalOn = sg => { const p = mod(sc.t * 0.85 + sg.ph, 1); return p < 0.45 ? smooth(Math.min(1, p / 0.06)) * smooth(Math.min(1, (0.45 - p) / 0.06)) : 0; };
  // 신호 등 자체(발광 판): 철교 그룹에 매 프레임
  const sigLamp = new Dyn(6, new THREE.MeshBasicMaterial({ map: tex('signalY'), color: 0xffffff }), 'bridgeSignals');
  root.add(sigLamp.mesh);
  function buildSignals() {
    sigLamp.begin();
    if (sc.bridge) for (const sg of signals) {
      const x = sc.bridge.u0 + sg.du - sc.s; if (x < XMIN || x > XMAX) continue;
      const z = sg.side === 'N' ? 36.94 : 31.06, y = SIG_Y, on = signalOn(sg), k = 0.25 + 0.75 * on;
      sigLamp.mesh.material.color.setScalar(1);
      if (sg.side === 'N') setQ([[x + 0.09, y - 0.09, z], [x - 0.09, y - 0.09, z], [x - 0.09, y + 0.09, z], [x + 0.09, y + 0.09, z]], [[0, 0], [k, 0], [k, k], [0, k]]);
      else setQ([[x - 0.09, y - 0.09, z], [x + 0.09, y - 0.09, z], [x + 0.09, y + 0.09, z], [x - 0.09, y + 0.09, z]], [[0, 0], [k, 0], [k, k], [0, k]]);
      sigLamp.quad(_P, [0, 0, sg.side === 'N' ? -1 : 1], _UV);
    }
    sigLamp.end();
  }
  // 구간 그룹 놓기 + 철교 모듈
  const _mm = new THREE.Matrix4();
  function placeSections() {
    blockG.position.x = -sc.s; blockG.visible = sc.blockOn;
    for (const k in stops) { const v = sc.stations[k], st = stops[k]; st.g.visible = v != null && stopSpan(v)[1] - sc.s > XMIN - 5 && stopSpan(v)[0] - sc.s < XMAX + 5; if (v != null) st.g.position.x = v - sc.s; }
    const B = sc.bridge;
    bridgeG.visible = !!B && B.u0 - sc.s < XMAX + 10 && (B.u1 ?? Infinity) - sc.s > XMIN - 10;
    if (bridgeG.visible) {
      const xa = B.u0 - sc.s, xb = (B.u1 ?? Infinity) - sc.s;
      let n = 0; const k0 = Math.max(0, Math.ceil((XMIN - 8 - xa) / TG)), k1 = Math.floor((Math.min(XMAX, xb) - xa) / TG) - (Number.isFinite(xb) ? 1 : 0);
      for (let k = k0; k <= k1 && n < 40; k++) { _mm.makeTranslation(xa + k * TG, 0, 0); trussIM.setMatrixAt(n++, _mm); }
      trussIM.count = n; trussIM.instanceMatrix.needsUpdate = true;
      portalA.visible = xa > XMIN - 5 && xa < XMAX; portalA.position.x = xa;
      portalB.visible = Number.isFinite(xb) && xb > XMIN && xb < XMAX + 5; if (portalB.visible) portalB.position.x = xb;
      bridgePlates.position.x = xa; bridgePlates.visible = xa > XMIN && xa < XMAX;
      const ra = Math.max(xa + 6, XMIN), rb = Math.min(Number.isFinite(xb) ? xb - 6 : XMAX, XMAX), RZ = 170;
      river.visible = rb > ra; river.scale.set(Math.max(1, rb - ra), RZ, 1); river.position.set((ra + rb) / 2, -20, 34);
      const ru = riverTex; ru.repeat.set(Math.max(1, rb - ra) / 7, RZ / 7); ru.offset.set(mod((ra + sc.s) / 7, 1), mod(sc.t * 0.004, 1));
      const xf = sc.focus ?? CXM[CARS.indexOf(curCar)];
      city.visible = sky.visible = true; city.position.set(xf, CITY.y0 + CITY.h / 2, 34); sky.position.set(xf, -4.4, 34);
    }
  }
  // outside 라이트: 터널 등(가장 가까운 것, 25m 되감기) ↔ 정차역 형광등 ↔ 철교 신호. 둘이 겹칠 땐 하나가 꺼진 뒤에 다른 하나가 켜짐(튐 없음)
  const _lp = new THREE.Vector3(), TINT = { lamp: new THREE.Color(0xffd29a), station: new THREE.Color(PALETTE.fluoro), signal: new THREE.Color(0xffc040) };
  let lastFill = -1;
  function outsideLight() {
    const zo = Z.outside, xf = sc.focus ?? CXM[CARS.indexOf(curCar)];
    let I = 0, dist = 10, decay = 1.4, tint = TINT.lamp, fill = 0;
    // 가장 가까운 정차역
    let st = null, sd = Infinity;
    for (const k in sc.stations) { const v = sc.stations[k]; if (v == null) continue; const cx = (STOP_PLAT.x0 + STOP_PLAT.x1) / 2 + v - sc.s, d = Math.abs(cx - xf); if (d < sd) { sd = d; st = stops[k]; st.cx = cx; } }
    const q = st ? clamp((85 - sd) / 45, 0, 1) : 0;
    if (q >= 0.5) {
      const w = (q - 0.5) * 2; I = 8.5 * st.look.k * w; dist = 30; decay = 1.0; tint = TINT.station;
      _lp.set(st.cx, st.light.y, st.light.z); fill = st.look.fill * w;
    } else if (sc.bridge && onBridge(xf) && !sc.blockOn) {
      // 철교: 가장 가까운 신호(노랑 점멸)
      let best = null, bd = Infinity;
      for (const sg of signals) { const x = sc.bridge.u0 + sg.du - sc.s, d = Math.abs(x - xf); if (d < bd) { bd = d; best = { sg, x }; } }
      fill = 0.035;
      if (best && bd < 45) { I = 3.2 * signalOn(best.sg) * Math.max(0, 1 - bd / 45); dist = 22; decay = 1.2; tint = TINT.signal; _lp.set(best.x, SIG_Y + 0.4, best.sg.side === 'N' ? 36.6 : 31.4); }
    } else {
      if (sc.blockOn && xf > BLOCK_U[0] - sc.s && xf < BLOCK_U[1] - sc.s) fill = 0.05;      // 솔고개: 비상등 수준의 승강장 빛이 차체에
      const u = xf + sc.s, k = Math.round((u - 12.5) / 25), x = 25 * k + 12.5 - sc.s, dx = Math.abs(x - xf);
      if (isFreeX(x)) { I = 5.2 * Math.max(0, 1 - (dx / 12.5) ** 2) * (1 - 2 * q); _lp.set(x, -4.4, mod(k, 2) === 0 ? RZ[1] - 0.45 : RZ[0] + 0.45); }
      dist = 11; decay = 1.5;
      if (st) fill = Math.min(fill, 0);
    }
    zo.baseI = Math.max(0, I); zo.baseDist = dist; zo.light.decay = decay; zo.tint = tint;
    if (!zo.fullPos) zo.fullPos = new THREE.Vector3();
    if (I > 0) zo.fullPos.copy(_lp);
    if (Math.abs(fill - lastFill) > 0.002) { zo.fill = fill; lastFill = fill; zo.apply(); } else zo.applyLight();
  }
  // 안개·배경: 철교 위(지금 칸이 철교 위)면 옅고 푸르스름하게
  const fogC = { a: new THREE.Color(FOG.tunnel[0]), b: new THREE.Color(FOG.bridge[0]) };
  function fogStep(dt) {
    const xf = sc.focus ?? CXM[CARS.indexOf(curCar)];
    const want = sc.bridge && onBridge(xf - 8) && onBridge(xf + 8) ? 1 : 0;
    sc.fogK += clamp(want - sc.fogK, -dt / 2.5, dt / 2.5);
    if (scene.fog && scene.fog.isFogExp2) { scene.fog.density = FOG.tunnel[1] + (FOG.bridge[1] - FOG.tunnel[1]) * sc.fogK; scene.fog.color.copy(fogC.a).lerp(fogC.b, sc.fogK); }
  }
  // 승강장 블록 라이트(블록과 함께 흘러감, 80m 넘으면 꺼짐)
  let blockLit = true;
  function blockLight() {
    const on = sc.blockOn;
    if (on !== blockLit) { blockLit = on; Z.platform.gain = on ? 1 : 0; Z.platform.apply(); }
    if (Z.platform.fullPos) { Z.platform.fullPos.set(PLAT_LIGHT.x - sc.s, PLAT_LIGHT.y, PLAT_LIGHT.z); Z.platform.applyLight(); }
  }
  // 한 번에 다시 놓기(restore·at)
  function apply() { prune(); computeFree(); placeSections(); buildRun(); buildSignals(); blockLight(); syncBlockCols(); outsideLight(); buildSpill(); updateWinLight(); }
  function advance(dt) {
    const s0 = sc.s;
    kinematics(dt);
    if (sc.s !== s0 || sc.blockOn !== (sc.s <= BLOCK_GONE)) prune();
    syncBlockCols();
  }

  // ───────── 거울 패스에서 뺄 것(userData.noMirror, render가 그 아래 전부를 건너뜀) ─────────
  // 반사는 객실 안쪽만 비추므로(창밖은 클리핑) 차체 바깥·터널·정차역·철교·창 빛 웅덩이는 패스마다 그려 봐야 버려짐.
  // 특히 frustumCulled = false인 터널 Dyn 메시는 객실 판 밖 빼기(slab cull)에도 안 걸려 패스마다 그려졌음.
  // 남김: 객실 안쪽 면·좌석·봉·손잡이·문짝 안쪽·연결문·운전실, 바깥 얇은 유리(건너편 창 속에 비침), 'outside|0|carAtlas'(연결 통로 바닥이 반사 속 끝 문간에 보임)
  const MIRROR_SKIP = new Set(['outside|0|carBody', 'outside|0|carRoof', 'outside|0|darkMetal', 'outside|0|bellows', 'basic|destSign', 'basic|signal', 'halos']);
  for (const o of root.children) if (o.isMesh && MIRROR_SKIP.has(o.name)) o.userData.noMirror = true;
  for (const o of [blockG, bridgeG, ...Object.values(stops).map(st => st.g), runWall.mesh, runTrack.mesh, runRail.mesh, runLamps.mesh, runHalos.mesh, spill.mesh, sigLamp.mesh, leafOutMesh]) o.userData.noMirror = true;

  // ───────── 매 프레임 ─────────
  function update(dt = 1 / 60) {
    dt = Math.min(Math.max(dt || 0, 0), 0.1);
    sc.t += dt;
    blk.tick(dt);
    updateZones(dt);
    stepDoors(dt);
    { const o = boardDoorO(); boardHit.visible = !!o && o.f > 0.5 && sc.blockOn && sc.s < 0.01; }   // '타기'는 솔고개에서 문③이 열려 있을 때만
    for (const gid in gangState) { const st = gangState[gid], g = gangways[gid].mesh; if (st.f !== st.target) { st.f = st.target ? Math.min(1, st.f + dt / 0.6) : Math.max(0, st.f - dt / 0.6); } g.position.z = smooth(st.f) * GD.w * 0.98; }
    for (const id in cabState) { const st = cabState[id], d = st.target - st.ang; st.ang = Math.abs(d) < 1e-3 ? st.target : st.ang + d * Math.min(1, dt * 5); cabDoors[id].pivot.rotation.y = st.ang; }
    for (const n of needles) { n.t += dt; const jit = n.id === 'c1' ? 0.11 * Math.sin(n.t * 37) + 0.05 * Math.sin(n.t * 91 + 1) : 0.008 * Math.sin(n.t * 23); n.spin.rotation.y = n.base + jit + (n.id === 'c1' ? 0 : sc.v / RUN.tunnel * 1.2); }   // 1호차 바늘만 혼자 떪(문간에서 보이게 폭을 키움)
    // 풍경 위치(s)는 scenery.step(dt)만 옮김(실제 시간 대체 경로 없음 — 멈춤 중 열차가 가던 것). 여기선 지금 s대로 다시 그리기만
    computeFree(); placeSections(); buildRun(); buildSignals(); blockLight(); outsideLight(); buildSpill(); updateWinLight(); fogStep(dt);
    { const zc = placeCell ? kit.zones[placeCell.car] : null, b = placeGlow.userData.on && zc ? zc.bright() : 0; placeGlow.material.color.copy(placeGlow.userData.base).multiplyScalar(b); placeGlow.visible = b > 0.01; }
  }
  apply(true);

  root.updateMatrixWorld(true);
  const anchors = kit.anchorsOf(ANCHORS);
  return kit.makeWorld({
    anchors, update, zoneOf, carOf,
    doors, gangways, cabDoors, glass, scenery, walk,
    setCar, car: () => curCar,
    mirrorPlanes() { return ['S', 'N'].map(side => ({ side, mesh: glass[side], plane: planes[side].plane, inner: planes[side].inner, car: curCar })); },
    walkMode: () => walkMode,
    platformBlock: blockG, stops: Object.fromEntries(Object.entries(stops).map(([k, v]) => [k, v.g])), bridge: bridgeG,
    phone, clip2,
    cushion,                                   // (pos, k 0..1) → 그 칸의 k | null. 수칙 1 경고 '빈자리가 꺼진다'
    cushions: () => seatCells.filter(c => c.k > 0).map(c => ({ key: c.key, car: c.car, side: c.side, x0: +c.x0.toFixed(3), x1: +c.x1.toFixed(3), k: +c.k.toFixed(3) })),
    seatCells: () => seatCells.map(c => ({ key: c.key, car: c.car, side: c.side, x0: c.x0, x1: c.x1, z: (c.zw + c.zf) / 2 })),
    phonePlaceGlow: placeGlow,                 // 휴대폰 둘 자리 빛(userData.on = false로 끔)
    // 체크포인트 한 번에: 문·연결문·운전실 문·칸·걷기·내리기·풍경·꺼진 방석
    snapshot() { return { doors: doors.snapshot(), gang: Object.fromEntries(Object.entries(gangState).map(([k, v]) => [k, [v.target, v.f]])), cab: Object.fromEntries(Object.entries(cabState).map(([k, v]) => [k, [v.locked, v.target, v.ang]])), car: curCar, walk: walkMode, exit: exitOK, scenery: scenery.snapshot(), cushion: Object.fromEntries(seatCells.filter(c => c.k > 0).map(c => [c.key, c.k])) }; },
    restore(o) {
      if (!o) return false;
      if (o.scenery) scenery.restore(o.scenery);
      if (o.doors) doors.restore(o.doors);
      if (o.gang) for (const k in o.gang) if (gangState[k]) { gangState[k].target = o.gang[k][0]; gangState[k].f = o.gang[k][1]; }
      if (o.cab) for (const k in o.cab) if (cabState[k]) { [cabState[k].locked, cabState[k].target, cabState[k].ang] = o.cab[k]; }
      if (o.car) setCar(o.car); if (o.walk) walk(o.walk); exitOK = !!o.exit;
      if (o.cushion || o.doors) { const want = o.cushion || {}; for (const c of seatCells) if (c.k > 0 || want[c.key]) setCushion(c, want[c.key] || 0); }   // 체크포인트 뒤 꺼진 방석 되돌림
      update(0); return true;
    },
  });
}
