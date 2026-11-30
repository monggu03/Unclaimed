// 인수인계 / Unclaimed — 「막차 이후」(hunt) 지도 좌표 전부 (World 담당). js/hunt/world.js가 이걸로 짓고, data.js가 ANCHORS·CCTV를 다시 내보냄.
// 기획: docs/HUNT.md §2(지도)·§7(계약). 단위 m, y 위. 1장 좌표계 그대로(z 0 = 역무실 남쪽 벽, z가 커질수록 승강장 쪽, +x = 동쪽).
// 평면 지도: 어떤 (x, z)에도 걸을 수 있는 바닥은 한 층뿐(FLOORS끼리 안 겹침 — tests/hunt_world.html이 검사). 길찾기 격자는 2D로 충분.
//   지하 1층 y 0: 역무실·숙직실·대합실·유료 구역·화장실 통로·화장실 / 계단 y 0 → -6
//   지하 2층 y -6: 기계실·휴게실·창고(승강장 뒷벽 z 26에 문) · 솔고개 승강장 · 서쪽 점검 통로(그것의 굴)
//   선로 y -7.2: 승강장 동쪽 끝 작은 계단 → 동쪽 터널(x 41.6 → 190, 대피소 넷 + 보선 작업차) → 빈터역(공사 중) 서쪽 끝 계단 → 빈터 승강장 y -6
//   바깥: 셔터(x 30, z 1..7) 뒤 출구 계단. 셔터가 0.6 넘게 올라가야 바닥이 생김(world.floorAt)

export const CEIL = 3.0;                       // 지하 1층 천장
export const B2_CEIL = -3.0;                   // 지하 2층 방 천장
export const PLAT_CEIL = -2.2;                 // 승강장 천장(1장 PLATFORM_CEIL)
export const TRACK_Y = -7.2;                   // 선로 바닥
export const TUN = { z0: 32, z1: 36.7, ceil: -3.2, rail: [34 - 0.72, 34 + 0.72] };   // 터널 단면(선로 바닥 z 32..36.7, 천장 -3.2)
export const DOOR_H = 2.1;                     // 새 문 높이

