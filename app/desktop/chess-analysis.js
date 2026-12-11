'use strict';

const path = require('node:path');
const { PIECE_VALUE: VALUES, threatDetails } = require('./chess-insights.js');

const CENTER = ['d4', 'e4', 'd5', 'e5'];
const METHODS = ['quick', 'deep', 'tactics', 'position', 'assistant'];
const FEN = /^[prnbqkPRNBQK1-8/]+ [wb] (?:-|K?Q?k?q?) (?:-|[a-h][36]) \d{1,3} \d{1,4}$/;
const HOME_ROOK = { K: ['e1', 'h1'], Q: ['e1', 'a1'], k: ['e8', 'h8'], q: ['e8', 'a8'] };

function readPosition(Chess, fen) {
  try {
    const game = new Chess(fen);
    const turn = game.turn();
    const enemyKing = game.board().flat().find(piece => piece?.type === 'k' && piece.color !== turn);
    if (!enemyKing || game.isAttacked(enemyKing.square, turn)) return null;
    const rights = fen.split(' ')[2];
    for (const flag of rights === '-' ? [] : rights) {
      const [kingSquare, rookSquare] = HOME_ROOK[flag];
      const king = game.get(kingSquare), rook = game.get(rookSquare);
      const color = flag === flag.toUpperCase() ? 'w' : 'b';
      if (king?.type !== 'k' || rook?.type !== 'r' || king.color !== color || rook.color !== color) return null;
    }
    return game;
  } catch (_) { return null; }
}

function tacticalFacts(Chess, game) {
  const moves = game.moves({ verbose: true });
  const captures = moves.filter(move => move.captured)
    .sort((a, b) => VALUES[b.captured] - VALUES[a.captured]);
  return {
    legalMoves: moves.length,
    inCheck: game.isCheck(),
    mates: moves.filter(move => move.san.endsWith('#')).map(move => move.san),
    checks: moves.filter(move => move.san.endsWith('+')).map(move => move.san),
    captures: captures.slice(0, 8).map(move => move.san),
    captureCount: captures.length, threat: game.isGameOver() ? null : threatDetails(Chess, game.fen())
  };
}

function positionalFacts(game) {
  const pieces = game.board().flat().filter(Boolean);
  return Object.fromEntries(['w', 'b'].map(color => {
    const own = pieces.filter(piece => piece.color === color);
    const pawns = new Array(8).fill(0);
    for (const piece of own) if (piece.type === 'p') pawns[piece.square.charCodeAt(0) - 97]++;
    return [color, {
      material: own.reduce((sum, piece) => sum + (VALUES[piece.type] || 0), 0),
      center: CENTER.filter(square => game.isAttacked(square, color)),
      doubled: pawns.reduce((sum, n) => sum + Math.max(0, n - 1), 0),
      isolated: pawns.reduce((sum, n, i) => sum + (pawns[i - 1] || pawns[i + 1] ? 0 : n), 0),
      bishops: own.filter(piece => piece.type === 'b').length
    }];
  }));
}

function lineFor(Chess, fen, move, variation) {
  const game = new Chess(fen);
  const san = [];
  for (const uci of variation?.pv || [move]) {
    try { san.push(game.move(uci).san); } catch (_) { break; }
  }
  return { moves: san, depth: variation?.depth ?? null, score: variation?.score ?? null };
}

function stockfishLines(Chess, engineFactory, directory, fen, ms) {
  return new Promise((resolve) => {
    let engine, timer;
    const finish = lines => {
      clearTimeout(timer);
      engine?.close();
      resolve(lines);
    };
    engine = engineFactory(directory, (_best, analyzed, moves, scores) => {
      if (analyzed !== fen) return;
      finish(moves.map(move => lineFor(Chess, fen, move, scores?.get(move))).filter(line => line.moves.length));
    }, () => finish(null));
    timer = setTimeout(() => finish(null), 4500);
    engine.set(fen, 3, ms);
  });
}

function createPositionAnalysis({ directory, canUse, prepare, engineFactory,
  explain = () => ({ error: 'assistant-unavailable' }), loadChess = () =>
  require(path.join(directory, 'chess.js')).Chess }) {
  let busy = false;
  return async input => {
    if (!canUse()) return { error: 'access' };
    if (!input || !METHODS.includes(input.method) || !['tr', 'en'].includes(input.language) ||
        typeof input.fen !== 'string' || input.fen.length > 120 || !FEN.test(input.fen)) return { error: 'fen' };
    if (busy) return { error: 'busy' };
    busy = true;
    try {
      try { await prepare(directory); } catch (_) { return { error: 'setup' }; }
      if (!canUse()) return { error: 'access' };
      const Chess = loadChess();
      const game = readPosition(Chess, input.fen);
      if (!game) return { error: 'fen' };
      const { method, language } = input;
      const fen = game.fen();
      const result = { fen, method, turn: game.turn(), terminal: game.isCheckmate() ? 'mate'
        : game.isStalemate() ? 'stalemate' : game.isDraw() ? 'draw' : null };
      if (method === 'tactics' || method === 'assistant') result.tactics = tacticalFacts(Chess, game);
      if (method === 'position' || method === 'assistant') result.position = positionalFacts(game);
      if (method === 'quick' || method === 'deep' || method === 'assistant') {
        result.lines = result.terminal ? [] : await stockfishLines(Chess, engineFactory, directory, fen, method === 'deep' ? 2300 : 750);
        if (!result.lines?.length && !result.terminal) return { error: 'engine' };
      }
      if (method === 'assistant' && !result.terminal) {
        if (!canUse()) return { error: 'access' };
        const commentary = await explain(result, language);
        if (commentary.error) result.assistantError = commentary.error;
        else result.explanation = commentary.text;
      }
      return canUse() ? result : { error: 'access' };
    } catch (_) { return { error: 'analysis' }; }
    finally { busy = false; }
  };
}

module.exports = { createPositionAnalysis };
