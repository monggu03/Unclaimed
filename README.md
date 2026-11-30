# 인수인계 / Unclaimed

막차 끊긴 가상의 지하철역 '솔고개역'. 첫 야간 근무 날, 신입 역무원 김지우는 선임이 두고 간 수칙지 한 장으로 밤을 버텨야 한다. 수칙 한 줄마다 한국 괴담이 숨어 있다.

> 서울에서 살아남는 법을, 마지막에 어기는 게임.

![시작 화면](docs/screenshots/01-title.png)

| | |
|---|---|
| ![대합실](docs/screenshots/02-concourse.png) | ![창밖의 손님](docs/screenshots/03-guest-window.png) |
| ![어둑시니](docs/screenshots/04-shadow.png) | ![수칙지](docs/screenshots/05-rules.png) |

## 지금 상태

브라우저에서 1장과 2장을 해볼 수 있다. 장마다 처음 하는 사람 기준 10~15분. 전체 구성(5장)은 [docs/STORY.md](docs/STORY.md).

- **1장 「야간 근무」** 솔고개역 00:30~02:40. 오프닝 구청 전화 → 선임에게 수칙지 받기 → CCTV에 찍힌 사람 확인(비추면 정해진다) → 개찰구 승객 얼굴 확인 → 무전 속 선임 목소리 → 02:30 노크 → 수칙지의 여덟째 줄 → 문 너머 세 번의 부름. 끝 카드에서 "2장으로".
- **2장 「회송」** 0호선 회송 열차 03:15~03:44. 새 장치는 '창에 비친 칸': 불 켜진 객실이 터널을 달리면 창이 거울이 되고, 실제로는 없는 승객이 비친다. 손전등으로 창을 비추면 반사가 지워진다. 아버지의 휴대폰을 돌려주러 맨 앞 칸까지 간다. 설계서는 [docs/CH2.md](docs/CH2.md).
- 수칙을 어기면 '손님'이 한 칸씩 다가온다(1장은 역 안, 2장은 열차 칸). 세 번이면 끝. 1장 결과(위반 수, 문을 열었는지)가 2장 시작에 이어진다.
- 대사는 자막으로만 나온다(전화·무전·방송은 잡음 리듬, 사람은 숨소리 정도). 목소리 녹음 계획은 [docs/research-release.md](docs/research-release.md).
- 장 고르기: `index.html?ch=2`. 1장을 끝내면 시작 화면에 '이어하기'가 생긴다.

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

| 키 | 동작 |
|---|---|
| W A S D | 걷기 (Shift 빠른 걸음, C 웅크리기) |
| 마우스 / 방향키 | 둘러보기 |
| F | 손전등 |
| Q | 수칙지 |
| E | 상호작용 (문, 스위치, 비상게이트, 의자에서 CCTV) |
| R | 무전 (누르고 있으면 송신) |
| 1 2 3 5 | CCTV 채널 |
| Esc | 멈춤 |

## 핵심 장치

- **손전등이 닿는 곳만 또렷하게.** 어둠은 160×90, 손전등 빛 안쪽은 480×270으로 그려 합성한다. 테두리 없이, 빛이 약해지는 만큼 화질도 서서히 내려간다.
- **비추면 정해진다.** 어둠 속 흐릿한 덩어리는 손전등을 비추는 순간 정체가 정해진다. 수칙을 많이 어길수록 나쁜 쪽으로.
- **다가오는 손님.** 추격도 숨기도 없다. 수칙을 어길 때마다 손님이 한 칸씩 가까워지고, 움직이는 순간은 절대 보이지 않는다.

## 구조

| 파일 | 역할 |
|---|---|
| `js/const.js` | 모든 장이 같이 쓰는 상수(해상도·눈높이·걸음·상호작용 id·팔레트) |
| `js/ch1/` | 1장 '솔고개역': `data.js`(배치 좌표·앵커·CCTV·수칙 문구·대사·근무일지), `beats.js`(비트), `rig.js`(1장 장치·규칙), `station.js`(역 지오메트리), `index.js`(장 묶음) |
| `js/worldkit.js`, `js/textures.js` | 장 world를 짓는 공용 부품(면·형광등 구역·충돌), 캔버스 픽셀 텍스처 |
| `js/props.js` | 인물과 괴물(선임, 취객, 손님, 어둑시니, 덩어리 등) 저폴리 모델 |
| `js/render.js` | 저해상도 + 손전등 합성 셰이더, CCTV, 화면 연출 |
| `js/audio.js` | Web Audio로 전부 합성한 소리(대사는 자막 + 무전·전화 잡음 리듬, 사람 목소리 합성 없음) |
| `js/ui.js`, `css/ui.css` | 수칙지, 근무일지, 자막, 무전기, CCTV 표시, 시작·게임오버 화면 |
| `js/game.js`, `js/input.js`, `js/main.js` | 게임 루프, 비트 진행, 수칙 판정, 손님, 체크포인트 (장은 `main.js`가 `?ch=N`으로 골라 주입) |
| `SPEC.md` | 모듈 간 API 계약과 설계 규칙 |

## 테스트

Playwright로 헤드리스 브라우저에서 실제 페이지를 처음부터 끝까지 자동 플레이한다.

```bash
pip install playwright && playwright install chromium
npm test              # = python3 tests/run_all.py — 서버를 띄우고 아래 다섯 가지를 모두 돌림(약 12분)
npm run test:quick    # 처음부터 끝까지(가장 오래 걸림)만 빼고
```

| 검사 | 파일 | 내용 |
|---|---|---|
| UI 페이지 | `tests/ui.html` `T.checks()` | 자막 우선순위, 설정, 접근성(dialog·포커스), 끝 카드 훅 등 |
| 소리 페이지 | `tests/audio.html` `T.check()` | 소리별 크기(LUFS)·믹스·음높이 없는 무전 잡음·열차 |
| 게임 로직 | `tests/game_run.py …?real=render,world,props` | 비트·수칙 판정·엔딩 분기·체크포인트 |
| 스모크 | `tests/game_run.py … --real render,ui,audio,world,props` | 실제 모듈 전부로 게임오버까지(에러 있으면 실패) |
| 처음부터 끝까지 | `tests/playthrough.py` | 실제 `index.html`을 키 입력으로 클리어 |

스크린샷: `python3 tests/shot.py http://localhost:8100/index.html out.png 1500` (콘솔 에러도 출력). 캡처 모드(HUD 없음, 1920×1080): `index.html?capture`.

## 오픈소스

- [three.js](https://github.com/mrdoob/three.js) r187 — MIT
- [갈무리 Galmuri](https://github.com/quiple/galmuri) — SIL OFL 1.1
- [MakeHuman](https://github.com/makehumancommunity/makehuman) 기본 메시·체형 타깃·골격 — CC0 1.0 (인물 모델 `vendor/makehuman/figures.glb`의 바탕)
- 글꼴: Song Myung, Noto Sans KR, Nanum Gothic Coding, Nanum Pen Script — SIL OFL 1.1 (쓰는 글자만 남긴 서브셋을 `vendor/fonts`에 넣음. Nanum 계열은 예약 이름 때문에 Solgogae Type·Solgogae Pen으로 이름을 바꿈)

자세한 내용은 `vendor/LICENSES.md`. 이 프로젝트 자체의 라이선스는 아직 정하지 않았다.
