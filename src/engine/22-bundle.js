/* ---------- .NET tek dosya (single-file) paketi + duz overlay icindeki gomulu PE/ZIP (statik) ----------
   .NET 3.x-9 "single-file" apphost: imza + baslik konumu apphost icindedir, dosyalar (assembly, deps.json...) ek veride durur; v6+ girdileri Deflate ile sikistirilmis olabilir.
   Hicbir sey calistirilmaz. Cikarilan UYGULAMA assembly'leri (framework disi) tek tek taranir.
   YAPILMAYANLAR: NSIS/Inno/7z/RAR icerigi (LZMA/bzip2/RAR kodlayicisi yok), Nuitka onefile (zstd), AutoIt (sifreli betik) acilmaz; yalniz duz (sikistirilmamis) gomulu PE/ZIP kesilir. */
const NETB_SIG = [0x8b, 0x12, 0x02, 0xb9, 0x6a, 0x61, 0x20, 0x38, 0x72, 0x7b, 0x93, 0x02, 0x14, 0xd7, 0xa0, 0x32, 0x13, 0xf5, 0xb9, 0xe6, 0xef, 0xae, 0x33, 0x18, 0xee, 0x3b, 0x2d, 0xce, 0x24, 0xb3, 0x6a, 0xae];
const NETB_FW = /^(?:System|Microsoft|mscorlib|netstandard|WindowsBase|Presentation\w*|UIAutomation\w*|Accessibility|ReachFramework|DirectWriteForwarder|WindowsFormsIntegration)[\w.]*\.dll$/i;
function netBundleFind(u8) {
  if (u8.length < 64 || u8.length > 600e6) return -1; const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); let from = 8;
  for (let k = 0; k < 8; k++) {
    const i = u8.indexOf(0x8b, from); if (i < 0 || i + 32 > u8.length) return -1; from = i + 1; let m = true; for (let j = 1; j < 32; j++) if (u8[i + j] !== NETB_SIG[j]) { m = false; break; } if (!m) continue;
    const off = Number(dv.getBigInt64(i - 8, true)); if (off > 0 && off < u8.length - 24) return off;
  }
  return -1;
}
function netBundleParse(u8, h) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); let p = h; const need = (n) => { if (p + n > u8.length) throw new Error('sınır'); };
  const u32 = () => { need(4); const v = dv.getUint32(p, true); p += 4; return v; }; const i64 = () => { need(8); const v = Number(dv.getBigInt64(p, true)); p += 8; return v; };
  const str = () => { let len = 0, sh = 0; for (let k = 0; k < 5; k++) { need(1); const b = u8[p++]; len |= (b & 0x7f) << sh; if (!(b & 0x80)) break; sh += 7; } if (len < 0 || len > 1024) throw new Error('dize'); need(len); const s = td8.decode(u8.subarray(p, p + len)); p += len; return s; };
  const major = u32(), minor = u32(), count = dv.getInt32(p, true); p += 4; if (major < 1 || major > 20 || count < 1 || count > 4000) return null; const id = str(); if (major >= 2) { i64(); i64(); i64(); i64(); need(8); p += 8; }
  const files = []; for (let i = 0; i < count; i++) { const off = i64(), size = i64(); const csz = major >= 6 ? i64() : 0; need(1); const type = u8[p++]; const path = str(); if (off < 0 || size < 0 || off + (csz || size) > u8.length) return null; files.push({ off, size, csz, type, path }); }
  return { major, minor, id, files };
}
async function netBundleAnalyze(u8, info, F, children, st, depth, name) {
  const h = netBundleFind(u8); if (h < 0) return null; let b = null; try { b = netBundleParse(u8, h); } catch (e) { b = null; }
  if (!b) { F.push(mk('net_bundle_bad', 'info', 0, '.NET tek dosya paketi imzası var ama içindekiler tablosu okunamadı', 'Paket başlığı geçersiz veya desteklenmeyen sürümde; içerik taranamadı.', 'Dosyayı elle çıkarıp incele (ör. ILSpy / dotnet-bundle araçları).', [], 'obf', { basis: 'fact' })); return led('net_bundle', '.NET tek dosya paketi', 'partial', 'başlık okunamadı'); }
  const asm = b.files.filter((f) => f.type === 1), app = asm.filter((f) => !NETB_FW.test(f.path.split('/').pop())), nat = b.files.filter((f) => f.type === 2);
  info.netBundle = { ver: b.major + '.' + b.minor, files: b.files.length, assemblies: asm.length, appAssemblies: app.length, native: nat.length };
  F.push(mk('net_bundle', 'info', 1, '.NET tek dosya (single-file) uygulama paketi', 'Çalıştırılabilir dosya ' + b.files.length + ' dosyayı (' + asm.length + ' assembly, ' + app.length + ' uygulama assembly’si) içinde taşıyor. Uygulamaya ait assembly’ler çıkarılıp ayrıca taranıyor; hiçbir kod çalıştırılmadı.', 'Zararlı şüphesi varsa çıkan assembly’leri ayrıca incele.', app.slice(0, 6).map((f) => f.path + ' (' + f.size + ' B' + (f.csz ? ', sıkıştırılmış' : '') + ')'), 'obf', { basis: 'fact' }));
  const nonStd = nat.filter((f) => !/^(?:coreclr|clrjit|hostfxr|hostpolicy|clrgc|mscordaccore|mscordbi|System\.|Microsoft\.|api-ms-|ucrtbase|vcruntime|msvcp|concrt|libSystem|clretwrc|mscorrc|Microsoft)/i.test(f.path.split('/').pop())); if (nonStd.length) F.push(mk('net_bundle_native', 'low', 3, 'Pakette framework dışı yerel (native) dosya', 'Tek dosya paketinin içinde .NET çalışma zamanına ait olmayan yerel dosyalar var; JavaScript/IL analizinin göremediği kod çalıştırabilirler.', 'Bu dosyaları ayrıca tara.', nonStd.slice(0, 5).map((f) => f.path), 'pe', { basis: 'fact' }));
  const cfg = st.cfg; let n = 0, bytes = 0; if (cfg.parse && depth < cfg.depth) for (const f of app) {
    if (n >= 10 || st.stop) { if (n >= 10) limitHit(st, 'netbundle', '.NET paketinde çok uygulama assembly’si var; ilk 10’u tarandı.'); break; }
    const sz = f.csz || f.size; if (f.size > 40e6 || bytes + f.size > 120e6 || f.off + sz > u8.length) continue; let d = null;
    try { d = f.csz ? await inflateRaw(u8.subarray(f.off, f.off + f.csz), 40e6) : u8.subarray(f.off, f.off + f.size); } catch (e) { d = null; } if (!d || !d.length) { F.push(mk('net_bundle_fail', 'info', 0, 'Pakette açılamayan dosya: ' + f.path, 'Sıkıştırılmış girdi açılamadı; bu dosya taranmadı.', 'Elle çıkar.', [], 'obf', { basis: 'fact' })); continue; }
    n++; bytes += d.length; children.push(await scanBuffer(d, name + ' › ' + f.path, st, depth + 1));
  }
  return led('net_bundle', '.NET tek dosya paketi', 'done', b.files.length + ' dosya, ' + n + ' uygulama assembly’si çıkarılıp tarandı (statik)');
}
/* PE'nin dosyadaki uzunlugu: bolum tablosundan (gecersizse -1) */
function netPeEnd(u8, o, lim) {
  try { const dv = new DataView(u8.buffer, u8.byteOffset + o, Math.min(lim - o, 4096)); const pe = dv.getUint32(0x3c, true); if (pe < 0x40 || pe + 24 > dv.byteLength) return -1; const ns = dv.getUint16(pe + 6, true), os = dv.getUint16(pe + 20, true); let end = 0; const st0 = pe + 24 + os; if (ns < 1 || ns > 96) return -1; for (let i = 0; i < ns; i++) { const q = st0 + i * 40; if (q + 40 > dv.byteLength) return -1; const rp = dv.getUint32(q + 20, true), rs = dv.getUint32(q + 16, true); if (rp + rs > end) end = rp + rs; } return end > 0 && o + end <= lim ? end : -1; } catch (e) { return -1; }
}
/* duz (sikistirilmamis) overlay: icindeki PE ve ZIP'leri kesip tara (en cok 4) */
async function overlayCarve(u8, start, len, F, children, st, depth, name) {
  const cfg = st.cfg; if (!cfg.parse || depth >= cfg.depth || len < 256 || len > 400e6) return 0; const end = start + len; const sub = u8.subarray(start, end); const cands = [];
  for (const o of findAllMZ(sub, 0, 4)) cands.push({ o, k: 'pe' });
  for (let i = 0, from = 0; i < 4; i++) { const z = sub.indexOf(0x50, from); if (z < 0 || z + 30 > sub.length) break; from = z + 1; if (sub[z + 1] === 0x4b && sub[z + 2] === 3 && sub[z + 3] === 4 && sub[z + 4] >= 10 && sub[z + 4] <= 63) { cands.push({ o: z, k: 'zip' }); from = z + 4; } }
  cands.sort((a, b) => a.o - b.o); let n = 0; const shown = [];
  for (let i = 0; i < cands.length && n < 4 && !st.stop; i++) {
    const c = cands[i]; const nxt = i + 1 < cands.length ? cands[i + 1].o : sub.length; let size = nxt - c.o; if (c.k === 'pe') { const pe = netPeEnd(u8, start + c.o, end); if (pe > 0) size = Math.min(size, pe); } if (c.k === 'zip') size = sub.length - c.o; if (size < 128 || size > 100e6) continue;
    n++; shown.push((c.k === 'pe' ? 'PE' : 'ZIP') + ' @0x' + (start + c.o).toString(16) + ' (' + size + ' B)'); children.push(await scanBuffer(u8.slice(start + c.o, start + c.o + size), name + ' › overlay ' + (c.k === 'pe' ? 'PE' : 'ZIP') + ' #' + n, st, depth + 1));
  }
  if (n) F.push(mk('pe_overlay_carved', 'info', 1, 'Overlay içinde gömülü ' + n + ' dosya bulundu ve tarandı', 'Dosyanın sonuna eklenmiş sıkıştırılmamış PE/ZIP verileri ayrı dosya olarak kesilip taranıyor. Sıkıştırılmış/şifreli gömülü veriler bu yolla görünmez.', 'Çocuk dosya bulgularına bak.', shown, 'arch', { basis: 'fact' }));
  return n;
}
