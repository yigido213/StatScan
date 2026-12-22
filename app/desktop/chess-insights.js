'use strict';

const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const PIECE_NAME = { p: 'piyonu', n: 'atı', b: 'fili', r: 'kaleyi', q: 'veziri', k: 'şahı' };
const STARTING_MINOR_SQUARES = { n: ['b1', 'g1', 'b8', 'g8'], b: ['c1', 'f1', 'c8', 'f8'] };
const uciMove = move => move.from + move.to + (move.promotion || '');

function readVariation(line) {
  if (!line.startsWith('info ')) return null;
  const depth = /\bdepth (\d+)\b/.exec(line);
  const rank = /\bmultipv (\d+)\b/.exec(line);
  const pv = /\bpv ([a-h][1-8][a-h][1-8][qrbn]?)(?: ([a-h][1-8][a-h][1-8][qrbn]?))?/.exec(line);
  if (!depth || !pv) return null;
  const exact = /\bscore (cp|mate) (-?\d+)(?!\d)(?! (?:upperbound|lowerbound)\b)/.exec(line);
  return { depth: Number(depth[1]), rank: Number(rank?.[1] ?? 1), move: pv[1], reply: pv[2],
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

function explainMove(game, played, mate, reply) {
  if (game.isCheckmate()) return played.san + ' şah mat yapar.';
  if (mate) return played.san + ' zorunlu matı başlatır.';
  if (played.promotion) return played.san + ' piyonu terfi ettirir.';
  if (played.isKingsideCastle() || played.isQueensideCastle()) return played.san + ' şahı kenara, kaleyi merkeze yaklaştırır.';
  if (played.piece === 'n') {
    const targets = game.board().flat().filter(piece => piece && piece.color !== played.color &&
      ['k', 'q', 'r'].includes(piece.type) && game.attackers(piece.square, played.color).includes(played.to));
    if (targets.length >= 2) {
      const [first, second] = targets.sort((a, b) => (PIECE_VALUE[b.type] ?? 100) - (PIECE_VALUE[a.type] ?? 100));
      return played.san + ' at çatalı kurar ve ' + first.square + ' ile ' + second.square + ' karelerine saldırır.';
    }
  }
  if (played.captured) {
    const capturedSquare = played.isEnPassant() ? played.to[0] + played.from[1] : played.to;
    return played.san + ' ' + capturedSquare + ' karesindeki ' + PIECE_NAME[played.captured] + ' alır' +
      (game.isCheck() ? ' ve şah çeker.' : '.');
  }
  if (game.isCheck()) return played.san + ' rakibi şahı savunmaya zorlar.';
  if (STARTING_MINOR_SQUARES[played.piece]?.includes(played.from)) {
    return played.san + ' ' + PIECE_NAME[played.piece] + ' başlangıç karesinden geliştirir.';
  }
  return reply ? 'Motorun örnek devamı ' + played.san + ' ' + reply.san + '.' : 'Motorun önerisi ' + played.san + '.';
}

function immediateThreat(Chess, fen) {
  const game = new Chess(fen);
  if (game.isCheck()) return 'Şahın tehdit altında. Bu hamlede şahı kurtarman gerekiyor.';
  // Inspect what the opponent could play if the current position were left unchanged.
  const fields = fen.split(' ');
  fields[1] = fields[1] === 'w' ? 'b' : 'w';
  fields[3] = '-';
  const opponent = new Chess(fields.join(' '));
  const moves = opponent.moves({ verbose: true });
  const mate = moves.find(move => move.san.endsWith('#'));
  if (mate) return 'Savunmazsan ' + mate.san + ' ile mat tehdidi var.';
  const hanging = moves.filter(move => move.captured === 'q' || move.captured === 'r')
    .sort((a, b) => PIECE_VALUE[b.captured] - PIECE_VALUE[a.captured])
    .find(move => !new Chess(move.after).moves({ verbose: true }).some(reply => reply.captured && reply.to === move.to));
  return hanging ? 'Savunmazsan ' + hanging.san + ' ile ' + hanging.to + ' karesindeki ' +
    PIECE_NAME[hanging.captured] + ' alabilir.' : '';
}

function describeReply(game, move) {
  if (!move) return null;
  const reply = game.moves({ verbose: true }).find(candidate => uciMove(candidate) === move);
  if (!reply) return null;
  const lead = 'Bu hamleden sonra ' + reply.san;
  const detail = reply.san.endsWith('#') ? ' ile mat edebilir.' :
    reply.captured ? ' ile ' + PIECE_NAME[reply.captured] + ' alabilir.' :
      reply.san.endsWith('+') ? ' ile şah çekebilir.' : ' motorun beklediği cevap.';
  return { reply, text: lead + detail };
}

function insightBounds(board, area) {
  const left = board.x - area.x - 10;
  const right = area.x + area.width - board.x - board.width - 10;
  const useLeft = left >= 52;
  const width = Math.min(200, useLeft ? left : right);
  const height = Math.min(width < 100 ? 480 : 320, area.height);
  if (!Number.isFinite(width) || width < 52 || height < 140) return null;
  const y = Math.max(area.y, Math.min(board.y, area.y + area.height - height));
  return { x: useLeft ? board.x - 6 - width : board.x + board.width + 6, y, width, height };
}

/* Zorunlu hamle bildirimi için boş alan: önce tahtanın yanındaki ince sütun, yoksa tahtanın altı/üstü. */
function bannerBounds(board, area) {
  if (!board || !area) return null;
  const left = board.x - area.x - 10, right = area.x + area.width - board.x - board.width - 10;
  const useLeft = left >= 52, sideWidth = Math.min(200, useLeft ? left : right);
  if (Number.isFinite(sideWidth) && sideWidth >= 52 && area.height >= 84) {
    const height = Math.min(area.height, sideWidth < 110 ? 132 : 88);
    const y = Math.max(area.y, Math.min(board.y, area.y + area.height - height));
    return { x: useLeft ? board.x - 6 - sideWidth : board.x + board.width + 6, y, width: sideWidth, height };
  }
  const below = area.y + area.height - (board.y + board.height) - 8;
  if (below >= 56) return { x: board.x, y: board.y + board.height + 6, width: board.width, height: Math.min(below, 64) };
  const above = board.y - area.y - 8;
  if (above >= 56) { const height = Math.min(above, 64); return { x: board.x, y: board.y - height - 6, width: board.width, height }; }
  return null;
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
#threat-card{border-color:#ae6d67}#threat-card h2{color:#ffc5bc}
#forced-card{border-color:#3d9ce0;background:#0d2236;box-shadow:0 0 0 1px rgba(116,206,255,.22)}
#forced-card h1{color:#bfe6ff;letter-spacing:.04em}
#forced-card p{color:#d9efff;font-size:.9rem;margin-top:4px}
@media(max-width:100px){:root{font-size:11px}section{padding:5px}p{margin-top:4px}}
</style>
<section id="forced-card" hidden><h1 id="forced-title">ZORUNLU HAMLE</h1><p id="forced-move"></p></section>
<section id="mate-card" hidden><h1 id="mate"></h1></section>
<section id="trap-card" hidden><h2>Tuzak Analizi</h2><p id="capture"></p><p id="outcome"></p><p id="defense"></p></section>
<section id="reason-card" hidden><h2>Bu Hamle Neden İyi?</h2><p id="reason"></p></section>
<section id="threat-card" hidden><h2>Rakibin Tehdidi</h2><p id="threat"></p></section>`;
}

module.exports = { readVariation, captureCandidates, findTrap, explainMove, immediateThreat, describeReply, insightBounds, bannerBounds, insightPage };
