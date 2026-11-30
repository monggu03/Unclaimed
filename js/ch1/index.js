// 인수인계 / Unclaimed — 1장 '솔고개역' (00:30~02:40). main.js가 ?ch=1(기본)이면 이걸 bootGame({ chapter })에 넘긴다.
// 장 하나 = { id, data, beats, buildWorld, rig, intro, titleScene } (SPEC '모듈 API → chapter', '2장 추가하는 법')
import * as data from './data.js';
import * as beats from './beats.js';
import { buildWorld } from './station.js';
import { rig } from './rig.js';

export const chapter = {
  id: 1,
  data,          // 장 데이터: ANCHORS·CCTV·RULEBOOK·SCRIPT·CLOCK·BEATS(순서)·ENDCARD·JOURNAL·SEVEN_LINES·SOUND_PLACES …
  beats,         // 비트 모듈: BEAT_DEFS, beforeEnter, ruleStep, zoneLevels, JOURNAL_VIEW, overInfo
  buildWorld,    // (scene) → world (SPEC world 계약 + 1장 officeDoor·emergencyGate·chain·setClock)
  rig,           // (g, k) → 1장 장치·규칙 훅 (문·게이트·조명 규칙·손님 단계·CCTV·상호작용)
  // 건너뛸 수 있는 첫 비트(검은 화면 전화)와 '한 번 봤음' 저장 키
  intro: { beat: 'intro', seenKey: 'unclaimed.introSeen' },
  // 시작 화면 뒤에 보이는 장면(이 게임의 얼굴): 불 꺼진 대합실, 손전등 원 안의 역명판, 원 가장자리에 걸린 덩어리 하나.
  // 원은 오른쪽(글씨에 안 가리게), 덩어리는 원 오른쪽 아래 가장자리에 반쯤 걸침. dark = 이 화면에서 꺼 두는 구역
  titleScene: { pos: [12.6, 5.4], yaw: 0.256, pitch: 0.05, aim: { x: 0.45, y: 0.02 }, blob: [15.0, 0, 1.6], dark: ['concourse', 'gates'] },
  // 끝 카드가 뜰 때 진행 저장(이어하기·2장 시작 위반): 끝 위반 수와 02:40에 문을 연 적이 있나(게임오버 뒤 다시 해서 깬 경우 포함 — g.memo)
  // 끝 카드에 '2장으로'(game.finish가 bootGame의 goChapter로)
  next: 2,
  progress: g => ({ chapter: 2, v: g.state.violations, flags: { doorOpened: !!(g.memo && g.memo.doorOpened) } }),
};
export default chapter;
