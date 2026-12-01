// 인수인계 / Unclaimed — 캔버스 픽셀 텍스처 (World 담당)
// 외부 이미지 없음. 전부 작은 캔버스(대개 8~64px)에 손으로 찍고 NearestFilter로 늘린다.
// tex(name) → THREE.CanvasTexture (캐시). texDef(name) → { w, h, rep:[가로m, 세로m] | undefined, alpha, text }
// rep가 있는 것은 world UV(미터 단위 반복), 없는 것은 면 하나에 0..1로 붙는다.
// 글씨는 Galmuri(css/ui.css의 @font-face, vendor/fonts)로 찍고 알파를 문턱값으로 잘라 픽셀만 남긴다. 폰트가 늦게 오면 다시 그린다.
import * as THREE from 'three';

let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const R = (a, b) => a + rnd() * (b - a);
const RI = (a, b) => Math.floor(a + rnd() * (b - a + 1));
const pick = a => a[Math.floor(rnd() * a.length)];
const hseed = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 2147483646; return h + 1; };

// ── 색 ──
const rgb = hex => { const n = parseInt(hex.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const cl = v => Math.max(0, Math.min(255, v | 0));
export function sh(hex, k = 1, a = 1) { const [r, g, b] = rgb(hex); return a < 1 ? `rgba(${cl(r * k)},${cl(g * k)},${cl(b * k)},${a})` : `rgb(${cl(r * k)},${cl(g * k)},${cl(b * k)})`; }
const mixc = (h1, h2, t) => { const a = rgb(h1), b = rgb(h2); return `rgb(${cl(a[0] + (b[0] - a[0]) * t)},${cl(a[1] + (b[1] - a[1]) * t)},${cl(a[2] + (b[2] - a[2]) * t)})`; };
const hexOf = n => '#' + n.toString(16).padStart(6, '0');
const LINE0 = '#7a8a52', LINE0D = '#56633a', SIGNG = '#2f9e57', SIGNY = '#d8b13a';

// ── 찍기 도구 ──
const F = (x, X, Y, W, H, c) => { x.fillStyle = c; x.fillRect(X, Y, W, H); };
const P = (x, X, Y, c) => { x.fillStyle = c; x.fillRect(X | 0, Y | 0, 1, 1); };
function speck(x, X, Y, W, H, hex, n, k = 0.08) { for (let i = 0; i < n; i++) P(x, X + rnd() * W, Y + rnd() * H, sh(hex, 1 + R(-k, k))); }
function line(x, x0, y0, x1, y1, c, w = 1) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) | 0 || 1;
  for (let i = 0; i <= n; i++) { const t = i / n; F(x, Math.round(x0 + (x1 - x0) * t - (w - 1) / 2), Math.round(y0 + (y1 - y0) * t - (w - 1) / 2), w, w, c); }
}
function disc(x, cx, cy, r, c) { for (let j = -Math.ceil(r); j <= r; j++) for (let i = -Math.ceil(r); i <= r; i++) if (i * i + j * j <= r * r + 0.5) P(x, cx + i, cy + j, c); }
function ring(x, cx, cy, r, c) { for (let a = 0; a < 64; a++) P(x, Math.round(cx + Math.cos(a / 64 * 6.283) * r), Math.round(cy + Math.sin(a / 64 * 6.283) * r), c); }
// 물 얼룩: 위에서 아래로 흐른 줄
function streaks(x, W, y0, n, len, col) { for (let i = 0; i < n; i++) { const X = RI(0, W - 1), L = RI(len * 0.4, len), a = R(0.10, 0.28); for (let j = 0; j < L; j++) { if (rnd() < 0.15) continue; F(x, X + (rnd() < 0.1 ? 1 : 0), y0 + j, 1, 1, sh(col, 1, a * (1 - j / L * 0.7))); } } }
// 디더 얼룩(바닥 데칼용): 중심에서 멀수록 점이 듬성
function blot(x, cx, cy, rx, ry, col, dens = 0.85) {
  for (let j = -ry; j <= ry; j++) for (let i = -rx; i <= rx; i++) {
    const d = Math.hypot(i / rx, j / ry) + (rnd() - 0.5) * 0.35;
    if (d < 1 && rnd() < dens * (1 - d * d * 0.6)) P(x, cx + i, cy + j, col);
  }
}

// ── 글씨 ──
// 페이지 CSS(ui.css)가 이미 선언한 글꼴을 쓴다(한 번만 받음). CSS가 없는 테스트 페이지에서만 직접 FontFace로 넣는다
const FONTS = [['Galmuri11', 'Galmuri11.woff2', 12], ['Galmuri9', 'Galmuri9.woff2', 10]];
const _tc = typeof document !== 'undefined' ? document.createElement('canvas') : null;
// size: Galmuri11은 12의 배수, Galmuri9은 10의 배수일 때 가장 또렷함
function text(x, s, X, Y, size, color, o = {}) {
  const W = x.canvas.width, H = x.canvas.height;
  _tc.width = W; _tc.height = H;
  const c = _tc.getContext('2d', { willReadFrequently: true });
  c.clearRect(0, 0, W, H);
  const fam = o.font || (size % 10 === 0 && size < 24 ? 'Galmuri9' : 'Galmuri11');
  c.font = `${o.bold ? 'bold ' : ''}${size}px ${fam}, "Noto Sans CJK KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif`;
  c.textAlign = o.align || 'left'; c.textBaseline = 'top'; c.fillStyle = '#fff';
  let sx = 1;
  if (o.maxW) { const w = c.measureText(s).width; if (w > o.maxW) sx = o.maxW / w; }
  c.save(); c.translate(X, Y); c.scale(sx, o.sy || 1); c.fillText(s, 0, 0); c.restore();
  const d = c.getImageData(0, 0, W, H).data, th = o.th == null ? 96 : o.th;
  x.fillStyle = color;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (d[(j * W + i) * 4 + 3] > th && (!o.wear || rnd() > o.wear)) x.fillRect(i, j, 1, 1);
}

// ── 정의 ──
const DEFS = {};
const cache = new Map();
function def(name, w, h, opt, draw) { DEFS[name] = Object.assign({ w, h, draw }, opt || {}); }
export function texDef(name) { return DEFS[name]; }
export function texNames() { return Object.keys(DEFS); }

function paint(name, d, c) {
  const x = c.getContext('2d');
  x.imageSmoothingEnabled = false;
  x.clearRect(0, 0, d.w, d.h);
  seed = hseed(name);
  d.draw(x, d.w, d.h);
}
export function tex(name) {
  let t = cache.get(name);
  if (t) return t;
  const d = DEFS[name];
  if (!d) throw new Error('texture ' + name + ' 없음');
  const c = document.createElement('canvas'); c.width = d.w; c.height = d.h;
  paint(name, d, c);
  t = new THREE.CanvasTexture(c);
  t.name = name;
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  if (d.rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.NearestMipmapNearestFilter; t.generateMipmaps = true; }
  else { t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  t.userData.canvas = c;
  cache.set(name, t);
  return t;
}
// 폰트가 들어오면 글씨 있는 텍스처를 다시 그림
function redrawText() { for (const [name, t] of cache) { const d = DEFS[name]; if (d && d.text) { paint(name, d, t.userData.canvas); t.needsUpdate = true; } } }
function loadFont([fam, file, px]) {
  return document.fonts.load(`${px}px ${fam}`).then(got => {
    if (got.length) return true;
    if (typeof FontFace === 'undefined') return false;
    return new FontFace(fam, `url(${new URL('../vendor/fonts/' + file, import.meta.url).href})`).load().then(ff => { document.fonts.add(ff); return true; });
  }).catch(() => false);
}
export const fontsReady = (typeof document === 'undefined' || !document.fonts) ? Promise.resolve(false) :
  Promise.all(FONTS.map(loadFont)).then(r => { redrawText(); return r.some(Boolean); });

// ─────────────────────────────────────────────
// 벽·바닥·천장
// 대합실 타일벽: 4m × 3m. 아래 걸레받이, 어두운 징두리 타일(1m), 0호선 쑥색 띠, 위는 누렇게 바랜 크림 타일(25cm).
def('wallTile', 64, 48, { rep: [4, 3] }, (x, W, H) => {
  const up = '#bdb79a', gr = '#968f74';
  F(x, 0, 0, W, 29, gr);
  for (let ty = 0; ty < 29; ty += 4) for (let tx = 0; tx < W; tx += 4) {
    const k = 1 + R(-0.045, 0.035) - (rnd() < 0.06 ? 0.08 : 0);
    F(x, tx, ty, 3, Math.min(3, 29 - ty), sh(rnd() < 0.05 ? '#c7c2a8' : up, k));
  }
  speck(x, 0, 0, W, 29, '#b0aa8e', 60, 0.06);
  // 징두리(어두운 타일)
  F(x, 0, 32, W, 14, '#6f6c5f');
  for (let ty = 32; ty < 46; ty += 4) for (let tx = (ty / 4 % 2) * 2; tx < W; tx += 4) F(x, tx, ty, 3, Math.min(3, 46 - ty), sh('#8c8877', 1 + R(-0.05, 0.04)));
  // 0호선 띠(벽 띠는 쑥색을 한 톤 눌러 바램: 따뜻한 손전등 아래서 라임색으로 뜨지 않게)
  F(x, 0, 29, W, 3, '#737f55'); F(x, 0, 29, W, 1, '#7f8a63'); F(x, 0, 31, W, 1, LINE0D);
  // 걸레받이
  F(x, 0, 46, W, 2, '#45423a'); F(x, 0, 46, W, 1, '#55514a');
  // 깨진 타일 하나, 빠진 모서리
  { const tx = RI(2, 13) * 4, ty = RI(1, 5) * 4; F(x, tx, ty, 3, 3, '#8e8873'); P(x, tx + 1, ty + 1, '#6a6556'); line(x, tx, ty + 2, tx + 2, ty, '#77715f'); }
  { const tx = RI(1, 14) * 4, ty = 36; F(x, tx, ty, 2, 2, '#4e4b42'); }
  // 녹물·물 얼룩
  streaks(x, W, 0, 7, 26, '#7a6236');
  streaks(x, W, 32, 4, 12, '#4f4630');
  for (let i = 0; i < 40; i++) P(x, rnd() * W, R(40, 46), sh('#3e3b33', 1, R(0.3, 0.6)));
});
def('tileUpper', 32, 32, { rep: [2, 2] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#968f74');
  for (let ty = 0; ty < H; ty += 4) for (let tx = 0; tx < W; tx += 4) F(x, tx, ty, 3, 3, sh('#bdb79a', 1 + R(-0.045, 0.035) - (rnd() < 0.05 ? 0.07 : 0)));
  speck(x, 0, 0, W, H, '#b0aa8e', 30, 0.06);
  streaks(x, W, 0, 4, 30, '#7a6236');
});
def('floorStone', 64, 64, { rep: [4, 4] }, (x, W, H) => {
  const tones = ['#78756d', '#716e67', '#6c6a63', '#7d7a71', '#74716a'];
  F(x, 0, 0, W, H, '#56544f');
  for (let ty = 0; ty < H; ty += 8) for (let tx = 0; tx < W; tx += 8) {
    const base = pick(tones);
    F(x, tx, ty, 7, 7, base);
    for (let i = 0; i < 9; i++) P(x, tx + rnd() * 7, ty + rnd() * 7, sh(base, pick([0.82, 1.14, 1.22, 0.9])));
    if (rnd() < 0.08) line(x, tx + RI(0, 3), ty, tx + RI(3, 6), ty + 6, sh(base, 0.72));
    if (rnd() < 0.12) F(x, tx + RI(0, 4), ty + RI(0, 4), RI(2, 3), RI(1, 3), sh(base, 0.9));
  }
  for (let i = 0; i < 90; i++) P(x, rnd() * W, rnd() * H, sh('#3e3c37', 1, R(0.2, 0.5)));
});
def('ceilPanel', 32, 32, { rep: [2.4, 2.4] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#6b6c66');
  for (let ty = 0; ty < H; ty += 8) for (let tx = 0; tx < W; tx += 8) {
    const b = sh('#8d8e88', 1 + R(-0.06, 0.04));
    F(x, tx, ty, 7, 7, b);
    for (let j = 1; j < 7; j += 2) for (let i = 1 + (j % 4 === 1 ? 0 : 1); i < 7; i += 2) P(x, tx + i, ty + j, sh('#84857f', 1, 0.9));
  }
});
def('ceilStain', 32, 24, { alpha: true }, (x) => { blot(x, 16, 12, 14, 10, '#6e5a34', 0.5); blot(x, 13, 11, 7, 5, '#5a4828', 0.6); for (let a = 0; a < 40; a++) { const t = a / 40 * 6.283; P(x, 16 + Math.cos(t) * 12, 12 + Math.sin(t) * 9, '#4e3e22'); } });
def('ceilHole', 8, 8, { alpha: true }, (x) => { F(x, 0, 0, 8, 8, '#0b0b0c'); F(x, 0, 0, 8, 1, '#3a3a36'); line(x, 0, 5, 7, 3, '#262624'); P(x, 6, 6, '#1a1a1a'); });
// 역무실: 아스타일 바닥, 2단 페인트 벽, 텍스 천장
def('vinyl', 32, 32, { rep: [1.2, 1.2] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#5f604f');
  for (let ty = 0; ty < H; ty += 8) for (let tx = 0; tx < W; tx += 8) {
    const b = ((tx + ty) / 8) % 2 ? '#8b8770' : '#73766a';
    F(x, tx, ty, 7, 7, sh(b, 1 + R(-0.05, 0.03)));
    speck(x, tx, ty, 7, 7, b, 6, 0.12);
  }
  blot(x, 18, 14, 5, 4, 'rgba(160,150,120,0.35)', 0.5);
});
def('plaster', 32, 48, { rep: [2, 3] }, (x, W, H) => {
  F(x, 0, 0, W, 29, '#c4bea7'); speck(x, 0, 0, W, 29, '#c4bea7', 70, 0.05);
  F(x, 0, 29, W, 1, '#4f5a4b');
  F(x, 0, 30, W, 16, '#687864'); speck(x, 0, 30, W, 16, '#687864', 50, 0.07);
  F(x, 0, 46, W, 2, '#3b3832');
  streaks(x, W, 0, 2, 12, '#9a8756');
  blot(x, 22, 14, 2, 1, 'rgba(215,210,192,0.9)', 0.5); // 벗겨진 칠
  for (let i = 0; i < 14; i++) P(x, rnd() * W, R(36, 45), sh('#2e332c', 1, 0.6)); // 의자 긁힘
});
def('texTile', 32, 32, { rep: [1.2, 1.2] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#b4af9e');
  for (let i = 0; i < W; i += 8) { F(x, i, 0, 1, H, '#979283'); F(x, 0, i, W, 1, '#979283'); }
  for (let i = 0; i < 120; i++) P(x, rnd() * W, rnd() * H, '#9e998a');
});
def('concrete', 32, 32, { rep: [2, 2] }, (x, W, H) => { F(x, 0, 0, W, H, '#55534e'); speck(x, 0, 0, W, H, '#55534e', 220, 0.14); streaks(x, W, 0, 5, 30, '#3a372f'); });
def('tunnel', 32, 32, { rep: [3, 3] }, (x, W, H) => { F(x, 0, 0, W, H, '#2a2927'); speck(x, 0, 0, W, H, '#2a2927', 160, 0.2); F(x, 0, 0, 1, H, '#1c1b1a'); F(x, 16, 0, 1, H, '#1f1e1c'); streaks(x, W, 0, 6, 32, '#141311'); });
def('track', 32, 32, { rep: [1.2, 1.2] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#37332e');
  for (let i = 0; i < 420; i++) P(x, rnd() * W, rnd() * H, pick(['#2a2723', '#46413a', '#524d46', '#302c28', '#3d3934']));
  for (const sx of [3, 19]) { F(x, sx, 0, 6, H, '#57544e'); F(x, sx, 0, 1, H, '#47443f'); F(x, sx + 5, 0, 1, H, '#3f3c37'); speck(x, sx, 0, 6, H, '#57544e', 20, 0.1); }
});
def('rail', 8, 8, { rep: [1, 1] }, (x, W, H) => { F(x, 0, 0, W, H, '#4c4a48'); F(x, 0, 0, W, 2, '#8a8986'); speck(x, 0, 2, W, 6, '#4c4a48', 10, 0.2); });
def('edge', 16, 16, { rep: [0.6, 0.6] }, (x, W, H) => { F(x, 0, 0, W, H, '#a29f94'); speck(x, 0, 0, W, H, '#a29f94', 40, 0.1); F(x, 15, 0, 1, H, '#77746b'); });
def('tactile', 16, 16, { rep: [0.3, 0.3] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#b8973a');
  for (let j = 1; j < H; j += 4) for (let i = 1; i < W; i += 4) { F(x, i, j, 2, 2, '#c9a845'); P(x, i, j, '#d9ba58'); P(x, i + 1, j + 1, '#94772a'); }
  for (let i = 0; i < 18; i++) P(x, rnd() * W, rnd() * H, sh('#5a4a22', 1, 0.6));
});
def('stepTread', 16, 8, {}, (x, W, H) => {
  F(x, 0, 0, W, H, '#76736b'); speck(x, 0, 2, W, 6, '#76736b', 20, 0.1);
  F(x, 0, 0, W, 2, '#35332f'); for (let i = 0; i < W; i += 2) P(x, i, 0, '#4a4740');
  for (let i = 0; i < 6; i++) P(x, rnd() * W, R(5, 8), sh('#3a3833', 1, 0.6));
});
def('stepRiser', 16, 8, {}, (x, W, H) => { F(x, 0, 0, W, H, '#605d56'); speck(x, 0, 0, W, H, '#605d56', 16, 0.1); F(x, 0, H - 1, W, 1, '#47453f'); });
def('metal', 8, 8, { rep: [0.5, 0.5] }, (x, W, H) => { F(x, 0, 0, W, H, '#8b8e8c'); for (let i = 0; i < W; i++) F(x, i, 0, 1, H, sh('#8b8e8c', 1 + R(-0.06, 0.06))); });
def('darkMetal', 8, 8, { rep: [0.5, 0.5] }, (x, W, H) => { F(x, 0, 0, W, H, '#38393b'); speck(x, 0, 0, W, H, '#38393b', 14, 0.15); });
def('shutter', 32, 32, { rep: [1, 1] }, (x, W, H) => {
  for (let j = 0; j < H; j++) F(x, 0, j, W, 1, ['#56574f', '#97988f', '#888981', '#75766e'][j % 4]);
  for (let i = 0; i < 6; i++) { const cx = RI(0, W), cy = RI(0, H); blot(x, cx, cy, RI(1, 3), RI(1, 2), pick(['#7a5434', '#8a6040', '#6a4a30']), 0.7); }
  streaks(x, W, 0, 6, 32, '#5a4428');
});
def('glass', 32, 32, { rep: [1.6, 1.2], alpha: true }, (x, W, H) => {
  F(x, 0, 0, W, H, 'rgba(150,170,180,0.05)');
  for (let i = 0; i < 5; i++) blot(x, RI(0, W), RI(0, H), RI(1, 3), RI(1, 2), 'rgba(205,205,190,0.10)', 0.35);
  for (let i = 0; i < 3; i++) line(x, RI(0, W), RI(0, H), RI(0, W), RI(0, H), 'rgba(210,210,200,0.08)');
  F(x, 0, H - 2, W, 2, 'rgba(180,175,160,0.12)');
});
// 바닥 데칼(알파 문턱, 디더 얼룩)
def('stain0', 32, 32, { alpha: true }, (x) => { blot(x, 16, 16, 13, 9, '#5a554a', 0.42); blot(x, 13, 15, 7, 5, '#4d483e', 0.5); });
def('stain1', 32, 32, { alpha: true }, (x) => { blot(x, 16, 16, 10, 12, '#5c5649', 0.38); blot(x, 19, 11, 4, 4, '#4a453a', 0.5); });
def('stain2', 32, 32, { alpha: true }, (x) => { for (let i = 0; i < 4; i++) blot(x, RI(8, 24), RI(8, 24), RI(2, 5), RI(2, 4), '#55503f', 0.45); });
def('drain', 8, 8, { alpha: true }, (x) => { disc(x, 3.5, 3.5, 3.4, '#3c3d3b'); for (let i = 1; i < 7; i += 2) F(x, 1, i, 6, 1, '#121212'); });

// ─────────────────────────────────────────────
// 표지·글씨
function badge0(x, cx, cy, r) { disc(x, cx, cy, r, LINE0); ring(x, cx, cy, r, LINE0D); text(x, '0', cx - 2, cy - 4, 10, '#f2f0e6', { font: 'Galmuri9' }); }
def('stationSign', 128, 48, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#e1ded2');
  for (let i = 0; i < 180; i++) P(x, rnd() * W, rnd() * H, sh('#d3cfbf', 1, 0.8));
  F(x, 0, 0, W, 3, LINE0); F(x, 0, 3, W, 1, LINE0D);
  // 아래 띠: 이전역 ◀ | ▶ 다음역 (이름은 닳아 못 읽음)
  F(x, 0, 39, W, 9, LINE0); F(x, 0, 39, W, 1, LINE0D);
  for (const [ax, dir] of [[4, -1], [W - 5, 1]]) for (let k = 0; k < 4; k++) F(x, ax + dir * k, 43 - k, 1, k * 2 + 1, '#ecebe2');
  text(x, '은행골', 12, 39, 10, 'rgba(236,235,226,0.55)', { wear: 0.6 });
  text(x, '새재', W - 34, 39, 10, 'rgba(236,235,226,0.55)', { wear: 0.6 });
  F(x, W / 2, 41, 1, 6, '#c8ccb4');
  badge0(x, 13, 16, 7);
  text(x, '솔고개', 62, 5, 24, '#1c1e21', { align: 'center' });
  text(x, '松峴', 110, 9, 12, '#3b3d41', { align: 'center' });
  text(x, 'Solgogae', 62, 28, 10, '#2e3034', { align: 'center', font: 'Galmuri9' });
  for (let i = 0; i < 26; i++) P(x, rnd() * W, 4 + rnd() * 34, sh('#bdb8a4', 1, 0.9));
});
def('exitSign', 32, 16, {}, (x, W, H) => {
  F(x, 0, 0, W, H, SIGNG); F(x, 0, 0, W, 1, '#3fb56a'); F(x, 0, H - 1, W, 1, '#22783f');
  F(x, 3, 2, 8, 12, '#f1f7ee'); F(x, 4, 3, 6, 11, '#1d5f35');                 // 문
  const w = '#f1f7ee';
  F(x, 19, 2, 3, 3, w);                                                         // 머리
  line(x, 19, 6, 16, 10, w, 2);                                                 // 몸통
  line(x, 18, 7, 14, 7, w); line(x, 14, 7, 12, 9, w);                           // 앞팔
  line(x, 19, 7, 22, 9, w); line(x, 22, 9, 24, 8, w);                           // 뒷팔
  line(x, 16, 10, 12, 12, w, 2); line(x, 12, 12, 11, 14, w);                    // 앞다리
  line(x, 17, 10, 20, 12, w, 2); line(x, 20, 12, 23, 13, w);                    // 뒷다리
  F(x, 26, 6, 4, 1, w); F(x, 26, 9, 4, 1, w);
});
def('exitGuide', 32, 12, {}, (x, W, H) => {
  F(x, 0, 0, W, H, SIGNG);
  const w = '#f1f7ee';
  F(x, 6, 1, 2, 2, w); line(x, 6, 4, 4, 7, w, 2); line(x, 6, 5, 9, 6, w); line(x, 5, 5, 2, 6, w);
  line(x, 4, 7, 2, 10, w); line(x, 5, 7, 8, 10, w);
  F(x, 13, 5, 13, 2, w); for (let k = 0; k < 4; k++) F(x, 26 + k, 2 + k, 1, 8 - k * 2, w);
});
def('guideNavy', 72, 16, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#23304a'); F(x, 0, H - 1, W, 1, '#151d2e');
  badge0(x, 8, 8, 5);
  text(x, '타는 곳', 17, 2, 12, '#eef0ea');
  const a = '#eef0ea'; F(x, 63, 2, 2, 7, a); for (let k = 0; k < 4; k++) F(x, 61 + k, 9 + k, 6 - k * 2, 1, a);
});
def('guideYellow', 80, 16, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#c7a23a'); F(x, 0, H - 1, W, 1, '#8f7426');
  for (let i = 0; i < 30; i++) P(x, rnd() * W, rnd() * H, sh('#c7a23a', 1.08));
  text(x, '나가는 곳', 5, 2, 12, '#1c1b17');
  const a = '#1c1b17'; F(x, 71, 6, 2, 8, a); for (let k = 0; k < 4; k++) F(x, 69 + k, 6 - k, 6 - k * 2, 1, a);
});
def('officePlate', 40, 12, { text: true }, (x, W, H) => { F(x, 0, 0, W, H, '#25334c'); F(x, 0, 0, W, 1, '#3b4a66'); text(x, '역무실', 20, 1, 10, '#e9ebe4', { align: 'center', font: 'Galmuri9' }); });
def('chainSign', 48, 24, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#b02a22'); F(x, 1, 1, W - 2, H - 2, '#e3dfd2');
  for (let i = 0; i < 30; i++) P(x, R(1, W - 1), R(1, H - 1), sh('#cfc9b8', 1, 0.8));
  text(x, '야간', W / 2, 2, 10, '#a3241d', { align: 'center', font: 'Galmuri9' });
  text(x, '출입 통제', W / 2, 12, 10, '#a3241d', { align: 'center', font: 'Galmuri9', maxW: W - 4 });
  F(x, 22, 0, 4, 1, '#55524c');
});
def('paperInspect', 24, 32, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#e2dece'); for (let i = 0; i < 40; i++) P(x, rnd() * W, rnd() * H, '#d2cdbb');
  F(x, 0, 0, 5, 2, 'rgba(225,215,160,0.9)'); F(x, W - 5, 0, 5, 2, 'rgba(225,215,160,0.9)');
  text(x, '점검', W / 2, 3, 10, '#1d1d1d', { align: 'center', font: 'Galmuri9' });
  text(x, '중', W / 2, 13, 10, '#1d1d1d', { align: 'center', font: 'Galmuri9' });
  for (let j = 24; j < 30; j += 2) F(x, 3, j, RI(12, 18), 1, '#8a877e');
  streaks(x, W, 0, 3, 18, '#a69a70');
});
// 가짜 광고(바랜 치과 · 학원). 모델 얼굴은 흐림.
function blurFace(x, cx, cy, rx, ry, skin, hair) {
  const c = document.createElement('canvas'); c.width = x.canvas.width; c.height = x.canvas.height;
  const g = c.getContext('2d');
  g.fillStyle = hair; g.beginPath(); g.ellipse(cx, cy - 2, rx + 3, ry + 3, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = skin; g.beginPath(); g.ellipse(cx, cy + 1, rx, ry, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = sh('#5a3a30', 1, 0.35); g.fillRect(cx - 3, cy + 5, 6, 2);
  x.save(); x.filter = 'blur(1.6px)'; x.drawImage(c, 0, 0); x.restore();
}
def('adDentist', 40, 56, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#b9cfd4');
  for (let j = 0; j < H; j++) F(x, 0, j, W, 1, mixc('#c9dadc', '#a9c2c6', j / H));
  blurFace(x, 20, 20, 8, 10, '#e1cbb9', '#4a3a32');
  F(x, 0, 36, W, 20, '#e9ece6');
  text(x, '새솔치과', 20, 38, 10, '#3d6d92', { align: 'center', font: 'Galmuri9', maxW: W - 2 });
  text(x, '임플란트', 20, 47, 10, '#7a96aa', { align: 'center', font: 'Galmuri9', maxW: W - 6, wear: 0.25 });
  F(x, 0, 0, W, H, 'rgba(245,240,215,0.28)');
  streaks(x, W, 0, 5, 40, '#9a8a5a');
});
def('adAcademy', 40, 56, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#e7e2d2');
  F(x, 0, 0, W, 12, '#3f4f7a');
  text(x, '명문학원', 20, 1, 10, '#f0eee6', { align: 'center', font: 'Galmuri9', maxW: W - 2 });
  blurFace(x, 13, 28, 7, 9, '#dcc4b0', '#22201f');
  text(x, '합격', 30, 18, 10, '#b23a30', { align: 'center', font: 'Galmuri9' });
  text(x, '수학', 30, 30, 10, '#3f4f7a', { align: 'center', font: 'Galmuri9' });
  F(x, 2, 44, W - 4, 1, '#3f4f7a');
  for (let j = 47; j < 54; j += 3) F(x, 4, j, RI(18, 30), 1, '#8d8a80');
  F(x, 0, 0, W, H, 'rgba(250,245,220,0.30)');
  streaks(x, W, 0, 5, 50, '#9a8a5a');
});
def('lightbox', 8, 8, {}, (x, W, H) => { F(x, 0, 0, W, H, '#6e706c'); F(x, 0, 0, W, 1, '#8a8c88'); });
def('toiletSignM', 16, 16, {}, (x, W, H) => { F(x, 0, 0, W, H, '#2b3a55'); const w = '#e8eae4'; F(x, 7, 2, 3, 3, w); F(x, 6, 6, 5, 5, w); F(x, 6, 11, 2, 4, w); F(x, 9, 11, 2, 4, w); });
def('toiletSignW', 16, 16, {}, (x, W, H) => { F(x, 0, 0, W, H, '#55303a'); const w = '#e8eae4'; F(x, 7, 2, 3, 3, w); for (let k = 0; k < 6; k++) F(x, 8 - (k >> 1) - 1, 6 + k, 3 + (k >> 1) * 2, 1, w); F(x, 6, 12, 2, 3, w); F(x, 9, 12, 2, 3, w); });

