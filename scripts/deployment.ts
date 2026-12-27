import { execFileSync } from 'node:child_process';
import { version } from '../package.json';
import { parseArgs } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import { packageId } from '../sdk/transactions';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { assertTestnet } from '../sdk/client';

const { values } = parseArgs({
  options: {
    input: { type: 'string' },
    out: { type: 'string' },
    commit: { type: 'string' },
    help: { type: 'boolean' },
  },
});
async function main() {
  if (values.help) {
    console.log(
      'Validate successful Sui CLI publish JSON and record a TESTNET manifest.\n--input publish.json --out deployments/testnet.local.json --commit GIT_SHA\nThis tool never publishes or changes UpgradeCap.',
    );
    return;
  }
  if (!values.input || !values.out || !values.commit || !/^[a-f0-9]{40}$/.test(values.commit))
    throw new Error('Provide --input, --out, and a 40-character --commit SHA.');
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (head !== values.commit) throw new Error('The source commit must match the current checkout.');
  const publish = JSON.parse(await readFile(values.input, 'utf8'));
  if (publish.effects?.status?.status !== 'success')
    throw new Error(
      'The publish transaction failed or the JSON format is unsupported. Verify the Sui CLI output.',
    );
  const published = publish.objectChanges?.filter((v: { type: string }) => v.type === 'published');
  if (published?.length !== 1) throw new Error('Expected exactly one published package.');
  const pkg = packageId(published[0].packageId);
  if (typeof publish.digest !== 'string')
    throw new Error('The publish transaction digest is missing.');
  const client = new SuiGrpcClient({
    network: 'testnet',
    baseUrl: 'https://fullnode.testnet.sui.io:443',
  });
  await assertTestnet(client);
  const confirmed = await client.getTransaction({
    digest: publish.digest,
    include: { effects: true, objectTypes: true },
  });
  if (confirmed.FailedTransaction) throw new Error('The publish transaction failed on Testnet.');
  const { digest, effects, objectTypes } = confirmed.Transaction;
  const writes = effects.changedObjects.filter((c) => c.outputState === 'PackageWrite');
  if (digest !== publish.digest || writes.length !== 1 || writes[0].objectId !== pkg)
    throw new Error('The confirmed transaction does not publish this package.');
  const pools = effects.changedObjects.filter(
    (c) => c.idOperation === 'Created' && objectTypes[c.objectId] === pkg + '::position::Pool',
  );
  if (pools.length !== 1) throw Error('Cannot verify a unique Tide pool.');
  const cap = publish.objectChanges.find(
    (v: { type: string; objectType?: string }) =>
      v.type === 'created' && v.objectType?.endsWith('::package::UpgradeCap'),
  );
  const createdCaps = effects.changedObjects.filter(
    (c) =>
      c.idOperation === 'Created' &&
      /^0x0*2::package::UpgradeCap$/.test(objectTypes[c.objectId] ?? ''),
  );
  if (createdCaps.length !== 1 || createdCaps[0].objectId !== cap?.objectId)
    throw new Error('Cannot verify a unique UpgradeCap in the publication effects.');
  const { object: capObject } = await client.getObject({ objectId: createdCaps[0].objectId });
  await writeFile(
    values.out,
    JSON.stringify(
      {
        release: 'v' + version,
        network: 'testnet',
        packageId: pkg,
        poolId: pools[0].objectId,
        treasury: confirmed.Transaction.sender,
        transactionDigest: publish.digest,
        sourceCommit: values.commit,
        upgradeCapId: capObject.objectId,
        upgradeCapOwner: capObject.owner,
        upgradePolicy: 'must-verify-onchain',
        createdAt: new Date().toISOString(),
        securityAudit: 'not-completed',
        note: 'Verify chain, published bytecode, package linkage, ownership and cap policy on-chain before sharing this manifest.',
      },
      null,
      2,
    ) + '\n',
    { flag: 'wx' },
  );
  console.log(`Deployment record written for onchain verification: ${values.out}`);
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
});
