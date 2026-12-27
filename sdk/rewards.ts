import { status, type Position } from './domain';
export const minRewardTerm = 30n;
export const capacity = 64;
export function weight(p: Position, epoch: string) {
  if (!p.terms || BigInt(p.termEpochs) < minRewardTerm || status(p, epoch) !== 'locked') return 0n;
  return (
    BigInt(p.principalMist) *
    (BigInt(epoch) - BigInt(p.activationEpoch)) *
    (p.terms.mode === 'Strict' ? 12n : 10n)
  );
}
export function allocate(positions: Position[], epoch: string, carry: bigint) {
  const weights = positions.map((p) => weight(p, epoch));
  const total = weights.reduce((a, b) => a + b, 0n);
  if (!total || !carry) return { positions, carry };
  let best = 0;
  const shares = weights.map((w, i) => {
    if (w > weights[best] || (w === weights[best] && positions[i].id < positions[best].id))
      best = i;
    return (w * carry) / total;
  });
  shares[best] += carry - shares.reduce((a, b) => a + b, 0n);
  return {
    positions: positions.map((p, i) => ({
      ...p,
      bonusMist: String(BigInt(p.bonusMist ?? 0) + shares[i]),
    })),
    carry: 0n,
  };
}
export function quote(p: Position, epoch: string, nativePayout: bigint) {
  const state = status(p, epoch);
  const principal = BigInt(p.principalMist),
    bonus = BigInt(p.bonusMist ?? 0);
  const early = state !== 'matured';
  const gross = nativePayout + (early ? 0n : bonus);
  const income = gross > principal ? gross - principal : 0n;
  const yieldFee = early ? 0n : (income * BigInt(p.terms?.yieldBps ?? 0)) / 10000n;
  const forfeited = early ? income : 0n;
  const exitShare = (forfeited * BigInt(p.terms?.exitBps ?? 0)) / 10000n;
  return {
    bonus,
    staking: nativePayout > principal ? nativePayout - principal : 0n,
    yieldFee,
    exitShare,
    pool: forfeited - exitShare,
    returned: gross - yieldFee - forfeited,
  };
}
