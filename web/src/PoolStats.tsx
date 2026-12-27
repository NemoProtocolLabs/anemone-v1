import { useEffect, useState } from 'react';
import type { SuiGrpcClient } from '@mysten/sui/grpc';
import { readPool } from '../../sdk/pool';
import { assertTestnet } from '../../sdk/client';
import { formatSui, type Snapshot } from '../../sdk/domain';
import { capacity } from '../../sdk/rewards';
export function PoolStats({
  client,
  pkg,
  poolId,
  snapshot,
}: {
  client: SuiGrpcClient;
  pkg: string;
  poolId: string;
  snapshot: Snapshot;
}) {
  const [pool, show] = useState<Awaited<ReturnType<typeof readPool>>>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
    fail(false);
    void assertTestnet(client, signal)
      .then(() => readPool(client, pkg, poolId, signal))
      .then((value) => {
        if (!controller.signal.aborted) show(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [client, pkg, poolId, snapshot]);
  if (failed || !poolId)
    return (
      <p>
        Reward pool unavailable. Verify the Testnet package and pool IDs. No sample values are
        shown.
      </p>
    );
  if (!pool) return <p>Reading the Testnet reward pool…</p>;
  const slots = pool.active.filter((a) => BigInt(a.end) > BigInt(snapshot.epoch));
  return (
    <div className="reward-grid">
      <div className="panel">
        <div className="eyebrow">TESTNET · BONUS POOL</div>
        <h2>{formatSui(pool.funds)} SUI</h2>
        <p>
          {pool.sealed ? 'Package sealed' : 'Deposits disabled · package unsealed'} · {slots.length}{' '}
          of {capacity} slots occupied
        </p>
        <p>Unallocated · {formatSui(pool.carry)} SUI</p>
        {slots.map(
          (a) =>
            snapshot.positions.some((p) => p.id === a.position) && (
              <p key={a.position}>
                Your pending bonus · {formatSui(a.bonus)} SUI · maturity #{a.end}
              </p>
            ),
        )}
      </div>
      <div className="panel">
        <div className="eyebrow">TESTNET · PROTOCOL REVENUE</div>
        <h2>
          {formatSui(
            BigInt(pool.creationRevenue) + BigInt(pool.exitRevenue) + BigInt(pool.yieldRevenue),
          )}{' '}
          SUI
        </h2>
        <p>Creation fees · {formatSui(pool.creationRevenue)} SUI</p>
        <p>Early exit share · {formatSui(pool.exitRevenue)} SUI</p>
        <p>Yield fees · {formatSui(pool.yieldRevenue)} SUI</p>
        <p>
          Treasury · <code>{pool.treasury}</code>
        </p>
      </div>
    </div>
  );
}
