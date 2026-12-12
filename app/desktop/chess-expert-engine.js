'use strict';

const MATE = 30000;
const MATE_BOUND = MATE - 128;
const MAX_PLY = 40;
const TIMEOUT = Symbol('search deadline');
const MG = { p: 100, n: 325, b: 345, r: 510, q: 980, k: 0 };
const EG = { p: 120, n: 305, b: 335, r: 535, q: 975, k: 0 };
const PHASE = { p: 0, n: 1, b: 1, r: 2, q: 4, k: 0 };
const PROMOTION = { n: 1, b: 2, r: 3, q: 4 };
const PASSED = [0, 0, 9, 19, 38, 66, 110, 0];
const moveKey = move => (move.from << 10) | (move.to << 3) | (PROMOTION[move.promotion] ?? 0);
const squareName = square => 'abcdefgh'[square & 7] + (8 - (square >> 4));
const uci = move => squareName(move.from) + squareName(move.to) + (move.promotion || '');
const tactical = move => Boolean(move.captured || move.promotion);

function bonuses(piece, file, rank) {
  const fileCenter = 7 - Math.abs(file * 2 - 7);
  const center = (fileCenter + 7 - Math.abs(rank * 2 - 7)) / 2;
  switch (piece) {
    case 'p': return [rank * 4 + fileCenter * 2 + (rank === 3 && fileCenter === 6 ? 14 : 0), rank * 7 + fileCenter];
    case 'n': return [center * 11 - 42 - (rank === 0 ? 12 : 0), center * 7 - 22];
    case 'b': return [center * 5 + (rank > 0 ? 12 : 0), center * 5];
    case 'r': return [fileCenter + (rank === 6 ? 20 : 0), center * 3 + (rank === 6 ? 12 : 0)];
    case 'q': return [center * 3 - Math.max(0, rank - 2) * 8, center * 5];
    case 'k': return [-(rank * 15 + fileCenter * 4) + (rank === 0 && (file === 6 || file === 2) ? 30 : 0), center * 13];
  }
}

const TABLE = Object.fromEntries(Object.keys(MG).map(piece => [piece,
  Array.from({ length: 128 }, (_, square) => {
    const [middle, end] = bonuses(piece, square & 7, 7 - (square >> 4));
    return [MG[piece] + middle, EG[piece] + end];
  })]));

function evaluator(game) {
  const counts = [new Int8Array(10), new Int8Array(10)];
  const back = [new Int8Array(10), new Int8Array(10)];
  const pawns = [[], []];
  const rooks = [[], []];
  return function evaluate() {
    let middle = 0;
    let end = 0;
    let phase = 0;
    let whiteBishops = 0;
    let blackBishops = 0;
    for (let index = 0; index < 2; index++) {
      counts[index].fill(0);
      back[index].fill(8);
      pawns[index].length = rooks[index].length = 0;
    }
    // chess.js 1.4.0 uses 0x88 squares. Direct board reads keep leaf evaluation cheap.
    for (let row = 0; row < 128; row += 16) {
      for (let file = 0; file < 8; file++) {
        const square = row + file;
        const piece = game._board[square];
        if (!piece) continue;
        const index = piece.color === 'w' ? 0 : 1;
        const relative = index ? square ^ 0x70 : square;
        const sign = index ? -1 : 1;
        const term = TABLE[piece.type][relative];
        middle += sign * term[0];
        end += sign * term[1];
        phase += PHASE[piece.type];
        if (piece.type === 'p') {
          const rank = 7 - (relative >> 4);
          pawns[index].push(relative);
          counts[index][file + 1]++;
          back[index][file + 1] = Math.min(back[index][file + 1], rank);
        } else if (piece.type === 'b') {
          if (index) blackBishops++;
          else whiteBishops++;
        } else if (piece.type === 'r') {
          rooks[index].push(file + 1);
        }
      }
    }
    if (phase <= 1 && !pawns[0].length && !pawns[1].length) return 0;

    const pair = Number(whiteBishops >= 2) - Number(blackBishops >= 2);
    middle += pair * 31;
    end += pair * 48;
    for (let index = 0; index < 2; index++) {
      const sign = index ? -1 : 1;
      const friendly = counts[index];
      const opposing = counts[1 - index];
      const enemyPawns = back[1 - index];
      for (const square of pawns[index]) {
        const file = (square & 7) + 1;
        const rank = 7 - (square >> 4);
        if (!friendly[file - 1] && !friendly[file + 1]) {
          middle -= sign * 15;
          end -= sign * 11;
        }
        if (friendly[file] > 1) {
          middle -= sign * 7;
          end -= sign * 13;
        }
        if (back[index][file] === rank && Math.min(enemyPawns[file - 1], enemyPawns[file], enemyPawns[file + 1]) > 6 - rank) {
          middle += sign * (PASSED[rank] >> 1);
          end += sign * PASSED[rank];
        }
      }
      for (const file of rooks[index]) {
        if (!friendly[file]) middle += sign * (opposing[file] ? 11 : 23);
      }
      const king = game._kings[index ? 'b' : 'w'];
      const file = (king & 7) + 1;
      const rank = index ? king >> 4 : 7 - (king >> 4);
      for (let flank = file - 1; flank <= file + 1; flank++) {
        if (flank === 0 || flank === 9) continue;
        const front = back[index][flank];
        middle += sign * (front === rank + 1 ? 13 : front === rank + 2 ? 7 : -9);
      }
    }
    const opening = Math.min(phase, 24);
    const result = Math.trunc((middle * opening + end * (24 - opening)) / 24);
    return (game.turn() === 'w' ? result : -result) + 9;
  };
}

