import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { HTML } from './engine.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { createHost } = require('../../app/desktop/host.js');
const host = createHost({ service: {} }).handlers;
const frame = { senderFrame: { detached: false, parent: null } };
assert.deepEqual(await host['ocr:recognize']({}, [], 'eng', 'auto'), { error: 'request' });
assert.deepEqual(await host['ocr:recognize'](frame, [], 'eng', 'auto'), { error: 'request' });

const samples = [
  { name: 'Turkish UI', lang: 'tur', font: '23px Segoe UI', lines: ['Güncelleme başarıyla tamamlandı.', 'İşlem geçmişi ve çözüm önerileri'] },
  { name: 'Dark UI', lang: 'mixed', font: '19px Segoe UI', bg: '#202327', fg: '#c8d1e2', lines: ['Güvenlik denetimi tamamlandı.', 'Open the scan report to view details.'] },
  { name: 'Small UI', lang: 'mixed', font: '13px Segoe UI', bg: '#252027', fg: '#b6a8b0', lines: ['Öğe seçili: 3 dosya', 'Sürüm 2.7.14 — Ayarları aç'] },
  { name: 'English monospace', lang: 'eng', font: '18px Consolas', fg: '#222', lines: ['Total files: 128', 'Update complete. No errors found.', 'Build version: 0.6.4'] },
  { name: 'Turkish diacritics', lang: 'tur', font: 'bold 26px Arial', lines: ['Çığ, şüphe, ölçüm, ışık, özgürlük', 'Öğrenci günlük çalışmasını bitirdi.'] },
  { name: 'Low contrast', lang: 'mixed', font: '17px Segoe UI', bg: '#eee9e7', fg: '#746d6b', lines: ['Klasör eşitleme duraklatıldı.', 'Click Resume to continue.'] }
];
function normalized(text) {
  return text.normalize('NFC').replace(/\s+/gu, ' ').trim();
}
function distance(left, right) {
  let row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 0; i < left.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < right.length; j++) {
      next.push(Math.min(row[j + 1] + 1, next[j] + 1, row[j] + Number(left[i] !== right[j])));
    }
    row = next;
  }
  return row.at(-1);
}
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.exposeFunction('recognizeInTestHost', (images, language, layout) =>
    host['ocr:recognize'](frame, images.map((bytes) => Uint8Array.from(bytes)), language, layout));
  await page.addInitScript(() => {
    window.statscanHost = { desktop: true,
      ocrRecognize: (images, language, layout) => window.recognizeInTestHost(images.map((image) => Array.from(image)), language, layout) };
  });
  const url = pathToFileURL(HTML).href;
  await page.goto(url);
  await page.locator('#toolgrid [data-open="ocr"]').click();
  const root = page.locator('#app-ocr');
  await root.waitFor({ state: 'visible' });
  let edits = 0;
  let characters = 0;
  for (const sample of samples) {
    const png = await page.evaluate(({ bg, fg, font, lines }) => {
      const canvas = document.createElement('canvas');
      canvas.width = 560;
      canvas.height = 45 + lines.length * 35;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = bg || 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = fg || '#121212';
      ctx.font = font;
      lines.forEach((line, i) => ctx.fillText(line, 14, 31 + i * 35));
      return canvas.toDataURL().split(',')[1];
    }, sample);
    await root.locator('#ocr-language').selectOption(sample.lang);
    await root.locator('#ocr-file').setInputFiles({ name: 'example.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await root.getByRole('button', { name: 'Metni çıkar' }).click();
    await page.waitForFunction(() => !document.querySelector('#app-ocr .cv-primary').disabled, undefined, { timeout: 100_000 });
    const expected = normalized(sample.lines.join('\n'));
    const actual = normalized(await root.locator('#ocr-text').inputValue());
    const count = distance(expected, actual);
    console.log(sample.name + ': ' + count + ' edits / ' + expected.length + ' characters' +
      (count ? ' · ' + actual + ' · ' + await root.getByRole('status').textContent() : ''));
    assert.ok(actual, await root.getByRole('status').textContent());
    edits += count;
    characters += expected.length;
  }
  console.log((100 * (1 - edits / characters)).toFixed(2) + '% character accuracy · ' + samples.length + ' rendered screenshots');
  assert.ok(edits / characters <= 0.05, 'Synthetic screenshot character error rate should stay at or below 5%');
  const preview = root.locator('#ocr-preview');
  const crop = await preview.boundingBox();
  await page.mouse.move(crop.x + crop.width * 0.012, crop.y + crop.height * 0.075);
  await page.mouse.down();
  await page.mouse.move(crop.x + crop.width * 0.54, crop.y + crop.height * 0.36, { steps: 8 });
  await page.mouse.up();
  await root.getByRole('button', { name: 'Metni çıkar' }).click();
  await page.waitForFunction(() => !document.querySelector('#app-ocr .cv-primary').disabled, undefined, { timeout: 100_000 });
  assert.equal(normalized(await root.locator('#ocr-text').inputValue()), samples.at(-1).lines[0]);
  await root.getByRole('button', { name: 'Tüm görseli kullan' }).click();
  await page.setViewportSize({ width: 390, height: 750 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await root.getByRole('button', { name: 'Görseli temizle' }).click();
  assert.equal(await root.locator('#ocr-text').inputValue(), '');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
