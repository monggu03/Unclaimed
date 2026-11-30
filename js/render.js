// 인수인계 / Unclaimed — 화면 (Render 담당)
// 어둠은 160×90, 손전등 원 안만 480×270. 장면을 두 번 그리고 셰이더로 합친다.
// 원 경계는 섞는다: 원 반경의 .55배부터 1.15배까지 빛이 약해지는 만큼 high → low로 서서히 넘어가 테두리가 보이지 않음.
// three r187: 라이트 세기는 물리 단위(칸델라, decay 2), 렌더 타깃에는 선형 값이 들어가므로
// 타깃 텍스처를 sRGB(SRGB8_ALPHA8)로 두어 어두운 영역 정밀도를 지키고, 합성 셰이더에서 직접 sRGB로 바꾼다.
// 2장 '창에 비친 칸': addMirror로 등록한 유리 면마다 거울 카메라 패스를 프레임당 한 번(낮은/높은 패스 앞). 아래 '거울' 절.
//   수정 1라운드: 반사 가독성(f0·지우기 색), 섬광 번쩍·되살아남, 면마다 30Hz 번갈아 그리기, 예외에도 렌더러 상태 되돌림, warmMirrors(미리 컴파일)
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

// ───────── 거울(2장 '창에 비친 칸') ─────────
// 방식: three r187 Reflector(MIT, vendor/jsm/objects/Reflector.js)의 계산 — 거울 너머 가상 카메라 + 비스듬한 근평면(Lengyel).
// 다른 점: (1) onBeforeRender가 아니라 render() 앞에서 프레임당 한 번(낮은/높은 패스가 같은 결과를 씀),
// (2) 가상 카메라 절두체를 '화면에서 유리가 차지하는 사각형'에만 맞춤(160×90 낮은 패스 격자에 맞춰 자름) →
//     128×48 텍셀을 유리에만 쓰고, 사각형이 128×48 안이면 텍셀 하나 = 낮은 패스 픽셀 하나(어둠 속 저해상도와 격자가 같음).
//     절두체가 좁으니 거울 패스에서 컬링도 많이 됨,
// (3) 반사는 더하기(Additive): 밝은 객실은 또렷이, 검은 손님은 반사 속 구멍.
const MIRROR_LAYER = 3;                       // 반사에만 보이는 것(맨눈·CCTV 카메라는 안 봄)
const MIRROR_BIAS = 0.02;                     // 근평면을 거울면에서 객실 쪽으로 2cm(벽 안쪽 면·좌석 등받이 끝이 반사에서 지글거리지 않게)
// 뒤 겹(색유리). 수정 1라운드: opacity .25 → .08 — 반사를 지운 뒤 바깥(철교·터널)이 어둡게 묻히지 않고 보이게
const GLASS_TINT = 0x0a0d10, GLASS_OPACITY = 0.08;
const GLARE_UP = 0.12, GLARE_DOWN = 0.6;      // 섬광(흰 번짐): 0.12초에 걸쳐 오르고 0.6초에 걸쳐 내림 (CH2 §3.2, data MIRROR). 반사 세기는 setMirrorStrength가 따로
// 반사 밝기: 정면 F0, 스칠수록 F90 쪽으로(유리 프레넬을 과장 — 칸 끝을 보면 창이 더 거울 같아짐). 약간 차가운 유리 색.
// 수정 1라운드: f0 .42 → .62 (반사 속 인물이 검은 창 앞에서 묻혔음)
// clear = 거울 패스 지우기 색(sRGB). 반사 속 '건너편 창'(클리핑으로 비는 곳)이 이 색의 어두운 유리판이 된다.
//   검정이면 그 앞에 앉은 어두운 옷·검은 손님이 배경과 똑같이 검어서 안 읽혔음 → 회색 판 앞의 실루엣이 됨. 검은 손님은 판보다 어두운 '구멍'
export const MIRROR_LOOK = { f0: 0.62, f90: 0.9, pow: 3.0, tint: [0.9, 0.97, 1.0], clear: 0x15191d };
const MIRROR_MIN = 0.02;                      // 보이는 세기가 이보다 약하면 그 면의 거울 패스를 건너뜀
// 섬광 '번쩍': 빛이 유리에 닿는 순간 면 전체를 amp(선형)만큼 하얗게, hold초 유지 → end초에 사라짐(1라운드: 전체항 .012만으로는 회색이 될 뿐이었음).
// 깜빡임 줄이기면 calm. 빛줄기가 창-기둥-창을 훑을 때 연달아 번쩍이지 않게 cool초 안에는 다시 안 터짐
const GLARE_BURST = { amp: 0.3, hold: 0.1, end: 0.2, calm: 0.1, cool: 0.6 };
// 지운 뒤 '되살아남': 반사가 돌아오는 0.6초(rig가 세기를 0→1로 올림) 동안 어둡게 페이드되는 대신 텍셀이 하나씩 제 밝기로 돋아남.
// 진행 p = 지금 세기 / 지우기 전 세기, 돋는 몫 = p²(처음엔 드문드문, 끝에 한꺼번에). 텍셀 순서는 무작위 + 빛이 닿았던 자리일수록 늦게(가장자리부터 메워짐)
const REVIVE = { soft: 0.25, near: 0.45, nearR2: 0.35, timeout: 1.5 };
// 2면 번갈아 그리기(면마다 30Hz): 쉬는 면은 지난 프레임 텍스처·투영을 그대로 씀(거울 너머 가상 카메라 위치만 눈 위치에 달려 있어 고개만 돌리면 그대로 맞음).
// 그릴 때 사각형을 pad(낮은 패스 픽셀)만큼 넓혀 두고, 그 뒤 시선이 pad 픽셀만큼(가로 화각 기준 각도) 넘게 돌았거나 눈이 move(m) 넘게 움직였거나
// 지금 사각형이 넓힌 범위를 벗어났으면 그 면도 이번 프레임에 다시(빠르게 돌 때는 두 면 다 매 프레임 — 맞는 그림이 먼저)
// move1: 한 면 반 속도(mirrorHalfRate)일 때. 걸으면(프레임당 2cm 넘게) 매 프레임 — 걷는 동안 반사만 30Hz로 끊겨 움직이는 게 보였음(시험: 짝/홀 프레임 변화량 7% 차)
const MIRROR_ALT = { pad: 3, move: 0.06, move1: 0.01 };
const ALT_TURN = MIRROR_ALT.pad * 2 * Math.atan(TAN_HALF * ASPECT) / LW;   // pad 픽셀에 해당하는 회전(rad) ≈ 1.9°
const NO_CLIP = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e5);   // 아무것도 자르지 않는 평면(아래 '클리핑 평면 수' 주석)
const FAR_MARGIN = 0.15;                      // 건너편 면(마주 보는 거울)에서 이만큼 바깥까지가 객실(건너편 벽 두께 + 유리 1cm)
const ENDS_MARGIN = 0.7;                      // 유리 띠 길이 방향 끝에서 이만큼 너머(칸 끝 벽·연결문·연결 통로 0.6m까지)는 반사에 넣음, 그 밖(옆 칸)은 뺌

