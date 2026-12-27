import { parseArgs } from 'node:util';
import { writeFile } from 'node:fs/promises';
import { SuiGrpcClient } from '@mysten/sui/grpc';
import { toBase64 } from '@mysten/sui/utils';
import { assertTestnet, getPosition, receivingRef } from '../sdk/client';
import { buildRedeem, packageId } from '../sdk/transactions';

const { values } = parseArgs({
  options: {
    package: { type: 'string' },
    position: { type: 'string' },
    owner: { type: 'string' },
    rpc: { type: 'string', default: 'https://fullnode.testnet.sui.io:443' },
    out: { type: 'string' },
    help: { type: 'boolean' },
  },
});
async function main() {
  if (values.help) {
    console.log(
      'Generate an unsigned TESTNET redemption. No key access or submission.\n--package CORE_ID --position POSITION_ID --owner ADDRESS --out FILE [--rpc URL]',
    );
    return;
  }
  if (!values.package || !values.position || !values.owner || !values.out)
    throw new Error('Provide --package, --position, --owner, and --out. Run --help for usage.');
  const pkg = packageId(values.package);
  const client = new SuiGrpcClient({ network: 'testnet', baseUrl: values.rpc! });
  await assertTestnet(client);
  const position = await getPosition(client, pkg, values.position);
  const { systemState } = await client.getCurrentSystemState({
    signal: AbortSignal.timeout(15000),
  });
  const tx = buildRedeem({
    packageId: pkg,
    owner: values.owner,
    epoch: systemState.epoch,
    position,
    receiving: await receivingRef(client, position),
  });
  // Fully build with real gas input before simulation. No signing occurs here.
  const bytes = await tx.build({ client });
  const transactionBytes = toBase64(bytes);
  const simulation = await client.simulateTransaction({
    transaction: bytes,
    signal: AbortSignal.timeout(20000),
  });
  if (simulation.FailedTransaction)
    throw new Error(
      simulation.FailedTransaction.status.error?.message ?? 'Transaction simulation failed.',
    );
  const output = {
    network: 'testnet',
    corePackageId: pkg,
    owner: position.owner,
    positionId: position.id,
    stakeId: position.stakeId,
    unlockEpoch: position.unlockEpoch,
    terms: position.terms ?? null,
    readEpoch: systemState.epoch,
    generatedAt: new Date().toISOString(),
    transactionBytes,
    note: 'Unsigned. Review commands and network; sign with owner key in your own Sui keystore. Object references can become stale; regenerate if needed.',
  };
  await writeFile(values.out, JSON.stringify(output, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(
    `Unsigned transaction written to ${values.out}\nPosition: ${position.id}\nFixed return owner: ${position.owner}\nNot signed or submitted. Follow docs/RECOVERY.md to sign and submit using your own Sui CLI.`,
  );
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
});
