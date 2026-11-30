# 「인수인계 / Unclaimed」 Steam 출시 준비 조사

- 조사일: 2026-11-30. 아래 출처는 모두 이 날짜에 확인했다.
- 대상: 브라우저(three.js) 1장 수직 슬라이스. 1인 개발, 적은 예산, 출시일 미정.
- **확인 필요** = 공식 문서로 확정하지 못한 것. 출시 전에 다시 본다.
- 금액 환산은 1달러 ≈ 1,400원으로 어림했다.
- 이 문서는 조사만 했다. 코드는 고치지 않았다. 코드 작업이 필요한 항목은 '(코드 작업)'으로 표시했다.

---

## 0. 개발자가 할 일 체크리스트

최소 예산 어림: Steam $100(약 14만 원) + 마이크 10만~15만 원 + 성우 10만~50만 원 + 등급분류 36만 원~ = **약 70만~120만 원**. 등급분류 수수료가 높게 나오면 최대 324만 원까지 오를 수 있다(5장).

### 지금 (출시일과 무관)

| # | 할 일 | 비용 | 시간 | 근거 |
|---|---|---|---|---|
| 1 | 저장소 라이선스 정하기. 추천: 출시 전까지 **비공개 + All rights reserved** 표기 | 0원 | 30분 | 7-3 |
| 2 | 에셋 출처 기록표 만들기(파일명·출처 URL·라이선스·받은 날·크레딧 문구) | 0원 | 30분 | 2-1 |
| 3 | 목소리 시험: USB 다이내믹 마이크 사고, **전화·무전 8줄**을 본인·지인이 녹음해 플레이테스트 | 10만~15만 원 | 1~2일 | 1-2, 1-4 |
| 4 | AI 음성·AI 효과음은 쓰지 않기로 확정 | 0원 | - | 1-5 |
| 5 | 효과음 보충 시험: Sonniss GDC 번들·Freesound CC0에서 3~5개 골라 합성음과 비교 | 0원 | 1일 | 2-2 |
| 6 | Electron 시험 빌드(코드 작업): `app://` 사용자 프로토콜로 지금 파일 그대로 띄우기 | 0원 | 1~2일 | 6장 |
| 7 | 컨트롤러 지원 여부 결정(Steam Deck '검증됨'을 노릴지) | 0원 | - | 6-4 |
| 8 | 게임 안 크레딧 화면 만들기(코드 작업). 지금은 없다 | 0원 | 반나절 | 7-2 |

### 출시 1년 ~ 6개월 전

| # | 할 일 | 비용 | 시간 | 근거 |
|---|---|---|---|---|
| 9 | Steamworks 가입, $100 결제, 세금(W-8BEN)·은행·신원 확인 | $100 | 서류 처리 15~30일 | 4-1, 4-2 |
| 10 | 세무서·세무사에 사업자등록 상담(업종, 영세율, 외국납부세액공제) | 0원~상담료 | 1시간 | 4-3 |
| 11 | 스토어 이미지(캡슐 4종, 라이브러리 4종, 아이콘 2종) + 스크린샷 5장 이상 | 0원(직접) | 3~5일 | 4-4 |
| 12 | 트레일러 1개(앞부분은 게임 화면, 소리 없이도 이해되게) | 0원 | 1~3일 | 4-4 |
| 13 | '곧 출시' 페이지 공개 → 위시리스트 모으기 시작 | 0원 | 검토 7~12영업일 | 4-5 |
| 14 | 국내 행사 지원: BIC(4~5월 접수), 비버롹스(~7월), 인디크래프트(~4월), 플레이엑스포(2월~) | 무료~부스비 | 지원서 반나절씩 | 8-3 |
| 15 | 성우 본녹음(손님·선임 포함). 계약서에 용도·AI 금지 조항 | 10만~50만 원 | 섭외 포함 2~4주 | 1-3 |
| 16 | 음악 결정: 플레이 중 음악 없음 + 제목·끝 화면만. 필요하면 작곡 의뢰 | 0원~수십만 원 | - | 3장 |
| 17 | Steam Next Fest 등록(게임당 1번). 출시 1~4개월 전 회차로 | 0원 | 체험판 준비 2~4주 | 4-6 |

### 출시 직전 (3개월 ~ 당일)

| # | 할 일 | 비용 | 시간 | 근거 |
|---|---|---|---|---|
| 18 | 한국 등급분류 신청(GCRB) → 받은 등급을 Steamworks 'Ratings'에 입력 | 36만 원~ | 심의 약 10~15일 | 5장 |
| 19 | 사업자등록(첫 매출 전) | 0원 | 1일 | 4-3 |
| 20 | 콘텐츠 설문(성인 콘텐츠·생성형 AI) 작성 | 0원 | 1시간 | 4-7 |
| 21 | 빌드 검토 제출. Steam '플레이' 버튼으로 **5분 이상** 실행한 기록이 있어야 제출 가능 | 0원 | 최대 12영업일 | 4-5 |
| 22 | 조건 확인: $100 결제 후 **21일** 지남, '곧 출시' **2주 이상** 공개 | 0원 | - | 4-1, 4-5 |
| 23 | 빌드에 라이선스 파일(LICENSES.md, OFL 원문, three.js MIT, Electron 라이선스) 포함 확인 | 0원 | 30분 | 7-2 |
| 24 | 스트리머·유튜버에게 키 보내기(출시 1~2주 전) | 0원 | 1~2일 | 8-1 |

---

## 1. 목소리(대사 녹음)

### 1-1. 대사 규모 (SCRIPT 기준)

조사하는 동안 저장소가 바뀌어 SCRIPT가 `js/const.js`에서 **`js/ch1/data.js`**로 옮겨졌다. 두 곳 모두 세어 봤고 숫자는 같다. 수직 슬라이스 대사는 **20줄, 화자 6명**이다. `js/ch1/beats.js`와 `js/game.js`(controlIdle, 무전으로 관제를 부를 때)도 SCRIPT만 쓴다. 따로 쓴 대사 문자열은 없다. 음절 수는 공백과 문장부호(… . ? ,)를 뺀 수다.

| 화자 | 줄 | 음절 | 나오는 방식 | 줄 |
|---|---|---|---|---|
| cityhall (구청 직원) | 4 | 66 | 전화 4 | intro 0·1·2·4 |
| control (관제) | 2 | 50 | 무전 2 | controlReply, controlIdle |
| guest (손님) | 5 | 43 | 문 너머 5 | knock1, knock1Dark, knock2, knock3, knock4 |
| senior (선임 김정수) | 4 | 27 | 목소리 3, 가짜 무전 1 | senior, stairsVoice, knock5, fakeRadio |
| jiwoo (주인공) | 3 | 27 | 목소리 2(하나는 '……' 숨), 무전 1 | intro 3·5, controlCall |
| drunk (취객) | 2 | 26 | 목소리 2 | drunkAsk, drunkLeave |
| **합계** | **20** | **239** | 전화·무전 8줄, 맨목소리 12줄 | |

예상 분량:
- 공포 대사는 느리게 읽는다. 초당 3~4음절, 말줄임표 쉼까지 넣으면 **완성 음성은 약 1~1.5분**(어림값).
- 줄마다 3~5테이크, 손님·선임은 거리별(멀리 / 문 앞 / 문 바로 뒤) 변형까지 받으면 **원본은 15~25분**.
- 성우 한 명당 세션은 30분~1시간(설명 포함).
- `knock5`('…지우야.')는 화자가 senior다. 선임 성우가 녹음해야 한다. 가짜 여덟째 줄 복선상 같은 목소리여야 한다.
- 1인 다역 예: 구청 직원 + 관제(둘 다 필터가 걸림), 선임 + 취객(나이대가 맞으면). 최소 3명(지우·선임·손님)으로도 된다.
- 1장 전체가 슬라이스의 2~3배라면 1장만 50~60줄쯤이 된다(추정).

### 1-2. 자막만 vs 실제 목소리

| | 자막 + 잡음 리듬(지금) | 실제 목소리 |
|---|---|---|
| 장점 | 비용 0. 대사 수정 = 문자열 수정. 번역이 자막으로 끝남. 어색한 연기 위험 없음 | 소리가 어디서 나는지가 바로 들림. 문 너머 '…지우야'처럼 목소리 자체가 반전인 장면이 강해짐. 실황 방송 반응이 커짐 |
| 단점 | 문 너머 목소리·계단 아래 부름처럼 '방향과 거리'가 핵심인 장면이 약함 | 어색한 연기는 분위기를 바로 깸. 대사를 고칠 때마다 재녹음 |

