# 인수인계 / Unclaimed — 브라우저 수직 슬라이스 SPEC

1인칭 저해상도 공포 게임의 1장 앞부분(00:30~02:40)을 브라우저에서 돌아가게 만든다. 막차 끊긴 가상의 지하철역 '솔고개역', 첫 야간 근무 날인 신입 역무원 김지우. 한국 괴담이 숨은 근무 수칙을 지키며 버틴다. 추격·숨기 없음. 수칙을 어길수록 '손님'이 한 칸씩 가까워진다(쫓아오지 않음, 움직이는 순간을 절대 안 보여 줌).

게임은 장(chapter) 단위로 나뉜다. 모든 장이 같이 쓰는 숫자(RES·EYE·PLAYER·IDS·PALETTE)는 `js/const.js`, 장마다 다른 배치·좌표·수칙·대사·비트 순서는 `js/ch<N>/data.js`(1장 = `js/ch1/data.js`)에 있다. **const.js와 장 data.js는 읽기만 하고 고치지 말 것.** 필요하면 보고서에 요청으로 적는다. 엔진 모듈(game·worldkit·render·audio·ui·props)은 장 데이터를 import하지 않고 `bootGame({ chapter })`로 주입받는다. 아래 라운드 기록에서 'const.js의 ANCHORS·SCRIPT…'처럼 1장 데이터를 가리키는 말은 이제 `js/ch1/data.js`다.

