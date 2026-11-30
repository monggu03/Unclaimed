#!/usr/bin/env python3
"""QA 플레이스루 — 실제 index.html을 헤드리스 크롬으로 열고 '근무 시작'을 눌러,
jump 없이 실제 키(WASD·E·Q·R·F·숫자·Esc)로 걸어서 intro → 02:40 → 끝 카드까지 위반 0으로 클리어한다.
시점만 setPlayer(지금 자리, yaw, pitch)/lookAt로 돌린다(마우스 대신). 위치는 W 키로만 움직인다.
그다음 같은 페이지에서 위반 1·2·3 → 게임오버 → 다시 하기, 일시정지·설정, 충돌(문·게이트·계단·체인·벽), fps를 확인.

사용: python3 tests/playthrough.py [url=http://localhost:8100/] [--fast]   (--fast: 걷기도 timeScale 2)
스크린샷: shots/qa-*.png
"""
import asyncio, sys, json, time, math
from playwright.async_api import async_playwright
import os
CHROME = {'executable_path': '/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {}

URL = next((a for a in sys.argv[1:] if a.startswith('http')), 'http://localhost:8100/?ch=1')   # 기본 게임이 hunt로 바뀜 → 1장 플레이스루는 ?ch=1
WALK_TS = 2 if '--fast' in sys.argv else 1
results, beat_times, fps_log = [], [], []

def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('  OK  ' if ok else '  FAIL') + f' {name}' + (f'  — {detail}' if detail and not ok else ''), flush=True)
    return ok

class Stuck(Exception):
    pass

SET_SHAKE = "(v=>{const i=document.querySelector('.u-pause [data-setting=shake]');i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}))})"
STATUS_JS = """(()=>{const U=window.UNCLAIMED,s=U.state,p=U.player.pos,q=s=>document.querySelector(s),on=(s)=>q(s)&&q(s).classList.contains('on');
  return {beat:s.beat,mode:s.mode,v:s.violations,struck:[...s.struck].sort(),obj:s.objective,cctv:s.cctv,light:s.officeLight,paused:s.paused,flash:s.flashlight,
  x:+p.x.toFixed(2),z:+p.z.toFixed(2),y:+p.y.toFixed(2),yaw:+U.player.yaw.toFixed(3),t:+s.t.toFixed(2),
  prompt:on('.u-prompt')?q('.u-prompt').textContent:null, uobj:on('.u-objective')?q('.u-objective span').textContent:null,
  radio:q('.u-radio').dataset.state, sub:on('.u-sub')?q('.u-sub').textContent:null, cap:on('.u-cap')?q('.u-cap').textContent:null, clip:on('.u-clip'), journal:on('.u-journal'),
  cctvUi:on('.u-cctv')?q('.u-cctv .cc-ch').textContent:null, toast:on('.u-toast')?q('.u-toast').textContent:null,
  panels:[...document.querySelectorAll('.u-panel.on')].map(e=>e.className.replace('u-panel','').replace('on','').trim())}})()"""

