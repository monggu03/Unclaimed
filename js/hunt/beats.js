// 인수인계 / Unclaimed — 「막차 이후」(hunt) 비트. 이 모드는 비트가 거의 없다: 검은 화면 카드 → 한 판(hunt) → (이기면 end).
// 한 판의 규칙은 전부 rig.js(g.hunt). docs/HUNT.md
import { SCRIPT } from './data.js';

export const BEAT_DEFS = {
  // 검은 화면 '솔고개역, 01:12'(두 번째 근무부터 'n번째 근무', 짧게) → 역무실에서 눈을 뜸
  intro: {
    noRadio: true,
    enter(g) {
      g.setControl(false);
      g.ui.hud(false);
      g.fadeBlack(true, 0);
      const s = g.A('playerStart'), f = g.A('deskNote') || g.A('officeMonitor');
      const yaw = s && f ? g.yawTo(f.x - s.x, f.z - s.z) : 0;
      if (s) g.setPlayer(s.x, s.z, yaw, -0.18);
    },
    *script(g) {
      const n = (g.hunt.store.runs.length || 0) + 1;
      g.ui.timeCard(n > 1 ? SCRIPT.retryCard(n) : SCRIPT.introCard, n > 1 ? 1500 : 2600);
      yield n > 1 ? 1.7 : 2.9;
      g.audio.ambience(true);
      g.fadeBlack(false, n > 1 ? 700 : 1400);
      g.setControl(true);
      g.next();
    },
  },
  hunt: { noRadio: true, enter(g) { g.hunt.begin(); } },
  end: { noRadio: true },
};
export function overInfo() { return { names: [] }; }