// ── 공간(내부 경계, 벽 두께 0.2는 밖) ──
export const AREAS = {
  office:       { x0: 0, x1: 7, z0: 0, z1: 6, y: 0, label: '역무실' },
  dorm:         { x0: 0, x1: 6.9, z0: 6.2, z1: 16, y: 0, label: '숙직실' },
  concourse:    { x0: 7, x1: 30, z0: 0, z1: 8, y: 0, label: '대합실' },
  paid:         { x0: 7, x1: 24, z0: 8, z1: 16, y: 0, label: '유료 구역' },
  toilet:       { x0: 25, x1: 29, z0: 8, z1: 12, y: 0, label: '화장실 통로' },
  restroom:     { x0: 24.2, x1: 30, z0: 12.2, z1: 16, y: 0, label: '화장실' },
  stairs:       { x0: 14, x1: 18, z0: 16, z1: 26, label: '계단(y 0 → -6, 계단참 z 20.4..21.6 y -3)' },
  machine:      { x0: 1, x1: 13, z0: 18, z1: 25.8, y: -6, label: '기계실' },
  lounge:       { x0: 19, x1: 29, z0: 18, z1: 25.8, y: -6, label: '승무원 휴게실' },
  storage:      { x0: 29.5, x1: 39, z0: 18, z1: 25.8, y: -6, label: '창고' },
  platform:     { x0: 0, x1: 40, z0: 26, z1: 32, y: -6, label: '솔고개 승강장' },
  westway:      { x0: -10, x1: 0, z0: 30.2, z1: 32, y: -6, label: '서쪽 점검 통로' },
  stepsE:       { x0: 40, x1: 41.6, z0: 30.3, z1: 32, label: '승강장 동쪽 끝 → 선로 계단(y -6 → -7.2)' },
  tunnel:       { x0: 41.6, x1: 190, z0: 32, z1: 36.7, y: TRACK_Y, label: '동쪽 터널(선로 바닥)' },
  stepsW:       { x0: 183.4, x1: 185, z0: 30.3, z1: 32, label: '빈터역 서쪽 끝 계단(y -7.2 → -6)' },
  binteo:       { x0: 185, x1: 230, z0: 26, z1: 32, y: -6, label: '빈터역 승강장' },
  binteoOffice: { x0: 200, x1: 212, z0: 19, z1: 25.8, y: -6, label: '빈터역 역무실' },
  binteoStairs: { x0: 216, x1: 220, z0: 22.2, z1: 26, label: '빈터역 막힌 계단(y -6 → -3.72)' },
  outside:      { x0: 30, x1: 38, z0: 1, z1: 7, label: '셔터 밖 출구 계단' },
};
export const SHUTTER = { x: 30, z0: 1, z1: 7, y0: 0.08, y1: 2.6, passAt: 0.6 };
// 계단(x 14..18): 1장 모양(위 0.6 경사 · 참 z 21..23 · 아래 45°)은 아래 계단이 0.5m 칸마다 0.5m라 길찾기 격자(nav.js 이웃 높이 차 < 0.45)가 끊김 →
// 위·아래를 같은 기울기(약 34°, 0.68)로 하고 참을 1.2m로 줄임. 참 높이(-3)와 양 끝(z 16 · 26)은 그대로
export const STAIRS = { z: [16, 20.4, 21.6, 26], y: [0, -3, -3, -6], n: [15, 15] };
export const OUT_STAIR = { x0: 31.4, x1: 37.4, y1: 3.6 };     // 바깥 계단: x 31.4에서 y 0 → x 37.4에서 y 3.6
export const STEPS_E_DROP = 1.2;                               // 작은 계단 높이(승강장 -6 ↔ 선로 -7.2)
export const NICHES = [56, 84, 136, 164];                      // 터널 대피소 가운데 x(북쪽 벽 z 36.7 바깥으로 1m)
export const NICHE = { w: 1.4, d: 1.0, h: 2.2 };
export const CART = { x0: 108.3, x1: 111.9, z0: 33.2, z1: 34.8 };     // 멈춘 보선 작업차(레일 위, 양옆으로 지나갈 틈)
export const BUFFER_X = 190;                                   // 빈터역 차막이(그 너머 선로 자리는 공사 잔해 — 못 감)
export const BINTEO_DOOR = { x0: 205.4, x1: 206.6 };

