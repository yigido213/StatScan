// Kovan hesabı (Playwright): kenar çubuğu rozeti (adın ilk harfi), hesap oluşturma, giriş, çıkış, hesap değiştirme, ad değiştirme, kaldırma,
// hesaba bağlı tercihler (tema, palet, ölçek, animasyonlar, dil, sıfırlama; hesaplar arası ayrılık, çıkışta misafir tercihlerine dönüş),
// kalıcılık, EN, dar ekran, sahte host köprüsü.
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const URL = new globalThis.URL('../../app/StatScan.html', import.meta.url).href;
const b = await chromium.launch({ args: ['--no-sandbox'] });
async function page(opts, vp, init) {
  const ctx = await b.newContext(Object.assign({ viewport: vp || { width: 1280, height: 900 }, reducedMotion: 'reduce' }, opts || {}));
  const pg = await ctx.newPage(); pg.errs = [];
  pg.on('pageerror', (e) => pg.errs.push(e.message)); pg.on('console', (m) => m.type() === 'error' && pg.errs.push(m.text()));
  if (init) await pg.addInitScript(init);
  await pg.goto(URL + '#/home'); await pg.waitForTimeout(350);
  return pg;
}
const nav = async (pg, fn) => { await Promise.all([pg.waitForNavigation({ timeout: 20000 }), fn()]); await pg.waitForTimeout(500); };
const chip = (pg) => pg.evaluate(() => ({ name: document.querySelector('#side-acc-name').textContent, mail: document.querySelector('#side-acc-mail').textContent, av: document.querySelector('#side-acc-av').textContent, empty: document.querySelector('#side-acc-av').hasAttribute('data-empty'), cls: document.querySelector('#side-account').classList.contains('on') }));
const dlgOpen = (pg) => pg.evaluate(() => { const d = document.querySelector('#account-dlg'); return !!(d && (d.open || d.hasAttribute('open'))); });
const bodyTxt = (pg) => pg.textContent('#acc-body');
const errTxt = (pg) => pg.evaluate(() => { const e = document.querySelector('#account-dlg .acc-err'); return e && !e.hidden ? e.textContent : ''; });
const typed = (pg) => pg.textContent('#tw .typed');
const view = (pg) => pg.evaluate(() => ({ theme: document.documentElement.dataset.theme || '', palette: document.documentElement.dataset.palette || '', fx: document.documentElement.dataset.fx || '', scale: window.KovanScale ? window.KovanScale.get() : 0, lang: document.documentElement.lang }));
async function signup(pg, name, email, pw, pw2) {
  await pg.fill('#acc-name', name); await pg.fill('#acc-email', email); await pg.fill('#acc-pw', pw); await pg.fill('#acc-pw2', pw2 == null ? pw : pw2);
  await pg.click('#acc-submit'); await pg.waitForTimeout(450);
}
const accountPrefs = (pg, email) => pg.evaluate((em) => { const a = JSON.parse(localStorage.getItem('kovan.hesaplar') || '[]').find((x) => x.email === em); return a ? a.prefs || {} : null; }, email);
async function loginExisting(pg, pw) { if (!(await dlgOpen(pg))) { await pg.click('#side-account'); await pg.waitForTimeout(150); } await pg.click('#account-dlg .acc-item'); await pg.waitForTimeout(120); await pg.fill('#acc-pw', pw); await nav(pg, () => pg.click('#acc-submit')); }

