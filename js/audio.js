// 인수인계 / Unclaimed — 소리 (Audio 담당). 녹음 파일 없이 Web Audio로 전부 합성한다.
// AudioContext는 audio.init()(사용자 제스처) 안에서만 만든다. init 전 호출은 에러 없이 무시
// (볼륨·위반 단계·환경음 on/off·청자 위치 같은 상태값만 기억했다가 init 때 적용).
//
//  효과음 sfx ──────────────────┐
//  대사  vbus ──────────────────┼→ world(게임오버 페이드) → lp(게임오버 스윕) → duck(silence) → vol(0.8) → comp → limiter → makeup → softclip → 출력
//  환경음 amb → ambTrim → ambDuck → ambHush ┤                                       ↑ 게임오버 '빨려 듦' 소리는 여기로 직접(필터·페이드를 안 탐)
//  리버브·에코 ─────────────────┘  (위치가 있는 소리는 HRTF Panner를 거쳐 버스로, 리버브 송신은 패너 앞에서)
//  ambDuck = 손님이 말하는 동안 0.25로 가라앉음(세상이 숨을 죽임), ambHush = hush(on)로 환경음 바닥만 0.12까지 낮춤(floor=0이면 끔).
//  hush·손님 duck·silence(duck)는 서로 다른 게인이라 겹치면 곱해진다(예: 소등 hush 0.12 × 손님 0.25). 셋 다 _dip 하나로 움직인다.
//  소리 정의(s_<이름>)는 PLAY_NAMES·EXTRA_NAMES가 이름 표이고, pos 없이 불릴 때의 기본 자리는 장 데이터의 SOUND_PLACES 표(audio.setPlaces)에만 있다.
//  trainFar는 따로 먼 승강장 리버브(어두운 3.6초)를 갖고, 그 귀환은 fx.gate로(게임오버 때 함께 끊김).
//  setBoost(true) = '작은 소리 키우기': 컴프레서 문턱·비율을 올리고 메이크업을 다시 맞춤(+ ambTrim으로 환경음 바닥은 덜 키움).
//  2장 「회송」: train(state) = 계속 도는 열차 소리 → 환경음 버스(amb)로(그래서 hush·손님 duck·silence·게임오버를 같이 따름, 대사 중엔 −3dB).
//  열차 안 소리(문·차임·방송)는 객실 울림(_car: 0.8초 금속 상자, fx.gate)으로 보냄. 방송 voice(…, { pa })는 천장 작은 스피커(400~3000Hz),
//  1985년 테이프(히스·wow·'툭'), 손님 방송은 깨끗하고 마르게. 1장 소리는 이 길을 하나도 안 탐(1장 결과 그대로).

// ── 보정값 (tests/audio.html의 T.check()로 잰 결과에 맞춤) ───────────────────
const MAKEUP = 0.406;      // 컴프레서 자동 메이크업 게인 상쇄 (작은 신호가 볼륨 그대로 나오게)
// boost: 작은 신호 약 +9dB, 위반 신호(가장 큰 소리)는 그대로. 환경음 바닥은 따로 -6dB(ambTrim) 해서 단서(발소리·숨·틱)보다 덜 커지게
const COMP = { th: -20, ratio: 2.5 }, BOOST = { th: -32, ratio: 4, makeup: 0.5, amb: 0.5 };
const REV_LV = 0.32;       // 역 공간 리버브 귀환 크기
const VOICE_NORM = 0.51;   // 대사 전체 크기 (체인 뒤에서 곱함)
const PHONE_K = 0.35, RADIO_K = 0.64; // 전화·무전 체인이 더 커지는 만큼 줄임
const CHAT = { radio: 1.3, phone: 0.65 }; // 음절 박자 '지직'(무전) / '웅웅'(전화) 크기
const FIELD = { ref: 3, breath: 0.3, far: 8, farBreath: 0.4, farSend: 0.55 }; // 현장 대사: 숨 크기, 거리 감쇠 기준, '멀리'(m) 기준
const GUEST_DUCK = 0.25;   // 손님이 말하는 동안 환경음 배율
const AMB = { fan: 0.0165, hum: 0.0042, tunnel: 0.0375, esc: 0.18 }; // 환경음 층 크기 (대사·발소리 아래 바닥)
// 소리별 크기 배율 (환경음 < 남 발소리·decide·현장 대사 < 노크·무전·차임 < beep < stinger 가 되게, OfflineAudioContext로 잰 값에 맞춤)
// (r2) warn 0.42→0.21: 경고 저음이 노크만큼 컸음. chain 1.6→4.5: 체인이 발소리보다 8~10dB 작았음
// (r3) train 0.17→0.097: 열차(-25 LUFS)가 노크(-26.7)보다 커서 엔딩의 정점('…지우야.')을 가져갔음 → 노크보다 약 2.5dB 작게(0.11로는 1.6dB뿐). unlock: 문 잠금 풀림 철컥
const LV = { knock: 2.3, beep: 1.03, chime: 0.37, switch: 8, flash: 23, door: 1.3, lock: 2.6, unlock: 2.2, gate: 1.7, static: 0.4, footstep: 7, stepOther: 12, paper: 2.5,
  flicker: 0.85, radio: 0.9, phoneRing: 0.4, phoneHang: 5.5, stinger: 3.3, gameover: 1.1, decide: 80, breath: 1.05, warn: 0.21, clunk: 1,
  chain: 4.5, handset: 2.4, handle: 2.2, press: 0.3, train: 0.097, nearDoor: 1.0 };
const REF = { stepOther: 3, decide: 3, cushion: 3 }; // HRTF 거리 감쇠 기준(m). 기본 1.5보다 멀리까지 잘 들리게
const HUM_HZ = 120, HUM_LOW = 113.3; // 위반 1부터 형광등이 반음 가까이 내려감
const HUSH_FLOOR = 0.12;   // hush(true) 때 환경음 바닥이 내려가는 곳 (완전 무음이면 어색하다는 지적)
const FAKE_TAIL = 0.8;     // 가짜 무전: 닫히는 '칙' 대신 이만큼 서서히 사라지는 쉬익

// ── 2장 「회송」: 열차 안 소리 (보정값은 tests/audio.html T.check()의 '2장' 표) ──────────────
// 크기 배율(LV2): 방송·방송 차임 ≈ 무전, 문 소리 = 노크보다 1~3dB 작게(같은 거리), 경고(fog·cushion) = 열차 소리 위로 또렷하게
const LV2 = { doorChime: 0.36, doorOpen: 1.02, doorClose: 0.98, doorBounce: 0.74, gangway: 0.82, brake: 0.56, paChime: 0.29, phoneBuzz: 0.79,
  glare: 0.62, fog: 0.63, cushion: 0.6, trainAway: 0.118 };
const DOOR_NOPOS = 0.6;    // 문 소리를 pos 없이 부르면(객실 어딘가의 문) 약 2.5m 거리만큼 줄여서
const CAR_REV = 0.5;       // 객실 울림(0.8초 금속 상자) 귀환 크기
// 방송(voice pa): 앞 '툭'(앰프·테이프가 걸림) PA.lead초 → 음절 박자 → 뒤 PA.tail초. 손님 방송(clean)은 히스·흔들림·'툭' 없이 마르게
const PA = { lead: 0.12, tail: 0.22, k: 0.265, kClean: 1.06, room: 0.55, roomClean: 0.08, hiss: 0.034, chat: 1.25, chatClean: 1.05 };
// 계속 도는 열차 소리 train(): 객실 안에서 듣는 저역 위주. 크기는 1장 환경음보다 3~5dB 크게, 방송보다 8dB 넘게 작게
const TRL = { k: 0.112, look: 0.3, dt: 0.05, acc: 0.9, dec: 1.2, bridgeFade: 1.4, idleFade: 0.5, fadeIn: 1.0, fadeOut: 1.2,
  joint: 18, axles: [0, 2.3, 5.3, 7.6], axleV: [1, 0.82, 0.95, 0.78], flam: 0.6, truss: 8, talk: 0.7, carSend: 0.35, bridgeSend: 0.55, ref: 4 };
// trainFar { away:true }: 2장 조기 엔딩, 서 있던 열차가 떠나 터널로 멀어짐(trainFar를 거꾸로). doors면 차임+문 닫힘을 앞에 붙임(doorLead초)
//  0 제동 풀림 '치익' · 0.5 출발 '덜컹'(연결기가 당겨짐) · 이음매 덜컹이 점점 빨라짐 · 4.2초에 가장 큼 → 터널로 들어가며 어두워지고 작아짐 · ~12.4 정적
export const TRAIN_AWAY = { release: 0, start: 0.5, peak: 4.2, gone: 11.6, end: 12.6, doorLead: 2.4 };
const AWAY_DB = [[0, -15], [0.5, -11], [2.4, -5], [4.2, 0], [6.0, -5], [8.0, -14], [10.0, -25], [11.6, -38]];
// 출입문 차임(2장): 직접 정한 두 음 솔-레(G3 → D4, 1장 차임 첫 두 음을 한 옥타브 아래로). 위반 1+면 둘째 음이 도#(C#4)로 틀어짐
const DOOR_CHIME = [196.0, 293.66], DOOR_CHIME_SHARP = 277.18, DOOR_GAP = 0.5;
// 방송 차임: 1장 4음 차임 앞 세 음(솔-레-시)을 늘어진 테이프로(음높이·빠르기 0.9배, 느린 흔들림). 위반 1+면 둘째 음 틀어짐(1장 규칙)
const PA_TAPE = 0.9;

// 'trainFar' 타임라인(초, play 시각 기준). 1장 마지막 소리: 막차 이후, 아래층 빈 승강장으로 들어오는 열차.
//  0 ─ 터널 속 저음 굉음이 커짐(6.3초에 최대) · 0.9~ 레일 이음매 덜컹(점점 느려짐) · 4.6~ 먼 제동 쇳소리 · 7.6 정차(쿵)
//  · 8.15 공기 빠지는 '치익' · 9.0 출입문 열림 · 9.05/9.67 두 음 차임 · ~11.5 리버브 꼬리까지 꺼짐 → 정적(공회전 소리도 없음)
export const TRAIN = { joints: 0.9, squeal: 4.6, stop: 7.6, air: 8.15, door: 9.0, chime: 9.05, chimeGap: 0.62, end: 12.6 };
// 출입문 차임: 직접 정한 두 음 미→도#(내려가는 단3도). 실제 노선 차임과 무관. 도#은 안내 차임이 위반 때 틀어지는 그 음
const TRAIN_CHIME = [659.25, 554.37];
// 레일 이음매: 열차(19.5m 차량, 대차 축 1.5/3.8/15.4/17.7m)가 이음매 하나를 지나는 시각을 감속 곡선으로 계산.
// 속도 v(t) = v0·(1 − t/Ts)^p → 대차 묶음 '따-닥 따-닥' 사이가 1.0초 → 1.7초 → 2.6초로 벌어지고, 마지막은 '덜……컹'
const TRAIN_RUN = { v0: 15, p: 0.7, s0: 1.0, car: 19.5, axles: [1.5, 3.8, 15.4, 17.7] };
// 굉음 크기 곡선(dB, 0 = 최대): 터널 안 아주 작게 → 승강장에 들어서며 6.3초에 최대. 덜컹 크기도 이걸 따름
const TRAIN_DB = [[0.1, -38], [2.4, -23], [4.6, -10.5], [6.3, 0]];
function trainDb(t) {
  const P = TRAIN_DB; if (t <= P[0][0]) return P[0][1];
  for (let i = 1; i < P.length; i++) if (t <= P[i][0]) { const [a, x] = P[i - 1], [b, y] = P[i]; return x + (y - x) * (t - a) / (b - a); }
  return 0;
}
export function trainHits() { // [{ t, v(m/s), a(크기), g(묶음: 앞 차 뒤 대차 + 뒤 차 앞 대차) }] — play 시각 기준 초
  const Ts = TRAIN.stop - TRAIN.joints, { v0, p, s0, car, axles } = TRAIN_RUN, X = v0 * Ts / (1 + p), out = [];
  for (let k = 0; k < 8; k++) for (const ax of axles) {
    const x = s0 + k * car + ax; if (x > X - 0.6) continue;
    const tt = Ts * (1 - Math.pow(1 - x / X, 1 / (1 + p))), v = v0 * Math.pow(1 - tt / Ts, p);
    const tg = TRAIN.joints + tt, near = 1.6 * Math.pow(10, 0.9 * trainDb(tg) / 20); // 굉음과 함께 커지되 덜 가파르게(먼 데선 덜컹이 먼저 들림)
    out.push({ t: tg, v, a: near * Math.pow(v / v0, 0.4), g: ax < car / 2 ? k : k + 1 });
  }
  return out.sort((a, b) => a.t - b.t);
}

// 소리 이름 표: 이름 → Engine의 s_<이름>(t, o) → 길이(초). play·has는 이 표만 본다.
// 새 소리 = s_<이름> 메서드 하나 + 아래 목록에 이름 하나 (tests/audio.html이 메서드와 목록이 맞는지 검사)
export const PLAY_NAMES = ['knock', 'beep', 'chime', 'switch', 'door', 'gate', 'radioIn', 'radioOut', 'static', 'footstep',
  'stepOther', 'paper', 'flicker', 'phoneRing', 'phoneHang', 'stinger', 'gameover', 'decide', 'breath', 'chain', 'handset', 'handle', 'trainFar',
  // 2장 「회송」 (열차 안)
  'doorChime', 'doorOpen', 'doorClose', 'doorBounce', 'gangway', 'brake', 'paChime', 'phoneBuzz', 'glare', 'fog', 'cushion'];
// warn: 1.5초 경고 저음(그림자가 부풀 때), clunk: 먼 에스컬레이터 덜컥 한 번, flashlight: 손전등 딸깍(= pos 없는 switch)
export const EXTRA_NAMES = ['warn', 'clunk', 'flashlight'];
const NAMES = new Set([...PLAY_NAMES, ...EXTRA_NAMES]);

// 직접 쓴 4음 차임: 솔-레-시-도(G4 D5 B4 C5). 공공시설 '딩-동' 느낌, 실제 지하철 음악과 무관.
// 위반 1+: 둘째 음 레→도#(솔과 3온음이 되어 어긋나게 들림). 위반 2+: 마지막 '도'가 빠져 끝나지 않음.
const CHIME = [392.0, 587.33, 493.88, 523.25], CHIME_SHARP = 554.37, CHIME_GAP = 0.62;

const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const xyz = (p) => p == null ? null : Array.isArray(p) ? { x: +p[0] || 0, y: +p[1] || 0, z: +p[2] || 0 }
  : typeof p === 'object' ? { x: +p.x || 0, y: +p.y || 0, z: +p.z || 0 } : null;
// ── 기본 자리 표(places) ── 소리 정의가 pos 없이 불릴 때 쓰는 자리는 전부 이 표에서(s_* 안에서 장 좌표를 직접 보지 않음).
// 표는 장 데이터가 갖는다(1장 = js/ch1/data.js SOUND_PLACES). 게임은 audio.setPlaces(표), 검사는 new Engine(ctx, { places }).
// 이름: knock·door·switch·gate·chain = {x,y,z}, train = { from, to }, doorway = { x, z, r }. 표에 없는 이름은 위치 없이(정면) 남.
const perc = (v, a, d) => [[0, 0], [a, v], [a + d, 1e-4, 'e']];
const scl = (env, k) => env.map(([t, v, m]) => [t, v * k, m]);

function biq(c, type, f, q = 0.707, g) {
  const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; if (g !== undefined) b.gain.value = g; return b;
}
function gn(c, v = 1) { const g = c.createGain(); g.gain.value = v; return g; }
function comp(c, th, knee, ratio, att, rel) {
  const k = c.createDynamicsCompressor();
  k.threshold.value = th; k.knee.value = knee; k.ratio.value = ratio; k.attack.value = att; k.release.value = rel; return k;
}
function hold(p, t) {
  if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(t);
  else { const v = p.value; p.cancelScheduledValues(t); p.setValueAtTime(v, t); }
}

// ── 버퍼·곡선 만들기 ─────────────────────────────────────────────────────────
function makeNoise(c, sec, kind) {
  const sr = c.sampleRate, F = Math.floor(sr * 0.05), n = Math.floor(sr * sec), tmp = new Float32Array(n + F);
  let b0 = 0, b1 = 0, b2 = 0, br = 0;
  for (let i = 0; i < tmp.length; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'pink') { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; tmp[i] = b0 + b1 + b2 + w * 0.1848; }
    else if (kind === 'brown') { br = (br + 0.02 * w) / 1.02; tmp[i] = br; }
    else tmp[i] = w;
  }
  let mean = 0; for (let i = 0; i < tmp.length; i++) mean += tmp[i]; mean /= tmp.length;
  const b = c.createBuffer(1, n, sr), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = tmp[i] - mean;
  for (let i = 0; i < F; i++) { const k = i / F; d[i] = d[i] * k + (tmp[n + i] - mean) * (1 - k); } // 이음매 없는 반복
  let s = 0; for (let i = 0; i < n; i++) s += d[i] * d[i];
  const g = 0.3 / Math.sqrt(s / n); for (let i = 0; i < n; i++) d[i] *= g; // 모든 잡음 RMS 0.3으로 통일
  return b;
}
function makeStatic(c, sec) { // 무전 잡음: 끊겼다 이어지는 쉬익 + 탁탁 튀는 소리
  const sr = c.sampleRate, n = Math.floor(sr * sec), b = c.createBuffer(1, n, sr), d = b.getChannelData(0);
  let g = 0.5, next = 0;
  for (let i = 0; i < n; i++) {
    if (i >= next) { g = Math.random() < 0.3 ? rnd(0.6, 1) : rnd(0.05, 0.35); next = i + Math.floor(sr * rnd(0.004, 0.06)); }
    let v = (Math.random() * 2 - 1) * g;
    if (Math.random() < 0.0012) v += (Math.random() < 0.5 ? -1 : 1) * rnd(0.6, 1);
    d[i] = v * 0.5;
  }
  return b;
}
function makeIR(c, sec) { // 타일 벽 지하 공간: 초기 반사 몇 개 + 점점 어두워지는 지수 감쇠 꼬리
  const sr = c.sampleRate, n = Math.floor(sr * sec), b = c.createBuffer(2, n, sr), pre = Math.floor(sr * 0.012);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); let y = 0;
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / sr, a = Math.max(0.06, 1 - t * 0.5);
      y += a * ((Math.random() * 2 - 1) - y);
      d[i] = y * Math.exp(-6.9 * t / (sec - 0.012)) / Math.sqrt(a / (2 - a));
    }
    for (let k = 0; k < 7; k++) { const i = pre + Math.floor(sr * rnd(0.004, 0.07)); d[i] += rnd(-1.2, 1.2) * (1 - k / 9); }
  }
  return b;
}
function makeFarIR(c, sec) { // 먼 승강장·터널: 큰 콘크리트 공간. 앞 반사 없이 천천히 차오르고(멀리서 오는 소리), 더 어둡고 길게
  const sr = c.sampleRate, n = Math.floor(sr * sec), b = c.createBuffer(2, n, sr), pre = Math.floor(sr * 0.03);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); let y = 0, y2 = 0;
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / sr, a = Math.max(0.025, 0.42 - t * 0.17);
      y += a * ((Math.random() * 2 - 1) - y); y2 += a * (y - y2);
      d[i] = y2 * (1 - Math.exp(-t / 0.07)) * Math.exp(-6.9 * t / (sec - 0.03)) / Math.max(0.12, a);
    }
    let s = 0; for (let i = 0; i < n; i++) s += d[i] * d[i];
    const g = 1 / Math.sqrt(s || 1); for (let i = 0; i < n; i++) d[i] *= g; // 에너지 1: 넓은 대역 입력과 같은 RMS로 돌려줌
  }
  return b;
}
// ── 2장 버퍼: 객실 울림·철교 울림, 레일 이음매 '덜컹'과 공기 압축기 '탁' (JS로 한 번 합성해 BufferSource 하나로 재생 → 노드가 적음)
function lcg(seed) { let s = (seed >>> 0) || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }
function rbj(type, f, q, sr) {
  const w = 2 * Math.PI * f / sr, al = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + al;
  if (type === 'bp') return [al / a0, 0, -al / a0, -2 * c / a0, (1 - al) / a0];
  if (type === 'hp') return [(1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, -2 * c / a0, (1 - al) / a0];
  return [(1 - c) / 2 / a0, (1 - c) / a0, (1 - c) / 2 / a0, -2 * c / a0, (1 - al) / a0];
}
function runRbj(x, [b0, b1, b2, a1, a2]) {
  const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}
function unitRms(x) { let s = 0; for (const v of x) s += v * v; const g = 1 / Math.sqrt(s / x.length || 1); for (let i = 0; i < x.length; i++) x[i] *= g; return x; }
function normPeak(b, pk) {
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const d = b.getChannelData(ch); let m = 0; for (const v of d) m = Math.max(m, Math.abs(v));
    const g = pk / (m || 1); for (let i = 0; i < d.length; i++) d[i] *= g;
  }
  return b;
}
function normEnergy(b) { for (let ch = 0; ch < b.numberOfChannels; ch++) { const d = b.getChannelData(ch); let s = 0; for (const v of d) s += v * v; const g = 1 / Math.sqrt(s || 1); for (let i = 0; i < d.length; i++) d[i] *= g; } return b; }
// 객실(18m × 2.8m × 2.2m 금속·유리 상자, 천 좌석): 아주 촘촘한 앞 반사(옆벽 사이 왕복 8ms 떨림) + 0.5초쯤 꺼지는 꼬리. 에너지 1
function makeCarIR(c, sec) {
  const sr = c.sampleRate, n = Math.floor(sr * sec), b = c.createBuffer(2, n, sr), pre = Math.floor(sr * 0.0025);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch), R = lcg(4242 + ch * 77); let y = 0;
    for (let i = pre; i < n; i++) {
      const t = (i - pre) / sr, a = Math.max(0.12, 0.75 - t * 1.1);
      y += a * ((R() * 2 - 1) - y);
      d[i] = y * Math.exp(-6.9 * t / (sec * 0.72)) * 0.5;
    }
    for (let k = 0; k < 18; k++) { const i = pre + Math.floor(sr * (0.002 + 0.03 * R())); d[i] += (R() * 2 - 1) * 1.4 * (1 - k / 22); }
    for (let k = 1; k < 9; k++) { const i = pre + Math.floor(sr * 0.0082 * k * (1 + (R() - 0.5) * 0.03)); if (i < n) d[i] += (ch ? -1 : 1) * 0.9 * Math.pow(0.72, k); } // 옆벽 떨림
  }
  return normEnergy(b);
}
// 철교: 트러스·물에서 돌아오는 드문 반사(80~420ms) + 어두운 꼬리 1.6초. 에너지 1
function makeBridgeIR(c, sec) {
  const sr = c.sampleRate, n = Math.floor(sr * sec), b = c.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch), R = lcg(1985 + ch * 31); let y = 0, y2 = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr, a = Math.max(0.02, 0.25 - t * 0.12);
      y += a * ((R() * 2 - 1) - y); y2 += a * (y - y2);
      d[i] = y2 * (1 - Math.exp(-t / 0.05)) * Math.exp(-6.9 * t / sec) * 2.2;
    }
    for (let k = 0; k < 9; k++) {
      const i0 = Math.floor(sr * (0.08 + 0.34 * R())), g = (0.9 - k * 0.07) * (R() < 0.5 ? -1 : 1);
      for (let j = 0; j < 90 && i0 + j < n; j++) d[i0 + j] += g * Math.exp(-j / 18) * (R() * 0.6 + 0.4);
    }
  }
  return normEnergy(b);
}
// 레일 이음매 '덜컹' 하나(차축 하나가 이음매를 밟음): 바닥으로 오는 낮은 '덜'(78→44Hz 쿵) + 대차 쇠 '컹'(230Hz 대역) + 짧은 쇳소리 + 차체 떨림. 음높이 없는 타격
function makeClack(c, v) {
  const sr = c.sampleRate, n = Math.floor(sr * 0.3), R = lcg(911 + v * 7919), w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = R() * 2 - 1;
  const mid = unitRms(runRbj(w, rbj('bp', 230 + v * 28, 1.8, sr))), hi = unitRms(runRbj(w, rbj('bp', 1050 + v * 110, 3.0, sr))), rat = unitRms(runRbj(w, rbj('bp', 2300 - v * 120, 2.4, sr)));
  const b = c.createBuffer(1, n, sr), x = b.getChannelData(0), f0 = 78 + v * 5;
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, atk = 1 - Math.exp(-t / 0.0012);
    ph += 2 * Math.PI * (44 + (f0 - 44) * Math.exp(-t / 0.028)) / sr;
    x[i] = atk * (Math.sin(ph) * Math.exp(-t / 0.055) + mid[i] * Math.exp(-t / 0.018) * 0.55 + hi[i] * Math.exp(-t / 0.006) * 0.2)
      + (t > 0.016 ? rat[i] * Math.exp(-(t - 0.016) / 0.02) * 0.06 : 0);
  }
  for (let i = n - 400; i < n; i++) x[i] *= (n - i) / 400;
  return normPeak(b, 0.9);
}
// 공기 압축기 한 번 '탁'(피스톤·밸브): 낮은 쿵 + 160Hz 몸통 + 밸브 딸깍 + 짧은 숨. a/b 두 행정
function makeChug(c, v) {
  const sr = c.sampleRate, n = Math.floor(sr * 0.16), R = lcg(31337 + v * 101), w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = R() * 2 - 1;
  const body = unitRms(runRbj(w, rbj('bp', 160 + v * 30, 1.5, sr))), tick = unitRms(runRbj(w, rbj('bp', 2700 + v * 300, 4, sr))), air = unitRms(runRbj(w, rbj('bp', 900, 0.8, sr)));
  const b = c.createBuffer(1, n, sr), x = b.getChannelData(0);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr; ph += 2 * Math.PI * (62 + v * 8) / sr;
    x[i] = (1 - Math.exp(-t / 0.002)) * (Math.sin(ph) * Math.exp(-t / 0.03) + body[i] * Math.exp(-t / 0.022) * 0.45 + air[i] * Math.exp(-t / 0.045) * 0.06)
      + (t > 0.006 ? tick[i] * Math.exp(-(t - 0.006) / 0.004) * 0.3 : 0);
  }
  for (let i = n - 200; i < n; i++) x[i] *= (n - i) / 200;
  return normPeak(b, 0.9);
}
function clipCurve(n = 4096) { // 안전 소프트클립: |x|<0.6은 그대로, 그 위는 부드럽게 눌러 최대 0.87
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1, a = Math.abs(x); c[i] = Math.sign(x) * (a < 0.6 ? a : 0.6 + 0.32 * Math.tanh((a - 0.6) / 0.32)); }
  return c;
}
function crushCurve(bits, n = 8192) { // 무전 비트크러시: 살짝 찌그러뜨린 뒤 진폭을 계단으로
  const st = 2 ** (bits - 1), c = new Float32Array(n), k = Math.tanh(1.6);
  for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.round(Math.tanh(x * 1.6) / k * st) / st; }
  return c;
}
function driveCurve(dr, n = 2048) {
  const c = new Float32Array(n), k = Math.tanh(dr);
  for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(x * dr) / k; }
  return c;
}

