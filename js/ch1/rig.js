// 인수인계 / Unclaimed — 1장 장치·규칙 (game.js 안에 있던 1장 전용 분기를 모은 곳)
// game이 createGame 안에서 chapter.rig(g, k)를 한 번 부르고, 돌려받은 훅을 정해진 자리에서 부른다(SPEC '2장 추가하는 법').
//   g = 비트에 넘기는 객체(state·world·audio·ui·player·A·ev …), k = game 안쪽 도구(비트에는 안 보임):
//   k.frameT() 실제 시각, k.enterCctv(ch?), k.toggleClip(), k.openJournal(), k.closeJournal()
// 여기 값과 순서는 예전 game.js와 똑같다(동작 변화 없음).
import { ANCHORS, AREAS, OFFICE, RULEBOOK } from './data.js';
import { zoneLevels } from './beats.js';

// 손님 단계 자리 (위반 0·1·2 → 0·1·2단계, 3 = 게임오버 때 역무실 안)
const GUEST_STAGES = [
  { a: 'guestStage0', pose: 'back', yaw: -Math.PI / 2 },   // 승강장 끝, 터널(+x) 쪽을 봄 → CCTV 3번에 등이 보임
  { a: 'guestStage1', pose: 'facing', faceA: 'officeChair' }, // 개찰구 안쪽, 역무실 쪽을 봄
  { a: 'guestStage2', pose: 'glass', yaw: Math.PI / 2 },    // 역무실 유리창 밖, 안(-x)을 봄
  { a: 'guestStage3', pose: 'facing', faceA: 'officeDoorIn' },
];
const CH3_CUT_POS = ANCHORS.guestCh3Cut;       // 02:40 CH3 컷: 손님이 카메라를 정면으로 보고 서는 자리(카메라에서 약 9.5m — 앞뒤가 보이게)
// 02:40 문을 열면 손님이 서 있는 문간: 문 바로 앞, 바깥(+x)으로 열리는 문짝이 쓸고 지나가는 자리(경첩에서 1m) 밖
const DOORWAY = [OFFICE.door.x + 1.0, 0, (OFFICE.door.z0 + OFFICE.door.z1) / 2 - 0.1];

