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

function sampleMoveDelay(random = Math.random) {
  // Box-Muller transform. Redraw negative and unusually long waits.
  while (true) {
    const normal = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
    const delay = 3000 + 1500 * normal;
    if (delay >= 0 && delay <= 10000) return Math.round(delay);
  }
}

module.exports = { chooseAutoMove, sampleMoveDelay };
