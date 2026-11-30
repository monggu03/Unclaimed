// 인수인계 / Unclaimed — 2장 「회송」 (03:15~03:44). main.js가 ?ch=2(또는 이어하기)면 이걸 bootGame({ chapter })에 넘긴다.
// 장 하나 = { id, data, beats, buildWorld, rig, intro, titleScene } (SPEC '모듈 API → chapter', '2장 추가하는 법', docs/CH2.md)
import * as data from './data.js';
import * as beats from './beats.js';
import { buildWorld } from './train.js';
import { rig } from './rig.js';

export const chapter = {
  id: 2,
  data,          // TRAIN·ANCHORS·STOPS·RULEBOOK·SCRIPT·PHONE·CLOCK·BEATS·ENDCARD(·_LEAVE)·RULES·MIRROR·RUN·REDPEN_OVER …
  beats,         // BEAT_DEFS(b0315 → end, + 조기 엔딩 leave), beforeEnter, overInfo
  buildWorld,    // (scene) → world (SPEC world 계약 + doors·gangways·cabDoors·glass·setCar·carOf·mirrorPlanes·scenery·walk)
  rig,           // (g, k) → 2장 장치·규칙 훅(반사·문·연결문·운전실·손님 단계·수칙 판정·열차 흔들림·소리)
  // 건너뛸 첫 비트 없음(장 카드와 '03:15'는 짧다)
  intro: null,
  // 장 중간 이어하기: 체크포인트마다 진행 저장에 비트를 남기고, 시작 화면 '이어하기'는 그 비트 체크포인트로(game.js chapter.resume — 공용 저장 쪽이 지원할 때)
  resume: true,
  // 시작 화면 뒤 장면: 비상등만 켜진 솔고개 승강장, 불 켜진 3호차 창 너머 남쪽 좌석(아직 아무도 없음). 원은 오른쪽
  titleScene: { pos: [11.4, 29.0], yaw: -2.25, pitch: 0.04, aim: { x: 0.42, y: 0.03 }, dark: [] },
};
export default chapter;
