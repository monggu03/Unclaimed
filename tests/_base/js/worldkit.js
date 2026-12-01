// 인수인계 / Unclaimed — 장 world를 짓는 공용 부품 (World 담당)
// 장마다 다른 '배치'(1장 역, 2장 열차 …)는 js/ch<N>/의 buildWorld가 짓고, 그 재료는 전부 여기서 온다(1장: js/ch1/station.js).
//   const kit = createKit(scene, { zones, zoneOf, splitX, splitZ, em })
//   면: kit.box·wall·plate·quad·face → (구역, 반쪽, 텍스처)별 버킷에 모았다가 kit.finish()가 한 메시로 합침. kit.solo(이름, fn) = 따로 움직이는 물건
//   구역(형광등 그룹): kit.zones[이름] = { setOn, isOn, flicker, setEmergency, isEmergency, setLevel, setHalf, isHalf, light }
//     조명 = 구역마다 PointLight 1개(kit.zoneLights) + 형광등 관 인스턴스(kit.fixture → kit.buildTubes) + 재질 emissive '채움'(kit.zmat).
//     구역을 끄면 셋 다 0 → 앰비언트만 남아 정말 어둡다. 라이트는 visible 대신 intensity로만 끔(셰이더 재컴파일 방지).
//   상호작용: kit.interact(obj, id, label), kit.hitBox(…) (보이지 않는 잡기 상자)  / 발광 번짐: kit.halo(…)
//   충돌·걷기: kit.colliders(정적 상자) + kit.dynamicCols(움직이는 문짝 선분, kit.seg) → kit.motion(floorAt) = { floorAt, moveCircle, free, canStep }
//   world 객체: kit.makeWorld({ anchors, update, …장 전용 API }) → SPEC world 계약 모양
import * as THREE from 'three';
import { PALETTE } from '../../../js/const.js';
import { tex, texDef } from '../../../js/textures.js';

const FLUORO = new THREE.Color(PALETTE.fluoro), EMER = new THREE.Color(PALETTE.emergency);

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

