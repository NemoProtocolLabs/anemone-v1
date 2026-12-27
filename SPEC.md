# Anemone savings · v1.0.0-alpha.6

Choose **Strict** to lock a deposit from confirmation through maturity. There is no cancellation or emergency override. Choose **Flexible** to cancel before activation or withdraw the whole position early and forfeit rewards. Each deposit creates its own wallet-owned position backed by one native stake.

Each successful opening pays the treasury a separate, non-refundable creation fee of 0.05% for Strict CD or 0.1% for Flexible CD. The full principal is staked. Gas is separate. Short-term earnings may fall below the creation fee.

New positions pay a fixed 10% of positive earnings including vested bonuses at redemption. On early exit 20% of forfeited staking rewards goes to the publisher treasury and 80% to eligible savers. Pending bonuses return in full to the reward pool. Rates cannot be changed after deposit.

## Acceptance criteria

| ID    | Rule                                                                         | Verification                                                                                                                  |
| ----- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| V1-01 | Every deposit uses native SUI staking.                                       | `open` calls `request_add_stake_non_entry`. No receipt token is minted.                                                       |
| V1-02 | The signer owns one Position per native stake.                               | Core sends the stake to the Position UID address and the Position to the sender.                                              |
| V1-03 | No transfer, split, sale or collateral function.                             | Position has `key` only. Core exposes no mutable UID. The external transfer fixture must fail compilation.                    |
| V1-04 | A term is 1 to 1,460 complete active epochs, inclusive.                      | Test 0, 1, 1,460 and 1,461. Core reads the actual activation epoch and checks u64 overflow before adding the term.            |
| V1-05 | Redemption requires `current_epoch >= unlock_epoch`.                         | Test rejection before activation and just before maturity, then success at the boundary.                                      |
| V1-06 | The owner signs and receives the actual settlement.                          | `position::redeem` checks the sender and pays the recorded owner. The caller cannot supply another recipient.                 |
| V1-07 | One transaction consumes the Position and its recorded stake.                | Core checks the Receiving ID and withdraws through Sui System. Failure rolls back the operation. Network gas may still apply. |
| V1-08 | No shared principal, AdminCap, sweep or redemption pause.                    | Review the public Core interface and trace the native payout to the owner.                                                    |
| V1-09 | A mature Position can be redeemed without the website.                       | Run the standalone unsigned CLI and verify the same Core target, owner and stake as in the web app.                           |
| V1-10 | No fixed APY or promise of principal.                                        | Compare the settlement event with the owner's balance change and gas. Bonus eligibility starts at 30 epochs.                  |
| V1-11 | Record and verify upgrade policy before production.                          | Publishing creates a separate UpgradeCap. No immutability claim is made.                                                      |
| V1-12 | Neither the interface nor an indexer grants authority.                       | Read current objects and epoch, simulate and check execution results.                                                         |
| V1-13 | The app requires an additional confirmation for terms of 365 epochs or more. | Compare 364, 365 and 1,460 epochs. An unavailable or invalid date estimate blocks submission for any term.                    |
| V1-14 | Signing must reflect the terms the user reviewed.                            | Invalidate review if material details change. Require a wallet history check before retrying an uncertain submission.         |
| V1-15 | Each successful opening pays the treasury once.                              | Reject a missing or incorrect payment. Check principal, event, counter and cancellation.                                      |

## Tide economics

For principal P in MIST, the wallet supplies P and a separate coin of exactly floor(P × bps / 10,000) in the same transaction. Strict CD uses 5 bps and Flexible CD uses 10 bps for every term. At the 1 SUI minimum these are 500,000 and 1,000,000 MIST. The treasury receives this coin directly, outside the Bonus Pool. Abort rolls back all transfers except gas. Cancellation, early exit and redemption never reverse or repeat this charge. The fee does not affect weight or the yield fee base.

