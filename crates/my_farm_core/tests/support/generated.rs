//! Bounded generated Command-sequence checks (#127), shared through `#[path]` by the full
//! local runtime (`my_farm_core/tests/generated_sequences.rs`) and the browser-local Demo Farm
//! (`my_farm_wasm/tests/demo_generated_sequences.rs`).
//!
//! `proptest` generates short sequences of public Commands, elapsed advancement and
//! save/reloads over the early loop and a busy Farm. After every transition the run checks:
//!
//! - Tool custody is conserved and stored/carried/stocked items never appear without an event;
//! - admission never reserves more than is available (stored pickups, Farm Shop stock);
//! - no exclusive work target is claimed by two Resident Tasks;
//! - no reward is granted twice (harvests, machine collections, Delivery Orders);
//! - a rejected Command leaves the Farm unchanged.
//!
//! A [`Target`] may name an oracle runtime. Every supported transition is then also applied to
//! the oracle, which must report the same Command outcome and end in the same Farm; its events
//! feed the reward ledger when the runtime under test reports none for elapsed time (the Demo
//! Farm's poll returns a view, not events). Operations a target marks unsupported must be
//! rejected atomically and are not sent to the oracle.
//!
//! The same sequence is also replayed with a save/reload after every transition and must
//! produce the same transcript and Farm. On failure proptest shrinks the sequence, a greedy
//! deletion pass makes it 1-minimal, and the panic message carries it as an authored-fixture
//! JSON body (see `docs/acceptance/authored-scenarios.md`). proptest records the failing seed
//! next to the calling test file so the case replays first next time.
#![allow(dead_code)]

use crate::scenario::{
    self, CommandExpectation, RuntimeKind, ScenarioRuntime, ScenarioStart, ScenarioStep, StartFarm,
    initial_farm, tool_totals,
};
use my_farm_core::{
    CatalogDocument, FarmCommand, FarmEvent, FarmState, ResidentTaskStepWork, StructureKind, Tile,
    reserved_farm_shop_stock_pickups,
};
use proptest::prelude::*;
use proptest::strategy::BoxedStrategy;
use proptest::test_runner::{
    Config, FileFailurePersistence, RngSeed, TestCaseError, TestError, TestRunner,
};
use std::collections::{BTreeMap, BTreeSet};

/// One runtime the generated sequences run against.
pub struct Target {
    /// Runtime named in a reported fixture's `runtimes`.
    pub kind: RuntimeKind,
    /// Catalog the starting Farms are built from.
    pub catalog: fn() -> CatalogDocument,
    /// Opens the runtime under test on a starting Farm.
    pub open: fn(FarmState) -> Box<dyn ScenarioRuntime>,
    /// Optional reference runtime that must agree on every supported transition.
    pub oracle: Option<fn(FarmState) -> Box<dyn ScenarioRuntime>>,
    /// Operations the runtime does not offer; they must be rejected without mutation.
    pub unsupported: fn(&Op) -> bool,
    /// Relative generation weight of unsupported operations (0 skips them).
    pub unsupported_weight: u32,
    /// The calling test file (`file!()`), next to which failing seeds persist.
    pub source_file: &'static str,
}

impl Target {
    fn open_runtimes(
        &self,
        start: Start,
    ) -> (Box<dyn ScenarioRuntime>, Option<Box<dyn ScenarioRuntime>>) {
        let farm = initial_farm(&start.scenario_start(), &(self.catalog)());
        (
            (self.open)(farm.clone()),
            self.oracle.map(|oracle| oracle(farm)),
        )
    }
}

/// Generated cases per run and the longest generated sequence.
const CASES: u32 = 96;
const FIXED_SEED: u64 = 127;
const MAX_OPS: usize = 40;

const RESIDENTS: [&str; 2] = ["woman", "man"];
const CROPS: [&str; 2] = ["wheat", "corn"];
const ITEMS: [&str; 4] = ["wheat", "corn", "bread", "chicken_feed"];
const PLOTS: [&str; 6] = ["plot-1", "plot-2", "plot-3", "plot-4", "plot-5", "plot-6"];
const ADVANCE_MS: [i64; 5] = [250, 1_000, 4_000, 12_000, 30_000];

