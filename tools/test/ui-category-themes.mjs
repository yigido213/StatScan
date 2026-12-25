// Kategori atölyeleri testi (Playwright): 8 kategoriye özel sayfa + tema + kenar çubuğu kabuğu,
// ortak yazı tipleri (kategoriye özel font yok), araç sayfalarına tema geçişi, açık/koyu, EN, hareket ve mobil.
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
let bad = 0; const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) bad++; };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'); const URL = new globalThis.URL('../../app/StatScan.html', import.meta.url).href + '#/home';
const css = fs.readFileSync(path.join(ROOT, 'app/theme/categories.css'), 'utf8');
ok(/#app \.catpage/.test(css) && /\.app\[data-cat="windows"\]/.test(css), 'kategori teması ayrı dosyada ve .app[data-cat] / #app .catpage kapsamında');
const fontFamilies = [...css.matchAll(/font-family:\s*([^;}]+)/g)].map((m) => m[1].trim());
ok(fontFamilies.length > 0 && fontFamilies.every((f) => f === 'inherit' || f.startsWith('var(--f-')), 'font-family yalnız ortak değişkenleri kullanır: ' + [...new Set(fontFamilies)].join(', '));
const fontShorts = [...css.matchAll(/(?:^|[;{\s])font:\s*([^;}]+)/g)].map((m) => m[0]);
ok(fontShorts.every((f) => !/Arial|Bahnschrift|Trebuchet|Segoe|Cascadia|Georgia|Instrument|JetBrains|Inter Variable|Consolas/i.test(f)), 'font kısayollarında kategoriye özel yazı tipi adı yok');
ok(!/--f-(?:display|body|mono)\s*:/.test(css), 'kategori CSS font ailesi değişkenlerini (--f-display/body/mono) ezmez');

