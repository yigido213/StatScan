import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const browser = await chromium.launch(process.env.KOVAN_TEST_BROWSER ? { channel: process.env.KOVAN_TEST_BROWSER } : {});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    let connected = false;
    let builds = 0;
    const storage = 'mccreator-test';
    const name = 'src/main/java/dev/kovan/ev/Main.java';
    window.statscanHost = {
      mcCreatorStatus: () => ({ connected: localStorage.getItem(storage + '-connected') === 'yes' }),
      mcCreatorKey: value => {
        connected = Boolean(value);
        localStorage.setItem(storage + '-connected', connected ? 'yes' : 'no');
        return { connected };
      },
      mcCreatorLoad: () => JSON.parse(localStorage.getItem(storage) || '{"active":-1,"projects":[]}'),
      mcCreatorSave: value => { localStorage.setItem(storage, JSON.stringify(value)); return { ok: true }; },
      mcCreatorGenerate: req => ({
        message: req.project ? 'Işınlanma gecikmesi eklendi.' : 'Ev eklentisi üretildi.',
        project: {
          id: 'ev', name: 'Ev', target: req.project?.target || req.target, version: '1.21.1',
          files: [{ name, text: req.prompt }]
        }
      }),
      mcCreatorSources: project => ({ files: project.files }),
      mcCreatorBuild: () => ++builds === 1 ? { error: 'build', log: 'Main.java:12: error: cannot find symbol' }
        : { name: 'ev-1.0.0.jar', bytes: new Uint8Array([0x50, 0x4b]) }
    };
  });
  const url = new URL('../../app/StatScan.html', import.meta.url).href;
  await page.goto(url + '#/c-minecraft');
  await page.locator('#app-c-minecraft [data-open="mccreator"]').click();
  const tool = page.locator('#app-mccreator');
  await tool.getByLabel('API anahtarı').fill('sk-test');
  await tool.getByRole('button', { name: 'Anahtarı kaydet' }).click();
  await tool.getByLabel('Platform').selectOption('paper');
  await tool.getByLabel('Ne yapmak istiyorsun?').fill('/ev komutu ekle');
  await tool.getByRole('button', { name: 'Projeyi üret' }).click();
  await tool.getByText('Ev eklentisi üretildi.').waitFor();
  await tool.getByLabel('Ne yapmak istiyorsun?').fill('3 saniye beklesin');
  await tool.getByRole('button', { name: 'Düzeltmeyi gönder' }).click();
  await tool.getByText('Işınlanma gecikmesi eklendi.').waitFor();
  await tool.getByText('Proje kaydedildi.').waitFor();
  const zip = page.waitForEvent('download');
  await tool.getByRole('button', { name: 'Kaynak ZIP’i indir' }).click();
  assert.equal((await zip).suggestedFilename(), 'ev-kaynak.zip');
  await tool.getByRole('button', { name: 'JAR derle' }).click();
  await tool.getByText('Derleme başarısız oldu.').waitFor();
  await tool.getByRole('button', { name: 'Derleme hatasını düzelt' }).click();
  await tool.getByRole('log').getByText(/Derleyici çıktısı:/).waitFor();
  await tool.getByText('Proje kaydedildi.').waitFor();
  const jar = page.waitForEvent('download');
  await tool.getByRole('button', { name: 'JAR derle' }).click();
  assert.equal((await jar).suggestedFilename(), 'ev-1.0.0.jar');
  await page.reload();
  await tool.getByText('Işınlanma gecikmesi eklendi.').last().waitFor();
  assert.equal(await tool.getByLabel('Platform').inputValue(), 'paper');
  assert.ok(await tool.getByLabel('Platform').isDisabled());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.evaluate(() => localStorage.setItem('kovan.lang', 'en'));
  await page.reload();
  await tool.getByRole('button', { name: 'Send revision' }).waitFor();
  assert.deepEqual(errors, []);
  console.log('Minecraft category, Turkish and English UI, revisions, ZIP/JAR downloads, and reload passed.');
} finally {
  await browser.close();
}
