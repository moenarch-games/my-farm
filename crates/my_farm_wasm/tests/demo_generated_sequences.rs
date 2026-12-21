//! Bounded generated Command-sequence checks on the browser-local Demo Farm (#127).
//!
//! The same generator and invariants as the full local runtime (`my_farm_core` tests,
//! `support/generated.rs`), driven through the real `DemoFarmRuntime` command, poll and
//! save/load surface. The core runtime with the Demo catalog is the oracle: on the common
//! feature set both must report the same Command outcomes and hold the same Farm after every
//! transition. Commands the Demo does not offer are still generated and must be rejected
//! without changing the Farm.
#[path = "support/demo_runtime.rs"]
mod demo_runtime;
#[path = "../../my_farm_core/tests/support/generated.rs"]
mod generated;
#[path = "../../my_farm_core/tests/support/scenario.rs"]
mod scenario;

use demo_runtime::DemoRuntime;
use generated::{Op, Target, assert_injected_failure_minimizes, assert_invariants};
use my_farm_core::FarmState;
use my_farm_wasm::demo_catalog;
use scenario::{CoreRuntime, RuntimeKind, ScenarioRuntime};

/// Operations outside the Demo's feature set: other machines, the Farm Shop, the market,
/// discarding and Delivery Orders.
fn demo_unsupported(op: &Op) -> bool {
    matches!(
        op,
        Op::BuyFeedMill
            | Op::BuyFarmShop
            | Op::QueueChickenFeed
            | Op::Stock(..)
            | Op::Unstock(..)
            | Op::Sell(..)
            | Op::Buy(..)
            | Op::Discard(..)
            | Op::FulfillFirstOrder
    )
}

const DEMO: Target = Target {
    kind: RuntimeKind::DemoFarm,
    catalog: demo_catalog,
    open: |farm: FarmState| Box::new(DemoRuntime::start(farm)) as Box<dyn ScenarioRuntime>,
    oracle: Some(|farm: FarmState| {
        Box::new(CoreRuntime::new(demo_catalog(), farm)) as Box<dyn ScenarioRuntime>
    }),
    unsupported: demo_unsupported,
    unsupported_weight: 1,
    source_file: file!(),
};

#[test]
fn generated_command_sequences_keep_farm_invariants_on_the_demo_farm() {
    assert_invariants(&DEMO);
}

#[test]
fn an_injected_failure_on_the_demo_farm_shrinks_to_a_minimal_replayable_sequence() {
    assert_injected_failure_minimizes(&DEMO);
}
