'use strict';

const { fork } = require('node:child_process');
const path = require('node:path');

const VALUE = { p: 100, n: 320, b: 335, r: 510, q: 950, k: 0 };
const MATE = 30000;
const TIMEOUT = Symbol('search deadline');
const squareName = square => 'abcdefgh'[square & 7] + (8 - (square >> 4));
const uci = move => squareName(move.from) + squareName(move.to) + (move.promotion || '');

function piecePosition(piece, file, rank) {
  const center = 7 - (Math.abs(file * 2 - 7) + Math.abs(rank * 2 - 7)) / 2;
  switch (piece) {
    case 'p': return rank * 7 + center * 3;
    case 'n': return center * 10 - 32;
    case 'b': return center * 5 + Math.min(rank, 3) * 4;
    case 'r': return center * 2 + (rank === 6 ? 18 : 0);
    case 'q': return center * 2 - Math.max(0, rank - 2) * 3;
    case 'k': return (rank === 0 && (file === 2 || file === 6) ? 28 : 0) - rank * 11 - center * 5;
  }
}

const SQUARE_BONUS = {};
for (const piece of Object.keys(VALUE)) {
  SQUARE_BONUS[piece] = Array.from({ length: 128 }, (_, square) => piecePosition(piece, square & 7, 7 - (square >> 4)));
}

function evaluate(game) {
  let score = 0;
  let phase = 0;
  const bishops = { w: 0, b: 0 };
  const kings = [];
  // The pinned chess.js version uses a 0x88 board. Using it here avoids allocating
  // SAN and board snapshots at each node. The tracker keeps using the public API.
  for (let row = 0; row < 8; row++) {
    for (let file = 0; file < 8; file++) {
      const square = (row << 4) + file;
      const piece = game._board[square];
      if (!piece) continue;
      const sign = piece.color === 'w' ? 1 : -1;
      const relative = sign === 1 ? square : square ^ 0x70;
      if (piece.type === 'k') {
        kings.push({ sign, relative });
        continue;
      }
      score += sign * (VALUE[piece.type] + SQUARE_BONUS[piece.type][relative]);
      if (piece.type !== 'p') phase += VALUE[piece.type];
      if (piece.type === 'b') bishops[piece.color]++;
    }
  }
  const opening = Math.min(phase / 5000, 1);
  for (const { sign, relative } of kings) {
    const center = 7 - (Math.abs((relative & 7) * 2 - 7) + Math.abs((relative >> 4) * 2 - 7)) / 2;
    score += sign * Math.round(opening * SQUARE_BONUS.k[relative] + (1 - opening) * center * 8);
  }
  score += 24 * (Number(bishops.w >= 2) - Number(bishops.b >= 2));
  return game.turn() === 'w' ? score : -score;
}

function priority(move) {
  const relative = move.color === 'w' ? move.to : move.to ^ 0x70;
  if (move.captured) return 1000 + 8 * VALUE[move.captured] - VALUE[move.piece] + (VALUE[move.promotion] || 0);
  return (VALUE[move.promotion] || 0) + SQUARE_BONUS[move.piece][relative];
}

