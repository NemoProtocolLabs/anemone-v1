// Preloaded only by the isolated CLI test process. No network, signer or usable transaction.
import assert from 'node:assert/strict';
import { bcs } from '@mysten/sui/bcs';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { Transaction } from '@mysten/sui/transactions';
import { TESTNET_CHAIN_IDENTIFIER } from '../../sdk/client';

const scenario = process.env.RECOVERY_CASE;
const owner = '0x' + 'a'.repeat(64);
const pkg = '0x' + 'c'.repeat(64);
const stake = '0x' + 'd'.repeat(64);
const requested = '0x' + 'e'.repeat(64);
const other = '0x' + 'f'.repeat(64);
const objectId = scenario === 'wrong-object' || scenario === 'wrong-both' ? other : requested;
const decodedId = scenario === 'wrong-content' || scenario === 'wrong-both' ? other : requested;
const content = bcs
  .struct('Position', {
    id: bcs.Address,
    owner: bcs.Address,
    validator: bcs.Address,
    staked_sui_id: bcs.Address,
    principal_mist: bcs.u64(),
    activation_epoch: bcs.u64(),
    term_epochs: bcs.u64(),
    unlock_epoch: bcs.u64(),
  })
  .serialize({
    id: decodedId,
    owner,
    validator: '0x' + 'b'.repeat(64),
    staked_sui_id: stake,
    principal_mist: 1000000000n,
    activation_epoch: 10,
    term_epochs: 1,
    unlock_epoch: 11,
  })
  .toBytes();

Object.assign(SuiGrpcClient.prototype, {
  async getChainIdentifier() {
    return { chainIdentifier: scenario === 'wrong-chain' ? '00000000' : TESTNET_CHAIN_IDENTIFIER };
  },
  async getCurrentSystemState() {
    return { systemState: { epoch: scenario === 'early' ? '10' : '11' } };
  },
  async getObject(request: { objectId: string }) {
    if (request.objectId === stake)
      return {
        object: {
          objectId: stake,
          owner: { $kind: 'AddressOwner', AddressOwner: decodedId },
          version: '1',
          digest: '1'.repeat(32),
        },
      };
    assert.equal(request.objectId, requested);
    return {
      object: {
        objectId,
        type: pkg + '::position::Position',
        content,
        owner: { $kind: 'AddressOwner', AddressOwner: owner },
      },
    };
  },
  async simulateTransaction() {
    return scenario === 'failed'
      ? { FailedTransaction: { status: { error: { message: 'Fixture simulation failed.' } } } }
      : { Transaction: {} };
  },
});

Transaction.prototype.build = async function () {
  const { sender, inputs, commands } = this.getData();
  assert.equal(sender, owner);
  assert.equal(commands.length, 1);
  assert.equal(commands[0].MoveCall?.package, pkg);
  assert.equal(commands[0].MoveCall?.module, 'position');
  assert.equal(commands[0].MoveCall?.function, 'redeem');
  assert.equal(inputs[1].UnresolvedObject?.objectId, requested);
  assert.equal(inputs[2].Object?.Receiving?.objectId, stake);
  return new TextEncoder().encode('test placeholder');
};
