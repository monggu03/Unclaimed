#!/usr/bin/env python3
"""헤드리스 크롬으로 페이지를 열어 스크린샷 + 에러 수집.
사용: python3 tests/shot.py <url> <out.png> [wait_ms=1500] [js_to_eval_before_shot] [--click selector] [--size 1280x900] [--el selector]
예:   python3 tests/shot.py http://localhost:8101/tests/world.html shots/world-1.png 2000 "window.T.look(10,2)"
"""
import asyncio, sys
from playwright.async_api import async_playwright
import os
CHROME = {'executable_path': '/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {}

async def main():
    a = sys.argv[1:]
    url, out = a[0], a[1]
    wait = int(a[2]) if len(a) > 2 and a[2].isdigit() else 1500
    js = a[3] if len(a) > 3 and not a[3].startswith('--') else None
    click = a[a.index('--click') + 1] if '--click' in a else None
    size = a[a.index('--size') + 1] if '--size' in a else '1280x900'
    el = a[a.index('--el') + 1] if '--el' in a else None
    w, h = map(int, size.split('x'))
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME,
            args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width': w, 'height': h})
        pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)))
        pg.on('console', lambda m: errs.append(m.type.upper() + ' ' + m.text) if m.type in ('error', 'warning') and 'GPU stall' not in m.text else None)
        await pg.route('**/fonts.googleapis.com/**', lambda r: r.abort())
        await pg.route('**/fonts.gstatic.com/**', lambda r: r.abort())
        await pg.goto(url)
        await pg.wait_for_timeout(600)
        if click:
            await pg.click(click)
        await pg.wait_for_timeout(wait)
        if js:
            res = await pg.evaluate(js)
            if res is not None: print('EVAL', res)
            await pg.wait_for_timeout(500)
        if el:
            await pg.locator(el).screenshot(path=out)
        else:
            await pg.screenshot(path=out)
        await b.close()
    print('saved', out)
    print('errors:', errs[:30] if errs else 'none')

asyncio.run(main())
