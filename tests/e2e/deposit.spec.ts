import { test, expect, type Page } from '@playwright/test';

const host = 'http://127.0.0.1:4174/';
const review = (page: Page) => page.getByRole('button', { name: 'Review position', exact: true });
const sign = (page: Page) => page.getByRole('button', { name: 'Simulate & request signature' });
const calls = (page: Page) => page.evaluate(() => Number(sessionStorage.getItem('walletCalls')));
const change = (page: Page, state: string) =>
  page.evaluate((state) => sessionStorage.setItem('change', state), state);

for (const [term, stage] of [
  ['1460', 'simulation'],
  ['365', 'build'],
]) {
  test(
    'revoking long-term consent during ' + stage + ' prevents a late wallet request',
    async ({ page }) => {
      await page.goto(host + '?delay=' + stage);
      await page.getByLabel('Custom term').fill(term);
      await page.getByRole('checkbox').check();
      await review(page).click();
      const box = page.getByRole('dialog').getByRole('checkbox');
      await box.check();
      await sign(page).click();
      await expect.poll(() => page.evaluate(() => sessionStorage.getItem('stage'))).toBe(stage);
      await box.uncheck();
      await page.evaluate(() => window.dispatchEvent(new Event('finish-check')));
      await expect(
        page.getByRole('dialog').getByRole('button', { name: 'Simulate & request signature' }),
      ).toBeDisabled();
      expect(await calls(page)).toBe(0);
      await box.check();
      await page.evaluate(() => sessionStorage.removeItem('stage'));
      await sign(page).click();
      await expect.poll(() => page.evaluate(() => sessionStorage.getItem('stage'))).toBe(stage);
      await page.evaluate(() => window.dispatchEvent(new Event('finish-check')));
      await expect(page.locator('.transaction-status')).toContainText('Deposit submitted');
      expect(await calls(page)).toBe(1);
    },
  );
}

for (const clock of ['stale', 'missingClock']) {
  test(
    'unreliable time (' + clock + ') blocks deposits but leaves mature redemption available',
    async ({ page }) => {
      await page.goto(host + '?' + clock);
      await page.getByLabel('Custom term').fill('1');
      await page.getByRole('checkbox').check();
      await expect(page.locator('#term-error')).toContainText('maturity date');
      await expect(review(page)).toBeDisabled();
      await expect(page.locator('.maturity-preview')).toHaveCount(0);
      expect(await calls(page)).toBe(0);
      await page.getByRole('button', { name: 'Redeem to wallet' }).click();
      await sign(page).click();
      await expect(page.locator('.transaction-status')).toContainText('Redemption submitted');
      expect(await calls(page)).toBe(1);
    },
  );
}

test('the final read rejects a checkpoint that stops updating', async ({ page }) => {
  await page.goto(host);
  await page.getByRole('checkbox').check();
  await review(page).click();
  await change(page, 'oldCheckpoint');
  await sign(page).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#term-error')).toContainText('Cannot verify the maturity date');
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  await expect(review(page)).toBeDisabled();
  expect(await calls(page)).toBe(0);
});

test('a change in next epoch commission requires new consent', async ({ page }) => {
  await page.goto(host);
  await page.getByRole('checkbox').check();
  await review(page).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('2.00%');
  await expect(dialog).toContainText('Next epoch commission');
  await expect(dialog).toContainText('2.50%');
  await change(page, 'nextCommission');
  await sign(page).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  await expect(page.getByText(/Next epoch commission · 8.00%/)).toBeVisible();
  expect(await calls(page)).toBe(0);
});
test('a missing scheduled commission is disclosed', async ({ page }) => {
  await page.goto(host + '?noNextCommission');
  await expect(page.getByText(/Next epoch commission · Unavailable/)).toBeVisible();
});
test('unread, verified empty and stale accounts are distinct', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('change', 'unavailable'));
  await page.goto(host);
  const stats = page.locator('.stat-main');
  await expect(stats).toContainText('Positions unavailable');
  await expect(stats).not.toContainText('0 independent positions');
  await expect(page.locator('.empty')).not.toContainText('Create a position');
  await change(page, '');
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(stats).toContainText('2 independent positions');
  await change(page, 'unavailable');
  await page.getByRole('button', { name: 'Refresh positions' }).click();
  await expect(page.locator('.sync-failed')).toContainText('Showing earlier data from');
  await expect(stats).toContainText('2 independent positions');
  await change(page, '');
  await page.getByRole('button', { name: 'Switch test wallet' }).click();
  await expect(stats).toContainText('0 independent positions');
  await expect(page.locator('.empty')).toContainText('Create a position');
});
