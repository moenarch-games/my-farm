//! Stored items that a queued Resident pickup has reserved cannot be spent (#303, Atlas 3.3.5).
use my_farm_core::{
    CatalogDocument, DeliveryOrder, FarmCommand, FarmState, ItemStack, ResidentTaskStepWork,
    StructureKind, Tile, apply_command, apply_elapsed, inventory_quantity, new_farm, update_level,
};

const RESERVED: &str = "item quantity is reserved for accepted work";

/// The issue's start: a level-3 Farm with 3 stored Corn and 6 stored Wheat.
fn level_three_farm(catalog: &CatalogDocument) -> FarmState {
    let mut farm = new_farm(0, catalog);
    farm.xp = 14;
    update_level(&mut farm, catalog);
    assert_eq!(inventory_quantity(&farm, "corn"), 3);
    assert_eq!(inventory_quantity(&farm, "wheat"), 6);
    farm
}

fn accept(farm: &mut FarmState, catalog: &CatalogDocument, command: FarmCommand) {
    let now = farm.last_update_ms;
    let outcome = apply_command(farm, catalog, command, now);
    assert!(outcome.accepted, "{:?}", outcome.error);
}

/// The Command is rejected as reserved and leaves the Farm unchanged.
fn reject_as_reserved(farm: &mut FarmState, catalog: &CatalogDocument, command: FarmCommand) {
    let before = farm.clone();
    let outcome = apply_command(farm, catalog, command, before.last_update_ms);
    assert!(!outcome.accepted, "reserved stock was spent");
    assert_eq!(outcome.error.unwrap().message, RESERVED);
    assert_eq!(*farm, before);
}

fn plant_corn(farm: &mut FarmState, catalog: &CatalogDocument, plot_id: &str) {
    accept(
        farm,
        catalog,
        FarmCommand::PlantCrop {
            plot_id: plot_id.to_owned(),
            crop_id: "corn".to_owned(),
        },
    );
}

fn reserved_pickups(farm: &FarmState, item_id: &str) -> u32 {
    farm.resident_task_queues
        .values()
        .flatten()
        .flat_map(|task| &task.steps)
        .filter_map(|step| match &step.work {
            ResidentTaskStepWork::PickupItems { items, .. } => Some(items),
            _ => None,
        })
        .flatten()
        .filter(|stack| stack.item_id == item_id)
        .map(|stack| stack.quantity)
        .sum()
}

/// Runs queued Resident work until every listed plot is planted.
fn work_until_planted(farm: &mut FarmState, catalog: &CatalogDocument, plot_ids: &[&str]) {
    let planted = |farm: &FarmState| {
        plot_ids.iter().all(|plot_id| {
            farm.field_plots
                .iter()
                .any(|plot| plot.id == *plot_id && plot.crop.is_some())
        })
    };
    for _ in 0..200 {
        if planted(farm) {
            break;
        }
        let next = farm
            .resident_task_queues
            .values()
            .filter_map(|queue| queue.first())
            .map(|task| task.ready_at_ms)
            .min()
            .expect("planting is still queued")
            .max(farm.last_update_ms + 1);
        apply_elapsed(farm, catalog, next);
        assert!(
            farm.blocked_resident_tasks.is_empty(),
            "{:?}",
            farm.blocked_resident_tasks
        );
    }
    assert!(planted(farm));
}

#[test]
fn selling_cannot_spend_corn_a_queued_planting_will_pick_up() {
    let catalog = CatalogDocument::default_catalog();
    let mut farm = level_three_farm(&catalog);
    plant_corn(&mut farm, &catalog, "plot-1");
    assert_eq!(reserved_pickups(&farm, "corn"), 1);

    // The issue's minimized sequence: all 3 Corn, of which 1 is reserved.
    reject_as_reserved(
        &mut farm,
        &catalog,
        FarmCommand::SellMarketItem {
            item_id: "corn".to_owned(),
            quantity: 3,
        },
    );

    // The 2 unreserved Corn stay ordinary stock.
    let coins = farm.coins;
    accept(
        &mut farm,
        &catalog,
        FarmCommand::SellMarketItem {
            item_id: "corn".to_owned(),
            quantity: 2,
        },
    );
    assert!(farm.coins > coins);
    assert_eq!(inventory_quantity(&farm, "corn"), 1);

    // The pickup finds its Corn: the planting completes without a `missing_items` block.
    work_until_planted(&mut farm, &catalog, &["plot-1"]);
    assert_eq!(inventory_quantity(&farm, "corn"), 0);
}

#[test]
fn discarding_cannot_spend_corn_a_queued_planting_will_pick_up() {
    let catalog = CatalogDocument::default_catalog();
    let mut farm = level_three_farm(&catalog);
    plant_corn(&mut farm, &catalog, "plot-1");

    reject_as_reserved(
        &mut farm,
        &catalog,
        FarmCommand::DiscardInventory {
            item_id: "corn".to_owned(),
            quantity: 3,
        },
    );
    accept(
        &mut farm,
        &catalog,
        FarmCommand::DiscardInventory {
            item_id: "corn".to_owned(),
            quantity: 2,
        },
    );
    work_until_planted(&mut farm, &catalog, &["plot-1"]);
}

#[test]
fn a_delivery_order_cannot_spend_corn_a_queued_planting_will_pick_up() {
    let catalog = CatalogDocument::default_catalog();
    let mut farm = level_three_farm(&catalog);
    let order = |id: &str, corn: u32| DeliveryOrder {
        id: id.to_owned(),
        requirements: vec![ItemStack::new("wheat", 1), ItemStack::new("corn", corn)],
        reward_coins: 10,
        reward_xp: 0,
    };
    farm.delivery_orders = vec![order("all-corn", 3), order("spare-corn", 2)];
    plant_corn(&mut farm, &catalog, "plot-1");

    reject_as_reserved(
        &mut farm,
        &catalog,
        FarmCommand::FulfillDeliveryOrder {
            order_id: "all-corn".to_owned(),
        },
    );
    let coins = farm.coins;
    accept(
        &mut farm,
        &catalog,
        FarmCommand::FulfillDeliveryOrder {
            order_id: "spare-corn".to_owned(),
        },
    );
    assert_eq!(farm.coins, coins + 10);
    work_until_planted(&mut farm, &catalog, &["plot-1"]);
}

#[test]
fn a_machine_recipe_cannot_spend_corn_queued_plantings_will_pick_up() {
    let catalog = CatalogDocument::default_catalog();
    let mut farm = level_three_farm(&catalog);
    accept(
        &mut farm,
        &catalog,
        FarmCommand::BuyStructure {
            structure_kind: StructureKind::FeedMill,
            tile: Tile::new(4, 1),
        },
    );
    let machine_id = farm.machines[0].id.clone();
    let plots = ["plot-1", "plot-2", "plot-3"];
    for plot_id in plots {
        plant_corn(&mut farm, &catalog, plot_id);
    }
    assert_eq!(reserved_pickups(&farm, "corn"), 3);

    // Chicken Feed needs 1 Corn; all 3 stored Corn are reserved for the plantings.
    reject_as_reserved(
        &mut farm,
        &catalog,
        FarmCommand::QueueRecipe {
            machine_id,
            recipe_id: "chicken_feed".to_owned(),
        },
    );
    work_until_planted(&mut farm, &catalog, &plots);
}