const CATS = {
  guvenlik: { no: '01', accent: '#d2fb4f', bg: '#060a0c', cards: 8, feature: 'statscan', art: '.gs-wrap', probe: 'imza' },
  windows: { no: '02', accent: '#58b7ff', bg: '#06101c', cards: 6, feature: 'taskmgr', art: '.win-cpu', probe: 'startup' },
  oyun: { no: '03', accent: '#d4b16a', bg: '#061118', cards: 1, feature: 'lolcounter', art: '.hex-svg', probe: 'lolcounter' },
  minecraft: { no: '04', accent: '#5fe08a', bg: '#07130f', cards: 7, feature: 'jarinspect', art: '.mc-art svg', probe: 'texpack' },
  kodlama: { no: '05', accent: '#ffb454', bg: '#080b12', cards: 2, feature: 'compiler', art: '.code-art .cw', probe: 'compiler' },
  belgeler: { no: '06', accent: '#b94e2a', bg: '#f3eee2', cards: 2, feature: 'fotokirp', art: '.ed-art', probe: 'fotokirp' },
  internet: { no: '07', accent: '#1558d6', bg: '#edf4f9', cards: 2, feature: 'qr', art: '.net-art svg', probe: 'qr' },
  utility: { no: '08', accent: '#ffd23f', bg: '#101113', cards: 3, feature: 'screenshot-archive', art: '.ut-plate', probe: 'screenshot-archive' }
};
const b = await chromium.launch({ args: ['--no-sandbox'] });
const mk = async (vp, { reduced = false, fxOff = false, en = false, light = false } = {}) => {
  const ctx = await b.newContext({ viewport: vp, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  if (fxOff || en || light) await ctx.addInitScript(([fx, language, theme]) => { try { if (fx) localStorage.setItem('kovan.fx', '0'); if (language) localStorage.setItem('kovan.lang', 'en'); if (theme) localStorage.setItem('statscan-theme', 'light'); } catch (e) { /* yok */ } }, [fxOff, en, light]);
  const pg = await ctx.newPage(); pg.errs = []; pg.on('pageerror', (e) => pg.errs.push(e.message)); pg.on('console', (m) => m.type() === 'error' && pg.errs.push(m.text()));
  await pg.goto(URL); await pg.waitForTimeout(1500); return pg;
};
const go = async (pg, hash, ms = 450) => { await pg.evaluate((h) => { location.hash = '#/' + h; }, hash); await pg.waitForTimeout(ms); };
const overflow = (pg) => pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const rootFonts = async (pg) => pg.evaluate(() => { const c = getComputedStyle(document.documentElement); return { d: c.getPropertyValue('--f-display').trim(), b: c.getPropertyValue('--f-body').trim(), m: c.getPropertyValue('--f-mono').trim() }; });
const an = (pg, sel, pseudo) => pg.evaluate(([s, p]) => { const e = document.querySelector(s); return e ? getComputedStyle(e, p || null).animationName : 'YOK'; }, [sel, pseudo]);

/* 1) masaüstü: tüm kategoriler, ortak fontlar, tema, hero, kartlar, kenar çubuğu */
let pg = await mk({ width: 1440, height: 900 });
const baseFonts = await rootFonts(pg);
const homeSide = await pg.evaluate(() => { const s = getComputedStyle(document.querySelector('.side')); return s.backgroundImage + '|' + s.backgroundColor; });
for (const [cid, info] of Object.entries(CATS)) {
  await go(pg, 'c-' + cid, 900);
  const m = await pg.evaluate(([id, feature]) => {
    const app = document.querySelector('#app'); const sec = document.querySelector('#app-c-' + id); const cs = getComputedStyle(sec); const root = getComputedStyle(document.documentElement);
    const h1 = sec.querySelector('h1.editorial'); const h3 = sec.querySelector('.toolcard[data-open] h3'); const cards = [...sec.querySelectorAll('.toolcard[data-open]')];
    const activeNav = document.querySelector('.side-nav .nav-item[aria-current="page"]'); const side = document.querySelector('.side'); const nav = activeNav ? getComputedStyle(activeNav) : null;
    return {
      cat: app.dataset.cat || '', hidden: sec.hidden, accent: cs.getPropertyValue('--accent').trim().toLowerCase(), bg: cs.getPropertyValue('--bg').trim().toLowerCase(),
      fD: cs.getPropertyValue('--f-display').trim(), fB: cs.getPropertyValue('--f-body').trim(), fM: cs.getPropertyValue('--f-mono').trim(),
      rootD: root.getPropertyValue('--f-display').trim(), rootB: root.getPropertyValue('--f-body').trim(), rootM: root.getPropertyValue('--f-mono').trim(),
      h1Font: h1 ? getComputedStyle(h1).fontFamily : '', h1Size: h1 ? parseFloat(getComputedStyle(h1).fontSize) : 0, h1H: h1 ? h1.getBoundingClientRect().height : 0,
      h3Font: h3 ? getComputedStyle(h3).fontFamily : '', descCount: sec.querySelectorAll('.tc-desc').length,
      cards: cards.length, empty: sec.querySelectorAll('.toolcard.empty').length, featureOk: !!sec.querySelector('.toolcard.is-feature[data-open="' + feature + '"]'),
      features: sec.querySelectorAll('.toolcard.is-feature').length, art: !!sec.querySelector('.cat-art'), bgLayers: sec.querySelectorAll('.cat-bg > *').length,
      idx: sec.querySelector('.cat-index')?.textContent || '', navColor: nav ? nav.color : '', navBg: nav ? nav.backgroundImage : '', sideBg: getComputedStyle(side).backgroundImage + '|' + getComputedStyle(side).backgroundColor,
      h1Focus: document.activeElement === h1 ? getComputedStyle(h1).outlineStyle : 'not-focused', title: document.title
    };
  }, [cid, info.feature]);
  ok(!m.hidden && m.cat === cid, cid + ': sayfa açıldı, .app[data-cat]=' + cid + ' (' + m.title + ')');
  ok(m.accent === info.accent && m.bg === info.bg, cid + ': kendi paleti (accent ' + m.accent + ', bg ' + m.bg + ')');
  const sameFont = (a, b) => String(a).replace(/['"]/g, '') === String(b).replace(/['"]/g, '');
  ok(m.fD === m.rootD && m.fB === m.rootB && m.fM === m.rootM && sameFont(m.h1Font, m.rootD) && sameFont(m.h3Font, m.rootB), cid + ': yazı tipleri kökle aynı (Instrument Serif başlık + Inter gövde + JetBrains Mono)');
  ok(m.cards === info.cards && m.empty === 0 && m.featureOk && m.features === 1 && m.descCount === info.cards, cid + ': ' + info.cards + ' araç kartı, öne çıkan kart (' + info.feature + '), açıklamalı');
  ok(m.art && m.bgLayers >= 3 && m.idx === info.no, cid + ': özel hero illüstrasyonu + katmanlı arka plan + sıra numarası ' + info.no);
  ok(m.navColor !== '' && m.navBg !== 'none' && m.sideBg !== homeSide, cid + ': kenar çubuğu ve etkin kategori vurgusu kategoriye uyarlanır');
  ok(m.h1Focus === 'none' || m.h1Focus === 'not-focused', cid + ': başlık odak çerçevesi yok (' + m.h1Focus + ')');
  if (info.art !== '.gs-wrap') { await go(pg, 'c-' + cid, 100); ok(await pg.locator('#app-c-' + cid + ' ' + info.art).count() === 1, cid + ': hero görseli DOM’da (' + info.art + ')'); }
  ok(await overflow(pg) === 0, cid + ': 1440px yatay taşma yok');
  /* araç sayfası aynı temayı devralır */
  await go(pg, info.probe, 550);
  const t = await pg.evaluate(([id]) => {
    const app = document.querySelector('#app'); const sec = document.querySelector('#app-' + id); const cs = getComputedStyle(sec); const h1 = sec ? sec.querySelector('h1') : null;
    return { cat: app.dataset.cat || '', accent: cs ? cs.getPropertyValue('--accent').trim().toLowerCase() : '', bg: cs ? cs.getPropertyValue('--bg').trim().toLowerCase() : '', fB: cs ? cs.getPropertyValue('--f-body').trim() : '', visible: sec ? !sec.hidden : false, h1Font: h1 ? getComputedStyle(h1).fontFamily : '', focusOutline: h1 && document.activeElement === h1 ? getComputedStyle(h1).outlineStyle : 'not-focused', sw: document.documentElement.scrollWidth, cw: innerWidth };
  }, [info.probe]);
  ok(t.visible && t.cat === cid && t.accent === info.accent && t.bg === info.bg && t.sw === t.cw, cid + ': araç sayfası (' + info.probe + ') kategori paletini devralır, taşma yok');
  ok(t.fB === baseFonts.b && t.focusOutline !== 'solid', cid + ': araç sayfası ortak fontu korur, başlıkta odak kutusu yok (' + t.focusOutline + ')');
}
/* Home'a dönünce kabuk varsayılan Kovan’a döner */
await go(pg, 'home', 700);
const back = await pg.evaluate(() => { const app = document.querySelector('#app'); const side = getComputedStyle(document.querySelector('.side')); const root = getComputedStyle(document.documentElement); return { cat: app.dataset.cat || '', side: side.backgroundImage + '|' + side.backgroundColor, accent: getComputedStyle(document.querySelector('#app-home')).getPropertyValue('--accent').trim(), rootAccent: root.getPropertyValue('--accent').trim() }; });
ok(back.cat === '' && back.side === homeSide && back.accent === back.rootAccent, 'Home’a dönünce data-cat kalkar, kenar çubuğu ve palet varsayılan Kovan’a döner');
/* hareket: normalde çalışır, kapatınca ve hareket azaltmada durur */
await go(pg, 'c-guvenlik', 500);
ok((await an(pg, '.gs-sweep')) === 'cat-spin' && (await an(pg, '.win-cpu', null)) === 'none', 'hareket açık: güvenlik radarı döner');
await go(pg, 'c-kodlama', 500);
ok((await an(pg, '#app-c-kodlama .cb-rain i')) === 'cat-rain' && (await an(pg, '.cw-caret')) === 'cat-blink', 'hareket açık: kod yağmuru ve imleç yanıp söner');
ok(pg.errs.length === 0, 'StatScan akışı: konsol/sayfa hatası yok ' + pg.errs.slice(0, 2).join(' | '));
await pg.close();

/* 2) hareketi azalt + animasyon anahtarı kapalı */
for (const [label, opt, check] of [
  ['hareketi azalt', { reduced: true }, async (p) => (await an(p, '.gs-sweep')) === 'none' && (await an(p, '.win-die')) === 'none' && (await an(p, '.hx-orbit')) === 'none' && (await an(p, '#app-c-kodlama .cb-rain i')) === 'none' && (await an(p, '.cw-caret')) === 'none' && (await an(p, '.ed-sheet')) === 'none' && (await an(p, '.net-map .route')) === 'none' && (await an(p, '.ut-plate')) === 'none'],
  ['animasyon anahtarı kapalı', { fxOff: true }, async (p) => (await an(p, '.gs-sweep')) === 'none' && (await an(p, '.hx-orbit')) === 'none' && (await an(p, '#app-c-kodlama .cb-rain i')) === 'none' && (await an(p, '.net-map .route')) === 'none']
]) {
  pg = await mk({ width: 1280, height: 860 }, opt);
  for (const cid of Object.keys(CATS)) {
    await go(pg, 'c-' + cid, cid === 'guvenlik' ? 500 : 90);
  }
  /* an() her sayfada yalnız görünür bölümde anlam taşır; son kategori utility kaldı, diğerlerini tekrar gez */
  let all = true;
  for (const [cid, sel, pseudo] of [['guvenlik', '.gs-sweep'], ['windows', '.win-die'], ['oyun', '.hx-orbit'], ['minecraft', '.mc-art .mc-beam'], ['kodlama', '#app-c-kodlama .cb-rain i'], ['kodlama', '.cw-caret'], ['belgeler', '.ed-sheet'], ['internet', '.net-map .route'], ['utility', '.ut-plate']]) {
    await go(pg, 'c-' + cid, 160); if ((await an(pg, sel, pseudo)) !== 'none') all = false;
  }
  ok(all, label + ': sekiz kategorinin süslemeleri ve kod imleci dahil tüm animasyonlar durur');
  await pg.close();
}

/* 3) açık kök tema: koyu kategoriler koyu kalır, açık kategoriler açık kalır, taşma yok */
pg = await mk({ width: 1280, height: 860 }, { light: true });
for (const [cid, info] of Object.entries(CATS)) {
  await go(pg, 'c-' + cid, 260);
  const t = await pg.evaluate(([id]) => { const sec = document.querySelector('#app-c-' + id); const cs = getComputedStyle(sec); return { bg: cs.getPropertyValue('--bg').trim().toLowerCase(), accent: cs.getPropertyValue('--accent').trim().toLowerCase(), dark: cs.colorScheme, sw: document.documentElement.scrollWidth, cw: innerWidth }; }, [cid]);
  ok(t.bg === info.bg && t.accent === info.accent && t.sw === t.cw, cid + ': kök açık temadayken kategori kendi paletini korur (' + t.dark + ')');
}
await pg.close();

/* 4) İngilizce: başlıklar, dizin etiketleri, taşma yok */
pg = await mk({ width: 1440, height: 900 }, { en: true, reduced: true });
const EN = { guvenlik: 'Security tools.', windows: 'Windows tools.', oyun: 'Game tools.', minecraft: 'Minecraft tools.', kodlama: 'Coding tools.', belgeler: 'Document tools.', internet: 'Internet tools.', utility: 'Utility tools.' };
const EN_TOOL = { guvenlik: 'SECURITY INDEX', windows: 'SYSTEM MODULES', oyun: 'GAME INDEX', minecraft: 'BLOCK INDEX', kodlama: 'SOURCE FILES', belgeler: 'EDITORIAL INDEX', internet: 'NETWORK NODES', utility: 'TOOL DRAWER' };
for (const [cid, heading] of Object.entries(EN)) {
  await go(pg, 'c-' + cid, 280);
  const t = await pg.evaluate((id) => { const sec = document.querySelector('#app-c-' + id); return { h1: sec.querySelector('h1').textContent.replace(/\s+/g, ' ').trim(), tk: sec.querySelector('.cat-tools-kicker')?.textContent || '', sw: document.documentElement.scrollWidth, cw: innerWidth }; }, cid);
  ok(t.h1 === heading && t.tk === EN_TOOL[cid] && t.sw === t.cw, 'EN ' + cid + ': "' + t.h1 + '" · ' + t.tk);
}
await pg.close();

/* 5) mobil ve ara genişlik: tüm kategoriler taşmaz, kartlar tek sütun, Windows başlığı bölünmez */
pg = await mk({ width: 390, height: 844 }, { reduced: true });
for (const [cid, info] of Object.entries(CATS)) {
  await go(pg, 'c-' + cid, 300);
  const t = await pg.evaluate(([id]) => { const sec = document.querySelector('#app-c-' + id); const hero = sec.querySelector('.cat-hero'); const h1 = hero.querySelector('h1'); const span = h1.querySelector('span'); const cards = [...sec.querySelectorAll('.toolcard[data-open]')]; const tops = cards.map((c) => Math.round(c.getBoundingClientRect().top)); const cols = getComputedStyle(hero).gridTemplateColumns.split(' ').length; return { sw: document.documentElement.scrollWidth, cw: innerWidth, cols, cards: cards.length, singleCol: new Set(tops).size === cards.length, h1W: h1.getBoundingClientRect().width, spanW: span.getBoundingClientRect().width, spanH: span.getBoundingClientRect().height, fs: parseFloat(getComputedStyle(h1).fontSize), artTop: sec.querySelector('.cat-art').getBoundingClientRect().top, copyBottom: sec.querySelector('.cat-copy').getBoundingClientRect().bottom }; }, [cid]);
  const oneLine = t.spanH < t.fs * 1.6 && t.spanW <= t.h1W + 1;
  if (cid === 'windows') ok(t.sw === t.cw && t.cols === 1 && t.artTop >= t.copyBottom - 2 && oneLine, '390px Windows: tek sütun, başlık "Windows" tek satırda, silikon görseli başlığın altında');
  else ok(t.sw === t.cw && t.cols === 1 && t.artTop >= t.copyBottom - 2, '390px ' + cid + ': tek sütun, hero görseli metnin altında, taşma yok');
  ok(t.cards === info.cards && t.singleCol, '390px ' + cid + ': ' + info.cards + ' kart tek sütun');
}
ok(pg.errs.length === 0, 'mobil: konsol/sayfa hatası yok');
await pg.close();
pg = await mk({ width: 1024, height: 768 }, { reduced: true });
let fit = true; for (const cid of Object.keys(CATS)) { await go(pg, 'c-' + cid, 200); if (await overflow(pg) !== 0) fit = false; }
ok(fit, '1024px: sekiz kategori de yatay taşmaz');
await pg.close();


/* 6) akıcılık: pahalı efekt yok, boşta düzen/stil tazeleme yok */
{
  const ssrc = fs.readFileSync(path.join(ROOT, 'app/theme/statscan.css'), 'utf8');
  ok(!/backdrop-filter/.test(css) && !/filter:\s*(?:blur|drop-shadow)\(/.test(css), 'kategoriler: backdrop-filter / blur filtresi yok');
  const kf = (name) => (css.match(new RegExp('@keyframes ' + name + ' \\{[^\\n]*')) || [''])[0];
  ok(/transform/.test(kf('cat-blip')) && /transform/.test(kf('cat-pipe')) && /opacity/.test(kf('cat-dash')) && /transform/.test(kf('cat-float-t')),
    'kategoriler: blip, pipe, rota ve svg yüzme animasyonları transform/opacity ile çalışır');
  ok(!/backdrop-filter/.test(ssrc) && !/@keyframes ss-(?:blip|wave)[^}]*?(?:box-shadow|stroke-dashoffset)/.test(ssrc),
    'StatScan: backdrop-filter yok; blip ve dalga animasyonları box-shadow/stroke-dashoffset oynatmaz');
  const pg2 = await mk({ width: 1440, height: 900 });
  const cdp = await pg2.context().newCDPSession(pg2);
  await cdp.send('Performance.enable');
  const idle = async (route) => {
    await go(pg2, route, 1500);
    const get = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const a = await get(); await pg2.waitForTimeout(1100); const z = await get();
    return { layout: z.LayoutCount - a.LayoutCount, style: z.RecalcStyleCount - a.RecalcStyleCount };
  };
  const badIdle = [];
  for (const cid of Object.keys(CATS)) { const d = await idle('c-' + cid); if (d.layout > 8 || d.style > 8) badIdle.push(cid + ' L' + d.layout + ' S' + d.style); }
  ok(!badIdle.length, 'boşta sekiz kategori sayfası da düzen/stil tazelemez' + (badIdle.length ? ' (' + badIdle.join(', ') + ')' : ''));
  const ds = await idle('statscan');
  ok(ds.layout <= 8 && ds.style <= 8, 'StatScan boşta düzen/stil tazelemez (L' + ds.layout + ' S' + ds.style + ')');
  await pg2.close();
}

await b.close(); console.log(bad ? '\n' + bad + ' BAŞARISIZ' : '\nTAMAM'); process.exit(bad ? 1 : 0);
