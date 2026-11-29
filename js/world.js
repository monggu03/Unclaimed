// 인수인계 / Unclaimed — 솔고개역 (World 담당)
// 1985년에 지은 낡은 역. 정적인 면은 (구역, 반쪽, 텍스처)별로 한 메시로 합쳐 그린다.
// 조명: 구역마다 PointLight 1개 + 형광등 인스턴스 + 재질 emissive '채움'(긴 대합실이 한쪽만 밝지 않게).
// 구역을 끄면 셋 다 0 → 앰비언트만 남아 정말 어둡다. 라이트는 visible 대신 intensity로만 끔(셰이더 재컴파일 방지).
import * as THREE from 'three';
import { AREAS, CEILING, CHAIN_Z, OFFICE, GATES, SHUTTER, ELEVATOR, ANCHORS, CCTV, IDS, PALETTE } from './const.js';
import { tex, texDef, OFFICE_ATLAS } from './textures.js';

const CH = CEILING;
export const ZONE_NAMES = ['office', 'concourse', 'gates', 'paid', 'stairs', 'platform'];
// 경계는 const.js AREAS·GATES에서 읽음(2장 역 확장 대비). 형광등 그룹으로 면을 나누는 선: 대합실은 가운데에서 서/동, 개찰구 줄 앞뒤 1.5m가 'gates'
const SPLIT_X = [(AREAS.concourse.x0 + AREAS.concourse.x1) / 2], SPLIT_Z = [GATES.z - 1.5, GATES.z + 1.5];
const WALK_ZMAX = CHAIN_Z - 0.1;          // 계단참: 체인 10cm 앞까지
const STAIR = { x0: AREAS.stairs.x0, x1: AREAS.stairs.x1 };
const WALK_FLAT = [AREAS.office, AREAS.concourse, AREAS.paid, AREAS.toilet];   // 평평하게 걷는 곳(계단·계단참은 floorAt에서 따로)
const FLUORO = new THREE.Color(PALETTE.fluoro), EMER = new THREE.Color(PALETTE.emergency);
// 대합실 비상등: 위치·거리·세기 배율(1.2 × 0.9)·붉은 채움
export const EM = { pos: [9.4, 2.45, 0.8], dist: 5.5, k: 1.08, fill: 0.6 };
// 바닥 유도등 번짐 판(벽·바닥): 크기(m)와 세기
const GUIDE_HALO = { w: 0.9, h: 0.5, kWall: 0.3, kFloor: 0.22 };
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
function stairFloor(z) {
  const S = AREAS.stairs, LD = AREAS.landing, S2 = AREAS.stairs2;
  if (z <= S.z0) return S.yTop;
  if (z <= S.z1) return S.yTop + (S.yBottom - S.yTop) * (z - S.z0) / (S.z1 - S.z0);
  if (z <= LD.z1) return LD.y;
  if (z <= S2.z1) return S2.yTop + (S2.yBottom - S2.yTop) * (z - S2.z0) / (S2.z1 - S2.z0);
  return AREAS.platform.y;
}

