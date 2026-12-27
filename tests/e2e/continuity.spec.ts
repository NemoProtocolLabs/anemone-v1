import { readFile } from 'node:fs/promises';
import { test, expect, type Page } from '@playwright/test';
test.use({ timezoneId: 'UTC' });
const host = 'http://127.0.0.1:4174/';
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const review = (page: Page) => btn(page, 'Review position');
const sign = (page: Page) => btn(page, 'Simulate & request signature');
const dialog = (page: Page) => page.getByRole('dialog');
const get = (page: Page, k: string) => page.evaluate((k) => sessionStorage.getItem(k), k);
const set = async (page: Page, k: string, v = '1') =>
  page.evaluate(([k, v]) => sessionStorage.setItem(k, v), [k, v]);
const event = (page: Page, n: string) =>
  page.evaluate((n) => window.dispatchEvent(new Event(n)), n);
const open = async (page: Page, term = '30') => {
  await page.getByLabel('Custom term').fill(term);
  await page.getByRole('checkbox').check();
  await review(page).click();
  if (Number(term) >= 365) await dialog(page).getByRole('checkbox').check();
};
test('commission changes after wallet handoff in the same epoch', async ({ page }) => {
  await page.clock.install();
  await page.goto(host + '?wallet=hold');
  await open(page, '1460');
  await sign(page).click();
  await expect.poll(() => get(page, 'walletCalls')).toBe('1');
  await set(page, 'change', 'nextCommission');
  await page.clock.fastForward(21000);
  await expect(page.locator('.open-panel')).toContainText('Next epoch commission · 8.00%');
  await expect(dialog(page)).toContainText('2.50%');
  await expect(dialog(page).getByRole('alert')).toContainText('Reject this request in your wallet');
  await expect(dialog(page).getByRole('alert')).toContainText('8.00%');
  expect(await get(page, 'walletCalls')).toBe('1');
});
test('a late simulation after a deposit in a second tab', async ({ page, context }) => {
  await page.goto(host + '?delay=simulation&wallet=hold');
  await open(page);
  await sign(page).click();
  await expect.poll(() => get(page, 'stage')).toBe('simulation');
  const other = await context.newPage();
  await other.goto(host + '?wallet=hold');
  await open(other);
  await sign(other).click();
  await expect.poll(() => get(other, 'walletCalls')).toBe('1');
  await expect
    .poll(() =>
      page.evaluate(
        () => Object.keys(localStorage).filter((k) => k.startsWith('anemone.v1.tx.')).length,
      ),
    )
    .toBe(1);
  await set(other, 'confirm');
  await set(other, 'newPosition');
  await set(page, 'newPosition');
  await event(other, 'finish-wallet');
  await expect(other.getByRole('status')).toContainText('Deposit confirmed');
  await expect(other.locator('.position-card')).toHaveCount(3);
  await expect
    .poll(() =>
      page.evaluate(
        () => Object.keys(localStorage).filter((k) => k.startsWith('anemone.v1.tx.')).length,
      ),
    )
    .toBe(0);
  await event(page, 'finish-check');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  expect(await get(page, 'walletCalls')).toBeNull();
});
test('another tab holds an already approved draft', async ({ page, context }) => {
  await page.goto(host);
  await open(page, '1460');
  const tab = await context.newPage();
  await tab.goto(host + '?wallet=hold');
  await open(tab, '1460');
  await sign(tab).click();
  await expect(dialog(page)).toHaveCount(0);
  await set(tab, 'confirm');
  await event(tab, 'finish-wallet');
  await expect(tab.getByRole('status')).toContainText('Deposit confirmed');
  await expect(review(page)).toBeDisabled();
  await open(page, '1460');
  await dialog(page).getByRole('checkbox').uncheck();
  await expect(sign(page)).toBeDisabled();
  expect(await get(page, 'walletCalls')).toBeNull();
});
test('unknown outcome with a matching new position on refresh', async ({ page }) => {
  await page.goto(host + '?wallet=timeout');
  await open(page);
  await sign(page).click();
  const ack = page.getByRole('button', { name: /I checked my wallet/ });
  await expect(ack).toBeVisible();
  await expect(page.locator('.position-card')).toHaveCount(2);
  await set(page, 'newPosition');
  await ack.click();
  await expect(page.locator('.position-card')).toHaveCount(3);
  const warning = page.locator('.transaction-status');
  await expect(warning).toContainText('Possible matching deposit');
  await expect(warning).toContainText('0x' + '3'.padStart(64, '0'));
  await btn(page, 'Overview').click();
  await page.getByRole('checkbox').check();
  await expect(review(page)).toBeDisabled();
  await warning.getByRole('button', { name: /I verified/ }).click();
  await expect(warning).toHaveCount(0);
  await expect(review(page)).toBeEnabled();
  expect(await get(page, 'walletCalls')).toBe('1');
});
for (const fail of [false, true]) {
  test(
    'cleanup denied after terminal node result ' + (fail ? 'failure' : 'success'),
    async ({ page }) => {
      await page.clock.install();
      await page.addInitScript(() => {
        const original = Storage.prototype.removeItem;
        Storage.prototype.removeItem = function (key) {
          if (!sessionStorage.getItem('allowCleanup') && key.startsWith('anemone.v1.tx.'))
            throw new DOMException('Denied', 'SecurityError');
          return original.call(this, key);
        };
      });
      await page.goto(host + (fail ? '?terminalFailure' : ''));
      await set(page, 'confirm');
      await open(page);
      await sign(page).click();
      await expect.poll(() => get(page, 'nodeReads')).toBe('1');
      await page.clock.fastForward(11000);
      const status = page.locator('.transaction-status');
      await expect(status).toContainText(fail ? 'Deposit failed' : 'Deposit confirmed');
      await expect(status).toContainText('Retrying local cleanup only');
      await expect(status).toContainText('1'.repeat(32));
      expect(await get(page, 'nodeReads')).toBe('1');
      await set(page, 'allowCleanup');
      await page.clock.fastForward(11000);
      await expect(status).toHaveCount(0);
      expect(await get(page, 'nodeReads')).toBe('1');
      expect(await get(page, 'walletCalls')).toBe('1');
    },
  );
}
test('inconsistent epoch duration and long-term consent', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-15T00:10:00.000Z') });
  for (const units of ['shortUnit', 'longUnit']) {
    await page.goto(host + '?' + units + '&wallet=hold');
    for (const term of ['1', '365', '1460']) {
      await page.getByLabel('Custom term').fill(term);
      await page.getByRole('checkbox').check();
      await expect(page.locator('#term-error')).toContainText('Maturity date unavailable');
      await expect(page.locator('.maturity-preview')).toHaveCount(0);
      await expect(review(page)).toBeDisabled();
      expect(await get(page, 'walletCalls')).toBeNull();
    }
  }
});
test('untrusted time on card and recovery', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-15T00:30:00Z') });
  await page.addInitScript(() => sessionStorage.setItem('change', 'stale'));
  await page.goto(host);
  await expect(page.locator('#term-error')).toContainText('Cannot verify');
  const card = page.locator('.position-card.locked');
  await expect(card).toContainText('Maturity date unavailable');
  await expect(page.locator('.chain-sync')).toContainText('Time unverified');
  await expect(page.getByText('Chain synced')).toHaveCount(0);
  await btn(page, 'Recovery').click();
  await page.getByLabel('Position ID').fill('0x' + '1'.padStart(64, '0'));
  await btn(page, 'Find position').click();
  await expect(page.locator('.found-position')).toContainText('#930');
  await expect(page.locator('.found-position')).toContainText('Maturity date unavailable');
  await set(page, 'change', 'fresh');
  await page.clock.fastForward(21000);
  await expect(page.locator('.found-position')).toContainText('Estimated maturity');
  await expect(page.locator('.chain-sync')).toContainText('Chain synced');
});
test('external redemption retires a stale recovery result on refresh', async ({ page }) => {
  await page.clock.install();
  await page.goto(host);
  await btn(page, 'Recovery').click();
  await page.getByLabel('Position ID').fill('0x' + '2'.padStart(64, '0'));
  await btn(page, 'Find position').click();
  await expect(btn(page, 'Redeem to wallet')).toBeEnabled();
  await set(page, 'redeemed');
  await page.clock.fastForward(21000);
  await expect(page.locator('.nav-count')).toHaveText('1');
  await expect(btn(page, 'Redeem to wallet')).toHaveCount(0);
  await expect(page.getByText(/no longer listed/)).toBeVisible();
  expect(await get(page, 'walletCalls')).toBeNull();
});
test('revoking long-term consent in the Demo while another tab is saving', async ({ page }) => {
  await page.goto('/');
  await open(page, '1460');
  await page.evaluate(
    () =>
      new Promise<void>((ready) => {
        void navigator.locks.request(
          'anemone.tide.alpha6.demo',
          () =>
            new Promise<void>((release) => {
              window.addEventListener('qa-done', () => release(), { once: true });
              ready();
            }),
        );
      }),
  );
  await btn(page, 'Confirm demo transaction').click();
  await expect(dialog(page)).toContainText('Updating your demo position');
  await dialog(page).getByRole('checkbox').uncheck();
  await btn(page, 'Close transaction review').click();
  await expect(dialog(page)).toHaveCount(0);
  await event(page, 'qa-done');
  await page.evaluate(() => navigator.locks.request('anemone.tide.alpha6.demo', () => {}));
  await page.reload();
  await expect(page.locator('.position-card')).toHaveCount(2);
  await expect(page.locator('label[for="amount"]')).toContainText('2,500 SUI');
});
test('next-epoch commission changes while simulation runs', async ({ page }) => {
  await page.clock.install();
  await page.goto(host + '?delay=simulation&wallet=hold');
  await open(page);
  await sign(page).click();
  await expect.poll(() => get(page, 'stage')).toBe('simulation');
  await set(page, 'change', 'nextCommission');
  await event(page, 'finish-check');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('.open-panel')).toContainText('Next epoch commission · 8.00%');
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  expect(await get(page, 'walletCalls')).toBeNull();
});
test('a later snapshot reports too little balance while simulation runs', async ({ page }) => {
  await page.clock.install();
  await page.goto(host + '?delay=simulation&wallet=hold');
  await page.clock.fastForward(14000);
  await open(page);
  await sign(page).click();
  await expect.poll(() => get(page, 'stage')).toBe('simulation');
  await set(page, 'change', 'lowBalance');
  await page.clock.fastForward(7000);
  await expect(page.locator('.open-panel')).toContainText('Insufficient balance');
  await event(page, 'finish-check');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  expect(await get(page, 'walletCalls')).toBeNull();
});
test('the opening event identifies the savings receipt before portfolio indexing', async ({
  page,
}) => {
  await page.goto(host + '?event');
  await set(page, 'confirm');
  await open(page);
  await sign(page).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Save receipt/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toContain('Anemone-testnet-');
  const data = JSON.parse(await readFile(await file.path(), 'utf8'));
  expect(data).toMatchObject({
    environment: 'testnet',
    corePackageId: '0x' + 'c'.repeat(64),
    positionId: '0x' + '3'.padStart(64, '0'),
    principalSui: '1',
    principalMist: '1000000000',
    activationEpoch: '921',
    termEpochs: '30',
    unlockEpoch: '951',
    openingTransaction: '1'.repeat(32),
  });
  await expect(page.locator('.position-card')).toHaveCount(2);
  expect(await get(page, 'walletCalls')).toBe('1');
});