export function rig(g, k) {
  const { THREE, world, audio, ui, state, player } = g;
  const A = n => g.A(n);

  // ── 역무실 문·비상게이트 (1장 world의 officeDoor·emergencyGate) ──
  const door = world.officeDoor, egate = world.emergencyGate;
  let lockRattleT = -9;             // 잠긴 문 덜컥(연타해도 0.5초에 한 번)
  const doorOpen = () => door.isOpen();
  const doorLocked = () => door.isLocked();
  const doorPos = () => new THREE.Vector3(OFFICE.door.x, 1.1, (OFFICE.door.z0 + OFFICE.door.z1) / 2);
  function openDoor(silent) { if (doorOpen() || doorLocked()) return; door.open(); if (!silent) audio.play('door', { pos: doorPos() }); }
  function closeDoor(silent) { if (!doorOpen()) return; door.close(); if (!silent) audio.play('door', { pos: doorPos(), close: true }); }
  function lockDoor(on) { door.lock(!!on); }
  const gateOpen = () => egate.isOpen();
  function openGate(silent) { if (gateOpen()) return; egate.open(); g.ev.gateOpen++; if (!silent) audio.play('gate', { pos: A('emergencyGate') }); }
  function closeGate(silent) { if (!gateOpen()) return; egate.close(); if (!silent) audio.play('gate', { pos: A('emergencyGate'), close: true }); }
  const inOffice = (m = 0.25) => { const o = AREAS.office; return player.pos.x > o.x0 + m && player.pos.x < o.x1 - m && player.pos.z > o.z0 + m && player.pos.z < o.z1 - m; };
  const nearDoor = (r = 0.9) => Math.hypot(player.pos.x - OFFICE.door.x, player.pos.z - (OFFICE.door.z0 + OFFICE.door.z1) / 2) < r;

  return {
    // g에 더해지는 1장 함수(비트가 씀)
    api: { openDoor, closeDoor, lockDoor, doorOpen, closeGate, gateOpen, doorPos, inOffice, nearDoor },

    // ── 체크포인트 ── snapshot()이 돌려준 값은 스냅샷에 그대로 들어감(door·gate). restore는 손전등 다음, 위반 소리 단계 앞에서
    snapshot: () => ({ door: doorOpen(), gate: gateOpen() }),
    restore(snap) {
      lockDoor(false);
      if (snap.door) openDoor(true); else closeDoor(true);
      if (snap.gate) openGate(true); else closeGate(true);
    },
    reset() { lockDoor(false); closeDoor(true); closeGate(true); },   // 처음부터
    jump() { lockDoor(false); },                                       // 디버그 점프
    flags: () => ({ fake8: false }),                                   // 판마다 새로 (g.flags)

    // ── 조명 규칙 ── game이 게임오버·깜빡임·강제 소등을 먼저 거른 뒤의 '평소' 값
    // 위반 1: 대합실 절반 소등 → 위반 2: 유료 구역 소등 + 대합실 전체 붉은 비상등. 역무실 = state.officeLight
    zoneOn(z) {
      if (z === 'office') return state.officeLight;
      if (z === 'paid') return state.violations < 2;
      return true;                                       // 대합실: 위반 1회부터는 '절반' 소등(half), 2회부터는 붉은 비상등
    },
    zoneLevel(z) {
      if (z === 'concourse' && state.violations >= 2) return 1;  // 비상등은 절전과 무관
      return zoneLevels(state.beat, z);
    },
    zoneEmergency: z => z === 'concourse' && state.violations >= 2,
    half: { zone: 'concourse', on: () => state.violations === 1 },   // 위반 2부터는 대합실 전체가 붉은 비상등(창밖 손님이 역광 실루엣)

    // ── 손님 ──
    guestStages: GUEST_STAGES,
    stareZones: stage => stage === 2 ? ['concourse', 'office'] : ['gates', 'concourse', 'paid'],   // 응시 깜빡임 때 꺼지는 구역
    doorway: DOORWAY,                                                                                // 문을 열어 버린 게임오버: 손님이 서는 자리

    // ── CCTV ──
    cctvFirst: 2,                                                       // 처음 켜면 2번
    cctvPeek: ch => state.beat === 'b0040' && ch !== 3 ? 3 : null,      // 00:40 처음 켤 때 CH3(승강장 끝 손님)이 0.2초 먼저 스침
    cutGuest: (stage, ch) => stage === 0 && ch === 3 ? CH3_CUT_POS : null,   // 저절로 바뀌는 화면(02:40 CH3): 승강장 끝이면 카메라 앞 9.5m에 정면으로

    // ── 수칙지 ── 02:40 여덟째 줄(손님이 끼워 넣은 가짜)
    clipExtra: flags => flags.fake8 ? { n: RULEBOOK.fake8.n, text: RULEBOOK.fake8.text, font: RULEBOOK.fake8.font } : null,

    // ── 상호작용 ── 이름(prompt)과 E. 모르는 id는 undefined → game이 userData.interact.label
    label(id) {
      switch (id) {
        case 'officeDoor': return doorLocked() ? '잠겨 있다' : doorOpen() ? '문 닫기' : '문 열기';
        case 'emergencyGate': return gateOpen() ? '비상게이트 닫기' : '비상게이트 열기';
        case 'gateButton': return '비상게이트 열림 버튼';
        case 'lightSwitch': return state.officeLight ? '불 끄기' : '불 켜기';
        case 'chair': case 'monitor': return 'CCTV 보기';
        case 'clipboard': return g.clipOpen() ? '수칙지 내려놓기' : '수칙지 보기';
        case 'journal': return g.journalOpen() ? '근무일지 덮기' : '근무일지 보기';
        case 'radio': return '무전기 (R 송신)';
        default: return undefined;
      }
    },
    interact(id) {
      switch (id) {
        case 'officeDoor':
          // 잠김: 알림은 prompt '잠겨 있다' 하나뿐(같은 문구 토스트를 겹쳐 띄우지 않음 — 노크 중엔 위반 신호처럼 보였음).
          // 잠긴 문을 돌리는 딸깍만 작게(손님의 손잡이 덜컥·02:40 잠금 풀림 '철컥'과 다른 소리), 연타해도 0.5초에 한 번
          if (doorLocked()) { if (k.frameT() - lockRattleT > 0.5) { lockRattleT = k.frameT(); audio.play('door', { pos: doorPos(), lock: true, volume: 0.6 }); } }
          else if (doorOpen()) closeDoor(); else openDoor();
          break;
        case 'emergencyGate': gateOpen() ? closeGate() : openGate(); break;
        case 'gateButton': audio.play('switch', { pos: A('gateButton') }); if (!gateOpen()) openGate(); else closeGate(); break;
        case 'lightSwitch': g.setOfficeLight(!state.officeLight); audio.play('switch', { pos: A('officeSwitch') }); break;
        case 'chair': case 'monitor': k.enterCctv(); break;
        case 'clipboard': k.toggleClip(); break;
        case 'journal': g.journalOpen() ? k.closeJournal() : k.openJournal(); break;
        case 'radio': ui.toast('[R]을 누르고 있으면 송신'); break;   // [R]: 키를 바꾸면 UI가 바꾼 키로 보여 줌
      }
    },
  };
}
