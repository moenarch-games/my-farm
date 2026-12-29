import type { FarmView, ToolKind } from "@my-farm/contracts";
import { FARM_GRID_SIZE, FARM_HOUSE_FOOTPRINT, FARM_HOUSE_TILE, structureFootprint, type StructureFootprint } from "@my-farm/game-model/selectors";
import { currentResidentScenePose, residentWork } from "@my-farm/game-model/residentTasks";
import type { StructureDetails } from "./structures";

// What the Farm's state means for its picture. Nothing here changes the Farm.

const ORIGIN = -(FARM_GRID_SIZE - 1) / 2;
type XZ = [number, number];

const middle = (tile: { x: number; y: number }, footprint: StructureFootprint): XZ => [
  tile.x + ORIGIN + (footprint.width - 1) / 2,
  tile.y + ORIGIN + (footprint.height - 1) / 2,
];

/** Where the work of a Resident's present step is: the middle of its structure or plot. */
export function residentWorkPlace(view: FarmView, residentId: string): XZ | null {
  const target = residentWork(view, residentId)?.current_step?.target ?? residentWork(view, residentId)?.target;
  if (!target) return null;
  switch (target.kind) {
    case "field_plot": {
      const plot = view.field_plots.find((entry) => entry.id === target.id);
      return plot ? middle(plot.tile, { width: 1, height: 1 }) : null;
    }
    case "silo":
      return middle(view.silo_tile, structureFootprint("silo"));
    case "barn":
      return middle(view.barn_tile, structureFootprint("barn"));
    case "machine": {
      const machine = view.machines.find((entry) => entry.id === target.id);
      return machine ? middle(machine.tile, structureFootprint(machine.kind)) : null;
    }
    case "farm_shop":
      return view.farm_shop ? middle(view.farm_shop.tile, structureFootprint("farm_shop")) : null;
    case "animal": {
      const shelter = view.shelters.find((entry) => target.id?.startsWith(`${entry.id}:`));
      return shelter ? middle(shelter.tile, structureFootprint(shelter.kind)) : null;
    }
    case "tool_source":
      return view.tool_shed && target.id === view.tool_shed.id
        ? middle(view.tool_shed.tile, structureFootprint("tool_shed"))
        : middle(FARM_HOUSE_TILE, FARM_HOUSE_FOOTPRINT);
    default:
      return middle(FARM_HOUSE_TILE, FARM_HOUSE_FOOTPRINT);
  }
}

/** The kind of animal a Resident is working with. */
export function residentAnimal(view: FarmView, residentId: string): "cow" | "hen" | null {
  const target = residentWork(view, residentId)?.current_step?.target;
  if (target?.kind !== "animal") return null;
  const shelter = view.shelters.find((entry) => target.id?.startsWith(`${entry.id}:`));
  return shelter ? (shelter.kind === "cow_pasture" ? "cow" : "hen") : null;
}

/** The good that lies in a Resident's crate or basket. */
export function residentCarries(view: FarmView, residentId: string): string | null {
  const work = residentWork(view, residentId);
  const target = work?.current_step?.target;
  const plot = target?.kind === "field_plot" ? view.field_plots.find((entry) => entry.id === target.id) : null;
  return work?.carry.items[0]?.item_id ?? plot?.crop?.item_id ?? null;
}

/** The Resident at work at a structure, in tiles from its middle. */
export function visitorAt(
  view: FarmView,
  nowMs: number,
  kind: "barn" | "silo" | "animal",
  tile: { x: number; y: number },
  footprint: StructureFootprint,
  shelterId?: string,
): StructureDetails["visitor"] {
  const [x, z] = middle(tile, footprint);
  for (const resident of view.residents) {
    const target = residentWork(view, resident.id)?.current_step?.target;
    if (target?.kind !== kind || (shelterId && !target.id?.startsWith(`${shelterId}:`))) continue;
    const pose = currentResidentScenePose(view, resident.id, nowMs);
    if (pose.state !== "working") continue;
    return { at: [pose.tile.x + ORIGIN - x, pose.tile.y + ORIGIN - z], animalId: target.id?.split(":").slice(1).join(":") ?? null };
  }
  return null;
}

const share = (used: number, capacity: number) => (capacity > 0 ? used / capacity : 0);

/** The goods that stand before a store: what there is most of, more of them the fuller it is. */
export function storedGoods(view: FarmView, store: "silo" | "barn"): string[] {
  const stored = view.inventory
    .filter((item) => (item.kind === "crop") === (store === "silo") && item.quantity > 0)
    .sort((left, right) => right.quantity - left.quantity || left.item_id.localeCompare(right.item_id));
  if (stored.length === 0) return [];
  const full = store === "silo" ? share(view.silo_used, view.silo_capacity) : share(view.barn_used, view.barn_capacity);
  return Array.from({ length: Math.max(1, Math.ceil(full * 4)) }, (_, index) => stored[index % stored.length]!.item_id);
}

export function shedTools(view: FarmView): ToolKind[] {
  return Object.entries(view.tool_shed?.tool_stock ?? {}).filter(([, count]) => Number(count) > 0).map(([tool]) => tool as ToolKind);
}
