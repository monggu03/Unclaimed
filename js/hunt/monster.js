// 인수인계 / Unclaimed — 「막차 이후」 '그것'의 머리(상태 기계). docs/HUNT.md §3
// 눈이 없다. 소리만 듣는다: 소리 하나 = { x, y, z, r(경로 거리 m), kind, player }.
// '그것'에서 그 자리까지 걸어서 가는 거리(nav.pathDist)가 r 이하면 들린다 — 벽 너머 직선은 안 들림.
//   dormant(시작 전) → roam(배회) → investigate(소리 난 곳) → chase(추격) → search(놓친 근처) → roam
// 화면·소리·문은 모른다: hooks로 부른다. THREE 없이 돌아감(Node 테스트 가능).
//
// hooks = {
//   player() → { x, y, z, hidden: hideSpot|null }      지금 플레이어
//   floorAt(x, z) → number|null
//   doorAhead(pos, to) → door|null                       지금 가는 길(pos→to) 바로 앞(0.9m)에 닫힌 문
//   openDoor(door)                                       쾅 열기(소리·충돌은 rig)
//   sfx(name, { pos, run? })                             그것 자리에서 나는 소리
//   onState(mode, prev, info)                            상태가 바뀔 때(rig: 추격 음악·비명 등)
//   onTouch(cause)                                       닿음('caught'|'pulled') — rig가 죽음을 정함
//   hideSpots() → [{ id, at:{x,z} }]
//   rand() → 0..1                                        (판마다 시드)
// }

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);

