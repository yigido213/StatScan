import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { HTML } from './engine.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { createHost } = require('../../app/desktop/host.js');
const { inspectFileHolders } = require('../../app/desktop/file-holder.js');
assert.equal(process.platform, 'win32', 'This integration test requires Windows');
const dir = await mkdtemp(path.join(os.tmpdir(), 'kovan-file-holder-'));
const file = path.join(dir, 'Açık dosya [test].txt');
await writeFile(file, 'test');
const program = [
  "$ErrorActionPreference='Stop'",
  '$f=[IO.File]::Open($env:KOVAN_LOCK_TEST,[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)',
  'try { Write-Output READY; Start-Sleep -Seconds 60 } finally { $f.Dispose() }'
].join('; ');
let child;
let browser;
try {
  child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', program], {
    env: { ...process.env, KOVAN_LOCK_TEST: file }, windowsHide: true
  });
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Lock fixture timed out')), 10000);
    child.once('error', (error) => { clearTimeout(timeout); reject(error); });
    child.once('exit', (code) => { clearTimeout(timeout); reject(new Error('Lock fixture exited: ' + code)); });
    child.stdout.on('data', (data) => {
      if (String(data).includes('READY')) {
        clearTimeout(timeout);
        resolve();
      }
    });
  });
  assert.ok((await inspectFileHolders(file)).some((holder) => holder.pid === child.pid));

  let pick = file;
  const host = createHost({ service: {}, chooseFileHolder: async () => pick }).handlers;
  const frame = { senderFrame: { detached: false, parent: null } };
  const scan = (value) => host['fileholder:scan'](frame, value);
  assert.deepEqual(await host['fileholder:scan']({}, true), { error: 'request' });
  assert.deepEqual(await scan(file), { error: 'request' });
  assert.deepEqual(await scan(false), { error: 'no-file' });
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 780 } });
  await page.exposeFunction('testFileHolder', scan);
  await page.addInitScript(() => { window.statscanHost = { fileHolderScan: (pick) => window.testFileHolder(pick) }; });
  await page.goto(pathToFileURL(HTML).href);
  await page.locator('#toolgrid [data-open="file-holder"]').click();
  const root = page.locator('#app-file-holder');
  await root.getByRole('button', { name: 'Dosya seç' }).click();
  await root.getByText('PID ' + child.pid, { exact: true }).waitFor({ timeout: 20000 });
  assert.match(await root.innerText(), /Açık dosya \[test\]\.txt/);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

  const exited = once(child, 'exit');
  child.kill();
  await exited;
  await root.getByRole('button', { name: 'Yeniden kontrol et' }).click();
  await root.getByText('Windows bu dosyayı kullanan bir uygulama bildirmedi.').waitFor({ timeout: 20000 });
  pick = null;
  await root.getByRole('button', { name: 'Dosya seç' }).click();
  await root.getByText('Windows bu dosyayı kullanan bir uygulama bildirmedi.').waitFor();
  console.log('OK · Windows Restart Manager found a real lock; UI recheck cleared it after closing the fixture');
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }
  await browser?.close();
  await unlink(file);
  await rmdir(dir);
}