// ─────────────────────────────────────────────
// 설비
def('gateSide', 32, 24, {}, (x, W, H) => {
  F(x, 0, 0, W, H, '#a3a5a2'); for (let i = 0; i < W; i++) F(x, i, 0, 1, 20, sh('#a3a5a2', 1 + R(-0.05, 0.05)));
  F(x, 0, 0, W, 1, '#c3c5c1'); F(x, 2, 6, W - 4, 2, '#2c3034'); F(x, 3, 6, 4, 2, '#3a1f1c');
  F(x, 0, 20, W, 4, '#353532'); F(x, 0, 20, W, 1, '#4a4a46');
  for (let i = 0; i < 20; i++) P(x, rnd() * W, R(14, 20), sh('#5a5a55', 1, 0.5));
});
def('gateTop', 16, 32, {}, (x, W, H) => {
  F(x, 0, 0, W, H, '#b0b2ae'); speck(x, 0, 0, W, H, '#b0b2ae', 20, 0.05);
  F(x, 3, 2, 10, 9, '#24303a'); F(x, 5, 4, 6, 4, '#5f7a8c'); F(x, 6, 5, 4, 2, '#8eaabb'); P(x, 12, 10, '#5a1612');
  F(x, 4, H - 7, 8, 4, '#2a2f34');
});
def('gateEnd', 8, 24, {}, (x, W, H) => { F(x, 0, 0, W, H, '#9fa19e'); F(x, 1, 3, 6, 5, '#141414'); disc(x, 3.5, 5.5, 1.6, '#5b1814'); F(x, 0, 20, W, 4, '#353532'); });
def('gateFlap', 16, 8, {}, (x, W, H) => { F(x, 0, 0, W, H, '#3b4249'); F(x, 0, 0, W, 1, '#59626b'); F(x, 0, H - 1, W, 1, '#2a2f34'); F(x, 2, 3, 6, 1, '#4a525a'); });
def('emGate', 32, 20, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#a5a7a3'); F(x, 2, 2, W - 4, H - 4, '#2c363f');
  for (let i = 0; i < 6; i++) line(x, 4 + i * 4, 3, 2 + i * 4, 6, 'rgba(120,140,150,0.35)');
  for (let i = 2; i < W - 2; i++) F(x, i, 11, 1, 3, ((i >> 1) % 2) ? '#d1ac35' : '#1e1e1c');
  text(x, '비상', 16, 3, 10, '#e6e2d4', { align: 'center', font: 'Galmuri9', th: 120 });
});
def('railing', 16, 16, { rep: [1, 1], alpha: true }, (x, W, H) => { F(x, 0, 0, W, 2, '#9a9d9a'); F(x, 0, 0, W, 1, '#c0c2bf'); F(x, 0, 8, W, 1, '#878a87'); F(x, 0, 14, W, 2, '#6f726f'); F(x, 0, 0, 2, H, '#8f928f'); });
def('ticketFront', 32, 56, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#9c9e95'); speck(x, 0, 0, W, H, '#9c9e95', 40, 0.05);
  F(x, 1, 1, W - 2, 10, '#33435a'); text(x, '승차권', 16, 1, 10, '#e5e6e0', { align: 'center', font: 'Galmuri9' });
  F(x, 4, 13, 24, 13, '#2a2d2c'); F(x, 5, 14, 22, 11, '#121819'); P(x, 7, 15, '#3c4a4e'); P(x, 8, 15, '#3c4a4e');
  for (let j = 0; j < 2; j++) for (let i = 0; i < 4; i++) { F(x, 5 + i * 6, 29 + j * 4, 4, 2, '#c9c5b6'); F(x, 5 + i * 6, 31 + j * 4, 4, 1, '#5d5f58'); }
  F(x, 24, 38, 3, 4, '#262624'); F(x, 5, 38, 14, 2, '#262624');
  F(x, 7, 46, 18, 5, '#161616'); F(x, 7, 46, 18, 1, '#3c3c3a');
  F(x, 0, 52, W, 4, '#5f6058');
  for (let i = 0; i < 20; i++) P(x, rnd() * W, R(40, 52), sh('#4a4b45', 1, 0.6));
});
def('chargerFront', 32, 56, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#8f9a98'); speck(x, 0, 0, W, H, '#8f9a98', 40, 0.05);
  F(x, 1, 1, W - 2, 10, LINE0D); text(x, '충전', 16, 1, 10, '#eeeee6', { align: 'center', font: 'Galmuri9' });
  F(x, 4, 13, 24, 15, '#232726');
  F(x, 9, 31, 14, 9, '#2a2f33'); F(x, 12, 33, 8, 5, '#6c8796');
  F(x, 6, 43, 20, 2, '#232323'); F(x, 0, 52, W, 4, '#5a6160');
});
def('screenGlow', 16, 12, {}, (x, W, H) => { F(x, 0, 0, W, H, '#1d2a44'); for (let j = 2; j < H - 1; j += 2) F(x, 2, j, RI(5, 12), 1, '#3e5684'); F(x, 0, 0, W, 1, '#2a3a5c'); });
def('machineSide', 16, 32, { rep: [0.6, 1.7] }, (x, W, H) => { F(x, 0, 0, W, H, '#8c8e86'); speck(x, 0, 0, W, H, '#8c8e86', 30, 0.06); for (let j = 4; j < 10; j += 2) F(x, 4, j, 8, 1, '#5c5e58'); F(x, 0, H - 2, W, 2, '#55564f'); });
def('benchSeat', 32, 8, { rep: [1, 0.25] }, (x, W, H) => { for (let j = 0; j < H; j++) F(x, 0, j, W, 1, j % 2 ? '#6c6f6e' : '#a2a5a3'); speck(x, 0, 0, W, H, '#8a8d8b', 20, 0.15); });
def('elevDoor', 32, 48, {}, (x, W, H) => {
  F(x, 0, 0, W, H, '#8a8d8d'); for (let i = 0; i < W; i++) F(x, i, 0, 1, H, sh('#8a8d8d', 1 + R(-0.06, 0.06)));
  F(x, 15, 0, 2, H, '#3c3e3f'); F(x, 16, 0, 1, H, '#6c6f70');
  for (let i = 0; i < 40; i++) P(x, rnd() * W, R(30, 48), sh('#5c5e5f', 1, 0.6));
  F(x, 0, H - 1, W, 1, '#4a4c4c');
});
def('elevPanel', 8, 16, {}, (x, W, H) => { F(x, 0, 0, W, H, '#9a9c9a'); F(x, 2, 4, 4, 3, '#4a4c4c'); F(x, 2, 9, 4, 3, '#4a4c4c'); P(x, 3, 5, '#2a2a2a'); P(x, 3, 10, '#2a2a2a'); });
def('toiletDoor', 24, 48, {}, (x, W, H) => {
  F(x, 0, 0, W, H, '#9d977f'); speck(x, 0, 0, W, H, '#9d977f', 40, 0.06);
  F(x, 2, 2, W - 4, H - 4, '#a8a28a'); F(x, 19, 24, 3, 2, '#c8c8c0');
  F(x, 6, 12, 12, 9, '#e0dccc'); for (let j = 14; j < 20; j += 2) F(x, 8, j, 8, 1, '#4a4842'); F(x, 14, 17, 3, 3, 'rgba(170,40,30,0.7)');
  F(x, 0, 42, W, 6, '#6f6a58');
});
def('locker', 16, 32, { rep: [0.55, 1.85] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#717a71'); F(x, 0, 0, 1, H, '#4c534c'); F(x, W - 1, 0, 1, H, '#5a625a');
  for (let j = 3; j < 8; j += 2) F(x, 4, j, 8, 1, '#3e443e');
  F(x, 4, 10, 6, 2, '#d8d4c4'); F(x, 12, 15, 1, 4, '#c0c2bc');
  speck(x, 0, 0, W, H, '#717a71', 20, 0.08); F(x, 0, H - 2, W, 2, '#3c403b');
});
def('filing', 16, 32, {}, (x, W, H) => {
  F(x, 0, 0, W, H, '#7a7d72');
  for (let k = 0; k < 4; k++) { const y = 1 + k * 8; F(x, 1, y, W - 2, 7, '#868a7e'); F(x, 1, y + 6, W - 2, 1, '#55584f'); F(x, 6, y + 2, 4, 1, '#bfc0b8'); F(x, 6, y + 4, 4, 1, '#d6d2c2'); }
});
def('deskTop', 16, 16, { rep: [0.8, 0.8] }, (x, W, H) => { F(x, 0, 0, W, H, '#7b6247'); for (let j = 0; j < H; j += 3) F(x, 0, j, W, 1, '#6d5640'); speck(x, 0, 0, W, H, '#7b6247', 20, 0.1); });
def('deskSide', 8, 8, { rep: [0.5, 0.5] }, (x, W, H) => { F(x, 0, 0, W, H, '#75776d'); speck(x, 0, 0, W, H, '#75776d', 10, 0.08); });
def('deskFront', 16, 16, {}, (x, W, H) => { F(x, 0, 0, W, H, '#75776d'); for (let k = 0; k < 3; k++) { F(x, 1, 1 + k * 5, W - 2, 4, '#7f8176'); F(x, 6, 2 + k * 5, 4, 1, '#b7b8b0'); F(x, 1, 4 + k * 5, W - 2, 1, '#55574f'); } });
def('sofa', 8, 8, { rep: [0.4, 0.4] }, (x, W, H) => { F(x, 0, 0, W, H, '#4c3a2d'); speck(x, 0, 0, W, H, '#4c3a2d', 14, 0.15); P(x, 2, 3, '#6a5442'); line(x, 4, 5, 6, 6, '#3a2b20'); });
def('chairFab', 8, 8, { rep: [0.3, 0.3] }, (x, W, H) => { F(x, 0, 0, W, H, '#2e3542'); speck(x, 0, 0, W, H, '#2e3542', 20, 0.2); });
def('crtBody', 8, 8, { rep: [0.3, 0.3] }, (x, W, H) => { F(x, 0, 0, W, H, '#aea78f'); speck(x, 0, 0, W, H, '#aea78f', 8, 0.06); });
def('crtFront', 32, 24, {}, (x, W, H) => { F(x, 0, 0, W, H, '#b0a991'); F(x, 2, 2, W - 4, H - 6, '#3a3a36'); F(x, 3, 3, W - 6, H - 8, '#151617'); F(x, 26, 20, 2, 1, '#3a8a4a'); F(x, 4, 20, 3, 1, '#8d877a'); F(x, 8, 20, 3, 1, '#8d877a'); });
def('noSignal', 32, 18, {}, (x, W, H) => { F(x, 0, 0, W, H, '#0e1215'); for (let j = 0; j < H; j += 2) F(x, 0, j, W, 1, '#13181c'); });
def('clipboard', 16, 24, {}, (x, W, H) => {
  F(x, 0, 0, W, H, '#77563a'); F(x, 2, 3, W - 4, H - 4, '#d8d3c1');
  F(x, 5, 0, 6, 3, '#a8aaa6'); F(x, 6, 1, 4, 1, '#d1d3cf');
  for (let j = 6; j < 21; j += 2) F(x, 3, j, RI(7, 10), 1, j === 16 ? '#6a6a66' : '#77766f');
  F(x, 3, 17, 8, 1, '#b8352a'); F(x, 3, 21, 6, 1, '#55554f');
});
def('journal', 16, 24, {}, (x, W, H) => { F(x, 0, 0, W, H, '#2d3a30'); F(x, 0, 0, 2, H, '#1f2922'); F(x, 4, 4, 9, 6, '#d6d0bb'); F(x, 5, 6, 7, 1, '#3a3a36'); F(x, 5, 8, 5, 1, '#5a5a54'); speck(x, 2, 0, W - 2, H, '#2d3a30', 18, 0.15); });
def('radio', 8, 16, {}, (x, W, H) => { F(x, 0, 0, W, H, '#1c1d1f'); F(x, 1, 2, 6, 2, '#4d6a4a'); for (let j = 6; j < 11; j += 2) F(x, 1, j, 6, 1, '#2c2d30'); F(x, 3, 12, 2, 2, '#7a2a22'); });
def('gateBtn', 16, 16, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#85877f'); F(x, 1, 1, W - 2, 4, '#d9d3bf'); F(x, 3, 2, 10, 1, '#4a4842');
  disc(x, 7.5, 10, 3.2, '#5a1612'); F(x, 12, 8, 2, 2, '#1e5a2a'); F(x, 12, 11, 2, 2, '#5a1a16');
});
def('switchPlate', 8, 12, {}, (x, W, H) => { F(x, 0, 0, W, H, '#d4cdb8'); F(x, 0, H - 1, W, 1, '#a49d88'); F(x, 2, 3, 2, 6, '#bdb5a0'); F(x, 5, 3, 2, 6, '#bdb5a0'); F(x, 2, 3, 2, 3, '#e4dfcf'); F(x, 5, 3, 2, 3, '#e4dfcf'); });
def('clock', 32, 32, { alpha: true }, (x, W, H) => {
  disc(x, 15.5, 15.5, 15.2, '#26272a'); disc(x, 15.5, 15.5, 13.2, '#e2ddcf');
  for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2, r0 = k % 3 ? 11.2 : 10.2; line(x, 15.5 + Math.sin(a) * r0, 15.5 - Math.cos(a) * r0, 15.5 + Math.sin(a) * 12.4, 15.5 - Math.cos(a) * 12.4, '#2a2a2a'); }
  blot(x, 20, 9, 4, 3, 'rgba(160,140,90,0.4)', 0.5);
});
def('doorOut', 32, 64, {}, (x, W, H) => {
  F(x, 0, 0, W, H, '#6b716e'); speck(x, 0, 0, W, H, '#6b716e', 50, 0.06);
  F(x, 3, 4, W - 6, 24, '#727875'); F(x, 3, 32, W - 6, 22, '#727875'); F(x, 3, 28, W - 6, 1, '#555b58');
  F(x, 23, 31, 6, 2, '#c3c5c0'); F(x, 26, 34, 2, 2, '#9fa19c');
  F(x, 0, 56, W, 8, '#5a5f5c'); for (let i = 0; i < 26; i++) P(x, rnd() * W, R(54, 64), sh('#3e423f', 1, 0.7));
});
def('doorIn', 32, 64, {}, (x, W, H) => {
  F(x, 0, 0, W, H, '#6f7572'); speck(x, 0, 0, W, H, '#6f7572', 40, 0.06);
  F(x, 3, 4, W - 6, 24, '#767c79'); F(x, 3, 32, W - 6, 22, '#767c79');
  F(x, 3, 31, 6, 2, '#c3c5c0'); F(x, 4, 34, 2, 2, '#9fa19c');
  F(x, 10, 10, 12, 14, '#dcd7c6'); for (let j = 13; j < 22; j += 2) F(x, 12, j, RI(5, 8), 1, '#5a5953');
  F(x, 0, 56, W, 8, '#5d625f');
});
def('notice', 32, 24, {}, (x, W, H) => {
  F(x, 0, 0, W, H, '#5d4a33'); F(x, 1, 1, W - 2, H - 2, '#9a7b52'); speck(x, 1, 1, W - 2, H - 2, '#9a7b52', 50, 0.15);
  for (const [px, py, pw, ph, pc] of [[3, 3, 8, 11, '#dcd7c6'], [13, 2, 7, 9, '#d8cf9c'], [22, 4, 7, 10, '#dcd7c6'], [12, 13, 9, 8, '#d1ccbb']]) {
    F(x, px, py, pw, ph, pc); for (let j = py + 2; j < py + ph - 1; j += 2) F(x, px + 1, j, RI(3, pw - 2), 1, '#6a6860'); P(x, px + pw / 2, py, '#a32a22');
  }
});
def('cctvBody', 8, 8, {}, (x, W, H) => { F(x, 0, 0, W, H, '#c4c4be'); F(x, 0, 0, W, 1, '#dcdcd6'); F(x, 0, H - 1, W, 1, '#8c8c86'); });
def('cctvLens', 8, 8, {}, (x, W, H) => { F(x, 0, 0, W, H, '#b5b5af'); disc(x, 3.5, 3.5, 2.8, '#141416'); P(x, 2, 2, '#4a5a6a'); });
def('fluoro', 16, 4, {}, (x, W, H) => { F(x, 0, 0, W, H, '#c8ccd4'); F(x, 1, 1, W - 2, 2, '#ffffff'); F(x, 0, 0, 1, H, '#8a8c90'); F(x, W - 1, 0, 1, H, '#8a8c90'); });
def('fixture', 8, 8, {}, (x, W, H) => { F(x, 0, 0, W, H, '#7a7c79'); F(x, 0, 0, W, 1, '#5c5e5b'); });
def('phone', 8, 8, { rep: [0.2, 0.2] }, (x, W, H) => { F(x, 0, 0, W, H, '#1d1d1e'); P(x, 2, 2, '#38383a'); });
def('ceramic', 8, 8, { rep: [0.3, 0.3] }, (x, W, H) => { F(x, 0, 0, W, H, '#c9c5b8'); speck(x, 0, 0, W, H, '#c9c5b8', 6, 0.06); });
def('bin', 8, 8, { rep: [0.4, 0.4] }, (x, W, H) => { F(x, 0, 0, W, H, '#4d544b'); for (let i = 0; i < W; i += 2) F(x, i, 0, 1, H, '#3d433c'); });
def('signal', 4, 4, {}, (x, W, H) => { F(x, 0, 0, W, H, '#120807'); F(x, 1, 1, 2, 2, '#c42a22'); });
// 음료 자판기(바랜 적갈색 몸통, 불 켜진 진열창): 앞면은 world의 glow 재질로 어둠 속에서도 약하게 빛남
def('vendFront', 32, 56, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#5e2724'); speck(x, 0, 0, W, H, '#5e2724', 50, 0.1);
  F(x, 0, 0, W, 1, '#7a3a34'); F(x, 0, 0, 1, H, '#4a1e1c'); F(x, W - 1, 0, 1, H, '#4a1e1c');
  F(x, 2, 1, W - 4, 10, '#2a1412'); text(x, '음료', 16, 1, 10, '#d9cdb0', { align: 'center', font: 'Galmuri9' });
  // 진열창: 바랜 캔 세 줄, 줄마다 가격표와 버튼
  F(x, 2, 12, W - 4, 25, '#9aa6a2'); F(x, 3, 13, W - 6, 23, '#c9d2cc');
  const cans = ['#8a3e34', '#3e5a74', '#b89650', '#56704a', '#cfc6b2', '#6a4a6a', '#a8603c'];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) {
    const cx = 4 + c * 5, cy = 14 + r * 7, col = cans[(r * 5 + c * 3) % cans.length];
    F(x, cx, cy, 4, 5, col); F(x, cx, cy, 4, 1, sh(col, 1.3)); P(x, cx + 1, cy + 2, sh(col, 1.45));
    F(x, cx, cy + 5, 4, 1, '#7d8580'); P(x, cx + 3, cy + 5, (r + c) % 4 ? '#3c7a46' : '#9a2a22');
  }
  for (let i = 0; i < 18; i++) P(x, R(3, W - 3), R(13, 36), 'rgba(235,240,232,0.35)');
  // 동전·지폐 투입구, 반환 레버, 꺼내는 곳
  F(x, 2, 38, W - 4, 9, '#3a1a18'); F(x, 21, 40, 2, 4, '#0c0c0c'); F(x, 5, 41, 10, 2, '#0c0c0c'); F(x, 25, 40, 3, 2, '#8a8a84');
  F(x, 4, 48, W - 8, 6, '#121010'); F(x, 4, 48, W - 8, 1, '#3a2a28');
  streaks(x, W, 38, 4, 16, '#2a1210');
});
def('vendSide', 8, 8, { rep: [0.4, 0.4] }, (x, W, H) => { F(x, 0, 0, W, H, '#4e2220'); speck(x, 0, 0, W, H, '#4e2220', 10, 0.12); });
// 발광면 둘레 번짐(가산 혼합 판에 씀): 가운데 밝고 바깥으로 계단처럼 풀림
def('halo', 16, 16, {}, (x, W, H) => {
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const d = Math.hypot((i + 0.5 - W / 2) / (W / 2), (j + 0.5 - H / 2) / (H / 2));
    const v = Math.max(0, 1 - d); const q = Math.round(Math.pow(v, 1.5) * 8) / 8;
    if (q > 0) F(x, i, j, 1, 1, `rgb(${q * 255 | 0},${q * 255 | 0},${q * 255 | 0})`);
  }
});

