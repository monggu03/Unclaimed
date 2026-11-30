// 인수인계 / Unclaimed — 「막차 이후」(hunt): 소리로 사냥하는 '그것'을 피해 물건 셋을 모아 출구 셔터를 여는 모드. 기본 게임.
// main.js가 ?ch 없이(또는 ?ch=hunt) 열리면 이걸 bootGame({ chapter })에 넘긴다. docs/HUNT.md
import * as data from './data.js';
import * as beats from './beats.js';
import { buildWorld } from './world.js';
import { rig } from './rig.js';

export const chapter = {
  id: 'hunt',
  mode: 'hunt',  // UI: 제목 화면·조작 안내가 이 모드 것으로(ui.useMode)
  data,          // 튜닝·물건·수칙 조각·메모·대사 + layout.js 좌표(ANCHORS·CCTV)
  beats,         // intro → hunt → end
  buildWorld,    // 솔고개역(B1·B2) + 동쪽 터널 + 빈터역 (js/hunt/world.js)
  rig,           // 한 판의 규칙(js/hunt/rig.js) — g.hunt
  intro: null,
  // 시작 화면 뒤 장면: 불 꺼진 솔고개 승강장, 손전등 원 안쪽 끝에 서쪽 점검 통로 입구
  titleScene: data.TITLE_SCENE || { yaw: 0, pitch: 0.04, aim: { x: 0.42, y: 0.03 }, dark: [] },
};
export default chapter;
