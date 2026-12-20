'use strict';
/* Explorer sag tik menusu: arguman ayristirma, yol dogrulama/kuyruk, HKCU kaydi (sahte reg.exe), ayar kopruleri.
   Gercek Windows kaydina DOKUNMAZ; reg.exe yerine sahte `run` kullanilir. */
const path = require('path');
const EM = require('../../app/desktop/explorer-menu.js');
const { createHost } = require('../../app/desktop/host.js');
let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };

/* ---- parseOpenArgs ---- */
ok(JSON.stringify(EM.parseOpenArgs(['Kovan.exe', '--statscan-open', 'C:\\a\\b.exe'])) === JSON.stringify(['C:\\a\\b.exe']), 'parse: ayrı argüman');
ok(JSON.stringify(EM.parseOpenArgs(['--statscan-open=C:\\a b\\c.jar'])) === JSON.stringify(['C:\\a b\\c.jar']), 'parse: = biçimi, boşluklu yol');
ok(EM.parseOpenArgs(['--statscan-open']).length === 0 && EM.parseOpenArgs(null).length === 0 && EM.parseOpenArgs([5, {}]).length === 0, 'parse: eksik/geçersiz argüman');
ok(EM.parseOpenArgs(Array.from({ length: 80 }, (_, i) => ['--statscan-open', 'C:\\x' + i + '.exe']).flat()).length === EM.MAX_QUEUE, 'parse: en çok ' + EM.MAX_QUEUE);
ok(JSON.stringify(EM.parseOpenArgs(['K.exe', '--statscan-open', '"C:\\a b\\c.exe"'])) === JSON.stringify(['C:\\a b\\c.exe']), 'parse: tırnaklı değer tırnaksız alınır');
ok(JSON.stringify(EM.parseOpenArgs(['C:\\K\\StatScan.exe', '--allow-file-access-from-files', '--statscan-open', '--allow-file-access-from-files', 'C:\\a b\\c.exe'])) === JSON.stringify(['C:\\a b\\c.exe']), 'parse: Electron anahtarı bayrak ile yol arasına girerse yol yine bulunur (Gelen değer hatası)');
ok(EM.parseOpenArgs(['C:\\K\\StatScan.exe', 'C:\\x\\a.exe']).length === 0, 'parse: bayrak yoksa konumsal yol alınmaz');

