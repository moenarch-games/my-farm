// The farm art (kits/farm-art.md): the kit holds every file the Farm loads from it, and the soil's recipe gives the committed pictures.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { readFile, readdir } from "node:fs/promises";
import { decodePng } from "asset-tooling/lod-bake.ts";
import { tilledSoil } from "../tilled-soil.ts";

const KIT = path.join(import.meta.dirname, "../../assets/kits/farm-art");

test("the kit holds both Crops in two stages, the soil and two effects", async () => {
  const effect = (name: string) => ["json", "wav", "atlas.png", "reduced-motion.png"].map((part) => `${name}.subtle.${part}`);
  assert.deepEqual((await readdir(KIT)).sort(), [
    ...["wheat", "corn"].flatMap((crop) => [`${crop}-early.glb`, `${crop}-mature-straw.glb`]),
    ...["color", "normal", "roughness"].map((channel) => `soil-tilled-shallow-${channel}.png`),
    ...effect("farm.harvest-pop"), ...effect("ui.reward-pulse"), "lineage.json",
  ].sort());
});

test("the soil's recipe gives the committed pictures, pixel for pixel", async () => {
  for (const [channel, { pixels }] of Object.entries(tilledSoil())) {
    const committed = decodePng(await readFile(path.join(KIT, `soil-tilled-shallow-${channel}.png`)));
    assert.ok(pixels.equals(Buffer.from(committed.pixels)), channel);
  }
});
