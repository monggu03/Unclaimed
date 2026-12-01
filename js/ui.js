// ui.js — 인수인계 / Unclaimed: 게임 화면 위 HTML 오버레이 (UI 담당)
// 모든 정보는 화면 안 물건처럼: 수칙지 클립보드, 근무일지, 손에 든 무전기, 포스트잇, CCTV 화면 표시.
// API는 SPEC.md의 ui 계약(라운드 1·2·3 추가 포함) + 몇 가지 추가(아래 '추가' 표시). DOM은 init()이 #overlay 안에 만든다.
// 장 데이터(CCTV 채널, 수칙지, '일곱 줄', 빨간 펜 게임오버, 끝 카드 제목, 진행 저장 키)는 import하지 않고
// ui.useChapter(chapter.data, { n })로 받는다(게임이 init 전에 부름)
let CCTV = [], RULEBOOK = { lines: [] }, SEVEN_LINES = { quote: '', mark: '' }, REDPEN_OVER = null, ENDCARD_TITLE = null;
import { KEYMAP, REBINDABLE, canBind, setBindings, bindingOf, defaultBindingOf, keyLabel } from './input.js';

const SKEY = 'unclaimed.settings.v1';
const DVR_DATE = '2026-11-21'; // CCTV 녹화기 날짜: 첫 야간 근무(11. 20.) 자정 넘어 — STORY.md 연표, 2장 휴대폰 '11월 21일 토요일'과 같은 밤
let PKEY = 'unclaimed.progress';   // 진행 저장 키(게임이 쓰고 UI는 읽기만). 장 데이터 PROGRESS_KEY가 있으면 그것

// ── 장마다 다른 화면 문구(시작 화면·끝 카드·게임오버 근무일지). 장 번호는 useChapter(d, { n })로, 없으면 데이터 모양으로 짐작 ──
const CH_NAMES = { 1: '야간 근무', 2: '회송', 3: '빈터', 4: '스무하루', 5: '인수' };   // 이어하기 단추 'n장 이름'(STORY.md)
const COPY = {
  1: {
    kick: '솔고개역 · 첫 야간 근무', start: '근무 시작',
    lead: '막차가 끊긴 지하철역에서 첫 야간 근무를 섭니다. 선임이 두고 간 수칙지 한 장을 지키며 버티세요.',
    endTitle: '솔고개역 야간 근무일지', endNote: '수직 슬라이스 · 계속 만드는 중',
    overBook: '근무일지', overHead: '야간 근무자',
    restart: '처음부터', restartQ: '처음부터 다시 할까요? 지금까지의 근무는 남지 않습니다.',
  },
  2: {
    kick: '2장 · 0호선 회송 열차', start: '승무 시작',
    lead: '03:15, 시간표에 없는 회송 열차가 섭니다. 승강장에 떨어진 휴대폰을 돌려주러 탑니다. 승무원 수칙지 한 장을 지키며 맨 앞 칸까지 가세요.',
    endTitle: '0호선 회송 승무 일지', endNote: '2장 회송 · 계속 만드는 중',
    overBook: '승무 일지', overHead: '승무원',
    // 멈춤 메뉴 '처음부터'는 이 장(2장)을 처음부터 다시 함(1장으로 가지 않음) — 이름도 그렇게
    restart: '이 장 처음부터', restartQ: '이 장을 처음부터 다시 할까요? 이 장에서 지금까지 한 승무는 남지 않습니다.',
  },
  // 「막차 이후」(모드 hunt): 소리로 사냥하는 그것을 피해 셔터를 열고 나감. 죽으면 처음부터(근무일지에 줄이 쌓임)
  hunt: {
    kick: '솔고개역 · 01:12', start: '근무 시작', sub: '막차 이후',
    lead: '소리를 내지 마세요. 그것은 귀로 봅니다.',
    endTitle: '솔고개역 야간 근무일지', endNote: '막차 이후 · 계속 만드는 중',
    overBook: '근무일지', overHead: '야간 근무자',
    restart: '처음부터', restartQ: '처음부터 다시 할까요? 이번 근무는 여기서 끝납니다.',
  },
};
// 「막차 이후」 방탈출판(모드 escape, docs/ESCAPE.md): 화면은 hunt 그대로, 전제 한 줄만 다름
COPY.escape = { ...COPY.hunt, lead: '잘못 건드리지 마세요. 그것이 깹니다.' };
let CHN = 1;
// 모드: 'story'(1장·2장, 장 번호 CHN) | 'hunt'(「막차 이후」) | 'escape'(「막차 이후」 방탈출판 — 화면은 hunt 것을 씀).
// useChapter(d, { n: 'hunt'|'escape' }) 또는 useMode로 바꿈
let MODE = 'story';
const HUNTISH = new Set(['hunt', 'escape']);
const huntish = () => HUNTISH.has(MODE);
const copy = () => (huntish() ? COPY[MODE] : COPY[CHN] || COPY[1]);
// 페이지 글(index.html data-ch)·<html data-chapter>의 열쇠: '1'·'2'·'hunt'·'escape'
const pageKey = () => (huntish() ? MODE : String(CHN));
// 끝 카드 서명 칸: 승무 일지면 '승무원', 근무일지면 '근무자'(2장 조기 엔딩은 근무일지 제목으로 옴)
const signOf = title => (/승무/.test(String(title)) ? '승무원' : '근무자');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d) => (Number.isFinite(+v) && v !== '' && v !== null ? +v : d);
const prefersReduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };

// ── 설정 ──
// reduceFlicker 기본값은 OS의 '동작 줄이기'를 따른다. 저장은 기본값과 다른 것만(그래야 OS 설정을 계속 따라감)
// subs(효과음 자막)는 기본 끔: 소리보다 글이 먼저 정체를 말해 버리지 않게. 대사 자막은 설정과 상관없이 늘 나옴
const DEF = Object.freeze({
  sens: 1, volume: 0.8, subs: false, lowres: true,
  reduceFlicker: prefersReduced(), shake: 1, subSize: 'M', subBg: true, boost: false, invertY: false,
  keys: Object.freeze({}),
});
function normKeys(k) {
  const o = {};
  if (k && typeof k === 'object') for (const a of REBINDABLE) if (typeof k[a] === 'string' && canBind(k[a]) && k[a] !== defaultBindingOf(a)) o[a] = k[a];
  return o;
}
function normSettings(s) {
  return {
    sens: clamp(num(s.sens, DEF.sens), 0.3, 2.5),
    volume: clamp(num(s.volume, DEF.volume), 0, 1),
    subs: s.subs === true,
    lowres: s.lowres !== false,
    reduceFlicker: typeof s.reduceFlicker === 'boolean' ? s.reduceFlicker : DEF.reduceFlicker,
    shake: clamp(num(s.shake, DEF.shake), 0, 1),
    subSize: ['S', 'M', 'L'].includes(s.subSize) ? s.subSize : DEF.subSize,
    subBg: s.subBg !== false,
    boost: s.boost === true,
    invertY: s.invertY === true,
    keys: normKeys(s.keys),
  };
}
function loadSettings() {
  try {
    const j = JSON.parse(localStorage.getItem(SKEY) || 'null');
    if (j && typeof j === 'object') return normSettings({ ...DEF, ...j });
  } catch (e) { /* 저장소를 못 쓰면 기본값 */ }
  return normSettings({ ...DEF });
}
function saveSettings() {
  const o = {};
  for (const k of Object.keys(S)) if (JSON.stringify(S[k]) !== JSON.stringify(DEF[k])) o[k] = S[k];
  try { localStorage.setItem(SKEY, JSON.stringify(o)); } catch (e) { /* 무시 */ }
}

let S = loadSettings();
setBindings(S.keys);
const setListeners = new Set();
const T = {};                   // 멈춤과 상관없는 타이머(setTimeout)
const H = {};                   // 패널 버튼 콜백
let root = null, E = {};        // #overlay, 요소 참조
let clipOpen = false, journalOpen = false;
let lastPrompt = '', lastObjective = '', lastObjShown = '', cctvT0 = 0, setFrom = 'title', capturing = false;
let promptText = '', toastText = '';   // 같은 문구가 E 안내와 토스트에 겹쳐 뜨지 않게(글자만 비교)
let waiting = false, pauseAt = -1e9;   // 멈춤 메뉴를 Esc로 닫고 클릭을 기다리는 중 / 멈춤 메뉴가 열린 시각
const seenStruck = new Set();   // 수칙지가 열린 채로 '그어진 모습'을 이미 본 줄
let seenExtra = 0;              // 이미 열린 채로 본 덧붙은 줄 번호(여덟째 줄)
// 줄 갈아 끼우기(2장 가짜 5번): 플레이어가 본 줄 모양(n → '글꼴|글'). 처음엔 장 수칙지 원본 — 다르면 그 줄만 0.3초 번짐
const seenLine = new Map(), swapAt = new Map();   // swapAt: 번지기 시작한 시각(그 사이 다시 그려도 이어서 번지게)
const lineSig = l => `${l.font || 'typewriter'}|${l.text}`;
function seedLines() { seenLine.clear(); swapAt.clear(); for (const l of RULEBOOK.lines || []) seenLine.set(l.n, lineSig(l)); }
let progOver;                   // 이어하기: undefined = localStorage를 읽음, null = 없음, 객체 = 게임이 알려 준 진행

// ── 멈출 수 있는 시계: 자막·시간 카드는 멈춤 동안 흐르지 않는다 ──
let frozenAt = 0, frozenAcc = 0;
const gnow = () => (frozenAt || performance.now()) - frozenAcc;
const timers = new Set();
function later(fn, ms) {
  const t = { due: gnow() + Math.max(0, ms), id: 0 };
  t.arm = () => { clearTimeout(t.id); t.id = setTimeout(() => { timers.delete(t); fn(); }, Math.max(0, t.due - gnow())); };
  timers.add(t);
  if (!frozenAt) t.arm();
  return t;
}
function cancel(t) { if (t) { clearTimeout(t.id); timers.delete(t); } }
const pwait = ms => new Promise(r => later(r, ms));
function freeze(on) {
  if (on && !frozenAt) {
    frozenAt = performance.now();
    for (const t of timers) clearTimeout(t.id);
  } else if (!on && frozenAt) {
    frozenAcc += performance.now() - frozenAt; frozenAt = 0;
    for (const t of timers) t.arm();
  }
  root && root.classList.toggle('frozen', !!frozenAt);
}

// ── 작은 도구 ──
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c);
  return e;
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function rng(seed) { // mulberry32 — 같은 글은 늘 같은 모양으로 찍히게
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hash(s) { let x = 2166136261; for (const c of String(s)) x = Math.imul(x ^ c.codePointAt(0), 16777619); return x >>> 0; }
const sr = text => h('span', { class: 'sr' }, text);
const plain = t => String(t ?? '').replace(/\[([^\]]+)\]/g, '$1').replace(/\s+/g, ' ').trim(); // '[F] 손전등' → 'F 손전등'

// ── 키 이름 (설정에서 바꾼 키를 화면 글씨에도) ──
const K = a => keyLabel(bindingOf(a));
const LETTER_ACT = { W: 'forward', A: 'left', S: 'back', D: 'right', C: 'crouch', F: 'light', Q: 'rules', E: 'use', R: 'radio', G: 'throw' };
const remapKey = k => (LETTER_ACT[k] ? K(LETTER_ACT[k]) : k);
// "[F] 손전등" → <kbd>F</kbd> 손전등. "[WASD]"처럼 기본 글자만 모이면 한 자씩 지금 키로
function withKeys(text) {
  return esc(text).replace(/\[([^\]]{1,8})\]/g, (m, k) => {
    if (/^[WASDCFQER]{2,4}$/.test(k)) return [...k].map(c => `<kbd>${esc(remapKey(c))}</kbd>`).join('');
    return `<kbd>${esc(remapKey(k))}</kbd>`;
  });
}
// 할 일·안내 글씨의 "(Q)", "(R 송신)" 같은 키 표시도 지금 키로 (기본값이면 그대로)
const remapParen = t => String(t).replace(/\(([CFQERG])(?=[\s)])/g, (m, k) => `(${remapKey(k)}`);
// 할 일 포스트잇(손글씨): "[E]" 꼴도 받는다(2장 설계서 문구). 괄호 안이면 키 글자만("(연결문 E 꾹)"), 밖이면 "(E)"로
const objText = t => remapParen(String(t)
  .replace(/\(([^()]*?)\[([A-Z])\]([^()]*?)\)/g, (m, a, k, b) => `(${a}${remapKey(k)}${b})`)
  .replace(/\[([A-Z])\]/g, '($1)'));
function syncKeys() {
  if (!root) return;
  document.querySelectorAll('[data-k]').forEach(el => { const l = K(el.dataset.k); if (l && el.textContent !== l) el.textContent = l; });
  document.querySelectorAll('[data-bind]').forEach(b => {
    const a = b.dataset.bind, code = bindingOf(a), changed = code !== defaultBindingOf(a);
    b.dataset.label = keyName(a);
    b.querySelector('kbd').textContent = keyLabel(code);
    b.classList.toggle('changed', changed);
    b.setAttribute('aria-label', `${b.dataset.label}: ${keyLabel(code)}${changed ? ' (바꿈)' : ''}. 눌러서 바꾸기`);
  });
}

// 타자기 글자: 글자마다 높낮이·좌우·잉크 농도가 조금씩 어긋남
function typed(text, seed) {
  const r = rng(seed), f = document.createDocumentFragment();
  for (const ch of String(text)) {
    if (ch === ' ') { f.append(' '); continue; }
    const i = document.createElement('i'), v = r();
    i.textContent = ch;
    const y = (r() - 0.5) * 0.12, x = (r() - 0.5) * 0.05;
    i.style.cssText = `top:${y.toFixed(3)}em;left:${x.toFixed(3)}em`;
    if (v < 0.1) i.className = 'lo'; else if (v > 0.93) i.className = 'hi';
    f.append(i);
  }
  return f;
}
// "00:30" 같은 시각은 Galmuri로
function withNums(text) {
  const f = document.createDocumentFragment(), re = /\d{1,2}:\d{2}(?::\d{2})?/g;
  let last = 0, m;
  const s = String(text);
  while ((m = re.exec(s))) { f.append(s.slice(last, m.index), h('span', { class: 'num' }, m[0])); last = m.index + m[0].length; }
  f.append(s.slice(last));
  return f;
}
// "2026-11-30" → "2026. 11. 30." (근무일지 손글씨 날짜)
const penDate = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso); return m ? `${m[1]}. ${+m[2]}. ${+m[3]}.` : iso; };

// ── 수칙 번호 → 줄, 게임오버 이유 줄(수칙지 문구 그대로: 그 줄의 '…시오.' 문장, 없으면 줄 전체) ──
const ruleLineOf = n => RULEBOOK.lines.find(l => l.n === +n) || (RULEBOOK.fake8 && RULEBOOK.fake8.n === +n ? RULEBOOK.fake8 : null);
const ruleShort = l => String(l.text).split(/(?<=[.?!])\s+/).find(x => /시오[.!]?$/.test(x)) || l.text;

// ── 픽셀 그림(무전기·손전등): [x, y, w, h, 색, class] ──
const pixSVG = (px, w, hh) => `<svg viewBox="0 0 ${w} ${hh}" preserveAspectRatio="none" aria-hidden="true">${
  px.map(([x, y, rw, rh, f, c]) => `<rect x="${x}" y="${y}" width="${rw}" height="${rh}" fill="${f}"${c ? ` class="${c}"` : ''}/>`).join('')}</svg>`;