// ── 바닥 조각(평면: 서로 겹치지 않음. 경계가 닿는 것만 허용). y = 숫자 또는 'stairs'|'stepsE'|'stepsW'|'binteoStairs'|'outStair' ──
// 문 자리(벽 두께 안)도 바닥이 이어지게 방 바닥을 벽 두께까지 늘림. 'outside'는 셔터가 열렸을 때만(world.floorAt)
const A = AREAS;
export const FLOORS = [
  { id: 'office', x0: 0, x1: 7, z0: 0, z1: 6, y: 0 },
  { id: 'dorm', x0: 0, x1: 7, z0: 6, z1: 16, y: 0 },
  { id: 'concourse', x0: 7, x1: 30, z0: 0, z1: 8, y: 0 },
  { id: 'paid', x0: 7, x1: 24, z0: 8, z1: 16, y: 0 },
  { id: 'toilet', x0: 25, x1: 29, z0: 8, z1: 12, y: 0 },
  { id: 'restroom', x0: 24.2, x1: 30, z0: 12, z1: 16, y: 0 },
  { id: 'stairs', x0: 14, x1: 18, z0: 16, z1: 26, y: 'stairs' },
  { id: 'machine', x0: 1, x1: 13, z0: 18, z1: 26, y: -6 },
  { id: 'lounge', x0: 19, x1: 29.25, z0: 18, z1: 26, y: -6 },
  { id: 'storage', x0: 29.25, x1: 39, z0: 18, z1: 26, y: -6 },
  { id: 'platform', x0: 0, x1: 40, z0: 26, z1: 32, y: -6 },
  { id: 'westway', x0: -10, x1: 0, z0: 30.2, z1: 32, y: -6 },
  { id: 'stepsE', x0: 40, x1: 41.6, z0: 30.3, z1: 32, y: 'stepsE' },
  { id: 'landingE', x0: 41.6, x1: 42.6, z0: 30.3, z1: 32, y: TRACK_Y },
  { id: 'tunnel', x0: 41.6, x1: BUFFER_X, z0: 32, z1: 36.7, y: TRACK_Y },
  ...NICHES.map((x, i) => ({ id: 'niche' + (i + 1), x0: x - NICHE.w / 2, x1: x + NICHE.w / 2, z0: 36.7, z1: 36.7 + NICHE.d, y: TRACK_Y })),
  { id: 'landingW', x0: 182.4, x1: 183.4, z0: 30.3, z1: 32, y: TRACK_Y },
  { id: 'stepsW', x0: 183.4, x1: 185, z0: 30.3, z1: 32, y: 'stepsW' },
  { id: 'binteo', x0: 185, x1: 230, z0: 26, z1: 32, y: -6 },
  { id: 'binteoOffice', x0: 200, x1: 212, z0: 19, z1: 26, y: -6 },
  { id: 'binteoStairs', x0: 216, x1: 220, z0: 22.2, z1: 26, y: 'binteoStairs' },
  { id: 'outside', x0: 30, x1: 38, z0: 1, z1: 7, y: 'outStair', gated: 'shutter' },
];
// 길찾기 격자 범위(world.bounds와 같음)
export const BOUNDS = { x0: -12, x1: 232, z0: -1, z1: 39 };

// ── 구역(world.regionOf): 위에서부터 먼저 맞는 것. 벽 두께까지 넉넉히 ──
export const REGIONS = [
  { id: 'outside', x0: 30.05, x1: 40, z0: 0, z1: 8 },
  { id: 'office', x0: -0.5, x1: 7.0, z0: -0.5, z1: 6.1 },
  { id: 'dorm', x0: -0.5, x1: 7.0, z0: 6.1, z1: 16.5 },
  { id: 'restroom', x0: 24.1, x1: 30.3, z0: 12.1, z1: 16.5 },
  { id: 'restroom', x0: 24.8, x1: 29.2, z0: 8.1, z1: 12.1 },      // 화장실 통로
  { id: 'concourse', x0: 7.0, x1: 30.05, z0: -0.5, z1: 8.0 },
  { id: 'paid', x0: 7.0, x1: 24.1, z0: 8.0, z1: 16.1 },
  { id: 'stairs', x0: 13.8, x1: 18.2, z0: 16.1, z1: 26.0 },
  { id: 'machine', x0: 0.5, x1: 13.5, z0: 17.5, z1: 26.0 },
  { id: 'lounge', x0: 18.5, x1: 29.25, z0: 17.5, z1: 26.0 },
  { id: 'storage', x0: 29.25, x1: 39.5, z0: 17.5, z1: 26.0 },
  { id: 'platform', x0: 0, x1: 40, z0: 26, z1: 36.1 },
  { id: 'westway', x0: -12.5, x1: 0, z0: 29.8, z1: 32.1 },
  { id: 'binteoOffice', x0: 199.5, x1: 212.5, z0: 18.5, z1: 26.0 },
  { id: 'tunnel', x0: 40, x1: 183.4, z0: 29.8, z1: 38.0 },
  { id: 'binteo', x0: 183.4, x1: 231, z0: 21.5, z1: 37.5 },
];
export function regionOf(x, z) {
  for (const r of REGIONS) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r.id;
  return null;
}
export const REGION_IDS = ['office', 'dorm', 'concourse', 'paid', 'restroom', 'stairs', 'machine', 'lounge', 'storage', 'platform', 'westway', 'tunnel', 'binteo', 'binteoOffice', 'outside'];

