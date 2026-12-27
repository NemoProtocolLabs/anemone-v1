# Anemone by Nemo

**v1.0.0-alpha.6 · SUI savings preview**

Choose **Strict** to lock a deposit from confirmation through maturity. There is no cancellation or emergency override. Choose **Flexible** to cancel before activation or withdraw the whole position early and forfeit rewards. Each deposit creates its own wallet-owned position backed by one native stake.

Each successful opening pays the treasury a separate, non-refundable creation fee of 0.05% for Strict CD or 0.1% for Flexible CD. The full principal is staked. Gas is separate. Short-term earnings may fall below the creation fee.

New positions pay a fixed 10% of positive earnings including vested bonuses at redemption. On early exit 20% of forfeited staking rewards goes to the publisher treasury and 80% to eligible savers. Pending bonuses return in full to the reward pool. Rates cannot be changed after deposit.

[Release notes and Demo walkthrough](RELEASE.md) · [Product rules](SPEC.md)

## Choose a term

The Alpha has 64 pending or active slots per pool for terms of at least 30 epochs. Shorter terms do not earn bonuses or use slots. Strict has 1.2× weight and Flexible has 1×. The shared pool holds only reward money. Deposits require the original package upgrade capability to have been consumed.

- Deposit at least 1 SUI. Allow for the creation fee and network gas.
- Choose **1 to 1,460 complete active epochs**. At 24 hours per epoch, the maximum term is about four years. The wait for stake activation comes first. Actual network timing determines the date.
- Review the amount, validator, current and scheduled commission, owner and estimated maturity. The contract rejects a deposit outside the reviewed epoch. Refresh and review again if the epoch changes. Failed transactions can still cost gas. The app requires an additional confirmation for terms of **365 epochs or more** and blocks deposits if it cannot estimate the maturity date.
- At maturity, redeem through the app or use the [standalone command-line tool](docs/RECOVERY.md). Both call the same Core function. There is no automatic withdrawal, guaranteed bonus or token incentive.

| Environment | Availability                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------- |
| Demo        | Sample SUI and a simulated clock. The offline file needs no wallet or network.                    |
| Testnet     | Wallet and contract integration code is included. This release has no verified public package ID. |
| Mainnet     | Disabled. Independent audit and release review remain open.                                       |

![Anemone savings overview in Demo mode](docs/screenshots/desktop.png)

## Run locally

Use Node.js 22.13 or newer and npm. Contract checks also require **Sui CLI 1.78.1**. Run the following in the repository root on a fresh checkout.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Open the local URL printed by Vite. Try a deposit, advance the simulated clock and redeem. Choose **Reset demo** to restore the sample wallet and positions. The Demo saves sample state in the browser when storage is available. It simulates 0.01% per completed active epoch and sends no onchain transactions. The Rewards tab shows bonus allocations, creation fees, exit proceeds and yield fees.

Choose **Download demo receipt** on any position to save a JSON record. On Testnet the corresponding receipt includes the Core address and position identifiers for [independent recovery](docs/RECOVERY.md). Keep a private copy before redemption. It cannot authorize a withdrawal.

To build the offline preview, run `npm run package:demo`. Open `output/release/v1.0.0-alpha.6/Anemone-Demo.html`.

## Checks

```sh
npm test                    # MIST precision, epochs, transactions and release version
npm run build               # Strict TypeScript and production web assets
npm run contracts:build     # Compile the Core Move package
npm run contracts:test      # Exercise Core using native staking pools
npm run contracts:negative  # Check that external Position transfer fails to compile
npm run dependencies:check  # Verify the locked Sui framework revision
npm run format:check        # Check source formatting
npx playwright install chromium
npm run test:e2e            # Desktop and mobile workflows
npm run package:demo        # Package offline HTML, license, release notes and checksums
npm run verify:demo         # Run a savings cycle from the offline file
npm run test:localnet       # Exercise Core on a disposable local Sui chain
npm run smoke:read          # Check Testnet connectivity without signing
```

If Google Chrome is installed, use `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e` instead of downloading Chromium. `npm run check` runs source, build and contract checks. Browser checks run separately.

## Testnet mode

Follow the [operations runbook](docs/RUNBOOK.md) to publish and verify Core before testing with a wallet. In the **repository root** `.env.local`, set `VITE_APP_MODE=testnet`, the verified `VITE_PACKAGE_ID` and `VITE_POOL_ID`. Restart the dev server or rebuild, then verify the visible network and package before signing. The offline Demo bundle always uses sample data.

The web app uses dApp Kit, Wallet Standard extensions and gRPC. Testnet reads never fall back to sample balances. The owner, maturity and recorded stake are checked in Core. A browser or indexer cannot authorize a withdrawal.

## Repository

| Path               | Purpose                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------ |
| `anemone_savings/` | Core Move package, native stake ownership, term checks, direct redemption and tests              |
| `web/`             | English React and TypeScript interface, Demo and Testnet modes                                   |
| `sdk/`             | Integer MIST accounting, BCS decoding, object discovery and transaction construction             |
| `scripts/`         | Unsigned Core redemption tool, local chain checks, deployment records, screenshots and packaging |
| `tests/`           | Unit tests, browser workflows and a negative compilation fixture                                 |
| `.github/`         | Continuous integration and review templates                                                      |
| `deployments/`     | Guidance for recording verified deployments                                                      |
| `docs/`            | Product design, architecture, development, verification and operating procedures                 |

## Project references

- [Product requirements and acceptance mapping](SPEC.md)
- [Architecture and public interfaces](docs/ARCHITECTURE.md)
- [Nemo design guidelines](docs/DESIGN.md)
- [Development and review workflow](CONTRIBUTING.md)
- [Deployment and operations](docs/RUNBOOK.md)
- [Website-independent redemption](docs/RECOVERY.md)
- [Security boundaries and audit scope](SECURITY.md)
- [Verification scope and release gates](docs/DELIVERY.md)

Core exposes no operator withdrawal or redemption pause. This design limits operator custody. It does not guarantee principal or rewards. The publisher's upgrade rights and the deployed code require separate verification.

## License

[MIT License](LICENSE) · Copyright (c) 2026 NemoProtocolLabs
