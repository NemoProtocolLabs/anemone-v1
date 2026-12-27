import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// A different dev server replaces the I/O imports of App.tsx only. The release
// build and the regular demo never import these test fixtures.
export default defineConfig({
  root: 'web',
  cacheDir: '../node_modules/.vite-wallet-tests',
  plugins: [
    {
      name: 'test-wallet',
      enforce: 'pre',
      resolveId(source, importer) {
        if (
          importer?.endsWith('/web/src/App.tsx') &&
          [
            '@mysten/dapp-kit-react',
            '@mysten/dapp-kit-react/ui',
            './dapp-kit',
            '../../sdk/client',
            '../../sdk/transactions',
          ].includes(source)
        )
          return resolve('tests/fixtures/wallet.tsx');
      },
    },
    react(),
  ],
});
