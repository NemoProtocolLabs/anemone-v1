import { test, expect } from '@playwright/test';
test.beforeEach(async ({ page }) => {
  await page.goto('/');
});
test('demo opens a position after explicit review and persists it', async ({ page }) => {
  await expect(page.getByText('INTERACTIVE DEMO')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review position', exact: true })).toBeDisabled();
  await page.getByLabel('Deposit amount').fill('10.123456789');
  await page.getByLabel('Custom term').fill('1');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Review position', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('10.123456789 SUI');
  await page.getByRole('button', { name: 'Confirm demo transaction' }).click();
  await expect(page.getByRole('status')).toContainText('Demo position created');
  await expect(page.locator('.position-card')).toHaveCount(3);
  await page.reload();
  await expect(page.locator('.position-card')).toHaveCount(3);
});
test('matured redemption removes position while locked action remains disabled', async ({
  page,
}) => {
  await expect(page.getByRole('button', { name: 'Locked until maturity' })).toBeDisabled();
  await page.getByRole('button', { name: 'Redeem to wallet' }).click();
  await expect(page.getByRole('dialog')).toContainText('800 SUI');
  await page.getByRole('button', { name: 'Confirm demo transaction' }).click();
  await expect(page.locator('.position-card')).toHaveCount(1);
});
test('invalid amounts and terms cannot open', async ({ page }) => {
  await page.getByRole('checkbox').check();
  await page.getByLabel('Deposit amount').fill('0.1');
  await expect(page.getByRole('button', { name: 'Review position', exact: true })).toBeDisabled();
  await page.getByLabel('Deposit amount').fill('10');
  await page.getByLabel('Custom term').fill('0');
  await expect(page.getByRole('button', { name: 'Review position', exact: true })).toBeDisabled();
});
test('recovery lookup checks public Position ID', async ({ page }) => {
  await page.getByRole('button', { name: 'Recovery', exact: true }).click();
  await page.getByLabel('Position ID').fill('0x' + '2'.padStart(64, '0'));
  await page.getByRole('button', { name: 'Find position' }).click();
  await expect(page.getByRole('button', { name: 'Redeem to wallet' })).toBeEnabled();
  await page.getByRole('button', { name: 'Redeem to wallet' }).click();
  await page.getByRole('button', { name: 'Confirm demo transaction' }).click();
  await expect(page.getByRole('status')).toContainText('Demo redemption complete');
});
test('product terms and layout render without overflow or runtime errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.getByRole('button', { name: 'Protocol', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Know the terms. Own your position.' }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  expect(errors).toEqual([]);
  expect(await page.locator('body').innerText()).not.toMatch(/[\p{Script=Han}]/u);
});

test('editing a lookup invalidates the previously selected deposit', async ({ page }) => {
  await page.getByRole('button', { name: 'Recovery', exact: true }).click();
  const field = page.getByLabel('Position ID');
  const id = '0x' + '2'.padStart(64, '0');
  await field.fill(id);
  await page.getByRole('button', { name: 'Find position' }).click();
  const redeem = page.getByRole('button', { name: 'Redeem to wallet' });
  await redeem.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText(id);
  await expect(dialog).toContainText('Anemone Core');
  await page.getByLabel('Close transaction review').click();
  await field.fill('0x' + '1'.padStart(64, '0'));
  await expect(redeem).toHaveCount(0);
  await page.getByRole('button', { name: 'Find position' }).click();
  await expect(redeem).toBeDisabled();
});

test('saves, activates and redeems the same principal at the exact unlock epoch', async ({
  page,
}) => {
  await expect(page.locator('.network-pill')).toContainText('Local demo');
  await page.getByLabel('Deposit amount').fill('12.000000001');
  await page.getByLabel('Custom term').fill('1');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Review position' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Estimated maturity');
  await expect(dialog).toContainText('#922');
  await expect(dialog).toContainText('12.000000001');
  await expect(dialog).toContainText('12.006000001 SUI');
  await page.getByRole('button', { name: 'Confirm demo transaction' }).click();
  const active = page.locator('.stats > div').nth(1);
  await expect(active.locator('strong')).toHaveText('1position');
  await expect(active).toContainText('1 pending activation');
  await page.getByRole('button', { name: 'Pending', exact: true }).click();
  await expect(page.locator('.position-card')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Locked until maturity' })).toBeDisabled();
  await page.getByRole('button', { name: 'Advance 1 epoch' }).click();
  await expect(active.locator('strong')).toHaveText('2positions');
  await page.getByRole('button', { name: 'Locked', exact: true }).click();
  const card = page.locator('.position-card').first();
  await expect(card).toContainText('1 epoch remaining');
  await card.getByRole('button', { name: 'Skip to maturity in demo' }).click();
  await page.getByRole('button', { name: /Ready to redeem/ }).click();
  await card.getByRole('button', { name: 'Redeem to wallet' }).click();
  await expect(dialog).toContainText('12.000000001 SUI');
  await expect(dialog).toContainText('Anemone Core');
  await page.getByRole('button', { name: 'Confirm demo transaction' }).click();
  await expect(page.getByRole('status')).toContainText('12.001080001 SUI returned');
  await page.reload();
  await expect(page.locator('.position-card')).toHaveCount(2);
  await expect(page.locator('label[for="amount"]')).toContainText('2,499.99508 SUI');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('long locks require fresh consent at 365 epochs and stop at 1,460', async ({ page }) => {
  const term = page.getByLabel('Custom term');
  const review = page.getByRole('button', { name: 'Review position' });
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: 'Confirm demo transaction' });
  const consent = dialog.getByRole('checkbox');
  await page.getByRole('checkbox').check();
  await term.fill('364');
  await review.click();
  await expect(consent).toHaveCount(0);
  await expect(confirm).toBeEnabled();
  await page.getByLabel('Close transaction review').click();
  for (const invalid of ['1461', '14600', '100000000']) {
    await term.fill(invalid);
    await expect(review).toBeDisabled();
    await expect(page.locator('#term-error')).toContainText('1,460');
  }
  for (const n of ['365', '1460']) {
    await term.fill(n);
    await expect(page.locator('.long-notice')).toBeVisible();
    await review.click();
    await expect(confirm).toBeDisabled();
    await consent.check();
    await expect(confirm).toBeEnabled();
    await page.getByLabel('Close transaction review').click();
  }
  await review.click();
  await expect(consent).not.toBeChecked();
  await expect(confirm).toBeDisabled();
  await expect(dialog).toContainText('#2381');
  await consent.check();
  await confirm.click();
  const card = page.locator('.position-card').first();
  await expect(card).toContainText('#2381');
  await card.getByRole('button', { name: 'Skip to maturity in demo' }).click();
  await card.getByRole('button', { name: 'Redeem to wallet' }).click();
  await confirm.click();
  await expect(page.getByRole('status')).toContainText('1.1314 SUI returned');
});

