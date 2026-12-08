'use strict';

function chooseAutoMove(best, rankedMoves, strength, random = Math.random) {
  if (strength === 100) return best;
  const moves = [...new Set([best, ...(rankedMoves || [])])].slice(0, 3);
  const weights = [0.5, 0.3, 0.2].slice(0, moves.length);
  const baseline = weights.reduce((sum, weight) => sum + weight, 0);
  const blend = strength / 100;
  let draw = random();
  for (let i = 0; i < moves.length - 1; i++) {
    draw -= (1 - blend) * weights[i] / baseline + (i === 0 ? blend : 0);
    if (draw < 0) return moves[i];
  }
  return moves.at(-1);
}

function moveDelayRange(game, variation, search = {}) {
  const legal = game.moves({ verbose: true });
  const score = variation?.score;
  if (legal.length <= 1 || (score?.type === 'mate' && score.value === 1)) return [450, 1800];

  const inCheck = game.isCheck();
  const forcing = legal.filter(move => move.captured || /[+#]$/.test(move.san)).length;
  const opening = Number(game.fen().split(' ')[5]) <= 6 && !inCheck && forcing <= 2;
  if (opening) return [1300, 6500];

  const switches = search.switches ?? 0;
  const close = Number.isFinite(search.topGap) && search.topGap <= 40;
  const deepMate = score?.type === 'mate' && Math.abs(score.value) >= 3;
  if ((switches >= 3 && (forcing >= 4 || close)) || (deepMate && switches >= 2)) return [30000, 40000];
  if (switches >= 2 || (forcing >= 6 && (close || inCheck))) return [20000, 30000];
  if (switches || forcing >= 4 || deepMate || inCheck) return [5500, 15500];
  return [1800, 7800];
}

function sampleMoveDelay([min, max], random = Math.random) {
  // Sample around the center of the selected range, bounded to its endpoints.
  const normal = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  return Math.round(Math.max(min, Math.min(max, (min + max) / 2 + (max - min) * normal / 5)));
}

module.exports = { chooseAutoMove, moveDelayRange, sampleMoveDelay };