/* ---- sahte dosya sistemi (Windows yolları, platform: win32) ---- */
const files = { 'C:\\Users\\y\\a.exe': Buffer.from('MZ-test'), 'C:\\Users\\y\\mod.JAR': Buffer.from('PK-test'), 'C:\\Users\\y\\not.txt': Buffer.from('x'), 'C:\\Users\\y\\big.dll': { size: EM.MAX_BYTES + 1 } };
const fsFake = {
  statSync(p) { if (p === 'C:\\Users\\y') return { isFile: () => false, size: 0 }; const f = files[p]; if (!f) { const e = new Error('yok'); e.code = 'ENOENT'; throw e; } return { isFile: () => true, size: f.length !== undefined ? f.length : f.size }; },
  readFileSync(p) { const f = files[p]; if (!f || !Buffer.isBuffer(f)) throw new Error('okunamaz'); return f; }
};
const q = EM.createOpenQueue({ fs: fsFake, platform: 'win32' });
ok(q.add(['K.exe', '--statscan-open', 'C:\\Users\\y\\a.exe', '--statscan-open', 'C:\\Users\\y\\mod.JAR']) === 2 && q.pending() === 2, 'kuyruk: geçerli iki dosya (büyük/küçük harf uzantı)');
ok(q.add(['--statscan-open', 'C:\\Users\\y\\a.exe']) === 0, 'kuyruk: aynı yol tekrar eklenmez');
let t = q.take(); ok(t.item && t.item.name === 'a.exe' && t.item.size === 7 && t.item.bytes instanceof Uint8Array && Buffer.from(t.item.bytes).toString() === 'MZ-test', 'take: baytlar ve ad');
t = q.take(); ok(t.item && t.item.name === 'mod.JAR', 'take: sıradaki');
ok(q.take().item === null, 'take: boşken item=null');
for (const [p, re, label] of [
  ['\\\\sunucu\\paylasim\\x.exe', /UNC/, 'UNC ağ yolu reddedilir'], ['\\\\?\\C:\\Users\\y\\a.exe', /UNC|aygıt/, 'aygıt (\\\\?\\) yolu reddedilir'], ['//sunucu/x.exe', /UNC/, 'çift eğik çizgi ağ yolu reddedilir'],
  ['a.exe', /mutlak/, 'göreli yol reddedilir'], ['..\\a.exe', /mutlak/, 'üst klasör göreli yol reddedilir'],
  ['C:\\Users\\y\\not.txt', /türü/, 'izinli olmayan tür reddedilir'], ['C:\\Users\\y\\yok.exe', /okunamadı/, 'olmayan dosya hata verir'],
  ['C:\\Users\\y\\big.dll', /çok büyük/, 'sınırı aşan dosya reddedilir'], ['C:\\Users\\y\\a.exe\0.txt', /Geçersiz/, 'NUL baytı reddedilir'], ['C:\\' + 'a'.repeat(3000) + '.exe', /Geçersiz/, 'aşırı uzun yol reddedilir']
]) { const q2 = EM.createOpenQueue({ fs: fsFake, platform: 'win32' }); q2.add(['--statscan-open', p]); const r = q2.take(); ok(r.item && !r.item.bytes && re.test(r.item.error || ''), label); }
{ const q3 = EM.createOpenQueue({ fs: fsFake, platform: 'win32' }); q3.add(['--statscan-open', 'C:\\Users\\y']); const r = q3.take(); ok(r.item && /dosya değil|türü/.test(r.item.error || ''), 'klasör yolu taranmaz'); }
{ /* validate ile take arasında dosya değişirse */
  const live = { 'C:\\Users\\y\\z.exe': Buffer.from('MZ') }; const fs2 = { statSync: (p) => { const f = live[p]; if (!f) throw Object.assign(new Error('x'), { code: 'ENOENT' }); return { isFile: () => true, size: f.length }; }, readFileSync: (p) => live[p] };
  const q4 = EM.createOpenQueue({ fs: fs2, platform: 'win32' }); q4.add(['--statscan-open', 'C:\\Users\\y\\z.exe']); delete live['C:\\Users\\y\\z.exe']; const r = q4.take(); ok(r.item && /okunamadı/.test(r.item.error || ''), 'take: doğrulamadan sonra silinen dosya hata verir (çökmez)');
}