/// Starting Farms: the player-facing first minute, the empty baseline, and a level-3 Farm
/// that can afford the Feed Mill, Oven and Farm Shop (the `mature-mixed-production` start).
#[derive(Debug, Clone, Copy)]
pub enum Start {
    FirstHarvest,
    Fresh,
    Mature,
}

impl Start {
    fn scenario_start(self) -> ScenarioStart {
        let (farm, xp) = match self {
            Self::FirstHarvest => (StartFarm::FirstHarvestFarm, None),
            Self::Fresh => (StartFarm::NewFarm, None),
            Self::Mature => (StartFarm::NewFarm, Some(14)),
        };
        ScenarioStart {
            farm,
            now_ms: 0,
            xp,
            coins: None,
            inventory: None,
            silo_capacity: None,
        }
    }
}

/// Abstract operation. Most become one public Command; the few that name runtime ids
/// (Resident Tasks, Delivery Orders) are resolved against the Farm when they run, so a
/// shrunk sequence stays meaningful.
#[derive(Debug, Clone)]
pub enum Op {
    Select(usize),
    Plant(usize, usize),
    SweepPlant(usize, usize, usize),
    Harvest(usize),
    SweepHarvest(usize, usize),
    BuyFeedMill,
    BuyOven,
    BuyFarmShop,
    QueueBread,
    CollectOven,
    QueueChickenFeed,
    CollectFeedMill,
    Stock(usize, u32),
    Unstock(usize, u32),
    Sell(usize, u32),
    Buy(usize, u32),
    Discard(usize, u32),
    FulfillFirstOrder,
    CancelHeadTask(usize),
    ReorderLastFirst(usize),
    Advance(usize),
    SaveReload,
}

fn op() -> impl Strategy<Value = Op> {
    let resident = 0..RESIDENTS.len();
    let crop = 0..CROPS.len();
    let item = 0..ITEMS.len();
    let plot = 0..PLOTS.len();
    prop_oneof![
        3 => resident.clone().prop_map(Op::Select),
        4 => (plot.clone(), crop.clone()).prop_map(|(p, c)| Op::Plant(p, c)),
        1 => (crop, plot.clone(), plot.clone()).prop_map(|(c, a, b)| Op::SweepPlant(c, a, b)),
        3 => plot.clone().prop_map(Op::Harvest),
        1 => (plot.clone(), plot).prop_map(|(a, b)| Op::SweepHarvest(a, b)),
        1 => Just(Op::BuyFeedMill),
        1 => Just(Op::BuyOven),
        1 => Just(Op::BuyFarmShop),
        2 => Just(Op::QueueBread),
        1 => Just(Op::CollectOven),
        2 => Just(Op::QueueChickenFeed),
        1 => Just(Op::CollectFeedMill),
        2 => (item.clone(), 1..4u32).prop_map(|(i, q)| Op::Stock(i, q)),
        1 => (item.clone(), 1..4u32).prop_map(|(i, q)| Op::Unstock(i, q)),
        1 => (item.clone(), 1..4u32).prop_map(|(i, q)| Op::Sell(i, q)),
        1 => (item.clone(), 1..4u32).prop_map(|(i, q)| Op::Buy(i, q)),
        1 => (item, 1..4u32).prop_map(|(i, q)| Op::Discard(i, q)),
        1 => Just(Op::FulfillFirstOrder),
        1 => resident.clone().prop_map(Op::CancelHeadTask),
        1 => resident.prop_map(Op::ReorderLastFirst),
        6 => (0..ADVANCE_MS.len()).prop_map(Op::Advance),
        1 => Just(Op::SaveReload),
    ]
}

/// Supported operations, plus unsupported ones at `target.unsupported_weight` (out of 10).
fn target_op(target: &Target) -> BoxedStrategy<Op> {
    let unsupported = target.unsupported;
    let supported = op().prop_filter("supported by the target", move |op| !unsupported(op));
    if target.unsupported_weight == 0 {
        return supported.boxed();
    }
    prop_oneof![
        10 => supported,
        target.unsupported_weight =>
            op().prop_filter("unsupported by the target", unsupported),
    ]
    .boxed()
}

fn case(target: &Target) -> impl Strategy<Value = (Start, Vec<Op>)> {
    (
        prop_oneof![
            Just(Start::FirstHarvest),
            Just(Start::Fresh),
            Just(Start::Mature)
        ],
        prop::collection::vec(target_op(target), 1..=MAX_OPS),
    )
}