// 무전기: 24×56
const SKIN = '#2c221d', SKIN2 = '#3a2c24', SKIN0 = '#1b1512';
const RADIO_PX = [
  [5, 0, 3, 1, '#26262b'], [5, 1, 3, 10, '#17171b'], [6, 1, 1, 9, '#2b2b31'],                 // 안테나
  [14, 5, 4, 5, '#2e2f34'], [15, 5, 1, 5, '#3c3d43'], [17, 5, 1, 5, '#202125'],              // 채널 손잡이
  [3, 10, 17, 1, '#3a3b41'], [2, 11, 19, 33, '#28292e'], [3, 11, 1, 31, '#36373e'], [19, 11, 1, 33, '#1c1d21'],
  [4, 11, 15, 1, '#323339'],
  [15, 11, 4, 4, 'transparent', 'halo'], [16, 12, 2, 2, '#4a4a50', 'led'],                   // LED
  [5, 13, 10, 7, '#101114'], [6, 14, 8, 5, '#1a221c', 'lcd'],                                // 액정
  [7, 15, 2, 1, '#0d120e'], [10, 15, 3, 1, '#0d120e'], [7, 17, 6, 1, '#0d120e'],
  [5, 21, 2, 1, '#44454c'], [8, 21, 2, 1, '#44454c'], [11, 21, 2, 1, '#44454c'],              // 버튼
  [5, 24, 13, 1, '#131317'], [5, 26, 13, 1, '#131317'], [5, 28, 13, 1, '#131317'],            // 스피커
  [6, 32, 9, 3, '#5f5639'], [7, 33, 4, 1, '#3a3323'], [12, 33, 2, 1, '#3a3323'],              // 이름표 테이프
  [0, 16, 2, 9, '#2e2f34'], [1, 16, 1, 9, '#3d3e45'],                                         // 송신(PTT) 버튼
  // 손: 손가락이 왼쪽 옆을 감싸고, 엄지가 오른쪽 앞에, 손바닥·손목·소매가 아래로
  [0, 29, 4, 3, SKIN], [0, 32, 4, 3, SKIN], [0, 35, 4, 3, SKIN], [1, 38, 3, 3, SKIN],
  [0, 31, 4, 1, SKIN0], [0, 34, 4, 1, SKIN0], [0, 37, 4, 1, SKIN0],
  [1, 29, 2, 1, SKIN2], [1, 32, 2, 1, SKIN2], [1, 35, 2, 1, SKIN2],
  [2, 41, 19, 4, SKIN], [3, 45, 18, 3, SKIN], [4, 41, 9, 1, SKIN2],
  [15, 31, 6, 9, SKIN], [17, 28, 4, 3, SKIN], [18, 27, 3, 1, SKIN2], [16, 31, 1, 6, SKIN2],
  [21, 31, 3, 18, SKIN], [21, 31, 1, 14, SKIN0], [14, 39, 7, 1, SKIN0], [4, 47, 16, 1, SKIN0],
  [7, 48, 17, 2, SKIN], [6, 50, 18, 6, '#13141a'], [6, 50, 18, 1, '#20222b'],               // 손목, 소매
];
// 손전등: 20×11, 머리가 오른쪽. 켜지면 렌즈·LED가 밝아지고 앞으로 빛이 퍼짐(색·투명도는 CSS)
const BEAM = '#f3e7b8';
const FLASH_PX = [
  [14, 2, 1, 7, BEAM, 'beam b1'], [15, 1, 2, 9, BEAM, 'beam b2'], [17, 0, 3, 11, BEAM, 'beam b3'],          // 빛
  [0, 4, 1, 3, '#2a2b30'],                                                                                  // 꼬리
  [1, 4, 9, 3, '#3a3b42'], [1, 4, 9, 1, '#55565e'], [1, 6, 9, 1, '#26272c'],                                 // 몸통
  [2, 5, 1, 1, '#26272c'], [4, 5, 1, 1, '#26272c'], [5, 3, 2, 1, '#66676f'], [8, 5, 1, 1, '#4a4a50', 'led'], // 홈, 스위치, LED
  [10, 3, 1, 5, '#44454c'], [11, 2, 2, 7, '#4a4b52'], [11, 2, 2, 1, '#64656d'], [11, 8, 2, 1, '#2a2b30'],   // 목, 머리
  [13, 2, 1, 7, '#2a2b30', 'lens'],
];
// 휴대폰(2000년대 폴더폰, 열어서 오른손에 듦): 88×150. 윗판(액정) + 경첩 + 아랫판(자판, 아래는 화면 밖으로 잘림).
// 한 칸 = 무전기와 같은 크기(게임 화면 가로 34% ÷ 88 ≈ 0.39cqw). 액정 자리(PHONE_LCD)는 HTML(.ph-lcd)이 덮음
const PHONE_LCD = [15, 13, 58, 80];   // x, y, w, h
const PHONE_PX = (() => {
  const P = [], r = (x, y, w, h, f, c) => P.push([x, y, w, h, f, c]);
  const B0 = '#2a2c33', B1 = '#3d4049', B2 = '#4c505a', B3 = '#1a1b20', B4 = '#121318', BZ = '#0b0c0f', KY = '#33363e', KH = '#454953', GL = '#6f8fb5';
  // 윗판: 모서리 두 칸 깎기, 왼쪽은 액정 빛을 받고 오른쪽은 그늘
  r(11, 0, 66, 1, B2); r(9, 1, 70, 1, B1); r(8, 2, 72, 100, B0);
  r(8, 2, 2, 98, B1); r(10, 3, 1, 95, B2); r(78, 2, 2, 100, B3); r(9, 102, 70, 2, B3);
  r(38, 5, 12, 2, BZ); r(39, 5, 10, 1, '#1d1f25');                 // 수화 구멍
  r(13, 11, 62, 84, BZ); r(13, 11, 62, 1, '#16181d');              // 액정 테두리
  r(...PHONE_LCD, '#0d1416');                                       // 액정(위에 .ph-lcd)
  r(40, 98, 8, 1, '#5a5e68');                                       // 이름 없는 은색 표시
  // 경첩
  r(10, 104, 68, 9, '#202227'); r(10, 105, 68, 1, B2); r(10, 111, 68, 2, B4);
  r(10, 104, 14, 9, '#272a30'); r(64, 104, 14, 9, '#272a30'); r(11, 106, 12, 1, '#5a5e68'); r(65, 106, 12, 1, '#5a5e68');
  // 아랫판: 소프트 키, 방향 키, 통화·종료, 숫자 키(파란 자판 불빛)
  r(8, 113, 72, 37, B0); r(8, 113, 2, 37, B1); r(78, 113, 2, 37, B3); r(8, 113, 72, 1, B2);
  r(14, 118, 14, 5, KY); r(14, 118, 14, 1, KH); r(60, 118, 14, 5, KY); r(60, 118, 14, 1, KH);
  r(19, 120, 4, 1, GL, 'gly'); r(65, 120, 4, 1, GL, 'gly');
  r(35, 117, 18, 15, '#30333a'); r(37, 116, 14, 17, '#30333a'); r(37, 116, 14, 1, KH);
  r(40, 121, 8, 7, '#4a4e58'); r(40, 121, 8, 1, '#5d626d');
  r(43, 118, 2, 1, GL, 'gly'); r(43, 130, 2, 1, GL, 'gly'); r(37, 124, 1, 2, GL, 'gly'); r(50, 124, 1, 2, GL, 'gly');
  r(14, 126, 14, 6, KY); r(14, 126, 14, 1, KH); r(18, 128, 6, 1, GL, 'gly');
  r(60, 126, 14, 6, KY); r(60, 126, 14, 1, KH); r(64, 128, 6, 1, GL, 'gly');
  for (let row = 0; row < 2; row++) for (let col = 0; col < 3; col++) {
    const x = 14 + col * 23, y = 136 + row * 9;
    r(x, y, 14, 7, KY); r(x, y, 14, 1, KH); r(x + 6, y + 2, 2, 3, GL, 'gly');
  }
  // 손: 손가락 넷이 왼쪽 옆면을 감싸 손끝이 앞면 가장자리에 걸치고(끝은 둥글게), 엄지는 오른쪽 아래에서 비스듬히 자판 위로.
  // 액정 빛을 받는 위쪽 가장자리만 조금 밝음
  const SL = '#4a382e', DY = -7;   // 액정 빛 받은 살, 손 높이(경첩 바로 아래를 쥠)
  r(0, 116 + DY, 5, 41, SKIN0); r(0, 116 + DY, 2, 41, '#120e0c');
  for (const [y0, h] of [[116, 8], [125, 8], [134, 8], [143, 8], [152, 8]]) {
    const y = y0 + DY;
    r(1, y, 12, h - 1, SKIN); r(13, y + 1, 1, h - 3, SKIN);           // 손가락 마디 + 둥근 끝
    r(2, y, 10, 1, SKIN2); r(9, y + 1, 4, 1, SL);                      // 윗가장자리 빛
    r(1, y + h - 2, 12, 1, SKIN0); r(12, y + h - 3, 1, 1, SKIN0);      // 아랫가장자리 그늘
    r(10, y + 2, 2, 2, '#3a2b24');                                     // 손톱
  }
  // 엄지: 끝(손톱) → 마디 → 뿌리가 오른쪽 아래 화면 밖으로
  const t = (x, y, w, h, f) => r(x, y + DY, w, h, f);
  t(56, 128, 12, 7, SKIN); t(55, 129, 1, 5, SKIN); t(57, 127, 10, 1, SKIN2); t(58, 128, 6, 1, SL);
  t(57, 129, 6, 4, '#4b3b31'); t(57, 129, 6, 1, '#5d4a3d');            // 손톱
  t(61, 134, 14, 7, SKIN); t(66, 133, 9, 1, SKIN2);
  t(66, 140, 16, 7, SKIN); t(74, 139, 8, 1, SKIN2);
  t(71, 146, 17, 11, SKIN); t(80, 138, 8, 8, SKIN); t(84, 136, 4, 2, SKIN2);
  t(55, 134, 6, 1, SKIN0); t(60, 140, 6, 1, SKIN0); t(65, 146, 6, 1, SKIN0); t(70, 152, 6, 1, SKIN0);   // 아랫가장자리 그늘
  return P;
})();
const PHONE_SIZE = [88, 150];
// 잠금 화면 배경 사진: 회전목마 앞 아이(역광 실루엣), 오른쪽 위 프레임 밖에서 내려온 어른 손이 아이 손을 잡음.
// 72×96 픽셀, 바랜 2000년대 휴대폰 사진(빨강 없음). 늘 같은 모양(고정 씨앗)
function drawPhoto(cv) {
  const W = 72, H = 96, g = cv.getContext('2d');
  if (!g) return;
  cv.width = W; cv.height = H;
  const img = g.createImageData(W, H), D = img.data;
  const hex = c => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  const buf = new Array(W * H).fill(null);
  const set = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < W && y < H) buf[y * W + x] = typeof c === 'string' ? hex(c) : c; };
  const rect = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(x + i, y + j, c); };
  const ell = (cx, cy, rx, ry, c) => { for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) if (((x - cx + .5) / rx) ** 2 + ((y - cy + .5) / ry) ** 2 <= 1) set(x, y, c); };
  const line = (x0, y0, x1, y1, w, c) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2; for (let i = 0; i <= n; i++) { const t = i / n; rect(x0 + (x1 - x0) * t - (w - 1) / 2, y0 + (y1 - y0) * t - (w - 1) / 2, w, w, c); } };
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const rnd = rng(20190401);
  const spr = (x, y, rows, c) => rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '#') set(x + i, y + j, c); }));
  // 하늘: 해 질 녘, 먼 나무 줄
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) set(x, y, mix(hex('#1b232c'), hex('#4a4450'), Math.min(1, y / 34)));
  for (let x = 0; x < W; x++) { const hh = 3 + Math.round(Math.sin(x * 0.7) * 1.2 + Math.sin(x * 0.23) * 2 + rnd()); rect(x, 30 - hh, 1, hh + 4, '#262a2c'); }
  // 회전목마(뒤): 꼭대기 장식 → 원뿔 지붕(크림·바랜 청록 판) → 물결 차양 → 전구 → 안쪽 불빛·기둥·목마 → 바닥 판
  const cx = 34, roofTop = 15, eave = 25, R = 40, inTop = eave + 4, inBot = 58;
  const panel = x => Math.floor((x - cx + 60) / 5) % 2;
  rect(cx, roofTop - 4, 1, 4, '#b89a5e'); set(cx, roofTop - 5, '#e6cf8e');
  for (let y = roofTop; y < eave; y++) { const half = Math.round(4 + (y - roofTop) * 3.6); for (let x = cx - half; x <= cx + half; x++) set(x, y, panel(x) ? '#c9b98f' : '#557a76'); }
  for (let x = cx - R; x <= cx + R; x++) { const k = (x - cx + 60) % 5; rect(x, eave, 1, 3 + (k === 2 ? 2 : k === 1 || k === 3 ? 1 : 0), panel(x) ? '#d6c69a' : '#5f857f'); }
  for (let x = cx - R + 1; x <= cx + R; x += 3) set(x, eave + 1, '#fff0b0');
  for (let y = roofTop + 2; y < eave; y += 3) { const half = Math.round(4 + (y - roofTop) * 3.6); set(cx - half, y, '#ffe9a0'); set(cx + half, y, '#ffe9a0'); }
  for (let y = inTop; y < inBot; y++) for (let x = cx - R; x <= cx + R; x++) set(x, y, mix(hex('#dcab62'), hex('#4b3526'), Math.min(1, Math.abs(x - cx) / R * 0.85 + Math.abs(y - inTop - 10) / 22 * 0.5)));
  rect(cx - 3, inTop, 7, inBot - inTop, '#8f6a3e'); rect(cx - 2, inTop + 2, 1, inBot - inTop - 4, '#f2d48c'); rect(cx + 2, inTop + 2, 1, inBot - inTop - 4, '#e0b96e');
  for (const px of [cx - 31, cx - 19, cx + 15, cx + 28]) rect(px, inTop, 1, inBot - inTop, '#f0cf82');
  const HORSE = ['..##........', '.####.......', '#####.......', '.#.###......', '...#########', '...#########', '...##.....##', '...#.#...#.#', '..#..#..#..#'];
  spr(cx - 36, inTop + 3, HORSE, '#efe0b8');
  spr(cx + 20, inTop + 8, HORSE.map(s => [...s].reverse().join('')), '#e9d7ab');
  spr(cx - 22, inTop + 12, HORSE.map(s => s.slice(0, 10)), '#b98f5c');
  rect(cx - R - 1, inBot, 2 * R + 3, 4, '#5c4634'); rect(cx - R - 1, inBot, 2 * R + 3, 1, '#8a6a48');
  for (let x = cx - R + 1; x <= cx + R; x += 4) set(x, inBot + 2, '#ffe39a');
  // 바닥: 불빛이 번진 보도
  for (let y = inBot + 4; y < H; y++) for (let x = 0; x < W; x++) set(x, y, mix(hex('#211f22'), hex('#6e543a'), Math.max(0, 1 - Math.abs(x - cx) / 44) * Math.max(0, 1 - (y - inBot - 4) / 26) * 0.75));
  for (let y = 70; y < H; y += 8) for (let x = (y / 8) % 2 ? 0 : 5; x < W; x += 10) rect(x, y, 7, 1, '#2b282a');
  // 아이(앞, 역광 실루엣): 단발, 점퍼, 왼팔은 내리고 오른팔을 뻗음. 머리 위·어깨에 불빛 테
  const K = '#151318', KR = '#7a5a3c';
  ell(28.5, 47.5, 5.6, 6, K); rect(24, 50, 10, 4, K); rect(27, 53, 4, 3, K);
  for (let y = 56; y < 75; y++) { const w = 12 + Math.round((y - 56) * 0.18); rect(29 - w / 2, y, w, 1, K); }
  line(23.5, 58, 21.5, 72, 3, K); ell(21.5, 73, 1.6, 1.8, K);
  line(33.5, 58.5, 45, 61.5, 3, K); line(45, 61.5, 54, 60.5, 2, K);
  rect(25, 75, 4, 15, K); rect(30, 75, 4, 15, K); rect(24, 89, 6, 3, K); rect(30, 89, 6, 3, K);
  const isK = (x, y) => { const c = buf[y * W + x]; return c && c.join() === hex(K).join(); };
  for (let x = 24; x <= 33; x++) for (let y = 40; y < 60; y++) if (isK(x, y)) { set(x, y, KR); break; }
  set(23, 57, KR); set(34, 57, KR); set(22, 58, KR);
  // 어른 손: 소매 끝과 손만(나머지는 프레임 밖). 팔은 불빛 앞이라 실루엣, 손은 가장자리만 밝음
  const COAT = '#1b191f', COATR = '#5b4535', SK = '#6c4f3d', SK2 = '#9c7758', SK0 = '#2c211c';
  line(75, 37, 64, 53, 6, COAT);
  for (let i = 0; i < 9; i++) set(71 - i * 0.62, 47 + i, COATR);
  // 손등(위 가장자리만 불빛) → 마디 → 아래로 말아 쥔 손가락. 왼쪽 끝에 아이 손끝
  const HAND = [
    '........lllll.',
    '......lhhhhhhh',
    '....lhhhhhhhhh',
    '...lhhhhhhhhhd',
    '..lhhhdhhdhhd.',
    '.khhdhhdhhd...',
    'kk.hhdhhdh....',
    '....ddddd.....',
  ];
  const HP = { l: SK2, h: SK, d: SK0, k: K };
  HAND.forEach((row, j) => [...row].forEach((ch, i) => { if (HP[ch]) set(51 + i, 53 + j, HP[ch]); }));
  // 사진 질감: 채도 빼기, 검정이 뜬 바랜 인화, 오른쪽 위 빛샘, 비네트, 잡음
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = buf[y * W + x] || [0, 0, 0];
    const lum = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    c = mix(c, [lum, lum, lum], 0.2).map((v, i) => v * 0.86 + [32, 26, 22][i]);
    c = mix(c, [210, 150, 90], Math.max(0, 1 - Math.hypot(x - W, y - 6) / 36) * 0.22);
    const vig = Math.min(1, Math.hypot((x - W / 2) / (W / 2), (y - H / 2) / (H / 2)) * 0.75);
    const n = (rnd() - 0.5) * 12, o = (y * W + x) * 4;
    for (let i = 0; i < 3; i++) D[o + i] = Math.max(0, Math.min(255, c[i] * (1 - vig * vig * 0.45) + n));
    D[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}
// 휴대폰 상태 표시줄 그림(글꼴에 기대지 않게): 안테나 한 칸(지하), 배터리 거의 빔
const SIG_SVG = '<svg class="ph-sig" viewBox="0 0 11 7" aria-hidden="true"><path d="M0 0h5v1H0zM2 1h1v6H2zM5 5h1v2H5z"/><path class="off" d="M7 3h1v4H7zM9 1h1v6H9z"/></svg>';
const BAT_SVG = '<svg class="ph-bat" viewBox="0 0 11 6" aria-hidden="true"><path d="M0 0h10v1H0zM0 5h10v1H0zM0 1h1v4H0zM9 1h1v4H9zM10 2h1v2h-1z"/><path class="lo" d="M2 2h1v2H2z"/></svg>';

// ── 「막차 이후」 손에 든 것(ui.hand): 왼손에 든 빈 캔·유리병. 글자 격자 → 픽셀(한 칸 = 무전기와 같은 크기) ──
const gridPX = (rows, pal) => {
  const px = [];
  rows.forEach((row, y) => { for (let x = 0; x < row.length;) { const c = row[x]; let n = 1; while (row[x + n] === c) n++; if (pal[c]) px.push([x, y, n, 1, pal[c]]); x += n; } });
  return px;
};
const HAND_PAL = { h: SKIN, H: SKIN2, j: SKIN0, w: '#13141a', W: '#20222b' };
// 빈 캔: 15×25. 무늬 없는 바랜 청록 띠 + 녹슨 주황 줄(상표 없음), 오른쪽 아래가 찌그러짐. 손가락이 오른쪽 옆을 감싸고 엄지가 왼쪽 앞에
const CAN_ROWS = [
  '....kkkkkk.....', '..kkrrrrrrkk...', '..krtToottrk...', '..kRRRRRRRRk...',
  '..kssmmmmdek...', '..kssmmmmdek...', '..kLLlllllqk...', '..kLLlllllqk...',
  '..kYYyyyyyzk...', '..kYYyyyyyzk...', '..kLLlllllqk...', '..kLLllNnlqk...',
  '..kLLlllnlqk...', '..kLLllHHHHHHH.', '..HHhlhhhhhhhhj', '.Hhhhmjjjjjjjj.',
  '.hhhjmmHHHHHHH.', 'Hhhhjmhhhhhhhhj', 'hhhhjmjjjjjjjj.', 'hhhhjmmHHHHHHH.',
  'hhhhhhhhhhhhhhj', 'jhhhhhhhhhhhhh.', '.jhhhhhhhhhhhj.', '..WWWWWWWWWWW..', '..wwwwwwwwwww..',
];
const CAN_PAL = {
  ...HAND_PAL, k: '#141519', R: '#5b5f66', r: '#8d9198', t: '#6a6e75', o: '#0c0d10', T: '#a3a7ad',
  s: '#80858c', m: '#5d6269', d: '#3d4147', e: '#2a2d32', L: '#5a867f', l: '#3f6762', q: '#2b4744',
  Y: '#a2743f', y: '#83592f', z: '#5a3d21', n: '#2a2f31', N: '#7fa39d',
};
// 유리병: 13×35. 초록 소주병(상표 없는 바랜 종이 띠), 마개 없음
const BOTTLE_ROWS = [
  '...kkkkkkk...', '...kcOOOck...', '...kGcccvk...', '....kGgvk....', '....kGgvk....', '....kGgvk....',
  '....kGgvk....', '....kGgvk....', '....kGgvk....', '...kGggvVk...', '..kGGggvvVk..', '.kGGgggvvVVk.',
  '.kGGgggvvVVk.', '.kGGgggvvVVk.', '.kGGgggvvVVk.', '.kGGgggvvVVk.', '.kPPpppppppk.', '.kPpbbbbpppk.',
  '.kPppppppppk.', '.kPpbbpbbppk.', '.kPppppppppk.', '.kPPpppppppk.', '.kGGgggvvVVk.', '.kGGggHHHHHH.',
  '.HHgghhhhhhhj', 'Hhhhgjjjjjjj.', 'hhhjgvHHHHHH.', 'hhhhjghhhhhhj', 'hhhhjgjjjjjj.', 'hhhhjgvHHHHH.',
  'hhhhhhhhhhhhj', 'jhhhhhhhhhhh.', '.jhhhhhhhhhj.', '..WWWWWWWWW..', '..wwwwwwwww..',
];
const BOTTLE_PAL = {
  ...HAND_PAL, k: '#0f1a14', c: '#8ab39d', O: '#070c09', G: '#6e9e84', g: '#3e7559', v: '#28513d', V: '#18362a',
  P: '#a3a993', p: '#80876f', b: '#3c4a3f',
};
const HAND_KINDS = { can: { name: '빈 캔', rows: CAN_ROWS, pal: CAN_PAL }, bottle: { name: '유리병', rows: BOTTLE_ROWS, pal: BOTTLE_PAL } };
const handSVG = k => { const d = HAND_KINDS[k]; return pixSVG(gridPX(d.rows, d.pal), d.rows[0].length, d.rows.length).replace('<svg ', `<svg class="hd-${k}" `); };

