# 인수인계 / Unclaimed

막차 끊긴 가상의 지하철역 '솔고개역'. 신입 역무원 김지우가 혼자 남은 밤, **눈이 없는 '그것'이 소리를 듣고 사냥한다.**
뛰지 말고, 숨을 참고, 퓨즈·셔터 열쇠·사원증을 모아 출구 셔터를 열어야 한다. 죽으면 처음부터, 물건 자리는 매번 바뀐다.

> 소리를 내지 마세요. 그것은 귀로 봅니다.

| | |
|---|---|
| ![역무실에서 시작](docs/screenshots/hunt-01-start.png) | ![대합실의 그것](docs/screenshots/hunt-02-concourse.png) |
| ![동쪽 터널](docs/screenshots/hunt-03-tunnel.png) | ![근무일지](docs/screenshots/hunt-04-log.png) |

## 지금 상태

기본 게임은 **「막차 이후」**(`index.html`). 기획서: [docs/HUNT.md](docs/HUNT.md).

- **지도:** 솔고개역 B1(역무실·숙직실·대합실·개찰구 안쪽·화장실)과 B2(기계실·승무원 휴게실·창고·승강장·서쪽 점검 통로), 동쪽 터널 약 145m(대피소·보선 작업차), 공사 중 폐역 '빈터역'까지 걸어서 간다.
- **'그것':** 소리만 듣는다. 소리는 벽을 뚫지 않고 통로를 따라 퍼진다(경로 거리). 배회 → 확인 → 추격 → 수색. 닫힌 문은 쾅 열고, 귀 기울일 때 고개를 꺾는다.
- **나:** 걷기·숙이기·뛰기(시끄럽고 기운이 닳음)·숨기(사물함·화장실 칸·침대 밑·터널 대피소·상자 뒤)·숨 참기(Space)·캔과 병 던지기·무전기(힌트를 주지만 잡음이 남, 30%는 그것이 흉내 낸 가짜)·역무실 방송으로 유인·CCTV.
- **지난 장면:** 문 밖의 노크와 "김지우 씨."(열면 죽음), 선임 목소리로 이름 부르기, 1985년 수칙지(찢긴 생존 수칙 조각 7장), CCTV로 오래 보면 카메라 쪽을 돌아봄.
- **죽음:** 근무일지에 내 이름이 빨간 줄로 그어지고, 왜 잡혔는지(무슨 소리를 들었는지) 한 줄. 찾은 수칙 조각·읽은 메모는 다음 판에도 남는다.
- **이야기 장(원형):** `index.html?ch=1` 「야간 근무」, `?ch=2` 「회송」 — 수칙을 지키며 버티는 이야기 중심 버전. 설계는 [docs/STORY.md](docs/STORY.md), [docs/CH2.md](docs/CH2.md).
- 대사는 자막으로만 나온다(사람 목소리 합성 없음). 목소리 녹음 계획은 [docs/research-release.md](docs/research-release.md).

## 실행