function analyze(Chess, { fen, count, ms, skill, searchMoves }) {
  const game = new Chess(fen);
  const deadline = performance.now() + Math.min(ms, 2400);
  const allowed = new Set(searchMoves);
  let choices = game._moves().filter(move => !allowed.size || allowed.has(uci(move)));
  if (!choices.length || game.isGameOver()) return null;
  choices.sort((a, b) => priority(b) - priority(a));

  let nodes = 0;
  function search(depth, alpha, beta, ply, quietDepth, continuation) {
    if ((++nodes & 31) === 0 && performance.now() >= deadline) throw TIMEOUT;
    const check = game.isCheck();
    let moves = game._moves();
    if (!moves.length) return check ? ply - MATE : 0;
    if (game.isDrawByFiftyMoves() || game.isInsufficientMaterial()) return 0;

    if (depth === 0) {
      const stand = evaluate(game);
      if (quietDepth === 0) return check ? stand - 40 : stand;
      if (!check) {
        if (stand >= beta) return stand;
        alpha = Math.max(alpha, stand);
        moves = moves.filter(move => move.captured || move.promotion);
      }
    }
    moves.sort((a, b) => priority(b) - priority(a));
    for (const move of moves) {
      game._makeMove(move);
      const value = -search(Math.max(depth - 1, 0), -beta, -alpha, ply + 1, quietDepth - (depth === 0));
      game._undoMove();
      if (value > alpha && continuation) continuation.reply = uci(move);
      if (value >= beta) return value;
      alpha = Math.max(alpha, value);
    }
    return alpha;
  }

  // Stable variation keeps repeated scans of the same position consistent.
  function variation(move) {
    let hash = 0;
    for (const character of fen.split(' ')[0] + uci(move)) hash = Math.imul(hash, 31) + character.charCodeAt(0) | 0;
    return (((hash ^ (hash >>> 16)) >>> 0) % 101 - 50) * (0.34 + (20 - skill) * 0.12);
  }

  let completed = [];
  const noise = new Map(choices.map(move => [move, variation(move)]));
  try {
    for (let depth = 1; depth <= (skill < 8 ? 2 : 3); depth++) {
      const round = [];
      for (const move of choices) {
        if (completed.length && performance.now() >= deadline) throw TIMEOUT;
        const continuation = {};
        game._makeMove(move);
        const value = -search(depth - 1, -Infinity, Infinity, 1, depth === 1 ? 0 : 3, continuation);
        game._undoMove();
        round.push({ move: uci(move), reply: continuation.reply, depth, value, original: move,
          order: value + (Math.abs(value) >= MATE - 32 ? 0 : noise.get(move)) });
      }
      completed = round.sort((a, b) => b.order - a.order);
      if (completed[0].value === MATE - 1) break;
      choices = completed.map(entry => entry.original);
    }
  } catch (error) {
    if (error !== TIMEOUT) throw error;
  }
  if (!completed.length) return { moves: [uci(choices[0])], scores: [], search: { switches: 0, topGap: null } };
  const moves = completed.slice(0, count).map(entry => entry.move);
  const scores = completed.map(({ move, reply, depth, value }, index) => [move, {
    move, reply, depth, rank: index + 1,
    score: Math.abs(value) >= MATE - 32
      ? { type: 'mate', value: Math.sign(value) * Math.ceil((MATE - Math.abs(value)) / 2) }
      : { type: 'cp', value },
  }]);
  const [best, alternate] = completed;
  const topGap = alternate && Math.max(Math.abs(best.value), Math.abs(alternate.value)) < MATE - 32
    ? Math.abs(best.value - alternate.value) : null;
  return { moves, scores, search: { switches: 0, topGap } };
}

function createEngine(directory, onMove, onFailure, mode = 'local') {
  const engine = fork(__filename, [path.join(directory, 'chess.js'), mode], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    execArgv: [],
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  let requested;
  let active;
  let deadline;
  let closed = false;
  let ready = false;
  const startup = setTimeout(() => fail('startup'), 10000);

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(startup);
    clearTimeout(deadline);
    engine.kill();
  }
  function fail(reason) {
    if (closed) return;
    close();
    onFailure(reason);
  }
  function schedule() {
    if (closed || !ready || active || !requested) return;
    active = requested;
    deadline = setTimeout(() => fail('timeout'), active.ms + 3000);
    engine.send(active, error => { if (error) fail('process'); });
  }
  engine.on('error', () => fail('process'));
  engine.on('exit', () => fail(ready ? 'process' : 'startup'));
  engine.on('message', message => {
    if (closed) return;
    if (message.ready) {
      ready = true;
      clearTimeout(startup);
      schedule();
      return;
    }
    if (!active) return;
    clearTimeout(deadline);
    const job = active;
    active = null;
    if (requested === job) {
      requested = null;
      if (message.error) {
        fail('search');
        return;
      }
      const result = message.result;
      if (result?.moves.length) onMove(result.moves[0], job.fen, result.moves, new Map(result.scores), result.search);
    }
    schedule();
  });
  return { close, set(fen, count = 1, ms = 2000, skill = 20, searchMoves = []) {
    requested = fen ? { fen, count, ms, skill, searchMoves } : null;
    schedule();
  } };
}

if (require.main === module && process.send) {
  const [, , rules, mode] = process.argv;
  const { Chess } = require(rules);
  const search = mode === 'expert' ? require('./chess-expert-engine.js').analyzeExpert : analyze;
  process.on('message', job => {
    try {
      process.send({ result: search(Chess, job) });
    } catch {
      process.send({ error: true });
    }
  });
  process.on('disconnect', () => process.exit());
  process.send({ ready: true });
}

module.exports = { createEngine };
