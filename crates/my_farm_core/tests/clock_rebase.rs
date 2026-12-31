//! A clock behind the last save rebases the Farm instead of freezing it (#311, Atlas 5.1.2).
use my_farm_core::{
    AnimalShelterState, AnimalSlot, AnimalState, CatalogDocument, FarmCommand,
    FarmShopRejectionWindow, FarmShopSaleWindow, FarmState, FarmhouseUpgradeKind,
    HarvestDepositReceipt, ShelterKind, StructureKind, Tile, apply_command, apply_elapsed,
    new_farm, new_first_harvest_farm, rebase_clock, update_level,
};
use proptest::prelude::*;
use proptest::test_runner::{Config, RngSeed, TestCaseError, TestRunner};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

const HOUR_MS: i64 = 3_600_000;

/// Every timestamp field a saved Farm can hold today. `FarmState::shift_timestamps` must move
/// each one; `busy_farm` holds each one.
const TIMESTAMP_FIELDS: [&str; 10] = [
    "completed_at_ms",
    "fed_at_ms",
    "last_update_ms",
    "next_customer_visit_at_ms",
    "planted_at_ms",
    "ready_at_ms",
    "sold_at_ms",
    "started_at_ms",
    "visible_until_ms",
    "visited_at_ms",
];

fn is_timestamp(field: &str) -> bool {
    field == "last_update_ms" || field.ends_with("_at_ms") || field.ends_with("_until_ms")
}

/// Every saved timestamp by its JSON path, and the save with those timestamps blanked.
fn timestamps(farm: &FarmState) -> (BTreeMap<String, i64>, Value) {
    fn walk(value: &mut Value, path: &str, found: &mut BTreeMap<String, i64>) {
        match value {
            Value::Object(fields) => {
                for (field, child) in fields.iter_mut() {
                    let path = format!("{path}/{field}");
                    if let Some(at_ms) = child.as_i64().filter(|_| field.ends_with("_ms")) {
                        if is_timestamp(field) {
                            found.insert(path, at_ms);
                            *child = Value::Null;
                        } else {
                            assert!(
                                field.ends_with("duration_ms"),
                                "{path}: name a saved timestamp `*_at_ms` or `*_until_ms` \
                                 and a duration `*_duration_ms`"
                            );
                        }
                    } else {
                        walk(child, &path, found);
                    }
                }
            }
            Value::Array(items) => {
                for (index, child) in items.iter_mut().enumerate() {
                    walk(child, &format!("{path}/{index}"), found);
                }
            }
            _ => {}
        }
    }
    let mut save = serde_json::to_value(farm).unwrap();
    let mut found = BTreeMap::new();
    walk(&mut save, "", &mut found);
    (found, save)
}

/// The Farm as time remaining: every timestamp relative to the Farm's own "now".
/// Two Farms with the same value differ only by a clock rebase.
fn remaining(farm: &FarmState) -> (BTreeMap<String, i64>, Value) {
    let (mut found, rest) = timestamps(farm);
    for at_ms in found.values_mut() {
        *at_ms -= farm.last_update_ms;
    }
    (found, rest)
}

fn accept(farm: &mut FarmState, catalog: &CatalogDocument, command: FarmCommand, now_ms: i64) {
    let outcome = apply_command(farm, catalog, command.clone(), now_ms);
    assert!(outcome.accepted, "{command:?}: {:?}", outcome.error);
}

fn plant_wheat(plot_id: &str) -> FarmCommand {
    FarmCommand::PlantCrop {
        plot_id: plot_id.to_owned(),
        crop_id: "wheat".to_owned(),
    }
}

fn planted_at(farm: &FarmState, plot_id: &str) -> Option<i64> {
    farm.field_plots
        .iter()
        .find(|plot| plot.id == plot_id)
        .and_then(|plot| plot.crop.as_ref())
        .map(|crop| crop.planted_at_ms)
}

