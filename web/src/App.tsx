import { PoolStats } from './PoolStats';
import { Products, Rewards, Payment } from './Tide';
import { creationBps, creationFee, type Product } from '../../sdk/terms';
import { advanceClock, demoQuote, sampleExit } from './demo';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useCurrentAccount, useCurrentClient, useDAppKit } from '@mysten/dapp-kit-react';
import { ConnectButton } from '@mysten/dapp-kit-react/ui';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  Check,
  ChevronDown,
  CircleHelp,
  Copy,
  ExternalLink,
  Download,
  Layers3,
  LoaderCircle,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Sprout,
  Terminal,
  Wallet,
  X,
} from 'lucide-react';
import { captureDeposit, matchesDeposit, preflight } from './review';
import directCommand from './recover-command.txt?raw';
import { openedPosition, savingsReceipt } from '../../sdk/receipt';
import { matchesAttempt, StaleReview } from './pendingStorage';
import { usePending, type Pending } from './pending';
import { isValidSuiObjectId, normalizeSuiAddress } from '@mysten/sui/utils';
import { version } from '../../package.json';
import { NemoBrand, SuiMark } from './Brand';
import { assertTestnet, getPosition, getSnapshot, receivingRef } from '../../sdk/client';
import {
  estimatedMaturity,
  trustedClock,
  formatSui,
  parseAmount,
  depositSchedule,
  shortId,
  status,
  type Position,
  type Snapshot,
} from '../../sdk/domain';
import { buildOpen, buildRedeem, packageId } from '../../sdk/transactions';
import { DEMO_KEY, DEMO_OWNER, initialDemo, openDemo, redeemDemo, saveDemo } from './demo';
import { WalletStatus } from './WalletStatus';
import { MODE, PACKAGE_ID, POOL_ID } from './dapp-kit';

type View = 'rewards' | 'overview' | 'positions' | 'recovery' | 'about';
type Review =
  | {
      kind: 'open';
      token: { revision: string };
      deposit: ReturnType<typeof captureDeposit>;
      schedule: ReturnType<typeof depositSchedule>;
    }
  | { kind: 'redeem'; position: Position; epoch: string; early: boolean; byId: boolean };
const DEMO = MODE === 'demo';
const EMPTY: Snapshot = {
  epoch: '0',
  epochStartMs: 0,
  epochDurationMs: 86400000,
  balanceMist: '0',
  positions: [],
  validators: [],
};
const labels = { pending: 'Pending activation', locked: 'Locked', matured: 'Ready to redeem' };
const dateText = (d: Date) =>
  Number.isFinite(d.getTime())
    ? d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
    : 'Date outside the estimated calendar range';
const commission = (bps?: number) =>
  bps === undefined ? 'Unavailable' : (bps / 100).toFixed(2) + '%';
const message = (e: unknown) =>
  e instanceof Error ? e.message : 'Something went wrong. Please try again.';

export function App() {
  const account = useCurrentAccount();
  const owner = DEMO ? DEMO_OWNER : account?.address;
  return <Savings key={owner ?? 'disconnected'} owner={owner} />;
}

