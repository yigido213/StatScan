// Explorer sağ tık menüsü (arayüz): Ayarlar anahtarı + Explorer'dan gelen dosyanın mevcut tarama akışına girmesi (Playwright, sahte masaüstü köprüsü)
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const URL = new globalThis.URL('../../app/StatScan.html', import.meta.url).href; const b = await chromium.launch({ args: ['--no-sandbox'] });
async function mkpage(init, hash) { const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' }); if (init) await ctx.addInitScript(init); const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', (e) => pg.errs.push(e.stack.split('\n').slice(0, 3).join(' <- '))); pg.on('console', (m) => { if (m.type() === 'error') pg.errs.push(m.text()); }); await pg.goto(URL + (hash || '#/home')); await pg.waitForTimeout(300); return pg; }
const isOpen = (pg) => pg.evaluate(() => document.querySelector('#settings').open);

/* sahte köprü: kuyruk window.__queue (dosya/hata öğeleri), olay dinleyicisi window.__fire() ile tetiklenir */
const fake = () => {
  window.__calls = []; window.__queue = []; window.__takes = 0; window.__listeners = [];
  const st = { openAtLogin: false, startMinimized: false, autoUpdate: true, autostart: { supported: true, reason: '' }, explorerMenu: { supported: true, enabled: false, reason: '' }, classicMenu: { supported: true, enabled: false, reason: '' } }; window.__st = st;
  window.__fire = () => window.__listeners.forEach((f) => f());
  window.statscanHost = Object.freeze({
    desktop: true, settingsGet: async () => JSON.parse(JSON.stringify(st)),
    settingsSet: async (k, v) => { window.__calls.push([k, v]); if (k === 'classicMenu') { st.classicMenu = { ...st.classicMenu, enabled: v }; return JSON.parse(JSON.stringify(st)); } if (k === 'explorerMenu') { if (window.__fail) return { error: 'failed', message: 'Kayıt yazılamadı (sahte)' }; st.explorerMenu = { ...st.explorerMenu, enabled: v }; return JSON.parse(JSON.stringify(st)); } st[k] = v; return JSON.parse(JSON.stringify(st)); },
    settingsCheckUpdate: async () => ({ ok: true }), storeGet: async () => null, storeSet: async () => ({}), watchSuggest: async () => [], watchLog: async () => ({ log: [], folders: [] }), watchTake: async () => ({ item: null }), watchSet: async () => ({}),
    status: async () => ({ available: false, reasons: [{ title: 'test' }] }), info: async () => ({}),
    openTake: async () => { window.__takes++; const it = window.__queue.shift(); return { item: it || null }; }, onOpenFile: (f) => { window.__listeners.push(f); }
  });
};
const text = (s) => Array.from(new TextEncoder().encode(s));
const addFile = (pg, name, content) => pg.evaluate(([n, arr]) => { window.__queue.push({ name: n, size: arr.length, bytes: new Uint8Array(arr) }); }, [name, text(content)]);

// 1) Ayarlar: tarayıcı modunda kapalı, masaüstünde açılıp kapanır
let pg = await mkpage();
await pg.click('#side-settings'); await pg.waitForTimeout(200);
ok(await pg.isVisible('#st-exp') && await pg.isDisabled('#st-exp'), 'tarayıcı modunda Explorer menüsü anahtarı var ama kapalı');
ok(/Windows entegrasyonu/.test(await pg.textContent('#settings')) && /Daha fazla seçenek göster/.test(await pg.textContent('#settings')), 'açıklama Windows 11 “Daha fazla seçenek göster” uyarısını içerir');
ok(pg.errs.length === 0, 'tarayıcı modunda hata yok ' + pg.errs.join('|'));

pg = await mkpage(fake); await pg.click('#side-settings'); await pg.waitForTimeout(250);
ok(!(await pg.isDisabled('#st-exp')) && !(await pg.isChecked('#st-exp')), 'masaüstü: anahtar açılabilir, varsayılan kapalı');
await pg.setChecked('#st-exp', true); await pg.waitForTimeout(150);
ok(await pg.isChecked('#st-exp') && !(await pg.isDisabled('#st-exp')) && await pg.evaluate(() => window.__calls.some((c) => c[0] === 'explorerMenu' && c[1] === true)), 'açıldı → köprüye explorerMenu=true gitti');
await pg.setChecked('#st-exp', false); await pg.waitForTimeout(150);
ok(!(await pg.isChecked('#st-exp')) && await pg.evaluate(() => window.__calls.some((c) => c[0] === 'explorerMenu' && c[1] === false)), 'kapandı → köprüye explorerMenu=false gitti');
await pg.evaluate(() => { window.__fail = true; }); await pg.setChecked('#st-exp', true).catch(() => {}); await pg.waitForTimeout(200);
ok(!(await pg.isChecked('#st-exp')) && /Kayıt yazılamadı/.test(await pg.textContent('#settings')) && !(await pg.isDisabled('#st-exp')), 'kayıt yazılamazsa anahtar geri döner, hata gösterilir, tekrar denenebilir');
ok(pg.errs.length === 0, 'ayar akışında hata yok ' + pg.errs.join('|'));

