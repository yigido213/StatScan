import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { HTML } from './engine.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1680, height: 960 }, reducedMotion: 'reduce' });
  await page.addInitScript(() => { window.statscanHost = { ocrRecognize: async () => ({ text: 'Örnek sonuç' }) }; });
  const url = pathToFileURL(HTML).href;
  await page.goto(url + '#/ocr');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 590;
    return canvas.toDataURL().split(',')[1];
  });
  await page.locator('#ocr-file').setInputFiles({ name: 'example.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.locator('#app-ocr .cv-primary').click();
  await page.waitForFunction(() => document.querySelector('#ocr-text').value === 'Örnek sonuç');
  const ocr = await page.evaluate(() => {
    const stage = document.querySelector('.kstage').getBoundingClientRect();
    const panel = document.querySelector('.ocr-result').getBoundingClientRect();
    const input = document.querySelector('#ocr-preview').getBoundingClientRect();
    return { width: stage.width, gapRight: stage.right - panel.right, imageWidth: input.width, outputWidth: panel.width, sideBySide: panel.left > input.right };
  });
  assert.ok(ocr.sideBySide && ocr.gapRight <= 40 && ocr.imageWidth + ocr.outputWidth > ocr.width * 0.85, JSON.stringify(ocr));
  console.log('OCR at 1680px:', ocr);

  const routes = await page.locator('.kstage > .kv').evaluateAll((sections) => sections.map((section) => section.id.slice(4)).filter((id) => !['admin', 'notes', 'chess'].includes(id)));
  for (const width of [1920, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of routes) {
      await page.evaluate((id) => { location.hash = '#/' + id; }, route);
      const section = page.locator('#app-' + route);
      await section.waitFor({ state: 'visible', timeout: 5000 });
      const result = await section.evaluate((el) => {
        const stage = el.parentElement.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        return { fraction: box.width / stage.width, overflow: document.documentElement.scrollWidth - innerWidth };
      });
      assert.ok(result.fraction > .97, route + ': width at ' + width + ' ' + JSON.stringify(result));
      assert.ok(result.overflow <= 1, route + ': overflow at ' + width + ' ' + JSON.stringify(result));
    }
    console.log(routes.length + ' tool/category routes fit at ' + width + 'px');
  }
  await page.evaluate(() => { location.hash = '#/ocr'; });
  await page.locator('#app-ocr').waitFor();
  assert.ok(await page.evaluate(() => document.querySelector('.ocr-result').getBoundingClientRect().top >
    document.querySelector('#ocr-preview').getBoundingClientRect().bottom));
  await page.evaluate(() => { location.hash = '#/qr'; });
  await page.locator('#app-qr').waitFor();
  assert.equal(await page.locator('#app-qr .kv-workspace').evaluate((el) =>
    getComputedStyle(el).gridTemplateColumns.split(' ').length), 1);
  console.log('OK · the OCR and QR panels stack on narrow windows');
} finally {
  await browser.close();
}
