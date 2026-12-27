export const POOL_ID = '0x' + 'd'.repeat(64);
import { PositionOpened } from '../../sdk/receipt';
import { useState, useEffect } from 'react';
import { DEMO_OWNER, initialDemo, demoPosition } from '../../web/src/demo';
export const MODE = 'testnet',
  PACKAGE_ID = '0x' + 'c'.repeat(64);
const scenario = new URLSearchParams(location.search);
const epochStart = Date.now() - (scenario.has('shortUnit') ? 60_000 : 3_600_000);
const waitFor = (event: string) =>
  new Promise<void>((resolve) => window.addEventListener(event, () => resolve(), { once: true }));
export const packageId = (x: string) => x;
export const assertTestnet = async () => {};
export const receivingRef = async () => {};
export const getSnapshot = async (_: unknown, _pkg: string, address: string) => {
  const demo = initialDemo();
  if (sessionStorage.getItem('newPosition')) {
    demo.positions.unshift(demoPosition(3, '1', '921', '30'));
    demo.balanceMist = '2499000000000';
  }
  if (scenario.has('shortUnit')) demo.epochDurationMs = 86_400;
  if (scenario.has('longUnit')) demo.epochDurationMs = 86_400_000_000;
  if (scenario.has('existing')) demo.positions.push(demoPosition(7, '1', '910', '30'));
  if (sessionStorage.getItem('anotherPosition')) {
    demo.positions.push(demoPosition(4, '1', '921', '30'), {
      ...demoPosition(5, '1', '921', '30'),
      validator: '0x' + 'd'.repeat(64),
    });
  }
  if (sessionStorage.getItem('redeemed'))
    demo.positions = demo.positions.filter((p) => !p.id.endsWith('2'));
  const change = sessionStorage.getItem('change');
  if (change === 'unavailable' || scenario.has('unavailable')) throw new Error('RPC unavailable');
  if (change === 'lowBalance') demo.balanceMist = '500000000';
  const stale = scenario.has('stale') || change === 'stale';
  if (change === 'validator') {
    demo.validators = [
      { address: '0x' + 'e'.repeat(64), name: 'New Validator', commissionBps: 800 },
    ];
  }
  if (change === 'commission') demo.validators[0].commissionBps = 800;
  if (!scenario.has('noNextCommission'))
    demo.validators[0].nextEpochCommissionBps = change === 'nextCommission' ? 800 : 250;
  return {
    ...demo,
    epochStartMs: epochStart - (stale ? 10 * 86_400_000 : 0),
    checkpointMs: scenario.has('missingClock')
      ? undefined
      : Date.now() - (stale || change === 'oldCheckpoint' ? 10 * 86_400_000 : 0),
    epoch: change === 'epoch' ? '921' : demo.epoch,
    positions: address === DEMO_OWNER ? demo.positions : [],
    balanceMist: address === DEMO_OWNER ? demo.balanceMist : '3000000000',
  };
};
export const getPosition = async (_: unknown, _pkg: string, id: string) => {
  if (id.endsWith('2') && sessionStorage.getItem('redeemed'))
    throw new Error('Position no longer exists');
  if (id.endsWith('2') && scenario.get('delay') === 'lookup') await waitFor('finish-lookup');
  return initialDemo().positions.find((p) => p.id === id);
};
export const buildOpen = () => ({
  build: async () => {
    if (scenario.get('delay') === 'build') {
      sessionStorage.setItem('stage', 'build');
      await waitFor('finish-check');
    }
    return new Uint8Array();
  },
});
export const buildRedeem = buildOpen;
export function useCurrentAccount() {
  const [address, setAddress] = useState(DEMO_OWNER);
  useEffect(() => {
    const swap = () => setAddress((a) => (a === DEMO_OWNER ? '0x' + 'b'.repeat(64) : DEMO_OWNER));
    window.addEventListener('swap', swap);
    return () => window.removeEventListener('swap', swap);
  }, []);
  return { address };
}
export const ConnectButton = () => (
  <button onClick={() => window.dispatchEvent(new Event('swap'))}>Switch test wallet</button>
);
export const digest = '11111111111111111111111111111111';
const client = {
  getCurrentSystemState: async () => ({ systemState: { epoch: '920' } }),
  simulateTransaction: async () => {
    sessionStorage.setItem('stage', 'simulation');
    // Deliberately ignore cancellation to exercise stale response handling.
    if (scenario.get('delay') === 'simulation') await waitFor('finish-check');
    return { Transaction: {} };
  },
  waitForTransaction: async () => {
    if (scenario.has('delayed')) await waitFor('confirm');
    else if (!sessionStorage.getItem('confirm')) throw new Error('RPC confirmation timeout');
    sessionStorage.setItem('nodeReads', String(Number(sessionStorage.getItem('nodeReads')) + 1));
    if (scenario.has('terminalFailure'))
      return { FailedTransaction: { digest, status: { error: { message: 'Execution failed.' } } } };
    const events = scenario.has('event')
      ? [
          {
            eventType: PACKAGE_ID + '::position::PositionOpened',
            bcs: PositionOpened.serialize(demoPosition(3, '1', '921', '30')).toBytes(),
          },
        ]
      : [];
    return { Transaction: { digest, events } };
  },
};
export const useCurrentClient = () => client;
export const useDAppKit = () => ({
  signAndExecuteTransaction: async () => {
    sessionStorage.setItem(
      'walletCalls',
      String(Number(sessionStorage.getItem('walletCalls')) + 1),
    );
    switch (scenario.get('wallet')) {
      case 'timeout':
        throw new Error('Wallet transport timed out.');
      case 'declined':
        throw Object.assign(new Error('Cancelled'), {
          name: 'WalletStandardError',
          context: { __code: 4001000 },
        });
      case 'failed':
        return {
          FailedTransaction: { digest, status: { error: { message: 'Execution failed.' } } },
        };
      case 'hold':
        await waitFor('finish-wallet');
    }
    return { Transaction: { digest } };
  },
});
