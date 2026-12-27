import type { SuiGrpcClient } from '@mysten/sui/grpc';
import type { Transaction } from '@mysten/sui/transactions';
import type { Snapshot } from '../../sdk/domain';
import { type buildOpen, isReviewEpochError } from '../../sdk/transactions';

type Deposit = Omit<Parameters<typeof buildOpen>[0], 'epoch'>;

// Keep only scalar values. Subsequent refreshes must never edit an open review.
export function captureDeposit(input: Deposit, snapshot: Snapshot) {
  const validator = snapshot.validators.find((v) => v.address === input.validator);
  if (!validator) throw new Error('Choose an active validator before reviewing your deposit.');
  return Object.freeze({
    ...input,
    epoch: snapshot.epoch,
    epochStartMs: snapshot.epochStartMs,
    epochDurationMs: snapshot.epochDurationMs,
    validatorName: validator.name,
    commissionBps: validator.commissionBps,
    nextEpochCommissionBps: validator.nextEpochCommissionBps,
  });
}

export function matchesDeposit(review: ReturnType<typeof captureDeposit>, snapshot: Snapshot) {
  const validator = snapshot.validators.find((v) => v.address === review.validator);
  return (
    snapshot.epoch === review.epoch &&
    snapshot.epochStartMs === review.epochStartMs &&
    snapshot.epochDurationMs === review.epochDurationMs &&
    validator?.name === review.validatorName &&
    validator.commissionBps === review.commissionBps &&
    validator.nextEpochCommissionBps === review.nextEpochCommissionBps
  );
}

// Transaction.build has no cancellation option. A late build must stop before
// simulation, and a late simulation must never resume the wallet handoff.
export async function preflight(tx: Transaction, client: SuiGrpcClient, cancel?: AbortSignal) {
  const controller = new AbortController();
  const { signal } = controller;
  const cancelled = new DOMException('Transaction checks cancelled.', 'AbortError');
  if (cancel?.aborted) throw cancelled;
  const onCancel = () => controller.abort(cancelled);
  cancel?.addEventListener('abort', onCancel, { once: true });
  const simulate = async () => {
    const bytes = await tx.build({ client });
    signal.throwIfAborted();
    const result = await client.simulateTransaction({ transaction: bytes, signal });
    if (result.FailedTransaction && isReviewEpochError(result.FailedTransaction.status.error))
      throw new Error(
        'The reviewed epoch ended. Refresh your positions and review the deposit again.',
      );
    if (result.FailedTransaction)
      throw new Error(
        result.FailedTransaction.status.error?.message ?? 'Transaction simulation failed.',
      );
  };
  const deadline = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  const timer = window.setTimeout(() => {
    controller.abort(
      new Error('Transaction checks timed out. No signature was requested. Please try again.'),
    );
  }, 20_000);
  try {
    await Promise.race([simulate(), deadline]);
  } finally {
    window.clearTimeout(timer);
    cancel?.removeEventListener('abort', onCancel);
  }
}
