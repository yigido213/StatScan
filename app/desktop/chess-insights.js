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

const SIT_PIECE = { p: 'piyon', n: 'at', b: 'fil', r: 'kale', q: 'vezir', k: 'şah' };
const SIT_PROMO = { q: "Vezir'e", r: "Kale'ye", b: "Fil'e", n: "At'a" };

/* Sıra verilen tarafa geçtiğinde tek hamlede mat (şah mat) var mı? */
function hasMateInOne(Chess, position) {
  try {
    const moves = position.moves({ verbose: true });
    return Array.isArray(moves) && moves.some((m) => m && typeof m.san === 'string' && m.san.endsWith('#'));
  } catch (e) { return false; }
}

/* Bizim sıramızda rakibin bir sonraki hamlede mat tehdidi var mı? (Sıra rakibe verilir, en passant temizlenir.) */
function opponentThreatensMate(Chess, fen) {
  try {
    const f = String(fen).split(' ');
    if (f.length < 4) return false;
    const oppFen = [f[0], f[1] === 'w' ? 'b' : 'w', f[2], '-', f[4] || '0', f[5] || '1'].join(' ');
    return hasMateInOne(Chess, new Chess(oppFen));
  } catch (e) { return false; }
}

/* Önerilen hamlin (move, UCI) bulunduğu konumdaki özel/forced durumları inceler ve tek bir bildirim kartı tarifi döndürür:
   - MAT HAMLESİ: hamle anında şah mat eder (mavi ok)
   - ZORUNLU MAT: motor skoru bizim için mat gösterir (engineMate = N ≥ 2; rakip ne yaparsa yapsın; mavi ok)
   - TEK KURTULUŞ: rakip mat tehdit ediyor ve bu hamle matı savuşturan TEK yasal hamle (mavi ok)
   - ZORUNLU HAMLE: oynanabilecek tek yasal hamle (ör. şahtan tek kurtuluş; mavi ok)
   - RAKİP MAT EDİYOR: motor skoru rakibe mat verir (engineMate < 0; kırmızı kart, en iyi direniş bu hamle)
   - ŞAH ÇEKİYOR / ÇATAL / TERFİ / PAT / ŞAHI SAVUŞTURUR / MAT TEHDİDİ: diğer dikkat çeken durumlar (bilgi kartı)
   Dönen nesne: { kind, tone, title, lines, blue, san, uci, check, mate, notes } ya da null. */
