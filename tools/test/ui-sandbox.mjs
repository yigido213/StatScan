import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({ args: ['--no-sandbox'] });
try {
  for (const width of [1200, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 780 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      const time = new Date().toISOString();
      const events = Array.from({ length: 70 }, (_, sequence) => ({ sequence, time, category: 'network', action: 'connection-attempt',
        detail: sequence ? 'Örnek ' + sequence : 'svchost baseline', pid: sequence ? 42 : 901 }));
      const rows = events.slice(1).reverse().map(event => ({ topic: 'network', title: 'Bir ağ bağlantısı denedi', severity: 'info', points: 0, process: 'sample.exe', event }));
      let running = true;
      window.statscanHost = { sandboxPick: async () => 'benign.exe', sandboxStart: async () => 'test', sandboxStop: async () => { running = false; },
        sandboxRead: async (_id, offset) => ({ rows: offset ? [] : events, next: 70, total: 70, elapsed: 73, rootPid: 42,
          state: running ? 'running' : 'storage-limit', phase: 'running', warning: running ? '' : 'Log klasörü 2 GB sınırına ulaştı.', activity: { rows, score: 0 } }) };
    });
    await page.goto(new URL('../../app/StatScan.html#/malware-sandbox', import.meta.url).href);
    const main = page.locator('#app-malware-sandbox');
    await main.getByRole('button', { name: 'EXE seç' }).click();
    await main.getByRole('button', { name: 'Analizi başlat' }).click();
    await main.getByText('01:13', { exact: true }).waitFor();
    assert.equal(await main.getByRole('spinbutton').count(), 0);
    const risk = main.getByLabel('Şüpheli hareketler olayları', { exact: true });
    assert.equal(await risk.locator('[data-risk-id]').count(), 69);
    assert.equal(await risk.locator('[data-risk-id]').first().getAttribute('data-risk-id'), '69');
    assert.ok(!(await risk.textContent()).includes('svchost'));
    await risk.getByText('Kanıt', { exact: true }).first().click();
    assert.match(await risk.locator('pre').first().textContent(), /Örnek 69/);
    await main.getByRole('button', { name: 'Dosyalar', exact: true }).click();
    assert.equal(await risk.locator('[data-risk-id]').count(), 69);
    const separator = main.getByRole('separator', { name: 'Şüpheli hareketler panel yüksekliği' });
    const original = (await risk.boundingBox()).height;
    await separator.focus();
    await page.keyboard.press('ArrowUp');
    const keyboard = (await risk.boundingBox()).height;
    assert.ok(keyboard > original, `Keyboard resize ${width}: ${original} → ${keyboard}`);
    const handle = await separator.boundingBox();
    const hit = await page.evaluate(({ x, y, width, height }) => document.elementFromPoint(x + width / 2, y + height / 2)?.className, handle);
    assert.equal(hit, 'sb-split', `Resize handle at ${width}px is covered`);
    const delta = width < 500 ? 35 : -35;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + delta, { steps: 4 });
    await page.mouse.up();
    const dragged = (await risk.boundingBox()).height;
    assert.ok(Math.sign(keyboard - dragged) === Math.sign(delta), `Mouse resize ${width}: ${keyboard} → ${dragged}`);
    await risk.evaluate(node => { node.scrollTop = 210; });
    assert.ok(await risk.evaluate(node => node.scrollTop > 0));
    assert.equal(await page.evaluate(() => window.scrollY), 0);
    const bounds = await risk.boundingBox();
    assert.ok(bounds.y + bounds.height <= 781, `Scrollable panel bounds at ${width}: ${bounds.y + bounds.height}`);
    await main.getByRole('button', { name: 'Durdur' }).click();
    await main.getByRole('alert').getByText(/2 GB sınırına/).waitFor();
    assert.deepEqual(errors, []);
    console.log(`Sandbox UI ${width}px: counter, tabs, proof, resizing and separate scrolling passed.`);
    await page.close();
  }
} finally {
  await browser.close();
}
