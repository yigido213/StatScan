import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { HTML, loadEngine } from './engine.mjs';

const { mcReadCrashReport } = loadEngine();
const log = [
  '[17:20:01] [main/INFO]: Missing mandatory dependencies: resolved',
  "- Mod 'Example' (example) 1.0 requires any version of library, which is missing!",
  "- Mod 'Example' (example) 1.0 requires version 2 of library, but only the wrong version is present: 1!",
  "- Mod 'Example' (example) 1.0 requires version 21 or later of 'OpenJDK' (java), but only the wrong version is present: 17!",
  'Caused by: java.lang.UnsupportedClassVersionError: class file version 65.0',
  '-- MOD example --',
  'Failure message: <b>literal</b>',
  'Suspected Mods: None',
  "Mod 'Optional' (optional) recommends extra, which is missing!"
].join('\r\n');
const result = mcReadCrashReport(log);
assert.deepEqual(Object.values(result.findings).map((entries) => entries.map(({ line }) => line)),
  [[2, 3], [4, 5], [6, 7]]);
const repeated = '[12:12:12] [main/ERROR]: Missing mandatory dependencies: demo\n';
assert.equal(mcReadCrashReport(repeated.repeat(20)).findings.dependency.length, 1);
const longLog = Array.from({ length: 20 }, (_, i) => 'Mod File: mod-' + i + '.jar').join('\n');
assert.equal(mcReadCrashReport(longLog).findings.mod.length, 12);
assert.equal(mcReadCrashReport(longLog).limited, true);
assert.equal(mcReadCrashReport("Could not execute entrypoint stage 'main', provided by 'example' at 'demo.Main'!").findings.mod.length, 1);
assert.equal(mcReadCrashReport('[11:20:00] [main/ERROR]: Mixin apply for mod example failed Mixin [demo.json] from mod example FAILED').findings.mod.length, 1);

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const url = pathToFileURL(HTML).href;
  await page.goto(url);
  await page.locator('#toolgrid [data-open="mccrash"]').click();
  const root = page.locator('#app-mccrash');
  await root.waitFor({ state: 'visible' });
  const encoded = Buffer.from(log);
  const chooser = page.waitForEvent('filechooser');
  await root.getByRole('button', { name: 'Rapor seç' }).click();
  await (await chooser).setFiles({ name: 'latest.log', mimeType: 'text/plain', buffer: encoded });
  const evidence = root.locator('pre');
  await evidence.last().waitFor();
  assert.equal(await evidence.count(), 6);
  assert.match(await root.innerText(), /Satır 2/);
  assert.equal(await root.locator('pre b').count(), 0);
  assert.match(await evidence.last().innerText(), /<b>literal<\/b>/);
  await page.setViewportSize({ width: 390, height: 750 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);

  await root.locator('.cv-drop').evaluate((zone) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['A normal startup'], 'clean.txt', { type: 'text/plain' }));
    zone.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer }));
  });
  const status = root.getByRole('status');
  await status.getByText('Bu raporda tanınan bir hata satırı bulunamadı.').waitFor();
  assert.equal(await evidence.count(), 0);
  const input = root.locator('input');
  await input.setInputFiles({ name: 'oversize.log', mimeType: 'text/plain', buffer: Buffer.alloc(8 * 1024 * 1024 + 1) });
  await status.getByText('Rapor 8 MiB sınırını aşıyor.').waitFor();

  await page.evaluate(() => localStorage.setItem('kovan.lang', 'en'));
  await page.goto(url + '#/c-minecraft');
  await page.reload();
  await page.locator('#app-c-minecraft [data-open="mccrash"]').getByText('Crash Report Reader').click();
  await root.getByRole('heading', { name: /Crash Report Reader/ }).waitFor();
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Mod File: demo.jar', 'utf16le')]);
  await input.setInputFiles({ name: 'crash.txt', mimeType: 'text/plain', buffer: utf16 });
  await root.getByText('Line 1', { exact: true }).waitFor();
  assert.match(await root.innerText(), /Mod named in the report/);
  assert.deepEqual(errors, []);
  console.log('OK · Minecraft crash reader parser and UI');
} finally {
  await browser.close();
}
