import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, utimes, mkdir, unlink, rmdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { HTML } from './engine.mjs';

const require = createRequire(import.meta.url);
const { createHost } = require('../../app/desktop/host.js');
const { chromium } = require('playwright');
const dir = await mkdtemp(path.join(os.tmpdir(), 'kovan-archive-'));
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==';
const old = path.join(dir, 'first.png');
const recent = path.join(dir, 'latest.PNG');
const written = [], revealed = [], trashed = [];
let allowDelete = false;
const confirm = async () => allowDelete;
const native = { isEmpty: () => false, getSize: () => ({ width: 1, height: 1 }), toDataURL: () => png };
const host = createHost({
  service: {},
  screenshots: { directory: dir, nativeImage: { createFromPath: () => native }, confirm,
    writeImage: (image) => written.push(image), reveal: (file) => revealed.push(file),
    trash: async (file) => { trashed.push(file); await unlink(file); } }
}).handlers;
const frame = { senderFrame: { detached: false, parent: null } };
const call = (route, ...args) => host['screenshots:' + route](frame, ...args);
await writeFile(old, 'old-image');
await utimes(old, 1, 1);
await writeFile(recent, 'new-image');
await writeFile(path.join(dir, 'readme.txt'), 'text');
await mkdir(path.join(dir, 'not-an-image.png'));
const firstList = await call('list');
assert.deepEqual(firstList.items.map(({ name }) => name), ['latest.PNG', 'first.png']);
const id = firstList.items[0].id;
assert.deepEqual(await host['screenshots:list']({}), { error: 'request' });
assert.deepEqual(await call('act', dir + '/latest.PNG', 'trash', 'tr'), { error: 'missing' });
assert.deepEqual(await call('act', id, 'trash', 'tr'), { cancelled: true });
assert.equal(trashed.length, 0);
await writeFile(recent, 'new pixels');
assert.deepEqual(await call('act', id, 'reveal'), { error: 'missing' });

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1680, height: 920 }, reducedMotion: 'reduce' });
  await page.exposeFunction('testArchive', call);
  await page.addInitScript(() => {
    window.statscanHost = {
      screenshotArchiveList: () => window.testArchive('list'),
      screenshotArchiveImage: (...args) => window.testArchive('image', ...args),
      screenshotArchiveAct: (...args) => window.testArchive('act', ...args)
    };
  });
  await page.goto(pathToFileURL(HTML).href);
  await page.locator('#toolgrid [data-open="screenshot-archive"]').click();
  const root = page.locator('#app-screenshot-archive');
  await root.getByText('2 ekran görüntüsü', { exact: true }).waitFor();
  assert.equal(await root.locator('.ss-folder').textContent(), dir);
  const latest = root.locator('.ss-archive-card').first();
  await latest.click();
  await root.locator('#ss-archive-preview').waitFor();
  assert.equal(await root.locator('#ss-archive-name').textContent(), 'latest.PNG');
  const positions = await root.evaluate((el) => [
    el.querySelector('.ss-archive-cards').getBoundingClientRect().right,
    el.querySelector('.ss-archive-side').getBoundingClientRect().left
  ]);
  assert.ok(positions[0] < positions[1]);
  await root.getByRole('button', { name: 'Panoya kopyala' }).click();
  await root.getByText('Görsel panoya kopyalandı.').waitFor();
  assert.deepEqual(written, [native]);
  await root.getByRole('button', { name: 'Dosya konumunu aç' }).click();
  await root.getByText('Dosya konumu açıldı.').waitFor();
  assert.deepEqual(revealed, [recent]);
  allowDelete = true;
  await root.getByRole('button', { name: 'Sil', exact: true }).click();
  await root.getByText('1 ekran görüntüsü', { exact: true }).waitFor();
  await root.locator('#ss-archive-preview').waitFor({ state: 'hidden' });
  assert.deepEqual(trashed, [recent]);

  await writeFile(path.join(dir, 'new-capture.png'), 'image');
  await root.getByRole('button', { name: /new-capture\.png/ }).waitFor({ timeout: 7000 });
  await page.setViewportSize({ width: 390, height: 780 });
  await root.getByRole('button', { name: /new-capture\.png/ }).click();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  console.log('OK · archive order, preview, clipboard, file location, recycle flow, live refresh and narrow layout');
} finally {
  await browser.close();
  for (const file of ['first.png', 'latest.PNG', 'new-capture.png', 'readme.txt']) {
    await unlink(path.join(dir, file)).catch(() => {});
  }
  await rmdir(path.join(dir, 'not-an-image.png'));
  await rmdir(dir);
}