fn s(value: &str) -> String {
    value.to_owned()
}

fn head_task(farm: &FarmState, resident: &str) -> String {
    farm.resident_task_queues
        .get(resident)
        .and_then(|queue| queue.first())
        .map_or_else(|| s("missing-task"), |task| task.id.clone())
}

fn resolve(op: &Op, farm: &FarmState) -> Option<FarmCommand> {
    Some(match *op {
        Op::Select(r) => FarmCommand::SelectResident {
            resident_id: s(RESIDENTS[r]),
        },
        Op::Plant(p, c) => FarmCommand::PlantCrop {
            plot_id: s(PLOTS[p]),
            crop_id: s(CROPS[c]),
        },
        Op::SweepPlant(c, a, b) => FarmCommand::SweepPlant {
            crop_id: s(CROPS[c]),
            plot_ids: vec![s(PLOTS[a]), s(PLOTS[b])],
        },
        Op::Harvest(p) => FarmCommand::HarvestCrop {
            plot_id: s(PLOTS[p]),
        },
        Op::SweepHarvest(a, b) => FarmCommand::SweepHarvest {
            plot_ids: vec![s(PLOTS[a]), s(PLOTS[b])],
            harvest_mode: None,
        },
        Op::BuyFeedMill => FarmCommand::BuyStructure {
            structure_kind: StructureKind::FeedMill,
            tile: Tile { x: 4, y: 1 },
        },
        Op::BuyOven => FarmCommand::BuyFarmhouseUpgrade {
            upgrade_kind: my_farm_core::FarmhouseUpgradeKind::Oven,
        },
        Op::BuyFarmShop => FarmCommand::BuyStructure {
            structure_kind: StructureKind::FarmShop,
            tile: Tile { x: 3, y: 17 },
        },
        Op::QueueBread => FarmCommand::QueueOvenRecipe {
            recipe_id: s("bread"),
        },
        Op::CollectOven => FarmCommand::CollectOvenJob,
        Op::QueueChickenFeed => FarmCommand::QueueRecipe {
            machine_id: s("machine-1"),
            recipe_id: s("chicken_feed"),
        },
        Op::CollectFeedMill => FarmCommand::CollectMachineJob {
            machine_id: s("machine-1"),
        },
        Op::Stock(i, quantity) => FarmCommand::StockFarmShop {
            item_id: s(ITEMS[i]),
            quantity,
        },
        Op::Unstock(i, quantity) => FarmCommand::UnstockFarmShop {
            item_id: s(ITEMS[i]),
            quantity,
        },
        Op::Sell(i, quantity) => FarmCommand::SellMarketItem {
            item_id: s(ITEMS[i]),
            quantity,
        },
        Op::Buy(i, quantity) => FarmCommand::BuyMarketItem {
            item_id: s(ITEMS[i]),
            quantity,
        },
        Op::Discard(i, quantity) => FarmCommand::DiscardInventory {
            item_id: s(ITEMS[i]),
            quantity,
        },
        Op::FulfillFirstOrder => FarmCommand::FulfillDeliveryOrder {
            order_id: farm
                .delivery_orders
                .first()
                .map_or_else(|| s("missing-order"), |order| order.id.clone()),
        },
        Op::CancelHeadTask(r) => FarmCommand::CancelResidentTask {
            resident_id: s(RESIDENTS[r]),
            task_id: head_task(farm, RESIDENTS[r]),
        },
        Op::ReorderLastFirst(r) => {
            let queue = farm.resident_task_queues.get(RESIDENTS[r]);
            FarmCommand::ReorderResidentTask {
                resident_id: s(RESIDENTS[r]),
                task_id: queue
                    .and_then(|queue| queue.last())
                    .map_or_else(|| s("missing-task"), |task| task.id.clone()),
                before_task_id: queue.and_then(|queue| queue.first()).map(|t| t.id.clone()),
            }
        }
        Op::Advance(_) | Op::SaveReload => return None,
    })
}

