import { test, expect } from '@playwright/test';
test('large product choices bind consent and support both Flexible exits', async ({ page }) => {
  await page.goto('/');
  const click = async (name: string) => page.getByRole('button', { name, exact: true }).click();
  for (const product of ['Strict', 'Flexible']) {
    const b = page.getByRole('button', { name: 'Choose ' + product });
    await expect(b).toBeInViewport();
    expect((await b.boundingBox())!.width).toBeGreaterThan(280);
  }
  await click('Choose Flexible');
  const open = async () => {
    await page.getByLabel('Deposit amount').fill('100');
    await page.getByRole('checkbox').check();
    await click('Review position');
    await expect(page.getByRole('dialog')).toContainText('Flexible · 10%');
    await click('Confirm demo transaction');
  };
  await open();
  await click('Cancel deposit');
  await expect(page.getByRole('dialog')).toContainText('100 SUI');
  await click('Confirm demo transaction');
  await click('Overview');
  await open();
  await click('Advance 1 epoch');
  await click('Advance 1 epoch');
  await click('Withdraw early');
  await expect(page.getByRole('dialog')).toContainText('0.008 SUI / 0.002 SUI');
  await click('Confirm demo transaction');
  await click('Rewards');
  await expect(page.locator('.reward-page')).toContainText('5.602 SUI');
  await click('Simulate another saver’s exit');
  await expect(page.locator('.reward-page')).toContainText('11.202 SUI');
  await page.reload();
  await click('Rewards');
  await expect(page.locator('.reward-page')).toContainText('11.202 SUI');
});
test('changing product clears consent and a Strict receipt cannot cancel', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose Flexible' }).click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Strict · 1.2×' }).click();
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Review position' }).click();
  await expect(page.getByRole('dialog')).toContainText('Strict · 10%');
  await page.getByRole('button', { name: 'Confirm demo transaction' }).click();
  const card = page.locator('.position-card').first();
  await expect(card.getByRole('button', { name: 'Locked until maturity' })).toBeDisabled();
  await card.getByRole('button', { name: 'Skip to maturity in demo' }).click();
  await card.getByRole('button', { name: 'Redeem to wallet' }).click();
  await expect(page.getByRole('dialog')).toContainText('1.0027 SUI');
});
