// 인수인계 / Unclaimed — 입력 (키보드, 마우스 포인터 락, 방향키 시점)
// 키 이름(code) → 행동 이름. 게임은 행동 이름만 본다.
export const KEYMAP = {
  forward: ['KeyW'], back: ['KeyS'], left: ['KeyA'], right: ['KeyD'],
  lookLeft: ['ArrowLeft'], lookRight: ['ArrowRight'], lookUp: ['ArrowUp'], lookDown: ['ArrowDown'],
  brisk: ['ShiftLeft', 'ShiftRight'], crouch: ['KeyC'], light: ['KeyF'], rules: ['KeyQ'],
  use: ['KeyE'], radio: ['KeyR'], pause: ['Escape'],
  ch1: ['Digit1', 'Numpad1'], ch2: ['Digit2', 'Numpad2'], ch3: ['Digit3', 'Numpad3'],
  ch4: ['Digit4', 'Numpad4'], ch5: ['Digit5', 'Numpad5'],
};
const ACTION = {};
for (const a in KEYMAP) for (const c of KEYMAP[a]) ACTION[c] = a;

export const LOOK = { mouse: 0.0022, keyYaw: 2.2, keyPitch: 1.6, pitchMax: 1.35 };

// canvas: 포인터 락을 거는 요소
export function createInput(canvas, opts = {}) {
  const held = new Set();      // 눌려 있는 code
  const queue = [];            // { action, down, repeat, code }
  const lockFns = [];
  const clickFns = [];
  let mdx = 0, mdy = 0;
  const target = opts.target || window;

  const typing = e => {
    const t = e.target;
    if (!t || !t.tagName) return false;
    const tag = t.tagName;
    return tag === 'TEXTAREA' || t.isContentEditable || (tag === 'INPUT' && !/^(range|checkbox|button|radio)$/i.test(t.type || ''))
      || (tag === 'INPUT' && /^range$/i.test(t.type || '') && /^Arrow/.test(e.code)); // 설정 슬라이더를 방향키로 조절할 때
  };

  target.addEventListener('keydown', e => {
    const a = ACTION[e.code];
    if (!a || typing(e)) return;
    e.preventDefault();
    const wasHeld = held.has(e.code);
    held.add(e.code);
    queue.push({ action: a, down: true, repeat: e.repeat || wasHeld, code: e.code });
  }, { capture: true });
  target.addEventListener('keyup', e => {
    const a = ACTION[e.code];
    if (!a) return;
    if (held.has(e.code)) { held.delete(e.code); queue.push({ action: a, down: false, repeat: false, code: e.code }); }
  }, { capture: true });
  // 창을 떠나면 눌린 키를 모두 뗀 것으로
  const releaseAll = () => {
    for (const c of held) queue.push({ action: ACTION[c], down: false, repeat: false, code: c });
    held.clear();
  };
  window.addEventListener('blur', releaseAll);

  document.addEventListener('mousemove', e => {
    if (document.pointerLockElement !== canvas) return;
    mdx += e.movementX || 0; mdy += e.movementY || 0;
  });
  document.addEventListener('pointerlockchange', () => {
    const on = document.pointerLockElement === canvas;
    for (const f of lockFns) f(on);
  });
  // 오버레이가 캔버스를 덮으므로 #screen(캔버스의 부모)에서 받는다. UI 버튼·입력칸 클릭은 무시.
  const clickHost = opts.clickTarget || (canvas && canvas.parentElement) || canvas;
  clickHost && clickHost.addEventListener('click', e => {
    const t = e.target;
    if (t && t.closest && t.closest('button, input, label, select, textarea, a, [data-act]')) return;
    for (const f of clickFns) f(e);
  });

  const api = {
    sens: opts.sens || 1,
    KEYMAP,
    // 행동이 지금 눌려 있는가
    down(action) { const cs = KEYMAP[action]; if (!cs) return false; for (const c of cs) if (held.has(c)) return true; return false; },
    // 쌓인 키 사건을 꺼냄 (한 프레임에 한 번)
    drain() { return queue.splice(0, queue.length); },
    // 마우스 이동량(라디안)을 꺼냄
    takeLook() {
      const k = LOOK.mouse * api.sens, r = { yaw: -mdx * k, pitch: -mdy * k };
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
      if (!canvas || document.pointerLockElement === canvas) return;
      try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* 헤드리스 등 */ }
    },
    unlock() { try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* */ } },
    isLocked() { return document.pointerLockElement === canvas; },
    onLockChange(fn) { lockFns.push(fn); },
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
