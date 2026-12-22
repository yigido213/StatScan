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
  // createHost bağlantısı
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'kovan-hesap2-'));
  const host = createHost({ service: { closeAll() {} }, hesap: { dataDir: tmp2 } }); ok(typeof host.handlers['hesap:state'] === 'function' && typeof host.handlers['hesap:login'] === 'function', 'createHost: hesap kanalları kayıtlı');
  const host2 = createHost({ service: { closeAll() {} } }); ok(!host2.handlers['hesap:state'], 'hesap verilmezse kanal yok');
  fs.rmSync(tmp2, { recursive: true, force: true });
  // kaynak denetimi: hesap modülü ağ/kabuk/çalıştırma kullanmaz
  const src = fs.readFileSync(path.join(__dirname, '../../app/desktop/host.js'), 'utf8'); const m = /const HESAPMOD = \(\(\) => \{[\s\S]*?\n\}\)\(\);/.exec(src); const body = m ? m[0] : '';
  ok(!!body && !/\bexec\(|\bexecFile|spawn\(|shell:\s*true|require\(['"]https?['"]\)|\bfetch\(/.test(body), 'HESAPMOD: ağ/kabuk/çalıştırma yok');
  const pre = fs.readFileSync(path.join(__dirname, '../../app/desktop/preload.js'), 'utf8'); ok(/hesapState:\s*\(\)\s*=>\s*call\('hesap:state'\)/.test(pre) && /hesapLogin:/.test(pre) && /hesapRegister:/.test(pre), 'preload: hesap köprüsü dar API');
  const appSrc = fs.readFileSync(path.join(__dirname, '../../app/desktop/app.js'), 'utf8'); ok(/hesap:\s*\{\s*dataDir:\s*app\.getPath\('userData'\)\s*\}/.test(appSrc), 'app.js: hesap veri klasörü userData');
  console.log(bad ? bad + ' HATA' : 'tüm testler geçti'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + e.stack); process.exit(1); });
