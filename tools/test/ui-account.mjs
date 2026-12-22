// Kovan hesabı (Playwright): kenar çubuğu rozeti (adın ilk harfi), hesap oluşturma, giriş, çıkış, hesap değiştirme, ad değiştirme, kaldırma, kalıcılık, EN, dar ekran, host köprüsü.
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
const chip = (pg) => pg.evaluate(() => ({ name: document.querySelector('#side-acc-name').textContent, mail: document.querySelector('#side-acc-mail').textContent, av: document.querySelector('#side-acc-av').textContent, empty: document.querySelector('#side-acc-av').hasAttribute('data-empty'), cls: document.querySelector('#side-account').classList.contains('on') }));
const dlgOpen = (pg) => pg.evaluate(() => { const d = document.querySelector('#account-dlg'); return !!(d && (d.open || d.hasAttribute('open'))); });
const bodyTxt = (pg) => pg.textContent('#acc-body');
const errTxt = (pg) => pg.evaluate(() => { const e = document.querySelector('#account-dlg .acc-err'); return e && !e.hidden ? e.textContent : ''; });
async function signup(pg, name, email, pw, pw2) {
  await pg.fill('#acc-name', name); await pg.fill('#acc-email', email); await pg.fill('#acc-pw', pw); await pg.fill('#acc-pw2', pw2 == null ? pw : pw2);
  await pg.click('#acc-submit'); await pg.waitForTimeout(250);
}

