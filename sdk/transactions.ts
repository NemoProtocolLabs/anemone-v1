import { creationFee, rates, type Product } from './terms';
import type { SuiClientTypes } from '@mysten/sui/client';
import { Transaction } from '@mysten/sui/transactions';
import { isValidSuiAddress, normalizeSuiAddress } from '@mysten/sui/utils';
import { U64_MAX, parseAmount, parseTerm, type Position } from './domain';

export function packageId(value: string): string {
  if (!/^0x[0-9a-fA-F]{64}$/.test(value) || BigInt(value) === 0n)
    throw new Error('A valid published Package ID has not been configured.');
  return normalizeSuiAddress(value);
}

// Match Core's E_REVIEW_EPOCH without relying on RPC-specific text.
export function isReviewEpochError(
  error: SuiClientTypes.ExecutionError | null | undefined,
): boolean {
  if (error?.$kind !== 'MoveAbort') return false;
  const { abortCode, location } = error.MoveAbort;
  return (
    abortCode === '6' &&
    location?.module === 'position' &&
    (!location.functionName || location.functionName === 'open')
  );
}

export function buildOpen(input: {
  packageId: string;
  owner: string;
  validator: string;
  amount: string;
  term: string;
  mode: Product;
  poolId: string;
  epoch: string;
}): Transaction {
  const pkg = packageId(input.packageId);
  if (!isValidSuiAddress(input.validator)) throw new Error('Choose a valid validator.');
  if (!/^(0|[1-9]\d{0,19})$/.test(input.epoch))
    throw new Error('Invalid review epoch. Refresh and review your deposit again.');
  if (!input.poolId || !['Strict', 'Flexible'].includes(input.mode))
    throw Error('A product and pool are required together.');
  const reviewedEpoch = BigInt(input.epoch);
  const term = parseTerm(input.term, reviewedEpoch + 1n);
  const tx = new Transaction();
  tx.setSender(input.owner);
  const value = parseAmount(input.amount);
  const payment = creationFee(value, input.mode);
  if (value + payment > U64_MAX) throw Error('Total including creation fee exceeds u64.');
  const [principal, feeCoin] = tx.splitCoins(tx.gas, [value, payment]);
  tx.moveCall({
    target: `${pkg}::position::open`,
    arguments: [
      tx.object('0x5'),
      principal,
      tx.pure.address(input.validator),
      tx.pure.u64(term),
      tx.pure.u64(reviewedEpoch),
      tx.object(packageId(input.poolId)),
      tx.pure.bool(input.mode === 'Flexible'),
      tx.pure.u64(rates.yieldBps),
      tx.pure.u64(rates.exitBps),
      feeCoin,
    ],
  });
  return tx;
}
export function buildRedeem(input: {
  packageId: string;
  owner: string;
  epoch: string;
  position: Position;
  early?: boolean;
  receiving: { objectId: string; version: string; digest: string };
}): Transaction {
  const pkg = packageId(input.packageId);
  if (normalizeSuiAddress(input.owner) !== normalizeSuiAddress(input.position.owner))
    throw new Error('Only the position owner can redeem.');
  const terms = input.position.terms;
  if (
    input.early &&
    (terms?.mode !== 'Flexible' || BigInt(input.epoch) >= BigInt(input.position.unlockEpoch))
  )
    throw Error('Only unmatured Flexible positions allow early exit.');
  if (!input.early && BigInt(input.epoch) < BigInt(input.position.unlockEpoch))
    throw new Error('The position has not matured.');
  if (normalizeSuiAddress(input.receiving.objectId) !== normalizeSuiAddress(input.position.stakeId))
    throw new Error('The stake object does not match this position.');
  const target = `${pkg}::position::${input.early ? 'exit' : 'redeem'}`;
  const tx = new Transaction();
  tx.setSender(input.owner);
  tx.moveCall({
    target,
    arguments: [
      tx.object('0x5'),
      tx.object(input.position.id),
      tx.receivingRef(input.receiving),
      ...(terms ? [tx.object(packageId(terms.poolId))] : []),
      ...(input.early ? [tx.pure.u64(BigInt(input.epoch))] : []),
    ],
  });
  return tx;
}
