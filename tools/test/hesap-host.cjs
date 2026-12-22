'use strict';
/* Kovan hesabı (yerel, masaüstü ana süreci): kayıt, giriş, çıkış, hesap değiştirme, ad değiştirme, kaldırma; parola düz metin saklanmaz. */
const fs = require('fs'), os = require('os'), path = require('path');
const { createHost, hesapModule: H } = require('../../app/desktop/host.js');
let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kovan-hesap-'));
  const { handlers: h, file } = H.createHesapHost({ dataDir: dir });
  const S = () => h['hesap:state']();
  let r = await S(); ok(r.ok && r.active === null && r.accounts.length === 0 && r.activeId === null, 'başlangıç: hesap yok, oturum kapalı');
  ok(H.initialOf('yiğit') === 'Y' && H.initialOf('ırmak') === 'I' && H.initialOf('irem') === 'İ' && H.initialOf('') === '?', 'ilk harf (Türkçe büyük harf)');
  ok(H.initialOf('  Ali Veli') === 'A' && H.cleanName('  Ali   Veli  ') === 'Ali Veli' && H.cleanEmail('  Ali@Example.COM ') === 'ali@example.com', 'ad/e-posta temizleme');
  for (const [inp, code] of [[{ name: '  ', email: 'a@b.co', password: 'secret1' }, 'name'], [{ name: 'Ali', email: 'değil', password: 'secret1' }, 'email'], [{ name: 'Ali', email: 'a@b', password: 'secret1' }, 'email'], [{ name: 'Ali', email: 'a@b.co', password: '12345' }, 'password'], [{ name: 'Ali', email: 'a@b.co', password: 'x'.repeat(200) }, 'password']]) {
    r = await h['hesap:register']({}, inp); ok(r.error === code && !r.ok, 'kayıt reddi: ' + code);
  }
  ok(!fs.existsSync(file), 'geçersiz kayıtta dosya yazılmaz');
  r = await h['hesap:register']({}, { name: 'Yiğit', email: 'Yigit@Gmail.com', password: 'parola123' });
  ok(r.ok && r.active && r.active.name === 'Yiğit' && r.active.email === 'yigit@gmail.com' && r.active.initial === 'Y' && r.accounts.length === 1 && r.activeId === r.active.id, 'kayıt: oturum açılır, ilk harf Y');
  ok(!('hash' in r.active) && !('salt' in r.active) && !('password' in r.active) && !JSON.stringify(r).includes('parola123'), 'yanıtta parola/özet yok');
  const raw = fs.readFileSync(file, 'utf8'); ok(!raw.includes('parola123'), 'dosyada parola düz metin yok');
  const saved = JSON.parse(raw); ok(saved.accounts[0].hash.length === 64 && saved.accounts[0].salt.length === 32 && saved.accounts[0].hash !== 'parola123', 'scrypt özeti + rastgele tuz saklanır');
  r = await h['hesap:register']({}, { name: 'Başka', email: '  YIGIT@gmail.com ', password: 'baska1234' }); ok(r.error === 'exists', 'aynı e-posta (büyük/küçük harf, boşluk) reddedilir');
  r = await h['hesap:register']({}, { name: 'Deniz', email: 'deniz@example.com', password: 'deniz1234' });
  ok(r.ok && r.accounts.length === 2 && r.active.email === 'deniz@example.com' && r.active.initial === 'D', 'ikinci hesap eklenir ve etkin olur');
  const id1 = r.accounts.find((a) => a.email === 'yigit@gmail.com').id, id2 = r.active.id;
  ok(JSON.parse(fs.readFileSync(file, 'utf8')).accounts[0].salt !== JSON.parse(fs.readFileSync(file, 'utf8')).accounts[1].salt, 'her hesabın tuzu farklı');
  r = await h['hesap:login']({}, { email: 'yigit@gmail.com', password: 'yanlis' }); ok(r.error === 'bad', 'yanlış parola reddedilir');
  r = await h['hesap:login']({}, { email: 'yok@example.com', password: 'parola123' }); ok(r.error === 'bad', 'olmayan e-posta reddedilir');
  r = await h['hesap:login']({}, { email: '  YIGIT@Gmail.com ', password: 'parola123' }); ok(r.ok && r.active.id === id1 && r.active.initial === 'Y', 'doğru parola ile giriş (e-posta biçimi normalize)');
  r = await h['hesap:logout'](); ok(r.ok && r.active === null && r.accounts.length === 2, 'çıkış: hesaplar kalır, oturum kapanır');
  const h2 = H.createHesapHost({ dataDir: dir }).handlers; r = await h2['hesap:state'](); ok(r.ok && r.active === null && r.accounts.length === 2, 'yeni süreçte (yeniden başlatma) hesaplar ve kapalı oturum korunur');
  r = await h['hesap:switch']({}, id2); ok(r.ok && r.active.id === id2, 'hesap değiştirme'); r = await h['hesap:switch']({}, 'yok'); ok(r.error === 'missing', 'olmayan hesaba geçiş reddedilir');
  r = await h['hesap:rename']({}, '  Deniz   Yılmaz '); ok(r.ok && r.active.name === 'Deniz Yılmaz' && r.active.initial === 'D', 'ad değiştirme'); r = await h['hesap:rename']({}, '   '); ok(r.error === 'name', 'boş ad reddedilir');
  r = await h['hesap:remove']({}, { id: id2, password: 'yanlis' }); ok(r.error === 'bad' && r.accounts === undefined, 'kaldırmada yanlış parola reddedilir');
  r = await h['hesap:remove']({}, { id: id2, password: 'deniz1234' }); ok(r.ok && r.accounts.length === 1 && r.active === null, 'doğru parola ile kaldırılır, oturum kapanır');
  r = await h['hesap:logout'](); ok(r.ok && r.active === null, 'oturum kapalıyken çıkış sorunsuz');
  for (let i = 0; i < 7; i++) { r = await h['hesap:register']({}, { name: 'K' + i, email: 'k' + i + '@example.com', password: 'parola' + i }); if (r.error) break; }
  ok(r.ok && r.accounts.length === 8, '8 hesaba kadar eklenir'); r = await h['hesap:register']({}, { name: 'Fazla', email: 'fazla@example.com', password: 'parola123' }); ok(r.error === 'limit', '9. hesap reddedilir');
  fs.writeFileSync(file, '{bozuk json'); r = await h['hesap:state'](); ok(r.ok && r.accounts.length === 0 && r.active === null, 'bozuk dosya: çökmez, boş durum');
  fs.rmSync(dir, { recursive: true, force: true });
  // ---- hesaba bağlı tercihler ----
  const d3 = fs.mkdtempSync(path.join(os.tmpdir(), 'kovan-hesap3-'));
  const H3 = H.createHesapHost({ dataDir: d3 }).handlers;
  let p = await H3['hesap:prefs:set']({}, { theme: 'light' }); ok(p.error === 'missing', 'tercih: oturum yokken kayıt reddedilir');
  let reg = await H3['hesap:register']({}, { name: 'Ece', email: 'ece@gmail.com', password: 'parola123', prefs: { theme: 'dark' } });
  ok(reg.ok && reg.active.prefs && Object.keys(reg.active.prefs).length === 0, 'tercih: kayıtta dışarıdan tercih enjekte edilemez, boş başlar');
  p = await H3['hesap:prefs:set']({}, { theme: 'light', palette: 'ocean', scale: '125', pins: '["statscan","qr"]', lang: 'en', unknown: 'x', evil: 1, bad: { a: 1 }, huge: 'x'.repeat(3000) });
  ok(p.ok && p.prefs.theme === 'light' && p.prefs.palette === 'ocean' && p.prefs.scale === '125' && p.prefs.pins === '["statscan","qr"]' && p.prefs.lang === 'en' && !('unknown' in p.prefs) && !('evil' in p.prefs) && !('bad' in p.prefs) && !('huge' in p.prefs), 'tercih: yalnız beyaz liste + dize değerler kaydedilir');
  reg = await H3['hesap:state'](); ok(reg.active.prefs.theme === 'light' && reg.active.prefs.scale === '125' && !('prefs' in reg.accounts[0]), 'tercih: state aktif hesapta döner, listede dönmez');
  const saved2 = JSON.parse(fs.readFileSync(path.join(d3, H.FILE), 'utf8')); ok(saved2.accounts[0].prefs.theme === 'light' && saved2.accounts[0].prefs.scale === '125', 'tercih: dosyaya yazılır');
  ok((await H3['hesap:prefs:set']({}, null)).error === 'bad' && (await H3['hesap:prefs:set']({}, [])).error === 'bad' && (await H3['hesap:prefs:set']({}, 'x')).error === 'bad', 'tercih: nesne olmayan istek reddedilir');
  ok((await H3['hesap:prefs:set']({}, { theme: 'x'.repeat(2000), palette: 'y'.repeat(2000), scale: 'z'.repeat(2000), pins: 'p'.repeat(2000), orbit: 'o'.repeat(2000) })).error === 'bad', 'tercih: 8 KB üstü toplam reddedilir');
  await H3['hesap:prefs:set']({}, { theme: 'light' });
  reg = await H3['hesap:register']({}, { name: 'Deniz', email: 'deniz@example.com', password: 'parola456' }); ok(reg.ok && Object.keys(reg.active.prefs).length === 0, 'tercih: ikinci hesap kendi boş tercihleriyle başlar');
  await H3['hesap:prefs:set']({}, { theme: 'dark', fx: '0' });
  reg = await H3['hesap:state'](); const eceId = reg.accounts.find((a) => a.name === 'Ece').id, denizId = reg.accounts.find((a) => a.name === 'Deniz').id;
  await H3['hesap:switch']({}, eceId); reg = await H3['hesap:state'](); ok(reg.active.prefs.theme === 'light' && !('fx' in reg.active.prefs), 'tercih: hesap değişince kendi tercihleri gelir');
  await H3['hesap:switch']({}, denizId); reg = await H3['hesap:state'](); ok(reg.active.prefs.theme === 'dark' && reg.active.prefs.fx === '0', 'tercih: diğer hesabın tercihleri ayrı kalır');
  reg = await H.createHesapHost({ dataDir: d3 }).handlers['hesap:state'](); ok(reg.active.prefs.theme === 'dark' && reg.active.prefs.fx === '0', 'tercih: yeniden başlatmada korunur');
  await H3['hesap:logout'](); ok((await H3['hesap:state']()).active === null, 'tercih: çıkışta oturum kapanır');
  reg = await H3['hesap:login']({}, { email: 'ece@gmail.com', password: 'parola123' }); ok(reg.ok && reg.active.prefs.theme === 'light', 'tercih: girişte hesabın tercihleri geri gelir');
  fs.writeFileSync(path.join(d3, H.FILE), JSON.stringify({ v: 1, accounts: [{ ...saved2.accounts[0], prefs: { theme: 'light', evil: 'x', nested: { a: 1 }, huge: 'y'.repeat(3000) } }], activeId: saved2.accounts[0].id }));
  reg = await H.createHesapHost({ dataDir: d3 }).handlers['hesap:state'](); ok(reg.active && reg.active.prefs.theme === 'light' && !('evil' in reg.active.prefs) && !('nested' in reg.active.prefs) && !('huge' in reg.active.prefs), 'tercih: dosyadaki bozuk/fazla alanlar okurken ayıklanır');
  fs.rmSync(d3, { recursive: true, force: true });
  // createHost bağlantısı
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'kovan-hesap2-'));
  const host = createHost({ service: { closeAll() {} }, hesap: { dataDir: tmp2 } }); ok(typeof host.handlers['hesap:state'] === 'function' && typeof host.handlers['hesap:login'] === 'function', 'createHost: hesap kanalları kayıtlı');
  const host2 = createHost({ service: { closeAll() {} } }); ok(!host2.handlers['hesap:state'], 'hesap verilmezse kanal yok');
  fs.rmSync(tmp2, { recursive: true, force: true });
  // kaynak denetimi: hesap modülü ağ/kabuk/çalıştırma kullanmaz
  const src = fs.readFileSync(path.join(__dirname, '../../app/desktop/host.js'), 'utf8'); const m = /const HESAPMOD = \(\(\) => \{[\s\S]*?\n\}\)\(\);/.exec(src); const body = m ? m[0] : '';
  ok(!!body && !/\bexec\(|\bexecFile|spawn\(|shell:\s*true|require\(['"]https?['"]\)|\bfetch\(/.test(body), 'HESAPMOD: ağ/kabuk/çalıştırma yok');
  const pre = fs.readFileSync(path.join(__dirname, '../../app/desktop/preload.js'), 'utf8'); ok(/hesapState:\s*\(\)\s*=>\s*call\('hesap:state'\)/.test(pre) && /hesapLogin:/.test(pre) && /hesapRegister:/.test(pre) && /hesapPrefsSet:/.test(pre), 'preload: hesap köprüsü dar API');
  const appSrc = fs.readFileSync(path.join(__dirname, '../../app/desktop/app.js'), 'utf8'); ok(/hesap:\s*\{\s*dataDir:\s*app\.getPath\('userData'\)\s*\}/.test(appSrc), 'app.js: hesap veri klasörü userData');
  console.log(bad ? bad + ' HATA' : 'tüm testler geçti'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + e.stack); process.exit(1); });
