# 사용한 오픈소스
- three.js r187 — MIT — https://github.com/mrdoob/three.js (vendor/three.module.js, vendor/three.core.js, THREE-LICENSE.txt)
- Galmuri 갈무리 폰트 — SIL Open Font License 1.1 — https://github.com/quiple/galmuri (vendor/fonts/Galmuri*.woff2, GALMURI-OFL.md)
- Google Fonts(런타임 로드): Nanum Gothic Coding, Nanum Pen Script, Noto Sans KR, Song Myung — SIL OFL 1.1
- three.js 예제 모듈 r187 (GLTFLoader, BufferGeometryUtils, SkeletonUtils) — MIT — https://github.com/mrdoob/three.js/tree/r187/examples/jsm (vendor/jsm/, npm three@0.187.0에서 그대로 복사)
- MakeHuman 1.x 자산: 기본 메시(base.obj), 체형 타깃(targets/macrodetails: asian-male-young·asian-female-young·asian-male-old·universal-male-young-minmuscle-minweight), 기본 골격·가중치(rigs/default.mhskel, default_weights.mhw) — CC0 1.0 — https://github.com/makehumancommunity/makehuman (makehuman/data)
  - 근거: 저장소 LICENSE.md C절 "The assets ... base mesh and proxies, Targets and modifiers ... have been released under CC0 1.0 Universal", 각 파일 머리말 "This asset was explicitly released as CC0 in september 2020", mhskel/mhw의 "license": "CC0"
  - 가공본: vendor/makehuman/figures.glb (체형 4개, 뼈 21개로 줄이고 옷 모양·간략화·UV를 입힘). 만드는 도구: vendor/makehuman/tools/ (이 프로젝트 코드)
- meshoptimizer — MIT — https://github.com/zeux/meshoptimizer (figures.glb를 만들 때 간략화에만 씀. 저장소·게임에는 들어 있지 않음, npm i meshoptimizer)
