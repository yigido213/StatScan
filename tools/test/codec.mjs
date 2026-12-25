// Data Codec (İnternet) testi: saf dönüşüm fonksiyonları (window.KovanCodec) + arayüz (Playwright, tarayıcı modu, ağ yok).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const URL = new globalThis.URL('../../app/StatScan.html', import.meta.url).href;
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = [b64u({ alg: 'HS256', typ: 'JWT' }), b64u({ sub: '1234567890', name: 'Kovan', iat: 1500000000, exp: 1600000000 }), 'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'].join('.');
const TOKEN_FUTURE = [b64u({ alg: 'HS256', typ: 'JWT' }), b64u({ sub: '1', exp: 4102444800 }), ''].join('.');

const b = await chromium.launch({ args: ['--no-sandbox'] });
async function page(vp, en) {
  const ctx = await b.newContext({ viewport: vp || { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  if (en) await ctx.addInitScript(() => { try { localStorage.setItem('kovan.lang', 'en'); } catch (e) {} });
  const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', (e) => pg.errs.push(e.message)); pg.on('console', (m) => m.type() === 'error' && pg.errs.push(m.text()));
  await pg.goto(URL + '#/codec'); await pg.waitForSelector('#app-codec #cd-in'); return pg;
}
const visibleTr = (pg, sel) => pg.evaluate((s) => { const out = []; const w = document.createTreeWalker(document.querySelector(s), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const t = n.nodeValue.trim(); if (t && /[çğıöşüÇĞİÖŞÜ]/.test(t) && !n.parentElement.closest('pre,textarea,script,style,[hidden]')) out.push(t.slice(0, 80)); } return out; }, sel);

// ---------- 1) saf fonksiyonlar ----------
let pg = await page();
const pure = await pg.evaluate(() => {
  const C = window.KovanCodec; const r = {}; const thr = (fn) => { try { fn(); return 'ok'; } catch (e) { return e.message; } };
  r.has = !!C;
  r.b64 = C.b64Encode('Merhaba dünya') === 'TWVyaGFiYSBkw7xueWE=' && C.b64Decode('TWVyaGFiYSBkw7xueWE=') === 'Merhaba dünya';
  r.b64uni = C.b64Decode(C.b64Encode('Kovan 🐝 Çığ ışık 第二行')) === 'Kovan 🐝 Çığ ışık 第二行';
  const u = C.b64Encode('a?b>c~d', true); r.b64url = !/[+/=]/.test(u) && C.b64Decode(u) === 'a?b>c~d' && C.b64Decode('S292YW4g8J+QnQ') === 'Kovan 🐝';
  r.b64bad = thr(() => C.b64Decode('!!!!')) === 'b64' && thr(() => C.b64Decode('abcde')) === 'b64';
  r.b64utf8 = (() => { try { C.b64Decode('/w=='); return false; } catch (e) { return e.name === 'TypeError'; } })();
  r.url = C.urlEncode('a b&c=ç/ğ?') === 'a%20b%26c%3D%C3%A7%2F%C4%9F%3F' && C.urlDecode('a%20b%26c%3D%C3%A7%2F%C4%9F%3F') === 'a b&c=ç/ğ?';
  r.urlplus = C.urlDecode('a+b%20c', true) === 'a b c' && C.urlDecode('a+b', false) === 'a+b';
  r.urlbad = thr(() => C.urlDecode('%E0%A4%A')) === 'url' && thr(() => C.urlDecode('%C3')) === 'url';
  r.hex = C.hexEncode('Kovan') === '4b6f76616e' && C.hexEncode('AB', true) === '41 42' && C.hexDecode('4B 6f:76-61 6e') === 'Kovan' && C.hexDecode('0x4b 0x6f') === 'Ko';
  r.hexbad = thr(() => C.hexDecode('abc')) === 'hex' && thr(() => C.hexDecode('zz')) === 'hex';
  r.rot13 = C.rot13('Merhaba, Dünya! 123') === 'Zreunon, Qüaln! 123' && C.rot13(C.rot13('Kovan')) === 'Kovan';
  r.rot47 = C.rot47('Hello') === 'w6==@' && C.rot47(C.rot47('Kovan ~ 47!')) === 'Kovan ~ 47!';
  const j = C.jwtDecode('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c');
  r.jwt = j.header.alg === 'HS256' && j.header.typ === 'JWT' && j.payload.name === 'John Doe' && j.payload.iat === 1516239022 && j.signature.startsWith('SflK');
  r.jwtbad = thr(() => C.jwtDecode('a.b')) === 'jwt' && thr(() => C.jwtDecode('a.b.c')) === 'jwtpart' && thr(() => C.jwtDecode('')) === 'jwt';
  r.frozen = Object.isFrozen(C);
  return r;
});
ok(pure.has && pure.frozen, 'KovanCodec hazır ve dondurulmuş (salt okunur API)');
ok(pure.b64 && pure.b64uni, 'Base64: UTF-8 (Türkçe, emoji, CJK) gidiş-dönüş');
ok(pure.b64url, 'Base64: URL güvenli kodlama (+, /, = yok) ve eksik dolgulu base64url çözme');
ok(pure.b64bad && pure.b64utf8, 'Base64: geçersiz veri ve geçersiz UTF-8 açıkça hata verir');
ok(pure.url && pure.urlplus && pure.urlbad, 'URL: kodla/çöz, form uyumlu (+ = boşluk), bozuk yüzde kodlaması hata verir');
ok(pure.hex && pure.hexbad, 'Hex: kodla/çöz (boşluk, iki nokta, 0x kabul), bozuk girdi hata verir');
ok(pure.rot13 && pure.rot47, 'ROT13 ve ROT47: doğru dönüşüm, kendi kendinin tersi');
ok(pure.jwt && pure.jwtbad, 'JWT: başlık/yük/imza ayrıştırılır; bozuk yapı ve bozuk JSON hata verir');

// ---------- 2) arayüz: sekmeler ve dönüşümler ----------
ok((await pg.title()) === 'Data Codec · Kovan', 'başlık: Data Codec · Kovan');
ok(await pg.evaluate(() => document.querySelector('#app-codec h1 .eyebrow').textContent === 'İnternet' && document.querySelectorAll('#app-codec .sm-tabs button').length === 5), 'İnternet kategorisi, 5 sekme (Base64, URL, JWT, Hex, ROT)');
ok(await pg.evaluate(() => [...document.querySelectorAll('#app-codec .sm-tabs button')].map((x) => x.textContent).join('|')) === 'Base64|URL|JWT|Hex|ROT', 'sekme adları');
const outVal = () => pg.inputValue('#cd-out'); const liveTxt = () => pg.textContent('#cd-live');
const tab = async (id) => { await pg.click(`#app-codec .sm-tabs button[data-v="${id}"]`); await pg.waitForTimeout(60); };
const act = async (id) => { await pg.click(`#app-codec #cd-actions [data-act="${id}"]`); await pg.waitForTimeout(60); };

// Base64
await pg.fill('#cd-in', 'Kovan 🐝'); await act('enc');
ok((await outVal()) === 'S292YW4g8J+QnQ==' && /Tamamlandı · 16 karakter/.test(await liveTxt()), 'Base64 kodla: çıktı ve durum satırı');
await pg.click('#cd-use'); ok((await pg.inputValue('#cd-in')) === 'S292YW4g8J+QnQ==' && (await outVal()) === '', '“Çıktıyı girdiye al” çıktıyı girdiye taşır');
await act('dec'); ok((await outVal()) === 'Kovan 🐝', 'Base64 çöz: Türkçe + emoji geri döndü');
await pg.fill('#cd-in', 'a?b>c'); await pg.check('#cd-b64url'); await act('enc'); const b64uOut = await outVal();
ok(!/[+/=]/.test(b64uOut) && b64uOut.length > 0 && (await pg.inputValue('#cd-b64url')) === 'on', 'URL güvenli seçeneği: + / = içermez (' + b64uOut + ')');
await pg.uncheck('#cd-b64url');
await pg.fill('#cd-in', '!!!!'); await act('dec'); ok((await outVal()) === '' && await pg.evaluate(() => document.querySelector('#cd-live').classList.contains('warn')) && /Geçersiz Base64 verisi/.test(await liveTxt()), 'geçersiz Base64: çıktı boş, uyarı gösterilir');
await pg.fill('#cd-in', '/w=='); await act('dec'); ok(/UTF-8/.test(await liveTxt()), 'geçersiz UTF-8 baytları: açık hata');
await pg.fill('#cd-in', ''); await act('enc'); ok(/Önce bir girdi yaz/.test(await liveTxt()), 'boş girdi uyarısı');

// URL
await tab('url'); await pg.fill('#cd-in', 'a b&c=ç/ğ?'); await act('enc'); ok((await outVal()) === 'a%20b%26c%3D%C3%A7%2F%C4%9F%3F', 'URL kodla');
await pg.fill('#cd-in', 'a+b%20c'); await act('dec'); ok((await outVal()) === 'a+b c', 'URL çöz (form uyumlu kapalı: + korunur)');
await pg.check('#cd-plus'); await pg.fill('#cd-in', 'a+b%20c'); await act('dec'); ok((await outVal()) === 'a b c', 'URL çöz (form uyumlu açık: + = boşluk)');
await pg.fill('#cd-in', '%E0%A4%A'); await act('dec'); ok(/Geçersiz yüzde kodlaması/.test(await liveTxt()), 'bozuk yüzde kodlaması uyarısı');
await pg.uncheck('#cd-plus');

// JWT
await tab('jwt'); ok(/imza DOĞRULANMAZ/.test(await pg.textContent('#cd-opts')), 'JWT sekmesi imzanın doğrulanmadığını açıkça yazar');
await pg.fill('#cd-in', TOKEN); await act('jwt'); const jt = await outVal();
ok(/Başlık \(header\)/.test(jt) && /"alg": "HS256"/.test(jt) && /Yük \(payload\)/.test(jt) && /"name": "Kovan"/.test(jt), 'JWT çözümle: başlık ve yük JSON olarak biçimlenir');
ok(/İmza: var/.test(jt) && /süresi dolmuş/.test(jt) && /Bitiş \(exp\)/.test(jt) && /Veriliş \(iat\)/.test(jt) && /Çözümlendi · imza doğrulanmadı/.test(await liveTxt()), 'JWT: imza notu, exp geçmiş → “süresi dolmuş”, iat gösterilir');
await pg.fill('#cd-in', TOKEN_FUTURE); await act('jwt'); const jf = await outVal();
ok(/süresi dolmamış/.test(jf) && /İmza: yok \(imzasız belirteç\)/.test(jf), 'JWT: gelecekteki exp → “süresi dolmamış”, boş imza → imzasız');
await pg.fill('#cd-in', 'abc.def'); await act('jwt'); ok(/üç parça olmalı/.test(await liveTxt()), 'JWT: iki parçalı belirteç açık hata');
await pg.fill('#cd-in', 'aaa.bbb.ccc'); await act('jwt'); ok(/Base64URL\/JSON olarak çözülemedi/.test(await liveTxt()), 'JWT: çözülemeyen parça açık hata');

// Hex
await tab('hex'); await pg.fill('#cd-in', 'Kovan'); await act('enc'); ok((await outVal()) === '4b6f76616e', 'Hex kodla');
await pg.check('#cd-hexspace'); await pg.fill('#cd-in', 'AB'); await act('enc'); ok((await outVal()) === '41 42', 'Hex: boşluklu çıktı seçeneği');
await pg.fill('#cd-in', '4B 6f:76-61 6e'); await act('dec'); ok((await outVal()) === 'Kovan', 'Hex çöz: boşluk/iki nokta/tire kabul edilir');
await pg.fill('#cd-in', 'abc'); await act('dec'); ok(/Geçersiz hex verisi/.test(await liveTxt()), 'Hex: tek haneli/bozuk veri uyarısı');
await pg.uncheck('#cd-hexspace');

// ROT
await tab('rot'); await pg.fill('#cd-in', 'Merhaba'); await act('rot'); ok((await outVal()) === 'Zreunon', 'ROT13 uygula');
await pg.selectOption('#cd-rotkind', '47'); await pg.fill('#cd-in', 'Hello'); await act('rot'); ok((await outVal()) === 'w6==@', 'ROT47 uygula');
await pg.click('#cd-use'); await act('rot'); ok((await outVal()) === 'Hello', 'ROT kendi kendinin tersi (ROT47 iki kez → Hello)');

// kopyala + temizle + klavye
await pg.click('#cd-copy'); await pg.waitForTimeout(120); ok(/Kopyalandı|Metin seçildi/.test(await liveTxt()), 'Kopyala düğmesi durum bildirir (' + (await liveTxt()) + ')');
await pg.click('#cd-clear'); ok((await pg.inputValue('#cd-in')) === '' && (await outVal()) === '' && (await liveTxt()) === '', 'Temizle girdi/çıktı/durumu sıfırlar');
await pg.fill('#cd-in', 'Test'); await pg.press('#cd-in', 'Control+Enter'); await pg.waitForTimeout(60); ok((await outVal()) !== '' || /Önce|Geçersiz/.test(await liveTxt()), 'Ctrl+Enter birincil eylemi çalıştırır');
ok(pg.errs.length === 0, 'konsol/sayfa hatası yok ' + pg.errs.slice(0, 2).join(' | '));
await pg.close();

// ---------- 3) İngilizce + mobil ----------
pg = await page(null, true); await pg.waitForSelector('#app-codec #cd-in');
ok((await pg.textContent('#app-codec h2')).trim() === 'Input' && /Encode/.test(await pg.textContent('#cd-actions')) && /Output/.test(await pg.textContent('#app-codec .cd-panel:nth-child(2) h2')), 'EN: Input / Output / Encode');
await pg.fill('#cd-in', '!!!!'); await pg.click('#app-codec [data-act="dec"]'); await pg.waitForTimeout(60); ok(/Invalid Base64 data/.test(await liveTxt()), 'EN: hata iletisi İngilizce');
await pg.click('#app-codec .sm-tabs button[data-v="jwt"]'); await pg.fill('#cd-in', TOKEN); await pg.click('#app-codec [data-act="jwt"]'); await pg.waitForTimeout(60);
const jen = await outVal(); ok(/Header/.test(jen) && /Payload/.test(jen) && /expired/.test(jen) && /NOT verify/.test(jen), 'EN: JWT çıktısı İngilizce (Header/Payload/expired/NOT verify)');
await pg.click('#app-codec .sm-tabs button[data-v="b64"]'); await pg.click('#app-codec #cd-clear'); await pg.waitForTimeout(80);
const leftEn = await visibleTr(pg, '#app-codec'); ok(leftEn.length === 0, 'EN: görünür arayüzde Türkçe karakter kalmadı ' + leftEn.join(' | '));
ok(pg.errs.length === 0, 'EN: konsol hatası yok ' + pg.errs.slice(0, 2).join(' | '));
await pg.setViewportSize({ width: 390, height: 800 }); await pg.waitForTimeout(150);
ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '390px: yatay taşma yok');
ok(await pg.evaluate(() => getComputedStyle(document.querySelector('#app-codec .cd-grid')).gridTemplateColumns.split(' ').length === 1), '390px: girdi/çıktı panelleri tek sütun');
await pg.close();

await b.close(); console.log(bad ? '\n' + bad + ' HATA' : '\nTÜMÜ GEÇTİ'); process.exit(bad ? 1 : 0);
