//! Command admission accounts for each unit once and rejects any off-Farm tile.
use my_farm_core::{
    CatalogDocument, FarmCommand, FarmState, PlantedCrop, StructureTarget, Tile, apply_command,
    apply_elapsed, inventory_quantity, new_farm,
};

fn farm_with_ripe_wheat(catalog: &CatalogDocument) -> FarmState {
    let mut farm = new_farm(0, catalog);
    for plot in &mut farm.field_plots {
        plot.crop = Some(PlantedCrop {
            item_id: "wheat".to_owned(),
            planted_at_ms: 0,
            ready_at_ms: 0,
        });
    }
    farm
}

fn sweep(plots: std::ops::RangeInclusive<u32>) -> FarmCommand {
    FarmCommand::SweepHarvest {
        plot_ids: plots.map(|index| format!("plot-{index}")).collect(),
        harvest_mode: None,
    }
}

#[test]
fn queued_harvest_reserves_silo_room_once_per_unit() {
    let catalog = CatalogDocument::default_catalog();
    let mut farm = farm_with_ripe_wheat(&catalog);
    let stored: u32 = farm.inventory.values().sum();
    let harvest = catalog.crop("wheat").unwrap().harvest_quantity * 6;
    farm.silo_capacity = stored + harvest;

    for command in [sweep(1..=3), sweep(4..=6)] {
        let outcome = apply_command(&mut farm, &catalog, command, 0);
        assert!(outcome.accepted, "{:?}", outcome.error);
    }

    let wheat = inventory_quantity(&farm, "wheat");
    apply_elapsed(&mut farm, &catalog, 10_000_000);
    assert_eq!(inventory_quantity(&farm, "wheat"), wheat + harvest);
    assert!(farm.blocked_resident_tasks.is_empty());
}

#[test]
fn queued_harvest_still_reserves_all_of_its_silo_room() {
    let catalog = CatalogDocument::default_catalog();
    let mut farm = farm_with_ripe_wheat(&catalog);
    let stored: u32 = farm.inventory.values().sum();
    farm.silo_capacity = stored + catalog.crop("wheat").unwrap().harvest_quantity * 4 - 1;

    assert!(apply_command(&mut farm, &catalog, sweep(1..=3), 0).accepted);
    let outcome = apply_command(&mut farm, &catalog, sweep(4..=4), 0);
    assert_eq!(outcome.error.unwrap().message, "storage is full");
}

#[test]
fn tiles_at_the_integer_limit_are_outside_the_farm() {
    let catalog = CatalogDocument::default_catalog();
    let mut farm = new_farm(0, &catalog);
    for tile in [Tile::new(i32::MAX, 0), Tile::new(0, i32::MAX)] {
        for command in [
            FarmCommand::BuyFieldPlot { tile: tile.clone() },
            FarmCommand::MoveStructure {
                target: StructureTarget::Silo,
                tile: tile.clone(),
            },
        ] {
            let outcome = apply_command(&mut farm, &catalog, command, 0);
            assert_eq!(outcome.error.unwrap().message, "tile is outside the farm");
        }
    }
}
