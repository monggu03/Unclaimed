"""한글 글꼴을 게임에 넣을 크기로 줄인다(오프라인에서도 손글씨·타자기 느낌 유지).

원본(Google Fonts 저장소의 OFL TTF)을 받아 둔 폴더를 넘기면 vendor/fonts/ 에 woff2를 만든다.
Galmuri는 npm 패키지(node_modules/galmuri/dist, `npm install`)의 TTF를 쓴다.
  python3 tools/subset_fonts.py /path/to/ttf-dir

담는 글자: KS X 1001 한글 2,350자 + ASCII + 게임 코드·화면에 쓰인 모든 글자.
OFL 예약 이름(Nanum 등)이 있는 글꼴은 줄인 판본의 이름을 바꾼다(OFL 1.1 조항 3).
"""
import pathlib, sys
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '.')
OUT = ROOT / 'vendor' / 'fonts'

GALMURI = ROOT / 'node_modules' / 'galmuri' / 'dist'

# (원본 파일, 결과 파일, 새 이름 또는 None=이름 유지). 원본이 절대 경로가 아니면 넘겨받은 폴더 기준
FONTS = [
    (str(GALMURI / 'Galmuri11.ttf'), 'Galmuri11.woff2', None),
    (str(GALMURI / 'Galmuri9.ttf'), 'Galmuri9.woff2', None),
    ('SongMyung-Regular.ttf', 'SongMyung-sub.woff2', None),
    ('NotoSansKR[wght].ttf', 'NotoSansKR-sub.woff2', None),
    ('NanumPenScript-Regular.ttf', 'SolgogaePen.woff2', 'Solgogae Pen'),
    ('NanumGothicCoding-Regular.ttf', 'SolgogaeType.woff2', 'Solgogae Type'),
]


def charset():
    chars = set(chr(c) for c in range(0x20, 0x7f))
    for c in range(0xAC00, 0xD7A4):  # KS X 1001 완성형
        try:
            # 파이썬 euc_kr은 완성형 밖 글자도 8바이트 조합 시퀀스로 인코딩하므로 2바이트인 것만(=KS X 1001 2,350자)
            if len(chr(c).encode('euc_kr')) == 2: chars.add(chr(c))
        except UnicodeEncodeError:
            pass
    chars |= set('·…—–―‘’“”「」『』〈〉《》【】※○●◎◇◆□■△▲▽▼→←↑↓↔★☆♪♡♥℃°±×÷∼〜、。！？（）［］：；，．·ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎㅏㅓㅗㅜㅡㅣ')
    for p in list(ROOT.glob('js/**/*.js')) + list(ROOT.glob('css/*.css')) + [ROOT / 'index.html']:   # 장 폴더(js/ch1/ …)의 대사·수칙 포함
        chars |= set(p.read_text(encoding='utf-8'))
    return {ch for ch in chars if ord(ch) >= 0x20}


def rename(font, family):
    for rec in font['name'].names:
        if rec.nameID in (1, 16, 21):
            rec.string = family
        elif rec.nameID == 4:
            rec.string = family
        elif rec.nameID == 6:
            rec.string = family.replace(' ', '') + '-Regular'
        elif rec.nameID == 3:
            rec.string = family.replace(' ', '') + '-Regular;subset'


def main():
    text = ''.join(sorted(charset()))
    for src, dst, newname in FONTS:
        path = pathlib.Path(src) if pathlib.Path(src).is_absolute() else SRC / src
        opts = subset.Options()
        opts.flavor = 'woff2'
        opts.layout_features = ['*']
        opts.name_IDs = ['*']
        opts.name_languages = ['*']
        opts.notdef_outline = True
        font = TTFont(str(path))
        sub = subset.Subsetter(opts)
        sub.populate(text=text)
        sub.subset(font)
        if newname:
            rename(font, newname)
        font.flavor = 'woff2'
        font.save(str(OUT / dst))
        print(f'{dst}: {(OUT / dst).stat().st_size // 1024} KB')


if __name__ == '__main__':
    main()
