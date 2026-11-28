// PyInstaller .pyc fonksiyon duzeyi analiz testleri (sentetik, ZARARSIZ; python3 gerekir, yoksa ATLAR): node tools/test/pycfunc.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { loadEngine, scan, allIds } from './engine.mjs'; import { buildNet, IL } from './gen/netbuild.mjs';
const E = loadEngine(); let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pyc-')); const stub = path.join(tmp, 'stub.exe'); const host = buildNet({ methods: [{ name: 'M', il: () => [...IL.ret] }] }).bytes.slice(); new DataView(host.buffer).setUint32(0x58 + 208, 0, true); new DataView(host.buffer).setUint32(0x58 + 212, 0, true); fs.writeFileSync(stub, host);
const out = path.join(tmp, 'pyi.exe'); const g = spawnSync('python3', [new URL('./gen/build_pyc.py', import.meta.url).pathname, stub, out], { encoding: 'utf8' });
if (g.status !== 0) { console.log('ATLANDI: python3 ile örnek üretilemedi: ' + (g.stderr || g.error || '').toString().slice(0, 120)); process.exit(0); }
const flat = (r, a = []) => { a.push(r); for (const c of r.children || []) flat(c, a); return a; };
const r = await scan(E, 'pyi.exe', fs.readFileSync(out), 'deep'); const ids = r.findings.map((f) => f.id);
ok(ids.includes('pyi_pack') && r.info.pyinstaller && r.info.pyinstaller.codeObjs > 0, 'PyInstaller tanındı, kod nesneleri okundu: ' + (r.info.pyinstaller && r.info.pyinstaller.py) + ' / ' + (r.info.pyinstaller && r.info.pyinstaller.codeObjs));
const ex = r.findings.find((f) => f.id === 'pyc_exfil'); ok(ex && ex.sev === 'high' && ex.ev.some((e) => /steal/.test(e)), 'aynı fonksiyonda DPAPI + tarayıcı yolu + ağ: pyc_exfil (high), kanıt: ' + (ex && ex.ev[0]));
ok(ex && !ex.ev.some((e) => /fine/.test(e)), 'yalnız ağ kullanan fonksiyon (fine) işaretlenmedi');
const dyn = r.findings.find((f) => f.id === 'pyc_dyn'); ok(dyn && dyn.ev.some((e) => /load/.test(e)), 'aynı fonksiyonda b64decode + exec: pyc_dyn');
ok(!r.findings.some((f) => f.id === 'pyc_exfil' && f.ev.some((e) => /splitmod/.test(e))), 'toplama ve gönderme ayrı fonksiyonlarda: fonksiyon düzeyinde alarm yok');
ok(!r.findings.some((f) => f.id === 'pyc_nofunc'), 'bu Python sürümü için işlev desteği var (nofunc yok)');
fs.rmSync(tmp, { recursive: true, force: true }); console.log(bad ? '\n' + bad + ' BAŞARISIZ' : '\nhepsi geçti'); process.exit(bad ? 1 : 0);
