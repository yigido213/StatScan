'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { createEngine: createLocalEngine } = require('./chess-local-engine.js');
const arasan = require('./chess-arasan.js');
const { alignBoard, promotionMenuVisible, readSquares, tracker } = require('./chess-tracker.js');
const { locateBoards, boardOrientation } = require('./chess-board.js');
const { readVariation, captureCandidates, findTrap, explainMove, immediateThreat, describeReply, analyzeSituation, waitSituation, insightBounds, bannerBounds, insightPage } = require('./chess-insights.js');
const { createChessMouse } = require('./chess-mouse.js');
const { chooseAutoMove, moveDelayRange, sampleMoveDelay } = require('./chess-autoplay.js');
const { arrowPoints, arrowPage, arrowUpdate, predictionArrows } = require('./chess-arrow.js');
const BOARD_POLL_MS = 500;
const BOARD_RETRY_MS = 1000;
const STREAM_FPS = 15;          // canlı yakalama: saniyede işlenen kare
const STREAM_BOARD_PX = 420;    // tahta bölgesinin işlendiği kare boyutu (kare başına 52,5 px)
const STREAM_TICK_MS = 80;      // canlı akışta konum güncelleme aralığı
const STREAM_STALE_MS = 900;    // akış karesi bu süreden eskiyse ekran görüntüsü yoklamasına dön
const ARROW_HOLD_MS = 3000;
const PROMOTION_HOLD_MS = 12000;
const PROMOTION_NAMES = { q: 'Vezir', r: 'Kale', b: 'Fil', n: 'At' };

async function loadOverlayWindow(window, markup) {
  window.setIgnoreMouseEvents(true);
  if (process.platform === 'win32') {
    // Windows applies capture affinity to the transparent overlay after its first show.
    // Show it empty so analysis content is only painted after protection is active.
    await window.loadURL('about:blank');
    if (window.isDestroyed()) return;
    window.showInactive();
    window.setContentProtection(true);
    window.setOpacity(0);
  }
  return window.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(markup));
}

// Hiding and showing a transparent native window clears its Windows capture affinity.
function showOverlayWindow(window) {
  if (process.platform === 'win32') window?.setOpacity(1);
  else window?.showInactive();
}

function hideOverlayWindow(window) {
  if (process.platform === 'win32') window?.setOpacity(0);
  else window?.hide();
}

function isOverlayVisible(window) {
  return Boolean(window?.isVisible() && (process.platform !== 'win32' || window.getOpacity() > 0));
}

const MAX_ENGINE_SKILL = 20;
const ENGINE = 'stockfish-19-lite-single';
const ENGINE_NAMES = { stockfish: 'Stockfish', local: 'Kovan motoru', arasan: 'Arasan 2450', expert: 'Kovan Güçlü' };
/* Elo aralığı seçenekleri (100–200, 200–300, … 3100–3200). Etiketler "hedef"tir; ölçülmüş Elo değildir.
   100–1300 aralıkları Kovan yerel motorunu skill 0–20 ile, 1300–3200 aralıkları Stockfish'in
   UCI_LimitStrength + UCI_Elo (1320–3190) ayarını hedefin ortasına ayarlayarak oynar. */
const STOCKFISH_ELO = { min: 1320, max: 3190 };
const ELO_BANDS = (() => {
  const bands = Array.from({ length: 31 }, (_, index) => {
    const from = 100 + index * 100;
    const to = from + 100;
    const target = from + 50;
    const local = target < STOCKFISH_ELO.min;
    return {
      index, key: 'elo-' + from, from, to, target, local,
      elo: local ? null : Math.max(STOCKFISH_ELO.min, Math.min(STOCKFISH_ELO.max, target)),
      label: (local ? 'Kovan' : 'Stockfish') + ' · ' + from + '–' + to + ' Elo hedefi'
    };
  });
  const localCount = bands.filter((band) => band.local).length;
  for (const band of bands) {
    band.skill = band.local ? Math.round(band.index * MAX_ENGINE_SKILL / (localCount - 1)) : MAX_ENGINE_SKILL;
  }
  return bands;
})();
const ELO_BY_KEY = new Map(ELO_BANDS.map((band) => [band.key, band]));

function engineInfo(mode) {
  const band = ELO_BY_KEY.get(mode) || null;
  if (band) return { mode, kind: band.local ? 'local' : 'stockfish', band, elo: band.elo, skill: band.skill, label: band.label };
  if (typeof mode !== 'string' || !Object.hasOwn(ENGINE_NAMES, mode)) return null;
  const kind = mode === 'arasan' ? 'arasan' : mode === 'local' || mode === 'expert' ? 'local' : 'stockfish';
  return { mode, kind, band: null, elo: null, skill: MAX_ENGINE_SKILL, label: ENGINE_NAMES[mode] };
}
function isEngineKey(value) {
  return typeof value === 'string' && (Object.hasOwn(ENGINE_NAMES, value) || ELO_BY_KEY.has(value));
}
function engineName(mode) {
  return engineInfo(mode)?.label;
}
const assets = [
  [ENGINE + '.js', 'https://unpkg.com/stockfish@19.0.1/bin/', 'ccb130d7ff29408531c47d859a49f91d59d4f482d05a53eb1a3231a4f624c91a'],
  [ENGINE + '.wasm', 'https://unpkg.com/stockfish@19.0.1/bin/', 'ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de'],
  ['chess.js', 'https://unpkg.com/chess.js@1.4.0/dist/cjs/', 'ccf63ba6a6023ccebc8c110361361b8e14f85d40b556eff387baa8ede4fdd21f']
];

