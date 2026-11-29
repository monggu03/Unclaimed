// 인수인계 / Unclaimed — 소리 (Audio 담당). 녹음 파일 없이 Web Audio로 전부 합성한다.
// AudioContext는 audio.init()(사용자 제스처) 안에서만 만든다. init 전 호출은 에러 없이 무시
// (볼륨·위반 단계·환경음 on/off·청자 위치 같은 상태값만 기억했다가 init 때 적용).
//
//  효과음 sfx ──┐
//  대사  vbus ──┼→ world(게임오버 페이드) → lp(게임오버 스윕) → duck(silence) → vol(0.8) → comp → limiter → makeup → softclip → 출력
//  환경음 amb ──┤                                                   ↑ 게임오버 '빨려 듦' 소리는 여기로 직접(필터·페이드를 안 탐)
//  리버브·에코 ─┘  (위치가 있는 소리는 HRTF Panner를 거쳐 버스로, 리버브 송신은 패너 앞에서)
import { ANCHORS } from './const.js';

// ── 보정값 (tests/audio.html의 T.check()로 잰 결과에 맞춤) ───────────────────
const MAKEUP = 0.406;      // 컴프레서 자동 메이크업 게인 상쇄
const REV_LV = 0.32;       // 역 공간 리버브 귀환 크기
const VOICE_NORM = 0.51;   // 대사 전체 크기 (체인 뒤에서 곱함)
const PHONE_K = 0.35, RADIO_K = 0.64; // 전화·무전 체인이 더 커지는 만큼 줄임
const NOISE_NORM = 0.55;   // 자음 잡음 / 모음 비율
const AMB = { fan: 0.011, hum: 0.0028, tunnel: 0.025, esc: 0.12 }; // 환경음 층 크기 (거의 무음)
// 소리별 크기 배율 (환경음 << 대사 < beep < stinger 가 되게, OfflineAudioContext로 잰 값에 맞춤)
const LV = { knock: 2.3, beep: 1.03, chime: 0.37, switch: 8, door: 1.3, lock: 2.6, gate: 1.7, static: 0.4, footstep: 7, stepOther: 6.3, paper: 2.5,
  flicker: 0.85, radio: 0.9, phoneRing: 0.4, phoneHang: 5.5, stinger: 3.3, gameover: 1.1, decide: 19, breath: 1.05, warn: 0.42, clunk: 1 };
const HUM_HZ = 120, HUM_LOW = 113.3; // 위반 1부터 형광등이 반음 가까이 내려감

export const PLAY_NAMES = ['knock', 'beep', 'chime', 'switch', 'door', 'gate', 'radioIn', 'radioOut', 'static', 'footstep',
  'stepOther', 'paper', 'flicker', 'phoneRing', 'phoneHang', 'stinger', 'gameover', 'decide', 'breath'];
export const EXTRA_NAMES = ['warn', 'clunk']; // warn: 1.5초 경고 저음(그림자가 부풀 때), clunk: 먼 에스컬레이터 덜컥 한 번

// 직접 쓴 4음 차임: 솔-레-시-도(G4 D5 B4 C5). 공공시설 '딩-동' 느낌, 실제 지하철 음악과 무관.
// 위반 1+: 둘째 음 레→도#(솔과 3온음이 되어 어긋나게 들림). 위반 2+: 마지막 '도'가 빠져 끝나지 않음.
const CHIME = [392.0, 587.33, 493.88, 523.25], CHIME_SHARP = 554.37, CHIME_GAP = 0.62;

const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const xyz = (p) => p == null ? null : Array.isArray(p) ? { x: +p[0] || 0, y: +p[1] || 0, z: +p[2] || 0 }
  : typeof p === 'object' ? { x: +p.x || 0, y: +p.y || 0, z: +p.z || 0 } : null;
const at3 = (a, dy = 0) => ({ x: a[0], y: a[1] + dy, z: a[2] });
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

