// Verify the process usage colors independently of sorting, filtering and the active theme.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const mb = 1024 ** 2;
    const samples = [
      ['Idle', 0, 0, 0],
      ['Notebook.exe', .5, 72, 0.1],
      ['Chat.exe', 5, 812, 4],
      ['Render.exe', 23, 2400, 30],
      ['Editor.exe', 65, 5100, 80]
    ];
    const procs = samples.map(([name, cpu, mem, io], i) => ({
      name, cpu, mem: mem * mb, ioRate: io * mb, pid: i + 100, ppid: 0,
      threads: 12, handles: 45, path: i ? 'C:/Apps/' + name : '',
      cmd: i ? name + ' --open' : '', sig: i ? 'Valid' : '', level: 'low'
    }));
    window.statscanHost = {
      desktop: true,
      sysProcs: async () => ({
        platform: 'win32', self: 999, procs,
        stats: { cpu: 42, cores: 16, memTotal: 32768 * mb, memFree: 21000 * mb, uptime: 15000, host: 'Kovan' }
      }),
      sysSigs: async () => [],
      sysList: async () => ({ items: [{ Name: 'Service', State: 'Running' }] })
    };
  });

  await page.goto(new URL('../../app/StatScan.html#/taskmgr', import.meta.url).href);
  const table = page.locator('#tm-stage table');
  const cell = (name, key) => table.evaluate((element, args) => {
    const index = [...element.querySelectorAll('th')].findIndex((heading) => heading.dataset.k === args.key);
    const row = [...element.tBodies[0].rows].find((r) => r.querySelector('.sm-name')?.textContent.trim() === args.name);
    const cell = row.cells[index];
    return {
      value: cell.textContent,
      heat: parseFloat(cell.style.getPropertyValue('--sm-usage')) || 0,
      paint: getComputedStyle(cell).backgroundImage
    };
  }, { name, key });
  await table.getByText('Editor.exe', { exact: true }).waitFor();
  for (const key of ['cpu', 'mem', 'io']) {
    let previous = -1;
    for (const name of ['Idle', 'Notebook.exe', 'Chat.exe', 'Render.exe', 'Editor.exe']) {
      const { heat, paint } = await cell(name, key);
      assert(heat > previous, key + ' should intensify as usage increases');
      assert.equal(paint === 'none', heat === 0);
      previous = heat;
    }
  }
  assert.equal((await cell('Chat.exe', 'mem')).value, '812 MB');
  const chatHeat = (await cell('Chat.exe', 'mem')).heat;
  await table.locator('th[data-k="mem"] button').click();
  assert.match(await table.locator('tbody tr').first().innerText(), /Editor\.exe/);
  await page.locator('#tm-q').fill('Chat.exe');
  assert.equal(await table.locator('tbody tr').count(), 1);
  assert.equal((await cell('Chat.exe', 'mem')).heat, chatHeat);
  await page.locator('#tm-q').clear();

  await page.locator('#app-taskmgr .sm-seg [data-v="ext"]').click();
  await table.getByRole('columnheader', { name: /Bellek/ }).waitFor();
  assert.equal((await cell('Chat.exe', 'mem')).heat, chatHeat);
  await page.getByRole('tab', { name: 'Tüm süreçler' }).click();
  assert.equal((await cell('Chat.exe', 'mem')).heat, chatHeat);
  assert.equal((await cell('Chat.exe', 'score')).paint, 'none');
  if (process.env.KOVAN_USAGE_SCREENSHOT) await table.screenshot({ path: process.env.KOVAN_USAGE_SCREENSHOT });
  const darkPaint = (await cell('Chat.exe', 'mem')).paint;
  await page.locator('#side-theme').click();
  assert.notEqual((await cell('Chat.exe', 'mem')).paint, darkPaint);

  await page.getByRole('tab', { name: 'Hizmetler' }).click();
  await table.getByRole('cell', { name: 'Service' }).waitFor();
  assert.equal(await table.locator('.sm-usage').count(), 0);
  assert.deepEqual(errors, []);
  console.log('Task Manager usage colors passed in Basic and Extended, including sorting, filtering, and themes.');
} finally {
  await browser.close();
}
