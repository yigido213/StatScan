import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { HTML, loadEngine } from './engine.mjs';

const { qrPayload } = loadEngine();
assert.deepEqual(qrPayload('url', 'example.com:8443/a'), { text: 'https://example.com:8443/a' });
assert.deepEqual(qrPayload('url', 'file:///test'), { error: 'url' });
assert.deepEqual(qrPayload('text', 'ç'.repeat(1001)), { error: 'length' });
assert.deepEqual(qrPayload('wifi', '', { ssid: 'Demo', auth: 'nopass', password: 'ignored' }),
  { text: 'WIFI:T:nopass;S:Demo;;' });

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1680, height: 960 }, offline: true, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(pathToFileURL(HTML).href);
  await page.locator('#toolgrid [data-open="qr"]').click();
  const root = page.locator('#app-qr');
  const field = root.locator('#qr-value');
  const type = root.locator('#qr-type');
  const generate = root.getByRole('button', { name: 'QR kod üret' });
  const preview = root.locator('#qr-preview');
  const input = root.locator('#qr-file');
  const decoded = root.locator('#qr-decoded');
  const waitForRead = async (expected) => {
    await decoded.waitFor();
    assert.equal(await decoded.inputValue(), expected);
  };

  const original = 'Türkçe: Çığ, ışık, şüphe\n第二行 ✨';
  await field.fill(original);
  await generate.click();
  await preview.waitFor();
  const started = page.waitForEvent('download');
  await root.getByRole('button', { name: 'PNG indir' }).click();
  const download = await started;
  assert.equal(download.suggestedFilename(), 'kovan-qr.png');
  const png = await readFile(await download.path());
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  await input.setInputFiles({ name: 'qr.png', mimeType: 'image/png', buffer: png });
  await waitForRead(original);

  await type.selectOption('wifi');
  await root.locator('#qr-ssid').fill('Kovan;Lab');
  await root.locator('#qr-password').fill('a"bc:d,e\\!');
  await root.locator('#qr-hidden').check();
  await generate.click();
  const image = await preview.evaluate((source) => {
    const rotated = document.createElement('canvas');
    rotated.width = source.height;
    rotated.height = source.width;
    const ctx = rotated.getContext('2d');
    ctx.translate(rotated.width, 0);
    ctx.rotate(Math.PI / 2);
    ctx.filter = 'invert(100%)';
    ctx.drawImage(source, 0, 0);
    return rotated.toDataURL().split(',')[1];
  });
  await root.locator('.cv-drop').evaluate((drop, base64) => {
    const data = new DataTransfer();
    const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
    data.items.add(new File([bytes], 'wifi.png', { type: 'image/png' }));
    drop.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: data }));
  }, image);
  await waitForRead('WIFI:T:WPA;S:Kovan\\;Lab;P:a\\"bc\\:d\\,e\\\\!;H:true;;');
  assert.match(await root.locator('#qr-read-status').textContent(), /Wi-Fi/);

  await type.selectOption('url');
  await field.fill('example.com/kayıt');
  await generate.click();
  const link = await preview.evaluate((source) => source.toDataURL().split(',')[1]);
  await page.evaluate((base64) => {
    const data = new DataTransfer();
    const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
    data.items.add(new File([bytes], 'link.png', { type: 'image/png' }));
    document.body.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, clipboardData: data }));
  }, link);
  await waitForRead('https://example.com/kay%C4%B1t');
  assert.ok(page.url().endsWith('#/qr'));

  await field.fill('mailto:deneme@example.com');
  await generate.click();
  await preview.waitFor({ state: 'hidden' });
  assert.match(await root.locator('#qr-create-status').textContent(), /HTTP veya HTTPS/);
  const empty = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1]);
  await input.setInputFiles({ name: 'blank.png', mimeType: 'image/png', buffer: Buffer.from(empty, 'base64') });
  await root.getByText('Görselde QR kod bulunamadı.').waitFor();
  assert.deepEqual(errors, []);
  console.log('OK · offline QR PNG, Unicode, inverted rotated Wi-Fi, clipboard and navigation');
} finally {
  await browser.close();
}