// ── 말소리 합성: 한글 한 글자 = 음절 하나 ──────────────────────────────────────
// 성문 펄스(톱니파) → 모음별 포먼트(F1·F2·F3 밴드패스) + 자음은 필터 잡음. 리듬은 음절 박자, 억양은 어절 단위(저-고 … 끝 올림).
export const SPEAKERS = {
  cityhall: { f0: 200, range: 0.5, fin: 0.7, speed: 1.0, fs: 1.14, vol: 0.95, breath: 0.03, jit: 0.02, vib: 0.006, bright: 3600, decl: 0.1, phone: true },
  jiwoo:    { f0: 160, range: 0.55, fin: 0.6, speed: 1.08, fs: 1.1, vol: 0.49, breath: 0.16, jit: 0.025, vib: 0.005, bright: 2500, decl: 0.12 },
  senior:   { f0: 96, range: 0.65, fin: 1.0, speed: 1.35, fs: 0.92, vol: 1.1, breath: 0.2, jit: 0.03, vib: 0.004, bright: 2500, decl: 0.16, tired: 0.35 },
  control:  { f0: 128, range: 0.35, fin: 0.5, speed: 0.86, fs: 1.0, vol: 0.95, breath: 0.04, jit: 0.012, vib: 0.003, bright: 3200, decl: 0.08 },
  drunk:    { f0: 116, range: 1.25, fin: 1.2, speed: 1.45, fs: 0.96, vol: 1.0, breath: 0.14, jit: 0.07, vib: 0, wob: 0.075, wobHz: 1.3, tjit: 0.28, slur: 1.8, bright: 2300, decl: 0.1 },
  guest:    { f0: 142, range: 0, fin: 0.2, speed: 1.12, fs: 1.04, vol: 0.9, breath: 0, jit: 0, vib: 0, bright: 4200, decl: 0, metal: true, q: 1.8, even: true },
};
const U = 0.072; // 기본 음절 길이(초). 대사 길이 ≈ 글자 수 × 0.07 × speaker.speed
const ONSET = [['lax', 'k'], ['tense', 'k'], ['nasal', 'n'], ['lax', 't'], ['tense', 't'], ['liquid', 'l'], ['nasal', 'm'], ['lax', 'p'], ['tense', 'p'],
  ['fric', 's'], ['tfric', 's'], ['none', ''], ['aff', 'c'], ['taff', 'c'], ['asp', 'c'], ['asp', 'k'], ['asp', 't'], ['asp', 'p'], ['h', 'h']]; // ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ
const VOW = { a: [750, 1250, 2600], e: [500, 1850, 2600], eo: [580, 950, 2500], o: [430, 780, 2450], u: [340, 860, 2350], eu: [380, 1400, 2500], i: [290, 2250, 3000] };
const JUNG = [['a'], ['e'], ['i', 'a'], ['i', 'e'], ['eo'], ['e'], ['i', 'eo'], ['i', 'e'], ['o'], ['o', 'a'], ['o', 'e'], ['o', 'e'], ['i', 'o'],
  ['u'], ['u', 'eo'], ['u', 'e'], ['u', 'i'], ['i', 'u'], ['eu'], ['eu', 'i'], ['i']]; // ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ
const JONG = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];
const STOPS = new Set(['k', 't', 'p']), NASALS = new Set(['n', 'm', 'ng']);
const UNVOICED = new Set(['lax', 'tense', 'asp', 'fric', 'tfric', 'h', 'aff', 'taff']);
const FAST_ON = new Set(['tense', 'tfric', 'taff']), HTONE = new Set(['tense', 'tfric', 'taff', 'asp', 'fric', 'h']);
const ON_DUR = { none: 0, nasal: 0.028, liquid: 0.016, lax: 0.024, tense: 0.022, asp: 0.042, fric: 0.046, tfric: 0.056, h: 0.036, aff: 0.036, taff: 0.03 };
const BURST = { k: 1900, t: 4200, p: 900, c: 3600, s: 5600, h: 1500 };
const LOCUS = { k: 1900, t: 1700, p: 850, c: 2000, s: 1700, h: 0, n: 1550, m: 950, l: 1300 };
const CODA2ON = { k: ['lax', 'k'], t: ['lax', 't'], p: ['lax', 'p'], n: ['nasal', 'n'], m: ['nasal', 'm'], l: ['liquid', 'l'] };