// ── 문: 경첩 [x, z], 닫힌 문짝 방향 along(단위 벡터), 길이 len, 여는 쪽 swing(±1: 회전 부호), 열린 각 open(라디안) ──
// 문 자리 = 벽에 뚫린 폭 len, 높이 DOOR_H. pos = 문간 가운데(소리·노크 자리), inside = 방 쪽(노크 판정)
// officeDoor는 1장 역무실 문(js/ch1/station.js) 그대로(경첩 z 5.8, 바깥으로 143°) — 여기는 자리만
export const DOORS = {
  officeDoor:  { pos: [7.0, 5.3], w: 1.0, inside: 'office', ch1: true },
  dormDoor:    { hinge: [0.2, 6.1], along: [1, 0], len: 1.2, swing: -1, open: Math.PI / 2, inside: 'dorm', tex: ['doorIn', 'doorIn'], plate: '숙직실' },
  machineDoor: { hinge: [12.0, 25.9], along: [-1, 0], len: 1.2, swing: -1, open: Math.PI / 2, inside: 'machine', tex: ['metalDoor', 'metalDoor'], plate: '기계실' },
  loungeDoor:  { hinge: [20.0, 25.9], along: [1, 0], len: 1.2, swing: 1, open: Math.PI / 2, inside: 'lounge', tex: ['metalDoor', 'metalDoor'], plate: '승무원 휴게실' },
  storageDoor: { hinge: [36.6, 25.9], along: [-1, 0], len: 1.2, swing: -1, open: Math.PI / 2, inside: 'storage', tex: ['metalDoor', 'metalDoor'], plate: '창고' },
  binteoDoor:  { hinge: [205.4, 25.9], along: [1, 0], len: 1.2, swing: 1, open: Math.PI / 2, inside: 'binteoOffice', tex: ['metalDoor', 'metalDoor'], plate: '역무실' },
  // 화장실 칸 문(칸 안쪽 +z로 열림). 숨기('hide:stallA')는 열린 칸 안의 판정 상자로, 숨으면 rig가 setOpen(0)
  stallA:      { hinge: [27.45, 14.5], along: [1, 0], len: 1.05, swing: -1, open: Math.PI / 2 * 0.95, inside: 'restroom', tex: ['stallDoor', 'stallDoor'], h: 1.8, y0: 0.15, thin: 0.03, stall: true },
  stallB:      { hinge: [28.8, 14.5], along: [1, 0], len: 1.05, swing: -1, open: Math.PI / 2 * 0.95, inside: 'restroom', tex: ['stallDoor', 'stallDoor'], h: 1.8, y0: 0.15, thin: 0.03, stall: true },
};
// 문 자리(벽에 뚫는 구멍): 1장 역무실 북쪽 벽(숙직실), 승강장 뒷벽(지하 2층 방 셋), 빈터역 승강장 뒷벽
export const DORM_DOOR = { x0: 0.2, x1: 1.4, h: DOOR_H };
export const BACK_DOORS = [[10.8, 12.0, DOOR_H], [20.0, 21.2, DOOR_H], [35.4, 36.6, DOOR_H]];   // 기계실·휴게실·창고
export const TOILET_OPEN = { x0: 26.3, x1: 27.7, h: 2.3 };                                       // 화장실 통로 끝 → 화장실 입구(문 없음)
export const LOUNGE_STORAGE_GAP = { z0: 19.0, z1: 20.2 };                                        // 휴게실 ↔ 창고 사이 문 없는 통로(x 29..29.5)
export const GATE_GONE = [6];                                                                    // 뜯어 낸 개찰구 함(x 16.6): 대합실 ↔ 유료 구역 둘째 길

