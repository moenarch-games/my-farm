//! Authored Farm scenario fixtures and their replay runner (#127).
//!
//! Shared by `my_farm_core` (full local runtime) and `my_farm_wasm` (browser-local Demo Farm)
//! tests through `#[path]`, so both runtimes replay the same versioned JSON fixtures in
//! `crates/my_farm_core/tests/scenarios/`. Every transition goes through public Commands and
//! elapsed advancement; expectations are hand-authored in the fixture, never derived from a run.
#![allow(dead_code)]

use my_farm_core::{
    CatalogDocument, FarmCommand, FarmEvent, FarmState, ToolKind, claimed_work_targets, new_farm,
    new_first_harvest_farm,
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

/// Fixture format understood by this runner. Bump when the JSON shape changes.
pub const SCENARIO_FORMAT_VERSION: u32 = 1;
/// Catalog the expectations were authored against. Runtimes derive their catalog from it.
pub const AUTHORED_CATALOG: &str = "default_catalog";
/// Upper bound on elapsed steps one `settle` may take before the fixture fails.
const SETTLE_STEP_LIMIT: usize = 512;
/// Maximum transcript lines echoed into a failure message.
const EVIDENCE_TAIL: usize = 24;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RuntimeKind {
    /// Self-hosted server / native core with the complete default catalog.
    LocalServer,
    /// Browser-local WASM Demo Farm with its restricted catalog and command set.
    DemoFarm,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ScenarioFixture {
    pub format_version: u32,
    pub name: String,
    pub summary: String,
    pub catalog: String,
    pub runtimes: Vec<RuntimeKind>,
    pub start: ScenarioStart,
    pub steps: Vec<ScenarioStep>,
    pub expect: ScenarioExpectation,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum StartFarm {
    NewFarm,
    FirstHarvestFarm,
}

/// Initial state: one of the authoritative Farm constructors plus explicit, consistent inputs.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ScenarioStart {
    pub farm: StartFarm,
    pub now_ms: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub xp: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coins: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inventory: Option<BTreeMap<String, u32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub silo_capacity: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CommandExpectation {
    Accepted,
    Rejected,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub enum ScenarioStep {
    /// Submit a public Command at the current Farm time.
    Command {
        command: FarmCommand,
        outcome: CommandExpectation,
    },
    /// Advance elapsed time to an explicit Farm timestamp.
    AdvanceTo { now_ms: i64 },
    /// Advance elapsed time by an explicit duration.
    AdvanceBy { ms: i64 },
    /// Advance step by step until every Resident Task Queue is empty or blocked.
    Settle,
    /// Persist and reload the Farm through the runtime's real save format.
    SaveReload,
}

/// Value that legitimately differs per runtime because the Demo catalog differs.
#[derive(Debug, Clone, Deserialize)]
#[serde(untagged)]
pub enum PerRuntime<T> {
    Same(T),
    Split { local_server: T, demo_farm: T },
}

impl<T: Copy> PerRuntime<T> {
    fn get(&self, runtime: RuntimeKind) -> T {
        match self {
            Self::Same(value) => *value,
            Self::Split {
                local_server,
                demo_farm,
            } => match runtime {
                RuntimeKind::LocalServer => *local_server,
                RuntimeKind::DemoFarm => *demo_farm,
            },
        }
    }
}

/// Terminal authoritative state. Every field is required so nothing is silently unchecked.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ScenarioExpectation {
    /// Terminal Farm time. Authored only when every advance is explicit; `settle` durations
    /// depend on route timing that is not hand-derivable, so they rely on replay agreement.
    #[serde(default)]
    pub now_ms: Option<i64>,
    pub coins: u32,
    pub xp: u32,
    pub level: PerRuntime<u32>,
    /// Exact stored inventory (zero quantities omitted).
    pub inventory: BTreeMap<String, u32>,
    /// Exact items carried per Resident (Residents carrying nothing omitted).
    pub carried_items: BTreeMap<String, BTreeMap<String, u32>>,
    /// Remaining Resident Tasks per Resident.
    pub queued_tasks: BTreeMap<String, usize>,
    /// Blocked Resident Task reason per Resident.
    pub blocked_tasks: BTreeMap<String, String>,
    /// Number of claimed work targets (reservations) still held.
    pub reserved_targets: usize,
    /// Crop per planted Field Plot.
    pub planted: BTreeMap<String, String>,
    /// Oven queue length (pending, producing or ready jobs).
    pub oven_jobs: usize,
    pub accepted_commands: usize,
    pub rejected_commands: usize,
    /// Resident step kinds this scenario must pass through (e.g. `pickup_tools`).
    pub boundaries: Vec<String>,
}

pub fn fixtures_dir() -> PathBuf {
    // Resolves from both `crates/my_farm_core` and `crates/my_farm_wasm`.
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../my_farm_core/tests/scenarios")
}

/// Loads every fixture, rejecting unknown versions, catalogs and duplicate names.
pub fn load_fixtures() -> Vec<ScenarioFixture> {
    let mut paths = std::fs::read_dir(fixtures_dir())
        .expect("scenario fixture directory")
        .map(|entry| entry.expect("fixture entry").path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
        .collect::<Vec<_>>();
    paths.sort();
    let mut names = BTreeSet::new();
    let fixtures = paths
        .iter()
        .map(|path| {
            let text = std::fs::read_to_string(path).expect("read fixture");
            let fixture: ScenarioFixture = serde_json::from_str(&text)
                .unwrap_or_else(|error| panic!("{}: {error}", path.display()));
            let stem = path.file_stem().unwrap().to_string_lossy();
            assert_eq!(fixture.name, stem, "fixture name must match its file name");
            assert_eq!(fixture.format_version, SCENARIO_FORMAT_VERSION, "{stem}");
            assert_eq!(fixture.catalog, AUTHORED_CATALOG, "{stem}");
            assert!(!fixture.runtimes.is_empty(), "{stem}: no runtime");
            assert!(names.insert(fixture.name.clone()), "duplicate {stem}");
            fixture
        })
        .collect::<Vec<_>>();
    assert!(!fixtures.is_empty(), "no scenario fixtures found");
    fixtures
}

/// Builds the initial Farm from an authoritative constructor and the fixture's explicit inputs.
pub fn initial_farm(start: &ScenarioStart, catalog: &CatalogDocument) -> FarmState {
    let mut farm = match start.farm {
        StartFarm::NewFarm => new_farm(start.now_ms, catalog),
        StartFarm::FirstHarvestFarm => new_first_harvest_farm(start.now_ms, catalog),
    };
    if let Some(xp) = start.xp {
        farm.xp = xp;
        farm.level = catalog.level_for_xp(xp);
    }
    if let Some(coins) = start.coins {
        farm.coins = coins;
    }
    if let Some(inventory) = &start.inventory {
        farm.inventory = inventory.clone();
    }
    if let Some(capacity) = start.silo_capacity {
        farm.silo_capacity = capacity;
    }
    farm
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CommandRecord {
    pub accepted: bool,
    pub error: Option<String>,
    pub events: Vec<FarmEvent>,
}

/// One authoritative Farm runtime driven only through its public surface.
pub trait ScenarioRuntime {
    fn kind(&self) -> RuntimeKind;
    fn catalog(&self) -> &CatalogDocument;
    fn command(&mut self, command: FarmCommand, now_ms: i64) -> CommandRecord;
    fn advance(&mut self, now_ms: i64) -> Vec<FarmEvent>;
    fn farm(&self) -> FarmState;
    fn save_reload(&mut self);
}

/// The full local runtime: the same core entry points the server calls.
pub struct CoreRuntime {
    catalog: CatalogDocument,
    farm: FarmState,
}

impl CoreRuntime {
    pub fn new(catalog: CatalogDocument, farm: FarmState) -> Self {
        Self { catalog, farm }
    }
}

impl ScenarioRuntime for CoreRuntime {
    fn kind(&self) -> RuntimeKind {
        RuntimeKind::LocalServer
    }
    fn catalog(&self) -> &CatalogDocument {
        &self.catalog
    }
    fn command(&mut self, command: FarmCommand, now_ms: i64) -> CommandRecord {
        let outcome = my_farm_core::execute_command(&mut self.farm, &self.catalog, command, now_ms);
        CommandRecord {
            accepted: outcome.accepted,
            error: outcome.error.map(|error| error.message),
            events: outcome.events,
        }
    }
    fn advance(&mut self, now_ms: i64) -> Vec<FarmEvent> {
        my_farm_core::apply_elapsed(&mut self.farm, &self.catalog, now_ms)
    }
    fn farm(&self) -> FarmState {
        self.farm.clone()
    }
    fn save_reload(&mut self) {
        let saved = serde_json::to_string(&self.farm).expect("serialize Farm save");
        self.farm = serde_json::from_str(&saved).expect("reload Farm save");
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReplayMode {
    Uninterrupted,
    /// Save and reload after every Command and every elapsed step boundary.
    SaveReloadEveryBoundary,
}

/// Everything a run observed; compared across modes and used as failure evidence.
#[derive(Debug, Clone, Default, Serialize)]
pub struct ScenarioRun {
    pub transcript: Vec<String>,
    pub accepted_commands: usize,
    pub rejected_commands: usize,
    pub boundaries: BTreeSet<String>,
    pub save_reloads: usize,
}

pub struct ScenarioFailure {
    pub fixture: String,
    pub runtime: RuntimeKind,
    pub mode: ReplayMode,
    pub problems: Vec<String>,
    pub transcript: Vec<String>,
}

impl std::fmt::Display for ScenarioFailure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        writeln!(
            f,
            "scenario `{}` failed on {:?} ({:?}):",
            self.fixture, self.runtime, self.mode
        )?;
        for problem in &self.problems {
            writeln!(f, "  - {problem}")?;
        }
        let skip = self.transcript.len().saturating_sub(EVIDENCE_TAIL);
        writeln!(
            f,
            "  transcript (last {} of {}):",
            self.transcript.len() - skip,
            self.transcript.len()
        )?;
        for line in &self.transcript[skip..] {
            writeln!(f, "    {line}")?;
        }
        Ok(())
    }
}

pub fn tool_totals(farm: &FarmState) -> BTreeMap<ToolKind, u32> {
    let mut totals = BTreeMap::new();
    let shed = farm.tool_shed.iter().flat_map(|shed| &shed.tool_stock);
    let carried = farm
        .resident_inventories
        .values()
        .flat_map(|inventory| &inventory.tools);
    for (tool, quantity) in farm.farmhouse_tool_stock.iter().chain(shed).chain(carried) {
        *totals.entry(*tool).or_insert(0) += quantity;
    }
    totals.retain(|_, quantity| *quantity > 0);
    totals
}

fn step_kind(work: &my_farm_core::ResidentTaskStepWork) -> String {
    // The serde `type` tag is the stable snake_case name of the step kind.
    serde_json::to_value(work).expect("serialize step work")["type"]
        .as_str()
        .unwrap_or_default()
        .to_owned()
}

/// Replays one fixture on one runtime, checking invariants after every transition.
pub fn replay(
    fixture: &ScenarioFixture,
    runtime: &mut dyn ScenarioRuntime,
    mode: ReplayMode,
) -> Result<(ScenarioRun, FarmState), ScenarioFailure> {
    let mut run = ScenarioRun::default();
    let mut problems = Vec::new();
    let tools = tool_totals(&runtime.farm());
    let kind = runtime.kind();
    let failure = |run: &ScenarioRun, problems: Vec<String>| ScenarioFailure {
        fixture: fixture.name.clone(),
        runtime: kind,
        mode,
        problems,
        transcript: run.transcript.clone(),
    };

    let boundary = |runtime: &mut dyn ScenarioRuntime, run: &mut ScenarioRun| {
        if mode == ReplayMode::SaveReloadEveryBoundary {
            runtime.save_reload();
            run.save_reloads += 1;
        }
    };

    for (index, step) in fixture.steps.iter().enumerate() {
        match step {
            ScenarioStep::Command { command, outcome } => {
                let now = runtime.farm().last_update_ms;
                let before = runtime.farm();
                let record = runtime.command(command.clone(), now);
                run.transcript.push(format!(
                    "#{index} t={now} {} -> {}",
                    serde_json::to_string(command).unwrap(),
                    serde_json::to_string(&record).unwrap()
                ));
                let actual = if record.accepted {
                    run.accepted_commands += 1;
                    CommandExpectation::Accepted
                } else {
                    run.rejected_commands += 1;
                    if runtime.farm() != before {
                        problems.push(format!("step #{index}: rejected Command mutated the Farm"));
                    }
                    CommandExpectation::Rejected
                };
                if actual != *outcome {
                    problems.push(format!(
                        "step #{index}: expected {outcome:?}, got {actual:?} ({:?})",
                        record.error
                    ));
                }
                boundary(runtime, &mut run);
            }
            ScenarioStep::AdvanceTo { now_ms } => {
                let events = runtime.advance(*now_ms);
                run.transcript
                    .push(format!("#{index} advance_to {now_ms} -> {events:?}"));
                boundary(runtime, &mut run);
            }
            ScenarioStep::AdvanceBy { ms } => {
                let now = runtime.farm().last_update_ms + ms;
                let events = runtime.advance(now);
                run.transcript
                    .push(format!("#{index} advance_by {ms} -> t={now} {events:?}"));
                boundary(runtime, &mut run);
            }
            ScenarioStep::Settle => {
                let mut settled = false;
                for _ in 0..SETTLE_STEP_LIMIT {
                    let farm = runtime.farm();
                    let next = farm
                        .resident_task_queues
                        .iter()
                        .filter(|(resident, _)| {
                            !farm.blocked_resident_tasks.contains_key(*resident)
                        })
                        .filter_map(|(_, queue)| queue.first())
                        .map(|task| task.ready_at_ms.max(farm.last_update_ms + 1))
                        .min();
                    let Some(next) = next else {
                        settled = true;
                        break;
                    };
                    for queue in farm.resident_task_queues.values() {
                        if let Some(task) = queue.first().filter(|task| task.ready_at_ms <= next)
                            && let Some(step) = task.steps.first()
                        {
                            run.boundaries.insert(step_kind(&step.work));
                        }
                    }
                    let events = runtime.advance(next);
                    run.transcript
                        .push(format!("#{index} settle t={next} -> {events:?}"));
                    let after = tool_totals(&runtime.farm());
                    if after != tools {
                        problems.push(format!(
                            "t={next}: Tool custody changed {tools:?} -> {after:?}"
                        ));
                    }
                    boundary(runtime, &mut run);
                }
                if !settled {
                    problems.push(format!(
                        "step #{index}: settle exceeded {SETTLE_STEP_LIMIT} elapsed steps"
                    ));
                }
            }
            ScenarioStep::SaveReload => {
                runtime.save_reload();
                run.save_reloads += 1;
                run.transcript.push(format!("#{index} save_reload"));
            }
        }
        if !problems.is_empty() {
            return Err(failure(&run, problems));
        }
    }

    let farm = runtime.farm();
    problems.extend(check_expectation(
        &fixture.expect,
        &farm,
        &run,
        runtime.kind(),
    ));
    if problems.is_empty() {
        Ok((run, farm))
    } else {
        Err(failure(&run, problems))
    }
}

fn diff<T: PartialEq + std::fmt::Debug>(problems: &mut Vec<String>, what: &str, want: T, got: T) {
    if want != got {
        problems.push(format!("{what}: expected {want:?}, got {got:?}"));
    }
}

pub fn check_expectation(
    expect: &ScenarioExpectation,
    farm: &FarmState,
    run: &ScenarioRun,
    runtime: RuntimeKind,
) -> Vec<String> {
    let mut problems = Vec::new();
    if let Some(now_ms) = expect.now_ms {
        diff(&mut problems, "now_ms", now_ms, farm.last_update_ms);
    }
    diff(&mut problems, "coins", expect.coins, farm.coins);
    diff(&mut problems, "xp", expect.xp, farm.xp);
    diff(
        &mut problems,
        "level",
        expect.level.get(runtime),
        farm.level,
    );
    let inventory = farm
        .inventory
        .iter()
        .filter(|(_, quantity)| **quantity > 0)
        .map(|(item, quantity)| (item.clone(), *quantity))
        .collect::<BTreeMap<_, _>>();
    diff(&mut problems, "inventory", &expect.inventory, &inventory);
    let carried = farm
        .resident_inventories
        .iter()
        .map(|(resident, inventory)| {
            let items = inventory
                .items
                .iter()
                .filter(|(_, quantity)| **quantity > 0)
                .map(|(item, quantity)| (item.clone(), *quantity))
                .collect::<BTreeMap<_, _>>();
            (resident.clone(), items)
        })
        .filter(|(_, items)| !items.is_empty())
        .collect::<BTreeMap<_, _>>();
    diff(
        &mut problems,
        "carried_items",
        &expect.carried_items,
        &carried,
    );
    let queued = farm
        .resident_task_queues
        .iter()
        .map(|(resident, queue)| (resident.clone(), queue.len()))
        .collect::<BTreeMap<_, _>>();
    diff(&mut problems, "queued_tasks", &expect.queued_tasks, &queued);
    let blocked = farm
        .blocked_resident_tasks
        .iter()
        .map(|(resident, block)| (resident.clone(), block.reason.clone()))
        .collect::<BTreeMap<_, _>>();
    diff(
        &mut problems,
        "blocked_tasks",
        &expect.blocked_tasks,
        &blocked,
    );
    diff(
        &mut problems,
        "reserved_targets",
        expect.reserved_targets,
        claimed_work_targets(farm).len(),
    );
    let planted = farm
        .field_plots
        .iter()
        .filter_map(|plot| {
            plot.crop
                .as_ref()
                .map(|crop| (plot.id.clone(), crop.item_id.clone()))
        })
        .collect::<BTreeMap<_, _>>();
    diff(&mut problems, "planted", &expect.planted, &planted);
    diff(
        &mut problems,
        "oven_jobs",
        expect.oven_jobs,
        farm.oven.queue.len(),
    );
    diff(
        &mut problems,
        "accepted_commands",
        expect.accepted_commands,
        run.accepted_commands,
    );
    diff(
        &mut problems,
        "rejected_commands",
        expect.rejected_commands,
        run.rejected_commands,
    );
    for boundary in &expect.boundaries {
        if !run.boundaries.contains(boundary) {
            problems.push(format!(
                "boundary `{boundary}` never reached (saw {:?})",
                run.boundaries
            ));
        }
    }
    problems
}

/// Replays uninterrupted, again uninterrupted, and with save/reload at every boundary; all three
/// must meet the hand-authored expectation and agree on the authoritative outcome.
pub fn replay_all_modes(
    fixture: &ScenarioFixture,
    mut make_runtime: impl FnMut() -> Box<dyn ScenarioRuntime>,
) -> Result<FarmState, String> {
    let (first_run, first_farm) =
        replay(fixture, make_runtime().as_mut(), ReplayMode::Uninterrupted)
            .map_err(|failure| failure.to_string())?;
    let (second_run, second_farm) =
        replay(fixture, make_runtime().as_mut(), ReplayMode::Uninterrupted)
            .map_err(|failure| failure.to_string())?;
    if first_run.transcript != second_run.transcript || first_farm != second_farm {
        return Err(format!(
            "scenario `{}` is not deterministic across identical replays",
            fixture.name
        ));
    }
    let (saved_run, saved_farm) = replay(
        fixture,
        make_runtime().as_mut(),
        ReplayMode::SaveReloadEveryBoundary,
    )
    .map_err(|failure| failure.to_string())?;
    if saved_run.transcript != first_run.transcript || saved_farm != first_farm {
        let at = first_run
            .transcript
            .iter()
            .zip(&saved_run.transcript)
            .position(|(a, b)| a != b);
        return Err(format!(
            "scenario `{}` diverged after save/reload (first differing transcript line: {at:?})\n  uninterrupted: {:?}\n  save/reload:   {:?}",
            fixture.name,
            at.and_then(|at| first_run.transcript.get(at)),
            at.and_then(|at| saved_run.transcript.get(at)),
        ));
    }
    Ok(first_farm)
}
