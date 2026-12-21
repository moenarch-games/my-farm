# Authored Farm scenarios and replay checks (#127, first slice)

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

## Not in this slice (remaining #127 scope)

- Generated command-sequence checks with minimized failing sequences.
- The diagnostics session-evidence buffer and its export, with redaction, size limits and import validation.
- Desktop and phone walkthrough captures.
- Blocked-cleanup state where carried items cannot be deposited. Public Commands reject full-storage work at admission, so this fixture covers rejection and recovery only.
