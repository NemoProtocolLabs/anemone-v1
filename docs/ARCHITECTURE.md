# Architecture and interfaces

## One deposit, one owned object

The sender owns a `position::Position`. It has `key` without `store`. Core keeps its mutable UID private and transfers the Position to the sender internally. The native `StakedSui` is sent to the Position's object address. It remains a distinct child object. Core exposes no way to sweep unrelated assets sent there by mistake.

The Position BCS order is `id`, `owner`, `validator`, `staked_sui_id`, `principal_mist`, `activation_epoch`, `term_epochs`, `unlock_epoch`, `pool_id`, `flexible`, `yield_bps`, `exit_bps`, `creation_fee_mist` (u64). Legacy objects end at unlock epoch. New objects and opening events are 217 bytes. Alpha.5 uses 209 bytes. Legacy layouts use 160 bytes. Receiving the stake requires the Position UID and a current `Receiving<StakedSui>` reference. Knowing an ID confers no authority.

## Public transaction paths

| Target             | Explicit inputs                                                                                                                        | Effect                                                                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `position::open`   | System state (0x5), SUI coin, validator, term, reviewed epoch, Pool, flexible, yield bps, exit bps, creation_payment (Coin&lt;SUI&gt;) | Require the reviewed epoch to equal the execution epoch. Create one native stake, record its activation and transfer the Position to the sender. |
| `position::redeem` | System state, Position, Receiving reference, Pool                                                                                      | Verify owner, maturity and stake ID. Consume the Position and native stake and pay the recorded owner in one transaction.                        |

The network supplies `TxContext`. Its epoch determines maturity. Core requires a term of 1 to 1,460 active epochs. It adds that term to the stake's recorded activation epoch with an overflow check. At 24 hours per epoch, the maximum duration is about four years plus the activation wait. No wall clock controls eligibility.

The fresh package creates one shared Pool. Before any deposit, `position::seal(pool, cap)` checks the package ID and consumes that package's UpgradeCap. The publisher is the fixed treasury. There are no setters or privileged withdrawals. A future version needs its own publication and cannot edit these positions.

The owner may call `position::exit(system, position, receiving, pool, reviewed_epoch)` only on an unmatured Flexible position. Pending cancellation and active exit require exact epoch equality. A full exit pays at most the principal from the actual native withdrawal. The normal mature path combines native settlement and vested credit, then deducts the position's yield fee on positive earnings only. The settlement event appends early flag, forfeiture, bonus, yield fee and exit share in that order.

The shared object reports cumulative creation fees, exit revenue and yield fees in separate u128 counters. The SDK checks the pool type, shared ownership and ID before showing Testnet balances. The pool balance equals unallocated carry plus active and vested credits. Each change synchronizes carry before pruning. Matured nonzero credits move to dynamic fields keyed by Position ID. The active vector holds at most 64 entries. Each exit scans that bounded set. Products of weights and MIST use u256. The oldest eligible epoch receives carry when no transactions happened between epochs. See [the product rules](../SPEC.md) for rounding and eligibility.

The native withdrawal amount comes directly from Sui System. There is no public call to release a stake to another contract for settlement. The app's portfolio, the Recovery tab and the [unsigned CLI](RECOVERY.md) all target `position::redeem`. The CLI removes the website dependency and retains every Core check.

The `position` module aborts with 0 for an invalid term, 1 for an insufficient amount, 2 for an owner mismatch, 3 before maturity, 4 for a different stake ID, 5 for epoch overflow, 6 for an expired or future review, 7 for pool mismatch, 8 for capacity, 9 for rates and 10 for an unsealed package or wrong capability. The added `reviewed_epoch` argument changes the deposit interface. Use the matching SDK and Core package. Sui System has its own aborts. Preserve the digest and the original error.

## Web and SDK

The React app uses dApp Kit and gRPC. The SDK checks the genesis identifier, reads epoch and validators through LedgerService, fetches the wallet balance, paginates owned objects and decodes BCS. For Testnet it checks `4c78adac` against the short identifier or the first four bytes of the decoded genesis digest.

