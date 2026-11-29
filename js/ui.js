// ui.js — 인수인계 / Unclaimed: 게임 화면 위 HTML 오버레이 (UI 담당)
// 모든 정보는 화면 안 물건처럼: 수칙지 클립보드, 근무일지, 손에 든 무전기, 포스트잇, CCTV 화면 표시.
// SPEC의 ui 객체 + 몇 가지 추가(아래 '추가' 표시). DOM은 init()이 #overlay 안에 만든다.
import { CCTV, RULEBOOK } from './const.js';

const SKEY = 'unclaimed.settings.v1';
const DVR_DATE = '2026-11-30'; // CCTV 녹화기 날짜(첫 야간 근무 날 자정 넘어)
const DEF = Object.freeze({ sens: 1, volume: 0.8, subs: true, lowres: true });
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wait = ms => new Promise(r => setTimeout(r, ms));
const num = (v, d) => (Number.isFinite(+v) && v !== '' && v !== null ? +v : d);

function normSettings(s) {
  return {
    sens: clamp(num(s.sens, DEF.sens), 0.3, 2.5),
    volume: clamp(num(s.volume, DEF.volume), 0, 1),
    subs: s.subs !== false,
    lowres: s.lowres !== false,
  };
}
function loadSettings() {
  try {
    const j = JSON.parse(localStorage.getItem(SKEY) || 'null');
    if (j && typeof j === 'object') return normSettings({ ...DEF, ...j });
  } catch (e) { /* 저장소를 못 쓰면 기본값 */ }
  return { ...DEF };
}
function saveSettings() { try { localStorage.setItem(SKEY, JSON.stringify(S)); } catch (e) { /* 무시 */ } }

let S = loadSettings();
const setListeners = new Set();
const T = {};                   // 타이머
const H = {};                   // 패널 버튼 콜백
let root = null, E = {};        // #overlay, 요소 참조
let clipOpen = false, journalOpen = false, lastStruck = new Set();
let subResolve = null, lastPrompt = '', lastObjective = '', cctvT0 = 0;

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
// "[F] 손전등" → <kbd>F</kbd> 손전등
function withKeys(text) { return esc(text).replace(/\[([^\]]{1,8})\]/g, '<kbd>$1</kbd>'); }

// ── 무전기 그림: 24×56 픽셀. [x, y, w, h, 색, class] ──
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
function radioSVG() {
  const r = RADIO_PX.map(([x, y, w, hh, f, c]) => `<rect x="${x}" y="${y}" width="${w}" height="${hh}" fill="${f}"${c ? ` class="${c}"` : ''}/>`).join('');
  return `<svg viewBox="0 0 24 56" preserveAspectRatio="none" aria-hidden="true">${r}</svg>`;
}
const ARROW = '<svg viewBox="0 0 26 14" aria-hidden="true"><path d="M25 8.2C18 6.4 11 8.8 3.2 7M8.4 2.4 2.6 7l6 4.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function settingsControls() {
  return `
    <label>마우스 감도 <input type="range" data-setting="sens" min="0.3" max="2.5" step="0.1"><output data-out="sens"></output></label>
    <label>소리 <input type="range" data-setting="volume" min="0" max="1" step="0.05"><output data-out="volume"></output></label>
    <label><input type="checkbox" data-setting="subs"> 소리 자막 (노크·발소리)</label>
    <label><input type="checkbox" data-setting="lowres"> 어둠 속 저해상도</label>`;
}

