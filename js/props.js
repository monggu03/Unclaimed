// 인수인계 / Unclaimed — 인물과 '정해지는' 물건 (World 담당)
// makeFigure(kind, opts?) → THREE.Group. 발이 y=0, 앞이 -z. userData.kind = kind, userData.headY = 판정점 높이.
// 사람(senior·drunk·faceless·passenger·seated·guest)은 MakeHuman(CC0) 기본 메시를 줄인 스킨 메시(vendor/makehuman/figures.glb)에
//   뼈 회전으로 '정지 자세'를 잡아 쓴다. 게임 시작 전에 await loadFigureAssets() (main.js, tests). 못 불러오면 아래 절차적 모델(뼈대 없음,
//   관절 점 사이를 저폴리 원기둥으로 이음)로 대체. shadow·blob·extinguisher는 절차적 모델 그대로.
// 괴물 원칙: 사람과 거의 같지만 비율이 틀림, 얼굴은 끝까지 흐림, 만화 기호 없음.
// 2장 「회송」(파일 아래쪽 '2장' 절): senior.setPose('seated'|'stand'), guest.setPose('stoop'), seated { faceless, cap:'1985', seat:'train' },
//   crew(반사 속 지우: place·setLamp), crowdSeated({ count, positions, capIndex }), lostItem({ type:'umbrella' }), phone(setLit).
//   faceless({ build:'man' }) = 얼굴 없는 남자(안골 문간의 남자: 짧은 머리, 감색 작업 점퍼, 달걀 얼굴). seated { faceless, build:'man' }도 같은 사람이 앉은 것.
//   모든 인물: userData.setLayer(n)(반사 전용 = MIRROR_LAYER 3), userData.dispose().
// 「막차 이후」(hunt, 파일 아래쪽 'hunt' 절): makeFigure('it') = '그것'(손님 몸·매끈한 얼굴, setWalk·setRun·setListen·setSheen·headAt, 모델/대체 모두 뼈대),
//   makeItem(kind, opts) = 작은 물건(fuse·key·card·can·bottle·note·scrap, 원점 = 놓인 면), ITEM_KINDS.
// 「막차 이후」 방탈출(escape, 파일 아래쪽 'escape' 절): makeFigure('mannequin', { covered, seed }) · makeFigure('it', { covered: true, seed })(setBreath·uncover) ·
//   makeFigure('coat', { stand, hat })(fall) · makeItem('trackKey'|'log') · breathLevel(phase)·BREATH_PHASE(천 숨 곡선 — audio itSleepBreath phase()와 같은 약속).
import * as THREE from 'three';
import { clothTex, faceTex, tex, figureTex } from './textures.js';
import { EYE } from './const.js';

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
// a→b 원기둥(반지름 ra→rb). depth: 몸 앞뒤 납작함, hs: 길이 방향 마디 수(굽는 스킨 메시용, 기본 1)
function limb(a, b, ra, rb, seg = 6, depth = 1, hs = 1) {
  const d = b.clone().sub(a), len = d.length();
  const g = new THREE.CylinderGeometry(rb, ra, len, seg, hs);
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
  const g = person('senior', {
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
    onHead: procSeniorCap,
  });
  // 2장: setPose('seated') — 좌석(0.42m)에 앉은 같은 사람(처음 부를 때 만듦)
  procSeatPose(g, () => seatedProc2({ mode: 'train', senior: true }));
  return g;
}
// 근무모(천 모자): 머리를 감싸는 낮은 둥근 정수리 + 크고 깊게 내려온 챙. 머리 숙임과 합쳐 눈까지 가림
function procSeniorCap(h, d) {
  const crown = new THREE.SphereGeometry(d.headR * 1.05, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.84, 1.08).translate(0, d.headR * 0.27, 0.004);
  const band = new THREE.CylinderGeometry(d.headR * 1.05, d.headR * 1.05, 0.035, 8, 1, true).scale(1, 1, 1.08).translate(0, d.headR * 0.27, 0.004);
  const brim = boxAt(V(0, d.headR * 0.24, -d.headR * 1.3), 0.16, 0.01, 0.085, -0.24);
  h.add(new THREE.Mesh(merge([crown, band, brim]), cloth('#171b24', 'plain')));
  const under = boxAt(V(0, d.headR * 0.24 - 0.007, -d.headR * 1.28), 0.15, 0.004, 0.08, -0.24); // 챙 밑(빛을 받아도 검게)
  h.add(new THREE.Mesh(under, phong('brimUnder', () => new THREE.MeshBasicMaterial({ color: 0x0b0a0a }))));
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
// 얼굴 없는 남자(2장 안골의 남자): 달걀귀신과 같은 매끈한 머리, 남자 체형(어깨 넓음), 허리까지 오는 작업 점퍼 — 긴 코트 자락 없음
const FACELESS_MAN = { top: '#33373d', bottom: '#25262a', skin: 0xb8ae9f, shoe: 0x141414 };
function faceless(opts = {}) {
  if (opts.build === 'man') {
    const g = person('faceless', {
      dims: { hipY: 0.91, torso: 0.5, shW: 0.2, chestR: 0.2, waistR: 0.17 },
      pose: { headRx: 0.02, arms: [{ rx: 0.0, rz: 0.06, eb: 0.05 }, { rx: 0.0, rz: 0.06, eb: 0.05 }] },
      mats: { top: cloth(FACELESS_MAN.top, 'plain'), bottom: cloth(FACELESS_MAN.bottom, 'plain'), skin: plainM(FACELESS_MAN.skin), shoes: plainM(FACELESS_MAN.shoe), head: faceM('egg') },
      headOpt: { ws: 10, hs: 8, sx: 0.92, sy: 1.25, sz: 1.0 },
      extra(J, d, parts) { // 점퍼 자락(허리 조금 아래까지) + 세운 깃
        const hem = limb(J.pel.clone().add(V(0, 0.1, 0)), J.pel.clone().add(V(0, -0.08, 0.005)), d.waistR + 0.02, d.waistR + 0.03, 8, d.depth + 0.03);
        const collar = limb(J.chest.clone().add(V(0, -0.01, 0)), J.neckTop.clone().add(V(0, -0.03, 0)), 0.075, 0.064, 8, 0.95);
        parts.more = [[cloth(FACELESS_MAN.top, 'plain'), [hem, collar]]];
      },
    });
    g.userData.build = 'man';
    return g;
  }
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
function seated(opts = {}) {
  const s2 = seat2Opts(opts);
  if (s2) return seatedProc2(s2);   // 2장 옵션(faceless·cap·seat) — 아래 1장 벤치 모델은 그대로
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
  // 2장: setPose('train' | 'floor' | 'bench') — 처음 부를 때 만듦(1장 벤치 몸은 그대로)
  procPoseSet(g, 'bench', { train: () => seatedProc2({ mode: 'train' }), floor: floorProc });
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
    if (pose === 'stoop' && !bodies.stoop) { // 2장: 처음 부를 때만 만듦(1장 손님은 그대로)
      const J = guestStoopJoints(), P = bodyGeo(J, d, { handW: 0.045, footFwd: -0.08 });
      const m = new THREE.Mesh(merge([...P.top, ...P.bottom, ...P.skin, ...P.shoes]), mat);
      m.name = 'body:stoop'; m.visible = false; m.userData.J = J; m.userData.headK = GUEST_SMALL.headR / GUEST.headR;
      adoptLayer(g, m); g.add(m); bodies.stoop = m;
    }
    if (!bodies[pose]) pose = 'back';
    for (const k in bodies) bodies[k].visible = k === pose;
    const J = bodies[pose].userData.J;
    head.position.copy(J.head); head.rotation.set(-J.headRx, J.headRy, J.headRz, 'YXZ');
    head.scale.setScalar(bodies[pose].userData.headK);
    g.userData.pose = pose; g.userData.headY = J.head.y;
    if (pose === 'stoop') { g.userData.headFwd = -J.head.z; g.userData.headSide = J.head.x; }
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
const KIND_VARIANT = { senior: 'senior', drunk: 'man', passenger: 'man', seated: 'man', faceless: 'woman', guest: 'guest', crew: 'man', it: 'guest', mannequin: 'man' };   // crew는 man에서 깎아 만든 체형(crewVariant), it은 guest 얼굴을 평활(itVariantMH)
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
  if (kind === 'crew') return mhCrew(opts);
  if (kind === 'it') return itFigure(itVariantMH(), opts);   // 「막차 이후」 '그것' (아래 hunt 절)
  if (kind === 'mannequin') return mannequinMH(opts);          // escape: 마네킹(아래 escape 절)
  if (kind === 'seated') { const s2 = seat2Opts(opts); if (s2) return mhSeated2(s2); }
  const man = kind === 'faceless' && opts.build === 'man';   // 2장 안골의 남자: 달걀 얼굴 남자 체형(박만수와 같은 몸) + 작업 점퍼
  const V = man ? eggManVariant() : ASSETS[KIND_VARIANT[kind]];
  const g = new THREE.Group(); g.name = kind;
  const noEyes = kind === 'drunk' && opts.eyes === false;   // 눈 없는 승객(수칙 3: 눈이 있는 이만 내보냄) — 눈자리가 매끈하게 빔
  const R = makeRig(V, kind === 'guest' ? VOID() : figMat(man ? 'facelessMan' : kind, V, noEyes ? ':noeyes' : ''));
  if (man) g.userData.build = 'man';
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
    g.userData.setPose = pose => {
      if (pose === 'stoop') { applyStoop(R, g); g.userData.pose = 'stoop'; return; }   // 2장: 어깨 너머로 숙임
      if (!POSES['guest:' + pose]) pose = 'back'; apply(pose); g.userData.pose = pose;
      if ('headSide' in g.userData) delete g.userData.headSide;
    };
    g.userData.setPose('back');
    g.userData.height = 1.9;
  } else {
    apply(null);
    if (kind !== 'seated') g.userData.setWalk = walker(R, g, kind);
  }
  if (kind === 'seated') { // 2장: setPose('bench'(1장 벤치, 처음 모양) | 'train'(2장 좌석, 원점 = 좌석 한가운데 바닥) | 'floor'(통로 바닥에 주저앉음))
    g.userData.pose = 'bench';
    g.userData.setPose = pose => {
      resetRig(R);
      if (pose === 'train') { sitOn(R, SIT.slump); g.userData.seat = 'train'; }
      else if (pose === 'floor') { floorSit(R); g.userData.seat = 'floor'; }
      else { pose = 'bench'; POSES.seated(R); delete g.userData.seat; }
      settle(R, g, 'seated', null);
      g.userData.height = pose === 'bench' ? V.meta.height : g.userData.headY + 0.14;
      g.userData.pose = pose;
    };
  }
  if (kind === 'senior') { // 2장: setPose('seated' | 'stand') — 좌석(0.42m, 원점 = 좌석 한가운데 바닥)에 앉은 아버지
    g.userData.pose = 'stand';
    g.userData.setPose = pose => {
      if (pose === 'seated') {
        resetRig(R); sitOn(R, SIT.senior); settle(R, g, 'seated', null);
        g.userData.setWalk = () => {}; g.userData.walking = false; g.userData.seat = 'train';
        g.userData.height = g.userData.headY + 0.16;
      } else {
        pose = 'stand'; apply(null); g.userData.setWalk = walker(R, g, kind); delete g.userData.seat;
        g.userData.height = V.meta.height;
      }
      g.userData.pose = pose;
    };
  }
  g.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = kind !== 'guest'; } });
  return g;
}

// ═════════════════════════════════════════════════════════════
// 2장 「회송」 — 새 자세·옵션·kind (1장 인물·자세는 위 그대로)
//   senior.setPose('seated') · guest.setPose('stoop') · seated { faceless, cap:'1985', seat } ·
//   crew(반사 속 지우) · crowdSeated(창 속 '만석') · lostItem({ type:'umbrella' }) · phone(폴더폰)
// 좌석 원점(seat 'train' — 2장 앵커 fatherBoard·fatherC1·seatBlob*와 같음): 좌석 한가운데의 바닥, 앞 -z.
//   좌판 윗면 0.42m(TRAIN.seat.h), 엉덩이 뒤끝은 +z 0.21(등받이 쪽). 남쪽 좌석(북쪽을 봄)은 rotation.y = π, 북쪽 좌석은 0.
// ═════════════════════════════════════════════════════════════
export const MIRROR_LAYER = 3;
const SEAT = { train: { h: 0.42, back: 0.21, cz: 0 }, bench: { h: 0.46, back: 0.21, cz: 0.31 } };   // bench = 1장 벤치(원점 = 좌판 앞 가장자리 바깥)
// seated 옵션 → 2장 모드. 새 옵션이 없으면 null(1장 벤치 모델 그대로)
function seat2Opts(o) {
  if (!o || !(o.faceless || o.cap || o.seat === 'train')) return null;
  return { mode: o.seat === 'bench' ? 'bench' : 'train', faceless: !!o.faceless, cap: o.cap ? '1985' : null, build: o.faceless && !o.cap && o.build === 'man' ? 'man' : null };
}

// ── 2장 인물 아틀라스(figures.glb 64×64 칸 배치) — textures.js figureTex와 같은 찍기, props 안에서만 씀(공용 캐시, 지우지 않음) ──
const _atlas = new Map();
const hex3 = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const css = (h, k = 1) => { const c = hex3(h).map(v => Math.max(0, Math.min(255, Math.round(v * k)))); return `rgb(${c[0]},${c[1]},${c[2]})`; };
const STYLE2 = {
  // 반사 속 지우: 선임과 같은 근무복(조끼 없음) — 감색 점퍼, 하늘빛 셔츠 깃, 명찰 한 점. 머리는 모자 밑 짧은 뒷머리(길이로 성별이 읽히지 않게), 얼굴은 챙 그늘뿐
  // (반사는 더하기 블렌딩이라 옷이 너무 검으면 손님(완전 검정)과 한 덩어리가 됨 → 선임보다 반 톤 밝은 감색)
  crew: { top: '#343c50', bottom: '#2a2d36', shoe: '#121212', skin: '#7b685c', hair: '#1a1817', front: 'zip', shirt: '#8593a3', tag: '#a3a298', badge: '#5c6676', face: 'cap', collar: '#343c50' },
  // 1985년 동복(박만수): 검은빛 감색, 놋쇠 단추 한 줄
  u1985: { top: '#1c202c', bottom: '#1c202c', shoe: '#0f0f0f', skin: '#78665b', hair: '#121011', front: 'buttons', button: '#8c7a46', face: 'blur', collar: '#1c202c' },
  u1985egg: { top: '#1c202c', bottom: '#1c202c', shoe: '#0f0f0f', skin: '#cfc6b8', hair: '#0e0d0e', front: 'buttons', button: '#8c7a46', face: 'egg', collar: '#1c202c' },
};
function atlas2(key, V, vname) {
  const name = 'fig2:' + key + ':' + vname;
  let t = _atlas.get(name); if (t) return t;
  const S = STYLE2[key], M = V.meta, [W, H] = M.atlasSize, A = M.atlas;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d'); x.imageSmoothingEnabled = false;
  let sd = 7; for (const ch of name) sd = (sd * 31 + ch.charCodeAt(0)) % 2147483646; sd += 1;
  const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647, Rn = (a, b) => a + rnd() * (b - a);
  const F = (X, Y, w, h, c) => { x.fillStyle = c; x.fillRect(X | 0, Y | 0, w, h); };
  const P = (X, Y, c) => F(X, Y, 1, 1, c);
  const cell = (k, u, v) => { const [cx, cy, cw, ch] = A[k]; return [cx + 0.5 + u * (cw - 1), cy + 0.5 + (1 - v) * (ch - 1)]; };
  const fill = (k, h, n = 0.4, kk = 0.08) => { const [cx, cy, cw, ch] = A[k]; F(cx, cy, cw, ch, css(h)); for (let i = 0; i < cw * ch * n; i++) P(cx + rnd() * cw, cy + rnd() * ch, css(h, 1 + Rn(-kk, kk))); };
  const rows = (k, v0, v1, c, u0 = 0, u1 = 1) => { const [cx, cy, cw, ch] = A[k]; for (let j = 0; j < ch; j++) { const v = 1 - (j + 0.5) / ch; if (v < v0 || v > v1) continue; for (let i = 0; i < cw; i++) { const u = (i + 0.5) / cw; if (u < u0 || u > u1) continue; const col = typeof c === 'function' ? c(u, v) : c; if (col) P(cx + i, cy + j, col); } } };
  const folds = (k, h, n, dk = 0.8) => { const [cx, cy, cw, ch] = A[k]; for (let i = 0; i < n; i++) { const X = cx + Math.floor(rnd() * cw), Y = cy + Math.floor(rnd() * (ch - 2)), L = 2 + Math.floor(rnd() * Math.max(2, ch / 3)); for (let j = 0; j < L && Y + j < cy + ch; j++) P(X + (rnd() < 0.2 ? 1 : 0), Y + j, css(h, dk + Rn(-0.04, 0.04))); } };
  F(0, 0, W, H, css(S.top));
  fill('torso', S.top); folds('torso', S.top, 9); rows('torso', 0, 0.1, css(S.top, 0.8));
  fill('arm', S.top); folds('arm', S.top, 5); rows('arm', 0, 0.06, css(S.top, 0.68)); rows('arm', 0.92, 1, css(S.top, 0.88));
  fill('hip', S.bottom, 0.5); rows('hip', 0.8, 1, css(S.bottom, 0.62));
  fill('leg', S.bottom); folds('leg', S.bottom, 7, 0.78); rows('leg', 0.42, 0.5, () => rnd() < 0.5 ? css(S.bottom, 0.84) : null); rows('leg', 0, 0.05, css(S.bottom, 0.68));
  fill('foot', S.shoe, 0.25); rows('foot', 0, 1, css(S.shoe, 0.55), 0, 0.14); rows('foot', 0, 1, css(S.shoe, 0.55), 0.86, 1);
  fill('hand', S.skin, 0.35, 0.05); rows('hand', 0, 0.4, css(S.skin, 0.9));
  fill('hair', S.hair, 0.35, 0.12);
  fill('skirt', S.top); folds('skirt', S.top, 8, 0.75); rows('skirt', 0, 0.06, css(S.top, 0.68));
  if (S.front === 'zip') { rows('torso', 0.06, 0.84, css(S.top, 0.58), 0.49, 0.51); rows('hip', 0.55, 1, css(S.top, 0.95)); }  // 점퍼 지퍼, 자락이 허리띠를 덮음(허리선이 안 읽히게)
  if (S.front === 'buttons') { rows('torso', 0.04, 0.95, css(S.top, 0.66), 0.495, 0.515); for (let v = 0.22; v < 0.9; v += 0.16) { const [px, py] = cell('torso', 0.53, v); P(px, py, css(S.button)); } rows('hip', 0.4, 1, css(S.top, 0.92)); }
  if (S.shirt) rows('torso', 0.84, 1, (u, v) => Math.abs(u - 0.5) < 0.018 + (v - 0.84) * 0.32 ? css(S.shirt, 0.9 + rnd() * 0.1) : null);
  if (S.tag) { const [px, py] = cell('torso', 0.575, 0.7); F(px, py, 2, 1, css(S.tag)); }
  if (S.badge) { const [px, py] = cell('torso', 0.425, 0.72); P(px, py, css(S.badge)); }
  // 머리: 피부 + 머리카락(figureTex와 같은 경계) + 얼굴 그늘(눈·눈썹·입은 그리지 않음)
  const hd = M.head, hc = A.head;
  fill('head', S.skin, S.face === 'egg' ? 0.06 : 0.3, 0.05);
  const drop = hd.hairDrop, degs = [0, 50, 78, 118, 180];
  const hairY = az => { const a = Math.abs(az) * 180 / Math.PI; for (let k = 1; k < degs.length; k++) if (a <= degs[k]) { const t2 = (a - degs[k - 1]) / (degs[k] - degs[k - 1]); return hd.crown - (drop[k - 1] + (drop[k] - drop[k - 1]) * t2); } return hd.crown - drop[drop.length - 1]; };
  for (let j = 0; j < hc[3]; j++) for (let i = 0; i < hc[2]; i++) {
    const u = i / (hc[2] - 1), v = 1 - j / (hc[3] - 1), az = (u - 0.5) * Math.PI * 2, y = hd.collar + v * (hd.crown - hd.collar);
    if (y > hairY(az)) P(hc[0] + i, hc[1] + j, css(S.hair, 1 + Rn(-0.12, 0.12)));
    else if (y > hairY(az) - 0.012 && rnd() < 0.45) P(hc[0] + i, hc[1] + j, css(S.hair, 1.25));
  }
  const eyes = M.eyes || [];
  if (eyes.length === 2) {
    const ey = eyes[0].v, mid = (eyes[0].u + eyes[1].u) / 2, eyeY = hd.collar + ey * (hd.crown - hd.collar);
    const at = (u, yy) => cell('head', u, (yy - hd.collar) / (hd.crown - hd.collar));
    if (S.face === 'cap' || S.face === 'blur') {
      const [, p0] = at(mid, eyeY + 0.05), [, p1] = at(mid, eyeY - 0.012), [, p2] = at(mid, eyeY - 0.032);
      const k0 = S.face === 'cap' ? 0.52 : 0.72;
      for (let py = Math.round(p0); py <= Math.round(p2); py++) for (let i = -6; i <= 6; i++) {
        const [px] = at(mid + i / (hc[2] - 1), eyeY); const k = py <= p1 ? k0 : k0 + 0.16 + (py - p1) * 0.1;
        if (Math.abs(i) < 6 || rnd() < 0.5) P(px, py, css(S.skin, Math.min(1, k + Rn(-0.04, 0.04))));
      }
      { const [px, py] = at(mid, eyeY - 0.046); F(px - 1, py, 2, 1, css(S.skin, 0.8)); }
      { const [px, py] = at(mid, eyeY - 0.09); F(px - 2, py, 4, 1, css(S.skin, 0.8)); }
    }
    if (S.face === 'egg') { const [px, py] = cell('head', 0.5, 0.42); F(px - 3, py, 6, 2, css(S.skin, 0.96)); }
  }
  if (S.collar) rows('head', 0, 0.06, css(S.collar));
  t = new THREE.CanvasTexture(cv); t.name = name; t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  _atlas.set(name, t);
  return t;
}
const atlasMat = (key, V, vname) => phong('fig2:' + key + ':' + vname, () => new THREE.MeshPhongMaterial({ map: atlas2(key, V, vname), shininess: 0, specular: 0x000000 }));

