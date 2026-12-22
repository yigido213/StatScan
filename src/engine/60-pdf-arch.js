/* ---------- v3.6: PDF nesne/akis analizi, gzip/TAR, CAB/RAR/7z ust bilgi ----------
   YAPILMAYANLAR: sifreli PDF akislari cozulmez; JBIG2/JPX/DCT cozulmez; PDF JavaScript calistirilmaz/yorumlanmaz; RAR/7z icerik listesi cikarilmaz (yalniz ust bilgi/sifreleme bayragi). */
async function inflateAny(u8, fmt, cap) {
  const ds = new DecompressionStream(fmt); const reader = new Blob([u8]).stream().pipeThrough(ds).getReader(); const parts = []; let tot = 0;
  for (;;) { let r; try { r = await reader.read(); } catch (e) { break; } if (r.done) break; tot += r.value.length; if (tot > cap) { try { await reader.cancel(); } catch (e) {} const e = new Error('limit'); e.partial = true; throw e; } parts.push(r.value); }
  const out = new Uint8Array(tot); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
function pdfNorm(t) { return t.replace(/#([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))); }
async function analyzePdf(u8, name, st, depth) {
  const cfg = st.cfg; const F = []; const kids = []; const L = []; const info = { kind: 'PDF' }; const raw = latin1(u8.subarray(0, Math.min(u8.length, 60e6)));
  const ver = /^%PDF-(\d\.\d)/.exec(raw); info.pdf = { version: ver ? ver[1] : '?', objects: (raw.match(/\b\d+\s+\d+\s+obj\b/g) || []).length, eof: (raw.match(/%%EOF/g) || []).length };
  const lastEof = raw.lastIndexOf('%%EOF'); if (lastEof > 0 && u8.length - lastEof > 1030) F.push(mk('pdf_trailing', 'low', 5, 'PDF sonunda ' + (u8.length - lastEof - 5) + ' bayt ek veri', '%%EOF işaretinden sonra veri var: eklenmiş yük ya da gizli içerik olabilir (PDF okuyucular yok sayar).', 'Sondaki veriyi ayrıca incele.', ['ofset ' + (lastEof + 5)], 'obf', { basis: 'fact', loc: [{ o: lastEof + 5, n: Math.min(256, u8.length - lastEof - 5), l: 'ek veri' }] }));
  if (info.pdf.eof > 2) F.push(mk('pdf_incr', 'info', 1, 'PDF’e ' + info.pdf.eof + ' kez güncelleme eklenmiş', 'Birden çok %%EOF: belge artımlı güncellenmiş (imza, form doldurma ya da sonradan değişiklik).', '—', [], 'arch', { basis: 'fact' }));
  const obf = []; const keys = {}; const norm = pdfNorm(raw); if (norm.length !== raw.length) { for (const m of raw.matchAll(/\/[A-Za-z]*#[0-9A-Fa-f]{2}[A-Za-z0-9#]*/g)) { const n = pdfNorm(m[0]); if (/^\/(?:JavaScript|JS|Launch|OpenAction|EmbeddedFile|URI|AA|SubmitForm|RichMedia|XFA)$/.test(n)) obf.push(m[0] + ' → ' + n); if (obf.length > 4) break; } }
  if (obf.length) F.push(mk('pdf_nameobf', 'high', 14, 'PDF anahtar adları #XX ile gizlenmiş', 'Hassas anahtarlar (ör. /JavaScript) onaltılık kaçışla yazılmış: yalnızca basit imza taramasını atlatmaya yarayan, meşru PDF’lerde neredeyse hiç görülmeyen bir biçim.', 'Çözülmüş adlarla birlikte aşağıdaki bulguları değerlendir.', obf.slice(0, 3), 'obf', { basis: 'fact', mitre: ['T1027'] }));
  const scanText = async (t, label) => { for (const k of ['/JavaScript', '/JS', '/Launch', '/OpenAction', '/AA', '/EmbeddedFile', '/URI', '/SubmitForm', '/GoToR', '/GoToE', '/RichMedia', '/XFA', '/AcroForm', '/Encrypt', '/ObjStm', '/JBIG2Decode', '/Names']) { const re = new RegExp(k.replace('/', '\\/') + '(?![A-Za-z])', 'g'); const n = (t.match(re) || []).length; if (n) keys[k] = (keys[k] || 0) + n; } };
  await scanText(norm, 'ham');
  /* akislar */
  const streams = []; { const re = /stream\r?\n/g; let m, guard = 0; while ((m = re.exec(raw)) && guard++ < 6000) { const s = m.index + m[0].length; const e = raw.indexOf('endstream', s); if (e < 0) break; const ds = raw.lastIndexOf('obj', m.index); const dict = raw.slice(Math.max(ds, m.index - 1500), m.index); streams.push({ s, e, dict: pdfNorm(dict) }); re.lastIndex = e + 9; } }
  info.pdf.streams = streams.length; let decoded = 0, failed = 0, jsText = ''; const urls = new Set(); const embedded = [];
  for (const sm of streams) { if (decoded >= 200) break; const flate = /\/FlateDecode|\/Fl\b/.test(sm.dict); const wantDeep = flate || /\/Type\s*\/EmbeddedFile/.test(sm.dict) || sm.e - sm.s < 20000; if (!wantDeep) continue; let d = u8.subarray(sm.s, sm.e); if (/\/Encrypt/.test(raw)) { failed++; continue; } if (flate) { try { d = await inflateAny(d, 'deflate', Math.min(st.entryCap, 32e6)); } catch (e) { failed++; if (e.partial) limitHit(st, 'size', 'Bir PDF akışı sınırı aştığı için kesildi.'); continue; } } decoded++; const tx = latin1(d.subarray(0, Math.min(d.length, 2e6))); const ntx = pdfNorm(tx); if (/\/Type\s*\/EmbeddedFile|\/Subtype\s*\/(?:application|text)/.test(sm.dict) && d.length > 8 && embedded.length < 6) embedded.push({ d, label: (sm.dict.match(/\/(?:F|UF)\s*\(([^)]{1,60})\)/) || [])[1] }); if (printableRatio(d.subarray(0, Math.min(4000, d.length))) > 0.7) { await scanText(ntx, 'akış'); const jm = /(?:app\.(?:launchURL|alert|setTimeOut|setInterval)|this\.exportDataObject|util\.printf|unescape\s*\(|eval\s*\(|String\.fromCharCode|Collab\.(?:collectEmailInfo|getIcon)|media\.newPlayer|getAnnots|spell\.customDictionaryOpen|SOAP\.|\.exportDataObject|submitForm)/.exec(ntx); if (jm && (/\/JS|\/JavaScript/.test(sm.dict) || /function\s|var\s/.test(ntx.slice(0, 4000)))) jsText += '\n' + ntx.slice(0, 200000); for (const u of ntx.matchAll(/\/URI\s*\(([^)]{4,200})\)/g)) urls.add(u[1]); } }
  for (const u of norm.matchAll(/\/URI\s*\(([^)]{4,200})\)/g)) urls.add(u[1]); const jsInline = [...norm.matchAll(/\/JS\s*\(((?:\\.|[^)\\]){4,4000})\)/g)].map((m) => m[1]).join('\n'); jsText += '\n' + jsInline; const jsHex = [...norm.matchAll(/\/JS\s*<([0-9A-Fa-f\s]{8,8000})>/g)].map((m) => latin1(hexBytes(m[1].replace(/\s+/g, '')))).join('\n'); jsText += '\n' + jsHex; jsText = jsText.trim();
  info.pdf.keys = keys; info.pdf.urls = [...urls].slice(0, 20);
  L.push(led('pdf', 'PDF nesne/akış çözümleme (FlateDecode, anahtar adı çözme, /JS, /URI, gömülü dosya)', failed || /\/Encrypt/.test(raw) ? 'partial' : 'done', decoded + ' akış çözüldü' + (failed ? ', ' + failed + ' akış çözülemedi' : '') + (keys['/Encrypt'] ? '; belge şifreli: akışlar okunamadı' : '') + '. JS çalıştırılmaz'));
  if (keys['/Encrypt']) F.push(mk('pdf_encrypted', 'low', 4, 'PDF şifreli', 'Belge /Encrypt sözlüğü içeriyor; akışlar çözülemediği için içerik (JS, ekler) taranamadı. Parolasız açılan şifreli PDF’ler de vardır (yalnız sahip parolası).', 'Parolayı biliyorsan şifreyi kaldırıp yeniden tara.', [], 'obf', { basis: 'fact' }));
  const hasJS = (keys['/JS'] || 0) + (keys['/JavaScript'] || 0) > 0 || jsText.length > 0; const auto = (keys['/OpenAction'] || 0) + (keys['/AA'] || 0) > 0;
  if (hasJS) { const sus = jsText ? /eval\s*\(|unescape\s*\(|String\.fromCharCode|app\.launchURL|this\.exportDataObject|util\.printf|Collab\.|media\.newPlayer|getAnnots|spell\.custom|\.replace\(\/|new\s+ActiveXObject/.exec(jsText) : null; F.push(mk('pdf_js', sus ? 'high' : 'med', sus ? 20 : (auto ? 12 : 8), 'PDF içinde JavaScript' + (auto ? ' (otomatik eylemle)' : '') + (sus ? ' — şüpheli çağrı: ' + clip(sus[0], 30) : ''), 'PDF /JS ya da /JavaScript eylemi içeriyor' + (auto ? ' ve /OpenAction//AA ile açılışta tetiklenebiliyor' : '') + '. Formlar ve doğrulamalar meşru JS kullanır; zararlı PDF’ler açıkları sömürmek için de kullanır' + (sus ? ' (kodda ' + clip(sus[0], 40) + ' görüldü).' : '.') + ' Kod çalıştırılmadı.', 'JS’i devre dışı bırakılmış bir okuyucuda aç; kodu oku.', [clip(jsText.replace(/\s+/g, ' '), 140) || '/JS anahtarı'], 'office', { basis: sus ? 'inference' : 'fact', mitre: ['T1204.002', 'T1059.007'] })); if (jsText) { const jh = newHits(); runRules(jsText, jh, 'PDF JS›', 'script', st); hitsToFindings(jh, F); if (cfg.deobf) { const ctx = { st, hits: jh, F, kids, name, depth, seen: new Set(), count: 0 }; try { await deobf(jsText, ctx, 0); hitsToFindings(jh, F); } catch (e) {} } } }
  if (keys['/Launch']) F.push(mk('pdf_launch', 'high', 20, 'PDF /Launch eylemi', 'Belge bir programı/dosyayı başlatmayı isteyen /Launch eylemi içeriyor. Modern okuyucular sorar veya engeller; saldırılarda yaygın bir yöntemdi.', 'Açma; hedef komutu oku.', [(/\/Launch[\s\S]{0,160}/.exec(norm) || [''])[0].replace(/\s+/g, ' ').slice(0, 120)], 'office', { basis: 'fact', mitre: ['T1204.002'] }));
  if (keys['/RichMedia'] || keys['/XFA']) F.push(mk('pdf_rich', 'low', 5, 'PDF’te RichMedia/XFA içeriği', 'Flash/RichMedia ve XFA formları geçmişte çok sayıda açıkla ilişkilendirildi; çoğu okuyucuda artık desteklenmiyor.', 'Güncel okuyucu kullan.', Object.keys(keys).filter((k) => /Rich|XFA/.test(k)), 'office', { basis: 'fact', mitre: ['T1203'] }));
  if (keys['/JBIG2Decode']) F.push(mk('pdf_jbig2', 'info', 2, 'PDF’te JBIG2 görüntü akışı', 'JBIG2 çözücüsünde geçmişte sıfır-tık açıkları görüldü (ör. FORCEDENTRY). Varlığı tek başına zararlı değildir; akış incelenmedi.', 'Okuyucuyu güncel tut.', [], 'office', { basis: 'fact' }));
  if (urls.size) { const susU = [...urls].filter((u) => /^(?:https?:\/\/)?(?:\d{1,3}(?:\.\d{1,3}){3}|[^/]+\.(?:xyz|top|tk|ru|icu|cn)\b)|\.(?:exe|scr|js|hta|bat|jar|msi)(?:\?|$)/i.test(u)); if (susU.length) F.push(mk('pdf_uri', 'med', 8, 'PDF’te şüpheli bağlantı (' + susU.length + ')', 'PDF’teki /URI eylemleri doğrudan IP, riskli alan adı uzantısı ya da çalıştırılabilir dosya adresine gidiyor.', 'Bağlantıya tıklama; adresi araştır.', susU.slice(0, 3).map((u) => clip(u, 80)), 'net', { basis: 'inference', mitre: ['T1566.002'] })); }
  const emb = (keys['/EmbeddedFile'] || 0); if (emb) F.push(mk('pdf_embedded', 'low', 6, 'PDF’e gömülü dosya (' + emb + ')', 'Belge EmbeddedFile akışları taşıyor. Fatura/ek amaçlı meşru kullanımı vardır; zararlı yükü saklamanın da yoludur.', 'Gömülü dosyalar ayrıca taranıyor.', embedded.map((e) => e.label || '(adsız)'), 'office', { basis: 'fact', mitre: ['T1027.009'] }));
  let k = 0; for (const e of embedded) { if (depth + 1 > cfg.depth || !cfg.parse) { limitHit(st, 'depth', 'Derinlik/mod sınırı nedeniyle PDF gömülü dosyası taranmadı.'); break; } kids.push(await scanBuffer(e.d.slice(), name + ' › PDF eki ' + (e.label || '#' + (++k)), st, depth + 1)); }
  if (cfg.ioc) { const io = newIoc(); addIoc(io, norm.slice(0, 4e6) + '\n' + jsText, cfg.ioc); const fi = finalizeIoc(io); if (fi) info.iocs = fi; }
  if (hasJS && auto && keys['/EmbeddedFile'] && keys['/Launch']) F.push(mk('pdf_combo', 'high', 10, 'PDF: otomatik eylem + JS + ek + Launch birlikte', 'Dört riskli özellik tek belgede.', '—', [], 'office', { basis: 'heuristic' }));
  dedupF(F); return { findings: F, info, children: kids, analyses: L };
}
/* gzip + TAR */
function tarList(u8) {
  if (u8.length < 512) return null; const ok = u8.length > 262 && ascii(u8, 257, 262) === 'ustar'; if (!ok) { let sum = 0, chk = 0; for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : u8[i]; const f = ascii(u8, 148, 156).replace(/\0.*$/, '').trim(); chk = parseInt(f, 8); if (!(chk === sum) || !u8[0]) return null; }
  const out = []; let p = 0, guard = 0; let longName = null; while (p + 512 <= u8.length && guard++ < 20000) { if (u8[p] === 0) { p += 512; if (u8[p] === 0 || p >= u8.length) break; continue; } let nm = ascii(u8, p, p + 100).replace(/\0.*$/, ''); const pre = ascii(u8, p + 345, p + 500).replace(/\0.*$/, ''); if (pre && ascii(u8, p + 257, p + 262) === 'ustar') nm = pre + '/' + nm; const size = parseInt(ascii(u8, p + 124, p + 136).replace(/\0.*$/, '').trim() || '0', 8) || 0; const type = String.fromCharCode(u8[p + 156] || 48); const link = ascii(u8, p + 157, p + 257).replace(/\0.*$/, ''); const mode = parseInt(ascii(u8, p + 100, p + 108).replace(/\0.*$/, '').trim() || '0', 8) || 0; const data = p + 512;
    if (type === 'L') { longName = ascii(u8, data, data + Math.min(size, 4096)).replace(/\0.*$/, ''); p = data + Math.ceil(size / 512) * 512; continue; }
    if (longName) { nm = longName; longName = null; } if (type !== 'x' && type !== 'g') out.push({ name: nm, size, type, link, mode, off: data }); p = data + Math.ceil(size / 512) * 512; if (out.length > 5000) break; }
  return out;
}
async function analyzeTarFiles(u8, name, st, depth, ents, F, kids, label) {
  const cfg = st.cfg; const SUSP = /\.(?:exe|dll|scr|bat|cmd|ps1|vbs|js|jse|hta|jar|lnk|sh|elf|so|msi|apk|py|pl|rb)$/i; let scanned = 0; const odd = [];
  for (const e of ents) { if (/(^|\/)\.\.(\/|$)|^\//.test(e.name)) odd.push('yol atlama: ' + e.name); if (e.type === '2' && /^\/|\.\.\//.test(e.link)) odd.push('simge bağı ' + e.name + ' → ' + e.link); if ((e.mode & 0o4000) && e.type === '0') odd.push('setuid: ' + e.name); }
  if (odd.length) F.push(mk('tar_traversal', 'high', 16, 'Arşivde yol atlama / tehlikeli girdi', 'Girdi adı “../” içeriyor, mutlak yol ya da dışarı işaret eden simge bağı/setuid bit taşıyor: çıkarma sırasında hedef dizin dışına yazma saldırısı (zip-slip kalıbı).', 'Arşivi açma; girdi adlarını incele.', odd.slice(0, 4), 'arch', { basis: 'fact', mitre: ['T1574'] }));
  for (const e of ents) { if (e.type !== '0' && e.type !== '\0') continue; if (scanned >= 40 || e.size < 4 || e.off + e.size > u8.length) continue; const d = u8.subarray(e.off, e.off + e.size); const k = sniff(d, e.name); if (k === 'bin' && !SUSP.test(e.name)) continue; if (k === 'text' && !SUSP.test(e.name)) continue; if (depth + 1 > cfg.depth || !cfg.parse) { limitHit(st, 'depth', 'Derinlik/mod sınırı nedeniyle arşiv içeriği taranmadı.'); break; } scanned++; const kr = await scanBuffer(d.slice(), name + ' › ' + e.name, st, depth + 1); if (kr.score > 0 || k === 'pe' || k === 'elf') kids.push(kr); }
  return scanned;
}
async function analyzeGzip(u8, name, st, depth) {
  const cfg = st.cfg; const F = []; const kids = []; const L = []; const info = { kind: 'gzip' }; let d = null, partial = false;
  try { d = await inflateAny(u8, 'gzip', Math.min(st.entryCap, 64e6)); } catch (e) { partial = !!e.partial; }
  if (!d) { L.push(led('gz', 'gzip açma', 'partial', partial ? 'açılmış boyut sınırı aşıldı' : 'akış çözülemedi (bozuk/çok parçalı olabilir)')); F.push(mk('arch_unsupported', 'info', 3, 'gzip içeriği açılamadı', partial ? 'Açılmış boyut sınırı aştığı için içerik taranmadı (sıkıştırma bombası olabilir).' : 'Akış çözülemedi.', 'Güvenli ortamda aç ve tekrar tara.', [], 'arch', { basis: 'fact' })); return { findings: F, info, children: kids, analyses: L }; }
  info.unpacked = d.length; const ratio = d.length / Math.max(1, u8.length); if (ratio > 500 && d.length > 5e6) F.push(mk('arch_bomb', 'med', 8, 'Aşırı yüksek sıkıştırma oranı (' + Math.round(ratio) + '×)', 'Küçük dosya çok büyük veriye açılıyor: sıkıştırma bombası ya da boş/tekrarlı veri.', 'Açmadan önce kaynak sınırı koy.', [u8.length + ' → ' + d.length + ' bayt'], 'arch', { basis: 'fact' }));
  const ents = tarList(d); if (ents) { info.kind = 'tar.gz arşivi'; info.entries = ents.slice(0, 200).map((e) => ({ n: e.name, size: e.size })); const n = await analyzeTarFiles(d, name, st, depth, ents, F, kids); L.push(led('tar', 'TAR içeriği (' + ents.length + ' girdi; ' + n + ' dosya tarandı)', 'done', 'yalnızca çalıştırılabilir/betik/ikili türler taranır')); }
  else if (depth + 1 <= cfg.depth && cfg.parse) { kids.push(await scanBuffer(d.slice(), name.replace(/\.gz$/i, '') + ' (açılmış)', st, depth + 1)); L.push(led('gz', 'gzip açma ve içeriği tarama', 'done', d.length + ' bayt')); } else limitHit(st, 'depth', 'Derinlik/mod sınırı nedeniyle gzip içeriği taranmadı.');
  return { findings: F, info, children: kids, analyses: L };
}
function rarVint(u8, p, end) { let v = 0, s = 0, n = 0; while (p < end && n < 9) { const b = u8[p++]; v += (b & 0x7f) * Math.pow(2, s); s += 7; n++; if (!(b & 0x80)) return { v, p, n }; } return { v, p, n, bad: true }; }
function rarEncInfo(u8) {
  const out = { rar: true, locked: false, header: false, files: 0, version: '1.5–4.x' };
  let enc = false;
  const isV5 = u8.length >= 8 && u8[6] === 1 && u8[7] === 0;
  if (isV5) {
    out.version = '5.x';
    let p = 8; const end = u8.length;
    for (let guard = 0; guard < 20000 && p + 6 <= end; guard++) {
      const hs = rarVint(u8, p + 4, end); if (hs.bad || hs.v < 2 || hs.v > 0x1000000) break;
      const hdrStart = hs.p, hdrEnd = hdrStart + hs.v; if (hdrEnd > end) break;
      const ty = rarVint(u8, hdrStart, hdrEnd); if (ty.bad) break;
      const hf = rarVint(u8, ty.p, hdrEnd); if (hf.bad) break;
      let q = hf.p, extraSize = 0, dataSize = 0;
      if (hf.v & 1) { const x = rarVint(u8, q, hdrEnd); if (x.bad) break; extraSize = x.v; q = x.p; }
      if (hf.v & 2) { const x = rarVint(u8, q, hdrEnd); if (x.bad) break; dataSize = x.v; q = x.p; }
      if (ty.v === 4) { out.header = true; enc = true; }
      else if (ty.v === 2) {
        const ff = rarVint(u8, q, hdrEnd);
        if (!ff.bad) { q = ff.p; const us = rarVint(u8, q, hdrEnd);
          if (!us.bad) { q = us.p; const at = rarVint(u8, q, hdrEnd);
            if (!at.bad) { q = at.p; if (ff.v & 2) q += 4; if (ff.v & 4) q += 4; const ci = rarVint(u8, q, hdrEnd);
              if (!ci.bad) { q = ci.p; const ho = rarVint(u8, q, hdrEnd);
                if (!ho.bad) { q = ho.p; const nl = rarVint(u8, q, hdrEnd);
                  if (!nl.bad) { q = nl.p + nl.v;
                    if (extraSize > 0 && q <= hdrEnd) { const exEnd = Math.min(hdrEnd, q + extraSize); let r = q, fet = 0;
                      for (let g2 = 0; g2 < 64 && r < exEnd; g2++) { const rs = rarVint(u8, r, exEnd); if (rs.bad || rs.v < 1) break; const rt = rarVint(u8, rs.p, exEnd); if (rt.bad) break; if (rt.v === 1) { fet = 1; break; } let nx = rs.p + rs.v; if (nx > exEnd) nx = r + rs.v; if (nx <= r) break; r = nx; }
                      if (fet) { out.files++; enc = true; }
                    }
                  } } } } } }
      } else if (ty.v === 5) break;
      const next = hdrEnd + dataSize; if (next <= p) break; p = next;
    }
  } else {
    let p = 7; const end = u8.length;
    for (let guard = 0; guard < 20000 && p + 7 <= end; guard++) {
      const ty = u8[p + 2], fl = u8[p + 3] | (u8[p + 4] << 8), sz = u8[p + 5] | (u8[p + 6] << 8);
      if (sz < 7 || p + sz > end) break;
      if (ty === 0x73) { if (fl & 0x0080) { out.header = true; enc = true; } }
      else if (ty === 0x74) { if (fl & 0x0004) { out.files++; enc = true; } }
      else if (ty === 0x7b) break;
      let next = p + sz; if (fl & 0x8000) { if (p + sz + 4 > end) break; next += u8[p + sz] | (u8[p + sz + 1] << 8) | (u8[p + sz + 2] << 16) | (u8[p + sz + 3] << 24); }
      if (next <= p) break; p = next;
    }
  }
  out.locked = enc;
  return out;
}
async function analyzeTar(u8, name, st, depth) { const F = []; const kids = []; const ents = tarList(u8) || []; const info = { kind: 'TAR arşivi', entries: ents.slice(0, 200).map((e) => ({ n: e.name, size: e.size })) }; const n = await analyzeTarFiles(u8, name, st, depth, ents, F, kids); return { findings: F, info, children: kids, analyses: [led('tar', 'TAR içeriği (' + ents.length + ' girdi; ' + n + ' dosya tarandı)', 'done', 'yalnızca çalıştırılabilir/betik/ikili türler taranır')] }; }
/* CAB / RAR / 7z ust bilgi */
function analyzeContainerHdr(u8, kind, name, st) {
  const F = []; const L = []; const info = { kind: kind.toUpperCase() + ' arşivi' };
  if (kind === 'cab') { const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); if (u8.length > 36) { const cOff = dv.getUint32(16, true), nF = dv.getUint16(28, true), flags = dv.getUint16(30, true); const names = []; let p = cOff; if (flags & 4) { p = 36 + (dv.getUint16(36, true) ? 0 : 0); } let q = 36; if (flags & 4) q += 4 + dv.getUint16(34, true) * 0 + 0; for (let i = 0; i < nF && p + 16 < u8.length && i < 300; i++) { let j = p + 16, s = ''; while (j < u8.length && u8[j] && s.length < 200) s += String.fromCharCode(u8[j++]); names.push(s); p = j + 1; } info.entries = names.map((n) => ({ n })); info.files = nF; const bad = names.filter((n) => /\.\.[\\/]|^[\\/]|^[A-Za-z]:/.test(n)); const exe = names.filter((n) => /\.(?:exe|dll|scr|bat|cmd|ps1|vbs|js|hta|lnk|msi|sys|inf)$/i.test(n)); if (bad.length) F.push(mk('tar_traversal', 'high', 14, 'CAB’da yol atlama girdisi', 'Girdi adları “..\\” ya da mutlak yol içeriyor (CVE-2018-20250 tipi çıkarma saldırısı).', 'Açma.', bad.slice(0, 3), 'arch', { basis: 'fact', mitre: ['T1574'] })); if (exe.length) F.push(mk('arch_has_exe', 'info', 2, 'CAB içinde çalıştırılabilir/betik dosyalar (' + exe.length + ')', 'İçerik açılıp taranmadı; yalnızca dosya adları listelendi.', 'Açıp ayrıca tara.', exe.slice(0, 5), 'arch', { basis: 'fact' })); L.push(led('cab', 'CAB dosya listesi (başlık)', 'partial', nF + ' dosya adı okundu; içerik (MSZIP/LZX) açılmaz')); } }
  else if (kind === 'rar') {
    const enc = rarEncInfo(u8); info.encryption = enc; info.rarVersion = enc.version;
    if (enc.locked) {
      F.push(mk('arch_encrypted', 'low', 6, enc.header ? 'RAR arşivi parola korumalı (başlıklar şifreli)' : 'RAR arşivinde parola korumalı girdiler', 'Dosya adları ve içerik parola olmadan okunamıyor. Zararlı e-postalar tarayıcıları atlatmak için sıkça parolalı arşiv kullanır; kurumsal kullanımı da yaygındır.', 'Arşivi izole ortamda açıp içindeki dosyaları StatScan’e bırak; RAR bu uygulamada açılamıyor.', [enc.header ? 'başlıklar şifreli' : enc.files + ' şifreli girdi'], 'obf', { basis: 'fact', mitre: ['T1027.013'] }));
    }
    L.push(led('rar', 'RAR üst bilgi (sürüm, başlık şifreleme)', 'partial', 'içerik/dosya listesi çıkarılmaz; arşivi açıp tara'));
  }
  else { const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); if (u8.length >= 32) { const nOff = Number(dv.getBigUint64(12, true)), nLen = Number(dv.getBigUint64(20, true)); const hdrAt = 32 + nOff; info.sevenZip = { next: nOff, len: nLen }; if (hdrAt + 1 <= u8.length && u8[hdrAt] === 0x17) F.push(mk('arch_encrypted', 'low', 4, '7z başlığı sıkıştırılmış/şifreli olabilir', 'Üst başlık kodlanmış (EncodedHeader). Bu sıradan sıkıştırma da olabilir; AES parolası ancak içerik açılırken kesinleşir.', 'Arşivi güvenli ortamda aç.', [], 'obf', { basis: 'heuristic' })); } L.push(led('7z', '7z üst bilgi', 'partial', 'içerik açılmaz; arşivi açıp tara')); }
  return { findings: F, info, children: [], analyses: L };
}
