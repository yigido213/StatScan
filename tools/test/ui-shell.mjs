// Kovan kabugu testi (Playwright): Home, harf harf yazma, hareket azaltma, kenar cubugu, StatScan gecisi, dar ekran
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const URL = new globalThis.URL('../../app/StatScan.html', import.meta.url).href; const FULL = 'Yiğit.';
const b = await chromium.launch({ args: ['--no-sandbox'] });
async function page(opts, vp) { const ctx = await b.newContext(Object.assign({ viewport: vp || { width: 1280, height: 900 } }, opts || {})); const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', (e) => pg.errs.push(e.message)); pg.on('console', (m) => m.type() === 'error' && pg.errs.push(m.text())); return pg; }
const typed = (pg) => pg.textContent('#tw .typed');
// Meter animation must not add interpolated numbers to the actual history.
{
  const dash = await page({ reducedMotion:'no-preference' });
  await dash.addInitScript(() => {
    window.readings = [33];
    window.statscanHost = { sysOverview: async () => ({
      cpu:readings.at(-1), memory:64, gpu:37, history:readings.map(cpu=>({cpu,memory:64,gpu:37}))
    }) };
  });
  await dash.goto(URL + '#/home');
  await dash.waitForFunction(() => document.querySelector('.metric b').textContent === '%33');
  await dash.evaluate(() => {
    const label = document.querySelector('.metric b');
    window.steps = [label.textContent];
    new MutationObserver(() => steps.push(label.textContent)).observe(label,{childList:true});
    readings.push(29);
  });
  await dash.waitForFunction(() => steps.includes('%29'));
  const steps = await dash.evaluate(() => window.steps.join(','));
  ok(steps === '%33,%32,%31,%30,%29', 'Yüzde geri sayımı ' + steps);
  ok(await dash.evaluate(() => document.querySelector('.metric polyline').points.length === 2), 'Ara sayılar grafik geçmişine eklenmez');
  await dash.click('#show-all');
  await dash.waitForSelector('#app-all');
  await dash.evaluate(() => readings.push(31,32,37));
  await dash.click('[data-route=home]');
  await dash.waitForFunction(() => document.querySelector('.metric polyline').points.length === 5);
  ok(!dash.errs.length, 'Geri dönünce arka plan geçmişi tek seferde yüklenir');
  await dash.close();
}
// 1) normal hareket: yazma animasyonu
let pg = await page({ reducedMotion: 'no-preference' });
const testStart = Date.now();
await pg.clock.install({ time: testStart });
await pg.clock.pauseAt(testStart + 1000);
await pg.goto(URL + '#/home');
ok((await pg.title()) === 'Home · Kovan', 'başlık: Home · Kovan');
ok(await pg.evaluate(() => !document.querySelector('#app-home').hidden && document.querySelector('#app-statscan').hidden), 'açılışta Home görünür, StatScan gizli');
ok(await pg.evaluate(() => document.querySelector('#side-nav a[aria-current="page"]').dataset.route) === 'home', 'kenar çubuğunda Home seçili');
const navTxt = await pg.evaluate(() => [...document.querySelectorAll('#side-nav .nav-item:not([hidden])')].map((a) => a.textContent.trim())); ok(JSON.stringify(navTxt) === JSON.stringify(['Ana sayfa', 'Tüm araçlar', 'Güvenlik', 'Windows', 'Oyun', 'Minecraft', 'Kodlama', 'Belgeler', 'İnternet', 'Utility']), 'kenar çubuğu Home + Tüm araçlar + 8 kategori (' + navTxt.join(', ') + ')');
const seen = []; for (let i = 0; i < 14; i++) { seen.push((await typed(pg)).length); await pg.clock.runFor(60); }
ok(seen[0] < FULL.length && seen.some((n) => n > 0 && n < FULL.length), 'metin harf harf beliriyor (' + seen.slice(0, 8).join(',') + '…)'); ok(seen.every((n, i) => i === 0 || n >= seen[i - 1]), 'uzunluk yalnızca artıyor (geri gitmiyor)');
await pg.clock.resume();
await pg.waitForTimeout(2600); ok((await typed(pg)) === FULL, 'tamamlanınca tam metin: "' + (await typed(pg)) + '"'); ok(await pg.evaluate(() => document.querySelector('#tw').classList.contains('done')), 'bitince imleç kalktı, metin sabit');
const st = await pg.evaluate(() => { const c = getComputedStyle(document.querySelector('#home-title em')); return [c.fontWeight, c.fontStyle]; }); ok(+st[0] === 600 && st[1] === 'normal', 'Veyra başlığı yarı kalın ve düz (' + st.join(' ') + ')');
const w = await pg.evaluate(() => { const r = document.querySelector('#home-title').getBoundingClientRect(); return [r.left, r.top]; }); ok(w[0] < 400 && w[1] < 200, 'başlık sol üstte (' + w.map(Math.round).join(',') + ')');
ok(await pg.evaluate(() => document.querySelectorAll('.home-tool-group').length === 8 && !!document.querySelector('#toolgrid [data-open="statscan"]')), 'Home: 8 kategori başlığı ve StatScan aracı');
ok(await pg.evaluate(() => [...document.querySelectorAll('.home-tool-group')].map(g => g.querySelectorAll('button.toolcard').length).join(',')) === '8,6,1,7,2,2,2,3', 'Home: araç sayıları kategoriyle eşleşir');
ok(await pg.evaluate(() => [...document.querySelectorAll('#side-nav .nav-item[data-cat]')].every((a) => a.querySelector('svg')) && document.querySelectorAll('#side-nav .side-label, #side-nav .nav-item[data-route="statscan"]').length === 0), 'kenar çubuğu: her kategorinin simgesi var, araçlar alt öğe olarak listelenmiyor');
ok(JSON.stringify(await pg.evaluate(() => [...document.querySelectorAll('#toolgrid h3 a[data-open^="c-"]')].map((e) => e.dataset.open))) === JSON.stringify(['c-guvenlik', 'c-windows', 'c-oyun', 'c-minecraft', 'c-kodlama', 'c-belgeler', 'c-internet', 'c-utility']), 'Home kategori başlıkları aynı sırada');
ok(await pg.evaluate(() => { const g = (c) => [...document.querySelectorAll('#app-c-' + c + ' .toolcard[data-open]:not(.empty)')].map((b) => b.dataset.open).join(','); return g('guvenlik') === 'statscan,malware-sandbox,imza,paketleyici,ioc,exedump,xorcozucu,peinspect' && g('windows') === 'startup,taskmgr,netmon,ramanaliz,diskusage,file-holder' && g('oyun') === 'lolcounter' && g('minecraft') === 'jarinspect,texpack,modconv,mccompat,mccrash,mccreator,mc-server' && g('kodlama') === 'compiler,obfuscate' && g('belgeler') === 'fotokirp,ocr' && g('internet') === 'qr,codec' && g('utility') === 'screenshot-archive,translater,redact'; }), 'araçlar doğru kategori sayfasında (Windows: Görev Yöneticisi + Ağ İzleyici + RAM Analizi + Disk Kullanımı; Oyun: Blitz; Kodlama: Derleyici + Obfuscate; İnternet: QR + Data Codec)');
ok(await pg.evaluate(() => { const t = document.querySelector('#tw .typed'); const c = getComputedStyle(t); return document.documentElement.dataset.fx === 'off' || parseFloat(c.paddingRight) > 0 || c.webkitTextFillColor !== 'rgba(0, 0, 0, 0)'; }), 'italik başlığın sağ ucu kesilmez (parlama açıkken sağ dolgu var)');
{
  const wp = await page({ reducedMotion: 'reduce' }, { width: 1851, height: 982 });
  await wp.addInitScript(() => {
    let count = 0;
    window.statscanHost = { sysOverview: async () => ({cpu: 20 + count++, memory:68, gpu:42}) };
    if (!localStorage.getItem('kovan.home.pins')) localStorage.setItem('kovan.home.pins', JSON.stringify(['lolcounter', 'statscan']));
  });
  await wp.goto(URL + '#/home');
  await wp.evaluate(() => {
    const updater = document.createElement('button');
    updater.className = 'upd-bar';
    updater.textContent = 'Otomatik güncelleyici';
    document.querySelector('.app').append(updater);
  });
  ok(await wp.evaluate(() => {
    const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
    const home = rect('#app-home'), stage = rect('.kstage'), hero = rect('.work-hero'), updater = rect('.upd-bar');
    return home.width === stage.width && hero.left - stage.left <= 40 && stage.right - hero.right <= 40 &&
      hero.height < 290 && hero.top >= updater.bottom && document.querySelector('#app-all').hidden &&
      document.querySelectorAll('#metrics .metric').length === 3;
  }), 'Veyra özeti ve sistem kartları görünür, katalog başlangıçta gizli');
  await wp.waitForSelector('#metrics polyline[points]');
  const fullWidth = () => wp.evaluate(() => [...document.querySelectorAll('#metrics polyline')].every(line =>
    line.points.length >= 2 && line.points[0].x === 0 && line.points[line.points.length-1].x === 116 &&
    Math.abs(line.getBoundingClientRect().width-line.ownerSVGElement.getBoundingClientRect().width) < 1));
  ok(await fullWidth(), 'İlk ölçümde üç grafik de tüm çizim alanını kaplar');
  await wp.waitForFunction(() => document.querySelector('#metrics polyline').points.length >= 3);
  ok(await fullWidth(), 'Yeni ölçümler grafiğin tamamına yayılır');
  await wp.click('#show-all');
  await wp.waitForSelector('#app-all');
  ok(await wp.locator('#toolgrid button.toolcard:visible').count() === 31 &&
    await wp.locator('#toolgrid .home-tool-group:visible').count() === 8, 'Tümü sekiz kategoride 31 aracı açtı');
  await wp.click('#side-nav [data-route=home]');
  await wp.click('#pin-edit');
  ok(await wp.evaluate(() => {
    const form = document.querySelector('#home-pin-form').getBoundingClientRect();
    const pins = [...document.querySelectorAll('.home-pin')];
    return pins.length === 2 && pins.every(pin => {
      const box = pin.getBoundingClientRect();
      const remove = pin.querySelector('.home-pin-remove').getBoundingClientRect();
      return box.top >= form.bottom && remove.right <= box.right && remove.bottom <= pin.querySelector('h3').getBoundingClientRect().top;
    });
  }), 'geniş Home: kayıtlı kartlar ve kaldırma düğmeleri ayrık');
  await wp.setViewportSize({ width: 390, height: 780 });
  ok(await wp.evaluate(() => {
    const form = document.querySelector('#home-pin-form').getBoundingClientRect();
    const pins = document.querySelector('#home-pin-list').getBoundingClientRect();
    return document.documentElement.scrollWidth <= innerWidth && pins.top >= form.bottom;
  }), 'dar Home: sabitleme alanı taşmadan alt alta geçer');
  const pins = wp.locator('#home-pin-list');
  await pins.getByRole('button', { name: 'Blitz sabitlemesini kaldır' }).click();
  ok(await pins.locator('[data-open=lolcounter]').count() === 0, 'Home: kompakt kartın kaldırma düğmesi çalışır');
  await wp.reload();
  ok(await pins.locator('[data-open=statscan]').count() === 1, 'Home: kalan pin korunur');
  await pins.locator('[data-open=statscan]').click();
  await wp.locator('#app-statscan').waitFor();
  await wp.close();
}
// 2) StatScan'e gecis
await pg.click('#side-nav a[data-route="c-guvenlik"]'); await pg.waitForTimeout(150); ok(await pg.evaluate(() => !document.querySelector('#app-c-guvenlik').hidden && location.hash === '#/c-guvenlik' && document.title === 'Güvenlik · Kovan'), 'Güvenlik kategorisi açıldı (#/c-guvenlik)'); await pg.click('#app-c-guvenlik .toolcard[data-open="statscan"]'); await pg.waitForTimeout(200);
ok(await pg.evaluate(() => document.querySelector('#app-home').hidden && !document.querySelector('#app-statscan').hidden && location.hash === '#/statscan'), 'StatScan seçilince StatScan açıldı (#/statscan)');
ok(await pg.evaluate(() => { const a = document.querySelector('#side-nav a[data-route="c-guvenlik"]'); const bk = document.querySelector('#app-statscan .kv-back'); return a.getAttribute('aria-current') === 'page' && bk && bk.getAttribute('href') === '#/c-guvenlik' && /Güvenlik/.test(bk.textContent); }), 'araç sayfasında üst kategori seçili ve “← Güvenlik” geri bağlantısı var');
ok((await pg.title()) === 'StatScan · Kovan', 'başlık: StatScan · Kovan');
ok(await pg.evaluate(() => !!document.querySelector('#drop') && !!document.querySelector('#file') && !!document.querySelector('#tab-info') && document.querySelectorAll('input[name]').length > 0), 'StatScan arayüzü (bırakma alanı, dosya girişi, mod seçimi, Bilgi sekmesi) yerinde');
await pg.click('#tab-info'); ok(await pg.evaluate(() => !document.querySelector('#view-info').hidden), 'StatScan içi Bilgi sekmesi hâlâ çalışıyor');
await pg.click('#side-nav a[data-route="home"]'); await pg.waitForTimeout(150); ok(await pg.evaluate(() => !document.querySelector('#app-home').hidden && document.querySelector('#app-statscan').hidden), 'Home geri dönüş'); ok((await typed(pg)) === FULL, 'Home’a dönüşte animasyon tekrarlanmadı, metin sabit');
await pg.goBack(); await pg.waitForTimeout(150); ok(await pg.evaluate(() => !document.querySelector('#app-statscan').hidden), 'tarayıcı geri tuşu rotayı izliyor');
await pg.goto(URL + '#/home'); await pg.evaluate(() => { location.hash = '#/yok'; }); await pg.waitForTimeout(100); ok(await pg.evaluate(() => !document.querySelector('#app-home').hidden), 'bilinmeyen rota → Home');
await pg.goto(URL + '#bilgi'); ok(await pg.evaluate(() => !document.querySelector('#app-statscan').hidden && !document.querySelector('#view-info').hidden), 'eski #bilgi bağlantısı StatScan Bilgi sekmesini açıyor');
ok(pg.errs.length === 0, 'konsol/sayfa hatası yok ' + pg.errs.slice(0, 2).join(' | '));
// 3) hareket azaltma
pg = await page({ reducedMotion: 'reduce' }); await pg.goto(URL + '#/home'); ok((await typed(pg)) === FULL && await pg.evaluate(() => document.querySelector('#tw').classList.contains('done')), 'hareket azaltma: yazı anında tam, animasyon yok');
ok(await pg.evaluate(() => document.querySelector('#tw .caret')) === null, 'hareket azaltma: yanıp sönen imleç yok');
// 4) tema dugmesi + dar ekranlar
pg = await page({ reducedMotion: 'reduce' }); await pg.goto(URL + '#/home'); const t0 = await pg.evaluate(() => document.documentElement.dataset.theme || ''); await pg.click('#side-theme'); ok((await pg.evaluate(() => document.documentElement.dataset.theme || '')) !== t0, 'kenar çubuğundaki Tema düğmesi temayı değiştiriyor');
for (const [wd, name] of [[1280, 'masaüstü'], [980, 'orta'], [760, 'tablet'], [390, 'telefon']]) {
  pg = await page({ reducedMotion: 'reduce' }, { width: wd, height: 800 }); await pg.goto(URL + '#/home');
  for (const hash of ['#/home', '#/c-windows', '#/statscan', '#/lolcounter']) { await pg.evaluate((h) => { location.hash = h; }, hash); await pg.waitForTimeout(80); const ov = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(ov <= 1, name + ' ' + wd + 'px ' + hash + ': yatay taşma yok (' + ov + ')'); }
  const sb = await pg.evaluate(() => { const r = document.querySelector('.side').getBoundingClientRect(); return { w: r.width, h: r.height, top: r.top, vh: innerHeight }; });
  if (wd >= 900) ok(Math.abs(sb.w - 220) < 2 && sb.h >= sb.vh - 2, name + ': dikey sütun (' + Math.round(sb.w) + 'x' + Math.round(sb.h) + ')'); else ok(sb.w >= wd - 2 && sb.h < 100 && sb.top > sb.vh - 110, name + ': alt gezinme çubuğuna dönüştü (' + Math.round(sb.h) + 'px)');
  await pg.evaluate(() => { location.hash = '#/home'; }); await pg.waitForTimeout(80); await pg.click('#side-nav a[data-route="c-guvenlik"]'); await pg.click('#app-c-guvenlik .toolcard[data-open="statscan"]'); await pg.waitForTimeout(80); ok(await pg.evaluate(() => !document.querySelector('#app-statscan').hidden), name + ': StatScan’e geçiş çalışıyor');
}

// 5) ana menu 2: daraltma, komut paleti, kullanici adi
{
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await p.goto(URL + '#/home');
  const sw = () => p.evaluate(() => Math.round(document.querySelector('.side').getBoundingClientRect().width));
  ok(await sw() === 220, 'kenar çubuğu genişken 220px'); await p.click('#side-toggle'); await p.waitForTimeout(100); ok(await sw() === 68, 'daraltınca 68px (' + await sw() + ')');
  ok(await p.evaluate(() => document.querySelector('#side-toggle').getAttribute('aria-expanded')) === 'false', 'aria-expanded=false'); ok(await p.evaluate(() => [...document.querySelectorAll('.nav-item:not([hidden])')].every((a) => a.title && a.getBoundingClientRect().width > 40)), 'daraltılmış halde bağlantılar tooltip (title) taşıyor');
  await p.reload(); ok(await sw() === 68, 'daraltma tercihi yeniden yüklemede korundu'); await p.click('#side-toggle'); ok(await sw() === 220, 'tekrar genişletildi');
  // palet
  await p.keyboard.press('Control+k'); ok(await p.evaluate(() => !document.querySelector('#pal').hidden && document.activeElement.id === 'pal-q'), 'Ctrl+K paleti açtı, odak arama kutusunda');
  ok((await p.locator('#pal-list [role=option]').count()) >= 5, 'palet komutları listeliyor'); await p.keyboard.type('bilgi'); ok((await p.locator('#pal-list [role=option]').count()) === 1, '"bilgi" yazınca süzüldü (1 sonuç)');
  await p.keyboard.press('Enter'); await p.waitForTimeout(150); ok(await p.evaluate(() => document.querySelector('#pal').hidden && !document.querySelector('#app-statscan').hidden && !document.querySelector('#view-info').hidden), 'Enter: StatScan Bilgi sekmesi açıldı, palet kapandı');
  await p.keyboard.press('Control+k'); await p.keyboard.type('zzzzqq'); ok(await p.evaluate(() => /Eşleşen komut yok/.test(document.querySelector('#pal-list').textContent)), 'eşleşme yoksa açıkça söyleniyor'); await p.keyboard.press('Escape'); ok(await p.evaluate(() => document.querySelector('#pal').hidden), 'Esc paleti kapattı');
  await p.keyboard.press('Control+k'); await p.keyboard.type('home'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowUp'); await p.keyboard.press('Enter'); await p.waitForTimeout(100); ok(await p.evaluate(() => !document.querySelector('#app-home').hidden), 'palet ile Home’a gidildi');
  // kullanici adi
  await p.click('#name-edit'); await p.fill('#name-in', 'Test Kullanıcı'); await p.keyboard.press('Enter'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => document.querySelector('#tw .typed').textContent === 'Test Kullanıcı.' && document.querySelector('#home-title').getAttribute('aria-label') === 'Hoş geldin, Test Kullanıcı.' && document.querySelector('#tw .ghost').textContent === 'Test Kullanıcı.'), 'ad değişti: başlık, ekran okuyucu ve yer tutucu metni güncel');
  await p.reload(); ok((await p.textContent('#tw .typed')) === 'Test Kullanıcı.', 'ad yeniden yüklemede korundu');
  await p.click('#name-edit'); await p.click('#name-reset'); ok((await p.textContent('#tw .typed')) === FULL, 'Varsayılan: Yiğit’ye döndü'); await p.reload(); ok((await p.textContent('#tw .typed')) === FULL, 'varsayılan yeniden yüklemede korundu');
  await p.click('#name-edit'); await p.fill('#name-in', '<img src=x onerror=alert(1)>'); await p.keyboard.press('Enter'); ok(await p.evaluate(() => !document.querySelector('#home-title img') && document.querySelector('#tw .typed').textContent.includes('<img')), 'ad HTML olarak yorumlanmıyor (güvenli metin)');
  ok(errs.length === 0, 'ana menü 2: sayfa hatası yok ' + errs.slice(0, 2).join('|')); await ctx.close();
  const c2 = await b.newContext({ viewport: { width: 390, height: 800 }, reducedMotion: 'reduce' }); const q = await c2.newPage(); await q.goto(URL + '#/home');
  ok(await q.evaluate(() => getComputedStyle(document.querySelector('#side-toggle')).display === 'none' && !document.querySelector('.app').classList.contains('collapsed')), 'telefonda daraltma düğmesi yok, alt çubuk tam'); await q.keyboard.press('Control+k'); ok(await q.evaluate(() => !document.querySelector('#pal').hidden), 'telefonda da klavye ile palet açılıyor'); await c2.close();
}

await b.close(); console.log(bad ? 'BAŞARISIZ ' + bad : 'TAMAM'); process.exit(bad ? 1 : 0);
