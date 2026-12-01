// 인수인계 / Unclaimed — 「막차 이후」 방탈출판(escape) 지도 좌표 (World 담당). js/escape/world.js가 hunt 지도(js/hunt/layout.js) 위에 이걸로 더 지음.
// 기획: docs/ESCAPE.md §2(방 순서)·§5(world 계약). 단위 m, y 위, 좌표계는 hunt 그대로(z 0 = 역무실·대합실 남쪽 벽, +z = 승강장 쪽, +x = 동쪽).
// yaw: 0 = -z를 봄, +π/2 = -x를 봄(yawTo(dx, dz) = atan2(-dx, -dz)).
//   ① 숙직실·역무실: 코트 걸이(숙직실 문 옆) · 열쇠함(숫자판) · 책상 전화 · CCTV 얼굴
//   ② 대합실·화장실: 환승통로 문(대합실 남쪽 벽, 전원 꺼짐) · 분전반 · 칸 물탱크 둘 · 손 건조기 · 셔터 너머 그림자
//   ③ 환승통로: 대합실 남쪽 빈 땅(z -4.8..-1.4)에 따로 지은 24m 통로. 비상문 둘로만 드나듦(rig가 순간이동)
//   ④ 계단 위 셔터 문(③ → ④) · 창고(형체 다섯 · 안쪽 선반 열쇠) · 승강장 동쪽 끝 선로 출입문(④ → ⑤)
//   ⑤ 터널 순찰 · ⑥ 빈터역 공사 리프트(뒷벽 x 221.6..224.4 뒤 승강로) + 공사 일지 판
import * as H from '../hunt/layout.js';

const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
export { yawTo };

// ── ③ 환승통로(8번출구식). u = 통로 처음(뒤 비상문 벽)에서 +x로 잰 거리 ──
// 안쪽: x LOOP.x0 .. x0 + len, z z0..z1(폭 3m), 바닥 y 0, 천장 h. 벽 두께 0.2는 밖. 'longer'(이상현상)면 끝벽이 len × longK로
export const LOOP = {
  x0: 8.0, len: 24, longK: 1.5, z0: -4.6, z1: -1.6, y: 0, h: 2.7, t: 0.2,
  door: { w: 1.1, h: 2.05 },                       // 비상문(앞 = 끝벽, 뒤 = 처음 벽), 가운데 z = (z0 + z1) / 2
  lampEvery: 2.4, lampFirst: 1.2,                  // 형광등 u 1.2, 3.6, … (보통 10개, 길면 15개)
  dimLamp: 6,                                      // 'lightOut': 이 등(u 15.6)이 꺼지고 둘레가 어두움
  dim: { core: [14.4, 16.8], edge: [[13.8, 14.4], [16.8, 17.4]] },
  sign: { u: 2.6, y: 2.36, w: 1.2, h: 0.3 },       // 천장에 매단 노란 표지판(숫자), 앞뒤 양면
  posters: [                                       // 왼쪽 벽(z0, 앞으로 걸을 때 왼쪽) 광고 넷: 1.0 × 1.4m, 가운데 높이 1.45
    { u: 5.5, tex: 'loopAdWoman' }, { u: 9.0, tex: 'loopAdEye', eyes: true }, { u: 12.5, tex: 'loopAdVase' }, { u: 16.0, tex: 'loopAdMan' },
  ],
  posterSame: 'loopAdMan',                         // 'posterSame': 전부 이 얼굴
  stationSign: { u: 4.0, y: 1.9, w: 1.6, h: 0.6 }, // 오른쪽 벽(z1) 역명판 — 'mirrorSign'
  bench: { u0: 9.0, u1: 11.0, d: 0.46 },           // 오른쪽 벽 벤치 — 'coatBench'
  clock: { u: 12.6, y: 2.12, r: 0.23, time: '02:13' },   // 오른쪽 벽 시계(초침 째깍) — 'clockBack'
  ext: { u: 18.6, u2: 18.98 },                     // 오른쪽 벽 아래 소화기 — 'twoExt'이면 u2에 하나 더
  speaker: { u: 12.0 },                            // 천장 가운데 스피커(rig: 'name' 자막 자리)
  line: { z: -3.9, w: 0.15, u0: 0.5, bend: 13.0 }, // 바닥 안내선(왼쪽 벽에서 0.7m) — 'lineBend'이면 bend에서 벽으로 꺾임
  figureU: 22.0,                                   // 'figure' 가짜 사람·farEnd(끝벽에서 2m 앞)
  startU: 0.8,
};
LOOP.zc = (LOOP.z0 + LOOP.z1) / 2;
LOOP.start = { x: LOOP.x0 + LOOP.startU, z: LOOP.zc, yaw: yawTo(1, 0) };
LOOP.farEnd = { x: LOOP.x0 + LOOP.figureU, z: LOOP.zc };
// 5번 맞힌 뒤 앞문 → 계단 위(셔터 문 아래쪽, ④로). 계단 내려가는 쪽(+z)을 봄
LOOP.exit = { x: 16.0, z: 16.9, yaw: yawTo(0, 1) };

