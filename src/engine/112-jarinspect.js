/* Jar Inspector: Minecraft mod/eklenti .jar dosyasini CALISTIRMADAN acar: tanimlayici (plugin.yml, fabric.mod.json, quilt.mod.json,
   mods.toml, mcmod.info ...), bagimliliklar, sinif/paket listesi, manifest, gomulu jar'lar ve supheli API kullanimi.
   Zararlilik puani burada HESAPLANMAZ: arayuz StatScan taramasinin 0-100 puanini gosterir. Yalnizca yerel; dosya yazilmaz/gonderilmez. */
const JI_DESC = [['plugin.yml', 'bukkit'], ['paper-plugin.yml', 'paper'], ['bungee.yml', 'bungee'], ['velocity-plugin.json', 'velocity'], ['fabric.mod.json', 'fabric'], ['quilt.mod.json', 'quilt'], ['META-INF/mods.toml', 'forge'], ['META-INF/neoforge.mods.toml', 'neoforge'], ['mcmod.info', 'forge-legacy'], ['META-INF/sponge_plugins.json', 'sponge']];
const JI_LOADER = { bukkit: 'Bukkit / Spigot / Paper eklentisi', paper: 'Paper eklentisi (paper-plugin.yml)', bungee: 'BungeeCord eklentisi', velocity: 'Velocity eklentisi', fabric: 'Fabric modu', quilt: 'Quilt modu', forge: 'Forge modu', neoforge: 'NeoForge modu', 'forge-legacy': 'Eski Forge modu (mcmod.info)', sponge: 'Sponge eklentisi' };
function jiYaml(text) {
  /* YAML alt kumesi: girintili haritalar, '- x' listeleri, [a, b] satir ici listeler, tirnakli degerler. Karmasik YAML'da kismi sonuc verir. */
  const root = {}; const stack = [{ ind: -1, node: root, key: null }];
  const val = (v) => { v = v.trim(); if (/^(['"])[\s\S]*\1$/.test(v)) return v.slice(1, -1); if (v === 'true') return true; if (v === 'false') return false; if (/^\[.*\]$/.test(v)) return v.slice(1, -1).split(',').map((x) => x.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean); return v; };
  const lines = text.replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    let ln = lines[i]; if (!ln.trim() || /^\s*#/.test(ln)) continue; ln = ln.replace(/\s+#.*$/, '');
    const ind = ln.match(/^ */)[0].length; const t = ln.trim();
    while (stack.length > 1 && ind <= stack[stack.length - 1].ind) stack.pop();
    const top = stack[stack.length - 1];
    if (t[0] === '-' && (t.length === 1 || t[1] === ' ')) {
      const item = t.slice(1).trim(); const holder = top.holder; if (!holder) continue;
      const arr = Array.isArray(holder.obj[holder.key]) ? holder.obj[holder.key] : (holder.obj[holder.key] = []);
      const m = item.match(/^([^:\s][^:]*):\s*(.*)$/);
      if (m && !/^['"]/.test(item)) { const o = {}; o[m[1]] = m[2] === '' ? {} : val(m[2]); arr.push(o); }
      else if (item) arr.push(val(item));
      continue;
    }
    const m = t.match(/^((?:'[^']*'|"[^"]*"|[^:\s][^:]*?)):\s*(.*)$/); if (!m) continue;
    const key = m[1].replace(/^['"]|['"]$/g, ''); const rest = m[2];
    if (rest === '' || rest === '|' || rest === '>') {
      top.node[key] = {}; const child = { ind, node: top.node[key], key, holder: { obj: top.node, key } }; stack.push(child);
    } else { top.node[key] = val(rest); stack.push({ ind, node: {}, key, holder: null }); }
  }
  return root;
}
function jiToml(text) {
  const out = { mods: [], deps: [], top: {} }; let cur = out.top, curTag = 'top'; const val = (v) => { v = v.trim().replace(/\s+#.*$/, ''); if (/^"""/.test(v)) return v.replace(/"""/g, '').trim(); if (/^(['"])[\s\S]*\1$/.test(v)) return v.slice(1, -1); if (v === 'true') return true; if (v === 'false') return false; return v; };
  let multi = null;
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    if (multi) { multi.buf += '\n' + raw; if (raw.includes('"""') || raw.includes("'''")) { cur[multi.k] = multi.buf.replace(/"""|'''/g, '').trim(); multi = null; } continue; }
    const ln = raw.trim(); if (!ln || ln[0] === '#') continue;
    let m = ln.match(/^\[\[(.+?)\]\]$/);
    if (m) { const n = m[1].trim(); cur = {}; if (n === 'mods') out.mods.push(cur); else if (/^dependencies\./.test(n)) { cur.__for = n.slice(13).replace(/^['"]|['"]$/g, ''); out.deps.push(cur); } curTag = n; continue; }
    m = ln.match(/^\[(.+?)\]$/); if (m) { cur = {}; curTag = m[1]; continue; }
    m = ln.match(/^([\w.\-"']+)\s*=\s*(.*)$/); if (!m) continue;
    const k = m[1].replace(/^['"]|['"]$/g, ''); const v = m[2];
    if (/^("""|''')/.test(v) && !(v.length > 5 && /("""|''')$/.test(v.slice(3)))) { multi = { k, buf: v.slice(3) }; continue; }
    cur[k] = val(v);
  }
  return out;
}
const JI_PLUG = [['net/milkbowl/vault/', 'Vault'], ['me/clip/placeholderapi/', 'PlaceholderAPI'], ['com/sk89q/worldguard/', 'WorldGuard'], ['com/sk89q/worldedit/', 'WorldEdit'], ['com/comphenix/protocol/', 'ProtocolLib'], ['net/luckperms/', 'LuckPerms'], ['org/geysermc/', 'Geyser'], ['com/earth2me/essentials/', 'Essentials'], ['com/github/retrooper/packetevents/', 'packetevents'], ['de/tr7zw/', 'NBTAPI'], ['com/mojang/brigadier/', null]];
const JI_BAD = {
  exec: [/^java\/lang\/(Runtime\.exec|ProcessBuilder\.(start|<init>))$/, 'med', 'Dış program çalıştırma (Runtime.exec / ProcessBuilder)', 'Mod/eklenti işletim sistemi komutu çalıştırabiliyor. Meşru eklentiler çok nadiren buna ihtiyaç duyar; zararlılar indirdiklerini bununla başlatır.', 'Çalıştırılan komutu (dizeleri) kodda bul.'],
  loader: [/(ClassLoader\.defineClass|MethodHandles\$Lookup\.defineClass|sun\/misc\/Unsafe\.(defineClass|defineAnonymousClass|allocateInstance)|java\/net\/URLClassLoader\.<init>)/, 'med', 'Çalışma anında sınıf yükleme (defineClass / URLClassLoader)', 'Kod, çalışma sırasında dışarıdan ya da şifreli veriden yeni sınıf yükleyebiliyor: ikinci aşama (stage-2) yükleyicilerin tipik davranışı. Bazı eklenti yükleyicileri ve kütüphaneler de yapar.', 'Hangi baytların yüklendiğine bak (kaynak, ağ ya da şifreli dize).'],
  net: [/^java\/net\/(URL\.(openStream|openConnection)|Socket\.<init>|HttpURLConnection\.|URLConnection\.getInputStream)|^java\/net\/http\/HttpClient|^org\/apache\/http\/impl\/client/, 'low', 'Ağ erişimi', 'Mod/eklenti internete bağlanabiliyor (sürüm denetimi, istatistik, indirme ya da veri sızdırma amaçlı olabilir).', 'Bağlandığı adresleri aşağıdaki dizelerde kontrol et.'],
  exit: [/^java\/lang\/(System\.exit|Runtime\.(halt|exit))$/, 'low', 'JVM’yi kapatma (System.exit)', 'Sunucuyu/oyunu doğrudan kapatabilir; zamanlanmış kapatma ya da sabotaj olabilir, normal bir hata yönetimi de olabilir.', ''],
  env: [/^java\/lang\/System\.getenv$/, 'info', 'Ortam değişkeni okuma', 'Ortam değişkenleri (kullanıcı adı, anahtarlar) okunuyor.', ''],
  op: [/^org\/bukkit\/(entity\/Player|OfflinePlayer|permissions\/ServerOperator)\.setOp$/, 'med', 'Oyuncuya op yetkisi verebiliyor (setOp)', 'Eklentiler arasında “arka kapı” kalıbı: belirli bir oyuncuya/komuta gizlice operatör yetkisi verir. Yönetim eklentileri de meşru olarak kullanır.', 'Hangi koşulda setOp çağrıldığını incele.'],
  dispatch: [/^org\/bukkit\/(Bukkit|Server)\.dispatchCommand$/, 'info', 'Konsol komutu çalıştırma (dispatchCommand)', 'Sunucu konsolundan komut gönderebiliyor; çoğu eklenti normal kullanır.', ''],
  session: [/(net\/minecraft\/client\/User\.getAccessToken|Session\.(getToken|method_1674)|class_320\.method_1674|MinecraftClient\.getSession|Minecraft\.getSession|method_1548)/, 'high', 'Oyuncu oturum belirtecine (access token) erişim', 'Mod, oyuncunun Minecraft hesap belirtecine ulaşabiliyor. Hesap çalan modların temel davranışıdır; çok az meşru mod buna ihtiyaç duyar.', 'Belirtecin nereye gönderildiğini (ağ çağrılarını) kontrol et.'],
  b64: [/^java\/util\/Base64(\$Decoder)?\.decode/, 'info', 'Base64 çözme', 'Gizlenmiş dizeleri çözmek için kullanılabilir; ayar/kimlik verisi için de yaygındır.', '']
};
const JI_STR = [
  ['jar_webhook', 'high', /discord(?:app)?\.com\/api\/webhooks\/\d+|api\.telegram\.org\/bot|hooks\.slack\.com\/services/i, 'Webhook / bot adresi (veri sızdırma kanalı)', 'Discord webhook, Telegram bot ya da Slack webhook adresi gömülü: zararlılar çaldıkları veriyi buraya yollar. Bazı eklentiler yönetici bildirimi için de kullanır.', 'Adresi kimin yönettiğini doğrula; mümkünse webhook’u iptal ettir.'],
  ['jar_stealer', 'high', /Local Storage[\\/]+leveldb|[\\/]Login Data|launcher_accounts\.json|launcher_profiles\.json|discordcanary|discordptb|[\\/]Cookies\b|Web Data\b|logins\.json|key[34]\.db/i, 'Tarayıcı/Discord/launcher kimlik verisi yolları', 'Dizeler tarayıcı şifre/çerez dosyalarını, Discord belirteç klasörünü ya da Minecraft hesap dosyalarını gösteriyor: bilgi çalıcı (stealer) kalıbı.', 'Bu jar’ı çalıştırma; yalıtılmış ortamda incele.'],
  ['jar_shellstr', 'med', /\bcmd(?:\.exe)?\s*\/c\b|powershell(?:\.exe)?\s+-|\/bin\/(?:ba)?sh\b|\bcurl\s+-|\bwget\s+|certutil(?:\.exe)?\s+-|bitsadmin|schtasks|reg\s+add\s|-EncodedCommand|mshta|rundll32/i, 'İşletim sistemi komut dizeleri', 'cmd/PowerShell/sh/curl/certutil gibi komut dizeleri gömülü: indirme-çalıştırma ya da kalıcılık komutları olabilir.', 'Dizenin tamamını okuyup nereye bağlandığına bak.'],
  ['jar_ipurl', 'med', /https?:\/\/(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\//, 'Çıplak IP adresine bağlantı', 'Alan adı yerine doğrudan IP adresine giden bağlantı: kontrol/dağıtım sunucuları sık böyle yazılır. Yerel test adresleri (127.0.0.1) hariç tutuldu.', ''],
  ['jar_pastehost', 'med', /pastebin\.com\/raw|hastebin\.com|paste\.ee\/r|ngrok(?:-free)?\.(?:io|app)|\.onion\b|iplogger|grabify|raw\.githubusercontent\.com|transfer\.sh|anonfiles|gofile\.io|cdn\.discordapp\.com\/attachments/i, 'Paste / geçici barındırma / dosya paylaşım adresi', 'Zararlılar ikinci aşamayı ya da yapılandırmayı bu tür servislerden çeker. GitHub raw adresleri meşru güncelleyicilerde de görülür.', '']
];
async function jarInspect(u8, name, opts) {
  opts = opts || {}; const out = { name, kind: 'jar', size: u8.length, findings: [], limits: [], descriptors: [], manifest: null, entries: 0, classes: [], classCount: 0, packages: [], resources: [], javaMajor: null, nested: [], signed: false, apis: [], deps: [], counts: null };
  const F = (id, sev, title, why, act) => out.findings.push({ id, sev, title, why: why || '', act: act || '' });
  let ents; try { ents = readZip(u8); } catch (e) { out.kind = (u8.length > 3 && u8[0] === 0x50 && u8[1] === 0x4b) ? 'broken' : 'notzip'; return out; }
  const files = ents.filter((e) => !e.dir); out.entries = files.length; const byName = new Map(); const dup = new Set();
  for (const e of files) { if (byName.has(e.name)) dup.add(e.name); byName.set(e.name, e); }
  const rd = async (n, cap) => { const e = byName.get(n); if (!e) return null; try { return await readEntry(u8, e, cap || 2e6); } catch (x) { return null; } };
  const txt = (b) => (b ? td8.decode(b) : '');
  const total = files.reduce((a, e) => a + e.size, 0); if (total > 1e9) out.limits.push('Açılmış boyut ' + Math.round(total / 1e6) + ' MB: yalnızca küçük girdiler okundu.');
  /* --- yol sorunlari --- */
  const slip = files.filter((e) => /(^|\/)\.\.(\/|$)|^\/|^[A-Za-z]:|\\/.test(e.name)); if (slip.length) F('jar_zipslip', 'med', 'Tehlikeli yol içeren girdiler', slip.slice(0, 5).map((e) => e.name).join(', ') + ' — “..” ya da mutlak yol: bazı çıkarıcılar bu yolla jar dışına dosya yazar (Zip Slip).', 'Jar’ı elle açma; yalnızca bu araçla incele.');
  if (dup.size) F('jar_dup', 'med', 'Aynı adlı yinelenen girdiler', [...dup].slice(0, 5).join(', ') + ' — farklı ayrıştırıcılar farklı kopyayı görür; tarayıcıları şaşırtmak için kullanılan bir gizleme tekniğidir.', 'Her iki kopyayı da çıkarıp karşılaştır.');
  if (files.some((e) => e.enc)) F('jar_enc', 'med', 'Parola korumalı girdiler', 'Bazı girdiler şifreli: içeriği incelenemedi (yükleyici/dropper kalıbı olabilir).', '');
  /* --- tanimlayicilar --- */
  for (const [file, loader] of JI_DESC) {
    if (!byName.has(file)) continue; const raw = txt(await rd(file, 1e6)); const d = { file, loader, label: JI_LOADER[loader], id: '', name: '', version: '', main: '', mc: '', authors: [], desc: '', deps: [], entry: [], commands: [], permissions: 0, loadOrder: '' };
    const arr = (v) => (Array.isArray(v) ? v.map((x) => (x && typeof x === 'object' ? x.name || x.id || '' : String(x))).filter(Boolean) : v ? [String(v)] : []);
    const pushDep = (id, type, range, side) => { if (id && !/^(minecraft|java|fabricloader|fabric-loader|forge|neoforge|quilt_loader|fabric)$/i.test(id) || type === 'platform') d.deps.push({ id, type, range: range || '', side: side || '' }); };
    try {
      if (loader === 'bukkit' || loader === 'bungee' || loader === 'paper') {
        const y = jiYaml(raw); d.id = String(y.name || ''); d.name = d.id; d.version = String(y.version == null ? '' : y.version); d.main = String(y.main || ''); d.mc = String(y['api-version'] || ''); d.desc = String(y.description || ''); d.authors = arr(y.authors || y.author); d.loadOrder = String(y.load || '');
        for (const k of ['depend', 'dependencies']) if (Array.isArray(y[k])) y[k].forEach((x) => pushDep(String(x), 'zorunlu'));
        if (typeof y.depend === 'string') pushDep(y.depend, 'zorunlu'); if (Array.isArray(y.softdepend)) y.softdepend.forEach((x) => pushDep(String(x), 'isteğe bağlı')); if (Array.isArray(y.loadbefore)) y.loadbefore.forEach((x) => pushDep(String(x), 'önce yükle'));
        if (y.dependencies && typeof y.dependencies === 'object' && !Array.isArray(y.dependencies)) for (const grp of Object.keys(y.dependencies)) { const g = y.dependencies[grp]; if (g && typeof g === 'object') for (const k of Object.keys(g)) pushDep(k, g[k] && g[k].required === false ? 'isteğe bağlı' : 'zorunlu', '', grp); }
        if (y.commands && typeof y.commands === 'object') d.commands = Object.keys(y.commands).slice(0, 80); if (y.permissions && typeof y.permissions === 'object') d.permissions = Object.keys(y.permissions).length;
        if (y.permissions && typeof y.permissions === 'object') { const open = Object.keys(y.permissions).filter((k) => y.permissions[k] && (y.permissions[k].default === true || y.permissions[k].default === 'true') && /^\*$|\.\*$|admin|op\b/i.test(k)); if (open.length) F('jar_perm_open', 'med', 'Yönetici izni herkese açık (default: true)', open.slice(0, 4).join(', ') + ' — varsayılan olarak tüm oyunculara verilen yönetici izni.', 'plugin.yml içindeki izin tanımlarını kontrol et.'); }
      } else if (loader === 'fabric') {
        const j = JSON.parse(raw.replace(/^﻿/, '')); d.id = String(j.id || ''); d.name = String(j.name || j.id || ''); d.version = String(j.version || ''); d.desc = String(j.description || ''); d.authors = arr(j.authors);
        for (const [k, t] of [['depends', 'zorunlu'], ['recommends', 'önerilen'], ['suggests', 'önerilen'], ['conflicts', 'çakışır'], ['breaks', 'bozar']]) if (j[k] && typeof j[k] === 'object') for (const id of Object.keys(j[k])) { if (id === 'minecraft') { if (t === 'zorunlu') d.mc = String(Array.isArray(j[k][id]) ? j[k][id].join(' || ') : j[k][id]); continue; } pushDep(id, t, Array.isArray(j[k][id]) ? j[k][id].join(' || ') : String(j[k][id])); }
        if (j.entrypoints && typeof j.entrypoints === 'object') for (const k of Object.keys(j.entrypoints)) for (const x of [].concat(j.entrypoints[k])) d.entry.push(k + ': ' + (typeof x === 'string' ? x : x && x.value || ''));
        if (Array.isArray(j.jars)) for (const x of j.jars) if (x && x.file) out.nested.push(String(x.file));
      } else if (loader === 'quilt') {
        const j = JSON.parse(raw.replace(/^﻿/, '')); const q = j.quilt_loader || {}; d.id = String(q.id || ''); d.version = String(q.version || ''); const md = q.metadata || {}; d.name = String(md.name || q.id || ''); d.desc = String(md.description || ''); d.authors = arr(md.contributors ? Object.keys(md.contributors) : []);
        for (const x of q.depends || []) { const id = typeof x === 'string' ? x : x && x.id; const v = x && x.versions; if (id === 'minecraft') { d.mc = String(Array.isArray(v) ? v.join(' || ') : v || ''); continue; } pushDep(id, x && x.optional ? 'isteğe bağlı' : 'zorunlu', Array.isArray(v) ? v.join(' || ') : v ? String(v) : ''); }
        if (q.entrypoints && typeof q.entrypoints === 'object') for (const k of Object.keys(q.entrypoints)) for (const x of [].concat(q.entrypoints[k])) d.entry.push(k + ': ' + (typeof x === 'string' ? x : x && x.value || ''));
      } else if (loader === 'forge' || loader === 'neoforge') {
        const t = jiToml(raw); const m = t.mods[0] || {}; d.id = String(m.modId || ''); d.name = String(m.displayName || m.modId || ''); d.version = String(m.version || ''); d.desc = String(m.description || ''); d.authors = arr(m.authors || t.top.authors || m.author); if (t.top.modLoader) d.loader2 = String(t.top.modLoader);
        for (const x of t.deps) { if (x.modId === 'minecraft') { d.mc = String(x.versionRange || ''); continue; } if (x.modId === 'forge' || x.modId === 'neoforge') continue; const man = x.mandatory === true || /required/i.test(String(x.type || '')); pushDep(String(x.modId || ''), man ? 'zorunlu' : String(x.type || '').toLowerCase() === 'incompatible' ? 'çakışır' : 'isteğe bağlı', String(x.versionRange || ''), String(x.side || '')); }
        if (t.mods.length > 1) d.extraMods = t.mods.slice(1).map((x) => x.modId).filter(Boolean);
      } else if (loader === 'forge-legacy') {
        let j = JSON.parse(raw.replace(/^﻿/, '')); if (j && j.modList) j = j.modList; const m = Array.isArray(j) ? j[0] || {} : j; d.id = String(m.modid || ''); d.name = String(m.name || m.modid || ''); d.version = String(m.version || ''); d.mc = String(m.mcversion || ''); d.desc = String(m.description || ''); d.authors = arr(m.authorList || m.authors);
        for (const x of [].concat(m.requiredMods || [], m.dependencies || [])) pushDep(String(x), 'zorunlu');
      } else if (loader === 'velocity') {
        const j = JSON.parse(raw.replace(/^﻿/, '')); d.id = String(j.id || ''); d.name = String(j.name || j.id || ''); d.version = String(j.version || ''); d.main = String(j.main || ''); d.desc = String(j.description || ''); d.authors = arr(j.authors);
        for (const x of j.dependencies || []) pushDep(String(x.id || x), x.optional ? 'isteğe bağlı' : 'zorunlu');
      } else if (loader === 'sponge') {
        const j = JSON.parse(raw.replace(/^﻿/, '')); const p = (j.plugins || [])[0] || {}; d.id = String(p.id || ''); d.name = String(p.name || p.id || ''); d.version = String(p.version || ''); d.main = String(p.entrypoint || ''); d.desc = String(p.description || '');
        for (const x of p.dependencies || []) pushDep(String(x.id || ''), x.optional ? 'isteğe bağlı' : 'zorunlu', String(x.version || ''));
      }
    } catch (e) { d.error = 'Ayrıştırılamadı: ' + (e && e.message || e); F('jar_desc_bad', 'low', file + ' ayrıştırılamadı', d.error + ' — bozuk ya da bilerek şaşırtmalı yazılmış bir tanımlayıcı olabilir.', ''); }
    out.descriptors.push(d);
  }
  out.deps = []; const seen = new Set(); for (const d of out.descriptors) for (const x of d.deps) { const k = x.id + '|' + x.type; if (!seen.has(k)) { seen.add(k); out.deps.push(Object.assign({ from: d.file }, x)); } }
  /* --- manifest --- */
  if (byName.has('META-INF/MANIFEST.MF')) {
    const mf = txt(await rd('META-INF/MANIFEST.MF', 300000)).replace(/\r?\n /g, ''); const m = {}; for (const l of mf.split(/\r?\n/)) { const i = l.indexOf(':'); if (i > 0) m[l.slice(0, i).trim()] = l.slice(i + 1).trim(); } out.manifest = m;
    const ag = ['Premain-Class', 'Agent-Class', 'Launcher-Agent-Class'].filter((k) => m[k]); if (ag.length) F('jar_agent', 'med', 'Java agent girdisi (' + ag.join(', ') + ')', ag.map((k) => k + ': ' + m[k]).join(' · ') + ' — JVM’e eklenip tüm sınıfları izleyebilen/değiştirebilen kod. Mod/eklenti için olağandışıdır.', 'Agent sınıfını incele.');
    if (m['Class-Path'] && /https?:/i.test(m['Class-Path'])) F('jar_cp_url', 'high', 'Manifest Class-Path içinde uzak adres', m['Class-Path'], '');
  }
  out.signed = files.some((e) => /^META-INF\/[^/]+\.(SF|RSA|DSA|EC)$/i.test(e.name));
  /* --- dosya turleri --- */
  const classes = files.filter((e) => /\.class$/i.test(e.name) && !/^META-INF\/versions\//.test(e.name)); out.classCount = files.filter((e) => /\.class$/i.test(e.name)).length;
  const exe = files.filter((e) => /\.(exe|bat|cmd|ps1|vbs|js|jse|wsf|scr|msi|hta|lnk|com|sh|py)$/i.test(e.name) && !/^(assets|data)\/.*\.js$/i.test(e.name)); if (exe.length) F('jar_exefile', exe.some((e) => /\.(exe|scr|msi|hta|lnk|com)$/i.test(e.name)) ? 'high' : 'med', 'Jar içinde çalıştırılabilir dosya/betik', exe.slice(0, 6).map((e) => e.name + ' (' + e.size + ' B)').join(', ') + ' — Minecraft mod/eklentilerinde olağan değildir; açılıp çalıştırılan dropper olabilir.', 'Dosyayı çıkarıp ayrıca tara (StatScan).');
  const nat = files.filter((e) => /\.(dll|so|dylib|jnilib)$/i.test(e.name)); if (nat.length) F('jar_native', 'info', 'Yerel kütüphane (' + nat.length + ')', nat.slice(0, 6).map((e) => e.name).join(', ') + ' — SQLite, LWJGL gibi kütüphaneler de içerir; adı tanıdık değilse ayrıca tara.', '');
  const nj = files.filter((e) => /\.jar$/i.test(e.name)); for (const e of nj) if (!out.nested.includes(e.name)) out.nested.push(e.name);
  if (out.nested.length) { const odd = nj.filter((e) => !/^(META-INF\/(jars|jarjar|libraries)\/|libs?\/|lib\/)/i.test(e.name)); out.nestedOdd = odd.map((e) => e.name); if (odd.length) F('jar_nested', 'low', 'Beklenmedik konumda gömülü jar', odd.slice(0, 5).map((e) => e.name).join(', ') + ' — Fabric/Forge “jar içinde jar” klasörleri dışında gömülü jar: gizli yük olabilir.', 'Gömülü jar’ı çıkarıp ayrıca tara.'); else F('jar_nested_ok', 'info', 'Gömülü jar (' + out.nested.length + ')', out.nested.slice(0, 6).join(', '), ''); }
  /* sinif dosyasi gizleme: sinif olmayan uzantida CAFEBABE */
  const hid = []; let probed = 0; for (const e of files) { if (probed > 500) { out.limits.push('Uzantı gizleme denetimi ilk 500 dosyayla sınırlı.'); break; } if (/\.class$/i.test(e.name) || e.size < 64 || e.size > 4e6 || e.enc) continue; if (!/\.(png|jpg|gif|dat|bin|txt|json|properties|ogg|mcmeta|lang|cfg|xml|yml|toml|ico|ttf|so)$/i.test(e.name)) continue; probed++; const b = await rd(e.name, 4e6); if (b && b.length > 4 && b[0] === 0xca && b[1] === 0xfe && b[2] === 0xba && b[3] === 0xbe) hid.push(e.name); }
  if (hid.length) F('jar_hidclass', 'high', 'Sınıf dosyası başka uzantıyla gizlenmiş', hid.slice(0, 6).join(', ') + ' — .class imzası taşıyan ama başka uzantılı dosyalar: kod, jar içinde saklanıp çalışma anında yükleniyor olabilir.', 'Bu dosyaları çıkarıp sınıf olarak incele.');
  /* --- siniflar --- */
  const pk = new Map(); const apiHit = {}; const strHit = {}; const refOwners = new Set(); let minMaj = 999, maxMaj = 0; let parsed = 0; const names = []; const classSet = new Set(classes.map((e) => e.name.replace(/\.class$/i, '')));
  const lim = Math.min(classes.length, 4000); if (classes.length > lim) out.limits.push('Yalnızca ilk ' + lim + ' sınıf bayt koduyla incelendi (toplam ' + classes.length + ').');
  const perClass = new Map(); let budget = 160e6;
  for (let i = 0; i < lim; i++) {
    const e = classes[i]; const cn = e.name.replace(/\.class$/i, ''); const pkg = cn.includes('/') ? cn.slice(0, cn.lastIndexOf('/')) : ''; pk.set(pkg, (pk.get(pkg) || 0) + 1); names.push(cn.slice(cn.lastIndexOf('/') + 1));
    if (e.size > 3e6 || budget < 0 || e.enc) continue; let b; try { b = await readEntry(u8, e, 3e6); } catch (x) { continue; } budget -= b.length;
    let c; try { c = parseClass(b, false); } catch (x) { c = null; } if (!c) { if (b.length > 4) out.limits.push('Geçersiz sınıf dosyası: ' + e.name); continue; } parsed++;
    if (c.major) { minMaj = Math.min(minMaj, c.major); maxMaj = Math.max(maxMaj, c.major); }
    const mine = { apis: new Set(), strs: new Set() };
    for (const r of c.refs) { if (r.startsWith('C:')) { refOwners.add(r.slice(2)); continue; } const o = r.slice(0, r.lastIndexOf('.')); refOwners.add(o); for (const k in JI_BAD) if (JI_BAD[k][0].test(r)) { mine.apis.add(k); (apiHit[k] = apiHit[k] || new Set()).add(cn); } }
    for (const s of c.strings) { if (s.length < 6 || s.length > 600) continue; for (const [id, , re] of JI_STR) if (re.test(s)) { if (id === 'jar_ipurl' && /\/\/(?:127\.|0\.0\.0\.0|10\.|192\.168\.)/.test(s)) continue; const a = (strHit[id] = strHit[id] || []); if (a.length < 12 && !a.some((x) => x.s === s)) a.push({ s: s.length > 140 ? s.slice(0, 140) + '…' : s, c: cn }); mine.strs.add(id); } }
    perClass.set(cn, mine);
  }
  out.javaMajor = maxMaj ? { min: minMaj, max: maxMaj, javaMin: minMaj - 44, javaMax: maxMaj - 44 } : null;
  out.classes = names.length ? classes.slice(0, 400).map((e) => e.name.replace(/\.class$/i, '')) : []; out.packages = [...pk.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([n, c]) => ({ name: n || '(kök)', count: c }));
  out.parsedClasses = parsed;
  /* --- kullanilan API'ler --- */
  for (const k in JI_BAD) if (apiHit[k]) { const L = [...apiHit[k]]; out.apis.push({ id: k, title: JI_BAD[k][2], sev: JI_BAD[k][1], classes: L.slice(0, 8), count: L.length }); }
  let dl = 0; for (const [cn, m] of perClass) { if (m.apis.has('net') && (m.apis.has('exec') || m.apis.has('loader'))) { dl++; (apiHit.__dl = apiHit.__dl || new Set()).add(cn); } }
  if (dl) F('jar_dlexec', 'high', 'Aynı sınıfta ağ + program çalıştırma/sınıf yükleme', [...apiHit.__dl].slice(0, 5).join(', ') + ' — indirip çalıştırma (downloader/dropper) kalıbı: sınıf hem internete bağlanabiliyor hem de bir şey çalıştırıyor/yüklüyor.', 'İlgili sınıfı bayt koduyla incele; adresleri sağlayıcıya bildir.');
  for (const k of ['exec', 'loader', 'session', 'op', 'exit']) if (apiHit[k]) F('jar_api_' + k, JI_BAD[k][1], JI_BAD[k][2], JI_BAD[k][3] + ' Sınıflar: ' + [...apiHit[k]].slice(0, 5).join(', ') + (apiHit[k].size > 5 ? ' …' : ''), JI_BAD[k][4]);
  if (apiHit.net && !apiHit.__dl) F('jar_api_net', 'info', 'Ağ erişimi kullanıyor', 'Sınıflar: ' + [...apiHit.net].slice(0, 5).join(', ') + ' — güncelleme denetimi, istatistik ya da web arayüzü olabilir; adresleri aşağıdaki dizelerde ara.', '');
  for (const [id, sev, , title, why, act] of JI_STR) if (strHit[id]) F(id, sev, title, why + ' Örnek: ' + strHit[id].slice(0, 3).map((x) => x.s).join(' | '), act);
  out.strings = {}; for (const id in strHit) out.strings[id] = strHit[id];
  /* --- ad karistirma --- */
  const own = names.filter((n) => !/^(package-info|module-info)$/.test(n)); if (own.length >= 30) { const sh = own.filter((n) => n.replace(/\$.*/, '').length <= 2).length; const odd = own.filter((n) => /^[Il1O0_]{4,}$/.test(n)).length; out.nameStats = { total: own.length, shortPct: Math.round(sh * 100 / own.length), lookalikePct: Math.round(odd * 100 / own.length) }; if (sh / own.length >= 0.6 || odd / own.length >= 0.3) F('jar_obf', 'low', 'Sınıf adları karıştırılmış', 'Sınıfların %' + out.nameStats.shortPct + '’i 1–2 harfli' + (odd ? ', %' + out.nameStats.lookalikePct + '’i I/l/1/O/0 karışımı' : '') + ': obfuscator kullanılmış. Ticari/korumalı modlar da böyledir; ama zararlılar analizi zorlaştırmak için kullanır.', 'Obfuscate Detector aracıyla hangi aracın kullanıldığına bak.'); }
  /* --- tanimlayici tutarliligi --- */
  const main = out.descriptors.find((d) => d.main); if (main && main.main) { const cn = main.main.replace(/\./g, '/'); if (!classSet.has(cn)) F('jar_nomain', 'med', 'Ana sınıf jar içinde yok', main.main + ' (' + main.file + ') jar’da bulunamadı: yükleyici başka bir yerden sınıf yüklüyor, jar bozuk ya da tanımlayıcı yanıltıcı olabilir.', ''); }
  for (const d of out.descriptors) if (d.entry.length) for (const x of d.entry) { const v = x.split(': ')[1] || ''; const cn = v.split('::')[0].replace(/\./g, '/'); if (cn && !classSet.has(cn) && classSet.size) { F('jar_noentry', 'low', 'Giriş noktası sınıfı jar içinde yok', x + ' (' + d.file + ')', ''); break; } }
  if (!out.descriptors.length) F('jar_nodesc', out.classCount ? 'low' : 'info', 'Mod/eklenti tanımlayıcısı yok', 'plugin.yml, fabric.mod.json, mods.toml vb. bulunamadı. Kütüphane/yükleyici ya da tanımlayıcısı silinmiş bir dosya olabilir; Minecraft’ın yüklemeyeceği bir jar’dır.', '');
  if (out.descriptors.length > 1) F('jar_multi', 'info', 'Birden çok yükleyici için tanımlayıcı', out.descriptors.map((d) => d.label).join(' + ') + ' — çoklu platform (hibrit) jar.', '');
  const bk = out.descriptors.find((d) => d.loader === 'bukkit' || d.loader === 'paper'); if (bk) { const declared = new Set(bk.deps.map((d) => d.id.toLowerCase())); const miss = []; for (const [pre, nm] of JI_PLUG) { if (!nm || declared.has(nm.toLowerCase())) continue; if ([...refOwners].some((o) => o.startsWith(pre)) && ![...classSet].some((c) => c.startsWith(pre))) miss.push(nm); } if (miss.length) F('jar_undeclared', 'info', 'Bildirilmemiş eklenti bağımlılığı', miss.join(', ') + ' API’sini kullanıyor ama plugin.yml’de depend/softdepend olarak yazmıyor: bu eklenti yoksa hata verebilir.', 'Bağımlılıkları plugin.yml’e ekle ya da bu eklentileri kur.'); }
  if (out.signed) F('jar_signed', 'info', 'Jar imzalı', 'META-INF içinde imza dosyaları var (imza geçerliliği bu araçta doğrulanmaz).', '');
  out.counts = { high: 0, med: 0, low: 0, info: 0 }; for (const f of out.findings) out.counts[f.sev] = (out.counts[f.sev] || 0) + 1;
  return out;
}
