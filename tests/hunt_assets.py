#!/usr/bin/env python3
"""「막차 이후」 인물·물건·소리 확인(서버를 이 프로세스 안에서 띄움 — 따로 서버가 없어도 됨).

  python3 tests/hunt_assets.py checks              # tests/hunt_assets.html T.checks() (모델 + ?procedural)
  python3 tests/hunt_assets.py shots [접두어]        # shots/hunt-*.png: '그것' 자세·얼굴·거리, 물건 (맨 WebGL + 게임 Renderer)
  python3 tests/hunt_assets.py audio [--full]      # tests/audio.html T.checkHunt() (--full이면 T.check() 전체)
"""
import asyncio, functools, http.server, json, os, sys, threading

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROME = {'executable_path': '/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {}
ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f'http://127.0.0.1:{srv.server_address[1]}'


async def open_page(p, url, size=(1000, 600)):
    b = await p.chromium.launch(**CHROME, args=ARGS)
    pg = await b.new_page(viewport={'width': size[0], 'height': size[1]})
    errs = []
    pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
    pg.on('console', lambda m: errs.append(m.type.upper() + ' ' + m.text) if m.type in ('error', 'warning') and 'GPU stall' not in m.text else None)
    await pg.goto(url)
    await pg.wait_for_function('window.T && window.T.ready !== false', timeout=60000)
    return b, pg, errs


async def checks(base):
    from playwright.async_api import async_playwright
    bad = 0
    async with async_playwright() as p:
        for q in ['', '?procedural']:
            b, pg, errs = await open_page(p, base + '/tests/hunt_assets.html' + q)
            res = await pg.evaluate('window.T.checks()')
            tris = await pg.evaluate('window.T.tris()')
            fails = [r for r in res if not r['ok']]
            bad += len(fails) + len([e for e in errs if 'PAGEERROR' in e])
            print(f'[{q or "model"}] {len(res) - len(fails)}/{len(res)} ok  tris {json.dumps(tris)}')
            for r in fails: print('  FAIL', r['name'])
            for e in errs: print('  ', e)
            await b.close()
    return bad == 0


SHOTS = [
    # (이름, 페이지 쿼리, JS)
    ('grey-face', '', "T.view('face', { dist: 0.45, light: 'dark', grey: true })"),
    ('grey-face3q', '', "T.view('face', { dist: 0.6, light: 'dark', grey: true, yaw: 150 })"),
    ('grey-side', '', "T.view('side', { grey: true })"),
    ('grey-lineup', '', "T.view('lineup', { grey: true })"),
    ('lineup', '', "T.view('lineup')"),
    ('side', '', "T.view('side')"),
    ('lineup-proc', '?procedural', "T.view('lineup')"),
    ('side-proc', '?procedural', "T.view('side')"),
    ('face-1m', '', "T.view('face', { dist: 1 })"),
    ('face-listen', '', "T.view('face', { pose: 'listen' })"),
    ('dark-lineup', '', "T.view('lineup', { light: 'dark', flash: true })"),
    ('items', '', "T.view('items', { lying: true })"),
    ('items-far', '', "T.view('itemsFar')"),
    # 게임 Renderer(저해상도 합성)
    ('R-face', '?render', "T.view('face', { dist: 1 })"),
    ('R-face-sheen', '?render', "T.view('face', { dist: 1, sheen: true })"),
    ('R-face-sheen-05', '?render', "T.view('face', { dist: 0.45, sheen: true, light: 'dark' })"),
    ('R-face-05', '?render', "T.view('face', { dist: 0.45, light: 'dark' })"),
    ('R-far4', '?render', "T.view('far', { dist: 4 })"),
    ('R-far8', '?render', "T.view('far', { dist: 8 })"),
    ('R-far4-listen', '?render', "T.view('far', { dist: 4, pose: 'listen' })"),
    ('R-run6', '?render', "T.view('far', { dist: 6, pose: 'runL', yaw: 160 })"),
    ('R-walk-side', '?render', "T.view('far', { dist: 4.5, pose: 'walkL', yaw: 90 })"),
    ('R-dark8', '?render', "T.view('far', { dist: 8, light: 'dark' })"),
    ('R-items', '?render', "T.view('items', { lying: true })"),
    ('R-items-far', '?render', "T.view('itemsFar')"),
    ('R-items-far-dim', '?render', "T.view('itemsFar', { light: 'dim', dist: 3 })"),
]


async def shots(base, prefix='hunt', only=None):
    from playwright.async_api import async_playwright
    os.makedirs(os.path.join(ROOT, 'shots'), exist_ok=True)
    async with async_playwright() as p:
        pages = {}
        for name, q, js in SHOTS:
            if only and not any(o in name for o in only): continue
            if q not in pages: pages[q] = await open_page(p, base + '/tests/hunt_assets.html' + q)
            b, pg, errs = pages[q]
            r = await pg.evaluate(js)
            await pg.wait_for_timeout(900 if 'render' in q else 400)
            out = os.path.join(ROOT, 'shots', f'{prefix}-{name}.png')
            await pg.locator('#c').screenshot(path=out)
            print('saved', os.path.relpath(out, ROOT), r)
        for q, (b, pg, errs) in pages.items():
            if errs: print(q or 'raw', 'errors:', errs[:10])
            await b.close()


async def audio(base, full=False, linear=False):
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b, pg, errs = await open_page(p, base + '/tests/audio.html')
        await pg.wait_for_timeout(300)
        res = await asyncio.wait_for(pg.evaluate('window.T.check()' if full else 'window.T.checkHunt({ linear: %s })' % ('true' if linear else 'false')), 600)
        await b.close()
    print(res.get('summary'))
    for f in res.get('fails') or []: print('  FAIL', f)
    H = res.get('hunt') or {}
    print('ref', json.dumps(H.get('ref')))
    for k, v in (H.get('levels') or {}).items(): print(f'  {k:18s} {v:7.1f}  peak {(H.get("peaks") or {}).get(k, "")}')
    for k, v in (H.get('tests') or {}).items(): print('  ', k, json.dumps(v, ensure_ascii=False))
    for e in errs: print('  ', e)
    return bool(res.get('ok'))


def main():
    a = sys.argv[1:] or ['checks']
    srv, base = serve()
    try:
        if a[0] == 'checks': ok = asyncio.run(checks(base))
        elif a[0] == 'shots': ok = asyncio.run(shots(base, a[1] if len(a) > 1 and not a[1].startswith('-') else 'hunt', [x[2:] for x in a if x.startswith('--') and x != '--'] or None)) or True
        elif a[0] == 'audio': ok = asyncio.run(audio(base, '--full' in a, '--linear' in a))
        elif a[0] == 'eval': ok = asyncio.run(evaluate(base, a[1], a[2]))   # eval <페이지 경로+쿼리> <JS>
        else: print(__doc__); ok = False
    finally:
        srv.shutdown()
    sys.exit(0 if ok else 1)


async def evaluate(base, path, js):
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b, pg, errs = await open_page(p, base + path)
        res = await asyncio.wait_for(pg.evaluate(js), 600)
        await b.close()
    print(json.dumps(res, ensure_ascii=False, indent=1) if not isinstance(res, str) else res)
    for e in errs: print('  ', e)
    return True


if __name__ == '__main__':
    main()
