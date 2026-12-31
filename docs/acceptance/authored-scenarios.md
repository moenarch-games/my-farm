# Authored Farm scenarios and replay checks (#127)

Versioned, named Farm scenarios that replay through public Commands and elapsed time only. Fixtures live in `crates/my_farm_core/tests/scenarios/*.json` (format version 1). The runner is `crates/my_farm_core/tests/support/scenario.rs`.

## Fixtures and where they run

| Fixture | What it exercises | Full local runtime | Demo Farm (Pages WASM) |
|---|---|---|---|
| `fresh-farm` | First-minute Farm (ripe `plot-6`), starting stock, idle Residents, nothing reserved | yes | yes |
| `first-bread` | Harvest, plant and harvest three plots, reach level 2, buy the Oven, bake and collect Bread | yes | yes |
| `competing-reservations` | Both Residents need the single Hoe, then the single Sickle. A double claim on a reserved plot and an unripe harvest are rejected | yes | yes |
| `full-storage-recovery` | A full Silo rejects a harvest atomically. Planting frees room, then the same harvest completes | yes | yes |
| `mature-mixed-production` | Level 3 Farm: Feed Mill, Oven and Farm Shop run in parallel across both Residents | yes | no: the Demo has no Feed Mill or Farm Shop |
| `save-reload-continuation` | Explicit saves mid-walk, mid-task and between Commands, then the run continues | yes | yes |

## Fixture contents

- **Identity:** `format_version`, `name` (matches the file name) and `catalog` (`default_catalog`). The Demo Farm derives its restricted catalog from it.
- **Start:** an authoritative constructor (`new_farm` or `first_harvest_farm`), an explicit `now_ms`, and optional consistent inputs (`xp`, `coins`, `inventory`, `silo_capacity`).
- **Steps:**
  - `command`: a public Command, with `accepted` or `rejected` expected.
  - `advance_to` / `advance_by`: explicit timestamps.
  - `settle`: advance step by step until every queue is empty or blocked, with a bound of 512 steps.
  - `save_reload`.
- **Expect (hand-authored, every field required):**
  - Coins, XP and level. Level may be split per runtime because the Demo uses different level thresholds.
  - Exact stored and carried inventory.
  - Queued and blocked Resident Tasks.
  - Held reservations.
  - Planted plots.
  - Oven jobs.
  - Accepted and rejected Command counts.
  - The Resident step boundaries the run must pass through.

  Terminal `now_ms` is only authored when no `settle` is used, because route timing cannot be derived by hand.

## What a replay checks

Each fixture is replayed three times on each runtime it lists: twice uninterrupted, and once with a save/reload after every Command and every elapsed step boundary. These boundaries include pickup, plant/harvest work, deposit and Tool return. The runtimes are:

- **Local runtime:** `cargo test -p my_farm_core --test authored_scenarios`. This uses the core entry points the server calls and a `FarmState` JSON save.
- **Demo Farm:** `cargo test -p my_farm_wasm --test demo_scenarios`. This uses the real `DemoFarmRuntime` command, poll and save/load surface, including its save-compatibility check.

The runner checks the following:

- After every transition, Tool custody (Farmhouse, Tool Shed and carried Tools) is conserved.
- Rejected Commands leave the Farm unchanged.
- All three runs produce the same transcript and the same final `FarmState`.
- All three runs meet the hand-authored expectation.
- For Demo-available fixtures, the Demo Farm and the full local runtime end in the same authoritative Farm. The only exception is the per-runtime level.

A failure names the fixture, runtime and replay mode, lists every mismatched field, and prints the last 24 transcript lines (Commands with their outcomes and events, plus elapsed steps). This is a bounded, replayable report. `a_wrong_expectation_produces_a_bounded_replayable_failure` injects a wrong expectation to prove it.

## Generated Command sequences

`cargo test -p my_farm_core --test generated_sequences` uses `proptest` to generate 96 sequences of up to 40 operations each on the full local runtime. Each sequence starts from one of three Farms: the first-minute Farm, the empty `new_farm`, or the level-3 `mature-mixed-production` start. The operations are:

- public Commands for both Residents: plant/sweep, harvest/sweep, Feed Mill/Oven/Farm Shop purchase, bread and chicken feed queue/collect, Shop stock/unstock, market buy/sell, discard, Delivery Order fulfilment, cancelling a head Task and reordering a queue;
- explicit elapsed advances;
- save/reloads.

Most generated Commands are rejected. That is intended, because every rejection is checked for atomicity.

After every transition the run checks:

- **Conservation:** Tool custody is unchanged. Stored, carried and Shop-stocked items never grow on a transition that reports no event. The silent starter-stock grant of a newly claimed crop unlock is the one exception.
- **Nonnegative availability:** after every transition, queued stored pickups never reserve more of an item than is stored. This holds when work is admitted and when stock is sold, discarded, delivered or used by a machine recipe (Atlas 3.3.5). Farm Shop stock pickups never exceed the stock.
- **No double reservation:** no Field Plot, machine or Oven output, or animal is claimed by plant, harvest, collect or feed work of two different Tasks. Queueing further Oven or machine jobs and stocking the Shop are shared by design.
- **No duplicate reward:** harvests per crop never exceed plantings. Collections per recipe never exceed queued jobs. A Delivery Order is fulfilled at most once.
- **Atomic rejection:** a rejected Command leaves the Farm unchanged.
- **Save/reload agreement:** the same sequence replayed with a save/reload after every transition produces the same transcript and Farm.

