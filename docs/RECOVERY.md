# Redeem through Core without the website

Alpha.6 receipts record the creation fee in terms.creationFeeMist. Older receipts omit it. Recovery and redemption never charge it again. Always use the original package.

This guide applies to a future verified Testnet deployment. This release has no verified public package ID. Demo positions exist only in the browser.

The standalone command-line tool prepares an unsigned call to `position::redeem`. This is the same Core function used by the portfolio and the Recovery tab. It requires a working Testnet RPC, verified Core address, mature Position ID and the owner's address. The owner needs a wallet or local Sui keystore and enough SUI for gas to sign and submit. Keep private keys out of websites and scripts.

## Save a record while the position is open

Choose **Download savings receipt** on the position or **Save receipt** on a matched Testnet confirmation. Keep the JSON private. It links a wallet address to an amount, validator and term. It contains no secret or signing authority. A simulated receipt has `environment` set to `demo` and cannot be used for recovery.

Use `positionId` for the lookup. Compare `owner` and `corePackageId` against your wallet and a deployment you verified independently. The receipt also records the original stake ID, integer MIST, activation epoch, term and unlock epoch. Tide adds mode, pool ID and fee rates. Use the original package ID. Legacy positions use the original redemption arguments. Tide adds the recorded Pool object. The CLI only prepares mature redemption. `openingTransaction` is available only for a matched opening event. `lastObjectTransaction` is the latest transaction returned for the object. Either may be null.

A receipt can be edited or out of date. Recheck ownership, maturity and object status on Sui. If a complete wallet refresh no longer lists a previously found position, the app removes the old action. Look it up again and check wallet history before assuming a withdrawal succeeded.

## Prepare an unsigned transaction

Use a verified source checkout. The offline Demo archive contains no signing tools. From the repository root, replace each address placeholder below with the complete verified address. Use a fresh private directory for each transaction.

```sh
npm ci
WORK=$(mktemp -d)
npm run recover -- \
  --package 0xCORE_PACKAGE_ID \
  --position 0xPOSITION_ID \
  --owner 0xOWNER_ADDRESS \
  --out "$WORK/anemone-redeem.json"
```

The tool checks Testnet, the Position type, ownership, maturity and the original stake. The requested Position ID, RPC object ID and ID decoded from the object must agree. A mismatch stops the command before transaction construction. It refreshes the Receiving reference and simulates the transaction with gas. The new file records the owner, object IDs, epoch, generation time and unsigned bytes. The tool refuses to overwrite a file. It never signs or broadcasts. Failed simulation or early redemption produces no transaction file.

## Review, sign and submit

Use the owner's own Sui CLI 1.78.1 environment. Confirm the network and inspect the actual transaction bytes, target package, function, objects and gas independently. Use `jq` to read only a file you generated and verified.

```sh
sui client active-env
TX_BYTES=$(jq -r '.transactionBytes' "$WORK/anemone-redeem.json")
OWNER=$(jq -r '.owner' "$WORK/anemone-redeem.json")
sui keytool sign --address "$OWNER" --data "$TX_BYTES" --json > "$WORK/anemone-signature.json"
```

Review the local signature result. Replace the placeholder with the complete signature for these exact bytes before submitting.

```sh
SIGNATURE='YOUR_LOCAL_SUI_SIGNATURE'
sui client execute-signed-tx --tx-bytes "$TX_BYTES" --signatures "$SIGNATURE" --json
```

If references become stale, check the last digest and wallet history before rebuilding and signing again. A timeout does not establish failure. On success verify the owner's balance change, gas and consumption of the Position and original stake. Failed execution can still cost gas.

## What this tool can do

The CLI provides mature redemption access when the website is unavailable. It cannot change the owner, recover a lost key, unlock early or bypass a Core defect. Review the [security boundaries](../SECURITY.md) before signing.