const OVERLAY_HTML = `
<div class="u-hud">
  <div class="u-dot"></div>
  <div class="u-objective" role="status" aria-label="할 일"><span></span></div>
  <div class="u-clock" aria-label="시각"></div>
  <div class="u-toast" role="status"></div>
  <div class="u-radio" data-state="hidden" aria-hidden="true">${radioSVG()}</div>
</div>
<div class="u-cctv" aria-hidden="true">
  <div class="cc-ch"><b></b><span></span></div>
  <div class="cc-dt"><span></span><time></time></div>
  <div class="cc-keys"></div>
</div>
<div class="u-sheet u-clip" role="document" aria-label="수칙지" aria-hidden="true">
  <div class="c-board"><div class="c-clip"></div><div class="c-hint"><kbd>Q</kbd> 닫기</div><div class="c-paper"></div></div>
</div>
<div class="u-sheet u-journal" role="document" aria-label="근무일지" aria-hidden="true">
  <div class="j-book"><div class="j-page j-paper j-left"></div><div class="j-page j-paper j-right"></div></div>
</div>
<div class="u-lower"><div class="u-prompt"></div><div class="u-hold"><i></i></div></div>
<div class="u-black"></div>
<div class="u-sub" role="status" aria-live="polite" aria-atomic="true"></div>
<div class="u-card" aria-live="polite"><p></p></div>

<section class="u-panel u-title" aria-labelledby="u-title-h" inert>
  <div class="t-in">
    <p class="t-kick">솔고개역 · 첫 야간 근무</p>
    <h2 id="u-title-h"><span class="br" aria-hidden="true">「</span>인수인계<span class="br" aria-hidden="true">」</span></h2>
    <p class="t-en" lang="en">Unclaimed</p>
    <p class="t-lead">막차가 끊긴 지하철역에서 첫 야간 근무를 섭니다. 선임이 두고 간 수칙지 한 장을 지키며 버티세요.</p>
    <ul class="t-warn" aria-label="콘텐츠 안내">
      <li><b>죽음, 고독사, 무연고 사망</b>을 다룹니다.</li>
      <li>갑자기 놀라는 장면이 <b>한 번</b> 있습니다.</li>
      <li>헤드폰을 권장합니다.</li>
    </ul>
    <p class="u-touch">키보드와 마우스가 있는 컴퓨터에서 해 주세요.</p>
    <button type="button" class="u-btn main" data-act="start">근무 시작</button>
    <p class="t-small">시작하면 마우스가 화면에 붙습니다 · <kbd>Esc</kbd> 멈춤</p>
  </div>
</section>

<section class="u-panel u-pause" aria-labelledby="u-pause-h" inert>
  <div class="p-in">
    <h2 id="u-pause-h">멈춤</h2>
    <div class="p-btns">
      <button type="button" class="u-btn main" data-act="resume">계속하기</button>
      <button type="button" class="u-btn" data-act="restart">처음부터</button>
    </div>
    <div class="p-set" role="group" aria-label="설정">${settingsControls()}</div>
    <p class="p-keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 걷기 · <kbd>Shift</kbd> 빠른 걸음 · <kbd>C</kbd> 웅크리기 · <kbd>F</kbd> 손전등 · <kbd>Q</kbd> 수칙지 · <kbd>E</kbd> 살피기 · <kbd>R</kbd> 누르고 무전</p>
  </div>
</section>

<section class="u-panel u-over" aria-label="근무일지" inert>
  <div class="o-page j-paper"><p class="o-head">야간 근무자</p><ol class="o-names"></ol></div>
  <div class="o-act"><button type="button" class="u-btn main" data-act="retry">다시 하기</button><span><kbd>R</kbd></span></div>
</section>

<section class="u-panel u-end" aria-labelledby="u-end-h" inert>
  <div class="e-in">
    <h2 id="u-end-h"><span class="num"></span> — 여기까지</h2>
    <p class="e-v">수칙 위반 <b class="num"></b>회</p>
    <p class="e-g"></p>
    <p class="e-s">수직 슬라이스. 계속 만드는 중</p>
    <button type="button" class="u-btn main" data-act="again">다시 하기</button>
  </div>
</section>`;

// ── 초기화 ──
function ensure() { if (!root) ui.init(); }

function panel(name, on) {
  const p = E.panels[name];
  if (!p) return;
  if (on) for (const [k, x] of Object.entries(E.panels)) if (k !== name && x.classList.contains('on')) { x.classList.remove('on'); x.inert = true; }
  if (on && name !== 'over') { clearTimeout(T.over); E.over.classList.remove('ready'); }
  p.classList.toggle('on', !!on);
  p.inert = !on;
  const any = Object.values(E.panels).some(x => x.classList.contains('on'));
  root.classList.toggle('modal', any);
  if (on) {
    const b = p.querySelector('.u-btn.main');
    if (b && name !== 'over' && name !== 'title') requestAnimationFrame(() => { try { b.focus({ preventScroll: true }); } catch (e) { /* */ } });
  } else if (p.contains(document.activeElement)) document.activeElement.blur();
}
const isOn = name => !!E.panels?.[name]?.classList.contains('on');

