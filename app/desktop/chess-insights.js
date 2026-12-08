'use strict';

const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const uciMove = move => move.from + move.to + (move.promotion || '');

function readVariation(line) {
  const head = /^info depth (\d+) .*\bmultipv (\d+)\b/.exec(line);
  const pv = /\bpv ([a-h][1-8][a-h][1-8][qrbn]?)(?: ([a-h][1-8][a-h][1-8][qrbn]?))?/.exec(line);
  if (!head || !pv) return null;
  const exact = /\bscore (cp|mate) (-?\d+)(?!\d)(?! (?:upperbound|lowerbound)\b)/.exec(line);
  return { depth: Number(head[1]), rank: Number(head[2]), move: pv[1], reply: pv[2],
    score: exact ? { type: exact[1], value: Number(exact[2]) } : null };
}

function captureCandidates(game, offeredSquare) {
  return game.moves({ verbose: true }).filter(move => move.captured)
    .sort((a, b) => Number(b.to === offeredSquare) - Number(a.to === offeredSquare) ||
      PIECE_VALUE[b.captured] - PIECE_VALUE[a.captured])
    .slice(0, 4).map(uciMove);
}

function findTrap(Chess, fen, defense, captures) {
  if (!defense?.score || defense.depth < 8 || defense.score.type !== 'cp') return null;
  const candidates = captures.filter(capture => capture?.score && capture.depth >= 8 &&
    capture.move !== defense.move && capture.reply &&
    (capture.score.type === 'mate' ? capture.score.value < 0 :
      capture.score.value <= -150 && defense.score.value - capture.score.value >= 180));
  const loss = candidate => candidate.score.type === 'mate' ? 10000 + candidate.score.value : -candidate.score.value;
  const bait = candidates.sort((a, b) => loss(b) - loss(a))[0];
  if (!bait) return null;
  const game = new Chess(fen);
  const bestDefense = new Chess(fen).move(defense.move).san;
  const capture = game.move(bait.move).san;
  const answer = game.move(bait.reply).san;
  const outcome = bait.score.type === 'mate' ? Math.abs(bait.score.value) + ' hamlede mat' : 'Avantaj kazanırsın';
  return { capture, answer, outcome, bestDefense };
}

function insightBounds(board, area) {
  const space = board.x - area.x - 10;
  const width = Math.min(184, space);
  const height = Math.min(246, area.height);
  if (width < 52 || height < 140) return null;
  const y = Math.max(area.y, Math.min(board.y, area.y + area.height - height));
  return { x: board.x - 6 - width, y, width, height };
}

function insightPage() {
  return `<!doctype html><html lang="tr"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
:root{font:600 13px system-ui,sans-serif;color:#fbeddc}
body{margin:0;display:grid;gap:6px}
section{padding:8px;border:1px solid #a8774d;border-radius:9px;background:#251a14;overflow-wrap:anywhere}
[hidden]{display:none}
h1,h2,p{margin:0}
h1{font-size:1rem;color:#ffd39e}
h2{font-size:1rem;color:#ffe6cb}
p{margin-top:5px;font-size:.87rem;line-height:1.25}
#outcome{color:#ffd39e}
@media(max-width:100px){:root{font-size:11px}section{padding:5px}p{margin-top:4px}}
</style>
<section id="mate-card" hidden><h1 id="mate"></h1></section>
<section id="trap-card" hidden><h2>Tuzak Analizi</h2><p id="capture"></p><p id="outcome"></p><p id="defense"></p></section>`;
}

module.exports = { readVariation, captureCandidates, findTrap, insightBounds, insightPage };
