// Kovan animasyon testi (Playwright): animasyonlar gercekten calisiyor mu, "hareketi azalt" ve Ayarlar anahtari onlari kapatiyor mu,
// dalga/egilme/palet/kenar cubugu gecisleri, yatay tasma ve konsol hatasi yok mu.
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import fs from 'node:fs'; import path from 'node:path';
let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const URL = new globalThis.URL('../../app/StatScan.html', import.meta.url).href;
const SHOTS = process.env.SHOTS || ''; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const b = await chromium.launch({ args: ['--no-sandbox'] });
async function page(opts, vp, init) { const ctx = await b.newContext(Object.assign({ viewport: vp || { width: 1280, height: 860 }, reducedMotion: 'no-preference' }, opts || {})); if (init) await ctx.addInitScript(init); const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', (e) => pg.errs.push(e.message)); pg.on('console', (m) => m.type() === 'error' && pg.errs.push(m.text())); return pg; }
const an = (pg, sel, pseudo) => pg.evaluate(([s, p]) => { const e = document.querySelector(s); return e ? getComputedStyle(e, p || null).animationName : 'YOK'; }, [sel, pseudo]);
const shot = async (pg, n) => { if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, n + '.png') }); };
const observeMark = () => {
  const original = WebGLRenderingContext.prototype.uniform4f;
  WebGLRenderingContext.prototype.uniform4f = function (location, ...values) {
    if (this.canvas.classList.contains('hero-mark-canvas')) window.heroMarkPose = values;
    return original.call(this, location, ...values);
  };
};
const markPose = (pg) => pg.evaluate(() => window.heroMarkPose || document.querySelector('.hero-mark-flat').style.transform);

// Explicit rotation works even when automatic motion is disabled.
{
  const orbit = await page({ reducedMotion:'reduce' });
  await orbit.goto(URL);
  const pixels = () => orbit.locator('#orbit-art').evaluate(c => c.toDataURL());
  await orbit.waitForTimeout(250);
  const initial = await pixels();
  await orbit.mouse.move(640,430);
  await orbit.mouse.down();
  await orbit.mouse.move(720,430,{steps:4});
  const horizontal = await pixels();
  await orbit.mouse.move(720,520,{steps:4});
  const vertical = await pixels();
  await orbit.mouse.move(790,590,{steps:4});
  await orbit.mouse.up();
  const diagonal = await pixels();
  ok(initial !== horizontal && horizontal !== vertical && vertical !== diagonal, 'Küre yatay, dikey ve çapraz sürüklenir');
  await orbit.click('#action-add');
  await orbit.fill('#action-search','StatScan');
  await orbit.getByRole('button',{name:/StatScan: Bilgi/}).click();
  await orbit.click('#action-done');
  await orbit.reload();
  await orbit.locator('#orbit-actions button').first().click();
  await orbit.waitForSelector('#app-statscan #view-info',{timeout:4000});
  ok(!orbit.errs.length,'Seçilen komut yeniden yüklemede korunur ve Bilgi sekmesini açar');
  await orbit.goto(URL);
  await orbit.click('#action-add');
  await orbit.click('#action-list [aria-pressed=true]');
  await orbit.click('#action-done');
  ok(await orbit.locator('#orbit-actions button').count() === 1, 'Aksiyon kaldırılabilir');
  await orbit.close();
}

