#!/usr/bin/env python3
"""「막차 이후」 지도 검사 + 스크린샷 (World 담당).

  python3 tests/hunt_world.py                     # 검사(격자 닿음·바닥 겹침·라이트·API) + 주요 구도 스크린샷(shots/hunt-world-*.png)
  python3 tests/hunt_world.py --render            # Render 담당 Renderer(저해상도 합성)로 스크린샷
  python3 tests/hunt_world.py --views office,cart # 고른 구도만
  python3 tests/hunt_world.py --no-shots          # 검사만
  python3 tests/hunt_world.py --map               # 격자 지도 그림(shots/hunt-world-map.png)

서버가 없으면 8101(World 포트)에 띄우고 끝나면 내림. 검사가 하나라도 실패하면 exit 1.
"""
import asyncio, json, os, socket, subprocess, sys, time, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get('PORT', '8101'))
BASE = f'http://localhost:{PORT}'
CHROME = {'executable_path': '/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {}
ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
DEFAULT_VIEWS = ['office', 'officeLocker', 'dorm', 'concourse', 'shutter', 'outside', 'restroom', 'stall', 'stairs', 'machine', 'lounge', 'loungeUnder', 'storage',
                 'platform', 'westway', 'lair', 'stepsE', 'tunnel', 'niche', 'nicheIn', 'cart', 'binteo', 'binteo2', 'binteoOffice', 'binteoStairs']


def server_up():
    try:
        urllib.request.urlopen(BASE + '/index.html', timeout=2).read(1)
        return True
    except Exception:
        return False


async def main():
    from playwright.async_api import async_playwright
    a = sys.argv[1:]
    use_r = '--render' in a
    views = DEFAULT_VIEWS
    if '--views' in a:
        views = a[a.index('--views') + 1].split(',')
    if '--no-shots' in a:
        views = []
    errs = []
    ok = True
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME, args=ARGS)
        pg = await b.new_page(viewport={'width': 1280, 'height': 760})
        pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
        pg.on('console', lambda m: errs.append(m.type.upper() + ' ' + m.text) if m.type in ('error', 'warning') and 'GPU stall' not in m.text else None)
        await pg.goto(BASE + '/tests/hunt_world.html' + ('?render' if use_r else ''))
        await pg.wait_for_function('window.T && window.T.ready', timeout=60000)
        await pg.wait_for_timeout(800)
        if '--no-checks' not in a:
            t = time.time()
            rep = await pg.evaluate('T.checks()')
            print(f'checks ({time.time() - t:.1f}s):')
            fails = rep.pop('fails')
            print(json.dumps(rep, ensure_ascii=False, indent=1))
            if fails:
                ok = False
                print('FAILS:')
                for f in fails:
                    print('  -', f)
            else:
                print('ALL CHECKS OK')
        if '--map' in a:
            await pg.evaluate('T.map(4)')
            await pg.wait_for_timeout(200)
            await pg.locator('#map').screenshot(path=os.path.join(ROOT, 'shots', 'hunt-world-map.png'))
            print('saved shots/hunt-world-map.png')
            await pg.evaluate("document.getElementById('map').style.display='none'")
        for v in views:
            await pg.evaluate(f'T.view({json.dumps(v)})')
            await pg.wait_for_timeout(700 if use_r else 350)
            m = await pg.evaluate('T.measure ? T.measure() : null') if not use_r else None
            out = os.path.join(ROOT, 'shots', f'hunt-world-{v}{"-r" if use_r else ""}.png')
            await pg.locator('#c').screenshot(path=out)
            print('saved', os.path.relpath(out, ROOT), m or '')
        await b.close()
    if errs:
        print('page errors:', errs[:20])
        if any(e.startswith('PAGEERROR') for e in errs):
            ok = False
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    srv = None
    if not server_up():
        srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT)], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            if server_up():
                break
            time.sleep(0.1)
    try:
        asyncio.run(main())
    finally:
        if srv:
            srv.terminate()
