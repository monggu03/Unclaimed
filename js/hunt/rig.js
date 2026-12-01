// 인수인계 / Unclaimed — 「막차 이후」(hunt) 장 장치. docs/HUNT.md
// game.js가 chapter.rig(g, K)로 부른다. 여기서 한 판의 규칙을 다 굴린다:
//   플레이어 소리(발소리·숨·헐떡임) → '그것'의 귀(monster.js) / 숨기·숨 참기 / 물건·제어반·셔터 / 던지기 / 무전기 / 방송 / CCTV /
//   지난 장면 사건(노크·이름 부르기·CCTV 응시·형광등) / 죽음(근무일지) / 이김.
// 판마다 새 시드(물건 자리). 찾은 수칙 조각·읽은 메모·근무일지는 localStorage에 남음(죽어도).
// 다른 모듈의 새 함수(ui.items·hideView·huntOver…, audio.heart·chase…, props.makeItem, world.hideSpots…)는 있을 때만 부른다.
import { buildNav } from './nav.js';
import { createMonster } from './monster.js';
import * as Props from '../props.js';
import { bindingOf, keyLabel } from '../input.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const P3 = p => p == null ? null : Array.isArray(p) ? { x: p[0], y: p[1], z: p[2] } : p;
const ROOMS = new Set(['office', 'dorm', 'machine', 'lounge', 'storage', 'binteoOffice', 'restroom']);   // 노크가 나는 방
const SPEAKER_LABEL = { concourse: '대합실', platform: '승강장', tunnel: '터널', binteo: '빈터역' };

