#!/usr/bin/env python3
"""「막차 이후」 방탈출판 지도 검사 + 스크린샷 (World 담당).

  python3 tests/escape_world.py                    # 검사(API·격자 닿음·잠금·이상현상 되돌림·리프트·바닥·라이트) + 방 장치 스크린샷 + 이상현상 보통/이상 짝
  python3 tests/escape_world.py --no-shots         # 검사만
  python3 tests/escape_world.py --views keybox,hoist
  python3 tests/escape_world.py --anoms lightOut,figure
  python3 tests/escape_world.py --map              # 격자 지도(shots/escape-world-map.png: 초록 = 본 지도, 분홍 = 환승통로, 빨강 = 못 감)

스크린샷은 게임 Renderer(?render: 160×90, 손전등 원 안 480×270)로 찍음 → shots/escape-world-<구도>.png,
이상현상은 shots/escape-anom-<이름>.png(왼쪽 보통 | 오른쪽 이상, 같은 구도).
서버가 없으면 PORT(기본 8141)에 띄우고 끝나면 내림. 검사가 하나라도 실패하면 exit 1.
"""
import asyncio, json, os, subprocess, sys, time, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get('PORT', '8141'))
BASE = f'http://localhost:{PORT}'
CHROME = {'executable_path': '/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {}
ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
DEFAULT_VIEWS = ['dormWake', 'coat', 'coatFall', 'keybox', 'keyboxOpen', 'phone', 'phoneLift', 'monitor', 'loopDoor', 'loopDoorOn', 'stalls', 'tankOpen', 'dryer',
                 'ghost', 'ghostLit', 'loopStart', 'loopMid', 'loopBack', 'loopFar', 'stairsGate', 'stairsGateIn', 'storage', 'storageShelf', 'trackGate', 'trackGateOpen',
                 'hoist', 'hoistArrive', 'hoistLog', 'hoistPanel', 'hoistRide', 'hoistTop', 'tunnelCall']
ANOMS = ['posterEyes', 'posterSame', 'clockBack', 'lightOut', 'signRed', 'figure', 'lineBend', 'twoExt', 'coatBench', 'mirrorSign', 'longer', 'wrongNumber']


def server_up():
    try:
        urllib.request.urlopen(BASE + '/index.html', timeout=2).read(1)
        return True
    except Exception:
        return False


def pair(a, b, out, label):
    try:
        from PIL import Image, ImageDraw
    except Exception:
        return False
    A, B = Image.open(a), Image.open(b)
    W, H = A.size
    C = Image.new('RGB', (W * 2 + 8, H + 22), (20, 20, 24))
    C.paste(A, (0, 22)); C.paste(B, (W + 8, 22))
    d = ImageDraw.Draw(C)
    d.text((6, 4), label + ' - normal', fill=(200, 200, 200)); d.text((W + 14, 4), label + ' - anomaly', fill=(255, 190, 120))
    C.save(out)
    return True


async def main():
    from playwright.async_api import async_playwright
    a = sys.argv[1:]
    views = DEFAULT_VIEWS
    anoms = ANOMS
    if '--views' in a:
        views = [v for v in a[a.index('--views') + 1].split(',') if v]
        if '--anoms' not in a:
            anoms = []
    if '--anoms' in a:
        anoms = [v for v in a[a.index('--anoms') + 1].split(',') if v]
        if '--views' not in a:
            views = []
    if '--no-shots' in a:
        views, anoms = [], []
    errs = []
    ok = True
    shots = os.path.join(ROOT, 'shots')
    os.makedirs(shots, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME, args=ARGS)
        pg = await b.new_page(viewport={'width': 1280, 'height': 760})
        pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
        pg.on('console', lambda m: errs.append(m.type.upper() + ' ' + m.text) if m.type in ('error', 'warning') and 'GPU stall' not in m.text else None)
        if '--no-checks' not in a or '--map' in a:
            await pg.goto(BASE + '/tests/escape_world.html')
            await pg.wait_for_function('window.T && window.T.ready', timeout=90000)
            await pg.wait_for_timeout(500)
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
            await pg.locator('#map').screenshot(path=os.path.join(shots, 'escape-world-map.png'))
            print('saved shots/escape-world-map.png')
        if views or anoms:
            await pg.goto(BASE + '/tests/escape_world.html?render')
            await pg.wait_for_function('window.T && window.T.ready', timeout=90000)
            await pg.wait_for_timeout(800)
        for v in views:
            await pg.evaluate(f'T.view({json.dumps(v)})')
            await pg.wait_for_timeout(900)
            out = os.path.join(shots, f'escape-world-{v}.png')
            await pg.locator('#c').screenshot(path=out)
            print('saved', os.path.relpath(out, ROOT))
        for n in anoms:
            files = []
            for on in (False, True):
                await pg.evaluate(f'T.anom({json.dumps(n)}, {json.dumps(on)})')
                await pg.wait_for_timeout(1100)
                out = os.path.join(shots, f'escape-anom-{n}-{"on" if on else "off"}.png')
                await pg.locator('#c').screenshot(path=out)
                files.append(out)
            outp = os.path.join(shots, f'escape-anom-{n}.png')
            if pair(files[0], files[1], outp, n):
                for f in files:
                    os.remove(f)
                print('saved', os.path.relpath(outp, ROOT))
            else:
                print('saved', ', '.join(os.path.relpath(f, ROOT) for f in files))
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