// ---------- 1) Tarayıcı (localStorage) temel akış ----------
const pg = await page();
let c = await chip(pg);
ok(c.empty && c.name === 'Giriş yap' && c.mail === 'Kovan hesabı' && !c.cls, 'başlangıç: kenar çubuğunda "Giriş yap" rozeti');
ok(await pg.evaluate(() => !!document.querySelector('#side-account') && document.querySelector('#side-account-wrap').closest('.side') !== null), 'hesap rozeti kenar çubuğunun içinde');
await pg.click('#side-account'); await pg.waitForTimeout(150);
ok(await dlgOpen(pg) && /Kovan’da oturum açın/.test(await bodyTxt(pg)) && /E-posta/.test(await bodyTxt(pg)) && /Parola/.test(await bodyTxt(pg)), 'rozet tıklanınca oturum açma penceresi açılır');
await pg.click('#account-dlg .acc-link'); await pg.waitForTimeout(100);
ok(/Kovan hesabı oluştur/.test(await bodyTxt(pg)) && !!(await pg.$('#acc-name')) && !!(await pg.$('#acc-pw2')), 'Hesap oluştur: ad, e-posta, parola, parola tekrarı alanları');
await pg.click('#acc-submit'); await pg.waitForTimeout(100); ok((await errTxt(pg)) === 'Adını gir.', 'boş ad reddedilir: ' + (await errTxt(pg)));
await pg.fill('#acc-name', 'Zeynep'); await pg.fill('#acc-email', 'abc'); await pg.fill('#acc-pw', 'gizli123'); await pg.fill('#acc-pw2', 'gizli123'); await pg.click('#acc-submit'); await pg.waitForTimeout(100);
ok((await errTxt(pg)) === 'Geçerli bir e-posta adresi gir.', 'geçersiz e-posta reddedilir');
await pg.fill('#acc-email', 'zeynep@gmail.com'); await pg.fill('#acc-pw', '123'); await pg.fill('#acc-pw2', '123'); await pg.click('#acc-submit'); await pg.waitForTimeout(100);
ok(/Parola en az 6 karakter/.test(await errTxt(pg)), 'kısa parola reddedilir');
await pg.fill('#acc-pw', 'gizli123'); await pg.fill('#acc-pw2', 'farkli99'); await pg.click('#acc-submit'); await pg.waitForTimeout(100);
ok((await errTxt(pg)) === 'Parolalar eşleşmiyor.', 'parola tekrarı uyuşmazsa reddedilir');
await pg.click('#account-dlg .acc-pw button'); ok(await pg.evaluate(() => document.querySelector('#acc-pw').type === 'text' && document.querySelector('#acc-pw').value === 'gizli123'), 'Göster parolayı açığa çevirir, girileni silmez');
await pg.click('#account-dlg .acc-pw button'); ok(await pg.evaluate(() => document.querySelector('#acc-pw').type === 'password'), 'Gizle tekrar maskeler');
await pg.fill('#acc-pw2', 'gizli123'); await pg.click('#acc-submit'); await pg.waitForTimeout(450);
ok(!(await dlgOpen(pg)), 'kayıt başarılı: pencere kapanır');
c = await chip(pg);
ok(c.av === 'Z' && c.name === 'Zeynep' && c.mail === 'zeynep@gmail.com' && c.cls && !c.empty, 'rozet adın ilk harfini (Z) ve hesabı gösterir');
ok((await typed(pg)) === 'Zeynep.' && (await pg.getAttribute('#home-title', 'aria-label')) === 'Hoş geldin, Zeynep.', 'Home karşılaması hesap adına döner');
const stored = await pg.evaluate(() => ({ a: JSON.parse(localStorage.getItem('kovan.hesaplar') || '[]'), aktif: localStorage.getItem('kovan.hesap.aktif'), raw: localStorage.getItem('kovan.hesaplar') || '', guest: localStorage.getItem('kovan.hesap.yerel') }));
ok(stored.a.length === 1 && stored.a[0].name === 'Zeynep' && stored.a[0].email === 'zeynep@gmail.com' && stored.a[0].hash.length === 64 && stored.a[0].salt.length > 10 && !stored.raw.includes('gizli123'), 'tarayıcı deposu: PBKDF2 özeti + tuz, parola düz metin yok');
ok(stored.guest !== null && stored.aktif === stored.a[0].id, 'misafir tercih anlık görüntüsü alınır, oturum saklanır');
await pg.reload(); await pg.waitForTimeout(450);
c = await chip(pg); ok(c.av === 'Z' && c.name === 'Zeynep' && (await typed(pg)) === 'Zeynep.', 'yeniden yüklemede oturum ve rozet korunur');
await pg.click('#side-account'); await pg.waitForTimeout(150);
let t = await bodyTxt(pg); ok(await dlgOpen(pg) && /Zeynep/.test(t) && /zeynep@gmail.com/.test(t) && /Bu bilgisayarda oturum açık/.test(t) && !!(await pg.$('#acc-add')) && !!(await pg.$('#acc-logout')) && !!(await pg.$('#acc-remove')), 'profil: avatar, ad, e-posta, hesap ekle / çıkış / kaldır');
ok(!/Hesaplar yalnızca bu bilgisayarda/.test(t), 'profilden bilgi notu kaldırılmış');
ok(await pg.evaluate(() => document.querySelector('#acc-body .acc-profile-head .acc-av').textContent === 'Z'), 'profilde büyük avatar ilk harfi gösterir');
await pg.keyboard.press('Escape'); await pg.waitForTimeout(120); ok(!(await dlgOpen(pg)), 'Escape hesap penceresini kapatır');
await pg.click('#name-edit'); await pg.fill('#name-in', 'ırmak'); await pg.click('#name-slot button[type=submit]'); await pg.waitForTimeout(350);
c = await chip(pg); ok(c.av === 'I' && c.name === 'ırmak' && (await typed(pg)) === 'ırmak.', 'ad değiştirince hesap adı ve ilk harf güncellenir (ırmak → I)');
// çıkış → sayfa yenilenir, oturum kapanır
await pg.click('#side-account'); await pg.waitForTimeout(120); await nav(pg, () => pg.click('#acc-logout'));
c = await chip(pg); ok(!c.cls && c.name === 'Giriş yap' && c.empty && (await typed(pg)) === 'Yiğit.' && !(await dlgOpen(pg)), 'çıkış: rozet "Giriş yap"a döner, karşılama yerel ada döner');
await pg.click('#side-account'); await pg.waitForTimeout(150);
t = await bodyTxt(pg); ok(await dlgOpen(pg) && /Hesap seçin/.test(t) && /ırmak/.test(t) && /Başka bir hesap kullan/.test(t), 'çıkış sonrası hesap seçme listesi görünür');
await pg.click('#account-dlg .acc-item'); await pg.waitForTimeout(120);
ok(/ırmak/.test(await bodyTxt(pg)) && !!(await pg.$('#acc-pw')) && !(await pg.$('#acc-email')), 'hesap seçilince yalnız parola sorulur');
await pg.fill('#acc-pw', 'yanlisparola'); await pg.click('#acc-submit'); await pg.waitForTimeout(300);
ok((await errTxt(pg)) === 'E-posta veya parola hatalı.' && await dlgOpen(pg), 'yanlış parola reddedilir, pencere açık kalır');
await pg.fill('#acc-pw', 'gizli123'); await nav(pg, () => pg.click('#acc-submit'));
c = await chip(pg); ok(c.av === 'I' && c.name === 'ırmak' && !(await dlgOpen(pg)) && (await typed(pg)) === 'ırmak.', 'doğru parola ile giriş (sayfa yenilenir, rozet I)');
// ikinci hesap ekle
await pg.click('#side-account'); await pg.waitForTimeout(150); await pg.click('#acc-add'); await pg.waitForTimeout(100);
ok(/Kovan hesabı oluştur/.test(await bodyTxt(pg)), 'Hesap ekle → kayıt formu');
await signup(pg, 'Deniz', 'deniz@example.com', 'denizparola');
c = await chip(pg); ok(c.av === 'D' && c.name === 'Deniz' && (await typed(pg)) === 'Deniz.', 'ikinci hesap eklenir ve oturum ona geçer');
await pg.click('#side-account'); await pg.waitForTimeout(150); t = await bodyTxt(pg);
ok(/Bu bilgisayardaki diğer hesaplar/.test(t) && /ırmak/.test(t) && /Deniz/.test(t), 'profilde diğer hesaplar listelenir');
await nav(pg, () => pg.click('#account-dlg .acc-item'));
c = await chip(pg); ok(c.av === 'I' && c.name === 'ırmak' && (await typed(pg)) === 'ırmak.' && !(await dlgOpen(pg)), 'diğer hesaba geçince rozet ve karşılama güncellenir');
await pg.click('#side-account'); await pg.waitForTimeout(150); await pg.click('#acc-remove'); await pg.waitForTimeout(120);
ok(/silinecek/.test(await bodyTxt(pg)) && /ırmak/.test(await bodyTxt(pg)), 'Hesabı kaldır onay ister');
await pg.fill('#acc-pw', 'yanlis'); await pg.click('#acc-remove-ok'); await pg.waitForTimeout(300); ok((await errTxt(pg)) === 'Parola hatalı.' && await dlgOpen(pg), 'kaldırmada yanlış parola reddedilir');
await pg.fill('#acc-pw', 'gizli123'); await nav(pg, () => pg.click('#acc-remove-ok'));
c = await chip(pg); ok(!c.cls && c.name === 'Giriş yap' && (await typed(pg)) === 'Yiğit.' && !(await dlgOpen(pg)), 'hesap kaldırıldı, oturum kapandı');
await pg.click('#side-account'); await pg.waitForTimeout(150); t = await bodyTxt(pg); ok(/Hesap seçin/.test(t) && /Deniz/.test(t) && !/ırmak/.test(t), 'kalan hesap listede, silinen yok');
await loginExisting(pg, 'denizparola'); c = await chip(pg); ok(c.av === 'D' && c.name === 'Deniz', 'Deniz ile giriş yapıldı');
ok((await pg.evaluate(() => window.KovanAccount.state().accounts.length)) === 1 && !pg.errs.length, 'KovanAccount.state: tek hesap; konsol/sayfa hatası yok ' + pg.errs.slice(0, 2).join(' | '));
await pg.close();

