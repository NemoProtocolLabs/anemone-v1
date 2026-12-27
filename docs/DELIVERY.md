# Anemone v1.0.0-alpha.6 verification

Each successful opening pays the treasury a separate, non-refundable creation fee of 0.05% for Strict CD or 0.1% for Flexible CD. The full principal is staked. Check the 1 SUI minimum, fractional MIST rounding, insufficient balance, stale review, a wrong-mode payment and the three revenue counters. Earlier test evidence applies only to its original version.

This preview covers the savings cycle on desktop and mobile, native SUI staking in Core, SDK reads and transactions, a website-independent unsigned redemption tool. The release tag identifies source. Public deployment requires separate verification. See the [release notes](../RELEASE.md) for the offline walkthrough.

## Alpha.6 creation fee checks

The temporary network processed three 1 SUI openings. A Flexible cancellation left 1,000,000 MIST of creation revenue in the counter. A Strict opening and another Flexible opening raised it to 2,500,000 MIST. The counter stayed at that total after early exit and mature redemption. The separate treasury Move test checks both modes with a different publisher and depositor, including rounding on 1,000,000,001 MIST. The original stake amount was preserved.

## Verification scope

| Command                      | What it checks                                                                                                                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm test`                   | Integer MIST, epoch boundaries, object validation, transaction construction and shared release version                                                                                                       |
| `npm run build`              | Strict TypeScript and the web production build                                                                                                                                                               |
| `npm run contracts:build`    | Compilation of the Core Move package                                                                                                                                                                         |
| `npm run contracts:test`     | Native staking pool behavior, authorization, terms and settlement in Core                                                                                                                                    |
| `npm run contracts:negative` | External Position transfer fails compilation for the expected missing ability                                                                                                                                |
| `npm run dependencies:check` | The Core lockfile pins the intended Sui framework revision                                                                                                                                                   |
| `npm run test:e2e`           | Desktop and mobile Demo flows plus simulated wallet responses, account changes and transaction review                                                                                                        |
| `npm run verify:demo`        | Offline file opens, saves, reloads, activates and redeems with no HTTP requests                                                                                                                              |
| `npm run test:localnet`      | Core publication, rejection of a stale reviewed epoch, fresh 1 SUI deposit, object discovery, early SDK rejection, epoch transition, owner payout reconciled with gas and event, consumption of both objects |

The local chain uses a temporary key, test faucet and short epochs. Its payout is synthetic and provides no estimate of real returns. Browser wallet cases use fixtures. See the [desktop](screenshots/desktop.png) and [mobile](screenshots/mobile.png) previews.

## Tide acceptance

Exercise both home cards and reset consent when switching. Test pre-activation cancellation, rejection of Strict early access, stale exit epochs, weighted distribution, fee snapshots and old layout reads. On the temporary network, check that opening fails before sealing. Consume only the temporary package capability and verify a positive exit split and mature fee. No public network deployment is implied.

## Alpha.4 regression coverage

Desktop and mobile scenarios in `tests/e2e/continuity.spec.ts` cover the eight issues from the Alpha.3 review.

| Case                | Expected outcome                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Epoch units         | Reject seconds and microseconds at 1, 365 and 1,460 epochs even with a recent checkpoint.                                            |
| Cross-tab reviews   | A completed request invalidates earlier simulations and long-term consent, including when a storage event is missed.                 |
| Wallet handoff      | Refresh after simulation. Stop on insufficient balance or changed terms and flag changes during an open prompt.                      |
| Local cleanup       | Display success or failure and the digest even if local deletion fails. Retry cleanup without a second node query or wallet request. |
| Unknown outcome     | Require explicit review of matching new IDs. Recheck for additional matches without counting older or unrelated positions.           |
| Stale clock         | Withhold estimates on cards and in Recovery until a valid refresh.                                                                   |
| External redemption | Discard a lookup no longer listed for the connected owner.                                                                           |
| Demo cancellation   | Revoking consent while waiting for a write lock leaves the sample balance and positions unchanged.                                   |

Receipt tests cover exact amounts, ambiguous or invalid events, Testnet and simulated downloads and a comparison with a real Core opening event on the temporary chain.

## Acceptance checks for this release

- In the desktop and mobile fixtures, revoke the second confirmation during build and simulation. Verify that late results cannot open the wallet. Reject old or missing checkpoint data for a new deposit while keeping mature redemption available.
- Keep a wallet prompt open past 90 seconds and try a second tab. Validate the storage failure paths before and after wallet handoff. Confirm that retry requires a successful portfolio refresh. Exercise first-sync failure and later stale balances separately.
- Test recovery through the CLI entry point with mocked responses. Reject inconsistent object IDs, and check that simulation failures and existing output paths never produce a replacement file. Public CLI signing requires a separate Testnet rehearsal.
- Compare two Demo tabs after a deposit and reset. Check the Locked filter after a jump to maturity and copy a full ID when clipboard access is disabled.

- Compare terms of 0, 1, 364, 365, 1,460 and 1,461 epochs. Check that the app blocks an invalid maturity estimate and requires the extra confirmation at 365 epochs and above. Verify the 1–1,460 range in Core independently.
- Confirm that a validator or commission change invalidates the reviewed terms. A stalled simulation must never trigger a late wallet request after cancellation or timeout. Resolve uncertain wallet submissions before allowing a retry.
- Check the pending, locked and ready states. Verify exact amounts and browser storage warnings. Confirm that the Recovery tab and standalone CLI use the same direct redemption function as the portfolio.
- Verify that a repository-root `.env.local` selects the expected environment for development and build. The offline package must always use the Demo.

## Remaining release gates

- Review the frozen source, GitHub Actions results and dependencies. Verify the optional container build separately.
- Publish and verify Core on Testnet. Check bytecode, linkage, package ID, successful transaction digest and UpgradeCap custody.
- Rehearse with a Testnet wallet across real epochs. Use separate positions for the web app and the standalone CLI and reconcile each settlement.
- Complete an independent audit and remediation review. Verify upgrade policy and any governance controls.
- Review network support, domain, HTTPS, RPC capacity, static deployment and incident response separately before production.

This Alpha has no Mainnet support, audit assurance, verified public package ID or token incentive.

## Local evidence for Tide

The temporary network verified rejection of an unsealed package, consumption of its matching upgrade capability and rejection of an outdated deposit. An immediate Flexible cancellation succeeded. A separate active Flexible exit returned principal, produced a positive forfeiture and routed its configured share to the publisher. The onchain pool balance, unallocated amount and cumulative revenue counters matched the settlement events. Strict redemption consumed both original objects and returned the net amount after fees. These checks used local test funds and accelerated epochs.

The offline bundle ran without HTTP requests. Verification covers both product entry points, receipts, sample cancellation, an active early exit, mature redemption, bonus redistribution and original-rate retention. The browser layout check visits all five application views at 320, 390, 768, 820, 960, 1024, 1060, 1280 and 1440 pixels. See [the phone home screen](screenshots/mobile-home.png) and [the reward breakdown](screenshots/rewards.png).
