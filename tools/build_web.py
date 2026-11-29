"""웹 호스트용 빌드: 실행에 필요한 파일만 dist/에 모은다.

  python3 tools/build_web.py            → dist/

.glb를 못 올리는 호스트(예: Claude 아티팩트)를 위해 figures.glb를 glTF JSON(버퍼를 data URI로 넣음)
figures.gltf.json으로 바꾸고, dist/index.html에 <meta name="unclaimed-figures">로 그 경로를 알려 준다.
js/ 아래는 하위 폴더(장 폴더 js/ch1/ 등)까지 전부 넣는다.
테스트 페이지, 원본 three(비최소화), 도구 스크립트는 넣지 않는다.
"""
import base64, json, pathlib, re, shutil, struct

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST = ROOT / 'dist'
KEEP = [
    'index.html', 'css/ui.css',
    *[p.relative_to(ROOT).as_posix() for p in sorted((ROOT / 'js').rglob('*.js'))],   # js/*.js + 장 폴더(js/ch1/ …)
    'vendor/three.module.min.js', 'vendor/three.core.min.js',
    'vendor/jsm/loaders/GLTFLoader.js', 'vendor/jsm/utils/BufferGeometryUtils.js', 'vendor/jsm/utils/SkeletonUtils.js',
    *[f'vendor/fonts/{p.name}' for p in sorted((ROOT / 'vendor/fonts').iterdir()) if p.suffix in ('.woff2', '.md', '.txt')],
    'vendor/LICENSES.md', 'vendor/THREE-LICENSE.txt',
]
FIG_JSON = 'vendor/makehuman/figures.gltf.json'


def glb_to_gltf_json(src: pathlib.Path) -> str:
    b = src.read_bytes()
    magic, ver, total = struct.unpack_from('<4sII', b, 0)
    assert magic == b'glTF' and ver == 2, 'GLB 2.0이 아님'
    off, doc, binc = 12, None, b''
    while off < total:
        ln, typ = struct.unpack_from('<I4s', b, off)
        data = b[off + 8: off + 8 + ln]
        if typ == b'JSON': doc = json.loads(data.decode('utf-8'))
        elif typ == b'BIN\x00': binc = data
        off += 8 + ln
    doc['buffers'][0]['uri'] = 'data:application/octet-stream;base64,' + base64.b64encode(binc).decode('ascii')
    return json.dumps(doc, separators=(',', ':'))


def main():
    if DIST.exists(): shutil.rmtree(DIST)
    for rel in KEEP:
        dst = DIST / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT / rel, dst)
    (DIST / FIG_JSON).parent.mkdir(parents=True, exist_ok=True)
    (DIST / FIG_JSON).write_text(glb_to_gltf_json(ROOT / 'vendor/makehuman/figures.glb'))
    html = (DIST / 'index.html').read_text(encoding='utf-8')
    html = re.sub(r'<link rel="preload" href="vendor/makehuman/figures\.glb"[^>]*>',
                  f'<link rel="preload" href="{FIG_JSON}" as="fetch" type="application/json" crossorigin>\n<meta name="unclaimed-figures" content="{FIG_JSON}">', html)
    (DIST / 'index.html').write_text(html, encoding='utf-8')
    n = sum(1 for p in DIST.rglob('*') if p.is_file())
    size = sum(p.stat().st_size for p in DIST.rglob('*') if p.is_file())
    print(f'dist/: 파일 {n}개, {size / 1e6:.2f} MB')


if __name__ == '__main__':
    main()
