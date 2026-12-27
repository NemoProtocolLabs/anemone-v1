import { ArrowUpRight, LockKeyhole, Waves, ArrowRight } from 'lucide-react';
import { creationBps, type Product } from '../../sdk/terms';
import { formatSui, type Snapshot, type Position, status } from '../../sdk/domain';
import { demoQuote } from './demo';
import { weight } from '../../sdk/rewards';
import './tide.css';
const sui = (value: string | bigint) => formatSui(value) + ' SUI';
export function Products({
  choose,
  rewards,
}: {
  choose: (mode: Product) => void;
  rewards: () => void;
}) {
  return (
    <section className="products">
      <div className="products-heading">
        <div>
          <div className="eyebrow">ANEMONE · SUI SAVINGS</div>
          <h1>
            Save SUI. <span>On your terms.</span>
          </h1>
        </div>
        <button className="text-button" onClick={rewards}>
          Explore rewards <ArrowRight size={17} />
        </button>
      </div>
      <div className="product-grid">
        {(['Strict', 'Flexible'] as const).map((mode) => {
          const strict = mode === 'Strict';
          return (
            <button
              key={mode}
              className={'product-card ' + mode}
              onClick={() => choose(mode)}
              aria-label={'Choose ' + mode}
            >
              {strict ? (
                <img src="/brand/yield-spheres.png" alt="" />
              ) : (
                <svg className="waves" viewBox="0 0 360 310" fill="none" aria-hidden="true">
                  {Array.from({ length: 42 }, (_, i) => (
                    <path
                      key={i}
                      d={`M -5 ${235 + i * 2} C 140 ${300 - i * 6} 182 ${-80 + i * 9} 370 ${65 + i * 3}`}
                      stroke="currentColor"
                      opacity={0.28 + i / 83}
                      strokeWidth="1.25"
                    />
                  ))}
                </svg>
              )}
              <span className="product-tag">
                {strict ? <LockKeyhole size={17} /> : <Waves size={19} />} {strict ? '1.2×' : '1×'}{' '}
                bonus weight · {creationBps[mode] / 100}% creation fee
              </span>
              <strong>{mode}</strong>
              <span className="product-desc">
                {strict
                  ? 'Lock until maturity. No cancellation or early withdrawal, even before activation.'
                  : 'Cancel before activation. Withdraw early after activation and give up all rewards.'}
              </span>
              <span className="product-cta">
                Choose {mode} <ArrowUpRight size={19} />
              </span>
            </button>
          );
        })}
      </div>
      <p className="product-fine">
        1–1,460 active epochs · Bonus eligibility starts at 30 epochs · 10% fee on positive earnings
        at redemption
      </p>
    </section>
  );
}
export function Rewards({
  s,
  simulate,
  live,
}: {
  live?: React.ReactNode;
  s: Snapshot;
  simulate?: () => void;
}) {
  const r = s.rewards;
  const total = s.positions.reduce((a, p) => a + weight(p, s.epoch), 0n);
  const sum = (f: (p: Position) => bigint) => s.positions.reduce((a, p) => a + f(p), 0n);
  return (
    <section className="reward-page">
      <div className="page-title">
        <span className="eyebrow">ANEMONE · REWARDS</span>
        <h1>Where rewards go.</h1>
        <p>
          Each deposit has its own terms. Earn staking rewards and share the bonus pool when you
          reach maturity.
        </p>
      </div>
      {live}
      {simulate && r && (
        <>
          <div className="reward-grid">
            <div className="panel">
              <div className="eyebrow">OPEN POSITIONS · BEFORE FEES</div>
              <h2>{sui(sum((p) => demoQuote(p, s.epoch).staking + BigInt(p.bonusMist ?? 0)))}</h2>
              <p>Staking rewards · {sui(sum((p) => demoQuote(p, s.epoch).staking))}</p>
              <p>
                Pending bonuses ·{' '}
                {sui(
                  sum((p) => (status(p, s.epoch) !== 'matured' ? BigInt(p.bonusMist ?? 0) : 0n)),
                )}
              </p>
              <p>
                Vested bonuses ·{' '}
                {sui(
                  sum((p) => (status(p, s.epoch) === 'matured' ? BigInt(p.bonusMist ?? 0) : 0n)),
                )}
              </p>
            </div>
            <div className="panel">
              <div className="eyebrow">PROTOCOL REVENUE · SIMULATED</div>
              <h2>{sui(BigInt(r.creationRevenue ?? 0) + BigInt(r.treasury) + BigInt(r.fees))}</h2>
              <p>Early exit share · {sui(r.treasury)}</p>
              <p>Creation fees · {sui(r.creationRevenue ?? '0')}</p>
              <p>Yield fees · {sui(r.fees)}</p>
              <p>Unallocated saver funds · {sui(r.carry)}</p>
            </div>
          </div>
          <div className="panel reward-breakdown">
            <div className="row">
              <h2>Bonus pool · {sui(r.pool)} contributed</h2>
              <button className="button primary" onClick={simulate}>
                Simulate another saver’s exit
              </button>
            </div>
            <p>
              Sample return of 0.01% per completed epoch. Each simulated exit adds 22.4 SUI to the
              pool and 5.6 SUI to the treasury.
            </p>
            {s.positions.map((p) => (
              <div key={p.id} className="row reward-line">
                <span>
                  {p.terms?.mode ?? 'Strict'} · {sui(p.principalMist)}
                </span>
                <span>
                  {total ? Number((weight(p, s.epoch) * 10000n) / total) / 100 : 0}% weight
                </span>
                <strong>{sui(p.bonusMist ?? '0')} bonus</strong>
              </div>
            ))}
            <p>Gross bonuses already settled · {sui(r.paid)}</p>
          </div>
        </>
      )}
      <div className="reward-grid">
        <div className="panel">
          <h2>80% to savers · 20% to treasury</h2>
          <p>
            Flexible exits forfeit all staking income. The whole pending bonus returns to the pool
            separately. Other qualifying positions in the same wallet can earn a share.
          </p>
          <p>
            Active terms of 30 epochs or longer share rewards by principal × completed active epochs
            × mode weight. Strict earns 1.2× weight and Flexible earns 1×. Bonuses can be zero.
          </p>
        </div>
        <div className="panel">
          <h2>10% of positive earnings</h2>
          <p>
            Each new CD also pays a one-time creation fee directly to the treasury. Strict CD 0.05%
            · Flexible CD 0.1%. Cancellation and early exit do not refund it.
          </p>
          <p>
            At redemption the yield fee applies to staking income plus vested bonuses. Principal is
            excluded. Your rates are fixed at deposit. Earlier terms still apply to older positions.
          </p>
          <p>
            With 100 SUI forfeited, the treasury receives 20. If the remaining 80 is later redeemed
            under the 10% schedule, savers keep 72 and the treasury receives another 8.
          </p>
        </div>
      </div>
      {simulate && r ? (
        <div className="panel reward-breakdown">
          <h2>Recent activity</h2>
          {r.activity.map((item, i) => (
            <p key={i}>{item}</p>
          ))}
        </div>
      ) : (
        <p>
          Testnet rewards settle on chain. This page explains the terms. Live amounts are available
          in settlement events.
        </p>
      )}
    </section>
  );
}
export function Payment({ p, epoch }: { p: Position; epoch: string }) {
  const q = demoQuote(p, epoch),
    early = status(p, epoch) !== 'matured';
  return (
    <>
      <div>
        <span>{early ? 'Staking rewards forfeited' : 'Staking rewards'}</span>
        <strong>{sui(q.staking)}</strong>
      </div>
      <div>
        <span>{early ? 'Bonus returned to pool' : 'Vested bonus'}</span>
        <strong>{sui(q.bonus)}</strong>
      </div>
      {early ? (
        <div>
          <span>To savers / treasury</span>
          <strong>
            {sui(q.pool)} / {sui(q.exitShare)}
          </strong>
        </div>
      ) : (
        <div>
          <span>Yield fee</span>
          <strong>{sui(q.yieldFee)}</strong>
        </div>
      )}
      <div>
        <span>You receive</span>
        <strong>{sui(q.returned)}</strong>
      </div>
    </>
  );
}
