'use strict';

const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };

function field(item, name) {
  const raw = item.match(new RegExp('<' + name + '>([\\s\\S]*?)</' + name + '>', 'i'))?.[1] || '';
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (match, value) => {
      if (!value.startsWith('#')) return ENTITIES[value.toLowerCase()];
      const hex = value[1].toLowerCase() === 'x';
      const code = parseInt(value.slice(hex ? 2 : 1), hex ? 16 : 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }).trim();
}

function clean(value, limit) {
  return value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function parseSearchFeed(xml) {
  const results = [];
  const seen = new Set();
  for (const [, item] of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    let url;
    try { url = new URL(field(item, 'link')); } catch (_) { continue; }
    if (url.protocol !== 'https:' || url.username || url.password || url.port) continue;
    const title = clean(field(item, 'title'), 160);
    const snippet = clean(field(item, 'description'), 320);
    if (!title || !snippet || seen.has(url.href)) continue;
    seen.add(url.href);
    results.push({ title, snippet, url: url.href });
    if (results.length === 4) break;
  }
  return results;
}

async function searchWeb(query, fetchFeed = fetch) {
  const url = new URL('https://www.bing.com/search');
  url.search = new URLSearchParams({ format: 'rss', adlt: 'strict', mkt: 'tr-TR', q: query });
  const response = await fetchFeed(url, { redirect: 'error', signal: AbortSignal.timeout(12000) });
  if (!response.ok || !response.body) throw new Error('Search unavailable');
  let xml = '';
  let bytes = 0;
  const decoder = new TextDecoder();
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > 256 * 1024) throw new Error('Search response too large');
    xml += decoder.decode(chunk, { stream: true });
  }
  xml += decoder.decode();
  if (!/<rss\b/i.test(xml)) throw new Error('Search response was not a feed');
  return parseSearchFeed(xml);
}

module.exports = { searchWeb, parseSearchFeed };
