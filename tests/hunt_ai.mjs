// 「막차 이후」 '그것' 상태 기계 시뮬레이션(Node): node tests/hunt_ai.mjs
import { buildNav } from '../js/hunt/nav.js';
import { createMonster } from '../js/hunt/monster.js';
import { IT, PLAYER_H } from './hunt_consts.mjs';
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
// 세상: 40×12. 가운데 벽 x=20(z 0..10 막힘, 10..12 통로). 왼쪽 방 안에 칸막이 x=10(z 2..12 막힘)
const world = {
  floorAt(x, z) { return x < 0 || x > 40 || z < 0 || z > 12 ? null : 0; },
  navFree(x, z, r) {
    if (Math.abs(x - 20) < 0.15 + r && z < 10) return false;
    if (Math.abs(x - 10) < 0.15 + r && z > 2) return false;
    return x > r && x < 40 - r && z > r && z < 12 - r;
  },
};
const nav = buildNav(world, { x0: 0, x1: 40, z0: 0, z1: 12 });
let seed = 7; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function setup(o = {}) {
  const P = { x: 30, y: 0, z: 6, hidden: null, ...o.player };
  const ev = { touch: null, states: [], sfx: {}, doors: 0 };
  const door = o.door ? { x: o.door.x, z: o.door.z, open: false } : null;
  const mon = createMonster({ nav, IT, PL: PLAYER_H, hooks: {
    player: () => P, floorAt: world.floorAt, rand,
    doorAhead: (p, to) => door && !door.open && Math.hypot(door.x - p.x, door.z - p.z) < 0.9 && ((to.x - p.x) * (door.x - p.x) + (to.z - p.z) * (door.z - p.z)) > 0 ? door : null,
    openDoor: d => { d.open = true; ev.doors++; },
    sfx: (n) => { ev.sfx[n] = (ev.sfx[n] || 0) + 1; },
    onState: (s) => ev.states.push(s),
    onTouch: c => { if (!ev.touch) ev.touch = c; },
    hideSpots: () => o.hides || [],
  } });
  return { P, ev, mon, door };
}
const run = (S, sec, each) => { for (let t = 0; t < sec; t += 1 / 60) { S.mon.step(1 / 60); if (each) each(t); if (S.ev.touch) return t; } return null; };

// 1. 깨면 배회하며 움직임
{ const S = setup(); S.mon.place(5, 1, 0); S.mon.wake(); const p0 = { ...S.mon.pos }; run(S, 20);
  ok(S.mon.mode !== 'dormant' && Math.hypot(S.mon.pos.x - p0.x, S.mon.pos.z - p0.z) > 2, 'wakes and roams: ' + JSON.stringify(S.mon.info().pos)); ok(S.ev.sfx.itStep > 3, 'steps ' + S.ev.sfx.itStep); }
// 2. 4m 앞 걷는 소리 → 추격, 가만히 있으면 잡힘
{ const S = setup({ player: { x: 30, z: 6 } }); S.mon.place(26, 6, 0); S.mon.wake(); S.mon.hold = 0;
  ok(S.mon.hear({ x: 30, y: 0, z: 6, r: 5, kind: 'walk', player: true }), 'hears walk at 4m');
  ok(S.mon.mode === 'chase', 'chase on near walk'); const t = run(S, 5); ok(S.ev.touch === 'caught' && t < 3, 'caught standing still in ' + t?.toFixed(2)); ok(S.ev.sfx.itShriek === 1, 'shriek once'); }
