import { test, expect, type Page } from '@playwright/test';

const host = 'http://127.0.0.1:4174/';
const review = (page: Page) => page.getByRole('button', { name: 'Review position', exact: true });
const sign = (page: Page) => page.getByRole('button', { name: 'Simulate & request signature' });
const calls = (page: Page) => page.evaluate(() => Number(sessionStorage.getItem('walletCalls')));
const acknowledgment = (page: Page) => page.getByRole('button', { name: 'I checked my wallet' });
async function openReview(page: Page) {
  await page.getByRole('checkbox').check();
  await review(page).click();
  await expect(page.getByRole('dialog')).toContainText('0x' + 'c'.repeat(64));
}
async function submit(page: Page) {
  await openReview(page);
  await sign(page).click();
  await expect(page.locator('.transaction-status')).toContainText('Deposit submitted');
}

test('a submitted deposit survives polling and reload until confirmed', async ({ page }) => {
  await page.clock.install();
  await page.goto(host);
  await submit(page);
  await page.clock.fastForward(21000);
  await expect(page.locator('.transaction-status a')).toHaveAttribute('href', /testnet\/tx\/1111/);
  await page.reload();
  await page.getByRole('checkbox').check();
  await expect(review(page)).toBeDisabled();
  await expect(page.locator('.transaction-status')).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem('confirm', 'true'));
  await page.clock.fastForward(21000);
  await expect(page.getByRole('status')).toContainText('Deposit confirmed');
  await expect(review(page)).toBeEnabled();
});

test('a late confirmation cannot repopulate another account', async ({ page }) => {
  await page.goto(host + '?delayed');
  await submit(page);
  await page.getByRole('button', { name: 'Switch test wallet' }).click();
  await expect(page.locator('.stat-main')).toContainText('0 independent positions');
  await expect(page.locator('.transaction-status')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('confirm')));
  await expect(page.locator('label[for="amount"]')).toContainText('3 SUI');
  await expect(page.locator('.position-card')).toHaveCount(0);
  await page.getByRole('button', { name: 'Switch test wallet' }).click();
  await expect(page.locator('.transaction-status')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('confirm')));
  await expect(page.getByRole('status')).toContainText('Deposit confirmed');
});

test('late lookup for the previous ID cannot replace a newer result', async ({ page }) => {
  await page.goto(host + '?delay=lookup');
  await page.getByRole('button', { name: 'Recovery', exact: true }).click();
  const field = page.getByLabel('Position ID');
  const find = page.getByRole('button', { name: 'Find position' });
  await field.fill('0x' + '2'.padStart(64, '0'));
  await find.click();
  await expect(find).toBeDisabled();
  await field.fill('0x' + '1'.padStart(64, '0'));
  await find.click();
  await expect(page.locator('.found-position')).toContainText('1,200 SUI');
  await page.evaluate(() => window.dispatchEvent(new Event('finish-lookup')));
  await expect(page.getByRole('button', { name: 'Redeem to wallet' })).toBeDisabled();
  await expect(page.locator('.found-position')).toContainText('1,200 SUI');
});

test('a removed validator invalidates the open review instead of selecting a replacement', async ({
  page,
}) => {
  await page.clock.install();
  await page.goto(host);
  await openReview(page);
  await expect(page.getByRole('dialog')).toContainText('0x' + 'b'.repeat(64));
  await page.evaluate(() => sessionStorage.setItem('change', 'validator'));
  await page.clock.fastForward(21_000);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText('Review your deposit again');
  await expect(page.locator('#validator')).toHaveValue('');
  expect(await calls(page)).toBe(0);
});

for (const change of ['commission', 'epoch']) {
  test('a ' + change + ' change on final refresh requires a new review', async ({ page }) => {
    await page.goto(host);
    await openReview(page);
    await page.evaluate((change) => sessionStorage.setItem('change', change), change);
    await sign(page).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Review your deposit again');
    await expect(page.getByRole('checkbox')).not.toBeChecked();
    expect(await calls(page)).toBe(0);
  });
}

test('a wallet timeout blocks a second deposit until activity is checked, even after reload', async ({
  page,
}) => {
  await page.goto(host + '?wallet=timeout');
  await openReview(page);
  await sign(page).click();
  await expect(acknowledgment(page)).toBeVisible();
  await expect(page.getByText(/outcome unknown/i)).toBeVisible();
  await page.reload();
  await page.getByRole('checkbox').check();
  await expect(review(page)).toBeDisabled();
  await acknowledgment(page).click();
  await expect(review(page)).toBeEnabled();
  expect(await calls(page)).toBe(1);
});