// ---------- 2) Hesaba bağlı tercihler ----------
const pp = await page();
await pp.click('#side-account'); await pp.waitForTimeout(150); await pp.click('#account-dlg .acc-link'); await pp.waitForTimeout(100);
await signup(pp, 'Deniz', 'deniz@example.com', 'denizparola');
ok(JSON.stringify(await accountPrefs(pp, 'deniz@example.com')) === '{}', 'tercih: yeni hesap boş tercihlerle başlar (misafir varsayılanları)');
// oturum açıkken tercihleri değiştir: tema, palet, ölçek, animasyonlar
await pp.click('#side-theme'); await pp.waitForTimeout(60);
await pp.click('#side-settings'); await pp.waitForTimeout(150); await pp.selectOption('#st-palette', 'ocean'); await pp.selectOption('#st-scale', '125'); await pp.click('#st-fx'); await pp.keyboard.press('Escape'); await pp.waitForTimeout(900);
let v = await view(pp); ok(v.theme === 'light' && v.palette === 'ocean' && v.scale === 125 && v.fx === 'off', 'tercih: oturum açıkken değişiklikler uygulanır (' + JSON.stringify(v) + ')');
let ap = await accountPrefs(pp, 'deniz@example.com'); ok(ap.theme === 'light' && ap.palette === 'ocean' && ap.scale === '125' && ap.fx === '0', 'tercih: değişiklikler hesaba yazılır (' + JSON.stringify(ap) + ')');
await nav(pp, async () => { await pp.click('#side-account'); await pp.waitForTimeout(150); await pp.click('#acc-logout'); });
v = await view(pp); ok(v.theme !== 'light' && (v.palette === '' || v.palette === 'veyra') && v.scale === 100 && v.fx === '' && !(await chip(pp)).cls, 'tercih: çıkışta misafir tercihleri geri gelir (' + JSON.stringify(v) + ')');
ok(await pp.evaluate(() => localStorage.getItem('kovan.hesap.yerel') === null), 'tercih: çıkışta misafir anlık görüntüsü temizlenir');
await loginExisting(pp, 'denizparola');
v = await view(pp); c = await chip(pp); ok(v.theme === 'light' && v.palette === 'ocean' && v.scale === 125 && v.fx === 'off' && c.av === 'D', 'tercih: girişte hesabın tercihleri geri yüklenir (' + JSON.stringify(v) + ')');
// oturum açıkken ikinci hesap ekle → mevcut tercihlerle başlar
await pp.click('#side-account'); await pp.waitForTimeout(150); await pp.click('#acc-add'); await pp.waitForTimeout(100);
await signup(pp, 'Ece', 'ece@example.com', 'eceparola');
c = await chip(pp); ap = await accountPrefs(pp, 'ece@example.com');
ok(c.av === 'E' && ap.theme === 'light' && ap.palette === 'ocean' && ap.scale === '125' && ap.fx === '0', 'tercih: oturum açıkken eklenen hesap mevcut tercihleri devralır');
// Ece'nin temasını değiştir → yalnız Ece etkilenir
await pp.click('#side-theme'); await pp.waitForTimeout(900);
ap = await accountPrefs(pp, 'ece@example.com'); let dp = await accountPrefs(pp, 'deniz@example.com');
ok(ap.theme === 'dark' && dp.theme === 'light', 'tercih: değişiklik yalnız etkin hesaba yazılır (Ece dark, Deniz light)');
// Deniz'e geç → onun tercihleri gelir
await pp.click('#side-account'); await pp.waitForTimeout(150); await nav(pp, () => pp.click('#account-dlg .acc-item'));
v = await view(pp); c = await chip(pp); ok(c.av === 'D' && v.theme === 'light' && v.palette === 'ocean' && v.scale === 125 && v.fx === 'off', 'tercih: hesap değiştirince hedef hesabın tercihleri uygulanır');
ap = await accountPrefs(pp, 'ece@example.com'); dp = await accountPrefs(pp, 'deniz@example.com'); ok(ap.theme === 'dark' && dp.theme === 'light' && ap.palette === 'ocean' && dp.palette === 'ocean', 'tercih: hesapların tercihleri ayrı kalır');
// Ece'ye geri dön
await pp.click('#side-account'); await pp.waitForTimeout(150); await nav(pp, () => pp.click('#account-dlg .acc-item'));
v = await view(pp); c = await chip(pp); ok(c.av === 'E' && v.theme !== 'light' && v.palette === 'ocean' && v.scale === 125 && v.fx === 'off', 'tercih: Ece\'ye dönünce koyu tema + miras kalan diğer tercihler');
// dil tercihi (EN) hesaba yazılır, çıkışta misafir TR'ye döner
await pp.click('#side-settings'); await pp.waitForTimeout(150); await nav(pp, () => pp.selectOption('#st-lang', 'en'));
await pp.keyboard.press('Escape'); await pp.waitForTimeout(150);
ok((await pp.evaluate(() => document.documentElement.lang)) === 'en' && (await chip(pp)).av === 'E', 'tercih: dil EN seçilince sayfa yenilenir, oturum ve rozet korunur');
await pp.waitForTimeout(700); ap = await accountPrefs(pp, 'ece@example.com'); ok(ap.lang === 'en', 'tercih: dil tercihi (en) hesaba yazılır (' + JSON.stringify(ap) + ')');
await nav(pp, async () => { await pp.click('#side-account'); await pp.waitForTimeout(150); await pp.click('#acc-logout'); });
ok((await pp.evaluate(() => document.documentElement.lang)) === 'tr' && !(await chip(pp)).cls, 'tercih: çıkışta dil misafir tercihine (TR) döner');
await pp.click('#side-account'); await pp.waitForTimeout(150); await pp.click('#account-dlg .acc-item'); await pp.waitForTimeout(120); await pp.fill('#acc-pw', 'denizparola'); await nav(pp, () => pp.click('#acc-submit'));
v = await view(pp); ok(v.lang === 'tr' && v.theme === 'light' && v.palette === 'ocean' && v.scale === 125 && v.fx === 'off', 'tercih: Deniz\'in tercihleri (TR) geri geldi');
// tercihleri sıfırla (oturum açıkken) → hesaptaki tercihler de temizlenir
await pp.click('#side-settings'); await pp.waitForTimeout(150); await pp.click('#st-reset'); await pp.waitForTimeout(100); await nav(pp, () => pp.click('#st-reset'));
v = await view(pp); c = await chip(pp); ok(v.theme !== 'light' && (v.palette === '' || v.palette === 'veyra') && v.scale === 100 && v.fx === '' && c.av === 'D' && c.name === 'Deniz', 'tercih: sıfırlama varsayılanlara döner, oturum açık kalır (' + JSON.stringify(v) + ')');
await pp.waitForTimeout(300); ap = await accountPrefs(pp, 'deniz@example.com'); ok(JSON.stringify(ap) === '{}', 'tercih: sıfırlama hesaptaki tercihleri de temizler (' + JSON.stringify(ap) + ')');
ok(!pp.errs.length, 'tercih: konsol/sayfa hatası yok ' + pp.errs.slice(0, 2).join(' | '));
await pp.close();

