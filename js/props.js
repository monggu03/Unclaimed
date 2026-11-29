// 인수인계 / Unclaimed — 인물과 '정해지는' 물건 (World 담당)
// makeFigure(kind, opts?) → THREE.Group. 발이 y=0, 앞이 -z. userData.kind = kind, userData.headY = 판정점 높이.
// 사람(senior·drunk·faceless·passenger·seated·guest)은 MakeHuman(CC0) 기본 메시를 줄인 스킨 메시(vendor/makehuman/figures.glb)에
//   뼈 회전으로 '정지 자세'를 잡아 쓴다. 게임 시작 전에 await loadFigureAssets() (main.js, tests). 못 불러오면 아래 절차적 모델(뼈대 없음,
//   관절 점 사이를 저폴리 원기둥으로 이음)로 대체. shadow·blob·extinguisher는 절차적 모델 그대로.
// 괴물 원칙: 사람과 거의 같지만 비율이 틀림, 얼굴은 끝까지 흐림, 만화 기호 없음.
import * as THREE from 'three';
import { clothTex, faceTex, tex, figureTex } from './textures.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const cache = new Map();
function phong(key, mk) { let m = cache.get(key); if (!m) { m = mk(); m.name = key; cache.set(key, m); } return m; }
const cloth = (hex, kind) => phong('cloth:' + hex + kind, () => new THREE.MeshPhongMaterial({ map: clothTex(hex, kind), shininess: 0, specular: 0x000000 }));
const faceM = kind => phong('face:' + kind, () => new THREE.MeshPhongMaterial({ map: faceTex(kind), shininess: 0, specular: 0x000000 }));
const texM = name => phong('tex:' + name, () => new THREE.MeshPhongMaterial({ map: tex(name), shininess: 0, specular: 0x000000 }));
const plainM = hex => phong('plain:' + hex, () => new THREE.MeshPhongMaterial({ color: hex, shininess: 0, specular: 0x000000 }));
const VOID = () => phong('void', () => new THREE.MeshBasicMaterial({ color: 0x000000 }));          // 빛을 받아도 구멍
const FUZZDARK = () => phong('fuzzdark', () => new THREE.MeshPhongMaterial({ color: 0x0c0c0e, map: tex('fuzz'), alphaTest: 0.5, side: THREE.DoubleSide, shininess: 0, specular: 0x000000 }));

// ── 젖은 눈 반사광 ──
// 손전등을 받은 눈에만 맺히는 작은 밝은 점 둘. 렌더 타깃의 1픽셀 고정 크기(Points, 거리와 무관)라 저해상도에서도 사라지지 않고 커지지도 않음.
// 가까이(near~far m) + 손전등 원뿔 안 + 눈이 카메라 쪽일 때만 켜짐 → 얼굴 확인(수칙 3)에서 '눈이 있다'가 읽힘(라운드 3).
// 손전등은 장면의 SpotLight 'flashlight'(render.js)를 이름으로 찾고, 없으면(테스트 장면) 첫 SpotLight
const GLINT = { near: 2.6, far: 4.2, color: 0xfff1de, face: [0.15, 0.55], fullI: 6 };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const _gw = new THREE.Vector3(), _gc = new THREE.Vector3(), _gs = new THREE.Vector3(), _gd = new THREE.Vector3(), _gf = new THREE.Vector3();
function findSpot(scene) {
  let s = scene.getObjectByName('flashlight');
  if (!s || !s.isSpotLight) { s = null; scene.traverse(o => { if (!s && o.isSpotLight) s = o; }); }
  return s;
}
// head: 눈이 붙은 부모(머리뼈·머리 메시, 앞 = -z), eyes: 눈 메시들, depth: 눈 상자 두께.
// 반사광(1픽셀, 가산) 밑에 검은 눈동자 점(2픽셀)을 같이 둠: 2~3m에서 눈 상자가 화소 사이에 빠져도 '검은 눈 + 젖은 빛'으로 읽히게
function addGlints(head, eyes, depth) {
  const pos = [];
  for (const e of eyes) pos.push(e.position.x, e.position.y + 0.001, e.position.z - depth / 2 - 0.002);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const mid = new THREE.Vector3();
  for (let i = 0; i < pos.length; i += 3) mid.x += pos[i], mid.y += pos[i + 1], mid.z += pos[i + 2];
  mid.multiplyScalar(3 / pos.length);
  let spot = null;
  const level = (scene, camera) => {
    if (!spot || !spot.parent) spot = findSpot(scene);
    if (!spot || !(spot.intensity > 0)) return 0;
    head.localToWorld(_gw.copy(mid)); camera.getWorldPosition(_gc);
    let k = 1 - smooth(GLINT.near, GLINT.far, _gc.distanceTo(_gw));
    if (k <= 0) return 0;
    spot.getWorldPosition(_gs); spot.target.getWorldPosition(_gd);
    const c = _gf.copy(_gw).sub(_gs).normalize().dot(_gd.sub(_gs).normalize());
    k *= smooth(Math.cos(spot.angle), Math.cos(spot.angle * (1 - spot.penumbra)), c);                 // 손전등 원뿔 안
    k *= smooth(GLINT.face[0], GLINT.face[1], _gf.set(0, 0, -1).transformDirection(head.matrixWorld).dot(_gc.sub(_gw).normalize())); // 눈이 이쪽을 봄
    return k * Math.min(1, spot.intensity / GLINT.fullI);                                            // 손전등 떨림·dip을 따라감
  };
  const make = (size, color, blending, order) => {
    const mat = new THREE.PointsMaterial({ color, size, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false, blending });
    mat.userData.own = true;
    const p = new THREE.Points(geo, mat);
    p.frustumCulled = false; p.renderOrder = order;
    p.raycast = () => {};   // 판정 레이에 안 걸리게(Points 기본 문턱 1m)
    p.onBeforeRender = (renderer, scene, camera) => { mat.opacity = level(scene, camera); };
    head.add(p);
    return p;
  };
  const pupil = make(2, 0x050505, THREE.NormalBlending, 0); pupil.name = 'eyePupil';
  const pts = make(1, GLINT.color, THREE.AdditiveBlending, 1); pts.name = 'eyeGlint';
  pts.userData.pupil = pupil;
  return pts;
}

// ── 기하 도구 ──
function merge(geos) {
  const P = [], N = [], U = [];
  for (let g of geos) {
    if (g.index) g = g.toNonIndexed();
    P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array);
    if (g.attributes.uv) U.push(...g.attributes.uv.array); else for (let i = 0; i < g.attributes.position.count; i++) U.push(0, 0);
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  m.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  m.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  m.computeBoundingSphere();
  return m;
}
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
// a→b 원기둥(반지름 ra→rb). depth: 몸 앞뒤 납작함
function limb(a, b, ra, rb, seg = 6, depth = 1) {
  const d = b.clone().sub(a), len = d.length();
  const g = new THREE.CylinderGeometry(rb, ra, len, seg, 1);
  g.translate(0, len / 2, 0);
  if (depth !== 1) g.scale(1, 1, depth);
  _q.setFromUnitVectors(UP, d.normalize());
  g.applyMatrix4(_m.makeRotationFromQuaternion(_q));
  g.translate(a.x, a.y, a.z);
  return g;
}
function boxAt(c, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.rotateZ(rz); g.rotateX(rx); g.rotateY(ry);
  g.translate(c.x, c.y, c.z);
  return g;
}
// 손: 손목 → 손끝 방향 납작한 상자
function handGeo(w, tip, wide = 0.05, thick = 0.028) {
  const d = tip.clone().sub(w), len = d.length();
  const g = new THREE.BoxGeometry(wide, len, thick);
  g.translate(0, len / 2, 0);
  _q.setFromUnitVectors(UP, d.normalize());
  g.applyMatrix4(_m.makeRotationFromQuaternion(_q));
  g.translate(w.x, w.y, w.z);
  return g;
}
function shadeAll(o, cast = true) { o.traverse(c => { if (c.isMesh) { c.castShadow = cast; c.receiveShadow = true; } }); }
function meshes(group, parts) {
  for (const [mat, geos] of parts) if (geos.length) { const m = new THREE.Mesh(merge(geos), mat); group.add(m); }
}
export function triCount(obj) { let n = 0; obj.traverse(c => { if (c.isMesh && c.visible !== false) { const g = c.geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3; } }); return n; }

