use crate::{
    CatalogDocument, FarmhouseUpgradeKind, ItemKind, ItemStack, MachineKind, ShelterDef,
    ShelterKind, ToolKind, ToolStack, default_tool_stock,
};
use schemars::JsonSchema;
use serde::{Deserialize, Deserializer, Serialize, de};
use std::collections::BTreeMap;
use ts_rs::TS;

pub const DEFAULT_RESIDENT_TASK_STEP_DURATION_MS: i64 = 2_000;
pub const DEFAULT_RESIDENT_ITEM_CAPACITY: u32 = 30;
pub const FARM_STATE_SCHEMA_VERSION: u32 = 2;

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct Tile {
    pub x: i32,
    pub y: i32,
}

impl Tile {
    pub fn new(x: i32, y: i32) -> Self {
        Self { x, y }
    }
}

#[derive(Debug, Clone, Serialize, JsonSchema, TS, PartialEq, Eq)]
pub struct FarmState {
    pub schema_version: u32,
    #[ts(type = "number")]
    pub last_update_ms: i64,
    pub xp: u32,
    pub level: u32,
    pub coins: u32,
    pub silo_capacity: u32,
    #[serde(default = "default_storage_upgrade_tier")]
    pub silo_upgrade_tier: u32,
    #[serde(default = "default_silo_tile")]
    pub silo_tile: Tile,
    pub barn_capacity: u32,
    #[serde(default = "default_storage_upgrade_tier")]
    pub barn_upgrade_tier: u32,
    #[serde(default = "default_barn_tile")]
    pub barn_tile: Tile,
    pub inventory: BTreeMap<String, u32>,
    #[serde(default = "default_tool_stock")]
    pub farmhouse_tool_stock: BTreeMap<ToolKind, u32>,
    #[serde(default = "default_claimed_crop_unlocks")]
    pub claimed_crop_unlocks: Vec<String>,
    pub field_plots: Vec<FieldPlot>,
    pub machines: Vec<MachineState>,
    #[serde(default)]
    pub owned_farmhouse_upgrades: Vec<FarmhouseUpgradeKind>,
    #[serde(default = "default_oven_state")]
    pub oven: OvenState,
    pub shelters: Vec<AnimalShelterState>,
    pub delivery_board_built: bool,
    #[serde(default = "default_delivery_board_tile")]
    pub delivery_board_tile: Tile,
    #[serde(default)]
    #[ts(optional)]
    pub tool_shed: Option<ToolShedState>,
    #[serde(default)]
    #[ts(optional)]
    pub farm_shop: Option<FarmShopState>,
    pub delivery_orders: Vec<DeliveryOrder>,
    #[serde(default = "default_residents")]
    pub residents: Vec<FarmResident>,
    #[serde(default = "default_selected_resident_id")]
    pub selected_resident_id: String,
    #[serde(default = "default_resident_locations")]
    pub resident_locations: BTreeMap<String, Tile>,
    #[serde(default = "default_resident_task_queues")]
    pub resident_task_queues: BTreeMap<String, Vec<ResidentTask>>,
    #[serde(default = "default_resident_inventories")]
    pub resident_inventories: BTreeMap<String, ResidentInventory>,
    #[serde(default)]
    pub blocked_resident_tasks: BTreeMap<String, BlockedResidentTask>,
    #[serde(default)]
    pub resident_harvest_cargo: BTreeMap<String, Vec<HarvestCargo>>,
    #[serde(default)]
    pub resident_last_harvest_deposit: BTreeMap<String, HarvestDepositReceipt>,
    #[serde(default = "default_house_interior")]
    pub house_interior: HouseInterior,
    #[ts(type = "number")]
    pub next_id: u64,
    #[serde(default)]
    pub concrete_chains: BTreeMap<String, crate::ConcreteChain>,
}

impl FarmState {
    /// Moves every saved point in Farm time by `by_ms`, so no remaining duration changes.
    ///
    /// A new timestamp field must be shifted here, or a clock rebase leaves it behind. Name it
    /// `*_at_ms` or `*_until_ms`: `tests/clock_rebase.rs` finds saved timestamps by those
    /// names and fails for one that did not move. Durations (`*_duration_ms`) are not shifted.
    pub(crate) fn shift_timestamps(&mut self, by_ms: i64) {
        let shift = |at_ms: &mut i64| *at_ms = at_ms.saturating_add(by_ms);
        shift(&mut self.last_update_ms);
        for crop in self
            .field_plots
            .iter_mut()
            .filter_map(|plot| plot.crop.as_mut())
        {
            shift(&mut crop.planted_at_ms);
            shift(&mut crop.ready_at_ms);
        }
        for job in self
            .machines
            .iter_mut()
            .flat_map(|machine| &mut machine.queue)
        {
            shift(&mut job.started_at_ms);
            shift(&mut job.ready_at_ms);
        }
        for job in &mut self.oven.queue {
            shift(&mut job.started_at_ms);
            shift(&mut job.ready_at_ms);
        }
        for animal in self
            .shelters
            .iter_mut()
            .flat_map(|shelter| &mut shelter.animals)
        {
            if let AnimalState::Producing {
                fed_at_ms,
                ready_at_ms,
            } = &mut animal.state
            {
                shift(fed_at_ms);
                shift(ready_at_ms);
            }
        }
        if let Some(shop) = &mut self.farm_shop {
            shift(&mut shop.next_customer_visit_at_ms);
            if let Some(sale) = &mut shop.current_sale {
                shift(&mut sale.sold_at_ms);
                shift(&mut sale.visible_until_ms);
            }
            if let Some(rejection) = &mut shop.current_rejection {
                shift(&mut rejection.visited_at_ms);
                shift(&mut rejection.visible_until_ms);
            }
        }
        for task in self.resident_task_queues.values_mut().flatten() {
            shift(&mut task.started_at_ms);
            shift(&mut task.ready_at_ms);
        }
        for receipt in self.resident_last_harvest_deposit.values_mut() {
            shift(&mut receipt.completed_at_ms);
        }
    }
}

