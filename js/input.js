// 인수인계 / Unclaimed — 입력 (키보드, 마우스 포인터 락, 방향키 시점)
// 키 이름(code) → 행동 이름. 게임은 행동 이름만 본다.
// 키 재설정: setBindings({ 행동: code }) — 바꾼 것만 넘긴다. KEYMAP은 같은 객체를 고쳐 쓰므로 import한 KEYMAP을 들고 있어도 늘 최신.
const DEFAULT_KEYMAP = Object.freeze({
  forward: ['KeyW'], back: ['KeyS'], left: ['KeyA'], right: ['KeyD'],
  lookLeft: ['ArrowLeft'], lookRight: ['ArrowRight'], lookUp: ['ArrowUp'], lookDown: ['ArrowDown'],
  brisk: ['ShiftLeft', 'ShiftRight'], crouch: ['KeyC'], light: ['KeyF'], rules: ['KeyQ'],
  use: ['KeyE'], radio: ['KeyR'], pause: ['Escape'],
  breath: ['Space'], throw: ['KeyG'],                 // 「막차 이후」(hunt): 숨 참기(누르고 있기)·던지기(마우스 왼쪽도)
  ch1: ['Digit1', 'Numpad1'], ch2: ['Digit2', 'Numpad2'], ch3: ['Digit3', 'Numpad3'], ch5: ['Digit5', 'Numpad5'], // CCTV 4번은 없음
});
export const KEYMAP = {};
const ACTION = {};
// 설정에서 바꿀 수 있는 행동(순서 = 설정 화면 순서). Esc·방향키·숫자(CCTV)는 고정
export const REBINDABLE = ['forward', 'back', 'left', 'right', 'brisk', 'crouch', 'light', 'rules', 'use', 'radio', 'breath', 'throw'];
const SHIFTS = ['ShiftLeft', 'ShiftRight'];
// 쓸 수 있는 키: 글자, 스페이스, Shift. (Ctrl·Alt·Cmd는 브라우저 단축키와 겹쳐서 안 됨)
export const canBind = code => /^Key[A-Z]$/.test(code) || code === 'Space' || SHIFTS.includes(code);

function rebuild(over) {
  for (const a of Object.keys(KEYMAP)) delete KEYMAP[a];
  for (const [a, cs] of Object.entries(DEFAULT_KEYMAP)) KEYMAP[a] = [...cs];
  const fixed = new Set();
  for (const a in KEYMAP) if (!REBINDABLE.includes(a)) for (const c of KEYMAP[a]) fixed.add(c);
  if (over && typeof over === 'object') {
    for (const a of REBINDABLE) {
      const code = over[a];
      if (typeof code !== 'string' || !canBind(code) || fixed.has(code)) continue;
      const codes = SHIFTS.includes(code) ? [...SHIFTS] : [code];
      const prev = KEYMAP[a];
      // 이미 다른 행동이 쓰던 키면 그 행동에서 빼고, 키가 하나도 안 남으면 이 행동이 쓰던 키를 넘겨줌(맞바꿈)
      for (const b of REBINDABLE) {
        if (b === a || !KEYMAP[b].some(c => codes.includes(c))) continue;
        KEYMAP[b] = KEYMAP[b].filter(c => !codes.includes(c));
        if (!KEYMAP[b].length) KEYMAP[b] = prev.filter(c => !codes.includes(c));
      }
      KEYMAP[a] = codes;
    }
  }
  for (const k of Object.keys(ACTION)) delete ACTION[k];
  for (const a in KEYMAP) for (const c of KEYMAP[a]) ACTION[c] = a;
}
rebuild(null);