/// Every item a Farm holds: stored, carried by Residents and stocked in the Farm Shop.
fn item_totals(farm: &FarmState) -> BTreeMap<String, u32> {
    let mut totals = BTreeMap::new();
    let carried = farm
        .resident_inventories
        .values()
        .flat_map(|inventory| &inventory.items);
    for (item, quantity) in farm.inventory.iter().chain(carried) {
        *totals.entry(item.clone()).or_insert(0) += quantity;
    }
    for stack in farm.farm_shop.iter().flat_map(|shop| &shop.stock) {
        *totals.entry(stack.item_id.clone()).or_insert(0) += stack.quantity;
    }
    totals.retain(|_, quantity| *quantity > 0);
    totals
}

/// Cumulative reward ledger used to detect a reward granted more often than it was earned.
#[derive(Default)]
struct Ledger {
    planted: BTreeMap<String, u32>,
    harvested: BTreeMap<String, u32>,
    queued: BTreeMap<String, u32>,
    collected: BTreeMap<String, u32>,
    fulfilled: BTreeSet<String>,
}

impl Ledger {
    fn new(farm: &FarmState) -> Self {
        let mut ledger = Self::default();
        for crop in farm
            .field_plots
            .iter()
            .filter_map(|plot| plot.crop.as_ref())
        {
            *ledger.planted.entry(crop.item_id.clone()).or_insert(0) += 1;
        }
        let jobs = farm.machines.iter().flat_map(|machine| &machine.queue);
        for recipe in jobs
            .map(|job| &job.recipe_id)
            .chain(farm.oven.queue.iter().map(|job| &job.recipe_id))
        {
            *ledger.queued.entry(recipe.clone()).or_insert(0) += 1;
        }
        ledger
    }

    fn record(&mut self, events: &[FarmEvent], problems: &mut Vec<String>) {
        for event in events {
            match event {
                FarmEvent::CropPlanted { crop_id } => {
                    *self.planted.entry(crop_id.clone()).or_insert(0) += 1;
                }
                FarmEvent::CropHarvested { crop_id, .. } => {
                    let harvested = self.harvested.entry(crop_id.clone()).or_insert(0);
                    *harvested += 1;
                    let planted = self.planted.get(crop_id).copied().unwrap_or(0);
                    if *harvested > planted {
                        problems.push(format!(
                            "duplicate reward: {crop_id} harvested {harvested}x but planted {planted}x"
                        ));
                    }
                }
                FarmEvent::RecipeQueued { recipe_id } => {
                    *self.queued.entry(recipe_id.clone()).or_insert(0) += 1;
                }
                FarmEvent::MachineJobCollected { recipe_id } => {
                    let collected = self.collected.entry(recipe_id.clone()).or_insert(0);
                    *collected += 1;
                    let queued = self.queued.get(recipe_id).copied().unwrap_or(0);
                    if *collected > queued {
                        problems.push(format!(
                            "duplicate reward: {recipe_id} collected {collected}x but queued {queued}x"
                        ));
                    }
                }
                FarmEvent::DeliveryOrderFulfilled { order_id }
                    if !self.fulfilled.insert(order_id.clone()) =>
                {
                    problems.push(format!(
                        "duplicate reward: Delivery Order {order_id} fulfilled twice"
                    ));
                }
                _ => {}
            }
        }
    }
}

fn exclusive(work: &ResidentTaskStepWork) -> bool {
    matches!(
        work,
        ResidentTaskStepWork::PlantCrop { .. }
            | ResidentTaskStepWork::HarvestCrop { .. }
            | ResidentTaskStepWork::CollectMachineJob { .. }
            | ResidentTaskStepWork::CollectOvenJob { .. }
            | ResidentTaskStepWork::FeedAnimal
            | ResidentTaskStepWork::CollectAnimalProduct { .. }
    )
}