// 면 방향별 (오른쪽, 위) 축. 바깥에서 볼 때 BL→BR→TR이 반시계.
const FACE = {
  px: { ax: 0, n: [1, 0, 0], r: [0, 0, -1], u: [0, 1, 0] },
  nx: { ax: 0, n: [-1, 0, 0], r: [0, 0, 1], u: [0, 1, 0] },
  pz: { ax: 2, n: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] },
  nz: { ax: 2, n: [0, 0, -1], r: [-1, 0, 0], u: [0, 1, 0] },
  py: { ax: 1, n: [0, 1, 0], r: [1, 0, 0], u: [0, 0, -1] },
  ny: { ax: 1, n: [0, -1, 0], r: [-1, 0, 0], u: [0, 0, -1] },
};
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function buildWorld(scene) {
  const root = new THREE.Group(); root.name = 'world';
  const opt = { reduceFlicker: false };   // world.reduceFlicker (설정 '깜빡임 줄이기')
  scene.add(root);
  if (!scene.background) scene.background = new THREE.Color(0x050607);
  if (!scene.fog) scene.fog = new THREE.FogExp2(0x050607, 0.068);
  const ambient = new THREE.AmbientLight(0x5a6688, 0.26); ambient.name = 'ambient';
  root.add(ambient);

  // ───────── 구역(형광등 그룹) ─────────
  const zones = {}, Z = {};
  for (const n of ZONE_NAMES) Z[n] = makeZone(n);
  function makeZone(name) {
    const z = { name, mats: [[], []], light: null, baseI: 0, fill: 0.2, on: true, em: false, half: false, level: 1, k: 1, flickT: 0, flickNext: 0, tubes: [], sickT: 0 };
    // 비상등(em): 붉은 채움 EM.fill, 라이트 EM.k배. 라이트는 emPos(대합실 쪽, 역무실 창 밖 손님 '뒤')로 옮겨 역무실 안에서 보면 손님이 붉은 바탕 위 검은 실루엣이 되게
    z.apply = () => {
      const pb = [0, 1].map(p => z.on ? z.level * z.k * (z.half && p === 1 ? 0 : 1) : 0);
      const fc = z.em ? EMER : FLUORO, fm = z.em ? EM.fill : 1;
      for (let p = 0; p < 2; p++) for (const m of z.mats[p]) m.emissive.copy(fc).multiplyScalar(z.fill * pb[p] * fm * (m.userData.fillK || 1));
      if (z.light) {
        z.light.intensity = z.baseI * (z.on ? z.level * z.k : 0) * (z.half ? 0.55 : 1) * (z.em ? EM.k : 1);
        z.light.color.copy(fc);
        if (z.em && z.emPos) z.light.position.copy(z.emPos);
        else if (z.half && z.halfPos) z.light.position.copy(z.halfPos); else if (z.fullPos) z.light.position.copy(z.fullPos);
        if (z.baseDist) z.light.distance = z.em && z.emDist ? z.emDist : z.baseDist;
      }
      z.paintTubes(pb);
    };
    z.paintTubes = pb => {
      for (const t of z.tubes) {
        let b = pb[t.part];
        if (t.dead) b = 0;
        if (t.sick && t.sickOff) b *= opt.reduceFlicker ? 0.55 : 0.08;
        if (z.em) b = ((t.em != null ? t.em : t.i % 3 === 0) && !t.dead) ? b * 0.9 : 0;
        const c = z.em ? EMER : FLUORO;
        t.mesh.setColorAt(t.idx, _c.copy(c).multiplyScalar(b * 1.35));
        t.mesh.instanceColor.needsUpdate = true;
      }
    };
    z.update = (dt, t) => {
      let dirty = false;
      if (z.flickT > 0) {
        z.flickT -= dt;
        if (t >= z.flickNext) {
          const calm = opt.reduceFlicker;   // 깜빡임 줄이기: 0.18초 넘게 간격, 밝기 폭도 얕게(꺼지지 않음)
          z.k = Math.random() < 0.45 ? (calm ? 0.55 + Math.random() * 0.2 : (Math.random() < 0.5 ? 0 : 0.25)) : 1;
          z.flickNext = t + (calm ? 0.18 + Math.random() * 0.22 : 0.03 + Math.random() * 0.14); dirty = true;
        }
        if (z.flickT <= 0) { z.k = 1; dirty = true; }
      }
      // 한두 개 고장 난 형광등이 가끔 혼자 틱틱
      for (const tb of z.tubes) if (tb.sick && t >= tb.sickNext) {
        tb.sickOff = !tb.sickOff;
        tb.sickNext = t + (tb.sickOff ? 0.04 + Math.random() * 0.1 : (Math.random() < 0.7 ? 0.05 + Math.random() * 0.2 : 2 + Math.random() * 6));
        if (opt.reduceFlicker) tb.sickNext = Math.max(tb.sickNext, t + 0.18);
        dirty = true;
      }
      if (dirty) z.apply();
    };
    zones[name] = {
      setOn(b) { z.on = !!b; z.apply(); },
      isOn() { return z.on; },
      flicker(seconds = 0.6) { z.flickT = Math.max(z.flickT, seconds); z.flickNext = 0; },
      setEmergency(b) { z.em = !!b; z.apply(); },
      isEmergency() { return z.em; },
      setLevel(v) { z.level = Math.max(0, Math.min(1, v)); z.apply(); },  // 추가: 밝기 0..1
      setHalf(b) { z.half = !!b; z.apply(); },                           // 추가: 대합실 동쪽 절반만 끔
      isHalf() { return z.on && z.half; },                               // 추가: 절반 소등 중인가
      get light() { return z.light; },
    };
    return z;
  }
  const _c = new THREE.Color();

  // ───────── 재질 ─────────
  const matCache = new Map();
  function zmat(zone, part, tname) {
    const key = zone + '|' + part + '|' + tname;
    let m = matCache.get(key);
    if (m) return m;
    const d = texDef(tname), t = tex(tname);
    m = new THREE.MeshPhongMaterial({ map: t, emissiveMap: t, emissive: 0x000000, shininess: 0, specular: 0x000000 });
    if (d.alpha) { m.alphaTest = 0.5; m.side = THREE.DoubleSide; }
    m.name = key;
    Z[zone].mats[part].push(m);
    matCache.set(key, m);
    return m;
  }
  // 발광면(바랜 광고 라이트박스·자판기 진열창): 구역 조명과 무관하게 약하게 빛나고(emissive 고정), 손전등·형광등도 받음
  const glowMats = new Map();
  function gmat(tname, k) {
    const key = tname + '|' + k;
    let m = glowMats.get(key);
    if (!m) { const t = tex(tname); m = new THREE.MeshPhongMaterial({ map: t, emissiveMap: t, emissive: new THREE.Color(k, k, k), shininess: 0, specular: 0x000000 }); m.name = 'glow|' + key; glowMats.set(key, m); }
    return m;
  }
  const basicMats = new Map();
  function bmat(tname, k = 1) {
    let m = basicMats.get(tname);
    if (!m) { m = new THREE.MeshBasicMaterial({ map: tex(tname), color: new THREE.Color(k, k, k) }); m.name = 'basic|' + tname; basicMats.set(tname, m); }
    return m;
  }

  // ───────── 면 모으기 ─────────
  const occluders = [], colliders = [], interactables = new Map(), dynamicCols = [];
  let target = new Map(), forceZone = null;
  function bucket(key, makeMat, occl) {
    const k = key + (occl ? '|o' : '');
    let b = target.get(k);
    if (!b) { b = { mat: makeMat(), occl, pos: [], nor: [], uv: [], idx: [] }; target.set(k, b); }
    return b;
  }
  function specOf(s) {
    if (!s) return null;
    if (typeof s === 'string') s = { t: s };
    const d = texDef(s.t);
    return Object.assign({ uv: d.rep && !s.r ? 'w' : 'f', rep: d.rep }, s);
  }
  function pushQuad(b, P, N, UV) {
    const base = b.pos.length / 3;
    for (let i = 0; i < 4; i++) { b.pos.push(P[i][0], P[i][1], P[i][2]); b.nor.push(N[0], N[1], N[2]); b.uv.push(UV[i][0], UV[i][1]); }
    b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  function bucketFor(s, cx, cy, cz, occl) {
    if (s.basic) return bucket('basic|' + s.t, () => bmat(s.t, s.basicK || 1), occl);
    if (s.glow) return bucket('glow|' + s.t + '|' + s.glow, () => gmat(s.t, s.glow), occl);
    const [zn, part] = s.zone ? [s.zone, s.part || 0] : forceZone || zoneOf(cx, cy, cz);
    return bucket(zn + '|' + part + '|' + s.t, () => zmat(zn, part, s.t), occl);
  }
  // 축 정렬 면: kind(px..ny), 상자 범위 lo/hi, 이 면을 spec으로
  function face(kind, lo, hi, s, o = {}) {
    s = specOf(s); if (!s) return;
    const F = FACE[kind], ax = F.ax, c = F.n[ax] > 0 ? hi[ax] : lo[ax];
    const ia = ax === 0 ? 2 : 0, ib = ax === 1 ? 2 : 1;             // 면 안의 두 축
    const cuts = (i) => { const sp = i === 0 ? SPLIT_X : i === 2 ? SPLIT_Z : []; const v = [lo[i]]; for (const q of sp) if (q > lo[i] + 1e-3 && q < hi[i] - 1e-3) v.push(q); v.push(hi[i]); return v; };
    const A = cuts(ia), B = cuts(ib);
    // 면 전체의 오른쪽/위 범위(면 UV용)
    const corners = [];
    for (const a of [lo[ia], hi[ia]]) for (const bb of [lo[ib], hi[ib]]) { const p = [0, 0, 0]; p[ax] = c; p[ia] = a; p[ib] = bb; corners.push(p); }
    const rr = corners.map(p => dot3(p, F.r)), uu = corners.map(p => dot3(p, F.u));
    const r0 = Math.min(...rr), r1 = Math.max(...rr), u0 = Math.min(...uu), u1 = Math.max(...uu);
    const yb = s.yb != null ? s.yb : (o.yb || 0);
    for (let i = 0; i + 1 < A.length; i++) for (let j = 0; j + 1 < B.length; j++) {
      const pts = [];
      for (const a of [A[i], A[i + 1]]) for (const bb of [B[j], B[j + 1]]) { const p = [0, 0, 0]; p[ax] = c; p[ia] = a; p[ib] = bb; pts.push(p); }
      // BL, BR, TR, TL 순서로
      pts.sort((p, q) => dot3(p, F.u) - dot3(q, F.u) || dot3(p, F.r) - dot3(q, F.r));
      const P = [pts[0], pts[1], pts[3], pts[2]];
      const UV = P.map(p => {
        let u, v;
        if (s.uv === 'w') { u = dot3(p, F.r) / s.rep[0]; v = (ax === 1 ? dot3(p, F.u) : p[1] - yb) / s.rep[1]; if (s.off) { u += s.off[0]; v += s.off[1]; } }
        else {
          u = (dot3(p, F.r) - r0) / (r1 - r0); v = (dot3(p, F.u) - u0) / (u1 - u0);
          for (let k = 0; k < (s.rot || 0); k++) { const t = u; u = 1 - v; v = t; }
          if (s.flipU) u = 1 - u;
          if (s.r) { u = s.r[0] + u * (s.r[2] - s.r[0]); v = s.r[1] + v * (s.r[3] - s.r[1]); }
          if (s.ru) u *= s.ru; if (s.rv) v *= s.rv;
        }
        return [u, v];
      });
      const cx = (P[0][0] + P[2][0]) / 2 + F.n[0] * 0.01, cy = (P[0][1] + P[2][1]) / 2 + F.n[1] * 0.01, cz = (P[0][2] + P[2][2]) / 2 + F.n[2] * 0.01;
      pushQuad(bucketFor(s, cx, cy, cz, o.occl !== false), P, F.n, UV);
    }
  }
  // 상자. f: 문자열(모든 면) 또는 { all, side, top, bot, px, nx, py, ny, pz, nz }
  function box(x0, y0, z0, x1, y1, z1, f, o = {}) {
    const lo = [x0, y0, z0], hi = [x1, y1, z1];
    const get = k => {
      if (typeof f === 'string' || (f && f.t)) return f;
      if (k in f) return f[k];
      if (k === 'py' && 'top' in f) return f.top;
      if (k === 'ny' && 'bot' in f) return f.bot;
      if (k[1] !== 'y' && 'side' in f) return f.side;
      return f.all;
    };
    for (const k of ['px', 'nx', 'py', 'ny', 'pz', 'nz']) { const s = get(k); if (s) face(k, lo, hi, s, o); }
    if (o.col) colliders.push({ x0, z0, x1, z1 });
  }
  // 벽(충돌 + 가림). 위/아래 면은 기본 생략.
  function wall(x0, z0, x1, z1, y0, y1, f, o = {}) {
    const ff = typeof f === 'string' ? { side: f, top: null, bot: null } : Object.assign({ top: null, bot: null }, f);
    box(x0, y0, z0, x1, y1, z1, ff, Object.assign({ col: true }, o));
  }
  // 얇은 판(표지·광고·데칼): 한 면만
  function plate(kind, cx, cy, cz, w, h, s, o = {}) {
    const F = FACE[kind], lo = [cx, cy, cz], hi = [cx, cy, cz];
    for (let i = 0; i < 3; i++) if (i !== F.ax) { const half = (Math.abs(F.r[i]) > 0 ? w : Math.abs(F.u[i]) > 0 ? h : 0) / 2; lo[i] -= half; hi[i] += half; }
    face(kind, lo, hi, s, Object.assign({ occl: false }, o));
  }
  // 임의 사각형(BL, BR, TR, TL)
  function quad(P, UV, s, o = {}) {
    s = specOf(s);
    const a = new THREE.Vector3(...P[1]).sub(new THREE.Vector3(...P[0])), b = new THREE.Vector3(...P[3]).sub(new THREE.Vector3(...P[0]));
    const n = a.cross(b).normalize();
    const cx = (P[0][0] + P[2][0]) / 2, cy = (P[0][1] + P[2][1]) / 2, cz = (P[0][2] + P[2][2]) / 2;
    pushQuad(bucketFor(s, cx + n.x * 0.01, cy + n.y * 0.01, cz + n.z * 0.01, o.occl !== false), P, [n.x, n.y, n.z], UV);
  }
  function finish(map, parent, o = {}) {
    const g = o.group || parent;
    for (const b of map.values()) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      geo.setIndex(b.idx);
      geo.computeBoundingSphere(); geo.computeBoundingBox();
      const m = new THREE.Mesh(geo, b.mat);
      m.name = b.mat.name;
      m.castShadow = !b.mat.isMeshBasicMaterial && !(o.noShadow);
      m.receiveShadow = !b.mat.isMeshBasicMaterial;
      if (b.mat.alphaTest > 0) m.castShadow = false;
      g.add(m);
      if (b.occl && o.occl !== false) occluders.push(m);
    }
    return g;
  }
  // 따로 움직이거나 상호작용하는 물건: 자기만의 그룹으로
  function solo(name, fn, o = {}) {
    const prevT = target, prevZ = forceZone;
    target = new Map(); forceZone = o.zone || null;
    fn();
    const g = new THREE.Group(); g.name = name;
    finish(target, g, { group: g, occl: !!o.occl, noShadow: o.noShadow });
    target = prevT; forceZone = prevZ;
    return g;
  }
  function interact(obj, id, label) {
    obj.userData.interact = { id, label };
    obj.traverse(c => { c.userData.interact = obj.userData.interact; });
    interactables.set(id, obj);
  }
  // 작은 물건용 보이지 않는 잡기 상자
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  function hitBox(id, label, cx, cy, cz, sx, sy, sz) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), hitMat);
    m.position.set(cx, cy, cz); m.name = 'hit:' + id;
    m.castShadow = m.receiveShadow = false;
    root.add(m);
    return m;
  }

  // 발광면 둘레 번짐: 가산 혼합 판을 전부 모아 한 메시(한 draw call)로. 라이트를 늘리지 않고 어둠 속 색 포인트를 만든다
  const haloQ = { pos: [], uv: [], col: [], idx: [] };
  function halo(kind, cx, cy, cz, w, h, hex, k = 1) {
    const F = FACE[kind], c = new THREE.Color(hex).multiplyScalar(k), base = haloQ.pos.length / 3;
    const n = F.n, r = F.r, u = F.u;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      haloQ.pos.push(cx + n[0] * 0.012 + (r[0] * a * w + u[0] * b * h) / 2, cy + n[1] * 0.012 + (r[1] * a * w + u[1] * b * h) / 2, cz + n[2] * 0.012 + (r[2] * a * w + u[2] * b * h) / 2);
      haloQ.uv.push((a + 1) / 2, (b + 1) / 2); haloQ.col.push(c.r, c.g, c.b);
    }
    haloQ.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const haloTex = tex('halo'); haloTex.colorSpace = THREE.NoColorSpace;   // 밝기 계단을 선형 그대로(sRGB로 풀면 가장자리가 사라짐)
  const haloMat = new THREE.MeshBasicMaterial({ map: haloTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  haloMat.name = 'halo';

  // ════════════════════════════════════════════
  // 1. 역무실 (x 0..7, z 0..6)
  // ════════════════════════════════════════════
  const O = AREAS.office, W = OFFICE.window, D = OFFICE.door, DK = OFFICE.desk;
  const PL = 'plaster', WT = 'wallTile';
  box(0, 0, 0, 7, 0, 6, { top: 'vinyl' });                                  // 바닥 (x 0..7)
  box(0, CH, 0, 6.9, CH, 6, { bot: 'texTile' });                            // 천장
  wall(-0.2, -0.2, 0, 6.2, 0, CH, { px: PL });                              // 서
  wall(-0.2, -0.2, 6.9, 0, 0, CH, { pz: PL });                              // 남
  wall(-0.2, 6.0, 6.9, 6.2, 0, CH, { nz: PL });                             // 북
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
  box(1.4, 0, 5.55, 3.6, 1.85, 6.0, { nz: { t: 'locker', uv: 'f', ru: 4 }, side: 'deskSide', top: 'deskSide' }, { col: true });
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
  box(6.3, DK.h, 2.95, 6.55, DK.h + 0.06, 3.2, 'phone', { occl: false });
  box(6.33, DK.h + 0.06, 2.96, 6.42, DK.h + 0.1, 3.19, 'phone', { occl: false });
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
    box(KEYBOX.x0, KEYBOX.y0, 0.0, KEYBOX.x1, KEYBOX.y1, 0.07, { pz: OP('keyBox'), side: solid('boxGreen'), top: solid('boxGreen'), bot: solid('boxGreen') }, { occl: false });
    colliders.push({ x0: KEYBOX.x0, z0: 0, x1: KEYBOX.x1, z1: 0.07 });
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
  const deskThing = (id, label, fn, hit) => { const g = solo(id, fn, { zone: ['office', 0] }); root.add(g); interact(g, id, label); if (hit) { const h = hitBox(id, label, ...hit); interact(h, id, label); interactables.set(id, g); g.add(h); h.position.sub(g.position); } return g; };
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
  function setClock(text) {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(text || '')); if (!m) return;
    const h = +m[1] % 12, mi = +m[2];
    minHand.rotation.x = -mi / 60 * Math.PI * 2;
    hourHand.rotation.x = -(h + mi / 60) / 12 * Math.PI * 2;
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
  const door = { ang: 0, target: 0, locked: false, L: D.z1 - D.z0 };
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
  wall(6.9, -0.2, 30.2, 0, 0, CH, { pz: WT });                                // 남쪽
  // 동쪽 벽 + 셔터
  wall(30, -0.2, 30.2, SHUTTER.z0, 0, CH, { nx: WT, pz: 'metal' });
  wall(30, SHUTTER.z1, 30.2, 8.2, 0, CH, { nx: WT, nz: 'metal' });
  box(30, 2.6, SHUTTER.z0, 30.2, CH, SHUTTER.z1, { nx: WT });
  face('nx', [29.98, 0.08, SHUTTER.z0], [29.98, 2.6, SHUTTER.z1], 'shutter');
  box(29.9, 0, SHUTTER.z0, 29.98, 0.09, SHUTTER.z1, 'darkMetal', { col: true });
  colliders.push({ x0: 29.85, z0: SHUTTER.z0, x1: 30.05, z1: SHUTTER.z1 });
  box(29.72, 2.6, SHUTTER.z0 - 0.05, 30, 2.98, SHUTTER.z1 + 0.05, 'metal');
  plate('nx', 29.715, 2.79, 4.0, 0.64, 0.32, { t: 'exitSign', basic: true });
  halo('nx', 29.70, 2.79, 4.0, 1.9, 0.95, PALETTE.sign, 0.55);
  // 북쪽 짜투리, 유료 구역 동쪽, 화장실 앞 통로
  wall(23.9, 8.0, 25.0, 8.2, 0, CH, { nz: WT });
  wall(29.0, 8.0, 30.2, 8.2, 0, CH, { nz: WT });
  wall(24.0, 8.2, 24.2, 16.2, 0, CH, { nx: WT });
  wall(24.8, 8.2, 25.0, 12.2, 0, CH, { px: WT });
  wall(29.0, 8.2, 29.2, 12.2, 0, CH, { nx: WT });
  wall(24.8, 12.0, 29.2, 12.2, 0, CH, { nz: WT });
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
  for (let k = 0; k <= GATES.units.length; k++) {
    const x = GATES.units[0] - 0.6 + k * 1.2;
    box(x - 0.13, 0, GZ0, x + 0.13, 1.0, GZ1, { side: 'gateSide', px: 'gateSide', nx: 'gateSide', top: 'gateTop', pz: 'gateEnd', nz: 'gateEnd', bot: null }, { col: true });
  }
  for (const ux of GATES.units) {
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
  const egate = { ang: 0, target: 0 };
  const emergencyGate = {
    open() { egate.target = -Math.PI / 2; return true; },
    close() { egate.target = 0; return true; },
    isOpen() { return egate.target !== 0; },
    mesh: gateLeaf,
  };
  dynamicCols.push(() => { const a = egate.ang, hx = EG.x0 + 0.06, hz = GATES.z; return seg(hx, hz, hx + Math.cos(a) * gateLeafLen, hz - Math.sin(a) * gateLeafLen, 0.04); });
  // 화장실 앞 통로: 양쪽 문(닫힘), 픽토그램, 배수구
  plate('px', 25.005, 1.02, 10.9, 0.9, 2.04, 'toiletDoor', { occl: true });
  plate('nx', 28.995, 1.02, 10.9, 0.9, 2.04, 'toiletDoor', { occl: true });
  plate('px', 25.01, 2.32, 10.9, 0.3, 0.3, 'toiletSignM');
  plate('nx', 28.99, 2.32, 10.9, 0.3, 0.3, 'toiletSignW');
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

  // ════════════════════════════════════════════
  // 3. 계단 · 계단참 · 아래 계단
  // ════════════════════════════════════════════
  const SX0 = STAIR.x0, SX1 = STAIR.x1;
  function steps(z0, z1, y0, y1, n) {
    const run = (z1 - z0) / n, rise = (y0 - y1) / n;
    for (let i = 0; i < n; i++) {
      const za = z0 + i * run, zb = za + run, yt = y0 - (i + 1) * rise, yr = y0 - i * rise;
      quad([[SX0, yt, zb], [SX1, yt, zb], [SX1, yt, za], [SX0, yt, za]], [[0, 1], [4, 1], [4, 0], [0, 0]], 'stepTread');
      quad([[SX1, yt, za], [SX0, yt, za], [SX0, yr, za], [SX1, yr, za]], [[0, 0], [4, 0], [4, 1], [0, 1]], 'stepRiser');
    }
  }
  steps(16, 21, 0, -3, 20);
  box(SX0, -3, 21, SX1, -3, 23, { top: 'floorStone' });
  steps(23, 26, -3, -6, 18);
  // 옆벽(경사를 따라 띠가 내려감)과 천장
  const SZ = [16, 21, 23, 26];
  for (let i = 0; i + 1 < SZ.length; i++) {
    const za = SZ[i], zb = SZ[i + 1], fa = stairFloor(za), fb = stairFloor(zb);
    const uv = (z, y, f) => [z / 4, (y - f) / 3];
    // 서쪽 벽 안쪽(+x): 오른쪽 = -z
    quad([[SX0, fb - 0.3, zb], [SX0, fa - 0.3, za], [SX0, fa + 3, za], [SX0, fb + 3, zb]], [uv(-zb, fb - 0.3, fb), uv(-za, fa - 0.3, fa), uv(-za, fa + 3, fa), uv(-zb, fb + 3, fb)], WT);
    quad([[SX1, fa - 0.3, za], [SX1, fb - 0.3, zb], [SX1, fb + 3, zb], [SX1, fa + 3, za]], [uv(za, fa - 0.3, fa), uv(zb, fb - 0.3, fb), uv(zb, fb + 3, fb), uv(za, fa + 3, fa)], WT);
    quad([[SX0, fa + 3, za], [SX1, fa + 3, za], [SX1, fb + 3, zb], [SX0, fb + 3, zb]], [[SX0 / 2.4, za / 2.4], [SX1 / 2.4, za / 2.4], [SX1 / 2.4, zb / 2.4], [SX0 / 2.4, zb / 2.4]], 'ceilPanel');
  }
  colliders.push({ x0: SX0 - 0.2, z0: 16, x1: SX0, z1: 26 }, { x0: SX1, z0: 16, x1: SX1 + 0.2, z1: 26 });
  // 손잡이(벽 따라 경사)
  const railMat = zmat('stairs', 0, 'metal');
  for (let i = 0; i + 1 < SZ.length; i++) for (const x of [SX0 + 0.07, SX1 - 0.07]) {
    const za = SZ[i] + (i === 0 ? 0.3 : 0), zb = SZ[i + 1], ya = stairFloor(za) + 0.88, yb = stairFloor(zb) + 0.88;
    const len = Math.hypot(zb - za, yb - ya), m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, len), railMat);
    m.position.set(x, (ya + yb) / 2, (za + zb) / 2); m.rotation.x = Math.atan2(ya - yb, zb - za); m.castShadow = m.receiveShadow = true; root.add(m);
  }
  // 체인 + '야간 출입 통제' 판
  const chain = new THREE.Group(); chain.name = 'chain';
  { const linkMat = zmat('stairs', 0, 'metal'), n = 26, y0 = -3 + 0.95, sag = 0.28;
    const lg = new THREE.BoxGeometry(4 / n * 1.2, 0.05, 0.018);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, x = SX0 + t * (SX1 - SX0), y = y0 - sag * (1 - (2 * t - 1) ** 2);
      const m = new THREE.Mesh(lg, linkMat); m.position.set(x, y, CHAIN_Z);
      m.rotation.z = Math.atan(sag * (2 * t - 1)); m.rotation.x = i % 2 ? Math.PI / 2 : 0;
      m.castShadow = true; chain.add(m);
    }
    for (const x of [SX0 + 0.02, SX1 - 0.02]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 0.05), linkMat); e.position.set(x, y0, CHAIN_Z); chain.add(e); }
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.4), zmat('stairs', 0, 'chainSign'));
    sg.material.side = THREE.DoubleSide;
    sg.position.set(16, y0 - sag - 0.23, CHAIN_Z - 0.01); sg.rotation.y = Math.PI; sg.castShadow = true; sg.receiveShadow = true;
    const wire = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.05, 0.005), linkMat); wire.position.set(16, y0 - sag - 0.02, CHAIN_Z);
    chain.add(sg, wire);
  }
  root.add(chain);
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

  // ════════════════════════════════════════════
  // 4. 승강장 · 선로 · 터널
  // ════════════════════════════════════════════
  const PY = -6, PT = -2.2, TY = AREAS.tracks.y;    // 바닥, 천장, 선로 바닥
  box(0, PY, 26, 40, PY, 31.7, { top: 'floorStone' });
  box(0, PY, 31.7, 40, PY, 32, { top: 'edge' });
  plate('py', 20, PY + 0.004, 31.15, 40, 0.3, 'tactile');
  face('pz', [0, TY, 32], [40, PY, 32], 'concrete');
  box(-20, TY, 32, 60, TY, 36, { top: 'track' });
  for (const rz of [34 - 0.72, 34 + 0.72]) box(-20, TY, rz - 0.035, 60, TY + 0.15, rz + 0.035, { top: 'rail', side: 'rail' }, { occl: false });
  box(-20, -2.92, 33.99, 60, -2.9, 34.01, 'darkMetal', { occl: false });           // 전차선
  box(0, PT, 26, 40, PT, 36, { bot: 'ceilPanel' });
  // 건너편 벽(z 36)
  face('nz', [0, TY, 36], [40, PY, 36], 'concrete');
  face('nz', [0, PY, 36], [40, -3, 36], { t: WT, yb: PY });
  face('nz', [0, -3, 36], [40, PT, 36], 'tileUpper');
  // 뒷벽(z 26) — 계단 입구 x 14..18
  for (const [a, b] of [[0, SX0], [SX1, 40]]) { face('pz', [a, PY, 26], [b, -3, 26], { t: WT, yb: PY }); face('pz', [a, -3, 26], [b, PT, 26], 'tileUpper'); }
  box(SX0, -3, 25.8, SX1, PT, 26, { pz: 'tileUpper', bot: 'metal' });
  // 양 끝 벽 + 터널 입구
  for (const [x, k] of [[0, 'px'], [40, 'nx']]) {
    face(k, [x, PY, 26], [x, -3, 32], { t: WT, yb: PY });
    face(k, [x, -3, 26], [x, PT, 32], 'tileUpper');
    face(k, [x, -3.2, 32], [x, PT, 36], 'concrete');
  }
  for (const [x0, x1, endK, endX] of [[-20, 0, 'px', -20], [40, 60, 'nx', 60]]) {
    face('pz', [x0, TY, 32], [x1, -3.2, 32], 'tunnel');
    face('nz', [x0, TY, 36], [x1, -3.2, 36], 'tunnel');
    face('ny', [x0, -3.2, 32], [x1, -3.2, 36], 'tunnel');
    face(endK, [endX, TY, 32], [endX, -3.2, 36], 'darkMetal');
  }
  // 터널 깊이 빨간 신호등 (발광)
  plate('nx', 57, -5.4, 35.9, 0.12, 0.12, { t: 'signal', basic: true }); plate('pz', 56.8, -5.4, 32.05, 0.12, 0.12, { t: 'signal', basic: true });
  plate('px', -17, -5.4, 35.9, 0.12, 0.12, { t: 'signal', basic: true });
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
    face('px', [x, PY, 26.2], [x, PY + 1.05, 31.5], 'railing', { occl: false });
    face('nx', [x, PY, 26.2], [x, PY + 1.05, 31.5], 'railing', { occl: false });
    for (let z = 26.2; z <= 31.51; z += 1.06) box(x - 0.025, PY, z - 0.025, x + 0.025, PY + 1.07, z + 0.025, 'metal', { occl: false });
  }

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
  const FIX = { office: [], concourse: [], gates: [], paid: [], stairs: [], platform: [] };
  const fx = (zn, x, y, z, alongX = true, part = 0, tilt = 0, em = null) => FIX[zn].push({ x, y, z, alongX, part, tilt, em });
  for (const x of [2.2, 5.0]) for (const z of [1.9, 4.3]) fx('office', x, CH - 0.045, z);
  // 대합실 비상등(em): 역무실 창 시선(z≈2.5)과 겹치는 남쪽 줄은 창 위에 가리는 첫 칸만, 나머지는 북쪽 줄 한 칸 걸러 → 창밖 손님 머리 뒤에 빨간 점이 '눈'처럼 겹치지 않게
  for (const z of [2.4, 5.4]) for (let x = 8.8, k = 0; x < 29.5; x += 2.4, k++) fx('concourse', x, CH - 0.045, z, true, x >= 18.5 ? 1 : 0, 0, z > 5 ? k % 2 === 0 : k === 0);
  for (const z of [9.3, 11.1]) fx('concourse', 27.0, CH - 0.045, z, false, 1, 0, z < 10);
  for (let x = 8.6; x < 23.6; x += 2.4) fx('gates', x, CH - 0.045, GATES.z);
  for (const z of [11.4, 14.4]) for (let x = 8.6; x < 23.6; x += 2.4) fx('paid', x, CH - 0.045, z);
  const sl = Math.atan(0.6);
  for (const z of [17.2, 19.2]) fx('stairs', 16, stairFloor(z) + 3 - 0.04, z, true, 0, sl);
  fx('stairs', 16, -0.035, 22.0); fx('stairs', 16, stairFloor(24.6) + 3 - 0.05, 24.6, true, 0, Math.PI / 4);
  for (const z of [28.0, 30.4]) for (let x = 2.0; x < 39; x += 2.4) fx('platform', x, PT - 0.045, z);
  // 관은 160×90에서도 끊기지 않는 굵기(5cm × 16cm)
  const tubeGeo = new THREE.BoxGeometry(1.15, 0.05, 0.16), houseGeo = new THREE.BoxGeometry(1.25, 0.06, 0.22);
  houseGeo.translate(0, 0.012, 0);
  // 형광등 관: 꺼지면 회색 플라스틱(손전등에 보임), 켜지면 인스턴스 색이 그대로 발광
  const tubeMat = new THREE.MeshPhongMaterial({ map: tex('fluoro'), emissiveMap: tex('fluoro'), emissive: 0xffffff, shininess: 0, specular: 0x000000, color: 0x9a9ca0 });
  tubeMat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '').replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * vColor.rgb;'); };
  tubeMat.customProgramCacheKey = () => 'unclaimed-tube';
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();
  let seedF = 5; const rf = () => (seedF = (seedF * 16807) % 2147483647) / 2147483647;
  for (const zn of ZONE_NAMES) {
    const list = FIX[zn]; if (!list.length) continue;
    const tubes = new THREE.InstancedMesh(tubeGeo, tubeMat, list.length), house = new THREE.InstancedMesh(houseGeo, zmat(zn, 0, 'fixture'), list.length);
    tubes.name = 'tubes:' + zn; house.name = 'fixtures:' + zn;
    list.forEach((f, i) => {
      _e.set(f.alongX ? f.tilt : 0, f.alongX ? 0 : Math.PI / 2, f.alongX ? 0 : f.tilt, 'YXZ');
      if (!f.alongX) _e.set(f.tilt, Math.PI / 2, 0, 'YXZ');
      _q.setFromEuler(_e); _p.set(f.x, f.y, f.z);
      _m.compose(_p, _q, _s); tubes.setMatrixAt(i, _m);
      _p.y += 0.03; _m.compose(_p, _q, _s); house.setMatrixAt(i, _m);
      tubes.setColorAt(i, FLUORO);
      const r = rf();
      Z[zn].tubes.push({ mesh: tubes, idx: i, i, part: f.part, em: f.em, dead: (zn === 'concourse' || zn === 'paid' || zn === 'platform') && r < 0.09, sick: r > 0.94, sickOff: false, sickNext: 1 + rf() * 5 });
    });
    tubes.instanceMatrix.needsUpdate = true; house.instanceMatrix.needsUpdate = true;
    tubes.computeBoundingSphere(); house.computeBoundingSphere();
    house.receiveShadow = true;
    root.add(tubes, house);
  }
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
  for (const zn of ZONE_NAMES) {
    const [p, I, dist, decay, fill] = LIGHTS[zn];
    const l = new THREE.PointLight(PALETTE.fluoro, I, dist, decay);
    l.position.set(...p); l.name = 'light:' + zn; l.castShadow = false;
    root.add(l);
    Object.assign(Z[zn], { light: l, baseI: I, fill, fullPos: l.position.clone(), baseDist: dist });
  }
  Z.concourse.halfPos = new THREE.Vector3(13.0, LY, 3.8);
  // 비상등: 역무실 창 밖 손님(7.45, 2.6) 바로 뒤 대합실 쪽에서 → 역광 실루엣. 거리는 짧게(7.5m): 라이트는 벽을 못 막으니 역무실 안까지 붉게 새지 않게
  // (라운드 2) 기둥(11,4)이 화면에서 가장 밝은 빨강이 되던 것: 라이트를 창 쪽 남쪽 벽 가까이(9.4, 2.45, 0.8: 0.5면 벽 광고 위에 붉은 얼룩), 거리 5.5m, 세기 ×0.9, 채움 .6
  Z.concourse.emPos = new THREE.Vector3(...EM.pos); Z.concourse.emDist = EM.dist;

  // ════════════════════════════════════════════
  finish(target, root);
  { const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(haloQ.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(haloQ.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(haloQ.col, 3));
    g.setIndex(haloQ.idx); g.computeBoundingSphere();
    const hm = new THREE.Mesh(g, haloMat); hm.name = 'halos'; hm.renderOrder = 3; hm.castShadow = hm.receiveShadow = false;
    root.add(hm);
  }
  for (const zn of ZONE_NAMES) Z[zn].apply();
  // 문·게이트도 그 자리 구역 채움을 받도록 이미 zmat로 만듦

  // ───────── 걷기 ─────────
  const inR = (a, x, z) => x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1;
  function floorAt(x, z) {
    for (const a of WALK_FLAT) if (inR(a, x, z)) return a.y;
    if (x >= SX0 && x <= SX1 && z >= AREAS.stairs.z0 && z <= WALK_ZMAX) return stairFloor(z);   // 계단 → 계단참(체인 앞까지)
    return null;
  }
  function seg(ax, az, bx, bz, hw) { return { seg: true, ax, az, bx, bz, hw }; }
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  // 충돌체 하나(정적 상자 또는 문짝·게이트 날개 선분)에서 (x,z)에 가장 가까운 점 → out = [x, z, 두께 반(상자 0), 꼭짓점·선분 끝이면 true]
  function closestOn(o, x, z, out) {
    if (o.seg) {
      const dx = o.bx - o.ax, dz = o.bz - o.az, L2 = dx * dx + dz * dz;
      const t = L2 > 0 ? clamp(((x - o.ax) * dx + (z - o.az) * dz) / L2, 0, 1) : 0;
      out[0] = o.ax + dx * t; out[1] = o.az + dz * t; out[2] = o.hw; out[3] = t === 0 || t === 1;
    } else {
      out[0] = clamp(x, o.x0, o.x1); out[1] = clamp(z, o.z0, o.z1); out[2] = 0; out[3] = out[0] !== x && out[1] !== z;
    }
    return out;
  }
  const _cq = [0, 0, 0, false], _sq = [0, 0, 0, false];
  // (x,z)에 놓인 반경 r 원과 가장 깊이 겹친 충돌체: { o (충돌체), pen (겹친 깊이 > 0) } 또는 null. 충돌 판정은 전부 이 함수 하나로.
  // mode 비트: 1 = 벽·가구(정적 상자), 2 = 움직이는 문짝·게이트 날개(dynamicCols — null을 돌려주면 빠짐)
  function deepest(x, z, r, mode = 3) {
    let best = null, bp = 0;
    const test = o => { closestOn(o, x, z, _cq); const pen = r + _cq[2] - Math.hypot(x - _cq[0], z - _cq[1]); if (pen > bp) { bp = pen; best = o; } };
    if (mode & 1) for (const b of colliders) test(b);
    if (mode & 2) for (const f of dynamicCols) { const sg = f(); if (sg) test(sg); }
    return best ? { o: best, pen: bp } : null;
  }
  function free(x, z, r, y, noDyn) {
    const f = floorAt(x, z);
    if (f == null || (y != null && Math.abs(f - y) > 0.5)) return false;
    for (const [ox, oz] of [[r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, r * 0.7], [r * 0.7, -r * 0.7], [-r * 0.7, -r * 0.7]]) if (floorAt(x + ox, z + oz) == null) return false;
    return !deepest(x, z, r, noDyn ? 1 : 3);
  }
  // 움직이는 문짝·게이트 날개가 플레이어 위로 닫히거나 열린 경우 겹친 깊이(0 = 안 겹침)
  const dynPen = (x, z, r) => { const c = deepest(x, z, r, 2); return c ? c.pen : 0; };
  // 이동 가능? 이미 문짝에 겹쳐 있으면(끼임) 덜 겹치는 쪽으로는 빠져나갈 수 있게
  function canStep(x0, z0, x, z, r, y) {
    if (free(x, z, r, y)) return true;
    const p0 = dynPen(x0, z0, r);
    return p0 > 0 && free(x, z, r, y, true) && dynPen(x, z, r) < p0;
  }
  // 한 걸음을 미끄러지며: 그대로 가 보고, 막히면 막은 충돌체의 (지금 자리에서 본) 법선 성분을 빼고 다시(안쪽 구석이면 두 번).
  // 상자 꼭짓점(문틀·기둥 모서리)·문짝 끝은 둥근 모서리처럼: 법선이 꼭짓점에서 원 중심 쪽이라 접선으로 돌아 나가고, 거의 정면으로 걸려도
  // 접선 속도를 걸음의 60%까지 올림 — 축을 나눠 움직이던 예전엔 옆 성분이 조금만 있어도 모서리에 1~2초씩 붙었음(라운드 3)
  // 좁은 틈(두 꼭짓점 사이가 몸보다 좁음, 예: 발권기와 충전기 사이)에 정면으로 밀면 양쪽 꼭짓점이 번갈아 밀어 떨 수 있음 →
  // 꼭짓점 미끄럼 방향이 바로 앞 걸음과 반대로 뒤집히면 잠깐(20걸음) 속도 올리기를 끔
  const CORNER_SLIDE = 0.6;
  let lastCorner = null, cornerCool = 0;
  function slideStep(pos, sx, sz, r) {
    const L = Math.hypot(sx, sz);
    let tx = sx, tz = sz;
    for (let k = 0; k < 3; k++) {
      const x = pos.x + tx, z = pos.z + tz;
      if (canStep(pos.x, pos.z, x, z, r, pos.y)) { pos.x = x; pos.z = z; return true; }
      const c = deepest(x, z, r);
      if (!c) return false;                                         // 바닥 끝(벽 아님) → 축 나눠 걷기로
      const q = closestOn(c.o, pos.x, pos.z, _sq);
      let nx = pos.x - q[0], nz = pos.z - q[1]; const nl = Math.hypot(nx, nz);
      if (nl < 1e-6) return false;
      nx /= nl; nz /= nl;
      const dot = tx * nx + tz * nz;
      if (dot >= 0) return false;
      tx -= dot * nx; tz -= dot * nz;
      if (tx * sx + tz * sz <= 0) return false;                     // 두 면·꼭짓점 사이(오목한 구석)에서 뒤로 밀려나지 않게: 멈춤
      const tl = Math.hypot(tx, tz);
      if (tl < L * 1e-3) return false;                              // 면에 정면: 멈춤(떨림 없이)
      if (q[3]) {
        const ux = tx / tl, uz = tz / tl;
        if (lastCorner && lastCorner[0] * ux + lastCorner[1] * uz < -0.5) cornerCool = 20;
        lastCorner = [ux, uz];
        if (cornerCool <= 0 && tl < L * CORNER_SLIDE) { tx = ux * L * CORNER_SLIDE; tz = uz * L * CORNER_SLIDE; }
      }
    }
    return false;
  }
  function moveCircle(pos, dx, dz, r = 0.28) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / 0.1));
    const sx = dx / n, sz = dz / n;
    for (let i = 0; i < n; i++) {
      if (cornerCool > 0) cornerCool--;
      if (!slideStep(pos, sx, sz, r)) {   // 미끄러질 수 없으면(바닥 끝·끼임) 예전처럼 축을 나눠
        if (sx && canStep(pos.x, pos.z, pos.x + sx, pos.z, r, pos.y)) pos.x += sx;
        if (sz && canStep(pos.x, pos.z, pos.x, pos.z + sz, r, pos.y)) pos.z += sz;
      }
      const f = floorAt(pos.x, pos.z); if (f != null) pos.y = f;
    }
    const f = floorAt(pos.x, pos.z); if (f != null) pos.y = f;
    return pos;
  }

  // ───────── 앵커 ─────────
  const anchors = {};
  for (const k in ANCHORS) anchors[k] = new THREE.Vector3(...ANCHORS[k]);

  // ───────── 매 프레임 ─────────
  let ticks = 0;   // 자체 시계: 게임이 넘기는 t가 체크포인트에서 되감겨도 깜빡임이 멈추지 않게
  function update(dt = 1 / 60) {
    dt = Math.min(Math.max(dt || 0, 0), 0.1);
    ticks += dt;
    lastWorldUpd = performance.now();
    if (cshake.on) { cshake.self = false; chainTick(dt); }
    for (const zn of ZONE_NAMES) Z[zn].update(dt, ticks);
    const step = (cur, tgt, sp) => { const d = tgt - cur; return Math.abs(d) < 1e-3 ? tgt : cur + d * Math.min(1, dt * sp); };
    door.ang = step(door.ang, door.target, 7); doorPivot.rotation.y = door.ang; doorGap.visible = door.target !== 0;
    egate.ang = step(egate.ang, egate.target, 6); gatePivot.rotation.y = egate.ang;
  }

  root.updateMatrixWorld(true);
  const world = {
    root, scene, zones, anchors, interactables, occluders, colliders, monitorMesh, chain, officeDoor, emergencyGate,
    floorAt, moveCircle, update, ambient,
    // 깜빡임 줄이기: 형광등 깜빡임 간격 0.18초 이상, 꺼지지 않고 얕게만 흔들림
    get reduceFlicker() { return opt.reduceFlicker; },
    set reduceFlicker(v) { opt.reduceFlicker = !!v; for (const n of ZONE_NAMES) Z[n].apply(); },
    setClock, wallClock: { set: setClock, group: clock },
    lights: ZONE_NAMES.map(n => Z[n].light),
    isFree: (x, z, r = 0.28) => free(x, z, r),
    zoneOf,
  };
  return world;
}
