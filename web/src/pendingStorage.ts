import { isValidSuiObjectId, isValidTransactionDigest } from '@mysten/sui/utils';

import { parseAmount, type Position } from '../../sdk/domain';

export type Attempt = {
  mode?: string;
  amount: string;
  term: string;
  validator?: string;
  knownIds?: string[];
};

export function matchesAttempt(p: Position, attempt: Attempt) {
  return (
    (!attempt.mode || (p.terms?.mode ?? 'Strict') === attempt.mode) &&
    p.termEpochs === attempt.term &&
    (!attempt.validator || p.validator.toLowerCase() === attempt.validator.toLowerCase()) &&
    p.principalMist === parseAmount(attempt.amount).toString()
  );
}

export class StaleReview extends Error {}

export const revisionKey = (key: string) => 'anemone.v1.review.' + key;
export function readRevision(key: string) {
  try {
    return localStorage.getItem(revisionKey(key)) ?? '';
  } catch {
    throw new Error(storageError);
  }
}

// Called inside the account lock. A completed request can disappear from the
// pending list while another tab is still simulating an older deposit.
export function advanceRevision(key: string, review: { revision: string }) {
  if (readRevision(key) !== review.revision)
    throw new StaleReview(
      'Another tab started a deposit. Review your deposit again. No signature was requested.',
    );
  const next = crypto.randomUUID();
  try {
    localStorage.setItem(revisionKey(key), next);
    if (readRevision(key) !== next) throw new Error();
    review.revision = next;
  } catch {
    throw new Error(storageError);
  }
}
export type RecordEntry = {
  digest: string;
  target: string;
  intent?: string;
  createdAt?: number;
  deposit?: Attempt;
};

export const changed = 'anemone:pending';
const storageError =
  'Browser storage is unavailable. Enable storage and check wallet activity before retrying. For redemption, you can also use the standalone CLI.';
const lockError =
  'This browser cannot coordinate wallet requests across tabs. Use a secure browser with Web Locks support or the standalone redemption CLI.';

export function locks() {
  if (!navigator.locks?.request) throw new Error(lockError);
  return navigator.locks;
}

function valid(p: RecordEntry) {
  return (
    p &&
    typeof p.digest === 'string' &&
    (isValidTransactionDigest(p.digest) ||
      (!p.digest && typeof p.intent === 'string' && p.intent.startsWith('wallet:'))) &&
    typeof p.target === 'string' &&
    (p.target === 'deposit' || isValidSuiObjectId(p.target))
  );
}

// Keep Alpha.2 records readable. Only use persisted input fields, never transient
// UI state such as whether a wallet prompt is still open.
export function read(key: string): RecordEntry[] {
  try {
    const saved: RecordEntry[] = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(saved) || !saved.every(valid)) throw new Error();
    return saved.map(({ digest, target, intent, createdAt, deposit }) => ({
      digest,
      target,
      intent,
      createdAt: Number.isSafeInteger(createdAt) ? createdAt : undefined,
      deposit:
        typeof deposit?.amount === 'string' && typeof deposit.term === 'string'
          ? {
              amount: deposit.amount,
              term: deposit.term,
              mode: deposit.mode,
              validator: typeof deposit.validator === 'string' ? deposit.validator : undefined,
              knownIds: Array.isArray(deposit.knownIds)
                ? deposit.knownIds.filter((id) => typeof id === 'string')
                : undefined,
            }
          : undefined,
    }));
  } catch {
    throw new Error(storageError);
  }
}

// A short lock protects the account's shared list even when different positions
// are submitted or reconciled concurrently. Never hold it while waiting for UI or RPC.
export function change(key: string, edit: (items: RecordEntry[]) => RecordEntry[]) {
  return locks().request(key, () => {
    const current = read(key);
    const next = edit(current);
    if (next === current) return;
    try {
      if (next.length) {
        const json = JSON.stringify(next);
        localStorage.setItem(key, json);
        if (localStorage.getItem(key) !== json) throw new Error();
      } else {
        localStorage.removeItem(key);
        if (localStorage.getItem(key) !== null) throw new Error();
      }
    } catch {
      throw new Error(storageError);
    }
    window.dispatchEvent(new CustomEvent(changed, { detail: key }));
  });
}

// After broadcast a digest must remain available if localStorage can no longer
// update the original marker. Store only the digest under its scoped intent.
function backup(key: string, value?: string | null): Promise<string | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('anemone-wallet-receipts', 1);
    let expired = false;
    const timer = window.setTimeout(() => {
      expired = true;
      reject(new Error('Receipt storage did not respond.'));
    }, 3500);
    open.onupgradeneeded = () => open.result.createObjectStore('receipts');
    open.onerror = () => {
      window.clearTimeout(timer);
      reject(open.error);
    };
    open.onsuccess = () => {
      const db = open.result;
      if (expired) return db.close();
      const tx = db.transaction('receipts', value === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore('receipts');
      const request =
        value === undefined
          ? store.get(key)
          : value === null
            ? store.delete(key)
            : store.put(value, key);
      tx.oncomplete = () => {
        window.clearTimeout(timer);
        const data = request.result;
        resolve(typeof data === 'string' && isValidTransactionDigest(data) ? data : undefined);
      };
      tx.onabort = () => {
        window.clearTimeout(timer);
        reject(tx.error);
      };
      db.close();
    };
  });
}
const unsaved = new Map<string, string>();

export async function keepReceipt(key: string, intent: string, digest: string) {
  const id = key + '/' + intent;
  unsaved.set(id, digest);
  try {
    await backup(id, digest);
    unsaved.delete(id);
  } catch {
    // Preserve the digest in this tab and the pre-signature intent on disk.
  }
}

export async function readReceipt(key: string, intent: string) {
  const id = key + '/' + intent;
  const digest = unsaved.get(id);
  if (digest) return { digest, volatile: true };
  return { digest: await backup(id), volatile: false };
}

export function forgetReceipt(key: string, intent: string) {
  const id = key + '/' + intent;
  unsaved.delete(id);
  void backup(id, null).catch(() => {});
}
