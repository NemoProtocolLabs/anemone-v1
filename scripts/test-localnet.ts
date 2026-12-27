import { readPool } from '../sdk/pool';
// Disposable end-to-end test. No wallet configuration, persisted keys or public RPC.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { bcs } from '@mysten/sui/bcs';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { Ed25519Keypair } from '@mysten/sui/keypairs/ed25519';
import { requestSuiFromFaucetV2 } from '@mysten/sui/faucet';
import { Transaction } from '@mysten/sui/transactions';
import { openedPosition } from '../sdk/receipt';
import { getPosition, listPositions, receivingRef } from '../sdk/client';
import { buildOpen, buildRedeem, isReviewEpochError } from '../sdk/transactions';

const bytecode = JSON.parse(
  execFileSync(
    'sui',
    [
      'move',
      'build',
      '--path',
      'anemone_savings',
      '--build-env',
      'testnet',
      '--dump-bytecode-as-base64',
      '--no-tree-shaking',
    ],
    { encoding: 'utf8' },
  ),
);
const directory = await mkdtemp(join(tmpdir(), 'anemone-chain-'));
const port = 20000 + Math.floor(Math.random() * 20000);
const faucet = 'http://127.0.0.1:' + (port + 1);
const client = new SuiGrpcClient({ network: 'localnet', baseUrl: 'http://127.0.0.1:' + port });
const signer = Ed25519Keypair.generate();
const owner = signer.toSuiAddress();
const node = spawn(
  'sui',
  [
    'start',
    '--force-regenesis',
    '--committee-size',
    '1',
    '--epoch-duration-ms',
    '12000',
    '--fullnode-rpc-port',
    String(port),
    '--with-faucet=127.0.0.1:' + (port + 1),
  ],
  {
    cwd: directory,
    env: {
      ...process.env,
      HOME: directory,
      SUI_CONFIG_DIR: directory,
      TMPDIR: directory,
      RUST_LOG: 'error',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  },
);
let logs = '';
node.stderr.on('data', (chunk) => {
  logs = (logs + chunk).slice(-2000);
});
const finished = new Promise<void>((resolve) => node.once('exit', () => resolve()));
async function until(test: () => Promise<boolean>, what: string) {
  for (let i = 0; i < 100; i++) {
    if (node.exitCode !== null) throw new Error('Local network stopped. ' + logs);
    if (await test()) return;
    await delay(500);
  }
  throw new Error('Timed out waiting for ' + what + ' ' + logs);
}
async function simulate(tx: Transaction) {
  tx.setSender(owner);
  const bytes = await tx.build({ client });
  const sim = await client.simulateTransaction({ transaction: bytes });
  if (sim.FailedTransaction) throw new Error(sim.FailedTransaction.status.error?.message);
  return bytes;
}
async function execute(bytes: Uint8Array) {
  const result = await client.signAndExecuteTransaction({ transaction: bytes, signer });
  return client.waitForTransaction({
    result,
    include: { effects: true, balanceChanges: true, events: true, objectTypes: true },
  });
}
async function submit(tx: Transaction) {
  const indexed = await execute(await simulate(tx));
  if (indexed.FailedTransaction) throw new Error(indexed.FailedTransaction.status.error?.message);
  return indexed.Transaction;
}
try {
  await until(async () => {
    try {
      return (await fetch(faucet, { signal: AbortSignal.timeout(1000) })).status > 0;
    } catch {
      return false;
    }
  }, 'local faucet');
  const funds = async () => BigInt((await client.getBalance({ owner })).balance.balance);
  for (let i = 0; i < 4 && (await funds()) < 2_500_000_000n; i++) {
    const sent = await requestSuiFromFaucetV2({ host: faucet, recipient: owner });
    if (sent.coins_sent?.length)
      await client.waitForTransaction({ digest: sent.coins_sent[0].transferTxDigest });
  }
  assert((await funds()) >= 2_500_000_000n, 'Need more local faucet funds');
  const publish = new Transaction();
  const [cap] = publish.publish({ modules: bytecode.modules, dependencies: bytecode.dependencies });
  publish.transferObjects([cap], owner);
  const published = await submit(publish);
  const pkg = published.effects.changedObjects.find(
    (c) => c.outputState === 'PackageWrite',
  )!.objectId;
  const poolId = published.effects.changedObjects.find(
    (c) => published.objectTypes[c.objectId] === pkg + '::position::Pool',
  )!.objectId;
  console.log('Local Core', pkg, poolId);
  const capId = published.effects.changedObjects.find((c) =>
    published.objectTypes[c.objectId]?.endsWith('::package::UpgradeCap'),
  )!.objectId;
  const inspectPool = () => readPool(client, pkg, poolId, AbortSignal.timeout(15000));
  assert.equal((await inspectPool()).sealed, false);
  const system = async () => (await client.getCurrentSystemState()).systemState;
  const prepareOpen = async (mode: 'Strict' | 'Flexible' = 'Strict', term = '1') => {
    // On this accelerated chain the epoch may change even during the build.
    // Refresh only an unsigned attempt. Never retry an uncertain submission.
    for (let attempt = 0; attempt < 3; attempt++) {
      const { response } = await client.ledgerService.getEpoch({
        readMask: { paths: ['system_state'] },
      });
      const state = response.epoch?.systemState;
      const validator = state?.validators?.activeValidators[0]?.address;
      const epoch = state?.epoch?.toString();
      assert(validator && epoch);
      const tx = buildOpen({
        packageId: pkg,
        owner,
        validator,
        amount: '1',
        term,
        epoch,
        mode,
        poolId,
      });
      try {
        return { epoch, bytes: await simulate(tx) };
      } catch (error) {
        if ((await system()).epoch === epoch) throw error;
      }
    }
    throw new Error('Unable to simulate an open within one local epoch.');
  };
  await assert.rejects(prepareOpen(), /10|UNSEALED/i);
  const seal = new Transaction();
  seal.moveCall({
    target: pkg + '::position::seal',
    arguments: [seal.object(poolId), seal.object(capId)],
  });
  const sealed = await submit(seal);
  assert(
    sealed.effects.changedObjects.some((c) => c.objectId === capId && c.idOperation === 'Deleted'),
  );
  assert.equal((await inspectPool()).sealed, true);
  console.log('Unsealed open rejected. Local UpgradeCap consumed.');
  // Deliberately sign the exact simulated bytes after the review expires.
  const stale = await prepareOpen();
  await until(async () => BigInt((await system()).epoch) > BigInt(stale.epoch), 'rollover');
  const rejected = await execute(stale.bytes);
  assert(rejected.FailedTransaction, 'Stale review unexpectedly created a position');
  const failure = rejected.FailedTransaction.status.error;
  assert(isReviewEpochError(failure), failure?.message ?? 'Expected E_REVIEW_EPOCH');
  assert.equal((await listPositions(client, pkg, owner)).length, 0);
  console.log('Rejected stale review from epoch', stale.epoch, rejected.FailedTransaction.digest);

  const flex = await prepareOpen('Flexible');
  const openedFlex = await execute(flex.bytes);
  assert(openedFlex.Transaction);
  const [fp] = await listPositions(client, pkg, owner);
  assert.equal(fp.terms?.mode, 'Flexible');
  assert.equal(fp.terms.creationFeeMist, '1000000');
  assert.equal((await inspectPool()).creationRevenue, '1000000');
  await submit(
    buildRedeem({
      packageId: pkg,
      owner,
      position: fp,
      epoch: flex.epoch,
      early: true,
      receiving: await receivingRef(client, fp),
    }),
  );
  assert.equal((await inspectPool()).creationRevenue, '1000000');
  console.log('Flexible cancellation verified.');
  const fresh = await prepareOpen();
  assert(BigInt(fresh.epoch) > BigInt(stale.epoch));
  const result = await execute(fresh.bytes);
  if (result.FailedTransaction) throw new Error(result.FailedTransaction.status.error?.message);
  const opened = result.Transaction;
  const positions = await listPositions(client, pkg, owner);
  assert.equal(positions.length, 1);
  const p = await getPosition(client, pkg, positions[0].id);
  assert.deepEqual(p, positions[0]);
  const { previousTransaction, ...fields } = p;
  assert.equal(previousTransaction, opened.digest);
  assert.deepEqual(openedPosition(opened.events, pkg, owner), fields);
  console.log('Verified opening event, Position fields and transaction ID.');
  assert.equal(p.owner, owner);
  assert.equal(p.principalMist, '1000000000');
  assert.equal(BigInt(p.activationEpoch), BigInt(fresh.epoch) + 1n);
  assert.equal(BigInt(p.unlockEpoch), BigInt(p.activationEpoch) + 1n);
  console.log(
    'Opened 1 SUI',
    opened.digest,
    'activation',
    p.activationEpoch,
    'unlock',
    p.unlockEpoch,
  );
  const redeem = async () =>
    buildRedeem({
      packageId: pkg,
      owner,
      position: p,
      epoch: (await system()).epoch,
      receiving: await receivingRef(client, p),
    });
  await assert.rejects(redeem, /not matured/);
  const longer = await prepareOpen('Flexible', '30');
  const deposited = await execute(longer.bytes);
  assert(deposited.Transaction);
  console.log('Activated test path: Flexible deposit submitted.');
  const active = openedPosition(deposited.Transaction.events, pkg, owner)!;
  assert.equal(active.terms?.mode, 'Flexible');
  await until(
    async () => BigInt((await system()).epoch) > BigInt(active.activationEpoch),
    'full active epoch',
  );
  const exit = await submit(
    buildRedeem({
      packageId: pkg,
      owner,
      position: active,
      early: true,
      epoch: (await system()).epoch,
      receiving: await receivingRef(client, active),
    }),
  );
  const exitEvent = exit.events.find((e) => e.eventType === pkg + '::position::PositionRedeemed')!;
  const split = bcs
    .struct('Settlement', {
      id: bcs.Address,
      stake: bcs.Address,
      owner: bcs.Address,
      principal: bcs.u64(),
      net: bcs.u64(),
      epoch: bcs.u64(),
      early: bcs.bool(),
      forfeited: bcs.u64(),
      bonus: bcs.u64(),
      fee: bcs.u64(),
      share: bcs.u64(),
    })
    .parse(exitEvent.bcs);
  assert(
    split.early &&
      BigInt(split.forfeited) > 0n &&
      BigInt(split.share) === BigInt(split.forfeited) / 5n,
  );
  assert.equal(split.net, split.principal);
  console.log('Verified active exit and treasury share', split.share);

  await until(async () => BigInt((await system()).epoch) >= BigInt(p.unlockEpoch), 'maturity');
  const before = await funds();
  const redeemed = await submit(await redeem());
  const gas = redeemed.effects.gasUsed;
  const returned =
    (await funds()) -
    before +
    BigInt(gas.computationCost) +
    BigInt(gas.storageCost) -
    BigInt(gas.storageRebate);
  assert(returned > 0n);
  const event = redeemed.events.find((e) => e.eventType === pkg + '::position::PositionRedeemed');
  assert(event, 'Missing Core redemption event');
  const receipt = bcs
    .struct('PositionRedeemed', {
      positionId: bcs.Address,
      stakeId: bcs.Address,
      owner: bcs.Address,
      principalMist: bcs.u64(),
      returnedMist: bcs.u64(),
      redeemedEpoch: bcs.u64(),
      early: bcs.bool(),
      forfeited: bcs.u64(),
      bonus: bcs.u64(),
      yieldFee: bcs.u64(),
      exitShare: bcs.u64(),
    })
    .parse(event.bcs);
  assert(BigInt(receipt.yieldFee) > 0n);
  assert.equal(
    BigInt(receipt.yieldFee),
    (BigInt(receipt.returnedMist) + BigInt(receipt.yieldFee) - BigInt(receipt.principalMist)) / 10n,
  );
  const summary = await inspectPool();
  assert.equal(summary.creationRevenue, '2500000');
  assert.equal(summary.yieldRevenue, receipt.yieldFee);
  assert.equal(summary.exitRevenue, split.share);
  assert.equal(BigInt(summary.carry), BigInt(split.forfeited) - BigInt(split.share));
  assert.equal(summary.funds, summary.carry);
  assert.equal(receipt.positionId, p.id);
  assert.equal(receipt.stakeId, p.stakeId);
  assert.equal(receipt.owner, owner);
  assert.equal(receipt.principalMist, p.principalMist);
  assert.equal(BigInt(receipt.returnedMist) + BigInt(receipt.yieldFee), returned);
  assert(BigInt(receipt.redeemedEpoch) >= BigInt(p.unlockEpoch));
  for (const id of [p.id, p.stakeId])
    assert(
      redeemed.effects.changedObjects.some((o) => o.objectId === id && o.idOperation === 'Deleted'),
    );
  assert.equal((await listPositions(client, pkg, owner)).length, 0);
  console.log(
    'Redeemed',
    redeemed.digest,
    'payout before gas',
    returned.toString(),
    'MIST. Both objects consumed.',
  );
} finally {
  node.kill('SIGTERM');
  await Promise.race([finished, delay(2500)]);
  if (node.exitCode === null && !node.signalCode) node.kill('SIGKILL');
  await finished;
  await rm(directory, { force: true, recursive: true });
}