// ── 숨는 곳 ──
// at = 들어가기 전 서는 곳(걸어서 닿는 칸), eye = 숨은 시점(절대 y), yaw = 바라보는 가운데(라디안, 0 = -z, +π/2 = -x), out = 나올 때 서는 곳
// box = 잡기 상자 [cx, cy, cz, sx, sy, sz] (사물함은 문짝 자체도 잡힘)
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);   // (dx, dz) 쪽을 보는 yaw
export const HIDE = [
  // 역무실 북쪽 사물함 넷(x 1.6..3.8) 중 가운데 둘. 문은 남쪽(-z)으로 열림
  { id: 'officeLockerA', kind: 'locker', region: 'office', at: [2.425, 5.0], eye: [2.425, 1.55, 5.8], yaw: 0, locker: { x0: 2.15, x1: 2.7, z0: 5.55, z1: 6.0, face: 'nz', hinge: 'x0' } },
  { id: 'officeLockerB', kind: 'locker', region: 'office', at: [2.975, 5.0], eye: [2.975, 1.55, 5.8], yaw: 0, locker: { x0: 2.7, x1: 3.25, z0: 5.55, z1: 6.0, face: 'nz', hinge: 'x1' } },
  // 숙직실: 동쪽 벽 옷장(문 둘, 서쪽으로 열림) / 서쪽 벽 침대 밑
  { id: 'dormWardrobe', kind: 'locker', region: 'dorm', at: [5.6, 13.8], eye: [6.6, 1.55, 13.8], yaw: yawTo(-1, 0), locker: { x0: 6.3, x1: 6.9, z0: 13.2, z1: 14.4, face: 'nx', hinge: 'both', h: 1.95 } },
  { id: 'dormBed', kind: 'under', region: 'dorm', at: [1.55, 9.4], eye: [0.45, 0.17, 9.4], yaw: yawTo(1, 0), box: [0.5, 0.25, 9.4, 0.95, 0.5, 1.9] },
  // 화장실 칸 둘(북쪽 벽, 칸 안 z 14.5..16)
  { id: 'stallA', kind: 'stall', region: 'restroom', at: [27.97, 13.9], eye: [27.97, 1.2, 15.35], yaw: 0, door: 'stallA', box: [27.97, 0.9, 15.25, 0.95, 1.5, 1.3] },
  { id: 'stallB', kind: 'stall', region: 'restroom', at: [29.32, 13.9], eye: [29.32, 1.2, 15.35], yaw: 0, door: 'stallB', box: [29.32, 0.9, 15.25, 0.95, 1.5, 1.3] },
  // 기계실: 공조기 뒤(서쪽 벽 사이 틈) / 서쪽 벽 공구 사물함(동쪽 +x로 열림)
  { id: 'machineAhu', kind: 'behind', region: 'machine', at: [1.55, 21.5], eye: [1.5, -5.15, 19.7], yaw: yawTo(0, 1), box: [1.5, -5.4, 19.9, 0.9, 1.2, 1.6] },
  { id: 'machineLocker', kind: 'locker', region: 'machine', at: [2.15, 23.5], eye: [1.27, -4.45, 23.5], yaw: yawTo(1, 0), locker: { x0: 1.0, x1: 1.55, z0: 23.2, z1: 23.8, face: 'px', hinge: 'z0' } },
  // 휴게실: 남쪽 벽 2층 침대 아래 / 서쪽 벽 사물함 하나
  { id: 'loungeBunk', kind: 'under', region: 'lounge', at: [25.6, 19.75], eye: [25.6, -5.83, 18.5], yaw: yawTo(0, 1), box: [25.6, -5.75, 18.5, 2.0, 0.5, 0.95] },
  { id: 'loungeLocker', kind: 'locker', region: 'lounge', at: [20.15, 19.33], eye: [19.27, -4.45, 19.33], yaw: yawTo(1, 0), locker: { x0: 19.0, x1: 19.55, z0: 19.05, z1: 19.6, face: 'px', hinge: 'z1' } },
  // 창고: 북동쪽 구석 상자 더미 뒤(동쪽 벽과 사이 틈)
  { id: 'storageBoxes', kind: 'behind', region: 'storage', at: [38.5, 20.75], eye: [38.5, -5.15, 18.8], yaw: yawTo(0, 1), box: [38.5, -5.4, 19.0, 0.9, 1.2, 1.8] },
  // 대합실: 자판기 동쪽 구석(셔터 바로 옆 — 마지막 버티기)
  { id: 'concourseCorner', kind: 'behind', region: 'concourse', at: [29.15, 1.65], eye: [29.2, 0.85, 0.55], yaw: yawTo(-0.7, 1), box: [29.15, 0.6, 0.55, 1.5, 1.2, 0.9] },
  // 터널 대피소 넷(북쪽 벽 바깥으로 움푹)
  ...NICHES.map((x, i) => ({ id: 'niche' + (i + 1), kind: 'niche', region: 'tunnel', at: [x, 36.0], eye: [x, TRACK_Y + 1.5, 37.3], yaw: 0, box: [x, TRACK_Y + 1.1, 37.2, NICHE.w - 0.1, 2.0, 0.9] })),
  // 보선 작업차 북쪽 옆에 웅크림(서쪽을 봄)
  { id: 'cart', kind: 'behind', region: 'tunnel', at: [107.3, 35.7], eye: [110.4, TRACK_Y + 0.8, 35.45], yaw: yawTo(-1, 0), box: [110.0, TRACK_Y + 0.6, 35.4, 3.2, 1.2, 0.8] },
  // 빈터역: 비계에 늘어뜨린 방수포 뒤 / 역무실 철제 캐비닛(문 둘, +x로 열림)
  { id: 'binteoTarp', kind: 'behind', region: 'binteo', at: [192, 28.15], eye: [192, -5.1, 26.7], yaw: yawTo(0, 1), box: [192, -5.0, 27.2, 2.2, 2.0, 0.6] },
  { id: 'binteoCabinet', kind: 'locker', region: 'binteoOffice', at: [201.1, 21.2], eye: [200.27, -4.45, 21.2], yaw: yawTo(1, 0), locker: { x0: 200.0, x1: 200.55, z0: 20.6, z1: 21.8, face: 'px', hinge: 'both' } },
];