// 1) animasyonlar acik
let pg = await page({}, null, observeMark); await pg.goto(URL);
ok(await pg.locator('#orbit .orbit-link').count() === 8, 'Orbit sekiz kategoriyle açılıyor');
await pg.click('#orbit-dive');
ok(await pg.locator('#orbit.flying').isVisible(), 'Kovan’a dal geçişi başladı');
await pg.waitForSelector('#app-home');
ok(await pg.locator('#orbit').isHidden(), 'Veyra açıldığında geçit gizlendi');
await pg.click('#orbit-return');
await pg.click('#orbit-dive');
await pg.keyboard.press('Escape');
await pg.waitForSelector('#app-home', { timeout: 1200 });
await pg.waitForTimeout(120);
ok(!(await pg.evaluate(() => document.documentElement.hasAttribute('data-fx'))), 'varsayılan: data-fx yok (animasyonlar açık)');
await shot(pg, '01-acilis-120ms'); await pg.waitForTimeout(500); await shot(pg, '02-acilis-620ms');
ok((await an(pg, '#app-home')).includes('vy-open'), 'Home görünümü vy-open ile giriyor (' + await an(pg, '#app-home') + ')');
ok(/kcard/.test(await an(pg, '#home-pin-list .home-pin')), 'araç kartları kcard ile giriyor');
ok(/drift-up/.test(await an(pg, '.embers i')), 'kehribar kıvılcımları süzülüyor');
ok(/amber-pulse/.test(await an(pg, '.amber-object', '::before')), 'kehribar ışığı hareket ediyor');
ok(/khex/.test(await an(pg, '.side-brand svg path')), 'logo altıgenleri çiziliyor (khex)');
ok(/kside/.test(await an(pg, '.side-nav > .nav-item')), 'kenar çubuğu öğeleri kayarak geliyor (kside)');
await pg.waitForTimeout(3200);
ok(/text-glint/.test(await an(pg, '#tw', '::after')), 'italik vurgu üzerinde ışık süpürmesi');
ok(await pg.textContent('#tw .typed') === 'Yiğit.', 'parlama metni bozmuyor');
const homeHero = pg.locator('.work-hero');
await homeHero.locator('[data-renderer]').waitFor();
const heroBox = await homeHero.boundingBox();
const restPose = await markPose(pg);
await pg.mouse.move(heroBox.x + heroBox.width * .91, heroBox.y + heroBox.height * .25);
await pg.waitForTimeout(360);
const rightPose = await markPose(pg);
await pg.mouse.move(heroBox.x + heroBox.width * .11, heroBox.y + heroBox.height * .73, { steps: 6 });
await pg.waitForTimeout(360);
const leftPose = await markPose(pg);
ok(JSON.stringify(rightPose) !== JSON.stringify(restPose) && JSON.stringify(leftPose) !== JSON.stringify(rightPose), 'ana sayfa amblemi hover ve imleç yönüne tepki verir');
await pg.mouse.move(1, 1);
await pg.waitForTimeout(950);
ok(await pg.evaluate(() => !window.heroMarkPose || Math.abs(window.heroMarkPose[3]-1)<.01), 'imleç çıkınca amblem başlangıç boyutuna döner');
const card = pg.locator('#home-pin-list .toolcard:not(.empty)').first();
const bb = await card.boundingBox();
await pg.mouse.move(bb.x + bb.width * .75, bb.y + bb.height * .55);
await pg.waitForTimeout(250);
ok(await card.evaluate((e) => parseFloat(e.style.getPropertyValue('--mx')) > 60), 'ışık imleci izler');
await pg.waitForTimeout(380);
const lift = await card.evaluate(e => { const cs = getComputedStyle(e); const parts = cs.translate.split(' '); return { tr: cs.transform, y: parts.length > 1 ? parseFloat(parts[1]) : 0 }; });
ok(lift.tr === 'none' && lift.y < -2, 'hover: kart 3B eğilmeden yumuşakça yükselir (' + lift.tr + ', ' + lift.y + 'px)');
await pg.mouse.move(bb.x + bb.width * .15, bb.y + bb.height * .75);
await card.evaluate(() => new Promise(requestAnimationFrame));
ok(await card.evaluate(e => parseFloat(e.style.getPropertyValue('--mx')) < 25 && getComputedStyle(e).transform === 'none' &&
  !e.getAnimations().some(a => a.transitionProperty === 'transform')), 'fare yön değiştirince ışık aynı karede taşınır, kart 3B dönmez');
