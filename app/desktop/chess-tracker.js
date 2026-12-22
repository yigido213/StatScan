'use strict';

const INITIAL = 'rnbqkbnrpppppppp' + '.'.repeat(32) + 'PPPPPPPPRNBQKBNR';
const N = 24;

function fenBoard(fen) {
  return fen.split(' ', 1)[0].replace(/\//g, '').replace(/[1-8]/g, (n) => '.'.repeat(Number(n))).split('');
}

const squareIndex = (square) => (8 - Number(square[1])) * 8 + square.charCodeAt(0) - 97;
const positionKey = (fen) => fen.split(' ').slice(0, 4).join(' ');

function alignBoard(image, rect) {
  const { width, height } = image.getSize();
  const bitmap = image.toBitmap();
  function fit(start, length, crossStart, crossLength, limit, vertical) {
    const pitch = length / 8;
    const range = Math.min(22, Math.round(pitch * .50));
    const line = new Map();
    function edge(at) {
      at = Math.round(at);
      if (line.has(at)) return line.get(at);
      if (at < 2 || at + 1 >= limit) return 0;
      let total = 0;
      for (let i = 0; i < 8; i++) {
        for (const fraction of [.16, .85]) {
          const cross = Math.floor(crossStart + (i + fraction) * crossLength / 8);
          if (cross < 0 || cross >= (vertical ? height : width)) continue;
          const before = (vertical ? cross * width + at - 2 : (at - 2) * width + cross) * 4;
          const after = before + (vertical ? 3 : 3 * width) * 4;
          const contrast = Math.max(Math.abs(bitmap[before] - bitmap[after]),
            Math.abs(bitmap[before + 1] - bitmap[after + 1]), Math.abs(bitmap[before + 2] - bitmap[after + 2]));
          total += Math.min(contrast, 110);
        }
      }
      line.set(at, total / 16);
      return total / 16;
    }
    let best = { start, length, strength: 0, rank: 0 };
    for (let a = -range; a <= range; a++) {
      for (let b = -range; b <= range; b++) {
        const left = start + a;
        const span = length + b - a;
        if (left < 0 || left + span > limit || span < length * .89 || span > length * 1.11) continue;
        let strength = 0;
        let supported = 0;
        for (let k = 1; k < 8; k++) {
          const value = edge(left + k * span / 8);
          strength += value;
          supported += value >= 28;
        }
        if (supported < 5) continue;
        const rank = strength - .35 * (Math.abs(a) + Math.abs(b));
        if (rank > best.rank) best = { start: left, length: span, strength, rank };
      }
    }
    return best;
  }
  const x = fit(rect.x, rect.width, rect.y, rect.height, width, true);
  const y = fit(rect.y, rect.height, x.start, x.length, height, false);
  if (Math.min(x.strength, y.strength) < 225 || Math.abs(x.length / y.length - 1) > .07) return rect;
  return { x: x.start, y: y.start, width: x.length, height: y.length };
}

function readSquares(image, rect, flipped, obscured = () => false) {
  const { width, height } = image.getSize();
  return readSquaresFromPixels(image.toBitmap(), width, height, rect, flipped, obscured);
}

/* Ham piksel tamponundan (NativeImage.toBitmap() ya da canvas ImageData.data) kare maskelerini okur.
   Kanallar arası fark kullanıldığı için RGBA/BGRA sırası sonucu değiştirmez. Canlı yakalama penceresi de bunu kullanır. */
function readSquaresFromPixels(bitmap, width, height, rect, flipped, obscured = () => false) {
  const cellX = rect.width / 8;
  const cellY = rect.height / 8;
  function pixel(x, y) {
    const i = (Math.floor(y) * width + Math.floor(x)) * 4;
    return [bitmap[i], bitmap[i + 1], bitmap[i + 2]];
  }
  if (rect.x < 0 || rect.y < 0 || rect.x + rect.width > width || rect.y + rect.height > height) return null;
  return Array.from({ length: 64 }, (_, i) => {
    const index = flipped ? 63 - i : i;
    const x = rect.x + index % 8 * cellX;
    const y = rect.y + Math.floor(index / 8) * cellY;
    // Stay clear of rank/file labels and the rounded corners of the board.
    const covered = (a, b) => obscured(index % 8 + a, Math.floor(index / 8) + b);
    const probes = [[.85, .12], [.12, .86], [.87, .87], [.86, .30], [.30, .86]]
      .filter(([a, b]) => !covered(a, b)).slice(0, 3).map(([a, b]) => pixel(x + a * cellX, y + b * cellY));
    if (!probes.length) return new Uint8Array(N * N).fill(2);
    while (probes.length < 3) probes.push(probes[0]);
    const bg = probes[0].map((_channel, c) => probes.map((p) => p[c]).sort((a, b) => a - b)[1]);
    const mask = new Uint8Array(N * N);
    mask.background = bg;
    const shades = new Uint16Array(16);
    let foreground = 0;
    for (let j = 0; j < mask.length; j++) {
      const a = .13 + .74 * (j % N + .5) / N;
      const b = .10 + .80 * (Math.floor(j / N) + .5) / N;
      if (covered(a, b)) { mask[j] = 2; continue; }
      const c = (Math.floor(y + b * cellY) * width + Math.floor(x + a * cellX)) * 4;
      mask[j] = Math.max(Math.abs(bitmap[c] - bg[0]), Math.abs(bitmap[c + 1] - bg[1]), Math.abs(bitmap[c + 2] - bg[2])) > 30 ? 1 : 0;
      if (mask[j]) {
        shades[(bitmap[c] + 2 * bitmap[c + 1] + bitmap[c + 2]) >> 6]++;
        foreground++;
      }
    }
    if (foreground > 60) {
      let seen = 0;
      mask.shade = shades.findIndex((count) => (seen += count) >= foreground * .75);
    }
    return mask;
  });
}

function pieceList(game) {
  return game.board().flat().map((piece) => piece ? (piece.color === 'w' ? piece.type.toUpperCase() : piece.type) : '.');
}

function distance(mask, example) {
  let diff = 0;
  let seen = 0;
  for (let j = 0; j < mask.length; j++) {
    if (mask[j] === 2) continue;
    seen++;
    diff += mask[j] !== example[j];
  }
  return seen ? diff / seen : 1;
}

function shapeProfile(mask) {
  const profile = Array(24).fill(0);
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] !== 1) continue;
    const x = i % N;
    const y = Math.floor(i / N);
    profile[Math.floor(y / 3)]++;
    profile[8 + Math.floor(x / 3)]++;
    profile[16 + 2 * Math.floor(y / 6) + Number(x >= N / 2)]++;
  }
  return profile;
}