/// State invariants that must hold after every transition.
fn check_state(farm: &FarmState, problems: &mut Vec<String>) {
    // Planting, harvesting, collecting and animal care are exclusive: admission rejects a
    // second claim on the same Field Plot, machine/Oven output or animal. Queueing more
    // Oven/machine jobs and stocking the Farm Shop are admitted back to back by design, so
    // those Steps share their target like the Silo and Barn.
    let mut claimed_by: BTreeMap<String, String> = BTreeMap::new();
    for task in farm.resident_task_queues.values().flatten() {
        let targets = task
            .steps
            .iter()
            .filter(|step| exclusive(&step.work))
            .filter_map(|step| step.claimed_work_target())
            .map(|target| format!("{target:?}"))
            .collect::<BTreeSet<_>>();
        for target in targets {
            if let Some(other) = claimed_by.insert(target.clone(), task.id.clone()) {
                problems.push(format!("{target} reserved by both {other} and {}", task.id));
            }
        }
    }

    for item in ITEMS {
        let reserved = reserved_farm_shop_stock_pickups(farm, item);
        let stocked = farm
            .farm_shop
            .iter()
            .flat_map(|shop| &shop.stock)
            .filter(|stack| stack.item_id == item)
            .map(|stack| stack.quantity)
            .sum::<u32>();
        if reserved > stocked {
            problems.push(format!(
                "negative availability: {reserved} {item} Farm Shop stock reserved, {stocked} stocked"
            ));
        }
    }
}

fn stored_pickups(farm: &FarmState) -> BTreeMap<String, u32> {
    let mut pickups = BTreeMap::new();
    let steps = farm.resident_task_queues.values().flatten();
    for step in steps.flat_map(|task| &task.steps) {
        if let ResidentTaskStepWork::PickupItems { items, .. } = &step.work {
            for stack in items {
                *pickups.entry(stack.item_id.clone()).or_insert(0) += stack.quantity;
            }
        }
    }
    pickups
}

/// Admission never reserves more stored items than are available. Spending stock that
/// queued work already reserved is currently admitted and recovers through a blocked
/// pickup (see the "Not covered" note in `docs/acceptance/authored-scenarios.md`), so only
/// transitions that grow a reservation are checked.
fn check_admitted_pickups(before: &FarmState, after: &FarmState, problems: &mut Vec<String>) {
    let was = stored_pickups(before);
    for (item, reserved) in stored_pickups(after) {
        let stored = after.inventory.get(&item).copied().unwrap_or(0);
        if reserved > was.get(&item).copied().unwrap_or(0) && reserved > stored {
            problems.push(format!(
                "negative availability: admitted {reserved} {item} pickups, {stored} stored"
            ));
        }
    }
}

/// Items may only increase on a transition that reports what produced them: an event, or a
/// newly claimed crop unlock (its starter stock is granted silently on the first transition
/// after a level is reached).
fn check_items(
    before: &FarmState,
    after: &FarmState,
    events: &[FarmEvent],
    problems: &mut Vec<String>,
) {
    if !events.is_empty() || after.claimed_crop_unlocks.len() > before.claimed_crop_unlocks.len() {
        return;
    }
    let (before, after) = (item_totals(before), item_totals(after));
    for (item, quantity) in &after {
        let was = before.get(item).copied().unwrap_or(0);
        if *quantity > was {
            problems.push(format!("{item} grew {was} -> {quantity} without any event"));
        }
    }
}

pub struct Run {
    pub transcript: Vec<String>,
    pub steps: Vec<ScenarioStep>,
    pub farm: FarmState,
}

pub struct Violation {
    pub problems: Vec<String>,
    pub run: Box<Run>,
}

