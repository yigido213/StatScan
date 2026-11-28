/* ---------- PyInstaller .pyc: fonksiyon (kod nesnesi) duzeyinde yetenek birlesimi (statik; decompile DEGIL) ----------
   marshal kod nesnelerinden (3.8-3.13) ad/sabit alanlari okunur; bayt kodu yorumlanmaz. Ayni kod nesnesi (fonksiyon) icindeki birlesimlere bakilir.
   YAPILMAYANLAR: kaynak koda geri cevirme (decompile), veri akisi, 3.7 ve oncesi / 3.14+ kod nesneleri, PyArmor/sifreli PYZ. */
const PYC_NAME = [
  ['net', /^(?:requests|urllib\d?|urlopen|urlretrieve|socket|smtplib|SMTP|SMTP_SSL|HTTPConnection|HTTPSConnection|httpx|aiohttp|websockets?|ftplib|FTP|DiscordWebhook|discord_webhook)$/],
  ['dpapi', /^(?:CryptUnprotectData|win32crypt)$/], ['keylog', /^(?:pynput|GetAsyncKeyState|SetWindowsHookEx[AW]?)$/], ['exec', /^(?:Popen|system|startfile|check_output|check_call|ShellExecute|CreateProcess)$/],
  ['decode', /^(?:b64decode|decompress|unhexlify|fromhex)$/], ['dyn', /^(?:exec|eval|__import__)$/], ['reg', /^(?:SetValueEx|CreateKey|CreateKeyEx)$/]
];
function pyCodeScan(raw, minor) {
  let root; try { root = pyMarshalRead(raw, 0, minor); } catch (e) { return null; }
  const out = { exfil: [], keylog: [], avtamper: [], dyn: [], objs: 0 }; const stack = [root]; let seen = 0;
  const strs = (v, a, d) => { if (typeof v === 'string') a.push(v); else if (Array.isArray(v) && d < 3) for (const x of v) strs(x, a, d + 1); return a; };
  while (stack.length && seen < 6000) {
    const c = stack.pop(); if (!c || !c.code) continue; seen++; const consts = c.consts || [];
    for (const k of consts) { if (k && k.code) stack.push(k); else if (Array.isArray(k)) for (const z of k) if (z && z.code) stack.push(z); }
    const tags = new Set(); const ev = []; for (const nm of (c.names || [])) if (typeof nm === 'string') for (const [tg, re] of PYC_NAME) if (re.test(nm)) { tags.add(tg); if (ev.length < 6 && !ev.includes(nm)) ev.push(nm); }
    for (const k of consts) for (const s of strs(k, [], 0)) if (s.length < 400) for (const [tg, re] of NETIL_STR) if (re.test(s)) { tags.add(tg); if (ev.length < 6) ev.push('"' + s.slice(0, 50) + '"'); }
    if (!tags.size) continue; const m = typeof c.name === 'string' ? c.name : '?'; const coll = ['dpapi', 'browser', 'discord', 'wallet'].filter((t) => tags.has(t)).length; const net = tags.has('net');
    if (net && coll >= 1 && (coll >= 2 || tags.has('browser') || tags.has('discord') || tags.has('wallet'))) out.exfil.push({ m, strong: coll >= 2, ev });
    if (tags.has('keylog') && net) out.keylog.push({ m, ev }); if (tags.has('avtamper') && (tags.has('exec') || tags.has('reg'))) out.avtamper.push({ m, ev }); if (tags.has('dyn') && tags.has('decode')) out.dyn.push({ m, ev });
  }
  out.objs = seen; return out;
}
function pycFuncFindings(files, minor, F) {
  const agg = { exfil: [], keylog: [], avtamper: [], dyn: [] }; let parsed = 0, failed = 0, objs = 0;
  if (minor < 8 || minor > 13) { if (files.length) F.push(mk('pyc_nofunc', 'info', 0, 'Python 3.' + minor + ' için fonksiyon düzeyi analiz desteklenmiyor', 'Kod nesnesi düzeni bu sürümde okunmuyor (desteklenen: 3.8–3.13); yalnızca sabit dizeler taranıyor.', 'Gerekirse pycdc/uncompyle6 ile çöz.', [], 'obf', { basis: 'fact' })); return { objs: 0 }; }
  for (const f of files.slice(0, 400)) { if (!f.raw || f.raw.length > 3e6) continue; const r = pyCodeScan(f.raw, minor); if (!r) { failed++; continue; } parsed++; objs += r.objs; for (const k of ['exfil', 'keylog', 'avtamper', 'dyn']) for (const x of r[k]) agg[k].push(Object.assign({ mod: f.path }, x)); }
  const lab = (a) => a.slice(0, 3).map((x) => x.mod.replace(/^.*\//, '') + '::' + x.m + ': ' + x.ev.slice(0, 3).join(' · '));
  if (agg.exfil.length) F.push(mk('pyc_exfil', agg.exfil.some((x) => x.strong) ? 'high' : 'med', agg.exfil.some((x) => x.strong) ? 20 : 10, 'Aynı fonksiyonda kimlik/çerez verisi toplama ve ağ gönderimi (Python)', 'Bayt kodundaki aynı fonksiyon hem tarayıcı/Discord/cüzdan verisine ya da DPAPI’ye başvuruyor hem de ağ modülü kullanıyor: bilgi çalıcı kalıbı. Yedekleme ve veri aktarma araçları benzer kalıp gösterebilir.', 'Fonksiyonun neyi nereye gönderdiğine bak; kaynağı güvenilir değilse çalıştırma.', lab(agg.exfil), 'steal', { basis: 'heuristic', mitre: ['T1555.003', 'T1041'] }));
  if (agg.keylog.length) F.push(mk('pyc_keylog', 'med', 12, 'Aynı fonksiyonda klavye yakalama ve ağ çıkışı (Python)', 'Klavye kancası/tuş okuma ile ağ modülü aynı fonksiyonda. Makro/kısayol yazılımları da tuşları okur.', 'Yakalanan tuşların nereye gittiğine bak.', lab(agg.keylog), 'spy', { basis: 'heuristic', mitre: ['T1056.001'] }));
  if (agg.avtamper.length) F.push(mk('pyc_avtamper', 'med', 12, 'Aynı fonksiyonda antivirüs dışlaması dizeleri ve süreç/kayıt defteri yazma (Python)', 'Defender tercihlerini değiştiren dizeler ile süreç başlatma/kayıt defteri yazma aynı fonksiyonda.', 'Eklenen dışlamayı incele.', lab(agg.avtamper), 'evade', { basis: 'heuristic', mitre: ['T1562.001'] }));
  if (agg.dyn.length) F.push(mk('pyc_dyn', 'med', 12, 'Aynı fonksiyonda çözme + exec/eval (Python yükleyici kalıbı)', 'Kodlanmış/sıkıştırılmış veriyi çözüp exec/eval/__import__ ile çalıştırma kalıbı; gizlenmiş yükleyicilerde yaygındır.', 'Çözülen içeriğin ne olduğunu incele.', lab(agg.dyn), 'obf', { basis: 'heuristic', mitre: ['T1027', 'T1059.006'] }));
  return { objs, parsed, failed };
}