// ── 스킨 체형 도구 ──
const _v4 = new THREE.Vector4(), _w4 = new THREE.Vector4(), _vw = new THREE.Vector3();
// 정점마다 가장 큰 가중치의 뼈 이름(체형마다 한 번)
function domBones(V) {
  if (V.dom) return V.dom;
  const si = V.geo.attributes.skinIndex, sw = V.geo.attributes.skinWeight, names = V.meta.bones, out = new Array(si.count);
  for (let i = 0; i < si.count; i++) {
    _v4.fromBufferAttribute(si, i); _w4.fromBufferAttribute(sw, i);
    let bi = 0, bw = -1;
    for (let k = 0; k < 4; k++) { const w = _w4.getComponent(k); if (w > bw) { bw = w; bi = _v4.getComponent(k); } }
    out[i] = names[bi];
  }
  return (V.dom = out);
}
const restDir = (V, a, b) => { const P = V.meta.pivots; return V3(P[b][0] - P[a][0], P[b][1] - P[a][1], P[b][2] - P[a][2]); };
// 치마·긴 코트 자락(woman 체형의 helper-skirt): 골반 뼈를 따라 늘어져 앉아도 좌판 밑으로 내려감 → 엉덩이 판정에서 뺌(아틀라스 'skirt' 칸 UV로 가림)
function skirtMask(V) {
  if (V.skirt) return V.skirt;
  const uv = V.geo.attributes.uv, [W, H] = V.meta.atlasSize, [cx, cy, cw, ch] = V.meta.atlas.skirt, out = new Uint8Array(uv.count);
  const u0 = cx / W, u1 = (cx + cw) / W, v0 = 1 - (cy + ch) / H, v1 = 1 - cy / H;
  for (let i = 0; i < uv.count; i++) { const u = uv.getX(i), v = uv.getY(i); out[i] = u >= u0 - 1e-4 && u <= u1 + 1e-4 && v >= v0 - 1e-4 && v <= v1 + 1e-4 ? 1 : 0; }
  return (V.skirt = out);
}
// 발목 뼈 머리에서 발바닥까지(쉼 자세, 발이 평평할 때)
function footDrop(V, s) {
  V.footDrop = V.footDrop || {};
  if (V.footDrop[s] != null) return V.footDrop[s];
  const dom = domBones(V), pos = V.geo.attributes.position, n = 'foot.' + s;
  let mn = Infinity; for (let i = 0; i < pos.count; i++) if (dom[i] === n) mn = Math.min(mn, pos.getY(i));
  return (V.footDrop[s] = V.meta.pivots[n][1] - (isFinite(mn) ? mn : 0));
}
// 뼈 n의 몸 기준 회전을 q로(부모 회전을 빼서)
function setBodyQ(R, n, q) { const b = R.bones[n]; const pq = b.parent && b.parent.isBone ? mq(b.parent) : new THREE.Quaternion(); b.quaternion.copy(pq.invert().multiply(q)); }
// 다리 두 마디 IK: 발목을 target(몸 기준)으로, 무릎은 pole 쪽, 발바닥은 평평하게
function legIK(R, s, target, pole) {
  const V = R.V, th = 'thigh.' + s, sh = 'shin.' + s;
  const d1 = restDir(V, th, sh), d2 = restDir(V, sh, 'foot.' + s), a = d1.length(), b = d2.length();
  const H = mp(R.bones[th]), d = target.clone().sub(H);
  const L = Math.min(a + b - 1e-4, Math.max(Math.abs(a - b) + 1e-3, d.length())), dir = d.normalize();
  const ca = (a * a + L * L - b * b) / (2 * a * L), sa = Math.sqrt(Math.max(0, 1 - ca * ca));
  const pp = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  const K = H.clone().addScaledVector(dir, a * ca).addScaledVector(pp, a * sa);
  aim(R, th, d1, K.clone().sub(H));
  aim(R, sh, d2, H.clone().addScaledVector(dir, L).sub(K));
  setBodyQ(R, 'foot.' + s, new THREE.Quaternion());
}

// ── 앉기(스킨 체형 공용) ── 원점 = 좌석 한가운데 바닥(앞 -z). 엉덩이 밑을 좌판 높이에, 엉덩이 뒤를 등받이 쪽에, 발바닥을 바닥에, 손은 허벅지·무릎 위에.
// 체형마다 다리 길이가 달라도(woman·man·senior) 뼈 회전만으로 좌판·바닥에 맞춘다.
const SIT = {
  // 창 속 승객·박만수: 등을 곧게 붙이고 고개를 반듯이, 두 손을 무릎에 — 사람보다 조금 더 가만히(굳은 자세)
  stiff: { hips: 0.02, splay: 0.05, back: 0.21, hands: 'knees', upper(R) { rot(R, 'spine', 0.05); rot(R, 'chest', -0.03); rot(R, 'neck', -0.03); rot(R, 'head', 0.03); } },
  // 아버지: 지친 어깨, 고개를 숙여 근무모 챙이 얼굴을 덮음, 손은 허벅지 위
  senior: { hips: 0.12, splay: 0.1, back: 0.17, hands: 'thighs', upper(R) { rot(R, 'spine', -0.08); rot(R, 'chest', -0.16); rot(R, 'neck', -0.12); rot(R, 'head', -0.36, 0, 0.04); rot(R, 'shoulder.L', 0, 0, 0.04); rot(R, 'shoulder.R', 0, 0, -0.04); } },
  // 평범한 승객(seat:'train'만): 1장 벤치 사람과 같은 웅크림
  slump: { hips: 0.16, splay: 0.08, back: 0.15, hands: 'thighs', upper(R) { rot(R, 'spine', -0.3); rot(R, 'chest', -0.18); rot(R, 'neck', -0.2); rot(R, 'head', -0.55, 0, 0.06); } },
};
function sitOn(R, o, mode = 'train') {
  const V = R.V, S = SEAT[mode] || SEAT.train, dom = domBones(V), skirt = skirtMask(V), pos = V.geo.attributes.position, w = _vw;
  rot(R, 'hips', o.hips || 0);
  o.upper(R);
  const hip0 = R.bones.hips.position.clone(), sides = [['L', -1], ['R', 1]];
  const reach = s => restDir(V, 'shin.' + s, 'foot.' + s).length() + footDrop(V, s);   // 무릎 관절에서 발바닥까지(정강이 수직)
  // 허벅지를 slope만큼 앞으로 기울여 두고 엉덩이 밑(허벅지·골반 중 무릎에서 먼 쪽의 가장 낮은 점) → 좌판, 엉덩이 뒤(골반의 가장 뒤 점) → 등받이 쪽
  const seatAt = slope => {
    R.bones.hips.position.copy(hip0);
    for (const [s, sx] of sides) {
      aim(R, 'thigh.' + s, restDir(V, 'thigh.' + s, 'shin.' + s), V3(sx * o.splay, -slope, -1));
      aim(R, 'shin.' + s, restDir(V, 'shin.' + s, 'foot.' + s), V3(sx * 0.03, -1, 0));
      setBodyQ(R, 'foot.' + s, new THREE.Quaternion());
    }
    R.mesh.updateMatrixWorld(true);
    const knZ = Math.min(mp(R.bones['shin.L']).z, mp(R.bones['shin.R']).z), hipY = mp(R.bones['thigh.L']).y;
    let minY = Infinity, maxZ = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const b = dom[i], leg = b === 'thigh.L' || b === 'thigh.R';
      if ((!leg && b !== 'hips') || skirt[i]) continue;
      R.mesh.getVertexPosition(i, w);
      if (w.z > knZ + 0.15) minY = Math.min(minY, w.y);
      if (!leg && w.y < hipY + 0.2) maxZ = Math.max(maxZ, w.z);
    }
    R.bones.hips.position.y += S.h - minY;
    R.bones.hips.position.z += S.cz + (o.back != null ? o.back : S.back) - maxZ;
    return Math.max(...sides.map(([s]) => mp(R.bones['shin.' + s]).y - reach(s)));   // 발이 바닥에서 뜨는 높이(+)
  };
  // 다리가 짧은 체형(woman)은 0.42m 좌판에서 발이 뜸 → 사람처럼 엉덩이를 앞으로 밀어 허벅지를 기울이고, 그래도 모자라면 발끝을 내림
  let slope = 0.05, hang = seatAt(slope);
  for (let it = 0; it < 6 && hang > 0.002 && slope < 0.32; it++) hang = seatAt(slope = Math.min(0.32, slope + Math.atan2(hang, 0.38) * 1.15));
  // 발바닥을 바닥에: 정강이를 수직에서 앞으로 a만큼(무릎이 높으면 수직으로 늘어뜨리고 발끝으로 닿음)
  for (const [s, sx] of sides) {
    const K = mp(R.bones['shin.' + s]), d2 = restDir(V, 'shin.' + s, 'foot.' + s);
    const c = (K.y - footDrop(V, s)) / d2.length(), a = c >= 1 ? 0 : Math.acos(Math.max(-1, c));
    aim(R, 'shin.' + s, d2, V3(sx * 0.03, -Math.cos(a), -Math.sin(a)));
    const left = K.y - reach(s);
    setBodyQ(R, 'foot.' + s, new THREE.Quaternion().setFromEuler(_e.set(left > 0.002 ? -Math.asin(Math.min(0.45, left / 0.15)) : 0, 0, 0)));
  }
  // 손: 허벅지 위(팔꿈치는 바깥·뒤)
  for (const [s, sx] of [['L', -1], ['R', 1]]) {
    const hip = mp(R.bones['thigh.' + s]), kn = mp(R.bones['shin.' + s]);
    const knees = o.hands === 'knees';
    const wr = hip.clone().lerp(kn, knees ? 0.8 : 0.55).add(V3(sx * (knees ? 0.012 : 0.02), knees ? 0.085 : 0.09, 0));
    armIK(R, s, wr, V3(sx, -0.3, 0.6), knees ? V3(sx * 0.04, -0.6, -1) : V3(sx * 0.1, -0.55, -1));
  }
}
// 달걀 얼굴 남자 체형(박만수: 1985 제모 + 얼굴 없음). woman의 달걀 얼굴(build_figs.py egg)과 같은 방식 — 머리 앞쪽(이마 아래~턱 위)을
// 라플라스 평활로 매끈하게(코·눈두덩·입술이 사라짐). 공용(한 번만, 지우지 않음). 이음매 정점은 같은 자리끼리 묶어 틈이 안 생기게
let EGG_MAN = null;
function eggManVariant() { return EGG_MAN || (EGG_MAN = smoothFace(ASSETS.man)); }
// 체형 B의 머리 정점 중 sel(x, y, z, 뼈 이름)이 참인 곳을 라플라스 평활로 매끈하게(경계는 3번 번져 부드럽게 이어짐).
// sel이 없으면 얼굴 앞쪽(이마 아래~턱 위) — 박만수·안골의 남자. '그것'(아래 hunt 절)은 얼굴 + 귀
function smoothFace(B, sel) {
  const geo = B.geo.clone(), hd = B.meta.head;
  geo.userData = { shared: true };
  const pos = geo.attributes.position, nrm = geo.attributes.normal, idx = geo.index ? geo.index.array : null, n = pos.count, dom = domBones(B);
  const id = new Int32Array(n), map = new Map(); let m = 0;
  for (let i = 0; i < n; i++) { const k = Math.round(pos.getX(i) * 1e4) + ',' + Math.round(pos.getY(i) * 1e4) + ',' + Math.round(pos.getZ(i) * 1e4); let j = map.get(k); if (j == null) { j = m++; map.set(k, j); } id[i] = j; }
  const nb = Array.from({ length: m }, () => new Set()), P = new Float64Array(m * 3), w = new Float64Array(m);
  const tri = (t, a) => id[idx ? idx[t + a] : t + a], T = idx ? idx.length : n;
  for (let t = 0; t < T; t += 3) for (let a = 0; a < 3; a++) { const p = tri(t, a), q = tri(t, (a + 1) % 3); nb[p].add(q); nb[q].add(p); }
  for (let i = 0; i < n; i++) {
    const j = id[i]; P[j * 3] = pos.getX(i); P[j * 3 + 1] = pos.getY(i); P[j * 3 + 2] = pos.getZ(i);
    if (sel ? sel(pos.getX(i), pos.getY(i), pos.getZ(i), dom[i]) : dom[i] === 'head' && pos.getY(i) > hd.collar + 0.05 && pos.getY(i) < hd.crown - hd.hairDrop[0] && pos.getZ(i) < hd.zc - 0.01) w[j] = 1;
  }
  for (let k = 0; k < 3; k++) { const w2 = w.slice(); for (let j = 0; j < m; j++) if (nb[j].size) { let s = 0; for (const q of nb[j]) s += w[q]; w2[j] = Math.min(w[j], s / nb[j].size); } w.set(w2); }
  const lap = (lam, wt) => { const Q = P.slice(); for (let j = 0; j < m; j++) { const k = wt(j); if (!k || !nb[j].size) continue; const c = nb[j].size; let sx = 0, sy = 0, sz = 0; for (const q of nb[j]) { sx += P[q * 3]; sy += P[q * 3 + 1]; sz += P[q * 3 + 2]; } Q[j * 3] += lam * k * (sx / c - P[j * 3]); Q[j * 3 + 1] += lam * k * (sy / c - P[j * 3 + 1]); Q[j * 3 + 2] += lam * k * (sz / c - P[j * 3 + 2]); } P.set(Q); };
  for (let it = 0; it < 80; it++) lap(0.6, j => w[j]);
  for (let it = 0; it < 10; it++) { lap(0.5, j => (w[j] > 0 ? 0.5 : 0)); lap(-0.53, j => (w[j] > 0 ? 0.5 : 0)); }
  // 옮긴 정점의 법선: 같은 자리로 묶은 이웃 면 법선 평균
  const N = new Float64Array(m * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < T; t += 3) {
    const i0 = tri(t, 0), i1 = tri(t, 1), i2 = tri(t, 2);
    if (!(w[i0] > 0 || w[i1] > 0 || w[i2] > 0)) continue;
    a.set(P[i1 * 3] - P[i0 * 3], P[i1 * 3 + 1] - P[i0 * 3 + 1], P[i1 * 3 + 2] - P[i0 * 3 + 2]); b.set(P[i2 * 3] - P[i0 * 3], P[i2 * 3 + 1] - P[i0 * 3 + 1], P[i2 * 3 + 2] - P[i0 * 3 + 2]); c.crossVectors(a, b);
    for (const j of [i0, i1, i2]) { N[j * 3] += c.x; N[j * 3 + 1] += c.y; N[j * 3 + 2] += c.z; }
  }
  for (let i = 0; i < n; i++) { const j = id[i]; if (!(w[j] > 0)) continue; pos.setXYZ(i, P[j * 3], P[j * 3 + 1], P[j * 3 + 2]); a.set(N[j * 3], N[j * 3 + 1], N[j * 3 + 2]).normalize(); nrm.setXYZ(i, a.x, a.y, a.z); }
  geo.computeBoundingSphere();
  return Object.assign({}, B, { geo, dom, footDrop: undefined, skirt: undefined, stoopK: undefined });
}
function mhSeated2(o) {
  // 얼굴 없는 승객 = 1장 달걀귀신과 같은 몸·얼굴(woman: 매끈한 달걀 머리, 긴 코트). 1985 제모(박만수)는 달걀 얼굴 남자 체형
  const vname = o.faceless ? (o.cap || o.build === 'man' ? 'eggman' : 'woman') : 'man', V = vname === 'eggman' ? eggManVariant() : ASSETS[vname];
  const g = new THREE.Group(); g.name = 'seated';
  const mat = o.cap ? atlasMat(o.faceless ? 'u1985egg' : 'u1985', V, vname) : figMat(o.faceless ? (o.build === 'man' ? 'facelessMan' : 'faceless') : 'seated', V);
  const R = makeRig(V, mat);
  g.add(R.mesh);
  g.userData.rig = R; g.userData.face = R.bones.head; g.userData.hasEyes = false;
  if (o.faceless) mouthPlug(R);
  if (o.cap) cap1985On(R);
  resetRig(R);
  sitOn(R, o.faceless || o.cap ? SIT.stiff : SIT.slump, o.mode);
  settle(R, g, 'seated', null);
  Object.assign(g.userData, { seat: o.mode, faceless: o.faceless, cap: o.cap, height: g.userData.headY + (o.cap ? 0.2 : 0.14) });
  if (o.build) g.userData.build = o.build;
  g.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });
  return g;
}

// ── 1985년 역무원 제모: 둥근 띠(원통) + 위가 조금 넓은 정수리(앞이 살짝 솟음) + 앞으로 내려간 검은 챙 + 작은 놋쇠 휘장·턱끈 ──
// 띠 가운데 = 원점, 앞 -z. r·rz: 띠 반지름(옆·앞뒤)
function visorGeo(r, rz, L = 0.06, tilt = 0.5, th = 0.006, span = 1.35) {
  const N = 10, E = [], Pp = [];
  for (let i = 0; i <= N; i++) {
    const p = -span + 2 * span * i / N, sx = Math.sin(p), cz = Math.cos(p);
    const inner = V(r * sx, 0, -rz * cz), l = L * Math.pow(Math.max(0, cz), 0.8);
    const n = V(sx / r, 0, -cz / rz).normalize();
    E.push(inner, inner.clone().addScaledVector(n, l * Math.cos(tilt)).add(V(0, -l * Math.sin(tilt), 0)));
  }
  const push = (...q) => { for (const v of q) Pp.push(v.x, v.y, v.z); }, dn = V(0, -th, 0);
  for (let i = 0; i < N; i++) {
    const a = E[2 * i], b = E[2 * i + 1], c = E[2 * i + 2], d = E[2 * i + 3];
    const a2 = a.clone().add(dn), b2 = b.clone().add(dn), c2 = c.clone().add(dn), d2 = d.clone().add(dn);
    push(a, c, b, b, c, d); push(a2, b2, c2, b2, d2, c2); push(b, d, b2, d, d2, b2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(Pp, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(Pp.length / 3 * 2).fill(0), 2));
  g.computeVertexNormals();
  return g;
}
function cap1985Parts(r, rz) {
  const k = rz / r;
  const band = new THREE.CylinderGeometry(r, r, 0.044, 12, 1, true).scale(1, 1, k);
  const crown = new THREE.CylinderGeometry(r * 1.2, r * 1.01, 0.05, 12, 1, false).scale(1, 1, k).translate(0, 0.045, 0);
  { const p = crown.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.05) p.setY(i, p.getY(i) + 0.11 * Math.max(0, -p.getZ(i))); crown.computeVertexNormals(); } // 앞이 솟은 정수리
  const visor = visorGeo(r, rz).translate(0, -0.019, 0);
  const badge = new THREE.BoxGeometry(0.022, 0.025, 0.008).rotateX(-0.35).translate(0, 0.047, -rz * 1.1 - 0.001);
  const cord = new THREE.CylinderGeometry(r * 1.012, r * 1.012, 0.006, 10, 1, true, Math.PI - 1.0, 2.0).scale(1, 1, k).translate(0, -0.013, 0);
  return { wool: [crown], band: [band], visor: [visor], brass: [badge, cord] };
}
const CAP_MAT = {
  wool: () => plainM(0x1a1e2a),
  band: () => phong('cap85band', () => new THREE.MeshPhongMaterial({ color: 0x0f1117, side: THREE.DoubleSide, shininess: 0, specular: 0x000000 })),
  visor: () => phong('cap85visor', () => new THREE.MeshPhongMaterial({ color: 0x09090b, side: THREE.DoubleSide, shininess: 0, specular: 0x000000 })),
  brass: () => phong('cap85brass', () => new THREE.MeshPhongMaterial({ color: 0x8c7a46, side: THREE.DoubleSide, shininess: 0, specular: 0x000000 })),
};
const CAP_HEX = { wool: '#1a1e2a', band: '#0f1117', visor: '#09090b', brass: '#8c7a46' };
// 스킨 체형 머리뼈에 붙임(머리 기준 좌표)
function cap1985On(R) {
  const M = R.M, hd = M.head, pv = M.pivots.head;
  const r = hd.halfW * 1.08, rz = (hd.back - hd.front) / 2 * 1.06;
  const cy = hd.crown - 0.05 - pv[1], cz = (hd.front + hd.back) / 2 - pv[2];
  for (const [k, geos] of Object.entries(cap1985Parts(r, rz))) {
    const m = new THREE.Mesh(merge(geos.map(gg => gg.translate(0, cy, cz))), CAP_MAT[k]()); m.name = 'cap1985:' + k;
    R.bones.head.add(m);
  }
}
// 절차적 머리(makeHead 구) 위에
function procCap1985(h, d, egg) {
  const sy = egg ? 1.32 : 1.15, r = d.headR * (egg ? 0.96 : 1.06), rz = d.headR * 1.08;
  for (const [k, geos] of Object.entries(cap1985Parts(r, rz))) {
    const m = new THREE.Mesh(merge(geos.map(gg => gg.translate(0, d.headR * sy - 0.052, 0))), CAP_MAT[k]()); m.name = 'cap1985:' + k;
    h.add(m);
  }
}