// ── 숨은 시점 테두리(ui.hideView): 240×135 픽셀 그림(게임 화면의 반 해상도 — 눈앞의 것이라 조금 거칠게).
//    늘 같은 모양. 가장자리는 렌더러처럼 4×4 순서 디더로 부드럽게(눈앞이라 초점이 안 맞음) ──
const HW = 240, HH = 135;
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hsh = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };   // 0..1
const vn1 = (x, seed) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hsh(i, seed) * (1 - u) + hsh(i + 1, seed) * u; };
const sn1 = (x, seed) => vn1(x, seed) * 2 - 1;   // -1..1
// 어둠 속 색 단계(어두운 → 밝은). 빛이 닿는 가장자리만 윗단계
const HIDE_RAMP = {
  locker: ['#07080a', '#0d0f12', '#13161a', '#1a1e23', '#23282e', '#2e343b', '#3d454e', '#56606b'],
  stall: ['#0a0908', '#11100e', '#181614', '#211f1c', '#2b2825', '#37342f', '#47433d', '#615c53'],
  under: ['#07080a', '#0d0f12', '#14171b', '#1b1f24', '#24292f', '#2f353c', '#3d444c', '#525a63'],
  niche: ['#080909', '#0f1011', '#171819', '#202223', '#2a2c2e', '#35383a', '#44474a', '#5a5e61'],
  behind: ['#0a0806', '#120e0a', '#1a150f', '#241d15', '#2f261b', '#3c3123', '#4d3f2d', '#66543c'],
};
// 각 함수: (x, y) → [덮임 0..1, 밝기 0..1]. 덮임 0 = 뚫린 곳(게임 화면이 보임)
const HIDE_FN = {
  // 사물함: 문 위쪽 환기 틈 5줄(가로). 틈 아래 날개 끝이 바깥 빛을 받음, 문 테두리 틈으로 빛 한 줄
  locker(x, y) {
    const x0 = HW * 0.19, x1 = HW * 0.81, hh = 3.7;
    let d = 1e9, below = false;
    for (const cy of [0.3, 0.4, 0.5, 0.6, 0.7].map(v => v * HH)) {
      const dx = Math.max(x0 - x, 0, x - x1), dy = y - cy, dd = Math.hypot(dx, dy) - hh;
      if (dd < d) { d = dd; below = dy > 0; }
    }
    const c = sstep(-0.55, 0.55, d), dp = Math.max(d, 0);
    let t = 0.17 + (hsh(Math.floor(x), 3) - 0.5) * 0.035 + (below ? 0.52 * Math.exp(-dp / 1.5) : 0.1 * Math.exp(-dp / 2.4));
    const px = Math.min(Math.abs(x - HW * 0.15), Math.abs(x - HW * 0.85)), py = Math.min(Math.abs(y - HH * 0.22), Math.abs(y - HH * 0.78));   // 눌린 판 테두리
    if (x > HW * 0.15 - 1 && x < HW * 0.85 + 1 && y > HH * 0.22 - 1 && y < HH * 0.78 + 1 && Math.min(px, py) < 1.2) t += (x < HW * 0.5 && y < HH * 0.5 ? 0.09 : -0.05);
    for (const [rx, ry] of [[0.07, 0.1], [0.93, 0.1], [0.07, 0.9], [0.93, 0.9]]) if (Math.hypot(x - rx * HW, y - ry * HH) < 1.6) t += 0.22;   // 리벳
    if (x > HW * 0.962 && x < HW * 0.972) t += 0.3 * sstep(0, 0.25, y / HH) * sstep(1, 0.75, y / HH);   // 문틈
    return [c, t];
  },
  // 화장실 칸: 안에서 닫힌 문을 봄. 문과 칸막이 기둥 사이 세로 틈 + 문 아래 틈(바닥이 보임). 문 모서리·걸쇠가 틈 빛을 받음
  stall(x, y) {
    const g0 = HW * 0.455, g1 = HW * 0.585, p1 = HW * 0.625, fl = HH * 0.885;
    const post = x >= g1 && x < p1;
    let open = 0;
    if (x > g0 && x < g1 && y < fl) open = sstep(0, 1.3, Math.min(x - g0, g1 - x, fl - y));
    else if (y > fl && !post) open = sstep(0, 1.3, Math.min(y - fl, x <= g0 ? g0 - x + 99 : 99, Math.abs(x - g1), Math.abs(x - p1)));
    let t;
    if (post) t = x - g1 < 1.2 ? 0.78 : p1 - x < 1.2 ? 0.16 : 0.42;
    else if (x <= g0) {
      t = 0.24 + 0.36 * Math.exp(-(g0 - x) / 26) + 0.04 * Math.sin(y * 0.05);
      if (g0 - x < 5) t = g0 - x < 1.5 ? 0.78 : 0.56 - (g0 - x) * 0.03;          // 문 모서리(두께)
      else if (g0 - x < 6) t = 0.1;
      if (x > g0 - 12 && x < g0 - 6 && y > HH * 0.46 && y < HH * 0.54) t = y < HH * 0.47 ? 0.85 : y > HH * 0.53 ? 0.3 : 0.6;   // 걸쇠
      if (Math.hypot(x - HW * 0.33, y - HH * 0.24) < 2.2 || (Math.abs(x - HW * 0.33 - 2) < 1 && y > HH * 0.24 && y < HH * 0.3)) t = 0.55;   // 옷걸이
    } else t = 0.13 + 0.22 * Math.exp(-(x - p1) / 26) + (Math.abs(x - HW * 0.86) < 0.7 ? -0.05 : 0);
    if (y > fl - 2 && y <= fl && !post) t *= 0.45;   // 문·칸막이 아래 모서리
    return [1 - open, t];
  },
  // 침대 밑: 위는 침대 밑판(가로 널) → 앞 틀 → 왼쪽은 이불 끝이 늘어짐. 양 끝 다리, 아래는 눈앞 바닥
  under(x, y) {
    const yR = HH * 0.29 + 1.2 * Math.sin(x * 0.045 + 1), bw = HW * 0.46;
    const yB = x < bw ? yR + HH * 0.16 * Math.pow(1 - x / bw, 0.75) * (0.86 + 0.1 * Math.sin(x * 0.19) + 0.04 * Math.sin(x * 0.53)) : yR;
    const yE = Math.max(yR, yB);
    const leg = (x > HW * 0.03 && x < HW * 0.07) || (x > HW * 0.93 && x < HW * 0.97);
    let c = 0, t = 0.1;
    if (y < yE) {
      c = 1 - sstep(0, 1.2, y - yE + 1.2);
      if (x < bw && y > yR - 9) t = y > yB - 1.5 ? 0.42 : 0.17 + 0.06 * Math.sin(x * 0.19 + y * 0.04);   // 이불(주름)
      else if (y > yR - 8) t = y > yR - 1.5 ? 0.5 : y < yR - 7 ? 0.12 : 0.27;                                // 앞 틀
      else { const s = Math.floor(y / 7) % 2; t = 0.06 + 0.04 * s + (y % 7 > 5.5 ? 0.08 : 0) - (1 - y / yR) * 0.03; }   // 밑판 널
    } else if (leg) {
      c = 1;
      const inner = x < HW * 0.5 ? HW * 0.07 - x : x - HW * 0.93;
      t = inner < 1.2 ? 0.5 : 0.28;
    } else {
      c = sstep(HH * 0.86, HH * 1.0, y) * 0.96;   // 눈앞 바닥(초점이 안 맞음)
      t = 0.08;
    }
    return [c, t];
  },
  // 터널 대피소: 거친 콘크리트 구멍 안에서 밖을 봄. 테두리는 울퉁불퉁하고 이가 빠짐, 아래는 턱
  niche(x, y) {
    const L = HW * 0.15 + 7 * sn1(y * 0.11, 1) + 2.4 * sn1(y * 0.5, 2), R = HW * 0.85 + 7 * sn1(y * 0.1, 3) + 2.4 * sn1(y * 0.47, 4);
    const T = HH * 0.13 + 5 * sn1(x * 0.09, 5) + 1.6 * sn1(x * 0.45, 6), B = HH * 0.92 + 2.4 * sn1(x * 0.1, 7);
    let d = Math.min(x - L, R - x, y - T, B - y);
    if (d < 0 && d > -2.6 && hsh(Math.floor(x / 2), Math.floor(y / 2)) > 0.8) d = 0.8;   // 떨어져 나간 조각
    const c = 1 - sstep(-0.6, 1.0, d);
    let t = 0.2 + (hsh(x, y) - 0.5) * 0.16 + (hsh(Math.floor(x / 3), Math.floor(y / 3) + 9) > 0.9 ? 0.08 : 0);   // 콘크리트 잔돌
    t += 0.4 * Math.exp(Math.min(d, 0) / 5) + (d < 0 && d > -1.6 ? 0.14 : 0);
    if (y > B && x > L && x < R) t = y - B < 1.5 ? 0.6 : 0.28 + (hsh(x, y) - 0.5) * 0.1;   // 바닥 턱
    return [c, t];
  },
  // 상자 뒤: 한쪽에 가까운 상자 모서리(테이프, '이쪽 위' 화살표), 아래에 낮은 상자 윗면
  behind(x, y) {
    const X = HW * 0.36 + HW * 0.03 * (y / HH), lw = HW * 0.63, lt = HH * 0.845 + HH * 0.012 * (x / HW);
    const upper = x < X, lower = y > lt && x < lw;
    const open = upper || lower ? 0 : sstep(0, 1.2, Math.min(x - X, y < lt ? 99 : x - lw, x < lw ? lt - y : 99));
    let t = 0.1;
    if (upper) {
      const e = X - x;
      t = 0.2 + (Math.floor(x) % 4 === 0 ? 0.03 : 0) + 0.25 * Math.exp(-e / 14);
      if (y > HH * 0.44 && y < HH * 0.5 && e > 2) t = 0.33 + 0.12 * Math.exp(-e / 20) + (y < HH * 0.445 || y > HH * 0.495 ? -0.1 : 0);   // 테이프
      if (Math.abs(y - HH * 0.08) < 0.6) t -= 0.06;                                                                              // 날개 접힌 금
      const ax = HW * 0.17, ay = HH * 0.24;                                                                                      // ↑↑ 표시(인쇄)
      for (const sx of [-5, 5]) {
        const u = x - (ax + sx), v = y - ay;
        if ((Math.abs(u) < 0.8 && v > -4 && v < 6) || (v > -6 && v < -1 && Math.abs(Math.abs(u) - (v + 6) * 0.8) < 0.8)) t = 0.05;
      }
      if (e < 2.2) t = 0.6; else if (e < 4) t = 0.34;   // 빛 받는 모서리
    } else if (lower) {
      const e = y - lt;
      t = e < 2 ? 0.52 : 0.15 + 0.2 * Math.exp(-e / 8);
      if (lw - x < 2) t = 0.45;
    }
    return [1 - open, t];
  },
};
function drawHide(cv, kind, side) {
  const fn = HIDE_FN[kind], ramp = HIDE_RAMP[kind], g = cv && cv.getContext('2d');
  if (!fn || !g) return;
  cv.width = HW; cv.height = HH;
  const img = g.createImageData(HW, HH), D = img.data, rgb = ramp.map(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))), n = ramp.length;
  const flip = kind === 'behind' && side === 'right';
  for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) {
    const sx = flip ? HW - 1 - x : x;
    let [c, t] = fn(sx + 0.5, y + 0.5);
    const th = BAYER4[(y & 3) * 4 + (x & 3)], th2 = BAYER4[((y + 2) & 3) * 4 + ((x + 1) & 3)];
    if (c <= th2 * 0.999 + 0.0005) continue;
    const r = Math.hypot((x / HW - 0.5) * 2, (y / HH - 0.5) * 2);
    t = clamp(t * (1 - 0.32 * r * r), 0, 1);
    const k = clamp(Math.floor(t * (n - 1) + 0.5 + (th - 0.5) * 0.7), 0, n - 1), o = (y * HW + x) * 4;   // 디더는 조금 약하게(점무늬가 눈에 띄지 않게)
    D[o] = rgb[k][0]; D[o + 1] = rgb[k][1]; D[o + 2] = rgb[k][2]; D[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}
const HIDE_NAMES = { locker: '사물함 안', stall: '화장실 칸 안', under: '침대 밑', niche: '터널 대피소', behind: '상자 뒤' };

const ARROW = '<svg viewBox="0 0 26 14" aria-hidden="true"><path d="M25 8.2C18 6.4 11 8.8 3.2 7M8.4 2.4 2.6 7l6 4.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// 소리 자막 방향 표시(글꼴에 기대지 않게 SVG)
const DIR = d => `<svg class="dir" viewBox="0 0 18 10" role="img" aria-label="${d < 0 ? '왼쪽에서' : '오른쪽에서'}"><path d="${d < 0 ? 'M17 5H2M6 1 2 5l4 4' : 'M1 5h15M12 1l4 4-4 4'}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// ── 설정 컨트롤 (멈춤 메뉴·시작 화면 설정이 같은 DOM을 같이 씀. 페이지 아래 설정은 같은 틀로 한 벌 더) ──
const KEY_NAMES = {
  forward: '앞으로', back: '뒤로', left: '왼쪽', right: '오른쪽', brisk: '빠른 걸음', crouch: '웅크리기', light: '손전등', rules: '수칙지', use: '살피기 · 문', radio: '무전 (누르고)',
  breath: '숨 참기 (누르고)', throw: '던지기',
};
// 「막차 이후」에서 바뀌는 이름. 숨 참기·던지기는 hunt에만 있는 행동(이야기 장 설정에서는 그 줄을 숨김)
const KEY_NAMES_HUNT = { ...KEY_NAMES, brisk: '뛰기 (소리 큼)', crouch: '숙이기', rules: '수칙', use: '줍기 · 숨기 · 열기', radio: '무전기 켜기 · 끄기', throw: '던지기 (마우스 왼쪽도)' };
const HUNT_ONLY = ['breath', 'throw'];
const keyName = a => (huntish() ? KEY_NAMES_HUNT : KEY_NAMES)[a] || a;
// 설정마다 한 줄 설명(합니다체, 짧게). 입력의 aria-describedby로도 읽힘
const SET_DESC = {
  sens: '시점이 도는 빠르기입니다.',
  invertY: '마우스를 올리면 아래를 봅니다.',
  shake: '놀라는 순간 화면이 흔들리는 정도입니다.',
  reduceFlicker: '형광등 깜빡임과 화면 번쩍임을 약하게 합니다.',
  lowres: '손전등 빛 밖을 거친 화질로 그립니다.',
  volume: '모든 소리의 크기입니다.',
  boost: '발소리·숨소리 같은 작은 소리를 키웁니다.',
  subSize: '대사와 효과음 자막의 글자 크기입니다.',
  subBg: '자막 뒤에 어두운 띠를 깝니다.',
  subs: '노크·전화벨 같은 소리를 글로 보여 줍니다. 청각 장애가 있거나 소리 없이 할 때 켜세요.',
};
function settingsControls(id, withKeys) {
  const did = k => `${id}-d-${k}`;
  const desc = k => `<p class="s-d" id="${did(k)}">${SET_DESC[k]}</p>`;
  const row = (k, name, ctl) => `<div class="s-item"><label class="s-row"><span class="s-n">${name}</span><span class="s-c">${ctl}</span></label>${desc(k)}</div>`;
  const rng2 = (k, min, max, step) => `<input type="range" data-setting="${k}" min="${min}" max="${max}" step="${step}" aria-describedby="${did(k)}"><output data-out="${k}"></output>`;
  const cb = k => `<input type="checkbox" data-setting="${k}" aria-describedby="${did(k)}">`;
  const seg = ['S', 'M', 'L'].map((v, i) => `<label><input type="radio" name="${id}-ss" data-setting="subSize" value="${v}"><span>${['작게', '보통', '크게'][i]}</span></label>`).join('');
  return `
  <div class="s-grid s-main">
    <fieldset><legend>화면 · 조작</legend>
      ${row('sens', '마우스 감도', rng2('sens', 0.3, 2.5, 0.1))}
      ${row('invertY', '마우스 상하 반전', cb('invertY'))}
      ${row('shake', '화면 흔들림', rng2('shake', 0, 1, 0.05))}
      ${row('reduceFlicker', '깜빡임 줄이기', cb('reduceFlicker'))}
      ${row('lowres', '어둠 속 저해상도', cb('lowres'))}
    </fieldset>
    <fieldset><legend>소리 · 자막</legend>
      ${row('volume', '소리', rng2('volume', 0, 1, 0.05))}
      ${row('boost', '작은 소리 키우기', cb('boost'))}
      <div class="s-item"><div class="s-row" role="radiogroup" aria-labelledby="${id}-ssl" aria-describedby="${did('subSize')}"><span class="s-n" id="${id}-ssl">자막 크기</span><span class="s-c seg">${seg}</span></div>${desc('subSize')}</div>
      ${row('subBg', '자막 배경', cb('subBg'))}
      ${row('subs', '효과음 자막', cb('subs'))}
    </fieldset>
  </div>${withKeys ? `
  <div class="s-grid s-keys" hidden>
    <fieldset><legend>조작 키</legend>
      <div class="k-grid">${REBINDABLE.map(a => `<div class="k-row" data-kact="${a}"${HUNT_ONLY.includes(a) ? ' hidden' : ''}><span class="s-n" data-kname="${a}">${KEY_NAMES[a] || a}</span><button type="button" class="k-btn" data-bind="${a}" data-label="${KEY_NAMES[a] || a}"><kbd></kbd></button></div>`).join('')}</div>
      <p class="k-msg" role="status" aria-live="polite">바꿀 행동을 누른 다음 새 키를 누르세요. <kbd>Esc</kbd> 취소</p>
    </fieldset>
  </div>
  <p class="s-foot"><button type="button" class="u-link" data-act="keys" aria-expanded="false">조작 키 바꾸기</button><button type="button" class="u-link" data-act="keysReset" hidden>기본 키로</button></p>` : ''}`;
}

const KEYS_LINE = [
  '<kbd data-k="forward">W</kbd><kbd data-k="left">A</kbd><kbd data-k="back">S</kbd><kbd data-k="right">D</kbd> 걷기', '<kbd data-k="brisk">Shift</kbd> 빠른 걸음',
  '<kbd data-k="crouch">C</kbd> 웅크리기', '<kbd data-k="light">F</kbd> 손전등', '<kbd data-k="rules">Q</kbd> 수칙지', '<kbd data-k="use">E</kbd> 살피기', '<kbd data-k="radio">R</kbd> 누르고 무전',
].map(x => `<span class="kk">${x}</span>`).join(' · ');
// 「막차 이후」 조작 줄(멈춤 메뉴. 페이지 아래 줄은 index.html의 data-ch="hunt")
const KEYS_LINE_HUNT = [
  '<kbd data-k="forward">W</kbd><kbd data-k="left">A</kbd><kbd data-k="back">S</kbd><kbd data-k="right">D</kbd> 이동', '<kbd data-k="brisk">Shift</kbd> 뛰기(소리 큼)',
  '<kbd data-k="crouch">C</kbd> 숙이기', '<kbd data-k="breath">Space</kbd> 숨 참기', '<kbd data-k="use">E</kbd> 줍기/숨기/열기', '<kbd data-k="throw">G</kbd>·클릭 던지기',
  '<kbd data-k="light">F</kbd> 손전등', '<kbd data-k="radio">R</kbd> 무전기', '<kbd data-k="rules">Q</kbd> 수칙',
].map(x => `<span class="kk">${x}</span>`).join(' · ');

// 가운데 점: 8×8 게임 픽셀 격자. 가운데 2×2 점 + 상호작용 대상이 잡히면 픽셀 고리
const DOT_SVG = '<svg viewBox="0 0 8 8" aria-hidden="true"><path class="ring" d="M2 0h4v1H2zM1 1h1v1H1zM6 1h1v1H6zM0 2h1v4H0zM7 2h1v4H7zM1 6h1v1H1zM6 6h1v1H6zM2 7h4v1H2z"/><path class="pip" d="M3 3h2v2H3z"/></svg>';
const LOADING_TEXT = '역 불을 켜는 중…';

// 「막차 이후」 체크 메모: 손으로 그린 네모 + 챙기면 펜으로 체크(pathLength 1 → 선이 그어지는 애니메이션)
const IT_BOX = '<svg class="it-box" viewBox="0 0 14 14" aria-hidden="true"><path class="bx" d="M2.3 3.2C5 2.7 8.5 2.4 11.5 2.8 11.9 5.7 11.8 8.6 11.3 11.4 8.4 11.9 5.3 11.8 2.5 11.3 2.1 8.6 2 5.8 2.5 2.5"/><path class="tk" pathLength="1" d="M3.2 7.2C4.5 8.3 5.4 9.6 6.3 11.2 8.3 6.5 10.8 2.6 15 -1"/></svg>';
const ITEMS = [['fuse', '퓨즈'], ['key', '열쇠'], ['card', '사원증']];
// 방탈출판 숫자판(ui.keypad): 전화기 배열 1~9, 아래 줄 지움 · 0 · 확인
const KP_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'];

const OVERLAY_HTML = `
<div class="u-load" role="status" aria-live="polite"><i class="u-tube" aria-hidden="true"></i><p></p></div>
<div class="u-vision" aria-hidden="true">
  <div class="u-hide"><canvas width="${HW}" height="${HH}"></canvas></div>
  <div class="u-stam"><i></i></div>
  <div class="u-breath"><i></i></div>
</div>
<div class="u-hud">
  <div class="u-dot">${DOT_SVG}</div>
  <div class="u-items" role="status" aria-live="polite" aria-atomic="true"><span class="sr it-sr"></span>
    <div class="it-paper" aria-hidden="true"><p class="it-h">셔터 제어반</p><ul class="it-list">${ITEMS.map(([k, n]) => `<li data-it="${k}"><span>${n}</span>${IT_BOX}</li>`).join('')}</ul></div>
  </div>
  <div class="u-objective" role="status" aria-label="할 일"><span></span></div>
  <div class="u-clock" aria-label="시각"></div>
  <div class="u-toast" role="status"></div>
  <div class="u-radio" data-state="hidden" aria-hidden="true">${pixSVG(RADIO_PX, 24, 56)}</div>
  <div class="u-flash" data-state="hidden" aria-hidden="true">${pixSVG(FLASH_PX, 20, 11)}</div>
  <div class="u-room" role="status" aria-live="polite"><i class="rm-line" aria-hidden="true">0</i><span class="rm-t"></span></div>
  <div class="u-hand" data-kind="none" aria-hidden="true"><div class="hd-art">${handSVG('can')}${handSVG('bottle')}</div><p class="hd-k"><kbd data-k="throw">G</kbd> 던지기</p></div>
</div>
<div class="u-sheet u-note" role="document" aria-label="쪽지" aria-hidden="true">
  <div class="n-hint"><kbd data-k="use">E</kbd> 닫기</div>
  <div class="n-paper"></div>
</div>
<div class="u-pa" role="group" aria-labelledby="u-pa-h" aria-hidden="true" inert>
  <div class="pa-box">
    <p class="pa-h"><span id="u-pa-h">구내 방송</span><i class="pa-lamp" aria-hidden="true"></i></p>
    <ol class="pa-btns"></ol>
    <p class="pa-info"></p>
  </div>
  <p class="pa-hint"><span class="pa-keys"></span> 스피커 고르기 · <kbd data-k="use">E</kbd> 닫기</p>
</div>
<div class="u-kp" role="group" aria-labelledby="u-kp-h" aria-hidden="true" inert data-style="keybox">
  <div class="kp-box">
    <p class="kp-h"><span class="kp-plate" id="u-kp-h"></span><i class="kp-led" aria-hidden="true"></i></p>
    <div class="kp-disp" role="status" aria-live="polite"><span class="kp-cells" aria-hidden="true"></span><span class="sr kp-sr"></span></div>
    <p class="kp-hint"></p>
    <div class="kp-grid">${KP_KEYS.map(k => `<button type="button" class="kp-b${k.length > 1 ? ' kp-' + k : ''}" data-act="kp" data-kp="${k}"${k.length > 1 ? ` aria-label="${k === 'del' ? '지우기' : '확인'}"` : ''}>${k === 'del' ? '지움' : k === 'ok' ? '확인' : k}</button>`).join('')}</div>
  </div>
  <p class="kp-keys"><kbd>0</kbd>–<kbd>9</kbd> 누르기 · <kbd>Backspace</kbd> 지우기 · <kbd>Enter</kbd> 확인 · <kbd>Esc</kbd> 닫기</p>
</div>
<div class="u-cctv" aria-hidden="true">
  <div class="cc-ch"><b></b><span></span></div>
  <div class="cc-dt"><span></span><time></time></div>
  <div class="cc-keys"></div>
</div>
<div class="u-sheet u-clip" role="document" aria-label="수칙지" aria-hidden="true">
  <div class="c-board"><div class="c-clip"></div><div class="c-hint"><kbd data-k="rules">Q</kbd> 닫기</div><div class="c-paper"></div></div>
</div>
<div class="u-sheet u-journal" role="document" aria-label="근무일지" aria-hidden="true">
  <div class="j-book"><div class="j-page j-paper j-left"></div><div class="j-page j-paper j-right"></div></div>
</div>
<div class="u-peek" aria-hidden="true"><div class="c-paper pk-paper"></div></div>
<div class="u-phone" role="dialog" aria-labelledby="u-phone-h" aria-describedby="u-phone-d" aria-hidden="true" tabindex="-1" inert>
  <h2 id="u-phone-h" class="sr">휴대폰</h2>
  <div class="ph-hint"><kbd data-k="use">E</kbd> 닫기</div>
  <div class="ph-body">${pixSVG(PHONE_PX, ...PHONE_SIZE)}
    <div class="ph-lcd" id="u-phone-d" style="left:${PHONE_LCD[0] / PHONE_SIZE[0] * 100}%;top:${PHONE_LCD[1] / PHONE_SIZE[1] * 100}%;width:${PHONE_LCD[2] / PHONE_SIZE[0] * 100}%;height:${PHONE_LCD[3] / PHONE_SIZE[1] * 100}%">
      <div class="ph-scr ph-lock">
        <canvas class="ph-photo" width="72" height="96" role="img" aria-label="배경 사진: 회전목마 앞에 선 아이. 사진 오른쪽 끝에서 어른 손 하나가 아이 손을 잡고 있다."></canvas>
        <div class="ph-bar">${SIG_SVG}<span class="ph-bt">${BAT_SVG}<b></b></span></div>
        <p class="ph-time"></p>
        <p class="ph-date"></p>
      </div>
      <div class="ph-scr ph-thread">
        <div class="ph-bar">${SIG_SVG}<span class="ph-clk"></span><span class="ph-bt">${BAT_SVG}<b></b></span></div>
        <p class="ph-head"><span class="ph-to"></span><span class="ph-cnt"></span></p>
        <ol class="ph-msgs"></ol>
        <p class="ph-soft" aria-hidden="true"><span>옵션</span><span>쓰기</span></p>
      </div>
    </div>
  </div>
</div>
<div class="u-phclose" aria-hidden="true"><kbd data-k="use">E</kbd> 닫기</div>
<div class="u-lower"><div class="u-prompt"></div><div class="u-hold"><i></i></div><div class="u-bhint" aria-hidden="true"><kbd data-k="breath">Space</kbd> 숨 참는 중</div></div>
<div class="u-black"></div>
<div class="u-wait" aria-hidden="true"><p><span class="w-t">화면을 클릭하면 계속합니다</span><span class="w-k"><kbd>Esc</kbd> 메뉴</span></p></div>
<div class="u-subs">
  <div class="u-cap" role="status" aria-live="polite" aria-atomic="true"></div>
  <div class="u-sub" role="status" aria-live="polite" aria-atomic="true"></div>
</div>
<div class="u-card" aria-live="polite"><p></p><div class="u-chap"><p class="ch-n"></p><p class="ch-t"></p><p class="ch-s"></p></div></div>
<div class="u-skip" aria-hidden="true"><span><kbd data-k="use">E</kbd> 길게 눌러 건너뛰기</span><i><b></b></i></div>
<p class="u-say sr" role="status" aria-live="assertive"></p>

<section class="u-panel u-title" aria-labelledby="u-title-h" inert>
  <div class="t-in">
    <p class="t-kick">솔고개역 · 첫 야간 근무</p>
    <h2 id="u-title-h"><span class="br" aria-hidden="true">「</span>인수인계<span class="br" aria-hidden="true">」</span></h2>
    <p class="t-en" lang="en">Unclaimed</p>
    <p class="t-sub" data-mode="hunt escape" hidden><span class="br" aria-hidden="true">「</span>막차 이후<span class="br" aria-hidden="true">」</span></p>
    <p class="t-lead">막차가 끊긴 지하철역에서 첫 야간 근무를 섭니다. 선임이 두고 간 수칙지 한 장을 지키며 버티세요.</p>
    <ul class="t-warn" data-mode="story" aria-label="콘텐츠 안내">
      <li><b>죽음, 고독사, 무연고 사망</b>을 다룹니다.</li>
      <li>갑자기 놀라는 장면이 <b>한 번</b> 있습니다.</li>
      <li><b>깜빡이는 조명</b>과 <b>화면 번쩍임</b>이 있습니다.</li>
      <li class="t-calm">설정에서 ‘깜빡임 줄이기’를 켜면 약해집니다.</li>
      <li>헤드폰을 권장합니다.</li>
      <li class="t-calm">소리 없이 할 때는 설정에서 ‘효과음 자막’을 켜세요.</li>
    </ul>
    <ul class="t-warn" data-mode="hunt escape" hidden aria-label="콘텐츠 안내">
      <li><b>죽음, 고독사, 무연고 사망</b>을 다룹니다.</li>
      <li data-mode="hunt">잡히면 <b>갑자기 놀라는 장면</b>이 나옵니다.</li>
      <li data-mode="escape" hidden><b>갑자기 놀라는 장면</b>이 여러 번 나옵니다.</li>
      <li><b>깜빡이는 조명</b>과 <b>화면 번쩍임</b>이 있습니다.</li>
      <li class="t-calm">설정에서 ‘깜빡임 줄이기’를 켜면 약해집니다.</li>
      <li class="t-phones"><b>헤드폰을 꼭 쓰세요.</b> 그것이 어디 있는지는 소리로만 알 수 있습니다.</li>
      <li class="t-calm">소리 없이 할 때는 설정에서 ‘효과음 자막’을 켜세요.</li>
    </ul>
    <p class="u-touch">키보드와 마우스가 있는 컴퓨터에서 해 주세요.</p>
    <div class="t-btns">
      <button type="button" class="u-btn" data-act="continue" hidden></button>
      <button type="button" class="u-btn main" data-act="start">근무 시작</button>
      <button type="button" class="u-btn" data-act="settings">설정</button>
    </div>
    <p class="t-small">시작하면 마우스가 화면에 붙습니다 · <kbd>Esc</kbd> 멈춤</p>
  </div>
</section>

<section class="u-panel u-set" role="dialog" aria-modal="true" aria-labelledby="u-set-h" inert>
  <div class="s-in">
    <h2 id="u-set-h">설정</h2>
    <div class="s-host"></div>
    <button type="button" class="u-btn main" data-act="setBack">돌아가기</button>
  </div>
</section>

<section class="u-panel u-pause" role="dialog" aria-modal="true" aria-labelledby="u-pause-h" inert>
  <div class="p-in">
    <h2 id="u-pause-h">멈춤</h2>
    <div class="p-btns p-main">
      <button type="button" class="u-btn main" data-act="resume">계속하기</button>
      <button type="button" class="u-btn" data-act="restart">처음부터</button>
    </div>
    <div class="p-confirm" role="group" aria-labelledby="p-cq" hidden>
      <p id="p-cq">처음부터 다시 할까요? 지금까지의 근무는 남지 않습니다.</p>
      <div class="p-btns">
        <button type="button" class="u-btn main" data-act="restartNo">취소</button>
        <button type="button" class="u-btn warn" data-act="restartYes">처음부터</button>
      </div>
    </div>
    <div class="p-sethost" role="group" aria-label="설정"><div class="p-set">${settingsControls('ov', true)}</div></div>
    <p class="p-keys" data-mode="story">${KEYS_LINE}</p>
    <p class="p-keys" data-mode="hunt escape" hidden>${KEYS_LINE_HUNT}</p>
  </div>
</section>

<section class="u-panel u-over" role="dialog" aria-modal="true" aria-labelledby="u-over-h" aria-describedby="o-why" inert>
  <h2 id="u-over-h" class="sr">근무일지 — 야간 근무자</h2>
  <div class="o-page j-paper"><p class="o-head" aria-hidden="true">야간 근무자</p><ol class="o-names"></ol></div>
  <p class="o-why" id="o-why" role="status"></p>
  <div class="o-act"><button type="button" class="u-btn main" data-act="retry">다시 하기</button><span><kbd data-k="radio">R</kbd></span></div>
</section>

<section class="u-panel u-end" role="dialog" aria-modal="true" aria-labelledby="u-end-hd u-end-h" inert>
  <div class="e-in">
    <div class="e-page j-paper">
      <p class="e-head" id="u-end-hd">솔고개역 야간 근무일지</p>
      <div class="e-rows"></div>
      <h2 id="u-end-h" class="e-row"><span class="num e-time"></span><span class="e-txt"></span></h2>
      <p class="e-row e-hook" hidden><span class="e-time tw" aria-hidden="true"></span><span class="e-hc"><span class="e-txt tw" aria-hidden="true"></span><span class="e-pen" aria-hidden="true">${ARROW}<span class="e-pw"></span></span></span><span class="sr e-hsr"></span></p>
      <p class="e-sign"><span class="e-lbl">근무자</span><span class="e-name"></span></p>
    </div>
    <div class="e-act"><button type="button" class="u-btn main" data-act="next" hidden>2장으로</button><button type="button" class="u-btn main" data-act="again">다시 하기</button><span><kbd data-k="radio">R</kbd></span></div>
  </div>
  <p class="e-s"></p>
</section>

<section class="u-panel u-hover" role="dialog" aria-modal="true" aria-labelledby="u-hover-h" aria-describedby="hv-why" inert>
  <h2 id="u-hover-h" class="sr">근무일지 — 막차 이후</h2>
  <div class="hv-page j-paper">
    <p class="hv-head" aria-hidden="true"><span>솔고개역 야간 근무일지</span></p>
    <svg class="hv-tally" aria-hidden="true"></svg>
    <p class="hv-cols" aria-hidden="true"><span>시각</span><span>근무자</span><span>한 일</span></p>
    <ol class="hv-rows"></ol>
  </div>
  <p class="hv-why" id="hv-why" role="status"></p>
  <div class="o-act hv-act"><button type="button" class="u-btn main" data-act="hretry">다시 근무</button><span><kbd data-k="radio">R</kbd></span></div>
  <p class="hv-s"></p>
</section>

<section class="u-panel u-hend" role="dialog" aria-modal="true" aria-labelledby="u-hend-h" inert>
  <div class="he-in">
    <p class="he-kick" aria-hidden="true">솔고개역 · 1번 출구</p>
    <h2 id="u-hend-h">인수인계 완료</h2>
    <dl class="he-rows"></dl>
    <div class="he-act"><button type="button" class="u-btn main" data-act="hagain">다시 근무</button><span><kbd data-k="radio">R</kbd></span></div>
  </div>
</section>`;

// ── 초기화 ──
function ensure() { if (!root) ui.init(); }

function panel(name, on) {
  const p = E.panels[name];
  if (!p) return;
  if (on) for (const [k, x] of Object.entries(E.panels)) if (k !== name && x.classList.contains('on')) { x.classList.remove('on'); x.inert = true; }
  if (on && name !== 'over') { clearTimeout(T.over); E.over.classList.remove('ready'); }
  if (on && name !== 'hover') { clearTimeout(T.hover); E.hover.classList.remove('ready'); }
  if (on && name !== 'hend') { clearTimeout(T.hend); E.hend.classList.remove('ready'); }
  if (name === 'pause' || (on && name !== 'pause')) confirmRestart(false, true);
  p.classList.toggle('on', !!on);
  p.inert = !on;
  const any = Object.values(E.panels).some(x => x.classList.contains('on'));
  root.classList.toggle('modal', any);
  // 설정(.p-set)이 붙은 패널이 닫히면 키 바꾸기 화면·키 캡처도 끝낸다(남으면 게임 입력이 전부 막히고 다음 키로 몰래 바뀜)
  const host = E.pset && E.pset.closest('.u-panel');
  if (!host || !host.classList.contains('on')) { if (capBtn || keysOpen()) keysView(false); }
  updateModal();
  if (on) {
    const b = p.querySelector('.u-btn.main');
    if (b && !['over', 'title', 'end', 'hover', 'hend'].includes(name)) requestAnimationFrame(() => { try { b.focus({ preventScroll: true }); } catch (e) { /* */ } });
  } else if (p.contains(document.activeElement)) document.activeElement.blur();
}
const isOn = name => !!E.panels?.[name]?.classList.contains('on');

// ── 모달: 멈춤·설정·게임오버·끝 카드가 열려 있는 동안 페이지의 나머지는 inert, Tab은 패널 안에서 돈다 ──
// 시작 화면은 모달이 아니다(페이지 아래 설정·소개를 같이 읽을 수 있게)
// 휴대폰(ui.phone.show)도 같은 규칙. 다만 휴대폰을 보는 동안 게임은 계속되므로 자막·알림 줄(aria-live)과 HUD는 inert로 하지 않는다
const MODAL = ['pause', 'set', 'over', 'end', 'hover', 'hend'];
const LIVE_KEEP = '.u-subs, .u-say, .u-hud';
let inerted = [];
let phoneModal = false;
const activeModal = () => { for (const k of MODAL) if (isOn(k)) return E.panels[k]; return phoneModal ? E.phone : null; };
function updateModal() {
  for (const el of inerted) el.inert = false;
  inerted = [];
  const p = activeModal();
  if (!p) return;
  const keepLive = p === E.phone;
  for (let node = p; node && node.parentElement && node !== document.body; node = node.parentElement) {
    for (const sib of node.parentElement.children) {
      if (sib === node || sib.inert || /^(SCRIPT|STYLE|LINK|META|NOSCRIPT)$/.test(sib.tagName)) continue;
      if (keepLive && sib.matches(LIVE_KEEP)) continue;
      sib.inert = true; inerted.push(sib);
    }
  }
}
const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])';
function tabbables(p) {
  return [...p.querySelectorAll(FOCUSABLE)].filter(el => {
    if (el.disabled || el.closest('[hidden], [inert]')) return false;
    if (el.type === 'radio' && !el.checked && p.querySelector(`input[type=radio][name="${el.name}"]:checked`)) return false;
    if (!el.getClientRects().length) return false;
    return getComputedStyle(el).visibility !== 'hidden';
  });
}
function trapTab(e) {
  const p = activeModal();
  if (!p) return false;
  const list = tabbables(p), a = document.activeElement;
  if (!list.length) {   // 단추 없는 대화상자(휴대폰): 포커스는 대화상자 자신에 머묾
    e.preventDefault();
    if (!p.contains(a) && p.tabIndex >= -1 && p.hasAttribute('tabindex')) try { p.focus({ preventScroll: true }); } catch (x) { /* */ }
    return true;
  }
  const i = list.indexOf(a), inside = p.contains(a) && a !== p;
  let to = null;
  if (!inside) to = e.shiftKey ? list[list.length - 1] : list[0];
  else if (!e.shiftKey && i === list.length - 1) to = list[0];
  else if (e.shiftKey && i === 0) to = list[list.length - 1];
  if (!to) return false;
  e.preventDefault();
  try { to.focus({ preventScroll: true }); } catch (x) { /* */ }
  return true;
}

function bindSettings(scope) {
  scope.querySelectorAll('[data-setting]').forEach(inp => {
    if (inp.dataset.uBound) return;
    inp.dataset.uBound = '1';
    const k = inp.dataset.setting;
    const fn = () => setSetting(k, inp.type === 'checkbox' ? inp.checked : inp.type === 'radio' ? inp.value : +inp.value);
    inp.addEventListener(inp.type === 'range' ? 'input' : 'change', fn);
  });
}
const pct = v => Math.round(v * 100) + '%';
function syncSettings() {
  document.querySelectorAll('[data-setting]').forEach(inp => {
    const k = inp.dataset.setting;
    if (!(k in S)) return;
    if (inp.type === 'checkbox') inp.checked = !!S[k];
    else if (inp.type === 'radio') inp.checked = S[k] === inp.value;
    else inp.value = S[k];
  });
  document.querySelectorAll('output[data-out]').forEach(o => {
    const k = o.dataset.out;
    o.textContent = k === 'volume' || k === 'shake' ? pct(S[k]) : k === 'sens' ? S.sens.toFixed(1) : String(S[k] ?? '');
  });
  applySettings();
}
// 자막 크기·배경, 깜빡임 줄이기(오버레이 쪽 깜빡이는 것: 무전기 LED)
function applySettings() {
  if (!root) return;
  root.dataset.sub = S.subSize;
  root.classList.toggle('sub-bg', !!S.subBg);
  root.classList.toggle('calm', !!S.reduceFlicker);
  if (!S.subs && E.cap) hideCap();
}
function setSetting(k, v) {
  if (!(k in DEF)) return;
  const before = JSON.stringify(S.keys);
  S = normSettings({ ...S, [k]: v });
  if (JSON.stringify(S.keys) !== before) { setBindings(S.keys); syncKeys(); }
  syncSettings(); saveSettings(); emitSettings();
}
function emitSettings() { const c = copySettings(); for (const fn of setListeners) { try { fn(c); } catch (e) { console.error(e); } } }
const copySettings = () => ({ ...S, keys: { ...S.keys } });

// 시작 화면 설정 ↔ 멈춤 메뉴: 같은 설정 DOM을 옮겨 단다
function mountSettings(where) {
  const host = where === 'set' ? E.setHost : E.pauseHost;
  if (E.pset.parentElement !== host) host.append(E.pset);
  keysView(false);
}

// ── 키 바꾸기 ──
let capBtn = null;
const keysOpen = () => !!E.pset && E.pset.querySelector('.s-keys')?.hidden === false;
function keysView(on) {
  const main = E.pset.querySelector('.s-main'), keys = E.pset.querySelector('.s-keys');
  const btn = E.pset.querySelector('[data-act=keys]'), rst = E.pset.querySelector('[data-act=keysReset]');
  if (!main || !keys) return;
  stopCapture();
  main.hidden = !!on; keys.hidden = !on; rst.hidden = !on;
  btn.textContent = on ? '설정으로 돌아가기' : '조작 키 바꾸기';
  btn.setAttribute('aria-expanded', on ? 'true' : 'false');
  keyMsg('바꿀 행동을 누른 다음 새 키를 누르세요. <kbd>Esc</kbd> 취소');
  if (on) syncKeys();
}
function keyMsg(html) { const m = E.pset.querySelector('.k-msg'); if (m) m.innerHTML = html; }
function startCapture(btn) {
  stopCapture();
  capBtn = btn;
  btn.dataset.keycap = '1';
  btn.querySelector('kbd').textContent = '…';
  keyMsg(`<b>${esc(btn.dataset.label)}</b>에 쓸 키를 누르세요. <kbd>Esc</kbd> 취소`);
}
function stopCapture() {
  if (!capBtn) return;
  delete capBtn.dataset.keycap; capBtn = null; syncKeys();
}
function onCaptureKey(e) {
  if (!capBtn) return false;
  // 캡처 중인 버튼이 닫힌 패널 안에 있으면(어떤 길로든 패널이 닫혔으면) 캡처를 버리고 키는 게임으로
  if (!capBtn.isConnected || capBtn.closest('[inert], [hidden]')) { stopCapture(); return false; }
  if (e.ctrlKey || e.metaKey || e.altKey) return false;           // 브라우저 단축키는 그대로
  if (e.code === 'Tab') { stopCapture(); keyMsg('그대로 둡니다.'); return false; } // 탭으로 빠져나가기
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat) return true;
  const a = capBtn.dataset.bind, code = e.code;
  if (code === 'Escape') { stopCapture(); keyMsg('그대로 둡니다.'); return true; }
  if (!canBind(code)) { keyMsg(`<kbd>${esc(keyLabel(code) || e.key)}</kbd> 키는 쓸 수 없습니다. 글자 키, Space, Shift 중에서 고르세요.`); return true; }
  // 같은 키를 쓰던 행동과 맞바꿈
  const cur = {}; for (const b of REBINDABLE) cur[b] = bindingOf(b);
  const norm = c => (c === 'ShiftRight' ? 'ShiftLeft' : c);
  const other = REBINDABLE.find(b => b !== a && norm(cur[b]) === norm(code));
  const next = { ...cur, [a]: code };
  if (other) next[other] = cur[a];
  const btn = capBtn; stopCapture();
  setSetting('keys', next);
  keyMsg(other ? `${esc(keyName(a))} ↔ ${esc(keyName(other))} 키를 맞바꿨습니다.` : `${esc(keyName(a))}: <kbd>${esc(keyLabel(code))}</kbd>`);
  try { btn.focus({ preventScroll: true }); } catch (x) { /* */ }
  return true;
}

// 키 바꾸기 화면 → 설정으로(포커스는 '조작 키 바꾸기' 버튼으로)
function leaveKeys() {
  keysView(false);
  const b = E.pset.querySelector('[data-act=keys]');
  requestAnimationFrame(() => { try { b.focus({ preventScroll: true }); } catch (x) { /* */ } });
}
function onKey(e) {
  if (onCaptureKey(e)) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Tab' && trapTab(e)) return;
  const isRetry = (KEYMAP.radio || []).includes(e.code);
  const esc = e.code === 'Escape' || e.key === 'Escape';
  if (isOn('over')) { // 게임오버 중 무전 키는 무전으로 새지 않게 막는다
    if (isRetry) { e.preventDefault(); e.stopImmediatePropagation(); }
    if (isRetry && !e.repeat && E.over.classList.contains('ready')) act('retry');
  } else if (isOn('hover')) { // 「막차 이후」 근무일지: R = 다시 근무. 다 써지기 전에 누르면 먼저 끝까지 보여 줌(한 번 더 누르면 다시)
    if (isRetry) { e.preventDefault(); e.stopImmediatePropagation(); }
    if (isRetry && !e.repeat) { if (E.hover.classList.contains('ready')) act('hretry'); else hoverSkip(); }
  } else if (isOn('hend')) {
    if (isRetry) { e.preventDefault(); e.stopImmediatePropagation(); }
    if (isRetry && !e.repeat && E.hend.classList.contains('ready')) act('hagain');
  } else if (KP.open && !activeModal() && !waiting && kpKey(e, esc)) {
    // 방탈출판 숫자판이 받음(kpKey가 삼킴)
  } else if (PA.open && !activeModal() && /^(?:Digit|Numpad)[1-9]$/.test(e.code) && +e.code.slice(-1) <= PA.choices.length) {
    // 방송 패널: 숫자 키로 스피커 고르기(CCTV 채널 키로 새지 않게 삼킴)
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) paPick(+e.code.slice(-1) - 1);
  } else if (isOn('end') && isRetry) {
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat && E.end.classList.contains('ready')) act('again');
  } else if (isOn('set') && esc) {
    e.preventDefault(); e.stopImmediatePropagation();
    if (keysOpen()) leaveKeys(); else act('setBack');
  } else if (isOn('pause') && esc && !E.confirm.hidden) {
    e.preventDefault(); e.stopImmediatePropagation(); act('restartNo');
  } else if (isOn('pause') && esc && keysOpen()) {
    e.preventDefault(); e.stopImmediatePropagation(); leaveKeys();
  } else if (isOn('pause') && esc) {
    // 메뉴를 닫고 클릭을 기다림(게임은 멈춘 채). 포인터 락을 푼 그 Esc가 늦게 와서 막 열린 메뉴를 닫지 않게 0.35초 안의 Esc는 버림
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat && performance.now() - pauseAt >= 350) ui.pauseWait(true);
  } else if (waiting && esc) { // 기다리는 중 Esc → 메뉴 다시
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) ui.pause(true);
  }
}
// 멈춘 채 '화면을 클릭하면 계속합니다'만. 클릭은 아래 게임 화면으로 지나감(.u-wait는 pointer-events 없음)
function setWait(on) {
  if (waiting === !!on) return;
  waiting = !!on;
  E.wait.classList.toggle('on', waiting);
  root.classList.toggle('waiting', waiting);
  if (waiting) { E.say.textContent = ''; E.say.textContent = '멈춤. 화면을 클릭하면 계속합니다.'; }
}

function confirmRestart(on, quiet) {
  if (!E.confirm) return;
  E.confirm.hidden = !on;
  E.pauseMain.hidden = !!on;
  if (quiet) return;
  const b = on ? E.confirm.querySelector('[data-act=restartNo]') : E.pauseMain.querySelector('[data-act=restart]');
  requestAnimationFrame(() => { try { b.focus({ preventScroll: true }); } catch (e) { /* */ } });
}

function act(name, el) {
  switch (name) {
    case 'start': mountSettings('pause'); panel('title', false); H.start?.(); break;
    case 'continue': { const fn = H.cont; if (!fn || !continueOK()) break; mountSettings('pause'); panel('title', false); fn(readProgress()); break; }   // 사용자 제스처 안에서 부름
    case 'next': { const fn = H.next; if (!fn) break; panel('end', false); fn(); break; }
    case 'settings': setFrom = 'title'; mountSettings('set'); panel('set', true); break;
    case 'setBack': {
      mountSettings('pause');
      panel('set', false);
      if (setFrom === 'title' && H.start) {
        panel('title', true);
        const b = E.panels.title.querySelector('[data-act=settings]');
        requestAnimationFrame(() => { try { b.focus({ preventScroll: true }); } catch (e) { /* */ } });
      }
      break;
    }
    case 'resume': panel('pause', false); H.resume?.(); break;
    case 'restart': confirmRestart(true); break;
    case 'restartNo': confirmRestart(false); break;
    case 'restartYes': panel('pause', false); H.restart?.(); break;
    case 'retry': clearTimeout(T.over); E.over.classList.remove('ready'); panel('over', false); H.retry?.(); break;
    case 'again': panel('end', false); H.again?.(); break;
    case 'hretry': clearTimeout(T.hover); E.hover.classList.remove('ready'); panel('hover', false); H.hretry?.(); break;
    case 'hagain': clearTimeout(T.hend); E.hend.classList.remove('ready'); panel('hend', false); H.hagain?.(); break;
    case 'pa': if (el) paPick(+el.dataset.i); break;
    case 'kp': if (el) kpPress(el.dataset.kp); break;
    case 'keys': keysView(E.pset.querySelector('.s-keys')?.hidden); break;
    case 'keysReset': stopCapture(); setSetting('keys', {}); keyMsg('기본 키로 돌렸습니다.'); break;
    case 'bind': if (el) { if (capBtn === el) { stopCapture(); keyMsg('그대로 둡니다.'); } else startCapture(el); } break;
  }
}

// ── 수칙지 ──
// swap = 이 줄이 갈아 끼워진 걸 지금 처음 봄 → 0.3초 번짐. 숫자면 이미 그만큼(ms) 번지는 중(다시 그려도 이어서)
const SWAP_MS = 300;
function ruleLine(l, red, fresh, swap) {
  const font = l.font || 'typewriter';
  const kind = font === 'laser' ? 'laser' : font === 'redpen' ? 'pen' : 'tw';
  const seed = hash(l.n + l.text);
  const li = h('li', { class: `c-line ${kind}${l.struck ? ' struck' : ''}${fresh ? ' fresh' : ''}${swap != null && swap !== false ? ' swap' : ''}`, 'data-n': l.n });
  if (typeof swap === 'number' && swap > 0) li.style.setProperty('--swap-ago', `-${Math.round(swap)}ms`);
  const n = h('span', { class: 'c-n', 'aria-hidden': 'true' }, kind === 'tw' ? typed(l.n + '.', seed ^ 7) : l.n + '.');
  const ink = h('span', { class: 'ink', 'aria-hidden': 'true' }, kind === 'tw' ? typed(l.text, seed) : l.text);
  li.style.marginLeft = kind === 'tw' ? (((seed % 9) - 4) * 0.018).toFixed(3) + 'em' : '';
  li.append(n, h('span', { class: 'c-t' }, sr(`${l.n}. ${l.text}${l.struck ? ' (빨간 줄로 그어짐)' : ''}`), ink));
  if (red && red.line === l.n && red.text) {
    const note = h('span', { class: 'c-red', role: 'note' });
    note.innerHTML = ARROW;
    // 긴 메모(2장 '돌아보지마. 그거 나 아니다')는 넓힌 오른쪽 여백에 문장마다 한 줄씩(타자 글과 겹치지 않게)
    if (longNote(red)) note.append(h('span', { class: 'c-rt' }, ...String(red.text).split(/(?<=[.?!])\s+/).map(s => h('span', null, s))));
    else note.append(red.text);
    li.append(note);
  }
  return li;
}
const longNote = red => !!(red && red.text && [...String(red.text)].length > 12);
// 직인 글자: '솔고개역장' → 솔고개 / 역장인(1장 그대로). 그 밖은 '…인'을 붙여 두세 줄로(가운데 줄이 가장 김):
// '솔고개 승무사업소장' → 솔고개 / 승무사업 / 소장인
function sealLines(who) {
  if (!who) return ['인'];
  if (who.endsWith('역장')) return [who.slice(0, -2) || who, '역장인'];
  const s = [...(who.replace(/\s+/g, '') + '인')];
  if (s.length <= 6) { const a = Math.ceil(s.length / 2); return [s.slice(0, a).join(''), s.slice(a).join('')]; }
  const a = Math.floor(s.length / 3), b = s.length - 2 * a;
  return [s.slice(0, a).join(''), s.slice(a, a + b).join(''), s.slice(a + b).join('')];
}
// 닫힌 채 갱신된 것(새로 그어진 줄, 새로 생긴 여덟째 줄, 갈아 끼운 줄)은 다음에 열 때 보이게 움직인다
function renderClip(state) {
  const st = { ...RULEBOOK, ...(state || {}) };
  const struckSet = st.struck instanceof Set ? st.struck : new Set(Array.isArray(st.struck) ? st.struck : []);
  const lines = (st.lines || []).map(l => ({ ...l, struck: !!l.struck || struckSet.has(l.n) }));
  const extra = st.extra ? { ...st.extra, struck: !!st.extra.struck || struckSet.has(st.extra.n) } : null;
  const all = [...lines, ...(extra ? [extra] : [])];
  // 줄이 풀리면(체크포인트 복원 등) 다시 그어질 때 또 보이게
  for (const n of [...seenStruck]) if (!all.some(l => l.n === n && l.struck)) seenStruck.delete(n);
  if (!extra) seenExtra = 0;

  // 갈아 끼운 줄: 본 모양과 다르면 번짐(열려 있으면 지금, 닫혀 있으면 다음에 열 때). 번지는 중에 다시 그려도 이어서
  const now = performance.now();
  // 열려 있으면 본 모양이 그릴 때마다 갱신되므로 '다름' = 방금 바뀜 → 지금부터 번짐. 닫혀 있으면 -1(다음에 열 때)
  for (const l of lines) {
    const seen = seenLine.get(l.n), differs = seen !== undefined && seen !== lineSig(l);
    if (differs) { if (clipOpen) swapAt.set(l.n, now); else if (!(swapAt.get(l.n) < 0)) swapAt.set(l.n, -1); }
    else if (swapAt.get(l.n) === -1) swapAt.delete(l.n);   // 닫힌 사이 바뀌었다가 도로 돌아옴
  }
  shownLines = lines;
  const swapOf = n => {
    if (!swapAt.has(n)) return null;
    const t = swapAt.get(n);
    if (t < 0) return null;
    const ago = now - t;
    if (ago > SWAP_MS + 700) { swapAt.delete(n); return null; }   // 다 번졌음(여는 중 0.6초 기다림 포함)
    return ago;
  };

  const p = E.paper;
  p.replaceChildren();
  p.classList.toggle('note-wide', longNote(st.redNote));
  if (st.title) p.append(h('h3', { class: 'c-title tw' }, sr(st.title), h('span', { 'aria-hidden': 'true' }, typed(st.title, hash(st.title)))));
  if (st.preface) p.append(h('p', { class: 'c-pre tw' }, sr(st.preface), h('span', { 'aria-hidden': 'true' }, typed(st.preface, hash(st.preface)))));
  const ol = h('ol', { class: 'c-rules' });
  for (const l of lines) ol.append(ruleLine(l, st.redNote, l.struck && !seenStruck.has(l.n), swapOf(l.n)));
  p.append(ol);
  if (st.stamp) {
    const m = /^([\d.\s]*)(.*)$/.exec(String(st.stamp).trim());
    const date = (m[1] || '').trim(), who = (m[2] || '').trim();
    const seal = sealLines(who);
    p.append(h('div', { class: 'c-stamp tw' },
      sr(st.stamp + ' (직인)'),
      date && h('span', { 'aria-hidden': 'true' }, typed(date, hash(date))),
      who && h('span', { 'aria-hidden': 'true' }, typed(who, hash(who))),
      h('span', { class: `seal${seal.length > 2 ? ' s3' : ''}`, 'aria-hidden': 'true' }, ...seal.map(s => h('b', null, s)))));
  }
  if (extra) {
    const isNew = seenExtra !== extra.n;
    const ex = h('ol', { class: `c-rules c-extra${isNew ? ' new' : ''}` }, ruleLine(extra, st.redNote, extra.struck && !seenStruck.has(extra.n)));
    if (isNew) ex.prepend(h('li', { class: 'sr' }, '새로 생긴 줄:'));
    p.append(ex);
  }
  if (clipOpen) markClipSeen();
}
// 열린 수칙지에서 본 것으로 표시(다음 갱신 땐 다시 움직이지 않음)
let shownLines = [];
function markClipSeen() {
  for (const l of shownLines) seenLine.set(l.n, lineSig(l));
  E.paper.querySelectorAll('.c-line.struck').forEach(li => seenStruck.add(+li.dataset.n));
  const ex = E.paper.querySelector('.c-extra .c-line');
  if (ex) seenExtra = +ex.dataset.n;
}
// 열리는 중이면(종이가 올라오는 0.5초) 움직임을 그 뒤로 미룸
function clipDelay(on) { E.paper.classList.toggle('opening', !!on); }

// ── 근무일지 ──
// 빨간 이름은 색만으로 구분하지 않는다: 날짜(그날 그 사람이 마지막으로 쓴 날)를 옆에 같이 적고, 화면 읽기엔 '(빨간 글씨)'
const nameOf = n => (typeof n === 'string' ? { name: n, red: false, date: '' } : { name: n?.name ?? '', red: !!n?.red, date: n?.date ?? '' });
function nameItem(n) {
  const x = nameOf(n);
  return h('li', { class: x.red ? 'red' : null },
    h('span', { class: 'nm' }, x.name),
    x.date ? h('span', { class: 'd' }, x.date) : null,
    x.red ? sr(' (빨간 글씨)') : null);
}

// ── 게임오버 '일곱 줄': 수칙지 머리말 한 줄을 오려 낸 종이 조각. 글자 어긋남은 수칙지 머리말과 똑같이(같은 씨앗) ──
const SEVEN_UL = { at: 800, dur: 600 };   // 밑줄: 조각이 나타나고 0.8초 뒤, 0.6초 동안 그어짐
function sevenSlip() {
  const { quote, mark } = SEVEN_LINES;
  const pre = String(RULEBOOK.preface || '');
  const ink = h('span', { 'aria-hidden': 'true' }, typed(quote, hash(pre.startsWith(quote) ? pre : quote)));
  const at = [...quote.slice(0, Math.max(0, quote.indexOf(mark)))].length, n = [...mark].length;
  if (quote.includes(mark)) {   // typed()는 한 자에 노드 하나 → mark 자리 노드를 밑줄 span으로 감쌈
    const kids = [...ink.childNodes].slice(at, at + n), u = h('span', { class: 'o-mark' });
    kids[0].before(u); u.append(...kids);
  }
  return h('span', { class: 'o-seven tw', style: `--ul-at:${SEVEN_UL.at}ms;--ul-dur:${SEVEN_UL.dur}ms` },
    sr(`${quote} ('${mark}'에 빨간 펜 밑줄)`), ink);
}

// ── 게임오버 '빨간 펜'(2장, 가짜 5번을 따라 돌아봄): 수칙지 여백의 빨간 손글씨 메모를 오려 낸 조각.
//    처음엔 메모만, 한참 뒤(1.4초) 같은 펜으로 '나 아니다'에 밑줄이 그어짐. 설명하지 않음 ──
const REDPEN_UL = { at: 1400, dur: 700 };
function redpenSlip(rp) {
  const text = String(rp.text || ''), mark = String(rp.mark || '');
  const at = text.indexOf(mark);
  const ink = h('span', { class: 'o-pw', 'aria-hidden': 'true' });
  ink.innerHTML = ARROW;
  if (mark && at >= 0) ink.append(text.slice(0, at), h('span', { class: 'o-mark o-pmark' }, mark), text.slice(at + mark.length));
  else ink.append(text);
  return h('span', { class: 'o-redpen', style: `--ul-at:${REDPEN_UL.at}ms;--ul-dur:${REDPEN_UL.dur}ms` },
    sr(`수칙지 ${rp.line ? rp.line + '번 ' : ''}옆 빨간 펜 메모: ${text}${mark && at >= 0 ? ` ('${mark}'에 빨간 펜 밑줄)` : ''}`), ink);
}

// ── 자막 ──
// 대사 줄(.u-sub) 하나 + 소리 줄(.u-cap) 하나. 대사끼리는 우선순위: 전화·무전·방송 > 목소리.
// 낮은 줄은 높은 줄을 덮지 않고 기다렸다가, 높은 줄이 끝났을 때 자기 시간이 남아 있으면 남은 만큼만 나온다.
const PRI = { phone: 2, radio: 2, pa: 2, voice: 1 };
const SRC_TAG = { phone: '[전화]', radio: '[무전]', pa: '[방송]' };
let cur = null;           // 지금 보이는 대사 { pri, end, timer, resolve, … }
const pend = [];          // 기다리는 낮은 대사
let cap = null;           // 지금 보이는 소리 자막 { timer, resolve }
const autoDur = t => Math.max(1800, 1100 + [...t].length * 85);
const PUNCT = /[.,?!…·]/;

// 한 자씩 찍히는 시각(ms): 손님 150ms(문장부호 뒤 한 박 더), 무전 60~90ms
function typeSteps(text, kind) {
  const r = rng(hash(text)), ds = [];
  let t = 0;
  for (const ch of text) {
    ds.push(Math.round(t));
    if (kind === 'guest') t += 150 + (PUNCT.test(ch) ? 150 : 0);
    else t += 60 + r() * 30 + (PUNCT.test(ch) ? 70 : 0);
  }
  return { ds, total: Math.round(t) };
}
function fillSub(L) {
  const el = h('span', { class: 'ln' });   // 줄마다 배경판이 글에 맞게(box-decoration-break)
  E.sub.replaceChildren(el);
  const tag = SRC_TAG[L.src] || '';
  if (tag) el.append(h('span', { class: 'src' }, tag));
  if (L.where) el.append(h('span', { class: 'where' }, `(${L.where})`), ' ');
  const kind = L.speaker === 'guest' ? 'guest' : L.src === 'radio' ? 'radio' : null;
  if (!kind) { el.append(L.text); return 0; }
  // 글자는 처음부터 다 넣고(화면 읽기·줄바꿈이 흔들리지 않게) 보이는 시각만 늦춤. 멈춤 땐 CSS 애니메이션도 멈춤
  const { ds, total } = typeSteps(L.text, kind);
  const f = document.createDocumentFragment();
  [...L.text].forEach((ch, i) => f.append(h('span', { class: 'ch', style: `--d:${ds[i]}ms` }, ch)));
  el.append(f);
  return total;
}
function showDlg(L, dur) {
  const typedMs = fillSub(L);
  const hold = L.speaker === 'guest' ? 1300 : 1000;
  const d = typedMs ? Math.max(dur, typedMs + hold) : dur;
  E.sub.className = `u-sub src-${L.src}${L.speaker === 'guest' ? ' guest' : ''}${typedMs ? ' typed' : ''}`;
  void E.sub.offsetWidth;
  E.sub.classList.add('on');
  cur = L;
  L.timer = Number.isFinite(d) && d > 0 ? later(() => endDlg(L), d) : null;
}
function endDlg(L) {
  if (cur !== L) return;
  cur = null;
  E.sub.classList.remove('on');
  L.resolve();
  const t = gnow();
  let next = null;
  while (pend.length) { const p = pend.pop(); if (!next && p.end - t >= 600) next = p; else p.resolve(); }
  if (next) showDlg(next, next.end - t);
}
function clearDlg() {
  if (cur) { cancel(cur.timer); const r = cur.resolve; cur = null; r(); }
  while (pend.length) pend.pop().resolve();
  E.sub.classList.remove('on');
}
function showCap(t, { ms, where, dir } = {}) {
  const dur = ms ?? autoDur(t);
  if (!S.subs) return pwait(Number.isFinite(dur) ? dur : 0);
  if (cap) { cancel(cap.timer); cap.resolve(); cap = null; }
  const body = String(t).replace(/^\((.*)\)$/, '$1');
  const ln = h('span', { class: 'ln' });
  E.cap.replaceChildren(ln);
  const d = +dir || 0;
  if (d < 0) ln.insertAdjacentHTML('beforeend', DIR(-1));
  ln.append(`(${where ? where + ' ' : ''}${body})`);
  if (d > 0) ln.insertAdjacentHTML('beforeend', DIR(1));
  E.cap.classList.remove('on'); void E.cap.offsetWidth; E.cap.classList.add('on');
  return new Promise(res => {
    const me = { resolve: res, timer: null };
    cap = me;
    if (Number.isFinite(dur) && dur > 0) me.timer = later(() => { if (cap === me) { cap = null; E.cap.classList.remove('on'); } res(); }, dur);
  });
}
function hideCap() { if (cap) { cancel(cap.timer); const r = cap.resolve; cap = null; r(); } E.cap.classList.remove('on'); }

// ── 캡처 모드(?capture): HUD 끄고 화면을 1920×1080 장치 픽셀(480×270의 정수 배)로 ──
function fitCapture() {
  const scr = document.getElementById('screen');
  if (!scr) return;
  const dpr = window.devicePixelRatio || 1;
  let k = 4; // 480×4 = 1920
  while (k > 1 && (480 * k / dpr > innerWidth + 0.5 || 270 * k / dpr > innerHeight + 0.5)) k--;
  scr.style.setProperty('--cap-w', (480 * k / dpr) + 'px');
  scr.style.setProperty('--cap-h', (270 * k / dpr) + 'px');
  scr.dataset.capture = `${480 * k}x${270 * k}`;
}

// 장 제목 카드를 끝냄(남은 타이머 취소, 기다리던 Promise는 resolve). 검은 판(.u-card.on)은 그대로 — 부른 쪽이 정함
function endChapterCard() {
  cancel(T.card3);
  if (E.chap) E.chap.classList.remove('in', 'sub');
  if (E.card) E.card.classList.remove('chap');
  if (T.chapRes) { const r = T.chapRes; T.chapRes = null; r(); }
}

// ── 장 문구: 시작 화면 머리말·소개·시작 단추, 게임오버 근무일지 머리 ──
// 페이지(index.html)의 장마다 다른 글은 data-ch="1"·"2"·"hunt"로 나란히 두고, 지금 장(모드)의 것만 보이게(머리 소개·노선 표시·조작법 줄·소개 카드).
// 자바스크립트 전에는 1장 것이 보임. 2장에 없는 것(CCTV 키)은 data-ch="1"만 달아 2장에서 숨김. <html data-chapter>도 둠('1'·'2'·'hunt')
function applyPage() {
  if (typeof document === 'undefined') return;
  const key = pageKey();
  document.querySelectorAll('[data-ch]').forEach(el => {
    if (root && root.contains(el)) return;
    const show = String(el.dataset.ch).split(/[\s,]+/).includes(key);
    if (el.hidden === show) el.hidden = !show;
  });
  document.documentElement.dataset.chapter = key;
}
function applyCopy() {
  applyPage();
  if (!root) return;
  const c = copy();
  E.tKick.textContent = c.kick; E.tLead.replaceChildren(withNums(c.lead)); E.start.textContent = c.start;
  E.oHead.textContent = c.overHead; E.oH2.textContent = `${c.overBook} — ${c.overHead}`;
  E.pRestart.textContent = c.restart; E.pRestartYes.textContent = c.restart; E.pRestartQ.textContent = c.restartQ;
  // 오버레이 안 모드별 글(시작 화면 부제·콘텐츠 안내, 멈춤 메뉴 조작 줄): data-mode="story"|"hunt escape"|"escape" (빈칸으로 여럿)
  root.querySelectorAll('[data-mode]').forEach(el => { const show = el.dataset.mode.split(/\s+/).includes(MODE); if (el.hidden === show) el.hidden = !show; });
  root.classList.toggle('hunt', huntish());          // hunt 화면(escape도)
  root.classList.toggle('escape', MODE === 'escape');
  // 키 바꾸기: 행동 이름은 모드 말투로, 숨 참기·던지기 줄은 hunt에서만
  root.querySelectorAll('[data-kname]').forEach(el => { el.textContent = keyName(el.dataset.kname); });
  root.querySelectorAll('[data-kact]').forEach(el => { const show = huntish() || !HUNT_ONLY.includes(el.dataset.kact); if (el.hidden === show) el.hidden = !show; });
  syncKeys();
}
// 아래에서 올라오는 종이(수칙지·근무일지·쪽지) 중 하나라도 열려 있으면 has-sheet(자막이 위로, 가운데 점·E 안내 숨김)
const sheetSync = () => root && root.classList.toggle('has-sheet', clipOpen || journalOpen || NT.open);

// ── 이어하기: 진행 저장은 게임이 하고, UI는 localStorage[PKEY]를 읽기만 한다(ui.setProgress로 덮어쓸 수 있음).
//    { chapter: 2 이상 } 이고 ui.onContinue(fn)이 등록돼 있을 때만 시작 화면에 "이어하기 — 2장 회송" ──
function readProgress() {
  if (progOver !== undefined) return progOver;
  try { const j = JSON.parse(localStorage.getItem(PKEY) || 'null'); return j && typeof j === 'object' ? j : null; } catch (e) { return null; }
}
const progChapter = p => (p && Number.isInteger(+p.chapter) ? +p.chapter : 0);
const continueOK = () => { const n = progChapter(readProgress()); return !huntish() && !!H.cont && n >= 2 && !!CH_NAMES[n]; };
function syncContinue() {
  if (!root) return;
  const p = readProgress(), ok = continueOK();
  E.cont.hidden = !ok;
  if (ok) { const n = progChapter(p); E.cont.textContent = `이어하기 — ${n}장 ${typeof p.title === 'string' && p.title ? p.title : CH_NAMES[n]}`; }
  E.cont.classList.toggle('main', ok);    // 저장이 있으면 이어하기가 첫 단추, 시작 단추는 '처음부터'로 둘째
  E.start.classList.toggle('main', !ok);
  E.start.textContent = ok ? '처음부터' : copy().start;
}

// ── 휴대폰(2장): 손에 든 폴더폰. show = 잠금 화면 → 2.8초 뒤 문자 화면(조작 없음, E로 닫음은 게임이 hide).
//    read = 문자 화면에서 마지막 줄의 '1'이 ms의 40%에 툭 꺼짐 → 1초 뒤 화면 아래 'E 닫기' → hide()로 닫을 때까지 남음 ──
// open = 들고 있음(E로 닫을 수 있음: show든 read든), reading = read()가 닫히기를 기다리는 중, gone = 이번 read에서 '1'이 꺼졌음
const PH = { data: null, open: false, reading: false, gone: false, closeQ: false, isRead: false, time: undefined, prevFocus: null, res: null, t: {} };
const PH_AUTO = 2800;
const PH_READ = { ms: 4500, off: 0.4, hint: 1000, early: 700 };   // '1'이 꺼지는 때(ms의 비율), 그 뒤 닫기 안내, 일찍 누른 E를 미루는 틈
function phoneTimers() {
  for (const k of Object.keys(PH.t)) { cancel(PH.t[k]); delete PH.t[k]; }
  PH.closeQ = false;
  if (E.phClose) E.phClose.classList.remove('on');
  if (PH.res) { const r = PH.res; PH.res = null; r(); }
}
// read 중 '1'이 툭 꺼짐(전환 없음). 그 전에 hide()가 왔으면 꺼지는 걸 보여 주고 조금 뒤 닫음
function phoneGone() {
  PH.isRead = true; PH.gone = true;
  E.phone.classList.add('read');
  E.phone.querySelectorAll('.ph-m.unread .sr').forEach(s => { s.textContent = ''; });
  E.say.textContent = ''; E.say.textContent = '마지막 문자 옆의 1이 사라졌습니다.';
  if (PH.closeQ) { PH.t.close = later(() => ui.phone.hide(true), PH_READ.early); return; }
  PH.t.hint = later(() => { if (PH.reading) E.phClose.classList.add('on'); }, PH_READ.hint);
}
function phoneFill(time) {
  const d = PH.data || {}, lock = d.lock || {}, th = d.thread || {};
  const t = time || lock.time || '';
  E.phTime.textContent = t; E.phClk.textContent = t; E.phDate.textContent = lock.date || '';
  E.phone.querySelectorAll('.ph-bt b').forEach(b => { b.textContent = lock.battery || ''; });
  E.phone.querySelectorAll('.ph-bt').forEach(b => b.setAttribute('aria-label', `배터리 ${lock.battery || ''}`));
  E.phTo.textContent = th.to || '';
  E.phCnt.textContent = th.count != null ? String(th.count) : '';
  E.phHead.setAttribute('aria-label', `${th.to || ''}에게 보낸 메시지${th.count != null ? ` ${th.count}개` : ''}`);
  const rows = Array.isArray(th.rows) ? th.rows : [];
  const shown = rows.filter(r => !r.gap).length;
  E.phMsgs.replaceChildren(...rows.flatMap(r => (r.gap
    ? [h('li', { class: 'ph-gap' }, h('span', { 'aria-hidden': 'true' }, '…'), th.count > shown ? sr(`(같은 줄 ${th.count - shown}개 생략)`) : null)]
    : [h('li', { class: 'ph-d' }, r.date || ''),
       h('li', { class: `ph-m${r.unread && !PH.isRead ? ' unread' : ''}` },
         r.unread && !PH.isRead ? h('span', { class: 'ph-1', 'aria-hidden': 'true' }, '1') : null,
         h('span', { class: 'ph-b' }, r.text || ''),
         r.unread && !PH.isRead ? sr(' (읽지 않음)') : null)])));
  E.phone.classList.remove('read');
}
function phoneScreen(which, redraw) {
  if (redraw && E.phone.dataset.screen !== which) { E.phLcd.classList.remove('redraw'); void E.phLcd.offsetWidth; E.phLcd.classList.add('redraw'); }
  E.phone.dataset.screen = which;
}
function phoneOn(on, modal) {
  inerted = inerted.filter(x => x !== E.phone);
  E.phone.inert = !on;
  E.phone.classList.toggle('on', !!on);
  E.phone.setAttribute('aria-hidden', on ? 'false' : 'true');
  if (on && modal) E.phone.setAttribute('aria-modal', 'true'); else E.phone.removeAttribute('aria-modal');
  root.classList.toggle('has-phone', !!on);
  phoneModal = !!(on && modal);
  updateModal();
}
// 휴대폰을 듦: 대화상자(나머지 inert, 포커스를 안으로). reading = read() 중(옆 'E 닫기'는 숨기고 '1'이 꺼진 뒤 화면 아래에)
function phoneUp(reading) {
  if (!PH.open) PH.prevFocus = document.activeElement;
  PH.open = true; PH.reading = !!reading;
  if (!reading) { PH.gone = false; E.phone.classList.remove('reading'); }
  phoneOn(true, true);
  requestAnimationFrame(() => { if (PH.open && !E.phone.contains(document.activeElement)) try { E.phone.focus({ preventScroll: true }); } catch (e) { /* */ } });
}

// ── 「막차 이후」(hunt) 상태 ──
const IT = { on: false, have: {} };                         // 셔터 제어반 체크 메모
const NT = { open: false };                                 // 주운 종이 읽기
const PA = { open: false, choices: [], onPick: null, at: -1e9 };   // 방송 패널
const VIS = { hand: null, hide: null, side: 'left', breath: false, hint: false };
const BHINT_KEY = 'unclaimed.hunt.breathHint';              // '숨 참는 중' 안내를 한 번이라도 봤음(기기에 저장)
const HV_TM = {   // 근무일지(ms): 종이 → 이번 줄이 써짐 → 빨간 펜이 그음 → 바를 정 한 획 → 이유 줄 → 다시 근무
  slow: { page: 900, wr: 1000, wd: 1100, st: 2250, sd: 550, tl: 2850, td: 350, why: 3000, ready: 3500 },
  quick: { page: 250, wr: 250, wd: 450, st: 750, sd: 350, tl: 1100, td: 250, why: 1150, ready: 1450 },
};
const HV_MAX = 8;   // 근무일지 한 장에 보이는 줄(넘으면 맨 위에 '앞장에 n줄')
const GOT_NAMES = Object.fromEntries(ITEMS);
// 이번 판에 챙긴 것: '퓨즈 1/3' 같은 글, 배열(['fuse']), 객체({ fuse: true }), 숫자(1) 모두 받음. 아무것도 없으면 '빈손'
function gotText(g) {
  if (typeof g === 'string') return g.trim() || '빈손';
  let ks = [];
  if (Array.isArray(g)) ks = g;
  else if (g && typeof g === 'object') ks = ITEMS.map(([k]) => k).filter(k => g[k]);
  else if (Number.isFinite(+g) && g !== null && g !== '') return +g > 0 ? `${Math.min(3, Math.floor(+g))}/3` : '빈손';
  if (!ks.length) return '빈손';
  return `${ks.map(k => GOT_NAMES[k] || k).join(', ')} ${ks.length}/3`;   // 손글씨 글꼴에 가운뎃점이 없어 쉼표
}
// 바를 정(正) 다섯 획: 빨간 펜으로 근무일지 오른쪽 위 여백에 죽은 횟수를 셈
const TALLY = ['M1.5 1.7 10.6 1.2', 'M6 1.7 6.2 10.5', 'M6.3 5.9 9.7 5.6', 'M2.7 5.3 2.5 10.6', 'M.8 10.9 11.3 10.4'];
function tallySVG(svg, n) {
  const groups = Math.min(8, Math.ceil(n / 5)), cnt = Math.min(n, groups * 5);
  const w = Math.max(1, groups) * 14 - 2;
  svg.setAttribute('viewBox', `-1 -1 ${w + 2} 14`);
  svg.style.setProperty('--tg', Math.max(1, groups));
  let p = '';
  for (let i = 0; i < cnt; i++) {
    const gx = Math.floor(i / 5) * 14, j = (hash('t' + i) % 5 - 2) * 0.18;
    const d = TALLY[i % 5].replace(/(-?[\d.]+) (-?[\d.]+)/g, (m, a, b) => `${(+a + gx + j).toFixed(2)} ${(+b - j).toFixed(2)}`);
    p += `<path pathLength="1" d="${d.replace(/^M([^ ]+ [^ ]+) /, 'M$1 L')}"${i === cnt - 1 ? ' class="new"' : ''}/>`;
  }
  svg.innerHTML = p;
}
function hoverReady() {
  clearTimeout(T.hover); clearTimeout(T.hoverWhy);
  E.hover.classList.add('why', 'ready');
  const b = E.hover.querySelector('.hv-act .u-btn');
  try { b.focus({ preventScroll: true }); } catch (e) { /* */ }
}
// 다 써지기 전에 R(또는 종이 클릭): 남은 연출을 끝으로 건너뛰고 0.2초 뒤 '다시 근무'
function hoverSkip() {
  if (!isOn('hover') || E.hover.classList.contains('ready')) return;
  clearTimeout(T.hover); clearTimeout(T.hoverWhy);
  for (const a of E.hover.getAnimations({ subtree: true })) { try { a.finish(); } catch (e) { /* */ } }
  E.hover.classList.add('why');
  T.hover = setTimeout(hoverReady, 200);
}
function paPick(i) {
  const c = PA.choices[i];
  if (!PA.open || !c) return;
  const btns = [...E.paBtns.querySelectorAll('.pa-b')], b = btns[i];
  if (c.disabled) { if (b) { b.classList.remove('nudge'); void b.offsetWidth; b.classList.add('nudge'); } return; }
  const now = performance.now();
  if (now - PA.at < 350) return;   // 한 번 누른 게 두 번 들어가지 않게
  PA.at = now;
  btns.forEach(x => x.classList.toggle('picked', x === b));
  E.pa.classList.remove('lamp'); void E.pa.offsetWidth; E.pa.classList.add('lamp');
  E.say.textContent = ''; E.say.textContent = `${c.label} 스피커로 방송합니다.`;
  try { PA.onPick && PA.onPick(c.id); } catch (e) { console.error(e); }
}
function paClose() {
  PA.open = false;
  if (!E.pa) return;
  if (E.pa.contains(document.activeElement)) document.activeElement.blur();
  E.pa.classList.remove('on', 'lamp'); E.pa.inert = true; E.pa.setAttribute('aria-hidden', 'true');
  root.classList.remove('has-pa');
}
// 쪽지가 종이보다 길면 글씨를 조금씩 줄임(0.7배까지)
function fitNote() {
  const p = E.notePaper;
  p.style.setProperty('--nf', '1');
  for (let s = 1; s > 0.7 && p.scrollHeight > p.clientHeight + 1; s -= 0.06) p.style.setProperty('--nf', (s - 0.06).toFixed(2));
}
// '숨 참는 중' 안내: 이 기기에서 처음 숨을 참을 때 한 번만(2.8초)
function breathHint() {
  VIS.hint = true;
  let seen = false;
  try { seen = localStorage.getItem(BHINT_KEY) === '1'; localStorage.setItem(BHINT_KEY, '1'); } catch (e) { /* 저장소를 못 쓰면 이번 판에 한 번 */ }
  if (seen) return;
  E.bhint.classList.add('on');
  clearTimeout(T.bhint);
  T.bhint = setTimeout(() => E.bhint.classList.remove('on'), 2800);
}
// 버틴 시간: 초(숫자)면 m:ss(한 시간 넘으면 h:mm:ss), 글이면 그대로
const fmtTime = t => {
  if (typeof t === 'number' && Number.isFinite(t)) {
    const s = Math.max(0, Math.round(t)), p2 = v => String(v).padStart(2, '0');
    return s >= 3600 ? `${Math.floor(s / 3600)}:${p2(Math.floor(s / 60) % 60)}:${p2(s % 60)}` : `${Math.floor(s / 60)}:${p2(s % 60)}`;
  }
  return String(t ?? '');
};
// n/전체: 숫자, { n, of } 모두 받음. 없으면 null(그 줄을 안 씀)
const fracOf = (v, of) => {
  if (v == null || v === false) return null;
  if (typeof v === 'object') return [Math.max(0, Math.floor(+(v.n ?? v.got ?? 0) || 0)), Math.floor(+(v.of ?? v.total ?? of) || of)];
  return [Math.max(0, Math.floor(+v || 0)), of];
};

// ── 방탈출판(escape, docs/ESCAPE.md §5): 숫자판 · 장소 표지 ──
// 숫자판: 열쇠함('keybox' — 낡은 쇠 열쇠함 판, 초록 액정) / 공사 리프트('hoist' — 먼지 앉은 노란 제어반, 호박색 숫자).
// 열린 동안 게임은 계속됨(대화상자 아님). 숫자·Backspace·Enter·Esc·E는 UI가 받아 삼킴(CCTV 채널·상호작용·멈춤으로 새지 않게)
const KP = { open: false, n: 4, code: '', style: 'keybox', onEnter: null, onClose: null, onPress: null, busy: false };
const KP_BAD_MS = 560;     // 틀림: 흔들림·빨간 번쩍 뒤 숫자가 지워지는 때
const KP_WAIT_MS = 3000;   // 확인을 누르고 game이 feedback을 안 주면 이만큼 뒤 다시 누를 수 있게
function kpRender() {
  const n = KP.n, c = KP.code;
  E.kpCells.replaceChildren(...Array.from({ length: n }, (_, i) => h('i', { class: i < c.length ? 'set' : i === c.length && !KP.busy ? 'cur' : null }, h('b', null, '8'), h('span', null, c[i] ?? ''))));
  E.kpSr.textContent = c.length ? `${c.length}자리: ${[...c].join(' ')}` : `${n}자리 숫자를 누르세요`;
}
function kpBtn(k) {
  const b = E.kp.querySelector(`.kp-b[data-kp="${k}"]`);
  if (!b) return;
  b.classList.remove('down'); void b.offsetWidth; b.classList.add('down');
  clearTimeout(b._up); b._up = setTimeout(() => b.classList.remove('down'), 140);
}
const kpNudge = () => { E.kpDisp.classList.remove('nudge'); void E.kpDisp.offsetWidth; E.kpDisp.classList.add('nudge'); };
function kpPress(k) {
  if (!KP.open) return;
  kpBtn(k);
  if (KP.busy) return;
  if (/^\d$/.test(k)) { if (KP.code.length >= KP.n) { kpNudge(); return; } KP.code += k; }
  else if (k === 'del') { if (!KP.code) return; KP.code = KP.code.slice(0, -1); }
  else if (k === 'ok') {
    if (KP.code.length < KP.n) { kpNudge(); return; }   // 자리가 덜 찼으면 확인 안 됨
    const code = KP.code;
    KP.busy = true; E.kp.classList.add('busy');
    clearTimeout(T.kpBusy);
    T.kpBusy = setTimeout(() => { KP.busy = false; E.kp.classList.remove('busy'); kpRender(); }, KP_WAIT_MS);
    kpRender();
    try { KP.onEnter && KP.onEnter(code); } catch (e) { console.error(e); }
    return;
  } else return;
  kpRender();
  try { KP.onPress && KP.onPress(k); } catch (e) { console.error(e); }
}
// game의 판정: 'bad' = 흔들림 + 빨간 번쩍 + 숫자 지움, 'ok' = 초록 불(닫기는 game이)
function kpFeedback(f) {
  if (!KP.open) return;
  clearTimeout(T.kpBusy); clearTimeout(T.kpBad);
  E.kp.classList.remove('bad', 'ok'); void E.kp.offsetWidth;
  E.say.textContent = '';
  if (f === 'ok') { KP.busy = true; E.kp.classList.add('ok', 'busy'); kpRender(); E.say.textContent = '맞았습니다.'; return; }
  if (f !== 'bad') { KP.busy = false; E.kp.classList.remove('busy'); kpRender(); return; }
  KP.busy = true; E.kp.classList.add('bad', 'busy'); kpRender();
  E.say.textContent = '틀렸습니다.';
  T.kpBad = setTimeout(() => { KP.code = ''; KP.busy = false; E.kp.classList.remove('bad', 'busy'); kpRender(); }, KP_BAD_MS);
}
// user = Esc·E로 닫음 → onClose(). game이 keypad({ open: false })로 닫을 때는 부르지 않음
function kpClose(user) {
  if (!KP.open) return;
  KP.open = false; KP.busy = false;
  clearTimeout(T.kpBusy); clearTimeout(T.kpBad);
  if (E.kp.contains(document.activeElement)) document.activeElement.blur();
  E.kp.classList.remove('on', 'bad', 'ok', 'busy'); E.kp.inert = true; E.kp.setAttribute('aria-hidden', 'true');
  root.classList.remove('has-kp');
  const fn = KP.onClose;
  if (user && fn) { try { fn(); } catch (e) { console.error(e); } }
}
// 숫자판이 받는 키: 숫자(위 줄·숫자판), Backspace·Delete, Enter, Esc·E(닫기). 받으면 true(삼킴)
function kpKey(e, esc) {
  const d = /^(?:Digit|Numpad)(\d)$/.exec(e.code);
  const del = e.code === 'Backspace' || e.code === 'Delete', ent = e.code === 'Enter' || e.code === 'NumpadEnter';
  const use = (KEYMAP.use || []).includes(e.code);
  if (!d && !del && !ent && !esc && !use) return false;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat && !del) return true;   // 숫자판을 연 그 E를 누르고 있어도 닫히지 않게. 지우기만 길게 누르면 계속
  if (d) kpPress(d[1]); else if (del) kpPress('del'); else if (ent) kpPress('ok'); else kpClose(true);
  return true;
}

// ── 공개 API ──
export const ui = {
  /** 추가(장 나누기): 장 데이터 { CCTV, RULEBOOK, SEVEN_LINES, REDPEN_OVER, ENDCARD, PROGRESS_KEY } — 채널 안내·수칙지 기본값·
   *  게임오버 '일곱 줄'·'빨간 펜'·끝 카드 제목·이어하기 저장 키가 이걸 씀. 빠진 이름은 그대로 둠.
   *  meta = { n } 장 번호 → 시작 화면 머리말·소개·시작 단추, 끝 카드 맨 아래 줄, 게임오버 근무일지 머리, "n+1장으로",
   *  멈춤 메뉴 '처음부터'(2장: '이 장 처음부터'와 그 확인 문구), 페이지의 data-ch 글(머리 소개·노선 표시·CCTV 키·소개 카드).
   *  n이 없으면 데이터 모양으로 짐작(PHONE·TRAIN이 있으면 2장, 그 밖에 수칙지·끝 카드가 있으면 1장) */
  useChapter(d = {}, meta = {}) {
    d = d || {}; meta = meta || {};
    if (d.CCTV) CCTV = d.CCTV;
    if (d.RULEBOOK) { RULEBOOK = d.RULEBOOK; seedLines(); }
    if (d.SEVEN_LINES) SEVEN_LINES = d.SEVEN_LINES;
    if (d.REDPEN_OVER) REDPEN_OVER = d.REDPEN_OVER;
    if (d.ENDCARD) ENDCARD_TITLE = d.ENDCARD.title || null;
    if (typeof d.PROGRESS_KEY === 'string' && d.PROGRESS_KEY) PKEY = d.PROGRESS_KEY;
    // 장 번호: meta.n(game은 chapter.id를 넘김 — 「막차 이후」는 'hunt', 방탈출판은 'escape'). 없으면 데이터 모양으로 짐작하되, hunt·escape 중엔 그대로(수칙지만 갈아 끼우는 부름 등)
    const id = meta.n ?? meta.id ?? meta.mode ?? d.CHAPTER ?? d.MODE;
    if (HUNTISH.has(id)) MODE = id;
    else if (id != null && id !== '') { const n = +id; if (COPY[n]) { CHN = n; MODE = 'story'; } }
    else if (!huntish()) { const n = d.PHONE && d.TRAIN ? 2 : d.RULEBOOK || d.ENDCARD ? 1 : CHN; if (COPY[n]) CHN = n; }
    applyCopy(); syncContinue();
    return ui;
  },
  /** 추가(막차 이후): 모드만 바꿈. 'hunt' = 「막차 이후」(시작 화면 부제·전제 한 줄·콘텐츠 안내·조작법 줄·키 설정 이름),
   *  'escape' = 방탈출판(hunt 화면 그대로, 전제 한 줄 '잘못 건드리지 마세요. 그것이 깹니다.'·갑툭튀 안내·페이지 소개만 다름),
   *  'story' = 이야기 장(마지막 useChapter의 장 번호, 기본 1장 — 예전 그대로). 데이터는 그대로 둠.
   *  main.js가 로딩 문구 전에 부르면 페이지 글이 처음부터 맞게 나옴 */
  useMode(mode) {
    MODE = HUNTISH.has(mode) ? mode : 'story';
    applyCopy(); syncContinue();
    return ui;
  },
  /** 지금 모드 'story' | 'hunt' | 'escape' */
  mode: () => MODE,
  /** index.html의 #overlay(없으면 #screen 안에 만듦)에 오버레이를 만들고 페이지 설정 입력을 연결 */
  init() {
    if (root) return ui;
    root = document.getElementById('overlay');
    if (!root) {
      const scr = document.getElementById('screen') || document.body;
      root = h('div', { id: 'overlay' });
      scr.append(root);
    }
    root.innerHTML = OVERLAY_HTML;
    const q = s => root.querySelector(s);
    E = {
      dot: q('.u-dot'), obj: q('.u-objective'), objT: q('.u-objective span'), clock: q('.u-clock'), toast: q('.u-toast'),
      radio: q('.u-radio'), flash: q('.u-flash'), cctv: q('.u-cctv'), ccCh: q('.cc-ch b'), ccLabel: q('.cc-ch span'), ccDate: q('.cc-dt span'), ccTime: q('.cc-dt time'), ccKeys: q('.cc-keys'),
      clip: q('.u-clip'), paper: q('.u-clip .c-paper'), journal: q('.u-journal'), jL: q('.j-left'), jR: q('.j-right'),
      peek: q('.u-peek'), peekPaper: q('.u-peek .c-paper'), say: q('.u-say'),
      prompt: q('.u-prompt'), hold: q('.u-hold'), black: q('.u-black'), wait: q('.u-wait'), sub: q('.u-sub'), cap: q('.u-cap'),
      card: q('.u-card'), cardP: q('.u-card p'), skip: q('.u-skip'),
      over: q('.u-over'), oNames: q('.o-names'), oWhy: q('.o-why'),
      end: q('.u-end'), endTime: q('.u-end h2 .e-time'), endName: q('.u-end .e-name'), endS: q('.e-s'),
      endRows: q('.u-end .e-rows'), hook: q('.u-end .e-hook'), hookTime: q('.e-hook .e-time'), hookTxt: q('.e-hook .e-txt'), hookPen: q('.e-hook .e-pw'), hookSr: q('.e-hook .e-hsr'),
      load: q('.u-load'), loadP: q('.u-load p'),
      pset: q('.p-set'), pauseHost: q('.p-sethost'), setHost: q('.u-set .s-host'), confirm: q('.p-confirm'), pauseMain: q('.p-main'),
      // 장마다 바뀌는 글
      tKick: q('.t-kick'), tLead: q('.t-lead'), start: q('.u-title [data-act=start]'), cont: q('.u-title [data-act=continue]'),
      oHead: q('.o-head'), oH2: q('#u-over-h'), endHead: q('#u-end-hd'), endLbl: q('.u-end .e-lbl'),
      pRestart: q('.u-pause [data-act=restart]'), pRestartYes: q('.u-pause [data-act=restartYes]'), pRestartQ: q('#p-cq'),
      next: q('.u-end [data-act=next]'), again: q('.u-end [data-act=again]'), endPen: q('.e-hook .e-pen'),
      chap: q('.u-chap'), chN: q('.u-chap .ch-n'), chT: q('.u-chap .ch-t'), chS: q('.u-chap .ch-s'),
      // 휴대폰
      phone: q('.u-phone'), phLcd: q('.ph-lcd'), phPhoto: q('.ph-photo'), phTime: q('.ph-time'), phDate: q('.ph-date'), phClk: q('.ph-clk'),
      phHead: q('.ph-head'), phTo: q('.ph-to'), phCnt: q('.ph-cnt'), phMsgs: q('.ph-msgs'), phClose: q('.u-phclose'),
      // 「막차 이후」
      vision: q('.u-vision'), hide: q('.u-hide'), hideCv: q('.u-hide canvas'), stam: q('.u-stam'), breath: q('.u-breath'), bhint: q('.u-bhint'),
      items: q('.u-items'), itSr: q('.u-items .it-sr'), hand: q('.u-hand'),
      note: q('.u-note'), notePaper: q('.u-note .n-paper'),
      pa: q('.u-pa'), paBtns: q('.pa-btns'), paInfo: q('.pa-info'), paKeys: q('.pa-keys'),
      hover: q('.u-hover'), hvCol3: q('.hv-cols span:last-child'), hvRows: q('.hv-rows'), hvWhy: q('.hv-why'), hvTally: q('.hv-tally'), hvS: q('.hv-s'),
      hend: q('.u-hend'), heRows: q('.he-rows'),
      tSub: q('.t-sub'),
      // 방탈출판
      kp: q('.u-kp'), kpH: q('.u-kp .kp-plate'), kpDisp: q('.u-kp .kp-disp'), kpCells: q('.u-kp .kp-cells'), kpSr: q('.u-kp .kp-sr'), kpHint: q('.u-kp .kp-hint'),
      room: q('.u-room'), roomT: q('.u-room .rm-t'),
    };
    try { drawPhoto(E.phPhoto); } catch (e) { /* 캔버스를 못 쓰면 사진 없이 */ }
    E.phone.dataset.screen = 'lock';
    if (!seenLine.size) seedLines();
    E.panels = { title: q('.u-title'), set: q('.u-set'), pause: q('.u-pause'), over: E.over, end: E.end, hover: E.hover, hend: E.hend };
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-act], [data-bind]');
      if (!b) { if (isOn('hover') && E.hover.contains(e.target)) hoverSkip(); return; }   // 근무일지가 다 써지기 전 클릭 = 끝까지 보기
      if (b.dataset.bind) act('bind', b); else act(b.dataset.act, b);
    });
    // 체크 메모 높이만큼 할 일 포스트잇을 아래로(둘이 겹치지 않게)
    const itemsH = () => root.style.setProperty('--items-h', E.items.offsetHeight + 'px');
    if (typeof ResizeObserver === 'function') new ResizeObserver(itemsH).observe(E.items);
    E.itemsH = itemsH;
    addEventListener('keydown', onKey, true);
    try {
      if (matchMedia('(hover: none) and (pointer: coarse)').matches) document.documentElement.classList.add('touch');
    } catch (e) { /* */ }
    // 페이지 아래 설정: 같은 틀로 채움(키 바꾸기는 게임 화면 안에서만)
    document.querySelectorAll('[data-u-settings]').forEach(el => { if (!el.querySelector('[data-setting]')) el.innerHTML = settingsControls('pg', false); });
    bindSettings(document);
    syncSettings();
    syncKeys();
    applyCopy(); syncContinue();
    // 캡처 모드
    capturing = /(?:^|[?&])capture(?:[=&]|$)/.test(location.search);
    if (capturing) {
      document.documentElement.classList.add('capture');
      root.classList.add('capture');
      fitCapture();
      addEventListener('resize', fitCapture);
    }
    return ui;
  },

  /** 시작 화면. onStart는 '근무 시작' 클릭(사용자 제스처) 안에서 불림. ui.title(false) = 닫기 */
  title(onStart) {
    ensure();
    if (onStart === false || onStart === null) { panel('title', false); if (isOn('set')) { mountSettings('pause'); panel('set', false); } return; }
    H.start = onStart;
    E.load.classList.remove('on'); root.classList.remove('loading');
    syncContinue();
    panel('title', true);
  },
  /** 추가(2장): 시작 화면 "이어하기 — 2장 회송". fn(progress)은 그 단추 클릭(사용자 제스처) 안에서 불림.
   *  단추는 진행 저장(localStorage[PROGRESS_KEY], 또는 setProgress로 알려 준 것)이 { chapter: 2 이상 }이고 fn이 있을 때만 보임. null = 해제 */
  onContinue(fn) {
    ensure();
    H.cont = typeof fn === 'function' ? fn : null;
    syncContinue();
    return ui;
  },
  /** 추가(2장): 이어하기 진행을 게임이 직접 알려 줌. 객체 = 그 진행, null = 없음(단추 숨김), undefined = 다시 localStorage를 읽음 */
  setProgress(p) {
    ensure();
    progOver = p === undefined ? undefined : p && typeof p === 'object' ? { ...p } : null;
    syncContinue();
    return ui;
  },

  /** 자막. text, { speaker, src:'voice'|'radio'|'phone'|'pa'|'sound', ms, where, dir }. ms 생략 시 글자 수로. 끝나면(또는 밀려서 버려지면) resolve.
   *  우선순위 radio·phone·pa > voice. 머리 [전화]·[무전]·[방송](pa = 2장 열차 안내방송). sound는 다른 줄(.u-cap), 설정 subs가 꺼져 있으면 안 보임.
   *  speaker 'guest' = 한 자에 150ms, 자간 넓은 레이저 글씨, 페이드 없이 사라짐. src 'radio' = 한 자에 60~90ms.
   *  text가 없으면 대사·소리 자막을 모두 치움 */
  subtitle(text, o = {}) {
    ensure();
    const { speaker, src = 'voice', ms, where, dir } = o || {};
    if (!text) { clearDlg(); hideCap(); return Promise.resolve(); }
    const t = String(text);
    if (src === 'sound') return showCap(t, { ms, where, dir });
    const pri = PRI[src] ?? 1;
    const dur = ms ?? autoDur(t);
    return new Promise(res => {
      const L = { text: t, src: PRI[src] ? src : 'voice', speaker, where, pri, resolve: res, timer: null, end: 0 };
      if (cur && cur.pri > pri) { L.end = gnow() + dur; pend.push(L); return; }
      if (cur) { const old = cur; cancel(old.timer); cur = null; old.resolve(); }
      showDlg(L, dur);
    });
  },

  /** 상호작용 안내. '문 열기' → [E] 문 열기, 'Q 수칙지'처럼 앞에 키를 쓰면 그 키. {key, text}도 됨. null = 숨김 */
  prompt(label) {
    ensure();
    // 가운데 점도 같이: 대상이 잡히면 픽셀 고리
    E.dot.classList.toggle('aim', !!label);
    if (!label) { lastPrompt = promptText = ''; E.prompt.classList.remove('on'); ui.hold(0); return; }
    let key = K('use'), text = label;
    if (typeof label === 'object') { key = label.key ? remapKey(label.key) : K('use'); text = label.text || ''; }
    else {
      const m = /^(Esc|Shift|Space|Enter|Tab|[A-Z0-9])\s+(.+)$/i.exec(String(label).trim());
      if (m) { key = m[1].length === 1 ? remapKey(m[1].toUpperCase()) : m[1]; text = m[2]; }
    }
    const sig = key + '|' + text;
    if (sig !== lastPrompt) { lastPrompt = sig; E.prompt.replaceChildren(h('kbd', null, key), remapParen(text)); }
    E.prompt.classList.add('on');
    promptText = plain(text);
    if (promptText === toastText && E.toast.classList.contains('on')) ui.toast(null);   // 같은 말이 위에도 떠 있으면 하나만
  },
  /** 꾹 누르기 진행 막대 0..1 (0이나 null이면 숨김) */
  hold(v) {
    ensure();
    const x = clamp(+v || 0, 0, 1);
    E.hold.style.setProperty('--v', x);
    E.hold.classList.toggle('on', x > 0);
  },
  /** 추가(약속): 컷신 건너뛰기 안내. null = 숨김, 0..1 = "E 길게 눌러 건너뛰기" + 진행 막대 */
  skipHint(p) {
    ensure();
    if (p == null || p === false) { E.skip.classList.remove('on'); return; }
    E.skip.style.setProperty('--v', clamp(+p || 0, 0, 1));
    E.skip.classList.add('on');
  },

  /** 왼쪽 위 포스트잇 한 줄. null = 숨김. CCTV를 보는 중에 바뀌면 짧은 토스트도 */
  objective(text) {
    ensure();
    if (!text) { lastObjective = ''; E.obj.classList.remove('on', 'new'); return; }
    if (text === lastObjective && E.obj.classList.contains('on')) return;
    lastObjective = text;
    E.objT.textContent = objText(text);
    E.obj.classList.remove('new'); void E.obj.offsetWidth;
    E.obj.classList.add('on', 'new');
    if (text !== lastObjShown && root.classList.contains('is-cctv')) ui.toast('할 일 · ' + objText(text), 2400);
    lastObjShown = text;
  },

  /** 오른쪽 위 시각. ''/null = 숨김 */
  clock(text) {
    ensure();
    E.clock.textContent = text || '';
    E.clock.classList.toggle('on', !!text);
  },

  clipboard: {
    /** state = { lines:[{n,text,font,struck}], preface, title, stamp, redNote:{line,text}, extra?:{n,text,font} }.
     *  struck은 줄마다 또는 state.struck(Set|배열)로. 새로 그어진 줄은 빨간 펜이 그어지는 애니메이션,
     *  새로 생긴 덧붙은 줄(여덟째 줄)은 인쇄되듯 나타남. 열린 채 다시 부르면 갱신 */
    open(state) {
      ensure();
      const was = clipOpen;
      clipOpen = true;
      clipDelay(!was);
      renderClip(state);
      E.clip.classList.add('on'); E.clip.setAttribute('aria-hidden', 'false');
      root.classList.add('has-sheet');
    },
    close() {
      ensure();
      clipOpen = false;
      E.clip.classList.remove('on'); E.clip.setAttribute('aria-hidden', 'true');
      sheetSync();
    },
    isOpen: () => clipOpen,
    /** 추가: 닫힌 상태에서도 내용만 갱신(닫혀 있던 동안 바뀐 것은 다음에 열 때 움직임) */
    update(state) { ensure(); clipDelay(false); renderClip(state); },
  },

  journal: {
    /** { title, rows:[{time,text}], names:[{name,red,date?}] } — 왼쪽(앞장)은 이름(빨간 이름은 날짜와 함께), 오른쪽은 시각·내용 */
    show({ title = '근무일지', rows = [], names = [] } = {}) {
      ensure();
      E.jL.replaceChildren(
        h('p', { class: 'j-title' }, title),
        h('p', { class: 'j-label' }, '근무자'),
        h('ol', { class: 'j-names' }, names.map(nameItem)));
      E.jR.replaceChildren(
        h('div', { class: 'j-head' }, h('span', null, '시각'), h('span', null, '내용')),
        ...rows.map(r => h('div', { class: 'j-row' }, h('span', null, r.time ?? ''), h('span', null, r.text ?? ''))));
      journalOpen = true;
      E.journal.classList.add('on'); E.journal.setAttribute('aria-hidden', 'false');
      root.classList.add('has-sheet');
    },
    hide() {
      ensure();
      journalOpen = false;
      E.journal.classList.remove('on'); E.journal.setAttribute('aria-hidden', 'true');
      sheetSync();
    },
  },

  /** 추가(2장): 휴대폰. 화면 아래에서 손에 든 폴더폰이 올라옴(화면 안 물건). 보는 동안 게임은 계속됨(수칙지와 같음).
   *  data = 장 데이터 PHONE { lock: { time, date, battery }, thread: { to, count, rows: [{ date, text, unread } | { gap }] } } */
  phone: {
    /** 휴대폰을 듦: 잠금 화면(시각·날짜·배터리, 회전목마 사진) → 2.8초 뒤 문자 화면. role=dialog, 포커스를 안에 가두고 나머지는 inert.
     *  E로 닫는 건 게임이 키를 받아 hide(). opts = { screen: 'lock'|'thread'(그 화면에 머묾), time: 'HH:MM'(상태 줄 시각) } */
    show(data, opts = {}) {
      ensure();
      opts = opts || {};
      if (data && typeof data === 'object') PH.data = data;
      if (!PH.data) return;
      phoneTimers();
      if ('time' in opts) PH.time = opts.time;
      phoneFill(PH.time);
      const auto = !opts.screen || opts.screen === 'auto';
      phoneScreen(auto ? 'lock' : opts.screen === 'thread' ? 'thread' : 'lock', PH.open);
      if (auto) PH.t.auto = later(() => { if (PH.open) phoneScreen('thread', true); }, PH_AUTO);
      phoneUp(false);
    },
    /** 내려놓음(아래로 사라짐). 포커스는 열기 전 자리로. read()가 기다리던 Promise는 이때 resolve.
     *  read 중 '1'이 아직 안 꺼졌으면(급히 누른 E) 꺼지는 걸 보여 주고 0.7초 뒤 닫음. hide(true) = 미루지 않고 바로(reset 등) */
    hide(now) {
      ensure();
      if (PH.reading && !PH.gone && now !== true) { PH.closeQ = true; return; }
      phoneTimers();
      if (!PH.open && !PH.reading) return;
      const had = E.phone.contains(document.activeElement);
      PH.open = false; PH.reading = false; PH.gone = false;
      E.phone.classList.remove('reading');
      phoneOn(false);
      if (had) {
        const pf = PH.prevFocus;
        if (pf && pf.isConnected && pf !== document.body && !pf.closest('[inert]')) try { pf.focus({ preventScroll: true }); } catch (e) { /* */ }
        else if (E.phone.contains(document.activeElement)) document.activeElement.blur();
      }
      PH.prevFocus = null;
    },
    /** '1'이 꺼지는 순간(b0336, 휴대폰을 둘 때). read(PHONE?, { time, ms = 4500 }).
     *  문자 화면으로 들고(안 들고 있었으면 아래에서 올라옴, show처럼 대화상자) → ms의 40%에 마지막 줄의 '1'(2배 크기, 진한 호박색)이
     *  전환 없이 툭 꺼짐 → 1초 뒤 화면 아래에 작게 'E 닫기' → 스스로 닫지 않음. hide()(E)로 닫히면 resolve.
     *  이미 읽었으면 '1'은 없음(체크포인트 reset이면 다시 생김) */
    read(a, b) {
      ensure();
      const isData = a && typeof a === 'object' && (a.thread || a.lock);
      const o = (isData ? b : a) || {};
      if (isData) PH.data = a; else if (o.data) PH.data = o.data;
      if (!PH.data) return Promise.resolve();
      const ms = Math.max(1000, Number.isFinite(+o.ms) && +o.ms > 0 ? +o.ms : PH_READ.ms);
      phoneTimers();
      if ('time' in o) PH.time = o.time;
      PH.isRead = false; PH.gone = false;
      phoneFill(PH.time);
      phoneScreen('thread', PH.open);
      E.phone.classList.add('reading');
      phoneUp(true);
      return new Promise(res => {
        PH.res = res;
        PH.t.gone = later(phoneGone, Math.round(ms * PH_READ.off));
      });
    },
    /** 들고 있음(show든 read든 — E로 hide()하면 닫힘) */
    isOpen: () => PH.open,
    /** read()가 닫히기를 기다리는 중('1'이 꺼지기 전후 모두) */
    isReading: () => PH.reading,
  },

  /** 추가(약속): 수칙 n을 어긴 순간 1.6초 '수칙지 엿보기'(입력은 그대로). 수칙지가 열려 있으면 그 줄만 그어지는 애니메이션 */
  ruleBroken(n) {
    ensure();
    const line = ruleLineOf(n);
    if (!line) return;
    E.say.textContent = ''; E.say.textContent = `수칙 ${line.n}번을 어겼습니다.`;
    if (clipOpen) {
      const li = E.paper.querySelector(`.c-line[data-n="${line.n}"]`);
      if (li) { li.classList.add('struck'); li.classList.remove('fresh', 'now'); void li.offsetWidth; li.classList.add('fresh', 'now'); }
      seenStruck.add(line.n);
      return;
    }
    E.peekPaper.replaceChildren(h('ol', { class: 'c-rules' }, ruleLine({ ...line, struck: true }, null, true)));
    E.peek.classList.remove('on'); void E.peek.offsetWidth; E.peek.classList.add('on');
    clearTimeout(T.peek);
    T.peek = setTimeout(() => E.peek.classList.remove('on'), 1650);
  },

  /** 'hidden'|'idle'|'rx'|'tx' */
  radio(state) {
    ensure();
    E.radio.dataset.state = ['idle', 'rx', 'tx'].includes(state) ? state : 'hidden';
  },
  /** 손전등 켜짐 표시(왼쪽 아래 작은 픽셀 그림 + LED). true = 켜짐, false = 꺼짐, null = 숨김. CCTV·캡처 모드에선 안 보임 */
  flashlight(on) {
    ensure();
    E.flash.dataset.state = on == null ? 'hidden' : on ? 'on' : 'off';
  },

  /** { ch, label, time, date? } | null. 국내 방범 녹화기(DVR) 화면 표시: 왼쪽 위 "CH02  B1 대합실", 오른쪽 위 "2026-11-30  00:40:12".
   *  time이 'HH:MM'이면 초가 흘러감(분도 넘어감, 멈춤 동안은 멈춤). 채널 안내는 1 2 3 5 (4는 없음) */
  cctv(info) {
    ensure();
    clearInterval(T.cctv);
    if (!info) { E.cctv.classList.remove('on'); root.classList.remove('is-cctv'); cctvT0 = 0; return; }
    const ch = info.ch, cam = CCTV.find(c => c.ch === ch);
    const floor = cam && Array.isArray(cam.pos) && cam.pos[1] < -1 ? 'B2' : 'B1';
    E.ccCh.textContent = 'CH' + String(ch).padStart(2, '0');
    E.ccLabel.textContent = `${floor} ${info.label ?? cam?.label ?? ''}`.trim();
    E.ccDate.textContent = info.date ?? DVR_DATE;
    E.ccKeys.innerHTML = CCTV.map(c => `<b class="${c.ch === ch ? 'cur' : ''}">${c.ch}</b>`).join('') +
      `<span class="gap"></span>채널 · <b>${esc(K('use'))}</b> 나가기`;
    if (!cctvT0) cctvT0 = gnow();
    const base = String(info.time ?? '');
    const m = /^(\d{1,2}):(\d{2})$/.exec(base);
    const tick = () => {
      if (m) {
        const t = (+m[1] * 3600 + +m[2] * 60 + Math.floor((gnow() - cctvT0) / 1000)) % 86400;
        const p2 = v => String(v).padStart(2, '0');
        E.ccTime.textContent = `${p2(Math.floor(t / 3600))}:${p2(Math.floor(t / 60) % 60)}:${p2(t % 60)}`;
      } else E.ccTime.textContent = base;
    };
    tick(); T.cctv = setInterval(tick, 250);
    E.cctv.classList.add('on'); root.classList.add('is-cctv');
  },

  /** 검은 화면 가운데 큰 글씨. 페이드인 → 머묾 → 페이드아웃. 끝나면 resolve. 멈춤 동안 멈춤 */
  timeCard(text, ms = 3200) {
    ensure();
    cancel(T.card0); cancel(T.card1); cancel(T.card2);
    endChapterCard();   // 장 카드 바로 뒤에 불려도 검은 화면이 끊기지 않게 같은 판을 이어 씀
    const fd = Math.round(clamp(ms * 0.28, 200, 1000));
    E.cardP.style.setProperty('--fd', fd + 'ms');
    E.cardP.replaceChildren(withNums(text));
    E.cardP.classList.remove('on');
    E.card.classList.add('on');
    T.card0 = later(() => E.cardP.classList.add('on'), 60);
    return new Promise(res => {
      T.card1 = later(() => E.cardP.classList.remove('on'), Math.max(fd, ms - fd));
      T.card2 = later(() => { E.card.classList.remove('on'); res(); }, ms);
    });
  },

  /** 추가(2장): 장 제목 카드. 검은 화면에 작은 'n장', 큰 제목(Song Myung), 조금 늦게 작은 부제. 담담하게 나타났다 사라짐.
   *  끝나면 resolve(멈춤 동안 멈춤). 바로 이어 timeCard를 부르면 검은 화면이 끊기지 않음 */
  chapterCard({ n, title, sub } = {}, ms = 4800) {
    ensure();
    cancel(T.card0); cancel(T.card1); cancel(T.card2);
    endChapterCard();
    const fin = Math.round(clamp(ms * 0.24, 300, 1300)), fout = Math.round(clamp(ms * 0.19, 250, 900)), subAt = Math.round(clamp(ms * 0.17, 150, 900));
    E.cardP.classList.remove('on'); E.cardP.replaceChildren();
    E.chN.textContent = n != null && n !== '' ? `${n}장` : '';
    E.chT.textContent = title || ''; E.chS.textContent = sub || '';
    E.chap.style.setProperty('--fin', fin + 'ms'); E.chap.style.setProperty('--fout', fout + 'ms');
    E.chap.classList.remove('in', 'sub');
    E.card.classList.add('on', 'chap');   // .u-card가 aria-live라 글이 바뀌면 화면 읽기가 읽음
    T.card0 = later(() => E.chap.classList.add('in'), 80);
    T.card3 = later(() => E.chap.classList.add('sub'), 80 + subAt);
    return new Promise(res => {
      T.chapRes = res;
      T.card1 = later(() => E.chap.classList.remove('in', 'sub'), Math.max(fin + subAt, ms - fout));
      T.card2 = later(() => { E.card.classList.remove('on', 'chap'); T.chapRes = null; res(); }, ms);
    });
  },

  /** 화면 전체 검게(on) / 다시 보이게. ms 동안 전환, 끝나면 resolve */
  fadeBlack(on, ms = 700) {
    ensure();
    E.black.style.transitionDuration = Math.max(0, ms) + 'ms';
    E.black.classList.toggle('on', !!on);
    return new Promise(r => setTimeout(r, Math.max(0, ms)));
  },

  /** 게임오버: 검은 배경에 근무일지 한 장, 앞사람 이름(날짜와 함께) 아래 '김지우'가 빨갛게 써짐 → 다시 하기(무전 키 R).
   *  info = { names, self?, rule?, quick?, seven? }. rule이 있으면 "수칙 n — 수칙지 문구" 이유 줄. quick이면 짧게(1.5초 안에 다시 하기).
   *  seven이면 이유 줄 대신 수칙지 머리말 한 줄(SEVEN_LINES.quote)을 타자 글씨 종이 조각으로, 0.8초 뒤 '일곱 줄'에 빨간 펜 밑줄
   *  (02:40 문을 열어 버림: 여덟째 줄은 가짜였다 — 설명하지 않음).
   *  redpen = { line, text, mark }(또는 true = 장 데이터 REDPEN_OVER)이면 이유 줄 대신 수칙지 여백의 빨간 펜 메모를 손글씨 그대로,
   *  1.4초 뒤 같은 펜으로 mark('나 아니다')에 밑줄(2장: 가짜 5번을 따라 돌아봄). info === null = 닫기 */
  gameOver(info, onRetry) {
    ensure();
    clearTimeout(T.over); clearTimeout(T.why);
    E.over.classList.remove('ready', 'why');
    if (info === null) { panel('over', false); return; }
    const { names = [], self = '김지우', rule, quick } = info || {};
    // redpen(2장: 가짜 5번을 따라 돌아봄) = { line, text, mark } 또는 true(장 데이터 REDPEN_OVER). seven보다 먼저
    const rp = info && info.redpen ? { ...(REDPEN_OVER || {}), ...(typeof info.redpen === 'object' ? info.redpen : {}) } : null;
    const redpen = rp && rp.text ? rp : null, seven = !redpen && !!(info && info.seven);
    H.retry = onRetry;
    const tm = quick ? { page: 300, wd: 350, ws: 200, wl: 200, why: 100, ready: 250 } : { page: 1000, wd: 1100, ws: 420, wl: 380, why: 200, ready: 600 };
    const chars = [...String(self)];
    const done = tm.wd + Math.max(0, chars.length - 1) * tm.ws + tm.wl;
    for (const [k, v] of Object.entries({ '--pg': tm.page, '--wd': tm.wd, '--ws': tm.ws, '--wl': tm.wl, '--done': done })) E.over.style.setProperty(k, v + 'ms');
    E.over.classList.toggle('quick', !!quick);
    const me = h('li', { class: 'red self' }, sr(self + ' (빨간 글씨)'), h('span', { class: 'nm' }, ...chars.map((c, i) =>
      h('span', { class: 'w', 'aria-hidden': 'true', style: `--i:${i};rotate:${(((hash(c + i) % 7) - 3) * 1.1).toFixed(1)}deg;translate:0 ${(((hash(i + c) % 5) - 2) * 0.03).toFixed(2)}em` }, c))),
      h('span', { class: 'd', 'aria-hidden': 'true' }, penDate(DVR_DATE)));
    E.oNames.replaceChildren(...names.map(nameItem), me);
    const ln = !seven && !redpen && rule != null ? ruleLineOf(rule) : null;
    E.oWhy.replaceChildren(...(redpen ? [redpenSlip(redpen)] : seven ? [sevenSlip()] : ln ? [h('span', { class: 'o-n' }, `수칙 ${ln.n}`), ' — ', ruleShort(ln)] : []));
    E.over.classList.toggle('seven', seven);
    E.over.classList.toggle('redpen', !!redpen);
    // 다시 그리면 애니메이션이 처음부터
    E.over.querySelectorAll('.o-page, .w, .d').forEach(w => { w.style.animation = 'none'; void w.offsetWidth; w.style.animation = ''; });
    panel('over', true);
    const whyAt = done + tm.why;
    if (ln || seven || redpen) T.why = setTimeout(() => E.over.classList.add('why'), whyAt);
    // 일곱 줄·빨간 펜: 밑줄이 다 그어진 뒤에 다시 하기
    const UL = redpen ? REDPEN_UL : seven ? SEVEN_UL : null;
    const readyAt = UL ? Math.max(done + tm.ready, whyAt + UL.at + UL.dur + 300) : done + tm.ready;
    T.over = setTimeout(() => {
      E.over.classList.add('ready');
      const b = E.over.querySelector('.u-btn');
      try { b.focus({ preventScroll: true }); } catch (e) { /* */ }
    }, readyAt);
  },

  /** 끝 카드: 근무일지 한 장. rows("02:40 이상 없음.")를 손글씨로 쓰고 근무자 김지우 서명.
   *  hook이 있으면 그 아래 아직 오지 않은 시각이 흐린 타자 글씨로 떠오르고("03:15 회송"), 1.2초 뒤 빨간 펜 "← 타지 마"가 써짐(2장 훅).
   *  그다음 다시 하기. 결과(손님 자리·위반 수)는 보이지 않는다(방금 문 앞 장면과 어긋나고 훅을 점수판으로 만듦).
   *  만드는 중이라는 말과 플레이 시간은 맨 아래 작은 줄로.
   *  info = { rows, hook?, time?(마지막 줄 시각), playTime?, self?, title?, sign? } — rows·hook은 game이 장 데이터 ENDCARD를 넘김.
   *  title이 없으면 장 데이터 ENDCARD.title, 그것도 없으면 '솔고개역 야간 근무일지'. hook.pen이 null이면 빨간 펜 없음.
   *  opts = { onNext, nextLabel } — onNext가 있으면 "2장으로"(다음 장) 단추가 첫 단추, 클릭 안에서 onNext() */
  endCard(info, onRestart, opts) {
    ensure();
    let { rows, hook, time, playTime, self = '김지우', title, sign } = info || {};
    H.again = onRestart;
    H.next = opts && typeof opts.onNext === 'function' ? opts.onNext : null;
    const head = title || ENDCARD_TITLE || copy().endTitle;
    E.endHead.textContent = head;
    E.endLbl.textContent = sign || signOf(head);
    E.next.hidden = !H.next;
    E.next.textContent = (opts && opts.nextLabel) || `${CHN + 1}장으로`;
    E.again.classList.toggle('main', !H.next);
    rows = (Array.isArray(rows) && rows.length ? rows : [{ text: '' }]).map(r => ({ ...r }));
    if (time) rows[rows.length - 1].time = time;
    const hk = hook || null;
    // 시간표(ms): 종이 1.1초 → 줄마다 한 자 0.2초 → 서명 → 훅 떠오름 → 1.2초 뒤 빨간 펜 → 다시 하기
    const TM = { page: 1100, ch: 200, wl: 300, rowGap: 300, nameGap: 400, hookGap: 400, pen: 1200, penW: 800, after: 400, ready: 500 };
    let t = TM.page;
    const pen = (text, cls) => [...String(text)].map(c => { const s = h('span', { class: 'w' + (cls ? ' ' + cls : ''), 'aria-hidden': 'true', style: `--t:${t}ms` }, c); t += TM.ch; return s; });
    const rowEl = (r, el) => {
      const tm = el.querySelector('.e-time'), tx = el.querySelector('.e-txt');
      tm.textContent = r.time ?? '';
      tx.replaceChildren(sr(r.text ?? ''), ...pen(r.text ?? ''));
      t += TM.rowGap - TM.ch;
    };
    E.endRows.replaceChildren(...rows.slice(0, -1).map(r => {
      const el = h('p', { class: 'e-row' }, h('span', { class: 'num e-time' }), h('span', { class: 'e-txt' }));
      rowEl(r, el); return el;
    }));
    rowEl(rows[rows.length - 1], E.endTime.parentElement);
    t += TM.nameGap - TM.rowGap;
    E.endName.replaceChildren(sr(self), ...pen(self));
    const writeEnd = t - TM.ch + TM.wl;
    let doneAt = writeEnd + TM.after;
    E.hook.hidden = !hk;
    if (hk) {
      const penText = hk.pen == null ? '' : String(hk.pen);
      const hookAt = writeEnd + TM.hookGap, penAt = hookAt + TM.pen;
      E.hookTime.replaceChildren(typed(hk.time ?? '', hash('t' + hk.time)));
      E.hookTxt.replaceChildren(typed(hk.text ?? '', hash(hk.text)));
      E.hookPen.textContent = penText;
      E.endPen.hidden = !penText;                                   // pen: null → 빨간 펜 없음(담담하게 다음 근무만)
      E.hook.classList.toggle('long', [...penText].length > 6);     // 긴 메모는 조금 작은 글씨로 한 줄에
      E.hookSr.textContent = `${hk.time ?? ''} ${hk.text ?? ''} (흐린 타자 글씨)${penText ? ` — 빨간 펜으로: ${penText}` : ''}`;
      E.hook.style.setProperty('--hook-at', hookAt + 'ms');
      E.hook.style.setProperty('--pen-at', penAt + 'ms');
      E.hook.style.setProperty('--pen-w', TM.penW + 'ms');
      E.hook.dataset.hookAt = hookAt; E.hook.dataset.penAt = penText ? penAt : '';
      doneAt = Math.max(doneAt, penText ? penAt + TM.penW + TM.after : hookAt + 1000 + TM.after);
    }
    E.endS.textContent = copy().endNote + (playTime ? ` · 플레이 ${playTime}` : '');
    E.end.querySelectorAll('.w, .e-page, .e-act, .e-hook .tw, .e-pen').forEach(w => { w.style.animation = 'none'; void w.offsetWidth; w.style.animation = ''; });
    clearTimeout(T.end); E.end.classList.remove('ready');
    panel('end', true);
    // 다 써진 뒤에 '다시 하기'(그 전엔 R도 안 먹음 — 끝나는 순간 무전 키를 누르고 있다가 넘겨 버리지 않게). 포커스는 첫 단추(다음 장이 있으면 그것)
    T.end = setTimeout(() => {
      E.end.classList.add('ready');
      try { E.end.querySelector('.e-act .u-btn:not([hidden])').focus({ preventScroll: true }); } catch (e) { /* */ }
    }, doneAt + TM.ready);
  },

  /** 멈춤. handlers = { resume, restart } (한 번 주면 기억함). 멈춘 동안 자막·시간 카드 시계도 멈추고, 풀면 남은 시간만큼 다시.
   *  '처음부터'는 한 번 더 묻는다. 메뉴가 열린 채 Esc → pauseWait(true), 기다리는 중 Esc → 메뉴 다시(UI가 처리하고 Esc를 삼킴) */
  pause(on, handlers) {
    ensure();
    if (handlers) { if (handlers.resume) H.resume = handlers.resume; if (handlers.restart) H.restart = handlers.restart; }
    freeze(!!on);
    setWait(false);
    if (on) { stopCapture(); if (isOn('set')) panel('set', false); mountSettings('pause'); if (!isOn('pause')) pauseAt = performance.now(); }
    else keysView(false);   // 멈춤을 풀면 키 캡처·키 바꾸기 화면도 반드시 끝(남으면 게임 입력이 전부 막힘)
    syncSettings();
    panel('pause', on);
  },
  /** 멈춘 채 메뉴만 닫고 '화면을 클릭하면 계속합니다'(on) / 그 글만 치움(false). 재개는 game이 클릭을 받아 pause(false) */
  pauseWait(on) {
    ensure();
    if (!on) { setWait(false); return; }
    freeze(true);
    if (isOn('pause')) panel('pause', false);
    setWait(true);
  },

  /** 현재 설정 사본 { sens, volume, subs, lowres, reduceFlicker, shake, subSize, subBg, boost, invertY, keys } */
  get settings() { return copySettings(); },
  /** 설정이 바뀔 때마다 fn(settings). 등록 즉시 한 번 불러 저장된 값을 알려 줌. 해제 함수를 돌려줌 */
  onSettings(fn) {
    if (typeof fn !== 'function') return () => {};
    setListeners.add(fn);
    try { fn(copySettings()); } catch (e) { console.error(e); }
    return () => setListeners.delete(fn);
  },
  /** 추가: 코드에서 설정 바꾸기 */
  setSettings(partial = {}) {
    S = normSettings({ ...S, ...partial });
    setBindings(S.keys); syncKeys(); syncSettings(); saveSettings(); emitSettings();
  },

  /** 조작 안내 짧게. '[F] 손전등'처럼 대괄호는 키 모양(설정에서 바꾼 키로) */
  toast(text, ms = 2600) {
    ensure();
    // E 안내에 이미 같은 말이 떠 있으면('잠겨 있다') 토스트는 띄우지 않고 안내만 한 번 흔듦
    if (text && promptText && plain(text) === promptText && E.prompt.classList.contains('on')) {
      E.prompt.classList.remove('nudge'); void E.prompt.offsetWidth; E.prompt.classList.add('nudge');
      return;
    }
    clearTimeout(T.toast);
    if (!text) { toastText = ''; E.toast.classList.remove('on'); return; }
    toastText = plain(text);
    E.toast.innerHTML = withKeys(text);
    E.toast.classList.remove('on'); void E.toast.offsetWidth;
    E.toast.classList.add('on');
    T.toast = setTimeout(() => E.toast.classList.remove('on'), ms);
  },

  /** 시작 화면 전 로딩 문구(화면 가운데 작게). text가 문자열이 아니면 기본 문구 '역 불을 켜는 중…'. null/false/'' = 숨김.
   *  빨리 끝나면 보이지 않게 0.25초 늦게 나타남 */
  loading(text) {
    ensure();
    if (text === null || text === false || text === '') { E.load.classList.remove('on'); root.classList.remove('loading'); return; }
    E.loadP.textContent = typeof text === 'string' ? text : LOADING_TEXT;
    E.load.classList.add('on'); root.classList.add('loading');   // 로딩 중엔 HUD(가운데 점 등)를 숨김
  },
  /** 추가: HUD(포스트잇·시계·무전기·점) 전체 보이기/숨기기 — 인트로 검은 화면 등 */
  hud(on) { ensure(); root.classList.toggle('hud-off', !on); },
  /** 추가: 캡처 모드(?capture)인가 */
  isCapture: () => capturing,

  // ═══ 「막차 이후」(hunt) — docs/HUNT.md §7 'ui.js 추가' ═══
  /** 왼쪽 위 손글씨 메모 "셔터 제어반 / 퓨즈 □ 열쇠 □ 사원증 □". 챙긴 것은 네모에 펜으로 체크(방금 챙긴 것만 그어지는 애니메이션).
   *  { fuse, key, card } (참/거짓), put?: ['fuse', …](제어반에 이미 넣은 것 — 체크 + 글자에 펜 줄). null = 숨김. 할 일 포스트잇(ui.objective)이 같이 뜨면 그 아래로 내려감. CCTV를 보는 동안은 숨김 */
  items(st) {
    ensure();
    if (!st) { IT.on = false; IT.have = {}; E.items.classList.remove('on'); root.classList.remove('has-items'); E.items.querySelectorAll('li').forEach(li => li.classList.remove('got', 'fresh')); return; }
    const first = !IT.on, put = Array.isArray(st.put) ? st.put : [];
    for (const [k] of ITEMS) {
      const li = E.items.querySelector(`[data-it="${k}"]`), got = !!st[k] || put.includes(k), was = li.classList.contains('got');
      li.classList.toggle('got', got);
      li.classList.toggle('put', put.includes(k));   // 제어반에 이미 넣음 → 글자에 펜 줄
      if (got && !was && !first) { li.classList.remove('fresh'); void li.offsetWidth; li.classList.add('fresh'); }
      else if (!got) li.classList.remove('fresh');
      IT.have[k] = got;
    }
    E.itSr.textContent = '셔터 제어반: ' + ITEMS.map(([k, n]) => `${n} ${put.includes(k) ? '넣음' : IT.have[k] ? '챙김' : '아직'}`).join(', ');
    IT.on = true;
    E.items.classList.add('on'); root.classList.add('has-items');
    E.itemsH();
  },
  /** 손에 든 것: 'can'(빈 캔) | 'bottle'(유리병) | null. 왼쪽 아래(손전등 표시 옆)에 왼손에 쥔 픽셀 그림 + "G 던지기"(지금 키 설정의 키) */
  hand(kind) {
    ensure();
    const k = HAND_KINDS[kind] ? kind : null;
    if (k && k !== VIS.hand) { E.say.textContent = ''; E.say.textContent = `${HAND_KINDS[k].name}을 들었습니다. ${K('throw')} 키로 던집니다.`; }
    VIS.hand = k;
    E.hand.dataset.kind = k || 'none';
  },
  /** 숨 참기 0..1(참은 시간 ÷ 최대). 화면 가장자리가 조여 들고 어두워짐(막대 없음), 0.6을 넘으면 가장자리가 맥박처럼 떨림.
   *  null = 숨 쉼(풀림). 이 기기에서 처음 참을 때 한 번만 가운데 아래에 작게 "Space 숨 참는 중" */
  breath(v) {
    ensure();
    const on = v != null && v !== false, x = on ? clamp(+v || 0, 0, 1) : 0;
    E.breath.style.setProperty('--bv', x.toFixed(3));
    E.breath.style.setProperty('--bp', clamp((x - 0.6) / 0.4, 0, 1).toFixed(3));
    E.breath.classList.toggle('on', on);
    root.classList.toggle('holding', on);
    if (on && !VIS.breath && !VIS.hint) breathHint();
    if (!on) { clearTimeout(T.bhint); E.bhint.classList.remove('on'); }
    VIS.breath = on;
  },
  /** 뛰기 기운을 쓴 정도 0..1(1 = 다 씀, 헐떡임). 가장자리만 흐려지고 숨 쉬듯 어두워졌다 밝아짐(막대 없음). 0.25 아래는 거의 안 보임. null = 끔 */
  stamina(v) {
    ensure();
    const on = v != null && v !== false, e = on ? sstep(0.25, 1, clamp(+v || 0, 0, 1)) : 0;
    E.stam.style.setProperty('--se', e.toFixed(3));
    E.stam.classList.toggle('on', e > 0.001);
    E.stam.classList.toggle('blur', e > 0.3);
  },
  /** 숨은 시점 테두리: 'locker'(사물함 환기 틈) | 'stall'(화장실 칸 문틈) | 'under'(침대 밑) | 'niche'(터널 대피소) | 'behind'(상자 뒤) | null.
   *  게임 화면 전체(16:9)를 덮는 240×135 픽셀 그림, 뚫린 곳으로만 보임. 클릭은 통과, 자막·E 안내·HUD 아래.
   *  opts = { side: 'left'|'right' } — behind에서 상자가 있는 쪽(기본 왼쪽) */
  hideView(kind, opts) {
    ensure();
    const k = HIDE_FN[kind] ? kind : null, side = opts && opts.side === 'right' ? 'right' : 'left';
    if (k && (k !== VIS.hide || side !== VIS.side)) { drawHide(E.hideCv, k, side); E.hide.dataset.kind = k; }
    if (k && k !== VIS.hide) { E.say.textContent = ''; E.say.textContent = `숨음: ${HIDE_NAMES[k]}.`; }
    VIS.hide = k; VIS.side = side;
    E.hide.classList.toggle('on', !!k);
    root.classList.toggle('hiding', !!k);
  },
  /** 주운 종이 읽기: { title, body, font: 'typewriter'|'pen'|'print' } — body는 글(줄바꿈 \n) 또는 줄 배열. null = 닫기.
   *  아래에서 올라오는 종이(수칙지처럼). 읽는 동안 게임은 계속됨. 닫기(E·Esc)는 game이 키를 받아 note(null) */
  note(n) {
    ensure();
    if (!n) {
      if (!NT.open) return;
      NT.open = false; E.note.classList.remove('on'); E.note.setAttribute('aria-hidden', 'true'); sheetSync();
      return;
    }
    const font = ['typewriter', 'pen', 'print'].includes(n.font) ? n.font : 'pen';
    const title = n.title ? String(n.title) : '';
    const lines = (Array.isArray(n.body) ? n.body.join('\n') : String(n.body ?? '')).split('\n');
    const seed = hash(title + '|' + lines.join('|')), tw = font === 'typewriter';
    const P = E.notePaper;
    P.className = `n-paper n-${font}`;
    P.style.setProperty('--nr', `${((seed % 9) - 4) * 0.25}deg`);
    const ink = h('div', { class: 'n-ink', 'aria-hidden': 'true' });
    if (title) ink.append(h('p', { class: 'n-title' }, tw ? typed(title, hash(title)) : title));
    lines.forEach((l, i) => ink.append(l.trim()
      ? h('p', { class: 'n-line', style: font === 'pen' ? `rotate:${(((hash(l + i) % 7) - 3) * 0.22).toFixed(2)}deg` : null }, tw ? typed(l, seed ^ (i * 977)) : l)
      : h('p', { class: 'n-gap' })));
    P.replaceChildren(sr([title, ...lines.filter(l => l.trim())].join(' ')), ink);
    E.note.setAttribute('aria-label', title || '쪽지');
    NT.open = true;
    E.note.classList.add('on'); E.note.setAttribute('aria-hidden', 'false');
    sheetSync();
    fitNote();
  },
  /** 쪽지가 열려 있나 */
  noteOpen: () => NT.open,
  /** 방송 패널(역무실 벽): { open: true, choices: [{ id, label, disabled? }], onPick(id), info? } — 숫자 키 1~n 또는 클릭으로 고르면 onPick(id).
   *  고른 단추는 눌린 채 램프가 잠깐 켜짐. 닫기는 game이 pa({ open: false }). 게임은 계속됨(대화상자 아님, 포커스를 뺏지 않음).
   *  info = 패널 아래 작은 줄(예: '남은 방송 2'). 돌려주는 값 없음 */
  pa(o) {
    ensure();
    if (!o || o.open === false) { paClose(); return; }
    if (Array.isArray(o.choices)) PA.choices = o.choices.slice(0, 9).map(c => ({ id: c.id, label: String(c.label ?? c.id), disabled: !!c.disabled }));
    if (typeof o.onPick === 'function') PA.onPick = o.onPick;
    E.paBtns.replaceChildren(...PA.choices.map((c, i) => h('li', null,
      h('button', { type: 'button', class: 'pa-b', 'data-act': 'pa', 'data-i': i, disabled: c.disabled, 'aria-keyshortcuts': String(i + 1) },
        h('b', { class: 'pa-n' }, String(i + 1)), h('span', { class: 'pa-l' }, c.label)))));
    E.paInfo.textContent = o.info ? String(o.info) : '';
    E.paInfo.hidden = !o.info;
    const n = PA.choices.length;
    E.paKeys.innerHTML = n > 1 ? `<kbd>1</kbd>–<kbd>${n}</kbd>` : '<kbd>1</kbd>';
    PA.open = true;
    E.pa.classList.add('on'); E.pa.inert = false; E.pa.setAttribute('aria-hidden', 'false');
    root.classList.add('has-pa');
  },
  /** 방송 패널이 열려 있나 */
  paOpen: () => PA.open,
  /** 죽음: 검은 화면 위 근무일지 한 장. runs = [{ name, from, to, got, cause }] (오래된 것 → 이번 판, 마지막이 이번 판).
   *  앞 판 줄들은 이미 빨간 줄로 그어져 있고, 이번 줄이 써진 뒤 빨간 펜이 긋고, 여백의 바를 정(正)에 한 획(죽은 횟수 deaths).
   *  runs[].room(방탈출판, 예: '② 화장실에서')이 있으면 셋째 칸('비고')에 그것(got도 있으면 '② 화장실에서, 퓨즈 1/3').
   *  이번 판 cause(또는 info.cause)는 종이 아래 이유 줄로. got은 '퓨즈 1/3' 같은 글·['fuse'] 배열(→ '퓨즈 1/3')·{ fuse: true }·숫자(→ '1/3') 모두 됨. scraps(모은 수칙 조각: 숫자 또는 { n, of })는 맨 아래 작은 줄.
   *  다 써진 뒤 "다시 근무"(무전 키 R 또는 클릭) → onRetry. 그 전에 R·클릭이면 끝까지 건너뜀.
   *  quick(기본: 두 번째 죽음부터)이면 짧게. null = 닫기. 포인터 락 풀기는 game이(gameOver와 같음) */
  huntOver(info, onRetry) {
    ensure();
    clearTimeout(T.hover); clearTimeout(T.hoverWhy);
    E.hover.classList.remove('ready', 'why');
    if (info === null) { panel('hover', false); return; }
    const { runs = [], deaths, scraps, quick, cause } = info || {};
    H.hretry = onRetry;
    // 셋째 칸: 챙긴 것(hunt). 방탈출판은 room('② 화장실에서')을 주면 그것 — got도 주면 뒤에 붙임
    const all = (Array.isArray(runs) ? runs : []).map(r => {
      const room = r?.room ? String(r.room) : '';
      const got = room ? (gotText(r?.got) === '빈손' ? '' : gotText(r.got)) : gotText(r?.got);   // 방이 있으면 빈손은 안 씀
      return { name: String(r?.name ?? '김지우'), from: String(r?.from ?? ''), to: String(r?.to ?? ''), room, got, note: [room, got].filter(Boolean).join(', '), cause: r?.cause ? String(r.cause) : '' };
    });
    const nD = Number.isFinite(+deaths) && deaths !== null ? Math.max(0, Math.floor(+deaths)) : all.length;
    const tm = HV_TM[(quick ?? nD >= 2) ? 'quick' : 'slow'];
    for (const [k, v] of Object.entries(tm)) E.hover.style.setProperty('--hv-' + k, v + 'ms');
    E.hover.classList.toggle('quick', tm === HV_TM.quick);
    const shown = all.slice(-HV_MAX), more = all.length - shown.length;
    const row = (r, cur) => h('li', { class: `hv-row ${cur ? 'cur' : 'old'}` },
      sr(`${r.from}부터 ${r.to}까지 ${r.name}, ${r.note}${cur ? ' — 이번 근무' : ''} (빨간 줄로 그어짐)`),
      h('span', { class: 'hv-t', 'aria-hidden': 'true' }, r.from && r.to ? `${r.from}~${r.to}` : r.from || r.to),
      h('span', { class: 'hv-n', 'aria-hidden': 'true' }, r.name),
      h('span', { class: 'hv-g', 'aria-hidden': 'true' }, r.note));
    E.hvRows.replaceChildren(
      ...(more > 0 ? [h('li', { class: 'hv-more' }, `앞장에 ${more}줄`)] : []),
      ...shown.map((r, i) => row(r, i === shown.length - 1)));
    E.hvCol3.textContent = shown.some(r => r.room) ? '비고' : '한 일';   // 방이 적힌 줄이 있으면 '비고'
    const cur = all[all.length - 1];
    E.hvWhy.textContent = cause ? String(cause) : cur && cur.cause ? cur.cause : '';
    tallySVG(E.hvTally, nD);
    E.hvTally.setAttribute('aria-hidden', 'true');
    E.hover.querySelector('.hv-page').setAttribute('aria-label', `죽은 횟수 ${nD}`);
    const sc = fracOf(scraps, 7);
    E.hvS.textContent = sc ? `모은 수칙 조각 ${sc[0]}/${sc[1]}` : '';
    // 다시 그리면 애니메이션이 처음부터
    E.hover.querySelectorAll('.hv-page, .hv-row.cur, .hv-tally .new').forEach(w => { w.style.animation = 'none'; void w.offsetWidth; w.style.animation = ''; });
    panel('hover', true);
    T.hoverWhy = setTimeout(() => E.hover.classList.add('why'), tm.why);
    T.hover = setTimeout(hoverReady, tm.ready);
  },
  /** 탈출 끝 카드(새벽의 찬 빛): '인수인계 완료' + 버틴 시간(초 숫자 또는 'm:ss' 글) · 근무 n번 만에(deaths + 1) · 수칙 조각 n/7 · 읽은 메모 n/6.
   *  scraps·notes는 숫자 또는 { n, of }. 다 나온 뒤 "다시 근무"(R 또는 클릭) → onRestart. null = 닫기 */
  huntEnd(info, onRestart) {
    ensure();
    clearTimeout(T.hend); E.hend.classList.remove('ready');
    if (info === null) { panel('hend', false); return; }
    const { time, deaths = 0, scraps, notes } = info || {};
    H.hagain = onRestart;
    const shifts = Math.max(1, Math.floor(+deaths || 0) + 1);
    const frac = f => f && [h('span', { class: 'num' }, String(f[0])), ' / ', h('span', { class: 'num' }, String(f[1]))];
    const rows = [
      ['버틴 시간', time != null && time !== '' ? [h('span', { class: 'num' }, fmtTime(time))] : null],
      ['근무', shifts === 1 ? ['한 번에'] : [h('span', { class: 'num' }, String(shifts)), '번 만에']],
      ['수칙 조각', frac(fracOf(scraps, 7))],
      ['읽은 메모', frac(fracOf(notes, 6))],
    ].filter(r => r[1]);
    E.heRows.replaceChildren(...rows.map(([dt, dd], i) => h('div', { class: 'he-r', style: `--i:${i}` }, h('dt', null, dt), h('dd', null, ...dd))));
    E.hend.style.setProperty('--he-n', rows.length);
    E.hend.querySelectorAll('.he-in, .he-in > *, .he-r').forEach(w => { w.style.animation = 'none'; void w.offsetWidth; w.style.animation = ''; });
    panel('hend', true);
    T.hend = setTimeout(() => {
      E.hend.classList.add('ready');
      try { E.hend.querySelector('.he-act .u-btn').focus({ preventScroll: true }); } catch (e) { /* */ }
    }, 2600 + rows.length * 250);
  },
  // ═══ 방탈출판(escape) — docs/ESCAPE.md §5 'ui.js 추가' ═══
  /** 숫자판(화면 안 물건): { open: true, title, hint?, digits = 4, style: 'keybox'|'hoist', onEnter(code), onClose(), onPress?(key) }.
   *  'keybox' = 낡은 쇠 열쇠함 판(초록 액정), 'hoist' = 먼지 앉은 공사 리프트 제어반(노랑·검정 띠, 호박색 숫자).
   *  숫자 0~9(위 줄·숫자판)·클릭(포인터 락이 풀려 있을 때), Backspace 지움, Enter 확인(자리가 다 차야) → onEnter('0215').
   *  Esc·E = 닫기 → onClose(). 이 키들은 UI가 삼킴(CCTV 채널·상호작용·멈춤으로 새지 않음). 게임은 계속됨(대화상자 아님, 포커스를 뺏지 않음).
   *  onEnter 뒤 game이 keypad({ feedback: 'bad' }) = 흔들림 + 빨간 번쩍 + 숫자 지움, keypad({ feedback: 'ok' }) = 초록 불(닫기는 game이).
   *  판정을 기다리는 동안은 입력을 안 받음(3초 안에 답이 없으면 다시 받음). onPress(key)는 숫자·'del'을 누를 때마다(삑 소리용).
   *  keypad({ open: false }) / keypad(null) = 닫기(onClose는 안 부름) */
  keypad(o) {
    ensure();
    if (o && o.feedback && o.open !== true && o.open !== false) { kpFeedback(o.feedback); return; }
    if (!o || o.open === false) { kpClose(false); return; }
    if (o.open !== true) return;
    KP.n = clamp(Math.floor(+o.digits || 4), 1, 8);
    KP.code = ''; KP.busy = false;
    KP.style = o.style === 'hoist' ? 'hoist' : 'keybox';
    KP.onEnter = typeof o.onEnter === 'function' ? o.onEnter : null;
    KP.onClose = typeof o.onClose === 'function' ? o.onClose : null;
    KP.onPress = typeof o.onPress === 'function' ? o.onPress : null;
    clearTimeout(T.kpBusy); clearTimeout(T.kpBad);
    E.kp.dataset.style = KP.style;
    E.kpH.textContent = o.title ? String(o.title) : KP.style === 'hoist' ? '리프트' : '열쇠함';
    E.kpHint.textContent = o.hint ? String(o.hint) : '';
    E.kpHint.hidden = !o.hint;
    E.kp.classList.remove('bad', 'ok', 'busy');
    kpRender();
    KP.open = true;
    E.kp.classList.add('on'); E.kp.inert = false; E.kp.setAttribute('aria-hidden', 'false');
    root.classList.add('has-kp');
  },
  /** 숫자판이 열려 있나 */
  keypadOpen: () => KP.open,
  /** 장소 표시: 새 구역에 들어갈 때 역 안내판 같은 작은 판이 위에서 내려와 ms(기본 2.2초) 머물다 올라감('환승통로', '빈터역').
   *  번호·설명 없이 이름만. null = 바로 치움. 멈춤 동안은 시계가 멈춤. CCTV를 보는 동안은 안 보임 */
  room(text, ms = 2200) {
    ensure();
    cancel(T.room);
    if (!text) { E.room.classList.remove('on'); root.classList.remove('has-room'); return; }
    E.roomT.textContent = String(text);
    E.room.classList.remove('on'); void E.room.offsetWidth; E.room.classList.add('on');
    root.classList.add('has-room');
    T.room = later(() => { E.room.classList.remove('on'); root.classList.remove('has-room'); }, Math.max(600, +ms || 2200));
  },

  /** 추가: 체크포인트에서 다시 시작할 때 화면 위 것들을 전부 치움(설정은 유지) */
  reset() {
    ensure();
    freeze(false);
    ui.subtitle(null); ui.prompt(null); ui.objective(null); ui.toast(null); ui.skipHint(null);
    lastObjShown = '';
    ui.clipboard.close(); ui.journal.hide(); ui.cctv(null); ui.radio('hidden'); setWait(false);   // 손전등 표시는 그대로(game이 상태를 바꿀 때 부름)
    ui.phone.hide(true); PH.isRead = false; PH.time = undefined; E.phone.classList.remove('read', 'reading');
    seedLines();   // 체크포인트에서 다시: 수칙지는 원본을 본 것으로(그 뒤 갈아 끼우면 다시 번짐)
    cancel(T.card0); cancel(T.card1); cancel(T.card2); endChapterCard(); clearTimeout(T.over); clearTimeout(T.why); clearTimeout(T.peek); clearTimeout(T.end);
    E.end.classList.remove('ready');
    // 「막차 이후」: 메모·손·숨·기운·숨은 시점·쪽지·방송 패널·근무일지·끝 카드
    ui.items(null); ui.hand(null); ui.breath(null); ui.stamina(null); ui.hideView(null); ui.note(null); paClose();
    kpClose(false); ui.room(null);   // 방탈출판
    VIS.hint = false;   // '숨 참는 중'은 다음에 참을 때 기기 저장을 다시 봄(본 적 있으면 안 나옴)
    clearTimeout(T.hover); clearTimeout(T.hoverWhy); clearTimeout(T.hend); clearTimeout(T.bhint);
    E.hover.classList.remove('ready', 'why'); E.hend.classList.remove('ready'); E.bhint.classList.remove('on');
    E.peek.classList.remove('on');
    E.card.classList.remove('on'); E.cardP.classList.remove('on');
    E.black.style.transitionDuration = '0ms'; E.black.classList.remove('on');
    E.over.classList.remove('ready', 'why');
    stopCapture(); mountSettings('pause');
    for (const k of Object.keys(E.panels)) panel(k, false);
    root.classList.remove('hud-off', 'is-cctv', 'has-sheet', 'has-items', 'has-pa', 'holding', 'hiding');
    E.dot.classList.remove('aim'); E.prompt.classList.remove('nudge');
    E.load.classList.remove('on'); root.classList.remove('loading');
  },
};

export default ui;
