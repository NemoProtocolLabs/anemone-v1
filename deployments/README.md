# Deployment records

Alpha.6 requires a new package and Pool. Keep the Alpha.5 deployment for existing positions. Never pair its IDs with the Alpha.6 opening transaction. Before enabling deposits, reconcile the creation fee coin and treasury counter for both modes. Each successful opening pays the treasury a separate, non-refundable creation fee of 0.05% for Strict CD or 0.1% for Flexible CD. The full principal is staked.

This Alpha declares no verified public Core address. Local rehearsal records use `*.local.json` and stay outside Git. After verification, submit a reviewed record named `testnet-YYYY-MM-DD.json`.

Record the network and genesis digest, release tag and source commit, Sui CLI and dependency revisions, Core package ID, successful publication digest, bytecode and linkage verification, UpgradeCap ID, owner and effective policy, rehearsal transactions and audit status. Include the same verified Core ID in the web build and the website-independent redemption instructions. Mark missing evidence as unverified. A source tag cannot establish a deployment.

## Tide publication record

The Alpha.5 publication record captures the original shared Pool ID and the publisher address that receives fees. Review the bytecode, original package ID, Pool and treasury before any separate sealing decision. Record the seal transaction digest, verify deletion of the matching UpgradeCap and read back the sealed flag. The publication record alone does not establish immutability. Keep original IDs and receipts available to earlier depositors. A new fee schedule requires a new deployment.