// ── 절차적 앉은 사람(모델을 못 불러왔을 때 + 군중 기하) ── 원점 = 좌석 한가운데 바닥
function elbowOf(S, W, a, b, pole) {
  const d = W.clone().sub(S), L = Math.min(a + b - 1e-3, Math.max(Math.abs(a - b) + 1e-3, d.length())), dir = d.normalize();
  const ca = (a * a + L * L - b * b) / (2 * a * L), sa = Math.sqrt(Math.max(0, 1 - ca * ca));
  const pp = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  return S.clone().addScaledVector(dir, a * ca).addScaledVector(pp, a * sa);
}
function sitJoints(d, o = {}) {
  const seatH = o.seatH != null ? o.seatH : 0.42, lean = o.lean || 0, hrx = o.headRx || 0, pz = o.pz != null ? o.pz : 0.1;
  const pel = V(0, seatH + 0.08, pz), up = V(0, Math.cos(lean), -Math.sin(lean));
  const chest = pel.clone().addScaledVector(up, d.torso);
  const neckTop = chest.clone().addScaledVector(up, 0.02 + d.neck).add(V(0, 0, -(o.headFwd || 0)));
  const J = { pel, chest, neckTop, headRx: hrx, headRz: o.headRz || 0, headRy: 0, arms: [], legs: [] };
  J.head = neckTop.clone().add(V(0, d.headR * 1.1 * Math.cos(hrx), -d.headR * 0.9 * Math.sin(hrx)));
  for (const s of [1, -1]) {
    const hip = V(s * 0.1, pel.y, pz), kn = V(s * 0.115, pel.y + 0.01, pz - d.thigh), an = V(s * 0.12, 0.08, kn.z - 0.04);
    const sh = chest.clone().add(V(s * d.shW, -0.03, 0));
    let wr, tip;
    if (o.hands === 'lap') { wr = V(s * 0.07, pel.y + 0.1, pz - 0.2); tip = V(-s * 0.03, pel.y + 0.09, pz - 0.27); }
    else if (o.hands === 'thighs') { wr = hip.clone().lerp(kn, 0.55).add(V(s * 0.02, 0.09, 0)); tip = wr.clone().add(V(s * 0.01, -0.03, -0.15)); }
    else { wr = hip.clone().lerp(kn, 0.78).add(V(s * 0.012, 0.085, 0)); tip = wr.clone().add(V(0, -0.05, -0.14)); }
    J.arms.push({ sh, el: elbowOf(sh, wr, d.upper, d.fore, V(s, -0.2, 0.7)), wr, tip }); J.legs.push({ hip, kn, an });
  }
  return J;
}
function seatedProc2(o) {
  const g = new THREE.Group(); g.name = 'seated';
  const S = SEAT[o.mode] || SEAT.train, stiff = o.faceless || o.cap;
  const d = Object.assign({}, ADULT, { chestR: 0.2, waistR: 0.17 });
  const J = sitJoints(d, { seatH: S.h, lean: o.senior ? 0.2 : stiff ? -0.04 : 0.32, headRx: o.senior ? 0.5 : stiff ? 0 : 0.62, hands: stiff ? 'knees' : 'thighs' });
  const P = bodyGeo(J, d, { footFwd: -0.07 });
  const mats = o.senior ? [cloth('#262c3a', 'plain'), cloth('#222428', 'plain'), plainM(0x65564b), plainM(0x151515)]
    : o.cap ? [plainM(0x1c202c), plainM(0x1c202c), plainM(o.faceless ? 0xb8ae9f : 0x806a5d), plainM(0x0f0f0f)]
    : o.faceless && o.build === 'man' ? [cloth(FACELESS_MAN.top, 'plain'), cloth(FACELESS_MAN.bottom, 'plain'), plainM(FACELESS_MAN.skin), plainM(FACELESS_MAN.shoe)]
    : o.faceless ? [cloth('#3a3530', 'coat'), cloth('#1e1c1d', 'plain'), plainM(0xb8ae9f), plainM(0x141414)]
    : [cloth('#2f3438', 'plain'), cloth('#26272c', 'plain'), plainM(0x806a5d), plainM(0x141414)];
  if (o.senior) P.more = [[cloth('#3c3f37', 'vest'), [limb(J.pel.clone().add(V(0, 0.08, 0)), J.chest.clone().add(V(0, -0.02, 0)), d.waistR + 0.018, d.chestR + 0.012, 8, d.depth + 0.04)]]];
  meshes(g, [[mats[0], P.top], [mats[1], P.bottom], [mats[2], P.skin], [mats[3], P.shoes], ...(P.more || [])]);
  const head = makeHead(J, d, o.senior ? faceM('senior') : o.faceless ? faceM('egg') : faceM('plain'), o.faceless ? { ws: 10, hs: 8, sx: 0.9, sy: 1.32, sz: 1.0 } : {});
  g.add(head);
  if (o.senior) procSeniorCap(head, d);
  if (o.cap) procCap1985(head, d, o.faceless);
  if (S.cz) for (const c of g.children) c.position.z += S.cz;
  Object.assign(g.userData, { face: head, hasEyes: false, headY: J.head.y, headFwd: -(J.head.z + S.cz), height: J.head.y + 0.13 + (o.cap ? 0.06 : 0), seat: o.mode, faceless: !!o.faceless, cap: o.cap || null });
  if (o.build) g.userData.build = o.build;
  shadeAll(g);
  return g;
}
// 절차적 인물에 다른 자세 몸을 붙임(처음 setPose(이름)에서 만듦). 원래 몸(base)과 바꿔 보임
function procPoseSet(g, base, builders) {
  const orig = [...g.children], u0 = { face: g.userData.face, headY: g.userData.headY, height: g.userData.height }, made = {};
  g.userData.pose = base;
  g.userData.setPose = pose => {
    if (!builders[pose]) pose = base;
    if (pose !== base && !made[pose]) { made[pose] = builders[pose](); made[pose].name = 'pose:' + pose; adoptLayer(g, made[pose]); g.add(made[pose]); }
    for (const c of orig) c.visible = pose === base;
    for (const k in made) made[k].visible = k === pose;
    const u = pose === base ? u0 : made[pose].userData;
    g.userData.face = u.face; g.userData.headY = u.headY; g.userData.height = u.height;
    g.userData.pose = pose;
    if (pose === base) delete g.userData.seat; else g.userData.seat = u.seat;
  };
}
const procSeatPose = (g, build) => procPoseSet(g, 'stand', { seated: build });
// 바닥에 주저앉음(2장 통로 덩어리가 위반 1일 때): 무릎을 세우고 두 손을 무릎에, 등이 굽고 고개를 떨굼. 원점 = 엉덩이와 발 사이 바닥, 앞 -z
function floorSit(R) {
  const V = R.V, dom = domBones(V), skirt = skirtMask(V), pos = V.geo.attributes.position, w = _vw, sides = [['L', -1], ['R', 1]];
  rot(R, 'hips', 0.3); rot(R, 'spine', -0.32); rot(R, 'chest', -0.3); rot(R, 'neck', -0.25); rot(R, 'head', -0.55, 0, 0.08);
  const hip0 = R.bones.hips.position.clone();
  let y = 0.16;
  for (let it = 0; it < 4; it++) {   // 엉덩이 밑이 바닥(0)에 닿게: 다리를 다시 풀 때마다 높이를 고쳐 잼
    R.bones.hips.position.set(hip0.x, y, hip0.z + 0.22);
    for (const [s, sx] of sides) legIK(R, s, V3(sx * 0.15, footDrop(V, s), -0.36), V3(sx * 0.25, 1, -0.5));
    R.mesh.updateMatrixWorld(true);
    let minY = Infinity;
    for (let i = 0; i < pos.count; i++) { const b = dom[i]; if ((b === 'hips' || b === 'thigh.L' || b === 'thigh.R') && !skirt[i]) { R.mesh.getVertexPosition(i, w); minY = Math.min(minY, w.y); } }
    y -= minY;
  }
  R.bones.hips.position.y = y;
  for (const [s, sx] of sides) { const kn = mp(R.bones['shin.' + s]); armIK(R, s, kn.clone().add(V3(sx * 0.02, 0.07, 0.04)), V3(sx, -0.4, 0.5), V3(-sx * 0.3, -0.7, -0.6)); }
}
function floorProc() {
  const g = new THREE.Group(), d = Object.assign({}, ADULT, { chestR: 0.2, waistR: 0.17 });
  const pel = V(0, 0.16, 0.18), up = V(0, Math.cos(0.45), -Math.sin(0.45)), chest = pel.clone().addScaledVector(up, d.torso);
  const neckTop = chest.clone().addScaledVector(up, 0.02 + d.neck).add(V(0, -0.01, -0.03));
  const J = { pel, chest, neckTop, headRx: 0.7, headRz: 0.06, headRy: 0, arms: [], legs: [] };
  J.head = neckTop.clone().add(V(0, d.headR * 1.1 * Math.cos(0.7), -d.headR * 0.9 * Math.sin(0.7)));
  for (const s of [1, -1]) {
    const hip = V(s * 0.1, 0.14, 0.18), kn = V(s * 0.12, 0.42, -0.12), an = V(s * 0.14, 0.08, -0.36);
    const sh = chest.clone().add(V(s * d.shW, -0.03, 0)), wr = kn.clone().add(V(s * 0.02, 0.06, 0.03));
    J.arms.push({ sh, el: elbowOf(sh, wr, d.upper, d.fore, V(s, -0.4, 0.5)), wr, tip: wr.clone().add(V(-s * 0.03, -0.05, -0.1)) }); J.legs.push({ hip, kn, an });
  }
  const P = bodyGeo(J, d, { footFwd: -0.07 });
  meshes(g, [[cloth('#2f3438', 'plain'), P.top], [cloth('#26272c', 'plain'), P.bottom], [plainM(0x806a5d), P.skin], [plainM(0x141414), P.shoes]]);
  const head = makeHead(J, d, faceM('plain')); g.add(head);
  Object.assign(g.userData, { face: head, headY: J.head.y, height: J.head.y + 0.12, seat: 'floor' });
  shadeAll(g);
  return g;
}

// ── 손님 'stoop': 가슴부터 꺾여 숙이고(굽은 등), 목을 앞으로 빼 고개를 들고 옆으로 꺾음 — 머리(판정점)가 1.58m, 지우 어깨 바로 위(얼굴 옆).
//    머리는 몸의 오른쪽(+x)으로 비켜 있어(userData.headSide), 플레이어를 보고 뒤에 서면 어깨 너머로 얼굴이 나란히 온다. 긴 팔은 몸과 상관없이 바로 아래로 늘어짐.
//    (2장 b0336 북쪽 창 반사: 창 가운데 가로대가 반사 속 지우 어깨선(1.42~1.47m)에 걸려, 머리를 1.4m에 두면 가로대에 잘리고 어두운 어깨와 한 덩어리가 됨 →
//     가로대 위 칸(밝은 배경)에 지우 머리와 나란히 오게 1.58m. 옆으로는 원래의 2.2배, 오른쪽으로 — 창 기둥이 아닌 창 쪽(−x)으로 머리가 빠지게)
const STOOP_HEAD = 1.58;
const STOOP_SIDE = 2.2;   // 옆으로 꺾는 쪽·정도(척추·가슴·목 z 배율). 양수 = 몸의 오른쪽(+x), −1 = 처음 값(왼쪽)
function stoopAt(R, k) {
  const sd = STOOP_SIDE, sg = Math.sign(sd);
  rot(R, 'spine', -0.2 * k, 0, -sd * 0.06 * k);
  rot(R, 'chest', -0.75 * k, -sg * 0.06 * k, -sd * 0.16 * k);
  rot(R, 'neck', 0.25 * k, 0, -sd * 0.16 * k);          // 목을 옆으로 빼서 머리가 어깨선 밖으로(반사 128×48에서 머리가 팔과 따로 한 덩어리로 읽히게)
  rot(R, 'head', 0.45 * k, sg * 0.12, -sg * 0.42);
  // 팔은 바로 아래로, 조금 안쪽·뒤로(지우 몸 뒤에 숨고 손끝만 무릎 옆에 비침)
  for (const [s, sx] of [['L', -1], ['R', 1]]) {
    aim(R, 'upperarm.' + s, R.V.dir['upperarm.' + s], V3(-sx * 0.03, -1, 0.07));
    aim(R, 'forearm.' + s, R.V.dir['forearm.' + s], V3(-sx * 0.05, -1, 0.05));
    aim(R, 'hand.' + s, R.V.dir['hand.' + s], V3(-sx * 0.02, -1, 0.03));
  }
}
function applyStoop(R, g) {
  const V = R.V;
  if (V.stoopK == null) { // 머리 높이 STOOP_HEAD가 되는 숙임 정도(체형마다 한 번)
    let lo = 0.2, hi = 2.0;
    for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; resetRig(R); stoopAt(R, m); settle(R, g, 'guest', 'stoop'); if (g.userData.headY > STOOP_HEAD) lo = m; else hi = m; }
    V.stoopK = (lo + hi) / 2;
  }
  resetRig(R); stoopAt(R, V.stoopK); settle(R, g, 'guest', 'stoop');
  const c = V.headC.clone().multiply(R.bones.head.scale).applyQuaternion(mq(R.bones.head)).add(mp(R.bones.head));
  g.userData.headSide = c.x;
}
function guestStoopJoints() {
  const d = GUEST_SMALL, J = standJoints(d, { pz: 0.04 });
  const th = 1.12, ph = 0.95, sg = Math.sign(STOOP_SIDE);   // 옆으로 비키는 쪽은 GLB 자세(stoopAt)와 같게
  J.chest = J.pel.clone().addScaledVector(V(0.1 * sg, Math.cos(th), -Math.sin(th)).normalize(), d.torso);
  J.neckTop = J.chest.clone().addScaledVector(V(0.25 * sg, Math.cos(ph), -Math.sin(ph)).normalize(), 0.02 + d.neck);
  J.headRx = -0.25; J.headRz = -0.3 * sg; J.headRy = 0.12 * sg;
  J.head = J.neckTop.clone().add(V(0, d.headR * 1.1 * Math.cos(J.headRx), -d.headR * 0.9 * Math.sin(J.headRx)));
  J.arms = [1, -1].map(s => {
    const sh = J.chest.clone().add(V(s * d.shW, -0.03, 0)), el = sh.clone().add(V(s * 0.02, -d.upper, 0.02)), wr = el.clone().add(V(s * 0.01, -d.fore, 0.02));
    return { sh, el, wr, tip: wr.clone().add(V(0, -d.hand, 0.01)) };
  });
  return J;
}