// ── 잠긴 문 ──
// officeDoor: 1장 역무실 문(js/ch1/station.js) 그대로 · loopDoor: 대합실 남쪽 벽 '환승통로' 문(퓨즈 꽂으면 문 위 불) ·
// stairsGate: 계단 꼭대기(유료 구역 → 계단, x 14..18, z 16..16.2) 말아 올리는 셔터 문 · trackGate: 승강장 동쪽 끝 벽(x 40) 통로의 철망 문
export const LOOP_DOOR = { x0: 19.6, x1: 20.8, h: 2.1, z: -0.1, vest: -1.0 };   // 문 뒤는 1m 짜리 어두운 앞방(걸을 수 없음 — rig가 통로로 순간이동)
export const STAIRS_GATE = { x0: 14.0, x1: 18.0, z: 16.1, h: 2.5, passAt: 0.6 };
export const TRACK_GATE = { hinge: [40.1, 30.32], along: [0, 1], len: 1.66, swing: 1, open: Math.PI / 2 * 0.95, h: 1.9, thin: 0.04 };

// ── ① ──
export const KEYBOX = { x0: 0.5, x1: 1.0, y0: 1.2, y1: 1.8, d: 0.1 };            // 역무실 남쪽 벽(z 0) 남서쪽 구석, 문은 x0 쪽 경첩
export const PHONE = { x: 6.42, z: 3.08, y: 0.78 };                               // 역무실 책상(창 쪽) 위 — 1장 전화 자리
export const COAT = { x: 2.95, z: 6.62 };                                         // 숙직실 문 옆(신발장 동쪽), 높이 1.75m
// ── ② ──
export const FUSE_PANEL = { x0: 21.95, x1: 22.65, y0: 0.95, y1: 1.75, d: 0.14 };  // 대합실 남쪽 벽, 환승통로 문 동쪽 1.15m
export const TANKS = { A: 27.97, B: 29.32, y0: 0.45, y1: 0.9, z0: 15.8, z1: 15.99 };   // 칸 물탱크(변기 뒤). hunt 칸 둘(stallA·stallB)
export const DRYER = { x: 29.89, y: 1.27, z: 13.46 };                              // 화장실 동쪽 벽
export const GHOST = { x: 29.962, z: 3.4, y0: 0.03, h: 1.78, w: 0.86 };            // 출구 셔터(x 30) 안쪽 면에 비친 그림자
// ── ④ 창고: 문(x 35.4..36.6, z 25.8)에서 안쪽 선반(북서쪽 구석)까지 형체 사이로 가는 길 ──
export const STORAGE = {
  lane: [[36.0, 25.3], [35.0, 23.2], [33.2, 21.9], [31.6, 20.4], [30.6, 19.1]],
  slots: [[34.72, 21.70], [33.48, 23.40], [33.12, 20.38], [31.68, 21.92], [31.93, 19.11]],   // 길에서 1.05m(지나갈 때 0.9m 안에 안 들어갈 수 있음)
  shelf: { x0: 29.9, x1: 31.7, z0: 18.05, z1: 18.55, h: 1.8, key: [30.8, -6 + 0.79, 18.32] },
  gapBlock: { x0: 29.02, x1: 29.5, z0: 18.98, z1: 20.22, h: 1.55 },          // 휴게실 ↔ 창고 틈을 상자로 막음(형체를 안 지나고 선반에 닿지 않게)
};
// ── ⑤ 터널: 이 x를 지나면 부름 → 그것이 from에서 to로 대피소 앞(북쪽 틈)을 걸어 지나감 ──
export const TUNNEL_CALL = { callAt: 124, from: { x: 100, z: 35.6 }, to: { x: 176, z: 35.6 }, niche: { x: 136, z: 37.2 } };
// ── ⑥ 공사 리프트: 빈터 뒷벽(z 26)에 구멍 → 승강로(x 221.6..224.4, z 23..26). 바구니 바닥 y -6(도착) .. 0(위) ──
export const HOIST = { x0: 221.6, x1: 224.4, z0: 23.0, z1: 26.0, y0: -6, H: 6.0, gateH: 2.4, panel: { x0: 220.62, x1: 221.24, y0: -5.0, y1: -4.22 } };
export const LOG_BOARD = { x0: 224.95, x1: 226.05, y0: -4.85, y1: -4.05 };       // 공사 일지 판(뒷벽, 리프트 동쪽)

