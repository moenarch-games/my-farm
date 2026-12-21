//! Replays every authored scenario fixture on the full local runtime (#127).
#[path = "support/scenario.rs"]
mod scenario;

use my_farm_core::CatalogDocument;
use scenario::{CoreRuntime, RuntimeKind, ScenarioRuntime, initial_farm, load_fixtures};

#[test]
fn authored_scenarios_replay_on_the_local_runtime() {
    let catalog = CatalogDocument::default_catalog();
    let mut failures = Vec::new();
    let mut replayed = 0;
    for fixture in load_fixtures() {
        if !fixture.runtimes.contains(&RuntimeKind::LocalServer) {
            continue;
        }
        let result = scenario::replay_all_modes(&fixture, || {
            Box::new(CoreRuntime::new(
                catalog.clone(),
                initial_farm(&fixture.start, &catalog),
            )) as Box<dyn ScenarioRuntime>
        });
        match result {
            Ok(_) => replayed += 1,
            Err(failure) => failures.push(failure),
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
    assert!(
        replayed >= 6,
        "expected all authored fixtures, replayed {replayed}"
    );
}

#[test]
fn authored_scenarios_cover_pickup_work_deposit_and_tool_return_boundaries() {
    let covered = load_fixtures()
        .iter()
        .flat_map(|fixture| fixture.expect.boundaries.clone())
        .collect::<std::collections::BTreeSet<_>>();
    for boundary in [
        "pickup_tools",
        "pickup_items",
        "plant_crop",
        "harvest_crop",
        "deposit_items",
        "return_tools",
    ] {
        assert!(
            covered.contains(boundary),
            "no fixture requires the `{boundary}` save/reload boundary"
        );
    }
}

#[test]
fn a_wrong_expectation_produces_a_bounded_replayable_failure() {
    let catalog = CatalogDocument::default_catalog();
    let mut fixture = load_fixtures()
        .into_iter()
        .find(|fixture| fixture.name == "first-bread")
        .expect("first-bread fixture");
    fixture.expect.coins += 1;
    let mut runtime = CoreRuntime::new(catalog.clone(), initial_farm(&fixture.start, &catalog));
    let failure = scenario::replay(&fixture, &mut runtime, scenario::ReplayMode::Uninterrupted)
        .expect_err("injected wrong expectation must fail");
    let report = failure.to_string();
    assert!(report.contains("scenario `first-bread` failed on LocalServer"));
    assert!(report.contains("coins: expected"));
    assert!(report.contains("transcript (last"));
    assert!(report.lines().count() <= 4 + failure.problems.len() + 24);
}
