#!/usr/bin/env python3
"""모든 회귀 테스트를 한 번에 돌린다(npm test).

  python3 tests/run_all.py            # 서버가 없으면 8100에 띄우고 끝나면 내림
  python3 tests/run_all.py --quick    # playthrough(가장 오래 걸림) 빼고

순서: UI 페이지 검사 → 소리 페이지 검사 → 1장 게임 로직(실제 render·world·props) → 1장 스모크 → 2장 로직 → 2장 스모크 →
막차 이후(길찾기·그것 AI·hunt 한 판·방탈출판 한 판) → 실제 페이지 처음부터 끝까지(1장).
하나라도 실패하면 exit 1.
"""
import asyncio, os, socket, subprocess, sys, time, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8100
BASE = f'http://localhost:{PORT}'
CHROME = {'executable_path': '/usr/bin/google-chrome'} if os.path.exists('/usr/bin/google-chrome') else {}
ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required']


def server_up():
    try:
        urllib.request.urlopen(BASE + '/index.html', timeout=2).read(1)
        return True
    except Exception:
        return False


async def page_check(path, expr, judge, timeout_ms):
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME, args=ARGS)
        pg = await b.new_page(viewport={'width': 1280, 'height': 800})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(BASE + path)
        await pg.wait_for_function('window.T && (window.T.ready !== false)', timeout=30000)
        await pg.wait_for_timeout(500)
        res = await asyncio.wait_for(pg.evaluate(expr), timeout_ms / 1000)
        await b.close()
    ok, msg = judge(res)
    if errs:
        ok, msg = False, msg + f' / 페이지 에러 {errs[:3]}'
    return ok, msg


def judge_ui(res):
    fails = [r for r in res if not r.get('ok')]
    return not fails, f'{len(res) - len(fails)}/{len(res)}' + (f' 실패: {[f["name"] for f in fails][:5]}' if fails else '')


def judge_audio(res):
    fails = res.get('fails') or []
    return bool(res.get('ok')), res.get('summary', '') + (f' 실패: {fails[:5]}' if fails else '')


def run(cmd):
    t = time.time()
    r = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
    tail = (r.stdout.strip().splitlines() or [''])[-1]
    return r.returncode == 0, f'{tail} ({time.time() - t:.0f}초)', r


def main():
    srv = None
    if not server_up():
        srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT)], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            if server_up(): break
            time.sleep(0.1)
    results = []
    try:
        results.append(('UI 페이지', *asyncio.run(page_check('/tests/ui.html', 'window.T.checks()', judge_ui, 120000))))
        results.append(('소리 페이지', *asyncio.run(page_check('/tests/audio.html', 'window.T.check()', judge_audio, 420000))))
        ok, msg, _ = run([sys.executable, 'tests/game_run.py', f'{BASE}/tests/game.html?real=render,world,props'])
        results.append(('게임 로직', ok, msg))
        ok, msg, _ = run([sys.executable, 'tests/game_run.py', f'{BASE}/tests/game.html', '--real', 'render,ui,audio,world,props'])
        results.append(('스모크(실제 모듈 전부)', ok, msg))
        ok, msg, _ = run([sys.executable, 'tests/game_run_ch2.py', f'{BASE}/tests/game.html', '--mods', 'world,props,render'])
        results.append(('2장 로직(실제 world·props·render)', ok, msg))
        ok, msg, _ = run([sys.executable, 'tests/game_run_ch2.py', f'{BASE}/tests/game.html', '--real', 'render,ui,audio,world,props'])
        results.append(('2장 스모크(실제 모듈 전부)', ok, msg))
        ok, msg, _ = run(['node', 'tests/hunt_nav.mjs'])
        results.append(('막차 이후: 길찾기 격자', ok, msg))
        ok, msg, _ = run(['node', 'tests/hunt_ai.mjs'])
        results.append(('막차 이후: 그것 AI', ok, msg))
        ok, msg, _ = run([sys.executable, 'tests/hunt_run.py', f'{BASE}/?ch=hunt'])
        results.append(('막차 이후(hunt): 실제 페이지 한 판', ok, msg))
        ok, msg, _ = run([sys.executable, 'tests/escape_run.py', f'{BASE}/?ch=escape'])
        results.append(('방탈출판: 방 ①~⑥ 한 판', ok, msg))
        if '--quick' not in sys.argv:
            ok, msg, _ = run([sys.executable, 'tests/playthrough.py', f'{BASE}/?ch=1'])
            results.append(('처음부터 끝까지', ok, msg))
    finally:
        if srv: srv.terminate()
    width = max(len(n) for n, *_ in results)
    for name, ok, msg in results:
        print(f"{'OK  ' if ok else 'FAIL'} {name.ljust(width)}  {msg}")
    sys.exit(0 if all(ok for _, ok, _ in results) else 1)


if __name__ == '__main__':
    main()
