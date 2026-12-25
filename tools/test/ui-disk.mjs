// Disk Kullanımı (Windows) arayüz testi (Playwright). Arayüz GERÇEK host koduna (DISKMOD) köprüyle bağlanır; geçici bir klasör ağacı taranır.
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const { createHost } = require('../../app/desktop/host.js');
let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const URL = new globalThis.URL('../../app/StatScan.html', import.meta.url).href;

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kovan-disk-ui-'));
const W = (rel, bytes) => { const p = path.join(base, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.alloc(bytes, 7)); return p; };
W('a.bin', 1000); W('big.bin', 5 * 1024 * 1024); W('README', 7); W('sub/x.bin', 2000); W('sub/deep/y.bin', 3000); W('sub/deep/z.txt', 500); W('low/tiny.log', 10); fs.mkdirSync(path.join(base, 'empty'), { recursive: true });
const TOTAL = 1000 + 5 * 1024 * 1024 + 7 + 2000 + 3000 + 500 + 10;
const busyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kovan-disk-busy-'));
for (let i = 0; i < 420; i++) { const d = path.join(busyDir, 'd' + i); fs.mkdirSync(d, { recursive: true }); for (let j = 0; j < 24; j++) fs.writeFileSync(path.join(d, 'f' + j + '.txt'), Buffer.alloc(64)); }
const delDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kovan-disk-delui-'));
const Wd = (rel, bytes) => { const p = path.join(delDir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.alloc(bytes, 9)); return p; };
Wd('trashme/ic.bin', 1000); Wd('purge/deep/dosya.txt', 2000); Wd('keep/k.txt', 50); Wd('big.bin', 2 * 1024 * 1024); Wd('not.txt', 10);
const DEL_TOTAL = 1000 + 2000 + 50 + 2 * 1024 * 1024 + 10;

let pickFolder = base; const revealed = []; const confirmLog = []; let confirmAnswer = true; const trashLog = [];
const host = createHost({ service: { closeAll() {} }, disk: { platform: process.platform, yieldMs: 0, chooseFolder: async () => pickFolder, showItemInFolder: (p) => revealed.push(p), confirm: async (o) => { confirmLog.push(o); return confirmAnswer; }, trash: async (p) => { trashLog.push(p); fs.rmSync(p, { recursive: true, force: true }); }, drives: () => [{ id: 'tmp', label: base, path: base, total: 1000, free: 250 }] } });
const b = await chromium.launch({ args: ['--no-sandbox'] });
async function wire(pg) {
  pg.errs = []; pg.on('pageerror', (e) => pg.errs.push(e.message)); pg.on('console', (m) => m.type() === 'error' && pg.errs.push(m.text()));
  await pg.exposeFunction('__h', async (ch, ...a) => { const f = host.handlers[ch]; return f ? JSON.parse(JSON.stringify(await f(null, ...a))) : { error: 'nochan' }; });
  await pg.addInitScript(() => {
    const c = (ch, ...a) => window.__h(ch, ...a);
    window.statscanHost = Object.freeze({ desktop: true, diskDrives: () => c('disk:drives'), diskChoose: () => c('disk:choose'), diskStart: (r) => c('disk:start', r), diskJob: (id) => c('disk:job', String(id)), diskCancel: (id) => c('disk:cancel', String(id)), diskChildren: (id, n) => c('disk:children', String(id), Number(n)), diskSearch: (id, q) => c('disk:search', String(id), String(q)), diskReveal: (id, n) => c('disk:reveal', String(id), Number(n)), diskRevealFile: (id, i) => c('disk:revealFile', String(id), Number(i)), diskDelete: (id, kind, ref, mode) => c('disk:delete', String(id), kind, Number(ref), mode) });
  });
  return pg;
}
async function page(vp) { const ctx = await b.newContext({ viewport: vp || { width: 1366, height: 900 }, reducedMotion: 'reduce' }); return wire(await ctx.newPage()); }
const state = (pg) => pg.evaluate(() => document.querySelector('#app-diskusage').__dk.state);
const waitState = (pg, s, timeout = 30000) => pg.waitForFunction((want) => { const d = document.querySelector('#app-diskusage').__dk; return d && (Array.isArray(want) ? want.includes(d.state) : d.state === want); }, s, { timeout });
const rowNames = (pg) => pg.evaluate(() => [...document.querySelectorAll('#dk-stage tbody tr')].map((r) => (r.querySelector('td .sm-name')?.textContent || r.querySelector('td')?.textContent || '').replace(/\s+/g, ' ').trim()));
const visibleTr = (pg, sel) => pg.evaluate((s) => { const out = []; const w = document.createTreeWalker(document.querySelector(s), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const t = n.nodeValue.trim(); if (t && /[çğıöşüÇĞİÖŞÜ]/.test(t) && !n.parentElement.closest('pre,textarea,script,style,[hidden]')) out.push(t.slice(0, 80)); } return out; }, sel);