// ── crew: 반사 속 지우 ──
// 체형: man을 깎아 만든 공용 체형(한 번만). 어깨를 좁히고(팔 뼈를 안쪽으로), 윗가슴 옆을 조금 줄이고 허리 옆을 채워 몸통을 곧은 상자처럼 —
// 어깨·허리·골반 비율, 머리 길이(모자 밑 짧은 뒷머리), 얼굴(챙 그늘뿐) 어디에서도 성별이 읽히지 않게. 키는 눈높이가 플레이어 눈(EYE.stand)과 같게.
let CREW_V = null;
function crewVariant() {
  if (CREW_V) return CREW_V;
  const B = ASSETS.man, names = B.meta.bones, geo = B.geo.clone();
  geo.userData = { shared: true };
  const DX = 0.017, shift = {};
  for (const n of names) shift[n] = 0;
  for (const [s, sx] of [['L', -1], ['R', 1]]) { for (const n of ['upperarm', 'forearm', 'hand', 'fingers']) shift[n + '.' + s] = -sx * DX; shift['shoulder.' + s] = -sx * DX * 0.45; }
  const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    _v4.fromBufferAttribute(si, i); _w4.fromBufferAttribute(sw, i);
    let dx = 0, chestW = 0, hipW = 0;
    for (let k = 0; k < 4; k++) { const n = names[_v4.getComponent(k)], wk = _w4.getComponent(k); dx += wk * shift[n]; if (n === 'chest' || n === 'neck') chestW += wk; if (n === 'hips' || n === 'spine') hipW += wk; }
    const y = pos.getY(i);
    let x = pos.getX(i) + dx;
    x *= 1 - 0.07 * chestW * smooth(1.2, 1.42, y);                          // 윗가슴 옆
    x *= 1 + 0.05 * hipW * Math.max(0, 1 - Math.abs(y - 1.02) / 0.15);    // 허리 옆(V자 몸통이 곧게)
    pos.setX(i, x);
  }
  geo.computeBoundingSphere();
  const P = JSON.parse(JSON.stringify(B.meta.pivots));
  for (const n of names) P[n][0] += shift[n] && !n.startsWith('shoulder') ? shift[n] : 0;
  const meta = Object.assign({}, B.meta, { pivots: P, tipL: [B.meta.tipL[0] + DX, B.meta.tipL[1], B.meta.tipL[2]], tipR: [B.meta.tipR[0] - DX, B.meta.tipR[1], B.meta.tipR[2]] });
  const v3 = a => V3(a[0], a[1], a[2]), dir = {};
  for (const s of ['L', 'R']) {
    dir['upperarm.' + s] = v3(P['forearm.' + s]).sub(v3(P['upperarm.' + s]));
    dir['forearm.' + s] = v3(P['hand.' + s]).sub(v3(P['forearm.' + s]));
    dir['hand.' + s] = v3(s === 'L' ? meta.tipL : meta.tipR).sub(v3(P['hand.' + s]));
  }
  const inverses = names.map(n => new THREE.Matrix4().makeTranslation(-P[n][0], -P[n][1], -P[n][2]));
  CREW_V = { geo, meta, inverses, dir, headC: B.headC, eyeMid: B.eyeMid, forehead: B.forehead };
  return CREW_V;
}
// 서 있는 자세: 오른손에 손전등을 앞으로 들고(허리 높이), 왼팔은 늘어뜨림
POSES.crew = R => {
  rot(R, 'spine', -0.02); rot(R, 'neck', -0.03); rot(R, 'head', 0.02);
  rot(R, 'upperarm.L', 0.03, 0, -0.06); rot(R, 'forearm.L', 0.14);
  rot(R, 'thigh.L', 0, 0, -0.012); rot(R, 'thigh.R', 0, 0, 0.012);
  armIK(R, 'R', V3(0.185, 1.06, -0.27), V3(1, -0.8, 0.4), V3(0.04, -0.12, -1));
};
// 손전등(손에 쥔 짧은 원통) + 앞 렌즈 + 발광점(1·2픽셀 고정 크기 Points: 128×48 반사에서도 사라지지 않음)
function makeLamp() {
  const lamp = new THREE.Group(); lamp.name = 'crewLamp';
  const tube = new THREE.CylinderGeometry(0.016, 0.015, 0.13, 8).rotateX(-Math.PI / 2);
  const head = new THREE.CylinderGeometry(0.021, 0.017, 0.032, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.081);
  lamp.add(new THREE.Mesh(merge([tube, head]), plainM(0x1c1d1f)));
  const lensM = new THREE.MeshBasicMaterial({ color: 0x232323 }); lensM.userData.own = true;
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.018, 8).rotateY(Math.PI).translate(0, 0, -0.0975), lensM); lens.name = 'lens';
  lamp.add(lens);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.103], 3));
  const mk = (size, op, name) => {
    const m = new THREE.PointsMaterial({ color: 0xfff1d8, size, sizeAttenuation: false, transparent: true, opacity: op, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
    m.userData.own = true;
    const p = new THREE.Points(geo, m); p.name = name; p.frustumCulled = false; p.raycast = () => {}; p.renderOrder = 2;
    lamp.add(p); return p;
  };
  const core = mk(1, 1, 'lampGlow'), halo = mk(2, 0.35, 'lampHalo');   // 128×48 반사 타깃 기준(한 칸 ≈ 화면 4×6픽셀)
  const set = on => { lensM.color.setHex(on ? 0xfff3dc : 0x232323); core.visible = halo.visible = !!on; };
  set(false);
  return { lamp, set };
}
function lampOnHand(R, lamp) {
  const b = R.bones['hand.R'], hq = mq(b), hp = mp(b);
  const D = R.V.dir['hand.R'].clone().applyQuaternion(hq).normalize();
  const at = hp.clone().addScaledVector(D, 0.085).add(V3(0, -0.012, 0)), iq = hq.clone().invert();
  lamp.position.copy(at.sub(hp).applyQuaternion(iq));
  lamp.quaternion.copy(iq);   // 손전등 축 = 몸 기준 앞(-z)
  b.add(lamp);
}
// 움직임: place()가 부를 때마다 옮긴 거리만큼 걸음을 진행(멈추면 서서히 제자리), 눈높이(웅크리기)·고개 숙임을 따라감.
// 오른팔(손전등)은 걸을 때도 흔들지 않음.
const CREW_STRIDE = 1.3;   // 한 주기(두 걸음) m
function crewMotion(R, g, body) {
  const base = {}; for (const n in R.bones) base[n] = R.bones[n].quaternion.clone();
  const hip0 = R.bones.hips.position.clone(), ank0 = { L: mp(R.bones['foot.L']), R: mp(R.bones['foot.R']) };
  const st = { phase: 0, amp: 0, drop: 0, pitch: 0, last: null, t: 0, eye: null };
  const add = (n, x, y = 0, z = 0) => R.bones[n].quaternion.multiply(_qa.setFromEuler(_e.set(x, y, z, 'XYZ')));
  const restore = () => { for (const n in base) R.bones[n].quaternion.copy(base[n]); R.bones.hips.position.copy(hip0); };
  const crouch = dd => {
    const k = Math.min(1, dd / 0.5);
    R.bones.hips.position.set(hip0.x, hip0.y - dd, hip0.z + 0.16 * k);
    add('spine', -0.42 * k); add('neck', 0.18 * k); add('head', 0.22 * k);
    for (const s of ['L', 'R']) legIK(R, s, ank0[s].clone().add(V3(0, 0, -0.08 * k)), V3(0, 0, -1));
  };
  const eyeY = () => R.V.headC.clone().applyQuaternion(mq(R.bones.head)).add(mp(R.bones.head)).y;
  const solve = target => {   // 눈높이(몸 단위)가 target이 되는 엉덩이 내림
    restore(); if (target >= eyeY() - 0.004) return 0;
    let lo = 0, hi = 0.75;
    for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; restore(); crouch(m); if (eyeY() > target) lo = m; else hi = m; }
    return (lo + hi) / 2;
  };
  const pose = () => {
    restore();
    if (st.drop > 0.001) crouch(st.drop);
    const a = st.amp * (1 - 0.75 * Math.min(1, st.drop / 0.5));
    if (a > 0.003) {
      const s = Math.sin(st.phase), c = Math.cos(st.phase);
      add('thigh.L', 0.34 * s * a); add('thigh.R', -0.34 * s * a);
      add('shin.L', (-0.5 * Math.max(0, -c) - 0.05) * a); add('shin.R', (-0.5 * Math.max(0, c) - 0.05) * a);
      add('foot.L', 0.12 * Math.max(0, -s) * a); add('foot.R', 0.12 * Math.max(0, s) * a);
      add('upperarm.L', -0.22 * s * a); add('forearm.L', 0.1 * Math.max(0, -s) * a);
      add('hips', 0, 0.05 * s * a); add('chest', 0, -0.06 * s * a);
      R.bones.hips.position.y -= 0.016 * Math.abs(c) * a;
    }
    if (st.pitch) { add('neck', st.pitch * 0.35); add('head', st.pitch * 0.45); }
    g.userData.walking = a > 0.05;
  };
  // x, y(발 = 바닥 높이), z, yaw(카메라 rotation.y와 같은 값), o: { eye(카메라 높이 − 발, 기본 EYE.stand), pitch(카메라 rotation.x, 라디안) }
  g.userData.place = (x, y, z, yaw = 0, o) => {
    const now = performance.now() / 1000;
    if (st.last) {
      const dt = Math.min(0.25, Math.max(0, now - st.t)), dist = Math.hypot(x - st.last[0], z - st.last[1]);
      if (dist < 1.0) {   // 더 멀면 순간이동(체크포인트·칸 건너기): 걸음 없음
        st.phase = (st.phase + dist / CREW_STRIDE * Math.PI * 2) % (Math.PI * 2);
        const moving = dt > 1e-4 ? dist / dt > 0.25 : dist > 0.003;
        if (dt > 1e-4 || moving) st.amp += ((moving ? 1 : 0) - st.amp) * Math.min(1, (dt || 1 / 60) * 7);
      }
    }
    st.last = [x, z]; st.t = now;
    g.position.set(x, y, z); g.rotation.set(0, yaw || 0, 0);
    const eye = o && o.eye != null && isFinite(o.eye) ? +o.eye : EYE.stand;
    if (st.eye == null || Math.abs(eye - st.eye) > 0.002) { st.drop = solve(eye / body.scale.y); st.eye = eye; }
    st.pitch = o && o.pitch != null && isFinite(o.pitch) ? Math.max(-1, Math.min(1, +o.pitch)) : 0;
    pose();
  };
  g.userData.setWalk = ph => { if (ph == null || !isFinite(ph)) st.amp = 0; else { st.phase = ph; st.amp = 1; } pose(); };
}
function mhCrew(opts = {}) {
  const V = crewVariant();
  const g = new THREE.Group(); g.name = 'crew';
  const body = new THREE.Group(); body.name = 'crewBody'; g.add(body);
  const R = makeRig(V, atlasMat('crew', V, 'crew'));
  R.mesh.frustumCulled = false;   // 걷기·웅크리기로 경계구가 바뀜(인물 하나)
  body.add(R.mesh);
  g.userData.rig = R; g.userData.face = R.bones.head; g.userData.hasEyes = false;
  seniorCap(R);
  resetRig(R); POSES.crew(R); settle(R, g, 'crew', null);
  const s = EYE.stand / g.userData.headY;
  body.scale.setScalar(s);
  g.userData.headY = EYE.stand; g.userData.headFwd *= s; g.userData.height = (V.meta.height + 0.02) * s;
  const L = makeLamp(); lampOnHand(R, L.lamp);
  g.userData.setLamp = on => { L.set(on); g.userData.lamp = !!on; };
  g.userData.setLamp(!!opts.lamp);
  crewMotion(R, g, body);
  // 반사 전용 인물: 그림자를 드리우지 않음(손전등 SpotLight가 이 몸 안에 있음)
  g.traverse(c => { if (c.isMesh) { c.castShadow = false; c.receiveShadow = true; } });
  return g;
}
// 절차적 대체 crew(모델을 못 불러왔을 때): 같은 옷·모자, 걷기 없음
function crew(opts = {}) {
  const pose = { headRx: 0.04, arms: [{ rx: 0.55, rz: 0.04, eb: 0.95 }, { rx: 0.03, rz: 0.06, eb: 0.1 }] };
  const dims = { hipY: 0.9, shW: 0.18, chestR: 0.18, waistR: 0.165 };
  const g0 = person('crew', {
    dims, pose,
    mats: { top: cloth('#2b3141', 'plain'), bottom: cloth('#24262c', 'plain'), skin: plainM(0x78655a), shoes: plainM(0x121212), head: faceM('senior') },
    extra(J, d, parts) { parts.more = [[cloth('#2b3141', 'plain'), [limb(J.chest.clone().add(V(0, -0.01, 0)), J.neckTop.clone().add(V(0, -0.025, 0)), 0.068, 0.058, 8, 0.95)]]]; },
    onHead: procSeniorCap,
  });
  const g = new THREE.Group(); g.name = 'crew';
  const body = new THREE.Group(); body.name = 'crewBody';
  while (g0.children.length) body.add(g0.children[0]);
  g.add(body);
  const J = standJoints(Object.assign({}, ADULT, dims), pose), s = EYE.stand / J.head.y;
  body.scale.setScalar(s);
  const L = makeLamp(); L.lamp.position.copy(J.arms[0].tip).add(V(0, 0, -0.02)); body.add(L.lamp);
  Object.assign(g.userData, { face: g0.userData.face, hasEyes: false, headY: EYE.stand, headFwd: -J.head.z * s, height: (J.head.y + 0.16) * s });
  g.userData.setLamp = on => { L.set(on); g.userData.lamp = !!on; };
  g.userData.setLamp(!!opts.lamp);
  g.userData.place = (x, y, z, yaw = 0) => { g.position.set(x, y, z); g.rotation.set(0, yaw || 0, 0); };
  g.userData.setWalk = () => {};
  g.traverse(c => { if (c.isMesh) { c.castShadow = false; c.receiveShadow = true; } });
  return g;
}

// ── crowdSeated: 창 속 '만석' 승객(반사 전용, 2호차 4초) ──
// 스킨 없는 절차적 저폴리 + 굳은 앉은 자세. 자세 3가지(무릎에 손 / 무릎 위에 모은 손 / 고개를 조금 숙임) × InstancedMesh, 제모는 따로 한 개 → draw call 최대 4.
// 재질 하나(정점 색). 옷 부분(cloth=1)에만 인스턴스 색을 곱해 사람마다 옷 색이 다름, 얼굴은 모두 매끈한 달걀(달걀귀신).
let CROWD = null;
const CROWD_COAT = ['#34302c', '#2b2e35', '#3b3531', '#27292d', '#3e3b34', '#2f3439', '#36302f', '#2b2b30', '#3a3a36', '#302d33', '#2d3230'];
const UNIFORM_1985 = '#1c202c';
const hash01 = i => { let h = (i + 1) * 2654435761 >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13; return (h >>> 0) / 4294967296; };
const crowdMat = () => phong('crowdBody', () => {
  const m = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 0, specular: 0x000000 });
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'attribute float cloth;\n' + sh.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
#if defined( USE_INSTANCING_COLOR ) && defined( USE_COLOR )
  vColor.xyz = color.xyz * mix( vec3( 1.0 ), instanceColor.xyz, cloth );
#endif`);
  };
  m.customProgramCacheKey = () => 'unclaimed-crowd1';
  return m;
});
// [{ geo, hex | (centroid) → hex, cloth }] → position·normal·color·cloth 한 지오메트리
function colorGeo(items) {
  const P = [], N = [], C = [], K = [], col = new THREE.Color(), c3 = new THREE.Vector3();
  for (const it of items) {
    const g = it.geo.index ? it.geo.toNonIndexed() : it.geo, p = g.attributes.position.array, n = g.attributes.normal.array;
    for (let t = 0; t < p.length / 9; t++) {
      c3.set((p[t * 9] + p[t * 9 + 3] + p[t * 9 + 6]) / 3, (p[t * 9 + 1] + p[t * 9 + 4] + p[t * 9 + 7]) / 3, (p[t * 9 + 2] + p[t * 9 + 5] + p[t * 9 + 8]) / 3);
      col.set(typeof it.hex === 'function' ? it.hex(c3) : it.hex);
      for (let k = 0; k < 3; k++) { C.push(col.r, col.g, col.b); K.push(it.cloth || 0); }
    }
    P.push(...p); N.push(...n);
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  m.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  m.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  m.setAttribute('cloth', new THREE.Float32BufferAttribute(K, 1));
  m.computeBoundingSphere();
  m.userData.shared = true;
  return m;
}
function crowdGeos() {
  if (CROWD) return CROWD;
  const d = Object.assign({}, ADULT, { chestR: 0.185, waistR: 0.16 });
  const mk = o => {
    const J = sitJoints(d, Object.assign({ seatH: 0.42, lean: -0.04 }, o)), P = bodyGeo(J, d, { footFwd: -0.07 });
    // 달걀 머리: 앞은 매끈한 살빛, 뒤·정수리는 검은 머리
    const hg = new THREE.SphereGeometry(d.headR, 8, 6).scale(0.9, 1.3, 1.0).toNonIndexed();
    const hair = c => (c.z > -0.012 || c.y > 0.07) ? '#121011' : '#cfc6b8';
    const hp = hg.clone(); hp.rotateX(-J.headRx).translate(J.head.x, J.head.y, J.head.z);
    // 색은 머리 로컬 좌표로 정함(돌리기 전 기하의 삼각형 중심)
    const local = hg.attributes.position.array, hexes = [];
    for (let t = 0; t < local.length / 9; t++) hexes.push(hair(V((local[t * 9] + local[t * 9 + 3] + local[t * 9 + 6]) / 3, (local[t * 9 + 1] + local[t * 9 + 4] + local[t * 9 + 7]) / 3, (local[t * 9 + 2] + local[t * 9 + 5] + local[t * 9 + 8]) / 3)));
    let ti = 0;
    const geo = colorGeo([
      ...P.top.map(geo => ({ geo, hex: '#ffffff', cloth: 1 })),
      ...P.bottom.map(geo => ({ geo, hex: '#7c7c7c', cloth: 1 })),
      ...P.skin.map(geo => ({ geo, hex: '#b8ae9f' })),
      ...P.shoes.map(geo => ({ geo, hex: '#121212' })),
      { geo: hp, hex: () => hexes[ti++] },
    ]);
    return { geo, head: J.head.clone(), headRx: J.headRx };
  };
  CROWD = { A: mk({ hands: 'knees' }), B: mk({ hands: 'lap' }), C: mk({ hands: 'thighs', headRx: 0.3, lean: 0.02 }) };
  // 박만수의 제모(머리 A 위)
  const r = d.headR * 0.96, rz = d.headR * 1.08, cy = d.headR * 1.3 - 0.052;
  const parts = cap1985Parts(r, rz), items = [];
  for (const k in parts) for (const gg of parts[k]) items.push({ geo: gg.translate(CROWD.A.head.x, CROWD.A.head.y + cy, CROWD.A.head.z), hex: CAP_HEX[k] });
  CROWD.cap = colorGeo(items);
  return CROWD;
}
function defaultCrowd(n) { const out = []; for (let i = 0; i < n; i++) { const row = i % 2, k = Math.floor(i / 2); out.push([-3.15 + k * 0.45, 0, row ? 1.15 : -1.15, row ? 0 : Math.PI]); } return out; }
// opts: { count, positions: [[x, y(바닥), z, yaw], …](그룹 기준, 좌석 원점 규칙), capIndex(1985 제모 자리), cap:'1985'(capIndex 없이 주면 한 자리를 고름) }
//   권장: 한 번 불러 positions로 30명(draw call 4). positions 없이 count도 없으면 원점에 1명(그룹 위치·회전으로 좌석에 놓음 — 사람마다 따로 만들면 draw call도 사람 수만큼).
//   positions 없이 count만 주면 마주 보는 두 줄(z ±1.15, 0.45m 간격 — 통로 가운데에 그룹을 두면 2장 좌석 깊이와 맞음).
function crowdSeated(opts = {}) {
  const G = crowdGeos();
  const given = Array.isArray(opts.positions) && opts.positions.length;
  let seats = given ? opts.positions : opts.count > 1 ? defaultCrowd(opts.count | 0) : [[0, 0, 0, 0]];
  const n = Math.max(0, Math.min(seats.length, opts.count != null && opts.count >= 0 ? opts.count | 0 : seats.length));
  seats = seats.slice(0, n).map(s => [+s[0] || 0, +s[1] || 0, +s[2] || 0, +s[3] || 0]);
  const capIndex = opts.capIndex != null ? opts.capIndex | 0 : opts.cap ? Math.floor(n * 0.37) : -1;
  const g = new THREE.Group(); g.name = 'crowdSeated';
  const kindOf = i => i === capIndex ? 'A' : (h => h < 0.5 ? 'A' : h < 0.75 ? 'B' : 'C')(hash01(i * 3 + 1));
  const by = { A: [], B: [], C: [] }, kinds = new Array(n), mats = new Array(n), meshOf = {}, slot = new Array(n);
  for (let i = 0; i < n; i++) { kinds[i] = kindOf(i); by[kinds[i]].push(i); }
  const Q = new THREE.Quaternion(), S3 = new THREE.Vector3(), T3 = new THREE.Vector3(), col = new THREE.Color();
  for (const k of ['A', 'B', 'C']) {
    const idx = by[k]; if (!idx.length) continue;
    const m = new THREE.InstancedMesh(G[k].geo, crowdMat(), idx.length); m.name = 'crowd:' + k;
    idx.forEach((i, j) => {
      const [x, y, z, yaw] = seats[i];
      Q.setFromAxisAngle(UP, yaw);
      S3.set(0.95 + 0.1 * hash01(i + 11), 0.985 + 0.03 * hash01(i + 77), 0.96 + 0.08 * hash01(i + 31));   // 몸집만 조금씩(좌판 높이는 거의 그대로)
      mats[i] = new THREE.Matrix4().compose(T3.set(x, y, z), Q, S3);
      m.setMatrixAt(j, mats[i]);
      m.setColorAt(j, col.set(i === capIndex ? UNIFORM_1985 : CROWD_COAT[Math.floor(hash01(i + 5) * CROWD_COAT.length)]));
      slot[i] = j;
    });
    m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    m.castShadow = false; m.receiveShadow = false;
    meshOf[k] = m; g.add(m);
  }
  let cap = null;
  if (capIndex >= 0 && capIndex < n) {
    cap = new THREE.Mesh(G.cap, crowdMat()); cap.name = 'crowd:cap1985';
    mats[capIndex].decompose(cap.position, cap.quaternion, cap.scale);
    cap.castShadow = false; g.add(cap);
  }
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), hidden = new Set();
  Object.assign(g.userData, { count: n, seats: seats.map(s => s.slice()), capIndex: capIndex >= 0 && capIndex < n ? capIndex : -1, headY: G.A.head.y, height: G.A.head.y + 0.15, hasEyes: false });
  // i번째 승객 머리(판정점)의 월드 좌표
  g.userData.headAt = (i, out = new THREE.Vector3()) => {
    if (!(i >= 0 && i < n)) return null;
    g.updateWorldMatrix(true, false);
    return out.copy(G[kinds[i]].head).applyMatrix4(mats[i]).applyMatrix4(g.matrixWorld);
  };
  // i번째 승객을 숨김/보임(수칙 2로 실제 좌석에 '정해져' 빠질 때)
  g.userData.setHidden = (i, hide = true) => {
    if (!(i >= 0 && i < n)) return;
    hide ? hidden.add(i) : hidden.delete(i);
    const m = meshOf[kinds[i]]; m.setMatrixAt(slot[i], hide ? ZERO : mats[i]); m.instanceMatrix.needsUpdate = true;
    if (i === capIndex && cap) cap.visible = !hide;
  };
  g.userData.isHidden = i => hidden.has(i);
  return g;
}

// ── lostItem: 통로 덩어리가 위반 0일 때 정해지는 것 ── { type: 'umbrella' } 접힌 검은 우산이 바닥에 누움(길이 방향 x, 손잡이 -x)
function lostItem(opts = {}) {
  const type = opts.type || 'umbrella';
  if (type !== 'umbrella') console.warn('[props] lostItem: 모르는 type ' + type + ' — 우산으로');
  const g = new THREE.Group(); g.name = 'lostItem';
  const X = geo => geo.rotateZ(-Math.PI / 2);   // 원기둥 축(y) → +x
  const Y = 0.034;
  // 접힌 천: 손잡이 쪽에서 짧게 불룩해졌다가 끝으로 길게 좁아짐(주름은 면으로 — flatShading)
  const canopy = [X(new THREE.CylinderGeometry(0.034, 0.022, 0.12, 7, 1)).translate(-0.24, Y, 0), X(new THREE.CylinderGeometry(0.008, 0.034, 0.5, 7, 1)).translate(0.07, Y, 0),
    X(new THREE.CylinderGeometry(0.0365, 0.0365, 0.016, 7, 1, true)).translate(-0.12, Y, 0)];   // 여밈 띠
  const grip = [X(new THREE.CylinderGeometry(0.0055, 0.0055, 0.1, 5)).translate(-0.35, Y, 0), X(new THREE.CylinderGeometry(0.014, 0.012, 0.11, 6)).translate(-0.455, Y, 0),
    new THREE.TorusGeometry(0.032, 0.012, 4, 7, Math.PI).rotateX(-Math.PI / 2).translate(-0.51 - 0.032, Y, 0)];
  const tip = [X(new THREE.CylinderGeometry(0.003, 0.006, 0.045, 5)).translate(0.342, Y, 0)];
  const item = new THREE.Group(); item.name = 'umbrella';
  item.add(new THREE.Mesh(merge(canopy), phong('umbCanopy', () => new THREE.MeshPhongMaterial({ color: 0x141416, flatShading: true, shininess: 0, specular: 0x000000 }))));
  item.add(new THREE.Mesh(merge(grip), plainM(0x1d1712)), new THREE.Mesh(merge(tip), plainM(0x6a6c6e)));
  // 불룩한 곳과 손잡이 고리가 바닥에 닿게 조금 기울임(끝 꼭지는 살짝 뜸)
  item.position.set(-0.18, 0, 0); for (const c of item.children) c.position.x += 0.18; item.rotation.z = 0.045; item.position.y = -0.002;
  g.add(item);
  Object.assign(g.userData, { type: 'umbrella', headY: 0.04, height: 0.075 });
  shadeAll(g);
  return g;
}

