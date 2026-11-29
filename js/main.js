// 인수인계 / Unclaimed — 진입점: 실제 모듈을 연결한다.
import * as THREE from 'three';
import { buildWorld } from './world.js';
import { Renderer } from './render.js';
import { audio } from './audio.js';
import { ui } from './ui.js';
import { makeFigure, loadFigureAssets } from './props.js';
import { bootGame } from './game.js';

// 인물 모델(figures.glb)을 먼저 불러옴. 실패하면 props가 절차적 모델로 대체하므로 멈추지 않음
await loadFigureAssets();

const canvas = document.getElementById('game');
const { game } = bootGame({ THREE, buildWorld, Renderer, audio, ui, makeFigure, canvas });

// 시작 화면 뒤에 보이는 장면(이 게임의 얼굴): 불 꺼진 대합실, 손전등 원 안의 역명판, 원 가장자리에 걸린 덩어리 하나.
// '근무 시작'을 누르면 덩어리는 치우고 원래 intro(검은 화면, 전화)로.
// 원은 오른쪽(글씨에 안 가리게), 덩어리는 원 오른쪽 아래 가장자리에 반쯤 걸침.
game.titleScene({ pos: [12.6, 5.4], yaw: 0.256, pitch: 0.05, aim: { x: 0.45, y: 0.02 }, blob: [15.0, 0, 1.6] });

// 시작 버튼(사용자 제스처) → 소리 켜기 → 포인터 락 → intro
ui.title(() => {
  try { audio.init(); } catch (e) { console.error('[main] audio.init', e); }
  game.start();
});