await shot(pg, '03-kart-hover');
// dalga
await pg.click('#home-search'); await pg.waitForTimeout(60); ok(await pg.evaluate(() => !document.querySelector('#pal').hidden), 'palet açıldı');
ok(await pg.evaluate(() => document.querySelector('#pal').classList.contains('kopen')), 'palet açılırken kopen sınıfı (satırlar sırayla geliyor)');
ok(/kpal/.test(await an(pg, '#pal .pal-box')), 'palet kutusu yaylanarak açılıyor (kpal)'); await shot(pg, '04-palet');
await pg.keyboard.press('Escape'); await pg.waitForTimeout(800);
ok(await pg.evaluate(() => !document.querySelector('#pal').classList.contains('kopen')), 'palet kapanınca kopen sınıfı kalktı');
let rip = 0; const sb = await pg.locator('#home-search').boundingBox(); await pg.mouse.move(sb.x + 20, sb.y + 10); await pg.mouse.down(); await pg.waitForTimeout(80);
rip = await pg.evaluate(() => document.querySelectorAll('.kfx-rip').length); await pg.mouse.up(); ok(rip >= 1, 'düğmeye basınca dalga oluştu (' + rip + ')');
await pg.keyboard.press('Escape'); await pg.waitForTimeout(900); ok(await pg.evaluate(() => document.querySelectorAll('.kfx-rip').length) === 0, 'dalga bitince DOM’dan silindi');
// sayfa gecisi
await pg.evaluate(() => { location.hash = '#/statscan'; }); await pg.waitForTimeout(80); ok(/vy-open/.test(await an(pg, '#app-statscan')), 'araç değişince yeni görünüm vy-open ile geliyor'); await shot(pg, '05-statscan-gecis');
await pg.click('#tab-info'); await pg.waitForTimeout(60); ok(/kview/.test(await an(pg, '#view-info')), 'StatScan sekme geçişi animasyonlu');
// Zararsız metin taramasının yalnızca test sayfasındaki sonucunu değiştir.
const scanPage = await page();
await scanPage.goto(URL + '#/statscan');
await scanPage.evaluate(() => {
  const scan = window.StatScan.scanFile;
  window.StatScan.scanFile = async (...args) => {
    const r = await scan(...args);
    await new Promise(resolve => { window.finishSample = resolve; });
    return { ...r, score: 85, verdict:'Kritik' };
  };
});
await scanPage.setInputFiles('#file', {name:'ornek.txt', mimeType:'text/plain', buffer:Buffer.from('test')});
await scanPage.waitForFunction(() => !!window.finishSample);
ok((await an(scanPage,'.scan-lens','::after')) === 'vy-laser' && await scanPage.isVisible('#prog'), 'tarama sırasında lazer hareketli');
await scanPage.evaluate(() => window.finishSample());
await scanPage.waitForSelector('#results .verdict .risk-symbol');
ok(await scanPage.isHidden('#prog') && !scanPage.errs.length, 'kritik örnek sonuçta tarayıcı kapandı ve risk simgesi göründü');
await scanPage.close();
// tema gecisi
await pg.click('#side-theme'); ok(await pg.evaluate(() => document.documentElement.classList.contains('kfade')), 'tema değişirken yumuşak geçiş sınıfı (kfade) var'); await pg.waitForTimeout(900);
ok(await pg.evaluate(() => !document.documentElement.classList.contains('kfade')), 'geçiş bitince kfade kalktı');
// kenar cubugu daralma: ara degerler
await pg.click('#side-nav a[data-route="home"]'); await pg.waitForTimeout(100);
await pg.click('#side-toggle'); await pg.waitForTimeout(110); const mid = await pg.evaluate(() => Math.round(document.querySelector('.side').getBoundingClientRect().width));
await pg.waitForTimeout(600); const end = await pg.evaluate(() => Math.round(document.querySelector('.side').getBoundingClientRect().width));
ok(mid === end, 'daralma ara genişlik üretmez ' + mid + 'px'); ok(end === 68, 'daralma 68px’te bitti (' + end + ')'); await shot(pg, '06-daralmis');
await pg.click('#side-toggle'); await pg.waitForTimeout(700); ok(await pg.evaluate(() => Math.round(document.querySelector('.side').getBoundingClientRect().width)) === 220, 'genişleyince 220px');
// Ayarlar anahtari
await pg.keyboard.press('Control+,'); await pg.waitForTimeout(150); const hasSet = await pg.evaluate(() => !!document.querySelector('#st-fx'));
if (!hasSet) await pg.click('#side-settings'); await pg.waitForTimeout(250);
ok(await pg.evaluate(() => !!document.querySelector('#st-fx') && document.querySelector('#st-fx').checked), 'Ayarlar: "Arayüz animasyonları" anahtarı var ve açık'); await shot(pg, '07-ayarlar');
ok(/kpop/.test(await an(pg, '#settings')), 'ayar penceresi animasyonla açılıyor');
await pg.click('#st-fx'); await pg.waitForTimeout(100);
ok(await pg.evaluate(() => document.documentElement.getAttribute('data-fx') === 'off' && localStorage.getItem('kovan.fx') === '0'), 'anahtar kapatılınca data-fx="off" ve tercih kaydedildi');
ok((await an(pg, '.side-brand svg path')) === 'none' && (await an(pg, '#home-pin-list .home-pin')) === 'none', 'kapalıyken animasyon adları none');
await pg.click('#st-fx'); await pg.waitForTimeout(80); ok(await pg.evaluate(() => !document.documentElement.hasAttribute('data-fx') && localStorage.getItem('kovan.fx') === null), 'tekrar açılınca geri döndü');
ok(pg.errs.length === 0, 'konsol/sayfa hatası yok ' + pg.errs.slice(0, 2).join(' | '));

