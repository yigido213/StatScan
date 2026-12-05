import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { HTML } from './engine.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { createHost } = require('../../app/desktop/host.js');
const { createMcServerManager, validName, launchArgs } = require('../../app/desktop/mc-server-manager.js');
const scratch = await mkdtemp(path.join(os.tmpdir(), 'kovan-server-test-'));
const root = path.join(scratch, 'Worlds');
const dataDir = path.join(scratch, 'data');
const java = path.join(scratch, 'java.exe');
const launches = [];
const events = [];
let acceptDelete = false;
let stopCode = 0;
const options = {
  defaultRoot: root, dataDir, chooseRoot: async () => root, reveal: () => {},
  confirm: async ({ message }) => {
    assert.match(message, /Üçüncü.*Geri Dönüşüm Kutusu/);
    return acceptDelete;
  },
  trash: (directory) => {
    assert.equal(directory, path.join(root, 'Üçüncü'));
    return rename(directory, path.join(scratch, 'trashed-server'));
  },
  catalog: {
    versions: async () => ['26.3', '1.21.1'],
    resolve: async (_type, version) => ({ java: 25, version, asset: { url: 'fixture' } })
  },
  resolveJava: async () => java,
  fetchAsset: async (_asset, file) => writeFile(file, 'fixture', { flag: 'wx' }),
  spawnServer: (command, args, opts) => {
    launches.push({ command, args, opts });
    events.push('spawn');
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin.on('data', (data) => {
      assert.equal(String(data), 'stop\n');
      setImmediate(() => {
        events.push('close');
        child.emit('close', stopCode);
      });
    });
    const launch = launches.length;
    setImmediate(() => child.stdout.write('[Server thread/INFO]: Done (0.2s)! Launch ' + launch + '\n'));
    return child;
  },
  totalMemory: 8 * 1024 ** 3
};

