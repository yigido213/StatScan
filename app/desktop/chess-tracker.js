'use strict';

const INITIAL = 'rnbqkbnrpppppppp' + '.'.repeat(32) + 'PPPPPPPPRNBQKBNR';
const N = 24;

function readSquares(image, rect, flipped) {
  const { width, height } = image.getSize();
  const bitmap = image.toBitmap();
  const cellX = rect.width / 8;
  const cellY = rect.height / 8;
  function pixel(x, y) {
    const i = (Math.round(y) * width + Math.round(x)) * 4;
    return [bitmap[i], bitmap[i + 1], bitmap[i + 2]];
  }
  if (rect.x < 0 || rect.y < 0 || rect.x + rect.width > width || rect.y + rect.height > height) return null;
  return Array.from({ length: 64 }, (_, i) => {
    const index = flipped ? 63 - i : i;
    const x = rect.x + index % 8 * cellX;
    const y = rect.y + Math.floor(index / 8) * cellY;
    // Stay clear of rank/file labels and the rounded corners of the board.
    const probes = [[.85, .12], [.12, .86], [.87, .87]].map(([a, b]) => pixel(x + a * cellX, y + b * cellY));
    const bg = probes[0].map((_channel, c) => probes.map((p) => p[c]).sort((a, b) => a - b)[1]);
    const mask = new Uint8Array(N * N);
    for (let j = 0; j < mask.length; j++) {
      const color = pixel(x + (.13 + .74 * (j % N + .5) / N) * cellX,
        y + (.10 + .80 * (Math.floor(j / N) + .5) / N) * cellY);
      mask[j] = Math.max(...color.map((channel, c) => Math.abs(channel - bg[c]))) > 30 ? 1 : 0;
    }
    return mask;
  });
}

function pieceList(game) {
  return game.board().flat().map((piece) => piece ? (piece.color === 'w' ? piece.type.toUpperCase() : piece.type) : '.');
}

function tracker(Chess, masks) {
  const game = new Chess();
  const templates = new Map([['.', [new Uint8Array(N * N)]]]);
  for (let i = 0; i < 64; i++) {
    const piece = INITIAL[i];
    const density = masks[i].reduce((count, bit) => count + bit, 0) / masks[i].length;
    if (piece === '.' ? density > .09 : density < .065 || density > .85) return null;
    if (piece !== '.') {
      if (!templates.has(piece)) templates.set(piece, []);
      templates.get(piece).push(masks[i]);
    }
  }
  function update(nextMasks) {
    const costs = nextMasks.map((mask) => new Map([...templates].map(([piece, examples]) => [piece, Math.min(...examples.map((example) => {
      let diff = 0;
      for (let j = 0; j < mask.length; j++) diff += mask[j] !== example[j];
      return diff / mask.length;
    }))])));
    const score = (board) => board.reduce((sum, piece, i) => sum + costs[i].get(piece), 0);
    const current = pieceList(game);
    const currentScore = score(current);
    if (current.every((piece, i) => costs[i].get(piece) < .14)) return { fen: game.fen(), turn: game.turn() };
    const candidates = (position) => position.moves({ verbose: true }).map((move) => {
      const trial = new Chess(move.after);
      return { move, trial, score: score(pieceList(trial)) };
    }).sort((a, b) => a.score - b.score);
    const single = candidates(game);
    function confident(best, runnerUp) {
      return best && currentScore - best.score > .18 && (!runnerUp || runnerUp.score - best.score > .10)
        && pieceList(best.trial).every((piece, i) => costs[i].get(piece) < .19);
    }
    if (confident(...single)) {
      game.move(single[0].move);
      return { fen: game.fen(), turn: game.turn() };
    }
    // A fast reply can land between two screen captures.
    const pairs = single.slice(0, 8).flatMap((first) => candidates(first.trial)
      .slice(0, 2).map((reply) => ({ ...reply, first: first.move }))).sort((a, b) => a.score - b.score);
    if (confident(...pairs)) {
      game.move(pairs[0].first);
      game.move(pairs[0].move);
      return { fen: game.fen(), turn: game.turn() };
    }
    return null;
  }
  return { update, position: () => ({ fen: game.fen(), turn: game.turn() }) };
}

module.exports = { readSquares, tracker };