// ── phone: 2000년대 폴더폰(접힘) ── 원점 = 바닥면 가운데, 길이 방향 z(경첩 +z), 바깥 작은 창이 위(+y). 좌석 위에 둘 땐 y = 좌판 윗면.
let PHONE_TEX = null;
function phoneScreenTex() {   // 바깥 창(12×8): 희미한 흰빛 바탕에 시계·봉투 자국(읽히지 않는 픽셀 몇 개)
  if (PHONE_TEX) return PHONE_TEX;
  const cv = document.createElement('canvas'); cv.width = 12; cv.height = 8;
  const x = cv.getContext('2d');
  x.fillStyle = '#b9c4cc'; x.fillRect(0, 0, 12, 8);
  x.fillStyle = '#d2dbe1'; x.fillRect(1, 1, 10, 3);
  x.fillStyle = '#7f8b94'; for (const i of [2, 3, 5, 7, 8]) x.fillRect(i, 2, 1, 1);   // 03:15
  x.fillRect(4, 5, 4, 2); x.fillStyle = '#a3afb8'; x.fillRect(5, 5, 2, 1);           // 봉투(문자)
  PHONE_TEX = new THREE.CanvasTexture(cv); PHONE_TEX.colorSpace = THREE.SRGBColorSpace; PHONE_TEX.magFilter = PHONE_TEX.minFilter = THREE.NearestFilter; PHONE_TEX.generateMipmaps = false;
  return PHONE_TEX;
}
function phone(opts = {}) {
  const g = new THREE.Group(); g.name = 'phone';
  const W = 0.047, T = 0.011, L = 0.082, zc = -0.004;
  g.add(new THREE.Mesh(merge([boxAt(V(0, T / 2, zc), W, T, L)]), plainM(0x46494e)));                                  // 아래 몸체(자판 쪽)
  g.add(new THREE.Mesh(merge([boxAt(V(0, T * 1.5 + 0.0006, zc), W - 0.001, T, L - 0.002)]), plainM(0x5a5e64)));       // 위 덮개
  g.add(new THREE.Mesh(merge([boxAt(V(0, T + 0.0003, zc), W + 0.0004, 0.0012, L + 0.0004),
    new THREE.CylinderGeometry(T * 0.98, T * 0.98, W - 0.006, 8).rotateZ(Math.PI / 2).translate(0, T, zc + L / 2),           // 경첩
    new THREE.PlaneGeometry(0.03, 0.023).rotateX(-Math.PI / 2).translate(0, T * 2 + 0.0008, 0.012)]), plainM(0x18191c)));  // 이음매 + 창 테두리
  const litM = new THREE.MeshBasicMaterial({ map: phoneScreenTex(), color: 0xd0d0d0 }); litM.userData.own = true;
  const offM = new THREE.MeshBasicMaterial({ color: 0x0b0c0e }); offM.userData.own = true;
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.024, 0.017).rotateX(-Math.PI / 2).translate(0, T * 2 + 0.0012, 0.012), litM); scr.name = 'screen';
  g.add(scr);
  // 어둠 속에서도 '켜진 휴대폰'이 한 점으로 읽히게: 1픽셀 고정 크기 빛 + 3픽셀 아주 옅은 번짐
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute([0, T * 2 + 0.004, 0.012], 3));
  const pts = [[1, 0.85], [3, 0.12]].map(([size, op]) => {
    const m = new THREE.PointsMaterial({ color: 0xdfe7ee, size, sizeAttenuation: false, transparent: true, opacity: op, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
    m.userData.own = true;
    const p = new THREE.Points(pg, m); p.frustumCulled = false; p.raycast = () => {}; p.renderOrder = 2; p.name = 'screenGlow'; g.add(p); return p;
  });
  g.userData.setLit = on => { on = !!on; scr.material = on ? litM : offM; for (const p of pts) p.visible = on; g.userData.lit = on; };
  g.userData.setLit(opts.lit !== false);
  Object.assign(g.userData, { headY: T * 2, height: T * 2 + 0.001 });
  shadeAll(g);
  scr.castShadow = false;
  return g;
}

// ═════════════════════════════════════════════════════════════
// 「막차 이후」(hunt) — '그것' makeFigure('it') · 작은 물건 makeItem(kind)
// ═════════════════════════════════════════════════════════════
// '그것': 손님과 같은 몸(guest 체형: 늘인 목·팔, 무릎 아래까지 오는 손)을 조금 더 길고 마르게(IT.sx·IT.sy),
//   얼굴 앞쪽을 평활해 매끈한 달걀(눈·코·입 자리 없음). 완전 검정(VOID) → 손전등을 받아도 구멍.
//   뼈대가 있다: 모델(figures.glb guest를 평활) / 대체(절차적 원기둥 몸을 같은 이름의 뼈 21개에 붙인 스킨 메시) 둘 다 같은 자세·걸음 코드.
//   userData.setWalk(phase | null)            무겁고 조금 불규칙한 걸음(절뚝: 왼발 보폭이 짧고 오른발은 끌림, 오른발을 디딜 때 더 가라앉음).
//                                             한 주기(2π) = 두 걸음, 발이 닿는 때 = userData.stepPhase [π/2 왼발, 3π/2 오른발],
//                                             한 주기에 가는 거리 = userData.stride { walk, run }(m) → phase += 간 거리 / stride × 2π
//   userData.setRun(on | 0..1, blend = 0.2)   앞으로 숙이고 무릎을 굽힘, 긴 팔이 늘어져 크게 흔들림, 보폭이 김. blend초(시상수)에 걸쳐 바뀜(0 = 바로).
//                                             (setWalk·setListen을 부를 때마다 따라감 — 매 프레임 setWalk를 부르면 부드럽게)
//   userData.setListen(0..1, side = 1)        귀 기울임: 고개가 옆으로 꺾이고(1 = 약 35°) 앞으로 조금. side +1 = 몸의 왼쪽(-x)으로, -1 = 오른쪽
//   userData.headY(지금 자세의 머리 판정점 높이, 자세를 바꿀 때마다 갱신) · headFwd · headAt(out) 머리 판정점의 월드 좌표 ·
//   userData.setSheen(on)                     (잡히는 순간 바로 앞 얼굴용) 완전 검정 → 아주 검은 젖은 살갗: 손전등을 받으면 매끈한 곡면만 희미하게. 기본 off
//   height · walking · running · listening · procedural(대체 모델이면 true) · dispose()(뼈 텍스처만, 몸 지오메트리는 공용)
const IT = { sx: 0.93, sy: 1.05, headK: 1.0, stride: { walk: 1.5, run: 2.6 } };
const IT_WET = () => phong('itWet', () => new THREE.MeshPhongMaterial({ color: 0x060606, specular: 0x3c3a38, shininess: 22 }));
let EGG_GUEST = null, PROC_IT = null;
function itVariantMH() {
  if (EGG_GUEST) return EGG_GUEST;
  const B = ASSETS.guest, hd = B.meta.head;
  EGG_GUEST = smoothFace(B, (x, y, z, b) => b === 'head' && y > hd.collar + 0.04 && y < hd.crown - hd.hairDrop[0] && z < hd.zc - 0.01);   // 얼굴 앞(턱~이마)
  return EGG_GUEST;
}
// figures.glb 뼈 이름·순서(build_figs.py RB)
const RIG_BONES = ['hips', 'spine', 'chest', 'neck', 'head',
  ...['L', 'R'].flatMap(s => ['shoulder', 'upperarm', 'forearm', 'hand', 'fingers'].map(n => n + '.' + s)),
  ...['L', 'R'].flatMap(s => ['thigh', 'shin', 'foot'].map(n => n + '.' + s))];
// 절차적 '그것'(모델을 못 불러왔을 때): 손님 절차적 몸(원기둥)을 쉼 자세(똑바로 서서 팔을 늘어뜨림)로 짓고 위 뼈 21개에 붙임.
// 정점마다 자기 부위 뼈 + 관절 근처는 부모·자식 뼈와 반반 → 굽혀도 관절이 갈라지지 않음. 공용(한 번만, 지우지 않음)
function procItVariant() {
  if (PROC_IT) return PROC_IT;
  const d = Object.assign({}, GUEST, { headR: 0.082, neck: 0.13 });
  const J = standJoints(d, { arms: [{ rx: 0, rz: 0.07, eb: 0.02 }, { rx: 0, rz: 0.07, eb: 0.02 }] });
  const top = J.chest, P = {};
  P.hips = J.pel.clone(); P.spine = J.pel.clone().add(V(0, d.torso * 0.3, 0)); P.chest = J.pel.clone().add(V(0, d.torso * 0.62, 0));
  P.neck = top.clone().add(V(0, 0.01, 0)); P.head = J.neckTop.clone();
  const arm = { R: J.arms[0], L: J.arms[1] }, leg = { R: J.legs[0], L: J.legs[1] };   // standJoints: [0] = +x = 몸의 오른쪽
  for (const s of ['L', 'R']) {
    const sx = s === 'L' ? -1 : 1, A = arm[s], G = leg[s];
    P['shoulder.' + s] = top.clone().add(V(sx * 0.035, -0.04, 0));
    P['upperarm.' + s] = A.sh.clone(); P['forearm.' + s] = A.el.clone(); P['hand.' + s] = A.wr.clone(); P['fingers.' + s] = A.wr.clone().lerp(A.tip, 0.5);
    P['thigh.' + s] = G.hip.clone(); P['shin.' + s] = G.kn.clone(); P['foot.' + s] = G.an.clone();
  }
  const bi = n => RIG_BONES.indexOf(n), pos = [], nrm = [], sI = [], sW = [];
  const push = (g, wf) => {
    g = g.index ? g.toNonIndexed() : g;
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), [ids, ws] = wf(x, y, z);
      pos.push(x, y, z); nrm.push(n.getX(i), n.getY(i), n.getZ(i));
      for (let k = 0; k < 4; k++) { sI.push(ids[k] != null ? bi(ids[k]) : 0); sW.push(ws[k] || 0); }
    }
  };
  // 부위 하나: a→b 축으로 투영한 t가 0 근처면 부모와, 1 근처면 자식과 반반
  const part = (g, main, a, b, parent, child) => {
    const ab = b.clone().sub(a), L2 = ab.lengthSq();
    push(g, (x, y, z) => {
      const t = Math.min(1, Math.max(0, ((x - a.x) * ab.x + (y - a.y) * ab.y + (z - a.z) * ab.z) / L2));
      const wc = child ? 0.5 * smooth(0.8, 1.0, t) : 0, wp = parent ? 0.5 * (1 - smooth(0, 0.2, t)) : 0;
      return [[main, child, parent], [1 - wc - wp, wc, wp]];
    });
  };
  // 몸통: 골반·허리·가슴 세 뼈를 높이로 나눔
  const base = J.pel.clone().add(V(0, -0.08, 0)), tt = top.clone().add(V(0, 0.03, 0)), h0 = base.y, h1 = tt.y;
  const tS = (P.spine.y - h0) / (h1 - h0), tC = (P.chest.y - h0) / (h1 - h0);
  push(limb(base, tt, d.waistR, d.chestR, 8, d.depth, 6), (x, y) => {
    const t = (y - h0) / (h1 - h0), wh = 1 - smooth(tS - 0.08, tS + 0.06, t), wc = smooth(tC - 0.08, tC + 0.06, t);
    return [['hips', 'spine', 'chest'], [wh, Math.max(0, 1 - wh - wc), wc]];
  });
  part(limb(top, J.neckTop, 0.046, 0.04, 6, 1, 2), 'neck', top, J.neckTop, 'chest', 'head');
  push(new THREE.SphereGeometry(d.headR, 9, 7).scale(0.9, 1.28, 1.02).translate(J.head.x, J.head.y + 0.012, J.head.z), () => [['head'], [1]]);
  for (const s of ['L', 'R']) {
    const A = arm[s], G = leg[s];
    part(limb(P['shoulder.' + s], A.sh, 0.055, d.armR, 6), 'shoulder.' + s, P['shoulder.' + s], A.sh, 'chest', 'upperarm.' + s);
    part(limb(A.sh, A.el, d.armR, d.armR * 0.88, 6, 1, 2), 'upperarm.' + s, A.sh, A.el, 'shoulder.' + s, 'forearm.' + s);
    part(limb(A.el, A.wr, d.foreR, d.foreR * 0.85, 6, 1, 2), 'forearm.' + s, A.el, A.wr, null, 'hand.' + s);
    part(handGeo(A.wr, A.tip, 0.045, 0.028), 'hand.' + s, A.wr, A.tip, null, null);
    part(limb(G.hip, G.kn, d.thighR, d.thighR * 0.82, 6, 1, 2), 'thigh.' + s, G.hip, G.kn, 'hips', 'shin.' + s);
    part(limb(G.kn, G.an, d.shinR, d.shinR * 0.75, 6, 1, 2), 'shin.' + s, G.kn, G.an, null, 'foot.' + s);
    push(boxAt(V(G.an.x, 0.036, G.an.z - 0.08), 0.088, 0.07, 0.25), () => [['foot.' + s], [1]]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sI, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sW, 4));
  geo.computeBoundingSphere();
  geo.userData.shared = true;
  const pivots = {}; for (const n of RIG_BONES) pivots[n] = P[n].toArray();
  const dir = {};
  for (const s of ['L', 'R']) { const A = arm[s]; dir['upperarm.' + s] = A.el.clone().sub(A.sh); dir['forearm.' + s] = A.wr.clone().sub(A.el); dir['hand.' + s] = A.tip.clone().sub(A.wr); }
  PROC_IT = { geo, meta: { bones: RIG_BONES, pivots, height: J.head.y + d.headR * 1.28 }, inverses: RIG_BONES.map(n => new THREE.Matrix4().makeTranslation(-P[n].x, -P[n].y, -P[n].z)),
    dir, headC: J.head.clone().sub(P.head), procedural: true };
  return PROC_IT;
}
// 서 있는 기본 자세: 어깨를 조금 앞으로·위로 움츠리고, 고개는 앞으로 빼서 살짝 떨굼, 긴 팔은 몸에서 조금 떨어져 곧게 늘어짐
POSES.it = R => {
  rot(R, 'spine', -0.05); rot(R, 'chest', -0.1); rot(R, 'neck', -0.24); rot(R, 'head', 0.08, 0, 0.05);
  rot(R, 'shoulder.L', 0, -0.08, -0.03); rot(R, 'shoulder.R', 0, 0.08, 0.03);
  rot(R, 'upperarm.L', 0.05, 0, -0.06); rot(R, 'forearm.L', 0.05); rot(R, 'upperarm.R', 0.04, 0, 0.06); rot(R, 'forearm.R', 0.03);
};
// 움직임: 기본 자세(base) 위에 숙임(달리기) → 걸음 → 귀 기울임을 차례로 얹음. 상태가 바뀔 때마다 처음부터 다시 계산(누적 오차 없음)
function itMotion(R, g, body) {
  const base = {}; for (const n in R.bones) base[n] = R.bones[n].quaternion.clone();
  const hip0 = R.bones.hips.position.clone();
  const legLen = s => restDir(R.V, 'thigh.' + s, 'shin.' + s).length() + restDir(R.V, 'shin.' + s, 'foot.' + s).length();
  const Lg = (legLen('L') + legLen('R')) / 2;
  const st = { phase: null, run: 0, runT: 0, tau: 0.2, listen: 0, side: 1, t: 0, hunch: 0 };
  const add = (n, x, y = 0, z = 0) => { if (x || y || z) R.bones[n].quaternion.multiply(_qa.setFromEuler(_e.set(x, y, z, 'XYZ'))); };
  const hc = new THREE.Vector3(), clamp01 = v => Math.min(1, Math.max(0, +v || 0));
  const pose = () => {
    const now = performance.now() / 1000, dt = st.t ? Math.min(1, Math.max(0, now - st.t)) : 1; st.t = now;
    st.run += (st.runT - st.run) * (st.tau > 0 ? 1 - Math.exp(-dt / st.tau) : 1);
    if (Math.abs(st.runT - st.run) < 1e-3) st.run = st.runT;
    for (const n in base) R.bones[n].quaternion.copy(base[n]);
    const r = st.run, w = st.phase != null;
    // 숙임(달리기): 허리·가슴을 앞으로(약 25°), 목을 앞으로 빼고 고개는 조금 듦, 무릎을 굽혀 낮아짐
    add('spine', -0.2 * r); add('chest', -0.24 * r); add('neck', 0.2 * r); add('head', 0.06 * r);
    let drop = 0.035 * r;
    if (w) {
      const p0 = st.phase, ph = p0 + 0.16 * Math.sin(2 * p0);   // 무거운 걸음: 디딘 뒤 느렸다 빨라짐(발이 닿는 때는 그대로)
      const s = Math.sin(ph), c = Math.cos(ph), vary = 1 + 0.1 * Math.sin(p0 * 0.37 + 1.3);   // 걸음마다 조금씩 다른 보폭
      const A = (0.3 + 0.26 * r) * vary;
      const leg = (side, s1, c1, k, drag) => {
        const th = A * k * s1 + 0.12 * r, swing = Math.max(0, c1);      // swing: 다리가 앞으로 나가는 중(무릎을 굽힘)
        const kn = -((0.48 + 0.6 * r) * k * Math.pow(swing, 1.3) + 0.04 + 0.24 * r);
        add('thigh.' + side, th); add('shin.' + side, kn);
        add('foot.' + side, (drag ? -0.14 : 0.06) * swing - (th + kn));   // 발바닥은 바닥과 나란히(디딘 발), 끄는 발은 나가는 동안 발끝이 처짐
      };
      leg('L', s, c, 0.86, false);   // 왼발: 보폭이 짧음
      leg('R', -s, -c, 1.0, true);   // 오른발: 덜 들고 끌림
      // 무게: 디딜 때 가라앉음(오른발을 디딜 때 더 — 절뚝임), 골반이 디딘 쪽으로 기울고, 고개가 늦게 따라 끄덕임
      drop += Lg * (1 - Math.cos(A * Math.abs(s))) * (1 - 0.45 * r) * (s < 0 ? 1.25 : 1) + 0.012 * Math.pow(s, 4);
      add('hips', 0, 0.07 * s, 0.05 * c);
      add('spine', 0.03 * Math.sin(2 * ph - 0.6), 0, -0.04 * c);
      add('chest', 0, -0.08 * s * (1 + r));
      add('neck', 0.05 * Math.sin(2 * ph - 1.1) * (1 + r));
      // 팔: 긴 팔이 다리와 엇갈려 흔들리고 아래팔·손은 늦게 따라옴. 달릴 때는 숙인 만큼 앞으로(땅 쪽으로 늘어진 채) 크게
      const sw = 0.1 + 0.36 * r;
      for (const [side, off, sx] of [['L', Math.PI, -1], ['R', 0, 1]]) {
        const ap = ph + off;
        add('upperarm.' + side, 0.44 * r + sw * Math.sin(ap), 0, sx * 0.1 * r);
        add('forearm.' + side, 0.05 + 0.16 * r + sw * 0.7 * (0.5 + 0.5 * Math.sin(ap - 0.9)));
        add('hand.' + side, 0.12 * sw * Math.sin(ap - 1.4));
      }
    } else if (r > 0) {   // 숙인 채 멈춤
      for (const [side, sx] of [['L', -1], ['R', 1]]) { add('upperarm.' + side, 0.44 * r, 0, sx * 0.1 * r); add('forearm.' + side, 0.16 * r); }
      for (const side of ['L', 'R']) { add('thigh.' + side, 0.12 * r); add('shin.' + side, -0.28 * r); add('foot.' + side, 0.13 * r); }
    }
    // 귀 기울임: 가슴 조금 → 목 → 고개 순서로 옆으로 꺾임(합 약 0.61rad = 35°), 앞으로 숙이며 귀가 위로
    const l = st.listen, sd = st.side;
    if (l > 0) { add('chest', 0, 0, 0.05 * sd * l); add('neck', -0.08 * l, 0.04 * sd * l, 0.2 * sd * l); add('head', -0.12 * l, 0.1 * sd * l, 0.36 * sd * l); }
    // 웅크림(escape: 천 밑): 무릎을 조금 굽히고 고개를 떨굼(몸통은 곧게 — 숙이면 머리가 천 밖으로 나옴). 나머지 높이는 coverIt이 몸을 눌러 맞춤
    // → 천이 벗겨지며 1 → 0으로 일어섬(눌린 몸이 펴지며 키 1.96m까지)
    const hu = st.hunch;
    if (hu > 0) {
      add('chest', -0.05 * hu); add('neck', -0.25 * hu); add('head', -0.2 * hu);
      for (const [side, sx] of [['L', -1], ['R', 1]]) { add('upperarm.' + side, 0.06 * hu, 0, -sx * 0.2 * hu); add('forearm.' + side, 0.02 * hu); }
      for (const side of ['L', 'R']) { add('thigh.' + side, 0.25 * hu); add('shin.' + side, -0.5 * hu); add('foot.' + side, 0.25 * hu); }
      drop += Lg * (1 - Math.cos(0.25 * hu));
    }
    R.bones.hips.position.set(hip0.x, hip0.y - drop, hip0.z);
    hc.copy(R.V.headC).multiply(R.bones.head.scale).applyQuaternion(mq(R.bones.head)).add(mp(R.bones.head));
    Object.assign(g.userData, { headY: hc.y * body.scale.y, headFwd: -hc.z * body.scale.z, headSide: hc.x * body.scale.x, walking: w, running: st.runT >= 0.5, listening: l });
  };
  g.userData.setWalk = ph => { st.phase = ph == null || !isFinite(ph) ? null : +ph; pose(); };
  g.userData.setRun = (on, blend = 0.2) => { st.runT = typeof on === 'number' ? clamp01(on) : on ? 1 : 0; st.tau = Math.max(0, +blend || 0); pose(); };
  g.userData.setListen = (k, side) => { st.listen = clamp01(k); if (side) st.side = side < 0 ? -1 : 1; pose(); };
  g.userData.setHunch = k => { st.hunch = clamp01(k); pose(); };
  g.userData.headAt = (out = new THREE.Vector3()) => { body.updateWorldMatrix(true, false); return out.copy(hc).applyMatrix4(body.matrixWorld); };
  g.userData.stepPhase = [Math.PI / 2, Math.PI * 1.5];
  g.userData.stride = Object.assign({}, IT.stride);
  pose();
}
function itFigure(V, opts = {}) {
  const g = new THREE.Group(); g.name = 'it';
  const body = new THREE.Group(); body.name = 'itBody'; body.scale.set(IT.sx, IT.sy, IT.sx); g.add(body);
  const R = makeRig(V, VOID());
  R.mesh.frustumCulled = false;   // 걷기·달리기로 몸 모양이 크게 바뀜(한 마리뿐)
  body.add(R.mesh);
  resetRig(R); POSES.it(R); R.bones.head.scale.setScalar(IT.headK); settle(R, g, 'it', null);
  Object.assign(g.userData, { rig: R, face: R.bones.head, hasEyes: false, procedural: !!V.procedural, height: skinnedBox(R).max.y * IT.sy });
  // 잡히는 순간(바로 앞 얼굴)용: 완전 검정 대신 아주 검고 젖은 살갗 — 손전등을 받으면 매끈한 곡면(눈·입 없음)만 희미하게 읽힘. 끄면 다시 구멍
  g.userData.setSheen = on => { R.mesh.material = on ? IT_WET() : VOID(); g.userData.sheen = !!on; };
  itMotion(R, g, body);
  g.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = false; } });
  if (opts && opts.covered) coverIt(g, body, opts);   // escape: 천을 뒤집어쓴 채 잠듦(아래 escape 절)
  return g;
}

