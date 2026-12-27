# Anemone v1.0.0-alpha.5 verification

The evidence below is archived for Alpha.5. Run the local checks against Alpha.6 for creation fees. Run the Testnet comparison only from the recorded Alpha.5 checkout. No Alpha.6 deployment is claimed.

This review covers selected properties of [position.move](../anemone_savings/sources/position.move) at commit `37775e3a58d252d6632b19c6ed1ec45ef9432909`. The rebuilt module matched the recorded Testnet package byte for byte after address binding. The proofs cover specific functions, extracted code and abstract models. Whole-protocol correctness and independent audit remain open.

| Evidence                                        | Result                                                                                        |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| [Sui Prover and Z3](results.txt)                | 15 Move specifications, 26 abstract lemmas, three negative controls                           |
| [Move test log](move-results.txt)               | 25 original tests, 18 allocation scenarios and one three-wallet integration test passed       |
| [Read-only Testnet checks](testnet-results.txt) | Publication, sealing, capability deletion, module bytes and selected dependency checks passed |

## Reproduce

Run from the repository root with Python 3.9+, Git history including the recorded commit, Node, Sui CLI 1.78.1, sui-prover 1.5.3, local Boogie and Z3 5.1.0. Populate the Move dependency cache first. [extra.py](extra.py) reads the pinned Sui revision from the Git checkout under `~/.move/git`. The proof tool also needs the cached dependencies in [Move.toml.in](Move.toml.in).

```sh
python3 -B verification/check.py
python3 -B verification/custody.py
python3 -B verification/scenarios.py
node scripts/check-nontransfer.mjs

# Requires network access and an active Sui CLI environment named testnet.
python3 -B verification/testnet.py
```

The proof runner checks the source SHA-256. Review all extraction boundaries and assumptions before updating the pin. The proof and expanded test packages are temporary. No command signs or publishes a transaction.

## Move proof scope

[check.py](check.py) appends [base](specs.move.in) and [additional](extra.move.in) specifications to an isolated copy. Each specification must pass Check, Assume and SpecNoAbortCheck. The proof framework uses revision `512c3ff` and the spelling `df::exists_` for the release framework's `df::exists`. Equivalence between these frameworks has not been proved.

| Target     | Property and limits                                                                                                                                       |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| fee        | Exact integer division by 10 or 5 across u64 amounts for the two allowed rates                                                                            |
| unlock     | Exact activation plus term when representable, rejection on overflow                                                                                      |
| maturity   | Inclusive unlock boundary                                                                                                                                 |
| weight     | Zero outside the open interval and exact elapsed weight inside it under unit and term bounds                                                              |
| opening    | Extracted epoch, seal, amount, term and rate guards                                                                                                       |
| slot       | Extracted 30-epoch threshold, 64-slot capacity check and 10/12 multipliers                                                                                |
| withdrawal | Extracted owner, pool, receipt, maturity, mode and reviewed-epoch checks, given a receipt ID and branch                                                   |
| settlement | Balance arithmetic after native withdrawal, before redistribution and runtime transfers                                                                   |
| construct  | Extracted Position initialization binds the supplied receipt ID, principal, pool, owner, validator, epochs, mode and fees assuming representable unlock   |
| activation | Pinned validator expression increments the epoch by one below the u64 limit                                                                               |
| rewards    | Pinned staking pool reward slice caps positive surplus at the available reward balance given the converted amount                                         |
| credit     | take_credit returns and removes an existing typed ID-to-u64 credit                                                                                        |
| roundtrip  | Positive vesting into an unused key followed by withdrawal returns the amount and clears the typed entry                                                  |
| active     | Same loop body with a witness index. With no dynamic field and a unique matching slot, removal returns its bonus, shortens the vector and leaves no match |
| absent     | Same loop body with neither field nor slot returns zero and preserves vector length                                                                       |

### Accounting and lifecycle

Let P denote principal, R the actual native return, D the CD bonus and F the pool balance before settlement, in MIST. At maturity the fee is floor(max(R + D − P, 0) / 10). On early exit the treasury gets floor(max(R − P, 0) / 5), the user gets min(R, P), and D returns to carry. In both paths the user balance plus treasury balance plus closing pool balance equals R + F. Gas and actual transfer routing are outside this arithmetic proof.

The settlement slice assumes the fixed rates, carry + D ≤ F, R + F representable in u64 and at least one u64 maximum of remaining headroom per u128 revenue counter. Reachability of these bounds is open.

[pool.py](pool.py) checks a ledger where funds equal carry plus active bonuses plus unclaimed vested credits. For original carry A, positive total weight T, prefix weight S and prefix floor payments Q across n slots, the induction bound is

```text
0 ≤ A × S − Q × T ≤ n × (T − 1)
```

At S = T the residual is below n, at most 63 MIST. The comparison rule favors the largest weight and then the lowest ID. Zero total weight leaves carry unallocated.

[lifecycle.py](lifecycle.py) checks per-key accounting and at-most-once settlement across abstract transitions. [custody.py](custody.py) checks that both directions of a partial bijection survive opening and settlement without modifying other bindings. It assumes fresh IDs, matching inputs, atomic rollback and runtime ownership semantics. The ordered source checks are regression guards. The abstract transitions have not been mechanically linked to every Move path.

### Dynamic fields and negative controls

The prover rejected a stronger claim of untyped absence after deletion. Its [generated axiom](field-model.txt) implies untyped presence from typed presence in one direction only. The typed removal proof passed. The absent-path proof separately requires untyped absence and no matching active slot. The Move scenarios checked untyped absence and repeated retrieval under the release framework.

Negative controls removed the pending bonus from carry in a temporary source copy, omitted credit deletion in the ledger model and removed just the parent binding in the custody model. Each produced the expected failure or counterexample.

## Runtime and deployment checks

[scenarios.py](scenarios.py) compares eager per-epoch Python accounting against lazy Move sync, allocate and take_credit calls. Sixteen fixed seeds cover 14 openings each. Additional tests cover 64 tied slots splitting 127 MIST and an idle pool spanning cohorts. These tests inject net rewards after the exit share. [The integration test](native.move.in) checks three wallets, distinct native receipts, two exits in one epoch and delayed redemption at epoch 34. The separate compiler check rejects external public_transfer of Position because it lacks store.

[testnet.py](testnet.py) checks the [manifest](../deployments/testnet-2026-12-26.json) against Testnet chain 4c78adac. Publication and sealing were recorded at checkpoints 422386970 and 422387194. The seal consumed the same UpgradeCap created at publication. The pool seal and treasury matched.

The source, manifest and lock matched the recorded Git commit. The unbound module differed only at the 32-byte address. After binding the address in a temporary manifest, all 4,585 bytes matched. Module SHA-256 was `f6a6f1036359d732f90dc47a7fb90ea154e8bc5e3c87fe1a060c4eac32e84720`.

The three dependency IDs matched. Selected core modules including staking_pool, transfer, balance and dynamic_field matched exactly. Some framework modules differed, including validator, coin and object. Selected functions in those modules had matching disassembly. See the [full difference list](testnet-results.txt). This snapshot relies on CLI and RPC responses. It does not independently validate consensus, all standard library modules or future upgrades.

## Open work

- Prove refinement of the full sync and allocation loops, slot uniqueness and resource bounds across all reachable transactions.
- Extend native staking coverage to exchange rates, validator transitions, runtime atomicity, gas limits and liveness.
- Review the difference between the legacy V1-10 wording in [SPEC.md](../SPEC.md) and the 30-epoch threshold implemented in the contract and used here.
- Obtain independent review before relying on this evidence for a release. Mainnet is outside this scope.
