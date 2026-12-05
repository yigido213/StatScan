import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
const options = {
  defaultRoot: root, dataDir, chooseRoot: async () => root, reveal: () => {},
  catalog: {
    versions: async () => ['26.3', '1.21.1'],
    resolve: async (_type, version) => ({ java: 25, version, asset: { url: 'fixture' } })
  },
  resolveJava: async () => java,
  fetchAsset: async (_asset, file) => writeFile(file, 'fixture', { flag: 'wx' }),
  spawnServer: (command, args, opts) => {
    launches.push({ command, args, opts });
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin.on('data', (data) => {
      assert.equal(String(data), 'stop\n');
      setImmediate(() => child.emit('close', 0));
    });
    setImmediate(() => child.stdout.write('[Server thread/INFO]: Done (0.2s)!\n'));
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
    for (const method of ['state', 'browse', 'versions', 'install', 'start', 'stop', 'open']) {
      const id = 'mcServer' + method[0].toUpperCase() + method.slice(1);
      window.statscanHost[id] = (...args) => window.testMc(method, ...args);
    }
  });
  await page.goto(pathToFileURL(HTML).href);
  await page.locator('#toolgrid [data-open="mc-server"]').click();
  const view = page.locator('#app-mc-server');
  await view.getByText('İkinci Dünya', { exact: true }).waitFor();
  const first = view.locator('.mcserver-profile').filter({ hasText: profile.name });
  await first.getByRole('button', { name: 'Başlat' }).click();
  const stop = first.getByRole('button', { name: 'Durdur' });
  await stop.waitFor();
  assert.equal(await stop.getAttribute('data-tone'), 'danger');
  assert.equal(await view.locator('.mcserver-profile').filter({ hasText: 'İkinci Dünya' })
    .getByRole('button', { name: 'Başlat' }).isDisabled(), true);
  assert.deepEqual(launches[0].args, ['-Xms1024M', '-Xmx2048M', '-jar', 'server.jar', 'nogui']);
  await view.locator('#mcserver-console').getByText(/Done/).waitFor();
  await stop.click();
  await first.getByRole('button', { name: 'Başlat' }).waitFor();
  await view.locator('#mcserver-name').fill('Üçüncü');
  const install = view.getByRole('button', { name: 'EULA’yı kabul et ve kur' });
  assert.equal(await install.getAttribute('data-tone'), 'positive');
  await install.click();
  await view.getByText('Üçüncü', { exact: true }).waitFor();

  await page.setViewportSize({ width: 390, height: 780 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  const color = await page.evaluate(() => {
    const button = document.querySelector('#app-mc-server button[data-tone="positive"]');
    const dark = getComputedStyle(button).backgroundColor;
    document.documentElement.dataset.theme = 'light';
    return [dark, getComputedStyle(button).backgroundColor];
  });
  assert.notEqual(...color);
  assert.deepEqual(uiErrors, []);
  console.log('OK · EULA flow, profiles, RAM, start/stop, action colors and narrow layout');
} finally {
  await browser?.close();
  await rm(scratch, { recursive: true, force: true });
}
