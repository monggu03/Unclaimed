// 「막차 이후」 길찾기 격자 단위 테스트(Node): node tests/hunt_nav.mjs
import { buildNav } from '../js/hunt/nav.js';
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
// 가짜 세상: 20×10 방 둘(위층 y0 x0-10, 아래층 y-3 x10-20 사이 경사), 가운데 벽(x=5, z 0..8 막힘 → z 8..10 통로)
const world = {
  floorAt(x, z) {
    if (x < 0 || x > 20 || z < 0 || z > 10) return null;
    if (x < 10) return 0;
    if (x < 13) return -(x - 10);          // 경사(1m/m → 0.5칸당 0.5: 너무 가파름) — 아래서 따로
    return -3;
  },
  navFree(x, z, r) { if (Math.abs(x - 5) < 0.2 + r && z < 8) return false; return true; },
};
// 경사가 가파른 세상(1m/m)은 끊겨야 함
let nav = buildNav(world, { x0: 0, x1: 20, z0: 0, z1: 10 });
ok(nav.freeCount() > 500, 'free cells ' + nav.freeCount());
let p = nav.path(2, 2, 8, 2);
ok(p && p.pts.length >= 2, 'path around wall: ' + (p && p.pts.map(q => `${q.x.toFixed(1)},${q.z.toFixed(1)}`).join(' ')));
ok(p && p.cost > 14, 'wall detour cost ' + (p && p.cost.toFixed(1)));
ok(nav.pathDist(2, 2, 15, 5) === Infinity, 'steep slope blocks');
// 완만한 경사(0.3m/m)
const w2 = { ...world, floorAt(x, z) { if (x < 0 || x > 20 || z < 0 || z > 10) return null; if (x < 10) return 0; if (x < 20) return -(x - 10) * 0.3; return -3; } };
nav = buildNav(w2, { x0: 0, x1: 20, z0: 0, z1: 10 });
const d = nav.pathDist(2, 9, 18, 9);
ok(isFinite(d) && d > 15 && d < 18, 'gentle slope path ' + d.toFixed(2));
ok(nav.pathDist(2, 2, 8, 2, 8) === Infinity, 'maxCost cut');
const w = nav.within(2, 2, 3);
ok(w.length > 20 && w.every(c => c.d <= 3), 'within 3m: ' + w.length);
const t0 = performance.now(); for (let i = 0; i < 200; i++) nav.pathDist(1, 1, 19, 9, 40); const dt = performance.now() - t0;
ok(dt < 400, `200 pathDist in ${dt.toFixed(0)}ms`);
console.log(fails ? `${fails} FAIL` : 'ALL OK'); process.exit(fails ? 1 : 0);
