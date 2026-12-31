import type { CatalogDocument, FarmView, FieldPlot, Tile } from "@my-farm/contracts";
import { cropAppearanceForCrop, cropStage } from "@my-farm/game-model";
import { structureFootprint, type Selection, type StructureFootprint, type StructureSelection } from "@my-farm/game-model/selectors";
import { machineProductionStatus, shelterProductionStatus, type StructureProductionStatus } from "@my-farm/game-model/structureStatus";
import { shedTools, storedGoods, visitorAt } from "./farmPresentation";
import type { StructureAssetKind, StructureDetails } from "./structures";

/** One structure as the Farm shows it. Selecting and moving it is the app's business. */
export type FarmStructure = {
  key: string;
  target: StructureSelection;
  kind: StructureAssetKind;
  /** Its full name, and the short one written over it. */
  name: string;
  label: string;
  tile: Tile;
  footprint: StructureFootprint;
  status: StructureProductionStatus;
  details: StructureDetails;
};

const IDLE: StructureProductionStatus = { type: "idle" };

/** Everything that is built on the Farm, except the Farmhouse, which always stands in its place. */
export function farmStructures(catalog: CatalogDocument, view: FarmView, nowMs: number): FarmStructure[] {
  const structures: FarmStructure[] = [
    {
      key: "silo", target: { type: "silo" }, kind: "silo", name: "Silo", label: "Silo",
      tile: view.silo_tile, footprint: structureFootprint("silo"), status: IDLE,
      details: { tier: view.silo_upgrade_tier, goods: storedGoods(view, "silo") },
    },
    {
      key: "barn", target: { type: "barn" }, kind: "barn", name: "Barn", label: "Barn",
      tile: view.barn_tile, footprint: structureFootprint("barn"), status: IDLE,
      details: { tier: view.barn_upgrade_tier, goods: storedGoods(view, "barn"), visitor: visitorAt(view, nowMs, "barn", view.barn_tile, structureFootprint("barn")) },
    },
  ];
  for (const machine of view.machines) {
    structures.push({
      key: machine.id, target: { type: "machine", id: machine.id }, kind: "feed_mill", name: "Feed Mill", label: "Feed Mill",
      tile: machine.tile, footprint: structureFootprint(machine.kind), status: machineProductionStatus(catalog, view, machine, nowMs), details: {},
    });
  }
  for (const shelter of view.shelters) {
    const coop = shelter.kind === "chicken_coop";
    const footprint = structureFootprint(shelter.kind);
    const facts = catalog.shelters.find((entry) => entry.kind === shelter.kind);
    structures.push({
      key: shelter.id, target: { type: "shelter", id: shelter.id }, kind: coop ? "chicken_coop" : "cow_pasture",
      name: coop ? "Chicken Coop" : "Cow Pasture", label: coop ? "Chickens" : "Cows",
      tile: shelter.tile, footprint, status: shelterProductionStatus(catalog, view, shelter, nowMs),
      details: {
        animals: shelter.animals,
        feedItemId: facts?.feed_item_id,
        productItemId: facts?.product_item_id,
        visitor: visitorAt(view, nowMs, "animal", shelter.tile, footprint, shelter.id),
      },
    });
  }
  if (view.delivery_board_built) {
    structures.push({
      key: "delivery_board", target: { type: "delivery_board" }, kind: "delivery_board", name: "Delivery Board", label: "Orders",
      tile: view.delivery_board_tile, footprint: structureFootprint("delivery_board"), status: IDLE, details: { orders: view.delivery_orders.length },
    });
  }
  if (view.tool_shed) {
    structures.push({
      key: view.tool_shed.id, target: { type: "tool_shed", id: view.tool_shed.id }, kind: "tool_shed", name: "Tool Shed", label: "Tools",
      tile: view.tool_shed.tile, footprint: structureFootprint("tool_shed"), status: IDLE, details: { tools: shedTools(view) },
    });
  }
  if (view.farm_shop) {
    structures.push({
      key: view.farm_shop.id, target: { type: "farm_shop", id: view.farm_shop.id }, kind: "farm_shop", name: "Farm Shop", label: "Shop",
      tile: view.farm_shop.tile, footprint: structureFootprint("farm_shop"), status: IDLE,
      details: { goods: view.farm_shop.stock.filter((stack) => stack.quantity > 0).map((stack) => stack.item_id) },
    });
  }
  return structures;
}

/** What grows on a Field Plot. */
export function plotCrop(plot: FieldPlot, nowMs: number, paused = false) {
  return {
    cropItemId: plot.crop?.item_id,
    cropStage: plot.crop ? cropStage(plot.crop, nowMs) : null,
    cropAppearance: cropAppearanceForCrop(plot.crop, nowMs),
    cropWindPhase: plot.tile.x * 0.47 + plot.tile.y * 0.73,
    cropAnimationPaused: paused,
  };
}

export function isSameStructure(left: Selection, right: StructureSelection): boolean {
  if (!left || left.type !== right.type) return false;
  return !("id" in left) || !("id" in right) || left.id === right.id;
}
