# Anemone Core · v1.0.0-alpha.6

Choose **Strict** to lock a deposit from confirmation through maturity. There is no cancellation or emergency override. Choose **Flexible** to cancel before activation or withdraw the whole position early and forfeit rewards. Each deposit creates its own wallet-owned position backed by one native stake.

Each successful opening pays the treasury a separate, non-refundable creation fee of 0.05% for Strict CD or 0.1% for Flexible CD. The full principal is staked. Gas is separate. Short-term earnings may fall below the creation fee.

New positions pay a fixed 10% of positive earnings including vested bonuses at redemption. On early exit 20% of forfeited staking rewards goes to the publisher treasury and 80% to eligible savers. Pending bonuses return in full to the reward pool. Rates cannot be changed after deposit.

The new package creates a shared reward pool. Deposits remain disabled until the original UpgradeCap is consumed by position::seal. The original CLI remains a maturity-only tool. See [recovery](../docs/RECOVERY.md).

From the repository root with Sui CLI 1.78.1, run

```sh
sui move build --path anemone_savings
sui move test --path anemone_savings
```

See the [architecture](../docs/ARCHITECTURE.md) for interfaces, abort codes and ownership. A new version requires a fresh deployment. This Alpha has no production deployment or independent audit.