// ---------- 1) tarayıcı modu (masaüstü köprüsü yok) ----------
{
  const ctx = await b.newContext({ viewport: { width: 1200, height: 800 }, reducedMotion: 'reduce' }); const p2 = await ctx.newPage(); p2.errs = []; p2.on('pageerror', (e) => p2.errs.push(e.message));
  await p2.goto(URL + '#/diskusage'); await p2.waitForTimeout(250);
  ok(/masaüstü uygulaması gerektirir/.test(await p2.textContent('#app-diskusage')), 'tarayıcı modu: Disk Usage nazik uyarı gösterir');
  ok(p2.errs.length === 0, 'tarayıcı modu: hata yok ' + p2.errs.slice(0, 2).join(' | ')); await ctx.close();
}

// ---------- 2) masaüstü: tam akış ----------
let pg = await page(); await pg.goto(URL + '#/diskusage'); await pg.waitForSelector('#dk-target option', { state: 'attached' });
ok((await pg.title()) === 'Disk Usage · Kovan', 'başlık: Disk Usage · Kovan');
ok(await pg.evaluate(() => { const h1 = document.querySelector('#app-diskusage h1'); return h1 && h1.querySelector('.eyebrow').textContent === 'Windows' && h1.querySelector('span').textContent === 'Disk' && h1.querySelector('em').textContent === 'Usage.'; }), 'başlık: Windows · Disk Usage.');
ok(/Henüz tarama yok/.test(await pg.textContent('#dk-stage')) && await pg.evaluate(() => document.querySelector('#dk-tools').hidden), 'ilk açılış: yönlendirme notu, araç çubuğu gizli');
ok(await pg.evaluate((base) => { const o = document.querySelector('#dk-target option'); return o && o.value === 'drive:tmp' && o.textContent.includes(base) && /boş \//.test(o.textContent); }, base), 'sürücü listesi host’tan geldi, boş alan bilgisiyle');
ok(await pg.evaluate(() => [...document.querySelectorAll('#dk-cards .sm-card span')].map((s) => s.textContent).join('|')) === 'Taranan alan|Dosya|Klasör|Okunamayan|Süre', 'özet kartları: Taranan alan, Dosya, Klasör, Okunamayan, Süre');

await pg.click('#dk-choose'); await pg.waitForSelector('#dk-target option[value^="folder:"]', { state: 'attached' });
ok(await pg.evaluate((base) => { const s = document.querySelector('#dk-target'); return s.value.startsWith('folder:') && s.options[s.selectedIndex].textContent === base; }, base), 'Klasör seç… host dialoguyla klasörü ekler ve seçer');
await pg.click('#dk-scan'); await waitState(pg, 'done'); await pg.waitForTimeout(120);
ok(/Tarama tamamlandı/.test(await pg.textContent('#dk-live')), 'tarama tamamlandı durumu');
const cards = await pg.evaluate(() => Object.fromEntries(['area', 'files', 'dirs', 'err', 'time'].map((k) => { const c = document.querySelector('#dk-c-' + k); return [k, { b: c.querySelector('b').textContent, s: c.querySelector('small').textContent }]; })));
ok(/^5\.0 MB$/.test(cards.area.b) && cards.area.s === base && cards.files.b === '7' && cards.dirs.b === '4' && cards.err.b === '0' && cards.err.s === 'sorun yok' && /ms|sn/.test(cards.time.b), 'kartlar: alan, dosya, klasör, hata, süre (' + JSON.stringify(cards) + ')');
ok(await pg.evaluate(() => !document.querySelector('#dk-tools').hidden && document.querySelector('#dk-cancel').hidden && document.querySelector('#dk-prog').hidden), 'bitince: araç çubuğu görünür, iptal/ilerleme gizli');
ok(await pg.evaluate(() => [...document.querySelectorAll('#dk-tabs button')].map((x) => x.textContent).join('|')) === 'Klasörler|En büyük dosyalar|Uzantılar', 'sekmeler: Klasörler | En büyük dosyalar | Uzantılar');
let names = await rowNames(pg); ok(names.join(',') === 'sub,low,empty', 'kök klasörler boyuta göre azalan: ' + names.join(', '));
const firstRow = await pg.evaluate(() => { const r = document.querySelector('#dk-stage tbody tr'); const tds = r.querySelectorAll('td'); return { size: tds[1].textContent, pct: tds[2].textContent, usage: tds[2].style.getPropertyValue('--sm-usage'), files: tds[3].textContent, aria: r.querySelector('button.sm-tg').getAttribute('aria-expanded'), label: r.querySelector('button.sm-tg').getAttribute('aria-label') }; });
ok(firstRow.size === '5.4 KB' && firstRow.pct === '0.10 %' && parseFloat(firstRow.usage) > 0 && firstRow.files === '3' && firstRow.aria === 'false' && /genişlet/.test(firstRow.label), 'satır: boyut, pay + dolgu çubuğu, dosya sayısı, daralt/genişlet düğmesi (' + JSON.stringify(firstRow) + ')');

// genişlet / daralt
await pg.click('#dk-stage tbody tr:first-child button.sm-tg'); await pg.waitForFunction(() => [...document.querySelectorAll('#dk-stage tbody tr')].some((r) => r.textContent.includes('deep')));
names = await rowNames(pg); ok(names.join(',') === 'sub,deep,low,empty', 'sub genişleyince deep içeride görünür: ' + names.join(', '));
const deepInfo = await pg.evaluate(() => { const r = [...document.querySelectorAll('#dk-stage tbody tr')].find((x) => x.textContent.includes('deep')); const ind = r.querySelector('.dk-ind'); return { pad: ind.style.paddingLeft, size: r.querySelectorAll('td')[1].textContent, toggle: !!r.querySelector('button.sm-tg'), open: r.previousElementSibling.querySelector('button.sm-tg').getAttribute('aria-expanded') }; });
ok(deepInfo.pad === '16px' && deepInfo.size === '3.4 KB' && deepInfo.toggle === false && deepInfo.open === 'true', 'iç içe klasör girintili (16px), boyutu 3.4 KB, çocuğu yok');
await pg.click('#dk-stage tbody tr:first-child button.sm-tg'); await pg.waitForFunction(() => document.querySelectorAll('#dk-stage tbody tr').length === 3); ok(true, 'daraltınca alt satırlar gizlenir');

// seç + klasörde göster
await pg.click('#dk-stage tbody tr:first-child td.dk-name'); await pg.waitForTimeout(80);
ok(await pg.evaluate(() => document.querySelector('#dk-stage tbody tr.sel')?.textContent.includes('sub') && !document.querySelector('#dk-reveal').disabled), 'satıra tıklayınca seçilir, “Klasörde göster” açılır');
await pg.click('#dk-reveal'); await pg.waitForTimeout(120); ok(revealed[revealed.length - 1] === path.join(base, 'sub'), 'Klasörde göster: host seçili klasörü gezginde açar');

// arama
await pg.fill('#dk-q', 'de'); await pg.waitForFunction(() => document.querySelector('#dk-stage tbody tr')?.textContent.includes('deep') && document.querySelector('#dk-stage .dk-path'));
ok((await rowNames(pg)).length === 1 && /1 eşleşme/.test(await pg.textContent('#dk-stage')), 'arama: “de” → tek sonuç deep (yol ve eşleşme sayısıyla)');
await pg.click('#dk-stage tbody tr'); await pg.waitForFunction(() => document.querySelector('#dk-q').value === '' && document.querySelector('#dk-stage tbody tr.sel')?.textContent.includes('deep'));
names = await rowNames(pg); ok(names.join(',') === 'sub,deep,low,empty', 'sonuca tıklayınca ağaç yol boyunca açılır ve deep seçilir: ' + names.join(', '));

// en büyük dosyalar
await pg.click('#dk-tabs button[data-v="files"]'); await pg.waitForFunction(() => document.querySelector('#dk-stage tbody tr')?.textContent.includes('big.bin'));
const frow = await pg.evaluate(() => { const r = document.querySelector('#dk-stage tbody tr'); return { text: r.textContent, dir: r.querySelector('td.w')?.textContent, searchHidden: document.querySelector('#dk-q').hidden, revealHidden: document.querySelector('#dk-reveal').hidden }; });
ok(frow.text.includes('5.0 MB') && frow.dir === base && frow.searchHidden && frow.revealHidden, 'En büyük dosyalar: big.bin (5.0 MB) ve klasörü; arama/göster bu sekmede gizli');
await pg.click('#dk-stage tbody tr'); await pg.waitForTimeout(120); ok(revealed[revealed.length - 1] === path.join(base, 'big.bin'), 'dosya satırına tıklayınca gezginde gösterilir');

// uzantılar + CSV
await pg.click('#dk-tabs button[data-v="exts"]'); await pg.waitForFunction(() => document.querySelector('#dk-stage tbody tr')?.textContent.includes('.bin'));
const exts = await rowNames(pg); ok(exts[0].includes('.bin') && exts.some((x) => x.includes('.txt')) && exts.some((x) => x.includes('.log')) && exts.some((x) => x.includes('(uzantısız)')), 'Uzantılar: .bin, .txt, .log, (uzantısız) (' + exts.join(' | ') + ')');
const dlP = pg.waitForEvent('download', { timeout: 5000 }); await pg.click('#dk-exp'); const dl = await dlP;
ok(/^disk-kullanim-\d+\.csv$/.test(dl.suggestedFilename()), 'CSV dışa aktarma: ' + dl.suggestedFilename());
const csvText = fs.readFileSync(await dl.path(), 'utf8'); ok(csvText.includes('Uzantı;Boyut (bayt);Dosya') && csvText.includes('"bin"') && csvText.includes('"txt"'), 'CSV içeriği uzantı sekmesini yansıtır');

// sürücüyle yeniden tara
const prevJob = await pg.evaluate(() => document.querySelector('#app-diskusage').__dk.jobId);
await pg.selectOption('#dk-target', 'drive:tmp'); await pg.click('#dk-scan'); await pg.waitForFunction((b) => { const d = document.querySelector('#app-diskusage').__dk; return d.jobId !== b && d.state === 'done'; }, prevJob); await pg.waitForTimeout(120);
await pg.click('#dk-tabs button[data-v="tree"]'); await pg.waitForFunction(() => document.querySelectorAll('#dk-stage tbody tr').length === 3);
ok(/Tarama tamamlandı/.test(await pg.textContent('#dk-live')) && (await rowNames(pg)).join(',') === 'sub,low,empty', 'sürücü kimliğiyle yeniden tarama çalışır');
ok(pg.errs.length === 0, 'Disk Usage: konsol/sayfa hatası yok ' + pg.errs.slice(0, 2).join(' | '));

// ---------- 3) iptal (yavaş tarama) ----------
pickFolder = busyDir; await pg.click('#dk-choose'); await pg.waitForFunction(() => { const s = document.querySelector('#dk-target'); return s.value.startsWith('folder:') && s.options[s.selectedIndex].textContent.includes('kovan-disk-busy-'); });
await pg.click('#dk-scan'); await waitState(pg, 'running'); await pg.waitForSelector('#dk-cancel:not([hidden])');
ok(await pg.evaluate(() => !document.querySelector('#dk-prog').hidden && /Taranıyor…/.test(document.querySelector('#dk-live').textContent)), 'tarama sürerken ilerleme çubuğu ve canlı sayaç görünür');
await pg.evaluate(() => document.querySelector('#dk-cancel').click()); await waitState(pg, ['cancelled', 'done']);
const endState = await state(pg); await pg.waitForTimeout(120);
ok(endState === 'cancelled' && /iptal edildi/.test(await pg.textContent('#dk-live')) && /kısmi sonuç/.test(await pg.textContent('#dk-c-time')), 'İptal et: tarama durur, kısmi sonuç açıkça belirtilir (' + endState + ')');
ok(pg.errs.length === 0, 'iptal: hata yok ' + pg.errs.slice(0, 2).join(' | '));
await pg.close();

// ---------- 4) İngilizce ----------
pickFolder = base;
const ctxEn = await b.newContext({ viewport: { width: 1366, height: 900 }, reducedMotion: 'reduce' }); await ctxEn.addInitScript(() => { try { localStorage.setItem('kovan.lang', 'en'); } catch (e) {} });
pg = await wire(await ctxEn.newPage());
await pg.goto(URL + '#/diskusage'); await pg.waitForSelector('#dk-target option', { state: 'attached' }); await pg.click('#dk-choose'); await pg.waitForSelector('#dk-target option[value^="folder:"]', { state: 'attached' }); await pg.click('#dk-scan'); await waitState(pg, 'done'); await pg.waitForTimeout(150);
const en = await pg.evaluate(() => ({ cards: [...document.querySelectorAll('#dk-cards .sm-card span')].map((s) => s.textContent).join('|'), tabs: [...document.querySelectorAll('#dk-tabs button')].map((x) => x.textContent).join('|'), btns: ['dk-choose', 'dk-scan', 'dk-reveal', 'dk-exp'].map((i) => document.getElementById(i).textContent).join('|'), live: document.querySelector('#dk-live').textContent, toggle: document.querySelector('#dk-stage button.sm-tg').getAttribute('aria-label'), ph: document.querySelector('#dk-q').placeholder }));
ok(en.cards === 'Scanned size|File|Folder|Unreadable|Duration' && en.tabs === 'Folders|Largest files|Extensions' && en.btns === 'Choose folder…|Scan|Show in folder|Export CSV', 'EN: kartlar, sekmeler ve düğmeler İngilizce (' + en.cards + ' / ' + en.tabs + ')');
ok(/Scan complete/.test(en.live) && /Expand folder sub/.test(en.toggle) && /Search folder names/.test(en.ph), 'EN: durum satırı, genişlet etiketi ve arama yer tutucusu');
await pg.locator('#dk-stage tbody tr').first().click({ button: 'right' }); await pg.waitForSelector('.sm-menu.dk-menu');
const enMenu = await pg.evaluate(() => [...document.querySelectorAll('.sm-menu.dk-menu button')].map((b) => b.textContent).join('|'));
ok(enMenu === 'Show in folder|Move to Recycle Bin|Delete permanently', 'EN: sağ tık menüsü İngilizce (' + enMenu + ')');
await pg.keyboard.press('Escape');
const leftEn = await visibleTr(pg, '#app-diskusage'); ok(leftEn.length === 0, 'EN: görünür arayüzde Türkçe karakter kalmadı ' + leftEn.join(' | '));
ok(pg.errs.length === 0, 'EN: konsol hatası yok ' + pg.errs.slice(0, 2).join(' | '));
await pg.close(); await ctxEn.close();

// ---------- 5) telefon (390px) ----------
pg = await page({ width: 390, height: 800 }); await pg.goto(URL + '#/diskusage'); await pg.waitForSelector('#dk-target option', { state: 'attached' }); await pg.click('#dk-choose'); await pg.waitForSelector('#dk-target option[value^="folder:"]', { state: 'attached' }); await pg.click('#dk-scan'); await waitState(pg, 'done'); await pg.waitForTimeout(150);
ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '390px: sayfa yatay taşmıyor (tablo kendi içinde kayar)');
ok(await pg.evaluate(() => { const w = document.querySelector('#dk-stage .sm-wrap'); return getComputedStyle(w).overflowX === 'auto' && w.getBoundingClientRect().right <= innerWidth + 1 && w.getBoundingClientRect().left >= 0; }), '390px: tablo .sm-wrap içinde kalır (gerekirse içeride yatay kayar)');
ok(await pg.evaluate(() => document.querySelectorAll('#dk-cards .sm-card').length === 5 && document.querySelector('#dk-target').getBoundingClientRect().right <= innerWidth + 1), '390px: kartlar ve hedef seçici ekrana sığıyor');
ok(pg.errs.length === 0, '390px: hata yok ' + pg.errs.slice(0, 2).join(' | '));
await pg.close();

// ---------- 6) sağ tıkla silme (Geri Dönüşüm Kutusu’na taşı / Kalıcı olarak sil) ----------
pickFolder = delDir;
pg = await page(); await pg.goto(URL + '#/diskusage'); await pg.waitForSelector('#dk-target option', { state: 'attached' });
await pg.click('#dk-choose'); await pg.waitForSelector('#dk-target option[value^="folder:"]', { state: 'attached' }); await pg.click('#dk-scan'); await waitState(pg, 'done'); await pg.waitForTimeout(150);
ok((await rowNames(pg)).join(',') === 'purge,trashme,keep', 'silme testi: klasörler boyuta göre (purge, trashme, keep)');
ok(/Silmek için klasöre veya dosyaya sağ tıkla/.test(await pg.textContent('#dk-hint')), 'ipucu: sağ tıkla silme yönlendirmesi görünür');

await pg.locator('#dk-stage tbody tr', { hasText: 'trashme' }).click({ button: 'right' }); await pg.waitForSelector('.sm-menu.dk-menu');
const menu = await pg.evaluate(() => [...document.querySelectorAll('.sm-menu.dk-menu button')].map((b) => ({ t: b.textContent, d: b.classList.contains('danger') })));
ok(menu.length === 3 && menu[0].t === 'Klasörde göster' && menu[1].t === 'Geri Dönüşüm Kutusu’na taşı' && menu[2].t === 'Kalıcı olarak sil' && menu[2].d === true, 'sağ tık menüsü: Klasörde göster / Geri Dönüşüm Kutusu’na taşı / Kalıcı olarak sil');
await pg.keyboard.press('Escape'); ok(await pg.evaluate(() => !document.querySelector('.sm-menu.dk-menu')), 'Escape menüyü kapatır');

// Geri Dönüşüm Kutusu'na taşı → onay → otomatik yeniden tarama
await pg.locator('#dk-stage tbody tr', { hasText: 'trashme' }).click({ button: 'right' }); await pg.waitForSelector('.sm-menu.dk-menu');
const nAsk0 = confirmLog.length; const prev0 = await pg.evaluate(() => document.querySelector('#app-diskusage').__dk.jobId);
await pg.locator('.dk-menu button', { hasText: 'Geri Dönüşüm Kutusu' }).click();
await pg.waitForFunction((b) => { const d = document.querySelector('#app-diskusage').__dk; return d.jobId !== b && d.state === 'done'; }, prev0); await pg.waitForTimeout(150);
ok(confirmLog.length === nAsk0 + 1 && /Geri Dönüşüm Kutusu/.test(confirmLog[confirmLog.length - 1].title) && confirmLog[confirmLog.length - 1].danger !== true && trashLog[trashLog.length - 1] === path.join(delDir, 'trashme') && !fs.existsSync(path.join(delDir, 'trashme')), 'Geri Dönüşüm Kutusu’na taşı: onay istenir, host taşır, klasör gider');
ok((await rowNames(pg)).join(',') === 'purge,keep' && /Tarama tamamlandı/.test(await pg.textContent('#dk-live')) && await pg.textContent('#dk-c-files b') === '4' && await pg.textContent('#dk-c-dirs b') === '3', 'silme sonrası otomatik yeniden tarama: satır ve sayaçlar güncellenir (' + (await rowNames(pg)).join(', ') + ')');

// Kalıcı olarak sil → tehlike onayı
await pg.locator('#dk-stage tbody tr', { hasText: 'purge' }).click({ button: 'right' }); await pg.waitForSelector('.sm-menu.dk-menu');
const prev1 = await pg.evaluate(() => document.querySelector('#app-diskusage').__dk.jobId);
await pg.locator('.dk-menu button', { hasText: 'Kalıcı olarak sil' }).click();
await pg.waitForFunction((b) => { const d = document.querySelector('#app-diskusage').__dk; return d.jobId !== b && d.state === 'done'; }, prev1); await pg.waitForTimeout(150);
const q1 = confirmLog[confirmLog.length - 1];
ok(q1.danger === true && /kalıcı olarak silinsin mi/i.test(q1.title) && q1.message.includes(path.join(delDir, 'purge')) && /2\.0 KB/.test(q1.message) && /geri alınamaz/.test(q1.message), 'Kalıcı olarak sil: tehlike onayı (yol, boyut, geri alınamaz uyarısı)');
ok(!fs.existsSync(path.join(delDir, 'purge')) && (await rowNames(pg)).join(',') === 'keep' && await pg.textContent('#dk-c-files b') === '3' && await pg.textContent('#dk-c-dirs b') === '1', 'kalıcı silme: klasör içiyle gider, ağaç ve sayaçlar yenilenir');

// Onayı reddet → hiçbir şey silinmez
confirmAnswer = false; await pg.locator('#dk-stage tbody tr', { hasText: 'keep' }).click({ button: 'right' }); await pg.waitForSelector('.sm-menu.dk-menu');
const nAsk2 = confirmLog.length;
await pg.locator('.dk-menu button', { hasText: 'Kalıcı olarak sil' }).click(); await pg.waitForTimeout(300);
ok(confirmLog.length === nAsk2 + 1 && fs.existsSync(path.join(delDir, 'keep', 'k.txt')) && (await rowNames(pg)).join(',') === 'keep' && await state(pg) === 'done' && !(await pg.evaluate(() => document.querySelector('#dk-live').classList.contains('warn'))), 'onay reddedilince silinmez, ağaç değişmez');
confirmAnswer = true;

// En büyük dosyalar sekmesinde dosyayı sil
await pg.click('#dk-tabs button[data-v="files"]'); await pg.waitForFunction(() => document.querySelector('#dk-stage tbody tr')?.textContent.includes('big.bin'));
await pg.locator('#dk-stage tbody tr', { hasText: 'big.bin' }).click({ button: 'right' }); await pg.waitForSelector('.sm-menu.dk-menu');
const menuF = await pg.evaluate(() => [...document.querySelectorAll('.sm-menu.dk-menu button')].map((b) => b.textContent).join('|'));
ok(menuF === 'Klasörde göster|Geri Dönüşüm Kutusu’na taşı|Kalıcı olarak sil', 'En büyük dosyalar satırında da sağ tık menüsü');
const prev2 = await pg.evaluate(() => document.querySelector('#app-diskusage').__dk.jobId);
await pg.locator('.dk-menu button', { hasText: 'Kalıcı olarak sil' }).click();
await pg.waitForFunction((b) => { const d = document.querySelector('#app-diskusage').__dk; return d.jobId !== b && d.state === 'done'; }, prev2); await pg.waitForTimeout(150);
ok(!fs.existsSync(path.join(delDir, 'big.bin')) && /1 MiB’den büyük dosya yok/.test(await pg.textContent('#dk-stage')), 'dosya kalıcı silinir; yeniden taramada büyük dosya kalmaz');

// klavye: Shift+F10 odaklı satırın menüsünü açar
await pg.click('#dk-tabs button[data-v="tree"]'); await pg.waitForFunction(() => document.querySelectorAll('#dk-stage tbody tr').length === 1);
await pg.focus('#dk-stage tbody tr'); await pg.keyboard.press('Shift+F10'); await pg.waitForSelector('.sm-menu.dk-menu');
ok(await pg.evaluate(() => [...document.querySelectorAll('.sm-menu.dk-menu button')].length === 3), 'klavye: Shift+F10 odaklı satırın menüsünü açar'); await pg.keyboard.press('Escape');
ok(pg.errs.length === 0, 'sağ tıkla silme: konsol/sayfa hatası yok ' + pg.errs.slice(0, 2).join(' | '));
await pg.close();

await b.close(); fs.rmSync(base, { recursive: true, force: true }); fs.rmSync(busyDir, { recursive: true, force: true }); fs.rmSync(delDir, { recursive: true, force: true });
console.log(bad ? '\n' + bad + ' HATA' : '\nTÜMÜ GEÇTİ'); process.exit(bad ? 1 : 0);
