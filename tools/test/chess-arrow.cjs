'use strict';
/* Satranç oku (chess-arrow.js) + canlı yakalama sayfası (capturePage) + kare okuma (readSquaresFromPixels) testleri. Electron gerektirmez. */
const os = require('os'), path = require('path'), fs = require('fs');
const A = require('../../app/desktop/chess-arrow.js');
const O = require('../../app/desktop/chess-overlay.js');
const T = require('../../app/desktop/chess-tracker.js');
let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
(async () => {
  // ---- noktalar ----
  const p = A.arrowPoints('e2e4', false); ok(p.join() === '4.5,6.5,4.5,4.5', 'arrowPoints: e2→e4 (beyaz bakış)');
  const pf = A.arrowPoints('e2e4', true); ok(pf.join() === '3.5,1.5,3.5,3.5', 'arrowPoints: e2→e4 (siyah bakış / çevrik)');
  const pk = A.arrowPoints('g1f3', false); ok(pk.join() === '6.5,7.5,5.5,5.5', 'arrowPoints: at hamlesi g1→f3');
  // ---- yol ----
  const d1 = A.arrowOutline(p), d2 = A.arrowOutline(A.arrowPoints('d1h5', false)), ds = A.arrowOutline(A.arrowPoints('a1b1', false));
  ok(/^M [\d.-]+ [\d.-]+( L [\d.-]+ [\d.-]+){6} A /.test(d1) && / Z$/.test(d1), 'arrowOutline: yuvarlak kuyruk (A yayı) + 7 köşe + kapalı yol');
  ok(d1 !== d2 && ds !== d1 && d2.length < 400, 'arrowOutline: kısa/uzun hamlede farklı, makul boyutta');
  ok(!/NaN|undefined/.test(d1 + d2 + ds), 'arrowOutline: sayısal bozukluk yok');
  ok(A.arrowOutline([1, 1, 1, 1]) === '', 'arrowOutline: sıfır uzunlukta boş');
  // kısa hamlede (1 kare) baş gövdeyi yutmaz: uç noktası tam hedefte kalır
  { const pts = A.arrowPoints('a1b1', false); const seg = A.arrowOutline(pts).match(/-?\d+\.\d+/g).map(Number); ok(seg.length >= 14 && Math.abs(seg.some((v) => Math.abs(v - 1.5) < .01)) , 'arrowOutline: koordinatlar tahta içinde'); }
  // ---- maske ----
  const m = A.arrowMask(p);
  ok(typeof m === 'function' && m(4.5, 6.5) && m(4.5, 5.6) && m(4.5, 4.6), 'arrowMask: kuyruk, gövde ve uç kapsanır');
  ok(m(4.5 - .14, 6.0) && !m(2.2, 6.0) && !m(6.8, 2.2), 'arrowMask: gövde çevresi kapsanır, uzak kareler kapsanmaz');
  ok(A.arrowMask(null) === undefined && A.arrowMask([1, 1, 1, 1])(2, 2) === false, 'arrowMask: boş/sıfır girdi güvenli');
  { const up = A.arrowMask(A.arrowPoints('e7e8q', false), { x: 2.08, y: .27 }); ok(up(2.2, .4) && up(4.5, .5), 'arrowMask: terfi rozeti (+ etiket) kapsanır'); }
  { const wide = A.arrowMask(A.arrowPoints('a1h8', false)); const dx = 1 / Math.SQRT2; ok(wide(.5 + dx * 3, 7.5 - dx * 3) && !wide(.5 + dx * 3 + .5, 7.5 - dx * 3 + .5) && !wide(.5 + dx * 3 - .5, 7.5 - dx * 3 - .5), 'arrowMask: çapraz ok gövdesi kapsanır, yanı kapsanmaz'); }
  // ---- tahmin okları ----
  const pr = A.predictionArrows(['e2e4', 'd2d4', 'g1f3'], false);
  ok((pr.markup.match(/<path /g) || []).length === 3 && (pr.markup.match(/<text /g) || []).length === 3 && /1\./.test(pr.markup) && /3\./.test(pr.markup), 'predictionArrows: 3 ok + 3 numara');
  ok(pr.mask(4.5, 5.5) && pr.mask(3.5, 5.5) && typeof pr.mask(0.5, 0.5) === 'boolean', 'predictionArrows: maske okları kapsar');
  ok(A.combinedMask(null)(1, 1) === false && A.combinedMask({})(1, 1) === false, 'combinedMask: boş tarif hiçbir yeri kapsamaz');
  { const cm = A.combinedMask({ points: A.arrowPoints('e2e4', false), badge: null, predict: { moves: ['d2d4'], flipped: false } }); ok(cm(4.5, 5.5) && cm(3.5, 5.5) && !cm(6.5, 1.5), 'combinedMask: ana ok + tahmin okları birlikte'); }
  // ---- sayfa + güncelleme betiği ----
  const page = A.arrowPage();
  ok(/id="arrow-layer"/.test(page) && /id="arrow" /.test(page) && /id="arrow-halo"/.test(page) && /linearGradient id="arrowFill"/.test(page) && /feDropShadow/.test(page) && /preserveAspectRatio="none"/.test(page), 'arrowPage: iki katmanlı (koyu hat + degrade dolgu), gölge, 8x8 svg');
  ok(!/id="origin"/.test(page) && /Content-Security-Policy/.test(page) && /id="promotion"/.test(page), 'arrowPage: eski nokta yok, CSP ve terfi rozeti var');
  const u = A.arrowUpdate('e2e4', false);
  ok(/getElementById\('arrow'\)/.test(u.script) && /setAttribute\('d', data\.path\)/.test(u.script) && /arrowFill/.test(u.script) && /arrow-layer/.test(u.script) && u.status === 'Hamle: e2 → e4' && u.points.length === 4 && u.badge === null && typeof u.mask === 'function' && !u.promotion && u.forced === false, 'arrowUpdate: betik + durum + maske + noktalar');
  const uq = A.arrowUpdate('e7e8q', false); ok(uq.promotion === 'Vezir' && uq.badge && /Vezir seç/.test(uq.script) && /· Vezir seç/.test(uq.status), 'arrowUpdate: terfi rozeti');
  // ---- zorunlu hamle oku: şeffaf mavi degrade ----
  const uf = A.arrowUpdate('g1f3', false, { forced: true });
  ok(uf.forced === true && /arrowForced/.test(uf.script) && /'opacity', data\.forced \? '\.8' : '1'/.test(uf.script) && /#07223a/.test(uf.script) && uf.status === 'Hamle: g1 → f3' && !uf.promotion, 'arrowUpdate(forced): mavi degrade + koyu mavi hat + %80 opaklık, durum metni aynı');
  ok(/linearGradient id="arrowForced"/.test(page) && /#74ceff/.test(page) && /linearGradient id="arrowFill"/.test(page) && /#ffc266/.test(page), 'arrowPage: normal (altın) ve zorunlu (mavi) degrade tanımlı');
  // Playwright varsa betiği gerçek DOM'da çalıştır
  let chromium = null; try { chromium = require('playwright').chromium; } catch (e) { /* yok */ }
  if (chromium) {
    const b = await chromium.launch({ args: ['--no-sandbox'] }); const pg = await b.newPage({ viewport: { width: 640, height: 640 } });
    const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    const html = page.replace('</style>', '</style><style>body{background:#b58863;display:grid;place-items:center;height:100vh}svg{width:640px;height:640px}</style>');
    await pg.setContent(html);
    await pg.evaluate((script) => { (0, eval)(script); }, u.script);
    const st = await pg.evaluate(() => ({ vis: document.getElementById('arrow-layer').getAttribute('visibility'), d: document.getElementById('arrow').getAttribute('d'), d2: document.getElementById('arrow-halo').getAttribute('d'), gx: document.getElementById('arrowFill').getAttribute('x1'), prom: document.getElementById('promotion').getAttribute('visibility'), fill: getComputedStyle(document.getElementById('arrow')).fill }));
    ok(st.vis === 'visible' && st.d === st.d2 && st.d.length > 30 && st.gx === '4.5' && st.prom === 'hidden' && /url\(/.test(st.fill), 'DOM: ok çizilir (d, degrade, görünürlük)');
    await pg.evaluate((script) => { (0, eval)(script); }, uq.script);
    const st2 = await pg.evaluate(() => ({ prom: document.getElementById('promotion').getAttribute('visibility'), text: document.getElementById('promotion-text').textContent, tr: document.getElementById('promotion').getAttribute('transform') }));
    ok(st2.prom === 'visible' && st2.text === 'Vezir seç' && /translate\(/.test(st2.tr), 'DOM: terfi yazısı görünür');
    await pg.evaluate((markup) => { const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 8 8'); svg.innerHTML = markup; document.body.append(svg); }, pr.markup);
    ok(await pg.evaluate(() => { const svg = document.querySelector('body > svg:last-of-type'); return svg && svg.querySelectorAll('path').length === 3 && svg.querySelectorAll('text').length === 3; }), 'DOM: tahmin okları eklenir');
    await pg.evaluate((script) => { (0, eval)(script); }, uf.script);
    const stf = await pg.evaluate(() => ({ fill: document.getElementById('arrow').getAttribute('fill'), op: document.getElementById('arrow-layer').getAttribute('opacity'), halo: document.getElementById('arrow-halo').getAttribute('fill'), gx: document.getElementById('arrowForced').getAttribute('x1') }));
    ok(stf.fill === 'url(#arrowForced)' && stf.op === '.8' && stf.halo === '#07223a' && stf.gx !== null, 'DOM: zorunlu hamlede ok şeffaf mavi çizilir (' + JSON.stringify(stf) + ')');
    await pg.evaluate((script) => { (0, eval)(script); }, u.script);
    const stn = await pg.evaluate(() => ({ fill: document.getElementById('arrow').getAttribute('fill'), op: document.getElementById('arrow-layer').getAttribute('opacity'), halo: document.getElementById('arrow-halo').getAttribute('fill') }));
    ok(stn.fill === 'url(#arrowFill)' && stn.op === '1' && stn.halo === '#241205', 'DOM: normal hamlede ok altın degradeye döner (' + JSON.stringify(stn) + ')');
    await pg.evaluate((script) => { (0, eval)(script); }, uf.script);
    await pg.screenshot({ path: path.join(os.tmpdir(), 'kovan-chess-arrow-test.png') });
    ok(!errs.length, 'DOM: betik hatası yok ' + errs.slice(0, 2).join(' | ')); await b.close();
  } else console.log('ATLANDI: playwright yok (DOM betiği çalıştırılmadı)');
  // ---- canlı yakalama sayfası ----
  const cfg = { fps: 15, boardPx: 420, flipped: false, region: { x: .1, y: .2, width: .5, height: .5 }, trackerModule: 'C:\\kovan\\chess-tracker.js', arrowModule: 'C:\\kovan\\chess-arrow.js' };
  const cp = O.capturePage(cfg);
  ok(/getDisplayMedia\(/.test(cp) && /readSquaresFromPixels/.test(cp) && /combinedMask/.test(cp) && /chess:masks/.test(cp) && /chess:mask/.test(cp) && /__startCapture/.test(cp), 'capturePage: akış + kare okuma + maske + IPC');
  ok(/getDisplayMedia\(\{ video: \{ frameRate: \{ ideal: cfg\.fps, max: cfg\.fps \} \}, audio: false \}\)/.test(cp) && /setInterval\(processFrame/.test(cp), 'capturePage: ses yok, hedef fps ile akış');
  const evil = O.capturePage(Object.assign({}, cfg, { trackerModule: '</script><script>alert(1)</script>' }));
  ok(!/<\/script><script>alert\(1\)<\/script>/.test(evil) && (evil.match(/<\/script>/g) || []).length === 1, 'capturePage: yapılandırma HTML betiğini kıramaz');
  ok(/state: "ended"/.test(cp) && /state: "error"/.test(cp) && /state: "live"/.test(cp), 'capturePage: live/ended/error bildirimleri');
  // ---- maskeli kare paketi ----
  const cells = Array.from({ length: 64 }, (_, i) => { const a = new Uint8Array(576); a.fill(i % 3); return { cells: a, background: [10, 20, 30], shade: i % 2 ? 2 : -1 }; });
  const un = O.unpackLiveMasks(cells);
  ok(un && un.length === 64 && un[0].length === 576 && un[0].background.join() === '10,20,30' && un[0].shade === undefined && un[1].shade === 2 && un[63][0] === 0, 'unpackLiveMasks: 64 kare + arka plan/gölge geri bağlanır');
  ok(O.unpackLiveMasks(null) === null && O.unpackLiveMasks([]) === null && O.unpackLiveMasks(cells.slice(0, 63)) === null && O.unpackLiveMasks(cells.map((c) => ({ cells: new Uint8Array(10), background: c.background }))) === null, 'unpackLiveMasks: bozuk/eksik paket reddedilir');
  // ---- ham pikselden kare okuma ----
  const W = 160, H = 160, buf = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; const light = (Math.floor(x / 20) + Math.floor(y / 20)) % 2 === 0; buf[i] = light ? 240 : 181; buf[i + 1] = light ? 217 : 136; buf[i + 2] = light ? 181 : 99; buf[i + 3] = 255; }
  // bir kareye taş benzeri koyu leke
  for (let y = 24; y < 36; y++) for (let x = 20; x < 32; x++) { const i = (y * W + x) * 4; buf[i] = 30; buf[i + 1] = 30; buf[i + 2] = 30; }
  const rect = { x: 0, y: 0, width: W, height: H };
  const fakeImg = { getSize: () => ({ width: W, height: H }), toBitmap: () => Buffer.from(buf.buffer) };
  const a1 = T.readSquares(fakeImg, rect, false), a2 = T.readSquaresFromPixels(buf, W, H, rect, false);
  ok(a1.length === 64 && a2.length === 64 && a1.every((mk, i) => mk.every((v, j) => v === a2[i][j]) && mk.background.join() === a2[i].background.join() && mk.shade === a2[i].shade), 'readSquaresFromPixels: NativeImage yoluyla birebir aynı sonuç');
  const s0 = a2[0], s9 = a2[9], s1 = a2[1]; ok(s9.some((v) => v === 1) && !s0.some((v) => v === 1) && s9.background.join() !== s1.background.join() && s9.shade !== undefined && !a2[63].some((v) => v === 2), 'readSquaresFromPixels: taş (ön plan) ve açık/koyu kare ayrımı');
  const covered = T.readSquaresFromPixels(buf, W, H, rect, false, (a, b) => a < 1 && b < 1);
  ok(covered[0].every((v) => v === 2) && covered[9].some((v) => v !== 2), 'readSquaresFromPixels: maskelenen kare (ok altında) okunmaz');
  // ---- zorunlu hamle bilgisi (sahte chess.js) ----
  const Fake = (legal, check, after) => function FakeChess() { this.moves = () => legal.map((m) => ({ ...m })); this.inCheck = () => !!check; this.move = () => after || null; this.isCheckmate = () => !!(after && after.mate); };
  const only = O.forcedInfo(Fake([{ from: 'e1', to: 'f1', san: 'Kf1' }], true), 'x', 'e1f1');
  ok(only && only.kind === 'only' && only.mate === null && only.san === 'Kf1' && only.check === true && only.uci === 'e1f1', 'forcedInfo: tek yasal hamle → zorunlu (kind only, SAN + şah)');
  ok(O.forcedInfo(Fake([{ from: 'e1', to: 'f1', san: 'Kf1' }], false), 'x', 'e1f1').check === false, 'forcedInfo: şah yoksa check=false');
  ok(O.forcedInfo(Fake([{ from: 'e2', to: 'e4', san: 'e4' }, { from: 'd2', to: 'd4', san: 'd4' }], false), 'x', 'e2e4') === null, 'forcedInfo: birden fazla yasal hamle (mat yok) → zorunlu değil');
  { const pr1 = O.forcedInfo(Fake([{ from: 'e7', to: 'e8', promotion: 'q', san: 'e8=Q+' }], false), 'x', 'e7e8q'); ok(pr1 && pr1.uci === 'e7e8q' && pr1.san === 'e8=Q+' && pr1.kind === 'only', 'forcedInfo: terfi hamlesi (uci + san)'); }
  ok(O.forcedInfo(Fake([{ from: 'e1', to: 'f1', san: 'Kf1' }], false), 'x', 'a2a4') === null, 'forcedInfo: öneri yasal değilse zorunlu değil');
  ok(O.forcedInfo(Fake([], false), 'x', 'e2e4') === null && O.forcedInfo(() => { throw new Error('x'); }, 'x', 'e2e4') === null && O.forcedInfo(function () { this.moves = () => null; this.inCheck = () => false; }, 'x', 'e2e4') === null, 'forcedInfo: boş/bozuk veri güvenli');
  // mat: anında şah mat, motorun zorunlu mat skoru (mate N), mat yoksa null
  { const fm = O.forcedInfo(Fake([{ from: 'd5', to: 'b7', san: 'Qb7#' }, { from: 'a1', to: 'a2', san: 'Ra2' }], false, { san: 'Qb7#', mate: true }), 'x', 'd5b7');
    ok(fm && fm.kind === 'mate' && fm.mate === 1 && fm.san === 'Qb7#' && fm.check === true && fm.uci === 'd5b7', 'forcedInfo: anında şah mat (birden çok yasal hamle olsa da) → kind mate, mate=1'); }
  { const fm2 = O.forcedInfo(Fake([{ from: 'd5', to: 'b7', san: 'Qb7' }, { from: 'a1', to: 'a2', san: 'Ra2' }], false, { san: 'Qb7', mate: false }), 'x', 'd5b7', 3);
    ok(fm2 && fm2.kind === 'mate' && fm2.mate === 3 && fm2.san === 'Qb7' && fm2.check === false, 'forcedInfo: motor zorunlu mat (score mate 3) → kind mate, mate=3'); }
  ok(O.forcedInfo(Fake([{ from: 'd5', to: 'b7', san: 'Qb7' }, { from: 'a1', to: 'a2', san: 'Ra2' }], false, { san: 'Qb7', mate: false }), 'x', 'd5b7', null) === null, 'forcedInfo: mat yok ve tek yasal hamle de değilse zorunlu değil');
  ok(O.forcedInfo(Fake([{ from: 'd5', to: 'b7', san: 'Qb7' }, { from: 'a1', to: 'a2', san: 'Ra2' }], false, { san: 'Qb7', mate: false }), 'x', 'd5b7', 1) === null, 'forcedInfo: mate 1 skoru ama chess.js mat demiyorsa uydurmaz');
  ok(O.forcedInfo(Fake([{ from: 'd5', to: 'b7', san: 'Qb7' }, { from: 'a1', to: 'a2', san: 'Ra2' }], false, { san: 'Qb7' }), 'x', 'd5b7', -2) === null, 'forcedInfo: negatif mate (rakip mat ediyor) zorunlu mat sayılmaz');
  { const fm3 = O.forcedInfo(Fake([{ from: 'e1', to: 'f1', san: 'Kf1' }], true, { san: 'Kf1#', mate: true }), 'x', 'e1f1', null); ok(fm3 && fm3.kind === 'mate' && fm3.mate === 1 && fm3.san === 'Kf1#', 'forcedInfo: tek yasal hamle aynı zamanda mat → mate öncelikli'); }
  ok(O.forcedLine({ kind: 'only', san: 'Kf1', uci: 'e1f1', check: true }) === 'Kf1 oynanmalı · şahtan kurtulmak için tek yasal hamle' && O.forcedTitle({ kind: 'only' }) === 'ZORUNLU HAMLE', 'forcedLine/forcedTitle: şah durumu (tek yasal hamle)');
  ok(O.forcedLine({ kind: 'only', san: 'e4', uci: 'e2e4', check: false }) === 'e4 oynanmalı · tek yasal hamle' && O.forcedLine(null) === '' && O.forcedTitle(null) === '' && O.forcedLine({ kind: 'only', uci: 'e2e4' }) === 'e2 → e4 oynanmalı · tek yasal hamle', 'forcedLine: normal zorunlu hamle + boş + SAN yoksa kareler');
  ok(O.forcedLine({ kind: 'mate', san: 'Qb7#', uci: 'd5b7', check: true, mate: 1 }) === 'Qb7# oynanmalı · anında şah mat!' && O.forcedTitle({ kind: 'mate', mate: 1 }) === 'MAT HAMLESİ', 'forcedLine/forcedTitle: anında mat');
  ok(O.forcedLine({ kind: 'mate', san: 'Qb7', uci: 'd5b7', check: false, mate: 3 }) === 'Qb7 oynanmalı · 3 hamlede zorunlu mat (rakip ne oynarsa oynasın)' && O.forcedTitle({ kind: 'mate', mate: 3 }) === 'ZORUNLU MAT', 'forcedLine/forcedTitle: zorunlu mat (3 hamlede, rakip ne oynarsa oynasın)');
  ok(O.forcedLine({ kind: 'mate', uci: 'd5b7', mate: 2 }) === 'd5 → b7 oynanmalı · 2 hamlede zorunlu mat (rakip ne oynarsa oynasın)', 'forcedLine: mat + SAN yoksa kareler');
  // ---- zorunlu hamle kartı + boş alan yerleşimi ----
  const I = require('../../app/desktop/chess-insights.js'); const ip = I.insightPage();
  ok(/id="forced-card"/.test(ip) && /id="forced-title"/.test(ip) && /id="forced-move"/.test(ip) && /#3d9ce0/.test(ip) && /#bfe6ff/.test(ip), 'insightPage: mavi zorunlu hamle/mat kartı (başlık ve metin ayrı öğeler)');
  { const b = I.bannerBounds({ x: 500, y: 100, width: 800, height: 800 }, { x: 0, y: 0, width: 1920, height: 1040 }); ok(b && b.x === 294 && b.y === 100 && b.width === 200 && b.height === 88, 'bannerBounds: tahtanın solundaki boş sütun (' + JSON.stringify(b) + ')'); }
  { const b = I.bannerBounds({ x: 40, y: 100, width: 1768, height: 800 }, { x: 0, y: 0, width: 1920, height: 1040 }); ok(b && b.x === 1814 && b.width === 102 && b.height === 132, 'bannerBounds: sağdaki dar sütun (' + JSON.stringify(b) + ')'); }
  { const b = I.bannerBounds({ x: 40, y: 100, width: 920, height: 800 }, { x: 0, y: 0, width: 1000, height: 1000 }); ok(b && b.y === 906 && b.x === 40 && b.width === 920 && b.height === 64, 'bannerBounds: yan yer yoksa tahtanın altı (' + JSON.stringify(b) + ')'); }
  { const b = I.bannerBounds({ x: 40, y: 100, width: 920, height: 800 }, { x: 0, y: 30, width: 1000, height: 872 }); ok(b && b.y === 32 && b.height === 62 && b.width === 920, 'bannerBounds: alt yoksa tahtanın üstü (' + JSON.stringify(b) + ')'); }
  ok(I.bannerBounds({ x: 0, y: 0, width: 800, height: 800 }, { x: 0, y: 0, width: 800, height: 800 }) === null, 'bannerBounds: hiç boş alan yoksa null');
  // ---- tick: mask değişkeni canlı akış dalından önce tanımlı olmalı (1.3.1 "mask is not defined" hatası) ----
  { const src = fs.readFileSync(path.join(__dirname, '../../app/desktop/chess-overlay.js'), 'utf8'); const a = src.indexOf('async function tick(current)'), b = src.indexOf('function croppedMasks('); const tSrc = src.slice(a, b);
    ok(a > 0 && b > a && /const mask = mainMask \|\| replyMask/.test(tSrc) && tSrc.indexOf('const mask = mainMask || replyMask') < tSrc.indexOf('if (live) {') && (tSrc.match(/const mask =/g) || []).length === 1 && tSrc.indexOf('&& !mask)') > tSrc.indexOf('if (live) {'), 'tick: ok maskesi canlı akış dalından önce tanımlı (canlı akışta "mask is not defined" olmaz)'); }
  // ---- zorunlu hamle akışı kaynak denetimi ----
  { const src = fs.readFileSync(path.join(__dirname, '../../app/desktop/chess-overlay.js'), 'utf8'); ok(/const score = variation\?\.score;/.test(src) && /score\.type === 'mate' && score\.value > 0 \? score\.value : null/.test(src) && /forcedInfo\(current\.Chess, fen, move, mateIn\)/.test(src) && /arrowUpdate\(move, current\.flipped, \{ forced: !!forced \}\)/.test(src) && /forcedMove: forced \? forcedLine\(forced\)/.test(src) && /forcedTitle: forced \? forcedTitle\(forced\)/.test(src) && /\(options\.showInsights \|\| !!forced\)/.test(src) && /forcedTitle\(forced\) \+ ' · '/.test(src), 'overlay: tek yasal hamle + mat hamlesi + motorun zorunlu mat skoru mavi ok/kart bağlı, kartlar kapalıyken de bildirim açık'); }
  console.log(bad ? bad + ' HATA' : 'tüm testler geçti'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + e.stack); process.exit(1); });
