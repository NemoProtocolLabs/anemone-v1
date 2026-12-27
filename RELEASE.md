# Anemone · Tide · v1.0.0-alpha.6

**27 December 2026 · Offline Demo**

Choose Strict or Flexible on the home page. Each button opens the matching deposit form. A new deposit creates an independent position. The savings receipt records its mode, pool and fixed rates. Keep the receipt private.

## Try both products

Each successful opening pays the treasury a separate, non-refundable creation fee of 0.05% for Strict CD or 0.1% for Flexible CD. The full principal is staked.

1. Open `Anemone-Demo.html`. The two examples include an older 0% yield fee position and a prior Strict position. The starting wallet has 2,500 sample SUI. This release has separate browser storage and leaves earlier demos alone.
2. Select **Choose Flexible**, enter 100 SUI and leave the term at 30 epochs. Acknowledge the terms, review and confirm. **Cancel deposit** returns the principal before activation. The initial debit is 100.1 SUI. Cancellation returns 100 SUI.
3. Create another 100 SUI Flexible position. Advance two epochs and choose **Withdraw early**. Of the 0.01 SUI earned, 0.008 goes to savers and 0.002 to the treasury. You get 100 SUI. Confirm and open **Rewards** to inspect all three revenue sources and simulate a further exit.
4. Choose **Strict** with 10 SUI for one active epoch. Confirm and download the receipt. Even before activation, there is no cancellation. Skip to maturity and redeem. The illustrative payout is 10.0009 SUI after a 0.0001 SUI yield fee. Opening cost 10.005 SUI, so the wallet loses 0.0041 SUI overall.
5. Try 365 epochs to see extra consent and 1,461 to test the upper limit. Use **Reset demo** to restart.

## Settlement and compatibility

New positions pay 10% of positive earnings including vested bonuses on redemption. Early exit sends 20% of forfeited staking rewards to the treasury and 80% to the pool. Recycled pending bonuses go entirely to savers. Each position keeps its original terms. No top-ups, transfers, partial exits or administrator override.

Terms of 30 epochs or more can earn a bonus. The Alpha accepts at most 64 such pending or active positions per pool. This limits distribution work and can block new qualifying deposits. Matured credits remain claimable.

This is a new Core package layout. Original packages keep their own positions. For a prior position use its original package ID and matching recovery tooling. The Alpha.5 SDK also recognizes the 160-byte legacy layout. No existing public deployment is upgraded.

## Scope

The Demo rate of 0.01% per completed epoch is arbitrary. No wallet or network is needed. The Testnet candidate requires verified package and pool IDs, immutable publication and a separate wallet rehearsal. No public deployment or independent audit is claimed. Mainnet is disabled. Neither principal nor rewards are guaranteed. Verify this folder with `shasum -a 256 -c SHA256SUMS`.
