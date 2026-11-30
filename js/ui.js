// ui.js — 인수인계 / Unclaimed: 게임 화면 위 HTML 오버레이 (UI 담당)
// 모든 정보는 화면 안 물건처럼: 수칙지 클립보드, 근무일지, 손에 든 무전기, 포스트잇, CCTV 화면 표시.
// API는 SPEC.md의 ui 계약(라운드 1·2·3 추가 포함) + 몇 가지 추가(아래 '추가' 표시). DOM은 init()이 #overlay 안에 만든다.
// 장 데이터(CCTV 채널, 수칙지, '일곱 줄')는 import하지 않고 ui.useChapter(chapter.data)로 받는다(게임이 init 전에 부름)
let CCTV = [], RULEBOOK = { lines: [] }, SEVEN_LINES = { quote: '', mark: '' };
import { KEYMAP, REBINDABLE, canBind, setBindings, bindingOf, defaultBindingOf, keyLabel } from './input.js';

const SKEY = 'unclaimed.settings.v1';
const DVR_DATE = '2026-11-30'; // CCTV 녹화기 날짜(첫 야간 근무 날 자정 넘어)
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
const LETTER_ACT = { W: 'forward', A: 'left', S: 'back', D: 'right', C: 'crouch', F: 'light', Q: 'rules', E: 'use', R: 'radio' };
const remapKey = k => (LETTER_ACT[k] ? K(LETTER_ACT[k]) : k);
// "[F] 손전등" → <kbd>F</kbd> 손전등. "[WASD]"처럼 기본 글자만 모이면 한 자씩 지금 키로
function withKeys(text) {
  return esc(text).replace(/\[([^\]]{1,8})\]/g, (m, k) => {
    if (/^[WASDCFQER]{2,4}$/.test(k)) return [...k].map(c => `<kbd>${esc(remapKey(c))}</kbd>`).join('');
    return `<kbd>${esc(remapKey(k))}</kbd>`;
  });
}
// 할 일·안내 글씨의 "(Q)", "(R 송신)" 같은 키 표시도 지금 키로 (기본값이면 그대로)
const remapParen = t => String(t).replace(/\(([CFQER])(?=[\s)])/g, (m, k) => `(${remapKey(k)}`);
function syncKeys() {
  if (!root) return;
  document.querySelectorAll('[data-k]').forEach(el => { const l = K(el.dataset.k); if (l && el.textContent !== l) el.textContent = l; });
  document.querySelectorAll('[data-bind]').forEach(b => {
    const a = b.dataset.bind, code = bindingOf(a), changed = code !== defaultBindingOf(a);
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
const ARROW = '<svg viewBox="0 0 26 14" aria-hidden="true"><path d="M25 8.2C18 6.4 11 8.8 3.2 7M8.4 2.4 2.6 7l6 4.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// 소리 자막 방향 표시(글꼴에 기대지 않게 SVG)
const DIR = d => `<svg class="dir" viewBox="0 0 18 10" role="img" aria-label="${d < 0 ? '왼쪽에서' : '오른쪽에서'}"><path d="${d < 0 ? 'M17 5H2M6 1 2 5l4 4' : 'M1 5h15M12 1l4 4-4 4'}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// ── 설정 컨트롤 (멈춤 메뉴·시작 화면 설정이 같은 DOM을 같이 씀. 페이지 아래 설정은 같은 틀로 한 벌 더) ──
const KEY_NAMES = { forward: '앞으로', back: '뒤로', left: '왼쪽', right: '오른쪽', brisk: '빠른 걸음', crouch: '웅크리기', light: '손전등', rules: '수칙지', use: '살피기 · 문', radio: '무전 (누르고)' };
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
      <div class="k-grid">${REBINDABLE.map(a => `<div class="k-row"><span class="s-n">${KEY_NAMES[a]}</span><button type="button" class="k-btn" data-bind="${a}" data-label="${KEY_NAMES[a]}"><kbd></kbd></button></div>`).join('')}</div>
      <p class="k-msg" role="status" aria-live="polite">바꿀 행동을 누른 다음 새 키를 누르세요. <kbd>Esc</kbd> 취소</p>
    </fieldset>
  </div>
  <p class="s-foot"><button type="button" class="u-link" data-act="keys" aria-expanded="false">조작 키 바꾸기</button><button type="button" class="u-link" data-act="keysReset" hidden>기본 키로</button></p>` : ''}`;
}

const KEYS_LINE = [
  '<kbd data-k="forward">W</kbd><kbd data-k="left">A</kbd><kbd data-k="back">S</kbd><kbd data-k="right">D</kbd> 걷기', '<kbd data-k="brisk">Shift</kbd> 빠른 걸음',
  '<kbd data-k="crouch">C</kbd> 웅크리기', '<kbd data-k="light">F</kbd> 손전등', '<kbd data-k="rules">Q</kbd> 수칙지', '<kbd data-k="use">E</kbd> 살피기', '<kbd data-k="radio">R</kbd> 누르고 무전',
].map(x => `<span class="kk">${x}</span>`).join(' · ');

// 가운데 점: 8×8 게임 픽셀 격자. 가운데 2×2 점 + 상호작용 대상이 잡히면 픽셀 고리
const DOT_SVG = '<svg viewBox="0 0 8 8" aria-hidden="true"><path class="ring" d="M2 0h4v1H2zM1 1h1v1H1zM6 1h1v1H6zM0 2h1v4H0zM7 2h1v4H7zM1 6h1v1H1zM6 6h1v1H6zM2 7h4v1H2z"/><path class="pip" d="M3 3h2v2H3z"/></svg>';
const LOADING_TEXT = '역 불을 켜는 중…';

const OVERLAY_HTML = `
<div class="u-load" role="status" aria-live="polite"><i class="u-tube" aria-hidden="true"></i><p></p></div>
<div class="u-hud">
  <div class="u-dot">${DOT_SVG}</div>
  <div class="u-objective" role="status" aria-label="할 일"><span></span></div>
  <div class="u-clock" aria-label="시각"></div>
  <div class="u-toast" role="status"></div>
  <div class="u-radio" data-state="hidden" aria-hidden="true">${pixSVG(RADIO_PX, 24, 56)}</div>
  <div class="u-flash" data-state="hidden" aria-hidden="true">${pixSVG(FLASH_PX, 20, 11)}</div>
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
<div class="u-lower"><div class="u-prompt"></div><div class="u-hold"><i></i></div></div>
<div class="u-black"></div>
<div class="u-wait" aria-hidden="true"><p><span class="w-t">화면을 클릭하면 계속합니다</span><span class="w-k"><kbd>Esc</kbd> 메뉴</span></p></div>
<div class="u-subs">
  <div class="u-cap" role="status" aria-live="polite" aria-atomic="true"></div>
  <div class="u-sub" role="status" aria-live="polite" aria-atomic="true"></div>
</div>
<div class="u-card" aria-live="polite"><p></p></div>
<div class="u-skip" aria-hidden="true"><span><kbd data-k="use">E</kbd> 길게 눌러 건너뛰기</span><i><b></b></i></div>
<p class="u-say sr" role="status" aria-live="assertive"></p>

<section class="u-panel u-title" aria-labelledby="u-title-h" inert>
  <div class="t-in">
    <p class="t-kick">솔고개역 · 첫 야간 근무</p>
    <h2 id="u-title-h"><span class="br" aria-hidden="true">「</span>인수인계<span class="br" aria-hidden="true">」</span></h2>
    <p class="t-en" lang="en">Unclaimed</p>
    <p class="t-lead">막차가 끊긴 지하철역에서 첫 야간 근무를 섭니다. 선임이 두고 간 수칙지 한 장을 지키며 버티세요.</p>
    <ul class="t-warn" aria-label="콘텐츠 안내">
      <li><b>죽음, 고독사, 무연고 사망</b>을 다룹니다.</li>
      <li>갑자기 놀라는 장면이 <b>한 번</b> 있습니다.</li>
      <li><b>깜빡이는 조명</b>과 <b>화면 번쩍임</b>이 있습니다.</li>
      <li class="t-calm">설정에서 ‘깜빡임 줄이기’를 켜면 약해집니다.</li>
      <li>헤드폰을 권장합니다.</li>
      <li class="t-calm">소리 없이 할 때는 설정에서 ‘효과음 자막’을 켜세요.</li>
    </ul>
    <p class="u-touch">키보드와 마우스가 있는 컴퓨터에서 해 주세요.</p>
    <div class="t-btns">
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
    <p class="p-keys">${KEYS_LINE}</p>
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
      <p class="e-row e-hook" hidden><span class="e-time tw" aria-hidden="true"></span><span class="e-txt tw" aria-hidden="true"></span><span class="e-pen" aria-hidden="true">${ARROW}<span class="e-pw"></span></span><span class="sr e-hsr"></span></p>
      <p class="e-sign"><span class="e-lbl">근무자</span><span class="e-name"></span></p>
    </div>
    <div class="e-act"><button type="button" class="u-btn main" data-act="again">다시 하기</button><span><kbd data-k="radio">R</kbd></span></div>
  </div>
  <p class="e-s"></p>
</section>`;

// ── 초기화 ──
function ensure() { if (!root) ui.init(); }

function panel(name, on) {
  const p = E.panels[name];
  if (!p) return;
  if (on) for (const [k, x] of Object.entries(E.panels)) if (k !== name && x.classList.contains('on')) { x.classList.remove('on'); x.inert = true; }
  if (on && name !== 'over') { clearTimeout(T.over); E.over.classList.remove('ready'); }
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
    if (b && name !== 'over' && name !== 'title' && name !== 'end') requestAnimationFrame(() => { try { b.focus({ preventScroll: true }); } catch (e) { /* */ } });
  } else if (p.contains(document.activeElement)) document.activeElement.blur();
}
const isOn = name => !!E.panels?.[name]?.classList.contains('on');

// ── 모달: 멈춤·설정·게임오버·끝 카드가 열려 있는 동안 페이지의 나머지는 inert, Tab은 패널 안에서 돈다 ──
// 시작 화면은 모달이 아니다(페이지 아래 설정·소개를 같이 읽을 수 있게)
const MODAL = ['pause', 'set', 'over', 'end'];
let inerted = [];
const activeModal = () => { for (const k of MODAL) if (isOn(k)) return E.panels[k]; return null; };
function updateModal() {
  for (const el of inerted) el.inert = false;
  inerted = [];
  const p = activeModal();
  if (!p) return;
  for (let node = p; node && node.parentElement && node !== document.body; node = node.parentElement) {
    for (const sib of node.parentElement.children) {
      if (sib === node || sib.inert || /^(SCRIPT|STYLE|LINK|META|NOSCRIPT)$/.test(sib.tagName)) continue;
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
  if (!list.length) { e.preventDefault(); return true; }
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
  keyMsg(other ? `${esc(KEY_NAMES[a])} ↔ ${esc(KEY_NAMES[other])} 키를 맞바꿨습니다.` : `${esc(KEY_NAMES[a])}: <kbd>${esc(keyLabel(code))}</kbd>`);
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
    case 'keys': keysView(E.pset.querySelector('.s-keys')?.hidden); break;
    case 'keysReset': stopCapture(); setSetting('keys', {}); keyMsg('기본 키로 돌렸습니다.'); break;
    case 'bind': if (el) { if (capBtn === el) { stopCapture(); keyMsg('그대로 둡니다.'); } else startCapture(el); } break;
  }
}

// ── 수칙지 ──
function ruleLine(l, red, fresh) {
  const font = l.font || 'typewriter';
  const kind = font === 'laser' ? 'laser' : font === 'redpen' ? 'pen' : 'tw';
  const seed = hash(l.n + l.text);
  const li = h('li', { class: `c-line ${kind}${l.struck ? ' struck' : ''}${fresh ? ' fresh' : ''}`, 'data-n': l.n });
  const n = h('span', { class: 'c-n', 'aria-hidden': 'true' }, kind === 'tw' ? typed(l.n + '.', seed ^ 7) : l.n + '.');
  const ink = h('span', { class: 'ink', 'aria-hidden': 'true' }, kind === 'tw' ? typed(l.text, seed) : l.text);
  li.style.marginLeft = kind === 'tw' ? (((seed % 9) - 4) * 0.018).toFixed(3) + 'em' : '';
  li.append(n, h('span', { class: 'c-t' }, sr(`${l.n}. ${l.text}${l.struck ? ' (빨간 줄로 그어짐)' : ''}`), ink));
  if (red && red.line === l.n && red.text) {
    const note = h('span', { class: 'c-red', role: 'note' });
    note.innerHTML = ARROW;
    note.append(red.text);
    li.append(note);
  }
  return li;
}
// 닫힌 채 갱신된 것(새로 그어진 줄, 새로 생긴 여덟째 줄)은 다음에 열 때 보이게 움직인다
function renderClip(state) {
  const st = { ...RULEBOOK, ...(state || {}) };
  const struckSet = st.struck instanceof Set ? st.struck : new Set(Array.isArray(st.struck) ? st.struck : []);
  const lines = (st.lines || []).map(l => ({ ...l, struck: !!l.struck || struckSet.has(l.n) }));
  const extra = st.extra ? { ...st.extra, struck: !!st.extra.struck || struckSet.has(st.extra.n) } : null;
  const all = [...lines, ...(extra ? [extra] : [])];
  // 줄이 풀리면(체크포인트 복원 등) 다시 그어질 때 또 보이게
  for (const n of [...seenStruck]) if (!all.some(l => l.n === n && l.struck)) seenStruck.delete(n);
  if (!extra) seenExtra = 0;

  const p = E.paper;
  p.replaceChildren();
  if (st.title) p.append(h('h3', { class: 'c-title tw' }, sr(st.title), h('span', { 'aria-hidden': 'true' }, typed(st.title, hash(st.title)))));
  if (st.preface) p.append(h('p', { class: 'c-pre tw' }, sr(st.preface), h('span', { 'aria-hidden': 'true' }, typed(st.preface, hash(st.preface)))));
  const ol = h('ol', { class: 'c-rules' });
  for (const l of lines) ol.append(ruleLine(l, st.redNote, l.struck && !seenStruck.has(l.n)));
  p.append(ol);
  if (st.stamp) {
    const m = /^([\d.\s]*)(.*)$/.exec(String(st.stamp).trim());
    const date = (m[1] || '').trim(), who = (m[2] || '').trim();
    const sealTop = who.endsWith('역장') ? who.slice(0, -2) || who : who;
    p.append(h('div', { class: 'c-stamp tw' },
      sr(st.stamp + ' (직인)'),
      date && h('span', { 'aria-hidden': 'true' }, typed(date, hash(date))),
      who && h('span', { 'aria-hidden': 'true' }, typed(who, hash(who))),
      h('span', { class: 'seal', 'aria-hidden': 'true' }, h('b', null, sealTop), h('b', null, who.endsWith('역장') ? '역장인' : '인'))));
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
function markClipSeen() {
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

// ── 자막 ──
// 대사 줄(.u-sub) 하나 + 소리 줄(.u-cap) 하나. 대사끼리는 우선순위: 전화·무전 > 목소리.
// 낮은 줄은 높은 줄을 덮지 않고 기다렸다가, 높은 줄이 끝났을 때 자기 시간이 남아 있으면 남은 만큼만 나온다.
const PRI = { phone: 2, radio: 2, voice: 1 };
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
  const tag = L.src === 'phone' ? '[전화]' : L.src === 'radio' ? '[무전]' : '';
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

// ── 공개 API ──
export const ui = {
  /** 추가(장 나누기): 장 데이터 { CCTV, RULEBOOK, SEVEN_LINES } — 채널 안내·수칙지 기본값·게임오버 '일곱 줄'이 이걸 씀. 빠진 이름은 그대로 둠 */
  useChapter(d = {}) {
    if (d.CCTV) CCTV = d.CCTV;
    if (d.RULEBOOK) RULEBOOK = d.RULEBOOK;
    if (d.SEVEN_LINES) SEVEN_LINES = d.SEVEN_LINES;
    return ui;
  },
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
    };
    E.panels = { title: q('.u-title'), set: q('.u-set'), pause: q('.u-pause'), over: E.over, end: E.end };
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-act], [data-bind]');
      if (!b) return;
      if (b.dataset.bind) act('bind', b); else act(b.dataset.act, b);
    });
    addEventListener('keydown', onKey, true);
    try {
      if (matchMedia('(hover: none) and (pointer: coarse)').matches) document.documentElement.classList.add('touch');
    } catch (e) { /* */ }
    // 페이지 아래 설정: 같은 틀로 채움(키 바꾸기는 게임 화면 안에서만)
    document.querySelectorAll('[data-u-settings]').forEach(el => { if (!el.querySelector('[data-setting]')) el.innerHTML = settingsControls('pg', false); });
    bindSettings(document);
    syncSettings();
    syncKeys();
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
    panel('title', true);
  },

  /** 자막. text, { speaker, src:'voice'|'radio'|'phone'|'sound', ms, where, dir }. ms 생략 시 글자 수로. 끝나면(또는 밀려서 버려지면) resolve.
   *  우선순위 radio·phone > voice. sound는 다른 줄(.u-cap), 설정 subs가 꺼져 있으면 안 보임.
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
    E.objT.textContent = remapParen(text);
    E.obj.classList.remove('new'); void E.obj.offsetWidth;
    E.obj.classList.add('on', 'new');
    if (text !== lastObjShown && root.classList.contains('is-cctv')) ui.toast('할 일 · ' + remapParen(text), 2400);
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
      root.classList.toggle('has-sheet', journalOpen);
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
      root.classList.toggle('has-sheet', clipOpen);
    },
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
   *  (02:40 문을 열어 버림: 여덟째 줄은 가짜였다 — 설명하지 않음). info === null = 닫기 */
  gameOver(info, onRetry) {
    ensure();
    clearTimeout(T.over); clearTimeout(T.why);
    E.over.classList.remove('ready', 'why');
    if (info === null) { panel('over', false); return; }
    const { names = [], self = '김지우', rule, quick, seven } = info || {};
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
    const ln = !seven && rule != null ? ruleLineOf(rule) : null;
    E.oWhy.replaceChildren(...(seven ? [sevenSlip()] : ln ? [h('span', { class: 'o-n' }, `수칙 ${ln.n}`), ' — ', ruleShort(ln)] : []));
    E.over.classList.toggle('seven', !!seven);
    // 다시 그리면 애니메이션이 처음부터
    E.over.querySelectorAll('.o-page, .w, .d').forEach(w => { w.style.animation = 'none'; void w.offsetWidth; w.style.animation = ''; });
    panel('over', true);
    const whyAt = done + tm.why;
    if (ln || seven) T.why = setTimeout(() => E.over.classList.add('why'), whyAt);
    // 일곱 줄: 밑줄이 다 그어진 뒤에 다시 하기
    const readyAt = seven ? Math.max(done + tm.ready, whyAt + SEVEN_UL.at + SEVEN_UL.dur + 300) : done + tm.ready;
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
   *  info = { rows, hook?, time?(마지막 줄 시각), playTime?, self? } — rows·hook은 game이 const.js ENDCARD를 넘김(UI는 const를 다시 읽지 않음) */
  endCard({ rows, hook, time, playTime, self = '김지우' } = {}, onRestart) {
    ensure();
    H.again = onRestart;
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
      const hookAt = writeEnd + TM.hookGap, penAt = hookAt + TM.pen;
      E.hookTime.replaceChildren(typed(hk.time ?? '', hash('t' + hk.time)));
      E.hookTxt.replaceChildren(typed(hk.text ?? '', hash(hk.text)));
      E.hookPen.textContent = hk.pen ?? '';
      E.hookSr.textContent = `${hk.time ?? ''} ${hk.text ?? ''} (흐린 타자 글씨)${hk.pen ? ` — 빨간 펜으로: ${hk.pen}` : ''}`;
      E.hook.style.setProperty('--hook-at', hookAt + 'ms');
      E.hook.style.setProperty('--pen-at', penAt + 'ms');
      E.hook.style.setProperty('--pen-w', TM.penW + 'ms');
      E.hook.dataset.hookAt = hookAt; E.hook.dataset.penAt = penAt;
      doneAt = Math.max(doneAt, penAt + TM.penW + TM.after);
    }
    E.endS.textContent = '수직 슬라이스 · 계속 만드는 중' + (playTime ? ` · 플레이 ${playTime}` : '');
    E.end.querySelectorAll('.w, .e-page, .e-act, .e-hook .tw, .e-pen').forEach(w => { w.style.animation = 'none'; void w.offsetWidth; w.style.animation = ''; });
    clearTimeout(T.end); E.end.classList.remove('ready');
    panel('end', true);
    // 다 써진 뒤에 '다시 하기'(그 전엔 R도 안 먹음 — 끝나는 순간 무전 키를 누르고 있다가 넘겨 버리지 않게)
    T.end = setTimeout(() => {
      E.end.classList.add('ready');
      try { E.end.querySelector('.u-btn').focus({ preventScroll: true }); } catch (e) { /* */ }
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
  /** 추가: 체크포인트에서 다시 시작할 때 화면 위 것들을 전부 치움(설정은 유지) */
  reset() {
    ensure();
    freeze(false);
    ui.subtitle(null); ui.prompt(null); ui.objective(null); ui.toast(null); ui.skipHint(null);
    lastObjShown = '';
    ui.clipboard.close(); ui.journal.hide(); ui.cctv(null); ui.radio('hidden'); setWait(false);   // 손전등 표시는 그대로(game이 상태를 바꿀 때 부름)
    cancel(T.card0); cancel(T.card1); cancel(T.card2); clearTimeout(T.over); clearTimeout(T.why); clearTimeout(T.peek); clearTimeout(T.end);
    E.end.classList.remove('ready');
    E.peek.classList.remove('on');
    E.card.classList.remove('on'); E.cardP.classList.remove('on');
    E.black.style.transitionDuration = '0ms'; E.black.classList.remove('on');
    E.over.classList.remove('ready', 'why');
    stopCapture(); mountSettings('pause');
    for (const k of Object.keys(E.panels)) panel(k, false);
    root.classList.remove('hud-off', 'is-cctv', 'has-sheet');
    E.dot.classList.remove('aim'); E.prompt.classList.remove('nudge');
    E.load.classList.remove('on'); root.classList.remove('loading');
  },
};

export default ui;