// ---------- 1) Tarayıcı (localStorage) akışı ----------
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
// göster/gizle parolayı silmez
await pg.click('#account-dlg .acc-pw button'); ok(await pg.evaluate(() => document.querySelector('#acc-pw').type === 'text' && document.querySelector('#acc-pw').value === 'gizli123'), 'Göster parolayı açığa çevirir, girileni silmez');
await pg.click('#account-dlg .acc-pw button'); ok(await pg.evaluate(() => document.querySelector('#acc-pw').type === 'password'), 'Gizle tekrar maskeler');
await pg.fill('#acc-pw2', 'gizli123'); await pg.click('#acc-submit'); await pg.waitForTimeout(350);
ok(!(await dlgOpen(pg)), 'kayıt başarılı: pencere kapanır');
c = await chip(pg);
ok(c.av === 'Z' && c.name === 'Zeynep' && c.mail === 'zeynep@gmail.com' && c.cls && !c.empty, 'rozet adın ilk harfini (Z) ve hesabı gösterir');
ok((await pg.textContent('#tw .typed')) === 'Zeynep.' && (await pg.getAttribute('#home-title', 'aria-label')) === 'Hoş geldin, Zeynep.', 'Home karşılaması hesap adına döner');
const stored = await pg.evaluate(() => ({ a: JSON.parse(localStorage.getItem('kovan.hesaplar') || '[]'), aktif: localStorage.getItem('kovan.hesap.aktif'), raw: localStorage.getItem('kovan.hesaplar') || '' }));
ok(stored.a.length === 1 && stored.a[0].name === 'Zeynep' && stored.a[0].email === 'zeynep@gmail.com' && stored.a[0].hash.length === 64 && stored.a[0].salt.length > 10 && !stored.raw.includes('gizli123'), 'tarayıcı deposu: PBKDF2 özeti + tuz, parola düz metin yok');
// yeniden yükleme: oturum kalır
await pg.reload(); await pg.waitForTimeout(450);
c = await chip(pg); ok(c.av === 'Z' && c.name === 'Zeynep' && (await pg.textContent('#tw .typed')) === 'Zeynep.', 'yeniden yüklemede oturum ve rozet korunur');
// profil görünümü
await pg.click('#side-account'); await pg.waitForTimeout(150);
let t = await bodyTxt(pg); ok(await dlgOpen(pg) && /Zeynep/.test(t) && /zeynep@gmail.com/.test(t) && /Bu bilgisayarda oturum açık/.test(t) && !!(await pg.$('#acc-add')) && !!(await pg.$('#acc-logout')) && !!(await pg.$('#acc-remove')), 'profil: avatar, ad, e-posta, hesap ekle / çıkış / kaldır');
ok(await pg.evaluate(() => document.querySelector('#acc-body .acc-profile-head .acc-av').textContent === 'Z'), 'profilde büyük avatar ilk harfi gösterir');
// Adı değiştir (Home) hesabın adını değiştirir
await pg.keyboard.press('Escape'); await pg.waitForTimeout(120); ok(!(await dlgOpen(pg)), 'Escape hesap penceresini kapatır');
await pg.click('#name-edit'); await pg.fill('#name-in', 'ırmak'); await pg.click('#name-slot button[type=submit]'); await pg.waitForTimeout(300);
c = await chip(pg); ok(c.av === 'I' && c.name === 'ırmak' && (await pg.textContent('#tw .typed')) === 'ırmak.', 'ad değiştirince hesap adı ve ilk harf güncellenir (ırmak → I)');
// çıkış
await pg.click('#side-account'); await pg.waitForTimeout(120); await pg.click('#acc-logout'); await pg.waitForTimeout(300);
c = await chip(pg); ok(!c.cls && c.name === 'Giriş yap' && c.empty && (await pg.textContent('#tw .typed')) === 'Yiğit.', 'çıkış: rozet "Giriş yap"a döner, karşılama yerel ada döner');
t = await bodyTxt(pg); ok(await dlgOpen(pg) && /Hesap seçin/.test(t) && /ırmak/.test(t) && /Başka bir hesap kullan/.test(t), 'çıkış sonrası hesap seçme listesi görünür');
// listeden hesap seç → yanlış/doğru parola
await pg.click('#account-dlg .acc-item'); await pg.waitForTimeout(120);
ok(/ırmak/.test(await bodyTxt(pg)) && !!(await pg.$('#acc-pw')) && !(await pg.$('#acc-email')), 'hesap seçilince yalnız parola sorulur');
await pg.fill('#acc-pw', 'yanlisparola'); await pg.click('#acc-submit'); await pg.waitForTimeout(250);
ok((await errTxt(pg)) === 'E-posta veya parola hatalı.' && await dlgOpen(pg), 'yanlış parola reddedilir, pencere açık kalır');
await pg.fill('#acc-pw', 'gizli123'); await pg.click('#acc-submit'); await pg.waitForTimeout(350);
c = await chip(pg); ok(c.av === 'I' && c.name === 'ırmak' && !(await dlgOpen(pg)) && (await pg.textContent('#tw .typed')) === 'ırmak.', 'doğru parola ile giriş');
// ikinci hesap ekle
await pg.click('#side-account'); await pg.waitForTimeout(120); await pg.click('#acc-add'); await pg.waitForTimeout(100);
ok(/Kovan hesabı oluştur/.test(await bodyTxt(pg)), 'Hesap ekle → kayıt formu');
await signup(pg, 'Deniz', 'deniz@example.com', 'denizparola');
c = await chip(pg); ok(c.av === 'D' && c.name === 'Deniz' && (await pg.textContent('#tw .typed')) === 'Deniz.', 'ikinci hesap eklenir ve oturum ona geçer');
await pg.click('#side-account'); await pg.waitForTimeout(150); t = await bodyTxt(pg);
ok(/Bu bilgisayardaki diğer hesaplar/.test(t) && /ırmak/.test(t) && /Deniz/.test(t), 'profilde diğer hesaplar listelenir');
await pg.click('#account-dlg .acc-item'); await pg.waitForTimeout(300);
c = await chip(pg); ok(c.av === 'I' && c.name === 'ırmak' && (await pg.textContent('#tw .typed')) === 'ırmak.' && await dlgOpen(pg), 'diğer hesaba geçince rozet ve karşılama güncellenir');
// hesabı kaldır: yanlış parola → doğru parola
await pg.click('#acc-remove'); await pg.waitForTimeout(120);
ok(/silinecek/.test(await bodyTxt(pg)) && /ırmak/.test(await bodyTxt(pg)), 'Hesabı kaldır onay ister');
await pg.fill('#acc-pw', 'yanlis'); await pg.click('#acc-remove-ok'); await pg.waitForTimeout(250); ok((await errTxt(pg)) === 'Parola hatalı.' && await dlgOpen(pg), 'kaldırmada yanlış parola reddedilir');
await pg.fill('#acc-pw', 'gizli123'); await pg.click('#acc-remove-ok'); await pg.waitForTimeout(300);
c = await chip(pg); ok(!c.cls && c.name === 'Giriş yap' && (await pg.textContent('#tw .typed')) === 'Yiğit.', 'hesap kaldırıldı, oturum kapandı');
t = await bodyTxt(pg); ok(/Hesap seçin/.test(t) && /Deniz/.test(t) && !/ırmak/.test(t), 'kalan hesap listede, silinen yok');
// Deniz olarak giriş yap, EN kontrolü
await pg.click('#account-dlg .acc-item'); await pg.waitForTimeout(100); await pg.fill('#acc-pw', 'denizparola'); await pg.click('#acc-submit'); await pg.waitForTimeout(350);
c = await chip(pg); ok(c.av === 'D' && c.name === 'Deniz', 'Deniz ile giriş yapıldı');
ok((await pg.evaluate(() => window.KovanAccount.state().accounts.length)) === 1, 'KovanAccount.state: tek hesap');
await pg.click('#side-settings'); await pg.waitForTimeout(150);
await Promise.all([pg.waitForNavigation(), pg.selectOption('#st-lang', 'en')]); await pg.waitForTimeout(500);
await pg.keyboard.press('Escape'); await pg.waitForTimeout(120);
c = await chip(pg); const lab = await pg.getAttribute('#side-account', 'aria-label'); ok(c.av === 'D' && c.name === 'Deniz' && /^Account: Deniz · deniz@example.com$/.test(lab), 'EN: rozet etiketi İngilizce (' + lab + ')');
await pg.click('#side-account'); await pg.waitForTimeout(150); t = await bodyTxt(pg);
ok(/Signed in on this device/.test(t) && /Add account/.test(t) && /Sign out/.test(t) && /Remove account/.test(t) && !/[çğıöşüÇĞİÖŞÜ]/.test(t.replace(/Deniz|deniz@example\.com/g, '')), 'EN: profil görünümü İngilizce');
await pg.click('#acc-logout'); await pg.waitForTimeout(300); t = await bodyTxt(pg);
ok(/Choose an account/.test(t) && /Use another account/.test(t) && /Not your account\?/.test(t) && !/[çğıöşüÇĞİÖŞÜ]/.test(t.replace(/Deniz|deniz@example\.com/g, '')), 'EN: hesap seçme ekranı İngilizce');
await pg.click('#account-dlg .acc-link'); await pg.waitForTimeout(120); t = await bodyTxt(pg);
ok(/Kovan’da oturum açın|Sign in to Kovan/.test(t) && /Email/.test(t) && /Password/.test(t) && /Don’t have a Kovan account\?/.test(t) && /Create account/.test(t) && !/[çğıöşüÇĞİÖŞÜ]/.test(t.replace(/Deniz|deniz@example\.com/g, '')), 'EN: oturum açma formu İngilizce');
await pg.click('#account-dlg .acc-link'); await pg.waitForTimeout(120); t = await bodyTxt(pg);
ok(/Create a Kovan account/.test(t) && /Confirm password/.test(t) && /Already have an account\?/.test(t) && !/[çğıöşüÇĞİÖŞÜ]/.test(t.replace(/Deniz|deniz@example\.com/g, '')), 'EN: kayıt formu İngilizce');
ok(!pg.errs.length, 'TR+EN: konsol/sayfa hatası yok ' + pg.errs.slice(0, 2).join(' | '));
await pg.close();

