//! Bounded generated Command-sequence checks on the full local runtime (#127). The generator,
//! invariants and minimization live in `support/generated.rs`, shared with the Demo Farm.
#[path = "support/generated.rs"]
mod generated;
#[path = "support/scenario.rs"]
mod scenario;

use generated::{Target, assert_injected_failure_minimizes, assert_invariants};
use my_farm_core::{CatalogDocument, FarmState};
use scenario::{CoreRuntime, RuntimeKind, ScenarioRuntime};

const LOCAL: Target = Target {
    kind: RuntimeKind::LocalServer,
    catalog: CatalogDocument::default_catalog,
    open: |farm: FarmState| {
        Box::new(CoreRuntime::new(CatalogDocument::default_catalog(), farm))
            as Box<dyn ScenarioRuntime>
    },
    oracle: None,
    unsupported: |_| false,
    unsupported_weight: 0,
    source_file: file!(),
};

#[test]
fn generated_command_sequences_keep_farm_invariants() {
    assert_invariants(&LOCAL);
}

#[test]
fn an_injected_failure_shrinks_to_a_minimal_replayable_sequence() {
    assert_injected_failure_minimizes(&LOCAL);
}
