import { bcs } from '@mysten/sui/bcs';
import type { SuiGrpcClient } from '@mysten/sui/grpc';
import { packageId } from './transactions';
import { capacity } from './rewards';

const Slot = bcs.struct('Slot', {
  position: bcs.Address,
  start: bcs.u64(),
  end: bcs.u64(),
  units: bcs.u128(),
  bonus: bcs.u64(),
});
const Pool = bcs.struct('Pool', {
  id: bcs.Address,
  treasury: bcs.Address,
  sealed: bcs.bool(),
  funds: bcs.u64(),
  carry: bcs.u64(),
  exitRevenue: bcs.u128(),
  yieldRevenue: bcs.u128(),
  active: bcs.vector(Slot),
});
export async function readPool(
  client: SuiGrpcClient,
  pkg: string,
  poolId: string,
  signal: AbortSignal,
) {
  const id = packageId(poolId);
  const { object } = await client.getObject({ objectId: id, include: { content: true }, signal });
  if (
    object.objectId !== id ||
    object.type !== packageId(pkg) + '::position::Pool' ||
    object.owner.$kind !== 'Shared'
  )
    throw Error('Pool identity mismatch.');
  const pool = Pool.parse(object.content);
  if (
    pool.id !== id ||
    pool.active.length > capacity ||
    ![0, 16].includes(object.content.length - Pool.serialize(pool).toBytes().length) ||
    BigInt(pool.funds) < BigInt(pool.carry) + pool.active.reduce((a, p) => a + BigInt(p.bonus), 0n)
  )
    throw Error('Unexpected reward accounting.');
  const suffix = object.content.slice(Pool.serialize(pool).toBytes().length);
  return { ...pool, creationRevenue: suffix.length ? bcs.u128().parse(suffix) : '0' };
}
