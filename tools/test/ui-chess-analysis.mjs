import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch(process.env.KOVAN_TEST_BROWSER ? { channel: process.env.KOVAN_TEST_BROWSER } : {});
const lastFen = '7k/5Q2/6K1/8/8/8/8/8 w - - 0 1';
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
  const errors = [];
  const requests = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.exposeFunction('analyzeTestPosition', input => {
    requests.push(input);
    if (input.fen === 'invalid') return { error: 'fen' };
    const result = { fen: input.fen, method: input.method, turn: 'w' };
    const player = { material: 39, center: [], doubled: 0, isolated: 0, bishops: 2 };
    if (input.method === 'position') result.position = { w: player, b: player };
    if (input.method === 'tactics') result.tactics = {
      legalMoves: 20, mates: ['Qg7#'], checks: ['Qf8+'], captures: [], captureCount: 0
    };
    if (input.method === 'quick' || input.method === 'assistant') {
      result.lines = [{ moves: ['e4', 'e5'], score: { type: 'cp', value: 27 }, depth: 11 }];
    }
    if (input.method === 'assistant') result.explanation = 'Stockfish e4 öneriyor.';
    return result;
  });
  await page.addInitScript(fen => {
    window.statscanHost = {
      accessStatus: () => Promise.resolve({ owner: true, blocked: false }),
      chessState: () => Promise.resolve({ allowed: true, active: false, status: 'Kapalı', lastFen: fen }),
      chessAnalyze: request => window.analyzeTestPosition(request)
    };
  }, lastFen);
  await page.goto(new URL('../../app/StatScan.html', import.meta.url).href + '#/chess');
  const panel = page.locator('#app-chess .chess-analysis');
  const inspect = panel.getByRole('button', { name: 'Konumu incele' });
  await panel.getByRole('button', { name: 'Başlangıç konumu' }).click();
  await inspect.click();
  await panel.getByText('e4 e5').waitFor();
  await panel.getByText('+0,27 · Derinlik 11').waitFor();
  await panel.getByRole('button', { name: 'Son okunan konumu al' }).click();
  assert.equal(await panel.getByLabel('FEN konumu').inputValue(), lastFen);
  const method = panel.getByLabel('Analiz yöntemi');
  assert.equal(await method.locator('option').count(), 5);
  await method.selectOption('tactics');
  await inspect.click();
  await panel.getByText(/Qg7#/).waitFor();
  await method.selectOption('position');
  await inspect.click();
  await panel.getByRole('table').getByText('Malzeme puanı').waitFor();
  await method.selectOption('assistant');
  await inspect.click();
  await panel.getByText('Stockfish e4 öneriyor.').waitFor();
  await panel.getByLabel('FEN konumu').fill('invalid');
  await inspect.click();
  await panel.getByText('Geçerli bir satranç FEN’i gir.').waitFor();
  assert.equal(await panel.getByText('Stockfish e4 öneriyor.').count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  assert.deepEqual(requests.map(request => request.method), ['quick', 'tactics', 'position', 'assistant', 'assistant']);
  assert.deepEqual(errors, []);
  console.log('Chess methods, starting and tracked FEN, validation, and narrow layout passed.');
} finally {
  await browser.close();
}