test('missing calendar data blocks new deposits without blocking mature redemption', async ({
  page,
}) => {
  await page.getByRole('checkbox').check();
  await page.evaluate(() => {
    const key = 'anemone.tide.alpha6.demo';
    const value = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...value, epochDurationMs: 0 }));
  });
  await page.reload();
  await page.getByRole('checkbox').check();
  await expect(page.locator('#term-error')).toContainText('Maturity date unavailable');
  await expect(page.getByRole('button', { name: 'Review position' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Redeem to wallet' })).toBeEnabled();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await expect(page.locator('#term-error')).toHaveCount(0);
  await expect(page.locator('.maturity-preview')).toBeVisible();
});

test('displays the exact principal and warns when sample data cannot persist', async ({ page }) => {
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('anemone.tide.alpha6.demo'))
        throw new DOMException('Full', 'QuotaExceededError');
      write.call(this, key, value);
    };
  });
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Browser storage is unavailable');
  await page.getByLabel('Deposit amount').fill('1.000099999');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Review position' }).click();
  await page.getByRole('button', { name: 'Confirm demo transaction' }).click();
  await expect(page.locator('.position-card').first()).toContainText('1.000099999');
  await expect(page.getByRole('alert')).toContainText('reload');
  await expect(page.locator('.stats')).toContainText('LOCKED POSITIONS');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('two Demo tabs retain both deposits and invalidate stale reviews', async ({
  page,
  context,
}) => {
  const second = await context.newPage();
  await second.goto('/');
  const review = async (tab: typeof page, amount: string) => {
    await tab.getByLabel('Deposit amount').fill(amount);
    await tab.getByRole('checkbox').check();
    await tab.getByRole('button', { name: 'Review position' }).click();
  };
  await review(second, '20');
  await review(page, '10');
  await page.getByRole('button', { name: 'Confirm demo transaction' }).click();
  await expect(second.getByRole('dialog')).toHaveCount(0);
  await expect(second.locator('.position-card')).toHaveCount(3);
  await review(second, '20');
  await second.getByRole('button', { name: 'Confirm demo transaction' }).click();
  await expect(page.locator('.position-card')).toHaveCount(4);
  await page.reload();
  await expect(page.locator('.position-card')).toHaveCount(4);
  await expect(page.locator('label[for="amount"]')).toContainText('2,469.985 SUI');
  await second.getByRole('button', { name: 'Advance 1 epoch' }).click();
  await expect(page.locator('.maturity-preview')).toContainText('#921');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Reset demo' }).click();
  await expect(second.locator('.position-card')).toHaveCount(2);
});
test('jumping from Locked shows the newly matured deposit with a direct redemption path', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Pending', exact: true }).click();
  await expect(page.locator('.empty')).toContainText('No positions match');
  await page.getByRole('button', { name: 'Locked', exact: true }).click();
  await page.getByRole('button', { name: 'Skip to maturity in demo' }).click();
  await expect(page.getByRole('button', { name: /Ready to redeem/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Redeem to wallet' })).toHaveCount(2);
  await expect(page.locator('.empty')).toHaveCount(0);
});
test('denied clipboard reveals a selectable ID usable in Recovery', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', { value: undefined }),
  );
  await page.reload();
  const card = page.locator('.position-card').first();
  await card.getByRole('button', { name: /Copy position/ }).click();
  const field = card.getByLabel('Full Position ID');
  await expect(field).toBeVisible();
  const id = await field.inputValue();
  expect(id).toBe('0x' + '1'.padStart(64, '0'));
  await page.getByRole('button', { name: 'Recovery', exact: true }).click();
  await page.getByLabel('Position ID').fill(id);
  await page.getByRole('button', { name: 'Find position' }).click();
  await expect(page.locator('.found-position')).toContainText('1,200 SUI');
});
