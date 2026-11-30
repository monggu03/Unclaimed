// 인수인계 / Unclaimed — 「막차 이후」 길찾기 격자.
// world.navFree(x, z, r)(정적 벽·가구만, 문은 열린 것으로)와 floorAt으로 0.5m 칸 격자를 한 번 만든다.
// 지도는 평면(어떤 (x,z)에도 바닥은 한 층) → 2D 격자로 충분. 이웃 칸 높이 차가 STEP_Y보다 크면 안 이어짐(승강장 가장자리 등).
// 쓰는 곳: 그것의 길찾기(path), 소리가 통로를 따라 퍼지는 거리(pathDist), 수색할 칸 고르기(within).
// THREE를 쓰지 않는 순수 모듈(Node 테스트 가능).

const SQ2 = Math.SQRT2;
const STEP_Y = 0.45;   // 이웃 칸(0.5m) 사이 높이 차 한도: 계단 기울기(0.3/칸)는 넘고, 승강장 턱(1.2m)은 못 넘음

// 작은 이진 힙(우선순위 큐) — f값으로 정렬, 같은 칸이 여러 번 들어가도 됨(꺼낼 때 닫힌 칸은 버림)
class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0], lk = k.pop(), lv = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1; if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

/**
 * @param {{ navFree:(x,z,r)=>boolean, floorAt:(x,z)=>number|null }} world
 * @param {{ x0,x1,z0,z1 }} bounds 격자 범위(월드 m)
 * @param {{ cell?:number, r?:number }} o
 */