function seeded(str) { // 같은 대사는 매번 같은 리듬·억양으로 (voiceDuration이 정확해짐)
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return () => { h = (h + 0x6D2B79F5) >>> 0; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function planVoice(speaker, text) {
  const sp = SPEAKERS[speaker] || SPEAKERS.control, R = seeded(speaker + '|' + text), toks = [];
  for (const ch of String(text ?? '')) {
    const c = ch.codePointAt(0);
    if (c >= 0xAC00 && c <= 0xD7A3) { const i = c - 0xAC00; toks.push({ k: 'syl', on: ONSET[Math.floor(i / 588)], v: JUNG[Math.floor((i % 588) / 28)], coda: JONG[i % 28] }); }
    else if (ch === '…' || ch === '⋯') toks.push({ k: 'pause', len: 3.5 });
    else if (ch === '.' || ch === '!' || ch === '。') toks.push({ k: 'stop', len: 2.2, fin: 'fall' });
    else if (ch === '?') toks.push({ k: 'stop', len: 2.2, fin: 'rise' });
    else if (ch === ',' || ch === '、') toks.push({ k: 'pause', len: 1.5 });
    else if (/\s/.test(ch)) toks.push({ k: 'space', len: 0.55 });
    else if (/[0-9A-Za-z]/.test(ch)) toks.push({ k: 'syl', on: ONSET[11], v: ['eo'], coda: '' });
  }
  // 문장 끝 표시 (마침표·물음표 앞 음절), 마지막 음절은 기본 내림
  for (let i = 0; i < toks.length; i++) if (toks[i].k === 'stop') {
    for (let j = i - 1; j >= 0 && toks[j].k !== 'stop'; j--) if (toks[j].k === 'syl') { toks[j].fin = toks[i].fin; break; }
  }
  const sy = toks.filter((k) => k.k === 'syl');
  if (sy.length && !sy[sy.length - 1].fin) sy[sy.length - 1].fin = 'fall';
  // 어절 나누기 + 연음·비음화·경음화(대충)
  let w = [];
  const flush = () => { w.forEach((k, i) => { k.p = i; k.wl = w.length; k.next = w[i + 1] || null; }); w = []; };
  for (const k of toks) { if (k.k === 'syl') w.push(k); else flush(); } flush();
  for (const a of sy) {
    const b = a.next; if (!b || !a.coda) continue;
    if (b.on[0] === 'none' && a.coda !== 'ng') { b.on = CODA2ON[a.coda]; a.coda = ''; }
    else if (STOPS.has(a.coda) && b.on[0] === 'nasal') a.coda = { k: 'ng', t: 'n', p: 'm' }[a.coda];
    else if (STOPS.has(a.coda) && (b.on[0] === 'lax' || b.on[0] === 'aff' || b.on[0] === 'fric')) b.on = [b.on[0] === 'lax' ? 'tense' : b.on[0] === 'aff' ? 'taff' : 'tfric', b.on[1]];
  }
  // 시간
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
  // 억양: 문장마다 서서히 내려가고(declination), 어절마다 저-고-…-끝 올림, 문장 끝은 내림/올림
  let s0 = 0;
  const sentEnds = toks.filter((k) => k.k === 'stop').map((k) => k.t).concat([total]);
  for (const k of sy) {
    while (sentEnds.length > 1 && k.t >= sentEnds[0]) s0 = sentEnds.shift();
    const rel = (k.t - s0) / Math.max(0.05, sentEnds[0] - s0), wl = k.wl, p = k.p;
    let m = p === 0 ? (HTONE.has(k.on[0]) ? 1.05 : 0.96) : p === 1 ? 1.07 : 1.05 - 0.07 * (p - 1) / Math.max(1, wl - 2);
    if (p === wl - 1 && wl > 1 && !k.fin) m = 1.06;
    m = 1 + (m - 1) * sp.range;
    const f = sp.f0 * m * (1 - sp.decl * rel) * (1 + (R() - 0.5) * 2 * sp.jit);
    k.f0s = f;
    k.f0e = k.fin === 'fall' ? f * (1 - 0.2 * sp.fin) : k.fin === 'rise' ? f * (1 + 0.25 * sp.fin) : p === wl - 1 ? f * (1 + 0.03 * sp.range) : f;
    k.a = (p === 0 ? 1 : 0.9) * (k.fin ? 0.9 : 1) * (1 - (sp.tired || 0) * rel) * (1 + (sp.jit > 0 ? (R() - 0.5) * 0.16 : 0));
  }
  return { sp, toks, total, syl: sy.length, chars: [...String(text ?? '')].length };
}
// 대사 길이(초). radio면 앞뒤 '칙' 포함. Promise도 이만큼 뒤에 resolve.
// 웅얼거리는 합성 말소리는 뺐다(플레이테스트: "목소리가 너무 이상함"). 대사는 자막으로 읽고,
// 소리는 전화·무전 잡음과 아주 작은 숨소리만. 길이는 자막을 읽을 시간(한 글자 약 0.1초).
export function readTime(text) {
  const n = [...String(text ?? '')].filter((ch) => ch.trim() && ch !== '…' && ch !== '.').length;
  return n ? Math.max(1.3, 0.6 + n * 0.1) : 1.2;
}
export function voiceDuration(speaker, text, o = {}) {
  const T = readTime(text);
  return o.radio ? 0.13 + T + 0.29 : T + 0.05;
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
    this.white = makeNoise(c, 3, 'white'); this.pink = makeNoise(c, 5, 'pink'); this.brown = makeNoise(c, 6, 'brown');
    this.staticBuf = makeStatic(c, 2); this.irBuf = makeIR(c, 2.3);
    this.humWave = c.createPeriodicWave(new Float32Array(8), new Float32Array([0, 1, 0.42, 0.2, 0.12, 0.07, 0.05, 0.03]));
    this.crushCurve = crushCurve(5); this.driveCurve = driveCurve(1.8);
    // 마스터 체인
    this.clip = c.createWaveShaper(); this.clip.curve = clipCurve(); this.clip.connect(c.destination);
    this.makeup = gn(c, MAKEUP); this.makeup.connect(this.clip);
    this.lim = comp(c, -5, 0, 20, 0.001, 0.08); this.lim.connect(this.makeup);
    this.comp = comp(c, -20, 12, 2.5, 0.006, 0.25); this.comp.connect(this.lim);
    this.vol = gn(c, clamp(o.volume ?? 0.8, 0, 1)); this.vol.connect(this.comp);
    this.duck = gn(c, 1); this.duck.connect(this.vol);
    this.lp = biq(c, 'lowpass', 20000, 0.5); this.lp.connect(this.duck);
    this.world = gn(c, 1); this.world.connect(this.lp);
    this.sfx = gn(c, 1); this.vbus = gn(c, 1); this.amb = gn(c, 1);
    for (const b of [this.sfx, this.vbus, this.amb]) b.connect(this.world);
    this.revIn = gn(c, 1); this.echoIn = gn(c, 1);
    this._buildFx();
    if (this.rt && c.createAnalyser) { this.analyser = c.createAnalyser(); this.analyser.fftSize = 2048; this.clip.connect(this.analyser); }
  }
  now() { return this.ctx.currentTime + (this.rt ? 0.015 : 0); }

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
  _panner(p) {
    const pn = this.ctx.createPanner();
    pn.panningModel = 'HRTF'; pn.distanceModel = 'inverse'; pn.refDistance = 1.5; pn.rolloffFactor = 1; pn.maxDistance = 80;
    if (pn.positionX) { pn.positionX.value = p.x; pn.positionY.value = p.y; pn.positionZ.value = p.z; } else pn.setPosition(p.x, p.y, p.z);
    return pn;
  }
  // 소리 하나의 출구: 볼륨 → (pos면 HRTF) → 버스, 리버브 송신은 거리만큼 줄임
  _dest(o, def, send = 0, k = 1, bus = this.sfx) {
    const c = this.ctx, g = gn(c, (o.volume ?? 1) * k), p = o.pos === undefined ? def : xyz(o.pos);
    let dist = 0;
    if (p) { const pn = this._panner(p); g.connect(pn); pn.connect(bus); dist = Math.hypot(p.x - this.L.x, p.y - this.L.y, p.z - this.L.z); }
    else g.connect(bus);
    if (send > 0) { const s = gn(c, send / (1 + dist * 0.06)); g.connect(s); s.connect(this.revIn); }
    if (this._gs) this._gs.push(g);
    return g;
  }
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
    const f = this['s_' + name]; if (typeof f !== 'function') return null;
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
    for (const g of h.gs) { hold(g.gain, t); g.gain.linearRampToValueAtTime(0, t + fade); }
    for (const s of h.srcs) { try { s.stop(t + fade + 0.01); } catch (e) { /* 이미 멈춤 */ } }
    this.active.delete(h);
  }
  stopAll(fade = 0.05) { for (const h of [...this.active]) this._stopH(h, fade); }

  s_knock(t, o) { // 나무 문을 손등으로 세 번: 관절 '똑' + 문판 울림 + 낮은 쿵
    const d = this._dest(o, at3(ANCHORS.officeDoorOut, 1.25), 0.3, LV.knock);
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
  s_switch(t, o) { // 조명 스위치 딸깍
    const d = this._dest(o, at3(ANCHORS.officeSwitch), 0.12, LV.switch);
    this._noise(d, t, 0.006, { f: [{ type: 'highpass', f: 2500 }], env: perc(0.45, 0.0005, 0.005) });
    this._noise(d, t, 0.03, { f: [{ type: 'bandpass', f: 850, q: 2.5 }], env: perc(0.4, 0.001, 0.025) });
    this._osc(d, t, 0.04, { f: 190, f2: 120, env: perc(0.15, 0.001, 0.035) });
    this._noise(d, t + 0.028, 0.005, { f: [{ type: 'highpass', f: 3500 }], env: perc(0.18, 0.0005, 0.004) });
    return 0.3;
  }
  s_door(t, o) { // 역무실 문. 기본은 열림(걸쇠+삐걱), {close:true} 닫힘(바람+쿵+걸쇠), {lock:true} 잠금 철컥
    const lock = o.lock || o.action === 'lock', d = this._dest(o, at3(ANCHORS.officeDoorIn, 1.0), 0.25, lock ? LV.lock : LV.door);
    if (lock) {
      this._noise(d, t, 0.02, { f: [{ type: 'bandpass', f: 2600, q: 6 }], env: perc(0.5, 0.0008, 0.018) });
      this._noise(d, t + 0.07, 0.03, { f: [{ type: 'bandpass', f: 1700, q: 5 }], env: perc(0.55, 0.0008, 0.03) });
      this._osc(d, t + 0.07, 0.06, { f: 240, f2: 150, env: perc(0.2, 0.001, 0.05) });
      return 0.4;
    }
    if (o.close || o.action === 'close') {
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
    const d = this._dest(o, at3(ANCHORS.emergencyGate, 0.8), 0.3, LV.gate), close = o.close || o.action === 'close';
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
  s_stepOther(t, o) { // 다른 사람 구두 굽 '딱' + 타일 울림 (pos)
    const d = this._dest(o, null, 0.32, LV.stepOther);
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
    this.fx.gate.gain.setValueAtTime(0, end);
    lp.setValueAtTime(20000, end + 0.15);
    w.setValueAtTime(0, end + 0.12); w.linearRampToValueAtTime(1, end + 0.2);
    if (this.rt) setTimeout(() => this._buildFx(), Math.max(0, end - this.ctx.currentTime) * 1000 + 30);
    return D + 0.2;
  }
  s_decide(t, o) { // 무언가 정해지는 순간: 아주 작은 틱 + 하이햇 같은 쉭
    const d = this._dest(o, null, 0.12, LV.decide);
    this._noise(d, t, 0.003, { f: [{ type: 'bandpass', f: 3800, q: 1.2 }], env: perc(0.22, 0.0003, 0.0025) });
    this._noise(d, t + 0.002, 0.035, { f: [{ type: 'highpass', f: 7000 }], env: perc(0.05, 0.001, 0.03) });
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
  s_warn(t, o) { // (추가) 경고 저음 스웰 {dur=1.5}
    const dur = o.dur ?? 1.5, d = this._dest(o, null, 0.1, LV.warn);
    this._osc(d, t, dur + 0.3, { f: 41, f2: 37, env: [[0, 0], [dur, 0.3], [dur + 0.3, 0]] });
    this._osc(d, t, dur + 0.3, { type: 'triangle', f: 82, f2: 76, env: [[0, 0], [dur, 0.08], [dur + 0.3, 0]] });
    this._noise(d, t, dur + 0.3, { buf: 'brown', f: [{ type: 'lowpass', f: 140 }], env: [[0, 0], [dur, 0.22], [dur + 0.3, 0]] });
    return dur + 0.4;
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
    this._escT = setTimeout(() => { if (!this.layers) return; this.clunk(); this._escLoop(); }, rnd(7000, 23000));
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
    const t = this.now() + delay, g = this.duck.gain, d = Math.max(0.1, +s || 0);
    hold(g, t); g.linearRampToValueAtTime(0.002, t + 0.04); g.setValueAtTime(0.002, t + d - 0.04); g.linearRampToValueAtTime(1, t + d - 0.01);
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

  // ── 대사 ──
  voice(speaker, text, o = {}) {
    const plan = planVoice(speaker, text), sp = plan.sp, radio = !!o.radio, phone = !radio && (o.phone ?? !!sp.phone);
    const t0 = this.now() + (o.delay || 0);
    this._col = []; this._gs = [];
    const out = this._dest({ pos: o.pos ?? null, volume: o.volume ?? 1 }, null, radio || phone ? 0 : 0.2, VOICE_NORM * (radio ? RADIO_K : phone ? PHONE_K : 1), this.vbus);
    let into = out, vt = t0;
    if (radio) { into = this._radioChain(out); this._squelch(into, t0, false); vt = t0 + 0.13; }
    else if (phone) into = this._phoneChain(out);
    const T = readTime(text), end = radio ? vt + T + 0.29 : vt + T + 0.05;
    if (radio) { this._squelch(into, vt + T + 0.03, true); this._hiss(into, t0, end - t0); }
    if (phone) this._hiss(into, vt, T + 0.05, 0.006);
    // 말소리 합성 대신: 사람 앞에서 하는 말이면 말 시작 전 아주 작은 숨 하나(손님은 숨도 안 쉰다)
    if (!radio && !phone && speaker !== 'guest') this._breathOut(into, vt + 0.02, Math.max(0.25, Math.min(0.6, T * 0.25)), 0.07 * sp.vol);
    return this._handle('voice', t0, end);
  }
  _speak(into, plan, t0) {
    const c = this.ctx, sp = plan.sp, fs = sp.fs, tEnd = t0 + plan.total + 0.08, Q = sp.q || 1, sl = sp.slur || 1;
    const osc = c.createOscillator(); osc.type = 'sawtooth';
    const pre = gn(c, 1); osc.connect(pre);
    if (sp.breath) { const n = this._loopSrc('pink', t0, tEnd), hp = biq(c, 'highpass', 900, 0.5), bg = gn(c, sp.breath * 2); n.connect(hp); hp.connect(bg); bg.connect(pre); }
    const vg = gn(c, 0); pre.connect(vg);
    const sum = gn(c, 1), F = [biq(c, 'bandpass', 500, 5 * Q), biq(c, 'bandpass', 1500, 7 * Q), biq(c, 'bandpass', 2500, 9 * Q)];
    [1.6, 1.1, 0.55].forEach((w, i) => { const g = gn(c, w); vg.connect(F[i]); F[i].connect(g); g.connect(sum); });
    const body = biq(c, 'lowpass', 320, 0.7), bdg = gn(c, 0.22); vg.connect(body); body.connect(bdg); bdg.connect(sum);
    const ns = this._loopSrc('white', t0, tEnd), nf = biq(c, 'bandpass', 3000, 1.5), ng = gn(c, 0); ns.connect(nf); nf.connect(ng); ng.connect(sum);
    const br = biq(c, 'lowpass', sp.bright, 0.5); sum.connect(br);
    let last = br;
    if (sp.metal) { // 손님: 짧은 콤 필터 울림 + 약한 링 변조 = 사람이 아닌 듯한 쇳소리
      const cd = c.createDelay(0.05), fb = gn(c, 0.55), wet = gn(c, 0.5), mix = gn(c, 1), rm = gn(c, 0.8);
      cd.delayTime.value = 0.0041; br.connect(cd); cd.connect(fb); fb.connect(cd); cd.connect(wet); br.connect(mix); wet.connect(mix); mix.connect(rm);
      this._lfo(71, 0.2, rm.gain, t0, tEnd);
      last = rm;
    }
    const og = gn(c, sp.vol); last.connect(og); og.connect(into);
    if (sp.vib) this._lfo(5.3, sp.f0 * sp.vib, osc.frequency, t0, tEnd);
    if (sp.wob) { this._lfo(sp.wobHz, sp.f0 * sp.wob, osc.frequency, t0, tEnd); this._lfo(0.47, sp.f0 * sp.wob * 0.6, osc.frequency, t0, tEnd); }
    const syl0 = plan.toks.find((k) => k.k === 'syl');
    const tf = new Track(osc.frequency, syl0.f0s, t0), tg = new Track(vg.gain, 0, t0), tB = new Track(br.frequency, sp.bright, t0);
    const tF = F.map((f, i) => new Track(f.frequency, VOW.eo[i] * fs, t0));
    const tN = new Track(ng.gain, 0, t0), tNf = new Track(nf.frequency, 3000, t0), tNq = new Track(nf.Q, 1.5, t0);
    const fset = (t, a) => tF.forEach((tr, i) => tr.to(t, a[i] * fs));
    const NZ = NOISE_NORM;
    const burst = (t, f, q, v, dur) => { tNf.set(t, f); tNq.set(t, q); tN.set(t, 0); tN.to(t + 0.002, v); tN.to(t + dur, 0); };
    for (const k of plan.toks) {
      const ts = t0 + k.t, te = ts + k.d;
      if (k.k !== 'syl') { if (k.d > 0) { tg.to(ts + Math.min(0.02, k.d * 0.5), 0); tg.set(te, 0); } continue; }
      const [kind, place] = k.on, A = k.a, nA = A * NZ;
      const cd = Math.min(ON_DUR[kind] * Math.sqrt(sp.speed), k.d * 0.45);
      const cD = k.coda ? (STOPS.has(k.coda) ? 0.2 : 0.3) * k.d : 0;
      const vs = ts + cd, ve = te - cD, Va = VOW[k.v[0]], Vb = k.v[1] ? VOW[k.v[1]] : null, V1 = Vb || Va;
      // 음높이
      tf.to(ts + 0.012, k.f0s); tf.to(te, k.f0e);
      // 포먼트: 자음 위치(locus)에서 모음으로
      if (kind === 'nasal') fset(ts + 0.008, [260, place === 'm' ? 1000 : 1550, 2350]);
      else if (LOCUS[place]) fset(ts + 0.004, [Va[0] * 0.7, (Va[1] + LOCUS[place]) / 2, Va[2]]);
      if (Vb) { fset(vs + 0.004, Va); fset(vs + (ve - vs) * 0.45 * sl, Vb); fset(ve, Vb); }
      else { fset(vs + Math.min(0.03 * sl, (ve - vs) * 0.4), Va); fset(ve, Va); }
      // 밝기 (비음은 어둡게)
      tB.to(ts + 0.005, kind === 'nasal' ? 750 : sp.bright); tB.to(vs + 0.012, sp.bright);
      // 유성음 크기
      if (kind === 'none') tg.to(ts + 0.014, A);
      else if (kind === 'nasal') { tg.to(ts + 0.01, 0.42 * A); tg.to(vs, 0.45 * A); tg.to(vs + 0.014, A); }
      else if (kind === 'liquid') { tg.to(ts + 0.008, 0.5 * A); tg.to(vs, 0.55 * A); tg.to(vs + 0.01, A); }
      else { tg.to(ts + 0.006, 0); tg.set(vs, 0); tg.to(vs + (FAST_ON.has(kind) ? 0.006 : 0.014), A); }
      tg.to(ve, 0.9 * A);
      if (NASALS.has(k.coda)) {
        const nf2 = [270, k.coda === 'm' ? 950 : k.coda === 'n' ? 1600 : 1250, 2300];
        tg.to(ve + 0.016, 0.42 * A); tg.to(te - 0.004, 0.38 * A); fset(ve + 0.016, nf2); fset(te - 0.004, nf2); tB.to(ve + 0.015, 800); tB.to(te, 800);
      } else if (k.coda === 'l') {
        const lf = [V1[0] * 0.85, V1[1] * 0.9, 1900];
        tg.to(ve + 0.012, 0.62 * A); tg.to(te - 0.004, 0.55 * A); fset(ve + 0.012, lf); fset(te - 0.004, lf); tB.to(te, sp.bright);
      } else if (STOPS.has(k.coda)) { tg.to(ve + 0.007, 0); tg.set(te, 0); tB.to(te, sp.bright); }
      else {
        const nx = k.next;
        tg.to(te, k.fin ? 0 : nx && !UNVOICED.has(nx.on[0]) ? 0.7 * A : 0.2 * A); tB.to(te, sp.bright);
      }
      // 자음 잡음
      switch (kind) {
        case 'lax': burst(ts + 0.012, BURST[place], 1.4, 0.5 * nA, 0.011); break;
        case 'tense': burst(ts + 0.015, BURST[place], 1.8, 0.65 * nA, 0.007); break;
        case 'asp': burst(ts + 0.006, BURST[place], 1.4, 0.5 * nA, 0.01); tNf.set(ts + 0.017, 1800); tNq.set(ts + 0.017, 0.6); tN.to(ts + 0.02, 0.32 * nA); tN.to(vs - 0.003, 0.2 * nA); tN.to(vs + 0.006, 0); break;
        case 'fric': tNf.set(ts, 5600); tNq.set(ts, 1.5); tN.set(ts, 0); tN.to(ts + 0.014, 0.42 * nA); tN.to(vs - 0.006, 0.38 * nA); tN.to(vs + 0.004, 0); break;
        case 'tfric': tNf.set(ts, 6200); tNq.set(ts, 2); tN.set(ts, 0); tN.to(ts + 0.012, 0.55 * nA); tN.to(vs - 0.006, 0.5 * nA); tN.to(vs + 0.004, 0); break;
        case 'h': tNf.set(ts, 1500); tNq.set(ts, 0.5); tN.set(ts, 0); tN.to(ts + 0.01, 0.3 * nA); tN.to(vs, 0.1 * nA); tN.to(vs + 0.01, 0); break;
        case 'aff': tNf.set(ts + 0.008, 3600); tNq.set(ts + 0.008, 1.8); tN.set(ts + 0.008, 0); tN.to(ts + 0.011, 0.5 * nA); tN.to(vs - 0.004, 0.3 * nA); tN.to(vs + 0.004, 0); break;
        case 'taff': tNf.set(ts + 0.01, 3800); tNq.set(ts + 0.01, 2); tN.set(ts + 0.01, 0); tN.to(ts + 0.012, 0.6 * nA); tN.to(vs - 0.003, 0.3 * nA); tN.to(vs + 0.003, 0); break;
        default: break;
      }
    }
    tg.to(t0 + plan.total + 0.02, 0);
    osc.start(t0); osc.stop(tEnd + 0.05); this._reg(osc);
  }
}

// ── 게임이 쓰는 싱글턴 ─────────────────────────────────────────────────────────
let E = null;
const S = { volume: 0.8, violation: 0, amb: false, L: null, warned: new Set() };
const wait = (sec) => new Promise((res) => setTimeout(res, Math.max(0, sec) * 1000));

export const audio = {
  init() { // 사용자 제스처 안에서 호출. 두 번째부터는 resume만
    if (E) { if (E.ctx.state === 'suspended') E.ctx.resume().catch(() => {}); return true; }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return false;
    let ctx;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { return false; }
    E = new Engine(ctx, { volume: S.volume });
    E.setViolation(S.violation, true);
    if (S.L) E.setListener(S.L[0], S.L[1]);
    if (S.amb) E.ambience(true);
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
  play(name, opts = {}) { // 반환: { stop(fade) } 또는 null(init 전·모르는 이름)
    if (!E) return null;
    if (typeof E['s_' + name] !== 'function') { if (!S.warned.has(name)) { S.warned.add(name); console.warn('[audio] 모르는 소리:', name); } return null; }
    if (name === 'gameover') S.amb = false; // 게임오버는 환경음을 끔 → 다시 하기 때 ambience(true)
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
};
if (typeof window !== 'undefined') window.UNCLAIMED_AUDIO = audio;