// ── 물건(퓨즈·셔터 열쇠·사원증) 후보: 같은 방에 둘 이상 두지 않음은 rig가 region으로. far = 터널·빈터역, b2 = 지하 2층 방 ──
const it = (id, region, x, y, z) => ({ id, region, far: region === 'tunnel' || region === 'binteo' || region === 'binteoOffice', b2: region === 'machine' || region === 'lounge' || region === 'storage', pos: [x, y, z] });
export const ITEM_SPOTS = [
  it('dormTv', 'dorm', 6.62, 0.56, 9.35),                 // 숙직실 텔레비전 장 위
  it('concourseBench', 'concourse', 23.4, 0.46, 0.42),    // 대합실 벤치 위
  it('paidElevator', 'paid', 22.75, 0, 15.45),           // 고장 난 엘리베이터 옆 바닥
  it('restroomSink', 'restroom', 24.55, 0.83, 13.25),    // 세면대 옆
  it('landing', 'stairs', 17.45, -3, 21.0),              // 계단참 구석
  it('machineBench', 'machine', 3.6, -5.13, 25.35),      // 기계실 작업대 위
  it('machinePump', 'machine', 8.3, -6, 20.3),           // 펌프 옆 바닥
  it('loungeTable', 'lounge', 22.7, -5.24, 22.55),       // 휴게실 탁자 위
  it('loungeCounter', 'lounge', 28.65, -5.13, 23.6),     // 휴게실 싱크대 위
  it('storageShelf', 'storage', 33.2, -5.18, 19.5),      // 창고 선반 둘째 칸
  it('storageFloor', 'storage', 35.6, -6, 23.15),        // 창고 선반 사이 바닥
  it('platformBench', 'platform', 31.4, -5.54, 26.42),   // 승강장 벤치 위
  it('westway', 'westway', -6.2, -6, 31.0),              // 서쪽 점검 통로 바닥
  it('niche2', 'tunnel', 84.3, TRACK_Y, 37.35),          // 둘째 대피소 안
  it('cartBed', 'tunnel', 109.4, -6.25, 34.5),           // 보선 작업차 짐칸 위(북쪽 가장자리)
  it('tunnelFar', 'tunnel', 151.0, TRACK_Y, 36.35),      // 터널 깊은 곳 벽 밑
  it('binteoBags', 'binteo', 198.3, -5.1, 26.6),         // 빈터역 시멘트 포대 위
  it('binteoEnd', 'binteo', 227.6, -6, 27.6),            // 빈터역 동쪽 끝
  it('binteoDesk', 'binteoOffice', 203.0, -5.22, 19.75), // 빈터역 역무실 책상 위
  it('binteoStairs', 'binteo', 218.4, -3.96, 22.6),      // 막힌 계단 맨 위 칸
];
// 던질 것(캔·병) 후보 — 바닥
export const THROW_SPOTS = [
  ['tConcourse', 12.2, 0, 6.6], ['tPaid', 20.6, 0, 10.4], ['tDorm', 3.6, 0, 12.6], ['tPassage', 26.4, 0, 9.4],
  ['tLanding', 15.3, -3, 20.9], ['tMachine', 6.2, -6, 23.2], ['tLounge', 23.8, -6, 21.0], ['tStorage', 33.0, -6, 23.3],
  ['tPlatformW', 11.8, -6, 29.2], ['tPlatformE', 36.4, -6, 30.6], ['tTunnel1', 61.0, TRACK_Y, 35.9], ['tTunnel2', 124.5, TRACK_Y, 32.6],
  ['tBinteo1', 195.2, -6, 30.4], ['tBinteo2', 213.6, -6, 27.2],
].map(([id, x, y, z]) => ({ id, pos: [x, y, z] }));
// 이야기 메모 6장(고정) — data.js NOTES 순서와 같음: 선임 쪽지 · 근무일지(찢김) · 선임 휴대폰 · 1985년 신문 · 공사 일지 · 아버지 편지
export const NOTE_SPOTS = [
  { id: 'desk', region: 'office', pos: [5.5, 0.79, 2.45] },            // 역무실 책상(선임 쪽지 = ANCHORS.deskNote)
  { id: 'dormTable', region: 'dorm', pos: [3.15, 0.75, 10.15] },       // 숙직실 탁자
  { id: 'niche3', region: 'tunnel', pos: [136.25, TRACK_Y, 37.4] },     // 셋째 대피소 바닥(선임 휴대폰)
  { id: 'storageDesk', region: 'storage', pos: [30.3, -5.23, 25.3] },   // 창고 책상
  { id: 'binteoDesk', region: 'binteoOffice', pos: [204.0, -5.22, 19.7] },   // 빈터역 역무실 책상
  { id: 'loungeTable', region: 'lounge', pos: [21.85, -5.24, 22.2] },   // 휴게실 탁자
];
// 생존 수칙 조각 후보(첫 장 'desk'는 역무실 책상 고정)
export const SCRAP_SPOTS = [
  ['desk', 'office', 5.45, 0.79, 3.0], ['dormBed', 'dorm', 0.55, 0.62, 12.9], ['concourseAd', 'concourse', 9.2, 0, 0.45],
  ['gates', 'paid', 12.4, 0, 9.0], ['restroom', 'restroom', 25.1, 0, 15.45], ['landing', 'stairs', 14.6, -3, 21.25],
  ['machine', 'machine', 12.4, -6, 18.6], ['lounge', 'lounge', 27.4, -6, 19.6], ['storage', 'storage', 30.0, -6, 18.6],
  ['platformW', 'platform', 1.6, -6, 27.0], ['westway', 'westway', -3.0, -6, 30.65], ['niche1', 'tunnel', 56.3, TRACK_Y, 37.35],
  ['tunnelMid', 'tunnel', 100.0, TRACK_Y, 32.35], ['binteo', 'binteo', 189.6, -6, 27.0], ['binteoOffice', 'binteoOffice', 210.7, -6, 24.9],
  ['binteoStairs', 'binteo', 217.2, -4.82, 24.0],
].map(([id, region, x, y, z]) => ({ id, region, pos: [x, y, z] }));