// Windows 11 klasik menü anahtarı (ayarlar penceresi açık)
ok(await pg.isVisible('#st-cls') && !(await pg.isDisabled('#st-cls')) && !(await pg.isChecked('#st-cls')), 'klasik menü anahtarı var, varsayılan kapalı');
await pg.setChecked('#st-cls', true); await pg.waitForTimeout(150);
ok(await pg.isChecked('#st-cls') && await pg.evaluate(() => window.__calls.some((c) => c[0] === 'classicMenu' && c[1] === true)) && /Windows Gezgini/.test(await pg.textContent('#settings')), 'açılınca köprüye classicMenu=true gider ve Gezgin yeniden başlatma notu görünür');
await pg.setChecked('#st-cls', false); await pg.waitForTimeout(150);
ok(!(await pg.isChecked('#st-cls')) && await pg.evaluate(() => window.__calls.some((c) => c[0] === 'classicMenu' && c[1] === false)), 'kapanınca classicMenu=false gider');
// desteklenmeyen (geliştirme/Windows dışı)
pg = await mkpage(fake, '#/home'); // aynı köprü; sonra desteği kapat
await pg.evaluate(() => { window.__st.explorerMenu = { supported: false, enabled: false, reason: 'Geliştirme modunda (paketlenmemiş) çalışıyor' }; });
await pg.click('#side-settings'); await pg.waitForTimeout(250);
ok(await pg.isDisabled('#st-exp') && /paketlenmemiş/.test(await pg.textContent('#settings')), 'desteklenmeyen ortam: anahtar kapalı, neden yazıyor');

// 2) Explorer'dan gelen dosya: açılışta bekleyen öğe taranır
pg = await mkpage(fake, '#/statscan');
await addFile(pg, 'ornek.ps1', 'Write-Host "merhaba"\n');
await pg.evaluate(() => window.__fire()); await pg.waitForTimeout(1600);
ok(await pg.evaluate(() => location.hash) === '#/statscan', 'Explorer olayı StatScan sayfasında kalır');
let card = await pg.evaluate(() => { const c = document.querySelector('#results .card'); return c ? c.textContent : ''; });
ok(/ornek\.ps1/.test(card) && /\/\s*100|\b\d{1,3}\b/.test(card), 'dosya taranıp sonuç kartı (ad + skor) göründü: ' + card.slice(0, 60).replace(/\s+/g, ' '));

// başka sayfadayken gelirse StatScan'e geçer
pg = await mkpage(fake, '#/home');
await addFile(pg, 'baska.bat', '@echo off\necho test\n'); await pg.evaluate(() => window.__fire()); await pg.waitForTimeout(1800);
ok(await pg.evaluate(() => location.hash) === '#/statscan', 'başka sayfadayken gelen dosya StatScan sayfasını açar');
card = await pg.evaluate(() => { const c = document.querySelector('#results .card'); return c ? c.textContent : ''; }); ok(/baska\.bat/.test(card), 'dosya taranıp gösterildi');

// ilk açılışta (olay gelmeden) kuyrukta bekleyen dosya alınır
pg = await mkpage('(' + fake.toString() + ')(); window.__queue.push({ name: "acilis.cmd", size: 9, bytes: new Uint8Array(Array.from(new TextEncoder().encode("echo test"))) });', '#/home');
await pg.waitForTimeout(1800);
card = await pg.evaluate(() => { const c = document.querySelector('#results .card'); return c ? c.textContent : ''; });
ok(/acilis\.cmd/.test(card) && await pg.evaluate(() => location.hash) === '#/statscan', 'Explorer ile ilk açılışta bekleyen dosya otomatik taranır');

// birden çok dosya tek taramada toplanır
pg = await mkpage(fake, '#/home');
await addFile(pg, 'bir.ps1', 'Write-Host 1'); await addFile(pg, 'iki.ps1', 'Write-Host 2'); await addFile(pg, 'uc.ps1', 'Write-Host 3');
await pg.evaluate(() => { window.__fire(); window.__fire(); window.__fire(); }); await pg.waitForTimeout(2200);
const names = await pg.evaluate(() => [...document.querySelectorAll('#results .card')].map((c) => c.textContent).join(' | '));
ok(/bir\.ps1/.test(names) && /iki\.ps1/.test(names) && /uc\.ps1/.test(names), 'üç dosya birlikte taranır, üçü de listelenir');

// hata öğesi: bildirim gösterilir, çökmez
pg = await mkpage(fake, '#/statscan');
await pg.evaluate(() => { window.__queue.push({ name: 'agyolu.exe', error: 'Ağ (UNC) ve aygıt yolları taranmaz; dosyayı yerel bir klasöre kopyalayıp tekrar dene.' }); window.__fire(); }); await pg.waitForTimeout(1300);
ok(/UNC/.test(await pg.evaluate(() => (document.querySelector('.toast') || {}).textContent || '')), 'reddedilen yol için nedeni yazan bildirim');
ok(await pg.evaluate(() => document.querySelectorAll('#results .card').length) === 0, 'reddedilen dosya için sonuç kartı oluşmaz');

// tarayıcı modunda (köprü yok) sessiz kalır
pg = await mkpage(null, '#/statscan'); await pg.waitForTimeout(1500); ok(pg.errs.length === 0, 'köprüsüz tarayıcıda hata yok ' + pg.errs.join('|'));
await b.close(); console.log(bad ? bad + ' HATA' : 'TAMAM'); process.exit(bad ? 1 : 0);
