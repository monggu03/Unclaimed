#!/usr/bin/env python3
"""「막차 이후」 방탈출판(escape) 실제 페이지 자동 진행 — index.html?ch=escape를 헤드리스 크롬으로 열어
g.escape(방탈출 디버그 API) + g.hunt(공용 장치)로 방 ①~⑥과 실수 → 깸 → 추격 → 사라짐, 잡힘 → 처음부터, 탈출을 확인한다.
사용: python3 tests/escape_run.py [url=http://localhost:8100/?ch=escape]
"""
import asyncio, sys, json, os
from playwright.async_api import async_playwright
CHROME = {'executable_path': '/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {}
URL = next((a for a in sys.argv[1:] if a.startswith('http')), 'http://localhost:8100/?ch=escape')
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
        pg.on('console', lambda m: errs.append(m.type.upper() + ' ' + m.text) if m.type == 'error' and 'GPU stall' not in m.text and 'ERR_FAILED' not in m.text else None)
        await pg.route('**/fonts.googleapis.com/**', lambda r: r.abort())
        await pg.route('**/fonts.gstatic.com/**', lambda r: r.abort())
        await pg.goto(URL)
        await pg.evaluate("localStorage.removeItem('unclaimed.escape')")
        await pg.goto(URL)
        await pg.wait_for_function('window.UNCLAIMED && UNCLAIMED.game && UNCLAIMED.game.escape', timeout=60000)
        E = pg.evaluate
        U = 'window.UNCLAIMED'; G = f'{U}.game'; X = f'{G}.escape'; H = f'{G}.hunt'
        adv = lambda s: E(f'{U}.advance({s})')
        info = lambda: E(f'{X}.info()')

        async def play_ready():
            for _ in range(80):
                await adv(0.25)
                if await E(f"{U}.state.beat === 'escape' && {U}.state.mode === 'play' && {H}.run.on"): return True
            return False

        async def calm():   # 그것을 재우고 잠깐 진행
            await E(f'{X}.vanish()'); await adv(0.3)

        # 연결: 새 장치 자리까지 걸어서 갈 수 있나
        reach = await E(f'''(() => {{
          const w = {U}.world, nav = {H}.nav, s = {G}.A('escapeStart') || {G}.A('playerStart'); const bad = [];
          const P = p => Array.isArray(p) ? {{x:p[0],y:p[1],z:p[2]}} : p;
          const test = (n, p) => {{ if (!p) {{ bad.push(n + '(없음)'); return; }} const q = P(p); if (!isFinite(nav.pathDist(s.x, s.z, q.x, q.z, 800, s.y, q.y))) bad.push(n); }};
          const L = w.loop || {{}};
          test('loop.exit', L.exit);
          // 환승통로는 순간이동으로만 들어가는 따로 떨어진 곳 — 통로 처음에서 잼
          if (L.start && L.farEnd) {{ const a = P(L.start), f = P(L.farEnd); if (!isFinite(nav.pathDist(a.x, a.z, f.x, f.z, 200))) bad.push('loop.start→farEnd'); }} else bad.push('loop(없음)');
          for (const [i, sl] of ((w.storage && w.storage.slots) || []).entries()) test('slot' + i, sl);
          test('shelf', w.storage && (w.storage.shelf && (w.storage.shelf.pos || w.storage.shelf)));
          const tc = w.tunnelCall; if (tc) {{ test('call.from', tc.from); test('call.to', tc.to); }}
          for (const k of Object.keys(w.wakePoints || {{}})) {{ if (k === 'loop') continue; const v = w.wakePoints[k]; test('wake:' + k, v && (v.pos || v)); }}
          return bad; }})()''')
        check('방탈출 자리 전부 걸어서 감', not reach, json.dumps(reach, ensure_ascii=False))

        # ── 시작 ──
        await pg.click('text=근무 시작')
        check('intro → escape(숙직실)', await play_ready(), await E(f'{U}.state.beat'))
        ans = await E(f'{X}.answers()')
        check('판의 정답이 정해짐', len(ans['code']) == 4 and len(ans['hoist']) == 4 and ans['knock'] in ('A', 'B'), json.dumps(ans))
        i = await info()
        check('① 방 1, 그것은 잠듦', i['room'] == 1 and i['it'] == 'dormant', json.dumps(i))

        # ① 잠긴 문
        await E(f"{H}.interact('officeDoor')"); await adv(0.3)
        od = await E(f"{U}.world.locks && {U}.world.locks.officeDoor && {U}.world.locks.officeDoor.door ? {U}.world.locks.officeDoor.door.isOpen() : ({U}.world.officeDoor && {U}.world.officeDoor.isOpen())")
        check('역무실 문 잠김', od is False)
        # 비밀번호: 한 번 틀림 → 경고만, 두 번 → 깸
        await E(f"{X}.openKeypad('keybox')"); await E(f"{X}.enterCode('keybox', '9999')"); await adv(0.5)
        check('한 번 틀리면 경고만', (await info())['it'] == 'dormant')
        await E(f"{X}.enterCode('keybox', '9998')"); await adv(0.5)
        i = await info()
        check('두 번 틀리면 깸(추격)', i['it'] == 'chase' and i['wakeWhy'] == 'keypad', json.dumps(i))
        await adv(1.0)
        check('깬 직후 멈칫(아직 안 잡힘)', await E(f"{U}.state.mode === 'play'"))
        await calm()
        check('사라짐 → 다시 잠', (await info())['it'] == 'dormant')
        await E(f"{X}.openKeypad('keybox')"); await E(f"{X}.enterCode('keybox', '{ans['code']}')"); await adv(1.2)
        i = await info()
        locked = await E(f"(() => {{ const l = {U}.world.locks && {U}.world.locks.officeDoor; return l ? (typeof l.locked === 'function' ? l.locked() : l.isLocked ? l.isLocked() : l.locked) : null; }})()")
        check('맞는 번호 → 열쇠함 열림, 역무실 문 풀림', i['keybox'] and locked is False, f"{i['keybox']} {locked}")

        # 전화 받기 → 깸
        await E(f"{X}.E.phoneAt = 0"); await adv(1.0)
        await E(f"{H}.interact('phone')"); await adv(2.5)
        i = await info()
        check('새벽 전화 받으면 깸', i['it'] == 'chase' and i['wakeWhy'] == 'phone', json.dumps(i))
        await calm()

        # ② 퓨즈 → 분전반 → 환승통로 문
        await E(f"{H}.interact('tank:{ans['tank']}')"); await adv(0.5)
        await E(f"{H}.interact('fusePanel')"); await adv(0.5)
        i = await info()
        check('퓨즈 → 분전반 → 환승통로 문 풀림', i['fuse'] and i['fuseIn'], json.dumps(i))
        # 두드리는 칸 열기 → 깸
        await E(f"{H}.interact('door:stall{ans['knock']}')"); await adv(0.6)
        i = await info()
        check('두드리는 칸을 열면 깸', i['it'] == 'chase' and i['wakeWhy'] == 'stall', json.dumps(i))
        await calm()

        # ③ 환승통로
        await E(f"{X}.enterLoop()"); await adv(1.0)
        check('환승통로 들어감', (await info())['inLoop'])
        # 틀린 판단 → 숫자 0 + 다음 통로 끝에 그것
        a = (await info())['anomaly']
        await E(f"{X}.loopDoor('{'fwd' if a else 'back'}')"); await adv(0.6)
        i = await info()
        check('틀리면 숫자 0 + 통로 끝에 그것', i['loop'] == 0 and i['loopMon'], json.dumps(i))
        await E(f"{X}.loopDoor('back')"); await adv(0.6)
        check('뒤 비상문으로 빠지면 끝', not (await info())['loopMon'])
        for _ in range(5):
            a = (await info())['anomaly']
            await E(f"{X}.loopDoor('{'back' if a else 'fwd'}')"); await adv(0.6)
        i = await info()
        check('5번 맞히면 통과(④)', not i['inLoop'] and i['room'] >= 4, json.dumps(i))

        # ④ 창고: 진짜 근처에서 뛰면 깸
        sl = await E(f"(() => {{ const s = {U}.world.storage.slots[{ans['real']}]; return Array.isArray(s) ? {{x:s[0], z:s[2]}} : s; }})()")
        await E(f"{H}.noise({{ x: {sl['x']} + 1.5, y: -6, z: {sl['z']} }}, 14, 'brisk', {{ player: true }})"); await adv(0.3)
        i = await info()
        check('천 덮인 진짜 근처에서 뛰면 깸', i['it'] == 'chase' and i['wakeWhy'] == 'storage', json.dumps(i))
        await calm()
        check('사라지면 다시 천 밑에서 잠', (await info())['asleep'])
        await E(f"{H}.interact('trackKey')"); await adv(0.3)
        check('선로 출입문 열쇠', (await info())['trackKey'])

        # ⑤ 터널: 부르는 소리 → 순찰
        tc = await E(f'{U}.world.tunnelCall')
        if tc:
            await E(f"{U}.setPlayer({tc['callAt']} + 1.5, 34.4)"); await adv(1.0)
            check('터널에서 부름', await E(f'{X}.E.called'))
            # 가까운 대피소에 숨고 숨 참기
            hid = await E(f'''(() => {{ const p = {U}.player.pos; let b = null, bd = 1e9; for (const h of {U}.world.hideSpots) {{ if (h.kind !== 'niche') continue; const d = Math.hypot(h.at.x - p.x, h.at.z - p.z); if (d < bd) {{ bd = d; b = h; }} }} return b && b.id; }})()''')
            await E(f"{H}.hideAt('{hid}')"); await E(f"{U}.key('Space', true)")
            await adv(5.0)
            check('그것이 터널을 걸어옴(순찰)', await E(f'{X}.E.patrol'), json.dumps(await info()))
            ok = True
            for _ in range(60):
                await adv(0.5)
                if await E(f"{H}.run.holdT > 8"):
                    await E(f"{U}.key('Space', false)"); await adv(1.5); await E(f"{U}.key('Space', true)")
                if not await E(f'{X}.E.patrol'): break
            await E(f"{U}.key('Space', false)")
            st = await E(f'{U}.state.mode')
            check('숨어서 숨 참으면 지나감(안 잡힘)', st == 'play', f"{st} {json.dumps(await info())}")
            await E(f'{H}.unhide()'); await calm()

        # ⑥ 리프트: 두 번 틀리면 깸 / 맞으면 15초 → 올라탐 → 탈출
        await E(f"{X}.openKeypad('hoist')"); await E(f"{X}.enterCode('hoist', '0000')"); await adv(0.3); await E(f"{X}.enterCode('hoist', '0001')"); await adv(0.5)
        i = await info()
        check('리프트 번호 두 번 틀리면 깸', i['it'] == 'chase' and i['wakeWhy'] == 'hoistKey', json.dumps(i))
        await calm()
        await E(f"{X}.openKeypad('hoist')"); await E(f"{X}.enterCode('hoist', '{ans['hoist']}')"); await adv(1.0)
        check('맞는 번호 → 리프트가 내려옴', (await info())['hoist'] > 0)
        for _ in range(40):
            await E(f'{H}.mon.sleep()'); await adv(0.5)
            if (await info())['ready']: break
        check('15초 버티면 탈 수 있음', (await info())['ready'])
        ez = await E(f'{U}.world.hoist && {U}.world.hoist.exitZone')
        if ez:
            await E(f"{U}.setPlayer({(ez['x0']+ez['x1'])/2}, {(ez['z0']+ez['z1'])/2})")
            for _ in range(30):
                await adv(0.25)
                if await E(f"{U}.state.mode === 'end'"): break
            check('리프트에 타면 탈출(end)', await E(f"{U}.state.mode === 'end'"))
        else:
            check('리프트 exitZone 있음', False)

        # 잡힘 → 근무일지(방 표시) → 처음부터
        await pg.goto(URL); await pg.wait_for_function('window.UNCLAIMED && UNCLAIMED.game && UNCLAIMED.game.escape', timeout=60000)
        await pg.click('text=근무 시작'); await play_ready()
        await E(f"{X}.wake('office', 'phone', {{ at: {{ x: {U}.player.pos.x + 1.6, z: {U}.player.pos.z }}, pause: 0.2 }})")
        for _ in range(40):
            await adv(0.25)
            if await E(f"{U}.state.mode === 'over'"): break
        runs = await E(f'{H}.store.runs')
        check('잡히면 근무일지 + 방·사인', await E(f"{U}.state.mode === 'over'") and runs and runs[-1].get('room') and '전화' in runs[-1].get('cause', ''), json.dumps(runs[-1:] if runs else runs, ensure_ascii=False))
        await E(f'{U}.retry()')
        ok = await play_ready()
        i = await info()
        check('다시 하기 → 처음부터(방 1)', ok and i['room'] == 1 and not i['keybox'], json.dumps(i))

        await b.close()
    bad = [e for e in errs if 'favicon' not in e]
    check('페이지 오류 없음', not bad, '\n'.join(bad[:8]))
    fails = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(fails)}/{len(results)} OK")
    sys.exit(1 if fails else 0)

asyncio.run(main())
