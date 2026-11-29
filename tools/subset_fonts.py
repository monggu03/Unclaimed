"""한글 글꼴을 게임에 넣을 크기로 줄인다(오프라인에서도 손글씨·타자기 느낌 유지).

원본(Google Fonts 저장소의 OFL TTF)을 받아 둔 폴더를 넘기면 vendor/fonts/ 에 woff2를 만든다.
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

# (원본 파일, 결과 파일, 새 이름 또는 None=이름 유지)
FONTS = [
    ('SongMyung-Regular.ttf', 'SongMyung-sub.woff2', None),
    ('NotoSansKR[wght].ttf', 'NotoSansKR-sub.woff2', None),
    ('NanumPenScript-Regular.ttf', 'SolgogaePen.woff2', 'Solgogae Pen'),
    ('NanumGothicCoding-Regular.ttf', 'SolgogaeType.woff2', 'Solgogae Type'),
]


def charset():
    chars = set(chr(c) for c in range(0x20, 0x7f))
    for c in range(0xAC00, 0xD7A4):  # KS X 1001 완성형
        try:
            chr(c).encode('euc_kr'); chars.add(chr(c))
        except UnicodeEncodeError:
            pass
    chars |= set('·…—–―‘’“”「」『』〈〉《》【】※○●◎◇◆□■△▲▽▼→←↑↓↔★☆♪♡♥℃°±×÷∼〜、。！？（）［］：；，．·ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎㅏㅓㅗㅜㅡㅣ')
    for p in list(ROOT.glob('js/*.js')) + list(ROOT.glob('css/*.css')) + [ROOT / 'index.html']:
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
        path = SRC / src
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
