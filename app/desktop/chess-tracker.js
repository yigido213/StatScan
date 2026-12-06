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
  const bitmap = image.toBitmap();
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
    for (let j = 0; j < mask.length; j++) {
      const a = .13 + .74 * (j % N + .5) / N;
      const b = .10 + .80 * (Math.floor(j / N) + .5) / N;
      if (covered(a, b)) { mask[j] = 2; continue; }
      const c = (Math.floor(y + b * cellY) * width + Math.floor(x + a * cellX)) * 4;
      mask[j] = Math.max(Math.abs(bitmap[c] - bg[0]), Math.abs(bitmap[c + 1] - bg[1]), Math.abs(bitmap[c + 2] - bg[2])) > 30 ? 1 : 0;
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

function tracker(Chess, masks) {
  const game = new Chess();
  const density = masks.map((mask) => mask.reduce((count, bit) => count + bit, 0) / mask.length);
  if (density.some((value) => value > .85)) return null;
  const occupied = density.map((value, i) => value >= (INITIAL[i] === '.' ? .10 : .065));
  const templates = new Map([['.', [new Uint8Array(N * N)]]]);
  for (let i = 0; i < 64; i++) {
    const piece = INITIAL[i];
    if (piece !== '.' && occupied[i]) {
      if (!templates.has(piece)) templates.set(piece, []);
      templates.get(piece).push(masks[i]);
    }
  }
  if (templates.size !== 13) return null;
  const cost = (mask, piece) => Math.min(...templates.get(piece).map((example) => distance(mask, example)));
  const compare = (nextMasks) => nextMasks.map((mask) => new Map([...templates.keys()].map((piece) => [piece, cost(mask, piece)])));
  const mismatch = (board) => board.reduce((count, piece, i) => count + ((piece !== '.') !== occupied[i]), 0);
  if (mismatch(INITIAL.split(''))) {
    // Recover a short opening only when the image matches a legal position.
    const costs = compare(masks);
    const matches = new Map();
    function search(fen, moves, remaining) {
      const board = fenBoard(fen);
      const difference = mismatch(board);
      if (difference > remaining * 2) return;
      if (difference === 0 && board.every((piece, i) => costs[i].get(piece) < .19)) {
        matches.set(positionKey(fen), moves);
      }
      if (!remaining || matches.size > 1) return;
      for (const move of new Chess(fen).moves({ verbose: true })) {
        search(move.after, [...moves, move], remaining - 1);
        if (matches.size > 1) break;
      }
    }
    search(game.fen(), [], 4);
    if (matches.size !== 1) return null;
    for (const move of matches.values().next().value) game.move(move);
  }
  let lastRejected;
  function update(nextMasks, recover = false) {
    const current = pieceList(game);
    if (current.every((piece, i) => cost(nextMasks[i], piece) < .14)) {
      lastRejected = null;
      return { fen: game.fen(), turn: game.turn() };
    }
    if (recover && lastRejected && nextMasks.every((mask, i) => mask.every((value, j) => value === lastRejected[i][j]))) return null;
    const costs = compare(nextMasks);
    const score = (board) => board.reduce((sum, piece, i) => sum + costs[i].get(piece), 0);
    const currentScore = score(current);
    const candidates = (position) => position.moves({ verbose: true }).map((move) => {
      const board = fenBoard(move.after);
      return { move, board, score: score(board) };
    }).sort((a, b) => a.score - b.score);
    const single = candidates(game);
    function accept(line) {
      for (const move of line) game.move(move);
      lastRejected = null;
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
    if (confident(...single)) {
      return accept([single[0].move]);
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
    if (confident(...pairs)) {
      return accept([pairs[0].first, pairs[0].move]);
    }
    if (recover) {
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
      const [best, runnerUp] = [...matches.values()].sort((a, b) => a.score - b.score);
      if (confident(best, runnerUp)) return accept(best.line);
    }
    return null;
  }
  return { update, ply: () => game.history().length, position: () => ({ fen: game.fen(), turn: game.turn() }) };
}

module.exports = { alignBoard, readSquares, tracker };