// 2) kalici kapali tercih
pg = await page({}, null, () => { try { localStorage.setItem('kovan.fx', '0'); } catch (e) { /* yoksay */ } }); await pg.goto(URL + '#/home'); await pg.waitForTimeout(200);
ok(await pg.evaluate(() => document.documentElement.getAttribute('data-fx') === 'off'), 'kayıtlı tercih (kovan.fx=0) açılışta uygulandı');
for (const [sel, ps] of [['#app-home'], ['#app-home', '::before'], ['#app-home', '::after'], ['.side-brand svg path'], ['.side-nav > .nav-item'], ['#home-pin-list .home-pin'], ['.facts > li']]) ok((await an(pg, sel, ps)) === 'none', 'animasyonlar kapalı: ' + sel + (ps || '') + ' → none');
ok(await pg.evaluate(() => [...document.querySelectorAll('#home-pin-list .home-pin, #metrics .metric')].every((e) => getComputedStyle(e).opacity === '1' && getComputedStyle(e).transform === 'none')), 'kapalıyken kartlar, bilgi kutuları ve metin tam görünür, kaymış değil');
await pg.click('#home-search'); ok(!(await pg.evaluate(() => document.querySelector('#pal').classList.contains('kopen'))), 'kapalıyken palet efekti yok');
const sb2 = await pg.locator('#home-search').boundingBox(); await pg.keyboard.press('Escape');
await pg.mouse.move(sb2.x + 20, sb2.y + 10); await pg.mouse.down(); await pg.waitForTimeout(60); ok(await pg.evaluate(() => document.querySelectorAll('.kfx-rip').length) === 0, 'kapalıyken dalga yok'); await pg.mouse.up();

