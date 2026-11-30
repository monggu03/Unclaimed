#!/usr/bin/env python3
"""2장 「회송」 게임 로직 자동 진행 — tests/game.html?ch=2(기본 가짜 모듈, 가짜 열차 world)를 헤드리스 크롬으로 열어
window.UNCLAIMED로 플레이어를 옮기고 손전등을 돌리고 실제 키(E·Q·R·F)를 눌러 b0315 → end를 통과시킨다.
그다음 수칙 1~7 경고·위반, 4·6 겹침, 돌아봄 즉사(빨간 펜 카드), 못 지움 +1, 120초 조기 엔딩, 시작 위반 = max(0, v1−1),
1장 끝 진행 저장 → 2장 이어하기를 확인한다(docs/CH2.md §14).

사용: python3 tests/game_run_ch2.py [url=http://localhost:8100/tests/game.html] [--real render,ui,audio,world,props] [--shots]
  --real …: 스모크 — 실제 모듈로 2장을 부팅해 b0315 → 위반 3번 → 게임오버(근무일지)까지 에러 없이 가는지
"""
import asyncio, sys, json, math, os
from playwright.async_api import async_playwright
CHROME = {'executable_path': '/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {}
ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']

URL = next((a for a in sys.argv[1:] if a.startswith('http')), 'http://localhost:8100/tests/game.html').split('?')[0]
# --mods world,props,render: 로직 검사를 실제 모듈 일부와 같이(기본은 전부 가짜). 검사는 rig 상태로 보므로 가짜·실제 world 둘 다에서 돎
MODS = sys.argv[sys.argv.index('--mods') + 1] if '--mods' in sys.argv else ''
QX = ('&real=' + MODS) if MODS else ''
MOCKW = 'world' not in MODS.split(',')
SHOTS = '--shots' in sys.argv
results = []
U = 'window.UNCLAIMED'

def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('  OK  ' if ok else '  FAIL') + f' {name}' + (f'  — {detail}' if detail and not ok else ''), flush=True)
    return ok

# 콘솔: 에러·경고만(GPU stall·404는 뺌 — train.js가 아직 없으면 index.js를 못 불러 조각으로 묶는 것까지)
def watch(pg, errs):
    pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
    pg.on('console', lambda m: errs.append(m.type.upper() + ' ' + m.text)
          if m.type in ('error', 'warning') and 'GPU stall' not in m.text and '404' not in m.text and 'Failed to fetch dynamically imported' not in m.text else None)


class Page:
    def __init__(self, pg):
        self.pg = pg; self.E = pg.evaluate
    async def open(self, q='', clear=False):
        if clear:
            await self.pg.goto(URL + '?ch=2' + QX); await self.pg.wait_for_timeout(300); await self.E("localStorage.removeItem('unclaimed.progress')")
        await self.pg.goto(URL + '?' + q + QX); await self.pg.wait_for_timeout(2500 if MODS else 900)
        await self.E(f"{U}.timeScale = 1")
    async def until(self, js, timeout=25.0, what=None):
        t = 0.0
        while t < timeout:
            try:
                if await self.E(js): return True
            except Exception:
                pass
            await self.pg.wait_for_timeout(100); t += 0.1
        dump = await self.E(f"JSON.stringify({{beat:{U}.state.beat, mode:{U}.state.mode, obj:{U}.state.objective, v:{U}.state.violations, p:[{U}.player.pos.x,{U}.player.pos.z].map(v=>+v.toFixed(2)), logs:{U}.logs.slice(-8)}})")
        print('    timeout:', what or js, dump, flush=True)
        return False
    async def adv_until(self, js, sec=60.0, step=0.1):
        """timeScale 0에서 게임 시간을 step씩 진행하며 js가 참이 될 때까지(최대 sec 게임 초)"""
        n = int(sec / step)
        for _ in range(n):
            if await self.E(js): return True
            await self.E(f"{U}.advance({step})")
        return bool(await self.E(js))
    async def key(self, code, hold=0.08):
        await self.pg.keyboard.down(code); await self.pg.wait_for_timeout(int(hold * 1000)); await self.pg.keyboard.up(code)
        await self.pg.wait_for_timeout(60)
    async def ikey(self, code, sec):
        """게임 입력에 키를 직접 넣고(누름) sec 게임 초 진행 → 뗌"""
        await self.E(f"{U}.key('{code}', true)"); await self.E(f"{U}.advance({sec})"); await self.E(f"{U}.key('{code}', false)"); await self.E(f"{U}.advance(0.05)")
    async def aim(self, id):
        """그 물건을 바라보고, 상호작용 대상(실시간 프레임이 고름)이 그것이 될 때까지 기다림(최대 1.5초) — 60ms 고정 대기는 가끔 모자랐음"""
        await self.E(f"{U}.aim('{id}')"); await self.E(f"{U}.advance(0.05)")
        for _ in range(30):
            await self.pg.wait_for_timeout(50)
            if await self.E(f"({U}.target||{{}}).id") == id and await self.E("MOCK.ui.state.prompt") is not None:
                break
        return await self.E(f"({U}.target||{{}}).id")
    async def press_e(self):
        await self.E(f"{U}.press('KeyE')"); await self.E(f"{U}.advance(0.05)")
    async def st(self):
        return await self.E(f"(()=>{{const s={U}.state;return {{beat:s.beat,mode:s.mode,v:s.violations,struck:[...s.struck].sort(),obj:s.objective,flash:s.flashlight}}}})()")
    async def fresh_jump(self, beat, ts=0):
        await self.E(f"{U}.fresh()"); await self.E(f"{U}.logs.length = 0"); await self.E(f"{U}.jump('{beat}')"); await self.E(f"{U}.timeScale = {ts}")
        await self.E("MOCK.audio.log.length = 0; MOCK.ui.log.length = 0")
    async def flash(self, on):
        cur = await self.E(f"{U}.state.flashlight")
        if bool(cur) != bool(on): await self.E(f"{U}.press('KeyF')"); await self.E(f"{U}.advance(0.03)")
    async def look_mirror(self, name, side, dy=0.0):
        """slot name의 머리(좌석 −5.0)를 side 창의 가상 위치로 바라봄"""
        await self.E(f"(()=>{{const g={U}.game,s=g.slot('{name}');if(!s)return false;const p=s.obj.position,m=g.mirrorPos({{x:p.x,y:-5.0+{dy},z:p.z}},'{side}');{U}.lookAt(m.x,m.y,m.z);return true}})()")
        await self.E(f"{U}.advance(0.02)")
    def subs(self, part):
        return self.E(f"MOCK.ui.log.some(l=>l[0]==='subtitle'&&(l[3]||'').includes({json.dumps(part)}))")
    def sub_src(self, part):
        return self.E(f"(()=>{{const l=MOCK.ui.log.find(l=>l[0]==='subtitle'&&(l[3]||'').includes({json.dumps(part)}));return l?[l[1],l[2],l[6]]:null}})()")
    def played(self, name):
        return self.E(f"MOCK.audio.log.some(l=>l[0]==='play'&&l[1]==='{name}')")
    def logged(self, name):
        return self.E(f"{U}.logs.some(l=>l[1]==='{name}')")
    def caption(self, part):
        return self.E(f"MOCK.ui.log.some(l=>l[0]==='subtitle'&&l[2]==='sound'&&(l[3]||'').includes({json.dumps(part)}))")
    async def look_home_window(self):
        """b0317: 남자가 앉았던 자리(fatherC3)가 북쪽 창에 비친 가상 위치를 바라봄 — 창에 비친 그 자리가 화면 한가운데"""
        await self.E(f"(()=>{{const g={U}.game,h=g.A('fatherC3'),m=g.mirrorPos({{x:h.x,y:-4.8,z:h.z}},'N');{U}.setPlayer(16.0, 33.7, 0, 0);{U}.lookAt(m.x,m.y,m.z);return 1}})()")
        await self.E(f"{U}.advance(0.02)")
    async def close_phone_read(self):
        """b0336 '1'이 꺼지는 휴대폰(스스로 닫히지 않음): 4.6초 보고 E로 닫음"""
        await self.E(f"{U}.advance(4.6)"); await self.press_e(); await self.E(f"{U}.advance(0.05)")