// ── 사람 몸 ──
// d: 치수. 기본은 1.70m 성인.
const ADULT = { hipY: 0.90, torso: 0.48, shW: 0.19, hipW: 0.09, upper: 0.28, fore: 0.25, hand: 0.16, thigh: 0.42, shin: 0.40, neck: 0.07, headR: 0.1, chestR: 0.19, waistR: 0.15, depth: 0.62, armR: 0.048, foreR: 0.04, thighR: 0.075, shinR: 0.055 };
// p: lean(앞으로), side(옆으로), headRx(숙임), headRz(갸웃), headFwd, arms:[{rx, rz, eb}](앞으로 든 각, 바깥 각, 팔꿈치), knee(무릎 앞으로)
function standJoints(d, p = {}) {
  const lean = p.lean || 0, side = p.side || 0;
  const pel = V(p.px || 0, d.hipY - (p.sag || 0), p.pz || 0);
  const up = V(Math.sin(side), Math.cos(lean) * Math.cos(side), -Math.sin(lean)).normalize();
  const chest = pel.clone().addScaledVector(up, d.torso);
  const neckTop = chest.clone().addScaledVector(up, 0.02 + d.neck).add(V(0, 0, -(p.headFwd || 0)));
  const J = { pel, chest, neckTop, headRx: p.headRx || 0, headRz: p.headRz || 0, headRy: p.headRy || 0, arms: [], legs: [] };
  J.head = neckTop.clone().add(V(0, d.headR * 1.1 * Math.cos(J.headRx), -d.headR * 0.9 * Math.sin(J.headRx)));
  const arms = p.arms || [{}, {}];
  for (const [i, s] of [[0, 1], [1, -1]]) {
    const a = Object.assign({ rx: 0.06, rz: 0.08, eb: 0.12 }, arms[i] || {});
    const sh = chest.clone().add(V(s * d.shW, -0.03, 0));
    const dir1 = V(s * Math.sin(a.rz), -Math.cos(a.rx) * Math.cos(a.rz), -Math.sin(a.rx) * Math.cos(a.rz));
    const el = sh.clone().addScaledVector(dir1, d.upper);
    const rx2 = a.rx + a.eb, rz2 = a.rz * 0.5;
    const dir2 = V(s * Math.sin(rz2), -Math.cos(rx2) * Math.cos(rz2), -Math.sin(rx2) * Math.cos(rz2));
    const wr = el.clone().addScaledVector(dir2, d.fore), tip = wr.clone().addScaledVector(dir2, d.hand);
    J.arms.push({ sh, el, wr, tip });
  }
  for (const s of [1, -1]) {
    const hip = pel.clone().add(V(s * d.hipW, 0, 0));
    const kn = V(s * (d.hipW + 0.005) + (p.px || 0), hip.y - d.thigh * 0.995, -(p.knee || 0) + (p.pz || 0));
    const an = V(s * (d.hipW + 0.01) + (p.px || 0), 0.08, 0.02 + (p.pz || 0));
    J.legs.push({ hip, kn, an });
  }
  return J;
}
// 관절 점 → 부위별 기하
function bodyGeo(J, d, o = {}) {
  const top = [], bottom = [], skin = [], shoes = [];
  const base = J.pel.clone().add(V(0, -0.07, 0));
  top.push(limb(base, J.chest.clone().add(V(0, 0.03, 0)), d.waistR, d.chestR, 8, d.depth));
  skin.push(limb(J.chest, J.neckTop, 0.05, 0.045, 6));
  for (const a of J.arms) {
    top.push(limb(a.sh, a.el, d.armR, d.armR * 0.88, 6));
    top.push(limb(a.el, a.wr, d.foreR, d.foreR * 0.85, 6));
    skin.push(handGeo(a.wr, a.tip, o.handW || 0.05, 0.028));
  }
  for (const l of J.legs) {
    bottom.push(limb(l.hip, l.kn, d.thighR, d.thighR * 0.82, 6));
    bottom.push(limb(l.kn, l.an, d.shinR, d.shinR * 0.75, 6));
    const fwd = o.footFwd != null ? o.footFwd : -0.07;
    shoes.push(boxAt(V(l.an.x, 0.036, l.an.z + fwd), 0.088, 0.07, 0.24));
  }
  return { top, bottom, skin, shoes };
}
// 머리: 따로 메시(userData.face). 지오메트리는 머리 로컬, 메시 위치/회전으로 기울임
function makeHead(J, d, mat, o = {}) {
  const g = new THREE.SphereGeometry(d.headR, o.ws || 8, o.hs || 6);
  g.scale(o.sx || 1, o.sy || 1.15, o.sz || 1.05);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(J.head);
  m.rotation.set(-J.headRx, J.headRy, J.headRz, 'YXZ');  // +headRx = 숙임
  m.name = 'face';
  return m;
}

// ── 종류별 ──
function person(kind, spec) {
  const g = new THREE.Group(); g.name = kind;
  const d = Object.assign({}, ADULT, spec.dims || {});
  const J = standJoints(d, spec.pose || {});
  const parts = bodyGeo(J, d, spec.bodyOpt || {});
  if (spec.extra) spec.extra(J, d, parts);
  meshes(g, [[spec.mats.top, parts.top], [spec.mats.bottom, parts.bottom], [spec.mats.skin, parts.skin], [spec.mats.shoes, parts.shoes], ...(parts.more || [])]);
  const head = makeHead(J, d, spec.mats.head, spec.headOpt || {});
  g.add(head);
  if (spec.onHead) spec.onHead(head, d);
  g.userData.face = head;
  g.userData.hasEyes = !!spec.hasEyes;
  g.userData.headY = J.head.y;
  g.userData.height = J.head.y + d.headR * 1.15;
  shadeAll(g);
  return g;
}

