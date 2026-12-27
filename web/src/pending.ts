import { useEffect, useState, useRef, useCallback } from 'react';
import { isValidTransactionDigest } from '@mysten/sui/utils';
import type { SuiGrpcClient } from '@mysten/sui/grpc';
import type { SuiClientTypes } from '@mysten/sui/client';
import type { Snapshot, Position } from '../../sdk/domain';
import { isReviewEpochError } from '../../sdk/transactions';
import {
  change,
  changed,
  matchesAttempt,
  readRevision,
  revisionKey,
  advanceRevision,
  StaleReview,
  forgetReceipt,
  keepReceipt,
  locks,
  read,
  readReceipt,
  type Attempt,
  type RecordEntry,
} from './pendingStorage';

type Refresh = (needsDepositClock?: boolean) => Promise<Snapshot | undefined>;
type Revision = { revision: string };
type Settled = (item: Pending, failure?: string, events?: SuiClientTypes.Event[]) => void;
export type Pending = RecordEntry & {
  terminal?: { failure?: string };
  cleanupError?: boolean;
  state?: 'unknown' | 'backup' | 'volatile' | 'unavailable';
};
type WalletResult = SuiClientTypes.TransactionResult<{
  effects: true;
  transaction: true;
  bcs: true;
}>;
const previous = 'Check the status of your previous wallet request before trying again.';
const lockName = (key: string, target: string) => key + '/' + target;

function userDeclined(error: unknown) {
  const e = error as {
    code?: number;
    context?: { __code?: number };
    name?: string;
    message?: string;
  } | null;
  return (
    e?.code === 4001 ||
    e?.context?.__code === 4001000 ||
    e?.name === 'UserRejectedRequestError' ||
    /^user rejected (the )?(request|transaction)\.?$/i.test(e?.message ?? '')
  );
}

function failureMessage(error: SuiClientTypes.ExecutionError | null | undefined) {
  return isReviewEpochError(error)
    ? 'The reviewed epoch ended. Refresh and review the deposit again. Gas may still apply.'
    : (error?.message ?? 'Onchain execution failed.');
}

function remove(key: string, item: RecordEntry) {
  return change(key, (items) => {
    const next = items.filter((p) =>
      item.intent ? p.intent !== item.intent : p.digest !== item.digest,
    );
    return next.length === items.length ? items : next;
  });
}

// The deadline frees the UI only. Keep the Web Lock through the actual wallet
// response, including after a timeout, account switch or React unmount. The
// browser releases it automatically if the originating document goes away.
async function submit(
  key: string,
  target: string,
  sign: () => Promise<WalletResult>,
  cleanupFailed: (item: Pending) => void,
  revision?: Revision,
  deposit?: Attempt,
  signal?: AbortSignal,
  guard?: () => void,
) {
  if (!key) throw new Error(previous);
  let expired = false;
  let prompted = false;
  const timedOut = 'Wallet checks timed out. No signature was requested. Please try again.';
  let timer: number | undefined;
  const handoff = locks().request(lockName(key, target), { ifAvailable: true }, async (lock) => {
    if (!lock) throw new Error(previous);
    if (expired) return;
    const intent = 'wallet:' + crypto.randomUUID();
    const item = { target, digest: '', intent, createdAt: Date.now(), deposit };
    await change(key, (items) => {
      if (expired) return items;
      if (items.some((entry) => entry.target === target)) throw new Error(previous);
      signal?.throwIfAborted();
      guard?.();
      if (target === 'deposit') {
        if (!revision) throw new Error(previous);
        advanceRevision(key, revision);
      }
      return [...items, item];
    }).catch((error: unknown) => {
      if (error instanceof StaleReview) throw error;
      const reason = error instanceof Error ? error.message : 'Wallet tracking failed.';
      throw new Error(reason + ' No signature was requested.');
    });
    try {
      if (expired) throw new Error(timedOut);
      signal?.throwIfAborted();
      guard?.();
    } catch (error) {
      await remove(key, item);
      throw error;
    }
    let result: WalletResult;
    try {
      prompted = true;
      result = await sign();
    } catch (error) {
      if (!userDeclined(error)) return; // A transport failure can follow broadcast.
      await remove(key, item);
      throw new Error('You declined the wallet request.');
    }
    const tx = result.Transaction ?? result.FailedTransaction;
    if (!tx || !isValidTransactionDigest(tx.digest)) return;
    if (result.FailedTransaction && !expired && !signal?.aborted) {
      const failure = failureMessage(result.FailedTransaction.status.error);
      try {
        await remove(key, item);
      } catch {
        const failed = { ...item, digest: tx.digest, terminal: { failure } };
        cleanupFailed(failed);
        await keepReceipt(key, intent, tx.digest);
      }
      throw new Error(failure + ' Transaction ' + tx.digest);
    }
    try {
      await change(key, (items) => [
        ...items.filter((p) => p.intent !== intent && p.digest !== tx.digest),
        { ...item, digest: tx.digest },
      ]);
    } catch {
      await keepReceipt(key, intent, tx.digest);
    }
  });
  const deadline = new Promise<void>((resolve, reject) => {
    timer = window.setTimeout(() => {
      expired = true;
      if (prompted) resolve();
      else reject(new Error(timedOut));
    }, 90_000);
  });
  try {
    await Promise.race([handoff, deadline]);
  } finally {
    window.clearTimeout(timer);
  }
}