사례:
- **Mouthwashing**(2024, 저폴리 공포): 리뷰는 "대사의 99%는 말하지 않고 텍스트로 나온다"고 썼다. 신음·비명 같은 소리와 음악만으로도 충분히 효과적이라고 평했다. [TechRadar 리뷰](https://www.techradar.com/gaming/mouthwashing-review)
- **Fears to Fathom**: 유명 스트리머들을 목소리 배역으로 썼다. 처음 연기하는 스트리머도 있었다. [Dot Esports, 2024-09-14](https://dotesports.com/?p=1340818) → 녹음과 홍보를 함께 하는 방법(8장).
- **The Exit 8**: 음악도 거의 없고 형광등 웅웅과 발소리만으로 긴장을 만든다는 평. [OpenCritic 리뷰, 2025-02-13](https://opencritic.com/binarymessiah/review/16610/the-exit-8)
- 일반론: "진짜처럼 들리지 않으면 분위기와 환경을 깬다." 예산이 없을 때 개발자가 직접 녹음하는 것은 가능하지만 약한 선택. [Game Developer, 2013-10-09](https://www.gamedeveloper.com/audio/atmosphere-in-games-part-9-narrative-script-and-voice-acting)

판단:
- 대사의 40%(8줄)가 **전화·무전**이다. 좁은 대역 필터가 걸리므로 집 녹음으로 충분하다.
- 맨목소리 12줄 중 핵심은 **손님 5줄 + 선임 '…지우야'**다. 여기 연기가 어색하면 게임 전체가 무너진다.
- 플레이테스트에서 합성 말소리가 거부됐다. 목소리를 넣는다면 **진짜 사람 녹음**이어야 한다.
- **추천: 자막은 그대로 둔다. 전화·무전 8줄부터 사람 목소리로 시험한다.** 손님·선임 맨목소리는 시험 녹음을 플레이테스트한 뒤 결정. '목소리 끔' 설정을 두면 위험이 줄어든다(코드 작업).

### 1-3. 한국어 성우 구하는 법과 비용

| 경로 | 비용(확인값) | 출처 |
|---|---|---|
| 크몽 '성우' 카테고리 | 최저 5,000원부터, 서비스 10,798개 | [kmong.com/category/706](https://kmong.com/category/706) |
| 크몽 예 1 (여성 성우) | 3만 원(10문장 이내 간단 녹음, 수정 1회) / 5만 원(A4 1장, 상업 나레이션·연기) / 10만 원(광고·더빙). 작업 2일. "활용 목적, 노출 빈도, 계약 기간에 따라 비용이 달라질 수 있다" | [kmong.com/gig/509659](https://kmong.com/gig/509659) |
| 크몽 예 2 (본업 성우, 게임 NPC 경력) | 5만 원(100자 이내) / 8만 원 / 12만 원. "상업, 비상업 구분 없이 모두 가능" | [kmong.com/gig/154622](https://kmong.com/gig/154622) |
| 숨고 | 숨고 '성우' 가격 페이지는 **레슨** 가격(시간당 평균 7만 원)이다. 녹음 의뢰는 '나레이션·더빙' 고수에게 따로 견적 | [soomgo.com/prices/성우](https://soomgo.com/prices/%EC%84%B1%EC%9A%B0) |
| 성우 지망생 커뮤니티 | 다음 카페 'CastingBank' 같은 성우 지망생 커뮤니티가 있다. 구인 규칙은 카페마다 다름 — **확인 필요** | [CastingBank 카페](https://m.cafe.daum.net/CastingBank/2ynZ/840) |
| 대학 연극·방송·더빙 동아리 | 크레딧 + 사례비로 부탁. 금액은 협의 — **확인 필요**. GDGoC 타 대학 교류로도 찾을 수 있다 | - |
| 지인 | 0원~식사. 연기 경험이 없으면 전화·무전 줄을 맡긴다 | - |

20줄 예산 어림: 크몽 기본 패키지로 화자 3~6명 × 3만~8만 원 = **약 10만~50만 원**.

계약서에 적을 것:
- 용도: 상업 게임(Steam 판매), 트레일러·홍보 영상 포함, 기간 무제한, 전 세계.
- 가공 허락: 필터, 피치 변경, 자르기.
- **AI 학습·복제 금지**(또는 허락 범위). 1-5의 국내 쟁점 때문에 성우도 이 조항을 중요하게 본다.
- 크레딧 표기 이름, 재녹음 횟수.

### 1-4. 녹음 장비와 방법(최소안)

장비(약 10만~20만 원):
- USB 다이내믹 마이크 1개. 다이내믹은 방 울림과 바깥 소음을 덜 잡는다.
  - Audio-Technica ATR2100x-USB: $79(Guitar Center, 2026-07-07 표시, 오래된 가격). USB-C + XLR, 최대 24-bit/192kHz. [frontdeskreview](https://frontdeskreview.com/product/microphones/audio-technica-atr2100x-usb/)
  - Samson Q2U: $97.99(Newegg, 2026-09-28 표시, 오래된 가격). USB + XLR. [frontdeskreview](https://frontdeskreview.com/product/microphones/samson-q2u/)
  - 국내 가격은 다나와에서 다시 확인 — **확인 필요**.
- 팝 필터, 스탠드, 밀폐형 헤드폰.

방법:
- 집에서 가장 조용한 곳. 옷이 많이 걸린 옷장이 좋다. 들어오는 소리를 먼저 막는다. 시끄러운 벽에 두꺼운 담요를 건다. 녹음은 Audacity(무료). [Laptop Mag, 2020-08-17](https://www.laptopmag.com/how-to/voiceover-studio)
- 설정: WAV, 48kHz, 24-bit(마이크가 16-bit면 16-bit). 입과 마이크 거리 10~15cm. 피크 -12 ~ -6dBFS.
- 세션 시작마다 **10초 무음(룸톤)**을 녹음한다. 잡음 제거와 이어 붙이기에 쓴다.
- 잡음 제거는 약하게. 전화·무전 줄은 대역 필터를 거치므로 거의 안 해도 된다.
- 파일 이름 = SCRIPT 키(`knock3_t2.wav`).
- 손님 대사는 **마이크에서 멀리, 작게** 한 테이크를 더 받는다. 문 너머 느낌은 필터보다 녹음에서 만드는 편이 자연스럽다.

### 1-5. AI 음성(TTS·보이스 클론)

약관:
- **ElevenLabs**: 무료 플랜은 상업 라이선스가 없어 상업 용도 불가. 유료 플랜은 모두 상업 라이선스 포함(베타 서비스 결과물 제외). [ElevenLabs 도움말](https://elevenlabs.io/docs/help-center/legal/can-i-publish-the-content-i-generate-on-the-platform/llms.txt)
- **타입캐스트**: 무료는 비상업·출처 표기 필수. Basic 월 9,900원부터 '상업적 사용 가능', 출처 표기 선택. [요금제](https://typecast.ai/kr/pricing). 플랜 기간에 내려받은 음성은 해지 뒤에도 쓸 수 있다고 안내. API·커스텀 음성은 별도 조건이 있을 수 있음. [타입캐스트 안내, 2026-09-09](https://typecast.ai/kr/learn/ai-voice-copyright-checklist-2/)
- 게임 안에 넣어 배포하는 것이 위 상업 라이선스에 들어가는지는 두 곳 모두 명시가 없다 — **확인 필요**(서면 문의).
- 보이스 클론은 본인 동의가 있는 목소리만 가능하다고 봐야 한다.

Steam AI 공개 정책:
- 2026-01-16 양식 개정: 게임과 함께 배포되어 **플레이어가 소비하는 것**(아트·소리·글)과 마케팅 자료의 생성형 AI만 공개 대상이다. 코딩 도우미 같은 개발 효율 도구는 대상이 아니다. [PC Gamer](https://www.pcgamer.com/software/ai/steam-updates-ai-disclosure-form-to-specify-that-its-focused-on-ai-generated-content-that-is-consumed-by-players-not-efficiency-tools-used-behind-the-scenes/)
- 콘텐츠 설문 '생성형 AI' 칸: 미리 만든 것(Pre-Generated)은 일반 콘텐츠처럼 검토. 실행 중 생성(Live-Generated)은 불법 콘텐츠를 막는 장치를 설명해야 한다. [Steamworks 콘텐츠 설문](https://partner.steamgames.com/doc/gettingstarted/contentsurvey)
- AI 음성을 넣으면 **공개해야 하고**, 스토어 페이지에 표시된다.
- 코드를 AI 도우미로 쓴 것은 새 기준으로 공개 대상이 아니다. 대사·글을 AI가 쓴 그대로 넣었다면 대상이 될 수 있다. 개발자가 판단해서 체크 — **확인 필요**.
- AI 생성 효과음(예: ElevenLabs 효과음)도 같은 공개 대상이다. 2장 출처를 쓸 때 주의.

국내 성우 쪽 쟁점:
- 2025-09 보도: 서울교통공사가 지하철 안내방송 성우(강희선, 29년 담당)의 목소리를 본인 동의 없이 AI로 학습해 대체하려 했다. 한국성우협회 등은 2025-10-02 공동성명에서 "저작권법상 실연자의 권리를 침해하는 불법행위"라 하고, 성우 목소리를 생성형 AI로 재현할 때 명시적 동의를 요구했다. 공사는 "내부 기획 문서 유출로 인한 과대보도"라고 했다. [헤럴드경제](https://www.heraldk.com/article/2025100203270723502)
- 이 게임은 지하철역이 무대다. 실제 안내방송 목소리를 흉내 내거나 AI로 비슷하게 만들면 바로 이 쟁점에 걸린다. 쓰지 않는다(SPEC도 금지).

**추천: AI 음성은 쓰지 않는다.** 이유: 플레이테스트에서 합성 목소리가 거부됨, Steam 공개 표시, 국내 성우 쟁점, 대사가 20줄뿐이라 사람 녹음 비용이 작음.

---

## 2. 효과음·환경음 에셋

### 2-1. 원칙
- 합성음이 기본이다. 녹음 소리는 **합성으로 부족한 질감**만 채운다.
- 쓸 라이선스: **CC0, 로열티 프리(표기 불필요)**. CC-BY는 크레딧 화면에 표기할 수 있을 때만.
- 쓰지 않을 것: 비상업(NC), CC-BY-SA, GPL, AI 생성 효과음, 출처 불명.
- 받은 날의 라이선스 페이지를 캡처하거나 PDF로 보관한다(나중에 약관이 바뀌어도 증거가 남는다).
- 기록표 열: 파일명 / 원본 이름 / 출처 URL / 라이선스 / 받은 날 / 크레딧 문구 / 가공 내용.

### 2-2. 라이브러리별 조건

| 출처 | 상업 게임 | 표기 | 주의 | 출처 |
|---|---|---|---|---|
| **Freesound** | CC0 가능, CC-BY 4.0은 표기하면 가능, **CC-BY-NC는 불가** | CC0 불필요, CC-BY 필요(`"소리" by 작성자 (URL) licensed under CC BY 4.0`) | 옛 Sampling+ 라이선스는 NC와 비슷하게 해석 → 쓰지 않음. 검색에 라이선스 필터 있음. 내려받은 목록이 attribution 페이지에 남음 | [Freesound FAQ](https://freesound.org/help/faq) |
| **Sonniss GDC 번들** | 가능, 로열티 프리 | 불필요 | 소리 단독 재배포·판매 금지, 게임에 넣어 배포는 가능. 2026 번들: WAV 347개+, 7.47GB, 무료 | [Bedroom Producers Blog, 2026-03-16](https://bedroomproducersblog.com/2026/03/16/sonniss-gdc-2026-bundle/), [LicenseOrg 요약](https://licenseorg.com/guide/music-audio/sonniss). 원본 라이선스 문서는 번들 안의 것을 보관 — **확인 필요**(gdc.sonniss.com은 이번에 열지 못함) |
| **Pixabay 효과음** | 상업 가능 | 불필요 | 단독 판매·배포 금지. 일부 음악은 Content ID에 등록되어 자동 저작권 주장이 걸릴 수 있음 | [Pixabay FAQ](https://pixabay.com/service/faq/) |
| **OpenGameArt** | 상업 가능(라이선스별 조건) | 작성자 고지를 따름. 고지가 없으면 표기한다고 가정 | CC0·CC-BY·OGA-BY만 쓴다. CC-BY-SA는 파생물을 같은 라이선스로 내야 하고 DRM 배포를 피해야 함 → 쓰지 않음. GPL도 쓰지 않음 | [OGA FAQ](https://opengameart.org/content/faq) |
| **ZapSplat** | 가능("Games, apps, and software" 허용) | 무료(Basic)는 **"ZapSplat" 표기 필수**, Premium은 불필요 | 소리 재배포 금지. 소리가 제품의 주된 가치이면 안 됨(효과음 앱 등) | [ZapSplat 라이선스](https://www.zapsplat.com/license-agreement) |
| **BBC Sound Effects** | **무료(RemArc)로는 불가.** 연구·교육·개인용만 | - | 상업 이용은 파트너 Pro Sound Effects에서 소리당 보통 $5에 구매 | [MusicRadar, 2024-10-01](https://www.musicradar.com/music-tech/samples/want-33000-classic-sound-effects-for-free-the-bbc-have-just-opened-up-the-ultimate-resource-of-nostalgia-inducing-samples), [DIY Photography, 2024-10-02](https://www.diyphotography.net/the-bbc-sound-effects-archive-is-now-free-to-download-with-over-33000-files/) |
| **Soundly (무료)** | Soundly Free·Pro 라이브러리 모두 상업 사용 허가 | Freesound 연동은 'CC0만' 설정하면 불필요 | 다른 미디어와 함께 쓰는 것만, 소리 재판매 금지. Pro 구독 중 만든 프로젝트는 해지 뒤에도 유효 | [Soundly 지원](https://getsoundly.com/faq/how-can-I-use-the-sounds/) |

**BBC는 Steam 판매 게임에 무료로 쓸 수 없다.** 쓰려면 소리마다 Pro Sound Effects에서 산다.

### 2-3. 이 게임에 필요한 녹음 목록

추천 순서: ① 직접 녹음(허가 불필요한 곳) → ② Sonniss GDC 번들(표기 불필요) → ③ Freesound CC0 → ④ ZapSplat(표기). 검색어는 영어가 결과가 많다.

| 소리 | 지금 | 추천 출처 | 검색어 / 녹음 방법 |
|---|---|---|---|
| 지하철 실내 잔향(빈 역 룸톤) | 합성(환기 팬·터널 바람) | Sonniss, Freesound CC0 | `subway station empty`, `underground station room tone`, `metro platform night ambience`. **안내방송·음악·대화가 섞인 녹음은 제외**(예: Freesound 335230은 버스킹 노래가 들어 있고 CC-BY) |
| 형광등 웅웅·틱틱 | 합성 120Hz | 직접 녹음(학교·집 형광등), Freesound CC0 | `fluorescent light hum`, `fluorescent buzz flicker`, `ballast hum` |
| 환기 팬·터널 바람 | 합성 | Sonniss, Freesound CC0 | `ventilation fan hum`, `air duct`, `tunnel wind`, `subway tunnel ambience` |
| 에스컬레이터 덜컥 | 합성 | Sonniss, Freesound CC0 | `escalator loop`, `escalator step clunk`. 백화점 등 사유지는 관리자 허락 |
| 개찰구 | 합성 `beep`·`gate` | 직접 Foley + Freesound CC0 | `turnstile`, `fare gate`, `ticket barrier`. 한국 교통카드 '삑'은 지금처럼 합성 유지 |
| 열차 접근·제동·문 | 합성 `trainFar` | Sonniss, Freesound CC0 | `subway train arrival`, `train brake squeal`, `metro doors open close`, `train passing tunnel`. 문 차임·안내방송 들어간 것은 제외 |
| 무전기 스퀠치 | 합성 `radioIn`·`radioOut` | 직접 녹음(장난감 무전기 한 쌍), Freesound CC0 | `walkie talkie squelch`, `radio click`, `two-way radio static` |
| 오래된 전화벨 | 합성 `phoneRing` | Freesound CC0, Sonniss | `old telephone ring`, `rotary phone ring`, `landline ring`. 유명 휴대폰 벨소리 같은 작곡된 멜로디는 피함 |
| 수화기 | 합성 `handset` | 직접 Foley | 집 전화기, 플라스틱 컵으로 흉내 |
| 문 노크·손잡이 | 합성 `knock`·`handle` | **직접 Foley**(가장 쉽다) | 철문·합판문 노크, 잠긴 손잡이 덜컥. 검색 `door knock metal`, `locked door handle rattle` |
| 발소리(타일) | 합성 `footstep` | 직접 녹음(화장실·복도 타일), Sonniss | `footsteps tile`, `footsteps concrete hallway` |
| 발소리(철계단) | 합성 | 직접 녹음(비상계단), Sonniss | `footsteps metal stairs`, `steel staircase steps` |
| 체인 | 합성 `chain` | 직접 Foley | 쇠사슬 흔들기 |
| 셔터 | - | Freesound CC0 | `rolling shutter`, `roller door` |
| 고시원 복도(2장 이후) | - | 직접 녹음(원룸·고시원 복도), Freesound CC0 | `apartment hallway ambience`, `corridor room tone`, `fridge hum`, `muffled neighbor`. 벽 너머 TV는 실제 방송이 들리면 안 됨 → 직접 웅얼거림을 녹음 |
| 숨소리 | 합성 `breath` | 직접 녹음 | 본인 녹음 |

직접 녹음 장비: 스마트폰(비행기 모드)이면 시작할 수 있다. 1-4의 USB 마이크는 노트북과 함께 들고 다니기 어렵다. 휴대용 녹음기 가격은 **확인 필요**.

### 2-4. 실제 지하철역에서 녹음할 때

허가:
- 서울 지하철 역 안 촬영: **영리 영상물**은 서울영상위원회 누리집에서 촬영 7일 전(휴일 제외)까지 신청하고 별도 수수료를 낸다. **비영리**는 서울교통공사 홈페이지에서 4일 전까지 신청해 승인을 받는다. 수수료는 일반 역 시간당 10만 원부터, 인원에 따라 추가. 혼잡 역·터널·차량기지는 더 비싸다. **승인되지 않은 촬영은 금지.** [뉴스토마토, 2022-06-24](https://newstomato.com/ReadNews.aspx?no=1130793)
- 상업 게임 녹음은 영리 쪽으로 봐야 한다. 소리만 녹음해도 같은 절차인지, 막차 뒤 녹음이 되는지는 **확인 필요**(공사에 문의).
- 이 게임 역은 가상의 '솔고개역'이다. 실제 역의 소리는 꼭 필요하지 않다. 대부분은 **학교·집·자기 건물**에서 녹음할 수 있다(형광등, 타일 발소리, 철계단, 문).

사람 목소리가 들어가면:
- 음성권: 자기 음성이 본인 뜻에 반해 녹음·재생·복제·방송·배포되지 않을 권리(인격권). 대법원 2025-10-16 선고 2025다204730은 동의 없는 녹음 자체만으로 곧바로 불법은 아니라고 했지만, 방송·배포 같은 2차 이용은 판단 요소다. [법무법인 세종 해설](https://www.shinkim.com/kor/media/lawinfo/362)
- 통신비밀보호법: 대화에 참여하지 않은 사람이 **공개되지 않은 타인 간 대화**를 녹음하면 처벌될 수 있다. 가청거리 안에 있었다는 것만으로는 허용되지 않는다(대법원 2020도1007). [법률신문, 2022-10-20](https://www.lawtimes.co.kr/news/articleView.html?idxno=182425)
- 결론: **알아들을 수 있는 말소리가 들어간 구간은 쓰지 않는다.** 사람이 없는 시간에 녹음하고, 섞이면 잘라 낸다.

실제 안내방송·환승 음악:
- 안내방송 목소리에는 성우의 실연자 권리가 있다(1-5 성우협회 성명).
- 환승 음악 '풍년'은 국악 작곡가 박경훈의 곡으로 2023년 1월부터 1~8호선에 쓰인다. [레이디경향, 2023-01-25](https://lady.khan.co.kr/culture/article/202301251732021). 국립국악원이 다시 편곡한 판이 2026-01-02 공개되어 2026년 상반기부터 차례로 도입된다. [레이디경향, 2026-01-02](https://lady.khan.co.kr/issue/article/202601020958001)
- 둘 다 저작물이다. 녹음에 섞여 들어가도 쓰면 안 된다. 서울교통공사 로고·노선색도 상표·디자인 문제가 있어 쓰지 않는다(SPEC 금지와 같다). 지금처럼 직접 만든 4음 차임을 쓴다.

---

## 3. 음악

### 3-1. 넣을지
- **추천: 플레이 중에는 음악을 넣지 않는다.** 이 게임의 공포는 환경음·정적·차임이 맡고 있다. 공포 연출 원칙에도 '큰 사건 직전 0.7초 무음'이 있다.
- 근거 사례: The Exit 8은 무서운 음악 없이 형광등 웅웅과 발소리만으로 "늘 긴장하게 만든다"는 평을 받았다. [OpenCritic 리뷰, 2025-02-13](https://opencritic.com/binarymessiah/review/16610/the-exit-8)
- 넣는다면 제목 화면·끝 카드·트레일러에만 1~3곡(합계 3~5분).

### 3-2. 로열티 프리 출처

| 출처 | 조건 | 주의 |
|---|---|---|
| Pixabay Music | 상업 가능, 표기 불필요. 단독 파일로 배포 금지 | 일부 곡은 기여자가 Content ID에 등록해 **자동 저작권 주장**이 걸릴 수 있다. [Pixabay FAQ](https://pixabay.com/service/faq/). 공포 게임은 실황 방송이 홍보의 중심이라 위험이 크다 |
| Incompetech(Kevin MacLeod) | CC BY 4.0. 게임은 보통 설정 메뉴의 크레딧 화면에 표기 | 표기 형식이 정해져 있다. 방송될 게임이면 작곡가에게 메일로 화이트리스트를 요청하라고 안내. [Incompetech FAQ](https://incompetech.com/music/royalty-free/faq.html) |
| OpenGameArt 음악 | CC0·CC-BY만 | 2-2와 같음 |

### 3-3. 작곡가 의뢰
- GameSoundCon 2025 조사: 인디 게임 분당 단가 **평균 $618, 중앙값 $407, 가장 흔한 값 $400**(분당 받는 프리랜서 기준). [GameSoundCon 2025](https://www.gamesoundcon.com/post/gamesoundcon-game-audio-industry-survey-2025)
  - 3~5분이면 $1,200~$2,000(약 170만~280만 원).
- 국내: 숨고 BGM·사운드 제작 평균 건당 20.1만 원(10만~30만 원). 길이(10초/30초/1분 미만/1분 이상)에 따라 다르다. [숨고 가격](https://soomgo.com/prices/BGM-%EC%82%AC%EC%9A%B4%EB%93%9C-%EC%A0%9C%EC%9E%91). 크몽에도 게임 음악 카테고리가 있다 — 가격 **확인 필요**.
- 계약에 넣을 것: 게임·트레일러·홍보 영상 사용권, **Content ID 등록 금지(또는 이 게임 채널 화이트리스트)**, 사운드트랙 판매 시 수익 배분, 크레딧 이름.

### 3-4. Steam 사운드트랙
- 게임에 딸린 사운드트랙은 DLC처럼 다룬다. **MP3 필수**, WAV·FLAC 등은 선택. 앨범 표지 1장. 재생 순서는 파일 이름(앞에 `01` 같은 번호)으로 정해진다. 사운드트랙 수익은 본편 게임 수익에 합산된다. [Steamworks 사운드트랙 문서](https://partner.steamgames.com/doc/store/application/soundtrackapp)
- 사운드트랙에도 $100 수수료가 드는지는 문서에 없다 — **확인 필요**.
- 음악이 거의 없는 이 게임은 '환경음 사운드트랙'을 무료 또는 저가로 내는 정도가 현실적이다. 우선순위는 낮다.

---

## 4. Steam 출시 절차와 비용

### 4-1. 가입과 수수료
- Steam Direct 수수료: 제품당 **$100**. 환불 불가. 그 제품의 조정 총수익이 **$1,000**를 넘으면 다음 지급 때 돌려받는다. 스팀 지갑으로는 못 낸다. [Steam Direct](https://partner.steamgames.com/steamdirect)
- 수수료를 낸 날부터 **21일**이 지나야 출시할 수 있다.
- 서류(전자 서명, 은행, 세금 설문, 신원 확인) 처리에 **15~30일**. 계좌 명의는 신분증 이름과 같아야 한다.
- 개인으로 가입할 수 있다(세금 설문에서 개인/회사를 고른다).

### 4-2. 세금
- 비미국인 개인은 세금 설문에서 **W-8BEN**을 낸다. 조약이 없으면 **30%** 원천징수. 조약 혜택을 받으려면 외국(한국) 또는 미국 납세자번호(TIN)가 필요하다. 세율을 나중에 바꿔도 이미 뗀 세금은 돌려주지 않는다. 매년 1042-S를 받는다. Steam 지급금은 **로열티**로 분류되고, 게임·DLC 판매는 '저작권 로열티' 세율이다. [Steam 세금 FAQ(한국어)](https://partner.steamgames.com/doc/finance/taxfaq?l=koreana)
- 한미 조세조약 제14조: 문학·연극·음악·예술 저작물의 저작권 로열티는 **10%** 한도, 그 밖의 로열티는 15% 한도. [조약 14조](https://gocodebook.com/library/us/federal/us-tax-treaty-korea/article-14). 실제 적용 세율은 세금 설문 결과로 확인 — **확인 필요**.
- 한국 TIN 칸에 무엇을 넣는지(개인은 주민등록번호로 안내되는 경우가 많다) — **확인 필요**. 설문 화면 안내를 따른다.
- 한국 판매가에는 부가세 10%가 포함되어 표시된다(Valve가 처리). [Steam 세금 FAQ](https://partner.steamgames.com/doc/finance/taxfaq?l=koreana)
- 미국에서 뗀 세금은 한국 종합소득세 신고 때 외국납부세액공제를 받을 수 있는지 — **확인 필요**(세무사).

### 4-3. 한국 사업자등록
- 공식 결론을 찾지 못했다 — **확인 필요**(세무서·국세청 126·세무사).
- 일반 원칙: 소득이 계속·반복적이면 사업소득으로 보고 사업자등록 대상이 된다. Steam 판매는 계속 들어오는 소득이라 등록하는 쪽이 안전하다.
- 해외 앱마켓 판매 수익은 국외 사업자에게 공급하는 용역으로 보아 **부가세 영세율**이 적용되는 경우가 많다. 다만 거래 구조에 따라 다르고, 외화입금증명서·플랫폼 정산 내역 같은 첨부서류를 내야 한다. 이 글은 Steam을 직접 다루지 않았다. [머니핀, 2026-10-22](https://moneypin.biz/blog/developer-vat-zero-rate)
- 업종코드 후보: 722000(게임 소프트웨어 개발 및 공급업). [업종코드 722000](https://upjong.co.kr/business-code/upjong-722000/). 최종 선택은 상담 때.
- 시기: 첫 매출 전. Steamworks 가입 자체에는 사업자가 필요 없다.
- 학생도 등록할 수 있다. 청년 창업 세액감면 대상인지 함께 묻는다 — **확인 필요**.

### 4-4. 스토어 페이지 준비물
[Steamworks 그래픽 자산](https://partner.steamgames.com/doc/store/assets). 예전 크기는 더 이상 받지 않는다.

| 자산 | 크기(px) | 필수 | 내용 |
|---|---|---|---|
| 헤더 캡슐 | 920 × 430 | 필수 | 로고 + 그림만 |
| 소형 캡슐 | 462 × 174 | 필수 | 로고 + 그림만 |
| 메인 캡슐 | 1232 × 706 | 필수 | 로고 + 그림만 |
| 세로 캡슐 | 748 × 896 | 필수 | 로고 + 그림만 |
| 페이지 배경 | 1438 × 810 | 선택 | 은은한 그림 |
| 스크린샷 | 1920 × 1080 이상, 16:9 | 필수 | 최소 개수는 문서에 없음. 5장 이상을 권장하는 경우가 많다 — **확인 필요** |
| 라이브러리 캡슐 | 600 × 900 | 필수 | 로고 + 그림 |
| 라이브러리 헤더 | 920 × 430 | 필수 | 로고 + 그림 |
| 라이브러리 히어로 | 3840 × 1240, PNG | 필수 | 그림만 |
| 라이브러리 로고 | 가로 1280 또는 세로 720, PNG | 필수 | 히어로 위에 얹힘 |
| 바로가기 아이콘 | 256 × 256, ICO/PNG | 필수 | |
| 앱 아이콘 | 184 × 184, JPG | 필수 | |
| 이벤트 커버 | 800 × 450 | 이벤트 글에 필수 | |
| 이벤트 헤더 | 1920 × 622 | 선택 | |

트레일러: 최대 1920×1080, 30 또는 60fps, 5,000Kbps 이상, .mov/.wmv/.mp4(H.264 + AAC 권장). **첫 트레일러는 게임 화면 위주.** 둘러보기 대기열에서는 "10초 안에" 인상을 줘야 한다. 소리 없이 볼 수도 있다는 점을 고려. 앞의 두 트레일러가 스크린샷보다 먼저 나온다. [Steamworks 트레일러](https://partner.steamgames.com/doc/store/trailer)

설명 문구: 짧은 설명(캡슐 옆에 뜸) + 긴 설명. 콘텐츠 경고(죽음·무연고 사망 소재, 점프스케어 1회)를 적는다. 한국어·영어 둘 다.

이 게임 메모:
- 게임 화면이 480×270이라 1920×1080 스크린샷은 **정수 4배 확대**로 딱 맞는다. `index.html?capture`(HUD 없음, 1920×1080)가 이미 있다.
- 작은 캡슐(462×174)에서는 저해상도 화면이 읽히지 않는다. 제목 글자는 따로 크게 그린다.
- 트레일러는 손전등이 닿는 곳만 또렷해지는 장면(핵심 장치)을 첫 5초에 넣는다.

### 4-5. '곧 출시' 페이지와 검토
- 새 제품은 **'곧 출시' 페이지를 2주 이상** 공개한 뒤 출시할 수 있다. 공개 원하는 날보다 **7영업일 이상 먼저** 검토를 신청한다. [곧 출시 문서](https://partner.steamgames.com/doc/store/coming_soon)
- 2026-11-03 Steamworks 공지: 검토가 평소 3~5영업일에서 **최대 12영업일**로 늘었다. 새 체크리스트는 Steam '플레이' 버튼으로 **5분 이상** 실행한 기록을 요구하고, 필요한 재배포 구성요소도 확인한다. [God is a Geek, 2026-11](https://godisageek.com/2026/11/steam-game-review-12-business-days/)
- 위시리스트: 출시 때 '인기 출시 예정'에 오르려면 **약 7,000개**가 최소라는 경험치가 있다. 행사 하나에 1,000~3,000개. 광고는 1달러에 위시리스트 1개 정도. 단 **2022년 글이고 지금은 보관 처리된 오래된 수치**다. [How To Market A Game (보관본)](https://howtomarketagame.com/2026/06/25/archive-how-many-wishlists-should-i-have-when-i-launch-my-game/)
- 권장: '곧 출시'는 **출시 6개월~1년 전**에 연다. 2주는 최소일 뿐이다. 국내외 행사·Next Fest가 모두 이 페이지로 위시리스트를 모은다.

### 4-6. Steam Next Fest
- 조건: 개발자 계정 정상, 본편 스토어 페이지 공개, 축제 시작 때 **공개 체험판**, 축제가 끝난 뒤 출시, 게임당 **한 번만**. 체험판은 이미 판매 중인 콘텐츠의 프롤로그·1장 판이면 안 된다(아직 안 판 1장은 체험판으로 쓸 수 있다). [Next Fest 2027년 2월](https://partner.steamgames.com/doc/marketing/upcoming_events/nextfest/feb_2027)
- 2027년 2월: 02-22 ~ 03-01. **등록 마감 2027-01-10**. 프레스 프리뷰용 제출 01-25, 전체 제출 02-08.
- 2027년 6월: 06-14 ~ 06-21. **등록 마감 2027-04-25**. 체험판 제출 05-17, 전체 제출 05-31. [Next Fest 2027년 6월](https://partner.steamgames.com/doc/marketing/upcoming_events/nextfest/june_2027)
- 게임당 한 번뿐이다. 위시리스트가 어느 정도 모인 뒤, 출시 1~4개월 전 회차에 쓴다. 지금 슬라이스를 다듬어 체험판으로 쓸 수 있다.

### 4-7. 콘텐츠 설문(성인 콘텐츠·공포 표기)
- 검토 제출 전에 반드시 작성. 세 부분: 일반 콘텐츠(여러 지역 등급을 자동 생성), 성인 콘텐츠(폭력·성 등. 빌드에 들어 있으면 접근할 수 없어도 공개), 생성형 AI. [콘텐츠 설문](https://partner.steamgames.com/doc/gettingstarted/contentsurvey)
- 자동 생성 등급은 독일(2023-02 공지)·브라질 등에 쓰인다. **한국 등급은 만들어 주지 않는다**(5장). [Steamworks 공지, 2023-02-28](https://steamcommunity.com/groups/steamworks/eventcomments/3781372783224831659/), [분석 글, 2024-08-06](https://fredericksen.substack.com/p/steam-video-game-ratings-and-mature)
- 이 게임: 죽음·무연고 사망(고독사) 소재, 공포 이미지, 점프스케어 1회, 유혈·성적 내용 없음. 정확한 문항은 설문 화면에서 — **확인 필요**.

---

## 5. 한국 등급분류

- 게임산업진흥법상 국내에 유통·서비스하려면 원칙적으로 등급분류가 필요하다. 길은 둘: 등급분류 기관에 직접 신청, 또는 구글플레이·앱스토어 같은 **자체등급분류사업자**의 설문(IARC 등). 심의는 보통 약 10~15일. 청소년이용불가는 추가 심의. [토스 앱인토스 블로그](https://toss.im/apps-in-toss/blog/game_rating_classification)
- **Steam(밸브)은 자체등급분류사업자가 아니다**(찾은 자료 기준).
  - 2021-01: 지정 사업자 9곳(구글, 애플, 삼성, 소니, 카카오게임즈, 원스토어, 오큘러스, MS, 에픽)에 밸브 없음. 자체등급분류는 강제가 아니다. [지디넷, 2021-01-04](https://zdnet.co.kr/view/?no=20210104110646)
  - 2024-07: 게임위원장이 "스팀이 자체등급분류사업자에 관심이 있다고 언급했다"고 밝힘. [아이뉴스24, 2024-07-03](https://www.inews24.com/view/1737742)
  - 그 뒤 지정 소식은 찾지 못했다 — **확인 필요**(출시 전에 게임위 누리집의 지정 사업자 목록을 다시 본다).
  - Steam 콘텐츠 설문은 한국 등급을 만들어 주지 않는다(4-7).
- 누가 심의하나(2026-11 현재):
  - PC·콘솔은 민간 **게임콘텐츠등급분류위원회(GCRB, 게임문화재단 소속)**. 2014년부터 전체~15세, 2025-11-01부터 청소년이용불가까지. 사행성 모사 게임·아케이드는 게임위. [디지털데일리, 2025-10-31](https://www.ddaily.co.kr/page/view/2025102314322989663)
  - 2026-11-02부터 모바일도 GCRB. [바이라인네트워크, 2026-10-29](https://byline.network/2026/10/29-577/)
  - 설문 기반 간소화 심의가 도입됐고, 대상이 PC·콘솔 전체~15세로 넓어진다. [비즈니스워치, 2026-11](https://news.bizwatch.co.kr/article/mobile/2026/11/03/0019), [전자신문 칼럼, 2026-11-09](https://www.etnews.com/20261109000272)
- 수수료: 기본 36만 원에서 이용형태 수·장르 계수·한글화 여부에 따라 오른다. PC·콘솔 게임 한 개에 부가세 제외 **324만 원**이 나온 사례가 2025-10 국정감사에서 지적됐다. 반려돼도 환불 없음, 재심사는 75%. [디지털데일리, 2025-10-23](https://m.ddaily.co.kr/page/view/2025102314322989663). 이 게임 조건의 금액은 수수료 계산기로 — **확인 필요**. 인디 감면·지원 사업 — **확인 필요**.
- 예상 등급: 공포·죽음 소재, 유혈 적음 → 15세이용가 가능성. 그러면 간소화 심의 대상일 수 있다 — **확인 필요**.
- 2014년에도 밸브가 한국어 지원 게임 개발자들에게 GRAC 등급이 필요하다고 알린 일이 있었다. [게임메카, 2014-10-23](https://www.gamemeca.com/view.php?gid=532470)
- 현실: 등급 없이 한국어 지원 게임을 내는 인디도 있다. 하지만 법적으로는 미필 게임 유통이 된다. 게임위가 Steam의 성인용 게임을 잇달아 차단한 일이 있다. [아시아경제, 2024-01](https://cm.asiae.co.kr/en/article/2024011208185950277)

인디 개인이 할 일:
1. 출시 2~3개월 전에 GCRB에 신청한다. 개인 신청 가능 여부와 서류 — **확인 필요**.
2. 받은 등급을 Steamworks의 'Ratings' 칸에 넣는다.
3. 패치로 내용이 크게 바뀌면 내용수정신고가 필요할 수 있다 — **확인 필요**.

---

## 6. 브라우저 게임 → Steam 빌드

### 6-1. 비교

| | Electron | NW.js | Tauri |
|---|---|---|---|
| 렌더링 엔진 | Chromium 내장 | Chromium 내장 | 시스템 웹뷰(Windows WebView2, macOS WKWebView, Linux WebKitGTK) |
| 용량 | 큼. 한 벤치마크에서 244MiB(Tauri 8.6MiB). macOS 1회 측정이라 참고만 [DEV, 2025-07-07](https://dev.to/gethopp/tauri-vs-electron-performance-bundle-size-and-the-real-trade-offs-1el4) | Electron과 비슷(Chromium 내장) — **확인 필요** | 작음 |
| WebGL | 플랫폼마다 같은 Chromium → 브라우저에서 본 것과 같다 | 같음 | Linux WebKitGTK는 NVIDIA에서 빈 창·깜빡임, WebGL2가 오류 없이 **소프트웨어 렌더러로 돌아 느려질 수 있음**. 공식 문서가 Linux에서 WebGL 없는 대안을 권함 [Tauri Linux 그래픽 문서](https://v2.tauri.app/develop/debug/linux-graphics/) |
| Steamworks 연동 | **steamworks.js**(네이티브 모듈). 오버레이는 `electronEnableSteamOverlay()` 호출. 렌더러에서 쓰려면 설정 변경 필요 [steamworks.js](https://www.Github.com/ceifa/steamworks.js) | greenworks. Construct 개발자가 "사실상 버려졌다"고 함 [Construct 포럼](https://construct.net/en/forum/construct-3/general-discussion-7/future-greenworks-addon-178107) | Rust 쪽 직접 연동 필요 — **확인 필요** |
| 이 프로젝트 적합도 | **가장 높음** | 보통 | 낮음(Linux·Deck WebGL 위험) |

게임 자체는 3.5MB(`dist/`)이고, 포장 용량 대부분은 런타임이다. Steam 게임으로 200MB 안팎은 문제되지 않는다.

### 6-2. 추천: Electron, 가장 쉬운 길

1. **Electron + electron-builder(또는 Electron Forge)**로 Windows 64비트 빌드 하나를 만든다.
2. 페이지는 `file://`가 아니라 **사용자 프로토콜 `app://`**로 연다. `protocol.registerSchemesAsPrivileged`로 `standard`·`secure`·`supportFetchAPI`를 켜고, `protocol.handle`에서 `net.fetch(pathToFileURL(...))`로 파일을 돌려준다. 경로가 앱 밖으로 나가지 않게 검사한다. [Electron protocol 문서](https://electronjs.org/docs/latest/api/protocol)
   - 이유: 지금 게임은 ES 모듈 + importmap + fetch(인물 모델)라 `file://`로 열면 브라우저에서처럼 막힐 수 있다. 표준 스킴으로 등록하면 지금 `python3 -m http.server`로 띄운 것과 같은 조건이 된다. Electron에서 `file://` 직접 로드가 되는지는 **확인 필요**.
   - 번들러를 새로 넣을 필요는 없다. `tools/build_web.py`가 만드는 `dist/`를 그대로 앱에 넣으면 된다.
3. **Steamworks SDK는 처음엔 넣지 않는다.** Steam 판매에 필수가 아니다. 업적·오버레이가 필요해지면 steamworks.js를 메인 프로세스에서 쓰고 IPC로 연결한다(렌더러의 `contextIsolation`을 끄지 않기 위해).
4. Electron 자체 라이선스 파일(Chromium 라이선스 포함)이 빌드에 들어가는지 확인한다(electron-builder는 보통 자동 포함 — **확인 필요**).
5. 할 일 체크: 전체 화면 기본값, Esc·Alt+F4, 창 포커스 잃음 처리(이미 멈춤 처리 있음), 저장 위치(localStorage가 `app://`에서 유지되는지 — **확인 필요**).

### 6-3. Steam Deck
- Valve 기준 Proton에서 "대부분의 게임이 바로 동작"한다. 네이티브 Linux와 Proton 중 어느 쪽을 권하지는 않는다. [Steamworks Proton 문서](https://partner.steamgames.com/doc/steamdeck/proton)
- 추천: **Windows 빌드 하나 → Deck은 Proton**. Linux 네이티브 빌드는 나중에. Electron Windows 빌드가 Proton에서 WebGL 성능이 충분한지는 실기로 시험 — **확인 필요**.
- 성능 기준: 기본 설정에서 Deck 800p 30fps. 이 게임은 내부 480×270이라 여유가 있을 가능성이 높다.
- 화면: Deck 1280×800(16:10). 480×270은 정수배로 맞지 않는다(720/270 = 2.67). 위아래 검은 띠 + 비정수 확대의 픽셀 흔들림을 확인해야 한다.
- 글자: **가장 작은 글자가 1280×800에서 9픽셀 이상**이어야 하고 12픽셀을 권장. [Deck 호환성 기준](https://partner.steamgames.com/doc/steamdeck/compat). Galmuri9(9px 글꼴)를 1배로 쓰는 곳이 있으면 최소선에 걸린다.

### 6-4. 컨트롤러 입력(지금은 키보드·마우스뿐)
- Deck '검증됨' 조건: 기본 컨트롤러 설정으로 **모든 콘텐츠에 접근**할 수 있어야 하고, 화면의 버튼 표시가 실제 입력과 맞아야 한다(패드로 하는데 키보드 글자가 보이면 안 됨). 조건을 못 맞추면 대부분 '플레이 가능' 배지가 된다. [Deck 호환성 기준](https://partner.steamgames.com/doc/steamdeck/compat)
- 선택지:
  - A. **Steam Input으로 패드를 키보드·마우스에 매핑**(코드 변경 없음). '플레이 가능' 수준이 현실적. 개발자가 기본 설정을 올릴 수 있는지 — **확인 필요**.
  - B. **게임 안에서 Gamepad API 지원**(코드 작업). `navigator.getGamepads()`를 매 프레임 읽고 `standard` 배치를 쓴다. [MDN Gamepad API](https://developer.mozilla.org/en-US/docs/Web/Guide/API/Gamepad). 수칙지·CCTV·키 안내 문구(`[R]`, `(E)`)를 패드 버튼 그림으로 바꿔야 '검증됨'이 가능.
- 추천: 처음엔 A. Deck 판매를 노릴 때 B. 지금 입력 모듈이 키 재설정(`setBindings`)을 가지고 있어 B로 넓히기 쉽다.

---

## 7. 라이선스 점검

### 7-1. 지금 쓰는 것

| 구성요소 | 라이선스 | 상업 Steam 출시 | 지킬 것 | 근거 |
|---|---|---|---|---|
| three.js r187 + 예제 모듈(GLTFLoader 등) | MIT | 가능 | 저작권 고지와 MIT 전문을 함께 배포. 최소화본의 라이선스 주석 유지(지금 유지 중), `THREE-LICENSE.txt` 포함 | 저장소 `vendor/THREE-LICENSE.txt` |
| MakeHuman 기본 메시·타깃·골격 | CC0 1.0 | 가능 | 표기 의무 없음(해도 됨). 내보낸 모델도 CC0, 닫힌 소스 게임도 가능 | [MakeHuman FAQ](https://static.makehumancommunity.org/oldsite/faq/can_i_sell_models_created_with_makehuman.html), 저장소 `vendor/LICENSES.md` 근거 문구 |
| Galmuri | OFL 1.1 | 가능 | 예약 이름 없음 → 서브셋도 이름 유지 가능. OFL 원문 동봉(`GALMURI-OFL.md`) | 파일 확인 |
| Song Myung | OFL 1.1 | 가능 | 예약 이름 없음(파일 확인). OFL 원문 동봉 | `OFL-songmyung.txt` |
| Noto Sans KR | OFL 1.1 | 가능 | 예약 이름 'Source'. 서브셋 이름 'Noto Sans KR'에 'Source'가 없으므로 문제없음 | `OFL-notosanskr.txt`, 글꼴 내부 이름 확인 |
| Nanum Pen Script, Nanum Gothic Coding | OFL 1.1 | 가능 | 예약 이름 'Nanum' 등. 서브셋은 수정판이라 예약 이름을 못 씀 → **Solgogae Pen / Solgogae Type으로 바꾼 것이 맞다**(내부 이름도 바뀐 것 확인) | `OFL-nanum*.txt` |
| meshoptimizer | MIT | 해당 없음 | 게임에 들어가지 않음(제작 도구) | `vendor/LICENSES.md` |

OFL 근거(공식 FAQ):
- 게임 같은 상업 소프트웨어에 원본·수정본을 함께 넣어 배포할 수 있다(FAQ 1.4).
- 웹폰트 서브셋은 수정에 해당하고, 수정판은 예약 이름을 쓸 수 없다(FAQ 2.6, 2.8).
- 앱에 넣을 때 최소한 저작권 문구, 라이선스 고지, 라이선스 전문을 포함한다. About 화면이나 변경 기록에 언급할 수 있다(FAQ 1.20).
- 글꼴을 쓴다고 게임이 OFL이 되지는 않는다(FAQ 1.3, 1.13).
- [OFL FAQ](https://openfontlicense.org/ofl-faq/)

결론: **지금 구성은 상업 Steam 출시에 문제가 없다.** 남은 일은 '표기와 동봉'뿐이다.

### 7-2. 크레딧 표기 위치
1. **게임 안 크레딧 화면**(설정 메뉴 또는 끝 카드 뒤). 지금 `index.html`·`js/ui.js`에 크레딧 화면이 없다(코드 작업). 목록: 개발자, 성우, 작곡가, 오픈소스(three.js, MakeHuman, 글꼴 5종), CC-BY 효과음·음악, ZapSplat(무료 사용 시).
2. **빌드 폴더에 라이선스 파일**: `vendor/LICENSES.md`, OFL 원문들, `THREE-LICENSE.txt`, Electron·Chromium 라이선스. `dist/`에는 이미 앞의 셋이 들어간다.
3. Steam 스토어 페이지 아래 저작권 표시 줄: 필수는 아님. 짧게 "© 2026 개발자 이름. 오픈소스 고지는 게임 안 크레딧 참조" 정도.

### 7-3. 프로젝트 자체 라이선스

지금 README는 "아직 정하지 않았다"이다. 라이선스가 없는 공개 저장소는 기본이 '모든 권리 보유'다. GitHub 약관상 남이 보고 포크할 수는 있지만, 쓰거나 고치거나 배포할 권리는 없다. [choosealicense](https://choosealicense.com/no-permission/)

먼저 알아 둘 것:
- Electron 빌드도 JS가 그대로 들어간다. 저장소를 닫아도 코드는 볼 수 있다. 라이선스는 '보이는지'가 아니라 '써도 되는지'를 정한다.
- 대본·수칙·근무일지는 이제 장별 데이터 파일(`js/ch1/data.js`)에 모여 있다. 코드만 열고 이야기는 닫으려면 이 파일들을 다른 라이선스로 따로 두면 된다.

| 선택지 | 장점 | 단점 |
|---|---|---|
| A. 비공개 저장소 + All rights reserved | 반전(가짜 여덟째 줄, '일곱 줄')이 미리 퍼지지 않음. 출시 전 복제본이 먼저 올라올 위험이 가장 낮음. 나중에 언제든 열 수 있음 | 포트폴리오로 바로 보여 주기 어려움(초대·스크린샷·글로 대체) |
| B. 공개 저장소 + 라이선스 없음/All rights reserved(소스 공개만) | 포트폴리오로 보여 줌. 법적으로는 남이 못 씀 | 대본 스포일러. 무단 복제 시 신고(DMCA 등) 수고는 개발자 몫 |
| C. 코드 MIT + 에셋·대본 비공개 권리 | 오픈소스 기여·평판. 셰이더·저해상도 합성 기법이 남에게 도움 | 남이 코드로 비슷한 게임을 합법적으로 만들 수 있음. `js/ch*/data.js`와 에셋은 따로 표기 필요 |
| D. 코드 GPL + 에셋 비공개 | 남의 파생 게임도 공개를 강제. Amnesia·System Shock 같은 상업 게임 선례 [Drew DeVault, 2021-03-23](https://drewdevault.com/blog/Open-sourcing-video-games/) | 라이선스 이해·관리 부담. 의존성 호환 검토 |

**추천: A. 출시 전까지 비공개 + `LICENSE`에 "Copyright (c) 2026 [이름]. All rights reserved." 한 줄.** README의 '오픈소스' 절(남의 라이선스)은 그대로 둔다. 포트폴리오는 웹 체험판 링크와 기술 글(손전등 저해상도 합성 등)로 대신한다. 출시 뒤에 C(엔진 부분 코드만 MIT, 대본·에셋 비공개)를 다시 검토한다.

---

## 8. 홍보 최소안

### 8-1. 채널
- **실황 방송·짧은 영상이 핵심.** 짧은 플레이 장면 위주의 유튜브 쇼츠·틱톡이 소규모 게임 흥행의 불을 붙인 사례가 늘고 있다. Steam 신작은 2020년 약 9,640개에서 2025년 약 21,377개로 늘었다. [이데일리(다음), 2026-07-27](https://v.daum.net/v/20260727143337980)
- 발견의 요소: 스토어 첫 이미지, 트레일러 첫 몇 초, 태그·가격·리뷰 수, 스트리머 반응, 위시리스트. [브런치 '인디게임은 어떻게 발견되는가', 2026-06-03](https://brunch.co.kr/@yeoun714/36)
- 국내 방송 플랫폼: **트위치는 2024-02-27 한국 수익 창출을 끝내고 철수**했다. 국내 스트리머는 치지직(네이버)과 아프리카TV(지금 SOOP)로 옮겼다. [뉴시스, 2024-02-27](https://www.newsis.com/view/NISX20240226_0002639803). 국내 실황은 **유튜브·치지직·SOOP**, 해외는 유튜브·트위치.
- 스트리머 연락: 공포 게임 실황 채널 목록을 직접 만든다(채널명, 플랫폼, 최근 공포 인디 방송 여부, 연락처). 출시 1~2주 전 Steam 키 + 짧은 소개 + 30초 영상 링크. 체험판은 키 없이도 된다.
- **방송 친화 설계**: 플레이 시간 10~15분(지금 슬라이스), 점프스케어 1회, 화면 해상도가 낮아도 자막이 잘 읽힘, 음악 저작권 주장 없음(3장). 방송 중 문제 될 음악이 없다는 점을 소개 메일에 적는다.
- Fears to Fathom처럼 **스트리머에게 목소리 배역**(예: 취객, 관제)을 부탁하는 방법도 있다(1-2).
- X(트위터): 개발 과정 GIF. 손전등 원 안만 또렷해지는 장면이 한눈에 보여 GIF에 맞다. 해시태그 `#screenshotsaturday` `#indiedev` `#horrorgame`.
- 저해상도 공포 커뮤니티: **Haunted PS1**(itch.io·Discord). 저해상도 공포 개발자 모임으로 Demo Disc 모음집을 낸다(2020, 2021, 2022, 2025). [위키백과](https://en.wikipedia.org/wiki/Haunted_PS1). 모집 방식·시기 — **확인 필요**.
- Steam 공포 세일(Scream Fest): 2026년은 'Scream V'로 10월에 열렸다. 조건 페이지는 이번에 열리지 않았다 — **확인 필요**. [Steamworks 페이지](https://partner.steamgames.com/doc/marketing/upcoming_events/themed_sales/steam_halloween_2026?language=english)

### 8-2. 위시리스트 전략(최소)
1. '곧 출시' 페이지를 일찍 연다(4-5).
2. 모든 영상·글·행사 부스에 Steam 링크(위시리스트 버튼)를 건다.
3. 국내 행사 1~2개 → Next Fest 1번 → 출시. 행사 하나에 1,000~3,000개가 경험치(2022년 오래된 수치).

### 8-3. 국내 인디 행사(2026년 일정 기준, 2027년은 비슷한 시기로 예상 — **확인 필요**)

| 행사 | 2026 일정 | 접수 | 조건·혜택 | 출처 |
|---|---|---|---|---|
| **BIC 부산인디커넥트** | 온라인 08-07~28, 오프라인 08-14~16 부산 벡스코 | 04-08 시작. 일반 ~05-14, **루키 ~06-17**, 커넥트 픽 04-15~05-26. 결과 6월 넷째 주~7월 첫 주 | 일반: 개발 중 또는 출시 1년 이내. **루키: 2002~2012년생 학생·무직자, 졸업작품**. 일반·루키는 플레이 가능한 빌드 필요 | [스포츠경향, 2026-04-09](https://sports.khan.co.kr/en/article/202604091419007) |
| **비버롹스**(스마일게이트) | 12-18~20 서울 SETEC | ~07-27 | 출시 여부와 상관없이 팀·개인 누구나. 무료 부스·장비, 피드백 보고서, 네트워킹 | [디지털투데이, 2026-05-19](https://www.digitaltoday.co.kr/en/view/56530/smilegate-beborocks-2026-exhibition-team-recruitment-setec-july-27-deadline). 2025년 '버닝비버'가 '비버롹스'로 바뀌었다 [바이라인, 2025-08](https://byline.network/2025/08/4-320/) |
| **플레이엑스포** | 05-21~24 고양 킨텍스 | 참가기업 모집 02-10부터 | B2B 상담, 주말 일반 시연 | [헤럴드경제, 2026-02-08](https://www.heraldk.com/article/2026020818270517781) |
| 플레이엑스포 '인디오락실' | 위와 같음 | 1월 말 모집 | 국내 인디 팀·개인 누구나, 약 30팀. 기본 부스 **할인**, 시연 PC는 직접 준비 | [바이라인, 2026-01-27](https://byline.network/2026/01/27-560/) |
| **인디크래프트**(성남) | 09-11~12 | ~04-30 | 국내 인디 팀·1인 개발자. 플레이 영상·설명으로 지원. 최고 4천만 원 상금 | [게임메카, 2026-04-06](https://www.gamemeca.com/en/view.php?gid=1773732) |
| GIGDC(콘진원) | 2025년 접수 06-30~07-14, 시상 10-31 | 여름 | 제작·기획 부문. 300편 이상 출품. 2026년 일정 — **확인 필요** | [게임메카, 2025-11-03](https://www.gamemeca.com/en/view.php?gid=1767898) |

추천 순서(예): 내년 4월 BIC 루키 또는 일반 지원(조건 확인) → 7월 비버롹스 지원 → 12월 전시 → 그 뒤 Next Fest.

---

## 9. 이번에 열지 못한 페이지 / 남은 확인

- 열지 못함: `freesound.org/help/faq/`(첫 시도 실패 후 검색 결과 주소로 다시 열어 확인함), `pixabay.com/service/license-summary/`(FAQ로 대체), `gdc.sonniss.com`(요약 글로 대체), `prod.danawa.com`(국내 마이크 가격), 다음 뉴스 문체부 성우표준계약서 기사(robots 차단).
- 출시 전에 다시 볼 것: Steam 자체등급분류사업자 지정 여부, GCRB 수수료와 개인 신청, 사업자등록·세금, AI 음성 서비스의 게임 내 배포 조건, Scream Fest 조건, 2027년 국내 행사 일정.