impl<'de> Deserialize<'de> for FarmState {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let raw = FarmStateSerde::deserialize(deserializer)?;
        raw.into_farm_state().map_err(de::Error::custom)
    }
}

#[derive(Deserialize)]
struct FarmStateSerde {
    schema_version: u32,
    last_update_ms: i64,
    xp: u32,
    level: u32,
    coins: u32,
    silo_capacity: u32,
    #[serde(default = "default_storage_upgrade_tier")]
    silo_upgrade_tier: u32,
    #[serde(default = "default_silo_tile")]
    silo_tile: Tile,
    barn_capacity: u32,
    #[serde(default = "default_storage_upgrade_tier")]
    barn_upgrade_tier: u32,
    #[serde(default = "default_barn_tile")]
    barn_tile: Tile,
    inventory: BTreeMap<String, u32>,
    #[serde(default = "default_tool_stock")]
    farmhouse_tool_stock: BTreeMap<ToolKind, u32>,
    #[serde(default = "default_claimed_crop_unlocks")]
    claimed_crop_unlocks: Vec<String>,
    field_plots: Vec<FieldPlot>,
    #[serde(default)]
    machines: Vec<LegacyMachineState>,
    #[serde(default)]
    owned_farmhouse_upgrades: Vec<FarmhouseUpgradeKind>,
    #[serde(default)]
    oven: Option<OvenState>,
    shelters: Vec<AnimalShelterState>,
    delivery_board_built: bool,
    #[serde(default = "default_delivery_board_tile")]
    delivery_board_tile: Tile,
    #[serde(default)]
    tool_shed: Option<ToolShedState>,
    #[serde(default)]
    farm_shop: Option<FarmShopState>,
    delivery_orders: Vec<DeliveryOrder>,
    #[serde(default = "default_residents")]
    residents: Vec<FarmResident>,
    #[serde(default = "default_selected_resident_id")]
    selected_resident_id: String,
    #[serde(default = "default_resident_locations")]
    resident_locations: BTreeMap<String, Tile>,
    #[serde(default = "default_resident_task_queues")]
    resident_task_queues: BTreeMap<String, Vec<ResidentTask>>,
    #[serde(default = "default_resident_inventories")]
    resident_inventories: BTreeMap<String, ResidentInventory>,
    #[serde(default)]
    blocked_resident_tasks: BTreeMap<String, BlockedResidentTask>,
    #[serde(default)]
    resident_harvest_cargo: BTreeMap<String, Vec<HarvestCargo>>,
    #[serde(default)]
    resident_last_harvest_deposit: BTreeMap<String, HarvestDepositReceipt>,
    #[serde(default = "default_house_interior")]
    house_interior: HouseInterior,
    next_id: u64,
    #[serde(default)]
    concrete_chains: BTreeMap<String, crate::ConcreteChain>,
}

impl FarmStateSerde {
    fn into_farm_state(self) -> Result<FarmState, String> {
        if self.schema_version != FARM_STATE_SCHEMA_VERSION {
            return Err(format!(
                "unsupported farm save schema version: expected {}, found {}",
                FARM_STATE_SCHEMA_VERSION, self.schema_version
            ));
        }

        let forward_oven_present = self.oven.is_some();
        let legacy_bakery = self
            .machines
            .iter()
            .find(|machine| machine.kind == LegacyMachineKind::Bakery)
            .cloned();
        let mut farm = FarmState {
            schema_version: self.schema_version,
            last_update_ms: self.last_update_ms,
            xp: self.xp,
            level: self.level,
            coins: self.coins,
            silo_capacity: self.silo_capacity,
            silo_upgrade_tier: self.silo_upgrade_tier,
            silo_tile: self.silo_tile,
            barn_capacity: self.barn_capacity,
            barn_upgrade_tier: self.barn_upgrade_tier,
            barn_tile: self.barn_tile,
            inventory: self.inventory,
            farmhouse_tool_stock: self.farmhouse_tool_stock,
            claimed_crop_unlocks: self.claimed_crop_unlocks,
            field_plots: self.field_plots,
            machines: self
                .machines
                .into_iter()
                .filter_map(LegacyMachineState::into_forward_machine)
                .collect(),
            owned_farmhouse_upgrades: self.owned_farmhouse_upgrades,
            oven: self.oven.unwrap_or_else(default_oven_state),
            shelters: self.shelters,
            delivery_board_built: self.delivery_board_built,
            delivery_board_tile: self.delivery_board_tile,
            tool_shed: self.tool_shed,
            farm_shop: self.farm_shop,
            delivery_orders: self.delivery_orders,
            residents: self.residents,
            selected_resident_id: self.selected_resident_id,
            resident_locations: self.resident_locations,
            resident_task_queues: self.resident_task_queues,
            resident_inventories: self.resident_inventories,
            blocked_resident_tasks: self.blocked_resident_tasks,
            resident_harvest_cargo: self.resident_harvest_cargo,
            resident_last_harvest_deposit: self.resident_last_harvest_deposit,
            house_interior: self.house_interior,
            next_id: self.next_id,
            concrete_chains: self.concrete_chains,
        };

        ensure_resident_locations(&mut farm);
        ensure_resident_inventories(&mut farm);
        validate_harvest_observations(&farm)?;

        if let Some(legacy_bakery) = legacy_bakery {
            migrate_legacy_bakery(&mut farm, legacy_bakery, forward_oven_present);
        }

        Ok(farm)
    }
}

