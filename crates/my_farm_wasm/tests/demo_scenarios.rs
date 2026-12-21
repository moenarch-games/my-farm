//! Replays the authored scenarios marked `demo_farm` through the real browser-local Demo Farm
//! runtime and its save format, then compares them with the full local runtime (#127).
#[path = "support/demo_runtime.rs"]
mod demo_runtime;
#[path = "../../my_farm_core/tests/support/scenario.rs"]
mod scenario;

use demo_runtime::DemoRuntime;
use my_farm_core::CatalogDocument;
use my_farm_wasm::demo_catalog;
use scenario::{
    CoreRuntime, RuntimeKind, ScenarioRuntime, initial_farm, load_fixtures, replay_all_modes,
};

#[test]
fn demo_available_scenarios_replay_on_the_demo_farm_and_match_the_local_runtime() {
    let full_catalog = CatalogDocument::default_catalog();
    let mut failures = Vec::new();
    let mut replayed = 0;
    for fixture in load_fixtures() {
        if !fixture.runtimes.contains(&RuntimeKind::DemoFarm) {
            continue;
        }
        let demo = replay_all_modes(&fixture, || {
            Box::new(DemoRuntime::start(initial_farm(
                &fixture.start,
                &demo_catalog(),
            ))) as Box<dyn ScenarioRuntime>
        });
        let local = replay_all_modes(&fixture, || {
            Box::new(CoreRuntime::new(
                full_catalog.clone(),
                initial_farm(&fixture.start, &full_catalog),
            )) as Box<dyn ScenarioRuntime>
        });
        match (demo, local) {
            (Ok(mut demo), Ok(local)) => {
                // Level is the one authored per-runtime difference (Demo level thresholds).
                demo.level = local.level;
                if demo != local {
                    failures.push(format!(
                        "scenario `{}`: Demo Farm and local runtime disagree on the authoritative Farm",
                        fixture.name
                    ));
                }
                replayed += 1;
            }
            (demo, local) => {
                failures.extend(demo.err());
                failures.extend(local.err());
            }
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
    assert!(
        replayed >= 5,
        "expected the Demo Farm fixtures, replayed {replayed}"
    );
}
