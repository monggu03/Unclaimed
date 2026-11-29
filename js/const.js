// 인수인계 / Unclaimed — 공용 상수 (모든 장이 같이 씀. 바꿀 땐 메인 세션과 상의)
// 단위: 미터. y 위쪽. 장마다 다른 배치·좌표·대사·수칙은 js/ch<N>/data.js에 있다(1장 = js/ch1/data.js).

export const RES = { LOW: [160, 90], HIGH: [480, 270], CCTV: [80, 45] };
export const EYE = { stand: 1.6, crouch: 1.05 };
export const PLAYER = { radius: 0.28, walk: 1.6, brisk: 2.6, crouch: 0.9 };

// 상호작용 id (world가 mesh.userData.interact = { id, label } 로 붙임)
export const IDS = {
  clipboard: 'clipboard', journal: 'journal', radio: 'radio', chair: 'chair', monitor: 'monitor',
  lightSwitch: 'lightSwitch', gateButton: 'gateButton', emergencyGate: 'emergencyGate', officeDoor: 'officeDoor',
};

// 팔레트 (색을 줄여야 저해상도에서 정체성이 생김)
export const PALETTE = {
  fluoro: 0xdfe8ff, sign: 0x2f9e57, signYellow: 0xd8b13a, emergency: 0xc42a22, line0: 0x7a8a52, // 쑥색 0호선
  tile: 0xb9bcb6, floor: 0x6f6c66, dark: 0x1a1a1e,
};

// ── 호환: 1장 데이터를 예전 이름 그대로 다시 내보냄 (새 코드는 장 데이터를 chapter.data 또는 js/ch1/data.js에서) ──
export * from './ch1/data.js';