// ── 작은 물건 makeItem(kind, opts) ──
// 'fuse'|'key'|'card'|'can'|'bottle'|'note'|'scrap' → THREE.Group. 원점 = 놓인 면의 가운데(y 0 = 바닥·선반 윗면), 저폴리 MeshPhong.
// 손전등에 걸리는 색 한 점: 퓨즈 빨간 띠 · 열쇠 노란 꼬리표(놋쇠 열쇠) · 사원증 파란 목걸이 줄 · 캔 주황 · 병 초록 유리(소주병) · 메모 파란 볼펜 · 조각 빨간 펜 밑줄.
// 쇠·유리·플라스틱(fuse·key·card·can·bottle)은 손전등 원뿔 안 8m 안에서 1픽셀 반짝임(userData.glint)이 맺힘 — 어둠 속에서도 '뭔가 있다'가 읽히게.
// opts: { lying }(can·bottle을 눕힘, 길이 방향 x), { seed }(캔 찌그러짐 0·1·2).
// userData: kind, height, size [x, y, z](놓인 모습의 상자), center(판정점, 로컬 [x, y, z]), lying, glint, dispose()
// 지오메트리·재질·텍스처는 종류마다 한 번 만들어 공용(dispose에서 안 지움). 반짝임 점만 물건마다(dispose에서 지움)
export const ITEM_KINDS = ['fuse', 'key', 'card', 'can', 'bottle', 'note', 'scrap', 'trackKey', 'log'];   // trackKey·log = escape(아래 escape 절)
const _itemTex = new Map(), _itemGeo = new Map();
function itemTex(name, w, h, draw) {
  let t = _itemTex.get(name); if (t) return t;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const x = cv.getContext('2d'); x.imageSmoothingEnabled = false;
  let sd = 11; for (const ch of name) sd = (sd * 31 + ch.charCodeAt(0)) % 2147483646; sd += 1;
  const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  draw(x, w, h, rnd);
  t = new THREE.CanvasTexture(cv); t.name = 'item:' + name; t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  _itemTex.set(name, t);
  return t;
}
const itemM = (key, o) => phong('item:' + key, () => new THREE.MeshPhongMaterial(Object.assign({ shininess: 0, specular: 0x000000 }, o)));
const ITEM_M = {
  steel: () => itemM('steel', { color: 0xa4a8ab, shininess: 30, specular: 0x4a4a4a }),
  dark: () => phong('item:dark', () => new THREE.MeshBasicMaterial({ color: 0x0b0b0c })),
};
const speck = (x, w, h, n, cols, rnd) => { for (let i = 0; i < n; i++) { x.fillStyle = cols[i % cols.length]; x.fillRect(rnd() * w | 0, rnd() * h | 0, 1, 1); } };
// 퓨즈: 굵은 세라믹 통(흰빛) + 빨간 띠 + 양 끝 쇠 마개·납작한 단자. 옆으로 누움(길이 방향 x)
function fuseItem() {
  const r = 0.017, L = 0.072, capR = 0.0185, capL = 0.015, y = capR, X = g => g.rotateZ(Math.PI / 2);
  const body = X(new THREE.CylinderGeometry(r, r, L, 10, 1, true)).translate(0, y, 0);
  const band = X(new THREE.CylinderGeometry(r + 0.0007, r + 0.0007, 0.016, 10, 1, true)).translate(0, y, 0);
  const caps = [-1, 1].map(s => X(new THREE.CylinderGeometry(capR, capR, capL, 10)).translate(s * (L / 2 + capL / 2 - 0.003), y, 0));
  const tabs = [-1, 1].map(s => boxAt(V(s * (L / 2 + capL + 0.007), y, 0), 0.02, 0.003, 0.013));
  return { parts: [[[body], itemM('ceramic', { color: 0xd8d3c4 })], [[band], itemM('fuseRed', { color: 0xc8261c })], [[...caps, ...tabs], ITEM_M.steel()]],
    size: [L + 2 * capL + 0.03, 2 * capR, 2 * capR], glint: [L / 2 + capL * 0.4, 2 * capR + 0.003, 0] };
}
// 셔터 열쇠: 놋쇠(둥근 머리 + 몸통 + 톱니) — 쇠 고리 — 노란 플라스틱 꼬리표(검은 번호 칸). 바닥에 누움.
// 실물보다 1.3배쯤 크게(저해상도에서 열쇠 모양이 읽히게), 손전등에 걸리는 색 = 노란 꼬리표
function keyItem() {
  const T = 0.0034, y = T / 2, brass = itemM('brass', { color: 0xc99d3a, shininess: 40, specular: 0x6a5420 });
  const bow = new THREE.CylinderGeometry(0.017, 0.017, T, 12).translate(0, y, 0);
  const shank = boxAt(V(0.047, y, 0), 0.064, T, 0.0105);
  const bits = [0, 1, 2].map(i => boxAt(V(0.038 + i * 0.014, y, 0.0085), 0.008, T, 0.006 + (i % 2) * 0.004));
  const hole = new THREE.CylinderGeometry(0.0045, 0.0045, T + 0.0008, 8).translate(-0.005, y, 0);
  const ring = new THREE.TorusGeometry(0.014, 0.002, 4, 14).rotateX(Math.PI / 2).translate(-0.03, 0.002, 0);
  const tag = new THREE.BoxGeometry(0.058, 0.004, 0.03).rotateY(0.35).translate(-0.072, 0.002, 0.016);
  const tagM = itemM('tag', { map: itemTex('keyTag', 12, 8, (x, w, h, rnd) => {
    x.fillStyle = '#dcb321'; x.fillRect(0, 0, w, h); speck(x, w, h, 10, ['#c9a31b', '#e8c43a'], rnd);
    x.fillStyle = '#f1ead8'; x.fillRect(4, 2, 7, 4);                     // 흰 번호 칸
    x.fillStyle = '#2a2824'; x.fillRect(5, 3, 2, 2); x.fillRect(8, 3, 2, 2);
    x.fillStyle = '#8f7414'; x.fillRect(1, 3, 2, 2);                     // 고리 구멍
  }) });
  return { parts: [[[bow, shank, ...bits], brass], [[hole], ITEM_M.dark()], [[ring], ITEM_M.steel()], [[tag], tagM]],
    size: [0.19, 0.0045, 0.06], glint: [0.04, T + 0.003, 0] };
}
// 사원증: 흰 카드(쑥색 머리띠·사진·글줄·바코드) + 쇠 집게 + 파란 목걸이 줄(바닥에 고리 모양으로 늘어짐). 카드 위쪽(-z)에 줄
function ribbonGeo(pts, w, y) {
  const P = [], N = [], UV = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz) || 1;
    const nx = -tz / l * w / 2, nz = tx / l * w / 2, [x, z] = pts[i];
    P.push(x + nx, y, z + nz, x - nx, y, z - nz); N.push(0, 1, 0, 0, 1, 0); UV.push(0, i / (n - 1), 1, i / (n - 1));
  }
  const idx = []; for (let i = 0; i < n - 1; i++) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setIndex(idx);
  return g;
}
function cardItem() {
  const W = 0.054, H = 0.086, T = 0.0016, cz = 0.03, top = cz - H / 2;
  const card = new THREE.BoxGeometry(W, T, H).translate(0, T / 2, cz);
  const clip = boxAt(V(0, 0.0022, top - 0.006), 0.013, 0.0044, 0.015);
  const pts = [];
  for (let i = 0; i <= 30; i++) {   // 집게에서 나가 고리를 그리며 다시 집게로(물방울 모양 + 조금 비뚤게)
    const th = i / 30 * Math.PI * 2, x = 0.085 * Math.sin(th) + 0.012 * Math.sin(3 * th + 1), z = top - 0.012 - 0.14 * (1 - Math.cos(th)) + 0.01 * Math.sin(2 * th);
    pts.push([x * (0.6 + 0.4 * Math.sin(th / 2)), z]);
  }
  const ribbon = ribbonGeo(pts, 0.015, 0.0008);
  const face = itemM('card', { map: itemTex('card', 12, 20, (x, w, h, rnd) => {
    x.fillStyle = '#e6e4dc'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#7a8a52'; x.fillRect(0, 0, w, 3);                       // 0호선 쑥색 머리띠
    x.fillStyle = '#55585e'; x.fillRect(1, 5, 4, 6); x.fillStyle = '#7d8086'; x.fillRect(2, 6, 2, 2);   // 사진(흐림)
    x.fillStyle = '#3a3a3e'; x.fillRect(6, 6, 5, 1); x.fillRect(6, 8, 4, 1); x.fillRect(1, 13, 9, 1); x.fillRect(1, 15, 6, 1);
    x.fillStyle = '#2b2b2b'; for (let i = 1; i < w - 1; i += rnd() < 0.5 ? 1 : 2) x.fillRect(i, 17, 1, 2);   // 바코드
  }) });
  const lanyard = itemM('lanyard', { color: 0x2c5fbf, side: THREE.DoubleSide });
  return { parts: [[[card], face], [[clip], ITEM_M.steel()], [[ribbon], lanyard]], size: [0.18, 0.004, 0.37], glint: [0, 0.0048, top - 0.006], center: [0, 0.002, cz] };
}
// 찌그러진 음료 캔(가짜 상표: 바랜 주황 + 흰 물결 띠). seed마다 눌린 자리가 다름
function canItem(seed) {
  const r = 0.033, h = 0.122, R = lcgP(77 + seed * 131);
  const body = new THREE.CylinderGeometry(r, r, h - 0.016, 14, 6, true).translate(0, h / 2, 0);
  const p = body.attributes.position, dents = [[R() * Math.PI * 2, h * (0.32 + 0.3 * R()), 0.42, 0.6], [R() * Math.PI * 2, h * (0.5 + 0.3 * R()), 0.2, 0.4]];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ang = Math.atan2(z, x);
    let k = 1;
    for (const [a0, yd, depth, wid] of dents) { let da = Math.abs(ang - a0) % (Math.PI * 2); if (da > Math.PI) da = Math.PI * 2 - da; k -= depth * Math.exp(-((da / wid) ** 2) - ((y - yd) / 0.024) ** 2); }
    p.setXYZ(i, x * k, y + (y > h * 0.7 ? -0.004 * (1 - k) : 0), z * k);
  }
  body.computeVertexNormals();
  const ends = [new THREE.CylinderGeometry(r * 0.84, r, 0.008, 14).translate(0, h - 0.004, 0), new THREE.CylinderGeometry(r, r * 0.86, 0.008, 14).translate(0, 0.004, 0)];
  const label = itemM('canLabel', { map: itemTex('canLabel', 16, 8, (x, w, h2, rnd) => {
    x.fillStyle = '#c9562b'; x.fillRect(0, 0, w, h2); speck(x, w, h2, 18, ['#b84c25', '#d4643a'], rnd);
    x.fillStyle = '#e8dfcc'; for (let i = 0; i < w; i++) x.fillRect(i, 3 + (Math.sin(i * 0.8) > 0.3 ? 1 : 0), 1, 2);   // 흰 물결 띠
    x.fillStyle = '#8e3516'; x.fillRect(0, h2 - 1, w, 1);
  }) });
  return { parts: [[[body], label], [ends, itemM('alu', { color: 0xb3b6b8, shininess: 30, specular: 0x505050 })]], size: [2 * r, h, 2 * r], radius: r, glint: [r * 0.5, h + 0.003, -r * 0.3] };
}
const lcgP = s => { let v = (s >>> 0) || 1; return () => (v = (Math.imul(v, 1664525) + 1013904223) >>> 0) / 4294967296; };
// 초록 유리병(소주병 모양, 상표 없음): 몸통 → 어깨 → 긴 목 + 초록 쇠 뚜껑
function bottleItem() {
  const prof = [[0, 0], [0.028, 0], [0.031, 0.006], [0.031, 0.118], [0.029, 0.132], [0.021, 0.152], [0.0142, 0.17], [0.0128, 0.19], [0.0136, 0.193]].map(([a, b]) => new THREE.Vector2(a, b));
  const glass = new THREE.LatheGeometry(prof, 12);
  const cap = new THREE.CylinderGeometry(0.0145, 0.0145, 0.016, 12).translate(0, 0.2, 0);
  return { parts: [[[glass], itemM('glassGreen', { color: 0x2f7e40, shininess: 70, specular: 0x6f9a7a })], [[cap], itemM('capGreen', { color: 0x3f6d3a, shininess: 20, specular: 0x303030 })]],
    size: [0.062, 0.208, 0.062], radius: 0.031, glint: [-0.017, 0.15, -0.019] };
}
// 반으로 접은 메모(윗장이 조금 들림, 접힌 선 = -z). 크림색 종이 + 파란 볼펜 글줄
function noteItem() {
  const W = 0.1, D = 0.072, open = 0.42;
  const bottom = new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2).translate(0, 0.0007, 0);
  const upper = new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2).translate(0, 0, D / 2).rotateX(-open).translate(0, 0.0014, -D / 2);
  const paper = itemM('note', { side: THREE.DoubleSide, map: itemTex('note', 16, 12, (x, w, h, rnd) => {
    x.fillStyle = '#e4ddc9'; x.fillRect(0, 0, w, h); speck(x, w, h, 10, ['#d8d0bb', '#ebe5d4'], rnd);
    x.fillStyle = '#34489a';
    for (const y of [2, 5, 8]) { let i = 1 + (rnd() * 2 | 0); const e = w - 2 - (rnd() * 5 | 0); while (i < e) { const l = 1 + (rnd() * 3 | 0); x.fillRect(i, y + (rnd() < 0.3 ? 1 : 0), l, 1); i += l + (rnd() < 0.5 ? 1 : 0); } }
  }) });
  return { parts: [[[bottom, upper], paper]], size: [W, D * Math.sin(open) + 0.002, D], center: [0, 0.01, 0] };
}
// 찢긴 누런 타자 종이(1985 수칙지 조각): 아래·왼쪽은 곧고 위(-z)·오른쪽은 찢김, 오른쪽이 조금 말려 올라감. 빨간 펜 밑줄 한 줄
function scrapItem() {
  const W = 0.125, D = 0.095, R = lcgP(1985), sh = new THREE.Shape(), st = 0.009;
  sh.moveTo(-W / 2, -D / 2);
  for (let x = -W / 2 + st; x < W / 2 - 0.02; x += st) sh.lineTo(x, -D / 2);
  for (let y = -D / 2; y < D / 2 - 0.01; y += st) sh.lineTo(W / 2 - 0.02 + (R() - 0.5) * 0.008 + (y > 0 ? -0.01 : 0), y);
  for (let x = W / 2 - 0.03; x > -W / 2; x -= st) sh.lineTo(x, D / 2 - 0.006 + (R() - 0.5) * 0.009 - (x > 0 ? 0.008 : 0));
  sh.lineTo(-W / 2, D / 2 - 0.004);
  const g = new THREE.ShapeGeometry(sh);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    uv.setXY(i, (x + W / 2) / W, (y + D / 2) / D);
    p.setXYZ(i, x, 0.0008 + 0.012 * Math.pow(Math.max(0, (x + W / 2) / W), 3), -y);   // 눕힘(모양 y → -z) + 오른쪽이 말림
  }
  g.computeVertexNormals();
  const paper = itemM('scrap', { side: THREE.DoubleSide, map: itemTex('scrap', 24, 18, (x, w, h, rnd) => {
    x.fillStyle = '#c7b689'; x.fillRect(0, 0, w, h); speck(x, w, h, 50, ['#b8a575', '#d2c398', '#bfae80'], rnd);
    x.fillStyle = 'rgba(140,110,60,.35)'; x.fillRect(15, 10, 5, 4); x.fillRect(16, 9, 3, 6);   // 얼룩
    x.fillStyle = '#4b463b';
    for (let y = 3; y < h - 2; y += 2) { let i = 2; const e = w - 3 - (rnd() * 4 | 0); while (i < e) { const l = 1 + (rnd() * 3 | 0); x.fillRect(i, y, l, 1); i += l + 1; } }
    x.fillStyle = '#b0241c'; x.fillRect(2, 8, 13, 1);   // 빨간 펜 밑줄
  }) });
  return { parts: [[[g], paper]], size: [W, 0.014, D] };
}
const ITEM_MAKERS = { fuse: fuseItem, key: keyItem, card: cardItem, can: canItem, bottle: bottleItem, note: noteItem, scrap: scrapItem, trackKey: trackKeyItem, log: logItem };
// 손전등 반짝임: 1픽셀 고정 크기 점. 손전등 원뿔 안 + 8m 안(2.5m 안은 다 켜짐)일 때만, 손전등 세기(떨림·dip)를 따라감
function itemGlint(parent, at) {
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  const mat = new THREE.PointsMaterial({ color: 0xfff3dc, size: 1, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
  mat.userData.own = true;
  const p = new THREE.Points(geo, mat); p.name = 'itemGlint'; p.frustumCulled = false; p.renderOrder = 2;
  p.raycast = () => {};
  const loc = new THREE.Vector3(...at); let spot = null;
  p.onBeforeRender = (renderer, scene, camera) => {
    if (!spot || !spot.parent) spot = findSpot(scene);
    let k = 0;
    if (spot && spot.intensity > 0) {
      p.localToWorld(_gw.copy(loc)); camera.getWorldPosition(_gc);
      k = 1 - smooth(2.5, 8, _gc.distanceTo(_gw));
      if (k > 0) {
        spot.getWorldPosition(_gs); spot.target.getWorldPosition(_gd);
        k *= smooth(Math.cos(spot.angle), Math.cos(spot.angle * (1 - spot.penumbra)), _gf.copy(_gw).sub(_gs).normalize().dot(_gd.sub(_gs).normalize())) * Math.min(1, spot.intensity / GLINT.fullI);
      }
    }
    mat.opacity = 0.9 * k;
  };
  parent.add(p);
  return p;
}
export function makeItem(kind, opts = {}) {
  const mk = ITEM_MAKERS[kind];
  if (!mk) throw new Error('makeItem: 모르는 종류 ' + kind);
  opts = opts || {};
  const seed = kind === 'can' ? Math.abs((opts.seed | 0)) % 3 : 0, key = kind + ':' + seed;
  let D = _itemGeo.get(key);
  if (!D) {
    D = mk(seed);
    D.parts = D.parts.map(([geos, mat]) => { const ge = merge(geos); ge.userData.shared = true; return [ge, mat]; });
    _itemGeo.set(key, D);
  }
  const g = new THREE.Group(); g.name = 'item:' + kind;
  const inner = new THREE.Group(); inner.name = 'itemBody'; g.add(inner);
  for (const [ge, mat] of D.parts) inner.add(new THREE.Mesh(ge, mat));
  const lying = !!opts.lying && (kind === 'can' || kind === 'bottle');
  let size = D.size.slice();
  if (lying) {   // 옆으로 누움: 길이 방향 x, 바닥에 닿은 옆구리가 y 0
    inner.rotation.z = Math.PI / 2; inner.position.set(D.size[1] / 2, D.radius, 0);
    if (kind === 'can') inner.rotation.y = seed * 2.1;
    size = [D.size[1], 2 * D.radius, 2 * D.radius];
  }
  const glint = D.glint ? itemGlint(inner, D.glint) : null;
  shadeAll(g);
  Object.assign(g.userData, { kind, lying, size, height: size[1], center: lying ? [0, D.radius, 0] : (D.center || [0, size[1] / 2, 0]).slice(), glint });
  g.userData.dispose = () => disposeFigure(g);
  return g;
}

// ═════════════════════════════════════════════════════════════
// 「막차 이후」 방탈출(escape) — 천 덮인 형체(마네킹 / 그것) · 마네킹 · 코트 · 물건(trackKey·log)
// ═════════════════════════════════════════════════════════════
// 천(먼지 낀 공사용 덮개천): 서 있는 사람 위에 뒤집어씌운 모양(머리 → 어깨 모서리 → 허리께 조금 좁아짐 → 밑단이 바닥에서 벌어짐). 마네킹과 '그것'이 같은 지오메트리·같은 재질이라 seed가 같으면 한 치도 다르지 않다
//   (seed 0·1·2 = 주름·밑단만 다른 세 가지 — 다섯 형체가 복사본처럼 안 보이게 rig가 골라 씀).
//   원점 = 바닥 가운데, 앞 -z, 꼭대기 1.82m, 밑단은 바닥 위 1~5cm(발·받침이 안 보임). 모프 타깃 둘(상대값):
//   [0] 숨: 가슴 앞이 최대 1.6cm 부풀고 어깨·머리가 0.3cm 들림(3m에선 1픽셀 아래 — 윤곽만 가끔, 1m 손전등에선 가슴이 3픽셀쯤 움직이고 그늘이 바뀜)
//   [1] 벗겨짐: 천이 발밑 둘레로 흘러내려 구겨져 쌓임. 덮인 동안 안쪽 몸(마네킹·그것)은 숨김(천을 뚫고 나오지 않게)
// 숨 한 주기(0..1) 약속 — audio itSleepBreath 핸들의 phase()와 같음: 들숨 0 → 0.42, 멈춤 → 0.48, 날숨 → 0.92, 쉼 → 1
export const BREATH_PHASE = { inhale: 0.42, top: 0.48, exhale: 0.92 };
export function breathLevel(p) {
  p = ((+p || 0) % 1 + 1) % 1;
  const e = x => x * x * (3 - 2 * x), B = BREATH_PHASE;
  return p < B.inhale ? e(p / B.inhale) : p < B.top ? 1 : p < B.exhale ? 1 - e((p - B.top) / (B.exhale - B.top)) : 0;
}
const DRAPE_PROFILE = [   // [y, 반지름 x(어깨 쪽), 반지름 z(앞뒤)] 위 → 아래: 머리(턱까지 감쌈) → 어깨로 꺾여 내려감 → 어깨 모서리 → 거의 곧게 늘어짐
  [1.82, 0, 0], [1.815, 0.035, 0.04], [1.79, 0.068, 0.076], [1.745, 0.093, 0.102], [1.69, 0.1, 0.108], [1.635, 0.097, 0.105],
  [1.595, 0.108, 0.106], [1.56, 0.155, 0.115], [1.525, 0.21, 0.132], [1.495, 0.245, 0.145], [1.46, 0.258, 0.152], [1.39, 0.262, 0.156],
  [1.2, 0.252, 0.158], [1.0, 0.242, 0.16], [0.8, 0.238, 0.165], [0.55, 0.246, 0.178], [0.3, 0.262, 0.195], [0.12, 0.282, 0.212], [0.04, 0.295, 0.225], [0.015, 0.3, 0.23]];
const _drape = new Map();
// 고리 모양 격자(행 = 높이, 열 = 둘레) → 법선. 이음매(첫 열 = 끝 열)와 꼭대기(한 점에 모인 열)는 법선을 평균해 줄이 안 생기게
function ringNormals(geo, rows, C) {
  geo.computeVertexNormals();
  const n = geo.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let j = 0; j < rows; j++) { const i0 = j * (C + 1), i1 = i0 + C; a.fromBufferAttribute(n, i0).add(b.fromBufferAttribute(n, i1)).normalize(); n.setXYZ(i0, a.x, a.y, a.z); n.setXYZ(i1, a.x, a.y, a.z); }
  a.set(0, 0, 0); for (let i = 0; i <= C; i++) a.add(b.fromBufferAttribute(n, i)); a.normalize(); for (let i = 0; i <= C; i++) n.setXYZ(i, a.x, a.y, a.z);
  return Float32Array.from(n.array);
}
// 격자 지오메트리 + 상대 모프 타깃(위치 델타 목록) → 모프 법선까지
function latticeGeo(P, UV, rows, C, deltas) {
  const idx = [];
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < C; i++) { const a = j * (C + 1) + i, b = a + 1, c = a + C + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const mk = pos => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g; };
  const geo = mk(P); geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  let n0 = ringNormals(geo, rows, C);
  // 바깥을 향하는지 확인(가운데 줄의 법선 · 바깥 방향) — 아니면 감김 순서를 뒤집음
  { const m = Math.floor(rows / 2) * (C + 1); let s = 0; for (let i = 0; i < C; i++) { const k = (m + i) * 3; s += n0[k] * P[k] + n0[k + 2] * P[k + 2]; }
    if (s < 0) { for (let t = 0; t < idx.length; t += 3) { const x = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = x; } geo.setIndex(idx); n0 = ringNormals(geo, rows, C); } }
  geo.morphAttributes.position = []; geo.morphAttributes.normal = [];
  for (const D of deltas) {
    const pos = P.map((v, i) => v + D[i]), g2 = mk(pos), n1 = ringNormals(g2, rows, C);
    geo.morphAttributes.position.push(new THREE.Float32BufferAttribute(D, 3));
    geo.morphAttributes.normal.push(new THREE.Float32BufferAttribute(n1.map((v, i) => v - n0[i]), 3));
    g2.dispose();
  }
  geo.morphTargetsRelative = true;
  geo.computeBoundingSphere();
  geo.userData.shared = true;
  return geo;
}
function drapeGeo(seed = 0) {
  const key = ((seed | 0) % 3 + 3) % 3; if (_drape.has(key)) return _drape.get(key);
  const R = lcgP(4100 + key * 17), ph = [0, 0, 0, 0, 0].map(() => R() * Math.PI * 2), C = 24, rows = DRAPE_PROFILE.length;
  const P = [], UV = [], Bd = [], Qd = [];
  for (let j = 0; j < rows; j++) {
    const [y, rx, rz] = DRAPE_PROFILE[j], s = 1 - j / (rows - 1);   // s: 밑단 0 → 꼭대기 1
    for (let i = 0; i <= C; i++) {
      const a = i / C * Math.PI * 2, dx = Math.sin(a), dz = -Math.cos(a);   // a 0 = 앞(-z)
      const f = smooth(1.46, 0.3, y);                                        // 어깨 아래로 갈수록 주름이 깊어짐
      const k = 1 + 0.075 * f * (0.6 * Math.sin(7 * a + ph[0]) + 0.4 * Math.sin(11 * a + ph[1]) + 0.3 * Math.sin(3 * a + ph[2])) + (j > 0 ? 0.02 * (1 - f) * Math.sin(5 * a + ph[3]) : 0);
      let yy = y;
      if (j === rows - 1) yy = 0.012 + 0.035 * (0.5 + 0.5 * Math.sin(2 * a + ph[4]));   // 밑단: 바닥에 닿았다 떴다
      else if (j === rows - 2) yy = y + 0.015 * Math.sin(2 * a + ph[4]);
      const zc = j <= 6 ? -0.025 : 0, x = rx * k * dx, z = rz * k * dz + zc;   // 머리는 조금 앞으로
      P.push(x, yy, z); UV.push(i / C * 2, (1.82 - yy) / 1.82 * 2.2);
      // [0] 숨: 가슴 높이(1.28m) 둘레를 바깥으로(앞이 더), 어깨 위는 위로
      const wb = Math.exp(-(((y - 1.28) / 0.17) ** 2)), fr = 0.5 + 0.5 * Math.max(0, -dz), lift = j < rows - 2 ? 0.003 * smooth(1.25, 1.5, y) : 0;
      Bd.push(dx * 0.016 * wb * fr, lift, dz * 0.016 * wb * fr);
      // [1] 벗겨짐: 발밑 둘레(밑단 반지름 + 위쪽 천일수록 멀리)에 구겨져 쌓임
      const rHem = 1 / Math.sqrt((dx / 0.3) ** 2 + (dz / 0.23) ** 2), rho = rHem * 1.08 + s * 0.42 * (0.85 + 0.3 * Math.sin(3 * a + ph[2]));
      const ty = 0.012 + 0.055 * s * (0.5 + 0.5 * Math.sin(4 * a + 9 * s + ph[1])) * (1 - 0.4 * s);
      Qd.push(dx * rho - x, ty - yy, dz * rho - z);
    }
  }
  const geo = latticeGeo(P, UV, rows, C, [Bd, Qd]);
  _drape.set(key, geo);
  return geo;
}
const DRAPE_M = () => phong('drape', () => {
  const t = itemTex('drape', 32, 32, (x, w, h, rnd) => {
    x.fillStyle = '#a39c8a'; x.fillRect(0, 0, w, h);
    speck(x, w, h, 220, ['#9a937f', '#aaa391', '#9e9784', '#b0aa98'], rnd);
    for (let i = 0; i < 14; i++) { const X = rnd() * w | 0, Y = rnd() * h | 0, L = 5 + (rnd() * 12 | 0); x.fillStyle = rnd() < 0.5 ? 'rgba(80,72,58,.22)' : 'rgba(205,200,186,.22)'; x.fillRect(X, Y, 1, L); }   // 세로로 흘러내린 먼지·얼룩
    x.fillStyle = 'rgba(214,210,196,.4)'; x.fillRect(5, 9, 3, 2); x.fillRect(22, 24, 2, 2);   // 페인트 튄 자국(작게)
    x.fillStyle = 'rgba(88,78,60,.2)'; x.fillRect(16, 3, 6, 6); x.fillRect(2, 20, 4, 7);      // 얼룩
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return new THREE.MeshPhongMaterial({ map: t, side: THREE.DoubleSide, shininess: 0, specular: 0x000000 });
});
// 천 씌우기: holder에 천을 달고 content(몸·받침)는 덮인 동안 숨김.
//   userData.covered · uncovered · cloth(천 메시) · drapeSeed · uncover({ dur = 1.1 }) → 걸리는 초(시각 기준으로 스스로 진행 — 화면에 그려질 때마다) ·
//   setUncover(k 0..1)(직접) · cover()(다시 덮음). 다 벗겨진 천(k = 1)은 인물의 부모(월드)로 옮겨 그 자리에 남음(그것이 걸어가도) — dispose()가 치움
function attachDrape(g, holder, content, o = {}) {
  const cloth = new THREE.Mesh(drapeGeo(o.seed | 0), DRAPE_M()); cloth.name = 'drape';
  cloth.castShadow = true; cloth.receiveShadow = true; cloth.frustumCulled = false;   // 벗겨지며 경계구 밖으로 퍼짐
  holder.add(cloth);
  const st = { k: 0, t0: null, dur: 1.1, onK: null };
  const set = k => {
    k = Math.min(1, Math.max(0, +k || 0)); st.k = k;
    cloth.morphTargetInfluences[1] = Math.pow(k, 1.5);
    if (k > 0) cloth.morphTargetInfluences[0] = 0;
    content.visible = k > 0;
    g.userData.covered = k <= 0; g.userData.uncovered = k >= 1;
    if (st.onK) st.onK(k);
    if (k >= 1 && cloth.parent === holder && g.parent) g.parent.attach(cloth);
    if (k < 1 && cloth.parent !== holder) { holder.add(cloth); cloth.position.set(0, 0, 0); cloth.quaternion.identity(); cloth.scale.set(1, 1, 1); }
  };
  cloth.onBeforeRender = () => { if (st.t0 == null) return; const k = (performance.now() / 1000 - st.t0) / st.dur; if (k >= 1) st.t0 = null; set(k); };
  Object.assign(g.userData, {
    cloth, drapeSeed: ((o.seed | 0) % 3 + 3) % 3,
    uncover: (o2 = {}) => { st.dur = Math.max(0.2, +o2.dur || 1.1); st.t0 = performance.now() / 1000; set(0.0001); return st.dur; },
    setUncover: k => { st.t0 = null; set(k); },
    cover: () => { st.t0 = null; set(0); },
  });
  set(0);
  return { cloth, st };
}
// 천을 쓴 '그것': 천 밑에선 웅크리고 눌려 머리가 천 머리 자리에(몸은 숨김). setBreath(phase 0..1)로 천이 숨 쉬듯 들썩임(breathLevel 곡선).
// uncover()면 천이 발밑으로 흘러내리며 몸이 웅크림 → 1.96m로 일어섬(시작 0.15부터 끝까지)
function coverIt(g, body, opts) {
  const D = attachDrape(g, g, body, opts);
  D.st.onK = k => { const h = 1 - smooth(0.15, 1.0, k); body.scale.set(IT.sx * (1 - 0.3 * h), IT.sy * (1 - 0.09 * h), IT.sx * (1 - 0.3 * h)); g.userData.setHunch(h); };   // 웅크린 동안 가늘고 낮게 눌림(천 밖으로 안 나오게) → 벗겨지며 펴짐
  D.st.onK(0);
  g.userData.setBreath = p => { const v = D.st.k > 0 ? 0 : breathLevel(p); D.cloth.morphTargetInfluences[0] = v; g.userData.breath = v; };
  g.userData.setBreath(0);
}

// ── 마네킹: 사람 크기 가게 마네킹(1.75m) — 매끈한 달걀 머리, 빛바랜 흰 플라스틱(살짝 윤), 관절 이음매(어두운 고리: 목·허리·어깨 아래·손목·허벅지 위·발목),
//    둥근 쇠 받침 + 종아리로 가는 막대. { covered, seed } = 천을 뒤집어씀(위 천). 넘어짐: fall({ dir, dur }) / setFall(k, dir)
//    (dir = 넘어가는 쪽, 인물 기준 라디안: 0 = 앞(-z), π/2 = +x). 받침 가장자리를 축으로 넘어가 몸(손·얼굴·머리)이 바닥에 닿는 각도(모양으로 잼, 85~96°)에서
//    0.55초에 멈추고 작게 튕김 —
//    audio 'mannequinFall'(쿵이 +0.55초)과 같은 순간에 부르면 맞음.
const MANNEQUIN = { standH: 0.014, baseR: 0.19, fallDur: 0.62, impact: 0.55 / 0.62 };
const MANNEQUIN_M = () => phong('mannequinPlastic', () => new THREE.MeshPhongMaterial({ color: 0xcdc7bb, shininess: 28, specular: 0x3a3936 }));
const SEAM_M = () => phong('mannequinSeam', () => new THREE.MeshPhongMaterial({ color: 0x34312d, shininess: 0, specular: 0x000000 }));
POSES.mannequin = R => {   // 가게 진열 자세: 곧게 서서 한 팔은 조금 굽히고 한쪽 무릎을 살짝 뺌 — 사람보다 조금 더 굳음
  rot(R, 'spine', 0.02); rot(R, 'neck', -0.04); rot(R, 'head', 0.02, 0.05, 0);
  rot(R, 'upperarm.L', 0.05, 0, -0.12); rot(R, 'forearm.L', 0.32); rot(R, 'hand.L', 0, 0.3, 0);
  rot(R, 'upperarm.R', 0.02, 0, 0.1); rot(R, 'forearm.R', 0.08);
  rot(R, 'thigh.L', 0.06, 0, -0.03); rot(R, 'shin.L', -0.1); rot(R, 'foot.L', 0.04);
};
// 이음매 고리: 뼈 a→b 축의 f 지점에서 쉼 자세 몸 단면(타원)을 재서 조금 큰 어두운 띠를 뼈에 붙임
function seamRingsMH(R) {
  const V = R.V, P = V.meta.pivots, pos = V.geo.attributes.position, dom = domBones(V), v3 = n => new THREE.Vector3(...P[n]);
  const SE = [['neck', 'neck', 'head', 0.35], ['spine', 'spine', 'chest', 0.5], ['upperarm.L', 'upperarm.L', 'forearm.L', 0.16], ['upperarm.R', 'upperarm.R', 'forearm.R', 0.16],
    ['hand.L', 'hand.L', 'fingers.L', 0.08], ['hand.R', 'hand.R', 'fingers.R', 0.08], ['thigh.L', 'thigh.L', 'shin.L', 0.1], ['thigh.R', 'thigh.R', 'shin.R', 0.1],
    ['shin.L', 'shin.L', 'foot.L', 0.9], ['shin.R', 'shin.R', 'foot.R', 0.9]];
  const near = { neck: ['neck', 'head', 'chest'], spine: ['spine', 'chest', 'hips'] };
  let n = 0;
  for (const [bone, a, b, f] of SE) {
    const A = v3(a), Bp = v3(b), ax = Bp.clone().sub(A), L = ax.length(); ax.normalize();
    const X = A.clone().addScaledVector(ax, f * L), e1 = new THREE.Vector3(1, 0, 0).addScaledVector(ax, -ax.x).normalize(), e2 = new THREE.Vector3().crossVectors(ax, e1);
    const ok = new Set(near[bone] || [bone, a, b, bone.replace(/^hand/, 'forearm'), bone.replace(/^shin/, 'foot')]);
    const xs = [], zs = [], w = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      if (!ok.has(dom[i])) continue;
      w.fromBufferAttribute(pos, i).sub(X); const along = w.dot(ax);
      if (Math.abs(along) > 0.012) continue;
      w.addScaledVector(ax, -along); xs.push(Math.abs(w.dot(e1))); zs.push(Math.abs(w.dot(e2)));
    }
    if (xs.length < 4) continue;
    xs.sort((p, q) => p - q); zs.sort((p, q) => p - q);
    const rx = xs[Math.floor(xs.length * 0.9)] * 1.05 + 0.002, rz = zs[Math.floor(zs.length * 0.9)] * 1.05 + 0.002;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.008, 14, 1, true).scale(rx, 1, rz), SEAM_M()); ring.name = 'seam';
    ring.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(e1, ax, e2));
    ring.position.copy(X).sub(v3(bone));
    R.bones[bone].add(ring); n++;
  }
  return n;
}
function mannequinStand() {
  const M = MANNEQUIN, g = new THREE.Group(); g.name = 'mannequinStand';
  const metal = plainM(0x4a4b4d);
  g.add(new THREE.Mesh(merge([new THREE.CylinderGeometry(M.baseR, M.baseR, M.standH, 16).translate(0, M.standH / 2, 0),
    limb(V(0.05, M.standH, 0.1), V(0.06, 0.34, 0.05), 0.008, 0.008, 6)]), metal));
  return g;
}
function mannequinMH(opts = {}) {
  const V = eggManVariant(), R = makeRig(V, MANNEQUIN_M());
  const content = new THREE.Group(); content.name = 'mannequinBody';
  content.add(R.mesh);
  const g = new THREE.Group(); g.name = 'mannequin';
  resetRig(R); POSES.mannequin(R); settle(R, g, 'mannequin', null);
  R.bones.hips.position.y += MANNEQUIN.standH; R.mesh.updateMatrixWorld(true);
  const seams = seamRingsMH(R);
  content.add(mannequinStand());
  return finishMannequin(g, content, opts, { headY: g.userData.headY + MANNEQUIN.standH, height: skinnedBox(R).max.y, seams, rig: R, face: R.bones.head });
}
function mannequinProc(opts = {}) {
  const dims = { hipY: 0.92, shW: 0.185, chestR: 0.18, waistR: 0.13, headR: 0.1 }, pose = { headRx: 0.02, arms: [{ rx: 0.02, rz: 0.1, eb: 0.06 }, { rx: 0.05, rz: 0.12, eb: 0.32 }], knee: 0.03 };
  const M = MANNEQUIN_M(), body = person('mannequin', { dims, pose, mats: { top: M, bottom: M, skin: M, shoes: M, head: M }, headOpt: { ws: 10, hs: 8, sx: 0.9, sy: 1.3, sz: 1.0 } });
  const d = Object.assign({}, ADULT, dims), J = standJoints(d, pose), seam = [];
  const ring = (a, b, f, r) => { const A = a.clone(), ax = b.clone().sub(a); const L = ax.length(); ax.normalize(); const X = A.addScaledVector(ax, f * L); seam.push(limb(X.clone().addScaledVector(ax, -0.004), X.clone().addScaledVector(ax, 0.004), r, r, 12)); };
  ring(J.chest, J.neckTop, 0.4, 0.05); ring(J.pel, J.chest, 0.4, d.waistR * 1.08);
  for (const A of J.arms) { ring(A.sh, A.el, 0.15, d.armR * 1.15); ring(A.wr, A.tip, 0.05, 0.03); }
  for (const Lg of J.legs) { ring(Lg.hip, Lg.kn, 0.12, d.thighR * 1.1); ring(Lg.kn, Lg.an, 0.92, d.shinR * 0.95); }
  body.add(new THREE.Mesh(merge(seam), SEAM_M()));
  body.position.y = MANNEQUIN.standH;
  const content = new THREE.Group(); content.name = 'mannequinBody'; content.add(body, mannequinStand());
  return finishMannequin(new THREE.Group(), content, opts, { headY: body.userData.headY + MANNEQUIN.standH, height: body.userData.height + MANNEQUIN.standH, seams: 10, face: body.userData.face, procedural: true });
}
function finishMannequin(g, content, opts, info) {
  g.name = 'mannequin';
  const pivot = new THREE.Group(); pivot.name = 'fallPivot';
  const inner = new THREE.Group(); inner.name = 'fallInner';
  g.add(pivot); pivot.add(inner); inner.add(content);
  Object.assign(g.userData, info, { hasEyes: false });
  if (opts && opts.covered) attachDrape(g, inner, content, opts);
  else g.userData.covered = false;
  // 넘어짐: 받침 가장자리(넘어가는 쪽)를 축으로. 닿는 각도 = 몸 표본 점(쉼 자세, 천은 0.35m 위만 — 밑단은 구겨짐)이 처음 바닥에 닿는 각
  const M = MANNEQUIN, fs = { t0: null, dur: M.fallDur, dir: 0 }, axis = new THREE.Vector3(), pts = [], w = new THREE.Vector3(), tilt = new Map();
  g.updateMatrixWorld(true);
  g.traverse(c => {
    if (!c.isMesh) return;
    const p = c.geometry.attributes.position, step = Math.max(1, Math.ceil(p.count / 160)), drape = c.name === 'drape';
    for (let i = 0; i < p.count; i += step) {
      if (c.isSkinnedMesh) c.getVertexPosition(i, w); else w.fromBufferAttribute(p, i);
      c.localToWorld(w); g.worldToLocal(w);
      if (drape && w.y < 0.35) continue;
      pts.push(w.x, w.y, w.z);
    }
  });
  const tiltFor = dir => {
    const key = Math.round(dir * 100); if (tilt.has(key)) return tilt.get(key);
    const fx = Math.sin(dir), fz = -Math.cos(dir); let th = Math.PI * 0.6;
    for (let i = 0; i < pts.length; i += 3) if (pts[i + 1] > 0.05) th = Math.min(th, Math.atan2(pts[i + 1], pts[i] * fx + pts[i + 2] * fz - M.baseR));
    tilt.set(key, th); return th;
  };
  const setFall = (k, dir = fs.dir) => {
    k = Math.min(1, Math.max(0, +k || 0)); fs.dir = +dir || 0;
    const ex = Math.sin(fs.dir) * M.baseR, ez = -Math.cos(fs.dir) * M.baseR, ki = M.impact, mt = tiltFor(fs.dir);
    const th = k < ki ? mt * (k / ki) ** 2 : mt - 0.07 * Math.sin(Math.PI * (k - ki) / (1 - ki));
    pivot.position.set(ex, 0, ez); inner.position.set(-ex, 0, -ez);
    pivot.quaternion.setFromAxisAngle(axis.set(Math.cos(fs.dir), 0, Math.sin(fs.dir)), -th);
    g.userData.fall_k = k; g.userData.fallen = k >= 1;
  };
  const tick = () => { if (fs.t0 == null) return; const k = (performance.now() / 1000 - fs.t0) / fs.dur; if (k >= 1) fs.t0 = null; setFall(k); };
  g.traverse(c => { if (c.isMesh && !c.onBeforeRender.__fall) { const prev = c.onBeforeRender; c.onBeforeRender = function (...a) { tick(); return prev.apply(this, a); }; c.onBeforeRender.__fall = true; } });
  Object.assign(g.userData, {
    setFall, fallImpact: M.impact * M.fallDur,
    fall: (o = {}) => { fs.dur = Math.max(0.2, +o.dur || M.fallDur); fs.dir = o.dir != null ? +o.dir : fs.dir; fs.t0 = performance.now() / 1000; setFall(0); return fs.dur; },
  });
  setFall(0);
  shadeAll(g);
  return g;
}

