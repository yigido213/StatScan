// .NET tek dosya paketi + duz overlay kesme testleri (sentetik, ZARARSIZ): node tools/test/netbundle.mjs
import zlib from 'node:zlib'; import { loadEngine, scan, allIds } from './engine.mjs'; import { buildNet, IL } from './gen/netbuild.mjs';
const E = loadEngine(); let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const SIG = [0x8b, 0x12, 0x02, 0xb9, 0x6a, 0x61, 0x20, 0x38, 0x72, 0x7b, 0x93, 0x02, 0x14, 0xd7, 0xa0, 0x32, 0x13, 0xf5, 0xb9, 0xe6, 0xef, 0xae, 0x33, 0x18, 0xee, 0x3b, 0x2d, 0xce, 0x24, 0xb3, 0x6a, 0xae];
const WC = 'System.Net.WebClient', PD = 'System.Security.Cryptography.ProtectedData'; const chrome = 'C:\\Users\\x\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Login Data';
const app = buildNet({ methods: [{ name: 'Run', il: (t) => [...IL.ldstr(t.us(chrome)), ...IL.pop, ...IL.call(t.mr(PD, 'Unprotect')), ...IL.pop, ...IL.callvirt(t.mr(WC, 'UploadString')), ...IL.pop, ...IL.ret] }] }).bytes;
// apphost yerine: CLR dizini sifirlanmis duz PE (dis kabuk)
const host = buildNet({ methods: [{ name: 'M', il: () => [...IL.ret] }] }).bytes.slice(); new DataView(host.buffer).setUint32(0x58 + 208, 0, true); new DataView(host.buffer).setUint32(0x58 + 212, 0, true);
const i64 = (v) => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(v)); return [...b]; }; const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return [...b]; }; const s7 = (s) => [s.length, ...Buffer.from(s)];
function bundle(files, major = 6) {
  let pos = host.length; const blobs = []; const ents = files.map((f) => { const data = f.compress ? zlib.deflateRawSync(f.data) : Buffer.from(f.data); const e = { ...f, off: pos, size: f.data.length, csz: f.compress ? data.length : 0 }; blobs.push(data); pos += data.length; return e; });
  const header = [...u32(major), ...u32(0), ...u32(ents.length), ...s7('testbundle')]; if (major >= 2) header.push(...i64(0), ...i64(0), ...i64(0), ...i64(0), ...i64(0));
  for (const e of ents) header.push(...i64(e.off), ...i64(e.size), ...(major >= 6 ? i64(e.csz) : []), e.type, ...s7(e.path));
  const hOff = pos; return Buffer.concat([Buffer.from(host), ...blobs, Buffer.from(header), Buffer.from(i64(hOff)), Buffer.from(SIG)]);
}
const flat = (r, a = []) => { a.push(r); for (const c of r.children || []) flat(c, a); return a; };
// 1) sikistirilmis uygulama assembly'si + framework + native
let r = await scan(E, 'single.exe', bundle([{ path: 'App.dll', type: 1, data: app, compress: true }, { path: 'System.Private.CoreLib.dll', type: 1, data: Buffer.alloc(2048, 7), compress: true }, { path: 'App.deps.json', type: 3, data: Buffer.from('{}') }, { path: 'hostfxr.dll', type: 2, data: Buffer.alloc(300, 1) }, { path: 'evil.dll', type: 2, data: Buffer.alloc(300, 2) }]), 'deep');
ok(r.findings.some((f) => f.id === 'net_bundle') && r.info.netBundle && r.info.netBundle.appAssemblies === 1 && r.info.netBundle.assemblies === 2, '.NET tek dosya paketi tanındı: ' + JSON.stringify(r.info.netBundle));
ok(flat(r).some((x) => / › App\.dll$/.test(x.name)) && !flat(r).some((x) => /CoreLib/.test(x.name)), 'uygulama assembly’si (sıkıştırılmış) çıkarılıp tarandı, framework atlandı');
ok(allIds(r).has('net_il_exfil'), 'paket içindeki assembly’nin IL bulgusu üst sonuca yansıdı'); ok(r.findings.some((f) => f.id === 'net_bundle_native'), 'framework dışı yerel dosya (evil.dll) belirtildi'); ok(r.score >= 20, 'skor paket içeriğini yansıtıyor: ' + r.score);
// 2) sikistirilmamis (v6, csz=0)
r = await scan(E, 'single2.exe', bundle([{ path: 'App.dll', type: 1, data: app }]), 'deep'); ok(allIds(r).has('net_il_exfil'), 'sıkıştırılmamış girdi de çıkarıldı');
// 3) eski surum basligi (major 1: deps alanlari ve csz yok)
r = await scan(E, 'single3.exe', bundle([{ path: 'App.dll', type: 1, data: app }], 1), 'deep'); ok(allIds(r).has('net_il_exfil'), 'eski paket sürümü (1.x) okundu');
// 4) bozuk baslik dosya cokmez, "okunamadi" denir (ofset sinirda)
const good = bundle([{ path: 'App.dll', type: 1, data: app }]); const brk = Buffer.from(good); brk.writeBigInt64LE(BigInt(good.length - 100), good.length - 40); r = await scan(E, 'broken.exe', brk, 'deep'); ok(r.findings.some((f) => f.id === 'net_bundle_bad') || !r.findings.some((f) => f.id === 'net_bundle'), 'bozuk paket başlığı: çökmedi, başarılıymış gibi gösterilmedi');
// 5) tek dosya olmayan normal PE: etkilenmez
r = await scan(E, 'plain.exe', host, 'deep'); ok(!r.findings.some((f) => /^net_bundle/.test(f.id)), 'normal PE’de paket bulgusu yok');
// 6) duz overlay icinde gomulu PE: kesilip taranir
const junk = Buffer.alloc(400, 0x41); const ov = Buffer.concat([Buffer.from(host), junk, Buffer.from(app), junk]); r = await scan(E, 'dropper.exe', ov, 'deep');
ok(r.findings.some((f) => f.id === 'pe_overlay_carved') && flat(r).some((x) => / › overlay PE #1$/.test(x.name)), 'overlay içindeki gömülü PE kesilip çocuk olarak tarandı'); ok(allIds(r).has('net_il_exfil'), 'gömülü PE’nin bulgusu üst sonuçta görünüyor');
const clean = Buffer.concat([Buffer.from(host), Buffer.alloc(2000, 0x20)]); r = await scan(E, 'padded.exe', clean, 'deep'); ok(!r.findings.some((f) => f.id === 'pe_overlay_carved'), 'sadece dolgu içeren overlay: gömülü dosya uydurulmadı');
console.log(bad ? '\n' + bad + ' BAŞARISIZ' : '\nhepsi geçti'); process.exit(bad ? 1 : 0);