#[derive(Debug, Clone, Deserialize)]
struct LegacyMachineState {
    id: String,
    kind: LegacyMachineKind,
    tile: Tile,
    queue: Vec<MachineJob>,
}

impl LegacyMachineState {
    fn into_forward_machine(self) -> Option<MachineState> {
        match self.kind {
            LegacyMachineKind::Bakery => None,
            LegacyMachineKind::FeedMill => Some(MachineState {
                id: self.id,
                kind: MachineKind::FeedMill,
                tile: self.tile,
                queue: self.queue,
            }),
        }
    }
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum LegacyMachineKind {
    Bakery,
    FeedMill,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct FieldPlot {
    pub id: String,
    pub tile: Tile,
    pub crop: Option<PlantedCrop>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct PlantedCrop {
    pub item_id: String,
    #[ts(type = "number")]
    pub planted_at_ms: i64,
    #[ts(type = "number")]
    pub ready_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct MachineState {
    pub id: String,
    pub kind: MachineKind,
    pub tile: Tile,
    pub queue: Vec<MachineJob>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct ToolShedState {
    pub id: String,
    pub tile: Tile,
    #[serde(default = "default_tool_stock")]
    pub tool_stock: BTreeMap<ToolKind, u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct FarmShopState {
    pub id: String,
    pub tile: Tile,
    pub stock: Vec<ItemStack>,
    pub stock_capacity: u32,
    #[serde(default)]
    pub prices: BTreeMap<String, u32>,
    #[ts(type = "number")]
    pub next_customer_visit_at_ms: i64,
    #[ts(type = "number")]
    pub visit_count: u64,
    #[serde(default)]
    #[ts(optional)]
    pub current_sale: Option<FarmShopSaleWindow>,
    #[serde(default)]
    #[ts(optional)]
    pub current_rejection: Option<FarmShopRejectionWindow>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct FarmShopSaleWindow {
    pub id: String,
    pub item_id: String,
    pub quantity: u32,
    pub coins_gained: u32,
    #[ts(type = "number")]
    pub sold_at_ms: i64,
    #[ts(type = "number")]
    pub visible_until_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct FarmShopRejectionWindow {
    pub id: String,
    pub item_id: String,
    pub shop_price: u32,
    pub base_price: u32,
    pub sale_chance_bps: u32,
    #[ts(type = "number")]
    pub visited_at_ms: i64,
    #[ts(type = "number")]
    pub visible_until_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct MachineJob {
    pub id: String,
    pub recipe_id: String,
    #[ts(type = "number")]
    pub started_at_ms: i64,
    #[ts(type = "number")]
    pub ready_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum OvenJobStatus {
    PendingStart,
    Producing,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct OvenJob {
    pub id: String,
    pub recipe_id: String,
    #[serde(default = "default_oven_job_status")]
    pub status: OvenJobStatus,
    #[ts(type = "number")]
    pub started_at_ms: i64,
    #[ts(type = "number")]
    pub ready_at_ms: i64,
}

fn default_oven_job_status() -> OvenJobStatus {
    OvenJobStatus::Producing
}

impl OvenJob {
    pub fn from_producing_machine_job(job: MachineJob) -> Self {
        Self {
            id: job.id,
            recipe_id: job.recipe_id,
            status: OvenJobStatus::Producing,
            started_at_ms: job.started_at_ms,
            ready_at_ms: job.ready_at_ms,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct OvenState {
    pub id: String,
    pub queue: Vec<OvenJob>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct AnimalShelterState {
    pub id: String,
    pub kind: ShelterKind,
    pub tile: Tile,
    pub animals: Vec<AnimalSlot>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct AnimalSlot {
    pub id: String,
    pub state: AnimalState,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AnimalState {
    Idle,
    Producing {
        #[ts(type = "number")]
        fed_at_ms: i64,
        #[ts(type = "number")]
        ready_at_ms: i64,
    },
    Ready,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct DeliveryOrder {
    pub id: String,
    pub requirements: Vec<ItemStack>,
    pub reward_coins: u32,
    pub reward_xp: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct FarmResident {
    pub id: String,
    pub display_name: String,
}

/// Only currently carried harvest-origin units, bounded by physical inventory.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct HarvestCargo {
    pub task_id: String,
    pub crop_id: String,
    pub quantity: u32,
}

/// Last actual harvested-crop deposit, independent of later inventory spending.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct HarvestDepositReceipt {
    pub task_id: String,
    pub crop_id: String,
    #[ts(type = "number")]
    pub completed_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct ResidentInventory {
    pub items: BTreeMap<String, u32>,
    pub tools: BTreeMap<ToolKind, u32>,
    #[serde(default)]
    pub tool_sources: BTreeMap<ToolKind, ToolSourceRef>,
    pub item_capacity: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct ResidentTask {
    #[serde(default)]
    pub stop_requested: bool,
    pub id: String,
    pub kind: ResidentTaskKind,
    pub steps: Vec<ResidentTaskStep>,
    #[ts(type = "number")]
    pub started_at_ms: i64,
    #[ts(type = "number")]
    pub ready_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct BlockedResidentTask {
    pub task_id: String,
    pub reason: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct HouseInterior {
    pub rooms: Vec<Room>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct Room {
    pub id: String,
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub tiles: Vec<RoomTile>,
    pub decoration_placements: Vec<DecorationPlacement>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct RoomTile {
    pub x: u32,
    pub y: u32,
}

impl RoomTile {
    pub fn new(x: u32, y: u32) -> Self {
        Self { x, y }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct DecorationPlacement {
    pub id: String,
    pub decoration_id: String,
    pub tile: RoomTile,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ResidentTaskKind {
    FieldWork,
    ProductionWork,
    ShopWork,
}

#[derive(Debug, Clone, Serialize, JsonSchema, TS, PartialEq, Eq)]
pub struct ResidentTaskStep {
    pub reserved_work_target: ReservedWorkTarget,
    pub work: ResidentTaskStepWork,
    #[serde(default)]
    #[ts(optional)]
    pub approach_tile: Option<Tile>,
    #[serde(default)]
    pub walk_path: Vec<Tile>,
    #[serde(default)]
    #[ts(type = "number")]
    pub walk_duration_ms: i64,
    #[serde(default = "default_resident_task_step_duration_ms")]
    #[ts(type = "number")]
    pub work_duration_ms: i64,
    #[serde(default = "default_resident_task_step_duration_ms")]
    #[ts(type = "number")]
    pub duration_ms: i64,
}

impl<'de> Deserialize<'de> for ResidentTaskStep {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        #[derive(Deserialize)]
        struct RawResidentTaskStep {
            reserved_work_target: ReservedWorkTarget,
            work: ResidentTaskStepWork,
            #[serde(default)]
            approach_tile: Option<Tile>,
            #[serde(default)]
            walk_path: Vec<Tile>,
            #[serde(default)]
            walk_duration_ms: Option<i64>,
            #[serde(default)]
            work_duration_ms: Option<i64>,
            #[serde(default)]
            duration_ms: Option<i64>,
        }

        let raw = RawResidentTaskStep::deserialize(deserializer)?;
        let duration_ms = raw
            .duration_ms
            .unwrap_or_else(default_resident_task_step_duration_ms);
        let walk_duration_ms = raw.walk_duration_ms.unwrap_or(0);
        let work_duration_ms = raw
            .work_duration_ms
            .unwrap_or_else(|| (duration_ms - walk_duration_ms).max(0));
        Ok(Self {
            reserved_work_target: raw.reserved_work_target,
            work: raw.work,
            approach_tile: raw.approach_tile,
            walk_path: raw.walk_path,
            walk_duration_ms,
            work_duration_ms,
            duration_ms: raw
                .duration_ms
                .unwrap_or_else(|| walk_duration_ms + work_duration_ms),
        })
    }
}

/// One authoritative resource or presence a Resident Task Step needs.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum StepRequirement {
    /// The assigned Resident must be present (walking and working).
    Resident,
    /// A carried Tool copy must be in the Resident's custody.
    Tool { tool_kind: ToolKind },
    /// An exclusive work target, claimed while the Step is pending.
    WorkTarget { target: ReservedWorkTarget },
    /// A shared Structure (storage or Tool Source) the Resident must reach.
    Structure { target: ReservedWorkTarget },
}

/// Which part of a Step a requirement covers. Every Step is its walk then its work.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum StepRequirementSpan {
    /// From the Step's start (walk begins) through its end.
    WalkAndWork,
    /// From arrival (walk ends) through the Step's end.
    Work,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct StepRequirementDeclaration {
    pub requirement: StepRequirement,
    pub span: StepRequirementSpan,
}

/// A declared requirement placed on Farm time.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct StepRequirementWindow {
    pub requirement: StepRequirement,
    pub begins_at_ms: i64,
    pub ends_at_ms: i64,
}

impl ResidentTaskStepWork {
    /// The Tool this work needs while it is being performed.
    pub fn required_tool(&self) -> Option<ToolKind> {
        match self {
            Self::PlantCrop { .. } => Some(ToolKind::Hoe),
            Self::HarvestCrop { .. } => Some(ToolKind::Sickle),
            Self::StartOvenRecipe { .. } => Some(ToolKind::MixingBowl),
            Self::CollectOvenJob { .. } => Some(ToolKind::OvenMitt),
            Self::FeedAnimal => Some(ToolKind::FeedBucket),
            Self::CollectAnimalProduct { .. } => Some(ToolKind::CollectionPail),
            Self::CollectMachineJob { .. } => Some(ToolKind::Wrench),
            _ => None,
        }
    }
}

impl ResidentTaskStep {
    /// The resources/presence this Step requires and which part of the Step each covers.
    /// Derived from the saved Step, so save/reload preserves it without a second ledger.
    pub fn requirements(&self) -> Vec<StepRequirementDeclaration> {
        let mut declared = Vec::new();
        if self.requires_resident() {
            declared.push(StepRequirementDeclaration {
                requirement: StepRequirement::Resident,
                span: StepRequirementSpan::WalkAndWork,
            });
        }
        if let Some(tool_kind) = self.work.required_tool() {
            declared.push(StepRequirementDeclaration {
                requirement: StepRequirement::Tool { tool_kind },
                span: StepRequirementSpan::Work,
            });
        }
        let target = self.reserved_work_target.clone();
        declared.push(StepRequirementDeclaration {
            requirement: if self.claimed_work_target().is_some() {
                StepRequirement::WorkTarget { target }
            } else {
                StepRequirement::Structure { target }
            },
            span: StepRequirementSpan::Work,
        });
        declared
    }

    /// Requirement windows for this Step when it ends at `ends_at_ms`.
    pub fn requirement_windows(&self, ends_at_ms: i64) -> Vec<StepRequirementWindow> {
        let begins_at_ms = ends_at_ms.saturating_sub(self.duration_ms.max(0));
        let arrives_at_ms =
            begins_at_ms.saturating_add(self.walk_duration_ms.clamp(0, self.duration_ms.max(0)));
        self.requirements()
            .into_iter()
            .map(|declared| StepRequirementWindow {
                requirement: declared.requirement,
                begins_at_ms: match declared.span {
                    StepRequirementSpan::WalkAndWork => begins_at_ms,
                    StepRequirementSpan::Work => arrives_at_ms,
                },
                ends_at_ms,
            })
            .collect()
    }

    /// Autonomous-wait Steps release the Resident; every other Step needs one.
    pub fn requires_resident(&self) -> bool {
        !self.is_autonomous_wait()
    }

    pub fn is_autonomous_wait(&self) -> bool {
        matches!(self.work, ResidentTaskStepWork::AutonomousWait { .. })
    }

    /// The exclusive work target this Step claims, if any.
    pub fn claimed_work_target(&self) -> Option<&ReservedWorkTarget> {
        match &self.reserved_work_target {
            ReservedWorkTarget::Silo
            | ReservedWorkTarget::Barn
            | ReservedWorkTarget::ToolSource => None,
            target => Some(target),
        }
    }
}

impl ResidentTask {
    /// Requirement windows of every remaining Step, on the task's planned Farm time.
    /// The head Step ends at `ready_at_ms`; later Steps follow back to back.
    pub fn step_requirement_windows(&self) -> Vec<(usize, StepRequirementWindow)> {
        let mut ends_at_ms = self.ready_at_ms;
        let mut windows = Vec::new();
        for (index, step) in self.steps.iter().enumerate() {
            if index > 0 {
                ends_at_ms = ends_at_ms.saturating_add(step.duration_ms.max(0));
            }
            windows.extend(
                step.requirement_windows(ends_at_ms)
                    .into_iter()
                    .map(|window| (index, window)),
            );
        }
        windows
    }
}

/// Exclusive work targets currently claimed by pending Steps across all Residents.
/// A claim begins at admission and is released at the boundary where its Step completes.
pub fn claimed_work_targets(farm: &FarmState) -> Vec<&ReservedWorkTarget> {
    farm.resident_task_queues
        .values()
        .flat_map(|queue| queue.iter())
        .flat_map(|task| task.steps.iter())
        .filter_map(ResidentTaskStep::claimed_work_target)
        .collect()
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ResidentTaskStepWork {
    PickupItems {
        source: StorageSourceRef,
        items: Vec<ItemStack>,
    },
    PickupTools {
        source: ToolSourceRef,
        tools: Vec<ToolStack>,
    },
    PlantCrop {
        crop_id: String,
    },
    HarvestCrop {
        crop_id: String,
        quantity: u32,
    },
    CollectMachineJob {
        job_id: String,
        recipe_id: String,
    },
    StartOvenRecipe {
        job_id: String,
        recipe_id: String,
    },
    CollectOvenJob {
        job_id: String,
        recipe_id: String,
    },
    FeedAnimal,
    CollectAnimalProduct {
        item_id: String,
        quantity: u32,
    },
    DepositInventory {
        item_id: String,
        quantity: u32,
    },
    DepositItems {
        destination: StorageSourceRef,
        items: Vec<ItemStack>,
    },
    DepositShopStock {
        items: Vec<ItemStack>,
    },
    PickupShopStock {
        items: Vec<ItemStack>,
    },
    ReturnTools {
        #[serde(default = "default_tool_source_ref")]
        source: ToolSourceRef,
        #[serde(default)]
        tools: Vec<ToolStack>,
    },
    /// An autonomous elapsed phase the task waits on without its Resident (#271).
    AutonomousWait {
        phase: AutonomousPhase,
    },
}

/// Farm-time production that advances without a Resident present.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AutonomousPhase {
    /// The crop on the Step's Field Plot is growing.
    CropGrowth { crop_id: String },
    /// The Oven job is baking.
    OvenBake { job_id: String, recipe_id: String },
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum StorageSourceRef {
    Silo,
    Barn,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ToolSourceRef {
    Farmhouse,
    ToolShed { id: String },
}

pub fn default_tool_source_ref() -> ToolSourceRef {
    ToolSourceRef::Farmhouse
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ReservedWorkTarget {
    Silo,
    Barn,
    ToolSource,
    FieldPlot {
        plot_id: String,
    },
    Machine {
        machine_id: String,
    },
    Oven,
    FarmShop {
        shop_id: String,
    },
    Animal {
        shelter_id: String,
        animal_slot: String,
    },
}

// Observation data cannot attribute more harvested units than physically carried.
// Missing fields in older saves remain empty; malformed new history fails closed.
fn validate_harvest_observations(farm: &FarmState) -> Result<(), String> {
    for (resident_id, cargo) in &farm.resident_harvest_cargo {
        if !farm
            .residents
            .iter()
            .any(|resident| resident.id == *resident_id)
        {
            return Err("harvest cargo references an unknown Resident".to_owned());
        }
        let inventory = farm
            .resident_inventories
            .get(resident_id)
            .ok_or_else(|| "harvest cargo has no Resident inventory".to_owned())?;
        if cargo.len() > inventory.item_capacity as usize {
            return Err("harvest cargo exceeds Resident capacity".to_owned());
        }
        let mut totals = BTreeMap::<&str, u32>::new();
        let mut origins = std::collections::BTreeSet::new();
        for origin in cargo {
            if origin.quantity == 0
                || origin.task_id.is_empty()
                || origin.crop_id.is_empty()
                || !origins.insert((&origin.task_id, &origin.crop_id))
            {
                return Err("harvest cargo contains an invalid origin".to_owned());
            }
            let total = totals.entry(&origin.crop_id).or_default();
            *total = total
                .checked_add(origin.quantity)
                .ok_or_else(|| "harvest cargo quantity overflow".to_owned())?;
        }
        for (crop_id, quantity) in totals {
            if quantity > inventory.items.get(crop_id).copied().unwrap_or(0) {
                return Err("harvest cargo exceeds physical carried stock".to_owned());
            }
        }
    }
    for (resident_id, receipt) in &farm.resident_last_harvest_deposit {
        if !farm
            .residents
            .iter()
            .any(|resident| resident.id == *resident_id)
            || receipt.task_id.is_empty()
            || receipt.crop_id.is_empty()
            || receipt.completed_at_ms > farm.last_update_ms
        {
            return Err("harvest deposit receipt contains an invalid identity".to_owned());
        }
    }
    Ok(())
}

pub fn new_farm(now_ms: i64, catalog: &CatalogDocument) -> FarmState {
    let mut inventory = BTreeMap::new();
    inventory.insert("wheat".to_owned(), 6);
    inventory.insert("corn".to_owned(), 3);
    let mut farm = FarmState {
        schema_version: FARM_STATE_SCHEMA_VERSION,
        last_update_ms: now_ms,
        xp: 0,
        level: 1,
        coins: 180,
        silo_capacity: 40,
        silo_upgrade_tier: default_storage_upgrade_tier(),
        silo_tile: default_silo_tile(),
        barn_capacity: 30,
        barn_upgrade_tier: default_storage_upgrade_tier(),
        barn_tile: default_barn_tile(),
        inventory,
        farmhouse_tool_stock: default_tool_stock(),
        claimed_crop_unlocks: default_claimed_crop_unlocks(),
        field_plots: starting_plots(),
        machines: Vec::new(),
        owned_farmhouse_upgrades: Vec::new(),
        oven: default_oven_state(),
        shelters: Vec::new(),
        delivery_board_built: false,
        delivery_board_tile: default_delivery_board_tile(),
        tool_shed: None,
        farm_shop: None,
        delivery_orders: Vec::new(),
        residents: default_residents(),
        selected_resident_id: default_selected_resident_id(),
        resident_locations: default_resident_locations(),
        resident_task_queues: default_resident_task_queues(),
        resident_inventories: default_resident_inventories(),
        blocked_resident_tasks: BTreeMap::new(),
        resident_harvest_cargo: BTreeMap::new(),
        resident_last_harvest_deposit: BTreeMap::new(),
        house_interior: default_house_interior(),
        next_id: 1,
        concrete_chains: BTreeMap::new(),
    };
    update_level(&mut farm, catalog);
    farm
}

/// First-minute Farm for the player-facing start (Atlas 1.5.1): the baseline Farm
/// plus one authoritatively ripe Wheat Field Plot, so the first objective is a
/// Resident-first harvest. `new_farm` stays the empty-field baseline for tests
/// and the self-hosted server.
pub const FIRST_HARVEST_PLOT_ID: &str = "plot-6";

pub fn new_first_harvest_farm(now_ms: i64, catalog: &CatalogDocument) -> FarmState {
    let mut farm = new_farm(now_ms, catalog);
    if let Some(crop) = catalog.crop("wheat") {
        let growth_ms =
            crate::scaled_duration_ms(crop.reference_seconds, catalog.balance.time_scale);
        if let Some(plot) = farm
            .field_plots
            .iter_mut()
            .find(|plot| plot.id == FIRST_HARVEST_PLOT_ID)
        {
            plot.crop = Some(PlantedCrop {
                item_id: crop.item_id.clone(),
                planted_at_ms: now_ms.saturating_sub(growth_ms),
                ready_at_ms: now_ms,
            });
        }
    }
    farm
}

pub fn inventory_quantity(farm: &FarmState, item_id: &str) -> u32 {
    farm.inventory.get(item_id).copied().unwrap_or(0)
}

pub fn add_inventory(farm: &mut FarmState, item_id: &str, quantity: u32) {
    *farm.inventory.entry(item_id.to_owned()).or_insert(0) += quantity;
}

pub fn remove_inventory(
    farm: &mut FarmState,
    stacks: &[ItemStack],
) -> Result<(), crate::CommandError> {
    for stack in stacks {
        if inventory_quantity(farm, &stack.item_id) < stack.quantity {
            return Err(crate::CommandError::new(format!(
                "not enough {}",
                stack.item_id
            )));
        }
    }
    for stack in stacks {
        let entry = farm.inventory.entry(stack.item_id.clone()).or_insert(0);
        *entry -= stack.quantity;
        if *entry == 0 {
            farm.inventory.remove(&stack.item_id);
        }
    }
    Ok(())
}

pub fn storage_used(farm: &FarmState, catalog: &CatalogDocument, kind: ItemKind) -> u32 {
    farm.inventory
        .iter()
        .filter(|(item_id, _)| {
            catalog
                .item_kind(item_id)
                .is_some_and(|item_kind| *item_kind == kind)
        })
        .map(|(_, quantity)| *quantity)
        .sum()
}

pub fn crop_storage_used(farm: &FarmState, catalog: &CatalogDocument) -> u32 {
    storage_used(farm, catalog, ItemKind::Crop)
}

pub fn barn_storage_used(farm: &FarmState, catalog: &CatalogDocument) -> u32 {
    farm.inventory
        .iter()
        .filter(|(item_id, _)| {
            !catalog
                .item_kind(item_id)
                .is_some_and(|kind| *kind == ItemKind::Crop)
        })
        .map(|(_, quantity)| *quantity)
        .sum()
}

pub fn has_storage_room(farm: &FarmState, catalog: &CatalogDocument, stacks: &[ItemStack]) -> bool {
    let crop_add = stacks
        .iter()
        .filter(|stack| {
            catalog
                .item_kind(&stack.item_id)
                .is_some_and(|kind| *kind == ItemKind::Crop)
        })
        .map(|stack| stack.quantity)
        .sum::<u32>();
    let barn_add = stacks
        .iter()
        .filter(|stack| {
            !catalog
                .item_kind(&stack.item_id)
                .is_some_and(|kind| *kind == ItemKind::Crop)
        })
        .map(|stack| stack.quantity)
        .sum::<u32>();
    crop_storage_used(farm, catalog) + crop_add <= farm.silo_capacity
        && barn_storage_used(farm, catalog) + barn_add <= farm.barn_capacity
}

pub fn gain_xp(farm: &mut FarmState, catalog: &CatalogDocument, xp: u32) {
    farm.xp += xp;
    update_level(farm, catalog);
}

pub fn update_level(farm: &mut FarmState, catalog: &CatalogDocument) {
    farm.level = catalog.level_for_xp(farm.xp);
}

pub fn next_id(farm: &mut FarmState, prefix: &str) -> String {
    let id = format!("{}-{}", prefix, farm.next_id);
    farm.next_id += 1;
    id
}

pub fn add_shelter_animals(farm: &mut FarmState, shelter: &ShelterDef) -> Vec<AnimalSlot> {
    (0..shelter.slots)
        .map(|_| AnimalSlot {
            id: next_id(farm, "animal"),
            state: AnimalState::Idle,
        })
        .collect()
}

fn starting_plots() -> Vec<FieldPlot> {
    (0..6)
        .map(|index| FieldPlot {
            id: format!("plot-{}", index + 1),
            tile: Tile::new(index % 3, index / 3),
            crop: None,
        })
        .collect()
}

pub fn default_delivery_board_tile() -> Tile {
    Tile::new(2, 7)
}

pub fn default_silo_tile() -> Tile {
    Tile::new(14, 2)
}

pub fn default_storage_upgrade_tier() -> u32 {
    0
}

pub fn default_claimed_crop_unlocks() -> Vec<String> {
    vec!["wheat".to_owned(), "corn".to_owned()]
}

pub fn default_barn_tile() -> Tile {
    Tile::new(16, 2)
}

pub fn default_residents() -> Vec<FarmResident> {
    vec![
        FarmResident {
            id: "woman".to_owned(),
            display_name: "Woman".to_owned(),
        },
        FarmResident {
            id: "man".to_owned(),
            display_name: "Man".to_owned(),
        },
    ]
}

pub fn default_selected_resident_id() -> String {
    "woman".to_owned()
}

pub fn default_resident_task_queues() -> BTreeMap<String, Vec<ResidentTask>> {
    BTreeMap::from([
        ("woman".to_owned(), Vec::new()),
        ("man".to_owned(), Vec::new()),
    ])
}

pub fn default_resident_inventory() -> ResidentInventory {
    ResidentInventory {
        items: BTreeMap::new(),
        tools: BTreeMap::new(),
        tool_sources: BTreeMap::new(),
        item_capacity: DEFAULT_RESIDENT_ITEM_CAPACITY,
    }
}

pub fn default_resident_inventories() -> BTreeMap<String, ResidentInventory> {
    BTreeMap::from([
        ("woman".to_owned(), default_resident_inventory()),
        ("man".to_owned(), default_resident_inventory()),
    ])
}

pub fn default_resident_locations() -> BTreeMap<String, Tile> {
    BTreeMap::from([
        ("woman".to_owned(), Tile::new(8, 10)),
        ("man".to_owned(), Tile::new(9, 10)),
    ])
}

pub fn default_resident_task_step_duration_ms() -> i64 {
    DEFAULT_RESIDENT_TASK_STEP_DURATION_MS
}

fn ensure_resident_locations(farm: &mut FarmState) {
    let defaults = default_resident_locations();
    for resident in &farm.residents {
        if !farm.resident_locations.contains_key(&resident.id) {
            let default = defaults
                .get(&resident.id)
                .cloned()
                .unwrap_or_else(|| Tile::new(8, 10));
            farm.resident_locations.insert(resident.id.clone(), default);
        }
    }
}

fn ensure_resident_inventories(farm: &mut FarmState) {
    for resident in &farm.residents {
        farm.resident_inventories
            .entry(resident.id.clone())
            .or_insert_with(default_resident_inventory);
    }
}

pub fn default_oven_state() -> OvenState {
    OvenState {
        id: "oven".to_owned(),
        queue: Vec::new(),
    }
}

pub fn default_house_interior() -> HouseInterior {
    HouseInterior {
        rooms: vec![
            room(
                "living_room",
                "Living Room",
                vec![
                    placement("living-room-sofa", "sofa", 1, 1),
                    placement("living-room-rug", "rug", 2, 3),
                    placement("living-room-plant", "plant", 6, 1),
                ],
            ),
            room(
                "kitchen",
                "Kitchen",
                vec![
                    placement("kitchen-counter", "kitchen_counter", 0, 0),
                    placement("kitchen-table", "table", 3, 2),
                    placement("kitchen-chair", "chair", 5, 2),
                ],
            ),
            room(
                "bedroom",
                "Bedroom",
                vec![
                    placement("bedroom-bed", "bed", 1, 1),
                    placement("bedroom-cabinet", "cabinet", 5, 0),
                    placement("bedroom-lamp", "lamp", 6, 2),
                ],
            ),
        ],
    }
}

fn room(id: &str, name: &str, decoration_placements: Vec<DecorationPlacement>) -> Room {
    let width = 8;
    let height = 6;
    Room {
        id: id.to_owned(),
        name: name.to_owned(),
        width,
        height,
        tiles: room_tiles(width, height),
        decoration_placements,
    }
}

fn room_tiles(width: u32, height: u32) -> Vec<RoomTile> {
    (0..height)
        .flat_map(|y| (0..width).map(move |x| RoomTile::new(x, y)))
        .collect()
}

fn placement(id: &str, decoration_id: &str, x: u32, y: u32) -> DecorationPlacement {
    DecorationPlacement {
        id: id.to_owned(),
        decoration_id: decoration_id.to_owned(),
        tile: RoomTile::new(x, y),
    }
}

fn migrate_legacy_bakery(
    farm: &mut FarmState,
    legacy_bakery: LegacyMachineState,
    forward_oven_present: bool,
) {
    if !farm
        .owned_farmhouse_upgrades
        .contains(&FarmhouseUpgradeKind::Oven)
    {
        farm.owned_farmhouse_upgrades
            .push(FarmhouseUpgradeKind::Oven);
    }

    if !forward_oven_present {
        farm.oven = OvenState {
            id: legacy_bakery.id.clone(),
            queue: legacy_bakery
                .queue
                .into_iter()
                .map(OvenJob::from_producing_machine_job)
                .collect(),
        };
    }

    for step in farm
        .resident_task_queues
        .values_mut()
        .flat_map(|queue| queue.iter_mut())
        .flat_map(|task| task.steps.iter_mut())
    {
        if matches!(
            &step.reserved_work_target,
            ReservedWorkTarget::Machine { machine_id } if machine_id == &legacy_bakery.id
        ) {
            step.reserved_work_target = ReservedWorkTarget::Oven;
            if let ResidentTaskStepWork::CollectMachineJob { job_id, recipe_id } = &step.work {
                step.work = ResidentTaskStepWork::CollectOvenJob {
                    job_id: job_id.clone(),
                    recipe_id: recipe_id.clone(),
                };
            }
        }
    }
}