/// Runs one generated sequence on the target runtime, checking every transition.
pub fn run(
    target: &Target,
    start: Start,
    ops: &[Op],
    save_every_boundary: bool,
) -> Result<Run, Violation> {
    let (mut runtime, mut oracle) = target.open_runtimes(start);
    let tools = tool_totals(&runtime.farm());
    let mut ledger = Ledger::new(&runtime.farm());
    let mut run = Run {
        transcript: Vec::new(),
        steps: Vec::new(),
        farm: runtime.farm(),
    };
    let mut problems = Vec::new();
    check_state(&run.farm, &mut problems);

    for (index, op) in ops.iter().enumerate() {
        let before = runtime.farm();
        let unsupported = (target.unsupported)(op);
        // The oracle sees every supported transition; its events stand in for elapsed
        // events the runtime under test does not report.
        let mut active_oracle = oracle.as_mut().filter(|_| !unsupported);
        let events = if let Some(command) = resolve(op, &before) {
            let now = before.last_update_ms;
            let record = runtime.command(command.clone(), now);
            run.transcript.push(format!(
                "#{index} t={now} {} -> {}",
                serde_json::to_string(&command).unwrap(),
                serde_json::to_string(&record).unwrap()
            ));
            if !record.accepted && runtime.farm() != before {
                problems.push(format!("#{index}: rejected Command mutated the Farm"));
            }
            if unsupported && record.accepted {
                problems.push(format!("#{index}: unsupported Command was accepted"));
            }
            if let Some(oracle) = active_oracle.as_mut() {
                let expected = oracle.command(command.clone(), now);
                if expected != record {
                    problems.push(format!(
                        "#{index}: oracle reported {}",
                        serde_json::to_string(&expected).unwrap()
                    ));
                }
            }
            run.steps.push(ScenarioStep::Command {
                command,
                outcome: if record.accepted {
                    CommandExpectation::Accepted
                } else {
                    CommandExpectation::Rejected
                },
            });
            record.events
        } else if let Op::Advance(choice) = op {
            let ms = ADVANCE_MS[*choice];
            let now = before.last_update_ms + ms;
            let mut events = runtime.advance(now);
            if let Some(oracle) = active_oracle.as_mut() {
                let expected = oracle.advance(now);
                if events.is_empty() {
                    events = expected;
                } else if events != expected {
                    problems.push(format!("#{index}: oracle reported events {expected:?}"));
                }
            }
            run.transcript
                .push(format!("#{index} advance_by {ms} -> {events:?}"));
            run.steps.push(ScenarioStep::AdvanceBy { ms });
            events
        } else {
            runtime.save_reload();
            if let Some(oracle) = active_oracle.as_mut() {
                oracle.save_reload();
            }
            run.transcript.push(format!("#{index} save_reload"));
            run.steps.push(ScenarioStep::SaveReload);
            Vec::new()
        };
        let after = runtime.farm();
        if let Some(oracle) = active_oracle
            && oracle.farm() != after
        {
            problems.push("the runtime and its oracle hold different Farms".to_owned());
        }
        ledger.record(&events, &mut problems);
        check_items(&before, &after, &events, &mut problems);
        let custody = tool_totals(&after);
        if custody != tools {
            problems.push(format!("Tool custody changed {tools:?} -> {custody:?}"));
        }
        check_admitted_pickups(&before, &after, &mut problems);
        check_state(&after, &mut problems);
        if !problems.is_empty() {
            problems
                .iter_mut()
                .for_each(|p| *p = format!("after #{index}: {p}"));
            run.farm = after;
            return Err(Violation {
                problems,
                run: Box::new(run),
            });
        }
        if save_every_boundary {
            runtime.save_reload();
        }
    }
    run.farm = runtime.farm();
    Ok(run)
}

/// The minimized sequence as an authored-fixture body that `tests/scenarios/` can adopt.
pub fn fixture_json(target: &Target, start: Start, steps: &[ScenarioStep]) -> String {
    serde_json::to_string_pretty(&serde_json::json!({
        "format_version": scenario::SCENARIO_FORMAT_VERSION,
        "name": "generated-regression",
        "catalog": scenario::AUTHORED_CATALOG,
        "runtimes": [target.kind],
        "start": start.scenario_start(),
        "steps": steps,
    }))
    .unwrap()
}

/// Checks one generated case; the error is a bounded, replayable report.
pub fn check_case(target: &Target, start: Start, ops: &[Op]) -> Result<(), String> {
    let report = |problems: &[String], run: &Run| {
        let tail = run.transcript.len().saturating_sub(12);
        format!(
            "generated sequence ({:?}, {start:?}, {} ops) failed:\n  - {}\n  transcript tail:\n    {}\n  minimized fixture:\n{}",
            target.kind,
            ops.len(),
            problems.join("\n  - "),
            run.transcript[tail..].join("\n    "),
            fixture_json(target, start, &run.steps)
        )
    };
    let plain = run(target, start, ops, false).map_err(|v| report(&v.problems, &v.run))?;
    let saved = run(target, start, ops, true).map_err(|v| report(&v.problems, &v.run))?;
    if plain.transcript != saved.transcript || plain.farm != saved.farm {
        let at = plain
            .transcript
            .iter()
            .zip(&saved.transcript)
            .position(|(a, b)| a != b);
        return Err(report(
            &[format!(
                "save/reload after every transition diverged (first differing line {at:?})"
            )],
            &plain,
        ));
    }
    Ok(())
}

