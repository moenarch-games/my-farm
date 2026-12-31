//! Bread can be queued at every moment around the first Wheat harvest: while the harvest is
//! still queued, while the Resident carries the Wheat, and once the Wheat is stored.
use my_farm_core::{
    CatalogDocument, FIRST_HARVEST_PLOT_ID, FarmCommand, FarmState, FarmhouseUpgradeKind,
    OvenJobStatus, ResidentTaskStepWork, apply_command, apply_elapsed, inventory_quantity,
    new_first_harvest_farm, update_level,
};

const RESIDENT: &str = "woman";

/// Where the harvested Wheat is when the player queues Bread.
#[derive(Debug, Clone, Copy)]
enum HarvestedWheat {
    /// The harvest is accepted but the Resident has not reached the plot.
    Promised,
    /// The Resident has cut the Wheat and has not deposited it.
    Carried,
    /// The Wheat is in the Silo and the Resident is idle.
    Stored,
}

fn wheat_per_harvest(catalog: &CatalogDocument) -> u32 {
    catalog.crop("wheat").unwrap().harvest_quantity
}

fn wheat_per_bread(catalog: &CatalogDocument) -> u32 {
    let recipe = catalog.recipe("bread").unwrap();
    recipe
        .inputs
        .iter()
        .find(|input| input.item_id == "wheat")
        .unwrap()
        .quantity
}

fn accept(farm: &mut FarmState, catalog: &CatalogDocument, command: FarmCommand) {
    let now = farm.last_update_ms;
    let outcome = apply_command(farm, catalog, command.clone(), now);
    assert!(outcome.accepted, "{command:?}: {:?}", outcome.error);
}

fn queue_bread() -> FarmCommand {
    FarmCommand::QueueOvenRecipe {
        recipe_id: "bread".to_owned(),
    }
}

/// The first-harvest Farm at the level that unlocks Bread, with the Oven bought.
fn first_harvest_farm_with_oven(catalog: &CatalogDocument) -> FarmState {
    let mut farm = new_first_harvest_farm(0, catalog);
    farm.xp = 4;
    update_level(&mut farm, catalog);
    assert!(farm.level >= catalog.recipe("bread").unwrap().unlock_level);
    accept(
        &mut farm,
        catalog,
        FarmCommand::BuyFarmhouseUpgrade {
            upgrade_kind: FarmhouseUpgradeKind::Oven,
        },
    );
    farm
}

fn carried(farm: &FarmState, item_id: &str) -> u32 {
    farm.resident_inventories[RESIDENT]
        .items
        .get(item_id)
        .copied()
        .unwrap_or(0)
}

fn idle(farm: &FarmState) -> bool {
    farm.resident_task_queues.values().all(Vec::is_empty)
}

/// Runs queued Resident work, one step boundary at a time, until `reached` holds.
fn work_until(
    farm: &mut FarmState,
    catalog: &CatalogDocument,
    goal: &str,
    reached: impl Fn(&FarmState) -> bool,
) {
    for _ in 0..200 {
        if reached(farm) {
            return;
        }
        let next = farm
            .resident_task_queues
            .values()
            .filter_map(|queue| queue.first())
            .map(|task| task.ready_at_ms)
            .min()
            .unwrap_or_else(|| panic!("no Resident work is left before {goal}"))
            .max(farm.last_update_ms + 1);
        apply_elapsed(farm, catalog, next);
        assert!(
            farm.blocked_resident_tasks.is_empty(),
            "blocked before {goal}: {:?}",
            farm.blocked_resident_tasks
        );
    }
    panic!("{goal} was not reached");
}

/// The Resident starts the Bread, spends exactly the recipe's Wheat and ends with empty hands.
fn bake_and_check(farm: &mut FarmState, catalog: &CatalogDocument, wheat_before_bread: u32) {
    work_until(farm, catalog, "the Oven producing Bread", |farm| {
        farm.oven
            .queue
            .first()
            .is_some_and(|job| job.status == OvenJobStatus::Producing)
    });
    work_until(farm, catalog, "the Resident being idle", idle);
    assert_eq!(
        farm.resident_inventories[RESIDENT].items,
        Default::default()
    );
    assert_eq!(
        inventory_quantity(farm, "wheat"),
        wheat_before_bread - wheat_per_bread(catalog)
    );
}