async function prepare(directory, mode) {
  const digest = (data) => createHash('sha256').update(data).digest('hex');
  await fs.mkdir(directory, { recursive: true });
  const info = engineInfo(mode);
  const required = mode === 'stockfish' || (info?.band && !info.band.local) ? assets : assets.filter(([name]) => name === 'chess.js');
  await Promise.all(required.map(async ([name, base, hash]) => {
    const file = path.join(directory, name);
    const saved = await fs.readFile(file).catch(() => null);
    if (saved && digest(saved) === hash) return;
    const response = await fetch(base + name, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error('Satranç bileşeni indirilemedi.');
    const data = Buffer.from(await response.arrayBuffer());
    if (digest(data) !== hash) throw new Error('Satranç bileşeni doğrulanamadı.');
    await fs.writeFile(file, data);
  }));
  if (mode === 'arasan') await arasan.prepareArasan(directory);
}

function createEngine(directory, onMove, onFailure, mode = 'stockfish') {
  const useArasan = mode === 'arasan';
  const elo = engineInfo(mode)?.elo ?? null;
  const engineDirectory = useArasan ? arasan.directoryFor(directory) : directory;
  const binary = useArasan ? path.join(engineDirectory, arasan.BINARY) : process.execPath;
  const args = useArasan ? [] : [path.join(directory, ENGINE + '.js')];
  const startup = useArasan ? { cwd: engineDirectory } : { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } };
  const processHandle = spawn(binary, args, {
    ...startup, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']
  });
  let closed = false;
  let ready = !useArasan;
  let startupTimeout;
  let inFlight;
  let requested;
  const lines = createInterface({ input: processHandle.stdout });
  function close() {
    closed = true;
    clearTimeout(startupTimeout);
    clearTimeout(inFlight?.timeout);
    lines.close();
    processHandle.kill();
  }
  function failed() {
    if (closed) return;
    close();
    onFailure();
  }
  function analyze() {
    if (closed || !ready || inFlight || !requested) return;
    const job = requested;
    inFlight = { job, lines: new Map(), scores: new Map(), principal: new Map(), timeout: setTimeout(failed, 3900) };
    const settings = useArasan ? ''
      : elo != null
        ? (job.full
          ? 'setoption name UCI_LimitStrength value false\nsetoption name Skill Level value ' + job.skill + '\n'
          : 'setoption name UCI_LimitStrength value true\nsetoption name UCI_Elo value ' + elo + '\n')
        : 'setoption name Skill Level value ' + job.skill + '\n';
    processHandle.stdin.write(settings
      + 'setoption name MultiPV value ' + job.count + '\nposition fen ' + job.fen + '\ngo movetime ' + job.ms
      + (job.searchMoves.length ? ' searchmoves ' + job.searchMoves.join(' ') : '') + '\n');
  }
  processHandle.on('error', failed);
  processHandle.on('exit', failed);
  processHandle.stdin.on('error', failed);
  lines.on('line', (line) => {
    if (!ready && line === 'readyok') {
      ready = true;
      clearTimeout(startupTimeout);
      analyze();
      return;
    }
    if (!inFlight) return;
    const variation = readVariation(line);
    if (variation) {
      inFlight.lines.set(variation.rank, variation.move);
      if (variation.score) inFlight.scores.set(variation.move, variation);
      if (variation.rank === 1 && variation.score && variation.depth >= 7) {
        inFlight.principal.set(variation.depth, variation.move);
      }
    }
    const result = /^bestmove ([a-h][1-8][a-h][1-8][qrbn]?|\(none\))/.exec(line);
    if (!result) return;
    const { job, lines: variants, scores, principal } = inFlight;
    clearTimeout(inFlight.timeout);
    inFlight = null;
    if (requested === job) {
      requested = null;
      if (result[1] !== '(none)') {
        const moves = [...new Set([result[1], ...[...variants].sort((a, b) => a[0] - b[0]).map(([, move]) => move)])];
        const recent = [...principal.entries()].sort((a, b) => a[0] - b[0]).slice(-8).map(([, move]) => move);
        const switches = recent.filter((move, i) => i > 0 && recent[i - 1] !== move).length;
        const [first, second] = [variants.get(1), variants.get(2)].map(move => scores.get(move));
        const topGap = first?.score.type === 'cp' && second?.score.type === 'cp' && first.depth === second.depth
          ? Math.abs(first.score.value - second.score.value) : null;
        onMove(result[1], job.fen, moves.slice(0, job.count), scores, { switches, topGap });
      }
    }
    analyze();
  });
  if (useArasan) {
    startupTimeout = setTimeout(failed, 6000);
    processHandle.stdin.write(arasan.CONFIG);
  }
  return { close, set(fen, count = 1, ms = 2000, skill = MAX_ENGINE_SKILL, searchMoves = [], full = false) {
    requested = fen ? { fen, count, ms, skill, searchMoves, full } : null;
    analyze();
  } };
}

/* Ok geometrisi ve sayfa işaretlemesi chess-arrow.js içindedir (canlı yakalama penceresi de aynı maskeyi kullanır). */

/* Canlı yakalama penceresi: getDisplayMedia ile ekranın sürekli video akışını alır, tahta bölgesini
   karelere bölüp 64 karenin maskesini (readSquaresFromPixels) hesaplar ve ana sürece yollar.
   Her kare için ekran görüntüsü istemek (desktopCapturer) yerine akıştan kare çekmek çok daha hızlıdır;
   akış kurulamazsa eski ekran görüntüsü yoklaması aynen yedek olarak çalışır. */
function capturePage(cfg) {
  const data = JSON.stringify(cfg).replace(/</g, '\\u003c');
  const csp = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; media-src mediastream: blob:";
  const lines = [
    '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + csp + '">',
    '<style>html,body{margin:0;background:#000}video{width:320px;height:180px;display:block}canvas{display:none}</style>',
    '<video id="v" muted autoplay playsinline></video><canvas id="c"></canvas>',
    '<script>(function(){',
    'const { ipcRenderer } = require("electron");',
    'const cfg = ' + data + ';',
    'const { readSquaresFromPixels } = require(cfg.trackerModule);',
    'const { combinedMask } = require(cfg.arrowModule);',
    'const video = document.getElementById("v"), canvas = document.getElementById("c");',
    'canvas.width = cfg.boardPx; canvas.height = cfg.boardPx;',
    'const ctx = canvas.getContext("2d", { willReadFrequently: true });',
    'let stream = null, live = false, starting = false, timer = 0, seq = 0, maskFn = combinedMask(null);',
    'ipcRenderer.on("chess:mask", (_event, spec) => { try { maskFn = combinedMask(spec || null); } catch (e) { maskFn = combinedMask(null); } });',
    'function stopStream() { live = false; if (timer) { clearInterval(timer); timer = 0; } try { if (stream) stream.getTracks().forEach((t) => t.stop()); } catch (e) {} stream = null; }',
    'function processFrame() {',
    '  if (!live) return;',
    '  const vw = video.videoWidth, vh = video.videoHeight;',
    '  if (!vw || !vh || video.readyState < 2) return;',
    '  const r = cfg.region, sx = r.x * vw, sy = r.y * vh, sw = r.width * vw, sh = r.height * vh;',
    '  if (sw < 8 || sh < 8) return;',
    '  try {',
    '    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, cfg.boardPx, cfg.boardPx);',
    '    const img = ctx.getImageData(0, 0, cfg.boardPx, cfg.boardPx);',
    '    const masks = readSquaresFromPixels(img.data, cfg.boardPx, cfg.boardPx, { x: 0, y: 0, width: cfg.boardPx, height: cfg.boardPx }, cfg.flipped, maskFn);',
    '    if (!masks) return;',
    '    seq++;',
    '    ipcRenderer.send("chess:masks", seq, masks.map((m) => ({ cells: m, background: m.background, shade: typeof m.shade === "number" ? m.shade : -1 })));',
    '  } catch (e) { /* tek kare atlanır */ }',
    '}',
    'window.__startCapture = async function () {',
    '  if (live || starting) return true;',
    '  starting = true;',
    '  try {',
    '    stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: cfg.fps, max: cfg.fps } }, audio: false });',
    '    const track = stream.getVideoTracks()[0];',
    '    if (track) track.addEventListener("ended", () => { if (!live) return; stopStream(); ipcRenderer.send("chess:stream", { state: "ended" }); });',
    '    video.srcObject = stream;',
    '    await video.play();',
    '    live = true; starting = false;',
    '    ipcRenderer.send("chess:stream", { state: "live", width: video.videoWidth, height: video.videoHeight });',
    '    timer = setInterval(processFrame, Math.max(16, Math.round(1000 / cfg.fps)));',
    '    return true;',
    '  } catch (error) {',
    '    starting = false; live = false;',
    '    try { if (stream) stream.getTracks().forEach((t) => t.stop()); } catch (e) {}',
    '    stream = null;',
    '    ipcRenderer.send("chess:stream", { state: "error", message: String((error && error.message) || error) });',
    '    return false;',
    '  }',
    '};',
    '})();</script>'
  ];
  return lines.join('\n');
}

