'use strict';

/* Satranç oku geometrisi (saf; Electron gerektirmez).
   Ana süreç (overlay penceresi) ve canlı yakalama penceresi aynı maskeyi kullanır.
   Koordinatlar 8x8 tahta birimindedir (a1 = sol alt; flipped ise siyah bakış). */

const SHAFT = .078;       // gövde yarı kalınlığı (dolgu konturu öncesi)
const HEAD_LEN = .42;     // ok başı uzunluğu
const HEAD_HALF = .30;    // ok başı yarı genişliği
const FILL_STROKE = .064; // dolgu katmanı konturu (köşeleri yuvarlar, biraz kalınlaştırır)
const HALO_STROKE = .118; // koyu dış hat (dolgu + kenar payı)
const TAIL_PAD = .07;     // maske için güvenlik payı

function arrowPoints(move, flipped) {
  const index = (square) => {
    const f = square.charCodeAt(0) - 97;
    const r = Number(square[1]) - 1;
    return flipped ? [7.5 - f, r + .5] : [f + .5, 7.5 - r];
  };
  return [...index(move.slice(0, 2)), ...index(move.slice(2, 4))];
}

/* Okun kapladığı kare koordinatları (x,y ∈ [0,8]): overlay bu bölgeleri taş okumaz. */
function arrowMask(points, badge) {
  if (!points) return undefined;
  const [x1, y1, x2, y2] = points;
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (!len) return () => false;
  const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  const headLen = Math.min(HEAD_LEN, len * .62);
  const pad = HALO_STROKE / 2 + .025;
  return (x, y) => {
    if (badge && x >= badge.x - .04 && x <= badge.x + 1.84 &&
        y >= badge.y - .04 && y <= badge.y + .50) return true;
    const px = x - x1, py = y - y1;
    const along = px * ux + py * uy;
    const across = Math.abs(px * -uy + py * ux);
    if (along < 0) return Math.hypot(px, py) <= SHAFT + pad;
    if (along > len) return Math.hypot(x - x2, y - y2) <= .11;
    if (along <= len - headLen) return across <= SHAFT + pad;
    const t = (along - (len - headLen)) / headLen;
    return across <= (HEAD_HALF + pad) * (1 - t) + .035;
  };
}

/* Yuvarlak kuyruklu, ucu sivri tek parça ok yolu (yerel eksende üretilip tahtaya döndürülür). */
function arrowOutline(points, opt) {
  const [x1, y1, x2, y2] = points || [];
  const shaft = opt && opt.shaft != null ? opt.shaft : SHAFT;
  const headLenOpt = opt && opt.headLen != null ? opt.headLen : HEAD_LEN;
  const headHalf = opt && opt.headHalf != null ? opt.headHalf : HEAD_HALF;
  const L = Math.hypot(x2 - x1, y2 - y1);
  if (!L) return '';
  const dx = (x2 - x1) / L, dy = (y2 - y1) / L, nx = -dy, ny = dx;
  const headLen = Math.min(headLenOpt, L * .62);
  const base = L - headLen;
  const P = (a, b) => `${(x1 + dx * a + nx * b).toFixed(3)} ${(y1 + dy * a + ny * b).toFixed(3)}`;
  return `M ${P(0, -shaft)} L ${P(base, -shaft)} L ${P(base, -headHalf)} L ${P(L, 0)} L ${P(base, headHalf)} L ${P(base, shaft)} L ${P(0, shaft)} A ${shaft} ${shaft} 0 0 1 ${P(0, -shaft)} Z`;
}

function arrowPage() {
  const csp = "default-src 'none'; style-src 'unsafe-inline'";
  return '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + csp + '">'
    + '<style>body{margin:0}svg{width:100vw;height:100vh;display:block;overflow:visible}</style>'
    + '<svg viewBox="0 0 8 8" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">'
    + '<defs>'
    + '<linearGradient id="arrowFill" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1" y2="0">'
    + '<stop offset="0" stop-color="#ffe9b8"/><stop offset=".5" stop-color="#ffc266"/><stop offset="1" stop-color="#ff9338"/></linearGradient>'
    + '<linearGradient id="arrowForced" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1" y2="0">'
    + '<stop offset="0" stop-color="#d6f1ff"/><stop offset=".5" stop-color="#74ceff"/><stop offset="1" stop-color="#2f93ff"/></linearGradient>'
    + '<filter id="arrowShadow" x="-25%" y="-25%" width="150%" height="150%"><feDropShadow dx="0" dy=".055" stdDeviation=".055" flood-color="#000" flood-opacity=".5"/></filter>'
    + '</defs>'
    + '<g id="arrow-layer" visibility="hidden" filter="url(#arrowShadow)">'
    + '<path id="arrow-halo" fill="#241205" fill-opacity=".9" stroke="#241205" stroke-opacity=".9" stroke-width="' + HALO_STROKE + '" stroke-linejoin="round" stroke-linecap="round" paint-order="stroke"/>'
    + '<path id="arrow" fill="url(#arrowFill)" stroke="url(#arrowFill)" stroke-width="' + FILL_STROKE + '" stroke-linejoin="round" stroke-linecap="round" paint-order="stroke"/>'
    + '</g>'
    + '<g id="promotion" visibility="hidden"><rect width="1.8" height=".46" rx=".16" fill="#241205" fill-opacity=".94" stroke="#ffc266" stroke-width=".028"/>'
    + '<text id="promotion-text" x=".9" y=".235" fill="#fff1d5" font-family="system-ui,sans-serif" font-size=".23" font-weight="700" text-anchor="middle" dominant-baseline="central"></text></g>'
    + '</svg>';
}

