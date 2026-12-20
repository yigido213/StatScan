#!/usr/bin/env python3
"""Seyrek (sparse) MSIX uretir ve osslsigncode ile imzalar. Kullanim: build_msix.py <cikis_klasoru> <pfx> <pfx_parolasi>
Windows araclari (makeappx/signtool) GEREKMEZ: AppxManifest + AppxBlockMap + [Content_Types] elle yazilir."""
import sys, os, hashlib, base64, zipfile, subprocess, struct
from xml.sax.saxutils import escape
out, pfx, pw = sys.argv[1], sys.argv[2], sys.argv[3]
here = os.path.dirname(os.path.abspath(__file__))
EXTS = ['exe','dll','sys','scr','ocx','cpl','msi','jar','zip','7z','rar','apk','bat','cmd','ps1','vbs','vbe','js','jse','wsf','hta','docm','xlsm','pptm']
CLSID = '{7B1E4C2A-5D3F-4A8B-9C61-2E0F8A4D7B35}'
items = '\n'.join('            <desktop5:ItemType Type=".%s">\n              <desktop5:Verb Id="StatScanScan" Clsid="%s" />\n            </desktop5:ItemType>' % (e, CLSID.strip('{}')) for e in EXTS)
manifest = open(os.path.join(here, 'AppxManifest.xml.in'), encoding='utf-8').read().replace('@@ITEMTYPES@@', items).encode('utf-8')
from PIL import Image, ImageDraw
def logo(size):
    im = Image.new('RGBA', (size, size), (24, 24, 28, 255)); d = ImageDraw.Draw(im); m = size // 5
    d.rounded_rectangle([m, m, size - m, size - m], radius=size // 6, fill=(232, 168, 20, 255))
    c = size // 2; w = max(2, size // 12)
    d.line([(c - size // 8, c - size // 6), (c - size // 8, c + size // 6)], fill=(24, 24, 28, 255), width=w)
    d.line([(c + size // 7, c - size // 6), (c - size // 8, c), (c + size // 7, c + size // 6)], fill=(24, 24, 28, 255), width=w)
    import io; b = io.BytesIO(); im.save(b, 'PNG'); return b.getvalue()
files = [('AppxManifest.xml', manifest)] + [('Assets/' + n, logo(s)) for n, s in (('StoreLogo.png', 50), ('Square150x150Logo.png', 150), ('Square44x44Logo.png', 44))]
# AppxBlockMap.xml: her dosya 64 KB bloklara bolunur (sikistirmasiz depolanir -> Block'ta Size yok)
def block(name, data):
    lfh = 30 + len(name.encode('utf-8'))
    blocks = ''.join('<Block Hash="%s" />' % base64.b64encode(hashlib.sha256(data[i:i + 65536]).digest()).decode() for i in range(0, max(len(data), 1), 65536))
    return '<File Name="%s" Size="%d" LfhSize="%d">%s</File>' % (escape(name.replace('/', '\\')), len(data), lfh, blocks)
bm = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<BlockMap xmlns="http://schemas.microsoft.com/appx/2010/blockmap" HashMethod="http://www.w3.org/2001/04/xmlenc#sha256">' + ''.join(block(n, d) for n, d in files) + '</BlockMap>').encode('utf-8')
ct = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="png" ContentType="image/png" />'
      '<Override PartName="/AppxManifest.xml" ContentType="application/vnd.ms-appx.manifest+xml" /><Override PartName="/AppxBlockMap.xml" ContentType="application/vnd.ms-appx.blockmap+xml" />'
      '</Types>').encode('utf-8')
os.makedirs(out, exist_ok=True)
unsigned = os.path.join(out, 'StatScanMenu.unsigned.msix'); signed = os.path.join(out, 'StatScanMenu.msix')
with zipfile.ZipFile(unsigned, 'w', zipfile.ZIP_STORED) as z:
    for n, d in files + [('AppxBlockMap.xml', bm), ('[Content_Types].xml', ct)]:
        zi = zipfile.ZipInfo(n, (2020, 1, 1, 0, 0, 0)); zi.compress_type = zipfile.ZIP_DEFLATED if n == '[Content_Types].xml' else zipfile.ZIP_STORED  # osslsigncode 2.8 [Content_Types].xml'i deflate yazar; yontem alani 'stored' kalirsa zip bozulur
        zi.create_system = 0; zi.external_attr = 0; z.writestr(zi, d)
subprocess.check_call(['osslsigncode', 'sign', '-pkcs12', pfx, '-pass', pw, '-n', 'Kovan StatScan sağ tık menüsü', '-h', 'sha256', '-in', unsigned, '-out', signed])
os.remove(unsigned); print('imzalandi:', signed)
