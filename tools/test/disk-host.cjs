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

  fs.rmSync(base, { recursive: true, force: true });
  console.log(bad ? '\n' + bad + ' HATA' : '\nTÜMÜ GEÇTİ'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
