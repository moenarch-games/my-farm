mod autonomous_wait;
mod concrete_chain;

use crate::{
    AnimalShelterState, AnimalState, CatalogDocument, DecorationDef, DecorationPlacement,
    DeliveryOrder, FarmShopRejectionWindow, FarmShopSaleWindow, FarmShopState, FarmState,
    FarmhouseUpgradeKind, FieldPlot, HarvestCargo, HarvestDepositReceipt, ItemKind, ItemStack,
    MachineJob, MachineKind, MachineState, OvenJob, OvenJobStatus, RecipeTarget,
    ReservedWorkTarget, ResidentTask, ResidentTaskKind, ResidentTaskStep, ResidentTaskStepWork,
    Room, RoomTile, ShelterKind, StorageKind, StorageSourceRef, StructureKind, Tile, ToolKind,
    ToolShedState, ToolSourceRef, ToolStack, add_inventory, add_shelter_animals, barn_storage_used,
    crop_storage_used, default_resident_task_step_duration_ms, default_tool_stock, gain_xp,
    inventory_quantity, next_id, remove_inventory, scaled_duration_ms, update_level,
};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use ts_rs::TS;

const FARM_GRID_SIZE: i32 = 18;
const FARM_HOUSE_TILE_X: i32 = 8;
const FARM_HOUSE_TILE_Y: i32 = 8;
const FARM_HOUSE_FOOTPRINT: StructureFootprint = StructureFootprint {
    width: 2,
    height: 2,
};
const CROP_STARTER_STOCK: u32 = 2;
const FIELD_PLOT_COST: u32 = 12;
const TOOL_SHED_COST: u32 = 45;
const TOOL_SHED_UNLOCK_LEVEL: u32 = 3;
const FARM_SHOP_COST: u32 = 25;
const FARM_SHOP_UNLOCK_LEVEL: u32 = 2;
const FARM_SHOP_STOCK_CAPACITY: u32 = 30;
pub const FARM_SHOP_ITEM_TYPE_CAPACITY: u32 = 10;
const FARM_SHOP_SALE_VISIBLE_MS: i64 = 8_000;
const DECORATION_EDITING_UNLOCK_LEVEL: u32 = 5;
const RESIDENT_FIELD_WORK_BASE_DURATION_MS: i64 = 1_000;
const RESIDENT_FIELD_WORK_WALKED_TILE_DURATION_MS: i64 = 750;
const KITCHEN_OVEN_ROOM_ID: &str = "kitchen";
const KITCHEN_OVEN_TILE_X: u32 = 3;
const KITCHEN_OVEN_TILE_Y: u32 = 0;
const KITCHEN_OVEN_FOOTPRINT_WIDTH: u32 = 2;
const KITCHEN_OVEN_FOOTPRINT_HEIGHT: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct StructureFootprint {
    width: i32,
    height: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum FarmCommand {
    AdmitConcreteChain {
        chain_id: String,
        jobs: Vec<crate::ConcreteJobRequest>,
    },
    PlantCrop {
        plot_id: String,
        crop_id: String,
    },
    SweepPlant {
        crop_id: String,
        plot_ids: Vec<String>,
    },
    HarvestCrop {
        plot_id: String,
    },
    SweepHarvest {
        plot_ids: Vec<String>,
        #[serde(default)]
        #[ts(optional)]
        harvest_mode: Option<SweepHarvestMode>,
    },
    BuyStructure {
        structure_kind: StructureKind,
        tile: Tile,
    },
    BuyFarmhouseUpgrade {
        upgrade_kind: FarmhouseUpgradeKind,
    },
    UpgradeStorage {
        storage_kind: StorageKind,
    },
    BuyFieldPlot {
        tile: Tile,
    },
    MoveStructure {
        target: StructureTarget,
        tile: Tile,
    },
    QueueRecipe {
        machine_id: String,
        recipe_id: String,
    },
    QueueOvenRecipe {
        recipe_id: String,
    },
    CollectMachineJob {
        machine_id: String,
    },
    CollectOvenJob,
    FeedAnimal {
        shelter_id: String,
        animal_slot: String,
    },
    CollectAnimalProduct {
        shelter_id: String,
        animal_slot: String,
    },
    FulfillDeliveryOrder {
        order_id: String,
    },
    DiscardDeliveryOrder {
        order_id: String,
    },
    DiscardInventory {
        item_id: String,
        quantity: u32,
    },
    SelectResident {
        resident_id: String,
    },
    CancelResidentTask {
        resident_id: String,
        task_id: String,
    },
    ReorderResidentTask {
        resident_id: String,
        task_id: String,
        #[serde(default)]
        #[ts(optional)]
        before_task_id: Option<String>,
    },
    RenameResident {
        resident_id: String,
        display_name: String,
    },
    BuyMarketItem {
        item_id: String,
        quantity: u32,
    },
    SellMarketItem {
        item_id: String,
        quantity: u32,
    },
    StockFarmShop {
        item_id: String,
        quantity: u32,
    },
    UnstockFarmShop {
        item_id: String,
        quantity: u32,
    },
    SetFarmShopPrice {
        item_id: String,
        price: u32,
    },
    PlaceDecoration {
        room_id: String,
        decoration_id: String,
        tile: RoomTile,
    },
    MoveDecoration {
        room_id: String,
        placement_id: String,
        tile: RoomTile,
    },
    RemoveDecoration {
        room_id: String,
        placement_id: String,
    },
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum SweepHarvestMode {
    #[default]
    MatchingCrop,
    AllCrops,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum StructureTarget {
    Silo,
    Barn,
    Machine { id: String },
    Shelter { id: String },
    DeliveryBoard,
    ToolShed { id: String },
    FarmShop { id: String },
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum FarmEvent {
    CropPlanted {
        crop_id: String,
    },
    CropHarvested {
        crop_id: String,
        quantity: u32,
    },
    FieldPlotBuilt {
        plot_id: String,
    },
    StructureBuilt {
        structure_kind: StructureKind,
    },
    FarmhouseUpgradeBought {
        upgrade_kind: FarmhouseUpgradeKind,
    },
    StorageUpgraded {
        storage_kind: StorageKind,
        tier: u32,
        capacity: u32,
    },
    StructureMoved {
        target: StructureTarget,
        tile: Tile,
    },
    RecipeQueued {
        recipe_id: String,
    },
    MachineJobCollected {
        recipe_id: String,
    },
    AnimalFed {
        shelter_id: String,
    },
    AnimalProductCollected {
        item_id: String,
    },
    DeliveryOrderFulfilled {
        order_id: String,
    },
    DeliveryOrderDiscarded {
        order_id: String,
    },
    InventoryDiscarded {
        item_id: String,
        quantity: u32,
    },
    ResidentSelected {
        resident_id: String,
    },
    ResidentTaskReordered {
        resident_id: String,
        task_id: String,
        #[serde(default)]
        #[ts(optional)]
        before_task_id: Option<String>,
    },
    ResidentRenamed {
        resident_id: String,
        display_name: String,
    },
    MarketItemBought {
        item_id: String,
        quantity: u32,
        coins_spent: u32,
    },
    MarketItemSold {
        item_id: String,
        quantity: u32,
        coins_gained: u32,
    },
    FarmShopStocked {
        item_id: String,
        quantity: u32,
    },
    FarmShopUnstocked {
        item_id: String,
        quantity: u32,
    },
    FarmShopSaleCompleted {
        item_id: String,
        quantity: u32,
        coins_gained: u32,
    },
    FarmShopPriceSet {
        item_id: String,
        price: u32,
    },
    FarmShopVisitRejected {
        item_id: String,
        shop_price: u32,
        base_price: u32,
        sale_chance_bps: u32,
    },
    DecorationPlaced {
        room_id: String,
        placement_id: String,
        decoration_id: String,
        tile: RoomTile,
    },
    DecorationMoved {
        room_id: String,
        placement_id: String,
        tile: RoomTile,
    },
    DecorationRemoved {
        room_id: String,
        placement_id: String,
    },
    LevelChanged {
        level: u32,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct CommandError {
    pub message: String,
}

impl CommandError {
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, TS, PartialEq, Eq)]
pub struct CommandOutcome {
    pub accepted: bool,
    pub events: Vec<FarmEvent>,
    pub error: Option<CommandError>,
}

pub fn apply_elapsed(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
) -> Vec<FarmEvent> {
    if now_ms <= farm.last_update_ms {
        return Vec::new();
    }
    let previous_level = farm.level;
    let mut events = Vec::new();
    // Each Customer Visit sees the shop as it was at that moment: Resident work
    // due by then completes first, later work completes afterwards.
    while let Some(visit_at_ms) = farm
        .farm_shop
        .as_ref()
        .map(|shop| shop.next_customer_visit_at_ms)
        .filter(|visit_at_ms| *visit_at_ms <= now_ms)
    {
        if resident_step_is_due(farm, visit_at_ms) {
            events.extend(complete_resident_tasks(farm, catalog, visit_at_ms));
        }
        events.extend(advance_farm_shop_visits(farm, catalog, visit_at_ms));
    }
    events.extend(complete_resident_tasks(farm, catalog, now_ms));
    events.extend(advance_farm_shop_visits(farm, catalog, now_ms));
    ensure_idle_cleanup_tasks(farm, catalog, now_ms);
    advance_animal_production(farm, now_ms);
    update_level(farm, catalog);
    grant_unclaimed_crop_starter_stock(farm, catalog);
    ensure_delivery_orders(farm, catalog);
    if farm.level != previous_level {
        events.push(FarmEvent::LevelChanged { level: farm.level });
    }
    farm.last_update_ms = now_ms;
    events
}

/// Blocked Residents resume only through other completed work, not time alone.
fn resident_step_is_due(farm: &FarmState, at_ms: i64) -> bool {
    farm.resident_task_queues.iter().any(|(resident, queue)| {
        !farm.blocked_resident_tasks.contains_key(resident)
            && queue.first().is_some_and(|task| task.ready_at_ms <= at_ms)
    })
}

fn advance_animal_production(farm: &mut FarmState, now_ms: i64) {
    for shelter in &mut farm.shelters {
        for animal in &mut shelter.animals {
            if matches!(animal.state, AnimalState::Producing { ready_at_ms, .. } if ready_at_ms <= now_ms)
            {
                animal.state = AnimalState::Ready;
            }
        }
    }
}

pub fn apply_command(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    command: FarmCommand,
    now_ms: i64,
) -> CommandOutcome {
    let elapsed_events = apply_elapsed(farm, catalog, now_ms);
    let previous_level = farm.level;
    // Newly admitted manual work may use an autonomous wait; chain admission fits
    // per job, and reorder/cancel change accepted work rather than admitting new work.
    let before_admission = (!matches!(
        command,
        FarmCommand::AdmitConcreteChain { .. }
            | FarmCommand::CancelResidentTask { .. }
            | FarmCommand::ReorderResidentTask { .. }
    ))
    .then(|| farm.clone());
    let result = match command {
        FarmCommand::AdmitConcreteChain { chain_id, jobs } => {
            concrete_chain::admit(farm, catalog, &chain_id, &jobs)
        }
        FarmCommand::PlantCrop { plot_id, crop_id } => {
            plant_crop(farm, catalog, now_ms, &plot_id, &crop_id)
        }
        FarmCommand::SweepPlant { crop_id, plot_ids } => {
            sweep_plant(farm, catalog, now_ms, &crop_id, &plot_ids)
        }
        FarmCommand::HarvestCrop { plot_id } => harvest_crop(farm, catalog, now_ms, &plot_id),
        FarmCommand::SweepHarvest {
            plot_ids,
            harvest_mode,
        } => sweep_harvest(
            farm,
            catalog,
            now_ms,
            &plot_ids,
            harvest_mode.unwrap_or_default(),
        ),
        FarmCommand::BuyStructure {
            structure_kind,
            tile,
        } => buy_structure(farm, catalog, structure_kind, tile),
        FarmCommand::BuyFarmhouseUpgrade { upgrade_kind } => {
            buy_farmhouse_upgrade(farm, catalog, upgrade_kind)
        }
        FarmCommand::UpgradeStorage { storage_kind } => {
            upgrade_storage(farm, catalog, storage_kind)
        }
        FarmCommand::BuyFieldPlot { tile } => buy_field_plot(farm, tile),
        FarmCommand::MoveStructure { target, tile } => move_structure(farm, target, tile),
        FarmCommand::QueueRecipe {
            machine_id,
            recipe_id,
        } => queue_recipe(farm, catalog, now_ms, &machine_id, &recipe_id),
        FarmCommand::QueueOvenRecipe { recipe_id } => {
            queue_oven_recipe(farm, catalog, now_ms, &recipe_id)
        }
        FarmCommand::CollectMachineJob { machine_id } => {
            collect_machine_job(farm, catalog, now_ms, &machine_id)
        }
        FarmCommand::CollectOvenJob => collect_oven_job(farm, catalog, now_ms),
        FarmCommand::FeedAnimal {
            shelter_id,
            animal_slot,
        } => feed_animal(farm, catalog, now_ms, &shelter_id, &animal_slot),
        FarmCommand::CollectAnimalProduct {
            shelter_id,
            animal_slot,
        } => collect_animal_product(farm, catalog, now_ms, &shelter_id, &animal_slot),
        FarmCommand::FulfillDeliveryOrder { order_id } => {
            fulfill_delivery_order(farm, catalog, &order_id)
        }
        FarmCommand::DiscardDeliveryOrder { order_id } => {
            discard_delivery_order(farm, catalog, &order_id)
        }
        FarmCommand::DiscardInventory { item_id, quantity } => {
            discard_inventory(farm, &item_id, quantity)
        }
        FarmCommand::SelectResident { resident_id } => select_resident(farm, &resident_id),
        FarmCommand::CancelResidentTask {
            resident_id,
            task_id,
        } => cancel_resident_task(farm, catalog, &resident_id, &task_id),
        FarmCommand::ReorderResidentTask {
            resident_id,
            task_id,
            before_task_id,
        } => reorder_resident_task(farm, catalog, &resident_id, &task_id, before_task_id),
        FarmCommand::RenameResident {
            resident_id,
            display_name,
        } => rename_resident(farm, &resident_id, &display_name),
        FarmCommand::BuyMarketItem { item_id, quantity } => {
            buy_market_item(farm, catalog, &item_id, quantity)
        }
        FarmCommand::SellMarketItem { item_id, quantity } => {
            sell_market_item(farm, catalog, &item_id, quantity)
        }
        FarmCommand::StockFarmShop { item_id, quantity } => {
            stock_farm_shop(farm, catalog, now_ms, &item_id, quantity)
        }
        FarmCommand::UnstockFarmShop { item_id, quantity } => {
            unstock_farm_shop(farm, catalog, now_ms, &item_id, quantity)
        }
        FarmCommand::SetFarmShopPrice { item_id, price } => {
            set_farm_shop_price(farm, catalog, &item_id, price)
        }
        FarmCommand::PlaceDecoration {
            room_id,
            decoration_id,
            tile,
        } => place_decoration(farm, catalog, &room_id, &decoration_id, tile),
        FarmCommand::MoveDecoration {
            room_id,
            placement_id,
            tile,
        } => move_decoration(farm, catalog, &room_id, &placement_id, tile),
        FarmCommand::RemoveDecoration {
            room_id,
            placement_id,
        } => remove_decoration(farm, &room_id, &placement_id),
    };

    match result {
        Ok(mut events) => {
            if let Some(before) = &before_admission {
                autonomous_wait::fit_new_tasks(before, farm, catalog);
            }
            let immediate_resident_events = complete_resident_tasks(farm, catalog, now_ms);
            grant_unclaimed_crop_starter_stock(farm, catalog);
            if farm.level != previous_level {
                events.push(FarmEvent::LevelChanged { level: farm.level });
            }
            ensure_delivery_orders(farm, catalog);
            let mut all_events = elapsed_events;
            all_events.extend(events);
            all_events.extend(immediate_resident_events);
            CommandOutcome {
                accepted: true,
                events: all_events,
                error: None,
            }
        }
        Err(error) => CommandOutcome {
            accepted: false,
            events: Vec::new(),
            error: Some(error),
        },
    }
}

fn plant_crop(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
    plot_id: &str,
    crop_id: &str,
) -> Result<Vec<FarmEvent>, CommandError> {
    let crop = catalog
        .crop(crop_id)
        .ok_or_else(|| CommandError::new("unknown crop"))?;
    let plot_index = farm
        .field_plots
        .iter()
        .position(|plot| plot.id == plot_id)
        .ok_or_else(|| CommandError::new("field plot not found"))?;
    if farm.field_plots[plot_index].crop.is_some() {
        return Err(CommandError::new("field plot is already planted"));
    }
    if field_plot_is_reserved(farm, plot_id) {
        return Err(CommandError::new("field plot is reserved"));
    }
    require_level(farm, crop.unlock_level)?;
    let planned = plan_resident_work(
        farm,
        catalog,
        now_ms,
        ResidentTaskKind::FieldWork,
        vec![resident_task_step(
            ReservedWorkTarget::FieldPlot {
                plot_id: plot_id.to_owned(),
            },
            ResidentTaskStepWork::PlantCrop {
                crop_id: crop_id.to_owned(),
            },
        )],
    )?;
    push_planned_resident_work(farm, planned);
    Ok(Vec::new())
}

fn sweep_plant(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
    crop_id: &str,
    plot_ids: &[String],
) -> Result<Vec<FarmEvent>, CommandError> {
    let crop = catalog
        .crop(crop_id)
        .ok_or_else(|| CommandError::new("unknown crop"))?;
    require_level(farm, crop.unlock_level)?;

    let plot_indexes = dedupe_plot_ids(plot_ids)
        .into_iter()
        .map(|plot_id| find_field_plot_index(farm, plot_id))
        .collect::<Result<Vec<_>, _>>()?;
    let mut steps = Vec::new();
    let mut stopped_for_inventory = false;
    let mut available_seeds = crate::inventory_quantity(farm, crop_id);
    for plot_index in plot_indexes {
        let plot_id = farm.field_plots[plot_index].id.clone();
        if farm.field_plots[plot_index].crop.is_some() || field_plot_is_reserved(farm, &plot_id) {
            continue;
        }
        if available_seeds == 0 {
            stopped_for_inventory = true;
            break;
        }
        available_seeds -= 1;
        steps.push(resident_task_step(
            ReservedWorkTarget::FieldPlot { plot_id },
            ResidentTaskStepWork::PlantCrop {
                crop_id: crop_id.to_owned(),
            },
        ));
    }

    if steps.is_empty() {
        return Err(CommandError::new(if stopped_for_inventory {
            format!("not enough {}", crop_id)
        } else {
            "no empty field plots selected".to_owned()
        }));
    }

    let planned = plan_resident_work(farm, catalog, now_ms, ResidentTaskKind::FieldWork, steps)?;
    push_planned_resident_work(farm, planned);
    Ok(Vec::new())
}

fn harvest_crop(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
    plot_id: &str,
) -> Result<Vec<FarmEvent>, CommandError> {
    let plot_index = farm
        .field_plots
        .iter()
        .position(|plot| plot.id == plot_id)
        .ok_or_else(|| CommandError::new("field plot not found"))?;
    let planted = farm.field_plots[plot_index]
        .crop
        .clone()
        .ok_or_else(|| CommandError::new("field plot is empty"))?;
    if field_plot_is_reserved(farm, plot_id) {
        return Err(CommandError::new("field plot is reserved"));
    }
    if planted.ready_at_ms > now_ms {
        return Err(CommandError::new("crop is not ready"));
    }
    let crop = catalog
        .crop(&planted.item_id)
        .ok_or_else(|| CommandError::new("unknown crop"))?;
    let outputs = [ItemStack::new(&planted.item_id, crop.harvest_quantity)];
    if !has_storage_room_after_reservations(farm, catalog, &outputs) {
        return Err(CommandError::new("storage is full"));
    }
    let planned = plan_resident_work(
        farm,
        catalog,
        now_ms,
        ResidentTaskKind::FieldWork,
        vec![resident_task_step(
            ReservedWorkTarget::FieldPlot {
                plot_id: plot_id.to_owned(),
            },
            ResidentTaskStepWork::HarvestCrop {
                crop_id: planted.item_id,
                quantity: crop.harvest_quantity,
            },
        )],
    )?;
    push_planned_resident_work(farm, planned);
    Ok(Vec::new())
}

fn sweep_harvest(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
    plot_ids: &[String],
    harvest_mode: SweepHarvestMode,
) -> Result<Vec<FarmEvent>, CommandError> {
    let plot_ids = dedupe_plot_ids(plot_ids);
    let first_plot_id = plot_ids
        .first()
        .ok_or_else(|| CommandError::new("no field plots selected"))?;
    let first_plot_index = find_field_plot_index(farm, first_plot_id)?;
    let first_planted = farm.field_plots[first_plot_index]
        .crop
        .clone()
        .ok_or_else(|| CommandError::new("field plot is empty"))?;
    if first_planted.ready_at_ms > now_ms {
        return Err(CommandError::new("crop is not ready"));
    }

    catalog
        .crop(&first_planted.item_id)
        .ok_or_else(|| CommandError::new("unknown crop"))?;
    let crop_id = first_planted.item_id;
    let mut steps = Vec::new();
    let mut reserved_outputs = Vec::new();
    let mut stopped_for_storage = false;

    for plot_id in plot_ids {
        let plot_index = find_field_plot_index(farm, plot_id)?;
        if field_plot_is_reserved(farm, plot_id) {
            continue;
        }
        let Some(planted) = farm.field_plots[plot_index].crop.clone() else {
            continue;
        };
        if planted.ready_at_ms > now_ms
            || (harvest_mode == SweepHarvestMode::MatchingCrop && planted.item_id != crop_id)
        {
            continue;
        }
        let crop = catalog
            .crop(&planted.item_id)
            .ok_or_else(|| CommandError::new("unknown crop"))?;
        let output = ItemStack::new(&planted.item_id, crop.harvest_quantity);
        let mut outputs_to_reserve = reserved_outputs.clone();
        outputs_to_reserve.push(output.clone());
        if !has_storage_room_after_reservations(farm, catalog, &outputs_to_reserve) {
            stopped_for_storage = true;
            break;
        }

        reserved_outputs.push(output);
        steps.push(resident_task_step(
            ReservedWorkTarget::FieldPlot {
                plot_id: plot_id.to_owned(),
            },
            ResidentTaskStepWork::HarvestCrop {
                crop_id: planted.item_id,
                quantity: crop.harvest_quantity,
            },
        ));
    }

    if steps.is_empty() {
        return Err(CommandError::new(if stopped_for_storage {
            "storage is full"
        } else if harvest_mode == SweepHarvestMode::AllCrops {
            "no ready crops"
        } else {
            "no ready matching crops"
        }));
    }

    let planned = plan_resident_work(farm, catalog, now_ms, ResidentTaskKind::FieldWork, steps)?;
    push_planned_resident_work(farm, planned);
    Ok(Vec::new())
}

fn find_field_plot_index(farm: &FarmState, plot_id: &str) -> Result<usize, CommandError> {
    farm.field_plots
        .iter()
        .position(|plot| plot.id == plot_id)
        .ok_or_else(|| CommandError::new("field plot not found"))
}

fn dedupe_plot_ids(plot_ids: &[String]) -> Vec<&str> {
    let mut ordered = Vec::new();
    for plot_id in plot_ids {
        if !ordered.contains(&plot_id.as_str()) {
            ordered.push(plot_id.as_str());
        }
    }
    ordered
}

fn resident_task_step(
    reserved_work_target: ReservedWorkTarget,
    work: ResidentTaskStepWork,
) -> ResidentTaskStep {
    let work_duration_ms = default_resident_task_step_duration_ms();
    ResidentTaskStep {
        reserved_work_target,
        work,
        approach_tile: None,
        walk_path: Vec::new(),
        walk_duration_ms: 0,
        work_duration_ms,
        duration_ms: work_duration_ms,
    }
}

struct PlannedResidentWork {
    resident_id: String,
    started_at_ms: i64,
    ready_at_ms: i64,
    kind: ResidentTaskKind,
    steps: Vec<ResidentTaskStep>,
}

fn plan_resident_work(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
    kind: ResidentTaskKind,
    steps: Vec<ResidentTaskStep>,
) -> Result<PlannedResidentWork, CommandError> {
    plan_resident_work_after_queue(farm, catalog, now_ms, kind, steps, true)
}

/// `merge_cleanup` lets new work reuse the queue tail's carried Tools/items.
/// Work fitted ahead of an autonomous wait keeps the tail intact instead.
fn plan_resident_work_after_queue(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
    kind: ResidentTaskKind,
    steps: Vec<ResidentTaskStep>,
    merge_cleanup: bool,
) -> Result<PlannedResidentWork, CommandError> {
    find_resident_index(farm, &farm.selected_resident_id)?;
    let selected_resident_id = farm.selected_resident_id.clone();
    let mut scratch = farm.clone();
    if merge_cleanup {
        strip_trailing_cleanup_steps(&mut scratch, &selected_resident_id);
    }
    let farm_plan = &scratch;
    validate_tool_timing(farm_plan)?;
    let started_at_ms = farm_plan
        .resident_task_queues
        .get(&selected_resident_id)
        .and_then(|queue| queue.last())
        .map(resident_task_tail_ready_at)
        .unwrap_or(now_ms)
        .max(now_ms);
    let steps = plan_resource_steps(farm_plan, catalog, &selected_resident_id, steps)?;
    let steps = plan_resident_task_steps(farm_plan, &selected_resident_id, steps)?;
    let started_at_ms =
        earliest_tool_start(farm_plan, &selected_resident_id, &steps, started_at_ms)?;
    farm.resident_task_queues = scratch.resident_task_queues;
    let ready_at_ms = started_at_ms
        .checked_add(
            steps
                .first()
                .map(resident_task_step_duration_ms)
                .unwrap_or(0),
        )
        .ok_or_else(|| CommandError::new("task time overflow"))?;

    Ok(PlannedResidentWork {
        resident_id: selected_resident_id,
        started_at_ms,
        ready_at_ms,
        kind,
        steps,
    })
}

#[derive(Clone)]
struct ProjectedInventory {
    items: BTreeMap<String, u32>,
    tools: BTreeMap<ToolKind, u32>,
    tool_sources: BTreeMap<ToolKind, ToolSourceRef>,
    item_capacity: u32,
}

fn plan_resource_steps(
    farm: &FarmState,
    catalog: &CatalogDocument,
    resident_id: &str,
    work_steps: Vec<ResidentTaskStep>,
) -> Result<Vec<ResidentTaskStep>, CommandError> {
    let mut projected = projected_resident_inventory(farm, catalog, resident_id);
    let mut planned = Vec::new();
    let mut previous_tile = projected_resident_start_tile(farm, resident_id);

    for index in 0..work_steps.len() {
        let work_step = work_steps[index].clone();
        let inputs = step_inventory_inputs(farm, catalog, &work_step)?;
        let pickup_inputs =
            pickup_inputs_for_remaining_work(farm, catalog, &projected, &work_steps[index..])?;
        if carried_item_quantity(&projected.items) + stack_quantity(&pickup_inputs)
            > projected.item_capacity
            && !projected.items.is_empty()
        {
            append_steps_with_cursor(
                farm,
                &mut planned,
                &mut previous_tile,
                deposit_all_carried_items(catalog, &mut projected),
            )?;
        }

        let pickup_requirements = prerequisite_pickup_requirements(
            farm,
            catalog,
            &projected,
            &work_step,
            &pickup_inputs,
        )?;
        let pickup_steps =
            best_prerequisite_pickup_order(farm, &previous_tile, &work_step, pickup_requirements)?;
        for pickup_step in &pickup_steps {
            apply_projected_step(farm, catalog, &mut projected, pickup_step)?;
        }
        append_steps_with_cursor(farm, &mut planned, &mut previous_tile, pickup_steps)?;

        let outputs = step_inventory_outputs(farm, catalog, &work_step.work);
        if carried_item_quantity(&projected.items) + stack_quantity(&outputs)
            > projected.item_capacity
            && !projected.items.is_empty()
        {
            append_steps_with_cursor(
                farm,
                &mut planned,
                &mut previous_tile,
                deposit_all_carried_items(catalog, &mut projected),
            )?;
        }
        remove_projected_items(&mut projected.items, &inputs)?;
        add_projected_items(&mut projected.items, &outputs);
        append_steps_with_cursor(farm, &mut planned, &mut previous_tile, vec![work_step])?;
    }

    append_steps_with_cursor(
        farm,
        &mut planned,
        &mut previous_tile,
        deposit_all_carried_items(catalog, &mut projected),
    )?;
    append_steps_with_cursor(
        farm,
        &mut planned,
        &mut previous_tile,
        return_all_carried_tools(farm, &mut projected),
    )?;

    Ok(planned)
}

#[derive(Clone)]
struct PickupRequirement {
    alternatives: Vec<PickupCandidate>,
}

#[derive(Clone)]
struct PickupCandidate {
    step: ResidentTaskStep,
    sort_key: String,
}

#[derive(Clone, PartialEq, Eq, PartialOrd, Ord)]
struct PickupOrderScore {
    total_path_len: usize,
    pickup_keys: Vec<String>,
    route_tiebreakers: Vec<(i32, i32)>,
}

fn prerequisite_pickup_requirements(
    farm: &FarmState,
    catalog: &CatalogDocument,
    projected: &ProjectedInventory,
    work_step: &ResidentTaskStep,
    pickup_inputs: &[ItemStack],
) -> Result<Vec<PickupRequirement>, CommandError> {
    let mut requirements = item_pickup_requirements(
        catalog,
        missing_projected_items(farm, projected, pickup_inputs)?,
    );

    if let Some(tool_kind) = work_step.work.required_tool() {
        if projected.tools.get(&tool_kind).copied().unwrap_or(0) == 0 {
            let alternatives = available_tool_sources(farm, tool_kind)
                .into_iter()
                .map(|source| PickupCandidate {
                    sort_key: format!(
                        "tools:{}:{}",
                        tool_source_sort_key(&source),
                        tool_kind_sort_key(tool_kind)
                    ),
                    step: resident_task_step(
                        ReservedWorkTarget::ToolSource,
                        ResidentTaskStepWork::PickupTools {
                            source,
                            tools: vec![ToolStack::new(tool_kind, 1)],
                        },
                    ),
                })
                .collect::<Vec<_>>();
            if alternatives.is_empty() {
                return Err(CommandError::new("required tool unavailable"));
            }
            requirements.push(PickupRequirement { alternatives });
        }
    }

    Ok(requirements)
}

fn item_pickup_requirements(
    catalog: &CatalogDocument,
    pickups: Vec<ItemStack>,
) -> Vec<PickupRequirement> {
    let mut grouped: Vec<(StorageSourceRef, Vec<ItemStack>)> = Vec::new();
    for pickup in pickups {
        let source = storage_source_for_item(catalog, &pickup.item_id);
        if let Some((_, items)) = grouped
            .iter_mut()
            .find(|(existing_source, _)| *existing_source == source)
        {
            items.push(pickup);
        } else {
            grouped.push((source, vec![pickup]));
        }
    }

    grouped
        .into_iter()
        .map(|(source, mut items)| {
            items.sort_by(|left, right| left.item_id.cmp(&right.item_id));
            let sort_key = format!(
                "items:{}:{}",
                storage_source_sort_key(&source),
                items
                    .iter()
                    .map(|item| format!("{}:{}", item.item_id, item.quantity))
                    .collect::<Vec<_>>()
                    .join("|")
            );
            PickupRequirement {
                alternatives: vec![PickupCandidate {
                    step: resident_task_step(
                        reserved_target_for_storage_source(&source),
                        ResidentTaskStepWork::PickupItems { source, items },
                    ),
                    sort_key,
                }],
            }
        })
        .collect()
}

fn best_prerequisite_pickup_order(
    farm: &FarmState,
    start: &Tile,
    work_step: &ResidentTaskStep,
    requirements: Vec<PickupRequirement>,
) -> Result<Vec<ResidentTaskStep>, CommandError> {
    if requirements.is_empty() {
        return Ok(Vec::new());
    }

    let mut best: Option<(PickupOrderScore, Vec<PickupCandidate>)> = None;
    visit_pickup_orders(farm, start, work_step, requirements, Vec::new(), &mut best);

    best.map(|(_, candidates)| {
        candidates
            .into_iter()
            .map(|candidate| candidate.step)
            .collect()
    })
    .ok_or_else(|| CommandError::new("work target is unreachable"))
}

fn visit_pickup_orders(
    farm: &FarmState,
    start: &Tile,
    work_step: &ResidentTaskStep,
    remaining: Vec<PickupRequirement>,
    current: Vec<PickupCandidate>,
    best: &mut Option<(PickupOrderScore, Vec<PickupCandidate>)>,
) {
    if remaining.is_empty() {
        if let Some(score) = score_pickup_order(farm, start, work_step, &current) {
            if best
                .as_ref()
                .is_none_or(|(best_score, _)| score < *best_score)
            {
                *best = Some((score, current));
            }
        }
        return;
    }

    for index in 0..remaining.len() {
        let mut next_remaining = remaining.clone();
        let requirement = next_remaining.remove(index);
        for candidate in requirement.alternatives {
            let mut next_current = current.clone();
            next_current.push(candidate);
            visit_pickup_orders(
                farm,
                start,
                work_step,
                next_remaining.clone(),
                next_current,
                best,
            );
        }
    }
}

fn score_pickup_order(
    farm: &FarmState,
    start: &Tile,
    work_step: &ResidentTaskStep,
    order: &[PickupCandidate],
) -> Option<PickupOrderScore> {
    let mut cursor = start.clone();
    let mut total_path_len = 0;
    let mut pickup_keys = Vec::new();
    let mut route_tiebreakers = Vec::new();

    for pickup in order {
        let route = best_work_target_route(farm, &cursor, &pickup.step)?;
        total_path_len += route.path.len();
        route_tiebreakers.push((route.approach_tile.y, route.approach_tile.x));
        pickup_keys.push(pickup.sort_key.clone());
        cursor = route.approach_tile;
    }

    let final_route = best_work_target_route(farm, &cursor, work_step)?;
    total_path_len += final_route.path.len();
    route_tiebreakers.push((final_route.approach_tile.y, final_route.approach_tile.x));

    Some(PickupOrderScore {
        total_path_len,
        pickup_keys,
        route_tiebreakers,
    })
}

fn append_steps_with_cursor(
    farm: &FarmState,
    planned: &mut Vec<ResidentTaskStep>,
    previous_tile: &mut Tile,
    steps: Vec<ResidentTaskStep>,
) -> Result<(), CommandError> {
    for step in steps {
        let route = best_work_target_route(farm, previous_tile, &step)
            .ok_or_else(|| CommandError::new("work target is unreachable"))?;
        *previous_tile = route.approach_tile;
        planned.push(step);
    }
    Ok(())
}

fn pickup_inputs_for_remaining_work(
    farm: &FarmState,
    catalog: &CatalogDocument,
    projected: &ProjectedInventory,
    remaining_work: &[ResidentTaskStep],
) -> Result<Vec<ItemStack>, CommandError> {
    let mut required = BTreeMap::new();
    for step in remaining_work {
        for input in step_inventory_inputs(farm, catalog, step)? {
            *required.entry(input.item_id).or_insert(0) += input.quantity;
        }
    }
    Ok(required
        .into_iter()
        .map(|(item_id, quantity)| {
            let carried = projected.items.get(&item_id).copied().unwrap_or(0);
            ItemStack::new(item_id, quantity.saturating_sub(carried))
        })
        .filter(|stack| stack.quantity > 0)
        .collect())
}

fn strip_trailing_cleanup_steps(farm: &mut FarmState, resident_id: &str) {
    // A physical producer delivery is part of an accepted dependency promise.
    if farm
        .resident_task_queues
        .get(resident_id)
        .and_then(|queue| queue.last())
        .is_some_and(|task| {
            concrete_chain::required_task(farm, resident_id, &task.id)
                || concrete_chain::is_job_task(farm, resident_id, &task.id)
        })
    {
        return;
    }

    // A physical return already backing another Resident commitment is immutable.
    if farm.resident_task_queues.iter().any(|(other, queue)| {
        other != resident_id
            && queue
                .iter()
                .flat_map(|task| &task.steps)
                .any(|step| matches!(step.work, ResidentTaskStepWork::PickupTools { .. }))
    }) {
        return;
    }
    let Some(queue) = farm.resident_task_queues.get_mut(resident_id) else {
        return;
    };
    let Some(task) = queue.last_mut() else {
        return;
    };

    if task.stop_requested {
        return;
    }

    while task.steps.last().is_some_and(|step| {
        matches!(
            step.work,
            ResidentTaskStepWork::DepositInventory { .. }
                | ResidentTaskStepWork::DepositItems { .. }
                | ResidentTaskStepWork::ReturnTools { .. }
        )
    }) {
        task.steps.pop();
    }

    if task.steps.is_empty() {
        queue.pop();
    }
}

fn ensure_idle_cleanup_tasks(farm: &mut FarmState, catalog: &CatalogDocument, now_ms: i64) {
    let resident_ids = farm
        .residents
        .iter()
        .map(|resident| resident.id.clone())
        .collect::<Vec<_>>();
    for resident_id in resident_ids {
        if farm
            .resident_task_queues
            .get(&resident_id)
            .is_some_and(|queue| !queue.is_empty())
        {
            continue;
        }
        let Some(inventory) = farm.resident_inventories.get(&resident_id).cloned() else {
            continue;
        };
        if inventory.items.is_empty() && inventory.tools.is_empty() {
            continue;
        }
        if !carried_items_fit_storage(farm, catalog, &inventory.items) {
            continue;
        }
        let mut projected = ProjectedInventory {
            items: inventory.items,
            tools: inventory.tools,
            tool_sources: inventory.tool_sources,
            item_capacity: inventory.item_capacity,
        };
        let mut steps = deposit_all_carried_items(catalog, &mut projected);
        steps.extend(return_all_carried_tools(farm, &mut projected));
        if steps.is_empty() {
            continue;
        }
        let Ok(steps) = plan_resident_task_steps(farm, &resident_id, steps) else {
            continue;
        };
        let ready_at_ms = now_ms
            + steps
                .first()
                .map(resident_task_step_duration_ms)
                .unwrap_or(0);
        let task_id = next_id(farm, "task");
        farm.resident_task_queues
            .entry(resident_id)
            .or_default()
            .push(ResidentTask {
                stop_requested: false,
                id: task_id,
                kind: ResidentTaskKind::FieldWork,
                steps,
                started_at_ms: now_ms,
                ready_at_ms,
            });
    }
}

fn carried_items_fit_storage(
    farm: &FarmState,
    catalog: &CatalogDocument,
    items: &BTreeMap<String, u32>,
) -> bool {
    let stacks = items
        .iter()
        .map(|(item_id, quantity)| ItemStack::new(item_id, *quantity))
        .collect::<Vec<_>>();
    has_storage_room_after_reservations(farm, catalog, &stacks)
}

fn projected_resident_inventory(
    farm: &FarmState,
    catalog: &CatalogDocument,
    resident_id: &str,
) -> ProjectedInventory {
    let base = farm
        .resident_inventories
        .get(resident_id)
        .cloned()
        .unwrap_or_else(crate::default_resident_inventory);
    let mut projected = ProjectedInventory {
        items: base.items,
        tools: base.tools,
        tool_sources: base.tool_sources,
        item_capacity: base.item_capacity,
    };

    if let Some(queue) = farm.resident_task_queues.get(resident_id) {
        for task in queue {
            for step in &task.steps {
                let _ = apply_projected_step(farm, catalog, &mut projected, step);
            }
        }
    }

    projected
}

fn apply_projected_step(
    farm: &FarmState,
    catalog: &CatalogDocument,
    projected: &mut ProjectedInventory,
    step: &ResidentTaskStep,
) -> Result<(), CommandError> {
    match &step.work {
        ResidentTaskStepWork::PickupItems { items, .. } => {
            add_projected_items(&mut projected.items, items);
        }
        ResidentTaskStepWork::PickupTools { tools, .. } => {
            add_projected_tools(&mut projected.tools, tools);
            if let ResidentTaskStepWork::PickupTools { source, tools } = &step.work {
                for tool in tools {
                    projected
                        .tool_sources
                        .insert(tool.tool_kind, source.clone());
                }
            }
        }
        ResidentTaskStepWork::DepositInventory { item_id, quantity } => {
            remove_projected_items(&mut projected.items, &[ItemStack::new(item_id, *quantity)])?;
        }
        ResidentTaskStepWork::DepositItems { items, .. } => {
            remove_projected_items(&mut projected.items, items)?;
        }
        ResidentTaskStepWork::DepositShopStock { items } => {
            remove_projected_items(&mut projected.items, items)?;
        }
        ResidentTaskStepWork::PickupShopStock { items } => {
            add_projected_items(&mut projected.items, items);
        }
        ResidentTaskStepWork::ReturnTools { tools, .. } => {
            if tools.is_empty() {
                projected.tools.clear();
                projected.tool_sources.clear();
            } else {
                remove_projected_tools(&mut projected.tools, tools)?;
                for tool in tools {
                    if projected.tools.get(&tool.tool_kind).copied().unwrap_or(0) == 0 {
                        projected.tool_sources.remove(&tool.tool_kind);
                    }
                }
            }
        }
        other => {
            let inputs = step_inventory_inputs(farm, catalog, step)?;
            remove_projected_items(&mut projected.items, &inputs)?;
            let outputs = step_inventory_outputs(farm, catalog, other);
            add_projected_items(&mut projected.items, &outputs);
        }
    }
    Ok(())
}

fn step_inventory_inputs(
    farm: &FarmState,
    catalog: &CatalogDocument,
    step: &ResidentTaskStep,
) -> Result<Vec<ItemStack>, CommandError> {
    let inputs = match &step.work {
        ResidentTaskStepWork::StartOvenRecipe { job_id, recipe_id } => {
            concrete_chain::recipe(farm, catalog, job_id, recipe_id)
                .map(|recipe| recipe.inputs)
                .unwrap_or_default()
        }
        ResidentTaskStepWork::FeedAnimal => {
            let ReservedWorkTarget::Animal { shelter_id, .. } = &step.reserved_work_target else {
                return Ok(Vec::new());
            };
            let Some(shelter) = farm
                .shelters
                .iter()
                .find(|shelter| shelter.id == *shelter_id)
            else {
                return Ok(Vec::new());
            };
            let Some(def) = catalog.shelter(&shelter.kind) else {
                return Ok(Vec::new());
            };
            vec![ItemStack::new(&def.feed_item_id, 1)]
        }
        _ => projected_step_inputs(catalog, &step.work),
    };
    Ok(inputs)
}

fn projected_step_inputs(catalog: &CatalogDocument, work: &ResidentTaskStepWork) -> Vec<ItemStack> {
    match work {
        ResidentTaskStepWork::PlantCrop { crop_id } => vec![ItemStack::new(crop_id, 1)],
        ResidentTaskStepWork::StartOvenRecipe { recipe_id, .. } => catalog
            .recipe(recipe_id)
            .map(|recipe| recipe.inputs.clone())
            .unwrap_or_default(),
        ResidentTaskStepWork::DepositShopStock { items } => items.clone(),
        ResidentTaskStepWork::FeedAnimal => Vec::new(),
        _ => Vec::new(),
    }
}

fn missing_projected_items(
    farm: &FarmState,
    projected: &ProjectedInventory,
    inputs: &[ItemStack],
) -> Result<Vec<ItemStack>, CommandError> {
    let mut pickups = Vec::new();
    for input in inputs {
        let carried = projected.items.get(&input.item_id).copied().unwrap_or(0);
        if carried >= input.quantity {
            continue;
        }
        let needed = input.quantity - carried;
        if available_stored_quantity(farm, &input.item_id) < needed {
            return Err(CommandError::new(format!(
                "not enough available {}",
                input.item_id
            )));
        }
        pickups.push(ItemStack::new(&input.item_id, needed));
    }
    Ok(pickups)
}

fn available_stored_quantity(farm: &FarmState, item_id: &str) -> u32 {
    let reserved = reserved_item_pickups(farm, item_id)
        .saturating_sub(concrete_chain::unproduced_pickups(farm, item_id));
    inventory_quantity(farm, item_id).saturating_sub(reserved)
}

fn reserved_item_pickups(farm: &FarmState, item_id: &str) -> u32 {
    farm.resident_task_queues
        .values()
        .flat_map(|queue| queue.iter())
        .flat_map(|task| task.steps.iter())
        .flat_map(|step| match &step.work {
            ResidentTaskStepWork::PickupItems { items, .. } => items.as_slice(),
            _ => &[][..],
        })
        .filter(|stack| stack.item_id == item_id)
        .map(|stack| stack.quantity)
        .sum()
}

fn add_projected_items(items: &mut BTreeMap<String, u32>, stacks: &[ItemStack]) {
    for stack in stacks {
        *items.entry(stack.item_id.clone()).or_insert(0) += stack.quantity;
    }
}

fn remove_projected_items(
    items: &mut BTreeMap<String, u32>,
    stacks: &[ItemStack],
) -> Result<(), CommandError> {
    for stack in stacks {
        if items.get(&stack.item_id).copied().unwrap_or(0) < stack.quantity {
            return Err(CommandError::new(format!(
                "not enough carried {}",
                stack.item_id
            )));
        }
    }
    for stack in stacks {
        let entry = items.entry(stack.item_id.clone()).or_insert(0);
        *entry -= stack.quantity;
        if *entry == 0 {
            items.remove(&stack.item_id);
        }
    }
    Ok(())
}

fn add_projected_tools(tools: &mut BTreeMap<ToolKind, u32>, stacks: &[ToolStack]) {
    for stack in stacks {
        *tools.entry(stack.tool_kind).or_insert(0) += stack.quantity;
    }
}

fn remove_projected_tools(
    tools: &mut BTreeMap<ToolKind, u32>,
    stacks: &[ToolStack],
) -> Result<(), CommandError> {
    for stack in stacks {
        if tools.get(&stack.tool_kind).copied().unwrap_or(0) < stack.quantity {
            return Err(CommandError::new("required tool unavailable"));
        }
    }
    for stack in stacks {
        let entry = tools.entry(stack.tool_kind).or_insert(0);
        *entry -= stack.quantity;
        if *entry == 0 {
            tools.remove(&stack.tool_kind);
        }
    }
    Ok(())
}

fn carried_item_quantity(items: &BTreeMap<String, u32>) -> u32 {
    items.values().sum()
}

fn stack_quantity(stacks: &[ItemStack]) -> u32 {
    stacks.iter().map(|stack| stack.quantity).sum()
}

fn deposit_all_carried_items(
    catalog: &CatalogDocument,
    projected: &mut ProjectedInventory,
) -> Vec<ResidentTaskStep> {
    let items = projected
        .items
        .iter()
        .map(|(item_id, quantity)| ItemStack::new(item_id, *quantity))
        .collect::<Vec<_>>();
    projected.items.clear();
    items
        .into_iter()
        .map(|item| {
            let destination = storage_source_for_item(catalog, &item.item_id);
            resident_task_step(
                reserved_target_for_storage_source(&destination),
                ResidentTaskStepWork::DepositItems {
                    destination,
                    items: vec![item],
                },
            )
        })
        .collect()
}

fn return_all_carried_tools(
    farm: &FarmState,
    projected: &mut ProjectedInventory,
) -> Vec<ResidentTaskStep> {
    let tools = projected
        .tools
        .iter()
        .map(|(tool_kind, quantity)| {
            let source = projected
                .tool_sources
                .get(tool_kind)
                .cloned()
                .unwrap_or_else(|| fallback_tool_return_source(farm, *tool_kind));
            (source, ToolStack::new(*tool_kind, *quantity))
        })
        .collect::<Vec<_>>();
    projected.tools.clear();
    projected.tool_sources.clear();
    group_tool_return_steps(tools)
}

fn group_tool_return_steps(tools: Vec<(ToolSourceRef, ToolStack)>) -> Vec<ResidentTaskStep> {
    let mut grouped: Vec<(ToolSourceRef, Vec<ToolStack>)> = Vec::new();
    for (source, tool) in tools {
        if let Some((_, tools)) = grouped
            .iter_mut()
            .find(|(existing_source, _)| *existing_source == source)
        {
            tools.push(tool);
        } else {
            grouped.push((source, vec![tool]));
        }
    }
    grouped
        .into_iter()
        .map(|(source, tools)| {
            resident_task_step(
                ReservedWorkTarget::ToolSource,
                ResidentTaskStepWork::ReturnTools { source, tools },
            )
        })
        .collect()
}

fn fallback_tool_return_source(farm: &FarmState, tool_kind: ToolKind) -> ToolSourceRef {
    if is_field_tool(tool_kind) {
        if let Some(tool_shed) = &farm.tool_shed {
            return ToolSourceRef::ToolShed {
                id: tool_shed.id.clone(),
            };
        }
    }
    ToolSourceRef::Farmhouse
}

fn available_tool_sources(farm: &FarmState, tool_kind: ToolKind) -> Vec<ToolSourceRef> {
    let mut sources = Vec::new();
    if tool_source_available(farm, &ToolSourceRef::Farmhouse, tool_kind) {
        sources.push(ToolSourceRef::Farmhouse);
    }
    if let Some(source) = available_tool_shed_source(farm, tool_kind) {
        sources.push(source);
    }
    sources.sort_by_key(tool_source_sort_key);
    sources
}

fn is_field_tool(tool_kind: ToolKind) -> bool {
    matches!(tool_kind, ToolKind::Hoe | ToolKind::Sickle)
}

fn available_tool_shed_source(farm: &FarmState, tool_kind: ToolKind) -> Option<ToolSourceRef> {
    let tool_shed = farm.tool_shed.as_ref()?;
    let source = ToolSourceRef::ToolShed {
        id: tool_shed.id.clone(),
    };
    tool_source_available(farm, &source, tool_kind).then_some(source)
}

fn tool_source_available(farm: &FarmState, source: &ToolSourceRef, tool_kind: ToolKind) -> bool {
    let indefinitely_held: u64 = tool_intervals(farm)
        .iter()
        .filter(|interval| {
            interval.source == *source && interval.kind == tool_kind && interval.end == i64::MAX
        })
        .map(|interval| u64::from(interval.quantity))
        .sum();
    physical_tool_total(farm, source, tool_kind) > indefinitely_held
}

fn storage_source_sort_key(source: &StorageSourceRef) -> &'static str {
    match source {
        StorageSourceRef::Silo => "silo",
        StorageSourceRef::Barn => "barn",
    }
}

fn tool_source_sort_key(source: &ToolSourceRef) -> String {
    match source {
        ToolSourceRef::Farmhouse => "farmhouse".to_owned(),
        ToolSourceRef::ToolShed { id } => format!("tool_shed:{id}"),
    }
}

fn tool_kind_sort_key(tool_kind: ToolKind) -> &'static str {
    match tool_kind {
        ToolKind::Hoe => "hoe",
        ToolKind::Sickle => "sickle",
        ToolKind::MixingBowl => "mixing_bowl",
        ToolKind::OvenMitt => "oven_mitt",
        ToolKind::FeedBucket => "feed_bucket",
        ToolKind::CollectionPail => "collection_pail",
        ToolKind::Wrench => "wrench",
    }
}

fn tool_source_quantity(farm: &FarmState, source: &ToolSourceRef, tool_kind: ToolKind) -> u32 {
    match source {
        ToolSourceRef::Farmhouse => farm
            .farmhouse_tool_stock
            .get(&tool_kind)
            .copied()
            .unwrap_or(0),
        ToolSourceRef::ToolShed { id } => farm
            .tool_shed
            .as_ref()
            .filter(|tool_shed| tool_shed.id == *id)
            .and_then(|tool_shed| tool_shed.tool_stock.get(&tool_kind).copied())
            .unwrap_or(0),
    }
}

// This calendar is reconstructed from physical custody and remaining queue steps.
// It is never persisted and never transfers a Tool.
#[derive(Clone)]
struct ToolInterval {
    resident: String,
    task_id: String,
    source: ToolSourceRef,
    kind: ToolKind,
    quantity: u32,
    start: i64,
    end: i64,
}

fn tool_intervals(farm: &FarmState) -> Vec<ToolInterval> {
    let mut result = Vec::new();
    let residents = farm
        .resident_task_queues
        .keys()
        .chain(farm.resident_inventories.keys())
        .collect::<BTreeSet<_>>();
    for resident in residents {
        let queue = farm
            .resident_task_queues
            .get(resident)
            .map(Vec::as_slice)
            .unwrap_or_default();
        let mut held = Vec::<ToolInterval>::new();
        if let Some(inventory) = farm.resident_inventories.get(resident) {
            for (kind, quantity) in &inventory.tools {
                held.push(ToolInterval {
                    resident: resident.clone(),
                    task_id: queue
                        .first()
                        .map(|task| task.id.clone())
                        .unwrap_or_default(),
                    source: inventory
                        .tool_sources
                        .get(kind)
                        .cloned()
                        .unwrap_or_else(|| fallback_tool_return_source(farm, *kind)),
                    kind: *kind,
                    quantity: *quantity,
                    start: i64::MIN,
                    end: i64::MAX,
                });
            }
        }
        for task in queue {
            let mut at = task.ready_at_ms;
            for (index, step) in task.steps.iter().enumerate() {
                if index > 0 {
                    at = at.saturating_add(resident_task_step_duration_ms(step));
                }
                match &step.work {
                    ResidentTaskStepWork::PickupTools { source, tools } => {
                        for stack in tools {
                            held.push(ToolInterval {
                                resident: resident.clone(),
                                task_id: task.id.clone(),
                                source: source.clone(),
                                kind: stack.tool_kind,
                                quantity: stack.quantity,
                                start: at,
                                end: i64::MAX,
                            });
                        }
                    }
                    ResidentTaskStepWork::ReturnTools { source, tools } => {
                        let returns = if tools.is_empty() {
                            held.iter()
                                .filter(|item| item.source == *source)
                                .map(|item| ToolStack::new(item.kind, item.quantity))
                                .collect()
                        } else {
                            tools.clone()
                        };
                        for stack in returns {
                            let mut left = stack.quantity;
                            for origin in held.iter_mut().filter(|item| {
                                item.source == *source && item.kind == stack.tool_kind
                            }) {
                                let quantity = left.min(origin.quantity);
                                if quantity > 0 {
                                    result.push(ToolInterval {
                                        quantity,
                                        end: if farm.blocked_resident_tasks.contains_key(resident) {
                                            i64::MAX
                                        } else {
                                            at
                                        },
                                        ..origin.clone()
                                    });
                                    origin.quantity -= quantity;
                                    left -= quantity;
                                }
                                if left == 0 {
                                    break;
                                }
                            }
                        }
                        held.retain(|item| item.quantity > 0);
                    }
                    _ => {}
                }
            }
        }
        result.extend(held);
    }
    result
}

fn physical_tool_total(farm: &FarmState, source: &ToolSourceRef, kind: ToolKind) -> u64 {
    u64::from(tool_source_quantity(farm, source, kind))
        + farm
            .resident_inventories
            .values()
            .filter(|inventory| inventory.tool_sources.get(&kind) == Some(source))
            .map(|inventory| u64::from(inventory.tools.get(&kind).copied().unwrap_or(0)))
            .sum::<u64>()
}

fn commitment_order(interval: &ToolInterval) -> (bool, u64, &str) {
    (
        interval.start != i64::MIN,
        interval
            .task_id
            .strip_prefix("task-")
            .and_then(|id| id.parse().ok())
            .unwrap_or(0),
        &interval.resident,
    )
}

// Find the first interval capacity conflict against earlier commitments. Return
// the release backing the wait, never a speculative additional physical Tool.
fn tool_conflict_release(
    farm: &FarmState,
    intervals: &[ToolInterval],
    candidate: &ToolInterval,
) -> Option<i64> {
    if candidate.start >= candidate.end || candidate.quantity == 0 {
        return None;
    }
    let prior = intervals
        .iter()
        .filter(|other| {
            other.source == candidate.source
                && other.kind == candidate.kind
                && commitment_order(other) < commitment_order(candidate)
                && other.start < candidate.end
                && other.end > candidate.start
        })
        .collect::<Vec<_>>();
    let capacity = physical_tool_total(farm, &candidate.source, candidate.kind);
    let mut points = vec![candidate.start];
    points.extend(prior.iter().map(|other| other.start.max(candidate.start)));
    points.sort_unstable();
    points.dedup();
    for at in points {
        let active = prior
            .iter()
            .filter(|other| other.start <= at && at < other.end)
            .collect::<Vec<_>>();
        let used: u64 = active.iter().map(|other| u64::from(other.quantity)).sum();
        if used + u64::from(candidate.quantity) > capacity {
            return Some(
                active
                    .iter()
                    .map(|other| other.end)
                    .min()
                    .unwrap_or(i64::MAX),
            );
        }
    }
    None
}

fn earliest_tool_start(
    farm: &FarmState,
    resident: &str,
    steps: &[ResidentTaskStep],
    mut start: i64,
) -> Result<i64, CommandError> {
    let mut scratch = farm.clone();
    let id = format!("task-{}", farm.next_id);
    let budget = farm
        .resident_task_queues
        .values()
        .flat_map(|queue| queue.iter())
        .map(|task| task.steps.len())
        .sum::<usize>()
        + 1;
    for _ in 0..=budget {
        let ready = start
            .checked_add(
                steps
                    .first()
                    .map(resident_task_step_duration_ms)
                    .unwrap_or(0),
            )
            .ok_or_else(|| CommandError::new("tool reservation timing overflow"))?;
        let queue = scratch
            .resident_task_queues
            .entry(resident.to_owned())
            .or_default();
        queue.retain(|task| task.id != id);
        queue.push(ResidentTask {
            stop_requested: false,
            id: id.clone(),
            kind: ResidentTaskKind::FieldWork,
            steps: steps.to_vec(),
            started_at_ms: start,
            ready_at_ms: ready,
        });
        validate_tool_timing(&scratch)?;
        let intervals = tool_intervals(&scratch);
        let mut shift = 0;
        for interval in intervals
            .iter()
            .filter(|interval| interval.task_id == id && interval.start != i64::MIN)
        {
            if let Some(release) = tool_conflict_release(farm, &intervals, interval) {
                shift = shift.max(
                    release
                        .checked_sub(interval.start)
                        .ok_or_else(|| CommandError::new("required tool unavailable"))?,
                );
                if release == i64::MAX {
                    return Err(CommandError::new("required tool unavailable"));
                }
            }
        }
        if shift == 0 {
            return Ok(start);
        }
        start = start
            .checked_add(shift)
            .ok_or_else(|| CommandError::new("tool reservation timing overflow"))?;
    }
    Err(CommandError::new("required tool unavailable"))
}

fn shift_task_and_tail(
    farm: &mut FarmState,
    resident: &str,
    task_id: &str,
    delta: i64,
) -> Result<(), CommandError> {
    let queue = farm
        .resident_task_queues
        .get_mut(resident)
        .ok_or_else(|| CommandError::new("resident task queue not found"))?;
    let index = queue
        .iter()
        .position(|task| task.id == task_id)
        .ok_or_else(|| CommandError::new("resident task not found"))?;
    for task in &queue[index..] {
        task.started_at_ms
            .checked_add(delta)
            .and_then(|_| task.ready_at_ms.checked_add(delta))
            .ok_or_else(|| CommandError::new("tool reservation timing overflow"))?;
    }
    for task in &mut queue[index..] {
        task.started_at_ms += delta;
        task.ready_at_ms += delta;
    }
    Ok(())
}

fn validate_tool_timing(farm: &FarmState) -> Result<(), CommandError> {
    for task in farm.resident_task_queues.values().flatten() {
        task.steps
            .iter()
            .skip(1)
            .try_fold(task.ready_at_ms, |at, step| {
                at.checked_add(resident_task_step_duration_ms(step))
            })
            .ok_or_else(|| CommandError::new("tool reservation timing overflow"))?;
    }
    Ok(())
}

fn reconcile_tool_times(farm: &mut FarmState) -> Result<(), CommandError> {
    validate_tool_timing(farm)?;
    let budget = farm
        .resident_task_queues
        .values()
        .flat_map(|queue| queue.iter())
        .map(|task| task.steps.len())
        .sum::<usize>()
        + 1;
    for _ in 0..=budget {
        autonomous_wait::absorb_predecessor_overrun(farm);
        let mut adjustment = None;
        for (resident, queue) in &farm.resident_task_queues {
            for pair in queue.windows(2) {
                let release = resident_task_tail_ready_at(&pair[0]);
                if pair[1].started_at_ms < release {
                    adjustment = Some((
                        resident.clone(),
                        pair[1].id.clone(),
                        release
                            .checked_sub(pair[1].started_at_ms)
                            .ok_or_else(|| CommandError::new("tool reservation timing overflow"))?,
                    ));
                    break;
                }
            }
            if adjustment.is_some() {
                break;
            }
        }
        if adjustment.is_none() {
            let intervals = tool_intervals(farm);
            for interval in &intervals {
                if let Some(release) = tool_conflict_release(farm, &intervals, interval) {
                    if release == i64::MAX {
                        continue;
                    }
                    adjustment = Some((
                        interval.resident.clone(),
                        interval.task_id.clone(),
                        release
                            .checked_sub(interval.start)
                            .ok_or_else(|| CommandError::new("tool reservation timing overflow"))?,
                    ));
                    break;
                }
            }
        }
        let Some((resident, task, delta)) = adjustment else {
            return Ok(());
        };
        shift_task_and_tail(farm, &resident, &task, delta)?;
    }
    Err(CommandError::new(
        "tool reservation schedule cannot converge",
    ))
}

fn storage_source_for_item(catalog: &CatalogDocument, item_id: &str) -> StorageSourceRef {
    if catalog
        .item_kind(item_id)
        .is_some_and(|kind| *kind == ItemKind::Crop)
    {
        StorageSourceRef::Silo
    } else {
        StorageSourceRef::Barn
    }
}

fn reserved_target_for_storage_source(source: &StorageSourceRef) -> ReservedWorkTarget {
    match source {
        StorageSourceRef::Silo => ReservedWorkTarget::Silo,
        StorageSourceRef::Barn => ReservedWorkTarget::Barn,
    }
}

fn push_planned_resident_work(farm: &mut FarmState, planned: PlannedResidentWork) {
    let task = ResidentTask {
        stop_requested: false,
        id: next_id(farm, "task"),
        kind: planned.kind,
        steps: planned.steps,
        started_at_ms: planned.started_at_ms,
        ready_at_ms: planned.ready_at_ms,
    };
    farm.resident_task_queues
        .entry(planned.resident_id)
        .or_default()
        .push(task);
}

fn resident_task_tail_ready_at(task: &ResidentTask) -> i64 {
    task.ready_at_ms
        + task
            .steps
            .iter()
            .skip(1)
            .map(resident_task_step_duration_ms)
            .sum::<i64>()
}

fn projected_resident_start_tile(farm: &FarmState, resident_id: &str) -> Tile {
    farm.resident_task_queues
        .get(resident_id)
        .and_then(|queue| queue.last())
        .and_then(|task| task.steps.last())
        .and_then(|step| step.approach_tile.clone())
        .or_else(|| farm.resident_locations.get(resident_id).cloned())
        .unwrap_or_else(|| Tile::new(8, 10))
}

fn plan_resident_task_steps(
    farm: &FarmState,
    resident_id: &str,
    mut steps: Vec<ResidentTaskStep>,
) -> Result<Vec<ResidentTaskStep>, CommandError> {
    let mut previous_tile = projected_resident_start_tile(farm, resident_id);
    for step in steps.iter_mut() {
        let route = best_work_target_route(farm, &previous_tile, step)
            .ok_or_else(|| CommandError::new("work target is unreachable"))?;

        apply_route_to_step(step, route);
        previous_tile = step.approach_tile.clone().unwrap_or(previous_tile);
    }
    Ok(steps)
}

fn apply_route_to_step(step: &mut ResidentTaskStep, route: PlannedRoute) {
    let work_duration_ms = resident_task_step_work_duration_ms(&step.work);
    let walk_duration_ms = route.walk_duration_ms();
    step.approach_tile = Some(route.approach_tile);
    step.walk_path = route.path;
    step.walk_duration_ms = walk_duration_ms;
    step.work_duration_ms = work_duration_ms;
    step.duration_ms = walk_duration_ms + work_duration_ms;
}

fn resident_task_step_work_duration_ms(work: &ResidentTaskStepWork) -> i64 {
    match work {
        ResidentTaskStepWork::PickupItems { .. }
        | ResidentTaskStepWork::PickupTools { .. }
        | ResidentTaskStepWork::DepositInventory { .. }
        | ResidentTaskStepWork::DepositItems { .. }
        | ResidentTaskStepWork::DepositShopStock { .. }
        | ResidentTaskStepWork::PickupShopStock { .. }
        | ResidentTaskStepWork::ReturnTools { .. }
        | ResidentTaskStepWork::AutonomousWait { .. } => 0,
        ResidentTaskStepWork::PlantCrop { .. }
        | ResidentTaskStepWork::HarvestCrop { .. }
        | ResidentTaskStepWork::CollectMachineJob { .. }
        | ResidentTaskStepWork::StartOvenRecipe { .. }
        | ResidentTaskStepWork::CollectOvenJob { .. }
        | ResidentTaskStepWork::FeedAnimal
        | ResidentTaskStepWork::CollectAnimalProduct { .. } => RESIDENT_FIELD_WORK_BASE_DURATION_MS,
    }
}

#[derive(Debug, Clone)]
struct PlannedRoute {
    approach_tile: Tile,
    path: Vec<Tile>,
}

impl PlannedRoute {
    fn walk_duration_ms(&self) -> i64 {
        self.path.len() as i64 * RESIDENT_FIELD_WORK_WALKED_TILE_DURATION_MS
    }
}

fn best_work_target_route(
    farm: &FarmState,
    start: &Tile,
    step: &ResidentTaskStep,
) -> Option<PlannedRoute> {
    let target_candidates = work_target_candidates(farm, step)?;
    let search = WalkSearch::from(farm, start)?;
    let mut best: Option<(usize, i32, i32, i32, i32, PlannedRoute)> = None;
    for target in target_candidates {
        let Some(path) = search.path_to(&target) else {
            continue;
        };
        let score = (
            path.len(),
            target.y,
            target.x,
            0,
            0,
            PlannedRoute {
                approach_tile: target,
                path,
            },
        );
        if best
            .as_ref()
            .is_none_or(|current| route_score_less(&score, current))
        {
            best = Some(score);
        }
    }
    best.map(|(_, _, _, _, _, route)| route)
}

fn route_score_less(
    left: &(usize, i32, i32, i32, i32, PlannedRoute),
    right: &(usize, i32, i32, i32, i32, PlannedRoute),
) -> bool {
    (left.0, left.1, left.2, left.3, left.4) < (right.0, right.1, right.2, right.3, right.4)
}

fn work_target_candidates(farm: &FarmState, step: &ResidentTaskStep) -> Option<Vec<Tile>> {
    match &step.reserved_work_target {
        ReservedWorkTarget::Silo => Some(approach_tiles_for_footprint(
            farm,
            &farm.silo_tile,
            structure_footprint(&StructureKind::Silo),
        )),
        ReservedWorkTarget::Barn => Some(approach_tiles_for_footprint(
            farm,
            &farm.barn_tile,
            structure_footprint(&StructureKind::Barn),
        )),
        ReservedWorkTarget::ToolSource => match &step.work {
            ResidentTaskStepWork::PickupTools { source, .. }
            | ResidentTaskStepWork::ReturnTools { source, .. } => {
                tool_source_ref_candidates(farm, source)
            }
            _ => Some(tool_source_candidates(farm)),
        },
        ReservedWorkTarget::FieldPlot { plot_id } => {
            let plot = farm.field_plots.iter().find(|plot| plot.id == *plot_id)?;
            Some(vec![plot.tile.clone()])
        }
        ReservedWorkTarget::Machine { machine_id } => {
            let machine = farm
                .machines
                .iter()
                .find(|machine| machine.id == *machine_id)?;
            Some(approach_tiles_for_footprint(
                farm,
                &machine.tile,
                structure_footprint(&machine_structure_kind(&machine.kind)),
            ))
        }
        ReservedWorkTarget::Animal { shelter_id, .. } => {
            let shelter = farm
                .shelters
                .iter()
                .find(|shelter| shelter.id == *shelter_id)?;
            Some(approach_tiles_for_footprint(
                farm,
                &shelter.tile,
                structure_footprint(&shelter_structure_kind(&shelter.kind)),
            ))
        }
        ReservedWorkTarget::Oven => Some(approach_tiles_for_footprint(
            farm,
            &Tile::new(FARM_HOUSE_TILE_X, FARM_HOUSE_TILE_Y),
            FARM_HOUSE_FOOTPRINT,
        )),
        ReservedWorkTarget::FarmShop { shop_id } => {
            let shop = farm.farm_shop.as_ref().filter(|shop| shop.id == *shop_id)?;
            Some(approach_tiles_for_footprint(
                farm,
                &shop.tile,
                structure_footprint(&StructureKind::FarmShop),
            ))
        }
    }
}

fn tool_source_ref_candidates(farm: &FarmState, source: &ToolSourceRef) -> Option<Vec<Tile>> {
    match source {
        ToolSourceRef::Farmhouse => Some(approach_tiles_for_footprint(
            farm,
            &Tile::new(FARM_HOUSE_TILE_X, FARM_HOUSE_TILE_Y),
            FARM_HOUSE_FOOTPRINT,
        )),
        ToolSourceRef::ToolShed { id } => farm
            .tool_shed
            .as_ref()
            .filter(|tool_shed| tool_shed.id == *id)
            .map(|tool_shed| {
                approach_tiles_for_footprint(
                    farm,
                    &tool_shed.tile,
                    structure_footprint(&StructureKind::ToolShed),
                )
            }),
    }
}

fn tool_source_candidates(farm: &FarmState) -> Vec<Tile> {
    let mut candidates = approach_tiles_for_footprint(
        farm,
        &Tile::new(FARM_HOUSE_TILE_X, FARM_HOUSE_TILE_Y),
        FARM_HOUSE_FOOTPRINT,
    );
    if let Some(tool_shed) = &farm.tool_shed {
        candidates.extend(approach_tiles_for_footprint(
            farm,
            &tool_shed.tile,
            structure_footprint(&StructureKind::ToolShed),
        ));
    }
    candidates.sort_by_key(|tile| (tile.y, tile.x));
    candidates.dedup_by(|left, right| left.x == right.x && left.y == right.y);
    candidates
}

fn approach_tiles_for_footprint(
    farm: &FarmState,
    origin: &Tile,
    footprint: StructureFootprint,
) -> Vec<Tile> {
    let mut candidates = Vec::new();
    for x in origin.x..origin.x + footprint.width {
        candidates.push(Tile::new(x, origin.y - 1));
        candidates.push(Tile::new(x, origin.y + footprint.height));
    }
    for y in origin.y..origin.y + footprint.height {
        candidates.push(Tile::new(origin.x - 1, y));
        candidates.push(Tile::new(origin.x + footprint.width, y));
    }
    candidates.sort_by_key(|tile| (tile.y, tile.x));
    candidates.dedup_by(|left, right| left.x == right.x && left.y == right.y);
    candidates
        .into_iter()
        .filter(|tile| is_walkable_tile(farm, tile))
        .collect()
}

fn find_walk_path(farm: &FarmState, start: &Tile, target: &Tile) -> Option<Vec<Tile>> {
    WalkSearch::from(farm, start)?.path_to(target)
}

const FARM_TILE_COUNT: usize = (FARM_GRID_SIZE * FARM_GRID_SIZE) as usize;

fn tile_index(x: i32, y: i32) -> Option<usize> {
    is_tile_inside_farm(&Tile::new(x, y)).then_some((y * FARM_GRID_SIZE + x) as usize)
}

/// One breadth-first search from `start` over the whole Farm; it answers every
/// target's shortest path.
struct WalkSearch {
    start: usize,
    /// The tile each reached tile was entered from; `start` maps to itself.
    previous: [Option<usize>; FARM_TILE_COUNT],
}

impl WalkSearch {
    /// `None` when `start` itself is not walkable.
    fn from(farm: &FarmState, start: &Tile) -> Option<Self> {
        let mut blocked = [false; FARM_TILE_COUNT];
        let farm_house = (
            Tile::new(FARM_HOUSE_TILE_X, FARM_HOUSE_TILE_Y),
            FARM_HOUSE_FOOTPRINT,
        );
        for (origin, footprint) in structure_footprints(farm).into_iter().chain([farm_house]) {
            for y in origin.y..origin.y + footprint.height {
                for x in origin.x..origin.x + footprint.width {
                    if let Some(index) = tile_index(x, y) {
                        blocked[index] = true;
                    }
                }
            }
        }
        let start = tile_index(start.x, start.y).filter(|index| !blocked[*index])?;
        let mut previous = [None; FARM_TILE_COUNT];
        previous[start] = Some(start);
        let mut queue = VecDeque::from([start]);
        while let Some(current) = queue.pop_front() {
            let x = current as i32 % FARM_GRID_SIZE;
            let y = current as i32 / FARM_GRID_SIZE;
            // This neighbor order decides between equally short paths.
            for (x, y) in [(x, y - 1), (x - 1, y), (x + 1, y), (x, y + 1)] {
                let Some(neighbor) = tile_index(x, y) else {
                    continue;
                };
                if !blocked[neighbor] && previous[neighbor].is_none() {
                    previous[neighbor] = Some(current);
                    queue.push_back(neighbor);
                }
            }
        }
        Some(Self { start, previous })
    }

    /// The tiles walked after `start`, ending at `target`.
    fn path_to(&self, target: &Tile) -> Option<Vec<Tile>> {
        let mut cursor = tile_index(target.x, target.y)?;
        self.previous[cursor]?;
        let mut path = Vec::new();
        while cursor != self.start {
            path.push(Tile::new(
                cursor as i32 % FARM_GRID_SIZE,
                cursor as i32 / FARM_GRID_SIZE,
            ));
            cursor = self.previous[cursor]?;
        }
        path.reverse();
        Some(path)
    }
}

fn is_walkable_tile(farm: &FarmState, tile: &Tile) -> bool {
    is_tile_inside_farm(tile)
        && !footprint_contains(
            &Tile::new(FARM_HOUSE_TILE_X, FARM_HOUSE_TILE_Y),
            FARM_HOUSE_FOOTPRINT,
            tile,
        )
        && !structure_footprints(farm)
            .into_iter()
            .any(|(origin, footprint)| footprint_contains(&origin, footprint, tile))
}

fn resident_task_step_duration_ms(step: &ResidentTaskStep) -> i64 {
    step.duration_ms.max(0)
}

fn complete_resident_tasks(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
) -> Vec<FarmEvent> {
    let mut events = Vec::new();
    let mut failed = BTreeSet::new();
    loop {
        // Malformed timing must not stop unrelated accepted work. Physical
        // pickup checks below still prevent stealing held Tools.
        let _ = concrete_chain::reconcile(farm);
        let _ = reconcile_tool_times(farm);
        // The existing executor advances the earliest ready head across Residents.
        // At a shared instant a physical return precedes a dependent checkout.
        let next = farm
            .resident_task_queues
            .keys()
            .filter(|resident| !failed.contains(*resident))
            .filter_map(|resident| {
                ready_resident_task_step(farm, resident, now_ms).map(|(task, step, at)| {
                    (
                        at,
                        !matches!(step.work, ResidentTaskStepWork::ReturnTools { .. }),
                        resident.clone(),
                        task,
                        step,
                    )
                })
            })
            .min_by(|a, b| (&a.0, &a.1, &a.2).cmp(&(&b.0, &b.1, &b.2)));
        let Some((at, _, resident, task_id, step)) = next else {
            break;
        };
        match complete_resident_task_step(farm, catalog, &resident, &task_id, step, at) {
            Ok(step_events) => {
                pop_ready_resident_task_step(farm, &resident, now_ms);
                ensure_idle_cleanup_tasks(farm, catalog, at);
                farm.blocked_resident_tasks.remove(&resident);
                events.extend(step_events);
                failed.clear();
            }
            Err(block) => {
                farm.blocked_resident_tasks.insert(
                    resident.clone(),
                    crate::BlockedResidentTask {
                        task_id,
                        reason: block.reason,
                        message: block.message,
                    },
                );
                failed.insert(resident);
            }
        }
    }
    events
}

struct ResidentTaskBlock {
    reason: String,
    message: String,
}

impl ResidentTaskBlock {
    fn new(reason: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            reason: reason.into(),
            message: message.into(),
        }
    }
}

fn ready_resident_task_step(
    farm: &FarmState,
    resident_id: &str,
    now_ms: i64,
) -> Option<(String, ResidentTaskStep, i64)> {
    let queue = farm.resident_task_queues.get(resident_id)?;
    let task = queue.first()?;
    if task.ready_at_ms > now_ms {
        return None;
    }
    if let Some(ResidentTaskStep {
        work: ResidentTaskStepWork::PickupTools { source, tools },
        ..
    }) = task.steps.first()
    {
        if tools.iter().any(|stack| {
            tool_source_quantity(farm, source, stack.tool_kind) < stack.quantity
                && farm.resident_inventories.iter().any(|(other, inventory)| {
                    other != resident_id
                        && inventory.tool_sources.get(&stack.tool_kind) == Some(source)
                        && inventory.tools.get(&stack.tool_kind).copied().unwrap_or(0) > 0
                })
        }) {
            return None;
        }
    }
    // A wait cannot hand back to the Resident before its phase has begun.
    if task
        .steps
        .first()
        .is_some_and(|step| !autonomous_wait::phase_started(farm, step))
    {
        return None;
    }
    if let Some(ResidentTaskStep {
        work: ResidentTaskStepWork::CollectOvenJob { job_id, .. },
        ..
    }) = task.steps.first()
    {
        let job = farm.oven.queue.iter().find(|job| job.id == *job_id)?;
        if job.status != OvenJobStatus::Producing || job.ready_at_ms > task.ready_at_ms {
            return None;
        }
    }
    if let Some(ResidentTaskStep {
        work: ResidentTaskStepWork::HarvestCrop { crop_id, .. },
        reserved_work_target: ReservedWorkTarget::FieldPlot { plot_id },
        ..
    }) = task.steps.first()
    {
        if farm
            .field_plots
            .iter()
            .find(|plot| plot.id == *plot_id)
            .and_then(|plot| plot.crop.as_ref())
            .is_none_or(|crop| crop.item_id != *crop_id || crop.ready_at_ms > task.ready_at_ms)
        {
            return None;
        }
    }
    Some((
        task.id.clone(),
        task.steps.first()?.clone(),
        task.ready_at_ms,
    ))
}

fn pop_ready_resident_task_step(
    farm: &mut FarmState,
    resident_id: &str,
    now_ms: i64,
) -> Option<(ResidentTaskStep, i64)> {
    let queue = farm.resident_task_queues.get_mut(resident_id)?;
    let task = queue.first_mut()?;
    if task.ready_at_ms > now_ms {
        return None;
    }
    let completed_at = task.ready_at_ms;
    let step = task.steps.remove(0);
    if task.steps.is_empty() {
        queue.remove(0);
    } else {
        task.started_at_ms = completed_at;
        task.ready_at_ms = completed_at
            + task
                .steps
                .first()
                .map(resident_task_step_duration_ms)
                .unwrap_or(0);
    }
    if let Some(approach_tile) = &step.approach_tile {
        farm.resident_locations
            .insert(resident_id.to_owned(), approach_tile.clone());
    }
    Some((step, completed_at))
}

fn complete_resident_task_step(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    resident_id: &str,
    task_id: &str,
    step: ResidentTaskStep,
    completed_at_ms: i64,
) -> Result<Vec<FarmEvent>, ResidentTaskBlock> {
    // Physical cleanup cannot credit inventory through an obsolete saved route
    // or overfill storage. Keep custody and the Step intact for ordinary retry.
    let stopped = farm
        .resident_task_queues
        .get(resident_id)
        .and_then(|queue| queue.first())
        .is_some_and(|task| task.stop_requested);
    if stopped
        && matches!(
            step.work,
            ResidentTaskStepWork::DepositItems { .. } | ResidentTaskStepWork::ReturnTools { .. }
        )
        && !work_target_candidates(farm, &step).is_some_and(|tiles| {
            step.approach_tile
                .as_ref()
                .is_some_and(|tile| tiles.contains(tile) && is_walkable_tile(farm, tile))
        })
    {
        return Err(ResidentTaskBlock::new(
            "target_unreachable",
            "physical cleanup target is unreachable",
        ));
    }
    // A declared Tool requirement must be in this Resident's custody at the Step boundary.
    if let Some(tool_kind) = step.work.required_tool() {
        let held = farm
            .resident_inventories
            .get(resident_id)
            .and_then(|inventory| inventory.tools.get(&tool_kind))
            .copied()
            .unwrap_or(0);
        if held == 0 {
            return Err(ResidentTaskBlock::new(
                "missing_tools",
                "the Step's required Tool is not carried",
            ));
        }
    }
    match step.work {
        ResidentTaskStepWork::PickupItems { items, .. } => {
            remove_inventory(farm, &items)
                .map_err(|error| ResidentTaskBlock::new("missing_items", error.message))?;
            add_resident_items(farm, resident_id, &items);
            Ok(Vec::new())
        }
        ResidentTaskStepWork::PickupShopStock { items } => {
            let ReservedWorkTarget::FarmShop { shop_id } = step.reserved_work_target else {
                return Err(ResidentTaskBlock::new(
                    "target_mismatch",
                    "shop stock pickup step is not assigned to the Farm Shop",
                ));
            };
            let Some(shop) = farm.farm_shop.as_mut().filter(|shop| shop.id == shop_id) else {
                return Err(ResidentTaskBlock::new(
                    "target_missing",
                    "farm shop no longer exists",
                ));
            };
            remove_farm_shop_stock(shop, &items)
                .map_err(|error| ResidentTaskBlock::new("missing_shop_stock", error.message))?;
            add_resident_items(farm, resident_id, &items);
            cleanup_farm_shop_prices(farm);
            Ok(items
                .iter()
                .map(|item| FarmEvent::FarmShopUnstocked {
                    item_id: item.item_id.clone(),
                    quantity: item.quantity,
                })
                .collect())
        }
        ResidentTaskStepWork::PickupTools { source, tools } => {
            remove_tool_source_tools(farm, &source, &tools)
                .map_err(|error| ResidentTaskBlock::new("missing_tools", error.message))?;
            add_resident_tools(farm, resident_id, &source, &tools);
            Ok(Vec::new())
        }
        ResidentTaskStepWork::PlantCrop { crop_id } => {
            let ReservedWorkTarget::FieldPlot { plot_id } = step.reserved_work_target else {
                return Err(ResidentTaskBlock::new(
                    "target_mismatch",
                    "plant crop step is not assigned to a field plot",
                ));
            };
            let Ok(plot_index) = find_field_plot_index(farm, &plot_id) else {
                return Err(ResidentTaskBlock::new(
                    "target_missing",
                    "field plot no longer exists",
                ));
            };
            if farm.field_plots[plot_index].crop.is_some() {
                return Err(ResidentTaskBlock::new(
                    "target_unavailable",
                    "field plot is already planted",
                ));
            }
            let accepted_terms = concrete_chain::crop_terms(farm, task_id);
            let Some(crop) = accepted_terms
                .as_ref()
                .map(|terms| &terms.crop)
                .or_else(|| catalog.crop(&crop_id))
            else {
                return Err(ResidentTaskBlock::new("unknown_crop", "crop is unknown"));
            };
            remove_resident_items(farm, resident_id, &[ItemStack::new(&crop_id, 1)])
                .map_err(|error| ResidentTaskBlock::new("missing_carried_items", error.message))?;
            farm.field_plots[plot_index].crop = Some(crate::PlantedCrop {
                item_id: crop_id.clone(),
                planted_at_ms: completed_at_ms,
                ready_at_ms: completed_at_ms
                    + accepted_terms
                        .as_ref()
                        .map(|terms| terms.duration_ms)
                        .unwrap_or_else(|| {
                            scaled_duration_ms(crop.reference_seconds, catalog.balance.time_scale)
                        }),
            });
            Ok(vec![FarmEvent::CropPlanted { crop_id }])
        }
        ResidentTaskStepWork::HarvestCrop { crop_id, quantity } => {
            let ReservedWorkTarget::FieldPlot { plot_id } = step.reserved_work_target else {
                return Err(ResidentTaskBlock::new(
                    "target_mismatch",
                    "harvest step is not assigned to a field plot",
                ));
            };
            let Ok(plot_index) = find_field_plot_index(farm, &plot_id) else {
                return Err(ResidentTaskBlock::new(
                    "target_missing",
                    "field plot no longer exists",
                ));
            };
            farm.field_plots[plot_index].crop = None;
            add_resident_items(farm, resident_id, &[ItemStack::new(&crop_id, quantity)]);
            if quantity > 0 {
                let cargo = farm
                    .resident_harvest_cargo
                    .entry(resident_id.to_owned())
                    .or_default();
                if let Some(origin) = cargo
                    .iter_mut()
                    .find(|origin| origin.task_id == task_id && origin.crop_id == crop_id)
                {
                    origin.quantity += quantity;
                } else {
                    cargo.push(HarvestCargo {
                        task_id: task_id.to_owned(),
                        crop_id: crop_id.clone(),
                        quantity,
                    });
                }
            }
            if let Some(crop) = concrete_chain::crop_terms(farm, task_id)
                .map(|terms| terms.crop)
                .or_else(|| catalog.crop(&crop_id).cloned())
            {
                gain_xp(farm, catalog, crop.xp);
            }
            Ok(vec![FarmEvent::CropHarvested { crop_id, quantity }])
        }
        ResidentTaskStepWork::CollectMachineJob { job_id, recipe_id } => {
            let ReservedWorkTarget::Machine { machine_id } = step.reserved_work_target else {
                return Err(ResidentTaskBlock::new(
                    "target_mismatch",
                    "machine collection step is not assigned to a machine",
                ));
            };
            let Some(machine_index) = farm
                .machines
                .iter()
                .position(|machine| machine.id == machine_id)
            else {
                return Err(ResidentTaskBlock::new(
                    "target_missing",
                    "machine no longer exists",
                ));
            };
            let Some(job_index) = farm.machines[machine_index]
                .queue
                .iter()
                .position(|job| job.id == job_id)
            else {
                return Err(ResidentTaskBlock::new(
                    "job_missing",
                    "machine job no longer exists",
                ));
            };
            farm.machines[machine_index].queue.remove(job_index);
            let Some(recipe) = catalog.recipe(&recipe_id) else {
                return Err(ResidentTaskBlock::new(
                    "unknown_recipe",
                    "recipe is unknown",
                ));
            };
            add_resident_items(farm, resident_id, &recipe.outputs);
            gain_xp(farm, catalog, recipe.xp);
            Ok(vec![FarmEvent::MachineJobCollected {
                recipe_id: recipe.id.clone(),
            }])
        }
        ResidentTaskStepWork::StartOvenRecipe { job_id, recipe_id } => {
            let ReservedWorkTarget::Oven = step.reserved_work_target else {
                return Err(ResidentTaskBlock::new(
                    "target_mismatch",
                    "oven start step is not assigned to the Oven",
                ));
            };
            let Some(job_index) = farm.oven.queue.iter().position(|job| job.id == job_id) else {
                return Err(ResidentTaskBlock::new(
                    "job_missing",
                    "oven job no longer exists",
                ));
            };
            if farm.oven.queue[job_index].status != OvenJobStatus::PendingStart {
                return Err(ResidentTaskBlock::new(
                    "job_unavailable",
                    "oven job is not pending start",
                ));
            }
            let Some(recipe) = concrete_chain::recipe(farm, catalog, &job_id, &recipe_id) else {
                return Err(ResidentTaskBlock::new(
                    "unknown_recipe",
                    "recipe is unknown",
                ));
            };
            remove_resident_items(farm, resident_id, &recipe.inputs)
                .map_err(|error| ResidentTaskBlock::new("missing_carried_items", error.message))?;
            farm.oven.queue[job_index].status = OvenJobStatus::Producing;
            farm.oven.queue[job_index].started_at_ms = completed_at_ms;
            farm.oven.queue[job_index].ready_at_ms =
                completed_at_ms + concrete_chain::duration(farm, catalog, &job_id, &recipe);
            Ok(Vec::new())
        }
        ResidentTaskStepWork::CollectOvenJob { job_id, recipe_id } => {
            let ReservedWorkTarget::Oven = step.reserved_work_target else {
                return Err(ResidentTaskBlock::new(
                    "target_mismatch",
                    "oven collection step is not assigned to the Oven",
                ));
            };
            let Some(job_index) = farm.oven.queue.iter().position(|job| job.id == job_id) else {
                return Err(ResidentTaskBlock::new(
                    "job_missing",
                    "oven job no longer exists",
                ));
            };
            if farm.oven.queue[job_index].status != OvenJobStatus::Producing
                || farm.oven.queue[job_index].ready_at_ms > completed_at_ms
            {
                return Err(ResidentTaskBlock::new(
                    "job_unavailable",
                    "Oven output is not ready",
                ));
            }
            let Some(recipe) = concrete_chain::recipe(farm, catalog, &job_id, &recipe_id) else {
                return Err(ResidentTaskBlock::new(
                    "unknown_recipe",
                    "recipe is unknown",
                ));
            };
            farm.oven.queue.remove(job_index);
            add_resident_items(farm, resident_id, &recipe.outputs);
            gain_xp(farm, catalog, recipe.xp);
            Ok(vec![FarmEvent::MachineJobCollected {
                recipe_id: recipe.id.clone(),
            }])
        }
        ResidentTaskStepWork::FeedAnimal => {
            let ReservedWorkTarget::Animal {
                shelter_id,
                animal_slot,
            } = step.reserved_work_target
            else {
                return Err(ResidentTaskBlock::new(
                    "target_mismatch",
                    "feed step is not assigned to an animal",
                ));
            };
            let Ok(shelter_index) = find_shelter_index(farm, &shelter_id) else {
                return Err(ResidentTaskBlock::new(
                    "target_missing",
                    "animal shelter no longer exists",
                ));
            };
            let Some(def) = catalog.shelter(&farm.shelters[shelter_index].kind) else {
                return Err(ResidentTaskBlock::new(
                    "unknown_shelter",
                    "animal shelter definition is unknown",
                ));
            };
            if remove_resident_items(farm, resident_id, &[ItemStack::new(&def.feed_item_id, 1)])
                .is_err()
            {
                return Err(ResidentTaskBlock::new(
                    "missing_carried_items",
                    format!("not enough carried {}", def.feed_item_id),
                ));
            }
            let Some(animal) = farm.shelters[shelter_index]
                .animals
                .iter_mut()
                .find(|animal| animal.id == animal_slot)
            else {
                return Err(ResidentTaskBlock::new(
                    "target_missing",
                    "animal slot no longer exists",
                ));
            };
            if !matches!(animal.state, AnimalState::Idle) {
                return Err(ResidentTaskBlock::new(
                    "target_unavailable",
                    "animal is not idle",
                ));
            }
            animal.state = AnimalState::Producing {
                fed_at_ms: completed_at_ms,
                ready_at_ms: completed_at_ms
                    + scaled_duration_ms(def.reference_seconds, catalog.balance.time_scale),
            };
            Ok(vec![FarmEvent::AnimalFed { shelter_id }])
        }
        ResidentTaskStepWork::CollectAnimalProduct { item_id, quantity } => {
            let ReservedWorkTarget::Animal {
                shelter_id,
                animal_slot,
            } = step.reserved_work_target
            else {
                return Err(ResidentTaskBlock::new(
                    "target_mismatch",
                    "animal collection step is not assigned to an animal",
                ));
            };
            let Ok(shelter_index) = find_shelter_index(farm, &shelter_id) else {
                return Err(ResidentTaskBlock::new(
                    "target_missing",
                    "animal shelter no longer exists",
                ));
            };
            let Some(animal) = farm.shelters[shelter_index]
                .animals
                .iter_mut()
                .find(|animal| animal.id == animal_slot)
            else {
                return Err(ResidentTaskBlock::new(
                    "target_missing",
                    "animal slot no longer exists",
                ));
            };
            if !matches!(animal.state, AnimalState::Ready) {
                return Err(ResidentTaskBlock::new(
                    "target_unavailable",
                    "animal product is not ready",
                ));
            }
            animal.state = AnimalState::Idle;
            add_resident_items(farm, resident_id, &[ItemStack::new(&item_id, quantity)]);
            if let Some(def) = catalog.shelter(&farm.shelters[shelter_index].kind) {
                gain_xp(farm, catalog, def.xp);
            }
            Ok(vec![FarmEvent::AnimalProductCollected { item_id }])
        }
        ResidentTaskStepWork::DepositInventory { item_id, quantity } => {
            add_inventory(farm, &item_id, quantity);
            Ok(Vec::new())
        }
        ResidentTaskStepWork::DepositItems { destination, items } => {
            if stopped && !has_storage_room(farm, catalog, &items, (0, 0)) {
                return Err(ResidentTaskBlock::new(
                    "storage_full",
                    "storage capacity is full for physical deposit",
                ));
            }
            let harvested = remove_resident_items(farm, resident_id, &items)
                .map_err(|error| ResidentTaskBlock::new("missing_carried_items", error.message))?;
            for item in items {
                add_inventory(farm, &item.item_id, item.quantity);
            }
            if destination == StorageSourceRef::Silo {
                for origin in harvested {
                    farm.resident_last_harvest_deposit.insert(
                        resident_id.to_owned(),
                        HarvestDepositReceipt {
                            task_id: origin.task_id,
                            crop_id: origin.crop_id,
                            completed_at_ms,
                        },
                    );
                }
            }
            Ok(Vec::new())
        }
        ResidentTaskStepWork::DepositShopStock { items } => {
            let ReservedWorkTarget::FarmShop { shop_id } = step.reserved_work_target else {
                return Err(ResidentTaskBlock::new(
                    "target_mismatch",
                    "shop stock deposit step is not assigned to the Farm Shop",
                ));
            };
            remove_resident_items(farm, resident_id, &items)
                .map_err(|error| ResidentTaskBlock::new("missing_carried_items", error.message))?;
            let Some(shop) = farm.farm_shop.as_mut().filter(|shop| shop.id == shop_id) else {
                return Err(ResidentTaskBlock::new(
                    "target_missing",
                    "farm shop no longer exists",
                ));
            };
            add_farm_shop_stock(shop, &items);
            for item in &items {
                if let Ok(base_price) =
                    ensure_farm_shop_item_is_sellable(farm, catalog, &item.item_id)
                {
                    ensure_farm_shop_price(farm, &item.item_id, base_price);
                }
            }
            Ok(items
                .iter()
                .map(|item| FarmEvent::FarmShopStocked {
                    item_id: item.item_id.clone(),
                    quantity: item.quantity,
                })
                .collect())
        }
        ResidentTaskStepWork::ReturnTools { source, tools } => {
            let tools = if tools.is_empty() {
                farm.resident_inventories
                    .get(resident_id)
                    .map(|inventory| {
                        inventory
                            .tools
                            .iter()
                            .map(|(tool_kind, quantity)| ToolStack::new(*tool_kind, *quantity))
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default()
            } else {
                tools
            };
            remove_resident_tools(farm, resident_id, &tools)
                .map_err(|error| ResidentTaskBlock::new("missing_carried_tools", error.message))?;
            add_tool_source_tools(farm, &source, &tools);
            Ok(Vec::new())
        }
        // The phase advances on its own; the wait's end only hands back to the Resident.
        ResidentTaskStepWork::AutonomousWait { .. } => Ok(Vec::new()),
    }
}

fn add_resident_items(farm: &mut FarmState, resident_id: &str, stacks: &[ItemStack]) {
    let inventory = farm
        .resident_inventories
        .entry(resident_id.to_owned())
        .or_insert_with(crate::default_resident_inventory);
    for stack in stacks {
        *inventory.items.entry(stack.item_id.clone()).or_insert(0) += stack.quantity;
    }
}

fn remove_resident_items(
    farm: &mut FarmState,
    resident_id: &str,
    stacks: &[ItemStack],
) -> Result<Vec<HarvestCargo>, CommandError> {
    let inventory = farm
        .resident_inventories
        .entry(resident_id.to_owned())
        .or_insert_with(crate::default_resident_inventory);
    for stack in stacks {
        if inventory.items.get(&stack.item_id).copied().unwrap_or(0) < stack.quantity {
            return Err(CommandError::new(format!(
                "not enough carried {}",
                stack.item_id
            )));
        }
    }
    for stack in stacks {
        let entry = inventory.items.entry(stack.item_id.clone()).or_insert(0);
        *entry -= stack.quantity;
        if *entry == 0 {
            inventory.items.remove(&stack.item_id);
        }
    }
    // Successful physical withdrawals consume harvest-origin units first. Other
    // work discards this attribution; only an actual Silo deposit uses it as a receipt.
    let mut removed = Vec::new();
    if let Some(cargo) = farm.resident_harvest_cargo.get_mut(resident_id) {
        for stack in stacks {
            let mut remaining = stack.quantity;
            for origin in cargo
                .iter_mut()
                .filter(|origin| origin.crop_id == stack.item_id)
            {
                let quantity = remaining.min(origin.quantity);
                if quantity > 0 {
                    removed.push(HarvestCargo {
                        quantity,
                        ..origin.clone()
                    });
                    origin.quantity -= quantity;
                    remaining -= quantity;
                }
                if remaining == 0 {
                    break;
                }
            }
        }
        cargo.retain(|origin| origin.quantity > 0);
        if cargo.is_empty() {
            farm.resident_harvest_cargo.remove(resident_id);
        }
    }
    Ok(removed)
}

fn add_resident_tools(
    farm: &mut FarmState,
    resident_id: &str,
    source: &ToolSourceRef,
    stacks: &[ToolStack],
) {
    let inventory = farm
        .resident_inventories
        .entry(resident_id.to_owned())
        .or_insert_with(crate::default_resident_inventory);
    for stack in stacks {
        *inventory.tools.entry(stack.tool_kind).or_insert(0) += stack.quantity;
        inventory
            .tool_sources
            .insert(stack.tool_kind, source.clone());
    }
}

fn remove_resident_tools(
    farm: &mut FarmState,
    resident_id: &str,
    stacks: &[ToolStack],
) -> Result<(), CommandError> {
    let inventory = farm
        .resident_inventories
        .entry(resident_id.to_owned())
        .or_insert_with(crate::default_resident_inventory);
    remove_projected_tools(&mut inventory.tools, stacks)?;
    for stack in stacks {
        if inventory.tools.get(&stack.tool_kind).copied().unwrap_or(0) == 0 {
            inventory.tool_sources.remove(&stack.tool_kind);
        }
    }
    Ok(())
}

fn remove_tool_source_tools(
    farm: &mut FarmState,
    source: &ToolSourceRef,
    stacks: &[ToolStack],
) -> Result<(), CommandError> {
    let stock = tool_source_stock_mut(farm, source)?;
    remove_projected_tools(stock, stacks)
}

fn add_tool_source_tools(farm: &mut FarmState, source: &ToolSourceRef, stacks: &[ToolStack]) {
    if let Ok(stock) = tool_source_stock_mut(farm, source) {
        add_projected_tools(stock, stacks);
    }
}

fn tool_source_stock_mut<'a>(
    farm: &'a mut FarmState,
    source: &ToolSourceRef,
) -> Result<&'a mut BTreeMap<ToolKind, u32>, CommandError> {
    match source {
        ToolSourceRef::Farmhouse => Ok(&mut farm.farmhouse_tool_stock),
        ToolSourceRef::ToolShed { id } => farm
            .tool_shed
            .as_mut()
            .filter(|tool_shed| tool_shed.id == *id)
            .map(|tool_shed| &mut tool_shed.tool_stock)
            .ok_or_else(|| CommandError::new("tool shed not found")),
    }
}

fn step_inventory_outputs(
    farm: &FarmState,
    catalog: &CatalogDocument,
    work: &ResidentTaskStepWork,
) -> Vec<ItemStack> {
    match work {
        ResidentTaskStepWork::CollectOvenJob { job_id, recipe_id } => {
            concrete_chain::recipe(farm, catalog, job_id, recipe_id)
                .map(|recipe| recipe.outputs)
                .unwrap_or_default()
        }
        ResidentTaskStepWork::HarvestCrop { crop_id, quantity } => {
            vec![ItemStack::new(crop_id, *quantity)]
        }
        ResidentTaskStepWork::CollectMachineJob { recipe_id, .. } => catalog
            .recipe(recipe_id)
            .map(|recipe| recipe.outputs.clone())
            .unwrap_or_default(),
        ResidentTaskStepWork::CollectAnimalProduct { item_id, quantity } => {
            vec![ItemStack::new(item_id, *quantity)]
        }
        ResidentTaskStepWork::PickupShopStock { items } => items.clone(),
        ResidentTaskStepWork::PlantCrop { .. }
        | ResidentTaskStepWork::PickupItems { .. }
        | ResidentTaskStepWork::PickupTools { .. }
        | ResidentTaskStepWork::FeedAnimal
        | ResidentTaskStepWork::StartOvenRecipe { .. }
        | ResidentTaskStepWork::DepositInventory { .. }
        | ResidentTaskStepWork::DepositItems { .. }
        | ResidentTaskStepWork::DepositShopStock { .. }
        | ResidentTaskStepWork::ReturnTools { .. }
        | ResidentTaskStepWork::AutonomousWait { .. } => Vec::new(),
    }
}

// Every exclusive-target check reads the Steps' declared requirements.
fn work_target_is_claimed(farm: &FarmState, matches: impl Fn(&ReservedWorkTarget) -> bool) -> bool {
    crate::claimed_work_targets(farm).into_iter().any(matches)
}

fn field_plot_is_reserved(farm: &FarmState, plot_id: &str) -> bool {
    work_target_is_claimed(
        farm,
        |target| matches!(target, ReservedWorkTarget::FieldPlot { plot_id: claimed } if claimed == plot_id),
    )
}

fn machine_is_reserved(farm: &FarmState, machine_id: &str) -> bool {
    work_target_is_claimed(
        farm,
        |target| matches!(target, ReservedWorkTarget::Machine { machine_id: claimed } if claimed == machine_id),
    )
}

fn oven_is_reserved(farm: &FarmState) -> bool {
    work_target_is_claimed(farm, |target| matches!(target, ReservedWorkTarget::Oven))
}

fn shelter_is_reserved(farm: &FarmState, shelter_id: &str) -> bool {
    work_target_is_claimed(
        farm,
        |target| matches!(target, ReservedWorkTarget::Animal { shelter_id: claimed, .. } if claimed == shelter_id),
    )
}

fn animal_slot_is_reserved(farm: &FarmState, shelter_id: &str, animal_slot: &str) -> bool {
    work_target_is_claimed(farm, |target| {
        matches!(
            target,
            ReservedWorkTarget::Animal { shelter_id: claimed_shelter, animal_slot: claimed_slot }
                if claimed_shelter == shelter_id && claimed_slot == animal_slot
        )
    })
}

fn farm_shop_is_reserved(farm: &FarmState, shop_id: &str) -> bool {
    work_target_is_claimed(
        farm,
        |target| matches!(target, ReservedWorkTarget::FarmShop { shop_id: claimed } if claimed == shop_id),
    )
}

fn has_storage_room_after_reservations(
    farm: &FarmState,
    catalog: &CatalogDocument,
    stacks: &[ItemStack],
) -> bool {
    has_storage_room(farm, catalog, stacks, reserved_storage(farm, catalog))
}

fn has_storage_room(
    farm: &FarmState,
    catalog: &CatalogDocument,
    stacks: &[ItemStack],
    (reserved_crop, reserved_barn): (u32, u32),
) -> bool {
    let crop_add = stacks
        .iter()
        .filter(|stack| {
            catalog
                .item_kind(&stack.item_id)
                .is_some_and(|kind| *kind == ItemKind::Crop)
        })
        .map(|stack| u64::from(stack.quantity))
        .sum::<u64>();
    let barn_add = stacks
        .iter()
        .filter(|stack| {
            !catalog
                .item_kind(&stack.item_id)
                .is_some_and(|kind| *kind == ItemKind::Crop)
        })
        .map(|stack| u64::from(stack.quantity))
        .sum::<u64>();
    u64::from(crop_storage_used(farm, catalog)) + u64::from(reserved_crop) + crop_add
        <= u64::from(farm.silo_capacity)
        && u64::from(barn_storage_used(farm, catalog)) + u64::from(reserved_barn) + barn_add
            <= u64::from(farm.barn_capacity)
}

fn reserved_storage(farm: &FarmState, catalog: &CatalogDocument) -> (u32, u32) {
    let mut reserved_crop = 0;
    let mut reserved_barn = 0;
    for queue in farm.resident_task_queues.values() {
        for task_index in 0..queue.len() {
            for step_index in 0..queue[task_index].steps.len() {
                let step = &queue[task_index].steps[step_index];
                let outputs = match &step.work {
                    ResidentTaskStepWork::DepositInventory { item_id, quantity } => {
                        vec![ItemStack::new(item_id, *quantity)]
                    }
                    ResidentTaskStepWork::DepositItems { items, .. } => items.clone(),
                    _ => {
                        let outputs = step_inventory_outputs(farm, catalog, &step.work);
                        if outputs.is_empty()
                            || step_outputs_have_following_deposits(
                                catalog, queue, task_index, step_index, &outputs,
                            )
                        {
                            Vec::new()
                        } else {
                            outputs
                        }
                    }
                };
                reserve_storage_outputs(catalog, &outputs, &mut reserved_crop, &mut reserved_barn);
            }
        }
    }
    (reserved_crop, reserved_barn)
}

fn step_outputs_have_following_deposits(
    _catalog: &CatalogDocument,
    queue: &[ResidentTask],
    task_index: usize,
    step_index: usize,
    outputs: &[ItemStack],
) -> bool {
    outputs.iter().all(|output| {
        queue_has_following_deposit(
            queue,
            task_index,
            step_index,
            &output.item_id,
            output.quantity,
        )
    })
}

fn queue_has_following_deposit(
    queue: &[ResidentTask],
    task_index: usize,
    step_index: usize,
    item_id: &str,
    quantity: u32,
) -> bool {
    for (current_task_index, task) in queue.iter().enumerate().skip(task_index) {
        let first_step_index = if current_task_index == task_index {
            step_index + 1
        } else {
            0
        };
        for step in task.steps.iter().skip(first_step_index) {
            match &step.work {
                ResidentTaskStepWork::DepositInventory {
                    item_id: deposit_item_id,
                    quantity: deposit_quantity,
                } => {
                    if deposit_item_id == item_id && *deposit_quantity == quantity {
                        return true;
                    }
                }
                ResidentTaskStepWork::DepositItems { items, .. } => {
                    if items
                        .iter()
                        .any(|item| item.item_id == item_id && item.quantity == quantity)
                    {
                        return true;
                    }
                }
                _ => return false,
            }
        }
    }
    false
}

fn reserve_storage_outputs(
    catalog: &CatalogDocument,
    outputs: &[ItemStack],
    reserved_crop: &mut u32,
    reserved_barn: &mut u32,
) {
    for output in outputs {
        if catalog
            .item_kind(&output.item_id)
            .is_some_and(|kind| *kind == ItemKind::Crop)
        {
            *reserved_crop += output.quantity;
        } else {
            *reserved_barn += output.quantity;
        }
    }
}

fn grant_unclaimed_crop_starter_stock(farm: &mut FarmState, catalog: &CatalogDocument) {
    for crop in &catalog.crops {
        if crop.unlock_level > farm.level
            || farm
                .claimed_crop_unlocks
                .iter()
                .any(|claimed| claimed == &crop.item_id)
        {
            continue;
        }

        let starter_stock = ItemStack::new(&crop.item_id, CROP_STARTER_STOCK);
        if !has_storage_room_after_reservations(farm, catalog, std::slice::from_ref(&starter_stock))
        {
            continue;
        }

        add_inventory(farm, &starter_stock.item_id, starter_stock.quantity);
        farm.claimed_crop_unlocks.push(crop.item_id.clone());
    }
}

fn buy_field_plot(farm: &mut FarmState, tile: Tile) -> Result<Vec<FarmEvent>, CommandError> {
    ensure_tile_can_hold_structure(
        farm,
        &tile,
        StructureFootprint {
            width: 1,
            height: 1,
        },
        None,
    )?;
    spend_coins(farm, FIELD_PLOT_COST)?;
    let mut plot_id = next_id(farm, "plot");
    while farm.field_plots.iter().any(|plot| plot.id == plot_id) {
        plot_id = next_id(farm, "plot");
    }
    farm.field_plots.push(FieldPlot {
        id: plot_id.clone(),
        tile,
        crop: None,
    });
    Ok(vec![FarmEvent::FieldPlotBuilt { plot_id }])
}

fn buy_structure(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    structure_kind: StructureKind,
    tile: Tile,
) -> Result<Vec<FarmEvent>, CommandError> {
    match &structure_kind {
        StructureKind::Silo | StructureKind::Barn => {
            return Err(CommandError::new("structure already built"));
        }
        StructureKind::FeedMill => {
            let def = catalog.machine(&MachineKind::FeedMill).unwrap();
            buy_machine(
                farm,
                def.build_cost,
                def.unlock_level,
                MachineKind::FeedMill,
                tile,
            )?;
        }
        StructureKind::ChickenCoop => {
            let def = catalog.shelter(&ShelterKind::ChickenCoop).unwrap();
            buy_shelter(farm, def, tile)?;
        }
        StructureKind::CowPasture => {
            let def = catalog.shelter(&ShelterKind::CowPasture).unwrap();
            buy_shelter(farm, def, tile)?;
        }
        StructureKind::DeliveryBoard => {
            require_level(farm, 4)?;
            if farm.delivery_board_built {
                return Err(CommandError::new("structure already built"));
            }
            ensure_tile_can_hold_structure(
                farm,
                &tile,
                structure_footprint(&StructureKind::DeliveryBoard),
                None,
            )?;
            spend_coins(farm, 20)?;
            farm.delivery_board_built = true;
            farm.delivery_board_tile = tile;
            ensure_delivery_orders(farm, catalog);
        }
        StructureKind::ToolShed => {
            require_level(farm, TOOL_SHED_UNLOCK_LEVEL)?;
            if farm.tool_shed.is_some() {
                return Err(CommandError::new("structure already built"));
            }
            ensure_tile_can_hold_structure(
                farm,
                &tile,
                structure_footprint(&StructureKind::ToolShed),
                None,
            )?;
            spend_coins(farm, TOOL_SHED_COST)?;
            let id = next_id(farm, "tool-shed");
            farm.tool_shed = Some(ToolShedState {
                id,
                tile,
                tool_stock: default_tool_stock(),
            });
        }
        StructureKind::FarmShop => {
            require_level(farm, FARM_SHOP_UNLOCK_LEVEL)?;
            if farm.farm_shop.is_some() {
                return Err(CommandError::new("structure already built"));
            }
            let footprint = structure_footprint(&StructureKind::FarmShop);
            ensure_tile_can_hold_structure(farm, &tile, footprint, None)?;
            ensure_farm_shop_is_roadside(&tile, footprint)?;
            spend_coins(farm, FARM_SHOP_COST)?;
            let id = next_id(farm, "farm-shop");
            farm.farm_shop = Some(FarmShopState {
                id,
                tile,
                stock: Vec::new(),
                stock_capacity: FARM_SHOP_STOCK_CAPACITY,
                prices: BTreeMap::new(),
                next_customer_visit_at_ms: farm.last_update_ms + farm_shop_visit_interval_ms(0),
                visit_count: 0,
                current_sale: None,
                current_rejection: None,
            });
        }
    }
    Ok(vec![FarmEvent::StructureBuilt { structure_kind }])
}

fn upgrade_storage(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    storage_kind: StorageKind,
) -> Result<Vec<FarmEvent>, CommandError> {
    let current_tier = match storage_kind {
        StorageKind::Silo => farm.silo_upgrade_tier,
        StorageKind::Barn => farm.barn_upgrade_tier,
    };
    let next_tier = current_tier + 1;
    let upgrade = catalog
        .storage_upgrade(storage_kind, next_tier)
        .ok_or_else(|| CommandError::new("storage fully upgraded"))?;

    require_level(farm, upgrade.unlock_level)?;
    spend_coins(farm, upgrade.cost_coins)?;

    let capacity = match storage_kind {
        StorageKind::Silo => {
            farm.silo_upgrade_tier = upgrade.tier;
            farm.silo_capacity = farm.silo_capacity.max(upgrade.capacity);
            farm.silo_capacity
        }
        StorageKind::Barn => {
            farm.barn_upgrade_tier = upgrade.tier;
            farm.barn_capacity = farm.barn_capacity.max(upgrade.capacity);
            farm.barn_capacity
        }
    };

    Ok(vec![FarmEvent::StorageUpgraded {
        storage_kind,
        tier: upgrade.tier,
        capacity,
    }])
}

fn buy_farmhouse_upgrade(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    upgrade_kind: FarmhouseUpgradeKind,
) -> Result<Vec<FarmEvent>, CommandError> {
    let upgrade = catalog
        .farmhouse_upgrade(upgrade_kind)
        .ok_or_else(|| CommandError::new("unknown farmhouse upgrade"))?;
    require_level(farm, upgrade.unlock_level)?;
    if farm.owned_farmhouse_upgrades.contains(&upgrade_kind) {
        return Err(CommandError::new("farmhouse upgrade already owned"));
    }
    spend_coins(farm, upgrade.cost_coins)?;
    farm.owned_farmhouse_upgrades.push(upgrade_kind);
    Ok(vec![FarmEvent::FarmhouseUpgradeBought { upgrade_kind }])
}

fn move_structure(
    farm: &mut FarmState,
    target: StructureTarget,
    tile: Tile,
) -> Result<Vec<FarmEvent>, CommandError> {
    ensure_structure_target_can_move(farm, &target)?;
    let structure_kind = match &target {
        StructureTarget::Silo => StructureKind::Silo,
        StructureTarget::Barn => StructureKind::Barn,
        StructureTarget::Machine { id } => {
            let machine = farm
                .machines
                .iter()
                .find(|machine| machine.id == *id)
                .ok_or_else(|| CommandError::new("machine not found"))?;
            machine_structure_kind(&machine.kind)
        }
        StructureTarget::Shelter { id } => {
            let shelter = farm
                .shelters
                .iter()
                .find(|shelter| shelter.id == *id)
                .ok_or_else(|| CommandError::new("animal shelter not found"))?;
            shelter_structure_kind(&shelter.kind)
        }
        StructureTarget::DeliveryBoard => {
            if !farm.delivery_board_built {
                return Err(CommandError::new("delivery board not found"));
            }
            StructureKind::DeliveryBoard
        }
        StructureTarget::ToolShed { id } => {
            farm.tool_shed
                .as_ref()
                .filter(|tool_shed| tool_shed.id == *id)
                .ok_or_else(|| CommandError::new("tool shed not found"))?;
            StructureKind::ToolShed
        }
        StructureTarget::FarmShop { id } => {
            farm.farm_shop
                .as_ref()
                .filter(|shop| shop.id == *id)
                .ok_or_else(|| CommandError::new("farm shop not found"))?;
            StructureKind::FarmShop
        }
    };

    if structure_kind == StructureKind::FarmShop {
        ensure_farm_shop_is_roadside(&tile, structure_footprint(&structure_kind))?;
    }
    ensure_tile_can_hold_structure(
        farm,
        &tile,
        structure_footprint(&structure_kind),
        Some(&target),
    )?;

    match &target {
        StructureTarget::Silo => {
            farm.silo_tile = tile.clone();
        }
        StructureTarget::Barn => {
            farm.barn_tile = tile.clone();
        }
        StructureTarget::Machine { id } => {
            let machine = farm
                .machines
                .iter_mut()
                .find(|machine| machine.id == *id)
                .unwrap();
            machine.tile = tile.clone();
        }
        StructureTarget::Shelter { id } => {
            let shelter = farm
                .shelters
                .iter_mut()
                .find(|shelter| shelter.id == *id)
                .unwrap();
            shelter.tile = tile.clone();
        }
        StructureTarget::DeliveryBoard => {
            farm.delivery_board_tile = tile.clone();
        }
        StructureTarget::ToolShed { id } => {
            let tool_shed = farm
                .tool_shed
                .as_mut()
                .filter(|tool_shed| tool_shed.id == *id)
                .unwrap();
            tool_shed.tile = tile.clone();
        }
        StructureTarget::FarmShop { id } => {
            let shop = farm
                .farm_shop
                .as_mut()
                .filter(|shop| shop.id == *id)
                .unwrap();
            shop.tile = tile.clone();
        }
    }

    Ok(vec![FarmEvent::StructureMoved { target, tile }])
}

fn ensure_structure_target_can_move(
    farm: &FarmState,
    target: &StructureTarget,
) -> Result<(), CommandError> {
    match target {
        StructureTarget::Machine { id } if machine_is_reserved(farm, id) => {
            Err(CommandError::new("machine is reserved"))
        }
        StructureTarget::Shelter { id } if shelter_is_reserved(farm, id) => {
            Err(CommandError::new("animal shelter is reserved"))
        }
        StructureTarget::FarmShop { id } if farm_shop_is_reserved(farm, id) => {
            Err(CommandError::new("farm shop is reserved"))
        }
        _ => Ok(()),
    }
}

fn queue_recipe(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
    machine_id: &str,
    recipe_id: &str,
) -> Result<Vec<FarmEvent>, CommandError> {
    let recipe = catalog
        .recipe(recipe_id)
        .ok_or_else(|| CommandError::new("unknown recipe"))?;
    require_level(farm, recipe.unlock_level)?;
    let machine_index = farm
        .machines
        .iter()
        .position(|machine| machine.id == machine_id)
        .ok_or_else(|| CommandError::new("machine not found"))?;
    let RecipeTarget::Machine { machine_kind } = &recipe.target else {
        return Err(CommandError::new("recipe does not belong to this machine"));
    };
    if &farm.machines[machine_index].kind != machine_kind {
        return Err(CommandError::new("recipe does not belong to this machine"));
    }
    let machine_def = catalog.machine(machine_kind).unwrap();
    if farm.machines[machine_index].queue.len() >= machine_def.queue_limit {
        return Err(CommandError::new("machine queue is full"));
    }
    for input in &recipe.inputs {
        protect_concrete_stock(farm, &input.item_id, input.quantity)?;
    }
    remove_inventory(farm, &recipe.inputs)?;
    let start_at = farm.machines[machine_index]
        .queue
        .last()
        .map(|job| job.ready_at_ms)
        .unwrap_or(now_ms)
        .max(now_ms);
    let job = MachineJob {
        id: next_id(farm, "job"),
        recipe_id: recipe_id.to_owned(),
        started_at_ms: start_at,
        ready_at_ms: start_at
            + scaled_duration_ms(recipe.reference_seconds, catalog.balance.time_scale),
    };
    farm.machines[machine_index].queue.push(job);
    Ok(vec![FarmEvent::RecipeQueued {
        recipe_id: recipe_id.to_owned(),
    }])
}

fn queue_oven_recipe(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
    recipe_id: &str,
) -> Result<Vec<FarmEvent>, CommandError> {
    let recipe = catalog
        .recipe(recipe_id)
        .ok_or_else(|| CommandError::new("unknown recipe"))?;
    require_level(farm, recipe.unlock_level)?;
    if !matches!(recipe.target, RecipeTarget::Oven) {
        return Err(CommandError::new("recipe does not belong to the oven"));
    }
    if !farm
        .owned_farmhouse_upgrades
        .contains(&FarmhouseUpgradeKind::Oven)
    {
        return Err(CommandError::new("oven is not owned"));
    }
    let oven_def = catalog
        .farmhouse_upgrade(FarmhouseUpgradeKind::Oven)
        .ok_or_else(|| CommandError::new("unknown farmhouse upgrade"))?;
    if farm.oven.queue.len() >= oven_def.queue_limit {
        return Err(CommandError::new("oven queue is full"));
    }
    let mut planned = plan_resident_work(
        farm,
        catalog,
        now_ms,
        ResidentTaskKind::ProductionWork,
        vec![resident_task_step(
            ReservedWorkTarget::Oven,
            ResidentTaskStepWork::StartOvenRecipe {
                job_id: String::new(),
                recipe_id: recipe.id.clone(),
            },
        )],
    )?;
    let job = OvenJob {
        id: next_id(farm, "job"),
        recipe_id: recipe_id.to_owned(),
        status: OvenJobStatus::PendingStart,
        started_at_ms: 0,
        ready_at_ms: 0,
    };
    let job_id = job.id.clone();
    if let Some(step) = planned
        .steps
        .iter_mut()
        .find(|step| matches!(step.work, ResidentTaskStepWork::StartOvenRecipe { .. }))
    {
        step.work = ResidentTaskStepWork::StartOvenRecipe {
            job_id,
            recipe_id: recipe.id.clone(),
        };
    }
    farm.oven.queue.push(job);
    push_planned_resident_work(farm, planned);
    Ok(vec![FarmEvent::RecipeQueued {
        recipe_id: recipe_id.to_owned(),
    }])
}

fn collect_machine_job(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
    machine_id: &str,
) -> Result<Vec<FarmEvent>, CommandError> {
    let machine_index = farm
        .machines
        .iter()
        .position(|machine| machine.id == machine_id)
        .ok_or_else(|| CommandError::new("machine not found"))?;
    let job = farm.machines[machine_index]
        .queue
        .first()
        .cloned()
        .ok_or_else(|| CommandError::new("machine queue is empty"))?;
    if job.ready_at_ms > now_ms {
        return Err(CommandError::new("machine job is not ready"));
    }
    if machine_is_reserved(farm, machine_id) {
        return Err(CommandError::new("machine is reserved"));
    }
    let recipe = catalog.recipe(&job.recipe_id).unwrap();
    if !has_storage_room_after_reservations(farm, catalog, &recipe.outputs) {
        return Err(CommandError::new("storage is full"));
    }
    let planned = plan_resident_work(
        farm,
        catalog,
        now_ms,
        ResidentTaskKind::ProductionWork,
        vec![resident_task_step(
            ReservedWorkTarget::Machine {
                machine_id: machine_id.to_owned(),
            },
            ResidentTaskStepWork::CollectMachineJob {
                job_id: job.id,
                recipe_id: recipe.id.clone(),
            },
        )],
    )?;
    push_planned_resident_work(farm, planned);
    Ok(Vec::new())
}

fn collect_oven_job(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
) -> Result<Vec<FarmEvent>, CommandError> {
    let job = farm
        .oven
        .queue
        .first()
        .cloned()
        .ok_or_else(|| CommandError::new("oven queue is empty"))?;
    if job.status == OvenJobStatus::PendingStart {
        return Err(CommandError::new("oven job has not started"));
    }
    if job.ready_at_ms > now_ms {
        return Err(CommandError::new("oven job is not ready"));
    }
    if oven_is_reserved(farm) {
        return Err(CommandError::new("oven is reserved"));
    }
    let recipe = catalog.recipe(&job.recipe_id).unwrap();
    if !has_storage_room_after_reservations(farm, catalog, &recipe.outputs) {
        return Err(CommandError::new("storage is full"));
    }
    let planned = plan_resident_work(
        farm,
        catalog,
        now_ms,
        ResidentTaskKind::ProductionWork,
        vec![resident_task_step(
            ReservedWorkTarget::Oven,
            ResidentTaskStepWork::CollectOvenJob {
                job_id: job.id,
                recipe_id: recipe.id.clone(),
            },
        )],
    )?;
    push_planned_resident_work(farm, planned);
    Ok(Vec::new())
}

fn feed_animal(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
    shelter_id: &str,
    animal_slot: &str,
) -> Result<Vec<FarmEvent>, CommandError> {
    let shelter_index = find_shelter_index(farm, shelter_id)?;
    let animal = farm.shelters[shelter_index]
        .animals
        .iter()
        .find(|animal| animal.id == animal_slot)
        .ok_or_else(|| CommandError::new("animal not found"))?;
    if !matches!(animal.state, AnimalState::Idle) {
        return Err(CommandError::new("animal is not hungry"));
    }
    if animal_slot_is_reserved(farm, shelter_id, animal_slot) {
        return Err(CommandError::new("animal is reserved"));
    }
    let planned = plan_resident_work(
        farm,
        catalog,
        now_ms,
        ResidentTaskKind::ProductionWork,
        vec![resident_task_step(
            ReservedWorkTarget::Animal {
                shelter_id: shelter_id.to_owned(),
                animal_slot: animal_slot.to_owned(),
            },
            ResidentTaskStepWork::FeedAnimal,
        )],
    )?;
    push_planned_resident_work(farm, planned);
    Ok(Vec::new())
}

fn collect_animal_product(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
    shelter_id: &str,
    animal_slot: &str,
) -> Result<Vec<FarmEvent>, CommandError> {
    let shelter_index = find_shelter_index(farm, shelter_id)?;
    let def = catalog.shelter(&farm.shelters[shelter_index].kind).unwrap();
    let output = ItemStack::new(&def.product_item_id, 1);
    let animal = farm.shelters[shelter_index]
        .animals
        .iter()
        .find(|animal| animal.id == animal_slot)
        .ok_or_else(|| CommandError::new("animal not found"))?;
    if !matches!(animal.state, AnimalState::Ready) {
        return Err(CommandError::new("animal product is not ready"));
    }
    if animal_slot_is_reserved(farm, shelter_id, animal_slot) {
        return Err(CommandError::new("animal is reserved"));
    }
    if !has_storage_room_after_reservations(farm, catalog, std::slice::from_ref(&output)) {
        return Err(CommandError::new("storage is full"));
    }
    let planned = plan_resident_work(
        farm,
        catalog,
        now_ms,
        ResidentTaskKind::ProductionWork,
        vec![resident_task_step(
            ReservedWorkTarget::Animal {
                shelter_id: shelter_id.to_owned(),
                animal_slot: animal_slot.to_owned(),
            },
            ResidentTaskStepWork::CollectAnimalProduct {
                item_id: output.item_id,
                quantity: output.quantity,
            },
        )],
    )?;
    push_planned_resident_work(farm, planned);
    Ok(Vec::new())
}

fn fulfill_delivery_order(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    order_id: &str,
) -> Result<Vec<FarmEvent>, CommandError> {
    let index = farm
        .delivery_orders
        .iter()
        .position(|order| order.id == order_id)
        .ok_or_else(|| CommandError::new("delivery order not found"))?;
    let order = farm.delivery_orders[index].clone();
    for requirement in &order.requirements {
        protect_concrete_stock(farm, &requirement.item_id, requirement.quantity)?;
    }
    remove_inventory(farm, &order.requirements)?;
    farm.delivery_orders.remove(index);
    farm.coins += order.reward_coins;
    gain_xp(farm, catalog, order.reward_xp);
    ensure_delivery_orders(farm, catalog);
    Ok(vec![FarmEvent::DeliveryOrderFulfilled {
        order_id: order.id,
    }])
}

fn discard_delivery_order(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    order_id: &str,
) -> Result<Vec<FarmEvent>, CommandError> {
    let index = farm
        .delivery_orders
        .iter()
        .position(|order| order.id == order_id)
        .ok_or_else(|| CommandError::new("delivery order not found"))?;
    farm.delivery_orders.remove(index);
    ensure_delivery_orders(farm, catalog);
    Ok(vec![FarmEvent::DeliveryOrderDiscarded {
        order_id: order_id.to_owned(),
    }])
}

fn discard_inventory(
    farm: &mut FarmState,
    item_id: &str,
    quantity: u32,
) -> Result<Vec<FarmEvent>, CommandError> {
    if quantity == 0 {
        return Err(CommandError::new("quantity must be greater than zero"));
    }

    protect_concrete_stock(farm, item_id, quantity)?;
    remove_inventory(farm, &[ItemStack::new(item_id, quantity)])?;
    Ok(vec![FarmEvent::InventoryDiscarded {
        item_id: item_id.to_owned(),
        quantity,
    }])
}

fn select_resident(
    farm: &mut FarmState,
    resident_id: &str,
) -> Result<Vec<FarmEvent>, CommandError> {
    find_resident_index(farm, resident_id)?;
    farm.selected_resident_id = resident_id.to_owned();
    Ok(vec![FarmEvent::ResidentSelected {
        resident_id: resident_id.to_owned(),
    }])
}

/// Stop is a new admission decision: execute the current Step unchanged, then
/// keep only physical cleanup. Scratch planning protects other accepted work.
fn cancel_resident_task(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    resident_id: &str,
    task_id: &str,
) -> Result<Vec<FarmEvent>, CommandError> {
    find_resident_index(farm, resident_id)?;
    if concrete_chain::required_task(farm, resident_id, task_id) {
        return Err(CommandError::new(
            "task has an accepted concrete dependency",
        ));
    }
    let queue = farm
        .resident_task_queues
        .get(resident_id)
        .ok_or_else(|| CommandError::new("resident task not found"))?;
    let index = queue
        .iter()
        .position(|task| task.id == task_id)
        .ok_or_else(|| CommandError::new("resident task not found"))?;
    if queue[index].steps.is_empty() {
        return Err(CommandError::new("resident task has no remaining step"));
    }
    if queue[index].stop_requested {
        return Ok(Vec::new());
    }
    let mut scratch = farm.clone();
    let active = index == 0 && queue[index].started_at_ms <= farm.last_update_ms;
    let removed_steps = if active {
        queue[index].steps[1..].to_vec()
    } else {
        queue[index].steps.clone()
    };
    let cancelled_jobs = removed_steps
        .iter()
        .filter_map(|step| match &step.work {
            ResidentTaskStepWork::StartOvenRecipe { job_id, .. } => Some(job_id.as_str()),
            _ => None,
        })
        .collect::<BTreeSet<_>>();
    concrete_chain::release_removed_inputs(&mut scratch, resident_id, task_id, &removed_steps);
    scratch.oven.queue.retain(|job| {
        job.status != OvenJobStatus::PendingStart || !cancelled_jobs.contains(job.id.as_str())
    });
    let mut retained = queue.clone();
    if active {
        retained[0].steps.truncate(1);
        retained[0].stop_requested = true;
        scratch
            .resident_task_queues
            .insert(resident_id.to_owned(), vec![retained[0].clone()]);
        let mut projected = projected_resident_inventory(&scratch, catalog, resident_id);
        let mut cleanup = deposit_all_carried_items(catalog, &mut projected);
        cleanup.extend(return_all_carried_tools(&scratch, &mut projected));
        let cleanup = plan_resident_task_steps(&scratch, resident_id, cleanup)?;
        retained[0].steps.extend(cleanup);
    } else {
        retained.remove(index);
    }
    scratch
        .resident_task_queues
        .insert(resident_id.to_owned(), retained.clone());
    if !retained.is_empty() && (!active && index == 0 || retained.len() > 1) {
        let preserve_current = active || index > 0;
        let following = if preserve_current {
            retained[1..].to_vec()
        } else {
            retained.clone()
        };
        let replanned =
            replan_resident_queue(&scratch, catalog, resident_id, following, preserve_current)
                .map_err(|error| {
                    CommandError::new(format!(
                        "stop conflicts with accepted following inputs or tool reservation: {}",
                        error.message
                    ))
                })?;
        scratch
            .resident_task_queues
            .insert(resident_id.to_owned(), replanned);
    }
    validate_tool_timing(&scratch)?;
    reconcile_tool_times(&mut scratch)?;
    for (other, accepted) in &farm.resident_task_queues {
        if other != resident_id && scratch.resident_task_queues.get(other) != Some(accepted) {
            return Err(CommandError::new(
                "stop conflicts with an accepted tool commitment",
            ));
        }
    }
    if active {
        let current = scratch
            .resident_task_queues
            .get(resident_id)
            .and_then(|tasks| tasks.first());
        if !current.is_some_and(|task| {
            task.id == queue[0].id
                && task.started_at_ms == queue[0].started_at_ms
                && task.ready_at_ms == queue[0].ready_at_ms
                && task.steps.first() == queue[0].steps.first()
        }) {
            return Err(CommandError::new(
                "stop conflicts with the active accepted step",
            ));
        }
    }
    if !active
        && index > 0
        && scratch
            .resident_task_queues
            .get(resident_id)
            .and_then(|q| q.first())
            != queue.first()
    {
        return Err(CommandError::new(
            "stop conflicts with the active accepted step",
        ));
    }
    *farm = scratch;
    Ok(Vec::new())
}

fn reorder_resident_task(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    resident_id: &str,
    task_id: &str,
    before_task_id: Option<String>,
) -> Result<Vec<FarmEvent>, CommandError> {
    find_resident_index(farm, resident_id)?;
    let queue = farm
        .resident_task_queues
        .get(resident_id)
        .ok_or_else(|| CommandError::new("resident task queue not found"))?;
    if queue.len() <= 1 {
        return Err(CommandError::new("no queued resident tasks to reorder"));
    }

    let source_index = queue
        .iter()
        .position(|task| task.id == task_id)
        .ok_or_else(|| CommandError::new("resident task not found"))?;
    if source_index == 0 {
        return Err(CommandError::new(
            "current resident task cannot be reordered",
        ));
    }

    if before_task_id.as_deref() == Some(task_id) {
        return Err(CommandError::new(
            "resident task cannot be moved before itself",
        ));
    }

    let future_tasks = queue.iter().skip(1).cloned().collect::<Vec<_>>();
    let mut reordered = future_tasks.clone();
    let source_future_index = source_index - 1;
    let moved_task = reordered.remove(source_future_index);
    let insert_index = match before_task_id.as_deref() {
        Some(before_id) => reordered
            .iter()
            .position(|task| task.id == before_id)
            .ok_or_else(|| CommandError::new("destination resident task not found"))?,
        None => reordered.len(),
    };
    reordered.insert(insert_index, moved_task);

    let replanned_queue = replan_resident_future_queue(farm, catalog, resident_id, reordered)?;
    concrete_chain::validate_queue_dependencies(farm, resident_id, &replanned_queue)?;
    farm.resident_task_queues
        .insert(resident_id.to_owned(), replanned_queue);

    Ok(vec![FarmEvent::ResidentTaskReordered {
        resident_id: resident_id.to_owned(),
        task_id: task_id.to_owned(),
        before_task_id,
    }])
}

fn replan_resident_future_queue(
    farm: &FarmState,
    catalog: &CatalogDocument,
    resident_id: &str,
    future_tasks: Vec<ResidentTask>,
) -> Result<Vec<ResidentTask>, CommandError> {
    replan_resident_queue(farm, catalog, resident_id, future_tasks, true)
}

fn replan_resident_queue(
    farm: &FarmState,
    catalog: &CatalogDocument,
    resident_id: &str,
    future_tasks: Vec<ResidentTask>,
    preserve_current: bool,
) -> Result<Vec<ResidentTask>, CommandError> {
    let original_queue = farm
        .resident_task_queues
        .get(resident_id)
        .ok_or_else(|| CommandError::new("resident task queue not found"))?;
    let current_task = original_queue
        .first()
        .cloned()
        .ok_or_else(|| CommandError::new("current resident task not found"))?;

    let mut scratch = farm.clone();
    scratch.resident_task_queues.insert(
        resident_id.to_owned(),
        if preserve_current {
            vec![current_task]
        } else {
            Vec::new()
        },
    );
    validate_tool_timing(&scratch)?;

    for (planned_future_count, task) in future_tasks.into_iter().enumerate() {
        let base_steps = resident_task_reorder_work_steps(&task);
        if base_steps.is_empty() {
            return Err(CommandError::new("resident task has no reorderable work"));
        }
        if planned_future_count > 0 {
            strip_trailing_cleanup_steps(&mut scratch, resident_id);
        }

        let started_at_ms = scratch
            .resident_task_queues
            .get(resident_id)
            .and_then(|queue| queue.last())
            .map(resident_task_tail_ready_at)
            .unwrap_or(farm.last_update_ms)
            .max(farm.last_update_ms);
        let steps = plan_resource_steps(&scratch, catalog, resident_id, base_steps)?;
        let steps = plan_resident_task_steps(&scratch, resident_id, steps)?;
        let ready_at_ms = started_at_ms
            .checked_add(
                steps
                    .first()
                    .map(resident_task_step_duration_ms)
                    .unwrap_or(0),
            )
            .ok_or_else(|| CommandError::new("tool reservation timing overflow"))?;
        scratch
            .resident_task_queues
            .entry(resident_id.to_owned())
            .or_default()
            .push(ResidentTask {
                stop_requested: false,
                id: task.id,
                kind: task.kind,
                steps,
                started_at_ms,
                ready_at_ms,
            });
        validate_tool_timing(&scratch)?;
    }

    // A reorder is a new admission choice, not an actual upstream delay. The
    // existing calendar may move only this Resident's future work to make it fit.
    reconcile_tool_times(&mut scratch)?;
    for (other_resident, accepted_queue) in &farm.resident_task_queues {
        let replanned = scratch.resident_task_queues.get(other_resident);
        let preserved = if other_resident == resident_id {
            !preserve_current || replanned.and_then(|queue| queue.first()) == accepted_queue.first()
        } else {
            replanned == Some(accepted_queue)
        };
        if !preserved {
            return Err(CommandError::new(
                "reorder conflicts with an accepted tool commitment",
            ));
        }
    }

    scratch
        .resident_task_queues
        .remove(resident_id)
        .ok_or_else(|| CommandError::new("resident task queue not found"))
}

fn resident_task_reorder_work_steps(task: &ResidentTask) -> Vec<ResidentTaskStep> {
    task.steps
        .iter()
        .filter(|step| is_reorder_base_work(&step.work))
        .map(|step| resident_task_step(step.reserved_work_target.clone(), step.work.clone()))
        .collect()
}

fn is_reorder_base_work(work: &ResidentTaskStepWork) -> bool {
    !matches!(
        work,
        ResidentTaskStepWork::PickupItems { .. }
            | ResidentTaskStepWork::PickupTools { .. }
            | ResidentTaskStepWork::DepositInventory { .. }
            | ResidentTaskStepWork::DepositItems { .. }
            | ResidentTaskStepWork::ReturnTools { .. }
            | ResidentTaskStepWork::AutonomousWait { .. }
    )
}

fn rename_resident(
    farm: &mut FarmState,
    resident_id: &str,
    display_name: &str,
) -> Result<Vec<FarmEvent>, CommandError> {
    let resident_index = find_resident_index(farm, resident_id)?;
    let display_name = validated_resident_display_name(display_name)?;
    farm.residents[resident_index].display_name = display_name.clone();
    Ok(vec![FarmEvent::ResidentRenamed {
        resident_id: resident_id.to_owned(),
        display_name,
    }])
}

fn find_resident_index(farm: &FarmState, resident_id: &str) -> Result<usize, CommandError> {
    farm.residents
        .iter()
        .position(|resident| resident.id == resident_id)
        .ok_or_else(|| CommandError::new("resident not found"))
}

fn validated_resident_display_name(display_name: &str) -> Result<String, CommandError> {
    let trimmed = display_name.trim();
    if trimmed.is_empty() {
        return Err(CommandError::new("resident name cannot be empty"));
    }
    if trimmed.chars().count() > 20 {
        return Err(CommandError::new(
            "resident name cannot exceed 20 characters",
        ));
    }
    Ok(trimmed.to_owned())
}

fn buy_market_item(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    item_id: &str,
    quantity: u32,
) -> Result<Vec<FarmEvent>, CommandError> {
    let market_item = catalog
        .market_item(item_id)
        .ok_or_else(|| CommandError::new("unknown market item"))?;
    if quantity == 0 {
        return Err(CommandError::new("quantity must be greater than zero"));
    }
    require_level(farm, market_item.unlock_level)?;
    let unit_price = market_item
        .buy_price
        .ok_or_else(|| CommandError::new("item is not available to buy"))?;
    let coins_spent = unit_price
        .checked_mul(quantity)
        .ok_or_else(|| CommandError::new("market price overflow"))?;
    let output = ItemStack::new(item_id, quantity);
    if !has_storage_room_after_reservations(farm, catalog, std::slice::from_ref(&output)) {
        return Err(CommandError::new("storage is full"));
    }
    spend_coins(farm, coins_spent)?;
    add_inventory(farm, item_id, quantity);
    Ok(vec![FarmEvent::MarketItemBought {
        item_id: item_id.to_owned(),
        quantity,
        coins_spent,
    }])
}

fn sell_market_item(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    item_id: &str,
    quantity: u32,
) -> Result<Vec<FarmEvent>, CommandError> {
    let market_item = catalog
        .market_item(item_id)
        .ok_or_else(|| CommandError::new("unknown market item"))?;
    if quantity == 0 {
        return Err(CommandError::new("quantity must be greater than zero"));
    }
    require_level(farm, market_item.unlock_level)?;
    let unit_price = market_item
        .sell_price
        .ok_or_else(|| CommandError::new("item is not available to sell"))?;
    let coins_gained = unit_price
        .checked_mul(quantity)
        .ok_or_else(|| CommandError::new("market price overflow"))?;
    protect_concrete_stock(farm, item_id, quantity)?;
    remove_inventory(farm, &[ItemStack::new(item_id, quantity)])?;
    farm.coins += coins_gained;
    Ok(vec![FarmEvent::MarketItemSold {
        item_id: item_id.to_owned(),
        quantity,
        coins_gained,
    }])
}

fn stock_farm_shop(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
    item_id: &str,
    quantity: u32,
) -> Result<Vec<FarmEvent>, CommandError> {
    let shop_id = farm
        .farm_shop
        .as_ref()
        .map(|shop| shop.id.clone())
        .ok_or_else(|| CommandError::new("farm shop not built"))?;
    let base_price = ensure_farm_shop_item_is_sellable(farm, catalog, item_id)?;
    if quantity == 0 {
        return Err(CommandError::new("quantity must be greater than zero"));
    }
    if available_stored_quantity(farm, item_id) < quantity {
        return Err(CommandError::new(format!("not enough available {item_id}")));
    }
    if projected_farm_shop_item_quantity(farm, item_id) == 0
        && projected_farm_shop_item_type_count(farm) >= FARM_SHOP_ITEM_TYPE_CAPACITY
    {
        return Err(CommandError::new("farm shop item type limit reached"));
    }
    let stack = ItemStack::new(item_id, quantity);
    if projected_farm_shop_stock_used(farm) + quantity > farm_shop_capacity(farm)? {
        return Err(CommandError::new("farm shop stock is full"));
    }
    let planned = plan_resident_work(
        farm,
        catalog,
        now_ms,
        ResidentTaskKind::ShopWork,
        vec![resident_task_step(
            ReservedWorkTarget::FarmShop { shop_id },
            ResidentTaskStepWork::DepositShopStock { items: vec![stack] },
        )],
    )?;
    push_planned_resident_work(farm, planned);
    ensure_farm_shop_price(farm, item_id, base_price);
    Ok(Vec::new())
}

fn unstock_farm_shop(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
    item_id: &str,
    quantity: u32,
) -> Result<Vec<FarmEvent>, CommandError> {
    let shop_id = farm
        .farm_shop
        .as_ref()
        .map(|shop| shop.id.clone())
        .ok_or_else(|| CommandError::new("farm shop not built"))?;
    if quantity == 0 {
        return Err(CommandError::new("quantity must be greater than zero"));
    }
    if available_farm_shop_stock_quantity(farm, item_id) < quantity {
        return Err(CommandError::new(format!(
            "not enough available shop stock {item_id}"
        )));
    }
    let stack = ItemStack::new(item_id, quantity);
    if !has_storage_room_after_reservations(farm, catalog, std::slice::from_ref(&stack)) {
        return Err(CommandError::new("storage is full"));
    }
    let planned = plan_resident_work(
        farm,
        catalog,
        now_ms,
        ResidentTaskKind::ShopWork,
        vec![resident_task_step(
            ReservedWorkTarget::FarmShop { shop_id },
            ResidentTaskStepWork::PickupShopStock { items: vec![stack] },
        )],
    )?;
    push_planned_resident_work(farm, planned);
    cleanup_farm_shop_prices(farm);
    Ok(Vec::new())
}

fn ensure_farm_shop_item_is_sellable(
    farm: &FarmState,
    catalog: &CatalogDocument,
    item_id: &str,
) -> Result<u32, CommandError> {
    catalog
        .item(item_id)
        .ok_or_else(|| CommandError::new("unknown item"))?;
    let market_item = catalog
        .market_item(item_id)
        .ok_or_else(|| CommandError::new("unknown market item"))?;
    require_level(farm, market_item.unlock_level)?;
    market_item
        .sell_price
        .ok_or_else(|| CommandError::new("item is not available to sell"))
}

fn set_farm_shop_price(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    item_id: &str,
    price: u32,
) -> Result<Vec<FarmEvent>, CommandError> {
    if farm.farm_shop.is_none() {
        return Err(CommandError::new("farm shop not built"));
    }
    let base_price = ensure_farm_shop_item_is_sellable(farm, catalog, item_id)?;
    if projected_farm_shop_item_quantity(farm, item_id) == 0 {
        return Err(CommandError::new("item is not listed in the farm shop"));
    }
    if price == 0 {
        return Err(CommandError::new("price must be greater than zero"));
    }
    let max_price = base_price
        .checked_mul(2)
        .ok_or_else(|| CommandError::new("farm shop price overflow"))?;
    if price > max_price {
        return Err(CommandError::new(
            "price cannot exceed twice the base price",
        ));
    }
    if let Some(shop) = farm.farm_shop.as_mut() {
        shop.prices.insert(item_id.to_owned(), price);
    }
    Ok(vec![FarmEvent::FarmShopPriceSet {
        item_id: item_id.to_owned(),
        price,
    }])
}

fn advance_farm_shop_visits(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    now_ms: i64,
) -> Vec<FarmEvent> {
    let Some(shop) = farm.farm_shop.as_mut() else {
        return Vec::new();
    };
    if shop
        .current_sale
        .as_ref()
        .is_some_and(|sale| sale.visible_until_ms <= now_ms)
    {
        shop.current_sale = None;
    }
    if shop
        .current_rejection
        .as_ref()
        .is_some_and(|rejection| rejection.visible_until_ms <= now_ms)
    {
        shop.current_rejection = None;
    }
    if now_ms < shop.next_customer_visit_at_ms {
        return Vec::new();
    }

    let mut events = Vec::new();
    while farm
        .farm_shop
        .as_ref()
        .is_some_and(|shop| now_ms >= shop.next_customer_visit_at_ms)
    {
        if let Some(event) = complete_one_farm_shop_visit(farm, catalog) {
            events.push(event);
        }
        let Some(shop) = farm.farm_shop.as_mut() else {
            break;
        };
        shop.visit_count += 1;
        shop.next_customer_visit_at_ms += farm_shop_visit_interval_ms(shop.visit_count);
    }
    if farm
        .farm_shop
        .as_ref()
        .and_then(|shop| shop.current_sale.as_ref())
        .is_some_and(|sale| sale.visible_until_ms <= now_ms)
    {
        if let Some(shop) = farm.farm_shop.as_mut() {
            shop.current_sale = None;
        }
    }
    if farm
        .farm_shop
        .as_ref()
        .and_then(|shop| shop.current_rejection.as_ref())
        .is_some_and(|rejection| rejection.visible_until_ms <= now_ms)
    {
        if let Some(shop) = farm.farm_shop.as_mut() {
            shop.current_rejection = None;
        }
    }
    events
}

fn complete_one_farm_shop_visit(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
) -> Option<FarmEvent> {
    let item_id = next_farm_shop_sale_item_id(farm)?;
    let (shop_price, base_price) = farm_shop_price_for_item(farm, catalog, &item_id)?;
    let sale_chance_bps = farm_shop_sale_chance_bps(shop_price, base_price);
    let visited_at_ms = farm.farm_shop.as_ref()?.next_customer_visit_at_ms;
    if farm_shop_visit_roll_bps(farm, &item_id, visited_at_ms) >= sale_chance_bps {
        let rejection_id = next_id(farm, "shop-rejection");
        if let Some(shop) = farm.farm_shop.as_mut() {
            shop.current_sale = None;
            shop.current_rejection = Some(FarmShopRejectionWindow {
                id: rejection_id,
                item_id: item_id.clone(),
                shop_price,
                base_price,
                sale_chance_bps,
                visited_at_ms,
                visible_until_ms: visited_at_ms + FARM_SHOP_SALE_VISIBLE_MS,
            });
        }
        return Some(FarmEvent::FarmShopVisitRejected {
            item_id,
            shop_price,
            base_price,
            sale_chance_bps,
        });
    }
    let coins_gained = shop_price;
    let sale_id = next_id(farm, "shop-sale");
    {
        let shop = farm.farm_shop.as_mut()?;
        remove_farm_shop_stock_item(shop, &item_id, 1).ok()?;
        shop.current_rejection = None;
        shop.current_sale = Some(FarmShopSaleWindow {
            id: sale_id,
            item_id: item_id.clone(),
            quantity: 1,
            coins_gained,
            sold_at_ms: visited_at_ms,
            visible_until_ms: visited_at_ms + FARM_SHOP_SALE_VISIBLE_MS,
        });
    }
    cleanup_farm_shop_prices(farm);
    farm.coins += coins_gained;
    Some(FarmEvent::FarmShopSaleCompleted {
        item_id,
        quantity: 1,
        coins_gained,
    })
}

fn next_farm_shop_sale_item_id(farm: &FarmState) -> Option<String> {
    let shop = farm.farm_shop.as_ref()?;
    let mut available = shop
        .stock
        .iter()
        .filter(|stock| available_farm_shop_stock_quantity(farm, &stock.item_id) > 0)
        .map(|stock| stock.item_id.clone())
        .collect::<Vec<_>>();
    available.sort();
    available.dedup();
    if available.is_empty() {
        return None;
    }
    let index = shop.visit_count as usize % available.len();
    available.get(index).cloned()
}

fn farm_shop_price_for_item(
    farm: &FarmState,
    catalog: &CatalogDocument,
    item_id: &str,
) -> Option<(u32, u32)> {
    let base_price = catalog.market_item(item_id)?.sell_price?;
    let price = farm
        .farm_shop
        .as_ref()?
        .prices
        .get(item_id)
        .copied()
        .unwrap_or(base_price);
    Some((price, base_price))
}

pub fn farm_shop_sale_chance_bps(price: u32, base_price: u32) -> u32 {
    if base_price == 0 || price <= base_price {
        return 10_000;
    }
    let max_price = base_price.saturating_mul(2);
    if price >= max_price {
        return 2_500;
    }
    let markup = price - base_price;
    10_000 - ((markup as u64 * 7_500) / base_price as u64) as u32
}

fn farm_shop_visit_roll_bps(farm: &FarmState, item_id: &str, visited_at_ms: i64) -> u32 {
    let Some(shop) = farm.farm_shop.as_ref() else {
        return 0;
    };
    let mut hash = 14_695_981_039_346_656_037_u64;
    fn mix(hash: &mut u64, bytes: &[u8]) {
        for byte in bytes {
            *hash ^= u64::from(*byte);
            *hash = hash.wrapping_mul(1_099_511_628_211);
        }
    }
    mix(&mut hash, shop.id.as_bytes());
    mix(&mut hash, &shop.visit_count.to_le_bytes());
    mix(&mut hash, &visited_at_ms.to_le_bytes());
    mix(&mut hash, item_id.as_bytes());
    (hash % 10_000) as u32
}

fn farm_shop_visit_interval_ms(visit_count: u64) -> i64 {
    60_000 + ((visit_count % 7) as i64 * 10_000)
}

fn farm_shop_capacity(farm: &FarmState) -> Result<u32, CommandError> {
    farm.farm_shop
        .as_ref()
        .map(|shop| shop.stock_capacity)
        .ok_or_else(|| CommandError::new("farm shop not built"))
}

fn projected_farm_shop_stock_used(farm: &FarmState) -> u32 {
    let base = farm
        .farm_shop
        .as_ref()
        .map(|shop| shop.stock.iter().map(|stock| stock.quantity).sum())
        .unwrap_or(0);
    base + reserved_farm_shop_stock_deposits(farm) - reserved_farm_shop_stock_pickups_total(farm)
}

fn projected_farm_shop_item_type_count(farm: &FarmState) -> u32 {
    projected_farm_shop_item_quantities(farm)
        .values()
        .filter(|quantity| **quantity > 0)
        .count() as u32
}

pub fn projected_farm_shop_item_ids(farm: &FarmState) -> Vec<String> {
    projected_farm_shop_item_quantities(farm)
        .into_keys()
        .collect()
}

fn projected_farm_shop_item_quantity(farm: &FarmState, item_id: &str) -> u32 {
    projected_farm_shop_item_quantities(farm)
        .get(item_id)
        .copied()
        .unwrap_or(0)
}

fn projected_farm_shop_item_quantities(farm: &FarmState) -> BTreeMap<String, u32> {
    let mut quantities = BTreeMap::<String, i64>::new();
    if let Some(shop) = farm.farm_shop.as_ref() {
        for stock in &shop.stock {
            *quantities.entry(stock.item_id.clone()).or_insert(0) += i64::from(stock.quantity);
        }
    }
    for task in farm
        .resident_task_queues
        .values()
        .flat_map(|queue| queue.iter())
    {
        for step in &task.steps {
            match &step.work {
                ResidentTaskStepWork::DepositShopStock { items } => {
                    for item in items {
                        *quantities.entry(item.item_id.clone()).or_insert(0) +=
                            i64::from(item.quantity);
                    }
                }
                ResidentTaskStepWork::PickupShopStock { items } => {
                    for item in items {
                        *quantities.entry(item.item_id.clone()).or_insert(0) -=
                            i64::from(item.quantity);
                    }
                }
                _ => {}
            }
        }
    }
    quantities
        .into_iter()
        .filter_map(|(item_id, quantity)| {
            if quantity > 0 {
                Some((item_id, quantity as u32))
            } else {
                None
            }
        })
        .collect()
}

fn ensure_farm_shop_price(farm: &mut FarmState, item_id: &str, base_price: u32) {
    if let Some(shop) = farm.farm_shop.as_mut() {
        shop.prices.entry(item_id.to_owned()).or_insert(base_price);
    }
}

fn cleanup_farm_shop_prices(farm: &mut FarmState) {
    let projected = projected_farm_shop_item_quantities(farm);
    if let Some(shop) = farm.farm_shop.as_mut() {
        shop.prices
            .retain(|item_id, _| projected.get(item_id).copied().unwrap_or(0) > 0);
    }
}

fn farm_shop_stock_quantity(farm: &FarmState, item_id: &str) -> u32 {
    farm.farm_shop
        .as_ref()
        .and_then(|shop| shop.stock.iter().find(|stock| stock.item_id == item_id))
        .map(|stock| stock.quantity)
        .unwrap_or(0)
}

pub fn available_farm_shop_stock_quantity(farm: &FarmState, item_id: &str) -> u32 {
    farm_shop_stock_quantity(farm, item_id)
        .saturating_sub(reserved_farm_shop_stock_pickups(farm, item_id))
}

pub fn reserved_farm_shop_stock_pickups(farm: &FarmState, item_id: &str) -> u32 {
    farm.resident_task_queues
        .values()
        .flat_map(|queue| queue.iter())
        .flat_map(|task| task.steps.iter())
        .flat_map(|step| match &step.work {
            ResidentTaskStepWork::PickupShopStock { items } => items.as_slice(),
            _ => &[][..],
        })
        .filter(|stack| stack.item_id == item_id)
        .map(|stack| stack.quantity)
        .sum()
}

fn reserved_farm_shop_stock_pickups_total(farm: &FarmState) -> u32 {
    farm.resident_task_queues
        .values()
        .flat_map(|queue| queue.iter())
        .flat_map(|task| task.steps.iter())
        .flat_map(|step| match &step.work {
            ResidentTaskStepWork::PickupShopStock { items } => items.as_slice(),
            _ => &[][..],
        })
        .map(|stack| stack.quantity)
        .sum()
}

fn reserved_farm_shop_stock_deposits(farm: &FarmState) -> u32 {
    farm.resident_task_queues
        .values()
        .flat_map(|queue| queue.iter())
        .flat_map(|task| task.steps.iter())
        .flat_map(|step| match &step.work {
            ResidentTaskStepWork::DepositShopStock { items } => items.as_slice(),
            _ => &[][..],
        })
        .map(|stack| stack.quantity)
        .sum()
}

fn add_farm_shop_stock(shop: &mut FarmShopState, items: &[ItemStack]) {
    for item in items {
        if let Some(stock) = shop
            .stock
            .iter_mut()
            .find(|stock| stock.item_id == item.item_id)
        {
            stock.quantity += item.quantity;
        } else {
            shop.stock.push(item.clone());
        }
    }
    shop.stock
        .sort_by(|left, right| left.item_id.cmp(&right.item_id));
}

fn remove_farm_shop_stock_item(
    shop: &mut FarmShopState,
    item_id: &str,
    quantity: u32,
) -> Result<(), CommandError> {
    let Some(index) = shop.stock.iter().position(|stock| stock.item_id == item_id) else {
        return Err(CommandError::new(format!(
            "not enough shop stock {item_id}"
        )));
    };
    if shop.stock[index].quantity < quantity {
        return Err(CommandError::new(format!(
            "not enough shop stock {item_id}"
        )));
    }
    shop.stock[index].quantity -= quantity;
    if shop.stock[index].quantity == 0 {
        shop.stock.remove(index);
    }
    Ok(())
}

fn remove_farm_shop_stock(
    shop: &mut FarmShopState,
    items: &[ItemStack],
) -> Result<(), CommandError> {
    for item in items {
        if shop
            .stock
            .iter()
            .find(|stock| stock.item_id == item.item_id)
            .map(|stock| stock.quantity)
            .unwrap_or(0)
            < item.quantity
        {
            return Err(CommandError::new(format!(
                "not enough shop stock {}",
                item.item_id
            )));
        }
    }
    for item in items {
        remove_farm_shop_stock_item(shop, &item.item_id, item.quantity)?;
    }
    Ok(())
}

fn place_decoration(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    room_id: &str,
    decoration_id: &str,
    tile: RoomTile,
) -> Result<Vec<FarmEvent>, CommandError> {
    require_level(farm, DECORATION_EDITING_UNLOCK_LEVEL)?;
    let decoration = catalog
        .decoration(decoration_id)
        .ok_or_else(|| CommandError::new("unknown decoration"))?;
    let room_index = find_room_index(farm, room_id)?;
    ensure_decoration_tile_available(
        &farm.house_interior.rooms[room_index],
        catalog,
        decoration,
        &tile,
        None,
    )?;

    let placement_id = next_decoration_placement_id(farm);
    farm.house_interior.rooms[room_index]
        .decoration_placements
        .push(DecorationPlacement {
            id: placement_id.clone(),
            decoration_id: decoration_id.to_owned(),
            tile: tile.clone(),
        });

    Ok(vec![FarmEvent::DecorationPlaced {
        room_id: room_id.to_owned(),
        placement_id,
        decoration_id: decoration_id.to_owned(),
        tile,
    }])
}

fn move_decoration(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    room_id: &str,
    placement_id: &str,
    tile: RoomTile,
) -> Result<Vec<FarmEvent>, CommandError> {
    require_level(farm, DECORATION_EDITING_UNLOCK_LEVEL)?;
    let room_index = find_room_index(farm, room_id)?;
    let placement_index =
        find_decoration_placement_index(&farm.house_interior.rooms[room_index], placement_id)?;
    let decoration_id = farm.house_interior.rooms[room_index].decoration_placements
        [placement_index]
        .decoration_id
        .clone();
    let decoration = catalog
        .decoration(&decoration_id)
        .ok_or_else(|| CommandError::new("unknown decoration"))?;
    ensure_decoration_tile_available(
        &farm.house_interior.rooms[room_index],
        catalog,
        decoration,
        &tile,
        Some(placement_id),
    )?;

    farm.house_interior.rooms[room_index].decoration_placements[placement_index].tile =
        tile.clone();

    Ok(vec![FarmEvent::DecorationMoved {
        room_id: room_id.to_owned(),
        placement_id: placement_id.to_owned(),
        tile,
    }])
}

fn remove_decoration(
    farm: &mut FarmState,
    room_id: &str,
    placement_id: &str,
) -> Result<Vec<FarmEvent>, CommandError> {
    require_level(farm, DECORATION_EDITING_UNLOCK_LEVEL)?;
    let room_index = find_room_index(farm, room_id)?;
    let placement_index =
        find_decoration_placement_index(&farm.house_interior.rooms[room_index], placement_id)?;
    farm.house_interior.rooms[room_index]
        .decoration_placements
        .remove(placement_index);

    Ok(vec![FarmEvent::DecorationRemoved {
        room_id: room_id.to_owned(),
        placement_id: placement_id.to_owned(),
    }])
}

fn find_room_index(farm: &FarmState, room_id: &str) -> Result<usize, CommandError> {
    farm.house_interior
        .rooms
        .iter()
        .position(|room| room.id == room_id)
        .ok_or_else(|| CommandError::new("room not found"))
}

fn find_decoration_placement_index(room: &Room, placement_id: &str) -> Result<usize, CommandError> {
    room.decoration_placements
        .iter()
        .position(|placement| placement.id == placement_id)
        .ok_or_else(|| CommandError::new("decoration placement not found"))
}

fn ensure_decoration_tile_available(
    room: &Room,
    catalog: &CatalogDocument,
    decoration: &DecorationDef,
    tile: &RoomTile,
    ignored_placement_id: Option<&str>,
) -> Result<(), CommandError> {
    let Some(right) = tile.x.checked_add(decoration.footprint.width) else {
        return Err(CommandError::new("decoration placement is out of bounds"));
    };
    let Some(bottom) = tile.y.checked_add(decoration.footprint.height) else {
        return Err(CommandError::new("decoration placement is out of bounds"));
    };
    if right > room.width || bottom > room.height {
        return Err(CommandError::new("decoration placement is out of bounds"));
    }
    if fixed_room_feature_overlaps(
        room,
        tile,
        decoration.footprint.width,
        decoration.footprint.height,
    ) {
        return Err(CommandError::new("decoration placement overlaps"));
    }

    for placement in &room.decoration_placements {
        if ignored_placement_id.is_some_and(|ignored| ignored == placement.id) {
            continue;
        }
        let other = catalog
            .decoration(&placement.decoration_id)
            .ok_or_else(|| CommandError::new("unknown decoration"))?;
        if decoration_footprints_overlap(tile, decoration, &placement.tile, other) {
            return Err(CommandError::new("decoration placement overlaps"));
        }
    }

    Ok(())
}

fn decoration_footprints_overlap(
    tile: &RoomTile,
    decoration: &DecorationDef,
    other_tile: &RoomTile,
    other_decoration: &DecorationDef,
) -> bool {
    room_footprints_overlap(
        tile,
        decoration.footprint.width,
        decoration.footprint.height,
        other_tile,
        other_decoration.footprint.width,
        other_decoration.footprint.height,
    )
}

fn fixed_room_feature_overlaps(room: &Room, tile: &RoomTile, width: u32, height: u32) -> bool {
    if room.id != KITCHEN_OVEN_ROOM_ID {
        return false;
    }
    room_footprints_overlap(
        tile,
        width,
        height,
        &RoomTile::new(KITCHEN_OVEN_TILE_X, KITCHEN_OVEN_TILE_Y),
        KITCHEN_OVEN_FOOTPRINT_WIDTH,
        KITCHEN_OVEN_FOOTPRINT_HEIGHT,
    )
}

fn room_footprints_overlap(
    tile: &RoomTile,
    width: u32,
    height: u32,
    other_tile: &RoomTile,
    other_width: u32,
    other_height: u32,
) -> bool {
    let right = tile.x + width;
    let bottom = tile.y + height;
    let other_right = other_tile.x + other_width;
    let other_bottom = other_tile.y + other_height;

    tile.x < other_right && right > other_tile.x && tile.y < other_bottom && bottom > other_tile.y
}

fn next_decoration_placement_id(farm: &mut FarmState) -> String {
    let mut placement_id = next_id(farm, "decoration");
    while farm.house_interior.rooms.iter().any(|room| {
        room.decoration_placements
            .iter()
            .any(|placement| placement.id == placement_id)
    }) {
        placement_id = next_id(farm, "decoration");
    }
    placement_id
}

pub fn ensure_delivery_orders(farm: &mut FarmState, catalog: &CatalogDocument) {
    if !farm.delivery_board_built || farm.level < 4 {
        return;
    }
    while farm.delivery_orders.len() < catalog.balance.max_orders {
        let order = generated_order(farm, catalog);
        farm.delivery_orders.push(order);
    }
}

fn generated_order(farm: &mut FarmState, catalog: &CatalogDocument) -> DeliveryOrder {
    let unlocked = catalog
        .items
        .iter()
        .filter(|item| item.unlock_level <= farm.level && item.kind != ItemKind::Feed)
        .collect::<Vec<_>>();
    let seed = farm.next_id as usize;
    let first = unlocked[seed % unlocked.len()];
    let second = unlocked[(seed + 2) % unlocked.len()];
    let mut requirements = vec![ItemStack::new(&first.id, 1 + (seed as u32 % 2))];
    if second.id != first.id {
        requirements.push(ItemStack::new(&second.id, 1));
    }
    let reward_units = requirements.iter().map(|stack| stack.quantity).sum::<u32>();
    DeliveryOrder {
        id: next_id(farm, "order"),
        requirements,
        reward_coins: 8 + reward_units * 7 + farm.level,
        reward_xp: 2 + reward_units,
    }
}

fn buy_machine(
    farm: &mut FarmState,
    cost: u32,
    unlock_level: u32,
    kind: MachineKind,
    tile: Tile,
) -> Result<(), CommandError> {
    require_level(farm, unlock_level)?;
    if farm.machines.iter().any(|machine| machine.kind == kind) {
        return Err(CommandError::new("structure already built"));
    }
    let structure_kind = machine_structure_kind(&kind);
    ensure_tile_can_hold_structure(farm, &tile, structure_footprint(&structure_kind), None)?;
    spend_coins(farm, cost)?;
    let id = next_id(farm, "machine");
    farm.machines.push(MachineState {
        id,
        kind,
        tile,
        queue: Vec::new(),
    });
    Ok(())
}

fn buy_shelter(
    farm: &mut FarmState,
    def: &crate::ShelterDef,
    tile: Tile,
) -> Result<(), CommandError> {
    require_level(farm, def.unlock_level)?;
    if farm.shelters.iter().any(|shelter| shelter.kind == def.kind) {
        return Err(CommandError::new("structure already built"));
    }
    let structure_kind = shelter_structure_kind(&def.kind);
    ensure_tile_can_hold_structure(farm, &tile, structure_footprint(&structure_kind), None)?;
    spend_coins(farm, def.build_cost)?;
    let id = next_id(farm, "shelter");
    let animals = add_shelter_animals(farm, def);
    farm.shelters.push(AnimalShelterState {
        id,
        kind: def.kind.clone(),
        tile,
        animals,
    });
    Ok(())
}

fn spend_coins(farm: &mut FarmState, amount: u32) -> Result<(), CommandError> {
    if farm.coins < amount {
        return Err(CommandError::new("not enough coins"));
    }
    farm.coins -= amount;
    Ok(())
}

fn require_level(farm: &FarmState, unlock_level: u32) -> Result<(), CommandError> {
    if farm.level < unlock_level {
        return Err(CommandError::new(format!(
            "requires level {}",
            unlock_level
        )));
    }
    Ok(())
}

fn find_shelter_index(farm: &FarmState, shelter_id: &str) -> Result<usize, CommandError> {
    farm.shelters
        .iter()
        .position(|shelter| shelter.id == shelter_id)
        .ok_or_else(|| CommandError::new("animal shelter not found"))
}

fn ensure_tile_can_hold_structure(
    farm: &FarmState,
    tile: &Tile,
    footprint: StructureFootprint,
    ignore_target: Option<&StructureTarget>,
) -> Result<(), CommandError> {
    if !is_footprint_inside_farm(tile, footprint) {
        return Err(CommandError::new("tile is outside the farm"));
    }
    if resident_path_overlaps_footprint(farm, tile, footprint) {
        return Err(CommandError::new("resident path is reserved"));
    }
    let farm_house_tile = Tile::new(FARM_HOUSE_TILE_X, FARM_HOUSE_TILE_Y);
    if footprints_overlap(tile, footprint, &farm_house_tile, FARM_HOUSE_FOOTPRINT) {
        return Err(CommandError::new("tile is occupied"));
    }
    if farm
        .field_plots
        .iter()
        .any(|plot| footprint_contains(tile, footprint, &plot.tile))
    {
        return Err(CommandError::new("tile is occupied"));
    }
    if !matches!(ignore_target, Some(StructureTarget::Silo))
        && footprints_overlap(
            tile,
            footprint,
            &farm.silo_tile,
            structure_footprint(&StructureKind::Silo),
        )
    {
        return Err(CommandError::new("tile is occupied"));
    }
    if !matches!(ignore_target, Some(StructureTarget::Barn))
        && footprints_overlap(
            tile,
            footprint,
            &farm.barn_tile,
            structure_footprint(&StructureKind::Barn),
        )
    {
        return Err(CommandError::new("tile is occupied"));
    }
    if farm.machines.iter().any(|machine| {
        !ignores_machine(ignore_target, &machine.id)
            && footprints_overlap(
                tile,
                footprint,
                &machine.tile,
                structure_footprint(&machine_structure_kind(&machine.kind)),
            )
    }) {
        return Err(CommandError::new("tile is occupied"));
    }
    if farm.shelters.iter().any(|shelter| {
        !ignores_shelter(ignore_target, &shelter.id)
            && footprints_overlap(
                tile,
                footprint,
                &shelter.tile,
                structure_footprint(&shelter_structure_kind(&shelter.kind)),
            )
    }) {
        return Err(CommandError::new("tile is occupied"));
    }
    if farm.delivery_board_built
        && !matches!(ignore_target, Some(StructureTarget::DeliveryBoard))
        && footprints_overlap(
            tile,
            footprint,
            &farm.delivery_board_tile,
            structure_footprint(&StructureKind::DeliveryBoard),
        )
    {
        return Err(CommandError::new("tile is occupied"));
    }
    if let Some(tool_shed) = &farm.tool_shed {
        if !ignores_tool_shed(ignore_target, &tool_shed.id)
            && footprints_overlap(
                tile,
                footprint,
                &tool_shed.tile,
                structure_footprint(&StructureKind::ToolShed),
            )
        {
            return Err(CommandError::new("tile is occupied"));
        }
    }
    if let Some(shop) = &farm.farm_shop {
        if !ignores_farm_shop(ignore_target, &shop.id)
            && footprints_overlap(
                tile,
                footprint,
                &shop.tile,
                structure_footprint(&StructureKind::FarmShop),
            )
        {
            return Err(CommandError::new("tile is occupied"));
        }
    }
    Ok(())
}

fn resident_path_overlaps_footprint(
    farm: &FarmState,
    tile: &Tile,
    footprint: StructureFootprint,
) -> bool {
    farm.resident_task_queues
        .values()
        .flat_map(|queue| queue.iter())
        .flat_map(|task| task.steps.iter())
        .flat_map(|step| step.walk_path.iter())
        .any(|path_tile| footprint_contains(tile, footprint, path_tile))
}

fn structure_footprints(farm: &FarmState) -> Vec<(Tile, StructureFootprint)> {
    let mut footprints = vec![
        (
            farm.silo_tile.clone(),
            structure_footprint(&StructureKind::Silo),
        ),
        (
            farm.barn_tile.clone(),
            structure_footprint(&StructureKind::Barn),
        ),
    ];
    footprints.extend(farm.machines.iter().map(|machine| {
        (
            machine.tile.clone(),
            structure_footprint(&machine_structure_kind(&machine.kind)),
        )
    }));
    footprints.extend(farm.shelters.iter().map(|shelter| {
        (
            shelter.tile.clone(),
            structure_footprint(&shelter_structure_kind(&shelter.kind)),
        )
    }));
    if farm.delivery_board_built {
        footprints.push((
            farm.delivery_board_tile.clone(),
            structure_footprint(&StructureKind::DeliveryBoard),
        ));
    }
    if let Some(tool_shed) = &farm.tool_shed {
        footprints.push((
            tool_shed.tile.clone(),
            structure_footprint(&StructureKind::ToolShed),
        ));
    }
    if let Some(shop) = &farm.farm_shop {
        footprints.push((
            shop.tile.clone(),
            structure_footprint(&StructureKind::FarmShop),
        ));
    }
    footprints
}

fn structure_footprint(kind: &StructureKind) -> StructureFootprint {
    match kind {
        StructureKind::Silo | StructureKind::Barn => StructureFootprint {
            width: 2,
            height: 2,
        },
        StructureKind::ChickenCoop => StructureFootprint {
            width: 2,
            height: 3,
        },
        StructureKind::CowPasture => StructureFootprint {
            width: 3,
            height: 3,
        },
        StructureKind::FeedMill | StructureKind::DeliveryBoard | StructureKind::ToolShed => {
            StructureFootprint {
                width: 1,
                height: 1,
            }
        }
        StructureKind::FarmShop => StructureFootprint {
            width: 2,
            height: 1,
        },
    }
}

fn ensure_farm_shop_is_roadside(
    tile: &Tile,
    footprint: StructureFootprint,
) -> Result<(), CommandError> {
    if tile.y + footprint.height != FARM_GRID_SIZE {
        return Err(CommandError::new("farm shop must be placed by the road"));
    }
    Ok(())
}

fn machine_structure_kind(kind: &MachineKind) -> StructureKind {
    match kind {
        MachineKind::FeedMill => StructureKind::FeedMill,
    }
}

fn shelter_structure_kind(kind: &ShelterKind) -> StructureKind {
    match kind {
        ShelterKind::ChickenCoop => StructureKind::ChickenCoop,
        ShelterKind::CowPasture => StructureKind::CowPasture,
    }
}

fn footprint_contains(origin: &Tile, footprint: StructureFootprint, tile: &Tile) -> bool {
    tile.x >= origin.x
        && tile.x < origin.x + footprint.width
        && tile.y >= origin.y
        && tile.y < origin.y + footprint.height
}

fn is_tile_inside_farm(tile: &Tile) -> bool {
    tile.x >= 0 && tile.y >= 0 && tile.x < FARM_GRID_SIZE && tile.y < FARM_GRID_SIZE
}

fn is_footprint_inside_farm(tile: &Tile, footprint: StructureFootprint) -> bool {
    tile.x >= 0
        && tile.y >= 0
        && tile.x + footprint.width <= FARM_GRID_SIZE
        && tile.y + footprint.height <= FARM_GRID_SIZE
}

fn footprints_overlap(
    left_origin: &Tile,
    left_footprint: StructureFootprint,
    right_origin: &Tile,
    right_footprint: StructureFootprint,
) -> bool {
    left_origin.x < right_origin.x + right_footprint.width
        && left_origin.x + left_footprint.width > right_origin.x
        && left_origin.y < right_origin.y + right_footprint.height
        && left_origin.y + left_footprint.height > right_origin.y
}

fn ignores_machine(ignore_target: Option<&StructureTarget>, machine_id: &str) -> bool {
    matches!(ignore_target, Some(StructureTarget::Machine { id }) if id == machine_id)
}

fn ignores_shelter(ignore_target: Option<&StructureTarget>, shelter_id: &str) -> bool {
    matches!(ignore_target, Some(StructureTarget::Shelter { id }) if id == shelter_id)
}

fn ignores_tool_shed(ignore_target: Option<&StructureTarget>, tool_shed_id: &str) -> bool {
    matches!(ignore_target, Some(StructureTarget::ToolShed { id }) if id == tool_shed_id)
}

fn ignores_farm_shop(ignore_target: Option<&StructureTarget>, shop_id: &str) -> bool {
    matches!(ignore_target, Some(StructureTarget::FarmShop { id }) if id == shop_id)
}

fn protect_concrete_stock(farm: &FarmState, item: &str, quantity: u32) -> Result<(), CommandError> {
    let stored = inventory_quantity(farm, item);
    if quantity <= stored
        && stored.saturating_sub(concrete_chain::physically_reserved_pickups(farm, item)) < quantity
    {
        return Err(CommandError::new(
            "item quantity is reserved for accepted work",
        ));
    }
    Ok(())
}
