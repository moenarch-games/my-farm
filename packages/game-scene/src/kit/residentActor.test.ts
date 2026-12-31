import { describe, expect, test } from "bun:test";
import type { ResidentVisualActivity } from "@my-farm/game-model/residentTasks";
import { sceneFor, type ResidentOrder } from "./residentActor";

const idle: ResidentOrder = { activity: "idle", prop: "none", heldTool: "none", motion: "idle", carried: null, animal: null };
const working = (activity: ResidentVisualActivity, more: Partial<ResidentOrder> = {}) => sceneFor({ ...idle, activity, motion: "working", ...more }, "woman", false);
const items = (scene: { holds: readonly { item: string }[] }) => scene.holds.map((hold) => hold.item);

describe("what a Resident is seen doing", () => {
  test("each kind of work has a movement of its own, with its tool in hand", () => {
    expect(working("planting", { heldTool: "hoe" }).moves).toContain("Hoe");
    expect(items(working("planting", { heldTool: "hoe" }))).toEqual(["hoe", "seed-bag"]);
    expect(working("harvesting", { heldTool: "sickle" }).moves).toEqual(["Harvest"]);
    expect(items(working("harvesting", { heldTool: "sickle", carried: "tomato" }))).toEqual(["sickle", "basket", "item-tomato"]);
    expect(working("feeding_animal").moves).toEqual(["Feed"]);
    expect(working("collecting_animal_product", { animal: "cow" }).moves).toEqual(["Milk"]);
    expect(working("collecting_animal_product", { animal: "hen" }).moves).toEqual(["Pick_Low"]);
  });

  test("carried goods show on the way, and an empty Resident just goes", () => {
    const loaded = sceneFor({ ...idle, activity: "walking", motion: "walking", prop: "basket", carried: "corn" }, "man", true);
    expect(loaded.moves).toEqual(["Jog_Carry"]);
    expect(items(loaded)).toEqual(["crate", "item-corn"]);
    const empty = sceneFor({ ...idle, activity: "walking", motion: "walking" }, "man", true);
    expect(empty).toEqual({ moves: ["Jog"], holds: [] });
  });

  test("resting people do not do the same", () => {
    expect(sceneFor(idle, "woman", false).moves).not.toEqual(sceneFor(idle, "man", false).moves);
  });
});
