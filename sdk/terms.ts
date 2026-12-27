import { bcs } from '@mysten/sui/bcs';

export type Product = 'Strict' | 'Flexible';
export const rates = { yieldBps: 1000, exitBps: 2000 } as const;
export const creationBps = { Strict: 5, Flexible: 10 } as const;
export function creationFee(principal: bigint, mode: Product) {
  return (principal * BigInt(creationBps[mode])) / 10000n;
}
const terms = bcs.struct('TideTerms', {
  poolId: bcs.Address,
  flexible: bcs.bool(),
  yieldBps: bcs.u64(),
  exitBps: bcs.u64(),
});
export function readTerms(raw: Uint8Array) {
  if (raw.length === 160) return undefined;
  if (raw.length !== 209 && raw.length !== 217) throw Error('Unsupported position layout.');
  const t = terms.parse(raw.slice(160, 209));
  if (BigInt(t.poolId) === 0n || BigInt(t.yieldBps) > 10000n || BigInt(t.exitBps) > 10000n)
    throw Error('Invalid position fees.');
  return {
    mode: (t.flexible ? 'Flexible' : 'Strict') as Product,
    poolId: t.poolId,
    ...(raw.length === 217 ? { creationFeeMist: bcs.u64().parse(raw.slice(209)) } : {}),
    yieldBps: Number(t.yieldBps),
    exitBps: Number(t.exitBps),
  };
}
