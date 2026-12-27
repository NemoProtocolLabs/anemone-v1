# Operations runbook

Alpha.6 requires a new package and Pool. Keep the Alpha.5 deployment for existing positions. Never pair its IDs with the Alpha.6 opening transaction. Before enabling deposits, reconcile the creation fee coin and treasury counter for both modes. Each successful opening pays the treasury a separate, non-refundable creation fee of 0.05% for Strict CD or 0.1% for Flexible CD. The full principal is staked.

## Local development

Use Node.js 22.13 or newer, npm and Sui CLI 1.78.1. Compilation and local tests require no user wallet. Start in the repository root on a fresh checkout.

```sh
npm ci
cp .env.example .env.local
npm run check
npm run dev
```

The default is Demo. Vite reads `.env.local` in the repository root for both development and production builds. Preserve any existing local settings when updating. Use **Reset demo** to restore the sample wallet and positions. Follow [release management](ANEMONE_GITHUB_CHANGE_PLAN.md) to create the offline bundle.

## Testnet rehearsal

The following procedure is for an authorized publisher after review. Publication and signing create transactions. This Alpha includes no verified public package ID.

1. Freeze the reviewed source commit and use a clean checkout. Verify `sui --version`, run the checks and run `npm run smoke:read` to query Testnet without a wallet.
2. Select and independently confirm the publisher's Testnet environment, active address and gas balance. Use `sui client switch --env testnet`, `sui client active-env` and `sui client active-address`.
3. Save the Core publication output in a fresh directory.

```sh
WORK=$(mktemp -d)
sui client publish anemone_savings --gas-budget 200000000 --json > "$WORK/core.json"
```

4. Check successful effects, modules, package and UpgradeCap. Prepare a local record with the read-only verification tool.

```sh
npm run deployment -- --input "$WORK/core.json" \
  --out deployments/testnet.local.json --commit YOUR_40_CHAR_SOURCE_COMMIT
```

5. Verify the Core publication in `anemone_savings/Published.toml`, match bytecode to the reviewed source and confirm dependency linkage. Review upgrade rights and the current cap owner. The record tool alone cannot establish that the reviewed source produced the deployed bytecode.
   Before enabling deposits, independently verify Pool ownership, the publisher as fee recipient and the exact code. A separate, explicitly authorized `position::seal` transaction consumes the matching UpgradeCap permanently. Verify cap deletion and the sealed field, record the digest, and refuse a different package or treasury. Never seal a public deployment as part of local testing.

6. In the repository root `.env.local`, set `VITE_APP_MODE=testnet`, `VITE_PACKAGE_ID` to the verified Core address (a `0x` prefix and 64 hexadecimal digits), `VITE_POOL_ID` to that publication’s Pool ID and `VITE_GRPC_URL=https://fullnode.testnet.sui.io:443`. Restart or rebuild. Check the visible network and the exact package before signing. Vite client configuration is public. Keep keys out of it.
7. With Testnet funds, open independent 1 SUI positions for one epoch. Record owner, stake, activation and unlock. Verify Strict rejection, Flexible pending cancellation and active early exit on separate deposits and wait for actual epoch boundaries. Exercise Core redemption through the portfolio, the Recovery tab by Position ID and the [standalone CLI](RECOVERY.md) with separate positions.
8. Verify the payout to the owner, balance changes after gas, object consumption and rejection of repeat use, wrong accounts and wrong networks. Record evidence in the [deployment manifest](../deployments/README.md). Provide a verified copy of the CLI and the Core package ID before inviting external testers.

## Serving the web application

```sh
npm ci
npm run build
npm run preview
```

Serve `dist/` over HTTPS. Check the visible network and configured Core ID after each build. The optional container uses port 8080.

```sh
docker build -t anemone-web --build-arg VITE_APP_MODE=demo .
docker run --rm -p 8080:8080 anemone-web
```

For the Testnet container, set `VITE_APP_MODE=testnet` and pass the Core ID, pool ID and RPC URL as additional build arguments. Cache hashed assets, revalidate HTML and restrict scripts and RPC destinations with the supplied nginx policy. The installed wallet extension uses Wallet Standard. The offline HTML is for local use only and always runs in Demo mode.

## Upgrade rights and Mainnet

Record publication and custody of the Core UpgradeCap. The absence of an AdminCap says nothing about package upgrades. After review, independent audit and Testnet rehearsal, consider a separate authorized decision on `package::make_immutable`. That action is irreversible. Verify cap consumption and retain the transaction digest. If retaining upgrade rights, document and verify multisignature controls, delays and the public change process.

Mainnet requires a separate network change and all [delivery gates](DELIVERY.md). Neither CI nor the release bundle performs these actions.

## Incident response

- Track commit, artifact checksums, environment, package ID, linkage and upgrade rights. Monitor the epoch, RPC health and transaction failures.
- If reads fail, disable actions relying on stale state. Resolve transaction status by digest and wallet history before retrying.
- For a compromised website, stop new deposits there, restore a trusted build and provide a verified Core ID and direct redemption instructions. A frontend rollback leaves chain history unchanged.
- For a Core defect, preserve evidence and handle details privately. Both the website and CLI depend on the same contract. Immutable code cannot be patched in place. Migration requires the owner's authorization.
