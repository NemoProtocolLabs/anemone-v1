import { SuiGrpcClient } from '@mysten/sui/grpc';
import { depositSchedule } from '../sdk/domain';
import { getSnapshot } from '../sdk/client';
const client = new SuiGrpcClient({
  network: 'testnet',
  baseUrl: process.env.SUI_GRPC_URL ?? 'https://fullnode.testnet.sui.io:443',
});
try {
  const state = await getSnapshot(client, '');
  console.log(
    JSON.stringify(
      {
        network: 'testnet',
        epoch: state.epoch,
        estimatedUnlock: depositSchedule('1', state).unlock,
        checkpointMs: state.checkpointMs,
        validatorCount: state.validators.length,
        firstValidator: state.validators[0],
        epochDurationMs: state.epochDurationMs,
        note: 'Read-only. No wallet, signing or submission.',
      },
      null,
      2,
    ),
  );
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
}
