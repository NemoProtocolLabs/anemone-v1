# Security and review

Each successful opening pays the treasury a separate, non-refundable creation fee of 0.05% for Strict CD or 0.1% for Flexible CD. The full principal is staked. Review principal, creation fee and total before gas separately. A failed opening may still cost gas.

Anemone is an unaudited Alpha. Strict prevents early withdrawal even if the owner needs liquidity. Code defects, key loss, validator or protocol changes, RPC errors and outages can delay or prevent access. Principal and rewards are not guaranteed.

## Areas for review

- Review `anemone_savings/sources/position.move` for owner authorization, object abilities, child stake ID, UID lifecycle, actual activation epoch, term bounds, u64 arithmetic, native staking calls and payout.
- Check `sdk/`, `web/src/` and `scripts/recover.ts` for exact MIST amounts, BCS field order, pagination, network identity, current object references, wallet account changes, simulation and confirmation.
- Compare the reviewed source with published bytecode, dependency linkage and UpgradeCap custody. Verify the served web build, Core ID, domain and RPC configuration.

Position has `key` without `store`. The transfer compilation test covers an external `public_transfer` call. It provides limited evidence about that specific path. Review the complete contract separately.

## Ownership and access

Each position holds one native stake and belongs to its creator. This limits operator custody. Core has no shared treasury of user deposits, operator withdrawal or global pause. Verify package provenance and that position::seal consumed the original cap. A 64-slot reward registry can fill, blocking new qualifying deposits. Shared-object congestion and defects can delay settlement. The publishing address receives fee revenue. No operator can sweep the pool. An immutable package could retain a defect permanently.

A public Position ID grants no withdrawal authority. The app and [standalone CLI](docs/RECOVERY.md) call the same `position::redeem` function. Core checks that the owner is signing, the position has matured and the recorded child stake matches. It withdraws the native stake and pays the recorded owner atomically. The CLI works without the site but still requires the owner's signing key, a working node, gas and a functioning Core package.

## Preventing accidental commitments

Core enforces a term of 1 to 1,460 complete active epochs. At 24 hours per epoch, the maximum is about four years after activation. Calendar time can vary. The app requires a separate confirmation at 365 epochs or more and blocks a deposit without a usable maturity estimate. Direct contract callers should provide equivalent review safeguards.

Before signing, check the exact amount, network, validator, commission, owner, lock term and target package. A deposit is valid only in the reviewed epoch. The app checks the checkpoint clock and monitors wallet requests across same-origin tabs. Browser storage and locks do not coordinate separate profiles or devices. Never approve a second request while the first is open. A timeout can leave the outcome unknown. Check wallet history, the current positions and any available digest before deciding whether to submit again.

## Reporting and response

Contact the repository maintainers privately with the affected version, environment, relevant V1 rule, impact and a minimal reproduction. Keep sensitive details out of public issues. Never send keys, seed phrases or wallet files. No dedicated security mailbox has been designated.

For a compromised interface, disable new deposits on that interface, restore a verified build and provide [direct redemption instructions](docs/RECOVERY.md). For contract issues, preserve the evidence and follow the [runbook](docs/RUNBOOK.md).
