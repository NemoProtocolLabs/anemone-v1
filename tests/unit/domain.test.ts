import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assertPosition,
  depositSchedule,
  formatSui,
  parseAmount,
  parseTerm,
  status,
  U64_MAX,
} from '../../sdk/domain';
import { demoPosition, openDemo, redeemDemo } from '../../web/src/demo';
import type { Snapshot } from '../../sdk/domain';

describe('chain amount and epoch boundaries', () => {
  it('preserves MIST precision without floating point', () => {
    expect(parseAmount('12345678.123456789')).toBe(12345678123456789n);
    expect(formatSui(1000000001n, 9)).toBe('1.000000001');
  });
  it.each(['1e9', '-1', '1.0000000001', '0.99', '', '01', 'NaN', '18446744074'])(
    'rejects invalid amount %s',
    (value) => {
      expect(() => parseAmount(value)).toThrow();
    },
  );
  it('accepts exact u64 boundary', () => {
    expect(parseAmount('18446744073.709551615')).toBe(U64_MAX);
    expect(() => parseAmount('18446744073.709551616')).toThrow();
  });
  it('checks positive term and activation overflow', () => {
    expect(parseTerm('1', 100n)).toBe(1n);
    expect(() => parseTerm('0')).toThrow();
    expect(() => parseTerm('1.5')).toThrow();
    expect(() => parseTerm(U64_MAX.toString(), 1n)).toThrow();
  });
  it('distinguishes pending, activation, and exact maturity', () => {
    const p = demoPosition(1, '10', '10', '1');
    expect(status(p, '9')).toBe('pending');
    expect(status(p, '10')).toBe('locked');
    expect(status(p, '11')).toBe('matured');
  });
  it('rejects inconsistent decoded epoch fields', () => {
    expect(() =>
      assertPosition({ ...demoPosition(1, '10', '10', '1'), unlockEpoch: '10' }),
    ).toThrow();
  });
});

describe('Testnet maturity clock', () => {
  const now = Date.UTC(2027, 0, 30, 12);
  const snapshot: Snapshot = {
    epoch: '920',
    epochStartMs: now - 3_600_000,
    epochDurationMs: 86_400_000,
    checkpointMs: now,
    balanceMist: '0',
    positions: [],
    validators: [],
  };
  afterEach(() => vi.restoreAllMocks());

  it('accepts a fresh checkpoint with modest device skew in either direction', () => {
    vi.spyOn(Date, 'now').mockReturnValue(now);
    for (const skew of [-120_000, 0, 120_000]) {
      expect(depositSchedule('1460', { ...snapshot, checkpointMs: now + skew }).unlock).toBe(
        '2381',
      );
    }
  });

  it('rechecks freshness even if two reads return the same checkpoint', () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    expect(depositSchedule('1', snapshot).unlock).toBe('922');
    clock.mockReturnValue(now + 120_001);
    expect(() => depositSchedule('1', snapshot)).toThrow('maturity date');
  });

  it.each([86_400, 60_000, 86_400_000_000])(
    'rejects unsupported epoch duration %i even with a fresh checkpoint',
    (epochDurationMs) => {
      vi.spyOn(Date, 'now').mockReturnValue(now);
      const state = { ...snapshot, epochStartMs: now - 60_000, epochDurationMs };
      for (const mode of ['demo', 'testnet'] as const) {
        expect(() => depositSchedule('1460', state, mode)).toThrow('Maturity date unavailable');
      }
    },
  );

  it('rejects stale, missing and contradictory data only for live deposits', () => {
    vi.spyOn(Date, 'now').mockReturnValue(now);
    for (const data of [
      { checkpointMs: undefined },
      { checkpointMs: NaN },
      { checkpointMs: now + 120_001 },
      { epochStartMs: now + 1 },
      { epochStartMs: now - snapshot.epochDurationMs },
      { epochStartMs: now / 1000 },
      { epochStartMs: Date.UTC(2026, 11, 15), checkpointMs: Date.UTC(2026, 11, 15) },
    ]) {
      const state = { ...snapshot, ...data };
      expect(() => depositSchedule('1', state)).toThrow('maturity date');
      expect(depositSchedule('1', state, 'demo').unlock).toBe('922');
    }
    // A very long term may give a future date even with a stale epoch start.
    expect(() =>
      depositSchedule('1460', { ...snapshot, epochStartMs: now - 4 * 86_400_000 }),
    ).toThrow('maturity date');
  });
});

describe('demo asset accounting', () => {
  const state = (): Snapshot => ({
    epoch: '10',
    epochStartMs: 1797292800000,
    epochDurationMs: 86400000,
    balanceMist: '100000000000',
    positions: [],
    validators: [],
  });
  it('rejects a deposit if the epoch clock cannot give a displayable date', () => {
    for (const clock of [
      { epochDurationMs: 0 },
      { epochStartMs: NaN },
      { epochStartMs: 8640000000000000 },
    ]) {
      expect(() => openDemo({ ...state(), ...clock }, '10', '1')).toThrow(
        'Maturity date unavailable',
      );
    }
  });
  it('counts the wait until activation separately from the term', () => {
    expect(depositSchedule('364', state(), 'demo').long).toBe(false);
    expect(depositSchedule('365', state(), 'demo').long).toBe(true);
    expect(depositSchedule('1460', state(), 'demo').unlock).toBe('1471');
    expect(openDemo(state(), '1', '1460').positions[0].unlockEpoch).toBe('1471');
    for (const term of ['1461', '14600', '100000000'])
      expect(() => openDemo(state(), '1', term)).toThrow('1,460');
  });
  it('keeps the last MIST visible', () => {
    expect(formatSui(1n)).toBe('0.000000001');
    expect(formatSui(1000099999n)).toBe('1.000099999');
  });
  it('deducts principal and starts term at next activation epoch', () => {
    const s = openDemo(state(), '10', '1');
    expect(s.balanceMist).toBe('89995000000');
    expect(s.positions[0].unlockEpoch).toBe('12');
  });
  it('cannot redeem early or redeem twice; preserves balance on failure', () => {
    const s = openDemo(state(), '10', '1');
    expect(() => redeemDemo(s, s.positions[0])).toThrow();
    const mature = { ...s, epoch: '12' };
    const out = redeemDemo(mature, s.positions[0]);
    expect(out.balanceMist).toBe('99995900000');
    expect(() => redeemDemo(out, s.positions[0])).toThrow();
  });
});
