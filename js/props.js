// 인수인계 / Unclaimed — 인물과 '정해지는' 물건 (World 담당)
// makeFigure(kind, opts?) → THREE.Group. 발이 y=0, 앞이 -z. userData.kind = kind, userData.headY = 판정점 높이.
// 뼈대 없음: 관절 '점'을 자세별로 정하고 그 사이를 저폴리 원기둥으로 잇는다. 사람 300~800폴리곤.
// 괴물 원칙: 사람과 거의 같지만 비율이 틀림, 얼굴은 끝까지 흐림, 만화 기호 없음.
import * as THREE from 'three';
import { clothTex, faceTex, tex } from './textures.js';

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
    mats: { top: cloth('#262c3a', 'plain'), bottom: cloth('#222428', 'plain'), skin: plainM(0x67544a), shoes: plainM(0x151515), head: faceM('senior') },
    extra(J, d, parts) {
      // 낡은 반사 조끼(오래 입어 누렇게 바랜 쑥색, 회색 반사띠) — 형광색 장난감 느낌 없게
      const v = limb(J.pel.clone().add(V(0, 0.08, 0)), J.chest.clone().add(V(0, -0.02, 0)), d.waistR + 0.018, d.chestR + 0.012, 8, d.depth + 0.04);
      // 근무복 깃(목을 덮음: 가까이서 손전등에 목이 하얗게 뜨지 않게)
      const collar = limb(J.chest.clone().add(V(0, -0.01, 0)), J.neckTop.clone().add(V(0, -0.025, 0)), 0.068, 0.058, 8, 0.95);
      parts.more = [[cloth('#525834', 'vest'), [v]], [cloth('#262c3a', 'plain'), [collar]]];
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
function drunk() {
  const g = person('drunk', {
    dims: { hipY: 0.9 },
    pose: { lean: 0.16, side: 0.05, sag: 0.02, knee: 0.05, headFwd: 0.06, headRx: 0.38, headRz: 0.12, arms: [{ rx: 0.02, rz: 0.12, eb: 0.05 }, { rx: 0.25, rz: 0.1, eb: 0.55 }] },
    mats: { top: cloth('#45454a', 'plain'), bottom: cloth('#2c2d33', 'plain'), skin: plainM(0x7e6457), shoes: plainM(0x1a1612), head: faceM('drunk') },
    extra(J, d, parts) {
      // 풀어헤친 셔츠 + 넥타이(가슴 앞판), 코트 자락. 셔츠는 하루 입어 누렇게 탁함(빛을 받아도 하얗게 튀지 않게)
      const shirt = boxAt(J.chest.clone().lerp(J.pel, 0.45).add(V(0, 0, -d.chestR * d.depth * 0.93)), 0.13, 0.36, 0.02, 0.16);
      const skirt = limb(J.pel.clone().add(V(0, 0.04, 0)), J.pel.clone().add(V(0.01, -0.3, -0.03)), d.waistR + 0.02, d.waistR + 0.045, 8, 0.66);
      parts.more = [[cloth('#9a9586', 'shirt'), [shirt]], [cloth('#45454a', 'coat'), [skirt]]];
    },
    hasEyes: true,
    onHead(h, d) { // 눈: 손전등을 비춰야 보이는 작은 검은 사각 둘
      const eyeM = phong('eye', () => new THREE.MeshBasicMaterial({ color: 0x050505 }));
      const eyes = [];
      for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.013, 0.012), eyeM); e.position.set(s * 0.034, 0.012, -d.headR * 1.02); e.name = 'eye'; h.add(e); eyes.push(e); }
      h.userData.eyes = eyes;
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
// 앞뒤로 거의 납작하고(종이 한 장), 낮은 빛에 던져진 그림자처럼 위가 넓고, 테두리가 반투명 껍질 두 겹으로 번져(반그림자) 윤곽이 확실하지 않다.
// 그림자라서 손전등 그림자를 드리우지 않는다. setGrowth(0..1)로 길게 늘어나며 위가 앞(-z, 보는 사람 쪽)으로 숙어 천장을 타고 넘어온다.
const SHADOW_LEAN = 0.65, SHADOW_TALL = 0.8;
function inflate(geo, off) { // 법선 방향으로 부풀린 껍질(균일 확대와 달리 팔·머리가 바깥으로 밀려나지 않음)
  const g = geo.clone(), p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * off, p.getY(i) + n.getY(i) * off, p.getZ(i) + n.getZ(i) * off);
  g.computeBoundingSphere();
  return g;
}
const HALO = op => phong('halo:' + op, () => new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide }));
function shadow() {
  const g = new THREE.Group(); g.name = 'shadow';
  const d = Object.assign({}, ADULT, { upper: 0.33, fore: 0.32, hand: 0.22, shW: 0.21, headR: 0.11, thigh: 0.45, shin: 0.43, hipY: 0.95 });
  const J = standJoints(d, { lean: 0.05, headRx: 0.2, headFwd: 0.04, arms: [{ rx: 0.05, rz: 0.13, eb: 0.05 }, { rx: 0.05, rz: 0.11, eb: 0.05 }] });
  const P = bodyGeo(J, d, { handW: 0.06 });
  // 신발 없음: 다리가 바닥 웅덩이로 번져 들어감. 머리는 세로로 조금 늘어남
  const geo = merge([...P.top, ...P.bottom, ...P.skin, new THREE.SphereGeometry(d.headR, 8, 6).scale(1, 1.32, 1.1).translate(J.head.x, J.head.y + 0.015, J.head.z)]);
  // 낮은 빛에 벽으로 던져진 그림자처럼 위로 갈수록 넓어짐(사다리꼴): 발은 사람 폭, 어깨 위는 1.35배(머리는 더 넓히지 않음 — 모자처럼 보임)
  const keystone = ge => { const p = ge.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 + 0.35 * Math.min(1.45, Math.max(0, p.getY(i))) / 1.45)); ge.computeBoundingSphere(); return ge; };
  const body = new THREE.Group(); body.name = 'shadowBody';
  const core = new THREE.Mesh(keystone(geo.clone()), VOID()); core.name = 'face';
  // 테두리 번짐(반그림자): 안쪽 껍질(진함) + 바깥 껍질(옅음). 납작해서 앞뒤 면이 겹쳐 실제로는 약 .75 / .45. 전체 폭은 이전 rim 1.09배 → 약 1.3배
  const rim = new THREE.Mesh(keystone(inflate(geo, 0.06)), HALO(0.5)); rim.name = 'rim';
  const rim2 = new THREE.Mesh(keystone(inflate(geo, 0.16)), HALO(0.26)); rim2.name = 'rim2';
  rim.renderOrder = 1; rim2.renderOrder = 2;
  rim.position.set(0.03, -0.025, 0); rim2.position.set(-0.05, 0.04, 0); // 껍질끼리 조금씩 어긋남: 동심원 고리가 아니라 여러 형광등에 겹쳐 던져진 번짐
  body.add(core, rim, rim2);
  body.scale.z = 0.08;
  g.add(body);
  // 발밑 웅덩이: 바닥에 번진 어둠(몸과 따로, 숙지 않음). 자랄수록 넓어짐
  const pool = new THREE.Group(); pool.name = 'shadowPool';
  for (const [rx, rz, op, y] of [[0.36, 0.24, 0.62, 0.006], [0.62, 0.42, 0.34, 0.005], [0.95, 0.66, 0.16, 0.004]]) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2).scale(rx, 1, rz).translate(0, y, 0.02), HALO(op));
    m.renderOrder = 1; pool.add(m);
  }
  g.add(pool);
  g.userData.face = core; g.userData.hasEyes = false;
  const baseHead = J.head.y;
  g.userData.setGrowth = k => {
    k = Math.max(0, Math.min(1, k || 0));
    const a = SHADOW_LEAN * k, sy = 1 + SHADOW_TALL * k;
    body.scale.set(1 + 0.35 * k, sy, 0.08 + 0.03 * k);
    body.rotation.x = -a;                  // 위가 앞(-z)으로 숙음 (+x 회전은 뒤로 젖혀져 벽에 묻혔음)
    pool.scale.set(1 + 0.7 * k, 1, 1 + 1.1 * k); pool.position.z = -0.35 * k; // 웅덩이는 숙는 쪽(앞)으로 번짐
    g.userData.growth = k;
    g.userData.headY = baseHead * sy * Math.cos(a);
    g.userData.headFwd = baseHead * sy * Math.sin(a); // 참고: 머리가 발 위치보다 앞(보는 쪽)으로 나온 거리
  };
  g.userData.setGrowth(0);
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

const MAKERS = { senior, drunk, faceless, guest, extinguisher, blob, seated, shadow, passenger };
export const FIGURE_KINDS = Object.keys(MAKERS);
export function makeFigure(kind, opts = {}) {
  const mk = MAKERS[kind];
  if (!mk) throw new Error('makeFigure: 모르는 종류 ' + kind);
  const o = mk(opts);
  o.userData.kind = kind;
  if (o.userData.hasEyes == null) o.userData.hasEyes = false;
  return o;
}
