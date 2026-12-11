import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { zipStore } from './zipw.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.STATSCAN_PLAYWRIGHT || 'playwright');
const browser = await chromium.launch({ channel: process.env.STATSCAN_BROWSER_CHANNEL });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(new URL('../../app/StatScan.html#/statscan', import.meta.url).href);

  const inner = zipStore([
    ['docs/readme.txt', 'nested content'],
    ['docs/a/b/c/d/e/f/tall.txt', 'deep branch']
  ]);
  const fixture = zipStore([
    ['portable.txt', 'portable content'],
    ['launcher.jar', inner],
    ...Array.from({ length: 6 }, (_, i) => ['folder-' + (i + 1) + '/file.txt', 'fixture'])
  ]);
  async function scanFixture() {
    await page.locator('#file').setInputFiles({ name: 'outer.zip', mimeType: 'application/zip', buffer: Buffer.from(fixture) });
    await page.getByRole('tab', { name: 'Arşiv Ağacı' }).click();
  }
  await scanFixture();

  const view = page.locator('#view-archive');
  const node = name => view.getByRole('button', { name, exact: true });
  const root = node('outer.zip');
  const left = node('portable.txt');
  const right = node('launcher.jar');
  const search = view.getByRole('searchbox');

  await root.waitFor();
  assert.equal(await root.getAttribute('aria-expanded'), 'false');
  assert.equal(await left.isVisible(), false);
  await root.click();
  await left.waitFor();
  assert.equal(await root.getAttribute('aria-expanded'), 'true');

  const [a, b, c] = await Promise.all([root.boundingBox(), left.boundingBox(), right.boundingBox()]);
  assert.ok(b.y > a.y + a.height);
  assert.ok(Math.abs(b.y - c.y) <= 1 && c.x > b.x + b.width);
  const edge = await left.evaluate(el => {
    const style = getComputedStyle(el.parentElement, '::before');
    return { line: style.borderInlineStartStyle, tip: getComputedStyle(el.parentElement, '::after').borderTopStyle };
  });
  assert.deepEqual(edge, { line: 'dotted', tip: 'solid' });
  assert.equal(await node('folder-5').isVisible(), false);
  await view.getByRole('button', { name: 'Sonraki arşiv dalları' }).click();
  await node('folder-5').waitFor();
  await view.getByRole('button', { name: 'Önceki arşiv dalları' }).click();
  await left.waitFor();

  await right.click();
  await node('docs').click();
  await node('readme.txt').waitFor();
  await search.fill('readme.txt');
  await node('readme.txt').waitFor();
  await view.getByRole('button', { name: 'portable.txt', exact: true }).waitFor({ state: 'hidden' });
  assert.equal(await root.getAttribute('aria-expanded'), 'true');
  await node('readme.txt').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    view.getByRole('button', { name: 'İndirilenler’e kaydet' }).click()
  ]);
  assert.equal(download.suggestedFilename(), 'readme.txt');
  assert.equal(await readFile(await download.path(), 'utf8'), 'nested content');

  await search.fill('');
  await left.waitFor();
  const listView = node('Liste');
  const graphView = node('Grafik');
  await listView.click();
  assert.equal(await listView.getAttribute('aria-pressed'), 'true');
  assert.equal(await node('readme.txt').getAttribute('aria-pressed'), 'true');
  assert.equal(await view.locator('.archive-file-details h3').textContent(), 'readme.txt');
  const [listLeft, listRight] = await Promise.all([left.boundingBox(), right.boundingBox()]);
  assert.ok(listRight.y > listLeft.y + listLeft.height);
  assert.ok(Math.abs(listLeft.x - listRight.x) < 35);
  const listClose = node('Arşiv dalını kapat launcher.jar');
  await listClose.click();
  await node('readme.txt').waitFor({ state: 'hidden' });
  await node('Arşiv dalını aç launcher.jar').click();
  await node('readme.txt').waitFor();
  await node('folder-5').click();
  await graphView.click();
  assert.equal(await graphView.getAttribute('aria-pressed'), 'true');
  assert.equal(await node('folder-5').getAttribute('aria-pressed'), 'true');
  await view.getByRole('button', { name: 'Önceki arşiv dalları' }).click();
  await left.waitFor();
  await root.click();
  await left.waitFor({ state: 'hidden' });
  await page.setViewportSize({ width: 530, height: 760 });
  await root.click();
  await left.waitFor();
  const canvas = view.locator('.archive-map');
  const overflow = await canvas.evaluate(el =>
    el.scrollWidth > el.clientWidth && el.getBoundingClientRect().right <= innerWidth);
  assert.equal(overflow, true);
  for (const folder of ['a', 'b', 'c', 'd', 'e', 'f']) await node(folder).click();
  await node('tall.txt').waitFor();
  await canvas.evaluate(el => el.scrollTo(0, 0));
  const box = await canvas.boundingBox();
  const x = box.x + box.width - 30;
  const y = box.y + 160;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 130, y - 100, { steps: 4 });
  assert.equal(await canvas.getAttribute('data-panning'), '');
  const scroll = await canvas.evaluate(el => [el.scrollLeft, el.scrollTop]);
  assert.ok(scroll[0] >= 120 && scroll[1] >= 90);
  await page.mouse.up();
  assert.equal(await canvas.getAttribute('data-panning'), null);

  await canvas.evaluate(el => {
    el.scrollIntoView({ block: 'center' });
    el.scrollTop = 0;
    const card = el.querySelector('.archive-roots .archive-name').getBoundingClientRect();
    el.scrollLeft += card.left + card.width / 2 - el.getBoundingClientRect().left - el.clientWidth / 2;
  });
  const rootBox = await root.boundingBox();
  assert.equal(await root.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
  }), true);
  await page.mouse.move(rootBox.x + rootBox.width / 2, rootBox.y + rootBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(rootBox.x + rootBox.width / 2 - 26, rootBox.y + rootBox.height / 2, { steps: 4 });
  await page.mouse.up();
  assert.equal(await root.getAttribute('aria-expanded'), 'true');
  await root.click();
  await left.waitFor({ state: 'hidden' });
  await root.click();
  await left.waitFor();

  await listView.click();
  await page.reload();
  await scanFixture();
  await root.waitFor();
  assert.equal(await listView.getAttribute('aria-pressed'), 'true');
  await node('Arşiv dalını aç outer.zip').click();
  await left.waitFor();
  assert.deepEqual(errors, []);
  console.log('Archive views: graph geometry, list layout, state across views, persistence, two-axis drag, search and download passed');
} finally {
  await browser.close();
}