// ── 깨는 자리(그것이 나타나는 곳): 방에서 문 하나 밖 ──
export const WAKE = {
  office: [4.6, 0, 14.6],          // 숙직실 안쪽(역무실에서 숙직실 문 하나 너머)
  restroomA: [27.97, 0, 15.0], restroomB: [29.32, 0, 15.0],   // 칸 안(어느 칸인지는 rig)
  tunnel: [44.5, H.TRACK_Y, 34.4], // 동쪽 터널 서쪽 끝
  binteo: [196.7, -6, 28.2],       // 빈터역 비계 동쪽 끝
};

// ── 지역: 환승통로 + hunt 지역 ──
export const REGIONS = [
  { id: 'loop', x0: LOOP.x0 - 0.5, x1: LOOP.x0 + LOOP.len * LOOP.longK + 0.5, z0: LOOP.z0 - 0.5, z1: LOOP.z1 + 0.3 },
  ...H.REGIONS,
];
export function regionOf(x, z) {
  for (const r of REGIONS) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r.id;
  return null;
}
export const REGION_IDS = ['loop', ...H.REGION_IDS];
// 길찾기 격자: 통로까지 남쪽으로 넓힘(0.5 배수 — 칸 가운데 .25/.75)
export const NAV_BOUNDS = { x0: H.BOUNDS.x0, x1: H.BOUNDS.x1, z0: -5.5, z1: H.BOUNDS.z1 };

// ── 앵커: hunt 것 + 방탈출 시작(숙직실 침대 옆, 문 쪽을 봄) ──
export const ANCHORS = Object.assign({}, H.ANCHORS, {
  playerStart: [1.5, 0, 9.4],
  escapeStart: [1.5, 0, 9.4],
  escapeLook: [0.7, 1.25, 6.15],   // 숙직실 문 쪽 — 코트 걸이는 손전등 원 밖 오른쪽 어둠에(비추면 rig가 쓰러뜨림)
  loopStart: [LOOP.start.x, 0, LOOP.start.z],
  loopExit: [LOOP.exit.x, 0, LOOP.exit.z],
  stairsGate: [16.0, 0, 15.6],
  trackGate: [39.4, -6, 31.1],
  hoist: [223.0, -6, 26.6],
});
// hunt 물건·던질 것·조각 자리 중 창고 바뀐 자리: 선반(없앰) · 바닥(형체 길) → 뺌 / 캔 · 조각 → 옮김
export const DROP_ITEM_SPOTS = ['storageShelf', 'storageFloor'];
export const MOVE_SPOTS = { tStorage: [38.2, -6, 25.0], storage: [30.4, -6, 18.85] };