## 기술 규칙
- ES 모듈, 번들러 없음. `index.html`의 importmap: `"three": "./vendor/three.module.min.js"` (three r187을 esbuild로 최소화한 판, three.core.min.js도 같은 폴더). 테스트 페이지(tests/*.html)는 읽기 쉬운 `three.module.js`를 씀.
- 런타임 외부 네트워크 없음(오프라인·스팀 빌드에서도 같게). 라이브러리·글꼴은 전부 `vendor/`에 로컬로. 한글 글꼴은 `tools/subset_fonts.py`로 만든 서브셋이라, **새 문구에 KS X 1001 밖 글자·기호를 쓰면 스크립트를 다시 돌린다.** 새 오픈소스를 쓰면 `vendor/`에 넣고 `vendor/LICENSES.md`에 한 줄 추가.
- 실행할 수 없는 환경(WebGL2·importmap 없음)은 `index.html` <head>의 검사가 안내 화면을 띄운다. 인물 모델은 6초까지만 기다린다.
- 렌더: WebGLRenderer, antialias false, 캔버스 내부 해상도 480×270. 장면을 160×90(어둠)과 480×270(손전등 원 안)으로 두 번 그려 셰이더로 합성(아래 Renderer).
- 저폴리 + 캔버스로 그린 픽셀 텍스처(NearestFilter). 외부 이미지 파일 없음. 재질은 픽셀 단위 조명이 되는 MeshPhongMaterial(shininess 0)이나 MeshLambert 대신 Phong을 쓸 것(Lambert는 정점 조명이라 손전등 원이 큰 면에 안 맺힘 — 이전 프로토타입에서 확인된 버그).
- 성능: 동시에 켜진 라이트 8개 이하. 그림자는 손전등 SpotLight 하나만(BasicShadowMap, 512).
- 이전 프로토타입 참고(같은 기법): 숨바꼭질 프로토타입의 render.js, audio.js, main.js(이 저장소에는 없음). 저해상도 합성 셰이더, 손전등, Web Audio 합성 코드를 가져다 써도 됨(three r128 → r187 차이 주의: 라이트 세기 단위가 물리 기반, decay 기본 2, `outputColorSpace` 등).

## 파일과 담당
| 파일 | 담당 |
|---|---|
| js/worldkit.js(장 world 공용 부품), js/textures.js, js/props.js | World |
| js/render.js | Render |
| js/audio.js | Audio |
| index.html, css/ui.css, js/ui.js | UI |
| js/main.js(장 고르기), js/game.js(장과 무관한 엔진), js/input.js | Game |
| js/ch1/station.js (1장 역 배치) | World |
| js/ch1/beats.js, js/ch1/rig.js (1장 비트, 1장 장치·규칙 훅), js/ch1/index.js (1장 묶음) | Game |
| js/const.js, js/ch1/data.js, SPEC.md | 메인 세션 (읽기 전용) |

```
js/
  const.js        공용 상수만(RES·EYE·PLAYER·IDS·PALETTE)
  main.js         ?ch=N(기본 1)으로 장을 골라 bootGame({ …, chapter })
  game.js         엔진: 루프·입력·수칙 판정·손님·체크포인트·게임오버·CCTV·수칙지 (장 좌표·비트 이름 없음)
  worldkit.js     장 world를 짓는 부품: 면·구역 형광등·충돌·걷기·상호작용·makeWorld
  render.js audio.js ui.js props.js textures.js input.js
  ch1/            1장 '솔고개역'
    index.js      chapter 객체 (아래 '모듈 API → chapter')
    data.js       배치·앵커·경로·CCTV·수칙지·대사·근무일지·끝 카드·비트 순서·시계·소리 기본 자리
    beats.js      비트(BEAT_DEFS 등)
    rig.js        1장 장치·규칙 훅(역무실 문·비상게이트·조명 규칙·손님 단계·CCTV 연출·상호작용)
    station.js    buildWorld — 솔고개역 (worldkit으로)
```

다른 담당의 파일은 고치지 말 것. 각자 자기 모듈을 따로 확인할 수 있는 테스트 페이지를 `tests/<담당>.html`로 만들어도 된다.

## 모듈 API (계약). 이름과 모양을 지킬 것. 더 넣는 건 자유.

### chapter (js/ch<N>/index.js)
```js
export const chapter = {
  id: 1,
  data,        // import * as data from './data.js' — 아래 이름을 엔진이 읽음(없으면 그 기능이 빠짐)
               //   BEATS(비트 순서 배열), CLOCK({ 비트: 'HH:MM', end }), ANCHORS({ 이름: [x,y,z] } — playerStart 필수),
               //   CCTV([{ ch, label, pos, target, fov }]), RULEBOOK({ title, preface, stamp, redNote, lines, … }),
               //   SCRIPT.controlIdle(아무 때나 무전하면 오는 관제 응답), ENDCARD({ rows, hook }), SEVEN_LINES, SOUND_PLACES
  beats,       // import * as beats from './beats.js' — BEAT_DEFS(필수), beforeEnter(g, id), ruleStep(g, dt),
               //   zoneLevels(beat, zone), JOURNAL_VIEW, overInfo() (빠지면 건너뜀)
  buildWorld,  // (scene) → world (아래 world 계약)
  rig,         // (g, k) → 장 장치·규칙 훅 (아래). 없으면 기본값(장치 없음, 구역 늘 켜짐)
  intro: { beat: 'intro', seenKey: 'unclaimed.introSeen' },   // E 길게 눌러 건너뛰는 첫 비트, '봤음' 저장 키(없으면 건너뛰기 없음)
  titleScene: { pos:[x,z], yaw, pitch, aim:{x,y}, blob:[x,y,z], dark:[구역] },  // 시작 화면 뒤 장면(main이 game.titleScene에 넘김)
};
```
`rig(g, k)`: game이 `g`(비트에 넘기는 객체)를 만든 직후 한 번 부른다. `k` = 비트에 안 보이는 game 도구 `{ frameT(), enterCctv(ch?), toggleClip(), openJournal(), closeJournal() }`. 돌려주는 객체(모두 선택, 단 `guestStages`는 필수):
```js
{
  api: { … },                     // g에 더해짐(1장: openDoor·closeDoor·lockDoor·doorOpen·closeGate·gateOpen·doorPos·inOffice·nearDoor)
  snapshot() → {…},               // 체크포인트에 같이 저장(1장: { door, gate })
  restore(snap), reset(), jump(), // 체크포인트 복원(손전등 다음) / 처음부터 / 디버그 점프 때 장치 상태
  flags() → {…},                  // 판마다 새 g.flags(1장: { fake8: false })
  zoneOn(z), zoneLevel(z), zoneEmergency(z), half: { zone, on() },   // 구역 조명 '평소' 값(게임오버·깜빡임·강제 소등은 game이 먼저 거름)
  guestStages: [{ a: 앵커, pose, yaw | faceA }, ×4],   // 손님 0·1·2단계(위반 수) + 3(게임오버 때 방 안)
  stareZones(stage) → [구역],      // 손님을 오래 보면 0.5초 꺼지는 구역
  doorway: [x,y,z],               // 문을 열어 버린 게임오버(fatal(n, { door:true }))에서 손님이 서는 자리
  cctvFirst, cctvPeek(ch) → ch|null, cutGuest(stage, ch) → [x,y,z]|null,   // 처음 채널 / 처음 켤 때 먼저 스치는 채널 / monitorCut 때 손님 자리
  clipExtra(flags) → { n, text, font } | null,         // 수칙지에 더해지는 줄(1장: 02:40 여덟째 줄)
  label(id) → 문자열|undefined, interact(id),           // E 대상 이름(prompt)과 E. 비트의 onInteract가 먼저
}
```

### worldkit.js (장 world 공용 부품)
```js
import { createKit } from '../worldkit.js';
const kit = createKit(scene, { zones: ['car1', …], zoneOf(x, y, z) → [구역, 반쪽 0|1], splitX: [], splitZ: [], em: { fill, k },
                              background?, fog?: [색, 밀도], ambient?: [색, 세기] });
kit.box(x0,y0,z0, x1,y1,z1, 텍스처 | { all, side, top, bot, px, nx, py, ny, pz, nz }, { col, occl })   // col = 충돌 상자
kit.wall(x0,z0, x1,z1, y0,y1, f) / kit.plate(면, cx,cy,cz, w,h, s) / kit.quad(P, UV, s) / kit.face(면, lo, hi, s)
kit.solo(이름, () => { …box… }, { zone: [구역, 반쪽], occl }) → THREE.Group   // 따로 움직이는 물건(문짝 등)
kit.interact(obj, id, label) / kit.hitBox(id, label, cx,cy,cz, sx,sy,sz) / kit.halo(면, cx,cy,cz, w,h, 색, k)
kit.zmat(구역, 반쪽, 텍스처) / kit.colliders / kit.dynamicCols.push(() => kit.seg(…) | null) / kit.occluders / kit.Z[구역].emPos·halfPos
kit.fixture(구역, x,y,z, alongX, part, tilt, em) → kit.buildTubes({ dead, seed }) / kit.zoneLights({ 구역: [위치, 세기, 거리, 감쇠, 채움] })
kit.finish()                      // 배치를 다 지은 뒤 한 번: 면 → 메시, 구역 조명 칠하기
kit.motion(floorAt)               // floorAt(x,z) → 높이|null 로 moveCircle·free를 만듦
kit.updateZones(dt)               // world.update 안에서(형광등 깜빡임)
kit.makeWorld({ anchors: kit.anchorsOf(ANCHORS), update, …장 전용 API }) → world   // 아래 계약 모양
```
텍스처 이름은 `js/textures.js`의 것(새 텍스처는 textures.js에 `def`로 더함).

### world (chapter.buildWorld의 결과, 1장 = js/ch1/station.js)
```js
import { buildWorld } from './ch1/station.js';
const world = buildWorld(scene); // THREE.Scene에 역 전체를 추가
world.floorAt(x, z)            // 걸을 수 있는 바닥 높이(number) 또는 null(못 감). 계단은 경사.
world.moveCircle(pos, dx, dz, r) // pos {x,y,z}를 충돌 처리하며 이동(축 분리), pos.y = floorAt
world.occluders                // THREE.Object3D[] — 시야/손전등 가림 판정용 벽·큰 가구 메시
world.zones                    // { office, concourse, gates, paid, stairs, platform } 각각:
                               //   { setOn(bool), isOn(), flicker(seconds), setEmergency(bool) }  형광등 그룹
world.anchors                  // { [ANCHORS 이름]: THREE.Vector3 }
world.interactables            // Map<id, THREE.Object3D>  (mesh.userData.interact = { id, label })
world.emergencyGate            // { open(), close(), isOpen() } 열리면 충돌 해제
world.monitorMesh              // 역무실 책상 모니터의 화면 메시 (Render가 CCTV 텍스처를 붙임)
world.chain                    // 계단참 체인 메시
world.update(dt, t)            // 형광등 깜빡임 등
world.reduceFlicker, world.lights, world.isFree(x, z, r)   // worldkit makeWorld가 채움
// ↓ 1장 전용(1장 rig·비트만 씀, 엔진은 안 씀): officeDoor, emergencyGate, chain, monitorMesh, setClock, wallClock, zoneOf
```
- 엔진(game)이 world에서 쓰는 것: floorAt·moveCircle·isFree·occluders·zones·anchors·interactables·update·reduceFlicker, 있으면 monitorMesh(CCTV 화면)·setClock(비트 시계).
- 역 배치: js/ch1/data.js의 AREAS / OFFICE / GATES / SHUTTER / ELEVATOR / ANCHORS를 따른다. 벽은 공간 경계에, 공간끼리 이어지는 곳(대합실↔유료 구역은 개찰구 줄, 유료 구역↔계단 입구, 대합실↔화장실 통로)만 뚫는다. 역무실은 동쪽 벽에 유리창과 문.
- **역무실 문은 E로 열고 닫는 여닫이문**(플레이어가 드나드는 유일한 길). 02:30 노크 비트 동안 game이 닫고 잠근다. `world.officeDoor = { open(), close(), isOpen(), lock(bool), isLocked(), mesh }` (mesh.userData.interact = { id: 'officeDoor', label: '문 열기/닫기' }).
- 비상게이트도 E로 여닫는다(직원인 플레이어는 여기로 개찰구를 지나감). 일반 개찰구 9대는 막혀 있음.
- 시각 요소: 타일 벽, 형광등 줄, 초록 출구 표지(픽토그램), 역명판 3단 표기(솔고개 / Solgogae / 松峴, 손전등으로 가까이 비춰야 영문·한자가 읽히게 작은 글씨), 가상 노선 '0호선' 쑥색(PALETTE.line0) 띠, 개찰구 9대 + 비상게이트, 발권기, 벤치, 셔터, 고장 난 엘리베이터(종이 '점검 중'), 화장실 앞 통로(막다른 곳), 계단과 계단참 체인('야간 출입 통제'), 승강장(안전선만, 스크린도어 없음), 선로, 양 끝 터널 입구. 역무실: 책상, 의자, 모니터, 수칙지 클립보드, 근무일지, 무전기와 충전기, 비상게이트 버튼 패널, 조명 스위치, 벽시계, 유리창, 문.
- 실제 서울교통공사 로고·노선색·폰트·광고 금지. 가짜 광고판 1~2개(바랜 치과/학원, 모델 얼굴이 흐림)는 좋음.

### props.js (인물과 '정해지는' 물건)
```js
import { makeFigure } from './props.js';
const obj = makeFigure(kind, opts?) // THREE.Object3D, 발이 y=0, 앞이 -z(기본). userData.kind = kind
```
kind: `senior`(선임 역무원, 조끼, 얼굴은 픽셀 몇 개 수준으로 뭉개짐) · `drunk`(취객, 손전등을 비추면 보이는 눈 = 검은 사각 2개) · `faceless`(달걀귀신 승객, 얼굴이 매끈) · `guest`(손님: 사람보다 10% 큰 키, 팔이 무릎 아래, 완전 검정이라 빛을 받아도 구멍처럼 보임; `obj.userData.setPose('back'|'facing'|'glass')`) · `extinguisher`(소화기) · `blob`(정해지기 전 어두운 흐릿한 덩어리) · `seated`(벤치에 앉은 사람 형체) · `shadow`(어둑시니: 사람 모양 그림자, `obj.userData.setGrowth(0..1)`로 커짐).
- 사람 형체는 MakeHuman(CC0) 기반 메시(`vendor/makehuman/figures.glb`, 사람당 1300~2400 삼각형, 뼈 21개). `loadFigureAssets()`를 게임 시작 전에 await, 실패하면 절차적 모델로 대체. 걸을 때 `userData.setWalk(phase|null)`. 얼굴이 있는 kind는 `userData.face`(머리 메시)와 `userData.hasEyes`(bool)를 둔다.
- 괴물 원칙: 틀린 비율, 사람과 거의 같음, 얼굴은 끝까지 흐림. 귀엽거나 만화 같은 기호(X자 눈 등) 금지.

### render.js
```js
import { Renderer } from './render.js';
const r = new Renderer(canvas);   // 480×270, 합성 셰이더 준비
r.camera                         // THREE.PerspectiveCamera(70)
r.setScene(scene)
r.setOccluders(meshes)           // world.occluders
r.flashlight                     // { on:boolean } — 카메라에 붙은 SpotLight(그림자 512). 원 반경도 이걸로 연출
r.setupCCTV(CCTV, world.monitorMesh) // 채널별 카메라 + 80×45 렌더 타깃, 모니터용 2×2 합성 텍스처를 monitorMesh에 붙임
r.cctvMode(ch | null)            // 숫자면 그 채널을 전체 화면(160×90 느낌, 주사선)으로, null이면 일반 시점
r.inFlashlight(pos, radius=0.3)  // 0..1 — 손전등이 켜져 있고, pos가 화면 안 원 안쪽일수록 1, 벽에 가리면 0
r.onScreen(pos)                  // 0..1 — 시야 중앙에 가까울수록 1(손전등 무관), 가리면 0
r.fx                             // { flash, red, fade(1=보임), collapse(0..1: 160→80→40으로 뭉개짐), shake, lowres(bool) }
r.render(dt, t)
```
- 합성 셰이더: 손전등 원 안은 480×270 장면, 밖은 160×90 장면. 원 테두리는 보이지 않게, 빛이 약해지는 만큼 화질도 서서히 내려가게(플레이테스트: 테두리가 어색함). 디더링, 색 단계 줄이기, 필름 잡음, 비네트. 레퍼런스: 숨바꼭질 프로토타입의 render.js.
- 손전등이 꺼지면 원 반경 0. 켜면 원 반경 약 화면 높이의 30%.

### audio.js
```js
import { audio } from './audio.js';
audio.init()                       // 사용자 제스처 안에서 호출
audio.setListener(pos, forward)    // THREE.Vector3 둘
audio.ambience(on)                 // 환기 팬, 형광등 120Hz 웅웅, 먼 터널 바람, 가끔 에스컬레이터 덜컥
audio.play(name, { pos?, volume? }) // 이름 목록은 아래. pos 있으면 HRTF 방향 소리
audio.voice(speaker, text, { pos?, radio? }) => Promise // 사람 목소리 대신 '말소리처럼 들리는' 합성(포먼트 필터 웅얼거림). 길이 = 글자 수 × 약 0.07초. radio면 무전 필터 + 잡음. 자막은 UI가 띄움
audio.silence(seconds)             // 환경음까지 전부 잠깐 끊음(큰 사건 직전 0.7초용)
audio.setViolation(n)              // 0~2: 위반이 늘수록 환경음 층이 하나씩 빠지고 안내 차임 한 음이 반음 틀어짐
audio.setVolume(v)
```
play 이름: `knock`(역무실 문 노크, 세 번), `beep`(교통카드 단말기 "삑", 위반 신호), `chime`(직접 작곡한 4음 안내 차임), `switch`, `door`, `gate`(비상게이트), `radioIn`(무전 수신 칙), `radioOut`, `static`, `footstep`(플레이어), `stepOther`(다른 사람 발소리, pos), `paper`(수칙지 넘김), `flicker`(형광등 틱틱), `phoneRing`, `phoneHang`, `stinger`(위반 순간 짧은 저음 충격), `gameover`, `decide`(무언가가 정해지는 순간 아주 작은 '틱'), `breath`(뒤에서 숨소리).
- 실제 서울 지하철 환승음악·안내방송 금지.

### ui.js (+ index.html, css/ui.css)
```js
import { ui } from './ui.js';
ui.init()                                  // index.html의 오버레이 요소 연결
ui.title(onStart)                          // 시작 화면 + 콘텐츠 안내(죽음·고독사 소재, 갑자기 놀라는 장면) + 헤드폰 권장
ui.subtitle(text, { speaker, src, ms })    // 화면 아래 자막. src: phone|voice|radio|sound → [전화] [무전] 표시
ui.prompt(label | null)                    // 화면 중앙 아래 "E 무엇" (hold면 진행 막대: ui.hold(0..1))
ui.objective(text | null)                  // 왼쪽 위 손글씨 메모 느낌 한 줄
ui.clock(text)                             // 오른쪽 위 작은 시계(역무실 벽시계와 같은 시각)
ui.clipboard.open(state) / close() / isOpen()
  // state = { lines:[{ n, text, font, struck }], preface, title, stamp, redNote:{line,text}, extra?:{n,text,font} }
  // typewriter = 'Nanum Gothic Coding'(옛 타자기 느낌, 약간 번진 잉크), laser = 'Noto Sans KR'(지나치게 깔끔), redpen = 'Nanum Pen Script'(빨강)
  // struck: 어긴 줄은 빨간 줄로 그어짐. 수칙지를 보는 동안 게임은 계속 진행(무방비)
ui.journal.show({ title, rows:[{time, text}], names:[{name, red}] }) / hide()  // 근무일지(앞장에 빨간 이름들)
ui.radio(state)                            // 'hidden'|'idle'|'rx'|'tx' — 화면 오른쪽 아래 무전기 그림(화면 안 물건 느낌)
ui.cctv(info | null)                       // { ch, label, time } — CCTV 모드 오버레이(REC, 채널, 시각, 채널 버튼 안내 1 2 3 5)
ui.timeCard(text, ms)                      // "석 달 뒤", "솔고개역, 00:30" 같은 검은 화면 자막
ui.fadeBlack(on, ms)
ui.gameOver({ names }, onRetry)            // 근무일지 페이지, 앞사람들 이름 아래 '김지우'가 빨간 글씨로 써짐 → 다시 하기
ui.endCard({ violations, time }, onRestart) // 수직 슬라이스 끝 카드
ui.pause(on) / ui.settings → { sens, volume, subs, lowres } 변경 콜백 ui.onSettings(fn)
ui.toast(text)                             // 조작 안내 짧게
```
- 화면은 16:9 캔버스 하나 + 그 위 HTML 오버레이. 페이지는 다크(배경 #0b0a0d), 폰트(전부 vendor/fonts): 제목 Song Myung, 숫자/CCTV Galmuri, 본문 Noto Sans KR, 수칙지 타자기 Solgogae Type, 손글씨 Solgogae Pen.
- 체력바·미니맵 없음. 모든 정보는 화면 안 물건처럼.
- 페이지 아래에 조작법 줄, 설정(마우스 감도, 소리, 자막, '어둠 속 저해상도' 끄기), 짧은 소개 카드. 모바일이면 "키보드와 마우스가 있는 컴퓨터에서" 안내.

### main.js / game.js / ch1/beats.js / ch1/rig.js / input.js (Game)
```js
import { bootGame } from './game.js';
const { game, world, renderer } = bootGame({ THREE, Renderer, audio, ui, makeFigure, canvas, chapter, buildWorld? });
// buildWorld를 따로 넘기면 chapter.buildWorld 대신(테스트의 가짜 world). audio.setPlaces(data.SOUND_PLACES)·ui.useChapter(data)를 부름
game.titleScene(chapter.titleScene)   // 시작 화면 뒤 장면
```
- 이 아래 비트·수칙은 1장 이야기다. game.js에는 1장 좌표·비트 이름이 없고, 1장 분기는 ch1/rig.js 훅과 ch1/beats.js에 있다.
- 조작: WASD 이동, 마우스 시점(포인터 락, 방향키 대체), Shift 빠른 걸음, C 웅크리기, F 손전등, Q 수칙지(누르면 열고 다시 누르면 닫기), E 상호작용(대상 이름이 prompt에 뜸), R 무전(누르고 있으면 송신), Esc 일시정지. CCTV 모드(의자에서 E): 1·2·3·5 채널, E/Esc로 나옴.
- 상호작용 대상 찾기: 카메라 정면 2.6° 원뿔 안에서 시선에 가장 가까운 `userData.interact`(가림 판정 포함, 2m 안). world가 보이지 않는 판정 프록시를 둠.
- 상태: `{ beat, violations, officeLight, flashlight, struck:Set, checkpoint }`. 체크포인트 = 각 비트 시작 시점 스냅샷.
- 수칙 판정 함수 하나로 통일: `lit(obj)` = renderer.inFlashlight(머리/중심) > 0.5. 벤치·그림자는 6m 안에서만, 0.4초 경고(그림자가 부풀고 저음) → 2.0초 위반.
- 위반(`violate(ruleN)`): 수칙지의 그 줄에 빨간 줄, `audio.play('beep')` + `stinger`, 모든 구역 형광등이 0.25초 꺼졌다 켜짐(그 사이 손님이 다음 단계 자리로 순간이동), 위반 1회에 대합실 조명 절반 끄기, 2회에 유료 구역 끄기, `audio.setViolation(n)`. 3회째 = 게임오버 연출(조명 전부 꺼짐 → r.fx.collapse 0→1 → 정적 3초 → 뒤에서 beep → ui.gameOver) → 체크포인트에서 다시.
- 손님 자리: 위반 0 → guestStage0(승강장 끝, CCTV 3번에서만 보임, 등 돌림), 1 → guestStage1(개찰구 안쪽, 역무실 쪽을 봄), 2 → guestStage2(역무실 유리창 밖, 'glass' 자세).
- '비추면 정해진다': `blob`을 빛 중심(가운데 점 근처)에 0.3초 넘게 비추면 후보 하나로 교체(`audio.play('decide')` + `renderer.flashlight.dip` + 짧은 소리 자막). 위반 0 → extinguisher, 1 → seated/faceless 사람 형체, 2 → guest. 바뀐 뒤엔 그대로.
- 비트 (수직 슬라이스):
  1. **intro**: 검은 화면, 전화벨 → 수화기 → SCRIPT.intro를 전화 자막으로 → '석 달 뒤' → '솔고개역, 00:30'. 3초 뒤부터 'E 길게 눌러 건너뛰기'.
  2. **b0030**: 역무실. 선임(senior)이 서 있다. 다가가면(2m) SCRIPT.senior. 수칙지를 책상에 두고 문으로 나가 셔터 쪽으로 걸어가서, 안 볼 때 사라진다. 할 일: "수칙지 확인(Q)". 수칙지를 한 번 열었다 닫으면 다음.
  3. **b0040**: 할 일 "CCTV 2번 확인". CCTV 2번에 발권기 옆에 '사람'(seated가 아니라 서 있는 사람 형체)이 보인다. 가서 보면 그 자리에 blob → 비추면 정해짐(위반 0이면 소화기). 역무실로 돌아와 CCTV 2번을 보면 비어 있음(사람이 아니라 소화기가 찍힘). 벤치에는 따로 benchBlob이 있고, 그걸 비추면 수칙 1 위반.
  4. **b0105**: CCTV 1번(개찰구)에 취객. 할 일 "개찰구 승객 확인". 3m 안에서 얼굴을 1초 비추면 화면이 당겨져 눈(젖은 반사광)이 보임 → 할 일 '승객 내보낼지 판단 (수칙 3)' → 비상게이트로 내보냄 → SCRIPT.drunkLeave → 사라짐. 얼굴을 안 비추고 열어 주면 수칙 3 위반.
  5. **b0140**: 가짜 무전(호출부호 없음, 닫히는 '칙' 없음) SCRIPT.fakeRadio → hush(바닥 .3) → 계단 아래에서 SCRIPT.stairsVoice(최대 3번, 9초 간격, 둘째부터 '체인 앞에서') + 올라오는 발소리(ROUTES.stairsUp) → 체인. 발소리가 멈추고 3초 뒤 할 일 '관제에 확인 [R]'. R로 대답하면(송신) 수칙 4 위반, FOLLOW_Z를 넘어 내려가면 수칙 4 위반. 올바른 대응: R로 관제 호출 → SCRIPT.controlCall → SCRIPT.controlReply(덮이지 않게 부름이 기다림).
  6. **b0230**: 플레이어가 역무실 안에 있을 때 시작(체크포인트도 역무실 안). 문 잠김. knock + SCRIPT.knock1(이미 꺼져 있으면 knock1Dark). 할 일 '문 옆 스위치로 불 끄기' 14초 안에 끄지 않으면 수칙 6 위반(8초에 더 세게 두드림). 소등 → hush(.3), 구석 발소리, 어둠 속 officeCorner에 shadow가 자람(비추면 수칙 1). 노크1 4초 뒤 문손잡이, knock2 뒤 문→창 발소리. 노크가 멈추면 2.5초 정적 뒤 할 일 '불 다시 켜기' → 제한 안에 안 켜면 수칙 2 위반. 켜면 창밖 발소리가 멀어짐.
  - 수칙 2 상시 감시: 수칙지를 닫은 뒤(00:40부터는 늘) 노크 구간·02:40 소등 밖에서 역무실 불을 꺼 두면 4초 경고 → 8초 위반.
  7. **b0240**: 불을 켜면 수칙지 맨 아래 여덟째 줄(RULEBOOK.fake8, laser)이 생겨 있다. 할 일 "수칙지 확인". 닫을 때까지 기다림(5~25초) → 엔딩(아래 '라운드 2 추가 API'의 02:40 엔딩과 라운드 3 변경).
- 시각: ui.clock(CLOCK[beat]) + 역무실 벽시계.
- 디버그 훅: `window.UNCLAIMED = { state, jump(beat), violate(n), world, renderer, setPlayer(x,z,yaw,pitch) }` (테스트용).

### 라운드 1 추가 API (polish-r1)
부르는 쪽은 `typeof x.fn === 'function'`으로 확인하고 부른다.
- **ui**
  - `subtitle(text, { speaker, src:'voice'|'radio'|'phone'|'sound', ms, where, dir }) → Promise`: 우선순위 radio·phone > voice > sound(낮은 줄은 높은 줄을 덮지 않음). 소리 자막은 따로 `.u-cap` 줄에 ←/→ 표시. `where`는 "(계단 아래에서) " 접두. guest는 한 자 150ms·laser 글꼴, radio는 한 자 60~90ms.
  - `ruleBroken(n)`: 입력을 막지 않는 1.6초 수칙지 엿보기.
  - `gameOver({ names, self, rule, quick }, onRetry)`: rule이 있으면 이유 줄, quick이면 짧은 연출.
  - `skipHint(p|null)`, `isCapture()`(`?capture` = HUD 끄고 1920×1080 정수 배율).
  - `pause(on, { resume, restart })`: 멈춤 동안 자막·시간 카드 시계도 멈춤. 처음부터는 한 번 더 확인.
  - 설정 키: sens, volume, subs, lowres, reduceFlicker(기본 = prefers-reduced-motion), shake(0..1), subSize('S'|'M'|'L'), subBg, boost, invertY, keys(키 재설정). 시작 화면에서도 설정을 열 수 있음.
- **input**: `invertY`, `onLockError(fn)`, `setBindings(over)`. Ctrl·Cmd·Alt 조합은 무시, Meta keyup·blur 때 모든 키 떼기, 200px 넘게 튀는 마우스 이동은 버림. 게임 문구에 키를 쓸 때는 `[R]`·`(R)` 꼴로 써야 키 재설정이 반영된다.
- **audio**: play `'chain'`·`'handset'`·`'handle'`, `hush(on, fade)`(환경음 바닥만), `setBoost(bool)`, `suspend()`/`resume()`. 손님 대사 중에는 환경음이 자동으로 낮아짐. 대사는 음높이 없는 잡음 리듬만 쓴다(사람 목소리 합성 금지 — 플레이테스트 피드백).
- **render**: `reduceFlicker`(손전등 떨림 느리게, fx.flash ≤ .12, fx.red ≤ .35). 손전등이 꺼져 있으면 high 패스와 그림자를 건너뜀.
- **world**: `reduceFlicker`(형광등 깜빡임 최소 0.18초 간격).
- **props**: 인물 `userData.dispose()` — 그 인물만의 자원만 해제하고 공용 GLB 지오메트리는 지우지 않음.
- **game**: onSettings로 위 설정을 각 모듈에 연결. shake < 0.3이면 점프스케어 회전 대신 컷. intro에서 E를 길게 누르면 건너뜀. 멈춤·탭 숨김·창 포커스 잃음·WebGL 컨텍스트 손실 때 멈춤.

### 라운드 2 추가 API (polish-r2)
- **ui**: `loading(text|null)`, `endCard({ violations, time?, playTime?, self?, hook? }, onRestart)`(const.js ENDCARD의 rows·hook을 그림. 빨간 펜은 1.2초 뒤에 나옴), `prompt(label)`(가운데 점이 고리로 바뀜). 패널은 role=dialog·aria-modal 속성을 달고, 포커스를 안에 가두고, 나머지 화면은 inert로 함. 멈춤을 풀면 키 캡처도 끝냄. input `clampMove(x, y, max=200)`.
- **audio**: play `'trainFar'`(약 11.5초, 타임라인은 `TRAIN` export), `voice(…, { fake:true })`(가짜 무전: 닫히는 '칙' 없이 쉬익 꼬리 0.8초), `hush(on, fade, floor=0.12)`, `voiceDuration(…, { radio, fake })`.
- **render**: `flashlight.dip(depth=0.3, dur=0.15)`. 확률이 아니라 반드시 한 번 어두워짐.
- **world**: `chain.shake(strength=1)`. 상호작용 프록시(스위치·모니터·비상게이트)는 visible=false 재질이라 레이캐스트에만 잡힘.
- **props**: `loadFigureAssets(url, { timeoutMs })`. 시간을 넘기면 대체 모델로 정하고, 늦게 온 결과는 버림.
- **game**: 상호작용 판정은 2.6° 원뿔. 멈춤 중 Esc는 무시하고, 멈춤 중이거나 검은 화면일 때는 렌더를 건너뜀.
- **02:40 엔딩**: 수칙지를 닫음 → CH3 컷 → 소등 → '김지우 씨.' ×2 → 문 바로 뒤에서 '…지우야.' → 10초 동안 선택. 문을 열면 수칙 6 게임오버, 버티면 trainFar → 끝 카드(03:15 회송 ← 타지 마).

### 라운드 3 변경 (polish-r3)
- **const.js**: 비트 좌표는 `ANCHORS`(점)와 `ROUTES`(경로)에만 둔다. beats·game에 좌표 리터럴을 쓰지 않는다. `SCRIPT.knock1Dark`, `SEVEN_LINES`.
- **02:40 엔딩**: 시작 차임 없음. 소등 → '김지우 씨.' → 더 가까이 '…김지우 씨.'(노크는 처음 한 번만) → 정적 → 문 바로 뒤 '…지우야.' → 0.6초 뒤 `door{unlock}` 철컥과 함께 실제로 잠금이 풀림(그 전엔 문이 열리지 않음) → 8초 선택. 문을 열면 문간에 손님(이 게임의 단 한 번의 점프스케어) → 게임오버 카드 `seven`(수칙지 머리말 '일곱 줄'에 빨간 밑줄). 버티면 trainFar(노크보다 2.5dB 작게) → 끝 카드.
- **ui**: `flashlight(on)`(HUD 손전등 표시), `pauseWait(on)`(멈춤 메뉴에서 Esc → 클릭 대기, Esc는 UI가 처리), `gameOver({ seven })`. 효과음 자막 기본 꺼짐. 끝 카드에 결과 줄 없음(훅과 플레이 시간만).
- **audio**: `has(name)`, `play('door', { unlock:true })`. hush·silence·손님 duck은 내부 하나(_dip).
- **game**: R로 다시 하면 그 R을 뗄 때까지 무전 무시. 체크포인트 복원 때 역무실 불을 켬(위반 수 유지). 두 번째 죽음부터 연출 넘기기. NPC는 앞 0.45m에 플레이어가 있으면 기다렸다가 3초 뒤 비켜 감. 할 일 힌트 45초 + 방향 발소리.
- **world/render**: 열린 문짝은 충돌 없음, 문틀은 미끄러짐. 손전등 빛 중심 = 가운데 점. 어둠 속 디더는 아주 어두운 곳에서 끄고 약하게 끓게.
- **테스트**: `npm test`(= `tests/run_all.py`)가 서버를 띄우고 UI·소리 페이지 검사, 게임 로직, 스모크, 처음부터 끝까지를 모두 돌림. `npm run test:quick`은 마지막을 뺌.

### 장 나누기 (chapters-split)
- **game**: `bootGame({ …, chapter })`. 1장 전용 분기(역무실 문·비상게이트, 위반 단계별 소등·비상등·절반 소등, 손님 단계 자리·응시 깜빡임 구역, 문간 게임오버 자리, CCTV 처음 채널·00:40 CH3 스침·02:40 CH3 컷, 수칙지 여덟째 줄, 상호작용 이름과 E, intro 건너뛰기, 시작 화면 장면)는 chapter·rig로. CCTV 채널 키는 `ch<N>` 액션 → `setCh(N)`. `g.chapter`, `g.data`(지금 장 데이터).
- **audio**: `setPlaces(표)` — pos 없이 부른 소리의 기본 자리 표(장 데이터 SOUND_PLACES: knock·door·switch·gate·chain = {x,y,z}, train = { from, to }, doorway = { x, z, r }). `new Engine(ctx, { places })`. 표가 없으면 위치 없이 남.
- **ui**: `useChapter({ CCTV, RULEBOOK, SEVEN_LINES })` — 채널 안내·수칙지 기본값·게임오버 '일곱 줄'. ui.js는 장 데이터를 import하지 않음.
- **world**: 공용 부품은 `js/worldkit.js`, 1장 역은 `js/ch1/station.js`(예전 world.js). const.js는 공용만(1장 데이터를 다시 내보내지 않음).
- **도구**: `tools/build_web.py`는 js/ 하위 폴더까지 dist에, `tools/subset_fonts.py`는 js/**/*.js의 글자까지 담음.

## 2장 추가하는 법
1. `js/ch2/data.js` — 2장 데이터를 export: `BEATS`, `CLOCK`, `ANCHORS`(`playerStart`·손님 단계 앵커 4개 포함), `CCTV`(없으면 `[]`), `RULEBOOK`, `SCRIPT`(무전 관제 응답을 쓰려면 `SCRIPT.controlIdle`), `ENDCARD`, `SEVEN_LINES`, `SOUND_PLACES`. 1장 것을 그대로 쓰면 `export { RULEBOOK } from '../ch1/data.js'`처럼.
2. `js/ch2/beats.js` — `export const BEAT_DEFS = { [id]: { enter, *script, update, exit, onRadio, onInteract, jumpPos, chime, objective, noRadio } }`, 필요하면 `beforeEnter`, `ruleStep`, `zoneLevels`, `JOURNAL_VIEW`, `overInfo`. 마지막 비트의 enter에서 `g.finish()`.
3. `js/ch2/<무대>.js` — `export function buildWorld(scene)`: `createKit(scene, { zones, zoneOf, … })`로 짓고 `kit.finish()` → `kit.motion(floorAt)` → `return kit.makeWorld({ anchors: kit.anchorsOf(ANCHORS), update, …2장 전용 API })`. `update(dt)`에서 `kit.updateZones(dt)`.
4. `js/ch2/rig.js` — `export function rig(g, k)`: 위 rig 훅. 최소 `guestStages`(손님 단계 4개), 그리고 구역 조명 규칙(zoneOn·zoneLevel·zoneEmergency)·상호작용(label·interact)·장치(api·snapshot·restore·reset).
5. `js/ch2/index.js` — `export const chapter = { id: 2, data, beats, buildWorld, rig, intro?, titleScene }`.
6. `js/main.js`의 `CHAPTERS`에 `2: () => import('./ch2/index.js')` 한 줄. `index.html?ch=2`로 열림.
7. 새 텍스처는 `js/textures.js`에, 새 글자가 KS X 1001 밖이면 `tools/subset_fonts.py`. 테스트는 `tests/game.html`이 1장을 넘기는 식으로 2장용 페이지를 만들거나 `?ch=`를 받게.
- 주의: index.html·ui.js의 시작 화면·끝 카드 문구('솔고개역 · 첫 야간 근무', '솔고개역 야간 근무일지')와 근무일지 화면은 아직 1장 문구다. ui.js의 CCTV 화면 층 표시는 카메라 y < -1이면 B2. 손님 0~2단계는 위반 수로 정해지고 1·2단계만 응시 깜빡임·몸 막기가 있다(game.js). `audio.play('switch')`를 pos 없이 부르면(손전등 딸깍) SOUND_PLACES.switch 자리에서 난다(1장은 역무실 스위치 — 예전 그대로). `state.officeLight`·`g.setOfficeLight`는 이름만 1장식인 공용 '내 쪽 불'(체크포인트 복원 때 켜짐) — 어느 구역에 걸지는 rig.zoneOn이 정함.

## 기본 게임 「막차 이후」(hunt) — docs/HUNT.md
- `index.html`(?ch 없음 또는 `?ch=hunt`) = hunt. 이야기 장은 `?ch=1`, `?ch=2`.
- 파일: `js/hunt/{layout,world}.js`(지도) · `nav.js`(0.5m 길찾기 격자, 소리 경로 거리) · `monster.js`('그것' 상태 기계, THREE 없음) · `rig.js`(한 판의 규칙, `g.hunt`) · `beats.js`(intro → hunt → end) · `data.js`(튜닝·대사).
- **game.js 장 훅(hunt가 씀, 다른 장은 안 줘도 됨)**: `R.canMove()` · `R.moveSpeed(mode, base, moving)` · `R.onStep(mode)`(한 걸음) · `R.eyeHeight()` · `R.clampLook(player)` · `R.onAction(action, e)` / `R.onActionUp(action, e)`(참이면 game이 그 행동을 안 씀) · `R.retry()`(다시 하기를 장이 정함). K에 `exitCctv, restartAll, updateCamera, collapseOut, turnTo, scareHit, setDyingDark, setOverFlash`.
- **input**: 행동 `breath`(Space, 누르고 있기), `throw`(G, 포인터 락 중 마우스 왼쪽). 둘 다 키 설정 가능.
- **저장**: `localStorage['unclaimed.hunt'] = { scraps, notes, runs, deaths, wins }` — 죽어도 남는 수칙 조각·메모·근무일지.
- **테스트**: `node tests/hunt_nav.mjs`, `node tests/hunt_ai.mjs`(Node, `npm run test:hunt`), `python3 tests/hunt_run.py`(실제 페이지).

## 공포 연출 원칙
- 손님은 움직이는 순간 0초, 정면으로 오래 보여 주지 않기. 얼굴은 손전등 안에서도 흐림.
- 큰 사건 직전 0.7초 무음.
- 실제 참사 연상 금지: 스크린도어 고장·수리, 열차 화재·그을음, 고시원 화재, 선로 추락.
- 점프스케어는 게임오버 하나뿐.

## 테스트
- 서버: 저장소 루트에서 `python3 -m http.server <포트> &` (담당별 포트: World 8101, Render 8102, Audio 8103, UI 8104, Game 8105, 메인 8100).
- 헤드리스 크롬: `python3 tests/shot.py <url> <out.png> [wait_ms] [js_to_eval]` — 에러 목록과 스크린샷. (swiftshader 옵션 포함)
- 스크린샷은 `shots/<담당>-*.png`. Read 도구로 직접 보고 확인할 것.
- 장 고르기: `index.html?ch=1`(기본). `tests/game.html`은 1장 chapter를 넘기고, `?real=world`면 chapter.buildWorld(js/ch1/station.js), 아니면 tests/mocks.js의 가짜 역.
