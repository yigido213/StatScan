'use strict';
// Disk Kullanimi host testi (DISKMOD). Calistir: node tools/test/disk-host.cjs
const fs = require('fs'); const os = require('os'); const path = require('path');
const { diskModule: D, createHost } = require(path.join(__dirname, '../../app/desktop/host.js'));
let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  ok(D.extOf('a.tar.gz') === 'gz' && D.extOf('README') === '' && D.extOf('.hidden') === '' && D.extOf('X.BIN') === 'bin', 'extOf: uzantı küçük harf; noktasız/gizli dosyada boş');

  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kovan-disk-'));
  const W = (rel, bytes) => { const p = path.join(base, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.alloc(bytes, 7)); return p; };
  W('a.bin', 1000); W('big.bin', 5 * 1024 * 1024); W('README', 7);
  W('sub/x.bin', 2000); W('sub/deep/y.bin', 3000); W('sub/deep/z.txt', 500);
  W('low/tiny.log', 10); fs.mkdirSync(path.join(base, 'empty'), { recursive: true });
  let linkMade = false; try { fs.symlinkSync(path.join(base, 'sub'), path.join(base, 'loop'), 'dir'); linkMade = true; } catch (e) { /* Windows'ta izin gerekebilir */ }
  const TOTAL = 1000 + 5 * 1024 * 1024 + 7 + 2000 + 3000 + 500 + 10;
  const revealed = [];
  const mk = (extra) => D.createDiskHost(Object.assign({ platform: 'linux', yieldMs: 1000, chooseFolder: async () => base, showItemInFolder: (p) => revealed.push(p), drives: () => [{ id: 'tmp', label: base, path: base, total: 1000, free: 250 }] }, extra || {}));

  // --- suruculer + secim + baslatma dogrulamalari ---
  const h = mk(); const H = h.handlers;
  const dr = await H['disk:drives'](); ok(dr.drives.length === 1 && dr.drives[0].id === 'tmp' && dr.platform === 'linux', 'disk:drives: sürücü listesi (host tanımlı)');
  for (const [req, label] of [[{}, 'boş istek'], [{ drive: 'Z:' }, 'listede olmayan sürücü'], [{ drive: 'C:\\Windows' }, 'yol gibi sürücü kimliği'], [{ folder: 'f999' }, 'bilinmeyen klasör belirteci'], [{ folder: base }, 'ham yol (belirteç değil)'], [{ drive: 'tmp; calc' }, 'komut enjeksiyonu denemesi']]) {
    const r = await H['disk:start'](null, req); ok(r.error === 'bad' && !r.ok, 'disk:start reddi: ' + label);
  }
  const badHost = D.createDiskHost({ platform: 'linux', chooseFolder: async () => path.join(base, 'yok'), drives: () => [] });
  ok((await badHost.handlers['disk:choose'](null)).error === 'gone', 'disk:choose: kaybolmuş klasör reddedilir');
  const cancelHost = D.createDiskHost({ platform: 'linux', chooseFolder: async () => null });
  ok((await cancelHost.handlers['disk:choose'](null)).canceled === true, 'disk:choose: iptal → canceled');
  ok((await cancelHost.handlers['disk:job'](null, 'd1')).error === 'gone', 'disk:job: bilinmeyen iş reddedilir');

  // --- klasor secimi + tam tarama ---
  const ch = await H['disk:choose'](); ok(ch.folder && /^f\d+$/.test(ch.folder.token) && ch.folder.label === base, 'disk:choose: klasör belirteci üretir (' + (ch.folder && ch.folder.token) + ')');
  const st = await H['disk:start'](null, { folder: ch.folder.token }); ok(st.ok && /^d\d+$/.test(st.id), 'disk:start: iş başladı (' + st.id + ')');
  const j = await H['disk:job'](null, st.id);
  ok(j.state === 'done' && j.summary, 'disk:job: tarama tamamlandı (' + j.state + ')');
  ok(j.summary.size === TOTAL && j.summary.files === 7 && j.summary.dirs === 4 && j.summary.errors === 0, 'özet: boyut/dosya/klasör doğru (' + j.summary.size + ' bayt, ' + j.summary.files + ' dosya, ' + j.summary.dirs + ' klasör)');
  ok(j.summary.links === (linkMade ? 1 : 0) && j.summary.partial === false && j.summary.truncated === false, 'özet: bağlantı sayıldı ve izlenmedi (links ' + j.summary.links + '), kısmi değil');
  ok(j.root && j.root.path === base && j.progress.files === 7, 'kök yol ve ilerleme');
  const kids = async (node) => (await H['disk:children'](null, st.id, node)).children;
  let rootKids = await kids(0); ok(rootKids.map((c) => c.name).join(',') === 'sub,low,empty', 'kök çocukları boyuta göre azalan, bağlantı listeye girmez: ' + rootKids.map((c) => c.name + '=' + c.size).join(', '));
  ok(rootKids.find((c) => c.name === 'sub').size === 5500 && rootKids.find((c) => c.name === 'sub').hasChildren && !rootKids.find((c) => c.name === 'empty').hasChildren, 'alt klasör boyutu toplamı (sub=5500) ve hasChildren');
  const sub = rootKids.find((c) => c.name === 'sub'); const subKids = await kids(sub.id); ok(subKids.length === 1 && subKids[0].name === 'deep' && subKids[0].size === 3500, 'iç içe klasör: sub → deep (3500)');
  const deepKids = await kids(subKids[0].id); ok(deepKids.length === 0, 'yaprak klasörde çocuk yok');
  ok(j.topFiles.length === 1 && j.topFiles[0].name === 'big.bin' && j.topFiles[0].size === 5 * 1024 * 1024, 'en büyük dosyalar (≥1 MiB): big.bin');
  const exts = Object.fromEntries(j.exts.map((e) => [e.ext, e])); ok(exts.bin && exts.bin.size === 1000 + 5 * 1024 * 1024 + 2000 + 3000 && exts.bin.files === 4 && exts.txt.size === 500 && exts.log.size === 10 && exts[''] && exts[''].files === 1, 'uzantı dağılımı: .bin, .txt, .log, uzantısız');
  ok(j.exts[0].ext === 'bin' && j.exts.every((e, i) => i === 0 || j.exts[i - 1].size >= e.size), 'uzantılar boyuta göre azalan');

  // --- arama, goster, hatali kimlikler ---
  const s1 = await H['disk:search'](null, st.id, 'de'); ok(s1.matches.length === 1 && s1.matches[0].name === 'deep' && s1.matches[0].ancestors.join(',') === String(sub.id), 'arama: "de" → deep (üst zinciriyle)');
  const s2 = await H['disk:search'](null, st.id, 'SU'); ok(s2.matches.length === 1 && s2.matches[0].name === 'sub', 'arama: büyük/küçük harf duyarsız ("SU" → sub)');
  ok((await H['disk:search'](null, st.id, 'a')).matches.length === 0 && (await H['disk:search'](null, st.id, '')).matches.length === 0, 'arama: 1 karakterden kısa terim sonuç vermez');
  ok((await H['disk:reveal'](null, st.id, sub.id)).ok && revealed[revealed.length - 1] === path.join(base, 'sub'), 'disk:reveal: klasörü gezginde gösterir');
  ok((await H['disk:revealFile'](null, st.id, 0)).ok && revealed[revealed.length - 1] === path.join(base, 'big.bin'), 'disk:revealFile: dosyayı gezginde gösterir');
  for (const node of [-1, 1.5, 'abc', 99999, null]) ok((await H['disk:children'](null, st.id, node)).error === 'bad', 'disk:children geçersiz düğüm reddi: ' + String(node));
  ok((await H['disk:revealFile'](null, st.id, 99)).error === 'bad' && (await H['disk:revealFile'](null, st.id, -1)).error === 'bad', 'disk:revealFile geçersiz sıra reddi');

  // --- surucu kimligiyle tarama + yeni tarama eski isi gecersiz kilar ---
  const st2 = await H['disk:start'](null, { drive: 'tmp' }); ok(st2.ok, 'disk:start: sürücü kimliğiyle tarama');
  ok((await H['disk:job'](null, st.id)).error === 'gone' && (await H['disk:children'](null, st.id, 0)).error === 'gone', 'yeni tarama eski işi geçersiz kılar');
  ok((await H['disk:job'](null, st2.id)).summary.size === TOTAL, 'sürücü taraması aynı toplamı verir');

  // --- islem surecleri degil, salt okunur: dosyaya dokunulmadi ---
  ok(fs.statSync(path.join(base, 'big.bin')).size === 5 * 1024 * 1024 && fs.existsSync(path.join(base, 'empty')), 'tarama sonrası dosyalar değişmedi');

  // --- iptal: yavas (her klasorde yield) tarama ---
  const many = path.join(base, 'many'); for (let i = 0; i < 80; i++) { const d = path.join(many, 'd' + i); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'f.txt'), Buffer.alloc(100)); }
  const hc = mk({ yieldMs: 0 }); const cc = await hc.handlers['disk:choose'](null); const sc = await hc.handlers['disk:start'](null, { folder: cc.folder.token });
  ok(sc.ok, 'yavaş tarama başladı');
  ok((await hc.handlers['disk:start'](null, { folder: cc.folder.token })).error === 'busy', 'süren tarama varken ikinci tarama reddedilir (busy)');
  const mid = await hc.handlers['disk:job'](null, sc.id); ok(mid.state === 'running' && mid.progress && typeof mid.progress.current === 'string', 'süren işte ilerleme döner (durum: ' + mid.state + ')');
  ok((await hc.handlers['disk:cancel'](null, sc.id)).cancelling === true, 'disk:cancel iptal isteği gönderir');
  let fin = mid; for (let i = 0; i < 200 && fin.state === 'running'; i++) { await sleep(10); fin = await hc.handlers['disk:job'](null, sc.id); }
  ok(fin.state === 'cancelled' && fin.summary && fin.summary.partial === true, 'iptal edilen tarama "cancelled" ve kısmi özet döner (taranan ' + (fin.summary && fin.summary.files) + ' dosya)');
  ok((await hc.handlers['disk:cancel'](null, sc.id)).cancelling === false, 'bitmiş taramada iptal false döner');

  // --- okunamayan klasor (yalnizca izin kisitlamasi gercekten engelliyorsa) ---
  if (process.platform !== 'win32' && typeof process.getuid === 'function' && process.getuid() !== 0) {
    const locked = path.join(base, 'locked'); fs.mkdirSync(locked, { recursive: true }); fs.writeFileSync(path.join(locked, 'gizli.txt'), 'x'); fs.chmodSync(locked, 0);
    const he = mk(); const ce = await he.handlers['disk:choose'](null); const se = await he.handlers['disk:start'](null, { folder: ce.folder.token }); const je = await he.handlers['disk:job'](null, se.id);
    ok(je.summary.errors >= 1 && je.summary.files === 7, 'okunamayan klasör sayılır, tarama devam eder (errors ' + je.summary.errors + ')');
    fs.chmodSync(locked, 0o755);
  } else console.log('ATLA okunamayan klasör testi (izin kisitlamasi bu ortamda uygulanmiyor)');

  // --- createHost baglantisi ---
  const host = createHost({ service: { closeAll() {} }, sys: false, startup: false, mem: false, game: false, lol: false, flow: false, upd: false, compile: false, obf: false, disk: { platform: 'linux', chooseFolder: async () => base, drives: () => [{ id: 'tmp', label: base, path: base, total: 0, free: 0 }] } });
  ok(typeof host.handlers['disk:start'] === 'function' && typeof host.handlers['disk:revealFile'] === 'function', 'createHost disk:* kanallarını bağlar');
  const hd = await host.handlers['disk:drives'](); const hc2 = await host.handlers['disk:choose'](); const hs = await host.handlers['disk:start'](null, { folder: hc2.folder.token }); let hj = await host.handlers['disk:job'](null, hs.id);
  for (let i = 0; i < 500 && hj.state === 'running'; i++) { await sleep(10); hj = await host.handlers['disk:job'](null, hs.id); }
  ok(hd.drives.length === 1 && hj.state === 'done' && hj.summary.size === TOTAL + 8000, 'createHost üzerinden uçtan uca tarama (many klasörü dahil)');
  ok(typeof host.handlers['disk:delete'] === 'function', 'createHost disk:delete kanalını bağlar');

  // --- silme (disk:delete): onay, Geri Dönüşüm Kutusu / kalıcı silme, korumalar ---
  {
    const delBase = fs.mkdtempSync(path.join(os.tmpdir(), 'kovan-disk-del-'));
    const W2 = (rel, bytes) => { const p = path.join(delBase, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.alloc(bytes, 3)); return p; };
    W2('trashme/ic.bin', 1000); W2('purge/deep/dosya.txt', 2000); W2('keep/k.txt', 50); W2('protected/p.txt', 10); W2('protected/alt/a.txt', 10); W2('sys/s.txt', 10); W2('sys/sub/s2.txt', 10); W2('big1.bin', 2 * 1024 * 1024); W2('big2.bin', 1536 * 1024);
    let answer = true; const asked = []; const trashed = [];
    const confirm = async (o) => { asked.push(o); return answer; };
    const trash = async (p) => { trashed.push(p); fs.rmSync(p, { recursive: true, force: true }); };
    const hd = D.createDiskHost({ platform: 'linux', yieldMs: 1000, chooseFolder: async () => delBase, confirm, trash, protectedPaths: [path.join(delBase, 'protected')], systemTrees: [path.join(delBase, 'sys')] });
    const c = await hd.handlers['disk:choose'](null); const s = await hd.handlers['disk:start'](null, { folder: c.folder.token }); const id = s.id;
    const kids = (await hd.handlers['disk:children'](null, id, 0)).children; const idOf = (name) => kids.find((k) => k.name === name).id;
    ok((await hd.handlers['disk:delete'](null, id, 'dir', 0, 'purge')).error === 'protected', 'disk:delete: taranan kök klasör silinemez');
    ok((await hd.handlers['disk:delete'](null, id, 'dir', idOf('keep'), 'baska')).error === 'bad', 'disk:delete: geçersiz silme türü reddedilir');
    ok((await hd.handlers['disk:delete'](null, id, 'file', 99, 'purge')).error === 'bad' && (await hd.handlers['disk:delete'](null, id, 'file', -1, 'trash')).error === 'bad' && (await hd.handlers['disk:delete'](null, id, 'file', null, 'trash')).error === 'bad', 'disk:delete: geçersiz dosya sırası reddedilir');
    ok((await hd.handlers['disk:delete'](null, id, 'x', 0, 'purge')).error === 'bad', 'disk:delete: geçersiz hedef türü reddedilir');
    ok((await hd.handlers['disk:delete'](null, 'd999', 'dir', idOf('keep'), 'purge')).error === 'gone', 'disk:delete: bilinmeyen/eski iş reddedilir');
    ok((await hd.handlers['disk:delete'](null, id, 'dir', idOf('protected'), 'purge')).error === 'protected' && fs.existsSync(path.join(delBase, 'protected', 'p.txt')), 'disk:delete: korunan klasör reddedilir');
    ok((await hd.handlers['disk:delete'](null, id, 'dir', idOf('sys'), 'purge')).error === 'protected' && fs.existsSync(path.join(delBase, 'sys', 's.txt')), 'disk:delete: sistem ağacı reddedilir');
    const protKids = (await hd.handlers['disk:children'](null, id, idOf('protected'))).children; const altId = protKids.find((k) => k.name === 'alt').id;
    ok((await hd.handlers['disk:delete'](null, id, 'dir', altId, 'trash')).ok && trashed[trashed.length - 1] === path.join(delBase, 'protected', 'alt'), 'disk:delete: korunan klasörün altındaki normal klasör silinebilir');
    answer = false; const beforeAsk = asked.length;
    let r = await hd.handlers['disk:delete'](null, id, 'dir', idOf('purge'), 'purge');
    ok(r.error === 'declined' && asked.length === beforeAsk + 1 && fs.existsSync(path.join(delBase, 'purge', 'deep', 'dosya.txt')), 'disk:delete: onay reddedilince silinmez');
    const qa = asked[asked.length - 1]; ok(qa.danger === true && /kalıcı/i.test(qa.title) && qa.message.includes(path.join(delBase, 'purge')) && /geri alınamaz/.test(qa.message), 'onay penceresi: kalıcı silme uyarısı, yol ve tehlike işareti');
    answer = true;
    r = await hd.handlers['disk:delete'](null, id, 'dir', idOf('trashme'), 'trash');
    ok(r.ok && r.mode === 'trash' && trashed[trashed.length - 1] === path.join(delBase, 'trashme') && !fs.existsSync(path.join(delBase, 'trashme')), 'disk:delete (trash): Geri Dönüşüm Kutusu çağrılır, klasör gider');
    const qb = asked[asked.length - 1]; ok(qb.danger !== true && /Geri Dönüşüm Kutusu/.test(qb.title) && /hemen açılmaz/.test(qb.message) && qb.message.includes(path.join(delBase, 'trashme')), 'onay penceresi: Geri Dönüşüm Kutusu açıklaması (tehlike stili değil)');
    r = await hd.handlers['disk:delete'](null, id, 'dir', idOf('purge'), 'purge');
    ok(r.ok && r.mode === 'purge' && !fs.existsSync(path.join(delBase, 'purge')) && r.size === 2000 && r.files === 1, 'disk:delete (purge): klasör içiyle birlikte kalıcı silinir');
    r = await hd.handlers['disk:delete'](null, id, 'file', 0, 'purge');
    ok(r.ok && r.kind === 'file' && !fs.existsSync(path.join(delBase, 'big1.bin')) && fs.existsSync(path.join(delBase, 'big2.bin')), 'disk:delete (file, purge): yalnız seçilen büyük dosya silinir');
    r = await hd.handlers['disk:delete'](null, id, 'file', 1, 'trash');
    ok(r.ok && trashed[trashed.length - 1] === path.join(delBase, 'big2.bin') && !fs.existsSync(path.join(delBase, 'big2.bin')), 'disk:delete (file, trash): dosya Geri Dönüşüm Kutusu’na gider');
    ok((await hd.handlers['disk:delete'](null, id, 'dir', idOf('purge'), 'purge')).error === 'gone', 'disk:delete: zaten silinmiş klasör “artık yok” döner');
    let linkOk = false; const outside = path.join(delBase, 'outside'); fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, 'onemli.txt'), 'x');
    try { fs.rmSync(path.join(delBase, 'keep'), { recursive: true, force: true }); fs.symlinkSync(outside, path.join(delBase, 'keep'), 'dir'); linkOk = true; } catch (e) { /* izin yok */ }
    if (linkOk) { const rr = await hd.handlers['disk:delete'](null, id, 'dir', idOf('keep'), 'purge'); ok(rr.error === 'protected' && fs.existsSync(path.join(outside, 'onemli.txt')), 'disk:delete: symlink/junction reddedilir, hedefe dokunulmaz'); } else console.log('ATLA symlink silme testi (baglanti olusturulamadi)');
    {
      fs.mkdirSync(path.join(outside, 'alt'), { recursive: true }); fs.writeFileSync(path.join(outside, 'alt', 'x.txt'), 'x');
      const h2 = D.createDiskHost({ platform: 'linux', yieldMs: 1000, chooseFolder: async () => outside, confirm: async () => true });
      const c2 = await h2.handlers['disk:choose'](null); const s2 = await h2.handlers['disk:start'](null, { folder: c2.folder.token }); const k2 = (await h2.handlers['disk:children'](null, s2.id, 0)).children; const a2 = k2.find((k) => k.name === 'alt').id;
      ok((await h2.handlers['disk:delete'](null, s2.id, 'dir', a2, 'trash')).error === 'na' && fs.existsSync(path.join(outside, 'alt')), 'disk:delete (trash): Geri Dönüşüm Kutusu yoksa açık hata, dosya kalır');
      const h3 = D.createDiskHost({ platform: 'linux', yieldMs: 1000, chooseFolder: async () => outside, confirm: async () => true, trash: async () => { throw new Error('kilitli'); } });
      const c3 = await h3.handlers['disk:choose'](null); const s3 = await h3.handlers['disk:start'](null, { folder: c3.folder.token }); const k3 = (await h3.handlers['disk:children'](null, s3.id, 0)).children; const a3 = k3.find((k) => k.name === 'alt').id;
      const r3 = await h3.handlers['disk:delete'](null, s3.id, 'dir', a3, 'trash'); ok(r3.error === 'delete' && /Silinemedi: kilitli/.test(r3.message) && fs.existsSync(path.join(outside, 'alt')), 'disk:delete: silme hatası mesajı döner, dosya kalır');
      const h4 = D.createDiskHost({ platform: 'linux', yieldMs: 1000, chooseFolder: async () => outside });
      const c4 = await h4.handlers['disk:choose'](null); const s4 = await h4.handlers['disk:start'](null, { folder: c4.folder.token }); const k4 = (await h4.handlers['disk:children'](null, s4.id, 0)).children; const a4 = k4.find((k) => k.name === 'alt').id;
      ok((await h4.handlers['disk:delete'](null, s4.id, 'dir', a4, 'purge')).error === 'declined' && fs.existsSync(path.join(outside, 'alt')), 'disk:delete: onay penceresi yoksa silinmez');
    }
    fs.rmSync(delBase, { recursive: true, force: true });
  }

  fs.rmSync(base, { recursive: true, force: true });
  console.log(bad ? '\n' + bad + ' HATA' : '\nTÜMÜ GEÇTİ'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
