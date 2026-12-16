'use strict';
// Baslangic / Kalicilik Denetcisi host testi (STARTMOD): sahte PowerShell ile. Calistir: node tools/test/startup-host.cjs
const path = require('path'); const fs = require('fs');
const H = require(path.join(__dirname, '../../app/desktop/host.js')); const S = H.startupModule;
let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const env = { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files', APPDATA: 'C:\\Users\\a\\AppData\\Roaming' };
(async () => {
  let p = S.parseCommand('"C:\\Program Files\\App\\app.exe" --x', env); ok(p.exe === 'C:\\Program Files\\App\\app.exe' && p.args === '--x', 'tırnaklı komut');
  p = S.parseCommand('C:\\Program Files\\App\\app.exe /min', env); ok(p.exe === 'C:\\Program Files\\App\\app.exe' && p.args === '/min', 'tırnaksız boşluklu yol');
  p = S.parseCommand('%APPDATA%\\x\\y.exe', env); ok(p.exe === 'C:\\Users\\a\\AppData\\Roaming\\x\\y.exe', 'ortam değişkeni açılır');
  p = S.parseCommand('powershell.exe -w hidden -File C:\\Users\\Public\\a.ps1', env); ok(p.name === 'powershell.exe' && p.payload === 'C:\\Users\\Public\\a.ps1', 'kabuk yükü: ' + p.payload);
  p = S.parseCommand('\\SystemRoot\\System32\\smss.exe', env); ok(p.exe === 'C:\\Windows\\System32\\smss.exe', '\\SystemRoot\\ öneki');
  const sc = (e, sig) => S.scoreEntry(Object.assign({ env }, e), sig || null);
  ok(sc({ kind: 'run', command: '"C:\\Program Files\\Good\\g.exe"' }, { status: 'Valid' }).score === 0, 'imzalı Program Files kaydı 0');
  ok(sc({ kind: 'run', command: 'C:\\Users\\a\\AppData\\Local\\Temp\\x.exe' }, { status: 'NotSigned' }).level !== 'low', 'Temp + imzasız işaretlenir');
  ok(sc({ kind: 'run', command: 'powershell -nop -w hidden -enc SQBFAFgA' }, { status: 'Valid' }).score >= 35, 'kodlanmış PowerShell');
  ok(sc({ kind: 'winlogon', name: 'Shell', command: 'explorer.exe, evil.exe' }).score >= 55, 'Winlogon Shell değişmiş');
  ok(sc({ kind: 'winlogon', name: 'Shell', command: 'explorer.exe' }).score === 0, 'varsayılan Shell temiz');
  ok(sc({ kind: 'winlogon', name: 'Userinit', command: 'C:\\Windows\\system32\\userinit.exe,' }).score === 0, 'varsayılan Userinit temiz');
  ok(sc({ kind: 'run', command: 'C:\\Users\\a\\Downloads\\svchost.exe' }, { status: 'NotSigned' }).score >= 60, 'svchost taklidi Downloads’tan → yüksek');
  ok(sc({ kind: 'ifeo', name: 'notepad.exe', command: 'C:\\evil.exe' }).score >= 45, 'IFEO Debugger');
  ok(sc({ kind: 'run', command: 'C:\\Users\\a\\Desktop\\rapor.pdf.exe' }, null).score >= 30, 'çift uzantı');
  // sahte PowerShell
  const calls = []; const run = async (cmd, args) => {
    const s = args[args.length - 1]; calls.push(s.split('\n')[0].slice(-14)); const m = /#STARTUP:(\w+)/.exec(s) && /#STARTUP:(\w+)/.exec(s)[1];
    if (m === 'reg') return JSON.stringify([{ Kind: 'run', Where: 'HKCU\\...\\Run', Name: 'Updater', Value: 'C:\\Users\\a\\AppData\\Local\\Temp\\upd.exe' }, { Kind: 'run', Where: 'HKLM\\...\\Run', Name: 'Good', Value: '"C:\\Program Files\\Good\\g.exe"' }, { Kind: 'winlogon', Where: 'HKLM Winlogon', Name: 'Shell', Value: 'explorer.exe' }]);
    if (m === 'folder') return JSON.stringify([{ Where: 'C:\\Startup', Name: 'x.bat', Path: 'C:\\Startup\\x.bat', Size: 10, Time: '2026-01-01T00:00:00Z', Target: '', Args: '' }]);
    if (m === 'task') return JSON.stringify([{ Where: '\\Microsoft\\Windows\\X\\', Name: 'Ok', State: 'Ready', Author: 'Microsoft', User: 'SYSTEM', Run: 'Highest', Exec: 'C:\\Windows\\System32\\ok.exe', Args: '', Trig: 'Boot' }, { Where: '\\', Name: 'Evil', State: 'Ready', Author: '', User: 'SYSTEM', Run: 'Highest', Exec: 'powershell.exe', Args: '-w hidden -enc AAAA', Trig: 'Logon' }]);
    if (m === 'service') throw new Error('erişim yok');
    if (m === 'wmi') return '';
    if (m === 'sig') { const paths = [...s.matchAll(/'((?:[^']|'')*)'/g)].map((x) => x[1]); return JSON.stringify(paths.map((q) => ({ P: q, E: !/upd\.exe/.test(q) ? true : true, S: /Good|System32/.test(q) ? 'Valid' : 'NotSigned', N: /Good/.test(q) ? 'CN=Good Corp, O=Good' : '' }))); }
    return '';
  };
  const shown = []; const h = S.createStartupHost({ platform: 'win32', run, env, showItemInFolder: (x) => shown.push(x) }).handlers;
  const r = await h['startup:scan']();
  ok(!r.error && Array.isArray(r.entries), 'tarama döndü');
  ok(r.errors.length === 1 && r.errors[0].part === 'service', 'başarısız bölüm hata listesinde, diğerleri sürer');
  const upd = r.entries.find((x) => x.name === 'Updater'); ok(upd && upd.level !== 'low' && upd.sig && upd.sig.status === 'NotSigned', 'Temp’ten Updater işaretlendi');
  const ev = r.entries.find((x) => x.name === 'Evil'); ok(ev && ev.level === 'high' || ev && ev.score >= 35, 'kötü görev puanı ' + (ev && ev.score));
  ok(r.entries[0].score >= r.entries[r.entries.length - 1].score, 'puana göre sıralı');
  ok(r.collapsed === 1 && !r.entries.some((x) => x.name === 'Ok'), 'temiz Microsoft görevi daraltıldı');
  ok(r.entries.find((x) => x.name === 'Good').score === 0, 'imzalı Good temiz');
  const rv = await h['startup:reveal'](null, upd.id); ok(rv.ok && shown.length === 1, 'klasörde göster (yalnız tarama listesindeki yol)');
  ok((await h['startup:reveal'](null, 'e999')).error === 'nopath' && (await h['startup:reveal'](null, 'C:\\Windows\\x.exe')).error === 'nopath', 'rastgele yol reddedilir');
  ok((await S.createStartupHost({ platform: 'linux' }).handlers['startup:scan']()).unsupported === true, 'Windows dışında desteklenmez');
  const src = fs.readFileSync(path.join(__dirname, '../../app/desktop/host.js'), 'utf8'); const a = src.indexOf('const STARTMOD'), b = src.indexOf('const GAMEMOD'); const body = src.slice(a, b);
  ok(!/Remove-Item|Set-ItemProperty|Stop-Service|Disable-ScheduledTask|Unregister|Remove-ItemProperty|reg\s+delete|taskkill|fs\.(unlink|rm|write)/i.test(body), 'kaynakta silme/değiştirme komutu yok (salt okunur)');
  console.log(bad ? 'BAŞARISIZ ' + bad : 'TAMAM'); process.exit(bad ? 1 : 0);
})();