test('a reload during wallet handoff retains the unresolved request', async ({ page }) => {
  await page.goto(host + '?wallet=hold');
  await openReview(page);
  await sign(page).click();
  await expect.poll(() => calls(page)).toBe(1);
  await expect(acknowledgment(page)).toHaveCount(0);
  await page.reload();
  await expect(acknowledgment(page)).toBeVisible();
  await page.getByRole('checkbox').check();
  await expect(review(page)).toBeDisabled();
});

test('a late wallet digest replaces the uncertain outcome and resumes normal tracking', async ({
  page,
}) => {
  await page.clock.install();
  await page.goto(host + '?wallet=hold');
  await openReview(page);
  await sign(page).click();
  await expect.poll(() => calls(page)).toBe(1);
  await page.clock.fastForward(91_000);
  await expect(page.locator('.transaction-status')).toContainText('request still open');
  await expect(acknowledgment(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Overview' }).click();
  await page.getByRole('checkbox').check();
  await expect(review(page)).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new Event('finish-wallet')));
  await expect(page.locator('.transaction-status')).toContainText('Deposit submitted');
  await expect(acknowledgment(page)).toHaveCount(0);
  expect(await calls(page)).toBe(1);
});

for (const [outcome, message] of [
  ['declined', 'You declined the wallet request.'],
  ['failed', '1'.repeat(32)],
]) {
  test(
    'a definitive wallet outcome allows another review and preserves the result: ' + outcome,
    async ({ page }) => {
      await page.goto(host + '?wallet=' + outcome);
      await openReview(page);
      await sign(page).click();
      await expect(page.getByRole('dialog')).toContainText(message);
      await expect(sign(page)).toBeEnabled();
      await page.reload();
      await page.getByRole('checkbox').check();
      await expect(review(page)).toBeEnabled();
      await expect(acknowledgment(page)).toHaveCount(0);
    },
  );
}

for (const stage of ['build', 'simulation']) {
  test('a late ' + stage + ' result after timeout cannot request a signature', async ({ page }) => {
    await page.clock.install();
    await page.goto(host + '?delay=' + stage);
    await openReview(page);
    await sign(page).click();
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('stage'))).toBe(stage);
    await page.clock.fastForward(21_000);
    await expect(page.getByRole('dialog')).toContainText('Transaction checks timed out');
    await expect(sign(page)).toBeEnabled();
    await page.evaluate(() => window.dispatchEvent(new Event('finish-check')));
    await page.clock.fastForward(1_000);
    expect(await calls(page)).toBe(0);
    expect(await page.evaluate(() => sessionStorage.getItem('stage'))).toBe(stage);
  });
}

test('cancelling simulation dismisses review and ignores a late completion', async ({ page }) => {
  await page.goto(host + '?delay=simulation');
  await openReview(page);
  await sign(page).click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('stage'))).toBe('simulation');
  await page.getByRole('button', { name: 'Close transaction review' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('finish-check')));
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await calls(page)).toBe(0);
});

test('a second tab cannot release a live wallet request even after switching accounts', async ({
  page,
  context,
}) => {
  await page.goto(host + '?wallet=hold');
  await openReview(page);
  await sign(page).click();
  await expect.poll(() => calls(page)).toBe(1);

  const other = await context.newPage();
  await other.goto(host);
  const status = other.locator('.transaction-status');
  const swap = other.getByRole('button', { name: 'Switch test wallet' });
  await expect(status).toContainText('request still open');
  await expect(acknowledgment(other)).toHaveCount(0);
  await swap.click();
  await expect(status).toHaveCount(0);
  await swap.click();
  await expect(status).toContainText('request still open');
  await expect(acknowledgment(other)).toHaveCount(0);
  await other.getByRole('checkbox').check();
  await expect(review(other)).toBeDisabled();

  // Closing the originating tab releases its Web Lock but retains the intent.
  await page.close();
  await expect(status).toContainText('outcome unknown');
  await expect(status).toContainText('1 SUI · 30 epochs');
  await expect(review(other)).toBeDisabled();
  await acknowledgment(other).click();
  await expect(review(other)).toBeEnabled();
  expect(await calls(other)).toBe(0);
});

