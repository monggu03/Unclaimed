// 인수인계 / Unclaimed — 진입점: 실제 모듈을 연결한다.
import * as THREE from 'three';
import { Renderer } from './render.js';
import { audio } from './audio.js';
import { ui } from './ui.js';
import { makeFigure, loadFigureAssets } from './props.js';
import { bootGame, loadProgress } from './game.js';

// 장(chapter) 고르기: ?ch 없음(또는 ?ch=escape) = 기본 게임 「막차 이후」 방탈출판(js/escape). ?ch=hunt = 늘 돌아다니는 그것(js/hunt). ?ch=1·2 = 이야기 장(1장·2장 원형).
// 새 장은 js/ch<N>/index.js를 만들고 여기에 한 줄 더한다. 없는 장이면 기본 게임으로(경고만).
const CHAPTERS = {
  escape: () => import('./escape/index.js'),
  hunt: () => import('./hunt/index.js'),
  1: () => import('./ch1/index.js'),
  2: () => import('./ch2/index.js'),
};
const chRaw = new URLSearchParams(location.search).get('ch') || 'escape';
const chWant = /^\d+$/.test(chRaw) ? parseInt(chRaw, 10) : chRaw;
if (!CHAPTERS[chWant]) console.warn('[main] 없는 장 ?ch=' + chRaw + ' — 기본 게임으로');
const chN = CHAPTERS[chWant] ? chWant : 'escape';
const chapterP = CHAPTERS[chN]().then(m => m.chapter || m.default);
// 장을 바꿀 때는 페이지를 다시 불러온다(가장 안전 — 장마다 world·조명·인물이 통째로 다름). 다른 쿼리(?capture 등)는 그대로
function goChapter(n) {
  const u = new URL(location.href);
  u.searchParams.set('ch', String(n));
  location.href = u.toString();
}
// 앞 장에서 넘어온 것: 진행 저장({ chapter, v, flags })이 이 장을 가리키면 그 값. 없으면(?ch=2 직접) null → 시작 위반 0, flags 없음
const prog = loadProgress();
const carry = prog && prog.chapter === chN && typeof chN === 'number' && chN > 1 ? { v: Math.max(0, Math.floor(+prog.v || 0)), flags: prog.flags || {} } : null;

// 실행할 수 없는 환경이면 빈 화면 대신 안내를 띄운다(index.html <head>의 window.__unclaimedFatal)
function fatal(why, err) {
  if (err) console.error('[main]', why, err);
  if (typeof window.__unclaimedFatal === 'function') window.__unclaimedFatal(why);
}

// 인물 모델(figures.glb)을 먼저 불러옴. 실패하거나 6초 넘게 응답이 없으면 props가 절차적 모델로 정하고
// 늦게 온 모델은 이번 판에 쓰지 않는다(인물이 섞이지 않게). 시작 화면이 영영 안 뜨는 일은 없다.
// 웹 빌드(tools/build_web.py)는 .glb를 못 올리는 호스트용으로 다른 파일을 가리키는 <meta name="unclaimed-figures">를 넣는다.
// 제목 화면·조작 안내를 모드 것으로 먼저(인물 모델을 기다리는 동안 1장 문구가 보이지 않게) — 장 모듈이 오면 chapter.mode로 다시 맞춤
if (typeof ui.useMode === 'function') { try { ui.useMode(chN === 'hunt' || chN === 'escape' ? chN : 'story'); } catch (e) { console.error('[main] ui.useMode', e); } }
if (typeof ui.loading === 'function') ui.loading('역 불을 켜는 중…');
await loadFigureAssets(document.querySelector('meta[name="unclaimed-figures"]')?.content || undefined, { timeoutMs: 6000 })
  .catch((e) => console.warn('[main] 인물 모델 불러오기 실패 — 대체 모델 사용', e));
const chapter = await chapterP;
if (typeof ui.loading === 'function') ui.loading(null);
// 제목 화면·조작 안내를 이 모드 것으로(hunt | story) — UI가 아직 모르면 그냥 둠
if (typeof ui.useMode === 'function') { try { ui.useMode(chapter.mode || 'story'); } catch (e) { console.error('[main] ui.useMode', e); } }

const canvas = document.getElementById('game');
let game;
try {
  ({ game } = bootGame({ THREE, Renderer, audio, ui, makeFigure, canvas, chapter, carry, goChapter }));
} catch (e) {
  fatal('webgl', e);
  throw e;
}

// 시작 화면 뒤에 보이는 장면(이 게임의 얼굴)은 장이 정함(chapter.titleScene).
// '근무 시작'을 누르면 덩어리는 치우고 원래 intro(검은 화면, 전화)로.
game.titleScene(chapter.titleScene || {});

// 시작 버튼(사용자 제스처) → 소리 켜기 → 포인터 락 → intro
const startNow = () => {
  try { audio.init(); } catch (e) { console.error('[main] audio.init', e); }
  game.start();
};
ui.title(startNow);
// 이어하기(시작 화면 '이어하기 — 2장 회송', 저장이 { chapter: 2 }일 때만 UI가 보여 줌): 저장된 장이 지금 장이면 바로 시작, 아니면 그 장으로 다시 불러옴
if (typeof ui.onContinue === 'function' && chapter.mode !== 'hunt' && chapter.mode !== 'escape') {
  ui.onContinue(saved => {
    const p = saved && typeof saved === 'object' && saved.chapter ? saved : loadProgress();
    if (p && p.chapter && p.chapter !== chapter.id && CHAPTERS[p.chapter]) goChapter(p.chapter);
    else startNow();
  });
}