// opts(방탈출판 escape가 이 장치 위에 방·퍼즐을 얹을 때): 다 빠지면 hunt 그대로
//   autoWake(false면 시간이 지나도 안 깸) · events(false면 노크·이름 부르기 없음) · radio(false면 무전기 없음) · items(false면 물건 메모 없음)
//   spawn(core)(판 시작 때 물건을 놓는 일을 대신함) · interact(id)/label(id)(먼저 받음 — interact가 참이면 끝, label이 undefined가 아니면 그 값)
//   step(dt) · onState(mode, prev) · onBegin() · onReset() · why(cause, 기본 사인) · roomName() · exitZone() · onWin(info)
//   core는 g.hunt.core(아래 api)로 받음
export function rig(g, K, opts = {}) {
  const O = { autoWake: true, events: true, radio: true, items: true, clock: true, ...opts };   // clock: false면 오른쪽 위 시계를 안 띄움
  const { THREE, world, audio, ui, renderer, player, state, input } = g;
  const D = g.data, NOISE = D.NOISE, PL = D.PLAYER_H, IT = D.IT;
  const has = (o, k) => !!o && typeof o[k] === 'function';
  const uiCall = (k, ...a) => { if (has(ui, k)) { try { return ui[k](...a); } catch (e) { console.error('[hunt] ui.' + k, e); } } return undefined; };
  const sfx = (n, o) => (has(audio, 'has') && !audio.has(n) ? null : audio.play(n, o));
  const layer = (k, v) => { if (has(audio, k)) { try { audio[k](v); } catch (e) { console.error('[hunt] audio.' + k, e); } } };
  const V3 = p => { p = P3(p); return new THREE.Vector3(p.x, p.y != null ? p.y : (world.floorAt(p.x, p.z) || 0), p.z); };
  const floorAt = (x, z) => { try { const y = world.floorAt(x, z); return typeof y === 'number' ? y : null; } catch (e) { return null; } };
  const regionOf = (x, z) => (has(world, 'regionOf') ? world.regionOf(x, z) : null);
  const log = (...a) => g.log('[hunt]', ...a);

  // ── 저장(죽어도 남는 것) ──
  const STORE = D.PROGRESS_KEY || 'unclaimed.hunt';
  const store = (() => { try { const o = JSON.parse(localStorage.getItem(STORE) || 'null'); if (o && typeof o === 'object') return { scraps: [], notes: [], runs: [], deaths: 0, wins: 0, ...o }; } catch (e) { /* */ } return { scraps: [], notes: [], runs: [], deaths: 0, wins: 0 }; })();
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(store)); } catch (e) { /* */ } };

  // ── 길찾기 격자(지도 한 번) ──
  const bounds = world.navBounds || D.NAV_BOUNDS || { x0: -14, x1: 234, z0: -2, z1: 42 };
  let nav;
  try { nav = buildNav(world, bounds); log('nav', nav.freeCount(), 'cells'); } catch (e) { console.error('[hunt] nav', e); nav = buildNav({ floorAt: () => 0, navFree: () => true }, { x0: 0, x1: 2, z0: 0, z1: 2 }); }

  // ── 판 상태 ──
  let rng = Math.random;
  const R = {};   // 지금 판
  const rr = (a, b) => a + (b - a) * rng();
  const pick = arr => arr[Math.floor(rng() * arr.length)];
  const shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };

  // ── 문 ──
  function doorList() {
    const out = [];
    const ds = world.doors || {};
    for (const id of Object.keys(ds)) out.push([id, ds[id]]);
    if (world.officeDoor && !out.some(([, d]) => d === world.officeDoor)) out.push(['officeDoor', world.officeDoor]);
    return out;
  }
  const doorPosCache = new Map();
  function doorPos(d) {
    if (d.pos) return P3(d.pos);
    let p = doorPosCache.get(d);
    if (!p && d.mesh) { const b = new THREE.Box3().setFromObject(d.mesh), c = new THREE.Vector3(); b.getCenter(c); p = { x: c.x, z: c.z }; doorPosCache.set(d, p); }
    return p || { x: 0, z: 0 };
  }
  const doorById = id => (world.doors && world.doors[id]) || (id === 'officeDoor' ? world.officeDoor : null);

  // ── 그것 ──
  const fig = K.makeFigure('it');
  fig.visible = false;
  g.scene.add(fig);
  const headOf = () => ({ x: mon.pos.x, y: mon.pos.y + (fig.userData.headY || 1.75), z: mon.pos.z });
  const mon = createMonster({
    nav, IT, PL,
    hooks: {
      player: () => ({ x: player.pos.x, y: player.pos.y, z: player.pos.z, hidden: R.hidden ? { id: R.hidden.id, at: P3(R.hidden.at) } : null }),
      floorAt, rand: () => rng(),
      doorAhead(p, to) {
        for (const [, d] of doorList()) {
          if (!has(d, 'isOpen') || d.isOpen()) continue;
          const c = doorPos(d), dx = c.x - p.x, dz = c.z - p.z;
          if (Math.hypot(dx, dz) > 0.95) continue;
          if ((to.x - p.x) * dx + (to.z - p.z) * dz <= 0) continue;
          return d;
        }
        return null;
      },
      openDoor(d) {
        try { d.open(true); } catch (e) { try { d.open(); } catch (e2) { /* */ } }
        const c = doorPos(d);
        sfx('itBang', { pos: V3({ x: c.x, y: mon.pos.y + 1.1, z: c.z }) });
        if (R.knock && R.knock.door === d) R.knock = null;
      },
      sfx: (n, o) => sfx(n, { ...o, pos: o.pos ? V3(o.pos) : undefined }),
      onState(mode, prev) {
        log('it', prev, '→', mode);
        if (mode === 'chase') { R.chases++; R.lastChaseT = state.playT; }
        if (O.onState) { try { O.onState(mode, prev); } catch (e) { console.error('[hunt] opts.onState', e); } }
      },
      onTouch: cause => die(cause),
      hideSpots: () => world.hideSpots || [],
    },
  });

  // ── 소리 사건 ──
  function noise(pos, r, kind, o = {}) {
    if (!R.on || !(r > 0)) return false;
    const p = P3(pos);
    if (O.onNoise) { try { O.onNoise(p, r, kind, o); } catch (e) { console.error('[hunt] opts.onNoise', e); } }
    const heard = mon.hear({ x: p.x, y: p.y != null ? p.y : floorAt(p.x, p.z), z: p.z, r, kind, player: !!o.player, continuous: !!o.continuous });
    if (g.verbose) log('noise', kind, r, heard);
    R.noises.push({ t: +state.playT.toFixed(2), kind, r, heard });
    if (R.noises.length > 60) R.noises.shift();
    return heard;
  }
  const playerNoisePos = () => (R.hidden ? P3(R.hidden.eye) || P3(R.hidden.at) : { x: player.pos.x, y: player.pos.y, z: player.pos.z });

  // ── 물건·잡을 것 ──
  const root = world.root || g.scene;
  function addThing(id, obj, label) {
    obj.userData.interact = { id, label };
    obj.traverse(o => { if (o !== obj && o.userData) o.userData.interact = undefined; });
    root.add(obj);
    if (world.interactables) world.interactables.set(id, obj);
    R.things.set(id, obj);
    return obj;
  }
  function dropThing(id) {
    const o = R.things.get(id); if (!o) return;
    o.visible = false;
    if (o.parent) o.parent.remove(o);
    if (world.interactables && world.interactables.get(id) === o) world.interactables.delete(id);
    R.things.delete(id);
    try { o.userData.dispose && o.userData.dispose(); } catch (e) { /* */ }
  }
  function makeItem(kind) {
    let o = null;
    if (has(Props, 'makeItem')) { try { o = Props.makeItem(kind); } catch (e) { console.error('[hunt] makeItem', kind, e); } }
    if (!o) {
      const col = { fuse: 0xb03020, key: 0xc8a040, card: 0x3070c0, can: 0x909090, bottle: 0x2f7a3a, note: 0xd8d0b8, scrap: 0xc8b878 }[kind] || 0x888888;
      o = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.08), new THREE.MeshPhongMaterial({ color: col, emissive: col, emissiveIntensity: 0.15 }));
      o.geometry.translate(0, 0.025, 0);
      o.userData.dispose = () => { o.geometry.dispose(); o.material.dispose(); };
    }
    o.userData.kind = kind;
    return o;
  }
  function placeAt(obj, pos) { const p = V3(pos); obj.position.copy(p); obj.rotation.y = rng() * Math.PI * 2; obj.updateMatrixWorld(true); return obj; }

  function spawnRun() {
    if (O.spawn) { O.spawn(core); return; }
    const spots = shuffle((world.itemSpots || []).slice());
    const kinds = shuffle(D.ITEM_KINDS.slice());
    const usedRegion = new Set(), usedSpot = new Set();
    const take = pred => { const s = spots.find(s => !usedSpot.has(s) && !usedRegion.has(s.region) && pred(s)); if (s) { usedSpot.add(s); usedRegion.add(s.region); } return s; };
    const want = [s => s.far, s => s.b2 && !s.far, s => !s.far];
    R.items = {};
    kinds.forEach((k, i) => {
      const s = take(want[i]) || take(() => true) || spots.find(s => !usedSpot.has(s));
      if (!s) return;
      usedSpot.add(s);
      R.items[k] = { spot: s, region: s.region };
      addThing('item:' + k, placeAt(makeItem(k), s.pos), D.ITEMS[k].prompt);
    });
    // 던질 것
    const ts = shuffle((world.throwSpots || []).slice());
    const n = Math.min(ts.length, Math.round(rr(D.THROW_COUNT[0], D.THROW_COUNT[1])));
    for (let i = 0; i < n; i++) {
      const kind = rng() < 0.7 ? 'can' : 'bottle';
      addThing('throw:' + i, placeAt(makeItem(kind), ts[i].pos), D.THROWN[kind].label + ' 줍기').userData.throwKind = kind;
    }
    R.throwN = n;
    // 수칙 조각: 아직 못 찾은 것 중 몇 장(첫 장은 책상)
    const unfound = D.RULEBOOK.lines.map(l => l.n).filter(n2 => !store.scraps.includes(n2));
    const sspots = (world.scrapSpots || []).slice();
    const desk = sspots.find(s => s.id === 'desk');
    const rest = shuffle(sspots.filter(s => s !== desk));
    let placed = 0;
    for (const n2 of unfound) {
      let s = null;
      if (n2 === D.SCRAP_FIRST && desk) s = desk;
      else if (placed < 2 && rest.length) { s = rest.shift(); placed++; }
      if (!s) continue;
      addThing('scrap:' + n2, placeAt(makeItem('scrap'), s.pos), '수칙 조각 줍기');
    }
    // 이야기 메모(고정 자리)
    (world.noteSpots || []).forEach((s, i) => { if (D.NOTES[i]) addThing('note:' + i, placeAt(makeItem('note'), s.pos), '읽기'); });
    log('items', Object.fromEntries(Object.entries(R.items).map(([k, v]) => [k, v.spot.id])));
  }

  // ── 상태 표시 ──
  const itemState = () => ({ fuse: R.got.has('fuse'), key: R.got.has('key'), card: R.got.has('card'), put: [...R.put] });
  const showItems = () => uiCall('items', itemState());
  function showHand() {
    if (!R.hand) { uiCall('hand', null); return; }
    uiCall('hand', R.hand);
  }

  // ── 숨기 ──
  function hideEnter(spot) {
    if (R.hidden) return;
    const loud = spot.kind === 'locker' || spot.kind === 'stall';
    if (loud) { sfx(spot.kind === 'stall' ? 'stall' : 'lockerOpen', { pos: V3(spot.at) }); noise(spot.at, NOISE.locker, 'locker'); }
    R.hidden = spot;
    R.prevPos = { x: player.pos.x, z: player.pos.z, yaw: player.yaw, crouch: player.crouch };
    const eye = P3(spot.eye) || { ...P3(spot.at), y: (floorAt(spot.at.x, spot.at.z) || 0) + 1.5 };
    g.setPlayer(eye.x, eye.z, spot.yaw != null ? spot.yaw : player.yaw, 0);
    R.hideEye = eye.y - player.pos.y;
    player.eye = R.hideEye;
    player.crouch = false;
    if (has(spot, 'setOpen')) g.run(function* () { for (let t = 0; t <= 0.4; t += g.dt) { spot.setOpen(Math.sin(Math.PI * t / 0.4) * 0.8); yield; } spot.setOpen(0); }, 'persist');
    // 숨으면 손전등을 끔(틈으로 새는 빛에 눈이 부시지 않게, 어둠 속 기다림). 나올 때 원래대로 — F로 다시 켤 수는 있음
    R.lightBefore = state.flashlight;
    if (state.flashlight) g.setFlashlight(false);
    uiCall('hideView', spot.kind);
    ui.prompt(null);
    log('hide', spot.id);
  }
  function hideExit() {
    const spot = R.hidden; if (!spot) return;
    const loud = spot.kind === 'locker' || spot.kind === 'stall';
    if (loud) { sfx(spot.kind === 'stall' ? 'stall' : 'lockerClose', { pos: V3(spot.at), open: spot.kind === 'stall' }); noise(spot.at, NOISE.locker, 'locker'); }
    R.hidden = null; R.hideEye = null;
    const out = P3(spot.out) || P3(spot.at);
    g.setPlayer(out.x, out.z, null, null);
    if (has(spot, 'setOpen')) g.run(function* () { for (let t = 0; t <= 0.4; t += g.dt) { spot.setOpen(Math.sin(Math.PI * t / 0.4) * 0.8); yield; } spot.setOpen(0); }, 'persist');
    uiCall('hideView', null);
    if (R.lightBefore && !state.flashlight) g.setFlashlight(true);
    log('unhide', spot.id);
  }

  // ── 던지기 ──
  function doThrow() {
    if (!R.hand || R.hidden || state.cctv != null) return false;
    const kind = R.hand; R.hand = null; showHand();
    const cam = renderer.camera, o = new THREE.Vector3(), d = new THREE.Vector3();
    cam.getWorldPosition(o); cam.getWorldDirection(d);
    const obj = makeItem(kind);
    obj.position.copy(o).addScaledVector(d, 0.35);
    root.add(obj);
    const v = d.clone().multiplyScalar(PL.throwSpeed); v.y += PL.throwUp * 0.5;
    R.flying.push({ obj, v, kind, t: 0, last: obj.position.clone() });
    sfx('throwWhoosh', { pos: obj.position.clone() });
    return true;
  }
  function stepFlying(dt) {
    for (let i = R.flying.length - 1; i >= 0; i--) {
      const f = R.flying[i], p = f.obj.position;
      f.t += dt; f.v.y -= 9.8 * dt;
      const nx = p.x + f.v.x * dt, nz = p.z + f.v.z * dt, ny = p.y + f.v.y * dt;
      // 벽에 맞으면 튕김(옆 속도를 반대로, 약하게)
      if (!world.isFree(nx, nz, 0.04) && floorAt(p.x, p.z) != null) { f.v.x *= -0.35; f.v.z *= -0.35; if (!f.bonk) { f.bonk = true; sfx(f.kind === 'bottle' ? 'bottleBreak' : 'canLand', { pos: p.clone() }); if (f.kind === 'bottle') { land(f, p.clone()); R.flying.splice(i, 1); continue; } noise(p, NOISE[f.kind] * 0.7, f.kind); } }
      else { p.x = nx; p.z = nz; }
      p.y = ny;
      f.obj.rotation.x += dt * 9; f.obj.rotation.z += dt * 6;
      const fy = floorAt(p.x, p.z);
      if (fy != null) f.last.set(p.x, fy, p.z);
      if ((fy != null && p.y <= fy) || f.t > 3 || p.y < -12) {
        const at = fy != null ? new THREE.Vector3(p.x, fy, p.z) : f.last.clone();
        land(f, at); R.flying.splice(i, 1);
      }
    }
  }
  function land(f, at) {
    const def = D.THROWN[f.kind];
    sfx(def.sfx, { pos: at.clone().setY(at.y + 0.1) });
    noise(at, NOISE[def.noise], f.kind);
    root.remove(f.obj);
    if (f.kind === 'can') {   // 캔은 다시 주울 수 있음
      f.obj.rotation.set(Math.PI / 2, rng() * 6, 0); f.obj.position.copy(at).setY(at.y + 0.04);
      addThing('throw:' + (R.throwN++), f.obj, D.THROWN.can.label + ' 줍기').userData.throwKind = 'can';
    } else { try { f.obj.userData.dispose && f.obj.userData.dispose(); } catch (e) { /* */ } }
    log('land', f.kind, +at.x.toFixed(1), +at.z.toFixed(1));
  }

  // ── 제어반·셔터 ──
  const missing = () => D.ITEM_KINDS.filter(k => !R.got.has(k) && !R.put.has(k));
  function panelLabel() {
    if (R.shutter.f > 0) return null;
    const toPut = [...R.got].filter(k => !R.put.has(k));
    if (toPut.length) return D.SCRIPT.panelPut;
    if (R.put.size === D.ITEM_KINDS.length) return D.SCRIPT.panelReady;
    return D.SCRIPT.panelNeed(missing().map(k => D.ITEMS[k].label).join('·'));
  }
  function usePanel() {
    if (R.shutter.f > 0 || R.panelBusy) return;
    const toPut = [...R.got].filter(k => !R.put.has(k));
    const pos = world.exitPanel && world.exitPanel.pos ? P3(world.exitPanel.pos) : P3(g.A('exitPanel')) || playerNoisePos();
    if (toPut.length) {
      R.panelBusy = true;
      g.run(function* () {
        for (const k of toPut) {
          sfx(k === 'fuse' ? 'fuseIn' : k === 'key' ? 'keyTurn' : 'cardBeep', { pos: V3(pos) });
          noise(pos, NOISE.panel, 'panel');
          R.put.add(k);
          try { world.exitPanel && world.exitPanel.setSlot && world.exitPanel.setSlot(k, true); } catch (e) { /* */ }
          showItems();
          yield 0.7;
        }
        if (R.put.size === D.ITEM_KINDS.length) { try { world.exitPanel.setLamp && world.exitPanel.setLamp(true); } catch (e) { /* */ } }
        R.panelBusy = false;
      }, 'persist');
      return;
    }
    if (R.put.size === D.ITEM_KINDS.length) startShutter(pos);
  }
  function startShutter(pos) {
    R.shutter = { f: 0.001, pulse: 0, pos, motor: null, passSaid: false };
    R.shutter.motor = sfx('shutterMotor', { pos: V3(pos), dur: D.SHUTTER.sec + 0.5 });
    try { world.shutter && world.shutter.beacon && world.shutter.beacon(true); } catch (e) { /* */ }
    g.caption(D.SCRIPT.shutterGo, 3000);
    log('shutter start');
  }
  function stepShutter(dt) {
    const S = R.shutter; if (!(S.f > 0) || S.f >= 1) return;
    S.f = Math.min(1, S.f + dt / D.SHUTTER.sec);
    try { world.shutter && world.shutter.set && world.shutter.set(S.f); } catch (e) { /* */ }
    S.pulse -= dt;
    if (S.pulse <= 0) { S.pulse = D.SHUTTER.motorEvery; noise(S.pos, NOISE.motor, 'motor', { continuous: true }); }
    if (S.f >= D.SHUTTER.passAt && !S.passSaid) { S.passSaid = true; g.caption(D.SCRIPT.shutterPass, 3000); }
    if (S.f >= 1) { sfx('shutterStop', { pos: V3(S.pos) }); log('shutter open'); }
  }
  function motorStop() { const m = R.shutter && R.shutter.motor; if (m && typeof m.stop === 'function') { try { m.stop(); } catch (e) { /* */ } } }

  // ── 무전기 ──
  function setRadio(on, quiet) {
    R.radioOn = !!on;
    ui.radio(R.radioOn ? 'idle' : 'hidden');
    if (!quiet) { sfx('switch', { volume: 0.3 }); ui.toast(R.radioOn ? D.SCRIPT.radioOn : D.SCRIPT.radioOff, 1400); }
  }
  function stepRadio(dt) {
    if (!O.radio || !R.radioOn || R.radioBusy) return;
    R.crackleT -= dt; R.hintT -= dt;
    if (R.crackleT <= 0) {
      R.crackleT = rr(...D.RADIO.crackle);
      sfx('radioCrackle', {}); ui.radio('rx');
      g.run(function* () { yield 0.9; if (R.radioOn) ui.radio('idle'); }, 'persist');
      noise(playerNoisePos(), NOISE.radio, 'radio', { player: true });
      return;
    }
    if (R.hintT <= 0) {
      R.hintT = rr(...D.RADIO.hint);
      const left = D.ITEM_KINDS.filter(k => !R.got.has(k) && !R.put.has(k) && R.items[k]);
      if (!left.length || !mon.mode || mon.mode === 'dormant') return;
      const k = pick(left), fake = rng() < D.RADIO.fake;
      const place = D.PLACE[fake ? regionOf(mon.pos.x, mon.pos.z) : R.items[k].region] || '승강장';
      const tpl = pick(fake ? D.SCRIPT.radioFake : D.SCRIPT.radioReal);
      const t = tpl.replace('{item}', D.ITEMS[k].label).replace('{place}', place);
      R.radioBusy = true;
      g.run(function* () {
        sfx('radioIn'); ui.radio('rx');
        noise(playerNoisePos(), NOISE.radio, 'radio', { player: true });
        yield g.say({ s: 'control', src: 'radio', t }, fake ? { fake: true } : {});
        if (R.radioOn) ui.radio('idle');
        sfx('radioOut', { volume: 0.6 });
        R.radioBusy = false;
      }, 'persist');
      log('radio hint', k, fake ? 'fake' : 'real', place);
    }
  }

  // ── 방송 ──
  function paOpen() {
    if (R.paUses <= 0) { ui.toast(D.SCRIPT.paNone, 1800); return; }
    if (state.playT < R.paReady) { ui.toast(D.SCRIPT.paCool, 1600); return; }
    const sp = world.speakers || {};
    const choices = Object.keys(sp).map(id => ({ id, label: SPEAKER_LABEL[id] || id }));
    if (!choices.length) return;
    R.paChoices = choices;
    R.paIsOpen = true;
    sfx('switch', { volume: 0.3 });
    if (has(ui, 'pa')) uiCall('pa', { open: true, choices, onPick: id => paPick(id) });
    else paPick(choices[0].id);
  }
  function paClose() { if (!R.paIsOpen) return; R.paIsOpen = false; uiCall('pa', { open: false }); }
  function paPick(id) {
    if (!R.paIsOpen) return;
    paClose();
    const p = world.speakers && world.speakers[id]; if (!p) return;
    R.paUses--; R.paReady = state.playT + D.PA.cool;
    sfx('paChime', { pos: V3(p) });
    noise(p, NOISE.pa, 'pa');
    log('pa', id, R.paUses);
  }

  // ── 메모·수칙 조각 ──
  function readNote(i) {
    const n = D.NOTES[i]; if (!n) return;
    R.noteOpen = i; R.noteAt = { x: player.pos.x, z: player.pos.z };
    sfx('paper');
    uiCall('note', { title: n.title, body: n.body, font: n.font });
    if (!store.notes.includes(i)) { store.notes.push(i); save(); }
  }
  function closeNote() { if (R.noteOpen == null) return; R.noteOpen = null; uiCall('note', null); sfx('paper', { volume: 0.6 }); }
  function takeScrap(n) {
    dropThing('scrap:' + n);
    sfx('paper'); noise(playerNoisePos(), NOISE.pickup, 'pickup', { player: true });
    if (!store.scraps.includes(n)) { store.scraps.push(n); save(); }
    const line = D.RULEBOOK.lines.find(l => l.n === n);
    if (line) g.caption(`수칙 ${n}. ${line.text}`, 4200);
    g.refreshClipboard();
  }

  // ── 죽음·이김 ──
  const clockNow = () => { const s = Math.floor(state.playT), m0 = D.START_CLOCK[0] * 60 + D.START_CLOCK[1] + Math.floor(s / 60); return `${String(Math.floor(m0 / 60) % 24).padStart(2, '0')}:${String(m0 % 60).padStart(2, '0')}`; };
  const clockSec = () => `${clockNow()}:${String(Math.floor(state.playT) % 60).padStart(2, '0')}`;
  const gotCount = () => new Set([...R.got, ...R.put]).size;
  function quietAll() {
    if (state.cctv != null) K.exitCctv();
    g.closeClip(); closeNote(); paClose();
    if (R.hidden) uiCall('hideView', null);
    ui.prompt(null); ui.objective(null); uiCall('items', null); uiCall('hand', null); uiCall('breath', null); uiCall('stamina', null);
    layer('chase', 0); layer('heart', 0);
    motorStop();
  }
  function die(cause) {
    if (R.dead || !R.on || state.mode !== 'play') return;
    if (cause === 'caught' && R.knock && R.knock.opened) cause = 'door';
    // 사인: 마지막으로 들은 내 소리(20초 안)
    let why = D.CAUSE[cause] || cause;
    if (cause === 'caught' && mon.lastKind && mon.t - mon.lastHeardT < 20 && D.HEARD[mon.lastKind]) why = D.HEARD[mon.lastKind];
    if (R.shutter.f > 0 && cause !== 'door') why = '셔터 앞에서 — ' + why;
    if (O.why) { try { const w = O.why(cause, why); if (w) why = w; } catch (e) { console.error(e); } }
    R.why = why;
    R.dead = true; R.on = false;
    state.mode = 'dying';
    quietAll();
    ui.subtitle(null, {});
    mon.sleep();
    log('die', cause);
    const hidden = R.hidden;
    g.run(function* () {
      // 바로 앞에 선다(숨은 곳이면 문틈 앞)
      const cam = renderer.camera, cp = new THREE.Vector3(); cam.getWorldPosition(cp);
      let dx = mon.pos.x - player.pos.x, dz = mon.pos.z - player.pos.z; let dl = Math.hypot(dx, dz);
      if (dl < 0.05 || hidden) { dx = -Math.sin(player.yaw); dz = -Math.cos(player.yaw); dl = 1; }
      dx /= dl; dz /= dl;
      const at = { x: player.pos.x + dx * 0.62, z: player.pos.z + dz * 0.62 };
      fig.position.set(at.x, player.pos.y, at.z);
      fig.rotation.y = yawTo(player.pos.x - at.x, player.pos.z - at.z);
      fig.visible = true;
      try { const u = fig.userData; u.setWalk && u.setWalk(null); u.setRun && u.setRun(0, 0); u.setListen && u.setListen(0.35); u.setSheen && u.setSheen(true); } catch (e) { /* */ }   // 바로 앞: 젖은 듯 아주 어두운 살갗(매끈한 얼굴이 겨우 읽힘)
      fig.updateMatrixWorld(true);
      K.setDyingDark(true);
      g.setFlashlight(true, true);
      sfx('kill');
      const hy = player.pos.y + (fig.userData.headY || 1.75) - 0.05, ey = player.pos.y + player.eye;
      yield* K.turnTo(yawTo(dx, dz), Math.atan2(hy - ey, 0.62), 0.14);
      K.scareHit(0.12);
      yield 0.55;
      yield* K.collapseOut(1.0);
      renderer.fx.fade = 0;
      yield 0.5;
      over(cause);
    }, 'persist');
  }
  function over(cause) {
    state.mode = 'over';
    input.unlock();
    store.deaths++;
    store.runs.push({ name: '김지우', from: R.clock0, to: clockNow(), got: O.gotList ? O.gotList() : [...new Set([...R.got, ...R.put])], cause: R.why || cause, room: O.roomName ? O.roomName() : undefined });
    if (store.runs.length > 14) store.runs.splice(0, store.runs.length - 14);
    save();
    const info = { runs: store.runs.slice(), deaths: store.deaths, scraps: store.scraps.length, cause: R.why || cause };
    if (has(ui, 'huntOver')) uiCall('huntOver', info, () => retry());
    else ui.gameOver({ names: [] }, () => retry());
  }
  function retry() { if (state.mode !== 'over' && state.mode !== 'end') return; K.restartAll(); }
  function win() {
    if (!R.on) return;
    R.on = false; R.won = true;
    state.mode = 'end';
    quietAll();
    g.setControl(false);
    mon.sleep(); fig.visible = false;
    log('win');
    store.wins++;
    const info = { time: (() => { const s = Math.floor(state.playT); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; })(), deaths: store.runs.length, scraps: store.scraps.length, notes: store.notes.length };
    if (O.onWin) { try { O.onWin(info); } catch (e) { console.error(e); } }
    store.runs = []; save();   // 인수인계 완료 — 근무일지는 새 장부로
    g.run(function* () {
      g.fadeBlack(true, 2200);
      yield 2.4;
      input.unlock();
      if (has(ui, 'huntEnd')) uiCall('huntEnd', info, () => K.restartAll());
      else ui.endCard({ violations: 0, time: clockNow(), playTime: info.time }, () => K.restartAll());
    }, 'persist');
  }

  // ── 매 스텝 ──
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  function monNear(r) { return mon.mode !== 'dormant' && Math.abs(mon.pos.y - player.pos.y) < 1.6 && dist(mon.pos, player.pos) < r; }
  function stepPlayer(dt) {
    // 뛰기 기운
    const running = input.down('brisk') && !player.crouch && player.moving && !R.hidden;
    if (running && R.stam > 0) { R.stam -= dt; if (R.stam <= 0) { R.stam = 0; R.pantT = PL.pantSec; R.pantAcc = PL.pantEvery; } }
    else if (!running) R.stam = Math.min(PL.stamina, R.stam + dt * PL.staminaRegen);
    if (R.pantT > 0) {
      R.pantT -= dt; R.pantAcc += dt;
      if (R.pantAcc >= PL.pantEvery) { R.pantAcc = 0; sfx('pant', {}); noise(playerNoisePos(), NOISE.pant, 'pant', { player: true }); }
    }
    const sv = R.pantT > 0 ? 1 : R.stam < PL.stamina * 0.6 ? Math.round((1 - R.stam / PL.stamina) * 10) / 10 : null;
    if (sv !== R.lastStamUi) { R.lastStamUi = sv; uiCall('stamina', sv); }
    // 숨 참기
    if (R.breathLock > 0) R.breathLock -= dt;
    const holding = input.down('breath') && R.breathLock <= 0 && R.pantT <= 0;
    if (holding) {
      R.holdT += dt;
      if (R.holdT >= PL.breathMax) { R.holdT = PL.breathMax * 0.5; R.breathLock = 2.5; sfx('gasp', {}); noise(playerNoisePos(), NOISE.gasp, 'gasp', { player: true }); log('gasp'); }
    } else R.holdT = Math.max(0, R.holdT - dt * PL.breathRegen);
    R.holding = holding && R.breathLock <= 0;
    const bv = R.holding ? Math.round(R.holdT / PL.breathMax * 20) / 20 : null;
    if (bv !== R.lastBreathUi) { R.lastBreathUi = bv; uiCall('breath', bv); }
    // 가까이 있으면 숨소리
    R.breathAcc += dt;
    if (R.holding) R.breathAcc = Math.min(R.breathAcc, PL.breathEvery * 0.5);
    else if (R.breathAcc >= PL.breathEvery && monNear(PL.breathNear)) {
      R.breathAcc = 0;
      noise(playerNoisePos(), NOISE.breath, 'breath', { player: true });
      if (R.breathSaid < 3) { R.breathSaid++; g.caption(D.SCRIPT.myBreath, 1200); }
    }
    // 읽던 메모: 멀어지면 닫음
    if (R.noteOpen != null && R.noteAt && dist(player.pos, R.noteAt) > 1.6) closeNote();
  }
  function stepMonsterFx(dt) {
    // 모델
    const awake = mon.mode !== 'dormant';
    fig.visible = awake && !(R.figHideUntil > state.t);   // figHideUntil: 장이 잠깐 감춤(escape: 천을 벗는 동안은 천 덮인 쪽이 보임)
    if (awake) {
      fig.position.set(mon.pos.x, mon.pos.y, mon.pos.z);
      fig.rotation.y = mon.yaw;
      const u = fig.userData;
      try { u.setWalk && u.setWalk(mon.walking ? mon.walkPhase * 2 * Math.PI : null); u.setRun && u.setRun(!!mon.run); u.setListen && u.setListen(mon.listen); } catch (e) { /* */ }
    }
    // 거리(0.25초마다 경로 거리): 심장·추격 층·형광등
    R.fxT -= dt;
    if (R.fxT <= 0) {
      R.fxT = 0.25;
      R.pd = awake ? nav.pathDist(mon.pos.x, mon.pos.z, player.pos.x, player.pos.z, IT.heartFar + 2, mon.pos.y, player.pos.y) : Infinity;
    }
    const heart = isFinite(R.pd) ? clamp(1 - R.pd / IT.heartFar, 0, 1) : 0;
    R.heart += (heart - R.heart) * Math.min(1, dt * 2);
    layer('heart', Math.round(R.heart * 20) / 20);
    const cv = mon.mode === 'chase' ? 1 : mon.mode === 'investigate' && R.pd < 15 ? 0.35 : mon.mode === 'search' && R.pd < 12 ? 0.25 : 0;
    R.chaseV += (cv - R.chaseV) * Math.min(1, dt * (cv > R.chaseV ? 3 : 0.5));
    layer('chase', Math.round(R.chaseV * 20) / 20);
    R.flickT -= dt;
    if (awake && R.flickT <= 0 && R.pd < IT.nearFlicker) {
      R.flickT = rr(0.8, 1.8);
      const z = has(world, 'zoneOf') ? world.zoneOf(mon.pos.x, mon.pos.y + 2.5, mon.pos.z) : null;
      const zn = Array.isArray(z) ? z[0] : z;
      if (zn && world.zones && world.zones[zn]) g.flickerZones([zn], 0.22);
    }
  }
  function stepEvents(dt) {
    R.evT -= dt;
    if (R.evT > 0) return;
    R.evT = 0.5;
    const t = state.playT;
    // 바깥(셔터 밑으로 나감)
    const ez = O.exitZone ? O.exitZone() : world.exitZone;
    if (ez && player.pos.x >= ez.x0 && player.pos.x <= ez.x1 && player.pos.z >= ez.z0 && player.pos.z <= ez.z1) { win(); return; }
    // 깸
    if (O.autoWake && mon.mode === 'dormant' && t >= R.wakeAt) {
      const lp = (world.lair && world.lair.pos) ? P3(world.lair.pos) : P3(g.A('itStart'));
      try { world.lair && world.lair.open && world.lair.open(); } catch (e) { /* */ }
      sfx('grate', { pos: V3(lp) });
      g.captionAt(D.SCRIPT.wake, V3(lp), 3200);
      const s = P3(g.A('itStart')) || lp;
      mon.place(s.x, s.z, null, 0);
      mon.wake();
      log('wake');
    }
    if (mon.mode === 'dormant' || !O.events) return;
    // 노크: 그것이 문 앞을 확인 중이고, 플레이어가 그 문 안쪽 방에 있음
    const preg = regionOf(player.pos.x, player.pos.z);
    if (!R.knock && t > R.knockReady && (mon.mode === 'investigate' || mon.mode === 'search') && ROOMS.has(preg)) {
      for (const [, d] of doorList()) {
        if (!has(d, 'isOpen') || d.isOpen()) continue;
        const c = doorPos(d);
        if (dist(c, mon.pos) > 2.4 || dist(c, player.pos) > 8) continue;
        if (regionOf(mon.pos.x, mon.pos.z) === preg) continue;
        startKnock(d, c);
        break;
      }
    }
    if (R.knock) {
      const d = R.knock.door;
      if (has(d, 'isOpen') && d.isOpen() && !R.knock.opened) {
        R.knock.opened = true;
        mon.hold = 0; mon.hear({ ...playerNoisePos(), r: 99, kind: 'door', player: true });
      } else if (mon.hold <= 0 && !R.knock.opened) { R.knock = null; R.knockReady = t + 90; }
    }
    // 이름 부르기(배회 중, 판당 3번까지)
    if (mon.mode === 'roam' && R.mimics < 3 && t - R.lastMimic > 100 && rng() < 0.04) {
      const d = nav.pathDist(mon.pos.x, mon.pos.z, player.pos.x, player.pos.z, 30, mon.pos.y, player.pos.y);
      if (d >= 8 && d <= 28) {
        R.mimics++; R.lastMimic = t;
        const line = D.SCRIPT.mimic[(R.mimics - 1) % D.SCRIPT.mimic.length];
        g.say(line, { pos: headOf() });
        mon.hold = Math.max(mon.hold, 2.5); mon.holdListen = true;
        log('mimic', d.toFixed(1));
      }
    }
  }
  function startKnock(d, c) {
    R.knock = { door: d, opened: false };
    // 문 바로 앞(바깥쪽)에 서서 오래 귀 기울임
    const dx = mon.pos.x - c.x, dz = mon.pos.z - c.z, l = Math.hypot(dx, dz) || 1;
    mon.place(c.x + dx / l * 0.75, c.z + dz / l * 0.75, null, yawTo(-dx, -dz));
    mon.path = null; mon.hold = rr(12, 18); mon.holdListen = true;
    log('knock');
    const dp = V3({ x: c.x, y: mon.pos.y + 1.2, z: c.z });
    g.run(function* () {
      sfx('knock', { pos: dp });
      yield 2.2;
      if (!R.knock || R.knock.opened || !R.on) return;
      yield g.say(D.SCRIPT.knock, { pos: dp });
      yield 5.5;
      if (!R.knock || R.knock.opened || !R.on) return;
      sfx('knock', { pos: dp, volume: 0.8 });
      yield 2.0;
      if (!R.knock || R.knock.opened || !R.on) return;
      yield g.say(D.SCRIPT.knock2, { pos: dp });
    }, 'persist');
  }
  function stepCctv(dt) {
    if (state.cctv == null || mon.mode === 'dormant') { R.ccStare = 0; R.ccTurned = null; return; }
    const on = has(renderer, 'onCCTV') ? renderer.onCCTV(V3(headOf()), state.cctv) > 0 : false;
    R.ccStare = on ? R.ccStare + dt : Math.max(0, R.ccStare - dt * 0.5);
    if (R.ccStare > 2.5 && R.ccTurned !== state.cctv) {
      R.ccTurned = state.cctv;
      const cam = (D.CCTV || []).find(c => c.ch === state.cctv);
      renderer.cctvMode(null); renderer.cctvMode(state.cctv); sfx('static', { volume: 0.5 });
      if (cam) {
        const cp = P3(cam.pos);
        mon.yaw = yawTo(cp.x - mon.pos.x, cp.z - mon.pos.z);
        mon.hold = 1.2; mon.holdListen = false;
        g.run(function* () { yield 1.2; if (R.on && mon.mode !== 'chase') mon.hear({ x: cp.x, y: floorAt(cp.x, cp.z), z: cp.z, r: 999, kind: 'cctv' }); }, 'persist');
      }
      log('cctv stare', state.cctv);
    }
  }
  let clockShown = '';
  function step(dt, mode) {
    if (mode !== 'play' || !R.on) return;
    stepPlayer(dt);
    stepFlying(dt);
    stepShutter(dt);
    stepRadio(dt);
    stepEvents(dt);
    if (O.step) { try { O.step(dt); } catch (e) { console.error('[hunt] opts.step', e); } }
    if (!R.on) return;   // 방금 죽었거나 이겼음
    mon.step(dt);
    stepMonsterFx(dt);
    stepCctv(dt);
    const c = clockNow();
    if (O.clock && c !== clockShown) { clockShown = c; ui.clock(c); }   // escape: 화면 시계 없음(벽시계 퍼즐과 헷갈리지 않게)
  }

  // ── 판 새로 ──
  function reset() {
    // 앞 판 것 치우기
    for (const id of [...(R.things ? R.things.keys() : [])]) dropThing(id);
    for (const f of (R.flying || [])) { if (f.obj.parent) f.obj.parent.remove(f.obj); }
    if (R.shutter) motorStop();
    const seed = (Date.now() ^ (store.deaths * 7919)) >>> 0;
    rng = mulberry32(seed);
    Object.assign(R, {
      seed, on: false, dead: false, won: false, why: null,
      things: new Map(), flying: [], items: {}, got: new Set(), put: new Set(), hand: null, throwN: 0,
      hidden: null, hideEye: null, prevPos: null,
      stam: PL.stamina, pantT: 0, pantAcc: 0, holdT: 0, breathLock: 0, holding: false, breathAcc: 0, breathSaid: 0,
      lastStamUi: undefined, lastBreathUi: undefined,
      shutter: { f: 0 }, panelBusy: false,
      radioOn: true, radioBusy: false, crackleT: 0, hintT: 0,
      paUses: D.PA.uses, paReady: 0, paIsOpen: false, paChoices: [],
      noteOpen: null, noteAt: null,
      knock: null, knockReady: 0, mimics: 0, lastMimic: -60,
      ccStare: 0, ccTurned: null,
      pd: Infinity, heart: 0, chaseV: 0, fxT: 0, flickT: 0, evT: 0,
      wakeAt: 0, chases: 0, lastChaseT: -99, noises: [], clock0: '01:12',
    });
    mon.reset(); fig.visible = false;
    try { fig.userData.setSheen && fig.userData.setSheen(false); } catch (e) { /* */ }
    inTunnel = false;
    const s = P3(g.A('itStart'));
    if (s) mon.place(s.x, s.z, null, 0);
    // 문·셔터·제어반·쇠창살 처음대로
    for (const [, d] of doorList()) { try { if (has(d, 'isOpen') && d.isOpen()) d.close(); } catch (e) { /* */ } }
    try { world.shutter && world.shutter.set && world.shutter.set(0); world.shutter && world.shutter.beacon && world.shutter.beacon(false); } catch (e) { /* */ }
    try { if (world.exitPanel) { for (const k of D.ITEM_KINDS) world.exitPanel.setSlot && world.exitPanel.setSlot(k, false); world.exitPanel.setLamp && world.exitPanel.setLamp(false); } } catch (e) { /* */ }
    try { world.lair && world.lair.close && world.lair.close(); } catch (e) { /* */ }
    layer('chase', 0); layer('heart', 0); layer('tunnel', false);
    uiCall('items', null); uiCall('hand', null); uiCall('breath', null); uiCall('stamina', null); uiCall('hideView', null); uiCall('note', null); uiCall('pa', { open: false });
    clockShown = '';
    if (O.onReset) { try { O.onReset(); } catch (e) { console.error('[hunt] opts.onReset', e); } }
  }
  // 판 시작(hunt 비트 enter)
  function begin() {
    spawnRun();
    R.on = true;
    R.wakeAt = rr(...IT.wakeAt);
    R.crackleT = rr(...D.RADIO.crackle) * 0.6;
    R.hintT = rr(...D.RADIO.hint);
    R.clock0 = clockNow();
    setRadio(O.radio, true);
    if (O.items) showItems();
    showHand();
    ui.hud(true);
    if (store.deaths === 0 && !store.wins) ui.toast(D.SCRIPT.firstTips.replace('Space', keyLabel(bindingOf('breath')) || 'Space'), 6500);
    if (O.onBegin) { try { O.onBegin(); } catch (e) { console.error('[hunt] opts.onBegin', e); } }
    log('begin seed', R.seed, 'wake', R.wakeAt.toFixed(1));
  }

  // ── 터널 환경음: 플레이어가 터널·빈터역에 있으면 ──
  let inTunnel = false;
  function stepAmb() {
    const rg = regionOf(player.pos.x, player.pos.z);
    const want = rg === 'tunnel' || rg === 'binteo' || rg === 'binteoOffice';
    if (want !== inTunnel) { inTunnel = want; layer('tunnel', want); }
  }

  // ── 상호작용 ──
  function label(id) {
    if (O.label) { const l = O.label(id); if (l !== undefined) return l; }
    if (id === 'officeDoor' || id.startsWith('door:')) { const d = doorById(id === 'officeDoor' ? id : id.slice(5)); return d && has(d, 'isOpen') ? (d.isOpen() ? '문 닫기' : '문 열기') : undefined; }
    if (id.startsWith('hide:')) return R.hidden ? null : '숨기';
    if (id.startsWith('throw:')) return R.hand ? '손에 든 걸 먼저 던지기' : undefined;
    if (id === 'exitPanel') return panelLabel();
    if (id === 'paPanel') return R.paUses > 0 ? `방송 (${R.paUses})` : '방송 (끝)';
    if (id === 'chair' || id === 'monitor') return 'CCTV 보기';
    return undefined;
  }
  function interact(id) {
    if (!R.on) return;
    if (O.interact && O.interact(id)) return;
    if (id === 'officeDoor' || id.startsWith('door:')) {
      const d = doorById(id === 'officeDoor' ? id : id.slice(5)); if (!d) return;
      const wasOpen = has(d, 'isOpen') && d.isOpen();
      const running = input.down('brisk') && player.moving;
      try { wasOpen ? d.close() : d.open(running); } catch (e) { console.error(e); }
      if (!(d.sfxSelf)) sfx('door', { pos: V3({ ...doorPos(d), y: player.pos.y + 1.1 }) });
      noise(doorPos(d), running ? NOISE.doorRun : NOISE.door, 'door', { player: true });
      return;
    }
    if (id.startsWith('hide:')) { const s = (world.hideSpots || []).find(h => 'hide:' + h.id === id); if (s) hideEnter(s); return; }
    if (id.startsWith('item:')) {
      const k = id.slice(5); dropThing(id);
      R.got.add(k); mon.items = gotCount();
      sfx('pickup'); noise(playerNoisePos(), NOISE.pickup, 'pickup', { player: true });
      g.caption(D.SCRIPT.got(D.ITEMS[k].label), 2000);
      showItems(); log('got', k);
      return;
    }
    if (id.startsWith('throw:')) {
      if (R.hand) return;
      const o = R.things.get(id); if (!o) return;
      R.hand = o.userData.throwKind || 'can'; dropThing(id);
      sfx('pickup', { volume: 0.6 }); noise(playerNoisePos(), NOISE.pickup, 'pickup', { player: true });
      showHand();
      return;
    }
    if (id.startsWith('scrap:')) { takeScrap(+id.slice(6)); return; }
    if (id.startsWith('note:')) { readNote(+id.slice(5)); return; }
    if (id === 'exitPanel') { usePanel(); return; }
    if (id === 'paPanel') { paOpen(); return; }
    if (id === 'chair' || id === 'monitor') { if ((D.CCTV || []).length) K.enterCctv(); return; }
  }

  // ── 수칙지: 찾은 조각만 ──
  function clipState(st) {
    const RB = D.RULEBOOK;
    return {
      ...st, title: RB.title, preface: RB.preface, stamp: RB.stamp,
      redNote: RB.redNote && store.scraps.includes(RB.redNote.line) ? RB.redNote : null,
      lines: RB.lines.map(l => store.scraps.includes(l.n) ? { n: l.n, text: l.text, font: l.font, struck: false } : { n: l.n, text: '· · · · · · · · ·', font: 'typewriter', struck: false }),
    };
  }

  // 방탈출판(escape)이 위에 얹을 때 쓰는 속(opts.spawn(core), g.hunt.core)
  const core = {
    get R() { return R; }, get rng() { return rng; }, rr: (a, b) => rr(a, b), pick: a => pick(a), shuffle: a => shuffle(a),
    addThing, dropThing, makeItem, placeAt, noise, hideEnter, hideExit, sfx, layer, uiCall, mon, fig, nav, die, win, V3, P3,
    floorAt, regionOf, doorList, doorById, doorPos, playerNoisePos, store, save, showHand, log, clockNow, takeScrap, readNote, closeNote, headOf,
    monNear: r => monNear(r),
  };
  const api = {
    hunt: {
      begin, nav, mon, store, noise, die, win, fig, core,
      get run() { return R; },
      clockNow,
      // 테스트·디버그
      giveAll() { for (const k of D.ITEM_KINDS) { R.got.add(k); dropThing('item:' + k); } mon.items = 3; showItems(); },
      wakeNow() { R.wakeAt = 0; R.evT = 0; },
      hideAt(id) { const s = (world.hideSpots || []).find(h => h.id === id); if (s) hideEnter(s); return !!s; },
      unhide: hideExit, doThrow, give(kind) { R.hand = kind; showHand(); },
      interact, label, usePanel, paPick: id => { R.paIsOpen = true; paPick(id); },
      info: () => ({ mode: state.mode, it: mon.info(), hidden: R.hidden ? R.hidden.id : null, got: [...R.got], put: [...R.put], hand: R.hand, stam: +R.stam.toFixed(2), holdT: +R.holdT.toFixed(2), shutter: +(R.shutter.f || 0).toFixed(2), radio: R.radioOn, pa: R.paUses, items: Object.fromEntries(Object.entries(R.items).map(([k, v]) => [k, v.spot.id])), pd: isFinite(R.pd) ? +R.pd.toFixed(1) : null }),
    },
  };

  return {
    api,
    guestStages: [0, 1, 2].map(() => ({ a: 'guestPark', yaw: 0, pose: 'back' })),
    onGuest() { if (g.guest && g.guest.obj) g.guest.obj.visible = false; },
    guestSolid: () => false,
    flags: () => ({}), startViolations: () => 0,
    snapshot: () => ({}), restore() {}, jump() {},
    reset,
    retry,
    zoneOn: z => z === 'office',
    zoneLevel: z => (z === 'office' ? 0.55 : 0.8),
    zoneEmergency: z => z !== 'office',
    cctvFirst: (D.CCTV || [])[0] ? D.CCTV[0].ch : null,
    cctvPeek: () => null, cutGuest: () => null,
    clipExtra: () => null, clipState,
    label, interact,
    onUse() {
      if (!R.on) return false;
      if (R.noteOpen != null) { closeNote(); return true; }
      if (R.paIsOpen) { paClose(); return true; }
      if (R.hidden) { hideExit(); return true; }
      return false;
    },
    onAction(a) {
      if (!R.on) return false;
      if (a === 'throw') { doThrow(); return true; }
      if (a === 'radio') { if (O.radio) setRadio(!R.radioOn); return true; }
      if (a === 'breath') return true;
      if (a === 'crouch' && R.hidden) return true;
      if (R.paIsOpen && /^ch\d$/.test(a)) { const i = { ch1: 0, ch2: 1, ch3: 2, ch5: 3 }[a]; if (R.paChoices[i]) paPick(R.paChoices[i].id); return true; }
      return false;
    },
    onActionUp: a => a === 'radio' || a === 'breath' || a === 'throw',
    canMove: () => !R.hidden,
    promptOverride: () => (R.on && R.hidden ? '나오기' : R.on && R.noteOpen != null ? '내려놓기' : undefined),
    moveSpeed(mode) { if (mode === 'brisk') return R.stam > 0 && !(R.pantT > 0) ? PL.run : PL.runTired; return null; },
    onStep(mode) { if (!R.on) return; noise(playerNoisePos(), NOISE[mode] || NOISE.walk, mode, { player: true }); },
    eyeHeight: () => (R.hidden && R.hideEye != null ? R.hideEye : null),
    clampLook(p) {
      if (!R.hidden) return;
      const c = R.hidden.yaw != null ? R.hidden.yaw : p.yaw;
      p.yaw = c + clamp(wrap(p.yaw - c), -0.7, 0.7);
      p.pitch = clamp(p.pitch, -0.45, 0.45);
    },
    step(dt, mode) { step(dt, mode); if (mode === 'play') stepAmb(); },
  };
}