// ---------- 3) EN (misafir) + kayıtlı hesap profili İngilizce ----------
const ep = await page();
await ep.click('#side-settings'); await ep.waitForTimeout(150); await nav(ep, () => ep.selectOption('#st-lang', 'en')); await ep.keyboard.press('Escape'); await ep.waitForTimeout(150);
c = await chip(ep); let lab = await ep.getAttribute('#side-account', 'aria-label'); ok(c.name === 'Sign in' && c.mail === 'Kovan account' && lab === 'Sign in', 'EN: rozet "Sign in" (' + c.name + ' / ' + lab + ')');
await ep.click('#side-account'); await ep.waitForTimeout(150); t = await bodyTxt(ep);
ok(/Sign in to Kovan/.test(t) && /Email/.test(t) && /Password/.test(t) && /Don’t have a Kovan account\?/.test(t) && /Create account/.test(t) && !/[çğıöşüÇĞİÖŞÜ]/.test(t), 'EN: oturum açma formu İngilizce');
await ep.click('#account-dlg .acc-link'); await ep.waitForTimeout(120); t = await bodyTxt(ep);
ok(/Create a Kovan account/.test(t) && /Name/.test(t) && /Confirm password/.test(t) && /Already have an account\?/.test(t) && !/[çğıöşüÇĞİÖŞÜ]/.test(t), 'EN: kayıt formu İngilizce');
await signup(ep, 'Ada', 'ada@example.com', 'adaparola');
c = await chip(ep); lab = await ep.getAttribute('#side-account', 'aria-label'); ok(c.av === 'A' && c.name === 'Ada' && lab === 'Account: Ada · ada@example.com', 'EN: kayıt sonrası rozet İngilizce etiket (' + lab + ')');
await ep.click('#side-account'); await ep.waitForTimeout(150); t = await bodyTxt(ep);
ok(/Signed in on this device/.test(t) && /Add account/.test(t) && /Sign out/.test(t) && /Remove account/.test(t) && !/[çğıöşüÇĞİÖŞÜ]/.test(t.replace(/Ada|ada@example\.com/g, '')), 'EN: profil görünümü İngilizce');
await ep.click('#acc-remove'); await ep.waitForTimeout(120); t = await bodyTxt(ep); ok(/will be deleted from this device/.test(t) && /Enter your password to confirm/.test(t) && !/[çğıöşüÇĞİÖŞÜ]/.test(t.replace(/Ada|ada@example\.com/g, '')), 'EN: kaldırma onayı İngilizce');
await ep.keyboard.press('Escape'); await ep.waitForTimeout(100);
ok(!ep.errs.length, 'EN: konsol/sayfa hatası yok ' + ep.errs.slice(0, 2).join(' | ')); await ep.close();