// o = {
//   zones: ['office', …]                구역 이름(이 순서로 형광등·라이트를 만듦 — 순서가 바뀌면 고장 난 관 자리도 바뀜)
//   zoneOf(x, y, z) → [구역, 반쪽 0|1]    면 중심이 어느 구역 채움을 받나
//   splitX, splitZ: [..]               축 정렬 면을 이 좌표에서 잘라 나눔(구역·반쪽 경계에서 채움이 갈리게)
//   em: { fill, k }                     비상등 모드: 붉은 채움 배율, 라이트 배율
//   background, fog: [색, 밀도], ambient: [색, 세기]   (기본 = 1장 역)
//   chunk(x, y, z) → 문자열   (선택) 정적 면 버킷을 자리로도 나눔(긴 터널이 화면 밖에서 잘리게 — hunt)
// }
export function createKit(scene, o = {}) {
  const ZONES = o.zones || [];
  const zoneOf = o.zoneOf || (() => [ZONES[0], 0]);
  const SPLIT_X = o.splitX || [], SPLIT_Z = o.splitZ || [];
  const EM = o.em || { fill: 0.6, k: 1.08 };
  const root = new THREE.Group(); root.name = 'world';
  const opt = { reduceFlicker: false };   // world.reduceFlicker (설정 '깜빡임 줄이기')
  scene.add(root);
  if (!scene.background) scene.background = new THREE.Color(o.background ?? 0x050607);
  if (!scene.fog) scene.fog = new THREE.FogExp2(...(o.fog || [0x050607, 0.068]));
  const ambient = new THREE.AmbientLight(...(o.ambient || [0x5a6688, 0.26])); ambient.name = 'ambient';
  root.add(ambient);

  // ───────── 구역(형광등 그룹) ─────────
  const zones = {}, Z = {};
  for (const n of ZONES) Z[n] = makeZone(n);
  function makeZone(name) {
    const z = { name, mats: [[], []], light: null, baseI: 0, fill: 0.2, on: true, em: false, half: false, level: 1, k: 1, flickT: 0, flickNext: 0, tubes: [], sickT: 0, gain: 1, tint: null };
    // 비상등(em): 붉은 채움 EM.fill, 라이트 EM.k배. 라이트는 emPos가 있으면 그리로 옮김(1장: 대합실 쪽, 역무실 창 밖 손님 '뒤' → 역무실 안에서 보면 붉은 바탕 위 검은 실루엣)
    // gain: 장(world)이 따로 거는 배율(2장: 떠나간 승강장 블록 = 0). 게임이 거는 level과 따로 놂. tint: 평소 빛 색(null = 형광등)
    z.apply = () => {
      const pb = [0, 1].map(p => z.on ? z.level * z.k * z.gain * (z.half && p === 1 ? 0 : 1) : 0);
      const fc = z.em ? EMER : (z.tint || FLUORO), fm = z.em ? EM.fill : 1;
      // fillK: 재질별 채움 배율(userData.fillK, 0이면 채움 없음 — 2장 터널 벽은 늘 어둡게)
      for (let p = 0; p < 2; p++) for (const m of z.mats[p]) m.emissive.copy(fc).multiplyScalar(z.fill * pb[p] * fm * (m.userData.fillK ?? 1));
      z.applyLight();
      z.paintTubes(pb);
    };
    // 라이트만 다시(매 프레임 옮겨 다니는 라이트용: 재질·관은 건드리지 않음)
    z.applyLight = () => {
      if (!z.light) return;
      const fc = z.em ? EMER : (z.tint || FLUORO);
      z.light.intensity = z.baseI * (z.on ? z.level * z.k : 0) * (z.half ? 0.55 : 1) * (z.em ? EM.k : 1) * z.gain;
      z.light.color.copy(fc);
      if (z.em && z.emPos) z.light.position.copy(z.emPos);
      else if (z.half && z.halfPos) z.light.position.copy(z.halfPos); else if (z.fullPos) z.light.position.copy(z.fullPos);
      if (z.baseDist) z.light.distance = z.em && z.emDist ? z.emDist : z.baseDist;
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
      setHalf(b) { z.half = !!b; z.apply(); },                           // 추가: 반쪽(part 1)만 끔(1장: 대합실 동쪽)
      isHalf() { return z.on && z.half; },                               // 추가: 절반 소등 중인가
      isOff() { return !z.on || z.level * z.k * z.gain <= 0; },          // 추가: 지금 빛이 하나도 없음(깜빡임 포함)
      bright() { return z.on ? z.level * z.k * z.gain * (z.half ? 0.55 : 1) : 0; },   // 추가: 지금 밝기 0..1(깜빡임·절반 포함)
      setGain(v) { z.gain = Math.max(0, +v || 0); z.apply(); },          // 추가: 장이 거는 배율(게임의 level과 따로)
      get light() { return z.light; },
    };
    return z;
  }
  const _c = new THREE.Color();

  // ───────── 재질 ─────────
  const matCache = new Map();
  // variant: 같은 구역·텍스처지만 따로 쓰는 재질(인스턴스 메시용 — 병합 메시와 한 재질을 같이 쓰면 그릴 때마다 셰이더 프로그램이 바뀜)
  function zmat(zone, part, tname, variant = '') {
    const key = zone + '|' + part + '|' + tname + (variant ? '|' + variant : '');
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
  const mainTarget = target;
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
  // o.chunk(x, y, z) → 문자열(선택, hunt): 정적 면 버킷을 자리로도 나눔(같은 재질). 긴 터널이 한 메시면 경계 구가 커서 화면 밖이어도 늘 그려지므로.
  // 따로 움직이는 물건(solo) 안에서는 나누지 않음
  const chunkOf = (cx, cy, cz) => (o.chunk && target === mainTarget) ? (o.chunk(cx, cy, cz) || '') : '';
  function bucketFor(s, cx, cy, cz, occl) {
    const ck = chunkOf(cx, cy, cz), cs = ck ? '|@' + ck : '';
    if (s.basic) return bucket('basic|' + s.t + cs, () => bmat(s.t, s.basicK || 1), occl);
    if (s.glow) return bucket('glow|' + s.t + '|' + s.glow + cs, () => gmat(s.t, s.glow), occl);
    const [zn, part] = s.zone ? [s.zone, s.part || 0] : forceZone || zoneOf(cx, cy, cz);
    return bucket(zn + '|' + part + '|' + s.t + cs, () => zmat(zn, part, s.t), occl);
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
  function buildBuckets(map, parent, o = {}) {
    const g = o.group || parent;
    for (const [key, b] of map) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      geo.setIndex(b.idx);
      geo.computeBoundingSphere(); geo.computeBoundingBox();
      const m = new THREE.Mesh(geo, b.mat);
      m.name = b.mat.name; m.userData.bucket = key;   // 버킷 키(구역|반쪽|텍스처[|@자리][|o]) — 장이 자리별로 숨길 때(hunt)
      m.castShadow = !b.mat.isMeshBasicMaterial && !(o.noShadow);
      m.receiveShadow = !b.mat.isMeshBasicMaterial;
      if (b.mat.alphaTest > 0) m.castShadow = false;
      g.add(m);
      if (b.occl && o.occl !== false) occluders.push(m);
    }
    return g;
  }
  // 따로 움직이거나 상호작용하는 물건: 자기만의 그룹으로
  // 그 안에서 부른 halo(…)도 이 그룹의 번짐 메시 하나로(그룹과 함께 움직임)
  function solo(name, fn, o = {}) {
    const prevT = target, prevZ = forceZone, prevH = haloQ;
    target = new Map(); forceZone = o.zone || null; haloQ = newHaloQ();
    fn();
    const g = new THREE.Group(); g.name = name;
    buildBuckets(target, g, { group: g, occl: !!o.occl, noShadow: o.noShadow });
    if (haloQ.idx.length) g.add(haloMesh(haloQ, name));
    target = prevT; forceZone = prevZ; haloQ = prevH;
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
  const newHaloQ = () => ({ pos: [], uv: [], col: [], idx: [] });
  let haloQ = newHaloQ();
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

  // ───────── 형광등 관 ─────────
  // kit.fixture(구역, x, y, z, alongX, part, tilt, em, o): 관 하나 자리. em = 비상등 모드에서도 켜지는 관(null이면 세 개에 하나)
  //   o = { group, dead, sick } (선택): group = 따로 움직이는 묶음 이름(buildTubes의 parents[group]에 붙음), dead·sick = 고장을 직접 정함(없으면 씨앗으로)
  const FIX = {}; for (const n of ZONES) FIX[n] = [];
  const fixture = (zn, x, y, z, alongX = true, part = 0, tilt = 0, em = null, o = null) => FIX[zn].push({ x, y, z, alongX, part, tilt, em, o });
  // 관 인스턴스를 만듦(구역 순서대로, 구역 안에서는 묶음마다 인스턴스 메시 하나). dead = 고장 나 꺼진 관이 있을 수 있는 구역, seed = 고장·깜빡이는 관을 고르는 씨앗,
  // parents = { 묶음 이름: Object3D } (없으면 root). 씨앗은 묶음과 무관하게 구역 목록 순서대로 뽑음
  function buildTubes({ dead = [], seed = 5, parents = {} } = {}) {
    const deadIn = new Set(dead);
    // 관은 160×90에서도 끊기지 않는 굵기(5cm × 16cm)
    const tubeGeo = new THREE.BoxGeometry(1.15, 0.05, 0.16), houseGeo = new THREE.BoxGeometry(1.25, 0.06, 0.22);
    houseGeo.translate(0, 0.012, 0);
    // 형광등 관: 꺼지면 회색 플라스틱(손전등에 보임), 켜지면 인스턴스 색이 그대로 발광
    const tubeMat = new THREE.MeshPhongMaterial({ map: tex('fluoro'), emissiveMap: tex('fluoro'), emissive: 0xffffff, shininess: 0, specular: 0x000000, color: 0x9a9ca0 });
    tubeMat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '').replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * vColor.rgb;'); };
    tubeMat.customProgramCacheKey = () => 'unclaimed-tube';
    const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();
    let seedF = seed; const rf = () => (seedF = (seedF * 16807) % 2147483647) / 2147483647;
    for (const zn of ZONES) {
      const list = FIX[zn]; if (!list.length) continue;
      const rs = list.map(() => { const r = rf(); return [r, 1 + rf() * 5]; });   // 관마다 [고장 씨앗, 처음 틱 시각] — 예전과 같은 순서로 뽑음
      const groups = new Map();
      list.forEach((f, i) => { const g = (f.o && f.o.group) || ''; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(i); });
      for (const [g, idxs] of groups) {
        const tubes = new THREE.InstancedMesh(tubeGeo, tubeMat, idxs.length), house = new THREE.InstancedMesh(houseGeo, zmat(zn, 0, 'fixture'), idxs.length);
        tubes.name = 'tubes:' + zn + (g ? ':' + g : ''); house.name = 'fixtures:' + zn + (g ? ':' + g : '');
        idxs.forEach((i, k) => {
          const f = list[i];
          _e.set(f.alongX ? f.tilt : 0, f.alongX ? 0 : Math.PI / 2, f.alongX ? 0 : f.tilt, 'YXZ');
          if (!f.alongX) _e.set(f.tilt, Math.PI / 2, 0, 'YXZ');
          _q.setFromEuler(_e); _p.set(f.x, f.y, f.z);
          _m.compose(_p, _q, _s); tubes.setMatrixAt(k, _m);
          _p.y += 0.03; _m.compose(_p, _q, _s); house.setMatrixAt(k, _m);
          tubes.setColorAt(k, FLUORO);
          const [r, sn] = rs[i], fo = f.o || {};
          Z[zn].tubes.push({ mesh: tubes, idx: k, i, part: f.part, em: f.em, dead: fo.dead != null ? !!fo.dead : deadIn.has(zn) && r < 0.09, sick: fo.sick != null ? !!fo.sick : r > 0.94, sickOff: false, sickNext: sn });
        });
        tubes.instanceMatrix.needsUpdate = true; house.instanceMatrix.needsUpdate = true;
        tubes.computeBoundingSphere(); house.computeBoundingSphere();
        house.receiveShadow = true;
        (parents[g] || root).add(tubes, house);
      }
    }
  }

  // ───────── 구역 라이트 ─────────
  // L = { 구역: [위치, 세기, 거리, 감쇠, 채움] }. 비상등·절반 소등 때 옮길 자리는 kit.Z[구역].emPos·emDist·halfPos로
  // 항목이 없거나 null인 구역은 라이트 없이(형광등 관 + 채움만) — 실시간 라이트 8개 한도를 넘기지 않으려고(hunt). 채움은 [null, 0,0,0, 채움]처럼 줄 수 있음
  function zoneLights(LIGHTS) {
    for (const zn of ZONES) {
      if (!LIGHTS[zn]) continue;
      if (!LIGHTS[zn][0]) { Z[zn].fill = LIGHTS[zn][4] ?? Z[zn].fill; continue; }
      const [p, I, dist, decay, fill] = LIGHTS[zn];
      const l = new THREE.PointLight(PALETTE.fluoro, I, dist, decay);
      l.position.set(...p); l.name = 'light:' + zn; l.castShadow = false;
      root.add(l);
      Object.assign(Z[zn], { light: l, baseI: I, fill, fullPos: l.position.clone(), baseDist: dist });
    }
  }

  // ───────── 마무리 ─────────
  // 모은 면을 메시로, 발광 번짐을 한 메시로, 모든 구역 조명을 한 번 칠함. 장 배치를 다 지은 뒤 한 번 부름
  function haloMesh(q, name) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(q.col, 3));
    g.setIndex(q.idx); g.computeBoundingSphere();
    const hm = new THREE.Mesh(g, haloMat); hm.name = name ? 'halos:' + name : 'halos'; hm.renderOrder = 3; hm.castShadow = hm.receiveShadow = false;
    return hm;
  }
  function finish() {
    buildBuckets(target, root);
    root.add(haloMesh(haloQ));
    for (const zn of ZONES) Z[zn].apply();
  }

  // ───────── 걷기·충돌 ─────────
  // floorAt(x, z) → 걸을 수 있는 바닥 높이 또는 null(장이 정함). 돌려주는 moveCircle·free가 이걸 씀
  function motion(floorAt) {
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
    mot = { floorAt, moveCircle, free, canStep };
    return mot;
  }
  let mot = null;
  function seg(ax, az, bx, bz, hw) { return { seg: true, ax, az, bx, bz, hw }; }

  // ───────── 앵커·매 프레임 ─────────
  const anchorsOf = A => { const out = {}; for (const k in A) out[k] = new THREE.Vector3(...A[k]); return out; };
  let ticks = 0;   // 자체 시계: 게임이 넘기는 t가 체크포인트에서 되감겨도 깜빡임이 멈추지 않게
  function updateZones(dt) { ticks += dt; for (const zn of ZONES) Z[zn].update(dt, ticks); }

  // SPEC world 계약 모양: 부품이 가진 것 + 장이 넘기는 것(anchors·update·장 전용 API: officeDoor 등)
  function makeWorld(extra = {}) {
    const w = {
      root, scene, zones, interactables, occluders, colliders, ambient,
      // 깜빡임 줄이기: 형광등 깜빡임 간격 0.18초 이상, 꺼지지 않고 얕게만 흔들림
      get reduceFlicker() { return opt.reduceFlicker; },
      set reduceFlicker(v) { opt.reduceFlicker = !!v; for (const n of ZONES) Z[n].apply(); },
      lights: ZONES.map(n => Z[n].light).filter(Boolean),
    };
    if (mot) Object.assign(w, { floorAt: mot.floorAt, moveCircle: mot.moveCircle, isFree: (x, z, r = 0.28) => mot.free(x, z, r) });
    return Object.assign(w, extra);
  }

  return {
    root, scene, ambient, opt, zones, Z, ZONES, zoneOf,
    zmat, gmat, bmat,
    face, box, wall, plate, quad, solo, interact, hitBox, halo,
    occluders, colliders, dynamicCols, interactables, seg,
    fixture, buildTubes, zoneLights, finish, motion, anchorsOf, updateZones, makeWorld,
  };
}
