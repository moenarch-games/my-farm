//! Catching up in one large advance must equal many small advances.
use my_farm_core::{
    CatalogDocument, FarmCommand, FarmState, ItemStack, StructureKind, Tile, apply_command,
    apply_elapsed, new_farm, update_level,
};

/// A Farm Shop whose Wheat delivery completes between two Customer Visits.
fn farm_with_pending_shop_delivery(catalog: &CatalogDocument) -> FarmState {
    let mut farm = new_farm(0, catalog);
    farm.xp = catalog.level_xp[2];
    update_level(&mut farm, catalog);
    for command in [
        FarmCommand::BuyStructure {
            structure_kind: StructureKind::FarmShop,
            tile: Tile::new(3, 17),
        },
        FarmCommand::StockFarmShop {
            item_id: "wheat".to_owned(),
            quantity: 5,
        },
    ] {
        let outcome = apply_command(&mut farm, catalog, command, 0);
        assert!(outcome.accepted, "{:?}", outcome.error);
    }
    farm.farm_shop.as_mut().unwrap().next_customer_visit_at_ms = 1_000;
    farm
}

#[test]
fn a_customer_cannot_buy_stock_delivered_after_the_visit() {
    let catalog = CatalogDocument::default_catalog();
    let mut farm = farm_with_pending_shop_delivery(&catalog);
    let coins = farm.coins;

    // The visit at 1 s finds an empty shop; the next one is at 71 s.
    apply_elapsed(&mut farm, &catalog, 60_000);

    let shop = farm.farm_shop.as_ref().unwrap();
    assert_eq!(shop.visit_count, 1);
    assert_eq!(shop.stock, vec![ItemStack::new("wheat", 5)]);
    assert_eq!(farm.coins, coins);
}

#[test]
fn one_large_advance_matches_small_advances() {
    let catalog = CatalogDocument::default_catalog();
    let mut online = farm_with_pending_shop_delivery(&catalog);
    let mut offline = online.clone();

    let mut online_events = Vec::new();
    for now_ms in (100..=200_000).step_by(100) {
        online_events.extend(apply_elapsed(&mut online, &catalog, now_ms));
    }
    let offline_events = apply_elapsed(&mut offline, &catalog, 200_000);

    assert_eq!(offline, online);
    assert_eq!(offline_events, online_events);
}