ES 모듈이라 파일을 바로 열면(file://) 안 되고, 아무 정적 서버로 띄우면 된다. 빌드 과정 없음.

```bash
python3 -m http.server 8100
# 브라우저에서 http://localhost:8100
```

헤드폰 권장. 키보드와 마우스가 있는 컴퓨터용. 런타임에 외부 네트워크를 쓰지 않는다(글꼴·라이브러리 전부 `vendor/`).

### 웹 호스트용 빌드

```bash
python3 tools/build_web.py      # dist/에 실행 파일만 모음 (.glb를 못 올리는 호스트용으로 인물 모델을 glTF JSON으로 바꿈)
```

### 글꼴 다시 만들기

한글 글꼴은 쓰는 글자만 남긴 서브셋이다(KS X 1001 한글 2,350자 + 코드에 쓰인 글자). 새 문구에 그 밖의 글자를 쓰면 다시 만든다.

```bash
npm install                                   # Galmuri 원본
python3 tools/subset_fonts.py /path/to/ttf    # Google Fonts 저장소의 SongMyung·NotoSansKR·NanumPenScript·NanumGothicCoding TTF가 있는 폴더
```

## 조작

| 키 | 「막차 이후」 | 이야기 장 |
|---|---|---|
| W A S D | 걷기 | 걷기 |
| Shift | 뛰기 (시끄러움, 8초) | 빠른 걸음 |
| C | 숙이기 (거의 안 들림) | 웅크리기 |
| Space | 숨 참기 (누르고 있기, 최대 10초) | — |
| E | 줍기·숨기·문·제어반·방송·메모 (숨어 있으면 나오기) | 상호작용 |
| G / 마우스 왼쪽 | 던지기 | — |
| F | 손전등 (소리 안 남) | 손전등 |
| R | 무전기 켜고 끄기 | 무전 (누르고 있으면 송신) |
| Q | 수칙지 | 수칙지 |
| 1 2 3 5 | CCTV 채널 (방송 패널에서는 스피커 고르기) | CCTV 채널 |
| Esc | 멈춤 | 멈춤 |

## 핵심 장치

- **손전등이 닿는 곳만 또렷하게.** 어둠은 160×90, 손전등 빛 안쪽은 480×270으로 그려 합성한다. 테두리 없이, 빛이 약해지는 만큼 화질도 서서히 내려간다.
- **소리가 곧 시야.** 내 발소리·숨소리·문·무전기가 '그것'의 눈이고, 그것의 발소리·혀 차는 소리·심장 소리·떨리는 형광등이 내 눈이다. 헤드폰 필수.
- **공정한 죽음.** 잡히면 무슨 소리를 들켰는지 근무일지에 남는다. 점프스케어는 잡힐 때 하나뿐.

## 구조

| 파일 | 역할 |
|---|---|
| `js/const.js` | 모든 장이 같이 쓰는 상수(해상도·눈높이·걸음·상호작용 id·팔레트) |
| `js/hunt/` | 「막차 이후」: `layout.js`(좌표)·`world.js`(역+터널+빈터역)·`nav.js`(길찾기 격자·소리 경로 거리)·`monster.js`(그것 상태 기계)·`rig.js`(한 판의 규칙)·`beats.js`·`data.js`·`index.js` |
| `js/ch1/` | 1장 '솔고개역': `data.js`(배치 좌표·앵커·CCTV·수칙 문구·대사·근무일지), `beats.js`(비트), `rig.js`(1장 장치·규칙), `station.js`(역 지오메트리), `index.js`(장 묶음) |
| `js/worldkit.js`, `js/textures.js` | 장 world를 짓는 공용 부품(면·형광등 구역·충돌), 캔버스 픽셀 텍스처 |
| `js/props.js` | 인물과 괴물(선임, 취객, 손님, 어둑시니, 덩어리 등) 저폴리 모델 |
| `js/render.js` | 저해상도 + 손전등 합성 셰이더, CCTV, 화면 연출 |
| `js/audio.js` | Web Audio로 전부 합성한 소리(대사는 자막 + 무전·전화 잡음 리듬, 사람 목소리 합성 없음) |
| `js/ui.js`, `css/ui.css` | 수칙지, 근무일지, 자막, 무전기, CCTV 표시, 시작·게임오버 화면 |
| `js/game.js`, `js/input.js`, `js/main.js` | 게임 루프, 비트 진행, 수칙 판정, 손님, 체크포인트 (장은 `main.js`가 `?ch`로 골라 주입 — 없으면 hunt) |
| `SPEC.md` | 모듈 간 API 계약과 설계 규칙 |

## 테스트

Playwright로 헤드리스 브라우저에서 실제 페이지를 처음부터 끝까지 자동 플레이한다.

```bash
pip install playwright && playwright install chromium
npm test              # = python3 tests/run_all.py — 서버를 띄우고 아래 검사를 모두 돌림(약 15분)
npm run test:hunt     # 「막차 이후」 길찾기·그것 AI (Node, 몇 초)
npm run test:quick    # 처음부터 끝까지(가장 오래 걸림)만 빼고
```

| 검사 | 파일 | 내용 |
|---|---|---|
| UI 페이지 | `tests/ui.html` `T.checks()` | 자막 우선순위, 설정, 접근성(dialog·포커스), 끝 카드 훅 등 |
| 소리 페이지 | `tests/audio.html` `T.check()` | 소리별 크기(LUFS)·믹스·음높이 없는 무전 잡음·열차 |
| 게임 로직 | `tests/game_run.py …?real=render,world,props` | 비트·수칙 판정·엔딩 분기·체크포인트 |
| 스모크 | `tests/game_run.py … --real render,ui,audio,world,props` | 실제 모듈 전부로 게임오버까지(에러 있으면 실패) |
| 막차 이후: 길찾기 | `tests/hunt_nav.mjs` | 격자·경사·벽 우회·경로 거리 |
| 막차 이후: 그것 AI | `tests/hunt_ai.mjs` | 들림/안 들림, 추격·놓침·수색, 숨 참기, 문, 셔터 소리와 유인 |
| 막차 이후: 한 판 | `tests/hunt_run.py` | 실제 페이지: 배치 규칙·깨어남·잡힘 → 근무일지 → 새 판·숨기·던지기·제어반 → 셔터 → 탈출 |
| 처음부터 끝까지 | `tests/playthrough.py` | 실제 `index.html?ch=1`을 키 입력으로 클리어 |

스크린샷: `python3 tests/shot.py http://localhost:8100/index.html out.png 1500` (콘솔 에러도 출력). 캡처 모드(HUD 없음, 1920×1080): `index.html?capture`.

## 오픈소스

- [three.js](https://github.com/mrdoob/three.js) r187 — MIT
- [갈무리 Galmuri](https://github.com/quiple/galmuri) — SIL OFL 1.1
- [MakeHuman](https://github.com/makehumancommunity/makehuman) 기본 메시·체형 타깃·골격 — CC0 1.0 (인물 모델 `vendor/makehuman/figures.glb`의 바탕)
- 글꼴: Song Myung, Noto Sans KR, Nanum Gothic Coding, Nanum Pen Script — SIL OFL 1.1 (쓰는 글자만 남긴 서브셋을 `vendor/fonts`에 넣음. Nanum 계열은 예약 이름 때문에 Solgogae Type·Solgogae Pen으로 이름을 바꿈)

자세한 내용은 `vendor/LICENSES.md`. 이 프로젝트 자체의 라이선스는 아직 정하지 않았다.
