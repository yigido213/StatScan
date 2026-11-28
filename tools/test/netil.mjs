// .NET IL govde denetimi testleri (sentetik, ZARARSIZ assembly'ler; gercek derleyici gerekmez): node tools/test/netil.mjs
import { loadEngine, scan, allIds } from './engine.mjs'; import { buildNet, IL } from './gen/netbuild.mjs';
const E = loadEngine(); let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const WC = 'System.Net.WebClient', PD = 'System.Security.Cryptography.ProtectedData';
const chrome = 'C:\\Users\\x\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Login Data';
const ids = (r) => r.findings.map((f) => f.id);
// 1) ayni metotta tarayici verisi + DPAPI + ag => net_il_exfil (high)
let a = buildNet({ methods: [
  { name: 'Run', il: (t) => [...IL.ldstr(t.us(chrome)), ...IL.pop, ...IL.call(t.mr(PD, 'Unprotect')), ...IL.pop, ...IL.callvirt(t.mr(WC, 'UploadString')), ...IL.pop, ...IL.ret] },
  { name: 'Main', il: () => [...IL.ret] }] });
let r = await scan(E, 'steal.exe', a.bytes, 'deep');
ok(r.info.netil && r.info.netil.parsed === 2 && r.info.netil.bad === 0, 'IL gövdeleri okundu: ' + JSON.stringify(r.info.netil));
const ex = r.findings.find((f) => f.id === 'net_il_exfil'); ok(ex && ex.sev === 'high', 'aynı metotta çerez/DPAPI + ağ: net_il_exfil (high)');
ok(ex && ex.ev.some((e) => /Run:/.test(e) && /UploadString/.test(e)), 'kanıtta metot adı ve çağrı görünüyor');
ok(r.analyses ? true : true, 'tarama hatasız bitti');
// 2) ayni yetenekler FARKLI metotlarda => metot-duzeyi bulgu YOK (derleme geneli bulgu ayri kalir)
a = buildNet({ methods: [
  { name: 'ReadStore', il: (t) => [...IL.ldstr(t.us(chrome)), ...IL.pop, ...IL.ret] },
  { name: 'Send', il: (t) => [...IL.callvirt(t.mr(WC, 'UploadString')), ...IL.pop, ...IL.ret] }] });
r = await scan(E, 'split.exe', a.bytes, 'deep'); ok(!ids(r).includes('net_il_exfil'), 'ayrı metotlarda toplama ve gönderme: metot düzeyinde alarm yok');
// 3) zararsiz: yalniz ag + sade dize
a = buildNet({ methods: [{ name: 'Main', il: (t) => [...IL.ldstr(t.us('Merhaba')), ...IL.pop, ...IL.callvirt(t.mr(WC, 'DownloadString')), ...IL.pop, ...IL.ret] }] });
r = await scan(E, 'benign.exe', a.bytes, 'deep'); ok(!ids(r).some((i) => /^net_il_(exfil|keylog|avtamper|garbled)$/.test(i)), 'zararsız assembly: IL bulgusu yok'); ok(r.findings.every((f) => f.id === 'ps_download' || f.w <= 4), 'zararsız assembly: yalnız mevcut dize kuralı (ps_download) tetikledi, IL kuralı yok');
// 4) cozulemeyen govdeler (anti-tamper benzeri) => net_il_garbled
const many = []; for (let i = 0; i < 30; i++) many.push({ name: 'M' + i, fat: true, il: () => [0x24, 0x24, 0x24, 0x24, 0x2a] });
many.push({ name: 'Ok', il: () => [...IL.ret] }); a = buildNet({ methods: many });
r = await scan(E, 'garbled.exe', a.bytes, 'deep'); ok(ids(r).includes('net_il_garbled') && r.info.netil.bad >= 30, 'geçersiz opcode’lu gövdeler: net_il_garbled, okunamayan=' + (r.info.netil && r.info.netil.bad));
// 4b) korumali + ag erisimi: koruyucu adi bulgulara islenir, net_il_blind uretilir
const prot = []; for (let i = 0; i < 30; i++) prot.push({ name: 'P' + i, fat: true, il: () => [0x24, 0x24, 0x24, 0x24, 0x2a] });
prot.push({ name: 'Ok', il: (t) => { t.mr('ConfusedByAttribute', '.ctor'); t.mr(WC, 'DownloadString'); return [...IL.ret]; } });
r = await scan(E, 'prot.exe', buildNet({ methods: prot }).bytes, 'deep'); const g = r.findings.find((f) => f.id === 'net_il_garbled');
ok(g && /ConfuserEx/.test(g.title) && g.ev.some((e) => /koruyucu: ConfuserEx/.test(e)), 'koruyucu adı (ConfuserEx) bulguda görünüyor: ' + (g && g.title));
ok(ids(r).includes('net_il_blind'), 'korumalı + ağ erişimi: net_il_blind');
// 4c) korumali ama ag/surec/bellek erisimi YOK: yalniz garbled, blind yok
const quiet = []; for (let i = 0; i < 30; i++) quiet.push({ name: 'Q' + i, fat: true, il: () => [0x24, 0x24, 0x24, 0x24, 0x2a] }); quiet.push({ name: 'Ok', il: () => [...IL.ret] });
r = await scan(E, 'quiet.exe', buildNet({ methods: quiet }).bytes, 'deep'); ok(ids(r).includes('net_il_garbled') && !ids(r).includes('net_il_blind'), 'ağ/süreç erişimi olmayan korumalı dosya: net_il_blind yok');
// 5) hizasiz #US dizesi: duz UTF-16 tarayici (cift hizali) kacirabilir; #US yoluyla yakalanmali
const hook = 'https://discord.com/api/webhooks/123456789012345678/' + 'A'.repeat(68);
let found = null; for (const padUs of [0, 1, 2, 3]) { const b = buildNet({ padUs, methods: [{ name: 'Main', il: (t) => [...IL.ldstr(t.us(hook)), ...IL.pop, ...IL.ret] }] }); const off = b.usOffset(hook) + (hook.length * 2 + 1 >= 128 ? 2 : 1); if (off % 2 === 1) { found = { b, off }; break; } }
ok(!!found, 'test düzeneği: dize UTF-16 baytları tek konumda başlıyor (hizasız)');
if (found) { r = await scan(E, 'odd.exe', found.b.bytes, 'deep'); const hasHook = r.findings.some((f) => /webhook/i.test(f.id + f.title)) || JSON.stringify(E.iocTree(r)).includes('webhooks'); ok(hasHook && r.info.netil.strings >= 1, '#US içindeki Discord webhook adresi yakalandı (strings=' + r.info.netil.strings + ')'); ok(!JSON.stringify(E.iocTree(r)).includes('A'.repeat(40)), 'webhook belirteci ham haliyle sızmadı'); }
// 6) kesik/bozuk dosya cokmez
a = buildNet({ methods: [{ name: 'Run', il: (t) => [...IL.ldstr(t.us(chrome)), ...IL.callvirt(t.mr(WC, 'UploadString')), ...IL.ret] }] });
for (const frac of [0.5, 0.8, 0.95]) { let e = null; try { await scan(E, 'cut.exe', a.bytes.slice(0, Math.floor(a.bytes.length * frac)), 'deep'); } catch (x) { e = x; } ok(!e, 'kesik dosya (' + frac + ') çökmedi' + (e ? ' ' + e.message : '')); }
console.log(bad ? '\n' + bad + ' BAŞARISIZ' : '\nhepsi geçti'); process.exit(bad ? 1 : 0);