fn plant_harvest_then_queue_bread(wheat: HarvestedWheat) {
    let catalog = CatalogDocument::default_catalog();
    let harvest = wheat_per_harvest(&catalog);
    assert!(
        (1..wheat_per_bread(&catalog)).contains(&harvest),
        "this test is about a harvest that covers only part of one Bread"
    );
    let mut farm = first_harvest_farm_with_oven(&catalog);
    let wheat_before_bread = inventory_quantity(&farm, "wheat") - 1 + harvest;

    accept(
        &mut farm,
        &catalog,
        FarmCommand::PlantCrop {
            plot_id: "plot-1".to_owned(),
            crop_id: "wheat".to_owned(),
        },
    );
    accept(
        &mut farm,
        &catalog,
        FarmCommand::HarvestCrop {
            plot_id: FIRST_HARVEST_PLOT_ID.to_owned(),
        },
    );
    match wheat {
        HarvestedWheat::Promised => assert_eq!(carried(&farm, "wheat"), 0),
        HarvestedWheat::Carried => {
            work_until(&mut farm, &catalog, "the Resident carrying Wheat", |farm| {
                carried(farm, "wheat") == harvest
            });
        }
        HarvestedWheat::Stored => {
            work_until(&mut farm, &catalog, "the Wheat being stored", idle);
            assert_eq!(inventory_quantity(&farm, "wheat"), wheat_before_bread);
        }
    }

    accept(&mut farm, &catalog, queue_bread());

    bake_and_check(&mut farm, &catalog, wheat_before_bread);
}

#[test]
fn bread_is_queued_while_the_wheat_harvest_is_still_queued() {
    plant_harvest_then_queue_bread(HarvestedWheat::Promised);
}

#[test]
fn bread_is_queued_while_the_resident_carries_the_harvested_wheat() {
    plant_harvest_then_queue_bread(HarvestedWheat::Carried);
}

#[test]
fn bread_is_queued_after_the_harvested_wheat_is_stored() {
    plant_harvest_then_queue_bread(HarvestedWheat::Stored);
}

/// Hands too full for the missing Wheat are emptied first, the carried Wheat included; the
/// Resident then fetches all of the recipe's Wheat, not only what was missing before.
#[test]
fn bread_is_queued_when_full_hands_must_be_emptied_first() {
    let catalog = CatalogDocument::default_catalog();
    let mut farm = first_harvest_farm_with_oven(&catalog);
    let carried_wheat = wheat_per_bread(&catalog) - 1;
    let inventory = farm.resident_inventories.get_mut(RESIDENT).unwrap();
    let carried_corn = inventory.item_capacity - carried_wheat;
    inventory.items.insert("wheat".to_owned(), carried_wheat);
    inventory.items.insert("corn".to_owned(), carried_corn);
    let wheat_before_bread = inventory_quantity(&farm, "wheat") + carried_wheat;
    let corn = inventory_quantity(&farm, "corn") + carried_corn;

    accept(&mut farm, &catalog, queue_bread());

    let fetched_wheat: u32 = farm.resident_task_queues[RESIDENT]
        .iter()
        .flat_map(|task| &task.steps)
        .filter_map(|step| match &step.work {
            ResidentTaskStepWork::PickupItems { items, .. } => Some(items),
            _ => None,
        })
        .flatten()
        .filter(|stack| stack.item_id == "wheat")
        .map(|stack| stack.quantity)
        .sum();
    assert_eq!(fetched_wheat, wheat_per_bread(&catalog));
    bake_and_check(&mut farm, &catalog, wheat_before_bread);
    assert_eq!(inventory_quantity(&farm, "corn"), corn);
}