export function buildNav(world, bounds, o = {}) {
  const cell = o.cell || 0.5, r = o.r != null ? o.r : 0.3;
  const x0 = bounds.x0, z0 = bounds.z0;
  const nx = Math.ceil((bounds.x1 - bounds.x0) / cell), nz = Math.ceil((bounds.z1 - bounds.z0) / cell);
  const N = nx * nz;
  const free = new Uint8Array(N), Y = new Float32Array(N);
  const freeFn = typeof world.navFree === 'function' ? world.navFree : world.isFree;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell, k = j * nx + i;
    let y = null;
    try { y = world.floorAt(x, z); } catch (e) { y = null; }
    if (typeof y !== 'number' || !isFinite(y)) continue;
    let ok = false;
    try { ok = !!freeFn(x, z, r); } catch (e) { ok = false; }
    if (!ok) continue;
    free[k] = 1; Y[k] = y;
  }
  // 이웃(8방향): 대각선은 두 옆 칸이 다 열려 있을 때만(모서리 깎기 금지)
  const DI = [1, -1, 0, 0, 1, 1, -1, -1], DJ = [0, 0, 1, -1, 1, -1, 1, -1], DC = [1, 1, 1, 1, SQ2, SQ2, SQ2, SQ2];
  const link = (a, b) => free[b] && Math.abs(Y[a] - Y[b]) < STEP_Y;
  function* neighbours(k) {
    const i = k % nx, j = (k - i) / nx;
    for (let d = 0; d < 8; d++) {
      const ii = i + DI[d], jj = j + DJ[d];
      if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
      const b = jj * nx + ii;
      if (!link(k, b)) continue;
      if (d >= 4 && !(link(k, j * nx + ii) && link(k, jj * nx + i))) continue;
      yield [b, DC[d] * cell];
    }
  }
  const idxRaw = (x, z) => {
    const i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell);
    if (i < 0 || j < 0 || i >= nx || j >= nz) return -1;
    return j * nx + i;
  };
  const center = k => { const i = k % nx, j = (k - i) / nx; return { x: x0 + (i + 0.5) * cell, z: z0 + (j + 0.5) * cell, y: Y[k] }; };
  // (x,z)에서 가장 가까운 열린 칸(maxR m 안, 바닥 높이 y가 있으면 그 층 가까운 것 우선)
  function nearest(x, z, maxR = 1.5, y = null) {
    const k0 = idxRaw(x, z);
    if (k0 >= 0 && free[k0] && (y == null || Math.abs(Y[k0] - y) < 1.2)) return k0;
    const R = Math.ceil(maxR / cell), ci = Math.floor((x - x0) / cell), cj = Math.floor((z - z0) / cell);
    let best = -1, bd = Infinity;
    for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
      const i = ci + di, j = cj + dj;
      if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
      const k = j * nx + i; if (!free[k]) continue;
      const c = center(k);
      let d = Math.hypot(c.x - x, c.z - z);
      if (d > maxR) continue;
      if (y != null) d += Math.abs(c.y - y) * 2;
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }
  const h = (a, b) => { const A = center(a), B = center(b); const dx = Math.abs(A.x - B.x), dz = Math.abs(A.z - B.z); return Math.max(dx, dz) + (SQ2 - 1) * Math.min(dx, dz); };
  // A*: a→b 칸 경로. maxCost를 넘으면 null(소리 거리 판정에 씀)
  const gScore = new Float32Array(N), came = new Int32Array(N), stamp = new Uint32Array(N), closed = new Uint32Array(N);
  let run = 0;
  function astar(a, b, maxCost = Infinity) {
    if (a < 0 || b < 0) return null;
    if (a === b) return { cost: 0, cells: [a] };
    run++;
    const open = new Heap();
    stamp[a] = run; gScore[a] = 0; came[a] = -1; open.push(h(a, b), a);
    while (open.size) {
      const k = open.pop();
      if (closed[k] === run) continue;
      closed[k] = run;
      if (k === b) {
        const cells = []; for (let c = b; c !== -1; c = came[c]) cells.push(c);
        return { cost: gScore[b], cells: cells.reverse() };
      }
      const gk = gScore[k];
      for (const [n, c] of neighbours(k)) {
        if (closed[n] === run) continue;
        const ng = gk + c;
        if (ng > maxCost) continue;
        if (stamp[n] !== run || ng < gScore[n]) {
          stamp[n] = run; gScore[n] = ng; came[n] = k;
          const f = ng + h(n, b);
          if (f <= maxCost) open.push(f, n);
        }
      }
    }
    return null;
  }
  // 두 점 사이 직선이 걸을 수 있는 칸만 지나가나(경로 다듬기) — 0.25m 간격 표본, 층이 이어져야 함
  function clear(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / (cell * 0.5)));
    let prev = idxRaw(ax, az); if (prev < 0 || !free[prev]) return false;
    for (let s = 1; s <= n; s++) {
      const t = s / n, k = idxRaw(ax + (bx - ax) * t, az + (bz - az) * t);
      if (k < 0 || !free[k]) return false;
      if (k !== prev) {
        if (Math.abs(Y[k] - Y[prev]) >= STEP_Y) return false;
        // 대각선으로 칸을 건너뛰면 모서리 칸도 열려 있어야
        const pi = prev % nx, pj = (prev - pi) / nx, ki = k % nx, kj = (k - ki) / nx;
        if (pi !== ki && pj !== kj && !(free[pj * nx + ki] && free[kj * nx + pi])) return false;
        prev = k;
      }
    }
    return true;
  }
  // 칸 경로 → 다듬은 점 목록(처음 점 제외, 마지막은 목표 칸 가운데)
  function smooth(cells) {
    const pts = cells.map(center), out = [];
    let i = 0;
    while (i < pts.length - 1) {
      let j = pts.length - 1;
      while (j > i + 1 && !clear(pts[i].x, pts[i].z, pts[j].x, pts[j].z)) j--;
      out.push(pts[j]); i = j;
    }
    return out;
  }
  return {
    cell, nx, nz, x0, z0, free, Y, N,
    idx: idxRaw, center, nearest, neighbours, clear,
    isFree: (x, z) => { const k = idxRaw(x, z); return k >= 0 && !!free[k]; },
    /** 경로: 점 [{x,y,z}] (처음 위치 제외) 또는 null */
    path(ax, az, bx, bz, o2 = {}) {
      const a = nearest(ax, az, o2.snapA || 1.5, o2.ya), b = nearest(bx, bz, o2.snapB || 1.5, o2.yb);
      const r2 = astar(a, b, o2.maxCost);
      if (!r2) return null;
      const pts = smooth(r2.cells);
      return { pts, cost: r2.cost };
    },
    /** 걸어서 가는 거리(m). maxCost 넘거나 못 가면 Infinity */
    pathDist(ax, az, bx, bz, maxCost = Infinity, ya = null, yb = null) {
      const a = nearest(ax, az, 1.5, ya), b = nearest(bx, bz, 1.5, yb);
      if (a < 0 || b < 0) return Infinity;
      const ca = center(a), cb = center(b);
      const extra = Math.hypot(ca.x - ax, ca.z - az) + Math.hypot(cb.x - bx, cb.z - bz);
      const r2 = astar(a, b, maxCost);
      return r2 ? r2.cost + extra * 0.5 : Infinity;
    },
    /** (x,z)에서 경로 거리 maxD 안의 열린 칸들 [{k, d}] (다익스트라) */
    within(x, z, maxD, y = null) {
      const a = nearest(x, z, 1.5, y); if (a < 0) return [];
      run++;
      const out = [], open = new Heap();
      stamp[a] = run; gScore[a] = 0; open.push(0, a);
      while (open.size) {
        const k = open.pop();
        if (closed[k] === run) continue;
        closed[k] = run; out.push({ k, d: gScore[k] });
        for (const [n, c] of neighbours(k)) {
          if (closed[n] === run) continue;
          const ng = gScore[k] + c; if (ng > maxD) continue;
          if (stamp[n] !== run || ng < gScore[n]) { stamp[n] = run; gScore[n] = ng; open.push(ng, n); }
        }
      }
      return out;
    },
    /** a에서 갈 수 있는 칸 수(연결 확인용) */
    reachCount(x, z) { return this.within(x, z, Infinity).length; },
    freeCount() { let n = 0; for (let k = 0; k < N; k++) n += free[k]; return n; },
  };
}