function analyzeExpert(Chess, { fen, count, ms, searchMoves }) {
  const game = new Chess(fen);
  if (game.isGameOver()) return null;
  const permitted = new Set(searchMoves);
  let roots = game._moves().filter(move => !permitted.size || permitted.has(uci(move)));
  if (!roots.length) return null;

  const endTime = performance.now() + Math.max(20, Math.min(ms, 3000));
  const evaluate = evaluator(game);
  const table = new Map();
  const line = new Set();
  const killers = Array.from({ length: MAX_PLY }, () => [0, 0]);
  const history = [new Int32Array(16384), new Int32Array(16384)];
  let nodes = 0;
  let switches = 0;

  function rankMove(move, hint, ply, quiet) {
    const key = moveKey(move);
    if (key === hint) return 1_000_000;
    if (tactical(move)) return 80_000 + 12 * (MG[move.captured] || 0) + (MG[move.promotion] || 0) - MG[move.piece];
    if (key === killers[ply][0]) return 65_000;
    if (key === killers[ply][1]) return 60_000;
    return quiet[(move.from << 7) | move.to];
  }

  function toTable(score, ply) {
    return score > MATE_BOUND ? score + ply : score < -MATE_BOUND ? score - ply : score;
  }

  function fromTable(score, ply) {
    return score > MATE_BOUND ? score - ply : score < -MATE_BOUND ? score + ply : score;
  }

  function search(depth, alpha, beta, ply, quietDepth, checkExtensions) {
    if ((++nodes & 63) === 0 && performance.now() >= endTime) throw TIMEOUT;
    const check = game.isCheck();
    if (ply >= MAX_PLY - 1) return evaluate();
    const color = game.turn();
    const hash = game._hash;
    if (game._halfMoves >= 100 && (!check || game._moves().length)) return 0;
    if (line.has(hash)) return 0;
    const cached = game._halfMoves < 80 ? table.get(hash) : undefined;
    const full = depth > 0;
    if (full && check && checkExtensions > 0) {
      depth++;
      checkExtensions--;
    }
    if (full && cached?.depth >= depth) {
      const value = fromTable(cached.score, ply);
      if (cached.bound === 'exact' || (cached.bound === 'lower' && value >= beta) ||
          (cached.bound === 'upper' && value <= alpha)) return value;
    }

    const before = alpha;
    let best = -Infinity;
    let bestKey = 0;
    let bestMove;
    if (!full && check && quietDepth === 0) {
      return game._moves().length ? evaluate() - 35 : -MATE + ply;
    }
    if (!full && !check) {
      best = evaluate();
      if (quietDepth === 0 || best >= beta) return best;
      alpha = Math.max(alpha, best);
    }
    const pseudo = game._moves({ legal: false });
    const choices = !full && !check ? pseudo.filter(tactical) : pseudo;
    const quiet = history[color === 'w' ? 0 : 1];
    const moves = choices.map(move => [move, rankMove(move, cached?.key, ply, quiet)]).sort((a, b) => b[1] - a[1]);
    let legal = 0;
    line.add(hash);
    for (const [move] of moves) {
      game._makeMove(move);
      if (game._isKingAttacked(color)) {
        game._undoMove();
        continue;
      }
      legal++;
      let value;
      const childDepth = full ? depth - 1 : 0;
      const childQuiet = full ? quietDepth : Math.max(0, quietDepth - 1);
      if (!full || legal === 1) {
        value = -search(childDepth, -beta, -alpha, ply + 1, childQuiet, checkExtensions);
      } else {
        const givesCheck = !tactical(move) && game.isCheck();
        const reduction = depth >= 3 && legal >= 5 && !check && !givesCheck && !tactical(move) ? 1 : 0;
        value = -search(childDepth - reduction, -alpha - 1, -alpha, ply + 1, childQuiet, checkExtensions);
        if (value > alpha && reduction) value = -search(childDepth, -alpha - 1, -alpha, ply + 1, childQuiet, checkExtensions);
        if (value > alpha && value < beta) value = -search(childDepth, -beta, -alpha, ply + 1, childQuiet, checkExtensions);
      }
      game._undoMove();
      if (value > best) {
        best = value;
        bestKey = moveKey(move);
        bestMove = move;
      }
      alpha = Math.max(alpha, value);
      if (alpha >= beta) {
        if (full && !tactical(move)) {
          if (killers[ply][0] !== bestKey) {
            killers[ply][1] = killers[ply][0];
            killers[ply][0] = bestKey;
          }
          const index = (move.from << 7) | move.to;
          quiet[index] = Math.min(49_000, quiet[index] + depth * depth);
        }
        break;
      }
    }
    line.delete(hash);
    if (!legal && (full || check)) return check ? -MATE + ply : 0;
    if (!legal && !pseudo.some(move => {
      if (tactical(move)) return false;
      game._makeMove(move);
      const lawful = !game._isKingAttacked(color);
      game._undoMove();
      return lawful;
    })) return 0;
    if (full && (cached?.depth ?? 0) <= depth && table.size < 100_000 && game._halfMoves < 80) {
      table.set(hash, { depth, key: bestKey, move: bestMove, score: toTable(best, ply),
        bound: best >= beta ? 'lower' : best > before ? 'exact' : 'upper' });
    }
    return best;
  }

  let complete = [];
  let depthReached = 0;
  const rootHash = game._hash;
  line.add(rootHash);
  try {
    for (let depth = 1; depth <= 14; depth++) {
      const round = [];
      let rootAlpha = -Infinity;
      for (const move of roots) {
        if (performance.now() >= endTime) throw TIMEOUT;
        game._makeMove(move);
        let score;
        if (count === 1 && round.length) {
          score = -search(depth - 1, -rootAlpha - 1, -rootAlpha, 1, 6, 2);
          if (score > rootAlpha) score = -search(depth - 1, -Infinity, -rootAlpha, 1, 6, 2);
        } else {
          score = -search(depth - 1, -Infinity, Infinity, 1, 6, 2);
        }
        const reply = table.get(game._hash)?.move;
        game._undoMove();
        rootAlpha = Math.max(rootAlpha, score);
        round.push({ move, score, reply });
      }
      round.sort((a, b) => b.score - a.score);
      if (complete.length && moveKey(complete[0].move) !== moveKey(round[0].move)) switches++;
      complete = round;
      depthReached = depth;
      roots = round.map(entry => entry.move);
      if (round[0].score >= MATE_BOUND) break;
    }
  } catch (error) {
    if (error !== TIMEOUT) throw error;
  }

  if (!complete.length) return { moves: roots.slice(0, count).map(uci), scores: [], search: { switches, topGap: null } };
  const selected = complete.slice(0, count);
  const scores = selected.map(({ move, score, reply }, index) => [uci(move), {
    move: uci(move), reply: reply && uci(reply), depth: depthReached, rank: index + 1,
    score: Math.abs(score) >= MATE_BOUND
      ? { type: 'mate', value: Math.sign(score) * Math.ceil((MATE - Math.abs(score)) / 2) }
      : { type: 'cp', value: score },
  }]);
  const [best, alternate] = selected;
  const topGap = alternate && Math.max(Math.abs(best.score), Math.abs(alternate.score)) < MATE_BOUND
    ? best.score - alternate.score : null;
  return { moves: selected.map(entry => uci(entry.move)), scores, search: { switches, topGap } };
}

module.exports = { analyzeExpert };