// 3. 숙여 걷기(1.5)는 4m에서 안 들림
{ const S = setup(); S.mon.place(26, 6, 0); S.mon.wake(); ok(!S.mon.hear({ x: 30, y: 0, z: 6, r: 1.5, kind: 'crouch', player: true }), 'crouch not heard at 4m'); }
// 4. 벽 너머(직선 3m, 경로 멀리) 걷는 소리는 안 들림
{ const S = setup(); S.mon.place(18.5, 3, 0); S.mon.wake(); ok(!S.mon.hear({ x: 21.5, y: 0, z: 3, r: 5, kind: 'walk', player: true }), 'walk behind wall not heard (path ' + nav.pathDist(18.5, 3, 21.5, 3).toFixed(1) + ')'); }
// 5. 뛰는 소리(14) 멀리 → 확인하러 감, 추격 아님
{ const S = setup(); S.mon.place(5, 1, 0); S.mon.wake(); S.mon.hold = 0; ok(S.mon.hear({ x: 12, y: 0, z: 1, r: 14, kind: 'brisk', player: true }), 'hears run 7m'); ok(S.mon.mode === 'chase', 'run within 8 → chase'); }
{ const S = setup(); S.mon.place(2, 1, 0); S.mon.wake(); S.mon.hold = 0; const h = S.mon.hear({ x: 14, y: 0, z: 1, r: 14, kind: 'brisk', player: true }); ok(h && S.mon.mode === 'investigate', 'run at 12m → investigate (' + S.mon.mode + ')'); }
// 6. 추격 중 소리를 끊으면 놓침 → 수색 → 배회
{ const S = setup({ player: { x: 38, z: 1 } }); S.mon.place(30, 6, 0); S.mon.wake(); S.mon.hold = 0; S.mon.hear({ x: 33, y: 0, z: 6, r: 14, kind: 'brisk', player: true });
  run(S, 40); ok(!S.ev.touch, 'not caught when silent far'); ok(S.ev.states.includes('search'), 'went to search: ' + S.ev.states.join(',')); ok(S.mon.mode === 'roam' || S.mon.mode === 'search', 'back to roam/search: ' + S.mon.mode); }
// 7. 숨어서 숨 참기 → 살아남음 / 숨 쉬면 끌려 나옴
{ const hide = { id: 'L1', at: { x: 33, z: 6 } };
  for (const hold of [true, false]) {
    const S = setup({ player: { x: 33.3, z: 6.5, hidden: hide }, hides: [hide] }); S.mon.place(30, 6, 0); S.mon.wake(); S.mon.hold = 0;
    S.mon.hear({ x: 33, y: 0, z: 6, r: 4, kind: 'locker', player: false });
    let bt = 0;
    run(S, 30, () => { bt += 1 / 60; if (!hold && bt > 1.5 && Math.hypot(S.mon.pos.x - 33, S.mon.pos.z - 6) < 3) { bt = 0; S.mon.hear({ x: 33, y: 0, z: 6, r: 2.5, kind: 'breath', player: true }); } });
    ok(hold ? !S.ev.touch : S.ev.touch === 'pulled', (hold ? 'holding breath survives' : 'breathing gets pulled') + ' (' + S.ev.touch + ')');
  } }
// 8. 문 앞에서 멈칫 → 쾅
{ const S = setup({ door: { x: 20, z: 11 } }); S.mon.place(15, 11, 0); S.mon.wake(); S.mon.hold = 0; S.mon.hear({ x: 25, y: 0, z: 11, r: 15, kind: 'can', player: false });
  run(S, 12); ok(S.ev.doors === 1, 'opened door once'); ok(S.mon.pos.x > 21, 'passed door x=' + S.mon.pos.x.toFixed(1)); }
// 9. 계속 나는 소리(모터) + 캔 유인
{ const S = setup({ player: { x: 38, z: 11 } }); S.mon.place(5, 1, 0); S.mon.wake(); S.mon.hold = 0;
  const motor = { x: 35, y: 0, z: 2, r: 60, kind: 'motor', player: false, continuous: true };
  let mt = 0, lured = false, nearCan = 0;
  run(S, 60, t => { mt += 1 / 60; if (mt > 0.5) { mt = 0; S.mon.hear(motor); }
    if (!lured && Math.hypot(S.mon.pos.x - 35, S.mon.pos.z - 2) < 3) { lured = true; S.mon.hear({ x: 28, y: 0, z: 7, r: 10, kind: "can", player: false }); }
    if (lured && Math.hypot(S.mon.pos.x - 28, S.mon.pos.z - 7) < 1.5) nearCan++; });
  ok(lured, 'motor pulls it to the shutter'); ok(nearCan > 0, 'can lure works during motor'); }
// 10. 물건 수 → 듣는 거리
{ const S = setup(); S.mon.place(26, 6, 0); S.mon.wake(); S.mon.items = 3; ok(S.mon.hear({ x: 32.5, y: 0, z: 6, r: 5, kind: 'walk', player: true }), 'items raise hearing (6.5m with 3 items)'); }
console.log(fails ? `${fails} FAIL` : 'ALL OK'); process.exit(fails ? 1 : 0);
