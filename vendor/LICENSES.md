# 사용한 오픈소스
- three.js r187 — MIT — https://github.com/mrdoob/three.js (vendor/three.module.js, vendor/three.core.js, THREE-LICENSE.txt). 게임은 esbuild로 최소화한 vendor/three.module.min.js·three.core.min.js를 씀(라이선스 주석 유지)
- Galmuri 갈무리 폰트 — SIL Open Font License 1.1 — https://github.com/quiple/galmuri (vendor/fonts/Galmuri*.woff2, GALMURI-OFL.md). 쓰는 글자만 남긴 서브셋(예약 이름 없음, 이름 유지)
- three.js 예제 모듈 r187 (GLTFLoader, BufferGeometryUtils, SkeletonUtils) — MIT — https://github.com/mrdoob/three.js/tree/r187/examples/jsm (vendor/jsm/, npm three@0.187.0에서 그대로 복사)
- three.js 예제 모듈 r187 Reflector — MIT — https://github.com/mrdoob/three.js/blob/r187/examples/jsm/objects/Reflector.js (vendor/jsm/objects/Reflector.js, npm three@0.187.0에서 그대로 복사). 게임은 import하지 않고 js/render.js 거울 패스가 그 계산(가상 카메라·비스듬한 근평면)을 옮겨 씀
- MakeHuman 1.x 자산: 기본 메시(base.obj), 체형 타깃(targets/macrodetails: asian-male-young·asian-female-young·asian-male-old·universal-male-young-minmuscle-minweight), 기본 골격·가중치(rigs/default.mhskel, default_weights.mhw) — CC0 1.0 — https://github.com/makehumancommunity/makehuman (makehuman/data)
  - 근거: 저장소 LICENSE.md C절 "The assets ... base mesh and proxies, Targets and modifiers ... have been released under CC0 1.0 Universal", 각 파일 머리말 "This asset was explicitly released as CC0 in september 2020", mhskel/mhw의 "license": "CC0"
  - 가공본: vendor/makehuman/figures.glb (체형 4개, 뼈 21개로 줄이고 옷 모양·간략화·UV를 입힘). 만드는 도구: vendor/makehuman/tools/ (이 프로젝트 코드)
- meshoptimizer — MIT — https://github.com/zeux/meshoptimizer (figures.glb를 만들 때 간략화에만 씀. 저장소·게임에는 들어 있지 않음, npm i meshoptimizer)
- Song Myung — SIL Open Font License 1.1 — https://github.com/google/fonts/tree/main/ofl/songmyung (vendor/fonts/SongMyung-sub.woff2, OFL-songmyung.txt). 쓰는 글자만 남긴 서브셋
- Noto Sans KR — SIL Open Font License 1.1 — https://github.com/google/fonts/tree/main/ofl/notosanskr (vendor/fonts/NotoSansKR-sub.woff2, OFL-notosanskr.txt). 쓰는 글자만 남긴 서브셋
- Nanum Pen Script — SIL Open Font License 1.1 — https://github.com/google/fonts/tree/main/ofl/nanumpenscript. 예약 이름 때문에 서브셋 판은 "Solgogae Pen"으로 이름을 바꿈 (vendor/fonts/SolgogaePen.woff2, OFL-nanumpenscript.txt)
- Nanum Gothic Coding — SIL Open Font License 1.1 — https://github.com/google/fonts/tree/main/ofl/nanumgothiccoding. 예약 이름 때문에 서브셋 판은 "Solgogae Type"으로 이름을 바꿈 (vendor/fonts/SolgogaeType.woff2, OFL-nanumgothiccoding.txt)

글꼴 서브셋은 `tools/subset_fonts.py`로 만든다(README '글꼴 다시 만들기'). 런타임에 외부 네트워크로 받는 것은 없다.