/* Özel/forced durumlar (mat hamlesi, zorunlu mat, tek kurtuluş, tek yasal hamle, rakip matı, şah, çatal, terfi, pat…)
   chess-insights.js `analyzeSituation` ile bulunur; ok rengi (mavi) ve ekrandaki kart oradan beslenir. */

/* Yakalama penceresinden gelen 64 kare maskesini doğrular ve eski `mask = Uint8Array(576)` + background/shade biçimine çevirir. */
function unpackLiveMasks(payload) {
  if (!Array.isArray(payload) || payload.length !== 64) return null;
  try {
    const masks = payload.map((o) => {
      const m = o && o.cells instanceof Uint8Array ? o.cells : new Uint8Array(o && o.cells ? o.cells : []);
      m.background = o && o.background;
      if (o && o.shade >= 0) m.shade = o.shade;
      return m;
    });
    return masks.some((m) => m.length !== 576) ? null : masks;
  } catch (e) { return null; }
}

function createChessOverlay({ BrowserWindow, desktopCapturer, screen, globalShortcut, directory, canUse,
  engineFactory, mouseFactory = createChessMouse, mediaSession, ipcMain }) {
  let session;
  let status = 'Kapalı';
  let options = { engine: 'stockfish', predict: 0, auto: false, strength: 100, moveDelaySeconds: -1,
    botRematch: false, showInsights: true };
  let mediaHandlerInstalled = false;
  function installMediaHandler() {
    if (mediaHandlerInstalled || !mediaSession || typeof mediaSession.setDisplayMediaRequestHandler !== 'function') return;
    mediaHandlerInstalled = true;
    try {
      mediaSession.setDisplayMediaRequestHandler((request, callback) => {
        const current = session, capture = current?.capture, window = capture?.window;
        const deny = () => { try { callback(null); } catch (e) { /* yoksay */ } };
        if (!capture || !window || window.isDestroyed() || !request || request.frame !== window.webContents.mainFrame) { deny(); return; }
        Promise.resolve(desktopCapturer.getSources({ types: ['screen'] })).then((sources) => {
          const list = Array.isArray(sources) ? sources : [];
          const source = list.find((s) => String(s.display_id) === String(capture.displayId)) || list[0];
          if (source && session === current && current.capture === capture) { try { callback({ video: source }); } catch (e) { /* yoksay */ } }
          else deny();
        }).catch(deny);
      });
    } catch (e) { mediaHandlerInstalled = false; }
  }
  function stopLive(current) {
    const capture = current?.capture;
    if (!capture) return;
    current.capture = null; current.liveMasks = null; current.liveSeq = 0; current.liveAt = 0;
    const handlers = capture.handler;
    if (handlers && ipcMain && typeof ipcMain.removeListener === 'function') {
      try { ipcMain.removeListener('chess:stream', handlers.stream); ipcMain.removeListener('chess:masks', handlers.masks); } catch (e) { /* yoksay */ }
    }
    try { if (capture.window && !capture.window.isDestroyed()) capture.window.destroy(); } catch (e) { /* yoksay */ }
  }
  function pushLiveMask(current, force) {
    const capture = current?.capture;
    if (!capture || !capture.window || capture.window.isDestroyed() || !capture.live) return;
    const mainOn = current.overlay && isOverlayVisible(current.overlay) && current.maskSpec ? current.maskSpec : null;
    const replyOn = current.replyWindow && isOverlayVisible(current.replyWindow) && current.predictionSpec && current.predictions.length ? current.predictionSpec : null;
    const spec = { points: mainOn ? mainOn.points : null, badge: mainOn ? mainOn.badge || null : null,
      predict: replyOn ? { moves: replyOn.moves, flipped: !!replyOn.flipped } : null };
    const key = JSON.stringify(spec);
    if (!force && key === capture.lastMaskKey) return;
    capture.lastMaskKey = key;
    try { capture.window.webContents.send('chess:mask', spec); } catch (e) { /* yoksay */ }
  }
  async function startLive(current) {
    if (!ipcMain || !mediaSession || typeof mediaSession.setDisplayMediaRequestHandler !== 'function' || !current.display) return false;
    if (current.capture) return true;
    const { bounds } = current.display, region = current.region;
    if (!bounds || !region || !bounds.width || !bounds.height) return false;
    installMediaHandler();
    let window;
    try {
      window = new BrowserWindow({ show: false, width: 340, height: 220, frame: false, skipTaskbar: true, focusable: false, hasShadow: false,
        webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false, backgroundThrottling: false, spellcheck: false } });
    } catch (e) { return false; }
    const capture = current.capture = { window, displayId: String(current.display.id), live: false, handler: null, lastMaskKey: '' };
    const mine = (event) => session === current && current.capture === capture && event && event.sender === window.webContents;
    const handlers = {
      stream: (event, info) => {
        if (!mine(event) || !info) return;
        if (info.state === 'live') { capture.live = true; pushLiveMask(current, true); }
        else if (info.state === 'error' || info.state === 'ended') { if (current.capture === capture) stopLive(current); }
      },
      masks: (event, seq, payload) => {
        if (!mine(event)) return;
        const masks = unpackLiveMasks(payload);
        if (!masks) return;
        current.liveMasks = masks; current.liveSeq = Number(seq) || 0; current.liveAt = Date.now();
      }
    };
    capture.handler = handlers;
    try { ipcMain.on('chess:stream', handlers.stream); ipcMain.on('chess:masks', handlers.masks); } catch (e) { /* yoksay */ }
    try {
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      if (typeof window.webContents.on === 'function') window.webContents.on('will-navigate', (event) => event.preventDefault());
    } catch (e) { /* yoksay */ }
    const { bounds: b, region: r } = current;
    const cfg = { fps: STREAM_FPS, boardPx: STREAM_BOARD_PX, flipped: !!current.flipped,
      region: { x: (r.x - b.x) / b.width, y: (r.y - b.y) / b.height, width: r.width / b.width, height: r.height / b.height },
      trackerModule: path.join(__dirname, 'chess-tracker.js'), arrowModule: path.join(__dirname, 'chess-arrow.js') };
    const file = path.join(directory, 'capture.html');
    capture.ready = (async () => {
      await fs.mkdir(directory, { recursive: true });
      await fs.writeFile(file, capturePage(cfg), 'utf8');
      if (current.capture !== capture || session !== current) return false;
      await window.loadFile(file);
      if (current.capture !== capture || session !== current) return false;
      await window.webContents.executeJavaScript('window.__startCapture ? window.__startCapture() : false', true);
      return true;
    })().catch(() => { if (current.capture === capture) stopLive(current); return false; });
    return true;
  }
  function analyzeMove(current) {
    /* Elo aralığı seçiliyken güç kaydırıcısı devre dışıdır: hedef güç bandın kendisidir. */
    const band = engineInfo(current.mode)?.band || null;
    const adjustable = !band && (current.mode === 'stockfish' || current.mode === 'local');
    const count = adjustable && options.auto && options.strength < 100 ? 3 : 1;
    const skill = band ? band.skill : options.auto ? MAX_ENGINE_SKILL : Math.floor(options.strength * MAX_ENGINE_SKILL / 100);
    current.engine.set(current.fen, count, current.mode === 'expert' ? 2800 : 2000, skill);
    if (current.fen) status = 'Hamle hesaplanıyor…';
  }
  function stop(message = 'Kapalı') {
    const old = session;
    session = null;
    status = message;
    if (!old) return;
    clearTimeout(old.timer);
    if (old.stopShortcut) globalShortcut.unregister('F9');
    stopLive(old);
    old.engine?.close();
    old.predictor?.close();
    closeInsights(old);
    old.mouse?.close();
    if (old.overlay && !old.overlay.isDestroyed()) old.overlay.destroy();
    if (old.replyWindow && !old.replyWindow.isDestroyed()) old.replyWindow.destroy();
  }
  function hide(current) {
    current.promotion = false;
    hideOverlayWindow(current.overlay);
    pushLiveMask(current);
    current.insightJob = null;
    current.insightEngine?.set(null);
    hideOverlayWindow(current.insightWindow);
  }
  function closeInsights(current) {
    current.insightJob = null;
    current.insightEngine?.close();
    current.insightWindow?.destroy();
    current.insightEngine = null;
    current.insightWindow = null;
  }
  function ensureInsightWindow(current, bounds) {
    if (!current.insightWindow) {
      const window = current.insightWindow = new BrowserWindow({ ...bounds, transparent: true, frame: false,
        show: false, focusable: false, skipTaskbar: true, resizable: false, hasShadow: false, alwaysOnTop: true });
      current.insightReady = loadOverlayWindow(window, insightPage());
    }
    const window = current.insightWindow;
    if (typeof window.setBounds === 'function') {
      try {
        const cur = typeof window.getBounds === 'function' ? window.getBounds() : null;
        if (!cur || cur.x !== bounds.x || cur.y !== bounds.y || cur.width !== bounds.width || cur.height !== bounds.height) window.setBounds(bounds);
      } catch (e) { /* yoksay */ }
    }
    return window;
  }
  async function paintInsight(window, text, showCards) {
    await window.webContents.executeJavaScript(`(() => {
      const text = ${JSON.stringify(text)};
      const showCards = ${showCards ? 'true' : 'false'};
      for (const [id, value] of Object.entries(text)) { const el = document.getElementById(id); if (el) el.textContent = value; }
      const forcedCard = document.getElementById('forced-card');
      forcedCard.hidden = !text.forcedMove; forcedCard.dataset.tone = text.forcedTone || 'forced';
      document.getElementById('forced-title').textContent = text.forcedTitle || '';
      document.getElementById('mate-card').hidden = !(showCards && text.mate);
      document.getElementById('trap-card').hidden = !(showCards && text.capture);
      document.getElementById('reason-card').hidden = !(showCards && text.reason);
      document.getElementById('threat-card').hidden = !(showCards && text.threat);
    })()`);
  }
  async function showInsights(current, suggestion) {
    const insights = suggestion.insights || {};
    const situation = suggestion.situation || null;
    if (!options.showInsights && !situation) return;
    const board = current.overlay.getBounds();
    const area = current.display.workArea || current.display.bounds;
    const cardBounds = options.showInsights ? insightBounds(board, area) : null;
    /* Kartlar için yer varsa eski sütun; yoksa (ya da yalnız özel durum kartı gösterilecekse) boş alana kompakt bildirim. */
    const bounds = cardBounds || bannerBounds(board, area);
    if (!bounds) return;
    const window = ensureInsightWindow(current, bounds);
    const valid = () => (options.showInsights || !!situation) && session === current && current.insightWindow === window && current.suggestion === suggestion &&
      current.fen === suggestion.fen;
    await current.insightReady;
    if (!valid()) return;
    const { mate, trap, reason, threat } = insights;
    const text = {
      reason: reason || '', threat: threat || '',
      mate: mate ? mate + ' hamlede mat' : '',
      capture: trap ? 'Yemi alırsa ' + trap.capture : '',
      outcome: trap ? trap.answer + ' · ' + trap.outcome : '',
      defense: trap ? 'En iyi savunma ' + trap.bestDefense : '',
      forcedMove: situation ? situation.lines.join('\n') : '',
      forcedTitle: situation ? situation.title : '',
      forcedTone: situation ? situation.tone : ''
    };
    await paintInsight(window, text, options.showInsights);
    if (valid()) showOverlayWindow(window);
  }
  /* Rakip sırasındayken (bizim hamlemizi beklemeden) gösterilen ön bilgi kartı: zorunlu mat, rakip matı, rakibin tek hamlesi. */
  async function showWaitCard(current, info) {
    const overlay = current.overlay, waitFen = current.waitFen;
    if (!overlay || !waitFen) return;
    const board = overlay.getBounds();
    const area = current.display.workArea || current.display.bounds;
    const bounds = bannerBounds(board, area);
    if (!bounds) return;
    const window = ensureInsightWindow(current, bounds);
    const valid = () => session === current && current.insightWindow === window && current.overlay === overlay && current.waitFen === waitFen && current.waitInfo === info;
    await current.insightReady;
    if (!valid()) return;
    await paintInsight(window, { forcedTitle: info.title, forcedMove: info.lines.join('\n'), forcedTone: info.tone }, false);
    if (valid()) showOverlayWindow(window);
  }
  function setWaitInfo(current, info) {
    if (current.waitInfo === info) { if (info) void showWaitCard(current, info).catch(() => {}); return; }
    current.waitInfo = info;
    if (!info) { if (current.insightWindow) hideOverlayWindow(current.insightWindow); return; }
    void showWaitCard(current, info).catch(() => {});
  }
  function analyzeWait(current) {
    if (!current.waitFen || !current.engine) return;
    /* Rakibin tek yasal hamlesi gibi motor gerektirmeyen durum hemen gösterilir. */
    const quick = waitSituation(current.Chess, current.waitFen, {});
    if (quick) setWaitInfo(current, quick);
    /* Kısa ön analiz: skor rakip için mat çıkarsa zorunlu mat / rakip matı kartı rakibin hamlesini beklemeden görünür. */
    const kind = engineInfo(current.mode)?.kind;
    const fast = kind === 'stockfish' || kind === 'arasan';
    /* Ön analiz her zaman tam güçte yapılır (Elo sınırı kapalı): mat/tek hamle kesinliği için. */
    current.engine.set(current.waitFen, 1, fast ? 500 : 800, MAX_ENGINE_SKILL, [], true);
  }
  function onWaitResult(current, best, fen, scores) {
    if (session !== current || !fen || fen !== current.waitFen) return;
    const variation = scores?.get(best);
    setWaitInfo(current, waitSituation(current.Chess, fen, { bestMove: best, replyMove: variation?.reply, score: variation?.score }));
  }
  function analyzeInsights(current, suggestion, variation) {
    const situation = suggestion.situation || null;
    if (!options.showInsights) {
      /* Kartlar kapalı olsa da özel durum bildirimi (mat, tek kurtuluş, şah, çatal…) gösterilir. */
      suggestion.insights = { forced: situation };
      if (situation) void showInsights(current, suggestion).catch(() => {});
      return;
    }
    const area = current.display.workArea || current.display.bounds;
    const hasCardsRoom = !!insightBounds(current.overlay.getBounds(), area);
    if (!hasCardsRoom && !situation) return;
    const game = new current.Chess(suggestion.fen);
    const played = game.move(suggestion.move);
    const score = variation?.score;
    const mate = score?.type === 'mate' && score.value > 0 ? score.value : null;
    const defense = describeReply(game, variation?.reply);
    const immediate = immediateThreat(current.Chess, suggestion.fen);
    suggestion.insights = { forced: situation, mate, trap: null,
      reason: hasCardsRoom ? explainMove(game, played, mate, defense?.reply) : '',
      threat: hasCardsRoom ? (immediate || defense?.text || '') : '' };
    void showInsights(current, suggestion).catch(() => {});
    if (!hasCardsRoom) return;
    if (mate || game.isGameOver()) return;
    const moves = captureCandidates(game, played.to);
    if (!moves.length && (immediate || defense)) return;
    current.insightEngine ??= current.makeEngine(directory, (best, fen, _moves, scores) => {
      const job = current.insightJob;
      if (!job || session !== current || job.suggestion !== current.suggestion || job.fen !== fen ||
          job.suggestion.fen !== current.fen || !scores) return;
      if (!job.defense) {
        const analysis = job.suggestion.insights;
        const answer = describeReply(new current.Chess(fen), best);
        if (!job.immediate && answer) {
          analysis.threat = answer.text;
          void showInsights(current, job.suggestion).catch(() => {});
        }
        const defense = scores.get(best);
        if (defense?.score?.type !== 'cp') return;
        job.defense = defense;
        const captures = job.moves.filter(move => move !== best);
        if (captures.length) current.insightEngine.set(fen, captures.length, 850, MAX_ENGINE_SKILL, captures, true);
        return;
      }
      try {
        const trap = findTrap(current.Chess, fen, job.defense, job.moves.map(move => scores.get(move)));
        if (trap) {
          const analysis = job.suggestion.insights;
          analysis.trap = trap;
          analysis.reason = job.san + ' sonrası rakip ' + trap.capture + ' oynarsa ' + trap.answer +
            (trap.outcome.endsWith('mat') ? ' ile mat devamı başlar.' : ' ile avantaj kazanırsın.');
          void showInsights(current, job.suggestion).catch(() => {});
        }
      } catch {
        // The analysis card is optional if the continuation cannot be replayed.
      }
    }, () => { current.insightEngine = null; });
    current.insightJob = { suggestion, san: played.san, fen: game.fen(), moves, immediate };
    current.insightEngine.set(current.insightJob.fen, 1, 450, MAX_ENGINE_SKILL, [], true);
  }
  function clearReplies(current) {
    current.predictions = [];
    current.predictionFen = null;
    current.predictionAfter = '';
    current.predictionError = false;
    current.replyMask = null;
    current.predictionSpec = null;
    current.predictor?.set(null);
    hideOverlayWindow(current.replyWindow);
    pushLiveMask(current);
  }
  async function showReplies(current, fen, moves) {
    const bounds = current.overlay.getBounds();
    if (!current.replyWindow) {
      const window = current.replyWindow = new BrowserWindow({ ...bounds, frame: false, show: false,
        transparent: true, focusable: false, alwaysOnTop: true, skipTaskbar: true, resizable: false, hasShadow: false });
      const page = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">'
        + '<style>body{margin:0}svg{width:100vw;height:100vh;display:block}</style><svg viewBox="0 0 8 8" preserveAspectRatio="none"></svg>';
      current.replyReady = loadOverlayWindow(window, page);
    }
    const window = current.replyWindow;
    const stillCurrent = () => session === current && current.replyWindow === window && current.predictionFen === fen && options.predict;
    await current.replyReady;
    if (!stillCurrent()) return;
    const { markup, mask } = predictionArrows(moves, current.flipped);
    await window.webContents.executeJavaScript('document.querySelector("svg").innerHTML = ' + JSON.stringify(markup));
    if (!stillCurrent()) return;
    current.replyMask = mask;
    current.predictionSpec = { moves: moves.slice(), flipped: current.flipped };
    if (!current.clicking) {
      showOverlayWindow(current.replyWindow);
      if (isOverlayVisible(current.overlay)) current.overlay.moveTop();
      pushLiveMask(current);
    }
  }
  function suggestReply(current, fen, after = '') {
    if (!options.predict || !fen || !current.engine) return;
    if (current.predictionFen === fen && current.predictor) {
      current.predictionAfter = after;
      return;
    }
    clearReplies(current);
    if (new current.Chess(fen).isGameOver()) return;
    current.predictionFen = fen;
    current.predictionAfter = after;
    current.predictor ??= current.makeEngine(directory, (_move, found, lines) => {
      if (session !== current || found !== current.predictionFen || !options.predict) return;
      current.predictions = lines.map((move) => {
        try { return new current.Chess(found).move(move).san; } catch { return move; }
      });
      const board = current.overlay;
      void showReplies(current, found, lines).catch(() => {
        if (session !== current || current.overlay !== board) return;
        if (current.replyWindow && !current.replyWindow.isDestroyed()) current.replyWindow.destroy();
        current.replyWindow = null;
      });
    }, () => {
      current.predictor = null;
      current.predictionError = true;
    });
    current.predictionError = false;
    current.predictor.set(fen, options.predict, 1200, MAX_ENGINE_SKILL, [], true);
  }
  function setOptions(value) {
    const next = {
      engine: !session && isEngineKey(value?.engine) ? value.engine : options.engine,
      predict: [1, 3].includes(value?.predict) ? value.predict : 0,
      auto: value?.auto === true && (!session || session.stopShortcut !== false),
      strength: Number.isInteger(value?.strength) ? Math.max(0, Math.min(100, value.strength)) : options.strength,
      botRematch: typeof value?.botRematch === 'boolean' ? value.botRematch : options.botRematch,
      showInsights: typeof value?.showInsights === 'boolean' ? value.showInsights : options.showInsights,
      moveDelaySeconds: Number.isInteger(value?.moveDelaySeconds)
        ? Math.max(-1, Math.min(10, value.moveDelaySeconds)) : options.moveDelaySeconds
    };
    if (!canUse()) return false;
    const changed = options.predict !== next.predict;
    const insightsChanged = options.showInsights !== next.showInsights;
    const movePolicyChanged = options.strength !== next.strength ||
      (options.auto !== next.auto && next.strength < 100);
    options = next;
    if (session && (!next.auto || (!next.botRematch && session.checkingRematch))) {
      session.autoReadyAt = null;
      session.mouse?.close();
      session.mouse = null;
      session.clicking = false;
    }
    if (session?.fen && movePolicyChanged && session.clickedFen !== session.fen && !session.promotion) {
      session.suggestion = null;
      hide(session);
      clearReplies(session);
      analyzeMove(session);
    }
    if (session && insightsChanged) {
      if (!next.showInsights) {
        closeInsights(session);
        /* Kartlar kapatılsa da özel durum bildirimi kalır. */
        if (session.suggestion?.situation) analyzeInsights(session, session.suggestion, session.suggestion.variation);
      } else if (session.suggestion) analyzeInsights(session, session.suggestion, session.suggestion.variation);
      /* Rakip sırasındaki ön bilgi kartı (varsa) yeniden çizilir. */
      if (session.waitInfo) setWaitInfo(session, session.waitInfo);
    }
    if (session && changed) {
      session.predictor?.close();
      session.predictor = null;
      clearReplies(session);
      const { position, suggestion } = session;
      if (position?.turn !== session.side) suggestReply(session, position?.fen);
      else if (suggestion) predictAfterSuggestion(session, suggestion.move, suggestion.fen);
    }
    return true;
  }
  function bindAutoTarget(current) {
    if (!options.auto || !current.stopShortcut || current.mouse || performance.now() < (current.nextAutoBindAt ?? 0)) return;
    const { x, y, width, height } = current.overlay.getBounds();
    const point = screen.dipToScreenPoint({ x: x + Math.floor(width / 2), y: y + Math.floor(height / 2) });
    current.nextAutoBindAt = performance.now() + 2000;
    current.clicking = true;
    const mouse = current.mouse = mouseFactory(point);
    void mouse.ready.then((bound) => {
      if (session !== current || current.mouse !== mouse) return;
      current.clicking = false;
      if (bound) current.autoReadyAt = performance.now();
      else {
        mouse.close();
        current.mouse = null;
      }
    });
  }
  function tryBotRematch(current) {
    const mouse = current.mouse;
    if (!options.auto || !options.botRematch || !mouse?.rematch || current.clicking || current.checkingRematch ||
        performance.now() < (current.nextRematchCheck ?? 0)) return;
    current.checkingRematch = true;
    current.nextRematchCheck = performance.now() + 1800;
    void mouse.rematch().then(started => {
      if (session !== current || current.mouse !== mouse || !started) return;
      current.rematchStarted = true;
      status = 'Bot rövanşı başlatıldı. Yeni tahta bekleniyor…';
    }).catch(() => {}).finally(() => {
      current.checkingRematch = false;
    });
  }
  function predictAfterSuggestion(current, move, fen) {
    if (!options.predict) return;
    const game = new current.Chess(fen);
    const played = game.move(move);
    suggestReply(current, game.fen(), played.san);
  }
  function autoWaitRemaining(current) {
    const suggestion = current?.suggestion;
    if (!suggestion || !current.mouse || current.clicking || current.checkingRematch || current.rematchStarted || current.unread || !options.auto ||
        suggestion.fen !== current.fen || current.clickedFen === current.fen || suggestion.move.length === 5) return null;
    const { shownAt, randomDelayMs } = suggestion;
    const waitFrom = Math.max(shownAt, current.autoReadyAt ?? shownAt);
    const delayMs = options.moveDelaySeconds === -1 ? randomDelayMs : options.moveDelaySeconds * 1000;
    return Math.max(0, waitFrom + delayMs - performance.now());
  }
  function playSuggestion(current, fen) {
    if (autoWaitRemaining(current) !== 0) return;
    const { move } = current.suggestion;
    current.clickedFen = fen;
    const bounds = current.overlay.getBounds();
    const points = arrowPoints(move, current.flipped);
    const square = (x, y) => screen.dipToScreenPoint({
      x: bounds.x + Math.floor(x * bounds.width / 8), y: bounds.y + Math.floor(y * bounds.height / 8)
    });
    hideOverlayWindow(current.overlay);
    current.clicking = true;
    hideOverlayWindow(current.replyWindow);
    pushLiveMask(current);
    const mouse = current.mouse;
    mouse.play(square(points[0], points[1]), square(points[2], points[3])).then((played) => {
      if (session !== current || current.mouse !== mouse) return;
      current.clicking = false;
      if (current.replyMask && current.predictions.length) { showOverlayWindow(current.replyWindow); pushLiveMask(current); }
      if (!options.auto || fen !== current.fen) return;
      if (played) status = 'Hamle oynandı · ' + move.slice(0, 2) + ' → ' + move.slice(2);
      else {
        showOverlayWindow(current.overlay);
        current.overlay.moveTop();
        pushLiveMask(current);
        setOptions({ ...options, auto: false });
        status = 'Otomatik oynama durdu. Seçilen tahta penceresi önde olmalı.';
      }
    });
  }
  function draw(current, move, fen, variation, search) {
    if (session !== current || fen !== current.fen) return;
    const window = current.overlay;
    /* Özel durum (mat hamlesi, zorunlu mat, tek kurtuluş, tek yasal hamle…) varsa ok şeffaf mavi çizilir
       ve boş alanda ilgili başlıklı kart açılır; diğer durumlar (rakip matı, şah, çatal, terfi, pat…) kartla bildirilir. */
    const score = variation?.score;
    const engineMate = score && score.type === 'mate' ? score.value : null;
    const situation = analyzeSituation(current.Chess, fen, move, engineMate);
    const update = arrowUpdate(move, current.flipped, { forced: !!(situation && situation.blue) });
    const { strength, auto } = options;
    const stillCurrent = () => session === current && current.overlay === window && fen === current.fen &&
      strength === options.strength && (strength === 100 || auto === options.auto);
    current.ready.then(async () => {
      if (!stillCurrent()) return;
      await window.webContents.executeJavaScript(update.script);
      if (!stillCurrent()) return;
      current.mask = update.mask;
      current.maskSpec = { points: update.points, badge: update.badge || null };
      current.promotion = update.promotion ? move : null;
      showOverlayWindow(window);
      pushLiveMask(current);
      const range = moveDelayRange(new current.Chess(fen), variation, search);
      current.suggestion = { move, fen, variation, situation, shownAt: performance.now(), randomDelayMs: sampleMoveDelay(range) };
      status = (situation ? situation.title + ' · ' : '') + update.status;
      if (!situation && !options.showInsights && current.insightWindow) hideOverlayWindow(current.insightWindow);
      predictAfterSuggestion(current, move, fen);
      analyzeInsights(current, current.suggestion, variation);
    }).catch(() => { if (stillCurrent()) stop('Hamle oku çizilemedi.'); });
  }
  async function tick(current) {
    if (session !== current) return;
    if (!canUse()) { stop(); return; }
    const startedAt = performance.now();
    let confirmed = false;
    try {
      if (current.rematchStarted) {
        current.rematchStarted = false;
        resetBoard(current);
        current.waitForOpening = true;
      }
      if (!current.overlay) {
        confirmed = await findBoard(current);
        return;
      }
      const { bounds, scaleFactor, id } = current.display;
      const mainMask = isOverlayVisible(current.overlay) ? current.mask : undefined;
      const replyMask = isOverlayVisible(current.replyWindow) ? current.replyMask : undefined;
      /* Ok/tahmin maskesi hem ekran görüntüsü yoklamasında hem de aşağıdaki kurtarma koşulunda (!mask) kullanılır. */
      const mask = mainMask || replyMask ? (x, y) => mainMask?.(x, y) || replyMask?.(x, y) : undefined;
      let masks;
      const live = !!(current.capture?.live && current.liveMasks && Date.now() - (current.liveAt || 0) <= STREAM_STALE_MS);
      if (live) {
        // Canlı akış: 64 karenin maskesi yakalama penceresinden hazır gelir (ok maskeleri orada uygulanır).
        masks = current.liveMasks;
        current.lastReadAt = Date.now();
      } else {
        const scale = Math.min(scaleFactor, 420 / Math.min(current.region.width, current.region.height));
        const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: {
          width: Math.round(bounds.width * scale), height: Math.round(bounds.height * scale)
        }, fetchWindowIcons: false });
        if (session !== current) return;
        const image = sources.find((source) => source.display_id === String(id))?.thumbnail;
        if (!image || image.isEmpty()) {
          if (Date.now() - current.lastReadAt >= ARROW_HOLD_MS) resetBoard(current);
          return;
        }
        current.lastReadAt = Date.now();
        const { width, height } = image.getSize();
        const px = width / bounds.width;
        const py = height / bounds.height;
        const left = Math.round((current.region.x - bounds.x) * px);
        const top = Math.round((current.region.y - bounds.y) * py);
        const right = Math.round((current.region.x + current.region.width - bounds.x) * px);
        const bottom = Math.round((current.region.y + current.region.height - bounds.y) * py);
        const rect = { x: left, y: top, width: right - left, height: bottom - top };
        masks = croppedMasks(image, rect, current.flipped, mask);
        if (!masks) {
          resetBoard(current);
          return;
        }
      }
      const observedTurn = current.tracker.visibleTurn(masks);
      const opponentTurn = observedTurn && observedTurn !== current.side;
      let position = current.tracker.update(masks, current.unread >= 1 && !mainMask && !replyMask, observedTurn);
      if (!position) {
        current.unread = (current.unread || 0) + 1;
        current.unreadSince ??= Date.now();
        tryBotRematch(current);
        const menuVisible = current.promotion && promotionMenuVisible(masks, current.promotion.slice(2, 4));
        const completed = current.promotion && !menuVisible && current.tracker.promotionComplete(masks, current.promotion);
        const hold = menuVisible ? PROMOTION_HOLD_MS : ARROW_HOLD_MS;
        if (replyMask && current.unread >= 2) clearReplies(current);
        if (!completed && !opponentTurn && Date.now() - current.unreadSince < hold) return;
      }
      if (!position && Date.now() - current.unreadSince >= PROMOTION_HOLD_MS && !current.promotion) {
        resetBoard(current);
        return;
      }
      if (!position && current.tracker.ply() < 4 && current.unread % 3 === 2 && !mask) {
        const recovered = tracker(current.Chess, masks);
        if (recovered && recovered.ply() > current.tracker.ply()) {
          current.tracker = recovered;
          position = recovered.position();
        }
      }
      if (position) {
        confirmed = true;
        current.unread = 0;
        current.unreadSince = null;
      }
      if (position?.fen !== current.position?.fen) {
        current.position = position;
        current.suggestion = null;
        if (!position || position.turn === current.side) clearReplies(current);
      }
      if (position) {
        if (position.turn !== current.side) suggestReply(current, position.fen);
        else if (!current.predictionFen && current.suggestion) {
          predictAfterSuggestion(current, current.suggestion.move, current.suggestion.fen);
        }
      }
      const fen = !opponentTurn && position?.turn === current.side ? position.fen : null;
      /* Rakip sırasındayken (bizim hamlemizi beklemeden) kısa ön analiz: zorunlu mat gibi kesin sonuçlar hemen gösterilir. */
      const waitFen = !fen && position ? position.fen : null;
      if (waitFen !== current.waitFen) {
        if (current.insightWindow) hideOverlayWindow(current.insightWindow);
        current.waitFen = waitFen; current.waitInfo = null;
        if (waitFen) analyzeWait(current);
      }
      if (fen !== current.fen) {
        current.fen = fen;
        hide(current);
        analyzeMove(current);
      }
      if (!position && opponentTurn) status = 'Rakibin hamlesi bekleniyor.';
      else if (!position) status = Date.now() - current.unreadSince < 8000
        ? 'Tahta yeniden okunuyor…'
        : 'Konum doğrulanamadı. Taşların ve son hamle vurgusunun görünür kalmasını sağla.';
      else if (!fen) status = current.waitInfo ? current.waitInfo.title + ' · ' + current.waitInfo.lines[0] : 'Rakibin hamlesi bekleniyor.';
      else if (!current.suggestion) status = 'Hamle hesaplanıyor…';
      if (position) {
        bindAutoTarget(current);
        if (options.botRematch && options.auto && new current.Chess(position.fen).isGameOver()) tryBotRematch(current);
      }
      if (fen && current.suggestion) playSuggestion(current, fen);
    } catch (error) {
      if (session === current) stop(error.message);
    } finally {
      if (session === current) {
        const streaming = confirmed && current.capture?.live && Date.now() - (current.liveAt || 0) <= STREAM_STALE_MS;
        const interval = confirmed ? (streaming ? STREAM_TICK_MS : BOARD_POLL_MS) : BOARD_RETRY_MS;
        const elapsed = performance.now() - startedAt;
        current.timer = setTimeout(() => void tick(current), Math.max(0, interval - elapsed));
      }
    }
  }
  function croppedMasks(image, rect, flipped, mask) {
    const { width, height } = image.getSize();
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.width > width || rect.y + rect.height > height) return null;
    const cropped = image.crop(rect);
    return readSquares(cropped, { x: 0, y: 0, ...cropped.getSize() }, flipped, mask);
  }
  function resetBoard(current) {
    stopLive(current);
    current.engine?.close();
    current.predictor?.close();
    closeInsights(current);
    current.mouse?.close();
    current.overlay?.destroy();
    current.replyWindow?.destroy();
    Object.assign(current, { overlay: null, engine: null, predictor: null, mouse: null, replyWindow: null,
      display: null, region: null, tracker: null, position: null, fen: null, suggestion: null, clickedFen: null,
      mask: null, maskSpec: null, predictionSpec: null, promotion: null, unread: 0, unreadSince: null, autoReadyAt: null, clicking: false,
      waitFen: null, waitInfo: null });
    clearReplies(current);
    status = 'Tahta yeniden aranıyor…';
  }
  async function findBoard(current) {
    const displays = screen.getAllDisplays();
    if (!displays.length) return false;
    const maxWidth = Math.max(...displays.map(display => display.bounds.width * display.scaleFactor));
    const maxHeight = Math.max(...displays.map(display => display.bounds.height * display.scaleFactor));
    const scale = Math.min(1, 1920 / maxWidth, 1440 / maxHeight);
    const sources = await desktopCapturer.getSources({ types: ['screen'], fetchWindowIcons: false,
      thumbnailSize: { width: Math.round(maxWidth * scale), height: Math.round(maxHeight * scale) } });
    if (session !== current) return false;
    const found = [];
    for (const display of displays) {
      const image = sources.find(source => source.display_id === String(display.id))?.thumbnail;
      if (!image || image.isEmpty()) continue;
      for (const rect of locateBoards(image)) found.push({ image, rect, display });
    }
    if (found.length !== 1) {
      current.initialCandidate = null;
      status = found.length ? 'Birden fazla tahta görünür. Analiz edeceğin tahtayı tek başına açık bırak.'
        : 'Tahta aranıyor… Oyun penceresini öne al ve tahtanın tamamını göster.';
      return false;
    }
    const [{ image, rect: located, display }] = found;
    const rect = alignBoard(image, located);
    const cropped = image.crop(rect);
    const masks = readSquares(cropped, { x: 0, y: 0, ...cropped.getSize() }, false);
    const flipped = boardOrientation(cropped, masks);
    if (flipped === null) {
      current.initialCandidate = null;
      status = 'Tahta bulundu. Renk yönü okunamadı. Tahtanın kenar koordinatları görünür olmalı.';
      return false;
    }
    const oriented = flipped ? masks.slice().reverse() : masks;
    const early = tracker(current.Chess, oriented);
    if (current.waitForOpening && !early) {
      status = 'Bot rövanşı başlatıldı. Yeni tahta bekleniyor…';
      return false;
    }
    const candidate = early || tracker(current.Chess, oriented, true);
    if (!candidate) {
      current.initialCandidate = null;
      status = 'Tahta bulundu. Konum için taşları ve son hamle vurgusunu görünür bırak.';
      return false;
    }
    const target = JSON.stringify([display.id, rect, flipped, candidate.position().fen]);
    if (!early && current.initialCandidate !== target) {
      current.initialCandidate = target;
      status = 'Tahta bulundu. Konum doğrulanıyor…';
      return false;
    }
    current.initialCandidate = null;
    current.waitForOpening = false;
    current.tracker = candidate;
    current.flipped = flipped;
    current.side = flipped ? 'b' : 'w';
    current.display = display;
    const size = image.getSize();
    const { bounds } = display;
    const dx = bounds.width / size.width;
    const dy = bounds.height / size.height;
    current.region = { x: bounds.x + Math.round(rect.x * dx), y: bounds.y + Math.round(rect.y * dy),
      width: Math.round(rect.width * dx), height: Math.round(rect.height * dy) };
    openBoard(current);
    const position = candidate.position();
    current.position = position;
    current.fen = position.turn === current.side ? position.fen : null;
    bindAutoTarget(current);
    if (current.fen) analyzeMove(current);
    else {
      status = 'Rakibin hamlesi bekleniyor.';
      current.waitFen = position.fen;
      analyzeWait(current);
      if (current.waitInfo) status = current.waitInfo.title + ' · ' + current.waitInfo.lines[0];
      suggestReply(current, position.fen);
    }
    return true;
  }
  function openBoard(current) {
    const overlay = current.overlay = new BrowserWindow({ ...current.region, transparent: true, frame: false,
      show: false, focusable: false, skipTaskbar: true, resizable: false, hasShadow: false, alwaysOnTop: true });
    current.ready = loadOverlayWindow(overlay, arrowPage());
    current.ready.catch(() => { if (session === current && current.overlay === overlay) stop('Hamle oku hazırlanamadı.'); });
    current.engine = current.makeEngine(directory, (best, fen, moves, scores, search) => {
      if (session !== current) return;
      /* Rakip sırası için yapılan kısa ön analizin sonucu (zorunlu mat / rakip matı) */
      if (current.waitFen && fen === current.waitFen) { onWaitResult(current, best, fen, scores); return; }
      const move = options.auto ? chooseAutoMove(best, moves, options.strength) : best;
      draw(current, move, fen, scores?.get(move), search);
    }, (reason) => {
      if (session !== current || current.overlay !== overlay) return;
      const detail = {
        startup: 'başlatılamadı.',
        process: 'beklenmedik şekilde kapandı.',
        search: 'bu konumu değerlendiremedi.',
      }[reason] ?? 'zaman sınırı içinde yanıt vermedi.';
      stop(engineName(current.mode) + ' ' + detail);
    });
    current.lastReadAt = Date.now();
    void startLive(current);
  }
  async function start() {
    if (!canUse() || session) return false;
    const mode = options.engine;
    const info = engineInfo(mode);
    const factory = info?.kind === 'local' ? createLocalEngine : createEngine;
    const makeEngine = engineFactory ?? ((directory, onMove, onFailure) => factory(directory, onMove, onFailure, mode));
    const current = session = { fen: null, waitFen: null, waitInfo: null, mode, makeEngine };
    status = (info?.label || mode) + ' hazırlanıyor…';
    try {
      await prepare(directory, mode);
      if (session !== current) return false;
      if (!canUse()) { stop(); return false; }
      current.Chess = require(path.join(directory, 'chess.js')).Chess;
      current.stopShortcut = globalShortcut.register('F9', () => stop());
      if (!current.stopShortcut) setOptions({ ...options, auto: false });
      status = 'Tahta aranıyor… Oyun penceresini öne al.';
      void tick(current);
      return true;
    } catch (error) {
      if (session === current) stop(error.message);
      return false;
    }
  }
  return { start, stop, setOptions, state: () => ({ allowed: canUse(), active: Boolean(session), options,
    status, autoWaitSeconds: Math.ceil((autoWaitRemaining(session) ?? 0) / 1000),
    side: session?.overlay ? session.side : null,
    predictions: session?.predictions || [], predictionAfter: session?.predictionAfter || '',
    predictionError: session?.predictionError || false }) };
}

module.exports = { createChessOverlay, capturePage, unpackLiveMasks, arrowPage, arrowUpdate, predictionArrows, createEngine,
  ELO_BANDS, engineInfo, engineName, isEngineKey };