async def main():
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME,
            args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width': 1280, 'height': 800})
        pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
        pg.on('console', lambda m: errs.append(m.type.upper() + ' ' + m.text)
              if m.type in ('error', 'warning') and 'GPU stall' not in m.text and 'ERR_FAILED' not in m.text else None)
        await pg.route('**/fonts.googleapis.com/**', lambda r: r.abort())
        await pg.route('**/fonts.gstatic.com/**', lambda r: r.abort())
        await pg.goto(URL)
        await pg.wait_for_timeout(1200)
        E = pg.evaluate
        U = 'window.UNCLAIMED'
        await E("""window.__fps={n:0,t0:performance.now()};(function f(){__fps.n++;requestAnimationFrame(f)})()""")

        # ───────── 도구 ─────────
        async def st():
            return await E(STATUS_JS)
        async def shot(name):
            await pg.locator('#screen').screenshot(path=f'shots/qa-{name}.png')
        async def until(js, timeout=25.0, what=None, quiet=False):
            t = 0.0
            while t < timeout:
                try:
                    if await E(js): return True
                except Exception:
                    pass
                await pg.wait_for_timeout(100); t += 0.1
            if not quiet:
                s = await st()
                print('    timeout:', what or js, json.dumps(s, ensure_ascii=False), json.dumps(await E(f"{U}.logs.slice(-6)"), ensure_ascii=False))
            return False
        async def key(code, hold=0.09):
            await pg.keyboard.down(code); await pg.wait_for_timeout(int(hold * 1000)); await pg.keyboard.up(code)
            await pg.wait_for_timeout(80)
        async def fps_mark():
            await E("__fps={n:0,t0:performance.now()}")
        async def fps_read(tag):
            f = await E("__fps.n/((performance.now()-__fps.t0)/1000)")
            fps_log.append((tag, round(f, 1)))
            return f
        # 시점만 돌리기 (자리 그대로)
        async def face(yaw, pitch=0.0):
            await E(f"(()=>{{const U={U},p=U.player.pos;U.setPlayer(p.x,p.z,{yaw},{pitch})}})()")
        async def look(x, y, z):
            await E(f"{U}.lookAt({x},{y},{z})"); await pg.wait_for_timeout(150)
        async def aim(id):  # 대상 물건을 바라봄(시점만)
            await E(f"{U}.aim('{id}')"); await pg.wait_for_timeout(200)
            return await E(f"({U}.target||{{}}).id")
        # W를 누른 채, 매 순간 목표 쪽으로 시점만 돌려 걷는다. 1초 넘게 못 움직이면 Stuck.
        async def walk_to(x, z, tol=0.2, timeout=40, pitch=-0.08, brisk=False):
            t0 = time.time(); last = None; last_move = time.time()
            if brisk: await pg.keyboard.down('ShiftLeft')
            await pg.keyboard.down('KeyW')
            try:
                while True:
                    r = await E(f"""(()=>{{const U={U},p=U.player.pos,dx={x}-p.x,dz={z}-p.z,d=Math.hypot(dx,dz);
                        if(d>{tol}) U.setPlayer(p.x,p.z,Math.atan2(-dx,-dz),{pitch});
                        return [p.x,p.z,p.y,d,U.state.paused,U.state.mode]}})()""")
                    px, pz, py, d, paused, mode = r
                    if d <= tol: return (px, pz)
                    if paused or mode != 'play': raise Stuck(f'멈춤/모드 {mode} paused={paused} at ({px:.2f},{pz:.2f})')
                    if last is None or math.hypot(px - last[0], pz - last[1]) > 0.03:
                        last = (px, pz); last_move = time.time()
                    elif time.time() - last_move > 1.2 / WALK_TS:
                        raise Stuck(f'({x},{z})로 가다 ({px:.2f},{pz:.2f}) y={py:.2f}에서 막힘')
                    if time.time() - t0 > timeout: raise Stuck(f'({x},{z}) 시간 초과 at ({px:.2f},{pz:.2f})')
                    await pg.wait_for_timeout(25)
            finally:
                await pg.keyboard.up('KeyW')
                if brisk: await pg.keyboard.up('ShiftLeft')
                await pg.wait_for_timeout(60)
        async def route(pts, **kw):
            for (x, z) in pts: await walk_to(x, z, **kw)
        # 문 앞까지 가서 닫혀 있으면 E로 열고 지나감. into=True면 역무실 안으로
        async def door_pass(into):
            a, b2 = ((8.7, 5.1), (7.75, 5.3)) if into else ((4.6, 4.4), (6.3, 5.3))
            await route([a, b2])
            if not await E(f"{U}.world.officeDoor.isOpen()"):
                await face(math.pi / 2 if into else -math.pi / 2, -0.15)
                await aim('officeDoor'); await key('KeyE'); await pg.wait_for_timeout(700)
            await route([(6.3, 5.3), (4.6, 4.4)] if into else [(7.75, 5.3), (8.7, 5.1)])
        async def use(id, expect_prompt=None, name=None):
            t = await aim(id)
            s = await st()
            ok = t == id and (expect_prompt is None or (s['prompt'] or '').endswith(expect_prompt))
            check(f'{name or id}: 조준 → prompt "{s["prompt"]}"', ok, f'target={t} prompt={s["prompt"]}')
            await key('KeyE')
            return ok
        beat_t0 = {}
        async def beat_wait(beat, timeout):
            ok = await until(f"{U}.state.beat==='{beat}'", timeout, f'비트 {beat}')
            beat_t0[beat] = (time.time(), await E(f"{U}.state.t"))
            return ok
        def beat_done(beat, ok):
            t_real = time.time() - beat_t0[beat][0] if beat in beat_t0 else 0
            beat_times.append((beat, ok, round(t_real, 1)))

        # ═════════ 1. 플레이스루 ═════════
        print('[플레이스루: 실제 index.html, jump 없음]')
        await shot('title')
        check('시작 화면: 근무 시작 버튼 + 콘텐츠 안내', await E("!!document.querySelector('.u-title.on [data-act=start]') && document.querySelector('.t-warn').textContent.includes('고독사')"))
        t_start = time.time()
        await E("document.querySelector('.settings [data-setting=subs]').click()")   # 효과음 자막은 기본 끔(UI r3) → 켜고 시작(소리 자막 확인용)
        await pg.click('[data-act=start]')
        beat_t0['intro'] = (time.time(), 0)
        await pg.wait_for_timeout(300)
        check('근무 시작 → 포인터 락', await E("document.pointerLockElement===document.getElementById('game')"))
        await E(f"{U}.timeScale = 2")
        await until("document.querySelector('.u-cap.on')", 6, '전화벨 소리 자막')
        check('intro: 소리 자막 (전화벨) — 대사와 다른 줄', ((await st())['cap'] or '') == '(전화벨)', str((await st())['cap']))
        early = await E("!!document.querySelector('.u-skip.on')")
        ok = await until(f"{U}.state.beat==='intro' && document.querySelector('.u-skip.on')", 6, '첫 판 건너뛰기 안내')
        check('첫 판에도 intro 3초 뒤부터 "E 길게 눌러 건너뛰기"(처음엔 없음)', ok and not early and await E(f"{U}.state.t") >= 2.9, f'early={early} t={await E(f"{U}.state.t")}')
        await E(f"{U}.timeScale = 6")
        await until("document.querySelector('.u-sub.on') && document.querySelector('.u-sub').textContent.startsWith('[전화]')", 10, '전화 자막')
        await shot('intro-phone')
        s = await st()
        check('intro: [전화] 자막', (s['sub'] or '').startswith('[전화]'), s['sub'])
        await until("document.querySelector('.u-card.on p.on')", 30, '석 달 뒤')
        await shot('intro-card')
        ok = await beat_wait('b0030', 30)
        beat_done('intro', ok)

        # ── 00:30 ──
        await E(f"{U}.timeScale = 1")
        # 선임의 스위치 시범(소리 자막 '딸깍')이 떴을 때 수칙지가 열려 있었나
        await E("window.__demo=null;window.__demoT=setInterval(()=>{const c=document.querySelector('.u-cap.on');if(!__demo&&c&&c.textContent.includes('딸깍'))__demo={clip:document.querySelector('.u-clip').classList.contains('on'),journal:document.querySelector('.u-journal').classList.contains('on')}},30)")
        await pg.wait_for_timeout(1500)   # 페이드인
        await fps_mark()
        ok = await until(f"{U}.state.objective==='수칙지 확인 (Q)'", 12, '선임 대사 뒤 할 일')
        s = await st()
        check('00:30: 할 일 "수칙지 확인 (Q)"가 화면에 뜸', s['uobj'] == '수칙지 확인 (Q)', str(s['uobj']))
        check('00:30: 시계 00:30', await E("document.querySelector('.u-clock').textContent") == '00:30')
        check('00:30: 무전기 idle 보임', s['radio'] == 'idle', s['radio'])
        await shot('b0030')
        try:
            await route([(4.9, 4.2), (6.2, 4.2)])
            t = await aim('radio'); s2 = await st()
            check('무전기 조준 prompt "무전기 (R 송신)"', t == 'radio' and 'R 송신' in (s2['prompt'] or ''), str(s2['prompt']))
            await use('clipboard', '수칙지 보기', '책상 위 수칙지')
            await pg.wait_for_timeout(500)
            check('E → 수칙지 열림', (await st())['clip'])
            await key('KeyQ'); await pg.wait_for_timeout(400)
        except Stuck as e:
            check('00:30 이동', False, str(e))
        await key('KeyQ'); await pg.wait_for_timeout(1200)
        s = await st()
        check('Q → 수칙지 열림(7줄, 빨간 메모)', s['clip'] and await E("document.querySelectorAll('.u-clip .c-rules li').length") == 7 and await E("!!document.querySelector('.u-clip .c-red')"))
        await shot('b0030-clip')
        await key('KeyQ'); await pg.wait_for_timeout(300)
        check('Q 다시 → 수칙지 닫힘', not (await st())['clip'])
        await fps_read('b0030 역무실')
        await E(f"{U}.timeScale = 2")      # 선임이 스위치 시범을 보이고 나갈 때까지(결과와 무관한 기다림)
        beat_done('b0030', await beat_wait('b0040', 14))
        await E(f"{U}.timeScale = 1")
        demo = await E("clearInterval(__demoT), __demo")
        check('00:30: 선임의 스위치 시범이 수칙지·일지에 가리지 않음', demo is not None and not demo['clip'] and not demo['journal'], str(demo))

        # ── 00:40 ──
        s = await st()
        check('00:40: 할 일 "CCTV 2번 확인"', s['uobj'] == 'CCTV 2번 확인', str(s['uobj']))
        await E(f"{U}.timeScale = {WALK_TS}")
        try:
            await route([(4.9, 4.2), (4.4, 2.6)])
            await use('journal', '근무일지 보기', '근무일지')
            await pg.wait_for_timeout(500)
            s = await st()
            check('E → 근무일지 펼침(빨간 이름 6 + 김정수)', s['journal'] and await E("document.querySelectorAll('.u-journal .j-names li.red').length") == 6 and '김정수' in await E("document.querySelector('.u-journal').textContent"))
            await shot('b0040-journal')
            await key('KeyE'); await pg.wait_for_timeout(300)
            check('E → 근무일지 덮음', not (await st())['journal'])
            await use('monitor', 'CCTV 보기', '책상 모니터')
            await pg.wait_for_timeout(500)
            s = await st()
            check('E → CCTV 모드 2번(전체 화면 + 채널 안내)', s['cctv'] == 2 and s['cctvUi'] and '2' in s['cctvUi'], json.dumps(s, ensure_ascii=False))
            check('CCTV 중 prompt/할 일 숨김', s['prompt'] is None and await E("document.getElementById('overlay').classList.contains('is-cctv')"))
            check('00:40 처음 켤 때 CH3(손님)가 0.2초 먼저 스침', await E(f"{U}.logs.some(l=>l[1]==='peek'&&l[2]===3)"))
            check('CCTV 2번에 발권기 옆 사람 형체(faceless)', await E(f"{U}.slots().find(s=>s.name==='ticket').kind==='faceless' && {U}.renderer.onCCTV({U}.game.head('ticket'),2)>0"))
            await fps_mark(); await pg.wait_for_timeout(1000); await fps_read('CCTV 전체 화면')
            await shot('b0040-cctv2-person')
            for ch in (1, 3, 5):
                await key(f'Digit{ch}'); await pg.wait_for_timeout(500)
                s = await st()
                check(f'채널 {ch} 전환', s['cctv'] == ch and str(ch) in (s['cctvUi'] or ''), str(s['cctvUi']))
                await shot(f'b0040-cctv{ch}')
            await key('Digit4'); await pg.wait_for_timeout(200)
            check('4번 키는 무시(4번 화면 없음)', (await st())['cctv'] == 5)
            await key('Digit2')
            await until(f"{U}.game.cctvTime(2) > 1.6", 8)
            await key('KeyE'); await pg.wait_for_timeout(300)
            s = await st()
            check('E → CCTV에서 나옴', s['cctv'] is None and not await E("document.getElementById('overlay').classList.contains('is-cctv')"))
            ok = await until(f"{U}.state.objective==='발권기 옆 확인'", 6)
            check('할 일: 발권기 옆 확인', ok and (await st())['uobj'] == '발권기 옆 확인')
            # 책상 모니터 2×2 (나와서 모니터를 봄)
            await look(6.14, 1.05, 2.5); await pg.wait_for_timeout(600)
            await shot('b0040-monitor2x2')
            # 문 열고 나가기
            await route([(4.6, 4.4), (6.3, 5.3)])
            await face(-math.pi / 2, -0.15)
            await use('officeDoor', '문 열기', '역무실 문')
            await pg.wait_for_timeout(700)
            check('문 열림', await E(f"{U}.world.officeDoor.isOpen()"))
            await fps_mark()
            await route([(7.9, 5.3), (12.2, 5.4), (15.2, 3.4)])
            await look(16.4, 0.55, 0.9); await pg.wait_for_timeout(600)
            ok = await until(f"{U}.slots().find(s=>s.name==='ticket').kind==='extinguisher'", 4, '소화기로 정해짐')
            check('발권기 옆: 비추면 소화기로 정해짐', ok)
            await shot('b0040-extinguisher')
            await fps_read('대합실')
            ok = await until(f"{U}.state.objective==='CCTV 2번 다시 확인'", 6)
            check('할 일: CCTV 2번 다시 확인', ok)
            await route([(12.2, 5.4)]); await door_pass(True); await route([(4.4, 2.6)])
            check('돌아오는 길: 유료 구역 형광등이 한 번 꺼졌다 켜짐(위반 0)', await E(f"{U}.logs.some(l=>l[1]==='paidBlink')") and (await st())['v'] == 0)
            await use('monitor', 'CCTV 보기', '책상 모니터(2)')
            await pg.wait_for_timeout(600)
            check('다시 CCTV 2번 (마지막 채널 기억)', (await st())['cctv'] == 2)
            await shot('b0040-cctv2-empty')
            ok = await beat_wait('b0105', 8)
            beat_done('b0040', ok and (await st())['v'] == 0)
        except Stuck as e:
            check('00:40 이동', False, str(e)); await shot('stuck-b0040'); beat_done('b0040', False)

        # ── 01:05 ──
        try:
            s = await st()
            check('01:05: 할 일 "개찰구 승객 확인"', s['uobj'] == '개찰구 승객 확인', str(s['uobj']))
            check('01:05: CCTV 화면이 이어짐 (2번)', s['cctv'] == 2)
            await key('Digit1'); await pg.wait_for_timeout(600)
            check('CCTV 1번에 취객', await E(f"{U}.renderer.onCCTV({U}.game.head('drunk'),1)>0"))
            await shot('b0105-cctv1-drunk')
            await key('KeyE'); await pg.wait_for_timeout(200)
            await door_pass(False); await route([(12.8, 6.8)])
            await look(13, 1.5, 9.3)
            ok = await until("document.querySelector('.u-sub.on') && document.querySelector('.u-sub').textContent.startsWith('저기요')", 6, '취객 대사')
            check('취객 "저기요… 문 좀 열어 주세요"', ok)
            ok = await until(f"{U}.state.objective==='승객 내보낼지 판단 (수칙 3)'", 8)
            zoomed = await E(f"{U}.logs.some(l=>l[1]==='zoom')")
            check('3m 안에서 얼굴 1초 비춤 → 짧게 당겨 봄 → 할 일 "승객 내보낼지 판단 (수칙 3)"', ok and zoomed and (await st())['uobj'] == '승객 내보낼지 판단 (수칙 3)', f'zoom={zoomed} {(await st())["uobj"]}')
            await shot('b0105-face')
            await route([(8.6, 6.8)])
            await E(f"""window.__minD=99;window.__minT=setInterval(()=>{{const s={U}.slots().find(s=>s.name==='drunk');if(s)__minD=Math.min(__minD,Math.hypot(s.pos[0]-{U}.player.pos.x,s.pos[2]-{U}.player.pos.z))}},40)""")
            await use('emergencyGate', '비상게이트 열기', '비상게이트')
            await pg.wait_for_timeout(400)
            check('비상게이트 열림', await E(f"{U}.world.emergencyGate.isOpen()"))
            await face(-math.pi * 0.75, -0.05)   # 취객이 나오는 쪽(북동)을 봄
            await E(f"{U}.timeScale = 2")
            await until(f"{U}.game.local.out===true", 25, '취객 개찰구 밖으로')
            await pg.wait_for_timeout(1400)
            d = await E("clearInterval(__minT), __minD")
            check('비상게이트 앞에 선 플레이어를 취객이 뚫고 지나가지 않음(0.45m 이상)', d >= 0.45, f'최소 {d:.2f}m')
            await shot('b0105-leave')
            await E("window.__rx=null;clearInterval(window.__rxT);window.__rxT=setInterval(()=>{const r=document.querySelector('.u-radio'),u=document.querySelector('.u-sub.on');if(!__rx&&r&&r.dataset.state==='rx'&&u&&u.textContent.startsWith('[무전]'))__rx=u.textContent},30)")
            ok = await beat_wait('b0140', 30)
            beat_done('b0105', ok and (await st())['v'] == 0)
        except Stuck as e:
            check('01:05 이동', False, str(e)); await shot('stuck-b0105'); beat_done('b0105', False)

        # ── 01:40 ──
        try:
            await E(f"{U}.timeScale = 1")
            # 수신(rx 표시 + [무전] 자막)이 짧아서 느린 기계·--fast에서 폴링이 놓치지 않게: 페이지 안에서 30ms마다 기록
            ok = await until("window.__rx", 10, '무전 수신')
            s = await st()
            check('01:40: 무전 수신 rx 표시 + [무전] 자막', ok, str(await E("window.__rx")))
            if s['radio'] == 'rx': await shot('b0140-rx')
            ok = await until("document.querySelector('.u-sub.on') && document.querySelector('.u-sub').textContent.includes('신입아, 여기야')", 10, '첫 부름')
            check('계단 목소리 자막에 위치 "(계단 아래에서)"', ok and '(계단 아래에서)' in ((await st())['sub'] or ''), str((await st())['sub']))
            check('첫 부름 뒤엔 아직 할 일 없음', (await st())['obj'] is None)
            ok = await until(f"{U}.state.objective==='관제에 확인 (R)'", 16)
            s = await st()
            check('발소리가 체인 앞에서 멈추고 3초 뒤 → idle + 할 일 "관제에 확인 (R)"', ok and s['radio'] == 'idle' and s['uobj'] == '관제에 확인 (R)', json.dumps(s, ensure_ascii=False))
            await pg.keyboard.down('KeyR'); await pg.wait_for_timeout(250)
            s = await st()
            check('R 누름 → tx 표시', s['radio'] == 'tx', s['radio'])
            await shot('b0140-tx')
            await pg.keyboard.up('KeyR')
            ok = await until("document.querySelector('.u-sub.on') && document.querySelector('.u-sub').textContent.includes('그분 석 달 전에')", 12, '관제 응답')
            s = await st()
            check('관제 응답 수신 중 rx', ok and s['radio'] == 'rx', s['radio'])
            await pg.wait_for_timeout(3500)
            s = await st()
            check('관제의 반전 대사가 3.5초 뒤에도 그대로(덮이지 않음)', '퇴사 처리됐는데요' in (s['sub'] or ''), str(s['sub']))
            await shot('b0140-reply')
            await E(f"{U}.timeScale = 3")
            ok = await beat_wait('b0230', 25)
            await E(f"{U}.timeScale = {WALK_TS}")
            beat_done('b0140', ok and (await st())['v'] == 0)
        except Stuck as e:
            check('01:40', False, str(e)); beat_done('b0140', False)

        # ── 02:30 ──
        try:
            ok = await until(f"{U}.state.objective==='역무실로 돌아가기'", 3)
            check('02:30: 밖에 있으면 "역무실로 돌아가기"', ok)
            await door_pass(True)
            ok = await until(f"{U}.world.officeDoor.isLocked() && !{U}.world.officeDoor.isOpen()", 8)
            check('역무실 안 → 문 닫히고 잠김', ok)
            await route([(6.3, 4.5)])
            await look(6.92, 1.3, 4.5)
            ok = await until(f"{U}.game.local.knocking===true", 10, '노크')
            await pg.wait_for_timeout(200)
            check('노크 + 소리 자막', ok and '두드린다' in ((await st())['cap'] or ''), str((await st())['cap']))
            await until("document.querySelector('.u-sub.on') && document.querySelector('.u-sub').textContent.startsWith('계세요')", 6)
            check('할 일 "문 옆 스위치로 불 끄기"', (await st())['uobj'] == '문 옆 스위치로 불 끄기', str((await st())['uobj']))
            await shot('b0230-knock')
            await use('lightSwitch', '불 끄기', '조명 스위치')
            await pg.wait_for_timeout(300)
            check('E → 불 꺼짐', (await st())['light'] is False)
            await look(7.0, 1.1, 5.3)
            s = await st()
            check('잠긴 문 prompt "잠겨 있다"', (s['prompt'] or '').endswith('잠겨 있다'), str(s['prompt']))
            await key('KeyE'); await pg.wait_for_timeout(300)
            check('잠긴 문 E → 안 열림, 알림은 prompt "잠겨 있다" 하나(같은 문구 토스트 없음)', not await E(f"{U}.world.officeDoor.isOpen()") and (await st())['toast'] != '잠겨 있다')
            await shot('b0230-dark')
            await look(6.92, 1.3, 4.5)
            await E(f"{U}.timeScale = 3")      # 노크·대사 사이 기다림(판정은 게임 시각 기준)
            ok = await until(f"{U}.game.local.knocking===false", 40, '노크 멈춤')
            check('knock2 뒤 노크 멈춤', ok)
            s0 = await st()
            ok = await until(f"{U}.state.objective==='불 다시 켜기'", 6, '불 다시 켜기')
            await E(f"{U}.timeScale = 1")
            s = await st()
            gap = await E(f"(()=>{{const a={U}.logs.find(l=>l[1]==='knock stop'),b={U}.logs.find(l=>l[1]==='obj on');return a&&b?+(b[0]-a[0]).toFixed(2):null}})()")
            check('노크가 멈추면 자막 없이 2.5초 정적 → 할 일 "불 다시 켜기"', ok and s0['obj'] is None and '조용해졌다' not in (s0['cap'] or '') and s['uobj'] == '불 다시 켜기' and gap is not None and abs(gap - 2.5) < 0.05, f'gap={gap} {json.dumps(s0, ensure_ascii=False)}')
            await shot('b0230-quiet')
            await use('lightSwitch', '불 켜기', '조명 스위치(켜기)')
            ok = await beat_wait('b0240', 6)
            beat_done('b0230', ok and (await st())['v'] == 0)
            check('그림자가 생겼다가 불 켜면 사라짐', not await E(f"{U}.slots().some(s=>s.name==='shadow')"))
        except Stuck as e:
            check('02:30', False, str(e)); await shot('stuck-b0230'); beat_done('b0230', False)

        # ── 02:40 ──
        s = await st()
        check('02:40: 할 일 "수칙지 확인 (Q)"', s['uobj'] == '수칙지 확인 (Q)', str(s['uobj']))
        await key('KeyQ'); await pg.wait_for_timeout(700)
        check('수칙지 8째 줄(laser)', await E("!!document.querySelector('.u-clip.on .c-extra .laser')"))
        await shot('b0240-fake8')
        await E(f"{U}.timeScale = 1")
        # CH3 컷(2.2초)을 놓치지 않게 페이지 안에서 기록: 화면이 CH3이 된 순간의 손님 자세·자리
        await E(f"window.__cut=null;window.__cutT=setInterval(()=>{{const c=document.querySelector('.u-cctv.on .cc-ch');if(!__cut&&c&&c.textContent.includes('3'))__cut={{pose:{U}.guest().pose,stage:{U}.guest().stage,pos:{U}.guest().pos}}}},20)")
        await E(f"{U}.timeScale = 2"); t6 = await E(f"{U}.state.t")
        await until(f"{U}.state.t - {t6} >= 6", 12, '수칙지 6초')
        await E(f"{U}.timeScale = 1")
        s = await st()
        check('02:40: 수칙지를 닫을 때까지 기다림(6초 뒤에도 열려 있고 끝나지 않음)', s['clip'] and s['beat'] == 'b0240' and not await E("!!document.querySelector('.u-end.on')"), json.dumps(s, ensure_ascii=False))
        check('02:40: 수칙지를 읽는 동안 문은 잠긴 채', await E(f"{U}.world.officeDoor.isLocked()"))
        await key('KeyQ')
        ok = await until("window.__cut", 5, '모니터 CH3')
        if await E("!!document.querySelector('.u-cctv.on')"): await shot('b0240-ch3')
        g3 = await E("clearInterval(__cutT), __cut")
        check('닫으면 → 화면이 저절로 CH3, 손님이 카메라 앞 [31,-6,29.3]에서 정면', ok and g3 and g3['pose'] == 'facing' and g3['stage'] == 0 and g3['pos'] == [31, -6, 29.3], json.dumps(g3))
        ok = await until("document.querySelector('.u-sub.on') && document.querySelector('.u-sub').textContent.includes('김지우 씨')", 12, '손님이 이름을 부름')
        check('소등 → 무음 → 노크 → 손님 자막 "김지우 씨."', ok and await E("document.querySelector('.u-sub').classList.contains('guest')"))
        await shot('b0240-name')
        await E(f"{U}.timeScale = 2")
        ok = await until("document.querySelector('.u-sub.on') && document.querySelector('.u-sub').textContent.includes('지우야')", 25, '셋째 부름')
        sub3 = (await st())['sub'] or ''
        check('셋째 부름 "…지우야." — 노크 없이 문 바로 뒤에서', ok and '문 바로 뒤에서' in sub3 and await E(f"{U}.logs.filter(l=>l[1]==='say'&&l[2]==='senior'&&l[3]==='…지우야.').length===1"), sub3)
        await until(f"{U}.logs.some(l=>l[1]==='end choose')", 6)
        # 고르는 동안: 문을 보면 '문 열기', 다른 데를 보면 없음. 자동 안내 토스트는 없음
        await look(7.0, 1.1, 5.3); await pg.wait_for_timeout(250)
        p_door = (await st())['prompt']
        await look(3.0, 1.4, 2.5); await pg.wait_for_timeout(250)
        p_off = (await st())['prompt']
        check('고르기: 문을 볼 때만 "E 문 열기", 안내 토스트 없음', (p_door or '').endswith('문 열기') and p_off is None and (await st())['toast'] is None, f'{p_door} / {p_off}')
        await shot('b0240-choose')
        await E(f"{U}.timeScale = 3")
        ok = await until(f"{U}.logs.some(l=>l[1]==='end train')", 12, '열차')
        cap = await until("[...document.querySelectorAll('.u-cap')].some(e=>e.textContent.includes('덜컹'))", 6, '덜컹 자막')
        check('문을 열지 않음 → 아래층 열차(trainFar), 소리 자막은 들리는 순간 "(아래층에서 덜컹거리는 소리)"(정체를 먼저 말하지 않음)',
              ok and cap and not await E("[...document.querySelectorAll('.u-cap')].some(e=>e.textContent.includes('열차'))"))
        ok = await until("document.querySelector('.u-end.on')", 16, '끝 카드')
        await E(f"{U}.timeScale = 1")
        await until("document.querySelector('.u-end.ready')", 10, '끝 카드 다 써짐')
        await shot('end')
        s = await st()
        beat_done('b0240', ok and s['v'] == 0)
        check('끝 카드: 위반 0, 결과 줄 없음', ok and s['v'] == 0 and not await E("!!document.querySelector('.e-v, .e-g')"))
        check('끝 카드 제목: 02:40 — 여기까지', await E("document.querySelector('.u-end h2 .num').textContent") == '02:40')
        check('끝 카드 근무일지 훅: 03:15 회송 + 빨간 펜 "타지 마"', await E("document.querySelector('.u-end').textContent.includes('회송') && document.querySelector('.u-end').textContent.includes('타지 마')"))
        check('끝 카드에서 포인터 락 풀림', not await E("!!document.pointerLockElement"))
        tl = await E(f"(()=>{{const L={U}.logs;const f=p=>{{const l=L.find(p);return l?l[0]:null}};return {{read:f(l=>l[1]==='end read'),dark:f(l=>l[1]==='end dark'),k3:f(l=>l[1]==='say'&&l[3]==='김지우 씨.'),k4:f(l=>l[1]==='say'&&l[3]==='…김지우 씨.'),k5:f(l=>l[1]==='say'&&l[3]==='…지우야.'),choose:f(l=>l[1]==='end choose'),train:f(l=>l[1]==='end train'),end:f(l=>l[1]==='beat'&&l[2]==='end')}}}})()")
        if tl.get('read') is not None:
            print('  02:40 타임라인(게임 초):', json.dumps({k: (round(v - tl['read'], 2) if v is not None else None) for k, v in tl.items()}, ensure_ascii=False))
        total = time.time() - t_start
        print(f'  플레이스루 실제 시간 {total:.0f}s, 게임 시간 {s["playT"] if "playT" in s else await E(U + ".state.playT"):.0f}s')

        # ═════════ 2. 위반 → 손님 → 게임오버 → 다시 하기 ═════════
        print('[위반 · 손님 · 게임오버 (실제 페이지)]')
        await until("document.querySelector('.u-end.ready')", 10, '끝 카드 다시 하기 활성')
        await pg.click('.u-end [data-act=again]')
        # intro 건너뛰기: 한 번 본 뒤에는 안내가 바로 보이고, E를 1초 길게 누르면 00:30으로
        ok = await until(f"{U}.state.beat==='intro' && document.querySelector('.u-skip.on')", 4, '건너뛰기 안내')
        check('다시 볼 때 intro에 "E 길게 눌러 건너뛰기"', ok)
        # 부하 중에도 흔들리지 않게 실제 시간 대신 게임 상태로: 누르는 동안 진행(skipP)이 중간값을 지나고, 다 차면 00:30
        await E("window.__skipMid=null;window.__skipT=setInterval(()=>{const p=UNCLAIMED.skipP,v=parseFloat(getComputedStyle(document.querySelector('.u-skip')).getPropertyValue('--v'));if(__skipMid==null&&p>0.25&&p<0.9)__skipMid={p,v}},15)")
        await pg.keyboard.down('KeyE')
        await until("window.__skipMid", 5, '건너뛰기 진행 막대')
        await shot('intro-skip')
        ok = await until(f"{U}.state.beat==='b0030'", 6, 'intro 건너뜀')
        await pg.keyboard.up('KeyE')
        mid = await E("clearInterval(__skipT), __skipMid")
        await pg.wait_for_timeout(300)
        s = await st()
        check('E 길게 → intro 건너뜀(진행 막대가 중간을 지남) → 00:30, 무전기·HUD 그대로', ok and mid and mid['v'] > 0.1 and s['radio'] == 'idle' and not await E("document.querySelector('.u-skip.on')"), f'mid={mid} {json.dumps(s, ensure_ascii=False)}')
        await E(f"{U}.timeScale = 3")
        await until(f"{U}.state.objective==='수칙지 확인 (Q)'", 12)
        await key('KeyQ'); await pg.wait_for_timeout(300); await key('KeyQ')
        await until(f"{U}.state.beat==='b0040'", 14)
        await E(f"{U}.timeScale = 1")
        check('다시 하기(끝 카드) → 처음부터 위반 0', (await st())['v'] == 0)
        await until(f"!{U}.world.officeDoor.isOpen()", 12, '선임이 나가며 문 닫음')   # 선임이 문을 잡고 나가는 중이면 기다림
        await E(f"{U}.timeScale = {WALK_TS}")
        try:
            # 위반 1: 벤치에 앉은 것을 비춤
            await route([(4.6, 4.4), (6.3, 5.3)])
            await face(-math.pi / 2, -0.15); await use('officeDoor', '문 열기', '문(2회차)')
            await pg.wait_for_timeout(600)
            await route([(7.9, 5.3), (12.2, 5.4), (20.5, 3.5)])
            await look(24, 0.75, 0.75)
            ok = await until(f"{U}.state.violations===1", 4, '벤치 위반')
            await pg.wait_for_timeout(50)
            await shot('v1-bench')
            s = await st()
            check('위반 1(벤치를 비춤): 수칙 1', ok and s['struck'] == [1], json.dumps(s, ensure_ascii=False))
            await pg.wait_for_timeout(600)
            g = await E(f"{U}.guest()")
            check('손님 1단계 = 개찰구 안쪽 (16, 8.9)', g['stage'] == 1 and abs(g['pos'][0] - 16) < 0.1, json.dumps(g))
            check('위반 1: 대합실 조명 절반 꺼짐(동쪽), 유료 구역 켜짐', await E(f"{U}.world.zones.concourse.isHalf() && {U}.world.zones.paid.isOn()"))
            await look(16, 1.7, 8.9); await pg.wait_for_timeout(500)
            await shot('v1-guest-gates')
            # 위반 2: 무전 수신 중 R (01:40까지 진행: 발권기 → CCTV → 취객)
            await face(math.pi / 2, 0)
            await route([(12.2, 5.4)]); await door_pass(True); await route([(4.4, 2.6)])
            await use('monitor', 'CCTV 보기', '모니터(2회차)')
            check('처음부터 다시 하면 CCTV는 2번부터', (await st())['cctv'] == 2)
            await key('Digit2')
            await until(f"{U}.state.objective==='발권기 옆 확인'", 6, quiet=True)
            await key('KeyE')
            await door_pass(False); await route([(12.2, 5.4), (15.2, 3.4)])
            await look(17.0, 0.55, 0.9)
            await until(f"{U}.state.objective==='CCTV 2번 다시 확인'", 6)
            kind = await E(f"{U}.slots().find(s=>s.name==='ticket').kind")
            check('위반 1에서 발권기 옆은 사람 형체(faceless/seated)로 정해짐', kind in ('faceless', 'seated'), kind)
            await route([(12.2, 5.4)]); await door_pass(True); await route([(4.4, 2.6)])
            await use('monitor', 'CCTV 보기', '모니터(3회차)')
            await until(f"{U}.state.beat==='b0105'", 8)
            await key('KeyE')
            await door_pass(False); await route([(12.8, 6.8)])
            await look(13, 1.5, 9.3)
            await until(f"{U}.state.objective==='승객 내보낼지 판단 (수칙 3)'", 8)
            await route([(8.0, 6.75)])
            await aim('emergencyGate'); await key('KeyE')
            await E(f"{U}.timeScale = 3")
            await until(f"{U}.state.beat==='b0140'", 30)
            await E(f"{U}.timeScale = 1")
            await until(f"{U}.game.radio.rx===true", 8)
            await key('KeyR', 0.2)
            s = await st()
            check('위반 2(수신 중 R로 대답): 수칙 4', s['v'] == 2 and 4 in s['struck'], json.dumps(s, ensure_ascii=False))
            # 다듬기 A: 위반 2 = 유료 구역 소등 + 대합실 전체 붉은 비상등(창밖 손님이 역광 실루엣으로 보이게)
            check('위반 2: 유료 구역 꺼짐 + 대합실 붉은 비상등', await E(f"!{U}.world.zones.paid.isOn() && {U}.world.zones.concourse.isOn() && {U}.world.zones.concourse.isEmergency()"))
            ok = await until(f"{U}.guest().stage===2", 6, '손님 2단계')
            check('손님 2단계 = 역무실 유리창 밖 (7.45, 2.6)', ok and abs((await E(f"{U}.guest()"))['pos'][2] - 2.6) < 0.1)
            # 역무실로 들어가 창 쪽을 봄
            await door_pass(True); await route([(5.0, 3.0)])
            await look(7.45, 1.7, 2.6); await pg.wait_for_timeout(600)
            await shot('v2-guest-window')
            # 위반 3: 계단 아래로 따라감
            await E(f"{U}.timeScale = 3")
            await until(f"{U}.state.objective==='관제에 확인 (R)'", 10, quiet=True)
            await E(f"{U}.timeScale = {WALK_TS}")
            await door_pass(False); await route([(8.6, 6.6)])
            # 게이트가 열린 채면 지나감, 닫혀 있으면 열기
            if not await E(f"{U}.world.emergencyGate.isOpen()"):
                await aim('emergencyGate'); await key('KeyE'); await pg.wait_for_timeout(600)
            try:
                await route([(8.6, 9.8), (15.5, 13.0), (16, 16.5), (16, 19.4)])
            except Stuck as e:
                if 'dying' not in str(e): raise
        except Stuck as e:
            check('위반 경로 이동', False, str(e)); await shot('stuck-violations')
        ok = await until(f"{U}.state.mode==='dying' || {U}.state.mode==='over'", 5, '게임오버 시작')
        check('위반 3(계단 아래로 따라감) → 게임오버 연출', ok)
        # 다듬기 A: 뭉개짐이 보이게 조명이 켜진 채 collapse 진행 → 0.7쯤 전부 소등
        await until(f"{U}.renderer.fx.collapse>0.3", 4)
        check('게임오버: 뭉개지는 동안 조명 켜짐', await E(f"Object.values({U}.world.zones).some(z=>z.isOn())"))
        await until(f"{U}.renderer.fx.collapse>0.5", 4); await shot('over-collapse')
        await until(f"{U}.renderer.fx.collapse>=0.75", 4)
        check('게임오버: collapse 0.7 넘으면 조명 전부 꺼짐', await E(f"Object.values({U}.world.zones).every(z=>!z.isOn())"))
        await until(f"{U}.guest().stage===3", 8); await pg.wait_for_timeout(1000); await shot('over-scare')
        ok = await until("document.querySelector('.u-over.on')", 10, 'ui.gameOver')
        await pg.wait_for_timeout(3500)
        await shot('over-journal')
        check('게임오버 → 근무일지 페이지 + 김지우', ok and '김지우' in await E("document.querySelector('.o-names').textContent"))
        why = await E("(document.querySelector('.u-over .o-why')||{}).textContent||''")
        check('게임오버: 마지막으로 어긴 수칙 "수칙 4 — …"', '수칙 4' in why, why)
        check('게임오버에서 포인터 락 풀림', not await E("!!document.pointerLockElement"))
        await until("document.querySelector('.u-over.ready')", 6)
        await pg.click('.u-over [data-act=retry]')
        ok = await until(f"{U}.state.mode==='play' && {U}.state.beat==='b0140'", 5, '복원')
        await pg.wait_for_timeout(500)
        s = await st()
        check('다시 하기 → 01:40 시작 체크포인트(그때 위반 1, 수칙 1)', ok and s['v'] == 1 and s['struck'] == [1], json.dumps(s, ensure_ascii=False))
        check('복원: 손님 1단계, 대합실 절반만 꺼짐, 오버레이 닫힘', await E(f"{U}.guest().stage===1 && {U}.world.zones.concourse.isHalf() && {U}.world.zones.paid.isOn()") and not s['panels'])
        check('복원: 포인터 락 다시 잡힘', await E("document.pointerLockElement===document.getElementById('game')"))
        check('복원: 위치가 01:40 시작 자리(개찰구 앞)', s['z'] < 8 and s['x'] > 7, f"{s['x']},{s['z']}")
        await shot('over-restored')
        # 복원 뒤 정상 진행 (기다림은 3배)
        await E(f"{U}.timeScale = 3")
        await until(f"{U}.state.objective==='관제에 확인 (R)'", 25)
        await key('KeyR', 0.2)
        ok = await until(f"{U}.state.beat==='b0230'", 25)
        await E(f"{U}.timeScale = 1")
        check('복원 뒤 01:40 → 02:30 진행', ok and (await st())['v'] == 1)

        # ═════════ 3. 일시정지 · 설정 ═════════
        print('[일시정지 · 설정]')
        await key('Escape'); await pg.wait_for_timeout(500)
        s = await st()
        paused_by = 'esc'
        if not s['paused']:   # 헤드리스에서 Esc가 포인터 락을 먼저 풀 수도
            paused_by = 'none'
        check('Esc → 멈춤 패널', s['paused'] and 'u-pause' in ' '.join(s['panels']), json.dumps(s, ensure_ascii=False))
        check('멈춤: 포인터 락 풀림', not await E("!!document.pointerLockElement"))
        t1 = await E(f"{U}.state.t"); await pg.wait_for_timeout(400); t2 = await E(f"{U}.state.t")
        check('멈춤: 로직 시간 멈춤', t1 == t2)
        check('멈춤: 렌더 건너뜀(마지막 프레임 유지)', await E(f"{U}.game.rendered===false"))
        await shot('pause')
        await key('Escape'); await pg.wait_for_timeout(400)
        s = await st()
        wait_on = await E("!!document.querySelector('.u-wait.on')")
        check('멈춤 메뉴에서 Esc → 메뉴만 닫고 "화면을 클릭하면 계속합니다" 대기(시간 멈춤 그대로)', s['paused'] and 'u-pause' not in ' '.join(s['panels']) and wait_on and await E(f"{U}.state.t") == t2, json.dumps(s, ensure_ascii=False))
        await shot('pause-wait')
        await key('Escape'); await pg.wait_for_timeout(400)
        s = await st()
        check('대기 중 Esc → 멈춤 메뉴 다시(갇히지 않음)', s['paused'] and 'u-pause' in ' '.join(s['panels']) and not await E("!!document.querySelector('.u-wait.on')") and await E(f"{U}.state.t") == t2, json.dumps(s, ensure_ascii=False))
        # 감도
        await E("""(()=>{const i=document.querySelector('.u-pause [data-setting=sens]');i.value='2.0';i.dispatchEvent(new Event('input',{bubbles:true}))})()""")
        check('감도 2.0 → input.sens', await E(f"{U}.game.input.sens") == 2.0)
        check('감도: 페이지 아래 설정과 동기화', await E("document.querySelector('.settings [data-setting=sens]').value") == '2')
        # 소리
        await E("""(()=>{const i=document.querySelector('.u-pause [data-setting=volume]');i.value='0.2';i.dispatchEvent(new Event('input',{bubbles:true}))})()""")
        await pg.wait_for_timeout(200)
        check('멈춤 동안 소리 멈춤(AudioContext suspended)', await E("(()=>{const c=window.UNCLAIMED_AUDIO.ctx;return !c||c.state==='suspended'})()"), str(await E("(window.UNCLAIMED_AUDIO.ctx||{}).state")))
        # 소리 자막 끄기 → 노크·전화벨 자막 안 뜸
        await pg.click('.u-pause [data-setting=subs]')
        await E(f"{U}.game.caption('똑똑똑', 800)"); await pg.wait_for_timeout(100)
        off_ok = not await E("document.querySelector('.u-cap').classList.contains('on')")
        await pg.click('.u-pause [data-setting=subs]')
        await E(f"{U}.game.caption('똑똑똑', 800)"); await pg.wait_for_timeout(100)
        on_ok = await E("document.querySelector('.u-cap.on') && document.querySelector('.u-cap').textContent==='(똑똑똑)'")
        check('소리 자막 설정 끄기/켜기가 노크 자막에 반영', off_ok and on_ok)
        # 새 설정: 깜빡임 줄이기 · 작은 소리 키우기 · 마우스 반전 · 화면 흔들림 → 각 모듈로
        for k in ('reduceFlicker', 'boost', 'invertY'):
            await pg.click(f'.u-pause [data-setting={k}]')
        await E(SET_SHAKE + "('0.2')")
        await pg.wait_for_timeout(150)
        got = await E(f"(()=>{{const U={U},A=window.UNCLAIMED_AUDIO,e=A.engine;return {{rf:U.renderer.reduceFlicker,wf:U.world.reduceFlicker,inv:U.game.input.invertY,boost:e?e.boost:null}}}})()")
        check('설정 → renderer/world.reduceFlicker, input.invertY, audio.setBoost', got['rf'] is True and got['wf'] is True and got['inv'] is True and got['boost'] in (True, None), json.dumps(got))
        for k in ('reduceFlicker', 'boost', 'invertY'):
            await pg.click(f'.u-pause [data-setting={k}]')
        await E(SET_SHAKE + "('1')")
        # 저해상도 끄기
        await pg.click('.u-pause [data-setting=lowres]')
        check('저해상도 끄기 → renderer.fx.lowres=false', await E(f"{U}.renderer.fx.lowres") is False)
        await pg.click('.u-pause [data-act=resume]')
        await pg.wait_for_timeout(500)
        s = await st()
        check('계속하기 → 진행 + 포인터 락', not s['paused'] and await E("document.pointerLockElement===document.getElementById('game')"), json.dumps(s, ensure_ascii=False))
        vol = await E("window.UNCLAIMED_AUDIO.engine ? window.UNCLAIMED_AUDIO.engine.vol.gain.value : -1")   # 멈춤 동안엔 시계가 서 있으므로 이어 한 뒤에
        check('소리 0.2 → 마스터 게인(계속하기 뒤 소리 다시 켜짐)', abs(vol - 0.2) < 0.03 and await E("(window.UNCLAIMED_AUDIO.ctx||{}).state") == 'running', str(vol))
        await shot('lowres-off')
        await fps_mark(); await pg.wait_for_timeout(1500); await fps_read('저해상도 끔')
        await key('Escape'); await pg.wait_for_timeout(400)
        await pg.click('.u-pause [data-setting=lowres]')
        await key('Escape'); await pg.wait_for_timeout(400)          # 메뉴 닫고 대기 → 화면 클릭으로 재개 + 포인터 락
        w = await E("!!document.querySelector('.u-wait.on')") and (await st())['paused']
        await pg.click('#screen', position={'x': 300, 'y': 300}); await pg.wait_for_timeout(400)
        s = await st()
        check('대기 중 화면 클릭 → 포인터 락 걸고 재개', w and not s['paused'] and await E("document.pointerLockElement===document.getElementById('game')"), json.dumps(s, ensure_ascii=False))
        check('저해상도 다시 켜기', await E(f"{U}.renderer.fx.lowres") is True)

        # ═════════ 4. 충돌 · 끼임 (멈춤 → 처음부터 → 00:40에서 손전등 끄고 돌아다님) ═════════
        print('[충돌 · 끼임]')
        await key('Escape'); await pg.wait_for_timeout(400)
        await pg.click('.u-pause [data-act=restart]')
        if await E("!!document.querySelector('.u-pause [data-act=restartYes]') && !document.querySelector('.u-pause .p-confirm').hidden"):
            await pg.click('.u-pause [data-act=restartYes]')   # '처음부터'는 한 번 더 묻는다(UI)
        await E(f"{U}.timeScale = 8")
        await until(f"{U}.state.beat==='b0030'", 30)
        await E(f"{U}.timeScale = 3")
        await until(f"{U}.state.objective==='수칙지 확인 (Q)'", 12)
        await key('KeyQ'); await pg.wait_for_timeout(200); await key('KeyQ')
        await until(f"{U}.state.beat==='b0040'", 14)
        await E(f"{U}.timeScale = 1")
        check('멈춤 → 처음부터 → 위반 0으로 다시', (await st())['v'] == 0)
        await key('KeyF'); await pg.wait_for_timeout(200)
        check('F → 손전등 끔', not (await st())['flash'])
        await E(f"{U}.timeScale = {WALK_TS}")
        # 벽에 부딪혀 멈춘 자리 확인: axis 'x'|'z', 기대값
        async def bump(name, tx, tz, axis, want, tol=0.08):
            try:
                await walk_to(tx, tz, tol=0.05, timeout=20)
                check(f'{name}: 막혀야 하는데 지나감', False)
                return
            except Stuck:
                pass
            s2 = await st()
            got = s2[axis]
            check(f'{name}: {axis}={got} (기대 {want})', abs(got - want) <= tol, f"({s2['x']},{s2['z']})")
        try:
            # CCTV에서 Esc
            await route([(4.9, 4.2), (4.4, 2.6)])
            await aim('monitor'); await key('KeyE'); await pg.wait_for_timeout(400)
            await key('Escape'); await pg.wait_for_timeout(500)
            s2 = await st()
            check('CCTV에서 Esc → CCTV 나옴', s2['cctv'] is None, json.dumps(s2, ensure_ascii=False))
            print(f"    (Esc 뒤 멈춤 패널={s2['paused']}, 포인터 락={await E('!!document.pointerLockElement')})")
            if s2['paused']:
                await pg.click('.u-pause [data-act=resume]'); await pg.wait_for_timeout(300)
            await route([(4.2, 3.0)])
            await bump('역무실 서쪽 벽', -1.0, 3.0, 'x', 0.28)
            await route([(4.9, 4.2), (6.0, 4.0)])
            await bump('역무실 창 아래 벽', 9.0, 4.0, 'x', 6.62)
            await until(f"!{U}.world.officeDoor.isOpen()", 10)
            await route([(6.0, 5.3)])
            await bump('닫힌 역무실 문(안)', 9.0, 5.3, 'x', 6.69)
            await face(-math.pi / 2, -0.15); await aim('officeDoor'); await key('KeyE'); await pg.wait_for_timeout(800)
            await route([(7.75, 5.3), (8.7, 5.1), (8.0, 6.6)])
            # 열린 문짝은 충돌이 없고(143° 젖혀 벽에 붙음) 대합실 쪽 길을 막지 않는다
            try:
                await walk_to(8.0, 3.0, tol=0.15, timeout=12)
                check('열린 문짝: 대합실 쪽 길을 막지 않음', True)
            except Stuck as e:
                check('열린 문짝: 대합실 쪽 길을 막지 않음', False, str(e))
            # 문짝이 쓸고 지나갈 자리에 서서 문을 열어도 끼이지 않고 그대로 걸어 나감
            await route([(8.7, 5.1), (7.45, 5.3)])
            await face(math.pi / 2, -0.1); await aim('officeDoor'); await key('KeyE'); await pg.wait_for_timeout(800)
            check('문 닫힘(밖에서 E)', not await E(f"{U}.world.officeDoor.isOpen()"))
            await E(f"{U}.setPlayer(7.45, 5.6, Math.PI/2, -0.1)")   # 시험 준비만 순간이동: 문짝이 쓸고 지나갈 자리
            await aim('officeDoor'); await key('KeyE'); await pg.wait_for_timeout(1000)
            dopen = await E(f"{U}.world.officeDoor.isOpen()")
            free_now = await E(f"(()=>{{const p={U}.player.pos;return {U}.world.isFree(p.x,p.z,0.28)}})()")
            check('문짝이 플레이어 쪽으로 열려도 겹침 없음', dopen and free_now, f"open={dopen} free={free_now}")
            try:
                await walk_to(7.45, 4.9, timeout=6)
                check('문간에서 역무실로 바로 들어감', True)
            except Stuck as e:
                check('문간에서 역무실로 바로 들어감', False, str(e)); await shot('stuck-door')
            # 개찰구
            await route([(8.7, 5.0), (8.6, 6.5)])
            await bump('닫힌 비상게이트', 8.6, 10.0, 'z', 7.68)
            await route([(13.6, 6.5)])
            await fps_mark()
            await bump('일반 개찰구 통로', 13.6, 10.0, 'z', 7.67)
            await route([(13.0, 6.5)])
            await bump('개찰구 함', 13.0, 10.0, 'z', 7.07)
            await route([(8.6, 6.6)])
            await face(0, -0.3); await aim('emergencyGate'); await key('KeyE'); await pg.wait_for_timeout(900)
            await route([(8.6, 9.8)])
            check('열린 비상게이트 통과', (await st())['z'] > 9.5)
            await fps_read('개찰구')
            # 계단 · 체인
            await route([(15.5, 13.0), (16.0, 16.3)])
            await fps_mark()
            await walk_to(16.0, 19.0)
            s2 = await st()
            check(f'계단 경사 y=-0.6(z-16): z={s2["z"]} y={s2["y"]}', abs(s2['y'] + 0.6 * (s2['z'] - 16)) < 0.02 and s2['y'] < -1.5)
            await bump('계단참 체인 앞', 16.0, 25.0, 'z', 22.12)
            s2 = await st()
            check('계단참 y=-3', abs(s2['y'] + 3) < 0.01)
            await look(16, -2.3, 22.5); await pg.wait_for_timeout(500)
            await key('KeyF'); await pg.wait_for_timeout(400); await shot('chain'); await key('KeyF')
            await fps_read('계단')
            await bump('계단참 서쪽 벽', 12.0, 22.0, 'x', 14.28)
            await route([(16.0, 21.5), (16.0, 15.5)])
            check('계단 올라오면 y=0', abs((await st())['y']) < 0.01)
            await route([(21.25, 15.0)])
            await bump('고장 난 엘리베이터', 21.25, 18.0, 'z', 15.67)
            await route([(22.5, 12.0)])
            await bump('유료 구역 동쪽 벽', 26.0, 12.0, 'x', 23.72)
            await route([(22.5, 13.8), (15.5, 13.8), (8.6, 9.8), (8.6, 6.5), (20.0, 5.6), (28.0, 5.6), (28.4, 4.0)])
            await bump('셔터', 32.0, 4.0, 'x', 29.57)
            await shot('shutter')
            await route([(27.0, 7.0)])
            await bump('화장실 앞 막다른 곳', 27.0, 14.0, 'z', 11.72)
            check('충돌 시험 중 위반 0', (await st())['v'] == 0)
        except Stuck as e:
            check('충돌 시험 이동', False, str(e)); await shot('stuck-collision')

        # ═════════ 5. 프레임 (자리별 fps + 패스별 비용) ═════════
        print('[프레임]')
        await key('KeyF')  # 손전등 켬
        await E("""(()=>{const R=UNCLAIMED.renderer,r=R.renderer;const orig=R.render.bind(R);let n=0,ms=0,last={};
          R.render=(dt,t)=>{r.info.autoReset=false;r.info.reset();const a=performance.now();orig(dt,t);ms+=performance.now()-a;n++;last={calls:r.info.render.calls,tris:r.info.render.triangles}};
          window.__prof=()=>{const o={ms:+(ms/Math.max(1,n)).toFixed(1),...last};n=0;ms=0;return o}})()""")
        prof = {}
        for tag, (x, z, yaw, pitch) in {'역무실': (4.2, 3.4, -math.pi / 2, -0.1), '대합실': (12.0, 5.0, -math.pi / 2, 0),
                                        '개찰구': (13.6, 6.0, 0, 0), '계단': (16.0, 17.5, 0, -0.2)}.items():
            await E(f"{U}.setPlayer({x},{z},{yaw},{pitch})"); await pg.wait_for_timeout(500)
            await E("__prof()"); await fps_mark(); await pg.wait_for_timeout(2000)
            f = await fps_read(tag); prof[tag] = await E("__prof()")
            print(f'  {tag}: {f:.1f} fps, render {prof[tag]}')
        # 원인 가르기 (역무실, 가장 무거운 자리): CCTV 순환 갱신 끔 / 손전등 그림자 끔 → fps 차이
        await E(f"{U}.setPlayer(4.2,3.4,-Math.PI/2,-0.1)"); await pg.wait_for_timeout(400)
        ab = {}
        for tag, on_js, off_js in [('기본', '', ''),
                                   ('CCTV 순환 끔', 'const R=UNCLAIMED.renderer;R.__c=R._cctv;R._cctv=[]', 'const R=UNCLAIMED.renderer;R._cctv=R.__c'),
                                   ('그림자 끔', 'UNCLAIMED.renderer.spot.castShadow=false', 'UNCLAIMED.renderer.spot.castShadow=true')]:
            if on_js: await E(on_js)
            await pg.wait_for_timeout(300); await fps_mark(); await pg.wait_for_timeout(2000)
            ab[tag] = round(await E("__fps.n/((performance.now()-__fps.t0)/1000)"), 1)
            if off_js: await E(off_js)
        bench = await E("""(()=>{let lights=0,shadow=0;UNCLAIMED.renderer.scene.traverse(o=>{if(o.isLight&&!o.isAmbientLight){lights++;if(o.castShadow)shadow++}});return {lights,shadowLights:shadow}})()""")
        bench['역무실 fps'] = ab
        print('  역무실 원인 가르기:', json.dumps(bench, ensure_ascii=False))
        fps_log.append(('원인', bench))
        check(f'라이트 {bench["lights"]}개(≤8), 그림자 라이트 {bench["shadowLights"]}개(=1)', bench['lights'] <= 8 and bench['shadowLights'] == 1)

        # ═════════ 6. 02:40 문을 열면 (가짜 여덟째 줄대로) → 수칙 6 게임오버 ═════════
        print('[02:40 문 열기]')
        await E(f"{U}.logs.length = 0"); await E(f"{U}.jump('b0240')"); await pg.wait_for_timeout(300)
        await key('KeyQ'); await E(f"{U}.timeScale = 3"); await pg.wait_for_timeout(2200); await key('KeyQ')
        await E(f"{U}.setPlayer(6.3, 5.3, -Math.PI/2, -0.05)"); await look(7.0, 1.1, 5.3)
        ok = await until(f"{U}.logs.some(l=>l[1]==='say'&&l[3]==='김지우 씨.')", 20, '첫 부름(문 열기)')
        await pg.wait_for_timeout(250)
        p_early = (await st())['prompt']
        ok = await until(f"{U}.logs.some(l=>l[1]==='end choose')", 20, '셋째 부름 → 철컥') and ok
        await E(f"{U}.timeScale = 1")
        await look(7.0, 1.1, 5.3); await pg.wait_for_timeout(250)
        p_door = (await st())['prompt']
        await E("window.__dg=null;window.__dgT=setInterval(()=>{const g=UNCLAIMED.guest();if(!__dg&&UNCLAIMED.logs.some(l=>l[1]==='gameover scare'))__dg={g,lit:Object.values(UNCLAIMED.world.zones).some(z=>z.isOn()),os:UNCLAIMED.renderer.onScreen(UNCLAIMED.game.head(UNCLAIMED.game.guest.obj))}},20)")
        await key('KeyE')
        ok3 = await until("window.__dg", 6, '문간 손님')
        await pg.wait_for_timeout(300); await shot('b0240-doorway')
        dg = await E("clearInterval(__dgT), __dg")
        ok2 = await until("document.querySelector('.u-over.on')", 20, '게임오버(문 열기)')
        await pg.wait_for_timeout(2500)
        over_txt = await E("document.querySelector('.u-over').textContent")
        await shot('b0240-opened-over')
        check('02:40: 첫 부름 땐 문이 잠김("잠겨 있다") → "…지우야." 뒤 철컥 풀려야 "문 열기"', ok and (p_early or '').endswith('잠겨 있다') and (p_door or '').endswith('문 열기'), f'early={p_early} door={p_door}')
        check('문을 열면 문간 정면에 손님(시야 가운데, 형광등 켜짐)', ok3 and dg and dg['g']['visible'] and dg['g']['pose'] == 'facing' and abs(dg['g']['pos'][0] - 8.0) < 0.05 and dg['lit'] and dg['os'] > 0.7, json.dumps(dg))
        check('문 열기 게임오버 카드: 이유 줄 대신 "본 수칙은 일곱 줄로 되어 있읍니다."', ok2 and '일곱 줄로 되어 있읍니다' in over_txt, over_txt[:120])
        await b.close()

    bad = [e for e in errs]
    check('콘솔 에러/경고 0 (Google Fonts 제외)', not bad, '\n'.join(bad[:10]))
    print('\n[비트별]', json.dumps(beat_times, ensure_ascii=False))
    print('[fps]', json.dumps(fps_log, ensure_ascii=False))
    n_ok = sum(1 for r in results if r[1])
    print(f'\n{n_ok}/{len(results)} 통과')
    sys.exit(0 if n_ok == len(results) else 1)

asyncio.run(main())
