import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { createMcCreator } = require('../../app/desktop/mc-creator.js');

const browser = await chromium.launch(process.env.KOVAN_TEST_BROWSER ? { channel: process.env.KOVAN_TEST_BROWSER } : {});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const toolHost = createMcCreator({ dataDir: '.' });
  await page.exposeFunction('presetGenerate', toolHost.generate);
  await page.exposeFunction('presetSources', toolHost.sources);
  await page.addInitScript(() => {
    const storage = 'mccreator-test';
    window.statscanHost = {
      mcCreatorLoad: () => JSON.parse(localStorage.getItem(storage) || '{"active":-1,"projects":[]}'),
      mcCreatorSave: value => { localStorage.setItem(storage, JSON.stringify(value)); return { ok: true }; },
      mcCreatorGenerate: req => window.presetGenerate(req),
      mcCreatorSources: project => window.presetSources(project),
      mcCreatorBuild: () => ({ name: 'ev-1.0.0.jar', bytes: new Uint8Array([0x50, 0x4b]) })
    };
  });
  const url = new URL('../../app/StatScan.html', import.meta.url).href;
  await page.goto(url + '#/c-guvenlik');
  await page.locator('#app-c-guvenlik').getByRole('button', { name: /Obfuscate Detector/ }).waitFor();
  await page.goto(url + '#/c-minecraft');
  await page.locator('#app-c-minecraft').getByRole('button', { name: /Mod & Plugin Creator/ }).click();
  const tool = page.locator('#app-mccreator');
  assert.equal(await tool.getByText(/API anahtarı|OpenAI/).count(), 0);
  await tool.getByLabel('Proje adı').fill('Ev');
  await tool.getByLabel('Hazır özellik komutu').fill('ev ekle');
  await tool.getByRole('button', { name: 'Komutu uygula' }).click();
  assert.ok(await tool.getByLabel('Ev kaydetme ve ışınlanma (/sethome, /home)').isChecked());
  await tool.getByRole('button', { name: 'Projeyi üret' }).click();
  await tool.getByText('Proje kaydedildi.').waitFor();
  await tool.getByLabel('Karşılama mesajı ({player} oyuncu adıdır)').fill('Selam {player}');
  assert.ok(await tool.getByRole('button', { name: 'JAR derle' }).isDisabled());
  await tool.getByRole('button', { name: 'Projeyi güncelle' }).click();
  await tool.getByText('Proje kaydedildi.').waitFor();
  const zip = page.waitForEvent('download');
  await tool.getByRole('button', { name: 'Kaynak ZIP’i indir' }).click();
  assert.equal((await zip).suggestedFilename(), 'ev-kaynak.zip');
  const jar = page.waitForEvent('download');
  await tool.getByRole('button', { name: 'JAR derle' }).click();
  assert.equal((await jar).suggestedFilename(), 'ev-1.0.0.jar');
  await page.reload();
  await tool.getByLabel('Karşılama mesajı ({player} oyuncu adıdır)').waitFor();
  await tool.getByRole('button', { name: 'JAR derle' }).waitFor();
  assert.equal(await tool.getByLabel('Karşılama mesajı ({player} oyuncu adıdır)').inputValue(), 'Selam {player}');
  assert.ok(await tool.getByLabel('Ev kaydetme ve ışınlanma (/sethome, /home)').isChecked());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.evaluate(() => localStorage.setItem('kovan.lang', 'en'));
  await page.reload();
  await tool.getByRole('button', { name: 'Update project' }).waitFor();
  await page.goto(url + '#/c-guvenlik');
  await page.locator('#app-c-guvenlik').getByRole('button', { name: /Obfuscate Detector/ }).waitFor();
  assert.deepEqual(errors, []);
  console.log('English tool names, local presets, revision, ZIP/JAR downloads, and reload passed.');
} finally {
  await browser.close();
}
