import { it, expect } from 'vitest';
import { initialDemo, advanceClock, openDemo, redeemDemo, DEMO_OWNER } from '../../web/src/demo';
import { allocate, quote } from '../../sdk/rewards';
import { readTerms } from '../../sdk/terms';
import { buildRedeem, buildOpen } from '../../sdk/transactions';
import { savingsReceipt } from '../../sdk/receipt';
it('protects principal and applies fixed rates independent of mode', () => {
  const [current, legacy] = initialDemo(true).positions;
  expect(quote(current, '930', 1199999999999n).returned).toBe(1220160000000n);
  expect(quote({ ...current, bonusMist: '0' }, '930', 1199999999999n).yieldFee).toBe(0n);
  expect(quote(legacy, '930', 900000000000n).yieldFee).toBe(0n);
  expect(savingsReceipt(current, 'test').terms).toEqual(current.terms);
  expect(() => readTerms(new Uint8Array(161))).toThrow();
});
it('withdrawal removes one position, recycles bonus intact and conserves both settlement fee streams', () => {
  const s = openDemo(initialDemo(true), '100', '30', 'Flexible');
  const next = advanceClock(s, 2n);
  const removed = redeemDemo(next, next.positions[0], true);
  expect(removed.rewards?.treasury).toBe('5602000000');
  expect(removed.positions[0].bonusMist).toBe('22408000000');
  const mature = advanceClock(removed, 8n);
  const out = redeemDemo(mature, mature.positions[0]);
  expect(out.rewards?.fees).toBe('2600800000');
  expect(out.balanceMist).toBe('3723307200000');
  expect(() => redeemDemo(out, mature.positions[0])).toThrow();
});
it('allocates 1.2× by position, carries while ineligible, and assigns MIST dust deterministically', () => {
  const [p] = initialDemo(true).positions;
  const other = {
    ...p,
    id: '0x33',
    terms: { ...p.terms!, mode: 'Flexible' as const },
    bonusMist: '0',
  };
  const items = [{ ...p, bonusMist: '0' }, other];
  expect(allocate(items, '900', 12n).carry).toBe(12n);
  expect(allocate(items, '920', 12n).positions.map((p) => p.bonusMist)).toEqual(['7', '5']);
  expect(allocate(items, '930', 12n).carry).toBe(12n);
});
it('binds pool, mode and rates to open and only constructs explicit Flexible early exits', () => {
  const s = openDemo(initialDemo(true), '50', '30', 'Flexible');
  const position = s.positions[0];
  const input = {
    packageId: '0x' + 'c'.repeat(64),
    owner: DEMO_OWNER,
    epoch: s.epoch,
    position,
    receiving: {
      objectId: position.stakeId,
      version: '1',
      digest: '11111111111111111111111111111111',
    },
  };
  expect(
    buildOpen({
      ...input,
      mode: 'Flexible',
      poolId: position.terms!.poolId,
      amount: '50',
      term: '30',
      validator: position.validator,
    }).getData().commands[1].MoveCall?.arguments,
  ).toHaveLength(10);
  expect(() => buildRedeem(input)).toThrow();
  expect(buildRedeem({ ...input, early: true }).getData().commands[0].MoveCall?.function).toBe(
    'exit',
  );
  expect(() => buildRedeem({ ...input, position: s.positions[1], early: true })).toThrow();
  expect(() => redeemDemo(s, s.positions[1], true)).toThrow();
});

it('charges each opening once, keeps full principal and retains fees on cancellation', () => {
  const start = initialDemo(true);
  const strict = openDemo(start, '1.000001999', '1', 'Strict');
  const flex = openDemo(strict, '1', '30', 'Flexible');
  expect(strict.positions[0].terms?.creationFeeMist).toBe('500000');
  expect(strict.positions[0].principalMist).toBe('1000001999');
  expect(flex.rewards?.creationRevenue).toBe('1500000');
  const out = redeemDemo(flex, flex.positions[0], true);
  expect(out.rewards?.creationRevenue).toBe('1500000');
  expect(BigInt(strict.balanceMist) - BigInt(out.balanceMist)).toBe(1000000n);
  expect(out.rewards?.pool).toBe(start.rewards?.pool);
  expect(() => openDemo({ ...start, balanceMist: '1000999999' }, '1', '30', 'Flexible')).toThrow(
    /balance/,
  );
});