The builder splits integer MIST from the gas coin for a deposit. The app requires a valid maturity estimate and a separate confirmation from 365 epochs onward. The review binds the selection to the validator, current commission, next-epoch commission when available, epoch and account. The app repeats the balance, epoch and validator checks after simulation. Commission can change during an open wallet prompt or after execution. If a refresh detects a change after handoff, the app warns the saver to reject the prompt. Core binds the reviewed epoch and both protocol rates. Validator commissions remain variable. Clearing long-term consent cancels pending checks up to wallet handoff. A prompt already open must be rejected in the wallet. A material change requires a fresh review. For redemption, the app refreshes the Position and its child reference before simulation.

Testnet compares the latest executed checkpoint from service info against the reported epoch and the device clock. Alpha supports a nominal epoch duration of exactly 86,400,000 milliseconds. A different duration hides calendar estimates and blocks deposits until reviewed. A mismatch, a timestamp outside the epoch window, a clock difference greater than two minutes or a maturity in the past pauses new deposits. The initial estimate and the final handoff use the same checks. Time estimates never authorize or prevent an onchain redemption. The app distinguishes missing portfolio data from a confirmed empty account and dates the last successful read when a refresh fails.

The UI scopes wallet tracking to the network, package and address. A Web Lock covers one active deposit request or one redemption per Position within the same browser origin and profile. A separate short lock serializes changes to the persisted list. Each review captures a revision scoped to the network, package and address. The short lock compares and advances it before recording a deposit. Other tabs dismiss outdated drafts. The revision survives removal of a completed intent, so missed storage events cannot revive an earlier review. Before opening the wallet the app writes and verifies the intent. If this fails it stops. The 90-second interface timeout leaves the live lock in place until the wallet responds or the document closes. It cannot cancel an external wallet prompt.

A returned digest stays pending until the node confirms an outcome. If updating the marker fails after submission, the app tries IndexedDB for the digest. If that also fails, copy the digest before closing the tab. Check wallet activity and positions before acknowledging an unknown outcome. A fresh portfolio read is required to resume. For an uncertain deposit the app compares the new positions with the validator, term, amount in MIST and matching IDs recorded before wallet handoff. Legacy attempts with fewer fields may show more candidates. The saver must verify newly listed matches, including any found on a second refresh. Final outcomes stay in memory while failed local cleanup retries separately. A reload verifies the digest again. Browser storage cannot coordinate separate profiles, devices or cleared site data. Acknowledgment records a user decision and cannot establish the chain outcome.

The Demo keeps a separate simulated clock and local portfolio. Tabs observe storage changes and compare snapshots before writing. Live reads never fall back to sample balances. The application has no signing backend, database or operator wallet.

## Savings receipts

The confirmation view decodes a single Core `PositionOpened` event from the confirmed transaction and compares its owner, amount, term and available validator with the request. Event fields follow Move declaration order, which differs from the Position object. An absent, inconsistent or ambiguous event yields no event receipt. The position card can export an object record after indexing. The JSON separates the verified opening digest from the last transaction reported for the object. Neither a saved file nor a list refresh authorizes a withdrawal.

## Dependencies

Use Sui CLI 1.78.1. The Core Move lockfile pins framework revision `6f6f095c246733e7b155abebb63a4e64d64e17b9`. Verify deployed linkage separately. See [Sui release](https://github.com/MystenLabs/sui/releases/tag/mainnet-v1.78.1), [native staking](https://docs.sui.io/references/framework/sui_sui_system/sui_system), [transfer to object](https://docs.sui.io/develop/objects/transfers/transfer-to-object), [dApp Kit](https://sdk.mystenlabs.com/dapp-kit) and [gRPC](https://sdk.mystenlabs.com/sui/clients/grpc).

## Creation payment

Each successful opening pays the treasury a separate, non-refundable creation fee of 0.05% for Strict CD or 0.1% for Flexible CD. The full principal is staked. The SDK splits two coins from gas. Core checks the second against the recorded stake using u128 multiplication and whole-MIST floor division. A mismatch aborts with E_CREATION_FEE (11). The Pool appends a u128 creation_revenue after active. The counter records historical transfers, not available pool liquidity. Pre-Alpha.6 receipts omit terms.creationFeeMist. Use each original package for withdrawals.