/** 키 재설정. over = { 행동: code } (바꾼 것만). null이면 기본값 */
export function setBindings(over) { rebuild(over); }
/** 행동의 첫 번째 키 code */
export const bindingOf = a => (KEYMAP[a] && KEYMAP[a][0]) || (DEFAULT_KEYMAP[a] && DEFAULT_KEYMAP[a][0]) || '';
export const defaultBindingOf = a => (DEFAULT_KEYMAP[a] && DEFAULT_KEYMAP[a][0]) || '';
/** code → 화면에 보일 이름 ('KeyF' → 'F') */
export function keyLabel(code) {
  if (!code) return '';
  let m;
  if ((m = /^Key([A-Z])$/.exec(code))) return m[1];
  if ((m = /^(?:Digit|Numpad)(\d)$/.exec(code))) return m[1];
  if (SHIFTS.includes(code)) return 'Shift';
  return { Space: 'Space', Escape: 'Esc', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' }[code] || code;
}

const LOOK = { mouse: 0.0022, keyYaw: 2.2, keyPitch: 1.6 };
// 한 사건의 마우스 이동 상한(px). 넘으면 버리지 않고 방향은 그대로 크기만 이만큼으로 자른다.
// (크롬은 mousemove를 프레임마다 모아 보내서, fps가 낮을 때 빨리 돌리면 한 사건이 200px을 넘는다 — 버리면 시점이 끊김)
// 포인터 락을 막 잡은 뒤·창에 돌아온 뒤 첫 사건만은 튀는 값일 수 있어 상한을 넘으면 버린다.
const SPIKE = 200;
export function clampMove(x, y, max = SPIKE) {
  const m = Math.max(Math.abs(x), Math.abs(y));
  if (!(m > max)) return [x, y];
  const k = max / m;
  return [x * k, y * k];
}

// canvas: 포인터 락을 거는 요소. 키는 window에서, 클릭은 캔버스의 부모(#screen)에서 받는다
export function createInput(canvas) {
  const held = new Set();      // 눌려 있는 code
  const queue = [];            // { action, down, repeat, code }
  const lockFns = [];
  const errFns = [];
  const clickFns = [];
  let mdx = 0, mdy = 0, lastErr = -1e9;
  const locked = () => !!canvas && document.pointerLockElement === canvas;

  // 입력칸·슬라이더·라디오에서 쓰는 키는 게임으로 보내지 않음. 키 바꾸기 중이면 전부 무시
  const typing = e => {
    // 설정에서 새 키를 받는 중. 단, 그 버튼이 닫힌(inert·hidden) 패널에 남아 있으면 무시하지 않는다(입력이 영영 막히지 않게)
    const cap = document.querySelector('[data-keycap]');
    if (cap && !cap.closest('[inert], [hidden]')) return true;
    const t = e.target;
    if (!t || !t.tagName) return false;
    const tag = t.tagName, type = (t.type || '').toLowerCase();
    if (tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable) return true;
    if (tag !== 'INPUT') return false;
    if (!/^(range|checkbox|button|radio)$/.test(type)) return true;
    return /^(range|radio)$/.test(type) && /^Arrow/.test(e.code); // 설정 슬라이더·자막 크기를 방향키로 조절할 때
  };
  const isMeta = code => code === 'MetaLeft' || code === 'MetaRight' || code === 'OSLeft' || code === 'OSRight';

  // 창을 떠나면(또는 macOS에서 Cmd를 쓰면) 눌린 키를 모두 뗀 것으로
  const releaseAll = () => {
    for (const c of held) queue.push({ action: ACTION[c] || '', down: false, repeat: false, code: c });
    held.clear();
  };

  window.addEventListener('keydown', e => {
    // Ctrl·Cmd·Alt 조합(새로 고침, 찾기, 탭 닫기 …)은 브라우저 몫: 게임도 안 받고 막지도 않음
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (typing(e)) return;
    const a = ACTION[e.code];
    if (a) e.preventDefault();
    else { if (locked() && !/^F\d{1,2}$/.test(e.code)) e.preventDefault(); return; } // 락 중엔 스페이스·탭 등으로 페이지가 움직이지 않게
    const wasHeld = held.has(e.code);
    held.add(e.code);
    queue.push({ action: a, down: true, repeat: e.repeat || wasHeld, code: e.code });
  }, { capture: true });
  window.addEventListener('keyup', e => {
    if (isMeta(e.code)) { releaseAll(); return; } // macOS: Cmd를 누르는 동안 다른 키의 keyup이 안 옴
    if (held.has(e.code)) {
      held.delete(e.code);
      queue.push({ action: ACTION[e.code] || '', down: false, repeat: false, code: e.code });
    }
  }, { capture: true });
  let fresh = true;            // 락을 막 잡았거나 창에 막 돌아옴: 다음 첫 사건이 튀면 버림
  window.addEventListener('blur', () => { releaseAll(); fresh = true; });
  window.addEventListener('focus', () => { fresh = true; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { releaseAll(); fresh = true; } });

  document.addEventListener('mousemove', e => {
    if (!locked()) return;
    const x = e.movementX || 0, y = e.movementY || 0;
    const first = fresh; fresh = false;
    if (first && (Math.abs(x) > SPIKE || Math.abs(y) > SPIKE)) return;
    const [cx, cy] = clampMove(x, y);
    mdx += cx; mdy += cy;
  });
  document.addEventListener('pointerlockchange', () => {
    const on = locked();
    fresh = true;
    for (const f of lockFns) f(on);
  });
  const lockError = err => {
    const t = performance.now();
    if (t - lastErr < 250) return; // 이벤트와 Promise 거절이 같이 오면 한 번만
    lastErr = t;
    for (const f of errFns) { try { f(err || null); } catch (x) { console.error(x); } }
  };
  document.addEventListener('pointerlockerror', () => lockError(null));
  // 오버레이가 캔버스를 덮으므로 #screen(캔버스의 부모)에서 받는다. UI 버튼·입력칸 클릭은 무시.
  const clickHost = (canvas && canvas.parentElement) || canvas;
  // 포인터 락 중 마우스 왼쪽 = 'throw'(hunt: 던지기). 락이 안 걸려 있으면 아래 click(다시 잡기)만
  let mouseThrow = false;
  document.addEventListener('mousedown', e => {
    if (!locked() || e.button !== 0) return;
    mouseThrow = true;
    queue.push({ action: 'throw', down: true, repeat: false, code: 'Mouse0' });
  });
  document.addEventListener('mouseup', e => {
    if (e.button !== 0 || !mouseThrow) return;
    mouseThrow = false;
    queue.push({ action: 'throw', down: false, repeat: false, code: 'Mouse0' });
  });
  clickHost && clickHost.addEventListener('click', e => {
    const t = e.target;
    if (t && t.closest && t.closest('button, input, label, select, textarea, a, [data-act]')) return;
    for (const f of clickFns) f(e);
  });

  const api = {
    sens: 1,
    /** 마우스 상하 반전(설정 invertY). 방향키 시점은 그대로 */
    invertY: false,
    // 행동이 지금 눌려 있는가
    down(action) { const cs = KEYMAP[action]; if (!cs) return false; for (const c of cs) if (held.has(c)) return true; return false; },
    // 쌓인 키 사건을 꺼냄 (한 프레임에 한 번)
    drain() { return queue.splice(0, queue.length); },
    // 마우스 이동량(라디안)을 꺼냄
    takeLook() {
      const k = LOOK.mouse * api.sens, r = { yaw: -mdx * k, pitch: (api.invertY ? mdy : -mdy) * k };
      mdx = 0; mdy = 0; return r;
    },
    // 방향키 시점(초당 라디안)
    keyLook() {
      return {
        yaw: ((api.down('lookLeft') ? 1 : 0) - (api.down('lookRight') ? 1 : 0)) * LOOK.keyYaw * api.sens,
        pitch: ((api.down('lookUp') ? 1 : 0) - (api.down('lookDown') ? 1 : 0)) * LOOK.keyPitch * api.sens,
      };
    },
    clear() { releaseAll(); queue.length = 0; mdx = mdy = 0; },
    lock() {
      if (!canvas || locked()) return;
      mdx = mdy = 0;
      try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(err => lockError(err)); } catch (e) { lockError(e); }
    },
    unlock() { try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* */ } },
    isLocked: locked,
    onLockChange(fn) { lockFns.push(fn); },
    /** 포인터 락 실패(pointerlockerror, 너무 빨리 다시 잡기 등). fn(err|null) */
    onLockError(fn) { if (typeof fn === 'function') errFns.push(fn); },
    onCanvasClick(fn) { clickFns.push(fn); },
    // 테스트용: 키 사건을 직접 넣기
    inject(code, down = true) {
      const a = ACTION[code]; if (!a) return;
      if (down) { const was = held.has(code); held.add(code); queue.push({ action: a, down: true, repeat: was, code }); }
      else if (held.has(code)) { held.delete(code); queue.push({ action: a, down: false, repeat: false, code }); }
    },
  };
  return api;
}
