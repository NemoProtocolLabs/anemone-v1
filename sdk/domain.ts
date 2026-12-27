export const MIST_PER_SUI = 1_000_000_000n;
export const U64_MAX = 18_446_744_073_709_551_615n;

// Epochs count from native stake activation. Calendar dates are estimates.
export const MAX_TERM_EPOCHS = 1460n;
export const LONG_TERM_EPOCHS = 365n;

export interface Position {
  terms?: {
    mode: import('./terms').Product;
    poolId: string;
    yieldBps: number;
    exitBps: number;
    creationFeeMist?: string;
  };
  bonusMist?: string;
  id: string;
  owner: string;
  validator: string;
  stakeId: string;
  principalMist: string;
  activationEpoch: string;
  termEpochs: string;
  unlockEpoch: string;
  previousTransaction?: string;
}
export interface Validator {
  address: string;
  name: string;
  commissionBps: number;
  nextEpochCommissionBps?: number;
}
export interface Snapshot {
  rewards?: {
    carry: string;
    pool: string;
    treasury: string;
    fees: string;
    creationRevenue?: string;
    paid: string;
    activity: string[];
  };
  epoch: string;
  epochStartMs: number;
  epochDurationMs: number;
  // Latest executed checkpoint in this epoch, when available on Testnet.
  checkpointMs?: number;
  balanceMist: string;
  positions: Position[];
  validators: Validator[];
}

export function parseAmount(value: string): bigint {
  if (!/^(0|[1-9]\d*)(\.\d{1,9})?$/.test(value))
    throw new Error('Enter a valid SUI amount with up to 9 decimal places.');
  const [whole, fraction = ''] = value.split('.');
  const amount = BigInt(whole) * MIST_PER_SUI + BigInt(fraction.padEnd(9, '0'));
  if (amount < MIST_PER_SUI) throw new Error('Native staking requires at least 1 SUI.');
  if (amount > U64_MAX) throw new Error('The amount exceeds the onchain u64 limit.');
  return amount;
}

export function parseTerm(value: string, activationEpoch = 0n): bigint {
  if (!/^[1-9]\d*$/.test(value)) throw new Error('Choose at least 1 complete active epoch.');
  if (value.length > 4 || BigInt(value) > MAX_TERM_EPOCHS)
    throw new Error('Choose 1 to 1,460 epochs. The maximum is about four years after activation.');
  const term = BigInt(value);
  if (term > U64_MAX - activationEpoch)
    throw new Error('The term exceeds the onchain epoch range.');
  return term;
}

export function formatSui(mist: string | bigint, digits = 9): string {
  const amount = BigInt(mist);
  const whole = amount / MIST_PER_SUI;
  const fraction = (amount % MIST_PER_SUI)
    .toString()
    .padStart(9, '0')
    .slice(0, digits)
    .replace(/0+$/, '');
  return whole.toLocaleString('en-US') + (fraction ? `.${fraction}` : '');
}
export function status(position: Position, epoch: string): 'pending' | 'locked' | 'matured' {
  if (BigInt(epoch) < BigInt(position.activationEpoch)) return 'pending';
  return BigInt(epoch) >= BigInt(position.unlockEpoch) ? 'matured' : 'locked';
}
export function shortId(id: string): string {
  return `${id.slice(0, 6)}…${id.slice(-4)}`;
}
// Alpha supports only the nominal one-day epoch used by its calendar and long-lock notice.
const SUPPORTED_EPOCH_MS = 86_400_000;
export function estimatedMaturity(unlock: string, snapshot: Snapshot): Date {
  if (
    !Number.isSafeInteger(snapshot.epochStartMs) ||
    snapshot.epochStartMs <= 0 ||
    snapshot.epochDurationMs !== SUPPORTED_EPOCH_MS
  )
    return new Date(NaN);
  return new Date(
    snapshot.epochStartMs +
      Number(BigInt(unlock) - BigInt(snapshot.epoch)) * snapshot.epochDurationMs,
  );
}

// Allow for device clock skew and node latency. A stalled node must not keep
// authorizing new deposits merely by returning the same valid-looking epoch.
const CLOCK_TOLERANCE_MS = 120_000;

export function trustedClock(snapshot: Snapshot, mode: 'demo' | 'testnet' = 'testnet') {
  const { checkpointMs, epochStartMs, epochDurationMs } = snapshot;
  if (!Number.isFinite(estimatedMaturity(snapshot.epoch, snapshot).getTime())) return false;
  return (
    mode === 'demo' ||
    (checkpointMs !== undefined &&
      Number.isSafeInteger(checkpointMs) &&
      Math.abs(Date.now() - checkpointMs) <= CLOCK_TOLERANCE_MS &&
      checkpointMs >= epochStartMs &&
      checkpointMs < epochStartMs + epochDurationMs)
  );
}

export function depositSchedule(
  term: string,
  snapshot: Snapshot,
  mode: 'demo' | 'testnet' = 'testnet',
) {
  const activation = BigInt(snapshot.epoch) + 1n;
  const duration = parseTerm(term, activation);
  const unlock = (activation + duration).toString();
  const date = estimatedMaturity(unlock, snapshot);
  if (!Number.isFinite(date.getTime()))
    throw new Error('Maturity date unavailable. Refresh before depositing.');
  if (
    !trustedClock(snapshot, mode) ||
    (mode === 'testnet' && date.getTime() <= Math.max(Date.now(), snapshot.checkpointMs!))
  )
    throw new Error(
      'Cannot verify the maturity date. Check your device clock and refresh before depositing.',
    );
  const hours = snapshot.epochDurationMs / 3_600_000;
  return {
    unlock,
    date,
    long: duration >= LONG_TERM_EPOCHS,
    hours,
    years: (Number(duration) * hours) / (365 * 24),
  };
}

export function assertPosition(position: Position): void {
  for (const value of [
    position.principalMist,
    position.activationEpoch,
    position.termEpochs,
    position.unlockEpoch,
  ]) {
    if (!/^\d+$/.test(value) || BigInt(value) > U64_MAX)
      throw new Error('Position fields are outside the valid range.');
  }
  if (
    BigInt(position.termEpochs) < 1n ||
    BigInt(position.activationEpoch) + BigInt(position.termEpochs) !== BigInt(position.unlockEpoch)
  ) {
    throw new Error('Position term fields are inconsistent.');
  }
}