function senior() {
  return person('senior', {
    dims: { hipY: 0.9 },
    // 고개를 숙여 근무모 챙이 눈을 가림: 1m에서 봐도 얼굴은 챙 그늘 아래 어두운 면일 뿐
    pose: { lean: 0.1, headFwd: 0.06, headRx: 0.42, arms: [{ rx: 0.1, rz: 0.06, eb: 0.25 }, { rx: 0.05, rz: 0.07, eb: 0.15 }] },
    mats: { top: cloth('#262c3a', 'plain'), bottom: cloth('#222428', 'plain'), skin: plainM(0x65564b), shoes: plainM(0x151515), head: faceM('senior') },
    extra(J, d, parts) {
      // 낡은 반사 조끼(오래 입어 누렇게 바랜 쑥색, 회색 반사띠) — 형광색 장난감 느낌 없게
      const v = limb(J.pel.clone().add(V(0, 0.08, 0)), J.chest.clone().add(V(0, -0.02, 0)), d.waistR + 0.018, d.chestR + 0.012, 8, d.depth + 0.04);
      // 근무복 깃(목을 덮음: 가까이서 손전등에 목이 하얗게 뜨지 않게)
      const collar = limb(J.chest.clone().add(V(0, -0.01, 0)), J.neckTop.clone().add(V(0, -0.025, 0)), 0.068, 0.058, 8, 0.95);
      parts.more = [[cloth('#3c3f37', 'vest'), [v]], [cloth('#262c3a', 'plain'), [collar]]];
    },
    onHead(h, d) { // 근무모(천 모자): 머리를 감싸는 낮은 둥근 정수리 + 크고 깊게 내려온 챙. 머리 숙임과 합쳐 눈까지 가림
      const crown = new THREE.SphereGeometry(d.headR * 1.05, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.84, 1.08).translate(0, d.headR * 0.27, 0.004);
      const band = new THREE.CylinderGeometry(d.headR * 1.05, d.headR * 1.05, 0.035, 8, 1, true).scale(1, 1, 1.08).translate(0, d.headR * 0.27, 0.004);
      const brim = boxAt(V(0, d.headR * 0.24, -d.headR * 1.3), 0.16, 0.01, 0.085, -0.24);
      h.add(new THREE.Mesh(merge([crown, band, brim]), cloth('#171b24', 'plain')));
      const under = boxAt(V(0, d.headR * 0.24 - 0.007, -d.headR * 1.28), 0.15, 0.004, 0.08, -0.24); // 챙 밑(빛을 받아도 검게)
      h.add(new THREE.Mesh(under, phong('brimUnder', () => new THREE.MeshBasicMaterial({ color: 0x0b0a0a }))));
    },
  });
}
function drunk(opts = {}) {
  const noEyes = opts.eyes === false;
  const g = person('drunk', {
    dims: { hipY: 0.9 },
    pose: { lean: 0.16, side: 0.05, sag: 0.02, knee: 0.05, headFwd: 0.06, headRx: 0.38, headRz: 0.12, arms: [{ rx: 0.02, rz: 0.12, eb: 0.05 }, { rx: 0.25, rz: 0.1, eb: 0.55 }] },
    mats: { top: cloth('#45454a', 'plain'), bottom: cloth('#2c2d33', 'plain'), skin: plainM(0x7e6457), shoes: plainM(0x1a1612), head: faceM(noEyes ? 'drunkNoEyes' : 'drunk') },
    extra(J, d, parts) {
      // 풀어헤친 셔츠 + 넥타이(가슴 앞판), 코트 자락. 셔츠는 하루 입어 누렇게 탁함(빛을 받아도 하얗게 튀지 않게)
      const shirt = boxAt(J.chest.clone().lerp(J.pel, 0.45).add(V(0, 0, -d.chestR * d.depth * 0.93)), 0.13, 0.36, 0.02, 0.16);
      const skirt = limb(J.pel.clone().add(V(0, 0.04, 0)), J.pel.clone().add(V(0.01, -0.3, -0.03)), d.waistR + 0.02, d.waistR + 0.045, 8, 0.66);
      parts.more = [[cloth('#9a9586', 'shirt'), [shirt]], [cloth('#45454a', 'coat'), [skirt]]];
    },
    hasEyes: !noEyes,
    onHead(h, d) { // 눈: 손전등을 비춰야 보이는 작은 검은 사각 둘 + 젖은 반사광
      if (noEyes) { h.userData.eyes = []; return; }
      const eyeM = phong('eye', () => new THREE.MeshBasicMaterial({ color: 0x050505 }));
      const eyes = [];
      for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.013, 0.012), eyeM); e.position.set(s * 0.034, 0.012, -d.headR * 1.02); e.name = 'eye'; h.add(e); eyes.push(e); }
      h.userData.eyes = eyes;
      h.userData.glint = addGlints(h, eyes, 0.012);
    },
  });
  g.userData.eyes = g.userData.face.userData.eyes;
  return g;
}
function faceless() {
  return person('faceless', {
    dims: { hipY: 0.87, torso: 0.47, shW: 0.17, chestR: 0.17, waistR: 0.14 },
    pose: { headRx: 0.02, arms: [{ rx: 0.0, rz: 0.05, eb: 0.04 }, { rx: 0.0, rz: 0.05, eb: 0.04 }] },
    mats: { top: cloth('#3a3530', 'coat'), bottom: cloth('#1e1c1d', 'plain'), skin: plainM(0xb8ae9f), shoes: plainM(0x141414), head: faceM('egg') },
    headOpt: { ws: 10, hs: 8, sx: 0.9, sy: 1.32, sz: 1.0 },
    extra(J, d, parts) { // 무릎까지 오는 긴 코트
      const skirt = limb(J.pel.clone().add(V(0, 0.05, 0)), J.pel.clone().add(V(0, -0.44, 0.01)), d.waistR + 0.025, d.waistR + 0.08, 8, 0.75);
      parts.more = [[cloth('#3a3530', 'coat'), [skirt]]];
    },
  });
}
function passenger() {
  return person('passenger', {
    pose: { lean: 0.04, headRx: 0.1, arms: [{ rx: 0.04, rz: 0.07, eb: 0.1 }, { rx: 0.08, rz: 0.06, eb: 0.2 }] },
    mats: { top: cloth('#3d4048', 'coat'), bottom: cloth('#2a2d36', 'denim'), skin: plainM(0x8d7466), shoes: plainM(0x161616), head: faceM('plain') },
  });
}
function seated() {
  // 원점 = 좌판 앞 가장자리. 엉덩이는 로컬 +z 0.3(뒤), 발은 앞(-z). 벤치 북쪽을 보면 rotation.y = π.
  const g = new THREE.Group(); g.name = 'seated';
  const d = Object.assign({}, ADULT, { chestR: 0.2, waistR: 0.17 });
  const pel = V(0, 0.5, 0.3), lean = 0.32;
  const up = V(0, Math.cos(lean), -Math.sin(lean));
  const chest = pel.clone().addScaledVector(up, d.torso);
  const neckTop = chest.clone().addScaledVector(up, 0.02 + d.neck).add(V(0, -0.01, -0.04));
  const J = { pel, chest, neckTop, headRx: 0.62, headRz: 0.05, headRy: 0, arms: [], legs: [] };
  J.head = neckTop.clone().add(V(0, d.headR * 1.1 * Math.cos(0.62), -d.headR * 0.9 * Math.sin(0.62)));
  for (const s of [1, -1]) {
    const sh = chest.clone().add(V(s * d.shW, -0.03, 0));
    const el = V(s * 0.22, chest.y - 0.27, chest.z + 0.0), wr = V(s * 0.14, 0.6, -0.05), tip = V(s * 0.13, 0.56, -0.2);
    J.arms.push({ sh, el, wr, tip });
    J.legs.push({ hip: V(s * 0.1, 0.5, 0.3), kn: V(s * 0.11, 0.52, -0.1), an: V(s * 0.12, 0.08, -0.14) });
  }
  const parts = bodyGeo(J, d, { footFwd: -0.07 });
  meshes(g, [[cloth('#2f3438', 'plain'), parts.top], [cloth('#26272c', 'plain'), parts.bottom], [plainM(0x806a5d), parts.skin], [plainM(0x141414), parts.shoes]]);
  const head = makeHead(J, d, faceM('plain'));
  g.add(head);
  g.userData.face = head; g.userData.hasEyes = false; g.userData.headY = J.head.y; g.userData.height = J.head.y + 0.12;
  shadeAll(g);
  return g;
}

// 손님: 1.9m, 좁은 어깨, 긴 목, 무릎 아래까지 오는 팔. 완전 검정(MeshBasic) → 빛을 받아도 구멍.
const GUEST = { hipY: 0.99, torso: 0.59, shW: 0.175, hipW: 0.085, upper: 0.44, fore: 0.42, hand: 0.25, thigh: 0.47, shin: 0.44, neck: 0.12, headR: 0.09, chestR: 0.185, waistR: 0.145, depth: 0.6, armR: 0.047, foreR: 0.039, thighR: 0.078, shinR: 0.056 };
function guestPose(pose) {
  const d = GUEST;
  if (pose === 'glass') {
    const J = standJoints(d, { lean: 0.14, headFwd: 0.12, headRx: 0.12 });
    const ch = J.chest;
    J.arms = [1, -1].map(s => {
      const sh = ch.clone().add(V(s * d.shW, -0.03, 0));
      const el = V(s * 0.37, ch.y - 0.28, -0.2), wr = V(s * 0.25, ch.y - 0.02, -0.41), tip = V(s * 0.27, ch.y + 0.24, -0.44);
      return { sh, el, wr, tip };
    });
    return J;
  }
  // 정면: 팔을 몸에서 조금 떨어뜨려 무릎 아래까지 오는 손이 실루엣에서 따로 읽히게, 머리는 몸에 비해 작게(틀린 비율)
  if (pose === 'facing') return standJoints(GUEST_SMALL, { lean: 0.03, headFwd: 0.07, headRx: 0.1, headRz: 0.28, arms: [{ rx: 0.1, rz: 0.12, eb: 0.06 }, { rx: 0.08, rz: 0.12, eb: 0.03 }] });
  return standJoints(GUEST_SMALL, { lean: 0.08, headFwd: 0.05, headRx: 0.42, arms: [{ rx: 0.02, rz: 0.04, eb: 0.02 }, { rx: 0.02, rz: 0.04, eb: 0.02 }] }); // back
}
const GUEST_SMALL = Object.assign({}, GUEST, { headR: 0.08 }); // 'glass'(유리에 손)는 원래 머리 크기 그대로
function guest() {
  const g = new THREE.Group(); g.name = 'guest';
  const d = GUEST, mat = VOID();
  const head = new THREE.Mesh(new THREE.SphereGeometry(d.headR, 8, 6).scale(0.95, 1.2, 1.05), mat); head.name = 'face';
  const bodies = {};
  for (const pose of ['back', 'facing', 'glass']) {
    const J = guestPose(pose), P = bodyGeo(J, d, { handW: 0.045, footFwd: -0.08 });
    const m = new THREE.Mesh(merge([...P.top, ...P.bottom, ...P.skin, ...P.shoes]), mat);
    m.name = 'body:' + pose; m.visible = false;
    m.userData.J = J; m.userData.headK = pose === 'glass' ? 1 : GUEST_SMALL.headR / GUEST.headR;
    g.add(m); bodies[pose] = m;
  }
  g.add(head);
  g.userData.face = head; g.userData.hasEyes = false;
  g.userData.pose = 'back';
  g.userData.setPose = pose => {
    if (!bodies[pose]) pose = 'back';
    for (const k in bodies) bodies[k].visible = k === pose;
    const J = bodies[pose].userData.J;
    head.position.copy(J.head); head.rotation.set(-J.headRx, J.headRy, J.headRz, 'YXZ');
    head.scale.setScalar(bodies[pose].userData.headK);
    g.userData.pose = pose; g.userData.headY = J.head.y;
  };
  g.userData.setPose('back');
  g.userData.height = 1.9;
  shadeAll(g);
  return g;
}

