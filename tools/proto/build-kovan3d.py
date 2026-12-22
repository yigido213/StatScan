# Kovan 3D prototipi: motor + three.js + fontlar tek HTML'e gomulur.
# Kullanim: python3 build-kovan3d.py <three.min.js> <fontsource dizini> <cikti.html>
import sys, re, base64, pathlib
here = pathlib.Path(__file__).resolve().parent
three, fonts, out = map(pathlib.Path, sys.argv[1:])
app = (here / '../../app/StatScan.html').read_text(encoding='utf-8')
a = app.index('<script>\n/* StatScan engine') + 8
engine = app[a:app.index('</script>', a)]
css = ''
for d, fam, weights in (('fraunces', 'Fraunces', (600, 900)), ('instrument-sans', 'Instrument Sans', (500, 700))):
    for w in weights:
        sheet = (fonts / d / f'{w}.css').read_text()
        for sub in ('latin-ext', 'latin'):
            block = re.search(r'/\* %s-%s-%d-normal \*/.*?\}' % (d, sub, w), sheet, re.S).group(0)
            u = re.search(r'unicode-range: ([^;]+);', block).group(1)
            data = base64.b64encode((fonts / d / 'files' / f'{d}-{sub}-{w}-normal.woff2').read_bytes()).decode()
            css += f"@font-face{{font-family:'{fam}';font-weight:{w};src:url(data:font/woff2;base64,{data}) format('woff2');unicode-range:{u}}}\n"
html = (here / 'kovan3d.html').read_text(encoding='utf-8')
lib = three.read_text(encoding='utf-8')
for key, val in (('/*FONTS*/', css), ('/*ENGINE*/', engine), ('/*THREE*/', lib)):
    assert '</script' not in val
    html = html.replace(key, val, 1)
out.write_text(html, encoding='utf-8')
