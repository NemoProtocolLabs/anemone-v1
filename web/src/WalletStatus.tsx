import { useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { formatSui, type Position, type Snapshot } from '../../sdk/domain';
import type { Pending, usePending } from './pending';

type Props = {
  pending: Pending[];
  busy: string;
  acknowledge: ReturnType<typeof usePending>['acknowledge'];
  refresh: (needsDepositClock?: boolean) => Promise<Snapshot | undefined>;
};

function Unconfirmed({
  item,
  acknowledge,
  refresh,
}: Pick<Props, 'acknowledge' | 'refresh'> & { item: Pending }) {
  const [possible, setPossible] = useState<Position[]>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  async function check() {
    setChecking(true);
    setError('');
    try {
      setPossible(await acknowledge(item, refresh, possible));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not verify the previous request.');
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="alert transaction-status" role="alert">
      <span>
        <strong>
          {item.target === 'deposit' ? 'Deposit' : 'Redemption'}{' '}
          {item.state === 'unknown'
            ? 'outcome unknown.'
            : item.state === 'unavailable'
              ? 'status unavailable.'
              : 'request still open.'}
        </strong>{' '}
        {item.deposit && (
          <>
            {item.deposit.amount} SUI · {item.deposit.term}{' '}
            {item.deposit.term === '1' ? 'epoch' : 'epochs'}.{' '}
          </>
        )}
        {item.target !== 'deposit' && (
          <>
            Position <code>{item.target}</code>.{' '}
          </>
        )}
        {item.createdAt && <>Requested {new Date(item.createdAt).toLocaleString('en-US')}. </>}
        {item.state === 'unknown' ? (
          <>
            Check your wallet history and positions. Wait while any request is pending. Once you
            know the outcome, refresh here before a new review. This will not send another
            transaction.
          </>
        ) : item.state === 'unavailable' ? (
          <>
            Cannot read wallet tracking data. Check your wallet activity and restore browser storage
            before retrying.
          </>
        ) : (
          <>
            Finish or reject the request in your wallet. Another tab may still be waiting for your
            response.
          </>
        )}
        {possible && (
          <>
            <br />
            <strong>
              Possible matching deposit. Do not deposit again until you verify the Position ID in
              your wallet.
            </strong>
            {possible.map((p) => (
              <span className="possible-position" key={p.id}>
                Position <code>{p.id}</code>
                <br />
                {formatSui(p.principalMist)} SUI · {p.termEpochs} epochs · Unlock #{p.unlockEpoch}
                <br />
                Validator <code>{p.validator}</code>
              </span>
            ))}
            A match alone cannot confirm which request created this position.
          </>
        )}
        {error && (
          <>
            <br />
            {error}
          </>
        )}
      </span>
      {item.state === 'unknown' && (
        <button className="text-button" disabled={checking} onClick={() => void check()}>
          {checking
            ? 'Refreshing positions…'
            : possible
              ? 'I verified the matching positions. Close warning'
              : 'I checked my wallet. Allow another review'}
        </button>
      )}
    </div>
  );
}

export function WalletStatus({ pending, busy, acknowledge, refresh }: Props) {
  return pending.map((item) =>
    item.terminal ? (
      item.cleanupError && (
        <div className="alert transaction-status" key={item.digest} role="alert">
          <span>
            <strong>
              {item.target === 'deposit' ? 'Deposit' : 'Redemption'}{' '}
              {item.terminal.failure ? 'failed' : 'confirmed'}.
            </strong>{' '}
            {item.terminal.failure} Browser storage could not clear this request. Retrying local
            cleanup only. Do not submit again.
          </span>
          <a
            href={'https://suiscan.xyz/testnet/tx/' + item.digest}
            target="_blank"
            rel="noreferrer"
          >
            View transaction {item.digest}
          </a>
        </div>
      )
    ) : item.digest ? (
      <div className="alert transaction-status" key={item.digest} role="status">
        <LoaderCircle size={16} className="spin" />
        <span>
          {item.target === 'deposit' ? 'Deposit' : 'Redemption'} submitted. Waiting for the node to
          confirm. Please do not submit again.
          {item.state === 'backup' && (
            <>
              {' '}
              Browser storage failed. A backup of the transaction ID is available in this browser.
            </>
          )}
          {item.state === 'volatile' && (
            <>
              {' '}
              Save this transaction ID now. Tracking may be lost if you close or reload this tab.
            </>
          )}
        </span>
        <a href={`https://suiscan.xyz/testnet/tx/${item.digest}`} target="_blank" rel="noreferrer">
          View transaction {item.digest}
        </a>
      </div>
    ) : (
      !busy && (
        <Unconfirmed key={item.intent} item={item} acknowledge={acknowledge} refresh={refresh} />
      )
    ),
  );
}