/* Ok çizimi: normalde altın→turuncu; zorunlu hamlede şeffaf mavi (opt.forced). */
function arrowUpdate(move, flipped, opt) {
  const points = arrowPoints(move, flipped);
  const [x1, y1, x2, y2] = points;
  const path = arrowOutline(points);
  const promotion = PROMOTION_NAMES[move[4]];
  const badge = promotion ? { x: x2 < 4 ? x2 + .62 : x2 - 2.42, y: y2 - .23 } : null;
  const forced = !!(opt && opt.forced);
  const data = JSON.stringify({ x1, y1, x2, y2, path, badge, label: promotion ? promotion + ' seç' : '', forced });
  const script = `(() => {
    const data = ${data};
    const arrow = document.getElementById('arrow'), halo = document.getElementById('arrow-halo');
    arrow.setAttribute('d', data.path);
    halo.setAttribute('d', data.path);
    const paint = data.forced ? 'url(#arrowForced)' : 'url(#arrowFill)';
    arrow.setAttribute('fill', paint); arrow.setAttribute('stroke', paint);
    const dark = data.forced ? '#07223a' : '#241205';
    halo.setAttribute('fill', dark); halo.setAttribute('stroke', dark);
    halo.setAttribute('fill-opacity', data.forced ? '.85' : '.9'); halo.setAttribute('stroke-opacity', data.forced ? '.85' : '.9');
    for (const id of ['arrowFill', 'arrowForced']) {
      const grad = document.getElementById(id);
      grad.setAttribute('x1', data.x1); grad.setAttribute('y1', data.y1);
      grad.setAttribute('x2', data.x2); grad.setAttribute('y2', data.y2);
    }
    const layer = document.getElementById('arrow-layer');
    layer.setAttribute('opacity', data.forced ? '.8' : '1');
    layer.setAttribute('visibility', 'visible');
    const promotion = document.getElementById('promotion');
    promotion.setAttribute('visibility', data.badge ? 'visible' : 'hidden');
    if (data.badge) {
      promotion.setAttribute('transform', 'translate(' + data.badge.x + ' ' + data.badge.y + ')');
      document.getElementById('promotion-text').textContent = data.label;
    }
  })()`;
  const status = 'Hamle: ' + move.slice(0, 2) + ' → ' + move.slice(2, 4) + (promotion ? ' · ' + promotion + ' seç' : '');
  return { script, mask: arrowMask(points, badge), promotion, status, points, badge, forced };
}

const PROMOTION_NAMES = { q: 'Vezir', r: 'Kale', b: 'Fil', n: 'At' };

/* Rakip tahmini okları: her hamle için ok noktaları + numara etiketi konumu. */
function predictionSpecs(moves, flipped) {
  const labels = [];
  return (moves || []).map((move) => {
    const points = arrowPoints(move, flipped);
    const [x1, y1, x2, y2] = points;
    const positions = [.52, .31, .72, .16, .84].map((t) => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]);
    const [x, y] = positions.find(([a, b]) => labels.every(([cx, cy]) => Math.hypot(a - cx, b - cy) > .42)) || positions[0];
    labels.push([x, y]);
    return { move, points, label: [x, y] };
  });
}

function predictionMask(moves, flipped) {
  const specs = predictionSpecs(moves, flipped);
  if (!specs.length) return null;
  const masks = specs.map(({ points, label: [x, y] }) => {
    const base = arrowMask(points);
    return (a, b) => (base ? base(a, b) : false) || (a - x) ** 2 + (b - y) ** 2 < .23 ** 2;
  });
  return (x, y) => masks.some((mask) => mask(x, y));
}

function predictionArrows(moves, flipped) {
  const specs = predictionSpecs(moves, flipped);
  const paths = specs.map(({ points }, i) =>
    `<path d="${arrowOutline(points, { shaft: .06, headLen: .34, headHalf: .25 })}" fill="#62d4ff" stroke="#62d4ff" stroke-width=".03" stroke-linejoin="round" opacity="${[.72, .58, .46][i]}"/>`);
  const numbers = specs.map(({ label: [x, y] }, i) =>
    `<g transform="translate(${x} ${y})"><circle r=".19" fill="#173649" fill-opacity=".9" stroke="#a2e5ff" stroke-width=".026"/><text fill="#effaff" font-family="system-ui,sans-serif" font-size=".22" font-weight="700" text-anchor="middle" dominant-baseline="central">${i + 1}.</text></g>`);
  const mask = predictionMask(moves, flipped) || (() => false);
  return { markup: [...paths.reverse(), ...numbers].join(''), mask };
}

/* Canlı yakalama penceresine gönderilen maske tarifi: ana ok + tahmin okları. */
function combinedMask(spec) {
  if (!spec) return () => false;
  const main = spec.points ? arrowMask(spec.points, spec.badge || null) : null;
  const predict = spec.predict && Array.isArray(spec.predict.moves) && spec.predict.moves.length
    ? predictionMask(spec.predict.moves, !!spec.predict.flipped) : null;
  if (!main && !predict) return () => false;
  return (x, y) => (main ? main(x, y) : false) || (predict ? predict(x, y) : false);
}

module.exports = { SHAFT, HEAD_LEN, HEAD_HALF, arrowPoints, arrowMask, arrowOutline, arrowPage, arrowUpdate, predictionSpecs, predictionMask, predictionArrows, combinedMask };
