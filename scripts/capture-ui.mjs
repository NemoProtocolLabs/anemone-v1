import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://127.0.0.1:5173/' },
    live: { type: 'boolean' },
  },
});
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
let page;
const errors = [];
const networkErrors = [];
try {
  page = await browser.newPage({
    viewport: { width: 1440, height: 1100 },
    deviceScaleFactor: 1,
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('requestfailed', (r) => networkErrors.push({ url: r.url(), failure: r.failure() }));
  await page.goto(values.url);
  await page.getByRole('heading', { name: 'Create your position' }).waitFor();
  await mkdir('docs/screenshots', { recursive: true });
  if (values.live) {
    await page
      .locator('.epoch-card')
      .getByText('Chain synced', { exact: true })
      .waitFor({ timeout: 20000 });
    console.log(
      JSON.stringify({
        epoch: await page.locator('.epoch-card strong').textContent(),
        validators: await page.locator('#validator option').count(),
        alerts: await page.locator('.alert').allTextContents(),
        errors,
        networkErrors,
      }),
    );
    await page.screenshot({ path: 'docs/screenshots/testnet-read-only.png', fullPage: true });
  } else {
    await page.screenshot({ path: 'docs/screenshots/desktop.png', fullPage: false });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'docs/screenshots/mobile-home.png', fullPage: false });
    // Capture a single compositor surface: some local Chrome builds repeat tiles on fullPage.
    const mobileHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: 390, height: mobileHeight });
    await page.screenshot({ path: 'docs/screenshots/mobile.png', fullPage: false });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
      throw new Error('Mobile horizontal overflow');
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.getByRole('button', { name: 'Rewards', exact: true }).click();
    await page.screenshot({ path: 'docs/screenshots/rewards.png', fullPage: true });
    console.log(
      JSON.stringify({
        screenshots: ['desktop.png', 'mobile.png', 'mobile-home.png', 'rewards.png'],
        errors,
      }),
    );
  }
  if (errors.length) throw new Error(errors.join('\n'));
} catch (error) {
  console.error(
    JSON.stringify({
      error: error.message,
      errors,
      networkErrors,
      body: (await page?.locator('body').innerText())?.slice(0, 5000),
    }),
  );
  throw error;
} finally {
  await browser.close();
}
