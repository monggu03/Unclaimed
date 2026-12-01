// 인수인계 / Unclaimed — 「막차 이후」 방탈출판(escape): 방 하나씩 탈출. 실수하면 그것이 깨어나 쫓아온다. 기본 게임.
// main.js가 ?ch 없이(또는 ?ch=escape) 열리면 이걸 넘긴다. hunt(늘 돌아다니는 그것)는 ?ch=hunt. docs/ESCAPE.md
import * as data from './data.js';
import * as beats from './beats.js';
import { buildWorld } from './world.js';
import { rig } from './rig.js';

export const chapter = {
  id: 'escape',
  mode: 'escape',  // UI: 제목·조작 안내(ui.useMode) — hunt 화면에 방탈출 문구
  data, beats, buildWorld, rig,
  intro: null,
  titleScene: data.TITLE_SCENE || { yaw: 0, pitch: 0.04, aim: { x: 0.42, y: 0.03 }, dark: [] },
};
export default chapter;