function Savings({ owner }: { owner?: string }) {
  const client = useCurrentClient(),
    kit = useDAppKit();
  const active = useRef(false);
  const checks = useRef<AbortController | null>(null);
  const currentReview = useRef<Review | null>(null);
  const initialSelection = useRef(true);
  const [receipt, setReceipt] = useState<{ position: Position; digest: string }>();
  const [lookupExpired, setLookupExpired] = useState(false);
  const lookupAt = useRef(0);
  const [unavailableStorage, setUnavailableStorage] = useState(false);
  const [longConfirmed, setLongConfirmed] = useState(false);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [manualCopy, setManualCopy] = useState('');
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      checks.current?.abort();
    };
  }, []);
  const [product, setProduct] = useState<Product>('Strict');
  const selectProduct = (mode: Product) => {
    setProduct(mode);
    setAgreed(false);
    setLongConfirmed(false);
  };
  const [view, setView] = useState<View>('overview');
  const [snapshot, setSnapshot] = useState<Snapshot>(() => (DEMO ? initialDemo() : EMPTY));
  const [amount, setAmount] = useState('1'),
    [term, setTerm] = useState('30'),
    [validator, setValidator] = useState('');
  const [agreed, setAgreed] = useState(false),
    [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [digest, setDigest] = useState('');
  const [fresh, setFresh] = useState(DEMO),
    [filter, setFilter] = useState('all'),
    [lookup, setLookup] = useState('');
  const [found, setFound] = useState<Position | null>(null),
    [loading, setLoading] = useState(false),
    [finding, setFinding] = useState(false),
    [syncError, setSyncError] = useState(''),
    [lookupEpoch, setLookupEpoch] = useState('');
  const matchedId = useRef('');
  const lookupRequest = useRef(0);
  const request = useRef(0),
    modal = useRef<HTMLDialogElement>(null),
    executing = useRef(false);
  const configured =
    DEMO ||
    (() => {
      try {
        packageId(PACKAGE_ID);
        return true;
      } catch {
        return false;
      }
    })();
  const refresh = useCallback(
    async (needsDepositClock = false) => {
      if (DEMO) return;
      const seq = ++request.current;
      setLoading(true);
      try {
        const next = await getSnapshot(client, PACKAGE_ID, owner);
        if (request.current === seq) {
          setSnapshot(next);
          if (seq > lookupAt.current) {
            const id = matchedId.current;
            if (id && !next.positions.some((p) => p.id === id)) {
              matchedId.current = '';
              setFound(null);
              setLookupExpired(true);
            }
          }
          setLastSync(new Date());
          setFresh(true);
          setSyncError('');
          if (needsDepositClock) {
            try {
              depositSchedule('1', next);
            } catch {
              return;
            }
          }
          return next;
        }
      } catch (e) {
        if (request.current === seq) {
          setSyncError(message(e));
          setFresh(false);
        }
      } finally {
        if (request.current === seq) setLoading(false);
      }
      return;
    },
    [client, owner],
  );
  useEffect(() => {
    if (DEMO) return;
    void refresh();
    const timer = setInterval(() => void refresh(), 20000);
    return () => {
      ++request.current;
      clearInterval(timer);
    };
  }, [refresh]);
  useEffect(() => {
    if (!snapshot.validators.length) return;
    if (initialSelection.current) {
      initialSelection.current = false;
      setValidator(snapshot.validators[0].address);
    } else if (validator && !snapshot.validators.some((v) => v.address === validator)) {
      setValidator('');
      setAgreed(false);
    }
  }, [validator, snapshot.validators]);
  const initialSnapshot = useRef(snapshot);
  const syncDemo = useCallback(() => {
    checks.current?.abort();
    setSnapshot(initialDemo());
    setFound(null);
    setAgreed(false);
    setLongConfirmed(false);
    setReview(null);
    setError('');
    setNotice('The demo changed in another tab. Review the updated positions before continuing.');
  }, []);
  useEffect(() => {
    if (!DEMO) return;
    let mounted = true;
    const changed = (event: StorageEvent) => {
      if (event.key === DEMO_KEY || event.key === null) syncDemo();
    };
    window.addEventListener('storage', changed);
    const initial = initialSnapshot.current;
    void saveDemo(initial, initial).then((result) => {
      if (!mounted) return;
      if (result === 'conflict') syncDemo();
      setUnavailableStorage(result === 'unavailable');
    });
    return () => {
      mounted = false;
      window.removeEventListener('storage', changed);
    };
  }, [syncDemo]);
  const updateDemo = async (next: Snapshot, signal?: AbortSignal) => {
    if (signal?.aborted) return false;
    const result = unavailableStorage ? 'unavailable' : await saveDemo(snapshot, next, signal);
    if (result === 'cancelled' || (signal?.aborted && result === 'unavailable')) return false;
    if (result === 'conflict') {
      syncDemo();
      return false;
    }
    setUnavailableStorage(result === 'unavailable');
    setSnapshot(next);
    setFound(null);
    return true;
  };
  useEffect(() => {
    if (review && !modal.current?.open) modal.current?.showModal();
    if (!review && modal.current?.open) modal.current.close();
  }, [review]);
  const settled = useCallback<Parameters<typeof usePending>[2]>(
    (item: Pending, failure, events) => {
      if (!active.current) return;
      setDigest(item.digest);
      setReceipt(undefined);
      if (!failure && owner && item.target === 'deposit' && item.deposit) {
        const p = openedPosition(events, PACKAGE_ID, owner);
        try {
          if (p && matchesAttempt(p, item.deposit))
            setReceipt({ position: p, digest: item.digest });
        } catch {
          // A legacy or damaged local attempt cannot identify the opening event.
        }
      }
      if (failure) {
        setError(failure + ' Transaction ' + item.digest);
        setNotice('');
      } else {
        setNotice(
          item.target === 'deposit'
            ? 'Deposit confirmed. Your savings are recorded on Sui.'
            : 'Redemption confirmed. Check your wallet for the payout.',
        );
        if (matchedId.current === item.target) matchedId.current = '';
        setFound((p) => (p?.id === item.target ? null : p));
      }
      void refresh();
    },
    [refresh, owner],
  );
  const { pending, submit, acknowledge, blocked, revisionKey, beginReview } = usePending(
    client,
    !DEMO && owner && configured ? 'testnet.' + PACKAGE_ID + '.' + owner : undefined,
    settled,
  );
  const calendar = fresh && trustedClock(snapshot, DEMO ? 'demo' : 'testnet');
  const locked = snapshot.positions.filter((p) => status(p, snapshot.epoch) === 'locked');
  const awaiting = snapshot.positions.filter((p) => status(p, snapshot.epoch) === 'pending');
  const foundEpoch =
    found && BigInt(lookupEpoch || 0) > BigInt(snapshot.epoch) ? lookupEpoch : snapshot.epoch;
  const advanceDemo = async (steps: bigint, mature = false) => {
    const updated = await updateDemo(advanceClock(snapshot, steps));
    if (updated && mature && filter !== 'all') setFilter('matured');
  };

  const matured = snapshot.positions.filter((p) => status(p, snapshot.epoch) === 'matured');
  const total = snapshot.positions.reduce((s, p) => s + BigInt(p.principalMist), 0n),
    ready = matured.reduce((s, p) => s + BigInt(p.principalMist), 0n);
  const selectedValidator = snapshot.validators.find((v) => v.address === validator);
  const portfolioKnown = !!owner && configured && (DEMO || !!lastSync);
  const portfolioMessage = !owner
    ? 'Connect your wallet'
    : !configured
      ? 'Awaiting deployment'
      : syncError
        ? 'Positions unavailable'
        : 'Loading positions…';
  let formError = '';
  let payment = 0n,
    debit = 0n;
  let schedule: ReturnType<typeof depositSchedule> | undefined;
  let termError = '';
  try {
    if (fresh) schedule = depositSchedule(term, snapshot, DEMO ? 'demo' : 'testnet');
  } catch (e) {
    termError = message(e);
  }
  const estimatedUnlock = schedule?.unlock;

  try {
    const value = parseAmount(amount);
    payment = creationFee(value, product);
    debit = value + payment;
    if (fresh && owner && debit >= BigInt(snapshot.balanceMist))
      formError = 'Insufficient balance. Leave some SUI available for network gas.';
  } catch (e) {
    formError = message(e);
  }
  const changedReview =
    review?.kind === 'open' &&
    (!!formError ||
      !schedule ||
      !matchesDeposit(review.deposit, snapshot) ||
      review.deposit.mode !== product ||
      review.deposit.amount !== amount ||
      review.deposit.term !== term ||
      review.deposit.validator !== validator);
  const signing = busy === 'Confirm in your wallet';
  useLayoutEffect(() => {
    const removed =
      review?.kind === 'redeem' &&
      (review.byId ? !found : !snapshot.positions.some((p) => p.id === review.position.id));
    const invalid = changedReview || removed;
    const consentMissing =
      review?.kind === 'open' && (!agreed || (review.schedule.long && !longConfirmed));
    currentReview.current = invalid || consentMissing ? null : review;
    if (invalid && !signing) {
      checks.current?.abort();
      setReview(null);
      setAgreed(false);
      setLongConfirmed(false);
      setError(
        removed
          ? 'Position no longer listed. Check your wallet and look it up again.'
          : 'Network data, balance or validator terms changed. Review your deposit again.',
      );
    }
  }, [review, changedReview, found, snapshot.positions, signing, agreed, longConfirmed]);
  useEffect(() => {
    if (DEMO || !owner || review?.kind !== 'open' || signing) return;
    const invalidate = (e: StorageEvent) => {
      if (e.key !== revisionKey && e.key !== null) return;
      try {
        if (e.key !== null && beginReview().revision === review.token.revision) return;
      } catch {
        // Do not keep a draft whose revision can no longer be checked.
      }
      checks.current?.abort();
      currentReview.current = null;
      setReview(null);
      setLongConfirmed(false);
      setAgreed(false);
      setError('Another tab changed the deposit history. Review your deposit again.');
    };
    window.addEventListener('storage', invalidate);
    return () => window.removeEventListener('storage', invalidate);
  }, [owner, review, signing, revisionKey, beginReview]);
  const dismissReview = () => {
    if (signing) return;
    currentReview.current = null;
    checks.current?.abort();
    setReview(null);
    setLongConfirmed(false);
  };
  const poolConfigured = DEMO || (isValidSuiObjectId(POOL_ID) && BigInt(POOL_ID) !== 0n);
  const canOpen =
    poolConfigured &&
    configured &&
    !!owner &&
    fresh &&
    !!selectedValidator &&
    !!schedule &&
    !formError &&
    agreed &&
    !pending.some((item) => item.target === 'deposit');
  const changeView = (next: View) => {
    setView(next);
    setManualCopy('');
    setError('');
    window.scrollTo({ top: 0 });
  };
  const reviewOpen = () => {
    if (!owner || !canOpen || !schedule) return;
    setLongConfirmed(false);
    setError('');
    setDigest('');
    let token;
    try {
      token = beginReview();
    } catch (e) {
      setError(message(e));
      return;
    }
    setReview({
      kind: 'open',
      token,
      deposit: captureDeposit(
        { owner, packageId: PACKAGE_ID, mode: product, poolId: POOL_ID, amount, term, validator },
        snapshot,
      ),
      schedule,
    });
  };
  const reviewRedeem = (position: Position, byId = false) => {
    setError('');
    setDigest('');
    const epoch = byId ? foundEpoch : snapshot.epoch;
    setReview({
      kind: 'redeem',
      position,
      byId,
      epoch,
      early: status(position, epoch) !== 'matured',
    });
  };
  async function execute() {
    if (!review || executing.current || !owner) return;
    executing.current = true;
    setError('');
    setNotice('');
    setDigest('');
    const signingOwner = owner;
    const controller = new AbortController();
    checks.current = controller;
    const target = review.kind === 'open' ? 'deposit' : review.position.id;
    try {
      if (blocked(target)) throw new Error('Wait for your previous transaction to be confirmed.');
      if (
        review.kind === 'redeem' &&
        review.byId &&
        lookup.trim().toLowerCase() !== review.position.id.toLowerCase()
      )
        throw new Error('Find this position again before redeeming.');
      if (
        review.kind === 'open' &&
        (!canOpen || changedReview || (review.schedule.long && !longConfirmed))
      )
        throw new Error(
          'Position details have changed. Review the amount, term, and risk acknowledgment again.',
        );
      if (DEMO) {
        setBusy('Updating your demo position');
        const next =
          review.kind === 'open'
            ? openDemo(snapshot, review.deposit.amount, review.deposit.term, review.deposit.mode)
            : redeemDemo(snapshot, review.position, review.early);
        if (!(await updateDemo(next, controller.signal))) return;
        setAgreed(false);
        setFilter('all');
        setNotice(
          review.kind === 'open'
            ? `Demo position created. ${amount} SUI in ${product}. Maturity at epoch #${next.positions[0].unlockEpoch}. No onchain transaction was sent.`
            : `Demo redemption complete. ${formatSui(BigInt(next.balanceMist) - BigInt(snapshot.balanceMist))} SUI returned to your demo wallet.`,
        );
        setReview(null);
        if (review.kind === 'open') changeView('positions');
        else window.scrollTo({ top: 0 });
        return;
      }
      setBusy('Checking onchain state');
      await assertTestnet(client);
      controller.signal.throwIfAborted();
      let tx;
      let signingSnapshot: Snapshot | undefined;
      const checkDeposit = async (draft: Extract<Review, { kind: 'open' }>) => {
        const latest = await getSnapshot(client, PACKAGE_ID, signingOwner);
        controller.signal.throwIfAborted();
        const changed =
          !matchesDeposit(draft.deposit, latest) ||
          parseAmount(draft.deposit.amount) +
            creationFee(parseAmount(draft.deposit.amount), draft.deposit.mode) >=
            BigInt(latest.balanceMist);
        if (changed || !trustedClock(latest)) {
          setSnapshot(latest);
          setLastSync(new Date());
          setReview(null);
          setAgreed(false);
          setLongConfirmed(false);
          if (!trustedClock(latest)) depositSchedule(draft.deposit.term, latest);
          throw new Error('Validator, epoch or balance changed. Review your deposit again.');
        }
        depositSchedule(draft.deposit.term, latest);
        return latest;
      };
      if (review.kind === 'open') {
        await checkDeposit(review);
        tx = buildOpen(review.deposit);
      } else {
        const [position, { systemState }] = await Promise.all([
          getPosition(client, PACKAGE_ID, review.position.id),
          client.getCurrentSystemState({ signal: AbortSignal.timeout(15000) }),
        ]);
        if (
          position.id !== review.position.id ||
          position.stakeId !== review.position.stakeId ||
          position.principalMist !== review.position.principalMist ||
          position.unlockEpoch !== review.position.unlockEpoch ||
          position.activationEpoch !== review.position.activationEpoch ||
          JSON.stringify(position.terms) !== JSON.stringify(review.position.terms) ||
          (review.early && review.epoch !== systemState.epoch)
        )
          throw new Error('Position changed. Find it again to review.');
        tx = buildRedeem({
          packageId: PACKAGE_ID,
          owner: signingOwner,
          epoch: systemState.epoch,
          early: review.early,
          position,
          receiving: await receivingRef(client, position),
        });
      }
      controller.signal.throwIfAborted();
      setBusy('Simulating your transaction');
      await preflight(tx, client, controller.signal);
      controller.signal.throwIfAborted();
      if (review.kind === 'open') signingSnapshot = await checkDeposit(review);
      const ensureCurrent = () => {
        controller.signal.throwIfAborted();
        if (!active.current || currentReview.current !== review)
          throw new Error('The review changed. Check the transaction again.');
        if (review.kind === 'open' && signingSnapshot)
          depositSchedule(review.deposit.term, signingSnapshot);
      };
      ensureCurrent();
      const attempt =
        review.kind === 'open'
          ? {
              amount: review.deposit.amount,
              mode: review.deposit.mode,
              term: review.deposit.term,
              validator: review.deposit.validator,
            }
          : undefined;
      await submit(
        target,
        () => {
          setBusy('Confirm in your wallet');
          return kit.signAndExecuteTransaction({ transaction: tx });
        },
        review.kind === 'open' ? review.token : undefined,
        attempt && signingSnapshot
          ? {
              ...attempt,
              knownIds: signingSnapshot.positions
                .filter((p) => matchesAttempt(p, attempt))
                .map((p) => p.id),
            }
          : undefined,
        controller.signal,
        ensureCurrent,
      );
      if (!active.current) return;
      if (review.kind === 'open') changeView('positions');
      else window.scrollTo({ top: 0 });
      setReview(null);
      setAgreed(false);
      setFilter('all');
    } catch (e) {
      if (!controller.signal.aborted) {
        if (e instanceof StaleReview) {
          setReview(null);
          setAgreed(false);
          setLongConfirmed(false);
        }
        setError(message(e));
      }
    } finally {
      checks.current = null;
      setBusy('');
      executing.current = false;
    }
  }
  async function findPosition() {
    const seq = ++lookupRequest.current;
    matchedId.current = '';
    setLookupExpired(false);
    const id = lookup.trim().toLowerCase();
    setFound(null);
    setError('');
    setFinding(true);
    try {
      if (!isValidSuiObjectId(id) || !id.startsWith('0x'))
        throw new Error('Enter the complete Position ID, starting with 0x.');
      if (DEMO) {
        const p = snapshot.positions.find((p) => p.id === id);
        if (!p) throw new Error('Demo position not found. Copy an ID from Your positions.');
        setFound(p);
      } else {
        await assertTestnet(client);
        const [p, { systemState }] = await Promise.all([
          getPosition(client, PACKAGE_ID, id),
          client.getCurrentSystemState({ signal: AbortSignal.timeout(15000) }),
        ]);
        if (seq !== lookupRequest.current) return;
        if (p.id !== normalizeSuiAddress(id))
          throw new Error('The returned ID does not match your search.');
        lookupAt.current = request.current;
        matchedId.current = p.owner === owner ? p.id : '';
        setLookupEpoch(systemState.epoch);
        setFound(p);
      }
    } catch (e) {
      if (seq === lookupRequest.current) setError(message(e));
    } finally {
      if (seq === lookupRequest.current) setFinding(false);
    }
  }
  async function copy(text: string) {
    setManualCopy('');
    setNotice('');
    try {
      await navigator.clipboard.writeText(text);
      setDigest('');
      setNotice('Copied to clipboard.');
    } catch {
      setManualCopy(text);
    }
  }
  const copyFallback = (text: string, label: string) =>
    manualCopy === text && (
      <div className="manual-copy">
        <label>
          Clipboard unavailable. Select and copy the {label} below.
          <textarea
            readOnly
            rows={3}
            value={text}
            aria-label={'Full ' + label}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      </div>
    );
  const downloadReceipt = (p: Position, digest?: string) => {
    const data = savingsReceipt(p, version, DEMO ? undefined : PACKAGE_ID, digest);
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Anemone-' + data.environment + '-' + p.id + '.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };
  function positionCard(p: Position) {
    const state = status(p, snapshot.epoch);
    const flexible = p.terms?.mode === 'Flexible';
    const q = demoQuote(p, snapshot.epoch);
    const remaining =
      BigInt(p.unlockEpoch) > BigInt(snapshot.epoch)
        ? BigInt(p.unlockEpoch) - BigInt(snapshot.epoch)
        : 0n;
    const progress =
      state === 'matured'
        ? 100
        : Math.min(
            100,
            Math.max(
              0,
              (Number(BigInt(snapshot.epoch) - BigInt(p.activationEpoch)) / Number(p.termEpochs)) *
                100,
            ),
          );
    return (
      <article className={`position-card ${state}`} key={p.id}>
        <div className="position-card-top">
          <span className="asset-icon">
            <SuiMark size={25} />
          </span>
          <div className="position-asset">
            <strong>SUI</strong>
            <span>
              {p.terms?.mode ?? 'Strict'} · {(p.terms?.yieldBps ?? 0) / 100}% yield fee
            </span>
          </div>
          <span className={`status ${state}`}>
            <i />
            {labels[state]}
          </span>
        </div>
        <div className="position-value" title={`${formatSui(p.principalMist, 9)} SUI`}>
          {formatSui(p.principalMist)} <small>SUI</small>
        </div>
        <p className="principal-label">Deposited principal</p>
        {DEMO && (
          <p className="position-yield">
            Staking {formatSui(q.staking)} SUI · {state === 'matured' ? 'Vested' : 'Pending'} bonus{' '}
            {formatSui(q.bonus)} SUI
          </p>
        )}
        <div className="position-timeline">
          <span>{p.termEpochs} epoch term</span>
          <strong>
            {state === 'matured'
              ? 'Ready when you are'
              : `${remaining} ${remaining === 1n ? 'epoch' : 'epochs'} remaining`}
          </strong>
        </div>
        <div className="progress" aria-label={`Term progress ${Math.round(progress)}%`}>
          <i style={{ width: `${progress}%` }} />
        </div>
        <div className="position-details">
          <div>
            <span>Activation</span>
            <strong>#{p.activationEpoch}</strong>
          </div>
          <div>
            <span>Unlock epoch</span>
            <strong>#{p.unlockEpoch}</strong>
          </div>
        </div>
        {state !== 'matured' && (
          <p className="maturity-date">
            {calendar
              ? 'Estimated maturity · ' + dateText(estimatedMaturity(p.unlockEpoch, snapshot))
              : 'Maturity date unavailable'}
          </p>
        )}
        <div className="object-id">
          <span>Position</span>
          <code title={p.id}>{shortId(p.id)}</code>
          <button
            className="icon-button"
            aria-label={`Copy position ${shortId(p.id)}`}
            onClick={() => void copy(p.id)}
          >
            <Copy size={13} />
          </button>
          {!DEMO && (
            <a
              href={`https://suiscan.xyz/testnet/object/${p.id}`}
              target="_blank"
              rel="noreferrer"
              aria-label="View position in explorer"
            >
              <ExternalLink size={13} />
            </a>
          )}
        </div>
        {copyFallback(p.id, 'Position ID')}
        <button
          className="text-button receipt-link"
          onClick={() =>
            downloadReceipt(p, receipt?.position.id === p.id ? receipt.digest : undefined)
          }
        >
          <Download size={13} /> {DEMO ? 'Download demo receipt' : 'Download savings receipt'}
        </button>
        <button
          className={state === 'matured' ? 'button primary full' : 'button subtle full'}
          disabled={
            (state !== 'matured' && !flexible) ||
            !fresh ||
            !!busy ||
            pending.some((item) => item.target === p.id)
          }
          onClick={() => reviewRedeem(p)}
        >
          {state === 'matured' ? (
            <>
              Redeem to wallet <ArrowUpRight size={16} />
            </>
          ) : flexible ? (
            state === 'pending' ? (
              'Cancel deposit'
            ) : (
              'Withdraw early'
            )
          ) : (
            <>
              <LockKeyhole size={13} />
              Locked until maturity
            </>
          )}
        </button>
        {DEMO && state !== 'matured' && remaining <= 1461n && (
          <button
            className="text-button demo-jump"
            onClick={() => void advanceDemo(remaining, true)}
          >
            Skip to maturity in demo <ArrowRight size={13} />
          </button>
        )}
      </article>
    );
  }
  const visible = snapshot.positions.filter(
    (p) => filter === 'all' || status(p, snapshot.epoch) === filter,
  );
  const goToDeposit = () => {
    changeView('overview');
    requestAnimationFrame(() =>
      document
        .getElementById('create-position')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  };
  const resetDemo = async () => {
    if (!window.confirm('Reset all sample positions and restore the demo wallet?')) return;
    if (!(await updateDemo(initialDemo(true)))) return;
    setFound(null);
    setLookup('');
    setAgreed(false);
    setAmount('1');
    setProduct('Strict');
    setTerm('30');
    setFilter('all');
    setNotice('Demo wallet reset. Only local sample data changed.');
    changeView('overview');
  };
  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="header-inner">
          <div className="brand-family">
            <a
              className="brand"
              href="#"
              aria-label="Nemo Anemone home"
              onClick={(e) => {
                e.preventDefault();
                changeView('overview');
              }}
            >
              <NemoBrand />
            </a>
            <span className="brand-divider" />
            <span className="product-wordmark">
              Anemone
              <span title={version}>
                {version.split('-')[1]?.replace('.', ' ').toUpperCase() ?? 'V' + version}
              </span>
            </span>
          </div>
          <nav aria-label="Main navigation">
            {(
              [
                ['overview', 'Overview'],
                ['positions', 'My positions'],
                ['rewards', 'Rewards'],
                ['recovery', 'Recovery'],
                ['about', 'Protocol'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                className={view === key ? 'active' : ''}
                aria-current={view === key ? 'page' : undefined}
                onClick={() => changeView(key)}
              >
                {label}
                {key === 'positions' && snapshot.positions.length > 0 && (
                  <span className="nav-count">{snapshot.positions.length}</span>
                )}
              </button>
            ))}
          </nav>
          <div className="top-actions">
            <span className="network-pill">
              <SuiMark size={15} />
              <span>{DEMO ? 'Local demo' : 'Sui Testnet'}</span>
              <i />
            </span>
            {DEMO ? (
              <button className="wallet-button" onClick={() => void copy(DEMO_OWNER)}>
                <Wallet size={15} />
                Demo wallet
              </button>
            ) : (
              <div className="wallet-connect">
                <ConnectButton />
              </div>
            )}
          </div>
        </div>
      </header>
      <main className="content">
        {DEMO && copyFallback(DEMO_OWNER, 'wallet address')}
        <div className="environment-bar">
          <div>
            <span className="live-dot" />
            <span className="environment-label" title={version}>
              {DEMO ? 'INTERACTIVE DEMO' : 'TESTNET PREVIEW'}
            </span>
            <span className="environment-description">
              {DEMO
                ? 'Explore with sample assets. No real transactions.'
                : 'Native SUI staking · development release'}
            </span>
          </div>
          {DEMO ? (
            <div className="demo-controls">
              <button onClick={resetDemo}>Reset demo</button>
              <button onClick={() => advanceDemo(1n)}>
                Advance 1 epoch <ArrowRight size={13} />
              </button>
            </div>
          ) : (
            <span className="chain-sync">
              {calendar
                ? 'Chain synced'
                : fresh
                  ? 'Time unverified'
                  : loading
                    ? 'Syncing network…'
                    : 'Awaiting network'}
            </span>
          )}
        </div>
        {unavailableStorage && (
          <div className="alert" role="alert">
            Browser storage is unavailable. Demo changes last only until you reload or close this
            tab.
          </div>
        )}
        <WalletStatus pending={pending} busy={busy} acknowledge={acknowledge} refresh={refresh} />
        {syncError && (
          <div className="alert sync-failed" role="alert">
            <span>
              Cannot refresh positions. {syncError}
              {lastSync && <> Showing earlier data from {lastSync.toLocaleString('en-US')}.</>}
            </span>
            <button
              type="button"
              className="text-button"
              disabled={loading}
              onClick={() => void refresh()}
            >
              Retry
            </button>
          </div>
        )}
        {!configured && (
          <div className="alert">
            <CircleHelp size={17} />
            <span>
              Contracts are not configured yet. Transactions will be available after the testnet
              deployment is verified.
            </span>
          </div>
        )}
        {error && (
          <div className="alert" role="alert">
            <CircleHelp size={17} />
            <span>{error}</span>
            <button className="icon-button" aria-label="Dismiss error" onClick={() => setError('')}>
              <X size={16} />
            </button>
          </div>
        )}
        {notice && (
          <div className="notice" role="status">
            <Check size={17} />
            <span>{notice}</span>
            {receipt && receipt.digest === digest && (
              <button
                className="text-button"
                onClick={() => downloadReceipt(receipt.position, receipt.digest)}
              >
                <Download size={14} /> Save receipt · {shortId(receipt.position.id)}
              </button>
            )}
            {digest && (
              <a href={`https://suiscan.xyz/testnet/tx/${digest}`} target="_blank" rel="noreferrer">
                View transaction <ExternalLink size={13} />
              </a>
            )}
            <button
              className="icon-button"
              aria-label="Dismiss notification"
              onClick={() => setNotice('')}
            >
              <X size={16} />
            </button>
          </div>
        )}
        {view === 'overview' && (
          <Products
            choose={(m) => {
              selectProduct(m);
              goToDeposit();
            }}
            rewards={() => changeView('rewards')}
          />
        )}
        {view === 'rewards' && (
          <Rewards
            live={
              DEMO ? null : (
                <PoolStats client={client} pkg={PACKAGE_ID} poolId={POOL_ID} snapshot={snapshot} />
              )
            }
            s={snapshot}
            simulate={DEMO ? () => void updateDemo(sampleExit(snapshot)) : undefined}
          />
        )}
        {view === 'positions' && (
          <div className="page-title">
            <span className="eyebrow">YOUR ONCHAIN PORTFOLIO</span>
            <h1>
              Your positions.
              <br />
              <span>Your pace.</span>
            </h1>
            <p>Every deposit has its own timeline. Every position belongs to your wallet.</p>
          </div>
        )}
        {(view === 'overview' || view === 'positions') && (
          <section className="stats" aria-label="Portfolio overview">
            <div className="stat-main">
              <span className="stat-label">
                TOTAL DEPOSITED
                <Wallet size={15} />
              </span>
              <strong>
                {portfolioKnown ? formatSui(total) : '—'}
                <small>SUI</small>
              </strong>
              <p>
                {portfolioKnown ? (
                  <>
                    {snapshot.positions.length} independent{' '}
                    {snapshot.positions.length === 1 ? 'position' : 'positions'}
                    <span>Principal only</span>
                  </>
                ) : (
                  portfolioMessage
                )}
              </p>
            </div>
            <div>
              <span className="stat-label">
                LOCKED POSITIONS
                <Sprout size={15} />
              </span>
              <strong>
                {portfolioKnown ? locked.length : '—'}
                <small>{locked.length === 1 ? 'position' : 'positions'}</small>
              </strong>
              <p>
                {!portfolioKnown
                  ? 'Awaiting data'
                  : awaiting.length
                    ? `${awaiting.length} pending activation`
                    : DEMO
                      ? 'Simulated rewards'
                      : 'Rewards settle on redemption'}
              </p>
            </div>
            <div>
              <span className="stat-label">
                MATURED PRINCIPAL
                <ArrowDownLeft size={15} />
              </span>
              <strong>
                {portfolioKnown ? formatSui(ready) : '—'}
                <small>SUI</small>
              </strong>
              <p>
                {portfolioKnown ? (
                  <>
                    {fresh && <span className="ready-dot" />}
                    {matured.length} matured {matured.length === 1 ? 'position' : 'positions'}
                  </>
                ) : (
                  'Awaiting data'
                )}
              </p>
            </div>
            <div className="epoch-card">
              <span className="stat-label">
                {!calendar && lastSync ? 'LAST REPORTED EPOCH' : 'CURRENT EPOCH'}
              </span>
              <strong>#{!DEMO && !lastSync ? '—' : snapshot.epoch}</strong>
              <p>
                {calendar && <span className="live-dot" />}
                {DEMO
                  ? 'Simulated network'
                  : calendar
                    ? 'Chain synced'
                    : fresh
                      ? 'Time unverified'
                      : 'Awaiting network'}
              </p>
            </div>
          </section>
        )}
        {view === 'overview' && (
          <section className="open-grid" id="create-position">
            <div className="panel open-panel">
              <div className="section-top">
                <div>
                  <span className="eyebrow">SET YOUR SAVINGS TERM</span>
                  <h2>Create your position</h2>
                </div>
                <span className="soft-tag">
                  <SuiMark size={13} />
                  Native SUI
                </span>
              </div>
              <div className="product-switch">
                {(['Strict', 'Flexible'] as const).map((m) => (
                  <button key={m} aria-pressed={m === product} onClick={() => selectProduct(m)}>
                    {m} · {m === 'Strict' ? '1.2×' : '1×'}
                  </button>
                ))}
              </div>
              {!poolConfigured && (
                <p className="field-error">
                  New deposits require a verified Tide pool ID. Prior positions can still be
                  redeemed.
                </p>
              )}
              <label className="field-label" htmlFor="amount">
                Deposit amount
                <span>
                  {!fresh && lastSync ? 'Last balance' : 'Available'}:{' '}
                  {owner && (DEMO || lastSync) ? formatSui(snapshot.balanceMist) : '—'} SUI
                </span>
              </label>
              <div className="amount-input">
                <input
                  id="amount"
                  aria-label="Deposit amount"
                  inputMode="decimal"
                  autoComplete="off"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  aria-describedby="amount-help"
                />
                <span className="sui-token">
                  <SuiMark size={22} />
                  SUI
                </span>
              </div>
              <p className="input-help" id="amount-help">
                Minimum 1 SUI. Keep some SUI available for network gas.
                <br />
                Creation fee · {creationBps[product] / 100}%
                {debit > 0n && (
                  <>
                    {' '}
                    ({formatSui(payment)} SUI) · Total {formatSui(debit)} SUI + gas
                  </>
                )}
              </p>
              <label className="field-label" htmlFor="term">
                Choose your term<span>Complete active epochs</span>
              </label>
              <div className="terms">
                {['30', '90', '180', '360'].map((n) => (
                  <button
                    key={n}
                    aria-pressed={term === n}
                    className={term === n ? 'selected' : ''}
                    onClick={() => setTerm(n)}
                  >
                    <strong>{n}</strong>
                    <span>epochs</span>
                    {term === n && <Check size={12} />}
                  </button>
                ))}
              </div>
              <div className="custom-term">
                <label htmlFor="term">Custom term</label>
                <input
                  id="term"
                  aria-label="Custom term"
                  aria-invalid={!!termError}
                  aria-describedby={termError ? 'term-error' : 'term-help'}
                  inputMode="numeric"
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                />
                <span id="term-help">1–1,460 epochs · up to about 4 years</span>
              </div>
              {termError && (
                <p className="field-error" id="term-error" role="alert">
                  {termError}
                </p>
              )}
              {schedule && (
                <div className="maturity-preview">
                  <span>Estimated maturity</span>
                  <strong>{dateText(schedule.date)}</strong>
                  <p>
                    {DEMO && (
                      <>
                        Demo clock · {dateText(new Date(snapshot.epochStartMs))} · #{snapshot.epoch}
                        <br />
                      </>
                    )}
                    Estimated unlock at epoch #{schedule.unlock}. The term begins when staking
                    activates, usually in the next epoch.
                  </p>
                  {schedule.long && (
                    <p className="long-notice">
                      Long lock · About{' '}
                      {schedule.years.toLocaleString('en-US', { maximumFractionDigits: 2 })}{' '}
                      {Number(term) <= 366 ? 'year' : 'years'} after activation at {schedule.hours}{' '}
                      hours per epoch.{' '}
                      {product === 'Strict'
                        ? 'You cannot withdraw early, even in an emergency.'
                        : 'Early withdrawal forfeits all rewards.'}
                    </p>
                  )}
                </div>
              )}
              <label className="field-label" htmlFor="validator">
                Validator<span>Delegate natively on Sui</span>
              </label>
              <div className="select-wrap">
                <span className="validator-indicator" />
                <select
                  id="validator"
                  aria-label="Validator"
                  value={validator}
                  onChange={(e) => setValidator(e.target.value)}
                  disabled={!snapshot.validators.length}
                >
                  {snapshot.validators.length > 0 && !validator && (
                    <option value="" disabled>
                      Choose an active validator
                    </option>
                  )}
                  {!snapshot.validators.length && (
                    <option value="">
                      {loading ? 'Loading validators…' : 'Awaiting validator data'}
                    </option>
                  )}
                  {snapshot.validators.map((v) => (
                    <option key={v.address} value={v.address}>
                      {v.name} · {commission(v.commissionBps)} current commission
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} />
              </div>
              <p className="input-help">
                {!DEMO && selectedValidator && (
                  <>
                    Next epoch commission · {commission(selectedValidator.nextEpochCommissionBps)}
                    .{' '}
                  </>
                )}
                Commission is the validator’s share of rewards and can change.
              </p>
              <label className="consent">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                />
                <span>
                  {product === 'Strict'
                    ? 'I accept that Strict locks immediately. No cancellation or early withdrawal, even in an emergency.'
                    : 'I can cancel before activation. Early withdrawal after activation forfeits all rewards.'}{' '}
                  No transfers. Principal and rewards are not guaranteed.
                </span>
              </label>
              {formError && <p className="field-error">{formError}</p>}
              <button
                className="button primary full open-button"
                disabled={!canOpen || !!busy}
                onClick={reviewOpen}
              >
                Review position <ArrowRight size={17} />
              </button>
              <p className="form-caption">
                <ShieldCheck size={12} />
                {!owner && !DEMO
                  ? 'Connect your Testnet wallet to continue.'
                  : DEMO
                    ? 'Sample funds only. No wallet signature required.'
                    : 'Your wallet authorizes every transaction.'}
              </p>
            </div>
            <aside className="position-preview">
              <div className="preview-topline">
                <span className="eyebrow">HOW YOUR SAVINGS WORK</span>
                <ArrowUpRight size={17} />
              </div>
              <div className="native-emblem">
                <SuiMark size={53} />
                <span className="emblem-orbit" />
                <span className="emblem-dot" />
              </div>
              <h2>
                {product} savings.
                <br />
                <span>Clear ownership.</span>
              </h2>
              <p className="preview-intro">
                Each deposit creates one native SUI stake.
                <br />
                The creation fee is paid separately to the treasury and is non-refundable. Your
                rates are fixed at confirmation. At redemption, 10% of positive earnings including
                vested bonuses goes to the protocol.{' '}
                {product === 'Flexible' &&
                  'On early exit, 80% of forfeited staking rewards goes to savers and 20% to the treasury.'}
              </p>
              <div className="preview-facts">
                <div>
                  <span>Your position</span>
                  <strong>
                    <ShieldCheck size={13} />
                    Owned by you
                  </strong>
                </div>
                <div>
                  <span>Underlying asset</span>
                  <strong>Native StakedSui</strong>
                </div>
                <div>
                  <span>Rewards</span>
                  <strong>Variable · system-settled</strong>
                </div>
                <div>
                  <span>
                    Unlock epoch <small>(estimate)</small>
                  </span>
                  <strong>{estimatedUnlock ? `~#${estimatedUnlock}` : '—'}</strong>
                </div>
              </div>
              <p className="estimate-note">
                Bonus weight ·{' '}
                {Number(term) < 30
                  ? 'Not eligible under 30 epochs'
                  : product === 'Strict'
                    ? '1.2×'
                    : '1×'}
                . The Alpha pool supports up to 64 concurrent positions with terms of 30 epochs or
                more. Bonuses depend on forfeitures and may be zero.
              </p>
              <button className="text-button preview-link" onClick={() => changeView('about')}>
                How Anemone works <ArrowUpRight size={15} />
              </button>
            </aside>
          </section>
        )}
        {(view === 'overview' || view === 'positions') && (
          <section className="positions-section">
            <div className="section-top">
              <div>
                <span className="eyebrow">A TIMELINE OF YOUR OWN</span>
                <h2>
                  Your positions{' '}
                  <span className="count">
                    {portfolioKnown ? snapshot.positions.length.toString().padStart(2, '0') : '—'}
                  </span>
                </h2>
              </div>
              <button
                className="text-button refresh-button"
                disabled={loading || DEMO || !configured || !owner}
                onClick={() => void refresh()}
              >
                <RefreshCw size={14} className={loading ? 'spin' : ''} />
                Refresh positions
              </button>
            </div>
            <div className="positions-toolbar">
              <div className="filter-tabs" aria-label="Filter positions">
                {[
                  ['all', 'All'],
                  ['pending', 'Pending'],
                  ['locked', 'Locked'],
                  ['matured', 'Ready to redeem'],
                ].map(([key, label]) => (
                  <button
                    className={filter === key ? 'active' : ''}
                    aria-pressed={filter === key}
                    key={key}
                    onClick={() => setFilter(key)}
                  >
                    {label}
                    {key === 'matured' && matured.length > 0 && <span>{matured.length}</span>}
                  </button>
                ))}
              </div>
              <span className="portfolio-caption">
                <LockKeyhole size={12} />
                One object. One owner.
              </span>
            </div>
            <div className="positions-grid">{visible.map(positionCard)}</div>
            {!visible.length && (
              <div className="empty">
                <span className="empty-icon">
                  <Layers3 size={29} />
                </span>
                {!portfolioKnown ? (
                  <>
                    <h3>{portfolioMessage}</h3>
                    <p>
                      {!owner
                        ? 'Connect your wallet to discover your positions.'
                        : !configured
                          ? 'A verified Core package is required to load your positions.'
                          : syncError
                            ? 'Your balance and positions could not be verified. Use Refresh positions to try again.'
                            : 'Reading your positions from Sui.'}
                    </p>
                  </>
                ) : !fresh ? (
                  <h3>Refresh to check your latest positions</h3>
                ) : snapshot.positions.length > 0 ? (
                  <>
                    <h3>No positions match this filter</h3>
                    <button className="button primary" onClick={() => setFilter('all')}>
                      Show all positions
                    </button>
                  </>
                ) : (
                  <>
                    <h3>You have no positions yet</h3>
                    <p>Choose an amount and a term to start saving SUI.</p>
                    <button className="button primary" onClick={goToDeposit}>
                      Create a position <ArrowUpRight size={15} />
                    </button>
                  </>
                )}
              </div>
            )}
            <div className="positions-footnote">
              <CircleHelp size={14} />
              <p>
                Balances show principal.{' '}
                {DEMO
                  ? 'Sample staking rewards use 0.01% per completed epoch.'
                  : 'Actual staking rewards depend on Sui.'}{' '}
                Bonuses vest at maturity. Review the fee before you redeem.
              </p>
            </div>
          </section>
        )}
        {view === 'recovery' && (
          <>
            <div className="page-title">
              <span className="eyebrow">ACCESS THAT GOES BEYOND A WEBSITE</span>
              <h1>
                Redeem directly
                <br />
                <span>with Anemone Core.</span>
              </h1>
              <p>
                Find a position and redeem it at maturity. The same owner signature and onchain
                rules always apply.
              </p>
            </div>
            <section className="recovery-grid">
              <div className="panel recovery-panel">
                <span className="section-icon">
                  <Terminal size={23} />
                </span>
                <h2>Find your position</h2>
                <p>
                  A Position ID is a public object address. Only the owner’s wallet can authorize
                  redemption.
                </p>
                <label className="field-label" htmlFor="lookup">
                  Position ID
                </label>
                <div className="lookup-row">
                  <input
                    id="lookup"
                    placeholder="0x…"
                    spellCheck={false}
                    value={lookup}
                    onChange={(e) => {
                      ++lookupRequest.current;
                      matchedId.current = '';
                      setLookupExpired(false);
                      setFinding(false);
                      setFound(null);
                      setError('');
                      setLookup(e.target.value);
                    }}
                  />
                  <button
                    className="button primary"
                    aria-label="Find position"
                    aria-busy={finding}
                    onClick={() => void findPosition()}
                    disabled={finding || !configured || !lookup.trim()}
                  >
                    {finding ? <LoaderCircle size={15} className="spin" /> : 'Find position'}
                    <ArrowRight size={15} />
                  </button>
                </div>
                {lookupExpired && (
                  <p className="field-error" role="alert">
                    This position is no longer listed for your wallet. Check its history or look it
                    up again.
                  </p>
                )}
                {found && (
                  <div className="found-position">
                    <div className="row">
                      <strong>{formatSui(found.principalMist, 9)} SUI</strong>
                      <span className={`status ${status(found, foundEpoch)}`}>
                        <i />
                        {labels[status(found, foundEpoch)]}
                      </span>
                    </div>
                    <div className="found-detail">
                      <span>Position ID</span>
                      <code>{shortId(found.id)}</code>
                    </div>
                    <div className="found-detail">
                      <span>Owner</span>
                      <code>{shortId(found.owner)}</code>
                    </div>
                    <div className="found-detail">
                      <span>Unlock epoch</span>
                      <strong>#{found.unlockEpoch}</strong>
                    </div>
                    {calendar && foundEpoch === snapshot.epoch ? (
                      <div className="found-detail">
                        <span>Estimated maturity</span>
                        <strong>{dateText(estimatedMaturity(found.unlockEpoch, snapshot))}</strong>
                      </div>
                    ) : (
                      <p className="maturity-date">
                        Maturity date unavailable. Refresh to check network time.
                      </p>
                    )}
                    <button
                      className="button primary full"
                      disabled={
                        status(found, foundEpoch) !== 'matured' ||
                        found.owner !== owner ||
                        pending.some((item) => item.target === found.id) ||
                        !!busy
                      }
                      onClick={() => reviewRedeem(found, true)}
                    >
                      Redeem to wallet <ArrowUpRight size={15} />
                    </button>
                  </div>
                )}
                <div className="inline-note">
                  <ShieldCheck size={16} />
                  <span>
                    This uses the same Core withdrawal as My positions. Only the owner can redeem at
                    maturity.
                  </span>
                </div>
              </div>
              <aside className="panel cli-panel">
                <span className="eyebrow">INDEPENDENT BY DESIGN</span>
                <h2>Redeem without the website</h2>
                <p>
                  Generate an unsigned redemption transaction from the repository, without using
                  this website.
                </p>
                <pre>
                  <code>{directCommand.trim()}</code>
                </pre>
                <div className="inline-note">
                  <LockKeyhole size={16} />
                  <span>
                    The tool reads onchain data and simulates the transaction. It never asks for a
                    private key. Sign and submit using your own Sui CLI after verifying the
                    transaction.
                  </span>
                </div>
                <p className="input-help">
                  Replace placeholders with verified Testnet addresses. See docs/RECOVERY.md in the
                  repository for the full procedure.
                </p>
              </aside>
            </section>
          </>
        )}
        {view === 'about' && (
          <>
            <div className="page-title">
              <span className="eyebrow">NATIVE STAKING. CLEARLY DEFINED.</span>
              <h1>
                Know the terms.
                <br />
                <span>Own your position.</span>
              </h1>
              <p>A simple structure, with the important details in the open.</p>
            </div>
            <section className="about-grid">
              {[
                [
                  'Your assets, your position',
                  'Each deposit creates a wallet-owned Position holding one native StakedSui child object. No liquid staking token is issued, and user funds are not pooled in an Anemone treasury.',
                ],
                [
                  'A term measured in epochs',
                  'Choose 1 to 1,460 complete active epochs. At about 24 hours per epoch, the maximum is roughly four years plus the wait for activation. The app asks for separate confirmation from 365 epochs onward. Strict locks immediately. Flexible permits pre-activation cancellation and full early exit with loss of all rewards. Positions cannot be transferred or split.',
                ],
                [
                  'Native rewards, actual settlement',
                  'Rewards depend on Sui’s staking system and the validator. There is no fixed APY, guaranteed principal, fixed interest, or deposit insurance. Creation fees are non-refundable (Strict CD 0.05%, Flexible CD 0.1%). New deposits pay 10% of positive earnings on redemption. Rates are fixed per position. On early exit 20% of forfeited staking rewards goes to the treasury and 80% to savers.',
                ],
                [
                  'Redemption on your signature',
                  'At maturity, the owner signs a transaction and pays network gas. Core returns settlement to the recorded owner. There is no automatic payout or renewal.',
                ],
                [
                  'Limited operator permissions',
                  'Core has no AdminCap, operator withdrawal, redemption pause, or owner or term editing entry point. Package publication does not give the developer ownership of your Position.',
                ],
                [
                  'The current release',
                  'This is a development and Testnet candidate, without an independent security audit or mainnet deployment. Mainnet requires deployment verification, live rehearsals, an audit, and an explicit upgrade policy.',
                ],
              ].map(([title, text], i) => (
                <article className="panel" key={title}>
                  <span className="about-index">0{i + 1}</span>
                  <h2>{title}</h2>
                  <p>{text}</p>
                </article>
              ))}
            </section>
            <div className="risk-note">
              <CircleHelp size={20} />
              <div>
                <strong>A note on risk</strong>
                <p>
                  Strict savings cannot be withdrawn early, even in an emergency. Key theft,
                  malicious signatures, contract defects, Sui system changes, and network failures
                  can cause loss or prevent redemption. The CLI uses the same contract and cannot
                  recover lost keys or override a lock. Review package upgrade rights before
                  signing.
                </p>
              </div>
            </div>
            <p className="spec-reference">Anemone v{version} · December 15, 2026</p>
          </>
        )}
      </main>
      <footer className="site-footer">
        <div className="footer-inner">
          <a
            className="brand footer-brand"
            href="#"
            onClick={(e) => {
              e.preventDefault();
              changeView('overview');
            }}
          >
            <NemoBrand />
          </a>
          <span className="footer-tagline">Anemone v{version}</span>
          <a className="text-button" href="/LICENSE.txt" target="_blank" rel="noreferrer">
            MIT License <ExternalLink size={13} />
          </a>
          <button onClick={() => changeView('about')}>
            Protocol & risks <ArrowUpRight size={13} />
          </button>
          <span className="footer-network">
            <SuiMark size={15} />
            Built on Sui
          </span>
        </div>
      </footer>
      <dialog
        ref={modal}
        onCancel={(e) => {
          e.preventDefault();
          dismissReview();
        }}
        onClose={() => {
          if (!modal.current?.open && !signing) setReview(null);
        }}
        aria-labelledby="review-title"
      >
        <div className="modal-head">
          <span className="modal-asset">
            <SuiMark size={26} />
          </span>
          <span className="eyebrow">{DEMO ? 'DEMO TRANSACTION' : 'WALLET AUTHORIZATION'}</span>
          <button
            className="icon-button"
            aria-label="Close transaction review"
            disabled={signing}
            onClick={dismissReview}
          >
            <X size={19} />
          </button>
        </div>
        <h2 id="review-title">
          {review?.kind === 'open'
            ? 'Review your deposit'
            : review?.early
              ? status(review.position, review.epoch) === 'pending'
                ? 'Cancel deposit'
                : 'Withdraw early'
              : 'Review redemption'}
        </h2>
        <p>
          {DEMO
            ? 'This updates local demo data only.'
            : 'Review these details, then verify the transaction in your wallet.'}
        </p>
        {signing && changedReview && (
          <div role="alert" className="alert wallet-change">
            <span>
              <strong>Reject this request in your wallet.</strong> The reviewed details below may be
              out of date.{' '}
              {calendar ? (
                <>
                  Latest balance · {formatSui(snapshot.balanceMist)} SUI. Current commission ·{' '}
                  {commission(selectedValidator?.commissionBps)}. Next epoch commission ·{' '}
                  {commission(selectedValidator?.nextEpochCommissionBps)}.
                </>
              ) : (
                'Network time cannot be verified.'
              )}
            </span>
          </div>
        )}
        {review && (
          <div className="review-details">
            <div>
              <span>{review.kind === 'open' ? 'Deposit amount' : 'Deposited principal'}</span>
              <strong>
                {review.kind === 'open'
                  ? review.deposit.amount
                  : formatSui(review.position.principalMist, 9)}{' '}
                SUI
              </strong>
            </div>
            <div>
              <span>Product · yield fee</span>
              <strong>
                {review.kind === 'open'
                  ? review.deposit.mode
                  : (review.position.terms?.mode ?? 'Strict')}{' '}
                · {review.kind === 'open' ? 10 : (review.position.terms?.yieldBps ?? 0) / 100}%
              </strong>
            </div>
            {review.kind === 'open' && (
              <>
                <div>
                  <span>Creation fee · {creationBps[review.deposit.mode] / 100}%</span>
                  <strong>
                    {formatSui(
                      creationFee(parseAmount(review.deposit.amount), review.deposit.mode),
                    )}{' '}
                    SUI
                  </strong>
                </div>
                <div>
                  <span>Total before gas</span>
                  <strong>
                    {formatSui(
                      parseAmount(review.deposit.amount) +
                        creationFee(parseAmount(review.deposit.amount), review.deposit.mode),
                    )}{' '}
                    SUI
                  </strong>
                </div>
              </>
            )}
            {review.kind === 'redeem' && review.position.terms?.creationFeeMist && (
              <div>
                <span>Creation fee paid · non-refundable</span>
                <strong>{formatSui(review.position.terms.creationFeeMist)} SUI</strong>
              </div>
            )}
            {DEMO && review.kind === 'redeem' && (
              <Payment p={review.position} epoch={review.epoch} />
            )}
            <div>
              <span>{review.kind === 'open' ? 'Lock term' : 'Unlock epoch'}</span>
              <strong>
                {review.kind === 'open'
                  ? `${review.deposit.term} complete active epochs`
                  : `#${review.position.unlockEpoch}`}
              </strong>
            </div>
            {review.kind === 'open' && (
              <div>
                <span>Estimated maturity</span>
                <strong>
                  {calendar ? dateText(review.schedule.date) : 'Date unavailable'} · #
                  {review.schedule.unlock}
                </strong>
              </div>
            )}
            {review.kind !== 'open' && (
              <div className="review-id">
                <span>Position ID</span>
                <code>{review.position.id}</code>
              </div>
            )}
            <div>
              <span>Route</span>
              <strong>Anemone Core</strong>
            </div>
            {!DEMO && (
              <div className="review-id">
                <span>Package ID</span>
                <code>{PACKAGE_ID}</code>
              </div>
            )}
            <div className="review-id">
              <span>Return address</span>
              <code>{owner ? (DEMO ? shortId(owner) : owner) : 'Wallet not connected'}</code>
            </div>
            <div>
              <span>Network</span>
              <strong>{DEMO ? 'Local demo' : 'Sui Testnet'}</strong>
            </div>
            {review.kind === 'open' && (
              <div>
                <span>Validator</span>
                <strong>{review.deposit.validatorName}</strong>
              </div>
            )}
            {review.kind === 'open' && (
              <div>
                <span>Current commission</span>
                <strong>{commission(review.deposit.commissionBps)}</strong>
              </div>
            )}
            {review.kind === 'open' && !DEMO && (
              <>
                <div>
                  <span>Next epoch commission</span>
                  <strong>{commission(review.deposit.nextEpochCommissionBps)}</strong>
                </div>
                <div>
                  <span>Valid in epoch</span>
                  <strong>#{review.deposit.epoch} only</strong>
                </div>
              </>
            )}
            {review.kind === 'open' && !DEMO && (
              <div className="review-id">
                <span>Reward pool</span>
                <code>{review.deposit.poolId}</code>
              </div>
            )}
            {review.kind === 'open' && !DEMO && (
              <div className="review-id">
                <span>Validator address</span>
                <code>{review.deposit.validator}</code>
              </div>
            )}
          </div>
        )}
        <div className="modal-note">
          <LockKeyhole size={16} />
          <p>
            {review?.kind === 'open'
              ? (product === 'Strict'
                  ? 'Strict locks at confirmation, including the wait for activation. No cancellation or emergency exit.'
                  : 'Cancel before activation. After activation an early exit forfeits all staking rewards (80% to savers, 20% to treasury) and returns all pending bonuses to the pool.') +
                ' The creation fee goes to the treasury immediately and is non-refundable. The yield fee applies to positive earnings including bonuses. Rates are fixed.'
              : review?.early
                ? status(review.position, review.epoch) === 'pending'
                  ? 'Cancel this entire position before activation. No yield fee.'
                  : 'Full exit. You give up all staking rewards (' +
                    (review.position.terms?.exitBps ?? 0) / 100 +
                    '% to treasury, remainder to savers). The full pending bonus returns to the pool. No yield fee.'
                : 'Redemption closes the position. The yield fee applies to positive earnings including vested bonuses.'}
          </p>
        </div>
        <p className="input-help">
          {DEMO
            ? 'Local simulation only. Sample staking rate 0.01% per completed epoch.'
            : review?.kind === 'open'
              ? 'Dates are estimates. If the epoch changes before execution, the deposit will fail and gas may still apply. Review again before signing.'
              : 'Rewards are not pre-set. The successful onchain transaction determines the final amount.'}
        </p>
        {review?.kind === 'open' && review.schedule.long && (
          <div className="long-lock">
            <strong>
              Long lock · {Number(review.deposit.term).toLocaleString('en-US')} epochs
            </strong>
            <label className="consent">
              <input
                type="checkbox"
                checked={longConfirmed}
                disabled={signing}
                onChange={(event) => {
                  if (!event.target.checked) {
                    currentReview.current = null;
                    checks.current?.abort();
                  }
                  setLongConfirmed(event.target.checked);
                }}
              />
              <span>
                I can leave this SUI deposited for{' '}
                {Number(review.deposit.term).toLocaleString('en-US')} active epochs after activation
                (estimated maturity {dateText(review.schedule.date)}).{' '}
                {product === 'Strict'
                  ? 'I understand there is no early withdrawal.'
                  : 'Early withdrawal forfeits all earnings.'}
              </span>
            </label>
          </div>
        )}
        {signing && <p className="input-help">To cancel this request, reject it in your wallet.</p>}
        {error && (
          <div className="field-error" role="alert">
            {error}
          </div>
        )}
        <button
          className="button primary full"
          disabled={
            !!busy ||
            !owner ||
            (review?.kind === 'open' &&
              (!canOpen || changedReview || (review.schedule.long && !longConfirmed)))
          }
          onClick={() => void execute()}
        >
          {busy ? (
            <>
              <LoaderCircle size={17} className="spin" />
              {busy}
            </>
          ) : (
            <>
              {DEMO ? 'Confirm demo transaction' : 'Simulate & request signature'}
              <ArrowRight size={17} />
            </>
          )}
        </button>
      </dialog>
    </div>
  );
}
