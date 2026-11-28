/* ---------- .NET IL govde denetimi (statik; hicbir sey calistirilmaz/yorumlanmaz) ----------
   MethodDef govdelerini opcode operand boyutlariyla gezer; call/callvirt/newobj hedeflerini (MemberRef/MethodDef/MethodSpec/P-Invoke)
   ve ldstr dizelerini (#US) cozer. Ayni METOT icindeki yetenek birlesimlerine bakar (derleme geneli es-gorunumden daha az yanlis alarm).
   #US dizeleri (UTF-16, hizasiz) ASCII/UTF-16 tarayicinin gormedigi yerlerde de IOC/kural taramasindan gecirilir.
   YAPILMAYANLAR: IL -> C# decompile, veri akisi/taint, sanal yurutme, sinif icine inme. Okunamayan govde sayilir ve bildirilir. */
const NETIL_OP = (() => {
  const t = new Int8Array(256).fill(-1); const set = (a, b, n) => { for (let i = a; i <= b; i++) t[i] = n; };
  set(0x00, 0x0d, 0); set(0x0e, 0x13, 1); set(0x14, 0x1e, 0); t[0x1f] = 1; t[0x20] = 4; t[0x21] = 8; t[0x22] = 4; t[0x23] = 8; set(0x25, 0x26, 0); set(0x27, 0x29, 4); t[0x2a] = 0; set(0x2b, 0x37, 1); set(0x38, 0x44, 4); t[0x45] = -2;
  set(0x46, 0x6e, 0); set(0x6f, 0x75, 4); t[0x76] = 0; t[0x79] = 4; t[0x7a] = 0; set(0x7b, 0x81, 4); set(0x82, 0x8b, 0); t[0x8c] = 4; t[0x8d] = 4; t[0x8e] = 0; t[0x8f] = 4; set(0x90, 0xa2, 0); set(0xa3, 0xa5, 4);
  set(0xb3, 0xba, 0); t[0xc2] = 4; t[0xc3] = 0; t[0xc6] = 4; t[0xd0] = 4; set(0xd1, 0xdc, 0); t[0xdd] = 4; t[0xde] = 1; t[0xdf] = 0; t[0xe0] = 0; t[0xfe] = -3;
  return t;
})();
const NETIL_OP2 = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 4, 7: 4, 9: 2, 10: 2, 11: 2, 12: 2, 13: 2, 14: 2, 15: 0, 17: 0, 18: 1, 19: 0, 20: 0, 21: 4, 22: 4, 23: 0, 24: 0, 26: 0, 28: 4, 29: 0, 30: 0 };
const NETIL_CALL = [
  ['net', /^System\.Net\.(?:WebClient|Http\.HttpClient|HttpWebRequest|FtpWebRequest|Mail\.SmtpClient|Sockets\.(?:TcpClient|Socket|UdpClient)|WebSockets\.\w+)::/],
  ['dpapi', /ProtectedData::Unprotect|^P\/Invoke::CryptUnprotectData/], ['keylog', /^P\/Invoke::(?:SetWindowsHookEx[AW]?|GetAsyncKeyState|GetKeyboardState|GetKeyState)$/],
  ['exec', /System\.Diagnostics\.Process::Start$/], ['regw', /(?:RegistryKey|Registry)::SetValue$/], ['fileio', /System\.IO\.File::(?:WriteAll\w*|Copy|Create)$/], ['zip', /System\.IO\.Compression\.Zip\w*::/]
];
const NETIL_STR = [
  ['browser', /Login Data|[\\/]Cookies\b|Web Data|Local State|logins\.json|key4\.db|cookies\.sqlite|BraveSoftware|Opera Stable|Mozilla[\\/]Firefox|Chrome[\\/]User Data|Microsoft[\\/]Edge[\\/]User Data/i],
  ['discord', /leveldb|discord(?:canary|ptb)?[\\/]|api[\\/]webhooks|api\.telegram\.org/i], ['wallet', /wallet\.dat|[\\/]Exodus|Electrum|Coinomi|MetaMask|Ethereum[\\/]keystore|Atomic[\\/]Local Storage/i],
  ['avtamper', /DisableRealtimeMonitoring|Add-MpPreference|Set-MpPreference|DisableAntiSpyware|ExclusionPath/i]
];
/* #US girdisi: mutlak konumdan {s, next}; bozuk uzunlukta null */
function netUsAt(u8, o, lim) {
  if (o >= lim) return null; const b = u8[o]; let len, hdr;
  if ((b & 0x80) === 0) { len = b; hdr = 1; } else if ((b & 0xc0) === 0x80) { if (o + 1 >= lim) return null; len = ((b & 0x3f) << 8) | u8[o + 1]; hdr = 2; } else if ((b & 0xe0) === 0xc0) { if (o + 3 >= lim) return null; len = ((b & 0x1f) << 24) | (u8[o + 1] << 16) | (u8[o + 2] << 8) | u8[o + 3]; hdr = 4; } else return null;
  if (o + hdr + len > lim) return null; const ch = len > 0 ? (len - 1) >> 1 : 0; let s = ''; for (let k = 0, q = o + hdr; k < ch && k < 600; k++, q += 2) s += String.fromCharCode(u8[q] | (u8[q + 1] << 8));
  return { s, next: o + hdr + len };
}
async function netIlAnalyze(u8, p, n, info, F, st, L) {
  const h = n.h; if (!h || !h.rows[6]) { L.push(led('net_il', '.NET IL gövde denetimi', 'na', 'metot tablosu yok')); return; }
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); const us = h.usSeg; const usLim = us ? Math.min(us.o + us.n, u8.length) : 0;
  const mdMemo = new Map(); const mdName = (i) => { let v = mdMemo.get(i); if (v === undefined) { v = h.str(h.cell(6, i, 3)); mdMemo.set(i, v); } return v; };
  const pinv = new Map(); for (let k = 1; k <= Math.min(h.rows[0x1c] || 0, 5000); k++) { const mf = h.coded('MemberForwarded', h.cell(0x1c, k, 1)); if (mf.t === 6) pinv.set(mf.i, h.str(h.cell(0x1c, k, 2)) || ''); }
  const mdCall = (i) => (pinv.has(i) ? 'P/Invoke::' + (pinv.get(i) || mdName(i)) : 'Metot::' + mdName(i));
  const callName = (tok) => {
    const t = tok >>> 24, i = tok & 0xffffff;
    if (t === 0x0a) return h.memberRefs[i - 1] || ''; if (t === 0x06) return mdCall(i);
    if (t === 0x2b && h.rows[0x2b]) { const c = h.coded('MethodDefOrRef', h.cell(0x2b, i, 0)); return c.t === 0x0a ? (h.memberRefs[c.i - 1] || '') : (c.t === 0x06 ? mdCall(c.i) : ''); }
    return '';
  };
  let parsed = 0, bad = 0, bytes = 0; const found = { exfil: [], keylog: [], avtamper: [] }; const N = Math.min(h.rows[6], 20000);
  for (let i = 1; i <= N; i++) {
    if (i % 500 === 0) { await pace(st, '.NET IL denetimi', null); if (st.stop) break; }
    const rva = h.cell(6, i, 0), impl = h.cell(6, i, 1), fl = h.cell(6, i, 2);
    if (!rva || (impl & 3) !== 0 || (fl & 0x0400) || (fl & 0x2000)) continue;
    const o = peRva2Off(p, u8, rva); if (o < 0 || o >= u8.length) { bad++; continue; }
    const b0 = u8[o]; let hdr, size;
    if ((b0 & 3) === 2) { hdr = 1; size = b0 >> 2; } else if ((b0 & 3) === 3) { if (o + 12 > u8.length) { bad++; continue; } hdr = ((dv.getUint16(o, true) >> 12) & 15) * 4; size = dv.getUint32(o + 4, true); } else { bad++; continue; }
    if (hdr < 1 || size < 1 || size > 4e6 || o + hdr + size > u8.length) { bad++; continue; }
    bytes += size; if (bytes > 40e6) break; const tags = new Set(); const ev = []; let q = o + hdr; const end = q + size; let ok = true;
    while (q < end) {
      let op = u8[q++]; let sz = NETIL_OP[op];
      if (sz === -3) { if (q >= end) { ok = false; break; } const o2 = u8[q++]; sz = NETIL_OP2[o2]; if (sz === undefined) { ok = false; break; } op = 0xfe00 | o2; } else if (sz === -1) { ok = false; break; }
      if (op === 0x45) { if (q + 4 > end) { ok = false; break; } const cnt = dv.getUint32(q, true); if (cnt > 100000) { ok = false; break; } sz = 4 + cnt * 4; }
      if (q + sz > end) { ok = false; break; }
      if (op === 0x28 || op === 0x6f || op === 0x73) { const nm = callName(dv.getUint32(q, true)); if (nm) for (const [tg, re] of NETIL_CALL) if (re.test(nm)) { tags.add(tg); if (ev.length < 6 && !ev.includes(nm)) ev.push(nm); } }
      else if (op === 0x72 && us) { const tok = dv.getUint32(q, true); if ((tok >>> 24) === 0x70) { const r = netUsAt(u8, us.o + (tok & 0xffffff), usLim); if (r && r.s) for (const [tg, re] of NETIL_STR) if (re.test(r.s)) { tags.add(tg); if (ev.length < 6) ev.push('"' + r.s.slice(0, 60) + '"'); } } }
      q += sz;
    }
    if (!ok) { bad++; continue; } parsed++; if (!tags.size) continue;
    const mn = mdName(i) || ('#' + i); const coll = ['dpapi', 'browser', 'discord', 'wallet'].filter((t) => tags.has(t)).length; const net = tags.has('net');
    if (net && coll >= 1 && (coll >= 2 || tags.has('browser') || tags.has('discord') || tags.has('wallet'))) found.exfil.push({ m: mn, strong: coll >= 2, ev });
    if (tags.has('keylog') && (net || tags.has('fileio'))) found.keylog.push({ m: mn, ev });
    if (tags.has('avtamper') && (tags.has('exec') || tags.has('regw'))) found.avtamper.push({ m: mn, ev });
  }
  const mlist = (a) => a.slice(0, 4).map((x) => x.m).join(', ') + (a.length > 4 ? ' (+' + (a.length - 4) + ')' : '');
  if (found.exfil.length) { const strong = found.exfil.some((x) => x.strong); F.push(mk('net_il_exfil', strong ? 'high' : 'med', strong ? 20 : 10, 'Aynı metotta kimlik/çerez verisi toplama ve ağ gönderimi (IL)', 'IL gövdesinde aynı metot hem tarayıcı/Discord/cüzdan verisine ya da DPAPI’ye başvuruyor hem de ağ sınıfı kullanıyor: bilgi çalıcı (stealer) kalıbı. Tarayıcı verisi aktarma, yedekleme ve parola yöneticisi araçları da benzer kalıp gösterebilir.', 'Metodun hangi dosya/adrese gönderdiğine bak; kaynağı güvenilir değilse çalıştırma.', found.exfil.slice(0, 3).flatMap((x) => [x.m + ': ' + x.ev.slice(0, 3).join(' · ')]), 'steal', { basis: 'heuristic', mitre: ['T1555.003', 'T1041'] })); }
  if (found.keylog.length) F.push(mk('net_il_keylog', 'med', 12, 'Aynı metotta klavye yakalama ve ağ/dosya çıkışı (IL)', 'Aynı metot klavye kancası/tuş okuma ile ağ ya da dosya yazma çağrılarını birleştiriyor (' + mlist(found.keylog) + '). Klavye kısayol/makro yazılımları da tuşları okur.', 'Yakalanan tuşların nereye yazıldığını kontrol et.', found.keylog.slice(0, 3).map((x) => x.m + ': ' + x.ev.slice(0, 3).join(' · ')), 'spy', { basis: 'heuristic', mitre: ['T1056.001'] }));
  if (found.avtamper.length) F.push(mk('net_il_avtamper', 'med', 12, 'Aynı metotta antivirüs dışlaması/devre dışı bırakma dizeleri ve süreç/kayıt defteri yazma (IL)', 'Defender tercihlerini değiştiren dizeler (' + mlist(found.avtamper) + ') ile Process.Start veya kayıt defteri yazma aynı metotta. Kurulum/yönetim araçları dışlama ekleyebilir.', 'Eklenen dışlama yolunu ve komutu incele.', found.avtamper.slice(0, 3).map((x) => x.m + ': ' + x.ev.slice(0, 3).join(' · ')), 'evade', { basis: 'heuristic', mitre: ['T1562.001'] }));
  const total = parsed + bad; let prot = ''; if (total >= 20 && bad / total > 0.3) { const txt = n.typeRefs.concat(n.memberRefs).join('\n'); for (const [re, nm] of NET_MARK) if (re.test(txt)) { prot = nm; break; } }
  if (total >= 20 && bad / total > 0.3) {
    F.push(mk('net_il_garbled', 'med', 10, 'Metot gövdelerinin büyük kısmı geçerli IL olarak okunamadı' + (prot ? ' (' + prot + ' izi)' : ''), 'Gövdelerin %' + Math.round(100 * bad / total) + '’i (' + bad + '/' + total + ') çözümlenemedi: gövdeler şifreli/sıkıştırılmış (anti-tamper) ya da bozuk olabilir. ' + (prot ? prot + ' izi bulundu; ' : 'ConfuserEx, .NET Reactor gibi ') + 'koruyucular gövdeleri çalışma anında açar, içerik statik olarak görülemez. StatScan bu şifreyi ÇÖZMEZ.', 'Dinamik analiz (Windows Sandbox) öner; IL bulguları eksik kalmıştır, düşük skor güvenli demek değildir.', ['okunan ' + parsed + ' · okunamayan ' + bad + (prot ? ' · koruyucu: ' + prot : '')], 'obf', { basis: 'heuristic', mitre: ['T1027'] }));
    const risky = n.typeRefs.some((x) => /^System\.Net\.(?:WebClient|Http\.HttpClient|Sockets\.|Mail\.SmtpClient|WebSockets\.)/.test(x)) || n.memberRefs.some((x) => /ProtectedData::Unprotect|Process::Start$|Assembly::(?:Load|LoadFrom)$/.test(x)) || n.pinvoke.some((x) => /^(?:VirtualAlloc(?:Ex)?|WriteProcessMemory|CreateRemoteThread|SetWindowsHookEx[AW]?|CryptUnprotectData)$/.test(x.fn));
    if (risky) F.push(mk('net_il_blind', 'med', 8, 'Gövdeleri okunamayan .NET dosyası ağ/süreç/bellek erişimi de içeriyor', 'Kod şifreli olduğu için ne yaptığı görülemiyor; ama metaveri ağ, süreç başlatma, DPAPI, bellek yazma veya dinamik yükleme API’lerine başvuruyor. Bu birleşim tek başına zararlı kanıtı değildir: ticari yazılımlar da korunmuş ve ağ kullanır.', 'Kaynağı güvenilir değilse çalıştırma; dinamik analizle doğrula.', ['koruma: ' + (prot || 'bilinmeyen / anti-tamper'), 'okunamayan gövde: ' + bad + '/' + total], 'obf', { basis: 'heuristic', mitre: ['T1027'] }));
  }
  /* tum #US dizeleri: UTF-16 hizasiz oldugu icin duz dize taramasi bunlari kacirabilir */
  const all = []; let tot = 0; if (us && us.n > 2) { let q = us.o + 1; while (q < usLim && all.length < 6000 && tot < 600000) { const r = netUsAt(u8, q, usLim); if (!r) break; if (r.s.length >= 4) { all.push(r.s); tot += r.s.length; } if (r.next <= q) break; q = r.next; } }
  let added = 0; if (all.length) { const hits = newHits(); runRules(all.join('\n'), hits, '', '', st); const add = []; hitsToFindings(hits, add); const have = new Set(F.map((f) => f.id)); for (const f of add) if (!have.has(f.id)) { f.title += ' (#US dizesi)'; F.push(f); added++; } }
  info.netil = { parsed, bad, strings: all.length, strFindings: added };
  L.push(led('net_il', '.NET IL gövde denetimi', bad && parsed === 0 ? 'partial' : (bad ? 'partial' : 'done'), parsed + ' gövde okundu' + (bad ? ', ' + bad + ' okunamadı' : '') + '; ' + all.length + ' kullanıcı dizesi (#US) taranıdı. Decompile yapılmaz.'));
}
