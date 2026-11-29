#!/usr/bin/env python3
"""Game 담당 자동 진행 테스트 — tests/game.html(가짜 모듈)을 헤드리스 크롬으로 열어
window.UNCLAIMED로 플레이어를 옮기고, 손전등을 돌리고, 실제 키를 눌러 intro → end를 통과시킨다.
그 다음 위반(수칙 1·3·4·6), 경고 선행, 손님 단계 이동, 게임오버 → R/버튼 재시작, 일시정지, 힌트를 확인.
사용: python3 tests/game_run.py [url=http://localhost:8105/tests/game.html] [--shots]
"""
import asyncio, sys, json, math, time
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
        # 무전·전화 자막(text_part를 포함)이 떠 있는 동안 다른 대사 자막이 덮었나 — 'ok' | 'none' | 덮은 줄 목록
        async def no_overwrite(text_part):
            return await E("""(part=>{const L=MOCK.ui.log.filter(l=>l[0]==='subtitle');
              const i=L.findIndex(l=>(l[3]||'').includes(part)); if(i<0) return 'none';
              const t=L[i][5], ms=L[i][4];
              const bad=L.slice(i+1).filter(l=>l[3]&&l[2]!=='sound'&&l[5]<t+ms-30);
              return bad.length?JSON.stringify(bad.map(b=>[b[3],Math.round(b[5]-t),ms])):'ok'})""" + f"({json.dumps(text_part)})")
        # 게임 로그(state.t 기준)에서 이름이 n인 첫 항목의 시각
        async def log_t(js_pred):
            return await E(f"(()=>{{const l={U}.logs.find(l=>{js_pred});return l?l[0]:null}})()")

        # ───────── 1. 정상 진행 intro → end ─────────
        print('[정상 진행]')
        # 실제 렌더러: flashlight.dip을 감싸 기록(가짜는 dipLog를 이미 가짐)
        await E(f"(()=>{{const R={U}.renderer,f=R.flashlight;if(!R.dipLog&&f&&typeof f.dip==='function'){{R.dipLog=[];const o=f.dip.bind(f);f.dip=(d,s)=>{{R.dipLog.push([d,s]);return o(d,s)}}}}}})()")
        await pg.click('#start, [data-act=start]')
        await pg.wait_for_timeout(400)
        h0 = await E("MOCK.ui.state.skipHint")
        ok = await until(f"MOCK.ui.state.skipHint===0", 6, '첫 판 건너뛰기 안내')
        bt = await E(f"{U}.logs.find(l=>l[1]==='beat'&&l[2]==='intro')[0]")
        ht = await E(f"{U}.state.t")
        check('첫 판: 건너뛰기 안내가 처음엔 없고 intro 3초 뒤부터 보임', h0 is None and ok and 2.9 <= ht - bt <= 3.6, f'h0={h0} ok={ok} dt={ht - bt:.2f}')
        check('intro 검은 화면이 다 덮는 동안 렌더 건너뜀', await E(f"{U}.game.rendered===false"))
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
        seq = await E("MOCK.ui.log.filter(l=>l[0]==='cctv').map(l=>l[1])")
        check('00:40 처음 켤 때 CH3(승강장)가 잡음과 함께 먼저 스침 → CH2', seq[:2] == [3, 2] and await E(f"{U}.logs.some(l=>l[1]==='peek')"), str(seq))
        check('CCTV 2번: 발권기 옆에 사람 형체', await E(f"{U}.slots().find(s=>s.name==='ticket').kind") == 'faceless')
        await shot('b0040-cctv')
        await key('Digit3'); await pg.wait_for_timeout(120)
        check('CCTV 채널 3 전환', (await state())['cctv'] == 3)
        await key('Digit2')
        await until(f"{U}.game.cctvTime(2) > 1.6", 8)
        check('CCTV 안에서 확인 끝 → 토스트 "확인 완료 — 나가기 [E]"', await E("MOCK.ui.log.some(l=>l[0]==='toast'&&l[1]==='확인 완료 — 나가기 [E]')"))
        await key('KeyE')
        ok = await until(f"{U}.state.objective==='발권기 옆 확인'", 6)
        check('CCTV 확인 뒤 할 일: 발권기 옆 확인', ok)
        await E(f"{U}.setPlayer(12.4, 3.2, Math.PI/2, 0)")   # 발권기 4.7m, 등 돌린 채
        await E(f"{U}.timeScale = 0")
        seenT = await E(f"{U}.game.local.cctvSeenT"); tnow = await E(f"{U}.state.t")
        await E(f"{U}.advance({max(0.5, 19.0 - (tnow - seenT)):.2f})")
        k19 = await E(f"{U}.slots().find(s=>s.name==='ticket').kind")
        await E(f"{U}.advance(1.5)")
        k21 = await E(f"{U}.slots().find(s=>s.name==='ticket').kind")
        await E(f"{U}.timeScale = 3")
        check('CCTV로 본 사람은 20초 동안 그대로 → 그 뒤 안 볼 때 덩어리로', k19 == 'faceless' and k21 == 'blob', f'19초 {k19}, 21초 {k21}')
        await E(f"{U}.lookAt(17, 0.55, 0.9)")
        ok = await until(f"{U}.slots().find(s=>s.name==='ticket').kind==='extinguisher'", 3)
        check('비추면 정해짐 (위반 0 → 소화기) + decide', ok and 'decide' in await aplays())
        await shot('b0040-extinguisher')
        ok = await until(f"{U}.state.objective==='CCTV 2번 다시 확인'", 6)
        check('할 일: CCTV 2번 다시 확인', ok)
        check('비추면 정해지는 순간 손전등이 반드시 한 번 어두워짐 dip(0.3, 0.15)', await E(f"JSON.stringify({U}.renderer.dipLog||[]).includes('[0.3,0.15]')"), str(await E(f"{U}.renderer.dipLog")) + ' (실제 렌더러면 dip 기록을 위에서 엿봄)')
        await E(f"{U}.setPlayer(10.5, 4.5, Math.PI/2, 0)")   # 돌아오는 길(대합실 서쪽)
        ok = await until(f"{U}.logs.some(l=>l[1]==='paidBlink')", 4, '유료 구역 깜빡임')
        await pg.wait_for_timeout(100)
        check('돌아오는 길: 유료 구역 형광등이 1.5초 꺼짐(위반 무관)', ok and (await state())['v'] == 0)
        await E(f"{U}.setPlayer(4.2, 3.4, 0, 0)")
        await aim('chair'); await key('KeyE')
        await until(f"{U}.state.cctv===2", 3)
        ok = await until(f"{U}.state.beat==='b0105'", 8)
        check('b0040 → b0105', ok)
        await shot('b0105-cctv-drunk'); await key('Digit1'); await pg.wait_for_timeout(200); await shot('b0105-cctv1')
        await key('KeyE')

        # b0105
        check('b0105: 취객이 개찰구 안쪽', await E(f"{U}.slots().find(s=>s.name==='drunk').pos.join(',')") == '13,0,9.3')
        await E(f"{U}.setPlayer(13, 4.6, 0, 0)"); await E(f"{U}.lookAt(13, 1.5, 9.3)")   # 4.7m: 비춰도 확인 아님
        await until("MOCK.ui.log.some(l=>l[0]==='subtitle' && l[3].startsWith('저기요'))", 6, '취객 대사')
        await pg.wait_for_timeout(800)
        far = await E(f"{U}.game.local.checked")
        await E(f"window.__fovMin=99;window.__fovT=setInterval(()=>{{__fovMin=Math.min(__fovMin,{U}.renderer.camera.fov)}},5)")
        await E(f"{U}.setPlayer(13, 6.6, 0, 0)"); await E(f"{U}.lookAt(13, 1.5, 9.3)")   # 2.7m
        ok = await until(f"{U}.logs.some(l=>l[1]==='zoom')", 4, '얼굴 확인 당겨 보기')
        ok2 = await until(f"{U}.state.objective==='승객 내보낼지 판단 (수칙 3)'", 4)
        await pg.wait_for_timeout(400)
        fov_min = await E("clearInterval(__fovT), __fovMin")
        fov_end = await E(f"{U}.renderer.camera.fov")
        gap = await E(f"(()=>{{const z={U}.logs.find(l=>l[1]==='zoom'),o={U}.logs.find(l=>l[1]==='objective'&&l[2]==='승객 내보낼지 판단 (수칙 3)');return z&&o?+(o[0]-z[0]).toFixed(2):null}})()")
        check('수칙 3: 3m 밖에선 확인 아님 → 3m 안 1초 → 짧게 당겨 봄(fov↓ 뒤 복귀) → 그다음 중립 할 일', far is False and ok and fov_min < 60 and abs(fov_end - 70) < 0.01 and ok2 and gap is not None and gap >= 1.2,
              f'far={far} zoom={ok} fovMin={fov_min} fovEnd={fov_end} obj={ok2} gap={gap}')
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
        check('가짜 무전 순간 환경음 바닥 끔(hush)', await E("MOCK.audio.log.some(l=>l[0]==='hush'&&l[1]===true)"))
        fake = await E("(()=>{const L=MOCK.audio.log;const i=L.findIndex(l=>l[0]==='voice'&&(l[2]||'').includes('승강장 좀'));if(i<0)return null;const j=L.findIndex((l,k)=>k>i&&l[0]==='voice');return {fake:L[i][4]==='fake',radio:L[i][3]==='radio',out:L.slice(i,j<0?undefined:j).some(l=>l[1]==='radioOut')}})()")
        check('가짜 무전: voice({fake:true}) + 닫히는 칙(radioOut) 없음', fake and fake['fake'] and fake['radio'] and not fake['out'], json.dumps(fake))
        ok = await until(f"{U}.state.objective==='관제에 확인 (R)'", 12)
        nv = await E("MOCK.ui.log.filter(l=>l[0]==='subtitle'&&l[3]==='신입아, 여기야.').length")
        dt_obj = await E(f"(()=>{{const l={U}.logs.find(l=>l[1]==='obj call');return l?+(l[0]-{U}.game.local.stepsEndT).toFixed(2):null}})()")
        check('할 일 "관제에 확인 (R)"은 발소리가 체인 앞에서 멈추고 3초 뒤(둘째 부름 전)', ok and nv == 1 and dt_obj is not None and abs(dt_obj - 3) < 0.1, f'부름 {nv}번, {dt_obj}초')
        check('계단 아래 목소리 자막에 위치 "(계단 아래에서)"', await E("MOCK.ui.log.some(l=>l[0]==='subtitle'&&l[3]==='신입아, 여기야.'&&l[6]==='계단 아래에서')"))
        steps = await E("(()=>{const L=MOCK.audio.log.filter(l=>l[0]==='play');const i=L.findIndex(l=>l[1]==='radioIn');return L.slice(i).filter(l=>(l[1]==='stepOther'&&l[4]<-1.5)||l[1]==='chain').map(l=>l[1])})()")   # 계단 아래(y<-1.5) 발소리만
        check('부름 사이: 발소리 3걸음이 올라와 체인 앞에서 멈춤 → 체인 덜컥 + world.chain.shake()', steps[:4] == ['stepOther', 'stepOther', 'stepOther', 'chain'] and await E(f"{U}.logs.filter(l=>l[1]==='chain shake').length===1 || typeof ({U}.world.chain||{{}}).shake!=='function'"), str(steps) + ' shake=' + str(await E(f"typeof ({U}.world.chain||{{}}).shake")))
        ok = await until("MOCK.ui.log.filter(l=>l[0]==='subtitle'&&l[3]==='신입아, 여기야.').length>=2", 10, '둘째 부름')
        check('둘째 부름부터 위치 "(체인 앞에서)"', ok and await E("MOCK.ui.log.filter(l=>l[0]==='subtitle'&&l[3]==='신입아, 여기야.')[1][6]==='체인 앞에서'"))
        await key('KeyR', 0.3)
        ok = await until(f"{U}.state.beat==='b0230'", 25)
        s = await subs()
        check('R → 관제 호출 → 관제 응답 → b0230', ok and '관제, 여기 솔고개역입니다.' in s and any(x.startswith('솔고개 관제입니다. …김정수') for x in s))
        r = await no_overwrite('퇴사 처리됐는데요')
        check('관제의 반전 대사가 다른 대사에 덮이지 않음', r == 'ok', r)
        tr = await log_t("l[1]==='say'&&(l[3]||'').includes('퇴사')"); tb = await log_t("l[1]==='beat'&&l[2]==='b0230'")
        check('반전 대사를 다 읽은 뒤에 02:30으로', tr is not None and tb is not None and tb - tr > 4.5, f'{tr}→{tb}')
        check('01:40 끝 → 환경음 되돌림(hush false)', await E("MOCK.audio.log.some(l=>l[0]==='hush'&&l[1]===false)"))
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
        check('역무실에 들어온 뒤 체크포인트(다시 할 때 덜 걷게)', await E(f"{U}.logs.some(l=>l[1]==='checkpoint'&&l[2]==='b0230') && {U}.state.checkpoint.player.x < 7"))
        await until("MOCK.audio.log.some(l=>l[0]==='play'&&l[1]==='knock')", 10, '노크')
        check('노크 직전 무음 0.7초', await E("MOCK.audio.log.some(l=>l[0]==='silence'&&l[1]===0.7)"))
        await until("MOCK.ui.log.some(l=>l[0]==='subtitle' && (l[3]||'').startsWith('계세요'))", 4)
        check('할 일 "문 옆 스위치로 불 끄기"', (await state())['obj'] == '문 옆 스위치로 불 끄기', str((await state())['obj']))
        ok = await until("MOCK.audio.log.some(l=>l[0]==='play'&&l[1]==='handle')", 4, '문손잡이')
        check('노크1 4초 뒤 문손잡이 덜컥(handle, 위치)', ok and await E("MOCK.audio.log.some(l=>l[1]==='handle'&&l[2]==='pos')"))
        n0 = await E("MOCK.audio.log.filter(l=>l[1]==='stepOther').length")
        await key('KeyE')
        check('E로 불 끔', (await state())['light'] is False)
        ok = await until(f"MOCK.audio.log.filter(l=>l[1]==='stepOther').length > {n0}", 3, '구석 발소리')
        cv = await E(f"MOCK.audio.log.filter(l=>l[1]==='stepOther').slice({n0})[0][5]")
        check('소등 직후 역무실 구석에서 발소리 한 번(volume 1.4)', ok and cv == 1.4, str(cv))
        check('소등 → audio.hush(true, 0.25)', await E("MOCK.audio.log.some(l=>l[0]==='hush'&&l[1]===true&&l[2]===0.25)"))
        ok = await until(f"{U}.slots().some(s=>s.name==='shadow')", 6)
        check('소등 중 구석에 그림자', ok)
        await shot('b0230-dark')
        await until("MOCK.ui.log.some(l=>l[0]==='subtitle' && (l[3]||'').startsWith('…손님, 문 좀'))", 30, 'knock2')
        n1 = await E("MOCK.audio.log.filter(l=>l[1]==='stepOther').length")
        ok = await until(f"{U}.game.local.knocking===false", 12, '노크 멈춤')
        n2 = await E("MOCK.audio.log.filter(l=>l[1]==='stepOther').length")
        check('knock2 뒤 문→창 쪽으로 발소리 3걸음, 그다음 노크 멈춤', ok and n2 - n1 == 3, f'{n2 - n1}걸음')
        o_now = (await state())['obj']
        ok = await until(f"{U}.state.objective==='불 다시 켜기'", 4, '불 다시 켜기')
        gap = await E(f"(()=>{{const a={U}.logs.find(l=>l[1]==='knock stop'),b={U}.logs.find(l=>l[1]==='obj on');return a&&b?+(b[0]-a[0]).toFixed(2):null}})()")
        quiet = await E("!MOCK.ui.log.some(l=>l[0]==='subtitle'&&l[2]==='sound'&&(l[3]||'').includes('조용해졌다'))")
        check('노크가 멈추면 자막 없이 정적 2.5초 → 그다음 할 일 "불 다시 켜기"', ok and o_now is None and quiet and gap is not None and abs(gap - 2.5) < 0.05, f'멈춘 순간 할 일={o_now} 정적={gap}초 자막없음={quiet}')
        await pg.wait_for_timeout(4000)   # 게임 시간 12초: 예전 제한(10초)이면 위반
        check('멈춘 뒤 12초가 지나도 아직 위반 아님(제한 20초)', (await state())['v'] == 0)
        n3 = await E("MOCK.audio.log.filter(l=>l[1]==='stepOther').length")
        await aim('lightSwitch'); await key('KeyE')
        ok = await until(f"{U}.state.beat==='b0240'", 6)
        away = await E(f"MOCK.audio.log.filter(l=>l[1]==='stepOther').slice({n3}).map(l=>[l[5],l[6]])")
        far_ok = len(away) == 3 and all(away[i][0] > away[i + 1][0] for i in range(2)) and all(away[i][1][0] < away[i + 1][1][0] for i in range(2)) and away[0][1][0] > 7
        check('불을 다시 켜면 창밖 발소리 3걸음이 점점 멀어짐 → b0240', ok and far_ok, json.dumps(away))
        check('불을 켜면 환경음 되돌림(hush false)', await E("(()=>{const L=MOCK.audio.log.filter(l=>l[0]==='hush');return L.length&&L[L.length-1][1]===false})()"))
        check('위반 0 (노크 비트)', (await state())['v'] == 0, str(await state()))
        check('02:40 수칙지를 읽는 동안 문은 잠긴 채', await E(f"{U}.world.officeDoor.isLocked()"))

        # b0240
        await key('KeyQ'); await pg.wait_for_timeout(200)
        check('여덟째 줄(laser)이 생김', await E("MOCK.ui.state.clipboard && MOCK.ui.state.clipboard.extra && MOCK.ui.state.clipboard.extra.font==='laser'"))
        await pg.wait_for_timeout(3000)   # 게임 시간 9초
        check('02:40: 수칙지를 닫을 때까지 기다림(열어 둔 채 9초 — 아직 안 끝남)', await E(f"{U}.clip()") and not await E("MOCK.ui.state.endCard") and (await state())['beat'] == 'b0240')
        a0 = await E("MOCK.audio.log.length")
        await key('KeyQ')
        ok = await until(f"{U}.logs.some(l=>l[1]==='cut'&&l[2]===3)", 4, '모니터 CH3')
        g3 = await E(f"{U}.guest()")
        cam3 = await E("Math.hypot(31-22, -6+1.78+3.6, 29.3-31.4)")
        check('닫으면 → 모니터가 저절로 CH3, 손님이 카메라 앞 [31,-6,29.3]에서 정면(facing)', ok and g3['stage'] == 0 and g3['pose'] == 'facing' and g3['pos'] == [31, -6, 29.3] and g3['visible'], json.dumps(g3) + f' 거리 {cam3:.1f}m')
        ok = await until(f"{U}.logs.some(l=>l[1]==='end choose')", 40, '셋째 부름')
        await pg.wait_for_timeout(300)
        # 셋째 부름 뒤: 문을 보면 '문 열기'(안내 토스트 없음)
        await E(f"{U}.setPlayer(6.3, 5.3, -Math.PI/2, 0)"); t = await aim('officeDoor')
        lbl = await E("MOCK.ui.state.prompt")
        await E(f"{U}.lookAt(3, 1.5, 3)"); await pg.wait_for_timeout(150)
        lbl_off = await E("MOCK.ui.state.prompt")
        check('셋째 부름 뒤: 문을 볼 때만 "문 열기" (다른 데를 보면 없음)', t == 'officeDoor' and lbl == '문 열기' and lbl_off is None, f'{t} {lbl} / {lbl_off}')
        ok = await until("MOCK.ui.state.endCard", 30)
        T = await E(f"(()=>{{const L={U}.logs;const f=p=>{{const l=L.find(p);return l?l[0]:null}};return {{read:f(l=>l[1]==='end read'),cut:f(l=>l[1]==='cut'),dark:f(l=>l[1]==='end dark'),k3:f(l=>l[1]==='say'&&l[3]==='김지우 씨.'),k4:f(l=>l[1]==='say'&&l[3]==='…김지우 씨.'),k5:f(l=>l[1]==='say'&&l[3]==='…지우야.'),choose:f(l=>l[1]==='end choose'),train:f(l=>l[1]==='end train'),end:f(l=>l[1]==='beat'&&l[2]==='end')}}}})()")
        print('    02:40 타임라인(게임 초, 수칙지 닫은 때 = 0):', json.dumps({k: (round(v - T['read'], 2) if v is not None and T['read'] is not None else None) for k, v in T.items()}, ensure_ascii=False))
        seq = await E(f"(()=>{{const L=MOCK.audio.log.slice({a0});return L.filter(l=>(l[0]==='play'&&(l[1]==='knock'||l[1]==='trainFar'))||l[0]==='voice'||(l[0]==='hush'&&l[1])).map(l=>l[0]==='voice'?l[1]+':'+l[2]:l[0]==='hush'?'hush:'+l[3]:l[1])}})()")
        want = ['hush:0.12', 'knock', 'guest:김지우 씨.', 'guest:…김지우 씨.', 'senior:…지우야.', 'trainFar']   # 둘째 노크 없음(이름만 다가옴)
        k5 = await E("MOCK.ui.log.find(l=>l[0]==='subtitle'&&l[3]==='…지우야.')")
        k5v = await E("MOCK.audio.log.find(l=>l[0]==='voice'&&l[2]==='…지우야.')")
        gaps = [T['k3'] - T['dark'], T['k4'] - T['k3'], T['k5'] - T['k4']] if None not in (T['dark'], T['k3'], T['k4'], T['k5']) else []
        check('02:40: 무음 → 노크 → "김지우 씨." → (노크 없이) 더 가까이 "…김지우 씨." → 긴 무음 → "…지우야."(선임) → trainFar', seq == want, json.dumps(seq, ensure_ascii=False))
        ul = await E(f"(()=>{{const L=MOCK.audio.log.slice({a0});const k=L.findIndex(l=>l[0]==='voice'&&l[2]==='…지우야.');const u=L.findIndex(l=>l[0]==='play'&&l[1]==='door'&&l[5]===0.7);return k>=0&&u>k?+((L[u][3]-L[k][6])/1000).toFixed(2):null}})()")
        k5d = await E("MOCK.audio.voiceDuration('senior','…지우야.')")
        check('"…지우야." 끝나고 약 0.6초 뒤 문 잠금 풀림 철컥(door, volume 0.7) = 고를 차례', ul is not None and T['choose'] is not None and T['k5'] is not None and abs(T['choose'] - T['k5'] - k5d - 0.6) < 0.05, f'real {ul}s, game {None if T["choose"] is None else round(T["choose"] - T["k5"], 2)} (목소리 {k5d:.2f}s)')
        nch = await E("MOCK.audio.log.filter(l=>l[0]==='play'&&l[1]==='chime').length")
        check('차임은 00:40·01:05·01:40에만(02:30·02:40 시작엔 없음 — 구간 클리어처럼 들리지 않게)', nch == 3, f'chime {nch}번')
        check('셋째 부름: 선임 목소리, 문 바로 뒤(가까운 숨 — audio가 작게 처리)', k5 and k5[1] == 'senior' and k5[6] == '문 바로 뒤에서' and k5v and k5v[5] is not None and k5v[5] <= 1.0, json.dumps([k5, k5v], ensure_ascii=False))
        check('부름 사이 간격이 조금씩 다름(셋째 앞이 가장 긺)', len(gaps) == 3 and len(set(round(x, 1) for x in gaps)) == 3 and gaps[2] == max(gaps), str([round(x, 2) for x in gaps]))
        check('열지 않음: 8초 뒤 trainFar → 어둠 → 끝 카드', ok and T['train'] and T['choose'] and abs(T['train'] - T['choose'] - 8) < 0.1 and T['end'] - T['train'] > 9 and (await state())['beat'] == 'end', json.dumps(T))
        cap = await E("(()=>{const L=MOCK.ui.log.filter(l=>l[0]==='subtitle'&&l[2]==='sound');const r=L.find(l=>l[3]==='아래층에서 덜컹거리는 소리'),d=L.find(l=>l[3]==='아래에서 문 열리는 소리');return {r:!!r,d:!!d,early:L.some(l=>(l[3]||'').includes('열차'))}})()")
        tr = await log_t("l[1]==='end train'")
        check('열차 소리 자막: 정체를 먼저 말하지 않고(\'열차\' 없음) 덜컹·문 열림을 들리는 순간에', cap['r'] and cap['d'] and not cap['early'], json.dumps(cap, ensure_ascii=False))
        check('02:40 동안 자동 안내 토스트 없음', await E("!MOCK.ui.log.slice(MOCK.ui.log.findLastIndex(l=>l[0]==='clipboard.close')).some(l=>l[0]==='toast')"))
        fl = await E("MOCK.audio.log.filter(l=>l[0]==='hush'&&l[1]).map(l=>l[3])")
        check('환경음 바닥: 01:40·02:30은 0.3, 거의 무음(0.12)은 02:40에서만', fl == [0.3, 0.3, 0.12], json.dumps(fl))
        ec = await E("MOCK.ui.state.endCard")
        check('endCard 위반 0 + 근무일지 훅(ENDCARD rows·hook)', ec and ec['violations'] == 0 and ec.get('hook', {}).get('pen') == '타지 마' and ec.get('rows', [{}])[0].get('time') == '02:40', json.dumps(ec, ensure_ascii=False))

        # ───────── 2. 위반 → 손님 → 게임오버 → R 재시작 ─────────
        print('[위반 · 게임오버]')
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0105')")
        await E(f"{U}.timeScale = 3")
        await E(f"{U}.setPlayer(8.6, 6.7, 0, 0)")
        await aim('emergencyGate'); await key('KeyE')       # 얼굴 안 보고 내보냄
        st = await state()
        check('수칙 3 위반 (얼굴 안 보고 내보냄)', st['v'] == 1 and st['struck'] == [3], str(st))
        check('위반 신호: beep + stinger + setViolation(1)', await E("(()=>{const l=MOCK.audio.log.slice(-12).map(x=>x[1]);return l.includes('beep')&&l.includes('stinger')&&l.includes(1)})()"))
        check('어긴 수칙이 보임: ui.ruleBroken(3)', await E("MOCK.ui.log.some(l=>l[0]==='ruleBroken'&&l[1]===3)"))
        ok = await until(f"{U}.guest().stage===1", 3)
        check('손님 1단계로 (개찰구 안쪽)', ok, json.dumps(await E(f"{U}.guest()")))
        await until(f"{U}.state.beat==='b0140'", 25)
        check('위반 뒤 비트 차임: 소리 자막 "(차임이 어긋나게 울린다)"', await E("MOCK.ui.log.some(l=>l[0]==='subtitle'&&l[2]==='sound'&&l[3]==='차임이 어긋나게 울린다')"))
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
        info = await E("MOCK.ui.state.gameOverInfo")
        check('게임오버 info.rule = 마지막으로 어긴 수칙(4), 첫 죽음은 quick 아님', info and info.get('rule') == 4 and not info.get('quick'), json.dumps(info, ensure_ascii=False))
        check('돌아보는 순간 형광등이 잠깐 켜짐(손님 실루엣)', await E(f"{U}.logs.some(l=>l[1]==='gameover scare')"))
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
        await E("MOCK.audio.log.length = 0")
        await E(f"{U}.violate(5); {U}.violate(5)")
        ok = await until("MOCK.ui.state.gameOver", 12)
        info = await E("MOCK.ui.state.gameOverInfo")
        check('두 번째 죽음부터 짧은 연출(info.quick, 정적 1.5초)', ok and info.get('quick') is True and info.get('rule') == 5 and await E("MOCK.audio.log.some(l=>l[0]==='silence'&&l[1]===1.5)"), json.dumps(info, ensure_ascii=False))
        await pg.click('#retry')
        ok = await until(f"{U}.state.mode==='play' && {U}.state.beat==='b0230'", 4) and ok
        check('다시 하기 버튼 → b0230 체크포인트', ok and (await state())['v'] == 1)
        check('다시 하기: 소리 다시 켜기(init) + 남은 소리 끊기(stopAll)', await E("MOCK.audio.log.some(l=>l[0]==='init') && MOCK.audio.log.some(l=>l[0]==='stopAll')"))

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
        await until(f"{U}.state.objective==='문 옆 스위치로 불 끄기'", 10, '불 끄기 할 일')
        await E(f"{U}.timeScale = 0"); await E("MOCK.audio.log.length = 0")
        await E(f"{U}.advance(8.2)")
        urge = await E("MOCK.audio.log.filter(l=>l[1]==='knock').length")
        await E(f"{U}.advance(5.0)")
        v13 = (await state())['v']
        await E(f"{U}.advance(1.0)")
        st = await state()
        await E(f"{U}.timeScale = 2")
        check('첫 노크: 할 일이 뜬 뒤 13초는 괜찮고(8초에 한 번 더 세게 두드림) 14초 넘게 켜 두면 수칙 6 위반', urge == 1 and v13 == 0 and st['v'] == 1 and st['struck'] == [6], f'urge={urge} v13={v13} {st}')
        await E(f"{U}.setPlayer(6.3, 4.4, -Math.PI/2, 0)"); await aim('lightSwitch'); await key('KeyE')
        ok = await until(f"{U}.slots().some(s=>s.name==='shadow')", 6)
        check('불 끄면 그림자 생김(안 볼 때)', ok)
        await E(f"{U}.timeScale = 1"); await E("MOCK.audio.log.length = 0")
        await E(f"{U}.setPlayer(3.0, 4.0, 0, 0)"); await E(f"{U}.lookAt(0.6, 1.3, 5.4)")
        await until("MOCK.audio.log.some(l=>l[1]==='breath')", 2, '그림자 경고')
        check('그림자: 0.4초 경고(숨소리)만, 아직 위반 아님', (await state())['v'] == 1)
        ok = await until(f"{U}.state.violations===2", 4)
        order = await E("MOCK.audio.log.map(l=>l[1]).filter(n=>n==='breath'||n==='beep')")
        check('그림자를 비춤 → 경고 후 2초에 수칙 1 위반', ok and order[:2] == ['breath', 'beep'] and 1 in (await state())['struck'], str(order))
        await shot('b0230-shadow')

        # ───────── 4. 일시정지 · 힌트 · 문 잠김 · 무전 대기 응답 ─────────
        print('[기타]')
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0105')"); await E(f"{U}.timeScale = 1")
        t0 = await E(f"{U}.state.t")
        await key('Escape'); await pg.wait_for_timeout(500)
        t1 = await E(f"{U}.state.t"); await pg.wait_for_timeout(300); t2 = await E(f"{U}.state.t")
        check('Esc → 일시정지 (로직 시간 멈춤)', (await state())['paused'] and t1 == t2)
        check('멈춤 중엔 렌더를 건너뜀', await E(f"{U}.game.rendered===false"))
        await key('Escape'); await pg.wait_for_timeout(300)
        w1 = await E(f"[{U}.state.paused, {U}.state.pauseWait, MOCK.ui.state.pauseWait, {U}.state.t]")
        await key('Escape'); await pg.wait_for_timeout(300)
        w2 = await E(f"[{U}.state.paused, {U}.state.pauseWait, MOCK.ui.state.pauseWait, {U}.state.t]")
        await key('Escape'); await pg.wait_for_timeout(300)
        w3 = await E(f"[{U}.state.paused, {U}.state.pauseWait, MOCK.ui.state.pauseWait, {U}.state.t]")
        check('멈춤 메뉴에서 Esc → 메뉴만 닫고 대기(ui.pauseWait(true), 계속 멈춤) → Esc → 메뉴 다시 → Esc → 대기',
              w1[:3] == [True, True, True] and w2[:3] == [True, False, False] and w3[:3] == [True, True, True] and w1[3] == w2[3] == w3[3] == t2, f'{w1} {w2} {w3} t={t2}')
        await pg.click('#game'); await pg.wait_for_timeout(300)
        check('대기 중 화면 클릭 → 포인터 락 + 다시 진행', not (await state())['paused'] and not await E(f"{U}.state.pauseWait") and await E(f"{U}.state.t") > t2 and await E(f"{U}.game.rendered===true")
              and await E("document.pointerLockElement===document.getElementById('game')"))
        await E(f"{U}.setPlayer(4.5, 3.4, 0, 0)"); await E("MOCK.audio.log.length = 0; MOCK.ui.log.length = 0")
        await E(f"{U}.game.objective({U}.state.objective, {U}.game.A('gatesInside'))")   # 진행 없음 시계를 0부터
        await E(f"{U}.advance(44)")
        h44 = await E(f"{U}.logs.some(l=>l[1]==='hint')")
        await E(f"{U}.advance(1.5)")
        hs = await E(f"(()=>{{const h={U}.logs.find(l=>l[1]==='hint');const st=MOCK.audio.log.find(l=>l[1]==='stepOther'&&l[2]==='pos');return {{h:h||null,st:st?st[6]:null,cap:MOCK.ui.log.some(l=>l[0]==='subtitle'&&l[2]==='sound'&&l[3]==='발소리')}}}})()")
        # 할 일 '개찰구 승객 확인' 목표 = 개찰구 안쪽(13, 9.3): 발소리는 플레이어(4.5, 3.4)에서 그쪽으로 4m 앞
        sx, sz = (hs['st'] or [0, 0])
        dir_ok = hs['st'] is not None and abs(math.hypot(sx - 4.5, sz - 3.4) - 4.0) < 0.05 and (sx - 4.5) * (13 - 4.5) + (sz - 3.4) * (9.3 - 3.4) > 0
        check('45초 진행 없음 → 할 일 깜빡임 + 목표 쪽 4m 앞에서 작은 발소리(소리 자막 "발소리")', not h44 and hs['h'] is not None and dir_ok and hs['cap'], json.dumps(hs, ensure_ascii=False))
        await E(f"{U}.setPlayer(4.5, 3.4, 0, 0)"); await E("MOCK.ui.log.length = 0")
        await key('KeyR', 0.15); await E(f"{U}.advance(4)")
        check('평소 R → 관제 대기 응답(controlIdle)', await E("MOCK.ui.log.some(l=>l[0]==='subtitle'&&l[3].startsWith('솔고개 관제입니다. 특이'))"))
        await E(f"{U}.fresh()"); await E(f"{U}.setPlayer(4.5, 3.4, 0, 0)"); await E(f"{U}.jump('b0230')"); await E(f"{U}.setPlayer(4.5, 3.4, 0, 0)")
        await until(f"{U}.world.officeDoor.isLocked()", 8)
        await E(f"{U}.setPlayer(6.3, 5.3, -Math.PI/2, 0)"); t = await aim('officeDoor')
        nt = await E("MOCK.ui.log.filter(l=>l[0]==='toast').length")
        await key('KeyE'); await key('KeyE')
        nlock = await E("MOCK.audio.log.filter(l=>l[1]==='door'&&l[5]===0.6).length")
        check('b0230 동안 문 잠김 (E로 안 열림) — 알림은 prompt "잠겨 있다" 하나(토스트 없음), 연타해도 딸깍 한 번',
              t == 'officeDoor' and not await E(f"{U}.world.officeDoor.isOpen()") and await E("MOCK.ui.state.prompt") == '잠겨 있다'
              and await E("MOCK.ui.log.filter(l=>l[0]==='toast').length") == nt and nlock == 1, f'{t} toast={nt} lock={nlock}')
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0040')")
        await E(f"{U}.setPlayer(6.3, 5.3, -Math.PI/2, 0)"); await aim('officeDoor'); await key('KeyE')
        check('평소엔 문 E로 열림', await E(f"{U}.world.officeDoor.isOpen()"))
        await key('KeyC'); await E(f"{U}.advance(0.6)")
        check('C 웅크리기 → 눈높이 1.05', abs(await E(f"{U}.player.eye") - 1.05) < 0.02)
        await key('KeyF')
        check('F 손전등 끄기', await E(f"!{U}.renderer.flashlight.on && !{U}.state.flashlight"))

        # ───────── 5. 다듬기 r1: 공정한 수칙 1 · 응시 · 건너뛰기 · 끝맺음 · 안정성 ─────────
        print('[다듬기 r1]')
        # 수칙 1: 6m 밖에서는 비춰도 위반 아님(정해지기는 9m 안), 9m 밖은 정해지지도 않음
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0040')"); await E(f"{U}.timeScale = 1")
        await E(f"{U}.setPlayer(14.8, 3.0, 0, 0)"); await E(f"{U}.lookAt(24, 0.55, 0.75)")
        await pg.wait_for_timeout(1200)
        check('벤치 9.5m: 비춰도 정해지지 않음(9m 밖)', await E(f"{U}.slots().find(s=>s.name==='bench').kind") == 'blob')
        await E(f"{U}.renderer.dipLog && ({U}.renderer.dipLog.length = 0)"); nd0 = await E(f"{U}.logs.filter(l=>l[1]==='decide').length")
        await E(f"{U}.setPlayer(17.5, 4.0, 0, 0)"); await E(f"{U}.lookAt(24, 0.55, 0.75)")
        ok = await until(f"{U}.slots().find(s=>s.name==='bench').kind!=='blob'", 2, '벤치 7.3m 정해짐')
        await pg.wait_for_timeout(100)
        nd = await E(f"{U}.logs.filter(l=>l[1]==='decide').length") - nd0; dl = await E(f"{U}.renderer.dipLog")
        check('벤치 7.3m: 정해짐 + 정해질 때마다 손전등 dip 한 번(확률 아님)', ok and (dl is None or (len(dl) == nd and all(d[0] == 0.3 for d in dl))), f'decide {nd}번, dip {dl}')
        await E(f"{U}.lookAt(24, 1.0, 0.75)"); await pg.wait_for_timeout(2800)
        check('벤치 7.3m: 2.8초 비춰도 위반 아님(6m 밖)', (await state())['v'] == 0)

        # CCTV로 손님을 2.5초 넘게 보면 잡음과 함께 그 카메라를 봄
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0040')")
        await E(f"{U}.setPlayer(4.2, 3.4, 0, 0)"); await aim('chair'); await key('KeyE')
        await until(f"{U}.state.cctv===2", 3); await key('Digit3')
        await pg.wait_for_timeout(1500)
        g0 = await E(f"{U}.guest()")
        check('CCTV 3: 1.5초엔 아직 등 돌림', g0['pose'] in ('back', None) and g0['stage'] == 0, json.dumps(g0))
        await until(f"{U}.logs.some(l=>l[1]==='stare cctv')", 3, 'CCTV 응시')
        g1 = await E(f"{U}.guest()")
        check('CCTV 3을 2.5초 넘게 봄 → 잡음이 지나간 뒤 승강장이 비어 있음', g1['visible'] is False and g1['stage'] == 0, json.dumps(g1))
        await E(f"{U}.timeScale = 0")
        await E(f"{U}.advance(5)")
        still = (await E(f"{U}.guest()"))['visible']          # CH3을 계속 보는 동안은 안 돌아옴
        await key('Digit1'); await E(f"{U}.advance(0.1)")
        await E(f"{U}.advance(13)")
        g13 = (await E(f"{U}.guest()"))['visible']
        await E(f"{U}.advance(2.5)")
        g16 = await E(f"{U}.guest()")
        await E(f"{U}.timeScale = 1")
        check('사라진 손님은 그 자리를 15초 동안 안 볼 때만 돌아옴(13초엔 아직 없음)', still is False and g13 is False and g16['visible'] is True and g16['pose'] == 'back', f'계속 봄={still} 13초={g13} 15초+={json.dumps(g16)}')
        await key('KeyE')
        # 맨눈: 처음 오래 쳐다봐서 깜빡인 뒤 손님이 플레이어를 정면으로
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0040')"); await E(f"{U}.violate(5)")
        await until(f"{U}.guest().stage===1", 3, '손님 1단계')
        await E(f"{U}.setPlayer(19, 5.5, 0, 0)"); await E(f"{U}.lookAt(16, 1.7, 8.9)")
        ok = await until(f"{U}.logs.some(l=>l[1]==='stare')", 4, '맨눈 응시')
        await pg.wait_for_timeout(400)
        g2 = await E(f"{U}.guest()")
        want = await E("Math.atan2(-(19-16), -(5.5-8.9))")
        check('맨눈으로 오래 봄 → 깜빡임 뒤 손님이 플레이어를 정면으로', ok and g2['pose'] == 'facing' and abs(g2['yaw'] - want) < 0.05, f"{json.dumps(g2)} want {want:.3f}")
        # 응시 깜빡임은 비트당 2번까지: 둘째 깜빡임에 사라짐 → 15초 안 보면 돌아옴 → 그 뒤엔 계속 봐도 깜빡이지 않음
        await E(f"{U}.timeScale = 0")
        await E(f"{U}.advance(3.0)")
        g_hid = await E(f"{U}.guest()")
        await E(f"{U}.lookAt(30, 1.5, 4)"); await E(f"{U}.advance(15.5)")      # 다른 데를 봄
        g_back = await E(f"{U}.guest()")
        await E(f"{U}.lookAt(16, 1.7, 8.9)")
        n_st = await E(f"{U}.logs.filter(l=>l[1]==='stare').length")
        await E(f"{U}.advance(8)")
        n_st2 = await E(f"{U}.logs.filter(l=>l[1]==='stare').length")
        g_end = await E(f"{U}.guest()")
        await E(f"{U}.timeScale = 1")
        check('응시 깜빡임 비트당 최대 2번(둘째에 사라짐 → 15초 뒤 돌아옴 → 더는 안 깜빡임)', g_hid['visible'] is False and g_back['visible'] is True and n_st == 2 and n_st2 == 2 and g_end['visible'] is True,
              f"hid={g_hid['visible']} back={g_back['visible']} stares={n_st}->{n_st2} end={g_end['visible']}")

        # intro 건너뛰기: E 1초 길게 → b0030, intro가 끝까지 간 것과 같은 상태
        await E(f"{U}.fresh()"); await E("MOCK.ui.log.length = 0; MOCK.audio.log.length = 0")
        await E(f"{U}.start()"); await pg.wait_for_timeout(300)
        check('intro를 본 적 있으면 건너뛰기 안내가 바로 보임', await E("MOCK.ui.state.skipHint === 0"), str(await E("MOCK.ui.state.skipHint")))
        await pg.keyboard.down('KeyE'); await pg.wait_for_timeout(500)
        mid = await E("MOCK.ui.state.skipHint")
        await pg.wait_for_timeout(700); await pg.keyboard.up('KeyE')
        ok = await until(f"{U}.state.beat==='b0030'", 2, 'intro 건너뜀')
        st = await state()
        same = await E(f"(()=>{{const U={U},M=MOCK,u=M.ui.log,a=M.audio.log;"
                       "return U.game.state.control && !U.clip() && !U.game.flags.fake8 && M.ui.state.radio==='idle' && M.ui.state.skipHint==null"
                       " && a.some(l=>l[0]==='stopAll') && a.some(l=>l[0]==='ambience'&&l[1]===true) && u.some(l=>l[0]==='hud'&&l[1]===true)"
                       " && u.some(l=>l[0]==='fadeBlack'&&l[1]===false&&l[2]===1400)})()")
        check('intro에서 E 1초 길게 → b0030 (진행 막대 표시, intro 끝과 같은 상태)', ok and 0.2 < (mid or 0) < 0.9 and same, f'mid={mid} same={same} {st}')
        n_phone = await E("MOCK.ui.log.filter(l=>l[0]==='subtitle'&&l[1]==='cityhall').length")
        await pg.wait_for_timeout(1500)
        check('건너뛴 뒤 intro 대사가 이어지지 않음', await E("MOCK.ui.log.filter(l=>l[0]==='subtitle'&&l[1]==='cityhall').length") == n_phone)
        ok = await until(f"{U}.state.objective==='수칙지 확인 (Q)'", 15, '건너뛴 뒤 00:30 진행')
        check('건너뛴 뒤 00:30 정상 진행(선임 → 수칙지 확인)', ok)

        # 01:40: 수신이 끝나자마자 관제 호출 → 그 사이 부름이 끼어 반전 대사를 덮지 않음
        await E(f"{U}.fresh()"); await E("MOCK.ui.log.length = 0"); await E(f"{U}.jump('b0140')"); await E(f"{U}.timeScale = 3")
        await until(f"{U}.game.local.rxDone===true", 10, '수신 끝')
        await key('KeyR', 0.2)
        ok = await until(f"{U}.state.beat==='b0230'", 25)
        r = await no_overwrite('퇴사 처리됐는데요')
        calls_during = await E("(()=>{const L=MOCK.ui.log.filter(l=>l[0]==='subtitle');const i=L.findIndex(l=>(l[3]||'').startsWith('관제, 여기'));return i<0?-1:L.slice(i).filter(l=>l[3]==='신입아, 여기야.').length})()")
        check('01:40 바로 관제 호출: 부름이 무전을 기다리다 끝남, 반전 대사 안 덮임', ok and r == 'ok' and calls_during == 0, f'{r} calls={calls_during}')

        # 02:30 체크포인트: 역무실 안에서 다시
        await E(f"{U}.fresh()"); await E(f"{U}.setPlayer(4.5, 3.4, 0, 0)"); await E(f"{U}.jump('b0230')"); await E(f"{U}.setPlayer(4.5, 3.4, 0, 0)")
        await until(f"{U}.world.officeDoor.isLocked()", 8)
        await E(f"{U}.setPlayer(12.6, 6.4, 0, 0)")   # 체크포인트 뒤에 밖으로 옮겨 둠(다시 하기 자리 = 체크포인트 자리인지 보려고)
        await E(f"{U}.timeScale = 6; {U}.violate(5); {U}.violate(5); {U}.violate(5)")
        await until("MOCK.ui.state.gameOver", 12, '게임오버')
        await E(f"{U}.timeScale = 1"); await key('KeyR')
        ok = await until(f"{U}.state.mode==='play' && {U}.state.beat==='b0230'", 4)
        s2 = await E(f"[{U}.player.pos.x, {U}.player.pos.z]")
        check('02:30 다시 하기 → 역무실 안에서 시작', ok and s2[0] < 7 and s2[1] < 6, str(s2))
        # 수칙 2: 노크가 멈춘 뒤 20초 안에 켜면 됨, 넘기면 위반
        await E(f"{U}.fresh()"); await E(f"{U}.setPlayer(4.5, 3.4, 0, 0)"); await E(f"{U}.jump('b0230')"); await E(f"{U}.setPlayer(6.3, 4.4, -Math.PI/2, 0)")
        await E(f"{U}.timeScale = 4")
        await until(f"{U}.state.objective==='문 옆 스위치로 불 끄기'", 10)
        await aim('lightSwitch'); await key('KeyE')
        await E(f"{U}.setPlayer(4.5, 3.4, -Math.PI/2, 0)")   # 구석(서쪽)을 등지고
        await E(f"{U}.timeScale = 0")   # 여기부터는 advance로 정확히(느린 렌더에서도)
        await E(f"(()=>{{let n=0;while({U}.game.local.knocking!==false&&n<600){{{U}.advance(0.05);n++}}return n}})()")
        await E(f"{U}.advance(2.4)")
        o24 = (await state())['obj']
        await E(f"{U}.advance(0.2)")
        o26 = (await state())['obj']
        await E(f"{U}.advance(19)")
        v19 = (await state())['v']
        await E(f"{U}.advance(1.5)")
        st = await state()
        check('수칙 2: 정적 2.5초 뒤 "불 다시 켜기" → 그 뒤 19초 위반 없음 → 20초 넘기면 위반', o24 is None and o26 == '불 다시 켜기' and v19 == 0 and st['v'] == 1 and st['struck'] == [2], f'2.4초={o24} 2.6초={o26} v19={v19} {st}')
        await E(f"{U}.timeScale = 1")

        # 02:40: 수칙지를 25초 넘게 열어 두면 저절로 닫히고 끝으로
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0240')"); await E(f"{U}.timeScale = 0")
        await key('KeyQ'); await E(f"{U}.advance(0.2)")
        await E(f"{U}.advance(24)")
        a24 = await E(f"{U}.clip() && {U}.state.beat==='b0240'")
        await E(f"{U}.advance(1.5)")
        a26 = await E(f"!{U}.clip()")
        await E(f"{U}.advance(50)")
        check('02:40: 24초엔 아직 열림 → 25초에 저절로 닫힘 → (부름 셋, 고르기) → 끝 카드', a24 and a26 and await E(f"{U}.state.beat==='end'") and await E("!!MOCK.ui.state.endCard"))
        await E(f"{U}.timeScale = 1")

        # ───────── 라운드 2: 02:40 고르기 · 01:40 부름 상한 · 경고 숨소리 · 조준 원뿔 ─────────
        print('[라운드 2]')
        # 02:40: 세 번 부른 뒤 문을 열면 → 수칙 6 위반 게임오버 (가짜 여덟째 줄대로 하면 죽음)
        async def adv_until(js, n=1200):
            return await E(f"(()=>{{let n=0;while(!({js})&&n<{n}){{{U}.advance(0.05);n++}}return n}})()")
        async def end_start():
            await E(f"{U}.fresh()"); await E(f"{U}.logs.length = 0"); await E(f"{U}.jump('b0240')"); await E(f"{U}.timeScale = 0")
            await key('KeyQ'); await E(f"{U}.advance(5.5)")
            locked = await E(f"{U}.world.officeDoor.isLocked()")
            await key('KeyQ'); await E(f"{U}.advance(0.1)")
            await adv_until(f"{U}.logs.some(l=>l[1]==='end dark')")
            return locked, await E(f"{U}.world.officeDoor.isLocked()")
        # 세 번 부르고 '철컥' 풀린 뒤 문을 열면(가짜 여덟째 줄대로 하면) → 문간에 손님(점프스케어) → 수칙 6 게임오버, 카드는 '일곱 줄'
        lk_read, lk_dark = await end_start()
        await adv_until(f"{U}.logs.some(l=>l[1]==='say'&&l[3]==='…지우야.')")
        lk_k5 = await E(f"{U}.world.officeDoor.isLocked()")
        await adv_until(f"{U}.logs.some(l=>l[1]==='end choose')")
        lk_ch = await E(f"{U}.world.officeDoor.isLocked()")
        await E(f"{U}.setPlayer(6.3, 5.3, -Math.PI/2, 0)"); t = await aim('officeDoor')
        lbl = await E("MOCK.ui.state.prompt")
        nb0 = await E("MOCK.audio.log.filter(l=>l[1]==='beep'||l[1]==='stinger').length")
        await key('KeyE'); await E(f"{U}.advance(0.2)")
        opened = await E(f"{U}.world.officeDoor.isOpen()")
        g_open = await E(f"{U}.guest()")
        nb1 = await E("MOCK.audio.log.filter(l=>l[1]==='beep'||l[1]==='stinger').length")
        await E(f"{U}.advance(1.0)")                      # 문틈 어둠 0.35 + 무음 0.6 → 손님을 봄
        g_stand = await E(f"{U}.guest()"); yaw_p = await E(f"{U}.player.yaw")
        lit_on = await E(f"Object.values({U}.world.zones).some(z=>z.isOn())")
        await E(f"{U}.advance(1.2)")
        g_still = await E(f"{U}.guest()"); mode_mid = await E(f"{U}.state.mode")
        await adv_until(f"{U}.state.mode==='over'", 400); await pg.wait_for_timeout(100)
        info = await E("MOCK.ui.state.gameOverInfo")
        want_yaw = await E(f"Math.atan2(-({g_stand['pos'][0]}-6.3), -({g_stand['pos'][2]}-5.3))")
        door_ok = g_open['visible'] and g_open['pose'] == 'facing' and abs(g_open['pos'][0] - 8.0) < 0.05 and abs(g_open['pos'][2] - 5.2) < 0.05
        check('02:40: 문은 "…지우야."까지 잠긴 채 → 철컥 뒤에야 "문 열기"', lk_read and lk_dark and lk_k5 and not lk_ch and t == 'officeDoor' and lbl == '문 열기',
              f'locked read={lk_read} dark={lk_dark} k5={lk_k5} choose={lk_ch} t={t} lbl={lbl}')
        check('문을 열면: 그 순간 문간(8.0, 5.2) 정면에 손님(위반 삑 없이) → 시점이 손님 쪽 → 형광등이 켜진 채 1~2초 서 있음',
              opened and door_ok and nb1 == nb0 and abs(((yaw_p - want_yaw + math.pi) % (2 * math.pi)) - math.pi) < 0.1 and lit_on and g_still['visible'] and g_still['pos'] == g_open['pos'] and mode_mid == 'dying',
              f'open={opened} guest={json.dumps(g_open)} beep {nb0}->{nb1} yaw={yaw_p:.3f}/{want_yaw:.3f} lit={lit_on} still={json.dumps(g_still)} mode={mode_mid}')
        check('문 열기 게임오버 카드: info.seven(본 수칙은 일곱 줄…) + rule 6', await E(f"{U}.state.mode") == 'over' and info and info.get('seven') is True and info.get('rule') == 6 and not await E("MOCK.ui.state.endCard"),
              json.dumps(info, ensure_ascii=False))
        await E(f"{U}.timeScale = 1"); await key('KeyR')
        ok = await until(f"{U}.state.mode==='play' && {U}.state.beat==='b0240'", 4)
        check('다시 하기 → 02:40 처음(수칙지 확인), 문 잠김·환경음 되돌림', ok and (await state())['obj'] == '수칙지 확인 (Q)' and await E(f"{U}.world.officeDoor.isLocked()") and await E("MOCK.audio.log.filter(l=>l[0]==='hush').pop()[1]===false"))
        # 첫 부름 직후에 열려고 하면: 아직 잠김(손잡이 딸깍만, 알림은 prompt '잠겨 있다' 하나)
        await end_start()
        await adv_until(f"{U}.logs.some(l=>l[1]==='say'&&l[3]==='김지우 씨.')", 400)
        await E(f"{U}.setPlayer(6.3, 5.3, -Math.PI/2, 0)"); t = await aim('officeDoor')
        lbl = await E("MOCK.ui.state.prompt"); nt = await E("MOCK.ui.log.filter(l=>l[0]==='toast').length")
        await key('KeyE'); await E(f"{U}.advance(0.3)")
        check('02:40: 첫 부름 때 문은 잠김 — E는 딸깍만(토스트 없음), 게임오버 아님', t == 'officeDoor' and lbl == '잠겨 있다' and not await E(f"{U}.world.officeDoor.isOpen()") and await E(f"{U}.state.mode") == 'play'
              and await E("MOCK.ui.log.filter(l=>l[0]==='toast').length") == nt and await E("MOCK.audio.log.some(l=>l[1]==='door'&&l[5]===0.6)"), f'{t} {lbl}')
        await E(f"{U}.timeScale = 1")

        # 01:40: 대답하지 않으면 부름은 최대 3번(9초마다 6번 나오지 않게)
        await E(f"{U}.fresh()"); await E("MOCK.ui.log.length = 0"); await E(f"{U}.jump('b0140')"); await E(f"{U}.timeScale = 0")
        await E(f"{U}.advance(70)")
        calls = await E("MOCK.ui.log.filter(l=>l[0]==='subtitle'&&l[3]==='신입아, 여기야.').map(l=>l[6])")
        check('01:40: 60초 버티는 동안 부름은 3번(둘째부터 "체인 앞에서") → 02:30', calls == ['계단 아래에서', '체인 앞에서', '체인 앞에서'] and await E(f"{U}.state.beat") == 'b0230', json.dumps(calls, ensure_ascii=False))
        await E(f"{U}.timeScale = 1")

        # 경고 숨소리는 비트당 한 번 (다른 경고 신호는 매번)
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0040')"); await E(f"{U}.timeScale = 0"); await E("MOCK.audio.log.length = 0")
        await E(f"{U}.setPlayer(20.5, 3.6, 0, 0)")
        for _ in range(2):
            await E(f"{U}.lookAt(24, 0.6, 0.75)"); await E(f"{U}.advance(0.6)")
            await E(f"{U}.lookAt(24, 0.6, 8)"); await E(f"{U}.advance(2.0)")
        nb = await E("MOCK.audio.log.filter(l=>l[1]==='breath').length"); nw = await E("MOCK.audio.log.filter(l=>l[1]==='warn').length")
        check('경고 두 번: 숨소리는 한 번, 경고 저음은 두 번 (위반 없음)', nb == 1 and nw == 2 and (await state())['v'] == 0, f'breath={nb} warn={nw} v={(await state())["v"]}')
        await E(f"{U}.timeScale = 1")

        # E 조준 원뿔: 대상 옆 가장자리에서 약 2° 벗어나 겨눠도 잡힘(모니터·비상게이트·스위치). 14°는 안 잡힘
        async def aim_off(id, px, pz, axis, sign, y, deg):
            await E(f"{U}.setPlayer({px}, {pz}, 0, 0)")
            return await E(f"""(()=>{{const U={U},T=U.game.THREE,o=U.world.interactables.get('{id}');const b=new T.Box3().setFromObject(o),c=new T.Vector3();b.getCenter(c);
              const e=U.renderer.camera.position.clone(),p=new T.Vector3(c.x,{y},c.z);p.{axis}={sign}>0?b.max.{axis}:b.min.{axis};
              const d=Math.hypot(p.x-e.x,p.z-e.z);p.{axis}+={sign}*d*Math.tan({deg}*Math.PI/180);U.lookAt(p.x,p.y,p.z);return [+p.x.toFixed(2),+p.y.toFixed(2),+p.z.toFixed(2)]}})()""")
        cone = {}
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0040')")
        for id, px, pz, axis, sign, y in (('monitor', 4.9, 2.5, 'z', 1, 1.05), ('emergencyGate', 8.6, 6.75, 'x', 1, 0.6), ('lightSwitch', 6.35, 4.5, 'z', -1, 1.3)):
            await aim_off(id, px, pz, axis, sign, y, 2.0); await pg.wait_for_timeout(150)
            near = await E(f"({U}.target||{{}}).id")
            await aim_off(id, px, pz, axis, sign, y, 14); await pg.wait_for_timeout(150)
            far = await E(f"({U}.target||{{}}).id")
            cone[id] = (near, far)
        check('E 조준 원뿔: 대상 옆 2° 빗나가도 잡힘, 14°는 안 잡힘', all(v[0] == k and v[1] != k for k, v in cone.items()), json.dumps(cone))

        # 설정 연결: 깜빡임 줄이기 · 작은 소리 키우기 · 마우스 반전 · 흔들림
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0040')")
        await E("MOCK.ui.setSettings({ reduceFlicker: true, boost: true, invertY: true, shake: 0.2 })")
        ok = await E(f"{U}.renderer.reduceFlicker===true && {U}.world.reduceFlicker===true && {U}.game.input.invertY===true && MOCK.audio.log.some(l=>l[0]==='setBoost'&&l[1]===true)")
        await E(f"{U}.renderer.fx.shake = 0; {U}.violate(5)")
        sh = await E(f"{U}.renderer.fx.shake")
        check('설정 → renderer/world.reduceFlicker, audio.setBoost, input.invertY, 흔들림 ×0.2', ok and sh <= 0.105, f'ok={ok} shake={sh}')
        await E("MOCK.ui.setSettings({ reduceFlicker: false, boost: false, invertY: false, shake: 1 })")

        # 멈춤 = 소리 멈춤, 창을 떠남·WebGL 잃음 = 멈춤, 포인터 락 실패 = 안내
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0105')"); await E("MOCK.audio.log.length = 0")
        await pg.wait_for_timeout(500)   # 앞에서 끝 카드가 포인터 락을 푼 직후의 Esc는 '락 풀기'로 먹힘(0.35초)
        await key('Escape'); await pg.wait_for_timeout(200)
        p1 = (await state())['paused'] and await E("MOCK.audio.log.some(l=>l[0]==='suspend')")
        await E("MOCK.ui._pauseH.resume()"); await pg.wait_for_timeout(200)   # UI '계속하기'
        p2 = not (await state())['paused'] and await E("MOCK.audio.log.some(l=>l[0]==='resume')")
        check('멈춤 → audio.suspend, 계속하기 → audio.resume', p1 and p2, f'{p1} {p2}')
        await E("window.dispatchEvent(new Event('blur'))"); await pg.wait_for_timeout(100)
        b1 = (await state())['paused']
        await pg.click('#game'); await pg.wait_for_timeout(200)
        check('창을 떠나면(blur) 멈춤 → 화면 클릭으로 이어 함', b1 and not (await state())['paused'])
        if await E(f"typeof {U}.game.input.onLockError==='function'"):
            await E("MOCK.ui.log.length = 0; document.dispatchEvent(new Event('pointerlockerror'))"); await pg.wait_for_timeout(100)
            check('포인터 락 실패 → "화면을 클릭하면 계속합니다"', await E("MOCK.ui.log.some(l=>l[0]==='toast'&&l[1]==='화면을 클릭하면 계속합니다')"))

        # ───────── 라운드 3: 수칙 2 꼼수 · 노크 첫마디 · 발권기 덩어리 · 얼굴 확인 · 걷는 인물 · R 겹침 · 체크포인트 · 넘기기 ─────────
        print('[라운드 3]')
        adv = lambda sec: E(f"{U}.advance({sec})")
        async def to_switch_and_press():
            await E(f"{U}.setPlayer(6.3, 4.4, -Math.PI/2, 0)"); t = await aim('lightSwitch'); await key('KeyE'); await adv(0.05)
            return t
        # 수칙 2: 00:40에 불을 끄고 나가 있어도(노크 구간 밖) → 4초 경고 → 8초 위반, 그 뒤 같은 어둠에선 더 없음
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0040')"); await E(f"{U}.timeScale = 0"); await E("MOCK.audio.log.length = 0")
        t = await to_switch_and_press()
        off = (await state())['light'] is False
        await E(f"{U}.setPlayer(12, 4, Math.PI, 0)")
        await adv(3.8); w38 = await E(f"{U}.logs.some(l=>l[1]==='dark warn')")
        await adv(0.4); w42 = await E(f"{U}.logs.some(l=>l[1]==='dark warn') && MOCK.audio.log.some(l=>l[1]==='warn')")
        await adv(3.6); v79 = (await state())['v']
        await adv(0.3); st81 = await state()
        await adv(10); v18 = (await state())['v']
        await to_switch_and_press(); await adv(12); st_on = await state()
        check('수칙 2 꼼수 막음: 00:40에 불을 끄면(밖에 나가 있어도) 4초에 경고 → 8초에 수칙 2 위반, 같은 어둠에선 한 번만, 켜 두면 그만',
              t == 'lightSwitch' and off and not w38 and w42 and v79 == 0 and st81['v'] == 1 and st81['struck'] == [2] and v18 == 1 and st_on['light'] and st_on['v'] == 1,
              f't={t} off={off} warn3.8={w38} warn4.2={w42} v7.9={v79} v8.1={st81} v18={v18} on={st_on}')
        # 노크 때 이미 불이 꺼져 있으면 첫마디가 다르고 '불 끄기' 할 일은 안 뜸 → 노크 중 다시 켜면(수칙 6) 그때 '불 끄기'
        await E(f"{U}.fresh()"); await E(f"{U}.setPlayer(4.5, 3.4, 0, 0)"); await E(f"{U}.jump('b0230')"); await E(f"{U}.timeScale = 0")
        await E("MOCK.ui.log.length = 0")
        await to_switch_and_press()
        await E(f"(()=>{{let n=0;while(!MOCK.ui.log.some(l=>l[0]==='subtitle'&&(l[3]||'').startsWith('계세요'))&&n<400){{{U}.advance(0.05);n++}}}})()")
        k1 = await E("(MOCK.ui.log.find(l=>l[0]==='subtitle'&&(l[3]||'').startsWith('계세요'))||[])[3]")
        await adv(2.0)
        offShown = await E("MOCK.ui.log.some(l=>l[0]==='objective'&&l[1]==='문 옆 스위치로 불 끄기')")
        v_k = (await state())['v']
        await to_switch_and_press(); await adv(0.1)
        st_k = await state()
        check('노크 전에 불을 꺼 뒀으면 knock1Dark "…안에 계신 거 다 알아요." + "불 끄기" 할 일 안 뜸(위반 없음) → 노크 중 켜면 수칙 6 + 그때 "불 끄기"',
              k1 == '계세요? 안에 계신 거 다 알아요.' and not offShown and v_k == 0 and st_k['v'] == 1 and st_k['struck'] == [6] and st_k['obj'] == '문 옆 스위치로 불 끄기',
              f'k1={k1} offShown={offShown} v={v_k} after on={st_k}')
        # 발권기 덩어리: 원 가장자리에 닿으면 덩어리가 되지만 정해지진 않고, 빛 중심에 0.3초 넘게 비춰야 정해짐(dip · 틱 · 소리 자막)
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0040')"); await E(f"{U}.timeScale = 0"); await E("MOCK.ui.log.length = 0")
        await E(f"{U}.renderer.dipLog.length = 0")
        await E(f"(()=>{{const U={U};U.setPlayer(12.4, 3.2, 0, 0);const dx=16.4-12.4,dz=0.9-3.2;U.setPlayer(12.4,3.2,Math.atan2(-dx,-dz)+0.42,Math.atan2(0.55-1.6,Math.hypot(dx,dz)))}})()")
        await adv(1.5)
        edge = await E(f"{U}.slots().find(s=>s.name==='ticket')")
        await E(f"{U}.lookAt(16.4, 0.55, 0.9)"); await adv(0.2)
        k02 = await E(f"{U}.slots().find(s=>s.name==='ticket').kind")
        await adv(0.2)
        k04 = await E(f"{U}.slots().find(s=>s.name==='ticket').kind")
        tick = await E("MOCK.ui.log.some(l=>l[0]==='subtitle'&&l[2]==='sound'&&l[3]==='틱')")
        dips = await E(f"{U}.renderer.dipLog")
        check('발권기 덩어리: 가장자리 빛엔 덩어리 그대로 → 빛 중심 0.2초엔 아직 → 0.4초에 정해짐 + dip + 소리 자막 "틱"',
              edge['kind'] == 'blob' and not edge['decided'] and k02 == 'blob' and k04 == 'extinguisher' and tick and dips == [[0.3, 0.15]],
              f'edge={edge} 0.2s={k02} 0.4s={k04} tick={tick} dips={dips}')
        # 얼굴 확인: 3m 안에서 비추는 동안 조금씩 당겨지고 원이 모임 → 다 차면 fov 약 29°로 당기며 시선을 얼굴 쪽으로 60% 보정 → 원래대로
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0105')"); await E(f"{U}.timeScale = 0")
        await E(f"(()=>{{const U={U};U.setPlayer(13, 6.6, 0, 0);U.lookAt(13, 1.5, 9.3);U.setPlayer(13, 6.6, U.player.yaw + 0.08, U.player.pitch - 0.03)}})()")
        y0 = await E(f"{U}.player.yaw")
        await adv(0.5)
        lean = await E(f"[{U}.renderer.camera.fov, {U}.renderer.flashlight.radius, {U}.game.local.checked]")
        await adv(0.55)
        z = await E(f"{U}.logs.find(l=>l[1]==='zoom')")
        await adv(0.35)
        mid = await E(f"[{U}.renderer.camera.fov, {U}.player.yaw]")
        await adv(2.5)
        end = await E(f"[{U}.renderer.camera.fov, {U}.renderer.flashlight.radius, {U}.state.objective]")
        want = await E("Math.atan2(0, -(9.3-6.6))")
        wrap = lambda a: (a + math.pi) % (2 * math.pi) - math.pi
        off0, off1 = wrap(y0 - want), wrap(mid[1] - want)
        check('얼굴 확인: 비추는 동안 fov·손전등 원이 조금씩(진행) → 1초에 fov≈29°로 당기며 시선 60% 보정 → 원래대로 + 판단 할 일',
              63 < lean[0] < 69.5 and lean[1] < 0.95 and not lean[2] and z is not None and abs(mid[0] - 70 * 0.42) < 0.3 and abs(off1 - off0 * 0.4) < 0.01 and abs(end[0] - 70) < 0.01 and end[1] == 1 and end[2] == '승객 내보낼지 판단 (수칙 3)',
              f'lean={lean} zoom={z} mid={mid} yaw off {off0:.3f}→{off1:.3f} end={end}')
        # 취객이 개찰구를 넘으면 한마디 하고 곧 01:40 (끝난 할 일이 오래 남지 않게), 문 앞의 플레이어를 뚫지 않음
        await E(f"{U}.setPlayer(8.6, 6.7, 0, 0)"); t = await aim('emergencyGate'); await key('KeyE')
        md = await E(f"(()=>{{const U={U};let m=99,n=0;while(U.state.beat==='b0105'&&n<800){{U.advance(0.05);n++;const s=U.slots().find(s=>s.name==='drunk');if(s)m=Math.min(m,Math.hypot(s.pos[0]-U.player.pos.x,s.pos[2]-U.player.pos.z))}}return m}})()")
        tl = await E(f"(()=>{{const L={U}.logs;const f=p=>{{const l=L.find(p);return l?l[0]:null}};return [f(l=>l[1]==='objective'&&l[2]===null&&l[0]>0), f(l=>l[1]==='say'&&l[3]==='여기 혼자 있어요? …이 역에?'), f(l=>l[1]==='beat'&&l[2]==='b0140')]}})()")
        check('취객: 개찰구를 넘는 순간 한마디 → 3초 안에 01:40, 문 앞 플레이어와 0.45m 이상', t == 'emergencyGate' and None not in tl and tl[2] - tl[1] < 3.0 and md >= 0.45, f'{tl} min={md:.2f}')
        # 걷는 선임: 길을 막고 서 있으면 멈춰 기다리고(3초), 그다음 살짝 비켜 감 — 0.45m 안으로는 안 들어옴
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0030')"); await E(f"{U}.timeScale = 0")
        await E(f"{U}.setPlayer(3.0, 3.75, Math.PI, 0)")
        await E(f"(()=>{{let n=0;while(!{U}.logs.some(l=>l[1]==='walk wait')&&n<400){{{U}.advance(0.05);n++}}}})()")
        p0 = await E(f"{U}.slots().find(s=>s.name==='senior').pos")
        await adv(2.5)
        p1 = await E(f"{U}.slots().find(s=>s.name==='senior').pos")
        md = await E(f"(()=>{{const U={U};let m=99,n=0;while(n<240){{U.advance(0.05);n++;const s=U.slots().find(s=>s.name==='senior');if(!s)break;m=Math.min(m,Math.hypot(s.pos[0]-3.0,s.pos[2]-3.75))}}return m}})()")
        p2 = await E(f"({U}.slots().find(s=>s.name==='senior')||{{pos:[0,0,99]}}).pos")
        side = await E(f"{U}.logs.some(l=>l[1]==='walk sidestep')")
        gap0 = math.hypot(p0[0] - 3.0, p0[2] - 3.75)
        check('선임이 플레이어를 뚫지 않음: 앞을 막으면 멈춰 3초 기다림 → 비켜 지나감(0.45m 이상)',
              0.75 < gap0 < 1.2 and p1 == p0 and side and md >= 0.45 and (p2[2] > 4.2 or p2[0] > 5), f'wait at {p0} ({gap0:.2f}m) 2.5s뒤 {p1} side={side} min={md:.2f} end={p2}')
        # R 겹침: 게임오버에서 R로 다시 하면, 그 R을 뗄 때까지 무전 입력을 받지 않음
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0105')"); await E(f"{U}.timeScale = 8; {U}.violate(5); {U}.violate(5); {U}.violate(5)")
        await until(f"{U}.state.mode==='over'", 12, '게임오버(R 겹침)')
        await E(f"{U}.timeScale = 1")
        await pg.keyboard.down('KeyR')
        ok = await until(f"{U}.state.mode==='play' && {U}.state.beat==='b0105'", 4)
        gate = await E(f"{U}.radioGate")
        await E(f"{U}.game.input.clear(); {U}.key('KeyR')"); await pg.wait_for_timeout(200)
        gated = await E(f"{U}.logs.some(l=>l[1]==='radio gated') && !{U}.game.radio.held && MOCK.ui.state.radio!=='tx'")
        await pg.keyboard.up('KeyR'); await pg.wait_for_timeout(150)
        gate2 = await E(f"{U}.radioGate")
        await E(f"{U}.key('KeyR')"); await pg.wait_for_timeout(200)
        tx = await E("MOCK.ui.state.radio") == 'tx'
        await E(f"{U}.key('KeyR', false)"); await pg.wait_for_timeout(100)
        check('R로 다시 하기 → R을 뗄 때까지 무전 무시 → 떼고 다시 누르면 송신', ok and gate and gated and not gate2 and tx, f'ok={ok} gate={gate} gated={gated} after up={gate2} tx={tx}')
        # 체크포인트: 불을 꺼 둔 채 저장됐어도 다시 하면 켜진 채(위반 수는 그대로)
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0105')"); await E(f"{U}.timeScale = 0")
        await E(f"{U}.violate(5); {U}.game.setOfficeLight(false); {U}.game.checkpoint()")
        await E(f"{U}.timeScale = 8; {U}.violate(5); {U}.violate(5)")
        await until(f"{U}.state.mode==='over'", 12, '게임오버(체크포인트)')
        await E(f"{U}.timeScale = 1"); await pg.click('#retry')
        ok = await until(f"{U}.state.mode==='play'", 4)
        st = await state()
        check('체크포인트 복원: 역무실 조명은 켜진 채, 위반 수는 저장 때 그대로(1)', ok and st['light'] is True and st['v'] == 1 and await E(f"{U}.world.zones.office.isOn()"), json.dumps(st, ensure_ascii=False))
        # 두 번째 죽음부터는 게임오버 연출을 키·클릭으로 넘김
        await E(f"{U}.timeScale = 0; {U}.violate(5); {U}.violate(5)")
        deaths = await E(f"{U}.state.deaths")
        await adv(0.6)
        m0 = await E(f"{U}.state.mode")
        await key('KeyF'); await pg.wait_for_timeout(150)
        m1 = await E(f"{U}.state.mode"); skipped = await E(f"{U}.logs.some(l=>l[1]==='gameover skip')")
        await pg.wait_for_timeout(150)
        check('두 번째 죽음부터: 게임오버 연출 중 아무 키 → 바로 근무일지(quick)', deaths >= 2 and m0 == 'dying' and m1 == 'over' and skipped and await E("MOCK.ui.state.gameOver && MOCK.ui.state.gameOverInfo.quick === true"),
              f'deaths={deaths} {m0}->{m1} skip={skipped}')
        await E(f"{U}.timeScale = 1"); await pg.click('#retry'); await until(f"{U}.state.mode==='play'", 4)

        # 다시 하기를 반복해도 텍스처가 새지 않음(인물마다 만드는 뼈 텍스처를 치움)
        tex = []
        mem = f"(()=>{{const R={U}.renderer, r=R.renderer||R.gl; return [r.info.memory.textures, r.info.memory.geometries]}})()"
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0105')"); await E(f"{U}.setPlayer(12.6, 6.4, 0, 0)")
        await pg.wait_for_timeout(600)
        for i in range(5):
            await E(f"{U}.timeScale = 8; {U}.violate(5); {U}.violate(5); {U}.violate(5)")
            await until(f"{U}.state.mode==='over'", 10, '게임오버(반복)')
            await E(f"{U}.timeScale = 1"); await key('KeyR')
            await until(f"{U}.state.mode==='play'", 4)
            await E(f"{U}.setPlayer(12.6, 6.4, 0, 0)"); await pg.wait_for_timeout(700)
            tex.append(await E(mem))
        print('    [textures, geometries] 다시 하기마다:', tex)
        check('다시 하기 5번: 텍스처 수가 늘지 않음', tex[-1][0] <= tex[1][0], str(tex))
        check('다시 하기 5번: 지오메트리 수가 늘지 않음(인물 dispose)', tex[-1][1] <= tex[1][1], str(tex))

        # (맨 끝에서만: three도 이 사건을 받아 그리기를 멈춤) WebGL 컨텍스트를 잃으면 멈춤
        await E(f"{U}.fresh()"); await E(f"{U}.jump('b0105')")
        await E("document.getElementById('game').dispatchEvent(new Event('webglcontextlost'))"); await pg.wait_for_timeout(100)
        check('WebGL 컨텍스트를 잃으면 멈춤', (await state())['paused'])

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
        st = await E(f"({{beat:{U}.state.beat, mode:{U}.state.mode, v:{U}.state.violations, b0030:{U}.logs.some(l=>l[1]==='beat'&&l[2]==='b0030')}})")
        await b.close()
    # 단언: 콘솔 에러·경고 0(GPU stall·favicon 404 제외), intro → 00:30을 지나 게임오버(근무일지)까지 감
    bad = [e for e in errs if '404' not in e]
    ok = not bad and st['b0030'] and st['mode'] == 'over' and st['v'] >= 3
    print('state', json.dumps(st))
    print('errors:', bad[:20] if bad else 'none')
    print('스모크', '통과' if ok else '실패', f'({real})')
    sys.exit(0 if ok else 1)

if '--real' in sys.argv:
    asyncio.run(smoke(sys.argv[sys.argv.index('--real') + 1]))
else:
    asyncio.run(main())
