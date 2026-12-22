// Kovan mesaj penceresi (Playwright): zengin açıklama (Markdown tablo/başlık/liste/kalın/kod), büyük geniş düzen, güvenli metin, sade onay kutusu.
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const URL = new globalThis.URL('../../app/StatScan.html', import.meta.url).href;
const b = await chromium.launch({ args: ['--no-sandbox'] });
async function page(vp) { const ctx = await b.newContext({ viewport: vp || { width: 1366, height: 900 }, reducedMotion: 'reduce' }); const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', (e) => pg.errs.push(e.message)); pg.on('console', (m) => m.type() === 'error' && pg.errs.push(m.text())); await pg.goto(URL + '#/home'); await pg.waitForTimeout(300); return pg; }

const pg = await page();
// 1) sade onay kutusu (eski davranış): mesaj ham metin olarak görünür, HTML yorumlanmaz, küçük pencere
const plain = pg.evaluate(() => window.kovanMessage({ title: 'Silme onayı', message: '<b>Sunucu</b>', cancel: 'Vazgeç', ok: 'Sil', danger: true }));
await pg.waitForSelector('#kovan-message[open]');
const p1 = await pg.evaluate(() => { const m = document.getElementById('kovan-message'); const r = m.getBoundingClientRect(); return { txt: document.getElementById('kovan-message-body').textContent, rich: m.dataset.rich || '', w: r.width, tables: m.querySelectorAll('table').length, b: m.querySelector('#kovan-message-body b'), ok: m.querySelector('.kovan-message-actions button:last-child').textContent, tone: m.querySelector('.kovan-message-actions button:last-child').dataset.tone, lead: m.querySelector('.km-lead')?.textContent }; });
ok(p1.txt === '<b>Sunucu</b>' && p1.lead === '<b>Sunucu</b>' && !p1.b && p1.tables === 0, 'sade mesaj: ham metin görünür, HTML çalışmaz (' + p1.txt + ')');
ok(p1.rich === '' && p1.w <= 600 && p1.ok === 'Sil' && p1.tone === 'danger', 'sade mesaj: dar pencere, İndir/Sil düğmesi danger tonu (' + Math.round(p1.w) + 'px)');
await pg.click('#kovan-message .kovan-message-actions button:first-child'); ok((await plain) === false, 'Vazgeç → false döner');

// 2) zengin güncelleme açıklaması: tablo + başlık + liste + kalın/kod
const notes = [
  'Kovan 1.3.2: güncelleme açıklamaları artık tablo halinde ve büyük.',
  '',
  '## Bu sürümde neler var?',
  '',
  '| Alan | Açıklama |',
  '| --- | --- |',
  '| **Hesap tercihleri** | Tema, palet ve dil hesaba kaydedilir (`kovan-hesaplar.json`). |',
  '| Satranç | Zorunlu hamlede ok şeffaf mavi çizilir. |',
  '| Ok | Yuvarlak kuyruk ve degrade dolgu. |',
  '',
  '### Notlar',
  '- Uzun açıklamalar geniş pencerede okunur.',
  '- Tablolar dar ekranda yatay kayar.',
  '',
  '1. İlk adım',
  '2. İkinci adım',
  '',
  'Değişmeyen dosyalar yeniden indirilmez.'
].join('\n');
const rich = pg.evaluate((d) => window.kovanMessage({ title: 'Yeni sürüm var', message: 'Sürüm 848441a indirilsin mi?', ok: 'İndir', cancel: 'Sonra', detail: d }), notes);
await pg.waitForTimeout(250);
const p2 = await pg.evaluate(() => { const m = document.getElementById('kovan-message'); const r = m.getBoundingClientRect(); const bd = document.getElementById('kovan-message-body'); const cs = getComputedStyle(bd); return {
  rich: m.dataset.rich, w: Math.round(r.width), fs: parseFloat(cs.fontSize), titleFs: parseFloat(getComputedStyle(document.getElementById('kovan-message-title')).fontSize),
  tables: m.querySelectorAll('table.km-table').length, heads: [...m.querySelectorAll('.km-table thead th')].map((x) => x.textContent), rows: m.querySelectorAll('.km-table tbody tr').length,
  firstRow: [...m.querySelectorAll('.km-table tbody tr')][0] ? [...m.querySelectorAll('.km-table tbody tr')][0].querySelectorAll('td').length : 0,
  strong: [...m.querySelectorAll('.km-table strong')].map((x) => x.textContent), code: [...m.querySelectorAll('.km-table code')].map((x) => x.textContent),
  h: [...m.querySelectorAll('.km-h')].map((x) => x.tagName + ':' + x.textContent), uls: m.querySelectorAll('ul.km-list li').length, ols: m.querySelectorAll('ol.km-list li').length,
  paras: [...m.querySelectorAll('.km-p')].map((x) => x.textContent), lead: m.querySelector('.km-lead')?.textContent, cellPad: parseFloat(getComputedStyle(m.querySelector('.km-table td')).paddingTop),
  btnH: Math.round(m.querySelector('.kovan-message-actions button').getBoundingClientRect().height), vw: innerWidth, vh: innerHeight, top: Math.round(r.top), bottom: Math.round(r.bottom)
}; });
ok(p2.rich === '1' && p2.w >= 800 && p2.w <= 900, 'zengin açıklama: geniş pencere (' + p2.w + 'px, data-rich=' + p2.rich + ')');
ok(p2.fs >= 15.5 && p2.titleFs >= 24 && p2.cellPad >= 12, 'zengin açıklama: büyük yazı (gövde ' + p2.fs + 'px, başlık ' + p2.titleFs + 'px, hücre dolgusu ' + p2.cellPad + 'px)');
ok(p2.tables === 1 && p2.heads.join('|') === 'Alan|Açıklama' && p2.rows === 3 && p2.firstRow === 2, 'tablo: başlık satırı + 3 satır + 2 sütun');
ok(p2.strong.join('|') === 'Hesap tercihleri' && p2.code.join('|') === 'kovan-hesaplar.json', 'tablo hücresi içinde **kalın** ve `kod` biçimi');
ok(p2.h.join('|') === 'H3:Bu sürümde neler var?|H4:Notlar' && p2.uls === 2 && p2.ols === 2, 'başlıklar (h3/h4) + madde listesi + numaralı liste');
ok(p2.paras.length === 2 && p2.paras[0].startsWith('Kovan 1.3.2:') && p2.paras[1] === 'Değişmeyen dosyalar yeniden indirilmez.' && p2.lead === 'Sürüm 848441a indirilsin mi?', 'paragraflar ve öncü mesaj ayrı (' + JSON.stringify(p2.paras) + ')');
ok(p2.top >= 0 && p2.bottom <= p2.vh && p2.btnH >= 36, 'pencere ekrana sığar, düğmeler büyük (' + p2.btnH + 'px)');
await pg.click('#kovan-message .kovan-message-actions button:last-child'); ok((await rich) === true, 'İndir → true döner');

// 3) HTML enjeksiyonu: commit açıklamasındaki etiketler metin kalır
const evil = pg.evaluate(() => window.kovanMessage({ title: 'Test', message: 'Deneme', detail: '| A | B |\n| --- | --- |\n| <img src=x onerror=alert(1)> | <script>alert(1)</script> |\n\n**<b>x</b>**' }));
await pg.waitForTimeout(150);
const p3 = await pg.evaluate(() => { const bd = document.getElementById('kovan-message-body'); return { imgs: bd.querySelectorAll('img').length, scripts: bd.querySelectorAll('script').length, bs: bd.querySelectorAll('b').length, strong: bd.querySelector('strong')?.textContent, cell: bd.querySelector('.km-table td')?.textContent }; });
ok(p3.imgs === 0 && p3.scripts === 0 && p3.bs === 0 && p3.strong === '<b>x</b>' && p3.cell === '<img src=x onerror=alert(1)>', 'güvenlik: HTML etiketleri çalışmaz, metin olarak görünür');
await pg.keyboard.press('Escape'); await pg.waitForTimeout(100); ok((await evil) === false, 'Escape → false döner');
ok(!pg.errs.length, '1366px: hata yok ' + pg.errs.slice(0, 2).join(' | ')); await pg.close();

// 4) 390 px: zengin pencere ekrana sığar, tablo kendi içinde kayar
const mp = await page({ width: 390, height: 780 });
const mrich = mp.evaluate((d) => window.kovanMessage({ title: 'Yeni sürüm var', message: 'Sürüm 848441a indirilsin mi?', ok: 'İndir', cancel: 'Sonra', detail: d }), notes + '\n\n| Bilgi | Değer |\n| --- | --- |\n| Değişen dosyalar | ' + Array.from({ length: 12 }, (_, i) => '`app/desktop/uzun-dosya-adi-' + i + '.js`').join(', ') + ' |');
await mp.waitForTimeout(250);
const m = await mp.evaluate(() => { const d = document.getElementById('kovan-message'), r = d.getBoundingClientRect(), w = d.querySelector('.km-tablewrap'); return { l: r.left, r: r.right, t: r.top, b: r.bottom, vw: innerWidth, vh: innerHeight, sw: d.scrollWidth, cw: d.clientWidth, docW: document.documentElement.scrollWidth, wrapScroll: w.scrollWidth >= w.clientWidth, rich: d.dataset.rich }; });
ok(m.rich === '1' && m.l >= 0 && m.r <= m.vw && m.t >= 0 && m.b <= m.vh && m.sw <= m.cw + 1 && m.docW <= m.vw, '390px: zengin pencere ekrana sığar, yatay taşma yok (' + JSON.stringify(m) + ')');
await mp.click('#kovan-message .kovan-message-actions button:last-child'); await mrich; ok(!mp.errs.length, '390px: hata yok'); await mp.close();

console.log(bad ? 'BAŞARISIZ ' + bad : 'TAMAM'); await b.close(); process.exit(bad ? 1 : 0);