let browser;
try {
  assert.equal(validName('../Outside'), false);
  assert.equal(validName('CON.txt'), false);
  assert.equal(validName('Türkçe Dünya'), true);
  assert.deepEqual(launchArgs({ type: 'neoforge', launch: 'forge-args', build: '26.3.0.119', min: 512, max: 2048 }),
    ['-Xms512M', '-Xmx2048M', '@libraries/net/neoforged/neoforge/26.3.0.119/win_args.txt', 'nogui']);
  const m = createMcServerManager(options);
  const profile = { name: 'Türkçe Dünya', version: '26.3', type: 'paper', min: 1024, max: 2048, lan: false, acceptEula: true };
  assert.deepEqual(await m.install({ ...profile, acceptEula: false }), { error: 'input' });
  assert.deepEqual(await m.install({ ...profile, min: 4096 }), { error: 'input' });
  assert.deepEqual(await m.install({ ...profile, max: 9999 }), { error: 'memory' });
  assert.deepEqual(await m.browse(), { ok: true });
  assert.deepEqual(await m.install(profile), { ok: true });
  assert.deepEqual(await m.install(profile), { error: 'exists' });
  const folder = path.join(root, profile.name);
  assert.equal(await readFile(path.join(folder, 'eula.txt'), 'utf8'), 'eula=true\n');
  assert.match(await readFile(path.join(folder, 'start.bat'), 'utf8'), /"-Xms1024M" "-Xmx2048M" "-jar" "server\.jar"/);
  const props = await readFile(path.join(folder, 'server.properties'), 'utf8');
  assert.match(props, /motd=T\\u00fcrk\\u00e7e D\\u00fcnya/);
  assert.match(props, /server-ip=127\.0\.0\.1/);
  assert.deepEqual(await m.install({ ...profile, name: 'İkinci Dünya', type: 'fabric', lan: true }), { ok: true });
  assert.equal((await createMcServerManager(options).state()).profiles.length, 2);
  assert.deepEqual(await m.remove('../Outside'), { error: 'profile' });
  assert.deepEqual(await m.restart(profile.name), { error: 'not-running' });
  await m.start(profile.name);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(await m.remove(profile.name), { error: 'active-delete' });
  stopCode = 1;
  assert.deepEqual(await m.restart(profile.name), { error: 'restart' });
  assert.deepEqual(events, ['spawn', 'close']);
  stopCode = 0;
  launches.length = events.length = 0;

  const host = createHost({ service: {}, mcServers: options }).handlers;
  const frame = { senderFrame: { detached: false, parent: null } };
  assert.deepEqual(await host['mcserver:state']({}), { error: 'request' });
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1680, height: 910 }, reducedMotion: 'reduce' });
  const uiErrors = [];
  page.on('pageerror', (error) => uiErrors.push(error.message));
  await page.exposeFunction('testMc', (method, ...args) => host['mcserver:' + method](frame, ...args));
  await page.addInitScript(() => {
    window.statscanHost = {};
    for (const method of ['state', 'browse', 'versions', 'install', 'start', 'stop', 'open', 'restart', 'remove']) {
      const id = 'mcServer' + method[0].toUpperCase() + method.slice(1);
      window.statscanHost[id] = (...args) => window.testMc(method, ...args);
    }
  });
  await page.goto(pathToFileURL(HTML).href);
  await page.locator('#toolgrid [data-open="mc-server"]').click();
  const view = page.locator('#app-mc-server');
  await view.getByText('İkinci Dünya', { exact: true }).waitFor();
  const first = view.locator('.mcserver-profile').filter({ hasText: profile.name });
  const restart = first.getByRole('button', { name: 'Yeniden başlat' });
  assert.equal(await restart.isDisabled(), true);
  assert.equal(await restart.getAttribute('data-tone'), 'positive');
  await first.getByRole('button', { name: 'Başlat', exact: true }).click();
  const stop = first.getByRole('button', { name: 'Durdur' });
  await stop.waitFor();
  assert.equal(await stop.getAttribute('data-tone'), 'danger');
  assert.equal(await view.locator('.mcserver-profile').filter({ hasText: 'İkinci Dünya' })
    .getByRole('button', { name: 'Başlat', exact: true }).isDisabled(), true);
  assert.deepEqual(launches[0].args, ['-Xms1024M', '-Xmx2048M', '-jar', 'server.jar', 'nogui']);
  await view.locator('#mcserver-console').getByText(/Done/).waitFor();
  assert.equal(await first.getByRole('button', { name: 'Sil' }).isDisabled(), true);
  await restart.click();
  await view.locator('#mcserver-console').getByText(/Launch 2/).waitFor();
  assert.deepEqual(events, ['spawn', 'close', 'spawn']);
  await stop.click();
  await first.getByRole('button', { name: 'Başlat', exact: true }).waitFor();
  await view.locator('#mcserver-name').fill('Üçüncü');
  const install = view.getByRole('button', { name: 'EULA’yı kabul et ve kur' });
  assert.equal(await install.getAttribute('data-tone'), 'positive');
  await install.click();
  await view.getByText('Üçüncü', { exact: true }).waitFor();
  const remove = view.locator('.mcserver-profile').filter({ hasText: 'Üçüncü' }).getByRole('button', { name: 'Sil' });
  assert.equal(await remove.getAttribute('data-tone'), 'danger');
  await remove.click();
  assert.equal(await readFile(path.join(root, 'Üçüncü', 'eula.txt'), 'utf8'), 'eula=true\n');
  acceptDelete = true;
  await remove.click();
  await remove.waitFor({ state: 'detached' });
  assert.equal(await readFile(path.join(scratch, 'trashed-server', 'eula.txt'), 'utf8'), 'eula=true\n');
  assert.equal(await readFile(path.join(folder, 'eula.txt'), 'utf8'), 'eula=true\n');

  await page.setViewportSize({ width: 390, height: 780 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.evaluate(() => {
    window.dialogAnswers = Promise.all([
      window.kovanMessage({ title: 'Silme onayı', message: '<b>Sunucu</b>', cancel: 'Vazgeç', ok: 'Sil', danger: true }),
      window.kovanMessage({ title: 'Güncelleme hazır', ok: 'Yeniden başlat' })
    ]);
  });
  const modal = page.getByRole('alertdialog');
  assert.equal(await modal.locator('#kovan-message-body').textContent(), '<b>Sunucu</b>');
  assert.equal(await modal.getByRole('button', { name: 'Vazgeç' }).evaluate((button) => button === document.activeElement), true);
  await page.keyboard.press('Escape');
  await modal.getByRole('heading', { name: 'Güncelleme hazır' }).waitFor();
  await modal.getByRole('button', { name: 'Yeniden başlat' }).click();
  assert.deepEqual(await page.evaluate(() => window.dialogAnswers), [false, true]);
  const color = await page.evaluate(() => {
    const button = document.querySelector('#app-mc-server button[data-tone="positive"]');
    const dark = getComputedStyle(button).backgroundColor;
    document.documentElement.dataset.theme = 'light';
    return [dark, getComputedStyle(button).backgroundColor];
  });
  assert.notEqual(...color);
  assert.deepEqual(uiErrors, []);
  console.log('OK · profiles, start/stop/restart, confirmed removal, action colors and narrow layout');
} finally {
  await browser?.close();
  await rm(scratch, { recursive: true, force: true });
}