async def main():
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME, args=ARGS)
        pg = await b.new_page(viewport={'width': 1000, 'height': 600})
        watch(pg, errs)
        await pg.route('**/fonts.googleapis.com/**', lambda r: r.abort())
        P = Page(pg); E = P.E

        # ───────── 1. 정상 진행 b0315 → end (위반 0) ─────────
        print('[정상 진행]')
        await P.open('ch=2', clear=True)
        check('2장 부팅: carry 없음 → 시작 위반 0, 손님은 승강장 끝(1장 위반 0 자리)', await E(f"{U}.state.violations===0 && {U}.guest().pos.join(',')==='38,-6,29' && MOCK.carry===null"), json.dumps(await E(f"{U}.guest()")))
        await pg.click('#start'); await pg.wait_for_timeout(200)
        await E(f"{U}.timeScale = 0")
        ok = await P.adv_until(f"{U}.state.objective==='승강장으로'", 12)
        check('장 카드(2장 회송) → 03:15 → 계단참, 할 일 "승강장으로"', ok and await E("MOCK.ui.log.some(l=>l[0]==='chapterCard'&&l[1].n===2&&l[1].title==='회송')")
              and await E("MOCK.ui.log.some(l=>l[0]==='timeCard'&&l[1]==='03:15')") and await E(f"{U}.player.pos.y") == -3, str(await P.st()))
        check('b0315: 3호차 문③만 열림 + 걷기 platform + 창 너머 남자(senior seated)', await E(f"(()=>{{const g={U}.game;return g.doorSide()==='S'&&g.doorWhich()==='board'&&g.runState().walk==='platform'}})()")
              and await E(f"{U}.slots().some(s=>s.name==='fatherBoard'&&s.kind==='senior')"))
        tr = await E("MOCK.audio.log.filter(l=>l[0]==='train').map(l=>l[1])")
        check('정차 중 열차 소리 audio.train({ idle })', any(t and t.get('idle') for t in tr), json.dumps(tr))
        await E(f"{U}.setPlayer(15.2, 30.0, Math.PI, 0.3)"); await E(f"{U}.advance(0.2)")
        ok = await P.adv_until(f"{U}.state.objective==='휴대폰 줍기 [E]'", 3)
        check('승강장에 내려섬 → "휴대폰 줍기 [E]"', ok)
        t = await P.aim('phone')
        lbl = await E("MOCK.ui.state.prompt")
        await P.press_e()
        check('휴대폰 E → ui.phone.show + 할 일 "휴대폰 돌려주기"', t == 'phone' and lbl == '휴대폰 줍기' and await E("MOCK.ui.phone.open") and await E(f"{U}.state.objective==='휴대폰 돌려주기'"), f'{t} {lbl}')
        await P.press_e()
        check('E → 휴대폰 닫힘(ui.phone.hide)', not await E("MOCK.ui.phone.open"))
        await E(f"{U}.setPlayer(15.2, 29.6, Math.PI, 0)"); await E(f"{U}.lookAt(15, -4.5, 20)"); ok = await P.adv_until(f"!{U}.slots().some(s=>s.name==='fatherBoard')", 3)
        check('안 보는 사이 창 너머 남자가 사라짐', ok)
        await E(f"{U}.setPlayer(15.0, 32.7, Math.PI, 0)"); await E(f"{U}.advance(0.1)")
        check('문턱을 넘음 → 1장 수칙지 7번 엿보기(ruleBroken(7, 1장 수칙지)), 위반 수 그대로', await E("MOCK.ui.log.some(l=>l[0]==='ruleBroken'&&l[1]===7&&(l[2]||'').includes('야간 근무자 수칙'))") and await E(f"{U}.state.violations===0"),
              str(await E("MOCK.ui.log.filter(l=>l[0]==='ruleBroken')")))
        ok = await P.adv_until(f"{U}.state.beat==='b0317'", 6)
        check('2초 뒤 문 닫힘(boardClose) → 걷기 train → b0317', ok and await E(f"{U}.game.doorSide()===null && {U}.game.runState().walk==='train'") and await P.subs('문 닫읍니다.'))
        # Q: 줍기 전엔 1장 수칙지(7번 그어짐)
        await E(f"{U}.press('KeyQ')"); await E(f"{U}.advance(0.05)")
        cs = await E("MOCK.ui.state.clipboard")
        check('새 수칙지를 줍기 전 Q = 들고 온 1장 수칙지(7번 빨간 줄)', cs and '야간 근무자 수칙' in cs['title'] and [l['n'] for l in cs['lines'] if l.get('struck')] == [7], json.dumps(cs and cs['title'], ensure_ascii=False))
        await E(f"{U}.press('KeyQ')"); await E(f"{U}.advance(0.05)")
        t = await P.aim('clip2'); await P.press_e()
        cs = await E("MOCK.ui.state.clipboard")
        check('수칙지 줍기 E → 2장 수칙지가 열림(7줄, 1985 타자기)', t == 'clip2' and await E(f"{U}.clip()") and cs['title'] == '0호선 회송 열차 승무원 수칙' and len(cs['lines']) == 7 and all(l['font'] == 'typewriter' for l in cs['lines']), str(t))
        await E(f"{U}.press('KeyQ')"); await E(f"{U}.advance(0.1)")
        RIDE = '다음 역까지 (정차하면 앞 칸으로)'
        check('닫으면 할 일 "다음 역까지 (정차하면 앞 칸으로)"(달리는 동안 힌트 자리 없음)', await E(f"{U}.state.objective==={json.dumps(RIDE)}"), str(await E(f"{U}.state.objective")))
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='depart')", 2)
        await P.adv_until(f"MOCK.ui.log.some(l=>l[0]==='subtitle'&&(l[3]||'').startsWith('이 열차는 회송'))", 5)
        src = await P.sub_src('이 열차는 회송 열차')
        check('수칙지를 닫으면 출발 + departPA([방송] — src pa, 앞에 paChime)', ok and src and src[1] == 'pa' and await P.played('paChime') and await E("MOCK.audio.log.some(l=>l[0]==='voice'&&l[3]==='pa')"), str(src))
        # 터널: 앞쪽 연결문이 덜컹(앞 방향) → 칸 길이 방향(앞)을 보면 창에 비친 자리가 화면에 → 깜빡임 속 남자
        await E(f"{U}.setPlayer(15.5, 33.65, -Math.PI/2, 0)"); await E(f"{U}.lookAt(21.9, -4.5, 33.65)"); await P.flash(False)
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='front rattle')", 25)
        rat = await E("MOCK.audio.log.filter(l=>l[0]==='play'&&l[1]==='door'&&l[6]&&Math.abs(l[6][0]-21.9)<0.2).length")
        check('터널에 들면 앞쪽 연결문이 덜컹(위치 소리 + "(앞쪽 연결문이 덜컹인다)") — 어느 쪽이 앞인지', ok and rat >= 1 and await P.caption('앞쪽 연결문이 덜컹인다'), f'rattle={rat}')
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='fatherC3')", 3)
        fl = await E(f"(()=>{{const l={U}.logs.find(l=>l[1]==='fatherC3');const r=l&&{U}.logs.find(x=>x[1]==='front rattle');return l?[+(l[0]-r[0]).toFixed(2),l[2],l[3],l[4]]:null}})()")
        await E(f"{U}.advance(1.0)")
        fs = await E(f"(()=>{{const g={U}.game,s=g.slot('fatherC3');if(!s)return 0;const p=s.obj.position;return +g.mirrorSeen({{x:p.x,y:-4.8,z:p.z}}).toFixed(2)}})()")
        check('앞을 보고 있으면 곧바로(창에 비친 자리가 화면에 들어오는 때) 객실등 깜빡 → 그 자리에 남자, 창에서 보임', ok and fl and fl[0] < 1.0 and fl[3] in ('seen', 'home') and fs > 0.3, f'{fl} seen={fs}')
        lay = await E(f"(()=>{{const s={U}.game.slot('fatherC3');let n=null;s&&s.obj.traverse(o=>{{if(o.isMesh)n=o.layers.mask}});return n}})()")
        check('남자는 반사 전용(레이어 3)', lay == 8, f'mask={lay}')
        bst = await E(f"(()=>{{const s={U}.game.slot('fatherC3');let m=null;s.obj.traverse(o=>{{if(o.isMesh&&!m&&o.userData.mb0)m=o}});if(!m)return [0,false,false];const a=[].concat(m.material),b=[].concat(m.userData.mb0);const i=b.findIndex(x=>x&&x.color&&x.color.r>0.01);return [+(a[i].color.r/b[i].color.r).toFixed(2), !!a[i].userData.mboost, a[i]!==b[i]]}})()")
        check('반사 전용 인물 재질 밝기 ×1.8(이 인물만의 복제 재질, 원래 재질은 그대로)', abs(bst[0] - 1.8) < 0.05 and bst[1] and bst[2], json.dumps(bst))
        rs = await E(f"{U}.game.runState()")
        check('반사 세기: 객실등 켜짐 + 터널 = 1.0(두 면)', abs(rs['M']['S']['base'] - 1) < 0.01 and abs(rs['M']['N']['base'] - 1) < 0.01, json.dumps(rs['M']))
        MIR = f"{U}.renderer.mirrors().map(m=>({{id:m.id,strength:+(+m.strength).toFixed(3),glare:!!m.glare}}))"
        check('반사 면 두 장 등록(addMirror) + 세기 전달(setMirrorStrength)', await E(f"{MIR}.length===2 && {MIR}.every(m=>m.strength>0.9)"), json.dumps(await E(MIR)))
        arm = await E(f"(()=>{{const a={U}.logs.find(l=>l[1]==='mirrors armed'),c=MOCK.ui.log.findIndex(l=>l[0]==='chapterCard');return a?a[0]:null}})()")
        check('거울 등록은 장 제목 카드(검은 화면) 동안 — 페이드인 전', arm is not None and arm < 1.0, str(arm))
        await E(f"{U}.setPlayer(20.6, 33.65, -Math.PI/2, 0)"); t = await P.aim('gang32')
        check('달리는 중 연결문 프롬프트 "연결문 (운행 중)"', t == 'gang32' and await E("MOCK.ui.state.prompt") == '연결문 (운행 중)', str(await E("MOCK.ui.state.prompt")))
        # 창에서 봄: 손전등을 끄고 북쪽 창의 가상 남자를 봄 → decide 틱 + 0.7초 환경음 낮춤
        await E(f"{U}.setPlayer(16.0, 33.7, 0, 0)"); await P.flash(False)
        await P.look_mirror('fatherC3', 'N')
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='seen in window')", 1.5)
        check('창에서 봄(가상 위치 onScreen > 0.6 0.3초) → decide 틱 + hush', ok and await P.played('decide') and await E("MOCK.audio.log.some(l=>l[0]==='hush'&&l[1]===true)"))
        fz = await E(f"(()=>{{const s={U}.game.slot('fatherC3').obj.position;return [s.x,s.z]}})()")
        await E(f"{U}.lookAt({fz[0]}, -5.0, {fz[1]})")    # 실제 자리는 비어 있음 — 맨눈으로 보기만(손전등 끔)
        await E(f"{U}.advance(2.5)")
        check('손전등 없이 빈자리를 봐도 위반 아님', await E(f"{U}.state.violations===0"))
        # 다음 역: 방송 → 감속(시계·할 일은 그대로) → 실제로 멈춘 뒤 03:22 · '(열차가 멈춘다)' · 연결문 안내
        ok = await P.adv_until("MOCK.ui.log.some(l=>l[0]==='subtitle'&&(l[3]||'').startsWith('다음은 새터말이옵니다'))", 50)
        await P.adv_until(f"{U}.logs.some(l=>l[1]==='arrive'&&l[2]==='saeteo')", 6)
        await E(f"{U}.advance(3.0)")
        dec = await E(f"({{beat:{U}.state.beat, clock:MOCK.ui.state.clock, obj:{U}.state.objective, moving:{U}.game.trainMoving(), v:+{U}.game.trainSpeed().toFixed(1)}})")
        await E(f"{U}.setPlayer(20.6, 33.65, -Math.PI/2, 0)"); t = await P.aim('gang32'); lbl = await E("MOCK.ui.state.prompt")
        await E(f"{U}.setPlayer(16.0, 33.65, -Math.PI/2, 0)")
        check('감속하는 동안은 아직 03:17 · 할 일 "다음 역까지" · 연결문 "(운행 중)"(정차로 오해하지 않게)', ok and dec['beat'] == 'b0317' and dec['clock'] == '03:17' and dec['obj'] == RIDE and dec['moving'] and lbl == '연결문 (운행 중)', f'{dec} {lbl}')
        hints = await E(f"{U}.logs.filter(l=>l[1]==='hint')")
        check('달리는 동안 45초 힌트 발소리 없음(연결문 쪽을 가리키지 않음)', all(h[3] is None for h in hints) and not await E("MOCK.audio.log.some(l=>l[0]==='play'&&l[1]==='stepOther')"), json.dumps(hints, ensure_ascii=False))
        ok = await P.adv_until(f"{U}.state.beat==='b0322'", 40)
        st22 = await E(f"({{clock:MOCK.ui.state.clock, moving:{U}.game.trainMoving(), stopped:{U}.game.stopped()}})")
        check('실제로 멈춘 뒤 b0322: 시계 03:22 + 소리 자막 "(열차가 멈춘다)"', ok and st22['clock'] == '03:22' and st22['stopped'] and await P.caption('열차가 멈춘다'), json.dumps(st22))

        # b0322 새터말
        ok = await P.adv_until(f"{U}.game.doorSide()==='S'", 5)
        rs = await E(f"{U}.game.runState()")
        check('새터말: 멈춘 뒤 남쪽 문 전부 열림(doorChime·doorOpen) + atSaeteo, 반사 세기 0.25, brake는 감속 때', ok and await P.played('brake') and await P.played('doorChime') and await P.played('doorOpen')
              and abs(rs['M']['N']['base'] - 0.25) < 0.06 and not rs['moving'], json.dumps(rs['M']['N']))
        await P.adv_until(f"{U}.state.objective==='다음 칸으로 (연결문 [E] 꾹)'", 3)
        check('할 일 "다음 칸으로 (연결문 [E] 꾹)"(멈춘 뒤에만)', await E(f"{U}.state.objective==='다음 칸으로 (연결문 [E] 꾹)'"))
        await E(f"(()=>{{const s={U}.game.slot('fatherC3'),p={U}.player.pos;const fx=s?s.obj.position.x:p.x+5;{U}.lookAt(p.x-(fx-p.x)*3, -5.6, 33.65);return 1}})()")   # 남자가 비친 쪽을 등지고
        ok = await P.adv_until(f"!{U}.slots().some(s=>s.name==='fatherC3')", 5)
        check('정차 중 3호차의 남자 반사가 사라짐(안 볼 때)', ok)
        await E(f"{U}.setPlayer(20.6, 33.65, -Math.PI/2, 0)")
        t = await P.aim('gang32'); lbl = await E("MOCK.ui.state.prompt")
        await P.ikey('KeyE', 0.5)
        half = await E(f"{U}.world.gangways.g32.isOpen()")
        await P.ikey('KeyE', 1.1)
        check('연결문 꾹 E: 0.5초엔 아직, 1.0초 넘게 누르면 열림(gangway) — 정차 중이라 위반 아님', t == 'gang32' and lbl == '연결문 (꾹)' and not half and await E(f"{U}.world.gangways.g32.isOpen()") and await P.played('gangway') and await E(f"{U}.state.violations===0"), f'{t} {lbl} half={half}')
        await E(f"{U}.setPlayer(24.5, 33.65, -Math.PI/2, 0)"); await E(f"{U}.advance(0.1)")
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='crossed'&&l[2]==='c2')", 2)
        await P.adv_until(f"!{U}.world.gangways.g32.isOpen()", 3)
        check('건넘 → 연결문은 저절로 닫힘', ok and not await E(f"{U}.world.gangways.g32.isOpen()"))
        tc = await E(f"{U}.logs.find(l=>l[1]==='crossed')[0]")
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='doors closed'&&l[2]==='saeteo')", 15)
        tcl = await E(f"(()=>{{const l={U}.logs.find(l=>l[1]==='doors closed'&&l[2]==='saeteo');return l?l[0]:null}})()")
        check('건너고 6초 뒤 closeWarn + 차임 → 3초 뒤 문 닫힘(약 9초)', ok and tcl is not None and 8.8 <= tcl - tc <= 9.6 and await P.subs('문간에서 물러나'), f'{tcl and round(tcl - tc, 2)}초')
        ok = await P.adv_until(f"{U}.state.beat==='b0326'", 6)
        check('출발 → b0326', ok and await E(f"{U}.state.violations===0"))

        # b0326 불 꺼진 칸
        ok = await P.adv_until(f"!{U}.world.zones.c2.isOn()", 2)
        check('2호차 객실등 꺼짐(틱틱 → 꺼짐), 1호차는 켜짐 · 좌석 덩어리 셋 + 통로 덩어리', ok and await E(f"{U}.world.zones.c1.isOn()") and await E(f"['seatBlobA','seatBlobB','seatBlobC','aisleBlob'].every(n=>{U}.slots().some(s=>s.name===n&&s.kind==='blob'))"))
        check('달리는 동안 할 일 "다음 역까지 …"', await E(f"{U}.state.objective==={json.dumps(RIDE)}"))
        # 통로 덩어리: 들어선 자리(약 6.7m)에서 손전등을 비춰도 아직 덩어리 — 가까이 와서 빛 가운데에 0.6초
        await E(f"{U}.setPlayer(24.5, 33.65, -Math.PI/2, 0)"); await P.flash(True); await E(f"{U}.lookAt(31.2, -5.45, 33.75)"); await E(f"{U}.advance(1.5)")
        still = await E(f"{U}.slots().find(s=>s.name==='aisleBlob').kind")
        check('통로 덩어리는 들어서는 순간 정해지지 않음(멀리서 비춰도 덩어리 그대로)', still == 'blob', still)
        await E(f"{U}.setPlayer(28.6, 33.65, -Math.PI/2, 0)"); await E(f"{U}.lookAt(31.2, -5.45, 33.75)")
        t1 = await E(f"{U}.state.t")
        ok = await P.adv_until(f"{U}.slots().find(s=>s.name==='aisleBlob').kind==='lostItem'", 1.5)
        dt1 = await E(f"{U}.state.t") - t1
        check('가까이서 빛 가운데에 0.6초 → 정해짐(위반 0: lostItem 우산, decide 틱), 위반 아님', ok and dt1 >= 0.55 and await P.played('decide') and await E(f"{U}.state.violations===0"), f'{dt1:.2f}s')
        await P.flash(False)
        ok = await P.adv_until("MOCK.ui.log.some(l=>l[0]==='subtitle'&&(l[3]||'').startsWith('승무원 김지우 님'))", 25)
        src = await P.sub_src('승무원 김지우 님')
        tfk = await E(f"{U}.game.local.fakeT - {U}.game.local.t0")
        check('10초: 방송 차임 → 손님 방송 fakeCall1(speaker guest, src pa)', ok and src and src[0] == 'guest' and src[1] == 'pa' and 9.5 <= tfk <= 10.5, f'{src} t={tfk:.1f}')
        ok = await P.adv_until("MOCK.ui.log.some(l=>l[0]==='subtitle'&&(l[3]||'').startsWith('김지우 님. 기다리고'))", 14)
        check('5초 뒤 fakeCall2', ok)
        # 만석 4초: 칸 길이 방향을 보고 있으면(손전등 켬, 통로 끝을 비춤) 손님 방송이 끝난 뒤 곧바로
        await E(f"{U}.setPlayer(24.2, 33.65, -Math.PI/2, 0)"); await P.flash(True); await E(f"{U}.lookAt(40.4, -4.7, 33.65)")
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='c2 flash')", 30)
        tfl = await E(f"(()=>{{const l={U}.logs.find(l=>l[1]==='c2 flash');return l?l[2]:null}})()")
        await E(f"{U}.advance(0.05)")
        vis = await E(f"{U}.game.crowd().filter(c=>c.obj.visible).length")
        cap = await E(f"{U}.game.crowd().filter(c=>c.cap).length")
        lit = await E(f"{U}.world.zones.c2.isOn()")
        ml = await E(f"Math.max(...{U}.game.crowd().map(c=>{U}.game.mirrorLit(c.head())))")
        await E(f"{U}.advance(4.2)")
        after = await E(f"{U}.game.crowd().filter(c=>c.obj.visible).length")
        check('만석: 칸 길이 방향을 보면 손님 방송 뒤 곧바로(27~30초) 2호차 객실등 4초 — 창에 만석(약 30명, 1985년 제모 하나)', ok and tfl is not None and 27 <= tfl <= 30 and lit and 24 <= vis <= 36 and cap == 1 and after == 0 and not await E(f"{U}.world.zones.c2.isOn()"), f't={tfl} vis={vis} cap={cap} lit={lit} after={after}')
        check('수칙 2(hitT): 통로를 비추는 손전등 원이 창에 걸려도 창 유리를 가운데로 맞히지 않으면 판정 안 함', ml == 0 and await E(f"{U}.state.violations===0"), f'mirrorLit={ml}')
        # 관제(선택): 만석 4초 뒤 호출 → R로 대답 → 주고받음(위반 아님)
        await P.flash(False)
        ok = await P.adv_until("MOCK.ui.log.some(l=>l[0]==='subtitle'&&l[2]==='radio'&&(l[3]||'').startsWith('솔고개 관제입니다. 0호선'))", 12)
        tct = await E(f"(()=>{{const L={U}.game.local;return +(L.ctlAsk-L.t0).toFixed(1)}})()")
        check('만석 뒤 관제 호출 controlCall2(무전) — 2호차 빈 시간에(안골 문간 대사와 안 겹침)', ok and await E(f"{U}.state.beat==='b0326'"), f't={tct}')
        await P.adv_until(f"{U}.game.local.ctlSaid", 6)
        await E(f"{U}.key('KeyR', true)"); await E(f"{U}.advance(0.3)"); await E(f"{U}.key('KeyR', false)")
        ok = await P.adv_until("MOCK.ui.log.some(l=>l[0]==='subtitle'&&(l[3]||'')==='…누구세요?')", 25)
        seq = await E("MOCK.ui.log.filter(l=>l[0]==='subtitle'&&l[2]==='radio').map(l=>l[3])")
        check('R로 대답 → jiwooCall2 → 2a → 2b → 1.5초 → "…누구세요?" → 끊김(static), 위반 아님', ok and any('여기 0호선 회송 열차' in s for s in seq) and any('다니는 열차 없습니다' in s for s in seq) and await E(f"{U}.state.violations===0"), json.dumps(seq, ensure_ascii=False))
        ok = await P.adv_until(f"{U}.state.beat==='b0331'", 60)
        t26 = await E(f"(()=>{{const a={U}.logs.find(l=>l[1]==='beat'&&l[2]==='b0326'),b={U}.logs.find(l=>l[1]==='beat'&&l[2]==='b0331');return a&&b?+(b[0]-a[0]).toFixed(1):null}})()")
        check('nextAngol → 감속 → 안골에 실제로 멈춘 뒤 b0331(03:31) — 2호차 구간이 짧아짐', ok and await P.subs('다음은 안골이옵니다') and await E("MOCK.ui.state.clock==='03:31'") and await E(f"{U}.game.stopped()") and await E(f"{U}.state.violations===0") and t26 is not None and t26 < 95, f'b0326 {t26}초')

        # b0331 안골
        nr0 = await E("MOCK.ui.log.filter(l=>l[0]==='subtitle'&&l[2]==='radio').length")
        ok = await P.adv_until(f"{U}.game.doorSide()==='N'", 5)
        dm = await E(f"{U}.slots().find(s=>s.name==='doorman')")
        check('안골: 북쪽 문이 열림 + 2호차 문④ 밖에 남자(faceless 남자 체형 build:man, 들어오지 않음)', ok and dm and dm['kind'] == 'faceless' and dm['pos'] == [37.6, -6, 35.75]
              and await E(f"(({U}.game.slot('doorman')||{{}}).figOpts||{{}}).build==='man'"), json.dumps(dm))
        await P.adv_until("MOCK.ui.log.some(l=>l[0]==='subtitle'&&(l[3]||'').includes('집에 가야 돼서요'))", 12)
        nr1 = await E("MOCK.ui.log.filter(l=>l[0]==='subtitle'&&l[2]==='radio').length")
        check('안골의 남자: doorman1 → doorman2(관제 무전과 겹치지 않음 — 안골에선 무전 없음)', await P.subs('이거… 회송이에요?') and await P.subs('집에 가야 돼서요') and nr1 == nr0, f'radio {nr0}→{nr1}')
        await E(f"{U}.setPlayer(39.2, 33.65, -Math.PI/2, 0)"); await P.aim('gang21'); await P.ikey('KeyE', 1.1)
        await E(f"{U}.setPlayer(42.6, 33.65, -Math.PI/2, 0)"); await E(f"{U}.advance(0.1)")
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='doors closed'&&l[2]==='angol')", 15)
        await E(f"{U}.advance(0.1)")
        check('건너고 닫힘 → 남자가 유리 너머 "…다음 차는 언제 와요?"(where 유리 너머에서)', ok and await E("MOCK.ui.log.some(l=>l[0]==='subtitle'&&(l[3]||'').startsWith('…다음 차는')&&l[6]==='유리 너머에서')"))
        ok = await P.adv_until(f"{U}.state.beat==='b0336'", 6)
        check('출발 → b0336, 위반 0', ok and await E(f"{U}.state.violations===0"))
        await P.adv_until(f"!{U}.slots().some(s=>s.name==='doorman')", 15)
        check('남자는 승강장과 함께 멀어지다 안 보일 때 사라짐', not await E(f"{U}.slots().some(s=>s.name==='doorman')"))

        # b0336 세나루 철교
        await E(f"{U}.advance(3)")
        check('1호차에 들어서도 운전실 노크 없음(시선을 북쪽 창에서 빼앗던 것 뺌)', not await P.played('knock'))
        ok = await P.adv_until(f"{U}.state.objective==='휴대폰 두기 [E]'", 22)
        check('15초 뒤 철교(scenery bridge, bridgePA, audio.train bridge) → 할 일 "휴대폰 두기 [E]"(프롬프트와 같은 말)', ok and await E(f"{U}.game.runState().bridge") and await P.subs('세나루 철교를')
              and await E("MOCK.audio.log.some(l=>l[0]==='train'&&l[1]&&l[1].bridge)"))
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='fatherC1')", 2)
        check('북쪽 창에 남자(fatherC1, 반사 전용)', ok)
        # phoneReady 중 수칙 1 없음: 휴대폰 둘 자리(그 빈자리)를 손전등으로 3초 조준해도 위반·방석 경고 없음
        await E(f"{U}.setPlayer(48.7, 33.85, -2.6, 0)"); await P.flash(True)
        t = await P.aim('phonePlace'); lbl = await E("MOCK.ui.state.prompt")
        await E(f"{U}.lookAt(49.98, -5.0, 34.8)"); await E(f"{U}.advance(3.0)")
        check('휴대폰을 두려고 그 자리를 손전등으로 조준하는 동안 수칙 1 판정 없음(빨간 화면이 "1"을 덮지 않게)', await E(f"{U}.state.violations===0") and not await P.played('cushion'), str(await P.st()))
        await P.aim('phonePlace')
        a0 = await E("MOCK.audio.log.length")
        await P.press_e()
        rd = await E("(()=>{const l=MOCK.ui.log.find(l=>l[0]==='phone.read');return l?l[1]:null})()")
        check('E "휴대폰 두기"(서쪽에서 비스듬히) → ui.phone.read(PHONE, { ms: 4500 })', t == 'phonePlace' and lbl == '휴대폰 두기' and rd and rd.get('ms') == 4500, f'{t} {lbl} {rd}')
        await E(f"{U}.advance(1.0)")
        y1 = await E(f"{U}.player.yaw")
        await E(f"{U}.advance(8.5)")
        waited = [await E("MOCK.ui.phone.open"), await E(f"{U}.logs.some(l=>l[1]==='fake5')"), await E(f"{U}.state.objective")]
        check('두는 순간 창(북쪽) 쪽으로 돌려세움', abs(abs(y1) - math.pi) < 0.05, f'yaw={y1:.2f}')
        check('휴대폰은 스스로 닫히지 않고 E를 기다림(사건 없음) — 오래 안 닫으면 할 일 "휴대폰 닫기 [E]"', waited[0] and not waited[1] and waited[2] == '휴대폰 닫기 [E]', str(waited))
        tclose = await E(f"{U}.state.t")
        await P.press_e()
        hid = await E("MOCK.ui.log.some(l=>l[0]==='phone.hide')")
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='behind'&&l[2]===1)", 3)
        sil = await E(f"MOCK.audio.log.slice({a0}).filter(l=>l[0]==='silence').map(l=>l[1])")
        tb1 = await E(f"(()=>{{const l={U}.logs.find(l=>l[1]==='behind'&&l[2]===1);return l?l[0]:null}})()")
        check('E → ui.phone.hide() → 닫혀서(Promise resolve) → 0.7초 무음 → 깜빡 → 사건(…지우야.)', ok and hid and not await E("MOCK.ui.phone.open") and sil[:1] == [0.7] and tb1 and 0.8 <= tb1 - tclose <= 1.3, f'{sil} {tb1 and round(tb1 - tclose, 2)}')
        await E(f"{U}.press('KeyQ')"); await E(f"{U}.advance(0.03)")
        cs = await E("MOCK.ui.state.clipboard")
        await E(f"{U}.press('KeyQ')"); await E(f"{U}.advance(0.03)")
        l5 = [l for l in cs['lines'] if l['n'] == 5][0]
        check('5번이 통째로 가짜로(레이저, 줄 수는 7 그대로) → 뒤에서 "…지우야."', l5['font'] == 'laser' and l5['text'].startswith('창에 승무원 뒤에 선 분이') and len(cs['lines']) == 7 and await P.subs('…지우야.'), f'l5={l5["font"]}')
        fo = await E(f"[{U}.renderer.flashlight.on, {U}.game.flashOutOn(), {U}.logs.some(l=>l[1]==='flash out')]")
        vo = await E("MOCK.audio.log.filter(l=>l[0]==='voice'&&l[1]==='senior').map(l=>l[5])")
        check('5번이 바뀌는 순간 손전등이 떨리다 꺼짐(켜 둔 채여도) + 사건 동안 hush + 목소리 1.5', fo == [False, True, True] and await E("MOCK.audio.log.some(l=>l[0]==='hush'&&l[1]===true)") and vo[:1] == [1.5], f'{fo} voice={vo}')
        bo = await E(f"(()=>{{const o={U}.game.behindObj();let m=null;o.traverse(x=>{{if(x.isMesh)m=x.layers.mask}});return {{p:o.position.toArray().map(v=>+v.toFixed(2)),vis:o.visible,mask:m}}}})()")
        check('뒤에 선 것: behind1 자리, 반사 전용(레이어 3), 게임의 손님은 잡아 둠', bo['p'] == await E(f"{U}.game.A('behind1').toArray().map(v=>+v.toFixed(2))") and bo['vis'] and bo['mask'] == 8 and await E(f"{U}.guest().visible===false"), json.dumps(bo))
        check('할 일 "수칙지 확인 (Q)"', await E(f"{U}.state.objective==='수칙지 확인 (Q)'"))
        # 첫 부름 동안은 창을 비춰도 안 지워짐(손전등이 돌아온 뒤 북쪽 창을 1.5초)
        await P.adv_until(f"!{U}.game.flashOutOn()", 4)
        await E(f"{U}.lookAt(49.98, -4.6, 35.05)"); await E(f"{U}.advance(1.5)")
        c1 = [await E(f"{U}.game.event.on"), await E(f"{U}.logs.some(l=>l[1]==='erased')"), +(await E(f"{U}.game.glassHitT('N')"))]
        check('지움은 둘째 부름부터: 첫 부름 동안 북쪽 창을 1.5초 비춰도 사건은 그대로', c1[0] and not c1[1] and c1[2] > 1.0, str(c1))
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='behind'&&l[2]===2)", 6)
        check('5초 뒤 깜빡 → behind2(더 가까이)', ok and await E(f"{U}.game.behindObj().position.distanceTo({U}.game.A('behind2'))<1e-6 && {U}.game.A('behind2').distanceTo({U}.player.pos)<{U}.game.A('behind1').distanceTo({U}.player.pos)"))
        hz = await E(f"{U}.game.glassHitT('N')")
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='erased')", 1.2)
        gl = await E(f"{MIR}.find(m=>m.id==='glassN')")
        te = await E(f"(()=>{{const a={U}.logs.find(l=>l[1]==='behind'&&l[2]===2),b={U}.logs.find(l=>l[1]==='erased');return a&&b?+(b[0]-a[0]).toFixed(2):null}})()")
        check('둘째 부름 뒤 북쪽 창을 0.6초 이어서 비춤(부를 때 0부터) → 섬광(r.glare) → 지워짐(손님도 아버지도) → 0.7초 무음', ok and hz < 0.1 and te is not None and 0.55 <= te <= 0.9 and gl and gl['glare'] and gl['strength'] < 0.05 and not await E(f"{U}.game.behindObj().visible")
              and not await E(f"{U}.slots().some(s=>s.name==='fatherC1')") and await E("MOCK.audio.log.filter(l=>l[0]==='silence'&&l[1]===0.7).length>=2") and await E(f"{U}.state.violations===0") and await P.caption('창이 하얗게 지워진다'), f'hitT0={hz} te={te}')
        await E(f"{U}.advance(1.0)")
        check('지운 뒤 hush 풀림', await E("(()=>{const h=MOCK.audio.log.filter(l=>l[0]==='hush');return h.length&&h[h.length-1][1]===false})()"))
        ok = await P.adv_until(f"{U}.state.beat==='end'", 45)
        check('사건 끝 → 철교 끝 터널 → "다음은 빈터" → 실제로 멈춘 뒤 end(03:44)', ok and await E(f"{U}.logs.some(l=>l[1]==='scenery'&&l[2]==='tunnel')") and await P.subs('다음은 빈터') and await E("MOCK.ui.state.clock==='03:44'") and await E(f"{U}.game.stopped()"))

        # end 빈터
        ok = await P.adv_until(f"{U}.game.doorSide()==='S' && {U}.game.doorExit()", 45)
        check('빈터: 정차 → 남쪽 문 열림 + 문턱이 열림(allowExit)', ok)
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='cab unlock')", 14)
        check('atBinteo → binteoTape → 3초 뒤 앞 운전실 문 철컥(잠금이 풀림)', ok and await P.subs('빈터이옵니다') and await P.subs('빈집을') and not await E(f"{U}.world.cabDoors.c1.isLocked()") and await E("MOCK.audio.log.some(l=>l[0]==='play'&&l[1]==='door')"))
        await E(f"{U}.setPlayer(56.4, 33.65, -Math.PI/2, 0)")
        check('운전실 문 이름이 "운전실 문 열기"로', await P.aim('cabDoor1') == 'cabDoor1' and await E("MOCK.ui.state.prompt") == '운전실 문 열기')
        await E(f"{U}.setPlayer(48.2, 32.75, 0, 0)")
        await E(f"{U}.key('KeyW', true)"); await E(f"{U}.advance(1.0)"); await E(f"{U}.key('KeyW', false)")
        ok = await P.adv_until("MOCK.ui.state.endCard", 6)
        ec = await E("MOCK.ui.state.endCard")
        check('내리기(문턱을 넘음) → 암전 → 끝 카드 "0호선 회송 승무 일지" + 훅(04:10 공가 확인 ← 대답하는 집엔 들어가지 마)', ok and ec['title'] == '0호선 회송 승무 일지' and ec['hook']['pen'] == '대답하는 집엔 들어가지 마'
              and ec['rows'][-1]['time'] == '03:44' and ec['violations'] == 0, json.dumps(ec, ensure_ascii=False))
        check('끝 카드에 "다음 장"은 없음(2장이 마지막)', not await E("MOCK.ui.state.endOpts"))
        check('끝나면 열차 소리 끔(audio.train(null))', await E("MOCK.audio.trainState===null"))
        nv = await E(f"{U}.logs.filter(l=>l[1]==='violate').length")
        check('처음부터 끝까지 위반 0', nv == 0)

        # ───────── 2. 수칙 ─────────
        print('[수칙 1~7]')
        # 수칙 1: 좌석 덩어리 — 0.4초 경고(부풂 + warn) → 2.0초 위반 → 정해짐
        await P.fresh_jump('b0326'); await P.flash(False); await E(f"{U}.advance(1.0)")
        await E(f"{U}.setPlayer(25.0, 33.65, 0, 0)"); await P.flash(True); await E(f"{U}.lookAt(27.1, -5.0, 34.8)")
        await E(f"{U}.advance(0.5)")
        w = await E(f"[{U}.state.violations, MOCK.audio.log.some(l=>l[1]==='warn'), {U}.game.slot('seatBlobA').obj.scale.x]")
        await E(f"{U}.advance(1.3)")
        v18 = await E(f"{U}.state.violations")
        await E(f"{U}.advance(0.4)")
        st = await P.st()
        await E(f"{U}.lookAt(20, -4.4, 33.65)")
        await P.adv_until(f"{U}.slots().find(s=>s.name==='seatBlobA').kind!=='blob'", 2)
        k = await E(f"{U}.slots().find(s=>s.name==='seatBlobA').kind")
        check('수칙 1: 좌석 덩어리 0.4초 경고(warn·부풂) → 1.8초엔 아직 → 2.0초 위반 → 그 자리가 정해짐(seated)', w[0] == 0 and w[1] and w[2] > 1.1 and v18 == 0 and st['v'] == 1 and st['struck'] == [1] and k == 'seated', f'{w} v18={v18} {st} {k}')
        check('위반 1: 지금 칸(2호차) 형광등 절반(setHalf)', await E(f"{U}.world.zones.c2.isHalf() || !{U}.world.zones.c2.isOn()") and await E(f"(()=>{{const z={U}.world.zones;return !z.c1.isHalf()}})()"))
        # 6m 밖에선 위반 아님
        await P.fresh_jump('b0326'); await P.flash(False); await E(f"{U}.advance(1.0)")
        await E(f"{U}.setPlayer(33.5, 33.65, 0, 0)"); await P.flash(True); await E(f"{U}.lookAt(27.1, -5.0, 34.8)")
        await E(f"{U}.advance(3.0)")
        check('수칙 1: 6m 밖(6.6m)에서는 비춰도 위반 아님', await E(f"{U}.state.violations===0"))
        # 통로 끝을 비추며 들어설 때 원 가장자리에 걸린 좌석 덩어리는 '비춤'이 아님(판정 반경 0.15)
        await P.fresh_jump('b0326'); await P.flash(False); await E(f"{U}.advance(1.0)")
        await E(f"{U}.setPlayer(24.0, 33.65, -Math.PI/2, 0)"); await P.flash(True); await E(f"{U}.lookAt(40.4, -4.7, 33.65)")
        await E(f"{U}.advance(3.0)")
        check('수칙 1: 통로 끝을 비출 때 원 가장자리의 좌석 덩어리(3.3m, 약 22°)는 위반 아님', await E(f"{U}.state.violations===0"), str(await P.st()))
        # 수칙 1: 남자가 앉은 빈자리(수칙지를 읽은 뒤) — 비추는 만큼 방석이 꺼짐(world.cushion k) + cushion
        await P.fresh_jump('b0317')
        await E(f"{U}.game.flags.clip2 = true; {U}.game.flags.rulesRead = true; {U}.game.syncProps()")
        await E(f"{U}.advance(0.1)"); await E(f"{U}.game.ev.clipClose++"); await P.flash(False); await P.look_home_window()
        await P.adv_until(f"{U}.slots().some(s=>s.name==='fatherC3')", 30); await E(f"{U}.advance(1.0)")
        home = await E(f"{U}.logs.find(l=>l[1]==='fatherC3')")
        # world.cushion 기록(가짜·실제 world 둘 다): 원래 함수는 그대로 부름
        await E(f"(()=>{{const w={U}.world,f=w.cushion;w._ck=[];w.cushion=(p,k)=>{{w._ck.push(+(+k).toFixed(2));return typeof f==='function'?f.call(w,p,k):undefined}};return 1}})()")
        await E(f"{U}.setPlayer(16.3, 34.2, Math.PI, 0)"); await P.flash(True); await E(f"{U}.lookAt(16.33, -5.0, 32.5)")
        await E(f"{U}.advance(0.6)")
        cu = await P.played('cushion') and await P.caption('빈자리가 꺼진다')
        ck = await E(f"{U}.world._ck")
        await E(f"{U}.advance(1.7)")
        st = await P.st()
        check('창에 비친 남자가 앉았던 자리(fatherC3)를 보고 있으면 그 자리에', home and home[4] == 'home', json.dumps(home))
        check('수칙 1: 빈자리(fatherC3) 비추는 만큼 world.cushion(pos, k↑) → 0.4초 cushion + "(빈자리가 꺼진다)"(k=1) → 2.0초 위반', cu and ck and max(ck) == 1 and 0 < min(ck) < 1 and st['v'] == 1 and st['struck'] == [1], f'{st} cushion={ck[:6]}')
        # 수칙 2: 창의 승객(가상 위치)을 손전등으로 — 0.4초 fog → 2.0초 위반 → 실제 좌석으로 정해짐
        await P.fresh_jump('b0317')
        await E(f"{U}.game.flags.clip2 = true; {U}.game.flags.rulesRead = true; {U}.game.syncProps()")
        await E(f"{U}.advance(0.1)"); await E(f"{U}.game.ev.clipClose++"); await P.flash(False); await P.look_home_window()
        await P.adv_until(f"{U}.slots().some(s=>s.name==='fatherC3')", 30); await E(f"{U}.advance(1.0)")
        await E(f"{U}.setPlayer(16.0, 33.7, 0, 0)"); await P.flash(True); await P.look_mirror('fatherC3', 'N')
        ml = await E(f"(()=>{{const g={U}.game,p=g.slot('fatherC3').obj.position;return [g.mirrorLit({{x:p.x,y:-5,z:p.z}}), {U}.renderer.inFlashlight(new {U}.game.THREE.Vector3(p.x,-5,p.z))]}})()")
        await E(f"{U}.advance(0.5)")
        fog = await P.played('fog'); v05 = await E(f"{U}.state.violations")
        glare = await E(f"{MIR}.find(m=>m.id==='glassN')")
        await E(f"{U}.advance(1.6)")
        st = await P.st()
        await P.adv_until(f"{U}.slots().some(s=>s.name==='seat:fatherC3')", 3)
        check('수칙 2: 창에 비친 남자(가상 위치 lit) 0.4초 fog → 2.0초 위반 → 실제 좌석으로 정해짐(맨눈 자리 판정은 0)', ml[0] > 0.5 and ml[1] == 0 and fog and v05 == 0 and st['v'] == 1 and st['struck'] == [2]
              and await E(f"{U}.slots().some(s=>s.name==='seat:fatherC3')"), f'mirrorLit={ml} {st}')
        check('창을 비추는 동안 그 면 반사가 지워짐(세기 0 + glare)', glare and glare['strength'] < 0.05 and glare['glare'], json.dumps(glare))
        # 수칙 2: 수칙지를 읽기 전엔 판정 안 함
        await P.fresh_jump('b0317'); await P.flash(False); await P.look_home_window()
        await P.adv_until(f"{U}.slots().some(s=>s.name==='fatherC3')", 45); await E(f"{U}.advance(1.0)")   # 수칙지를 안 줍고 25초 → 출발
        await E(f"{U}.setPlayer(16.0, 33.7, 0, 0)"); await P.flash(True); await P.look_mirror('fatherC3', 'N'); await E(f"{U}.advance(2.5)")
        check('수칙 2·1: 수칙지를 읽기 전엔 판정하지 않음(억울하지 않게 — 25초 뒤 저절로 출발)', await E(f"{U}.state.violations===0 && {U}.slots().some(s=>s.name==='fatherC3')"), str(await P.st()))
        # 수칙 3: 닫히는 순간 문간 상자 → 튕김 + 위반, 새터말은 아무도 없는데 한 번 더 튕김
        await P.fresh_jump('b0322')
        ok0 = await P.adv_until(f"{U}.game.doorSide()==='S'", 2)
        check('점프 b0322: 새터말에 선 채로 시작 → 곧바로 문 열림(시계 03:22)', ok0 and await E(f"{U}.game.stopped()") and await E("MOCK.ui.state.clock==='03:22'"))
        await E(f"{U}.game.gangOpen('g32', true); {U}.setPlayer(25.6, 32.6, 0, 0)"); await E(f"{U}.advance(0.1)")
        ok = await P.adv_until(f"{U}.state.violations===1", 12)
        b1 = await E(f"{U}.logs.filter(l=>l[1]==='door bounce').length")
        st = await P.st()
        check('수칙 3: 닫히는 순간 문간 상자 안 → doorBounce + 위반(closeWarn이 먼저)', ok and st['struck'] == [3] and b1 == 1 and await P.played('doorBounce') and await P.subs('문간에서 물러나'), f'{st} bounce={b1}')
        await E(f"{U}.setPlayer(27.5, 33.65, 0, 0)")
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='doors closed')", 14)
        b2 = await E(f"{U}.logs.filter(l=>l[1]==='door bounce').length")
        check('새터말: 비킨 뒤에도 아무도 없는데 한 번 더 튕김(보이지 않는 것이 탐) → 그다음 닫힘, 위반은 하나', ok and b2 == 2 and await E(f"{U}.state.violations===1"), f'bounce={b2}')
        # 출입문이 닫히면 열어 둔 연결문도 닫힘(통로에 서 있으면 비킨 뒤)
        await P.fresh_jump('b0322'); await P.adv_until(f"{U}.game.doorSide()==='S'", 2)
        await E(f"{U}.game.gangOpen('g32', true); {U}.game.gangOpen('g21', true); {U}.setPlayer(30.0, 33.65, 0, 0)"); await E(f"{U}.advance(0.1)")
        await P.adv_until(f"{U}.logs.some(l=>l[1]==='doors closed')", 14); await E(f"{U}.advance(0.2)")
        check('출입문이 닫히면 열어 둔 연결문(g21 포함)도 닫힘 — 열어 둔 채 출발해 달리는 중에 오가지 않게', not await E(f"{U}.world.gangways.g21.isOpen()") and not await E(f"{U}.world.gangways.g32.isOpen()"))
        # 정차 중에 시작한 꾹은 누르는 사이 출발해도 봐줌
        await P.fresh_jump('b0322'); await P.adv_until(f"{U}.game.doorSide()==='S'", 2)
        await E(f"{U}.setPlayer(20.6, 33.65, -Math.PI/2, 0)"); await P.aim('gang32')
        await E(f"{U}.key('KeyE', true)"); await E(f"{U}.advance(0.5)"); await E(f"{U}.game.depart()"); await E(f"{U}.advance(0.7)"); await E(f"{U}.key('KeyE', false)"); await E(f"{U}.advance(0.05)")
        check('정차 중에 시작한 연결문 꾹은 누르는 사이 출발해도 수칙 6 아님', await E(f"{U}.game.trainMoving()") and await E(f"{U}.world.gangways.g32.isOpen()") and await E(f"{U}.state.violations===0"), str(await P.st()))
        # 문턱 밖으로는 못 나감 → 토스트
        await P.fresh_jump('b0322'); await P.adv_until(f"{U}.game.doorSide()==='S'", 5)
        await E(f"{U}.setPlayer(19.0, 32.7, 0, 0)"); await E(f"{U}.key('KeyW', true)"); await E(f"{U}.advance(0.8)"); await E(f"{U}.key('KeyW', false)")
        check('열린 문 문턱 밖으로는 못 나감 + 토스트 "…내릴 데가 아니다."', await E(f"{U}.player.pos.z") > 32.2 and await E("MOCK.ui.log.some(l=>l[0]==='toast'&&l[1]==='…내릴 데가 아니다.')"), str(await E(f"{U}.player.pos.z")))
        # 수칙 3 안골: 남자가 탐 → 2호차 좌석에 앉음
        await P.fresh_jump('b0331'); await P.adv_until(f"{U}.game.doorSide()==='N'", 5)
        await E(f"{U}.game.gangOpen('g21', true); {U}.setPlayer(44.2, 34.7, 0, 0)"); await E(f"{U}.advance(0.1)")
        ok = await P.adv_until(f"{U}.state.violations===1", 14)
        await E(f"{U}.lookAt(60, -4.4, 33.65)")
        ok2 = await P.adv_until(f"{U}.slots().some(s=>s.name==='doormanSeat')", 6)
        check('수칙 3(안골): 튕김 → "…고맙습니다." → 남자가 타서 2호차 좌석에(faceless seated, 남자 체형) → 그 자리도 수칙 1 대상', ok and ok2 and await P.subs('고맙습니다') and not await E(f"{U}.slots().some(s=>s.name==='doorman')")
              and await E(f"(({U}.game.slot('doormanSeat')||{{}}).figOpts||{{}}).build==='man'"))
        # 수칙 4: 손님 방송 뒤 15초 안 R
        await P.fresh_jump('b0326'); await P.flash(False); ok = await P.adv_until(f"{U}.game.local.fakeT!=null", 25)
        await E(f"{U}.advance(5)"); await E(f"{U}.key('KeyR', true)"); await E(f"{U}.advance(0.2)"); await E(f"{U}.key('KeyR', false)"); await E(f"{U}.advance(0.1)")
        st = await P.st()
        check('수칙 4: 손님 방송(fakeCall1) 뒤 15초 안에 R 송신 → 위반', ok and st['v'] == 1 and st['struck'] == [4], str(st))
        await P.fresh_jump('b0326'); await P.flash(False); await P.adv_until(f"{U}.game.local.fakeT!=null", 25)
        await E(f"{U}.advance(16)"); await E(f"{U}.key('KeyR', true)"); await E(f"{U}.advance(0.2)"); await E(f"{U}.key('KeyR', false)"); await E(f"{U}.advance(0.1)")
        check('수칙 4: 15초가 지난 뒤 R은 위반 아님', await E(f"{U}.state.violations===0"))
        # 4·6 겹침: 달리는 중 3호차 쪽 연결문 → 4만
        await P.fresh_jump('b0326'); await P.flash(False); await E(f"{U}.advance(1)")
        await E(f"{U}.setPlayer(23.4, 33.65, Math.PI/2, 0)"); t = await P.aim('gang32')
        await E(f"{U}.key('KeyE', true)"); await E(f"{U}.advance(0.5)")
        rattle = await E("MOCK.audio.log.filter(l=>l[0]==='play'&&l[1]==='door').length"); warned = await P.played('warn'); v05 = await E(f"{U}.state.violations")
        await E(f"{U}.advance(0.7)"); await E(f"{U}.key('KeyE', false)"); await E(f"{U}.advance(0.05)")
        st = await P.st()
        await E(f"{U}.advance(0.4)")
        check('달리는 중 연결문 꾹: 문이 덜컥거림 + 경고(warn), 다 차기 전엔 위반 아님', t == 'gang32' and rattle >= 1 and warned and v05 == 0, f'{t} rattle={rattle} v05={v05}')
        check('수칙 4·6 겹침: 달리는 중 3호차 쪽 연결문 → 위반 하나(4만)', st['v'] == 1 and st['struck'] == [4], str(st))
        check('수칙 4(연결문): 너머 3호차는 불이 꺼져 있음 → 문은 저절로 닫힘', not await E(f"{U}.world.zones.c3.isOn()") and await P.adv_until(f"!{U}.world.gangways.g32.isOpen()", 4))
        # 수칙 6: 달리는 중 2→1 연결문
        await P.fresh_jump('b0326'); await P.flash(False); await E(f"{U}.advance(1)")
        await E(f"{U}.setPlayer(39.4, 33.65, -Math.PI/2, 0)"); await P.aim('gang21'); lbl = await E("MOCK.ui.state.prompt"); await P.ikey('KeyE', 1.1)
        st = await P.st()
        check('수칙 6: 달리는 중 연결문(프롬프트 "연결문 (운행 중)") 꾹 E 완료 → 위반(문은 열리고 건널 수 있음)', lbl == '연결문 (운행 중)' and st['v'] == 1 and st['struck'] == [6] and await E(f"{U}.world.gangways.g21.isOpen()"), f'{lbl} {st}')
        # 멈춤 중에는 열차(풍경)도 멈춤: rig가 scenery.step을 부르지 않음
        s0 = await E(f"{U}.world.scenery.s"); await E(f"{U}.state.paused = true"); await E(f"{U}.advance(1.0)")
        s1 = await E(f"{U}.world.scenery.s"); await E(f"{U}.state.paused = false"); await E(f"{U}.advance(0.5)")
        s2 = await E(f"{U}.world.scenery.s")
        check("멈춤 중에는 scenery.step을 부르지 않음(열차가 멈춤) → 풀면 다시 감", abs(s1 - s0) < 1e-6 and s2 > s1 + 0.3, f'{s0:.2f} {s1:.2f} {s2:.2f}')
        # 수칙 7: 운전실 문 E
        await P.fresh_jump('b0336'); await E(f"{U}.advance(0.5)")
        await E(f"{U}.setPlayer(56.4, 33.65, -Math.PI/2, 0)"); t = await P.aim('cabDoor1'); lbl = await E("MOCK.ui.state.prompt"); await P.press_e()
        st = await P.st()
        check('수칙 7: 운전실 문 E(잠겨 있어도 — 두드리지도) → 위반', t == 'cabDoor1' and lbl == '운전실 문' and st['v'] == 1 and st['struck'] == [7], f'{t} {lbl} {st}')
        await P.press_e()
        check('수칙 7: 같은 비트에 같은 문을 또 눌러도 위반은 한 번', await E(f"{U}.state.violations===1"))

        # ───────── 3. 수칙 5 — 돌아봄 즉사 · 못 지움 ─────────
        print('[수칙 5]')
        async def to_event(x=49.98, flash=False):
            await P.fresh_jump('b0336')
            await P.adv_until(f"{U}.state.objective==='휴대폰 두기 [E]'", 25)
            await E(f"{U}.setPlayer({x}, 33.85, Math.PI, 0)"); await P.flash(flash)
            await P.aim('phonePlace'); await P.press_e()
            await P.close_phone_read()
            return await P.adv_until(f"{U}.game.event.on", 6)
        ok = await to_event()
        t0 = await E(f"{U}.game.local.evT")
        await E(f"(()=>{{const a={U}.game.A('behind1');{U}.lookAt(a.x, -4.4, a.z)}})()")     # 곧장 돌아봄(처음 0.5초는 봐줌) — behind1 실제 자리 쪽
        await E(f"{U}.advance(0.3)")
        m03 = await E(f"{U}.state.mode")
        await P.adv_until(f"{U}.state.mode==='dying'", 1.5)
        td = await E(f"(()=>{{const l={U}.logs.find(l=>l[1]==='turned');return l?l[0]:null}})()")
        g3 = await E(f"(()=>{{const G={U}.game.guest.obj,p=G.position,q={U}.player.pos;let m=null;G.traverse(o=>{{if(o.isMesh)m=o.layers.mask}});return {{d:+Math.hypot(p.x-q.x,p.z-q.z).toFixed(2),pose:G.userData.pose,mask:m,vis:G.visible}}}})()")
        check('돌아봄: 처음 0.5초는 봐줌 → 그 뒤 ±70° 0.25초 → 즉시 게임오버', ok and m03 == 'play' and td is not None and 0.7 <= td - t0 <= 0.85, f'{m03} {td and round(td - t0, 2)}')
        check('점프스케어: 돌아본 자리 0.5m 앞에 손님(stoop, 맨눈에 보임)', g3['d'] == 0.5 and g3['pose'] == 'stoop' and g3['mask'] == 1 and g3['vis'], json.dumps(g3))
        ok = await P.adv_until("MOCK.ui.state.gameOver", 8)
        info = await E("MOCK.ui.state.gameOverInfo")
        check('게임오버 카드: redpen(5번, "돌아보지마. 그거 나 아니다", 밑줄 "나 아니다")', ok and info.get('redpen', {}).get('line') == 5 and info['redpen'].get('mark') == '나 아니다' and info.get('rule') == 5, json.dumps(info, ensure_ascii=False))
        check('위반 신호(삑·엿보기) 없이 곧바로(무음 → 얼굴)', not await E("MOCK.ui.log.some(l=>l[0]==='ruleBroken'&&l[1]===5)") and await E("MOCK.audio.log.some(l=>l[0]==='silence'&&l[1]===0.6)"))
        await E(f"{U}.retry()"); await E(f"{U}.advance(0.2)")
        check('다시 하기 → b0336 체크포인트(위반 0, 손님 반사 전용 아님)', await E(f"{U}.state.mode==='play' && {U}.state.beat==='b0336' && {U}.state.violations===0"))
        # 못 지움: 셋째 부름 뒤 4초 → +1
        ok = await to_event()
        await P.adv_until(f"{U}.logs.some(l=>l[1]==='behind'&&l[2]===3)", 12)
        t3 = await E(f"{U}.state.t")
        check('셋째 부름: behind3(가장 가까이, stoop) "…지우야."', await E(f"{U}.game.behindObj().position.distanceTo({U}.game.A('behind3'))<1e-6 && {U}.game.A('behind3').distanceTo({U}.player.pos)<{U}.game.A('behind2').distanceTo({U}.player.pos)") and await E(f"{U}.game.behindObj().userData.pose") == 'stoop')
        ok = await P.adv_until(f"{U}.state.violations===1", 5)
        tf = await E(f"{U}.state.t")
        await P.adv_until(f"{U}.guest().visible", 2)
        check('못 지움: 셋째 부름 뒤 4초 → 수칙 5 위반 +1 → 손님은 위반 단계 자리(1단계: 2→1 연결문 유리)', ok and 3.9 <= tf - t3 <= 4.2 and await E(f"{U}.state.struck.has(5)") and await E(f"{U}.guest().stage===1 && {U}.guest().pos.join(',')==='40.35,-6,33.65'"),
              f'{round(tf - t3, 2)} {json.dumps(await E(f"{U}.guest()"))}')
        ok = await P.adv_until(f"{U}.state.beat==='end'", 45)
        check('못 지운 뒤에도 사건은 끝나고 열차는 빈터로(멈춘 채 갇히지 않음)', ok and await E(f"{U}.state.violations===1"))
        # 서쪽(들어오는 쪽)에서 비스듬히 휴대폰을 두고 가만히 있으면 죽지 않음(사건이 켜질 때 보던 방향에서 110°를 넘게 돌아야 돌아봄)
        ok = await to_event(48.7)
        y0 = await E(f"{U}.game.local.yaw0")
        await P.adv_until(f"{U}.logs.some(l=>l[1]==='behind fail')", 16)
        check('서쪽에서 휴대폰을 두고 가만히: 창 쪽으로 돌려세워지고, 돌아봄 즉사 없음(못 지움 +1로 끝)', ok and abs(abs(y0) - math.pi) < 0.08 and not await E(f"{U}.logs.some(l=>l[1]==='turned')") and await E(f"{U}.state.mode==='play'") and await E(f"{U}.state.violations===1"),
              f'yaw0={y0} {await P.st()}')
        # 사건 직전까지 북쪽 창을 비추고 있어도 behind1과 같은 틱에 지워지지 않음(사건이 켜질 때 hitT 0)
        await P.fresh_jump('b0336')
        await P.adv_until(f"{U}.state.objective==='휴대폰 두기 [E]'", 25)
        await E(f"{U}.setPlayer(49.98, 33.85, Math.PI, 0)"); await P.flash(False); await P.aim('phonePlace'); await P.press_e(); await P.close_phone_read()
        await P.flash(True); await E(f"{U}.lookAt(49.98, -4.6, 35.05)")
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='behind'&&l[2]===1)", 3)
        await E(f"{U}.advance(0.3)")
        check('창을 비추던 중이어도 사건은 건너뛰어지지 않음(첫 부름 동안 지움 없음)', ok and await E(f"{U}.game.event.on") and not await E(f"{U}.logs.some(l=>l[1]==='erased')"))
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='erased')", 7)
        el = await E(f"(()=>{{const l={U}.logs.find(l=>l[1]==='erased');return l?l[2]:null}})()")
        check('손전등을 켠 채 창만 보고 있는 보통 플레이: 둘째 부름 뒤에 지워짐', ok and el == 2, str(el))
        # 1장에서 문을 연 적이 있으면 셋째 부름이 바뀜
        await P.open('ch=2&carry=0,1')
        await pg.click('#start'); await E(f"{U}.timeScale = 0")
        ok = await to_event()
        await P.adv_until(f"{U}.logs.some(l=>l[1]==='behind'&&l[2]===3)", 12)
        check('1장에서 문을 연 적(doorOpened) → 셋째 부름 "…저번엔 열어 줬잖아."', ok and await P.subs('저번엔 열어 줬잖아'))

        # ───────── 4. 조기 엔딩 · 시작 위반 · 진행 저장 ─────────
        print('[조기 엔딩 · 시작 위반 · 이어하기]')
        await P.open('ch=2', clear=True)
        await pg.click('#start'); await E(f"{U}.timeScale = 0")
        await P.adv_until(f"{U}.state.objective==='승강장으로'", 12)
        await E(f"{U}.setPlayer(15.2, 30.0, Math.PI, 0.3)"); await E(f"{U}.advance(0.2)")
        await P.aim('phone'); await P.press_e()     # 휴대폰을 들고(화면을 연 채) 타지 않음
        await E(f"{U}.setPlayer(10, 29, Math.PI, 0)"); await E(f"{U}.advance(0.2)")
        await E(f"{U}.advance(59.1)"); w59 = await E("MOCK.ui.log.some(l=>l[0]==='subtitle'&&(l[3]||'').startsWith('이 열차는 곧'))")
        await E(f"{U}.advance(2.5)"); w61 = await E("MOCK.ui.log.some(l=>l[0]==='subtitle'&&(l[3]||'').startsWith('이 열차는 곧'))")
        check('승강장 60초: 문 차임 + waitPA(문은 안 닫힘)', not w59 and w61 and await E(f"{U}.game.doorSide()==='S'"))
        await E(f"{U}.advance(57)"); b119 = await E(f"{U}.state.beat")
        ok = await P.adv_until(f"{U}.state.beat==='leave'", 2)
        check('120초 안에 안 타면 조기 엔딩 leave', b119 == 'b0315' and ok)
        ok = await P.adv_until("MOCK.ui.state.endCard", 30)
        ec = await E("MOCK.ui.state.endCard")
        check('leave: 휴대폰 화면도 닫힘', not await E("MOCK.ui.phone.open"))
        check('leave: 문 닫힘 → 열차가 떠남 → 04:44 → 첫차 → leaveControl → 끝 카드(솔고개역 야간 근무일지, 04:44 첫차)', ok and ec['title'] == '솔고개역 야간 근무일지' and ec['rows'][-1]['time'] == '04:44' and ec['hook']['pen'] is None
              and await E("MOCK.ui.log.some(l=>l[0]==='timeCard'&&l[1]==='04:44')") and await P.subs('그 역엔 오늘 야간 근무자 배정이 없습니다'), json.dumps(ec, ensure_ascii=False))
        for v1, want_v, want_pos in [(0, 0, '38,-6,29'), (1, 0, '4.7,-6,33.65'), (2, 1, '5.55,-6,33.65'), (3, 2, None)]:
            await P.open(f'ch=2&carry={v1}')
            await pg.click('#start'); await E(f"{U}.timeScale = 0"); await E(f"{U}.advance(0.1)")
            g = await E(f"{U}.guest()")
            check(f'시작 위반 = max(0, v1−1): 1장 {v1} → 2장 {want_v}' + (f', 손님 {want_pos}' if want_pos else ''), await E(f"{U}.state.violations") == want_v and (want_pos is None or ','.join(str(x) for x in g['pos']) == want_pos), json.dumps(g))
        # 1장 끝 → 진행 저장 → '2장으로' → 2장 이어하기
        await pg.goto(URL + '?ch=1'); await pg.wait_for_timeout(900)
        await E("localStorage.removeItem('unclaimed.progress')")
        await pg.click('#start'); await E(f"{U}.fresh()"); await E(f"{U}.violate(5)"); await E(f"{U}.jump('b0240')"); await E(f"{U}.timeScale = 0")
        await E(f"{U}.press('KeyQ')"); await E(f"{U}.advance(6)"); await E(f"{U}.press('KeyQ')")
        ok = await P.adv_until(f"{U}.logs.some(l=>l[1]==='end choose')", 40)
        await E(f"{U}.world.officeDoor.open()"); await E(f"{U}.advance(0.1)")
        ok2 = await P.adv_until("MOCK.ui.state.gameOver", 10)
        check('1장 02:40 문을 엶 → 게임오버(g.memo.doorOpened)', ok and ok2 and await E(f"{U}.game.memo.doorOpened===true"))
        await E(f"{U}.retry()"); await E(f"{U}.advance(0.2)")
        await E(f"{U}.press('KeyQ')"); await E(f"{U}.advance(6)"); await E(f"{U}.press('KeyQ')")
        ok = await P.adv_until("MOCK.ui.state.endCard", 60)
        prog = await E("JSON.parse(localStorage.getItem('unclaimed.progress')||'null')")
        check('다시 해서 깸 → 끝 카드가 뜰 때 진행 저장 { chapter:2, v:끝 위반, flags:{ doorOpened:true } }', ok and prog and prog['chapter'] == 2 and prog['v'] == 1 and prog['flags'] == {'doorOpened': True}, json.dumps(prog))
        check('1장 끝 카드에 "2장으로"(onNext) → goChapter(2)', await E("MOCK.ui.state.endOpts && MOCK.ui.state.endOpts.onNext") and await E("(MOCK.ui._onNext(), MOCK.went.join(','))") == '2')
        await P.open('ch=2')
        check('2장(?ch=2, 저장 있음): carry = 저장 → 시작 위반 max(0, 1−1)=0, flags.opened', await E("MOCK.carry && MOCK.carry.v===1 && MOCK.carry.flags.doorOpened===true") and await E(f"{U}.game.flags.opened===true"))
        await E("MOCK.ui._cont()"); await E(f"{U}.timeScale = 0"); await E(f"{U}.advance(0.2)")
        check('이어하기(ui.onContinue) → 2장 b0315부터', await E(f"{U}.state.mode==='play' && {U}.state.beat==='b0315' && {U}.state.violations===0"))
        await E("localStorage.removeItem('unclaimed.progress')")

        # ───────── 5. 체크포인트 ─────────
        print('[체크포인트]')
        await P.open('ch=2'); await pg.click('#start'); await E(f"{U}.timeScale = 0")
        await P.fresh_jump('b0331'); await P.adv_until(f"{U}.game.doorSide()==='N'", 45)
        await E(f"{U}.violate(5); {U}.violate(5); {U}.violate(5)")
        await P.adv_until("MOCK.ui.state.gameOver", 12)
        await E(f"{U}.retry()"); await E(f"{U}.advance(0.1)")
        rs = await E(f"{U}.game.runState()")
        check('위반 3 → 게임오버 → b0331 체크포인트: 문 닫힘(장치 되돌림) → 다시 정차·북쪽 문', await E(f"{U}.state.beat==='b0331' && {U}.game.doorSide()===null") and await P.adv_until(f"{U}.game.doorSide()==='N'", 45), json.dumps({k: rs[k] for k in ('speed', 'moving', 'at')}))
        await b.close()

    bad = [e for e in errs]
    check('콘솔 에러/경고 0', not bad, '\n'.join(bad[:10]))
    n_ok = sum(1 for r in results if r[1])
    print(f'\n{n_ok}/{len(results)} 통과')
    sys.exit(0 if n_ok == len(results) else 1)