// ── 역무실 소품 아틀라스(한 재질 = 한 draw call). 칸: [x, y, w, h] (캔버스 픽셀) ──
export const OFFICE_ATLAS = {
  board: [0, 0, 64, 40], calendar: [64, 0, 28, 40], poster: [92, 0, 36, 56], routeMap: [0, 40, 64, 32], keyBox: [64, 40, 24, 32],
  uniform: [0, 72, 32, 48], fan: [32, 72, 24, 24], thermos: [56, 72, 12, 24], mug: [68, 72, 8, 10],
  alu: [80, 72, 4, 4], darkPlastic: [84, 72, 4, 4], cream: [88, 72, 4, 4], wood: [92, 72, 4, 4], boxGreen: [96, 72, 4, 4], fanGray: [100, 72, 4, 4], hook: [104, 72, 4, 4], coffee: [108, 72, 4, 4], capRed: [112, 72, 4, 4], tray: [116, 72, 4, 4],
  // 조명 스위치(3구, 1985년 베이클라이트 판) + 나무 받침 + 벽 배선 몰딩
  switch3: [80, 80, 14, 18], swBlock: [96, 80, 18, 24], conduit: [120, 72, 4, 4],
};
def('officeProps', 128, 128, { alpha: true, text: true }, (x) => {
  const A = OFFICE_ATLAS;
  // 단색 칸
  // 빨강은 수칙·비상등·이름 전용: 소품의 붉은 기는 갈색 쪽으로 눌러 둠(보온병 뚜껑 등)
  for (const [k, c] of [['alu', '#9a9d99'], ['darkPlastic', '#2a2b2d'], ['cream', '#c9c2aa'], ['wood', '#4a3828'], ['boxGreen', '#5c6a5a'], ['fanGray', '#7d8a90'], ['hook', '#3a3b3d'], ['coffee', '#2a1a12'], ['capRed', '#4a3a32'], ['tray', '#8a8c88'], ['conduit', '#7f7c72']]) { const [X, Y, W, H] = A[k]; F(x, X, Y, W, H, c); }
  // 근무 교대표(화이트보드): 지워진 글씨 자국 위에 새로 쓴 '김지우'. 다른 글씨는 읽히지 않는 마커 막대(3텍셀)로만:
  // 작은 글씨·점은 160×90에서 잡음 덩어리가 되고, 읽히는 이름은 '김지우' 하나여야 눈이 그리로 감
  { const [X, Y, W, H] = A.board, mk = '#5d6f97';
    F(x, X, Y, W, H, '#9a9d99'); F(x, X + 1, Y + 1, W - 2, H - 2, '#cdcfc6');
    for (let i = 0; i < 40; i++) P(x, X + R(2, W - 2), Y + R(2, H - 2), 'rgba(150,154,150,0.25)');
    blot(x, X + 40, Y + 31, 11, 3, 'rgba(120,130,150,0.22)', 0.5);         // 지운 이름 자국(읽을 수 없음)
    F(x, X + 3, Y + 4, 26, 3, mk);                                            // 제목줄
    F(x, X + 2, Y + 12, W - 4, 1, '#9a9ea4'); F(x, X + 2, Y + 25, W - 4, 1, '#9a9ea4'); F(x, X + 21, Y + 12, 1, H - 14, '#9a9ea4');
    F(x, X + 4, Y + 17, 12, 3, mk); F(x, X + 4, Y + 30, 12, 3, mk);           // 주간 / 야간
    F(x, X + 25, Y + 16, 14, 3, mk); F(x, X + 44, Y + 16, 15, 3, mk);         // 주간 근무자들
    text(x, '김지우', X + 25, Y + 27, 10, '#2c4f9a', { font: 'Galmuri9' });
    F(x, X + 4, Y + H - 3, 6, 1, '#6a4a3c'); F(x, X + 12, Y + H - 3, 5, 1, '#26375f');   // 받침대의 마커
  }
  // 2026년 달력(약국 판촉 달력): 바랜 산 그림, 숫자는 점 격자, 일요일은 빨강, 하루에 빨간 동그라미
  { const [X, Y, W, H] = A.calendar;
    F(x, X, Y, W, H, '#d9d2bd'); F(x, X, Y, W, 2, '#7a2a24'); P(x, X + 13, Y, '#c8c4b8'); P(x, X + 14, Y, '#c8c4b8');
    for (let j = 3; j < 16; j++) F(x, X + 1, Y + j, W - 2, 1, mixc('#a9bcc2', '#d3d6c6', (j - 3) / 13));
    for (let i = 1; i < W - 1; i++) { const h = 4 + Math.round(3 * Math.sin(i * 0.42) + 2 * Math.sin(i * 1.3)); F(x, X + i, Y + 16 - h, 1, h, '#6e8470'); }
    text(x, '2026', X + W / 2, Y + 16, 10, '#2e2e30', { align: 'center', font: 'Galmuri9' });
    for (let r = 0; r < 5; r++) for (let c = 0; c < 7; c++) { if (r === 0 && c < 2) continue; F(x, X + 2 + c * 3.5, Y + 27 + r * 2.4, 2, 1, c === 0 ? '#a83a30' : '#55534d'); }
    ring(x, X + 17, Y + 32, 2, '#b8322a');
  }
  // 바랜 1985 안전 포스터: 초록 십자, '안전제일', 빨강이 분홍으로 바램
  { const [X, Y, W, H] = A.poster;
    F(x, X, Y, W, H, '#d6cba6'); F(x, X, Y, W, 2, '#5f8462'); F(x, X, Y + H - 2, W, 2, '#5f8462');
    disc(x, X + 17.5, Y + 13, 9, '#ece6d2'); ring(x, X + 17.5, Y + 13, 9, '#5f8462');
    F(x, X + 15, Y + 6, 5, 14, '#3f7a4c'); F(x, X + 10, Y + 11, 15, 5, '#3f7a4c');
    text(x, '안전', X + W / 2, Y + 24, 12, '#2a4a32', { align: 'center' });
    text(x, '제일', X + W / 2, Y + 36, 12, '#2a4a32', { align: 'center' });
    text(x, '1985', X + W / 2, Y + 43, 10, '#b86a62', { align: 'center', font: 'Galmuri9', wear: 0.15 });
    F(x, X, Y, W, H, 'rgba(236,222,180,0.22)');
    for (let i = 0; i < 5; i++) { const sx = X + RI(0, W - 1), L = RI(8, 30), a = R(0.1, 0.22); for (let j = 0; j < L; j++) if (rnd() > 0.15) P(x, sx, Y + j, sh('#8a7a4a', 1, a * (1 - j / L))); }
    F(x, X, Y, 4, 2, 'rgba(230,220,170,0.9)'); F(x, X + W - 4, Y, 4, 2, 'rgba(230,220,170,0.9)');
  }
  // 0호선 노선도 액자: 쑥색 선, 역 동그라미, 솔고개(현위치)만 빨강
  { const [X, Y, W, H] = A.routeMap;
    F(x, X, Y, W, H, '#4a3828'); F(x, X + 2, Y + 2, W - 4, H - 4, '#ddd8c6');
    text(x, '0호선', X + 4, Y + 3, 10, '#3a3f30', { font: 'Galmuri9' });
    for (let i = 4; i < W - 4; i += 3) P(x, X + i, Y + 24, '#9c9a92');                       // 계획선(점선)
    line(x, X + 40, Y + 4, X + 40, Y + H - 4, '#8a96a2');                                      // 다른 노선(옅게)
    const pts = [[5, 21], [14, 19], [22, 16], [31, 16], [40, 18], [48, 20], [58, 15]];
    for (let k = 0; k + 1 < pts.length; k++) line(x, X + pts[k][0], Y + pts[k][1], X + pts[k + 1][0], Y + pts[k + 1][1], '#6f7f48', 2);
    pts.forEach(([px, py], k) => { disc(x, X + px, Y + py, 1.6, k === 3 ? '#b8322a' : '#f1eee2'); if (k !== 3) ring(x, X + px, Y + py, 1.6, '#56633a'); for (let i = 0; i < 4; i++) P(x, X + px - 2 + i, Y + py + 4, '#77746c'); });
    F(x, X + 2, Y + H - 6, W - 4, 1, '#c8c3b0');
    F(x, X + 2, Y + 2, W - 4, H - 4, 'rgba(240,230,200,0.12)');
  }
  // 열쇠함: 회녹색 철함, '열쇠' 이름표, 작은 유리창 안의 놋쇠 열쇠들
  { const [X, Y, W, H] = A.keyBox;
    F(x, X, Y, W, H, '#5c6a5a'); F(x, X, Y, W, 1, '#6e7c6c'); F(x, X, Y + H - 1, W, 1, '#3e4a3e'); F(x, X, Y, 1, H, '#4a564a');
    F(x, X + 3, Y + 2, W - 6, 10, '#d8d0b8'); text(x, '열쇠', X + W / 2, Y + 2, 10, '#2a2a28', { align: 'center', font: 'Galmuri9' });
    F(x, X + 3, Y + 14, W - 8, H - 17, '#1e2420');
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) { const kx = X + 5 + c * 4, ky = Y + 16 + r * 5; P(x, kx, ky, '#7a7c78'); if ((r * 4 + c) % 5 !== 2) { F(x, kx, ky + 1, 1, 3, '#a8924a'); P(x, kx + 1, ky + 1, '#c8b060'); } }
    F(x, X + W - 4, Y + 20, 2, 3, '#1a1a1a'); P(x, X + W - 4, Y + 20, '#8a8a84');
  }
  // 걸어 둔 근무복(옷걸이째, 실루엣 밖은 투명): 남색 점퍼, 왼가슴 이름표, 소매가 축 늘어짐
  { const [X, Y, W, H] = A.uniform, nav = '#2b3140';
    line(x, X + 16, Y + 0, X + 16, Y + 3, '#7a7c78'); line(x, X + 16, Y + 3, X + 4, Y + 8, '#6a6c68'); line(x, X + 16, Y + 3, X + 27, Y + 8, '#6a6c68');
    for (let j = 6; j < H; j++) {
      const t = (j - 6) / (H - 6), half = j < 12 ? 6 + (j - 6) * 1.6 : 12 - t * 1.2;
      F(x, Math.round(X + 16 - half), Y + j, Math.round(half * 2), 1, sh(nav, 1 + R(-0.05, 0.05)));
    }
    for (const s of [-1, 1]) for (let j = 11; j < H - 4; j++) { const sx = X + 16 + s * (12 + (j - 11) * 0.02) - (s < 0 ? 3 : 0); F(x, Math.round(sx), Y + j, 3, 1, sh(nav, 0.82)); }
    for (let j = 6; j < 18; j++) { const w = Math.max(0, 5 - (j - 6) * 0.5); F(x, Math.round(X + 16 - w), Y + j, Math.round(w * 2), 1, '#1a1e28'); } // 깃 안쪽 그늘
    F(x, X + 15, Y + 18, 2, H - 20, '#1f2430');                                                                     // 앞섶
    F(x, X + 19, Y + 20, 5, 2, '#d8d2bc'); F(x, X + 6, Y + 28, 4, 1, '#5f6268'); F(x, X + 22, Y + 28, 4, 1, '#5f6268'); // 이름표, 주머니
    for (let i = 0; i < 30; i++) P(x, X + R(6, 26), Y + R(10, H), sh(nav, R(0.75, 1.15)));
  }
  // 탁상 선풍기 머리(망 + 날개 사이로 비침): 원 밖 투명
  { const [X, Y, W] = A.fan, c = X + W / 2 - 0.5, cy = Y + W / 2 - 0.5;
    for (let k = 0; k < 3; k++) { const a0 = k * 2.094 + 0.3; for (let r = 2; r < 9; r++) for (let s = -1; s <= 1; s++) { const a = a0 + s * 0.22 * (1 - r / 12); P(x, c + Math.cos(a) * r, cy + Math.sin(a) * r, '#8fa4b0'); } }
    ring(x, c, cy, 11, '#8a8e8c'); ring(x, c, cy, 10.5, '#6e7270'); ring(x, c, cy, 7, '#7c807e');
    for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283; line(x, c + Math.cos(a) * 3, cy + Math.sin(a) * 3, c + Math.cos(a) * 10, cy + Math.sin(a) * 10, '#7c807e'); }
    disc(x, c, cy, 2.4, '#5c6a72'); P(x, c, cy, '#c9c2aa');
  }
  // 보온병(바랜 국방색 몸통, 꽃무늬는 거의 지워짐, 탁한 은색 띠), 머그컵(흰 도자기 + 파란 줄)
  { const [X, Y, W, H] = A.thermos;
    F(x, X, Y, W, H, '#5a584c'); speck(x, X, Y + 5, W, H - 8, '#5a584c', 14, 0.08);
    F(x, X, Y, W, 4, '#7d807c'); F(x, X, Y + H - 3, W, 3, '#7d807c'); F(x, X, Y + 4, W, 1, '#45463f');
    for (let i = 0; i < 3; i++) { const fx0 = X + RI(1, W - 3), fy = Y + RI(7, H - 7); P(x, fx0, fy, '#8a8670'); P(x, fx0 + 1, fy, '#7a7662'); }
  }
  { const [X, Y, W, H] = A.mug; F(x, X, Y, W, H, '#c9c5b8'); F(x, X, Y + 3, W, 2, '#3e5a7a'); F(x, X, Y, W, 1, '#e0ddd2'); }
  // 조명 스위치 판(3구): 누렇게 바랜 아이보리 베이클라이트, 검은 테, 큰 시소 스위치 셋, 위에 주황 표시등 창(빛은 world의 번짐 판이 냄)
  { const [X, Y, W, H] = A.switch3;
    F(x, X, Y, W, H, '#2a2622'); F(x, X + 1, Y + 1, W - 2, H - 2, '#d6ccaf'); F(x, X + 1, Y + H - 2, W - 2, 1, '#a89d80');
    speck(x, X + 1, Y + 1, W - 2, H - 2, '#d6ccaf', 10, 0.05);
    F(x, X + 5, Y + 2, 4, 2, '#1c120c'); F(x, X + 6, Y + 2, 2, 1, '#6a3414');                  // 표시등 창
    for (let k = 0; k < 3; k++) {                                                                // 시소 스위치: 위는 빛 받는 면, 아래는 그늘
      const sx = X + 2 + k * 4;
      F(x, sx - 1, Y + 5, 4, 10, '#4a4236'); F(x, sx, Y + 6, 2, 4, '#f1ead6'); F(x, sx, Y + 10, 2, 4, '#9c927a');
    }
    F(x, X + 1, Y + H - 3, W - 2, 1, '#bdb294');
  }
  // 스위치 나무 받침(노출 배선 시절 벽에 덧댄 짙은 나무 토막): 크림 벽에서 멀리서도 짙은 사각으로 읽힘
  { const [X, Y, W, H] = A.swBlock;
    F(x, X, Y, W, H, '#3e2e22'); for (let j = 0; j < H; j += 3) F(x, X, Y + j, W, 1, '#35271c');
    F(x, X, Y, W, 1, '#56412f'); F(x, X, Y + H - 1, W, 1, '#271d15'); speck(x, X, Y, W, H, '#3e2e22', 20, 0.12);
    P(x, X + 2, Y + 2, '#8a8478'); P(x, X + W - 3, Y + H - 3, '#8a8478');                       // 나사
  }
});

