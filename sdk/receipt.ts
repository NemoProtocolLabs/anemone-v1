import { readTerms } from './terms';
import { bcs } from '@mysten/sui/bcs';
import { normalizeSuiAddress, isValidTransactionDigest } from '@mysten/sui/utils';
import { assertPosition, formatSui, type Position } from './domain';

export const PositionOpened = bcs.struct('PositionOpened', {
  id: bcs.Address,
  stakeId: bcs.Address,
  owner: bcs.Address,
  validator: bcs.Address,
  principalMist: bcs.u64(),
  activationEpoch: bcs.u64(),
  termEpochs: bcs.u64(),
  unlockEpoch: bcs.u64(),
});

export function openedPosition(
  events: { eventType: string; bcs: Uint8Array }[] | undefined,
  pkg: string,
  owner: string,
): Position | undefined {
  const matches = events?.filter(
    (e) => e.eventType === normalizeSuiAddress(pkg) + '::position::PositionOpened',
  );
  if (matches?.length !== 1) return;
  try {
    const raw = matches[0].bcs;
    const terms = readTerms(raw);
    const position = PositionOpened.parse(raw);
    assertPosition(position);
    if (position.owner === normalizeSuiAddress(owner))
      return terms ? { ...position, terms } : position;
  } catch {
    // An absent or incompatible event must not change the transaction outcome.
  }
}

export function savingsReceipt(p: Position, version: string, pkg?: string, openingDigest?: string) {
  const live = !!pkg;
  const digest =
    live && openingDigest && isValidTransactionDigest(openingDigest) ? openingDigest : null;
  const previous =
    live && p.previousTransaction && isValidTransactionDigest(p.previousTransaction)
      ? p.previousTransaction
      : null;
  return {
    schema: 'anemone.savings.v1',
    terms: p.terms ?? null,
    version,
    environment: live ? 'testnet' : 'demo',
    corePackageId: live ? normalizeSuiAddress(pkg) : null,
    positionId: p.id,
    stakedSuiId: p.stakeId,
    owner: p.owner,
    validator: p.validator,
    principalMist: p.principalMist,
    principalSui: formatSui(p.principalMist).replaceAll(',', ''),
    activationEpoch: p.activationEpoch,
    termEpochs: p.termEpochs,
    unlockEpoch: p.unlockEpoch,
    openingTransaction: digest,
    lastObjectTransaction: previous,
    transactionUrl:
      digest || previous ? 'https://suiscan.xyz/testnet/tx/' + (digest ?? previous) : null,
    recovery: live
      ? 'Check the package, owner and Position ID on Sui Testnet. See docs/RECOVERY.md for the unsigned redemption CLI.'
      : 'Simulated data only. No onchain deposit or payout.',
    warning:
      'This file contains public identifiers. It cannot authorize redemption, restore a wallet or prove that a position is still open.',
  };
}
