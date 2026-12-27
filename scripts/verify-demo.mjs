import { chromium, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const url = pathToFileURL(resolve('output/release/v' + version + '/Anemone-Demo.html')).href;
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
try {
  const page = await browser.newPage({ offline: true });
  const failures = [];
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) failures.push(req.url());
  });
  page.on('pageerror', (err) => failures.push(err.message));
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  await page.goto(url);
  await expect(page.locator('.network-pill')).toContainText('Local demo');
  await expect(page.locator('.footer-tagline')).toContainText('v' + version);
  await expect(page.locator('a[href="./LICENSE.txt"]')).toHaveCount(1);
  await expect
    .poll(() => page.evaluate(() => Array.from(document.images).every((i) => i.naturalWidth > 0)))
    .toBe(true);
  await page.getByLabel('Deposit amount').fill('10');
  await page.getByLabel('Custom term').fill('1');
  await page.getByRole('checkbox').check();
  await click('Review position');
  await click('Confirm demo transaction');
  const cards = page.locator('.position-card');
  await expect(cards).toHaveCount(3);
  await page.reload();
  await expect(cards).toHaveCount(3);
  const download = page.waitForEvent('download');
  await cards.first().getByRole('button', { name: 'Download demo receipt' }).click();
  const receipt = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(receipt).toMatchObject({
    schema: 'anemone.savings.v1',
    terms: { mode: 'Strict', creationFeeMist: '5000000', yieldBps: 1000, exitBps: 2000 },
    version,
    environment: 'demo',
    corePackageId: null,
    principalMist: '10000000000',
    termEpochs: '1',
    activationEpoch: '921',
    unlockEpoch: '922',
    openingTransaction: null,
    lastObjectTransaction: null,
    transactionUrl: null,
  });
  await expect(cards.first().locator('.object-id code')).toHaveAttribute(
    'title',
    receipt.positionId,
  );
  await click('Advance 1 epoch');
  await cards.first().getByRole('button', { name: 'Skip to maturity in demo' }).click();
  await cards.first().getByRole('button', { name: 'Redeem to wallet' }).click();
  await click('Confirm demo transaction');
  await expect(cards).toHaveCount(2);
  await expect(page.locator('label[for="amount"]')).toContainText('2,499.9959 SUI');
  await click('Overview');
  await click('Choose Flexible');
  await page.getByLabel('Deposit amount').fill('100');
  await page.getByLabel('Custom term').fill('30');
  await page.getByRole('checkbox').check();
  await click('Review position');
  await click('Confirm demo transaction');
  await click('Advance 1 epoch');
  await click('Advance 1 epoch');
  await click('Withdraw early');
  await expect(page.getByRole('dialog')).toContainText('0.008 SUI / 0.002 SUI');
  await click('Confirm demo transaction');
  await click('Rewards');
  await expect(page.locator('.reward-page')).toContainText('Creation fees · 0.105 SUI');
  await expect(page.locator('.reward-page')).toContainText('5.602 SUI');
  await click('Simulate another saver’s exit');
  await expect(page.locator('.reward-page')).toContainText('11.202 SUI');
  for (const name of ['Rewards', 'Overview', 'My positions', 'Recovery', 'Protocol']) {
    await page.getByRole('navigation').getByRole('button', { name }).click();
    for (const width of [320, 390, 768, 820, 960, 1024, 1060, 1280, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      const overflow = await page.evaluate(() => {
        if (document.documentElement.scrollWidth <= innerWidth) return '';
        return (
          document.documentElement.scrollWidth +
          ' ' +
          Array.from(document.querySelectorAll('main div,main button,main span'))
            .filter((el) => el.getBoundingClientRect().right > innerWidth)
            .slice(0, 12)
            .map(
              (el) =>
                el.parentElement.className + '=' + el.tagName + ' ' + el.textContent.slice(0, 22),
            )
            .join(' ')
        );
      });
      if (overflow) failures.push(name + ' ' + width + ' ' + overflow);
    }
  }
  expect(failures).toEqual([]);
  console.log(
    'Offline file passed deposit, reload, receipt download, activation and redemption with no network requests.',
  );
} finally {
  await browser.close();
}