// ---------- 2) Dar ekran (390 px): alt çubukta avatar, pencere ekrana sığar ----------
const mp = await page({ reducedMotion: 'reduce' }, { width: 390, height: 780 });
const box = await mp.evaluate(() => { const r = document.querySelector('#side-account').getBoundingClientRect(); const side = document.querySelector('.side').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, sideBottom: Math.round(side.bottom), sideTop: Math.round(side.top) }; });
ok(box.x >= 0 && box.x + box.w <= box.vw && box.y >= box.vh - 90 && box.h > 30, '390px: hesap rozeti alt çubukta görünür (' + JSON.stringify(box) + ')');
await mp.click('#side-account'); await mp.waitForTimeout(150);
const fit = await mp.evaluate(() => { const d = document.querySelector('#account-dlg'), r = d.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, vw: innerWidth, vh: innerHeight, sw: d.scrollWidth, cw: d.clientWidth }; });
ok(fit.l >= 0 && fit.r <= fit.vw && fit.t >= 0 && fit.b <= fit.vh && fit.sw <= fit.cw + 1, '390px: hesap penceresi ekrana sığar, yatay taşma yok (' + JSON.stringify(fit) + ')');
ok(!mp.errs.length, '390px: hata yok'); await mp.close();

// ---------- 3) Masaüstü host köprüsü (sahte statscanHost.hesap*): localStorage'a yazılmaz ----------
const calls = [];
const fp = await page({}, null, () => {
  window.__calls = []; const accs = [{ id: 'abc123', name: 'Yiğit', email: 'yigit@gmail.com', initial: 'Y' }]; let active = null;
  const st = () => ({ ok: true, activeId: active ? active.id : null, active, accounts: accs.map((a) => ({ ...a })) });
  window.statscanHost = {
    hesapState: async () => { window.__calls.push('state'); return st(); },
    hesapRegister: async (r) => { window.__calls.push('register:' + r.name + ':' + r.email); const a = { id: 'new1', name: r.name, email: r.email, initial: Array.from(r.name)[0].toLocaleUpperCase('tr-TR') }; accs.push(a); active = a; return st(); },
    hesapLogin: async (r) => { window.__calls.push('login:' + r.email); if (r.password !== 'hostparola') return { error: 'bad', message: 'E-posta veya parola hatalı.' }; active = accs[0]; return st(); },
    hesapLogout: async () => { window.__calls.push('logout'); active = null; return st(); },
    hesapSwitch: async (id) => { window.__calls.push('switch:' + id); active = accs.find((a) => a.id === id) || null; return st(); },
    hesapRename: async (n) => { window.__calls.push('rename:' + n); if (active) active.name = n; return st(); },
    hesapRemove: async (r) => { window.__calls.push('remove:' + r.id); return st(); }
  };
});
ok((await chip(fp)).name === 'Giriş yap', 'host köprüsü: başlangıçta oturum kapalı');
await fp.click('#side-account'); await fp.waitForTimeout(150);
ok(/Hesap seçin/.test(await bodyTxt(fp)) && /Yiğit/.test(await bodyTxt(fp)), 'host köprüsü: hesap listesi host durumundan gelir');
await fp.click('#account-dlg .acc-link'); await fp.waitForTimeout(100); await fp.click('#account-dlg .acc-link'); await fp.waitForTimeout(100);
await signup(fp, 'Ece', 'ece@gmail.com', 'ecedeneme'); await fp.waitForTimeout(350);
c = await chip(fp); ok(c.av === 'E' && c.name === 'Ece' && c.mail === 'ece@gmail.com' && (await fp.textContent('#tw .typed')) === 'Ece.', 'host köprüsü: kayıt host üzerinden, rozet E');
ok(await fp.evaluate(() => window.__calls.some((x) => x === 'register:Ece:ece@gmail.com') && localStorage.getItem('kovan.hesaplar') === null && localStorage.getItem('kovan.hesap.aktif') === null), 'host köprüsü: hesap localStorage\'a yazılmaz, çağrı host\'a gider');
await fp.click('#side-account'); await fp.waitForTimeout(120); await fp.click('#acc-logout'); await fp.waitForTimeout(250);
await fp.click('#account-dlg .acc-link'); await fp.waitForTimeout(120);
await fp.fill('#acc-email', 'yigit@gmail.com'); await fp.fill('#acc-pw', 'yanlis'); await fp.click('#acc-submit'); await fp.waitForTimeout(250);
ok((await errTxt(fp)) === 'E-posta veya parola hatalı.', 'host köprüsü: yanlış parola hatası arayüzde');
await fp.fill('#acc-pw', 'hostparola'); await fp.click('#acc-submit'); await fp.waitForTimeout(300);
c = await chip(fp); ok(c.av === 'Y' && c.name === 'Yiğit', 'host köprüsü: giriş sonrası rozet Y');
ok(await fp.evaluate(() => window.__calls.some((x) => x === 'login:yigit@gmail.com') && window.__calls.includes('logout')), 'host köprüsü: login/logout çağrıları');
ok(!fp.errs.length, 'host köprüsü: hata yok ' + fp.errs.slice(0, 2).join(' | '));
await fp.close();

