// Home wheel input uses the animation preference and keeps native controls intact.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 355 } });
  const readTop = () => page.evaluate(() => document.scrollingElement.scrollTop);
  const scrollbarColor = () => page.evaluate(() => getComputedStyle(document.documentElement).scrollbarColor);
  const wheel = (deltaY, options = {}, selector = '#home-title') => page.locator(selector).evaluate(
    (element, init) => !element.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init })),
    { deltaY, ...options }
  );

  const start = Date.now();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 1000);
  await page.goto(new URL('../../app/StatScan.html#/home', import.meta.url).href);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.clock.runFor(4000);
  await page.evaluate(() => { document.scrollingElement.scrollTop = 0; });
  assert(await page.evaluate(() => document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight > 240));

  const idleScrollbarColor = await scrollbarColor();
  assert(await wheel(120));
  assert.equal(await readTop(), 0);
  await page.clock.runFor(32);
  assert.equal(await scrollbarColor(), idleScrollbarColor, 'the scrollbar keeps its theme color during animation');
  const intermediate = await readTop();
  assert(intermediate > 0 && intermediate < 120);
  assert(await wheel(120));
  await page.clock.runFor(16);
  const nextStep = (await readTop()) - intermediate;
  assert(nextStep > 5 && nextStep < 38, 'another notch accelerates without snapping to a new easing curve');
  await page.clock.runFor(404);
  assert.equal(await readTop(), 240);
  assert.equal(await scrollbarColor(), idleScrollbarColor);

  assert(await wheel(120));
  await page.clock.runFor(32);
  const beforeReversal = await readTop();
  assert(await wheel(-110));
  await page.clock.runFor(32);
  assert(await readTop() < beforeReversal);
  await page.clock.runFor(390);
  assert.equal(await readTop(), beforeReversal - 110);

  assert(await wheel(120));
  await page.locator('#home-title').dispatchEvent('pointerdown');
  await page.clock.runFor(420);
  assert.equal(await readTop(), beforeReversal - 110);
  assert(!await wheel(120, { ctrlKey: true }));
  assert(!await wheel(120, { deltaX: 160 }));
  assert(await wheel(120, {}, '#home-pin-select'));
  await page.locator('#pin-edit').dispatchEvent('click');
  await page.locator('#home-pin-select').focus();
  assert(!await wheel(120, {}, '#home-pin-select'));
  await page.locator('#home-pin-select').blur();

  assert(await wheel(-10000));
  await page.clock.runFor(420);
  assert.equal(await readTop(), 0);
  assert(await wheel(10000));
  await page.clock.runFor(420);
  assert.equal(await readTop(), await page.evaluate(() => document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight));

  await page.evaluate(() => { document.documentElement.dataset.fx = 'off'; });
  assert(!await wheel(-120));
  await page.evaluate(() => { delete document.documentElement.dataset.fx; });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert(!await wheel(-120));
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  await page.clock.resume();
  await page.evaluate(() => { document.scrollingElement.scrollTop = 0; });
  await page.evaluate(() => {
    window.addEventListener('wheel', (event) => { window.scrollAnimationHandledWheel = event.defaultPrevented; }, { once: true, passive: true });
  });
  const heading = await page.locator('#home-title').boundingBox();
  await page.mouse.move(heading.x + heading.width / 2, heading.y + heading.height / 2);
  await page.mouse.wheel(0, 90);
  await page.waitForFunction(() => document.scrollingElement.scrollTop === 90);
  assert(await page.evaluate(() => window.scrollAnimationHandledWheel));

  await page.evaluate(() => { location.hash = '#/c-windows'; });
  await page.locator('#app-c-windows').waitFor();
  assert(!await wheel(120, {}, '#app-c-windows'));
  console.log('Home wheel animation, direction change, bounds, motion preferences and native input passed.');
} finally {
  await browser.close();
}
