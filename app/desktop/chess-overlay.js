'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { readSquares, tracker } = require('./chess-tracker.js');

const ENGINE = 'stockfish-19-lite-single';
const assets = [
  [ENGINE + '.js', 'https://unpkg.com/stockfish@19.0.1/bin/', 'ccb130d7ff29408531c47d859a49f91d59d4f482d05a53eb1a3231a4f624c91a'],
  [ENGINE + '.wasm', 'https://unpkg.com/stockfish@19.0.1/bin/', 'ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de'],
  ['chess.js', 'https://unpkg.com/chess.js@1.4.0/dist/cjs/', 'ccf63ba6a6023ccebc8c110361361b8e14f85d40b556eff387baa8ede4fdd21f']
];

async function prepare(directory) {
  const digest = (data) => createHash('sha256').update(data).digest('hex');
  await fs.mkdir(directory, { recursive: true });
  await Promise.all(assets.map(async ([name, base, hash]) => {
    const file = path.join(directory, name);
    const saved = await fs.readFile(file).catch(() => null);
    if (saved && digest(saved) === hash) return;
    const response = await fetch(base + name, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error('Satranç bileşeni indirilemedi.');
    const data = Buffer.from(await response.arrayBuffer());
    if (digest(data) !== hash) throw new Error('Satranç bileşeni doğrulanamadı.');
    await fs.writeFile(file, data);
  }));
}

function createEngine(directory, onMove, onFailure) {
  const processHandle = spawn(process.execPath, [path.join(directory, ENGINE + '.js')], {
    windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['pipe', 'pipe', 'ignore']
  });
  let closed = false;
  let inFlight;
  let requested;
  const lines = createInterface({ input: processHandle.stdout });
  function close() {
    closed = true;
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
    if (closed || inFlight || !requested) return;
    const fen = requested;
    inFlight = { fen, timeout: setTimeout(failed, 3900) };
    processHandle.stdin.write('position fen ' + fen + '\ngo movetime 2000\n');
  }
  processHandle.on('error', failed);
  processHandle.on('exit', failed);
  processHandle.stdin.on('error', failed);
  lines.on('line', (line) => {
    const result = /^bestmove ([a-h][1-8][a-h][1-8][qrbn]?|\(none\))/.exec(line);
    if (!inFlight || !result) return;
    const fen = inFlight.fen;
    clearTimeout(inFlight.timeout);
    inFlight = null;
    if (requested === fen) {
      requested = null;
      if (result[1] !== '(none)') onMove(result[1], fen);
    }
    analyze();
  });
  return { close, set(fen) { requested = fen; analyze(); } };
}

function arrowPage(move, flipped) {
  const index = (square) => {
    const f = square.charCodeAt(0) - 97;
    const r = Number(square[1]) - 1;
    return flipped ? [7.5 - f, r + .5] : [f + .5, 7.5 - r];
  };
  const [x1, y1] = index(move.slice(0, 2));
  const [x2, y2] = index(move.slice(2, 4));
  return '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><style>body{margin:0}svg{width:100vw;height:100vh;display:block}</style>'
    + '<svg viewBox="0 0 8 8" preserveAspectRatio="none"><defs><marker id="tip" markerWidth="2.2" markerHeight="2.3" refX="1.8" refY="1.15" orient="auto"><path d="M0 0 L2.2 1.15 0 2.3Z" fill="#ffba31"/></marker></defs>'
    + '<path d="M' + x1 + ' ' + y1 + ' L' + x2 + ' ' + y2 + '" stroke="#493106" stroke-opacity=".8" stroke-width=".22"/>'
    + '<path d="M' + x1 + ' ' + y1 + ' L' + x2 + ' ' + y2 + '" stroke="#ffba31" stroke-opacity=".94" stroke-width=".15" marker-end="url(#tip)"/></svg>';
}

function createChessOverlay({ BrowserWindow, desktopCapturer, screen, globalShortcut, directory, canUse }) {
  const key = 'F8';
  let session;
  let status = 'Kapalı';
  function stop(message = 'Kapalı') {
    const old = session;
    session = null;
    status = message;
    if (!old) return;
    clearInterval(old.timer);
    if (old.shortcut) globalShortcut.unregister(key);
    old.engine?.close();
    if (old.overlay && !old.overlay.isDestroyed()) old.overlay.destroy();
  }
  function hide(current) { current.overlay?.hide(); }
  function draw(current, move, fen) {
    if (session !== current || fen !== current.fen) return;
    const window = current.overlay;
    window.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(arrowPage(move, current.flipped))).then(() => {
      if (session === current && fen === current.fen) window.showInactive();
    }).catch(() => {});
    status = 'Hamle: ' + move.slice(0, 2) + ' → ' + move.slice(2);
  }
  async function tick(current) {
    if (!canUse()) { stop(); return; }
    if (session !== current || current.reading) return;
    current.reading = true;
    try {
      const restore = current.overlay.isVisible() && current.fen;
      if (restore) {
        current.overlay.setOpacity(0);
        // Give the Windows compositor time to present the unobstructed board.
        await new Promise((resolve) => setTimeout(resolve, 45));
      }
      if (session !== current) return;
      const { bounds, scaleFactor, id } = current.display;
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: {
        width: Math.round(bounds.width * scaleFactor), height: Math.round(bounds.height * scaleFactor)
      }, fetchWindowIcons: false });
      if (session !== current) return;
      const image = sources.find((source) => source.display_id === String(id))?.thumbnail;
      if (!image || image.isEmpty()) throw new Error('Ekran görüntüsü alınamadı.');
      const { width, height } = image.getSize();
      const px = width / bounds.width;
      const py = height / bounds.height;
      const rect = { x: (current.region.x - bounds.x) * px, y: (current.region.y - bounds.y) * py,
        width: current.region.width * px, height: current.region.height * py };
      const masks = readSquares(image, rect, current.flipped);
      if (masks && !current.tracker) current.tracker = tracker(current.Chess, masks);
      if (!current.tracker || !masks) { status = 'Tahta tanınamadı. İlk üç yarım hamlede başlat ve F8 seçiminde 64 karenin tamamını işaretle.'; return; }
      const position = current.tracker.update(masks);
      const fen = position?.turn === current.side ? position.fen : null;
      if (fen !== current.fen) {
        current.fen = fen;
        hide(current);
        current.engine.set(fen);
        if (fen) status = 'Hamle hesaplanıyor…';
      }
      if (!position) status = 'Tahta okunamadı. Tahtanın görünür kaldığını kontrol et.';
      else if (!fen) status = 'Rakibin hamlesi bekleniyor.';
      else if (!status.startsWith('Hamle:')) status = 'Hamle hesaplanıyor…';
    } catch (error) {
      if (session === current) stop(error.message);
    } finally {
      if (session === current && !current.overlay.isDestroyed()) current.overlay.setOpacity(1);
      current.reading = false;
    }
  }
  function selectCorner(current) {
    const point = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(point);
    if (!current.first) {
      current.first = point;
      current.display = display;
      status = 'Tahtanın sağ alt köşesine gel ve F8’e bas.';
      return;
    }
    const width = point.x - current.first.x;
    const height = point.y - current.first.y;
    if (width < 160 || height < 160 || Math.abs(width / height - 1) > .08 || display.id !== current.display.id) {
      status = 'Tahtanın sol üst köşesine gel ve F8’e bas.';
      current.first = null;
      return;
    }
    globalShortcut.unregister(key);
    current.shortcut = false;
    current.region = { ...current.first, width, height };
    const overlay = current.overlay = new BrowserWindow({ ...current.region, transparent: true, frame: false,
      show: false, focusable: false, skipTaskbar: true, resizable: false, hasShadow: false, alwaysOnTop: true });
    overlay.setIgnoreMouseEvents(true);
    current.engine = createEngine(directory, (move, fen) => draw(current, move, fen), () => {
      if (session === current) stop('Stockfish zaman sınırı içinde yanıt vermedi.');
    });
    current.timer = setInterval(() => void tick(current), 1000);
    void tick(current);
  }
  async function start(side) {
    if (!canUse() || !['w', 'b'].includes(side) || session) return false;
    const current = session = { side, flipped: side === 'b', fen: null };
    status = 'Stockfish hazırlanıyor…';
    try {
      await prepare(directory);
      if (session !== current) return false;
      if (!canUse()) { stop(); return false; }
      current.Chess = require(path.join(directory, 'chess.js')).Chess;
      current.shortcut = globalShortcut.register(key, () => {
        try { selectCorner(current); }
        catch (error) { stop(error.message); }
      });
      if (!current.shortcut) { stop('F8 başka bir uygulama tarafından kullanılıyor.'); return false; }
      status = 'Tahtanın sol üst köşesine gel ve F8’e bas.';
      return true;
    } catch (error) {
      if (session === current) stop(error.message);
      return false;
    }
  }
  return { start, stop, state: () => ({ allowed: canUse(), active: Boolean(session), status }) };
}

module.exports = { createChessOverlay, arrowPage, createEngine };