export function createMonster({ nav, IT, PL, hooks }) {
  const rand = hooks.rand || Math.random;
  const rr = (a, b) => a + (b - a) * rand();
  const freeCells = [];
  for (let k = 0; k < nav.N; k++) if (nav.free[k]) freeCells.push(k);

  const m = {
    mode: 'dormant', pos: { x: 0, y: 0, z: 0 }, yaw: 0,
    walkPhase: 0, run: false, listen: 0,       // 자세(rig가 모델에 적용)
    items: 0,                                   // 모은 물건 수 → 듣는 거리·속도
    t: 0, modeT: 0, quiet: 0, cool: 0,
    target: null, path: null, pathI: 0, repathT: 0, speed: IT.speed.roam,
    lastHeard: null, lastHeardT: -99, noise: null,
    hold: 0, holdListen: false, door: null, doorT: 0,
    plan: [], breathT: 3, clickT: 1, shriekT: -99,
    stuckT: 0, stuckAt: null, log: [],
  };
  const hearMul = () => Math.pow(IT.perItem.hear, m.items);
  const spdMul = () => Math.pow(IT.perItem.speed, m.items);
  const note = (...a) => { m.log.push([+m.t.toFixed(1), ...a]); if (m.log.length > 200) m.log.shift(); };

  function setMode(mode, info) {
    if (m.mode === mode) return;
    const prev = m.mode; m.mode = mode; m.modeT = 0;
    note('mode', prev, '→', mode);
    try { hooks.onState && hooks.onState(mode, prev, info || {}); } catch (e) { console.error('[it] onState', e); }
  }
  // 목표로 길을 잡음. 못 가면 false
  function goTo(x, z, speed, y = null) {
    const p = nav.path(m.pos.x, m.pos.z, x, z, { ya: m.pos.y, yb: y, maxCost: 400 });
    m.speed = speed;
    if (!p || !p.pts.length) { m.path = null; m.target = null; return false; }
    m.path = p.pts; m.pathI = 0; m.target = { x, z, y }; m.repathT = 0;
    return true;
  }
  const arrived = () => !m.path || m.pathI >= m.path.length;
  const dist2D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

  // ── 배회 목표(감독) ──
  function pickRoam() {
    const pl = hooks.player();
    let lo = IT.roamBand[0], hi = IT.roamBand[1];
    if (m.cool > 0) { lo = 30; hi = 80; }
    else if (m.quiet > IT.quietPush) { lo = 4; hi = 14; }
    let best = null, bestScore = -Infinity;
    for (let n = 0; n < 24; n++) {
      const k = freeCells[Math.floor(rand() * freeCells.length)];
      const c = nav.center(k);
      if (dist2D(c, m.pos) < 4) continue;
      const d = nav.pathDist(pl.x, pl.z, c.x, c.z, hi + 10, pl.y, c.y);
      const inBand = d >= lo && d <= hi;
      const score = (inBand ? 10 : 0) - Math.abs(d - (lo + hi) / 2) * 0.1 + rand();
      if (score > bestScore) { bestScore = score; best = c; }
    }
    if (best && goTo(best.x, best.z, IT.speed.roam * spdMul(), best.y)) { note('roam to', best.x.toFixed(1), best.z.toFixed(1)); return true; }
    return false;
  }
  // ── 수색 계획: 마지막 위치 근처 칸 몇 곳 + 근처 숨는 곳 앞 ──
  function planSearch(at) {
    const cells = nav.within(at.x, at.z, IT.searchRadius, at.y);
    const plan = [];
    const hs = (hooks.hideSpots && hooks.hideSpots()) || [];
    for (const h of hs) {
      const d = nav.pathDist(at.x, at.z, h.at.x, h.at.z, IT.searchRadius + 2, at.y);
      if (d <= IT.searchRadius + 1) plan.push({ x: h.at.x, z: h.at.z, y: null, listen: IT.hideCheck, hide: h.id, d });
    }
    plan.sort((a, b) => a.d - b.d);
    const picks = [];
    for (let n = 0; n < 40 && picks.length < 4; n++) {
      if (!cells.length) break;
      const c = nav.center(cells[Math.floor(rand() * cells.length)].k);
      if (picks.some(p => dist2D(p, c) < 2.2)) continue;
      picks.push({ x: c.x, z: c.z, y: c.y, listen: rr(1.2, 2.4) });
    }
    // 섞기: 숨는 곳 앞(가까운 순) 사이사이에 빈 칸
    const out = [];
    while (plan.length || picks.length) { if (picks.length) out.push(picks.shift()); if (plan.length) out.push(plan.shift()); }
    return out.slice(0, 7);
  }

  // ── 소리 듣기 ──
  function hear(n) {
    if (m.mode === 'dormant') return false;
    const R = n.r * hearMul();
    if (Math.hypot(n.x - m.pos.x, n.z - m.pos.z) > R) return false;
    const d = nav.pathDist(m.pos.x, m.pos.z, n.x, n.z, R, m.pos.y, n.y != null ? n.y : null);
    if (!(d <= R)) return false;
    note('hear', n.kind, d.toFixed(1), '/', R.toFixed(1));
    const pl = hooks.player();
    // 숨은 자리 바로 앞에서 숨소리 → 끌어냄
    if (n.player && n.kind === 'breath' && pl.hidden && Math.hypot(pl.hidden.at.x - m.pos.x, pl.hidden.at.z - m.pos.z) < PL.hideReach) {
      try { hooks.onTouch('pulled'); } catch (e) { console.error(e); }
      return true;
    }
    if (n.player) {
      m.lastHeard = { x: n.x, z: n.z, y: n.y }; m.lastHeardT = m.t; m.lastKind = n.kind;   // 죽음 카드: 무슨 소리를 듣고 왔나
      if (m.mode === 'chase') { chaseTo(m.lastHeard); return true; }
      if (d <= IT.chaseHear * hearMul()) { startChase(); return true; }
    } else if (m.mode === 'chase') {
      // 추격 중 다른 소리: 플레이어 소리가 잠깐 끊겼고 큰 소리면 그쪽으로(유인이 먹힘)
      if (!(m.t - m.lastHeardT > 0.8 && n.r >= 10)) return true;
    }
    if (!n.player) {
      // 계속 나는 소리(셔터 모터)는 할 일이 없을 때만 따라감 — 그래야 유인(캔·방송)이 먹힘
      if (n.continuous && (m.mode === 'investigate' || m.mode === 'search')) return true;
      // 같은 자리에서 또 난 소리: 하던 걸 계속
      if (m.mode === 'investigate' && m.noise && dist2D(m.noise, n) < 2) return true;
      if (m.mode === 'search' && m.noise && dist2D(m.noise, n) < 3) return true;
      // 플레이어 소리를 확인하러 가는 중이면 막 출발했을 땐 다른 소리에 안 넘어감
      if (m.mode === 'investigate' && m.noise && m.noise.player && m.modeT < 4) return true;
    }
    investigate(n);
    return true;
  }
  function investigate(n) {
    m.noise = { x: n.x, z: n.z, y: n.y, player: !!n.player, kind: n.kind };
    m.hold = 0; m.plan = []; m.door = null;
    const fast = n.r >= 25 ? IT.speed.investigate * 1.35 : IT.speed.investigate;   // 큰 소리(방송·셔터)는 서둘러 감
    setMode('investigate', { kind: n.kind });
    if (!goTo(n.x, n.z, fast * spdMul(), n.y)) { note('investigate: no path'); m.hold = rr(...IT.listen); m.holdListen = true; }
    m.quiet = 0;
  }
  function startChase() {
    setMode('chase', { shriek: m.t - m.shriekT > 20 });
    if (m.t - m.shriekT > 20) { m.shriekT = m.t; hooks.sfx('itShriek', { pos: { ...m.pos, y: m.pos.y + 1.7 } }); }
    m.hold = 0; m.plan = []; m.quiet = 0;
    chaseTo(m.lastHeard);
  }
  function chaseTo(p) {
    if (!p) return;
    if (m.target && dist2D(m.target, p) < 0.8 && m.path && m.repathT < 0.6) return;
    goTo(p.x, p.z, IT.speed.chase * spdMul(), p.y);
  }
  function startSearch(at) {
    setMode('search');
    m.plan = planSearch(at || m.pos);
    m.searchLeft = rr(...IT.search);
    m.hold = rr(1.5, 2.5); m.holdListen = true;   // 놓친 자리에서 먼저 귀 기울임
    m.path = null;
  }

  // ── 움직임 ──
  function moveAlong(dt) {
    if (arrived()) return;
    const tgt = m.path[m.pathI];
    // 닫힌 문
    if (m.door) {
      m.doorT -= dt;
      if (m.doorT <= 0) { try { hooks.openDoor(m.door); } catch (e) { console.error(e); } note('door bang'); m.door = null; }
      return;
    }
    const dr = hooks.doorAhead ? hooks.doorAhead(m.pos, tgt) : null;
    if (dr) { m.door = dr; m.doorT = IT.doorPause; m.walking = false; return; }
    const dx = tgt.x - m.pos.x, dz = tgt.z - m.pos.z, d = Math.hypot(dx, dz);
    const st = Math.min(d, m.speed * dt);
    if (d > 1e-4) {
      m.pos.x += dx / d * st; m.pos.z += dz / d * st;
      m.yaw += wrap(yawTo(dx, dz) - m.yaw) * Math.min(1, dt * (m.mode === 'chase' ? 10 : 5));
    }
    const fy = hooks.floorAt(m.pos.x, m.pos.z); if (fy != null) m.pos.y = fy;
    m.walking = st > 0;
    // 걸음: 다리 한 주기(두 걸음) = 모델 보폭(IT.stride), 발이 닿는 순간(주기 0.25·0.75)에 발소리 — 다리와 소리가 맞게
    const cyc = m.mode === 'chase' ? IT.stride.run : IT.stride.walk;
    const ph0 = m.walkPhase;
    m.walkPhase = (m.walkPhase + st / cyc) % 1;
    const crossed = c => (ph0 < c && m.walkPhase >= c) || (m.walkPhase < ph0 && (ph0 < c || m.walkPhase >= c));
    if (st > 0 && (crossed(0.25) || crossed(0.75))) hooks.sfx('itStep', { pos: { ...m.pos }, run: m.mode === 'chase' });
    if (d - st < 0.15) m.pathI++;
  }
  function checkStuck(dt) {
    if (!m.path || arrived() || m.door || m.hold > 0) { m.stuckT = 0; m.stuckAt = null; return; }
    if (!m.stuckAt) { m.stuckAt = { ...m.pos }; m.stuckT = 0; return; }
    m.stuckT += dt;
    if (m.stuckT > 2) {
      if (dist2D(m.stuckAt, m.pos) < 0.3) { note('stuck → repath'); const t = m.target; m.path = null; if (t) goTo(t.x, t.z, m.speed, t.y); }
      m.stuckAt = { ...m.pos }; m.stuckT = 0;
    }
  }

  // ── 매 스텝 ──
  function step(dt) {
    m.t += dt; m.modeT += dt;
    if (m.mode === 'dormant') return;
    if (m.cool > 0) m.cool -= dt;
    if (m.mode === 'roam') m.quiet += dt;
    m.repathT += dt;
    m.run = m.mode === 'chase';
    // 서서 귀 기울이는 중
    if (m.hold > 0) {
      m.hold -= dt; m.walking = false;
      m.listen = Math.min(1, m.listen + dt * (m.holdListen ? 1.2 : 0));
      m.clickT -= dt;
      if (m.holdListen && m.clickT <= 0) { m.clickT = rr(...IT.clickEvery); hooks.sfx('itClick', { pos: { ...m.pos, y: m.pos.y + 1.75 } }); }
      if (m.hold > 0) { touchCheck(); return; }
      m.holdListen = false;
    } else m.listen = Math.max(0, m.listen - dt * 2);
    // 숨소리(배회·수색 중)
    if (m.mode === 'roam' || m.mode === 'search') {
      m.breathT -= dt;
      if (m.breathT <= 0) { m.breathT = rr(...IT.breathEvery); hooks.sfx('itBreath', { pos: { ...m.pos, y: m.pos.y + 1.7 } }); }
    }
    switch (m.mode) {
      case 'roam':
        if (arrived()) {
          if (!m.rested) { m.rested = true; m.hold = rr(1.2, 2.8); m.holdListen = rand() < 0.6; break; }
          m.rested = false;
          if (!pickRoam()) { m.hold = 1; }
        }
        break;
      case 'investigate':
        if (arrived()) {
          if (!m.listened) { m.listened = true; m.hold = rr(...IT.listen); m.holdListen = true; break; }
          m.listened = false;
          startSearch(m.noise);
        }
        break;
      case 'chase': {
        const since = m.t - m.lastHeardT;
        if (since > IT.loseAfter) {
          // 놓침: 마지막으로 들은 곳까지 간 다음 수색
          if (m.lastHeard && dist2D(m.pos, m.lastHeard) > 0.6 && !arrived()) break;
          note('lost');
          m.cool = rr(...IT.coolAfterChase);
          startSearch(m.lastHeard);
          break;
        }
        if (arrived() && m.lastHeard) {
          if (dist2D(m.pos, m.lastHeard) > 0.8) chaseTo(m.lastHeard);   // 아직 길이 없음(깨어난 직후 등)
          else { m.hold = 0.35; m.holdListen = true; }                 // 들은 자리에 왔는데 없음: 잠깐 멈칫
        }
        break;
      }
      case 'search':
        m.searchLeft -= dt;
        if (arrived()) {
          if (m.cur && m.cur.listen && !m.curDone) { m.curDone = true; m.hold = m.cur.listen; m.holdListen = true; break; }
          m.cur = m.plan.shift(); m.curDone = false;
          if (!m.cur || m.searchLeft <= 0) { note('search done'); setMode('roam'); m.cur = null; m.quiet = 0; pickRoam(); break; }
          goTo(m.cur.x, m.cur.z, IT.speed.search * spdMul(), m.cur.y);
        }
        break;
    }
    moveAlong(dt);
    checkStuck(dt);
    touchCheck();
  }
  function touchCheck() {
    if (m.mode === 'dormant') return;
    const pl = hooks.player();
    if (pl.hidden) return;
    if (Math.abs(pl.y - m.pos.y) > 1.2) return;
    if (Math.hypot(pl.x - m.pos.x, pl.z - m.pos.z) < PL.reach) { try { hooks.onTouch('caught'); } catch (e) { console.error(e); } }
  }

  Object.assign(m, {
    hear, step,
    place(x, z, y, yaw = 0) { m.pos.x = x; m.pos.z = z; m.pos.y = y != null ? y : (hooks.floorAt(x, z) || 0); m.yaw = yaw; m.path = null; },
    wake() { if (m.mode !== 'dormant') return; setMode('roam'); m.quiet = 0; m.hold = rr(1.5, 3); m.holdListen = true; },
    // 깨어나 바로 쫓음(방탈출: 실수의 결과): 비명 → pause초 멈칫 → p(보통 플레이어 자리)로. 멈칫하는 동안 들은 소리로 목표가 바뀜
    alert(p, pause = 1.5) {
      m.lastHeard = { x: p.x, z: p.z, y: p.y != null ? p.y : null }; m.lastHeardT = m.t + pause; m.lastKind = 'wake';
      m.path = null; m.plan = []; m.door = null; m.noise = null; m.quiet = 0;
      setMode('chase', { shriek: true, alert: true });
      m.shriekT = m.t; hooks.sfx('itShriek', { pos: { ...m.pos, y: m.pos.y + 1.7 } });
      m.hold = pause; m.holdListen = false;
    },
    sleep() { setMode('dormant'); m.path = null; },
    reset() { Object.assign(m, { mode: 'dormant', t: 0, modeT: 0, quiet: 0, cool: 0, target: null, path: null, pathI: 0, lastHeard: null, lastHeardT: -99, lastKind: null, noise: null, hold: 0, door: null, plan: [], cur: null, items: 0, shriekT: -99, listen: 0, run: false, rested: false, listened: false, log: [] }); },
    goTo,
    info() { return { mode: m.mode, pos: { x: +m.pos.x.toFixed(2), y: +m.pos.y.toFixed(2), z: +m.pos.z.toFixed(2) }, target: m.target, hold: +m.hold.toFixed(2), quiet: +m.quiet.toFixed(1), cool: +m.cool.toFixed(1), items: m.items, door: !!m.door }; },
  });
  return m;
}