for (const state of ['unavailable', 'oldCheckpoint']) {
  test('a refresh with ' + state + ' keeps the previous deposit blocked', async ({ page }) => {
    await page.goto(host + '?wallet=timeout');
    await openReview(page);
    await sign(page).click();
    await page.getByRole('button', { name: 'Overview' }).click();
    await page.getByRole('checkbox').check();
    await page.evaluate((state) => sessionStorage.setItem('change', state), state);
    await acknowledgment(page).click();
    await expect(page.locator('.transaction-status')).toContainText('Refresh failed');
    await expect(review(page)).toBeDisabled();
    await page.evaluate(() => sessionStorage.removeItem('change'));
    await acknowledgment(page).click();
    await expect(review(page)).toBeEnabled();
    expect(await calls(page)).toBe(1);
  });
}

test('wallet coordination cannot request a signature after its deadline', async ({ page }) => {
  await page.clock.install();
  await page.goto(host);
  await openReview(page);
  const scope = 'anemone.v1.tx.testnet.0x' + 'c'.repeat(64) + '.0x' + 'a'.repeat(64);
  await page.evaluate(
    (scope) =>
      new Promise<void>((ready) => {
        void navigator.locks.request(
          scope,
          () =>
            new Promise<void>((release) => {
              window.addEventListener('release-ledger', () => release(), { once: true });
              ready();
            }),
        );
      }),
    scope,
  );
  await sign(page).click();
  await expect
    .poll(() =>
      page.evaluate(
        async (scope) =>
          (await navigator.locks.query()).pending?.some((lock) => lock.name === scope),
        scope,
      ),
    )
    .toBe(true);
  await page.clock.fastForward(91_000);
  await expect(page.getByRole('dialog')).toContainText('No signature was requested');
  await page.evaluate(async (scope) => {
    window.dispatchEvent(new Event('release-ledger'));
    await navigator.locks.request(scope, () => {});
  }, scope);
  expect(await calls(page)).toBe(0);
  await expect(sign(page)).toBeEnabled();
});

test('a full browser store stops submission before any wallet call', async ({ page }) => {
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('anemone.v1.tx.')) throw new DOMException('Full', 'QuotaExceededError');
      write.call(this, key, value);
    };
  });
  await page.goto(host);
  await openReview(page);
  await sign(page).click();
  await expect(page.getByRole('dialog')).toContainText('Browser storage is unavailable');
  await expect(page.getByRole('dialog')).toContainText('No signature was requested');
  expect(await calls(page)).toBe(0);
  await page.reload();
  await expect(page.locator('.transaction-status')).toHaveCount(0);
});

test('a failed digest write retains the transaction across tabs and reload', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('anemone.v1.tx.') && value.includes('1'.repeat(32)))
        throw new DOMException('Full', 'QuotaExceededError');
      write.call(this, key, value);
    };
  });
  await page.goto(host);
  await submit(page);
  await expect(page.locator('.transaction-status')).toContainText('Browser storage failed');
  await page.reload();
  const other = await context.newPage();
  await other.goto(host);
  for (const tab of [page, other]) {
    await expect(tab.locator('.transaction-status a')).toContainText('1'.repeat(32));
    await expect(acknowledgment(tab)).toHaveCount(0);
    await tab.getByRole('checkbox').check();
    await expect(review(tab)).toBeDisabled();
  }
  await other.evaluate(() => sessionStorage.setItem('confirm', 'true'));
  await other.reload();
  await expect(other.getByRole('status')).toContainText('Deposit confirmed');
  await expect(review(page)).toBeEnabled();
  expect(await calls(page)).toBe(1);
});

test('without browser coordination no new wallet request is sent', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
  await page.goto(host);
  await openReview(page);
  await sign(page).click();
  await expect(page.getByRole('dialog')).toContainText('Web Locks');
  expect(await calls(page)).toBe(0);
});

test('losing both stores after handoff leaves a visible transaction ID and warning', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const read = Storage.prototype.getItem;
    const write = Storage.prototype.setItem;
    let denied = false;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('anemone.v1.tx.') && value.includes('1'.repeat(32))) {
        denied = true;
        throw new DOMException('Denied', 'SecurityError');
      }
      write.call(this, key, value);
    };
    Storage.prototype.getItem = function (key) {
      if (denied && key.startsWith('anemone.v1.tx.'))
        throw new DOMException('Denied', 'SecurityError');
      return read.call(this, key);
    };
    Object.defineProperty(window, 'indexedDB', { value: undefined });
  });
  await page.goto(host);
  await submit(page);
  await expect(page.locator('.transaction-status')).toContainText('Save this transaction ID now');
  await expect(page.locator('.transaction-status a')).toContainText('1'.repeat(32));
  await expect(acknowledgment(page)).toHaveCount(0);
  expect(await calls(page)).toBe(1);
});