// ─────────────────────────────────────────────
// 인물용 (props.js)
// 천 텍스처: 색 하나 + 얼룩, kind별 무늬(vest: 반사띠, coat: 단추줄, shirt: 넥타이)
export function clothTex(hex, kind = 'plain') {
  const name = 'cloth:' + hex + ':' + kind;
  if (!DEFS[name]) def(name, 8, 16, {}, (x, W, H) => {
    F(x, 0, 0, W, H, hex); speck(x, 0, 0, W, H, hex, 30, 0.12);
    if (kind === 'vest') { // 오래 빨아 바랜 반사띠: 빛을 받아도 하얗게 튀지 않게 회색, 군데군데 벗겨짐
      F(x, 0, 5, W, 2, '#5a5c55'); F(x, 0, 11, W, 2, '#5a5c55'); F(x, 0, 5, W, 1, '#62645c');
      for (let i = 0; i < 6; i++) P(x, rnd() * W, rnd() < 0.5 ? R(5, 7) : R(11, 13), sh(hex, 0.9));
      for (let i = 0; i < 22; i++) P(x, rnd() * W, rnd() * H, sh('#2a2a20', 1, 0.55));
    }
    if (kind === 'coat') { F(x, 6, 0, 1, H, sh(hex, 0.7)); for (let j = 3; j < H; j += 4) P(x, 5, j, sh(hex, 0.55)); }
    if (kind === 'shirt') { F(x, 5, 2, 2, 10, '#47292a'); F(x, 6, 2, 1, 10, '#2f1c1c'); F(x, 0, 0, W, 2, sh(hex, 0.72)); }
    if (kind === 'denim') for (let j = 0; j < H; j += 3) F(x, 0, j, W, 1, sh(hex, 0.88));
  });
  return tex(name);
}
// 머리 텍스처: 구 UV에서 앞(-z)이 u=0.75. 16×12. 얼굴은 끝까지 흐림. 'drunkNoEyes' = 눈자리가 매끈한 취객(눈두덩 그늘 없음)
export function faceTex(kind) {
  const name = 'face:' + kind;
  const noEyes = kind === 'drunkNoEyes';
  if (noEyes) kind = 'drunk';
  if (!DEFS[name]) def(name, 16, 12, {}, (x, W, H) => {
    const S = {
      senior: { skin: '#6c5849', hair: '#5e5c58', hairRows: 3, back: 0.5 },
      drunk: { skin: '#8b7062', hair: '#1c1a19', hairRows: 3, back: 0.62 },
      egg: { skin: '#d6cdbf', hair: '#151314', hairRows: 2, back: 0.62 },
      plain: { skin: '#8d7466', hair: '#1d1b1a', hairRows: 3, back: 0.6 },
      shadow: { skin: '#000000', hair: '#000000', hairRows: 0, back: 0 },
    }[kind] || { skin: '#8d7466', hair: '#1d1b1a', hairRows: 3, back: 0.6 };
    F(x, 0, 0, W, H, S.skin);
    if (kind !== 'egg') speck(x, 0, 0, W, H, S.skin, 30, 0.07);
    // 뒤통수(u 0.1~0.6 ≈ x 2..10)와 정수리
    F(x, 0, 0, W, S.hairRows, S.hair);
    for (let i = 0; i < W; i++) { const u = (i + 0.5) / W, d = Math.abs(((u - 0.25 + 1) % 1)); const back = Math.min(d, 1 - d); if (back < S.back * 0.5) F(x, i, 0, 1, H - (back < 0.18 ? 2 : 4), S.hair); }
    // 얼굴 생김새는 그리지 않고 '그늘'만 둔다: 눈두덩·코 밑·턱 밑이 조금 어두울 뿐, 무엇이 있는지 확신할 수 없게.
    // (얼굴 정면 = u 0.75 = 11|12번 칸 경계. 눈은 11·12번 칸)
    if (kind === 'senior') { // 근무모 챙 그늘이 눈까지 덮음(위가 어둡고 아래로 갈수록 풀림), 입가·턱은 거뭇하게 뭉개짐
      F(x, 8, 3, 8, 2, sh(S.skin, 0.4)); F(x, 8, 5, 8, 1, sh(S.skin, 0.52)); F(x, 9, 6, 6, 1, sh(S.skin, 0.7));
      P(x, 11, 5, sh(S.skin, 0.36)); P(x, 12, 5, sh(S.skin, 0.38));
      P(x, 11, 7, sh(S.skin, 0.8)); F(x, 10, 8, 4, 1, sh(S.skin, 0.82)); F(x, 10, 9, 4, 1, sh(S.skin, 0.66));
      F(x, 8, 10, 8, 2, sh(S.skin, 0.72));
      for (let i = 0; i < 10; i++) P(x, R(8, 16), R(7, 12), sh(S.skin, R(0.62, 0.8)));
    }
    if (kind === 'drunk') { // 숙인 고개: 눈두덩만 조금 꺼짐(눈은 props의 검은 사각, 비춰야 읽힘), 코·입 밑, 수염 자국
      if (noEyes) { F(x, 10, 5, 4, 2, sh(S.skin, 1.05)); }   // 눈자리: 그늘 대신 매끈하게 조금 밝게(비어 있음이 읽히게)
      else { F(x, 10, 5, 4, 1, sh(S.skin, 0.8)); P(x, 10, 6, sh(S.skin, 0.86)); P(x, 13, 6, sh(S.skin, 0.86)); }
      F(x, 9, 4, 6, 1, sh(S.skin, 0.9)); F(x, 8, 3, 8, 1, sh(S.skin, 0.82)); // 이마는 머리카락 그늘로 조금 탁하게
      P(x, 11, 8, sh(S.skin, 0.84)); P(x, 12, 8, sh(S.skin, 0.84));
      F(x, 10, 9, 4, 1, sh(S.skin, 0.7)); F(x, 9, 10, 6, 2, sh(S.skin, 0.84));
      for (let i = 0; i < 10; i++) P(x, R(8, 16), R(8, 12), sh(S.skin, R(0.68, 0.82)));
    }
    if (kind === 'plain') { P(x, 11, 5, '#6e584a'); P(x, 13, 5, '#6e584a'); F(x, 11, 8, 3, 1, '#765f51'); }
    if (kind === 'egg') { F(x, 10, 7, 5, 2, sh(S.skin, 0.96)); F(x, 11, 3, 3, 2, sh(S.skin, 1.03)); }
  });
  return tex(name);
}
// ── MakeHuman 인물(props.js figures.glb)용 64×64 아틀라스 ──
// 칸(캔버스 픽셀 x,y,w,h)과 칸 안 좌표: u 0..1 = 몸을 한 바퀴(0.5 = 앞 가운데, 0/1 = 등 이음매), v 0..1 = 칸 아래→위.
//   torso: v 0 허리띠 → 1 어깨·깃 / hip: v 0 가랑이 → 1 허리띠 / arm: v 1 어깨 → 0 손목 / leg: v 1 가랑이 → 0 발목
//   head: v 0 깃(목 밑) → 1 정수리, 머리카락 경계는 meta.head.hairDrop(방위각별 정수리에서 내려온 거리)로 기하와 같게 계산
//   foot: u 0.5 = 발등, 0/1 = 밑창 / hand, skirt(코트 자락), hair(긴 머리카락 껍질)
// 얼굴은 생김새를 그리지 않고 그늘만: 눈두덩·코 밑·입·턱 밑이 조금 어두울 뿐. 귀엽거나 만화 같은 기호 금지.
const FIG = {
  // 조끼는 형광 라임이 아니라 오래 빨아 바랜 올리브 회색, 피부는 손전등(따뜻한 빛)에 주황으로 뜨지 않게 채도를 낮춤
  senior: { top: '#2a303d', bottom: '#24262b', shoe: '#141414', skin: '#665649', hair: '#4a4844', vest: '#3c3f37', band: '#5a5c55', collar: '#2a303d' },
  drunk: { top: '#3a3b41', bottom: '#2b2c32', shoe: '#1d1814', skin: '#826c60', hair: '#181615', shirt: '#7c776a', tie: '#3d2426' },
  passenger: { top: '#3c3f47', bottom: '#2a2e38', shoe: '#55565a', skin: '#836f64', hair: '#191716', quilt: true },
  seated: { top: '#2e3336', bottom: '#25262b', shoe: '#18191b', skin: '#78665b', hair: '#171514', hood: true },
  faceless: { top: '#3b342e', bottom: '#1d1b1c', shoe: '#121212', skin: '#cfc6b8', hair: '#0e0d0e', coat: true, egg: true },
  // 2장 안골의 남자: 달걀 얼굴, 짧은 머리, 감색 기 도는 회색 작업 점퍼(지퍼·세운 깃), 짙은 작업 바지
  facelessMan: { top: '#33373d', bottom: '#25262a', shoe: '#131313', skin: '#cfc6b8', hair: '#0e0d0e', egg: true, zip: true, collar: '#2a2d32' },
};
// variant ':noeyes' = 눈자리가 매끈하게 빈 얼굴(눈두덩·눈썹 그늘 없이 살짝 밝게) — 눈 없는 승객
export function figureTex(kind, M, variant = '') {
  const name = 'fig:' + kind + variant, noEyes = variant === ':noeyes';
  if (!DEFS[name]) def(name, M.atlasSize[0], M.atlasSize[1], {}, (x, W, H) => {
    const S = FIG[kind] || FIG.passenger, A = M.atlas;
    F(x, 0, 0, W, H, S.top);
    // 칸 안 좌표 → 캔버스 픽셀
    const cell = (k, u, v) => { const [cx, cy, cw, ch] = A[k]; return [cx + 0.5 + u * (cw - 1), cy + 0.5 + (1 - v) * (ch - 1)]; };
    const fillCell = (k, hex, n = 0.5, k2 = 0.1) => { const [cx, cy, cw, ch] = A[k]; F(x, cx, cy, cw, ch, hex); speck(x, cx, cy, cw, ch, hex, cw * ch * n, k2); };
    const rowV = (k, v0, v1, c, u0 = 0, u1 = 1) => { const [cx, cy, cw, ch] = A[k]; for (let j = 0; j < ch; j++) { const v = 1 - (j + 0.5) / ch; if (v < v0 || v > v1) continue; for (let i = 0; i < cw; i++) { const u = (i + 0.5) / cw; if (u < u0 || u > u1) continue; const col = typeof c === 'function' ? c(u, v) : c; if (col) P(x, cx + i, cy + j, col); } } };
    const folds = (k, hex, n, dark = 0.8) => { const [cx, cy, cw, ch] = A[k]; for (let i = 0; i < n; i++) { const X = cx + RI(0, cw - 1), Y = cy + RI(0, ch - 3), L = RI(2, Math.max(3, ch / 3)); for (let j = 0; j < L && Y + j < cy + ch; j++) P(x, X + (rnd() < 0.2 ? 1 : 0), Y + j, sh(hex, dark + R(-0.04, 0.04))); } };
    // 몸통·팔(상의), 엉덩이·다리(하의)
    fillCell('torso', S.top); folds('torso', S.top, 10);
    rowV('torso', 0, 0.12, sh(S.top, 0.82));                    // 허리 아래 그늘
    fillCell('arm', S.top); folds('arm', S.top, 6);
    rowV('arm', 0, 0.06, sh(S.top, 0.72));                       // 소매 끝
    rowV('arm', 0.92, 1, sh(S.top, 0.9));
    fillCell('hip', S.bottom, 0.6); rowV('hip', 0.8, 1, sh(S.bottom, 0.7)); // 허리띠
    fillCell('leg', S.bottom); folds('leg', S.bottom, 8, 0.78);
    rowV('leg', 0.42, 0.5, (u, v) => rnd() < 0.5 ? sh(S.bottom, 0.82) : S.bottom); // 무릎 주름
    rowV('leg', 0, 0.05, sh(S.bottom, 0.7));                     // 바짓단
    fillCell('foot', S.shoe, 0.3); rowV('foot', 0, 1, sh(S.shoe, 0.55), 0, 0.14); rowV('foot', 0, 1, sh(S.shoe, 0.55), 0.86, 1);
    fillCell('hand', S.skin, 0.4, 0.06); rowV('hand', 0, 0.4, sh(S.skin, 0.9));
    fillCell('hair', S.hair, 0.4, 0.15); { const [cx, cy, cw, ch] = A.hair; for (let i = cx; i < cx + cw; i += 2) F(x, i, cy, 1, ch, sh(S.hair, 0.6)); }
    fillCell('skirt', S.top); folds('skirt', S.top, 10, 0.75); rowV('skirt', 0, 0.06, sh(S.top, 0.7));
    // 머리: 피부 + 머리카락(기하와 같은 경계) + 얼굴 그늘
    const hd = M.head, hc = A.head;
    fillCell('head', S.skin, S.egg ? 0.08 : 0.35, 0.05);
    const drop = hd.hairDrop, degs = [0, 50, 78, 118, 180];
    const hairY = az => { const a = Math.abs(az) * 180 / Math.PI; for (let k = 1; k < degs.length; k++) if (a <= degs[k]) { const t = (a - degs[k - 1]) / (degs[k] - degs[k - 1]); return hd.crown - (drop[k - 1] + (drop[k] - drop[k - 1]) * t); } return hd.crown - drop[drop.length - 1]; };
    for (let j = 0; j < hc[3]; j++) for (let i = 0; i < hc[2]; i++) {
      const u = i / (hc[2] - 1), v = 1 - j / (hc[3] - 1), az = (u - 0.5) * Math.PI * 2, y = hd.collar + v * (hd.crown - hd.collar);
      if (y > hairY(az)) P(x, hc[0] + i, hc[1] + j, sh(S.hair, 1 + R(-0.12, 0.12)));
      else if (y > hairY(az) - 0.012 && rnd() < 0.45) P(x, hc[0] + i, hc[1] + j, sh(S.hair, 1.25)); // 머리카락 경계는 성기게
    }
    const vAt = yy => (yy - hd.collar) / (hd.crown - hd.collar);
    const eyes = M.eyes || [];
    if (!S.egg && eyes.length) {
      const ey = eyes[0].v, eu = eyes.map(e => e.u);
      const at = (u, yy) => cell('head', u, vAt(yy));
      for (const u of eu) { const [px, py] = cell('head', u, ey); if (noEyes) { F(x, px - 1, py - 1, 3, 2, sh(S.skin, 1.05)); continue; } P(x, px, py, sh(S.skin, 0.62)); P(x, px + (u < 0.5 ? -1 : 1), py, sh(S.skin, 0.78)); P(x, px, py - 1, sh(S.skin, 0.84)); }
      const mid = (eu[0] + eu[1]) / 2, eyeY = hd.collar + ey * (hd.crown - hd.collar);
      { const [px, py] = at(mid, eyeY - 0.038); P(x, px, py, sh(S.skin, 0.78)); }                 // 코 밑
      { const [px, py] = at(mid, eyeY - 0.06); F(x, px - 1, py, 2, 1, sh(S.skin, 0.7)); }        // 입
      { const [px, py] = at(mid, eyeY - 0.088); F(x, px - 2, py, 4, 1, sh(S.skin, 0.82)); }      // 턱 밑
      if (!noEyes) { const [px, py] = at(mid, eyeY + 0.018); F(x, px - 3, py, 7, 1, sh(S.hair, 1.1, 0.7)); }   // 눈썹 그늘
      if (kind === 'senior') { // 근무모 챙 그늘: 이마~눈 아래까지 어둡고 아래로 풀림
        const [, p0] = at(mid, eyeY + 0.05), [, p1] = at(mid, eyeY - 0.014), [, p2] = at(mid, eyeY - 0.03);
        for (let py = Math.round(p0); py <= Math.round(p2); py++) for (let i = -6; i <= 6; i++) {
          const [px] = at(mid + i / (hc[2] - 1), eyeY); const k = py <= p1 ? 0.34 : 0.55 + (py - p1) * 0.1;
          if (Math.abs(i) < 6 || rnd() < 0.5) P(x, px, py, sh(S.skin, Math.min(1, k + R(-0.04, 0.04))));
        }
        for (let i = 0; i < 12; i++) { const [px, py] = at(mid + R(-0.12, 0.12), eyeY - R(0.04, 0.09)); P(x, px, py, sh(S.skin, R(0.65, 0.8))); } // 거뭇한 턱
      }
      if (kind === 'drunk') { for (let i = 0; i < 6; i++) { const [px, py] = at(mid + R(-0.1, 0.1), eyeY - R(0.0, 0.03)); P(x, px, py, sh('#9a5a50', 1, 0.35)); } } // 술기운
    }
    if (S.egg) { // 달걀귀신: 매끈한 얼굴, 아주 옅은 그늘만
      const [px, py] = cell('head', 0.5, 0.42); F(x, px - 3, py, 6, 2, sh(S.skin, 0.96));
    }
    // 종류별 옷
    if (S.collar) rowV('head', 0, 0.06, S.collar);
    if (S.vest) { // 오래 입어 바랜 조끼(앞은 지퍼선), 회색 반사띠 두 줄, 군데군데 벗겨짐
      rowV('torso', 0.04, 1, (u, v) => (v > 0.8 && Math.abs(u - 0.5) < 0.03 + (v - 0.8) * 0.5) ? null : sh(S.vest, 1 + R(-0.08, 0.08))); // 앞은 V자 목선(근무복이 보임)
      for (const b of [0.3, 0.56]) rowV('torso', b, b + 0.07, (u, v) => rnd() < 0.12 ? S.vest : sh(S.band, 1 + R(-0.06, 0.06)));
      rowV('torso', 0.04, 0.8, sh(S.vest, 0.55), 0.485, 0.515);
      rowV('torso', 0.04, 0.08, sh(S.vest, 0.7));
      for (let i = 0; i < 24; i++) { const [cx, cy, cw, ch] = A.torso; P(x, cx + rnd() * cw, cy + 3 + rnd() * (ch - 6), sh('#2a2a20', 1, 0.5)); }
    }
    if (S.shirt) { // 풀어헤친 양복: 앞에 탁한 셔츠 V, 느슨한 넥타이
      rowV('torso', 0.36, 1, (u, v) => { const w = 0.035 + 0.12 * Math.pow((v - 0.36) / 0.64, 1.4); return Math.abs(u - 0.5) < w ? sh(S.shirt, Math.abs(u - 0.5) > w - 0.03 ? 0.78 : 0.92) : null; }); // 잡음 없이 매끈하게(얼룩이 토사물처럼 읽히지 않게)
      rowV('torso', 0.4, 0.97, (u, v) => Math.abs(u - 0.508 - 0.03 * (1 - v)) < 0.022 ? sh(S.tie, 1 + R(-0.12, 0.1)) : null);
      rowV('torso', 0.86, 1, (u, v) => Math.abs(u - 0.5) < 0.09 ? sh(S.shirt, 0.85) : null);
      rowV('hip', 0.55, 1, sh(S.top, 0.95)); // 재킷 자락이 엉덩이를 덮음
      rowV('leg', 0, 1, sh(S.bottom, 0.86), 0.49, 0.51); // 바지 주름선
    }
    if (S.quilt) { for (const k of ['torso', 'arm']) { const [cx, cy, cw, ch] = A[k]; for (let j = cy + 2; j < cy + ch; j += 4) F(x, cx, j, cw, 1, sh(S.top, 0.8)); } rowV('torso', 0, 0.95, sh(S.top, 0.6), 0.49, 0.51); rowV('leg', 0, 1, (u, v) => rnd() < 0.3 ? sh(S.bottom, 1.15) : null, 0.42, 0.58); }
    if (S.hood) { rowV('torso', 0.82, 1, (u, v) => (u < 0.3 || u > 0.7) ? sh(S.top, 0.85) : null); { const [px, py] = cell('torso', 0.5, 0.22); F(x, px - 4, py - 2, 8, 4, sh(S.top, 0.86)); } rowV('head', 0, 0.12, (u, v) => (u < 0.25 || u > 0.75) ? sh(S.top, 0.85) : null); }
    if (S.zip) { // 작업 점퍼: 가운데 지퍼선, 가슴 주머니 두 줄, 허리 고무단, 자락이 허리띠를 덮음
      rowV('torso', 0.06, 0.9, sh(S.top, 0.6), 0.49, 0.51);
      for (const u of [0.36, 0.64]) rowV('torso', 0.62, 0.66, sh(S.top, 0.78), u - 0.07, u + 0.07);
      rowV('torso', 0, 0.1, sh(S.top, 0.72)); rowV('hip', 0.6, 1, sh(S.top, 0.9));
      rowV('arm', 0, 0.08, sh(S.top, 0.68));
    }
    if (S.coat) { // 무릎 아래까지 오는 긴 코트: 앞섶 선, 단추, 허리끈
      for (const k of ['torso', 'skirt']) rowV(k, 0, 1, sh(S.top, 0.62), 0.495, 0.525);
      for (let v = 0.25; v < 0.9; v += 0.2) { const [px, py] = cell('torso', 0.53, v); P(x, px, py, sh(S.top, 0.45)); }
      rowV('torso', 0.02, 0.1, sh(S.top, 0.75)); rowV('hip', 0, 1, S.top); rowV('hip', 0.8, 0.95, sh(S.top, 0.75));
      rowV('leg', 0.55, 1, S.top); rowV('torso', 0.9, 1, sh(S.top, 1.1));
    }
  });
  const t = tex(name);
  return t;
}

