export const POOL_ID = import.meta.env.VITE_POOL_ID ?? '';
import { createDAppKit } from '@mysten/dapp-kit-react';
import { SuiGrpcClient } from '@mysten/sui/grpc';

export const MODE = import.meta.env.VITE_APP_MODE ?? 'demo';
if (MODE !== 'demo' && MODE !== 'testnet')
  throw new Error('VITE_APP_MODE must be demo or testnet.');
export const PACKAGE_ID = import.meta.env.VITE_PACKAGE_ID ?? '';
export const dAppKit = createDAppKit({
  networks: ['testnet'],
  // Installed Wallet Standard wallets work without an embedded web-wallet service.
  slushWalletConfig: null,
  autoConnect: MODE === 'testnet',
  createClient: (network) =>
    new SuiGrpcClient({
      network,
      baseUrl: import.meta.env.VITE_GRPC_URL ?? 'https://fullnode.testnet.sui.io:443',
    }),
});
declare module '@mysten/dapp-kit-react' {
  interface Register {
    dAppKit: typeof dAppKit;
  }
}