Only positions with terms of at least 30 epochs enter the 64-slot registry. Reserve the slot at opening, release on early exit or at maturity. Multiply principal by complete elapsed active epochs and then by 12 for Strict or 10 for Flexible. Pending, zero-elapsed and matured positions have zero weight. Remove the exiting position before allocation. Include eligible positions of the same wallet. Allocate in integer MIST, assigning residuals to the largest weight and breaking ties by smallest ID. Carry unallocated funds to the first eligible epoch. Vest bonuses at maturity and continue native staking until redemption.

For an early exit, charge no yield fee. The treasury receives the floor of 20% of the positive native surplus. Pool the rest and all unvested bonus. For mature redemption compute the fee as the floor of 10% of the positive net surplus after adding vested bonus to native payout and subtracting principal. A loss never creates a yield fee or a protocol obligation to cover a shortfall. No rate changes on open positions.

## Deposit review and retry rules

- The contract requires the execution epoch to match the reviewed epoch. If it changes, review the updated terms before submitting again. A failed execution may consume gas.
- For Testnet deposits, check the latest checkpoint against the current epoch, its time window and a two-minute device-clock tolerance. An invalid or expired maturity must block the deposit. Redemption depends on the recorded epoch, independent of any date estimate.
- Changes to current or scheduled commission invalidate the review. Clearing the second confirmation during transaction checks cancels the pending request before wallet handoff.
- Require a persistent wallet request record and coordinate active requests across tabs. A timeout alone cannot release a live request. Require a wallet history check and a successful refresh before clearing an uncertain outcome. Preserve known transaction IDs for confirmation.
- Show a zero portfolio only after a successful read. Verify the requested Position ID against both the RPC response and its decoded contents for independent recovery.

- Accept a reported epoch duration of exactly 86,400,000 milliseconds. Use it for both the calendar estimate and the long-term warning. If time cannot be verified, omit dates throughout the app and leave epoch-based redemption available.
- Recheck the balance and both commission fields after simulation. Reject stale reviews under the shared browser lock even if an earlier intent was already cleared. A wallet request in progress requires manual rejection if its details change.
- Compare an uncertain deposit against new positions by validator, principal and term. Require acknowledgment of candidate IDs. Keep transaction results separate from local cleanup and never repeat a submission automatically.
- Allow receipt downloads for existing positions. The receipt carries public identifiers and epoch values only, with no signing authority. Check the current chain state again before redemption.

## Amounts and time

The contract minimum is 1 SUI, equal to 1,000,000,000 MIST. Use integer MIST throughout and allow up to nine fractional digits. Keep SUI available for gas.

The contract sets `unlock_epoch = activation_epoch + term_epochs`. The maximum term is **1,460 active epochs**. At 24 hours per epoch, this is about four years. The wait before activation is additional. Actual elapsed time depends on network epochs. The app's calendar estimate and long-term confirmation protect the user during review. Core enforces the numeric bounds and the recorded unlock epoch independently.

| State              | Condition                                                  | Action                                       |
| ------------------ | ---------------------------------------------------------- | -------------------------------------------- |
| Pending activation | Current epoch precedes activation                          | Only Flexible may cancel.                    |
| Locked             | Activation has begun and the unlock epoch is in the future | Only Flexible may exit with full forfeiture. |
| Ready to redeem    | The unlock epoch has begun                                 | The owner can sign for settlement.           |
| Redeemed           | The transaction succeeded and consumed the Position        | Check the digest and actual balance change.  |

For a deposit made at epoch 920 with activation at 921 and a one-epoch term, epoch 922 is the first eligible epoch. Reaching it does not automatically withdraw or renew the position. The lock state alone cannot establish whether the underlying validator is earning rewards. Advancing epochs in the Demo changes only sample data.

## Withdrawal and scope

The web app and standalone CLI both target `position::redeem` in the verified Core package. The CLI constructs and simulates unsigned bytes. It cannot replace lost keys, shorten a lock or bypass an unavailable Core function. Keep a verified copy of the tooling and the package and Position IDs available separately from the website.

The Alpha includes the local savings Demo, Testnet integration code, Core, the SDK, unsigned redemption tooling and tests. Transferable certificates, token incentives, a secondary market, delegated signing, return forecasts and Mainnet are outside this release.