// 흐릿한 테두리용 디더 알파(블롭·그림자 껍질)
def('fuzz', 16, 16, { rep: [0.25, 0.25], alpha: true }, (x, W, H) => { for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (((i + j) % 2 === 0 && rnd() < 0.8) || rnd() < 0.12) P(x, i, j, '#000000'); });
def('blob', 16, 16, { rep: [0.5, 0.5] }, (x, W, H) => { F(x, 0, 0, W, H, '#131315'); speck(x, 0, 0, W, H, '#1c1c20', 60, 0.3); });
def('extBody', 16, 16, {}, (x, W, H) => {
  F(x, 0, 0, W, H, '#a8231d'); for (let i = 0; i < W; i++) F(x, i, 0, 1, H, sh('#a8231d', 1 + 0.12 * Math.cos(i / W * 6.283 - 4.7)));
  F(x, 9, 5, 6, 7, '#e3dccc'); F(x, 10, 6, 4, 1, '#2a2a2a'); F(x, 10, 8, 4, 1, '#8a2a22'); F(x, 10, 10, 3, 1, '#4a4a4a');
  F(x, 0, H - 1, W, 1, '#6a1612');
});

// ─────────────────────────────────────────────
// 2장 「회송」: 0호선 1985년형 객차(js/ch2/train.js), 터널·정차역·세나루 철교 풍경
// 객실 벽: 바닥(v 0)~천장(v 1) 2.25m를 한 장에. 아래 걸레받이(스테인리스), 베이지 멜라민 판(1m마다 이음), 창턱 높이 0호선 쑥색 실선, 창 위 광고 띠 자리
def('carWallIn', 32, 36, { rep: [2, 2.25] }, (x, W, H) => {
  const base = '#b3a888', up = '#bfb596';
  F(x, 0, 0, W, H, base);
  for (let j = 0; j < 8; j++) F(x, 0, j, W, 1, mixc(up, '#c6bd9f', j / 8));                 // 창 위(광고 띠 아래 판)
  speck(x, 0, 0, W, H, base, 70, 0.05);
  F(x, 0, 7, W, 1, '#8e8468');                                                                // 창 윗틀 그늘
  F(x, 0, 21, W, 1, LINE0D); F(x, 0, 20, W, 1, '#6f7d4b');                                    // 창턱 쑥색 실선(바닥 +0.92)
  F(x, 0, 33, W, 3, '#7d7f7c'); F(x, 0, 33, W, 1, '#9a9c98'); F(x, 0, 35, W, 1, '#5a5c5a');    // 걸레받이
  for (const i of [0, 16]) { F(x, i, 0, 1, 33, '#9a8f72'); P(x, i + 1, 3, '#d0c8ae'); P(x, i + 1, 27, '#d0c8ae'); }   // 판 이음 + 나사
  streaks(x, W, 22, 4, 10, '#7a6a48');                                                        // 창턱에서 흘러내린 얼룩
  for (let i = 0; i < 18; i++) P(x, rnd() * W, R(28, 33), sh('#6a604a', 1, R(0.3, 0.6)));     // 발길·가방 긁힘
});
// 객실 바닥: 갈회색 고무 타일(자갈 박힌 무늬), 닳은 자국
def('carFloor', 24, 24, { rep: [1.2, 1.2] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#57534a');
  for (let i = 0; i < 160; i++) P(x, rnd() * W, rnd() * H, pick(['#4a463e', '#625d52', '#6b665a', '#45423b', '#5d594f']));
  for (let i = 0; i < 12; i++) P(x, rnd() * W, rnd() * H, '#7d776a');
  F(x, 0, 0, W, 1, '#4b4840'); F(x, 0, 0, 1, H, '#4b4840');                                   // 타일 이음
  blot(x, 15, 10, 4, 3, '#4a463d', 0.4);
});
// 객실 천장: 미색 판, 1.2m마다 이음. 가운데(z 33.65)에 환기 줄
def('carCeil', 16, 32, { rep: [1.2, 2.8] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#bcb8a8'); speck(x, 0, 0, W, H, '#bcb8a8', 40, 0.04);
  F(x, 0, 0, 1, H, '#9a9686');
  F(x, 0, 14, W, 4, '#8e8b7e'); for (let i = 0; i < W; i += 2) F(x, i, 15, 1, 2, '#5a584f');  // 환기 줄(슬롯)
  F(x, 0, 13, W, 1, '#a8a496'); F(x, 0, 18, W, 1, '#a8a496');
  streaks(x, W, 18, 2, 8, '#8a7a52');
});
// 좌석 천: 쑥색 계열 모켓(0호선 띠와 같은 계열), 두 자리(0.45m씩)에 한 장. 앞 모서리 닳음, 한 자리엔 얼룩
def('seatMoq', 32, 16, { rep: [0.9, 0.5] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#56603e');
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if ((i + j * 2) % 4 === 0) P(x, i, j, '#4a5335');   // 짠 무늬
  for (let i = 0; i < 50; i++) P(x, rnd() * W, rnd() * H, sh('#66704a', R(0.9, 1.1)));
  F(x, 0, 0, 1, H, '#3c432b'); F(x, 16, 0, 1, H, '#3c432b');                                 // 자리 이음
  F(x, 0, H - 2, W, 2, '#6a7350'); for (let i = 0; i < W; i += 3) P(x, i, H - 1, '#7a8460');  // 닳은 앞 모서리(번들거림)
  blot(x, 24, 7, 3, 2, '#3e432e', 0.6);                                                       // 얼룩
  F(x, 4, 5, 6, 4, sh('#5d6844', 1.06));                                                       // 앉아 눌린 자리
});
// 객차 바깥: 바랜 아이보리 도장, 창 아래 쑥색 띠(0호선), 창 위 쑥색 가는 줄, 아래로 갈수록 때. v 0 = 차체 밑(y -6.85), v 1 = 지붕 끝(y -3.55)
def('carBody', 48, 52, { rep: [3, 3.3] }, (x, W, H) => {
  const iv = '#b2aa8f';
  F(x, 0, 0, W, H, iv);
  for (let j = 0; j < H; j++) F(x, 0, j, W, 1, sh(iv, 1 - Math.max(0, j - 30) * 0.012));   // 아래로 어두워짐
  speck(x, 0, 0, W, H, iv, 140, 0.06);
  F(x, 0, 0, W, 2, '#6f6a5a'); F(x, 0, 2, W, 1, '#8e8873');                                   // 지붕 끝 빗물받이
  F(x, 0, 6, W, 1, LINE0D); F(x, 0, 7, W, 1, '#6c7a49');                                      // 창 위 가는 줄
  F(x, 0, 24, W, 4, '#67754a'); F(x, 0, 24, W, 1, '#75825a'); F(x, 0, 27, W, 1, LINE0D);       // 창 아래 띠(y -5.35..-5.1)
  for (let i = 0; i < W; i += 4) { P(x, i + 1, 23, '#8a846c'); P(x, i + 1, 28, '#7a745e'); }   // 리벳 줄
  for (const i of [0, 24]) F(x, i, 3, 1, H - 8, '#8f8870');                                   // 판 이음 1.5m
  F(x, 0, H - 5, W, 5, '#5e5949'); F(x, 0, H - 5, W, 1, '#6e6957'); F(x, 0, H - 1, W, 1, '#3d3a31');   // 스커트
  streaks(x, W, 8, 6, 14, '#7a6236'); streaks(x, W, 28, 8, 18, '#5a4a2e');                    // 녹물
  for (let i = 0; i < 60; i++) P(x, rnd() * W, R(36, H - 5), sh('#4a4536', 1, R(0.3, 0.6)));   // 바퀴 쪽 튄 때
});
// 운전실 안 벽: 짙은 회녹색 칠, 아래 걸레받이
def('cabWall', 24, 36, { rep: [1.5, 2.25] }, (x, W, H) => { F(x, 0, 0, W, H, '#4b5249'); speck(x, 0, 0, W, H, '#4b5249', 60, 0.08); F(x, 0, 33, W, 3, '#30342f'); F(x, 0, 12, W, 1, '#3e443c'); streaks(x, W, 13, 3, 10, '#353a33'); });
def('railRun', 8, 8, { rep: [1, 1] }, (x, W, H) => { F(x, 0, 0, W, H, '#45433f'); F(x, 0, 0, W, 2, '#7e7d79'); speck(x, 0, 2, W, 6, '#45433f', 10, 0.2); });
def('carRoof', 16, 16, { rep: [2, 2] }, (x, W, H) => { F(x, 0, 0, W, H, '#55534c'); speck(x, 0, 0, W, H, '#55534c', 60, 0.15); for (let j = 0; j < H; j += 8) F(x, 0, j, W, 1, '#45433d'); });
def('bellows', 4, 16, { rep: [0.12, 2] }, (x, W, H) => { F(x, 0, 0, W, H, '#1c1c1d'); F(x, 0, 0, 2, H, '#2a2a2b'); P(x, 0, 3, '#3a3a3a'); P(x, 2, 9, '#111'); });
// 행선 표시(바깥, 발광): 검은 바탕 주황 LED '회송'
def('destSign', 40, 12, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#0c0a08'); F(x, 0, 0, W, 1, '#2a2622'); F(x, 0, H - 1, W, 1, '#2a2622');
  text(x, '회송', W / 2, 0, 12, '#ff9a2a', { align: 'center', th: 110 });
  for (let j = 1; j < H - 1; j += 2) for (let i = 0; i < W; i++) if (i % 2) P(x, i, j, 'rgba(12,10,8,0.55)');   // LED 점 격자
});
// 객차 부품 아틀라스(한 재질 = 한 draw call). 칸: [x, y, w, h] (캔버스 픽셀, 256×128)
export const CAR_ATLAS = {
  steel: [0, 0, 4, 4], steelDark: [4, 0, 4, 4], rubber: [8, 0, 4, 4], alu: [12, 0, 4, 4], doorPaint: [16, 0, 4, 4], cabPaint: [20, 0, 4, 4],
  cabSeat: [24, 0, 4, 4], handle: [28, 0, 4, 4], threshold: [32, 0, 4, 4], floorDark: [36, 0, 4, 4], consoleTop: [40, 0, 4, 4], red: [44, 0, 4, 4],
  black: [48, 0, 4, 4], cream: [52, 0, 4, 4], line0: [56, 0, 4, 4], frameDark: [60, 0, 4, 4], needle: [64, 0, 4, 4], bogie: [68, 0, 4, 4],
  wheel: [72, 0, 4, 4], amber: [76, 0, 4, 4], lens: [80, 0, 4, 4], paper: [84, 0, 4, 4],
  carNo0: [0, 8, 48, 12], carNo1: [48, 8, 48, 12], carNo2: [96, 8, 48, 12], seatSign: [144, 8, 48, 12], cabSign: [192, 8, 48, 12],
  emergency: [192, 20, 16, 12], speaker: [208, 20, 16, 12], intercom: [224, 20, 16, 12],
  doorWarn: [0, 32, 64, 24], route: [64, 32, 160, 28], fan: [224, 32, 24, 24],
  ad0: [0, 60, 60, 24], ad1: [60, 60, 60, 24], ad2: [120, 60, 60, 24], ad3: [180, 60, 60, 24],
  console: [0, 84, 64, 32], cabBack: [64, 84, 48, 16], headlight: [0, 116, 16, 8], tail: [16, 116, 8, 8], vent: [24, 116, 16, 8], plateBack: [40, 116, 24, 8],
  // 수정 1라운드: 객실 끝 벽 큰 호차 표지('3호차' + 칸 번호), 출입문 위 진행 방향 스티커(S면 ▶ / N면 ◀ — 둘 다 열차 앞(+x)을 가리킴)
  carBig0: [0, 128, 64, 24], carBig1: [64, 128, 64, 24], carBig2: [128, 128, 64, 24], dirR: [192, 128, 64, 14], dirL: [192, 144, 64, 14],
  // 연결문 아래 판의 큰 호차 숫자(그 문이 속한 칸): 어둠(160×90)에서 3m 밖에서도 숫자가 읽히는 크기
  carDoor0: [0, 160, 24, 32], carDoor1: [24, 160, 24, 32], carDoor2: [48, 160, 24, 32],
};
export const CAR_ATLAS_SIZE = [256, 192];
for (let k = 0; k < 12; k++) CAR_ATLAS['doorNo' + k] = [16 * k, 20, 16, 12];   // 호차-문 번호 '1-1'..'3-4' (k = 호차 순서(1호차 0)×4 + 문)
export const CAR_NUMBERS = ['0-0301', '0-0302', '0-0303'];                       // 1·2·3호차 칸 번호판
def('carAtlas', 256, 192, { alpha: true, text: true }, (x) => {
  const A = CAR_ATLAS, box = (k, c) => { const [X, Y, W, H] = A[k]; F(x, X, Y, W, H, c); return [X, Y, W, H]; };
  for (const [k, c] of [['steel', '#a7aaa6'], ['steelDark', '#5e605e'], ['rubber', '#1e1e1f'], ['alu', '#8e918c'], ['doorPaint', '#9c9a8a'], ['cabPaint', '#4d564c'],
    ['cabSeat', '#2a3448'], ['handle', '#8a8676'], ['threshold', '#8a8c86'], ['floorDark', '#3e3b35'], ['consoleTop', '#3a3f3a'], ['red', '#8e2a22'],
    ['black', '#121212'], ['cream', '#d6cfb6'], ['line0', '#6c7a49'], ['frameDark', '#3a3b38'], ['needle', '#d89a3a'], ['bogie', '#2a2826'], ['wheel', '#3c3a37'],
    ['amber', '#d08a2a'], ['lens', '#d9d2b0'], ['paper', '#d8d2bd']]) box(k, c);
  { const [X, Y] = A.steel; P(x, X, Y, '#c4c6c2'); P(x, X + 2, Y + 1, '#c4c6c2'); }
  { const [X, Y] = A.threshold; for (let i = 0; i < 4; i += 2) F(x, X + i, Y, 1, 4, '#6a6c66'); }
  // 칸 번호판: 검은 판 흰 글씨 '0-0301' (아틀라스 칸 = 1·2·3호차)
  CAR_NUMBERS.forEach((t, k) => { const [X, Y, W, H] = box('carNo' + k, '#1d2126'); F(x, X, Y, W, 1, '#3a3f46'); text(x, t, X + W / 2, Y + 1, 10, '#e6e4da', { align: 'center', font: 'Galmuri9' }); });
  // 호차-문 번호(문 옆 비상 위치 표시): 쑥색 바탕 흰 글씨
  for (let k = 0; k < 12; k++) { const [X, Y, W, H] = box('doorNo' + k, LINE0D); F(x, X + 1, Y + 1, W - 2, H - 2, '#6c7a49'); text(x, `${(k >> 2) + 1}-${(k & 3) + 1}`, X + W / 2, Y + 1, 10, '#f2f0e6', { align: 'center', font: 'Galmuri9' }); }
  { const [X, Y, W] = box('seatSign', '#e4dfcf'); F(x, X, Y, W, 2, '#8a5a2a'); text(x, '노약자석', X + W / 2, Y + 2, 10, '#3a2a1a', { align: 'center', font: 'Galmuri9', maxW: W - 2 }); }
  { const [X, Y, W, H] = box('cabSign', '#2a3a5a'); F(x, X, Y, W, 1, '#3e5078'); F(x, X, Y + H - 1, W, 1, '#1c2840'); text(x, '승무원 전용', X + W / 2, Y + 1, 10, '#e6e0cc', { align: 'center', font: 'Galmuri9', maxW: W - 2 }); }
  { const [X, Y, W, H] = box('emergency', '#3a3322'); F(x, X + 1, Y + 1, W - 2, H - 2, '#d8b13a'); F(x, X + 1, Y + 1, W - 2, 1, '#e6c45a');
    F(x, X + 4, Y + 3, 8, 2, '#24211a'); F(x, X + 7, Y + 5, 2, 4, '#24211a'); F(x, X + 6, Y + 9, 4, 1, '#24211a'); }   // 비상 콕(T자 손잡이)
  { const [X, Y, W, H] = box('speaker', '#bdb8a6'); for (let j = 2; j < H - 1; j += 2) F(x, X + 2, Y + j, W - 4, 1, '#6e6a5e'); }
  { const [X, Y, W, H] = box('intercom', '#9a9c98'); F(x, X + 3, Y + 2, W - 6, 4, '#3a3c3a'); disc(x, X + 8, Y + 8.5, 1.6, '#2a5a8a'); }
  // '문에 기대지 마시오' 스티커(1985년 말투)
  { const [X, Y, W, H] = box('doorWarn', '#2a3a5a'); F(x, X, Y, W, 1, '#4a5c84'); F(x, X, Y + H - 1, W, 1, '#1c2840'); F(x, X, Y, 1, H, '#4a5c84'); F(x, X + W - 1, Y, 1, H, '#1c2840');
    text(x, '문에 기대지', X + W / 2, Y + 1, 10, '#e6e0cc', { align: 'center', font: 'Galmuri9' }); text(x, '마시오', X + W / 2, Y + 12, 10, '#e6e0cc', { align: 'center', font: 'Galmuri9' }); }
  // 0호선 노선도(가상): 쑥색 줄, 역 점, 지금 역(솔고개)만 빨강. 이름은 닳아 몇 개만 읽힘
  { const [X, Y, W, H] = box('route', '#e2ddcc'); F(x, X, Y, W, 1, '#9a9684'); F(x, X, Y + H - 1, W, 1, '#9a9684');
    disc(x, X + 6.5, Y + 13.5, 5, LINE0); text(x, '0', X + 4, Y + 9, 10, '#f2f0e6', { font: 'Galmuri9' });
    F(x, X + 16, Y + 13, W - 20, 2, '#6c7a49');
    // 역 이름은 위·아래 번갈아(겹치지 않게). 철교 자리는 이름 없이 물결, 빈터 다음은 지워져 못 읽음
    const st = [[22, '', 0], [44, '솔고개', -1], [70, '새터말', 1], [96, '안골', -1], [118, '', 0], [140, '빈터', 1]];
    st.forEach(([sx, n, up], k) => { disc(x, X + sx, Y + 13.5, k === 1 ? 2.6 : 1.8, k === 1 ? '#2a3a5a' : '#f1eee2'); if (k !== 1) ring(x, X + sx, Y + 13.5, 1.8, LINE0D); if (n) text(x, n, X + sx, Y + (up < 0 ? 1 : 16), 10, k === 1 ? '#1e2a40' : '#3a3f30', { align: 'center', font: 'Galmuri9', wear: k > 3 ? 0.3 : 0.08 }); });
    for (let i = 0; i < 9; i++) P(x, X + 110 + i * 2, Y + (i % 2 ? 19 : 20), '#6a8aa0');           // 철교(강 물결)
    for (let i = 0; i < 6; i++) P(x, X + 150 + i, Y + 13 + (i % 2), '#b8b4a4');                    // 그 뒤는 닳아 지워짐
    F(x, X, Y, W, H, 'rgba(235,225,190,0.14)'); }
  // 천장 선풍기 망(1985년 객차), 광고 4장(가상, 바램), 운전대
  { const [X, Y, W] = A.fan, c = X + W / 2 - 0.5; disc(x, c, Y + W / 2 - 0.5, 11, '#b8b4a4'); ring(x, c, Y + W / 2 - 0.5, 11, '#7a776a'); ring(x, c, Y + W / 2 - 0.5, 7.5, '#8a877a'); ring(x, c, Y + W / 2 - 0.5, 4, '#8a877a');
    for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283; line(x, c + Math.cos(a) * 2, Y + W / 2 - 0.5 + Math.sin(a) * 2, c + Math.cos(a) * 10, Y + W / 2 - 0.5 + Math.sin(a) * 10, '#7a776a'); }
    disc(x, c, Y + W / 2 - 0.5, 2, '#5a584f'); }
  { const [X, Y, W, H] = box('ad0', '#c9dadc'); for (let j = 0; j < H; j++) F(x, X, Y + j, W, 1, mixc('#cfdedf', '#a9c2c6', j / H));
    text(x, '새솔치과', X + 22, Y + 3, 10, '#3d6d92', { align: 'center', font: 'Galmuri9' }); text(x, '진료 밤 9시까지', X + 22, Y + 13, 10, '#7a96aa', { align: 'center', font: 'Galmuri9', maxW: 40, wear: 0.2 });
    F(x, X + 46, Y + 5, 9, 12, '#eef0ea'); F(x, X + 48, Y + 15, 2, 4, '#eef0ea'); F(x, X + 52, Y + 15, 2, 4, '#eef0ea'); F(x, X, Y, W, H, 'rgba(245,240,215,0.3)'); }
  { const [X, Y, W, H] = box('ad1', '#e7e2d2'); F(x, X, Y, 18, H, '#3f4f7a'); text(x, '명문', X + 9, Y + 2, 10, '#f0eee6', { align: 'center', font: 'Galmuri9' }); text(x, '학원', X + 9, Y + 12, 10, '#f0eee6', { align: 'center', font: 'Galmuri9' });
    text(x, '합격', X + 40, Y + 2, 12, '#2a3a5a', { align: 'center' }); for (let j = 16; j < 22; j += 3) F(x, X + 22, Y + j, RI(20, 34), 1, '#8d8a80'); F(x, X, Y, W, H, 'rgba(250,245,220,0.32)'); }
  { const [X, Y, W, H] = box('ad2', '#d9c9a6'); F(x, X + 2, Y + 2, W - 4, H - 4, '#e6dcc0');
    text(x, '은행골 예식장', X + W / 2, Y + 3, 10, '#3a4a3c', { align: 'center', font: 'Galmuri9', maxW: W - 6 }); text(x, '주차 완비', X + W / 2, Y + 13, 10, '#6a6e5c', { align: 'center', font: 'Galmuri9', wear: 0.3 });
    F(x, X, Y, W, H, 'rgba(240,230,200,0.3)'); }
  { const [X, Y, W, H] = box('ad3', '#dedad0'); F(x, X, Y, W, 4, '#2a3a5a');                 // 유실물 안내(주인을 찾습니다)
    text(x, '주인을 찾습니다', X + W / 2, Y + 5, 10, '#1e2a40', { align: 'center', font: 'Galmuri9', maxW: W - 4 }); text(x, '유실물 보관 7년', X + W / 2, Y + 14, 10, '#5a5a5a', { align: 'center', font: 'Galmuri9', maxW: W - 6, wear: 0.15 });
    F(x, X, Y, W, H, 'rgba(240,235,215,0.22)'); }
  // 운전대 앞면: 짙은 회녹색 판, 둥근 계기 셋(흰 바탕), 작은 단추 줄, 손잡이 홈
  { const [X, Y, W, H] = box('console', '#3c443c'); F(x, X, Y, W, 1, '#56604f');
    for (const [cx, r] of [[10, 6], [26, 6], [42, 5]]) { disc(x, X + cx, Y + 10, r, '#d8d2ba'); ring(x, X + cx, Y + 10, r, '#1a1a18'); for (let k = 0; k < 7; k++) { const a = Math.PI * (0.8 + k * 0.233); P(x, X + cx + Math.cos(a) * (r - 1.5), Y + 10 + Math.sin(a) * (r - 1.5), '#2a2a28'); } P(x, X + cx, Y + 10, '#1a1a18'); }
    for (let i = 0; i < 8; i++) F(x, X + 4 + i * 7, Y + 21, 4, 3, ['#3a5272', '#2a6a3a', '#c09030', '#5a5c58'][i % 4]);
    F(x, X + 52, Y + 4, 8, 14, '#1a1c1a'); F(x, X + 55, Y + 5, 2, 12, '#0c0c0c');
    for (let j = 27; j < H - 1; j += 2) F(x, X + 4, Y + j, W - 8, 1, '#323a32');
    for (let i = 0; i < 30; i++) P(x, X + rnd() * W, Y + rnd() * H, sh('#22261f', 1, 0.5)); }
  { const [X, Y, W, H] = box('cabBack', '#4d564c'); F(x, X + 2, Y + 2, W - 4, 5, '#1d2126'); text(x, '0-03', X + W / 2, Y + 7, 10, '#c9c2aa', { align: 'center', font: 'Galmuri9' }); }
  { const [X, Y, W, H] = box('headlight', '#2a2a28'); disc(x, X + 4, Y + 4, 3, '#d9d2b0'); disc(x, X + 12, Y + 4, 3, '#d9d2b0'); }
  { const [X, Y] = box('tail', '#2a2a28'); disc(x, X + 4, Y + 4, 3, '#6a1a16'); }
  { const [X, Y, W, H] = box('vent', '#7d7f7c'); for (let i = 1; i < W; i += 2) F(x, X + i, Y + 1, 1, H - 2, '#3a3c3a'); }
  { const [X, Y, W, H] = box('plateBack', '#3a3b38'); F(x, X + 1, Y + 1, W - 2, H - 2, '#55574f'); }
  // 큰 호차 표지(객실 끝 벽, 연결문 위): 검은 판 왼쪽 끝 쑥색 띠, 흰 큰 숫자 + '호차', 아래 칸 번호. 3m 밖 저해상도에서도 숫자가 읽히게
  CAR_NUMBERS.forEach((t, k) => {
    const [X, Y, W, H] = box('carBig' + k, '#16191d'); F(x, X, Y, W, 1, '#3a3f46'); F(x, X, Y + H - 1, W, 1, '#0c0e10'); F(x, X, Y, 3, H, LINE0);
    text(x, String(k + 1), X + 13, Y + 0, 24, '#f4f2ea', { align: 'center', font: 'Galmuri11' });
    text(x, '호차', X + 25, Y + 1, 12, '#f0eee4', { font: 'Galmuri11' });
    text(x, t, X + 25, Y + 13, 10, '#a8a69c', { font: 'Galmuri9', maxW: W - 27 });
  });
  // 연결문 호차 숫자 판: 검은 판 쑥색 테, 흰 큰 숫자, 아래 '호차'
  CAR_NUMBERS.forEach((t, k) => {
    const [X, Y, W, H] = box('carDoor' + k, LINE0D); F(x, X + 1, Y + 1, W - 2, H - 2, '#16191d');
    text(x, String(k + 1), X + W / 2, Y + 0, 24, '#f4f2ea', { align: 'center', font: 'Galmuri11' });
    text(x, '호차', X + W / 2, Y + 21, 10, '#dcd8cc', { align: 'center', font: 'Galmuri9', maxW: W - 3 });
  });
  // 진행 방향 스티커(쑥색 바탕, 미색 화살표·글씨): dirR = 글씨 + ▶(화살표가 오른쪽), dirL = ◀ + 글씨
  for (const [k, right] of [['dirR', true], ['dirL', false]]) {
    const [X, Y, W, H] = box(k, '#56653d'); F(x, X, Y, W, 1, '#6f7d4b'); F(x, X, Y + H - 1, W, 1, '#3c4728');
    const ax = right ? X + W - 12 : X + 1, tx = right ? X + 2 : X + 13, cy = Y + H / 2;
    for (let i = 0; i < 5; i++) F(x, right ? ax + 5 + i : ax + 5 - i, cy - 5 + i, 1, (5 - i) * 2, '#efe9d4');   // 삼각형 머리
    F(x, right ? ax : ax + 5, cy - 2, 6, 4, '#efe9d4');                                                           // 화살 몸통
    text(x, '진행방향', tx, Y + 2, 10, '#efe9d4', { font: 'Galmuri9' });
  }
});
def('adAcademy2', 40, 56, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#e7e2d2');
  F(x, 0, 0, W, 12, '#3f4f7a');
  text(x, '명문학원', 20, 1, 10, '#f0eee6', { align: 'center', font: 'Galmuri9', maxW: W - 2 });
  blurFace(x, 13, 28, 7, 9, '#dcc4b0', '#22201f');
  text(x, '합격', 30, 18, 10, '#2a3a5a', { align: 'center', font: 'Galmuri9' });
  text(x, '수학', 30, 30, 10, '#3f4f7a', { align: 'center', font: 'Galmuri9' });
  F(x, 2, 44, W - 4, 1, '#3f4f7a');
  for (let j = 47; j < 54; j += 3) F(x, 4, j, RI(18, 30), 1, '#8d8a80');
  F(x, 0, 0, W, H, 'rgba(250,245,220,0.30)');
  streaks(x, W, 0, 5, 50, '#9a8a5a');
});
// 2장 정차역 역명판(1장 stationSign과 같은 틀): 한글 크게 / 로마자 / 한자 작게. 앞뒤 역 이름은 닳아 반쯤만 읽힘
export function stationSignTex(key, o) {
  const name = 'stationSign:' + key;
  if (!DEFS[name]) def(name, 128, 48, { text: true }, (x, W, H) => {
    F(x, 0, 0, W, H, '#e1ded2');
    for (let i = 0; i < 180; i++) P(x, rnd() * W, rnd() * H, sh('#d3cfbf', 1, 0.8));
    F(x, 0, 0, W, 3, LINE0); F(x, 0, 3, W, 1, LINE0D);
    F(x, 0, 39, W, 9, LINE0); F(x, 0, 39, W, 1, LINE0D);
    for (const [ax, dir] of [[4, -1], [W - 5, 1]]) for (let k = 0; k < 4; k++) F(x, ax + dir * k, 43 - k, 1, k * 2 + 1, '#ecebe2');
    if (o.prev) text(x, o.prev, 12, 39, 10, 'rgba(236,235,226,0.55)', { wear: 0.6 });
    if (o.next) text(x, o.next, W - 12, 39, 10, 'rgba(236,235,226,0.55)', { wear: 0.6, align: 'right' });
    F(x, W / 2, 41, 1, 6, '#c8ccb4');
    badge0(x, 13, 16, 7);
    text(x, o.name, 62, 5, 24, '#1c1e21', { align: 'center', maxW: 70 });
    text(x, o.hanja, 112, 9, 12, '#3b3d41', { align: 'center', font: 'Galmuri11', maxW: 28 });
    text(x, o.roman, 62, 28, 10, '#2e3034', { align: 'center', font: 'Galmuri9' });
    for (let i = 0; i < (o.wear || 26); i++) P(x, rnd() * W, 4 + rnd() * 34, sh('#bdb8a4', 1, 0.9));
    if (o.grime) { streaks(x, W, 0, 10, 30, '#7a6a48'); F(x, 0, 0, W, H, 'rgba(60,50,30,0.12)'); }
  });
  return name;
}
// 빈터: '재개발 구역 출입 통제' 현수막(가상 조합명). 흰 천, 빨간 큰 글씨, 아래 작은 검은 글씨, 끈 구멍
def('banner', 128, 24, { text: true, alpha: true }, (x, W, H) => {
  F(x, 0, 1, W, H - 2, '#dcd8cc'); for (let i = 0; i < 90; i++) P(x, rnd() * W, 1 + rnd() * (H - 2), sh('#c9c4b4', 1, 0.8));
  for (let j = 1; j < H - 1; j++) { P(x, 0, j, 'rgba(0,0,0,0)'); if (rnd() < 0.3) P(x, W - 1, j, 'rgba(0,0,0,0)'); }
  text(x, '재개발 구역 출입 통제', W / 2, 1, 12, '#22407a', { align: 'center', maxW: W - 6 });
  text(x, '빈터1구역 주택재개발정비사업조합', W / 2, 13, 10, '#2a2a2a', { align: 'center', font: 'Galmuri9', maxW: W - 10 });
  for (const cx of [2, W - 3]) { disc(x, cx, 3, 1, '#7a7466'); disc(x, cx, H - 4, 1, '#7a7466'); }
  streaks(x, W, 1, 8, 14, '#8a7a5a');
  for (let i = 0; i < 4; i++) { const cx = RI(8, W - 8); line(x, cx, 1, cx + RI(-3, 3), H - 2, 'rgba(120,110,90,0.25)'); }   // 접힌 주름
});
// 빈터 출구 계단 위 가로등(발광): 주황 나트륨등
def('streetLamp', 8, 8, {}, (x, W, H) => { F(x, 0, 0, W, H, '#2a2622'); F(x, 1, 2, 6, 4, '#ffb050'); F(x, 2, 3, 4, 2, '#ffe0a0'); });
// 터널(달리는 구간): 콘크리트 라이닝 6m × 높이 4m. 1.5m마다 이음, 2.3m 높이 케이블 선반 두 줄, 위쪽 배관, 흘러내린 물 얼룩
def('tunnelRun', 48, 32, { rep: [6, 4] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#292826'); speck(x, 0, 0, W, H, '#292826', 260, 0.22);
  for (let i = 0; i < W; i += 12) { F(x, i, 0, 1, H, '#191817'); F(x, i + 1, 0, 1, H, '#33312e'); }   // 라이닝 이음(1.5m)
  F(x, 0, 2, W, 2, '#3a3936'); F(x, 0, 4, W, 1, '#1a1918');                                         // 위 배관
  for (const y of [13, 15]) { F(x, 0, y, W, 1, '#141413'); F(x, 0, y - 1, W, 1, '#2f2e2b'); }       // 케이블 두 줄(2.3m 높이)
  for (let i = 3; i < W; i += 6) { F(x, i, 12, 1, 4, '#3a3935'); P(x, i, 12, '#4a4844'); }            // 케이블 받침
  F(x, 0, H - 4, W, 4, '#201f1d'); speck(x, 0, H - 4, W, 4, '#201f1d', 30, 0.3);                    // 아래 때
  streaks(x, W, 5, 8, 26, '#141311');
  for (let i = 0; i < 3; i++) blot(x, RI(4, W - 4), RI(18, 26), RI(2, 4), RI(1, 3), '#1d1c1a', 0.6);
});
def('trackRun', 32, 32, { rep: [1.2, 1.2] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#302d29');
  for (let i = 0; i < 420; i++) P(x, rnd() * W, rnd() * H, pick(['#24221f', '#3e3a34', '#4a4640', '#2b2825', '#36322e']));
  for (const sx of [3, 19]) { F(x, sx, 0, 6, H, '#4e4b45'); F(x, sx, 0, 1, H, '#403d39'); F(x, sx + 5, 0, 1, H, '#383532'); speck(x, sx, 0, 6, H, '#4e4b45', 20, 0.12); }
});
// 터널 등(발광면, 25m마다): 철망 덮개 속 백열등
def('lampRun', 8, 6, {}, (x, W, H) => { F(x, 0, 0, W, H, '#3a3934'); F(x, 1, 1, W - 2, H - 2, '#ffd9a0'); F(x, 2, 2, W - 4, H - 4, '#fff1cf'); for (let i = 1; i < W - 1; i += 2) F(x, i, 1, 1, H - 2, 'rgba(58,57,52,0.6)'); });
// 창 빛 웅덩이(가산 혼합): 가장자리가 계단처럼 풀리는 직사각형
def('spill', 16, 16, {}, (x, W, H) => {
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const dx = Math.abs(i + 0.5 - W / 2) / (W / 2), dy = Math.abs(j + 0.5 - H / 2) / (H / 2);
    const v = Math.max(0, 1 - Math.max(0, dx - 0.55) / 0.45) * Math.max(0, 1 - Math.max(0, dy - 0.45) / 0.55);
    const q = Math.round(v * 6) / 6; if (q > 0) F(x, i, j, 1, 1, `rgb(${q * 255 | 0},${q * 255 | 0},${q * 255 | 0})`);
  }
});
// 세나루 철교: 녹슨 강재, 명판, 검은 강, 불 꺼진 아파트 실루엣, 밤하늘
def('truss', 8, 8, { rep: [0.6, 0.6] }, (x, W, H) => { F(x, 0, 0, W, H, '#2a2622'); speck(x, 0, 0, W, H, '#2a2622', 20, 0.2); P(x, 1, 1, '#4a4038'); P(x, 5, 5, '#4a4038'); P(x, 3, 6, '#5a3a24'); });
def('plate1985', 48, 16, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#3e3528'); F(x, 1, 1, W - 2, H - 2, '#5a4c36'); F(x, 1, 1, W - 2, 1, '#6e5e44');
  text(x, '三津橋', W / 2, 0, 12, '#b8a47a', { align: 'center', font: 'Galmuri11', maxW: W - 4 });
  text(x, '1985', W / 2, 7, 10, '#a8946a', { align: 'center', font: 'Galmuri9' });
  for (const [cx, cy] of [[2, 2], [W - 3, 2], [2, H - 3], [W - 3, H - 3]]) P(x, cx, cy, '#8a7a5a');
  streaks(x, W, 2, 5, 12, '#2a3a2a');
});
def('river', 32, 32, { rep: [7, 7] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#06080a');
  for (let i = 0; i < 26; i++) { const X = RI(0, W - 1), Y = RI(0, H - 1), L = RI(2, 6); F(x, X, Y, L, 1, pick(['#10161c', '#0d1217', '#151c22'])); }
  for (let i = 0; i < 4; i++) P(x, RI(0, W - 1), RI(0, H - 1), '#202830');
});
def('city', 256, 64, { alpha: true }, (x, W, H) => {
  const c = '#030304';
  for (let i = 0; i < W; i++) { const h = 6 + Math.round(3 * Math.sin(i * 0.03) + 2 * Math.sin(i * 0.11 + 1)); F(x, i, H - h, 1, h, '#07080a'); }   // 먼 산등성이
  let X = 0;
  while (X < W) {
    const w = RI(10, 22), h = RI(16, 44), gap = RI(1, 6);
    F(x, X, H - h, w, h, c);
    if (rnd() < 0.45) F(x, X + RI(1, w - 5), H - h - 3, RI(3, 5), 3, c);                  // 옥상 물탱크·계단실
    if (rnd() < 0.2) F(x, X + RI(1, w - 2), H - h - 7, 1, 7, c);                           // 안테나
    for (let j = H - h + 3; j < H - 2; j += 3) if (rnd() < 0.5) F(x, X + 1, j, w - 2, 1, '#050607');   // 층 줄(불빛 없음)
    X += w + gap;
  }
  F(x, 0, H - 4, W, 4, c);
});
// 밤하늘(구 UV: 위 = 천정, 가운데 = 지평선). 불빛 없는 도시라 지평선만 아주 조금 밝음(실루엣이 읽히게)
def('sky', 4, 32, {}, (x, W, H) => { for (let j = 0; j < H; j++) { const t = j / (H - 1), h = Math.max(0, 1 - Math.abs(t - 0.52) / 0.5); F(x, 0, j, W, 1, mixc('#040509', '#121620', Math.pow(h, 2.2))); } });
def('signalY', 4, 4, {}, (x, W, H) => { F(x, 0, 0, W, H, '#1a1508'); F(x, 1, 1, 2, 2, '#ffc838'); });

