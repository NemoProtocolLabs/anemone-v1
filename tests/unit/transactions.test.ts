import { bcs } from '@mysten/sui/bcs';
import { fromBase64 } from '@mysten/sui/utils';
import { describe, expect, it } from 'vitest';
import { buildOpen, buildRedeem, isReviewEpochError, packageId } from '../../sdk/transactions';
import { demoPosition, DEMO_OWNER } from '../../web/src/demo';
const PKG = '0x' + 'c'.repeat(64);
const p = demoPosition(1, '10', '10', '1');
const ref = { objectId: p.stakeId, version: '1', digest: '11111111111111111111111111111111' };
describe('transaction boundaries', () => {
  it('rejects absent, zero and malformed package IDs', () => {
    for (const s of ['', '0x0', '0x' + '0'.repeat(64), 'abc']) expect(() => packageId(s)).toThrow();
  });
  it('builds an open with native system and no recipient transfer command', () => {
    const tx = buildOpen({
      packageId: PKG,
      owner: DEMO_OWNER,
      validator: p.validator,
      mode: 'Strict',
      poolId: PKG,
      amount: '10',
      term: '1',
      epoch: '9',
    });
    const data = tx.getData();
    expect(data.commands.map((c) => c.$kind)).toEqual(['SplitCoins', 'MoveCall']);
    expect(data.commands[1].MoveCall?.function).toBe('open');
  });
  it('passes the reviewed epoch after the term as a separate exact u64', () => {
    for (const epoch of ['0', '120', '121', '9007199254740993']) {
      const data = buildOpen({
        packageId: PKG,
        owner: DEMO_OWNER,
        validator: p.validator,
        mode: 'Strict',
        poolId: PKG,
        amount: '10',
        term: '1460',
        epoch,
      }).getData();
      const args = data.commands[1].MoveCall!.arguments;
      expect(args).toHaveLength(10);
      const u64 = (index: number) => {
        const arg = args[index];
        if (arg.$kind !== 'Input') throw new Error('Expected a u64 input');
        return bcs.u64().parse(fromBase64(data.inputs[arg.Input].Pure!.bytes));
      };
      expect(u64(3)).toBe('1460');
      expect(u64(4)).toBe(epoch);
    }
  });
  it('rejects absent, malformed and overflowing epochs before building', () => {
    for (const epoch of ['', ' ', '-1', '+1', '1e3', '18446744073709551614']) {
      expect(() =>
        buildOpen({
          packageId: PKG,
          owner: DEMO_OWNER,
          validator: p.validator,
          mode: 'Strict',
          poolId: PKG,
          amount: '10',
          term: '1',
          epoch,
        }),
      ).toThrow(/epoch/);
    }
  });
  it('distinguishes a stale review from other aborts', () => {
    const abort = (module: string, functionName: string | undefined, abortCode = '6') => ({
      $kind: 'MoveAbort' as const,
      message: 'Execution failed',
      MoveAbort: { abortCode, location: { module, functionName } },
    });
    expect(isReviewEpochError(abort('position', 'open'))).toBe(true);
    expect(isReviewEpochError(abort('position', undefined))).toBe(true);
    expect(isReviewEpochError(abort('position', 'open', '0'))).toBe(false);
    expect(isReviewEpochError(abort('position', 'redeem'))).toBe(false);
    expect(isReviewEpochError(abort('other', 'open'))).toBe(false);
    expect(isReviewEpochError(undefined)).toBe(false);
  });
  it('rejects early redemption and owner mismatch before wallet prompt', () => {
    expect(() =>
      buildRedeem({ packageId: PKG, owner: DEMO_OWNER, epoch: '10', position: p, receiving: ref }),
    ).toThrow('not matured');
    expect(() =>
      buildRedeem({ packageId: PKG, owner: PKG, epoch: '11', position: p, receiving: ref }),
    ).toThrow('owner');
  });
  it('uses exact Receiving child and no arbitrary payout recipient', () => {
    const data = buildRedeem({
      packageId: PKG,
      owner: DEMO_OWNER,
      epoch: '11',
      position: p,
      receiving: ref,
    }).getData();
    expect(data.commands).toHaveLength(1);
    expect(data.commands[0].MoveCall?.arguments).toHaveLength(3);
    expect(data.inputs[2].Object?.$kind).toBe('Receiving');
  });
  it('rejects substituted children and always targets the Core package', () => {
    expect(() =>
      buildRedeem({
        packageId: PKG,
        owner: DEMO_OWNER,
        epoch: '11',
        position: p,
        receiving: { ...ref, objectId: PKG },
      }),
    ).toThrow('does not match');
    const data = buildRedeem({
      packageId: PKG,
      owner: DEMO_OWNER,
      epoch: '11',
      position: p,
      receiving: ref,
    }).getData();
    expect(data.commands[0].MoveCall).toMatchObject({
      package: PKG,
      module: 'position',
      function: 'redeem',
    });
  });
});