// ── 코트: 걸이에 걸린 긴 겨울 코트(무릎 아래까지) + 중절모 — 어둠 속에선 모자 쓴 사람이 서 있는 모양. 손전등을 받으면 단추·깃·옷걸이가 보여 '코트'로 읽힘.
//    원점 = 바닥(받침 가운데), 앞 -z. opts: { stand = true(가는 검은 나무 기둥 + 세 발), hat = true }. 걸이 고리 1.86m, 코트 1.8 → 0.4m, 모자 1.89~1.98m.
//    fall({ dur = 0.7 }) / setFall(k): 코트가 걸이에서 미끄러져 발밑에 무너지고 모자가 떨어짐(기둥은 그대로) — audio 'coatFall'과 같이(털썩 +0.5초)
const COAT_PROFILE = [[1.80, 0.055, 0.05], [1.775, 0.085, 0.07], [1.75, 0.15, 0.092], [1.705, 0.215, 0.11], [1.66, 0.232, 0.118], [1.5, 0.216, 0.12], [1.3, 0.204, 0.12],
  [1.1, 0.198, 0.119], [0.9, 0.212, 0.124], [0.7, 0.23, 0.132], [0.5, 0.246, 0.14], [0.4, 0.252, 0.143]];
let COAT_GEO = null;
function coatGeo() {
  if (COAT_GEO) return COAT_GEO;
  const C = 18, rows = COAT_PROFILE.length, P = [], UV = [], Qd = [];
  const pile = (x, y, z, a) => [x * 1.7 + 0.04 * Math.sin(5 * a), 0.012 + 0.1 * Math.max(0, (y - 0.4) / 1.4) * (0.5 + 0.5 * Math.sin(3 * a + 7 * y)), z * 1.6 + 0.06];
  for (let j = 0; j < rows; j++) {
    const [y, rx, rz] = COAT_PROFILE[j];
    for (let i = 0; i <= C; i++) {
      const u = i / C, a = u * Math.PI * 2, dx = -Math.sin(a), dz = Math.cos(a);   // u 0.5 = 앞(-z): 단추 줄이 텍스처 가운데
      const k = 1 + 0.035 * smooth(1.3, 0.55, y) * Math.sin(6 * a + 1.3);
      const x = rx * k * dx, z = rz * k * dz;
      P.push(x, y, z); UV.push(u, (1.8 - y) / 1.4);
      const q = pile(x, y, z, a); Qd.push(q[0] - x, q[1] - y, q[2] - z);
    }
  }
  COAT_GEO = latticeGeo(P, UV, rows, C, [Qd]);
  return COAT_GEO;
}
const COAT_M = () => phong('coatWool', () => new THREE.MeshPhongMaterial({ side: THREE.DoubleSide, shininess: 0, specular: 0x000000, map: itemTex('coat', 16, 24, (x, w, h, rnd) => {
  x.fillStyle = '#2e2d2b'; x.fillRect(0, 0, w, h); speck(x, w, h, 70, ['#292826', '#353331', '#2b2a28'], rnd);
  x.fillStyle = '#1d1c1b'; x.fillRect(8, 2, 1, h - 2);                                       // 앞여밈
  x.fillStyle = '#3a3835'; x.fillRect(4, 0, 9, 2); x.fillRect(5, 2, 2, 3); x.fillRect(10, 2, 2, 3);   // 깃(접힌 옷깃)
  x.fillStyle = '#8c7a46'; for (const y of [5, 9, 13]) x.fillRect(7, y, 1, 1);               // 놋쇠 단추
  x.fillStyle = '#242322'; x.fillRect(3, 12, 3, 1); x.fillRect(11, 12, 3, 1);                 // 주머니
}) }));
function coatFigure(opts = {}) {
  const g = new THREE.Group(); g.name = 'coat';
  const coat = new THREE.Mesh(coatGeo(), COAT_M()); coat.name = 'coatBody'; coat.frustumCulled = false; g.add(coat);
  const wool = COAT_M(), sleeves = [];
  for (const s of [-1, 1]) sleeves.push(limb(V(s * 0.205, 1.69, 0.0), V(s * 0.218, 1.04, -0.025), 0.06, 0.05, 7), limb(V(s * 0.218, 1.06, -0.024), V(s * 0.219, 1.02, -0.026), 0.054, 0.054, 7));
  const sl = new THREE.Mesh(merge(sleeves), wool); sl.name = 'sleeves'; g.add(sl);
  const hanger = new THREE.Mesh(merge([new THREE.TorusGeometry(0.02, 0.0025, 4, 10, Math.PI * 1.25).rotateZ(-0.2).translate(0.012, 1.85, 0),
    limb(V(0, 1.795, 0), V(0, 1.835, 0), 0.0025, 0.0025, 4)]), plainM(0x6e6f70)); hanger.name = 'hanger'; g.add(hanger);
  let hat = null;
  if (opts.hat !== false) {
    hat = new THREE.Group(); hat.name = 'hat';
    hat.add(new THREE.Mesh(merge([new THREE.CylinderGeometry(0.08, 0.098, 0.09, 12).translate(0, 0.052, 0), new THREE.CylinderGeometry(0.19, 0.185, 0.008, 14).translate(0, 0.006, 0)]), plainM(0x2b2622)));
    hat.add(new THREE.Mesh(new THREE.CylinderGeometry(0.099, 0.099, 0.018, 12, 1, true).translate(0, 0.02, 0), plainM(0x15120f)));
    hat.position.set(0, 1.885, 0); hat.rotation.z = 0.05; g.add(hat);
  }
  if (opts.stand !== false) {
    const wood = plainM(0x241a12), parts = [limb(V(0, 0.03, 0), V(0, 1.9, 0), 0.013, 0.012, 6), new THREE.SphereGeometry(0.024, 8, 6).translate(0, 1.905, 0)];
    for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2 + 0.4; parts.push(limb(V(0, 0.07, 0), V(Math.sin(a) * 0.24, 0.01, Math.cos(a) * 0.24), 0.011, 0.009, 5)); }
    const st = new THREE.Mesh(merge(parts), wood); st.name = 'coatStand'; g.add(st);
  }
  // 넘어짐(무너짐)
  const fs = { t0: null, dur: 0.7 };
  const hat0 = hat ? hat.position.clone() : null, hatEnd = new THREE.Vector3(0.24, 0.01, -0.18);
  const setFall = k => {
    k = Math.min(1, Math.max(0, +k || 0));
    const e = Math.min(1, (k / 0.72) ** 2);   // 0.72(약 0.5초)에 바닥
    coat.morphTargetInfluences[0] = e;
    sl.position.set(0, -1.0 * e, 0.06 * e); sl.scale.set(1 + 0.4 * e, 1 - 0.85 * e, 1 + 0.3 * e); sl.visible = e < 0.98;
    hanger.position.set(0.03 * e, -0.06 * e, 0); hanger.rotation.z = 0.5 * e;
    if (hat) { const h = Math.min(1, (k / 0.8) ** 2); hat.position.lerpVectors(hat0, hatEnd, h); hat.position.y = hat0.y + (hatEnd.y - hat0.y) * h + 0.05 * Math.sin(Math.PI * Math.min(1, k / 0.8)) * (1 - h); hat.rotation.set(1.35 * h, 0.4 * h, 0.05 + 0.3 * h); }
    g.userData.fall_k = k; g.userData.fallen = k >= 1;
  };
  coat.onBeforeRender = () => { if (fs.t0 == null) return; const k = (performance.now() / 1000 - fs.t0) / fs.dur; if (k >= 1) fs.t0 = null; setFall(k); };
  Object.assign(g.userData, { headY: 1.9, height: 2.0, hasEyes: false, face: hat || coat, setFall, fallImpact: 0.5,
    fall: (o = {}) => { fs.dur = Math.max(0.2, +o.dur || 0.7); fs.t0 = performance.now() / 1000; setFall(0); return fs.dur; } });
  setFall(0);
  shadeAll(g);
  return g;
}

