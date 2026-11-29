// 인수인계 / Unclaimed — 화면 (Render 담당)
// 어둠은 160×90, 손전등 원 안만 480×270. 장면을 두 번 그리고 셰이더로 합친다.
// 원 경계는 섞는다: 원 반경의 .55배부터 1.15배까지 빛이 약해지는 만큼 high → low로 서서히 넘어가 테두리가 보이지 않음.
// three r187: 라이트 세기는 물리 단위(칸델라, decay 2), 렌더 타깃에는 선형 값이 들어가므로
// 타깃 텍스처를 sRGB(SRGB8_ALPHA8)로 두어 어두운 영역 정밀도를 지키고, 합성 셰이더에서 직접 sRGB로 바꾼다.
import * as THREE from 'three';
import { RES } from './const.js';

const [LW, LH] = RES.LOW, [HW, HH] = RES.HIGH, [CW, CH] = RES.CCTV;
const ASPECT = HW / HH, FOV = 70;
const TAN_HALF = Math.tan(FOV / 2 * Math.PI / 180);
const CIRCLE = 0.30;                                   // 원 반경 = 화면 높이 × 0.30
const CIRCLE_ANGLE = Math.atan(2 * CIRCLE * TAN_HALF); // 원 가장자리까지의 시선 각 ≈ 0.398 rad (22.8°)