function analyzeSituation(Chess, fen, move, engineMate) {
  try {
    const uci = String(move || '').slice(0, 5);
    if (uci.length < 4) return null;
    const game = new Chess(fen);
    const legal = game.moves({ verbose: true });
    if (!Array.isArray(legal) || !legal.length) return null;
    const target = legal.find((m) => m && m.from === uci.slice(0, 2) && m.to === uci.slice(2, 4) && String(m.promotion || '') === (uci[4] || ''));
    if (!target) return null;
    const onlyLegal = legal.length === 1;
    const wasCheck = !!game.inCheck();
    let played = null;
    try { played = game.move({ from: target.from, to: target.to, promotion: target.promotion || undefined }); } catch (e) { played = null; }
    if (!played) return null;
    const san = String(played.san || target.san || '');
    const pieceLabel = san || (target.from + ' → ' + target.to);
    const mateNow = !!(game.isCheckmate && game.isCheckmate());
    const checkNow = !mateNow && !!(game.isCheck && game.isCheck());
    const stalemateNow = !mateNow && !checkNow && !!(game.isStalemate && game.isStalemate());
    const promotion = played.promotion || target.promotion || null;
    const ourColor = played.color || (String(fen).split(' ')[1] === 'b' ? 'b' : 'w');
    const score = Number.isInteger(engineMate) ? engineMate : null;
    const notes = [];
    const add = (kind, tone, title, line, extra) => notes.push(Object.assign({ kind, tone, title, line, blue: false, p: 0 }, extra || {}));

    if (mateNow) {
      add('mate-now', 'forced', 'MAT HAMLESİ', pieceLabel + ' oynanmalı · anında şah mat!', { blue: true, p: 100 });
    } else {
      if (score !== null && score >= 2) add('mate-n', 'forced', 'ZORUNLU MAT', pieceLabel + ' oynanmalı · ' + score + ' hamlede zorunlu mat (rakip ne oynarsa oynasın)', { blue: true, p: 90 });
      if (onlyLegal) add('only', 'forced', 'ZORUNLU HAMLE', pieceLabel + ' oynanmalı · ' + (wasCheck ? 'şahtan kurtulmak için tek yasal hamle' : 'tek yasal hamle'), { blue: true, p: 84 });
      else if (wasCheck) add('evade', 'info', 'ŞAHI SAVUŞTURUR', pieceLabel + ' · şahı savuşturur', { p: 35 });

      /* Rakip mat tehdidi (yalnız şahtayken değilken ve zaten mat/mate-N değilken anlamlı). */
      if (!onlyLegal && !wasCheck && !(score !== null && score >= 2) && opponentThreatensMate(Chess, fen)) {
        if (!hasMateInOne(Chess, new Chess(game.fen()))) {
          let othersSave = false;
          for (const alt of legal) {
            if (alt === target || (alt.from === target.from && alt.to === target.to && String(alt.promotion || '') === String(target.promotion || ''))) continue;
            try {
              const trial = new Chess(fen);
              trial.move({ from: alt.from, to: alt.to, promotion: alt.promotion || undefined });
              if (!hasMateInOne(Chess, new Chess(trial.fen()))) { othersSave = true; break; }
            } catch (e) { /* bu hamle denenemedi: savunuyor sayılmaz */ }
          }
          if (!othersSave) add('save', 'forced', 'TEK KURTULUŞ', pieceLabel + ' oynanmalı · yoksa rakip mat ediyor (tek kurtuluş)', { blue: true, p: 86 });
          else add('save-any', 'warn', 'MAT TEHDİDİ', pieceLabel + ' oynanmalı · rakip mat tehdit ediyordu; bu hamle savuşturur', { p: 55 });
        }
      }
      if (score !== null && score < 0) add('lost', 'danger', 'RAKİP MAT EDİYOR', pieceLabel + " oynanmalı · en iyi direniş; rakip " + Math.abs(score) + ' hamlede zorunlu mat yapıyor', { p: 70 });
      if (checkNow) add('check', 'info', 'ŞAH ÇEKİYOR', pieceLabel + ' · rakip şahı savunmak zorunda', { p: 60 });
      if (stalemateNow) add('stalemate', 'warn', 'PAT', pieceLabel + ' · oyun patla berabere biter', { p: 40 });
      if (promotion) add('promotion', 'info', 'TERFİ', pieceLabel + ' · piyon ' + (SIT_PROMO[promotion] || 'terfiye') + ' yükseliyor', { p: 45 });
      /* Çatal: taşın yeni karesi en az iki değerli rakibi (veya şah + bir taş) tehdit ediyor. */
      try {
        if (!stalemateNow && typeof game.board === 'function' && typeof game.attackers === 'function') {
          const hit = game.board().flat().filter((p) => p && p.color !== ourColor && p.type !== 'p' && SIT_PIECE[p.type] && (() => {
            const a = game.attackers(p.square, ourColor); return Array.isArray(a) && a.includes(played.to);
          })());
          const nonKing = hit.filter((p) => p.type !== 'k');
          if (nonKing.length >= 2 || (nonKing.length >= 1 && hit.length > nonKing.length)) {
            add('fork', 'info', 'ÇATAL', pieceLabel + ' · çatal: ' + hit.map((p) => SIT_PIECE[p.type] + ' ' + p.square).join(', '), { p: 50 });
          }
        }
      } catch (e) { /* çatal denetimi isteğe bağlı */ }
    }
    if (!notes.length) return null;
    notes.sort((a, b) => b.p - a.p);
    const primary = notes[0];
    const blue = notes.some((n) => n.blue);
    const lines = [];
    for (const n of notes) { if (n.line && !lines.includes(n.line)) lines.push(n.line); if (lines.length >= 3) break; }
    return {
      kind: primary.kind, tone: blue ? 'forced' : primary.tone, title: primary.title, lines, blue,
      san, uci: target.from + target.to + (target.promotion || ''), check: mateNow || checkNow || wasCheck,
      mate: mateNow ? 1 : (score !== null && score > 0 ? score : null),
      notes: notes.map((n) => ({ kind: n.kind, title: n.title, line: n.line, blue: !!n.blue }))
    };
  } catch (e) { return null; }
}

/* Rakip sırasındayken (sıra rakipte) motor ön analizinin kartı; böylece zorunlu mat gibi kesin sonuçlar
   rakibin hamlesini beklemeden gösterilir. infos = { bestMove, replyMove, score } (motor sonucu yoksa boş verilir).
   - score mate < 0 (rakip mat oluyor): ZORUNLU MAT (mavi) — "Rakip ne oynarsa oynasın N hamlede mat." +
     "Rakip <hamle> oynarsa: <bizim yanıtımız> (<kare> → <kare>)".
   - score mate > 0 (rakip mat ediyor): RAKİP MAT EDİYOR (kırmızı).
   - Rakibin tek yasal hamlesi varsa: RAKİBİN TEK HAMLESİ (bilgi; motor sonucu beklemeden de bulunur).
   Döner: { kind, tone, title, lines, blue, mate, opp, reply } ya da null. */