// ---------- 4) host zaten oturum açık dönerse açılışta uygulanır ----------
const gp = await page({}, null, () => {
  window.statscanHost = {
    hesapState: async () => ({ ok: true, activeId: 'x1', active: { id: 'x1', name: 'Ada', email: 'ada@gmail.com', initial: 'A' }, accounts: [{ id: 'x1', name: 'Ada', email: 'ada@gmail.com', initial: 'A' }] }),
    hesapLogout: async () => ({ ok: true, activeId: null, active: null, accounts: [{ id: 'x1', name: 'Ada', email: 'ada@gmail.com', initial: 'A' }] }),
    hesapRegister: async () => ({ error: 'operation' }), hesapLogin: async () => ({ error: 'bad' }), hesapSwitch: async () => ({ error: 'missing' }), hesapRename: async () => ({ error: 'operation' }), hesapRemove: async () => ({ error: 'operation' })
  };
});
c = await chip(gp); ok(c.av === 'A' && c.name === 'Ada' && (await gp.textContent('#tw .typed')) === 'Ada.', 'açılışta host oturumu: rozet A, karşılama Ada.');
ok(!gp.errs.length, 'açılışta host oturumu: hata yok'); await gp.close();

console.log(bad ? 'BAŞARISIZ ' + bad : 'TAMAM'); await b.close(); process.exit(bad ? 1 : 0);
