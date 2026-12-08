'use strict';

const colorAt = (bitmap, index) => bitmap.readUIntLE(index * 4, 3);
const contrast = (a, b) => Math.max(Math.abs((a & 255) - (b & 255)),
  Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)), Math.abs((a >> 16) - (b >> 16)));

function axisSpans(bitmap, width, height, vertical) {
  const across = vertical ? height : width;
  const lines = vertical ? width : height;
  const groups = new Map();
  const step = Math.max(2, Math.floor(Math.min(width, height) / 280));

  for (let line = 0; line < lines; line += step) {
    const base = vertical ? line : line * width;
    const stride = vertical ? width : 1;
    const runs = [];
    let start = 0;
    let color = colorAt(bitmap, base);
    for (let pos = 1; pos <= across; pos++) {
      const next = pos < across ? colorAt(bitmap, base + pos * stride) : -1;
      if (next === color) continue;
      if (pos - start >= 10) runs.push({ start, end: pos, color });
      start = pos;
      color = next;
    }
    // Two complete interior cells are enough to estimate the pitch.
    for (let i = 0; i + 3 < runs.length; i++) {
      const [a, b, c, d] = runs.slice(i, i + 4);
      if (a.color !== c.color || b.color !== d.color ||
          contrast(a.color, b.color) < 30) continue;
      if ([b.start - a.end, c.start - b.end, d.start - c.end].some(gap => gap > 9)) continue;
      const pitch = (d.start - b.start) / 2;
      if (pitch < 17 || Math.abs(c.start - b.start - pitch) > 3.5) continue;
      const colors = a.color < b.color ? [a.color, b.color] : [b.color, a.color];
      const palette = colors.join(':');
      if (!groups.has(palette)) groups.set(palette, new Map());
      const spans = groups.get(palette);
      for (let offset = 1; offset <= 5; offset++) {
        const edge = b.start - offset * pitch;
        const end = edge + pitch * 8;
        if (edge < -5 || end > across + 5) continue;
        const from = Math.max(0, Math.round(edge));
        const length = Math.min(across, Math.round(end)) - from;
        const key = Math.round(from / 4) + ':' + Math.round(length / 6);
        let match = spans.get(key);
        if (!match) {
          match = { from: 0, length: 0, votes: 0, firstLine: line, lastLine: line, colors };
          spans.set(key, match);
        }
        match.from += from;
        match.length += length;
        match.votes++;
        match.lastLine = line;
      }
    }
  }
  for (const [palette, spans] of groups) {
    groups.set(palette, [...spans.values()].filter(span => span.votes >= 3)
      .sort((a, b) => b.votes - a.votes).slice(0, 32)
      .map(span => ({ ...span, from: Math.round(span.from / span.votes), length: Math.round(span.length / span.votes) })));
  }
  return groups;
}

function locateBoards(image) {
  const { width, height } = image.getSize();
  const bitmap = image.toBitmap();
  if (width < 136 || height < 136 || bitmap.length !== width * height * 4) return [];
  const xs = axisSpans(bitmap, width, height, false);
  const ys = axisSpans(bitmap, width, height, true);
  const candidates = [];
  for (const [palette, columns] of xs) {
    for (const x of columns) for (const y of ys.get(palette) || []) {
      if (Math.abs(x.length - y.length) > 5 || x.from + x.length > width || y.from + y.length > height ||
          x.firstLine >= y.from + y.length || x.lastLine < y.from ||
          y.firstLine >= x.from + x.length || y.lastLine < x.from) continue;
      const sample = (col, row) => colorAt(bitmap, Math.floor(y.from + row * y.length / 8) * width +
        Math.floor(x.from + col * x.length / 8));
      const matchesByParity = [0, 0];
      for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
        const a = sample(col + .12, row + .84);
        const b = sample(col + .86, row + .14);
        for (let parity = 0; parity < 2; parity++) {
          const expected = x.colors[(col + row + parity) % 2];
          if (contrast(a, expected) < 16 || contrast(b, expected) < 16) matchesByParity[parity]++;
        }
      }
      const matches = Math.max(...matchesByParity);
      if (matches < 52) continue;
      const corners = [[0, 0], [7, 0], [0, 7], [7, 7]];
      if (corners.filter(([col, row]) => [sample(col + .16, row + .80), sample(col + .82, row + .18)]
        .some(c => contrast(c, x.colors[0]) < 16 || contrast(c, x.colors[1]) < 16)).length < 3) continue;
      candidates.push({ rect: { x: x.from, y: y.from, width: x.length, height: y.length }, score: matches });
    }
  }
  const boards = [];
  for (const { rect } of candidates.sort((a, b) => b.score - a.score)) {
    if (!boards.some(other => Math.abs(rect.x - other.x) < Math.min(rect.width, other.width) / 3 &&
        Math.abs(rect.y - other.y) < Math.min(rect.height, other.height) / 3)) boards.push(rect);
  }
  return boards;
}

function boardOrientation(image, masks) {
  const { width, height } = image.getSize();
  const bitmap = image.toBitmap();
  const rankInk = row => {
    const y = row * height / 8;
    const color = colorAt(bitmap, Math.floor(y + height / 8 * .15) * width + Math.floor(width / 8 * .26));
    let ink = 0;
    for (let dy = Math.ceil(y + height / 8 * .06); dy < y + height / 8 * .29; dy++) {
      for (let dx = Math.ceil(width / 8 * .035); dx < width / 8 * .19; dx++) {
        ink += contrast(colorAt(bitmap, dy * width + dx), color) > 37;
      }
    }
    return ink / (width * height / 64);
  };
  // On a labeled left edge, the 8 uses more ink than the 1.
  const topInk = rankInk(0);
  const bottomInk = rankInk(7);
  if (Math.min(topInk, bottomInk) > .002 && Math.max(topInk, bottomInk) < .032) {
    if (topInk > 1.40 * bottomInk) return false;
    if (bottomInk > 1.40 * topInk) return true;
  }

  const shades = rank => masks.slice(rank * 8, rank * 8 + 8)
    .map(mask => mask.shade).filter(value => value !== undefined).sort((a, b) => a - b);
  const top = shades(0);
  const bottom = shades(7);
  if (top.length < 5 || bottom.length < 5) return null;
  const delta = bottom[Math.floor(bottom.length / 2)] - top[Math.floor(top.length / 2)];
  return Math.abs(delta) >= 4 ? delta < 0 : null;
}

module.exports = { locateBoards, boardOrientation };