/// A level-3 Farm, last saved at 1:00 h, that holds every kind of saved timestamp: queued and
/// running Resident Tasks, a growing crop, a machine job, an Oven job, a producing animal,
/// Farm Shop visit, sale and rejection times, and a harvest deposit receipt.
fn busy_farm(catalog: &CatalogDocument) -> FarmState {
    let mut farm = new_first_harvest_farm(HOUR_MS, catalog);
    farm.xp = 14;
    update_level(&mut farm, catalog);
    for command in [
        FarmCommand::BuyStructure {
            structure_kind: StructureKind::FeedMill,
            tile: Tile::new(4, 1),
        },
        FarmCommand::BuyFarmhouseUpgrade {
            upgrade_kind: FarmhouseUpgradeKind::Oven,
        },
        FarmCommand::BuyStructure {
            structure_kind: StructureKind::FarmShop,
            tile: Tile::new(3, 17),
        },
        FarmCommand::QueueOvenRecipe {
            recipe_id: "bread".to_owned(),
        },
        FarmCommand::QueueRecipe {
            machine_id: "machine-1".to_owned(),
            recipe_id: "chicken_feed".to_owned(),
        },
        FarmCommand::StockFarmShop {
            item_id: "corn".to_owned(),
            quantity: 1,
        },
        FarmCommand::SelectResident {
            resident_id: "man".to_owned(),
        },
        plant_wheat("plot-1"),
        FarmCommand::HarvestCrop {
            plot_id: "plot-6".to_owned(),
        },
    ] {
        accept(&mut farm, catalog, command, HOUR_MS);
    }
    // States that need long play to reach are set directly.
    farm.shelters.push(AnimalShelterState {
        id: "shelter-clock".to_owned(),
        kind: ShelterKind::ChickenCoop,
        tile: Tile::new(12, 12),
        animals: vec![AnimalSlot {
            id: "animal-clock".to_owned(),
            state: AnimalState::Producing {
                fed_at_ms: HOUR_MS - 5_000,
                ready_at_ms: HOUR_MS + 40_000,
            },
        }],
    });
    let shop = farm.farm_shop.as_mut().unwrap();
    shop.current_sale = Some(FarmShopSaleWindow {
        id: "shop-sale-clock".to_owned(),
        item_id: "corn".to_owned(),
        quantity: 1,
        coins_gained: 4,
        sold_at_ms: HOUR_MS - 1_000,
        visible_until_ms: HOUR_MS + 3_000,
    });
    shop.current_rejection = Some(FarmShopRejectionWindow {
        id: "shop-rejection-clock".to_owned(),
        item_id: "corn".to_owned(),
        shop_price: 4,
        base_price: 4,
        sale_chance_bps: 10_000,
        visited_at_ms: HOUR_MS - 2_000,
        visible_until_ms: HOUR_MS + 2_000,
    });
    farm.resident_last_harvest_deposit.insert(
        "woman".to_owned(),
        HarvestDepositReceipt {
            task_id: "task-clock".to_owned(),
            crop_id: "wheat".to_owned(),
            completed_at_ms: HOUR_MS - 10_000,
        },
    );
    farm
}

#[test]
fn the_issue_scenario_continues_instead_of_freezing() {
    let catalog = CatalogDocument::default_catalog();
    // Farm last updated at 1:00 h; the clock then reads 0:00 h.
    let mut farm = new_farm(HOUR_MS, &catalog);
    // The same play on a Farm whose clock never moved.
    let mut steady = new_farm(0, &catalog);

    // 1. `plant_crop` is accepted and scheduled in the Farm's future, starting at 0:00 h.
    for farm in [&mut farm, &mut steady] {
        accept(farm, &catalog, plant_wheat("plot-1"), 0);
    }
    assert_eq!(farm.last_update_ms, 0);
    let task = farm
        .resident_task_queues
        .values()
        .flatten()
        .next()
        .expect("planting is queued");
    assert!(task.started_at_ms >= 0 && task.ready_at_ms > 0, "{task:?}");
    assert!(task.ready_at_ms < HOUR_MS / 2, "{task:?}");
    assert_eq!(farm, steady);

    // 2. At 0:30 h elapsed time alone has planted the plot, at the time it was scheduled for.
    for farm in [&mut farm, &mut steady] {
        apply_elapsed(farm, &catalog, HOUR_MS / 2);
    }
    let planted = planted_at(&farm, "plot-1").expect("elapsed time plants the plot");
    assert!(0 < planted && planted < HOUR_MS / 2, "{planted}");
    assert_eq!(farm, steady);

    // 3. An unrelated Command at 0:30 h has nothing left to complete and redates nothing.
    for farm in [&mut farm, &mut steady] {
        accept(
            farm,
            &catalog,
            FarmCommand::SelectResident {
                resident_id: "man".to_owned(),
            },
            HOUR_MS / 2,
        );
    }
    assert_eq!(planted_at(&farm, "plot-1"), Some(planted));
    assert_eq!(farm, steady);
}

#[test]
fn accepted_work_keeps_going_on_elapsed_time_alone_after_the_clock_moves_back() {
    let catalog = CatalogDocument::default_catalog();
    let mut farm = new_farm(HOUR_MS, &catalog);
    accept(&mut farm, &catalog, plant_wheat("plot-1"), HOUR_MS);
    let left_ms = farm
        .resident_task_queues
        .values()
        .flatten()
        .map(|task| task.ready_at_ms)
        .max()
        .unwrap()
        + 60_000
        - HOUR_MS;

    // The clock now reads 0:00 h. No Command is issued; only ticks arrive.
    assert!(apply_elapsed(&mut farm, &catalog, 0).is_empty());
    assert_eq!(farm.last_update_ms, 0);
    assert_eq!(planted_at(&farm, "plot-1"), None);
    for now_ms in (1_000..=left_ms).step_by(1_000) {
        apply_elapsed(&mut farm, &catalog, now_ms);
    }

    assert!(planted_at(&farm, "plot-1").is_some_and(|at_ms| at_ms <= left_ms));
    assert!(farm.blocked_resident_tasks.is_empty());
}

