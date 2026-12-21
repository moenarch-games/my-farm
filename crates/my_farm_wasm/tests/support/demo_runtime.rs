//! The browser-local Demo Farm driven only through its public surface (`command_json`,
//! `farm_json` polls and its save format), for the shared scenario and generated checks.
use crate::scenario::{CommandRecord, RuntimeKind, ScenarioRuntime};
use my_farm_core::{
    CatalogDocument, CommandRequest, CommandResponse, FARM_STATE_SCHEMA_VERSION, FarmCommand,
    FarmEvent, FarmResponse, FarmState,
};
use my_farm_wasm::{DemoFarmRuntime, demo_catalog};
use serde_json::{Value, json};

pub struct DemoRuntime {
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

    pub fn start(farm: FarmState) -> Self {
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