// ── escape 물건: 선로 출입문 열쇠 · 공사 일지 ──
// trackKey: 크고 오래된 놋쇠 열쇠(옛 자물쇠용 막대 열쇠, 길이 약 15cm) + 빨간 꼬리표(흰 이름표). 손전등에 걸리는 색 = 빨간 꼬리표, 놋쇠 반짝임
function trackKeyItem() {
  const brass = itemM('brass', { color: 0xc99d3a, shininess: 40, specular: 0x6a5420 }), y = 0.0062;
  const bow = new THREE.TorusGeometry(0.021, 0.0055, 6, 14).rotateX(Math.PI / 2).translate(-0.052, 0.0055, 0);
  const shaft = new THREE.CylinderGeometry(0.0058, 0.0058, 0.094, 8).rotateZ(Math.PI / 2).translate(0.016, y, 0);
  const collar = new THREE.CylinderGeometry(0.0085, 0.0085, 0.008, 8).rotateZ(Math.PI / 2).translate(-0.026, 0.0085, 0);
  const bit = [boxAt(V(0.052, 0.0055, 0.014), 0.022, 0.011, 0.02), boxAt(V(0.057, 0.0055, 0.026), 0.012, 0.011, 0.01)];
  const notch = boxAt(V(0.049, 0.0055, 0.019), 0.004, 0.0115, 0.008);
  const string = new THREE.TorusGeometry(0.03, 0.0012, 3, 10, Math.PI).rotateX(Math.PI / 2).translate(-0.095, 0.0012, 0);
  const tag = new THREE.BoxGeometry(0.068, 0.0035, 0.038).rotateY(-0.25).translate(-0.152, 0.00175, 0.012);
  const tagM = itemM('trackTag', { map: itemTex('trackTag', 16, 10, (x, w, h, rnd) => {
    x.fillStyle = '#b0231b'; x.fillRect(0, 0, w, h); speck(x, w, h, 14, ['#9c1d16', '#c22d24'], rnd);
    x.fillStyle = '#ece6d6'; x.fillRect(4, 2, 11, 6);                                   // 흰 이름표
    x.fillStyle = '#2b2824'; x.fillRect(5, 3, 3, 1); x.fillRect(5, 5, 4, 1); x.fillRect(10, 3, 4, 1); x.fillRect(10, 5, 3, 1);   // 글씨(읽히지 않는 획)
    x.fillStyle = '#6e1410'; x.fillRect(1, 4, 2, 2);                                   // 끈 구멍
  }) });
  return { parts: [[[bow, shaft, collar, ...bit], brass], [[notch], ITEM_M.dark()], [[string], itemM('string', { color: 0x8a7f66 })], [[tag], tagM]],
    size: [0.25, 0.012, 0.07], glint: [0.01, 0.0125, 0] };
}
// log: 공사 일지(닫힌 하드커버 장부, A4보다 조금 작게): 회녹색 천 표지 + 흰 제목 딱지 + 빨간 책등 띠(손전등에 걸리는 색). 날짜는 rig·UI가(종이 읽기)
function logItem() {
  const W = 0.2, D = 0.28;
  const cover = new THREE.BoxGeometry(W, 0.0025, D).translate(0, 0.0195, 0);
  const back = new THREE.BoxGeometry(W, 0.0025, D).translate(0, 0.00125, 0);
  const pages = new THREE.BoxGeometry(W - 0.008, 0.016, D - 0.008).translate(0.003, 0.0105, 0);
  const spine = new THREE.BoxGeometry(0.014, 0.0215, D + 0.002).translate(-W / 2 + 0.005, 0.01075, 0);
  const coverM = itemM('logCover', { map: itemTex('logCover', 20, 28, (x, w, h, rnd) => {
    x.fillStyle = '#4a5847'; x.fillRect(0, 0, w, h); speck(x, w, h, 60, ['#435141', '#526150', '#3f4c3d'], rnd);
    x.fillStyle = '#e3dccb'; x.fillRect(5, 5, 12, 8);                                   // 제목 딱지
    x.fillStyle = '#2d2a25'; x.fillRect(7, 7, 8, 1); x.fillRect(8, 9, 6, 1); x.fillRect(7, 11, 4, 1);
    x.fillStyle = 'rgba(30,28,24,.35)'; x.fillRect(12, 18, 5, 4); x.fillRect(3, 22, 3, 3);   // 손때·커피 자국
  }) });
  return { parts: [[[cover], coverM], [[back], itemM('logBack', { color: 0x46523f })], [[pages], itemM('logPages', { color: 0xd8d0ba })], [[spine], itemM('logSpine', { color: 0x9a2620 })]],
    size: [W, 0.021, D + 0.002] };
}

const MAKERS = { senior, drunk, faceless, guest, extinguisher, blob, seated, shadow, passenger, crew, crowdSeated, lostItem, phone, it: o => itFigure(procItVariant(), o),
  mannequin: o => mannequinProc(o), coat: o => coatFigure(o) };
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
  o.userData.setLayer = n => setFigureLayer(o, n);
  return o;
}
// 레이어: 인물의 모든 Object3D(스킨 메시·뼈에 붙은 모자·눈 반사광 Points 포함)를 레이어 n 하나로.
// 반사 전용(MIRROR_LAYER = 3)이면 그림자도 드리우지 않음(손전등이 반사 속 지우 몸 안에 있으니 그림자를 내면 반사 전체가 가려짐). 다른 레이어로 돌아오면 원래대로.
// 스킨 메시는 렌더 목록에 들 때만 뼈 행렬을 갱신하므로(three WebGLRenderer.projectObject) 레이어 3이면 거울 패스에서만 자세가 계산된다 — 그걸로 충분.
// 기본 Raycaster(레이어 0)에는 레이어 3 인물이 맞지 않는다(상호작용·가림 판정에서 빠짐).
function setFigureLayer(o, n) {
  n = n == null ? 0 : Math.max(0, Math.min(31, n | 0));
  o.userData.layer = n;
  o.traverse(c => {
    c.layers.set(n);
    if (c.isMesh || c.isPoints) { if (c.userData.cast0 == null) c.userData.cast0 = c.castShadow; c.castShadow = n === MIRROR_LAYER ? false : c.userData.cast0; }
  });
}
// 나중에 만든 부품(손님 'stoop' 몸 등)을 지금 레이어·그림자 설정에 맞춤
function adoptLayer(g, obj) {
  const n = g.userData.layer;
  obj.traverse(c => {
    if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; }
    if (n != null) { c.layers.set(n); if (c.isMesh || c.isPoints) { c.userData.cast0 = c.castShadow; if (n === MIRROR_LAYER) c.castShadow = false; } }
  });
}
// 이 인물만의 자원만 해제: 스켈레톤(뼈 텍스처), 이 인물을 위해 만든 지오메트리(모자·눈·절차적 몸), userData.own 재질.
// 공용(체형 지오메트리·베이크한 그림자·캐시한 재질/텍스처)은 절대 안 지움. 두 번 불러도 안전.
function disposeFigure(o) {
  const cl = o.userData && o.userData.cloth;   // escape: 다 벗겨져 월드로 옮겨진 천
  if (cl && cl.parent) { let p = cl.parent, inside = false; while (p) { if (p === o) { inside = true; break; } p = p.parent; } if (!inside) cl.parent.remove(cl); }
  o.traverse(c => {
    if (c.isInstancedMesh) c.dispose();   // 군중: 인스턴스 행렬·색 버퍼
    if (c.isSkinnedMesh && c.skeleton) c.skeleton.dispose();
    if (c.geometry && !(c.geometry.userData && c.geometry.userData.shared)) c.geometry.dispose();
    for (const m of Array.isArray(c.material) ? c.material : [c.material]) if (m && m.userData && m.userData.own) m.dispose();
  });
}
