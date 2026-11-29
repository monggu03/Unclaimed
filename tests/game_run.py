#!/usr/bin/env python3
"""Game 담당 자동 진행 테스트 — tests/game.html(가짜 모듈)을 헤드리스 크롬으로 열어
window.UNCLAIMED로 플레이어를 옮기고, 손전등을 돌리고, 실제 키를 눌러 intro → end를 통과시킨다.
그 다음 위반(수칙 1·3·4·6), 경고 선행, 손님 단계 이동, 게임오버 → R/버튼 재시작, 일시정지, 힌트를 확인.
사용: python3 tests/game_run.py [url=http://localhost:8105/tests/game.html] [--shots]
"""
import asyncio, sys, json
from playwright.async_api import async_playwright
import os
CHROME = {'executable_path': '/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {}

URL = next((a for a in sys.argv[1:] if a.startswith('http')), 'http://localhost:8105/tests/game.html')
SHOTS = '--shots' in sys.argv
results = []

def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('  OK  ' if ok else '  FAIL') + f' {name}' + (f'  — {detail}' if detail and not ok else ''))

async def main():
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME,
            args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width': 1000, 'height': 600})
        pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
        pg.on('console', lambda m: errs.append(m.type.upper() + ' ' + m.text) if m.type in ('error', 'warning') and 'GPU stall' not in m.text else None)
        await pg.route('**/fonts.googleapis.com/**', lambda r: r.abort())
        await pg.route('**/fonts.gstatic.com/**', lambda r: r.abort())
        await pg.goto(URL)
        await pg.wait_for_timeout(700)

        E = pg.evaluate
        U = 'window.UNCLAIMED'
        async def until(js, timeout=25.0, what=None):
            t = 0.0
            while t < timeout:
                try:
                    if await E(js): return True
                except Exception as e:
                    pass
                await pg.wait_for_timeout(100); t += 0.1
            dump = await E(f"JSON.stringify({{beat:{U}.state.beat, mode:{U}.state.mode, obj:{U}.state.objective, v:{U}.state.violations, logs:{U}.logs.slice(-6)}})")
            print('    timeout:', what or js, dump)
            return False
        async def key(code, hold=0.08):
            await pg.keyboard.down(code); await pg.wait_for_timeout(int(hold * 1000)); await pg.keyboard.up(code)
            await pg.wait_for_timeout(60)
        async def shot(name):
            if SHOTS: await pg.locator('#screen').screenshot(path=f'shots/game-{name}.png')
        async def state():
            return await E(f"(()=>{{const s={U}.state;return {{beat:s.beat,mode:s.mode,v:s.violations,struck:[...s.struck].sort(),obj:s.objective,cctv:s.cctv,light:s.officeLight,paused:s.paused}}}})()")
        async def aim(id):
            await E(f"{U}.aim('{id}')"); await pg.wait_for_timeout(120)
            return await E(f"({U}.target||{{}}).id")
        subs = lambda: E("MOCK.ui.log.filter(l=>l[0]==='subtitle').map(l=>l[3])")
        aplays = lambda: E("MOCK.audio.log.filter(l=>l[0]==='play').map(l=>l[1])")

        # ───────── 1. 정상 진행 intro → end ─────────
        print('[정상 진행]')
        await pg.click('#start, [data-act=start]')
        await E(f"{U}.timeScale = 6")
        await until(f"{U}.state.beat==='b0030'", 30, 'intro 끝')
        s = await subs()
        check('intro: 전화 대사 6줄', sum(1 for t in s if t) >= 6, str(s))
        check('intro: 석 달 뒤 / 솔고개역, 00:30', await E("MOCK.ui.log.filter(l=>l[0]==='timeCard').map(l=>l[1]).join('|')") == '석 달 뒤|솔고개역, 00:30')
        await E(f"{U}.timeScale = 3")
        await until(f"{U}.state.objective==='수칙지 확인 (Q)'", 15, '선임 대사 뒤 할 일')
        check('b0030: 선임 대사', '…밥은 먹고 다니냐.' in await subs())
        await shot('b0030')
        await key('KeyQ'); await pg.wait_for_timeout(250)
        check('b0030: Q로 수칙지 열림', await E(f"{U}.clip()"))
        st = await E("JSON.stringify(MOCK.ui.state.clipboard.lines.map(l=>l.n))")
        check('수칙지 7줄 (8째 줄 없음)', st == '[1,2,3,4,5,6,7]' and not await E("!!MOCK.ui.state.clipboard.extra"), st)
        await key('KeyQ')
        ok = await until(f"{U}.state.beat==='b0040'", 10)
        check('b0030 → b0040 (수칙지 열고 닫기)', ok)
        check('00:40 차임', 'chime' in await aplays())

        # b0040
        t = await aim('chair')
        check('의자 조준 → 상호작용 대상', t == 'chair', str(t))
        await key('KeyE'); await pg.wait_for_timeout(150)
        check('E → CCTV 2번', (await state())['cctv'] == 2)
        check('CCTV 2번: 발권기 옆에 사람 형체', await E(f"{U}.slots().find(s=>s.name==='ticket').kind") == 'faceless')
        await shot('b0040-cctv')
        await key('Digit3'); await pg.wait_for_timeout(120)
        check('CCTV 채널 3 전환', (await state())['cctv'] == 3)
        await key('Digit2')
        await until(f"{U}.game.cctvTime(2) > 1.6", 8)
        await key('KeyE')
        ok = await until(f"{U}.state.objective==='발권기 옆 확인'", 6)
        check('CCTV 확인 뒤 할 일: 발권기 옆 확인', ok)
        await E(f"{U}.setPlayer(12.4, 3.2, Math.PI/2, 0)")   # 발권기 4.7m, 등 돌린 채
        ok = await until(f"{U}.slots().find(s=>s.name==='ticket').kind==='blob'", 4)
        check('8m 안 + 안 보임 → 덩어리로 바뀜', ok)
        await E(f"{U}.lookAt(17, 0.55, 0.9)")
        ok = await until(f"{U}.slots().find(s=>s.name==='ticket').kind==='extinguisher'", 3)
        check('비추면 정해짐 (위반 0 → 소화기) + decide', ok and 'decide' in await aplays())
        await shot('b0040-extinguisher')
        ok = await until(f"{U}.state.objective==='CCTV 2번 다시 확인'", 6)
        check('할 일: CCTV 2번 다시 확인', ok)
        await E(f"{U}.setPlayer(4.2, 3.4, 0, 0)")
        await aim('chair'); await key('KeyE')
        await until(f"{U}.state.cctv===2", 3)
        ok = await until(f"{U}.state.beat==='b0105'", 8)
        check('b0040 → b0105', ok)
        await shot('b0105-cctv-drunk'); await key('Digit1'); await pg.wait_for_timeout(200); await shot('b0105-cctv1')
        await key('KeyE')

        # b0105
        check('b0105: 취객이 개찰구 안쪽', await E(f"{U}.slots().find(s=>s.name==='drunk').pos.join(',')") == '13,0,9.3')
        await E(f"{U}.setPlayer(13, 6.0, 0, 0)"); await E(f"{U}.lookAt(13, 1.5, 9.3)")
        await until("MOCK.ui.log.some(l=>l[0]==='subtitle' && l[3].startsWith('저기요'))", 6, '취객 대사')
        ok = await until(f"{U}.state.objective==='비상게이트 열어 주기'", 6)
        check('얼굴을 1초 비춤 → 비상게이트 열어 주기', ok)
        await shot('b0105-face')
        await E(f"{U}.setPlayer(8.6, 6.7, 0, 0)")
        t = await aim('emergencyGate'); await key('KeyE')
        check('비상게이트 E로 열기', await E(f"{U}.world.emergencyGate.isOpen()"), str(t))
        ok = await until(f"{U}.state.beat==='b0140'", 25)
        check('취객 나감 + drunkLeave → b0140', ok and '여기 혼자 있어요? …이 역에?' in await subs())
        check('위반 0 유지', (await state())['v'] == 0)

        # b0140
        await until("MOCK.ui.log.some(l=>l[0]==='subtitle' && l[3].includes('승강장 좀'))", 8, '가짜 무전')
        check('가짜 무전 수신 rx 표시', await E("MOCK.ui.log.some(l=>l[0]==='radio'&&l[1]==='rx')"))
        ok = await until(f"{U}.state.objective==='관제에 확인 (R)'", 8)
        check('수신 끝 → 관제 확인 할 일', ok)
        await key('KeyR', 0.3)
        ok = await until(f"{U}.state.beat==='b0230'", 20)
        s = await subs()
        check('R → 관제 호출 → 관제 응답 → b0230', ok and '관제, 여기 솔고개역입니다.' in s and any(x.startswith('솔고개 관제입니다. …김정수') for x in s))
        check('계단 아래 목소리', '신입아, 여기야.' in s)
        check('위반 0 유지 (b0140)', (await state())['v'] == 0)

        # b0230
        ok = await until(f"{U}.state.objective==='역무실로 돌아가기'", 4)
        check('역무실 밖 → 역무실로 돌아가기', ok)
        await E(f"{U}.setPlayer(4.5, 3.4, 0, 0)")
        ok = await until(f"{U}.world.officeDoor.isLocked()", 8)
        check('역무실 안 → 문 잠김', ok)
        await E(f"{U}.setPlayer(6.3, 4.4, -Math.PI/2, 0)")
        t = await aim('lightSwitch')
        check('스위치 조준', t == 'lightSwitch', str(t))
        await until("MOCK.audio.log.some(l=>l[0]==='play'&&l[1]==='knock')", 10, '노크')
        check('노크 직전 무음 0.7초', await E("MOCK.audio.log.some(l=>l[0]==='silence'&&l[1]===0.7)"))
        await until("MOCK.ui.log.some(l=>l[0]==='subtitle' && l[3].startsWith('계세요'))", 4)
        await key('KeyE')
        check('E로 불 끔', (await state())['light'] is False)
        ok = await until(f"{U}.slots().some(s=>s.name==='shadow')", 6)
        check('소등 중 구석에 그림자', ok)
        await shot('b0230-dark')
        ok = await until(f"{U}.game.local.knocking===false", 30, '노크 멈춤')
        check('knock2 뒤 노크 멈춤', ok and any(x.startswith('…손님, 문 좀') for x in await subs()))
        await aim('lightSwitch'); await key('KeyE')
        ok = await until(f"{U}.state.beat==='b0240'", 6)
        check('멈춘 뒤 불 켜기 → b0240', ok)
        check('위반 0 (노크 비트)', (await state())['v'] == 0, str(await state()))

        # b0240
        await key('KeyQ'); await pg.wait_for_timeout(200)
        check('여덟째 줄(laser)이 생김', await E("MOCK.ui.state.clipboard && MOCK.ui.state.clipboard.extra && MOCK.ui.state.clipboard.extra.font==='laser'"))
        ok = await until("MOCK.ui.state.endCard", 12)
        check('수칙지 → 2초 뒤 암전 → endCard', ok and (await state())['beat'] == 'end')
        check('endCard 위반 0', await E("MOCK.ui.state.endCard && MOCK.ui.state.endCard.violations===0"))

        # ───────── 2. 위반 → 손님 → 게임오버 → R 재시작 ─────────
        print('[위반 · 게임오버]')
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0105')")
        await E(f"{U}.timeScale = 3")
        await E(f"{U}.setPlayer(8.6, 6.7, 0, 0)")
        await aim('emergencyGate'); await key('KeyE')       # 얼굴 안 보고 내보냄
        st = await state()
        check('수칙 3 위반 (얼굴 안 보고 내보냄)', st['v'] == 1 and st['struck'] == [3], str(st))
        check('위반 신호: beep + stinger + setViolation(1)', await E("(()=>{const l=MOCK.audio.log.slice(-12).map(x=>x[1]);return l.includes('beep')&&l.includes('stinger')&&l.includes(1)})()"))
        ok = await until(f"{U}.guest().stage===1", 3)
        check('손님 1단계로 (개찰구 안쪽)', ok, json.dumps(await E(f"{U}.guest()")))
        cOff = f"(!{U}.world.zones.concourse.isOn() || !!({U}.world.zones.concourse.isHalf && {U}.world.zones.concourse.isHalf()))"  # SPEC: 절반 소등(실제 world) 또는 소등(가짜)
        check('대합실 조명 꺼짐(절반)', await E(f"{cOff} && {U}.world.zones.paid.isOn()"))
        await until(f"{U}.state.beat==='b0140'", 25)
        await until(f"{U}.game.radio.rx===true", 10, '수신 시작')
        await key('KeyR', 0.2)                                 # 수신 중에 대답
        st = await state()
        check('수칙 4 위반 (수신 중 R)', st['v'] == 2 and 4 in st['struck'], str(st))
        check('유료 구역 조명도 꺼짐', await E(f"!{U}.world.zones.paid.isOn()"))
        ok = await until(f"{U}.guest().stage===2", 3)
        check('손님 2단계로 (유리창 밖)', ok)
        # 보는 동안은 손님이 안 움직임: 유리창 밖 손님을 보고 있게 하고 위반을 하나 더 → 이건 게임오버라서 따로 확인
        await E(f"{U}.setPlayer(16, 18.6, Math.PI, 0)")
        await pg.keyboard.down('KeyW'); await pg.wait_for_timeout(700); await pg.keyboard.up('KeyW')   # 계단 아래로 걸어 내려감
        ok = await until(f"{U}.state.mode==='dying' || {U}.state.mode==='over'", 4)
        check('FOLLOW_Z 넘어감 → 3번째 위반 → 게임오버 연출', ok, str(await E(f"{U}.player.pos")))
        # 새 설계(다듬기 A): 뭉개짐이 보이게 처음엔 조명이 켜진 채 collapse가 진행되고, 0.7쯤에서 전부 꺼짐
        await until(f"{U}.renderer.fx.collapse>=0.75", 6, 'collapse 0.75')
        check('게임오버: collapse 0.7 넘으면 조명 전부 꺼짐', await E(f"Object.values({U}.world.zones).every(z=>!z.isOn())"))
        col = await until(f"{U}.renderer.fx.collapse>=0.99", 6, 'collapse 1')
        ok = await until("MOCK.ui.state.gameOver", 12)
        check('collapse 0→1 → 정적 3초 → 뒤에서 beep → ui.gameOver', col and ok and await E("MOCK.audio.log.some(l=>l[0]==='silence'&&l[1]===3)") and await E("MOCK.audio.log.some(l=>l[1]==='beep'&&l[2]==='pos')"))
        await shot('gameover')
        await key('KeyR')
        ok = await until(f"{U}.state.mode==='play' && {U}.state.beat==='b0140'", 4)
        st = await state()
        check('R → 체크포인트(b0140 시작) 복원', ok and st['v'] == 1 and st['struck'] == [3], str(st))
        check('복원: 손님 1단계, 대합실만 꺼짐(절반)', await E(f"{U}.guest().stage===1 && {cOff} && {U}.world.zones.paid.isOn()"))
        check('복원: 게임오버 화면 닫힘', not await E("MOCK.ui.state.gameOver"))
        ok = await until(f"{U}.state.objective==='관제에 확인 (R)'", 15)
        await key('KeyR', 0.2)
        ok = await until(f"{U}.state.beat==='b0230'", 20) and ok
        check('복원 뒤 다시 진행 가능 (b0140 → b0230)', ok)

        # 버튼으로 재시작
        await E(f"{U}.violate(5); {U}.violate(5)")
        ok = await until("MOCK.ui.state.gameOver", 12)
        await pg.click('#retry')
        ok = await until(f"{U}.state.mode==='play' && {U}.state.beat==='b0230'", 4) and ok
        check('다시 하기 버튼 → b0230 체크포인트', ok and (await state())['v'] == 1)

        # ───────── 3. 수칙 1(벤치) — 경고가 반드시 먼저 ─────────
        print('[경고 선행 · 벤치 · 그림자 · 수칙 6]')
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0040')"); await E(f"{U}.timeScale = 1")
        await E("MOCK.audio.log.length = 0")
        await E(f"{U}.setPlayer(24, 4.2, 0, 0)"); await E(f"{U}.lookAt(24, 0.6, 0.75)")
        ok = await until(f"{U}.slots().find(s=>s.name==='bench').kind==='seated'", 2)
        check('벤치 덩어리 비춤 → 앉은 사람으로 정해짐', ok)
        await until("MOCK.audio.log.some(l=>l[1]==='breath')", 2, '경고')
        st = await state()
        check('0.4초: 경고(숨소리)만, 아직 위반 아님', st['v'] == 0)
        ok = await until(f"{U}.state.violations===1", 3.5)   # 벤치 위반은 2초(다듬기 A: 처음 하는 사람이 억울하지 않게)
        order = await E("MOCK.audio.log.map(l=>l[1]).filter(n=>n==='breath'||n==='beep')")
        check('2초: 수칙 1 위반, 경고가 먼저', ok and order[:2] == ['breath', 'beep'] and (await state())['struck'] == [1], str(order))
        await E(f"{U}.setPlayer(20, 4.2, Math.PI, 0)")
        # 비추다 말면 누적이 줄어듦 (억울하지 않게)
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0040')")
        await E(f"{U}.setPlayer(24, 4.2, 0, 0)"); await E(f"{U}.lookAt(24, 0.6, 0.75)")
        await pg.wait_for_timeout(500); await E(f"{U}.lookAt(24, 0.6, 8)"); await pg.wait_for_timeout(900)
        await E(f"{U}.lookAt(24, 0.6, 0.75)"); await pg.wait_for_timeout(500); await E(f"{U}.lookAt(24, 0.6, 8)")
        await pg.wait_for_timeout(300)
        check('짧게 두 번 스치면 위반 아님', (await state())['v'] == 0)

        # 수칙 6 + 그림자(수칙 1)
        await E(f"{U}.fresh()"); await E(f"{U}.setPlayer(4.5, 3.4, -Math.PI/2, 0)"); await E(f"{U}.jump('b0230')")
        await E(f"{U}.setPlayer(4.5, 3.4, -Math.PI/2, 0)"); await E(f"{U}.timeScale = 2")
        ok = await until(f"{U}.state.violations===1", 15)
        check('노크 뒤 8초 넘게 불 켜 둠 → 수칙 6 위반', ok and (await state())['struck'] == [6])
        await E(f"{U}.setPlayer(6.3, 4.4, -Math.PI/2, 0)"); await aim('lightSwitch'); await key('KeyE')
        ok = await until(f"{U}.slots().some(s=>s.name==='shadow')", 6)
        check('불 끄면 그림자 생김(안 볼 때)', ok)
        await E(f"{U}.timeScale = 1"); await E("MOCK.audio.log.length = 0")
        await E(f"{U}.setPlayer(3.0, 4.0, 0, 0)"); await E(f"{U}.lookAt(0.6, 1.3, 5.4)")
        ok = await until(f"{U}.state.violations===2", 3)
        order = await E("MOCK.audio.log.map(l=>l[1]).filter(n=>n==='breath'||n==='beep')")
        check('그림자를 비춤 → 경고 후 수칙 1 위반', ok and order[:2] == ['breath', 'beep'] and 1 in (await state())['struck'], str(order))
        await shot('b0230-shadow')

        # ───────── 4. 일시정지 · 힌트 · 문 잠김 · 무전 대기 응답 ─────────
        print('[기타]')
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0105')"); await E(f"{U}.timeScale = 1")
        t0 = await E(f"{U}.state.t")
        await key('Escape'); await pg.wait_for_timeout(500)
        t1 = await E(f"{U}.state.t"); await pg.wait_for_timeout(300); t2 = await E(f"{U}.state.t")
        check('Esc → 일시정지 (로직 시간 멈춤)', (await state())['paused'] and t1 == t2)
        await key('Escape'); await pg.wait_for_timeout(300)
        check('Esc → 다시 진행', not (await state())['paused'] and await E(f"{U}.state.t") > t2)
        await E(f"{U}.advance(91)")
        check('90초 진행 없음 → 할 일 깜빡임 + 소리 힌트', await E(f"{U}.logs.some(l=>l[1]==='hint')"))
        await E(f"{U}.setPlayer(4.5, 3.4, 0, 0)"); await E("MOCK.ui.log.length = 0")
        await key('KeyR', 0.15); await E(f"{U}.advance(4)")
        check('평소 R → 관제 대기 응답(controlIdle)', await E("MOCK.ui.log.some(l=>l[0]==='subtitle'&&l[3].startsWith('솔고개 관제입니다. 특이'))"))
        await E(f"{U}.fresh()"); await E(f"{U}.setPlayer(4.5, 3.4, 0, 0)"); await E(f"{U}.jump('b0230')"); await E(f"{U}.setPlayer(4.5, 3.4, 0, 0)")
        await until(f"{U}.world.officeDoor.isLocked()", 8)
        await E(f"{U}.setPlayer(6.3, 5.3, -Math.PI/2, 0)"); t = await aim('officeDoor')
        await key('KeyE')
        check('b0230 동안 문 잠김 (E로 안 열림)', t == 'officeDoor' and not await E(f"{U}.world.officeDoor.isOpen()"), str(t))
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0040')")
        await E(f"{U}.setPlayer(6.3, 5.3, -Math.PI/2, 0)"); await aim('officeDoor'); await key('KeyE')
        check('평소엔 문 E로 열림', await E(f"{U}.world.officeDoor.isOpen()"))
        await key('KeyC'); await E(f"{U}.advance(0.6)")
        check('C 웅크리기 → 눈높이 1.05', abs(await E(f"{U}.player.eye") - 1.05) < 0.02)
        await key('KeyF')
        check('F 손전등 끄기', await E(f"!{U}.renderer.flashlight.on && !{U}.state.flashlight"))

        await b.close()

    bad = [e for e in errs]
    check('콘솔 에러/경고 0', not bad, '\n'.join(bad[:10]))
    n_ok = sum(1 for r in results if r[1])
    print(f'\n{n_ok}/{len(results)} 통과')
    sys.exit(0 if n_ok == len(results) else 1)