// Never treat an open wallet as a failed submission. Join the per-target queue
// and re-read the marker once the original window has finished or gone away.
async function observe(key: string, item: Pending, signal: AbortSignal) {
  return locks().request(
    lockName(key, item.target),
    { signal },
    async (): Promise<Pending | undefined> => {
      let latest: RecordEntry | undefined;
      try {
        latest = read(key).find((p) => p.intent === item.intent);
      } catch {
        // Losing access to the marker after broadcast must not hide a receipt.
        const { digest } = await readReceipt(key, item.intent!);
        return digest ? { ...item, digest, state: 'volatile' } : { ...item, state: 'unavailable' };
      }
      if (!latest || latest.digest) return latest;
      const receipt = await readReceipt(key, item.intent!);
      if (!receipt.digest) return { ...latest, state: 'unknown' };
      return { ...latest, digest: receipt.digest, state: receipt.volatile ? 'volatile' : 'backup' };
    },
  );
}

async function acknowledge(key: string, item: Pending, refresh: Refresh, reviewed?: Position[]) {
  if (!key || item.state !== 'unknown' || !item.intent || item.digest) throw new Error(previous);
  const intent = item.intent;
  const snapshot = await refresh(item.target === 'deposit');
  if (!snapshot) throw new Error('Refresh failed. Check your connection before retrying.');
  const attempt = item.deposit;
  if (attempt && item.target === 'deposit') {
    const possible = snapshot.positions.filter(
      (p) => !attempt.knownIds?.includes(p.id) && matchesAttempt(p, attempt),
    );
    if (possible.length && possible.some((p) => !reviewed?.some((r) => r.id === p.id)))
      return possible;
  }
  await locks().request(lockName(key, item.target), { ifAvailable: true }, async (lock) => {
    if (!lock || (await readReceipt(key, intent)).digest) throw new Error(previous);
    await change(key, (items) => {
      if (!items.some((p) => p.intent === intent && !p.digest)) throw new Error(previous);
      return items.filter((p) => p.intent !== intent);
    });
  });
}

function initial(key: string) {
  try {
    return key ? read(key) : [];
  } catch {
    // The checked write in submit will stop the request and explain the error.
    return [];
  }
}

export function usePending(client: SuiGrpcClient, scope: string | undefined, settled: Settled) {
  const key = scope ? 'anemone.v1.tx.' + scope : '';
  const [pending, setPending] = useState<Pending[]>(() => initial(key));
  // Final outcomes live only in memory. A reload must ask the node again.
  const terminal = useRef(new Map<string, Pending>());
  const remember = useCallback((item: Pending) => {
    const id = item.intent || item.digest;
    terminal.current.set(id, item);
    setPending((list) => list.map((p) => ((p.intent || p.digest) === id ? item : p)));
  }, []);
  useEffect(() => {
    if (!key) return;
    const sync = (e: Event) => {
      if (e instanceof StorageEvent ? e.key === key : (e as CustomEvent).detail === key) {
        try {
          const saved = read(key);
          setPending(saved.map((p) => terminal.current.get(p.intent || p.digest) ?? p));
        } catch {
          // Keep the current view and status if storage disappears mid-request.
        }
      }
    };
    window.addEventListener(changed, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(changed, sync);
      window.removeEventListener('storage', sync);
    };
  }, [key]);
  useEffect(() => {
    if (!key || !pending.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timers = new Map<string, number>();
    const cleanup = async (item: Pending) => {
      try {
        await remove(key, item);
        terminal.current.delete(item.intent || item.digest);
        if (item.intent && (item.state || item.cleanupError)) forgetReceipt(key, item.intent);
        if (!signal.aborted) setPending((items) => items.filter((p) => p !== item));
      } catch {
        if (signal.aborted) return;
        if (!item.cleanupError) remember({ ...item, cleanupError: true });
        else
          timers.set(
            item.digest,
            window.setTimeout(() => void cleanup(item), 10000),
          );
      }
    };
    const reconcile = async (item: Pending) => {
      try {
        const result = await client.waitForTransaction({
          digest: item.digest,
          include: { events: true },
          timeout: 10000,
          signal,
        });
        if (signal.aborted) return;
        const tx = result.Transaction ?? result.FailedTransaction;
        if (tx.digest !== item.digest) throw new Error('Transaction ID mismatch.');
        const failure = result.FailedTransaction
          ? failureMessage(result.FailedTransaction.status.error)
          : undefined;
        remember({ ...item, terminal: { failure } });
        settled(item, failure, tx.events);
      } catch {
        if (!signal.aborted)
          timers.set(
            item.digest,
            window.setTimeout(() => void reconcile(item), 10000),
          );
      }
    };
    pending.forEach((item) => {
      if (item.terminal) void cleanup(item);
      else if (item.digest) void reconcile(item);
      else if (!item.state) {
        void observe(key, item, signal)
          .catch((): Pending => ({ ...item, state: 'unavailable' }))
          .then((latest) => {
            if (!signal.aborted)
              setPending((items) => items.flatMap((p) => (p === item ? (latest ?? []) : p)));
          });
      }
    });
    return () => {
      controller.abort();
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [key, client, pending, settled, remember]);
  return {
    pending,
    revisionKey: revisionKey(key),
    beginReview: () => ({ revision: key ? readRevision(key) : '' }),
    submit: (
      target: string,
      sign: () => Promise<WalletResult>,
      revision?: Revision,
      deposit?: Attempt,
      signal?: AbortSignal,
      guard?: () => void,
    ) => submit(key, target, sign, remember, revision, deposit, signal, guard),
    acknowledge: (item: Pending, refresh: Refresh, reviewed?: Position[]) =>
      acknowledge(key, item, refresh, reviewed),
    blocked: (target: string) => !!key && read(key).some((p) => p.target === target),
  };
}