// ─────────────────────────────────────────────
// 「막차 이후」(hunt, js/hunt/world.js): 숙직실·화장실·지하 2층 방·터널·빈터역(공사 중)·셔터 제어반·방송 패널
// 숙직실 장판(누런 비닐 장판, 이음매와 눌린 자국)
def('jangpan', 32, 32, { rep: [0.9, 0.9] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#a2823f'); speck(x, 0, 0, W, H, '#a2823f', 160, 0.07);
  for (let i = 0; i < 6; i++) blot(x, RI(4, W - 4), RI(4, H - 4), RI(2, 5), RI(2, 4), '#8e7036', 0.5);
  F(x, 0, 0, W, 1, '#7d6230'); for (let i = 0; i < W; i += 3) P(x, i, 1, '#b6954e');
});
// 화장실 벽 흰 타일(20cm) + 줄눈 때 / 바닥 작은 타일
def('tileWhite', 32, 32, { rep: [0.8, 0.8] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#cfcdc2');
  for (let j = 0; j < H; j += 8) for (let i = 0; i < W; i += 8) { F(x, i + 1, j + 1, 6, 6, sh('#d8d6cb', 1 + R(-0.03, 0.03))); P(x, i + 2, j + 2, '#e6e4da'); }
  for (let i = 0; i < W; i += 8) { F(x, i, 0, 1, H, '#9a978a'); F(x, 0, i, W, 1, '#9a978a'); }
  streaks(x, W, 0, 4, 28, '#8a7c58');
});
def('tileSmall', 32, 32, { rep: [0.6, 0.6] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#6f777a');
  for (let j = 0; j < H; j += 4) for (let i = 0; i < W; i += 4) F(x, i, j, 3, 3, pick(['#8a9396', '#7f888b', '#959ea0', '#858d90']));
  for (let i = 0; i < 5; i++) blot(x, RI(4, W - 4), RI(4, H - 4), RI(2, 5), RI(2, 4), '#4f5552', 0.4);
});
// 화장실 칸막이(베이지 합판) / 칸 문(잠금 표시·옷걸이·낙서)
def('stallPanel', 16, 16, { rep: [1.0, 1.0] }, (x, W, H) => { F(x, 0, 0, W, H, '#ab9f80'); speck(x, 0, 0, W, H, '#ab9f80', 30, 0.06); line(x, 3, 9, 7, 8, '#7c735c'); });
def('stallDoor', 24, 48, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#ab9f80'); speck(x, 0, 0, W, H, '#ab9f80', 50, 0.06);
  F(x, 1, 1, W - 2, 1, '#bdb193'); F(x, 19, 22, 3, 3, '#7a7a74'); F(x, 20, 23, 1, 1, '#2f8a44');
  F(x, 10, 6, 4, 2, '#6f6d66'); for (let i = 0; i < 3; i++) line(x, RI(3, 10), RI(28, 40), RI(8, 18), RI(28, 42), 'rgba(40,40,60,0.55)');
  F(x, 0, H - 3, W, 3, '#8a7f64');
});
// 지하 2층 철문(회청색 페인트, 발차기 판, '관계자외 출입금지' 스티커)
def('metalDoor', 32, 64, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#5b676b'); speck(x, 0, 0, W, H, '#5b676b', 70, 0.07);
  F(x, 0, 0, W, 1, '#6d797d'); F(x, 0, 0, 1, H, '#4a5558');
  F(x, 4, 9, 24, 12, '#e4e0d2'); F(x, 4, 9, 24, 1, '#b0302a');
  text(x, '관계자외', 16, 9, 10, '#a8281f', { align: 'center', font: 'Galmuri9', maxW: 23 });
  text(x, '출입금지', 16, 15, 10, '#2a2a2a', { align: 'center', font: 'Galmuri9', maxW: 23, sy: 0.6 });
  F(x, 24, 31, 5, 2, '#b8bab4'); F(x, 26, 34, 2, 2, '#8f918b');
  F(x, 0, 54, W, 10, '#4d585b'); for (let i = 0; i < 30; i++) P(x, rnd() * W, R(52, 64), sh('#3a4244', 1, 0.7));
  streaks(x, W, 22, 4, 30, '#4a3e2c');
});
// 셔터 제어반(벽에 붙은 철함): 퓨즈 · 열쇠 · 카드 세 칸과 아래 표시등 자리, '셔터 올림' 단추
def('exitPanel', 64, 80, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#4d524f'); speck(x, 0, 0, W, H, '#4d524f', 90, 0.08); F(x, 0, 0, W, 1, '#6a706c'); F(x, 0, H - 1, W, 1, '#2c302e');
  F(x, 3, 3, W - 6, 12, '#23304a'); text(x, '셔터 제어반', W / 2, 3, 10, '#e9ebe4', { align: 'center', font: 'Galmuri9', maxW: W - 10 });
  const cell = (y, label) => { F(x, 4, y, W - 8, 15, '#3a3e3c'); F(x, 4, y, W - 8, 1, '#5e6461'); text(x, label, 7, y + 3, 10, '#d8d4c4', { font: 'Galmuri9' }); };
  cell(19, '퓨즈'); F(x, 34, 22, 22, 9, '#151615'); F(x, 36, 24, 18, 5, '#0a0a0a'); F(x, 34, 22, 22, 1, '#6f7470');
  cell(37, '열쇠'); disc(x, 45, 44, 4.5, '#9a9c96'); disc(x, 45, 44, 3, '#2a2b2a'); F(x, 44, 42, 2, 5, '#0a0a0a');
  cell(55, '카드'); F(x, 34, 57, 22, 11, '#1a1c1b'); F(x, 36, 59, 18, 4, '#28402e'); F(x, 37, 64, 16, 2, '#0c0c0c');
  disc(x, 12, 75, 2.5, '#141414'); disc(x, 52, 75, 2.6, '#6a1a16'); text(x, '올림', 32, 70, 10, '#c9c5b6', { align: 'center', font: 'Galmuri9', maxW: 24 });
  streaks(x, W, 16, 5, 40, '#2e2a22');
});
// 역무실 구내 방송 패널: 스피커 망 + 구역 단추 넷 + 마이크 자리
def('paPanel', 64, 48, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#b8b09a'); speck(x, 0, 0, W, H, '#b8b09a', 60, 0.06); F(x, 0, H - 2, W, 2, '#8a8370');
  F(x, 2, 2, W - 4, 11, '#5a3a2c'); text(x, '구내 방송', W / 2, 2, 10, '#efe8d6', { align: 'center', font: 'Galmuri9', maxW: W - 8 });
  for (let j = 16; j < 30; j += 2) for (let i = 4; i < 22; i += 2) P(x, i, j, '#3e3a32');
  ['대합실', '승강장', '터널', '빈터역'].forEach((s, k) => { const bx = 26 + (k % 2) * 19, by = 15 + (k >> 1) * 15; F(x, bx, by, 17, 6, '#ece6d2'); F(x, bx, by + 6, 17, 1, '#6a6452'); text(x, s, bx + 8.5, by + 6, 10, '#2a2a2a', { align: 'center', font: 'Galmuri9', maxW: 17, sy: 0.7 }); });
  disc(x, 12, 39, 4, '#2a2a28'); disc(x, 12, 39, 2, '#5a5a56'); F(x, 26, 44, 34, 1, '#6a6452');
});
// 공사장: 파란 방수포 · 시멘트 포대 · '공사 중' 판 · 노랑검정 줄 · 상자 · 고압 배전반 · 공조기 · 쇠창살 · 대피소 표지
def('tarp', 16, 16, { rep: [1.0, 1.0] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#2c548e'); for (let j = 0; j < H; j += 4) F(x, 0, j, W, 1, '#24467a');
  for (let i = 0; i < W; i += 4) F(x, i, 0, 1, H, '#3361a2'); line(x, 2, 3, 13, 11, '#1f3d6a'); P(x, 1, 1, '#c8c8c0');
});
def('cementBag', 24, 16, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#b49b6c'); speck(x, 0, 0, W, H, '#b49b6c', 40, 0.08); F(x, 0, 0, W, 2, '#9a8456');
  text(x, '시멘트', W / 2, 2, 10, '#a3281f', { align: 'center', font: 'Galmuri9', maxW: W - 2, sy: 0.8 });
  text(x, '40kg', W / 2, 9, 10, '#2a2a2a', { align: 'center', font: 'Galmuri9', maxW: 14, sy: 0.6 });
  for (let i = 0; i < 6; i++) P(x, rnd() * W, rnd() * H, '#d8d6cc');
});
def('gongsaBoard', 64, 32, { text: true }, (x, W, H) => {
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) F(x, i, j, 1, 1, ((i + j) >> 2) % 2 ? '#d6ae2c' : '#1c1b18');
  F(x, 4, 4, W - 8, H - 8, '#ece8da'); speck(x, 4, 4, W - 8, H - 8, '#ece8da', 40, 0.05);
  text(x, '공사 중', W / 2, 5, 12, '#b0221a', { align: 'center' });
  text(x, '출입금지', W / 2, 17, 10, '#2a2a2a', { align: 'center', font: 'Galmuri9' });
  streaks(x, W, 0, 6, 30, '#6a5a34');
});
def('hazard', 16, 16, { rep: [0.5, 0.5] }, (x, W, H) => { for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) F(x, i, j, 1, 1, ((i + j) >> 2) % 2 ? '#c99f28' : '#1f1e1a'); speck(x, 0, 0, W, H, '#7a6a3a', 20, 0.3); });
def('cardboard', 16, 16, { rep: [0.5, 0.5] }, (x, W, H) => { F(x, 0, 0, W, H, '#866541'); speck(x, 0, 0, W, H, '#866541', 30, 0.08); F(x, 7, 0, 2, H, '#a48a5c'); F(x, 0, 15, W, 1, '#6a4f32'); });
def('elecPanel', 32, 48, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#7a8176'); speck(x, 0, 0, W, H, '#7a8176', 60, 0.06);
  F(x, 15, 0, 2, H, '#5a6056'); F(x, 12, 22, 2, 5, '#c9cbc4'); F(x, 18, 22, 2, 5, '#c9cbc4');
  for (let j = 36; j < 44; j += 2) { F(x, 3, j, 10, 1, '#4c5249'); F(x, 19, j, 10, 1, '#4c5249'); }
  F(x, 4, 4, 9, 8, '#d9b62c'); for (let k = 0; k < 4; k++) P(x, 8 - (k >> 1), 6 + k, '#1a1a1a');
  text(x, '고압', 24, 3, 10, '#a8281f', { align: 'center', font: 'Galmuri9', maxW: 12 });
  disc(x, 8, 17, 2.5, '#e2e0d6'); P(x, 8, 16, '#a8281f'); disc(x, 24, 17, 2.5, '#e2e0d6'); P(x, 25, 17, '#1a1a1a');
  streaks(x, W, 0, 5, 40, '#4a4230');
});
def('ahu', 32, 32, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#6f7774'); speck(x, 0, 0, W, H, '#6f7774', 60, 0.07);
  disc(x, 16, 15, 11, '#2c302e'); for (let a = 0; a < 6; a++) line(x, 16, 15, 16 + Math.cos(a) * 10, 15 + Math.sin(a) * 10, '#4a504d'); disc(x, 16, 15, 2, '#6f7774');
  ring(x, 16, 15, 11, '#545b58'); F(x, 3, 28, 12, 3, '#e2e0d6'); text(x, 'AHU-1', 9, 26, 10, '#222', { align: 'center', font: 'Galmuri9', maxW: 12, sy: 0.6 });
});
def('grate', 32, 32, { rep: [1.2, 1.2], alpha: true }, (x, W, H) => {
  for (let i = 1; i < W; i += 5) { F(x, i, 0, 2, H, '#3a332c'); F(x, i, 0, 1, H, '#5a4a38'); }
  for (const j of [1, 15, 29]) { F(x, 0, j, W, 2, '#3a332c'); F(x, 0, j, W, 1, '#5e4c38'); }
  for (let k = 0; k < 14; k++) P(x, RI(0, W - 1), RI(0, H - 1), '#6a3e22');
});
def('nicheSign', 40, 16, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, SIGNG); F(x, 0, 0, W, 1, '#3fb56a'); F(x, 0, H - 1, W, 1, '#22783f');
  text(x, '대피소', 24, 2, 12, '#f1f7ee', { align: 'center', maxW: 28 });
  F(x, 3, 4, 2, 2, '#f1f7ee'); line(x, 4, 7, 3, 11, '#f1f7ee', 2); line(x, 4, 8, 7, 9, '#f1f7ee');
});
// 이불(분홍 꽃무늬) · 매트리스 천
def('blanket', 16, 16, { rep: [0.8, 0.8] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#9a4652'); speck(x, 0, 0, W, H, '#9a4652', 30, 0.1);
  for (const [cx, cy] of [[4, 4], [12, 6], [7, 12], [14, 14]]) { disc(x, cx, cy, 1.6, '#d68a8e'); P(x, cx, cy, '#f0d27a'); }
  for (let j = 0; j < H; j += 8) F(x, 0, j, W, 1, '#7e3842');
});
def('sheet', 8, 8, { rep: [0.5, 0.5] }, (x, W, H) => { F(x, 0, 0, W, H, '#b9b4a4'); speck(x, 0, 0, W, H, '#b9b4a4', 12, 0.08); });
// 빈터역: 마감 안 된 콘크리트(거푸집 이음·폼타이 구멍) · 미장 안 된 바닥 · 자갈 더미
def('rawConcrete', 32, 32, { rep: [2.4, 1.2] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#6b6861'); speck(x, 0, 0, W, H, '#6b6861', 260, 0.12);
  F(x, 0, 0, W, 1, '#55524c'); F(x, 0, 0, 1, H, '#5a5751');
  for (const fx of [8, 24]) for (const fy of [8, 24]) { P(x, fx, fy, '#45433e'); P(x, fx + 1, fy, '#504e48'); P(x, fx - 1, fy - 1, '#76736c'); }
  streaks(x, W, 0, 7, 30, '#4a4740');
});
def('screed', 32, 32, { rep: [2, 2] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#5f5c55'); speck(x, 0, 0, W, H, '#5f5c55', 240, 0.12);
  for (let i = 0; i < 5; i++) { const cx = RI(4, W - 4), cy = RI(4, H - 4); for (let a = 0; a < 10; a++) P(x, cx + Math.cos(a * 0.6) * 4, cy + Math.sin(a * 0.6) * 2, '#6c6962'); }
  for (let i = 0; i < 4; i++) blot(x, RI(4, W - 4), RI(4, H - 4), RI(2, 5), RI(2, 4), '#4e4b45', 0.45);
});
def('rubble', 16, 16, { rep: [0.8, 0.8] }, (x, W, H) => { F(x, 0, 0, W, H, '#4a4640'); for (let i = 0; i < 90; i++) P(x, rnd() * W, rnd() * H, pick(['#5e5a52', '#3a3631', '#6a665e', '#2e2b27', '#7a7062'])); });
// 보선 작업차(노란 페인트, 녹) · 경광등 · 바깥 계단 화강석 벽 · 기계실 배관
def('cartBody', 8, 8, { rep: [0.5, 0.5] }, (x, W, H) => { F(x, 0, 0, W, H, '#a8832a'); speck(x, 0, 0, W, H, '#a8832a', 14, 0.12); P(x, 2, 5, '#6a3e1e'); P(x, 6, 2, '#6a3e1e'); });
def('beacon', 8, 8, {}, (x, W, H) => { F(x, 0, 0, W, H, '#c8501c'); F(x, 2, 1, 4, 3, '#ff9a4a'); P(x, 3, 2, '#ffe0b0'); });
def('outWall', 32, 32, { rep: [1.2, 0.6] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#67655f'); speck(x, 0, 0, W, H, '#67655f', 160, 0.12);
  F(x, 0, 0, W, 1, '#4c4a45'); F(x, 0, 16, W, 1, '#4c4a45'); F(x, 0, 0, 1, 16, '#4c4a45'); F(x, 16, 16, 1, 16, '#4c4a45');
  streaks(x, W, 0, 5, 30, '#3e3c37');
});
def('pipePaint', 8, 8, { rep: [0.4, 0.4] }, (x, W, H) => { F(x, 0, 0, W, H, '#4f6352'); speck(x, 0, 0, W, H, '#4f6352', 12, 0.1); P(x, 3, 4, '#6a4a2a'); F(x, 0, 0, W, 1, '#62786a'); });
// 사물함 문(위쪽 환기 틈 = 투명): 숨어서 틈으로 밖이 보이게. 양면(알파) 재질
def('lockerVent', 16, 32, { alpha: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#717a71'); F(x, 0, 0, 1, H, '#4c534c'); F(x, W - 1, 0, 1, H, '#5a625a');
  for (let j = 3; j < 10; j += 2) { x.clearRect(3, j, 10, 1); F(x, 3, j + 1, 10, 1, '#3e443e'); }
  F(x, 4, 13, 6, 2, '#d8d4c4'); F(x, 12, 16, 1, 4, '#c0c2bc');
  speck(x, 0, 11, W, H - 11, '#717a71', 16, 0.08); F(x, 0, H - 2, W, 2, '#3c403b');
});
// 화장실 거울(어둡게 비침)
def('mirror', 16, 16, {}, (x, W, H) => { F(x, 0, 0, W, H, '#2f383b'); line(x, 2, 12, 9, 3, '#4a5559'); line(x, 5, 14, 12, 5, '#3e484b'); F(x, 0, 0, W, 1, '#8a8e8a'); F(x, 0, H - 1, W, 1, '#8a8e8a'); for (let i = 0; i < 6; i++) P(x, rnd() * W, rnd() * H, '#5a6266'); });

