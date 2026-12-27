# Anemone Web

Each successful opening pays the treasury a separate, non-refundable creation fee of 0.05% for Strict CD or 0.1% for Flexible CD. The full principal is staked. Review principal, creation fee and total before gas separately. A failed opening may still cost gas.

An English React, TypeScript and Vite application for setting SUI aside for a chosen term. Run `npm ci && npm run dev` from the repository root. Demo is the default. Vite reads `.env.local` from the repository root. After Core has a verified Testnet deployment, set `VITE_APP_MODE=testnet` with verified `VITE_PACKAGE_ID` and `VITE_POOL_ID` there, then restart or rebuild.

The Strict and Flexible home cards select a separate deposit form mode. The Rewards tab reports sample revenue and bonus activity in Demo. Testnet reads aggregate balances and all three revenue counters from the shared pool. Live settlement amounts are recorded in events. Choose 1 to 1,460 complete active epochs, approximately four years at the upper limit if epochs last 24 hours. The activation wait is additional. The form requires an estimated maturity date and a separate confirmation for terms of 365 epochs or more. Clearing the extra confirmation cancels pending checks. Reject any open request in your wallet. Core requires the reviewed epoch at execution. The browser clock cannot unlock a position.

The live web flow requires a secure browser context, Web Locks and writable local storage. Coordinate wallet requests within one browser profile and origin. Each transaction is tracked under its network, package and address. Review current and scheduled commission when available. Resolve unknown outcomes before retrying, even when using another browser. The independent CLI remains available for redemption without the website.

The portfolio shows pending activation, locked positions and amounts ready to redeem. The Recovery tab looks up a Position by ID and uses the same Core withdrawal function as the portfolio. A standalone [CLI](../docs/RECOVERY.md) can prepare unsigned bytes without the site. Core requires the owner to sign at or after maturity.

See the [project README](../README.md), [design guidelines](../docs/DESIGN.md) and [runbook](../docs/RUNBOOK.md) for configuration and operations.
