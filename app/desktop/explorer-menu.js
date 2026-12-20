'use strict';
/* Explorer sag tik menusu ("StatScan ile tara") + Explorer'dan gelen dosya kuyrugu.
   - Kayit YALNIZ HKCU altina yazilir (yonetici izni gerekmez, diger kullanicilar etkilenmez) ve yalniz kullanici Ayarlar'dan acinca; kapatinca silinir.
   - Kabuk (cmd/powershell) KULLANILMAZ: reg.exe tam yoluyla, argumanlar dizi olarak calistirilir.
   - Dosya hicbir zaman calistirilmaz: yalniz okunup mevcut tarama akisina verilir. Arayuz yol gonderemez; yol yalniz komut satirindan gelir ve burada dogrulanir. */
const path = require('path');

const VERB = 'KovanStatScan';
const FLAG = '--statscan-open';
const LABEL = 'StatScan ile tara';
const EXTS = ['exe', 'dll', 'sys', 'scr', 'ocx', 'cpl', 'msi', 'jar', 'zip', '7z', 'rar', 'apk', 'bat', 'cmd', 'ps1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'hta', 'docm', 'xlsm', 'pptm'];
const MAX_BYTES = 256 * 1024 * 1024; /* bundan buyuk dosya bellege okunmaz; elle secerek taranir */
const MAX_QUEUE = 20;
const MAX_PATH = 2048;
const BASE = 'HKCU\\Software\\Classes\\SystemFileAssociations\\';
const keyOf = (ext) => BASE + '.' + ext + '\\shell\\' + VERB;
/* Windows 11'de sag tik menusunu dogrudan klasik (eski) bicimde acan, kullanici-bazli tek anahtar. Silinince Windows 11 menusu geri gelir. */
const CLASSIC_KEY = 'HKCU\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}';

/* Komut satirindan "--statscan-open <yol>" (veya "--statscan-open=<yol>") degerlerini toplar. */
function parseOpenArgs(argv) {
  const out = []; const a = Array.isArray(argv) ? argv : [];
  const clean = (v) => v.trim().replace(/^"+|"+$/g, ''); /* Electron ikinci kopya argumanini tirnakli verirse tirnaklari at */
  const add = (v) => { const c = clean(v); if (c && !out.includes(c) && out.length < MAX_QUEUE) out.push(c); };
  let hasFlag = false;
  for (let i = 0; i < a.length && out.length < MAX_QUEUE; i++) {
    const s = a[i]; if (typeof s !== 'string') continue;
    if (s === FLAG) { hasFlag = true; const n = a[i + 1]; if (typeof n === 'string' && !n.startsWith('--')) { add(n); i++; } }
    else if (s.startsWith(FLAG + '=')) { hasFlag = true; add(s.slice(FLAG.length + 1)); }
  }
  /* Electron ikinci kopyada kendi anahtarlarini (--allow-file-access-from-files vb.) bayragin ile yolun arasina koyabilir:
     bayrak varsa, anahtar olmayan ve izinli uzantili tam yollari da al (ilk oge calistirilabilir dosyanin kendisidir, atlanir). */
  if (hasFlag) {
    const exts = new Set(EXTS);
    for (let i = 1; i < a.length && out.length < MAX_QUEUE; i++) {
      const c = typeof a[i] === 'string' ? clean(a[i]) : ''; if (!c || c.startsWith('-')) continue;
      if (!/^(?:[A-Za-z]:[\\/]|\\\\)/.test(c)) continue;
      const m = /\.([A-Za-z0-9]+)$/.exec(c); if (m && exts.has(m[1].toLowerCase())) add(c);
    }
  }
  return out;
}

/* Explorer'dan gelen dosyalarin kuyrugu. add(argv) yollari dogrular; take() sirayla okuyup baytlari verir (izleme klasoruyle ayni bicim). */
function createOpenQueue(opts) {
  const o = opts || {}; const fs = o.fs || require('fs'); const plat = o.platform || process.platform;
  const P = plat === 'win32' ? path.win32 : path.posix; const items = [];
  const mb = (n) => Math.round(n / 1048576);
  function check(p) {
    if (typeof p !== 'string' || !p || p.length > MAX_PATH || p.includes('\0')) return { error: 'Geçersiz dosya yolu.' };
    if (!P.isAbsolute(p)) return { error: 'Dosya yolu tam (mutlak) olmalı. Gelen değer: ' + JSON.stringify(p.slice(0, 80)) };
    if (/^[\\/]{2}/.test(p)) return { error: 'Ağ (UNC) ve aygıt yolları taranmaz; dosyayı yerel bir klasöre kopyalayıp tekrar dene.' };
    const name = P.basename(p);
    if (!EXTS.includes(P.extname(p).slice(1).toLowerCase())) return { error: name + ' — bu dosya türü Explorer menüsünden taranmıyor; StatScan penceresine sürükleyip bırak.', name };
    let st; try { st = fs.statSync(p); } catch (e) { return { error: name + ' okunamadı (' + ((e && (e.code || e.message)) || 'hata') + ').', name }; }
    if (!st.isFile()) return { error: name + ' bir dosya değil.', name };
    if (st.size > MAX_BYTES) return { error: name + ' çok büyük (' + mb(st.size) + ' MB; sınır ' + mb(MAX_BYTES) + ' MB). StatScan’e elle seçerek tara.', name };
    return { ok: true, full: p, name };
  }
  function add(argv) {
    let n = 0;
    for (const p of parseOpenArgs(argv)) {
      if (items.length >= MAX_QUEUE) break;
      if (items.some((x) => x.full === p)) continue;
      const r = check(p); items.push(r.ok ? { full: r.full, name: r.name } : { error: r.error, name: r.name || '' }); n++;
    }
    return n;
  }
  function take() {
    const it = items.shift(); if (!it) return { item: null };
    if (it.error) return { item: { name: it.name, error: it.error } };
    try {
      const st = fs.statSync(it.full);
      if (!st.isFile() || st.size > MAX_BYTES) return { item: { name: it.name, error: it.name + ' artık taranabilir durumda değil (boyut/tür değişti).' } };
      const buf = fs.readFileSync(it.full);
      return { item: { name: it.name, size: buf.length, bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.length) } };
    } catch (e) { return { item: { name: it.name, error: it.name + ' okunamadı (' + ((e && (e.code || e.message)) || 'hata') + ').' } }; }
  }
  return { add, take, pending: () => items.length, _check: check };
}