// ── 대사: 합성 말소리 없음 ──────────────────────────────────────────────────
// 플레이테스트("목소리가 너무 이상함") 뒤로 음높이 있는 말소리·옹알이는 만들지 않는다(성문 펄스·포먼트 없음).
// 대사는 자막으로 읽고, 소리는 '누가 어디서 어떤 통로로 말하는지'만 전한다:
//  · 무전: 음절 박자에 맞춰 끊기는 대역 잡음 '지직-지직'(모음 F2 근처 q 2.5, 음절마다 중심만 살짝 바뀜) + 앞뒤 스퀠치·쉬익
//  · 전화: 같은 끊김을 700Hz 아래로 눌러 수화기 너머 웅웅 + 선 잡음
//  · 현장: 숨(선임은 한숨·옷 스침, 취객은 비틀거리는 신발 끌림). 멀리(계단 아래)면 부르는 숨 + 긴 리버브 꼬리
//  · 손님: 거의 무음. 말하는 동안 환경음이 0.25로 가라앉고(세상이 숨을 죽임) 20~40Hz 공기 압력만 아주 작게
// planVoice는 음절 '박자'만 계산한다(한글 한 글자 = 음절 하나).
export const SPEAKERS = {
  cityhall: { speed: 1.0, fs: 1.14, vol: 0.95, phone: true },
  jiwoo:    { speed: 1.08, fs: 1.1, vol: 0.49, self: true },        // 플레이어 자신: 무전 송신 '지직'도 조금 작게
  senior:   { speed: 1.35, fs: 0.92, vol: 1.1, tired: 0.35, act: 'sigh' },
  control:  { speed: 0.86, fs: 1.0, vol: 0.95 },
  drunk:    { speed: 1.45, fs: 0.96, vol: 1.0, tjit: 0.28, act: 'scuff' },
  guest:    { speed: 1.12, fs: 1.04, vol: 0, even: true, silent: true },
  pa:       { speed: 1.18, fs: 0.95, vol: 0.95 },                     // 2장 1985년 테이프 방송: 또박또박 느리게
};
const U = 0.072; // 기본 음절 길이(초)
// 첫소리 종류(ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ): 무성이면 '지직'이 더 빨리 열림
const ONSET = ['lax', 'tense', 'nasal', 'lax', 'tense', 'liquid', 'nasal', 'lax', 'tense', 'fric', 'tfric', 'none', 'aff', 'taff', 'asp', 'asp', 'asp', 'asp', 'h'];
const VOW_F2 = { a: 1250, e: 1850, eo: 950, o: 780, u: 860, eu: 1400, i: 2250 }; // 모음 둘째 포먼트(Hz): 잡음 대역의 중심으로만 씀
// 가운뎃소리(ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ)가 끝나는 모음: 이중모음은 끝 모음만 씀
const JUNG = ['a', 'e', 'a', 'e', 'eo', 'e', 'eo', 'e', 'o', 'a', 'e', 'e', 'o', 'u', 'eo', 'e', 'i', 'u', 'eu', 'i', 'i'];
const HAS_CODA = (i) => i % 28 !== 0;
const UNVOICED = new Set(['lax', 'tense', 'asp', 'fric', 'tfric', 'h', 'aff', 'taff']);