// 손전등 (r187 물리 단위). 2~3m 벽이 또렷하고 8m 넘으면 희미해지도록 맞춘 값.
// angle은 원보다 조금 넓게, penumbra는 넓게: 무대 조명 같은 칼같은 원판이 아니라 가운데서 서서히 풀리는 빛.
export const FLASH = { color: 0xffecd2, intensity: 33, distance: 16, angle: CIRCLE_ANGLE * 1.24, penumbra: 0.7, decay: 2 };
const NEAR_REF = 3.0;       // 이 거리보다 가까운 면은 (d/NEAR_REF)² 로 빛을 줄여 3m 벽과 같은 밝기로(가까운 기둥·2~3m 벽이 흰 판이 되지 않게. 라운드 2: 2.2 → 3.0)
export const LIT_FAR = 9;   // inFlashlight 거리 감쇠 시작(m), +3m에서 0
// 손전등은 카메라 오른쪽 아래에 달려 있지만(그림자가 조금 보이게) 빛줄기는 가운데 점이 닿은 면으로 모은다(_probe).
// 예전엔 늘 6m 앞 한 점을 겨눠 1~2m 앞 벽에서는 빛 중심이 점보다 화면 높이의 4~5%만큼 오른쪽 아래로 떨어졌음(라운드 3 플레이테스트)
const SPOT_OFF = { right: 0.09, up: -0.11 };   // 카메라 기준 손전등 자리(m)
const CONV = { min: 0.6, max: 12 };           // 빛줄기를 모으는 거리(m). 아무것도 안 맞으면 max(거의 시선과 나란히)
// 빛줄기 레이가 맞힐 면: 숨긴 물건(부모가 숨겨져도)·유리·보이지 않는 판정 상자는 건너뜀
const solid = o => {
  if (!o.isMesh || !o.material || o.material.visible === false || o.material.transparent) return false;
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
};

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// hdr: HalfFloat(선형, 1 넘는 값 보존 → 합성에서 하이라이트를 부드럽게 눌러 줌). 아니면 sRGB8(어두운 영역 정밀도용).
function makeRT(w, h, depth = true, hdr = false) {
  const t = new THREE.WebGLRenderTarget(w, h, {
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthBuffer: depth,
    type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
  });
  if (!hdr) t.texture.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const COMMON_GLSL = /* glsl */`
float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
vec3 toSRGB(vec3 c){ c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - .055, step(.0031308, c)); }
// 가까운 벽이 손전등에 하얗게 타 버리지 않게 하이라이트 어깨(선형 값): .4부터 눌러 .92에서 멈춤(종이 흰색이 형광 흰색이 되지 않게. 라운드 2: 무릎 .5 → .4)
vec3 shoulder(vec3 c){ vec3 k = .4 + .52 * (1.0 - exp(-(c - .4) / .52)); return mix(c, k, step(.4, c)); }
vec3 toLin(vec3 c){ c = clamp(c, 0.0, 1.0); return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
`;
const QUAD_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// 화면 합성: mode 0 = 일반(원 안 high / 밖 low), mode 1 = CCTV 전체 화면
const POST_FRAG = /* glsl */`
uniform sampler2D tLow, tHigh;
uniform vec2 center;
uniform float radius, time, fade, flash, red, collapse, lowAmt, mode, staticAmt, gain;
varying vec2 vUv;
const vec2 OUT = vec2(${HW}.0, ${HH}.0);
const float LB = ${HW / LW}.0;          // low 픽셀 한 칸 = 화면 3픽셀
const float ASPECT = ${HW}.0 / ${HH}.0;
const float SAT = .87;
${COMMON_GLSL}
void main(){
  vec2 px = gl_FragCoord.xy;
  // collapse: 160×90 → 80×45 → 40×22
  float blk = collapse < .4 ? LB : (collapse < .7 ? LB * 2.0 : LB * 4.0);
  vec2 cell = floor(px / blk);
  // 손전등: 원 테두리 없이, 빛이 약해지는 만큼 화질도 서서히 내려간다(경계가 보이지 않게)
  float ld = length((px / OUT - center) * vec2(ASPECT, 1.0));
  float inside = 1.0 - smoothstep(radius * .55, radius * 1.15, ld);
  inside *= step(.02, radius);
  inside = max(inside, 1.0 - lowAmt);
  if (mode > .5 || blk > LB + .5) inside = 0.0;

  vec2 uv = vUv;
  if (mode > .5) { // CCTV: 가끔 가로줄이 밀림, 채널 바꿀 때 크게
    float row = floor(px.y / LB);
    float j = step(.982, hash(vec2(row, floor(time * 12.0))));
    uv.x += (j * (hash(vec2(row, time)) - .5) * 6.0 + staticAmt * (hash(vec2(row * 1.7, time)) - .5) * 24.0) / OUT.x;
  }
  vec3 col;
  if (blk < LB + .5) {
    vec3 lo = texture2D(tLow, uv).rgb;
    col = inside > .001 ? mix(lo, texture2D(tHigh, uv).rgb, inside) : lo;
  } else {
    vec2 bc = (cell + .5) * blk; float o = blk * .25;
    col = .25 * (texture2D(tLow, (bc + vec2(-o, -o)) / OUT).rgb + texture2D(tLow, (bc + vec2(o, -o)) / OUT).rgb
               + texture2D(tLow, (bc + vec2(-o, o)) / OUT).rgb + texture2D(tLow, (bc + vec2(o, o)) / OUT).rgb);
  }
  vec2 dcell = inside > .5 ? floor(px) : cell;   // 디더·잡음도 그 영역의 픽셀 크기로
  col = shoulder(col);
  if (mode < .5) col = mix(vec3(dot(col, vec3(.2126, .7152, .0722))), col, SAT); // 채도 조금 낮춤(바랜 1985년 역: 조끼·쑥색 띠·피부가 형광으로 뜨지 않게)
  col = toSRGB(col);

  if (mode > .5) { // CCTV 톤: 회색 + 살짝 녹색, 감도 올림, 주사선, 위로 흐르는 밝은 띠
    float g = dot(col, vec3(.299, .587, .114));
    col = mix(vec3(g), col, .28) * vec3(.84, 1.0, .86);
    col = col * gain + .028;
    col *= mod(floor(px.y), LB) < 1.0 ? .66 : 1.0;
    float band = fract(vUv.y + time * .11);
    col += .05 * smoothstep(.0, .04, band) * smoothstep(.12, .04, band);
  }
  float v = length((vUv - .5) * vec2(ASPECT, 1.0));
  col *= 1.0 - smoothstep(.45, 1.05, v) * .6;                     // 비네트
  col *= 1.0 - .25 * smoothstep(.35, 1.0, collapse);
  float lum = dot(col, vec3(.333));
  float gn = (mode > .5 ? .07 : .006 + .036 * smoothstep(.0, .35, lum)) + collapse * .012;
  col += (hash(dcell + fract(time * 7.13) * 117.0) - .5) * gn;     // 필름 잡음(어두운 곳은 약하게: 저해상도 형태가 묻히지 않게)
  // 색 단계 + 디더. 원 밖(160×90)은 IGN, 원 안(480×270)은 고정 무작위 디더 + 단계 더 촘촘히:
  // IGN은 고운 픽셀에서 규칙적인 망점으로 보였음(라운드 2)
  // 원 밖 IGN은 12fps로 자리를 옮겨 고정 격자 대신 아주 약하게 끓게, 아주 어두운 곳(lum < .03)은 디더를 끄고 반올림만:
  // 검정 바로 위 한 단(10/255)이 고정 격자로 켜졌다 꺼져 어둠에 체크무늬가 보였음(라운드 3)
  float L = mode > .5 ? 14.0 : mix(26.0, 40.0, inside);
  float dth = inside > .5 ? hash(dcell * .73 + 11.0) : ign(dcell + 5.588238 * floor(time * 12.0));
  dth = mix(.5, dth, smoothstep(.03, .12, lum));
  col = floor(col * L + dth) / L;
  col = mix(col, vec3(hash(floor(px / 2.0) + fract(time * 13.0) * 71.0)) * .75, staticAmt);
  col = mix(col, vec3(.55, .02, .02) + col * .4, red);
  col += flash;
  float er = smoothstep(.72, 1.0, collapse) * .45;                // '내가 지워지는' 칸
  if (hash(floor(px / (LB * 4.0)) * 1.37 + 3.1) < er) col *= .05;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0) * fade, 1.0);
}`;

// 책상 모니터: CCTV 80×45 넷을 2×2로 (160×90)
const MON_FRAG = /* glsl */`
uniform sampler2D t0, t1, t2, t3, tOver;
uniform float time, gain;
uniform vec4 has;
varying vec2 vUv;
${COMMON_GLSL}
void main(){
  vec2 px = gl_FragCoord.xy;
  float right = step(${CW}.0, px.x), bottom = 1.0 - step(${CH}.0, px.y);
  float slot = right + bottom * 2.0;
  vec2 lp = vec2(mod(px.x, ${CW}.0), mod(px.y, ${CH}.0));
  vec2 luv = lp / vec2(${CW}.0, ${CH}.0);
  vec3 c; float on;
  if (slot < .5) { c = texture2D(t0, luv).rgb; on = has.x; }
  else if (slot < 1.5) { c = texture2D(t1, luv).rgb; on = has.y; }
  else if (slot < 2.5) { c = texture2D(t2, luv).rgb; on = has.z; }
  else { c = texture2D(t3, luv).rgb; on = has.w; }
  c = toSRGB(shoulder(c));
  float g = dot(c, vec3(.299, .587, .114));
  c = mix(vec3(g), c, .28) * vec3(.84, 1.0, .86) * gain + .035;
  c += (hash(px + fract(time * 9.0) * 53.0) - .5) * .07;
  c *= mod(px.y, 2.0) < 1.0 ? .82 : 1.0;
  c = mix(vec3(hash(px + fract(time) * 31.0) * .3), c, on);
  if (lp.x < 1.0 || lp.y < 1.0) c = vec3(.015);
  vec4 o = texture2D(tOver, vUv);
  c = mix(c, o.rgb, o.a);
  gl_FragColor = vec4(toLin(c), 1.0);
}`;

// 3×5 픽셀 글씨
const GLYPH = {
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001',
  5: '111100111001111', 6: '111100111101111', 7: '111001001001001', 8: '111101111101111', 9: '111101111001111',
  C: '111100100100111', H: '101101111101101', R: '110101110101101', E: '111100110100111',
};
function pixText(x, str, px, py, col) {
  for (const chr of String(str)) {
    const g = GLYPH[chr];
    if (g) for (let i = 0; i < 15; i++) if (g[i] === '1') {
      x.fillStyle = 'rgba(0,0,0,.75)'; x.fillRect(px + i % 3 + 1, py + (i / 3 | 0) + 1, 1, 1);
      x.fillStyle = col; x.fillRect(px + i % 3, py + (i / 3 | 0), 1, 1);
    }
    px += 4;
  }
}

const _v = new THREE.Vector3(), _p = new THREE.Vector3(), _cp = new THREE.Vector3(), _q = new THREE.Vector3();
const _r = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3();
const _savePos = new THREE.Vector3(), _saveQ = new THREE.Quaternion();

export class Renderer {
  constructor(canvas) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.setPixelRatio(1);
    r.setSize(HW, HH, false);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.BasicShadowMap;
    r.shadowMap.autoUpdate = false;

    this.camera = new THREE.PerspectiveCamera(FOV, ASPECT, 0.05, 80);
    this.camera.rotation.order = 'YXZ';
    // 레이어: 1 = CCTV 카메라에만 보임, 2 = 맨눈(플레이어 카메라)에만 보임. (00:40 'CCTV엔 사람, 맨눈엔 덩어리')
    this.layers = { cctv: 1, eye: 2 };
    this.camera.layers.enable(this.layers.eye);
    this.scene = null;
    this.occluders = [];
    this.fx = { flash: 0, red: 0, fade: 1, collapse: 0, shake: 0, lowres: true };
    // 깜빡임 줄이기(설정): 손전등 떨림을 느리고 얕게, 번쩍임(fx.flash ≤ .12)·붉은 화면(fx.red ≤ .35)을 합성에서 제한. fx 값 자체는 건드리지 않음
    this.reduceFlicker = false;

    // 손전등: 카메라 오른쪽 아래에 달린 SpotLight. 시선을 살짝 늦게 따라온다.
    const s = this.spot = new THREE.SpotLight(FLASH.color, 0, FLASH.distance, FLASH.angle, FLASH.penumbra, FLASH.decay);
    s.castShadow = true;
    s.shadow.mapSize.set(512, 512);
    s.shadow.camera.near = 0.1;
    s.shadow.camera.far = FLASH.distance;
    s.shadow.bias = -0.0008;
    s.shadow.normalBias = 0.02;
    s.name = 'flashlight';
    s.target.name = 'flashlightTarget';
    const self = this;
    this.flashlight = {
      on: false,
      power: 1,     // 빛 세기 배율
      radius: 1,    // 원 반경 배율
      light: s,
      flicker(sec = 0.6) { self._flickT = Math.max(self._flickT, sec); },
      // 반드시 한 번 어두워졌다가 돌아옴(확률 아님): depth만큼 빛이 떨어졌다가 dur초에 걸쳐 복귀. 깜빡임 줄이기면 depth 절반
      dip(depth = 0.3, dur = 0.15) {
        depth = Math.max(0, Math.min(1, +depth || 0)) * (self.reduceFlicker ? 0.5 : 1);
        if (depth > 0) self._dips.push({ depth, dur: Math.max(0.03, +dur || 0.15), t: 0, shown: false });
        return true;
      },
      aim: null,    // { x, y } 화면 NDC(-1..1)로 원 중심을 옮김(시작 화면 구도용). null = 화면 가운데
    };
    this._aim = new THREE.Vector3(0, 0, -1);
    this._conv = this._convGoal = 1 / 6;   // 빛줄기를 모으는 거리의 역수(1/m). 역수로 부드럽게 옮겨야 먼 곳↔가까운 곳 사이에서 빛이 튀지 않음
    this._radius = 0;
    this._flick = 1;
    this._flickT = 0;
    this._dips = []; this._dip = 1;   // flashlight.dip 진행 중인 것들, 이번 프레임 배율
    this.circle = { center: new THREE.Vector2(0.5, 0.5), radius: 0 }; // 읽기용(화면 높이 단위)

    const ext = r.extensions;
    this._hdr = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float');
    this._low = makeRT(LW, LH, true, this._hdr);
    this._high = makeRT(HW, HH, true, this._hdr);
    this._post = new THREE.ShaderMaterial({
      uniforms: {
        tLow: { value: this._low.texture }, tHigh: { value: this._high.texture }, center: { value: this.circle.center },
        radius: { value: 0 }, time: { value: 0 }, fade: { value: 1 }, flash: { value: 0 }, red: { value: 0 },
        collapse: { value: 0 }, lowAmt: { value: 1 }, mode: { value: 0 }, staticAmt: { value: 0 }, gain: { value: 1.35 },
      },
      vertexShader: QUAD_VERT, fragmentShader: POST_FRAG, depthTest: false, depthWrite: false,
    });
    this._quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._postScene = new THREE.Scene();
    const pq = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this._post);
    pq.frustumCulled = false;
    this._postScene.add(pq);

    // CCTV
    this._cctv = [];
    this._cctvIdx = 0;
    this._cctvMode = null;
    this._static = 0;
    this.cctvFogScale = 0.3;   // CCTV 패스에서 안개 밀도 배율(먼 승강장까지 보이게)
    this.cctvGain = 2.1;       // CCTV 감도(밝기 배율). 00:40부터 역이 '야간 절전'으로 어두워서 저조도 카메라처럼 높게
    this.monitorTexture = null;

    this._time = 0;
    this._ray = new THREE.Raycaster();
    // 책상 모니터가 안 보이면 CCTV 순환 갱신을 건너뜀(역무실 밖·모니터 등 뒤·벽 너머)
    this.monitorCull = true;
    this._frustum = new THREE.Frustum();
    this._pv = new THREE.Matrix4();
    this._monPos = new THREE.Vector3(); this._monN = new THREE.Vector3(); this._camPos = new THREE.Vector3();
    this._monOccN = 0; this._monOcc = false; this._monWas = false;
    this.monitorLive = true;   // 읽기용: 지난 프레임에 모니터를 갱신했나
  }

  // ───────── 장면 ─────────
  setScene(scene) {
    if (this.spot.parent) this.spot.parent.remove(this.spot, this.spot.target);
    this.scene = scene;
    scene.add(this.spot, this.spot.target);
  }
  setOccluders(meshes) { this.occluders = meshes || []; } // 배열 참조를 그대로 씀(나중에 push해도 반영)

  // 순간이동·체크포인트 뒤: 늦게 따라오는 손전등과 원 반경을 바로 맞춤
  snap() {
    this.camera.updateMatrixWorld();
    this._aim.copy(this._aimDir(_f));
    this._flick = 1;
    this._radius = this._radiusTarget();
    if (this.scene) { this._probe(); this._near = this._nearGoal; this._conv = this._convGoal; }   // 순간이동 직후 가까운 벽이 한 번 번쩍 타지 않게
    this._placeSpot();
  }

  // ───────── 손전등 ─────────
  _radiusTarget() {
    const fl = this.flashlight;
    return fl.on ? CIRCLE * fl.radius * (0.82 + 0.18 * this._flick) * (0.9 + 0.1 * this._dip) : 0;
  }
  _placeSpot() {
    const cam = this.camera, s = this.spot;
    cam.getWorldPosition(_cp);
    _r.setFromMatrixColumn(cam.matrixWorld, 0).normalize();
    _u.setFromMatrixColumn(cam.matrixWorld, 1).normalize();
    s.position.copy(_cp).addScaledVector(_r, SPOT_OFF.right).addScaledVector(_u, SPOT_OFF.up);
    s.target.position.copy(_cp).addScaledVector(this._aim, 1 / this._conv);   // 시선이 닿은 점을 지나게: 빛 중심 = 가운데 점
    s.updateMatrixWorld();
    s.target.updateMatrixWorld();
  }
  _updateFlashlight(dt) {
    const fl = this.flashlight, cam = this.camera;
    this._aim.lerp(this._aimDir(_f), 1 - Math.exp(-dt * 13)).normalize();
    if (this._flickT > 0) {
      this._flickT -= dt;
      const calm = !!this.reduceFlicker;
      if (Math.random() < dt * (calm ? 4 : 16)) this._flick = Math.random() < 0.6 ? (calm ? 0.5 + Math.random() * 0.3 : 0.05 + Math.random() * 0.35) : 1;
      else this._flick += (1 - this._flick) * Math.min(1, dt * (calm ? 3 : 5));
    } else this._flick += (1 - this._flick) * Math.min(1, dt * 7);
    // dip: sin 반 주기로 내려갔다 올라옴. 프레임이 dur보다 길어도 첫 프레임엔 꼭 바닥 근처를 한 번 보여 줌
    this._dip = 1;
    for (const d of this._dips) {
      d.t += dt;
      let x = d.t / d.dur;
      if (!d.shown) { x = Math.min(x, 0.5); d.shown = true; }
      if (x < 1) this._dip *= 1 - d.depth * Math.sin(Math.PI * x);
    }
    this._dips = this._dips.filter(d => !d.shown || d.t < d.dur);
    if (fl.on && this.scene && (this._nearT = (this._nearT || 0) + 1) % 4 === 0) this._probe();
    this._near = (this._near ?? 1) + ((this._nearGoal ?? 1) - (this._near ?? 1)) * (1 - Math.exp(-dt * 6));
    this._conv += (this._convGoal - this._conv) * (1 - Math.exp(-dt * 12));
    this.spot.intensity = fl.on ? FLASH.intensity * fl.power * this._flick * this._near * this._dip : 0;
    this._radius += (this._radiusTarget() - this._radius) * (1 - Math.exp(-dt * 16));
    if (!fl.on && this._radius < 0.004) this._radius = 0;
    this._placeSpot();
  }
  // 빛줄기 방향(_aim = 원 중심)으로 카메라에서 레이 하나. 맞은 면까지 거리 d로
  //  (1) 빛줄기를 그 점에 모으고(_convGoal), (2) NEAR_REF 안이면 (d/NEAR_REF)²만큼 빛을 줄인다(_nearGoal: 가까운 면이 하얗게 타지 않게 —
  //  거리 제곱 감쇠를 되돌려 3m 벽 밝기로, 사람 눈이 적응하듯). 판정 중심은 빛 중심·합성 원 중심과 같은 _aim(flashlight.aim이 있어도 같게).
  _probe() {
    const nr = this._probeRay || (this._probeRay = new THREE.Raycaster());
    this.camera.getWorldPosition(_cp);
    nr.set(_cp, this._aim); nr.near = 0; nr.far = CONV.max;
    nr.layers.mask = this.camera.layers.mask;   // 맨눈 레이어(CCTV 전용 인물은 빼고, 맨눈 전용 덩어리는 넣음)
    const hit = nr.intersectObjects(this.scene.children, true).find(h => solid(h.object));
    const d = hit ? hit.distance : Infinity;
    this._nearGoal = d < NEAR_REF ? Math.max(0.06, (d / NEAR_REF) ** 2) : 1;
    this._convGoal = 1 / Math.min(CONV.max, Math.max(CONV.min, d));
    return this._nearGoal;
  }
  // 손전등이 향할 방향: 보통은 시선, flashlight.aim이 있으면 화면의 그 점을 지나는 방향
  _aimDir(out) {
    const cam = this.camera, a = this.flashlight.aim;
    if (!a) return cam.getWorldDirection(out);
    cam.getWorldPosition(_cp);
    return out.set(a.x || 0, a.y || 0, 0.5).unproject(cam).sub(_cp).normalize();
  }
  // 지금 카메라 기준 손전등 원 중심(uv 0..1)
  _center(out) {
    const cam = this.camera;
    cam.getWorldPosition(_p).addScaledVector(this._aim, 6).project(cam);
    return out.set(_p.x * 0.5 + 0.5, _p.y * 0.5 + 0.5);
  }
  _shownRadius() { return this._radius * (1 - smooth(0, 0.35, this.fx.collapse)); }

  // ───────── 판정 ─────────
  // cam 공간으로: { depth, nx, ny, dist } 또는 null(뒤)
  _proj(cam, pos) {
    cam.updateMatrixWorld();
    cam.getWorldPosition(_cp);
    _v.copy(pos).applyMatrix4(cam.matrixWorldInverse);
    if (_v.z > -0.02) return null;
    const depth = -_v.z, th = Math.tan(cam.fov / 2 * Math.PI / 180);
    return { depth, th, nx: _v.x / depth / (th * cam.aspect), ny: _v.y / depth / th, dist: _cp.distanceTo(pos) };
  }
  // from(_cp)에서 pos까지 occluders에 모두 가리면 true (중심과 위쪽 한 점)
  _blocked(from, pos, radius) {
    if (!this.occluders || !this.occluders.length) return false;
    const ray = this._ray;
    for (let i = 0; i < 2; i++) {
      _q.copy(pos); if (i === 1) _q.y += radius * 0.7;
      _v.copy(_q).sub(from);
      const len = _v.length();
      if (len < 1e-3) return false;
      ray.set(from, _v.multiplyScalar(1 / len));
      ray.near = 0; ray.far = Math.max(0, len - Math.max(0.12, radius * 0.5));
      if (!ray.intersectObjects(this.occluders, true).some(h => h.object.visible)) return false;
    }
    return true;
  }
  inFlashlight(pos, radius = 0.3) {
    const R = this._shownRadius();
    if (!this.flashlight.on || R < 0.01) return 0;
    const pr = this._proj(this.camera, pos);
    if (!pr) return 0;
    const c = this._center(this.circle.center);
    const dx = (pr.nx * 0.5 + 0.5 - c.x) * ASPECT, dy = pr.ny * 0.5 + 0.5 - c.y;
    const rs = radius / (2 * pr.depth * pr.th);                  // 물체 반경(화면 높이 단위)
    const d = Math.max(0, Math.hypot(dx, dy) - rs);
    let v = 1 - smooth(0.35 * R, 1.15 * R, d);                   // 원 가장자리 ≈ 0.09, 원보다 15% 밖에서 0
    if (pr.dist > LIT_FAR) v *= Math.max(0, 1 - (pr.dist - LIT_FAR) / 3);
    if (v <= 0) return 0;
    return this._blocked(_cp, pos, radius) ? 0 : v;              // _cp = _proj가 넣은 카메라 위치
  }
  _visible(cam, pos, radius) {
    const pr = this._proj(cam, pos);
    if (!pr || pr.depth > cam.far) return 0;
    const rx = radius / (pr.depth * pr.th * cam.aspect), ry = radius / (pr.depth * pr.th);
    if (Math.abs(pr.nx) - rx > 1 || Math.abs(pr.ny) - ry > 1) return 0;
    const c = Math.hypot(pr.nx * cam.aspect, pr.ny) / Math.hypot(cam.aspect, 1);
    const v = Math.min(1, Math.max(0.02, 1 - c));
    return this._blocked(_cp, pos, radius) ? 0 : v;
  }
  // 플레이어 시점에서 보이는 정도(화면 어딘가에 걸치면 >0, 정중앙 1, 가리면 0). 손전등 무관.
  onScreen(pos, radius = 0.3) { return this._visible(this.camera, pos, radius); }
  // CCTV 채널(생략하면 지금 보는 채널)에서 보이는 정도
  onCCTV(pos, ch = this._cctvMode, radius = 0.3) {
    const c = this._cctv.find(e => e.ch === ch);
    return c ? this._visible(c.cam, pos, radius) : 0;
  }

  // ───────── CCTV ─────────
  setupCCTV(list, monitorMesh) {
    for (const c of this._cctv) c.rt.dispose();
    this._cctv = (list || []).map(c => {
      const cam = new THREE.PerspectiveCamera(c.fov || 60, ASPECT, 0.05, 70);
      cam.layers.enable(this.layers.cctv);
      cam.position.set(c.pos[0], c.pos[1], c.pos[2]);
      cam.lookAt(c.target[0], c.target[1], c.target[2]);
      cam.updateMatrixWorld();
      return { ch: c.ch, label: c.label, cam, rt: makeRT(CW, CH, true, this._hdr) };
    });
    this.cctvCameras = new Map(this._cctv.map(c => [c.ch, c.cam]));
    if (!this._monRT) {
      this._monRT = makeRT(CW * 2, CH * 2, false);
      const cv = document.createElement('canvas'); cv.width = CW * 2; cv.height = CH * 2;
      this._overCanvas = cv;
      this._over = new THREE.CanvasTexture(cv);
      this._over.magFilter = this._over.minFilter = THREE.NearestFilter;
      this._over.generateMipmaps = false;
      this._monMat = new THREE.ShaderMaterial({
        uniforms: {
          t0: { value: null }, t1: { value: null }, t2: { value: null }, t3: { value: null }, tOver: { value: this._over },
          time: { value: 0 }, gain: { value: this.cctvGain }, has: { value: new THREE.Vector4() },
        },
        vertexShader: QUAD_VERT, fragmentShader: MON_FRAG, depthTest: false, depthWrite: false,
      });
      this._monScene = new THREE.Scene();
      const mq = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this._monMat);
      mq.frustumCulled = false;
      this._monScene.add(mq);
      this.monitorTexture = this._monRT.texture;
    }
    const u = this._monMat.uniforms, has = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) { const c = this._cctv[i]; u['t' + i].value = c ? c.rt.texture : this._low.texture; has[i] = c ? 1 : 0; }
    u.has.value.set(...has);
    this._recBlink = -1;
    this._drawOverlay(true);
    // 첫 프레임부터 빈 칸이 없게 전부 한 번 그림(장면이 있으면)
    if (this.scene) for (const c of this._cctv) this._renderCCTV(c, c.rt);
    if (monitorMesh && monitorMesh.material) {
      const m = monitorMesh.material;
      m.map = this.monitorTexture;
      if (!m.isMeshBasicMaterial && m.emissive) { m.emissiveMap = this.monitorTexture; m.emissive.setRGB(1, 1, 1); }
      m.needsUpdate = true;
    }
    this.monitorMesh = monitorMesh || null;
  }
  _drawOverlay(force) {
    const blink = Math.floor(this._time * 1.6) % 2;
    if (!force && blink === this._recBlink) return;
    this._recBlink = blink;
    const x = this._overCanvas.getContext('2d');
    x.clearRect(0, 0, CW * 2, CH * 2);
    for (let i = 0; i < 4; i++) {
      const c = this._cctv[i]; if (!c) continue;
      const ox = (i % 2) * CW, oy = (i >> 1) * CH;
      pixText(x, 'CH' + c.ch, ox + 3, oy + 3, '#e8eee0');
      if (blink) { x.fillStyle = '#ff2a1c'; x.fillRect(ox + CW - 19, oy + 4, 3, 3); }
      pixText(x, 'REC', ox + CW - 14, oy + 3, '#e8eee0');
    }
    this._over.needsUpdate = true;
  }
  _withCCTVFog(fn) {
    const f = this.scene.fog;
    if (!f) return fn();
    if (f.isFogExp2) { const d = f.density; f.density = d * this.cctvFogScale; fn(); f.density = d; }
    else { const far = f.far; f.far = far / Math.max(0.05, this.cctvFogScale); fn(); f.far = far; }
  }
  // 책상 모니터 화면이 이 카메라에 보이나: 시야 절두체 안 + 앞면 + 16m 안 + 벽에 안 가림(가림 판정은 8프레임마다)
  _monitorVisible() {
    const m = this.monitorMesh;
    if (!this.monitorCull || !m || !m.isMesh) return true;
    if (!m.visible) return false;
    const cam = this.camera;
    m.updateWorldMatrix(true, false);
    this._pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this._frustum.setFromProjectionMatrix(this._pv);
    if (!this._frustum.intersectsObject(m)) return false;
    m.getWorldPosition(this._monPos); cam.getWorldPosition(this._camPos);
    if (this._camPos.distanceTo(this._monPos) > 16) return false;
    this._monN.set(0, 0, 1).transformDirection(m.matrixWorld);
    if (this._monN.dot(_v.copy(this._camPos).sub(this._monPos)) <= 0) return false; // 화면 뒤쪽
    if (--this._monOccN <= 0 || !this._monWas) { this._monOccN = 8; this._monOcc = this._blocked(this._camPos, this._monPos, 0.1); }
    return !this._monOcc;
  }
  _renderCCTV(c, target) {
    const r = this.renderer;
    this._withCCTVFog(() => { r.setRenderTarget(target); r.render(this.scene, c.cam); });
  }
  // 숫자면 그 채널을 전체 화면으로, null이면 일반 시점. 없는 채널이면 false.
  cctvMode(ch) {
    if (ch == null) { this._cctvMode = null; return true; }
    if (!this._cctv.find(c => c.ch === ch)) return false;
    if (this._cctvMode !== ch) this._static = 0.4;
    this._cctvMode = ch;
    return true;
  }
  get cctvChannel() { return this._cctvMode; }

  // ───────── 매 프레임 ─────────
  render(dt = 1 / 60, t) {
    if (!this.scene) return;
    dt = Math.min(Math.max(dt || 0, 0), 0.1);
    this._time = t != null ? t : performance.now() / 1000;
    const r = this.renderer, fx = this.fx, cam = this.camera, scene = this.scene;

    cam.updateMatrixWorld();
    this._updateFlashlight(dt);

    const shake = fx.shake || 0;
    if (shake > 0) {
      _savePos.copy(cam.position); _saveQ.copy(cam.quaternion);
      cam.rotateY((Math.random() - 0.5) * shake * 0.05);
      cam.rotateX((Math.random() - 0.5) * shake * 0.05);
      cam.position.x += (Math.random() - 0.5) * shake * 0.03;
      cam.position.y += (Math.random() - 0.5) * shake * 0.03;
      cam.updateMatrixWorld();
    }

    const u = this._post.uniforms, collapse = Math.min(1, Math.max(0, fx.collapse || 0));
    this._center(this.circle.center);
    this.circle.radius = this._shownRadius();

    const live = this._cctvMode != null ? this._cctv.find(c => c.ch === this._cctvMode) : null;
    const black = fx.fade != null && fx.fade <= 0.001;   // 완전 암전이면 장면 패스는 생략하고 합성만(fade 0)
    if (!black && live) {
      r.shadowMap.needsUpdate = this.spot.intensity > 0;
      this._renderCCTV(live, this._low);   // CCTV 전체 화면: 그 채널만
      u.mode.value = 1;
      this._monWas = false;               // 나오면 모니터 전 채널을 새로
    } else if (!black) {
      u.mode.value = 0;
      const monVis = this._cctv.length > 0 && this._monitorVisible();
      if (monVis) { // 한 프레임에 한 채널씩 돌아가며. 안 보이다가 다시 보이면 낡은 화면이 안 남게 전부 한 번
        if (!this._monWas) for (const c of this._cctv) this._renderCCTV(c, c.rt);
        else {
          this._cctvIdx = (this._cctvIdx + 1) % this._cctv.length;
          const c = this._cctv[this._cctvIdx];
          this._renderCCTV(c, c.rt);
        }
        this._drawOverlay(false);
        this._monMat.uniforms.time.value = this._time;
        this._monMat.uniforms.gain.value = this.cctvGain;
        r.setRenderTarget(this._monRT); r.render(this._monScene, this._quadCam);
      }
      this._monWas = monVis; this.monitorLive = monVis;
      const lowres = fx.lowres !== false, useLow = lowres || collapse > 0;
      // 480×270 패스가 필요한가: 합성 셰이더의 inside와 같은 조건(원 반경 ≥ .02 이거나 저해상도 끔). 손전등이 꺼져 원이 없으면 건너뜀
      const needHigh = collapse < 0.4 && (this.circle.radius >= 0.02 || !useLow);
      // 그림자는 프레임당 한 번, 플레이어 시점 패스에서(레이어가 맨눈 기준이 되게). CCTV 패스는 지난 것을 씀. 손전등 빛이 0이면 그림자 맵도 안 그림
      r.shadowMap.needsUpdate = this.spot.intensity > 0;
      if (useLow) { r.setRenderTarget(this._low); r.render(scene, cam); }
      if (needHigh) { r.setRenderTarget(this._high); r.render(scene, cam); }
      this.highLive = needHigh;   // 읽기용: 지난 프레임에 480×270 패스를 그렸나
      u.lowAmt.value = useLow ? 1 : 0;
    }
    this._static = Math.max(0, this._static - dt * 2.2);

    u.radius.value = this.circle.radius;
    u.time.value = this._time;
    u.fade.value = fx.fade == null ? 1 : fx.fade;
    u.flash.value = this.reduceFlicker ? Math.min(0.12, fx.flash || 0) : fx.flash || 0;
    u.red.value = this.reduceFlicker ? Math.min(0.35, fx.red || 0) : fx.red || 0;
    u.collapse.value = collapse;
    u.staticAmt.value = this._static;
    u.gain.value = this.cctvGain;
    r.setRenderTarget(null);
    r.render(this._postScene, this._quadCam);

    if (shake > 0) { cam.position.copy(_savePos); cam.quaternion.copy(_saveQ); cam.updateMatrixWorld(); }
  }
}