function waitSituation(Chess, fen, infos) {
  try {
    infos = infos || {};
    const game = new Chess(fen);
    const legal = game.moves({ verbose: true });
    if (!Array.isArray(legal) || !legal.length) return null;
    const pick = (u) => {
      u = String(u || ''); if (u.length < 4) return null;
      return legal.find((m) => m && m.from === u.slice(0, 2) && m.to === u.slice(2, 4) && String(m.promotion || '') === (u[4] || '')) || null;
    };
    const score = infos.score && infos.score.type === 'mate' && Number.isInteger(infos.score.value) ? infos.score.value : null;
    const oppMove = pick(infos.bestMove) || (legal.length === 1 ? legal[0] : null);
    let oppSan = String((oppMove && oppMove.san) || ''), replySan = '', replyFrom = '', replyTo = '';
    if (oppMove) {
      try {
        const after = new Chess(fen);
        const played = after.move({ from: oppMove.from, to: oppMove.to, promotion: oppMove.promotion || undefined });
        if (played && played.san) oppSan = played.san;
        const ru = String(infos.replyMove || '');
        const rm = ru.length >= 4 ? after.moves({ verbose: true }).find((m) => m && m.from === ru.slice(0, 2) && m.to === ru.slice(2, 4) && String(m.promotion || '') === (ru[4] || '')) : null;
        if (rm) { replySan = String(rm.san || ''); replyFrom = rm.from; replyTo = rm.to; }
      } catch (e) { /* yoksay */ }
    }
    const notes = [];
    const add = (kind, tone, title, lines, blue, p) => notes.push({ kind, tone, title, lines, blue: !!blue, p });
    if (score !== null && score < 0) {
      const n = Math.abs(score);
      const lines = ['Rakip ne oynarsa oynasın ' + n + ' hamlede mat.'];
      if (oppSan && replySan) lines.push('Rakip ' + oppSan + ' oynarsa: ' + replySan + (replyFrom ? ' (' + replyFrom + ' → ' + replyTo + ')' : ''));
      else if (oppSan) lines.push('Beklenen rakip hamlesi: ' + oppSan);
      add('opp-mate', 'forced', 'ZORUNLU MAT', lines, true, 100);
    } else if (score !== null && score > 0) {
      const lines = ['Rakip ' + score + ' hamlede zorunlu mat yapıyor.'];
      if (oppSan) lines.push('İlk hamle: ' + oppSan);
      add('opp-lost', 'danger', 'RAKİP MAT EDİYOR', lines, false, 80);
    }
    if (legal.length === 1) add('opp-only', 'info', 'RAKİBİN TEK HAMLESİ', ['Tek yasal hamle: ' + String(legal[0].san || '') + ' — rakip bunu oynamak zorunda.'], false, 60);
    if (!notes.length) return null;
    notes.sort((a, b) => b.p - a.p);
    const primary = notes[0], blue = notes.some((n) => n.blue);
    const lines = [];
    for (const n of notes) for (const l of n.lines) { if (l && !lines.includes(l)) lines.push(l); }
    return { kind: primary.kind, tone: blue ? 'forced' : primary.tone, title: primary.title, lines: lines.slice(0, 4), blue,
      mate: score !== null ? Math.abs(score) : null, opp: oppSan, reply: replySan };
  } catch (e) { return null; }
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
#forced-card p{color:#d9efff;font-size:.9rem;margin-top:4px;white-space:pre-line}
#forced-card[data-tone="warn"]{border-color:#c99a4a;background:#2a1e0d;box-shadow:0 0 0 1px rgba(255,209,158,.18)}
#forced-card[data-tone="warn"] h1{color:#ffd9a3}
#forced-card[data-tone="warn"] p{color:#ffe6c7}
#forced-card[data-tone="danger"]{border-color:#d05a5a;background:#2b1113;box-shadow:0 0 0 1px rgba(255,140,140,.2)}
#forced-card[data-tone="danger"] h1{color:#ffc7c7}
#forced-card[data-tone="danger"] p{color:#ffdada}
#forced-card[data-tone="info"]{border-color:#a8774d;background:#251a14;box-shadow:none}
#forced-card[data-tone="info"] h1{color:#ffd39e}
#forced-card[data-tone="info"] p{color:#fbeddc}
@media(max-width:100px){:root{font-size:11px}section{padding:5px}p{margin-top:4px}}
</style>
<section id="forced-card" hidden><h1 id="forced-title">ZORUNLU HAMLE</h1><p id="forced-move"></p></section>
<section id="mate-card" hidden><h1 id="mate"></h1></section>
<section id="trap-card" hidden><h2>Tuzak Analizi</h2><p id="capture"></p><p id="outcome"></p><p id="defense"></p></section>
<section id="reason-card" hidden><h2>Bu Hamle Neden İyi?</h2><p id="reason"></p></section>
<section id="threat-card" hidden><h2>Rakibin Tehdidi</h2><p id="threat"></p></section>`;
}

module.exports = { readVariation, captureCandidates, findTrap, explainMove, immediateThreat, describeReply, analyzeSituation, waitSituation, hasMateInOne, opponentThreatensMate, insightBounds, bannerBounds, insightPage };