# ───────── 스모크: 실제 모듈로 2장 → 게임오버 ─────────
async def smoke(real):
    errs = []
    url = URL + '?ch=2&real=' + real
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME, args=ARGS)
        pg = await b.new_page(viewport={'width': 1000, 'height': 600})
        watch(pg, errs)
        await pg.route('**/fonts.googleapis.com/**', lambda r: r.abort())
        await pg.goto(url); await pg.wait_for_timeout(2500)
        E = pg.evaluate
        tag = real.replace(',', '-')
        await E("localStorage.removeItem('unclaimed.progress')")
        sel = '[data-act=start]' if 'ui' in real else '#start'
        await pg.click(sel); await E(f"{U}.timeScale = 4"); await pg.wait_for_timeout(500)
        for _ in range(80):
            if await E(f"{U}.state.control && {U}.state.objective==='승강장으로'"): break
            await pg.wait_for_timeout(200)
        await E(f"{U}.timeScale = 1")
        await pg.locator('#screen').screenshot(path=f'shots/game-ch2-{tag}-b0315.png')
        for beat in ['b0317', 'b0326', 'b0336']:
            await E(f"{U}.jump('{beat}')"); await pg.wait_for_timeout(1500)
            await pg.locator('#screen').screenshot(path=f'shots/game-ch2-{tag}-{beat}.png')
        await E(f"{U}.violate(1)"); await pg.wait_for_timeout(300)
        await E(f"{U}.violate(2); {U}.violate(4)"); await E(f"{U}.timeScale = 2")
        for _ in range(80):
            if await E(f"{U}.state.mode") == 'over': break
            await pg.wait_for_timeout(200)
        await pg.wait_for_timeout(1200)
        await pg.locator('#screen').screenshot(path=f'shots/game-ch2-{tag}-over.png')
        st = await E(f"({{beat:{U}.state.beat, mode:{U}.state.mode, v:{U}.state.violations, b0315:{U}.logs.some(l=>l[1]==='beat'&&l[2]==='b0315')}})")
        await b.close()
    bad = [e for e in errs]
    ok = not bad and st['b0315'] and st['mode'] == 'over' and st['v'] >= 3
    print('state', json.dumps(st))
    print('errors:', bad[:20] if bad else 'none')
    print('스모크(2장)', '통과' if ok else '실패', f'({real})')
    sys.exit(0 if ok else 1)

if '--real' in sys.argv:
    asyncio.run(smoke(sys.argv[sys.argv.index('--real') + 1]))
else:
    asyncio.run(main())