function bindSettings(scope) {
  scope.querySelectorAll('[data-setting]').forEach(inp => {
    if (inp.dataset.uBound) return;
    inp.dataset.uBound = '1';
    const k = inp.dataset.setting;
    const fn = () => setSetting(k, inp.type === 'checkbox' ? inp.checked : +inp.value);
    inp.addEventListener(inp.type === 'checkbox' ? 'change' : 'input', fn);
  });
}
function syncSettings() {
  document.querySelectorAll('[data-setting]').forEach(inp => {
    const k = inp.dataset.setting;
    if (!(k in S)) return;
    if (inp.type === 'checkbox') inp.checked = !!S[k]; else inp.value = S[k];
  });
  document.querySelectorAll('output[data-out]').forEach(o => {
    const k = o.dataset.out;
    o.textContent = k === 'volume' ? Math.round(S.volume * 100) + '%' : k === 'sens' ? S.sens.toFixed(1) : String(S[k] ?? '');
  });
}
function setSetting(k, v) {
  if (!(k in DEF)) return;
  S = normSettings({ ...S, [k]: v });
  syncSettings(); saveSettings(); emitSettings();
}
function emitSettings() { const c = { ...S }; for (const fn of setListeners) { try { fn(c); } catch (e) { console.error(e); } } }

function onKey(e) {
  if (e.code !== 'KeyR' && e.code !== 'Enter') return;
  if (isOn('over')) { // 게임오버 중 R은 무전으로 새지 않게 막는다
    if (e.code === 'KeyR') { e.preventDefault(); e.stopImmediatePropagation(); }
    if (e.code === 'KeyR' && !e.repeat && root.querySelector('.u-over.ready')) act('retry');
  } else if (isOn('end') && e.code === 'KeyR') {
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) act('again');
  }
}

