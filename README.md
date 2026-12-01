# 인수인계 / Unclaimed

막차 끊긴 가상의 지하철역 '솔고개역'. 숙직실에서 눈을 뜬 신입 역무원 김지우. 방마다 잠긴 문과 퍼즐, 그리고 **잠들어 있는 '그것'.**
정답을 맞히고 조용히 다루면 그것은 자고 있다. 틀리거나, 건드리면 안 되는 걸 건드리거나, 달라진 걸 못 알아채면 — 깨어나 쫓아온다.

> 잘못 건드리지 마세요. 그것이 깹니다.

| | |
|---|---|
| ![숙직실에서 깸](docs/screenshots/escape-01-dorm.png) | ![열쇠함](docs/screenshots/escape-02-keybox.png) |
| ![환승통로](docs/screenshots/escape-03-loop.png) | ![창고의 천 덮인 형체들](docs/screenshots/escape-04-storage.png) |

## 지금 상태

기본 게임은 **「막차 이후」 방탈출판**(`index.html`). 기획서: [docs/ESCAPE.md](docs/ESCAPE.md).

```
① 숙직실·역무실 → ② 대합실·화장실 → ③ 환승통로(8번출구식 반복) → ④ B2 창고 → ⑤ 터널 → ⑥ 빈터역 리프트 → 탈출
```

- **퍼즐:** 멈춘 벽시계 시각 = 열쇠함 번호, 화장실 물탱크의 퓨즈, 환승통로 이상현상 다섯 번 연속 맞히기, 천 덮인 형체 다섯 중 숨 쉬는 하나 피해 가기, 공사 일지 날짜 = 리프트 번호. 정답은 판마다 바뀐다.
- **금지(어기면 깸):** 새벽 전화 받기, 안에서 두드리는 칸 열기, 비밀번호 두 번 틀리기, 통로 판단 틀리기, 천 덮인 것 근처에서 뛰기, 터널에서 이름 부를 때 안 숨기.
- **착각:** 옷걸이 코트, 셔터 너머 그림자, 통로 끝에 선 사람, 쓰러지는 마네킹 — 진짜일까 가짜일까.
- **그것:** 평소엔 잠듦. 깨면 비명 → 멈칫 → 소리로 쫓음(벽을 뚫지 않고 통로를 따라 퍼지는 경로 거리). 숨거나(사물함·칸·대피소) 숨을 참아 놓치게 하면 사라진다. 잡히면 처음부터.
- **다른 모드:** `?ch=hunt` 「막차 이후」 원판(늘 돌아다니는 그것을 피해 물건 셋 모아 셔터 열기, [docs/HUNT.md](docs/HUNT.md)) · `?ch=1` 「야간 근무」 · `?ch=2` 「회송」(이야기 중심 원형, [docs/STORY.md](docs/STORY.md)).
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
| `js/escape/` | 방탈출판: `layout.js`·`world.js`(hunt 지도 + 잠긴 문·숫자판·환승통로·창고·리프트)·`rig.js`(방·퍼즐·이상현상·깸 — hunt 장치 위에 얹음)·`data.js`·`beats.js`·`index.js` |
| `js/hunt/` | 「막차 이후」 원판(방탈출판이 공용으로 씀): `layout.js`(좌표)·`world.js`(역+터널+빈터역)·`nav.js`(길찾기 격자·소리 경로 거리)·`monster.js`(그것 상태 기계)·`rig.js`(한 판의 규칙)·`beats.js`·`data.js`·`index.js` |
| `js/ch1/` | 1장 '솔고개역': `data.js`(배치 좌표·앵커·CCTV·수칙 문구·대사·근무일지), `beats.js`(비트), `rig.js`(1장 장치·규칙), `station.js`(역 지오메트리), `index.js`(장 묶음) |
| `js/worldkit.js`, `js/textures.js` | 장 world를 짓는 공용 부품(면·형광등 구역·충돌), 캔버스 픽셀 텍스처 |
| `js/props.js` | 인물과 괴물(선임, 취객, 손님, 어둑시니, 덩어리 등) 저폴리 모델 |
| `js/render.js` | 저해상도 + 손전등 합성 셰이더, CCTV, 화면 연출 |
| `js/audio.js` | Web Audio로 전부 합성한 소리(대사는 자막 + 무전·전화 잡음 리듬, 사람 목소리 합성 없음) |
| `js/ui.js`, `css/ui.css` | 수칙지, 근무일지, 자막, 무전기, CCTV 표시, 시작·게임오버 화면 |
| `js/game.js`, `js/input.js`, `js/main.js` | 게임 루프, 비트 진행, 수칙 판정, 손님, 체크포인트 (장은 `main.js`가 `?ch`로 골라 주입 — 없으면 escape) |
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
| 방탈출판 한 판 | `tests/escape_run.py` | 실제 페이지: 잠긴 문·비밀번호(경고→깸)·전화·두드리는 칸·환승통로 판단·창고·터널 순찰·리프트 → 탈출, 잡힘 → 처음부터 |
| 처음부터 끝까지 | `tests/playthrough.py` | 실제 `index.html?ch=1`을 키 입력으로 클리어 |

스크린샷: `python3 tests/shot.py http://localhost:8100/index.html out.png 1500` (콘솔 에러도 출력). 캡처 모드(HUD 없음, 1920×1080): `index.html?capture`.

## 오픈소스

- [three.js](https://github.com/mrdoob/three.js) r187 — MIT
- [갈무리 Galmuri](https://github.com/quiple/galmuri) — SIL OFL 1.1
- [MakeHuman](https://github.com/makehumancommunity/makehuman) 기본 메시·체형 타깃·골격 — CC0 1.0 (인물 모델 `vendor/makehuman/figures.glb`의 바탕)
- 글꼴: Song Myung, Noto Sans KR, Nanum Gothic Coding, Nanum Pen Script — SIL OFL 1.1 (쓰는 글자만 남긴 서브셋을 `vendor/fonts`에 넣음. Nanum 계열은 예약 이름 때문에 Solgogae Type·Solgogae Pen으로 이름을 바꿈)

자세한 내용은 `vendor/LICENSES.md`. 이 프로젝트 자체의 라이선스는 아직 정하지 않았다.