// 어둑시니: 사람 모양 그림자. 손님(부피 있는 완전 검정 사람, 테두리가 칼같음)과 달리 '벽면에 번진 사람 모양 어둠':
// 사람 체형(figures.glb의 man, 팔만 조금 김)을 앞뒤로 종이 한 장(z 0.08)만큼 납작하게 눌러, 낮은 빛에 던져진 그림자처럼 위로 갈수록 넓게(사다리꼴).
// 테두리는 같은 자리(어긋남 없이)에서 법선으로 부풀린 껍질 두 겹을 저해상도 격자 블록 디더(초당 8번 끓음)로 듬성듬성 찍어 반그림자처럼 번지게 한다.
// 그림자라서 손전등 그림자를 드리우지 않는다. setGrowth(0..1)로 길게 늘어나며 위가 앞(-z, 보는 사람 쪽)으로 숙어 천장을 타고 넘어온다.
const SHADOW_LEAN = 0.65, SHADOW_TALL = 0.8;
// 법선 방향으로 부풀린 껍질. 같은 자리 정점(UV 이음매로 쪼개진 것)은 법선을 합쳐서 밀어 틈이 안 생기게
function inflate(geo, off) {
  const g = geo.clone(), p = g.attributes.position, n = g.attributes.normal, acc = new Map();
  const key = i => Math.round(p.getX(i) * 2000) + ',' + Math.round(p.getY(i) * 2000) + ',' + Math.round(p.getZ(i) * 2000);
  for (let i = 0; i < p.count; i++) { const k = key(i); const a = acc.get(k) || [0, 0, 0]; a[0] += n.getX(i); a[1] += n.getY(i); a[2] += n.getZ(i); acc.set(k, a); }
  for (let i = 0; i < p.count; i++) {
    const a = acc.get(key(i)), l = Math.hypot(a[0], a[1], a[2]) || 1;
    p.setXYZ(i, p.getX(i) + a[0] / l * off, p.getY(i) + a[1] / l * off, p.getZ(i) + a[2] / l * off);
  }
  g.computeBoundingSphere();
  return g;
}
// 화면 공간 디더 알파: 불투명 패스에서 op 비율만큼만 남김(정렬·이중 패스 없음).
// 라운드 2: 고정 4×4 Bayer는 손전등 원 안(480×270 패스)에서 1픽셀 격자 = 신문 인쇄 망점처럼 보였음 →
//   저해상도 픽셀 격자에 맞춘 블록(160×90 한 칸 = 480×270 패스에서 3×3)으로 판정하고,
//   문턱값은 블록마다 hash + 느린 값 잡음으로 초당 8번 새로 뽑아 가장자리가 연기처럼 끓게 한다.
// uPx(이 패스에서 저해상도 한 칸의 픽셀 수)와 uTick(8fps 칸)은 메시 onBeforeRender에서 렌더 타깃 너비로 정함.
const DITHER_U = { uPx: { value: 1 }, uTick: { value: 0 } };
const DITHER_FPS = 8, LOW_W = 160;
function ditherBeforeRender(renderer) {
  const rt = renderer.getRenderTarget();
  const w = rt ? rt.width : renderer.domElement.width;
  DITHER_U.uPx.value = Math.max(1, Math.round(w / LOW_W));   // 160×90 → 1, 480×270 → 3, CCTV 80×45 → 1
  DITHER_U.uTick.value = Math.floor(performance.now() / 1000 * DITHER_FPS) % 4096;
}
const DITHER = op => phong('dither:' + op, () => {
  const m = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    sh.uniforms.uPx = DITHER_U.uPx; sh.uniforms.uTick = DITHER_U.uTick;
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', `
uniform float uPx, uTick;
float dHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float dNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(dHash(i), dHash(i + vec2(1, 0)), f.x), mix(dHash(i + vec2(0, 1)), dHash(i + vec2(1, 1)), f.x), f.y); }
void main() {
  { vec2 b = floor(gl_FragCoord.xy / uPx);
    float n = dNoise(b * .22 + vec2(uTick * .07, -uTick * .11));            // 느리게 흐르는 짙고 옅은 덩어리(연기)
    if (dHash(b + vec2(uTick * 7.13, uTick * 3.71)) > ${op.toFixed(3)} + .6 * (n - .5)) discard; }`);
  };
  m.customProgramCacheKey = () => 'unclaimed-dither2-' + op;
  return m;
});
// 디더 재질 메시: 패스마다 블록 크기·시각을 맞춤
function ditherMesh(geo, op) { const m = new THREE.Mesh(geo, DITHER(op)); m.onBeforeRender = ditherBeforeRender; return m; }
const keystone = ge => { const p = ge.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 + 0.35 * Math.min(1.45, Math.max(0, p.getY(i))) / 1.45)); ge.computeBoundingSphere(); return ge; };
// 사람 체형을 한 번 굽기(공용: 모든 어둑시니가 같이 씀 → dispose에서 안 지움)
let SHADOW_BAKED = null;
function bakeShadowGeo() {
  if (SHADOW_BAKED) return SHADOW_BAKED;
  const V = ASSETS.man, R = makeRig(V, VOID());
  resetRig(R);
  POSES.shadow(R);
  R.mesh.updateMatrixWorld(true);
  const src = V.geo, pos = src.attributes.position, w = new THREE.Vector3(), out = new Float32Array(pos.count * 3);
  let minY = Infinity;
  for (let i = 0; i < pos.count; i++) { R.mesh.getVertexPosition(i, w); out[i * 3] = w.x; out[i * 3 + 1] = w.y; out[i * 3 + 2] = w.z; minY = Math.min(minY, w.y); }
  for (let i = 0; i < pos.count; i++) out[i * 3 + 1] -= minY;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  geo.setIndex(src.index ? src.index.clone() : null);
  geo.computeVertexNormals();
  const hc = R.V.headC.clone().multiply(R.bones.head.scale).applyQuaternion(mq(R.bones.head)).add(mp(R.bones.head));
  const core = keystone(geo.clone()), rim = keystone(inflate(geo, 0.045)), rim2 = keystone(inflate(geo, 0.12));
  for (const g of [core, rim, rim2]) { g.deleteAttribute('normal'); g.userData.shared = true; }
  R.mesh.skeleton.dispose();
  SHADOW_BAKED = { core, rim, rim2, headY: hc.y - minY };
  return SHADOW_BAKED;
}
// 절차적 대체(모델을 못 불러왔을 때): 원기둥 사람 모양을 같은 방식으로
function shadowGeoProcedural() {
  const d = Object.assign({}, ADULT, { upper: 0.33, fore: 0.32, hand: 0.22, shW: 0.21, headR: 0.11, thigh: 0.45, shin: 0.43, hipY: 0.95 });
  const J = standJoints(d, { lean: 0.05, headRx: 0.2, headFwd: 0.04, arms: [{ rx: 0.05, rz: 0.13, eb: 0.05 }, { rx: 0.05, rz: 0.11, eb: 0.05 }] });
  const P = bodyGeo(J, d, { handW: 0.06 });
  const geo = merge([...P.top, ...P.bottom, ...P.skin, new THREE.SphereGeometry(d.headR, 8, 6).scale(1, 1.32, 1.1).translate(J.head.x, J.head.y + 0.015, J.head.z)]);
  return { core: keystone(geo.clone()), rim: keystone(inflate(geo, 0.05)), rim2: keystone(inflate(geo, 0.13)), headY: J.head.y };
}
function shadow() {
  const g = new THREE.Group(); g.name = 'shadow';
  let G = null;
  if (ASSETS) try { G = bakeShadowGeo(); } catch (e) { console.error('[props] 어둑시니 체형 굽기 실패, 절차적 모델로', e); }
  if (!G) G = shadowGeoProcedural();
  const body = new THREE.Group(); body.name = 'shadowBody';
  const core = new THREE.Mesh(G.core, VOID()); core.name = 'face';
  // 테두리 번짐(반그림자): 안쪽 껍질 55% + 바깥 껍질 25% 디더, 위치 어긋남 없음(동심 껍질이라 글리치처럼 읽히지 않음)
  const rim = ditherMesh(G.rim, 0.55); rim.name = 'rim';
  const rim2 = ditherMesh(G.rim2, 0.25); rim2.name = 'rim2';
  body.add(core, rim, rim2);
  body.scale.z = 0.08;
  g.add(body);
  // 발밑 웅덩이: 바닥에 번진 어둠(몸과 따로, 숙지 않음). 자랄수록 넓어짐
  const pool = new THREE.Group(); pool.name = 'shadowPool';
  for (const [rx, rz, op, y] of [[0.36, 0.24, 0.7, 0.006], [0.62, 0.42, 0.4, 0.005], [0.95, 0.66, 0.18, 0.004]]) {
    const m = ditherMesh(new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2).scale(rx, 1, rz).translate(0, y, 0.02), op);
    pool.add(m);
  }
  g.add(pool);
  g.userData.face = core; g.userData.hasEyes = false;
  const baseHead = G.headY;
  g.userData.setGrowth = k => {
    k = Math.max(0, Math.min(1, k || 0));
    const a = SHADOW_LEAN * k, sy = 1 + SHADOW_TALL * k;
    body.scale.set(1 + 0.35 * k, sy, 0.08 + 0.03 * k);
    body.rotation.x = -a;                  // 위가 앞(-z)으로 숙음 (+x 회전은 뒤로 젖혀져 벽에 묻혔음)
    pool.scale.set(1 + 0.7 * k, 1, 1 + 1.1 * k); pool.position.z = -0.35 * k; // 웅덩이는 숙는 쪽(앞)으로 번짐
    g.userData.growth = k;
    g.userData.headY = baseHead * sy * Math.cos(a);
    g.userData.headFwd = baseHead * sy * Math.sin(a); // 참고: 머리가 발 위치보다 앞(보는 사람 쪽)으로 나온 거리
  };
  g.userData.setGrowth(0);
  g.userData.height = baseHead + 0.12;
  g.traverse(c => { if (c.isMesh) { c.castShadow = false; c.receiveShadow = false; } }); // 그림자는 그림자를 드리우지 않음
  return g;
}

// 정해지기 전의 어두운 덩어리. opts.height(기본 1.5), opts.seated
function blob(opts = {}) {
  const g = new THREE.Group(); g.name = 'blob';
  const H = opts.height || (opts.seated ? 1.15 : 1.5);
  let s = opts.seed || 3; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const lumps = opts.seated ? [[0, 0.3, 0.05, 0.42], [0.1, 0.62, 0.1, 0.3], [-0.06, 0.86, 0.12, 0.24], [0.02, 1.02, 0.06, 0.15]] : [[0, 0.34, 0, 0.38], [0.09, 0.72, 0.03, 0.29], [-0.1, 0.62, 0.06, 0.24], [-0.03, 1.05, 0.0, 0.25], [0.04, 1.34, 0.02, 0.16]];
  const geos = lumps.map(([x, y, z, rad]) => {
    const ge = new THREE.IcosahedronGeometry(rad, 1), p = ge.attributes.position;
    const jit = new Map();
    for (let i = 0; i < p.count; i++) {
      const key = p.getX(i).toFixed(3) + ',' + p.getY(i).toFixed(3) + ',' + p.getZ(i).toFixed(3);
      if (!jit.has(key)) jit.set(key, 0.82 + r() * 0.36);
      const k = jit.get(key);
      p.setXYZ(i, p.getX(i) * k * 1.05, p.getY(i) * k * 0.95, p.getZ(i) * k);
    }
    ge.computeVertexNormals();
    return ge.translate(x, y * H / 1.5, z);
  });
  const geo = merge(geos);
  const core = new THREE.Mesh(geo, phong('blobCore', () => new THREE.MeshPhongMaterial({ map: tex('blob'), color: 0x8a8a90, shininess: 0, specular: 0x000000, flatShading: true })));
  const rim = new THREE.Mesh(geo, FUZZDARK()); rim.scale.set(1.12, 1.06, 1.12);
  g.add(core, rim);
  g.userData.headY = H * 0.55;
  g.userData.height = H;
  shadeAll(g);
  return g;
}

function extinguisher() {
  const g = new THREE.Group(); g.name = 'extinguisher';
  const red = texM('extBody'), dark = plainM(0x1d1d1f), metal = plainM(0x8c8e8b);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.42, 10, 1).translate(0, 0.23, 0), [red, plainM(0xa8231d), plainM(0x5a1410)]);
  body.rotation.y = Math.PI * 0.5; // 라벨이 앞(-z)으로
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1).translate(0, 0.44, 0), plainM(0xa8231d));
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.025, 10).translate(0, 0.0125, 0), dark);
  const valve = new THREE.Mesh(merge([boxAt(V(0, 0.5, 0), 0.035, 0.06, 0.035), boxAt(V(0, 0.545, -0.03), 0.03, 0.015, 0.12, 0.25), boxAt(V(0, 0.52, -0.035), 0.025, 0.012, 0.1, -0.1)]), metal);
  const hose = new THREE.Mesh(merge([limb(V(0.02, 0.5, 0.01), V(0.09, 0.45, 0.02), 0.012, 0.012, 5), limb(V(0.09, 0.45, 0.02), V(0.095, 0.2, 0.02), 0.012, 0.012, 5), limb(V(0.095, 0.2, 0.02), V(0.09, 0.12, 0.0), 0.016, 0.014, 5)]), dark);
  g.add(body, dome, base, valve, hose);
  g.userData.headY = 0.35; g.userData.height = 0.56;
  shadeAll(g);
  return g;
}

// ─────────────────────────────────────────────
// MakeHuman 기반 사람 (vendor/makehuman/figures.glb: 만드는 법은 vendor/makehuman/tools/build_figs.py 머리말)
// 체형 4개(man·senior·woman·guest), 뼈 21개. 뼈의 쉼 자세는 회전 없음(축이 몸 축과 같음):
//   x 회전 + = 팔다리가 앞(-z)으로 / 몸통·고개가 뒤로 젖혀짐(숙임은 -), z 회전 + = 몸의 왼쪽(-x)으로 기울어짐.
//   '.L' = 인물의 왼쪽(-x). 팔을 벌리면 L은 z -, R은 z +.
const RIG_PARENT = { hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck' };
for (const s of ['L', 'R']) Object.assign(RIG_PARENT, { ['shoulder.' + s]: 'chest', ['upperarm.' + s]: 'shoulder.' + s, ['forearm.' + s]: 'upperarm.' + s, ['hand.' + s]: 'forearm.' + s, ['fingers.' + s]: 'hand.' + s, ['thigh.' + s]: 'hips', ['shin.' + s]: 'thigh.' + s, ['foot.' + s]: 'shin.' + s });
const KIND_VARIANT = { senior: 'senior', drunk: 'man', passenger: 'man', seated: 'man', faceless: 'woman', guest: 'guest' };
let ASSETS = null, loading = null, lateLock = false;   // lateLock: 시간 초과로 대체 모델로 정함(이 페이지에서는 끝까지 절차적 모델 — 판 중간에 인물이 섞이지 않게)
// 게임 시작 전에 한 번 await. 실패해도 throw하지 않음(false → 절차적 모델).
// opts.timeoutMs: 그 시간 안에 못 오면 false로 resolve하고 대체 모델로 정함. 늦게 도착한 모델은 버린다(이번 판에 안 씀).
export function loadFigureAssets(url, opts = {}) {
  if (ASSETS) return Promise.resolve(true);
  if (lateLock) return Promise.resolve(false);
  if (!loading) loading = (async () => {
    try {
      const { GLTFLoader } = await import('../vendor/jsm/loaders/GLTFLoader.js');
      const gltf = await new GLTFLoader().loadAsync(url || new URL('../vendor/makehuman/figures.glb', import.meta.url).href);
      if (lateLock) { console.info('[props] 인물 모델이 시간 초과 뒤에 도착 — 이번 판에는 쓰지 않음'); return false; }
      const out = {};
      gltf.scene.traverse(o => { if (o.isSkinnedMesh && o.userData && o.userData.bones) out[o.name] = prepVariant(o); });
      for (const k of new Set(Object.values(KIND_VARIANT))) if (!out[k]) throw new Error('figures.glb에 체형 ' + k + ' 없음');
      ASSETS = out;
      return true;
    } catch (e) {
      console.warn('[props] 인물 모델(figures.glb)을 못 불러와 절차적 모델로 대체:', (e && e.message) || e);
      loading = null;
      return false;
    }
  })();
  const ms = Number(opts && opts.timeoutMs);
  if (!(ms > 0)) return loading;
  const job = loading;
  return new Promise(res => {
    const timer = setTimeout(() => {
      if (ASSETS) return res(true);
      lateLock = true;
      console.warn('[props] 인물 모델 ' + ms + 'ms 안에 안 옴 — 절차적 모델로 시작(늦게 와도 안 씀)');
      res(false);
    }, ms);
    job.then(ok => { clearTimeout(timer); res(!!ok && !!ASSETS); }, () => { clearTimeout(timer); res(false); });
  });
}
function prepVariant(o) {
  const meta = o.userData, geo = o.geometry, P = meta.pivots, hd = meta.head;
  const inverses = meta.bones.map(n => new THREE.Matrix4().makeTranslation(-P[n][0], -P[n][1], -P[n][2]));
  const uvOf = p => ({ u: 0.5 + Math.atan2(p[0], -(p[2] - hd.zc)) / (Math.PI * 2), v: (p[1] - hd.collar) / (hd.crown - hd.collar) });
  meta.eyes = [uvOf(meta.eyeL), uvOf(meta.eyeR)];
  const v3 = a => new THREE.Vector3(a[0], a[1], a[2]);
  // 쉼 자세에서 뼈 방향(팔 IK용)과 머리 판정점(두 눈 높이, 머리 가운데 깊이)의 머리뼈 기준 위치
  const dir = {};
  for (const s of ['L', 'R']) {
    dir['upperarm.' + s] = v3(P['forearm.' + s]).sub(v3(P['upperarm.' + s]));
    dir['forearm.' + s] = v3(P['hand.' + s]).sub(v3(P['forearm.' + s]));
    dir['hand.' + s] = v3(s === 'L' ? meta.tipL : meta.tipR).sub(v3(P['hand.' + s]));
  }
  const eyeMid = v3(meta.eyeL).add(v3(meta.eyeR)).multiplyScalar(0.5);
  const headC = new THREE.Vector3(0, eyeMid.y, hd.zc).sub(v3(P.head));
  const forehead = new THREE.Vector3(0, eyeMid.y + 0.04, hd.front + 0.02).sub(v3(P.head));
  geo.userData.shared = true;   // 같은 체형 인물이 모두 씀: 인물 dispose()에서 지우지 않음
  return { geo, meta, inverses, dir, headC, eyeMid, forehead };
}

const _e = new THREE.Euler(), _qa = new THREE.Quaternion();
function makeRig(V, mat) {
  const bones = {}, list = [];
  for (const n of V.meta.bones) {
    const b = new THREE.Bone(); b.name = n;
    const p = V.meta.pivots[n], par = RIG_PARENT[n], q = par ? V.meta.pivots[par] : [0, 0, 0];
    b.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    b.userData.rest = b.position.clone();
    if (par) bones[par].add(b);
    bones[n] = b; list.push(b);
  }
  const mesh = new THREE.SkinnedMesh(V.geo, mat);
  mesh.name = 'body';
  mesh.add(bones.hips);
  mesh.bind(new THREE.Skeleton(list, V.inverses.map(m => m.clone())), new THREE.Matrix4());
  return { mesh, bones, V, M: V.meta };
}
function resetRig(R) { for (const n in R.bones) { const b = R.bones[n]; b.quaternion.identity(); b.position.copy(b.userData.rest); b.scale.set(1, 1, 1); } }
function rot(R, n, x = 0, y = 0, z = 0) { R.bones[n].quaternion.setFromEuler(_e.set(x, y, z, 'XYZ')); }
// 몸(메시) 기준 회전·위치
function mq(b) { return b.parent && b.parent.isBone ? mq(b.parent).multiply(b.quaternion) : b.quaternion.clone(); }
function mp(b) { if (!(b.parent && b.parent.isBone)) return b.position.clone(); return b.position.clone().multiply(b.parent.scale).applyQuaternion(mq(b.parent)).add(mp(b.parent)); }
// 뼈를 몸 기준 방향 target으로 (쉼 방향 rest에서 최소 회전)
// (부모가 이미 돌려 놓은 방향에서 최소 회전: 손바닥 방향 같은 비틀림이 부모를 따라감)
function aim(R, n, rest, target) {
  const b = R.bones[n], pq = b.parent && b.parent.isBone ? mq(b.parent) : new THREE.Quaternion();
  const cur = rest.clone().applyQuaternion(pq).normalize();
  _qa.setFromUnitVectors(cur, target.clone().normalize());
  b.quaternion.copy(pq.clone().invert().multiply(_qa).multiply(pq));
}
// 두 마디 IK: 손목을 target(몸 기준)으로, 팔꿈치는 pole 쪽, 손끝은 handDir로
function armIK(R, s, target, pole, handDir) {
  const D = R.V.dir, up = 'upperarm.' + s, fo = 'forearm.' + s;
  const S = mp(R.bones[up]);
  const a = D[up].length() * R.bones[up].scale.y, b = D[fo].length();
  const d = target.clone().sub(S); const L = Math.min(a + b - 1e-3, Math.max(Math.abs(a - b) + 1e-3, d.length()));
  const dir = d.normalize();
  const ca = (a * a + L * L - b * b) / (2 * a * L), sa = Math.sqrt(Math.max(0, 1 - ca * ca));
  const pp = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  const E = S.clone().addScaledVector(dir, a * ca).addScaledVector(pp, a * sa);
  aim(R, up, D[up], E.clone().sub(S));
  aim(R, fo, D[fo], S.clone().addScaledVector(dir, L).sub(E));
  if (handDir) aim(R, 'hand.' + s, D['hand.' + s], handDir);
}
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
// 스킨이 적용된 정점으로 상자(몸 기준). 자세를 바꾼 뒤 바닥·유리에 맞출 때
function skinnedBox(R) {
  const m = R.mesh; m.updateMatrixWorld(true);
  const pos = m.geometry.attributes.position, box = new THREE.Box3(), w = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) { m.getVertexPosition(i, w); box.expandByPoint(w); }
  return box;
}

// ── 자세 ── (R → 뼈 회전. 몸 기준 미터 단위)
const POSES = {
  // 선임: 지친 어깨, 고개를 숙여 근무모 챙 그늘이 눈을 덮음
  senior(R) {
    rot(R, 'spine', -0.04); rot(R, 'chest', -0.12); rot(R, 'neck', -0.1); rot(R, 'head', -0.34, 0, 0.04);
    rot(R, 'shoulder.L', 0, 0, 0.03); rot(R, 'shoulder.R', 0, 0, -0.03);
    rot(R, 'upperarm.L', 0.08, 0, -0.02); rot(R, 'forearm.L', 0.26); rot(R, 'upperarm.R', 0.04, 0, 0.02); rot(R, 'forearm.R', 0.14);
    rot(R, 'thigh.L', 0.02, 0, -0.02); rot(R, 'thigh.R', -0.02, 0, 0.02);
  },
  // 취객: 한쪽으로 쏠린 몸, 풀린 무릎, 갸웃 숙인 고개, 한 팔은 축 늘어짐
  drunk(R) {
    rot(R, 'hips', 0, 0.12, 0.05);
    rot(R, 'spine', -0.1, 0, -0.06); rot(R, 'chest', -0.12, -0.06, -0.05); rot(R, 'neck', -0.14, 0, 0.04); rot(R, 'head', -0.28, 0.12, 0.2);
    rot(R, 'shoulder.L', 0, 0, 0.05);
    rot(R, 'upperarm.L', 0.12, 0, -0.04); rot(R, 'forearm.L', 0.08);
    rot(R, 'upperarm.R', 0.18, 0, 0.16); rot(R, 'forearm.R', 0.55, 0, 0);
    rot(R, 'thigh.L', 0.14, 0, -0.07); rot(R, 'shin.L', -0.24); rot(R, 'foot.L', 0.1);
    rot(R, 'thigh.R', -0.04, 0, 0.03); rot(R, 'shin.R', -0.06);
  },
  // 달걀귀신 승객: 흐트러짐 없이 똑바로. 사람보다 조금 더 가만히
  faceless(R) {
    rot(R, 'neck', -0.03); rot(R, 'head', 0.03);
    rot(R, 'upperarm.L', 0.02, 0, 0.03); rot(R, 'forearm.L', 0.04); rot(R, 'upperarm.R', 0.02, 0, -0.03); rot(R, 'forearm.R', 0.04);
  },
  passenger(R) {
    rot(R, 'hips', 0, -0.06, -0.03); rot(R, 'spine', -0.03, 0, 0.03); rot(R, 'neck', -0.1); rot(R, 'head', -0.22, -0.1, 0);
    rot(R, 'upperarm.L', 0.05, 0, -0.02); rot(R, 'forearm.L', 0.2); rot(R, 'upperarm.R', 0.1, 0, 0.05); rot(R, 'forearm.R', 0.35);
    rot(R, 'thigh.R', 0.08, 0, 0.03); rot(R, 'shin.R', -0.14); rot(R, 'foot.R', 0.06);
  },
  // 벤치에 앉음: 원점 = 좌판 앞 가장자리(엉덩이는 +z 0.3 뒤), 등이 굽고 고개를 깊이 떨굼, 손은 허벅지 위
  seated(R) {
    const P = R.M.pivots;
    R.bones.hips.position.set(0, 0.56, 0.3);
    rot(R, 'hips', 0.16);
    rot(R, 'spine', -0.3); rot(R, 'chest', -0.18); rot(R, 'neck', -0.2); rot(R, 'head', -0.55, 0, 0.06);
    rot(R, 'thigh.L', 1.4, 0, -0.07); rot(R, 'shin.L', -1.48); rot(R, 'foot.L', -0.06);
    rot(R, 'thigh.R', 1.38, 0, 0.05); rot(R, 'shin.R', -1.44); rot(R, 'foot.R', -0.08);
    R.mesh.updateMatrixWorld(true);
    for (const [s, sx] of [['L', -1], ['R', 1]]) {
      const kn = mp(R.bones['shin.' + s]), hip = mp(R.bones['thigh.' + s]);
      armIK(R, s, hip.clone().lerp(kn, 0.62).add(V3(sx * 0.02, 0.09, 0)), V3(sx * 1, -0.3, 0.6), V3(sx * 0.1, -0.55, -1));
    }
  },
  // 손님: 등 돌림(승강장 끝) — 고개를 앞으로 꺾어 떨군 채, 긴 팔이 늘어짐
  'guest:back'(R) {
    rot(R, 'spine', -0.03); rot(R, 'chest', -0.06); rot(R, 'neck', -0.3); rot(R, 'head', -0.36, 0, 0.05);
    rot(R, 'upperarm.L', 0.02, 0, -0.05); rot(R, 'forearm.L', 0.03); rot(R, 'upperarm.R', 0.03, 0, 0.04); rot(R, 'forearm.R', 0.02);
  },
  // 정면: 작은 머리를 옆으로 꺾고, 무릎 아래까지 오는 팔을 몸에서 조금 떼어 실루엣에서 읽히게
  'guest:facing'(R) {
    rot(R, 'spine', -0.02); rot(R, 'chest', -0.03); rot(R, 'neck', -0.1, 0, -0.08); rot(R, 'head', -0.06, 0.05, 0.34);
    R.bones.head.scale.setScalar(0.88);
    rot(R, 'shoulder.L', 0, 0, 0.04); rot(R, 'shoulder.R', 0, 0, -0.02);
    rot(R, 'upperarm.L', 0.03, 0, -0.11); rot(R, 'forearm.L', 0.05); rot(R, 'upperarm.R', 0.06, 0, 0.1); rot(R, 'forearm.R', 0.02);
  },
  // 유리창: 긴 손바닥 둘을 유리에 펴 대고 이마를 붙임(유리 = 몸 기준 z -0.45 평면, 원점은 창에서 0.45m)
  'guest:glass'(R) {
    rot(R, 'spine', -0.05); rot(R, 'chest', -0.05, 0, -0.03); rot(R, 'neck', -0.16, 0, -0.06); rot(R, 'head', 0.04, 0, -0.1);
    // 이마(머리뼈 기준)를 유리 면으로 삼고, 손목을 그 면 바로 뒤 머리 양옆(머리보다 조금 위)에 둠 → 손바닥과 이마가 같은 유리에 닿음.
    // 팔이 길어 팔꿈치가 어깨보다 한참 아래·바깥으로 꺾임(W자)
    const F = R.V.forehead.clone().applyQuaternion(mq(R.bones.head)).add(mp(R.bones.head));
    for (const [s, sx, dy] of [['L', -1, 0.1], ['R', 1, -0.02]]) armIK(R, s, V3(sx * 0.34, F.y + dy, F.z + 0.03), V3(sx * 0.9, -1, 0.35), V3(sx * 0.2, 1, -0.03));
    R.bones.hips.position.x += 0.06; // 창 가운데 문설주에 머리가 숨지 않게 몸을 조금 오른쪽(인물 기준)으로
  },
};
// 어둑시니(굽기용): 팔을 몸에서 조금 떼고(실루엣에서 팔이 읽히게) 팔은 10% 김, 고개는 살짝 떨굼
POSES.shadow = R => {
  rot(R, 'spine', -0.02); rot(R, 'neck', -0.1); rot(R, 'head', -0.18, 0, 0.07);
  rot(R, 'upperarm.L', 0.04, 0, -0.14); rot(R, 'forearm.L', 0.06); rot(R, 'upperarm.R', 0.03, 0, 0.12); rot(R, 'forearm.R', 0.04);
  R.bones['upperarm.L'].scale.setScalar(1.1); R.bones['upperarm.R'].scale.setScalar(1.1);
};
POSES.guest = POSES['guest:back'];

// 자세 뒤 마무리: 바닥(또는 유리)에 맞추고 판정점·경계구 갱신
function settle(R, g, kind, pose) {
  if (kind !== 'seated') {
    const box = skinnedBox(R);
    R.bones.hips.position.y -= box.min.y;
    if (pose === 'glass') { const b2 = skinnedBox(R); R.bones.hips.position.z += -0.44 - b2.min.z; }
  }
  R.mesh.updateMatrixWorld(true);
  const hq = mq(R.bones.head), hp = mp(R.bones.head);
  const c = R.V.headC.clone().multiply(R.bones.head.scale).applyQuaternion(hq).add(hp);
  g.userData.headY = c.y; g.userData.headFwd = -c.z;
  R.mesh.computeBoundingSphere(); R.mesh.boundingSphere.radius += 0.15;
}
function figMat(kind, V, variant = '') { return phong('fig:' + kind + variant, () => new THREE.MeshPhongMaterial({ map: figureTex(kind, V.meta, variant), shininess: 0, specular: 0x000000 })); }

// 근무모: 머리뼈에 붙임(머리 기준 좌표). 낮은 둥근 정수리 + 깊이 내려온 챙, 챙 밑은 빛을 받아도 검게
function seniorCap(R) {
  const M = R.M, hd = M.head, pv = M.pivots.head, r = hd.halfW * 1.08;
  const cy = hd.crown - 0.066 - pv[1], cz = hd.zc - pv[2] + 0.003;
  const crown = new THREE.SphereGeometry(r, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.86, 1.13).translate(0, cy, cz);
  const band = new THREE.CylinderGeometry(r, r * 1.01, 0.026, 9, 1, true).scale(1, 1, 1.13).translate(0, cy - 0.011, cz);
  const by = cy - 0.02, bz = hd.front - pv[2] - 0.016;
  const brim = boxAt(V(0, by, bz), 0.165, 0.01, 0.085, -0.3);
  const cap = new THREE.Mesh(merge([crown, band, brim]), cloth('#1a1e28', 'plain')); cap.name = 'cap';
  const under = new THREE.Mesh(boxAt(V(0, by - 0.008, bz + 0.004), 0.16, 0.004, 0.075, -0.28), phong('brimUnder', () => new THREE.MeshBasicMaterial({ color: 0x0b0a0a })));
  R.bones.head.add(cap, under);
}
// 달걀귀신: 체형 메시의 입 구멍(입술 사이 틈)으로 머리 안쪽 어둠이 비쳐 손전등 아래 검은 줄(입)로 보였음 →
// 입 바로 뒤 머리 안쪽에 피부색 판을 대어 막음(겉에서는 안 보이고 구멍으로만 보임). 눈자리·입자리가 확실히 비어 보이게(라운드 3)
function mouthPlug(R) {
  const M = R.M, pv = M.pivots.head, ey = (M.eyeL[1] + M.eyeR[1]) / 2;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.03).rotateY(Math.PI), plainM(0xcfc6b8));
  m.position.set(-pv[0], ey - 0.062 - pv[1], M.head.front + 0.032 - pv[2]); m.name = 'mouthPlug';
  R.bones.head.add(m);
}
// 취객 눈: 손전등을 비춰야 읽히는 작은 검은 사각 둘(머리뼈에 붙음) + 젖은 반사광
function eyesOn(R) {
  const M = R.M, pv = M.pivots.head, eyeM = phong('eye', () => new THREE.MeshBasicMaterial({ color: 0x050505 }));
  const eyes = [];
  for (const e of [M.eyeL, M.eyeR]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.009, 0.01), eyeM);
    m.position.set(e[0] * 1.02 - pv[0], e[1] - 0.001 - pv[1], e[2] - 0.0115 - pv[2]); m.name = 'eye';
    R.bones.head.add(m); eyes.push(m);
  }
  R.bones.head.userData.eyes = eyes;
  R.bones.head.userData.glint = addGlints(R.bones.head, eyes, 0.01);
  return eyes;
}
// 선임·취객이 걸어갈 때만 쓰는 아주 단순한 걸음(위치는 game이 옮김). phase 라디안, null이면 원래 자세
function walker(R, g, kind) {
  const base = {};
  for (const n in R.bones) base[n] = R.bones[n].quaternion.clone();
  const hipY = R.bones.hips.position.y;
  const add = (n, x, y = 0, z = 0) => R.bones[n].quaternion.copy(base[n]).multiply(_qa.setFromEuler(_e.set(x, y, z, 'XYZ')));
  return phase => {
    if (phase == null || !isFinite(phase)) { for (const n in base) R.bones[n].quaternion.copy(base[n]); R.bones.hips.position.y = hipY; g.userData.walking = false; return; }
    const s = Math.sin(phase), c = Math.cos(phase), k = kind === 'drunk' ? 0.8 : 1;
    add('thigh.L', 0.36 * s * k); add('thigh.R', -0.36 * s * k);
    add('shin.L', -0.5 * Math.max(0, -c) * k - 0.06); add('shin.R', -0.5 * Math.max(0, c) * k - 0.06);
    add('foot.L', 0.12 * Math.max(0, -s)); add('foot.R', 0.12 * Math.max(0, s));
    add('upperarm.L', -0.22 * s * k); add('upperarm.R', 0.22 * s * k);
    add('forearm.L', 0.12 + 0.1 * Math.max(0, -s)); add('forearm.R', 0.12 + 0.1 * Math.max(0, s));
    add('hips', 0, 0.06 * s, kind === 'drunk' ? 0.05 * Math.sin(phase * 0.5) : 0);
    add('chest', 0, -0.08 * s);
    R.bones.hips.position.y = hipY - 0.018 * Math.abs(c);
    g.userData.walking = true;
  };
}
function mhFigure(kind, opts = {}) {
  const V = ASSETS[KIND_VARIANT[kind]];
  const g = new THREE.Group(); g.name = kind;
  const noEyes = kind === 'drunk' && opts.eyes === false;   // 눈 없는 승객(수칙 3: 눈이 있는 이만 내보냄) — 눈자리가 매끈하게 빔
  const R = makeRig(V, kind === 'guest' ? VOID() : figMat(kind, V, noEyes ? ':noeyes' : ''));
  g.add(R.mesh);
  g.userData.rig = R;
  g.userData.face = R.bones.head;
  g.userData.hasEyes = false;
  g.userData.height = V.meta.height;
  if (kind === 'senior') seniorCap(R);
  if (kind === 'faceless') mouthPlug(R);
  if (kind === 'drunk' && !noEyes) { g.userData.eyes = eyesOn(R); g.userData.hasEyes = true; }
  const apply = pose => {
    resetRig(R);
    (POSES[kind === 'guest' ? 'guest:' + pose : kind] || POSES.faceless)(R);
    settle(R, g, kind, pose);
  };
  if (kind === 'guest') {
    g.userData.pose = 'back';
    g.userData.setPose = pose => { if (!POSES['guest:' + pose]) pose = 'back'; apply(pose); g.userData.pose = pose; };
    g.userData.setPose('back');
    g.userData.height = 1.9;
  } else {
    apply(null);
    if (kind !== 'seated') g.userData.setWalk = walker(R, g, kind);
  }
  g.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = kind !== 'guest'; } });
  return g;
}

const MAKERS = { senior, drunk, faceless, guest, extinguisher, blob, seated, shadow, passenger };
export const FIGURE_KINDS = Object.keys(MAKERS);
export function makeFigure(kind, opts = {}) {
  const mk = MAKERS[kind];
  if (!mk) throw new Error('makeFigure: 모르는 종류 ' + kind);
  let o = null;
  if (ASSETS && KIND_VARIANT[kind] && !opts.procedural) {
    try { o = mhFigure(kind, opts); } catch (e) { console.error('[props] ' + kind + ' (MakeHuman) 실패, 절차적 모델로', e); o = null; }
  }
  if (!o) o = mk(opts);
  o.userData.kind = kind;
  if (o.userData.hasEyes == null) o.userData.hasEyes = false;
  o.userData.dispose = () => disposeFigure(o);
  return o;
}
// 이 인물만의 자원만 해제: 스켈레톤(뼈 텍스처), 이 인물을 위해 만든 지오메트리(모자·눈·절차적 몸), userData.own 재질.
// 공용(체형 지오메트리·베이크한 그림자·캐시한 재질/텍스처)은 절대 안 지움. 두 번 불러도 안전.
function disposeFigure(o) {
  o.traverse(c => {
    if (c.isSkinnedMesh && c.skeleton) c.skeleton.dispose();
    if (c.geometry && !(c.geometry.userData && c.geometry.userData.shared)) c.geometry.dispose();
    for (const m of Array.isArray(c.material) ? c.material : [c.material]) if (m && m.userData && m.userData.own) m.dispose();
  });
}
