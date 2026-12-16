// PE Inspector (src/engine/111-peinspect.js): sentetik, ZARARSIZ PE'lerle ayrıştırma + bulgu testi. Kullanım: node tools/test/peinspect.mjs
import { loadEngine } from './engine.mjs';
const E = loadEngine(); let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const u32 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const align = (n, a) => Math.ceil(n / a) * a;

/* Minimal PE32 üretici: .text + .idata (içe aktarma tablosu) */
function makePE(code, imports) {
  const FA = 0x200, SA = 0x1000, textRaw = align(code.length, FA), textVirt = align(code.length, SA), idVA = 0x1000 + textVirt;
  const dlls = Object.keys(imports); const descSize = (dlls.length + 1) * 20; let off = descSize; const layout = [];
  for (const d of dlls) { const ilt = off; off += (imports[d].length + 1) * 4; layout.push({ d, ilt }); }
  const names = []; for (const l of layout) { l.fn = []; for (const f of imports[d(l)]) { l.fn.push(off); off += 2 + f.length + 1; if (off & 1) off++; } l.nameOff = off; off += l.d.length + 1; }
  function d(l) { return l.d; }
  const idRaw = align(off, FA); const id = new Uint8Array(idRaw);
  layout.forEach((l, i) => {
    id.set([...u32(idVA + l.ilt), ...u32(0), ...u32(0), ...u32(idVA + l.nameOff), ...u32(idVA + l.ilt)], i * 20);
    imports[l.d].forEach((f, k) => { id.set(u32(idVA + l.fn[k]), l.ilt + k * 4); id.set([0, 0], l.fn[k]); for (let c = 0; c < f.length; c++) id[l.fn[k] + 2 + c] = f.charCodeAt(c); });
    for (let c = 0; c < l.d.length; c++) id[l.nameOff + c] = l.d.charCodeAt(c);
  });
  const hdr = new Uint8Array(0x200); const dv = new DataView(hdr.buffer);
  hdr[0] = 0x4d; hdr[1] = 0x5a; dv.setUint32(0x3c, 0x40, true);
  hdr.set([0x50, 0x45, 0, 0], 0x40); dv.setUint16(0x44, 0x14c, true); dv.setUint16(0x46, 2, true); dv.setUint32(0x48, 1778189591, true); dv.setUint16(0x54, 0xe0, true); dv.setUint16(0x56, 0x102, true);
  const oh = 0x58; dv.setUint16(oh, 0x10b, true); dv.setUint32(oh + 4, textRaw, true); dv.setUint32(oh + 16, 0x1000, true); dv.setUint32(oh + 20, 0x1000, true); dv.setUint32(oh + 28, 0x400000, true);
  dv.setUint32(oh + 32, SA, true); dv.setUint32(oh + 36, FA, true); dv.setUint16(oh + 40, 6, true); dv.setUint16(oh + 48, 6, true); dv.setUint32(oh + 56, idVA + align(idRaw, SA), true); dv.setUint32(oh + 60, 0x200, true); dv.setUint16(oh + 68, 2, true); dv.setUint32(oh + 92, 16, true);
  dv.setUint32(oh + 96 + 8, idVA, true); dv.setUint32(oh + 96 + 12, off, true);
  const sh = oh + 0xe0;
  hdr.set([0x2e, 0x74, 0x65, 0x78, 0x74], sh); dv.setUint32(sh + 8, code.length, true); dv.setUint32(sh + 12, 0x1000, true); dv.setUint32(sh + 16, textRaw, true); dv.setUint32(sh + 20, 0x200, true); dv.setUint32(sh + 36, 0x60000020, true);
  hdr.set([0x2e, 0x69, 0x64, 0x61, 0x74, 0x61], sh + 40); dv.setUint32(sh + 48, off, true); dv.setUint32(sh + 52, idVA, true); dv.setUint32(sh + 56, idRaw, true); dv.setUint32(sh + 60, 0x200 + textRaw, true); dv.setUint32(sh + 76, 0xc0000040, true);
  const out = new Uint8Array(0x200 + textRaw + idRaw); out.set(hdr, 0); out.set(code, 0x200); out.set(id, 0x200 + textRaw); return out;
}
const FILL = [0x55, 0x8b, 0xec, 0x5d, 0xc3]; const fill = (n) => { const a = []; while (a.length < n) a.push(...FILL); return a; };
const u8 = (a) => Uint8Array.from(a);
const ids = (r) => r.findings.map((f) => f.id);

ok(typeof E.peInspect === 'function', 'api.peInspect var');
let r = await E.peInspect(u8([1, 2, 3, 4]), 'x.bin'); ok(r.kind === 'notpe', 'PE olmayan dosya notpe');
r = await E.peInspect(u8([0x4d, 0x5a, 0, 0]), 'x.exe'); ok(r.kind === 'broken' || r.kind === 'notpe', 'bozuk PE çökmez: ' + r.kind);

const benign = makePE(fill(600), { 'kernel32.dll': ['ExitProcess', 'GetModuleHandleA'], 'user32.dll': ['MessageBoxA'] });
r = await E.peInspect(benign, 'hello.exe');
ok(r.kind === 'pe', 'zararsız PE ayrıştırıldı');
ok(r.header && r.header.machine && /x86|i386|386/i.test(r.header.machine), 'makine: ' + (r.header && r.header.machine));
ok(r.sections.length === 2 && r.sections[0].name === '.text', 'bölümler: ' + r.sections.map((s) => s.name).join(','));
ok(r.imports.length === 2 && r.importCount === 3, 'import sayısı ' + r.importCount);
ok(r.hashes && r.hashes.sha256 && r.hashes.sha256.length === 64 && r.hashes.md5.length === 32, 'özetler');
ok(r.hashes.imphash && r.hashes.imphash.length === 32, 'imphash');
ok(!ids(r).some((i) => /^pei_cap_(inject|hollow|keylog|ransom)/.test(i)), 'zararsız PE’de yetenek bulgusu yok: ' + ids(r).join(','));
ok(r.counts.high === 0, 'yüksek bulgu yok');

const inj = makePE(fill(600), { 'kernel32.dll': ['OpenProcess', 'VirtualAllocEx', 'WriteProcessMemory', 'CreateRemoteThread', 'GetProcAddress', 'LoadLibraryA'] });
r = await E.peInspect(inj, 'inj.exe');
ok(ids(r).includes('pei_cap_inject'), 'enjeksiyon kümesi yakalandı: ' + ids(r).join(','));
ok(r.apiCats.some((c) => c.id === 'inject' || /inject/i.test(c.id || c.name || '')), 'API kategorileri');

const big = await E.peInspect(makePE(fill(300), { 'kernel32.dll': ['ExitProcess'] }), 'a.exe');
ok(big.findings.every((f) => f.id && f.sev && f.title), 'bulgu biçimi');
const sc = await E.scanFile({ name: 'inj.exe', size: inj.length, data: inj }, { mode: 'normal' });
ok(sc && typeof sc.score === 'number', 'StatScan puanı (0-100) ayrıca alınabilir: ' + (sc && sc.score));
console.log(bad ? 'BAŞARISIZ ' + bad : 'TAMAM'); process.exit(bad ? 1 : 0);
