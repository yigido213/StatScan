import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { HTML } from './engine.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { createHost } = require('../../app/desktop/host.js');
const requests = [];
let reply;
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const data = JSON.parse(Buffer.concat(chunks));
  requests.push({ url: req.url, data });
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ choices: [reply] }));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const assistant = { ready: async () => ({ base: 'http://127.0.0.1:' + server.address().port }) };
const host = createHost({ service: {}, assistant }).handlers;
const frame = { senderFrame: { parent: null, detached: false } };
const translate = (...args) => host['ocr:translate'](frame, ...args);
assert.deepEqual(await translate('text', 'de'), { error: 'request' });
assert.deepEqual(await translate('a'.repeat(12289), 'tr'), { error: 'length' });
assert.deepEqual(await host['ocr:translate']({}, 'text', 'tr'), { error: 'request' });
assert.equal(requests.length, 0);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1680, height: 960 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const source = 'The file is ready.\nSize: 12 GB';
  await page.exposeFunction('testTranslate', translate);
  await page.addInitScript((text) => {
    window.statscanHost = { ocrRecognize: async () => ({ text }), ocrTranslate: (...args) => window.testTranslate(...args) };
  }, source);
  const url = pathToFileURL(HTML).href;
  await page.goto(url);
  await page.locator('#side-nav [data-route="c-utility"]').click();
  await page.locator('#app-c-utility [data-open="translater"]').click();
  const root = page.locator('#app-translater');
  const file = root.locator('#translater-file');
  const target = root.locator('#translater-target');
  const output = root.locator('#translater-translated');
  const original = root.locator('#translater-text');
  const inputImage = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1]);
  const upload = { name: 'example.png', mimeType: 'image/png', buffer: Buffer.from(inputImage, 'base64') };
  assert.equal(await target.inputValue(), 'tr');

  reply = { finish_reason: 'stop', message: { content: 'Dosya hazır.\nBoyut: 12 GB' } };
  await file.setInputFiles(upload);
  await output.waitFor();
  assert.equal(await output.inputValue(), reply.message.content);
  assert.equal(await original.inputValue(), source);
  assert.equal(requests[0].url, '/v1/chat/completions');
  assert.equal(requests[0].data.stream, false);
  assert.equal(requests[0].data.chat_template_kwargs.enable_thinking, false);
  assert.match(requests[0].data.messages[0].content, /into Turkish/);
  assert.equal(requests[0].data.messages[1].content, source);

  await target.selectOption('en');
  await output.waitFor({ state: 'hidden' });
  reply = { finish_reason: 'length', message: { content: 'Partial translation' } };
  await root.getByRole('button', { name: 'Metni çevir', exact: true }).click();
  await root.getByText(/Çeviri için metin çok uzun/).waitFor();
  assert.equal(await original.inputValue(), source);
  await output.waitFor({ state: 'hidden' });

  await original.fill('Dosya hazır.');
  reply = { finish_reason: 'stop', message: { content: 'The file is ready.' } };
  await root.getByRole('button', { name: 'Metni çevir', exact: true }).click();
  await output.waitFor();
  assert.match(requests.at(-1).data.messages[0].content, /into English/);
  assert.equal(requests.at(-1).data.messages[1].content, 'Dosya hazır.');
  await page.reload();
  assert.equal(await target.inputValue(), 'en');

  await page.evaluate(() => { location.hash = '#/ocr'; });
  const ocr = page.locator('#app-ocr');
  await ocr.locator('#ocr-file').setInputFiles(upload);
  await ocr.getByRole('button', { name: 'Metni çıkar', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#ocr-text').value);
  assert.equal(await ocr.locator('#ocr-text').inputValue(), source);
  assert.equal(requests.length, 3);
  assert.deepEqual(errors, []);
  console.log('OK · Utility route, automatic translation, retry, source retention and OCR separation');
} finally {
  await browser.close();
  server.close();
}