// 글씨 판(방 이름·터널 거리 안내 등): 같은 틀에 글씨만 다르게. 이름 = 'plate:' + key
export function plateTex(key, label, o = {}) {
  const name = 'plate:' + key;
  if (!DEFS[name]) def(name, o.w || 40, 12, { text: true }, (x, W, H) => {
    const bg = o.bg || '#25334c';
    F(x, 0, 0, W, H, bg); F(x, 0, 0, W, 1, sh(bg, 1.3)); F(x, 0, H - 1, W, 1, sh(bg, 0.7));
    text(x, label, W / 2, 1, 10, o.fg || '#e9ebe4', { align: 'center', font: 'Galmuri9', maxW: W - 3 });
    if (o.wear) for (let i = 0; i < o.wear; i++) P(x, rnd() * W, rnd() * H, sh(bg, 1.15));
  });
  return name;
}

// ─────────────────────────────────────────────
// escape(방탈출판) 장치 (World 담당): 환승통로(8번출구식 반복 통로)·열쇠함·분전반·공사 리프트 …
// 글씨·숫자가 바뀌는 판(통로 숫자·문 위 숫자·공사 일지 날짜)은 setLiveTex(이름, 값)로 다시 그림(같은 캔버스·재질 그대로)
const LIVE = { loopSign: 0, loopDoorNum: 0, constructionLog: '11.27' };
export function setLiveTex(name, v) {
  if (!(name in LIVE) || LIVE[name] === v) return;
  LIVE[name] = v;
  const t = cache.get(name); if (t) { paint(name, DEFS[name], t.userData.canvas); t.needsUpdate = true; }
}
// 통로 벽: 2.4m × 2.7m. 걸레받이(12cm) · 흰 타일(15cm) · 1.0m 높이 쑥색 띠 · 위 흰 타일. 이음매는 누렇게
def('loopWall', 64, 72, { rep: [2.4, 2.7] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#d9d7ce');
  for (let j = 0; j < H; j += 4) for (let i = 0; i < W; i += 4) F(x, i, j, 3, 3, sh('#dcdad1', 1 + R(-0.025, 0.025)));
  for (let j = 3; j < H; j += 4) F(x, 0, j, W, 1, '#b8b5aa');
  for (let i = 3; i < W; i += 4) F(x, i, 0, 1, H, '#bdbaaf');
  F(x, 0, 42, W, 3, LINE0); F(x, 0, 42, W, 1, '#8c9c62'); F(x, 0, 44, W, 1, LINE0D);
  F(x, 0, 69, W, 3, '#4a4a46'); F(x, 0, 68, W, 1, '#6a6a64');
  for (let i = 0; i < 40; i++) P(x, rnd() * W, R(60, 68), sh('#a49f8e', 1, 0.6));
  streaks(x, W, 0, 3, 20, '#a8a28c');
});
def('loopFloor', 32, 32, { rep: [1.2, 1.2] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#a7a49a');
  for (let j = 0; j < H; j += 8) for (let i = 0; i < W; i += 8) { F(x, i, j, 7, 7, sh('#aaa79d', 1 + R(-0.04, 0.04))); speck(x, i, j, 7, 7, '#a7a49a', 10, 0.12); }
  for (let i = 7; i < W; i += 8) { F(x, i, 0, 1, H, '#8a877d'); F(x, 0, i, W, 1, '#8a877d'); }
});
def('loopCeil', 32, 32, { rep: [1.2, 1.2] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#cfcec8'); speck(x, 0, 0, W, H, '#cfcec8', 40, 0.04);
  F(x, 0, 15, W, 1, '#9b9a94'); F(x, 15, 0, 1, H, '#9b9a94'); F(x, 0, 31, W, 1, '#9b9a94'); F(x, 31, 0, 1, H, '#9b9a94');
});
// 바닥 안내선(쑥색 띠 + 흰 갈매기표 → +x)
def('loopLine', 16, 8, { rep: [0.6, 0.15] }, (x, W, H) => {
  F(x, 0, 0, W, H, '#6f7f48'); F(x, 0, 0, W, 1, '#87975c'); F(x, 0, H - 1, W, 1, '#56633a');
  for (let k = 0; k < 3; k++) { P(x, 6 + k, 2 + k, '#e6e4d6'); P(x, 6 + k, 5 - k, '#e6e4d6'); }
});
// 광고 포스터(1.0 × 1.4m 틀 안): 눈 클로즈업(안과) — 흰자만 그림, 눈동자는 world가 따로(움직임) · 남자(보험) · 여자(영어) · 백자(전시, 얼굴 없음)
function adFrame(x, W, H, bg) { F(x, 0, 0, W, H, bg); }
def('loopAdEye', 48, 64, { text: true }, (x, W, H) => {
  for (let j = 0; j < H; j++) F(x, 0, j, W, 1, mixc('#c9d9e3', '#9fb9c9', j / H));
  // 눈 두 개(눈썹·눈두덩·흰자). 흰자 가운데: (14, 22) · (34, 22), 반폭 8, 반높이 3.5
  for (const cx of [14, 34]) {
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    g.fillStyle = '#d9b8a2'; g.beginPath(); g.ellipse(cx, 22, 11, 8, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#b88f78'; g.beginPath(); g.ellipse(cx, 20, 10, 4, 0, Math.PI, Math.PI * 2); g.fill();
    x.save(); x.filter = 'blur(1.2px)'; x.drawImage(c, 0, 0); x.restore();
    for (let i = -9; i <= 9; i++) P(x, cx + i, 13 + Math.abs(i) * 0.18, '#3a2a22');                  // 눈썹
    for (let i = -8; i <= 8; i++) { const h = Math.round(3.6 * Math.sqrt(1 - (i / 8.6) ** 2)); F(x, cx + i, 22 - h, 1, h * 2 + 1, '#f1eee6'); }
    for (let i = -8; i <= 8; i++) { const h = Math.round(3.6 * Math.sqrt(1 - (i / 8.6) ** 2)); P(x, cx + i, 22 - h - 1, '#2a1c18'); P(x, cx + i, 22 + h + 1, '#9a7464'); }
  }
  F(x, 0, 36, W, 28, '#f1f2ee');
  text(x, '밝은눈안과', W / 2, 38, 10, '#24507a', { align: 'center', font: 'Galmuri9', maxW: W - 4 });
  text(x, '라식·라섹', W / 2, 49, 10, '#6a8aa4', { align: 'center', font: 'Galmuri9', maxW: W - 10 });
  F(x, 6, 60, W - 12, 1, '#24507a');
  F(x, 0, 0, W, H, 'rgba(245,240,215,0.16)');
});
export const LOOP_EYES = { w: 48, h: 64, eyes: [[14, 22], [34, 22]], rx: 8, ry: 3.5 };   // 눈 흰자 자리(텍스처 픽셀, 위에서부터)
def('loopAdMan', 48, 64, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#e9e4d8'); F(x, 0, 0, W, 40, '#b8352c');
  for (let j = 0; j < 40; j++) F(x, 0, j, W, 1, mixc('#c4433a', '#9a2a24', j / 40));
  blurFace(x, 24, 20, 9, 11, '#dcc0a8', '#1e1a18');
  F(x, 13, 33, 22, 7, '#2a2f3a');
  text(x, '든든생명', W / 2, 41, 10, '#9a2a24', { align: 'center', font: 'Galmuri9', maxW: W - 4 });
  text(x, '평생 보장', W / 2, 51, 10, '#4a4a46', { align: 'center', font: 'Galmuri9', maxW: W - 8 });
  F(x, 0, 0, W, H, 'rgba(250,245,225,0.14)');
});
def('loopAdWoman', 48, 64, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#f0dc7a');
  for (let j = 0; j < H; j++) F(x, 0, j, W, 1, mixc('#f2e08a', '#e2c45a', j / H));
  blurFace(x, 15, 24, 8, 10, '#e4ccb6', '#3a2a22');
  F(x, 6, 36, 18, 6, '#4a6aa0');
  text(x, '말하는', 34, 10, 10, '#2a3a6a', { align: 'center', font: 'Galmuri9', maxW: 24 });
  text(x, '영어', 34, 21, 12, '#c43a2a', { align: 'center', maxW: 24 });
  F(x, 0, 44, W, 20, '#2a3a6a');
  text(x, '3개월 완성', W / 2, 47, 10, '#f0eee6', { align: 'center', font: 'Galmuri9', maxW: W - 6 });
  F(x, 0, 0, W, H, 'rgba(250,245,225,0.12)');
});
def('loopAdVase', 48, 64, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#d8cfbd'); speck(x, 0, 0, W, H, '#d8cfbd', 60, 0.05);
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.fillStyle = '#eeeae0'; g.beginPath(); g.ellipse(24, 26, 11, 13, 0, 0, Math.PI * 2); g.fill(); g.fillRect(19, 8, 10, 8); g.fillRect(17, 37, 14, 3);
  x.save(); x.filter = 'blur(0.7px)'; x.drawImage(c, 0, 0); x.restore();
  for (let i = 0; i < 9; i++) P(x, 18 + i * 1.4, 24 + Math.sin(i) * 2, '#4a6aa0');
  text(x, '조선 백자', W / 2, 44, 10, '#3a3430', { align: 'center', font: 'Galmuri9', maxW: W - 4 });
  text(x, '시립미술관', W / 2, 54, 10, '#7a6a5a', { align: 'center', font: 'Galmuri9', maxW: W - 8 });
  F(x, 0, 0, W, H, 'rgba(250,245,225,0.12)');
});
// 눈동자(갈색 홍채 + 검은 동공 + 반짝임), 알파
def('loopIris', 16, 16, { alpha: true }, (x) => { disc(x, 7.5, 7.5, 7.3, '#3b2418'); disc(x, 7.5, 7.5, 5.6, '#5a3622'); disc(x, 7.5, 7.5, 3.4, '#0b0807'); P(x, 5, 5, '#d8d4c8'); P(x, 6, 5, '#d8d4c8'); });
// 비상구 표지(빨강): exitSign과 같은 그림
function exitDraw(x, W, H, bg, hi, lo, door) {
  F(x, 0, 0, W, H, bg); F(x, 0, 0, W, 1, hi); F(x, 0, H - 1, W, 1, lo);
  F(x, 3, 2, 8, 12, '#f1f7ee'); F(x, 4, 3, 6, 11, door);
  const w = '#f1f7ee';
  F(x, 19, 2, 3, 3, w); line(x, 19, 6, 16, 10, w, 2); line(x, 18, 7, 14, 7, w); line(x, 14, 7, 12, 9, w);
  line(x, 19, 7, 22, 9, w); line(x, 22, 9, 24, 8, w); line(x, 16, 10, 12, 12, w, 2); line(x, 12, 12, 11, 14, w);
  line(x, 17, 10, 20, 12, w, 2); line(x, 20, 12, 23, 13, w); F(x, 26, 6, 4, 1, w); F(x, 26, 9, 4, 1, w);
}
def('exitSignRed', 32, 16, {}, (x, W, H) => exitDraw(x, W, H, '#b3302a', '#d24a40', '#7a1d19', '#5f1d1a'));
// 비상문(방화문): 회갈색 철판, 좁은 망입유리 창, 밀대, '방화문' 스티커
def('fireDoor', 32, 64, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#8c897d'); speck(x, 0, 0, W, H, '#8c897d', 60, 0.05);
  F(x, 0, 0, W, 1, '#a09d90'); F(x, 0, 0, 1, H, '#6e6b61'); F(x, W - 1, 0, 1, H, '#6e6b61');
  F(x, 12, 5, 8, 16, '#4a4a48'); F(x, 13, 6, 6, 14, '#1a1d1f'); for (let j = 8; j < 20; j += 3) F(x, 13, j, 6, 1, '#2c3134'); for (let i = 14; i < 19; i += 3) F(x, i, 6, 1, 14, '#2c3134');
  F(x, 3, 33, W - 6, 3, '#c8c9c4'); F(x, 3, 36, W - 6, 1, '#7a7b76'); F(x, 4, 32, 2, 5, '#9a9b96'); F(x, W - 6, 32, 2, 5, '#9a9b96');
  F(x, 8, 24, 16, 7, '#efeee6'); F(x, 8, 24, 16, 1, '#b0302a'); F(x, 8, 30, 16, 1, '#b0302a');
  text(x, '방화문', 16, 24, 10, '#a8281f', { align: 'center', font: 'Galmuri9', maxW: 15, sy: 0.6 });
  F(x, 0, 56, W, 8, '#77746a'); for (let i = 0; i < 20; i++) P(x, rnd() * W, R(54, 64), sh('#5a574e', 1, 0.7));
});
// 통로 처음 표지판(노랑): '환승통로 →' + 숫자 칸. 숫자는 LIVE.loopSign
def('loopSign', 96, 24, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#e2bb32'); F(x, 0, 0, W, 1, '#f0cf52'); F(x, 0, H - 1, W, 1, '#a8861e');
  text(x, '환승통로', 34, 2, 12, '#1c1b18', { align: 'center', maxW: 60 });
  text(x, 'Transfer', 34, 14, 10, '#3a3628', { align: 'center', font: 'Galmuri9', maxW: 50, sy: 0.8 });
  F(x, 64, 9, 4, 2, '#1c1b18'); for (let k = 0; k < 4; k++) F(x, 68 + k, 7 + k, 1, 6 - k * 2, '#1c1b18');
  F(x, 76, 1, 19, 22, '#1c1b18');
  text(x, String(LIVE.loopSign), 85.5, 0, 24, '#f2cf3a', { align: 'center' });
});
// 비상문 위 작은 숫자판(남색, 흰 숫자). LIVE.loopDoorNum
def('loopDoorNum', 16, 16, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#22304a'); F(x, 0, 0, W, 1, '#3a4a66'); F(x, 0, H - 1, W, 1, '#141c2c');
  text(x, String(LIVE.loopDoorNum), 8, 2, 12, '#eef0ea', { align: 'center' });
});
def('loopSpeaker', 16, 16, { alpha: true }, (x) => { disc(x, 7.5, 7.5, 7.2, '#b9b8b2'); disc(x, 7.5, 7.5, 6.2, '#cfcec8'); for (let j = 3; j < 13; j += 2) for (let i = 3; i < 13; i += 2) if ((i - 7.5) ** 2 + (j - 7.5) ** 2 < 24) P(x, i, j, '#4a4a48'); });
def('coatCloth', 16, 16, { rep: [0.5, 0.5] }, (x, W, H) => { F(x, 0, 0, W, H, '#2d2925'); speck(x, 0, 0, W, H, '#2d2925', 40, 0.15); for (let i = 2; i < W; i += 5) F(x, i, 0, 1, H, '#26221f'); });
def('shadowCloth', 16, 16, { rep: [0.5, 0.5] }, (x, W, H) => { F(x, 0, 0, W, H, '#0d0d10'); for (let i = 1; i < W; i += 4) F(x, i, 0, 1, H, '#15151a'); speck(x, 0, 0, W, H, '#0d0d10', 10, 0.4); });
// ① 역무실 열쇠함 문(초록 철판, '열쇠' 표, 아래 4자리 숫자판) · CCTV 얼굴(3프레임 갑툭튀)
def('keyCabDoor', 24, 32, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#4c6650'); speck(x, 0, 0, W, H, '#4c6650', 30, 0.08); F(x, 0, 0, W, 1, '#617d65'); F(x, 0, H - 1, W, 1, '#34463a');
  F(x, 4, 3, 16, 7, '#e6e2d4'); text(x, '열쇠', 12, 2, 10, '#2a2a2a', { align: 'center', font: 'Galmuri9', maxW: 15, sy: 0.75 });
  F(x, 6, 13, 12, 17, '#2a2d2b'); F(x, 7, 14, 10, 3, '#3a5a3a');
  for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) F(x, 7 + i * 4, 18 + j * 3, 3, 2, '#c9cac4');
  F(x, 20, 15, 2, 4, '#9a9c96');
});
def('cctvFace', 64, 36, {}, (x, W, H) => {
  F(x, 0, 0, W, H, '#1a1d1c'); for (let i = 0; i < 500; i++) P(x, rnd() * W, rnd() * H, sh('#5a605c', R(0.4, 1.4), 0.7));
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.fillStyle = '#b9b6aa'; g.beginPath(); g.ellipse(32, 20, 17, 22, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#0c0c0c'; for (const ex of [25, 39]) { g.beginPath(); g.ellipse(ex, 15, 4.2, 5.2, 0, 0, Math.PI * 2); g.fill(); }
  g.beginPath(); g.ellipse(32, 29, 3.2, 4.5, 0, 0, Math.PI * 2); g.fill();
  x.save(); x.filter = 'blur(0.9px)'; x.drawImage(c, 0, 0); x.restore();
  for (let j = 0; j < H; j += 2) F(x, 0, j, W, 1, 'rgba(0,0,0,0.28)');
  for (let k = 0; k < 3; k++) { const y = RI(0, H - 1); F(x, 0, y, W, 1, 'rgba(220,225,220,0.35)'); }
  text(x, 'CH1', 2, 1, 10, '#d8d8cc', { font: 'Galmuri9' });
});
// ② 대합실 분전반 속(차단기 줄, '환승통로' 퓨즈 칸은 빈 자리) · 문 안쪽 · 물탱크 물 · 손 건조기 · 셔터 너머 그림자(알파)
def('fuseIn', 32, 36, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#6f7470'); speck(x, 0, 0, W, H, '#6f7470', 40, 0.06);
  F(x, 2, 2, W - 4, 5, '#e2ded0'); text(x, '분전반', W / 2, 0, 10, '#2a2a2a', { align: 'center', font: 'Galmuri9', maxW: 20, sy: 0.7 });
  for (let r = 0; r < 2; r++) for (let i = 0; i < 6; i++) { const bx = 3 + i * 4.5, by = 9 + r * 8; F(x, bx, by, 3, 6, '#1c1d1c'); F(x, bx + 1, by + (((i + r) % 3) ? 1 : 3), 1, 2, '#e4e2d8'); }
  F(x, 2, 26, 18, 8, '#3a3d3b'); F(x, 4, 28, 14, 4, '#0c0c0c'); F(x, 3, 27, 2, 6, '#b8b4a4'); F(x, 17, 27, 2, 6, '#b8b4a4');
  F(x, 21, 26, 9, 8, '#e2ded0'); text(x, '환승', 25.5, 26, 10, '#a8281f', { align: 'center', font: 'Galmuri9', maxW: 8, sy: 0.75 });
});
export const FUSE_SLOT = { u: 10.5 / 32, v: 30 / 36 };   // 퓨즈 칸 가운데(텍스처 비율, 위에서부터)
def('tankWater', 8, 8, { rep: [0.3, 0.3] }, (x, W, H) => { F(x, 0, 0, W, H, '#25302f'); for (let i = 0; i < 6; i++) P(x, rnd() * W, rnd() * H, '#3a4a48'); });
def('dryer', 16, 16, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#d6d4ca'); F(x, 0, 0, W, 1, '#e8e6de'); F(x, 0, H - 1, W, 1, '#9a988e');
  for (let j = 3; j < 8; j += 2) F(x, 3, j, 10, 1, '#5a5a56');
  F(x, 5, 11, 6, 4, '#3a3a38'); F(x, 6, 12, 4, 2, '#1a1a1a');
});
def('ghostShadow', 32, 64, { alpha: true }, (x, W, H) => {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,1)';
  g.beginPath(); g.ellipse(16, 8, 4.6, 5.6, 0, 0, Math.PI * 2); g.fill();                     // 머리
  g.fillRect(14, 12, 4, 4);                                                                     // 목
  g.beginPath(); g.moveTo(6, 18); g.quadraticCurveTo(16, 13, 26, 18); g.lineTo(25, 40); g.lineTo(7, 40); g.closePath(); g.fill();   // 어깨·몸통
  g.fillRect(4, 18, 4, 22); g.fillRect(24, 18, 4, 22);                                         // 팔
  g.fillRect(8, 39, 7, 25); g.fillRect(17, 39, 7, 25);                                         // 다리
  x.save(); x.filter = 'blur(1.4px)'; x.drawImage(c, 0, 0); x.restore();
});
// ④~⑥ 철망(알파) · 공사 리프트 제어반 · 공사 일지(날짜 = LIVE.constructionLog)
def('meshGate', 16, 16, { rep: [0.24, 0.24], alpha: true }, (x, W, H) => {
  for (let k = 0; k < W; k++) { P(x, k, k, '#7f817c'); P(x, k, W - 1 - k, '#6f716c'); }
  F(x, 0, 0, W, 1, '#8a8c86');
});
def('hoistPanel', 24, 32, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#cf9a22'); speck(x, 0, 0, W, H, '#cf9a22', 30, 0.08); F(x, 0, 0, W, 1, '#e2b444'); F(x, 0, H - 1, W, 1, '#8a6414');
  F(x, 2, 2, 20, 6, '#ece8dc'); text(x, '리프트', 12, 1, 10, '#1c1c1a', { align: 'center', font: 'Galmuri9', maxW: 19, sy: 0.75 });
  F(x, 3, 10, 12, 19, '#232523'); F(x, 4, 11, 10, 3, '#3a2a1a');
  for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) F(x, 4 + i * 4, 15 + j * 3.4, 3, 2, '#c9cac4');
  disc(x, 19, 14, 2.6, '#a8221c'); P(x, 18, 13, '#e05a50');
  F(x, 17, 20, 4, 3, '#1e5a2a'); F(x, 17, 25, 4, 3, '#5a1a16');
  streaks(x, W, 0, 4, 20, '#6a4a14');
});
def('constructionLog', 64, 48, { text: true }, (x, W, H) => {
  F(x, 0, 0, W, H, '#3a3b3d'); F(x, 2, 2, W - 4, H - 4, '#e9e8e1'); speck(x, 2, 2, W - 4, H - 4, '#e9e8e1', 50, 0.04);
  text(x, '공사 일지', W / 2, 2, 10, '#a8281f', { align: 'center', font: 'Galmuri9', maxW: W - 8 });
  F(x, 4, 13, W - 8, 1, '#7a7a74');
  text(x, '리프트 시운전', W / 2, 14, 10, '#2a2a2a', { align: 'center', font: 'Galmuri9', maxW: W - 8 });
  text(x, String(LIVE.constructionLog), W / 2, 25, 12, '#1a2a6a', { align: 'center', maxW: W - 10 });
  F(x, 14, 38, 36, 1, '#1a2a6a');
  for (let i = 0; i < 2; i++) line(x, RI(6, 20), 42 + i * 2, RI(30, 58), 41 + i * 2, 'rgba(40,40,60,0.45)');
  streaks(x, W, 2, 4, 16, '#8a887a');
});

export { hexOf };
