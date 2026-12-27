import { readTerms } from './terms';
import { bcs } from '@mysten/sui/bcs';
import type { SuiGrpcClient } from '@mysten/sui/grpc';
import {
  fromBase58,
  toHex,
  isValidTransactionDigest,
  isValidSuiObjectId,
  normalizeSuiAddress,
} from '@mysten/sui/utils';
import { assertPosition, type Position, type Snapshot } from './domain';
import { packageId } from './transactions';

const PositionBcs = bcs.struct('Position', {
  id: bcs.Address,
  owner: bcs.Address,
  validator: bcs.Address,
  staked_sui_id: bcs.Address,
  principal_mist: bcs.u64(),
  activation_epoch: bcs.u64(),
  term_epochs: bcs.u64(),
  unlock_epoch: bcs.u64(),
});
export const TESTNET_CHAIN_IDENTIFIER = '4c78adac';
export async function assertTestnet(
  client: SuiGrpcClient,
  signal = AbortSignal.timeout(15000),
): Promise<void> {
  const { chainIdentifier } = await client.getChainIdentifier({ signal });
  // SDK 3 returns the full base58 genesis digest; older endpoints may use 4-byte hex.
  const identifier = /^[0-9a-f]{8}$/.test(chainIdentifier)
    ? chainIdentifier
    : toHex(fromBase58(chainIdentifier).slice(0, 4));
  if (identifier !== TESTNET_CHAIN_IDENTIFIER)
    throw new Error('This RPC is not Sui Testnet. Transactions have been stopped.');
}
export function decodePosition(content: Uint8Array): Position {
  const p = PositionBcs.parse(content);
  const position: Position = {
    terms: readTerms(content),
    id: p.id,
    owner: p.owner,
    validator: p.validator,
    stakeId: p.staked_sui_id,
    principalMist: p.principal_mist,
    activationEpoch: p.activation_epoch,
    termEpochs: p.term_epochs,
    unlockEpoch: p.unlock_epoch,
  };
  assertPosition(position);
  return position;
}

function positionId(value: string) {
  if (!isValidSuiObjectId(value)) throw new Error('A complete Position ID is required.');
  return normalizeSuiAddress(value);
}

function readPosition(
  object: { objectId: string; content: Uint8Array; previousTransaction?: string | null },
  requestedId?: string,
) {
  const id = positionId(object.objectId);
  const position = decodePosition(object.content);
  if ((requestedId !== undefined && requestedId !== id) || positionId(position.id) !== id)
    throw new Error('The Position ID does not match the RPC response.');
  if (object.previousTransaction && isValidTransactionDigest(object.previousTransaction))
    position.previousTransaction = object.previousTransaction;
  return position;
}

export async function getPosition(
  client: SuiGrpcClient,
  pkg: string,
  id: string,
): Promise<Position> {
  const requestedId = positionId(id);
  const { object } = await client.getObject({
    objectId: requestedId,
    include: { content: true, previousTransaction: true },
    signal: AbortSignal.timeout(15000),
  });
  if (object.type !== `${packageId(pkg)}::position::Position`)
    throw new Error('This object is not an Anemone Position from the configured package.');
  const position = readPosition(object, requestedId);
  if (
    object.owner.$kind !== 'AddressOwner' ||
    normalizeSuiAddress(object.owner.AddressOwner) !== normalizeSuiAddress(position.owner)
  )
    throw new Error('The recorded owner does not match onchain ownership.');
  return position;
}
export async function listPositions(
  client: SuiGrpcClient,
  pkg: string,
  owner: string,
  signal = AbortSignal.timeout(15000),
): Promise<Position[]> {
  let cursor: string | null | undefined;
  const positions: Position[] = [];
  do {
    const page = await client.listOwnedObjects({
      owner,
      type: `${packageId(pkg)}::position::Position`,
      cursor,
      limit: 50,
      include: { content: true, previousTransaction: true },
      signal,
    });
    for (const object of page.objects) {
      const p = readPosition(object);
      if (normalizeSuiAddress(p.owner) !== normalizeSuiAddress(owner))
        throw new Error('The position owner does not match.');
      positions.push(p);
    }
    cursor = page.hasNextPage ? page.cursor : undefined;
    if (page.hasNextPage && !cursor)
      throw new Error('The RPC pagination cursor is missing. Please try again.');
  } while (cursor);
  return positions;
}

// Service info reports the latest executed checkpoint. Request it afresh:
// getChainIdentifier() can use the SDK cache. A time read failure must never
// prevent a saver from seeing or redeeming an existing position.
async function latestCheckpoint(client: SuiGrpcClient, signal: AbortSignal) {
  try {
    const { response } = await client.ledgerService.getServiceInfo({}, { abort: signal });
    const { timestamp, epoch } = response;
    if (
      epoch === undefined ||
      !timestamp ||
      !Number.isInteger(timestamp.nanos) ||
      timestamp.nanos < 0 ||
      timestamp.nanos >= 1_000_000_000
    )
      return undefined;
    const ms = Number(timestamp.seconds) * 1000 + Math.floor(timestamp.nanos / 1_000_000);
    return { epoch, ms };
  } catch {
    return undefined;
  }
}

export async function getSnapshot(
  client: SuiGrpcClient,
  pkg: string,
  owner?: string,
): Promise<Snapshot> {
  const signal = AbortSignal.timeout(15000);
  await assertTestnet(client, signal);
  const [{ response }, balance, positions, checkpoint] = await Promise.all([
    client.ledgerService.getEpoch(
      { readMask: { paths: ['epoch', 'system_state'] } },
      { abort: signal },
    ),
    owner ? client.getBalance({ owner, signal }) : undefined,
    owner && pkg ? listPositions(client, pkg, owner, signal) : [],
    latestCheckpoint(client, signal),
  ]);
  const systemState = response.epoch?.systemState;
  if (!systemState || systemState.epoch === undefined)
    throw new Error('The RPC did not return complete native staking data.');
  return {
    epoch: systemState.epoch.toString(),
    epochStartMs: Number(systemState.epochStartTimestampMs ?? 0),
    epochDurationMs: Number(systemState.parameters?.epochDurationMs ?? 0),
    checkpointMs: checkpoint?.epoch === systemState.epoch ? checkpoint.ms : undefined,
    balanceMist: balance?.balance.balance ?? '0',
    positions,
    validators: (systemState.validators?.activeValidators ?? []).flatMap((v) =>
      v.address && v.commissionRate !== undefined
        ? [
            {
              address: v.address,
              name: v.name ?? v.address,
              commissionBps: Number(v.commissionRate),
              nextEpochCommissionBps:
                v.nextEpochCommissionRate === undefined
                  ? undefined
                  : Number(v.nextEpochCommissionRate),
            },
          ]
        : [],
    ),
  };
}
export async function receivingRef(client: SuiGrpcClient, position: Position) {
  const { object } = await client.getObject({
    objectId: position.stakeId,
    signal: AbortSignal.timeout(15000),
  });
  // Transfer-to-object children use AddressOwner(parent ID) until received.
  const parent =
    object.owner.$kind === 'AddressOwner'
      ? object.owner.AddressOwner
      : object.owner.$kind === 'ObjectOwner'
        ? object.owner.ObjectOwner
        : '';
  if (normalizeSuiAddress(parent) !== normalizeSuiAddress(position.id))
    throw new Error('The stake object is not owned by this Position.');
  return { objectId: object.objectId, version: object.version, digest: object.digest };
}