function act(name) {
  switch (name) {
    case 'start': panel('title', false); H.start?.(); break;
    case 'resume': panel('pause', false); H.resume?.(); break;
    case 'restart': panel('pause', false); H.restart?.(); break;
    case 'retry': clearTimeout(T.over); E.over.classList.remove('ready'); panel('over', false); H.retry?.(); break;
    case 'again': panel('end', false); H.again?.(); break;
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
function renderClip(state) {
  const st = { ...RULEBOOK, ...(state || {}) };
  const struckSet = st.struck instanceof Set ? st.struck : new Set(Array.isArray(st.struck) ? st.struck : []);
  const lines = (st.lines || []).map(l => ({ ...l, struck: !!l.struck || struckSet.has(l.n) }));
  const extra = st.extra ? { ...st.extra, struck: !!st.extra.struck || struckSet.has(st.extra.n) } : null;
  const nowStruck = new Set([...lines, ...(extra ? [extra] : [])].filter(l => l.struck).map(l => l.n));

  const p = E.paper;
  p.replaceChildren();
  if (st.title) p.append(h('h3', { class: 'c-title tw' }, sr(st.title), h('span', { 'aria-hidden': 'true' }, typed(st.title, hash(st.title)))));
  if (st.preface) p.append(h('p', { class: 'c-pre tw' }, sr(st.preface), h('span', { 'aria-hidden': 'true' }, typed(st.preface, hash(st.preface)))));
  const ol = h('ol', { class: 'c-rules' });
  for (const l of lines) ol.append(ruleLine(l, st.redNote, l.struck && !lastStruck.has(l.n)));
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
  if (extra) p.append(h('ol', { class: 'c-rules c-extra' }, ruleLine(extra, st.redNote, extra.struck && !lastStruck.has(extra.n))));
  lastStruck = nowStruck;
}

// ── 근무일지 ──
const nameOf = n => (typeof n === 'string' ? { name: n, red: false } : { name: n?.name ?? '', red: !!n?.red });

// ── 공개 API ──
export const ui = {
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
      radio: q('.u-radio'), cctv: q('.u-cctv'), ccCh: q('.cc-ch b'), ccLabel: q('.cc-ch span'), ccDate: q('.cc-dt span'), ccTime: q('.cc-dt time'), ccKeys: q('.cc-keys'),
      clip: q('.u-clip'), paper: q('.c-paper'), journal: q('.u-journal'), jL: q('.j-left'), jR: q('.j-right'),
      lower: q('.u-lower'), prompt: q('.u-prompt'), hold: q('.u-hold'), black: q('.u-black'), sub: q('.u-sub'),
      card: q('.u-card'), cardP: q('.u-card p'), over: q('.u-over'), oNames: q('.o-names'),
      endTime: q('.u-end h2 .num'), endV: q('.e-v .num'), endG: q('.e-g'),
    };
    E.panels = { title: q('.u-title'), pause: q('.u-pause'), over: E.over, end: q('.u-end') };
    root.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) act(b.dataset.act); });
    addEventListener('keydown', onKey, true);
    try {
      if (matchMedia('(hover: none) and (pointer: coarse)').matches) document.documentElement.classList.add('touch');
    } catch (e) { /* */ }
    bindSettings(document);
    syncSettings();
    return ui;
  },

  /** 시작 화면. onStart는 '근무 시작' 클릭(사용자 제스처) 안에서 불림. ui.title(false) = 닫기 */
  title(onStart) {
    ensure();
    if (onStart === false || onStart === null) { panel('title', false); return; }
    H.start = onStart;
    panel('title', true);
  },

  /** 자막. src: phone|voice|radio|sound. ms 생략 시 글자 수로. 끝나면 resolve하는 Promise */
  subtitle(text, { speaker, src = 'voice', ms } = {}) {
    ensure();
    void speaker; // 누가 말하는지는 일부러 보여 주지 않는다
    // 소리 자막을 끈 상태: 소리 자막은 없던 일로(떠 있던 대사 자막과 그 타이머·Promise는 건드리지 않음)
    if (text && src === 'sound' && !S.subs) return wait(ms ?? Math.max(1800, 1100 + [...String(text)].length * 85));
    clearTimeout(T.sub);
    if (subResolve) { const r = subResolve; subResolve = null; r(); }
    if (!text) { E.sub.classList.remove('on'); return Promise.resolve(); }
    const t = String(text);
    const dur = ms ?? Math.max(1800, 1100 + [...t].length * 85);
    E.sub.className = 'u-sub src-' + src;
    E.sub.replaceChildren();
    const pre = src === 'phone' ? '[전화]' : src === 'radio' ? '[무전]' : '';
    if (pre) E.sub.append(h('span', { class: 'src' }, pre));
    E.sub.append(src === 'sound' && !/^\(.*\)$/.test(t) ? `(${t})` : t);
    void E.sub.offsetWidth;
    E.sub.classList.add('on');
    return new Promise(res => {
      subResolve = res;
      if (Number.isFinite(dur) && dur > 0) T.sub = setTimeout(() => { E.sub.classList.remove('on'); subResolve = null; res(); }, dur);
    });
  },

  /** 상호작용 안내. '문 열기' → [E] 문 열기, 'Q 수칙지'처럼 앞에 키를 쓰면 그 키. {key, text}도 됨. null = 숨김 */
  prompt(label) {
    ensure();
    if (!label) { lastPrompt = ''; E.prompt.classList.remove('on'); ui.hold(0); return; }
    let key = 'E', text = label;
    if (typeof label === 'object') { key = label.key || 'E'; text = label.text || ''; }
    else {
      const m = /^(Esc|Shift|Space|Enter|Tab|[A-Z0-9])\s+(.+)$/i.exec(String(label).trim());
      if (m) { key = m[1].length === 1 ? m[1].toUpperCase() : m[1]; text = m[2]; }
    }
    const sig = key + '|' + text;
    if (sig !== lastPrompt) { lastPrompt = sig; E.prompt.replaceChildren(h('kbd', null, key), text); }
    E.prompt.classList.add('on');
  },
  /** 꾹 누르기 진행 막대 0..1 (0이나 null이면 숨김) */
  hold(v) {
    ensure();
    const x = clamp(+v || 0, 0, 1);
    E.hold.style.setProperty('--v', x);
    E.hold.classList.toggle('on', x > 0);
  },

  /** 왼쪽 위 포스트잇 한 줄. null = 숨김 */
  objective(text) {
    ensure();
    if (!text) { lastObjective = ''; E.obj.classList.remove('on', 'new'); return; }
    if (text === lastObjective && E.obj.classList.contains('on')) return;
    lastObjective = text;
    E.objT.textContent = text;
    E.obj.classList.remove('new'); void E.obj.offsetWidth;
    E.obj.classList.add('on', 'new');
  },

  /** 오른쪽 위 시각. ''/null = 숨김 */
  clock(text) {
    ensure();
    E.clock.textContent = text || '';
    E.clock.classList.toggle('on', !!text);
  },

  clipboard: {
    /** state = { lines:[{n,text,font,struck}], preface, title, stamp, redNote:{line,text}, extra?:{n,text,font} }.
     *  struck은 줄마다 또는 state.struck(Set|배열)로. 새로 그어진 줄은 빨간 펜이 그어지는 애니메이션. 열린 채 다시 부르면 갱신 */
    open(state) {
      ensure();
      renderClip(state);
      clipOpen = true;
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
    /** 추가: 닫힌 상태에서도 내용만 갱신 */
    update(state) { ensure(); renderClip(state); },
  },

  journal: {
    /** { title, rows:[{time,text}], names:[{name,red}] } — 왼쪽(앞장)은 이름, 오른쪽은 시각·내용 */
    show({ title = '근무일지', rows = [], names = [] } = {}) {
      ensure();
      E.jL.replaceChildren(
        h('p', { class: 'j-title' }, title),
        h('p', { class: 'j-label' }, '근무자'),
        h('ol', { class: 'j-names' }, names.map(nameOf).map(n => h('li', { class: n.red ? 'red' : null }, n.name))));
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
    isOpen: () => journalOpen,
  },

  /** 'hidden'|'idle'|'rx'|'tx' */
  radio(state) {
    ensure();
    E.radio.dataset.state = ['idle', 'rx', 'tx'].includes(state) ? state : 'hidden';
  },

  /** { ch, label, time, date? } | null. 국내 방범 녹화기(DVR) 화면 표시: 왼쪽 위 "CH02  B1 대합실", 오른쪽 위 "2026-11-30  00:40:12".
   *  time이 'HH:MM'이면 초가 흘러감(분도 넘어감). 채널 안내는 1 2 3 5 (4는 없음) */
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
      '<span class="gap"></span>채널 · <b>E</b> 나가기';
    if (!cctvT0) cctvT0 = performance.now();
    const base = String(info.time ?? '');
    const m = /^(\d{1,2}):(\d{2})$/.exec(base);
    const tick = () => {
      if (m) {
        const t = (+m[1] * 3600 + +m[2] * 60 + Math.floor((performance.now() - cctvT0) / 1000)) % 86400;
        const p2 = v => String(v).padStart(2, '0');
        E.ccTime.textContent = `${p2(Math.floor(t / 3600))}:${p2(Math.floor(t / 60) % 60)}:${p2(t % 60)}`;
      } else E.ccTime.textContent = base;
    };
    tick(); T.cctv = setInterval(tick, 250);
    E.cctv.classList.add('on'); root.classList.add('is-cctv');
  },

  /** 검은 화면 가운데 큰 글씨. 페이드인 → 머묾 → 페이드아웃. 끝나면 resolve */
  timeCard(text, ms = 3200) {
    ensure();
    clearTimeout(T.card1); clearTimeout(T.card2); clearTimeout(T.card0);
    const fd = Math.round(clamp(ms * 0.28, 200, 1000));
    E.cardP.style.setProperty('--fd', fd + 'ms');
    E.cardP.replaceChildren(withNums(text));
    E.cardP.classList.remove('on');
    E.card.classList.add('on');
    T.card0 = setTimeout(() => E.cardP.classList.add('on'), 60);
    return new Promise(res => {
      T.card1 = setTimeout(() => E.cardP.classList.remove('on'), Math.max(fd, ms - fd));
      T.card2 = setTimeout(() => { E.card.classList.remove('on'); res(); }, ms);
    });
  },

  /** 화면 전체 검게(on) / 다시 보이게. ms 동안 전환, 끝나면 resolve */
  fadeBlack(on, ms = 700) {
    ensure();
    E.black.style.transitionDuration = Math.max(0, ms) + 'ms';
    E.black.classList.toggle('on', !!on);
    return wait(ms);
  },

  /** 게임오버: 검은 배경에 근무일지 한 장, 앞사람 이름 아래 '김지우'가 빨갛게 써짐 → 1.5초 뒤 다시 하기(R) */
  gameOver({ names = [], self = '김지우' } = {}, onRetry) {
    ensure();
    H.retry = onRetry;
    clearTimeout(T.over);
    E.over.classList.remove('ready');
    const chars = [...String(self)];
    const me = h('li', { class: 'red self' }, sr(self), ...chars.map((c, i) =>
      h('span', { class: 'w', 'aria-hidden': 'true', style: `--i:${i};rotate:${(((hash(c + i) % 7) - 3) * 1.1).toFixed(1)}deg;translate:0 ${(((hash(i + c) % 5) - 2) * 0.03).toFixed(2)}em` }, c)));
    E.oNames.replaceChildren(...names.map(nameOf).map(n => h('li', { class: n.red ? 'red' : null }, n.name)), me);
    // 다시 그리면 애니메이션이 처음부터
    E.oNames.querySelectorAll('.w').forEach(w => { w.style.animation = 'none'; void w.offsetWidth; w.style.animation = ''; });
    panel('over', true);
    const done = 1400 + chars.length * 500 + 420;
    T.over = setTimeout(() => {
      E.over.classList.add('ready');
      const b = E.over.querySelector('.u-btn');
      try { b.focus({ preventScroll: true }); } catch (e) { /* */ }
    }, done + 1500);
  },

  /** 수직 슬라이스 끝 카드 */
  endCard({ violations = 0, time = '02:40' } = {}, onRestart) {
    ensure();
    H.again = onRestart;
    const v = Math.max(0, violations | 0);
    E.endTime.textContent = time;
    E.endV.textContent = v;
    E.endG.textContent = ['손님은 아직 승강장 끝에 서 있습니다.', '손님은 개찰구 안쪽에서 역무실 쪽을 보고 있습니다.', '손님은 역무실 유리창 바로 밖에 서 있습니다.'][Math.min(v, 2)];
    panel('end', true);
  },

  /** 멈춤. handlers = { resume, restart } (한 번 주면 기억함). 버튼을 누르면 패널을 닫고 콜백 */
  pause(on, handlers) {
    ensure();
    if (handlers) { if (handlers.resume) H.resume = handlers.resume; if (handlers.restart) H.restart = handlers.restart; }
    syncSettings();
    panel('pause', on);
  },
  isPaused: () => isOn('pause'),

  /** 현재 설정 사본 { sens, volume, subs, lowres } */
  get settings() { return { ...S }; },
  /** 설정이 바뀔 때마다 fn(settings). 등록 즉시 한 번 불러 저장된 값을 알려 줌. 해제 함수를 돌려줌 */
  onSettings(fn) {
    if (typeof fn !== 'function') return () => {};
    setListeners.add(fn);
    try { fn({ ...S }); } catch (e) { console.error(e); }
    return () => setListeners.delete(fn);
  },
  /** 추가: 코드에서 설정 바꾸기 */
  setSettings(partial = {}) { S = normSettings({ ...S, ...partial }); syncSettings(); saveSettings(); emitSettings(); },

  /** 조작 안내 짧게. '[F] 손전등'처럼 대괄호는 키 모양 */
  toast(text, ms = 2600) {
    ensure();
    clearTimeout(T.toast);
    if (!text) { E.toast.classList.remove('on'); return; }
    E.toast.innerHTML = withKeys(text);
    E.toast.classList.add('on');
    T.toast = setTimeout(() => E.toast.classList.remove('on'), ms);
  },

  /** 추가: 가운데 점 */
  crosshair(on) { ensure(); E.dot.classList.toggle('off', !on); },
  /** 추가: HUD(포스트잇·시계·무전기·점) 전체 보이기/숨기기 — 인트로 검은 화면 등 */
  hud(on) { ensure(); root.classList.toggle('hud-off', !on); },
  /** 추가: 체크포인트에서 다시 시작할 때 화면 위 것들을 전부 치움(설정은 유지) */
  reset() {
    ensure();
    ui.subtitle(null); ui.prompt(null); ui.objective(null); ui.toast(null);
    ui.clipboard.close(); ui.journal.hide(); ui.cctv(null); ui.radio('hidden');
    clearTimeout(T.card0); clearTimeout(T.card1); clearTimeout(T.card2); clearTimeout(T.over);
    E.card.classList.remove('on'); E.cardP.classList.remove('on');
    E.black.style.transitionDuration = '0ms'; E.black.classList.remove('on');
    E.over.classList.remove('ready');
    for (const k of Object.keys(E.panels)) panel(k, false);
    root.classList.remove('hud-off', 'is-cctv', 'has-sheet');
    E.dot.classList.remove('off');
  },
};

export default ui;