test('demo receipt clearly identifies the simulation and has no transaction', async ({ page }) => {
  await page.goto('/');
  const download = page.waitForEvent('download');
  await btn(page, 'Download demo receipt').first().click();
  const data = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  expect(data).toMatchObject({
    environment: 'demo',
    corePackageId: null,
    openingTransaction: null,
    lastObjectTransaction: null,
    transactionUrl: null,
  });
});
test('repeat the check when more candidates appear and exclude older or unrelated positions', async ({
  page,
}) => {
  await page.goto(host + '?wallet=timeout&existing');
  await open(page);
  await sign(page).click();
  await set(page, 'newPosition');
  await page.getByRole('button', { name: /I checked my wallet/ }).click();
  const suggestions = page.locator('.possible-position');
  await expect(suggestions).toHaveCount(1);
  await set(page, 'anotherPosition');
  const confirm = page.getByRole('button', { name: /I verified/ });
  await confirm.click();
  await expect(suggestions).toHaveCount(2);
  await expect(suggestions.nth(1)).toContainText('0x' + '4'.padStart(64, '0'));
  await confirm.click();
  await expect(page.locator('.transaction-status')).toHaveCount(0);
  expect(await get(page, 'walletCalls')).toBe('1');
});

test('the lock checks the revision even without a storage notification', async ({ page }) => {
  await page.goto(host + '?delay=simulation');
  await open(page, '1460');
  await sign(page).click();
  await expect.poll(() => get(page, 'stage')).toBe('simulation');
  await page.evaluate(() =>
    localStorage.setItem(
      'anemone.v1.review.anemone.v1.tx.testnet.0x' + 'c'.repeat(64) + '.0x' + 'a'.repeat(64),
      'other',
    ),
  );
  await event(page, 'finish-check');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  await expect(page.getByRole('alert')).toContainText('Another tab started');
  expect(await get(page, 'walletCalls')).toBeNull();
});
