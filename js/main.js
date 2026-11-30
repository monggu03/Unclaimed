// 인수인계 / Unclaimed — 진입점: 실제 모듈을 연결한다.
import * as THREE from 'three';
import { Renderer } from './render.js';
import { audio } from './audio.js';
import { ui } from './ui.js';
import { makeFigure, loadFigureAssets } from './props.js';
import { bootGame } from './game.js';

// 장(chapter) 고르기: URL ?ch=1 (기본 1). 새 장은 js/ch<N>/index.js를 만들고 여기에 한 줄 더한다.
// 없는 장 번호면 1장으로(경고만).
const CHAPTERS = {
  1: () => import('./ch1/index.js'),
};
const chWant = parseInt(new URLSearchParams(location.search).get('ch') || '1', 10);
if (!CHAPTERS[chWant]) console.warn('[main] 없는 장 ?ch=' + chWant + ' — 1장으로');
const chapterP = (CHAPTERS[chWant] || CHAPTERS[1])().then(m => m.chapter || m.default);

// 실행할 수 없는 환경이면 빈 화면 대신 안내를 띄운다(index.html <head>의 window.__unclaimedFatal)
function fatal(why, err) {
  if (err) console.error('[main]', why, err);
  if (typeof window.__unclaimedFatal === 'function') window.__unclaimedFatal(why);
}

// 인물 모델(figures.glb)을 먼저 불러옴. 실패하거나 6초 넘게 응답이 없으면 props가 절차적 모델로 정하고
// 늦게 온 모델은 이번 판에 쓰지 않는다(인물이 섞이지 않게). 시작 화면이 영영 안 뜨는 일은 없다.
// 웹 빌드(tools/build_web.py)는 .glb를 못 올리는 호스트용으로 다른 파일을 가리키는 <meta name="unclaimed-figures">를 넣는다.
if (typeof ui.loading === 'function') ui.loading('역 불을 켜는 중…');
await loadFigureAssets(document.querySelector('meta[name="unclaimed-figures"]')?.content || undefined, { timeoutMs: 6000 })
  .catch((e) => console.warn('[main] 인물 모델 불러오기 실패 — 대체 모델 사용', e));
const chapter = await chapterP;
if (typeof ui.loading === 'function') ui.loading(null);

const canvas = document.getElementById('game');
let game;
try {
  ({ game } = bootGame({ THREE, Renderer, audio, ui, makeFigure, canvas, chapter }));
} catch (e) {
  fatal('webgl', e);
  throw e;
}

// 시작 화면 뒤에 보이는 장면(이 게임의 얼굴)은 장이 정함(chapter.titleScene).
// '근무 시작'을 누르면 덩어리는 치우고 원래 intro(검은 화면, 전화)로.
game.titleScene(chapter.titleScene || {});

// 시작 버튼(사용자 제스처) → 소리 켜기 → 포인터 락 → intro
ui.title(() => {
  try { audio.init(); } catch (e) { console.error('[main] audio.init', e); }
  game.start();
});