function lastMoveSquares(masks) {
  const changed = [];
  for (let parity = 0; parity < 2; parity++) {
    const squares = masks.map((mask, i) => ({ i, color: mask.background }))
      .filter(({ i, color }) => color && (i % 8 + Math.floor(i / 8)) % 2 === parity);
    if (squares.length < 28) return [];
    const base = [0, 1, 2].map((c) => squares.map(({ color }) => color[c]).sort((a, b) => a - b)[16]);
    for (const { i, color } of squares) {
      if (Math.max(...color.map((value, c) => Math.abs(value - base[c]))) > 35) changed.push(i);
    }
  }
  return changed.length === 2 ? changed : [];
}

function promotionMenuVisible(masks, square) {
  const target = squareIndex(square);
  const step = square[1] === '8' ? 8 : -8;
  const column = [1, 2, 3].map((offset) => masks[target + offset * step]);
  const background = column[0]?.background;
  if (!background) return false;
  return column.every((mask) => {
    const color = mask?.background;
    if (!color || color.some((value, i) => Math.abs(value - background[i]) > 16)) return false;
    return mask.reduce((count, pixel) => count + (pixel === 1), 0) >= mask.length * .12;
  });
}

function tracker(Chess, masks, direct = false) {
  let game = new Chess();
  const density = masks.map((mask) => mask.reduce((count, bit) => count + bit, 0) / mask.length);
  if (density.some((value) => value > .85)) return null;
  const occupied = density.map((value, i) => value >= (INITIAL[i] === '.' ? .10 : .065));
  const templates = new Map([['.', [new Uint8Array(N * N)]]]);
  const sample = direct ? require('./chess-piece-profiles.js').classify : null;
  const identified = sample && masks.map((mask, i) => sample(shapeProfile(mask), mask.shade, density[i]));
  for (let i = 0; i < 64; i++) {
    const piece = identified ? identified[i] : INITIAL[i];
    if (piece !== '.' && occupied[i]) {
      if (!templates.has(piece)) templates.set(piece, []);
      templates.get(piece).push(masks[i]);
    }
  }
  if (!direct && templates.size !== 13) return null;
  const recognized = new WeakMap();
  function examplesFor(piece) {
    return templates.get(piece) || templates.get(piece === piece.toUpperCase() ? piece.toLowerCase() : piece.toUpperCase()) || [];
  }
  const cost = (mask, piece) => {
    if (sample && !templates.has(piece)) {
      if (!recognized.has(mask)) {
        const density = mask.reduce((count, pixel) => count + (pixel === 1), 0) / mask.length;
        recognized.set(mask, sample(shapeProfile(mask), mask.shade, density));
      }
      if (recognized.get(mask) === piece) return .08;
    }
    return Math.min(1, ...examplesFor(piece).map((example) => {
    const shape = distance(mask, example);
    return mask.shade === undefined || example.shade === undefined ? shape
      : shape + Math.max(0, Math.abs(mask.shade - example.shade) - 2) * .04;
    }));
  };
  const compare = (nextMasks) => nextMasks.map((mask) => new Map([...'PNBRQKpnbrqk.'].map((piece) => [piece, cost(mask, piece)])));
  function visibleTurn(nextMasks) {
    const squares = lastMoveSquares(nextMasks);
    if (squares.length !== 2) return null;
    const [empty, filled] = squares.map((i) => nextMasks[i]).sort((a, b) => cost(a, '.') - cost(b, '.'));
    if (cost(empty, '.') > .10 || cost(filled, '.') < .19) return null;
    const white = Math.min(...[...'PNBRQK'].map((piece) => cost(filled, piece)));
    const black = Math.min(...[...'pnbrqk'].map((piece) => cost(filled, piece)));
    if (Math.min(white, black) > .20 || Math.abs(white - black) < .065) return null;
    return white < black ? 'b' : 'w';
  }
  const mismatch = (board) => board.reduce((count, piece, i) => count + ((piece !== '.') !== occupied[i]), 0);
  if (!direct && mismatch(INITIAL.split(''))) {
    // Recover a short opening only when the image matches a legal position.
    const costs = compare(masks);
    const matches = new Map();
    const highlightedMatches = new Map();
    const highlighted = lastMoveSquares(masks);
    function search(fen, moves, remaining) {
      const board = fenBoard(fen);
      const difference = mismatch(board);
      if (difference > remaining * 2) return;
      if (difference === 0 && board.every((piece, i) => costs[i].get(piece) < .19)) {
        const key = positionKey(fen);
        if (!matches.has(key) || moves.length < matches.get(key).length) matches.set(key, moves);
        const last = moves.at(-1);
        if (last && highlighted.includes(squareIndex(last.from)) && highlighted.includes(squareIndex(last.to))) {
          if (!highlightedMatches.has(key) || moves.length < highlightedMatches.get(key).length) highlightedMatches.set(key, moves);
        }
      }
      if (!remaining || highlightedMatches.size > 1 || (!highlighted.length && matches.size > 1)) return;
      for (const move of new Chess(fen).moves({ verbose: true })) {
        search(move.after, [...moves, move], remaining - 1);
        if (highlightedMatches.size > 1 || (!highlighted.length && matches.size > 1)) break;
      }
    }
    search(game.fen(), [], 4);
    const resolved = highlightedMatches.size ? highlightedMatches : matches;
    if (resolved.size !== 1) return null;
    for (const move of resolved.values().next().value) game.move(move);
  }
  let lastRejected;
  let recoveryFen;
  function resync(nextMasks, costs, identified) {
    const squares = lastMoveSquares(nextMasks);
    if (squares.length !== 2) return null;
    const board = identified || costs.map((row) => {
      const [[piece, error], [, alternative]] = [...row].sort((a, b) => a[1] - b[1]);
      return error < .20 && alternative - error >= .034 ? piece : '?';
    });
    if (board.includes('?') || squares.filter((i) => board[i] === '.').length !== 1) return null;
    const from = squares.find((i) => board[i] === '.');
    const to = squares.find((i) => board[i] !== '.');
    const moved = board[to];
    const turn = moved === moved.toUpperCase() ? 'b' : 'w';
    const placement = Array.from({ length: 8 }, (_, rank) => board.slice(rank * 8, rank * 8 + 8)
      .join('').replace(/\.+/g, (run) => String(run.length))).join('/');
    const old = game.fen().split(' ');
    // Preserve special move rights only when they can be recovered from the image or history.
    const doublePawn = moved.toLowerCase() === 'p' && from % 8 === to % 8 && Math.abs(from - to) === 16
      && Math.floor(from / 8) === (turn === 'b' ? 6 : 1);
    const middle = (from + to) / 2;
    const enPassant = doublePawn ? String.fromCharCode(97 + middle % 8) + (8 - Math.floor(middle / 8)) : '-';
    try {
      const recovered = new Chess(`${placement} ${turn} - ${enPassant} 0 ${old[5]}`);
      if (new Chess(`${placement} ${turn === 'w' ? 'b' : 'w'} - - 0 1`).isCheck()) return null;
      for (const [color, pawn] of [['w', 'P'], ['b', 'p']]) {
        if (board.filter((piece) => piece === pawn).length > 8 ||
          recovered.board().flat().filter((piece) => piece?.color === color).length > 16) return null;
      }
      return recovered;
    } catch { return null; }
  }
  if (direct) {
    game = resync(masks, null, identified);
    if (!game) return null;
  }
  function update(nextMasks, recover = false, observedTurn = visibleTurn(nextMasks)) {
    const current = pieceList(game);
    if ((!observedTurn || observedTurn === game.turn()) && current.every((piece, i) => cost(nextMasks[i], piece) < .14)) {
      lastRejected = null;
      recoveryFen = null;
      return { fen: game.fen(), turn: game.turn() };
    }
    const repeated = recover && lastRejected && nextMasks.every((mask, i) => mask.every((value, j) => value === lastRejected[i][j]));
    const costs = compare(nextMasks);
    const score = (board) => board.reduce((sum, piece, i) => sum + costs[i].get(piece), 0);
    const currentScore = score(current);
    const candidates = (position) => position.moves({ verbose: true }).map((move) => {
      const board = fenBoard(move.after);
      return { move, board, score: score(board) };
    }).sort((a, b) => a.score - b.score);
    const single = candidates(game);
    const eligible = (entries) => observedTurn ? entries.filter(({ move }) => move.after.split(' ')[1] === observedTurn) : entries;
    function accept(line) {
      for (const move of line) game.move(move);
      lastRejected = null;
      recoveryFen = null;
      return { fen: game.fen(), turn: game.turn() };
    }
    function confident(best, runnerUp) {
      return best && currentScore - best.score > .18 && (!runnerUp || runnerUp.score - best.score > .10)
        && best.board.every((piece, i) => {
          const error = costs[i].get(piece);
          if (piece !== current[i]) return error < .23;
          if (error < .19) return true;
          return error < .30 && (piece === '.' || costs[i].get('.') > .10);
        })
        && best.board.filter((piece, i) => costs[i].get(piece) >= .19).length <= 2;
    }
    const [singleBest, singleRunnerUp] = eligible(single);
    if (confident(singleBest, singleRunnerUp)) {
      return accept([singleBest.move]);
    }
    // A fast reply can land between two screen captures.
    const seen = new Set();
    const pairs = single.filter(({ move }) => {
      const from = squareIndex(move.from);
      const to = squareIndex(move.to);
      return costs[from].get(current[from]) >= .14 || costs[to].get(current[to]) >= .14;
    }).flatMap((first) => candidates(new Chess(first.move.after))
      .slice(0, 2).map((reply) => ({ ...reply, first: first.move }))).sort((a, b) => a.score - b.score)
      .filter(({ move }) => {
        const key = positionKey(move.after);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    const [pairBest, pairRunnerUp] = eligible(pairs);
    if (confident(pairBest, pairRunnerUp)) {
      return accept([pairBest.first, pairBest.move]);
    }
    if (recover && !repeated) {
      lastRejected = nextMasks;
      // An animation or a window covering the board can hide several moves.
      // Keep only the closest legal positions at each depth and require a clear match.
      let frontier = single.map((entry) => ({ ...entry, line: [entry.move] }));
      const matches = new Map();
      for (let depth = 2; depth <= 4 && frontier.length; depth++) {
        const unique = new Map();
        for (const entry of frontier.slice(0, 12)) {
          for (const next of candidates(new Chess(entry.move.after))) {
            const key = positionKey(next.move.after);
            if (!unique.has(key)) unique.set(key, { ...next, line: [...entry.line, next.move] });
          }
        }
        frontier = [...unique.values()].sort((a, b) => a.score - b.score);
        for (const entry of frontier.slice(0, 4)) {
          const key = positionKey(entry.move.after);
          if (!matches.has(key)) matches.set(key, entry);
        }
      }
      const [best, runnerUp] = eligible([...matches.values()].sort((a, b) => a.score - b.score));
      if (confident(best, runnerUp)) return accept(best.line);
    }
    if (recover) {
      const recovered = resync(nextMasks, costs);
      const fen = recovered && positionKey(recovered.fen());
      if (fen && (fen === recoveryFen || fen === positionKey(game.fen()))) {
        if (fen === positionKey(game.fen())) return accept([]);
        game = recovered;
        recoveryFen = null;
        return accept([]);
      }
      recoveryFen = fen;
    }
    return null;
  }
  function promotionComplete(nextMasks, move) {
    const source = nextMasks[squareIndex(move.slice(0, 2))];
    const target = nextMasks[squareIndex(move.slice(2, 4))];
    if (cost(source, '.') >= .11 || cost(target, '.') <= .20) return false;
    const pieces = game.turn() === 'w' ? 'QRBN' : 'qrbn';
    return [...pieces].some((piece) => cost(target, piece) < .20);
  }
  return { update, visibleTurn, promotionComplete, ply: () => {
    const [, turn, , , , fullMove] = game.fen().split(' ');
    return 2 * (Number(fullMove) - 1) + (turn === 'b' ? 1 : 0);
  }, position: () => ({ fen: game.fen(), turn: game.turn() }) };
}

module.exports = { alignBoard, promotionMenuVisible, readSquares, readSquaresFromPixels, shapeProfile, tracker };
