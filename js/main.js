// 인수인계 / Unclaimed — 진입점: 실제 모듈을 연결한다.
import * as THREE from 'three';
import { buildWorld } from './world.js';
import { Renderer } from './render.js';
import { audio } from './audio.js';
import { ui } from './ui.js';
import { makeFigure, loadFigureAssets } from './props.js';
import { bootGame } from './game.js';

// 실행할 수 없는 환경이면 빈 화면 대신 안내를 띄운다(index.html <head>의 window.__unclaimedFatal)
function fatal(why, err) {
  if (err) console.error('[main]', why, err);
  if (typeof window.__unclaimedFatal === 'function') window.__unclaimedFatal(why);
}

// 인물 모델(figures.glb)을 먼저 불러옴. 실패하면 props가 절차적 모델로 대체하므로 멈추지 않음.
// 응답이 없으면 6초까지만 기다린다(시작 화면이 영영 안 뜨는 일이 없게).
const LOAD_TIMEOUT = 6000;
if (typeof ui.loading === 'function') ui.loading('역 불을 켜는 중…');
{
  let timer = 0;
  // 웹 빌드(tools/build_web.py)는 .glb를 못 올리는 호스트용으로 다른 파일을 가리키는 <meta name="unclaimed-figures">를 넣는다.
  // timeoutMs: 시간이 넘으면 props가 대체 모델로 정하고, 늦게 온 모델은 이번 판에 쓰지 않는다(인물이 섞이지 않게).
  const url = document.querySelector('meta[name="unclaimed-figures"]')?.content || undefined;
  await Promise.race([
    loadFigureAssets(url, { timeoutMs: LOAD_TIMEOUT }).catch((e) => console.warn('[main] 인물 모델 불러오기 실패 — 대체 모델 사용', e)),
    new Promise((r) => { timer = setTimeout(() => { console.warn('[main] 인물 모델 응답 없음 — 대체 모델로 시작'); r(); }, LOAD_TIMEOUT + 500); }),
  ]);
  clearTimeout(timer);
}
if (typeof ui.loading === 'function') ui.loading(null);

const canvas = document.getElementById('game');
let game;
try {
  ({ game } = bootGame({ THREE, buildWorld, Renderer, audio, ui, makeFigure, canvas }));
} catch (e) {
  fatal('webgl', e);
  throw e;
}

// 시작 화면 뒤에 보이는 장면(이 게임의 얼굴): 불 꺼진 대합실, 손전등 원 안의 역명판, 원 가장자리에 걸린 덩어리 하나.
// '근무 시작'을 누르면 덩어리는 치우고 원래 intro(검은 화면, 전화)로.
// 원은 오른쪽(글씨에 안 가리게), 덩어리는 원 오른쪽 아래 가장자리에 반쯤 걸침.
game.titleScene({ pos: [12.6, 5.4], yaw: 0.256, pitch: 0.05, aim: { x: 0.45, y: 0.02 }, blob: [15.0, 0, 1.6] });

// 시작 버튼(사용자 제스처) → 소리 켜기 → 포인터 락 → intro
ui.title(() => {
  try { audio.init(); } catch (e) { console.error('[main] audio.init', e); }
  game.start();
});

