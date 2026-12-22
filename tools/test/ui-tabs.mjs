// Kovan ust sekme cubugu (Playwright): yan yana paneller kaldirildi, + yeni sekme acar, sekmeler arasi gecis/kapatma
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const URL = new globalThis.URL('../../app/StatScan.html', import.meta.url).href;
const b = await chromium.launch({ args: ['--no-sandbox'] });
async function page(init, vp) {
  const ctx = await b.newContext({ viewport: vp || { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  if (init) await ctx.addInitScript(init);
  const pg = await ctx.newPage(); pg.errs = [];
  pg.on('pageerror', (e) => pg.errs.push(e.message)); pg.on('console', (m) => m.type() === 'error' && pg.errs.push(m.text()));
  await pg.goto(URL + '#/home'); await pg.waitForTimeout(250); return pg;
}
const tabState = (pg) => pg.evaluate(() => [...document.querySelectorAll('#tab-list .ktab')].map((t) => ({
  title: t.querySelector('.ktab-title').textContent, active: t.dataset.active === 'true', selected: t.querySelector('.ktab-main').getAttribute('aria-selected') === 'true'
})));
const activeTitle = async (pg) => (await tabState(pg)).find((t) => t.active)?.title;

// 1) yan yana paneller tamamen kalkti; ust barda tek sekme var
let pg = await page();
ok(await pg.evaluate(() => !document.querySelector('#side-split') && !document.querySelector('#split-bar') && !document.querySelector('#split-head-a') && !document.querySelector('#split-head-b') && !document.querySelector('.kstage').classList.contains('split') && !document.querySelector('[data-pane]')), 'yan yana paneller kaldirildi (dugme, basliklar, ayirici yok)');
ok(await pg.evaluate(() => { const t = document.querySelector('#tabbar'), s = document.querySelector('.kstage'); if (!t) return false; const tr = t.getBoundingClientRect(), sr = s.getBoundingClientRect(); return getComputedStyle(t).position === 'sticky' && Math.abs(tr.left - sr.left) < 2 && Math.abs(tr.top - sr.top) < 2 && tr.width >= sr.width - 2; }), 'sekme cubugu sahnenin en ustunde ve yapiskan');
let st = await tabState(pg);
ok(st.length === 1 && st[0].title === 'Home' && st[0].active && st[0].selected, 'acilista tek sekme: Home');
ok(await pg.evaluate(() => { const a = document.querySelector('#tab-add'); return !!a && a.tagName === 'BUTTON' && a.getAttribute('aria-label') === 'Yeni sekme'; }), '+ dugmesi var (Yeni sekme)');

// 2) + yeni sekme acar; yeni sekme Home'da baslar
await pg.click('#tab-add'); await pg.waitForTimeout(150);
st = await tabState(pg);
ok(st.length === 2 && st[1].active && st[1].title === 'Home' && !st[0].active, '+ yeni sekme acti ve onu etkin yapti');
ok(await pg.evaluate(() => location.hash === '#/home' && !document.querySelector('#app-home').hidden && document.activeElement.closest('.ktab')?.querySelector('.ktab-title')?.textContent === 'Home'), 'yeni sekmede Home acik ve odak sekmede');

// 3) etkin sekmede araç sayfasi gezinir; diger sekme kendi sayfasini korur
await pg.click('#side-nav a[data-route="c-guvenlik"]'); await pg.waitForTimeout(120);
await pg.click('#app-c-guvenlik .toolcard[data-open="statscan"]'); await pg.waitForTimeout(180);
st = await tabState(pg);
ok(st.length === 2 && st[1].active && st[1].title === 'StatScan' && st[0].title === 'Home' && await pg.evaluate(() => location.hash === '#/statscan' && !document.querySelector('#app-statscan').hidden && document.querySelector('#app-home').hidden && document.title === 'StatScan · Kovan'), 'StatScan etkin sekmede acildi, Home sekmesi korundu');

// 4) sekmeler arasi gecis: tek sayfa gorunur
await pg.click('#tab-list .ktab:nth-child(1) .ktab-main'); await pg.waitForTimeout(180);
ok(await pg.evaluate(() => location.hash === '#/home' && !document.querySelector('#app-home').hidden && document.querySelector('#app-statscan').hidden), 'ilk sekmeye donunce Home gorunur');
st = await tabState(pg); ok(st[0].active && !st[1].active && st[0].selected, 'ilk sekme etkin ve aria-selected');
await pg.click('#tab-list .ktab:nth-child(2) .ktab-main'); await pg.waitForTimeout(180);
ok(await pg.evaluate(() => !document.querySelector('#app-statscan').hidden && document.querySelector('#app-home').hidden && document.querySelectorAll('.kstage > section:not([hidden])').length === 1), 'ikinci sekmeye donunce yalniz StatScan gorunur (yan yana panel yok)');

// 5) Shift+tik artik diger paneli acmaz, normal gezinir
await pg.evaluate(() => { location.hash = '#/c-guvenlik'; }); await pg.waitForTimeout(150);
const before = (await tabState(pg)).length;
await pg.click('#app-c-guvenlik .toolcard[data-open="statscan"]', { modifiers: ['Shift'] }); await pg.waitForTimeout(180);
st = await tabState(pg);
ok(st.length === before && st[1].active && st[1].title === 'StatScan' && await pg.evaluate(() => location.hash === '#/statscan' && !document.querySelector('#app-statscan').hidden && !document.querySelector('#app-c-guvenlik').closest('.kstage').classList.contains('split')), 'Shift+tik diger paneli acmaz; etkin sekmede gezinir');

// 6) Ctrl+T / Ctrl+W / Ctrl+Tab / Ctrl+1
await pg.keyboard.press('Control+t'); await pg.waitForTimeout(150);
st = await tabState(pg); ok(st.length === 3 && st[2].active && st[2].title === 'Home', 'Ctrl+T yeni sekme acti');
await pg.keyboard.press('Control+1'); await pg.waitForTimeout(150);
st = await tabState(pg); ok(st[0].active && await pg.evaluate(() => location.hash === '#/home'), 'Ctrl+1 ilk sekmeye gecti');
await pg.keyboard.press('Control+Tab'); await pg.waitForTimeout(150);
st = await tabState(pg); ok(st[1].active, 'Ctrl+Tab sonraki sekmeye gecti');
await pg.keyboard.press('Control+Shift+Tab'); await pg.waitForTimeout(150);
st = await tabState(pg); ok(st[0].active, 'Ctrl+Shift+Tab onceki sekmeye gecti');
await pg.keyboard.press('Control+w'); await pg.waitForTimeout(150);
st = await tabState(pg); ok(st.length === 2 && st[0].active && st[0].title === 'StatScan' && await pg.evaluate(() => location.hash === '#/statscan' && !document.querySelector('#app-statscan').hidden), 'Ctrl+W etkin sekmeyi kapatti, komsu sekme StatScan acildi');

// 7) klavyeyle ok tuslari + Delete; fare ile x kapatma
await pg.focus('#tab-list .ktab[data-active="true"] .ktab-main');
await pg.keyboard.press('ArrowRight'); await pg.waitForTimeout(150);
st = await tabState(pg); ok(st[1].active && await pg.evaluate(() => document.activeElement.classList.contains('ktab-main') && document.activeElement.closest('.ktab').dataset.active === 'true'), 'Sag ok sonraki sekmeye gecip odaklar');
await pg.click('#tab-list .ktab:nth-child(2) .ktab-x'); await pg.waitForTimeout(150);
st = await tabState(pg); ok(st.length === 1 && st[0].title === 'StatScan' && st[0].active && await pg.evaluate(() => location.hash === '#/statscan' && !document.querySelector('#app-statscan').hidden), 'x etkin sekmeyi kapatinca komsu sekme (StatScan) acildi');
await pg.click('#tab-list .ktab:nth-child(1) .ktab-x'); await pg.waitForTimeout(150);
st = await tabState(pg); ok(st.length === 1 && st[0].title === 'Home' && await pg.evaluate(() => location.hash === '#/home' && !document.querySelector('#app-home').hidden), 'son sekme kapaninca bos Home sekmesi kalir');

// 8) cok sekme + dar ekran: yatay tasma yok, + gorunur; yapiskan cubuk kaydirinca ustte kalir
for (let i = 0; i < 5; i++) { await pg.click('#tab-add'); await pg.waitForTimeout(60); }
st = await tabState(pg); ok(st.length === 6 && st[5].active, 'art arda + ile 6 sekme');
await pg.setViewportSize({ width: 390, height: 780 }); await pg.waitForTimeout(120);
ok(await pg.evaluate(() => { const a = document.querySelector('#tab-add').getBoundingClientRect(), t = document.querySelector('#tabbar').getBoundingClientRect(); return document.documentElement.scrollWidth <= innerWidth + 1 && a.right <= innerWidth && a.width >= 28 && t.height >= 40 && getComputedStyle(document.querySelector('.side')).position === 'fixed'; }), '390px: sekme cubugu tasmaz, + gorunur, alt gezinme korunur');
await pg.setViewportSize({ width: 1280, height: 520 }); await pg.waitForTimeout(120);
await pg.evaluate(() => window.scrollTo(0, 500)); await pg.waitForTimeout(100);
ok(await pg.evaluate(() => Math.abs(document.querySelector('#tabbar').getBoundingClientRect().top) <= 1 && window.scrollY > 0), 'sayfa kaydirilinca sekme cubugu ustte yapisik kalir');
await pg.evaluate(() => window.scrollTo(0, 0));

// 9) guncelleyici seridi sekme cubugunun altinda kalir (masaustu, >=1100px)
await pg.setViewportSize({ width: 1280, height: 900 }); await pg.waitForTimeout(80);
ok(await pg.evaluate(() => {
  const upd = document.createElement('button'); upd.className = 'upd-bar'; upd.textContent = 'Otomatik güncelleyici'; document.querySelector('.app').append(upd);
  const t = document.querySelector('#tabbar').getBoundingClientRect(), u = upd.getBoundingClientRect(); upd.remove(); return u.top >= t.bottom;
}), 'guncelleyici cubugu sekme cubuguyla cakismaz');

// 10) Orbit'te sekme cubugu gizlenir; donunce sekmeler korunur
await pg.click('#orbit-return'); await pg.waitForTimeout(150);
ok(await pg.evaluate(() => !document.querySelector('#orbit').hidden && getComputedStyle(document.querySelector('.kstage')).display === 'none'), 'Orbit acilinca sekme cubugu (sahne) gizlenir');
await pg.click('#orbit-dive'); await pg.waitForTimeout(250);
ok(await pg.evaluate(() => document.querySelector('#orbit').hidden && !document.querySelector('#app-home').hidden && getComputedStyle(document.querySelector('#tabbar')).display !== 'none'), 'Orbit’ten cikinca sekme cubugu geri gelir');
st = await tabState(pg); ok(st.length === 6 && st[5].active, 'Orbit donusunde sekmeler korunur');

// 11) palet komutu yeni sekme acar
await pg.keyboard.press('Control+k'); await pg.keyboard.type('yeni sekme'); await pg.waitForTimeout(120);
ok(/Yeni sekme aç/.test(await pg.textContent('#pal-list')), 'komut paletinde Yeni sekme ac komutu var');
await pg.keyboard.press('Enter'); await pg.waitForTimeout(150);
st = await tabState(pg); ok(st.length === 7 && st[6].active && st[6].title === 'Home', 'palet komutu yeni sekme acti');
await pg.click('#side-settings'); await pg.waitForTimeout(120);
ok(await pg.evaluate(() => document.querySelector('#settings').open && !document.querySelector('#st-reset')?.closest('#settings').hidden), 'ayarlar acilir');
await pg.keyboard.press('Escape'); await pg.waitForTimeout(100);
ok(pg.errs.length === 0, 'TR: konsol/sayfa hatasi yok ' + pg.errs.slice(0, 2).join(' | '));

// 12) Ingilizce: sekme cubugu ve dugmeleri cevrilir
pg = await page(() => { try { localStorage.setItem('kovan.lang', 'en'); } catch (e) {} });
ok(await pg.evaluate(() => document.documentElement.lang === 'en' && document.querySelector('#tabbar').getAttribute('aria-label') === 'Open tabs' && document.querySelector('#tab-list').getAttribute('aria-label') === 'Tabs' && document.querySelector('#tab-add').getAttribute('aria-label') === 'New tab'), 'EN: sekme cubugu etiketleri cevrildi');
await pg.click('#tab-add'); await pg.waitForTimeout(150);
await pg.click('#side-nav a[data-route="c-guvenlik"]'); await pg.waitForTimeout(150);
st = await tabState(pg); ok(st.length === 2 && st[1].title === 'Security' && st[1].active, 'EN: kategori sekmesi Security');
ok(await pg.evaluate(() => { const t = document.querySelector('#tabbar'); return !/[çğıöşüÇĞİÖŞÜ]/.test(t.textContent) && [...t.querySelectorAll('[aria-label],[title]')].every((e) => !/[çğıöşüÇĞİÖŞÜ]/.test((e.getAttribute('aria-label') || '') + (e.getAttribute('title') || ''))); }), 'EN: sekme cubugunda Turkce kalinti yok');
ok(pg.errs.length === 0, 'EN: konsol/sayfa hatasi yok ' + pg.errs.slice(0, 2).join(' | '));

await b.close(); console.log(bad ? 'BAŞARISIZ ' + bad : 'TAMAM'); process.exit(bad ? 1 : 0);