// ---------- 4) Dar ekran (390 px): alt çubukta avatar, pencere ekrana sığar ----------
const mp = await page({ reducedMotion: 'reduce' }, { width: 390, height: 780 });
const box = await mp.evaluate(() => { const r = document.querySelector('#side-account').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight }; });
ok(box.x >= 0 && box.x + box.w <= box.vw && box.y >= box.vh - 90 && box.h > 30, '390px: hesap rozeti alt çubukta görünür (' + JSON.stringify(box) + ')');
await mp.click('#side-account'); await mp.waitForTimeout(150);
const fit = await mp.evaluate(() => { const d = document.querySelector('#account-dlg'), r = d.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, vw: innerWidth, vh: innerHeight, sw: d.scrollWidth, cw: d.clientWidth }; });
ok(fit.l >= 0 && fit.r <= fit.vw && fit.t >= 0 && fit.b <= fit.vh && fit.sw <= fit.cw + 1, '390px: hesap penceresi ekrana sığar, yatay taşma yok (' + JSON.stringify(fit) + ')');
ok(!mp.errs.length, '390px: hata yok'); await mp.close();

// ---------- 5) Masaüstü host köprüsü (sahte statscanHost.hesap*): tercihler host'a gider, localStorage'a hesap yazılmaz ----------
const fp = await page({}, null, () => {
  const SKEY = 'fakehost';
  const load = () => { try { return JSON.parse(sessionStorage.getItem(SKEY) || 'null'); } catch (e) { return null; } };
  let db = load();
  if (!db) { db = { calls: [], accs: [{ id: 'abc123', name: 'Yiğit', email: 'yigit@gmail.com', initial: 'Y', pass: 'hostparola', prefs: { theme: 'light', palette: 'ocean' } }], active: null }; }
  const save = () => { try { sessionStorage.setItem(SKEY, JSON.stringify(db)); } catch (e) { /* yoksay */ } };
  const pub = (a) => ({ id: a.id, name: a.name, email: a.email, initial: a.initial });
  const st = () => { const cur = db.accs.find((a) => a.id === db.active) || null; return { ok: true, activeId: cur ? cur.id : null, active: cur ? { ...pub(cur), prefs: { ...cur.prefs } } : null, accounts: db.accs.map(pub) }; };
  const log = (x) => { db.calls.push(x); save(); };
  window.statscanHost = {
    hesapState: async () => { log('state'); return st(); },
    hesapRegister: async (r) => { log('register:' + r.name + ':' + r.email); const a = { id: 'new1', name: r.name, email: r.email, initial: Array.from(r.name)[0].toLocaleUpperCase('tr-TR'), pass: r.password, prefs: {} }; db.accs.push(a); db.active = a.id; save(); return st(); },
    hesapLogin: async (r) => { log('login:' + r.email); const a = db.accs.find((x) => x.email === r.email); if (!a || a.pass !== r.password) return { error: 'bad' }; db.active = a.id; save(); return st(); },
    hesapLogout: async () => { log('logout'); db.active = null; save(); return st(); },
    hesapSwitch: async (id) => { log('switch:' + id); if (!db.accs.some((a) => a.id === id)) return { error: 'missing' }; db.active = id; save(); return st(); },
    hesapRename: async (n) => { log('rename:' + n); const cur = db.accs.find((a) => a.id === db.active); if (!cur) return { error: 'missing' }; cur.name = n; save(); return st(); },
    hesapRemove: async (r) => { log('remove:' + r.id); const i = db.accs.findIndex((a) => a.id === r.id); if (i < 0) return { error: 'missing' }; if (db.accs[i].pass !== r.password) return { error: 'bad' }; db.accs.splice(i, 1); if (db.active === r.id) db.active = null; save(); return st(); },
    hesapPrefsSet: async (p) => { log('prefs:' + JSON.stringify(p)); const cur = db.accs.find((a) => a.id === db.active); if (!cur) return { error: 'missing' }; const o = {}; for (const k of Object.keys(p)) if (typeof p[k] === 'string') o[k] = p[k]; cur.prefs = o; save(); return { ok: true, prefs: o }; }
  };
});
const callsOf = (page) => page.evaluate(() => { try { return JSON.parse(sessionStorage.getItem('fakehost') || '{}').calls || []; } catch (e) { return []; } });
ok((await chip(fp)).name === 'Giriş yap', 'host köprüsü: başlangıçta oturum kapalı');
await fp.click('#side-account'); await fp.waitForTimeout(150);
ok(/Hesap seçin/.test(await bodyTxt(fp)) && /Yiğit/.test(await bodyTxt(fp)), 'host köprüsü: hesap listesi host durumundan gelir');
await fp.click('#account-dlg .acc-link'); await fp.waitForTimeout(100); await fp.click('#account-dlg .acc-link'); await fp.waitForTimeout(100);
await signup(fp, 'Ece', 'ece@gmail.com', 'ecedeneme'); await fp.waitForTimeout(300);
c = await chip(fp); ok(c.av === 'E' && c.name === 'Ece' && c.mail === 'ece@gmail.com' && (await typed(fp)) === 'Ece.', 'host köprüsü: kayıt host üzerinden, rozet E');
let calls = await callsOf(fp);
ok(calls.includes('register:Ece:ece@gmail.com') && calls.includes('prefs:{}') && (await fp.evaluate(() => localStorage.getItem('kovan.hesaplar') === null && localStorage.getItem('kovan.hesap.aktif') === null)), 'host köprüsü: kayıt ve ilk tercihler host\'a gider, hesap localStorage\'a yazılmaz');
await fp.click('#side-theme'); await fp.waitForTimeout(900);
calls = await callsOf(fp); ok(calls.some((x) => x === 'prefs:{"theme":"light"}'), 'host köprüsü: tema değişikliği hesapPreferansları ile host\'a yazılır (' + calls.filter((x) => x.startsWith('prefs')).slice(-1)[0] + ')');
await nav(fp, async () => { await fp.click('#side-account'); await fp.waitForTimeout(150); await fp.click('#acc-logout'); });
c = await chip(fp); v = await view(fp); ok(!c.cls && c.name === 'Giriş yap' && v.theme !== 'light', 'host köprüsü: çıkışta misafir tercihleri geri gelir');
await fp.click('#side-account'); await fp.waitForTimeout(150);
ok(/Hesap seçin/.test(await bodyTxt(fp)) && /Ece/.test(await bodyTxt(fp)) && /Yiğit/.test(await bodyTxt(fp)), 'host köprüsü: çıkıştan sonra hesaplar listede');
await fp.click('#account-dlg .acc-item'); await fp.waitForTimeout(120); await fp.fill('#acc-pw', 'yanlis'); await fp.click('#acc-submit'); await fp.waitForTimeout(300);
ok((await errTxt(fp)) === 'E-posta veya parola hatalı.', 'host köprüsü: yanlış parola hatası arayüzde');
await fp.fill('#acc-pw', 'hostparola'); await nav(fp, () => fp.click('#acc-submit'));
c = await chip(fp); v = await view(fp); ok(c.av === 'Y' && c.name === 'Yiğit' && v.theme === 'light' && v.palette === 'ocean', 'host köprüsü: girişte hesabın tercihleri (açık tema + okyanus) uygulanır');
calls = await callsOf(fp); ok(calls.some((x) => x === 'login:yigit@gmail.com') && calls.includes('logout'), 'host köprüsü: login/logout çağrıları host\'a gider');
ok(!fp.errs.length, 'host köprüsü: hata yok ' + fp.errs.slice(0, 2).join(' | ')); await fp.close();