#[test]
fn a_clock_that_is_not_behind_changes_nothing() {
    let catalog = CatalogDocument::default_catalog();
    let farm = busy_farm(&catalog);
    for now_ms in [HOUR_MS, HOUR_MS + 1, 2 * HOUR_MS] {
        let mut same = farm.clone();
        assert!(!rebase_clock(&mut same, now_ms));
        assert_eq!(same, farm);
    }
    let mut same = farm.clone();
    assert!(apply_elapsed(&mut same, &catalog, HOUR_MS).is_empty());
    assert_eq!(same, farm);
}

#[test]
fn a_rebase_moves_every_saved_timestamp_and_nothing_else() {
    let catalog = CatalogDocument::default_catalog();
    let farm = busy_farm(&catalog);
    let (before, rest_before) = timestamps(&farm);
    let fields = before
        .keys()
        .map(|path| path.rsplit('/').next().unwrap())
        .collect::<BTreeSet<_>>();
    assert_eq!(
        fields,
        BTreeSet::from(TIMESTAMP_FIELDS),
        "the busy Farm must hold every kind of saved timestamp"
    );

    let mut rebased = farm.clone();
    assert!(rebase_clock(&mut rebased, HOUR_MS - 2_500_000));

    let (after, rest_after) = timestamps(&rebased);
    assert_eq!(rest_after, rest_before);
    assert_eq!(
        after,
        before
            .into_iter()
            .map(|(path, at_ms)| (path, at_ms - 2_500_000))
            .collect()
    );
    // The rebased Farm is a valid save.
    let reloaded: FarmState =
        serde_json::from_str(&serde_json::to_string(&rebased).unwrap()).unwrap();
    assert_eq!(reloaded, rebased);
}

/// For any moment of a busy Farm and any backward jump of the clock, a rebase keeps every
/// remaining duration, and the Farm then plays on exactly like the Farm whose clock never
/// moved: same events, same Command outcomes, same remaining durations.
#[test]
fn a_rebase_keeps_every_remaining_duration_and_play_continues_unchanged() {
    let catalog = CatalogDocument::default_catalog();
    let busy = busy_farm(&catalog);
    let defaults = Config::default();
    let mut runner = TestRunner::new(Config {
        cases: 64,
        rng_seed: match defaults.rng_seed {
            RngSeed::Random => RngSeed::Fixed(311),
            seed => seed,
        },
        failure_persistence: None,
        ..defaults
    });
    let case = (
        0..=120_000_i64,
        1..=10_000_000_000_000_i64,
        prop::collection::vec(0..=45_000_i64, 1..6),
    );
    let fail = |message: String| Err(TestCaseError::fail(message));
    let result = runner.run(&case, |(played_ms, back_ms, advances)| {
        let mut steady = busy.clone();
        apply_elapsed(&mut steady, &catalog, HOUR_MS + played_ms);
        let mut rebased = steady.clone();
        let mut steady_now = steady.last_update_ms;
        let mut rebased_now = steady_now - back_ms;

        if !rebase_clock(&mut rebased, rebased_now) || rebased.last_update_ms != rebased_now {
            return fail(format!("no rebase to {rebased_now}"));
        }
        if remaining(&rebased) != remaining(&steady) {
            return fail("the rebase changed a remaining duration".to_owned());
        }

        for (index, advance_ms) in advances.into_iter().enumerate() {
            steady_now += advance_ms;
            rebased_now += advance_ms;
            let events = apply_elapsed(&mut steady, &catalog, steady_now);
            if apply_elapsed(&mut rebased, &catalog, rebased_now) != events {
                return fail(format!("advance #{index}: different events"));
            }
            let command = if index % 2 == 0 {
                plant_wheat("plot-2")
            } else {
                FarmCommand::HarvestCrop {
                    plot_id: "plot-1".to_owned(),
                }
            };
            let outcome = apply_command(&mut steady, &catalog, command.clone(), steady_now);
            if apply_command(&mut rebased, &catalog, command, rebased_now) != outcome {
                return fail(format!("advance #{index}: different Command outcome"));
            }
            if remaining(&rebased) != remaining(&steady) {
                return fail(format!("advance #{index}: the Farms drifted apart"));
            }
        }
        Ok(())
    });
    if let Err(error) = result {
        panic!("{error}");
    }
}