// ── 방송 스피커(역무실 방송 패널에서 고름) ──
export const SPEAKERS = {
  concourse: [18.0, 2.78, 4.0],
  platform: [20.0, -2.48, 29.5],
  tunnel: [96.0, -3.45, 34.4],
  binteo: [207.0, -2.48, 29.5],
};

// ── CCTV(역무실 의자 E): 1장 CCTV와 같은 모양 { ch, label, pos, target, fov } ──
export const CCTV = [
  { ch: 1, label: '대합실', pos: [7.6, 2.7, 7.5], target: [27.5, 0.6, 3.2], fov: 52 },
  { ch: 2, label: '승강장', pos: [39.4, -2.62, 26.5], target: [8.0, -5.6, 30.2], fov: 56 },
  { ch: 3, label: '계단', pos: [16.0, 2.65, 15.7], target: [16.0, -4.2, 24.5], fov: 62 },
  { ch: 5, label: '터널 입구', pos: [41.9, -3.55, 36.3], target: [62.0, -6.4, 34.0], fov: 46 },
];

// ── 앵커: 이름 → [x, y, z] (y는 바닥 높이, 물건은 놓이는 면 높이) ──
// 역무실 안 물건 자리는 1장 js/ch1/data.js ANCHORS와 같음(1장 역무실을 그대로 다시 씀)
export const ANCHORS = {
  playerStart:     [4.2, 0, 3.4],
  itStart:         [-9.2, -6, 31.1],      // 서쪽 점검 통로 막다른 곳(쇠창살 바로 앞)
  lair:            [-10.0, -6, 31.1],     // 휜 쇠창살
  deskNote:        [5.5, 0.79, 2.45],     // 역무실 책상 위 선임 쪽지
  deskScrap:       [5.45, 0.79, 3.0],     // 수칙 조각 첫 장
  exitPanel:       [29.85, 1.35, 7.6],    // 셔터 제어반(벽면 가운데)
  exitPanelFront:  [29.3, 0, 7.45],       // 제어반 앞에 서는 곳
  shutterIn:       [29.3, 0, 4.0],        // 셔터 안쪽(대합실)
  shutterOut:      [30.8, 0, 4.0],        // 셔터 바로 바깥
  outsideStairs:   [35.0, 2.16, 4.0],     // 바깥 계단 중간(여기부터 이김 구역)
  exitTop:         [37.7, 3.6, 4.0],
  paPanel:         [5.85, 1.42, 5.94],
  dormDoorIn:      [0.8, 0, 6.9],
  dormDoorOut:     [0.8, 0, 5.4],
  officeChair:     [4.6, 0, 2.5],
  officeMonitor:   [6.3, 0.78, 2.5],
  officeSwitch:    [6.92, 1.3, 4.5],
  officeDoorIn:    [6.5, 0, 5.3],
  officeDoorOut:   [7.6, 0, 5.3],
  clipboard:       [5.6, 0.79, 3.4],
  journal:         [5.6, 0.79, 1.6],
  radio:           [6.5, 0.79, 3.55],
  gateButton:      [6.5, 0.79, 1.45],
  wallClock:       [0.02, 2.2, 3.0],
  bench:           [24, 0, 0.6],
  stairsTop:       [16, 0, 16.2],
  stairsLanding:   [16, -3, 21.0],
  platformMid:     [20, -6, 29.2],
  platformEast:    [38.6, -6, 31.0],
  tunnelMouth:     [43.0, TRACK_Y, 34.6],
  cart:            [110.1, TRACK_Y, 34.0],
  binteoWest:      [186.5, -6, 30.5],
  binteoPlatform:  [207.0, -6, 29.0],
  machineDoorOut:  [11.4, -6, 26.6],
  loungeDoorOut:   [20.6, -6, 26.6],
  storageDoorOut:  [36.0, -6, 26.6],
  binteoDoorOut:   [206.0, -6, 26.6],
};
// 이기는 곳: 셔터 밖 계단 위쪽 절반
export const EXIT_ZONE = { x0: 34.0, x1: 38.0, z0: 1.0, z1: 7.0 };
