// Keep the keyboard focus ring inside the scrolling sidebar and reserve room for the updater.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 980 }, reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    window.statscanHost = { desktop: true, updList: async () => ({ apps: [] }) };
  });
  await page.goto(new URL('../../app/StatScan.html#/home', import.meta.url).href);
  for (const width of [1920, 1366, 1100]) {
    await page.setViewportSize({ width, height: 980 });
    const gap = await page.evaluate(() => {
      const bottom = document.querySelector('#kv-upd-bar').getBoundingClientRect().bottom;
      return {
        hero: document.querySelector('.work-hero').getBoundingClientRect().top - bottom,
        assistant: document.querySelector('.assist-toggle').getBoundingClientRect().top - bottom
      };
    });
    assert(gap.hero >= 18 && gap.assistant >= 30, width + ' px: space under the updater');
  }

  await page.locator('#side-search').focus();
  await page.keyboard.press('Tab');
  const home = page.locator('#side-nav [data-route="home"]');
  assert(await home.evaluate((element) => {
    const style = getComputedStyle(element);
    return element.matches(':focus-visible') && style.outlineStyle === 'solid' && parseFloat(style.outlineOffset) < 0;
  }));

  await page.setViewportSize({ width: 1000, height: 900 });
  assert(!await page.locator('#kv-upd-bar').isVisible());
  assert.equal(await page.locator('.assist-toggle').evaluate((element) => element.getBoundingClientRect().top), 64);
  console.log('Home sidebar focus and updater spacing passed.');
} finally {
  await browser.close();
}
