// Ayarlar > Gorunum: Arka plan (Avenox) + Yazi tipi
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const URL = new globalThis.URL('../../app/StatScan.html', import.meta.url).href; const b = await chromium.launch({ args: ['--no-sandbox'] });
const shots = process.env.SHOTS; const pg = await b.newPage({ viewport: { width: 1280, height: 860 } }); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
await pg.goto(URL + '#/home'); await pg.waitForTimeout(400);
const root = () => pg.evaluate(() => ({ scene: document.documentElement.dataset.scene, font: document.documentElement.dataset.font, bg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(), h: getComputedStyle(document.querySelector('#app-home .editorial')).fontFamily }));
let r = await root(); ok(!r.scene && !r.font, 'varsayılan görünüm değişmedi');
await pg.click('#side-settings'); await pg.selectOption('#st-scene', 'avenox'); await pg.waitForTimeout(200); r = await root();
ok(r.scene === 'avenox' && r.font === 'avenox' && r.bg === '#2b221c' && /Playfair/.test(r.h), 'Avenox: renkler + yazı tipi (' + r.h + ')');
ok(await pg.evaluate(async () => { await document.fonts.load("900 20px 'Playfair Display'", 'Ağİş'); await document.fonts.load("500 20px Oswald", 'Ağİş'); return document.fonts.check("900 20px 'Playfair Display'", 'Ağİş') && document.fonts.check("500 20px Oswald", 'Ağİş'); }), 'gömülü yazı tipleri (Türkçe harfler) yüklendi');
if (shots) await pg.screenshot({ path: shots + '/ayarlar.png' });
await pg.selectOption('#st-font', 'georgia'); r = await root(); ok(r.font === 'georgia' && /Georgia/.test(r.h) && r.scene === 'avenox', 'yazı tipi ayrıca değiştirilebilir');
await pg.reload(); await pg.waitForTimeout(400); r = await root(); ok(r.scene === 'avenox' && r.font === 'georgia', 'seçim saklanır');
await pg.click('#side-settings'); await pg.selectOption('#st-font', 'auto'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(700);
if (shots) await pg.screenshot({ path: shots + '/home.png' });
for (const [route, name] of [['#/c-guvenlik', 'kategori'], ['#/statscan', 'statscan'], ['#/orbit', 'orbit']]) { await pg.goto(URL + route); await pg.waitForTimeout(900); if (shots) await pg.screenshot({ path: shots + '/' + name + '.png' }); }
await pg.setViewportSize({ width: 390, height: 800 }); await pg.goto(URL + '#/home'); await pg.waitForTimeout(700); ok(await pg.evaluate(() => document.documentElement.scrollWidth <= 391), '390 px taşma yok'); if (shots) await pg.screenshot({ path: shots + '/dar.png' });
await pg.setViewportSize({ width: 1280, height: 860 }); await pg.click('#side-settings'); await pg.selectOption('#st-theme', 'light'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(600); if (shots) await pg.screenshot({ path: shots + '/acik.png' });
await pg.click('#side-settings'); await pg.selectOption('#st-scene', 'none'); r = await root(); ok(!r.scene && !r.font, 'Yok seçilince eski görünüme döner');
ok(!errs.length, 'sayfa hatası yok ' + errs.join(' | ')); await b.close(); process.exit(bad ? 1 : 0);