/// Fixed seed and case count keep the merge gate reproducible. Explore further with
/// `PROPTEST_RNG_SEED=<n>` and/or `PROPTEST_CASES=<n>`; any failure found is persisted to
/// `<test file>.proptest-regressions` and replayed first on every later run.
fn runner(target: &Target) -> TestRunner {
    let defaults = Config::default();
    TestRunner::new(Config {
        cases: std::env::var_os("PROPTEST_CASES").map_or(CASES, |_| defaults.cases),
        rng_seed: match defaults.rng_seed {
            RngSeed::Random => RngSeed::Fixed(FIXED_SEED),
            seed => seed,
        },
        failure_persistence: Some(Box::new(FileFailurePersistence::SourceParallel(
            "proptest-regressions",
        ))),
        source_file: Some(target.source_file),
        ..defaults
    })
}

/// Proptest's shrinking deletes each element at most once, so a deletion that only becomes
/// possible after another shrink is missed. Finish with greedy single-op deletion until no
/// op can be removed while the property still fails (a 1-minimal sequence).
fn minimize(start: Start, mut ops: Vec<Op>, fails: impl Fn(Start, &[Op]) -> bool) -> Vec<Op> {
    let mut index = 0;
    while index < ops.len() {
        let mut candidate = ops.clone();
        candidate.remove(index);
        if fails(start, &candidate) {
            ops = candidate;
            index = 0;
        } else {
            index += 1;
        }
    }
    ops
}

/// Runs a property over generated cases; on failure returns the minimized case and report.
fn find_minimal_failure(
    target: &Target,
    mut runner: TestRunner,
    property: impl Fn(Start, &[Op]) -> Result<(), String>,
) -> Option<(Start, Vec<Op>, String)> {
    let result = runner.run(&case(target), |(start, ops)| {
        property(start, &ops).map_err(TestCaseError::fail)
    });
    match result {
        Ok(()) => None,
        Err(TestError::Fail(_, (start, ops))) => {
            let ops = minimize(start, ops, |start, ops| property(start, ops).is_err());
            let report = property(start, &ops).expect_err("minimized case still fails");
            Some((start, ops, report))
        }
        Err(TestError::Abort(reason)) => panic!("generated checks aborted: {reason}"),
    }
}

/// The invariant gate: no generated case may fail.
pub fn assert_invariants(target: &Target) {
    let property = |start: Start, ops: &[Op]| check_case(target, start, ops);
    if let Some((start, ops, report)) = find_minimal_failure(target, runner(target), property) {
        panic!("{report}\nminimal ops ({start:?}): {ops:?}");
    }
}

/// A deliberately injected failure ("no harvest may complete") must minimize to the shortest
/// replayable sequence and be reported as an authored-fixture body naming the target runtime.
pub fn assert_injected_failure_minimizes(target: &Target) {
    let runner = TestRunner::new(Config {
        cases: 256,
        rng_seed: RngSeed::Fixed(FIXED_SEED),
        failure_persistence: None,
        ..Config::default()
    });
    let injected = |start: Start, ops: &[Op]| {
        let run = run(target, start, ops, false).map_err(|v| v.problems.join("; "))?;
        let harvested = run
            .transcript
            .iter()
            .any(|line| line.contains("CropHarvested") || line.contains("crop_harvested"));
        if harvested {
            return Err(fixture_json(target, start, &run.steps));
        }
        Ok(())
    };
    let (start, ops, report) =
        find_minimal_failure(target, runner, injected).expect("the injected failure was not found");
    assert!(
        ops.len() <= 6,
        "minimization kept {} ops: {ops:?}",
        ops.len()
    );
    for index in 0..ops.len() {
        let mut shorter = ops.clone();
        shorter.remove(index);
        assert!(
            injected(start, &shorter).is_ok(),
            "op #{index} of {ops:?} is not needed to reproduce"
        );
    }
    let fixture: serde_json::Value = serde_json::from_str(&report)
        .unwrap_or_else(|e| panic!("fixture JSON report ({e}): {report}"));
    assert_eq!(fixture["format_version"], scenario::SCENARIO_FORMAT_VERSION);
    assert_eq!(fixture["runtimes"], serde_json::json!([target.kind]));
    assert_eq!(
        fixture["steps"].as_array().map(Vec::len),
        Some(ops.len()),
        "{start:?} {ops:?}"
    );
}