function defaultRun(regPath) {
  return (args) => new Promise((resolve) => {
    require('child_process').execFile(regPath, args, { windowsHide: true, timeout: 10000, encoding: 'utf8' }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

/* Sag tik menusu kaydi (HKCU\Software\Classes\SystemFileAssociations\.<uzanti>\shell\KovanStatScan). */
function createExplorerMenu(opts) {
  const o = opts || {}; const plat = o.platform || process.platform; const exe = o.execPath || process.execPath;
  const regPath = o.regPath || path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
  const run = o.run || defaultRun(regPath);
  const command = () => '"' + exe + '" ' + FLAG + ' "%1"';
  const fold = (s) => String(s || '').replace(/[^\x20-\x7e]/g, ''); /* reg.exe ciktisi OEM kod sayfasinda olabilir: ASCII disini yok sayarak karsilastir */
  function support() {
    if (plat !== 'win32') return { supported: false, reason: 'Explorer sağ tık menüsü yalnızca Windows’ta kurulabilir.' };
    if (!o.packaged) return { supported: false, reason: 'Geliştirme modunda (paketlenmemiş) çalışıyor; sağ tık menüsü yalnızca kurulu uygulamada ayarlanabilir.' };
    if (!path.win32.isAbsolute(exe) || /["\0\r\n]/.test(exe) || /^[\\/]{2}/.test(exe)) return { supported: false, reason: 'Uygulamanın konumu sağ tık menüsü için uygun değil (ağ yolu veya geçersiz karakter).' };
    return { supported: true, reason: '' };
  }
  const chunks = (a, n) => { const out = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; };
  async function addOne(ext) {
    const k = keyOf(ext);
    const steps = [['add', k, '/ve', '/d', LABEL, '/f'], ['add', k, '/v', 'Icon', '/d', '"' + exe + '",0', '/f'], ['add', k + '\\command', '/ve', '/d', command(), '/f']];
    for (const a of steps) { const r = await run(a); if (!r || r.code !== 0) throw new Error('.' + ext + ': ' + String((r && (r.stderr || r.stdout)) || 'reg.exe hata verdi').trim().slice(0, 160)); }
  }
  async function removeAll() { for (const g of chunks(EXTS, 6)) await Promise.all(g.map((ext) => Promise.resolve().then(() => run(['delete', keyOf(ext), '/f'])).catch(() => null))); }
  async function status() {
    try {
      const r = await run(['query', keyOf('exe') + '\\command', '/ve']);
      if (!r || r.code !== 0) return { enabled: false, stale: false };
      const m = /REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(String(r.stdout || '')); const cur = m ? m[1] : '';
      return { enabled: true, stale: fold(cur) !== fold(command()), current: cur };
    } catch (e) { return { enabled: false, stale: false, error: String(e && e.message || e) }; }
  }
  async function enable() {
    const s = support(); if (!s.supported) return { error: 'unsupported', message: s.reason };
    try { for (const g of chunks(EXTS, 6)) await Promise.all(g.map(addOne)); }
    catch (e) { await removeAll(); return { error: 'failed', message: 'Sağ tık menüsü kaydedilemedi, yazılanlar geri alındı: ' + String(e && e.message || e).slice(0, 200) }; }
    const st = await status(); if (!st.enabled) return { error: 'failed', message: 'Kayıt yazıldı ama doğrulanamadı; menü eklenmedi.' };
    return { ok: true };
  }
  async function disable() {
    const s = support(); if (!s.supported) return { error: 'unsupported', message: s.reason };
    await removeAll();
    const st = await status(); if (st.enabled) return { error: 'failed', message: 'Menü kayıtları silinemedi; ' + 'HKCU\\Software\\Classes\\SystemFileAssociations altındaki ' + VERB + ' anahtarlarını elle silebilirsin.' };
    return { ok: true };
  }
  /* Uygulama konumu degistiyse (yeniden kurulum/tasima) menu olu yola bakmasin: acilista, yalniz kullanici acmissa, yeniden yazar. */
  async function ensure() {
    const s = support(); if (!s.supported) return { skipped: true };
    const st = await status(); if (st.enabled && !st.stale) return { ok: true, unchanged: true };
    return enable();
  }
  /* Windows 11 klasik sag tik menusu: yalniz build >= 22000'de anlamli. Degisiklik Gezgin yeniden baslayinca (veya oturum acilinca) gecerli olur. */
  function classicSupport() {
    if (plat !== 'win32') return { supported: false, reason: 'Klasik sağ tık menüsü yalnızca Windows 11’de ayarlanır.' };
    const m = /^\d+\.\d+\.(\d+)/.exec(String(o.osRelease || (() => { try { return require('os').release(); } catch (e) { return ''; } })()));
    if (!m || Number(m[1]) < 22000) return { supported: false, reason: 'Bu ayar yalnızca Windows 11’de anlamlıdır (Windows 10 zaten klasik menüyü kullanır).' };
    return { supported: true, reason: '' };
  }
  async function classicStatus() {
    try { const r = await run(['query', CLASSIC_KEY + '\\InprocServer32']); return { enabled: !!r && r.code === 0 }; } catch (e) { return { enabled: false }; }
  }
  async function enableClassic() {
    const s = classicSupport(); if (!s.supported) return { error: 'unsupported', message: s.reason };
    const r = await run(['add', CLASSIC_KEY + '\\InprocServer32', '/ve', '/d', '', '/f']);
    if (!r || r.code !== 0) return { error: 'failed', message: 'Klasik menü kaydedilemedi: ' + String((r && (r.stderr || r.stdout)) || 'reg.exe hata verdi').trim().slice(0, 160) };
    const st = await classicStatus(); if (!st.enabled) return { error: 'failed', message: 'Kayıt yazıldı ama doğrulanamadı.' };
    return { ok: true, restart: true };
  }
  async function disableClassic() {
    const s = classicSupport(); if (!s.supported) return { error: 'unsupported', message: s.reason };
    await run(['delete', CLASSIC_KEY, '/f']);
    const st = await classicStatus(); if (st.enabled) return { error: 'failed', message: 'Anahtar silinemedi; HKCU\\Software\\Classes\\CLSID altındaki {86ca1aa0-34aa-4e8b-a509-50c905bae2a2} anahtarını elle silebilirsin.' };
    return { ok: true, restart: true };
  }
  return { support, status, enable, disable, ensure, command, classicSupport, classicStatus, enableClassic, disableClassic, _keyOf: keyOf, CLASSIC_KEY };
}

module.exports = { parseOpenArgs, createOpenQueue, createExplorerMenu, EXTS, FLAG, LABEL, VERB, MAX_BYTES, MAX_QUEUE };