/* ---- HKCU kaydi (sahte reg.exe) ---- */
const EXE = 'C:\\Program Files\\Kovan\\Kovan.exe';
function fakeReg(init) {
  const st = { keys: new Map(init || []), calls: [], failOn: null };
  const run = async (args) => {
    st.calls.push(args.slice()); const [op, key] = args;
    if (st.failOn && st.failOn(args)) return { code: 1, stdout: '', stderr: 'ERROR: Access is denied.' };
    if (op === 'add') { const name = args[2] === '/ve' ? '' : args[3]; const val = args[args.indexOf('/d') + 1]; const k = key.toLowerCase(); const m = st.keys.get(k) || new Map(); m.set(name, val); st.keys.set(k, m); return { code: 0, stdout: 'The operation completed successfully.', stderr: '' }; }
    if (op === 'delete') { const k = key.toLowerCase(); let hit = false; for (const x of [...st.keys.keys()]) if (x === k || x.startsWith(k + '\\')) { st.keys.delete(x); hit = true; } return hit ? { code: 0, stdout: '', stderr: '' } : { code: 1, stdout: '', stderr: 'ERROR: The system was unable to find the specified registry key or value.' }; }
    if (op === 'query') { const m = st.keys.get(key.toLowerCase()); if (!m || !m.has('')) return { code: 1, stdout: '', stderr: 'ERROR: not found' }; return { code: 0, stdout: '\r\n' + key + '\r\n    (Varsayılan)    REG_SZ    ' + m.get('') + '\r\n\r\n', stderr: '' }; }
    return { code: 1, stdout: '', stderr: 'bilinmeyen' };
  };
  return { st, run };
}
(async () => {
  const mk = (r, o) => EM.createExplorerMenu(Object.assign({ platform: 'win32', packaged: true, execPath: EXE, run: r.run }, o || {}));
  let r = fakeReg(); let m = mk(r);
  ok(m.support().supported, 'destek: Windows + paketli');
  ok(!mk(r, { platform: 'linux' }).support().supported && !mk(r, { packaged: false }).support().supported && !mk(r, { execPath: '\\\\sunucu\\x\\Kovan.exe' }).support().supported && !mk(r, { execPath: 'C:\\a"b\\Kovan.exe' }).support().supported && !mk(r, { execPath: 'Kovan.exe' }).support().supported, 'destek yok: Windows dışı, paketsiz, ağ yolu, tırnaklı/göreli konum');
  ok((await mk(r, { packaged: false }).enable()).error === 'unsupported' && r.st.calls.length === 0, 'desteklenmeyende reg.exe hiç çağrılmaz');
  let s = await m.status(); ok(s.enabled === false, 'başlangıçta menü kapalı');
  let e = await m.enable(); ok(e.ok === true, 'enable başarılı');
  const exts = EM.EXTS; const adds = r.st.calls.filter((a) => a[0] === 'add');
  ok(adds.length === exts.length * 3, 'her uzantı için 3 kayıt: ' + adds.length);
  ok(r.st.calls.every((a) => a[1].startsWith('HKCU\\Software\\Classes\\SystemFileAssociations\\.')), 'yalnız HKCU\\Software\\Classes altına yazıldı (HKLM yok)');
  ok(!r.st.calls.some((a) => /HKLM|HKEY_LOCAL_MACHINE/i.test(a.join(' '))), 'HKLM hiç kullanılmadı');
  const cmdKey = (ext) => 'hkcu\\software\\classes\\systemfileassociations\\.' + ext + '\\shell\\kovanstatscan';
  ok(r.st.keys.get(cmdKey('exe') + '\\command').get('') === '"' + EXE + '" --statscan-open "%1"', 'komut: "<exe>" --statscan-open "%1"');
  ok(r.st.keys.get(cmdKey('jar')).get('') === 'StatScan ile tara' && r.st.keys.get(cmdKey('jar')).get('Icon') === '"' + EXE + '",0', 'etiket ve simge');
  ok(exts.every((x) => r.st.keys.has(cmdKey(x) + '\\command')), 'tüm uzantılar kayıtlı');
  ok(r.st.calls.every((a) => Array.isArray(a) && a.every((x) => typeof x === 'string')), 'argümanlar dizi (kabuk dizgisi yok)');
  s = await m.status(); ok(s.enabled && !s.stale, 'status: açık ve güncel');
  /* konum degisti -> stale -> ensure yeniden yazar */
  const m2 = mk(r, { execPath: 'D:\\Apps\\Kovan\\Kovan.exe' }); s = await m2.status(); ok(s.enabled && s.stale, 'status: uygulama taşınınca bayat');
  const before = r.st.calls.length; const en = await m2.ensure(); ok(en.ok && r.st.keys.get(cmdKey('exe') + '\\command').get('') === '"D:\\Apps\\Kovan\\Kovan.exe" --statscan-open "%1"' && r.st.calls.length > before, 'ensure: yeni konuma yeniden yazar');
  const before2 = r.st.calls.length; const en2 = await m2.ensure(); ok(en2.unchanged && r.st.calls.length === before2 + 1, 'ensure: güncelse yalnız 1 sorgu, yazmaz');
  /* OEM kod sayfasi bozuk cikti: ASCII disini yok sayarak ayni sayilir */
  const r3 = fakeReg(); const m3 = mk(r3, { execPath: 'C:\\Users\\Yiğit\\AppData\\Local\\Kovan\\Kovan.exe' }); await m3.enable();
  const mangled = async (a) => { const x = await r3.run(a); if (a[0] === 'query') x.stdout = x.stdout.replace('Yiğit', 'Yi\uFFFDit'); return x; };
  const s3 = await mk(r3, { execPath: 'C:\\Users\\Yiğit\\AppData\\Local\\Kovan\\Kovan.exe', run: mangled }).status(); ok(s3.enabled && !s3.stale, 'Türkçe karakterli yolda bozuk reg çıktısı sürekli yeniden yazmaya yol açmaz');
  /* kapat */
  let d = await m.disable(); ok(d.ok === true && r.st.keys.size === 0, 'disable: tüm anahtarlar silindi');
  s = await m.status(); ok(!s.enabled, 'disable sonrası kapalı');
  d = await m.disable(); ok(d.ok === true, 'disable: zaten kapalıyken de başarılı (idempotent)');
  /* kismi hata -> geri al */
  const r2 = fakeReg(); r2.st.failOn = (a) => a[0] === 'add' && a[1].includes('.vbs'); const m4 = mk(r2);
  e = await m4.enable(); ok(e.error === 'failed' && /vbs/.test(e.message) && r2.st.keys.size === 0, 'enable: bir uzantı yazılamazsa hepsi geri alınır, hata iletilir');
  /* silinemezse durum yalan soylemez */
  const r5 = fakeReg(); const m5 = mk(r5); await m5.enable(); r5.st.failOn = (a) => a[0] === 'delete'; d = await m5.disable(); ok(d.error === 'failed', 'disable: silinemezse başarılı denmez');

  /* ---- ayar kopruleri (host) ---- */
  const cfg = { explorer: false, lastSet: null }; const rr = fakeReg(); const real = mk(rr);
  const settings = { autostartSupport: () => ({ supported: true, reason: '' }), getLogin: () => false, setLogin() {}, getApp: () => ({ startMinimized: false, auto: true, feedUrl: '' }), setApp() {}, checkUpdate() {},
    explorerState: async () => { const sp = real.support(); const st = await real.status(); return { supported: sp.supported, enabled: st.enabled, reason: sp.reason }; },
    setExplorer: async (on) => { const x = on ? await real.enable() : await real.disable(); if (!x.error) cfg.explorer = on; return x; } };
  const so = EM.createOpenQueue({ fs: fsFake, platform: 'win32' });
  const host = createHost({ service: { closeAll() {} }, version: '9.9.9', settings, shellOpen: so }); const H = host.handlers;
  let g = await H['settings:get'](); ok(g.explorerMenu && g.explorerMenu.supported === true && g.explorerMenu.enabled === false, 'settings:get: explorerMenu kapalı ve desteklenir');
  g = await H['settings:set']({}, 'explorerMenu', true); ok(g.explorerMenu.enabled === true && cfg.explorer === true && rr.st.keys.size > 0, 'settings:set explorerMenu=true kaydı yazar ve yeni durumu döner');
  g = await H['settings:set']({}, 'explorerMenu', false); ok(g.explorerMenu.enabled === false && rr.st.keys.size === 0, 'settings:set explorerMenu=false kayıtları siler');
  let bad2 = await H['settings:set']({}, 'explorerMenu', 'evet'); ok(bad2.error === 'bad', 'explorerMenu: boolean olmayan değer reddedilir');
  const noExp = createHost({ service: { closeAll() {} }, settings: { autostartSupport: () => ({ supported: true, reason: '' }), getLogin: () => false, getApp: () => ({}), setApp() {} } }); const g2 = await noExp.handlers['settings:get'](); ok(g2.explorerMenu && g2.explorerMenu.supported === false, 'explorerState yoksa menü "desteklenmiyor" döner (çökmez)');
  const e2 = await noExp.handlers['settings:set']({}, 'explorerMenu', true); ok(e2.error === 'unsupported', 'setExplorer yoksa unsupported');
  so.add(['--statscan-open', 'C:\\Users\\y\\a.exe']); const tk = await H['shellopen:take'](); ok(tk.item && tk.item.name === 'a.exe' && tk.item.bytes.length === 7, 'shellopen:take kuyruktaki dosyayı verir');
  ok((await H['shellopen:take']()).item === null, 'shellopen:take boşken null');
  ok(!createHost({ service: { closeAll() {} } }).handlers['shellopen:take'], 'shellOpen verilmezse uç yok (tarayıcı/test)');
  ok(H['shellopen:take'].length === 0, 'shellopen:take arayüzden argüman almaz (yol arayüzden gelemez)');
  /* kaynak taramasi: kabuk/exec yok */
  const src = require('fs').readFileSync(path.join(__dirname, '../../app/desktop/explorer-menu.js'), 'utf8');
  ok(!/shell\s*:\s*true|child_process'\)\.exec\(|execSync|spawnSync|\beval\(|new Function/.test(src) && /execFile\(regPath, args/.test(src), 'kaynak: kabuk/exec/eval yok, yalnız execFile(reg.exe, dizi)');
  /* ---- Windows 11 klasik menu anahtari ---- */
  {
    const W11 = '10.0.22631', W10 = '10.0.19045'; const CK = 'hkcu\\software\\classes\\clsid\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}';
    const rc = fakeReg(); const mc = mk(rc, { osRelease: W11 });
    ok(mc.classicSupport().supported && !mk(rc, { osRelease: W10 }).classicSupport().supported && !mk(rc, { osRelease: '' }).classicSupport().supported && !mk(rc, { platform: 'linux', osRelease: W11 }).classicSupport().supported, 'klasik: yalnız Windows 11 (build >= 22000)');
    ok((await mk(rc, { osRelease: W10 }).enableClassic()).error === 'unsupported' && rc.st.calls.length === 0, 'klasik: Windows 10 da reg.exe çağrılmaz');
    ok((await mc.classicStatus()).enabled === false, 'klasik: başlangıçta kapalı');
    const ec = await mc.enableClassic(); ok(ec.ok === true && ec.restart === true, 'klasik: açılır, Gezgin yeniden başlatma bilgisi döner');
    const call = rc.st.calls.find((a) => a[0] === 'add'); ok(call && call[1] === 'HKCU\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32' && call.join('|').endsWith('/ve|/d||/f'), 'klasik: yalnız HKCU CLSID InprocServer32, boş varsayılan değer');
    ok(rc.st.calls.every((a) => /^HKCU\\/i.test(a[1])) && ![...rc.st.keys.keys()].some((k) => !k.startsWith(CK)), 'klasik: HKLM/başka anahtara dokunmaz');
    ok((await mc.classicStatus()).enabled === true, 'klasik: açık görünür');
    const dc = await mc.disableClassic(); ok(dc.ok === true && rc.st.keys.size === 0 && (await mc.classicStatus()).enabled === false, 'klasik: kapatınca anahtar tümüyle silinir');
    const rf = fakeReg(); rf.st.failOn = () => true; const ef = await mk(rf, { osRelease: W11 }).enableClassic(); ok(ef.error === 'failed' && /Access is denied/.test(ef.message), 'klasik: reg.exe hata verirse hata döner');
    /* host bağlantısı */
    const cs = { on: false }; const hc = createHost({ service: { closeAll() {} }, settings: { autostartSupport: () => ({ supported: true, reason: '' }), getLogin: () => false, getApp: () => ({}), setApp() {}, classicState: async () => ({ supported: true, enabled: cs.on, reason: '' }), setClassic: async (v) => { cs.on = v; return { ok: true }; } } }).handlers;
    let gg = await hc['settings:get'](); ok(gg.classicMenu && gg.classicMenu.supported === true && gg.classicMenu.enabled === false, 'settings:get: classicMenu kapalı');
    gg = await hc['settings:set']({}, 'classicMenu', true); ok(gg.classicMenu.enabled === true, 'settings:set classicMenu=true');
    ok((await hc['settings:set']({}, 'classicMenu', 'evet')).error === 'bad', 'classicMenu: boolean olmayan değer reddedilir');
    const nc = createHost({ service: { closeAll() {} }, settings: { autostartSupport: () => ({ supported: true, reason: '' }), getLogin: () => false, getApp: () => ({}), setApp() {} } }).handlers; ok((await nc['settings:set']({}, 'classicMenu', true)).error === 'unsupported', 'setClassic yoksa unsupported');
  }
  console.log(bad ? bad + ' HATA' : 'tüm testler geçti'); process.exit(bad ? 1 : 0);
})().catch((x) => { console.log('FAIL ' + x.stack); process.exit(1); });
