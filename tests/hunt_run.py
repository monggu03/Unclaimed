#!/usr/bin/env python3
"""「막차 이후」(hunt) 실제 페이지 자동 진행 — index.html(?ch=hunt, 실제 world·render·소리·UI)을 헤드리스 크롬으로 열어
window.UNCLAIMED.game.hunt(rig 디버그 API)로 한 판의 규칙을 확인한다:
  격자 연결 · 물건 배치 규칙 · 깨어남 · 소리 → 확인/추격 · 숨기·숨 참기 · 뛰기 기운 · 던지기 · 잡힘 → 근무일지 → 새 판(새 배치) ·
  제어반 → 셔터 → 밑으로 나감(이김) · 노크 · 방송 · 무전기 끄기.
사용: python3 tests/hunt_run.py [url=http://localhost:8100/?ch=hunt]
"""
import asyncio, sys, json, os
from playwright.async_api import async_playwright
CHROME = {'executable_path': '/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {}
URL = next((a for a in sys.argv[1:] if a.startswith('http')), 'http://localhost:8100/?ch=hunt')
results = []

def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('  OK  ' if ok else '  FAIL') + f' {name}' + (f'  — {detail}' if detail else ''))

async def main():
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width': 1280, 'height': 720})
        pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
        pg.on('console', lambda m: errs.append(m.type.upper() + ' ' + m.text) if m.type in ('error',) and 'GPU stall' not in m.text and 'ERR_FAILED' not in m.text else None)
        await pg.route('**/fonts.googleapis.com/**', lambda r: r.abort())
        await pg.route('**/fonts.gstatic.com/**', lambda r: r.abort())
        await pg.goto(URL)
        await pg.evaluate("localStorage.removeItem('unclaimed.hunt')")
        await pg.goto(URL)
        await pg.wait_for_function('window.UNCLAIMED && window.UNCLAIMED.game && window.UNCLAIMED.game.hunt', timeout=60000)
        E = pg.evaluate
        U = 'window.UNCLAIMED'
        H = f'{U}.game.hunt'
        adv = lambda s: E(f'{U}.advance({s})')
        info = lambda: E(f'{H}.info()')

        # ── 격자·지도 ──
        nfree = await E(f'{H}.nav.freeCount()')
        check('길찾기 격자', nfree > 3000, f'{nfree} cells')
        reach = await E(f'''(() => {{
          const w = {U}.world, nav = {H}.nav, s = {U}.game.A('playerStart');
          const bad = [];
          const test = (name, p) => {{ if (!p) return; const q = Array.isArray(p) ? {{x:p[0],y:p[1],z:p[2]}} : p; const d = nav.pathDist(s.x, s.z, q.x, q.z, 600, s.y, q.y); if (!isFinite(d)) bad.push(name); }};
          for (const h of w.hideSpots || []) test('hide:' + h.id, h.at);
          for (const h of w.itemSpots || []) test('item:' + h.id, h.pos);
          for (const h of w.throwSpots || []) test('throw:' + h.id, h.pos);
          for (const h of w.noteSpots || []) test('note:' + h.id, h.pos);
          for (const h of w.scrapSpots || []) test('scrap:' + h.id, h.pos);
          if (w.exitPanel) test('exitPanel', w.exitPanel.pos);
          test('itStart', {U}.game.A('itStart'));
          return {{ bad, n: (w.hideSpots||[]).length + (w.itemSpots||[]).length + (w.throwSpots||[]).length }};
        }})()''')
        check('모든 자리에 걸어서 갈 수 있음', not reach['bad'] and reach['n'] > 20, json.dumps(reach, ensure_ascii=False))

        # ── 시작 ──
        await E(f'{U}.start()')
        ok = False
        for _ in range(60):
            await adv(0.25)
            if await E(f"{U}.state.beat === 'hunt' && {U}.state.mode === 'play'"): ok = True; break
        check('intro → hunt', ok, await E(f'{U}.state.beat'))
        i = await info()
        spots = await E(f'''(() => {{ const R = {H}.run; return Object.fromEntries(Object.entries(R.items).map(([k,v]) => [k, {{ id: v.spot.id, region: v.region, far: !!v.spot.far, b2: !!v.spot.b2 }}])); }})()''')
        regs = [v['region'] for v in spots.values()]
        check('물건 셋 배치(다른 구역, 하나는 먼 곳)', len(spots) == 3 and len(set(regs)) == 3 and any(v['far'] for v in spots.values()), json.dumps(spots, ensure_ascii=False))
        check('그것은 처음엔 잠듦', i['it']['mode'] == 'dormant')

        # ── 깸 ──
        await E(f'{H}.wakeNow()'); await adv(1.0)
        i = await info()
        check('깨어남', i['it']['mode'] != 'dormant', i['it']['mode'])
        await adv(6)
        i2 = await info()
        moved = abs(i2['it']['pos']['x'] - i['it']['pos']['x']) + abs(i2['it']['pos']['z'] - i['it']['pos']['z'])
        check('배회하며 움직임', moved > 1.0, f'{moved:.2f}m')

        # ── 소리 → 확인/추격 ──
        r = await E(f'''(() => {{ const m = {H}.mon, p = {U}.player.pos, nav = {H}.nav;
            // 플레이어에서 경로 6m쯤 떨어진 칸에 그것을 둠
            const cells = nav.within(p.x, p.z, 7, p.y).filter(c => c.d > 5.5);
            const c = nav.center(cells[0].k); m.place(c.x, c.z, c.y, 0); m.hold = 0; m.mode = 'roam';
            const heard = {H}.noise({{ x: p.x, y: p.y, z: p.z }}, 14, 'brisk', {{ player: true }});
            return {{ heard, mode: m.mode }}; }})()''')
        check('6m 앞 뛰는 소리 → 추격', r['heard'] and r['mode'] == 'chase', json.dumps(r))
        await adv(4)
        st = await E(f'{U}.state.mode')
        check('가만히 있으면 잡힘(dying/over)', st in ('dying', 'over'), st)
        for _ in range(40):
            if await E(f"{U}.state.mode === 'over'"): break
            await adv(0.25)
        st = await E(f'{U}.state.mode')
        runs = await E(f'{H}.store.runs.length')
        check('근무일지(over) + 기록 한 줄', st == 'over' and runs == 1, f'{st} runs={runs}')
        txt = await E("(document.body.innerText||'')")
        check('근무일지 화면에 김지우', '김지우' in txt)

        # ── 다시 하기 = 새 판 ──
        seed0 = await E(f'{H}.run.seed')
        await E(f'{U}.retry()')
        for _ in range(60):
            await adv(0.25)
            if await E(f"{U}.state.beat === 'hunt' && {U}.state.mode === 'play' && {H}.run.on"): break
        seed1 = await E(f'{H}.run.seed')
        check('다시 하기 → 새 판(새 시드)', seed1 != seed0 and await E(f"{U}.state.mode === 'play'"), f'{seed0} → {seed1}')

        # ── 숨기 ──
        hid = await E(f'''(() => {{ const w = {U}.world, p = {U}.player.pos; let best = null, bd = 1e9;
            for (const h of w.hideSpots || []) {{ const d = Math.hypot(h.at.x - p.x, h.at.z - p.z); if (d < bd) {{ bd = d; best = h; }} }}
            return best ? best.id : null; }})()''')
        if hid:
            await E(f"{H}.hideAt('{hid}')")
            p0 = await E(f'[{U}.player.pos.x, {U}.player.pos.z]')
            await E(f"{U}.key('KeyW', true)"); await adv(1.0); await E(f"{U}.key('KeyW', false)")
            p1 = await E(f'[{U}.player.pos.x, {U}.player.pos.z]')
            i = await info()
            check('숨으면 못 움직임', i['hidden'] == hid and abs(p0[0]-p1[0]) + abs(p0[1]-p1[1]) < 1e-3, f'{hid} {p0} {p1}')
            await E(f"{U}.press('KeyE')"); await adv(0.3)
            i = await info()
            check('E로 나옴', i['hidden'] is None)
        else:
            check('숨는 곳 있음', False, 'world.hideSpots 비어 있음')

        # ── 숨 참기 ──
        await E(f"{U}.key('Space', true)"); await adv(2.0)
        i = await info()
        check('Space를 누르고 있으면 숨 참기', i['holdT'] > 1.5, i['holdT'])
        await adv(9.0)
        i = await info()
        await E(f"{U}.key('Space', false)")
        nz = await E(f"{H}.run.noises.slice(-5).map(n => n.kind)")
        check('10초 넘으면 헐떡 터짐(gasp 소리)', 'gasp' in nz, nz)

        # ── 뛰기 기운 ──
        await adv(3)
        s0 = (await info())['stam']
        await E(f"{U}.key('ShiftLeft', true)"); await E(f"{U}.key('KeyW', true)")
        await adv(3)
        await E(f"{U}.key('KeyW', false)"); await E(f"{U}.key('ShiftLeft', false)")
        s1 = (await info())['stam']
        check('뛰면 기운이 줆', s1 < s0 - 0.5 or (await E(f'{U}.player.moving')) is False, f'{s0} → {s1}')

        # ── 던지기 ──
        await E(f"{H}.give('can')")
        n0 = await E(f'{H}.run.noises.length')
        await E(f"{H}.doThrow()"); await adv(2.0)
        kinds = await E(f"{H}.run.noises.slice(-6).map(n => n.kind)")
        check('캔 던지면 떨어진 곳에서 소리', 'can' in kinds, kinds)

        # ── 무전기 끄기 ──
        await E(f"{U}.press('KeyR')"); await adv(0.2)
        check('R로 무전기 끔', (await info())['radio'] is False)

        # ── 방송 ──
        sp = await E(f'Object.keys({U}.world.speakers || {{}})')
        if sp:
            await E(f"{H}.paPick('{sp[0]}')")
            check('방송: 스피커 소리 + 횟수 줄어듦', (await info())['pa'] == 2 and 'pa' in await E(f"{H}.run.noises.slice(-3).map(n => n.kind)"))

        # ── 이김: 물건 셋 → 제어반 → 셔터 → 밑으로 ──
        await E(f'{H}.mon.sleep()')   # 이 확인 동안은 그것을 재움
        await E(f'{H}.giveAll()')
        await E(f'{H}.usePanel()'); await adv(3.0)
        i = await info()
        check('제어반에 셋 다 넣음', len(i['put']) == 3, i['put'])
        await E(f'{H}.usePanel()'); await adv(1.0)
        check('셔터가 올라가기 시작', (await info())['shutter'] > 0)
        await adv(16)
        i = await info()
        check('셔터 다 열림', i['shutter'] >= 0.99, i['shutter'])
        pas = await E(f'{U}.world.shutter && {U}.world.shutter.passable && {U}.world.shutter.passable()')
        check('셔터 밑으로 지나갈 수 있음', pas)
        ez = await E(f'{U}.world.exitZone')
        if ez:
            await E(f"{U}.setPlayer({(ez['x0']+ez['x1'])/2}, {(ez['z0']+ez['z1'])/2})")
            await adv(1.0)
            for _ in range(30):
                if await E(f"{U}.state.mode === 'end'"): break
                await adv(0.25)
            check('바깥으로 나가면 이김(end)', await E(f"{U}.state.mode === 'end'"))
        else:
            check('exitZone 있음', False)

        await b.close()
    bad = [e for e in errs if 'favicon' not in e]
    check('페이지 오류 없음', not bad, '\n'.join(bad[:8]))
    fails = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(fails)}/{len(results)} OK")
    sys.exit(1 if fails else 0)

asyncio.run(main())