const MIRROR_VERT = /* glsl */`
uniform mat4 tm;
varying vec4 vUv;
varying vec3 vW;
void main(){
  vUv = tm * vec4(position, 1.0);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
// 앞 겹: 반사 텍스처를 더함 + 섬광(흰 번짐). hi = 1이면 480×270 패스(손전등 원 안): 쌍선형으로 부드럽게 —
// 원 밖(160×90)은 텍셀 = 픽셀이라 최근접 그대로. 원 경계 합성에서 둘이 섞여도 같은 그림의 두 화질이라 테두리가 안 보임
// rev < 1: '되살아남' 중(위 REVIVE). 텍셀마다 문턱 = 무작위와 '빛이 닿았던 자리 가까움'을 섞은 값, 진행이 문턱을 넘으면 제 밝기로 돋음
// burst: 섬광 순간 면 전체를 하얗게(선형 값, 밝기·깜빡임 줄이기 반영은 JS에서)
const MIRROR_FRAG = /* glsl */`
uniform sampler2D tRefl;
uniform vec2 rtSize, org, used;     // 렌더 타깃(아틀라스) 크기, 이 면 칸의 시작, 이번 프레임에 쓴 영역(텍셀)
uniform float strength, hi, glare, burst, rev, f0, f90, fpow;
uniform vec3 tint, camPos, nrm, glareC;
varying vec4 vUv;
varying vec3 vW;
float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float gNear;
vec3 tap(vec2 t){
  vec2 c = clamp(t, org, org + used - 1.0);
  vec3 col = texture2D(tRefl, (c + .5) / rtSize).rgb;
  if (rev < .999) {
    float th = mix(hash(c * 1.37 + 17.0), gNear, ${REVIVE.near});
    col *= clamp((rev * (1.0 + ${REVIVE.soft}) - th) / ${REVIVE.soft}, 0.0, 1.0);
  }
  return col;
}
void main(){
  vec3 col = vec3(0.0);
  float d = distance(vW, glareC);
  if (strength > .001) {
    gNear = exp(-d * d / ${REVIVE.nearR2});
    vec2 t = vUv.xy / vUv.w * rtSize;   // 텍셀 좌표
    vec3 c;
    if (hi > .5) {
      vec2 b = t - .5, i = floor(b), f = b - i;
      c = mix(mix(tap(i), tap(i + vec2(1.0, 0.0)), f.x), mix(tap(i + vec2(0.0, 1.0)), tap(i + vec2(1.0)), f.x), f.y);
    } else c = tap(floor(t));
    float ct = abs(dot(normalize(camPos - vW), nrm));
    col = c * tint * strength * mix(f0, f90, pow(1.0 - ct, fpow));
  }
  if (glare > .001) {               // 손전등 섬광: 작은 뜨거운 점 + 우윳빛 번짐 + 면 전체가 조금 하얘짐
    // 1라운드: 번짐 .5 → .22, 넓은 번짐 .07 → .035 — 번쩍(burst) 뒤에는 지워진 창 너머 바깥이 회색 막에 덮이지 않게
    col += glare * vec3(1.0, .95, .86) * (2.2 * exp(-d * d / .006) + .22 * exp(-d * d / .16) + .035 * exp(-d / .9) + .012);
  }
  col += burst * vec3(1.0, .95, .86);   // 번쩍(첫 0.1~0.2초)
  gl_FragColor = vec4(col, 1.0);
}`;
const TEX_KEYS = ['map', 'emissiveMap', 'alphaMap', 'normalMap', 'bumpMap', 'specularMap', 'aoMap', 'lightMap'];

// 박스 꼭짓점 8개 사이 모서리 12개(비트 하나만 다른 쌍)
const BOX_EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
const _corners = Array.from({ length: 8 }, () => new THREE.Vector3());
const _mvm = new THREE.Matrix4(), _refl = new THREE.Matrix4(), _flipX = new THREE.Matrix4().makeScale(-1, 1, 1);
const _plane = new THREE.Plane(), _plane2 = new THREE.Plane(), _clip4 = new THREE.Vector4(), _q4 = new THREE.Vector4();
const _mv = new THREE.Vector3(), _mn = new THREE.Vector3();
// 반사 행렬(평면 n·p + c = 0에 대해)
function reflectMatrix(out, n, c) {
  const { x, y, z } = n;
  return out.set(
    1 - 2 * x * x, -2 * x * y, -2 * x * z, -2 * c * x,
    -2 * y * x, 1 - 2 * y * y, -2 * y * z, -2 * c * y,
    -2 * z * x, -2 * z * y, 1 - 2 * z * z, -2 * c * z,
    0, 0, 0, 1);
}
// AABB(중심 ctr, 반 크기 half)가 평면의 음수 쪽(거리 < k)에 통째로 있나
function outside(p, c, k) {
  const n = p.normal;
  return n.x * c.ctr.x + n.y * c.ctr.y + n.z * c.ctr.z + p.constant + Math.abs(n.x) * c.half.x + Math.abs(n.y) * c.half.y + Math.abs(n.z) * c.half.z < k;
}
// 숨김(부모 포함)·장면에서 빠진 메시는 그리지 않음
function shownIn(o, scene) {
  for (let p = o; p; p = p.parent) { if (!p.visible) return false; if (p === scene) return true; }
  return false;
}

const _v = new THREE.Vector3(), _p = new THREE.Vector3(), _cp = new THREE.Vector3(), _q = new THREE.Vector3();
const _r = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3();
const _savePos = new THREE.Vector3(), _saveQ = new THREE.Quaternion(), _cq = new THREE.Quaternion();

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
    // 3 = 반사에만 보임(2장 창에 비친 승객). 거울 카메라 = 0|2|3, 맨눈 = 0|2, CCTV = 0|1
    this.layers = { cctv: 1, eye: 2, mirror: MIRROR_LAYER };
    this.camera.layers.enable(this.layers.eye);
    this.camera.layers.disable(MIRROR_LAYER);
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

    // 거울(2장). 하나도 없으면 render()는 1장과 똑같이 돈다(비용 0)
    this._mirrors = new Map();
    this._mirrorSeq = 0;
    this._noClip = [NO_CLIP, NO_CLIP];
    this._mirrorPlanes = [NO_CLIP, NO_CLIP];
    this.mirrorSmooth = true;      // 손전등 원 안(480×270)에서 반사를 쌍선형으로 부드럽게(false면 원 밖과 같은 최근접 덩어리)
    this.mirrorAlternate = true;   // 두 면 이상이 보이면 프레임마다 한 면씩 그림(면마다 30Hz, 위 MIRROR_ALT). false면 매 프레임 전부
    this.mirrorHalfRate = true;    // (mirrorAlternate일 때) 한 면만 보여도 두 프레임에 한 번. 빠르게 돌거나 움직이면 매 프레임
    this.mirrorLook = Object.assign({}, MIRROR_LOOK);   // 반사 모양(f0·f90·pow·clear). 매 프레임 읽음(조정·시험용)
    this.mirrorSortPrograms = true; // 거울 패스 안에서 불투명 물체를 프로그램(셰이더)끼리 모아 그림(패스마다 프로그램 전환을 줄임). 거울 패스에만
    // 읽기용: 지난 프레임 거울 패스 수, 그 패스들의 드로콜, 객실 밖이라 뺀 물체 수, 그리지 않고 지난 텍스처를 쓴 면 수, 패스 중 예외 수(누적)
    this.mirrorStats = { passes: 0, calls: 0, culled: 0, reused: 0, errors: 0 };
    this._aabb = new WeakMap(); this._slabList = [];
    this._mirrorFrame = 0; this._mirrorSnap = true; this._mirrorErrT = -1e9;
    this._mirrorSort = null;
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
    this._mirrorSnap = true;   // 거울: 다음 프레임은 묵은 텍스처를 쓰지 않고 보이는 면을 전부 새로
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

  // ───────── 거울 (2장 '창에 비친 칸') ─────────
  // addMirror({ id, mesh, plane, clip, res=[128,48], strength=1, ends=true }) → id
  //  mesh  유리 띠 메시. 재질은 render가 맡는다(뒤 = 어두운 색유리 opacity .25, 앞 = 반사 더하기 + 섬광, 둘 다 양면).
  //        그림자를 드리우지 않게 castShadow = false. 자식으로 앞 겹 메시(이름 mirrorFront, 레이캐스트 안 됨)를 붙임.
  //        removeMirror 때 원래 재질·castShadow로 돌려놓음
  //  plane 거울면(THREE.Plane, 월드). 법선 방향은 아무래도 됨: clip 쪽(없으면 카메라 쪽)을 객실 쪽으로 봄. 없으면 메시의 +z 면
  //  clip  객실 안쪽만 남기는 평면. 거울 패스 동안 renderer.clippingPlanes = [clip, 건너편 경계](건너편 경계 = 마주 보는 거울면을
  //        FAR_MARGIN만큼 바깥으로 — 같은 쪽 벽 평면을 줘도 건너편 창밖 풍경이 반사에 안 들어감). plane·clip은 참조로 들고 있어 월드가 고치면 따라감
  //  ends  기본 true: 유리 띠 길이 방향 끝(±ENDS_MARGIN) 너머에 통째로 있는 물체는 반사에서 뺌(옆 칸 — 반사 속 연결문 유리 몇 텍셀뿐인데
  //        패스 비용의 절반). 띠가 방 전체 길이가 아닌 거울이면 false
  // 카메라가 거울면 바깥쪽(객실 밖, 예: 탑승 전 승강장)에 있거나, 유리가 화면에 없거나, 세기가 0이면 그 면의 패스를 건너뜀.
  // 거울이 하나라도 있는 동안 renderer.clippingPlanes는 render가 씀(일반 패스엔 안 자르는 평면 둘)
  addMirror({ id, mesh, plane = null, clip = null, res = [128, 48], strength = 1, ends = true } = {}) {
    if (mesh && !mesh.isMesh) { let f = null; mesh.traverse(o => { if (!f && o.isMesh) f = o; }); mesh = f; }
    if (!mesh) throw new Error('addMirror: 유리 메시가 없음');
    id = id != null ? String(id) : 'mirror' + (++this._mirrorSeq);
    if (this._mirrors.has(id)) this.removeMirror(id);
    for (const [k, o] of [...this._mirrors]) if (o.mesh === mesh) this.removeMirror(k);   // 같은 메시를 두 번 덮지 않음
    const RW = Math.max(1, (res && res[0]) | 0 || 128), RH = Math.max(1, (res && res[1]) | 0 || 48);
    const cam = new THREE.PerspectiveCamera();
    cam.matrixAutoUpdate = false; cam.matrixWorldAutoUpdate = false;   // 행렬은 _mirrorPass가 직접 씀
    cam.layers.mask = 1 | (1 << this.layers.eye) | (1 << MIRROR_LAYER);
    const tm = new THREE.Matrix4();
    const { front, back } = this._mirrorMaterials(RW, RH, tm);
    const fm = new THREE.Mesh(mesh.geometry, front);
    fm.name = 'mirrorFront'; fm.renderOrder = mesh.renderOrder + 1; fm.layers.mask = mesh.layers.mask;
    fm.castShadow = fm.receiveShadow = false; fm.raycast = () => {}; fm.userData.mirror = id;
    const m = {
      id, mesh, plane, clip, RW, RH, ox: 0, cam, tm, front, back, fm, ends: ends !== false, gbox: new THREE.Box3(),
      orig: { material: mesh.material, castShadow: mesh.castShadow },
      base: 1, from: 1, to: 1, rampT: 0, rampDur: 0,
      glareOn: false, g: 0, gc: new THREE.Vector3(), gcSet: false,
      shown: 1, live: false, pl: new THREE.Plane(), far: new THREE.Plane(), hasFar: false,
      // 번쩍(gPrev 지난 프레임 섬광, ga 섬광 나이, burst 0..1, burstAt 마지막 번쩍 시각) · 되살아남(rev 중인가, peak 지우기 전 세기, full 평소 세기, revP 진행, revT 섬광 끈 뒤 시간)
      gPrev: false, ga: 0, burst: 0, burstAt: -1e9, bursting: false, rev: false, peak: 0, full: 0, revP: 1, revT: 0,
      // 번갈아 그리기: 텍스처를 그린 프레임 번호, 그때의 (넓힌) 사각형·눈 위치
      texFrame: -1, prect: { ix0: 0, ix1: 0, iy0: 0, iy1: 0 }, eye: new THREE.Vector3(), quat: new THREE.Quaternion(),
    };
    m.base = m.from = m.to = Math.min(1, Math.max(0, strength == null ? 1 : +strength || 0));
    mesh.material = back; mesh.castShadow = false;
    mesh.add(fm);
    this._mirrors.set(id, m);
    this._layoutMirrors();
    // 클리핑 평면 수: three는 평면 수가 바뀌면 재질마다 프로그램을 다시 고른다(패스마다 0↔2면 드로콜마다 비쌈).
    // 거울이 있는 동안은 일반 패스에도 '아무것도 안 자르는 평면' 둘을 걸어 수를 2로 고정. 거울이 없으면 []로(1장과 똑같음)
    this.renderer.clippingPlanes = this._noClip;
    this._mirrorSnap = true;
    return id;
  }
  // 거울 앞 겹(반사 더하기 + 섬광)·뒤 겹(색유리) 재질. warmMirrors의 미리 컴파일도 같은 것으로(프로그램 캐시 키가 같게)
  _mirrorMaterials(RW = 128, RH = 48, tm = new THREE.Matrix4()) {
    const front = new THREE.ShaderMaterial({
      uniforms: {
        tRefl: { value: null }, tm: { value: tm }, rtSize: { value: new THREE.Vector2(RW, RH) },
        org: { value: new THREE.Vector2() }, used: { value: new THREE.Vector2(RW, RH) },
        strength: { value: 0 }, hi: { value: 0 }, glare: { value: 0 }, burst: { value: 0 }, rev: { value: 1 },
        f0: { value: MIRROR_LOOK.f0 }, f90: { value: MIRROR_LOOK.f90 }, fpow: { value: MIRROR_LOOK.pow }, tint: { value: new THREE.Vector3(...MIRROR_LOOK.tint) },
        camPos: { value: new THREE.Vector3() }, nrm: { value: new THREE.Vector3(0, 0, 1) }, glareC: { value: new THREE.Vector3() },
      },
      vertexShader: MIRROR_VERT, fragmentShader: MIRROR_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    });
    front.name = 'mirrorFront';
    const back = new THREE.MeshBasicMaterial({ color: GLASS_TINT, transparent: true, opacity: GLASS_OPACITY, depthWrite: false, side: THREE.DoubleSide });
    back.name = 'mirrorBack';
    // 투명 + 양면이면 three가 뒷면·앞면 두 번 그리며 side를 바꾸고 needsUpdate → 드로마다 프로그램을 다시 고름. 납작한 띠라 한 번이면 됨
    front.forceSinglePass = back.forceSinglePass = true;
    return { front, back };
  }
  // 미리 컴파일(장 카드 동안 부름): 첫 addMirror에서 렌더러 클리핑 평면 수가 0 → 2로 바뀌어 장면 재질이 전부 다시 컴파일되며 멈칫하던 것을 앞당김.
  // 지금 장면 전부(숨긴 것·레이어 3 반사 전용 인물 포함 — compile은 레이어·visible을 보지 않음) + extra(아직 장면에 없는 물체·배열)를
  // 거울이 있을 때와 같은 상태(클리핑 평면 2개, 렌더 타깃 기준 색공간)로 컴파일하고, 그 재질의 텍스처도 올려 둠. 거울 재질도(등록 전이면 같은 모양의 예비 재질로).
  // 라이트 구성(수·그림자)이 실제 플레이 때와 같아야 같은 프로그램이 됨 → 장면 라이트를 다 넣은 뒤에. 돌려줌: 컴파일한 재질 수
  warmMirrors(extra = null) {
    if (!this.scene) return 0;
    const r = this.renderer, prevRT = r.getRenderTarget(), prevClip = r.clippingPlanes;
    const mats = new Set();
    try {
      r.clippingPlanes = this._noClip;
      r.setRenderTarget(this._low);
      const add = o => { if (o && o.isObject3D) for (const m of r.compile(o, this.camera, this.scene)) mats.add(m); };
      add(this.scene);
      // extra: 물체 하나·배열. warmMirrors(scene, camera)처럼 불러도 됨(장면 자신·카메라는 건너뜀)
      for (const o of [].concat(extra || [])) if (o && o !== this.scene && !o.isCamera) add(o);
      if (!this._warmMats) {   // 거울 재질 예비본: 버리면(dispose) 프로그램도 같이 지워지니 들고 있음
        const { front, back } = this._mirrorMaterials();
        const g = new THREE.PlaneGeometry(1, 1);
        this._warmMats = [new THREE.Mesh(g, front), new THREE.Mesh(g, back)];
      }
      for (const o of this._warmMats) add(o);
      if (typeof r.initTexture === 'function') {
        for (const m of mats) for (const k of TEX_KEYS) {
          const t = m[k];
          if (t && t.isTexture && !t.isRenderTargetTexture && t.image) { try { r.initTexture(t); } catch (e) { /* 아직 안 읽힌 이미지 등 */ } }
        }
      }
    } finally {
      r.clippingPlanes = this._mirrors.size ? this._noClip : prevClip;
      r.setRenderTarget(prevRT);
    }
    return mats.size;
  }
  removeMirror(id) {
    const m = this._mirrors.get(String(id));
    if (!m) return false;
    m.mesh.remove(m.fm);
    m.mesh.material = m.orig.material; m.mesh.castShadow = m.orig.castShadow;
    m.front.dispose(); m.back.dispose();
    this._mirrors.delete(m.id);
    this._layoutMirrors();
    if (!this._mirrors.size) this.renderer.clippingPlanes = [];
    return true;
  }
  // 거울 렌더 타깃은 하나(아틀라스): 면마다 res 크기 칸을 가로로 나란히. 거울 패스 전체가 렌더 패스 하나·지우기 한 번
  // (타깃을 면마다 따로 두면 패스마다 고정 비용이 붙음 — swiftshader에서 빈 패스 하나가 약 .5ms)
  _layoutMirrors() {
    let w = 0, h = 1;
    for (const m of this._mirrors.values()) { m.ox = w; w += m.RW; h = Math.max(h, m.RH); }
    if (this._mirrorRT && (!w || this._mirrorRT.width !== w || this._mirrorRT.height !== h)) { this._mirrorRT.dispose(); this._mirrorRT = null; }
    this._mirrorSnap = true;   // 칸 배치·타깃이 바뀌면 묵은 텍스처를 쓰지 않음
    if (!w) return;
    if (!this._mirrorRT) this._mirrorRT = makeRT(w, h, true, this._hdr);
    for (const m of this._mirrors.values()) {
      const u = m.front.uniforms;
      u.tRefl.value = this._mirrorRT.texture; u.rtSize.value.set(w, h); u.org.value.set(m.ox, 0);
    }
  }
  // 반사 세기(CH2 §3.2 상태표: 1 / .25 / 0, 손전등이 비추는 동안 0.12초에 0 · 거두면 0.6초에 돌아옴 — 이 값은 부르는 쪽이 정함).
  // sec > 0이면 그만큼에 걸쳐 옮겨 감. 0이면 그 면의 거울 패스를 건너뜀
  setMirrorStrength(id, v, sec = 0) {
    const m = this._mirrors.get(String(id));
    if (!m) return false;
    v = Math.min(1, Math.max(0, +v || 0));
    if (sec > 0) { m.from = m.base; m.to = v; m.rampT = 0; m.rampDur = sec; }
    else { m.base = m.from = m.to = v; m.rampDur = 0; }
    m.shown = m.base;
    return true;
  }
  // 손전등 섬광: 그 면 위, 빛 중심이 닿은 자리에 흰 번짐(0.12초에 오르고, off면 0.6초에 내림). 반사 세기는 건드리지 않음
  glare(id, on) {
    const m = this._mirrors.get(String(id));
    if (!m) return false;
    m.glareOn = !!on;
    return true;
  }
  // 읽기용 목록. strength = 정한 세기(목표), shown = 지금 세기(sec로 옮기는 중이면 그 사이 값),
  // glare = 섬광을 켰나, glareLevel 0..1(번짐 밝기), live = 지난 프레임에 거울 패스를 그렸나
  mirrors() {
    return [...this._mirrors.values()].map(m => ({ id: m.id, mesh: m.mesh, strength: m.to, shown: m.shown, glare: m.glareOn, glareLevel: m.g, live: m.live }));
  }
  mirrorShown(id) { const m = this._mirrors.get(String(id)); return m ? m.shown : 0; }
  // pos를 그 거울면에 비춘 가상 위치(CH2 §3.4 mirrorPos와 같은 계산, 평면은 등록한 것). 없는 id면 null
  mirrorPos(pos, id, out = new THREE.Vector3()) {
    const m = this._mirrors.get(String(id));
    if (!m) return null;
    const pl = this._mirrorPlane(m, _plane);
    return out.copy(pos).addScaledVector(pl.normal, -2 * pl.distanceToPoint(pos));
  }
  _glareEase(g) { return g * g * (3 - 2 * g); }
  // 객실 쪽을 향하게 맞춘 거울면(월드)
  _mirrorPlane(m, out) {
    if (m.plane) out.copy(m.plane);
    else {
      m.mesh.updateWorldMatrix(true, false);
      _mn.set(0, 0, 1).transformDirection(m.mesh.matrixWorld);
      out.setFromNormalAndCoplanarPoint(_mn, _mv.setFromMatrixPosition(m.mesh.matrixWorld));
    }
    let sgn;
    if (m.clip) {
      const s = out.distanceToPoint(m.clip.coplanarPoint(_mv));
      sgn = Math.abs(s) > 0.05 ? Math.sign(s) : (Math.sign(out.normal.dot(m.clip.normal)) || 1);
    } else sgn = out.distanceToPoint(this.camera.getWorldPosition(_mv)) >= 0 ? 1 : -1;
    if (sgn < 0) out.negate();
    return out;
  }
  // 세기 옮기기·섬광 오르내림·섬광 자리(빛 중심 광선이 거울면에 닿은 점). 검은 화면·CCTV일 때도 시간은 흐름
  _tickMirrors(dt) {
    if (!this._mirrors.size) return;
    this._mirrorClock = (this._mirrorClock || 0) + dt;   // 번쩍 쿨다운용 시계(프레임당 한 번)
    this._tickMirrorsEach(dt);
    this._pairMirrors();
  }
  _tickMirrorsEach(dt) {
    const cam = this.camera;
    cam.getWorldPosition(_cp);
    for (const m of this._mirrors.values()) {
      if (m.rampDur > 0) {
        m.rampT += dt;
        const k = Math.min(1, m.rampT / m.rampDur);
        m.base = m.from + (m.to - m.from) * k;
        if (k >= 1) m.rampDur = 0;
      }
      m.g = m.glareOn ? Math.min(1, m.g + dt / GLARE_UP) : Math.max(0, m.g - dt / GLARE_DOWN);
      m.shown = m.base;
      this._tickGlare(m, dt);
      const pl = this._mirrorPlane(m, m.pl);
      m.hasFar = false;
      if (m.glareOn) {
        const dn = pl.normal.dot(this._aim);
        if (Math.abs(dn) > 1e-4) {
          const t = -pl.distanceToPoint(_cp) / dn;
          if (t > 0 && t < 30) {
            _v.copy(_cp).addScaledVector(this._aim, t);
            if (!m.gcSet || m.g <= dt / GLARE_UP + 1e-6) m.gc.copy(_v);
            else m.gc.lerp(_v, 1 - Math.exp(-dt * 30));
            m.gcSet = true;
          }
        }
      }
    }
  }
  // 번쩍(섬광이 켜지는 순간)·되살아남(섬광을 거둔 뒤 세기가 돌아오는 동안) 상태. 세기 자체는 부르는 쪽(rig)이 0.12초에 0 / 0.6초에 1로 옮김
  _tickGlare(m, dt) {
    const t = this._mirrorClock;
    if (m.glareOn && !m.gPrev) {
      m.ga = 0;
      if (t - m.burstAt >= GLARE_BURST.cool) { m.burstAt = t; m.bursting = true; } else m.bursting = false;
      if (!m.rev && m.full >= MIRROR_MIN) { m.rev = true; m.peak = m.full; }
    }
    m.gPrev = m.glareOn;
    m.burst = m.glareOn && m.bursting ? 1 - smooth(GLARE_BURST.hold, GLARE_BURST.end, m.ga) : 0;
    if (m.glareOn) m.ga += dt;
    if (m.rev) {
      m.revT = m.glareOn ? 0 : m.revT + dt;
      m.revP = m.peak > 1e-4 ? Math.min(1, m.shown / m.peak) : 1;
      if ((!m.glareOn && m.revP >= 0.999) || m.revT > REVIVE.timeout || m.peak < MIRROR_MIN) { m.rev = false; m.revP = 1; }
    }
    if (!m.rev && !m.glareOn) m.full = m.shown;
  }
  // 이번 프레임에 보일 세기(되살아나는 중이면 지우기 전 세기: 돋은 텍셀은 제 밝기) · 돋은 몫(1 = 전부)
  _mirrorShow(m) { return m.rev ? m.peak : m.shown; }
  _mirrorRev(m) { return m.rev ? m.revP * m.revP : 1; }
  // 건너편 경계: 마주 보는(법선이 반대인) 다른 거울면을 FAR_MARGIN만큼 바깥으로 민 평면. 그 너머(건너편 창밖 풍경)는 반사에 넣지 않음.
  // clip을 월드가 어느 쪽 벽으로 주든(같은 쪽 벽 안쪽 면이든 건너편 벽 바깥 면이든) 객실 판이 양쪽에서 닫힘 (CH2 §3.3 '창밖 풍경이 반사에 들어가지 않는다')
  _pairMirrors() {
    for (const m of this._mirrors.values()) {
      let best = null, bd = -0.98;
      for (const o of this._mirrors.values()) { if (o === m) continue; const d = m.pl.normal.dot(o.pl.normal); if (d < bd) { bd = d; best = o; } }
      m.hasFar = !!best;
      if (best) { m.far.copy(best.pl); m.far.constant += FAR_MARGIN; }
    }
  }
  _mirrorHi(hi) { for (const m of this._mirrors.values()) m.front.uniforms.hi.value = hi && this.mirrorSmooth ? 1 : 0; }
  _mirrorsOff() {
    for (const m of this._mirrors.values()) {
      const u = m.front.uniforms;
      u.strength.value = 0; u.glare.value = 0; u.burst.value = 0; u.rev.value = 1;
      m.live = false; m.texFrame = -1;   // 다른 카메라로 그린 뒤엔 묵은 텍스처를 쓰지 않음
    }
  }
  // 화면에서 유리 메시가 차지하는 사각형(낮은 패스 160×90 픽셀 단위로 바깥쪽 맞춤) 또는 null. 근평면 뒤는 잘라 냄
  _mirrorRect(m, cam) {
    const g = m.mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox;
    if (b.isEmpty()) return null;
    _mvm.multiplyMatrices(cam.matrixWorldInverse, m.mesh.matrixWorld);
    for (let i = 0; i < 8; i++) _corners[i].set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(_mvm);
    const P = cam.projectionMatrix.elements, zn = -cam.near;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const put = (x, y, z) => {
      const w = -z, nx = (P[0] * x + P[8] * z) / w, ny = (P[5] * y + P[9] * z) / w;
      if (nx < x0) x0 = nx; if (nx > x1) x1 = nx; if (ny < y0) y0 = ny; if (ny > y1) y1 = ny;
    };
    for (let i = 0; i < 8; i++) if (_corners[i].z <= zn) put(_corners[i].x, _corners[i].y, _corners[i].z);
    for (const [a, c] of BOX_EDGES) {
      const A = _corners[a], C = _corners[c];
      if ((A.z <= zn) !== (C.z <= zn)) {
        const t = (zn - A.z) / (C.z - A.z);
        put(A.x + (C.x - A.x) * t, A.y + (C.y - A.y) * t, zn);
      }
    }
    if (!(x1 > -1 && x0 < 1 && y1 > -1 && y0 < 1)) return null;
    const ix0 = Math.max(0, Math.floor((x0 * 0.5 + 0.5) * LW)), ix1 = Math.min(LW, Math.ceil((x1 * 0.5 + 0.5) * LW));
    const iy0 = Math.max(0, Math.floor((y0 * 0.5 + 0.5) * LH)), iy1 = Math.min(LH, Math.ceil((y1 * 0.5 + 0.5) * LH));
    return ix1 > ix0 && iy1 > iy0 ? { ix0, ix1, iy0, iy1 } : null;
  }
  // 이번 프레임 거울 패스 전부(render() 안, 낮은/높은 패스 앞에서 한 번).
  // 그릴 면 고르기: 보이는 면(세기 ≥ MIRROR_MIN, 화면 안, 카메라가 객실 쪽)이 하나면 매 프레임. 둘 이상이고 mirrorAlternate면 한 프레임에 한 면씩
  // (가장 오래된 면), 나머지 면은 지난 프레임 텍스처를 그대로 — 단 처음 보인 면·snap 뒤·사각형이 넓혀 둔 범위를 벗어났거나 눈이 움직인 면은 바로 그림.
  // 렌더러 상태(클리핑 평면·지우기 색·배경·그림자 갱신·autoClear·렌더 타깃·불투명 정렬·숨긴 물체)는 예외가 나도 finally에서 되돌림.
  // 패스 중 예외는 삼키고(이번 프레임은 반사 없이) 5초에 한 번만 알림 → 낮은/높은 패스는 그대로 그려짐
  _renderMirrors() {
    const r = this.renderer, cam = this.camera, scene = this.scene;
    const st = this.mirrorStats; st.passes = 0; st.calls = 0; st.culled = 0; st.reused = 0;
    cam.getWorldPosition(_cp);
    const fl = this.flashlight;
    // 섬광 밝기는 손전등 세기(떨림·dip·power)를 따름. 가까운 면 감쇠(_near)는 눈 적응 흉내라 빼고 봄
    const light = fl.on ? Math.min(1.2, this.spot.intensity / (FLASH.intensity * Math.max(0.06, this._near ?? 1))) : 0;
    const burstAmp = (this.reduceFlicker ? GLARE_BURST.calm : GLARE_BURST.amp) * light;
    const frame = ++this._mirrorFrame, snap = this._mirrorSnap;
    this._mirrorSnap = false;
    const live = [];
    for (const m of this._mirrors.values()) {
      const u = m.front.uniforms, L = this.mirrorLook;
      m.live = false; u.strength.value = 0; u.rev.value = 1;
      u.f0.value = L.f0; u.f90.value = L.f90; u.fpow.value = L.pow;
      u.glare.value = m.g > 0 && m.gcSet ? this._glareEase(m.g) * light : 0;
      u.burst.value = m.burst * burstAmp;
      if (m.gcSet) u.glareC.value.copy(m.gc); else u.glareC.value.set(1e4, 1e4, 1e4);
      const pl = m.pl;   // _tickMirrors가 이번 프레임에 맞춰 둠
      let rect = null;
      if (shownIn(m.mesh, scene)) {
        m.mesh.updateWorldMatrix(true, false);
        u.nrm.value.copy(pl.normal); u.camPos.value.copy(_cp);
        // 세기 거의 0 / 카메라가 거울 바깥쪽 / 화면 밖이면 패스 없음
        if (m.shown >= MIRROR_MIN && pl.distanceToPoint(_cp) >= 0.02) rect = this._mirrorRect(m, cam);
      }
      if (rect) live.push({ m, rect });
      else m.texFrame = -1;
    }
    if (!live.length) return;
    // 묵은 텍스처를 쓸 수 있나: 두 면 이상(번갈아) 또는 한 면이라도 mirrorHalfRate(두 프레임에 한 번)
    const alt = this.mirrorAlternate && (live.length > 1 || this.mirrorHalfRate);
    cam.getWorldQuaternion(_cq);
    let todo = live;
    if (alt) {
      const A = MIRROR_ALT, mv = live.length > 1 ? A.move : A.move1, mv2 = mv * mv;
      const fresh = ({ m, rect }) => !snap && m.texFrame >= frame - 1 && m.eye.distanceToSquared(_cp) < mv2 && m.quat.angleTo(_cq) < ALT_TURN &&
        rect.ix0 >= m.prect.ix0 && rect.ix1 <= m.prect.ix1 && rect.iy0 >= m.prect.iy0 && rect.iy1 <= m.prect.iy1;
      const stale = live.filter(x => !fresh(x));
      todo = stale.length ? stale : live.length > 1 ? [live.reduce((a, b) => (b.m.texFrame < a.m.texFrame ? b : a))] : [];
    }
    const bg = scene.background, shadowUpd = r.shadowMap.needsUpdate, cc = this._cc || (this._cc = new THREE.Color()), ca = r.getClearAlpha();
    r.getClearColor(cc);
    const prevRT = r.getRenderTarget(), autoClear = r.autoClear, rt = this._mirrorRT;
    const hid = [], skip = this._noMirrorList || (this._noMirrorList = []);
    let culled = null, ok = !todo.length, skipHidden = false;
    if (todo.length) try {
      scene.background = null;              // 빈 곳(클리핑된 바깥·건너편 창)은 지우기 색 = 반사 속 어두운 유리판
      r.setClearColor(this.mirrorLook.clear, 1);
      r.shadowMap.needsUpdate = false;      // 그림자 맵은 맨눈 패스에서만(반사 전용 인물이 실제 그림자를 드리우지 않게). 거울은 지난 프레임 것
      for (const m of this._mirrors.values()) { hid.push(m.mesh.visible); m.mesh.visible = false; }   // 유리는 거울 패스에 안 그림(서로 비추는 무한 반사 없음)
      r.autoClear = false;
      const objs = this._slabObjects();
      for (const o of skip) o.visible = false;
      skipHidden = true;
      if (this.mirrorSortPrograms) r.setOpaqueSort(this._mirrorSortFn());
      for (const { m, rect } of todo) {
        // 둘째 패스부터는 three의 프레임 번호를 첫 패스와 같게: 뼈 텍스처·지오메트리 올리기를 프레임당 한 번만
        if (st.passes > 0) r.info.render.frame--;
        const before = r.info.autoReset ? 0 : r.info.render.calls;
        culled = this._slabCull(m, objs);
        const pr = alt ? { ix0: rect.ix0 - MIRROR_ALT.pad, ix1: rect.ix1 + MIRROR_ALT.pad, iy0: rect.iy0 - MIRROR_ALT.pad, iy1: rect.iy1 + MIRROR_ALT.pad } : rect;
        this._mirrorPass(m, pr);
        for (const o of culled) o.visible = true;
        culled = null;
        m.texFrame = frame; m.eye.copy(_cp); m.quat.copy(_cq); Object.assign(m.prect, pr);
        st.calls += r.info.render.calls - before;
        st.culled += this._culled.length;
        st.passes++;
      }
      ok = true;
    } catch (e) {
      this._mirrorError(e);
    } finally {
      if (culled) for (const o of culled) o.visible = true;
      if (skipHidden) for (const o of skip) o.visible = true;   // 이번 프레임에 숨긴 것만(지난 프레임 목록을 되살리지 않게)
      let i = 0;
      for (const m of this._mirrors.values()) if (i < hid.length) m.mesh.visible = hid[i++];
      if (this.mirrorSortPrograms) r.setOpaqueSort(null);
      if (rt) rt.scissorTest = false;
      r.autoClear = autoClear;
      r.clippingPlanes = this._noClip;
      r.shadowMap.needsUpdate = shadowUpd;
      r.setClearColor(cc, ca);
      scene.background = bg;
      r.setRenderTarget(prevRT);
    }
    if (!ok) { for (const { m } of live) m.texFrame = -1; return; }
    // 이번 프레임에 보일 면: 새로 그린 면 + 묵은 텍스처를 쓰는 면(투영 tm·쓴 영역 used는 그 텍스처를 그릴 때 것 그대로)
    for (const { m } of live) {
      if (m.texFrame < frame - 1) continue;
      const u = m.front.uniforms;
      u.strength.value = this._mirrorShow(m);
      u.rev.value = this._mirrorRev(m);
      m.live = true;
      if (m.texFrame !== frame) st.reused++;
    }
  }
  _mirrorError(e) {
    this.mirrorStats.errors++;
    const now = performance.now();
    if (now - this._mirrorErrT > 5000) { this._mirrorErrT = now; console.error('[render] 거울 패스 예외(이번 프레임은 반사 없이 그림)', e); }
    for (const m of this._mirrors.values()) { m.texFrame = -1; m.front.uniforms.strength.value = 0; m.live = false; }
  }
  // 거울 패스용 불투명 정렬: three 기본(groupOrder·renderOrder·재질 id·깊이)에서 재질 id 앞에 '프로그램'을 넣어 같은 셰이더끼리 붙임
  // (재질 id 순서로는 매핑·스킨·인스턴스가 다른 프로그램이 번갈아 와서 패스 65드로에 프로그램 전환 34번이었음). 불투명이라 그림은 같음
  _mirrorSortFn() {
    if (this._mirrorSort) return this._mirrorSort;
    const P = this.renderer.properties;
    const key = it => {
      const pp = P.get(it.material), pr = pp && pp.currentProgram;
      return (it.object.isSkinnedMesh ? 2e6 : 0) + (it.object.isInstancedMesh ? 1e6 : 0) + (pr ? pr.id : 0);
    };
    return (this._mirrorSort = (a, b) => (a.groupOrder - b.groupOrder) || (a.renderOrder - b.renderOrder) || (key(a) - key(b)) ||
      (a.material.id - b.material.id) || (a.z - b.z) || (a.id - b.id));
  }
  // 거울 패스에서 뺄 수 있는 후보: 보이는 메시 중 월드 AABB를 믿을 수 있는 것(자식 있는 것·스킨·frustumCulled=false는 빼지 않음. 인스턴스는 전체 상자로)
  // userData.noMirror = true인 물체(와 그 아래 전부)는 거울 패스에 늘 안 그림(월드가 고름: 차체 바깥·터널처럼 반사엔 안 보이는데 패스마다 그려지는 것)
  _slabObjects() {
    const list = this._slabList, skip = this._noMirrorList || (this._noMirrorList = []);
    list.length = 0; skip.length = 0;
    const walk = o => {
      if (!o.visible) return;
      if (o.userData.noMirror) { skip.push(o); return; }
      if (o.isMesh && o.geometry && !o.children.length && !o.isSkinnedMesh && !o.isBatchedMesh && o.frustumCulled !== false && !o.userData.mirror) list.push(o);
      for (let i = 0, c = o.children; i < c.length; i++) walk(c[i]);
    };
    walk(this.scene);
    return list;
  }
  // 이 면의 객실 판(거울면 ~ clip 사이) 밖에 통째로 있는 물체를 잠깐 숨김(터널 벽·승강장·정차역 — 그리고 나서 클리핑으로 버려질 것들).
  // 월드 AABB는 matrixWorld가 바뀔 때만 다시 셈. 돌려준 목록을 패스 뒤에 다시 보이게
  _slabCull(m, list) {
    const out = this._culled || (this._culled = []); out.length = 0;
    const pl = m.pl, cl = m.clip, cache = this._aabb;
    // 유리 띠의 월드 상자 → 길이 방향 축과 범위
    let ax = null, lo = 0, hi = 0;
    if (m.ends) {
      const mg = m.mesh.geometry;
      if (!mg.boundingBox) mg.computeBoundingBox();
      const gb = m.gbox.copy(mg.boundingBox).applyMatrix4(m.mesh.matrixWorld);
      const sx = gb.max.x - gb.min.x, sy = gb.max.y - gb.min.y, sz = gb.max.z - gb.min.z;
      ax = sx >= sy && sx >= sz ? 'x' : sy >= sz ? 'y' : 'z';
      lo = gb.min[ax] - ENDS_MARGIN; hi = gb.max[ax] + ENDS_MARGIN;
    }
    for (const o of list) {
      const g = o.geometry, inst = o.isInstancedMesh;
      let c = cache.get(o);
      if (!c) { c = { e: new Float64Array(16), g: null, iv: -1, box: new THREE.Box3(), ctr: new THREE.Vector3(), half: new THREE.Vector3() }; c.e[0] = NaN; cache.set(o, c); }
      const e = o.matrixWorld.elements, ce = c.e;
      let same = c.g === g && (!inst || (c.iv === o.instanceMatrix.version && c.n === o.count));
      for (let i = 0; same && i < 16; i++) if (ce[i] !== e[i]) same = false;
      if (!same) {
        let bb;
        if (inst) { o.computeBoundingBox(); bb = o.boundingBox; c.iv = o.instanceMatrix.version; c.n = o.count; }
        else { if (!g.boundingBox) g.computeBoundingBox(); bb = g.boundingBox; }
        c.box.copy(bb).applyMatrix4(o.matrixWorld);
        c.box.getCenter(c.ctr); c.box.getSize(c.half).multiplyScalar(0.5);
        ce.set(e); c.g = g;
      }
      if (c.box.isEmpty()) continue;
      if (outside(pl, c, MIRROR_BIAS) || (cl && outside(cl, c, 0)) || (m.hasFar && outside(m.far, c, 0)) ||
          (ax && (c.box.max[ax] < lo || c.box.min[ax] > hi))) { o.visible = false; out.push(o); }
    }
    return out;
  }
  _mirrorPass(m, rect) {
    const r = this.renderer, cam = this.camera, vc = m.cam, pl = m.pl;
    const { ix0, ix1, iy0, iy1 } = rect;
    const vw = Math.min(ix1 - ix0, m.RW), vh = Math.min(iy1 - iy0, m.RH);
    // 가상 카메라 = 반사 · 카메라 · x 뒤집기(행렬식 +1인 보통 카메라. 거울면 위 점은 화면 x가 좌우로 뒤집혀 보임)
    reflectMatrix(_refl, pl.normal, pl.constant);
    vc.matrixWorld.multiplyMatrices(_refl, cam.matrixWorld).multiply(_flipX);
    vc.matrixWorldInverse.copy(vc.matrixWorld).invert();
    // 절두체 = 플레이어 화면의 그 사각형(좌우 뒤집음)
    const n = cam.near, top = n * Math.tan(THREE.MathUtils.DEG2RAD * 0.5 * cam.fov) / cam.zoom, right = top * cam.aspect;
    const X0 = ix0 / LW * 2 - 1, X1 = ix1 / LW * 2 - 1, Y0 = iy0 / LH * 2 - 1, Y1 = iy1 / LH * 2 - 1;
    vc.projectionMatrix.makePerspective(-X1 * right, -X0 * right, Y1 * top, Y0 * top, n, cam.far);
    // 유리 메시 정점 → 렌더 타깃 uv(쓴 영역 vw×vh만). 비스듬한 근평면 전에(z 행만 바뀌어 uv엔 영향 없음)
    const rt = this._mirrorRT, sx = vw / rt.width, sy = vh / rt.height, ox = m.ox / rt.width;
    m.tm.set(0.5 * sx, 0, 0, 0.5 * sx + ox, 0, 0.5 * sy, 0, 0.5 * sy, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse).multiply(m.mesh.matrixWorld);
    // 비스듬한 근평면 = 거울면(객실 쪽으로 MIRROR_BIAS) — Reflector와 같은 식 (terathon.com/lengyel/Lengyel-Oblique.pdf)
    _plane2.copy(pl); _plane2.constant -= MIRROR_BIAS;
    _plane2.applyMatrix4(vc.matrixWorldInverse);
    _clip4.set(_plane2.normal.x, _plane2.normal.y, _plane2.normal.z, _plane2.constant);
    const P = vc.projectionMatrix.elements;
    _q4.set((Math.sign(_clip4.x) + P[8]) / P[0], (Math.sign(_clip4.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]);
    _clip4.multiplyScalar(2 / _clip4.dot(_q4));
    P[2] = _clip4.x; P[6] = _clip4.y; P[10] = _clip4.z + 1; P[14] = _clip4.w;
    vc.projectionMatrixInverse.copy(vc.projectionMatrix).invert();
    // 이 면 칸에서 쓸 영역만 지움(가위). 다른 면 칸은 번갈아 그리기 중 지난 프레임 텍스처라 건드리지 않음
    rt.viewport.set(m.ox, 0, vw, vh);
    rt.scissor.set(m.ox, 0, vw, vh); rt.scissorTest = true;
    this._mirrorPlanes[0] = m.clip || NO_CLIP;
    this._mirrorPlanes[1] = m.hasFar ? m.far : NO_CLIP;
    r.clippingPlanes = this._mirrorPlanes;
    r.setRenderTarget(rt);
    r.clear();
    r.render(this.scene, vc);
    m.front.uniforms.used.value.set(vw, vh);
  }

  // 가운데 점(= 손전등 빛 중심) 광선이 maxDist 안에서 처음 맞은 것이 meshes 중 하나면 그 메시, 아니면 null.
  // 가림은 occluders(벽 등)로: 창 사이 기둥을 비추면 유리가 아님. 숨긴 것·visible=false 재질(판정 프록시)은 건너뜀.
  // 손전등이 켜졌는지는 보지 않음(부르는 쪽이 renderer.flashlight.on과 함께 판정)
  centerHit(meshes, maxDist = 6) {
    const list = (Array.isArray(meshes) ? meshes : [meshes]).filter(o => o && o.isObject3D);
    if (!list.length || !this.scene) return null;
    const set = new Set(list);
    const ray = this._hitRay || (this._hitRay = new THREE.Raycaster());
    this.camera.updateMatrixWorld();
    ray.set(this.camera.getWorldPosition(_p), this._aim);
    ray.near = 0; ray.far = maxDist;
    ray.layers.mask = this.camera.layers.mask | 1;
    const hits = ray.intersectObjects(this.occluders && this.occluders.length ? list.concat(this.occluders) : list, true);
    for (const h of hits) {
      let o = h.object, own = null;
      for (let p = o; p; p = p.parent) if (set.has(p)) { own = p; break; }
      if (!shownIn(o, this.scene) || (o.material && o.material.visible === false)) continue;
      return own;   // 처음 맞은 것: 대상이면 그것, 벽이면 null
    }
    return null;
  }

  // ───────── 매 프레임 ─────────
  render(dt = 1 / 60, t) {
    if (!this.scene) return;
    dt = Math.min(Math.max(dt || 0, 0), 0.1);
    this._time = t != null ? t : performance.now() / 1000;
    const r = this.renderer, fx = this.fx, cam = this.camera, scene = this.scene;

    cam.updateMatrixWorld();
    this._updateFlashlight(dt);
    this._tickMirrors(dt);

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
      if (this._mirrors.size) this._mirrorsOff();   // 거울 uv는 플레이어 카메라 기준이라 다른 카메라에선 끔
      this._renderCCTV(live, this._low);   // CCTV 전체 화면: 그 채널만
      u.mode.value = 1;
      this._monWas = false;               // 나오면 모니터 전 채널을 새로
    } else if (!black) {
      u.mode.value = 0;
      const monVis = this._cctv.length > 0 && this._monitorVisible();
      if (monVis) { // 한 프레임에 한 채널씩 돌아가며. 안 보이다가 다시 보이면 낡은 화면이 안 남게 전부 한 번
        if (this._mirrors.size) this._mirrorsOff();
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
      // 거울: 두 패스가 같은 반사를 쓰게 여기서 한 번만(160×90 격자에 맞춘 128×48). 원 안 패스만 반사를 부드럽게 읽음
      if (this._mirrors.size) {
        try { if (!r.getContext().isContextLost()) this._renderMirrors(); else this._mirrorsOff(); } catch (e) { this._mirrorError(e); }
        this._mirrorHi(false);
      }
      if (useLow) { r.setRenderTarget(this._low); r.render(scene, cam); }
      if (needHigh) { if (this._mirrors.size) this._mirrorHi(true); r.setRenderTarget(this._high); r.render(scene, cam); }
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
