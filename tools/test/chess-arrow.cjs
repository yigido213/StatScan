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
  // ---- özel durum analizi: analyzeSituation (sahte chess.js ile temel türler) ----
  const I = require('../../app/desktop/chess-insights.js'); const ip = I.insightPage();
  function Plan(opt) {
    return function FakeChess() {
      this.moves = () => (opt.legal || []).map((m) => ({ ...m }));
      this.inCheck = () => !!opt.inCheck;
      this.move = () => (opt.played || { san: opt.san || 'e4', color: 'w' });
      this.fen = () => opt.afterFen || 'after';
      this.isCheckmate = () => !!opt.mate;
      this.isCheck = () => !!opt.checkNow;
      this.isStalemate = () => !!opt.stale;
    };
  }
  const multi = [{ from: 'e2', to: 'e4', san: 'e4' }, { from: 'd2', to: 'd4', san: 'd4' }];
  { const s = I.analyzeSituation(Plan({ legal: [{ from: 'f3', to: 'f7', san: 'Qxf7#' }, multi[0]], played: { san: 'Qxf7#', color: 'w' }, mate: true, checkNow: true }), 'x', 'f3f7', null);
    ok(s && s.kind === 'mate-now' && s.title === 'MAT HAMLESİ' && s.blue === true && s.tone === 'forced' && s.mate === 1 && s.lines[0] === 'Qxf7# oynanmalı · anında şah mat!', 'analyzeSituation: anında şah mat (mavi, MAT HAMLESİ)'); }
  { const s = I.analyzeSituation(Plan({ legal: multi, played: { san: 'e4', color: 'w' }, afterFen: 'no-mate' }), 'x', 'e2e4', 3);
    ok(s && s.kind === 'mate-n' && s.title === 'ZORUNLU MAT' && s.blue === true && s.tone === 'forced' && s.mate === 3 && s.lines[0] === 'e4 oynanmalı · 3 hamlede zorunlu mat (rakip ne oynarsa oynasın)', 'analyzeSituation: motorun zorunlu matı (N=3, mavi)'); }
  { const s = I.analyzeSituation(Plan({ legal: multi, played: { san: 'e4', color: 'w' } }), 'x', 'e2e4', null); ok(s === null, 'analyzeSituation: mat/özel durum yoksa null'); }
  { const s = I.analyzeSituation(Plan({ legal: [{ from: 'a1', to: 'b2', san: 'Kxb2' }], inCheck: true, played: { san: 'Kxb2', color: 'w' } }), 'x', 'a1b2', null);
    ok(s && s.kind === 'only' && s.title === 'ZORUNLU HAMLE' && s.blue === true && s.lines[0] === 'Kxb2 oynanmalı · şahtan kurtulmak için tek yasal hamle' && s.check === true, 'analyzeSituation: tek yasal hamle (şahtan kurtuluş, mavi)'); }
  { const s = I.analyzeSituation(Plan({ legal: [{ from: 'a1', to: 'b2', san: 'Kxb2' }], played: { san: 'Kxb2', color: 'w' } }), 'x', 'a1b2', null); ok(s && s.kind === 'only' && s.lines[0] === 'Kxb2 oynanmalı · tek yasal hamle', 'analyzeSituation: şah yokken tek yasal hamle'); }
  { const s = I.analyzeSituation(Plan({ legal: multi, played: { san: 'e4', color: 'w' }, afterFen: 'no-mate' }), 'x', 'e2e4', -2);
    ok(s && s.kind === 'lost' && s.title === 'RAKİP MAT EDİYOR' && s.blue === false && s.tone === 'danger' && s.lines[0] === 'e4 oynanmalı · en iyi direniş; rakip 2 hamlede zorunlu mat yapıyor', 'analyzeSituation: rakip zorunlu matı (kırmızı kart, mavi değil)'); }
  { const s = I.analyzeSituation(Plan({ legal: [{ from: 'e1', to: 'd1', san: 'Kd1' }, { from: 'e1', to: 'f1', san: 'Kf1' }], inCheck: true, played: { san: 'Kd1', color: 'w' }, afterFen: 'no-mate' }), 'x', 'e1d1', null);
    ok(s && s.kind === 'evade' && s.title === 'ŞAHI SAVUŞTURUR' && s.tone === 'info' && s.blue === false && s.lines[0] === 'Kd1 · şahı savuşturur', 'analyzeSituation: şahtayız, birden çok yasal hamle → ŞAHI SAVUŞTURUR (bilgi)'); }
  { const s = I.analyzeSituation(Plan({ legal: multi, played: { san: 'e4', color: 'w' }, checkNow: true, afterFen: 'no-mate' }), 'x', 'e2e4', null);
    ok(s && s.kind === 'check' && s.title === 'ŞAH ÇEKİYOR' && s.tone === 'info' && s.blue === false && s.lines[0] === 'e4 · rakip şahı savunmak zorunda', 'analyzeSituation: şah çekiyor (bilgi)'); }
  { const s = I.analyzeSituation(Plan({ legal: [{ from: 'e7', to: 'e8', promotion: 'q', san: 'e8=Q' }, { from: 'a2', to: 'a3', san: 'a3' }], played: { san: 'e8=Q', color: 'w', promotion: 'q' }, afterFen: 'no-mate' }), 'x', 'e7e8q', null);
    ok(s && s.kind === 'promotion' && s.title === 'TERFİ' && s.lines[0] === "e8=Q · piyon Vezir'e yükseliyor", 'analyzeSituation: terfi (bilgi)'); }
  { const s = I.analyzeSituation(Plan({ legal: multi, played: { san: 'e4', color: 'w' }, stale: true, afterFen: 'no-mate' }), 'x', 'e2e4', null);
    ok(s && s.kind === 'stalemate' && s.title === 'PAT' && s.tone === 'warn' && s.lines[0] === 'e4 · oyun patla berabere biter', 'analyzeSituation: pat (uyarı kartı)'); }
  ok(I.analyzeSituation(Plan({ legal: [] }), 'x', 'e2e4', null) === null && I.analyzeSituation(Plan({ legal: multi }), 'x', 'a2a4', null) === null && I.analyzeSituation(() => { throw new Error('x'); }, 'x', 'e2e4', null) === null, 'analyzeSituation: boş/bozuk/yasal olmayan öneri güvenli');

  // ---- gerçek chess.js varsa gerçek konumlarla senaryolar (yoksa ATLANDI) ----
  let RealChess = null, RealChessPath = null;
  for (const cand of [process.env.KOVAN_CHESS_JS, process.env.APPDATA ? path.join(process.env.APPDATA, 'StatScan', 'kovan-chess', 'chess.js') : null, path.join(os.homedir(), 'AppData/Roaming/StatScan/kovan-chess/chess.js')].filter(Boolean)) {
    try { if (fs.existsSync(cand)) { RealChess = require(cand).Chess; RealChessPath = cand; break; } } catch (e) { /* sonraki aday */ }
  }
  if (RealChess) {
    const sit = (fen, mv, mate) => I.analyzeSituation(RealChess, fen, mv, mate == null ? null : mate);
    { const s = sit('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 4 4', 'f3f7', 1); ok(s && s.kind === 'mate-now' && s.san === 'Qxf7#' && s.title === 'MAT HAMLESİ' && s.blue, 'gerçek konum: Qxf7# → MAT HAMLESİ (mavi)'); }
    { const s = sit('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e2e4', 2); ok(s && s.kind === 'mate-n' && s.mate === 2 && s.lines[0] === 'e4 oynanmalı · 2 hamlede zorunlu mat (rakip ne oynarsa oynasın)', 'gerçek konum: motor mate 2 → ZORUNLU MAT'); }
    { const s = sit('k7/8/8/8/8/8/1r6/K7 w - - 0 1', 'a1b2', null); ok(s && s.kind === 'only' && s.san === 'Kxb2' && s.lines[0] === 'Kxb2 oynanmalı · tek yasal hamle', 'gerçek konum: Kxb2 tek yasal hamle → ZORUNLU HAMLE'); }
    { const s = sit('2n3k1/8/3B4/8/3P4/6b1/3qqPPP/B5K1 w - - 0 1', 'h2g3', null); ok(s && s.kind === 'save' && s.title === 'TEK KURTULUŞ' && s.blue && s.tone === 'forced' && s.lines[0] === 'hxg3 oynanmalı · yoksa rakip mat ediyor (tek kurtuluş)', 'gerçek konum: mat tehdidi + tek kurtuluş (hxg3) → TEK KURTULUŞ (mavi)'); }
    { const s = sit('b5k1/8/8/2nqq2P/8/7R/5PPP/6K1 w - - 0 1', 'h3g3', null); ok(s && s.kind === 'save' && s.title === 'TEK KURTULUŞ' && s.blue && s.lines.length === 2 && /^Rg3\+ · rakip şahı savunmak zorunda$/.test(s.lines[1]), 'gerçek konum: tek kurtuluş + şah (iki satır) → ' + JSON.stringify(s && s.lines)); }
    { const s = sit('4r1k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 1', 'g1f1', null); ok(s && s.kind === 'save-any' && s.title === 'MAT TEHDİDİ' && s.tone === 'warn' && s.blue === false && s.lines[0] === 'Kf1 oynanmalı · rakip mat tehdit ediyordu; bu hamle savuşturur', 'gerçek konum: mat tehdidi var, birkaç savunma → MAT TEHDİDİ (uyarı kartı, mavi değil)'); }
    { const s = sit('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7', null); ok(s && s.kind === 'check' && s.blue === false && s.lines[0] === 'Nc7+ · rakip şahı savunmak zorunda' && s.lines.some((l) => /çatal: kale a8, şah e8/.test(l)), 'gerçek konum: şah + çatal (çift satır) → ' + JSON.stringify(s && s.lines)); }
    { const s = sit('3rk2r/8/8/6N1/8/8/8/4K3 w - - 0 1', 'g5f7', null); ok(s && s.lines.some((l) => /Nf7 · çatal: kale d8, kale h8/.test(l)) && s.notes.some((n) => n.kind === 'fork') && s.notes.every((n) => n.kind !== 'check'), 'gerçek konum: şah olmadan çatal (Nf7 → iki kale)'); }
    { const s = sit('8/1P6/k7/8/8/8/8/4K3 w - - 0 1', 'b7b8q', null); ok(s && s.kind === 'promotion' && s.lines[0] === "b8=Q · piyon Vezir'e yükseliyor" && s.blue === false, 'gerçek konum: şah olmadan terfi → TERFİ kartı'); }
    { const s = sit('8/2k4Q/8/3K4/8/8/8/8 w - - 0 1', 'h7c7', null); ok(s && s.kind === 'stalemate' && s.title === 'PAT' && s.tone === 'warn' && s.lines[0] === 'Qxc7 · oyun patla berabere biter', 'gerçek konum: Qxc7 pat → PAT kartı'); }
    { const s = sit('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1', 'e1d1', null); ok(s && s.kind === 'evade' && s.title === 'ŞAHI SAVUŞTURUR' && s.lines[0] === 'Kd1 · şahı savuşturur', 'gerçek konum: şahtayız, birden çok yasal hamle → ŞAHI SAVUŞTURUR'); }
    { const s = sit('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e2e4', -4); ok(s && s.kind === 'lost' && s.title === 'RAKİP MAT EDİYOR' && s.tone === 'danger' && s.blue === false && s.lines[0] === 'e4 oynanmalı · en iyi direniş; rakip 4 hamlede zorunlu mat yapıyor', 'gerçek konum: motor mate -4 → RAKİP MAT EDİYOR (kırmızı)'); }
    { const s = sit('k7/8/8/8/8/8/1r6/K7 w - - 0 1', 'a1b2', -2); ok(s && s.kind === 'only' && s.blue && s.lines.length === 2 && /en iyi direniş; rakip 2 hamlede zorunlu mat/.test(s.lines[1]), 'gerçek konum: tek yasal hamle + rakip matı (mavi kart, ikinci satır uyarı)'); }
    { const s = sit('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1', 'e1e3', null); ok(s === null, 'gerçek konum: yasal olmayan öneri (şah iki kare gidemez) → null'); }
  } else console.log('ATLANDI: gerçek chess.js bulunamadı (konum tabanlı senaryo kontrolleri)');

  // ---- özel durum kartı + boş alan yerleşimi ----
  ok(/id="forced-card"/.test(ip) && /id="forced-title"/.test(ip) && /id="forced-move"/.test(ip) && /#3d9ce0/.test(ip) && /#bfe6ff/.test(ip), 'insightPage: mavi özel durum kartı (başlık ve metin ayrı öğeler)');
  ok(/white-space:pre-line/.test(ip) && /#forced-card\[data-tone="warn"\]/.test(ip) && /#forced-card\[data-tone="danger"\]/.test(ip) && /#forced-card\[data-tone="info"\]/.test(ip) && /#d05a5a/.test(ip) && /#c99a4a/.test(ip), 'insightPage: çok satırlı metin + uyarı (amber), tehlike (kırmızı), bilgi tonları');
  { const b = I.bannerBounds({ x: 500, y: 100, width: 800, height: 800 }, { x: 0, y: 0, width: 1920, height: 1040 }); ok(b && b.x === 294 && b.y === 100 && b.width === 200 && b.height === 88, 'bannerBounds: tahtanın solundaki boş sütun (' + JSON.stringify(b) + ')'); }
  { const b = I.bannerBounds({ x: 40, y: 100, width: 1768, height: 800 }, { x: 0, y: 0, width: 1920, height: 1040 }); ok(b && b.x === 1814 && b.width === 102 && b.height === 132, 'bannerBounds: sağdaki dar sütun (' + JSON.stringify(b) + ')'); }
  { const b = I.bannerBounds({ x: 40, y: 100, width: 920, height: 800 }, { x: 0, y: 0, width: 1000, height: 1000 }); ok(b && b.y === 906 && b.x === 40 && b.width === 920 && b.height === 64, 'bannerBounds: yan yer yoksa tahtanın altı (' + JSON.stringify(b) + ')'); }
  { const b = I.bannerBounds({ x: 40, y: 100, width: 920, height: 800 }, { x: 0, y: 30, width: 1000, height: 872 }); ok(b && b.y === 32 && b.height === 62 && b.width === 920, 'bannerBounds: alt yoksa tahtanın üstü (' + JSON.stringify(b) + ')'); }
  ok(I.bannerBounds({ x: 0, y: 0, width: 800, height: 800 }, { x: 0, y: 0, width: 800, height: 800 }) === null, 'bannerBounds: hiç boş alan yoksa null');
  // ---- tick: mask değişkeni canlı akış dalından önce tanımlı olmalı (1.3.1 "mask is not defined" hatası) ----
  { const src = fs.readFileSync(path.join(__dirname, '../../app/desktop/chess-overlay.js'), 'utf8'); const a = src.indexOf('async function tick(current)'), b = src.indexOf('function croppedMasks('); const tSrc = src.slice(a, b);
    ok(a > 0 && b > a && /const mask = mainMask \|\| replyMask/.test(tSrc) && tSrc.indexOf('const mask = mainMask || replyMask') < tSrc.indexOf('if (live) {') && (tSrc.match(/const mask =/g) || []).length === 1 && tSrc.indexOf('&& !mask)') > tSrc.indexOf('if (live) {'), 'tick: ok maskesi canlı akış dalından önce tanımlı (canlı akışta "mask is not defined" olmaz)'); }
  // ---- özel durum akışı kaynak denetimi ----
  { const src = fs.readFileSync(path.join(__dirname, '../../app/desktop/chess-overlay.js'), 'utf8'); ok(/const engineMate = score && score\.type === 'mate' \? score\.value : null;/.test(src) && /analyzeSituation\(current\.Chess, fen, move, engineMate\)/.test(src) && /arrowUpdate\(move, current\.flipped, \{ forced: !!\(situation && situation\.blue\) \}\)/.test(src) && /forcedMove: situation \? situation\.lines\.join\('\\n'\) : ''/.test(src) && /forcedTitle: situation \? situation\.title : ''/.test(src) && /forcedTone: situation \? situation\.tone : ''/.test(src) && /\(options\.showInsights \|\| !!situation\)/.test(src) && /situation\.title \+ ' · '/.test(src) && /forcedCard\.dataset\.tone = text\.forcedTone/.test(src), 'overlay: analyzeSituation bağlı (mavi ok yalnız blue türlerde; kart başlığı/satırları/tonu; kartlar kapalıyken de bildirim)'); }
  // ---- rakip sırasında ön bilgi: waitSituation ----
  { const s = I.waitSituation(Plan({ legal: multi, played: { san: 'e4', color: 'b' } }), 'x', { bestMove: 'e2e4', score: { type: 'mate', value: 3 } });
    ok(s && s.kind === 'opp-lost' && s.title === 'RAKİP MAT EDİYOR' && s.tone === 'danger' && s.blue === false && s.lines[0] === 'Rakip 3 hamlede zorunlu mat yapıyor.' && s.lines[1] === 'İlk hamle: e4', 'waitSituation: rakip mat ediyor (kırmızı kart)'); }
  { const s = I.waitSituation(Plan({ legal: multi, played: { san: 'e4', color: 'b' } }), 'x', {}); ok(s === null, 'waitSituation: özel durum yoksa null'); }
  ok(I.waitSituation(() => { throw new Error('x'); }, 'x', {}) === null && I.waitSituation(Plan({ legal: [] }), 'x', {}) === null, 'waitSituation: boş/bozuk veri güvenli');
  if (RealChess) {
    { const s = I.waitSituation(RealChess, '8/5K1k/8/8/Q7/8/8/8 b - - 0 1', { bestMove: 'h7h8', replyMove: 'a4h4', score: { type: 'mate', value: -1 } });
      ok(s && s.kind === 'opp-mate' && s.title === 'ZORUNLU MAT' && s.tone === 'forced' && s.blue === true && s.lines[0] === 'Rakip ne oynarsa oynasın 1 hamlede mat.' && s.lines[1] === 'Rakip Kh8 oynarsa: Qh4# (a4 → h4)' && s.opp === 'Kh8' && s.reply === 'Qh4#', 'waitSituation (gerçek konum, rakip sırası): rakip ne oynarsa oynasın mat → ZORUNLU MAT + planlanan yanıt'); }
    { const s = I.waitSituation(RealChess, '8/5K1k/8/8/Q7/8/8/8 b - - 0 1', { score: { type: 'mate', value: -3 } });
      ok(s && s.kind === 'opp-mate' && s.blue && s.lines[0] === 'Rakip ne oynarsa oynasın 3 hamlede mat.' && s.lines.length === 1, 'waitSituation: motor yanıtı yoksa da zorunlu mat yazılır'); }
    { const s = I.waitSituation(RealChess, '8/8/8/4pQ1k/8/6P1/8/2K5 b - - 0 1', {});
      ok(s && s.kind === 'opp-only' && s.title === 'RAKİBİN TEK HAMLESİ' && s.tone === 'info' && !s.blue && s.lines[0] === 'Tek yasal hamle: Kh6 — rakip bunu oynamak zorunda.' && s.opp === 'Kh6', 'waitSituation (gerçek konum, rakip sırası): tek yasal hamle motor beklemeden → RAKİBİN TEK HAMLESİ'); }
    { const s = I.waitSituation(RealChess, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1', {});
      ok(s === null, 'waitSituation (gerçek konum, rakip sırası): başlangıçta özel durum yok → null'); }
    { const s = I.waitSituation(RealChess, '8/8/8/4pQ1k/8/6P1/8/2K5 b - - 0 1', { bestMove: 'h5h6', score: { type: 'mate', value: -2 } });
      ok(s && s.kind === 'opp-mate' && s.lines[0] === 'Rakip ne oynarsa oynasın 2 hamlede mat.' && s.lines[1] === 'Beklenen rakip hamlesi: Kh6' && s.lines[2] === 'Tek yasal hamle: Kh6 — rakip bunu oynamak zorunda.', 'waitSituation: zorunlu mat + tek yasal hamle birlikte (' + JSON.stringify(s && s.lines) + ')'); }
  }
  // ---- rakip sırası akışı kaynak denetimi ----
  { const src = fs.readFileSync(path.join(__dirname, '../../app/desktop/chess-overlay.js'), 'utf8');
    ok(/analyzeSituation, waitSituation, insightBounds/.test(src) && /const waitFen = !fen && position \? position\.fen : null;/.test(src) && /if \(waitFen !== current\.waitFen\) \{/.test(src) && /if \(waitFen\) analyzeWait\(current\);/.test(src) && /current\.engine\.set\(current\.waitFen, 1, fast \? 500 : 800, MAX_ENGINE_SKILL, \[\], true\)/.test(src) && /if \(current\.waitFen && fen === current\.waitFen\) \{ onWaitResult\(current, best, fen, scores\); return; \}/.test(src) && /function onWaitResult\(current, best, fen, scores\)/.test(src) && /paintInsight\(window, \{ forcedTitle: info\.title, forcedMove: info\.lines\.join\('\\n'\), forcedTone: info\.tone \}, false\)/.test(src) && /current\.waitFen = position\.fen;\s*analyzeWait\(current\);/.test(src) && /else if \(!fen\) status = current\.waitInfo \? current\.waitInfo\.title \+ ' · ' \+ current\.waitInfo\.lines\[0\] : 'Rakibin hamlesi bekleniyor\.'/.test(src) && /waitFen: null, waitInfo: null/.test(src), 'overlay: rakip sırasında kısa ön analiz bağlı (waitFen/analyzeWait/onWaitResult/showWaitCard) — zorunlu mat ve özel durumlar rakibin hamlesini beklemeden gösterilir'); }
  // ---- Elo aralığı motor seçenekleri (Kovan 1.3.6 → 1.3.8; yalnız Kovan / Kovan Güçlü) ----
  { const bands = O.ELO_BANDS;
    ok(Array.isArray(bands) && bands.length === 31 && bands[0].key === 'elo-100' && bands[0].from === 100 && bands[0].to === 200 && bands[30].key === 'elo-3100' && bands[30].from === 3100 && bands[30].to === 3200, 'ELO_BANDS: 100–200 … 3100–3200 arası 31 bant');
    ok(bands.every((band, i) => band.from === 100 + i * 100 && band.to === band.from + 100 && band.target === band.from + 50 && band.key === 'elo-' + band.from && /^Kovan · \d+–\d+ Elo hedefi$|^Kovan Güçlü · \d+–\d+ Elo hedefi$/.test(band.label)) && bands.every((band) => !/stockfish|arasan/i.test(band.label) && O.engineInfo(band.key).kind === 'local'), 'ELO_BANDS: anahtar/etiket (hedef) tutarlı; bantların hepsi Kovan/Kovan Güçlü, Stockfish/Arasan yok');
    const locals = bands.filter((b) => b.local), experts = bands.filter((b) => b.expert);
    ok(locals.length === 19 && locals[0].key === 'elo-100' && locals.at(-1).key === 'elo-1900' && locals[0].skill === 0 && locals.at(-1).skill === 20 && locals.every((b, i) => i === 0 || b.skill >= locals[i - 1].skill) && locals.every((b) => !b.expert && b.elo == null && b.label.startsWith('Kovan · ') && O.engineInfo(b.key).kind === 'local'), 'Elo 100–2000: Kovan yerel motoru, skill 0–20 artan (19 bant)');
    ok(experts.length === 12 && experts[0].key === 'elo-2000' && experts[0].from === 2000 && experts.at(-1).key === 'elo-3100' && experts.every((b) => b.local === false && b.expert === true && b.skill === 20 && b.elo == null && b.label.startsWith('Kovan Güçlü · ') && O.engineInfo(b.key).kind === 'local'), 'Elo 2000–3200: Kovan Güçlü (expert) motoru (12 bant)');
    ok(O.isEngineKey('stockfish') && O.isEngineKey('local') && O.isEngineKey('expert') && O.isEngineKey('arasan') && O.isEngineKey('elo-100') && O.isEngineKey('elo-3100') && !O.isEngineKey('elo-0') && !O.isEngineKey('elo-3200') && !O.isEngineKey('elo-1050') && !O.isEngineKey('bogus') && !O.isEngineKey(null) && !O.isEngineKey('toString'), 'isEngineKey: eski modlar + 31 bant kabul, geçersiz değerler ret');
    ok(O.engineName('stockfish') === 'Stockfish' && O.engineName('elo-100') === 'Kovan · 100–200 Elo hedefi' && O.engineName('elo-1900') === 'Kovan · 1900–2000 Elo hedefi' && O.engineName('elo-2000') === 'Kovan Güçlü · 2000–2100 Elo hedefi' && O.engineName('elo-3100') === 'Kovan Güçlü · 3100–3200 Elo hedefi' && O.engineName('bogus') === undefined && O.engineInfo('elo-900').band.expert === false && O.engineInfo('elo-2000').band.expert === true, 'engineName/engineInfo: etiket ve bant türü (1900–2000 Kovan, 2000–2100 Kovan Güçlü)');
  }
  { const overlay = O.createChessOverlay({ BrowserWindow: function () {}, desktopCapturer: {}, screen: { getAllDisplays: () => [] },
      globalShortcut: { register: () => true, unregister() {} }, directory: os.tmpdir(), canUse: () => true });
    ok(overlay.setOptions({ engine: 'elo-1500', predict: 1, auto: false, strength: 100, moveDelaySeconds: -1, botRematch: false, showInsights: true }) === true &&
      overlay.state().options.engine === 'elo-1500' && overlay.state().options.predict === 1, 'createChessOverlay: Elo bandı motor seçimi kabul edilir');
    overlay.setOptions({ engine: 'elo-3200' });
    ok(overlay.state().options.engine === 'elo-1500', 'createChessOverlay: geçersiz Elo bandı (elo-3200) yok sayılır');
    overlay.setOptions({ engine: 'elo-100' });
    ok(overlay.state().options.engine === 'elo-100', 'createChessOverlay: düşük Elo bandı (elo-100) kabul edilir');
    overlay.stop();
  }
  { const src = fs.readFileSync(path.join(__dirname, '../../app/desktop/chess-overlay.js'), 'utf8');
    ok(/const required = mode === 'stockfish' \? assets : assets\.filter/.test(src) && /if \(info\?\.kind === 'arasan'\) await arasan\.prepareArasan\(directory\);/.test(src) && /const useArasan = engineInfo\(mode\)\?\.kind === 'arasan';/.test(src) && /const settings = useArasan \? '' : 'setoption name Skill Level value ' \+ job\.skill/.test(src) && !/UCI_LimitStrength|UCI_Elo/.test(src) && /set\(fen, count = 1, ms = 2000, skill = MAX_ENGINE_SKILL, searchMoves = \[\], full = false\)/.test(src), 'overlay: Elo bantlarında Stockfish/Arasan UCI_Elo ayarı yok; Arasan yalnız eski arasan seçeneği, Stockfish yalnız eski stockfish seçeneği için hazırlanır');
    ok(/engine: !session && isEngineKey\(value\?\.engine\) \? value\.engine : options\.engine/.test(src) && /const band = engineInfo\(current\.mode\)\?\.band \|\| null;/.test(src) && /const adjustable = !band && \(current\.mode === 'stockfish' \|\| current\.mode === 'local'\)/.test(src) && /const skill = band \? band\.skill : options\.auto \? MAX_ENGINE_SKILL/.test(src) && /const expert = current\.mode === 'expert' \|\| Boolean\(band\?\.expert\);/.test(src) && /current\.engine\.set\(current\.fen, count, expert \? 2800 : 2000, skill\)/.test(src) && /const kind = engineInfo\(current\.mode\)\?\.kind;/.test(src) && /const fast = kind === 'stockfish' \|\| kind === 'arasan'/.test(src) && /const factory = info\?\.kind === 'local' \? createLocalEngine : createEngine;/.test(src) && /const engineMode = info\?\.band\?\.expert \? 'expert' : mode;/.test(src) && /factory\(directory, onMove, onFailure, engineMode\)/.test(src) && /status = \(info\?\.label \|\| mode\) \+ ' hazırlanıyor…'/.test(src) && /stop\(engineName\(current\.mode\) \+ ' ' \+ detail\)/.test(src) && /chooseAutoMove\(best, moves, engineInfo\(current\.mode\)\?\.band \? 100 : options\.strength\)/.test(src), 'overlay: Elo bandı seçimi doğrulama, Kovan skill, Kovan Güçlü expert modu/2800 ms, hızlı ön analiz, motor fabrikası, otomatik hamle ve durum metni');
  }
  { const html = fs.readFileSync(path.join(__dirname, '../../app/StatScan.html'), 'utf8');
    const a = html.indexOf("id: 'chess-engine'"), b = html.indexOf("id: 'chess-predict'");
    const engineHtml = a >= 0 && b > a ? html.slice(a, b) : '';
    ok(/Array\.from\(\{ length: 31 \}, \(_, index\) => \{/.test(engineHtml) && /const from = 100 \+ index \* 100, to = from \+ 100;/.test(engineHtml) && /value: 'elo-' \+ from/.test(engineHtml) && /\(from >= 2000 \? 'Kovan Güçlü' : 'Kovan'\) \+ ' · ' \+ from \+ '–' \+ to \+ ' Elo hedefi'/.test(engineHtml) && /\|\| String\(state\.options\.engine\)\.startsWith\('elo-'\)/.test(html) && !/h\('option', \{ value: 'local' \}/.test(engineHtml) && !/h\('option', \{ value: 'expert' \}/.test(engineHtml) && !/\? 'Kovan' : '(Stockfish|Arasan)'/.test(engineHtml), 'HTML motor listesi 31 Elo bandı üretir (2000 altı Kovan, 2000+ Kovan Güçlü; Stockfish/Arasan bant etiketi yok; eski local/expert seçenekleri tekrar etmez); Hamle gücü kaydırıcısı Elo bandında kapalı');
  }
  // ---- gerçek Kovan motorlarıyla Elo bandı (dosyalar varsa; yoksa ATLANDI) ----
  const engineDir = RealChessPath ? path.dirname(RealChessPath) : null;
  if (engineDir && fs.existsSync(path.join(engineDir, 'chess.js'))) {
    const L = require('../../app/desktop/chess-local-engine.js');
    await new Promise((resolve) => {
      let settled = false, eng; const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
      const done = (pass, msg) => { if (settled) return; settled = true; clearTimeout(timer); try { eng?.close(); } catch (e) { /* yoksay */ } ok(pass, msg); resolve(); };
      const timer = setTimeout(() => done(false, 'gerçek Kovan yerel elo-100: zaman aşımı'), 12000);
      eng = L.createEngine(engineDir, (best) => done(/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(best), 'gerçek Kovan yerel elo-100 (skill ' + O.ELO_BANDS[0].skill + '): hamle ' + best),
        (reason) => done(false, 'gerçek Kovan yerel elo-100: hata ' + reason), 'elo-100');
      eng.set(fen, 1, 400, O.ELO_BANDS[0].skill);
    });
    await new Promise((resolve) => {
      let settled = false, eng; const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
      const expertBand = O.ELO_BANDS.find((b) => b.key === 'elo-2000');
      const done = (pass, msg) => { if (settled) return; settled = true; clearTimeout(timer); try { eng?.close(); } catch (e) { /* yoksay */ } ok(pass, msg); resolve(); };
      const timer = setTimeout(() => done(false, 'gerçek Kovan Güçlü elo-2000: zaman aşımı'), 12000);
      eng = L.createEngine(engineDir, (best) => done(/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(best), 'gerçek Kovan Güçlü elo-2000 (expert modu): hamle ' + best),
        (reason) => done(false, 'gerçek Kovan Güçlü elo-2000: hata ' + reason), 'expert');
      eng.set(fen, 1, 500, expertBand.skill);
    });
  } else console.log('ATLANDI: chess.js yok (gerçek Kovan yerel elo-100 / Kovan Güçlü elo-2000)');
  console.log(bad ? bad + ' HATA' : 'tüm testler geçti'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL ' + e.stack); process.exit(1); });
