// 인수인계 / Unclaimed — 「막차 이후」 방탈출판 비트: 검은 화면 카드 → 숙직실에서 깸(escape) → (이기면 end).
// 방·퍼즐 규칙은 rig.js(g.escape) + hunt 장치(g.hunt). docs/ESCAPE.md
import { SCRIPT } from './data.js';

export const BEAT_DEFS = {
  intro: {
    noRadio: true,
    enter(g) {
      g.setControl(false);
      g.ui.hud(false);
      g.fadeBlack(true, 0);
      const s = g.A('escapeStart') || g.A('dormBed') || g.A('playerStart'), f = g.A('escapeLook') || g.A('deskNote');
      const yaw = s && f ? g.yawTo(f.x - s.x, f.z - s.z) : 0;
      if (s) g.setPlayer(s.x, s.z, yaw, -0.1);
    },
    *script(g) {
      const n = (g.hunt.store.runs.length || 0) + 1;
      g.ui.timeCard(n > 1 ? SCRIPT.retryCard(n) : SCRIPT.introCard, n > 1 ? 1500 : 2600);
      yield n > 1 ? 1.7 : 2.9;
      g.audio.ambience(true);
      g.fadeBlack(false, n > 1 ? 700 : 1600);
      g.setControl(true);
      g.next();
    },
  },
  escape: { noRadio: true, enter(g) { g.hunt.begin(); } },
  end: { noRadio: true },
};
export function overInfo() { return { names: [] }; }