function seeded(str) { // 같은 대사는 매번 같은 박자로
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return () => { h = (h + 0x6D2B79F5) >>> 0; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// 음절 박자: toks[] = { k:'syl'|'pause'|'stop'|'space', t, d, (syl) on, v, coda, fin, a(크기 0..1), f2(잡음 대역 중심 Hz) }
export function planVoice(speaker, text) {
  const sp = SPEAKERS[speaker] || SPEAKERS.control, R = seeded(speaker + '|' + text), toks = [];
  for (const ch of String(text ?? '')) {
    const c = ch.codePointAt(0);
    if (c >= 0xAC00 && c <= 0xD7A3) { const i = c - 0xAC00; toks.push({ k: 'syl', on: ONSET[Math.floor(i / 588)], v: JUNG[Math.floor((i % 588) / 28)], coda: HAS_CODA(i) }); }
    else if (ch === '…' || ch === '⋯') toks.push({ k: 'pause', len: 3.5 });
    else if (ch === '.' || ch === '!' || ch === '?' || ch === '。') toks.push({ k: 'stop', len: 2.2 });
    else if (ch === ',' || ch === '、') toks.push({ k: 'pause', len: 1.5 });
    else if (/\s/.test(ch)) toks.push({ k: 'space', len: 0.55 });
    else if (/[0-9A-Za-z]/.test(ch)) toks.push({ k: 'syl', on: ONSET[11], v: 'eo', coda: false });
  }
  // 문장 끝 음절(마침표·물음표 앞, 그리고 맨 끝)은 조금 길고 약하게
  for (let i = 0; i < toks.length; i++) if (toks[i].k === 'stop') {
    for (let j = i - 1; j >= 0 && toks[j].k !== 'stop'; j--) if (toks[j].k === 'syl') { toks[j].fin = true; break; }
  }
  const sy = toks.filter((k) => k.k === 'syl');
  if (sy.length) sy[sy.length - 1].fin = true;
  let t = 0, last = toks.length - 1;
  while (last >= 0 && toks[last].k !== 'syl') last--;
  toks.forEach((k, i) => {
    const sc = U * sp.speed, tj = 1 + (R() - 0.5) * 2 * (sp.tjit || 0);
    k.t = t;
    if (k.k === 'syl') k.d = sp.even ? sc : sc * (1 + (k.coda ? 0.12 : 0) + (k.fin ? 0.35 : 0)) * tj;
    else if (i > last) k.d = k.k === 'pause' ? sc * k.len * 0.5 : 0; // 맨 끝 문장부호는 거의 쉬지 않음
    else k.d = sc * k.len * (k.k === 'space' ? tj : 1);
    t += k.d;
  });
  const total = t;
  let p = 0; // 어절 안 위치: 어절 첫 음절이 조금 세고, 피곤한 말투는 끝으로 갈수록 약해짐
  for (const k of toks) {
    if (k.k !== 'syl') { p = 0; continue; }
    k.a = (p === 0 ? 1 : 0.88) * (k.fin ? 0.85 : 1) * (1 - (sp.tired || 0) * k.t / Math.max(0.05, total)) * (0.88 + R() * 0.24);
    k.f2 = VOW_F2[k.v] * sp.fs * (0.92 + R() * 0.16);
    p++;
  }
  return { sp, toks, total, syl: sy.length };
}
// 대사 길이(초) = 자막을 읽을 시간(한 글자 약 0.1초). radio면 앞뒤 '칙' 포함. Promise도 이만큼 뒤에 resolve.
export function readTime(text) {
  const n = [...String(text ?? '')].filter((ch) => ch.trim() && ch !== '…' && ch !== '.').length;
  return n ? Math.max(1.3, 0.6 + n * 0.1) : 1.2;
}
export function voiceDuration(speaker, text, o = {}) {
  const T = readTime(text);
  if (o.radio) return 0.13 + T + (o.fake ? 0.03 + FAKE_TAIL : 0.29);
  return o.pa ? PA.lead + T + PA.tail : T + 0.05; // pa: 앞 '툭' + 말 + 뒤 '툭'·객실 울림 (손님 방송도 같은 길이)
}
// 손님 방송의 박자: 음절 길이는 모두 같고(기계처럼 고르게), 음절 사이 쉼은 엉뚱한 데서 길었다 짧았다 한다(띄어쓰기에서는 오히려 안 쉼).
// 같은 대사는 늘 같은 박자. 전체 길이는 테이프 방송과 같게 맞춤(_chatter가 자막 시간에 맞춰 늘이고 줄임)
export function guestPaPlan(plan, text) {
  const R = seeded('guest-pa|' + text), toks = [];
  let t = 0, first = true;
  for (const k of plan.toks) {
    if (k.k === 'syl') {
      if (!first) t += U * (R() < 0.3 ? 1.4 + R() * 2.6 : 0.04 + R() * 0.45);
      toks.push({ ...k, t, d: U * 1.1, a: 0.92 }); t += U * 1.1; first = false;
    } else if (k.k === 'stop' || k.k === 'pause') t += U * k.len * 0.7;
    else if (k.k === 'space') t += U * 0.15;
  }
  const f = t > 0 ? plan.total / t : 1;
  for (const k of toks) { k.t *= f; k.d *= f; }
  return { ...plan, toks, total: plan.total };
}

class Track { // AudioParam 자동화를 시간 순서대로만 쌓는 도우미
  constructor(p, v, t) { this.p = p; this.t = t; p.setValueAtTime(v, t); }
  to(t, v) { if (t <= this.t) t = this.t + 1e-4; this.p.linearRampToValueAtTime(v, t); this.t = t; }
  set(t, v) { if (t <= this.t) t = this.t + 1e-4; this.p.setValueAtTime(v, t); this.t = t; }
}

// ── 엔진: 아무 BaseAudioContext 위에 (실제 재생 / OfflineAudioContext 검사 공용) ─────────
export class Engine {
  constructor(ctx, o = {}) {
    const c = this.ctx = ctx;
    this.rt = !(typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext);
    this.viol = 0; this.layers = null; this.active = new Set(); this._col = null; this._gs = null;
    this.L = { x: 0, y: 1.6, z: 0, fx: 0, fz: -1 };
    this.at = { ...(o.places || {}) }; // 기본 자리 표 (장 데이터의 SOUND_PLACES)
    this.white = makeNoise(c, 3, 'white'); this.pink = makeNoise(c, 5, 'pink'); this.brown = makeNoise(c, 6, 'brown');
    this.staticBuf = makeStatic(c, 2); this.irBuf = makeIR(c, 2.3);
    this.humWave = c.createPeriodicWave(new Float32Array(8), new Float32Array([0, 1, 0.42, 0.2, 0.12, 0.07, 0.05, 0.03]));
    this.crushCurve = crushCurve(5); this.driveCurve = driveCurve(1.8);
    // 마스터 체인
    this.clip = c.createWaveShaper(); this.clip.curve = clipCurve(); this.clip.connect(c.destination);
    this.makeup = gn(c, MAKEUP); this.makeup.connect(this.clip);
    this.lim = comp(c, -5, 0, 20, 0.001, 0.08); this.lim.connect(this.makeup);
    this.comp = comp(c, COMP.th, 12, COMP.ratio, 0.006, 0.25); this.comp.connect(this.lim);
    this.vol = gn(c, clamp(o.volume ?? 0.8, 0, 1)); this.vol.connect(this.comp);
    this.duck = gn(c, 1); this.duck.connect(this.vol);
    this.lp = biq(c, 'lowpass', 20000, 0.5); this.lp.connect(this.duck);
    this.world = gn(c, 1); this.world.connect(this.lp);
    this.sfx = gn(c, 1); this.vbus = gn(c, 1); this.amb = gn(c, 1);
    this.hushFloor = clamp(Number.isFinite(+o.hushFloor) ? +o.hushFloor : HUSH_FLOOR, 0, 1);
    this.ambTrim = gn(c, 1); this.ambDuck = gn(c, 1); this.ambHush = gn(c, o.hush ? this.hushFloor : 1); this.hushed = !!o.hush;
    this.amb.connect(this.ambTrim); this.ambTrim.connect(this.ambDuck); this.ambDuck.connect(this.ambHush);
    for (const b of [this.sfx, this.vbus, this.ambHush]) b.connect(this.world);
    this.revIn = gn(c, 1); this.echoIn = gn(c, 1);
    this._buildFx();
    this.boost = false; if (o.boost) this.setBoost(true, true);
    if (this.rt && c.createAnalyser) { this.analyser = c.createAnalyser(); this.analyser.fftSize = 2048; this.clip.connect(this.analyser); }
  }
  now() { return this.ctx.currentTime + (this.rt ? 0.015 : 0); }
  get running() { return !this.rt || this.ctx.state === 'running'; }
  suspend() { // 멈춤·탭 숨김: 컨텍스트 시계째 멈춤 (예약된 소리도 그 자리에서 멈췄다가 resume 때 이어짐)
    if (!this.rt || this.ctx.state !== 'running' || !this.ctx.suspend) return Promise.resolve(false);
    return this.ctx.suspend().then(() => true, () => false);
  }
  resume() { // 'interrupted'(iOS 사파리: 전화 등)도 되살림
    const st = this.ctx.state;
    if (!this.rt || st === 'running' || st === 'closed' || !this.ctx.resume) return Promise.resolve(false);
    return this.ctx.resume().then(() => true, () => false);
  }
  // 게인 하나를 지금 값에서 level로 미끄러뜨림(시상수 tau) — hush·손님 대사 duck·silence가 같이 쓰는 하나뿐인 경로.
  // (linearRamp는 앞 이벤트 시각부터 기울어져 앞 이벤트가 오래전이면 뚝 떨어짐 → 지금 값에서 출발하는 setTargetAtTime)
  // back(되돌림, 없으면 그대로 둠): { at, tau } = at초부터 1로 지수 복귀 / { at, end } = at초까지 level을 지키다 end초에 1로 직선 복귀
  _dip(node, t, level, tau, back) {
    const p = node.gain; hold(p, t); p.setTargetAtTime(level, t, tau);
    if (!back) return;
    if (back.end != null) { p.setValueAtTime(level, back.at); p.linearRampToValueAtTime(1, back.end); }
    else p.setTargetAtTime(1, back.at, back.tau);
  }
  // 환경음 바닥(팬·웅웅·터널 바람·에스컬레이터)만 서서히 floor(기본 0.12 ≈ −18dB)까지 낮춤 / 되돌림. 효과음·대사는 그대로.
  // 완전 무음(0)은 floor=0으로만: 끊긴 게 아니라 '숨죽인' 느낌이 나게 바닥을 조금 남긴다. fade·floor가 null이면 기본값
  hush(on, fade, floor) {
    this.hushed = !!on;
    const fl = +(floor ?? HUSH_FLOOR);
    if (on) this.hushFloor = clamp(Number.isFinite(fl) ? fl : HUSH_FLOOR, 0, 1);
    this._dip(this.ambHush, this.now(), on ? this.hushFloor : 1, Math.max(0.01, +(fade ?? 0.6) || 0) / 4); // fade초 뒤 약 98%
  }
  setBoost(on, instant) { // '작은 소리 키우기': 문턱 -20→-32dB, 비율 2.5→4. 메이크업은 큰 소리(위반 신호)가 그대로이게 맞춤
    this.boost = !!on;
    const t = this.now(), B = on ? BOOST : COMP, mk = on ? BOOST.makeup : MAKEUP, k = this.comp;
    for (const [p, v] of [[k.threshold, B.th], [k.ratio, B.ratio], [this.makeup.gain, mk], [this.ambTrim.gain, on ? BOOST.amb : 1]]) {
      if (instant) { p.cancelScheduledValues(0); p.value = v; p.setValueAtTime(v, t); }
      else { hold(p, t); p.setTargetAtTime(v, t, 0.08); }
    }
  }

  _buildFx() { // 리버브 + 차임용 에코. 게임오버 뒤에 새로 만들어 꼬리가 되살아나지 않게 함
    const c = this.ctx;
    if (this.fx) { try { this.revIn.disconnect(); this.echoIn.disconnect(); } catch (e) { /* 이미 끊김 */ } }
    const gate = gn(c, 1); gate.connect(this.world);
    const conv = c.createConvolver(); conv.buffer = this.irBuf; this.revIn.connect(conv);
    const rg = gn(c, REV_LV); conv.connect(rg); rg.connect(gate);
    const eo = gn(c, 0.55); eo.connect(gate); const er = gn(c, 0.4); eo.connect(er); er.connect(this.revIn);
    for (const [dt, pan, fbv] of [[0.33, -0.55, 0.36], [0.49, 0.5, 0.3]]) {
      const d = c.createDelay(1); d.delayTime.value = dt; const f = biq(c, 'lowpass', 2300, 0.6), fb = gn(c, fbv), p = c.createStereoPanner(); p.pan.value = pan;
      this.echoIn.connect(d); d.connect(f); f.connect(fb); fb.connect(d); f.connect(p); p.connect(eo);
    }
    this.fx = { gate };
  }

  // ── 공용 도우미 ──
  _reg(s) { if (this._col) this._col.push(s); return s; }
  _env(p, t, pts) {
    p.setValueAtTime(pts[0][1], t + pts[0][0]);
    for (let i = 1; i < pts.length; i++) { const [dt, v, m] = pts[i]; if (m === 'e') p.exponentialRampToValueAtTime(Math.max(v, 1e-5), t + dt); else p.linearRampToValueAtTime(v, t + dt); }
  }
  _panner(p, ref = 1.5) {
    const pn = this.ctx.createPanner();
    pn.panningModel = 'HRTF'; pn.distanceModel = 'inverse'; pn.refDistance = ref; pn.rolloffFactor = 1; pn.maxDistance = 80;
    if (pn.positionX) { pn.positionX.value = p.x; pn.positionY.value = p.y; pn.positionZ.value = p.z; } else pn.setPosition(p.x, p.y, p.z);
    return pn;
  }
  // 소리 하나의 출구: 볼륨 → (pos면 HRTF) → 버스, 리버브 송신은 거리만큼 줄임.
  // x = { ref: 거리 감쇠 기준(m), fall: 리버브 송신이 거리에 따라 줄어드는 정도 }
  _dest(o, def, send = 0, k = 1, bus = this.sfx, x = {}) {
    const c = this.ctx, g = gn(c, (o.volume ?? 1) * k), p = o.pos === undefined ? def : xyz(o.pos);
    let dist = 0;
    if (p) { const pn = this._panner(p, x.ref); g.connect(pn); pn.connect(bus); dist = this._dist(p); }
    else g.connect(bus);
    if (send > 0) { const s = gn(c, send / (1 + dist * (x.fall ?? 0.06))); g.connect(s); s.connect(this.revIn); }
    if (this._gs) this._gs.push(g);
    return g;
  }
  _dist(p) { return p ? Math.hypot(p.x - this.L.x, p.y - this.L.y, p.z - this.L.z) : 0; }
  _atDoorway(p) { const w = this.at.doorway; return !!p && !!w && Math.hypot(p.x - w.x, p.z - w.z) < w.r; } // 문(안팎 0.9m 안)에 붙은 자리인가
  _noise(dest, t, dur, o = {}) {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this[o.buf || 'white']; s.loop = true;
    s.playbackRate.value = o.rate ?? rnd(0.9, 1.1);
    let n = s;
    for (const fl of o.f || []) {
      const b = biq(c, fl.type || 'bandpass', fl.f, fl.q ?? 0.9, fl.gain);
      if (fl.f2) { b.frequency.setValueAtTime(fl.f, t); b.frequency.exponentialRampToValueAtTime(fl.f2, t + (fl.ft ?? dur)); }
      n.connect(b); n = b;
    }
    const g = c.createGain(); this._env(g.gain, t, o.env || perc(o.vol ?? 0.2, 0.002, dur));
    n.connect(g); g.connect(dest);
    s.start(t, Math.random() * (s.buffer.duration - 0.1)); s.stop(t + dur + 0.05); this._reg(s);
    return g;
  }
  _osc(dest, t, dur, o = {}) {
    const c = this.ctx, s = c.createOscillator();
    if (o.wave) s.setPeriodicWave(o.wave); else s.type = o.type || 'sine';
    s.frequency.setValueAtTime(o.f, t);
    if (o.f2) s.frequency.exponentialRampToValueAtTime(o.f2, t + (o.ft ?? dur));
    let n = s;
    if (o.lp) { const b = biq(c, 'lowpass', o.lp, 0.7); n.connect(b); n = b; }
    const g = c.createGain(); this._env(g.gain, t, o.env || perc(o.vol ?? 0.2, 0.005, dur));
    n.connect(g); g.connect(dest); s.start(t); s.stop(t + dur + 0.05); this._reg(s);
    return g;
  }
  _loopSrc(kind, t, tEnd) {
    const s = this.ctx.createBufferSource(); s.buffer = this[kind]; s.loop = true;
    s.start(t, Math.random() * (s.buffer.duration - 0.05)); if (tEnd) s.stop(tEnd); return this._reg(s);
  }
  _lfo(f, depth, param, t, tEnd, type = 'sine') {
    const c = this.ctx, o = c.createOscillator(); o.type = type; o.frequency.value = f; const g = gn(c, depth);
    o.connect(g); g.connect(param); o.start(t); if (tEnd) o.stop(tEnd); this._reg(o); return o;
  }
  _radioChain(dest) { // 300~3000Hz 밴드패스 + 코맹맹이 피크 + 찌그러짐·비트크러시
    const c = this.ctx, a = biq(c, 'highpass', 300, 0.75), b = biq(c, 'highpass', 300, 0.75), l1 = biq(c, 'lowpass', 3000, 0.75), l2 = biq(c, 'lowpass', 3000, 0.75);
    const pk = biq(c, 'peaking', 1700, 1.2, 5), drv = gn(c, 2.4), cr = c.createWaveShaper(), post = gn(c, 0.4);
    cr.curve = this.crushCurve;
    a.connect(b); b.connect(l1); l1.connect(l2); l2.connect(pk); pk.connect(drv); drv.connect(cr); cr.connect(post); post.connect(dest);
    return a;
  }
  _phoneChain(dest) { // 옛 휴대폰 수화기: 좁은 대역 + 살짝 찌그러짐
    const c = this.ctx, a = biq(c, 'highpass', 330, 0.75), b = biq(c, 'highpass', 330, 0.75), l1 = biq(c, 'lowpass', 3400, 0.75), l2 = biq(c, 'lowpass', 3400, 0.75);
    const pk = biq(c, 'peaking', 1200, 1, 3), drv = gn(c, 1.3), sh = c.createWaveShaper(), post = gn(c, 0.8);
    sh.curve = this.driveCurve;
    a.connect(b); b.connect(l1); l1.connect(l2); l2.connect(pk); pk.connect(drv); drv.connect(sh); sh.connect(post); post.connect(dest);
    return a;
  }
  _squelch(into, t, out) { // 무전 '칙'
    this._noise(into, t, 0.004, { f: [{ type: 'highpass', f: 1500 }], env: [[0, 0], [0.0005, 0.8], [0.004, 0]] });
    const d = out ? 0.2 : 0.11;
    this._noise(into, t + 0.002, d, { f: [{ type: 'bandpass', f: 2300, q: 0.7 }], env: [[0, 0], [0.004, 0.75], [d * 0.5, 0.5], [d, 0.0005, 'e']] });
    if (out) this._noise(into, t + d, 0.004, { f: [{ type: 'highpass', f: 2000 }], env: [[0, 0], [0.0005, 0.5], [0.004, 0]] });
  }
  _hiss(into, t, dur, v = 0.05) {
    this._noise(into, t, dur, { buf: 'pink', f: [{ type: 'bandpass', f: 1800, q: 0.4 }], env: [[0, 0], [0.02, v], [dur - 0.03, v], [dur, 0]] });
  }
  _breathOut(into, t, dur, v) {
    this._noise(into, t, dur, { buf: 'pink', f: [{ type: 'bandpass', f: 750, f2: 520, q: 0.7 }], env: [[0, 0], [dur * 0.25, v], [dur, 1e-4, 'e']] });
  }
  _latch(d, t, v = 1) {
    this._noise(d, t, 0.02, { f: [{ type: 'bandpass', f: 3000, q: 7 }], env: perc(0.5 * v, 0.0006, 0.016) });
    this._noise(d, t + 0.012, 0.04, { f: [{ type: 'bandpass', f: 1800, q: 9 }], env: perc(0.35 * v, 0.0006, 0.035) });
  }
  _creak(d, t, dur) { // 경첩 삐걱: 끈적-미끄럼 펄스열 (불규칙한 톱니)
    const c = this.ctx, o = c.createOscillator(); o.type = 'sawtooth';
    const n = 24, curve = new Float32Array(n); let f = 45;
    for (let i = 0; i < n; i++) { f = clamp(f + rnd(-9, 11), 30, 95); curve[i] = f; }
    o.frequency.setValueCurveAtTime(curve, t, dur);
    const bp = biq(c, 'bandpass', 1150, 5), hp = biq(c, 'highpass', 400), g = gn(c, 0);
    this._env(g.gain, t, [[0, 0], [0.06, 0.5], [dur * 0.7, 0.4], [dur, 0]]);
    o.connect(bp); bp.connect(hp); hp.connect(g); g.connect(d); o.start(t); o.stop(t + dur + 0.02); this._reg(o);
  }

  // ── play ──
  play(name, o = {}) {
    const f = NAMES.has(name) ? this['s_' + name] : null; if (typeof f !== 'function') return null;
    o = o || {};
    const t = this.now() + (o.delay || 0);
    this._col = []; this._gs = [];
    let dur = 0;
    try { dur = f.call(this, t, o) || 0; } catch (e) { this._col = this._gs = null; throw e; }
    return this._handle(name, t, t + dur);
  }
  _handle(name, t0, t1) {
    const h = { name, t0, t1, srcs: this._col || [], gs: this._gs || [], stop: (fade) => this._stopH(h, fade) };
    this._col = this._gs = null;
    const now = this.ctx.currentTime;
    for (const x of this.active) if (x.t1 < now - 0.3) this.active.delete(x);
    this.active.add(h);
    return h;
  }
  _stopH(h, fade = 0.03, at) {
    const t = at ?? this.now();
    if (h.onStop) { try { h.onStop(t); } catch (e) { /* 무시 */ } h.onStop = null; }
    for (const g of h.gs) { hold(g.gain, t); g.gain.linearRampToValueAtTime(0, t + fade); }
    for (const s of h.srcs) { try { s.stop(t + fade + 0.01); } catch (e) { /* 이미 멈춤 */ } }
    this.active.delete(h);
  }
  stopAll(fade = 0.05) { for (const h of [...this.active]) this._stopH(h, fade); }

  s_knock(t, o) { // 나무 문을 손등으로 세 번: 관절 '똑' + 문판 울림 + 낮은 쿵
    const d = this._dest(o, this.at.knock, 0.3, LV.knock);
    const n = o.count || 3, times = [0, 0.26 + rnd(-0.01, 0.01), 0.5 + rnd(-0.015, 0.015)], vs = [1, 0.88, 0.95];
    let tl = 0;
    for (let i = 0; i < n; i++) {
      const tt = t + (times[i] ?? i * 0.25), v = (vs[i] ?? 0.9) * rnd(0.95, 1.05); tl = tt - t;
      this._noise(d, tt, 0.03, { f: [{ type: 'bandpass', f: rnd(1100, 1500), q: 1.1 }], env: perc(0.3 * v, 0.001, 0.025) });
      for (const [f, q, g] of [[112, 9, 2.6], [228, 7, 1.8], [540, 4, 0.8]]) this._noise(d, tt, 0.012, { f: [{ type: 'bandpass', f: f * rnd(0.97, 1.03), q }], env: perc(g * v, 0.0008, 0.008) });
      this._osc(d, tt, 0.16, { f: 92, f2: 58, env: perc(0.45 * v, 0.002, 0.14) });
    }
    return tl + 0.5;
  }
  s_beep(t, o) { // 교통카드 단말기 '삑'(사각파 0.08초 × 2)
    const d = this._dest(o, null, 0.18, LV.beep), n = o.count ?? 2, f = 1040;
    for (let i = 0; i < n; i++) {
      const tt = t + i * 0.14, env = [[0, 0], [0.002, 0.2], [0.074, 0.2], [0.08, 0]];
      this._osc(d, tt, 0.08, { type: 'square', f, lp: 5200, env });
      this._osc(d, tt, 0.08, { f: f * 3, env: scl(env, 0.15) });
    }
    return n * 0.14 + 0.1;
  }
  s_chime(t, o) { // 안내 차임 4음, 비브라폰 같은 사인/삼각 + 에코·리버브
    const c = this.ctx, d = this._dest(o, null, 0.45, LV.chime), es = gn(c, 0.45); d.connect(es); es.connect(this.echoIn);
    const tr = gn(c, 1); tr.connect(d); this._lfo(4.6, 0.12, tr.gain, t, t + 5);
    const notes = CHIME.slice(); if (this.viol >= 1) notes[1] = CHIME_SHARP;
    notes.forEach((f, i) => {
      if (this.viol >= 2 && i === 3) return;
      const tt = t + i * CHIME_GAP, len = i === 3 ? 2.8 : 1.9;
      this._osc(tr, tt, len, { f, env: [[0, 0], [0.012, 0.2], [len, 1e-4, 'e']] });
      this._osc(tr, tt, len * 0.8, { type: 'triangle', f, env: [[0, 0], [0.008, 0.06], [len * 0.8, 1e-4, 'e']] });
      this._osc(tr, tt, 0.9, { f: f * 2, env: [[0, 0], [0.008, 0.045], [0.9, 1e-4, 'e']] });
      this._osc(tr, tt, 0.35, { f: f * 3.01, env: [[0, 0], [0.008, 0.018], [0.35, 1e-4, 'e']] });
    });
    return 3 * CHIME_GAP + 2.8 + 0.6;
  }
  s_switch(t, o) { // 조명 스위치 딸깍. pos를 아예 안 주면 = 손에 든 손전등 스위치(game이 { volume } 만 줌)
    if (o.pos === undefined) return this.s_flashlight(t, o);
    const d = this._dest(o, this.at.switch, 0.12, LV.switch);
    this._noise(d, t, 0.006, { f: [{ type: 'highpass', f: 2500 }], env: perc(0.45, 0.0005, 0.005) });
    this._noise(d, t, 0.03, { f: [{ type: 'bandpass', f: 850, q: 2.5 }], env: perc(0.4, 0.001, 0.025) });
    this._osc(d, t, 0.04, { f: 190, f2: 120, env: perc(0.15, 0.001, 0.035) });
    this._noise(d, t + 0.028, 0.005, { f: [{ type: 'highpass', f: 3500 }], env: perc(0.18, 0.0005, 0.004) });
    return 0.3;
  }
  s_flashlight(t, o) { // 손전등 딸깍: 머리 안(위치 없음). 벽 스위치보다 작고 가벼운 플라스틱 소리
    const d = this._dest({ ...o, pos: null }, null, 0.06, LV.flash);
    this._noise(d, t, 0.005, { f: [{ type: 'highpass', f: 3000 }], env: perc(0.42, 0.0004, 0.004) });
    this._noise(d, t, 0.022, { f: [{ type: 'bandpass', f: 1300, q: 2.5 }], env: perc(0.34, 0.0008, 0.018) });
    this._osc(d, t, 0.03, { f: 260, f2: 170, env: perc(0.1, 0.001, 0.026) });
    this._noise(d, t + 0.022, 0.004, { f: [{ type: 'highpass', f: 4000 }], env: perc(0.16, 0.0004, 0.003) });
    return 0.2;
  }
  // 역무실 문. 기본은 열림(걸쇠+삐걱), {close} 닫힘(바람+쿵+걸쇠), {lock} 잠긴 문에서 걸리는 '딸-깍'(가볍고 높은 딸깍 둘, 잠긴 문을 열려 할 때),
  // {unlock} 잠금 풀림: 데드볼트가 빠지는 금속 '철컥' 한 번(lock의 마른 딸-깍 둘과 헷갈리지 않게 한 번에 크게, 짧은 쇳소리 울림이 남음)
  s_door(t, o) {
    const unlock = !!o.unlock, lock = !unlock && !!o.lock, d = this._dest(o, this.at.door, 0.25, unlock ? LV.unlock : lock ? LV.lock : LV.door);
    if (unlock) {
      // 바깥에서 실린더가 돎: 아주 작은 핀 틱 둘 + 마찰 (무엇이 시작됐다는 정도로만)
      this._noise(d, t, 0.006, { f: [{ type: 'bandpass', f: 4200, q: 4 }], env: perc(0.05, 0.0004, 0.005) });
      this._noise(d, t + 0.045, 0.006, { f: [{ type: 'bandpass', f: 3800, q: 4 }], env: perc(0.06, 0.0004, 0.005) });
      this._noise(d, t, 0.11, { f: [{ type: 'bandpass', f: 2400, q: 1.2 }], env: [[0, 0], [0.04, 0.025], [0.11, 0]] });
      // '철': 볼트가 빠지며 쇠끼리 짧게 긁힘
      const tb = t + 0.11, tk = tb + 0.04;
      this._noise(d, tb, 0.045, { f: [{ type: 'bandpass', f: 2000, f2: 1300, q: 3 }], env: [[0, 0], [0.01, 0.16], [0.045, 0.02]] });
      // '컥': 볼트가 끝까지 빠져 멈춤쇠에 부딪힘 — 날카로운 첫머리 + 쇠 몸통 + 짧은 비조화 쇳소리 울림 + 문짝으로 퍼지는 낮은 몸통
      this._noise(d, tk, 0.004, { f: [{ type: 'highpass', f: 3000 }], env: perc(0.5, 0.0003, 0.0035) });
      this._noise(d, tk, 0.04, { f: [{ type: 'bandpass', f: 1250, q: 6 }], env: perc(0.6, 0.0006, 0.038) });
      for (const [f, g, dk] of [[2140, 0.05, 0.12], [3390, 0.03, 0.08], [5210, 0.015, 0.05]]) this._osc(d, tk, dk + 0.01, { f, env: perc(g, 0.0005, dk) });
      this._osc(d, tk, 0.09, { f: 165, f2: 100, env: perc(0.28, 0.001, 0.085) });
      this._noise(d, tk + 0.002, 0.08, { buf: 'brown', f: [{ type: 'lowpass', f: 450 }], env: [[0, 0], [0.006, 0.2], [0.08, 1e-4, 'e']] }); // 문짝이 틀 안에서 풀림
      return tk - t + 0.4;
    }
    if (lock) {
      this._noise(d, t, 0.02, { f: [{ type: 'bandpass', f: 2600, q: 6 }], env: perc(0.5, 0.0008, 0.018) });
      this._noise(d, t + 0.07, 0.03, { f: [{ type: 'bandpass', f: 1700, q: 5 }], env: perc(0.55, 0.0008, 0.03) });
      this._osc(d, t + 0.07, 0.06, { f: 240, f2: 150, env: perc(0.2, 0.001, 0.05) });
      return 0.4;
    }
    if (o.close) {
      this._noise(d, t, 0.35, { buf: 'brown', f: [{ type: 'lowpass', f: 450 }], env: [[0, 0], [0.25, 0.22], [0.35, 0]] });
      this._osc(d, t + 0.33, 0.2, { f: 82, f2: 48, env: perc(0.55, 0.002, 0.18) });
      this._noise(d, t + 0.33, 0.12, { f: [{ type: 'lowpass', f: 700 }], env: perc(0.4, 0.001, 0.1) });
      this._latch(d, t + 0.36, 1);
      return 0.9;
    }
    this._latch(d, t, 0.9);
    this._creak(d, t + 0.1, 0.55);
    this._noise(d, t + 0.12, 0.5, { buf: 'brown', f: [{ type: 'lowpass', f: 500 }], env: [[0, 0], [0.25, 0.2], [0.5, 0]] });
    return 0.9;
  }
  s_gate(t, o) { // 비상게이트: 솔레노이드 철컥 → 모터 윙 → 멈춤 딱
    const d = this._dest(o, this.at.gate, 0.3, LV.gate), close = !!o.close;
    this._noise(d, t, 0.025, { f: [{ type: 'bandpass', f: 2100, q: 4 }], env: perc(0.45, 0.0008, 0.022) });
    this._osc(d, t, 0.08, { f: 140, f2: 90, env: perc(0.3, 0.001, 0.07) });
    const mt = t + 0.08, md = 0.85;
    this._osc(d, mt, md, { type: 'sawtooth', f: 62, f2: 74, lp: 420, env: [[0, 0], [0.08, 0.14], [md - 0.12, 0.14], [md, 0]] });
    this._osc(d, mt, md, { type: 'triangle', f: close ? 2100 : 1800, f2: close ? 1800 : 2150, env: [[0, 0], [0.1, 0.016], [md - 0.1, 0.016], [md, 0]] });
    this._noise(d, mt + md, 0.03, { f: [{ type: 'bandpass', f: 1500, q: 3 }], env: perc(0.4, 0.001, 0.03) });
    this._osc(d, mt + md, 0.1, { f: 110, f2: 70, env: perc(0.3, 0.001, 0.09) });
    return 0.08 + md + 0.4;
  }
  s_radioIn(t, o) { const r = this._radioChain(this._dest(o, null, 0, LV.radio)); this._squelch(r, t, false); this._hiss(r, t, 0.22); return 0.3; }
  s_radioOut(t, o) { const r = this._radioChain(this._dest(o, null, 0, LV.radio)); this._squelch(r, t, true); return 0.35; }
  s_static(t, o) {
    const dur = o.dur ?? 1.4, r = this._radioChain(this._dest(o, null, 0, LV.static)), c = this.ctx, s = c.createBufferSource();
    s.buffer = this.staticBuf; s.loop = true; const g = gn(c, 0); this._env(g.gain, t, [[0, 0], [0.03, 0.3], [dur - 0.1, 0.3], [dur, 0]]);
    s.connect(g); g.connect(r); s.start(t, Math.random()); s.stop(t + dur + 0.05); this._reg(s);
    return dur + 0.1;
  }
  s_footstep(t, o) { // 플레이어 발소리(타일). {mode:'walk'|'brisk'|'crouch'}
    const m = o.mode || 'walk', k = m === 'crouch' ? 0.35 : m === 'brisk' ? 1.3 : 1, d = this._dest(o, null, 0.16, LV.footstep);
    this._osc(d, t, 0.06, { f: rnd(95, 120), f2: 60, env: perc(0.2 * k, 0.002, 0.055) });
    this._noise(d, t + 0.004, 0.02, { f: [{ type: 'bandpass', f: rnd(1700, 2300), q: 1.6 }], env: perc(0.12 * k, 0.001, 0.016) });
    this._noise(d, t + 0.02, 0.07, { f: [{ type: 'bandpass', f: rnd(600, 900), q: 0.9 }], env: [[0, 0], [0.015, 0.035 * k], [0.07, 1e-4, 'e']] });
    return 0.2;
  }
  s_stepOther(t, o) { // 다른 사람 구두 굽 '딱' + 타일 울림 (pos). 리버브를 줄여 좌우 차이가 또렷하게
    const d = this._dest(o, null, 0.2, LV.stepOther, this.sfx, { ref: REF.stepOther });
    this._noise(d, t, 0.015, { f: [{ type: 'bandpass', f: rnd(2800, 3400), q: 2.2 }], env: perc(0.32, 0.0006, 0.012) });
    this._noise(d, t, 0.05, { f: [{ type: 'bandpass', f: 4600, q: 12 }], env: perc(0.12, 0.0006, 0.045) });
    this._osc(d, t, 0.06, { f: 130, f2: 75, env: perc(0.18, 0.002, 0.05) });
    return 0.25;
  }
  s_paper(t, o) { // 수칙지 넘김: 스치는 바람 + 바스락 알갱이
    const d = this._dest(o, null, 0.1, LV.paper), dur = 0.42;
    this._noise(d, t, dur, { f: [{ type: 'bandpass', f: 1400, q: 0.5 }], env: [[0, 0], [0.08, 0.05], [0.2, 0.07], [dur, 1e-4, 'e']] });
    for (let i = 0; i < 16; i++) {
      const tt = t + Math.pow(Math.random(), 1.3) * dur * 0.9;
      this._noise(d, tt, 0.03, { f: [{ type: 'bandpass', f: rnd(2000, 6000), q: rnd(0.8, 2) }], env: perc(rnd(0.04, 0.14), 0.001, rnd(0.008, 0.025)) });
    }
    return dur + 0.15;
  }
  s_flicker(t, o) { // 형광등 틱틱: 딸깍 + 짧은 지지직 웅
    const d = this._dest(o, null, 0.15, LV.flicker), n = o.count ?? 3 + Math.floor(Math.random() * 3);
    let tt = t;
    for (let i = 0; i < n; i++) {
      const bl = rnd(0.02, 0.07);
      this._noise(d, tt, 0.004, { f: [{ type: 'highpass', f: 2500 }], env: perc(0.22, 0.0005, 0.003) });
      this._osc(d, tt, bl, { type: 'sawtooth', f: 120, lp: 2400, env: [[0, 0], [0.003, 0.045], [bl - 0.005, 0.035], [bl, 0]] });
      this._osc(d, tt, bl, { wave: this.humWave, f: 120, env: [[0, 0], [0.003, 0.06], [bl, 0]] });
      tt += rnd(0.06, 0.16);
    }
    return tt - t + 0.15;
  }
  s_phoneRing(t, o) { // 옛 휴대폰: 진동 '웅-웅'(책상 떨림) + 작은 단음 벨. {rings}
    const c = this.ctx, d = this._dest(o, null, 0.06, LV.phoneRing), rings = o.rings ?? 3, per = 2.2;
    const spk = biq(c, 'highpass', 600, 0.7), spk2 = biq(c, 'peaking', 2200, 1.5, 6); spk.connect(spk2); spk2.connect(d);
    const mel = [1318.5, 1046.5, 1174.7, 784.0, 1046.5, 1318.5];
    for (let r = 0; r < rings; r++) {
      const rt = t + r * per;
      for (const [a, b] of [[0, 0.42], [0.55, 0.97]]) {
        const len = b - a;
        this._osc(d, rt + a, len, { type: 'sawtooth', f: 158, lp: 520, env: [[0, 0], [0.03, 0.12], [len - 0.04, 0.12], [len, 0]] });
        this._noise(d, rt + a, len, { f: [{ type: 'bandpass', f: 320, q: 2 }], env: [[0, 0], [0.03, 0.08], [len - 0.04, 0.08], [len, 0]] });
      }
      mel.forEach((f, i) => this._osc(spk, rt + 0.1 + i * 0.13, 0.11, { type: 'square', f, lp: 3200, env: [[0, 0], [0.004, 0.035], [0.09, 0.03], [0.11, 0]] }));
    }
    return rings * per;
  }
  s_phoneHang(t, o) { // 뚝 (울리던 phoneRing도 멈춤)
    for (const h of [...this.active]) if (h.name === 'phoneRing') this._stopH(h, 0.01, t);
    const d = this._dest(o, null, 0, LV.phoneHang), ph = this._phoneChain(d);
    this._noise(ph, t, 0.02, { f: [{ type: 'lowpass', f: 2500 }], env: perc(0.5, 0.0005, 0.015) });
    this._osc(ph, t, 0.03, { f: 420, f2: 180, env: perc(0.4, 0.001, 0.028) });
    this._osc(d, t + 0.005, 0.05, { f: 120, f2: 70, env: perc(0.2, 0.001, 0.045) });
    return 0.3;
  }
  s_stinger(t, o) { // 위반 순간: 서브 충격 + 낮은 잡음 (너무 크지 않게)
    const d = this._dest(o, null, 0.3, LV.stinger);
    this._osc(d, t, 1.4, { f: 62, f2: 33, ft: 1.2, env: [[0, 0], [0.006, 0.42], [1.4, 1e-4, 'e']] });
    this._osc(d, t, 1.0, { f: 66.5, f2: 35, env: [[0, 0], [0.006, 0.18], [1.0, 1e-4, 'e']] });
    this._osc(d, t, 0.9, { type: 'triangle', f: 124, f2: 70, env: [[0, 0], [0.006, 0.1], [0.9, 1e-4, 'e']] });
    this._noise(d, t, 0.7, { buf: 'brown', f: [{ type: 'lowpass', f: 900, f2: 90, ft: 0.6 }], env: [[0, 0], [0.004, 0.55], [0.7, 1e-4, 'e']] });
    this._noise(d, t, 0.09, { f: [{ type: 'bandpass', f: 420, q: 0.8 }], env: perc(0.22, 0.001, 0.08) });
    return 1.6;
  }
  s_gameover(t, o) { // 모든 소리가 빨려 들어가듯 사라짐. 끝나면 체인을 되돌려 둠(그 뒤 beep은 game이 따로)
    const c = this.ctx, D = o.dur ?? 1.8, end = t + D, lp = this.lp.frequency, w = this.world.gain;
    hold(lp, t); lp.setValueAtTime(18000, t); lp.exponentialRampToValueAtTime(60, end);
    hold(w, t); w.setValueAtTime(1, t); w.linearRampToValueAtTime(0.7, t + D * 0.55); w.linearRampToValueAtTime(0, end);
    const g = gn(c, (o.volume ?? 1) * LV.gameover); g.connect(this.duck); this._gs.push(g);
    this._noise(g, t, D, { buf: 'pink', f: [{ type: 'bandpass', f: 300, f2: 3200, q: 1.3 }], env: [[0, 0.002], [D - 0.06, 0.32, 'e'], [D, 0]] });
    this._noise(g, t, D, { buf: 'brown', f: [{ type: 'lowpass', f: 200, f2: 1200 }], env: [[0, 0.004], [D - 0.06, 0.28, 'e'], [D, 0]] });
    this._osc(g, t, D, { f: 90, f2: 26, env: [[0, 0], [0.2, 0.18], [D - 0.05, 0.1], [D, 0]] });
    for (const h of this.active) for (const s of h.srcs) { try { s.stop(end); } catch (e) { /* 이미 멈춤 */ } }
    this.active.clear();
    this._killAmb(t + D * 0.4, end);
    if (this.tr) this._trainStop(t + D * 0.4, D * 0.6); // 2장 열차 소리도 함께(다시 하기 때 game이 train(state)를 다시 부름)
    this.fx.gate.gain.setValueAtTime(0, end);
    lp.setValueAtTime(20000, end + 0.15);
    w.setValueAtTime(0, end + 0.12); w.linearRampToValueAtTime(1, end + 0.2);
    if (this.rt) setTimeout(() => this._buildFx(), Math.max(0, end - this.ctx.currentTime) * 1000 + 30);
    return D + 0.2;
  }
  s_decide(t, o) { // 무언가 정해지는 순간: 작고 마른 '틱' + 짧은 쉭 (작지만 비추는 순간 확실히 들리게)
    const d = this._dest(o, null, 0.12, LV.decide, this.sfx, { ref: REF.decide });
    this._noise(d, t, 0.003, { f: [{ type: 'bandpass', f: 3800, q: 1.2 }], env: perc(0.22, 0.0003, 0.0025) });
    this._noise(d, t + 0.001, 0.014, { f: [{ type: 'bandpass', f: 1700, q: 2.2 }], env: perc(0.1, 0.0006, 0.012) });
    this._noise(d, t + 0.002, 0.06, { f: [{ type: 'highpass', f: 6500 }], env: perc(0.05, 0.001, 0.055) });
    return 0.15;
  }
  s_breath(t, o) { // 바로 뒤에서 숨: 들숨 → 날숨 (기본 위치 = 청자 뒤 0.4m)
    const L = this.L, pos = o.pos ?? { x: L.x - L.fx * 0.4, y: L.y - 0.05, z: L.z - L.fz * 0.4 };
    const d = this._dest({ ...o, pos }, null, 0.05, LV.breath), e = t + 1.2;
    this._noise(d, t, 1.0, { buf: 'pink', f: [{ type: 'bandpass', f: 1100, f2: 1700, ft: 0.9, q: 1.1 }, { type: 'highpass', f: 350 }], env: [[0, 0], [0.55, 0.2], [0.8, 0.16], [1.0, 0]] });
    this._noise(d, e, 1.3, { buf: 'pink', f: [{ type: 'bandpass', f: 900, f2: 520, ft: 1.2, q: 0.8 }], env: [[0, 0], [0.12, 0.26], [0.5, 0.14], [1.3, 1e-4, 'e']] });
    this._noise(d, e, 0.9, { buf: 'brown', f: [{ type: 'lowpass', f: 380 }], env: [[0, 0], [0.1, 0.1], [0.9, 1e-4, 'e']] });
    return 2.6;
  }
  s_chain(t, o) { // 계단 입구 체인이 흔들려 덜컥: 쇠고리끼리 짤랑 + 기둥에 부딪는 덜컥, 2~3번 (pos, 기본 = 계단 입구)
    const d = this._dest(o, this.at.chain, 0.3, LV.chain), n = o.count ?? (Math.random() < 0.5 ? 2 : 3);
    let tt = t;
    for (let i = 0; i < n; i++) {
      const v = i === 0 ? 1 : rnd(0.5, 0.8);
      // 기둥·고리걸이에 부딪는 둔한 덜컥
      this._noise(d, tt, 0.03, { f: [{ type: 'bandpass', f: rnd(850, 1100), q: 3 }], env: perc(0.32 * v, 0.0008, 0.028) });
      this._osc(d, tt, 0.05, { f: rnd(170, 200), f2: 120, env: perc(0.1 * v, 0.001, 0.045) });
      // 고리끼리 짤랑: 짧은 쇳소리 몇 개 (비조화 배음, 금방 멎음)
      const m = 2 + Math.floor(Math.random() * 3);
      for (let j = 0; j < m; j++) {
        const tj = tt + 0.004 + j * rnd(0.012, 0.03), f = rnd(2300, 3600), a = v * rnd(0.6, 1);
        this._noise(d, tj, 0.004, { f: [{ type: 'highpass', f: 3000 }], env: perc(0.25 * a, 0.0003, 0.0035) });
        for (const [r, g, dk] of [[1, 0.05, 0.09], [1.57, 0.035, 0.06], [2.43, 0.02, 0.04]]) this._osc(d, tj, dk + 0.01, { f: f * r, env: perc(g * a, 0.0005, dk) });
      }
      tt += rnd(0.15, 0.27);
    }
    return tt - t + 0.4;
  }
  s_handset(t, o) { // 수화기를 듦: 손이 쥐는 마찰 → 걸이 스위치 '틱' + 플라스틱 '딸깍' (기본 머리 안)
    const d = this._dest({ ...o, pos: o.pos ?? null }, null, 0.05, LV.handset);
    this._noise(d, t, 0.16, { buf: 'pink', f: [{ type: 'bandpass', f: 1900, q: 0.9 }, { type: 'highpass', f: 600 }], env: [[0, 0], [0.04, 0.05], [0.1, 0.035], [0.16, 0]] });
    for (let i = 0; i < 6; i++) this._noise(d, t + rnd(0, 0.13), 0.02, { f: [{ type: 'bandpass', f: rnd(2500, 5000), q: 1.5 }], env: perc(rnd(0.01, 0.03), 0.001, 0.012) });
    const tc = t + 0.13;
    this._noise(d, tc, 0.008, { f: [{ type: 'bandpass', f: 2900, q: 5 }], env: perc(0.32, 0.0004, 0.007) });
    this._noise(d, tc + 0.012, 0.025, { f: [{ type: 'bandpass', f: 1400, q: 3 }], env: perc(0.34, 0.0006, 0.022) });
    this._osc(d, tc + 0.012, 0.04, { f: 320, f2: 190, env: perc(0.12, 0.001, 0.035) });
    this._noise(d, tc + 0.05, 0.005, { f: [{ type: 'highpass', f: 3500 }], env: perc(0.1, 0.0004, 0.004) }); // 걸이 스프링이 올라옴
    return 0.35;
  }
  s_handle(t, o) { // 잠긴 문손잡이를 두 번 돌림: 레버 '착' → 걸쇠가 받침쇠에 걸려 덜컥 + 문짝 흔들림 → 레버 복귀 '틱' (pos)
    const d = this._dest(o, this.at.door, 0.25, LV.handle), n = o.count ?? 2;
    let tt = t;
    for (let i = 0; i < n; i++) {
      const v = (i === 0 ? 0.85 : 1) * rnd(0.95, 1.05);
      this._noise(d, tt, 0.012, { f: [{ type: 'bandpass', f: 2400, q: 6 }], env: perc(0.3 * v, 0.0006, 0.01) });
      const tb = tt + rnd(0.05, 0.07); // 걸쇠가 막힘
      this._noise(d, tb, 0.03, { f: [{ type: 'bandpass', f: 1650, q: 5 }], env: perc(0.5 * v, 0.0008, 0.028) });
      this._noise(d, tb + 0.006, 0.04, { f: [{ type: 'bandpass', f: 1050, q: 4 }], env: perc(0.3 * v, 0.0008, 0.035) });
      this._osc(d, tb, 0.07, { f: 230, f2: 140, env: perc(0.2 * v, 0.001, 0.06) });
      this._noise(d, tb, 0.14, { buf: 'brown', f: [{ type: 'lowpass', f: 520 }], env: [[0, 0], [0.01, 0.3 * v], [0.14, 1e-4, 'e']] }); // 문짝이 틀 안에서 흔들림
      this._osc(d, tb + 0.004, 0.12, { f: 88, f2: 56, env: perc(0.3 * v, 0.002, 0.11) });
      this._noise(d, tb + rnd(0.15, 0.2), 0.008, { f: [{ type: 'bandpass', f: 3100, q: 7 }], env: perc(0.18 * v, 0.0005, 0.006) }); // 레버 복귀
      tt += rnd(0.42, 0.5);
    }
    return tt - t + 0.3;
  }
  s_warn(t, o) { // (추가) 경고 저음 스웰 {dur=1.5}
    const dur = o.dur ?? 1.5, d = this._dest(o, null, 0.1, LV.warn);
    this._osc(d, t, dur + 0.3, { f: 41, f2: 37, env: [[0, 0], [dur, 0.3], [dur + 0.3, 0]] });
    this._osc(d, t, dur + 0.3, { type: 'triangle', f: 82, f2: 76, env: [[0, 0], [dur, 0.08], [dur + 0.3, 0]] });
    this._noise(d, t, dur + 0.3, { buf: 'brown', f: [{ type: 'lowpass', f: 140 }], env: [[0, 0], [dur, 0.22], [dur + 0.3, 0]] });
    return dur + 0.4;
  }
  // 1장 마지막 소리: 막차가 끊긴 역의 빈 승강장(아래층, 멀리)으로 와서는 안 되는 열차가 들어온다. 역무실에서 듣는다.
  // 실제 열차 도착 구조(접근 → 제동 → 정차 → 문)를 따르되 안내 방송·노선 멜로디는 없음. 타임라인은 위 TRAIN.
  // 경로 셋: 벽·바닥 너머(24dB/oct 450Hz 저역 통과) / 계단통으로 새어 오르는 높은 소리(대부분 먼 리버브) /
  // 건물을 타고 오는 서브 저역(방향 없음). 방향은 HRTF(거리 감쇠 끔, 크기는 직접 그림): pos가 없으면
  // 동쪽 터널 → 승강장 정차 위치(아래층)로 움직이고, pos가 있으면 그 자리에 고정.
  // { away:true }: 거꾸로 — 서 있던 열차가 떠나 멀어짐(2장 조기 엔딩). 아래 _trainAway.
  // 자리 표에 train이 없으면(2장) pos를 주면 거기, 아니면 위치 없이(정면) 남.
  s_trainFar(t, o) {
    if (o.away) return this._trainAway(t, o);
    const c = this.ctx, T = TRAIN, k = (o.volume ?? 1) * LV.train, tS = t + T.stop, END = T.stop + 0.7;
    if (!this.farIR) this.farIR = makeFarIR(c, 3.6);
    const m = gn(c, k); m.connect(this.sfx); this._gs.push(m);
    const tp = this.at.train, fixed = o.pos != null, p1 = fixed ? xyz(o.pos) : tp ? tp.to : null, p0 = fixed ? p1 : tp ? tp.from : null;
    let pn = m;
    if (p1) { pn = this._panner(p1, 1); pn.rolloffFactor = 0; pn.connect(m); }
    if (!fixed && p0 && pn.positionX) { pn.positionX.setValueAtTime(p0.x, t); pn.positionX.linearRampToValueAtTime(p1.x, tS); }
    // 먼 승강장 리버브 → fx.gate (게임오버 때 꼬리가 되살아나지 않게)
    const conv = c.createConvolver(); conv.buffer = this.farIR;
    const rl = biq(c, 'lowpass', 2000, 0.5), rg = gn(c, k * 0.8); conv.connect(rl); rl.connect(rg); rg.connect(this.fx.gate); this._gs.push(rg);
    // 벽·바닥 너머
    const wall = biq(c, 'lowpass', 450, 0.6), w2 = biq(c, 'lowpass', 450, 0.6), ws = gn(c, 0.3);
    wall.connect(w2); w2.connect(pn); w2.connect(ws); ws.connect(conv);
    // 계단통으로 새어 오름
    const leak = biq(c, 'highpass', 220, 0.6), l2 = biq(c, 'lowpass', 4200, 0.5), ld = gn(c, 0.4);
    leak.connect(l2); l2.connect(ld); ld.connect(pn); l2.connect(conv);
    // 건물을 타고 오는 서브(방향 없음)
    const sub = biq(c, 'lowpass', 70, 0.7), sh = biq(c, 'highpass', 24, 0.7); sub.connect(sh); sh.connect(m);

    // 1) 터널 굉음: 브라운(몸통) + 핑크 대역(으르렁) — 가까워질수록 밝아지고, 제동하며 다시 어두워짐.
    //    바퀴 회전 맥동(5.6Hz → 0.6Hz, 속도를 따라 느려짐) + 느린 터널 난류
    const amp = gn(c, 0.82); amp.connect(wall);
    const wob = c.createOscillator(); wob.frequency.setValueAtTime(5.6, t); wob.frequency.setValueAtTime(5.6, t + T.joints);
    wob.frequency.exponentialRampToValueAtTime(0.6, tS); const wd = gn(c, 0.1); wob.connect(wd); wd.connect(amp.gain);
    wob.start(t); wob.stop(t + END); this._reg(wob);
    this._lfo(0.29, 0.07, amp.gain, t, t + END);
    const RUM = [[0, 0], ...TRAIN_DB.map(([x, d], i) => [x, 10 ** (d / 20), i ? 'e' : undefined]), [6.95, 0.62], [T.stop, 0.16, 'e'], [T.stop + 0.5, 0.002, 'e'], [END, 0]];
    const layer = (buf, type, fs, q, env, dest) => {
      const s = this._loopSrc(buf, t, t + END + 0.05), f = biq(c, type, fs[0][1], q), g = gn(c, 0);
      this._env(f.frequency, t, fs); this._env(g.gain, t, env); s.connect(f); f.connect(g); g.connect(dest);
    };
    layer('brown', 'lowpass', [[0, 90], [6.3, 290, 'e'], [T.stop, 110, 'e']], 0.6, scl(RUM, 1.0), amp);
    layer('pink', 'bandpass', [[0, 140], [6.3, 220, 'e'], [T.stop, 110, 'e']], 0.9, scl(RUM, 0.45), amp);
    layer('brown', 'lowpass', [[0, 60], [6.3, 90, 'e'], [T.stop, 50, 'e']], 0.7,
      [[0, 0], [0.2, 0.01], [2.6, 0.08, 'e'], [4.8, 0.35, 'e'], [6.4, 1, 'e'], [7.05, 0.6], [T.stop + 0.1, 0.1, 'e'], [T.stop + 0.6, 0.002, 'e'], [END, 0]], sub);
    // 2) 열차풍: 터널에서 밀려 계단통으로 올라오는 바람 '후우우'
    const WIND = [[0, 0], [0.6, 0.008], [3.0, 0.1, 'e'], [5.3, 0.42, 'e'], [6.7, 0.3], [T.stop + 0.4, 0.004, 'e'], [END, 0]];
    layer('pink', 'bandpass', [[0, 300], [5.3, 600, 'e'], [T.stop, 380, 'e']], 0.7, WIND, wall);
    layer('pink', 'bandpass', [[0, 700], [5.3, 1400, 'e'], [T.stop, 800, 'e']], 0.6, scl(WIND, 0.22), leak);
    // 3) 레일 이음매 '따-닥 따-닥': 대차 두 개씩 묶여 지나가고, 감속하며 묶음 사이가 벌어짐
    for (const h of trainHits()) {
      const th = t + h.t, a = h.a;
      this._osc(wall, th, 0.2, { f: 74 * rnd(0.95, 1.05), f2: 44, env: perc(1.4 * a, 0.003, 0.18) });            // 바닥으로 오는 '쿵'
      this._noise(wall, th, 0.09, { f: [{ type: 'bandpass', f: rnd(170, 210), q: 1.0 }], env: perc(12 * a, 0.0015, 0.08) }); // 차축 '덜'
      this._noise(wall, th + 0.002, 0.04, { f: [{ type: 'bandpass', f: rnd(380, 460), q: 1.8 }], env: perc(12 * a, 0.0008, 0.035) }); // '컹'(벽을 지나는 가운데 대역)
      this._noise(wall, th + 0.004, 0.05, { f: [{ type: 'bandpass', f: rnd(900, 1300), q: 2.5 }], env: perc(6 * a, 0.001, 0.045) });
      this._noise(leak, th + 0.004, 0.05, { f: [{ type: 'bandpass', f: rnd(1500, 2200), q: 3 }], env: perc(0.3 * a, 0.001, 0.04) }); // 레일 쇳소리 조금
    }
    // 4) 견인 전동기: 감속하며 내려가는 낮은 '우웅' (벽이 고역을 깎아 내려올수록 또렷해짐)
    const mt = t + 3.0, md = T.stop - 3.0;
    this._osc(wall, mt, md, { type: 'sawtooth', f: 330, f2: 60, lp: 800, env: [[0, 0], [1.2, 0.05], [md - 0.9, 0.04], [md, 0]] });
    // 5) 먼 제동 쇳소리: 높고 가는 사인(3.1kHz, 불규칙하게 떨림) + 비조화 배음, 정차 직전에 살짝 치솟고 끊김. 아주 작게
    const sq0 = t + T.squeal, sqd = T.stop + 0.05 - T.squeal;
    for (const [f, lv, r1, r2] of [[3120, 1, 5.7, 1.35], [4650, 0.35, 7.1, 0.9]]) {
      const so = c.createOscillator(), sg = gn(c, 0);
      so.frequency.setValueAtTime(f, sq0); so.frequency.linearRampToValueAtTime(f * 0.985, sq0 + sqd - 0.35); so.frequency.linearRampToValueAtTime(f * 1.09, sq0 + sqd);
      this._lfo(r1, f * 0.004, so.frequency, sq0, sq0 + sqd + 0.05); this._lfo(r2, f * 0.009, so.frequency, sq0, sq0 + sqd + 0.05);
      this._env(sg.gain, sq0, scl([[0, 0], [0.6, 0.02], [1.3, 0.011], [2.0, 0.024], [2.45, 0.018], [sqd - 0.12, 0.036], [sqd, 0]], lv));
      so.connect(sg); sg.connect(leak); so.start(sq0); so.stop(sq0 + sqd + 0.05); this._reg(so);
    }
    // 6) 정차: 차체가 멎는 '쿵' + 연결기 덜컥 두 번
    this._osc(wall, tS, 0.4, { f: 56, f2: 33, env: perc(0.55, 0.005, 0.38) });
    this._noise(wall, tS, 0.3, { buf: 'brown', f: [{ type: 'lowpass', f: 260 }], env: perc(1.0, 0.004, 0.28) });
    for (const [dt, f, v] of [[0.09, 720, 0.7], [0.25, 640, 0.35]]) {
      this._noise(wall, tS + dt, 0.14, { f: [{ type: 'bandpass', f, q: 5 }], env: perc(v, 0.001, 0.13) });
      this._noise(leak, tS + dt, 0.1, { f: [{ type: 'bandpass', f: f * 2.3, q: 6 }], env: perc(v * 0.08, 0.001, 0.09) });
    }
    // 7) 공기 빠지는 '치익' (+ 짧게 한 번 더)
    const ta = t + T.air;
    this._noise(leak, ta, 1.15, { f: [{ type: 'highpass', f: 2000 }, { type: 'bandpass', f: 4300, q: 0.5 }], env: [[0, 0], [0.012, 0.9], [0.14, 0.68], [1.15, 1e-4, 'e']] });
    this._noise(wall, ta, 0.9, { buf: 'pink', f: [{ type: 'bandpass', f: 900, q: 0.7 }], env: [[0, 0], [0.02, 0.25], [0.9, 1e-4, 'e']] });
    this._noise(leak, ta + 0.62, 0.32, { f: [{ type: 'highpass', f: 2000 }, { type: 'bandpass', f: 3900, q: 0.6 }], env: [[0, 0], [0.008, 0.38], [0.32, 1e-4, 'e']] });
    // 8) 출입문이 열림(여러 문짝이 한꺼번에 미끄러져 '쿠웅') + 두 음 차임(작은 차내 스피커 대역)
    const td = t + T.door;
    this._noise(wall, td, 0.5, { buf: 'pink', f: [{ type: 'bandpass', f: 520, f2: 300, q: 0.9 }], env: [[0, 0], [0.25, 0.25], [0.5, 1e-4, 'e']] });
    for (const [dt, v] of [[0.47, 0.4], [0.5, 0.3], [0.56, 0.2]]) {
      this._osc(wall, td + dt, 0.14, { f: 96 * rnd(0.95, 1.05), f2: 58, env: perc(v, 0.002, 0.12) });
      this._noise(wall, td + dt, 0.06, { f: [{ type: 'bandpass', f: 380, q: 2 }], env: perc(v * 1.2, 0.001, 0.05) });
    }
    const spk = biq(c, 'highpass', 450, 0.7), spl = biq(c, 'lowpass', 3600, 0.7); spk.connect(spl); spl.connect(leak);
    TRAIN_CHIME.forEach((f, i) => {
      const tt = t + T.chime + i * T.chimeGap, len = i ? 1.9 : 1.2;
      this._osc(spk, tt, len, { f, env: [[0, 0], [0.006, 0.2], [len, 1e-4, 'e']] });
      this._osc(spk, tt, len * 0.6, { f: f * 2.003, env: [[0, 0], [0.004, 0.05], [len * 0.6, 1e-4, 'e']] });
      this._osc(spk, tt, 0.3, { f: f * 3.98, env: [[0, 0], [0.003, 0.017], [0.3, 1e-4, 'e']] });
    });
    // 9) 그 뒤는 정적: 공회전·환기 소리 없이 리버브 꼬리만 꺼짐
    return T.end;
  }
  s_clunk(t, o) { this._clunk(this._dest(o, null, 0, LV.clunk), t, 1); return 0.8; }
  _clunk(dest, t, k = AMB.esc) { // 먼 에스컬레이터 '덜-컥': 저역 쿵 두 번 + 쇠 덜컹, 어둡게 + 리버브 많이
    const c = this.ctx, pan = c.createStereoPanner(), lp = biq(c, 'lowpass', 1600, 0.7), s = gn(c, k), rs = gn(c, 0.7 * k);
    pan.pan.value = rnd(-0.8, 0.8); s.connect(lp); lp.connect(pan); pan.connect(dest); s.connect(rs); rs.connect(this.revIn);
    this._osc(s, t, 0.25, { f: 68, f2: 42, env: perc(0.5, 0.003, 0.22) });
    this._noise(s, t, 0.06, { f: [{ type: 'bandpass', f: 1100, q: 6 }], env: perc(0.3, 0.001, 0.05) });
    const t2 = t + rnd(0.09, 0.16);
    this._noise(s, t2, 0.12, { f: [{ type: 'bandpass', f: 1500, q: 8 }], env: perc(0.4, 0.001, 0.1) });
    this._noise(s, t2, 0.04, { f: [{ type: 'bandpass', f: 700, q: 3 }], env: perc(0.3, 0.001, 0.035) });
    this._osc(s, t2, 0.2, { f: 55, f2: 40, env: perc(0.4, 0.002, 0.18) });
    this._osc(s, t2, 0.5, { type: 'triangle', f: 1318 * rnd(0.97, 1.03), env: perc(0.015, 0.001, 0.45) });
  }

  // ════ 2장 「회송」: 열차 안 소리 ════════════════════════════════════════════════
  // 객실 울림: 열차 안에서 나는 2장 소리(문·차임·방송·열차 루프)만 보냄. fx.gate로 나가 게임오버 때 함께 끊김(그 뒤 처음 쓸 때 다시 만듦)
  _car() {
    if (this.carFx && this.carFx.gate === this.fx.gate) return this.carFx.inp;
    const c = this.ctx; if (!this.carIR) this.carIR = makeCarIR(c, 0.8);
    const inp = gn(c, 1), conv = c.createConvolver(), g = gn(c, CAR_REV); conv.buffer = this.carIR;
    inp.connect(conv); conv.connect(g); g.connect(this.fx.gate);
    this.carFx = { gate: this.fx.gate, inp };
    return inp;
  }
  // 2장 소리의 출구: _dest + 객실 울림 송신(car). pos가 없고 기본 자리도 없으면 noPos배(객실 어딘가)
  _cdest(o, def, k, car = 0.3, noPos = 1, x = {}) {
    const p = o.pos === undefined ? def : o.pos, d = this._dest(o, def, 0, k * (p == null ? noPos : 1), this.sfx, x);
    if (car > 0) { const s = gn(this.ctx, car); d.connect(s); s.connect(this._car()); }
    return d;
  }
  _air(d, t, dur, v, f = 4200) { // 공기 '치익': 문 엔진 밸브가 열리며 터지는 쉬익 + 아래 몸통
    this._noise(d, t, dur, { f: [{ type: 'highpass', f: 1800 }, { type: 'bandpass', f, q: 0.6 }], env: [[0, 0], [0.008, v], [dur * 0.3, v * 0.55], [dur, 1e-4, 'e']] });
    this._noise(d, t, dur * 0.7, { buf: 'pink', f: [{ type: 'bandpass', f: 900, q: 0.8 }], env: [[0, 0], [0.012, v * 0.4], [dur * 0.7, 1e-4, 'e']] });
  }
  _slide(d, t, dur, v) { // 문짝 두 장이 레일을 미끄러짐: 낮은 굴림 + 롤러 + 유리 떨림
    this._noise(d, t, dur, { buf: 'brown', f: [{ type: 'lowpass', f: 420 }], env: [[0, 0], [dur * 0.3, v], [dur * 0.8, v * 0.8], [dur, 0]] });
    this._noise(d, t, dur, { f: [{ type: 'bandpass', f: 230, q: 1.4 }], env: [[0, 0], [dur * 0.3, v * 0.22], [dur, 0]] });
    this._noise(d, t + dur * 0.15, dur * 0.7, { f: [{ type: 'bandpass', f: 1300, q: 2.5 }], env: [[0, 0], [0.05, v * 0.05], [dur * 0.7, 0]] });
  }
  _thunk(d, t, v, f = 86, metal = 1) { // 문짝이 끝에 닿음 '덜컹': 낮은 쿵 + 철판 몸통 + 쇳소리 조금 + 되튐
    this._osc(d, t, 0.2, { f, f2: f * 0.6, env: perc(0.5 * v, 0.002, 0.18) });
    this._noise(d, t, 0.09, { f: [{ type: 'bandpass', f: 360, q: 1.8 }], env: perc(0.55 * v, 0.001, 0.08) });
    this._noise(d, t + 0.003, 0.06, { f: [{ type: 'bandpass', f: 1250, q: 3 }], env: perc(0.18 * v * metal, 0.001, 0.05) });
    this._noise(d, t + 0.05, 0.05, { f: [{ type: 'bandpass', f: 520, q: 2.5 }], env: perc(0.22 * v, 0.001, 0.045) });
  }
  // 출입문은 한쪽 면 문이 한꺼번에 움직임: pos(가까운 문) 하나 + 다른 문들(조금씩 어긋나게, 어둡게, 객실 울림 많이)
  _doors(o, k, draw) {
    const d = this._cdest(o, this.at.trainDoor, k, 0.25, DOOR_NOPOS);
    draw(d, 0, 1);
    if (o.all === false) return;
    const c = this.ctx, far = gn(c, k * (o.volume ?? 1) * 0.3), lp = biq(c, 'lowpass', 1300, 0.6), s = gn(c, 0.9);
    far.connect(lp); lp.connect(this.sfx); far.connect(s); s.connect(this._car()); if (this._gs) this._gs.push(far);
    draw(far, rnd(0.018, 0.04), 0.9); draw(far, rnd(0.05, 0.09), 0.7);
  }
  s_doorOpen(t, o) { // 열림: 공기 '치익' → 문짝이 0.8초 미끄러짐 → 끝에 '덜컹'
    this._doors(o, LV2.doorOpen, (d, dt, v) => {
      const tt = t + dt; this._air(d, tt, 0.42, 0.28 * v); this._slide(d, tt + 0.06, 0.74, 0.16 * v); this._thunk(d, tt + 0.8, 0.9 * v, 92);
    });
    return 1.3;
  }
  s_doorClose(t, o) { // 닫힘: 길게 '치이익' → 미끄러짐 → 고무 날끼리 '쿵' → 잠김 철컥
    this._doors(o, LV2.doorClose, (d, dt, v) => {
      const tt = t + dt; this._air(d, tt, 0.55, 0.26 * v, 3600); this._slide(d, tt + 0.06, 0.74, 0.17 * v);
      this._thunk(d, tt + 0.8, 1.0 * v, 72, 0.4); this._thunk(d, tt + 0.83, 0.4 * v, 80, 0.3); this._latch(d, tt + 0.9, 0.45 * v);
    });
    return 1.4;
  }
  s_doorBounce(t, o) { // 튕김: 닫히다 문간의 무언가에 '퉁'(고무 날이 막힘) → 잠깐 멎음 → '칙' 하고 다시 열림 → 끝 '덜컹'
    this._doors(o, LV2.doorBounce, (d, dt, v) => {
      const tt = t + dt;
      this._slide(d, tt, 0.42, 0.17 * v);
      this._osc(d, tt + 0.42, 0.22, { f: 112, f2: 70, env: perc(0.5 * v, 0.002, 0.2) });          // '퉁': 속 빈 문짝 몸통
      this._noise(d, tt + 0.42, 0.14, { f: [{ type: 'bandpass', f: 240, q: 3 }], env: perc(0.7 * v, 0.001, 0.13) });
      this._noise(d, tt + 0.425, 0.05, { f: [{ type: 'bandpass', f: 900, q: 2 }], env: perc(0.12 * v, 0.001, 0.045) });
      this._air(d, tt + 0.66, 0.3, 0.26 * v, 4600); this._slide(d, tt + 0.7, 0.55, 0.15 * v); this._thunk(d, tt + 1.25, 0.8 * v, 92);
    });
    return 1.8;
  }
  s_doorChime(t, o) { // 출입문 차임 두 음(작은 문 위 스피커): 솔-레, 위반 1+면 레가 도#으로
    const c = this.ctx, d = this._cdest(o, null, LV2.doorChime, 0.4);
    const hp = biq(c, 'highpass', 220, 0.7), lp = biq(c, 'lowpass', 3600, 0.7), pk = biq(c, 'peaking', 900, 1.2, 3); hp.connect(lp); lp.connect(pk); pk.connect(d);
    const notes = DOOR_CHIME.slice(); if (this.viol >= 1) notes[1] = DOOR_CHIME_SHARP;
    notes.forEach((f, i) => {
      const tt = t + i * DOOR_GAP, len = i ? 1.5 : 1.0;
      this._osc(hp, tt, len, { f, env: [[0, 0], [0.006, 0.2], [len, 1e-4, 'e']] });
      this._osc(hp, tt, len * 0.7, { f: f * 2, env: [[0, 0], [0.005, 0.1], [len * 0.7, 1e-4, 'e']] });
      this._osc(hp, tt, len * 0.4, { f: f * 3, env: [[0, 0], [0.004, 0.035], [len * 0.4, 1e-4, 'e']] });
      this._osc(hp, tt, 0.25, { f: f * 4.02, env: [[0, 0], [0.003, 0.012], [0.25, 1e-4, 'e']] });
    });
    return DOOR_GAP + 1.5 + 0.4;
  }
  // 방송 차임: 1장 차임 앞 세 음을 늘어진 테이프로(0.9배, 흔들림 ±18센트) + 테이프 히스, 천장 스피커 대역 + 객실 울림.
  // { clean:true } = 손님 방송 앞: 테이프가 아니라 지나치게 깨끗하게(제 빠르기, 흔들림·히스 없음, 마르게)
  s_paChime(t, o) {
    const c = this.ctx, clean = !!o.clean, k = clean ? 1 : PA_TAPE, gap = CHIME_GAP / k;
    const d = this._cdest(o, null, LV2.paChime, clean ? 0.08 : 0.5);
    const hp = biq(c, 'highpass', 330, 0.7), lp = biq(c, 'lowpass', 3400, 0.7); hp.connect(lp); lp.connect(d);
    const notes = CHIME.slice(0, 3); if (this.viol >= 1) notes[1] = CHIME_SHARP;
    const end = t + 2 * gap + 2.6, wv = clean ? null : gn(c, 1); // wv: 흔들림(센트) 버스 — 느린 wow ±18 + 빠른 flutter ±4, 모든 음의 detune으로
    if (wv) for (const [f, dep] of [[0.62, 18], [5.3, 4]]) { const lo = c.createOscillator(), lg = gn(c, dep); lo.frequency.value = f; lo.connect(lg); lg.connect(wv); lo.start(t); lo.stop(end); this._reg(lo); }
    notes.forEach((f0, i) => {
      const f = f0 * k, tt = t + i * gap, len = (i === 2 ? 2.4 : 1.7) / k;
      for (const [r, v, l, type] of [[1, 0.2, 1, 'sine'], [1, 0.06, 0.8, 'triangle'], [2, 0.045, 0.45, 'sine'], [3.01, 0.018, 0.2, 'sine']]) {
        const s = c.createOscillator(), g = gn(c, 0); s.type = type; s.frequency.value = f * r;
        if (wv) wv.connect(s.detune);
        this._env(g.gain, tt, [[0, 0], [0.012, v], [len * l, 1e-4, 'e']]);
        s.connect(g); g.connect(hp); s.start(tt); s.stop(tt + len * l + 0.05); this._reg(s);
      }
    });
    if (!clean) this._noise(hp, t, end - t, { buf: 'pink', rate: 1, f: [{ type: 'highpass', f: 1200 }], env: [[0, 0], [0.05, PA.hiss * 0.5], [end - t - 0.3, PA.hiss * 0.5], [end - t, 0]] });
    return end - t + 0.3;
  }
  // 연결문(미닫이): 손잡이 딸깍 → '드르륵' → 끝 덜컹. 열 때는 연결 통로 바람·바퀴 소리가 확 들어왔다 줄어듦(달리는 중일수록 큼).
  // { close:true } = 닫힘: '드르륵' → 들어오던 통로 소리가 문이 닫히며 끊김 → 걸쇠 철컥
  s_gangway(t, o) {
    const c = this.ctx, d = this._cdest(o, null, LV2.gangway, 0.3, DOOR_NOPOS), close = !!o.close;
    const v = this.tr ? this.tr.v : +(o.speed ?? 0) || 0, u = clamp(v / 12, 0, 1.3), w = 0.65 + 0.35 * u;
    if (!close) this._latch(d, t, 0.7);
    // 드르륵: 롤러가 레일 이음을 타는 거친 진폭(약 70번/초 계단) + 문짝 무게
    const rd = 0.58, rg = gn(c, 0), curve = new Float32Array(40);
    for (let i = 0; i < curve.length; i++) curve[i] = (i % 2 ? rnd(0.15, 0.4) : rnd(0.7, 1)) * Math.sin(Math.PI * (i + 0.5) / curve.length);
    rg.gain.setValueCurveAtTime(curve, t + 0.05, rd); rg.connect(d);
    this._noise(rg, t + 0.05, rd, { f: [{ type: 'bandpass', f: 650, q: 1.2 }], env: [[0, 0.16], [rd, 0.16]] });
    this._noise(d, t + 0.05, rd, { buf: 'brown', f: [{ type: 'lowpass', f: 320 }], env: [[0, 0], [0.15, 0.14], [rd, 0]] });
    this._thunk(d, t + 0.64, 0.6, 96, 0.8);
    if (close) { // 문틈으로 들어오던 소리가 좁아지며 끊김 + 걸쇠
      const env = (a) => [[0, a], [0.5, a * 0.6], [0.6, 1e-4, 'e']];
      this._noise(d, t, 0.6, { buf: 'pink', f: [{ type: 'bandpass', f: 420, f2: 700, q: 0.7 }], env: env(0.12 * w) });
      this._noise(d, t, 0.6, { buf: 'brown', f: [{ type: 'lowpass', f: 160 }], env: env(0.16 * w) });
      this._latch(d, t + 0.68, 0.8);
      return 1.1;
    }
    // 통로 바람: 0.15초에 확 → 2.5초에 걸쳐 가라앉음
    const env = (a) => [[0, 0], [0.4, a], [0.9, a * 0.6], [2.6, 1e-4, 'e']];
    this._noise(d, t + 0.12, 2.6, { buf: 'pink', f: [{ type: 'bandpass', f: 420, q: 0.7 }], env: env(0.32 * w) });
    this._noise(d, t + 0.12, 2.6, { buf: 'brown', f: [{ type: 'lowpass', f: 160 }], env: env(0.4 * w) });
    this._noise(d, t + 0.12, 2.2, { buf: 'pink', f: [{ type: 'bandpass', f: 1400, q: 0.6 }], env: env(0.08 * w * u) });
    return 2.9;
  }
  // 제동: 걸리는 '슉'과 연결기가 몰리는 '덜컹' → 음높이 없는 쇳소리 잡음(제륜자 긁힘, 2~5kHz 대역 셋 + 거친 떨림)이 서서히 커짐
  // → 멈추며 '덜컹'(차체가 앞뒤로 흔들림) → 공기 '치익'.
  // { dur } = 멈출 때까지 초(기본 4). dur 없이 부르고 열차 소리(train)가 달리는 중이면 그 속도를 따라감: 느려질수록 긁힘이 커지고,
  // 열차 소리의 속도가 0이 되는 순간 멈춤 '덜컹'(game이 감속 곡선을 따로 알려 줄 필요 없음). 다시 가속하면 긁힘만 사라짐
  s_brake(t, o) {
    const c = this.ctx, R = this.tr, dyn = o.dur == null && !!R && R.v > 0.5;
    const dur = dyn ? clamp(R.v / 1.0, 1.5, 16) : clamp(+(o.dur ?? 4) || 4, 1, 15), d = this._cdest(o, null, LV2.brake, 0.3);
    this._noise(d, t, 0.35, { buf: 'pink', f: [{ type: 'bandpass', f: 1100, q: 0.7 }], env: [[0, 0], [0.03, 0.22], [0.35, 1e-4, 'e']] });
    this._thunk(d, t + 0.05, 0.75, 70, 0.6); this._thunk(d, t + 0.21, 0.45, 76, 0.5);
    const gg = gn(c, 1), rough = gn(c, 0.75); gg.connect(d); rough.connect(gg);
    const maxD = dyn ? 18 : dur; this._lfo(13, 0.25, rough.gain, t, t + maxD + 0.1); this._lfo(5.1, 0.12, rough.gain, t, t + maxD + 0.1);
    const ge = dyn ? (a) => [[0, 0], [0.6, a * 0.5], [maxD - 0.1, a * 0.5], [maxD, 0]]  // 크기는 아래 pump가 gg로 속도에 맞춤
      : (a) => [[0, 0], [0.6, a * 0.5], [Math.max(0.7, dur * 0.7), a * 0.65], [Math.max(0.8, dur - 0.5), a], [dur - 0.04, a * 1.1], [dur, 0]];
    for (const [f, q, a] of [[2100, 2.2, 0.11], [3300, 2.4, 0.08], [5200, 2.0, 0.05]]) this._noise(rough, t + 0.15, maxD - 0.15, { f: [{ type: 'bandpass', f, q }], env: ge(a) });
    this._noise(rough, t + 0.15, maxD - 0.15, { buf: 'brown', f: [{ type: 'bandpass', f: 380, q: 1 }], env: ge(0.3) });
    if (dyn) {
      if (R.brake) this._brakeEnd(R.brake, t, false); // 앞 제동은 조용히 넘김
      R.brake = { d, gg, v0: R.v, t0: t, lt: t, last: 1, srcs: this._col ? this._col.slice() : [] };
      return dur + 1.1;
    }
    this._brakeStop(d, t + dur);
    return dur + 1.1;
  }
  _brakeStop(d, ts) { // 멈춤: 차체가 앞으로 쏠렸다 되돌아오는 '덜컹' 둘 + 공기 '치익'
    this._thunk(d, ts, 1.0, 62, 0.7); this._thunk(d, ts + 0.22, 0.45, 70, 0.5);
    this._air(d, ts + 0.35, 0.6, 0.2, 3800);
  }
  _brakeEnd(B, ts, stopped) { // (열차 소리 속도를 따르는 제동) 긁힘을 끊고, 멈췄으면 멈춤 소리
    const p = B.gg.gain; hold(p, ts); p.linearRampToValueAtTime(0, ts + (stopped ? 0.05 : 0.6));
    for (const s of B.srcs) { try { s.stop(ts + 0.7); } catch (e) { /* 이미 멈춤 */ } }
    if (stopped) { const prev = this._col; this._col = null; this._brakeStop(B.d, ts); this._col = prev; B.stopAt = ts; this.lastBrakeStop = ts; }
  }
  s_phoneBuzz(t, o) { // 폴더폰 진동 두 번: 모터 '웅'(150Hz) + 바닥에 닿아 떨리는 '드르르'
    const c = this.ctx, d = this._cdest(o, this.at.phone, LV2.phoneBuzz, 0.1);
    for (const t0 of [t, t + 0.72]) {
      const len = 0.42, env = [[0, 0], [0.02, 1], [len - 0.03, 1], [len, 0]];
      this._osc(d, t0, len, { type: 'sawtooth', f: 148, lp: 600, env: scl(env, 0.1) });
      const am = gn(c, 0.5), mo = c.createOscillator(); mo.type = 'square'; mo.frequency.value = 148; const md = gn(c, 0.5); mo.connect(md); md.connect(am.gain);
      mo.start(t0); mo.stop(t0 + len + 0.05); this._reg(mo); am.connect(d);
      this._noise(am, t0, len, { f: [{ type: 'bandpass', f: 1700, q: 1.1 }], env: scl(env, 0.12) });
      this._noise(d, t0, len, { f: [{ type: 'bandpass', f: 320, q: 2 }], env: scl(env, 0.06) });
    }
    return 1.3;
  }
  s_glare(t, o) { // 창 섬광: 아주 짧은 '쉬익'(밝은 쪽에서 내려감)
    const d = this._cdest(o, null, LV2.glare, 0.25);
    this._noise(d, t, 0.24, { f: [{ type: 'highpass', f: 2200 }, { type: 'bandpass', f: 5200, f2: 2600, q: 0.8 }], env: [[0, 0], [0.015, 0.5], [0.06, 0.32], [0.24, 1e-4, 'e']] });
    this._noise(d, t, 0.16, { buf: 'pink', f: [{ type: 'bandpass', f: 1200, q: 0.7 }], env: [[0, 0], [0.02, 0.1], [0.16, 1e-4, 'e']] });
    return 0.35;
  }
  s_fog(t, o) { // 수칙 2 경고: 유리에 김이 서리는 '사아' 0.4초 (차오르다 멎음)
    const d = this._cdest(o, null, LV2.fog, 0.2);
    this._noise(d, t, 0.4, { buf: 'pink', f: [{ type: 'bandpass', f: 3800, f2: 2700, q: 0.7 }], env: [[0, 0], [0.14, 0.3], [0.3, 0.24], [0.4, 0]] });
    this._noise(d, t + 0.05, 0.33, { f: [{ type: 'highpass', f: 6500 }], env: [[0, 0], [0.12, 0.05], [0.33, 0]] });
    return 0.5;
  }
  s_cushion(t, o) { // 수칙 1 경고: 빈자리 방석이 꺼지는 '푹'(천 사이로 빠지는 공기 + 낮은 눌림 + 스프링 작게)
    const d = this._cdest(o, null, LV2.cushion, 0.2, 1, { ref: REF.cushion });
    this._noise(d, t, 0.36, { buf: 'brown', f: [{ type: 'lowpass', f: 600 }], env: [[0, 0], [0.02, 0.5], [0.36, 1e-4, 'e']] });
    this._noise(d, t, 0.3, { buf: 'pink', f: [{ type: 'bandpass', f: 420, q: 0.9 }], env: perc(0.3, 0.012, 0.28) });
    this._osc(d, t, 0.15, { f: 78, f2: 46, env: perc(0.35, 0.003, 0.14) });
    for (const dt of [0.06, 0.15]) this._noise(d, t + dt, 0.03, { f: [{ type: 'bandpass', f: rnd(1700, 2100), q: 6 }], env: perc(0.04, 0.001, 0.025) });
    return 0.6;
  }

  // trainFar { away }: 서 있던 열차가 떠남. 경로는 trainFar와 같되 '벽 너머' 필터가 가까울 땐 열렸다 멀어질수록 닫힘(터널로 들어감).
  // 자리: pos 고정 / { from, to } 이동 / 자리 표 train이 있으면 to → from(거꾸로) / 없으면 정면. { doors:true }면 차임 + 문 닫힘을 앞에
  _trainAway(t0, o) {
    const c = this.ctx, A = TRAIN_AWAY, lead = o.doors ? A.doorLead : 0, t = t0 + lead, k = (o.volume ?? 1) * LV2.trainAway, END = A.end;
    if (!this.farIR) this.farIR = makeFarIR(c, 3.6);
    const m = gn(c, k); m.connect(this.sfx); this._gs.push(m);
    const tp = this.at.train; let p0 = null, p1 = null;
    if (o.pos != null) p0 = p1 = xyz(o.pos); else if (o.from && o.to) { p0 = xyz(o.from); p1 = xyz(o.to); } else if (tp) { p0 = tp.to; p1 = tp.from; }
    let pn = m;
    if (p0) {
      pn = this._panner(p0, 1); pn.rolloffFactor = 0; pn.connect(m);
      if (p1 !== p0 && pn.positionX) for (const [ax, P] of [['x', pn.positionX], ['y', pn.positionY], ['z', pn.positionZ]]) { P.setValueAtTime(p0[ax], t + A.start); P.linearRampToValueAtTime(p1[ax], t + A.gone); }
    }
    const conv = c.createConvolver(); conv.buffer = this.farIR;
    const rl = biq(c, 'lowpass', 2000, 0.5), rg = gn(c, k * 0.8); conv.connect(rl); rl.connect(rg); rg.connect(this.fx.gate); this._gs.push(rg);
    const wall = biq(c, 'lowpass', 900, 0.6), w2 = biq(c, 'lowpass', 900, 0.6), ws = gn(c, 0.3);
    for (const f of [wall, w2]) this._env(f.frequency, t, [[0, 800], [A.start, 950], [A.peak, 1700, 'e'], [A.peak + 2.4, 700, 'e'], [END, 260, 'e']]);
    wall.connect(w2); w2.connect(pn); w2.connect(ws); ws.connect(conv);
    const leak = biq(c, 'highpass', 220, 0.6), l2 = biq(c, 'lowpass', 4200, 0.5), ld = gn(c, 0.35); leak.connect(l2); l2.connect(ld); ld.connect(pn); l2.connect(conv);
    const sub = biq(c, 'lowpass', 70, 0.7), sh = biq(c, 'highpass', 24, 0.7); sub.connect(sh); sh.connect(m);
    const dbAt = (x) => { const P = AWAY_DB; if (x <= P[0][0]) return P[0][1]; for (let i = 1; i < P.length; i++) if (x <= P[i][0]) { const [a, y0] = P[i - 1], [b, y1] = P[i]; return y0 + (y1 - y0) * (x - a) / (b - a); } return -60; };
    // (앞) 문 차임 + 문 닫힘
    if (o.doors) {
      const spk = biq(c, 'highpass', 260, 0.7), spl = biq(c, 'lowpass', 3600, 0.7); spk.connect(spl); spl.connect(leak);
      const notes = DOOR_CHIME.slice(); if (this.viol >= 1) notes[1] = DOOR_CHIME_SHARP;
      notes.forEach((f, i) => { const tt = t0 + i * DOOR_GAP, len = i ? 1.4 : 0.9; this._osc(spk, tt, len, { f, env: [[0, 0], [0.006, 0.3], [len, 1e-4, 'e']] }); this._osc(spk, tt, len * 0.6, { f: f * 2, env: [[0, 0], [0.005, 0.15], [len * 0.6, 1e-4, 'e']] }); });
      const tc = t0 + 1.2;
      this._noise(leak, tc, 0.55, { f: [{ type: 'highpass', f: 2000 }, { type: 'bandpass', f: 3800, q: 0.6 }], env: [[0, 0], [0.01, 0.5], [0.55, 1e-4, 'e']] });
      this._noise(wall, tc + 0.05, 0.75, { buf: 'pink', f: [{ type: 'bandpass', f: 420, q: 0.9 }], env: [[0, 0], [0.3, 0.2], [0.75, 0]] });
      for (const [dt, v] of [[0.8, 0.5], [0.83, 0.35], [0.88, 0.25]]) { this._osc(wall, tc + dt, 0.15, { f: 90 * rnd(0.95, 1.05), f2: 55, env: perc(v, 0.002, 0.13) }); this._noise(wall, tc + dt, 0.07, { f: [{ type: 'bandpass', f: 360, q: 2 }], env: perc(v * 1.3, 0.001, 0.06) }); }
    }
    // 1) 제동 풀림 '치익' + 출발 '덜컹'(연결기가 차례로 당겨짐)
    this._noise(leak, t + A.release, 0.9, { f: [{ type: 'highpass', f: 1800 }, { type: 'bandpass', f: 3600, q: 0.5 }], env: [[0, 0], [0.012, 0.7], [0.12, 0.5], [0.9, 1e-4, 'e']] });
    for (const [dt, v] of [[0, 0.6], [0.18, 0.45], [0.33, 0.3]]) {
      this._osc(wall, t + A.start + dt, 0.3, { f: 60, f2: 38, env: perc(v, 0.004, 0.28) });
      this._noise(wall, t + A.start + dt, 0.12, { f: [{ type: 'bandpass', f: 640, q: 4 }], env: perc(v * 0.8, 0.001, 0.11) });
    }
    // 2) 굉음: 출발하며 커져 4.2초에 가장 크고, 터널로 들어가며 어두워지고 작아짐. 바퀴 맥동은 빨라짐
    const amp = gn(c, 0.82); amp.connect(wall);
    const wob = c.createOscillator(); wob.frequency.setValueAtTime(0.5, t + A.start); wob.frequency.linearRampToValueAtTime(5.5, t + END); const wd = gn(c, 0.1); wob.connect(wd); wd.connect(amp.gain);
    wob.start(t); wob.stop(t + END + 0.1); this._reg(wob);
    const RUM = [[0, 0], ...AWAY_DB.map(([x, dbv], i) => [x, 10 ** (dbv / 20), i ? 'e' : undefined]), [END - 0.2, 0.0005, 'e'], [END, 0]];
    const layer = (buf, type, fs, q, env, dest) => {
      const s = this._loopSrc(buf, t, t + END + 0.05), f = biq(c, type, fs[0][1], q), g = gn(c, 0);
      this._env(f.frequency, t, fs); this._env(g.gain, t, env); s.connect(f); f.connect(g); g.connect(dest);
    };
    layer('brown', 'lowpass', [[0, 110], [A.peak, 300, 'e'], [END, 90, 'e']], 0.6, scl(RUM, 1.0), amp);
    layer('pink', 'bandpass', [[0, 130], [A.peak, 230, 'e'], [END, 120, 'e']], 0.9, scl(RUM, 0.45), amp);
    layer('brown', 'lowpass', [[0, 55], [A.peak, 90, 'e'], [END, 45, 'e']], 0.7, scl(RUM, 0.9), sub);
    // 3) 열차풍: 떠나는 열차가 끌고 가는 바람 '후우우'(최대 뒤 조금 늦게)
    const WIND = [[0, 0], [A.start, 0.01], [A.peak, 0.3, 'e'], [A.peak + 1.6, 0.42], [A.gone - 1.5, 0.03, 'e'], [END, 0]];
    layer('pink', 'bandpass', [[0, 300], [A.peak + 1, 600, 'e'], [END, 300, 'e']], 0.7, WIND, wall);
    layer('pink', 'bandpass', [[0, 700], [A.peak + 1, 1400, 'e'], [END, 700, 'e']], 0.6, scl(WIND, 0.2), leak);
    // 4) 견인 전동기: 음높이 없이 대역만 오름(저항 제어 '웅—')
    layer('pink', 'bandpass', [[0, 110], [A.start + 0.3, 120], [END, 420, 'e']], 1.3, [[0, 0], [A.start + 0.2, 0.002], [A.start + 1.2, 0.12, 'e'], ...AWAY_DB.filter(([x]) => x > A.start + 1.2).map(([x, dbv]) => [x, 0.12 * 10 ** (dbv / 20), 'e']), [END, 0]], wall);
    // 5) 레일 이음매: 가속하며 점점 빨라지는 '덜컹-덜컹'(18m마다 대차 둘), 멀어지며 작아짐
    const acc = 1.0, s0 = 0.8;
    for (let kj = 0; kj < 8; kj++) TRL.axles.forEach((ax, j) => {
      const x = s0 + kj * TRL.joint + ax, tt = A.start + Math.sqrt(2 * x / acc); if (tt > A.gone) return;
      const v = acc * (tt - A.start), a = 1.5 * Math.pow(10, 0.9 * dbAt(tt) / 20) * Math.pow(Math.min(1, v / 12), 0.4) * TRL.axleV[j];
      const th = t + tt;
      this._osc(wall, th, 0.2, { f: 74 * rnd(0.95, 1.05), f2: 44, env: perc(1.3 * a, 0.003, 0.18) });
      this._noise(wall, th, 0.09, { f: [{ type: 'bandpass', f: rnd(170, 210), q: 1.0 }], env: perc(11 * a, 0.0015, 0.08) });
      this._noise(wall, th + 0.002, 0.04, { f: [{ type: 'bandpass', f: rnd(380, 460), q: 1.8 }], env: perc(11 * a, 0.0008, 0.035) });
      this._noise(leak, th + 0.004, 0.05, { f: [{ type: 'bandpass', f: rnd(1500, 2200), q: 3 }], env: perc(0.3 * a, 0.001, 0.04) });
    });
    // 6) 그 뒤는 정적(먼 리버브 꼬리만)
    return lead + END;
  }

  // ── 계속 도는 열차 소리: train({ speed, bridge, idle, pos }) ──────────────────────────────
  // 객실 안에서 듣는 저역 위주 바닥(1장 환경음 자리). 상태(목표)만 바꾸면 속도는 가속 0.9 / 감속 1.2 m/s²로, 철교·정차는 1.4초·0.5초에 걸쳐 따라감.
  //  층: 저항 제어 전동기(음높이 없는 잡음 두 대역 — 속도 따라 중심이 오르고 가감속 중에 커짐, 가속 중엔 저항 단 바뀌는 '딸깍') ·
  //      바퀴 굴림(낮은 우르릉 + 중역 으르렁) · 터널 바람(속도²) · 객실 환기 팬(늘 조금) · 차체 떨림(드문 '틱') ·
  //      레일 이음매 '덜컹-덜컹'(18m마다 = 18/속도초, 대차 둘: 앞 대차 '따닥' 5.3m 뒤 뒤 대차 '따닥', 옆 칸이 0.6m 늦게 작게 겹침) ·
  //      철교(bridge): 터널 바람 대신 강바람, 쇠다리 울림(이음매·굴림이 낮게 웅웅 + 먼 반사), 8m마다 트러스가 지나가는 '휙' ·
  //      정차(idle): 공기 압축기 '탁탁'(약 6.5번/초, 두 행정이 번갈아).
  //  pos가 있으면 바깥(승강장·계단참)에서 그 자리 열차를 듣는 것(HRTF, 거리 감쇠 4m부터), 없으면 객실 안. 바뀌면 0.6초에 걸쳐 넘어감.
  //  예약: 실제 재생은 50ms 타이머가 0.3초 앞까지(_trainPump), 오프라인 검사는 검사 쪽이 _trainPump를 부름. 환경음 버스로 가므로
  //  hush·손님 duck·silence를 따르고, 대사(방송·무전·현장)가 나오는 동안 −3dB(TRL.talk) 낮아짐. 게임오버 때 꺼짐.
  train(st, o = {}) {
    const t = this.now();
    if (!st) { if (this.tr) this._trainStop(t, o.fade ?? TRL.fadeOut); return; }
    const tgt = { v: clamp(+st.speed || 0, 0, 25), b: st.bridge ? 1 : 0, i: st.idle ? 1 : 0 }, pos = st.pos == null ? null : xyz(st.pos);
    let R = this.tr; if (!R) R = this._trainStart(tgt, pos, t);
    R.tgt = tgt;
    this._trainPos(R, pos, t);
    this._trainPump(R, this.ctx.currentTime + TRL.look);
  }
  _trainStart(tgt, pos, t) {
    const c = this.ctx;
    if (!this.clacks) { this.clacks = [0, 1, 2, 3].map((v) => makeClack(c, v)); this.chugs = [0, 1].map((v) => makeChug(c, v)); }
    if (!this.bridgeIR) this.bridgeIR = makeBridgeIR(c, 1.8);
    const R = this.tr = { v: tgt.v, b: tgt.b, i: tgt.i, acc: 0, s: 0, until: t, tgt, pos: null, srcs: [], P: {}, kj: 0, jx: 0, truss: TRL.truss * 0.5, chug: t + 0.05, ci: 0,
      notch: Math.floor(tgt.v), hits: [], t0: t };
    const prev = this._col; this._col = R.srcs;
    R.out = gn(c, 0); R.out.gain.setValueAtTime(0, t); R.out.gain.linearRampToValueAtTime(TRL.k, t + TRL.fadeIn);
    R.talk = gn(c, 1); R.out.connect(R.talk);
    // 안: 그대로 + 객실 울림 / 바깥(pos): HRTF + 승강장 타일 울림. 울림도 환경음 버스 안에 둬서 hush·duck을 같이 따름
    if (!this.carIR) this.carIR = makeCarIR(c, 0.8);
    R.inG = gn(c, pos ? 0 : 1); R.talk.connect(R.inG); R.inG.connect(this.amb);
    const cv = c.createConvolver(), cs = gn(c, TRL.carSend * CAR_REV); cv.buffer = this.carIR; R.inG.connect(cs); cs.connect(cv); cv.connect(this.amb);
    R.outG = gn(c, pos ? 1 : 0); R.pan = this._panner(pos || { x: 0, y: 0, z: 0 }, TRL.ref); R.talk.connect(R.outG); R.outG.connect(R.pan); R.pan.connect(this.amb);
    const sv = c.createConvolver(), ss = gn(c, 0.3 * REV_LV); sv.buffer = this.irBuf; R.outG.connect(ss); ss.connect(sv); sv.connect(this.amb);
    R.pos = pos;
    R.mix = gn(c, 1); R.mix.connect(R.out);
    // 철교 울림: 먼 반사(bridge IR) + 쇠다리 낮은 웅웅(굴림·이음매가 공진 두 개를 울림)
    R.bSend = gn(c, 0); const bc = c.createConvolver(); bc.buffer = this.bridgeIR; R.mix.connect(R.bSend); R.bSend.connect(bc); bc.connect(R.out);
    R.res = gn(c, 0); const r1 = biq(c, 'bandpass', 96, 5), r2 = biq(c, 'bandpass', 168, 6); R.res.connect(r1); R.res.connect(r2); r1.connect(R.mix); r2.connect(R.mix);
    R.hit = gn(c, 1); R.hit.connect(R.mix); const hr = gn(c, 2); R.hit.connect(hr); hr.connect(R.res);
    // 층 만들기: 반복 잡음 → 필터들 → 게인(자동화 이름 → AudioParam)
    const P = R.P, par = (name, p, eps) => { P[name] = { p, last: p.value, lt: t, eps }; };
    const loop = (buf, filters, gname, dest = R.mix) => {
      const s = this._loopSrc(buf, t); let n = s;
      for (const [type, f, q, fname] of filters) { const b = biq(c, type, f, q); n.connect(b); n = b; if (fname) par(fname, b.frequency, 0.5); }
      const g = gn(c, 0); n.connect(g); g.connect(dest); if (gname) par(gname, g.gain, 2e-4); return g;
    };
    loop('brown', [['lowpass', 90, 0.7, 'motLoF']], 'motLo');
    loop('pink', [['bandpass', 200, 1.3, 'motHiF']], 'motHi');
    const roll = loop('pink', [['bandpass', 250, 0.9, 'rollF']], 'roll'); roll.connect(R.res);
    const rum = loop('brown', [['lowpass', 120, 0.7], ['highpass', 28, 0.7]], 'rum'); rum.connect(R.res);
    const gust = gn(c, 1); gust.connect(R.mix); this._lfo(0.11, 0.22, gust.gain, t); this._lfo(0.27, 0.12, gust.gain, t);
    loop('pink', [['bandpass', 520, 0.55]], 'wind', gust);
    const fan = loop('brown', [['lowpass', 260, 0.6]], null); fan.gain.value = 0.05;
    const fair = loop('pink', [['bandpass', 1500, 0.5]], null); fair.gain.value = 0.004;
    const bg = gn(c, 1); bg.connect(R.mix); this._lfo(0.13, 0.35, bg.gain, t); this._lfo(0.31, 0.2, bg.gain, t); this._lfo(0.053, 0.15, bg.gain, t);
    loop('pink', [['lowpass', 800, 0.6], ['highpass', 70, 0.7]], 'bw', bg);
    R.comp = gn(c, 0); R.comp.connect(R.mix); par('comp', R.comp.gain, 2e-4);
    par('bSend', R.bSend.gain, 2e-4); par('res', R.res.gain, 2e-4); par('hitG', R.hit.gain, 1e-3);
    this._col = prev;
    // 처음 값(지금 상태)으로 바로 맞춤: 달리는 중에 켜도 0에서 가속하지 않음
    const M = this._trainMix(R);
    for (const k in M) if (P[k]) { P[k].p.setValueAtTime(M[k], t); P[k].last = M[k]; P[k].lt = t; }
    if (this.rt) R.timer = setInterval(() => { if (this.tr !== R) { clearInterval(R.timer); return; } if (this.running) this._trainPump(R, this.ctx.currentTime + TRL.look); }, 50);
    return R;
  }
  // 속도·철교·정차 → 층 크기·대역 (TRL.k 앞의 상대값, 12m/s 터널에서 굴림 우르릉이 기준)
  _trainMix(R) {
    const u = R.v / 12, a = R.acc, b = R.b, still = 1 - Math.min(1, R.v / 2.5);
    return {
      motLoF: 50 + 95 * u, motLo: 0.16 * u * (0.4 + 0.6 * a),
      motHiF: 150 + 430 * u, motHi: 0.11 * Math.pow(u, 1.1) * (0.25 + 0.75 * a),
      rollF: 170 + 230 * u, roll: 0.2 * Math.pow(u, 1.3) * (1 - 0.25 * b),
      rum: 0.26 * u * (1 - 0.2 * b), wind: 0.12 * u * u * (1 - 0.75 * b),
      bw: b * (0.08 + 0.12 * u), bSend: b * TRL.bridgeSend, res: b * 0.3,
      comp: R.i * still, hitG: 1 + 0.2 * b, // 쇠다리 위 이음매는 더 크게 '덩-덩'
    };
  }
  _trainPos(R, pos, t) {
    const had = !!R.pos;
    if (!!pos !== had) {
      for (const [g, v] of [[R.inG, pos ? 0 : 1], [R.outG, pos ? 1 : 0]]) { hold(g.gain, t); g.gain.setTargetAtTime(v, t, 0.15); }
    }
    if (pos && (!R.pos || Math.hypot(pos.x - R.pos.x, pos.y - R.pos.y, pos.z - R.pos.z) > 0.05)) {
      const pn = R.pan;
      if (pn.positionX) for (const [ax, P] of [['x', pn.positionX], ['y', pn.positionY], ['z', pn.positionZ]]) { if (had) { hold(P, t); P.setTargetAtTime(pos[ax], t, 0.08); } else P.setValueAtTime(pos[ax], t); }
      else pn.setPosition(pos.x, pos.y, pos.z);
    }
    R.pos = pos;
  }
  // 앞으로 until초까지 예약: 속도(가감속 제한)·철교·정차 값을 TRL.dt 걸음으로 적분하고, 그 사이 지나가는 이음매·트러스·압축기 행정을 소리로 냄
  _trainPump(R, until) {
    if (!R || this.tr !== R) return;
    const DT = TRL.dt, now = this.ctx.currentTime;
    if (R.until < now - DT) R.until = now; // 타이머가 늦었음: 지난 시각엔 예약하지 않고 지금부터 (계속 도는 층은 끊기지 않음)
    let n = 0;
    while (R.until + DT <= until + 1e-9 && n++ < 200) {
      const t0 = R.until, t1 = t0 + DT, T = R.tgt, v0 = R.v;
      const v1 = T.v > v0 ? Math.min(T.v, v0 + TRL.acc * DT) : Math.max(T.v, v0 - TRL.dec * DT);
      R.acc += ((Math.abs(T.v - v0) > 0.05 ? 1 : 0) - R.acc) * (1 - Math.exp(-DT / 0.35));
      R.b += clamp(T.b - R.b, -DT / TRL.bridgeFade, DT / TRL.bridgeFade);
      R.i += clamp(T.i - R.i, -DT / TRL.idleFade, DT / TRL.idleFade);
      const s0 = R.s, s1 = s0 + (v0 + v1) * 0.5 * DT;
      const when = (x) => { const dv = v1 - v0, dx = x - s0; if (Math.abs(dv) < 1e-6) return t0 + dx / Math.max(1e-6, v0); const a = dv / DT, q = v0 * v0 + 2 * a * dx; return t0 + (Math.sqrt(Math.max(0, q)) - v0) / a; };
      const vm = (v0 + v1) / 2, u = vm / 12;
      // 레일 이음매 (18m 주기 안의 차축 자리 TRL.axles)
      if (s1 > s0) for (;;) {
        const x = R.kj * TRL.joint + TRL.axles[R.jx]; if (x > s1) break;
        if (x > s0 && vm > 0.4) this._trainHit(R, when(x), u, R.jx, R.kj);
        if (++R.jx >= TRL.axles.length) { R.jx = 0; R.kj++; }
      }
      // 철교 트러스 (8m마다)
      if (s1 > s0) while (R.truss <= s1) { if (R.b > 0.15 && vm > 0.5) this._trainTruss(R, when(R.truss), u); R.truss += TRL.truss * rnd(0.9, 1.1); }
      // 저항 제어: 가속 중 1m/s마다 저항 단이 바뀌는 '딸깍'(10m/s까지)
      if (v1 > v0 && Math.floor(v1) > R.notch && v1 < 10.5) { R.notch = Math.floor(v1); this._trainNotch(R, when(s0 + (s1 - s0) * 0.5)); }
      if (v1 < v0) R.notch = Math.floor(v1);
      // 차체 떨림 '틱'(속도만큼 자주)
      if (vm > 2 && Math.random() < 2.2 * u * DT) this._trainRattle(R, t0 + Math.random() * DT, u);
      // 공기 압축기 (정차 중)
      while (R.chug < t1) { if (R.i > 0.02 && R.chug >= now) this._trainChug(R, R.chug); R.ci++; R.chug += (R.ci % 2 ? 0.148 : 0.162) * rnd(0.97, 1.03); }
      if (R.brake) { // 속도를 따르는 제동: 느려질수록 긁힘이 커지고(멈추기 직전 가장 큼), 0에 닿으면 멈춤 '덜컹'
        const B = R.brake, x = clamp(1 - v1 / Math.max(1, B.v0), 0, 1);
        if (v1 <= 0.25) { this._brakeEnd(B, Math.max(t1, now), true); R.brake = null; }
        else if (T.v > v0 + 0.05 || t1 > B.t0 + 17.5) { this._brakeEnd(B, Math.max(t0, now), false); R.brake = null; }
        else if (t1 > B.t0 + 0.6) { const p = B.gg.gain, val = 1 + 1.1 * x * x; if (B.lt < t0 - 1e-6) p.setValueAtTime(B.last, Math.max(t0, B.lt)); p.linearRampToValueAtTime(val, t1); B.last = val; B.lt = t1; }
      }
      R.v = v1; R.s = s1; R.until = t1;
      const M = this._trainMix(R);
      for (const k in M) {
        const Pk = R.P[k]; if (!Pk || Math.abs(M[k] - Pk.last) <= Pk.eps) continue;
        if (Pk.lt < t0 - 1e-6) Pk.p.setValueAtTime(Pk.last, t0);
        Pk.p.linearRampToValueAtTime(M[k], t1); Pk.last = M[k]; Pk.lt = t1;
      }
    }
  }
  _trainHit(R, t, u, j, kj) { // 이음매 '덜컹' 하나 (+ 옆 칸 차축이 0.6m 늦게 작게)
    const c = this.ctx, a = (0.12 + 0.88 * Math.pow(Math.min(1.2, u), 0.9)) * TRL.axleV[j] * rnd(0.88, 1.08);
    const one = (tt, amp) => {
      const s = c.createBufferSource(); s.buffer = this.clacks[Math.floor(Math.random() * this.clacks.length)];
      s.playbackRate.value = rnd(0.94, 1.06) * (0.92 + 0.1 * Math.min(1, u)); const g = gn(c, amp * 0.75);
      s.connect(g); g.connect(R.hit); s.start(Math.max(tt, this.ctx.currentTime)); R.srcs.push(s); s.onended = () => { const i = R.srcs.indexOf(s); if (i >= 0) R.srcs.splice(i, 1); };
    };
    one(t, a); one(t + TRL.flam / Math.max(0.5, u * 12), a * 0.3);
    if (R.hits.length > 400) R.hits.splice(0, 200);
    R.hits.push({ t, j, k: kj, a });
  }
  _trainTruss(R, t, u) { // 트러스 부재가 창밖을 지나가는 '휙'(압력 맥동)
    const c = this.ctx, p = c.createStereoPanner(), a = R.b * (0.3 + 0.7 * Math.min(1, u)); p.pan.value = rnd(-0.5, 0.5); p.connect(R.mix);
    R.trussN = (R.trussN || 0) + 1;
    this._noise(p, t, 0.24, { buf: 'pink', f: [{ type: 'bandpass', f: 950, f2: 620, q: 0.9 }], env: [[0, 0], [0.07, 0.045 * a], [0.24, 1e-4, 'e']] });
    this._noise(p, t, 0.2, { buf: 'brown', f: [{ type: 'lowpass', f: 220 }], env: [[0, 0], [0.06, 0.08 * a], [0.2, 1e-4, 'e']] });
  }
  _trainNotch(R, t) { // 바닥 밑 단속기 '딸깍'(작게)
    this._noise(R.mix, t, 0.02, { f: [{ type: 'bandpass', f: 1700, q: 5 }], env: perc(0.05, 0.0006, 0.018) });
    this._osc(R.mix, t, 0.05, { f: 140, f2: 90, env: perc(0.04, 0.001, 0.045) });
  }
  _trainRattle(R, t, u) { // 창틀·손잡이 떨림 '틱'
    this._noise(R.mix, t, 0.025, { f: [{ type: 'bandpass', f: rnd(1400, 3200), q: 3 }], env: perc(rnd(0.008, 0.02) * Math.min(1, u), 0.001, 0.02) });
  }
  _trainChug(R, t) { // 공기 압축기 한 행정 '탁'
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.chugs[R.ci % 2]; s.playbackRate.value = rnd(0.97, 1.03);
    const g = gn(c, (R.ci % 2 ? 0.48 : 0.36) * rnd(0.9, 1.1)); s.connect(g); g.connect(R.comp); s.start(t); R.srcs.push(s);
    s.onended = () => { const i = R.srcs.indexOf(s); if (i >= 0) R.srcs.splice(i, 1); };
  }
  _trainStop(t, fade) { // 끄기: fade초에 걸쳐 0으로 (그 뒤 소스 정리). 켜는 중이면 지금 값에서 내려감
    const R = this.tr; if (!R) return;
    this.tr = null; clearInterval(R.timer);
    if (R.brake) { this._brakeEnd(R.brake, t, false); R.brake = null; }
    const p = R.out.gain; hold(p, t); p.linearRampToValueAtTime(0, t + Math.max(0.02, fade));
    for (const s of R.srcs) { try { s.stop(t + fade + 0.05); } catch (e) { /* 이미 멈춤 */ } }
  }

  // ── 환경음 ──
  ambience(on, o = {}) {
    const t = this.now();
    if (!on) { this._killAmb(t, t + (o.fade ?? 0.8)); return; }
    if (this.layers) return;
    const c = this.ctx, g = {};
    for (const k of ['fan', 'hum', 'tunnel', 'esc']) { g[k] = gn(c, 0); g[k].connect(this.amb); }
    const Ly = this.layers = { g, srcs: [], humOsc: null }, prev = this._col;
    this._col = Ly.srcs;
    // 환기 팬: 브라운 노이즈 저역 + 날개 웅(47Hz) + 덕트 바람 쉬익
    const fan = gn(c, AMB.fan); fan.connect(g.fan);
    const f1 = this._loopSrc('brown', t), lp = biq(c, 'lowpass', 300, 0.6), pk = biq(c, 'peaking', 75, 1.2, 5);
    f1.connect(lp); lp.connect(pk); pk.connect(fan);
    const bo = c.createOscillator(); bo.frequency.value = 47; const bg = gn(c, AMB.fan * 0.05); bo.connect(bg); bg.connect(g.fan); bo.start(t); this._reg(bo);
    this._lfo(0.63, AMB.fan * 0.03, bg.gain, t);
    const air = this._loopSrc('pink', t), ab = biq(c, 'bandpass', 1600, 0.4), ag = gn(c, AMB.fan * 0.1); air.connect(ab); ab.connect(ag); ag.connect(g.fan);
    // 형광등 120Hz 웅웅(+고조파), 아주 작게
    const ho = c.createOscillator(); ho.setPeriodicWave(this.humWave); ho.frequency.value = HUM_HZ; const hg = gn(c, AMB.hum);
    ho.connect(hg); hg.connect(g.hum); ho.start(t); this._reg(ho); Ly.humOsc = ho;
    this._lfo(0.23, AMB.hum * 0.15, hg.gain, t);
    // 먼 터널 바람: 밴드패스 노이즈, 중심 주파수·크기·좌우를 아주 느리게 흔듦 + 낮은 우르릉
    const tw = this._loopSrc('pink', t), tb = biq(c, 'bandpass', 240, 1.1), tg = gn(c, AMB.tunnel * 0.55), tp = c.createStereoPanner();
    tw.connect(tb); tb.connect(tg); tg.connect(tp); tp.connect(g.tunnel);
    this._lfo(0.043, 120, tb.frequency, t); this._lfo(0.021, AMB.tunnel * 0.4, tg.gain, t); this._lfo(0.067, AMB.tunnel * 0.15, tg.gain, t); this._lfo(0.031, 0.5, tp.pan, t);
    const tr = this._loopSrc('brown', t), trl = biq(c, 'lowpass', 90, 0.7), trg = gn(c, AMB.tunnel * 0.5);
    tr.connect(trl); trl.connect(trg); trg.connect(g.tunnel); this._lfo(0.017, AMB.tunnel * 0.3, trg.gain, t);
    this._col = prev;
    this._applyViol(t, (o.fade ?? 2.5) / 3);
    if (this.rt) this._escLoop();
  }
  _killAmb(from, to) {
    const Ly = this.layers; if (!Ly) return;
    this.layers = null; clearTimeout(this._escT);
    for (const k in Ly.g) { const p = Ly.g[k].gain; hold(p, from); p.linearRampToValueAtTime(0, to); }
    for (const s of Ly.srcs) { try { s.stop(to + 0.03); } catch (e) { /* 이미 멈춤 */ } }
  }
  _escLoop() {
    clearTimeout(this._escT);
    // 멈춤(suspend) 중에는 건너뜀: 멈춘 시계에 쌓였다가 resume 때 한꺼번에 나지 않게
    this._escT = setTimeout(() => { if (!this.layers) return; if (this.running) this.clunk(); this._escLoop(); }, rnd(7000, 23000));
  }
  clunk(delay = 0) { // 에스컬레이터 층(위반 0에서만)에 덜컥 한 번
    if (!this.layers || this.viol >= 1) return;
    const prev = this._col; this._col = null; this._clunk(this.layers.g.esc, this.now() + delay); this._col = prev;
  }
  setViolation(n, instant) {
    this.viol = clamp(Math.round(+n || 0), 0, 2);
    if (this.layers) this._applyViol(this.now(), instant ? 0.01 : 1.2);
  }
  _applyViol(t, tau) {
    const v = this.viol, Ly = this.layers, m = { fan: 1, hum: v < 2 ? 1 : 0, tunnel: v < 1 ? 1 : 0, esc: v < 1 ? 1 : 0 };
    for (const k in m) { const p = Ly.g[k].gain; hold(p, t); p.setTargetAtTime(m[k], t, tau); }
    const hf = Ly.humOsc.frequency; hold(hf, t); hf.setTargetAtTime(v >= 1 ? HUM_LOW : HUM_HZ, t, tau);
  }
  silence(s, delay = 0) { // 마스터를 s초 동안 거의 0으로(환경음 포함) 내렸다가 복귀.
    // 복귀는 s초 '직전'에 끝냄 → s초 뒤에 바로 부른 소리(예: 게임오버 beep)의 첫머리가 잘리지 않게
    const t = this.now() + delay, d = Math.max(0.1, +s || 0);
    this._dip(this.duck, t, 0.002, 0.012, { at: t + d - 0.04, end: t + d - 0.01 }); // 약 40ms에 걸쳐 내려감
  }
  setVolume(v) { const p = this.vol.gain; hold(p, this.now()); p.setTargetAtTime(clamp(+v || 0, 0, 1), this.now(), 0.03); }
  setListener(pos, fwd) {
    const q = xyz(pos); if (!q) return;
    const F = xyz(fwd); let fx = F ? F.x : this.L.fx, fz = F ? F.z : this.L.fz; const l = Math.hypot(fx, fz);
    if (l > 1e-6) { fx /= l; fz /= l; } else { fx = this.L.fx; fz = this.L.fz; }
    this.L = { x: q.x, y: q.y, z: q.z, fx, fz };
    const L = this.ctx.listener;
    if (L.positionX) {
      L.positionX.value = q.x; L.positionY.value = q.y; L.positionZ.value = q.z;
      L.forwardX.value = fx; L.forwardY.value = 0; L.forwardZ.value = fz; L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else { L.setPosition(q.x, q.y, q.z); L.setOrientation(fx, 0, fz, 0, 1, 0); }
  }

  // ── 대사 ── (합성 말소리 없음: 위 SPEAKERS 설명 참고)
  voice(speaker, text, o = {}) {
    const plan = planVoice(speaker, text), sp = plan.sp, radio = !!o.radio, pa = !radio && !!o.pa, phone = !radio && !pa && (o.phone ?? !!sp.phone);
    const c = this.ctx, t0 = this.now() + (o.delay || 0), T = readTime(text), vol = o.volume ?? 1, fake = radio && !!o.fake;
    const vt = radio ? t0 + 0.13 : pa ? t0 + PA.lead : t0, end = radio ? vt + T + (fake ? 0.03 + FAKE_TAIL : 0.29) : pa ? vt + T + PA.tail : vt + T + 0.05;
    this._col = []; this._gs = [];
    let onStop = null;
    // 2장 열차 소리: 말(손님 말고)이 나오는 동안 −3dB (손님은 아래에서 환경음 전체를 가라앉힘)
    const R = this.tr;
    if (R && !sp.silent) { this._dip(R.talk, t0, TRL.talk, 0.1, { at: Math.max(t0 + 0.2, end - 0.15), tau: 0.3 }); onStop = (t) => { if (this.tr === R) this._dip(R.talk, t, 1, 0.15); }; }
    if (pa) { // 안내방송(2장): 천장 작은 스피커(400~3000Hz) + 객실 울림. 말은 무전처럼 음절 박자의 음높이 없는 잡음 덩어리
      // 1985년 테이프: 앞뒤 '툭', 테이프 히스, 느린 흔들림(wow)·떨림(flutter)·가끔 꺼지는 소리. { worn } = 늘어진 테이프(binteoTape)
      // 손님(guest): 히스·흔들림·'툭' 없이 지나치게 깨끗하고 마르게, 음절은 고른데 사이 쉼이 엉뚱하게 들쭉날쭉(guestPaPlan). 환경음은 손님처럼 가라앉음
      const clean = !!sp.silent || !!o.clean;
      const out = this._dest({ pos: o.pos ?? null, volume: vol }, null, 0, VOICE_NORM * (clean ? PA.kClean : PA.k), this.vbus);
      const rs = gn(c, clean ? PA.roomClean : PA.room); out.connect(rs); rs.connect(this._car());
      const into = this._paChain(out, clean);
      if (!clean) {
        const worn = o.worn ?? ((String(text).match(/…|⋯/g) || []).length >= 3); // 말마다 끊기는 테이프(binteoTape)는 저절로 늘어진 테이프
        this._paPop(into, t0); this._paPop(into, vt + T + 0.05);
        this._noise(into, t0 + 0.01, end - t0 - 0.03, { buf: 'pink', rate: 1, f: [{ type: 'highpass', f: 1200 }], env: [[0, 0], [0.03, PA.hiss], [end - t0 - 0.08, PA.hiss], [end - t0 - 0.03, 0]] });
        this._chatter(into, plan, vt, T, { buf: 'pink', q: 2.2, k: PA.chat, hold: true, wow: worn ? { rate: 0.38, fd: 0.08, ad: 0.18, sag: 0.16, drop: 4 } : { rate: 0.55, fd: 0.03, ad: 0.07, sag: 0, drop: 1 } });
      } else {
        this._chatter(into, guestPaPlan(plan, text), vt, T, { buf: 'white', q: 2.6, k: PA.chatClean, hold: true });
        if (sp.silent) {
          this._dip(this.ambDuck, t0, GUEST_DUCK, 0.1, { at: Math.max(t0 + 0.3, end), tau: 0.25 });
          onStop = (t) => this._dip(this.ambDuck, t, 1, 0.15);
        }
      }
    } else if (radio) { // 무전: 칙 → 음절 박자 지직-지직 + 쉬익 → 칙
      const rd = this._dest({ pos: o.pos ?? null, volume: vol }, null, 0, VOICE_NORM * RADIO_K, this.vbus), into = this._radioChain(rd);
      this._squelch(into, t0, false);
      if (fake) { // 가짜 무전: 말이 끝나도 아무도 키를 놓지 않음 — 닫히는 '칙' 없이, 열린 채널의 쉬익만 0.8초에 걸쳐 가라앉음
        const te = vt + T + 0.03;
        this._hiss(into, t0, te - t0 + 0.03);
        // 꼬리: 비트크러시 앞에 넣으면 작은 소리가 계단에 걸려 뚝 끊기므로, 무전 대역만 맞춰 체인 뒤로 (말 사이 쉬익과 같은 크기에서 시작)
        this._noise(rd, te - 0.01, FAKE_TAIL + 0.01, { buf: 'staticBuf', rate: 1, f: [{ type: 'highpass', f: 380, q: 0.6 }, { type: 'lowpass', f: 2900, q: 0.6 }, { type: 'peaking', f: 1700, q: 1.2, gain: 4 }],
          env: [[0, 0], [0.02, 0.5], [FAKE_TAIL * 0.35, 0.22], [FAKE_TAIL * 0.75, 0.07], [FAKE_TAIL, 1e-4, 'e']] });
      } else { this._hiss(into, t0, end - t0); this._squelch(into, vt + T + 0.03, true); }
      this._chatter(into, plan, vt, T, { buf: 'staticBuf', k: CHAT.radio * (sp.self ? 0.7 : 1) });
    } else if (phone) { // 전화: 같은 끊김을 700Hz 아래로 = 수화기 너머 웅웅 + 선 잡음
      const into = this._phoneChain(this._dest({ pos: o.pos ?? null, volume: vol }, null, 0, VOICE_NORM * PHONE_K, this.vbus));
      const lp = biq(c, 'lowpass', 700, 0.7), lp2 = biq(c, 'lowpass', 700, 0.7); lp.connect(lp2); lp2.connect(into);
      this._hiss(into, vt, T + 0.05, 0.03);
      this._chatter(lp, plan, vt, T, { buf: 'pink', fk: 0.55, q: 1.6, k: CHAT.phone });
    } else if (sp.silent) { // 손님: 세상이 숨을 죽임 — 환경음을 0.3초에 걸쳐 0.25로, 대사가 끝나면 0.8초에 걸쳐 되돌림 (멈추면 바로)
      this._dip(this.ambDuck, t0, GUEST_DUCK, 0.1, { at: Math.max(t0 + 0.3, end), tau: 0.25 });
      onStop = (t) => this._dip(this.ambDuck, t, 1, 0.15);
      this._pressure(t0, end, vol);
    } else this._field(sp, o, vt, T, vol);
    const h = this._handle('voice', t0, end); h.onStop = onStop;
    return h;
  }
  // 천장 작은 스피커(2장 방송): 앰프가 살짝 찌그러뜨린 뒤 400~3000Hz(24dB/oct) + 콘 울림. clean = 찌그러짐 없이
  _paChain(dest, clean) {
    const c = this.ctx, a = biq(c, 'highpass', 400, 0.75), b = biq(c, 'highpass', 400, 0.75), l1 = biq(c, 'lowpass', 3000, 0.75), l2 = biq(c, 'lowpass', 3000, 0.75);
    const pk = biq(c, 'peaking', clean ? 1400 : 1150, 1.1, clean ? 2 : 5);
    a.connect(b); b.connect(l1); l1.connect(l2); l2.connect(pk); pk.connect(dest);
    if (clean) return a;
    const drv = gn(c, 1.5), sh = c.createWaveShaper(), post = gn(c, 0.7); sh.curve = this.driveCurve;
    drv.connect(sh); sh.connect(post); post.connect(a);
    return drv;
  }
  _paPop(into, t) { // 방송 앰프·테이프가 걸리는/끊기는 '툭'
    this._noise(into, t, 0.014, { buf: 'brown', f: [{ type: 'lowpass', f: 1400 }], env: perc(0.9, 0.0005, 0.013) });
    this._noise(into, t + 0.002, 0.006, { f: [{ type: 'bandpass', f: 1900, q: 1.5 }], env: perc(0.12, 0.0004, 0.005) });
  }
  // 음절 박자에 맞춰 끊기는 대역 잡음. 음높이 없음(잡음만): 음절마다 대역 중심(모음 F2 근처)만 살짝 바뀌고,
  // 음절 끝 약 1/4은 비워서 '지직-지직' 끊김이 들리게. 박자는 자막 읽는 시간 T 안에 들어가게 늘이거나 줄임.
  _chatter(into, plan, t0, T, o = {}) {
    const c = this.ctx, syl = plan.toks.filter((k) => k.k === 'syl'); if (!syl.length) return;
    const span = Math.max(0.2, T - 0.12), sc = clamp(span / Math.max(0.05, plan.total), 0.6, 1.6), fk = o.fk ?? 1;
    const src = this._loopSrc(o.buf || 'white', t0, t0 + T + 0.1), bp = biq(c, 'bandpass', syl[0].f2 * fk, o.q ?? 2.5), g = gn(c, 0);
    src.connect(bp); bp.connect(g);
    const W = o.wow; // (2장 방송) 테이프 흔들림: 대역 중심·재생 속도·크기가 느리게 출렁이고(wow) 빠르게 떨림(flutter), 가끔 소리가 꺼짐(drop), sag = 끝으로 갈수록 처짐
    if (W) {
      const tw = gn(c, 1), mf = syl.reduce((a, s) => a + s.f2, 0) / syl.length * fk, te = t0 + T + 0.1;
      g.connect(tw); tw.connect(into);
      this._lfo(W.rate, mf * W.fd, bp.frequency, t0, te); this._lfo(W.rate * 11.4, mf * W.fd * 0.25, bp.frequency, t0, te);
      this._lfo(W.rate, W.fd * 0.6, src.playbackRate, t0, te); this._lfo(W.rate * 1.07, W.ad, tw.gain, t0, te);
      const drops = []; for (let i = 0; i < (W.drop || 0); i++) drops.push(t0 + 0.25 + Math.random() * Math.max(0.1, T - 0.5));
      drops.sort((a, b) => a - b); let last = -1;
      for (const td of drops) { if (td < last + 0.18) continue; tw.gain.setValueAtTime(1, td); tw.gain.linearRampToValueAtTime(0.3, td + 0.025); tw.gain.linearRampToValueAtTime(1, td + 0.1); last = td; }
    } else g.connect(into);
    const tf = new Track(bp.frequency, syl[0].f2 * fk, t0), tg = new Track(g.gain, 0, t0), k = o.k ?? 1;
    for (const s of syl) {
      const ts = t0 + 0.04 + s.t * sc, d = Math.max(0.05, s.d * sc);
      if (ts + d * 0.5 > t0 + T) break;
      const a = s.a * k, at = UNVOICED.has(s.on) ? 0.004 : 0.012;
      tf.set(ts, s.f2 * fk * (W && W.sag ? 1 - W.sag * (ts - t0) / T : 1));
      if (o.hold) tg.set(ts, 0); // (방송) 음절 사이를 0으로 붙잡아 둠: 긴 쉼 동안 천천히 차오르지 않게
      tg.to(ts + at, a); tg.to(ts + d * 0.55, a * 0.8); tg.to(ts + d * 0.76, 0);
    }
  }
  _field(sp, o, vt, T, vol) { // 현장(사람 앞에서 하는 말): 숨 + 몸짓 소리. 위치에 붙고, 거리 감쇠는 3m부터
    const pos = o.pos == null ? null : xyz(o.pos), dist = this._dist(pos), far = !!pos && dist > FIELD.far, v = sp.vol;
    if (pos && !far && (o.door ?? this._atDoorway(pos))) { this._nearDoor(sp, pos, vt, T, vol); return; }
    const out = this._dest({ pos, volume: vol }, null, far ? 0 : 0.2, VOICE_NORM, this.vbus, { ref: FIELD.ref });
    if (far) { // 계단 아래처럼 멀리: 부르는 숨(길게) + 긴 리버브 꼬리(거리로 줄이지 않음) + 굽 끌리는 소리 한 번. 마른 소리는 HRTF로 방향
      const rs = gn(this.ctx, FIELD.farSend); out.connect(rs); rs.connect(this.revIn);
      this._breathOut(out, vt + 0.05, clamp(T * 0.5, 0.5, 1.1), FIELD.farBreath * v);
      this._breathOut(out, vt + clamp(T * 0.55, 0.6, 1.2), 0.45, FIELD.farBreath * 0.55 * v);
      this._scuff(out, vt + T * 0.85, 0.3);
      return;
    }
    if (sp.act === 'sigh') { // 선임: 말 전에 한숨, 말 중간에 옷 스침
      this._sigh(out, vt, clamp(T * 0.4, 0.45, 0.8), FIELD.breath * v);
      this._rustle(out, vt + T * 0.5, 0.32, 0.8);
    } else if (sp.act === 'scuff') { // 취객: 무거운 숨 + 비틀거리는 신발 끌림 두 번
      this._breathOut(out, vt + 0.02, clamp(T * 0.25, 0.3, 0.6), FIELD.breath * v * 2);
      this._scuff(out, vt + T * 0.3, 1.9);
      this._scuff(out, vt + T * 0.72, 1.5);
    } else this._breathOut(out, vt + 0.02, clamp(T * 0.25, 0.25, 0.6), FIELD.breath * v);
  }
  // 문 바로 뒤(02:40 knock5 '…지우야.'): 문짝에 기대 입을 문틈에 댄 사람. 움직임·옷 스침 없이(완전히 멈춰 있음)
  //  문이 몸무게를 받아 틀 안에서 살짝 밀림(걸쇠 '딸깍') → 코로 길고 가깝게 들이쉼 → '…' 숨 멈춤 → 입술 떨어지는 소리
  //  → 두 번 끊기는 아주 작은 날숨. 음높이 없음. 문짝이 고역을 깎고(2.4kHz 아래), 방 리버브는 거의 없이(귀 옆처럼) 마르게.
  //  거리 감쇠 기준 1m: 문에 붙어 들을수록 가깝다
  _nearDoor(sp, pos, vt, T, vol) {
    const c = this.ctx, out = this._dest({ pos, volume: vol }, null, 0.035, VOICE_NORM * LV.nearDoor, this.vbus, { ref: 1.0, fall: 0 });
    const lp = biq(c, 'lowpass', 2400, 0.55), body = biq(c, 'peaking', 240, 1.1, 4); lp.connect(body); body.connect(out);
    const v = FIELD.breath * (sp.vol || 1), s = clamp(T / 1.3, 0.85, 1.6); // 대사 길이에 맞춰 숨 길이만 늘임
    // 문이 밀림: 나무가 눌리는 낮은 '끙' + 걸쇠가 받침쇠 안에서 '딸깍'
    this._noise(lp, vt, 0.32, { buf: 'brown', f: [{ type: 'lowpass', f: 260 }], env: [[0, 0], [0.12, 0.09], [0.32, 1e-4, 'e']] });
    this._noise(lp, vt + 0.1, 0.012, { f: [{ type: 'bandpass', f: 2100, q: 6 }], env: perc(0.1, 0.0006, 0.01) });
    // 들숨(코, 아주 가까이): 대역이 천천히 올라감
    const ti = vt + 0.12, di = 0.55 * s;
    this._noise(lp, ti, di, { buf: 'pink', f: [{ type: 'bandpass', f: 1050, f2: 1600, q: 1.0 }, { type: 'highpass', f: 300 }], env: [[0, 0], [di * 0.75, v * 0.8], [di, 0]] });
    // '…': 숨을 참음 → 입술이 떨어지는 작은 소리
    const tx = ti + di + 0.17 * s;
    this._noise(lp, tx - 0.03, 0.006, { f: [{ type: 'bandpass', f: 2000, q: 2.5 }], env: perc(0.07, 0.0004, 0.005) });
    // 날숨 두 번('지우' / '야'), 뒤가 더 길게 꺼짐. 가까운 숨이라 아래가 조금 두꺼움
    const dx = Math.max(0.35, vt + T + 0.05 - tx);
    this._noise(lp, tx, dx, { buf: 'pink', f: [{ type: 'bandpass', f: 640, f2: 470, q: 0.8 }],
      env: [[0, 0], [0.05, v * 0.55], [dx * 0.36, v * 0.22], [dx * 0.46, v * 0.42], [dx, 1e-4, 'e']] });
    this._noise(lp, tx, dx, { buf: 'brown', f: [{ type: 'lowpass', f: 320 }], env: [[0, 0], [0.06, v * 0.36], [dx * 0.4, v * 0.14], [dx * 0.5, v * 0.24], [dx, 1e-4, 'e']] });
  }
  _sigh(into, t, dur, v) { // 한숨: 코로 짧게 들이쉬고 길게 내쉼
    this._noise(into, t, 0.22, { buf: 'pink', f: [{ type: 'bandpass', f: 1300, q: 1 }, { type: 'highpass', f: 400 }], env: [[0, 0], [0.16, v * 0.35], [0.22, 0]] });
    this._noise(into, t + 0.2, dur, { buf: 'pink', f: [{ type: 'bandpass', f: 700, f2: 420, q: 0.8 }], env: [[0, 0], [dur * 0.18, v], [dur * 0.5, v * 0.6], [dur, 1e-4, 'e']] });
  }
  _rustle(into, t, dur, v) { // 옷 스침: 거친 천 마찰 알갱이
    this._noise(into, t, dur, { buf: 'pink', f: [{ type: 'bandpass', f: 2600, q: 0.7 }], env: [[0, 0], [dur * 0.3, 0.05 * v], [dur, 1e-4, 'e']] });
    for (let i = 0; i < 9; i++) this._noise(into, t + Math.random() * dur * 0.85, 0.03, { f: [{ type: 'bandpass', f: rnd(1800, 4500), q: rnd(0.8, 1.6) }], env: perc(rnd(0.03, 0.08) * v, 0.002, rnd(0.012, 0.03)) });
  }
  _scuff(into, t, v) { // 구두창이 타일에 끌림 + 굽이 살짝 닿음
    const dur = rnd(0.22, 0.34);
    this._noise(into, t, dur, { f: [{ type: 'bandpass', f: rnd(1200, 1700), f2: rnd(800, 1100), q: 1.2 }], env: [[0, 0], [0.04, 0.16 * v], [dur * 0.6, 0.1 * v], [dur, 1e-4, 'e']] });
    for (let i = 0; i < 5; i++) this._noise(into, t + Math.random() * dur * 0.8, 0.012, { f: [{ type: 'bandpass', f: rnd(2500, 4000), q: 2 }], env: perc(rnd(0.04, 0.09) * v, 0.0008, 0.009) });
    this._noise(into, t + dur, 0.015, { f: [{ type: 'bandpass', f: 3000, q: 2.2 }], env: perc(0.12 * v, 0.0006, 0.012) });
    this._osc(into, t + dur, 0.05, { f: 125, f2: 75, env: perc(0.07 * v, 0.002, 0.045) });
  }
  _pressure(t0, t1, vol) { // 손님: 20~40Hz 공기 압력감(천천히 맥놀이), 아주 작게. 방향 없음
    const c = this.ctx, g = gn(c, vol * LV.press), D = t1 - t0 + 0.6; g.connect(this.vbus); this._gs.push(g);
    const env = (a) => [[0, 0], [0.5, a], [Math.max(0.6, D - 0.7), a * 0.8], [D, 0]];
    this._osc(g, t0, D, { f: 29, env: env(0.022) });
    this._osc(g, t0, D, { f: 30.6, env: env(0.016) });
    this._noise(g, t0, D, { buf: 'brown', f: [{ type: 'lowpass', f: 42 }, { type: 'highpass', f: 18 }], env: env(0.05) });
  }
}

// ── 게임이 쓰는 싱글턴 ─────────────────────────────────────────────────────────
let E = null;
const S = { volume: 0.8, violation: 0, amb: false, L: null, hush: false, hushFloor: HUSH_FLOOR, boost: false, paused: false, warned: new Set(), places: null, train: null };
const wait = (sec) => new Promise((res) => setTimeout(res, Math.max(0, sec) * 1000));

export const audio = {
  init() { // 사용자 제스처 안에서 호출. 두 번째부터는 resume만
    if (E) { if (E.ctx.state !== 'running' && E.ctx.state !== 'closed' && !S.paused) E.ctx.resume().catch(() => {}); return true; } // suspend()로 멈춘 동안은 그대로
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return false;
    let ctx;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { return false; }
    E = new Engine(ctx, { volume: S.volume, hush: S.hush, hushFloor: S.hushFloor, boost: S.boost, places: S.places || undefined });
    E.setViolation(S.violation, true);
    if (S.L) E.setListener(S.L[0], S.L[1]);
    if (S.amb) E.ambience(true);
    if (S.train) E.train(S.train);
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return true;
  },
  get ready() { return !!E; },
  get ctx() { return E ? E.ctx : null; },
  get engine() { return E; },
  setListener(pos, forward) {
    const p = xyz(pos); if (!p) return;
    S.L = [p, xyz(forward)];
    if (E) E.setListener(p, S.L[1]);
  },
  ambience(on) { S.amb = !!on; if (E) E.ambience(!!on); },
  // 2장 열차 소리(계속 돎): { speed(m/s), bridge, idle, pos? } — 매 프레임 불러도 됨(값만 바뀌면 부드럽게 따라감). null이면 1.2초에 걸쳐 끔.
  // pos(THREE.Vector3·배열·{x,y,z})를 주면 바깥에서 그 자리 열차를 듣는 것(승강장·계단참), 없으면 객실 안. init 전이면 기억했다가 init 때.
  // 게임오버는 열차 소리도 끔 → 다시 하기 때 train(state)를 다시 부를 것(ambience와 같음). stopAll은 끄지 않음
  train(state) {
    S.train = state ? { speed: +state.speed || 0, bridge: !!state.bridge, idle: !!state.idle, pos: state.pos == null ? null : xyz(state.pos) } : null;
    if (E) { try { E.train(S.train); } catch (e) { console.warn('[audio] train 실패', e); } }
  },
  get trainState() { return S.train ? { ...S.train } : null; },
  // 장의 기본 자리 표(chapter.data.SOUND_PLACES). init 전이면 기억했다가 init 때 Engine에 넘김
  setPlaces(places) { S.places = places ? { ...places } : null; if (E) E.at = { ...(S.places || {}) }; },
  // play(name)에 그 이름의 소리가 있는가 (init 전에도 이름 표로 답함). 변형은 옵션이라 이름이 아님: door {unlock} 등
  has(name) { return typeof name === 'string' && NAMES.has(name) && typeof Engine.prototype['s_' + name] === 'function'; },
  play(name, opts = {}) { // 반환: { stop(fade) } 또는 null(init 전·모르는 이름)
    if (!E) return null;
    if (!audio.has(name)) { if (!S.warned.has(name)) { S.warned.add(name); console.warn('[audio] 모르는 소리:', name); } return null; }
    if (name === 'gameover') { S.amb = false; S.train = null; } // 게임오버는 환경음·열차 소리를 끔 → 다시 하기 때 ambience(true)·train(state)
    try { return E.play(name, opts || {}); } catch (e) { console.warn('[audio] play 실패', name, e); return null; }
  },
  voice(speaker, text, opts = {}) { // 끝날 때 resolve. init 전이면 소리 없이 같은 길이만큼 기다렸다 resolve
    opts = opts || {};
    if (!E) return wait(voiceDuration(speaker, text, opts));
    let h;
    try { h = E.voice(speaker, text, opts); } catch (e) { console.warn('[audio] voice 실패', e); return wait(voiceDuration(speaker, text, opts)); }
    return wait(h.t1 - E.ctx.currentTime);
  },
  voiceDuration,
  silence(seconds) { if (E) E.silence(seconds); },
  setViolation(n) { S.violation = clamp(Math.round(+n || 0), 0, 2); if (E) E.setViolation(S.violation); },
  setVolume(v) { S.volume = clamp(+v || 0, 0, 1); if (E) E.setVolume(S.volume); },
  stopAll() { if (E) E.stopAll(); },
  // 환경음 바닥만 서서히 floor(기본 0.12)까지 낮춤(on=true) / 되돌림. 효과음·대사는 그대로. init 전이면 기억했다가 적용
  // fade·floor는 생략·undefined·null이면 기본값(0.6초, 0.12) → 부르는 쪽은 hush(on, fade, floor) 한 줄로 넘기면 됨
  hush(on, fade, floor) { S.hush = !!on; if (on) S.hushFloor = floor ?? HUSH_FLOOR; if (E) E.hush(S.hush, fade, floor); },
  // 작은 소리 키우기(설정 boost): 컴프레서를 더 세게. init 전이면 기억했다가 적용
  setBoost(on) { S.boost = !!on; if (E) E.setBoost(S.boost); },
  // 멈춤·탭 숨김. init 전에는 조용히 무시. Promise<boolean> (실제로 바뀌었으면 true)
  suspend() { if (!E) return Promise.resolve(false); S.paused = true; try { return E.suspend(); } catch (e) { return Promise.resolve(false); } },
  resume() { if (!E) return Promise.resolve(false); S.paused = false; try { return E.resume(); } catch (e) { return Promise.resolve(false); } },
};
if (typeof window !== 'undefined') window.UNCLAIMED_AUDIO = audio;