### On the Demo Farm

`cargo test -p my_farm_wasm --test demo_generated_sequences` runs the same generator and checks on the Demo Farm: 96 sequences from the same three starts (built with the Demo catalog), driven through the real `DemoFarmRuntime` command, poll and save/load surface. The generator, checks and minimization are shared in `crates/my_farm_core/tests/support/generated.rs`. The Demo runtime adapter is shared with the authored scenarios in `crates/my_farm_wasm/tests/support/demo_runtime.rs`.

- **Common feature set, compared:** the core runtime with the Demo catalog is the oracle. After every supported transition both must report the same Command outcome (accepted, error, events) and hold the same Farm. The Demo's poll reports a view, not events, so the oracle's elapsed events feed the reward ledger.
- **Outside the Demo, rejected:** Feed Mill and Farm Shop purchases, machine recipes, Shop stock/unstock, market buy/sell, discarding and Delivery Orders are still generated (about one op in eleven). The Demo must reject each one without changing the Farm. They are not sent to the oracle.
- `an_injected_failure_on_the_demo_farm_shrinks_to_a_minimal_replayable_sequence` checks that a minimized Demo failure is reported as fixture JSON with `"runtimes": ["demo_farm"]`.

The run is reproducible: it uses a fixed seed. To explore further, set `PROPTEST_RNG_SEED=<n>` and/or `PROPTEST_CASES=<n>`.

When a case fails, the following happens:

1. proptest shrinks the case.
2. A greedy deletion pass then makes it 1-minimal: removing any remaining operation makes the failure disappear.
3. The failure message lists the problems and the transcript tail, plus the minimized sequence as an authored-fixture body (`format_version`, `start`, concrete `steps` with their observed outcomes). That body can be copied into `tests/scenarios/` as a regression fixture once its expectation is hand-authored.
4. proptest records the failing seed next to the test file (`generated_sequences.proptest-regressions` or `demo_generated_sequences.proptest-regressions`). That case is replayed first on every later run.

`an_injected_failure_shrinks_to_a_minimal_replayable_sequence` injects a property failure ("no harvest may complete") and checks three things: the result is at most 6 operations, it is 1-minimal, and it is reported as fixture JSON.

Found by these checks and fixed: [#303](https://github.com/moenarch-games/my-farm/issues/303). Selling, discarding or delivering stored items, or queueing a machine recipe, could spend items that a queued Resident pickup had already reserved, and the pickup then blocked with `missing_items`. These Commands are now rejected with "item quantity is reserved for accepted work", and the availability check covers every transition. `crates/my_farm_core/tests/reserved_stock_spending.rs` holds the minimized sequence as a regression test.

## Session evidence and diagnostics export

The web app keeps a bounded session evidence buffer (`apps/web/src/features/diagnostics/`). It runs on both the full local runtime and the Demo Farm.

- **What it records:**
  - Runtime, build (package version, commit, Vite mode) and scenario identity.
  - A content hash of the loaded catalog.
  - Every final Command outcome: the Command, its expected and resulting Farm version, and the accept/reject reason.
  - Farm version changes from load, poll, push and reset.
  - Connection status.
  - Runtime, uncaught and render errors.
- **Bounds:**
  - At most 200 entries. The oldest are dropped first and the number dropped is counted.
  - Runs of the same poll, push, status or error are coalesced into one counted entry.
  - Each recorded string is cut to 500 characters.
  - An exported or imported file is at most 1 MiB.
- **Where it lives:** in memory, mirrored to this tab's `sessionStorage` (`my-farm.evidence.v1`). An error or reload in the same tab keeps it. Nothing is uploaded.
- **Recovery entrypoint:** a render error shows the "Something went wrong" screen instead of a blank page. It offers the export and "Reload Farm". The main menu has a **Diagnostics** panel with the same export.
- **Export:**
  - Explicit, as a local JSON download (`my-farm.evidence.v1` schema).
  - URL credentials, query strings, token/secret/password pairs and bearer values are always scrubbed.
  - The display name in `rename_resident` and any player-chosen Resident name in error text are always replaced.
  - A save is included only after ticking "Include my farm save", which first explains what it contains. The Demo Farm includes its browser save. The local server includes the current Farm snapshot, because the server has no save-export endpoint.
- **Import:** "Check an evidence file" validates a file against the schema, the entry kinds and the size limits, and reports why a malformed file is rejected. It never throws.

`apps/web/tests/diagnostics-evidence.spec.ts` (Pages demo config) injects a render failure after a real Command. It checks that the exported bundle has the identity, catalog hash, the Command with its versions and the render error. It checks that the buffer survives "Reload Farm" and that a save appears only after the opt-in. Unit tests are in `evidence.test.ts`.

## Not in this slice (remaining #127 scope)

- Desktop and phone walkthrough captures.
- Blocked-cleanup state where carried items cannot be deposited. Public Commands reject full-storage work at admission, so this fixture covers rejection and recovery only.
