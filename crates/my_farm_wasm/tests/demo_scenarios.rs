//! Replays the authored scenarios marked `demo_farm` through the real browser-local Demo Farm
//! runtime and its save format, then compares them with the full local runtime (#127).
#[path = "../../my_farm_core/tests/support/scenario.rs"]
mod scenario;

use my_farm_core::{
    CatalogDocument, CommandRequest, CommandResponse, FARM_STATE_SCHEMA_VERSION, FarmCommand,
    FarmEvent, FarmResponse, FarmState,
};
use my_farm_wasm::{DemoFarmRuntime, demo_catalog};
use scenario::{
    CommandRecord, CoreRuntime, RuntimeKind, ScenarioRuntime, initial_farm, load_fixtures,
    replay_all_modes,
};
use serde_json::{Value, json};

struct DemoRuntime {
    catalog: CatalogDocument,
    runtime: DemoFarmRuntime,
}

impl DemoRuntime {
    fn load(catalog: CatalogDocument, save: String, now_ms: i64) -> Self {
        let mut runtime = DemoFarmRuntime::new(Some(save), now_ms as f64);
        let response: FarmResponse =
            serde_json::from_str(&runtime.farm_json(now_ms as f64)).unwrap();
        assert!(
            response.notice.is_none(),
            "Demo Farm reset the scenario save: {:?}",
            response.notice
        );
        Self { catalog, runtime }
    }

    fn start(farm: FarmState) -> Self {
        let now_ms = farm.last_update_ms;
        let save = json!({
            "schema_version": FARM_STATE_SCHEMA_VERSION,
            "version": 0,
            "farm": farm,
        });
        Self::load(demo_catalog(), save.to_string(), now_ms)
    }

    fn save(&self) -> Value {
        serde_json::from_str(&self.runtime.save_json()).unwrap()
    }
}

impl ScenarioRuntime for DemoRuntime {
    fn kind(&self) -> RuntimeKind {
        RuntimeKind::DemoFarm
    }
    fn catalog(&self) -> &CatalogDocument {
        &self.catalog
    }
    fn command(&mut self, command: FarmCommand, now_ms: i64) -> CommandRecord {
        let request = CommandRequest {
            expected_version: self.save()["version"].as_u64().unwrap(),
            command,
        };
        let response: CommandResponse = serde_json::from_str(
            &self
                .runtime
                .command_json(&serde_json::to_string(&request).unwrap(), now_ms as f64),
        )
        .unwrap();
        CommandRecord {
            accepted: response.accepted,
            error: response.error,
            events: response.events,
        }
    }
    fn advance(&mut self, now_ms: i64) -> Vec<FarmEvent> {
        // The browser polls `farm_json`; it reports a view, not elapsed events.
        self.runtime.farm_json(now_ms as f64);
        Vec::new()
    }
    fn farm(&self) -> FarmState {
        serde_json::from_value(self.save()["farm"].clone()).unwrap()
    }
    fn save_reload(&mut self) {
        let now_ms = self.farm().last_update_ms;
        *self = Self::load(self.catalog.clone(), self.runtime.save_json(), now_ms);
    }
}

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
