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

  const inner = zipStore([['docs/readme.txt', 'nested content']]);
  const fixture = zipStore([
    ['portable.txt', 'portable content'],
    ['launcher.jar', inner],
    ...Array.from({ length: 6 }, (_, i) => ['folder-' + (i + 1) + '/file.txt', 'fixture'])
  ]);
  await page.locator('#file').setInputFiles({ name: 'outer.zip', mimeType: 'application/zip', buffer: Buffer.from(fixture) });
  await page.getByRole('tab', { name: 'Arşiv Ağacı' }).click();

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
  await root.click();
  await left.waitFor({ state: 'hidden' });
  await page.setViewportSize({ width: 530, height: 760 });
  await root.click();
  await left.waitFor();
  const overflow = await view.locator('.archive-map').evaluate(el =>
    el.scrollWidth > el.clientWidth && el.getBoundingClientRect().right <= innerWidth);
  assert.equal(overflow, true);
  assert.deepEqual(errors, []);
  console.log('Archive graph: collapsed root, click-to-branch, dotted edges, paging, search, download and narrow viewport passed');
} finally {
  await browser.close();
}
