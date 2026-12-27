import type { SuiGrpcClient } from '@mysten/sui/grpc';
import { describe, expect, it } from 'vitest';
import { getSnapshot, TESTNET_CHAIN_IDENTIFIER } from '../../sdk/client';
import { depositSchedule } from '../../sdk/domain';
import { captureDeposit, matchesDeposit } from '../../web/src/review';

const validator = '0x' + 'b'.repeat(64);
const owner = '0x' + 'a'.repeat(64);
const pkg = '0x' + 'c'.repeat(64);

function fixture() {
  const now = Date.now();
  const info = {
    epoch: 120n,
    timestamp: { seconds: BigInt(Math.floor(now / 1000)), nanos: (now % 1000) * 1_000_000 },
  };
  const validatorState = {
    address: validator,
    name: 'Example',
    commissionRate: 200n,
    nextEpochCommissionRate: 250n as bigint | undefined,
  };
  const systemState = {
    epoch: 120n,
    epochStartTimestampMs: BigInt(now - 3_600_000) as bigint | undefined,
    parameters: { epochDurationMs: 86_400_000n } as { epochDurationMs: bigint } | undefined,
    validators: { activeValidators: [validatorState] },
  };
  const ledgerService = {
    getEpoch: async () => ({ response: { epoch: { systemState } } }),
    getServiceInfo: async () => ({ response: info }),
  };
  const client = {
    getChainIdentifier: async () => ({ chainIdentifier: TESTNET_CHAIN_IDENTIFIER }),
    getBalance: async () => ({ balance: { balance: '2000000000' } }),
    listOwnedObjects: async () => ({ objects: [], hasNextPage: false }),
    ledgerService,
  } as unknown as SuiGrpcClient;
  return {
    now,
    info,
    ledgerService,
    systemState,
    validatorState,
    read: () => getSnapshot(client, pkg, owner),
  };
}

describe('Testnet snapshots', () => {
  it('uses the latest executed checkpoint from the same epoch for each read', async () => {
    const { read, now, info } = fixture();
    const snapshot = await read();
    expect(snapshot.checkpointMs).toBe(now);
    expect(depositSchedule('1', snapshot).unlock).toBe('122');
    info.epoch++;
    const rollover = await read();
    expect(rollover.checkpointMs).toBeUndefined();
    expect(() => depositSchedule('1', rollover)).toThrow('maturity date');
    expect(rollover.balanceMist).toBe(snapshot.balanceMist);
  });

  it('keeps portfolio reads usable when only the epoch or checkpoint clock is missing', async () => {
    const { read, systemState, ledgerService } = fixture();
    const check = async () => {
      const state = await read();
      expect(state.balanceMist).toBe('2000000000');
      expect(state.epoch).toBe('120');
      expect(() => depositSchedule('1', state)).toThrow(/maturity date/i);
    };
    const getInfo = ledgerService.getServiceInfo;
    ledgerService.getServiceInfo = async () => {
      throw new Error('Node time unavailable');
    };
    await check();
    ledgerService.getServiceInfo = getInfo;
    const start = systemState.epochStartTimestampMs;
    systemState.epochStartTimestampMs = undefined;
    await check();
    systemState.epochStartTimestampMs = start;
    systemState.parameters = undefined;
    await check();
  });

  it('exposes and reviews the scheduled commission independently from the current rate', async () => {
    const { read, validatorState } = fixture();
    const snapshot = await read();
    const review = captureDeposit(
      { packageId: pkg, mode: 'Strict', poolId: pkg, validator, owner, amount: '1', term: '1' },
      snapshot,
    );
    expect(review.commissionBps).toBe(200);
    expect(review.nextEpochCommissionBps).toBe(250);
    expect(matchesDeposit(review, await read())).toBe(true);
    validatorState.nextEpochCommissionRate = 800n;
    expect(matchesDeposit(review, await read())).toBe(false);
    validatorState.nextEpochCommissionRate = 0n;
    expect((await read()).validators[0].nextEpochCommissionBps).toBe(0);
    validatorState.nextEpochCommissionRate = undefined;
    const unknown = await read();
    expect(unknown.validators[0].nextEpochCommissionBps).toBeUndefined();
    expect(matchesDeposit(review, unknown)).toBe(false);
  });
});
