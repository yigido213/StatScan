/* PE Inspector (peInspect): bir Windows PE dosyasinin (exe/dll/sys) yapisini okur.
 * Dosya CALISTIRILMAZ, ag istegi YAPILMAZ, dosya degistirilmez. Yeniden yazilan sey yok: mevcut parsePE/peDirs/peResources/peVersion/
 * peManifest/peTls/peForwarders/peDelayImports/peChecksum/overlayKind/packAudit yardimcilari kullanilir (10-pe-ext.js, 104-sectools.js).
 * Zararlilik puani BU dosyada hesaplanmaz: arayuz StatScan taramasinin 0-100 puanini gosterir (scanFile). Burada yalnizca
 * YAPISAL gozlemler ve API YETENEK kumeleri vardir. Yetenek = “bu API'ler import edilmis”; davranis kaniti DEGILDIR (oyunlar, hata ayiklayicilar,
 * antivirus ve yukleyiciler de ayni API'leri kullanir). */
const PEI_MACHINE = { 0x14c: 'x86 (i386)', 0x8664: 'x64 (AMD64)', 0x1c0: 'ARM', 0x1c4: 'ARM Thumb-2', 0xaa64: 'ARM64', 0x200: 'IA-64', 0x0: 'Belirtilmemiş' };
const PEI_SUBSYS = { 1: 'Native (sürücü)', 2: 'Windows GUI', 3: 'Windows konsol', 5: 'OS/2 konsol', 7: 'POSIX konsol', 9: 'Windows CE', 10: 'EFI uygulaması', 11: 'EFI boot sürücüsü', 12: 'EFI runtime sürücüsü', 13: 'EFI ROM', 14: 'Xbox', 16: 'Windows boot uygulaması' };
const PEI_DLLCHAR = [[0x20, 'HIGH_ENTROPY_VA'], [0x40, 'DYNAMIC_BASE (ASLR)'], [0x80, 'FORCE_INTEGRITY'], [0x100, 'NX_COMPAT (DEP)'], [0x200, 'NO_ISOLATION'], [0x400, 'NO_SEH'], [0x800, 'NO_BIND'], [0x1000, 'APPCONTAINER'], [0x2000, 'WDM_DRIVER'], [0x4000, 'GUARD_CF (CFG)'], [0x8000, 'TERMINAL_SERVER_AWARE']];
const PEI_FILECHAR = [[0x1, 'RELOCS_STRIPPED'], [0x2, 'EXECUTABLE_IMAGE'], [0x20, 'LARGE_ADDRESS_AWARE'], [0x100, '32BIT_MACHINE'], [0x200, 'DEBUG_STRIPPED'], [0x1000, 'SYSTEM'], [0x2000, 'DLL']];
const PEI_DIRS = ['Export', 'Import', 'Resource', 'Exception', 'Security (imza)', 'BaseReloc', 'Debug', 'Architecture', 'GlobalPtr', 'TLS', 'LoadConfig', 'BoundImport', 'IAT', 'DelayImport', 'CLR (.NET)', 'Ayrılmış'];
/* API kategorileri (yalnizca gosterim); adlar A/W soneksiz yazilir, her ikisi de eslesir */
const PEI_CATS = [
  { id: 'inject', label: 'Süreç / bellek müdahalesi', apis: ['OpenProcess', 'VirtualAllocEx', 'VirtualProtectEx', 'WriteProcessMemory', 'ReadProcessMemory', 'CreateRemoteThread', 'CreateRemoteThreadEx', 'NtCreateThreadEx', 'RtlCreateUserThread', 'QueueUserAPC', 'NtQueueApcThread', 'SetThreadContext', 'GetThreadContext', 'NtSetContextThread', 'NtUnmapViewOfSection', 'ZwUnmapViewOfSection', 'NtWriteVirtualMemory', 'NtReadVirtualMemory', 'NtAllocateVirtualMemory', 'NtMapViewOfSection', 'SuspendThread', 'ResumeThread', 'NtResumeThread'] },
  { id: 'shell', label: 'Program / komut çalıştırma', apis: ['CreateProcess', 'CreateProcessAsUser', 'CreateProcessWithLogon', 'CreateProcessWithToken', 'ShellExecute', 'ShellExecuteEx', 'WinExec', 'system', '_wsystem', '_spawnl', '_execl'] },
  { id: 'dyn', label: 'Dinamik API çözme', apis: ['LoadLibrary', 'LoadLibraryEx', 'GetProcAddress', 'LdrLoadDll', 'LdrGetProcedureAddress', 'GetModuleHandle', 'GetModuleHandleEx', 'VirtualAlloc', 'VirtualProtect'] },
  { id: 'net', label: 'Ağ / internet', apis: ['InternetOpen', 'InternetOpenUrl', 'InternetConnect', 'InternetReadFile', 'InternetWriteFile', 'HttpOpenRequest', 'HttpSendRequest', 'URLDownloadToFile', 'URLDownloadToCacheFile', 'WinHttpOpen', 'WinHttpConnect', 'WinHttpSendRequest', 'WinHttpReadData', 'WSAStartup', 'WSASocket', 'socket', 'connect', 'WSAConnect', 'bind', 'listen', 'accept', 'send', 'recv', 'sendto', 'recvfrom', 'gethostbyname', 'getaddrinfo', 'DnsQuery', 'URLOpenStream', 'FtpPutFile'] },
  { id: 'reg', label: 'Kayıt defteri', apis: ['RegOpenKeyEx', 'RegCreateKeyEx', 'RegSetValueEx', 'RegDeleteKey', 'RegDeleteValue', 'RegQueryValueEx', 'RegSetKeyValue', 'RegCreateKey', 'RegSaveKey', 'NtSetValueKey'] },
  { id: 'svc', label: 'Servis / zamanlama', apis: ['OpenSCManager', 'CreateService', 'StartService', 'ChangeServiceConfig', 'ControlService', 'DeleteService', 'StartServiceCtrlDispatcher', 'RegisterServiceCtrlHandler', 'NetScheduleJobAdd'] },
  { id: 'hook', label: 'Klavye / fare / pano dinleme', apis: ['SetWindowsHookEx', 'CallNextHookEx', 'GetAsyncKeyState', 'GetKeyState', 'GetKeyboardState', 'RegisterRawInputDevices', 'GetRawInputData', 'GetForegroundWindow', 'GetWindowText', 'OpenClipboard', 'GetClipboardData', 'SetClipboardData', 'AddClipboardFormatListener', 'SetClipboardViewer', 'keybd_event', 'mouse_event', 'SendInput'] },
  { id: 'screen', label: 'Ekran görüntüsü', apis: ['BitBlt', 'StretchBlt', 'PrintWindow', 'GetDC', 'GetWindowDC', 'CreateCompatibleDC', 'CreateCompatibleBitmap', 'GetDesktopWindow'] },
  { id: 'crypto', label: 'Şifreleme / DPAPI', apis: ['CryptEncrypt', 'CryptDecrypt', 'CryptAcquireContext', 'CryptCreateHash', 'CryptGenKey', 'CryptImportKey', 'CryptGenRandom', 'BCryptEncrypt', 'BCryptDecrypt', 'BCryptGenerateSymmetricKey', 'BCryptOpenAlgorithmProvider', 'CryptUnprotectData', 'CryptProtectData', 'CryptUnprotectMemory'] },
  { id: 'dbg', label: 'Hata ayıklama / analiz algılama', apis: ['IsDebuggerPresent', 'CheckRemoteDebuggerPresent', 'NtQueryInformationProcess', 'ZwQueryInformationProcess', 'NtSetInformationThread', 'OutputDebugString', 'DebugActiveProcess', 'NtQuerySystemInformation', 'IsProcessorFeaturePresent', 'GetCursorPos'] },
  { id: 'priv', label: 'Yetki / token', apis: ['OpenProcessToken', 'AdjustTokenPrivileges', 'LookupPrivilegeValue', 'DuplicateTokenEx', 'ImpersonateLoggedOnUser', 'SetTokenInformation', 'RtlAdjustPrivilege', 'NtAdjustPrivilegesToken', 'LogonUser'] },
  { id: 'recon', label: 'Sistem bilgisi toplama', apis: ['GetComputerName', 'GetUserName', 'GetSystemInfo', 'GlobalMemoryStatusEx', 'GetVolumeInformation', 'GetAdaptersInfo', 'GetAdaptersAddresses', 'GetLogicalDriveStrings', 'GetKeyboardLayout', 'GetSystemDefaultLangID', 'IsWow64Process', 'RtlGetVersion', 'GetVersionEx'] },
  { id: 'file', label: 'Dosya sistemi (silme / taşıma / gezinme)', apis: ['FindFirstFile', 'FindNextFile', 'MoveFileEx', 'MoveFile', 'DeleteFile', 'SetFileAttributes', 'RemoveDirectory', 'CopyFile', 'CreateDirectory', 'SetFileTime', 'NtDeleteFile'] }
];
/* yetenek kumeleri: her grup icin EN AZ BIR API gerekir (A/W sonekleri otomatik) */
const PEI_CAPS = [
  { id: 'inject', sev: 'high', cat: 'inject', title: 'Başka bir sürece kod yazıp çalıştırabilecek API kümesi', groups: [['VirtualAllocEx', 'NtAllocateVirtualMemory'], ['WriteProcessMemory', 'NtWriteVirtualMemory'], ['CreateRemoteThread', 'CreateRemoteThreadEx', 'NtCreateThreadEx', 'RtlCreateUserThread', 'QueueUserAPC', 'NtQueueApcThread', 'SetThreadContext']], why: 'Uzak sürece bellek ayırma + yazma + iş parçacığı başlatma birlikte import edilmiş: kod enjeksiyonunun klasik üçlüsü. Hata ayıklayıcılar, antivirüsler, oyun yardımcıları ve hileler de bunu kullanır; tek başına kanıt değil, yetenektir.', act: 'Dosyanın kaynağını doğrula; dinamik analizde hedef süreç ve yazılan veriyi izle.' },
  { id: 'hollow', sev: 'high', cat: 'inject', title: 'Süreç oyma (process hollowing) API kalıbı', groups: [['CreateProcess', 'CreateProcessInternal'], ['NtUnmapViewOfSection', 'ZwUnmapViewOfSection'], ['WriteProcessMemory', 'NtWriteVirtualMemory'], ['SetThreadContext', 'NtSetContextThread'], ['ResumeThread', 'NtResumeThread']], why: 'Süreç oluştur → bellekten ayır → yaz → bağlamı değiştir → sürdür dizisinin tüm API’leri import edilmiş (zararlıların meşru bir sürecin içine saklanma tekniği).', act: 'Sandbox’ta çalıştırıp oluşan alt süreci ve bellek içeriğini dök (EXE Dumper).' },
  { id: 'keylog', sev: 'med', cat: 'hook', title: 'Klavye dinleme API kümesi', groups: [['SetWindowsHookEx'], ['GetAsyncKeyState', 'GetKeyboardState', 'GetRawInputData', 'RegisterRawInputDevices']], why: 'Küresel klavye kancası ve tuş durumu okuma birlikte var. Makro/erişilebilirlik araçları, oyun bindirmeleri ve kısayol yöneticileri de böyledir.', act: 'Program adı ve kaynağı bu işlevi gerektiriyor mu diye bak.' },
  { id: 'dlexec', sev: 'med', cat: 'net', title: 'İndir ve çalıştır API kalıbı', groups: [['URLDownloadToFile', 'URLDownloadToCacheFile'], ['ShellExecute', 'ShellExecuteEx', 'WinExec', 'CreateProcess']], why: 'İnternetten dosya indiren ve program başlatan API’ler birlikte var. Güncelleyiciler ve yükleyiciler meşru olarak yapar; indirici (downloader) zararlıların da temel kalıbıdır.', act: 'IOC Extractor ile gömülü adresleri çıkar; neyin indirildiğini sandbox’ta gözle.' },
  { id: 'dpapi', sev: 'low', cat: 'crypto', title: 'Tarayıcı/parola kasası verisini çözebilecek API (DPAPI) + ağ', groups: [['CryptUnprotectData'], ['InternetOpen', 'InternetConnect', 'HttpSendRequest', 'WinHttpOpen', 'WinHttpSendRequest', 'send', 'WSASend', 'connect', 'WSAConnect']], why: 'Windows DPAPI çözümü ve ağ erişimi birlikte. Tarayıcılar ve parola yöneticileri meşru kullanır; bilgi çalıcıların da yöntemidir.', act: 'Dosya bir tarayıcı/parola yöneticisi değilse şüpheli say.' },
  { id: 'ransom', sev: 'low', cat: 'crypto', title: 'Dosya gezip şifreleyebilecek API kalıbı', groups: [['CryptEncrypt', 'BCryptEncrypt', 'CryptGenKey', 'CryptImportKey', 'BCryptGenerateSymmetricKey'], ['FindFirstFile', 'FindNextFile'], ['MoveFileEx', 'MoveFile', 'DeleteFile', 'SetFileAttributes']], why: 'Şifreleme + dosya gezintisi + taşıma/silme birlikte import edilmiş (fidye yazılımı kalıbı). Yedekleme, sıkıştırma ve güvenlik araçları da benzer görünür.', act: 'Şüphe varsa yalnızca yalıtılmış ortamda çalıştır.' },
  { id: 'clip', sev: 'low', cat: 'hook', title: 'Pano izleme ve değiştirme API kümesi', groups: [['OpenClipboard'], ['GetClipboardData'], ['SetClipboardData'], ['AddClipboardFormatListener', 'SetClipboardViewer']], why: 'Pano değişikliğini dinleyip içeriği değiştirebilecek API’ler var (kripto cüzdan adresi değiştiren “clipper” kalıbı; pano yöneticileri de böyledir).', act: 'Pano yöneticisi değilse dikkat et.' },
  { id: 'persist', sev: 'info', cat: 'svc', title: 'Kalıcılık kurabilecek API’ler (kayıt defteri yazma + servis)', groups: [['RegSetValueEx', 'RegCreateKeyEx', 'RegSetKeyValue'], ['CreateService', 'ChangeServiceConfig']], why: 'Kayıt defterine yazma ve servis oluşturma API’leri birlikte var. Yükleyiciler ve yönetim araçları için olağandır.', act: 'Startup / Persistence Scanner ile kurulum sonrası yeni girişleri karşılaştır.' },
  { id: 'screen', sev: 'info', cat: 'screen', title: 'Ekran görüntüsü alabilecek API kümesi', groups: [['BitBlt', 'StretchBlt', 'PrintWindow'], ['GetDC', 'GetWindowDC', 'CreateCompatibleDC'], ['GetDesktopWindow', 'CreateCompatibleBitmap']], why: 'Ekranı bit eşlem olarak yakalayan API’ler var; ekran kaydediciler, oyunlar ve uzaktan yardım araçlarında yaygın.', act: '' },
  { id: 'priv', sev: 'info', cat: 'priv', title: 'Yetki yükseltme / token API’leri', groups: [['OpenProcessToken'], ['AdjustTokenPrivileges', 'RtlAdjustPrivilege'], ['LookupPrivilegeValue']], why: 'Süreç jeton ayrıcalıklarını değiştirebilen API’ler var (ör. SeDebugPrivilege alma). Sistem araçlarında olağandır.', act: '' }
];
const PEI_SIDELOAD = typeof SIDELOAD !== 'undefined' ? SIDELOAD : new Set();
const PEI_BADPDB = /(?:stealer|keylog|ransom|botnet|crypter|grabber|rat[-_ ]?client|backdoor|exploit|inject(?:or)?|miner|ddos|payload|trojan|clipper|spyware|dropper)/i;
function peiRol32(v, n) { n &= 31; return ((v << n) | (v >>> ((32 - n) & 31))) >>> 0; }
/* Rich header: derleyici/baglayici kunyesi. Doner null | { entries, key, hash, ok } (ok: sagalama toplami tutarli mi) */
function peiRich(u8, p) {
  const lim = Math.min(p.peOff, u8.length); if (lim < 0x90) return null; const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let r = -1; for (let i = 0x80; i + 8 <= lim; i += 4) if (dv.getUint32(i, true) === 0x68636952) r = i; if (r < 0) return null;
  const key = dv.getUint32(r + 4, true); let d = -1; for (let i = r - 4; i >= 0x40; i -= 4) if (((dv.getUint32(i, true) ^ key) >>> 0) === 0x536e6144) { d = i; break; }
  if (d < 0 || (r - d - 16) % 8 !== 0 || r - d - 16 > 8 * 400) return null;
  const entries = []; let ck = d >>> 0; for (let i = 0; i < d; i++) { if (i >= 0x3c && i < 0x40) continue; ck = (ck + peiRol32(u8[i], i)) >>> 0; }
  for (let i = d + 16; i + 8 <= r; i += 8) { const cid = (dv.getUint32(i, true) ^ key) >>> 0, cnt = (dv.getUint32(i + 4, true) ^ key) >>> 0; entries.push({ prod: cid >>> 16, build: cid & 0xffff, count: cnt }); ck = (ck + peiRol32(cid, cnt)) >>> 0; }
  const clear = new Uint8Array(r - d); const cd = new DataView(clear.buffer); for (let i = 0; i < clear.length; i += 4) cd.setUint32(i, (dv.getUint32(d + i, true) ^ key) >>> 0, true);
  return { entries, key: '0x' + key.toString(16), hash: md5(clear), ok: ck === key };
}
/* CodeView (PDB) yolu: Debug dizini girdileri (28 bayt) */
function peiPdb(u8, p, D) {
  const dd = D.dd(6); if (!dd.rva || !dd.size) return null; let o = peRva2Off(p, u8, dd.rva); if (o < 0) return null;
  for (let i = 0; i < Math.min(16, Math.floor(dd.size / 28)) && o + 28 <= u8.length; i++, o += 28) {
    const type = D.dv.getUint32(o + 12, true), size = D.dv.getUint32(o + 16, true), raw = D.dv.getUint32(o + 24, true); if (type !== 2 || size < 24) continue;
    if (raw + 24 > u8.length || u8[raw] !== 0x52 || u8[raw + 1] !== 0x53 || u8[raw + 2] !== 0x44 || u8[raw + 3] !== 0x53) continue;
    let e = raw + 24; while (e < u8.length && u8[e] && e - raw < 400) e++; return { path: td8.decode(u8.subarray(raw + 24, e)), age: D.dv.getUint32(raw + 20, true), guid: hex(u8.subarray(raw + 4, raw + 20)) };
  }
  return null;
}
function peiSniff(u8, o, n) {
  if (o < 0 || o + 4 > u8.length) return ''; const A = (s) => ascii(u8, o, o + s.length) === s;
  if (u8[o] === 0x4d && u8[o + 1] === 0x5a) return 'PE'; if (A('PK\x03\x04')) return 'ZIP'; if (A('Rar!')) return 'RAR'; if (A('7z\xbc\xaf')) return '7z'; if (A('\x89PNG')) return 'PNG'; if (A('GIF8')) return 'GIF';
  if (u8[o] === 0xff && u8[o + 1] === 0xd8) return 'JPEG'; if (A('MSCF')) return 'CAB'; if (u8[o] === 0x1f && u8[o + 1] === 0x8b) return 'GZIP'; if (A('\x7fELF')) return 'ELF'; if (A('%PDF')) return 'PDF'; if (A('RIFF')) return 'RIFF';
  if (u8[o] === 0 && u8[o + 1] === 0 && u8[o + 2] === 1 && u8[o + 3] === 0) return 'ICO'; if (A('BM') && n > 20) return 'BMP'; return '';
}
async function peInspect(u8, name, opts) {
  opts = opts || {}; const now = opts.now || Date.now(); const out = { name, kind: 'notpe', size: u8.length, findings: [], limits: [] };
  const F = (id, sev, title, why, act) => out.findings.push({ id, sev, title, why: why || '', act: act || '' });
  let p = null; if (u8.length > 64 && u8[0] === 0x4d && u8[1] === 0x5a) { try { p = parsePE(u8); } catch (e) { p = null; } }
  if (!p) return out;
  let D; try { D = peDirs(u8, p); } catch (e) { out.kind = 'broken'; out.limits.push('Veri dizinleri okunamadı: ' + String(e && e.message || e).slice(0, 80)); return out; }
  out.kind = p.clr ? 'dotnet' : 'pe'; const dv = D.dv; const oh = p.peOff + 24; const base = baseName(name || ''); const bnl = base.replace(/\.[^.]*$/, '').toLowerCase();
  const fch = dv.getUint16(p.peOff + 22, true); const fmtSz = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? (n / 1024).toFixed(1) + ' KB' : n + ' B';
  /* ---- ozet ---- */
  const secOf = (rva) => p.sections.find((s) => rva >= s.va && rva < s.va + Math.max(s.vsize, s.rsize));
  const epSec = p.ep ? secOf(p.ep) : null; const epOff = p.ep ? peRva2Off(p, u8, p.ep) : -1;
  out.header = {
    machine: PEI_MACHINE[p.machine] || '0x' + p.machine.toString(16), is64: p.is64, dll: p.dll, subsystem: PEI_SUBSYS[p.subsystem] || String(p.subsystem), kindLabel: p.clr ? '.NET (yönetilen) derleme' : p.is64 ? 'PE32+ (64 bit)' : 'PE32 (32 bit)',
    time: p.ts, timeIso: p.ts ? new Date(p.ts * 1000).toISOString().slice(0, 19).replace('T', ' ') + ' UTC' : '', entryRva: p.ep, entrySection: epSec ? epSec.name : '', entryOffset: epOff >= 0 ? epOff : null,
    entryBytes: epOff >= 0 ? hex(u8.subarray(epOff, Math.min(u8.length, epOff + 16))).replace(/(..)(?=.)/g, '$1 ') : '', imageBase: '0x' + D.base.toString(16), sizeOfImage: D.sizeOfImage, sizeOfHeaders: p.sizeOfHeaders,
    linker: dv.getUint8(oh + 2) + '.' + dv.getUint8(oh + 3), os: dv.getUint16(oh + 40, true) + '.' + dv.getUint16(oh + 42, true), subsys: dv.getUint16(oh + 48, true) + '.' + dv.getUint16(oh + 50, true),
    checksum: dv.getUint32(p.chkOff, true), fileChar: PEI_FILECHAR.filter((x) => fch & x[0]).map((x) => x[1]), dllChar: PEI_DLLCHAR.filter((x) => p.dllChar & x[0]).map((x) => x[1]), signed: !!p.signed, signSize: p.certSize || 0
  };
  /* ---- ozetler ---- */
  out.hashes = { sha256: await digest('SHA-256', u8), sha1: await digest('SHA-1', u8) }; if (u8.length <= 64e6) out.hashes.md5 = md5(u8);
  const parts = []; for (const [dll, fns] of p.imports) { const b = dll.replace(/\.(dll|ocx|sys)$/i, ''); for (const f of fns) parts.push(b + '.' + (f[0] === '#' ? 'ord' + f.slice(1) : f.toLowerCase())); }
  out.hashes.imphash = parts.length ? md5(strBytes(parts.join(','))) : '';
  /* ---- bolumler ---- */
  out.sections = p.sections.map((s) => { const x = !!(s.ch & 0x20000000), w = !!(s.ch & 0x80000000), r = !!(s.ch & 0x40000000); const pk = typeof PACKER_SEC !== 'undefined' ? PACKER_SEC.find((q) => q[0].test(s.name)) : null; return { name: s.name, va: s.va, vsize: s.vsize, rptr: s.rptr, rsize: s.rsize, ent: +s.ent.toFixed(2), perms: (r ? 'R' : '-') + (w ? 'W' : '-') + (x ? 'X' : '-'), x, w, std: PK_STD_SEC.test(s.name), packer: pk ? pk[1] : '', discard: !!(s.ch & 0x02000000), shared: !!(s.ch & 0x10000000) }; });
  out.dirs = []; for (let i = 0; i < 16; i++) { const d = D.dd(i); if (d.rva || d.size) out.dirs.push({ idx: i, name: PEI_DIRS[i], rva: d.rva, size: d.size }); }
  /* ---- importlar ---- */
  const apis = new Set(); const imp = []; let nImp = 0, nOrd = 0;
  for (const [dll, fns] of p.imports) { imp.push({ dll, count: fns.length, fns: fns.slice(0, 600), delay: false }); nImp += fns.length; for (const f of fns) { apis.add(f.toLowerCase()); if (f[0] === '#') nOrd++; } }
  let dly = new Map(); try { peDelayImports(u8, p, D, dly); } catch (e) { dly = new Map(); }
  for (const [dll, fns] of dly) { imp.push({ dll, count: fns.length, fns: fns.slice(0, 600), delay: true }); for (const f of fns) apis.add(f.toLowerCase()); }
  out.imports = imp; out.importCount = nImp; out.ordinalCount = nOrd; out.delayCount = [...dly.values()].reduce((a, v) => a + v.length, 0);
  const has = (n) => { n = n.toLowerCase(); return apis.has(n) || apis.has(n + 'a') || apis.has(n + 'w'); };
  out.apiCats = []; for (const c of PEI_CATS) { const hit = c.apis.filter(has); if (hit.length) out.apiCats.push({ id: c.id, label: c.label, apis: hit }); }
  /* ---- exportlar ---- */
  let fw = { n: 0, fw: [] }; try { fw = peForwarders(u8, p, D); } catch (e) { fw = { n: 0, fw: [] }; }
  out.exports = { count: Math.max(fw.n, p.exports.length), names: p.exports.slice(0, 300), forwarders: fw.fw.slice(0, 40), forwarderCount: fw.fw.length };
  /* ---- kaynaklar ---- */
  let res = null; try { res = peResources(u8, p, D); } catch (e) { res = null; }
  out.resources = null;
  if (res) {
    const byType = {}; for (const r of res) { const k = typeof r.type === 'number' ? (RT_NAMES[r.type] || 'TYPE_' + r.type) : String(r.type); byType[k] = (byType[k] || 0) + 1; }
    const big = res.filter((r) => r.off >= 0 && r.size >= 512).sort((a, b) => b.size - a.size).slice(0, 8).map((r) => ({ type: typeof r.type === 'number' ? (RT_NAMES[r.type] || 'TYPE_' + r.type) : String(r.type), name: String(r.name), size: r.size, ent: r.off + r.size <= u8.length ? +entropy(u8, r.off, Math.min(u8.length, r.off + Math.min(r.size, 4e6))).toFixed(2) : 0, magic: peiSniff(u8, r.off, r.size) }));
    out.resources = { count: res.length, types: byType, big, version: null, manifest: null };
    try { out.resources.version = peVersion(u8, res); } catch (e) { /* yoksay */ } try { out.resources.manifest = peManifest(u8, res); } catch (e) { /* yoksay */ }
  }
  /* ---- TLS / PDB / Rich / overlay ---- */
  let tls = []; try { tls = peTls(u8, p, D); } catch (e) { tls = []; } out.tls = tls.map((x) => '0x' + x.toString(16));
  try { out.pdb = peiPdb(u8, p, D); } catch (e) { out.pdb = null; }
  try { out.rich = peiRich(u8, p); } catch (e) { out.rich = null; }
  if (p.overlay > 0) { const ov = overlayKind(u8, u8.length - p.overlay, p.certOff, p.certSize); out.overlay = { size: p.overlay, kind: ov.kind, label: ov.label || '' }; } else out.overlay = null;
  /* ---- paketleme (mevcut denetim) ---- */
  try { const pk = await packAudit(u8, name, {}); out.pack = { level: pk.level, score: pk.score, tools: pk.tools.map((t) => ({ name: t.name, cat: t.cat, evidence: t.evidence, hint: t.hint || '' })), evidence: pk.evidence.map((e) => ({ title: e.title, why: e.why, kind: e.kind })) }; } catch (e) { out.pack = null; out.limits.push('Paketleme denetimi çalışmadı'); }
  /* ======== bulgular ======== */
  const now1 = Math.floor(now / 1000);
  if (p.ts === 0) F('pei_ts_zero', 'info', 'Derleme zamanı boş (0)', 'Zaman damgası sıfır: tekrarlanabilir (reproducible) derlemelerde ya da elle temizlenmiş dosyalarda görülür.', '');
  else if (p.ts > now1 + 86400) F('pei_ts_future', 'med', 'Derleme zamanı gelecekte (' + out.header.timeIso + ')', 'Başlıktaki tarih bugünden ileri: elle değiştirilmiş (zaman damgası sahteciliği) ya da saati bozuk bir derleme olabilir.', 'Dosyanın başka kaynaklardan görülme tarihiyle karşılaştır.');
  else if (p.ts < 694224000) F('pei_ts_old', 'low', 'Derleme zamanı 1992’den önce', 'Tarih Windows NT öncesine denk geliyor: damga elle ayarlanmış olabilir.', '');
  if (out.header.checksum) { try { if (u8.length < 400e6) { const real = peChecksum(u8, p.chkOff); out.header.checksumReal = real; if (real !== out.header.checksum) F('pei_chk', 'low', 'PE sağlama toplamı dosyayla uyuşmuyor', 'Başlıkta 0x' + out.header.checksum.toString(16) + ', hesaplanan 0x' + real.toString(16) + '. Bağlayıcı sonrası yama, imza ekleme ya da elle düzenleme sonucu olabilir; birçok meşru dosyada da yoktur.', ''); } } catch (e) { /* yoksay */ } }
  if (p.ep && !epSec) { if (p.ep < p.sizeOfHeaders) F('pei_ep_hdr', 'med', 'Giriş noktası PE başlığının içinde', 'Program başlangıcı bölümlerin değil başlıkların içinde: özel hazırlanmış/bozulmuş PE belirtisi.', 'PE editörde AddressOfEntryPoint’i incele.'); else F('pei_ep_out', 'med', 'Giriş noktası hiçbir bölümde değil', 'EntryPoint RVA 0x' + p.ep.toString(16) + ' bölümlerin dışında: paketleyici/koruyucu ya da bozuk dosya.', 'Paketleme göstergelerine bak.'); }
  else if (epSec && !p.clr) { const i = p.sections.indexOf(epSec); if (!(epSec.ch & 0x20000000)) F('pei_ep_nx', 'med', 'Giriş noktası çalıştırılabilir olmayan bölümde (' + epSec.name + ')', 'Normal derleyiciler giriş noktasını bir kod bölümüne koyar.', 'Dosya paketli olabilir; paketleme göstergelerine bak.'); else if (i === p.sections.length - 1 && p.sections.length > 2) F('pei_ep_last', 'low', 'Giriş noktası SON bölümde (' + epSec.name + ')', 'Programın başlangıcı son bölümde: paketleyici kalıbı (kendi kendini açan kod sona eklenir).', ''); else if (!/^(?:\.text|CODE|\.code|\.itext|\.textbss|INIT|PAGE)$/i.test(epSec.name) && i > 0) F('pei_ep_odd', 'low', 'Giriş noktası olağandışı bölümde (' + epSec.name + ')', 'Normalde .text/CODE gibi bir kod bölümünde olur.', ''); }
  const rwx = out.sections.filter((s) => s.x && s.w); if (rwx.length) F('pei_rwx', 'low', 'Hem yazılabilir hem çalıştırılabilir bölüm', rwx.map((s) => s.name).join(', ') + ' — kendini açan/değiştiren kod bu izni ister; bazı eski derleyiciler de böyle üretir.', '');
  const hi = out.sections.filter((s) => s.ent >= 7.2 && s.rsize > 4096); if (hi.length) F('pei_entropy', 'low', 'Yüksek entropili bölüm', hi.map((s) => s.name + ' (' + s.ent + ')').join(', ') + ' — sıkıştırılmış/şifrelenmiş veri ya da kod (kaynak, kurulum verisi de olabilir).', 'Paketleme göstergelerine ve kaynak listesine bak.');
  const bn = p.sections.filter((s) => /[^\x20-\x7e]/.test(s.name) || !s.name); if (bn.length) F('pei_secname', 'low', 'Bölüm adlarında yazdırılamayan karakter ya da boş ad', bn.map((s) => JSON.stringify(s.name)).join(', '), '');
  const rs = p.sections.filter((s) => s.rsize).slice().sort((a, b) => a.rptr - b.rptr); const ov = []; for (let i = 1; i < rs.length; i++) if (rs[i].rptr < rs[i - 1].rptr + rs[i - 1].rsize) ov.push(rs[i - 1].name + ' ∩ ' + rs[i].name); if (ov.length) F('pei_secoverlap', 'low', 'Üst üste binen bölüm verileri', ov.join(', ') + ' — ayrıştırıcıları şaşırtmak için kullanılan bir bozma tekniği olabilir.', '');
  const tr = p.sections.filter((s) => s.rsize && s.rptr + s.rsize > u8.length + 0x200); if (tr.length) F('pei_trunc', 'low', 'Bölümler dosya sonunu aşıyor', tr.map((s) => s.name).join(', ') + ' — kesilmiş indirme ya da bilerek bozulmuş başlık.', 'Dosyanın eksiksiz indiğini doğrula.');
  if (p.sections.length > 14) F('pei_nsec', 'info', p.sections.length + ' bölüm', 'Bölüm sayısı olağandan fazla (paketleyici/koruyucular çok bölüm ekleyebilir).', '');
  if (!p.clr && !p.dll && p.machine === 0x8664 && !(p.dllChar & 0x40)) F('pei_noaslr', 'info', 'ASLR (DYNAMIC_BASE) kapalı', 'Modern 64 bit programlar genellikle ASLR ile derlenir; kapalıysa eski ya da özel bir derleyici/koruyucu olabilir.', '');
  if (!p.clr && !(p.dllChar & 0x100) && p.subsystem !== 1) F('pei_nodep', 'info', 'DEP (NX_COMPAT) işaretli değil', 'Veri bölgelerinde kod çalıştırmayı engelleyen bayrak kapalı; eski derleyicilerde yaygındır.', '');
  const odd = tls.filter((r) => { const s = secOf(r); return !s || !(s.ch & 0x20000000); }); if (odd.length) F('pei_tls_odd', 'med', 'TLS geri çağırımı çalıştırılabilir olmayan bölgede', 'En az bir TLS geri çağırım adresi (' + odd.map((x) => '0x' + x.toString(16)).join(', ') + ') kod bölgesinin dışında: giriş noktasından önce çalışan gizli kod olabilir.', 'Hata ayıklayıcıda TLS geri çağırımlarına gir.');
  else if (tls.length) F('pei_tls', 'info', tls.length + ' TLS geri çağırımı var', 'Giriş noktasından önce çalışan kod. Normal derleyiciler de üretir; analiz karşıtı kodlar da buraya yerleşir.', 'Hata ayıklayıcıda bunlara da kesme noktası koy.');
  const refl = p.exports.find((x) => /^_?reflectiveloader/i.test(x)); if (refl) F('pei_reflective', 'high', 'Yansıtmalı yükleyici (ReflectiveLoader) export’u', '“' + refl + '” export’u: DLL’in belleğe kendini yükleyebilmesi için kullanılan, sızma araçlarında (Metasploit/Cobalt Strike türevleri) tipik bir işlev.', 'DLL’i yalnızca yalıtılmış ortamda incele.');
  if (p.dll && PEI_SIDELOAD.has(bnl) && !p.signed) { const proxy = fw.fw.length >= 3 && fw.fw.length >= fw.n * 0.6; F('pei_sideload', proxy ? 'high' : 'med', proxy ? 'Sistem DLL’ini taklit eden vekil (proxy) DLL' : 'Sistem DLL adını taşıyan imzasız DLL', '“' + base + '” sık kötüye kullanılan bir sistem DLL adı ve imzası yok' + (proxy ? '; ayrıca ' + fw.fw.length + ' export gerçek DLL’e yönlendiriliyor.' : '.') + ' Oyun/araç eklentileri de aynı adı meşru kullanabilir.', 'DLL’in hangi uygulamanın klasöründe durduğuna bak.'); }
  if (out.rich) { if (!out.rich.ok) F('pei_rich_bad', 'low', 'Rich header sağlama toplamı tutarsız', 'Rich header’ın şifreleme anahtarı dosyanın DOS başlığı + kayıtlarıyla uyuşmuyor: başlık sonradan değiştirilmiş (yama, sahte Rich header ya da paketleyici) olabilir.', ''); }
  if (out.pdb && PEI_BADPDB.test(out.pdb.path)) F('pei_pdb', 'low', 'PDB yolunda dikkat çekici sözcük', 'Derleme yolu: ' + out.pdb.path + ' — geliştiricinin proje/klasör adı programın amacını ele veriyor olabilir (aynı zamanda meşru bir araştırma/güvenlik projesi de olabilir).', '');
  const rsx = out.resources; if (rsx) {
    const emb = rsx.big.filter((r) => r.magic === 'PE'); if (emb.length) F('pei_res_pe', 'med', 'Kaynaklarda gömülü PE dosyası', emb.map((r) => r.type + '/' + r.name + ' (' + fmtSz(r.size) + ')').join(', ') + ' — yükleyici/dropper ya da paketli program bunu kaynakta saklar.', 'Kaynağı çıkarıp ayrıca tara (StatScan derin mod PE’yi bulur).');
    const enc = rsx.big.filter((r) => !r.magic && r.ent >= 7.4 && r.size >= 20000 && !/^(?:ICON|BITMAP|CURSOR|GROUP_|MANIFEST|VERSION|HTML|STRING|MENU|DIALOG)/.test(r.type)); if (enc.length) F('pei_res_enc', 'med', 'Kaynaklarda yüksek entropili veri', enc.map((r) => r.type + '/' + r.name + ' (' + fmtSz(r.size) + ', entropi ' + r.ent + ')').join(', ') + ' — şifreli/sıkıştırılmış bir yük (payload) olabilir; veri dosyaları ve lisans blokları da böyle görünür.', 'XOR Decoder veya paketleme göstergeleriyle devam et.');
    const v = rsx.version; if (v && v.OriginalFilename) { const on = String(v.OriginalFilename).replace(/\.[^.]*$/, '').toLowerCase(); if (on && bnl && on !== bnl && !/^[0-9a-f]{8,}$/.test(bnl)) F('pei_rename', 'low', 'Dosya adı sürüm bilgisindeki özgün adla uyuşmuyor', 'Sürüm bilgisi bunun “' + v.OriginalFilename + '” olduğunu söylüyor ama adı “' + base + '” (yeniden adlandırılmış sistem aracı ya da taklit olabilir; meşru yeniden adlandırmalar da olur).', ''); }
    const m = rsx.manifest; if (m && m.autoElevate) F('pei_autoelev', 'med', 'Manifest autoElevate=true', 'UAC istemi göstermeden yükselme talebi yalnızca Microsoft’un kendi sistem dosyaları için anlamlıdır; üçüncü taraf dosyada UAC atlatma düzeneği olabilir.', '');
    else if (m && /requireAdministrator/i.test(m.level || '')) F('pei_admin', 'info', 'Yönetici yetkisi istiyor (manifest)', 'Her açılışta UAC ile yükselme ister: yükleyiciler ve sistem araçları için olağan.', '');
  } else if (p.hasRes === false && u8.length > 300000 && !p.dll) F('pei_nores', 'info', 'Kaynak (sürüm/simge) bölümü yok', 'Büyük bir programda sürüm bilgisi ve simge bulunmaması, elle/özel derlenmiş ya da temizlenmiş olabilir.', '');
  if (p.clr) F('pei_net', 'info', '.NET yönetilen derleme', 'Bu dosya IL kodu içerir; native import tablosu yalnızca mscoree’yi gösterir. Ayrıntı için StatScan’in .NET denetimini ve dnSpy/ILSpy kullan.', '');
  if (out.overlay && out.overlay.size > 4096) { if (out.overlay.kind === 'pe') F('pei_overlay_pe', 'med', 'Dosya sonuna eklenmiş başka bir PE', fmtSz(out.overlay.size) + ' boyutunda eklenmiş PE: dropper kalıbı olabilir.', 'Ek veriyi çıkarıp ayrıca tara.'); else F('pei_overlay', 'info', 'Bölümlerin dışında ek veri (overlay): ' + fmtSz(out.overlay.size), (out.overlay.label || 'Tanımsız ek veri') + (out.overlay.kind === 'data' ? ' — yükleyici/kurulum verisi, imza dışı ek ya da gizli yük olabilir.' : '.'), ''); }
  /* yetenek kumeleri */
  for (const c of PEI_CAPS) { const picked = []; let okAll = true; for (const g of c.groups) { const hit = g.filter(has); if (!hit.length) { okAll = false; break; } picked.push(hit[0]); } if (okAll) F('pei_cap_' + c.id, c.sev, c.title, 'Import edilen API’ler: ' + picked.join(', ') + '. ' + c.why, c.act); }
  const dbg = PEI_CATS.find((c) => c.id === 'dbg').apis.filter((a) => a !== 'GetCursorPos' && a !== 'IsProcessorFeaturePresent' && has(a)); if (dbg.length >= 3) F('pei_cap_dbg', 'low', 'Hata ayıklayıcı / analiz algılama API’leri (' + dbg.length + ')', dbg.join(', ') + ' — analizden kaçan zararlılar kullanır; hata ayıklayıcılar, DRM/anti-cheat ve bazı oyunlar da kullanır.', 'Dinamik analizde bu çağrıları atlat (ScyllaHide vb.).');
  if (!p.clr && out.importCount > 0 && out.importCount <= 12 && has('GetProcAddress') && (has('LoadLibrary') || has('LoadLibraryEx')) && u8.length > 30000) F('pei_fewimp', 'low', 'Az import + LoadLibrary/GetProcAddress', 'Yalnızca ' + out.importCount + ' import var ve diğer API’ler çalışma anında çözülüyor olabilir: paketleyici/yükleyici kalıbı.', 'Paketleme göstergelerine bak.');
  out.counts = { high: 0, med: 0, low: 0, info: 0 }; for (const f of out.findings) out.counts[f.sev] = (out.counts[f.sev] || 0) + 1;
  return out;
}