// ---------- 6) host zaten oturum açık dönerse açılışta uygulanır (tercih köprüsü olmayan eski host: çökmez) ----------
const gp = await page({}, null, () => {
  window.statscanHost = {
    hesapState: async () => ({ ok: true, activeId: 'x1', active: { id: 'x1', name: 'Ada', email: 'ada@gmail.com', initial: 'A' }, accounts: [{ id: 'x1', name: 'Ada', email: 'ada@gmail.com', initial: 'A' }] }),
    hesapLogout: async () => ({ ok: true, activeId: null, active: null, accounts: [{ id: 'x1', name: 'Ada', email: 'ada@gmail.com', initial: 'A' }] }),
    hesapRegister: async () => ({ error: 'operation' }), hesapLogin: async () => ({ error: 'bad' }), hesapSwitch: async () => ({ error: 'missing' }), hesapRename: async () => ({ error: 'operation' }), hesapRemove: async () => ({ error: 'operation' })
  };
});
c = await chip(gp); ok(c.av === 'A' && c.name === 'Ada' && (await typed(gp)) === 'Ada.', 'açılışta host oturumu: rozet A, karşılama Ada.');
ok(!gp.errs.length, 'açılışta host oturumu: hata yok'); await gp.close();

// ---------- 7) host oturumu açık + hesabın tercihleri var + bu bilgisayarda misafir anlık görüntüsü yok (ör. localStorage temizlenmiş): hesabın tercihleri uygulanır, döngüye girmez ----------
const gp2 = await page({}, null, () => {
  window.statscanHost = {
    hesapState: async () => ({ ok: true, activeId: 'x1', active: { id: 'x1', name: 'Ada', email: 'ada@gmail.com', initial: 'A', prefs: { theme: 'light', palette: 'forest' } }, accounts: [{ id: 'x1', name: 'Ada', email: 'ada@gmail.com', initial: 'A' }] }),
    hesapLogout: async () => ({ ok: true, activeId: null, active: null, accounts: [] }),
    hesapRegister: async () => ({ error: 'operation' }), hesapLogin: async () => ({ error: 'bad' }), hesapSwitch: async () => ({ error: 'missing' }), hesapRename: async () => ({ error: 'operation' }), hesapRemove: async () => ({ error: 'operation' }), hesapPrefsSet: async () => ({ ok: true })
  };
});
await gp2.waitForTimeout(900);
c = await chip(gp2); v = await view(gp2);
ok(c.av === 'A' && v.theme === 'light' && v.palette === 'forest' && (await gp2.evaluate(() => sessionStorage.getItem('kovan.prefs.done'))) === '1' && (await gp2.evaluate(() => localStorage.getItem('kovan.hesap.yerel') !== null)), 'açılışta hesap tercihleri kurulur (açık tema + orman) ve bir kez yenilenir (' + JSON.stringify(v) + ')');
ok(!gp2.errs.length, 'açılışta hesap tercihleri: hata yok ' + gp2.errs.slice(0, 2).join(' | ')); await gp2.close();

console.log(bad ? 'BAŞARISIZ ' + bad : 'TAMAM'); await b.close(); process.exit(bad ? 1 : 0);
