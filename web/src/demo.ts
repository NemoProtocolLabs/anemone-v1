import { creationFee, rates, type Product } from '../../sdk/terms';
import { allocate, quote, capacity, minRewardTerm } from '../../sdk/rewards';
import { status, formatSui } from '../../sdk/domain';
import {
  assertPosition,
  parseAmount,
  depositSchedule,
  type Position,
  type Snapshot,
} from '../../sdk/domain';

export const DEMO_OWNER = '0x' + 'a'.repeat(64);
const VALIDATOR = '0x' + 'b'.repeat(64);
const demoValidators = () => [
  { address: VALIDATOR, name: 'Nemo Demo Validator', commissionBps: 200 },
];
const id = (n: number) => `0x${n.toString(16).padStart(64, '0')}`;
export const DEMO_KEY = 'anemone.tide.alpha6.demo';
export const demoPosition = (
  n: number,
  amount: string,
  activation: string,
  term: string,
): Position => ({
  id: id(n),
  owner: DEMO_OWNER,
  validator: VALIDATOR,
  stakeId: id(n + 10000),
  principalMist: parseAmount(amount).toString(),
  activationEpoch: activation,
  termEpochs: term,
  unlockEpoch: (BigInt(activation) + BigInt(term)).toString(),
});
export function initialDemo(reset = false): Snapshot {
  const defaults: Snapshot = {
    epoch: '920',
    epochStartMs: Date.now(),
    epochDurationMs: 86400000,
    balanceMist: '2500000000000',
    positions: [
      { ...demoPosition(1, '1200', '900', '30'), terms: demoTerms('Strict') },
      { ...demoPosition(2, '800', '889', '30'), terms: { ...demoTerms('Flexible'), yieldBps: 0 } },
    ],
    validators: demoValidators(),
  };
  return reset ? sampleExit(defaults) : (storedDemo() ?? sampleExit(defaults));
}
function storedDemo(): Snapshot | undefined {
  try {
    const saved = localStorage.getItem(DEMO_KEY);
    if (!saved) return undefined;
    const state: Snapshot = JSON.parse(saved);
    if (
      !/^\d+$/.test(state.epoch) ||
      !/^\d+$/.test(state.balanceMist) ||
      !Array.isArray(state.positions) ||
      !state.validators.length
    )
      return undefined;
    state.positions.forEach(assertPosition);
    return { ...state, validators: demoValidators() };
  } catch {
    return undefined;
  }
}
// Serialize writers where possible. Always compare the state the saver saw
// with the latest persisted state before replacing a whole Demo portfolio.
export async function saveDemo(previous: Snapshot, next: Snapshot, signal?: AbortSignal) {
  const write = () => {
    if (signal?.aborted) return 'cancelled' as const;
    const saved = storedDemo();
    if (saved && JSON.stringify(saved) !== JSON.stringify(previous)) return 'conflict' as const;
    localStorage.setItem(DEMO_KEY, JSON.stringify(next));
    return 'saved' as const;
  };
  try {
    return navigator.locks ? await navigator.locks.request(DEMO_KEY, { signal }, write) : write();
  } catch {
    return signal?.aborted ? ('cancelled' as const) : ('unavailable' as const);
  }
}
const demoTerms = (mode: Product) => ({ ...rates, poolId: id(987654), mode });
const blank = {
  carry: '0',
  pool: '0',
  treasury: '0',
  fees: '0',
  creationRevenue: '0',
  paid: '0',
  activity: [] as string[],
};
export function demoQuote(p: Position, epoch: string) {
  const elapsed = BigInt(epoch) - BigInt(p.activationEpoch);
  const amount = BigInt(p.principalMist);
  return quote(p, epoch, amount + (elapsed > 0n && p.terms ? (amount * elapsed) / 10000n : 0n));
}
function distribute(
  s: Snapshot,
  credit: bigint,
  treasury: bigint,
  recycled: bigint,
  label: string,
) {
  const r = s.rewards ?? blank;
  const { positions, carry } = allocate(s.positions, s.epoch, BigInt(r.carry) + credit + recycled);
  return {
    ...s,
    positions,
    rewards: {
      ...r,
      carry: String(carry),
      pool: String(BigInt(r.pool) + credit),
      treasury: String(BigInt(r.treasury) + treasury),
      activity: [
        label +
          ' · ' +
          formatSui(credit) +
          ' SUI to savers · ' +
          formatSui(treasury) +
          ' SUI to treasury' +
          (recycled ? ' · ' + formatSui(recycled) + ' SUI bonus recycled' : ''),
        ...r.activity,
      ].slice(0, 20),
    },
  };
}
export function sampleExit(s: Snapshot) {
  return distribute(s, 22400000000n, 5600000000n, 0n, '#' + s.epoch + ' · Sample exit');
}
export function advanceClock(s: Snapshot, steps: bigint) {
  const epoch = BigInt(s.epoch) + steps;
  let positions = s.positions;
  const rewards = { ...(s.rewards ?? blank) };
  if (BigInt(rewards.carry)) {
    const first = positions
      .filter(
        (p) =>
          p.terms &&
          BigInt(p.termEpochs) >= minRewardTerm &&
          BigInt(p.unlockEpoch) > BigInt(s.epoch),
      )
      .reduce((min, p) => {
        const eligible = BigInt(p.activationEpoch) + 1n;
        return eligible < min ? eligible : min;
      }, epoch);
    const next = allocate(positions, String(first), BigInt(rewards.carry));
    positions = next.positions;
    rewards.carry = String(next.carry);
  }
  return {
    ...s,
    positions,
    rewards,
    epoch: String(epoch),
    epochStartMs: s.epochStartMs + Number(steps) * s.epochDurationMs,
  };
}
export function openDemo(
  snapshot: Snapshot,
  amount: string,
  term: string,
  mode: Product = 'Strict',
): Snapshot {
  const mist = parseAmount(amount);
  const activation = BigInt(snapshot.epoch) + 1n;
  depositSchedule(term, snapshot, 'demo');
  if (
    BigInt(term) >= minRewardTerm &&
    snapshot.positions.filter(
      (p) => BigInt(p.termEpochs) >= minRewardTerm && status(p, snapshot.epoch) !== 'matured',
    ).length >= capacity
  )
    throw Error('Reward pool full. Try again after a position matures.');
  const payment = creationFee(mist, mode);
  const r = snapshot.rewards ?? blank;
  if (mist + payment > BigInt(snapshot.balanceMist)) throw new Error('Insufficient demo balance.');
  return {
    ...snapshot,
    balanceMist: (BigInt(snapshot.balanceMist) - mist - payment).toString(),
    rewards: {
      ...r,
      creationRevenue: String(BigInt(r.creationRevenue ?? 0) + payment),
      activity: [
        `#${snapshot.epoch} · ${mode} CD · ${formatSui(payment)} SUI creation fee to treasury`,
        ...r.activity,
      ].slice(0, 20),
    },
    positions: [
      {
        ...demoPosition(Date.now(), amount, activation.toString(), term),
        terms: { ...demoTerms(mode), creationFeeMist: String(payment) },
      },
      ...snapshot.positions,
    ],
  };
}
export function redeemDemo(snapshot: Snapshot, position: Position, early = false): Snapshot {
  const p = snapshot.positions.find((x) => x.id === position.id);
  if (!p || p.owner !== DEMO_OWNER) throw Error('Position unavailable.');
  const state = status(p, snapshot.epoch);
  if (early ? p.terms?.mode !== 'Flexible' || state === 'matured' : state !== 'matured')
    throw Error('Position is locked or the review has changed.');
  const q = demoQuote(p, snapshot.epoch);
  const next = {
    ...snapshot,
    positions: snapshot.positions.filter((x) => x.id !== p.id),
    balanceMist: String(BigInt(snapshot.balanceMist) + q.returned),
  };
  if (state === 'locked')
    return distribute(next, q.pool, q.exitShare, q.bonus, '#' + snapshot.epoch + ' · Early exit');
  const r = snapshot.rewards ?? blank;
  const label = state === 'pending' ? 'Cancellation' : 'Redemption';
  return {
    ...next,
    rewards: {
      ...r,
      paid: String(BigInt(r.paid) + q.bonus),
      fees: String(BigInt(r.fees) + q.yieldFee),
      activity: [
        '#' +
          snapshot.epoch +
          ' · ' +
          label +
          ' · ' +
          formatSui(q.returned) +
          ' SUI returned · ' +
          formatSui(q.yieldFee) +
          ' SUI yield fee',
        ...r.activity,
      ].slice(0, 20),
    },
  };
}