// 3) sistem "hareketi azalt"
pg = await page({ reducedMotion: 'reduce' }, null, observeMark); await pg.goto(URL);
await pg.click('#orbit-dive');
await pg.waitForSelector('#app-home', { timeout: 1200 });
await pg.waitForTimeout(200);
for (const [sel, ps] of [['#app-home'], ['#app-home', '::before'], ['.side-brand svg path'], ['#home-pin-list .home-pin'], ['#tw .typed']]) ok((await an(pg, sel, ps)) === 'none', 'hareketi azalt: ' + sel + (ps || '') + ' → none');
ok(await pg.evaluate(() => getComputedStyle(document.querySelector('#tw .typed')).webkitTextFillColor !== 'rgba(0, 0, 0, 0)'), 'hareketi azalt: başlık metni saydam değil (görünür)');
await pg.locator('.hero-mark[data-renderer]').waitFor();
const reducedPose = await markPose(pg);
await pg.locator('.work-hero').hover();
await pg.waitForTimeout(360);
ok(JSON.stringify(await markPose(pg)) === JSON.stringify(reducedPose), 'hareketi azalt: ana sayfa amblemi sabit');

// 4) dar ekranlarda tasma yok (animasyon sirasinda dahil)
for (const wd of [1280, 980, 760, 390]) {
  pg = await page({}, { width: wd, height: 820 }); await pg.goto(URL + '#/home'); let worst = 0;
  for (let i = 0; i < 8; i++) { await pg.waitForTimeout(150); worst = Math.max(worst, await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)); }
  ok(worst <= 1, wd + 'px: animasyon sırasında yatay taşma yok (' + worst + ')'); if (wd === 390) await shot(pg, '08-telefon');
  await pg.evaluate(() => { location.hash = '#/statscan'; }); await pg.waitForTimeout(100); ok((await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1, wd + 'px: StatScan geçişinde taşma yok');
  ok(pg.errs.length === 0, wd + 'px: konsol hatası yok');
  await pg.close();
}
// Uygulama Akışı ayar düğmesi. Fare kenara geldiğinde tıklama alanı sabit kalır.
pg = await page({}, null, () => {
  window.statscanHost = { desktop: true, flowList: async () => ({ apps: [] }) };
});
await pg.goto(URL + '#/home');
await pg.click('#side-settings');
const sliders = pg.locator('#st-flowedit');
await sliders.scrollIntoViewIfNeeded();
await pg.waitForTimeout(600);
const bounds = await sliders.boundingBox();
await pg.mouse.move(bounds.x + 1, bounds.y + bounds.height / 2);
await pg.waitForTimeout(240);
const hoverBounds = await sliders.boundingBox();
ok(await sliders.evaluate((el) => el.matches(':hover') && getComputedStyle(el).transform === 'none'), 'ayar düğmesi kenarında hover korunur ve kutu dönmez');
ok(['x', 'y', 'width', 'height'].every((key) => Math.abs(hoverBounds[key] - bounds[key]) < 0.5), 'ayar düğmesinin tıklama alanı sabit');
await pg.mouse.down();
ok(await sliders.evaluate((el) => el.matches(':active') && getComputedStyle(el).transform === 'none'), 'basılı düğmenin dış kutusu sabit');
await pg.mouse.up();
const flowDialog = pg.locator('#flow-dlg[open]');
await flowDialog.evaluate((dialog) => {
  window.flowClosed = new Promise((resolve) => dialog.addEventListener('close', () => resolve(), { once: true }));
});
await pg.keyboard.press('Escape');
await pg.evaluate(() => window.flowClosed);
await pg.click('#side-settings');
await sliders.focus();
await pg.keyboard.press('Shift+Tab');
await pg.keyboard.press('Tab');
ok(await sliders.evaluate((el) => el.matches(':focus-visible') && getComputedStyle(el).outlineWidth === '2px'), 'klavye ile ayar düğmesine dönünce 2px halka görünür');
ok(!pg.errs.length, 'ayar düğmesi durumlarında konsol hatası yok');
await b.close(); console.log(bad ? '\n' + bad + ' BAŞARISIZ' : '\nTAMAM'); process.exit(bad ? 1 : 0);