# ───────── 실제 모듈 섞어 띄우기 (스모크): --real render,ui,audio[,world,props] ─────────
async def smoke(real):
    errs = []
    url = URL.split('?')[0] + '?real=' + real
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME,
            args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width': 1000, 'height': 600})
        pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
        pg.on('console', lambda m: errs.append(m.type.upper() + ' ' + m.text) if m.type in ('error', 'warning') and 'GPU stall' not in m.text else None)
        await pg.route('**/fonts.googleapis.com/**', lambda r: r.abort())
        await pg.route('**/fonts.gstatic.com/**', lambda r: r.abort())
        await pg.goto(url); await pg.wait_for_timeout(1200)
        E = pg.evaluate; U = 'window.UNCLAIMED'
        tag = real.replace(',', '-')
        sel = '[data-act=start]' if 'ui' in real else '#start'
        await pg.click(sel); await E(f"{U}.timeScale = 8"); await pg.wait_for_timeout(500)
        await pg.locator('#screen').screenshot(path=f'shots/game-real-{tag}-intro.png')
        for _ in range(60):
            if await E(f"{U}.state.beat") == 'b0030': break
            await pg.wait_for_timeout(250)
        await E(f"{U}.timeScale = 1"); await pg.wait_for_timeout(1800)
        await pg.locator('#screen').screenshot(path=f'shots/game-real-{tag}-b0030.png')
        await pg.keyboard.press('KeyQ'); await pg.wait_for_timeout(600)
        await pg.locator('#screen').screenshot(path=f'shots/game-real-{tag}-clip.png')
        await pg.keyboard.press('KeyQ')
        await E(f"{U}.jump('b0040')"); await E(f"{U}.aim('chair')"); await pg.wait_for_timeout(300)
        await pg.keyboard.press('KeyE'); await pg.wait_for_timeout(900)
        await pg.locator('#screen').screenshot(path=f'shots/game-real-{tag}-cctv.png')
        await pg.keyboard.press('KeyE')
        await E(f"{U}.violate(1)"); await pg.wait_for_timeout(100)
        await pg.locator('#screen').screenshot(path=f'shots/game-real-{tag}-violate.png')
        await pg.wait_for_timeout(400)
        await pg.keyboard.press('KeyJ')
        await E(f"{U}.violate(2); {U}.violate(4)"); await E(f"{U}.timeScale = 2")
        for _ in range(60):
            if await E(f"{U}.state.mode") == 'over': break
            await pg.wait_for_timeout(200)
        await pg.wait_for_timeout(1500)
        await pg.locator('#screen').screenshot(path=f'shots/game-real-{tag}-over.png')
        st = await E(f"JSON.stringify({{beat:{U}.state.beat, mode:{U}.state.mode, v:{U}.state.violations}})")
        await b.close()
    print('state', st)
    print('errors:', errs[:20] if errs else 'none')

if '--real' in sys.argv:
    asyncio.run(smoke(sys.argv[sys.argv.index('--real') + 1]))
else:
    asyncio.run(main())
