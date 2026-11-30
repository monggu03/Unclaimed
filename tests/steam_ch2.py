#!/usr/bin/env python3
"""2장 「회송」 스팀 스크린샷 재현: index.html?ch=2&capture 를 1920×1080으로 열어 컷을 찍는다(HUD 없음).
사용: python3 tests/steam_ch2.py [base=http://localhost:8100] [--only 01,02] [--out shots]
  01 솔고개 승강장: 불 켜진 3호차 창 너머 남자의 뒷모습, 승강장 바닥에 켜진 휴대폰 (b0315)
  02 안골: 열린 문 바로 밖에 선 얼굴 없는 사람, 손전등 (b0331)
  03 1호차: 휴대폰 문자 화면, 마지막 문자 옆 '1'이 꺼지기 직전 (b0336)
  x1 2호차 4초: 불이 들어온 칸, 좌석의 검은 덩어리들 (b0326) — 후보(--only x1)
  x2 빈터: 재개발 현수막이 걸린 출구 (end) — 후보(--only x2)
게임 시간은 timeScale 0 + advance로 맞추고, UI 카드(실시간 타이머)만 실제로 기다린다.
"""
import asyncio, sys, os
from playwright.async_api import async_playwright

CHROME = {'executable_path': '/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {}
ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']
BASE = next((a for a in sys.argv[1:] if a.startswith('http')), 'http://localhost:8100').rstrip('/')
OUT = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else 'shots'
ONLY = set(sys.argv[sys.argv.index('--only') + 1].split(',')) if '--only' in sys.argv else {'01', '02', '03'}
U = 'window.UNCLAIMED'

# 컷마다 (이름, 단계들). 단계: ('js', expr) | ('adv', 게임초) | ('wait', 실제ms) | ('shot',)
DOORS_OPEN = f"(()=>{{const U={U}; for(let i=0;i<900;i++){{ if(U.game.doorsOpen()) return i; U.advance(0.1);}} return -1}})()"
C2_FLASH = f"(()=>{{const U={U}; U.logs.length=0; for(let i=0;i<900;i++){{ if(U.logs.some(l=>l[1]==='c2 flash')) return i; U.advance(0.1);}} return -1}})()"
PHONE_READY = f"(()=>{{const U={U}; for(let i=0;i<600;i++){{ if(U.game.flags.phoneReady) return i; U.advance(0.1);}} return -1}})()"
CUTS = {
    '01': [  # b0315 승강장 — 장 카드·시간 카드·검은 화면 걷힘은 실시간이라 그만큼 기다림
        ('js', f"{U}.jump('b0315'); {U}.timeScale = 0; 1"),
        ('adv', 0.7), ('wait', 5800), ('adv', 0.5), ('wait', 2600), ('adv', 3.0), ('wait', 1800), ('adv', 1.6),
        ('js', f"{U}.setPlayer(11.2, 29.0, Math.PI, 0); {U}.lookAt(16.2, -4.95, 32.6); {U}.player.roll = 0; 1"),
        ('adv', 0.6), ('shot',),
    ],
    '02': [  # b0331 안골
        ('js', f"{U}.jump('b0331'); {U}.timeScale = 0; 1"),
        ('js', DOORS_OPEN), ('adv', 2.4),
        ('js', f"{U}.setPlayer(35.6, 33.55, 0, 0); {U}.lookAt(37.6, -4.45, 35.75); 1"),
        ('adv', 0.4), ('shot',),
    ],
    'x1': [  # b0326 2호차 4초
        ('js', f"{U}.jump('b0326'); {U}.timeScale = 0; 1"),
        ('js', C2_FLASH),
        ('js', f"{U}.press('KeyF'); {U}.setPlayer(24.2, 33.5, -Math.PI/2, 0); {U}.lookAt(34.0, -4.75, 33.75); 1"),
        ('adv', 0.8), ('shot',),
    ],
    '03': [  # b0336 휴대폰 '1' — '1'은 read() 1.1초(실시간)에 꺼지므로 곧바로 찍음
        ('js', f"{U}.jump('b0336'); {U}.timeScale = 0; 1"),
        ('js', PHONE_READY),
        ('js', f"{U}.setPlayer(49.98, 33.85, Math.PI, 0); {U}.press('KeyF'); {U}.aim('phonePlace'); 1"),
        ('adv', 0.1), ('js', f"{U}.press('KeyE'); 1"), ('adv', 0.1), ('shot', 650),
    ],
    'x2': [  # end 빈터
        ('js', f"{U}.jump('end'); {U}.timeScale = 0; 1"),
        ('js', DOORS_OPEN), ('adv', 2.0),
        ('js', f"{U}.setPlayer(52.2, 32.9, 0, 0); {U}.lookAt(48.6, -4.1, 27.0); {U}.player.roll = 0; 1"),
        ('adv', 0.4), ('shot',),
    ],
}


async def main():
    os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME, args=ARGS)
        for name, steps in CUTS.items():
            if ONLY and name not in ONLY:
                continue
            pg = await b.new_page(viewport={'width': 1920, 'height': 1080}, device_scale_factor=1)
            errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.route('**/fonts.googleapis.com/**', lambda r: r.abort())
            await pg.route('**/fonts.gstatic.com/**', lambda r: r.abort())
            await pg.goto(BASE + '/index.html?ch=2&capture')
            await pg.wait_for_function('window.UNCLAIMED && document.querySelector(".u-title [data-act=start]")', timeout=90000)
            await pg.wait_for_timeout(1200)
            await pg.evaluate("localStorage.removeItem('unclaimed.progress')")
            await pg.click('.u-title [data-act=start]')
            await pg.wait_for_timeout(2500)
            for st in steps:
                if st[0] == 'js':
                    await pg.evaluate(st[1])
                elif st[0] == 'adv':
                    await pg.evaluate(f"{U}.advance({st[1]})")
                elif st[0] == 'wait':
                    await pg.wait_for_timeout(st[1])
                elif st[0] == 'shot':
                    await pg.wait_for_timeout(st[1] if len(st) > 1 else 500)
                    path = os.path.join(OUT, f'steam-ch2-{name}.png')
                    await pg.screenshot(path=path)
                    print('saved', path, '(errors: %s)' % (errs[:3] or 'none'), flush=True)
            await pg.close()
        await b.close()

asyncio.run(main())
